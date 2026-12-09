// 仕事の出来事（レビューを返した・依頼書を終えた・merge した・台帳の件を起こした）を、castlist の仕事の表（PutWork。castlist 3.1.0 から）へ送る（t-ytmq）。
// 送るのは、roster report review・roster report done・roster report merged・roster report incident の 4 つの命令だけ。
// castlist を設定していなければ何もしない。送れなくても、呼んだ命令は止めない（castlist が止まっている・古い版でも、命令の仕事は済ませる）。
//
// 控え（状態の folder）:
// - work/pending.jsonc: 送る前に書く、送る行（id・送り手の時刻・本文）。送れた行は消す。送れなかった行は残し、TPM 担当の側の 1 時間に 1 度の片付け
//   （usage.ts の tidyUsage）が、同じ id と同じ送り手の時刻で送り直す（castlist は、同じ id で同じ本文なら 200、違えば 409。本文の写しに送り手の時刻も入る）。
//   残すのは、castlist が応えない・混んでいる・仕事の口を持たない版（404）・by のアクターを引けない（400 の ref-not-found）時。
//   レビューの行で、頼んだ担当の session が分からない物（この版より前の頼み）も、by の無いまま残し、送り直す時に引き直す。
// - work-refused.jsonl: castlist が、ほかの訳（形の誤り・同じ id で違う本文など）で断った行。送り直しても通らないので、控えから外してここに残す。
// - work/live-since.jsonc: 初めて送れた時刻（後で、この時刻より前の出来事を記録から送り足す時の境）。
import { createHash } from 'node:crypto';
import type { Context } from '../context.ts';
import { castlistUrl, issuerOf, launchSession, putWork, sessionRef, type Reply, type WorkInput } from '../castlist.ts';
import { parsePullName, readReviews, sameTarget, type Review } from '../reviews.ts';
import type { Party } from '../party.ts';

/** 送る行の控え。 */
export const WORK_PENDING_FILE = 'work/pending.jsonc';
/** castlist が断った行の記録。 */
export const WORK_REFUSED_FILE = 'work-refused.jsonl';
/** 初めて送れた時刻の控え。 */
export const WORK_LIVE_FILE = 'work/live-since.jsonc';
/** 控えの鍵。 */
const LOCK_FILE = 'work/pending.lock';
/** 鍵を、取った process が落ちて残した物とみなすまでの長さ（ミリ秒）。控えを書く間だけ持つので短い。 */
const LOCK_STALE_MS = 30 * 1000;
/** 鍵を待つ長さ（ミリ秒）。 */
const LOCK_WAIT_MS = 2000;
/** 命令の中で送る時に、1 つの要求を待つ秒（castlist が答えない時に、命令を長く止めない）。 */
const INLINE_WAIT = 3;
/** 片付けが送り直しに掛けてよい時間（ミリ秒）。 */
export const WORK_BUDGET_MS = 3000;

/** 控えに書く本文（時刻は字）。by が無いのは、頼んだ担当の session がまだ分からないレビューの行だけ。 */
export type StoredWork = Omit<WorkInput, 'by' | 'occurredAt'> & { by?: string, occurredAt: string };

/** 送る行 1 つ。review は、レビューの行の頼みの番号（by を引き直す時に使う）。 */
export interface PendingWork {
  id: string
  sentAt: string
  body: StoredWork
  review?: number
}

/** 送り 1 つの結果。sent は送れた（200・201）、kept は控えに残す、refused は断られた（控えから外す）。stop は、続けて送っても通らない（応えない・古い版）。 */
type Outcome = { kind: 'sent' } | { kind: 'kept', stop: boolean } | { kind: 'refused', code: number, error: string };

/** 送り直しの結果。unresolved は、残った行のうち by の無いレビューの行。 */
export interface Flushed {
  sent: number
  kept: number
  refused: number
  unresolved: number
}

/** 行の id: `w-<issuer の hash>-<種類>-<番号か id>`（トークンの数の行の id と同じ作り）。 */
export function workId(ctx: Pick<Context, 'state'>, what: 'review' | 'msg' | 'incident', n: string | number): string {
  return `w-${createHash('sha256').update(issuerOf(ctx)).digest('hex').slice(0, 8)}-${what}-${n}`;
}

/** 自分の session の鍵の付随する id（$CLAUDE_CODE_SESSION_ID。無ければ undefined）。 */
export function ownSession(ctx: Pick<Context, 'env'>): string | undefined {
  const sid = ctx.env.CLAUDE_CODE_SESSION_ID;
  return sid === undefined || sid === '' ? undefined : sessionRef(sid);
}

/** 控えの行の一覧。 */
export const readPendingWork = (ctx: Pick<Context, 'state'>): PendingWork[] => ctx.state.read<{ items?: PendingWork[] }>(WORK_PENDING_FILE)?.items ?? [];

