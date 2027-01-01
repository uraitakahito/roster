// セッション（Claude Code か Codex CLI の会話 1 つ）の「トークンの使用量」を、会話の記録（Claude Code の写し・Codex CLI の rollout。JSONL）から数える、純な関数（Codex CLI の会話の記録を読むのは codex-usage.ts）。
//
// castlist の数の表（PutUsage）へ送る行を作る。1 行は、セッション 1 つの、時計の 10 分の枠（UTC。{@link SLOT_CHARS}）の内の、同じ種類の API リクエストのまとめ。
// 枠は UTC の時の内に収まる（castlist が受けるのは、区間が同じ UTC の時の内の行）。読む側（画面のサーバー）は、この枠で 10 分ごとの額を出す。
// 「同じ種類」は、model・effort・main か subagent か（subagent ならその種類）・速さの種類（speed）・service tier が同じ物。
//
// ここは file も castlist も触らない（読むのは渡された行の字だけ）。読んで送るのは、取り込みの側。
// 会話の字・命令の出力・path は読まない（使うのは、時刻・model・effort・usage の数・応答の id・圧縮の印だけ）。

/**
 * 行をまとめる枠の鍵にする、API リクエストの時刻（`2026-11-27T01:05:00.000Z` の形）の頭の長さ。分の十の位まで（`2026-11-27T01:0`）なので、枠は UTC の 10 分。
 * roster の PR #302 より前は時まで（13 字。1 時間の枠）だった。castlist の行は書き替えられないので、その前の行は 1 時間の枠のまま残る。
 */
export const SLOT_CHARS = '2026-11-27T01:0'.length;

/** total input tokens の段の幅（トークン）。castlist の数の表の決まりと揃える。 */
export const BUCKET_WIDTH = 25_000;
/** いちばん上の段の番号（1,000,000 以上は全てここ）。 */
export const LAST_BUCKET = 40;

/** API リクエスト 1 つ（応答 1 つ）の数。写しの `assistant` の行の `message.usage` から読む。 */
export interface ApiRequest {
  /** 応答の id（`message.id`）。同じ応答は、写しの中で何行にも分かれるので、これで 1 つにする。 */
  id: string
  /** API リクエストの時刻（UTC に揃えた ISO の字。`2026-11-27T01:00:00.000Z` の形）。 */
  at: string
  model: string
  /** その API リクエストの effort（`high` など。castlist の名の形に合う時だけ。{@link effortOf}）。分からなければ無い。 */
  effort?: string
  /** agent type。main の API リクエストなら無い。 */
  agent?: string
  speed: string
  serviceTier: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWrite5mTokens: number
  cacheWrite1hTokens: number
  /** web の検索と取得の回数（`usage.server_tool_use`）。回数で値段が付く物で、額には入れていない（数だけ残す）。 */
  webSearchRequests: number
  webFetchRequests: number
}

/** 圧縮 1 回。写しの圧縮の印（`compact_boundary`）の欄をそのまま持つ（見立ては足さない）。 */
export interface Compaction {
  at: string
  /** 自動（`auto`）か、人が打った（`manual`）か。 */
  trigger?: string
  preTokens?: number
  postTokens?: number
}

/** 写しを読んだ結果。ids は、読んだ応答の id（出てきた順）。次の読みが、読みの切れ目をまたいだ同じ応答を除くのに使う。 */
export interface Reading {
  requests: ApiRequest[]
  compactions: Compaction[]
  ids: string[]
}

/** total input tokens の段 1 つ（castlist の `buckets` の要素）。 */
export interface Bucket {
  bucket: number
  apiRequestCount: number
  costMicroUsd: number
}

