// 置き場（別の repo の artifact-shelf。127.0.0.1 で待つ、ページと file を DB に持つサーバー）と、メッセージの記録（別の repo の message-records。前の名 pagetray の 3.0.0 から。送った記録を持つ）に頼む足場と、roster を動かす環境の控えの folder。
// roster page と roster file が使う。置き場は roster を動かす環境に 1 つで、project をまたいで同じなので、控えの folder と URL は設定（config.jsonc）でなく環境変数で替える。
// 置き場を起こす・止めるのは DevOps Engineer メンバー（docs-site の運用のページの「ページの置き場（artifact-shelf）」と「メッセージの記録（message-records）」）。
// 置き場の API（ページと file を置く・探す・消す・返事の状態・レビューの印）は artifact-shelf の定義から、送った記録の写しは message-records の定義から生成した client で送る（pagesRequest。AI-59 の段 7 で 2 つに分けた）。
// 答えは Reply の形（本文は記録を snake_case にした JSON の字・code は状態の数の字）にそろえ、呼ぶ側（page.ts）は替えない。
// ページと file の本文は URL の手の道なので、fetchTo・compareStored は curl で取る（curl で打つのは、この 2 つだけ）。
import type { HttpHandler } from '@smithy/core/protocols';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import type * as ArtifactShelf from '../../gen/artifact-shelf-client/dist-types/index.js';
import type * as MessageRecords from '../../gen/message-records-client/dist-types/index.js';
import { artifactShelfApi, askingJapanese, clientConfig, messageRecordsApi, sendOnce, toSnake, withoutAwsMiddleware, type Sent } from '../clients.ts';
import type { Context } from '../context.ts';
import type { RoleRecord, TpmRecord } from '../roster.ts';
import { castlistUrl, issuerOf, upgradeNotice } from '../castlist.ts';
import { currentSessionRef } from '../session.ts';
import { rolesConfigFile } from '../config.ts';
import { readRole, subjectOf } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { envOf } from '../env.ts';
import { rosterHome } from '../state.ts';
import { keyOf } from '../self.ts';

/** 置き場（artifact-shelf。ページと file）の URL の既定（container の port の publish の 127.0.0.1:8801）。 */
export const DEFAULT_PAGES_URL = 'http://127.0.0.1:8801';
/** メッセージの記録（message-records。前の名 pagetray の 3.0.0 から、メッセージだけを持つ）の URL の既定（127.0.0.1:8806。AI-59）。 */
export const DEFAULT_MESSAGES_URL = 'http://127.0.0.1:8806';
/** 前の置き場（Nginx）の URL。前に置いたページの URL も、読む時は受ける。 */
export const LEGACY_PAGES_URLS = ['http://127.0.0.1:8800'];

/** 課題の Key として folder の名にしてよい字（path の外へ出ないように）。 */
export const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
/**
 * 課題の Key の、置き場の folder の名。課題の Key は # と / も持てる（Dependabot の PR の <repo>#<PR> など。roster.ts の assertKey）が、
 * 置き場の folder の名は持てないので、2 つを _ に替える（名簿の file の名と同じ替え方。roster#330 → roster_330）。
 * 置き場の記録・URL の Key はこの名、名簿・頼みの Key は元の字なので、2 つを比べる・置き場を Key で引く所は、みなこれを通す。
 * 名簿の file の名と同じく、_ を持つ Key（roster_330）とはぶつかる（今の Key の形 AI-12・gh-12・t-xxxx・<repo>#<PR> では起きない）。
 */
