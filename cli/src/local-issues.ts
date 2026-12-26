// local-issues（CEO と AI だけが使う、手元の課題の置き場。AI-119）の client。
// roster task の命令（段 6）と、外へ出す字の当て（段 5 の guard と roster push）が、ここから呼ぶ。
// URL は $ROSTER_LOCAL_ISSUES_URL、無ければ http://127.0.0.1:8811（local-issues の run.md の口）。
// local-issues も Host が 127.0.0.1・localhost の要求だけを受けるので、ほかの host の URL は受けない。
import type { HttpHandler } from '@smithy/core/protocols';
import type * as LocalIssues from '../gen/local-issues-client/dist-types/index.js';
import { askingJapanese, clientConfig, localIssuesApi, sendOnce, withoutAwsMiddleware } from './clients.ts';
import type { Context } from './context.ts';
import { envOf } from './env.ts';
import { TpmError } from './skill-sets.ts';

/** 送る 1 回の上限のミリ秒（guard の中で待つので短くする。local-issues の時間切れは 5 秒）。 */
export const LOCAL_ISSUES_TIMEOUT_MS = 3000;

/** 既定の URL（local-issues.box の host の口）。 */
export const DEFAULT_LOCAL_ISSUES_URL = 'http://127.0.0.1:8811';

/** 同じ host の中の URL だけ（castlist・four-keys と同じ）。 */
const LOCAL_URL = /^http:\/\/(127\.0\.0\.1|localhost):[0-9]{1,5}\/?$/;

/** local-issues の URL。 */
export function localIssuesUrl(ctx: Pick<Context, 'env'>): string {
  const url = envOf(ctx.env, 'LOCAL_ISSUES_URL') || DEFAULT_LOCAL_ISSUES_URL;
  if (!LOCAL_URL.test(url)) throw new TpmError(`ROSTER_LOCAL_ISSUES_URL は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください: ${url}`);
  return url.replace(/\/+$/, '');
}

/** 生成した local-issues の client を作る（作る所は、ここだけ。試験は ctx.clients で差し替える）。 */
export function localIssuesClient(url: string, requestHandler?: HttpHandler): LocalIssues.LocalIssuesClient {
  const { LocalIssuesClient } = localIssuesApi();
  return askingJapanese(withoutAwsMiddleware(new LocalIssuesClient(clientConfig(url, LOCAL_ISSUES_TIMEOUT_MS, requestHandler))));
}

/** 外へ出す字の当ての答え。 */
export type Outbound =
  | { kind: 'checked', checked: boolean, allowedSet: boolean, matches: { key: string, by: string }[] }
  /** 応えない・混んでいる・断った（400 など）。呼ぶ側が、外へ出る命令をみな止める（commit は通す）。 */
  | { kind: 'unknown', reason: string };

/** CheckOutbound を 1 度だけ送る（送り直さない。答えの字は返さない物なので、記録に書いてよい）。 */
export async function checkOutbound(ctx: Pick<Context, 'env' | 'clients'>, input: { text: string, repo?: string, gist?: boolean }): Promise<Outbound> {
  const url = localIssuesUrl(ctx);
  const sent = await sendOnce(
    () => ctx.clients.localIssues(url),
    (client, options) => client.send(new (localIssuesApi().CheckOutboundCommand)(input), options),
    { server: 'local-issues', wait: LOCAL_ISSUES_TIMEOUT_MS, outdated: 'local-issues が CheckOutbound を持たない（local-issues の版が古い）' },
  );
  if (sent.kind === 'ok') {
    return { kind: 'checked', checked: sent.out.checked ?? false, allowedSet: sent.out.allowedSet ?? false, matches: (sent.out.matches ?? []).map(m => ({ key: m.key ?? '', by: m.by ?? '' })) };
  }
  return { kind: 'unknown', reason: sent.kind === 'down' ? 'local-issues が応えない' : `local-issues が断った（${sent.code}）` };
}

/** 出してよい owner の一覧と、最後に変えた時刻・道（`admin-socket` か `LOCAL_ISSUES_ALLOWED_OWNERS`。行が無ければ無い）。 */
export interface AllowedOwners {
  owners: string[]
  updatedAt?: string
  updatedBy?: string
}

/** 出してよい GitHub の owner の一覧を読む（host の口の GET。誰でも読める）。読めなければ undefined。 */
export async function allowedOwners(ctx: Pick<Context, 'env' | 'clients'>): Promise<AllowedOwners | undefined> {
  const url = localIssuesUrl(ctx);
  const sent = await sendOnce(
    () => ctx.clients.localIssues(url),
    (client, options) => client.send(new (localIssuesApi().GetAllowedOwnersCommand)({}), options),
    { server: 'local-issues', wait: LOCAL_ISSUES_TIMEOUT_MS, outdated: 'local-issues が GetAllowedOwners を持たない（local-issues の版が 0.2.0 より古い）' },
  );
  if (sent.kind !== 'ok') return undefined;
  return {
    owners: [...(sent.out.owners ?? [])],
    ...(sent.out.updatedAt === undefined ? {} : { updatedAt: sent.out.updatedAt.toISOString() }),
    ...(sent.out.updatedBy === undefined ? {} : { updatedBy: sent.out.updatedBy }),
  };
}

/** local-issues の container の名（local-issues の docs の run.md の起こし方）。 */
export const LOCAL_ISSUES_BOX = 'local-issues.box';

/** 一覧を置き換えた答え（前の一覧・今の一覧・書いた時刻）。 */
export type AllowedSet =
  | { kind: 'ok', before: string[], owners: string[], updatedAt: string }
  | { kind: 'failed', reason: string };

/**
 * 出してよい owner の一覧を置き換える（CEO の terminal の roster task allow-owners だけが呼ぶ）。host の口に書く操作は無いので、
 * container の中の CLI を `container exec` で打つ（local-issues の run.md の「出してよい owner の一覧」）。
 */
export function setAllowedOwners(ctx: Pick<Context, 'exec'>, owners: string[]): AllowedSet {
  const r = ctx.exec('container', ['exec', LOCAL_ISSUES_BOX, '/local-issues-server', 'allowed-owners', 'set', ...owners], { timeout: 30_000 });
  if (r.status !== 0) {
    const why = `${r.stderr}${r.stdout}`.trim().split('\n').at(-1) ?? '';
    return { kind: 'failed', reason: `container exec ${LOCAL_ISSUES_BOX} が落ちた（終了 ${r.status}${why === '' ? '' : `: ${why}`}）` };
  }
  try {
    const got = JSON.parse(r.stdout) as { before?: unknown, owners?: unknown, updatedAt?: unknown };
    const names = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every(n => typeof n === 'string') ? v : undefined);
    const before = names(got.before);
    const now = names(got.owners);
    if (before === undefined || now === undefined || typeof got.updatedAt !== 'string') throw new Error('欄が足りない');
    return { kind: 'ok', before, owners: now, updatedAt: got.updatedAt };
  }
  catch {
    return { kind: 'failed', reason: '書いた答えを読めない（local-issues の版が 0.2.0 か確かめる。書けたかは roster task owners で見る）' };
  }
}