/** 少し待つ（鍵を待つ間。控えを書く間だけなので、同期で待つ）。 */
const pause = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** 控えの鍵を取って、控えを書き替える（同時に送る担当が、互いの行を消さないように）。鍵が取れなければ誤り（呼ぶ側が呑む）。 */
function editPending(ctx: Pick<Context, 'state' | 'now'>, edit: (items: PendingWork[]) => PendingWork[]): void {
  const started = Date.now();
  while (!ctx.state.create(LOCK_FILE, { at: ctx.now().toISOString(), pid: process.pid })) {
    const held = ctx.state.read<{ at?: string }>(LOCK_FILE)?.at;
    if (held === undefined || ctx.now().getTime() - Date.parse(held) >= LOCK_STALE_MS) {
      ctx.state.remove(LOCK_FILE);
      continue;
    }
    if (Date.now() - started > LOCK_WAIT_MS) throw new Error(`${WORK_PENDING_FILE} の鍵が取れない`);
    pause(50);
  }
  try {
    const items = edit(readPendingWork(ctx));
    if (items.length === 0) ctx.state.remove(WORK_PENDING_FILE);
    else ctx.state.write(WORK_PENDING_FILE, { items });
  }
  finally {
    ctx.state.remove(LOCK_FILE);
  }
}

/** castlist が断った訳が、by のアクターを引けない（ref-not-found）か。castlist は訳の字だけを返す（日本語と英語の両方を見る）。 */
const refNotFound = (error: string): boolean => error.includes('鍵の付随する id に無い') || error.includes('is not among the key bindings');

/** 答えを結果にする。 */
function outcomeOf(reply: Reply): Outcome {
  if (reply.kind === 'ok') return { kind: 'sent' };
  if (reply.kind === 'down' || reply.kind === 'busy') return { kind: 'kept', stop: true };
  // 仕事の口を持たない版（404）: castlist の版が上がるまで残す。
  if (reply.code === 404) return { kind: 'kept', stop: true };
  // by のアクターを、まだ castlist が知らない（登録の前に送った）: 後で通りうるので残す。
  if (reply.code === 400 && refNotFound(reply.error)) return { kind: 'kept', stop: false };
  // 中の失敗（5xx）は、送り直せば通りうる。
  if (reply.code >= 500) return { kind: 'kept', stop: false };
  return { kind: 'refused', code: reply.code, error: reply.error };
}

/**
 * レビューの行の by（頼んだ担当の session）。頼みの記録に在ればそれ（この版から roster ask review が書く）。
 * 無ければ（前の版の頼み）、頼みを渡したメッセージ（頼みの ask）の送った記録の行から、送り手の起こしの id を引き、
 * castlist に、その起こし（ラベル tpm.launch）で頼んだ時刻に稼働していたアクターの session を聞く。引けなければ undefined。
 */
async function askerOf(ctx: Context, url: string, n: number, wait: number): Promise<{ kind: 'found', by: string } | { kind: 'none' } | { kind: 'down' }> {
  const review = readReviews(ctx).find(r => r.n === n);
  if (review === undefined) return { kind: 'none' };
  if (review.askerSession !== undefined) return { kind: 'found', by: review.askerSession };
  if (review.ask === undefined) return { kind: 'none' };
  const launch = ctx.state.lines<{ id?: string, sender?: Party }>('log.jsonl').find(l => l.id === review.ask)?.sender?.launch;
  if (launch === undefined) return { kind: 'none' };
  const found = await launchSession(ctx, url, launch, new Date(review.askedAt), wait);
  if (found.kind === 'found') return { kind: 'found', by: sessionRef(found.sid) };
  return found.kind === 'down' || found.kind === 'busy' ? { kind: 'down' } : { kind: 'none' };
}

/** 行を 1 つ送る。by の無いレビューの行は、先に by を引く（引けた by は item に書く）。 */
async function sendOne(ctx: Context, url: string, item: PendingWork, wait: number): Promise<Outcome> {
  let by = item.body.by;
  if (by === undefined) {
    if (item.review === undefined) return { kind: 'kept', stop: false };
    const asker = await askerOf(ctx, url, item.review, wait);
    if (asker.kind === 'down') return { kind: 'kept', stop: true };
    if (asker.kind === 'none') return { kind: 'kept', stop: false };
    by = asker.by;
    item.body = { ...item.body, by };
  }
  const { occurredAt, ...rest } = item.body;
  const reply = await putWork(ctx, url, item.id, { ...rest, by, occurredAt: new Date(occurredAt) }, new Date(item.sentAt), wait);
  // 初めて送れた時刻を残す（後から作るのは 1 度だけ。前の控えは替えない）。
  if (reply.kind === 'ok') ctx.state.create(WORK_LIVE_FILE, { at: ctx.now().toISOString() });
  return outcomeOf(reply);
}

