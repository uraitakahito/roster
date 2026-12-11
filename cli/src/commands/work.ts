// 仕事の出来事（レビューを返した・依頼書を終えた・merge した・台帳の件を起こした）を、castlist の仕事の表（PutWork。castlist 3.1.0 から）へ送る（t-ytmq）。
// 送るのは、roster report review・roster report done・roster report merged・roster report incident の 4 つの命令だけ。
// castlist を設定していなければ何もしない。送れなくても、呼んだ命令は止めない（castlist が止まっている・古い版でも、命令の仕事は済ませる）。
//
// 控え（状態の folder）:
// - work/pending.jsonc: 送る前に書く、送る行（id・送り手の時刻・本文・試した回数・初めて控えた時刻）。送れた行は消す。送れなかった行は残し、
//   TPM メンバーの側の 1 時間に 1 度の片付け（usage.ts の tidyUsage）が、同じ id と同じ送り手の時刻で送り直す
//   （castlist は、同じ id で同じ本文なら 200、違えば 409。本文の写しに送り手の時刻も入る）。
//   残すのは、castlist が応えない・混んでいる・中の失敗（5xx）・仕事の口を持たない版（404）・by のセッションを引けない（400 の ref-not-found）時。
//   レビューの行で、頼んだメンバーの session が分からない物（この版より前の頼み）も、by の無いまま残し、送り直す時に引き直す。
//   試した回数が MAX_ATTEMPTS に達した・初めて控えてから MAX_AGE_MS を過ぎた行は、諦めて work-refused.jsonl に移す（控えが際限なく育たないように）。
// - work/pending.lock: 控えの鍵。同時に書くメンバーが、互いの行を消さないように。
// - work-refused.jsonl: castlist が、ほかの訳（形の誤り・同じ id で違う本文など）で断った行と、諦めた行。送り直しても通らないので、控えから外してここに残す。
// - work/live-since.jsonc: 初めて送れた時刻（後で、この時刻より前の出来事を記録から送り足す時の境）。
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Context } from '../context.ts';
import { castlistUrl, issuerOf, launchSession, putWork, claudeSessionRef, type Reply, type WorkInput } from '../castlist.ts';
import { parsePullName, readReviews, sameTarget, type Review } from '../reviews.ts';
import type { Party } from '../party.ts';

/** 送る行の控え。 */
export const WORK_PENDING_FILE = 'work/pending.jsonc';
/** castlist が断った行と、諦めた行の記録。 */
export const WORK_REFUSED_FILE = 'work-refused.jsonl';
/** 初めて送れた時刻の控え。 */
export const WORK_LIVE_FILE = 'work/live-since.jsonc';
/** 控えの鍵。 */
export const WORK_LOCK_FILE = 'work/pending.lock';
/** 鍵を、取った process が落ちて残した物とみなすまでの長さ（ミリ秒）。控えを書く間だけ持つので短い。 */
const LOCK_STALE_MS = 30 * 1000;
/** 鍵を待つ長さ（ミリ秒）。 */
const LOCK_WAIT_MS = 5000;
/** 命令の中で送る時に、行 1 つ（by を引く問いも合わせて）に掛けてよい秒（castlist が答えない時に、命令を長く止めない）。 */
const INLINE_SECONDS = 6;
/** 上限の無い送り直し（roster castlist usage）で、1 つの要求を待つ秒。 */
const REQUEST_SECONDS = 6;
/** 片付けが送り直しに掛けてよい時間（ミリ秒）。 */
export const WORK_BUDGET_MS = 3000;
/** 行を試す回数の上限。超えたら諦める（1 時間に 1 度の片付けで、ほぼ 1 日）。 */
export const MAX_ATTEMPTS = 24;
/** 初めて控えてから諦めるまでの長さ（ミリ秒）。 */
export const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 控えに書く本文（時刻は字）。by が無いのは、頼んだメンバーの session がまだ分からないレビューの行だけ。 */
export type StoredWork = Omit<WorkInput, 'by' | 'occurredAt'> & { by?: string, occurredAt: string };

