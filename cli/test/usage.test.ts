import { describe, expect, test } from 'vitest';
import { BUCKET_WIDTH, COST_PARTS, LAST_BUCKET, bucketOf, totalInputTokensOf, costMicroUsd, costParts, isLongInput, longExtraCostMicroUsd, priceOf, readRequests, sumRows, toRows, unpricedModels, withNewNames, type Price, type StoredRow, type ApiRequest } from '../src/usage.ts';

/** 写しの assistant の行（見本）。usage は、要る欄だけ上書きする。 */
function line(id: string, at: string, usage: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant',
    timestamp: at,
    sessionId: 's-1',
    message: {
      id,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, speed: 'standard', service_tier: 'standard', ...usage },
    },
    ...extra,
  });
}

function request(over: Partial<ApiRequest> = {}): ApiRequest {
  return {
    id: 'm',
    at: '2026-11-27T01:10:00.000Z',
    model: 'claude-opus-5-5',
    speed: 'standard',
    serviceTier: 'standard',
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    webSearchRequests: 0,
    webFetchRequests: 0,
    ...over,
  };
}

describe('readRequests: 写しからAPI リクエストを読む', () => {
  test('usage の数と、cache の書きの 5 分と 1 時間の分けを読む', () => {
    const { requests } = readRequests([line('m1', '2026-11-27T01:00:00.000Z', {
      input_tokens: 3,
      output_tokens: 5,
      cache_read_input_tokens: 7,
      cache_creation_input_tokens: 110,
      cache_creation: { ephemeral_5m_input_tokens: 10, ephemeral_1h_input_tokens: 100 },
    })]);
    expect(requests).toEqual([request({
      id: 'm1',
      at: '2026-11-27T01:00:00.000Z',
      inputTokens: 3,
      outputTokens: 5,
      cacheReadTokens: 7,
      cacheWrite5mTokens: 10,
      cacheWrite1hTokens: 100,
    })]);
  });

  test('書きの分けが無い行は、みな 5 分の書きに数える', () => {
    const { requests } = readRequests([line('m1', '2026-11-27T01:00:00.000Z', { cache_creation_input_tokens: 50 })]);
    expect(requests[0]).toMatchObject({ cacheWrite5mTokens: 50, cacheWrite1hTokens: 0 });
  });

  test('同じ応答が、別の行を挟んで何行にも分かれても、1 度だけ数える', () => {
    const { requests, ids } = readRequests([
      line('m1', '2026-11-27T01:00:00.000Z'),
      JSON.stringify({ type: 'user', timestamp: '2026-11-27T01:00:01.000Z', message: { content: 'x' } }),
      line('m1', '2026-11-27T01:00:02.000Z'),
      line('m2', '2026-11-27T01:00:03.000Z'),
    ]);
    expect(requests.map(t => t.id)).toEqual(['m1', 'm2']);
    expect(ids).toEqual(['m1', 'm2']);
  });

  test('読みを間で切って 2 回で読んでも、前の回の id を渡せば 2 度数えない', () => {
    const all = [
      line('m1', '2026-11-27T01:00:00.000Z'),
      line('m2', '2026-11-27T01:00:01.000Z'),
      JSON.stringify({ type: 'user', timestamp: '2026-11-27T01:00:02.000Z' }),
      line('m2', '2026-11-27T01:00:03.000Z'),
      line('m3', '2026-11-27T01:00:04.000Z'),
    ];
    const first = readRequests(all.slice(0, 3));
    const second = readRequests(all.slice(3), { skip: new Set(first.ids) });
    expect([...first.requests, ...second.requests].map(t => t.id)).toEqual(readRequests(all).requests.map(t => t.id));
    expect(second.requests.map(t => t.id)).toEqual(['m3']);
  });

  test('Claude Code が自分で足す行・usage の無い行・JSON でない行・時刻の無い行は数えない', () => {
    const { requests } = readRequests([
      JSON.stringify({ type: 'assistant', timestamp: '2026-11-27T01:00:00.000Z', message: { id: 'x', model: '<synthetic>', usage: {} } }),
      JSON.stringify({ type: 'assistant', timestamp: '2026-11-27T01:00:00.000Z', message: { id: 'y', model: 'claude-opus-5-5' } }),
      JSON.stringify({ type: 'assistant', message: { id: 'z', model: 'claude-opus-5-5', usage: {} } }),
      '{ 壊れた行',
      '',
      'null',
    ]);
    expect(requests).toEqual([]);
  });

  test('同じセッションのほかの写しで数えた応答（resume・fork の写し）は、id を渡せば、行の形に依らずに除ける', () => {
    const old = readRequests([line('m1', '2026-11-26T01:00:00.000Z'), line('m2', '2026-11-26T01:10:00.000Z')]);
    // 写された行の session の id が、元のままでも、新しい id に書き替わっていても、同じ。
    const copied = [
      line('m1', '2026-11-26T01:00:00.000Z', {}, { sessionId: 's-0' }),
      line('m2', '2026-11-26T01:10:00.000Z', {}, { sessionId: 's-2' }),
      line('m3', '2026-11-27T01:00:00.000Z', {}, { sessionId: 's-2' }),
    ];
    expect(readRequests(copied, { skip: new Set(old.ids) }).requests.map(t => t.id)).toEqual(['m3']);
  });

  test('読めない時刻の行は飛ばし、時刻は UTC の字に揃える', () => {
    const { requests } = readRequests([
      line('bad', 'きのう'),
      line('jst', '2026-11-27T10:30:00+09:00'),
    ]);
    expect(requests.map(t => [t.id, t.at])).toEqual([['jst', '2026-11-27T01:30:00.000Z']]);
    expect(() => toRows(requests)).not.toThrow();
  });

  test('web の検索と取得の回数を読む', () => {
    const { requests } = readRequests([line('m1', '2026-11-27T01:00:00.000Z', { server_tool_use: { web_search_requests: 5, web_fetch_requests: 2 } })]);
    expect(requests[0]).toMatchObject({ webSearchRequests: 5, webFetchRequests: 2 });
    expect(toRows(requests)[0]).toMatchObject({ webSearchRequests: 5, webFetchRequests: 2 });
  });

  test('subagent の写しは、種類をAPI リクエストに付ける', () => {
    const { requests } = readRequests([line('a1', '2026-11-27T01:00:00.000Z', {}, { sessionId: 'agent-x', isSidechain: true })], { agent: 'Explore' });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.agent).toBe('Explore');
  });

  test('圧縮の印は、写しの欄をそのまま読む', () => {
    const { compactions, requests } = readRequests([JSON.stringify({
      type: 'system',
      subtype: 'compact_boundary',
      timestamp: '2026-11-27T02:00:00.000Z',
      sessionId: 's-1',
      compactMetadata: { trigger: 'auto', preTokens: 300000, postTokens: 60000, durationMs: 1 },
    })]);
    expect(requests).toEqual([]);
    expect(compactions).toEqual([{ at: '2026-11-27T02:00:00.000Z', trigger: 'auto', preTokens: 300000, postTokens: 60000 }]);
  });
});

