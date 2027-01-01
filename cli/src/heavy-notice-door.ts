// resource-scheduler（CPU の割り当てのサービス）の知らせの口（AI-130 の段 12）: 知らせを読む・受け取る・居ない回を片付ける・動いているかを聞く。
// 見回り（commands/heavy-notices.ts）だけが使う。見回りは TPM の側の命令の中で動くので、ほかの口（heavy-service.ts の call）と違い、
// 1 度の呼びを RESOURCE_SCHEDULER_TIMEOUT_MS で切り、聞き直さない（応えない間、TPM の命令を待たせない）。
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi, sendOnce, type Sent } from './clients.ts';
import type { Context } from './context.ts';
import { permitsDir } from './heavy.ts';
import { readPath } from './heavy-path.ts';
import { RESOURCE_SCHEDULER_TIMEOUT_MS } from './resource-scheduler.ts';

/** 居ない回を片付けた答え（この呼びで終えた回・止めきれなかった印を外した回の id）。 */
export interface GoneCleared { ended: string[], cleared: string[] }

/** 知らせの口。どの呼びも 1 度だけ送り、応えなければ down を返す（投げない）。 */
export interface NoticeDoor {
  /** サービスの URL（出す字に使う）。 */
  url: string
  /** 動いているか。patrolStale は、サービスの見回りが固まっている。 */
  health(): Promise<'ok' | 'patrolStale' | 'down'>
  /** まだ受け取っていない知らせ（古い順）。 */
  list(): Promise<ResourceScheduler.Notice[] | 'down'>
  /** 知らせを受け取った事にする（サービスが受けたか。もう受け取ってあった物も真）。 */
  take(id: number, by: string): Promise<boolean>
  /** host が「居ない」と確かめた回を片付ける。old は、この操作を持たない古いバージョンのサービス。 */
  gone(runs: ResourceScheduler.GoneRun[], by: string): Promise<GoneCleared | 'down' | 'old'>
}

/** 知らせの口を返す。手の道（道の印が無い）なら undefined。 */
export function noticesOf(dir: string, make: (url: string) => ResourceScheduler.ResourceSchedulerClient): NoticeDoor | undefined {
  const mark = readPath(dir);
  if (mark === undefined) return undefined;
  const { url } = mark;
  const api = resourceSchedulerApi();
  const send = <O>(what: string, run: (client: ResourceScheduler.ResourceSchedulerClient, options: { abortSignal: AbortSignal }) => Promise<O>): Promise<Sent<O>> =>
    sendOnce(() => make(url), run, { server: 'resource-scheduler', wait: RESOURCE_SCHEDULER_TIMEOUT_MS, outdated: `resource-scheduler がこの操作（${what}）を持たない（resource-scheduler のバージョンが古い）` });
  return {
    url,
    health: async () => {
      const sent = await send('動いているかの読み', (client, options) => client.send(new api.GetHealthCommand({}), options));
      return sent.kind !== 'ok' ? 'down' : sent.out.status === 'patrolStale' ? 'patrolStale' : 'ok';
    },
    list: async () => {
      const sent = await send('知らせの読み', (client, options) => client.send(new api.ListNoticesCommand({}), options));
      return sent.kind === 'ok' ? sent.out.notices ?? [] : 'down';
    },
    take: async (id, by) => (await send('知らせの受け取り', (client, options) => client.send(new api.TakeNoticeCommand({ id, by }), options))).kind === 'ok',
    gone: async (runs, by) => {
      const sent = await send('居ない回の片付け', (client, options) => client.send(new api.ReportGoneCommand({ gone: runs, by }), options));
      if (sent.kind === 'ok') return { ended: sent.out.ended ?? [], cleared: sent.out.cleared ?? [] };
      return sent.kind === 'failed' && sent.code === 404 && sent.type !== 'NotFound' ? 'old' : 'down';
    },
  };
}

/** 命令の文脈から、知らせの口を返す（手の道なら undefined）。 */
export const noticesFor = (ctx: Pick<Context, 'state' | 'clients'>): NoticeDoor | undefined => noticesOf(permitsDir(ctx), url => ctx.clients.resourceScheduler(url));
