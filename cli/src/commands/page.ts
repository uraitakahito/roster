// 依頼書と成果のページを、置き場（別の repo の artifact-shelf。127.0.0.1 で待つ、ページを DB に持つサーバー。頼む足場は store.ts）に置く・読む・探す・消す。
// 番号は置き場が決める。置いた・読んだページは、roster を動かす環境の控えの folder にも写す（Read tool で読むためと、置き場が止まっても読めるため）。
// ページが参照する file（画像など。file.ts）も、読む時に控えに写し、取り込む・消す時に一緒に扱う。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { appendAudit } from '../audits.ts';
import type { Context } from '../context.ts';
import { actor } from '../evidence.ts';
import { reviewCopy } from '../figure/review-copy.ts';
import { TpmError } from '../skill-sets.ts';
import { readRole } from '../roster.ts';
import { copyRefs, fileImport, findFiles, removeFiles, sizeText, type FileRecord } from './file.ts';
import { assertRead } from './messages.ts';
import { inState, isStorePage, party, REPLY_LABELS, setReply, type Party, type ReplyState } from './reply.ts';
import { compareStored, down, fetchTo, inStore, KEY, localPath, pageKey, pagesDir, pagesRequest, pagesUrl, PROJECT, reason, removeLocal, requireKey, requirePageKey, selfAddress, sender, senderRefused, writeCopy } from './store.ts';
import { formerNameUsed } from '../renamed.ts';
import { keyOf, roleOf } from '../self.ts';

/**
 * ページの種類。file の名の頭になる（`<種類>-<番号>.html`）。置き場は名の一覧を持たないので、種類を足すのはここだけ。
 * 監査は 2 つ: audit は監査のまとめ、finding は勧告ごとの詳細（どちらも Auditor が Key audit の folder に置く）。
 */
export const PAGE_KINDS = ['brief', 'confirm', 'proposal', 'plan', 'result', 'review', 'issue', 'timeline', 'audit', 'finding'] as const;
/** ページの種類の名前。 */
export type PageKind = typeof PAGE_KINDS[number];
/**
 * roster page put が、置く前に未読のメッセージで 1 度止まる種類（メンバーの成果と確認、Staff Engineer メンバーのレビュー）。
 * 相手の答えを読む前に、古い前提のページを置かないため（台帳 #45）。依頼書・課題の写し・時系列・監査のページ（まとめと詳細）は止めない
 * （監査の詳細は 10 枚ほどを続けて置く）。
 */
const READ_FIRST: readonly PageKind[] = ['confirm', 'proposal', 'plan', 'result', 'review'];

/** 控えの folder にあるページの file の名（`<種類>-<番号>.html`。番号は頭に 0 の無い 1 以上）。 */
const PAGE_FILE = /^([a-z][a-z0-9-]{0,31})-([1-9]\d*)\.html$/;
/** 置き場が返す、ページ 1 枚の記録（本文は入らない）。 */
export interface PageRecord {
  project: string
  key: string
  kind: string
  n: number
  title: string
  /** 置いたメンバーの役割（前の置き場から入れた物は unknown）。 */
  role: string
  /** 置いたメンバーの居場所の宛先（わからなければ空）。 */
  workspace: string
  /** 置いた時刻（UTC の ISO）。 */
  created_at: string
  size: number
  /** 置き場の中の path（`/<project>/<Key>/<種類>-<番号>.html`）。 */
  path: string
  /** 返事待ちにした時刻（roster ask human）。返事を求めていないページには無い。 */
  asked_at?: string
  /** 答えた時刻（roster answer）。まだ答えていなければ無い。 */
  answered_at?: string
  /** 誰の返事を待つか（review・tpm）。HUMAN を待つページには無い。 */
  waits_on?: string
  /** レビューの判定（roster report review）。 */
  verdict?: string
  /** 見た物・見てほしい物（置き場のページの path か https の URL）。無ければ欄が無い。 */
  targets?: string[]
}

