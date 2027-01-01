// 文言の確認の依頼と判定（AI-141 の段 4）。
// 課題のメンバーが roster ask wording で PR を名指して頼む（状態は レビュー待ちの種類で「文言 roster#12」。castlist の待ちの種類は替えない）。命令は先に PR の head を読み、差分はその head を名指して GitHub の compare で取り（JSON が字を返さない file は、同じ範囲を diff の形で取り直す。local-112）、差分の file を書いて、
// 【ask-wording】を Managing Editor へじかに届ける。Managing Editor は、方針の抜き書きを書いて skill wording-check を呼び、判定のページを置いて
// roster report wording で返す（【wording】は頼んだメンバーへじかに届く）。見直しは前の head からの差分だけを渡し、字が前と同じなら前の判定を引き継ぐ。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Context } from '../context.ts';
import { assertOwnPr } from '../own-pr.ts';
import { WAIT } from '../protocol.ts';
import { parsePullName, sameTarget } from '../reviews.ts';
import { isAlive, readRole, type RoleRecord } from '../roster.ts';
import { selfOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { addWordingAsk, diffFile, isOpenAsk, patchWordingAsk, readGate, readWordingAsks, writeGate, removeWordingAsk, WORDING_VERDICTS, type WordingAsk, type WordingVerdict } from '../wording.ts';
import { addedPrint, bodyOf, COMPARE_FILE_LIMIT, diffText, fillPatches, lacksPatch, ownLines, pickFiles, splitDiff, WORDING_COMPARE_JQ, type CompareFile } from '../wording-diff.ts';
import { notAuditor, reportNote, sender, showWait, toPeer, wait } from './messages.ts';
import { isPageUrl } from './store.ts';

/** Managing Editor の名簿の Key（HUMAN の直下の役。protocol.ts の HUMAN_DIRECT）。 */
export const EDITOR_KEY = 'managing-editor';

/** 依頼の label（状態・一覧に書く `roster#12`）。 */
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
      // sha も写す（patch の無い file の指紋は sha で作る。落とすと、大きな文書の字だけを替えた見直しで前の判定を引き継ぐ。local-112）。
      .map(f => ({ filename: f.filename, status: f.status, ...(typeof f.sha === 'string' ? { sha: f.sha } : {}), ...(typeof f.patch === 'string' ? { patch: f.patch } : {}) }));
    return { status: got.status, files };
  }
  catch {
    return undefined;
  }
}

/**
 * compare の JSON が差分の字（patch）を返さない file が在る時だけ、同じ範囲（from...to）の compare を diff の形（`Accept: application/vnd.github.diff`）で 1 度取り、その file の patch を埋める（local-112）。
 * diff の形は gh pr diff と同じ字で、from と to を名指せるので、読んだ head と字がずれず、見直し（前の head...head）でも同じ範囲の字が取れる。
 * diff の形の取得も失敗した（GitHub の上限を越えた）時と、途中で切れた patch は埋めずに返す（その file は見ない file に残り、Managing Editor が Not assessed を返す）。refetched は、取り直しを試みたか（見ない file の訳の字を替える）。
 */
function refetch(ctx: Context, pull: { owner: string, repo: string }, from: string, to: string, files: CompareFile[]): { files: CompareFile[], refetched: boolean } {
  if (!files.some(lacksPatch)) return { files, refetched: false };
  const r = ctx.exec('gh', ['api', `repos/${pull.owner}/${pull.repo}/compare/${from}...${to}`, '-H', 'Accept: application/vnd.github.diff']);
  if (r.status !== 0) return { files, refetched: true };
  return { files: fillPatches(files, splitDiff(r.stdout)).files, refetched: true };
}

/** roster ask wording の旗。 */
export interface AskWordingOptions {
  url: string
  /** 自分の課題の物でない PR を、訳を書いて名指す。 */
  notMine?: string
}