/** 送る行 1 つ。review は、レビューの行の頼みの番号（by を引き直す時に使う）。attempts は試して残した回数、queuedAt は初めて控えた時刻。 */
export interface PendingWork {
  id: string
  sentAt: string
  body: StoredWork
  review?: number
  attempts?: number
  queuedAt?: string
}

/** 送り 1 つの結果。sent は送れた（200・201）、kept は控えに残す、refused は断られた・諦めた（控えから外す）。stop は、続けて送っても通らない（応えない・古い版）。 */
type Outcome = { kind: 'sent' } | { kind: 'kept', stop: boolean, tried: boolean } | { kind: 'refused', code?: number, error: string, reason?: 'unresolved' | 'expired' };

/** 送り直しの結果。unresolved は、残った行のうち by の無いレビューの行。 */
export interface Flushed {
  sent: number
  kept: number
  refused: number
  unresolved: number
}

/** 1 回の送り（命令 1 つ・片付け 1 回）の中で 1 度だけ読む物（頼みの記録と送った記録）。 */
export interface WorkReads {
  /** 頼みの記録（reviews/）。 */
  reviews: () => Review[]
  /** 送った記録（log.jsonl）の行。 */
  log: () => { id?: string, at?: string, key?: string, heading?: string, text?: string, sender?: Party }[]
}

/** 頼みの記録と送った記録を、初めに要った時に 1 度だけ読む。 */
export function workReads(ctx: Context): WorkReads {
  let reviews: Review[] | undefined;
  let log: ReturnType<WorkReads['log']> | undefined;
  return {
    reviews: () => reviews ??= readReviews(ctx),
    log: () => log ??= ctx.state.lines('log.jsonl'),
  };
}

/** 行の id: `w-<issuer の hash>-<種類>-<番号か id>`（トークンの数の行の id と同じ作り）。 */
export function workId(ctx: Pick<Context, 'state'>, what: 'review' | 'msg' | 'incident', n: string | number): string {
  return `w-${createHash('sha256').update(issuerOf(ctx)).digest('hex').slice(0, 8)}-${what}-${n}`;
}

/** 自分の session の鍵の付随する id（$CLAUDE_CODE_SESSION_ID。無ければ undefined）。 */
export function ownSession(ctx: Pick<Context, 'env'>): string | undefined {
  const sid = ctx.env.CLAUDE_CODE_SESSION_ID;
  return sid === undefined || sid === '' ? undefined : claudeSessionRef(sid);
}

/** 控えの行の一覧。 */
export const readPendingWork = (ctx: Pick<Context, 'state'>): PendingWork[] => ctx.state.read<{ items?: PendingWork[] }>(WORK_PENDING_FILE)?.items ?? [];

/** 少し待つ（鍵を待つ間。ほかの処理を止めないよう、非同期で待つ）。 */
const pause = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** 鍵の file の、今の中身と印（中身の字・inode・書いた時刻）。無ければ undefined。 */
function lockSeen(file: string): { text: string, ino: number, mtimeMs: number } | undefined {
  try {
    const s = statSync(file);
    return { text: readFileSync(file, 'utf8'), ino: s.ino, mtimeMs: s.mtimeMs };
  }
  catch {
    return undefined;
  }
}

/**
 * 鍵が、取った process が落ちて残した物か。中身の時刻（at）が古い物。中身が空・読めない物（書いている途中かもしれない）は、取られているとみなし、
 * file の書いた時刻が古い時だけ残った物とみなす。
 */
function staleLock(seen: { text: string, mtimeMs: number }, now: number): boolean {
  try {
    const at = (JSON.parse(seen.text) as { at?: unknown }).at;
    if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) return now - Date.parse(at) >= LOCK_STALE_MS;
  }
  catch {
    // 空・読めない: 下の書いた時刻で決める。
  }
  return Date.now() - seen.mtimeMs >= LOCK_STALE_MS;
}

/**
 * 控えの鍵を取る。鍵は、隣に書き終えた file を link で置く（在れば失敗するので 1 人だけが取れ、中身の無い鍵は生まれない）。
 * 残った鍵は、消す前に読み直し、中身と印が見た時と同じ時だけ消す（その間に別の process が取り直した鍵を消さない）。取れれば、鍵の中身を返す。
 */
