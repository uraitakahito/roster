// 仕事の記録の控えの鍵（commands/work.ts の takeLock）が、残った古い鍵を外す時に、ほかの process の新しい鍵を消さないか（t-5f7p・brief-23）。
// 2 つの process が同じ残った鍵を見る回を、手順の間に割り込ませて作る: B が残った鍵を消す直前に、A が同じ鍵を外して取り直す。
// 同じ process の中で、A と B を別の Context（同じ状態の folder）として動かす（A は B の消す手の中で起こす。A が同期のまま進める所まで進む）。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { dropLock, takeLock, WORK_LOCK_FILE } from '../src/commands/work.ts';
import { State } from '../src/state.ts';

/** 割り込み: 鍵の file を消す手が来たら、1 度だけ、消す前に hook を呼ぶ。 */
const hook: { file?: string, fire?: () => void } = {};

vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const unlinkSync = (path: fs.PathLike): void => {
    if (hook.file !== undefined && String(path) === hook.file && hook.fire !== undefined) {
      const fire = hook.fire;
      hook.fire = undefined;
      fire();
    }
    real.unlinkSync(path);
  };
  return { ...real, default: { ...real, unlinkSync }, unlinkSync };
});

let dir: string | undefined;
afterEach(() => {
  hook.file = undefined;
  hook.fire = undefined;
  if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const sleep = (ms: number): Promise<'waiting'> => new Promise(resolve => setTimeout(() => resolve('waiting'), ms));

test('2 つの process が同じ残った鍵を見ても、片方が外して取り直した鍵を、もう片方が消さない（同時に 2 つが鍵を持たない）', async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-work-lock-')));
  const ctx = (): { state: State, now: () => Date } => ({ state: new State(dir ?? ''), now: () => new Date() });
  const lock = join(dir, WORK_LOCK_FILE);
  mkdirSync(dirname(lock), { recursive: true });
  // 鍵を取ったまま落ちた process が残し、30 秒より古くなった鍵。
  writeFileSync(lock, JSON.stringify({ at: new Date(Date.now() - 60 * 1000).toISOString(), pid: 1, token: 'stale' }));
  const a = ctx();
  let aTake: Promise<string> | undefined;
  hook.file = lock;
  // B が残った鍵を消す直前に、A が鍵を取りに来る（A も同じ残った鍵を見る）。
  hook.fire = () => {
    // 同じ process の中なので、隣に書く file の名（pid と時刻）が B と重ならないように、時計が進んでから起こす。
    const at = Date.now();
    while (Date.now() === at) {
      // 1 ms 待つ。
    }
    aTake = takeLock(a);
  };
  const b = ctx();
  const bHeld = await takeLock(b);
  expect(aTake).toBeDefined();
  // B が持っている間、A は取れずに待つ。
  expect(await Promise.race([aTake, sleep(200)])).toBe('waiting');
  expect(readFileSync(lock, 'utf8')).toBe(bHeld);
  dropLock(b, bHeld);
  const aHeld = await (aTake as Promise<string>);
  expect(readFileSync(lock, 'utf8')).toBe(aHeld);
  dropLock(a, aHeld);
});
