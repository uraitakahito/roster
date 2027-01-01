// たまに落ちる試験を、命令が見つけて台帳に書き、TPM メンバーに知らせる（t-q49q。protocol.md の「たまに落ちる試験」）。
// 探すのは、見張り（roster watch pr・main）と roster report merged が「通った」と判じた時だけ。探す手が落ちても、見張りの結果は変えない。
import type { Context } from '../context.ts';
import { lookFlaky, prSha, type FlakyFind, type FlakyWhere } from '../flaky.ts';
import { addIncident, FLAKY_TAG, ledgerBlocked, ownIncidents, readIncidents, updateIncident, writeIncident, type FlakyMark, type Incident } from '../incidents.ts';
import { parsePr, type PrRef } from '../watch.ts';
import { PUSH_LOG, type PushRecord } from './push.ts';
import { sendFoundIncident } from './messages.ts';
import { keyOf, selfOf } from '../self.ts';

/** 揺れを探さない役割: 読むだけのメンバー（レビューのメンバー・Auditor・Managing Editor。見張りは読むために打つ。メンバーの名で件を立てない）。 */
const NOT_FINDERS = new Set(['staff-engineer', 'auditor', 'managing-editor']);

/** この session で揺れを探すか: メンバーの session（$ROSTER_KEY がある）で、読むだけのメンバーでない時だけ。 */
export function findsFlaky(ctx: Context): boolean {
  const key = keyOf(ctx.env);
  const role = selfOf(ctx.env).roleText;
  return key !== undefined && key !== '' && !NOT_FINDERS.has(role ?? '');
}

/**
 * 読むだけのメンバーの session か: 名簿の Key を持ち、役が Staff Engineer メンバー・Auditor・Managing Editor（local-28・AI-141）。
 * findsFlaky の逆ではない: 名簿の Key の無い session（HUMAN が自分で起こした Claude Code・人の terminal）は、読むだけのメンバーに数えない。
 */
export function readsOnly(ctx: Context): boolean {
  const key = keyOf(ctx.env);
  return key !== undefined && key !== '' && NOT_FINDERS.has(selfOf(ctx.env).roleText ?? '');
}

const short = (sha: string): string => sha.slice(0, 7);

/** 見つけた揺れ 1 つ: 印と、台帳に書く事実の文。 */
export interface Found {
  mark: FlakyMark
  text: string
}

/** 同じ揺れの件: 同じ印（where・repo・workflow・sha で、job が重なる）か、落ちた回の id を文に含む件（メンバーが手で書いた件。回の URL を書く決まり）。 */
function sameFlaky(i: Incident, mark: FlakyMark): boolean {
  const m = i.flaky;
  if (m !== undefined && m.where === mark.where && m.repo === mark.repo && m.workflow === mark.workflow && m.sha === mark.sha && m.jobs.some(j => mark.jobs.includes(j))) return true;
  // 回の id は、後ろが数字で続かない所で当てる（id 1 を /actions/runs/11 に当てない）。
  return (mark.runIds ?? []).some(id => new RegExp(`/actions/runs/${id}(?!\\d)`).test(i.text));
}

