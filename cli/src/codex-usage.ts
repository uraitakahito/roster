// Codex CLI の会話の記録（rollout。JSONL）から、使った量と、枠（5 時間と 1 週）の残りを読む所（AI-82）。
//
// rollout は `$CODEX_HOME/sessions/<年>/<月>/<日>/rollout-<時刻>-<会話の id>.jsonl`。行は `{timestamp, ordinal, type, payload}`（Codex CLI 0.179.0 の source と実機で確かめた形）。
// - 使った量の行: `type` が `token_usage_record`。`payload.usage` が API リクエスト 1 回の数（`turn_token_usage`・`thread_token_usage` は積み上げなので読まない）。
// - 枠の行: `type` が `event_msg` で `payload.type` が `token_count`。`payload.rate_limits` の `primary`・`secondary` が枠で、`window_minutes` が 300 なら 5 時間の枠、10080 なら 1 週の枠（Plus の契約の実機で、primary が 300・secondary が 10080）。
// - turn の終わりの行: `type` が `event_msg` で `payload.type` が `task_complete`。枠が尽きて断られた turn では、`payload.error.codex_error_info` が `usage_limit_exceeded`（読むのはこの字だけ。`error.message` は読まない）。
//
// - turn の初めの行: `type` が `turn_context`。`payload` の `turn_id`・`model`・`effort` が、その turn の id と、model と effort（会話の途中で替えると、次の turn の行から替わる）。
//
// 行を読む関数は純（渡された字だけを読む）。file を触るのは、探す関数（findRollout・rolloutOf・latestLimit）と、終わりを読む関数（limitReadOfFile・limitOfFile・settingOfFile）だけ。
// 会話の字・命令の出力は読まない（使うのは、時刻・model・effort・turn の id・usage の数・応答の id・枠の数だけ）。
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { effortOf, utc, type ApiRequest, type Reading } from './usage.ts';

/** 読む枠の長さ（分。rollout の `window_minutes`）と、その名。ほかの長さの枠は読まない。 */
const WINDOWS: Readonly<Record<number, string>> = { 300: '5 時間の枠', 10080: '1 週の枠' };
/** 戻る時刻に日を付ける枠の長さ（分）。これより長い枠は、戻るのが別の日になる。 */
const DAY_MINUTES = 24 * 60;
/** 枠を読む時に、file の終わりから読む長さ（バイト）。枠の行は回ごとに書かれるので、終わりの方に在る。 */
const TAIL_BYTES = 512 * 1024;
/** いちばん新しい枠を探す時に見る、日の folder の数と、rollout の数。 */
const LATEST_DAYS = 3;
const LATEST_FILES = 5;
/** Claude Code に替える境（使った割合。%）。 */
export const LIMIT_SWITCH_PERCENT = 80;
/** 尽きたとみなす境（使った割合。%）。 */
export const LIMIT_SPENT_PERCENT = 100;

/** 枠 1 つの残り。minutes は枠の長さ（分。300 か 10080）、usedPercent は使った割合（%）、resetsAt は枠が戻る時刻（秒の epoch）。 */
export interface CodexLimit {
  minutes: number
  usedPercent: number
  resetsAt: number
}

/** 枠を読んだ結果（枠の行 1 つの、読めた枠全て）。読めない時は、訳（出力の 1 行に書く字）。 */
export type LimitRead = { kind: 'ok', limits: CodexLimit[] } | { kind: 'none', reason: string };

/** 枠の判じ: ok（そのまま）・switch（Claude Code に替える）・spent（尽きた。switch でもある）。 */
export type LimitVerdict = 'ok' | 'switch' | 'spent';

function entryOf(line: string): Record<string, unknown> | undefined {
  if (line.trim() === '') return undefined;
  try {
    const entry = JSON.parse(line) as unknown;
    return entry !== null && typeof entry === 'object' ? entry as Record<string, unknown> : undefined;
  }
  catch {
    return undefined;
  }
}

const objectOf = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' ? value as Record<string, unknown> : {});