/** castlist の数の表の 1 行（送り手の id・セッション・送った時刻は、取り込みの側が付ける）。 */
export interface UsageRow {
  fromAt: string
  toAt: string
  model: string
  /** まとめた API リクエストの effort。分からなければ無い（castlist 6.1.0 より前のバージョンの roster が控えた行にも無い）。 */
  effort?: string
  agent?: string
  speed: string
  serviceTier: string
  apiRequestCount: number
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWrite5mTokens: number
  cacheWrite1hTokens: number
  webSearchRequests: number
  webFetchRequests: number
  costMicroUsd: number
  /** 額の内訳（{@link CostParts}。5 つの和は costMicroUsd）。 */
  inputCostMicroUsd: number
  outputCostMicroUsd: number
  cacheReadCostMicroUsd: number
  cacheWrite5mCostMicroUsd: number
  cacheWrite1hCostMicroUsd: number
  peakTotalInputTokens: number
  buckets: Bucket[]
  /**
   * 長い入力の割増（castlist 6.4.0 から。t-6pqc）: 長い入力の値段で数えた API リクエストの数と、割増で余分になった額
   * （{@link longExtraCostMicroUsd} の和）。値段の表に在る model の行だけに在り（割増の無い model は 0 と 0）、表に無い model の行には無い
   * （境が在るかも分からないので、「分からない」を欄無しで表す）。前のバージョンの roster が控えた行にも無い。
   */
  longRequestCount?: number
  longExtraCostMicroUsd?: number
  /** その model の長い入力の境（値段の表の long.from）。境の在る model の行だけ。 */
  longThresholdTokens?: number
}

/** トークンの 5 つの欄の値段（100 万トークンあたりのドル）。 */
export interface Rates {
  input: number
  output: number
  cacheRead: number
  cacheWrite5m: number
  cacheWrite1h: number
}

/**
 * model 1 つの値段（100 万トークンあたりのドル）。from は、この値段が効き始める日（ISO の日付。UTC）。
 * long は長い入力の値段: total input tokens（{@link totalInputTokensOf}）が long.from を越える API リクエストは、5 つの欄のどれも long の値段で数える
 * （Haiku 5.5 はどの欄も 5 倍。gpt-6.3-astra は入力・cache が 2 倍で出力が 1.5 倍と、欄で倍が違うので、倍でなく値段で持つ）。
 * 速い API リクエスト（`speed` が `fast`）は、どの数にも fastTimes を掛ける（無ければ 1 倍。長い入力の値段にも掛ける）。
 */
export interface Price extends Rates {
  /** model の名の頭（`claude-opus-5-5` など。日付の付いた名にも当たる）。 */
  model: string
  from: string
  long?: Rates & { from: number }
  fastTimes?: number
}

/**
 * 値段の表。値段が替わったら、前の行は消さずに、新しい from の行を足す（前の日の額が変わらないように）。
 * 入力と出力と cache の読みは、Anthropic の値段の表（2026-11 の時点。Opus 5.6 と Sonnet 5.6 は 2026-12-24 に https://platform.claude.com/docs/en/about-claude/pricing で読んだ）。
 * cache の書きは、入力の 1.25 倍（5 分）と 2 倍（1 時間）。
 * Codex CLI の model（gpt-6.3-astra）は、OpenAI の API の値段の表（Standard。2026-12-24 に https://developers.openai.com/api/docs/pricing で読んだ）。
 * - 入力 272,000 トークン（cached を含む）までは Short、越える API リクエストは、どの欄も Long の値段（"Above 272,000 input tokens, Long rates apply to all input and output tokens in that request."）。
 * - cache の書きは 30 分（$10）と 12 時間（$20）。Codex の読み手（codex-usage.ts）は書きを 5 分の欄（cacheWrite5m）にだけ入れ、rollout から 12 時間の書きを見分けられないので、5 分の欄に 30 分の値段を当てる。
 * - rollout に Fast・Batch の区分の欄が無いので、Standard の値段を当てる（Codex の読み手は speed も service tier も standard で送る）。
 * 速い API リクエストは、Opus 5.6・Opus 5.5・Fable 5.2 が 2 倍（入力と出力の値段の表。cache の分にも同じ倍を掛ける見立て）。
 * 表に無い model のリクエストは額を 0 で送るので、取り込みが TPM メンバーの側の片付けで台帳に知らせる（commands/usage.ts の tellUnpriced。Claude Code と Codex CLI のどちらの会話も）。
 * web の検索の値段（回数で付く）と、Claude Code が裏で送る API リクエスト（写しに出ない）は入らないので、Claude Code 自身の額より少し小さく出る。
 * 定額の契約で払う額ではなく、使った量を API の値段に直した目安。
 */