describe('値段', () => {
  test('値段は 100 万トークンあたりのドルで、額は 100 万分の 1 ドルの整数', () => {
    // Opus 5.5: 入力 4・出力 20・読み 0.2・書き 5（5 分）と 8（1 時間）。
    expect(costMicroUsd(request({ inputTokens: 1_000_000 }))).toBe(4_000_000);
    expect(costMicroUsd(request({ outputTokens: 1_000_000 }))).toBe(20_000_000);
    expect(costMicroUsd(request({ cacheReadTokens: 1_000_000 }))).toBe(200_000);
    expect(costMicroUsd(request({ cacheWrite5mTokens: 1_000_000 }))).toBe(5_000_000);
    expect(costMicroUsd(request({ cacheWrite1hTokens: 1_000_000 }))).toBe(8_000_000);
    expect(costMicroUsd(request({ model: 'claude-fable-5-2', inputTokens: 1_000_000, cacheWrite1hTokens: 1_000_000 }))).toBe(24_000_000);
  });

  test('速いAPI リクエスト（fast）は、Opus 5.5 と Fable 5.2 が 2 倍。倍の無い model は、そのまま', () => {
    expect(costMicroUsd(request({ speed: 'fast', inputTokens: 1_000_000, outputTokens: 1_000_000 }))).toBe(48_000_000);
    expect(costMicroUsd(request({ speed: 'fast', model: 'claude-fable-5-2', inputTokens: 1_000_000, outputTokens: 1_000_000 }))).toBe(96_000_000);
    expect(costMicroUsd(request({ speed: 'fast', model: 'claude-sonnet-5-5', inputTokens: 1_000_000 }))).toBe(2_000_000);
  });

  test('Opus 5.6 は Opus 5.5 と、Sonnet 5.6 は Sonnet 5.5 と同じ値段で数える（2026-12-24 に Anthropic の値段の表で読んだ。t-8sad）。Opus 5.6 の速いリクエストは 2 倍', () => {
    const all = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWrite5mTokens: 1_000_000, cacheWrite1hTokens: 1_000_000 };
    // 入力 4 + 出力 20 + cache の読み 0.2 + 5 分の書き 5 + 1 時間の書き 8。
    expect(costMicroUsd(request({ model: 'claude-opus-5-6', ...all }))).toBe(37_200_000);
    expect(costMicroUsd(request({ model: 'claude-opus-5-6', speed: 'fast', ...all }))).toBe(74_400_000);
    // 入力 2 + 出力 10 + cache の読み 0.1 + 5 分の書き 2.5 + 1 時間の書き 4。
    expect(costMicroUsd(request({ model: 'claude-sonnet-5-6', ...all }))).toBe(18_600_000);
    // 頭の名が重なる model（claude-opus-5-5 と claude-opus-5-6）を取り違えない。日付の付いた名にも当たる。
    expect(priceOf('claude-opus-5-6', '2026-12-24T00:00:00Z')?.model).toBe('claude-opus-5-6');
    expect(priceOf('claude-opus-5-6-20261201', '2026-12-24T00:00:00Z')?.model).toBe('claude-opus-5-6');
    expect(priceOf('claude-opus-5-5', '2026-12-24T00:00:00Z')?.model).toBe('claude-opus-5-5');
    expect(unpricedModels([request({ model: 'claude-opus-5-6' }), request({ model: 'claude-sonnet-5-6' })])).toEqual([]);
  });

  test('値段の表に無い model の名を知らせる', () => {
    expect(unpricedModels([request(), request({ model: 'claude-zzz-1' }), request({ model: 'claude-aaa-1' }), request({ model: 'claude-zzz-1' })])).toEqual(['claude-aaa-1', 'claude-zzz-1']);
    expect(unpricedModels([request()])).toEqual([]);
  });

  test('Haiku 5.5 は、total input tokens が 10 万を越えたAPI リクエストだけ 5 倍', () => {
    const short = request({ model: 'claude-haiku-5-5', inputTokens: 100_000 });
    const long = request({ model: 'claude-haiku-5-5', inputTokens: 100_001 });
    expect(costMicroUsd(short)).toBe(10_000);
    expect(costMicroUsd(long)).toBe(Math.round(5 * 100_001 * 0.1));
  });

  test('gpt-6.3-astra（Codex CLI）は OpenAI の API の値段で数え、total input tokens が 272,000 を越えた API リクエストは、どの欄も Long の値段（欄で倍が違う。t-c45t）', () => {
    const all = { inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWrite5mTokens: 1_000_000 };
    // Short: 入力 8 + 出力 40 + cached 0.4 + 書き（30 分の値段を 5 分の欄に当てる）10。
    const short = { model: 'gpt-6.3-astra', inputTokens: 100_000, outputTokens: 1_000_000, cacheReadTokens: 100_000, cacheWrite5mTokens: 72_000 };
    expect(costMicroUsd(request(short))).toBe(800_000 + 40_000_000 + 40_000 + 720_000);
    // 境は total input tokens（入力 + cache の読み + 書き。cached を含む）が 272,000 ちょうどまで Short。1 つ越えると、出力も含めて Long。
    const long = request({ ...short, inputTokens: 100_001 });
    expect(costMicroUsd(long)).toBe(Math.round(100_001 * 16 + 1_000_000 * 60 + 100_000 * 0.8 + 72_000 * 20));
    expect(Object.values(costParts(long)).reduce((x, y) => x + y, 0)).toBe(costMicroUsd(long));
    // Long は入力・cache が 2 倍・出力が 1.5 倍で、1 つの倍では表せない。
    expect(costMicroUsd(request({ model: 'gpt-6.3-astra', ...all }))).toBe(16_000_000 + 60_000_000 + 800_000 + 20_000_000);
    expect(unpricedModels([request({ model: 'gpt-6.3-astra' })])).toEqual([]);
  });

  test('日付の付いた model の名にも当たり、表に無い model は額が 0', () => {
    expect(priceOf('claude-opus-5-5-20260101', '2026-11-27T00:00:00Z')?.model).toBe('claude-opus-5-5');
    expect(priceOf('claude-unknown-9', '2026-11-27T00:00:00Z')).toBeUndefined();
    expect(costMicroUsd(request({ model: 'claude-unknown-9', inputTokens: 1_000_000 }))).toBe(0);
  });

  test('値段が替わった後も、前の日のAPI リクエストは前の値段で数える', () => {
    const prices: Price[] = [
      { model: 'claude-x', from: '2026-01-01', input: 1, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
      { model: 'claude-x', from: '2026-12-01', input: 2, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 },
    ];
    expect(costMicroUsd(request({ model: 'claude-x', at: '2026-11-30T23:59:59.000Z', inputTokens: 1000 }), prices)).toBe(1000);
    expect(costMicroUsd(request({ model: 'claude-x', at: '2026-12-01T00:00:00.000Z', inputTokens: 1000 }), prices)).toBe(2000);
    expect(priceOf('claude-x', '2025-12-31T00:00:00Z', prices)).toBeUndefined();
  });
});

