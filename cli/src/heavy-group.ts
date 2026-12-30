// 軽い枠の内の回を、process group ごと起こし・見張り・止める（local-5。plan-3 の 2 章 6）。
// 直の子だけが先に終わり、pnpm・shell の下の試験が残ると、終わりの行の後にほかの回を通しうるので、止める時は group ごと SIGTERM を送り、
// TERM_WAIT_MS 待って残れば SIGKILL を送り、KILL_WAIT_MS 待っても残った pid は「止めきれない」として返す（記録の回は、それが居る間流れていると読む）。
// 子が自分で終わった時も、group に残りが居れば同じ止め方で片付ける。
import { execFileSync, spawn } from 'node:child_process';
import type { StuckProc } from './heavy-runs.ts';

/** SIGTERM の後、group が空くのを待つ長さ（ms）。 */
export const TERM_WAIT_MS = 10_000;
/** SIGKILL の後、group が空くのを待つ長さ（ms）。 */
export const KILL_WAIT_MS = 5_000;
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

/** 本物の group の口。 */
export const realGroupOps = (startedAt: (pid: number) => string | undefined): GroupOps => ({
  members: (pgid) => {
    try {
      const out = execFileSync('ps', ['-A', '-o', 'pid=,pgid='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
      return out.split('\n').map(l => l.trim().split(/\s+/).map(Number)).filter(([pid, g]) => g === pgid && Number.isInteger(pid)).map(([pid]) => pid as number);
    }
    catch {
      return undefined;
    }
  },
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
 * group を止める: 空いていなければ SIGTERM、TERM_WAIT_MS の後も残れば SIGKILL、KILL_WAIT_MS の後も残った pid（と始まった時刻）を返す
 * （ps が読めず残りを確かめられない時は、group の番号の pid を残りとして返す。消えたと読まない）。
 */
export async function settleGroup(pgid: number, ops: GroupOps): Promise<StuckProc[]> {
  const now = ops.members(pgid);
  if (now !== undefined && now.length === 0) return [];
  ops.signal(pgid, 'SIGTERM');
  if (await emptied(pgid, ops, TERM_WAIT_MS)) return [];
  ops.signal(pgid, 'SIGKILL');
  if (await emptied(pgid, ops, KILL_WAIT_MS)) return [];
  const left = ops.members(pgid) ?? [pgid];
  return left.map((pid) => {
    const started = ops.startedAt(pid);
    return started === undefined ? { pid } : { pid, started };
  });
}

/** group で動かした結果。stopped は止めた訳（自分で終わったなら無し）、stuck は止めきれなかった process。 */
export interface GroupResult { status: number | null, signal: string | null, stopped?: string, stuck: StuckProc[] }

/**
 * 子を新しい process group で起こし（detached。stdio はそのまま渡す）、control の長さと check で見張り、止める時と終わった後に group を片付ける。
 * SIGINT・SIGTERM・SIGHUP を受けたら group へ送る。
 */
export function runInGroup(argv: string[], env: NodeJS.ProcessEnv, control: RunControl, ops: GroupOps): Promise<GroupResult> {
  return new Promise((done) => {
    const [cmd = '', ...args] = argv;
    const child = spawn(cmd, args, { stdio: 'inherit', env, detached: true });
    const pgid = child.pid;
    const began = Date.now();
    let stopped: string | undefined;
    const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const pass = (sig: NodeJS.Signals): void => {
      if (pgid !== undefined) ops.signal(pgid, sig);
    };
    for (const sig of signals) process.on(sig, pass);
    let stopping: Promise<StuckProc[]> | undefined;
    const stop = (why: string): void => {
      if (stopping !== undefined || pgid === undefined) return;
      stopped = why;
      stopping = settleGroup(pgid, ops);
    };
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
    let finished = false;
    const finish = async (status: number | null, signal: string | null): Promise<void> => {
      if (finished) return;
      finished = true;
      clearInterval(watch);
      // 子が終わった後も group に残り（pnpm・shell の下の試験）が居れば片付ける。止める途中なら、その結びを待つ。
      const stuck = stopping !== undefined ? await stopping : pgid === undefined ? [] : await settleGroup(pgid, ops);
      for (const sig of signals) process.off(sig, pass);
      done({ status, signal, ...(stopped === undefined ? {} : { stopped }), stuck });
    };
    child.on('error', (e) => {
      process.stderr.write(`${e.message}\n`);
      void finish(127, null);
    });
    child.on('exit', (status, signal) => {
      void finish(status, signal);
    });
  });
}
