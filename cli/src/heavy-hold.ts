// 割り当ての「いつまで」の後（AI-130 の段 7）。いつまでは「新しく回を始めるのを止める時刻」で、その割り当ての内で始めた回が流れている間は、
// 種ごとの 1 回の上限まで割り当てを空けない（次の割り当てを重ねない・push を待たせる印も効いたまま）。上限を越えて流れ続ける回は、空けて、
// DevOps Engineer メンバーの命令（roster heavy permit・list）の出力に出す。値と境は resource-scheduler の芯（crates/core/src/run.rs の cap_secs・held_until・over_cap）と同じ。
// 割り当ての判じ（heavy.ts）は記録（heavy-runs.ts）を知らないので、ここで記録から「空けない時刻を答える口」（Held）を作って渡す。
import { BLENDER_RUN_SECONDS } from './heavy-blender.ts';
import { type Held, LIGHT_RUN_SECONDS, LOCK_WAIT_MS, MAX_MINUTES, nextPartner, PAIR_RUN_MINUTES, type Permit, permitOpen } from './heavy.ts';
import { running, type RunProcs, type Runs, type RunStart } from './heavy-runs.ts';
import type { ProcRow } from './mail.ts';
import { cargoRuns, compilingUnder } from './push-wait.ts';
import { recordsOf } from './heavy-records.ts';

/** 長さで止める回（軽い割り当ての内の回・Blender の回）が止まりきるまでの猶予（秒。SIGTERM の後の待ちと SIGKILL の後の待ちの和。芯の STOP_GRACE_SECS と同じ）。 */
export const STOP_GRACE_SECONDS = 15;

/**
 * 名指しの割り当て slot の内の回の長さの上限（秒。resource-scheduler の pair_cap と同じ）: 重なる間に始めた回は PAIR_RUN_MINUTES 分＋止まりきる猶予、重ならない時の
 * 軽い形の外の回は後に重なる相手の始まりまで（1 分に満たなければ soon で断る）。既定のまま（軽い割り当て・重い割り当て・軽い形の回・相手が無いか遠い）なら undefined。
 */
export function pairCap(permits: Permit[], slot: Permit, now: Date, paired: boolean, shaped: boolean): { cap?: number, soon?: Permit } {
  if (slot.pair !== true) return {};
  if (paired) return { cap: PAIR_RUN_MINUTES * 60 + STOP_GRACE_SECONDS };
  if (shaped) return {};
  const next = nextPartner(permits, slot, now);
  if (next === undefined) return {};
  // 止まりきる猶予を引いた時刻までに止める（相手の始まりには回が残らない。resource-scheduler の review-11 の 3）。
  const left = Math.floor(Date.parse(next.from) / 1000) - Math.floor(now.getTime() / 1000) - STOP_GRACE_SECONDS;
  if (left < 60) return { soon: next };
  return left < MAX_MINUTES * 60 ? { cap: left } : {};
}

/**
 * 割り当て p の内で、軽い形の外の回（軽い割り当ての回でも、形の読めた回でもない物）が流れているか（local-91 の C）。前の割り当てがいつまでを過ぎて
 * 空けていない間、重ねてよいどうしでも待たせるのに使う（resource-scheduler の held_over_before と同じ。review-11 の 1）。
 */
export const unshapedIn = (runs: Runs, p: Permit, now: Date, procs: HoldProcs): boolean => runs.starts
  .some(s => s.key === p.key && s.slot === p.from && s.light !== true && s.shaped !== true && running(s, runs, now, procs));

/** 記録の cargo run を、始まりからこの長さの内は組んでいると読む（ms。組み始める前の、依存の読み・build の folder の鍵の待ち）。 */
export const IDLE_GRACE_MS = 30_000;

/** 種ごとの 1 回の上限（秒）: 始める時に決めた上限（名指しの割り当ての内の回。local-91 の C）が在ればそれ、軽い割り当ての内の回は 5 分、Blender の回は 10 分（どちらも止まりきる猶予を足す）、ほかは 60 分。 */
export const capSeconds = (s: Pick<RunStart, 'kind' | 'light' | 'cap'>): number => s.cap !== undefined
  ? s.cap
  : s.light === true
    ? LIGHT_RUN_SECONDS + STOP_GRACE_SECONDS
    : s.kind === 'blender' ? BLENDER_RUN_SECONDS + STOP_GRACE_SECONDS : MAX_MINUTES * 60;

/** 回が上限に届く時刻（ms）。 */
export const capAt = (s: Pick<RunStart, 'at' | 'kind' | 'light' | 'cap'>): number => Date.parse(s.at) + capSeconds(s) * 1000;

/**
 * 記録の cargo run が、組み終えて自分の binary を流しているだけか（heavy run で起こしたままの server）。組んでいる間（heavy run の子孫に rustc・build script が居る間）と、
 * 始まりから IDLE_GRACE_MS の内だけ、流れている cargo に数える。ps が読めない時（rows が undefined）は、組んでいると読む（締まる側）。
 */
export const idleServer = (s: RunStart, rows: ProcRow[] | undefined, now: Date): boolean => s.kind === 'cargo' && cargoRuns(s.shape) && s.pid !== undefined && rows !== undefined
  && now.getTime() - Date.parse(s.at) >= IDLE_GRACE_MS && !compilingUnder(rows, s.pid);

/** 流れている回を見る口（heavy-runs.ts の RunProcs。ps の写し（list）を読むのは、内の回に cargo run が在る時だけ。list が無ければ、組んでいると読む）。 */
export type HoldProcs = RunProcs;

