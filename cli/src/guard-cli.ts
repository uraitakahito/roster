// guard の (12): メンバー・TPM メンバーの shell（Bash・Monitor）から、AI の CLI（Claude Code・Codex CLI）を起こす命令を止める（t-24xf。AI-119 の段 8）。
// shell から起こした CLI には、roster の hook（claude の --settings・Codex のメンバーの場所の .codex/hooks.json）も、MCP の server を外す旗も無く、
// その中の gh・MCP の道具は、外へ出す字の守り（outbound.ts）の外で動く。roster の命令が中で起こす CLI（roster assign・roster ask review。node の spawn）は、
// 命令の字に出ないので当たらない。見るのは命令の字だけ（script に包んで起こす物・別の名に写した物は見えない。守りは「うっかり」まで）。
import { CLIS } from './protocol.ts';
import { rawCommands, shellQuote, splitCommands } from './shell.ts';

/** AI の CLI の package の名（npx・pnpm dlx などで、名で打つ形。`@版` 付きも）。 */
const CLI_PACKAGES = /^@(?:anthropic-ai\/claude-code|openai\/codex)(?:@.*)?$/;
/** package の bin を名で動かす道具（初めの語が bin か package）。 */
const DIRECT_RUNNERS = new Set(['npx', 'pnpx', 'bunx']);
/** 小命令を持つ package の道具。`exec`・`dlx`・`x` の後ろが bin。pnpm・yarn・bun は、小命令でない初めの語も bin として動かす。 */
const MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun']);
/** MANAGERS の、bin を動かす小命令の語（`pnpm exec`・`pnpm dlx`・`npm exec`・`yarn dlx`・`bun x`）。 */
const RUN_WORDS = new Set(['exec', 'dlx', 'x']);
/** 初めの語を bin として動かす道具（`pnpm claude`・`yarn claude`）。npm は小命令でない語を誤りにする。 */
const BIN_FALLBACK = new Set(['pnpm', 'yarn', 'bun']);
/** package の道具の、値を取る旗（値を飛ばしてから、小命令と bin の語を読む。review-7 の指摘 2）。 */
const RUNNER_VALUES = new Set(['--filter', '-F', '-C', '--dir', '--cwd', '--prefix', '-w', '--workspace', '--loglevel', '--reporter', '--registry', '--userconfig', '--config', '-p', '--package', '-c', '--call', '--shell-mode']);
/** 値が package の名の旗（`npx -p @openai/codex codex`）。 */
const PACKAGE_FLAGS = new Set(['-p', '--package']);
/** 値が shell の命令の旗（`npx -c 'claude -p x'`・`pnpm dlx -c …`）。 */
const CALL_FLAGS = new Set(['-c', '--call', '--shell-mode']);
/**
 * 後ろの命令を動かす道具と、値を取る旗・旗の後ろの語の数。splitCommands が外す前置き（sudo・nice・env・xargs・nohup・exec・time・command）は、
 * 旗の値まで飛ばさないので（`nice -n 5 claude` の頭が 5 になる）、splitCommands の前の語でも、この表で外して読む（review-7 の指摘 3）。
 */
const WRAPPERS: Readonly<Record<string, { values: ReadonlySet<string>, operands: number }>> = {
  timeout: { values: new Set(['-s', '--signal', '-k', '--kill-after']), operands: 1 },
  gtimeout: { values: new Set(['-s', '--signal', '-k', '--kill-after']), operands: 1 },
  caffeinate: { values: new Set(['-t', '-w']), operands: 0 },
  nice: { values: new Set(['-n']), operands: 0 },
  arch: { values: new Set(['-arch']), operands: 0 },
  sudo: { values: new Set(['-u', '-g', '-h', '-p', '-C', '-U', '-r', '-t', '-D', '-R', '-T']), operands: 0 },
  doas: { values: new Set(['-u', '-C']), operands: 0 },
  env: { values: new Set(['-u', '--unset', '-C', '--chdir', '-P']), operands: 0 },
  xargs: { values: new Set(['-n', '-L', '-P', '-I', '-E', '-d', '-s', '-a', '-J', '-R', '-S']), operands: 0 },
  stdbuf: { values: new Set(['-i', '-o', '-e']), operands: 0 },
  nohup: { values: new Set(), operands: 0 },
  exec: { values: new Set(['-a']), operands: 0 },
  time: { values: new Set(['-o', '-f']), operands: 0 },
  builtin: { values: new Set(), operands: 0 },
};

/**
 * 通す下の命令（読むだけ。t-24xf の段 1 で claude --help・codex --help の下の命令から選んだ）。語の並びが、どれかと頭から同じで、
 * 余りの語が `rest` 以下の時だけ通す（`claude mcp get <名>`）。並びに無い下の命令と、引数の無い起こし（対話の CLI）は止める。
 */
