// 外の命令（cmux・acli・gh）の打ち方。adapter はこの型を受け取り、試験では偽物に替える。
import { spawnSync } from 'node:child_process';

/** 打った命令の終了コードと出力。 */
export interface ExecResult {
  status: number
  stdout: string
  stderr: string
  /** `timeout` を過ぎて、命令を切った（spawnSync の ETIMEDOUT）。 */
  timedOut?: boolean
}

/** 命令を打つ folder と標準入力。 */
export interface ExecOptions {
  cwd?: string
  /** 標準入力に渡す字。 */
  input?: string
  /** 待つ上限（ミリ秒）。過ぎたら命令を切り、`timedOut` を付けて返す。 */
  timeout?: number
  /** 命令に渡す環境変数（無ければ、今の process の物）。 */
  env?: NodeJS.ProcessEnv
}

/** 外の命令を打つ関数の形。 */
export type Exec = (cmd: string, args: string[], options?: ExecOptions) => ExecResult;

/** 出力の上限（バイト）。Node の既定の 1 MiB より大きくしてある（前の版で、cmux の受信箱の 1,000 件（本文つきで 1 MiB を超える）が読めなかった。今は、cmux の受信箱を読まない）。 */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** 命令を打ち、終わるまで待つ。命令が無いなど、起こせなかったときは status 127。`timeout` を過ぎて切ったときは status 124 と `timedOut`。 */
export const exec: Exec = (cmd, args, options = {}) => {
  const r = spawnSync(cmd, args, { cwd: options.cwd, input: options.input, timeout: options.timeout, env: options.env, encoding: 'utf8', maxBuffer: MAX_OUTPUT });
  if (r.error !== undefined && 'code' in r.error && r.error.code === 'ETIMEDOUT') return { status: 124, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${options.timeout} ミリ秒を過ぎたので切りました（ETIMEDOUT）`, timedOut: true };
  if (r.error) return { status: 127, stdout: '', stderr: r.error.message };
  return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
};