/** 使った量の行を読めなかった訳: 時刻（at）・model・id・`usage` の欄（usage）・トークンの数（tokens）が、無いか型が違う。 */
export type UnreadReason = 'at' | 'model' | 'id' | 'usage' | 'tokens';

/**
 * 最後に読んだ turn の初めの行（`turn_context`）の、turn の id と effort（castlist の名の形に合わない・無い effort は無い）。
 * 使った量の行の effort は、同じ turn_id の初めの行から引く（使った量の行は effort を持たない。0.179.0 の実機の記録では、どの使った量の行も、直前の初めの行と同じ turn_id）。
 * 記録は増えた分だけ読むので、初めの行が前の読みに・使った量の行が後の読みに来る turn のために、呼ぶ側が読みをまたいで持つ（AI-82）。
 */
export interface CodexTurn {
  id: string
  effort?: string
}

/** rollout の 1 行の読み: 使った量の行で読めた（request）・使った量の行だが読めない（unread）・turn の初めの行（turn。turn_id の在る物）・turn の終わりの行（turn-done）・ほかの行（other。JSON でない行も）。 */
export type CodexLine = { kind: 'request', request: ApiRequest } | { kind: 'unread', reason: UnreadReason } | { kind: 'turn', turn: CodexTurn } | { kind: 'turn-done' } | { kind: 'other' };

/** トークンの数 1 つ。0 以上の数ならその値（小数は切り捨て）。無い（undefined・null）時は、無くてもよい欄なら 0。そのほか（無いと困る欄が無い・数でない・負）は undefined。 */
function tokens(value: unknown, optional: boolean): number | undefined {
  if (value === undefined || value === null) return optional ? 0 : undefined;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : undefined;
}

/**
 * rollout の 1 行を読む。使った量の行（`token_usage_record`）は、API リクエスト 1 つにする。
 * - 要る値（時刻・model・id・`usage` の `input_tokens`・`cached_input_tokens`・`output_tokens`）が無い・型が違う行は unread（0 として数えない。訳を返す）。
 *   正しい 0 はそのまま読む。無くてもよい内訳（`cache_write_input_tokens`）は、無ければ 0（在って数でなければ unread）。
 *   `cached_input_tokens` を要る値にしたのは、0.179.0 の実機の記録でどの行にも在り、無いまま 0 と読むと入力を多く数えるため。
 * - id は応答の id（`response_id`）。無ければ `turn_id` と `ordinal` から作る。
 * - `input_tokens` は、cache の読み（`cached_input_tokens`）と cache の書き（`cache_write_input_tokens`）を含むので、2 つを引いた残りを入力にする
 *   （Codex の source: API の `input_tokens_details` の `cached_tokens`・`cache_write_tokens` をそのまま写し、statusline は input から 2 つを引いて残りを出す）。
 * - `output_tokens` は、考える分（`reasoning_output_tokens`。API の `output_tokens_details`）を含むので、足さない（考える分の欄は読まない）。
 * - cache の書きは 5 分の欄に入れる（Codex は書きの長さを分けない）。速さの種類・service tier・web の数は rollout に無いので、standard と 0。
 * - effort は、turn（その前に読んだ turn の初めの行）の turn_id が、行の `turn_id` と同じ時だけ、その effort（違う・どちらかが無い時は effort なし）。
 * turn の終わりの行（`event_msg` の `task_complete`）は turn-done（使った量の行が 1 つも無い会話を見分けるために数える）。
 * turn の初めの行（`turn_context`）は、`turn_id` の字が在れば turn（effort は {@link effortOf} で読む）。
 */
