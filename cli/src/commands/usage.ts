// セッション（Claude Code の session 1 つ）の「トークンの使用量」の取り込み: session の記録（写し）から数だけを読み、castlist の数の表（PutUsage）へ送る。
// 数える中身は usage.ts（純な関数）。ここは、写しの file を読む・どこまで読んだかを控える・castlist へ送る、をする。
//
// 掛け所は 3 つ: セッションが終わる時の hook（roster castlist session-end）・メンバーを閉じる命令（roster close）・TPM メンバーの側の、1 時間に 1 度の片付け（名乗る時と、送る命令の時）。
// どれも、誤りでも呼んだ命令を止めない（castlist の行は消せないので、数え違いを送るより、送らない方へ倒す）。
//
// 控え（状態の folder の usage/<session の id>.jsonc）:
// - files: 写しの file ごとの、読んだ所（バイト。行の終わりまで）。
// - ids: 数えた応答の id（全て）。読みを分けた時に同じ応答を 2 度数えないためと、同じ起こしのほかの session（resume・fork で写しを持つ file）で
//   数えた応答を 2 度数えないため。
// - n: 送った行の数（行の id の番号）。
// - pending: 送る前に書く、送る行（id・送り手の時刻・本文）と、送れた後の files・ids・gapLast。送りの途中で落ちても、次の回に同じ id で同じ本文を送り直せる
//   （castlist は、同じ id で同じ本文なら 200、違う本文なら 409。本文の写しには送り手の時刻も入るので、時刻も控える）。
// - retry: 中の失敗（503 を除く 5xx）で送れなかった使用量の行。pending を送り終えたら、5xx の行だけをここへ移して読んだ所を進め（n には pending の行を全て足す）、
//   後の回に同じ id・同じ送り手の時刻で送り直す。attempts は 5xx を受けて数えた回数（下）。
// - codex: Codex CLI の会話だけ。読んだ所までの、使った量の行の数（読めなかった行も）・終わった turn の数・読めなかった行の数（訳ごと）。
//   files と一緒に進める（pending の codex）。記録が短くなって頭から読み直した時は、数え直す。
//   turn は、読んだ所までの最後の turn の初めの行（turn の id と effort）。次の回の読みに来た、その turn の使った量の行に effort を当てる（AI-82）。
// - codexTold: 台帳に知らせ済みの印（どれもセッションごとに 1 度だけ。読めなかった行は訳ごとに、知らせた時の数を残す）。
//   TPM メンバーの側の片付けの終わり（tellCodexMarks）が、取り込みと同じ鍵の中で、台帳に書けた後に書く。台帳に書く手は、castlist への送りが誤りでも動く。
//
// 同じ読みの回で、リクエストの間隔と cache（request interval。数える中身は cache-gaps.ts）の行も作って送る（AI-75）。控えは使用量の行と分ける。
// 控えの file と欄の名（gapLast・gapFrom・gapPending・行の本文の gapMs・cache-gap-refused.jsonl）は castlist 4.0.0 の改名の前の名のまま残し、
// 送る時に本文の gapMs を API の intervalMs に写す（gapBodyOf。t-wbzy の plan-4 の 4.。前の roster も同じ控えを読めるように）:
// - gapLast: 写しの file ごと・model ごとの、1 つ前の API リクエスト（時刻・文脈の大きさ・その後の圧縮）。読みが回をまたいでも間隔が切れないため。
//   files を進める時に一緒に進める（pending の gapLast）。控えの無い file（入れた時にもう読み進めていた file）は、初めの 1 度だけ頭から読んで拾う。
// - gapFrom: 生きた数えが、その file を初めて読んだ所（files の offset。バイト）。生きた送りは、ここから後のリクエストだけを送る。
//   前は送り足し（roster castlist interval-backfill）の分。どちらが先に書いても書き替えない（境は file ごとに 1 つ）。
//   ただし、写しが短くなって頭から読み直した時は、読み直した所（0）まで下げる（読み直したリクエストを生きた送りが送るため。前の中身はもう無いので、送り足しと重ならない）。
// - gapPending: 送るリクエストの間隔と cache の行（id・送り手の時刻・本文）。使用量の pending を書くのと同じ控えの書き込みで書く（files を進める前に）。
//   使用量の行を送った後に送り、castlist がこの口を持たないバージョン（404。4.0.0 より前）・応えない・混んでいるなら、残して次の回に送る
//   （使用量の行の送りは止めず、送れた使用量の行の数も替えない）。1 回に送るのは GAP_SEND_MAX 行まで（残りは次の回）。
//
// 中の失敗（503 を除く 5xx。castlist は DB の誤りの多くを 500 で返す）を受けた行は、その行だけを残して次の行へ進む（t-smmy）:
// - 送る順は、前の回の pending → 新しい pending → 間の attempts が 0 の行 → retry → 間の attempts が 1 以上の行（前に 5xx を受けた行を後に回し、控えの頭に固めない）。
// - 回の終わりに、その回に 5xx を受けた行の attempts に 1 を足す。ただし、その回に 5xx でない応答を 1 つも受けなかった時は数えない（DB が落ちている間に諦めない）。
//   MAX_ATTEMPTS（仕事の出来事と同じ 24）に達した行は諦めて、断った行の記録（usage-refused.jsonl・cache-gap-refused.jsonl）に reason: expired と本文を付けて移す。
// - 回の初めから 5xx が 3 行続いたら、まだ 5xx を受けていない行を 1 つ確かめに送り、それも 5xx（か確かめの行が無い）なら、その session の取り込みだけをやめる
//   （控えは今のまま・回数も数えない。片付けは次のセッションへ進む）。
import { flushWaits, WAIT_BUDGET_MS } from '../wait-send.ts';
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { dropFileLock, tryFileLock, type HeldLock } from '../file-lock.ts';
import type { Context } from '../context.ts';
import { castlistUrl, issuerOf, listUsage, putRequestInterval, putUsage, claudeSessionRef, type Reply, type RequestIntervalInput, type UsageInput } from '../castlist.ts';
import { findRollout, readCodexRequests, type CodexReading, type CodexTurn, type UnreadReason } from '../codex-usage.ts';
import { addIncident, ledgerBlocked } from '../incidents.ts';
import { TPM_PARTY } from '../party.ts';
import type { Cli } from '../protocol.ts';
import type { RoleRecord } from '../roster.ts';
import { sessionRef } from '../session.ts';
import type { PendingWork } from './work.ts';
import { flushWork, incidentWork, MAX_ATTEMPTS, sendWork, WORK_BUDGET_MS } from './work.ts';
import { flushCompactions } from './compacted.ts';
import { readRequests, sumRows, toRows, unpricedModels, withNewNames, type ApiRequest, type StoredRow, type UsageRow } from '../usage.ts';
import { readGaps, type FileLast, type GapRow } from '../cache-gaps.ts';
import { keyOf } from '../self.ts';

/** セッションの控え（`sessions/<session の id>.jsonc`）のうち、取り込みが読む欄。 */
export interface UsageSessionRecord {
  session: string
  /** この会話を動かす AI の CLI（無ければ Claude Code）。Codex CLI の会話は、会話の記録（rollout）を codex-usage.ts の読み手で読む。 */
  cli?: Cli
  id: string
  name: string
  launch?: string
  transcript?: string
}

/** 送る行 1 つ（id と、送り手の時刻と、本文）。attempts は、5xx を受けて数えた回数（無ければ 0）。 */
export interface PendingRow {
  id: string
  sentAt: string
  row: UsageRow
  attempts?: number
}

/** 送るリクエストの間隔と cache の行 1 つ（id は本文の中。送り手の時刻と本文）。attempts は、5xx を受けて数えた回数（無ければ 0）。 */
export interface PendingGap {
  sentAt: string
  row: GapRow
  attempts?: number
}

/**
 * Codex CLI の会話の記録（rollout）を読んだ数の累計: 使った量の行（読めない行も）・終わった turn・読めなかった行（訳ごと）。
 * 記録の形が替わった時に気づくための印（AI-82）。読んだ所（files）と同じ書き込みで進める。
 */
export interface CodexMarks {
  usageLines: number
  turnsDone: number
  unread: Partial<Record<UnreadReason, number>>
  /** 読んだ所までの最後の turn の初めの行（castlist 6.1.0 の effort を送る roster より前の控えには無い）。 */
  turn?: CodexTurn
}

/** 台帳に書いて知らせた所（どれもセッションごとに 1 度だけ）: 読めなかった行（訳ごとの、知らせた時の数）・使った量の行が 1 つも無い（none）・model と effort を読めない（model）。 */
export interface CodexTold {
  unread?: Partial<Record<UnreadReason, number>>
  none?: boolean
  model?: boolean
}