/** 課題の Key のページの控えを置く folder（`<控えの folder>/<状態の folder の名>/<Key>`）。 */
export const pageFolder = (ctx: Context, key: string): string => join(pagesDir(ctx.env), basename(ctx.state.dir), pageKey(key));

/**
 * ページを置く。置き場が番号を決めて DB に持ち、`<控えの folder>/<状態の folder の名>/<Key>/<種類>-<番号>.html` に控えを写して URL を返す。
 * project の名を状態の folder の名にするのは、起こされたメンバーも $ROSTER_STATE で同じ folder を受け取り、TPM メンバーと名がずれないため。
 * Key は --key、無ければ $ROSTER_KEY（メンバー）。置き直すと次の番号になり、前のバージョンは残る。置き場が応えなければ置けない。
 */
export async function pagePut(ctx: Context, file: string, options: { kind: string, key?: string }): Promise<string[]> {
  if (!(PAGE_KINDS as readonly string[]).includes(options.kind)) throw new TpmError(`--kind は ${PAGE_KINDS.join('・')} のどれかにしてください`);
  if (!existsSync(file) || !statSync(file).isFile()) throw new TpmError(`file がありません: ${file}`);
  if (options.kind === 'review') assertSeenByFilled(readFileSync(file, 'utf8'));
  if (READ_FIRST.includes(options.kind as PageKind)) await assertReadBeforePut(ctx, options.key);
  const { path, url } = await putPage(ctx, { file }, options.kind as PageKind, options.key);
  return [`置いた: ${path}`, `URL: ${url}`];
}

