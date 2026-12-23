// Codex CLI の会話の記録（rollout）の読み手（codex-usage.ts）と、手を止めた時の hook（roster castlist codex-limit）の試験。
// rollout は、試験ごとの一時の folder に、ここで作った数字だけで書く（本物の Codex の置き場には触らない）。
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { codexLimit, LIMIT_MARK } from '../src/commands/codex-limit.ts';
import { findRollout, lastLimit, lastSetting, latestLimit, limitName, limitOfFile, limitOver, limitReadOfFile, limitRefused, limitText, limitVerdict, parseCodexLine, parseLimitLine, readCodexLine, readCodexRequests, rolloutOf, settingOfFile, type CodexLimit } from '../src/codex-usage.ts';
import { readIncidents } from '../src/incidents.ts';
import { addReview } from '../src/reviews.ts';
import { writeRole } from '../src/roster.ts';
import { toRows } from '../src/usage.ts';
import { BRIEF } from './helpers.ts';
import { left, natsWorld } from './mail-helpers.ts';

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const ID = '0199aaaa-0000-7000-8000-000000000001';
/** 2026-11-20T12:00:00Z（秒の epoch）。 */
const NOON = 1795176000;
const noon = new Date(NOON * 1000);

/** turn の初めの行（見本）。 */
const turnLine = (turn: string, model: string, effort: string): string =>
  JSON.stringify({ timestamp: '2026-11-20T10:00:00Z', ordinal: 3, type: 'turn_context', payload: { turn_id: turn, cwd: '/w', model, effort, summary: 'auto' } });

/** 使った量の行（見本）。 */
function usageLine(response: string | undefined, at: string, usage: Record<string, unknown> = {}, more: Record<string, unknown> = {}): string {
  return JSON.stringify({
    timestamp: at,
    ordinal: 7,
    type: 'token_usage_record',
    payload: {
      thread_id: ID,
      turn_id: 'turn-1',
      ...(response === undefined ? {} : { response_id: response }),
      model: 'gpt-x',
      usage: { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50, reasoning_output_tokens: 20, total_tokens: 1050, ...usage },
      // 積み上げの 2 つは読まない。
      turn_token_usage: { input_tokens: 9000, output_tokens: 900 },
      thread_token_usage: { input_tokens: 90000, output_tokens: 9000 },
      ...more,
    },
  });
}

/** 枠の行（見本）。 */
function limitLine(primary: unknown, secondary?: unknown): string {
  return JSON.stringify({ timestamp: '2026-11-20T11:00:00.000Z', ordinal: 9, type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary, secondary } } });
}

/** turn の終わりの行（見本）。info を渡すと、その codex_error_info の誤りで終わった turn。 */
function doneLine(info?: string): string {
  return JSON.stringify({ timestamp: '2026-11-20T11:00:01.000Z', ordinal: 10, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1', ...(info === undefined ? {} : { error: { message: 'x', codex_error_info: info } }) } });
}

/** 割合の無い枠の行（見本。実機では、limit_id が premium の行が credits だけを持つ）。 */
const creditsLine = JSON.stringify({ timestamp: '2026-11-20T11:00:00.500Z', ordinal: 9, type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'premium', credits: { has_credits: false } } } });

const five = (usedPercent: number, resetsAt: number): Record<string, number> => ({ used_percent: usedPercent, window_minutes: 300, resets_at: resetsAt });
const WEEK_RESET = NOON + 500000;
const week = (usedPercent: number): Record<string, number> => ({ used_percent: usedPercent, window_minutes: 10080, resets_at: WEEK_RESET });
/** 読んだ枠（見本）。 */
const five5 = (usedPercent: number, resetsAt: number): CodexLimit => ({ minutes: 300, usedPercent, resetsAt });
const week7 = (usedPercent: number, resetsAt = WEEK_RESET): CodexLimit => ({ minutes: 10080, usedPercent, resetsAt });

/** Codex の置き場に見立てた一時の folder。 */
function home(): string {
  const dir = mkdtempSync(join(tmpdir(), 'roster-codex-usage-'));
  temps.push(dir);
  return dir;
}

/** 置き場の日の folder に rollout を書く。 */
function rollout(dir: string, day: string, id: string, lines: string[], mtime?: number): string {
  const folder = join(dir, 'sessions', ...day.split('-'));
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `rollout-${day}T10-00-00-${id}.jsonl`);
  writeFileSync(path, lines.map(l => `${l}\n`).join(''));
  if (mtime !== undefined) utimesSync(path, mtime, mtime);
  return path;
}

