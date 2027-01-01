// TPM メンバーの居場所への、人の入力の時刻（t-2wz9 の confirm-5 の項目 3。HUMAN の決め「入れる」）。
// 人の入力の hook（UserPromptSubmit。mail.ts の mailPrompt）が、TPM メンバーの居場所でだけ、最後の時刻を 1 つ控える（字は控えない）。
// roster answer が、答えた【ask-human】を伝えた時刻（無ければ送った時刻）より後の時刻なら、【answer】の行の ceoInputAt に書く（HUMAN が答えた時刻の見立て）。
// この hook は、待つ者がメッセージで起こした回（asyncRewake）・待ち直しの回・裏の命令の終わりの知らせの回にも動くので、その回は控えない（人の入力ではない）。
// 控えに落ちても、入力と配りを止めない（呼ぶ所が誤りを呑む）。
import type { Context } from '../context.ts';
import { selfParty } from '../party.ts';
import { isMemberSession } from '../self.ts';

/** 控えの file（状態の folder の中。TPM 側の行ごとに 1 つ。t-wr54）。key は TPM 側の行の Key。 */
export const inputTimeFile = (key: string): string => `ceo-input/${key.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`;

/** この session の控えの file（TPM 側の行の Key。roster が起こしていない session は TPM_PARTY）。 */
export const ownInputTimeFile = (env: NodeJS.ProcessEnv): string => inputTimeFile(selfParty(env).key);

/** 控えの中身: 最後の人の入力の時刻だけ。 */
export interface InputTime {
  at: string
}

/**
 * 人の入力でない回の字の印。待つ者が起こした回（mail.ts の WAKE_SIGN）・待ち直しの回（REWAIT_SIGN）・裏の命令（Bash の run_in_background など）の終わりの知らせ。
 * mail.ts から渡す（ここから mail.ts を読むと、互いに読み合う）。
 */
export function isHumanPrompt(prompt: string | undefined, signs: readonly string[]): boolean {
  const text = prompt ?? '';
  return !signs.some(sign => text.includes(sign));
}

/** 人の入力の時刻を控える（TPM 側の行の居場所だけ。メンバーでは何もしない）。 */
export function recordInputTime(ctx: Pick<Context, 'env' | 'state' | 'now'>, prompt: string | undefined, signs: readonly string[]): void {
  if (isMemberSession(ctx.env)) return;
  if (!isHumanPrompt(prompt, signs)) return;
  ctx.state.write(ownInputTimeFile(ctx.env), { at: ctx.now().toISOString() } satisfies InputTime);
}

/** 控えた最後の人の入力の時刻（after より後・before 以前の時だけ。無い・合わなければ undefined）。 */
export function inputTimeBetween(ctx: Pick<Context, 'state' | 'env'>, after: string, before: string): string | undefined {
  const at = ctx.state.read<InputTime>(ownInputTimeFile(ctx.env))?.at;
  if (typeof at !== 'string') return undefined;
  const t = Date.parse(at);
  return Number.isFinite(t) && t > Date.parse(after) && t <= Date.parse(before) ? at : undefined;
}