export const PRICES: readonly Price[] = [
  { model: 'claude-fable-5-2', from: '2026-01-01', input: 8, output: 40, cacheRead: 0.2, cacheWrite5m: 10, cacheWrite1h: 16, fastTimes: 2 },
  { model: 'claude-opus-5-6', from: '2026-01-01', input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8, fastTimes: 2 },
  { model: 'claude-opus-5-5', from: '2026-01-01', input: 4, output: 20, cacheRead: 0.2, cacheWrite5m: 5, cacheWrite1h: 8, fastTimes: 2 },
  { model: 'claude-sonnet-5-6', from: '2026-01-01', input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 },
  { model: 'claude-sonnet-5-5', from: '2026-01-01', input: 2, output: 10, cacheRead: 0.1, cacheWrite5m: 2.5, cacheWrite1h: 4 },
  { model: 'claude-haiku-5-5', from: '2026-01-01', input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite5m: 0.125, cacheWrite1h: 0.2, long: { from: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite5m: 0.625, cacheWrite1h: 1 } },
  { model: 'gpt-6.3-astra', from: '2026-01-01', input: 8, output: 40, cacheRead: 0.4, cacheWrite5m: 10, cacheWrite1h: 20, long: { from: 272_000, input: 16, output: 60, cacheRead: 0.8, cacheWrite5m: 20, cacheWrite1h: 40 } },
];

/** その model の、その時刻（UTC の日付）に効いている値段。表に無い model は undefined（額は 0 で数え、トークンの数は残す。{@link unpricedModels} で知らせる）。 */
export function priceOf(model: string, at: string, prices: readonly Price[] = PRICES): Price | undefined {
  const day = at.slice(0, 10);
  return prices
    .filter(p => model.startsWith(p.model) && p.from <= day)
    .sort((a, b) => b.model.length - a.model.length || (a.from < b.from ? 1 : -1))[0];
}

/** API リクエストの total input tokens（そのリクエストで model に送ったトークン）: 入力 + cache の読み + cache の書き。 */
export function totalInputTokensOf(request: ApiRequest): number {
  return request.inputTokens + request.cacheReadTokens + request.cacheWrite5mTokens + request.cacheWrite1hTokens;
}

/** API リクエストの額（100 万分の 1 ドルの整数）。リクエストごとに丸めるので、行の額は、リクエストの額の和にぴったり合う。 */
export function costMicroUsd(request: ApiRequest, prices: readonly Price[] = PRICES): number {
  const exact = exactParts(request, prices);
  return exact === undefined ? 0 : Math.round(exact.reduce((a, b) => a + b, 0));
}

/** API リクエストが、長い入力の値段で数えるリクエストか（total input tokens が値段の表の long.from を越える）。表に無い model・境の無い model は false。 */
export function isLongInput(request: ApiRequest, prices: readonly Price[] = PRICES): boolean {
  const p = priceOf(request.model, request.at, prices);
  return p?.long !== undefined && totalInputTokensOf(request) > p.long.from;
}

/**
 * 長い入力の割増で余分になった額（100 万分の 1 ドルの整数）: {@link costMicroUsd}（割増の値段）から、同じリクエストを長い入力でない値段・
 * 同じ速いの倍で数えた額（丸めた物）を引いた物。長い入力の分だけで、速いの倍の分は入らない。長い入力でないリクエストは 0。
 * どの欄も長い入力の値段が高いので、0 以上で、リクエストの額を越えない。
 */
