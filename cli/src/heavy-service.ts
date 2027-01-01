// 記録の口（heavy-records.ts）の、サービスの裏（AI-130 の段 9b）。道の印がサービスの道の時に、割り当てを読む・置く・消すを
// resource-scheduler（CPU の割り当てのサービス）に頼む。重なりの判じと書きは、サービスが 1 つの transaction でする。
// 決まり:
//   - 1 度の呼びは 3 秒で切る。応えない・混んでいる（503）時は、3 秒おきに聞き直し、初めの呼びから 30 秒を過ぎたら、何もせずに断る
//     （DevOps Engineer メンバーが手の道へ切り替えるのを待つ）。
//   - 置く呼びは、答えが届かなかった後の聞き直しで「重なる」と返ることがある（前の呼びが、実は置いていた時）。
//     重なる割り当てが、頼んだ物そのもの（Key・何を・長さが合い、始まりが頼んだ始まりと同じ。始まりの無い頼みなら、
//     初めの呼びから終わりの呼びまでの間）なら、置けたと読む。
//   - 呼びが通るたびに、host の控え（load-permits.md。待てない所が同期で読む写し）を書き直す:
//     読むは全部を置き換え、置く・消すは 1 行を足す・消す（heavy.ts の copyPermits）。
//   - 回を始める判じは、呼び手が渡した頼み方（viaService）でサービスに頼む。サービスが始めてよいと答えた回の始めの行と、
//     終わりの行は、host の控え（heavy-runs.jsonl）にも書く（待てない所と、人に見せる読みが、今までどおり host から読む）。
//   - 回の終わりは、サービスへ送る物に控えて、命令の終わりに送る（EndRun。送れなければ控えに残り、次に送る時に先に送る。
//     host の終わった時刻を添える）。手の道で始めた回の終わりも同じに控える（サービスは、知らない回の終わりを受け流す）。
//   - 判じる呼び（割り当てを置く・消す、回を始める）の前に、控えを先に送る（3 秒で切り、送れなくても呼びは続ける。
//     届いていない「回の終わり」と素の回を、判じの前にサービスへ届けるため）。
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce, type Sent } from './clients.ts';
import { copyPermits, type Permit, type PermitResult, permitsCopiedAt, permitsText, type Removal } from './heavy.ts';
import { schedulerLines } from './heavy-lines.ts';
import { readPath } from './heavy-path.ts';
import { flushMirror, mirrorSend } from './heavy-mirror.ts';
import { endCopy, queueMirror } from './heavy-outbox.ts';
import type { HeavyRecords, HostRecords, PlaceAsk } from './heavy-records.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS, resourceSchedulerClient } from './resource-scheduler.ts';
import { TpmError } from './skill-sets.ts';

/** 応えない時に、聞き直すまでの間（ms）。 */
export const SERVICE_RETRY_MS = 3000;
/** 初めの呼びから、聞き直しをやめるまでの長さ（ms）。 */
export const SERVICE_WAIT_MS = 30_000;
/** 判じる呼びの前に、控えを送るのに使う長さの上限（ms）。 */
export const SERVICE_FLUSH_MS = 3000;
/** 判じる呼びに添える一覧（居なくなった回・ps に見えた process）の上限（サービスの定義の上限）。 */
export const SERVICE_LIST = 200;
/** サービスへの呼びに書く、呼び手の名。 */
export const SERVICE_NAME = 'roster';
/** 置く者・消す者の名（サービスの記録に残る）。 */
const BY = 'roster';

/** サービスが長さ（SERVICE_WAIT_MS）の内に応えなかった（答えの届かなかった呼びが、サービスの側で通ったかは分からない）。 */
export class ServiceSilent extends TpmError {}

/** サービスが呼びを断った（ManualMode・LinesMismatch のほかの 4xx・5xx）。code は HTTP の status。 */
export class ServiceRefused extends TpmError {
  readonly code: number;
  constructor(message: string, code: number) {
    super(message);
    this.code = code;
  }
}

/** サービスの裏で回を始める時に、呼び手へ渡す口。 */
export interface ServiceWay {
  /** サービスの URL。 */
  url: string
  /**
   * 判じる操作を 1 つ呼ぶ。応えなければ聞き直し、長さの内に答えが届かなければ undefined を返す
   * （呼びが通ったかは分からない。呼び手は始めずに断り、giveUp で「始めなかった」を控える）。ほかの断りは投げる。
   */
  ask<O>(what: string, send: (client: ResourceScheduler.ResourceSchedulerClient, options: { abortSignal: AbortSignal }) => Promise<O>): Promise<O | undefined>
  /** 答えの届かなかった始めの id の「回の終わり（始めなかった）」を、サービスへ送る物に控える（届いていた時に、流れている回として残さない）。 */
  giveUp(id: string, now: Date): void
}

