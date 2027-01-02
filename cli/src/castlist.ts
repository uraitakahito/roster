// castlist（別の repo。127.0.0.1 で待つ、セッションの台帳のサーバー）への組み込み。API は castlist の Smithy の定義（cli/gen/model/castlist/castlist.smithy）。
// セッションは Claude Code の session 1 つ（メンバー・TPM メンバー・Auditor）と、人の HUMAN。roster は、登録・出来事・線・model と effort を送る。
// 設定（config.jsonc の castlist か $ROSTER_CASTLIST_URL）が無ければ、どれも何もしない。
// 送るのは生成した client（cli/gen/castlist-client/。castlist 1.0.0 の新しい API）。castlist を起こすのは HUMAN だけで、止まっていれば打つ 1 行を出す。
// 書く物（登録・出来事・線・model と effort）は registerSession・putRecord、読む物（/healthz・セッション・線・監査の検索）は requireUp と castlist-query.ts の query が送る。
// 答えは Reply の形にする（本文は前の API の形。呼ぶ側は替えない）。
import type { HttpHandler } from '@smithy/core/protocols';
import type { DocumentType } from '@smithy/types';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type * as Castlist from '../gen/castlist-client/dist-types/index.js';
import { askingJapanese, castlistApi, clientConfig, sendOnce, withoutAwsMiddleware } from './clients.ts';
import type { RolesConfig } from './config.ts';
import type { Context } from './context.ts';
import { isHumanDirect, type Cli, type RoleName } from './protocol.ts';
import { outNameOf } from './out-name.ts';
import { isRepoMember, readRole } from './roster.ts';
import { TpmError } from './skill-sets.ts';
import { envOf } from './env.ts';
import { pinnedImage } from './images.ts';
import { alive } from './owned-lock.ts';
import { shellQuote } from './shell.ts';
import { SESSION_TYPES, sessionRef } from './session.ts';
import { keyOf, roleOf, rowKeyOf, tpmRoleOf } from './self.ts';
import { WIRE_HUMAN } from './wire-names.ts';

/** castlist の volume（1.0.0 から）。 */
export const CASTLIST_VOLUME = 'castlist-data-v1';
/** castlist の docs（動かし方）。 */
export const CASTLIST_DOCS = 'https://uraitakahito.github.io/castlist/';

/**
 * HUMAN（利用者）のセッションの鍵の付随する id。前の鍵は tpm.person:ceo（local-78 まで）と tpm.person:product-manager（t-pdu8 の C2 まで）で、
 * castlist には前の鍵のセッションが残る。
 */
export const HUMAN_REF = 'tpm.person:human';

/** 送り手の時計と castlist の時計の差の上限（ミリ秒）。超えたら、台帳に挙げるよう 1 行出す。 */
const MAX_SKEW_MS = 2000;
/** /healthz を待つ秒（起こす前に見るので、長くは待たない）。 */
const HEALTH_TIMEOUT = 1;
/** 書く要求と、監査の検索を読む要求を待つ秒（castlist は 1 つの問い合わせを 5 秒で切る）。 */
const REQUEST_TIMEOUT = 6;
/** 名の接頭辞の長さの上限（castlist の決まり）。 */
const PREFIX_LIMIT = 32;
/** issuer の長さの上限（castlist の決まり）。 */
const ISSUER_LIMIT = 64;

/** 役割の、名の接頭辞に使う略。 */
const ROLE_ABBREV = {
  'tpm': 'tpm',
  'director': 'director',
  'software-engineer': 'swe',
  'tech-lead': 'lead',
  'devops-engineer': 'devops',
  'sustaining-engineer': 'sus',
  'staff-engineer': 'staff',
  'visual-designer': 'design',
  'auditor': 'audit',
  'managing-editor': 'editor',
} as const satisfies Record<RoleName, string>;

/** castlist の URL が受ける形（roster と同じ host の中だけ）。 */
const URL_FORM = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/;

/** castlist の URL（末尾の / は落とす）。$ROSTER_CASTLIST_URL、無ければ project の folder の設定の castlist。どちらも無ければ undefined（castlist に何も送らない）。 */
export function castlistUrl(ctx: Pick<Context, 'env' | 'config'>): string | undefined {
  const url = envOf(ctx.env, 'CASTLIST_URL') || ctx.config.castlist;
  if (url === undefined) return undefined;
  if (!URL_FORM.test(url)) throw new TpmError(`$ROSTER_CASTLIST_URL は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください: ${url}`);
  return url.replace(/\/+$/, '');
}

/** 画面のサーバー（lightboard。board.ts）の URL の既定（8803 番。callboard から引き継いだ口）。 */
export const CALLBOARD_URL = 'http://127.0.0.1:8803';

/**
 * 画面のサーバー（lightboard）の URL（末尾の / は落とす）。セッションのパネル（時系列の画面）などの画面は、castlist でなく画面のサーバーにある
 * （castlist は 2.0.0 から画面を持たない）。$ROSTER_CALLBOARD_URL（前の画面のサーバーの名のまま。替えると使う側の設定が切れる）、無ければ既定。
 * roster は画面のサーバーに何も送らない（人に見せる URL を組むだけ）。
 */
export function callboardUrl(ctx: Pick<Context, 'env'>): string {
  const url = envOf(ctx.env, 'CALLBOARD_URL') ?? CALLBOARD_URL;
  if (!URL_FORM.test(url)) throw new TpmError(`$ROSTER_CALLBOARD_URL は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください: ${url}`);
  return url.replace(/\/+$/, '');
}

/** 警告に書く、足す 1 行の URL（castlist の docs の「動かす」の既定の port）。 */
export const SUGGESTED_URL = 'http://127.0.0.1:8802';
/** 警告の枠の線。 */
const RULE = '━'.repeat(40);

/**
 * castlist を設定していない時に、roster start と roster hello が出す警告の枠（設定していれば空）。
 * 決め方は castlistUrl と同じ（送らない時にだけ出す）。設定の file が無ければ、作って書くよう言い分ける。
 * 足すのは HUMAN が決めることなので、どのメンバーの名乗りにも、誰が足すかを添える。直下の folder の設定にだけ castlist があれば、読まないことを名指す（project の folder の設定だけが効くため）。
 */