/** レビューのページの「見た人」の行（file の初めの `見た人:` から、行か `</li>` の終わりまで。頭の行は file の初めに在る）。 */
const SEEN_BY = /見た人[:：].*?(?=<\/li>|\n|$)/;
/** 「見た人」の行に残っていてはいけない字: shell に解かせるつもりの字（`$(…)`・`$NOW` などの `$` と、逆引用符）と、ひな形のままの `<時刻>`。 */
const SEEN_BY_LEFT = /\$|`|(?:<|&lt;)時刻(?:>|&gt;)/;

/**
 * レビューのページの「見た人」の行に、時刻に替わらなかった字が残っていれば止める（置き場に頼む前。置いたページは書き換えられないため）。
 * file を書く道具は shell の命令を解かないので、`$(date '+%F %R %Z')` と書くと字のまま載る（2026-12-23 の t-a7aj の review-2。台帳 #1773）。
 * 見るのは、初めの「見た人」の行だけ（本文の code の例に `$(…)` を書くページ・本文で「見た人: …$(date)」と引くページは、止めない）。
 */
export function assertSeenByFilled(html: string): void {
  const left = SEEN_BY.exec(html)?.[0];
  if (left === undefined || !SEEN_BY_LEFT.test(left)) return;
  throw new TpmError([
    'レビューのページの「見た人」の行に、時刻に替わっていない字が残っています。ページを置いていません。',
    `  ${left}`,
    '時刻は、shell で date \'+%F %R %Z\' を打ち、出た字（例: 2026-12-23 21:32 JST）を file に書いてから、同じ命令を打ち直してください（file を書く道具は、$(…) を解かない）。',
  ].join('\n'));
}

/**
 * 置く前の検査。送る命令の検査（assertRead）と同じく、まだ見せていない未読があれば出して 1 度止まり、打ち直せば置く。
 * メンバーは、自分宛ての物（TPM メンバーと、レビューの相手から）を見る。TPM メンバーは、--key のメンバーから来た物だけを見る（名簿に無い Key なら見ない）。
 */
async function assertReadBeforePut(ctx: Context, keyOption?: string): Promise<void> {
  if (keyOf(ctx.env)) {
    await assertRead(ctx, '相手', undefined, 'put');
    return;
  }
  const role = keyOption === undefined ? undefined : readRole(ctx, keyOption);
  if (role !== undefined) await assertRead(ctx, `${role.key} のメンバー`, role.title, 'put');
}

/** file の中身か字をページとして置き、控えの path と URL を返す（pagePut と、roster assign の課題の写し）。 */
export async function putPage(ctx: Context, source: { file: string } | { text: string }, kind: PageKind, keyOption?: string): Promise<{ path: string, url: string }> {
  const key = requireKey(ctx, keyOption);
  const query = new URLSearchParams({
    project: basename(ctx.state.dir),
    key: pageKey(key),
    kind,
    role: roleOf(ctx.env) ?? 'tpm',
    workspace: selfAddress(ctx),
    ...sender(ctx),
  });
  const record = await post(ctx, source, query);
  if (record === 'taken') throw new TpmError('置き場が番号を決められませんでした（409）。もう 1 度打ってください');
  const path = localPath(ctx, record.path);
  writeCopy(ctx, path, 'file' in source ? readFileSync(source.file) : Buffer.from(source.text));
  return { path, url: `${pagesUrl(ctx.env)}${record.path}` };
}

/** 置き場に 1 枚送る。置けたら記録を、番号を名指して使われていたら 'taken' を返す。ほかは止まる（送り手を付けた要求の 503・422 は senderRefused の文）。 */
async function post(ctx: Context, source: { file: string } | { text: string }, query: URLSearchParams): Promise<PageRecord | 'taken'> {
  const r = await pagesRequest(ctx, { op: 'CreatePage', query, source });
  if (r.code === '201') return JSON.parse(r.body) as PageRecord;
  if (r.code === '409') return 'taken';
  if (r.code === '000') throw down(ctx, 'ページは置けていません（番号は置き場が決めます）。');
  const refused = senderRefused(ctx, query, r, 'ページは置けていません');
  if (refused !== undefined) throw refused;
  throw new TpmError(`置き場がページを受け取りませんでした（${r.code}）: ${reason(r.body)}`);
}

/** `roster page path` の旗。 */
export interface PagePathOptions {
  /** 図を字に替えた、レビュー用の写しを作る。 */
  review?: boolean
}

/** 写しの file（元のページの隣。ページが相対で参照する file も同じ形で開ける。PAGE_FILE に合わない名なので、控えのページには数えない）。 */
const reviewCopyOf = (path: string): string => path.replace(/\.html$/, '.review.html');

/** 図を字に替えた写しを書き、読む人に要る行（写しと元の path・替えた物）を返す。替える図が無ければ、元のページをそのまま読む。 */
function writeReviewCopy(path: string): string[] {
  const page = readFileSync(path, 'utf8');
  const copy = reviewCopy(page);
  const swapped = copy.drafts + copy.texts + copy.drawn;
  if (swapped === 0) return [path, '写し: 作っていない（字に替える図が無い。元のページを読む）'];
  const out = reviewCopyOf(path);
  writeFileSync(out, copy.html);
  return [
    out,
    `元のページ: ${path}`,
    `写し: 図 ${swapped} 枚を字に替えた（下書き ${copy.drafts}・図の中の字と線の端 ${copy.texts}・大きい手描きの図の字だけ ${copy.drawn}）。${[...page].length} 字 → ${[...copy.html].length} 字`,
    '写しに無い物: 替えた図の形・位置（下書きの無い図は色も）。要る時は元のページを読む。図のほかは同じ',
  ];
}

/**
 * 置き場の URL を、控えの file の path にする（Read tool で読むため）。控えに無ければ、置き場から取って控えに写す。
 * ページが相対で参照する file（`files/…`・`../<Key>/files/…`）も、控えに無ければ取って、ページから同じ相対の所に写す（取れなければ注意の行を足す）。
 * 前の置き場の URL（8800）も受ける。置き場の外の URL・無いページは誤り。file の URL は roster file path に回す。
 * options.review なら、図を字に替えたレビュー用の写しの path を先に返す（元のページの path と、替えた物の数も出す）。
 */
export async function pagePath(ctx: Context, url: string, options: PagePathOptions = {}): Promise<string[]> {
  const rest = inStore(ctx.env, url);
  if (rest === undefined) throw new TpmError(`置き場（${pagesUrl(ctx.env)}）の URL ではありません: ${url}`);
  const parts = rest.split('/').map((p) => {
    try {
      return decodeURIComponent(p);
    }
    catch {
      throw new TpmError(`URL を読めません: ${url}`);
    }
  });
  if (parts.some(p => p === '' || p === '.' || p === '..' || p.includes('/'))) throw new TpmError(`置き場の file を指す URL ではありません: ${url}`);
  if (parts.length === 4 && parts[2] === 'files') throw new TpmError(`ページでなく file の URL です。roster file path ${url} で読んでください`);
  const path = join(pagesDir(ctx.env), ...parts);
  const [project = '', key = '', file = ''] = parts;
  const page = parts.length === 3 && PAGE_FILE.test(file);
  if (!existsSync(path) || !statSync(path).isFile()) {
    if (!page) throw new TpmError(`置き場に file がありません: ${path}`);
    await fetchPage(ctx, `/${parts.map(encodeURIComponent).join('/')}`, path);
  }
  if (!page) return [path];
  return [...options.review === true ? writeReviewCopy(path) : [path], ...await copyRefs(ctx, project, key, path)];
}

/**
 * 置き場のページの題（`<title>` の字）。控えに無ければ置き場から取る（無いページ・消したページは誤り）。題が無ければ `<種類>-<番号>`。
 * roster report audit・decided が、勧告の詳細の URL から題を引いて「題 URL」にするのに使う。
 */
export async function pageTitle(ctx: Context, url: string): Promise<string> {
  const [path = ''] = await pagePath(ctx, url);
  const title = unescapeHtml(/<title[^>]*>([^<]*)<\/title>/i.exec(readFileSync(path, 'utf8'))?.[1] ?? '').replace(/\s+/g, ' ').trim();
  if (title !== '') return title;
  return basename(path, '.html');
}

/** 字の番号を字にする。字に無い番号なら undefined（参照を字のまま残す）。 */
const codePoint = (n: number): string | undefined => Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : undefined;

/** HTML の字の参照（`&amp;` などの名と、`&#12539;`・`&#x30fb;` の数）を字に戻す。 */
const unescapeHtml = (text: string): string => text
  .replace(/&#(\d+);|&#x([0-9a-f]+);/gi, (ref: string, dec?: string, hex?: string) => codePoint(dec === undefined ? Number.parseInt(hex ?? '', 16) : Number.parseInt(dec, 10)) ?? ref)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');

/** 置き場からページを取り、控えの path に書く。途中の file は残さない。 */
async function fetchPage(ctx: Context, storePath: string, path: string): Promise<void> {
  const code = await fetchTo(ctx, storePath, path);
  if (code === '200') return;
  if (code === '000') throw down(ctx, `控え（${path}）もありません。`);
  if (code === '410') throw new TpmError(`置き場のページは消してあります（410）: ${pagesUrl(ctx.env)}${storePath}`);
  throw new TpmError(`置き場にページがありません（${code}）: ${pagesUrl(ctx.env)}${storePath}`);
}

/** `roster page list` の旗。 */
export interface PageListOptions {
  key?: string
  role?: string
  workspace?: string
  kind?: string
  q?: string
  /** 出す件数（既定は 50）。 */
  limit?: string
  /** 古い順に出す。 */
  oldest?: boolean
  /** ほかの project のページも出す。 */
  allProjects?: boolean
  /** 返事の状態で絞る（waiting は返事待ち、answered は答えた物だけ）。 */
  reply?: string
  /** --reply で絞る時の待ちの相手（human・review・tpm。既定は human。前の名 ceo・pm も受ける）。 */
  on?: string
  json?: boolean
}

/** `--on` に前の名（ceo・pm）が書かれた時に、記録に 1 行足し、stderr に 1 行出す（命令の頭で打つ。t-pdu8・local-78）。 */
const formerOn = (ctx: Context, value: string | undefined): void => {
  if (value !== undefined && value !== 'human' && party(value) === 'human') formerNameUsed(ctx, `--on ${value}`, '--on human');
};

/** `--on` の値を読む。無ければ HUMAN。 */
function partyOption(value: string | undefined): Party {
  if (value === undefined) return 'human';
  const on = party(value);
  if (on === undefined) throw new TpmError('--on は human（HUMAN）・review（レビューのメンバー）・tpm（TPM メンバー）のどれかにしてください');
  return on;
}

/** `--reply` の値を読む。 */
function replyState(value: string): ReplyState {
  if (value === 'waiting' || value === 'answered') return value;
  throw new TpmError('--reply は waiting（返事待ち）か answered（答えた）にしてください');
}

/** 置き場のページを絞って探す。既定は、今の project の新しい順。--json は記録の配列（url を足した物）を出す。 */
export async function pageList(ctx: Context, options: PageListOptions): Promise<string[]> {
  formerOn(ctx, options.on);
  const query = new URLSearchParams({ limit: options.limit ?? '50' });
  if (!options.allProjects) query.set('project', basename(ctx.state.dir));
  for (const name of ['key', 'role', 'workspace', 'kind', 'q'] as const) {
    const value = options[name];
    if (value !== undefined) query.set(name, name === 'key' ? pageKey(value) : value);
  }
  if (options.oldest) query.set('sort', 'created_at');
  const reply = options.reply === undefined ? undefined : replyState(options.reply);
  if (options.on !== undefined && reply === undefined) throw new TpmError('--on は --reply と一緒に付けてください（待ちの相手で、返事の状態を絞る）');
  const on = partyOption(options.on);
  if (reply !== undefined) query.set('reply', reply);
  // HUMAN は、置き場の既定の相手なので書かない（置き場の値は内の名。wire-names.ts）。
  if (on !== 'human') query.set('on', on);
  const r = await pagesRequest(ctx, { op: 'ListPages', query });
  if (r.code === '000') throw down(ctx, '');
  if (r.code !== '200') throw new TpmError(`置き場が一覧を返しませんでした（${r.code}）: ${reason(r.body)}`);
  const pages = (JSON.parse(r.body) as { pages: PageRecord[] }).pages
    // 置き場が返事の状態で絞った物を、記録の欄でも絞る。
    .filter(p => reply === undefined || inState(p, reply, on))
    .map(p => ({ ...p, url: `${pagesUrl(ctx.env)}${p.path}` }));
  if (options.json) return [JSON.stringify(pages, null, 2)];
  if (pages.length === 0) return ['合うページは無い'];
  return pages.map(p => [p.created_at, p.key, `${p.kind}-${p.n}`, p.role, p.workspace === '' ? '-' : p.workspace, p.url, p.title].join('  '));
}

/**
 * ページの返事の状態を、手で直す（TPM メンバーだけ）。いつもは roster ask human が返事待ちに、roster answer が答えたにする。
 * 使うのは、roster answer を通らずに済んだ確認（取り下げた・次の依頼書で答えた）と、置き場が応えない間に送った確認。
 */
export async function pageReply(ctx: Context, urls: string[], options: { waiting?: boolean, answered?: boolean, on?: string }): Promise<string[]> {
  formerOn(ctx, options.on);
  if (roleOf(ctx.env) !== undefined) throw new TpmError('ページの返事の状態を手で直せるのは TPM メンバーだけです。直すページの URL と訳を、roster ask tpm で TPM メンバーに送って頼んでください');
  if (options.waiting === options.answered) throw new TpmError('--waiting（返事待ちにする）か --answered（答えたにする）の、どちらか 1 つを付けてください');
  if (urls.length === 0) throw new TpmError('ページの URL を 1 つ以上書いてください');
  const state: ReplyState = options.answered ? 'answered' : 'waiting';
  const on = partyOption(options.on);
  // 書く前に、全て置き場のページの URL かを見る（途中まで書いて止まらないように）。
  const foreign = urls.find(url => !isStorePage(ctx, url));
  if (foreign !== undefined) throw new TpmError(`置き場（${pagesUrl(ctx.env)}）のページの URL ではありません: ${foreign}`);
  const lines: string[] = [];
  for (const url of urls) {
    const result = await setReply(ctx, url, state, on);
    if (result === 'done') {
      lines.push(`${REPLY_LABELS[on][state]}にした: ${url}`);
      continue;
    }
    if (result === 'down') throw down(ctx, '返事の状態は書いていません。');
    if (result === 'conflict') {
      throw new TpmError(state === 'answered'
        ? `そのページは、--on ${on} の相手の返事を待っていません（置き場は何も替えていない）: ${url}。今の待ちは roster page list --reply waiting --on <相手> で見る`
        : `そのページは、今ほかの相手の返事を待っています（置き場は待ちを移さない。何も替えていない）: ${url}。今の待ちは roster page list --reply waiting --on <相手> で見る。先にその待ちを --answered --on <相手> で外す`);
    }
    throw new TpmError(`そのページは置き場にありません: ${url}`);
  }
  return lines;
}

/** 控えの folder にあるページ（`<project>/<Key>/<種類>-<番号>.html`）を並べる。 */
function cached(dir: string): { project: string, key: string, kind: string, n: string, file: string }[] {
  const folders = (path: string): string[] => existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name) : [];
  return folders(dir).filter(project => PROJECT.test(project)).flatMap(project =>
    folders(join(dir, project)).filter(key => KEY.test(key)).flatMap(key =>
      readdirSync(join(dir, project, key)).flatMap((name) => {
        const m = PAGE_FILE.exec(name);
        return m === null ? [] : [{ project, key, kind: m[1] ?? '', n: m[2] ?? '', file: join(dir, project, key, name) }];
      })));
}