export const pageKey = (key: string): string => key.replaceAll(/[#/]/g, '_');
/** 控えの folder の中の、project の folder の名にある字（状態の folder の名は - で始まる）。 */
export const PROJECT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
/** 置き場が受ける workspace の ID の形。 */
const WORKSPACE = /^[A-Za-z0-9:._-]{0,64}$/;
/** 置き場の答えを待つ秒数。 */
const TIMEOUT = '10';
/** 送った記録を写す要求（PutMessage）だけの、答えを待つミリ秒。送る命令のたびに出るので、置き場が応えない時に命令を長く待たせない。 */
const MESSAGE_WAIT = 2000;

/** 控えの folder。$ROSTER_PAGES_DIR、無ければ $XDG_DATA_HOME（それも無ければ ~/.local/share）の `roster/pages`（古い在り処の扱いは rosterHome）。 */
export function pagesDir(env: NodeJS.ProcessEnv): string {
  const given = envOf(env, 'PAGES_DIR');
  if (given) return given;
  return join(rosterHome(env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), dir => existsSync(join(dir, 'pages'))), 'pages');
}

/** 置き場の URL（末尾の / は落とす）。$ROSTER_PAGES_URL、無ければ既定。 */
export function pagesUrl(env: NodeJS.ProcessEnv): string {
  return (envOf(env, 'PAGES_URL') || DEFAULT_PAGES_URL).replace(/\/+$/, '');
}

/**
 * 送った記録の写し（PutMessage）を置く先の URL（末尾の / は落とす）。$ROSTER_MESSAGES_URL、無ければ既定。
 * AI-59 で、ページと file は artifact-shelf（8801）に、メッセージの記録は pagetray（今の名 message-records。8806）に分かれた。$ROSTER_PAGES_URL には倣わない（別のサーバー）。
 */
export function messagesUrl(env: NodeJS.ProcessEnv): string {
  return (envOf(env, 'MESSAGES_URL') || DEFAULT_MESSAGES_URL).replace(/\/+$/, '');
}

/** URL が置き場（今の URL か、前の置き場の URL）を指していれば、置き場の中の path（頭の / は無し。`?` と `#` から後は落とす）。違えば undefined。 */
export function inStore(env: NodeJS.ProcessEnv, url: string): string | undefined {
  const base = [pagesUrl(env), ...LEGACY_PAGES_URLS].find(b => url.startsWith(`${b}/`));
  return base === undefined ? undefined : url.slice(base.length + 1).replace(/[?#].*$/, '');
}

/** URL が置き場のページか file を指しているか。 */
export const isPageUrl = (env: NodeJS.ProcessEnv, url: string): boolean => inStore(env, url) !== undefined;

/** {@link pagesRequest} の答え。 */
export interface Reply {
  body: string
  /** HTTP の code（つながらなければ 000）。 */
  code: string
  /** 置き場が、送り手（sessionRef）を castlist に登録の無い物として断った（400 の fieldList に /sessionRef）。 */
  unknownSender?: boolean
  /** 置き場が 2xx を返したのに、本文を読めなかった時の状態の数（code は 000。応えない時と分けたい呼ぶ側が見る）。 */
  unreadable?: number
}

/** 置き場の物（ページか file）の本文を、URL で curl で取り、out の path に書く。HTTP の code を返す（つながらなければ 000）。 */
function fetchBody(ctx: Context, storePath: string, out: string): string {
  const result = ctx.exec('curl', ['-sS', '--max-time', TIMEOUT, '-w', '%{http_code}', '-o', out, `${pagesUrl(ctx.env)}${storePath}`]);
  const code = result.stdout.trim();
  return result.status !== 0 || code === '' ? '000' : code;
}

/**
 * 生成した artifact-shelf の client を作る（artifact-shelf の client を作る所は、ここだけ）。送り直さず、時間切れは本文を取る curl と同じ（TIMEOUT）。誤りの文は日本語を頼む（askingJapanese）。
 * requestHandler は試験が偽の HTTP を差し込む所。
 */
export function artifactShelfClient(url: string, requestHandler?: HttpHandler): ArtifactShelf.ArtifactShelfClient {
  const { ArtifactShelfClient } = artifactShelfApi();
  return askingJapanese(withoutAwsMiddleware(new ArtifactShelfClient(clientConfig(url, Number(TIMEOUT) * 1000, requestHandler))));
}

/**
 * 生成した message-records の client を作る（message-records の client を作る所は、ここだけ）。作りは {@link artifactShelfClient} と同じ。
 */
export function messageRecordsClient(url: string, requestHandler?: HttpHandler): MessageRecords.MessageRecordsClient {
  const { MessageRecordsClient } = messageRecordsApi();
  return askingJapanese(withoutAwsMiddleware(new MessageRecordsClient(clientConfig(url, Number(TIMEOUT) * 1000, requestHandler))));
}

/**
 * 新しい置き場が、castlist に登録の無い送り手を断る訳の頭（message-records の docs/src/next.md の「送り手」）。
 * 日本語の字で見分ける: roster はいつも日本語を頼む（clients.ts の askingJapanese）ので、置き場の既定の言語が英語でも、この字で届く（AI-48）。
 */
const UNREGISTERED = 'castlist に登録の無い送り手';

/**
 * 送り手を castlist に登録の無い物として断った答えか（senderRefused の「登録されてから打ち直す」の訳にする物）。fieldList に /sessionRef があり、訳が UNREGISTERED で始まる時だけ。
 * sessionRef の形の誤りも /sessionRef の 400 だが、打ち直しても通らないので、「登録されてから打ち直す」の訳にしない。
 */
const unknownSender = (sent: { message: string, fields: string[] }): boolean => sent.fields.includes('/sessionRef') && sent.message.startsWith(UNREGISTERED);

/** NotFound でない 404（UnknownOperationException・誤りの型の無い 404）の訳: この roster の呼ぶ操作を持たない置き場（定義より古い版）が答えた物。 */
const OUTDATED = '置き場が、この roster の呼ぶ操作を持たない（置き場（artifact-shelf）の版が、この roster の .artifact-shelf-version より古い。置き場の版を上げるよう roster ask devops で頼む）';
/** 送った記録の写し（PutMessage）で同じ 404 が返った時の訳: 送った先が message-records でない（$ROSTER_MESSAGES_URL の誤り）か、message-records が古い。 */
const OUTDATED_MESSAGES = 'メッセージの記録の先が、この roster の呼ぶ操作を持たない（$ROSTER_MESSAGES_URL が message-records（前の名 pagetray）を指していないか、その版が、この roster の .message-records-version より古い）';

/**
 * clients.ts の sendOnce の答えを Reply の形にする（本文は shape で JSON の形にした字、code は状態の数）。答えの無い物と、2xx なのに本文を読めない答えは 000（つながらない時と同じ）。
 * 誤りの答えの本文は `{"error": <message>}`（reason が読む形）にする。送り手を断った 400（fieldList に /sessionRef）には unknownSender を付ける。
 */
function replyOf<O extends { $metadata: { httpStatusCode?: number } }>(sent: Sent<O>, shape: (out: O) => unknown): Reply {
  if (sent.kind === 'down') return { body: '', code: '000', ...(sent.status === undefined ? {} : { unreadable: sent.status }) };
  if (sent.kind === 'failed') return { body: JSON.stringify({ error: sent.message }), code: String(sent.code), ...(unknownSender(sent) ? { unknownSender: true } : {}) };
  return { body: JSON.stringify(shape(sent.out)), code: String(sent.out.$metadata.httpStatusCode ?? 200) };
}

/** 生成した artifact-shelf の client で、置き場（$ROSTER_PAGES_URL）に 1 つ送る（送る 1 回は TIMEOUT で切る）。 */
async function viaShelf<O extends { $metadata: { httpStatusCode?: number } }>(ctx: Context, send: (client: ArtifactShelf.ArtifactShelfClient, api: typeof ArtifactShelf, options: { abortSignal: AbortSignal }) => Promise<O>, shape: (out: O) => unknown): Promise<Reply> {
  return replyOf(await sendOnce(() => ctx.clients.artifactShelf(pagesUrl(ctx.env)), (client, options) => send(client, artifactShelfApi(), options), { server: 'artifact-shelf', wait: Number(TIMEOUT) * 1000, outdated: OUTDATED }), shape);
}

/** 生成した message-records の client で、メッセージの記録（$ROSTER_MESSAGES_URL）に 1 つ送る（送る命令を待たせないよう、MESSAGE_WAIT で切る）。 */
async function viaMessageRecords<O extends { $metadata: { httpStatusCode?: number } }>(ctx: Context, send: (client: MessageRecords.MessageRecordsClient, api: typeof MessageRecords, options: { abortSignal: AbortSignal }) => Promise<O>, shape: (out: O) => unknown): Promise<Reply> {
  return replyOf(await sendOnce(() => ctx.clients.messageRecords(messagesUrl(ctx.env)), (client, options) => send(client, messageRecordsApi(), options), { server: 'message-records', wait: MESSAGE_WAIT, outdated: OUTDATED_MESSAGES }), shape);
}

/**
 * 新しい API の記録（ページか file）を、roster の記録の形にする（page.ts の PageRecord・file.ts の FileRecord。欄は snake_case）。番号 n は数に、送り手の session は無ければ null（未確認）。
 * 置く答えの url・location は、記録に無いので落とす。
 */
function recordOf(record: object): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(toSnake(record) as Record<string, unknown>).filter(([k]) => k !== 'url' && k !== 'location'));
  const sender = rest.sender as Record<string, unknown> | undefined;
  return { ...rest, n: Number(rest.n), ...(sender === undefined ? {} : { sender: { session: null, ...sender } }) };
}

/**
 * 置き場の API の要求（引数は snake_case の名で書く。inputOf が新しい API の名にする）。返事の状態（state・on）とレビューの印は、ページ 1 枚（project・key・kind・n）を引数で名指す。
 * file を置く時の contentType は、file.ts の拡張子の表の Content-Type。
 * PutMessage（送った記録の写し。pagetray 1.1.0 から）は、project・id と送り手を引数で、記録の欄を message で渡す。
 */
export type PagesRequest =
  | { op: 'CreatePage', query: URLSearchParams, source: { file: string } | { text: string } }
  | { op: 'ListPages' | 'DeletePages' | 'ListFiles' | 'DeleteFiles' | 'SetReplyState', query: URLSearchParams }
  | { op: 'CreateFile', query: URLSearchParams, file: string, contentType: string }
  | { op: 'AddReviewMarks', query: URLSearchParams, marks: { verdict?: string, targets: string[] } }
  | { op: 'PutMessage', query: URLSearchParams, message: Omit<MessageRecords.PutMessageCommandInput, 'project' | 'id' | 'sessionIssuer' | 'sessionRef'> };

/** 要求の引数の名 → 新しい API の名（ここに無い名は、どちらも同じ）。 */
const RENAMED: Record<string, string> = { created_at: 'createdAt', session_issuer: 'sessionIssuer', session_ref: 'sessionRef' };

/** 要求の引数を、新しい API の入力にする（時刻は Date）。 */
function inputOf(query: URLSearchParams, skip: string[] = []): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [name, value] of query) {
    if (skip.includes(name)) continue;
    const to = RENAMED[name] ?? name;
    input[to] = to === 'createdAt' ? new Date(value) : value;
  }
  return input;
}

