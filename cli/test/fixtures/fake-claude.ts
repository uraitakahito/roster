// メンバーを起こす試験（member-launch-e2e.test.ts）の、偽の claude。PATH の頭の claude（sh の包み）から node で動く。
// 受けた --settings の hook を、Claude Code と同じ順で動かし、間に roster hello を Bash の命令として 1 度打つ（guard を通して）。
// hook を 1 つ動かすたびに、--mcp-config の file が在り、JSON として読め、mcpServers を持つことを見る
// （Claude Code が MCP の設定をいつ読むかは、偽物には分からないので、どの時に読まれても在ることを見る。roster#394・台帳 #1039・#1041）。
// 見た事は $FAKE_CLAUDE_REPORT の file に JSON で書く。落ちる時は、Claude Code と同じ字（MCP config file not found）で 1 で終わる。
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

interface Hook {
  type: string
  command: string
  async?: boolean
  timeout?: number
}
interface HookGroup {
  matcher?: string
  hooks: Hook[]
}
interface Settings {
  hooks?: Record<string, HookGroup[]>
}
/** 動かした hook か命令 1 つの記録。 */
interface Step {
  event: string
  command: string
  status: number | null
  skipped?: 'async'
  stderr?: string
}

const args = process.argv.slice(2);
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const settings = JSON.parse(flag('--settings') ?? '{}') as Settings;
const mcpConfig = flag('--mcp-config');
const report = process.env.FAKE_CLAUDE_REPORT;
const sessionId = randomUUID();
const steps: Step[] = [];

/** 見た事を書いて終わる。 */
function finish(code: number, error?: string): never {
  if (report !== undefined) writeFileSync(report, JSON.stringify({ args, mcpConfig, steps, ...(error === undefined ? {} : { error }) }, null, 2));
  if (error !== undefined) process.stderr.write(`${error}\n`);
  process.exit(code);
}

/** --mcp-config の file が、読める形で在るか（無ければ Claude Code と同じ字で落ちる）。 */
function checkMcp(after: string): void {
  if (mcpConfig === undefined) return;
  if (!existsSync(mcpConfig)) finish(1, `Error: Invalid MCP configuration: MCP config file not found: ${mcpConfig}（${after} の後）`);
  try {
    const parsed = JSON.parse(readFileSync(mcpConfig, 'utf8')) as { mcpServers?: unknown };
    if (typeof parsed.mcpServers !== 'object' || parsed.mcpServers === null) finish(1, `Error: Invalid MCP configuration: mcpServers がありません: ${mcpConfig}（${after} の後）`);
  }
  catch (e) {
    finish(1, `Error: Invalid MCP configuration: JSON として読めません: ${mcpConfig}（${after} の後）: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * matcher が当たるか（Claude Code と同じ: 無い・空・* はどれにも当たり、ほかは正規表現として全体に当てる）。
 * 当てる先は、道具の event では道具の名、SessionStart では source。当てる先の無い event は matcher を見ない。
 */
function matches(matcher: string | undefined, target: string | undefined): boolean {
  if (target === undefined || matcher === undefined || matcher === '' || matcher === '*') return true;
  return new RegExp(`^(?:${matcher})$`).test(target);
}

/** 1 つの event の hook を、書いた順に動かす。async の印の付いた hook（裏で待つ物）は飛ばす。target は matcher を当てる先（道具の名・SessionStart の source）。 */
function runEvent(event: string, input: Record<string, unknown> = {}, target?: string): Step[] {
  const ran: Step[] = [];
  for (const group of settings.hooks?.[event] ?? []) {
    if (!matches(group.matcher, target)) continue;
    for (const hook of group.hooks) {
      if (hook.type !== 'command') continue;
      if (hook.async === true) {
        const step: Step = { event, command: hook.command, status: null, skipped: 'async' };
        steps.push(step);
        ran.push(step);
        continue;
      }
      const r = spawnSync('/bin/sh', ['-c', hook.command], {
        cwd: process.cwd(),
        env: process.env,
        encoding: 'utf8',
        input: JSON.stringify({ session_id: sessionId, hook_event_name: event, cwd: process.cwd(), ...input }),
        timeout: Math.min(hook.timeout ?? 60, 30) * 1000,
      });
      const step: Step = { event, command: hook.command, status: r.status, ...(r.stderr === '' ? {} : { stderr: r.stderr.slice(0, 2000) }) };
      steps.push(step);
      ran.push(step);
      checkMcp(`${event} の hook「${hook.command}」`);
    }
  }
  return ran;
}

checkMcp('起動');
runEvent('SessionStart', { source: 'startup' }, 'startup');
// 起動の命令の終わりの -- の後の字（役割の最初の入力）を、利用者の入力として渡す。
const prompt = args.includes('--') ? args.slice(args.indexOf('--') + 1).join(' ') : '';
runEvent('UserPromptSubmit', { prompt });
// メンバーの最初の手（roster hello）を、Bash の道具として打つ: PreToolUse の guard → 命令 → PostToolUse。
const command = 'roster hello';
const toolInput = { tool_name: 'Bash', tool_input: { command } };
const denied = runEvent('PreToolUse', toolInput, 'Bash').find(s => s.status === 2);
if (denied !== undefined) finish(1, `guard が roster hello を止めた: ${denied.stderr ?? ''}`);
const hello = spawnSync('/bin/sh', ['-c', command], { cwd: process.cwd(), env: process.env, encoding: 'utf8', timeout: 60_000 });
steps.push({ event: 'Bash', command, status: hello.status, ...(hello.stderr === '' ? {} : { stderr: hello.stderr.slice(0, 2000) }) });
checkMcp('roster hello');
runEvent(hello.status === 0 ? 'PostToolUse' : 'PostToolUseFailure', { ...toolInput, tool_response: { stdout: hello.stdout } }, 'Bash');
runEvent('Stop', { stop_hook_active: false });
runEvent('SessionEnd', { reason: 'other' });
finish(hello.status === 0 ? 0 : 1, hello.status === 0 ? undefined : `roster hello が ${String(hello.status)} で終わった: ${hello.stderr}`);