/**
 * 控えの folder にあって置き場に無いページを、同じ番号・file の時刻で置き場に入れる（前の置き場からの切り替えと、DB を失った後に使う）。
 * 何度打っても同じ結果になる。消したページ（置き場が 410 を返す番号）は入れない。置いたメンバーはわからないので、役割は依頼書と課題の写しだけ tpm、ほかは unknown、居場所は空で入る。
 * 同じ番号に別の中身があるページは入れず、並べて知らせる。控えの `<Key>/files/` にある file も、同じ決まりで入れる（file.ts の fileImport）。
 */
export async function pageImport(ctx: Context): Promise<string[]> {
  const dir = pagesDir(ctx.env);
  const added: string[] = [];
  const conflicts: string[] = [];
  let same = 0;
  let removed = 0;
  for (const page of cached(dir)) {
    const storePath = `/${[page.project, page.key, basename(page.file)].map(encodeURIComponent).join('/')}`;
    const query = new URLSearchParams({
      project: page.project,
      key: page.key,
      kind: page.kind,
      role: page.kind === 'brief' || page.kind === 'issue' ? 'tpm' : 'unknown',
      workspace: '',
      n: page.n,
      created_at: statSync(page.file).mtime.toISOString(),
    });
    if (await post(ctx, { file: page.file }, query) !== 'taken') {
      added.push(storePath);
      continue;
    }
    // もうある番号。中身が同じなら入っている。違えば、置き場を通さずに置かれた物とぶつかっている。
    // 消したページ（410）は、番号が残っているので入らない。控えだけが残っていた物。
    const seen = await compareStored(ctx, storePath, page.file);
    if (seen === 'same') same += 1;
    else if (seen === 'removed') removed += 1;
    else conflicts.push(page.file);
  }
  return [
    `入れた: ${added.length} 枚・もう入っていた: ${same} 枚・消したページ: ${removed} 枚・ぶつかった: ${conflicts.length} 枚（控えの folder: ${dir}）`,
    ...added.map(path => `+ ${pagesUrl(ctx.env)}${path}`),
    ...conflicts.map(file => `! 同じ番号に別の中身がある（入れていない。要るなら roster page put で置き直す）: ${file}`),
    ...await fileImport(ctx),
  ];
}