export function missingCastlistWarning(ctx: Pick<Context, 'env' | 'config'>): string[] {
  if (castlistUrl(ctx) !== undefined) return [];
  const [own, ...folders] = ctx.config.sources;
  const unread = folders.filter(s => s.config.castlist !== undefined).map(s => s.name);
  return [
    RULE,
    '⚠ 警告: castlist（セッションの台帳）を設定していません',
    own?.exists === true
      ? `  ${own.file} に castlist の行が無いので、この project のメンバーは castlist に何も送りません（画面のサーバーの時系列の画面に出ません）。`
      : `  ${own?.file ?? '.claude/roles/config.jsonc'} が無いので、この project のメンバーは castlist に何も送りません（画面のサーバーの時系列の画面に出ません）。`,
    own?.exists === true ? `  足す 1 行: "castlist": "${SUGGESTED_URL}"` : `  作って書く 1 行: { "castlist": "${SUGGESTED_URL}" }`,
    ...(unread.length === 0 ? [] : [`  （直下の folder の設定に castlist がありますが、読みません: ${unread.join('・')}）`]),
    '  （足すかは HUMAN が決める。メンバーは何もしなくてよい。TPM メンバーが伝える）',
    RULE,
  ];
}

/** 行を強める（赤の太字）。出す先が terminal で、NO_COLOR が無い時だけ（file や pipe に色の符号を混ぜない）。 */
export function emphasize(lines: string[], out: { isTTY: boolean, env: NodeJS.ProcessEnv }): string[] {
  if (!out.isTTY || (out.env.NO_COLOR ?? '') !== '') return lines;
  return lines.map(line => `\u001b[1;31m${line}\u001b[0m`);
}

/** 英小文字・数字・- だけにする（castlist の名の接頭辞の字）。 */
const slug = (text: string): string => text.toLowerCase().replaceAll(/[^a-z0-9-]+/g, '-').replaceAll(/-+/g, '-').replace(/^-|-$/g, '');

/** 頭の字を残し、後ろに suffix を付けて limit 字に収める。 */
const fit = (head: string, suffix: string, limit: number): string => `${head.slice(0, limit - suffix.length).replace(/-$/, '')}${suffix}`;

/**
 * issuer（セッションの名の番号を数える単位）。`tpm.` と状態の folder の名（project の path から作る。英小文字にし、castlist の受ける字に替える）。
 * castlist の上限（64 字）を超える名は、頭を残して元の名の hash を足す（別の project と重ならないように）。
 */
export function castlistIssuer(stateDir: string): string {
  const key = basename(stateDir);
  const issuer = `tpm.${key.toLowerCase().replaceAll(/[^a-z0-9.-]/g, '-')}`;
  if (issuer.length <= ISSUER_LIMIT) return issuer;
  return fit(issuer, `-${createHash('sha256').update(key).digest('hex').slice(0, 8)}`, ISSUER_LIMIT);
}

/** Key を持つメンバーの名の接頭辞（`<Key>-<役割の略>`。castlist の接頭辞は `.` を受けないので `-` でつなぐ）。 */
export function memberPrefix(key: string, role: RoleName): string {
  return fit(slug(key) || 'member', `-${ROLE_ABBREV[role]}`, PREFIX_LIMIT);
}

/**
 * 班に 1 人のメンバー（TPM メンバー・Director・Auditor・Managing Editor）の名の接頭辞（`<班の folder の名>-tpm`・`engineering-director` など）。
 * TPM 側の行の Key（`tpm/<班の folder の名>`）は組織の中で重ならないので、班の名と役から作る接頭辞も重ならない（t-wr54）。
 */
export function projectPrefix(project: string, member: 'tpm' | 'director' | 'audit' | 'editor'): string {
  return fit(slug(basename(project)) || 'project', `-${member}`, PREFIX_LIMIT);
}

/** castlist の答え。ok の text は答えの本文の字のまま（--json で出す）。down は、つながらない・時間内に答えない。busy は 503（混んでいる）。 */
export type Reply = { kind: 'ok', code: number, body: unknown, text: string } | { kind: 'down' } | { kind: 'busy' } | { kind: 'refused', code: number, error: string };

/**
 * 生成した castlist の client を作る（castlist の client を作る所は、ここだけ）。送り直さず、時間切れは REQUEST_TIMEOUT。
 * Host は URL の名と port（castlist は 127.0.0.1・localhost でない Host を断る）で、Origin は付けない。誤りの文は日本語を頼む（askingJapanese）。requestHandler は試験が偽の HTTP を差し込む所。
 */
export function castlistClient(url: string, requestHandler?: HttpHandler): Castlist.CastlistClient {
  const { CastlistClient } = castlistApi();
  return askingJapanese(withoutAwsMiddleware(new CastlistClient(clientConfig(url, REQUEST_TIMEOUT * 1000, requestHandler))));
}

/** NotFound でない 404（UnknownOperationException・誤りの型の無い 404）の訳: この roster の呼ぶ操作を持たない castlist（定義より古いバージョン）が答えた物。 */
const OUTDATED = 'castlist が、この roster の呼ぶ操作を持たない（castlist のバージョンが、この roster の .castlist-version より古い。castlist のバージョンを上げる。HUMAN に伝える）';

/** castlist に送る要求の周り（状態の folder の issuer・時計・生成した client）。 */
export type Sender = Pick<Context, 'state' | 'now' | 'clients'>;

/**
 * 生成した client で 1 つ送り（clients.ts の sendOnce）、答えを Reply の形にする。本文は shape で前の API の本文の形に合わせ、text はその JSON。
 * code は、答えの status（書く物）か、HTTP の状態の数（読む物）。wait は送る 1 回の全部の上限の秒（/healthz は HEALTH_TIMEOUT）。
 * 答えの無い物と読めない 2xx は down、503（Unavailable）は busy、ほかの誤りは refused（訳は本文の message。型の無い 404 はバージョンが合わないと言う）。
 * shape が unreadable を投げた 2xx（要る欄が無い・空）も、読めない 2xx として down にする。
 */