/** 一覧の 1 頁の上限（新しい API の maxResults）。 */
const PAGE_MAX = 1000;

/**
 * 一覧（ListPages・ListFiles）を、limit の数まで nextToken で辿って読む（1 から 1000 に丸める。既定は 100）。sort の created_at は createdAt。
 * 答えは `{"pages": […]}`・`{"files": […]}` の形。
 */
async function listAll(ctx: Context, op: 'ListPages' | 'ListFiles', query: URLSearchParams): Promise<Reply> {
  const limit = Number.parseInt(query.get('limit') ?? '', 10);
  const want = Math.min(Math.max(Number.isNaN(limit) ? 100 : limit, 1), PAGE_MAX);
  const filter = inputOf(query, ['limit']);
  if (typeof filter.sort === 'string') filter.sort = filter.sort.replace('created_at', 'createdAt');
  const items = op === 'ListPages' ? 'pages' : 'files';
  const rows: Record<string, unknown>[] = [];
  let nextToken: string | undefined;
  do {
    const input = { ...filter, maxResults: want - rows.length, ...(nextToken === undefined ? {} : { nextToken }) };
    let token: string | undefined;
    const r = await viaShelf<ArtifactShelf.ListPagesCommandOutput | ArtifactShelf.ListFilesCommandOutput>(
      ctx,
      (client, api, options) => op === 'ListPages'
        ? client.send(new api.ListPagesCommand(input as ArtifactShelf.ListPagesCommandInput), options)
        : client.send(new api.ListFilesCommand(input as ArtifactShelf.ListFilesCommandInput), options),
      (out) => {
        token = out.nextToken;
        return { [items]: ('pages' in out ? out.pages : out.files) ?? [] };
      },
    );
    if (r.code !== '200') return r;
    rows.push(...((JSON.parse(r.body) as Record<string, object[]>)[items] ?? []).map(recordOf));
    nextToken = token;
  } while (nextToken !== undefined && rows.length < want);
  return { body: JSON.stringify({ [items]: rows }), code: '200' };
}