export function longExtraCostMicroUsd(request: ApiRequest, prices: readonly Price[] = PRICES): number {
  if (!isLongInput(request, prices)) return 0;
  const short = exactParts(request, prices, { short: true });
  return costMicroUsd(request, prices) - Math.round(short!.reduce((a, b) => a + b, 0));
}

/**
 * API リクエストの 5 つの欄の額（100 万分の 1 ドルの小数。{@link COST_PARTS} の順）。割増（長い入力の値段・速いリクエストの倍）を当てた後の物。
 * short なら、長い入力の値段を当てない（速いの倍は当てる。{@link longExtraCostMicroUsd} の比べ）。値段の表に無い model は undefined。
 */
function exactParts(request: ApiRequest, prices: readonly Price[], { short = false }: { short?: boolean } = {}): number[] | undefined {
  const p = priceOf(request.model, request.at, prices);
  if (p === undefined) return undefined;
  const rates: Rates = !short && p.long !== undefined && totalInputTokensOf(request) > p.long.from ? p.long : p;
  const times = request.speed === 'fast' ? p.fastTimes ?? 1 : 1;
  // 値段は「100 万トークンあたりのドル」なので、トークン × 値段が、そのまま 100 万分の 1 ドル。
  return [
    request.inputTokens * rates.input,
    request.outputTokens * rates.output,
    request.cacheReadTokens * rates.cacheRead,
    request.cacheWrite5mTokens * rates.cacheWrite5m,
    request.cacheWrite1hTokens * rates.cacheWrite1h,
  ].map(x => x * times);
}

/** castlist から読んだ行。額の内訳は、castlist 2.3.0 より前に送った行には無い。 */
export type StoredRow = Omit<UsageRow, typeof COST_PARTS[number]> & Partial<CostParts>;

/** 額の内訳の欄の名（castlist の PutUsage の名。トークンの 5 つの欄と対）。 */
export const COST_PARTS = ['inputCostMicroUsd', 'outputCostMicroUsd', 'cacheReadCostMicroUsd', 'cacheWrite5mCostMicroUsd', 'cacheWrite1hCostMicroUsd'] as const;

/** API リクエストの額の内訳（100 万分の 1 ドルの整数）。 */
export type CostParts = Record<typeof COST_PARTS[number], number>;

/**
 * API リクエストの額の内訳。割増（長い入力・速いリクエスト）を掛けた後の 5 つの小数の額を、切り捨ててから、端数の大きい順（同じなら {@link COST_PARTS} の順）に
 * 1 ずつ足し、5 つの和を {@link costMicroUsd}（リクエストの額を丸めた物）にぴったり合わせる。合計の額は、内訳を足す前と替わらない。
 * 値段の表に無い model のリクエストは、全て 0。
 */
export function costParts(request: ApiRequest, prices: readonly Price[] = PRICES): CostParts {
  const parts: CostParts = { inputCostMicroUsd: 0, outputCostMicroUsd: 0, cacheReadCostMicroUsd: 0, cacheWrite5mCostMicroUsd: 0, cacheWrite1hCostMicroUsd: 0 };
  const exact = exactParts(request, prices);
  if (exact === undefined) return parts;
  const floors = exact.map(Math.floor);
  let left = costMicroUsd(request, prices) - floors.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => i).sort((a, b) => (exact[b]! - floors[b]!) - (exact[a]! - floors[a]!) || a - b);
  for (const i of order) {
    if (left <= 0) break;
    floors[i]! += 1;
    left -= 1;
  }
  COST_PARTS.forEach((name, i) => {
    parts[name] = floors[i]!;
  });
  return parts;
}

