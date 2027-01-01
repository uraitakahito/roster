// 文言の確かめの頼みと判定（AI-141 の段 4）。
// 課題のメンバーが roster ask wording で PR を名指して頼む（状態は レビュー待ちの種類で「文言 roster#12」。castlist の待ちの種類は替えない）。命令は先に PR の head を読み、差分はその head を名指して GitHub の compare で取り、差分の file を書いて、
// 【ask-wording】を Managing Editor へじかに届ける。Managing Editor は、方針の抜き書きを書いて skill wording-check を呼び、判定のページを置いて
// roster report wording で返す（【wording】は頼んだメンバーへじかに届く）。見直しは前の head からの差分だけを渡し、字が前と同じなら前の判定を引き継ぐ。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Context } from '../context.ts';
import { assertOwnPr } from '../own-pr.ts';
import { WAIT } from '../protocol.ts';
import { parsePullName, sameTarget } from '../reviews.ts';
import { isAlive, readRole, type RoleRecord } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { addWordingAsk, diffFile, isOpenAsk, patchWordingAsk, readWordingAsks, removeWordingAsk, WORDING_VERDICTS, type WordingAsk, type WordingVerdict } from '../wording.ts';
import { addedPrint, COMPARE_FILE_LIMIT, diffText, pickFiles, WORDING_COMPARE_JQ, type CompareFile } from '../wording-diff.ts';
import { notAuditor, reportNote, sender, showWait, toPeer, wait } from './messages.ts';
import { isPageUrl } from './store.ts';

/** Managing Editor の名簿の Key（HUMAN の直下の役。protocol.ts の HUMAN_DIRECT）。 */
const EDITOR_KEY = 'managing-editor';

/** 頼みの label（状態・一覧に書く `roster#12`）。 */
const pullLabel = (url: string): string => {
  const p = parsePullName(url);
  return p === undefined ? url : `${p.repo}#${p.number}`;
};

/** PR の head・base の branch・本文（gh pr view）。読めなければ undefined。 */
function viewForWording(ctx: Context, url: string): { head: string, base: string, body: string } | undefined {
  const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'headRefOid,baseRefName,body']);
  if (r.status !== 0) return undefined;
  try {
    const got = JSON.parse(r.stdout) as { headRefOid?: unknown, baseRefName?: unknown, body?: unknown };
    if (typeof got.headRefOid !== 'string' || got.headRefOid === '' || typeof got.baseRefName !== 'string' || got.baseRefName === '') return undefined;
    return { head: got.headRefOid, base: got.baseRefName, body: typeof got.body === 'string' ? got.body : '' };
  }
  catch {
    return undefined;
  }
}

/** GitHub の compare（from...to）の status と file ごとの patch。読めなければ undefined。 */
function compare(ctx: Context, pull: { owner: string, repo: string }, from: string, to: string): { status: string, files: CompareFile[] } | undefined {
  const r = ctx.exec('gh', ['api', `repos/${pull.owner}/${pull.repo}/compare/${from}...${to}`, '--jq', WORDING_COMPARE_JQ]);
  if (r.status !== 0) return undefined;
  try {
    const got = JSON.parse(r.stdout) as { status?: unknown, files?: unknown };
    if (typeof got.status !== 'string' || !Array.isArray(got.files)) return undefined;
    const files = (got.files as Partial<CompareFile>[]).filter((f): f is CompareFile => typeof f.filename === 'string' && typeof f.status === 'string')
      .map(f => ({ filename: f.filename, status: f.status, ...(typeof f.patch === 'string' ? { patch: f.patch } : {}) }));
    return { status: got.status, files };
  }
  catch {
    return undefined;
  }
}

/** roster ask wording の旗。 */
export interface AskWordingOptions {
  url: string
  /** 自分の課題の物でない PR を、訳を書いて名指す。 */
  notMine?: string
}