/**
 * 置き場の API に頼む（ページと file を置く・探す・消す・返事の状態とレビューの印を書く・送った記録を写す）。送った記録の写しは message-records の、ほかは artifact-shelf の生成した client で送る。
 * 答えは Reply の形（記録は snake_case の欄の名。誤りは `{"error": …}` の本文）。
 */
export async function pagesRequest(ctx: Context, request: PagesRequest): Promise<Reply> {
  const input = inputOf(request.query);
  switch (request.op) {
    case 'CreatePage': {
      const { source } = request;
      const body = 'file' in source ? readFileSync(source.file) : Buffer.from(source.text);
      return viaShelf(ctx, (client, api, options) => client.send(new api.CreatePageCommand({ ...input, body } as unknown as ArtifactShelf.CreatePageCommandInput), options), recordOf);
    }
    case 'CreateFile': {
      const body = readFileSync(request.file);
      return viaShelf(ctx, (client, api, options) => client.send(new api.CreateFileCommand({ ...input, contentType: request.contentType, body } as unknown as ArtifactShelf.CreateFileCommandInput), options), recordOf);
    }
    case 'ListPages': case 'ListFiles': return listAll(ctx, request.op, request.query);
    case 'DeletePages':
      return viaShelf(ctx, (client, api, options) => client.send(new api.DeletePagesCommand(input as unknown as ArtifactShelf.DeletePagesCommandInput), options), out => ({ removed: out.removed ?? [] }));
    case 'DeleteFiles':
      return viaShelf(ctx, (client, api, options) => client.send(new api.DeleteFilesCommand(input as unknown as ArtifactShelf.DeleteFilesCommandInput), options), out => ({ removed: out.removed ?? [] }));
    case 'SetReplyState':
      return viaShelf(ctx, (client, api, options) => client.send(new api.SetReplyStateCommand(input as unknown as ArtifactShelf.SetReplyStateCommandInput), options), recordOf);
    case 'AddReviewMarks': {
      const { marks } = request;
      return viaShelf(ctx, (client, api, options) => client.send(new api.AddReviewMarksCommand({ ...input, ...marks } as unknown as ArtifactShelf.AddReviewMarksCommandInput), options), recordOf);
    }
    case 'PutMessage': {
      const { message } = request;
      // 答えの記録は使わない（呼ぶ側は、置けたか（201・200）だけを見る）。
      return viaMessageRecords(ctx, (client, api, options) => client.send(new api.PutMessageCommand({ ...input, ...message } as unknown as MessageRecords.PutMessageCommandInput), options), () => ({}));
    }
  }
}