export function readCodexLine(line: string, turn?: CodexTurn): CodexLine {
  const entry = entryOf(line);
  if (entry === undefined) return { kind: 'other' };
  const payload = objectOf(entry.payload);
  if (entry.type === 'event_msg' && payload.type === 'task_complete') return { kind: 'turn-done' };
  if (entry.type === 'turn_context') {
    if (typeof payload.turn_id !== 'string' || payload.turn_id === '') return { kind: 'other' };
    const effort = effortOf(payload.effort);
    return { kind: 'turn', turn: { id: payload.turn_id, ...(effort === undefined ? {} : { effort }) } };
  }
  if (entry.type !== 'token_usage_record') return { kind: 'other' };
  const unread = (reason: UnreadReason): CodexLine => ({ kind: 'unread', reason });
  const at = utc(entry.timestamp);
  if (at === undefined) return unread('at');
  const { model, usage } = payload;
  if (typeof model !== 'string' || model === '') return unread('model');
  const id = typeof payload.response_id === 'string' && payload.response_id !== ''
    ? payload.response_id
    : typeof payload.turn_id === 'string' && payload.turn_id !== '' && typeof entry.ordinal === 'number' ? `${payload.turn_id}-${entry.ordinal}` : undefined;
  if (id === undefined) return unread('id');
  if (usage === null || typeof usage !== 'object') return unread('usage');
  const u = usage as Record<string, unknown>;
  const input = tokens(u.input_tokens, false);
  const read = tokens(u.cached_input_tokens, false);
  const written = tokens(u.cache_write_input_tokens, true);
  const output = tokens(u.output_tokens, false);
  if (input === undefined || read === undefined || written === undefined || output === undefined) return unread('tokens');
  const effort = turn !== undefined && turn.id === payload.turn_id ? turn.effort : undefined;
  return {
    kind: 'request',
    request: {
      id,
      at,
      model,
      ...(effort === undefined ? {} : { effort }),
      speed: 'standard',
      serviceTier: 'standard',
      inputTokens: Math.max(0, input - read - written),
      outputTokens: output,
      cacheReadTokens: read,
      cacheWrite5mTokens: written,
      cacheWrite1hTokens: 0,
      webSearchRequests: 0,
      webFetchRequests: 0,
    },
  };
}

/** rollout の 1 行（使った量の行）を、API リクエスト 1 つにする。使った量の行でない行と、読めない行は undefined（読めない訳は readCodexLine）。 */
export function parseCodexLine(line: string): ApiRequest | undefined {
  const read = readCodexLine(line);
  return read.kind === 'request' ? read.request : undefined;
}

/**
 * rollout の読み。usage.ts の Reading に、使った量の行の数（usageLines。読めない行も）・turn の終わりの行の数（turnsDone）・読めなかった行の数（unread。訳ごと）・
 * 読み終えた所で最後の turn の初めの行（turn。読んだ行に無ければ、渡された turn のまま）を足した物。
 */
export interface CodexReading extends Reading {
  usageLines: number
  turnsDone: number
  unread: Partial<Record<UnreadReason, number>>
  turn?: CodexTurn
}

/**
 * rollout の行から、API リクエストを読む（usage.ts の readRequests と同じ形に、読めなかった行の数を足して返す。圧縮は読まないので、いつも空）。
 * skip は、前に数えた応答の id（読みを分けた時と、同じ起こしのほかの会話で数えた応答を、2 度数えないため）。
 * turn は、前の読みの終わりの turn（{@link CodexTurn}。前の読みの終わりの turn の、この読みに来た使った量の行に effort を当てるため）。
 */
export function readCodexRequests(lines: Iterable<string>, options: { skip?: ReadonlySet<string>, turn?: CodexTurn } = {}): CodexReading {
  const seen = new Set<string>(options.skip ?? []);
  const reading: CodexReading = { requests: [], compactions: [], ids: [], usageLines: 0, turnsDone: 0, unread: {}, ...(options.turn === undefined ? {} : { turn: options.turn }) };
  for (const line of lines) {
    const read = readCodexLine(line, reading.turn);
    if (read.kind === 'turn') reading.turn = read.turn;
    if (read.kind === 'turn-done') reading.turnsDone += 1;
    if (read.kind === 'unread') reading.unread[read.reason] = (reading.unread[read.reason] ?? 0) + 1;
    if (read.kind === 'unread' || read.kind === 'request') reading.usageLines += 1;
    if (read.kind !== 'request' || seen.has(read.request.id)) continue;
    seen.add(read.request.id);
    reading.ids.push(read.request.id);
    reading.requests.push(read.request);
  }
  return reading;
}

