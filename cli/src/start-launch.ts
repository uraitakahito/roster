// roster start が、その端末で TPM 側の行（組織なら Director、無ければ TPM メンバー）を起こす（t-59ea）。
// 起こすのは node でなく cli/bin/roster（sh）: node は起こす 1 行（--print と同じ字）を、sh が開いた fd（$ROSTER_START_FD）に書いて終わり、
// sh が、手を入れる前の PATH（打った shell の環境）のまま、その 1 行を exec sh -c で動かす。
// node の環境（nodenv の NODENV_*・PATH の頭のバージョンの bin など）を claude に渡さず、claude の上に node も残らない（review-1 の指摘 1・3）。
import { writeSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { envOf } from './env.ts';
import { insideCli } from './session.ts';

/**
 * 起こすか（そうでなければ、今までどおり 1 行を stdout に出す）。--print が無く、stdin・stdout・stderr が全て端末で、
 * AI の CLI の中（insideCli。Claude Code・Codex CLI）でない時だけ起こす（stderr は、警告と「Enter で起こす」の問いを出す所。逸らされていれば、見えない問いで待たないよう起こさない）。
 * 端末でない時（$(roster start)・試験・メンバーの Bash の中）と、AI の CLI の中から pty を持つ形（script・tmux）で打たれた時は起こさない:
 * メンバーや TPM メンバーの中で claude が入れ子に起きないように。
 */
export function shouldRun(o: { print: boolean, stdin: boolean, stdout: boolean, stderr: boolean, env: NodeJS.ProcessEnv }): boolean {
  return !o.print && o.stdin && o.stdout && o.stderr && insideCli(o.env) === undefined;
}

/** cli/bin/roster が開いた、起こす 1 行を書く fd（cli/src/cli.ts を直に動かした時は無い）。 */
export function startFd(env: NodeJS.ProcessEnv): number | undefined {
  const fd = Number(envOf(env, 'START_FD'));
  return Number.isInteger(fd) && fd > 2 ? fd : undefined;
}

/** 起こす 1 行を fd に書く（cli/bin/roster が読み、動かす）。 */
export function handOver(fd: number, line: string): void {
  writeSync(fd, line);
}

/** 起こす前の問いの答え: 起こす・書いてから起こす（w）・やめる。 */
export type LaunchChoice = 'launch' | 'write' | 'cancel';

/**
 * 警告を出した後、起こす前に 1 度待つ（claude の画面が警告の枠を押し流して、読む前に消えないように）。
 * canWrite（足りない設定を写して書ける）が無ければ、今までどおり Enter（どの字の後でも）で launch。
 * canWrite が在れば、w と Enter で write、空の Enter で launch、ほかの字は何もせずに聞き直す（打ち違いの y で、書かずに起きない）。
 * Ctrl-C か入力の終わりで cancel。読み終えたら readline を閉じ、stdin を離す（node はこの後すぐ終わり、claude は sh が起こす）。
 * name は問いに出す、起こす役の名と「を」（command.ts の tpmSideName(role, 'を')。組織なら「Director を」）。
 */
export function askLaunch(canWrite: boolean, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stderr, name = 'TPM メンバーを'): Promise<LaunchChoice> {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    let done = false;
    const finish = (choice: LaunchChoice): void => {
      if (done) return;
      done = true;
      rl.close();
      input.pause();
      resolve(choice);
    };
    rl.on('SIGINT', () => {
      output.write('\n');
      finish('cancel');
    });
    rl.on('close', () => finish('cancel'));
    rl.on('line', (line) => {
      const answer = line.trim();
      if (!canWrite || answer === '') finish('launch');
      else if (answer === 'w') finish('write');
      else rl.prompt();
    });
    rl.setPrompt(canWrite
      ? 'roster: w と Enter: 足りない設定を書いてから起こす／Enter: 書かずに起こす／Ctrl-C: やめる '
      : `roster: 上の警告を読んだら、Enter で ${name}起こします（やめるなら Ctrl-C）`);
    rl.prompt();
  });
}
