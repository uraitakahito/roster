// 古い push の log の folder の片付け（AI-142。push-prune.ts）。本物の状態の folder は触らず、一時の folder に作り物の回を置いて試す。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { PRUNE_MARK, prunePushLogs, type PushLogRecord, pushLogName, pushLogTime } from '../src/push-prune.ts';
import { State } from '../src/state.ts';

const NOW = new Date('2027-01-10T12:00:00.000Z');
let root: string;
let state: State;
let now: Date;
/** 作り物の pushes.jsonl の記録。 */
let records: PushLogRecord[];
const ctx = {
  get state(): State {
    return state;
  },
  now: (): Date => now,
};
const read = (): PushLogRecord[] => records;

/**
 * 作り物の回の folder（名は push.ts と同じ形）に log を 1 つ置き、名を返す。
 * checks は記録の確かめ（passed は通った 1 つ・failed は落ちた 1 つ・empty は空・none は記録を書かない）。
 */
function run(at: string, checks: 'passed' | 'failed' | 'empty' | 'none' = 'passed', key = 't-x7k2'): string {
  const name = pushLogName(at, key);
  mkdirSync(join(state.dir, 'push', name), { recursive: true });
  const log = join(state.dir, 'push', name, 'cli-test.log');
  writeFileSync(log, 'x'.repeat(100));
  if (checks !== 'none') records.push({ at, key, checks: checks === 'empty' ? [] : checks === 'failed' ? [{ log }] : [{}] });
  return name;
}
const left = (): string[] => readdirSync(join(state.dir, 'push')).sort();

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-push-prune-')));
  mkdirSync(join(root, 'org'));
  state = new State(join(root, 'org'));
  now = NOW;
  records = [];
});

describe('pushLogTime・pushLogName', () => {
  test('名の頭の時刻を読む。読めない名は undefined', () => {
    expect(pushLogTime('2027-01-02T07-55-55-123Z-local-120')?.toISOString()).toBe('2027-01-02T07:55:55.123Z');
    expect(pushLogTime('2027-01-02T07-55-55-123Z-tpm')?.toISOString()).toBe('2027-01-02T07:55:55.123Z');
    expect(pushLogTime('notes')).toBeUndefined();
    expect(pushLogTime('2027-13-40T99-00-00-000Z-x')).toBeUndefined();
  });

  test('記録の at と Key から回の名を作る（Key の無い TPM メンバーの回も）', () => {
    expect(pushLogName('2027-01-02T07:55:55.123Z', 'local-120')).toBe('2027-01-02T07-55-55-123Z-local-120');
    expect(pushLogName('2027-01-02T07:55:55.123Z', undefined)).toBe('2027-01-02T07-55-55-123Z-tpm');
  });
});