/** rollout の 1 行（枠の行）から、枠（5 時間・1 週）を読む。枠の行でない・読む長さの枠が 1 つも無い（null・欄が無い・ほかの長さ）・読む長さの枠の数が読めない行は undefined。 */
export function parseLimitLine(line: string): CodexLimit[] | undefined {
  const entry = entryOf(line);
  if (entry === undefined || entry.type !== 'event_msg') return undefined;
  const payload = objectOf(entry.payload);
  if (payload.type !== 'token_count') return undefined;
  const rates = objectOf(payload.rate_limits);
  const limits: CodexLimit[] = [];
  for (const name of ['primary', 'secondary']) {
    const { used_percent: usedPercent, window_minutes: minutes, resets_at: resetsAt } = objectOf(rates[name]);
    if (typeof minutes !== 'number' || WINDOWS[minutes] === undefined) continue;
    // 読む長さの枠が在るのに数が読めない行（resets_at は null になりうる）は、行ごと捨てる（lastLimit が前の行へ戻り、その枠を前の行から読む）。
    if (typeof usedPercent !== 'number' || typeof resetsAt !== 'number' || !Number.isFinite(usedPercent) || !Number.isFinite(resetsAt)) return undefined;
    limits.push({ minutes, usedPercent, resetsAt });
  }
  return limits.length === 0 ? undefined : limits;
}

/** 行の並びの、最後の枠の行の枠（無ければ undefined）。 */
export function lastLimit(lines: readonly string[]): CodexLimit[] | undefined {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const limits = parseLimitLine(lines[i]!);
    if (limits !== undefined) return limits;
  }
  return undefined;
}

/** 枠の判じ。戻る時刻が今より先の時だけ、割合を見る（戻る時刻を過ぎた記録は、前の枠の物）。 */
export function limitVerdict(limit: CodexLimit, now: Date): LimitVerdict {
  if (limit.resetsAt * 1000 <= now.getTime()) return 'ok';
  if (limit.usedPercent >= LIMIT_SPENT_PERCENT) return 'spent';
  return limit.usedPercent >= LIMIT_SWITCH_PERCENT ? 'switch' : 'ok';
}

/**
 * 枠のうち、判じが verdict より軽くない物（'switch' なら替える枠と尽きた枠、'spent' なら尽きた枠）で、戻るのがいちばん遅い物。無ければ undefined。
 * 遅い方を返すのは、その時刻まで Codex が使えないため（5 時間の枠と 1 週の枠が共に当たれば、1 週の枠）。
 */
export function limitOver(limits: readonly CodexLimit[], verdict: 'switch' | 'spent', now: Date): CodexLimit | undefined {
  const over = limits.filter((limit) => {
    const got = limitVerdict(limit, now);
    return got === 'spent' || got === verdict;
  });
  return over.sort((a, b) => b.resetsAt - a.resetsAt)[0];
}

/** 枠の名: `5 時間の枠`・`1 週の枠`。 */
export function limitName(limit: CodexLimit): string {
  return WINDOWS[limit.minutes] ?? `${limit.minutes} 分の枠`;
}

/** 枠の 1 行に書く字: `83%（14:20 に戻る）`。1 日より長い枠は日も書く: `85%（12/27 09:00 に戻る）`。時刻は手元の時刻。 */
export function limitText(limit: CodexLimit): string {
  const at = new Date(limit.resetsAt * 1000);
  const two = (n: number): string => String(n).padStart(2, '0');
  const day = limit.minutes > DAY_MINUTES ? `${at.getMonth() + 1}/${at.getDate()} ` : '';
  return `${Math.floor(limit.usedPercent)}%（${day}${two(at.getHours())}:${two(at.getMinutes())} に戻る）`;
}

/** file の終わりの方（TAIL_BYTES）の行。whole は、file を全て読んだか（途中から読んだ時の初めの行は、切れているので捨ててある）。file が無い・読めない時は undefined。 */
export function tailLines(path: string): { lines: string[], whole: boolean } | undefined {
  try {
    const fd = openSync(path, 'r');
    try {
      const size = fstatSync(fd).size;
      const length = Math.min(size, TAIL_BYTES);
      const buffer = Buffer.alloc(length);
      readSync(fd, buffer, 0, length, size - length);
      const whole = length === size;
      return { lines: buffer.toString('utf8').split('\n').slice(whole ? 0 : 1), whole };
    }
    finally {
      closeSync(fd);
    }
  }
  catch {
    return undefined;
  }
}