describe('額の内訳', () => {
  const sum = (parts: Record<string, number>): number => Object.values(parts).reduce((a, b) => a + b, 0);

  test('5 つの内訳は、トークンと値段の積で、和はAPI リクエストの額', () => {
    const t = request({ inputTokens: 1_000, outputTokens: 2_000, cacheReadTokens: 1_000_000, cacheWrite5mTokens: 10_000, cacheWrite1hTokens: 20_000 });
    expect(costParts(t)).toEqual({ inputCostMicroUsd: 4_000, outputCostMicroUsd: 40_000, cacheReadCostMicroUsd: 200_000, cacheWrite5mCostMicroUsd: 50_000, cacheWrite1hCostMicroUsd: 160_000 });
    expect(sum(costParts(t))).toBe(costMicroUsd(t));
  });

  test('割増（速いAPI リクエスト・Haiku の長い入力）は 5 つに同じに掛かり、和はAPI リクエストの額', () => {
    const fast = request({ speed: 'fast', inputTokens: 1_000_000, outputTokens: 1_000_000 });
    expect(costParts(fast)).toMatchObject({ inputCostMicroUsd: 8_000_000, outputCostMicroUsd: 40_000_000 });
    const long = request({ model: 'claude-haiku-5-5', inputTokens: 100_001, outputTokens: 7, cacheReadTokens: 3 });
    expect(sum(costParts(long))).toBe(costMicroUsd(long));
    // 入力 50000.5・出力 17.5・読み 0.15（API リクエストの額は 50018）: 切り捨ての和 50017 に、端数の同じ入力と出力のうち、欄の順の前の入力へ 1。
    expect(costParts(long)).toMatchObject({ inputCostMicroUsd: 50_001, outputCostMicroUsd: 17, cacheReadCostMicroUsd: 0 });
  });

  test('端数は、切り捨ててから端数の大きい順に足し、和をぴったり合わせる（同じ端数なら欄の順）', () => {
    // 読み 0.2 × 3 = 0.6・入力 4 × 0 = 0・出力 20 × 0 = 0 … API リクエストの額は 1（0.6 を丸める）。端数の大きい読みに 1。
    expect(costParts(request({ cacheReadTokens: 3 }))).toMatchObject({ cacheReadCostMicroUsd: 1, inputCostMicroUsd: 0 });
    // 読み 0.2 × 2 = 0.4（API リクエストの額は 0）。
    expect(sum(costParts(request({ cacheReadTokens: 2 })))).toBe(0);
    // 書き 5 分 5 × 0.1 相当の端数が並ぶ時: どのAPI リクエストでも、和はAPI リクエストの額。
    const models = ['claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5', 'claude-haiku-5-5'];
    for (let n = 0; n < 800; n += 1) {
      const model = models[n % models.length]!;
      const k = Math.floor(n / models.length);
      const t = request({ model, speed: n % 3 === 0 ? 'fast' : 'standard', inputTokens: k * 17 + 1, outputTokens: k * 3, cacheReadTokens: k * 7919, cacheWrite5mTokens: k * 11, cacheWrite1hTokens: (k * 13) % 997 });
      const parts = costParts(t);
      expect(sum(parts)).toBe(costMicroUsd(t));
      for (const name of COST_PARTS) expect(parts[name]).toBeGreaterThanOrEqual(0);
    }
  });

  test('値段の表に無い model は、みな 0', () => {
    expect(sum(costParts(request({ model: 'claude-unknown-9', inputTokens: 1_000_000 })))).toBe(0);
  });

  test('行は、API リクエストの内訳を足し、足し合わせも内訳を足す', () => {
    const rows = toRows([
      request({ id: 'a', inputTokens: 1_000, cacheReadTokens: 3 }),
      request({ id: 'b', at: '2026-11-27T01:11:00.000Z', outputTokens: 1_000, cacheReadTokens: 3 }),
    ]);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ inputCostMicroUsd: 4_000, outputCostMicroUsd: 20_000, cacheReadCostMicroUsd: 2 });
    expect(COST_PARTS.reduce((n, name) => n + row![name], 0)).toBe(row!.costMicroUsd);
    expect(sumRows([row!, row!])).toMatchObject({ inputCostMicroUsd: 8_000, cacheReadCostMicroUsd: 4, costMicroUsd: 2 * row!.costMicroUsd });
  });

  test('内訳の無い行（castlist 2.3.0 より前に送った行）が混ざると、和にも内訳は無い（NaN にしない）', () => {
    const [row] = toRows([request({ inputTokens: 1_000 })]);
    const old: StoredRow = Object.fromEntries(Object.entries(row!).filter(([k]) => !(COST_PARTS as readonly string[]).includes(k))) as StoredRow;
    const sum = sumRows([row!, old]);
    expect(sum?.costMicroUsd).toBe(2 * row!.costMicroUsd);
    for (const name of COST_PARTS) expect(sum).not.toHaveProperty(name);
    expect(sumRows([row!])).toHaveProperty('inputCostMicroUsd', 4_000);
  });
});

