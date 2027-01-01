// 控えた写し（heavy-outbox.ts）を、resource-scheduler（CPU の割り当てのサービス。AI-130 の段 6）へ送る。
// 送るのは、判じないで入れる口（ImportRecords）。正は今の file のままで、サービスは写しを貯めるだけ（サービスの DB が「手の道の間」の時だけ受ける）。
// 決まり:
//   - 控えた順に 1 件ずつ送る（サービスは、取り消した割り当てと置き直した割り当てを、届いた順で見分ける）。
//   - サービスが応えない・混んでいる・「手の道の間」でない時は、そこでやめて控えを残す（次に送る時に、先に送る）。命令は止めない。
//   - サービスが形で断った物（400・422）は、控えから外して resource-scheduler-refused.jsonl に残す（送り直しても通らない）。
//   - そのほかの誤りの答え（404・401・403・429・5xx）は、直れば通るので、そこでやめて控えを残す（訳を roster heavy mirror が出す）。
//   - guard（Bash の前の hook）は控えるだけで送らない（mirrorDropped。次に送る命令が、書いた順で先に送る）。
//   - 流れている回は、60 秒ごとに心拍を送る（控えを送り切った時だけ。心拍は控えない）。
// サービスの道（道の印が在る間。AI-130 の段 9b）では、送り先は道の印の URL で、送るのは host が判じて流した回（push の確かめ・素の回。
// ImportRecords）と、届いていない「回の終わり」（EndRun）だけ。手の道の間に控えた割り当てと回の写しは、送らずに控えから外す
// （サービスは受けない。切り替えの前に送り切るのは、切り替えの命令の仕事）。流れている回の心拍は BeatRun で送る。
// 送りは鍵（resource-scheduler-outbox.lock）を持った 1 つの process だけがする（2 つが同じ控えを並べて送ると、順が入れ替わりうる）。
import { appendFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce } from './clients.ts';
import { emptyEntry, manualPart, type MirrorEntry, MIRROR_OUTBOX, mirrorTarget, type PermitCopy, type RunCopy, runCopy, servicePart, takeQueued } from './heavy-outbox.ts';
import { alive, dropLock, lockHolder, newLockOwner, tryTakeLock } from './owned-lock.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS, resourceSchedulerClient } from './resource-scheduler.ts';
import { recordsOf } from './heavy-records.ts';

/** 送る間だけ持つ鍵の名（記録の隣）。 */
export const MIRROR_LOCK = 'resource-scheduler-outbox.lock';
/** サービスが形で断った物を残す file（記録の隣）。 */
export const MIRROR_REFUSED = 'resource-scheduler-refused.jsonl';
/** 1 度の送りに使う長さの上限（ms）。過ぎたら残りは次に送る（命令の終わりを長く待たせない）。 */
export const FLUSH_MS = 5000;
/** 流れている回の心拍の間（ms。DevOps の答え: 60 秒ごと。続けて 3 度欠けたら切れと見る）。 */
export const BEAT_MS = 60_000;
/** 入れる者の名（サービスの記録に残る）。 */
const BY = 'roster';

/**
 * 1 件を送った結果。down は応えない・混んでいる、held は「手の道の間」でない、kept はそのほかの誤りの答え（バージョンが古い 404・設定の誤り 401・403・一時の誤り 429・5xx）。
 * この 3 つは控えを残す。refused は形で断られた（400・422。送り直しても通らないので、控えから外す）。
 */
export type Sent = 'sent' | 'down' | 'held' | { kept: string } | { refused: string };

/** 1 件を送る口（試験で替える）。 */
export type MirrorSend = (url: string, entry: MirrorEntry) => Promise<Sent>;

const date = (text: string): Date => new Date(text);

/** 割り当ての写しを、判じないで入れる口（ImportRecords）の入力の形にする。 */
export const permitInput = (p: PermitCopy): ResourceScheduler.PermitRecord => ({
  ...p,
  from: date(p.from),
  until: date(p.until),
  kinds: p.kinds as ResourceScheduler.Kind[] | undefined,
  removed: p.removed === undefined ? undefined : date(p.removed),
});

const runInput = (r: RunCopy): ResourceScheduler.RunRecord => ({
  ...r,
  at: date(r.at),
  permitFrom: r.permitFrom === undefined ? undefined : date(r.permitFrom),
  beat: r.beat === undefined ? undefined : date(r.beat),
  ended: r.ended === undefined ? undefined : date(r.ended),
});