const READ_ONLY: Readonly<Record<(typeof CLIS)[number], ReadonlyArray<{ words: readonly string[], rest: number }>>> = {
  claude: [
    { words: ['--version'], rest: 0 },
    { words: ['-v'], rest: 0 },
    { words: ['--help'], rest: 0 },
    { words: ['-h'], rest: 0 },
    { words: ['mcp', 'list'], rest: 0 },
    { words: ['mcp', 'get'], rest: 1 },
  ],
  codex: [
    { words: ['--version'], rest: 0 },
    { words: ['-V'], rest: 0 },
    { words: ['--help'], rest: 0 },
    { words: ['-h'], rest: 0 },
    { words: ['help'], rest: 0 },
    { words: ['mcp', 'list'], rest: 0 },
    { words: ['mcp', 'get'], rest: 1 },
    { words: ['login', 'status'], rest: 0 },
  ],
};

const isCli = (name: string): name is (typeof CLIS)[number] => (CLIS as readonly string[]).includes(name);
const baseName = (word: string): string => word.replace(/\/+$/, '').split('/').at(-1) ?? '';

/** 代入（`FOO=1`）と包む道具を（当たらなくなるまで繰り返して）外した、命令の名の位置。 */
function toolIndex(words: readonly string[]): number {
  let i = 0;
  for (;;) {
    while (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i] ?? '')) i += 1;
    const wrapper = WRAPPERS[baseName(words[i] ?? '')];
    if (wrapper === undefined) return i;
    i += 1;
    while (i < words.length && (words[i] ?? '').startsWith('-')) {
      const flag = words[i] ?? '';
      i += flag === '--' ? 1 : wrapper.values.has(flag) ? 2 : 1;
      if (flag === '--') break;
    }
    i += wrapper.operands;
  }
}

/** 下の命令が読むだけの物か。 */
function readOnly(cli: (typeof CLIS)[number], args: readonly string[]): boolean {
  return READ_ONLY[cli].some(r => args.length >= r.words.length && args.length <= r.words.length + r.rest && r.words.every((w, k) => args[k] === w));
}

/** 語が AI の CLI の bin か package の名か。 */
const cliWord = (word: string): boolean => isCli(baseName(word)) || CLI_PACKAGES.test(word);

/**
 * package の道具の後ろの語が、AI の CLI を起こすか（`npx @anthropic-ai/claude-code`・`pnpm --filter cli exec claude`・`pnpm -C d dlx @openai/codex`・
 * `yarn claude`・`yarn workspace w exec claude`）。値を取る旗は値を飛ばし、package の名の旗の値と、shell の命令の旗の値も当てる（閉じる側）。
 */
function runsCliPackage(name: string, args: readonly string[]): boolean {
  const positional: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--') continue;
    if (arg.startsWith('-')) {
      const [flag = '', inline] = arg.split(/=(.*)/s, 2);
      const value = inline ?? (RUNNER_VALUES.has(flag) ? args[i + 1] : undefined);
      if (inline === undefined && RUNNER_VALUES.has(flag)) i += 1;
      if (value !== undefined && PACKAGE_FLAGS.has(flag) && CLI_PACKAGES.test(value)) return true;
      if (value !== undefined && CALL_FLAGS.has(flag) && launchesAgentCli(value) !== undefined) return true;
      continue;
    }
    positional.push(arg);
  }
  if (DIRECT_RUNNERS.has(name)) return positional[0] !== undefined && cliWord(positional[0]);
  const [sub, ...rest] = positional;
  if (sub === undefined) return false;
  if (RUN_WORDS.has(sub)) return rest[0] !== undefined && cliWord(rest[0]);
  // yarn workspace <名> <命令…>: 名の後ろを yarn の命令として読む。
  if (name === 'yarn' && sub === 'workspace') return runsCliPackage(name, rest.slice(1));
  return BIN_FALLBACK.has(name) && cliWord(sub);
}

/** 命令が AI の CLI を起こすなら、止める訳に出す語（頭の 3 語まで）。起こさなければ undefined。 */
export function launchesAgentCli(command: string): string[] | undefined {
  for (const raw of rawCommands(command)) {
    // 在り処を見るだけの命令（`command -v claude`）。splitCommands は command と -v を外して頭を claude にするので、書いたままの語で見る。
    const head = raw.filter(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    if (head[0] === 'command' && (head[1] === '-v' || head[1] === '-V')) continue;
    // splitCommands の後の語（sh -c・eval の中も）と、前の語（前置きの旗の値まで WRAPPERS で飛ばす）の両方で見る。
    for (const words of [raw, ...splitCommands(raw.map(shellQuote).join(' '))]) {
      const at = toolIndex(words);
      const name = baseName(words[at] ?? '');
      const args = words.slice(at + 1);
      if (isCli(name) && !readOnly(name, args)) return words.slice(at, at + 3);
      if ((DIRECT_RUNNERS.has(name) || MANAGERS.has(name)) && runsCliPackage(name, args)) return words.slice(at, at + 3);
    }
  }
  return undefined;
}

/** 止める訳。 */
export const agentCliReason = (words: string[]): string =>
  `メンバーの shell から Claude Code・Codex CLI を起こさないでください（${words.join(' ')}）。起こした CLI は roster の guard の外で動き、外へ出す字の守り（ローカルの課題の字を会社の repo へ出さない）が効きません。手分けは subagent（Agent の道具）でします。新しいメンバーは TPM メンバーが roster assign で起こします。版や MCP の一覧を見るだけの命令（claude --version・claude mcp list・codex --version・codex login status など）は通します。`;