describe('長い入力の割増（castlist 6.4.0 の欄。t-6pqc）', () => {
  test('境は「越えたら」: Haiku 5.5 は 100,000 ちょうどまで割増でなく、100,001 から割増。余分は 5 倍の額 − 1 倍の額', () => {
    const at = request({ model: 'claude-haiku-5-5', inputTokens: 100_000 });
    const over = request({ model: 'claude-haiku-5-5', inputTokens: 100_001 });
    expect(isLongInput(at)).toBe(false);
    expect(longExtraCostMicroUsd(at)).toBe(0);
    expect(isLongInput(over)).toBe(true);
    expect(longExtraCostMicroUsd(over)).toBe(Math.round(5 * 100_001 * 0.1) - Math.round(100_001 * 0.1));
  });

  test('gpt-6.3-astra は 272,000 ちょうどまで割増でなく、272,001 から。余分は欄ごとの Long の値段 − Short の値段（出力も入る）', () => {
    const base = { model: 'gpt-6.3-astra', inputTokens: 100_000, outputTokens: 1_000_000, cacheReadTokens: 100_000, cacheWrite5mTokens: 72_000 };
    expect(isLongInput(request(base))).toBe(false);
    const over = request({ ...base, inputTokens: 100_001 });
    expect(isLongInput(over)).toBe(true);
    const long = Math.round(100_001 * 16 + 1_000_000 * 60 + 100_000 * 0.8 + 72_000 * 20);
    const short = Math.round(100_001 * 8 + 1_000_000 * 40 + 100_000 * 0.4 + 72_000 * 10);
    expect(longExtraCostMicroUsd(over)).toBe(long - short);
    expect(costMicroUsd(over)).toBe(long);
  });

  test('速いリクエストは、同じ速いの倍で比べる（余分に速いの分を混ぜない）', () => {
    const prices: Price[] = [{ model: 'x-long-fast', from: '2026-01-01', input: 1, output: 1, cacheRead: 1, cacheWrite5m: 1, cacheWrite1h: 1, long: { from: 10, input: 3, output: 3, cacheRead: 3, cacheWrite5m: 3, cacheWrite1h: 3 }, fastTimes: 2 }];
    const fast = request({ model: 'x-long-fast', speed: 'fast', inputTokens: 11 });
    // 割増の額は 11 × 3 × 2 = 66、比べる額は 11 × 1 × 2 = 22（速いの倍は両方に掛ける）。
    expect(costMicroUsd(fast, prices)).toBe(66);
    expect(longExtraCostMicroUsd(fast, prices)).toBe(44);
  });

  test('行は、割増の数・余分の額の和・境を持つ。割増の無い model は 0 と 0 で境は無く、値段の表に無い model の行には欄が無い', () => {
    const rows = toRows([
      request({ id: 'a', model: 'claude-haiku-5-5', inputTokens: 50_000 }),
      request({ id: 'b', model: 'claude-haiku-5-5', inputTokens: 150_000 }),
      request({ id: 'c', model: 'claude-haiku-5-5', cacheReadTokens: 200_000, outputTokens: 10 }),
      request({ id: 'd', model: 'claude-opus-5-5', inputTokens: 500_000 }),
      request({ id: 'e', model: 'claude-unknown-9', inputTokens: 500_000 }),
      request({ id: 'f', model: 'gpt-6.3-astra', inputTokens: 200_000 }),
    ]);
    const of = (model: string) => rows.find(r => r.model === model)!;
    const haiku = of('claude-haiku-5-5');
    const extra = [request({ model: 'claude-haiku-5-5', inputTokens: 150_000 }), request({ model: 'claude-haiku-5-5', cacheReadTokens: 200_000, outputTokens: 10 })].map(r => longExtraCostMicroUsd(r)).reduce((a, b) => a + b, 0);
    expect(haiku).toMatchObject({ apiRequestCount: 3, longRequestCount: 2, longExtraCostMicroUsd: extra, longThresholdTokens: 100_000 });
    expect(haiku.longExtraCostMicroUsd).toBeLessThanOrEqual(haiku.costMicroUsd);
    expect(of('claude-opus-5-5')).toMatchObject({ longRequestCount: 0, longExtraCostMicroUsd: 0 });
    expect(of('claude-opus-5-5')).not.toHaveProperty('longThresholdTokens');
    for (const field of ['longRequestCount', 'longExtraCostMicroUsd', 'longThresholdTokens']) expect(of('claude-unknown-9')).not.toHaveProperty(field);
    expect(of('gpt-6.3-astra')).toMatchObject({ longRequestCount: 0, longExtraCostMicroUsd: 0, longThresholdTokens: 272_000 });
  });
});