/** 値段の表に無い model の名（重なりを除き、名の順）。額を 0 で数えた API リクエストが在ることを、呼ぶ側が黙らずに知らせるため。 */
export function unpricedModels(requests: readonly ApiRequest[], prices: readonly Price[] = PRICES): string[] {
  return [...new Set(requests.filter(t => priceOf(t.model, t.at, prices) === undefined).map(t => t.model))].sort();
}

/** total input tokens の段の番号（0〜{@link LAST_BUCKET}）。 */
export function bucketOf(totalInputTokens: number): number {
  return Math.min(LAST_BUCKET, Math.floor(totalInputTokens / BUCKET_WIDTH));
}

/** castlist が受ける名の形（英小文字・数字・`-`・`.` で 64 字まで。castlist の定義の Name）。 */
const NAME = /^[a-z0-9.-]{1,64}$/;

/**
 * 記録の effort の字。castlist の名の形に合う字ならその字、そのほか（無い・字でない・形が違う）は undefined。
 * 形の違う字を送ると、castlist が行ごと 400 で断るので、effort だけを外して行は送る。
 */
export function effortOf(value: unknown): string | undefined {
  return typeof value === 'string' && NAME.test(value) ? value : undefined;
}

/** 数の欄を、0 以上の整数にする（数でない・負の値は 0）。 */
export function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 時刻の字を UTC の ISO の字に揃える。字でない・読めない時刻は undefined。 */
export function utc(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const time = Date.parse(value);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function word(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

/** 写しの 1 行を読んだ物: API リクエストか、圧縮の印。どちらでもない行は undefined（{@link parseLine}）。 */
export type Parsed = { kind: 'request', request: ApiRequest } | { kind: 'compaction', compaction: Compaction };

/**
 * 写しの 1 行（JSONL の 1 行）を読む。決まりは {@link readRequests} と同じ（同じ応答の 2 行目を除くのは呼ぶ側）。
 * API リクエストでも圧縮の印でもない行・JSON でない行・形の違う行・時刻の読めない行は undefined。
 */
export function parseLine(line: string, agent?: string): Parsed | undefined {
  if (line.trim() === '') return undefined;
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(line) as Record<string, unknown>;
  }
  catch {
    return undefined;
  }
  if (entry === null || typeof entry !== 'object') return undefined;
  const at = utc(entry.timestamp);
  if (at === undefined) return undefined;
  if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
    const meta = (entry.compactMetadata ?? {}) as Record<string, unknown>;
    return {
      kind: 'compaction',
      compaction: {
        at,
        ...(typeof meta.trigger === 'string' ? { trigger: meta.trigger } : {}),
        ...(typeof meta.preTokens === 'number' ? { preTokens: meta.preTokens } : {}),
        ...(typeof meta.postTokens === 'number' ? { postTokens: meta.postTokens } : {}),
      },
    };
  }
  if (entry.type !== 'assistant') return undefined;
  const message = (entry.message ?? {}) as Record<string, unknown>;
  const { id, model, usage } = message;
  if (typeof id !== 'string' || typeof model !== 'string' || !model.startsWith('claude-') || usage === null || typeof usage !== 'object') return undefined;
  const u = usage as Record<string, unknown>;
  // effort は行の上の段の `effort`（Claude Code 2.x の写しの形。subagent の写しも同じ）。
  const effort = effortOf(entry.effort);
  const split = (u.cache_creation ?? {}) as Record<string, unknown>;
  const tools = (u.server_tool_use ?? {}) as Record<string, unknown>;
  const written = count(u.cache_creation_input_tokens);
  // 書きの分けが無い（古い形の）行は、全て 5 分の書きとして数える。分けの和が合わない時も、1 時間の分を信じて残りを 5 分に。
  const hour = Math.min(written, count(split.ephemeral_1h_input_tokens));
  return {
    kind: 'request',
    request: {
      id,
      at,
      model,
      ...(effort === undefined ? {} : { effort }),
      ...(agent === undefined ? {} : { agent }),
      speed: word(u.speed, 'standard'),
      serviceTier: word(u.service_tier, 'standard'),
      inputTokens: count(u.input_tokens),
      outputTokens: count(u.output_tokens),
      cacheReadTokens: count(u.cache_read_input_tokens),
      cacheWrite5mTokens: written - hour,
      cacheWrite1hTokens: hour,
      webSearchRequests: count(tools.web_search_requests),
      webFetchRequests: count(tools.web_fetch_requests),
    },
  };
}