/** 生成した client で 1 件送る口。make は client を作る関数（試験は偽の HTTP を持つ client を作る物を渡す）。 */
export const mirrorSend = (make: (url: string) => ResourceScheduler.ResourceSchedulerClient = url => resourceSchedulerClient(url)): MirrorSend => async (url, entry) => {
  const api = resourceSchedulerApi();
  const end = entry.end;
  const sent = end === undefined
    ? await sendOnce(
        () => make(url),
        (client, options) => client.send(new api.ImportRecordsCommand({ by: BY, permits: (entry.permits ?? []).map(permitInput), runs: (entry.runs ?? []).map(runInput) }), options),
        { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: 'resource-scheduler が ImportRecords を持たない（resource-scheduler のバージョンが古い）' },
      )
    // 回の終わり: サービスが始まりを記した回を終える（知らない id・もう終わった回にも 200 で答えるので、送り直しても 2 度は記さない）。
    : await sendOnce(
        () => make(url),
        (client, options) => client.send(new api.EndRunCommand({ ...end, ended: date(end.ended), by: BY }), options),
        { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: 'resource-scheduler が EndRun を持たない（resource-scheduler のバージョンが古い）' },
      );
  if (sent.kind === 'ok') return 'sent';
  if (sent.kind === 'down' || sent.code === 503) return 'down';
  // 409 は、サービスの今の道が、送る物と合わない（記録の写しは NotManualMode、回の終わりは ManualMode）。記録の誤りでなく、サービスの今の状態なので、控えを残す。
  if (sent.code === 409) return 'held';
  // 形の誤りだけを外す。ほかの番号は、サービスや設定が直れば通るので残す（外すと、写しが欠けたまま送り直す道が無い）。
  if (sent.code === 400 || sent.code === 422) return { refused: `${sent.code} ${sent.message}` };
  return { kept: `${sent.code} ${sent.message}` };
};

/** 送った結果。 */
export interface Flushed {
  /**
   * off は印が無い、busy はほかの process が送っている、done は控えを送り切った、down はサービスが応えない、held は「手の道の間」でない、
   * time は長さの上限で残した、error は送りの道の誤り（client を読めない・サービスが 404・401・403・429・5xx で答えた など。控えは残る）。
   */
  state: 'off' | 'busy' | 'done' | 'down' | 'held' | 'time' | 'error'
  /** 送れた数。 */
  sent: number
  /** 形で断られて、控えから外した数。 */
  refused: number
  /** 残した控えの数。 */
  left: number
  /** error の訳。 */
  reason?: string
}

/** 控えの file の名（書いた順）。 */
export function outboxNames(dir: string): string[] {
  try {
    return readdirSync(join(dir, MIRROR_OUTBOX)).filter(n => n.endsWith('.json') && !n.startsWith('.')).sort();
  }
  catch {
    return [];
  }
}

/** 断られた物の数（file の行の数）。 */
export function refusedCount(dir: string): number {
  try {
    return readFileSync(join(dir, MIRROR_REFUSED), 'utf8').split('\n').filter(l => l.trim() !== '').length;
  }
  catch {
    return 0;
  }
}

/** 送りの鍵を取る（待たない）。持ち主の process がもう居ない鍵は、1 度だけ取り直す。取れたら持ち主の印を返す。 */
function takeFlushLock(lock: string): string | undefined {
  const owner = newLockOwner();
  for (let tries = 0; tries < 2; tries++) {
    if (tryTakeLock(lock, owner, String(process.pid))) return owner;
    const held = lockHolder(lock);
    if (held === undefined) continue;
    const pid = Number(held.text);
    if (Number.isInteger(pid) && alive(pid)) return undefined;
    dropLock(lock, held.owner);
  }
  return undefined;
}

/**
 * 控えを、書いた順に送る。誤りは投げない（写しの送りで、命令を落とさない）。
 * 送る間に足された控えも続けて送り、控えが空になるか、送れなくなるか、limitMs を過ぎたら終わる。
 */
