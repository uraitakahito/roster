// subagent（agent type figure-fixer。文書の図を下書きから描いて直す Haiku。skill figure-fix が使う）の shell の命令を絞る（t-p9s6）。
// figure-fixer は図の JSON を手で書き替えない（意味は書き手の下書きで決まり、JSON は roster figure draft が作り、位置は nudge が書く）。
// Write・Edit は agent の定義の tools で渡さない。Bash は、ここで roster figure の命令 1 つだけを通し、書き替え（redirect・python・sed など）を止める。
import type { Verdict } from '../guard.ts';

/** agent type の名（skill-sets/core/.claude/agents/figure-fixer.md の name）。 */
export const FIGURE_FIXER = 'figure-fixer';

/** figure-fixer の subagent で打ってよい roster figure の命令。 */
const ALLOWED = ['draft', 'validate', 'embed', 'check', 'nudge', 'shot'] as const;

/** 1 つの命令の中で、命令を続ける・書き出す・中で別の命令を動かす字（引用の外でも中でも止める。nudge の JSON の値は角括弧・引用符・カンマで足りる）。 */
const SHELL_META = /[;&|<>`$\\\n\r]|\(\s*\)/;

/** hook の入力の agent type（無ければ undefined）。 */
export function agentTypeOf(stdin: string): string | undefined {
  try {
    const input = JSON.parse(stdin) as { agent_type?: unknown };
    return typeof input.agent_type === 'string' ? input.agent_type : undefined;
  }
  catch {
    return undefined;
  }
}

/** figure-fixer の subagent の shell の命令を見る。roster figure の命令 1 つ（shot は --dir なし）だけを通す。 */
export function judgeFigureFixer(command: string): Verdict {
  const line = command.trim();
  const stop = (why: string): Verdict => ({ allow: false, reason: `figure-fixer の subagent では ${why}。打てるのは roster figure ${ALLOWED.join('・')} の命令 1 つだけ（JSON の位置は roster figure nudge で書く。図の JSON を手で書き替えない）` });
  if (SHELL_META.test(line)) return stop('命令をつなぐ・書き出す字（; & | < > ` $ \\ 改行）を使えない');
  const m = /^roster\s+figure\s+(\S+)(?:\s|$)/.exec(line);
  if (m === null) return stop(`「${line.split(/\s+/).slice(0, 3).join(' ')}」は打てない`);
  const sub = m[1] ?? '';
  if (!(ALLOWED as readonly string[]).includes(sub)) return stop(`roster figure ${sub} は打てない`);
  if (sub === 'shot' && /(?:^|\s)--dir(?:[\s=]|$)/.test(line)) return stop('roster figure shot の --dir は使えない（一時の folder に撮る）');
  return { allow: true };
}