export async function viaNext<O extends { $metadata: { httpStatusCode?: number } }>(ctx: Pick<Context, 'clients'>, url: string, send: (client: Castlist.CastlistClient, api: typeof Castlist, options: { abortSignal: AbortSignal }) => Promise<O>, shape: (out: O) => unknown, wait: number = REQUEST_TIMEOUT): Promise<Reply> {
  const sent = await sendOnce(() => ctx.clients.castlist(url), (client, options) => send(client, castlistApi(), options), { server: 'castlist', wait: wait * 1000, outdated: OUTDATED });
  if (sent.kind === 'down') return { kind: 'down' };
  if (sent.kind === 'failed') return sent.code === 503 ? { kind: 'busy' } : { kind: 'refused', code: sent.code, error: sent.message };
  let body: unknown;
  try {
    body = shape(sent.out);
  }
  catch (e) {
    if (e instanceof Unreadable) return { kind: 'down' };
    throw e;
  }
  const status = (sent.out as { status?: unknown }).status;
  return { kind: 'ok', code: typeof status === 'number' ? status : sent.out.$metadata.httpStatusCode ?? 200, body, text: JSON.stringify(body) };
}

/** shape が投げる、読めない答えの印（viaNext が down にする）。 */
class Unreadable extends Error {}

/**
 * 答えの要る欄の字。無い・空なら、読めない答えとして viaNext の外へ投げる（down）。
 * 生成した client は、答えに無い欄も空の字で埋めることがあるので、空も無いとみなす（既定の値で黙って進めない）。
 */
export function need(value: string | undefined, name: string): string {
  if (value === undefined || value === '') throw new Unreadable(`castlist の答えに ${name} が無い`);
  return value;
}

/** 登録するセッション（欄の名は新しい API の名。issuer と送り手の時刻は registerSession が足す）。 */
export interface SessionInput {
  kind: 'ai' | 'human'
  namePrefix: string
  labels: Record<string, string>
  /** 付随する id（初めの物が鍵）。 */
  bindings: { type: string, value: string }[]
  /** 頼んだ model と effort。 */
  settings?: { model: string, effort: string }
  /** セッションを動かす CLI（castlist 6.1.0 から。castlist は、セッションを新しく作った時だけ書き、在るセッションでは読まない）。 */
  cli?: Cli
  /**
   * 外へ書く名（castlist 7.3.0 から。Jira の `ABC-12` か GitHub の `owner/repo#12`。名簿の行の外へ書く名。t-ga44）。castlist は新しく作った時だけ書く。
   * heptascope と lightboard が、名簿の Key（ラベル `tpm.key`）と別に、git の branch の頭の Key と使用量を結ぶのに読む。
   */
  externalKey?: string
}

/**
 * セッションを登録する（RegisterSession。POST /api/sessions）。
 * ok の本文は id・name・kind・created。答えに session の id か名が無い・空なら、読めない答え（down）。
 */
export async function registerSession(ctx: Sender, url: string, session: SessionInput): Promise<Reply> {
  const issuer = issuerOf(ctx);
  const sentAt = ctx.now();
  return viaNext(ctx, url, (client, api, options) => client.send(new api.RegisterSessionCommand({ issuer, ...session, sentAt }), options), (out) => {
    const { id, name, ...rest } = out.session ?? {};
    return { id: need(id, 'session.id'), name: need(name, 'session.name'), ...rest, created: out.created };
  });
}

/** 送り手が id を決めて足す物の本文（issuer と送り手の時刻は putRecord が足す）。 */
export interface RecordInput {
  /** 出来事。 */
  events: { by: string, type: string, detail: Record<string, unknown> }
  /** 線。 */
  links: { type: string, from: string, to: string }
  /** model と effort。 */
  settings: { by: string, model: string, effort: string, source: string }
}

/** 答えの $metadata と status を除いた、足した行。 */
const rowOf = (out: object): Record<string, unknown> => Object.fromEntries(Object.entries(out).filter(([k]) => k !== '$metadata' && k !== 'status'));

/**
 * 出来事・線・model と effort を、決めた id で足す（PutEvent・PutLink・PutSetting。PUT /api/<kind>/<id>）。
 * 同じ id で本文が違えば 409（refused）。
 */
export async function putRecord<K extends keyof RecordInput>(ctx: Sender, url: string, kind: K, id: string, body: RecordInput[K], at?: Date): Promise<Reply> {
  const issuer = issuerOf(ctx);
  // 送り直しても同じ本文になるよう、送り手の時刻を決めて渡せる（圧縮の出来事は hook の時刻。castlist は同じ id で違う本文を 409 で断る）。
  const sentAt = at ?? ctx.now();
  return viaNext<Castlist.PutEventCommandOutput | Castlist.PutLinkCommandOutput | Castlist.PutSettingCommandOutput>(ctx, url, (client, api, options) => {
    switch (kind) {
      case 'events': {
        const { detail, ...rest } = body as RecordInput['events'];
        return client.send(new api.PutEventCommand({ eventId: id, issuer, ...rest, detail: detail as DocumentType, sentAt }), options);
      }
      case 'links': return client.send(new api.PutLinkCommand({ linkId: id, issuer, ...body as RecordInput['links'], sentAt }), options);
      default: return client.send(new api.PutSettingCommand({ settingId: id, issuer, ...body as RecordInput['settings'], sentAt }), options);
    }
  }, rowOf);
}

/** トークンの使用量の 1 行の本文（欄の名は castlist の PutUsage の名。issuer は putUsage が足す）。 */
export interface UsageInput {
  by: string
  model: string
  /** その行の API リクエストの effort（castlist 6.1.0 から。分からない行は無い）。 */
  effort?: string
  agent?: string
  speed: string
  serviceTier: string
  fromAt: Date
  toAt: Date
  /** API リクエストの数（castlist 3.0.0 から要る欄。前の名は turns）。 */
  apiRequestCount: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWrite5mTokens: number
  cacheWrite1hTokens: number
  webSearchRequests: number
  webFetchRequests: number
  costMicroUsd: number
  /** 額の内訳（castlist 2.3.0 から。5 つの和は costMicroUsd）。 */
  inputCostMicroUsd: number
  outputCostMicroUsd: number
  cacheReadCostMicroUsd: number
  cacheWrite5mCostMicroUsd: number
  cacheWrite1hCostMicroUsd: number
  /** 区間で最大の total input tokens（castlist 3.0.0 から要る欄。前の名は maxContext）。 */
  peakTotalInputTokens: number
  buckets: { bucket: number, apiRequestCount: number, costMicroUsd: number }[]
  /** 長い入力の割増の数・余分の額・境（castlist 6.4.0 から。値段の表に無い model の行と、前のバージョンの roster が控えた行には無い）。 */
  longRequestCount?: number
  longExtraCostMicroUsd?: number
  longThresholdTokens?: number
}