describe('total input tokens と段', () => {
  test('total input tokens は、入力 + cache の読み + cache の書き', () => {
    expect(totalInputTokensOf(request({ inputTokens: 1, outputTokens: 100, cacheReadTokens: 2, cacheWrite5mTokens: 3, cacheWrite1hTokens: 4 }))).toBe(10);
  });

  test('段は 2.5 万刻みで、100 万以上は最後の段', () => {
    expect(BUCKET_WIDTH).toBe(25_000);
    expect(bucketOf(0)).toBe(0);
    expect(bucketOf(24_999)).toBe(0);
    expect(bucketOf(25_000)).toBe(1);
    expect(bucketOf(199_999)).toBe(7);
    expect(bucketOf(200_000)).toBe(8);
    expect(bucketOf(999_999)).toBe(39);
    expect(bucketOf(1_000_000)).toBe(LAST_BUCKET);
    expect(bucketOf(5_000_000)).toBe(LAST_BUCKET);
  });
});

describe('toRows: 時計の 10 分の枠と種類ごとに 1 行', () => {
  test('同じ 10 分の枠・同じ種類のAPI リクエストは 1 行にまとめ、段ごとの数と額の和が行と合う', () => {
    const rows = toRows([
      request({ id: 'a', at: '2026-11-27T01:12:00.000Z', inputTokens: 10_000, outputTokens: 100 }),
      request({ id: 'b', at: '2026-11-27T01:19:59.999Z', inputTokens: 30_000, cacheReadTokens: 200_000 }),
      request({ id: 'c', at: '2026-11-27T01:10:00.000Z', inputTokens: 20_000 }),
    ]);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({
      fromAt: '2026-11-27T01:10:00.000Z',
      toAt: '2026-11-27T01:19:59.999Z',
      model: 'claude-opus-5-5',
      speed: 'standard',
      serviceTier: 'standard',
      apiRequestCount: 3,
      inputTokens: 60_000,
      outputTokens: 100,
      cacheReadTokens: 200_000,
      peakTotalInputTokens: 230_000,
    });
    expect(row?.agent).toBeUndefined();
    expect(row?.buckets.map(b => [b.bucket, b.apiRequestCount])).toEqual([[0, 2], [9, 1]]);
    expect(row?.buckets.reduce((n, b) => n + b.apiRequestCount, 0)).toBe(row?.apiRequestCount);
    expect(row?.buckets.reduce((n, b) => n + b.costMicroUsd, 0)).toBe(row?.costMicroUsd);
  });

  test('10 分の境をまたぐAPI リクエストは別の行になり、どの行も 1 つの 10 分の枠（UTC）に収まる', () => {
    const rows = toRows([
      request({ id: 'a', at: '2026-11-27T01:09:59.999Z' }),
      request({ id: 'b', at: '2026-11-27T01:10:00.000Z' }),
      request({ id: 'c', at: '2026-11-27T01:50:00.000Z' }),
      request({ id: 'd', at: '2026-11-27T01:05:00.000Z' }),
    ]);
    expect(rows.map(r => [r.fromAt, r.toAt, r.apiRequestCount])).toEqual([
      ['2026-11-27T01:05:00.000Z', '2026-11-27T01:09:59.999Z', 2],
      ['2026-11-27T01:10:00.000Z', '2026-11-27T01:10:00.000Z', 1],
      ['2026-11-27T01:50:00.000Z', '2026-11-27T01:50:00.000Z', 1],
    ]);
    // 枠は、分の十の位まで（`2026-11-27T01:0`）が同じ。枠は時の内に収まるので、castlist の検査（同じ UTC の時）も通る。
    for (const r of rows) expect(r.fromAt.slice(0, 15)).toBe(r.toAt.slice(0, 15));
  });

  test('時の境をまたぐAPI リクエストは別の行になり、どの行も 1 つの時の内に収まる', () => {
    const rows = toRows([
      request({ id: 'a', at: '2026-11-27T01:59:59.999Z' }),
      request({ id: 'b', at: '2026-11-27T02:00:00.000Z' }),
    ]);
    expect(rows.map(r => [r.fromAt, r.toAt])).toEqual([
      ['2026-11-27T01:59:59.999Z', '2026-11-27T01:59:59.999Z'],
      ['2026-11-27T02:00:00.000Z', '2026-11-27T02:00:00.000Z'],
    ]);
    for (const r of rows) expect(r.fromAt.slice(0, 13)).toBe(r.toAt.slice(0, 13));
  });

  test('model・agent type・speed・service tier が違えば、別の行', () => {
    const rows = toRows([
      request({ id: 'a' }),
      request({ id: 'b', model: 'claude-fable-5-2' }),
      request({ id: 'c', agent: 'Explore' }),
      request({ id: 'd', speed: 'fast' }),
      request({ id: 'e', serviceTier: 'priority' }),
      request({ id: 'f' }),
    ]);
    expect(rows).toHaveLength(5);
    expect(rows.reduce((n, r) => n + r.apiRequestCount, 0)).toBe(6);
    expect(rows.filter(r => r.agent === 'Explore')).toHaveLength(1);
  });

  test('並びは、API リクエストの順に依らない', () => {
    const a = request({ id: 'a', at: '2026-11-27T01:30:00.000Z' });
    const b = request({ id: 'b', at: '2026-11-27T01:35:00.000Z' });
    const c = request({ id: 'c', at: '2026-11-27T03:00:00.000Z', model: 'claude-fable-5-2' });
    expect(toRows([a, b, c])).toEqual(toRows([c, b, a]));
    expect(toRows([a, b])).toHaveLength(1);
  });

  test('API リクエストが無ければ、行も無い', () => {
    expect(toRows([])).toEqual([]);
  });
});