/** サービスの裏が使う物（試験で替える）。 */
export interface ServiceDeps {
  /** URL から、生成した client を作る。 */
  make: (url: string) => ResourceScheduler.ResourceSchedulerClient
  /** 聞き直す前に待つ。 */
  sleep: (ms: number) => Promise<void>
  /** 待った長さを測る時計（ms）。 */
  clock: () => number
}

/** 本物の物。 */
export const realServiceDeps: ServiceDeps = {
  make: url => resourceSchedulerClient(url),
  sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
  clock: () => Date.now(),
};

const stamp = (date: Date): string => `${date.toISOString().slice(0, 19)}Z`;

/** サービスの割り当てを、host の記録の 1 行の形にする（番号と、空けない時刻は host の形に無い）。 */
export function permitOf(p: ResourceScheduler.Permit): Permit {
  if (p.key === undefined || p.project === undefined || p.what === undefined || p.from === undefined || p.until === undefined) throw new TpmError('resource-scheduler の答えの割り当てに、要る欄（key・project・what・from・until）がありません');
  return {
    from: stamp(p.from),
    until: stamp(p.until),
    project: p.project,
    key: p.key,
    what: p.what,
    ...(p.light === true ? { light: true as const } : {}),
    ...(p.pair === true ? { pair: true as const } : {}),
    ...(p.kinds === undefined || p.kinds.length === 0 ? {} : { kinds: [...p.kinds] as NonNullable<Permit['kinds']> }),
    ...(p.runs === undefined ? {} : { runs: p.runs }),
    ...(p.per30 === undefined ? {} : { per30: p.per30 }),
    ...(p.raw === true ? { raw: true as const } : {}),
    ...(p.holdsPushes === true ? { holdsPushes: true as const } : {}),
  };
}

/** 1 つの操作を呼ぶ。応えなければ聞き直し、長さを過ぎたら断る。retried は、答えの届かなかった呼びが前に在ったか。 */
export async function call<O>(url: string, deps: ServiceDeps, what: string, send: (client: ResourceScheduler.ResourceSchedulerClient, options: { abortSignal: AbortSignal }) => Promise<O>): Promise<{ out: O, retried: boolean }> {
  const began = deps.clock();
  let retried = false;
  for (;;) {
    const sent: Sent<O> = await sendOnce(() => deps.make(url), send, { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: `resource-scheduler がこの操作（${what}）を持たない（resource-scheduler のバージョンが古い）` });
    if (sent.kind === 'ok') return { out: sent.out, retried };
    const down = sent.kind === 'down' || sent.code === 503;
    if (!down) {
      if (sent.type === 'ManualMode') throw new TpmError(`${what}をしていません: resource-scheduler が「手の道の間」と答えましたが、host の道の印はサービスの道のままです（切り替えの途中か、印とサービスが食い違っている）。DevOps Engineer メンバーに知らせてください（roster ask devops）`);
      if (sent.type === 'LinesMismatch') throw new TpmError(`${what}をしていません: この roster の線の値の組が、resource-scheduler の覚えた組と違います（roster のバージョンが替わった）。DevOps Engineer メンバーに知らせてください（roster ask devops。覚えた組を替えるのは DevOps）`);
      throw new ServiceRefused(`${what}をしていません: resource-scheduler が断りました（${sent.code} ${sent.message}）`, sent.code);
    }
    if (deps.clock() - began + SERVICE_RETRY_MS > SERVICE_WAIT_MS) {
      throw new ServiceSilent(`${what}をしていません: resource-scheduler（${url}）が ${SERVICE_WAIT_MS / 1000} 秒応えません。DevOps Engineer メンバーが手の道へ切り替えるのを待ってください（まだ知らせていなければ roster ask devops --urgent で知らせる）。答えの届かなかった呼びが、サービスの側で通ったかは分かりません（応えるようになったら roster heavy list で確かめる）`);
    }
    retried = true;
    await deps.sleep(SERVICE_RETRY_MS);
  }
}