/**
 * 写しの行（JSONL の 1 行ずつ）から、API リクエストと圧縮を読む。
 * - API リクエストは `type` が `assistant` で、`message.model` が `claude-` で始まり、`message.id` と `message.usage` の在る行（Claude Code が自分で足す `<synthetic>` の行は数えない）。
 *   effort は、同じ行の上の段の `effort`（{@link effortOf}。無い行は effort なし）。
 * - 同じ応答（同じ `message.id`）は、間に別の行を挟んで何行にも分かれる。どの行の usage も同じ値なので、初めの 1 行だけを数える。
 * - skip は、前に数えた応答の id。読みを 2 回に分けた時に、切れ目をまたいだ応答を 2 度数えないためと、
 *   同じセッションの、ほかの写し（resume・fork で写された行を持つ file）で数えた応答を 2 度数えないため。応答の id は応答ごとに 1 つなので、写しの形に依らずに除ける。
 * - 時刻は UTC の字に揃える。読めない時刻の行は飛ばす。
 * - JSON でない行・形の違う行は飛ばす（写しの形は Claude Code のバージョンで変わる）。
 */
export function readRequests(lines: Iterable<string>, options: { agent?: string, skip?: ReadonlySet<string> } = {}): Reading {
  const seen = new Set<string>(options.skip ?? []);
  const reading: Reading = { requests: [], compactions: [], ids: [] };
  for (const line of lines) {
    const parsed = parseLine(line, options.agent);
    if (parsed === undefined) continue;
    if (parsed.kind === 'compaction') {
      reading.compactions.push(parsed.compaction);
      continue;
    }
    const { request } = parsed;
    if (seen.has(request.id)) continue;
    seen.add(request.id);
    reading.ids.push(request.id);
    reading.requests.push(request);
  }
  return reading;
}

/**
 * API リクエストを、castlist の数の行にまとめる: 時計の 10 分の枠（UTC。{@link SLOT_CHARS}）と種類（model・effort・agent type・speed・service tier）ごとに 1 行。
 * effort の無いリクエストは、effort の在るリクエストと別の行にし、行にも effort を付けない。
 * 行の区間（fromAt〜toAt）は、まとめたリクエストの初めと終わりの時刻で、1 つの枠の内に収まる。行は、枠 → 種類の順（同じ入力なら、いつも同じ並び。送り直しの時に、同じ id に同じ本文を当てるため）。
 */
