// 状態 wait の字（待ち）を、castlist の待ちの表（PutWait。castlist 6.2.0 から）へ送る（t-5f7p の plan-7。lightboard の盤面が、
// メンバーごとの待ちの字と止まっている時間を出すため）。送るのは、状態の字を替える所（status.ts の putWait）だけ。
// castlist を設定していない project と、AI の CLI の外（人が terminal で打った時。会話の id が無い）では、控えも書かず送らない。
// 送れなくても、呼んだ命令は止めない。命令を長く止めないよう、待つのは替えた時から INLINE_MS まで。
//
// 字の扱い（Product Manager の答え A。字ごと入れ、走査で伏せる）: 秘密の決まった形を伏せ、手元の home の path を ~/ に縮め、
// 制御文字を空白にし、Unicode の字の数で 256 字に切る（castlist の Text の決まり）。castlist の台帳は足すだけなので、入れた字は消せない。
// 走査が見つけるのは鍵の決まった形（commands/file.ts の SECRETS）だけで、人が打った任意のパスワードや形の決まっていない秘密は見つけない。
//
// 控え（状態の folder）:
// - wait/pending.jsonc: 送る前に書く、セッションごとに最後の 1 つの待ち（id・番号・本文・送り手の時刻）。同じセッションの新しい待ちが
//   前の物を置き換える（盤面に要るのは今の待ち。移りは手元の waits.jsonl に残る）。消すのは、同じ id の答えを受けた時だけ。
//   残すのは、castlist が応えない・混んでいる・中の失敗（5xx）・待ちの口を持たない版（404）・by のセッションを引けない時。
//   TPM メンバーの側の片付け（usage.ts の tidyUsage）が、同じ id と同じ本文で送り直し、替えてから MAX_AGE_MS を過ぎた物は送らずに消す。
// - wait/seq/<会話の id>.jsonc: セッションごとの、最後に採った番号（n）。控えを消した後も残す（別の process が同じ n を採ると、
//   castlist の unique(session_id, n) に当たり、新しい待ちが 409 で捨てられるため）。
// - wait/pending.lock: 控えと番号の鍵。状態の file を書くのと番号を採るのを、この鍵の中でする（手元の新しさと n の順を揃える）。
//   wait/pending.lock.reclaim: 残った鍵を外す権利（一度に 1 つの process だけが外す）。
// - wait-refused.jsonl: castlist が断った（400・409）待ちの id と答えの番号だけ（字は書かない）。
import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Context } from './context.ts';
import { castlistUrl, putWaitRow, type CastlistWaitKind, type Reply } from './castlist.ts';
import { maskSecrets } from './secrets.ts';
import { currentSessionRef } from './session.ts';
import { WAIT } from './protocol.ts';

/** 送る待ちの控え。 */
export const WAIT_PENDING_FILE = 'wait/pending.jsonc';
/** 控えと番号の鍵。 */
export const WAIT_LOCK_FILE = 'wait/pending.lock';
/** castlist が断った待ちの記録（id と答えの番号だけ）。 */
export const WAIT_REFUSED_FILE = 'wait-refused.jsonl';
/** セッションごとの、最後に採った番号の file。 */
export const waitSeqFile = (by: string): string => `wait/seq/${by.replaceAll(/[^A-Za-z0-9._-]/g, '-')}.jsonc`;
/** 命令の中で、替えた時から答えを待つ長さ（ミリ秒）。間に合わなければ控えを残して終わる。 */
export const INLINE_MS = 1000;
/** 片付けが送り直しに掛けてよい時間（ミリ秒）。 */
export const WAIT_BUDGET_MS = 3000;
/** 替えてから、送らずに控えを消すまでの長さ（ミリ秒）。 */
export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** castlist の Text の字の数の上限。 */
export const TEXT_MAX = 256;
/** 鍵を待つ長さ（ミリ秒）。待ちを替える命令を止めないよう短くする。取れなければ送らない（手元の字は書く）。 */
const LOCK_WAIT_MS = 500;
/** 鍵を、取った process が落ちて残した物とみなすまでの長さ（ミリ秒）。 */
const LOCK_STALE_MS = 30 * 1000;

