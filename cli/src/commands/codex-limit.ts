// Codex CLI のメンバーが手を止めた時の hook（roster castlist codex-limit。AI-82）: 枠（5 時間か 1 週）が尽きていたら、台帳に書いて TPM メンバーに知らせる。
// 枠は、その会話の記録（rollout）の最後の枠の行から読む（読む中身は codex-usage.ts）。Stop の hook の標準出力は Codex CLI が読みうるので、何も出さない。
import { existsSync } from 'node:fs';
import { memberOf } from '../castlist.ts';
import { findRollout, limitName, limitOfFile, limitOver, limitText } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { envOf } from '../env.ts';
import { addIncident, ledgerBlocked, writeIncident } from '../incidents.ts';
import { hookInput } from './mail.ts';
import { sendFoundIncident } from './messages.ts';

/** 前の版の印（minutes の欄が無い）の枠の長さ（分）。前の版は 5 時間の枠だけを見た。 */
const FIVE_HOURS = 300;

/** 枠が尽きたと知らせた印の file（状態の folder の下）。知らせた枠の、戻る時刻を持つ。 */
export const LIMIT_MARK = 'codex-limit.jsonc';

/** 知らせた印。resetsAt は、知らせた枠の戻る時刻（秒の epoch）。minutes は、その枠の長さ（分。前の版の印には無く、5 時間の枠）。 */
interface LimitMark {
  resetsAt: number
  minutes?: number
  at: string
}

/** hook の入力の会話の記録の path。無い・file が無い時は、Codex の置き場（`$CODEX_HOME`）の下を会話の id で探す。 */
function rolloutOf(ctx: Pick<Context, 'env'>, input: { transcript_path?: unknown, session_id?: unknown }): string | undefined {
  if (typeof input.transcript_path === 'string' && input.transcript_path !== '' && existsSync(input.transcript_path)) return input.transcript_path;
  const home = ctx.env.CODEX_HOME;
  if (typeof input.session_id !== 'string' || input.session_id === '' || home === undefined || home === '') return undefined;
  return findRollout(home, input.session_id);
}

/**
 * 枠（5 時間か 1 週）が尽きていたら（100% 以上で、戻る時刻が今より先）、台帳に 1 件書いて TPM メンバーに知らせる。書いたら true（試験が見る）。
 * 2 つとも尽きていれば、戻るのが遅い方（1 週の枠）を知らせる。
 * 同じ枠では 1 度だけ: 前に知らせた枠の戻る時刻がまだ先なら、書かない（枠は login ごとなので、印は会話ごとに分けない）。
 * ただし、前に知らせたのが短い枠（5 時間）で、今尽きているのが長い枠（1 週）なら、書く（戻る時刻が延びた知らせ）。
 * 台帳に書けない間（移している間）は、印も書かずに終わる。hook は誤りにしない（呼ぶ側が呑む）。
 */
export async function codexLimit(ctx: Context, stdin: string): Promise<boolean> {
  const path = rolloutOf(ctx, hookInput(stdin));
  const now = ctx.now();
  const limit = path === undefined ? undefined : limitOver(limitOfFile(path) ?? [], 'spent', now);
  if (limit === undefined) return false;
  const told = ctx.state.read<LimitMark>(LIMIT_MARK);
  if (told !== undefined && told.resetsAt * 1000 > now.getTime() && (told.minutes ?? FIVE_HOURS) >= limit.minutes) return false;
  if (ledgerBlocked(ctx) !== undefined) return false;
  ctx.state.write(LIMIT_MARK, { resetsAt: limit.resetsAt, minutes: limit.minutes, at: now.toISOString() } satisfies LimitMark);
  const key = envOf(ctx.env, 'KEY') ?? '';
  const incident = addIncident(ctx, { key, source: 'watch', type: 'efficiency', text: `${key} の ${memberOf(ctx).role} の Codex CLI で、${limitName(limit)}が尽きた: ${limitText(limit)}` });
  if (!await sendFoundIncident(ctx, incident, [])) writeIncident(ctx, { ...incident, unsent: true });
  return true;
}