describe('prunePushLogs', () => {
  test('7 日より前の、確かめが全て通った回を消し、7 日の内の回と名を読めない folder は残す', () => {
    const old = run('2027-01-03T11:59:59.999Z');
    const fresh = run('2027-01-03T12:00:00.001Z');
    mkdirSync(join(state.dir, 'push', 'notes'));
    const r = prunePushLogs(ctx, read);
    expect(r?.removed).toEqual([old]);
    expect(r?.kept).toEqual({ failed: 0, unrecorded: 0, ledger: 0, unreadable: 1 });
    expect(left()).toEqual([fresh, 'notes']);
  });

  test('落ちた確かめのある回（記録が log の path を持つ）は消さない', () => {
    const failed = run('2027-01-01T00:00:00.000Z', 'failed');
    const passed = run('2027-01-01T01:00:00.000Z');
    const r = prunePushLogs(ctx, read);
    expect(r?.removed).toEqual([passed]);
    expect(r?.kept.failed).toBe(1);
    expect(left()).toEqual([failed]);
  });

  test('記録の無い回（途中で止まった push）と、確かめの記録が空の回（touch に落ちて断った回）は消さない', () => {
    const none = run('2027-01-01T00:00:00.000Z', 'none');
    const empty = run('2027-01-01T01:00:00.000Z', 'empty');
    const passed = run('2027-01-01T02:00:00.000Z');
    const r = prunePushLogs(ctx, read);
    expect(r?.removed).toEqual([passed]);
    expect(r?.kept.unrecorded).toBe(2);
    expect(left()).toEqual([none, empty]);
  });

  test('同じ名の記録が 2 つ在れば、残す側に倒す', () => {
    const name = run('2027-01-01T00:00:00.000Z');
    records.push({ at: '2027-01-01T00:00:00.000Z', key: 't-x7k2', checks: [{ log: 'x.log' }] });
    const r = prunePushLogs(ctx, read);
    expect(r?.removed).toEqual([]);
    expect(left()).toEqual([name]);
  });

  test('台帳の件が path を指す回は消さない（頭の / の有る無し・Key の抜けた字でも、名の頭の時刻で当てる）', () => {
    const cited = run('2026-12-23T09:15:42.584Z', 'passed', 'local-12');
    const bare = run('2026-12-23T09:30:00.000Z');
    const other = run('2026-12-23T10:00:00.000Z');
    mkdirSync(join(root, 'ledger', 'incidents'), { recursive: true });
    writeFileSync(join(root, 'ledger', 'incidents', '1852.jsonc'), JSON.stringify({ note: `log は ${state.dir}/push/2026-12-23T09-15-42-584Z-（途中まで）` }));
    writeFileSync(join(root, 'ledger', 'incidents', '1853.jsonc'), JSON.stringify({ note: '状態の folder の push/2026-12-23T09-30-00-000Z-t-x7k2 を見た' }));
    const r = prunePushLogs(ctx, read);
    expect(r?.removed).toEqual([other]);
    expect(r?.kept.ledger).toBe(2);
    expect(left()).toEqual([cited, bare]);
  });

  test('台帳を 1 つの folder に移す前の環境（project ごとの incidents/ に件が在る）では、片付けない', () => {
    const old = run('2026-12-01T00:00:00.000Z');
    mkdirSync(join(state.dir, 'roles'), { recursive: true });
    mkdirSync(join(state.dir, 'incidents'), { recursive: true });
    writeFileSync(join(state.dir, 'incidents', '1.jsonc'), '{}');
    expect(prunePushLogs(ctx, read)).toBeUndefined();
    expect(left()).toEqual([old]);
    expect(existsSync(join(state.dir, PRUNE_MARK))).toBe(false);
  });

  test('片付けは 1 日に 1 度まで。1 日たてば、また片付ける', () => {
    prunePushLogs(ctx, read);
    expect(state.read(PRUNE_MARK)).toEqual({ at: NOW.toISOString(), removed: 0 });
    const old = run('2026-12-01T00:00:00.000Z');
    now = new Date(NOW.getTime() + 23 * 60 * 60 * 1000);
    expect(prunePushLogs(ctx, read)).toBeUndefined();
    expect(left()).toEqual([old]);
    now = new Date(NOW.getTime() + 24 * 60 * 60 * 1000);
    expect(prunePushLogs(ctx, read)?.removed).toEqual([old]);
  });

  test('消す候補が無ければ、記録を読まない', () => {
    run('2027-01-09T00:00:00.000Z');
    let reads = 0;
    prunePushLogs(ctx, () => {
      reads++;
      return records;
    });
    expect(reads).toBe(0);
  });

  test('dryRun は消さず、印も書かず、消す数と大きさを返す', () => {
    const a = run('2026-12-01T00:00:00.000Z');
    const b = run('2026-12-02T00:00:00.000Z');
    const r = prunePushLogs(ctx, read, { dryRun: true });
    expect(r).toEqual({ removed: [a, b], kept: { failed: 0, unrecorded: 0, ledger: 0, unreadable: 0 }, bytes: 200 });
    expect(left()).toEqual([a, b]);
    expect(existsSync(join(state.dir, PRUNE_MARK))).toBe(false);
  });

  test('push/ の folder が無くても落ちない', () => {
    expect(prunePushLogs(ctx, read)?.removed).toEqual([]);
  });
});
