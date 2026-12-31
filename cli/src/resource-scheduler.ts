// resource-scheduler（CPU の割り当てのサービス。AI-130）の client。
// 今は、割り当てと流した回の記録の写しを送るのにだけ使う（heavy-mirror.ts。判じるのは今の file の仕組みのまま）。
// resource-scheduler も Host が 127.0.0.1・localhost の要求だけを受けるので、ほかの host の URL は受けない。
import type { HttpHandler } from '@smithy/core/protocols';
import type * as ResourceScheduler from '../gen/resource-scheduler-client/dist-types/index.js';
import { askingJapanese, clientConfig, resourceSchedulerApi, withoutAwsMiddleware } from './clients.ts';

/** 送る 1 回の上限のミリ秒（命令を止めないため短くする。AI-130 の計画の「3 秒で切る」）。 */
export const RESOURCE_SCHEDULER_TIMEOUT_MS = 3000;

/** サービスの container の名（共有の環境 resource-scheduler）。 */
export const RESOURCE_SCHEDULER_CONTAINER = 'resource-scheduler.box';

/** 共有の環境の名（roster infra list・roster infra run の名）。 */
export const RESOURCE_SCHEDULER_ENV = 'resource-scheduler';

/** 既定の URL（resource-scheduler.box の host の口）。 */
export const DEFAULT_RESOURCE_SCHEDULER_URL = 'http://127.0.0.1:8812';

/** 同じ host の中の URL だけ（castlist・four-keys・local-issues と同じ）。 */
export const LOCAL_SCHEDULER_URL = /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}\/?$/;

/** 生成した resource-scheduler の client を作る（作る所は、ここだけ。試験は偽の HTTP の handler を渡す）。 */
export function resourceSchedulerClient(url: string, requestHandler?: HttpHandler): ResourceScheduler.ResourceSchedulerClient {
  const { ResourceSchedulerClient } = resourceSchedulerApi();
  return askingJapanese(withoutAwsMiddleware(new ResourceSchedulerClient(clientConfig(url, RESOURCE_SCHEDULER_TIMEOUT_MS, requestHandler))));
}
