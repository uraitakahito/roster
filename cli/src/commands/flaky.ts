// たまに落ちる試験を、命令が見つけて台帳に書き、TPM 担当に知らせる（t-q49q。protocol.md の「たまに落ちる試験」）。
// 探すのは、見張り（roster watch pr・main）と roster report merged が「通った」と判じた時だけ。探す手が落ちても、見張りの結果は変えない。
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { lookFlaky, prSha, type FlakyFind, type FlakyWhere } from '../flaky.ts';
import { addIncident, FLAKY_TAG, ledgerBlocked, readIncidents, writeIncident, type FlakyMark, type Incident } from '../incidents.ts';
import { parsePr, type PrRef } from '../watch.ts';
import { sendFoundIncident } from './messages.ts';

/** 揺れを探さない役割: 読むだけの担当（レビューの席・Auditor。見張りは読むために打つ。席の名で件を立てない）。 */
const NOT_FINDERS = new Set(['staff-engineer', 'auditor']);

/** この session で揺れを探すか: 担当の session（$ROSTER_KEY がある）で、読むだけの担当でない時だけ。 */
export function findsFlaky(ctx: Context): boolean {
  const key = envOf(ctx.env, 'KEY');
  const role = envOf(ctx.env, 'ROLE');
  return key !== undefined && key !== '' && !NOT_FINDERS.has(role ?? '');
}

const short = (sha: string): string => sha.slice(0, 7);

/** 同じ揺れの件: 同じ印（repo・workflow・sha で、job が重なる）か、落ちた回の id を文に含む件（担当が手で書いた件。回の URL を書く決まり）。 */
function sameFlaky(i: Incident, find: FlakyFind): boolean {
  const mark = i.flaky;
  if (mark?.where === 'ci' && mark.repo === find.repo && mark.workflow === find.workflow && mark.sha === find.sha && mark.jobs.some(j => find.jobs.includes(j))) return true;
  // 回の id は、後ろが数字で続かない所で当てる（id 1 を /actions/runs/11 に当てない）。
  return find.runIds.some(id => new RegExp(`/actions/runs/${id}(?!\\d)`).test(i.text));
}

/** この揺れより前の、同じ repo・同じ job の件（命令の印か、tag「たまに落ちる試験」の手の件で、文に repo の名と job の名を含む物）。 */
function earlierSame(all: Incident[], incident: Incident, find: FlakyFind): Incident[] {
  const name = find.repo.split('/').pop() ?? find.repo;
  return all.filter(i => i.n !== incident.n && (
    (i.flaky !== undefined && i.flaky.repo === find.repo && i.flaky.jobs.some(j => find.jobs.includes(j)))
    || (i.flaky === undefined && i.tags.includes(FLAKY_TAG) && i.text.includes(name) && find.jobs.some(j => i.text.includes(j)))
  ));
}

/** 件数の行（`この job で 3 件目（前: #12 振った AI-64・#20 未決）`）。 */
function countLine(before: Incident[]): string {
  if (before.length === 0) return 'この job で初めて';
  return `この job で ${before.length + 1} 件目（前: ${before.map(i => `#${i.n} ${i.status === 'assigned' && i.to !== undefined ? `振った ${i.to}` : i.status === 'open' ? '未決' : i.status}`).join('・')}）`;
}

/**
 * 見つけた揺れを台帳に書き、TPM 担当に送る。出す行を返す（担当の画面へ）。
 * - 同じ揺れの件が在れば書かない。その件がまだ送れていなければ（unsent）、送りだけをやり直す。
 * - 送れなければ、件に unsent の印を付ける（担当には送り直させない。次に同じ揺れを見た見張りが送る）。
 */
export async function recordFlaky(ctx: Context, finds: FlakyFind[]): Promise<string[]> {
  const blocked = ledgerBlocked(ctx);
  if (blocked !== undefined) return [`たまに落ちる試験を台帳に書けなかった: ${blocked}`];
  const key = envOf(ctx.env, 'KEY') ?? '';
  const lines: string[] = [];
  for (const find of finds) {
    const all = readIncidents(ctx);
    const seen = all.find(i => sameFlaky(i, find));
    if (seen !== undefined) {
      if (seen.unsent === true && seen.flaky !== undefined && await sendFoundIncident(ctx, seen, [countLine(earlierSame(all, seen, find))])) {
        const sent: Incident = { ...seen };
        delete sent.unsent;
        writeIncident(ctx, sent);
        lines.push(`たまに落ちる試験: 台帳の #${seen.n} を、TPM 担当に送り直した`);
      }
      continue;
    }
    const flaky: FlakyMark = { where: 'ci', repo: find.repo, workflow: find.workflow, jobs: find.jobs, sha: find.sha, runIds: find.runIds };
    const text = `${find.repo} の ${find.workflow} / ${find.jobs.join('・')} が、同じ commit（${short(find.sha)}）で落ちた後に流し直して通った（命令が見つけた）。落ちた回 ${find.failedUrl}`;
    const incident = addIncident(ctx, { key, source: 'watch', type: 'reliability', tags: [FLAKY_TAG], text, flaky });
    const count = countLine(earlierSame(readIncidents(ctx), incident, find));
    const sent = await sendFoundIncident(ctx, incident, [count]);
    if (!sent) writeIncident(ctx, { ...incident, unsent: true });
    lines.push(`たまに落ちる試験: 台帳に書いた（#${incident.n}・${count}）。手で書かなくてよい。${sent ? 'TPM 担当に送った' : 'TPM 担当にはまだ送れていない（次の見張りが送り直す）'}`);
  }
  return lines;
}

/**
 * roster report merged・doc-fix の後: merge の commit の揺れを探す（docs を gh workflow run で流し直した回は、watch main を通らず、ここで拾う）。
 * main の workflow を確かめなかった時（--unchecked）・PR の URL でない時は探さない。
 */
export async function findFlakyMerged(ctx: Context, url: string, unchecked: string | undefined): Promise<string[]> {
  const pr = parsePr(url);
  if (unchecked !== undefined || pr === undefined) return [];
  return findFlaky(ctx, pr, 'main');
}

/**
 * PR の head（where: pr）か merge の commit（where: main）の揺れを探し、見つけたら書いて送る。出す行を返す（何も無ければ空）。
 * 読むだけの担当・担当でない session では探さない。GitHub を読めなければ 1 行だけ出す（見張りの結果は変えない）。
 */
export async function findFlaky(ctx: Context, pr: PrRef, where: FlakyWhere): Promise<string[]> {
  if (!findsFlaky(ctx)) return [];
  const sha = prSha(ctx.exec, pr, where === 'pr' ? 'head' : 'merge');
  if (sha === undefined) return ['たまに落ちる試験を探せなかった: PR の commit を読めない'];
  const look = lookFlaky(ctx.exec, pr.repo, sha, where);
  if (look.state === 'none') return [];
  if (look.state === 'unreadable') return [`たまに落ちる試験を探せなかった: ${look.message}`];
  return recordFlaky(ctx, look.finds);
}