/** 取り込みの控え（`usage/<session の id>.jsonc`）。 */
export interface UsageState {
  session: string
  files: Record<string, number>
  ids: string[]
  n: number
  pending?: { rows: PendingRow[], files: Record<string, number>, ids: string[], gapLast?: Record<string, FileLast>, codex?: CodexMarks }
  /** Codex CLI の会話の記録を読んだ数の累計（送る途中の読みの分は pending の codex）。 */
  codex?: CodexMarks
  /** Codex CLI の会話の記録の読めない所を、台帳に書いて知らせた所（書くのは TPM メンバーの側の片付け。鍵の中）。 */
  codexTold?: CodexTold
  /** 5xx（中の失敗）で送れなかった使用量の行。読んだ所は進めてあり、同じ id・同じ送り手の時刻で送り直す。 */
  retry?: PendingRow[]
  /** 写しの file ごとの、リクエストの間隔と cache の 1 つ前のリクエスト（model ごと）。 */
  gapLast?: Record<string, FileLast>
  /** 写しの file ごとの、生きた数えが初めて読んだ所（バイト）。生きた送りはここから後、送り足しはここより前。 */
  gapFrom?: Record<string, number>
  /** 送るリクエストの間隔と cache の行。 */
  gapPending?: PendingGap[]
  /** 値段の表に無い model と、額を 0 と数えた初めの API リクエストの時刻（Claude Code と Codex CLI の会話。取り込みが鍵の中で足す。知らせるのは {@link tellUnpriced}）。 */
  unpriced?: Record<string, string>
}

/** 取り込み 1 回の結果。sent は送った行の数。old は、castlist がまだ数の口を持たないバージョン。 */
export type Pushed = { kind: 'ok', sent: number } | { kind: 'none' } | { kind: 'down' } | { kind: 'busy' } | { kind: 'old' };

/** 片付けが判じた時刻の控え。 */
const CHECK_FILE = 'usage/checked.jsonc';
/** 片付けの間（ミリ秒）。 */
export const USAGE_CHECK_EVERY_MS = 60 * 60 * 1000;
/** castlist が答えない・混んでいる時に、片付けが聞き直すまで待つ長さ（ミリ秒）。 */
export const USAGE_RETRY_MS = 5 * 60 * 1000;
/** 片付けの控え: 判じた時刻・次に聞いてよい時刻（無ければ at の 1 時間後）・次に回るセッション。 */
interface UsageCheck {
  at: string
  retryAt?: string
  next?: string
}
/** 値段の表に無い model を、台帳に知らせ済みの控え（{@link tellUnpriced} だけが、{@link UNPRICED_LOCK} の鍵の中で書く）。表に足した後も消さない。 */
const UNPRICED_TOLD_FILE = 'usage/unpriced-told.jsonc';
/** {@link tellUnpriced} の鍵の名（{@link lockFile} の file になる。セッションの id とは重ならない）。 */
const UNPRICED_LOCK = 'unpriced';
/** 片付け 1 回に掛けてよい時間（ミリ秒）。過ぎたら、残りは次の回に回す。 */
export const USAGE_BUDGET_MS = 3000;
/** castlist が断った行の記録。 */
const REFUSED_FILE = 'usage-refused.jsonl';
/** castlist が断ったリクエストの間隔と cache の行の記録（生きた送りと送り足し。名は castlist 4.0.0 の前のまま）。 */
export const GAP_REFUSED_FILE = 'cache-gap-refused.jsonl';
/** 1 回の取り込みで送るリクエストの間隔と cache の行の上限。残りは次の回に送る（溜まった控えを 1 回で送り切ろうとして、片付けの時間の上限を大きく越えないため）。 */
export const GAP_SEND_MAX = 200;

const safe = (id: string): string => id.replaceAll(/[^A-Za-z0-9._-]/g, '_');
const stateFile = (sid: string): string => `usage/${safe(sid)}.jsonc`;

/** 取り込みの控えを書く。 */
export function writeUsageState(ctx: Pick<Context, 'state'>, state: UsageState): void {
  ctx.state.write(stateFile(state.session), state);
}

/** 取り込みの控え。無ければ空の控え。 */
export function readUsageState(ctx: Pick<Context, 'state'>, sid: string): UsageState {
  return ctx.state.read<UsageState>(stateFile(sid)) ?? { session: sid, files: {}, ids: [], n: 0 };
}

/** Claude Code の置き場（`$CLAUDE_CONFIG_DIR`。無ければ `~/.claude`）。 */
function configDir(env: NodeJS.ProcessEnv): string {
  return env.CLAUDE_CONFIG_DIR !== undefined && env.CLAUDE_CONFIG_DIR !== '' ? env.CLAUDE_CONFIG_DIR : join(env.HOME ?? homedir(), '.claude');
}

/**
 * セッションの写しの path。セッションの控えに在ればそれ（そのセッションの hook が書く）、無ければ Claude Code の置き場の `projects/<セッションが始まった folder>/<session の id>.jsonl` を探す
 * （前のバージョンで始まったセッション・控えに path の無いセッション。写しは、セッションが始まった folder ごとに別の folder に入る）。見つからなければ undefined。
 * Codex CLI の会話は、控えに無ければ Codex の置き場（`$CODEX_HOME`。無ければ探さない）の下を、会話の id で探す（Claude Code の置き場は見ない）。
 */
export function transcriptOf(ctx: Pick<Context, 'env'>, record: Pick<UsageSessionRecord, 'session' | 'transcript' | 'cli'>): string | undefined {
  if (record.transcript !== undefined && existsSync(record.transcript)) return record.transcript;
  if (record.cli === 'codex') {
    const home = ctx.env.CODEX_HOME;
    return home === undefined || home === '' ? undefined : findRollout(home, record.session);
  }
  const projects = join(configDir(ctx.env), 'projects');
  let folders: string[];
  try {
    folders = readdirSync(projects);
  }
  catch {
    return undefined;
  }
  return folders.map(f => join(projects, f, `${record.session}.jsonl`)).find(p => existsSync(p));
}

/** 種類 `general-purpose` に、呼んだ名（末の `-<数>` を落とした物）を `:` で添える。ほかの種類と、名の無い時は種類のまま。 */
export function withHelperName(type: string, name: unknown): string {
  if (type !== 'general-purpose' || typeof name !== 'string') return type;
  const base = name.trim().replace(/-\d+$/, '');
  return base === '' ? type : `${type}:${base}`;
}

/**
 * subagent の写しと、その種類。写しの隣の `<session の id>/subagents/*.jsonl`。種類は `*.meta.json` の agentType（無ければ name、どちらも無ければ agent）。
 * 種類が general-purpose で meta に名（Agent の呼びの name）があれば、`general-purpose:<名>` と名を添える（t-c45t。/code-review の助手とほかの照らしを分けるため。
 * 名の末の `-2` などの番号は落とす。castlist は 6.3.0 から、解説を `:` の前の種類からも引く）。
 */
export function agentFiles(transcript: string, sid: string): { path: string, agent: string }[] {
  const folder = join(dirname(transcript), sid, 'subagents');
  let names: string[];
  try {
    names = readdirSync(folder);
  }
  catch {
    return [];
  }
  return names.filter(n => n.endsWith('.jsonl')).sort().map((name) => {
    let agent = 'agent';
    try {
      const meta = JSON.parse(readFileSync(join(folder, name.replace(/\.jsonl$/, '.meta.json')), 'utf8')) as { agentType?: unknown, name?: unknown };
      if (typeof meta.agentType === 'string' && meta.agentType !== '') agent = withHelperName(meta.agentType, meta.name);
      else if (typeof meta.name === 'string' && meta.name !== '') agent = meta.name;
    }
    catch {
      // 種類の file が無い・読めない subagent は agent。
    }
    return { path: join(folder, name), agent: agent.slice(0, 256) };
  });
}

/**
 * file の from バイト目から、最後の行の終わりまで（until が在れば、until バイト目の前の最後の行の終わりまで）を読む。
 * 行の途中で終わる分（書いている途中の行）は、次の回に回す。start は読み始めたバイト（写しが短くなった時は 0）。
 */
export function readFrom(path: string, from: number, until?: number): { lines: string[], start: number, to: number } {
  const fd = openSync(path, 'r');
  try {
    const size = Math.min(fstatSync(fd).size, until ?? Infinity);
    // 写しが短くなった（作り直された）時は、頭から読み直す（数えた応答は ids で除く）。
    const start = from > size ? 0 : from;
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const end = buffer.lastIndexOf(0x0a);
    if (end < 0) return { lines: [], start, to: start };
    return { lines: buffer.subarray(0, end).toString('utf8').split('\n'), start, to: start + end + 1 };
  }
  finally {
    closeSync(fd);
  }
}

