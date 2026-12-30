// hook の標準入力を読む（local-24 の続き。台帳 #2866）。
// Codex CLI は hook に、非同期（O_NONBLOCK）の pipe を標準入力として渡すことがある。readFileSync(0) は、まだ字が届いていない間の
// read の EAGAIN をそのまま投げるので、guard が「命令を見られません: EAGAIN」で止めていた。ここでは EAGAIN の間は少し待って読み直し、
// 書き手が閉じる（read が 0 を返す）まで読む。長く届かなければ投げる（guard は読めない時に止める）。
import { readSync } from 'node:fs';

/** 読み直しを待つ長さの上限（ミリ秒）。hook の書き手は、起こしてすぐ書くので、届かないのは書き手の不具合とみなす。 */
export const STDIN_WAIT_LIMIT_MS = 10_000;

/** EAGAIN の後に、読み直す前に待つ長さ（ミリ秒）。 */
const RETRY_MS = 5;

/** 読む手と時計（試験で替える）。 */
export interface StdinDeps {
  /** fd から buffer へ読み、読んだ byte の数を返す（0 は終わり）。字が無い間の非同期の fd では EAGAIN を投げる。 */
  read: (fd: number, buffer: Buffer) => number
  /** ms ミリ秒、同期で待つ。 */
  sleep: (ms: number) => void
  /** 今の時刻（ミリ秒）。 */
  now: () => number
  /** EAGAIN が続いた時に待つ長さの上限（ミリ秒）。 */
  limitMs: number
}

/** 同期で待つ（Atomics.wait は、主の thread でも node では待てる）。 */
const sleepSync = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const realDeps: StdinDeps = { read: (fd, buffer) => readSync(fd, buffer), sleep: sleepSync, now: () => Date.now(), limitMs: STDIN_WAIT_LIMIT_MS };

/** fd を終わり（書き手が閉じる）まで読み、UTF-8 の字にする。EAGAIN の間は読み直し、上限を越えて届かなければ投げる。ほかの誤りはそのまま投げる。 */
export function readStdinSync(fd = 0, deps: Partial<StdinDeps> = {}): string {
  const { read, sleep, now, limitMs } = { ...realDeps, ...deps };
  const chunks: Buffer[] = [];
  const buffer = Buffer.alloc(64 * 1024);
  let waitedFrom: number | undefined;
  for (;;) {
    let n: number;
    try {
      n = read(fd, buffer);
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') throw e;
      waitedFrom ??= now();
      if (now() - waitedFrom > limitMs) throw new Error(`標準入力が ${limitMs / 1000} 秒の間届きません（EAGAIN が続いた）`, { cause: e });
      sleep(RETRY_MS);
      continue;
    }
    if (n === 0) break;
    chunks.push(Buffer.from(buffer.subarray(0, n)));
    // 字が届いたら、次の待ちの上限は数え直す（書き手が少しずつ書く時に、合わせた長さで切らない）。
    waitedFrom = undefined;
  }
  return Buffer.concat(chunks).toString('utf8');
}
