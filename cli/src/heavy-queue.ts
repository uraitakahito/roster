// resource-scheduler（CPU の割り当てのサービス）の頼みの列・自動の範囲を呼ぶ口（AI-130 の段 11）。
// 頼みの列は、サービスだけが持つ（host の file の仕組みには無い）。だから、この口はサービスの道（道の印が在る）の間だけ使える。
// 呼び方は、記録の口のサービスの裏（heavy-service.ts の call）と同じ: 応えなければ聞き直し、30 秒を過ぎたら断る。
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi } from './clients.ts';
import type { Context } from './context.ts';
import { permitsDir } from './heavy.ts';
import { schedulerLines } from './heavy-lines.ts';
import { readPath } from './heavy-path.ts';
import { call, realServiceDeps, type ServiceDeps, SERVICE_NAME } from './heavy-service.ts';
import { TpmError } from './skill-sets.ts';

/** 頼み（AskPermit の入力のうち、頼む側が決める欄）。 */
export interface QueueAsk {
  /** 頼みの id（聞き直しも同じ id で呼ぶ）。 */
  id: string
  key: string
  project: string
  what: string
  minutes: number
  /** 軽い割り当てで流せる形か（頼む側が、命令の字から確かめて渡す）。 */
  light?: boolean
  kinds?: string[]
  runs?: number
  per30?: number
}

/** 頼みの列・範囲を呼ぶ口。 */
export interface HeavyQueue {
  /** サービスの URL（出す字に使う）。 */
  url: string
  /** 割り当てを頼む・同じ id で聞き直す。 */
  ask(ask: QueueAsk): Promise<ResourceScheduler.AskPermitCommandOutput>
  /** 待っている頼みを取り下げる（取り下げたか）。 */
  withdraw(id: string): Promise<boolean>
  /** 列で待つ頼み（頼んだ順。判じを待つ頼みも入る）。 */
  asks(): Promise<ResourceScheduler.Ask[]>
  /** 範囲と、自動を効かせているか。 */
  scope(): Promise<{ scope: ResourceScheduler.Scope, auto: boolean }>
  /** 範囲を置く。 */
  putScope(scope: ResourceScheduler.Scope, by: string): Promise<ResourceScheduler.Scope>
  /** 自動を止める（false）・戻す（true）。 */
  setAuto(on: boolean, by: string): Promise<boolean>
}

/** 頼みの列の口を返す。手の道（道の印が無い）なら undefined。 */
export function queueOf(dir: string, service: Partial<ServiceDeps> = {}): HeavyQueue | undefined {
  const mark = readPath(dir);
  if (mark === undefined) return undefined;
  const { url } = mark;
  const deps = { ...realServiceDeps, ...service };
  const api = resourceSchedulerApi();
  const missing = (what: string): never => {
    throw new TpmError(`resource-scheduler の答え（${what}）に、要る欄がありません`);
  };
  return {
    url,
    ask: async ask => (await call(url, deps, '割り当ての頼み', (client, options) => client.send(new api.AskPermitCommand({
      id: ask.id,
      key: ask.key,
      project: ask.project,
      what: ask.what,
      minutes: ask.minutes,
      ...(ask.light === true ? { light: true } : {}),
      ...(ask.kinds === undefined ? {} : { kinds: ask.kinds as ResourceScheduler.Kind[] }),
      ...(ask.runs === undefined ? {} : { runs: ask.runs }),
      ...(ask.per30 === undefined ? {} : { per30: ask.per30 }),
      lines: schedulerLines(),
      by: SERVICE_NAME,
    }), options))).out,
    withdraw: async id => (await call(url, deps, '頼みの取り下げ', (client, options) => client.send(new api.WithdrawAskCommand({ id, by: SERVICE_NAME }), options))).out.withdrawn === true,
    asks: async () => (await call(url, deps, '頼みの列の読み', (client, options) => client.send(new api.ListAsksCommand({}), options))).out.asks ?? [],
    scope: async () => {
      const { out } = await call(url, deps, '範囲の読み', (client, options) => client.send(new api.GetScopeCommand({}), options));
      return { scope: out.scope ?? missing('範囲の読み'), auto: out.auto === true };
    },
    putScope: async (scope, by) => (await call(url, deps, '範囲の置き', (client, options) => client.send(new api.PutScopeCommand({ scope, by }), options))).out.scope ?? missing('範囲の置き'),
    setAuto: async (on, by) => (await call(url, deps, on ? '自動の戻し' : '自動の止め', (client, options) => client.send(new api.SetAutoCommand({ on, by }), options))).out.auto === true,
  };
}

/** 命令の文脈から、頼みの列の口を返す（手の道なら undefined）。 */
export const queueFor = (ctx: Pick<Context, 'state' | 'clients'>): HeavyQueue | undefined => queueOf(permitsDir(ctx), { make: url => ctx.clients.resourceScheduler(url) });

/** 頼みの列の口を返す。手の道なら、命令の名を添えて断る。 */
export function requireQueue(ctx: Pick<Context, 'state' | 'clients'>, command: string): HeavyQueue {
  const queue = queueFor(ctx);
  if (queue === undefined) throw new TpmError(`${command} は、サービスの道の間だけ使えます（今は手の道で、頼みの列と自動の範囲は resource-scheduler が持つ。今の道は roster heavy path で見られます）`);
  return queue;
}