/** 行の id: `u-<issuer の hash>-<session>-<番号>`（出来事などの id と同じ作り）。 */
function idOf(ctx: Pick<Context, 'state'>, sid: string, n: number): string {
  return `u-${createHash('sha256').update(issuerOf(ctx)).digest('hex').slice(0, 8)}-${sid}-${n}`;
}

/** その控えが数えた応答の id（送り終えた物と、控えて送る途中の物）。 */
export const countedIds = (state: UsageState): string[] => [...state.ids, ...state.pending?.ids ?? []];

/** 同じ起こしの session（起こしの控えの並び。古い順）。起こしが無ければ、その session だけ。 */
export function launchSessions(ctx: Pick<Context, 'state'>, record: Pick<UsageSessionRecord, 'session' | 'launch'>): string[] {
  if (record.launch === undefined) return [record.session];
  return ctx.state.read<{ sessions?: string[] }>(`launches/${safe(record.launch)}.jsonc`)?.sessions ?? [record.session];
}

/**
 * 同じ起こしの、ほかの session が数えた応答の id（resume・fork で写された行を、2 度数えないため）。
 * 送る途中の控え（pending）の id も入れる（castlist が止まっている間に控えたリクエストを、ほかの session が先に送らないため）。
 */
function siblingIds(ctx: Pick<Context, 'state'>, record: UsageSessionRecord): string[] {
  return launchSessions(ctx, record).filter(s => s !== record.session).flatMap(s => countedIds(readUsageState(ctx, s)));
}

/** 送る行の控えを外した控え（リクエストの間隔と cache の欄は残す）。 */
const withoutPending = (state: UsageState): UsageState => {
  const next = { ...state };
  delete next.pending;
  return next;
};

/**
 * 行を castlist の本文にする。控えた行は、更新の前に前の名（`turns`・`maxContext`）で書いた物でありうるので、新しい名に読み替えてから組む
 * （castlist 3.0.0 は新しい名だけを受ける。t-m4kv）。送り手は、その会話の鍵（Claude Code は `claude.session:…`、Codex CLI は `codex.session:…`）。
 */
function bodyOf(sid: string, row: UsageRow, cli: Cli): UsageInput {
  const { fromAt, toAt, ...rest } = withNewNames(row);
  return { by: sessionRef({ cli, id: sid }), ...rest, fromAt: new Date(fromAt), toAt: new Date(toAt) };
}

/**
 * セッション 1 つの取り込み。写しの、まだ読んでいない所から API リクエストを読み、行にまとめて castlist へ送る。
 * 送る前に、送る行を控えに書く（pending）。前の回の pending が残っていれば、先にそれを送る。
 */
export async function pushUsage(ctx: Context, url: string, sid: string, wait?: () => number): Promise<Pushed> {
  const record = ctx.state.read<UsageSessionRecord>(`sessions/${safe(sid)}.jsonc`);
  if (record === undefined) return { kind: 'none' };
  // セッションごとの鍵（セッションの hook と TPM メンバーの片付けが、同じセッションを同時に読んで、同じリクエストを 2 度送らないため）。取れなければ、そのセッションは飛ばす。
  const held = takeLock(ctx, sid);
  if (held === undefined) return { kind: 'none' };
  try {
    return await pushLocked(ctx, url, record, wait);
  }
  finally {
    dropFileLock(held);
  }
}

/** 鍵の file。 */
export const lockFile = (sid: string): string => `usage/${safe(sid)}.lock`;
/** 鍵を、取った process が落ちて残した物とみなすまでの長さ（ミリ秒）。 */
const LOCK_STALE_MS = 10 * 60 * 1000;

/**
 * セッションの鍵を取る（待たない）。ほかの process が持っていれば undefined（呼ぶ側は、そのセッションを飛ばす）。
 * 残った鍵（LOCK_STALE_MS より古い）は、外して取り直す（外すのは一度に 1 つの process だけ。{@link tryFileLock}）。外すのは {@link dropFileLock} で、自分の鍵の時だけ。
 */
export function takeLock(ctx: Pick<Context, 'state' | 'now'>, sid: string): HeldLock | undefined {
  return tryFileLock(join(ctx.state.dir, lockFile(sid)), { staleMs: LOCK_STALE_MS, at: ctx.now().toISOString(), now: () => ctx.now().getTime() });
}

/**
 * リクエストの間隔と cache の控えの行を castlist の本文にする。控えの行の gapMs（castlist 4.0.0 の前の名）を、API の intervalMs に写す。
 * id と送り手の時刻は替えないので、castlist 3.3 の間に積んだ行も、4.0.0 へ同じ中身で送る（castlist は本文の写しを前の名の鍵で組む）。
 */
export function gapBodyOf(sid: string, row: GapRow): { id: string, body: RequestIntervalInput } {
  const { id, at, gapMs, ...rest } = row;
  return { id, body: { by: claudeSessionRef(sid), ...rest, intervalMs: gapMs, at: new Date(at) } };
}

/** 控えた行に、新しい行を足す（同じ id は前の物を残す。送り手の時刻を替えないため）。 */
function addGaps(had: readonly PendingGap[] | undefined, rows: readonly GapRow[], sentAt: string): PendingGap[] {
  const out = [...had ?? []];
  const ids = new Set(out.map(g => g.row.id));
  for (const row of rows) {
    if (ids.has(row.id)) continue;
    ids.add(row.id);
    out.push({ sentAt, row });
  }
  return out;
}

/** 5xx（503 を除く。中の失敗）を受けた行の扱い（t-smmy）。1 回の取り込み（pushLocked の 1 回）を通して持つ。 */
interface Round {
  /** 今の控え（書いた物）。回の終わりに、5xx を受けた行の回数を足して書く。 */
  state: UsageState
  /** その会話を動かす AI の CLI（行の送り手の鍵の種類）。 */
  cli: Cli
  /** 5xx でない応答（200・201・400・409 など）を受けたか（castlist の DB が生きているか）。 */
  alive: boolean
  /** alive になる前の、5xx の続き。 */
  streak: number
  /** この回に送った行の結果（使用量の行は id、リクエストの間隔と cache の行は g- の id）。済んだ（送れた・断られて記録した）か、5xx で残したか。 */
  outcome: Map<string, { kind: 'gone' } | { kind: 'kept', code: number, error: string }>
  /** 確かめに使える行（まだ 5xx を受けていない行）: 間の attempts が 0 の行と、今送っている pending の行。 */
  fresh: { gaps: Item[], pending: Item[] }
}

/** 送る行 1 つ。 */
interface Item {
  key: string
  put: () => Promise<Reply>
  /** 404 を口の無いバージョンとみなすか（使用量は pending の初めの行だけ、間はどの行も）。 */
  old: boolean
  /** 断られた行（形の誤り・同じ id で違う本文）を記録する。 */
  refuse: (reply: Extract<Reply, { kind: 'refused' }>) => void
}

/** 送りをやめた訳。failing は、回の初めから 5xx が続いた（行に依らない落ち。その session だけをやめる）。 */
type Stop = 'down' | 'busy' | 'old' | 'failing';

/** 回の初めから 5xx がこれだけ続いたら、確かめの行を 1 つ送り、それも 5xx なら行に依らない落ちとみなす。 */
const STREAK_MAX = 3;

const newRound = (state: UsageState, cli: Cli): Round => ({ state, cli, alive: false, streak: 0, outcome: new Map(), fresh: { gaps: [], pending: [] } });

const untried = (round: Round) => (item: Item): boolean => !round.outcome.has(item.key);

/** 行を 1 つ送り、結果を回に書く。5xx はその行を残して ok（先へ進む）。 */
async function sendOne(round: Round, item: Item): Promise<'ok' | Stop> {
  const reply = await item.put();
  if (reply.kind === 'down' || reply.kind === 'busy') return reply.kind;
  if (reply.kind === 'refused') {
    if (reply.code === 404 && item.old) return 'old';
    if (reply.code >= 500) {
      round.outcome.set(item.key, { kind: 'kept', code: reply.code, error: reply.error });
      if (!round.alive) round.streak += 1;
      return 'ok';
    }
    // 断られた行は、送り直しても通らない。黙って済みにせず、記録に残して先へ進む（突き合わせの命令が違いを出す）。
    item.refuse(reply);
  }
  round.alive = true;
  round.outcome.set(item.key, { kind: 'gone' });
  return 'ok';
}