/**
 * 課題のメンバーが、PR の文言の確かめを Managing Editor に頼む（【ask-wording】）。
 * 字が前の判定の時と同じ（rebase だけ）なら、前の判定を引き継いで、Managing Editor を通さない。Managing Editor が起きていなければ、頼みを残して TPM メンバーへ知らせる。
 */
export async function askWording(ctx: Context, options: AskWordingOptions): Promise<string[]> {
  const self = await sender(ctx);
  // Auditor・Managing Editor・Staff Engineer メンバーは頼まない（notAuditor が断る）。
  notAuditor(self, 'roster ask wording');
  const pull = parsePullName(options.url);
  if (pull === undefined || !options.url.startsWith('https://')) throw new TpmError(`--url は github.com の PR の URL にしてください: ${options.url}`);
  const notMine = assertOwnPr(ctx, pull.url, { want: 'OPEN', command: 'roster ask wording', ...(options.notMine === undefined ? {} : { notMine: options.notMine }) });
  const mine = readWordingAsks(ctx).filter(a => a.key === self.key && sameTarget(a.url, pull.url));
  // 先に head を読み、差分はその head を名指して取る（読んだ head と差分がずれない。計画の review-1 の指摘 6）。
  const pr = viewForWording(ctx, pull.url);
  if (pr === undefined) throw new TpmError(`PR の head を読めません（gh pr view ${pull.url}）。頼んでいません。GitHub が応えているかを確かめて、打ち直してください`);
  // 返っていない頼みが同じ head なら断る。head が替わっていれば、古い頼みを「替わった」と記録して、新しい頼みを出す（古い head の判定は門で使えない。review-7 の指摘 5）。
  const open = mine.find(isOpenAsk);
  if (open !== undefined && open.head === pr.head) throw new TpmError(`同じ PR の文言の確かめを、もう頼んであります（#${open.n}。${open.askedAt} に頼んだ・同じ head）。2 度目は送っていません。判定は Managing Editor から【wording】で届きます`);
  const full = compare(ctx, pull, pr.base, pr.head);
  if (full === undefined) throw new TpmError(`PR の差分を読めません（GitHub の compare ${pr.base}...${pr.head.slice(0, 12)}）。頼んでいません。打ち直してください`);
  const picked = pickFiles(full.files);
  const truncated = full.files.length >= COMPARE_FILE_LIMIT;
  const print = addedPrint(full.files);
  // 引き継ぎの元と、差分の起点は、見た判定（Approved・Concerns・Needs changes）の頼みだけ。Not assessed は「見ていない」ので飛ばす（review-7 の指摘 1）。
  const previous = mine.filter(a => a.verdict === 'approve' || a.verdict === 'concerns' || a.verdict === 'reject').at(-1);
  // 見直しで、字が前と同じ（rebase だけ）なら、前の判定を引き継ぐ（compare の file の上限に達した時は、全ての字を見られないので引き継がない）。
  if (previous !== undefined && previous.print === print && !truncated) {
    const carried = addWordingAsk(ctx, () => ({ key: self.key, url: pull.url, by: self.title, head: pr.head, from: previous.head, diff: previous.diff, lines: 0, print, previous: previous.n, inherited: previous.n, ...pick(previous, ['verdict', 'page', 'summary']), checkedAt: ctx.now().toISOString() }));
    return [`字が前の頼み #${previous.n} と同じなので、判定 ${WORDING_VERDICTS[previous.verdict!]} を引き継ぎました（頼み #${carried.n}。Managing Editor を通していない。見た head: ${pr.head.slice(0, 12)}）`, ...notMine];
  }
  // 見直しは、前に見た head からの差分だけを渡す（前の head が今の head の祖先でない時は、base からの全て）。前の head からの差分のうち、この PR の差分（base...head）に在る file だけを残す
  // （その間に base を branch に merge していると、base から入ったほかの PR の字が混ざるため。review-7 の提案 6。同じ file の中に混ざった行は残る）。
  const since = previous === undefined ? undefined : compare(ctx, pull, previous.head, pr.head);
  const inPr = new Set(full.files.map(f => f.filename));
  const part = since !== undefined && since.status === 'ahead' ? { from: previous!.head, files: since.files.filter(f => inPr.has(f.filename)) } : { from: pr.base, files: full.files };
  const shown = part.files === full.files ? picked : pickFiles(part.files);
  const { text, lines } = diffText({ url: pull.url, head: pr.head, from: part.from, files: shown.kept, skipped: shown.skipped, body: pr.body, truncated: part.files.length >= COMPARE_FILE_LIMIT });
  const ask = addWordingAsk(ctx, n => ({ key: self.key, url: pull.url, by: self.title, head: pr.head, from: part.from, diff: diffFile(ctx.state, n), lines, print, ...(previous === undefined ? {} : { previous: previous.n }) }));
  if (open !== undefined) patchWordingAsk(ctx, open.n, { superseded: ask.n });
  try {
    mkdirSync(dirname(ask.diff), { recursive: true });
    writeFileSync(ask.diff, text);
  }
  catch (e) {
    removeWordingAsk(ctx, ask.n);
    throw e;
  }
  const label = pullLabel(pull.url);
  const editor = readRole(ctx, EDITOR_KEY);
  let out: string[];
  if (editor?.address !== undefined && isAlive(ctx, editor.address)) {
    let sent: { note: string, id: string };
    try {
      sent = await toPeer(ctx, self, editor, 'ask-wording', askBody(ask, previous));
    }
    catch (e) {
      removeWordingAsk(ctx, ask.n);
      throw e;
    }
    patchWordingAsk(ctx, ask.n, { ask: sent.id });
    out = [sent.note, `頼み: #${ask.n}（足した行 ${lines}・差分の file ${ask.diff}）`];
  }
  else {
    // 常駐は HUMAN が起こすので、命令は起こさない。頼みは残し（起きた時の名乗りで渡る）、班の TPM メンバーへ知らせる（TPM 側が Director・HUMAN へ伝える）。
    const told = await reportNote(ctx, { text: `Managing Editor が起きていないので、文言の確かめの頼み #${ask.n}（${pull.url}）を渡せませんでした。頼みは残してあり、Managing Editor が起きた時の名乗りで渡ります。HUMAN に roster editor start で起こしてもらうよう伝えてください` });
    out = [`Managing Editor が起きていません。頼み #${ask.n} は残しました（起きた時の名乗りで渡る。足した行 ${lines}）`, ...told];
  }
  return [...out, ...notMine, ...wait(ctx, 'review', `文言 ${label}`)];
}