/**
 * 割り当ての内で始めて、今も流れている回（組み終えた server は数えない。割り当ての外の短い物・素で打った回・push の確かめは、割り当ての内の回でない）。
 * which で先に絞る（process の照会は、絞った回だけ）。
 */
function inSlot(runs: Runs, now: Date, procs: HoldProcs, which: (s: RunStart) => boolean = () => true): RunStart[] {
  const live = runs.starts.filter(s => s.mode === 'permit' && s.slot !== undefined && which(s) && running(s, runs, now, procs));
  if (!live.some(s => s.kind === 'cargo' && cargoRuns(s.shape))) return live;
  const rows = procs.list?.();
  return live.filter(s => !idleServer(s, rows, now));
}

/** 回が、その割り当ての内の回か（Key と始まりの両方が合う）。 */
const of = (p: Pick<Permit, 'key' | 'from'>) => (s: RunStart): boolean => s.key === p.key && s.slot === p.from;

/** その割り当ての内で始めて、今も流れている回（流す側が割り当てを返す前に見る。組み終えた server は数えない）。 */
export const runningIn = (p: Pick<Permit, 'key' | 'from'>, runs: Runs, now: Date, procs: HoldProcs): RunStart[] => inSlot(runs, now, procs, of(p));

/**
 * 割り当てを空けない時刻（ms）: 内で流れている回の、上限に届く時刻のうち、いちばん遅い物。今より後の物だけ（上限を越えた回は空ける）。無ければ undefined。
 * いつまでが過ぎるまでは答えない（undefined）: 回がいつまでを越えるかは、過ぎるまで分からないので、先の割り当ては今までどおり、いつまでの直後から置ける
 * （DevOps Engineer メンバーは割り当てを続けて置く）。過ぎた時にまだ流れていれば、そこから空けない（次の割り当ての回は始めずに待つ）。
 * resource-scheduler の芯も同じ読み（0.3.1 から。その前のバージョンは、いつまでの前から「始まり＋上限」まで空けないと読んだ）。組み終えた cargo run を数えない所も同じ。
 */
export function heldUntil(p: Pick<Permit, 'key' | 'from' | 'until'>, runs: Runs, now: Date, procs: HoldProcs): number | undefined {
  if (permitOpen(p, now)) return undefined;
  const caps = inSlot(runs, now, procs, of(p)).map(capAt).filter(t => t > now.getTime());
  return caps.length === 0 ? undefined : Math.max(...caps);
}

/**
 * 上限を越えて流れ続けている回: 割り当ての内で始め、上限に届いた後も流れていて、その割り当てのいつまでが過ぎている（か、行がもう無い）回。
 * この回は割り当てを空けないのをやめる（固まった回で、次の割り当てが止まり続けないため）。止まっていないかは DevOps Engineer メンバーが確かめる。
 */
export function overCap(permits: Permit[], runs: Runs, now: Date, procs: HoldProcs): RunStart[] {
  return inSlot(runs, now, procs, s => capAt(s) <= now.getTime()).filter((s) => {
    const slot = permits.find(p => of(p)(s));
    return slot === undefined || !permitOpen(slot, now);
  });
}

/** 上限を越えて流れ続けている回の 1 行（roster heavy permit・list の出力に出す）。 */
export const overCapRow = (s: RunStart): string => `- ${s.key} | ${s.command}（${s.at.slice(0, 19)}Z から・1 回の上限 ${capSeconds(s) >= 3600 ? `${capSeconds(s) / 60} 分` : `${capSeconds(s)} 秒`}${s.pid === undefined ? '' : `・heavy run の pid ${s.pid}`}・割り当ての始まり ${s.slot ?? '?'}）`;

/** 作る時に、いつまでがこの長さの内に来る割り当ても照らす（ms。割り当ての鍵の待ちの上限と、process の照会の長さの分）。 */
export const HOLD_AHEAD_MS = LOCK_WAIT_MS + 5000;

/**
 * 空けない時刻を答える口を、記録から作る。作る時に、いつまでが過ぎた（か、HOLD_AHEAD_MS の内に過ぎる）割り当ての内の流れている回を照らして、
 * 上限に届く時刻を控える: process の照会（ps）は、割り当ての鍵を取る前に済ませる（鍵の中は file の読み書きだけにする）。
 * 答える時に、その時の時刻（now。鍵の中で呼ばれれば、鍵を待った後の今）で、いつまでが過ぎたか・上限に届いていないかを見る
 * （鍵を待つ間にいつまでが過ぎた割り当ても、空いていないと答える）。待つ輪では、見るたびに作り直す（流れている回は待つ間に変わる）。
 * 記録が読めない時は、空けない時刻は無いと答える（割り当ての判じを、回の記録の傷みで止めない）。
 */
export function holdOf(dir: string, now: () => Date, procs: HoldProcs): Held {
  const caps = new Map<string, number>();
  const name = (p: Pick<Permit, 'key' | 'from'>): string => `${p.key}|${p.from}`;
  try {
    const at = now();
    const near = recordsOf(dir).host.readPermits().permits.filter(p => Date.parse(p.until) <= at.getTime() + HOLD_AHEAD_MS);
    if (near.length > 0) {
      const runs = recordsOf(dir).host.readRuns();
      for (const p of near) {
        const live = inSlot(runs, at, procs, of(p)).map(capAt);
        if (live.length > 0) caps.set(name(p), Math.max(...live));
      }
    }
  }
  catch {
    // 読めない時は、空けない時刻は無い。
  }
  return (p) => {
    const cap = caps.get(name(p));
    const at = now();
    return cap !== undefined && !permitOpen(p, at) && cap > at.getTime() ? cap : undefined;
  };
}
