// AI の CLI（claude・codex）を shell から起こす命令を止める（guard.ts の (12)・guard-cli.ts。AI-119 の段 8・t-24xf）。
import { describe, expect, test } from 'vitest';
import { commandOf, judge } from '../src/guard.ts';
import type { RoleName } from '../src/protocol.ts';
import { launchesAgentCli } from '../src/guard-cli.ts';

const ask = (command: string, role?: RoleName) => judge({ command, role, project: 'ai', config: { infra: {}, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date('2026-12-27T00:00:00Z') });

describe('claude・codex を起こす命令を止める（役割に依らず）', () => {
  test.each([
    'claude',
    'claude -p "x"',
    'claude --model claude-opus-5-5 -p x',
    'codex exec "x"',
    'codex',
    'timeout 30 claude -p x',
    'caffeinate -i codex exec x',
    'sh -c \'claude -p x\'',
    'env FOO=1 claude -p x',
    'cd /tmp && claude -p x',
    'echo x | claude -p',
    '~/.local/bin/claude -p x',
    '/opt/homebrew/bin/codex exec x',
    'npx @anthropic-ai/claude-code -p x',
    'npx -y @anthropic-ai/claude-code@latest -p x',
    'pnpm dlx @openai/codex exec x',
    'npx --package=@openai/codex codex exec x',
    'pnpm exec claude -p x',
    'npm exec -- codex exec x',
    'bunx @anthropic-ai/claude-code',
    'claude mcp add x',
    // 値を取る旗の付いた package の道具と、bin を名で動かす形（review-7 の指摘 2）。
    'pnpm --filter cli exec claude -p x',
    'pnpm -C dir dlx @openai/codex exec x',
    'npx -p some-pkg claude -p x',
    'yarn claude -p x',
    'pnpm claude -p x',
    'yarn workspace w exec codex exec x',
    'npx -c \'claude -p x\'',
    'npm exec --package=@openai/codex -- codex exec x',
    // 旗の付いた包む道具（review-7 の指摘 3）。
    'nice -n 5 claude -p x',
    'sudo -u x claude -p x',
    'xargs -n1 claude -p',
    'env -i PATH=/x claude -p x',
    'nohup claude -p x',
    'exec claude -p x',
    'time claude -p x',
    'stdbuf -o L codex exec x',
    // 前置きの表を shell.ts に寄せた（local-68 の (1)）: 表に無かった前置きと、字を動かす命令・略した長い旗。
    'setsid claude -p x',
    'taskset 0x1 claude -p x',
    'sudo --us x claude -p x',
    'watch -n 5 \'claude -p x\'',
    'su -c \'claude -p x\'',
    'script -q /dev/null codex exec x',
  ])('%s', (command) => {
    for (const role of [undefined, 'software-engineer', 'staff-engineer', 'devops-engineer'] as const) {
      const v = ask(command, role);
      expect(v.allow).toBe(false);
      expect(!v.allow && v.reason).toMatch(/Claude Code・Codex CLI を起こさないでください/);
    }
  });

  test('ROSTER_RAW=1 でも外れない', () => {
    expect(ask('ROSTER_RAW=1 claude -p x', 'software-engineer').allow).toBe(false);
  });

  test('Monitor の command の入力も同じに止める', () => {
    const command = commandOf(JSON.stringify({ tool_name: 'Monitor', tool_input: { command: 'claude -p x', description: 'x' } }));
    expect(command).toBe('claude -p x');
    expect(ask(command ?? '', 'software-engineer').allow).toBe(false);
  });
});

describe('起こさない命令は通す', () => {
  test.each([
    // 読むだけの下の命令。
    'claude --version',
    'claude -v',
    'claude --help',
    'claude mcp list',
    'claude mcp get openmetadata',
    'codex --version',
    'codex login status',
    'codex mcp list',
    'command -v claude codex',
    'which claude',
    'type codex',
    // roster が自分で claude・codex を起こす道（roster の process の中で起こすので、Bash の命令の頭は roster）。
    'roster assign t-x7k2 --brief http://127.0.0.1:8801/x.html',
    'roster start',
    'roster review cli codex',
    'roster chrome start',
    'roster review git',
    'roster ask review --url https://github.com/o/r/pull/1',
    // 字に claude・codex を含むだけの命令。
    'grep -rn claude src',
    'grep codex README.md',
    'cat ~/.claude/settings.json',
    'ls ~/.config/claude/projects',
    'rg "claude -p" docs',
    'git commit -m \'claude -p x を止める\'',
    'echo claude',
    'pnpm install',
    'npx vitest run test/guard-cli.test.ts',
    'pnpm exec eslint src',
    'npm view @anthropic-ai/claude-code version',
    'cat <<\'EOF\' > a.md\nclaude -p x\nEOF',
    // 旗の付いた package の道具・包む道具で、claude・codex を起こさない物。
    'pnpm --filter cli exec vitest run -t claude',
    'pnpm -C cli test',
    'yarn install',
    'yarn workspace w test',
    'npx -p typescript tsc --noEmit',
    'sudo -u x ls ~/.claude',
    'nice -n 5 pnpm test',
  ])('%s', (command) => {
    expect(launchesAgentCli(command)).toBeUndefined();
  });
});