async function takeLock(ctx: Pick<Context, 'state' | 'now'>): Promise<string> {
  const file = join(ctx.state.dir, WORK_LOCK_FILE);
  mkdirSync(dirname(file), { recursive: true });
  const text = JSON.stringify({ at: ctx.now().toISOString(), pid: process.pid, token: createHash('sha256').update(`${process.pid}-${Date.now()}-${Math.random()}`).digest('hex').slice(0, 16) });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, text);
  const started = Date.now();
  try {
    for (;;) {
      try {
        linkSync(tmp, file);
        return text;
      }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
      const seen = lockSeen(file);
      if (seen !== undefined && staleLock(seen, ctx.now().getTime())) {
        const again = lockSeen(file);
        if (again !== undefined && again.text === seen.text && again.ino === seen.ino && again.mtimeMs === seen.mtimeMs) unlinkSync(file);
        continue;
      }
      if (Date.now() - started > LOCK_WAIT_MS) throw new Error(`${WORK_PENDING_FILE} の鍵（${WORK_LOCK_FILE}）が取れない`);
      await pause(50);
    }
  }
  finally {
    unlinkSync(tmp);
  }
}

/** 取った鍵を外す（中身が自分の物の時だけ）。 */
function dropLock(ctx: Pick<Context, 'state'>, text: string): void {
  const file = join(ctx.state.dir, WORK_LOCK_FILE);
  if (lockSeen(file)?.text === text) unlinkSync(file);
}

/** 控えの鍵を取って、控えを書き替える（同時に送るメンバーが、互いの行を消さないように）。鍵が取れなければ誤り（呼ぶ側が呑む）。 */
async function editPending(ctx: Pick<Context, 'state' | 'now'>, edit: (items: PendingWork[]) => PendingWork[]): Promise<void> {
  const held = await takeLock(ctx);
  try {
    const items = edit(readPendingWork(ctx));
    if (items.length === 0) ctx.state.remove(WORK_PENDING_FILE);
    else ctx.state.write(WORK_PENDING_FILE, { items });
  }
  finally {
    dropLock(ctx, held);
  }
}

/** castlist が断った訳が、by のセッションを引けない（ref-not-found）か。castlist は訳の字だけを返す（日本語と英語の両方を見る）。 */
export const refNotFound = (error: string): boolean => error.includes('鍵の付随する id に無い') || error.includes('is not among the key bindings');

/** 答えを結果にする。 */
function outcomeOf(reply: Reply): Outcome {
  if (reply.kind === 'ok') return { kind: 'sent' };
  if (reply.kind === 'down' || reply.kind === 'busy') return { kind: 'kept', stop: true, tried: true };
  // 仕事の口を持たない版（404）: castlist の版が上がるまで残す。
  if (reply.code === 404) return { kind: 'kept', stop: true, tried: true };
  // by のセッションを、まだ castlist が知らない（登録の前に送った）: 後で通りうるので残す。
  if (reply.code === 400 && refNotFound(reply.error)) return { kind: 'kept', stop: false, tried: true };
  // 中の失敗（5xx）は、送り直せば通りうる。
  if (reply.code >= 500) return { kind: 'kept', stop: false, tried: true };
  return { kind: 'refused', code: reply.code, error: reply.error };
}

/** 締めの時刻までに残った秒（1 つの要求を待つ長さ）。締めが無ければ REQUEST_SECONDS。過ぎていれば 0。 */
const secondsLeft = (deadline: number): number => Number.isFinite(deadline) ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : REQUEST_SECONDS;

/** 頼みの番号を名指す【ask-review】の行か（本文の `#<番号>` を、前の空白か `:` と後ろの数で分けて見る。URL の `#` の節は数えない）。 */
const namesReview = (text: string | undefined, n: number): boolean => new RegExp(`(?:^|[\\s:])#${n}(?!\\d)`).test(text ?? '');