/**
 * 行を 1 つ送る。回の初めから 5xx が STREAK_MAX 行続いたら、まだ 5xx を受けていない行を 1 つ確かめに送る
 * （間の行が先: 使用量の行の続きなら、別の口・別の表に書く間の行の方が、同じ訳で落ちにくい。無ければ pending の残りの行）。
 * 間の口を持たないバージョン（404）なら、pending の残りの行で確かめる。確かめも 5xx か、確かめの行が無ければ failing。
 */
async function sendItem(round: Round, item: Item): Promise<'ok' | Stop> {
  const step = await sendOne(round, item);
  if (step !== 'ok' || round.alive || round.streak < STREAK_MAX) return step;
  for (const probe of [round.fresh.gaps.find(untried(round)), round.fresh.pending.find(untried(round))]) {
    if (probe === undefined) continue;
    const checked = await sendOne(round, probe);
    if (checked === 'down' || checked === 'busy') return checked;
    if (checked !== 'old') return round.alive ? 'ok' : 'failing';
  }
  return 'failing';
}

/** 行を順に送る（確かめで先に送った行は飛ばす）。やめたら、その訳。 */
async function sendItems(round: Round, items: readonly Item[]): Promise<'ok' | Stop> {
  for (const item of items) {
    if (round.outcome.has(item.key)) continue;
    const step = await sendItem(round, item);
    if (step !== 'ok') return step;
  }
  return 'ok';
}

/** 使用量の行を送る物。 */
function usageItem(ctx: Context, url: string, round: Round, row: PendingRow, old: boolean, wait?: () => number): Item {
  const sid = round.state.session;
  return {
    key: row.id,
    old,
    put: () => putUsage(ctx, url, row.id, bodyOf(sid, row.row, round.cli), new Date(row.sentAt), wait?.()),
    refuse: reply => ctx.state.append(REFUSED_FILE, { at: ctx.now().toISOString(), id: row.id, session: sid, code: reply.code, error: reply.error }),
  };
}

/** リクエストの間隔と cache の行を送る物。 */
function gapItem(ctx: Context, url: string, sid: string, gap: PendingGap, wait?: () => number): Item {
  const { id, body } = gapBodyOf(sid, gap.row);
  return {
    key: id,
    old: true,
    put: () => putRequestInterval(ctx, url, id, body, new Date(gap.sentAt), wait?.()),
    refuse: reply => ctx.state.append(GAP_REFUSED_FILE, { at: ctx.now().toISOString(), id, session: sid, code: reply.code, error: reply.error }),
  };
}

const fresh = (gap: PendingGap): boolean => (gap.attempts ?? 0) === 0;

/**
 * 控えた pending を送る。送り終えたら、5xx で残した行を retry に移し、読んだ所（files・ids・gapLast）を進める。
 * n には pending の行を全て足す（retry に移した行の id も使ったので、次の回の新しい行と重ねない）。送れた行の数を返す。
 * 途中でやめたら、控えは今のまま（口の無いバージョンなら、pending を捨てる。次の回に読み直す）。
 */
async function sendPending(ctx: Context, url: string, round: Round, wait?: () => number): Promise<number | Stop> {
  const { state } = round;
  const pending = state.pending;
  if (pending === undefined) return 0;
  const items = pending.rows.map((row, index) => usageItem(ctx, url, round, row, index === 0, wait));
  round.fresh = { gaps: (state.gapPending ?? []).filter(fresh).map(g => gapItem(ctx, url, state.session, g, wait)), pending: items };
  const step = await sendItems(round, items);
  round.fresh.pending = [];
  if (step === 'old') {
    round.state = withoutPending(state);
    writeUsageState(ctx, round.state);
  }
  if (step !== 'ok') return step;
  const kept = pending.rows.filter(row => round.outcome.get(row.id)?.kind === 'kept');
  const retry = [...state.retry ?? [], ...kept];
  round.state = {
    ...withoutPending(state),
    files: pending.files,
    ids: [...state.ids, ...pending.ids],
    n: state.n + pending.rows.length,
    ...(pending.gapLast === undefined ? {} : { gapLast: pending.gapLast }),
    ...(pending.codex === undefined ? {} : { codex: pending.codex }),
    ...(retry.length === 0 ? {} : { retry }),
  };
  writeUsageState(ctx, round.state);
  return pending.rows.length - kept.length;
}

/**
 * 使用量の行を済ませた後の送り: 間の attempts が 0 の行 → retry（使用量の 5xx の行）→ 間の attempts が 1 以上の行（間は合わせて GAP_SEND_MAX 行まで）。
 * 前に 5xx を受けた行を後に回すので、まだ送っていない行が先に出る。送れた行を控えから外し、5xx の行は残す。
 * 間の口の無いバージョン（404）なら、間の残りは全て残す（retry は送る）。応えない・混んでいる・5xx の続きなら、そこでやめる。
 */
async function sendRest(ctx: Context, url: string, round: Round, wait?: () => number): Promise<'ok' | Stop> {
  const { state } = round;
  const gaps = state.gapPending ?? [];
  const retry = state.retry ?? [];
  if (gaps.length === 0 && retry.length === 0) return 'ok';
  const sid = state.session;
  const taken = [...gaps.filter(fresh), ...gaps.filter(g => !fresh(g))].slice(0, GAP_SEND_MAX);
  const first = taken.filter(fresh).map(g => gapItem(ctx, url, sid, g, wait));
  const later = taken.filter(g => !fresh(g)).map(g => gapItem(ctx, url, sid, g, wait));
  round.fresh = { gaps: first, pending: [] };
  let step = await sendItems(round, first);
  const gapsOld = step === 'old';
  if (gapsOld) step = 'ok';
  if (step === 'ok') step = await sendItems(round, retry.map(row => usageItem(ctx, url, round, row, false, wait)));
  if (step === 'ok' && !gapsOld) step = await sendItems(round, later);
  const left = <T>(rows: T[], key: (row: T) => string): T[] => rows.filter(row => round.outcome.get(key(row))?.kind !== 'gone');
  const next: UsageState = { ...state };
  delete next.gapPending;
  delete next.retry;
  const gapPending = left(gaps, g => g.row.id);
  const kept = left(retry, row => row.id);
  round.state = { ...next, ...(gapPending.length === 0 ? {} : { gapPending }), ...(kept.length === 0 ? {} : { retry: kept }) };
  if (JSON.stringify(round.state) !== JSON.stringify(state)) writeUsageState(ctx, round.state);
  return step === 'old' ? 'ok' : step;
}

/**
 * 回の終わりに、この回に 5xx を受けた行（retry と間の控えの行）の回数に 1 を足す。数えるのは、回のどこかで 5xx でない応答を受けた時だけ
 * （DB が落ちて 5xx しか返らない回は、行のせいでないので数えない）。回数が MAX_ATTEMPTS に達した行は、諦めて断った行の記録へ移す（reason: expired。本文も書く）。
 */
function countAttempts(ctx: Context, round: Round): void {
  if (!round.alive) return;
  const { state } = round;
  const at = ctx.now().toISOString();
  const count = <T extends { sentAt: string, attempts?: number }>(rows: readonly T[] | undefined, key: (row: T) => string, file: string, record: (row: T) => object): T[] | undefined => {
    if (rows === undefined) return undefined;
    const out: T[] = [];
    for (const row of rows) {
      const got = round.outcome.get(key(row));
      if (got?.kind !== 'kept') {
        out.push(row);
        continue;
      }
      const attempts = (row.attempts ?? 0) + 1;
      if (attempts < MAX_ATTEMPTS) out.push({ ...row, attempts });
      else ctx.state.append(file, { at, id: key(row), session: state.session, code: got.code, error: got.error, reason: 'expired', attempts, sentAt: row.sentAt, ...record(row) });
    }
    return out;
  };
  const retry = count(state.retry, row => row.id, REFUSED_FILE, row => ({ row: row.row }));
  const gapPending = count(state.gapPending, g => g.row.id, GAP_REFUSED_FILE, g => ({ row: g.row }));
  const next: UsageState = { ...state };
  delete next.retry;
  delete next.gapPending;
  round.state = { ...next, ...(retry === undefined || retry.length === 0 ? {} : { retry }), ...(gapPending === undefined || gapPending.length === 0 ? {} : { gapPending }) };
  if (JSON.stringify(round.state) !== JSON.stringify(state)) writeUsageState(ctx, round.state);
}

/**
 * file のリクエストの間隔と cache の控え（gapLast）。在ればそれ。無く、もう読み進めていれば（入れた時にもう読み進めていた file）、
 * 読んだ所（from）までを 1 度だけ頭から読んで拾う（送らない）。
 */
