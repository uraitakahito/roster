// 軽い割り当ての内の回を、process group ごと起こし・見張り・止める（local-5。plan-3 の 2 章 6・8）。heavy run と roster chrome run が使う。
// 直の子だけが先に終わり、pnpm・shell・Chrome の helper が残ると、終わりの行の後にほかの回を通しうるので、止める時は group ごと SIGTERM を送り、
// TERM_WAIT_MS 待って残れば SIGKILL を送り、KILL_WAIT_MS 待っても残った pid は「止めきれない」として返す（記録の回は、それが居る間流れていると読む）。
// 子が自分で終わった時も、group に残りが居れば同じ止め方で片付ける。group の照会が読めない時は、残りを確かめられない印（group）を返す。
import { execFileSync, spawn } from 'node:child_process';
import type { StuckProc } from './heavy-runs.ts';

/** SIGTERM の後、group が空くのを待つ長さ（ms）。 */
export const TERM_WAIT_MS = 10_000;
/** SIGKILL の後、group が空くのを待つ長さ（ms）。 */
export const KILL_WAIT_MS = 5_000;
/** 撮りが正しく終わった後、出力の pipe が閉じるのを待つ上限（ms。孫が pipe を持ち続けても、ここで切る）。 */
export const CLOSE_WAIT_MS = 2_000;
/** 空くのを見直す間（ms）。 */
const GROUP_POLL_MS = 500;

/** 見張りの求め。 */
export interface RunControl {
  /** 1 回の長さの上限（ms）。越えたら止める。 */
  limitMs: number
  /** 見張りの間（ms）。 */
  everyMs: number
  /** 見張りのたびに呼ぶ。止める訳を返せば止める（load 40 を越えた後の枠など）。 */
  check: () => string | undefined
  /**
   * 呼ぶ側が終えた時の合図（roster chrome shot が撮り終えた時。local-102）。合図が来たら group を片付けるが、止めた訳（stopped）は書かず、
   * 片付けきれば 0 で終える（撮り終えた回を「止めた回」と記さない）。上限・check の止めは今のまま。
   */
  done?: AbortSignal
}

/** group を見る・止める口（試験で替える）。 */
export interface GroupOps {
  /** group の中の pid（ps が読めない時は undefined）。 */
  members(pgid: number): number[] | undefined
  /** group へ合図を送る（もう居なくても誤りにしない）。 */
  signal(pgid: number, sig: NodeJS.Signals): void
  /** pid の始まった時刻の字。 */
  startedAt(pid: number): string | undefined
  /** 待つ。 */
  sleep(ms: number): Promise<void>
}

