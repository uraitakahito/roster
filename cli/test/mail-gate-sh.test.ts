// Bash の後の hook（roster mail gate）を、cli/bin/roster の sh の入口が先に抜ける所の試験（AI-142）。
// 本物の cli/bin/roster を、PATH の頭に置いた偽の node で動かす: 偽の node は呼ばれた引数を calls に書くだけ。
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { withoutRosterEnv } from '../src/env.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const entry = join(realpathSync(join(import.meta.dirname, '..')), 'bin', 'roster');

/** 偽の node: 引数を calls に書き、標準入力を読み捨てる。 */
const FAKE_NODE = `#!/bin/sh
echo "$*" >> "$(dirname "$0")/calls"
cat > /dev/null
`;

interface Run {
  code: number | null
  /** 偽の node が呼ばれた回の引数。呼ばれなければ空。 */
  calls: string[]
}

/**
 * 状態の folder（印の有無を marks で決める）を作り、cli/bin/roster を args で動かす。
 * state を false にすると $ROSTER_STATE を渡さず、'missing' にすると無い folder を渡す。noGateDir なら mail/gate/ を作らない。
 */
function run(args: string[], options: { marks?: string[], state?: boolean | 'missing', stdin?: string, noGateDir?: boolean } = {}): Run {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-gate-sh-')));
  const bin = join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'node'), FAKE_NODE);
  chmodSync(join(bin, 'node'), 0o755);
  const state = join(dir, 'state');
  if (options.noGateDir === true) mkdirSync(state);
  else mkdirSync(join(state, 'mail', 'gate'), { recursive: true });
  for (const m of options.marks ?? []) writeFileSync(join(state, 'mail', 'gate', m), '{}\n');
  const env = { ...withoutRosterEnv(process.env), PATH: `${bin}:${process.env.PATH ?? ''}`, ...(options.state === false ? {} : { ROSTER_STATE: options.state === 'missing' ? join(dir, 'gone') : state }) };
  const r = spawnSync(entry, args, { env, input: options.stdin ?? '{"hook_event_name":"PostToolUse"}', encoding: 'utf8' });
  const calls = join(bin, 'calls');
  return { code: r.status, calls: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [] };
}

describe('roster mail gate の sh の入口', () => {
  test('印が 1 つも無ければ、node を起こさずに 0 で終える（大きな標準入力も読み捨てる）', () => {
    const r = run(['mail', 'gate'], { stdin: 'x'.repeat(1024 * 1024) });
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([]);
  });

  test('印が 1 つでも在れば、今までどおり node に渡す', () => {
    const r = run(['mail', 'gate'], { marks: ['local-1__s.jsonc'] });
    expect(r.code).toBe(0);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]).toMatch(/src\/cli\.ts mail gate$/);
  });

  test('$ROSTER_STATE が無ければ、node に渡す（状態の folder は node が探す）', () => {
    const r = run(['mail', 'gate'], { state: false });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]).toMatch(/src\/cli\.ts mail gate$/);
  });

  test('$ROSTER_STATE の folder が無ければ、node に渡す（node が誤りを stderr に出す）', () => {
    const r = run(['mail', 'gate'], { state: 'missing' });
    expect(r.calls).toHaveLength(1);
  });

  test('mail/gate/ の folder がまだ無ければ（印を書いたことが無い）、node を起こさない', () => {
    const r = run(['mail', 'gate'], { noGateDir: true });
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([]);
  });

  test('ほかの命令は、印が無くても node に渡す', () => {
    const r = run(['mail', 'prompt']);
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0]).toMatch(/src\/cli\.ts mail prompt$/);
  });
});
