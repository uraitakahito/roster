// 外の命令（hc・acli・gh）の打ち方。adapter はこの型を受け取り、試験では偽物に替える。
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

/** 出力の上限（バイト）。Node の既定の 1 MiB より大きくしてある（大きい出力（gh の一覧・画面の字）を切らないため）。 */
const MAX_OUTPUT = 64 * 1024 * 1024;

/** 命令を打ち、終わるまで待つ。命令が無いなど、起こせなかったときは status 127。`timeout` を過ぎて切ったときは status 124 と `timedOut`。 */
export const exec: Exec = (cmd, args, options = {}) => {
  const r = spawnSync(cmd, args, { cwd: options.cwd, input: options.input, timeout: options.timeout, env: options.env, encoding: 'utf8', maxBuffer: MAX_OUTPUT });
  if (r.error !== undefined && 'code' in r.error && r.error.code === 'ETIMEDOUT') return { status: 124, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${options.timeout} ミリ秒を過ぎたので切りました（ETIMEDOUT）`, timedOut: true };
  if (r.error) return { status: 127, stdout: '', stderr: r.error.message };
  return { status: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
};

/** LC_ALL が決めていた、誤りの文の言葉のほかの分類。LC_ALL を外す時に、この分類へその値を移す（gitEnv）。 */
const OTHER_LOCALE_CATEGORIES = ['LC_CTYPE', 'LC_COLLATE', 'LC_NUMERIC', 'LC_TIME', 'LC_MONETARY'] as const;

/**
 * 誤りの字を読んで訳を見分ける git に渡す環境変数（親の環境の、誤りの文の言葉だけを C にする）。roster は git の誤りの字（`fatal:`・
 * `! [rejected]`・`Authentication failed` など）を英語の字で探すが、git は言葉の設定（LANG=ja_JP.UTF-8 など）に従って訳して返す。git 2.98.0 は
 * 行の頭の `fatal:` まで「致命的 :」に訳し、roster push が訳の行を取り違えた（AI-120。台帳 #2394）。
 * LC_ALL=C にはしない: 字の分類（LC_CTYPE など）まで C になり、git が起こす hook・credential helper・filter も継ぐため（review-1 の指摘 2）。
 * LC_MESSAGES=C にし、それより先に効く LC_ALL は外して、その値をほかの分類に移す（LC_MESSAGES が C なら LANGUAGE は読まれない）。
 */
export function gitEnv(base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, LC_MESSAGES: 'C' };
  const all = env.LC_ALL;
  delete env.LC_ALL;
  if (all !== undefined && all !== '') for (const category of OTHER_LOCALE_CATEGORIES) env[category] = all;
  return env;
}