/** 枠が尽きたとして Codex が turn を断った時の、`task_complete` の `error.codex_error_info` の字。 */
export const USAGE_LIMIT_EXCEEDED = 'usage_limit_exceeded';

/**
 * 行の並びの最後の turn の終わり（`event_msg` の `task_complete`）が、枠が尽きたとして断られた物か（`error.codex_error_info` が usage_limit_exceeded）。
 * 断られた時も、枠の行の割合は 100% に届いていないことがある（2026-12-23 の記録では 96%。台帳 #1784）。turn の終わりの行が無ければ false。
 * 断られた後に次の turn が始まっていれば（`event_msg` の `task_started`）、false（メンバーはもう動いている。外から止まったメンバーを探す時に、起こし直さないため）。
 */
export function limitRefused(lines: readonly string[]): boolean {
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const entry = entryOf(lines[i] ?? '');
    if (entry?.type !== 'event_msg') continue;
    const payload = objectOf(entry.payload);
    if (payload.type === 'task_started') return false;
    if (payload.type === 'task_complete') return objectOf(payload.error).codex_error_info === USAGE_LIMIT_EXCEEDED;
  }
  return false;
}

/** rollout の終わりの方（TAIL_BYTES）から、最後の枠の行の枠（無ければ undefined）と、最後の turn が枠で断られたか（limitRefused）を読む。file が無い・読めない時は undefined。 */
export function limitReadOfFile(path: string): { limits: CodexLimit[] | undefined, refused: boolean } | undefined {
  const tail = tailLines(path);
  return tail === undefined ? undefined : { limits: lastLimit(tail.lines), refused: limitRefused(tail.lines) };
}

/** rollout の終わりの方（TAIL_BYTES）から、最後の枠の行の枠を読む。file が無い・読めない・枠の行が無い時は undefined。 */
export function limitOfFile(path: string): CodexLimit[] | undefined {
  return limitReadOfFile(path)?.limits;
}

/**
 * 見た model と effort（Claude Code の guard も同じ形で使う）。Codex CLI では rollout の今の turn の物。none は、今の turn の行がまだ無い（か、読んだ終わりの方に無い）。stale は、最後の turn の初めの行が、別の turn の物だった時。
 * unreadable は、形が変わったとみなす時（訳は castlist の model 不明の出来事の `detail.reason` に載る）。
 */
export type SeenSetting = { kind: 'found', model: string, effort: string } | { kind: 'none', stale?: true } | { kind: 'unreadable', reason: string };

/**
 * rollout の行から、最後の turn の初めの行（`turn_context`）の model と effort を読む。turnId（hook の入力の `turn_id`）が在り、行の `turn_id` と違えば none（stale）
 * （前の turn の行なので、今の turn の model と effort ではない。どちらかに id が無ければ照らさない。同じ turn で続けば、呼ぶ側が形の変わりとみなす）。
 * whole は、渡した行が file の全てか。turn の初めの行が 1 つも無い時、全て読んだのに無ければ形が変わったとみなし（`no-turn-context`。JSON の行が 1 つも無ければ `not-jsonl`）、
 * 終わりの方だけなら none（長い turn の途中。turn の初めに送ってある）。行に model か effort の字が無ければ `no-model`・`no-effort`。
 */