describe('使った量の行の読み手', () => {
  test('usage（API リクエスト 1 回の数）を ApiRequest にする。入力は、cache の読みと書きを引いた残り。出力は、考える分を含んだまま', () => {
    expect(parseCodexLine(usageLine('resp-1', '2026-11-20T10:05:00.123Z'))).toEqual({
      id: 'resp-1',
      at: '2026-11-20T10:05:00.123Z',
      model: 'gpt-x',
      speed: 'standard',
      serviceTier: 'standard',
      inputTokens: 300,
      outputTokens: 50,
      cacheReadTokens: 600,
      cacheWrite5mTokens: 100,
      cacheWrite1hTokens: 0,
      webSearchRequests: 0,
      webFetchRequests: 0,
    });
  });

  test('cache の数が入力より多い記録でも、入力は負にならない。無くてもよい内訳（cache の書き）が無い時は 0', () => {
    expect(parseCodexLine(usageLine('r', '2026-11-20T10:05:00Z', { input_tokens: 10, cached_input_tokens: 40 }))).toMatchObject({ inputTokens: 0, cacheReadTokens: 40 });
    expect(parseCodexLine(usageLine('r', '2026-11-20T10:05:00Z', { cache_write_input_tokens: undefined, reasoning_output_tokens: undefined, total_tokens: undefined })))
      .toMatchObject({ inputTokens: 400, cacheReadTokens: 600, cacheWrite5mTokens: 0, outputTokens: 50 });
    expect(parseCodexLine(usageLine('r', '2026-11-20T10:05:00Z', { cache_write_input_tokens: null }))).toMatchObject({ cacheWrite5mTokens: 0 });
  });

  test('正しい 0（数として 0 が書いてある）は、そのまま読む', () => {
    expect(readCodexLine(usageLine('r', '2026-11-20T10:05:00Z', { input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0 })))
      .toMatchObject({ kind: 'request', request: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWrite5mTokens: 0 } });
  });

  test('使った量の行の、要る値が無い・型が違う時は、0 として読まず、訳を返す（数の欄の名が替わった時に、黙って 0 にしない）', () => {
    const at = '2026-11-20T10:05:00Z';
    const reason = (line: string): unknown => {
      const read = readCodexLine(line);
      return read.kind === 'unread' ? read.reason : read.kind;
    };
    // 数の欄の名が替わった（前の名の欄が無い）。
    expect(reason(usageLine('r', at, { input_tokens: undefined, input: 1000 }))).toBe('tokens');
    expect(reason(usageLine('r', at, { output_tokens: undefined, output: 50 }))).toBe('tokens');
    expect(reason(usageLine('r', at, { cached_input_tokens: undefined }))).toBe('tokens');
    // 型が違う・負・数でない。
    expect(reason(usageLine('r', at, { input_tokens: '1000' }))).toBe('tokens');
    expect(reason(usageLine('r', at, { output_tokens: null }))).toBe('tokens');
    expect(reason(usageLine('r', at, { output_tokens: -1 }))).toBe('tokens');
    expect(reason(usageLine('r', at, { input_tokens: Number.NaN }))).toBe('tokens');
    expect(reason(usageLine('r', at, { cache_write_input_tokens: 'x' }))).toBe('tokens');
    expect(reason(usageLine('r', 'きのう'))).toBe('at');
    expect(reason(usageLine('r', at, {}, { model: undefined }))).toBe('model');
    expect(reason(usageLine(undefined, at, {}, { turn_id: undefined }))).toBe('id');
    expect(reason(usageLine('r', at, {}, { usage: null }))).toBe('usage');
    // 使った量の行でない行は、読めなかった行に数えない。
    expect(reason(limitLine(five(10, NOON)))).toBe('other');
    expect(reason('{"こわれた')).toBe('other');
    expect(reason(JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1' } }))).toBe('turn-done');
  });

  test('読みは、使った量の行（読めない行も）・終わった turn・読めなかった行（訳ごと）を数える。読めた行の量は落とさない', () => {
    const at = '2026-11-20T10:05:00Z';
    const done = JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'task_complete' } });
    const reading = readCodexRequests([
      usageLine('r1', at),
      usageLine('r2', at, { input_tokens: undefined }),
      usageLine('r3', at, { output_tokens: 'x' }),
      usageLine('r4', 'きのう'),
      usageLine('r1', at),
      done,
      '{"type":"event_msg","payload":{"type":"agent_message","message":"字は読まない"}}',
      done,
    ]);
    expect(reading.requests.map(r => r.id)).toEqual(['r1']);
    expect(reading).toMatchObject({ usageLines: 5, turnsDone: 2, unread: { tokens: 2, at: 1 } });
    expect(readCodexRequests([done, '{"type":"response_item"}'])).toMatchObject({ usageLines: 0, turnsDone: 1, unread: {} });
  });

  test('応答の id が無ければ、turn の id と行の番号から作る。どちらも無ければ読まない', () => {
    expect(parseCodexLine(usageLine(undefined, '2026-11-20T10:05:00Z'))?.id).toBe('turn-1-7');
    expect(parseCodexLine(usageLine(undefined, '2026-11-20T10:05:00Z', {}, { turn_id: undefined }))).toBeUndefined();
  });

  test('壊れた行・ほかの種類の行・model や usage や時刻の無い行は読まない', () => {
    expect(parseCodexLine('')).toBeUndefined();
    expect(parseCodexLine('{"type":"token_usage_rec')).toBeUndefined();
    expect(parseCodexLine('null')).toBeUndefined();
    expect(parseCodexLine(limitLine(five(10, NOON)))).toBeUndefined();
    expect(parseCodexLine(usageLine('r', 'きのう'))).toBeUndefined();
    expect(parseCodexLine(usageLine('r', '2026-11-20T10:05:00Z', {}, { model: undefined }))).toBeUndefined();
    expect(parseCodexLine(usageLine('r', '2026-11-20T10:05:00Z', {}, { usage: null }))).toBeUndefined();
  });

  test('同じ応答の id は 1 度だけ数え、送り済みの id（skip）は飛ばす。圧縮は読まない', () => {
    const lines = [
      usageLine('r1', '2026-11-20T10:05:00Z'),
      '{"type":"event_msg","payload":{"type":"agent_message","message":"字は読まない"}}',
      usageLine('r1', '2026-11-20T10:05:01Z'),
      '{"こわれた',
      usageLine('r2', '2026-11-20T10:06:00Z'),
      usageLine('r3', '2026-11-20T10:07:00Z'),
    ];
    const reading = readCodexRequests(lines, { skip: new Set(['r2']) });
    expect(reading.ids).toEqual(['r1', 'r3']);
    expect(reading.requests.map(r => r.at)).toEqual(['2026-11-20T10:05:00.000Z', '2026-11-20T10:07:00.000Z']);
    expect(reading.compactions).toEqual([]);
    expect(readCodexRequests(lines).ids).toEqual(['r1', 'r2', 'r3']);
  });

  test('値段の表に無い model なので、行の額は 0', () => {
    const rows = toRows(readCodexRequests([usageLine('r1', '2026-11-20T10:05:00Z'), usageLine('r2', '2026-11-20T10:06:00Z')]).requests);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: 'gpt-x', costMicroUsd: 0, inputTokens: 600, cacheReadTokens: 1200, cacheWrite5mTokens: 200, outputTokens: 100 });
  });

  test('使った量の行の effort は、同じ turn_id の turn の初めの行から引く。turn が違う・初めの行が無い・形の違う effort は effort なし', () => {
    const at = '2026-11-20T10:05:00Z';
    const reading = readCodexRequests([
      usageLine('r0', at),
      turnLine('turn-1', 'gpt-x', 'high'),
      usageLine('r1', at),
      usageLine('r2', at, {}, { turn_id: 'turn-2' }),
      turnLine('turn-2', 'gpt-x', 'HIGH'),
      usageLine('r3', at, {}, { turn_id: 'turn-2' }),
    ]);
    expect(reading.requests.map(r => [r.id, r.effort])).toEqual([['r0', undefined], ['r1', 'high'], ['r2', undefined], ['r3', undefined]]);
    expect(reading.requests.map(r => Object.hasOwn(r, 'effort'))).toEqual([false, true, false, false]);
    expect(reading.turn).toEqual({ id: 'turn-2' });
  });

  test('turn の初めの行が前の読みに・使った量の行が後の読みに来ても、渡された turn で effort を当てる。読みの終わりの turn を返す', () => {
    const at = '2026-11-20T10:05:00Z';
    const first = readCodexRequests([turnLine('turn-1', 'gpt-x', 'medium')]);
    expect(first.requests).toEqual([]);
    expect(first.turn).toEqual({ id: 'turn-1', effort: 'medium' });
    const second = readCodexRequests([usageLine('r1', at)], { turn: first.turn! });
    expect(second.requests[0]?.effort).toBe('medium');
    expect(second.turn).toEqual({ id: 'turn-1', effort: 'medium' });
    // 渡さなければ当てない（記録を頭から読み直した時）。
    expect(readCodexRequests([usageLine('r1', at)]).requests[0]?.effort).toBeUndefined();
  });

  test('effort の違うリクエストは別の行にし、行に effort を付ける。effort の無いリクエストの行には付けない', () => {
    const at = '2026-11-20T10:05:00Z';
    const rows = toRows(readCodexRequests([
      turnLine('turn-1', 'gpt-x', 'high'),
      usageLine('r1', at),
      turnLine('turn-2', 'gpt-x', 'medium'),
      usageLine('r2', at, {}, { turn_id: 'turn-2' }),
      usageLine('r3', at, {}, { turn_id: 'turn-3' }),
    ]).requests);
    // 行は鍵の字の順（effort の無い行が先）。
    expect(rows.map(r => [r.effort, r.apiRequestCount])).toEqual([[undefined, 1], ['high', 1], ['medium', 1]]);
    expect(Object.hasOwn(rows[0]!, 'effort')).toBe(false);
  });
});

