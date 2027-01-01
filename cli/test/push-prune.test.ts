// 古い push の log の folder の片付け（AI-142。push-prune.ts）。本物の状態の folder は触らず、一時の folder に作り物の回を置いて試す。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { PRUNE_MARK, prunePushLogs, pushLogTime } from '../src/push-prune.ts';
import { State } from '../src/state.ts';

const NOW = new Date('2027-01-10T12:00:00.000Z');
let root: string;
let state: State;
let now: Date;
const ctx = {
  get state(): State {
    return state;
  },
  now: (): Date => now,
};

/** 作り物の回の folder（名は push.ts と同じ形）に log を 1 つ置き、名を返す。 */
function run(at: string, key = 't-x7k2'): string {
  const name = `${at.replace(/[:.]/g, '-')}-${key}`;
  mkdirSync(join(state.dir, 'push', name), { recursive: true });
  writeFileSync(join(state.dir, 'push', name, 'cli-test.log'), 'x'.repeat(100));
  return name;
}
const left = (): string[] => readdirSync(join(state.dir, 'push')).sort();

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-push-prune-')));
  mkdirSync(join(root, 'org'));
  state = new State(join(root, 'org'));
  now = NOW;
});

describe('pushLogTime', () => {
  test('名の頭の時刻を読む。読めない名は undefined', () => {
    expect(pushLogTime('2027-01-02T07-55-55-123Z-local-120')?.toISOString()).toBe('2027-01-02T07:55:55.123Z');
    expect(pushLogTime('2027-01-02T07-55-55-123Z-tpm')?.toISOString()).toBe('2027-01-02T07:55:55.123Z');
    expect(pushLogTime('notes')).toBeUndefined();
    expect(pushLogTime('2027-13-40T99-00-00-000Z-x')).toBeUndefined();
  });
});

describe('prunePushLogs', () => {
  test('7 日より前の回を消し、7 日の内の回と名を読めない folder は残す', () => {
    const old = run('2027-01-03T11:59:59.999Z');
    const fresh = run('2027-01-03T12:00:00.001Z');
    mkdirSync(join(state.dir, 'push', 'notes'));
    const r = prunePushLogs(ctx, () => []);
    expect(r?.removed).toEqual([old]);
    expect(r?.kept).toEqual({ failed: 0, ledger: 0, unreadable: 1 });
    expect(left()).toEqual([fresh, 'notes']);
  });

  test('落ちた確かめのある回（記録が log の path を持つ）は消さない', () => {
    const failed = run('2027-01-01T00:00:00.000Z');
    const passed = run('2027-01-01T01:00:00.000Z');
    const r = prunePushLogs(ctx, () => [join(state.dir, 'push', failed, 'cli-test.log')]);
    expect(r?.removed).toEqual([passed]);
    expect(r?.kept.failed).toBe(1);
    expect(left()).toEqual([failed]);
  });

  test('台帳の件が path を指す回は消さない（Key の抜けた path の字でも、名の頭の時刻で当てる）', () => {
    const cited = run('2026-12-23T09:15:42.584Z', 'local-12');
    const other = run('2026-12-23T10:00:00.000Z');
    mkdirSync(join(root, 'ledger', 'incidents'), { recursive: true });
    writeFileSync(join(root, 'ledger', 'incidents', '1852.jsonc'), JSON.stringify({ note: `log は ${state.dir}/push/2026-12-23T09-15-42-584Z-（途中まで）` }));
    const r = prunePushLogs(ctx, () => []);
    expect(r?.removed).toEqual([other]);
    expect(r?.kept.ledger).toBe(1);
    expect(left()).toEqual([cited]);
  });

  test('片付けは 1 日に 1 度まで。1 日たてば、また片付ける', () => {
    prunePushLogs(ctx, () => []);
    expect(state.read(PRUNE_MARK)).toEqual({ at: NOW.toISOString(), removed: 0 });
    const old = run('2026-12-01T00:00:00.000Z');
    now = new Date(NOW.getTime() + 23 * 60 * 60 * 1000);
    expect(prunePushLogs(ctx, () => [])).toBeUndefined();
    expect(left()).toEqual([old]);
    now = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    expect(prunePushLogs(ctx, () => [])?.removed).toEqual([old]);
  });

  test('消す物が無ければ、落ちた回の記録を読まない', () => {
    run('2027-01-09T00:00:00.000Z');
    let read = 0;
    prunePushLogs(ctx, () => {
      read++;
      return [];
    });
    expect(read).toBe(0);
  });

  test('dryRun は消さず、印も書かず、消す数と大きさを返す', () => {
    const a = run('2026-12-01T00:00:00.000Z');
    const b = run('2026-12-02T00:00:00.000Z');
    const r = prunePushLogs(ctx, () => [], { dryRun: true });
    expect(r).toEqual({ removed: [a, b], kept: { failed: 0, ledger: 0, unreadable: 0 }, bytes: 200 });
    expect(left()).toEqual([a, b]);
    expect(existsSync(join(state.dir, PRUNE_MARK))).toBe(false);
  });

  test('push/ の folder が無くても落ちない', () => {
    expect(prunePushLogs(ctx, () => [])?.removed).toEqual([]);
  });
});