/**
 * レビューの行の by（頼んだメンバーの session）を引く。頼みの記録に在ればそれ（この版から roster ask review が書く）。
 * 無ければ（前の版の頼み）、その頼みを名指す【ask-review】の送った記録の行のうち、いちばん古い物（頼んだ回の行）の送り手の起こしの id と、
 * その行の時刻で、castlist に、その起こし（ラベル tpm.launch）でその時刻に稼働していたセッションの Claude Code の session id を聞く。
 * 頼みの ask は、Staff Engineer メンバーを起こし直すと新しい行に替わり、その行の送り手は頼んだメンバーの今の起こしなので、頼んだ時刻とは組まない。
 * 古い行が見つからなければ、ask の行（の時刻）を使う。引けなければ none、castlist が応えなければ down、混んでいれば（503）busy。後で記録から送り足す命令も使う。
 */
export async function resolveAsker(ctx: Context, url: string, review: Review, reads: WorkReads, deadline: number = Number.POSITIVE_INFINITY): Promise<{ kind: 'found', by: string } | { kind: 'none' } | { kind: 'down' } | { kind: 'busy' }> {
  if (review.askerSession !== undefined) return { kind: 'found', by: review.askerSession };
  const line = askLaunchLine(review, reads);
  if (line === undefined) return { kind: 'none' };
  const { launch } = line;
  const wait = secondsLeft(deadline);
  if (wait === 0) return { kind: 'down' };
  const found = await launchSession(ctx, url, launch, new Date(line.at), wait);
  if (found.kind === 'found') return { kind: 'found', by: claudeSessionRef(found.sid) };
  if (found.kind === 'busy') return { kind: 'busy' };
  return found.kind === 'down' ? { kind: 'down' } : { kind: 'none' };
}

/** {@link resolveAsker} が聞く【ask-review】の行の、送り手の起こしの id と時刻（その頼みを名指すいちばん古い行、無ければ ask の行）。無ければ undefined。 */
export function askLaunchLine(review: Review, reads: WorkReads): { launch: string, at: string } | undefined {
  const lines = reads.log().filter(l => l.heading === 'ask-review' && l.key === review.key && l.sender?.launch !== undefined && l.at !== undefined);
  const line = lines.filter(l => namesReview(l.text, review.n)).sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''))[0]
    ?? (review.ask === undefined ? undefined : lines.find(l => l.id === review.ask));
  return line?.at === undefined || line.sender?.launch === undefined ? undefined : { launch: line.sender.launch, at: line.at };
}

/** 諦める行か（試した回数か、控えてからの長さが上限に達した）。 */
function expired(ctx: Pick<Context, 'now'>, item: PendingWork): boolean {
  if ((item.attempts ?? 0) >= MAX_ATTEMPTS) return true;
  return item.queuedAt !== undefined && ctx.now().getTime() - Date.parse(item.queuedAt) >= MAX_AGE_MS;
}

/** 行を 1 つ送る。by の無いレビューの行は、先に by を引く（引けた by は item に書く）。締めを過ぎたら、試さずに残す。 */
async function sendOne(ctx: Context, url: string, item: PendingWork, reads: WorkReads, deadline: number): Promise<Outcome> {
  if (expired(ctx, item)) return { kind: 'refused', error: `${MAX_ATTEMPTS} 回か ${MAX_AGE_MS / (24 * 60 * 60 * 1000)} 日のうちに送れなかった`, reason: item.body.by === undefined ? 'unresolved' : 'expired' };
  let by = item.body.by;
  if (by === undefined) {
    const review = item.review === undefined ? undefined : reads.reviews().find(r => r.n === item.review);
    const asker = review === undefined ? { kind: 'none' as const } : await resolveAsker(ctx, url, review, reads, deadline);
    if (asker.kind === 'down' || asker.kind === 'busy') return { kind: 'kept', stop: true, tried: true };
    if (asker.kind === 'none') return { kind: 'kept', stop: false, tried: true };
    by = asker.by;
    item.body = { ...item.body, by };
  }
  const wait = secondsLeft(deadline);
  if (wait === 0) return { kind: 'kept', stop: true, tried: false };
  const { occurredAt, ...rest } = item.body;
  const reply = await putWork(ctx, url, item.id, { ...rest, by, occurredAt: new Date(occurredAt) }, new Date(item.sentAt), wait);
  // 初めて送れた時刻を残す（後から作るのは 1 度だけ。前の控えは替えない）。
  if (reply.kind === 'ok') ctx.state.create(WORK_LIVE_FILE, { at: ctx.now().toISOString() });
  return outcomeOf(reply);
}