function lastOf(state: UsageState, path: string, from: number, agent?: string): FileLast | undefined {
  const had = state.gapLast?.[path];
  if (had !== undefined || from === 0) return had;
  const read = readFrom(path, 0, from);
  return readGaps(read.lines, { ...(agent === undefined ? {} : { agent }), send: () => false }).last;
}

/** Codex CLI の会話の記録を読んだ数の累計に、この回の読みを足す。turn は、この回の読みの終わりの turn（読みは、前の turn から続けて読んである）。 */
function addMarks(had: CodexMarks | undefined, reading: CodexReading): CodexMarks {
  const unread = { ...had?.unread };
  for (const [reason, n] of Object.entries(reading.unread) as [UnreadReason, number][]) unread[reason] = (unread[reason] ?? 0) + n;
  const turn = reading.turn === undefined ? {} : { turn: reading.turn };
  return { usageLines: (had?.usageLines ?? 0) + reading.usageLines, turnsDone: (had?.turnsDone ?? 0) + reading.turnsDone, unread, ...turn };
}

async function pushLocked(ctx: Context, url: string, record: UsageSessionRecord, wait?: () => number): Promise<Pushed> {
  const round = newRound(readUsageState(ctx, record.session), record.cli ?? 'claude');
  try {
    return await pushRound(ctx, url, record, round, wait);
  }
  finally {
    countAttempts(ctx, round);
  }
}

/**
 * 取り込みの 1 回: 前の回の pending → 写しを読んだ新しい pending → 間の attempts が 0 の行 → retry → 間の attempts が 1 以上の行、の順に送る。
 * 回の初めから 5xx が続いた（failing）時は、その session だけをやめて none（片付けは次のセッションへ進む）。
 * Codex CLI の会話は、会話の記録（rollout）1 つだけを Codex の読み手で読む（subagent の file と、リクエストの間隔と cache の行は無い）。
 */
async function pushRound(ctx: Context, url: string, record: UsageSessionRecord, round: Round, wait?: () => number): Promise<Pushed> {
  const sid = record.session;
  let sent = 0;
  const done = (): Pushed => (sent > 0 ? { kind: 'ok', sent } : { kind: 'none' });
  const stopped = (step: Stop): Pushed => (step === 'failing' ? done() : { kind: step });
  // 使用量の行を送れた（ok）なら、後の送りがやめても、その結果のまま（送れた行の数を、片付けの数から落とさないため）。
  // 使用量の行が無い（none）時だけ、応えない・混んでいるをそのまま返す（片付けがそこで止まり、少し待って聞き直す）。
  const rest = async (): Promise<Pushed> => {
    const retry = round.state.retry ?? [];
    const step = await sendRest(ctx, url, round, wait);
    // retry で送れた（断られたも済みに数える。pending と同じ）行も、送った数に足す。
    sent += retry.filter(row => round.outcome.get(row.id)?.kind === 'gone').length;
    return sent === 0 && (step === 'down' || step === 'busy') ? { kind: step } : done();
  };
  const before = await sendPending(ctx, url, round, wait);
  if (typeof before !== 'number') return stopped(before);
  sent += before;
  const state = round.state;
  const transcript = transcriptOf(ctx, record);
  if (transcript === undefined) return rest();
  const skip = new Set([...state.ids, ...siblingIds(ctx, record)]);
  const files = { ...state.files };
  const gapFrom = { ...state.gapFrom };
  const gapLast = { ...state.gapLast };
  const requests: ApiRequest[] = [];
  const ids: string[] = [];
  const gaps: GapRow[] = [];
  let codex = state.codex;
  if (record.cli === 'codex') {
    const from = files[transcript] ?? 0;
    const read = readFrom(transcript, from);
    if (read.to !== from) {
      // 記録が短くなって頭から読み直した時は、数え直す（前の数に足すと 2 度数える）。前の turn も持ち越さない。
      const had = read.start === from ? codex : undefined;
      const reading = readCodexRequests(read.lines, { skip, ...(had?.turn === undefined ? {} : { turn: had.turn }) });
      requests.push(...reading.requests);
      ids.push(...reading.ids);
      files[transcript] = read.to;
      codex = addMarks(had, reading);
    }
  }
  const marks = codex === undefined ? {} : { codex };
  for (const file of record.cli === 'codex' ? [] : [{ path: transcript, agent: undefined }, ...agentFiles(transcript, sid)]) {
    const from = files[file.path] ?? 0;
    // 生きた数えが初めて読む file: 読んだ所を境にする（送り足しが先に書いていれば、それのまま）。
    gapFrom[file.path] ??= from;
    const agent = file.agent === undefined ? {} : { agent: file.agent };
    const last = lastOf(state, file.path, from, file.agent);
    if (last !== undefined) gapLast[file.path] = last;
    const read = readFrom(file.path, from);
    // 写しが短くなって頭から読み直した: 境を読み直した所まで下げる（下げないと、読み直したリクエストは数えても、境より前なので送らない）。
    if (read.start !== from) gapFrom[file.path] = Math.min(gapFrom[file.path] ?? read.start, read.start);
    if (read.to === from) continue;
    const reading = readRequests(read.lines, { skip, ...agent });
    for (const id of reading.ids) skip.add(id);
    requests.push(...reading.requests);
    ids.push(...reading.ids);
    files[file.path] = read.to;
    // リクエストの間隔と cache: 送るのは、この回に使用量として数えたリクエスト（ほかの session の写しは除く）で、境から後の物だけ。
    const counted = new Set(reading.ids);
    const border = gapFrom[file.path] ?? from;
    const g = readGaps(read.lines, { start: read.start, ...(read.start === from ? { last } : {}), ...agent, send: (id, offset) => counted.has(id) && offset >= border });
    gaps.push(...g.rows);
    gapLast[file.path] = g.last;
  }
  const rows = toRows(requests);
  const at = ctx.now().toISOString();
  const pendingGaps = addGaps(state.gapPending, gaps, at);
  const gapFields = { gapFrom, ...(pendingGaps.length === 0 ? {} : { gapPending: pendingGaps }) };
  if (rows.length === 0) {
    // API リクエストの無い行（人の入力・道具の結果）だけを読んだ時も、読んだ所は進める。
    const next: UsageState = { ...state, files, gapLast, ...gapFields, ...marks };
    if (JSON.stringify(next) !== JSON.stringify(state)) writeUsageState(ctx, next);
    round.state = next;
    return rest();
  }
  // 値段の表に無い model は、Claude Code と Codex CLI のどちらの会話でも控える（t-c45t。前は Codex を外していたので、Codex の額が黙って 0 で入った）。
  const unpriced = addUnpriced(state.unpriced, requests);
  round.state = {
    ...state,
    ...gapFields,
    ...(unpriced === undefined ? {} : { unpriced }),
    pending: { rows: rows.map((row, i) => ({ id: idOf(ctx, sid, state.n + i + 1), sentAt: at, row })), files, ids, gapLast, ...marks },
  };
  writeUsageState(ctx, round.state);
  const after = await sendPending(ctx, url, round, wait);
  if (typeof after !== 'number') return stopped(after);
  sent += after;
  return rest();
}

/** 控えの値段の表に無い model に、このリクエストの分を足す（前から在る model の時刻は替えない）。足す物が無ければ、前の控えのまま。 */
function addUnpriced(had: Record<string, string> | undefined, requests: readonly ApiRequest[]): Record<string, string> | undefined {
  const out = { ...had };
  for (const model of unpricedModels(requests)) out[model] ??= requests.filter(r => r.model === model).map(r => r.at).sort()[0]!;
  return Object.keys(out).length === 0 ? had : out;
}

/**
 * 値段の表に無い model（取り込みがセッションの控えに足した物）を、まだ知らせていなければ、台帳に 1 件で知らせる（t-8sad。表に足すまで、使った量の画面で額が 0 と出るため）。
 * 知らせ済みの控え（`usage/unpriced-told.jsonc`）は、どのセッションの分も 1 つなので、読んでから書くまでを 1 つの鍵（`usage/unpriced.lock`）の中でする（取れなければ、次の回）。
 * セッションの控えは読むだけ（取り込みは、送る行を控える時に、同じ書き込みで足す。セッションの鍵は取らない）。
 * 台帳に書けてから知らせ済みに足す（書けなければ控えずに誤りで終わり、次の回にもう 1 度書く）。台帳が使えない間（移している間）は何もしない。知らせの行を返す。
 */