/**
 * 重なると返った割り当てが、頼んだ物そのものか（答えの届かなかった前の呼びが置いていた）。
 * 始まりの無い頼みは、サービスが呼びを受けた時の今から置くので、始まりが初めの呼び（firstAsked）から終わりの呼び（lastAsked）までの間の物だけ
 * （同じ Key・何を・長さの、前から在る先の割り当てを、今の割り当てと読まない）。
 */
function mine(p: Permit, ask: PlaceAsk, firstAsked: number, lastAsked: number): boolean {
  const from = Date.parse(p.from);
  const sameStart = ask.start === undefined ? from >= Math.floor(firstAsked / 1000) * 1000 && from <= lastAsked : from === Math.floor(ask.start / 1000) * 1000;
  return p.key === ask.key && p.what === ask.what && Date.parse(p.until) - from === ask.minutes * 60_000 && sameStart;
}

/** 控えの割り当ての読み直しを切る長さ（ms）。 */
export const REREAD_MS = 3000;
/** 読み直せなかった時に、控えが古いと知らせる長さ（ms）。 */
export const COPY_STALE_MS = 10 * 60_000;

/**
 * サービスの道の間、host の控えの割り当てを同期で読んで判じる所（roster push の待ち・軽い割り当ての回の見張り）が、始める前に 1 度だけ呼ぶ:
 * サービスから割り当てを読み直して、控えを置き換える。REREAD_MS で切り、聞き直さない（呼び手を止めない）。手の道では何もしない。
 * 読み直せず、控えが COPY_STALE_MS より古い（か、読んだ時刻が無い）時は、知らせる 1 行を返す（呼び手は、控えのまま判じる）。
 */
export async function rereadPermits(dir: string, make: ServiceDeps['make'], now: () => Date, limitMs: number = REREAD_MS): Promise<string | undefined> {
  let mark: ReturnType<typeof readPath>;
  try {
    mark = readPath(dir);
  }
  catch {
    return undefined;
  }
  if (mark === undefined) return undefined;
  const { url } = mark;
  let why: string;
  const seen = permitsText(dir);
  try {
    const sent = await sendOnce(() => make(url), (client, options) => client.send(new (resourceSchedulerApi().ListPermitsCommand)({}), options), { server: 'resource-scheduler', wait: limitMs, outdated: 'resource-scheduler が割り当ての読みを持たない' });
    if (sent.kind === 'ok') {
      copyPermits(dir, { all: (sent.out.permits ?? []).map(permitOf), seen }, now);
      return undefined;
    }
    why = sent.kind === 'down' ? '応えない' : `${String(sent.code)} ${sent.message}`;
  }
  catch (e) {
    why = e instanceof Error ? e.message : String(e);
  }
  const copied = permitsCopiedAt(dir);
  const age = copied === undefined ? undefined : now().getTime() - copied;
  if (age !== undefined && age <= COPY_STALE_MS) return undefined;
  return `注意: 割り当ての控えが古い（${age === undefined ? 'サービスから読んだ時刻が無い' : `${Math.floor(age / 60_000)} 分前にサービスから読んだ物`}。resource-scheduler（${url}）から読み直せなかった: ${why}）。控えのまま判じる`;
}