/** 送った結果を控えに書く: 送れた行と断られた行を外し、断られた行は記録に足す。残す行は、試した回数と、引けた by を書き足す。 */
async function settle(ctx: Context, results: { item: PendingWork, outcome: Outcome }[]): Promise<void> {
  for (const { item, outcome } of results) {
    if (outcome.kind === 'refused') {
      ctx.state.append(WORK_REFUSED_FILE, { at: ctx.now().toISOString(), id: item.id, ...(outcome.code === undefined ? {} : { code: outcome.code }), ...(outcome.reason === undefined ? {} : { reason: outcome.reason }), error: outcome.error, body: item.body });
    }
  }
  const done = new Set(results.filter(r => r.outcome.kind !== 'kept').map(r => r.item.id));
  const kept = new Map(results.flatMap(r => r.outcome.kind === 'kept' ? [[r.item.id, { ...r.item, attempts: (r.item.attempts ?? 0) + (r.outcome.tried ? 1 : 0) }] as const] : []));
  await editPending(ctx, items => items.filter(i => !done.has(i.id)).map(i => kept.get(i.id) ?? i));
}

/** 行を順に送る（by の分かっている行を先に）。応えない・古い版なら、そこでやめる。deadline は、行ごとの締め（行の送りの前に呼ぶ）。 */
async function sendAll(ctx: Context, url: string, items: PendingWork[], deadline: () => number, stopAt: number): Promise<{ item: PendingWork, outcome: Outcome }[]> {
  const reads = workReads(ctx);
  const ordered = [...items.filter(i => i.body.by !== undefined), ...items.filter(i => i.body.by === undefined)];
  const results: { item: PendingWork, outcome: Outcome }[] = [];
  for (const item of ordered) {
    if (Date.now() > stopAt) break;
    const outcome = await sendOne(ctx, url, item, reads, deadline());
    results.push({ item, outcome });
    if (outcome.kind === 'kept' && outcome.stop) break;
  }
  return results;
}

/**
 * 命令から、仕事の出来事を送る。castlist を設定していなければ何もしない。先に控えに書いてから送る（送りの途中で落ちても、片付けが同じ id で送り直す）。
 * どの誤りも呑む（呼んだ命令を止めない）。
 */
export async function sendWork(ctx: Context, items: PendingWork[]): Promise<void> {
  try {
    const url = castlistUrl(ctx);
    if (url === undefined || items.length === 0) return;
    const queuedAt = ctx.now().toISOString();
    const queued = items.map(i => ({ ...i, attempts: 0, queuedAt }));
    await editPending(ctx, had => [...had, ...queued.filter(i => !had.some(h => h.id === i.id))]);
    await settle(ctx, await sendAll(ctx, url, queued, () => Date.now() + INLINE_SECONDS * 1000, Number.POSITIVE_INFINITY));
  }
  catch (e) {
    process.stderr.write(`roster: castlist への仕事の出来事の送り（${items.map(i => i.id).join('・')}）: ${(e as Error).message}\n`);
  }
}

/**
 * 控えに残った行を、同じ id と送り手の時刻で送り直す（TPM メンバーの側の片付けと、roster castlist usage から）。
 * castlist が応えない・古い版なら、そこでやめる。budgetMs を過ぎたら、残りは次の回（1 つの要求を待つのも、残りの時間まで）。
 */
export async function flushWork(ctx: Context, url: string, budgetMs: number = WORK_BUDGET_MS): Promise<Flushed> {
  const deadline = Date.now() + budgetMs;
  const results = await sendAll(ctx, url, readPendingWork(ctx), () => deadline, deadline);
  if (results.length > 0) await settle(ctx, results);
  const rest = readPendingWork(ctx);
  return {
    sent: results.filter(r => r.outcome.kind === 'sent').length,
    kept: rest.length,
    refused: results.filter(r => r.outcome.kind === 'refused').length,
    unresolved: rest.filter(i => i.body.by === undefined).length,
  };
}