export async function tellUnpriced(ctx: Context): Promise<string[]> {
  if (ledgerBlocked(ctx) !== undefined) return [];
  const held = takeLock(ctx, UNPRICED_LOCK);
  if (held === undefined) return [];
  let incident: ReturnType<typeof addIncident> | undefined;
  try {
    const told = new Set(ctx.state.read<{ models: string[] }>(UNPRICED_TOLD_FILE)?.models ?? []);
    const found = new Map<string, string>();
    for (const file of ctx.state.list('sessions')) {
      // 控えを 1 つ読めなくても、ほかのセッションの知らせを止めない（そのセッションは次の回）。
      try {
        const record = ctx.state.read<UsageSessionRecord>(`sessions/${file}.jsonc`);
        if (record === undefined) continue;
        for (const [model, at] of Object.entries(readUsageState(ctx, record.session).unpriced ?? {})) {
          const had = found.get(model);
          if (!told.has(model) && (had === undefined || at < had)) found.set(model, at);
        }
      }
      catch {
        // このセッションは次の回。
      }
    }
    if (found.size === 0) return [];
    const models = [...found.keys()].sort();
    incident = addIncident(ctx, {
      key: TPM_PARTY,
      source: 'watch',
      type: 'reliability',
      tags: ['値段の表'],
      text: `値段の表（roster の cli/src/usage.ts の PRICES）に無い model の API リクエストの額を 0 と数えた（castlist へ送る行の額も 0）: ${models.map(m => `${m}（${found.get(m)} から）`).join('・')}。表に足すまで、使った量の画面で額が $0.00 と出る（送った行の額は後から替わらない）`,
    });
    ctx.state.write(UNPRICED_TOLD_FILE, { models: [...told, ...models].sort() });
  }
  finally {
    dropFileLock(held);
  }
  // 仕事の出来事は、鍵を外した後に送る（castlist が答えない回に、鍵を持ったまま待たない）。
  await sendWork(ctx, incidentWork(ctx, incident));
  return [`台帳に書きました（#${incident.n}）: ${incident.text}`];
}

/** 誤りを呑んで、取り込みを 1 つ流す（hook と、メンバーを閉じる命令から。呼んだ命令を止めない）。 */
async function quietPush(ctx: Context, url: string, sid: string, wait?: () => number): Promise<Pushed> {
  try {
    return await pushUsage(ctx, url, sid, wait);
  }
  catch (e) {
    process.stderr.write(`roster: トークンの数の取り込み（${sid}）: ${(e as Error).message}\n`);
    return { kind: 'none' };
  }
}

/** セッションが終わる時の hook（roster castlist session-end）の、取り込みの分。castlist を設定していなければ何もしない。 */
export async function pushOnEnd(ctx: Context, sid: string): Promise<void> {
  const url = castlistUrl(ctx);
  if (url !== undefined) await quietPush(ctx, url, sid);
}

/** メンバーを閉じる命令（roster close）の、取り込みの分: そのメンバーの起こしの session を、閉じる前に取り込む。 */
export async function pushLaunch(ctx: Context, role: RoleRecord): Promise<void> {
  const url = castlistUrl(ctx);
  if (url === undefined || role.launch === undefined) return;
  const launched = ctx.state.read<{ sessions?: string[] }>(`launches/${safe(role.launch)}.jsonc`);
  for (const sid of launched?.sessions ?? []) {
    const pushed = await quietPush(ctx, url, sid);
    if (pushed.kind === 'down' || pushed.kind === 'busy' || pushed.kind === 'old') return;
  }
}

/**
 * セッションを回る順: 起こしごとに、起こしの控えの並び（古い順）。同じ起こしの session が写しを分け合う時（fork）、分け合うリクエストは、先に起こした session に付く。
 * from（前の回に、時間の上限で止めた所）が在れば、そのセッションから回る。
 */
export function sweepOrder(ctx: Pick<Context, 'state'>, from?: string): string[] {
  const names = ctx.state.list('sessions');
  const known = new Set(names);
  const ordered: string[] = [];
  const placed = new Set<string>();
  for (const name of names) {
    if (placed.has(name)) continue;
    const record = ctx.state.read<UsageSessionRecord>(`sessions/${name}.jsonc`);
    for (const sid of record === undefined ? [name] : launchSessions(ctx, record)) {
      const s = safe(sid);
      if (known.has(s) && !placed.has(s)) {
        placed.add(s);
        ordered.push(s);
      }
    }
    if (!placed.has(name)) {
      placed.add(name);
      ordered.push(name);
    }
  }
  const at = from === undefined ? -1 : ordered.indexOf(from);
  return at <= 0 ? ordered : [...ordered.slice(at), ...ordered.slice(0, at)];
}

/**
 * まだ送っていないセッションを、全て取り込む。budgetMs を過ぎたら、残りは次の回（done は false・next は次に回るセッション）。castlist が応えない・古いバージョンなら、そこでやめる。
 * 1 つの送りを待つのも、残りの時間まで（castlist が繋がりを受けたまま答えない時に、上限を越えて待たない）。
 */
export async function sweepUsage(ctx: Context, url: string, budgetMs: number, from?: string): Promise<{ sent: number, done: boolean, next?: string, stopped?: 'down' | 'busy' | 'old' }> {
  const started = Date.now();
  const left = (): number => Math.max(1, Math.ceil((budgetMs - (Date.now() - started)) / 1000));
  const wait = Number.isFinite(budgetMs) ? left : undefined;
  let sent = 0;
  for (const name of sweepOrder(ctx, from)) {
    if (Date.now() - started > budgetMs) return { sent, done: false, next: name };
    const pushed = await quietPush(ctx, url, name, wait);
    if (pushed.kind === 'ok') sent += pushed.sent;
    if (pushed.kind === 'down' || pushed.kind === 'busy' || pushed.kind === 'old') return { sent, done: false, next: name, stopped: pushed.kind };
  }
  return { sent, done: true };
}

/**
 * TPM メンバーの側の片付け（TPM メンバーが名乗る時と、送る命令を打つ時に呼ぶ）。1 時間に 1 度、まだ送っていないセッションを全て取り込む。
 * 長く続く TPM メンバーのセッション・終わる時の hook が届かなかったセッション・前のバージョンで始まったセッションを、ここで拾う。
 * 送れずに控えた仕事の出来事（work/pending.jsonc）も、同じ回に送り直す（commands/work.ts の flushWork）。
 * メッセージの片付け（tidyMail）とは別に判じる（写しの遅れの条件に依らない）。誤りでも、何も出さずに終わる（呼んだ命令を止めない）。
 * 全て取り込めた時は 1 時間後まで聞かない。時間の上限で残った分は、次の命令で、止めたセッションから続ける。castlist が答えない・混んでいる時は、5 分待つ。
 * 取り込みの後に、Codex CLI の会話の記録の読めない所（tellCodexMarks）と、値段の表に無い model（tellUnpriced）を台帳に書く（castlist が応えない回・取り込みが誤りで終わった回も）。
 * 書いた件の知らせの行を返す。
 */
export async function tidyUsage(ctx: Context, options: { force?: boolean } = {}): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  let url: string | undefined;
  let checked: UsageCheck | undefined;
  try {
    url = castlistUrl(ctx);
    if (url === undefined) return [];
    checked = ctx.state.read<UsageCheck>(CHECK_FILE);
  }
  catch {
    // 呼んだ命令を止めない（設定の URL の形が違う・控えを読めない。判じられないので、この回は何もしない）。
    return [];
  }
  if (options.force !== true && checked !== undefined) {
    const now = ctx.now().getTime();
    const wait = checked.retryAt !== undefined ? now < Date.parse(checked.retryAt) : now - Date.parse(checked.at) < USAGE_CHECK_EVERY_MS;
    if (wait) return [];
  }
  try {
    const swept = await sweepUsage(ctx, url, USAGE_BUDGET_MS, checked?.next);
    // 送れずに控えた仕事の出来事（commands/work.ts）も、ここで送り直す。castlist が答えない・混んでいる時は、聞かない（同じ回に 2 度待たない）。
    // 送り直しの誤り（控えの鍵が取れない など）は、使用量の片付けの控えを書くのを止めない。
    if (swept.stopped !== 'down' && swept.stopped !== 'busy') await flushWork(ctx, url, WORK_BUDGET_MS).catch(() => undefined);
    // 子が送れなかった圧縮の出来事（commands/compacted.ts）も送り直す（同じ id・本文・時刻）。
    if (swept.stopped !== 'down' && swept.stopped !== 'busy') await flushCompactions(ctx, url).catch(() => undefined);
    // 送れずに控えた待ち（wait-send.ts。t-5f7p）も送り直す（同じ id・本文。替えてから 24 時間を過ぎた物は送らずに消す）。
    if (swept.stopped !== 'down' && swept.stopped !== 'busy') await flushWaits(ctx, url, WAIT_BUDGET_MS).catch(() => undefined);
    const at = ctx.now().toISOString();
    // 全て回った・古いバージョンの castlist（上がるまで何度聞いても同じ）: 1 時間待つ。
    if (swept.done || swept.stopped === 'old') ctx.state.write(CHECK_FILE, { at } satisfies UsageCheck);
    // castlist が答えない・混んでいる: 続けて聞かず、少し待つ（TPM メンバーの命令のたびに、送りの時間切れを待たないため）。
    else if (swept.stopped !== undefined) ctx.state.write(CHECK_FILE, { at: checked?.at ?? at, retryAt: new Date(ctx.now().getTime() + USAGE_RETRY_MS).toISOString(), ...(swept.next === undefined ? {} : { next: swept.next }) } satisfies UsageCheck);
    // 時間の上限で止めた: 次の命令で、止めたセッションから続ける。
    else ctx.state.write(CHECK_FILE, { at: checked?.at ?? at, retryAt: at, ...(swept.next === undefined ? {} : { next: swept.next }) } satisfies UsageCheck);
  }
  catch {
    // 呼んだ命令を止めない。
  }
  const lines: string[] = [];
  try {
    lines.push(...await tellCodexMarks(ctx));
  }
  catch {
    // 呼んだ命令を止めない（台帳に書けなかった印は残り、次の回にもう 1 度書く）。
  }
  try {
    lines.push(...await tellUnpriced(ctx));
  }
  catch {
    // 呼んだ命令を止めない（知らせていない model は控えに残り、次の回にもう 1 度書く）。
  }
  return lines;
}

