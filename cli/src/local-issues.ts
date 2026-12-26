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
  | { kind: 'checked', checked: boolean, ownersSet: boolean, matches: { key: string, by: string }[] }
  /** 応えない・混んでいる・断った（400 など）。呼ぶ側が、控えの owner の的なら止める。 */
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
    return { kind: 'checked', checked: sent.out.checked ?? false, ownersSet: sent.out.ownersSet ?? false, matches: (sent.out.matches ?? []).map(m => ({ key: m.key ?? '', by: m.by ?? '' })) };
  }
  return { kind: 'unknown', reason: sent.kind === 'down' ? 'local-issues が応えない' : `local-issues が断った（${sent.code}）` };
}

/** 会社の GitHub の owner の一覧を読む（控えを取り直す時に使う）。読めなければ undefined。 */
export async function companyOwners(ctx: Pick<Context, 'env' | 'clients'>): Promise<string[] | undefined> {
  const url = localIssuesUrl(ctx);
  const sent = await sendOnce(
    () => ctx.clients.localIssues(url),
    (client, options) => client.send(new (localIssuesApi().GetCompanyOwnersCommand)({}), options),
    { server: 'local-issues', wait: LOCAL_ISSUES_TIMEOUT_MS, outdated: 'local-issues が GetCompanyOwners を持たない（local-issues の版が古い）' },
  );
  return sent.kind === 'ok' ? [...(sent.out.owners ?? [])] : undefined;
}

/** 会社の GitHub の owner の一覧を書き替える（CEO の terminal の roster task set-owners だけが呼ぶ）。書けた数か、断った訳。 */
export async function setCompanyOwners(ctx: Pick<Context, 'env' | 'clients'>, owners: string[]): Promise<{ kind: 'ok', owners: string[] } | { kind: 'failed', reason: string }> {
  const url = localIssuesUrl(ctx);
  const sent = await sendOnce(
    () => ctx.clients.localIssues(url),
    (client, options) => client.send(new (localIssuesApi().SetCompanyOwnersCommand)({ owners, actor: 'ceo' }), options),
    { server: 'local-issues', wait: LOCAL_ISSUES_TIMEOUT_MS, outdated: 'local-issues が SetCompanyOwners を持たない（local-issues の版が古い）' },
  );
  if (sent.kind === 'ok') return { kind: 'ok', owners: [...(sent.out.owners ?? [])] };
  return { kind: 'failed', reason: sent.kind === 'down' ? `local-issues（${url}）が応えない` : `local-issues が断った（${sent.code} ${sent.message}）` };
}
