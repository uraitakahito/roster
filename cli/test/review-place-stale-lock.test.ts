import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Context } from '../src/context.ts';
import { ensurePlace, withRepoLock } from '../src/review-place.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// lock を持つ node の process を起こし、居なくなるのを待つので、環境が混んでいる時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

/** どの process にも当たらない pid（macOS の pid の上限 99998・Linux の pid_max 4194304 を越える）。切られた roster の pid に使う。 */
const DEAD = 1_073_741_823;
const SRC = join(import.meta.dirname, '..', 'src', 'review-place.ts');

let child: ChildProcess | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  child?.kill();
  child = undefined;
});

function setup(): { ctx: Context, reviewDir: string, place: string, lock: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-stale-lock-')));
  mkdirSync(join(base, 'project'));
  const reviewDir = join(base, 'review');
  const ctx = { env: { ROSTER_REVIEW_DIR: reviewDir }, project: join(base, 'project'), now: () => new Date() } as unknown as Context;
  const place = ensurePlace(ctx, 'AI-8');
  return { ctx, reviewDir, place, lock: join(place, '.lock-r') };
}

/** ms だけ、この thread を止める（lock の命令と同じく同期で待つ）。 */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 別の roster（子の process）に、同じ lock を取らせる。子は lock の中で印の file を置き、hold ms 持ってから印を消して手放す。
 * 子が lock の中に入る（印が置かれる）まで、この thread を止めて待つ。
 */
function holdInChild(reviewDir: string, project: string, inside: string, hold: number): void {
  const code = `
    const { writeFileSync, rmSync } = await import('node:fs');
    const { withRepoLock } = await import(${JSON.stringify(SRC)});
    const ctx = { env: { ROSTER_REVIEW_DIR: ${JSON.stringify(reviewDir)} }, project: ${JSON.stringify(project)}, now: () => new Date() };
    withRepoLock(ctx, 'AI-8', 'r', () => {
      writeFileSync(${JSON.stringify(inside)}, String(process.pid));
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${hold});
      rmSync(${JSON.stringify(inside)});
    });
  `;
  // roster の環境変数を渡さない（本物の状態の folder を読み書きしない。tasks/lessons.md）。
  child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH ?? '', HOME: tmpdir() }, stdio: 'inherit' });
  const until = Date.now() + 10_000;
  while (!existsSync(inside)) {
    if (Date.now() > until) throw new Error('子の roster が lock の中に入りませんでした');
    pause(20);
  }
}

describe('古い lock の取り直し（AI-65）', () => {
  // 切られた roster が残した lock: 前のバージョンの形（印の名が pid）と、今の形（印の名が <pid>.<uuid>）。
  test.each(['pid', `${DEAD}.gone`])('2 者が同時に同じ古い lock（印 %s）を「古い」と見ても、先に取り直した者の lock を後の者が消さない', (mark) => {
    const { ctx, reviewDir, place, lock } = setup();
    mkdirSync(lock);
    writeFileSync(join(lock, mark), String(DEAD));
    const inside = join(place, 'child-inside');
    // 自分が「pid の roster は居ない」と見る、その手の間に、もう 1 つの roster が同じ古い lock を取り直して中に入る。
    const kill = process.kill.bind(process);
    let raced = false;
    vi.spyOn(process, 'kill').mockImplementation((pid: number, signal?: string | number) => {
      if (pid === DEAD && signal === 0 && !raced) {
        raced = true;
        holdInChild(reviewDir, ctx.project, inside, 1_500);
      }
      return kill(pid, signal);
    });
    let overlapped: boolean | undefined;
    withRepoLock(ctx, 'AI-8', 'r', () => {
      // 子が lock を持っている間に入れば、2 つが同時に lock の中に居る。
      overlapped = existsSync(inside);
    });
    expect(raced).toBe(true);
    expect(overlapped).toBe(false);
    // 手放した後に、lock も途中の folder も残らない。
    expect(readdirSync(place).filter(name => name.startsWith('.lock-r'))).toEqual([]);
  });
});