/** 欄を写す（在る物だけ）。 */
function pick<T extends object, K extends keyof T>(from: T, keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.filter(k => from[k] !== undefined).map(k => [k, from[k]])) as Pick<T, K>;
}

/** 【ask-wording】の本文: 頼みの番号・PR・差分の file・足した行の数・見直しの元。 */
export function askBody(ask: Pick<WordingAsk, 'n' | 'url' | 'diff' | 'lines' | 'head'>, previous?: Pick<WordingAsk, 'n'>): string {
  return [
    `頼み: #${ask.n} ${ask.url}`,
    `差分: ${ask.diff}`,
    `足した行: ${ask.lines}`,
    `見る head: ${ask.head.slice(0, 12)}`,
    ...(previous === undefined ? [] : [`見直し: 前の頼み #${previous.n} の後の差分だけ`]),
  ].join(' ');
}

/** roster report wording の旗。 */
export interface ReportWordingOptions {
  request: number
  verdict: string
  url: string
  summary: string
}

/** Managing Editor が、判定のページと判定を、頼んだメンバーへじかに返す（【wording】）。 */
export async function reportWording(ctx: Context, options: ReportWordingOptions): Promise<string[]> {
  const self = await sender(ctx);
  if (self.role !== 'managing-editor') throw new TpmError('roster report wording は、Managing Editor が打ちます。文言の確かめを頼むのは roster ask wording');
  if (!Object.hasOwn(WORDING_VERDICTS, options.verdict)) throw new TpmError(`--verdict は ${Object.entries(WORDING_VERDICTS).map(([id, label]) => `${id}＝${label}`).join('・')} のどれかにしてください`);
  const verdict = options.verdict as WordingVerdict;
  if (!isPageUrl(ctx.env, options.url)) throw new TpmError(`--url は、roster page put で置いた判定のページの URL にしてください: ${options.url}`);
  const asks = readWordingAsks(ctx);
  const ask = asks.find(a => a.n === options.request);
  if (ask === undefined) throw new TpmError(`文言の確かめの頼み #${options.request} がありません（roster wording list --open で見る）。送っていません`);
  if (ask.superseded !== undefined) throw new TpmError(`頼み #${ask.n} は、新しい head の頼み #${ask.superseded} に替わりました。そちらに返してください（roster wording list --open）。送っていません`);
  if (ask.verdict !== undefined) throw new TpmError(`頼み #${ask.n} には、もう判定を返しています（${WORDING_VERDICTS[ask.verdict]}・${ask.checkedAt ?? ''}）。送っていません`);
  const label = WORDING_VERDICTS[verdict];
  const body = `${options.url} 判定: ${label}／一言: ${options.summary}／頼み: #${ask.n} ${ask.url}／見た head: ${ask.head.slice(0, 12)}`;
  const owner: RoleRecord | undefined = readRole(ctx, ask.key);
  const checkedAt = ctx.now().toISOString();
  // 判定は、送る前に記録する（merge の門は記録を見る。頼んだメンバーが閉じていても・送りが落ちても、次のメンバーが引ける。review-7 の指摘 3）。
  patchWordingAsk(ctx, ask.n, { verdict, page: options.url, summary: options.summary, checkedAt });
  let sent: { note: string } | string;
  try {
    sent = owner === undefined ? `${ask.key} のメンバーが名簿にいないので、送っていません（判定は記録した）` : await toPeer(ctx, self, owner, 'wording', body, ask.ask);
  }
  catch (e) {
    sent = `${ask.key} のメンバーへ送れませんでした（判定は記録した。メンバーは roster wording list で引ける）: ${(e instanceof Error ? e.message : String(e)).split('\n')[0] ?? ''}`;
  }
  const left = asks.filter(a => isOpenAsk(a) && a.n !== ask.n);
  if (left.length === 0) showWait(ctx, WAIT.human('文言の方針・確かめの頼み'));
  return [
    typeof sent === 'string' ? sent : sent.note,
    `記録した: 頼み #${ask.n} ${label}（見た head: ${ask.head.slice(0, 12)}）`,
    left.length === 0 ? '返していない頼みは無い' : `返していない頼み: ${left.map(a => `#${a.n}`).join(' ')}（roster wording list --open）`,
  ];
}

/** 頼み 1 件の行。 */
export const askLine = (a: WordingAsk): string =>
  `#${a.n} ${a.verdict === undefined ? '返していない' : WORDING_VERDICTS[a.verdict]}${a.inherited === undefined ? '' : `（#${a.inherited} を引き継ぎ）`} ${a.url} ${a.key} 頼んだ ${a.askedAt} 差分 ${a.diff}（足した行 ${a.lines}）${a.superseded === undefined ? '' : ` 替わった（#${a.superseded}）`}${a.ask === undefined && isOpenAsk(a) ? ' まだ渡していない' : ''}`;

/** 頼みの一覧（open なら、返していない物だけ）。 */
export function wordingList(ctx: Context, options: { open: boolean }): string[] {
  const asks = readWordingAsks(ctx).filter(a => !options.open || isOpenAsk(a));
  if (asks.length === 0) return [options.open ? '返していない文言の確かめの頼みは無い' : '文言の確かめの頼みは無い'];
  return asks.map(askLine);
}
