// CPU の割り当ての記録（load-permits.md）と、流した重い命令の記録（heavy-runs.jsonl）を読み書きする 1 つの口（AI-130 の段 9a・9b）。
// 命令・守り・撮りは、記録をこの口だけで読み書きする（低い関数を直に引かない。eslint.config.mjs が止める）。
// 口の操作は、操作の名で呼ぶ非同期の物（割り当てを置く・消す、回を始める・終える、人に見せる読み）と、host の記録を同期で読み書きする物（host）の 2 つ。
// 非同期の操作の裏は 2 つで、操作のたびに道の印（heavy-path.ts）を読んで選ぶ: 印が無ければ file の裏（手の道。動きは口を通す前と同じ）、
// 在ればサービスの裏（heavy-service.ts。判じと書きは resource-scheduler が持ち、host の記録は、サービスから読めた写し（控え）になる）。
import { dropBadLine, givePermit, type Held, type Permit, type PermitResult, readPermits, type Removal, removePermit } from './heavy.ts';
import { permitsDir } from './heavy.ts';
import { readPath, refuseOnServicePath } from './heavy-path.ts';
import { appendRun, peekRuns, readRuns, type RunEnd, type Runs, type RunStart, withRuns } from './heavy-runs.ts';
import { realServiceDeps, type ServiceDeps, serviceRecords, type ServiceWay } from './heavy-service.ts';
import type { Context } from './context.ts';
import { TpmError } from './skill-sets.ts';

/** 記録の folder を先に渡した形（低い関数の、初めの引数 dir を除いた形）。 */
type OfDir<F> = F extends (dir: string, ...rest: infer R) => infer T ? (...rest: R) => T : never;

/**
 * host の記録を、同期で読み書きする口。待てない所だけが使う: push の待ちと確かめの回・流している間の見張り・守りの素で打つ印の読み・
 * 空けない時刻の読み（holdOf）・心拍と、file の裏の鍵の中の判じ。手の道では host の記録が正で、サービスの道では控え（サービスから読めた写し）。
 */
export interface HostRecords {
  /** 割り当ての記録を読む（鍵は取らない）。 */
  readPermits: OfDir<typeof readPermits>
  /** 流した回の記録を読む（鍵は取らない）。 */
  readRuns: OfDir<typeof readRuns>
  /** 流した回の記録の、鍵の外の下見（読めなければ undefined）。 */
  peekRuns: OfDir<typeof peekRuns>
  /** 鍵の中で流した回の記録を読んで decide に渡し、decide が返した行を書き足す。decide の答えを返す。 */
  withRuns<T>(now: () => Date, decide: (runs: Runs) => { rows: (RunStart | RunEnd)[], answer: T }): T
  /** 流した回の記録に 1 行を書き足す。 */
  appendRun(now: () => Date, row: RunStart | RunEnd): void
}

/** 置く割り当ての頼み（givePermit の ask）。 */
export type PlaceAsk = Parameters<typeof givePermit>[1];

/** 記録を読み書きする口。 */
export interface HeavyRecords {
  /** host の記録を同期で読み書きする口。 */
  host: HostRecords
  /** 割り当てを読む（人に見せる・判じに使う今の割り当て）。 */
  permits(): Promise<{ permits: Permit[], bad: string[] }>
  /** 流した回を読む。 */
  runs(): Promise<Runs>
  /**
   * 割り当てを置く。重なりは裏が判じる（file の裏では、鍵の中で読んで判じる。load と held は file の裏の判じに使う）。
   * askId は、サービスの頼みの列で判じを待つ頼みの id（置けたら、その頼みは「置いた」になり列から外れる。サービスの裏だけ。file の裏は断る）。
   */
  place(ask: PlaceAsk, now: () => Date, load?: () => number, held?: Held, askId?: string): Promise<PermitResult>
  /** Key と始まりの合う割り当てを消す。 */
  /** unsure は、サービスの裏で、答えの届かなかった呼びの後に聞き直して「消していない」と返った時（前の呼びが消したかは分からない）。 */
  remove(removal: Removal, slot: { key: string, from: number }, now: () => Date, held?: Held): Promise<{ removed: Permit[], bad: string[], unsure?: true }>
  /** 読めない行を 1 つ消す（file の裏だけの操作）。 */
  dropBad(line: string): Promise<{ dropped: boolean, bad: string[] }>
  /**
   * 回を始める判じをして、始めるなら始めの行を記す。呼び手が、2 つの裏の頼み方を渡す。
   * file の裏では、鍵の中で decide を呼び、decide が返した行を書き足す
   * （判じと始めの行が 1 手なので、2 人が同時に打っても、後の者は先の者の始めの行を数える）。
   * サービスの裏では、viaService を呼ぶ（呼び手が、サービスの判じる操作を呼んで、答えを自分の形に直す。判じと始まりの記しは
   * サービスが 1 つの transaction でする）。'host' を渡すと、サービスの道でも host の記録の鍵の中で decide を呼ぶ
   * （守りが素で通す回。サービスに判じさせず、書いた回を控えから後でサービスへ入れる）。何も渡さない呼び手は、サービスの道では断る。
   */
  begin<T>(now: () => Date, decide: (runs: Runs) => { rows: (RunStart | RunEnd)[], answer: T }, viaService?: ((way: ServiceWay) => Promise<T>) | 'host'): Promise<T>
  /** 回の終わりを記す（サービスの裏では、host の控えに書き、サービスへ送る物に控える）。 */
  end(now: () => Date, row: RunEnd): Promise<void>
}

