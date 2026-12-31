// CPU の割り当ての記録（load-permits.md）と、流した重い命令の記録（heavy-runs.jsonl）を読み書きする 1 つの口（AI-130 の段 9a）。
// 命令・守り・push の待ち・撮りは、記録をこの口だけで読み書きする（低い関数を直に引かない。eslint.config.mjs が止める）。
// 今の裏は file だけで、動きは口を通す前と同じ。後の段で、同じ口の裏に resource-scheduler（CPU の割り当てのサービス）を足す。
import { dropBadLine, givePermit, LOCK_WAIT_MS, readPermits, removePermit } from './heavy.ts';
import { appendRun, peekRuns, readRuns, type RunEnd, type Runs, type RunStart, withRuns } from './heavy-runs.ts';

/** 記録の folder を先に渡した形（低い関数の、初めの引数 dir を除いた形）。 */
type OfDir<F> = F extends (dir: string, ...rest: infer R) => infer T ? (...rest: R) => T : never;

/** 記録を読み書きする口。書く操作は、裏が鍵を取る（file の裏では、記録の隣の鍵の file）。 */
export interface HeavyRecords {
  /** 割り当ての記録を読む（鍵は取らない）。 */
  readPermits: OfDir<typeof readPermits>
  /** 鍵の中で読み、重なりを判じて、割り当てを 1 行書く。 */
  givePermit: OfDir<typeof givePermit>
  /** 鍵の中で、Key と始まりの合う割り当ての行を消す。 */
  removePermit: OfDir<typeof removePermit>
  /** 鍵の中で、読めない行を 1 つ消す。 */
  dropBadLine: OfDir<typeof dropBadLine>
  /** 流した回の記録を読む（鍵は取らない）。 */
  readRuns: OfDir<typeof readRuns>
  /** 流した回の記録の、鍵の外の下見（読めなければ undefined）。 */
  peekRuns: OfDir<typeof peekRuns>
  /** 鍵の中で流した回の記録を読んで decide に渡し、decide が返した行を書き足す。decide の答えを返す。 */
  withRuns<T>(now: () => Date, decide: (runs: Runs) => { rows: (RunStart | RunEnd)[], answer: T }, waitMs?: number): T
  /** 流した回の記録に 1 行を書き足す。 */
  appendRun: OfDir<typeof appendRun>
}

/** 記録の folder（permitsDir）の記録を読み書きする口を返す。裏は file。 */
export function recordsOf(dir: string): HeavyRecords {
  return {
    readPermits: () => readPermits(dir),
    givePermit: (...rest) => givePermit(dir, ...rest),
    removePermit: (...rest) => removePermit(dir, ...rest),
    dropBadLine: (...rest) => dropBadLine(dir, ...rest),
    readRuns: () => readRuns(dir),
    peekRuns: () => peekRuns(dir),
    withRuns: (now, decide, waitMs = LOCK_WAIT_MS) => withRuns(dir, now, decide, waitMs),
    appendRun: (...rest) => appendRun(dir, ...rest),
  };
}