/** process group の中の pid（ps が読めない時は undefined）。heavy run と撮りの記録の数え（RunProcs.group）も使う。 */
export function groupMembers(pgid: number): number[] | undefined {
  try {
    const out = execFileSync('ps', ['-A', '-o', 'pid=,pgid='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
    return out.split('\n').map(l => l.trim().split(/\s+/).map(Number)).filter(([pid, g]) => g === pgid && Number.isInteger(pid)).map(([pid]) => pid as number);
  }
  catch {
    return undefined;
  }
}

/** 本物の group の口。 */
export const realGroupOps = (startedAt: (pid: number) => string | undefined): GroupOps => ({
  members: groupMembers,
  signal: (pgid, sig) => {
    try {
      process.kill(-pgid, sig);
    }
    catch {
      // もう居ない。
    }
  },
  startedAt,
  sleep: ms => new Promise(done => setTimeout(done, ms)),
});

/**
 * group が空くまで待つ（waitMs まで）。空けば true。ps が読めない時は空いたと読まない（締まる側）。
 */
async function emptied(pgid: number, ops: GroupOps, waitMs: number): Promise<boolean> {
  for (let waited = 0; ; waited += GROUP_POLL_MS) {
    const left = ops.members(pgid);
    if (left !== undefined && left.length === 0) return true;
    if (waited >= waitMs) return false;
    await ops.sleep(GROUP_POLL_MS);
  }
}

/**
 * group を止める: 空いていなければ SIGTERM、TERM_WAIT_MS の後も残れば SIGKILL、KILL_WAIT_MS の後も残った pid（と始まった時刻）を返す。
 * 照会が読めず残りを確かめられない時は、group の番号に印（group）を付けて返す（居る pid とは限らないので、kill の的に出さない。review-6 の 4）。
 */
export async function settleGroup(pgid: number, ops: GroupOps): Promise<StuckProc[]> {
  const now = ops.members(pgid);
  if (now !== undefined && now.length === 0) return [];
  ops.signal(pgid, 'SIGTERM');
  if (await emptied(pgid, ops, TERM_WAIT_MS)) return [];
  ops.signal(pgid, 'SIGKILL');
  if (await emptied(pgid, ops, KILL_WAIT_MS)) return [];
  const left = ops.members(pgid);
  if (left === undefined) return [{ pid: pgid, group: true }];
  return left.map((pid) => {
    const started = ops.startedAt(pid);
    return started === undefined ? { pid } : { pid, started };
  });
}

/**
 * group で動かした結果。stopped は止めた訳（自分で終わったなら無し）、stuck は止めきれなかった process。stdout・stderr は capture の時だけ集めた字。
 * 止めた・止めきれない回の status は、子が 0 で終わっても 0 にしない（1。review-6 の 3）。
 */
export interface GroupResult { status: number | null, signal: string | null, stopped?: string, stuck: StuckProc[], stdout?: string, stderr?: string }

/** 起こし方。capture なら stdout・stderr を集めて返す（撮り。無ければ親の stdio をそのまま渡す）。 */
export interface GroupStart { capture?: boolean }

/**
 * 子を新しい process group で起こし（detached）、control の長さと check で見張り、止める時と終わった後に group を片付ける。
 * 結果は、子が終わって group を片付けた時か、止めても直の子が残った時（止めきれない）に 1 度だけ返す。SIGINT・SIGTERM・SIGHUP を受けたら group へ送る。
 */
export function runInGroup(argv: string[], env: NodeJS.ProcessEnv, control: RunControl, ops: GroupOps, how: GroupStart = {}): Promise<GroupResult> {
  return new Promise((done) => {
    const [cmd = '', ...args] = argv;
    const child = spawn(cmd, args, { stdio: how.capture === true ? ['ignore', 'pipe', 'pipe'] : 'inherit', env, detached: true });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (d: string) => {
      stdout += d;
    });
    child.stderr?.setEncoding('utf8').on('data', (d: string) => {
      stderr += d;
    });
    const pgid = child.pid;
    const began = Date.now();
    let stopped: string | undefined;
    const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const pass = (sig: NodeJS.Signals): void => {
      if (pgid !== undefined) ops.signal(pgid, sig);
    };
    for (const sig of signals) process.on(sig, pass);
    let finished = false;
    let exited = false;
    // 出力の pipe が閉じた時（撮りの出力を読み終えた時）。
    const closed = new Promise<void>((resolve) => {
      child.on('close', () => resolve());
    });
    /** 子の参照と pipe を外す（直の子が残っても、roster の process が終わりを待たないように。review-7 の 1）。 */
    const release = (): void => {
      child.unref();
      child.stdout?.destroy();
      child.stderr?.destroy();
    };
    const finish = (status: number | null, signal: string | null, stuck: StuckProc[]): void => {
      if (finished) return;
      finished = true;
      clearInterval(watch);
      for (const sig of signals) process.off(sig, pass);
      control.done?.removeEventListener('abort', end);
      const failed = stopped !== undefined || stuck.length > 0;
      if (ended && !failed) {
        done({ status: 0, signal: null, stuck, ...(how.capture === true ? { stdout, stderr } : {}) });
        return;
      }
      done({ status: failed && (status === 0 || status === null) ? 1 : status, signal, ...(stopped === undefined ? {} : { stopped }), stuck, ...(how.capture === true ? { stdout, stderr } : {}) });
    };
    let stopping: Promise<StuckProc[]> | undefined;
    const stop = (why: string): void => {
      if (stopping !== undefined || pgid === undefined) return;
      stopped = why;
      stopping = settleGroup(pgid, ops);
      // 止めても直の子が残れば close は来ない。止めの結びで結果を決める（review-6 の 3）。
      void stopping.then((stuck) => {
        if (stuck.length > 0 && !exited) {
          release();
          finish(null, 'SIGKILL', stuck);
        }
      });
    };
    // 呼ぶ側が終えた: 止めた訳を書かずに group を片付ける（片付けきれば、子の終わり方に依らず 0）。
    let ended = false;
    const end = (): void => {
      if (stopping !== undefined || pgid === undefined || exited) return;
      ended = true;
      stopping = settleGroup(pgid, ops);
      void stopping.then((stuck) => {
        if (stuck.length > 0 && !exited) {
          release();
          finish(null, 'SIGKILL', stuck);
        }
      });
    };
    if (control.done?.aborted === true) queueMicrotask(end);
    else control.done?.addEventListener('abort', end, { once: true });
    const watch = setInterval(() => {
      if (Date.now() - began >= control.limitMs) {
        stop(control.limitMs % 60_000 === 0 ? `${control.limitMs / 60_000} 分を越えた` : `${control.limitMs / 1000} 秒を越えた`);
        return;
      }
      try {
        const why = control.check();
        if (why !== undefined) stop(why);
      }
      catch {
        // 見張りの読みが落ちた回は見送る。
      }
    }, control.everyMs);
    const settle = async (status: number | null, signal: string | null): Promise<void> => {
      if (exited) return;
      exited = true;
      clearInterval(watch);
      // 子が終わった後も group に残り（pnpm・shell の下の試験・Chrome の helper）が居れば片付ける。止める途中なら、その結びを待つ。
      const stuck = stopping !== undefined ? await stopping : pgid === undefined ? [] : await settleGroup(pgid, ops);
      // 出力を集める時は、group を片付けた後、pipe が閉じる（読み終える）のを CLOSE_WAIT_MS まで待つ（exit の時点では末尾が残りうる。review-7 の 3）。
      if (how.capture === true) {
        // 待ちの時計は close を受けたら外す（読み終えた後に CLOSE_WAIT_MS まで roster を待たせない。review-8 の提案 2）。
        let timer: NodeJS.Timeout | undefined;
        await Promise.race([closed, new Promise<void>((resolve) => {
          timer = setTimeout(resolve, CLOSE_WAIT_MS);
        })]);
        clearTimeout(timer);
      }
      if (stuck.length > 0) release();
      else {
        child.stdout?.destroy();
        child.stderr?.destroy();
      }
      finish(status, signal, stuck);
    };
    child.on('error', (e) => {
      stderr += e.message;
      if (how.capture !== true) process.stderr.write(`${e.message}\n`);
      void settle(127, null);
    });
    // close でなく exit で見る（group に残った孫が pipe を持つ間、close は来ない）。
    child.on('exit', (status, signal) => {
      void settle(status, signal);
    });
  });
}