/** 控えに書く待ち 1 つ（時刻は字）。 */
export interface PendingWait {
  id: string
  by: string
  n: number
  kind: CastlistWaitKind
  text?: string
  hand: boolean
  changedAt: string
  sentAt: string
}

/** 状態の字の頭（protocol.ts の WAIT）から、待ちの種類を引く。どれでもなければ other（メッセージキューの障害の字など）。 */
export function waitKindOf(text: string): CastlistWaitKind {
  for (const kind of Object.keys(WAIT) as (keyof typeof WAIT)[]) {
    if (text.startsWith(WAIT[kind](''))) return kind;
  }
  return 'other';
}

/** 手元の home の path（`/Users/名/`・`/home/名/`）を `~/` に縮める。 */
const shortenHome = (text: string): string => text.replaceAll(/\/(?:Users|home)\/[^/\s]+(?=\/|$|\s)/g, '~');

/** 送る字にする: 秘密の形を伏せ、home の path を縮め、制御文字を空白にし、256 字に切る。字が残らなければ undefined（種類だけの待ち）。 */
export function waitText(text: string): string | undefined {
  // 制御文字（Unicode の Cc）を空白に替えるのは、castlist の Text の決まりと同じ範囲。
  // eslint-disable-next-line no-control-regex
  const plain = shortenHome(maskSecrets(text)).replaceAll(/[\u0000-\u001F\u007F-\u009F]/g, ' ').trim();
  const cut = Array.from(plain).slice(0, TEXT_MAX).join('').trimEnd();
  return cut === '' ? undefined : cut;
}

/** 少し待つ（鍵を待つ間。状態を替える所は同期なので、同期で待つ）。 */
const pauseSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** 鍵の file の、今の中身と印。無ければ undefined。 */
function lockSeen(file: string): { text: string, ino: number, mtimeMs: number } | undefined {
  try {
    const s = statSync(file);
    return { text: readFileSync(file, 'utf8'), ino: s.ino, mtimeMs: s.mtimeMs };
  }
  catch {
    return undefined;
  }
}

/** 鍵が、取った process が落ちて残した物か（中身の時刻か、読めなければ書いた時刻が古い）。 */
function staleLock(seen: { text: string, mtimeMs: number }): boolean {
  try {
    const at = (JSON.parse(seen.text) as { at?: unknown }).at;
    if (typeof at === 'number') return Date.now() - at >= LOCK_STALE_MS;
  }
  catch {
    // 空・読めない: 書いた時刻で決める。
  }
  return Date.now() - seen.mtimeMs >= LOCK_STALE_MS;
}

/** 取った鍵（file の path と、自分の鍵の中身）。 */
export interface Held {
  /** 鍵の file の path。 */
  file: string
  /** 自分が置いた鍵の中身（外す時に、自分の物かを見る）。 */
  text: string
}

/**
 * 残った鍵を外す。外すのは、一度に 1 つの process だけ（隣の folder `<鍵>.reclaim` を mkdir で取った物）で、取った後に鍵を読み直し、
 * 見た時と中身と印が同じ時だけ消す（2 つの process が同じ残った鍵を見て、片方が消して取り直した新しい鍵を、もう片方が消さないように）。
 * 外す権利を取れた時だけ true（呼ぶ側はすぐ取り直す）。取れない時は false（呼ぶ側は締めを見て少し待つ）。
 * 権利の folder が LOCK_STALE_MS より古ければ、外す途中で落ちた process の物とみなし、自分だけの名へ rename で移してから消す
 * （同じ古い folder を 2 つの process が消しあう誤りを防ぐ）。その回は外さず、次の回に mkdir から取り直す。
 * 残る稀な競合: 古いと見た後に、ほかが古い folder を片付けて新しい権利を取ると、その新しい folder を移しうる（権利を持ったまま落ちた
 * process があり、その 30 秒後に 2 つ以上が同時に古いと見た時だけ。害は、送りが 1 回抜けるか、残った鍵の外し合いに戻るだけ。review-17）。
 */