/**
 * 課題のメンバーが、PR の文言の確認を Managing Editor に頼む（【ask-wording】）。
 * 字が前の判定の時と同じ（rebase だけ）なら、前の判定を引き継いで、Managing Editor を通さない。Managing Editor が起きていなければ、依頼を残して TPM メンバーへ知らせる。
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
  // 返っていない依頼が同じ head なら断る。head が替わっていれば、古い依頼を「替わった」と記録して、新しい依頼を出す（古い head の判定は merge 条件で使えない。review-7 の指摘 5）。
  const open = mine.find(isOpenAsk);
  if (open !== undefined && open.head === pr.head) throw new TpmError(`同じ PR の文言の確認を、もう頼んであります（#${open.n}。${open.askedAt} に頼んだ・同じ head）。2 度目は送っていません。判定は Managing Editor から【wording】で届きます`);
  const compared = compare(ctx, pull, pr.base, pr.head);
  if (compared === undefined) throw new TpmError(`PR の差分を読めません（GitHub の compare ${pr.base}...${pr.head.slice(0, 12)}）。頼んでいません。打ち直してください`);
  // compare が差分の字を返さない file（1 行が長い大きな文書など）は、同じ範囲の diff の形で取り直して埋める。diff の形も返さない file だけが見ない file に残る（local-112）。
  const filled = refetch(ctx, pull, pr.base, pr.head, compared.files);
  const full = { ...compared, files: filled.files };
  const picked = pickFiles(full.files, { refetched: filled.refetched });
  const truncated = full.files.length >= COMPARE_FILE_LIMIT;
  const print = addedPrint(full.files, pr.body);
  // 見る足した行が無い（lock・画像・バージョンの字だけ）PR は「対象外」と記録して、判定を待たない（常駐は後で roster wording list で見る。計画の 4 の表）。
  // GitHub が差分の字を返さない file が在る PR と、compare の file の上限に達した PR は、見ていない字が在りうるので対象外にせず、常駐へ送る（review-9 の指摘 1・2）。
  if (picked.kept.length === 0 && !truncated && picked.skipped.every(s => !s.unseen)) {
    const exempt = addWordingAsk(ctx, n => ({ key: self.key, url: pull.url, by: self.title, head: pr.head, from: pr.base, diff: diffFile(ctx.state, n), lines: 0, print, exempt: true }));
    if (open !== undefined) patchWordingAsk(ctx, open.n, { superseded: exempt.n });
    return [`見る字が無いので、対象外と記録しました（依頼 #${exempt.n}。${picked.skipped.map(s => `${s.filename}: ${s.why}`).join('・') || '足した行が無い'}。Managing Editor を通さず、文言の merge 条件も満たしたとする）`, ...notMine];
  }
  // 引き継ぎの元と、差分の起点は、見た判定（Approved・Concerns・Needs changes）の依頼だけ。Not assessed は「見ていない」ので飛ばす（review-7 の指摘 1）。
  const previous = mine.filter(a => a.verdict === 'approve' || a.verdict === 'concerns' || a.verdict === 'reject').at(-1);
  // 見直しで、file の字も PR の本文も前と同じ（rebase だけ）なら、前の判定を引き継ぐ（compare の file の上限に達した時は、全ての字を見られないので引き継がない）。
  const carry = (prior: WordingAsk & { verdict: WordingVerdict }, why: string): string[] => {
    const carried = addWordingAsk(ctx, () => ({ key: self.key, url: pull.url, by: self.title, head: pr.head, from: prior.head, diff: prior.diff, lines: 0, print, previous: prior.n, inherited: prior.n, ...pick(prior, ['verdict', 'page', 'summary', 'escalatedAt']), checkedAt: ctx.now().toISOString() }));
    return [`${why}、判定 ${WORDING_VERDICTS[prior.verdict]} を引き継ぎました（依頼 #${carried.n}。Managing Editor を通していない。見た head: ${pr.head.slice(0, 12)}）`, ...notMine];
  };
  if (previous?.verdict !== undefined && previous.print === print && !truncated) return carry({ ...previous, verdict: previous.verdict }, `字が前の依頼 #${previous.n} と同じなので`);
  // 見直しは、前に見た head からの差分だけを渡す（前の head が今の head の祖先でない時は、base からの全て。head が同じで本文だけを直した時は、file が無く本文だけ）。前の head からの差分のうち、この PR の差分（base...head）に在る file だけを残す
  // （その間に base を branch に merge していると、base から入ったほかの PR の字が混ざるため。review-7 の提案 6。同じ file の中に混ざった行は、下の ownLines が除く。local-112）。
  const since = previous === undefined ? undefined : compare(ctx, pull, previous.head, pr.head);
  const inPr = new Set(full.files.map(f => f.filename));
  // 前の head からの差分でも字を返さない file は、同じ範囲（前の head...head）の diff の形で取り直す（local-112）。
  const sinceOk = since !== undefined && (since.status === 'ahead' || since.status === 'identical');
  const sinceFilled = sinceOk ? refetch(ctx, pull, previous!.head, pr.head, since.files.filter(f => inPr.has(f.filename))) : undefined;
  // この PR の差分に無い file（main から入った物・変更を取り消した物）は、字を取り直さずに ownLines へ渡す（file ごと除くか、取り消したと見る）。
  const sinceAll = sinceFilled === undefined ? undefined : [...sinceFilled.files, ...since!.files.filter(f => !inPr.has(f.filename))];
  // main を取り込んで入ったほかの PR の字を除く: 前の head からの差分の行を、今の全ての差分（base...head）と前の全ての差分（base...前の head）に照らして、この PR の字だけを残す
  // （Managing Editor の【edit-request】。local-112）。前の全ての差分を読めない時は、今までどおり file だけで除く。
  // 前の全ての差分の取り直しは、見直しの差分に在る file だけ（ownLines が引くのはそれだけ。字を返さない大きな文書をもう 1 度取らない。review-4 の提案 2）。
  const sinceNames = new Set((sinceAll ?? []).map(f => f.filename));
  const beforeRaw = sinceFilled === undefined ? undefined : compare(ctx, pull, pr.base, previous!.head);
  const before = beforeRaw === undefined ? undefined : refetch(ctx, pull, pr.base, previous!.head, beforeRaw.files.filter(f => sinceNames.has(f.filename))).files;
  const own = sinceFilled === undefined || sinceAll === undefined ? undefined : before === undefined ? { files: sinceFilled.files, dropped: [], withdrawn: undefined } : ownLines(sinceAll, full.files, before);
  const part = sinceFilled !== undefined && own !== undefined ? { from: previous!.head, files: own.files } : { from: pr.base, files: full.files };
  // 前の head からの file の差分が無く、本文も空（本文を消した・file の直しを取り消した）なら、見る字が無い。Approved・Concerns は前の判定を引き継ぐ（新しい字が無いので崩れない。review-17 の提案 1・review-18 の提案）。
  // Needs changes は引き継がない。指摘の字を消して直した回なので、消した字で前の指摘が直ったかを Managing Editor が見る（引き継ぐと、直したのに毎回止まる。review-19 の提案）。
  const nothing = previous !== undefined && part.files.length === 0 && bodyOf(pr.body).length === 0 && !truncated;
  if (nothing && previous.verdict !== undefined && previous.verdict !== 'reject') return carry({ ...previous, verdict: previous.verdict }, `前の依頼 #${previous.n} の後に見る字が無い（file の差分が無く、PR の本文が空）ので`);
  // 取り消した file は、前の全ての差分に在って今の全ての差分に無い file（読めない時は、今までどおり今の全ての差分に無い file 全て）。
  const withdrawn = nothing ? own?.withdrawn ?? (since?.files ?? []).map(f => f.filename).filter(name => !inPr.has(name)) : [];
  const mainNotes = [
    ...(own?.dropped ?? []).map(d => d.lines === undefined ? `# 除いた file: ${d.filename}（main を取り込んで入った、ほかの PR の変更）` : `# 除いた行: ${d.filename} の ${d.lines} 行（main を取り込んで入った、ほかの PR の字）`),
    ...(sinceFilled !== undefined && before === undefined ? ['# 前の head までの差分を読めないので、main を取り込んで入った行は除いていない（file だけを除いた）'] : []),
  ];
  const notes = nothing ? [...mainNotes, `# 前の依頼 #${previous.n}（Needs changes）の後に足した字は無い。消した字で、前の指摘が直ったかを見る。`, ...withdrawn.map(name => `# 変更を取り消した file: ${name}`), '# PR の本文は空'] : mainNotes;
  const shown = part.files === full.files ? picked : pickFiles(part.files, { refetched: sinceFilled?.refetched === true });
  const { text, lines } = diffText({ url: pull.url, head: pr.head, from: part.from, files: shown.kept, skipped: shown.skipped, body: pr.body, truncated: part.files.length >= COMPARE_FILE_LIMIT, notes });
  const ask = addWordingAsk(ctx, n => ({ key: self.key, url: pull.url, by: self.title, head: pr.head, from: part.from, diff: diffFile(ctx.state, n), lines, print, ...(previous === undefined ? {} : { previous: previous.n }) }));
  // 古い依頼の「替わった」は、新しい依頼が残ると決まってから書く（書き出しか送りが落ちて新しい依頼を消した時に、無い番号を指さない。review-8 の提案 1）。
  const supersede = (): void => {
    if (open !== undefined) patchWordingAsk(ctx, open.n, { superseded: ask.n });
  };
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
    supersede();
    out = [sent.note, `依頼: #${ask.n}（足した行 ${lines}・差分の file ${ask.diff}）`];
  }
  else {
    // 常駐は HUMAN が起こすので、命令は起こさない。依頼は残し（起きた時の名乗りで渡る）、班の TPM メンバーへ知らせる（TPM 側が Director・HUMAN へ伝える）。
    supersede();
    const told = await reportNote(ctx, { text: `Managing Editor が起きていないので、文言の確認の依頼 #${ask.n}（${pull.url}）を渡せませんでした。依頼は残してあり、Managing Editor が起きた時の名乗りで渡ります。HUMAN に roster editor start で起こしてもらうよう伝えてください` });
    out = [`Managing Editor が起きていません。依頼 #${ask.n} は残しました（起きた時の名乗りで渡る。足した行 ${lines}）`, ...told];
  }
  return [...out, ...notMine, ...wait(ctx, 'review', `文言 ${label}`)];
}

/** 欄を写す（在る物だけ）。 */
function pick<T extends object, K extends keyof T>(from: T, keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.filter(k => from[k] !== undefined).map(k => [k, from[k]])) as Pick<T, K>;
}