/** `roster page delete` の旗。 */
export interface PageDeleteOptions {
  /** この Key のページを全て消す。 */
  key?: string
  /** この project のページを消す（既定は今の project）。--key が無ければ project のページを全て消す。 */
  project?: string
  /** 一覧を見せるだけでなく、本当に消す。 */
  yes?: boolean
  /** Auditor が置いたページを消す訳（HUMAN の言葉）。無ければ、Auditor のページは消せない。 */
  human?: string
}

/** 消す物 1 つ。置き場に頼む引数と、控えの中で消す物（file か folder）。 */
interface DeleteTarget {
  query: URLSearchParams
  /** 置き場の中の path のうち、消す物に当たるか。 */
  covers: (path: string) => boolean
  /** 控えの folder の中の、消す file か folder（project・Key ごとなら folder ごと消す）。 */
  local: string[]
  /** 合う file（ページが参照する画像など）も一緒に消すか（Key・project ごとの時）。 */
  files: boolean
}

/**
 * ページを消す（戻せない）。消してよいのは TPM メンバーだけ（メンバーの居場所から打つと止まる）。
 * URL を名指すか、--key（今の project か --project の、その Key のページ全て）か、--project だけ（その project のページ全て）。
 * --key・--project の時は、合う file も一緒に消す。
 * Auditor が置いたページは、HUMAN の言葉（--human）が無ければ消さない（消した事は audits.jsonl に残る）。
 * まず消す物を一覧で出し、--yes を付けたときだけ置き場に頼む。置き場は番号を残すので、消した URL は 410 になり、同じ番号は 2 度使われない。
 * 消した後に、控えの file（Key・project ごとなら folder）も消す。
 */
