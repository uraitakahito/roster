// guard の (12): メンバー・TPM メンバーの shell（Bash・Monitor）から、AI の CLI（Claude Code・Codex CLI）を起こす命令を止める（t-24xf。AI-119 の段 8）。
// shell から起こした CLI には、roster の hook（claude の --settings・Codex のメンバーの場所の .codex/hooks.json）も、MCP の server を外す旗も無く、
// その中の gh・MCP の道具は、外へ出す字の守り（outbound.ts）の外で動く。roster の命令が中で起こす CLI（roster assign・roster ask review。node の spawn）は、
// 命令の字に出ないので当たらない。見るのは命令の字だけ（script に包んで起こす物・別の名に写した物は見えない。守りは「うっかり」まで）。
import { CLIS } from './protocol.ts';
import { rawCommands, shellQuote, splitCommands } from './shell.ts';

/** AI の CLI の package の名（npx・pnpm dlx などで、名で打つ形。`@版` 付きも）。 */
const CLI_PACKAGES = /^@(?:anthropic-ai\/claude-code|openai\/codex)(?:@.*)?$/;
/** package の bin を動かす道具。 */
const PACKAGE_RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'pnpm', 'npm', 'yarn', 'bun']);
/** PACKAGE_RUNNERS の、bin を動かす小命令の語（`pnpm exec`・`pnpm dlx`・`npm exec`・`yarn dlx`・`bun x`）。 */
const RUN_WORDS = new Set(['exec', 'dlx', 'x']);
/** 後ろの命令を動かす道具（splitCommands が外さない物）と、値を取る旗・旗の後ろの語の数。 */
const WRAPPERS: Readonly<Record<string, { values: ReadonlySet<string>, operands: number }>> = {
  timeout: { values: new Set(['-s', '--signal', '-k', '--kill-after']), operands: 1 },
  gtimeout: { values: new Set(['-s', '--signal', '-k', '--kill-after']), operands: 1 },
  caffeinate: { values: new Set(['-t', '-w']), operands: 0 },
  nice: { values: new Set(['-n']), operands: 0 },
  arch: { values: new Set(['-arch']), operands: 0 },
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

/** 包む道具を（当たらなくなるまで繰り返して）外した、命令の名の位置。 */
function toolIndex(words: readonly string[]): number {
  let i = 0;
  for (;;) {
    const wrapper = WRAPPERS[baseName(words[i] ?? '')];
    if (wrapper === undefined) return i;
    i += 1;
    while (i < words.length && (words[i] ?? '').startsWith('-')) i += wrapper.values.has(words[i] ?? '') ? 2 : 1;
    i += wrapper.operands;
  }
}

/** 下の命令が読むだけの物か。 */
function readOnly(cli: (typeof CLIS)[number], args: readonly string[]): boolean {
  return READ_ONLY[cli].some(r => args.length >= r.words.length && args.length <= r.words.length + r.rest && r.words.every((w, k) => args[k] === w));
}

/** package の bin を動かす道具の後ろの語が、AI の CLI を起こすか（`npx @anthropic-ai/claude-code`・`pnpm dlx @openai/codex`・`pnpm exec claude`）。 */
function runsCliPackage(name: string, args: readonly string[]): boolean {
  const direct = name === 'npx' || name === 'pnpx' || name === 'bunx';
  if (!direct && !RUN_WORDS.has(args.find(a => !a.startsWith('-')) ?? '')) return false;
  // 旗の値の package（`npx -p @openai/codex codex`）も当てる（閉じる側）。bin の名は、旗と小命令の語の後ろの初めの語。
  if (args.some(a => CLI_PACKAGES.test(a) || CLI_PACKAGES.test(a.replace(/^--package=/, '')))) return true;
  const bin = args.filter(a => !a.startsWith('-')).find(a => !RUN_WORDS.has(a));
  return bin !== undefined && isCli(baseName(bin));
}

/** 命令が AI の CLI を起こすなら、止める訳に出す語（頭の 3 語まで）。起こさなければ undefined。 */
export function launchesAgentCli(command: string): string[] | undefined {
  for (const raw of rawCommands(command)) {
    // 在り処を見るだけの命令（`command -v claude`）。splitCommands は command と -v を外して頭を claude にするので、書いたままの語で見る。
    const head = raw.filter(w => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(w));
    if (head[0] === 'command' && (head[1] === '-v' || head[1] === '-V')) continue;
    for (const words of splitCommands(raw.map(shellQuote).join(' '))) {
      const at = toolIndex(words);
      const name = baseName(words[at] ?? '');
      const args = words.slice(at + 1);
      if (isCli(name) && !readOnly(name, args)) return words.slice(at, at + 3);
      if (PACKAGE_RUNNERS.has(name) && runsCliPackage(name, args)) return words.slice(at, at + 3);
    }
  }
  return undefined;
}

/** 止める訳。 */
export const agentCliReason = (words: string[]): string =>
  `メンバーの shell から Claude Code・Codex CLI を起こさないでください（${words.join(' ')}）。起こした CLI は roster の guard の外で動き、外へ出す字の守り（ローカルの課題の字を会社の repo へ出さない）が効きません。手分けは subagent（Agent の道具）でします。新しいメンバーは TPM メンバーが roster assign で起こします。版や MCP の一覧を見るだけの命令（claude --version・claude mcp list・codex --version・codex login status など）は通します。`;