describe('枠（5 時間と 1 週）の読みと判じ', () => {
  test('window_minutes が 300（5 時間）と 10080（1 週）の枠を読む（primary でも secondary でも）。無い・null・数でない・ほかの長さの枠は読まない', () => {
    expect(parseLimitLine(limitLine(five(83.5, NOON + 60), week(10)))).toEqual([five5(83.5, NOON + 60), week7(10)]);
    expect(parseLimitLine(limitLine(week(10), five(2, NOON + 60)))).toEqual([week7(10), five5(2, NOON + 60)]);
    expect(parseLimitLine(limitLine(null, five(2, NOON + 60)))).toEqual([five5(2, NOON + 60)]);
    expect(parseLimitLine(limitLine(week(10), null))).toEqual([week7(10)]);
    expect(parseLimitLine(limitLine(null))).toBeUndefined();
    expect(parseLimitLine(limitLine({ used_percent: '83', window_minutes: 300, resets_at: NOON }))).toBeUndefined();
    // 読む長さの枠の数が読めない行は、ほかの枠が読めても行ごと捨てる（前の行へ戻って読むため）。
    expect(parseLimitLine(limitLine({ used_percent: '83', window_minutes: 300, resets_at: NOON }, week(10)))).toBeUndefined();
    expect(parseLimitLine(limitLine({ used_percent: 83, window_minutes: 300, resets_at: null }, week(10)))).toBeUndefined();
    expect(lastLimit([limitLine(five(83, NOON + 60), week(10)), limitLine({ used_percent: 84, window_minutes: 300, resets_at: null }, week(11))])).toEqual([five5(83, NOON + 60), week7(10)]);
    expect(parseLimitLine(limitLine({ used_percent: 90, window_minutes: 60, resets_at: NOON + 60 }, { used_percent: 90, window_minutes: '300', resets_at: NOON + 60 }))).toBeUndefined();
    expect(parseLimitLine(JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', rate_limits: null } }))).toBeUndefined();
    expect(parseLimitLine(usageLine('r', '2026-11-20T10:05:00Z'))).toBeUndefined();
    expect(parseLimitLine('{"こわれた')).toBeUndefined();
  });

  test('並びの最後の枠を返す（後ろに枠の無い行が続いても）', () => {
    expect(lastLimit([limitLine(five(10, NOON)), limitLine(five(20, NOON)), limitLine(null), usageLine('r', '2026-11-20T10:05:00Z')])).toEqual([five5(20, NOON)]);
    expect(lastLimit([usageLine('r', '2026-11-20T10:05:00Z')])).toBeUndefined();
  });

  test('79% はそのまま、80% から替える、100% から尽きた。戻る時刻を過ぎた記録は、何 % でもそのまま', () => {
    const later = NOON + 3600;
    expect(limitVerdict(five5(79.9, later), noon)).toBe('ok');
    expect(limitVerdict(five5(80, later), noon)).toBe('switch');
    expect(limitVerdict(five5(99.9, later), noon)).toBe('switch');
    expect(limitVerdict(five5(100, later), noon)).toBe('spent');
    expect(limitVerdict(five5(100, NOON), noon)).toBe('ok');
    expect(limitVerdict(five5(95, NOON - 1), noon)).toBe('ok');
    expect(limitVerdict(week7(80), noon)).toBe('switch');
  });

  test('境を越えた枠を選ぶ: 5 時間でも 1 週でも当たる。2 つとも当たれば、戻るのが遅い方。戻る時刻を過ぎた枠・境の下の枠は選ばない', () => {
    const later = NOON + 3600;
    expect(limitOver([five5(79, later), week7(79)], 'switch', noon)).toBeUndefined();
    expect(limitOver([five5(83, later), week7(10)], 'switch', noon)).toEqual(five5(83, later));
    // 5 時間の枠が空いていても、1 週の枠が 80% 以上なら当たる。
    expect(limitOver([five5(2, later), week7(85)], 'switch', noon)).toEqual(week7(85));
    expect(limitOver([five5(100, later), week7(85)], 'switch', noon)).toEqual(week7(85));
    expect(limitOver([week7(85), five5(100, later)], 'switch', noon)).toEqual(week7(85));
    // 尽きた枠だけを選ぶ時は、80% の枠は選ばない。
    expect(limitOver([five5(100, later), week7(85)], 'spent', noon)).toEqual(five5(100, later));
    expect(limitOver([five5(100, later), week7(100)], 'spent', noon)).toEqual(week7(100));
    expect(limitOver([five5(99, later), week7(99)], 'spent', noon)).toBeUndefined();
    expect(limitOver([five5(100, NOON), week7(100, NOON - 1)], 'switch', noon)).toBeUndefined();
    expect(limitOver([], 'switch', noon)).toBeUndefined();
  });

  test('1 行に書く字は、割合（小数は切り捨て）と、手元の時刻の HH:MM。1 週の枠は日も書く。枠の名は長さで決まる', () => {
    const at = new Date(2026, 10, 20, 14, 5, 0);
    expect(limitText(five5(83.7, at.getTime() / 1000))).toBe('83%（14:05 に戻る）');
    expect(limitText(week7(85.2, new Date(2026, 11, 7, 9, 0, 0).getTime() / 1000))).toBe('85%（12/7 09:00 に戻る）');
    expect(limitName(five5(1, NOON))).toBe('5 時間の枠');
    expect(limitName(week7(1))).toBe('1 週の枠');
  });

  test('file の終わりの方から読む。大きい file は終わりだけを読み、切れた初めの行は読まない。file が無ければ undefined', () => {
    const dir = home();
    const small = rollout(dir, '2026-11-20', ID, [limitLine(five(10, NOON)), limitLine(five(30, NOON + 9)), usageLine('r', '2026-11-20T10:05:00Z')]);
    expect(limitOfFile(small)).toEqual([five5(30, NOON + 9)]);
    // 終わりの 512KB の外に在る枠は読まない（終わりの方に無ければ、無いと返す）。
    const filler = JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(1000) } });
    const far = rollout(dir, '2026-11-20', 'far', [limitLine(five(40, NOON)), ...Array.from({ length: 600 }, () => filler)]);
    expect(limitOfFile(far)).toBeUndefined();
    const near = rollout(dir, '2026-11-20', 'near', [...Array.from({ length: 600 }, () => filler), limitLine(five(50, NOON))]);
    expect(limitOfFile(near)).toEqual([five5(50, NOON)]);
    expect(limitOfFile(join(dir, 'none.jsonl'))).toBeUndefined();
  });

  test('最後の turn の終わりの行が usage_limit_exceeded の誤りなら、枠で断られた。誤りの無い turn・ほかの誤り・後の turn が通った時・終わりの行が無い時は、断られていない', () => {
    expect(limitRefused([limitLine(five(96, NOON)), creditsLine, doneLine('usage_limit_exceeded')])).toBe(true);
    expect(limitRefused([doneLine('usage_limit_exceeded'), turnLine('turn-2', 'gpt-x', 'high'), usageLine('r', '2026-11-20T10:05:00Z')])).toBe(true);
    expect(limitRefused([doneLine()])).toBe(false);
    expect(limitRefused([doneLine('server_overloaded')])).toBe(false);
    expect(limitRefused([doneLine('usage_limit_exceeded'), doneLine()])).toBe(false);
    expect(limitRefused([limitLine(five(96, NOON)), 'not json'])).toBe(false);
    const dir = home();
    expect(limitReadOfFile(rollout(dir, '2026-11-20', ID, [limitLine(five(96, NOON)), creditsLine, doneLine('usage_limit_exceeded')]))).toEqual({ limits: [five5(96, NOON)], refused: true });
    expect(limitReadOfFile(join(dir, 'none.jsonl'))).toBeUndefined();
  });

  test('会話の id で rollout を探す（名の終わりで見る。新しい日から）', () => {
    const dir = home();
    expect(findRollout(dir, ID)).toBeUndefined();
    rollout(dir, '2026-11-19', 'other', []);
    const path = rollout(dir, '2026-11-20', ID, []);
    expect(findRollout(dir, ID)).toBe(path);
    expect(findRollout(dir, '0000-000000000001')).toBeUndefined();
    expect(findRollout(dir, 'none')).toBeUndefined();
  });

  test('turn の初めの行から、今の turn の model と effort を読む。前の turn の行（turn の id が違う）なら、まだ（none）', () => {
    const lines = [turnLine('turn-1', 'gpt-x', 'high'), usageLine('r1', '2026-11-20T10:05:00Z'), turnLine('turn-2', 'gpt-y', 'low'), usageLine('r2', '2026-11-20T10:06:00Z')];
    expect(lastSetting(lines, true)).toEqual({ kind: 'found', model: 'gpt-y', effort: 'low' });
    expect(lastSetting(lines, true, 'turn-2')).toEqual({ kind: 'found', model: 'gpt-y', effort: 'low' });
    // hook の入力の turn の行がまだ書かれていない: 前の turn の model と effort を、今の物として返さない。
    expect(lastSetting(lines, true, 'turn-3')).toEqual({ kind: 'none', stale: true });
    // 行に turn の id が無ければ、照らさずに読む。
    expect(lastSetting([JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-x', effort: 'high' } })], true, 'turn-9')).toEqual({ kind: 'found', model: 'gpt-x', effort: 'high' });
  });

  test('読めない訳: model か effort の字が無い・turn の初めの行が無い・JSON の行が無い。終わりの方だけを読んだ時と、空の file は、まだ（none）', () => {
    const context = (payload: Record<string, unknown>): string => JSON.stringify({ type: 'turn_context', payload: { turn_id: 'turn-1', ...payload } });
    expect(lastSetting([context({ effort: 'high' })], true)).toEqual({ kind: 'unreadable', reason: 'no-model' });
    expect(lastSetting([context({ model: 'gpt-x', effort: { level: 'high' } })], true)).toEqual({ kind: 'unreadable', reason: 'no-effort' });
    expect(lastSetting([context({ model: 'gpt-x', effort: '' })], false)).toEqual({ kind: 'unreadable', reason: 'no-effort' });
    expect(lastSetting([usageLine('r1', '2026-11-20T10:05:00Z')], true)).toEqual({ kind: 'unreadable', reason: 'no-turn-context' });
    expect(lastSetting(['not json', '{broken'], true)).toEqual({ kind: 'unreadable', reason: 'not-jsonl' });
    expect(lastSetting([usageLine('r1', '2026-11-20T10:05:00Z')], false)).toEqual({ kind: 'none' });
    expect(lastSetting(['not json'], false)).toEqual({ kind: 'none' });
    expect(lastSetting(['', ''], true)).toEqual({ kind: 'none' });
  });

  test('file の終わりの方から model と effort を読む。大きい file で turn の初めの行が終わりの方に無ければ、まだ（none）。file が無ければ読めない（no-rollout）', () => {
    const dir = home();
    const small = rollout(dir, '2026-11-20', ID, [turnLine('turn-1', 'gpt-x', 'high'), usageLine('r', '2026-11-20T10:05:00Z')]);
    expect(settingOfFile(small, 'turn-1')).toEqual({ kind: 'found', model: 'gpt-x', effort: 'high' });
    const filler = JSON.stringify({ type: 'response_item', payload: { text: 'x'.repeat(1000) } });
    const far = rollout(dir, '2026-11-20', 'far', [turnLine('turn-1', 'gpt-x', 'high'), ...Array.from({ length: 600 }, () => filler)]);
    expect(settingOfFile(far, 'turn-1')).toEqual({ kind: 'none' });
    const near = rollout(dir, '2026-11-20', 'near', [...Array.from({ length: 600 }, () => filler), turnLine('turn-2', 'gpt-y', 'low')]);
    expect(settingOfFile(near, 'turn-2')).toEqual({ kind: 'found', model: 'gpt-y', effort: 'low' });
    expect(settingOfFile(join(dir, 'none.jsonl'))).toEqual({ kind: 'unreadable', reason: 'no-rollout' });
    expect(settingOfFile(undefined)).toEqual({ kind: 'unreadable', reason: 'no-rollout' });
  });

  test('会話の記録の path: hook の入力の path、無ければ控えた path、それも無ければ置き場を会話の id で探す', () => {
    const dir = home();
    const path = rollout(dir, '2026-11-20', ID, []);
    const other = rollout(dir, '2026-11-19', 'other', []);
    expect(rolloutOf({}, { transcript_path: other, session_id: ID }, path)).toBe(other);
    expect(rolloutOf({}, { transcript_path: join(dir, 'none.jsonl'), session_id: ID }, path)).toBe(path);
    expect(rolloutOf({ CODEX_HOME: dir }, { transcript_path: join(dir, 'none.jsonl'), session_id: ID }, join(dir, 'gone.jsonl'))).toBe(path);
    expect(rolloutOf({ CODEX_HOME: dir }, { session_id: 'none' })).toBeUndefined();
    expect(rolloutOf({}, { session_id: ID })).toBeUndefined();
  });

  test('いちばん新しい記録の枠: 書かれた時刻の新しい rollout から見て、初めに読めた枠を返す。記録が無い・枠の行が無い時は、訳を返す', () => {
    const dir = home();
    expect(latestLimit(dir)).toEqual({ kind: 'none', reason: '会話の記録が無い' });
    rollout(dir, '2026-11-18', 'a', [usageLine('r', '2026-11-18T10:05:00Z')], 1000);
    expect(latestLimit(dir)).toEqual({ kind: 'none', reason: '新しい会話の記録に、枠の行が無い' });
    rollout(dir, '2026-11-19', 'b', [limitLine(five(60, NOON), week(30))], 3000);
    rollout(dir, '2026-11-20', 'c', [limitLine(five(85, NOON + 5))], 2000);
    // 日の folder が新しくても、書かれた時刻が新しい方（b）を先に見る。
    expect(latestLimit(dir)).toEqual({ kind: 'ok', limits: [five5(60, NOON), week7(30)] });
    // いちばん新しい記録に枠が無ければ、次に新しい記録の枠。
    rollout(dir, '2026-11-20', 'd', [usageLine('r', '2026-11-20T10:05:00Z')], 4000);
    expect(latestLimit(dir)).toEqual({ kind: 'ok', limits: [five5(60, NOON), week7(30)] });
  });
});

describe('手を止めた時の hook（roster castlist codex-limit）', () => {
  /** メンバー t-x7k2 の hook の周り（今の時刻は noon）と、その会話の rollout。 */
  async function stopped(lines: string[]): Promise<{ w: Awaited<ReturnType<typeof natsWorld>>, hook: Parameters<typeof codexLimit>[0], path: string, dir: string }> {
    const w = await natsWorld();
    const dir = home();
    const path = rollout(dir, '2026-11-20', ID, lines);
    const hook = { ...w.role('t-x7k2', 'file:1'), now: () => noon };
    return { w, hook: { ...hook, env: { ...hook.env, CODEX_HOME: dir } }, path, dir };
  }
  const input = (path?: string): string => JSON.stringify({ session_id: ID, hook_event_name: 'Stop', ...(path === undefined ? {} : { transcript_path: path }) });

  test('枠が尽きていたら（100% 以上で戻る時刻が先）、台帳に 1 件書いて TPM メンバーに知らせる。同じ枠では 1 度だけ', async () => {
    const { w, hook, path } = await stopped([limitLine(five(100, NOON + 3600), week(40))]);
    expect(await codexLimit(hook, input(path))).toBe(true);
    const [incident] = readIncidents(w.tpm);
    expect(incident).toMatchObject({ key: 't-x7k2', source: 'watch', type: 'efficiency' });
    expect(incident?.text).toBe(`t-x7k2 の software-engineer の Codex CLI で、5 時間の枠が尽きた: ${limitText(five5(100, NOON + 3600))}`);
    expect(incident?.unsent).toBeUndefined();
    expect(left(w, 'tpm').map(m => m.text).join('\n')).toContain('5 時間の枠が尽きた');
    // 同じ枠（戻る時刻が少し揺れても）では、もう書かない。
    writeFileSync(path, `${limitLine(five(100, NOON + 3601))}\n`);
    expect(await codexLimit(hook, input(path))).toBe(false);
    expect(readIncidents(w.tpm)).toHaveLength(1);
    // 知らせた枠が戻った後の、次の枠では、また書く。
    const next = { ...hook, now: () => new Date((NOON + 7200) * 1000) };
    writeFileSync(path, `${limitLine(five(101, NOON + 9000))}\n`);
    expect(await codexLimit(next, input(path))).toBe(true);
    expect(readIncidents(w.tpm)).toHaveLength(2);
    expect(hook.state.read(LIMIT_MARK)).toMatchObject({ resetsAt: NOON + 9000 });
  });

  test('1 週の枠が尽きた時も知らせる。5 時間の枠を知らせた後でも、1 週の枠が尽きたら知らせる（戻る時刻が延びる）。1 週の枠を知らせた後は、戻るまで書かない', async () => {
    const { w, hook, path } = await stopped([limitLine(five(100, NOON + 3600), week(40))]);
    expect(await codexLimit(hook, input(path))).toBe(true);
    writeFileSync(path, `${limitLine(five(100, NOON + 3600), week(100))}\n`);
    expect(await codexLimit(hook, input(path))).toBe(true);
    const texts = readIncidents(w.tpm).map(i => i.text);
    expect(texts).toHaveLength(2);
    expect(texts).toContain(`t-x7k2 の software-engineer の Codex CLI で、1 週の枠が尽きた: ${limitText(week7(100))}`);
    expect(hook.state.read(LIMIT_MARK)).toMatchObject({ resetsAt: WEEK_RESET });
    // 5 時間の枠が戻って、また尽きても、1 週の枠が戻るまでは書かない。
    const next = { ...hook, now: () => new Date((NOON + 7200) * 1000) };
    writeFileSync(path, `${limitLine(five(100, NOON + 9000), week(100))}\n`);
    expect(await codexLimit(next, input(path))).toBe(false);
    expect(readIncidents(w.tpm)).toHaveLength(2);
  });

  test('2 度目を書くかは、戻る時刻で決める: 先に戻る 1 週の枠が後から尽きても書かず、遅く戻る 5 時間の枠が後から尽きたら書く', async () => {
    // 5 時間の枠（4 時間後に戻る）を知らせた後に、1 週の枠（2 時間後に戻る）が尽きた: 戻る時刻は延びていないので、書かない。
    const soon = { used_percent: 100, window_minutes: 10080, resets_at: NOON + 7200 };
    const { w, hook, path } = await stopped([limitLine(five(100, NOON + 14400), week(40))]);
    expect(await codexLimit(hook, input(path))).toBe(true);
    writeFileSync(path, `${limitLine(five(100, NOON + 14400), soon)}\n`);
    expect(await codexLimit(hook, input(path))).toBe(false);
    expect(readIncidents(w.tpm)).toHaveLength(1);
    // 1 週の枠（2 時間後に戻る）を先に知らせた後に、5 時間の枠（4 時間後に戻る）が尽きた: 戻る時刻が延びたので、書く。
    const other = await stopped([limitLine(five(50, NOON + 14400), soon)]);
    expect(await codexLimit(other.hook, input(other.path))).toBe(true);
    writeFileSync(other.path, `${limitLine(five(100, NOON + 14400), soon)}\n`);
    expect(await codexLimit(other.hook, input(other.path))).toBe(true);
    expect(readIncidents(other.w.tpm).map(i => i.text).at(-1)).toContain('5 時間の枠が尽きた');
  });

  test('5 時間の枠が空いていて、1 週の枠だけが尽きた時も、知らせる', async () => {
    const { w, hook, path } = await stopped([limitLine(five(3, NOON + 3600), week(100))]);
    expect(await codexLimit(hook, input(path))).toBe(true);
    expect(readIncidents(w.tpm)[0]?.text).toContain('1 週の枠が尽きた');
  });

  test('99% まで・戻る時刻を過ぎた枠・枠の行が無い記録では、何も書かない', async () => {
    for (const lines of [[limitLine(five(99, NOON + 3600), week(99))], [limitLine(five(100, NOON - 1))], [usageLine('r', '2026-11-20T10:05:00Z')], []]) {
      const { w, hook, path } = await stopped(lines);
      expect(await codexLimit(hook, input(path))).toBe(false);
      expect(readIncidents(w.tpm)).toEqual([]);
      expect(hook.state.read(LIMIT_MARK)).toBeUndefined();
    }
  });

  test('割合が 100% に届かなくても、最後の turn を Codex が usage_limit_exceeded で断っていたら、割合のいちばん高い枠を尽きた枠として知らせ、割合の記録のままの注を添える。同じ枠では 1 度だけ', async () => {
    // 2026-12-23 の記録の形: 割合の行（96%）・割合の無い行・断られた turn の終わり（台帳 #1784）。
    const { w, hook, path } = await stopped([limitLine(five(96, NOON + 3600), week(63)), creditsLine, doneLine('usage_limit_exceeded')]);
    expect(await codexLimit(hook, input(path))).toBe(true);
    const [incident] = readIncidents(w.tpm);
    expect(incident?.text).toBe(`t-x7k2 の software-engineer の Codex CLI で、5 時間の枠が尽きた: ${limitText(five5(96, NOON + 3600))}（Codex CLI が usage_limit_exceeded で turn を断った。割合の記録は 96% のまま）`);
    expect(hook.state.read(LIMIT_MARK)).toMatchObject({ resetsAt: NOON + 3600 });
    expect(await codexLimit(hook, input(path))).toBe(false);
    expect(readIncidents(w.tpm)).toHaveLength(1);
    // 1 週の枠の割合が高ければ、1 週の枠と、その戻る時刻。戻る時刻を過ぎた枠は選ばない。
    const other = await stopped([limitLine({ used_percent: 99, window_minutes: 300, resets_at: NOON - 1 }, week(97)), doneLine('usage_limit_exceeded')]);
    expect(await codexLimit(other.hook, input(other.path))).toBe(true);
    expect(readIncidents(other.w.tpm)[0]?.text).toContain(`1 週の枠が尽きた: ${limitText(week7(97))}（Codex CLI が usage_limit_exceeded`);
  });

  test('usage_limit_exceeded が無ければ、今のまま 100% に届かない枠では書かない（誤りの無い turn・ほかの誤り・後の turn が通った）。断られても戻る時刻が先の枠が無ければ書かない', async () => {
    for (const lines of [
      [limitLine(five(96, NOON + 3600), week(63)), doneLine()],
      [limitLine(five(96, NOON + 3600), week(63)), doneLine('server_overloaded')],
      [limitLine(five(96, NOON + 3600), week(63)), doneLine('usage_limit_exceeded'), doneLine()],
      [limitLine(five(96, NOON - 1)), doneLine('usage_limit_exceeded')],
      [doneLine('usage_limit_exceeded')],
    ]) {
      const { w, hook, path } = await stopped(lines);
      expect(await codexLimit(hook, input(path))).toBe(false);
      expect(readIncidents(w.tpm)).toEqual([]);
      expect(hook.state.read(LIMIT_MARK)).toBeUndefined();
    }
  });

  test('レビューのメンバー（Staff Engineer メンバー）の知らせには、返っていない頼みの数と番号と、起こし直しの手を書く。頼みが無ければ、無いと書く', async () => {
    const { w, hook, path } = await stopped([limitLine(five(100, NOON + 3600))]);
    writeRole(w.tpm, { key: 't-x7k2.staff', subject: 't-x7k2', role: 'staff-engineer', title: 'レビュー t-x7k2: PR #9', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', brief: BRIEF, firstBrief: BRIEF, address: 'file:2', helloAt: '2026-11-20T11:00:00.000Z', cli: 'codex' });
    const staff = { ...w.role('t-x7k2.staff', 'file:2'), now: () => noon };
    const staffHook = { ...staff, env: { ...staff.env, CODEX_HOME: hook.env.CODEX_HOME } };
    const open = addReview(w.tpm, { key: 't-x7k2', url: 'https://github.com/o/r/pull/9', by: 'SWE t-x7k2' });
    const done = addReview(w.tpm, { key: 't-x7k2', url: 'https://github.com/o/r/pull/8', by: 'SWE t-x7k2' });
    w.tpm.state.write(`reviews/${done.n}.jsonc`, { ...done, verdict: 'ok' });
    expect(await codexLimit(staffHook, input(path))).toBe(true);
    expect(readIncidents(w.tpm)[0]?.text).toBe(`t-x7k2.staff の staff-engineer の Codex CLI で、5 時間の枠が尽きた: ${limitText(five5(100, NOON + 3600))}。返っていないレビューの頼み: 1 件（#${open.n}）。起こし直すなら: roster close t-x7k2.staff → roster assign t-x7k2 --role staff-engineer`);
    w.tpm.state.write(`reviews/${open.n}.jsonc`, { ...open, verdict: 'ok' });
    writeFileSync(path, `${limitLine(five(100, NOON + 9000))}\n`);
    expect(await codexLimit({ ...staffHook, now: () => new Date((NOON + 7200) * 1000) }, input(path))).toBe(true);
    expect(readIncidents(w.tpm).at(-1)?.text).toMatch(/。返っていないレビューの頼みは無い$/);
  });

  test('hook の入力に記録の path が無い・その file が無い時は、置き場を会話の id で探す。見つからない・入力が読めない時は、何もしない', async () => {
    const { w, hook } = await stopped([limitLine(week(10), five(100, NOON + 3600))]);
    expect(await codexLimit(hook, '{こわれた')).toBe(false);
    expect(await codexLimit({ ...hook, env: { ...hook.env, CODEX_HOME: undefined } }, input())).toBe(false);
    expect(await codexLimit(hook, JSON.stringify({ session_id: 'none' }))).toBe(false);
    expect(readIncidents(w.tpm)).toEqual([]);
    expect(await codexLimit(hook, input('/nonexistent/rollout.jsonl'))).toBe(true);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });
});