/** 使った量の行が 1 つも無い会話を知らせる線: 終わった turn がこの数より少ない間は知らせない（途中でやめた turn・試しの 1 turn は、形が合っていても使った量の行が無いことがある）。 */
export const NO_USAGE_TURNS = 2;

/** 知らせる訳と、台帳に書く文（セッションの名の前まで）。 */
type MarkReason = UnreadReason | 'none' | 'model';
const UNREAD_NAMES: Readonly<Record<UnreadReason, string>> = { at: '時刻', model: 'model', id: 'id', usage: 'usage の欄', tokens: 'トークンの数' };
const UNREAD_REASONS = Object.keys(UNREAD_NAMES) as UnreadReason[];
/** 台帳の文に並べるセッションの名の上限（越えた分は数で出す）。 */
const MARK_NAMES_MAX = 10;

/** 控えの、Codex CLI の会話の記録を読んだ数（送る途中の読みが在れば、それを含む数）。 */
export const marksOf = (state: UsageState): CodexMarks | undefined => state.pending?.codex ?? state.codex;

/** その控えで、まだ知らせていない訳。modelUnreadable は、セッションの控えの印（guard が書く）。 */
function untold(state: UsageState, modelUnreadable: boolean): Map<MarkReason, number> {
  const marks = marksOf(state);
  const told = state.codexTold ?? {};
  const out = new Map<MarkReason, number>();
  for (const reason of UNREAD_REASONS) {
    const n = marks?.unread[reason] ?? 0;
    // セッションごと・訳ごとに 1 度だけ（形が替わった後の長い会話で、片付けの回ごとに同じ訳の件を並べない。今の数は usage-check が出す）。
    if (n > 0 && told.unread?.[reason] === undefined) out.set(reason, n);
  }
  if (marks !== undefined && marks.usageLines === 0 && marks.turnsDone >= NO_USAGE_TURNS && told.none !== true) out.set('none', marks.turnsDone);
  if (modelUnreadable && told.model !== true) out.set('model', 1);
  return out;
}

function markText(reason: MarkReason, hits: { name: string, n: number }[]): string {
  const names = hits.slice(0, MARK_NAMES_MAX).map(h => (reason === 'model' ? h.name : `${h.name}（${h.n}${reason === 'none' ? ' turn' : ' 行'}）`)).join('・');
  const sessions = `セッション ${hits.length}: ${names}${hits.length > MARK_NAMES_MAX ? `・ほか ${hits.length - MARK_NAMES_MAX}` : ''}`;
  const why = 'Codex CLI のバージョンが上がって、記録の形が替わった見込み';
  if (reason === 'model') return `Codex CLI のメンバーの model と effort を、会話の記録（rollout）から読めなかった（${sessions}）。castlist には model 不明と出る。${why}`;
  if (reason === 'none') return `Codex CLI の会話の記録（rollout）に、turn が ${NO_USAGE_TURNS} つ以上終わったのに、使った量の行が 1 つも無い（${sessions}）。その会話のトークンの数は castlist に無い。${why}（行の種類の名）`;
  return `Codex CLI の会話の記録（rollout）の使った量の行で、${UNREAD_NAMES[reason]}を読めなかった（${sessions}）。その行のトークンの数は castlist へ送っていない（0 としても送らない）。${why}`;
}

/**
 * Codex CLI の会話の記録の読めない所（取り込みが控えに残した数と、guard がセッションの控えに残した model 不明の印）を、台帳に書いて知らせる（AI-82）。
 * 1 回につき、訳ごとに 1 件（当たったセッションの名を並べる。バージョンを上げて形が替わると、その後の会話が全て当たるため）。書けてから、セッションごとに知らせた所を控える
 * （書けなければ控えずに誤りで終わり、次の回にもう 1 度書く）。控えを書くので、セッションごとの鍵を取る（取れないセッションは、次の回）。
 * 読めなかった行・使った量の行が無い・model を読めないは、どれもセッションごと（読めなかった行は訳ごと）に 1 度だけ。
 * castlist には聞かない（仕事の出来事は、鍵を外した後に、書けた件をまとめて 1 度送る。送りは中で誤りを呑む）。台帳が使えない間（移している間）は何もしない。知らせの行を返す。
 */
export async function tellCodexMarks(ctx: Context): Promise<string[]> {
  if (ledgerBlocked(ctx) !== undefined) return [];
  const locked: HeldLock[] = [];
  const found = new Map<MarkReason, { sid: string, name: string, n: number }[]>();
  const lines: string[] = [];
  const works: PendingWork[] = [];
  try {
    for (const file of ctx.state.list('sessions')) {
      // 控えを 1 つ読めなくても、ほかのセッションの知らせを止めない（そのセッションは次の回）。
      try {
        const record = ctx.state.read<UsageSessionRecord & { modelUnreadable?: boolean }>(`sessions/${file}.jsonc`);
        if (record?.cli !== 'codex') continue;
        const sid = record.session;
        // 鍵を取る前に見る（当たらないセッションの鍵は取らない）。当たったら、鍵の中で読み直す。
        if (untold(readUsageState(ctx, sid), record.modelUnreadable === true).size === 0) continue;
        const held = takeLock(ctx, sid);
        if (held === undefined) continue;
        locked.push(held);
        for (const [reason, n] of untold(readUsageState(ctx, sid), record.modelUnreadable === true)) found.set(reason, [...found.get(reason) ?? [], { sid, name: record.name, n }]);
      }
      catch {
        // このセッションは次の回。
      }
    }
    for (const [reason, hits] of found) {
      const incident = addIncident(ctx, { key: TPM_PARTY, source: 'watch', type: 'reliability', tags: ['Codexの記録'], text: markText(reason, hits) });
      for (const hit of hits) {
        const state = readUsageState(ctx, hit.sid);
        const told = state.codexTold ?? {};
        const next: CodexTold = reason === 'none' ? { ...told, none: true } : reason === 'model' ? { ...told, model: true } : { ...told, unread: { ...told.unread, [reason]: hit.n } };
        writeUsageState(ctx, { ...state, codexTold: next });
      }
      works.push(...incidentWork(ctx, incident));
      lines.push(`台帳に書きました（#${incident.n}）: ${incident.text}`);
    }
  }
  finally {
    for (const held of locked) dropFileLock(held);
    // 仕事の出来事は、鍵を外した後に、書けた件をまとめて 1 度で送る（castlist が答えない回に、鍵を持ったまま訳の数だけ待たない。途中で書けずに終わった回も、書けた件は送る）。
    await sendWork(ctx, works);
  }
  return lines;
}

/** 突き合わせの 1 行（セッション 1 つ）。 */
interface Compared {
  name: string
  direct: { apiRequestCount: number, costMicroUsd: number }
  stored: { apiRequestCount: number, costMicroUsd: number }
}

const dollars = (micro: number): string => (micro / 1_000_000).toFixed(2);