export async function pageDelete(ctx: Context, urls: string[], options: PageDeleteOptions): Promise<string[]> {
  if (roleOf(ctx.env) !== undefined) throw new TpmError('ページを消せるのは TPM メンバーだけです。消すページの URL と訳を、roster ask tpm で TPM メンバーに送って頼んでください');
  const targets = deleteTargets(ctx, urls, options);
  const dir = pagesDir(ctx.env);
  const found: { target: DeleteTarget, pages: PageRecord[], files: FileRecord[] }[] = [];
  for (const target of targets) {
    const query = new URLSearchParams({ project: target.query.get('project') ?? '', limit: '1000' });
    const key = target.query.get('key');
    if (key !== null) query.set('key', key);
    const r = await pagesRequest(ctx, { op: 'ListPages', query });
    if (r.code === '000') throw down(ctx, 'ページは消していません。');
    if (r.code !== '200') throw new TpmError(`置き場が一覧を返しませんでした（${r.code}）: ${reason(r.body)}`);
    const pages = (JSON.parse(r.body) as { pages: PageRecord[] }).pages.filter(p => target.covers(p.path));
    found.push({ target, pages, files: target.files ? await findFiles(ctx, query) : [] });
  }
  const pages = found.flatMap(f => f.pages);
  const files = found.flatMap(f => f.files);
  if (pages.length === 0 && files.length === 0) return ['置き場に、消すページは無い'];
  // Auditor のページは、TPM メンバーの回し方も見る監査の報告。TPM メンバーの手だけでは消さない。
  const audits = pages.filter(p => p.role === 'auditor');
  if (audits.length > 0 && (options.human === undefined || options.human.trim() === '')) {
    throw new TpmError([
      `Auditor が置いたページが ${audits.length} 枚あります。消していません。`,
      ...audits.map(p => `${pagesUrl(ctx.env)}${p.path}  ${p.title}`),
      '消す訳があれば、HUMAN に確かめ、その言葉を --human "<HUMAN の言葉>" に添えて打ち直してください（消した事は記録に残り、次の監査が見る）',
    ].join('\n'));
  }
  if (!options.yes) {
    return [
      ...pages.length > 0 ? [`消すページ（${pages.length} 枚。戻せない）:`, ...pages.map(p => `${pagesUrl(ctx.env)}${p.path}  ${p.title}`)] : [],
      ...files.length > 0 ? [`消す file（${files.length} 個。戻せない）:`, ...files.map(f => `${pagesUrl(ctx.env)}${f.path}  ${sizeText(f)}`)] : [],
      '消すには、同じ命令に --yes を付けて打ってください',
    ];
  }
  const removed: { pages: string[], files: string[] }[] = [];
  for (const { target, files } of found) {
    const r = await pagesRequest(ctx, { op: 'DeletePages', query: target.query });
    if (r.code === '000') throw down(ctx, 'ページは消していません。');
    if (r.code !== '200') throw new TpmError(`置き場がページを消しませんでした（${r.code}）: ${reason(r.body)}`);
    const gone = { pages: (JSON.parse(r.body) as { removed: string[] }).removed, files: files.length > 0 ? await removeFiles(ctx, target.query) : [] };
    for (const local of target.local) removeLocal(dir, local);
    removed.push(gone);
  }
  for (const p of audits) appendAudit(ctx, { kind: 'page-deleted', url: `${pagesUrl(ctx.env)}${p.path}`, by: actor(ctx.env).by, ceo: options.human ?? '' });
  const [gonePages, goneFiles] = [removed.flatMap(g => g.pages), removed.flatMap(g => g.files)];
  return [
    `消した: ${gonePages.length} 枚（控えも消した）`,
    ...gonePages.map(path => `- ${pagesUrl(ctx.env)}${path}`),
    ...goneFiles.length > 0 ? [`消した file: ${goneFiles.length} 個`, ...goneFiles.map(path => `- ${pagesUrl(ctx.env)}${path}`)] : [],
  ];
}

