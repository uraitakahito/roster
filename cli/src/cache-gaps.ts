// セッションの API リクエストの「リクエストの間隔と cache（request interval）」を、session の記録（写し。JSONL）から数える、純な関数（AI-75）。
// file・型・欄の名（cache-gaps.ts・GapRow・gapMs）は、roster の控えの名と揃えて castlist 4.0.0 の改名の前の名のまま残す（t-wbzy の plan-4 の 4.）。
//
// castlist のリクエストの間隔と cache の表（PutRequestInterval。castlist 4.0.0 から。3.2.0〜3.3 は PutCacheGap）へ送る行を作る。1 行は、セッション 1 つの、API リクエスト 1 つ:
// 同じ写し（本会話の file か、subagent の file 1 つ）の中の、同じ model の 1 つ前のリクエストからの間隔と、prompt cache を読めたか。
// - 間隔: cache は model ごとなので、すぐ前のリクエストが別の model でも、同じ model のもっと前のリクエストから間隔を取る。
// - 文脈の大きさ: 1 つ前のリクエストの 読み + 書き（5 分・1 時間）のトークン。
// - 外れ: 文脈の大きさが {@link MISS_CONTEXT_TOKENS} より大きく、このリクエストで読めたのがその半分より少ない。ほかは当たり。
// - 圧縮の後: 1 つ前のリクエストとの間に、写しの圧縮の印（compact_boundary）が在る。
// - 書きの額: このリクエストの書きのトークン × 値段（usage.ts の値段の表で、5 分と 1 時間を分けて数える。当たりの行にも入れる）。
// - 送る行: 前のリクエストから {@link GAP_SEND_MS} 以上空いたか、外れのリクエストだけ。
//
// ここは file も castlist も触らない（読むのは渡された行の字だけ）。読んで送るのは、取り込みの側（commands/usage.ts）と送り足し（commands/cache-backfill.ts）。
import { costParts, parseLine, PRICES, type ApiRequest, type Price } from './usage.ts';

/** 送る行の間の下限（ミリ秒）。これより短い間の当たりは送らない（数が多く、ほぼみな当たり）。 */
export const GAP_SEND_MS = 60_000;
/** 外れと見る文脈の大きさの下限（トークン）。これ以下の文脈は、読めなくても当たりとする。 */
export const MISS_CONTEXT_TOKENS = 5_000;

/** 同じ file・同じ model の、1 つ前の API リクエスト（読みを回をまたいで続けるための控え）。 */
export interface LastRequest {
  /** 応答の id。読みの切れ目をまたいで同じ応答の 2 行目を読んだ時に、別のリクエストと見ないため。 */
  id: string
  at: string
  /** そのリクエストの 読み + 書き（5 分・1 時間）のトークン。次のリクエストの文脈の大きさ。 */
  contextTokens: number
  /** その後に、写しの圧縮の印が在ったか。 */
  compacted: boolean
}

/** file 1 つの控え: model ごとの 1 つ前の API リクエスト。 */
export type FileLast = Record<string, LastRequest>;

/**
 * castlist のリクエストの間隔と cache の表の 1 行（送り手の id は `g-<応答の id>`。セッション・送った時刻は送る側が付ける）。
 * 控えに積むのもこの形（gapMs は API の intervalMs。送る時に写す）。
 */
export interface GapRow {
  id: string
  /** API リクエストの時刻（UTC の ISO の字）。 */
  at: string
  model: string
  /** subagent の種類。本会話なら無い。 */
  agent?: string
  gapMs: number
  contextTokens: number
  cacheReadTokens: number
  cacheWrite5mTokens: number
  cacheWrite1hTokens: number
  result: 'hit' | 'miss'
  afterCompaction: boolean
  writeCostMicroUsd: number
}

/** 読んだ結果。rows は送る行、last は読み終えた所の控え。数は送らなかった物（送り足しの数に使う）。 */
export interface GapReading {
  rows: GapRow[]
  last: FileLast
  /** 間が {@link GAP_SEND_MS} より短い当たり（送らない）。 */
  short: number
  /** 送る形だが、send が断った（ほかの session の物・境の外）。 */
  unsent: number
}

/** 行の id（送り手の id）: `g-<API の答えの message.id>`。同じリクエストは、生きた送りでも送り足しでも同じ id。 */
export const gapId = (messageId: string): string => `g-${messageId}`;

/** 1 つ前のリクエストの文脈の大きさになる、リクエストの 読み + 書き。 */
const contextOf = (r: ApiRequest): number => r.cacheReadTokens + r.cacheWrite5mTokens + r.cacheWrite1hTokens;

/**
 * 写しの行（JSONL の 1 行ずつ。行の終わりの改行は除いた物）から、リクエストの間隔と cache の行を作る。
 * - start は初めの行の、file の頭からのバイト。send に、行の頭のバイトを渡す（境 gapFrom と比べるため）。
 * - last は、前の回に読み終えた所の控え（無ければ、file の頭から読む）。返す last は、渡した物を替えない写し。
 * - 同じ応答（同じ `message.id`）の 2 行目からは読まない（読みの切れ目をまたいだ物は、last の id で除く）。
 * - send(id, offset) が false のリクエストは送らないが、次のリクエストの「前のリクエスト」には使う（resume・fork で写された物など）。
 * - 前の同じ model のリクエストが無いリクエストは、間が無いので行にしない。時刻が前より戻った時の間は 0。
 */
export function readGaps(lines: readonly string[], options: { start?: number, last?: FileLast, agent?: string, send?: (id: string, offset: number) => boolean, prices?: readonly Price[] } = {}): GapReading {
  const last: FileLast = { ...options.last };
  const seen = new Set(Object.values(last).map(l => l.id));
  const reading: GapReading = { rows: [], last, short: 0, unsent: 0 };
  let offset = options.start ?? 0;
  for (const line of lines) {
    const at = offset;
    offset += Buffer.byteLength(line, 'utf8') + 1;
    const parsed = parseLine(line, options.agent);
    if (parsed === undefined) continue;
    if (parsed.kind === 'compaction') {
      for (const model of Object.keys(last)) last[model] = { ...last[model]!, compacted: true };
      continue;
    }
    const r = parsed.request;
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const before = last[r.model];
    last[r.model] = { id: r.id, at: r.at, contextTokens: contextOf(r), compacted: false };
    if (before === undefined) continue;
    const gapMs = Math.max(0, Date.parse(r.at) - Date.parse(before.at));
    const miss = before.contextTokens > MISS_CONTEXT_TOKENS && r.cacheReadTokens * 2 < before.contextTokens;
    if (gapMs < GAP_SEND_MS && !miss) {
      reading.short += 1;
      continue;
    }
    if (options.send !== undefined && !options.send(r.id, at)) {
      reading.unsent += 1;
      continue;
    }
    const parts = costParts(r, options.prices ?? PRICES);
    reading.rows.push({
      id: gapId(r.id),
      at: r.at,
      model: r.model,
      ...(r.agent === undefined ? {} : { agent: r.agent }),
      gapMs,
      contextTokens: before.contextTokens,
      cacheReadTokens: r.cacheReadTokens,
      cacheWrite5mTokens: r.cacheWrite5mTokens,
      cacheWrite1hTokens: r.cacheWrite1hTokens,
      result: miss ? 'miss' : 'hit',
      afterCompaction: before.compacted,
      writeCostMicroUsd: parts.cacheWrite5mCostMicroUsd + parts.cacheWrite1hCostMicroUsd,
    });
  }
  return reading;
}