/** 【ask-wording】の本文: 依頼の番号・PR・差分の file・足した行の数・見直しの元。 */
export function askBody(ask: Pick<WordingAsk, 'n' | 'url' | 'diff' | 'lines' | 'head'>, previous?: Pick<WordingAsk, 'n'>): string {
  return [
    `依頼: #${ask.n} ${ask.url}`,
    `差分: ${ask.diff}`,
    `足した行: ${ask.lines}`,
    `見る head: ${ask.head.slice(0, 12)}`,
    ...(previous === undefined ? [] : [`見直し: 前の依頼 #${previous.n} の後の差分だけ`]),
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
  if (self.role !== 'managing-editor') throw new TpmError('roster report wording は、Managing Editor が打ちます。文言の確認を頼むのは roster ask wording');
  if (!Object.hasOwn(WORDING_VERDICTS, options.verdict)) throw new TpmError(`--verdict は ${Object.entries(WORDING_VERDICTS).map(([id, label]) => `${id}＝${label}`).join('・')} のどれかにしてください`);
  const verdict = options.verdict as WordingVerdict;
  if (!isPageUrl(ctx.env, options.url)) throw new TpmError(`--url は、roster page put で置いた判定のページの URL にしてください: ${options.url}`);
  const asks = readWordingAsks(ctx);
  const ask = asks.find(a => a.n === options.request);
  if (ask === undefined) throw new TpmError(`文言の確認の依頼 #${options.request} がありません（roster wording list --open で見る）。送っていません`);
  if (ask.superseded !== undefined) throw new TpmError(`依頼 #${ask.n} は、新しい head の依頼 #${ask.superseded} に替わりました。そちらに返してください（roster wording list --open）。送っていません`);
  if (ask.verdict !== undefined) throw new TpmError(`依頼 #${ask.n} には、もう判定を返しています（${WORDING_VERDICTS[ask.verdict]}・${ask.checkedAt ?? ''}）。送っていません`);
  const label = WORDING_VERDICTS[verdict];
  const body = `${options.url} 判定: ${label}／一言: ${options.summary}／依頼: #${ask.n} ${ask.url}／見た head: ${ask.head.slice(0, 12)}`;
  const owner: RoleRecord | undefined = readRole(ctx, ask.key);
  const checkedAt = ctx.now().toISOString();
  // 判定は、送る前に記録する（merge 条件は記録を見る。頼んだメンバーが閉じていても・送りが落ちても、次のメンバーが引ける。review-7 の指摘 3）。
  patchWordingAsk(ctx, ask.n, { verdict, page: options.url, summary: options.summary, checkedAt });
  let sent: { note: string } | string;
  try {
    sent = owner === undefined ? `${ask.key} のメンバーが名簿にいないので、送っていません（判定は記録した）` : await toPeer(ctx, self, owner, 'wording', body, ask.ask);
  }
  catch (e) {
    sent = `${ask.key} のメンバーへ送れませんでした（判定は記録した。メンバーは roster wording list で引ける）: ${(e instanceof Error ? e.message : String(e)).split('\n')[0] ?? ''}`;
  }
  const left = asks.filter(a => isOpenAsk(a) && a.n !== ask.n);
  if (left.length === 0) showWait(ctx, WAIT.human('文言の方針・確認の依頼'));
  return [
    typeof sent === 'string' ? sent : sent.note,
    `記録した: 依頼 #${ask.n} ${label}（見た head: ${ask.head.slice(0, 12)}）`,
    left.length === 0 ? '返していない依頼は無い' : `返していない依頼: ${left.map(a => `#${a.n}`).join(' ')}（roster wording list --open）`,
  ];
}

/** 依頼 1 件の行。 */
export const askLine = (a: WordingAsk): string =>
  `#${a.n} ${a.exempt === true ? '対象外' : a.verdict === undefined ? '返していない' : WORDING_VERDICTS[a.verdict]}${a.allowed === undefined ? '' : `（通した: ${a.allowed.by === 'human' ? 'HUMAN' : 'Managing Editor'}「${a.allowed.note}」${a.verdict === undefined ? '。判定は後で' : ''}）`}${a.inherited === undefined ? '' : `（#${a.inherited} を引き継ぎ）`} ${a.url} ${a.key} 頼んだ ${a.askedAt} 差分 ${a.diff}（足した行 ${a.lines}）${a.superseded === undefined ? '' : ` 替わった（#${a.superseded}）`}${a.ask === undefined && isOpenAsk(a) ? ' まだ渡していない' : ''}`;

/** 依頼の一覧（open なら、返していない物だけ）。 */
export function wordingList(ctx: Context, options: { open: boolean }): string[] {
  const asks = readWordingAsks(ctx).filter(a => !options.open || isOpenAsk(a));
  if (asks.length === 0) return [options.open ? '返していない文言の確認の依頼は無い' : '文言の確認の依頼は無い'];
  return asks.map(askLine);
}

/** 打った者が HUMAN の terminal か（roster が起こしていない session: 名簿の Key も役も無い）。 */
const humanTerminal = (env: NodeJS.ProcessEnv): boolean => selfOf(env).key === undefined && selfOf(env).roleText === undefined;

/**
 * merge 条件を入れる・切る・外す命令を打てる者: --human の形は HUMAN の terminal だけ（HUMAN の言葉の原文を残す）、--note の形は Managing Editor だけ。
 * 課題のメンバー・TPM メンバー・Director は打てない（課題のメンバーが自分で merge 条件を外せないように。guard も止める。計画の 4 の表）。
 */
function decider(ctx: Context, options: { human?: string, note?: string }, command: string): { by: 'managing-editor' | 'human', note: string } {
  const human = options.human?.trim();
  const note = options.note?.trim();
  if ((human === undefined || human === '') === (note === undefined || note === '')) throw new TpmError(`${command} には、--human "<HUMAN の言葉>"（HUMAN の terminal）か --note "<訳>"（Managing Editor）のどちらか 1 つを付けてください`);
  if (human !== undefined && human !== '') {
    if (!humanTerminal(ctx.env)) throw new TpmError(`${command} --human は、HUMAN が自分の terminal で打ちます（roster が起こしたメンバー・TPM メンバー・Director は打てない）`);
    return { by: 'human', note: human };
  }
  if (selfOf(ctx.env).roleText !== 'managing-editor') throw new TpmError(`${command} --note は、Managing Editor が打ちます（課題のメンバー・TPM メンバー・Director は打てない。判定を受けない時は roster ask tpm で上げる）`);
  return { by: 'managing-editor', note: note ?? '' };
}

/** その PR だけ、文言の判定を待たずに通す（roster wording allow）。依頼の今の head にだけ効く（後に commit が入れば、また止まる）。 */
export function wordingAllow(ctx: Context, n: number, options: { human?: string, note?: string }): string[] {
  const who = decider(ctx, options, 'roster wording allow');
  const ask = readWordingAsks(ctx).find(a => a.n === n);
  if (ask === undefined) throw new TpmError(`文言の確認の依頼 #${n} がありません（roster wording list で見る）`);
  const later = readWordingAsks(ctx).find(a => a.n > n && sameTarget(a.url, ask.url));
  if (later !== undefined) throw new TpmError(`依頼 #${n} の後に、同じ PR の依頼 #${later.n} があります。merge 条件の確認で見るのは、いちばん新しい依頼（#${later.n}）です。そちらを名指してください`);
  patchWordingAsk(ctx, n, { allowed: { by: who.by, at: ctx.now().toISOString(), note: who.note } });
  return [`通した: 依頼 #${n} ${ask.url}（見た head ${ask.head.slice(0, 12)} にだけ効く。後に commit が入れば、また止まる）`, `訳: ${who.note}`, 'Managing Editor は、後でこの PR の字を見直す（roster wording list に「通した」と出る）'];
}

/** 文言の merge 条件を入れる・切る（roster wording gate on|off）。状態の folder の wording/gate.jsonc に書く（組織では全ての班に効く）。 */
export function wordingGate(ctx: Context, state: string, options: { human?: string, note?: string }): string[] {
  if (state !== 'on' && state !== 'off' && state !== 'show') throw new TpmError('roster wording gate の後ろは on・off・show のどれかにしてください');
  if (state === 'show') {
    const gate = readGate(ctx);
    return [gate === undefined ? '文言の merge 条件: 切れている（記録が無い。既定）' : `文言の merge 条件: ${gate.on ? '入っている' : '切れている'}（${gate.at}・${gate.by === 'human' ? 'HUMAN' : 'Managing Editor'}: ${gate.note}）`];
  }
  const who = decider(ctx, options, 'roster wording gate');
  writeGate(ctx, { on: state === 'on', at: ctx.now().toISOString(), by: who.by, note: who.note });
  return [state === 'on'
    ? '文言の merge 条件を入れた: 次の roster pr merge・roster ship から、文言の判定（と判定が見た head）が無い PR は merge しない'
    : '文言の merge 条件を切った: merge の命令は文言の判定を見ない（依頼と Managing Editor は残る）', `訳: ${who.note}`];
}