/** github.com の PR の URL か（見る物の種類）。 */
const isPr = (url: string): boolean => url.startsWith('https://') && parsePullName(url) !== undefined;

/**
 * 判定を書いた頼み 1 つの、レビューの行。round は、同じ見る物（sameTarget）の前の頼み（頼んだ時刻の順）の数 ＋1。
 * by は頼んだメンバーの session（頼みの記録の askerSession。無ければ送る時に引く）。key は頼んだメンバーの Key、時刻は判定の時刻。
 * PR の target は、揃えた URL（後ろの /files などを落とした形。merged の行と同じ）。
 */
export function reviewWork(ctx: Pick<Context, 'state'>, review: Review, reviews: Review[], sentAt: string): PendingWork {
  const before = (o: Review): boolean => o.askedAt < review.askedAt || (o.askedAt === review.askedAt && o.n < review.n);
  const round = reviews.filter(o => o.n !== review.n && sameTarget(o.url, review.url) && before(o)).length + 1;
  const pr = isPr(review.url);
  return {
    id: workId(ctx, 'review', review.n),
    sentAt,
    review: review.n,
    body: {
      ...(review.askerSession === undefined ? {} : { by: review.askerSession }),
      kind: 'review',
      occurredAt: review.reviewedAt ?? sentAt,
      key: review.key,
      verdict: review.verdict ?? 'not-assessed',
      round,
      light: review.light === true,
      target: pr ? parsePullName(review.url)?.url ?? review.url : review.url,
      targetKind: pr ? 'pr' : 'page',
    },
  };
}

/**
 * 自分（命令を打ったメンバーの session）の、メッセージで知らせた出来事の行（【done】【merged】）。id は送ったメッセージの id、時刻は送った時刻。
 * session が分からなければ（$CLAUDE_CODE_SESSION_ID が無い）、誰の出来事か言えないので送らない（空）。
 */
export function messageWork(ctx: Context, sent: { id: string, at: string, key: string }, fields: { kind: 'done' } | { kind: 'merged', target: string }): PendingWork[] {
  const by = ownSession(ctx);
  return by === undefined ? [] : [messageItem(ctx, by, sent, fields, ctx.now().toISOString())];
}

/** メッセージで知らせた出来事の行（by の決まった物。生きた送りと、記録から送り足す work-backfill が使う）。merged の target は PR の URL に揃え、PR と読めなければ付けない。 */
export function messageItem(ctx: Pick<Context, 'state'>, by: string, sent: { id: string, at: string, key: string }, fields: { kind: 'done' } | { kind: 'merged', target?: string }, sentAt: string): PendingWork {
  // PR と読める時だけ、揃えた URL を target（pr）にする。読めなければ target を付けない（pr でない物を pr と言わない）。
  const target = fields.kind === 'merged' && fields.target !== undefined ? parsePullName(fields.target)?.url : undefined;
  return {
    id: workId(ctx, 'msg', sent.id),
    sentAt,
    body: { by, kind: fields.kind, occurredAt: sent.at, key: sent.key, ...(target === undefined ? {} : { target, targetKind: 'pr' as const }) },
  };
}

/** 台帳の件の、行に要る欄。 */
export type IncidentFields = { n: number, at: string, key: string, type?: string, tags: string[] };

/** 自分の、roster report incident で書いた台帳の件の行。id は件の番号、時刻は件を書いた時刻。session が分からなければ送らない（空）。 */
export function incidentWork(ctx: Context, incident: IncidentFields): PendingWork[] {
  const by = ownSession(ctx);
  if (by === undefined || incident.type === undefined) return [];
  return [incidentItem(ctx, by, { ...incident, type: incident.type }, ctx.now().toISOString())];
}

/** 台帳の件の行（by と種類の決まった物。生きた送りと work-backfill が使う）。 */
export function incidentItem(ctx: Pick<Context, 'state'>, by: string, incident: IncidentFields & { type: string }, sentAt: string): PendingWork {
  return {
    id: workId(ctx, 'incident', incident.n),
    sentAt,
    body: { by, kind: 'incident', occurredAt: incident.at, key: incident.key, incidentType: incident.type, ...(incident.tags.length === 0 ? {} : { tags: incident.tags }) },
  };
}