/**
 * file の裏の「回を始める」。鍵の中で道の印を読み直し、鍵を待つ間にサービスの道へ替わっていれば、判じずに断る
 * （host で判じた回の写しは、サービスの道では送られないので、サービスの知らない流れている回を作らない。呼び手が打ち直せば、
 * サービスが判じる）。onHost（守りの素の回。サービスの道でも host で数える）は通す。
 */
export function beginOnFile<T>(dir: string, host: Pick<HostRecords, 'withRuns'>, now: () => Date, decide: (runs: Runs) => { rows: (RunStart | RunEnd)[], answer: T }, onHost = false): T {
  return host.withRuns(now, (runs) => {
    if (!onHost) refuseOnServicePath(dir, '回の始め');
    return decide(runs);
  });
}

/**
 * 記録の folder（permitsDir）の記録を読み書きする口を返す。非同期の操作は、呼ぶたびに道の印を読み、手の道なら file の裏、
 * サービスの道ならサービスの裏へ回す。service は、サービスの裏が使う物（無ければ本物）。
 */
export function recordsOf(dir: string, service: Partial<ServiceDeps> = {}): HeavyRecords {
  const host: HostRecords = {
    readPermits: () => readPermits(dir),
    readRuns: () => readRuns(dir),
    peekRuns: () => peekRuns(dir),
    withRuns: (now, decide) => withRuns(dir, now, decide),
    appendRun: (now, row) => appendRun(dir, now, row),
  };
  // file の裏の操作は、中で待つ物が無い。誤りは、呼び手の await に届く（async の関数なので、投げた誤りは断られた Promise になる）。
  const file: HeavyRecords = {
    host,
    permits: async () => Promise.resolve(host.readPermits()),
    runs: async () => Promise.resolve(host.readRuns()),
    place: async (ask, now, load, held, askId) => {
      if (askId !== undefined) throw new TpmError('頼みを名指して割り当てるのは、サービスの道の間だけです（手の道には、頼みの列が無い）');
      // 名指しの割り当ては、サービスの道の間だけ置く（手の道の置く判じは流れている回を見ないので、相手の軽い形の外の回の上に 2 つ目を書いてしまう。
      // 手の道の記録をサービスへ戻す時も、名指しを写す欄が無い。local-91 の review-13 の 4・6）。
      if (ask.pair === true) throw new TpmError('名指しの割り当て（--pair）は、サービスの道の間だけ置けます（手の道の間は、名指しの無い割り当てか --light で置く）');
      return Promise.resolve(givePermit(dir, ask, now, undefined, load, held));
    },
    remove: async (removal, slot, now, held) => Promise.resolve(removePermit(dir, removal, slot, now, undefined, held)),
    dropBad: async line => Promise.resolve(dropBadLine(dir, line)),
    begin: async (now, decide, via) => Promise.resolve(beginOnFile(dir, host, now, decide, via === 'host')),
    end: async (now, row) => Promise.resolve(host.appendRun(now, row)),
  };
  // 印は操作のたびに読む（命令の途中で DevOps Engineer メンバーが道を切り替えても、次の操作から新しい道になる）。
  const back = (): HeavyRecords => {
    const mark = readPath(dir);
    return mark === undefined ? file : serviceRecords(dir, mark.url, host, { ...realServiceDeps, ...service });
  };
  return {
    host,
    permits: async () => back().permits(),
    runs: async () => back().runs(),
    place: async (ask, now, load, held, askId) => back().place(ask, now, load, held, askId),
    remove: async (removal, slot, now, held) => back().remove(removal, slot, now, held),
    dropBad: async line => back().dropBad(line),
    begin: async (now, decide, viaService) => back().begin(now, decide, viaService),
    end: async (now, row) => back().end(now, row),
  };
}

/** 命令の文脈から、記録の口を返す（サービスの裏は、文脈の client を使う。試験は、偽の HTTP を持つ client を文脈に渡す）。 */
export const recordsFor = (ctx: Pick<Context, 'state' | 'clients'>): HeavyRecords => recordsOf(permitsDir(ctx), { make: url => ctx.clients.resourceScheduler(url) });