/** 置き場の誤りの答え（`{"error": "…"}`）から文を取り出す。JSON でなければ本文のまま。 */
export function reason(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: unknown };
    if (typeof parsed.error === 'string') return parsed.error;
  }
  catch { /* JSON でない答えは、そのまま出す */ }
  return body.trim();
}

/** 置き場が応えない時の文。 */
export const down = (ctx: Context, what: string): TpmError =>
  new TpmError(`置き場（${pagesUrl(ctx.env)}）が応えません。${what}置き場を起こすよう roster ask devops で頼んでください`);

/**
 * 置く人を指す付随する id（要求の引数の `session_issuer`・`session_ref`。新しい API の sessionIssuer・sessionRef）。置き場は受けたその時に castlist に送り手を聞いて残す。
 * castlist の設定があり、打った会話の id（session.ts の currentSession）がある時だけ付ける（issuer と鍵は、session を登録する時と同じ）。どちらかが無ければ空（今までどおり付けない）。
 */
export function sender(ctx: Context): Record<string, string> {
  const ref = currentSessionRef(ctx.env);
  if (castlistUrl(ctx) === undefined || ref === undefined) return {};
  return { session_issuer: issuerOf(ctx), session_ref: ref };
}

/**
 * 送り手を付けて置いた要求を、置き場が castlist に聞いた答えで断った時の文（what はページか file）。断っていなければ（送り手を付けていない・503 でも unknownSender でもない）undefined。
 * 503 は、訳が castlist の物（「castlist に聞けない…」）の時だけ置き場が castlist に聞けない、unknownSender（fieldList に /sessionRef のある 400）は castlist に登録の無い session。
 * ほかの 503（置き場の守りの時間切れ「時間がかかりすぎた」など）は castlist の訳にせず、呼ぶ側が置き場の訳のまま出す（AI-59 の段 7。大きいページの時間切れを
 * 「castlist に送り手を聞けませんでした」と出し、メンバーも TPM メンバーも原因を取り違えた。台帳 #765・#767）。
 * どれも置き場は何も置いていない。打ち直すのはメンバーで、roster は送り直さない。
 */