/** 字の中に、語として（前後が英数字・_・- で続かずに）在るか。test・cli のような短い名を、ほかの語の中で当てないため。 */
const hasWord = (text: string, word: string): boolean => new RegExp(`(?<![\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text);

/**
 * この件より前の、同じ repo・同じ job の件。命令の件は印で、tag「たまに落ちる試験」の手の件は、文に owner/repo か repo の名と、job の名を語として含む物。
 * 前だけを数える（送り直す時に、後から書いた件を入れない）。
 */
function earlierSame(all: Incident[], incident: Incident, mark: FlakyMark): Incident[] {
  const name = mark.repo.split('/').pop() ?? mark.repo;
  return all.filter(i => i.n < incident.n && (
    (i.flaky !== undefined && i.flaky.repo === mark.repo && i.flaky.jobs.some(j => mark.jobs.includes(j)))
    || (i.flaky === undefined && i.tags.includes(FLAKY_TAG) && (i.text.includes(mark.repo) || hasWord(i.text, name)) && mark.jobs.some(j => hasWord(i.text, j)))
  ));
}

/** 件数の行（`この job で 3 件目（前: #12 振った AI-64・#20 未決）`）。 */
function countLine(before: Incident[]): string {
  if (before.length === 0) return 'この job で初めて';
  return `この job で ${before.length + 1} 件目（前: ${before.map(i => `#${i.n} ${i.status === 'assigned' && i.to !== undefined ? `振った ${i.to}` : i.status === 'open' ? '未決' : i.status}`).join('・')}）`;
}

/** 送れた件の unsent の印を消して書く（ほかの欄は書いたままの値で残す。t-pdu8）。 */
function markSent(ctx: Context, incident: Incident): void {
  updateIncident(ctx, incident.n, (written) => {
    const sent: Incident = { ...written };
    delete sent.unsent;
    return sent;
  });
}

/**
 * まだ送れていない（unsent）命令の件を、全て送り直す（自分の project の物）。
 * 送れなかった件を、同じ揺れをもう 1 度見つけた時だけに送り直すと、ふつうの流れ（PR の head で見つけ、次は merge の commit を見る）では送られないまま残るため。
 */
async function resendUnsent(ctx: Context): Promise<string[]> {
  const all = readIncidents(ctx);
  const lines: string[] = [];
  for (const i of ownIncidents(ctx).filter(i => i.source === 'watch' && i.unsent === true && i.flaky !== undefined)) {
    if (!await sendFoundIncident(ctx, i, [countLine(earlierSame(all, i, i.flaky as FlakyMark))])) break;
    markSent(ctx, i);
    lines.push(`たまに落ちる試験: 台帳の #${i.n} を、TPM メンバーに送り直した`);
  }
  return lines;
}

/**
 * 見つけた揺れを台帳に書き、TPM メンバーに送る。出す行を返す（メンバーの画面へ）。
 * - 先に、まだ送れていない命令の件を送り直す。
 * - 同じ揺れの件が在れば書かない。
 * - 送れなければ、件に unsent の印を付ける（メンバーには送り直させない。次に揺れを探す命令が送る）。
 */
export async function recordFound(ctx: Context, founds: Found[]): Promise<string[]> {
  const blocked = ledgerBlocked(ctx);
  if (blocked !== undefined) return [`たまに落ちる試験を台帳に書けなかった: ${blocked}`];
  const key = keyOf(ctx.env) ?? '';
  const lines = await resendUnsent(ctx);
  for (const { mark, text } of founds) {
    if (readIncidents(ctx).some(i => sameFlaky(i, mark))) continue;
    const incident = addIncident(ctx, { key, source: 'watch', type: 'reliability', tags: [FLAKY_TAG], text, flaky: mark });
    const count = countLine(earlierSame(readIncidents(ctx), incident, mark));
    const sent = await sendFoundIncident(ctx, incident, [count]);
    if (!sent) writeIncident(ctx, { ...incident, unsent: true });
    lines.push(`たまに落ちる試験: 台帳に書いた（#${incident.n}・${count}）。手で書かなくてよい。${sent ? 'TPM メンバーに送った' : 'TPM メンバーにはまだ送れていない（次に揺れを探す時に送り直す）'}`);
  }
  return lines;
}

/**
 * roster push が push した後: 同じ repo・同じ commit の前の落ちた push の記録と比べ、落ちた確かめが今は通っていれば、たまに落ちる試験として書く。
 * 環境の違いで落ちた物は数えない（commit が同じでも、作業の木や依存は違いうる。t-q49q の review-1 の指摘 5）:
 * - 数えるのは、roster が止めた時間切れか、log に試験の落ちの行がある確かめだけ。終了コード 127（命令・dir が無い）と、依存（node_modules）が無かった回は数えない。
 * - git に入っていない試験の file の並びが、前と今で違えば数えない（作りかけの試験の file を足した・消した）。
 * - 同じ commit で 2 度続けて落ちた確かめは数えない（2 度続けて落ちたら本物）。
 * 確かめごとに、その確かめが落ちた、いちばん新しい記録と比べる（間の push-failed・refused の記録と、ほかの確かめだけが落ちた記録は飛ばす）。
 * 前の落ちが無くても、送れていない命令の件は送り直す。
 */
export function findPushFlaky(ctx: Context, now: PushRecord): Promise<string[]> {
  if (!findsFlaky(ctx)) return Promise.resolve([]);
  return safely(() => {
    const founds = pushFinds(ctx, now);
    return founds.length === 0 ? resendUnsent(ctx) : recordFound(ctx, founds);
  });
}

function pushFinds(ctx: Context, now: PushRecord): Found[] {
  if (now.result !== 'pushed' || now.sha === undefined || now.untrackedTests === undefined) return [];
  const sha = now.sha;
  const failedBefore = ctx.state.lines<PushRecord>(PUSH_LOG).filter(r => r.repo === now.repo && r.sha === sha && r.at < now.at && r.result === 'failed');
  const sameTests = (r: PushRecord): boolean => (r.untrackedTests ?? []).join('\n') === (now.untrackedTests ?? []).join('\n');
  const founds: Found[] = [];
  for (const passed of now.checks.filter(c => c.code === 0)) {
    // この確かめが載っている、前の落ちた記録（新しい順）。
    const runs = failedBefore.flatMap(r => r.checks.filter(c => c.name === passed.name).map(c => ({ r, c }))).reverse();
    const lastFail = runs.findIndex(({ c }) => c.code !== 0);
    const hit = runs[lastFail];
    if (hit === undefined) continue;
    const { r, c } = hit;
    if (c.code === 127 || c.missingDeps === true || !sameTests(r)) continue;
    if (c.timedOut !== true && (c.failedTests ?? []).length === 0) continue;
    if (runs[lastFail + 1] !== undefined && runs[lastFail + 1]?.c.code !== 0) continue;
    const jobs = c.failedTests ?? [c.name];
    founds.push({
      mark: { where: 'push', repo: now.repo, workflow: c.name, jobs, sha },
      text: `${now.repo} の roster push の確かめ ${c.name}（${c.timedOut === true ? '時間切れ' : jobs.join('・')}）が、同じ commit（${short(sha)}）で落ちた後に打ち直して通った（命令が見つけた）。落ちた回の log ${c.log ?? '（無し）'}`,
    });
  }
  return founds;
}

/**
 * 探す手を動かし、どの誤りも「探せなかった」の 1 行にする（見張りの終了コードと、report merged の送った行を変えないため）。
 */
export async function safely(find: () => Promise<string[]>): Promise<string[]> {
  try {
    return await find();
  }
  catch (e) {
    return [`たまに落ちる試験を探せなかった: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/**
 * roster report merged・doc-fix の後: merge の commit の揺れを探す（docs を gh workflow run で流し直した回は、watch main を通らず、ここで拾う）。
 * main の workflow を確かめなかった時（--unchecked）・PR の URL でない時は探さない。
 */
export function findFlakyMerged(ctx: Context, url: string, unchecked: string | undefined): Promise<string[]> {
  const pr = parsePr(url);
  if (unchecked !== undefined || pr === undefined) return Promise.resolve([]);
  return findFlaky(ctx, pr, 'main');
}

/**
 * PR の head（where: pr）か merge の commit（where: main）の揺れを探し、見つけたら書いて送る。出す行を返す（何も無ければ空）。
 * 読むだけのメンバー・メンバーでない Claude Code の session では探さない。探す手が落ちたら（GitHub を読めない・台帳に書けない など）1 行だけ出す（見張りの結果は変えない）。
 */
export function findFlaky(ctx: Context, pr: PrRef, where: FlakyWhere): Promise<string[]> {
  if (!findsFlaky(ctx)) return Promise.resolve([]);
  return safely(async () => {
    const sha = prSha(ctx.exec, pr, where === 'pr' ? 'head' : 'merge');
    if (sha === undefined) return ['たまに落ちる試験を探せなかった: PR の commit を読めない'];
    const look = lookFlaky(ctx.exec, pr.repo, sha, where);
    if (look.state === 'none') return resendUnsent(ctx);
    if (look.state === 'unreadable') return [`たまに落ちる試験を探せなかった: ${look.message}`];
    return recordFound(ctx, recordable(look.finds));
  });
}

/** FlakyFind を、台帳に書く形にする。 */
function recordable(finds: FlakyFind[]): Found[] {
  return finds.map(find => ({
    mark: { where: 'ci', repo: find.repo, workflow: find.workflow, jobs: find.jobs, sha: find.sha, runIds: find.runIds },
    text: `${find.repo} の ${find.workflow} / ${find.jobs.join('・')} が、同じ commit（${short(find.sha)}）で落ちた後に流し直して通った（命令が見つけた）。落ちた回 ${find.failedUrl}`,
  }));
}
