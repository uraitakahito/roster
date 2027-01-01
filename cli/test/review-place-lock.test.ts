import * as fs from 'node:fs';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Context } from '../src/context.ts';

/**
 * 待つ側が lock の持ち主の印を読む直前に、持ち主が lock を手放す（印を消し、folder を消す）時を作る。
 * 並べて打つと、持ち主の手放しと、待つ側の「lock の中を見る → 印を読む」がこの順で重なる（AI-64）。
 * 本物の時の流れでは窓が狭く、CI でたまにしか当たらないので、印を読む手を包んで窓を開けておく。
 */
const releaseBeforeRead = vi.hoisted(() => ({ lock: undefined as string | undefined }));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const readFileSync = ((path: fs.PathOrFileDescriptor, options?: unknown) => {
    const lock = releaseBeforeRead.lock;
    if (lock !== undefined && dirname(String(path)) === lock) {
      real.rmSync(lock, { recursive: true, force: true });
      releaseBeforeRead.lock = undefined;
    }
    return real.readFileSync(path, options as never);
  }) as typeof real.readFileSync;
  return { ...real, readFileSync, default: { ...real, readFileSync } };
});

/**
 * 試験の setup（test/setup.ts）の読む module が owned-lock.ts を先に読むと、owned-lock は本物の fs のまま cache に残り、
 * 上の包みが効かない（castlist.ts が owned-lock の alive を使うようになって、そうなった。t-gbh2）。module の cache を空けてから読む。
 */
vi.resetModules();
const { ensurePlace, withRepoLock } = await import('../src/review-place.ts');

afterEach(() => {
  releaseBeforeRead.lock = undefined;
});

function setup(): { ctx: Context, lock: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-lock-')));
  fs.mkdirSync(join(base, 'project'));
  const ctx = { env: { ROSTER_REVIEW_DIR: join(base, 'review') }, project: join(base, 'project'), now: () => new Date() } as unknown as Context;
  return { ctx, lock: join(ensurePlace(ctx, 'AI-8'), '.lock-r') };
}

describe('repo の lock（AI-64）', () => {
  test('持ち主の印を読む前に lock が消えても落ちず、取り直して body を打つ', () => {
    const { ctx, lock } = setup();
    // 居る持ち主（この process の親）が持つ lock。
    fs.mkdirSync(lock);
    fs.writeFileSync(join(lock, `${process.ppid}.held`), String(process.ppid));
    releaseBeforeRead.lock = lock;
    let ran = false;
    expect(withRepoLock(ctx, 'AI-8', 'r', () => {
      ran = true;
      // body の間は、自分の印の在る lock を持つ。
      const [owner] = fs.readdirSync(lock);
      expect(owner?.startsWith(`${process.pid}.`)).toBe(true);
      return basename(lock);
    })).toBe('.lock-r');
    expect(ran).toBe(true);
    // 窓を開けた読みを、確かに通った。
    expect(releaseBeforeRead.lock).toBeUndefined();
    expect(fs.existsSync(lock)).toBe(false);
  });

  test('前のバージョンの lock（印の名が pid）も、持ち主が居なければ取り直す', () => {
    const { ctx, lock } = setup();
    fs.mkdirSync(lock);
    fs.writeFileSync(join(lock, 'pid'), '1073741823');
    expect(withRepoLock(ctx, 'AI-8', 'r', () => fs.readdirSync(lock).length)).toBe(1);
    expect(fs.existsSync(lock)).toBe(false);
  });

  test('印の無い空の lock（持ち主が印を消した後）は、そのまま取る', () => {
    const { ctx, lock } = setup();
    fs.mkdirSync(lock);
    expect(withRepoLock(ctx, 'AI-8', 'r', () => fs.readdirSync(lock).length)).toBe(1);
    expect(fs.existsSync(lock)).toBe(false);
  });
});