function reclaim(file: string, seen: { text: string, ino: number, mtimeMs: number }): boolean {
  const guard = `${file}.reclaim`;
  try {
    mkdirSync(guard);
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    try {
      if (Date.now() - statSync(guard).mtimeMs >= LOCK_STALE_MS) {
        const moved = `${guard}.${process.pid}.${randomUUID()}.gone`;
        renameSync(guard, moved);
        rmdirSync(moved);
      }
    }
    catch {
      // ほかの process が先に移した・権利を持つ process が今消した: 次の回に見直す。
    }
    return false;
  }
  try {
    const again = lockSeen(file);
    if (again !== undefined && again.text === seen.text && again.ino === seen.ino && again.mtimeMs === seen.mtimeMs) unlinkSync(file);
  }
  finally {
    rmdirSync(guard);
  }
  return true;
}

/**
 * 鍵を取る（commands/work.ts の鍵と同じ作り: 書き終えた file を link で置く。在れば取れないので 1 人だけが取れ、中身の無い鍵は生まれない）。
 * waitMs の内に取れなければ誤り（呼ぶ側が扱う）。残った鍵は、外す権利を一度に 1 つの process だけが取って外す（reclaim）。
 */
export function takeWaitLock(ctx: Pick<Context, 'state'>, waitMs: number): Held {
  const file = join(ctx.state.dir, WAIT_LOCK_FILE);
  mkdirSync(dirname(file), { recursive: true });
  const text = JSON.stringify({ at: Date.now(), pid: process.pid, token: randomUUID() });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, text);
  const until = Date.now() + Math.max(0, waitMs);
  try {
    for (;;) {
      try {
        linkSync(tmp, file);
        return { file, text };
      }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
      const seen = lockSeen(file);
      // 外せた時だけすぐ取り直す。外す権利をほかが持つ時は、下の締めの判じと待ちへ進む（権利の folder が残っても回り続けない）。
      if (seen !== undefined && staleLock(seen) && reclaim(file, seen)) continue;
      if (Date.now() >= until) throw new Error('wait lock busy');
      pauseSync(Math.min(20, Math.max(1, until - Date.now())));
    }
  }
  finally {
    unlinkSync(tmp);
  }
}

/** 取った鍵を外す（中身が自分の物の時だけ）。 */
export function dropWaitLock(held: Held): void {
  if (lockSeen(held.file)?.text === held.text) unlinkSync(held.file);
}

/** 鍵を取って fn をする。取れなければ誤り。 */
function withLock<T>(ctx: Pick<Context, 'state'>, waitMs: number, fn: () => T): T {
  const held = takeWaitLock(ctx, waitMs);
  try {
    return fn();
  }
  finally {
    dropWaitLock(held);
  }
}

/** 控えの待ちの一覧。 */
export const readPendingWaits = (ctx: Pick<Context, 'state'>): PendingWait[] => ctx.state.read<{ items?: PendingWait[] }>(WAIT_PENDING_FILE)?.items ?? [];

/** 控えを書く（空なら file を消す）。鍵の中で呼ぶ。 */
function writePending(ctx: Pick<Context, 'state'>, items: PendingWait[]): void {
  if (items.length === 0) ctx.state.remove(WAIT_PENDING_FILE);
  else ctx.state.write(WAIT_PENDING_FILE, { items });
}

/** 送る先（castlist の URL と自分のセッション）。どちらかが無ければ undefined（送らない）。 */
function target(ctx: Context): { url: string, by: string } | undefined {
  let url: string | undefined;
  try {
    url = castlistUrl(ctx);
  }
  catch {
    // URL の形の誤り: 状態を替える命令を止めない（castlist を使うほかの命令が、訳を出して止まる）。
    return undefined;
  }
  const by = currentSessionRef(ctx.env);
  return url === undefined || by === undefined ? undefined : { url, by };
}

/**
 * 送る側の警告を stderr に出す。出すのは処理の名と id だけ（誤りの文には、壊れた控えの字の断片が入りうるので出さない）。
 */
const warn = (what: string, id?: string): void => {
  process.stderr.write(`roster: castlist へ送る待ち: ${what}${id === undefined ? '' : `（${id}）`}\n`);
};

