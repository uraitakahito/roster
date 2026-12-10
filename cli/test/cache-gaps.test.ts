// リクエストの間隔と cache（request interval）の数え（cache-gaps.ts の純な関数。AI-75）。写しの行は試験が字で作る（file も castlist も触らない）。
import { describe, expect, test } from 'vitest';
import { GAP_SEND_MS, gapId, MISS_CONTEXT_TOKENS, readGaps } from '../src/cache-gaps.ts';

/** 写しの assistant の行（見本）。read は読めたトークン、w5・w1 は 5 分・1 時間の書き。 */
function line(id: string, at: string, read: number, w5 = 0, w1 = 0, model = 'claude-opus-5-5'): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    message: { id, model, usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: read, cache_creation_input_tokens: w5 + w1, cache_creation: { ephemeral_5m_input_tokens: w5, ephemeral_1h_input_tokens: w1 } } },
  });
}

const compact = (at: string): string => JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: at, compactMetadata: { trigger: 'auto', preTokens: 1, postTokens: 1 } });
const user = (at: string): string => JSON.stringify({ type: 'user', timestamp: at, message: { content: '字' } });

describe('リクエストの間隔と cache の行', () => {
  test('当たり: 前のリクエストの読み+書きの半分以上を読めた。1 分以上空いたので送る。id は g-<応答の id>、書きの額も入れる', () => {
    const r = readGaps([line('m1', '2026-11-20T10:00:00.000Z', 8000, 2000, 0), user('2026-11-20T10:01:00.000Z'), line('m2', '2026-11-20T10:03:00.000Z', 10000, 100, 50)]);
    expect(r.rows).toEqual([{
      id: 'g-m2',
      at: '2026-11-20T10:03:00.000Z',
      model: 'claude-opus-5-5',
      gapMs: 180_000,
      contextTokens: 10000,
      cacheReadTokens: 10000,
      cacheWrite5mTokens: 100,
      cacheWrite1hTokens: 50,
      result: 'hit',
      afterCompaction: false,
      // Opus 5.5 の書き: 5 分は 100 万トークンで 5 ドル、1 時間は 8 ドル。
      writeCostMicroUsd: 100 * 5 + 50 * 8,
    }]);
    expect(gapId('x')).toBe('g-x');
  });

  test('外れ: 文脈が 5,000 より大きく、読めたのが半分より少ない。間が 1 分より短くても送る', () => {
    const r = readGaps([line('m1', '2026-11-20T10:00:00.000Z', 6000, 0, 0), line('m2', '2026-11-20T10:00:10.000Z', 2999, 0, 6000)]);
    expect(r.rows.map(x => [x.id, x.result, x.gapMs, x.contextTokens, x.writeCostMicroUsd])).toEqual([['g-m2', 'miss', 10_000, 6000, 6000 * 8]]);
  });

  test('文脈が 5,000 以下なら、読めなくても当たり。1 分より短い当たりは送らず、数だけ返す', () => {
    const r = readGaps([
      line('m1', '2026-11-20T10:00:00.000Z', MISS_CONTEXT_TOKENS, 0, 0),
      line('m2', '2026-11-20T10:00:30.000Z', 0, 0, 0),
      line('m3', new Date(Date.parse('2026-11-20T10:00:30.000Z') + GAP_SEND_MS).toISOString(), 0, 0, 0),
    ]);
    expect(r.short).toBe(1);
    expect(r.rows.map(x => [x.id, x.result])).toEqual([['g-m3', 'hit']]);
  });

  test('圧縮の後: 前のリクエストとの間に compact_boundary が在る', () => {
    const r = readGaps([line('m1', '2026-11-20T10:00:00.000Z', 50000), compact('2026-11-20T10:05:00.000Z'), line('m2', '2026-11-20T10:06:00.000Z', 0, 0, 20000), line('m3', '2026-11-20T10:16:00.000Z', 20000)]);
    expect(r.rows.map(x => [x.id, x.result, x.afterCompaction])).toEqual([['g-m2', 'miss', true], ['g-m3', 'hit', false]]);
  });

  test('model が替わった: 間は同じ model の 1 つ前から。初めての model は行にしない', () => {
    const r = readGaps([
      line('m1', '2026-11-20T10:00:00.000Z', 20000),
      line('h1', '2026-11-20T10:01:00.000Z', 0, 3000, 0, 'claude-haiku-5-5'),
      line('m2', '2026-11-20T10:10:00.000Z', 20000),
      line('h2', '2026-11-20T10:20:00.000Z', 0, 0, 0, 'claude-haiku-5-5'),
    ]);
    expect(r.rows.map(x => [x.id, x.model, x.gapMs, x.contextTokens])).toEqual([
      ['g-m2', 'claude-opus-5-5', 600_000, 20000],
      ['g-h2', 'claude-haiku-5-5', 1_140_000, 3000],
    ]);
    expect(Object.keys(r.last).sort()).toEqual(['claude-haiku-5-5', 'claude-opus-5-5']);
  });

  test('subagent の写しは、種類（agent）を付ける。本会話には付けない', () => {
    const lines = [line('a1', '2026-11-20T10:00:00.000Z', 9000), line('a2', '2026-11-20T10:02:00.000Z', 9000)];
    expect(readGaps(lines, { agent: 'Explore' }).rows[0]?.agent).toBe('Explore');
    expect(readGaps(lines).rows[0]).not.toHaveProperty('agent');
  });

  test('send が断ったリクエスト（resume・fork で写された物）は送らないが、次のリクエストの「前のリクエスト」には使う', () => {
    const r = readGaps([line('c1', '2026-11-20T10:00:00.000Z', 9000), line('c2', '2026-11-20T10:05:00.000Z', 9000), line('m3', '2026-11-20T10:07:00.000Z', 9000)], { send: id => !id.startsWith('c') });
    expect(r.unsent).toBe(1);
    expect(r.rows.map(x => [x.id, x.gapMs])).toEqual([['g-m3', 120_000]]);
  });

  test('読みが 2 回に分かれても、間は切れない（last を渡す）。同じ応答の 2 行目は 2 度数えない。send には行の頭のバイトを渡す', () => {
    const first = [line('m1', '2026-11-20T10:00:00.000Z', 9000)];
    const a = readGaps(first);
    expect(a.rows).toEqual([]);
    const start = Buffer.byteLength(`${first[0]}\n`);
    const offsets: number[] = [];
    const b = readGaps([line('m1', '2026-11-20T10:00:00.000Z', 9000), line('m2', '2026-11-20T10:30:00.000Z', 0, 9000)], { start, last: a.last, send: (_, offset) => offsets.push(offset) > 0 });
    expect(b.rows.map(x => [x.id, x.result, x.gapMs])).toEqual([['g-m2', 'miss', 1_800_000]]);
    expect(offsets).toEqual([start + Buffer.byteLength(`${first[0]}\n`)]);
    // 渡した last は替えない。
    expect(a.last['claude-opus-5-5']?.id).toBe('m1');
  });

  test('時刻が前より戻った時の間は 0', () => {
    const r = readGaps([line('m1', '2026-11-20T10:05:00.000Z', 9000), line('m2', '2026-11-20T10:00:00.000Z', 0)]);
    expect(r.rows.map(x => [x.gapMs, x.result])).toEqual([[0, 'miss']]);
  });
});