/** 消す物を、URL か旗から作る。 */
function deleteTargets(ctx: Context, urls: string[], options: PageDeleteOptions): DeleteTarget[] {
  const dir = pagesDir(ctx.env);
  if (urls.length > 0) {
    if (options.key !== undefined || options.project !== undefined) throw new TpmError('URL と --key・--project は一緒に書けません');
    return urls.map((url) => {
      const [project = '', key = '', file = '', ...rest] = (inStore(ctx.env, url) ?? '').split('/');
      const m = PAGE_FILE.exec(file);
      if (m === null || rest.length > 0 || !PROJECT.test(project) || !KEY.test(key)) throw new TpmError(`置き場のページの URL ではありません: ${url}`);
      const path = `/${project}/${key}/${file}`;
      return { query: new URLSearchParams({ project, key, kind: m[1] ?? '', n: m[2] ?? '' }), covers: p => p === path, local: [join(dir, project, key, file), reviewCopyOf(join(dir, project, key, file))], files: false };
    });
  }
  const project = options.project ?? basename(ctx.state.dir);
  if (!PROJECT.test(project)) throw new TpmError(`project の名に使えない字があります: ${project}`);
  if (options.key === undefined) {
    if (options.project === undefined) throw new TpmError('消すページの URL か、--key <Key>・--project <名> を書いてください');
    return [{ query: new URLSearchParams({ project }), covers: p => p.startsWith(`/${project}/`), local: [join(dir, project)], files: true }];
  }
  const key = requirePageKey(options.key);
  return [{ query: new URLSearchParams({ project, key }), covers: p => p.startsWith(`/${project}/${key}/`), local: [join(dir, project, key)], files: true }];
}