/** castlist の、そのセッションの行を、窓の内で全て読む。 */
async function storedRows(ctx: Context, url: string, sessionId: string, from: Date, to: Date): Promise<StoredRow[] | Exclude<Reply, { kind: 'ok' }>> {
  const rows: StoredRow[] = [];
  let nextToken: string | undefined;
  do {
    const reply = await listUsage(ctx, url, { from, to, sessionId, ...(nextToken === undefined ? {} : { nextToken }) });
    if (reply.kind !== 'ok') return reply;
    const body = reply.body as { usage: StoredRow[], nextToken?: string };
    // 2.5.0 の行は前の名と新しい名を持ち、3.0.0 の行は新しい名だけを持つ。どちらも新しい名で読む。
    rows.push(...body.usage.map(row => withNewNames(row)));
    nextToken = body.nextToken;
  } while (nextToken !== undefined);
  return rows;
}

/** その時刻の、時の初め（UTC）。 */
const hourOf = (at: Date): Date => new Date(Math.floor(at.getTime() / USAGE_CHECK_EVERY_MS) * USAGE_CHECK_EVERY_MS);

/** 突き合わせの窓の長さの上限（castlist の ListUsage の窓の上限と同じ）。 */
const WINDOW_DAYS = 31;

/**
 * 突き合わせ（roster castlist usage-check）: 窓の内の API リクエストを、session の記録から直に数えた値と、castlist の行の合計を、セッションごとに並べる。
 * 数える関数は取り込みと同じなので、違いは、取り込み（どこまで読んだか・送り直し・時の境）の誤りか、まだ送っていない分を表す。
 * ただし値段の表は今の物で数えるので、表に後から足した model を額 0 で送った行も、額の違いに出る（送った行の額は替わらない）。
 * 既定の窓は、今から 31 日前〜1 時間前（直近の 1 時間は、まだ送っていない分が在りうる）。窓の端は、時の境（UTC）に切り下げる。違いが在れば、最後の行に数を出す。
 */
export async function usageCheck(ctx: Context, options: { from?: string, to?: string }): Promise<string[]> {
  const url = castlistUrl(ctx);
  if (url === undefined) return ['castlist を設定していないので、突き合わせる物が無い'];
  const now = ctx.now().getTime();
  const given = { to: new Date(options.to ?? now - USAGE_CHECK_EVERY_MS), from: options.from === undefined ? undefined : new Date(options.from) };
  if (Number.isNaN(given.to.getTime()) || (given.from !== undefined && Number.isNaN(given.from.getTime()))) return ['--from・--to は、読める時刻（2026-11-27T00:00:00Z など）にしてください'];
  // 窓の端は、時の境（UTC）に揃える。castlist の行は UTC の時をまたがず（今は 10 分の枠ごと。前のバージョンの行は 1 時間ごと）、窓に入るかは
  // 行の終わりの時刻で決まるので、時の途中で切ると、端の行（前のバージョンの 1 時間の行）が、記録の側と castlist の側で食い違う。
  const to = hourOf(given.to);
  const from = hourOf(given.from ?? new Date(to.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000));
  if (to.getTime() - from.getTime() > WINDOW_DAYS * 24 * 60 * 60 * 1000) return [`窓（--from から --to）は ${WINDOW_DAYS} 日までにしてください`];
  const inWindow = (at: string): boolean => at >= from.toISOString() && at < to.toISOString();
  const compared: Compared[] = [];
  const missing: string[] = [];
  const unpriced = new Set<string>();
  // Codex CLI の会話の記録で、読めなかった使った量の行と、使った量の行が 1 つも無いセッション（窓で絞らず、記録の全体。台帳への知らせ（tellCodexMarks）と同じ数え方）。
  const unread = { lines: 0, sessions: 0, none: 0 };
  // 同じ起こしの session は、写しを分け合うことが在る（resume・fork）。分け合うリクエストは、取り込みが実際に付けたセッション（そのセッションの控えの id）に数える。
  // まだ取り込んでいないリクエストは、取り込みと同じ順（sweepOrder。起こしの古い順）で、先に読んだセッションに数える。
  const owner = new Map<string, string>();
  const records = sweepOrder(ctx)
    .map(name => ctx.state.read<UsageSessionRecord>(`sessions/${name}.jsonc`))
    .filter((s): s is UsageSessionRecord => s !== undefined);
  for (const record of records) {
    for (const id of countedIds(readUsageState(ctx, record.session))) if (!owner.has(id)) owner.set(id, record.session);
  }
  const seenByLaunch = new Map<string, Set<string>>();
  for (const record of records) {
    const transcript = transcriptOf(ctx, record);
    let requests: ApiRequest[] = [];
    if (transcript === undefined) missing.push(record.name);
    else {
      const seen = seenByLaunch.get(record.launch ?? record.session) ?? new Set<string>();
      seenByLaunch.set(record.launch ?? record.session, seen);
      const mine = (id: string): boolean => (owner.get(id) ?? (seen.has(id) ? undefined : record.session)) === record.session;
      const codex = record.cli === 'codex';
      for (const file of [{ path: transcript, agent: undefined }, ...(codex ? [] : agentFiles(transcript, record.session))]) {
        const lines = readFrom(file.path, 0).lines;
        const read = codex ? readCodexRequests(lines) : undefined;
        const reading = read ?? readRequests(lines, file.agent === undefined ? {} : { agent: file.agent });
        if (read !== undefined) {
          const n = Object.values(read.unread).reduce((sum, v) => sum + v, 0);
          unread.lines += n;
          if (n > 0) unread.sessions += 1;
          if (read.usageLines === 0 && read.turnsDone >= NO_USAGE_TURNS) unread.none += 1;
        }
        requests.push(...reading.requests.filter(r => mine(r.id)));
        for (const id of reading.ids) seen.add(id);
      }
      requests = requests.filter(r => inWindow(r.at));
    }
    for (const model of unpricedModels(requests)) unpriced.add(model);
    const stored = await storedRows(ctx, url, record.id, from, to);
    if (!Array.isArray(stored)) {
      if (stored.kind === 'refused') return [`castlist（${url}）が断りました（${stored.code}: ${stored.error}）`];
      return [`castlist（${url}）が応えないので、突き合わせをやめました`];
    }
    const direct = sumRows(toRows(requests));
    const sum = sumRows(stored);
    if (direct === undefined && sum === undefined) continue;
    compared.push({
      name: record.name,
      direct: { apiRequestCount: direct?.apiRequestCount ?? 0, costMicroUsd: direct?.costMicroUsd ?? 0 },
      stored: { apiRequestCount: sum?.apiRequestCount ?? 0, costMicroUsd: sum?.costMicroUsd ?? 0 },
    });
  }
  const differ = compared.filter(c => c.direct.apiRequestCount !== c.stored.apiRequestCount || c.direct.costMicroUsd !== c.stored.costMicroUsd);
  const total = (pick: (c: Compared) => { apiRequestCount: number, costMicroUsd: number }): string => `${compared.reduce((n, c) => n + pick(c).apiRequestCount, 0)} リクエスト・${dollars(compared.reduce((n, c) => n + pick(c).costMicroUsd, 0))} ドル`;
  const refused = ctx.state.lines<{ id: string }>(REFUSED_FILE).length;
  return [
    `窓: ${from.toISOString()} 〜 ${to.toISOString()}（API リクエストの時刻。端は時の境）`,
    `セッション: ${compared.length}（記録から直に数えた: ${total(c => c.direct)}／castlist の行の合計: ${total(c => c.stored)}）`,
    ...differ.map(c => `違い: ${c.name} 記録 ${c.direct.apiRequestCount} リクエスト・${dollars(c.direct.costMicroUsd)} ドル／castlist ${c.stored.apiRequestCount} リクエスト・${dollars(c.stored.costMicroUsd)} ドル`),
    ...(missing.length === 0 ? [] : [`写しが見つからないセッション（30 日で消えた・ほかの環境で動いた）: ${missing.length}（castlist の行だけを数えた）`]),
    ...(unpriced.size === 0 ? [] : [`値段の表に無い model（額を 0 で数えた）: ${[...unpriced].join('・')}`]),
    ...(unread.lines === 0 ? [] : [`Codex CLI の会話の記録（rollout）で読めなかった、使った量の行: ${unread.lines}（セッション ${unread.sessions}。数に入れていない）`]),
    ...(unread.none === 0 ? [] : [`使った量の行が 1 つも無い Codex CLI のセッション（turn が ${NO_USAGE_TURNS} つ以上終わっている）: ${unread.none}`]),
    ...(refused === 0 ? [] : [`castlist が断った行: ${refused}（状態の folder の ${REFUSED_FILE}）`]),
    differ.length === 0 ? '合った: どのセッションも、API リクエストの数と額が一致' : `合わないセッション: ${differ.length}（まだ送っていない分なら、roster castlist usage の後に、もう 1 度。値段の表に後から足した model を額 0 で送った行なら、送り直しても合わない）`,
  ];
}
