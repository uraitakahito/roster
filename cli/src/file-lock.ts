// file 1 つの鍵（同じ状態の folder を、いくつもの process が同時に書き替える所で使う）。待ちの控え（wait-send.ts）・仕事の記録の控え（commands/work.ts）・
// トークンの使用量の控え（commands/usage.ts。待たずに 1 度だけ取ろうとする）の鍵。
//
// - 取る: 中身（取った時刻 at・pid・token）を書き終えた隣の file を、鍵の名へ link で置く。在れば失敗するので 1 つの process だけが取れ、中身の無い鍵は生まれない。
// - 残った鍵: 取った process が落ちて残し、staleMs より古くなった鍵。外すのは、一度に 1 つの process だけ（隣の folder `<鍵>.reclaim` を mkdir で取った物）で、
//   取った後に鍵を読み直し、見た時と中身と印が同じ時だけ消す（2 つの process が同じ残った鍵を見て、片方が外して取り直した新しい鍵を、もう片方が消さないように）。
// - 外す: 中身が自分の物の時だけ消す。
import { randomUUID } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** 取った鍵（file の path と、自分の鍵の中身）。 */
export interface HeldLock {
  /** 鍵の file の path。 */
  file: string
  /** 自分が置いた鍵の中身（外す時に、自分の物かを見る）。 */
  text: string
}

/** 鍵の決め。 */
export interface FileLockOptions {
  /** 残った鍵とみなす古さ（ms）。外す権利の folder にも同じ古さを当てる。 */
  staleMs: number
  /** 鍵の中身に書く、取った時刻（Date.now() の数か ISO の字）。 */
  at: number | string
  /** 中身の時刻と比べる今（ms）を読む。取ろうとする回ごとに読み直す（待つ間に古くなった鍵も外せるように）。中身の無い・読めない鍵は、file の書いた時刻を Date.now() と比べる。 */
  now: () => number
  /** 取れなかった時の誤りの文。 */
  busy: string
}

/** 鍵の file の、今の中身と印（中身の字・inode・書いた時刻）。無ければ undefined。 */
interface LockSeen {
  text: string
  ino: number
  mtimeMs: number
}

function lockSeen(file: string): LockSeen | undefined {
  try {
    const s = statSync(file);
    return { text: readFileSync(file, 'utf8'), ino: s.ino, mtimeMs: s.mtimeMs };
  }
  catch {
    return undefined;
  }
}

/**
 * 鍵が、取った process が落ちて残した物か。中身の時刻（at。数か ISO の字）が古い物。中身が空・読めない物（書いている途中かもしれない）は、
 * 取られているとみなし、file の書いた時刻が古い時だけ残った物とみなす。
 */
function staleLock(seen: LockSeen, now: number, staleMs: number): boolean {
  try {
    const at = (JSON.parse(seen.text) as { at?: unknown }).at;
    if (typeof at === 'number') return now - at >= staleMs;
    if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) return now - Date.parse(at) >= staleMs;
  }
  catch {
    // 空・読めない: 下の書いた時刻で決める。
  }
  return Date.now() - seen.mtimeMs >= staleMs;
}

/**
 * 残った鍵を外す。外す権利を取れた時だけ true（呼ぶ側はすぐ取り直す）。取れない時は false（呼ぶ側は締めを見て少し待つ）。
 * 権利の folder が staleMs より古ければ、外す途中で落ちた process の物とみなし、自分だけの名へ rename で移してから消す
 * （同じ古い folder を 2 つの process が消しあう誤りを防ぐ）。その回は外さず、次の回に mkdir から取り直す。
 * 残る稀な競合: 古いと見た後に、ほかが古い folder を片付けて新しい権利を取ると、その新しい folder を移しうる（権利を持ったまま落ちた
 * process があり、その古さの後に 2 つ以上が同時に古いと見た時だけ。害は、残った鍵の外し合いに戻るだけ。roster #634 の review-17）。
 */
function reclaim(file: string, seen: LockSeen, staleMs: number): boolean {
  const guard = `${file}.reclaim`;
  try {
    mkdirSync(guard);
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    try {
      if (Date.now() - statSync(guard).mtimeMs >= staleMs) {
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

/** 1 度取ろうとする。took は取れた、again はすぐ取り直す（残った鍵を外せた）、busy は少し待つ。 */
function attempt(file: string, tmp: string, options: Omit<FileLockOptions, 'busy'>): 'took' | 'again' | 'busy' {
  try {
    linkSync(tmp, file);
    return 'took';
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  const seen = lockSeen(file);
  // 外せた時だけすぐ取り直す。外す権利をほかが持つ時は、締めの判じと待ちへ進む（権利の folder が残っても回り続けない）。
  if (seen !== undefined && staleLock(seen, options.now(), options.staleMs) && reclaim(file, seen, options.staleMs)) return 'again';
  return 'busy';
}

/** 鍵の中身を、隣の file に書き終える。 */
function prepare(file: string, at: number | string): { text: string, tmp: string } {
  mkdirSync(dirname(file), { recursive: true });
  const text = JSON.stringify({ at, pid: process.pid, token: randomUUID() });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(tmp, text);
  return { text, tmp };
}

/** 少し待つ（同期のまま。待ちの鍵は、状態を書く命令の中の同期の手から取るので）。 */
const pauseSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** 鍵を取る（同期のまま待つ。20 ms ごとに見直す）。waitMs の内に取れなければ誤り。 */
export function takeFileLock(file: string, waitMs: number, options: FileLockOptions): HeldLock {
  const { text, tmp } = prepare(file, options.at);
  const until = Date.now() + Math.max(0, waitMs);
  try {
    for (;;) {
      const step = attempt(file, tmp, options);
      if (step === 'took') return { file, text };
      if (step === 'again') continue;
      if (Date.now() >= until) throw new Error(options.busy);
      pauseSync(Math.min(20, Math.max(1, until - Date.now())));
    }
  }
  finally {
    unlinkSync(tmp);
  }
}

/** 鍵を取る（ほかの処理を止めないよう、非同期で待つ。50 ms ごとに見直す）。waitMs の内に取れなければ誤り。 */
export async function takeFileLockAsync(file: string, waitMs: number, options: FileLockOptions): Promise<HeldLock> {
  const { text, tmp } = prepare(file, options.at);
  const until = Date.now() + Math.max(0, waitMs);
  try {
    for (;;) {
      const step = attempt(file, tmp, options);
      if (step === 'took') return { file, text };
      if (step === 'again') continue;
      if (Date.now() >= until) throw new Error(options.busy);
      await new Promise(resolve => setTimeout(resolve, Math.min(50, Math.max(1, until - Date.now()))));
    }
  }
  finally {
    unlinkSync(tmp);
  }
}

/** 鍵を 1 度だけ取ろうとする（待たない。残った鍵は外して取り直す）。ほかの process が持っていれば undefined。 */
export function tryFileLock(file: string, options: Omit<FileLockOptions, 'busy'>): HeldLock | undefined {
  const { text, tmp } = prepare(file, options.at);
  try {
    for (;;) {
      const step = attempt(file, tmp, options);
      if (step === 'took') return { file, text };
      if (step === 'busy') return undefined;
    }
  }
  finally {
    unlinkSync(tmp);
  }
}

/** 取った鍵を外す（中身が自分の物の時だけ）。 */
export function dropFileLock(held: HeldLock): void {
  if (lockSeen(held.file)?.text === held.text) unlinkSync(held.file);
}
