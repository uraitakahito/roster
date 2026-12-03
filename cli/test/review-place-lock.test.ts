import * as fs from 'node:fs';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Context } from '../src/context.ts';
import { ensurePlace, withRepoLock } from '../src/review-place.ts';

/**
 * lock の folder の stat の直前に、持ち主が lock を手放す（folder を消す）時を作る。
 * 並べて打つと、持ち主の rmSync（pid を消してから folder を消す）と、待つ側の「pid が読めない → lock を stat」がこの順で重なる（AI-64）。
 * 本物の時の流れでは窓が狭く、CI でたまにしか当たらないので、stat を包んで窓を開けておく。
 */
const releaseBeforeStat = vi.hoisted(() => ({ lock: undefined as string | undefined }));

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>();
  const statSync = ((path: fs.PathLike, options?: fs.StatSyncOptions) => {
    if (releaseBeforeStat.lock !== undefined && String(path) === releaseBeforeStat.lock) {
      real.rmSync(releaseBeforeStat.lock, { recursive: true, force: true });
      releaseBeforeStat.lock = undefined;
    }
    return real.statSync(path, options);
  }) as typeof real.statSync;
  return { ...real, statSync, default: { ...real, statSync } };
});

afterEach(() => {
  releaseBeforeStat.lock = undefined;
});

function setup(): { ctx: Context, lock: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-lock-')));
  fs.mkdirSync(join(base, 'project'));
  const ctx = { env: { ROSTER_REVIEW_DIR: join(base, 'review') }, project: join(base, 'project'), now: () => new Date() } as unknown as Context;
  return { ctx, lock: join(ensurePlace(ctx, 'AI-8'), '.lock-r') };
}

describe('repo の lock（AI-64）', () => {
  test('pid の無い lock（持ち主が手放す途中）が、stat の前に消えても落ちず、取り直して body を打つ', () => {
    const { ctx, lock } = setup();
    // 持ち主が pid を消し、folder を消す前の形。
    fs.mkdirSync(lock);
    releaseBeforeStat.lock = lock;
    let ran = false;
    expect(withRepoLock(ctx, 'AI-8', 'r', () => {
      ran = true;
      // body の間は、自分の lock を持つ。
      expect(fs.readFileSync(join(lock, 'pid'), 'utf8')).toBe(String(process.pid));
      return basename(lock);
    })).toBe('.lock-r');
    expect(ran).toBe(true);
    // 窓を開けた stat を、確かに通った。
    expect(releaseBeforeStat.lock).toBeUndefined();
    expect(fs.existsSync(lock)).toBe(false);
  });
});