/**
 * トークンの使用量を 1 行足す（PutUsage。PUT /api/usage/<id>。castlist 2.1.0 から）。
 * 送り手の時刻は、呼ぶ側が渡す（castlist は本文の写しに送り手の時刻も入れるので、送り直す時は、控えた時刻で同じ本文にする）。
 * 同じ id で本文が違えば 409（refused）。数の口を持たないバージョンの castlist は 404（refused）。wait は待つ秒（REQUEST_TIMEOUT まで）。
 */
export async function putUsage(ctx: Sender, url: string, id: string, body: UsageInput, sentAt: Date, wait: number = REQUEST_TIMEOUT): Promise<Reply> {
  const issuer = issuerOf(ctx);
  return viaNext(ctx, url, (client, api, options) => client.send(new api.PutUsageCommand({ usageId: id, issuer, ...body, sentAt }), options), rowOf, Math.min(wait, REQUEST_TIMEOUT));
}

/** 仕事の出来事の種類（castlist の PutWork の kind）。 */
export type WorkKind = 'review' | 'done' | 'merged' | 'incident';

/** 仕事の出来事の 1 行の本文（欄の名は castlist の PutWork の名。issuer は putWork が足す）。種類ごとに付けてよい欄は castlist の決まり（work.ts が組む）。 */
export interface WorkInput {
  by: string
  kind: WorkKind
  occurredAt: Date
  key: string
  verdict?: string
  round?: number
  light?: boolean
  target?: string
  targetKind?: 'page' | 'pr'
  incidentType?: string
  tags?: string[]
}

/**
 * 仕事の出来事を 1 行足す（PutWork。PUT /api/work/<id>。castlist 3.1.0 から）。
 * 送り手の時刻は、呼ぶ側が渡す（putUsage と同じく、送り直す時は控えた時刻で同じ本文にする）。
 * 同じ id で本文が違えば 409（refused）。仕事の口を持たないバージョンの castlist は 404（refused）。wait は待つ秒（REQUEST_TIMEOUT まで）。
 */
export async function putWork(ctx: Sender, url: string, id: string, body: WorkInput, sentAt: Date, wait: number = REQUEST_TIMEOUT): Promise<Reply> {
  const issuer = issuerOf(ctx);
  return viaNext(ctx, url, (client, api, options) => client.send(new api.PutWorkCommand({ workId: id, issuer, ...body, sentAt }), options), rowOf, Math.min(wait, REQUEST_TIMEOUT));
}

/**
 * 待ちの種類（castlist の WaitKind。roster の `roster wait` の種類と、ほかの字の `other`）。HUMAN の待ちは、castlist では内の名 ceo（wire-names.ts。
 * waitKindOf が human を替える。castlist は human を受けない。local-78）。pm は前の名で、新しく送る待ちには使わない。C2 より前に控え
 * （wait/pending.jsonc）に積んだ待ちを、積んだ時の値のまま送り直すためだけに残す（castlist は同じ id に違う本文を 409 で断り、6.5.0 は pm も受ける。t-pdu8）。
 */
export type CastlistWaitKind = 'work' | typeof WIRE_HUMAN | 'pm' | 'tpm' | 'review' | 'lead' | 'other';

/** 待ちの 1 行の本文（欄の名は castlist の PutWait の名。issuer は putWaitRow が足す）。text は、種類だけの待ちなら無い。 */
export interface WaitInput {
  by: string
  n: number
  kind: CastlistWaitKind
  text?: string
  hand: boolean
  changedAt: Date
}

/**
 * 待ちの 1 行を、決めた id で足す（PutWait。castlist 6.2.0 から。t-5f7p）。同じ id で同じ本文は 200・違えば 409、
 * 同じセッションの同じ n が別の id で在れば 409（refused）。wait は秒（1 より短くてよい）。
 */
export async function putWaitRow(ctx: Sender, url: string, id: string, body: WaitInput, sentAt: Date, wait: number = REQUEST_TIMEOUT): Promise<Reply> {
  const issuer = issuerOf(ctx);
  return viaNext(ctx, url, (client, api, options) => client.send(new api.PutWaitCommand({ waitId: id, issuer, ...body, sentAt }), options), rowOf, Math.min(wait, REQUEST_TIMEOUT));
}

/**
 * リクエストの間隔と cache の 1 行の本文（欄の名は castlist の PutRequestInterval の名。issuer は putRequestInterval が足す）。
 * roster の控えの行（cache-gaps.ts の GapRow）は前の名 gapMs のままで、送る時に intervalMs へ写す（commands/usage.ts の gapBodyOf）。
 */
export interface RequestIntervalInput {
  by: string
  at: Date
  model: string
  /** subagent の種類。本会話のリクエストには付けない。 */
  agent?: string
  intervalMs: number
  contextTokens: number
  cacheReadTokens: number
  cacheWrite5mTokens: number
  cacheWrite1hTokens: number
  result: 'hit' | 'miss'
  afterCompaction: boolean
  writeCostMicroUsd: number
}

/**
 * リクエストの間隔と cache の行を 1 行足す（PutRequestInterval。PUT /api/request-intervals/<id>。castlist 4.0.0 から。3.2.0〜3.3 は PutCacheGap）。
 * 送り手の時刻は、呼ぶ側が渡す（putUsage と同じく、送り直す時は控えた時刻で同じ本文にする）。
 * 同じ id で本文が違えば 409（refused）。この口を持たないバージョンの castlist（3.3 までと 3.2.0 より前）は 404（refused）。wait は待つ秒（REQUEST_TIMEOUT まで）。
 */
export async function putRequestInterval(ctx: Sender, url: string, id: string, body: RequestIntervalInput, sentAt: Date, wait: number = REQUEST_TIMEOUT): Promise<Reply> {
  const issuer = issuerOf(ctx);
  return viaNext(ctx, url, (client, api, options) => client.send(new api.PutRequestIntervalCommand({ intervalId: id, issuer, ...body, sentAt }), options), rowOf, Math.min(wait, REQUEST_TIMEOUT));
}