export function senderRefused(ctx: Context, query: URLSearchParams, reply: Pick<Reply, 'code' | 'unknownSender' | 'body'>, what: string): TpmError | undefined {
  const { code } = reply;
  const ref = query.get('session_ref');
  if (ref === null) return undefined;
  if (code === '503' && reason(reply.body).includes('castlist')) return new TpmError(`置き場（${pagesUrl(ctx.env)}）が castlist に送り手を聞けませんでした（503）。${what}。${upgradeNotice(ctx) ?? 'castlist が起きてから打ち直してください。続く時は roster report incident で台帳に挙げてください'}`);
  if (reply.unknownSender === true) return new TpmError(`この session（${ref}）は castlist に登録が無いと、置き場が答えました（${code}）。${what}。session は guard が Bash・Monitor の前に登録するので、打ち直してください。続く時は roster report incident で台帳に挙げてください`);
  return undefined;
}

/** 自分の居場所の宛先（メンバーは名簿、TPM メンバーは tpm.jsonc）。わからなければ空。 */
export function selfAddress(ctx: Context): string {
  const own = keyOf(ctx.env);
  const record: RoleRecord | TpmRecord | undefined = own ? readRole(ctx, own) : ctx.state.read<TpmRecord>('tpm.jsonc');
  const address = record?.address ?? '';
  return WORKSPACE.test(address) ? address : '';
}

/**
 * 置く物の project と Key を確かめる。project は $ROSTER_PROJECT、無ければ今いる folder。roster を使う project の印（設定の file・TPM メンバーが起きた印）が無い folder なら、
 * scratchpad などから打った置き間違い（その folder の名が別の project になる）なので止める。Key は keyOption、無ければ $ROSTER_KEY（メンバー）。
 * 返すのは課題の Key（元の字）。置き場に送る時は pageKey で folder の名にする。
 */
