// roster start が、その端末で TPM 担当の claude を起こす（t-59ea）。起こす形は command.ts の tpmLaunch で組み、1 行に書く道（formatLaunch）と同じ物を使う。
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import { NEW_LAUNCH_ID, type TpmLaunch } from './command.ts';

/**
 * 起こすか（そうでなければ、今までどおり 1 行を stdout に出す）。--print が無く、stdin と stdout がともに端末の時だけ起こす。
 * 端末でない時（$(roster start)・試験・担当の Bash の中）は起こさない: 担当の席の中で claude が入れ子に起きないように。
 */
export function shouldRun(o: { print: boolean, stdin: boolean, stdout: boolean }): boolean {
  return !o.print && o.stdin && o.stdout;
}

/**
 * 起こす claude の環境変数。1 行を打った shell と同じにする: PATH の頭に roster の folder を足し、assigns を書く順に足す。
 * 起こしの id（NEW_LAUNCH_ID）は newId で作る（1 行では uuidgen）。
 */
export function launchEnv(l: TpmLaunch, env: NodeJS.ProcessEnv, newId: () => string = randomUUID): NodeJS.ProcessEnv {
  const assigns = Object.fromEntries(l.assigns.map(([name, value]) => [name, value === NEW_LAUNCH_ID ? newId() : value]));
  return { ...env, PATH: `${l.bin}:${env.PATH ?? ''}`, ...assigns };
}

/** spawnSync の形（試験で替える）。 */
export type Spawn = (command: string, args: string[], options: SpawnSyncOptions) => Pick<SpawnSyncReturns<Buffer>, 'status' | 'signal' | 'error'>;

/**
 * l の folder で claude を起こし、終わるまで待って終了コードを返す（担当の席の runRole と同じ形）。
 * claude が見つからない時は、訳を stderr に書いて 1。signal で終わった時は 128 + その番号（shell の慣わし）。
 */
export function runTpm(l: TpmLaunch, env: NodeJS.ProcessEnv, spawn: Spawn = spawnSync, err: (text: string) => void = t => process.stderr.write(t)): number {
  const r = spawn('claude', l.args, { cwd: l.cwd, env: launchEnv(l, env), stdio: 'inherit' });
  if (r.error) {
    const code = (r.error as NodeJS.ErrnoException).code;
    err(`roster: claude を起こせませんでした（${code === 'ENOENT' ? 'PATH に claude がありません' : r.error.message}）。1 行だけを出すなら roster start --print\n`);
    return 1;
  }
  if (r.status !== null) return r.status;
  return r.signal === null ? 1 : 128 + signalNumber(r.signal);
}

const signalNumber = (signal: NodeJS.Signals): number => ({ SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 } as Partial<Record<NodeJS.Signals, number>>)[signal] ?? 0;

/**
 * 警告を出した後、起こす前に 1 度待つ（claude の画面が警告の枠を押し流して、読む前に消えないように）。
 * Enter で true、Ctrl-C か入力の終わりで false。
 */
export function confirmLaunch(input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stderr): Promise<boolean> {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output });
    let done = false;
    const finish = (ok: boolean): void => {
      if (done) return;
      done = true;
      rl.close();
      resolve(ok);
    };
    rl.on('SIGINT', () => {
      output.write('\n');
      finish(false);
    });
    rl.on('close', () => finish(false));
    rl.question('roster: 上の警告を読んだら、Enter で TPM 担当を起こします（やめるなら Ctrl-C）', () => finish(true));
  });
}