export function toRows(requests: readonly ApiRequest[], prices: readonly Price[] = PRICES): UsageRow[] {
  const groups = new Map<string, { row: UsageRow, buckets: Map<number, Bucket> }>();
  for (const request of requests) {
    const { at } = request;
    const key = [at.slice(0, SLOT_CHARS), request.model, request.effort ?? '', request.agent ?? '', request.speed, request.serviceTier].join('\u0000');
    let group = groups.get(key);
    if (group === undefined) {
      // 行の区間は同じ UTC の日の内なので、行の初めのリクエストの値段が、行のどのリクエストにも効く（priceOf は日で引く）。
      const price = priceOf(request.model, at, prices);
      group = {
        row: {
          fromAt: at,
          toAt: at,
          model: request.model,
          ...(request.effort === undefined ? {} : { effort: request.effort }),
          ...(request.agent === undefined ? {} : { agent: request.agent }),
          speed: request.speed,
          serviceTier: request.serviceTier,
          apiRequestCount: 0,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWrite5mTokens: 0,
          cacheWrite1hTokens: 0,
          webSearchRequests: 0,
          webFetchRequests: 0,
          costMicroUsd: 0,
          inputCostMicroUsd: 0,
          outputCostMicroUsd: 0,
          cacheReadCostMicroUsd: 0,
          cacheWrite5mCostMicroUsd: 0,
          cacheWrite1hCostMicroUsd: 0,
          peakTotalInputTokens: 0,
          buckets: [],
          ...(price === undefined ? {} : { longRequestCount: 0, longExtraCostMicroUsd: 0 }),
          ...(price?.long === undefined ? {} : { longThresholdTokens: price.long.from }),
        },
        buckets: new Map(),
      };
      groups.set(key, group);
    }
    const { row } = group;
    const cost = costMicroUsd(request, prices);
    const total = totalInputTokensOf(request);
    if (at < row.fromAt) row.fromAt = at;
    if (at > row.toAt) row.toAt = at;
    row.apiRequestCount += 1;
    row.inputTokens += request.inputTokens;
    row.outputTokens += request.outputTokens;
    row.cacheReadTokens += request.cacheReadTokens;
    row.cacheWrite5mTokens += request.cacheWrite5mTokens;
    row.cacheWrite1hTokens += request.cacheWrite1hTokens;
    row.webSearchRequests += request.webSearchRequests;
    row.webFetchRequests += request.webFetchRequests;
    row.costMicroUsd += cost;
    const parts = costParts(request, prices);
    for (const name of COST_PARTS) row[name] += parts[name];
    row.peakTotalInputTokens = Math.max(row.peakTotalInputTokens, total);
    if (row.longRequestCount !== undefined && isLongInput(request, prices)) {
      row.longRequestCount += 1;
      row.longExtraCostMicroUsd! += longExtraCostMicroUsd(request, prices);
    }
    const n = bucketOf(total);
    const bucket = group.buckets.get(n) ?? { bucket: n, apiRequestCount: 0, costMicroUsd: 0 };
    bucket.apiRequestCount += 1;
    bucket.costMicroUsd += cost;
    group.buckets.set(n, bucket);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, { row, buckets }]) => ({ ...row, buckets: [...buckets.values()].sort((a, b) => a.bucket - b.bucket) }));
}

/**
 * 同じセッションの行を足し合わせる時の決まり（castlist の数の表を読む側の決まり）: 数は足し、いちばん長い値は大きい方を取り、段は番号ごとに足す。
 * 区間は、いちばん早い始めと、いちばん遅い終わり。種類（model など）は見ない（呼ぶ側が、足したい行だけを渡す）。行が無ければ undefined。
 * 額の内訳は、全て内訳を持つ時だけ足す（castlist 2.3.0 より前に送った行は持たない。1 つでも無ければ、和にも内訳は無い）。
 * 長い入力の割増の数と余分の額も、全て持つ時だけ足し、境は、全て同じ境を持つ時だけ残す（castlist 6.4.0 より前の行・値段の表に無い model の行は持たない）。
 * 割増の足し方は castlist の docs（api.md）の読む側の決まりの写しで、今は読む所が無い（突き合わせ（usage-check）は数と額だけを比べる。t-6pqc）。
 */
