// Codex CLI の待つ hook の包み（cli/bin/roster-mail-wait-codex）の試験。AI-82。
// 待つ者（roster-mail-wait）と node は、偽物（sh）に替える: 待つ者の exit code と終わる時を、試験が決める。
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PROCESS_TIMEOUT } from './limits.ts';

vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const cli = realpathSync(join(import.meta.dirname, '..'));
const script = join(cli, 'bin', 'roster-mail-wait-codex');
const entry = join(cli, 'bin', 'roster');

/**
 * 偽の待つ者: pid と引数を書き、stdin を写し、go の file ができたら、決めた exit code で終わる（2 なら、渡す字を stderr に出す）。止める合図では 0 で終わる。
 * trap は、pid を書く前に張る（試験は pid の行を見てすぐ止める合図を送るので、後に張ると、張る前に届いた合図で sh が 143 で死ぬ。AI-111）。
 */
const FAKE_WAITER = `#!/bin/sh
dir=$(cd "$(dirname "$0")/../.." && pwd)
trap 'echo term >> "$dir/waiter.term"; exit 0' TERM
echo "$$ $*" >> "$dir/waiter.calls"
cat > "$dir/stdin.waiter"
while [ ! -e "$dir/go" ]; do sleep 0.05; done
code=$(cat "$dir/waiter.code")
if [ "$code" = 2 ]; then echo '渡した本文' >&2; fi
exit "$code"
`;

/** 偽の node: 引数を calls に書く。積む段（--queue <file>）なら、file の字と stdin を写す。構える段（--arm）は、待たずに終わらせる。 */
const FAKE_NODE = `#!/bin/sh
dir=$(dirname "$0")
echo "$*" >> "$dir/calls"
for last in "$@"; do :; done
case "$*" in
  *--queue*) cat "$last" > "$dir/queued"; cat > "$dir/stdin.queue"; exit "$(cat "$dir/queue.code" 2>/dev/null || echo 0)" ;;
  *) cat > /dev/null; exit 0 ;;
esac
`;

interface Fake {
  dir: string
  env: NodeJS.ProcessEnv
  lines: (name: string) => string[]
}

const running: ChildProcess[] = [];
afterEach(() => {
  for (const child of running.splice(0)) child.kill('SIGKILL');
});

/** 偽の cli の folder（bin/roster-mail-wait）と、偽の node を置いた folder。code は、待つ者の exit code。 */
function fake(code: number): Fake {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-wait-codex-')));
  const put = (name: string, body: string): void => {
    writeFileSync(join(dir, name), body);
    chmodSync(join(dir, name), 0o755);
  };
  mkdirSync(join(dir, 'cli', 'bin'), { recursive: true });
  mkdirSync(join(dir, 'tmp'));
  put('node', FAKE_NODE);
  put('cli/bin/roster-mail-wait', FAKE_WAITER);
  writeFileSync(join(dir, 'waiter.code'), String(code));
  return {
    dir,
    // roster の環境変数は渡さない。包みの控えは、試験の folder に作らせる（終わりに消えたかを見る）。
    env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir, TMPDIR: join(dir, 'tmp'), ROSTER_NATS_CLI: 'none' },
    lines: name => existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').split('\n').filter(l => l !== '') : [],
  };
}

/** 包みを動かす。 */
function start(f: Fake): { child: ChildProcess, done: Promise<number | null> } {
  const child = spawn(script, [join(f.dir, 'cli')], { env: f.env, stdio: ['pipe', 'ignore', 'pipe'] });
  running.push(child);
  child.stdin?.end('{"session_id":"th-1"}');
  return { child, done: new Promise(resolve => child.on('close', resolve)) };
}

/** cond が真になるまで待つ（長くて 5 秒）。 */
async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise(resolve => setTimeout(resolve, 50));
  expect(cond()).toBe(true);
}

describe('Codex CLI の待つ hook の包み（roster-mail-wait-codex）', () => {
  test('待つ者が起こす（exit 2）と、渡す字を会話の列に積む段を呼び、0 で終わる（hook の入力は、待つ者にも積む段にも渡す）', async () => {
    const f = fake(2);
    const { done } = start(f);
    await until(() => f.lines('waiter.calls').length === 1);
    expect(f.lines('waiter.calls')[0]).toMatch(new RegExp(` ${join(f.dir, 'cli', 'src', 'cli.ts')}$`));
    expect(f.lines('calls')).toEqual([]);
    writeFileSync(join(f.dir, 'go'), '');
    expect(await done).toBe(0);
    const said = join(readFileSync(join(f.dir, 'calls'), 'utf8').trim().split(' ').at(-1) ?? '');
    expect(f.lines('calls')).toEqual([`${join(f.dir, 'cli', 'src', 'cli.ts')} mail wait --queue ${said}`]);
    expect(f.lines('queued')).toEqual(['渡した本文']);
    expect(readFileSync(join(f.dir, 'stdin.waiter'), 'utf8')).toBe('{"session_id":"th-1"}');
    expect(readFileSync(join(f.dir, 'stdin.queue'), 'utf8')).toBe('{"session_id":"th-1"}');
    // 控え（hook の入力と渡す字）は、終わりに消す。
    expect(readdirSync(join(f.dir, 'tmp'))).toEqual([]);
  });

  test('積む段が落ちても、0 で終わる（hook を誤りにしない）', async () => {
    const f = fake(2);
    writeFileSync(join(f.dir, 'queue.code'), '1');
    writeFileSync(join(f.dir, 'go'), '');
    expect(await start(f).done).toBe(0);
    expect(f.lines('calls')).toHaveLength(1);
  });

  test('待つ者が起こさずに終わったら（exit 0・ほか）、何も積まずに 0 で終わる', async () => {
    for (const code of [0, 1]) {
      const f = fake(code);
      writeFileSync(join(f.dir, 'go'), '');
      expect(await start(f).done).toBe(0);
      expect(f.lines('calls')).toEqual([]);
      expect(readdirSync(join(f.dir, 'tmp'))).toEqual([]);
    }
  });

  test('止める合図は待つ者へ流し、待つ者が終わってから、何も積まずに 0 で終わる', async () => {
    const f = fake(2);
    const { child, done } = start(f);
    await until(() => f.lines('waiter.calls').length === 1);
    const waiter = Number(f.lines('waiter.calls')[0]?.split(' ')[0]);
    child.kill('SIGTERM');
    expect(await done).toBe(0);
    expect(f.lines('waiter.term')).toEqual(['term']);
    expect(spawnSync('kill', ['-0', String(waiter)]).status).not.toBe(0);
    expect(f.lines('calls')).toEqual([]);
    expect(readdirSync(join(f.dir, 'tmp'))).toEqual([]);
  });

  test('cli/bin/roster は、mail wait --cli codex を包みへ回す（node に --cli は渡らず、待つ者が動く。ここでは NATS の CLI を使わない待ち方）', () => {
    const f = fake(0);
    spawnSync(entry, ['mail', 'wait', '--cli', 'codex'], { env: f.env, input: '{}', encoding: 'utf8' });
    const calls = f.lines('calls');
    expect(calls).toEqual([`${join(cli, 'src', 'cli.ts')} mail wait`]);
  });
});
