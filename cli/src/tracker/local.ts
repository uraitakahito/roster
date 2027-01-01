// ローカルの課題（local-issues の課題。Key は local-12）を、課題管理の課題として扱う adapter（道具 local。t-ga44 の plan-7 の「2.」）。
// 設定の tracker の宣言に依らない（Key の形で選ぶ。tracker/routed.ts）。local-issues はコメントを持たないので、記録は書かない（keepsNotes が false）。
// 読む（GetIssue）・進行中にする・済みにする（UpdateIssue の状態）だけを送る。送る先と送り方は local-issues.ts の callLocalIssues（roster task と同じ）。
import { actorOf, callLocalIssues, isLocalKey, STATUS_LABEL, type LocalIssuesCtx } from '../local-issues.ts';
import { TpmError } from '../skill-sets.ts';
import type { CloseResult, StartResult, StartSkip, Tracker, TrackerIssue } from './types.ts';

/** 進行中にしない状態（todo だけを替える）。待ち（waiting）は始まった後の物と見る。 */
const STATUS_SKIP: Partial<Record<string, StartSkip>> = { in_progress: 'started', waiting: 'started', done: 'done' };

/** local-issues の課題を読み、状態を替える adapter。 */
export class LocalTracker implements Tracker {
  private readonly ctx: LocalIssuesCtx;

  /** ctx は送る先（$ROSTER_LOCAL_ISSUES_URL）と書いた人（名簿の Key）を読む物と、client の作り方。 */
  constructor(ctx: LocalIssuesCtx) {
    this.ctx = ctx;
  }

  owns(key: string): boolean {
    return isLocalKey(key);
  }

  /** local-issues はコメントを持たない。 */
  keepsNotes(): boolean {
    return false;
  }

  async view(key: string): Promise<TrackerIssue> {
    const issue = await this.read(key);
    return {
      key: issue.key,
      tool: 'local-issues',
      title: issue.title,
      status: STATUS_LABEL[issue.status] ?? issue.status,
      body: issue.body,
      comments: [],
    };
  }

  comment(key: string): Promise<void> {
    return Promise.reject(new TpmError(`${key} は local-issues の課題で、記録（コメント）を持ちません。記録を書いていません`));
  }

  async start(key: string, dryRun = false): Promise<StartResult> {
    const { status } = await this.read(key);
    const from = STATUS_LABEL[status] ?? status;
    const skipped = status === 'todo' ? undefined : STATUS_SKIP[status] ?? 'unknown';
    if (skipped !== undefined) return { from, changed: false, skipped };
    if (!dryRun) await this.write(key, 'in_progress');
    return { from, changed: true };
  }

  async close(key: string): Promise<CloseResult> {
    const { status } = await this.read(key);
    const from = STATUS_LABEL[status] ?? status;
    if (status === 'done') return { from, changed: false };
    await this.write(key, 'done');
    return { from, changed: true };
  }

  /** 課題を読む（欄は local-issues が必ず返す物だけ）。 */
  private async read(key: string): Promise<{ key: string, title: string, status: string, body: string }> {
    const out = await callLocalIssues(this.ctx, 'GetIssue', (c, api, o) => c.send(new api.GetIssueCommand({ key: key.toLowerCase() }), o));
    const issue = out.issue;
    if (issue === undefined) throw new TpmError(`local-issues の答えに課題がありません: ${key}`);
    return { key: issue.key ?? key.toLowerCase(), title: issue.title ?? '', status: issue.status ?? '', body: issue.body ?? '' };
  }

  /** 状態を替える。書いた人は名簿の Key。 */
  private async write(key: string, status: 'in_progress' | 'done'): Promise<void> {
    await callLocalIssues(this.ctx, 'UpdateIssue', (c, api, o) => c.send(new api.UpdateIssueCommand({ key: key.toLowerCase(), status, actor: actorOf(this.ctx.env) }), o));
  }
}