export function sumRows(rows: readonly StoredRow[]): (Omit<StoredRow, 'model' | 'effort' | 'agent' | 'speed' | 'serviceTier'>) | undefined {
  const [first] = rows;
  if (first === undefined) return undefined;
  const buckets = new Map<number, Bucket>();
  const total = {
    fromAt: first.fromAt,
    toAt: first.toAt,
    apiRequestCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    webSearchRequests: 0,
    webFetchRequests: 0,
    costMicroUsd: 0,
    peakTotalInputTokens: 0,
  };
  const parts: CostParts = { inputCostMicroUsd: 0, outputCostMicroUsd: 0, cacheReadCostMicroUsd: 0, cacheWrite5mCostMicroUsd: 0, cacheWrite1hCostMicroUsd: 0 };
  let split = true;
  // 長い入力の割増も、全て持つ時だけ足す（前の行・値段の表に無い model の行は持たない）。境は、全て同じ境を持つ時だけ残す。
  const long = { longRequestCount: 0, longExtraCostMicroUsd: 0 };
  let counted = true;
  const thresholds = new Set(rows.map(r => r.longThresholdTokens));
  for (const row of rows) {
    if (row.fromAt < total.fromAt) total.fromAt = row.fromAt;
    if (row.toAt > total.toAt) total.toAt = row.toAt;
    total.apiRequestCount += row.apiRequestCount;
    total.inputTokens += row.inputTokens;
    total.outputTokens += row.outputTokens;
    total.cacheReadTokens += row.cacheReadTokens;
    total.cacheWrite5mTokens += row.cacheWrite5mTokens;
    total.cacheWrite1hTokens += row.cacheWrite1hTokens;
    total.webSearchRequests += row.webSearchRequests;
    total.webFetchRequests += row.webFetchRequests;
    total.costMicroUsd += row.costMicroUsd;
    for (const name of COST_PARTS) {
      const part = row[name];
      if (part === undefined) split = false;
      else parts[name] += part;
    }
    if (row.longRequestCount === undefined || row.longExtraCostMicroUsd === undefined) counted = false;
    else {
      long.longRequestCount += row.longRequestCount;
      long.longExtraCostMicroUsd += row.longExtraCostMicroUsd;
    }
    total.peakTotalInputTokens = Math.max(total.peakTotalInputTokens, row.peakTotalInputTokens);
    for (const b of row.buckets) {
      const sum = buckets.get(b.bucket) ?? { bucket: b.bucket, apiRequestCount: 0, costMicroUsd: 0 };
      sum.apiRequestCount += b.apiRequestCount;
      sum.costMicroUsd += b.costMicroUsd;
      buckets.set(b.bucket, sum);
    }
  }
  const [threshold] = thresholds;
  return {
    ...total,
    ...(split ? parts : {}),
    buckets: [...buckets.values()].sort((a, b) => a.bucket - b.bucket),
    ...(counted ? long : {}),
    ...(counted && thresholds.size === 1 && threshold !== undefined ? { longThresholdTokens: threshold } : {}),
  };
}

/**
 * 前の名（castlist 2.5.0 より前の `turns`・`maxContext`・段の `turns`）の行を、新しい名（`apiRequestCount`・`peakTotalInputTokens`・段の
 * `apiRequestCount`）の行にする。新しい名が在れば、それを使う。前の名は除く。
 * 使い所は 2 つ: 更新の前に前の名で控えた送る行（状態の folder の pending）と、castlist から読んだ行（2.5.0 の答えは両方を持ち、3.0.0 は新しい名だけ）。
 * castlist が前の名を外した後も、前の形の控えが残りうるので、この読み替えは残す（t-m4kv）。
 */
export function withNewNames<T extends object>(row: T): T {
  const { turns, maxContext, buckets, ...rest } = row as T & { turns?: number, maxContext?: number, buckets?: (Partial<Bucket> & { turns?: number })[] };
  const r = rest as Record<string, unknown>;
  return {
    ...rest,
    ...(r.apiRequestCount === undefined && turns !== undefined ? { apiRequestCount: turns } : {}),
    ...(r.peakTotalInputTokens === undefined && maxContext !== undefined ? { peakTotalInputTokens: maxContext } : {}),
    ...(buckets === undefined
      ? {}
      : { buckets: buckets.map(({ turns: n, ...b }) => ({ ...b, ...(b.apiRequestCount === undefined && n !== undefined ? { apiRequestCount: n } : {}) })) }),
  } as T;
}