/**
 * 起こし（ラベル tpm.launch）の、その時刻に稼働していたセッションの会話を指す鍵の付随する id（`claude.session:<id>`・`codex.session:<id>`）を castlist に聞く（ListSessions と GetSession）。
 * 当たるセッションが無い・鍵の session を持たない時は none。いくつも当たれば（/clear の継ぎ目）、その時刻までに最後に登場したセッション。
 */
export async function launchSession(ctx: Sender, url: string, launch: string, at: Date, wait: number = REQUEST_TIMEOUT): Promise<{ kind: 'found', ref: string } | { kind: 'none' } | Exclude<Reply, { kind: 'ok' }>> {
  const listed = await sessionsAt(ctx, url, [`tpm.launch:${launch}`], at, wait);
  if (listed.kind !== 'ok') return listed;
  const session = listed.sessions.reduce<(Castlist.SessionRow & { id: string }) | undefined>((a, b) => (a === undefined || (b.firstEnteredAt?.getTime() ?? 0) >= (a.firstEnteredAt?.getTime() ?? 0) ? b : a), undefined);
  return session === undefined ? { kind: 'none' } : await keySession(ctx, url, session.id, wait);
}

/** ラベル（`鍵:値`。重ねれば、どれも持つ）を持ち、時刻 at に稼働していたセッション（ListSessions。at までに登場した物だけ）。行の id が無い・空なら、読めない答え（down）。 */
export async function sessionsAt(ctx: Sender, url: string, labels: string[], at: Date, wait: number = REQUEST_TIMEOUT): Promise<{ kind: 'ok', sessions: Array<Castlist.SessionRow & { id: string }> } | Exclude<Reply, { kind: 'ok' }>> {
  const listed = await viaNext(ctx, url, (client, api, options) => client.send(new api.ListSessionsCommand({ label: labels, activeFrom: at, activeTo: at }), options), out => (out.sessions ?? []).map(row => ({ ...row, id: need(row.id, 'sessions[].id') })), Math.min(wait, REQUEST_TIMEOUT));
  if (listed.kind !== 'ok') return listed;
  return { kind: 'ok', sessions: (listed.body as Array<Castlist.SessionRow & { id: string }>).filter(a => a.firstEnteredAt === undefined || a.firstEnteredAt.getTime() <= at.getTime()) };
}

/** セッションの、会話を指す鍵の付随する id（`claude.session:<id>`・`codex.session:<id>`。GetSession）。鍵が会話の id（SESSION_TYPES）でなければ none。 */
export async function keySession(ctx: Sender, url: string, sessionId: string, wait: number = REQUEST_TIMEOUT): Promise<{ kind: 'found', ref: string } | { kind: 'none' } | Exclude<Reply, { kind: 'ok' }>> {
  const got = await viaNext(ctx, url, (client, api, options) => client.send(new api.GetSessionCommand({ sessionId }), options), out => out.bindings ?? [], Math.min(wait, REQUEST_TIMEOUT));
  if (got.kind !== 'ok') return got;
  const key = (got.body as Castlist.SessionBinding[]).find(b => b.isKey === true && b.type !== undefined && SESSION_TYPES.includes(b.type) && b.value !== undefined);
  return key === undefined ? { kind: 'none' } : { kind: 'found', ref: `${key.type}:${key.value}` };
}

/**
 * 仕事の出来事の行の id を読む（ListWork。GET /api/work）。窓は、from 以上・to 未満の occurredAt（31 日まで。長い窓は 31 日ずつに分けて聞く）。
 * 頁は最後まで読む。
 */
export async function listWorkIds(ctx: Sender, url: string, from: Date, to: Date): Promise<{ kind: 'ok', ids: Set<string> } | Exclude<Reply, { kind: 'ok' }>> {
  const ids = new Set<string>();
  const step = 31 * 24 * 60 * 60 * 1000;
  for (let start = from.getTime(); start < to.getTime(); start += step) {
    const end = new Date(Math.min(start + step, to.getTime()));
    let nextToken: string | undefined;
    do {
      const token = nextToken;
      const r = await viaNext(ctx, url, (client, api, options) => client.send(new api.ListWorkCommand({ from: new Date(start), to: end, ...(token === undefined ? {} : { nextToken: token }) }), options), out => ({ ids: (out.work ?? []).map(w => w.id), nextToken: out.nextToken }));
      if (r.kind !== 'ok') return r;
      const page = r.body as { ids: (string | undefined)[], nextToken?: string };
      for (const id of page.ids) if (id !== undefined) ids.add(id);
      nextToken = page.nextToken;
    } while (nextToken !== undefined);
  }
  return { kind: 'ok', ids };
}

/**
 * トークンの使用量の行を読む（ListUsage。GET /api/usage）。窓は、from 以上・to 未満の toAt（31 日まで）。
 * ok の本文は usage（行。時刻は ISO の字）と nextToken。
 */
export async function listUsage(ctx: Sender, url: string, input: { from: Date, to: Date, sessionId?: string, nextToken?: string }): Promise<Reply> {
  return viaNext(ctx, url, (client, api, options) => client.send(new api.ListUsageCommand(input), options), out => ({
    usage: (out.usage ?? []).map(u => ({ ...u, fromAt: u.fromAt?.toISOString(), toAt: u.toAt?.toISOString(), sentAt: u.sentAt?.toISOString(), receivedAt: u.receivedAt?.toISOString() })),
    ...(out.nextToken === undefined ? {} : { nextToken: out.nextToken }),
  }));
}

/** URL の port（書いていなければ http の 80）。 */
const portOf = (url: string): string => new URL(url).port || '80';

/** castlist の container の名（0.1.1 から。同じ network の container が DNS の domain box で名で引く）。 */
export const CASTLIST_CONTAINER = 'castlist.box';
/** 0.1.0 の docs の container の名。この名で動かしている間は、この名で起こし直す。 */
export const LEGACY_CASTLIST_CONTAINER = 'castlist';