export function lastSetting(lines: readonly string[], whole: boolean, turnId?: string): SeenSetting {
  let parsed = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const entry = entryOf(lines[i] ?? '');
    if (entry === undefined) continue;
    parsed += 1;
    if (entry.type !== 'turn_context') continue;
    const { turn_id: turn, model, effort } = objectOf(entry.payload);
    if (turnId !== undefined && typeof turn === 'string' && turn !== '' && turn !== turnId) return { kind: 'none', stale: true };
    if (typeof model !== 'string' || model === '') return { kind: 'unreadable', reason: 'no-model' };
    if (typeof effort !== 'string' || effort === '') return { kind: 'unreadable', reason: 'no-effort' };
    return { kind: 'found', model, effort };
  }
  if (!whole) return { kind: 'none' };
  if (parsed === 0) return lines.some(l => l.trim() !== '') ? { kind: 'unreadable', reason: 'not-jsonl' } : { kind: 'none' };
  return { kind: 'unreadable', reason: 'no-turn-context' };
}

/** rollout の終わりの方（TAIL_BYTES）から、今の turn の model と effort を読む（lastSetting）。path が無い・file を読めない時は unreadable（`no-rollout`）。 */
export function settingOfFile(path: string | undefined, turnId?: string): SeenSetting {
  const tail = path === undefined ? undefined : tailLines(path);
  return tail === undefined ? { kind: 'unreadable', reason: 'no-rollout' } : lastSetting(tail.lines, tail.whole, turnId);
}

/** folder の中の名（新しい順＝名の大きい順）。読めなければ空。 */
function namesOf(dir: string): string[] {
  try {
    return readdirSync(dir).sort().reverse();
  }
  catch {
    return [];
  }
}

/** rollout を置く日の folder（`sessions/<年>/<月>/<日>`）を、新しい日から順に。 */
function* dayFolders(home: string): Generator<string> {
  const sessions = join(home, 'sessions');
  for (const year of namesOf(sessions)) {
    for (const month of namesOf(join(sessions, year))) {
      for (const day of namesOf(join(sessions, year, month))) yield join(sessions, year, month, day);
    }
  }
}

/** 会話の id から、rollout の path を探す（名が `-<会話の id>.jsonl` で終わる file。新しい日から）。見つからなければ undefined。 */
export function findRollout(home: string, id: string): string | undefined {
  for (const folder of dayFolders(home)) {
    const name = namesOf(folder).find(n => n.endsWith(`-${id}.jsonl`));
    if (name !== undefined) return join(folder, name);
  }
  return undefined;
}

/** hook の入力の会話の記録の path。無い・file が無い時は、控えた path（known）、それも無ければ Codex の置き場（`$CODEX_HOME`）の下を会話の id で探す。 */
export function rolloutOf(env: NodeJS.ProcessEnv, input: { transcript_path?: unknown, session_id?: unknown }, known?: string): string | undefined {
  for (const path of [input.transcript_path, known]) {
    if (typeof path === 'string' && path !== '' && existsSync(path)) return path;
  }
  const home = env.CODEX_HOME;
  if (typeof input.session_id !== 'string' || input.session_id === '' || home === undefined || home === '') return undefined;
  return findRollout(home, input.session_id);
}

/**
 * 置き場の、いちばん新しい記録の枠。新しい方の日の folder（rollout の在る LATEST_DAYS 日ぶん）の rollout を、書かれた時刻の新しい順に
 * LATEST_FILES 個まで見て、初めに枠を読めた物を返す（枠は login ごとなので、どの会話の記録でも同じ枠を指す）。
 */
export function latestLimit(home: string): LimitRead {
  const files: { path: string, mtime: number }[] = [];
  let days = 0;
  for (const folder of dayFolders(home)) {
    const names = namesOf(folder).filter(n => n.startsWith('rollout-') && n.endsWith('.jsonl'));
    if (names.length === 0) continue;
    for (const name of names) {
      const path = join(folder, name);
      try {
        files.push({ path, mtime: statSync(path).mtimeMs });
      }
      catch {
        // 見ている間に消えた file は飛ばす。
      }
    }
    days += 1;
    if (days >= LATEST_DAYS) break;
  }
  if (files.length === 0) return { kind: 'none', reason: '会話の記録が無い' };
  for (const file of files.sort((a, b) => b.mtime - a.mtime).slice(0, LATEST_FILES)) {
    const limits = limitOfFile(file.path);
    if (limits !== undefined) return { kind: 'ok', limits };
  }
  return { kind: 'none', reason: '新しい会話の記録に、枠の行が無い' };
}