/**
 * 待ちの替わりを控えに書く。writeLocal（手元の状態の file を書く）は、送る時は鍵の中で、送らない時と鍵が取れない時は鍵の外で、1 度だけ呼ぶ。
 * writeLocal の誤りは呼ぶ側へ投げる（手元の状態を書けないのに、命令を通さない）。手元を書けた後に控えを書けなければ、送らずに続ける。
 * deadline は、替えた時に決めた締め（Date.now() の値）。鍵を待つのも、その残りまで（LOCK_WAIT_MS より長くは待たない）。
 * 送る待ちを返す（送らなければ undefined）。
 */
export function queueWait(ctx: Context, change: { text: string, hand: boolean, at: Date }, deadline: number, writeLocal: () => void): PendingWait | undefined {
  const to = target(ctx);
  if (to === undefined) {
    writeLocal();
    return undefined;
  }
  let held: Held;
  try {
    held = takeWaitLock(ctx, Math.min(LOCK_WAIT_MS, deadline - Date.now()));
  }
  catch {
    writeLocal();
    warn('鍵が取れないので送らない（手元の状態は書いた）');
    return undefined;
  }
  try {
    writeLocal();
    try {
      const seqFile = waitSeqFile(to.by);
      const n = (ctx.state.read<{ n?: number }>(seqFile)?.n ?? 0) + 1;
      ctx.state.write(seqFile, { n });
      const text = waitText(change.text);
      const at = change.at.toISOString();
      const item: PendingWait = { id: randomUUID(), by: to.by, n, kind: waitKindOf(change.text), ...(text === undefined ? {} : { text }), hand: change.hand, changedAt: at, sentAt: at };
      writePending(ctx, [...readPendingWaits(ctx).filter(i => i.by !== to.by), item]);
      return item;
    }
    catch {
      warn('控えを書けないので送らない（手元の状態は書いた）');
      return undefined;
    }
  }
  finally {
    dropWaitLock(held);
  }
}

/** 送り 1 つの結果。sent は送れた（200・201）、kept は控えに残す、refused は断られた（控えから外す）。 */
type Outcome = { kind: 'sent' } | { kind: 'kept' } | { kind: 'refused', code: number };

/** castlist が断った訳が、by のセッションを引けない（ref-not-found）か（commands/work.ts と同じ見方）。 */
const refNotFound = (error: string): boolean => error.includes('鍵の付随する id に無い') || error.includes('is not among the key bindings');

/** 答えを結果にする。応えない・混んでいる・待ちの口を持たない版（404。6.1.x まで）・中の失敗（5xx）・by を引けない 400 は残す。 */
function outcomeOf(reply: Reply): Outcome {
  if (reply.kind === 'ok') return { kind: 'sent' };
  if (reply.kind === 'down' || reply.kind === 'busy') return { kind: 'kept' };
  if (reply.code === 404 || reply.code >= 500) return { kind: 'kept' };
  if (reply.code === 400 && refNotFound(reply.error)) return { kind: 'kept' };
  return { kind: 'refused', code: reply.code };
}

/** 待ち 1 つを、締めまでの残りの時間で送る。 */
async function sendOne(ctx: Context, url: string, item: PendingWait, deadline: number): Promise<Outcome> {
  const wait = deadline - Date.now();
  if (wait <= 0) return { kind: 'kept' };
  const { id, sentAt, changedAt, ...rest } = item;
  return outcomeOf(await putWaitRow(ctx, url, id, { ...rest, changedAt: new Date(changedAt) }, new Date(sentAt), wait / 1000));
}

/**
 * 送った結果を控えに書く: 送れた・断られた待ちを外す（同じ id の物だけ。その間に替わった新しい待ちは残す）。断られた物は id と番号だけ残す。
 * 鍵を待つのは締めの残りまで。取れなければ控えはそのまま（同じ id の送り直しは 200 で済む）。
 */