/** castlistRunArgs で替えられる所（バージョンを上げた後の戻し・試しと、手元の通しの試しだけが使う。CLI の旗からは渡さない）。 */
export interface RunOverrides {
  /** image の参照（既定は `.castlist-version` のバージョンと digest）。 */
  image?: string
  /** container の名（既定は castlist.box）。 */
  name?: string
  /** `/data` に付ける volume か folder（既定は castlist-data-v1）。 */
  volume?: string
  /** host の口（既定は設定の castlist の URL の port）。 */
  port?: number | string
  /** -e で渡す環境変数（`K=V`）。在れば、設定の castlist-frame の -e をこれに替える（バージョンを上げた後の戻しが、前の container の値で作り直す。`[]` なら -e 無し）。 */
  env?: string[]
}

/** 設定の castlist-frame から、castlist に -e で渡す環境変数（`K=V`。書いた欄だけ）。名は castlist の docs の「frame に足す設定」。 */
export function castlistFrameEnv(config: Pick<RolesConfig, 'castlistFrame'>): string[] {
  const f = config.castlistFrame;
  if (f === undefined) return [];
  return [
    ...(f.glossaryUrl === undefined ? [] : [`CASTLIST_FRAME_GLOSSARY_URL=${f.glossaryUrl}`]),
    ...(f.links === undefined ? [] : [`CASTLIST_FRAME_LINKS=${f.links}`]),
    ...(f.agentDocsUrl === undefined ? [] : [`CASTLIST_FRAME_AGENT_DOCS_URL=${f.agentDocsUrl}`]),
  ];
}

/** `K=V` の名（K）。 */
export const envName = (e: string): string => e.split('=')[0] ?? e;

/**
 * castlist の container を作って起こす命令の語（起こし方の在り処はここ 1 つ。roster setup・roster castlist upgrade が使う）。
 * image は `.castlist-version` のバージョンと digest で名指す（images.ts）。port は設定の castlist の URL の port。
 * -e は、設定の castlist-frame に書いた欄だけを、image の前に付ける（書かなければ付けない）。
 * over はバージョンを上げた後の戻し（前の image と、前の container の -e）と試し（別の名・folder・口）だけが使う。
 */
export function castlistRunArgs(ctx: Pick<Context, 'root' | 'config'>, url: string, over: RunOverrides = {}): string[] {
  const port = over.port === undefined ? portOf(url) : String(over.port);
  const env = (over.env ?? castlistFrameEnv(ctx.config)).flatMap(e => ['-e', e]);
  return ['container', 'run', '-d', '--name', over.name ?? CASTLIST_CONTAINER, '-p', `127.0.0.1:${port}:8080`, '-v', `${over.volume ?? CASTLIST_VOLUME}:/data`, '-m', '200M', '-c', '1', ...env, over.image ?? pinnedImage(ctx.root, 'castlist')];
}

/**
 * castlist が止まっている時に、HUMAN が自分の terminal で打つ 1 行（t-8xwt）。
 * PC の起こし直しの後は castlist のほかも止まっているので、castlist だけを起こす 1 行でなく、roster setup を案内する
 * （一覧を見せて [y/N] を聞き、y で止まっている物をまとめて起こす。無い物は作り、前の名の container も起こす）。
 * どの folder の terminal から写しても打てるよう、project の folder へ移る cd を 1 行に含める。
 */
export function pmStartLines(ctx: Pick<Context, 'root' | 'project'>): string[] {
  return [`cd ${shellQuote(ctx.project)} && ${shellQuote(join(ctx.root, 'cli', 'bin', 'roster'))} setup`];
}

/** バージョンを上げる作業の印の file（roster castlist upgrade が state に書く。commands/castlist-upgrade.ts）。 */
export const UPGRADE_MARK = 'castlist-upgrade.json';

/** バージョンを上げる作業の印の中身。 */
export interface UpgradeMark {
  /** 入れ替えを始めた時刻。 */
  startedAt: string
  /** 終わる見込み（始め + 10 分）。pid の無い印は、過ぎたら読まない（戻せない印のほか）。 */
  until: string
  from: string
  to: string
  /** 命令の process。在れば、生きている間だけ読む（見込みは出すだけ）。落ちて残った印は、pid が居ないので読まない。 */
  pid?: number
  /** 戻せない（終了コード 11）。HUMAN が写しからリストアするまで、見込みで切らずに読む。 */
  stuck?: { backup: string }
}

/** リストアの手順（castlist の docs）。 */
export const RESTORE_DOCS = `${CASTLIST_DOCS}run.html の「バックアップからリストアする」`;

/** バージョンを上げる作業の印を読む（無い・読めなければ undefined）。 */
export function readUpgradeMark(ctx: Pick<Context, 'state'>): UpgradeMark | undefined {
  try {
    return ctx.state.read<UpgradeMark>(UPGRADE_MARK);
  }
  catch {
    return undefined;
  }
}

/**
 * バージョンを上げる作業の印から、castlist が止まっている時に出す文（印が無い・見込みを過ぎた印なら undefined）。
 * 入れ替えの間は「待って打ち直す」、戻せない時は HUMAN がリストアする文（container start の 1 行は出さない）。
 */
export function upgradeNotice(ctx: Pick<Context, 'state' | 'now'>): string | undefined {
  const mark = readUpgradeMark(ctx);
  if (mark === undefined) return undefined;
  if (mark.stuck !== undefined) {
    return `castlist のバージョンを上げる作業（${mark.from} → ${mark.to}）が戻せずに止まっています。HUMAN が写し（${mark.stuck.backup}）からリストアします（${RESTORE_DOCS}）。リストアの後に DevOps Engineer メンバーが roster castlist upgrade --clear で印を消します。それまで待ってください`;
  }
  if (mark.pid !== undefined) {
    if (!alive(mark.pid)) return undefined;
  }
  else {
    const until = Date.parse(mark.until);
    if (Number.isNaN(until) || ctx.now().getTime() >= until) return undefined;
  }
  return `DevOps Engineer メンバーが castlist のバージョンを上げています（${mark.from} → ${mark.to}。見込み ${mark.until}）。待って打ち直してください`;
}

/**
 * castlist が止まっている時の文。done はしなかった事、after は 1 行の後に続ける行。打つ 1 行は、それだけで 1 行に置く。
 * バージョンを上げる作業の印がある間は、HUMAN の 1 行の代わりに印の文を出す（入れ替えの最中に、要らない手を打たせない）。
 */