/** 送った結果を控えに書く: 送れた行と断られた行を外し、断られた行は記録に足す。残す行は、引けた by を書き足す。 */
function settle(ctx: Context, results: { item: PendingWork, outcome: Outcome }[]): void {
  for (const { item, outcome } of results) {
    if (outcome.kind === 'refused') ctx.state.append(WORK_REFUSED_FILE, { at: ctx.now().toISOString(), id: item.id, code: outcome.code, error: outcome.error, body: item.body });
  }
  const done = new Set(results.filter(r => r.outcome.kind !== 'kept').map(r => r.item.id));
  const kept = new Map(results.filter(r => r.outcome.kind === 'kept').map(r => [r.item.id, r.item]));
  editPending(ctx, items => items.filter(i => !done.has(i.id)).map(i => kept.get(i.id) ?? i));
}

/**
 * 命令から、仕事の出来事を 1 つ送る。castlist を設定していなければ何もしない。先に控えに書いてから送る（送りの途中で落ちても、片付けが同じ id で送り直す）。
 * どの誤りも呑む（呼んだ命令を止めない）。
 */
export async function sendWork(ctx: Context, items: PendingWork[]): Promise<void> {
  try {
    const url = castlistUrl(ctx);
    if (url === undefined || items.length === 0) return;
    editPending(ctx, had => [...had, ...items.filter(i => !had.some(h => h.id === i.id))]);
    const results: { item: PendingWork, outcome: Outcome }[] = [];
    for (const item of items) {
      const outcome = await sendOne(ctx, url, item, INLINE_WAIT);
      results.push({ item, outcome });
      if (outcome.kind === 'kept' && outcome.stop) break;
    }
    settle(ctx, results);
  }
  catch (e) {
    process.stderr.write(`roster: castlist への仕事の出来事の送り: ${(e as Error).message}\n`);
  }
}

/**
 * 控えに残った行を、同じ id と送り手の時刻で送り直す（TPM 担当の側の片付けと、roster castlist usage から）。
 * castlist が応えない・古い版なら、そこでやめる。budgetMs を過ぎたら、残りは次の回。
 */
export async function flushWork(ctx: Context, url: string, budgetMs: number = WORK_BUDGET_MS): Promise<Flushed> {
  const started = Date.now();
  const left = (): number => Number.isFinite(budgetMs) ? Math.max(1, Math.ceil((budgetMs - (Date.now() - started)) / 1000)) : INLINE_WAIT * 2;
  const results: { item: PendingWork, outcome: Outcome }[] = [];
  for (const item of readPendingWork(ctx)) {
    if (Date.now() - started > budgetMs) break;
    const outcome = await sendOne(ctx, url, item, left());
    results.push({ item, outcome });
    if (outcome.kind === 'kept' && outcome.stop) break;
  }
  if (results.length > 0) settle(ctx, results);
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
 * by は頼んだ担当の session（頼みの記録の askerSession。無ければ送る時に引く）。key は頼んだ担当の Key、時刻は判定の時刻。
 */
export function reviewWork(ctx: Context, review: Review, reviews: Review[], sentAt: string): PendingWork {
  const before = (o: Review): boolean => o.askedAt < review.askedAt || (o.askedAt === review.askedAt && o.n < review.n);
  const round = reviews.filter(o => o.n !== review.n && sameTarget(o.url, review.url) && before(o)).length + 1;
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
      target: review.url,
      targetKind: isPr(review.url) ? 'pr' : 'page',
    },
  };
}

/**
 * 自分（命令を打った担当の session）の、メッセージで知らせた出来事の行（【done】【merged】）。id は送ったメッセージの id、時刻は送った時刻。
 * session が分からなければ（$CLAUDE_CODE_SESSION_ID が無い）、誰の出来事か言えないので送らない（空）。
 */
export function messageWork(ctx: Context, sent: { id: string, at: string, key: string }, fields: { kind: 'done' } | { kind: 'merged', target: string }): PendingWork[] {
  const by = ownSession(ctx);
  if (by === undefined) return [];
  const target = fields.kind === 'merged' ? parsePullName(fields.target)?.url ?? fields.target : undefined;
  return [{
    id: workId(ctx, 'msg', sent.id),
    sentAt: ctx.now().toISOString(),
    body: { by, kind: fields.kind, occurredAt: sent.at, key: sent.key, ...(target === undefined ? {} : { target, targetKind: 'pr' as const }) },
  }];
}

/** 自分の、roster report incident で書いた台帳の件の行。id は件の番号、時刻は件を書いた時刻。session が分からなければ送らない（空）。 */
export function incidentWork(ctx: Context, incident: { n: number, at: string, key: string, type?: string, tags: string[] }): PendingWork[] {
  const by = ownSession(ctx);
  if (by === undefined || incident.type === undefined) return [];
  return [{
    id: workId(ctx, 'incident', incident.n),
    sentAt: ctx.now().toISOString(),
    body: { by, kind: 'incident', occurredAt: incident.at, key: incident.key, incidentType: incident.type, ...(incident.tags.length === 0 ? {} : { tags: incident.tags }) },
  }];
}
