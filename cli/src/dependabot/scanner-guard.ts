// subagent（agent type dependabot-scanner。Dependabot の PR を読んで表を返す Haiku。skill dependabot-scan が使う）の shell の命令を、読むだけの物に絞る（AI-76）。
// dependabot-scanner は何も変えない（PR に書き込まない・誰も起こさない・知らせない）。Write・Edit は agent の定義の tools で渡さず、
// Bash は、ここで読む命令 1 つだけを通す: gh search prs・gh pr checks（どちらも --json）と、roster の本体の release-age.ts を node で動かす形。
// node は、すぐ後の語が release-age.ts の file そのもの（絶対の path。引用符の中の空白も読む。symlink と .. を解いて比べる）の時だけ通し、-e・--import などの旗を前に挟む形は止める。
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Verdict } from '../guard.ts';

/** agent type の名（skill-sets/dependabot/.claude/agents/dependabot-scanner.md の name）。 */
export const DEPENDABOT_SCANNER = 'dependabot-scanner';

/** 1 つの命令の中で、命令を続ける・書き出す・中で別の命令を動かす字（引用の外でも中でも止める。ship-reader と同じ）。 */
const SHELL_META = /[;&|<>`$\\\n\r]|\(\s*\)/;

/** gh の通す命令の形（頭の語）。どちらも JSON で読む（--json）物に限る。 */
const GH: readonly { head: RegExp, label: string }[] = [
  { head: /^gh\s+search\s+prs\s/, label: 'gh search prs … --json' },
  { head: /^gh\s+pr\s+checks\s/, label: 'gh pr checks … --json' },
];
const NEEDS_JSON = /\s--json(?:[\s=]|$)/;
/** 待つ形と browser を開く旗（subagent を長く塞ぐ・画面を開く）。 */
const WAITING_OR_WEB = /\s--(?:watch|interval|web)(?:[\s=]|$)|\s-w(?:\s|$)/;

/** 通す release-age.ts（この file の 1 つ上の folder。roster の本体の cli/src/release-age.ts）。 */
const RELEASE_AGE = fileURLToPath(new URL('../release-age.ts', import.meta.url));

/** node のすぐ後の path を読む。引用符で始まれば閉じる同じ引用符まで（中の空白も path の字。skill の本文は path を "" で囲む）、そうでなければ次の空白まで。 */
const NODE_PATH = /^node\s+(?:"([^"]*)"|'([^']*)'|(\S+))(?:\s|$)/;

/** path が release-age.ts の file そのものか（絶対の path に限る。symlink と .. を解いて比べる。無い path は違う）。 */
function isReleaseAge(path: string, releaseAge: string): boolean {
  // 相対の path は、guard の cwd と命令の cwd がずれると別の file を指しうるので通さない（skill の本文は ${CLAUDE_SKILL_DIR} で絶対の path になる）。
  if (!path.startsWith('/')) return false;
  try {
    return realpathSync(path) === realpathSync(releaseAge);
  }
  catch {
    return false;
  }
}

/** dependabot-scanner の subagent の shell の命令を見る。読む命令 1 つだけを通す。releaseAge は試験が差し替える。 */
export function judgeDependabotScanner(command: string, releaseAge: string = RELEASE_AGE): Verdict {
  const line = command.trim();
  const labels = [...GH.map(g => g.label), 'node <roster の本体>/cli/src/release-age.ts …'];
  const stop = (why: string): Verdict => ({ allow: false, reason: `dependabot-scanner の subagent では ${why}。打てるのは ${labels.join('・')} の命令 1 つだけ（読むだけ。起こす・知らせるのは TPM メンバー）` });
  if (SHELL_META.test(line)) return stop('命令をつなぐ・書き出す字（; & | < > ` $ \\ 改行）を使えない（repo は --repo を並べて字で書く）');
  const words = line.split(/\s+/);
  if (words[0] === 'node') {
    const m = NODE_PATH.exec(line);
    const path = m === null ? undefined : (m[1] ?? m[2] ?? m[3]);
    if (path === undefined || !isReleaseAge(path, releaseAge)) return stop('node は、すぐ後に roster の本体の cli/src/release-age.ts の絶対の path を書く形だけ打てる（旗を前に挟まない）');
    return { allow: true };
  }
  const rule = GH.find(g => g.head.test(line));
  if (rule === undefined) return stop(`「${words.slice(0, 3).join(' ')}」は打てない`);
  if (WAITING_OR_WEB.test(line)) return stop('待つ形（--watch・--interval）と --web は使えない');
  if (!NEEDS_JSON.test(line)) return stop(`${rule.label.split(' …')[0]} は --json を付けて読む`);
  return { allow: true };
}