export function downMessage(ctx: Pick<Context, 'root' | 'project' | 'state' | 'now'>, url: string, done: string, after: string[] = []): string {
  const notice = upgradeNotice(ctx);
  if (notice !== undefined && readUpgradeMark(ctx)?.stuck !== undefined) {
    // 戻せない印は --clear でしか消えない。消し忘れの後に別の訳で止まった時のため、今までの 1 行も添える（review-5 の提案 9）。
    return [
      `castlist（${url}）が応えません。${done}${notice}`,
      'リストアが済んだのに止まっているなら（印の消し忘れ）、HUMAN が自分の terminal で次の 1 行を打ちます:',
      ...pmStartLines(ctx),
      ...after,
    ].join('\n');
  }
  if (notice !== undefined) return `castlist（${url}）が応えません。${done}${notice}`;
  return [
    `castlist（${url}）が応えません。${done}castlist を起こすのは HUMAN です。HUMAN が自分の terminal で次の 1 行を打ちます（止まっている物の一覧を見せて [y/N] を聞き、y で castlist ほか止まっている物を順に起こす）:`,
    ...pmStartLines(ctx),
    ...after,
  ].join('\n');
}

/** castlist が混んでいる（503）時の文。 */
export const busyMessage = (url: string, done: string): string => `castlist（${url}）が混んでいます（503）。${done}少し待ってから打ち直してください`;

/**
 * 起こす前（roster start・roster assign・roster audit start・roster hello）に、castlist が起きているかを GetHealth（/healthz）で見る。設定が無ければ何もしない。
 * 止まっていれば、done（しなかった事）と HUMAN が打つ 1 行を添えて止める。起きていれば、時計の差が 2 秒を超える時だけ 1 行を返す（止めない）。
 */
export async function requireUp(ctx: Pick<Context, 'env' | 'config' | 'exec' | 'root' | 'project' | 'now' | 'clients' | 'state'>, done: string, after: string[] = []): Promise<string[]> {
  const url = castlistUrl(ctx);
  if (url === undefined) return [];
  const r = await viaNext(ctx, url, (client, api, options) => client.send(new api.GetHealthCommand({}), options), out => ({ status: out.status, version: out.version, now: out.now?.toISOString() }), HEALTH_TIMEOUT);
  if (r.kind === 'busy') throw new TpmError(busyMessage(url, done));
  if (r.kind !== 'ok') throw new TpmError(downMessage(ctx, url, done, after));
  const now = (r.body as { now?: unknown } | undefined)?.now;
  if (typeof now !== 'string' || Number.isNaN(Date.parse(now))) return [];
  const at = Date.parse(now);
  const skew = at - ctx.now().getTime();
  if (Math.abs(skew) <= MAX_SKEW_MS) return [];
  return [`castlist の時計と、host の時計が ${Number((Math.abs(skew) / 1000).toFixed(1))} 秒ずれています（castlist ${now}・roster ${ctx.now().toISOString()}）。castlist の記録の時刻がずれるので、roster report incident で台帳に挙げてください（止めてはいない）`];
}

/** この project の issuer。 */
export const issuerOf = (ctx: Pick<Context, 'state'>): string => castlistIssuer(ctx.state.dir);

/** Claude Code の session id を指す鍵の付随する id（`claude.session:<session の id>`）。Claude Code の写し（transcript）から読んだ id に使う。打った会話の物は currentSessionRef（session.ts）。 */
export const claudeSessionRef = (sid: string): string => sessionRef({ cli: 'claude', id: sid });

/** 人の HUMAN（利用者）を登録する（roster start・roster audit start。鍵が同じなので何度打っても同じセッション）。 */
export async function registerHuman(ctx: Context, url: string): Promise<Reply> {
  const [type = '', value = ''] = HUMAN_REF.split(':');
  return registerSession(ctx, url, { kind: 'human', namePrefix: 'human', labels: { 'tpm.project': ctx.project, 'tpm.org': basename(ctx.state.dir) }, bindings: [{ type, value }] });
}

/** この session のメンバー: 名の接頭辞・役割・Key。 */
export interface Member {
  prefix: string
  /** 役割（TPM メンバーは tpm）。 */
  role: string
  /** 名簿の Key（メンバーを 1 人に決める。Staff Engineer メンバーは `<課題の Key>.staff`）。 */
  key?: string
  /** 親の課題の Key（Staff Engineer メンバーと、Tech Lead メンバーが起こした repo のメンバーだけ）。 */
  subject?: string
  /** 名簿の行の boss（じかの上の行の Key か ceo。t-wr54）。行が無い・boss の無い前のバージョンの行は無い。画面（lightboard）が組織の上下を描くのに使う（t-rjfm）。 */
  boss?: string
  /** 外へ書く名（名簿の行の物。Staff Engineer メンバーと repo のメンバーは親の課題の行の物。無ければ無い。t-ga44）。 */
  externalKey?: string
}

/**
 * 今の周りのメンバー。$ROSTER_KEY があれば名簿の行（無ければ $ROSTER_ROLE）の役割のメンバー、HUMAN の直下の役（Auditor・Managing Editor）は project に 1 人のメンバー。
 * Staff Engineer メンバーは、名の接頭辞を課題の Key から作り（`ai-33-staff`）、見ている課題の Key を subject に持つ。
 * Tech Lead メンバーが起こした repo のメンバーは、名の接頭辞を名簿の Key から作り（`ai-36-pagetray-swe`）、Tech Lead メンバーの課題の Key を subject に持つ。
 * $ROSTER_KEY が無ければ TPM メンバー（castlist の hook と guard は、roster が起こした session にしか付かない）。
 */