/** サービスの裏。host は、host の記録を同期で読み書きする口（控えを読む・流した回を読む）。 */
export function serviceRecords(dir: string, url: string, host: HostRecords, deps: ServiceDeps): HeavyRecords {
  const api = resourceSchedulerApi();
  const notYet = (what: string): never => {
    throw new TpmError(`このバージョンの roster は、サービスの道で${what}操作をまだ持ちません（AI-130 の段 9b の続きで足す）。サービスの道の印（DevOps Engineer メンバーが置く）が、このバージョンより先に置かれています。DevOps Engineer メンバーに知らせてください（roster ask devops）`);
  };
  // 判じる呼びの前に、控え（届いていない回の終わり・素の回）を先に送る。送れなくても、呼びは続ける。
  const flush = async (): Promise<void> => {
    await flushMirror(dir, mirrorSend(deps.make), SERVICE_FLUSH_MS);
  };
  const permits = async (now: () => Date): Promise<{ permits: Permit[], bad: string[] }> => {
    const seen = permitsText(dir);
    const { out } = await call(url, deps, '割り当ての読み', (client, options) => client.send(new api.ListPermitsCommand({}), options));
    const all = (out.permits ?? []).map(permitOf);
    copyPermits(dir, { all, seen }, now);
    return { permits: all, bad: [] };
  };
  return {
    host,
    permits: () => permits(() => new Date(deps.clock())),
    // 流した回は、host の控えから読む（サービスが始めてよいと答えた回の行も、host に書いてある）。
    runs: () => Promise.resolve(host.readRuns()),
    place: async (ask, now, load, _held, askId) => {
      await flush();
      const firstAsked = now().getTime();
      const load1 = load?.();
      const { out, retried } = await call(url, deps, '割り当て', (client, options) => client.send(new api.PlacePermitCommand({
        key: ask.key,
        project: ask.project,
        what: ask.what,
        minutes: ask.minutes,
        ...(ask.start === undefined ? {} : { start: new Date(ask.start) }),
        ...(ask.light === true ? { light: true } : {}),
        ...(ask.pair === true ? { pair: true } : {}),
        ...(ask.raw === true ? { raw: true } : {}),
        ...(ask.holdsPushes === true ? { holdsPushes: true } : {}),
        ...(ask.kinds === undefined ? {} : { kinds: ask.kinds }),
        ...(ask.runs === undefined ? {} : { runs: ask.runs }),
        ...(ask.per30 === undefined ? {} : { per30: ask.per30 }),
        ...(load1 === undefined ? {} : { load1 }),
        ...(askId === undefined ? {} : { askId }),
        lines: schedulerLines(),
        by: BY,
      }), options));
      const holding = (out.holding ?? []).map(permitOf);
      const placed = out.outcome === 'placed' && out.permit !== undefined ? permitOf(out.permit) : retried ? holding.find(p => mine(p, ask, firstAsked, now().getTime())) : undefined;
      let result: PermitResult;
      if (placed !== undefined) {
        copyPermits(dir, { placed }, now);
        result = { kind: 'given', permit: placed, bad: [] };
      }
      else if (out.outcome === 'busy' && out.free !== undefined) result = { kind: 'busy', holding, free: stamp(out.free), bad: [] };
      // 重なる名指しの割り当てで軽い形の外の回が流れている（local-91 の C）: 待たせる形は順番待ちと同じで、free はその回の上限の終わり。
      else if (out.outcome === 'running' && out.free !== undefined) result = { kind: 'busy', holding, free: stamp(out.free), running: true, bad: [] };
      else if (out.outcome === 'load' && load1 !== undefined) result = { kind: 'load', holding, load: load1, bad: [] };
      else throw new TpmError(`resource-scheduler の答え（outcome ${String(out.outcome)}）を読めません。割り当てが置かれたかは roster heavy list で確かめてください`);
      return result;
    },
    remove: async (removal: Removal, slot, now) => {
      await flush();
      const { out, retried } = await call(url, deps, '割り当ての消し', (client, options) => client.send(new api.RemovePermitCommand({ key: slot.key, from: new Date(slot.from), how: removal, by: BY }), options));
      if (out.removed === true && out.permit !== undefined) {
        copyPermits(dir, { removed: slot }, now);
        return { removed: [permitOf(out.permit)], bad: [] };
      }
      // 消さなかった: 控えを、サービスの今の割り当てで置き換える（答えの届かなかった前の呼びが消していた時も、控えが合う）。
      await permits(now);
      return { removed: [], bad: [], ...(retried ? { unsure: true as const } : {}) };
    },
    dropBad: () => Promise.reject(new TpmError('サービスの道では、割り当ての記録に読めない行はありません（記録はサービスの DB）。host の控えの読めない行は、roster heavy list を打つと、サービスの今の割り当てで置き換わって消えます')),
    begin: async (now, decide, viaService) => {
      if (viaService === 'host') return host.withRuns(now, decide);
      if (viaService === undefined) return notYet('この回を始める');
      await flush();
      return viaService({
        url,
        ask: async (what, send) => {
          try {
            return (await call(url, deps, what, send)).out;
          }
          catch (e) {
            if (e instanceof ServiceSilent) return undefined;
            throw e;
          }
        },
        giveUp: (id, now) => queueMirror(dir, { end: { id, ended: now.toISOString(), seconds: 0, stopped: '始めなかった（始める呼びの答えが届かなかった）' } }),
      });
    },
    // 終わりの行は host の控えに書き（手の道で始めた回の終わりも失わない）、サービスへ送る物に控える。
    end: (now, row) => {
      host.appendRun(now, row);
      queueMirror(dir, { end: endCopy(row) });
      return Promise.resolve();
    },
  };
}