export function requireKey(ctx: Context, keyOption?: string): string {
  if (!existsSync(rolesConfigFile(ctx.project)) && ctx.state.read('tpm.jsonc') === undefined) {
    throw new TpmError(`roster を使う project の folder ではありません: ${ctx.project}（.claude/roles/config.jsonc も、TPM メンバーが起きた印も無い）。project の folder で打つか、$ROSTER_PROJECT に project の path を付けてください`);
  }
  // Staff Engineer メンバー（名簿の Key は <課題の Key>.staff）は、見ている課題の Key の folder に置く。
  const own = keyOf(ctx.env);
  const key = keyOption ?? (own === undefined ? undefined : subjectOf(readRole(ctx, own) ?? { key: own }));
  if (!key) throw new TpmError('課題の Key がわかりません。TPM メンバーは --key <Key> を付けてください');
  requirePageKey(key);
  return key;
}

/** 課題の Key を、置き場の folder の名（pageKey）にする。替えても folder の名にならない字があれば止める。 */
export function requirePageKey(key: string): string {
  const folder = pageKey(key);
  if (!KEY.test(folder)) throw new TpmError(`課題の Key に使えない字があります: ${key}`);
  return folder;
}

/** 置き場の中の path（`/<project>/…`）の、控えの path。 */
export const localPath = (ctx: Context, storePath: string): string => join(pagesDir(ctx.env), ...storePath.split('/').filter(part => part !== ''));

/** 控えに写す。置き場の番号が正しいので、控えに別の中身が残っていたら（置き場を通さずに置かれた物）、消さずに退ける。 */
export function writeCopy(ctx: Context, path: string, body: Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path) && !readFileSync(path).equals(body)) renameSync(path, `${path}.replaced-${ctx.now().toISOString().replaceAll(':', '')}`);
  writeFileSync(path, body);
}

/** 置き場の物（ページか file）を取り、控えの path に書く。200 のほかは書かず、途中の file も残さない。HTTP の code を返す。 */
// 今は curl を spawnSync で打つので、待つ物は無い。形だけ非同期にしておく（呼ぶ側を替えずに、Promise を返す HTTP の client に替えられるように）。
// eslint-disable-next-line @typescript-eslint/require-await
export async function fetchTo(ctx: Context, storePath: string, path: string): Promise<string> {
  mkdirSync(dirname(path), { recursive: true });
  const partial = `${path}.part-${process.pid}`;
  try {
    const code = fetchBody(ctx, storePath, partial);
    if (code === '200') renameSync(partial, path);
    return code;
  }
  finally {
    rmSync(partial, { force: true });
  }
}

/** 取り込みで、置き場にもうある番号（409）の中身を、控えと比べる。消した番号（410）なら removed、同じなら same、違えば conflict。 */
// eslint-disable-next-line @typescript-eslint/require-await
export async function compareStored(ctx: Context, storePath: string, file: string): Promise<'removed' | 'same' | 'conflict'> {
  const copy = `${file}.check-${process.pid}`;
  try {
    const code = fetchBody(ctx, storePath, copy);
    if (code === '410') return 'removed';
    if (code !== '200') throw code === '000' ? down(ctx, '') : new TpmError(`置き場が ${storePath} に ${code} を返しました`);
    return readFileSync(copy).equals(readFileSync(file)) ? 'same' : 'conflict';
  }
  finally {
    rmSync(copy, { force: true });
  }
}

/** 控えの file か folder を消し、空になった上の folder（控えの folder の中だけ）も消す。 */
export function removeLocal(dir: string, path: string): void {
  rmSync(path, { recursive: true, force: true });
  for (let parent = dirname(path); parent.startsWith(`${dir}/`); parent = dirname(parent)) {
    if (!existsSync(parent) || readdirSync(parent).length > 0) break;
    rmdirSync(parent);
  }
}