export function memberOf(ctx: Context): Member {
  const key = keyOf(ctx.env);
  const fromEnv = roleOf(ctx.env);
  const record = key === undefined ? undefined : readRole(ctx, key);
  const role = key === undefined ? undefined : record?.role ?? fromEnv;
  const boss = record?.boss;
  if (isHumanDirect(role)) return { prefix: projectPrefix(ctx.project, ROLE_ABBREV[role]), role, ...(key === undefined ? {} : { key }), ...(boss === undefined ? {} : { boss }) };
  if (key !== undefined && role !== undefined) {
    const subject = record?.subject;
    // repo のメンバーは、名簿の Key（<課題の Key>.<名>）から作る（課題の Key から作ると、同じ課題の repo のメンバーが全て同じ名になる）。
    const from = record !== undefined && isRepoMember(record) ? key : subject ?? key;
    const externalKey = record === undefined ? undefined : outNameOf(ctx, record).externalKey;
    return { prefix: memberPrefix(from, role), role, key, ...(subject === undefined ? {} : { subject }), ...(boss === undefined ? {} : { boss }), ...(externalKey === undefined ? {} : { externalKey }) };
  }
  // TPM 側の行（役 tpm・director）は、班の名と役で名を作り、名簿の Key も印に残す（組織に TPM 側の行がいくつも在るので、Key で引く。t-wr54）。
  const tpmRole = tpmRoleOf(ctx.env) ?? 'tpm';
  const row = rowKeyOf(ctx.env);
  // TPM 側の行の boss は、名簿の行から読む（Director は ceo、部下の TPM メンバーは Director の Key）。
  const tpmBoss = row === undefined ? undefined : readRole(ctx, row)?.boss;
  return { prefix: projectPrefix(ctx.project, tpmRole), role: tpmRole, ...(row === undefined ? {} : { key: row }), ...(tpmBoss === undefined ? {} : { boss: tpmBoss }) };
}

/** 写しから読んだ model。none は、まだ答えの行が無い。 */
export type SeenModel = { kind: 'found', model: string } | { kind: 'none' } | { kind: 'unreadable', reason: string };

/** 写しの終わりから読む大きさ（バイト）。 */
const TAIL_BYTES = 1024 * 1024;

/**
 * Claude Code の写し（transcript_path の JSONL）の終わりから、model を読む: `type` が assistant で `message.model` が claude- で始まる、最後の行。
 * `<synthetic>`（Claude Code が自分で足す行）は飛ばす。写しが無い・JSONL でない・assistant の行に model の欄が無いなら、形が変わったとみなす（unreadable）。
 */
export function modelOf(path: unknown): SeenModel {
  if (typeof path !== 'string' || path === '' || !existsSync(path)) return { kind: 'unreadable', reason: 'no-transcript' };
  const fd = openSync(path, 'r');
  let text: string;
  let cut: boolean;
  try {
    const size = fstatSync(fd).size;
    const length = Math.min(size, TAIL_BYTES);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    text = buffer.toString('utf8');
    cut = size > length;
  }
  finally {
    closeSync(fd);
  }
  const lines = text.split('\n').slice(cut ? 1 : 0).filter(l => l.trim() !== '');
  let parsed = 0;
  let strange = false;
  for (const line of lines.reverse()) {
    let entry: { type?: unknown, message?: { model?: unknown } };
    try {
      entry = JSON.parse(line) as typeof entry;
      parsed += 1;
    }
    catch {
      continue;
    }
    if (entry.type !== 'assistant') continue;
    const model = entry.message?.model;
    if (typeof model === 'string' && model.startsWith('claude-')) return { kind: 'found', model };
    if (model !== '<synthetic>') strange = true;
  }
  if (lines.length > 0 && parsed === 0) return { kind: 'unreadable', reason: 'not-jsonl' };
  return strange ? { kind: 'unreadable', reason: 'no-model' } : { kind: 'none' };
}

/** 写しの file の印（差し替えを見分ける。inode と device）。読めなければ undefined。 */
export function fileIdOf(path: string): { size: number, ino: number, dev: number } | undefined {
  try {
    const st = statSync(path);
    return { size: st.size, ino: st.ino, dev: st.dev };
  }
  catch {
    return undefined;
  }
}

/** 今回の圧縮の印を探した結果。found は欄（写しの欄をそのまま。見立ては足さない）、none はまだ無い、gone は写しが無い・縮んだ・差し替わった（もう読めない）。 */
export type Compaction = { kind: 'found', detail: Record<string, unknown> } | { kind: 'none' } | { kind: 'gone' };

/**
 * 写しの、位置 from から until の前までに書かれた、初めの圧縮の印（`type` が system で `subtype` が compact_boundary の行）の欄を読む:
 * 自動か人か（trigger）・圧縮の前と後の長さ（preTokens・postTokens）。
 * Claude Code は、この印を SessionStart（source が compact）の hook が全て返った後に書く（AI-100）。だから hook の時の写しの長さを from に控え、
 * その後ろだけを前から読む（前の回の印を取り違えない）。until は次の回の hook の時の長さで、次の回の印を取らないための上限。
 * 開いた fd で file の印と長さを見て、読む末尾を先に決めてから until を聞く（聞いた後に次の回の印が足されても、末尾の後ろなので読まない）。
 * file が控えた物（ino・dev）でない・from より短いなら gone。
 */
export function compactionIn(path: string, from: number, until: () => number | undefined, id: { ino: number, dev: number }): Compaction {
  let fd: number;
  try {
    fd = openSync(path, 'r');
  }
  catch {
    return { kind: 'gone' };
  }
  let text: string;
  let cut: boolean;
  try {
    const st = fstatSync(fd);
    if (st.size < from || st.ino !== id.ino || st.dev !== id.dev) return { kind: 'gone' };
    const bound = until();
    const end = Math.min(st.size, bound ?? st.size);
    if (end <= from) return { kind: 'none' };
    const buffer = Buffer.alloc(end - from);
    readSync(fd, buffer, 0, end - from, from);
    text = buffer.toString('utf8');
    // until で切った時は、until が行の頭なので終わりの行もそのまま読む。ほかは、終わりの書きかけの行（改行がまだ無い）を読まない。
    cut = bound === undefined || end < bound;
  }
  finally {
    closeSync(fd);
  }
  const lines = text.split('\n');
  if (cut) lines.pop();
  for (const line of lines) {
    if (!line.includes('compact_boundary')) continue;
    try {
      const entry = JSON.parse(line) as { type?: unknown, subtype?: unknown, compactMetadata?: Record<string, unknown> };
      if (entry.type !== 'system' || entry.subtype !== 'compact_boundary') continue;
      const meta = entry.compactMetadata ?? {};
      return { kind: 'found', detail: {
        ...(typeof meta.trigger === 'string' ? { trigger: meta.trigger } : {}),
        ...(typeof meta.preTokens === 'number' ? { preTokens: meta.preTokens } : {}),
        ...(typeof meta.postTokens === 'number' ? { postTokens: meta.postTokens } : {}),
      } };
    }
    catch {
      continue;
    }
  }
  return { kind: 'none' };
}