function settle(ctx: Context, results: { item: PendingWait, outcome: Outcome }[], deadline: number): void {
  for (const { item, outcome } of results) {
    if (outcome.kind === 'refused') ctx.state.append(WAIT_REFUSED_FILE, { at: ctx.now().toISOString(), id: item.id, n: item.n, code: outcome.code });
  }
  const done = new Set(results.filter(r => r.outcome.kind !== 'kept').map(r => r.item.id));
  if (done.size === 0) return;
  try {
    withLock(ctx, Math.min(LOCK_WAIT_MS, deadline - Date.now()), () => writePending(ctx, readPendingWaits(ctx).filter(i => !done.has(i.id))));
  }
  catch {
    warn('締めまでに控えを書き直せなかった（次の送り直しで済ませる）');
  }
}

/** 始めて、まだ済んでいない送り。 */
const sending = new Set<Promise<void>>();
/** この process が送っている途中の待ちの id（片付けの送り直しが、同じ物を並べて送らないように）。 */
const inFlight = new Set<string>();

/**
 * 控えた待ちを送り始める（待たない。命令のほかの手と並べる）。deadline は、替えた時に決めた締め。送りも控えの書き直しも、その残りの時間だけ使う。
 * 済むのを待つのは {@link waitSendsSettled}。どの誤りも呑む。
 */
export function startWaitSend(ctx: Context, item: PendingWait, deadline: number): void {
  const to = target(ctx);
  if (to === undefined) return;
  inFlight.add(item.id);
  const run = (async (): Promise<void> => {
    try {
      settle(ctx, [{ item, outcome: await sendOne(ctx, to.url, item, deadline) }], deadline);
    }
    catch {
      warn('送りに落ちた', item.id);
    }
  })().finally(() => {
    inFlight.delete(item.id);
    sending.delete(run);
  });
  sending.add(run);
}

/** 始めた送りがみな済むのを待つ（どれも替えた時に決めた締めで切れる）。命令の終わりと、試験が呼ぶ。誤りは投げない。 */
export async function waitSendsSettled(): Promise<void> {
  while (sending.size > 0) await Promise.all(sending);
}

/** 送り直しの結果。expired は、替えてから MAX_AGE_MS を過ぎて、送らずに消した数。 */
export interface FlushedWaits {
  sent: number
  kept: number
  refused: number
  expired: number
}

/**
 * 控えに残った待ちを、同じ id と同じ本文で、並べて送り直す（TPM メンバーの側の片付けから）。替えてから MAX_AGE_MS を過ぎた物は送らずに消す。
 * 締めは入口で決め、期限切れの書き直し・送り・控えの書き直しが、みなその残りを使う（全体で budgetMs まで）。
 * AI の CLI の外（会話の id が無い）では送らない（新しい待ちを送らない時と揃える）。この process が送っている途中の物も送らない。
 */
export async function flushWaits(ctx: Context, url: string, budgetMs: number = WAIT_BUDGET_MS): Promise<FlushedWaits> {
  const none: FlushedWaits = { sent: 0, kept: readPendingWaits(ctx).length, refused: 0, expired: 0 };
  if (currentSessionRef(ctx.env) === undefined) return none;
  const deadline = Date.now() + budgetMs;
  const now = ctx.now().getTime();
  const old = readPendingWaits(ctx).filter(i => now - Date.parse(i.changedAt) >= MAX_AGE_MS);
  if (old.length > 0) {
    const gone = new Set(old.map(i => i.id));
    try {
      withLock(ctx, Math.min(LOCK_WAIT_MS, deadline - Date.now()), () => writePending(ctx, readPendingWaits(ctx).filter(i => !gone.has(i.id))));
    }
    catch {
      warn('期限の過ぎた控えを消せなかった（次の回に消す）');
      return none;
    }
  }
  const items = readPendingWaits(ctx).filter(i => !inFlight.has(i.id));
  const results = await Promise.all(items.map(async item => ({ item, outcome: await sendOne(ctx, url, item, deadline).catch((): Outcome => ({ kind: 'kept' })) })));
  settle(ctx, results, deadline);
  return {
    sent: results.filter(r => r.outcome.kind === 'sent').length,
    kept: readPendingWaits(ctx).length,
    refused: results.filter(r => r.outcome.kind === 'refused').length,
    expired: old.length,
  };
}
