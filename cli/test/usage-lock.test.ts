// トークンの使用量の鍵（commands/usage.ts の takeLock）が、残った古い鍵を外す時に、ほかの process の新しい鍵を消さないか（t-5f7p・brief-26）。
// 2 つの process が同じ残った鍵を見る回を、手順の間に割り込ませて作る: B が残った鍵を読んだ直後（消す前）に、A が同じ鍵を外して取り直す。
// 同じ process の中で、A と B を別の Context（同じ状態の folder）として動かす（取る手は同期なので、A は B の読む手の中で取り終える）。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

/** 割り込み: 鍵の file を読む手が来たら、1 度だけ、読んだ後に hook を呼ぶ。 */
const hook: { file?: string, fire?: () => void } = {};

vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const readFileSync = ((path: fs.PathOrFileDescriptor, options?: unknown) => {
    const got = real.readFileSync(path, options as BufferEncoding);
    if (hook.file !== undefined && String(path) === hook.file && hook.fire !== undefined) {
      const fire = hook.fire;
      hook.fire = undefined;
      fire();
    }
    return got;
  }) as typeof real.readFileSync;
  return { ...real, default: { ...real, readFileSync }, readFileSync };
});

// state.ts は setup の file が先に読み込むので、割り込みの効いた node:fs で読み直す。
let usage: typeof import('../src/commands/usage.ts');
let State: typeof import('../src/state.ts').State;
beforeAll(async () => {
  vi.resetModules();
  usage = await import('../src/commands/usage.ts');
  State = (await import('../src/state.ts')).State;
});

let dir: string | undefined;
afterEach(() => {
  hook.file = undefined;
  hook.fire = undefined;
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const SID = 'bbbbbbbb-0000-4000-8000-000000000001';

test('2 つの process が同じ残った鍵を見ても、片方が外して取り直した鍵を、もう片方が消さない（同時に 2 つが鍵を持たない）', () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-usage-lock-')));
  const ctx = (): { state: InstanceType<typeof State>, now: () => Date } => ({ state: new State(dir ?? ''), now: () => new Date() });
  const lock = join(dir, usage.lockFile(SID));
  mkdirSync(dirname(lock), { recursive: true });
  // 鍵を取ったまま落ちた process が残し、10 分より古くなった鍵（前のバージョンの形）。
  writeFileSync(lock, `${JSON.stringify({ at: new Date(Date.now() - 11 * 60 * 1000).toISOString(), pid: 1 }, null, 2)}\n`);
  let aTook: unknown;
  hook.file = lock;
  // B が残った鍵を読んだ直後に、A が鍵を取りに来る（A も同じ残った鍵を見て、外して取り直す）。
  hook.fire = () => {
    aTook = usage.takeLock(ctx(), SID);
  };
  const bTook = usage.takeLock(ctx(), SID);
  // A が取り、B は取れずにそのセッションを飛ばす。鍵は A の物のまま。
  expect(Boolean(aTook)).toBe(true);
  expect(Boolean(bTook)).toBe(false);
  expect(JSON.parse(readFileSync(lock, 'utf8'))).toMatchObject({ pid: process.pid });
});