describe('sumRows: 読む側の決まり', () => {
  test('長い入力の割増は、みな持つ時だけ足し、境はみな同じ時だけ残す（前の行・値段の表に無い model の行が混ざれば無い）', () => {
    const [haiku] = toRows([request({ model: 'claude-haiku-5-5', inputTokens: 150_000 })]);
    const [opus] = toRows([request({ inputTokens: 1_000 })]);
    const [unknown] = toRows([request({ model: 'claude-unknown-9', inputTokens: 1_000 })]);
    expect(sumRows([haiku!, haiku!])).toMatchObject({ longRequestCount: 2, longExtraCostMicroUsd: 2 * haiku!.longExtraCostMicroUsd!, longThresholdTokens: 100_000 });
    const mixed = sumRows([haiku!, opus!]);
    expect(mixed).toMatchObject({ longRequestCount: 1, longExtraCostMicroUsd: haiku!.longExtraCostMicroUsd });
    expect(mixed).not.toHaveProperty('longThresholdTokens');
    for (const field of ['longRequestCount', 'longExtraCostMicroUsd', 'longThresholdTokens']) expect(sumRows([haiku!, unknown!])).not.toHaveProperty(field);
  });

  test('同じ 10 分の枠を 2 回に分けて送った行は、数を足し、いちばん長い値は大きい方を取る', () => {
    const requests = [
      request({ id: 'a', at: '2026-11-27T01:05:00.000Z', inputTokens: 300_000, outputTokens: 10 }),
      request({ id: 'b', at: '2026-11-27T01:07:00.000Z', inputTokens: 10_000 }),
      request({ id: 'c', at: '2026-11-27T01:09:00.000Z', inputTokens: 12_000, cacheWrite1hTokens: 5 }),
    ];
    const whole = toRows(requests);
    const parts = [...toRows(requests.slice(0, 2)), ...toRows(requests.slice(2))];
    expect(parts).toHaveLength(2);
    const { model, speed, serviceTier, ...rest } = whole[0] as NonNullable<typeof whole[0]>;
    expect([model, speed, serviceTier]).toEqual(['claude-opus-5-5', 'standard', 'standard']);
    expect(sumRows(parts)).toEqual(rest);
    expect(sumRows(parts)?.peakTotalInputTokens).toBe(300_000);
  });

  test('和は、行の切り方に依らない（10 分の枠ごとの行を足すと、API リクエストをみな足した数になる）', () => {
    const requests = [
      request({ id: 'a', at: '2026-11-27T01:05:00.000Z', inputTokens: 300_000, outputTokens: 10 }),
      request({ id: 'b', at: '2026-11-27T01:20:00.000Z', inputTokens: 10_000 }),
      request({ id: 'c', at: '2026-11-27T01:40:00.000Z', inputTokens: 12_000, cacheWrite1hTokens: 5 }),
    ];
    const rows = toRows(requests);
    expect(rows).toHaveLength(3);
    expect(sumRows(rows)).toMatchObject({
      fromAt: '2026-11-27T01:05:00.000Z',
      toAt: '2026-11-27T01:40:00.000Z',
      apiRequestCount: 3,
      inputTokens: 322_000,
      outputTokens: 10,
      cacheWrite1hTokens: 5,
      peakTotalInputTokens: 300_000,
      costMicroUsd: rows.reduce((n, r) => n + r.costMicroUsd, 0),
    });
  });

  test('行が無ければ undefined', () => {
    expect(sumRows([])).toBeUndefined();
  });
});

