// subagent（agent type ship-reader。落ちた CI の log を読んでまとめる Haiku。skill ship-read が使う）の shell の命令を、読むだけの物に絞る（t-pb7b）。
// ship-reader は何も変えない（流し直さない・merge しない・送らない）。Write・Edit は agent の定義の tools で渡さず、
// Bash は、ここで読む命令 1 つだけを通す。待つ形（--watch・gh run watch）も、subagent を Bash の上限まで塞ぐので止める。
import type { Verdict } from '../guard.ts';

/** agent type の名（skill-sets/core/.claude/agents/ship-reader.md の name）。 */
export const SHIP_READER = 'ship-reader';

/** 1 つの命令の中で、命令を続ける・書き出す・中で別の命令を動かす字（引用の外でも中でも止める）。 */
const SHELL_META = /[;&|<>`$\\\n\r]|\(\s*\)/;

/** 通す命令の形（頭の語）。gh は読む物だけで、JSON で読む（--json）物に限る。 */
const ALLOWED: readonly { head: RegExp, needs?: RegExp, label: string }[] = [
  { head: /^roster\s+watch\s+log(?:\s|$)/, label: 'roster watch log' },
  { head: /^gh\s+pr\s+checks\s/, needs: /\s--json(?:[\s=]|$)/, label: 'gh pr checks … --json' },
  { head: /^gh\s+pr\s+view\s/, needs: /\s--json(?:[\s=]|$)/, label: 'gh pr view … --json' },
  { head: /^gh\s+run\s+list(?:\s|$)/, needs: /\s--json(?:[\s=]|$)/, label: 'gh run list … --json' },
  { head: /^gh\s+run\s+view\s/, needs: /\s--json(?:[\s=]|$)/, label: 'gh run view … --json' },
];

/** 待つ形の旗（subagent を長く塞ぐ）。 */
const WAITING = /\s--(?:watch|interval)(?:[\s=]|$)/;
/** log の全体を出す・browser を開く旗（長い log は roster watch log で切り出して読む）。 */
const WHOLE_LOG = /\s--(?:log|log-failed|web)(?:[\s=]|$)|\s-w(?:\s|$)/;

/** ship-reader の subagent の shell の命令を見る。読む命令 1 つだけを通す。 */
export function judgeShipReader(command: string): Verdict {
  const line = command.trim();
  const stop = (why: string): Verdict => ({ allow: false, reason: `ship-reader の subagent では ${why}。打てるのは ${ALLOWED.map(a => a.label).join('・')} の命令 1 つだけ（読むだけ。流し直し・merge・送ることはメンバーがする）` });
  if (SHELL_META.test(line)) return stop('命令をつなぐ・書き出す字（; & | < > ` $ \\ 改行）を使えない');
  if (WAITING.test(line)) return stop('待つ形（--watch・--interval）は使えない');
  if (WHOLE_LOG.test(line)) return stop('log の全体（--log・--log-failed）と --web は使えない（落ちた所は roster watch log で読む）');
  const rule = ALLOWED.find(a => a.head.test(line));
  if (rule === undefined) return stop(`「${line.split(/\s+/).slice(0, 3).join(' ')}」は打てない`);
  if (rule.needs !== undefined && !rule.needs.test(line)) return stop(`${rule.label.split(' …')[0]} は --json を付けて読む`);
  return { allow: true };
}
