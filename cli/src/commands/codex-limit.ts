// Codex CLI のメンバーが手を止めた時の hook（roster castlist codex-limit。AI-82）: 枠（5 時間か 1 週）が尽きていたら、台帳に書いて TPM メンバーに知らせる。
// 枠は、その会話の記録（rollout）の最後の枠の行から読む（読む中身は codex-usage.ts）。Stop の hook の標準出力は Codex CLI が読みうるので、何も出さない。
import { memberOf } from '../castlist.ts';
import { limitName, limitOfFile, limitOver, limitText, rolloutOf } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { addIncident, ledgerBlocked, writeIncident } from '../incidents.ts';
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
 * 枠（5 時間か 1 週）が尽きていたら（100% 以上で、戻る時刻が今より先）、台帳に 1 件書いて TPM メンバーに知らせる。書いたら true（試験が見る）。
 * 2 つとも尽きていれば、戻るのが遅い方（ふつうは 1 週の枠）を知らせる。
 * 同じ枠では 1 度だけ: 前に知らせた枠の戻る時刻がまだ先なら、書かない（枠は login ごとなので、印は会話ごとに分けない）。
 * ただし、今尽きている枠の戻る時刻が、前に知らせた時刻より遅ければ（揺れの幅を超えて）、書く（戻る時刻が延びた知らせ。5 時間の枠を知らせた後に 1 週の枠が尽きた時など）。
 * 台帳に書けない間（移している間）は、印も書かずに終わる。hook は誤りにしない（呼ぶ側が呑む）。
 */
export async function codexLimit(ctx: Context, stdin: string): Promise<boolean> {
  const path = rolloutOf(ctx.env, hookInput(stdin));
  const now = ctx.now();
  const limit = path === undefined ? undefined : limitOver(limitOfFile(path) ?? [], 'spent', now);
  if (limit === undefined) return false;
  const told = ctx.state.read<LimitMark>(LIMIT_MARK);
  if (told !== undefined && told.resetsAt * 1000 > now.getTime() && limit.resetsAt <= told.resetsAt + SAME_RESET_SECONDS) return false;
  if (ledgerBlocked(ctx) !== undefined) return false;
  ctx.state.write(LIMIT_MARK, { resetsAt: limit.resetsAt, at: now.toISOString() } satisfies LimitMark);
  const key = envOf(ctx.env, 'KEY') ?? '';
  const incident = addIncident(ctx, { key, source: 'watch', type: 'efficiency', text: `${key} の ${memberOf(ctx).role} の Codex CLI で、${limitName(limit)}が尽きた: ${limitText(limit)}` });
  if (!await sendFoundIncident(ctx, incident, [])) writeIncident(ctx, { ...incident, unsent: true });
  return true;
}
