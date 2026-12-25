// guard の (1) の続き: 手元の builder（環境 builder。container の名は buildkit）を作り直す build を見つける（t-tcje）。
// container build は、打つたびに builder の今の設定（CPU・メモリ・ssh の転送・DNS・debug・色の環境変数）を、この build の物と比べ、
// 1 つでも違えば動いている builder を止めて消し、作り直す（container 1.8.0 の Sources/ContainerBuild/Builder+Start.swift の start()）。
// 作り直すと BuildKit の cache が消え、並んで走るほかのメンバーの build が落ちる。名の無い命令なので、環境の match の語では当てられない。
// 旗の無い build は container の設定（[build] memory・cpus）の値を使うので、旗を外せば今の builder と同じになる。
// 同じ値の旗（-m 4096M など）は作り直さないが、旗を外した build と働きが同じなので、値を見ずに止める
// （同じ値かを読むには、設定の file 2 つの重なりと大きさの字の読みを写す要があり、写しがずれると作り直す旗を通すため）。
// 命令の開き方（sh -c・eval・ssh・here-document の本文の置き換え）と前置きの読み方は guard.ts の環境の当て方と同じ物を使い、
// ここは単純な命令 1 つを読むだけにする（guard.ts とは別の file に置く: 同じ時に guard を直す課題とぶつかりにくく。guard-chrome.ts と同じ）。
// script・npm の script・container-compose の中の build は見えない（compose は同じ process の中で build し、--cpus・--memory を必ず渡す）。

/** 作り直しを起こす build の長い旗（値を取る物も取らない物も、旗の名で当てる。`--memory=8g` の形も）。 */
const REBUILD_LONG = new Set(['--cpus', '--memory', '--ssh', '--dns', '--dns-domain', '--dns-option', '--dns-search', '--debug']);

/** 作り直しを起こす短い旗（`-c`・`-m`。束ねた形 `-qm`・値を付けた形 `-m4g`・`-m=4g` も。build の短い旗で c・m を持つのはこの 2 つだけ）。 */
const REBUILD_SHORT = /^-([A-Za-z]*?)([cm])/;

/** 作り直しを起こす環境変数（builder が起きた時の値と比べる）。 */
const REBUILD_ENV = /^(NO_COLOR|BUILDKIT_COLORS)=/;

/** container の、build の前に来てよい旗（値を取らない）。 */
const ROOT_FLAGS = new Set(['--debug']);

/** 語を道具の名として読んだ字（path を外す）。 */
const toolName = (word: string | undefined): string => (word ?? '').split('/').at(-1) ?? '';

/** 語が作り直す旗なら、その旗の名（訳に出す）。 */
function rebuildFlag(word: string): string | undefined {
  if (word.startsWith('--')) {
    const name = word.split('=')[0] ?? '';
    return REBUILD_LONG.has(name) ? name : undefined;
  }
  const short = REBUILD_SHORT.exec(word);
  return short === null ? undefined : `-${short[2] ?? ''}`;
}

/**
 * 単純な命令 1 つ（印を除いた語。at は、頭の代入と前置きの命令を辿った後の命令の名の位置）が container build で、
 * builder を作り直しうる旗か環境変数を持てば、その語（訳に出す）。無ければ undefined。
 * 旗は `container --debug build` の --debug も数え、`--` より後ろは見ない。環境変数は、命令の名より前の代入（頭の代入・`env` の後ろの代入）だけを見る
 * （export した値・親から継いだ値・`NO_COLOR=1 sh -c '…'` のように外の命令に付けた値は字に出ない）。
 */
export function builderRebuild(words: string[], at: number): string | undefined {
  if (toolName(words[at]) !== 'container') return undefined;
  const after = words.slice(at + 1);
  const verb = after.findIndex(word => !ROOT_FLAGS.has(word));
  if (after[verb] !== 'build') return undefined;
  const end = after.includes('--') ? after.indexOf('--') : after.length;
  for (const word of after.slice(0, end)) {
    const flag = rebuildFlag(word);
    if (flag !== undefined) return flag;
  }
  return words.slice(0, at).find(word => REBUILD_ENV.test(word))?.split('=')[0];
}

/** 止めた訳に添える字。 */
export function builderRebuildHint(word: string): string {
  const what = word.startsWith('-') ? `旗 ${word}` : `環境変数 ${word}`;
  return `（container build の${what} は、動いている builder（buildkit）の物と違えば、builder を止めて消し、作り直します（cache が消え、並んで走るほかのメンバーの build が落ちる）。`
    + '外して打ってください。builder の CPU とメモリは container の設定（/opt/homebrew/etc/container/config.toml の [build] memory・cpus）で決まり、旗の無い build はその値を使います。'
    + '値を変える・ssh の転送や DNS が要る時は、その訳を添えて頼んでください）';
}
