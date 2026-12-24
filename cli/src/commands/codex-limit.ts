// Codex CLI のメンバーが手を止めた時の hook（roster castlist codex-limit。AI-82）: 枠（5 時間か 1 週）が尽きていたら、台帳に書いて TPM メンバーに知らせる。
// 枠は、その会話の記録（rollout）の最後の枠の行から読む（読む中身は codex-usage.ts）。Stop の hook の標準出力は Codex CLI が読みうるので、何も出さない。
import { memberOf } from '../castlist.ts';
import { limitName, limitOver, limitReadOfFile, limitText, rolloutOf, USAGE_LIMIT_EXCEEDED, type CodexLimit } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { addIncident, ledgerBlocked, writeIncident } from '../incidents.ts';
import { openReviews } from '../reviews.ts';
import { staffKey } from '../roster.ts';
import { hookInput } from './mail.ts';
import { sendFoundIncident } from './messages.ts';

/** 戻る時刻の揺れとみなす幅（秒）。同じ枠でも、行ごとに戻る時刻が少し揺れる。これを超えて遅い時だけ、戻る時刻が延びたとみなす。 */
const SAME_RESET_SECONDS = 600;

/** 枠が尽きたと知らせた印の file（状態の folder の下）。知らせた枠の、戻る時刻を持つ。 */
export const LIMIT_MARK = 'codex-limit.jsonc';

/** 知らせた印。resetsAt は、知らせた枠の戻る時刻（秒の epoch）。 */
interface LimitMark {
  resetsAt: number
  at: string
}

/**
 * 尽きた枠と、知らせの文の注。枠の行の割合が 100% 以上の枠（limitOver の 'spent'）を先に見る。
 * 無くても、最後の turn を Codex が枠で断っていれば（usage_limit_exceeded）、戻る時刻が今より先の枠のうち、割合のいちばん高い物を尽きた枠とみなす
 * （断られた時も、記録の割合は 100% に届かないことがある。2026-12-23 は 96% のまま。台帳 #1784）。割合が同じなら、戻るのが遅い方。
 * 枠の行が 1 つも読めなければ、断られても知らせない（同じ枠で 1 度の印は戻る時刻で決めるので、印が作れない）。
 */
function spentLimit(read: { limits: CodexLimit[] | undefined, refused: boolean } | undefined, now: Date): { limit: CodexLimit, note: string } | undefined {
  const limits = read?.limits ?? [];
  const spent = limitOver(limits, 'spent', now);
  if (spent !== undefined) return { limit: spent, note: '' };
  if (read?.refused !== true) return undefined;
  const refused = limits.filter(l => l.resetsAt * 1000 > now.getTime()).sort((a, b) => b.usedPercent - a.usedPercent || b.resetsAt - a.resetsAt)[0];
  return refused === undefined ? undefined : { limit: refused, note: `（Codex CLI が ${USAGE_LIMIT_EXCEEDED} で turn を断った。割合の記録は ${Math.floor(refused.usedPercent)}% のまま）` };
}

/**
 * レビューのメンバー（Staff Engineer メンバー）の知らせに足す字: 返っていない頼みの数と番号、在れば起こし直しの手（TPM メンバーが打つ。起こし直しは、枠が 80% 以上なら Claude Code で起きる）。
 * ほかの役割には足さない（空の字）。
 */
function staffNote(ctx: Context, member: { role: string, subject?: string }): string {
  if (member.role !== 'staff-engineer' || member.subject === undefined) return '';
  const open = openReviews(ctx, member.subject).filter(r => r.reviewer !== 'tech-lead');
  if (open.length === 0) return '。返っていないレビューの頼みは無い';
  return `。返っていないレビューの頼み: ${open.length} 件（${open.map(r => `#${r.n}`).join('・')}）。起こし直すなら: roster close ${staffKey(member.subject)} → roster assign ${member.subject} --role staff-engineer`;
}

/**
 * 枠（5 時間か 1 週）が尽きていたら（100% 以上で、戻る時刻が今より先。または、最後の turn を Codex が枠で断った。spentLimit）、台帳に 1 件書いて TPM メンバーに知らせる。書いたら true（試験が見る）。
 * 2 つとも尽きていれば、戻るのが遅い方（ふつうは 1 週の枠）を知らせる。レビューのメンバーなら、返っていない頼みと起こし直しの手も書く（staffNote）。
 * 同じ枠では 1 度だけ: 前に知らせた枠の戻る時刻がまだ先なら、書かない（枠は login ごとなので、印は会話ごとに分けない）。
 * ただし、今尽きている枠の戻る時刻が、前に知らせた時刻より遅ければ（揺れの幅を超えて）、書く（戻る時刻が延びた知らせ。5 時間の枠を知らせた後に 1 週の枠が尽きた時など）。
 * 台帳に書けない間（移している間）は、印も書かずに終わる。hook は誤りにしない（呼ぶ側が呑む）。
 */
export async function codexLimit(ctx: Context, stdin: string): Promise<boolean> {
  const path = rolloutOf(ctx.env, hookInput(stdin));
  const now = ctx.now();
  const spent = path === undefined ? undefined : spentLimit(limitReadOfFile(path), now);
  if (spent === undefined) return false;
  const { limit, note } = spent;
  const told = ctx.state.read<LimitMark>(LIMIT_MARK);
  if (told !== undefined && told.resetsAt * 1000 > now.getTime() && limit.resetsAt <= told.resetsAt + SAME_RESET_SECONDS) return false;
  if (ledgerBlocked(ctx) !== undefined) return false;
  ctx.state.write(LIMIT_MARK, { resetsAt: limit.resetsAt, at: now.toISOString() } satisfies LimitMark);
  const key = envOf(ctx.env, 'KEY') ?? '';
  const member = memberOf(ctx);
  const incident = addIncident(ctx, { key, source: 'watch', type: 'efficiency', text: `${key} の ${member.role} の Codex CLI で、${limitName(limit)}が尽きた: ${limitText(limit)}${note}${staffNote(ctx, member)}` });
  if (!await sendFoundIncident(ctx, incident, [])) writeIncident(ctx, { ...incident, unsent: true });
  return true;
}