export async function flushMirror(dir: string, send: MirrorSend = mirrorSend(), limitMs: number = FLUSH_MS, now: () => Date = () => new Date()): Promise<Flushed> {
  let mark: ReturnType<typeof mirrorTarget>;
  try {
    mark = mirrorTarget(dir);
  }
  catch (e) {
    // 道の印が読めない間は、どちらの道の物も送らない（控えは残る）。
    return { state: 'error', sent: 0, refused: 0, left: outboxNames(dir).length, reason: e instanceof Error ? e.message : String(e) };
  }
  if (mark === undefined) return { state: 'off', sent: 0, refused: 0, left: 0 };
  if (outboxNames(dir).length === 0) return { state: 'done', sent: 0, refused: 0, left: 0 };
  const lock = join(dir, MIRROR_LOCK);
  let owner: string | undefined;
  try {
    owner = takeFlushLock(lock);
  }
  catch (e) {
    return { state: 'error', sent: 0, refused: 0, left: outboxNames(dir).length, reason: e instanceof Error ? e.message : String(e) };
  }
  if (owner === undefined) return { state: 'busy', sent: 0, refused: 0, left: outboxNames(dir).length };
  let sent = 0;
  let refused = 0;
  const end = (state: Flushed['state'], reason?: string): Flushed => ({ state, sent, refused, left: outboxNames(dir).length, ...(reason === undefined ? {} : { reason }) });
  const refuse = (name: string, reason: string, entry?: MirrorEntry): void => {
    appendFileSync(join(dir, MIRROR_REFUSED), `${JSON.stringify({ at: now().toISOString(), name, reason, ...(entry === undefined ? {} : { entry }) })}\n`);
    rmSync(join(dir, MIRROR_OUTBOX, name), { force: true });
    refused += 1;
  };
  const deadline = Date.now() + limitMs;
  try {
    for (;;) {
      const names = outboxNames(dir);
      if (names.length === 0) return end('done');
      for (const name of names) {
        if (Date.now() >= deadline) return end('time');
        let entry: MirrorEntry;
        try {
          entry = JSON.parse(readFileSync(join(dir, MIRROR_OUTBOX, name), 'utf8')) as MirrorEntry;
        }
        catch (e) {
          // 読めない控えは、その 1 件だけを外す（送るたびに、ここで止まらないように）。
          refuse(name, `控えの file を読めない（${e instanceof Error ? e.message : String(e)}）`);
          continue;
        }
        // 今の道に合う分だけを送る（控えた後に道が替わった物）。合う分が無い控えは、送らずに外す。
        const whole = entry;
        entry = mark.service ? servicePart(entry) : manualPart(entry);
        // 道が替わって送らない分は、消す前に、断られた物の file に残す（後で照らせるように。送った・断られたの数には入れない）。
        const dropped = mark.service ? (whole.permits ?? []).length > 0 || (whole.runs ?? []).length !== (entry.runs ?? []).length : whole.end !== undefined;
        if (dropped) appendFileSync(join(dir, MIRROR_REFUSED), `${JSON.stringify({ at: now().toISOString(), name, reason: `道が替わって送らなかった（今は${mark.service ? 'サービスの道' : '手の道'}）`, entry: whole })}\n`);
        if (emptyEntry(entry)) {
          rmSync(join(dir, MIRROR_OUTBOX, name), { force: true });
          continue;
        }
        const r = await send(mark.url, entry);
        if (r === 'down' || r === 'held') return end(r);
        if (typeof r === 'object' && 'kept' in r) return end('error', r.kept);
        if (r === 'sent') {
          rmSync(join(dir, MIRROR_OUTBOX, name), { force: true });
          sent += 1;
        }
        else refuse(name, r.refused, entry);
      }
    }
  }
  catch (e) {
    return end('error', e instanceof Error ? e.message : String(e));
  }
  finally {
    dropLock(lock, owner);
  }
}

/** 流れている回の心拍を 1 度送る（控えを送り切った時だけ。順を保つ）。終わった回・記録に無い回には送らない。誤りは投げない。 */
export async function beatMirror(dir: string, id: string, send: MirrorSend = mirrorSend(), now: () => Date = () => new Date()): Promise<void> {
  try {
    const mark = mirrorTarget(dir);
    // サービスの道の心拍は、下の beating が BeatRun で送る。
    if (mark === undefined || mark.service) return;
    if ((await flushMirror(dir, send, FLUSH_MS, now)).state !== 'done') return;
    const runs = recordsOf(dir).host.readRuns();
    const start = runs.starts.find(s => s.id === id);
    if (start === undefined || runs.ends.has(id)) return;
    await send(mark.url, { runs: [{ ...runCopy(start), beat: now().toISOString() }] });
  }
  catch {
    // 心拍は、送れなければ次の回に送る。
  }
}

/** この process が待たずに始めた送り（命令の終わりに、済むのを待つ）。 */
const inFlight = new Set<Promise<unknown>>();

/** 鍵をほかの process が持っていた時に、命令の終わりで送り直す回数と間（ms）。 */
const BUSY_RETRIES = 3;
const BUSY_WAIT_MS = 200;

