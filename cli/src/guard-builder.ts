// guard の (1) の続き: 手元の builder（環境 builder。container の名は buildkit）を作り直す build を見つける（t-tcje）。
// container build は、打つたびに builder の今の設定（CPU・メモリ・ssh の転送・DNS・debug・色の環境変数）を、この build の物と比べ、
// 1 つでも違えば動いている builder を止めて消し、作り直す（container 1.8.0 の Sources/ContainerBuild/Builder+Start.swift の start()）。
// 作り直すと BuildKit の cache が消え、並んで走るほかのメンバーの build が落ちる。名の無い命令なので、環境の match の語では当てられない。
// 旗の無い build は container の設定（[build] memory・cpus）の値を使うので、旗を外せば今の builder と同じになる。
// 同じ値の旗（-m 4096M など）は作り直さないが、旗を外した build と働きが同じなので、値を見ずに止める
// （同じ値かを読むには、設定の file 2 つの重なりと大きさの字の読みを写す要があり、写しがずれると作り直す旗を通すため）。
// guard.ts とは別の file に置く（同じ時に guard を直す課題とぶつかりにくく。guard-chrome.ts と同じ）。
// 見るのは Bash の字だけ。script・npm の script・container-compose の中の build は見えない（compose は同じ process の中で build し、--cpus・--memory を必ず渡す）。
import { rawCommands, splitCommands } from './shell.ts';

/** 作り直しを起こす build の旗（値を取る物も取らない物も、旗の名で当てる）。 */
const REBUILD_FLAGS = new Set(['-c', '--cpus', '-m', '--memory', '--ssh', '--dns', '--dns-domain', '--dns-option', '--dns-search', '--debug']);

/** 作り直しを起こす環境変数（builder が起きた時の値と比べる）。 */
const REBUILD_ENV = /^(NO_COLOR|BUILDKIT_COLORS)=/;

/** container の、build の前に来てよい旗（値を取らない）。 */
const ROOT_FLAGS = new Set(['--debug']);

/** 語を道具の名として読んだ字（path を外す）。 */
const toolName = (word: string): string => word.split('/').at(-1) ?? '';

/** 旗の名（`--memory=4g` は `--memory`、`-m=4g` は `-m`）。 */
const flagName = (word: string): string => word.split('=')[0] ?? '';

/** 引数の字を命令として動かさない道具（`echo container build -m 4g`・`git commit -m …` の語を build と読まない）。 */
const TEXT_TOOLS = new Set(['echo', 'printf', 'cat', 'grep', 'rg', 'git', 'gh', 'roster']);

/**
 * 単純な命令 1 つが container build なら、build の前の語（代入・前置き）と、container より後ろの語。違えば undefined。
 * container の前は何が来てもよい（splitCommands は `timeout 60`・`sudo -u root` の前置きを外さない）が、頭が字の道具なら読まない。
 */
function buildWords(words: string[]): { before: string[], after: string[] } | undefined {
  const at = words.findIndex(word => toolName(word) === 'container');
  if (at === -1) return undefined;
  if (words.slice(0, at).some(word => TEXT_TOOLS.has(toolName(word)))) return undefined;
  const after = words.slice(at + 1);
  const verb = after.findIndex(word => !ROOT_FLAGS.has(word));
  if (after[verb] !== 'build') return undefined;
  return { before: words.slice(0, at), after };
}

/**
 * 命令の中の container build が、builder を作り直しうる旗か環境変数を持てば、その語（訳に出す）。無ければ undefined。
 * 旗は `container --debug build` の --debug も数える。環境変数は、同じ単純な命令の頭の代入（`NO_COLOR=1 container build`・`env NO_COLOR=1 container build`）だけを見る
 * （export した値・継いだ値は字に出ない）。`--` より後ろは build の旗でないので見ない。
 */
export function builderRebuild(command: string): string | undefined {
  for (const words of [...splitCommands(command), ...rawCommands(command)]) {
    const build = buildWords(words);
    if (build === undefined) continue;
    const end = build.after.includes('--') ? build.after.indexOf('--') : build.after.length;
    const flag = build.after.slice(0, end).find(word => REBUILD_FLAGS.has(flagName(word)));
    if (flag !== undefined) return flagName(flag);
    const env = build.before.find(word => REBUILD_ENV.test(word));
    if (env !== undefined) return flagName(env);
  }
  return undefined;
}

/** 止めた訳に添える字。 */
export function builderRebuildHint(word: string): string {
  const what = REBUILD_FLAGS.has(word) ? `旗 ${word}` : `環境変数 ${word}`;
  return `（container build の${what} は、動いている builder（buildkit）の物と違えば、builder を止めて消し、作り直します（cache が消え、並んで走るほかのメンバーの build が落ちる）。`
    + '外して打ってください。builder の CPU とメモリは container の設定（/opt/homebrew/etc/container/config.toml の [build] memory・cpus）で決まり、旗の無い build はその値を使います。'
    + '値を変える・ssh の転送や DNS が要る時は、その訳を添えて頼んでください）';
}