describe('withNewNames: 前の名の行を新しい名にする（t-m4kv）', () => {
  test('前の名だけの行は、新しい名にして前の名を除く', () => {
    expect(withNewNames({ model: 'm', turns: 3, maxContext: 9, buckets: [{ bucket: 0, turns: 3, costMicroUsd: 1 }] }))
      .toEqual({ model: 'm', apiRequestCount: 3, peakTotalInputTokens: 9, buckets: [{ bucket: 0, apiRequestCount: 3, costMicroUsd: 1 }] });
  });
  test('両方を持つ行（castlist 2.5.0 の答え）は、新しい名の値を使う', () => {
    expect(withNewNames({ turns: 3, apiRequestCount: 3, maxContext: 9, peakTotalInputTokens: 9, buckets: [{ bucket: 1, turns: 3, apiRequestCount: 3, costMicroUsd: 1 }] }))
      .toEqual({ apiRequestCount: 3, peakTotalInputTokens: 9, buckets: [{ bucket: 1, apiRequestCount: 3, costMicroUsd: 1 }] });
  });
  test('新しい名だけの行（castlist 3.0.0 の答え）は、そのまま', () => {
    const row = { apiRequestCount: 2, peakTotalInputTokens: 5, buckets: [{ bucket: 0, apiRequestCount: 2, costMicroUsd: 0 }] };
    expect(withNewNames(row)).toEqual(row);
  });
});