/** サービスの道の心拍を 1 度送る口（試験で替える）。idle は、cargo run が組み終えて自分の binary を流しているだけか。誤りは投げない。 */
export type BeatSend = (url: string, id: string, idle: boolean, load1?: number) => Promise<void>;

/** 生成した client で心拍を送る口。答えの `stop` は使わない（軽い割り当ての回の止めは、host の見張りがする）。 */
export const beatSend = (make: (url: string) => ResourceScheduler.ResourceSchedulerClient = url => resourceSchedulerClient(url)): BeatSend => async (url, id, idle, load1) => {
  try {
    await sendOnce(
      () => make(url),
      (client, options) => client.send(new (resourceSchedulerApi().BeatRunCommand)({ id, ...(idle ? { idle: true } : {}), ...(load1 === undefined ? {} : { load1: Number(load1.toFixed(2)) }) }), options),
      { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: 'resource-scheduler が BeatRun を持たない（resource-scheduler のバージョンが古い）' },
    );
  }
  catch {
    // 心拍は、送れなければ次の回に送る。
  }
};

/**
 * サービスの道の間だけ、load1 を載せた心拍を 1 度送る（撮りの終わりの行の前に、見張りで読んだ最大の load を runs.load_max に届ける。
 * 60 秒おきの心拍は短い撮りでは 1 度も送られないため。local-102）。印が無い・手の道なら何もしない。
 */
export async function beatLoadOnce(dir: string, id: string, beat: BeatSend, load1: number): Promise<void> {
  let mark: ReturnType<typeof mirrorTarget>;
  try {
    mark = mirrorTarget(dir);
  }
  catch {
    return;
  }
  if (mark === undefined || !mark.service) return;
  await beat(mark.url, id, false, load1);
}

/**
 * 回が流れている間、everyMs ごとに心拍を送る。返す関数を呼ぶと止まる（回が終わった時に呼ぶ）。
 * 初めに 1 度、控えを送る（始めの行を、回が終わるのを待たずにサービスへ届ける）。印が無ければ何もしない。
 * サービスの道では、心拍を BeatRun で送る（service の beat。idle は、その時に組み終えているか）。
 */
export function beating(dir: string, id: string, send: MirrorSend = mirrorSend(), everyMs: number = BEAT_MS, now: () => Date = () => new Date(), service?: { beat: BeatSend, idle: () => boolean }): () => void {
  let mark: ReturnType<typeof mirrorTarget>;
  try {
    mark = mirrorTarget(dir);
  }
  catch {
    return () => undefined;
  }
  if (mark === undefined) return () => undefined;
  const { url } = mark;
  const beat = mark.service
    ? async (): Promise<void> => {
      await flushMirror(dir, send, FLUSH_MS, now);
      await service?.beat(url, id, service.idle());
    }
    : (): Promise<void> => beatMirror(dir, id, send, now);
  let busy = false;
  const once = (work: () => Promise<unknown>): void => {
    if (busy) return;
    busy = true;
    const running = work().catch(() => undefined).finally(() => {
      busy = false;
      inFlight.delete(running);
    });
    inFlight.add(running);
  };
  once(() => flushMirror(dir, send, FLUSH_MS, now));
  const timer = setInterval(() => once(beat), everyMs);
  // 心拍の輪だけで、命令の process を生かし続けない。
  timer.unref();
  return () => clearInterval(timer);
}

/**
 * この process が控えた物を、この process では送らない事にする（guard が呼ぶ。Bash の前の hook を、網の待ちで遅くしない）。
 * 控えの file は残り、次に送る命令（記録を書いた命令の終わり・心拍・roster heavy mirror）が、書いた順で先に送る。
 */
export function mirrorDropped(): void {
  takeQueued();
}

/** この process が控えた物を送る（命令の終わりに呼ぶ。program.ts）。誤りは投げない。 */
export async function mirrorSettled(send: MirrorSend = mirrorSend()): Promise<void> {
  // 先に、心拍の輪が始めた送りが済むのを待つ（同じ process の送りが鍵を持ったままだと、下の送りが busy で残す）。
  await Promise.all([...inFlight]);
  for (const dir of takeQueued()) {
    for (let tries = 0; tries <= BUSY_RETRIES; tries++) {
      // ほかの process が送っている間は、少し待って送り直す（その process は、送る間に足された控えも送るが、終わり際に足した物は残りうる）。
      if ((await flushMirror(dir, send)).state !== 'busy') break;
      await new Promise(resolve => setTimeout(resolve, BUSY_WAIT_MS));
    }
  }
}
