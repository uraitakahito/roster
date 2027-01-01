// Jira の adapter（命令は acli）。
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Exec } from '../exec.ts';
import { TpmError } from '../skill-sets.ts';
import { isLocalKey } from '../local-issues.ts';
import { adfToText, noteToAdf } from './adf.ts';
import { settle, type CloseResult, type Note, type StartResult, type StartSkip, type Tracker, type TrackerComment, type TrackerIssue } from './types.ts';

/** 課題を済みにするときの状態の名前。 */
const DONE_STATUS = '完了';

/** 課題を進行中にするときの状態の名前（どのスペースでも同じ）。 */
const STARTED_STATUS = '進行中';

/** 進行中にしない状態の種類（new だけを替える）。 */
const CATEGORY_SKIP: Partial<Record<string, StartSkip>> = { indeterminate: 'started', done: 'done' };

/** view が返すコメント 1 件。 */
interface JiraComment {
  id: string
  body: unknown
  author?: { displayName?: string }
  created?: string
}

/** view の JSON（読む欄だけ）。 */
interface JiraView {
  key?: string
  fields?: {
    summary?: string
    status?: { name?: string, statusCategory?: { key?: string } }
    description?: unknown
    comment?: { comments?: JiraComment[] }
  }
}

const toComment = (c: JiraComment): TrackerComment => ({
  id: c.id,
  text: adfToText(c.body),
  ...(c.author?.displayName === undefined ? {} : { author: c.author.displayName }),
  ...(c.created === undefined ? {} : { created: c.created }),
});

/** Jira の課題を読み、記録を書く adapter。 */
export class JiraTracker implements Tracker {
  private readonly exec: Exec;

  constructor(exec: Exec) {
    this.exec = exec;
  }

  /** Jira の Key の形（AI-12）。ローカルの課題の Key（LOCAL-12 と大文字で書いた物も）は持たない（isLocalKey。t-ga44）。 */
  owns(key: string): boolean {
    return !isLocalKey(key) && /^[A-Z][A-Z0-9]+-\d+$/.test(key);
  }

  view(key: string): Promise<TrackerIssue> {
    return settle(() => this.viewNow(key));
  }

  comment(key: string, note: Note): Promise<void> {
    return settle(() => this.commentNow(key, note));
  }

  start(key: string, dryRun = false): Promise<StartResult> {
    return settle(() => this.startNow(key, dryRun));
  }

  close(key: string): Promise<CloseResult> {
    return settle(() => this.closeNow(key));
  }

  private viewNow(key: string): TrackerIssue {
    // comment list は ADF を平らな字にしてリンクを落とすので使わない。view が ADF をそのまま返す。
    const view = JSON.parse(this.run(['view', key, '--fields', 'summary,status,description,comment', '--json'])) as JiraView;
    return {
      key: view.key ?? key,
      tool: 'Jira',
      title: view.fields?.summary ?? '',
      status: view.fields?.status?.name ?? '',
      body: adfToText(view.fields?.description),
      comments: (view.fields?.comment?.comments ?? []).map(toComment),
    };
  }

  private commentNow(key: string, note: Note): void {
    // acli は ADF をファイルから読む。
    const dir = mkdtempSync(join(tmpdir(), 'roster-jira-'));
    try {
      const file = join(dir, 'comment.json');
      writeFileSync(file, JSON.stringify(noteToAdf(note)));
      this.run(['comment', 'create', '--key', key, '--body-file', file]);
    }
    finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  private startNow(key: string, dryRun: boolean): StartResult {
    // 始めの状態の名は project で違う（To Do・未着手）ので、名でなく状態の種類（new・indeterminate・done）で決める。
    const { from, category } = this.status(key);
    const skipped = category === 'new' ? undefined : CATEGORY_SKIP[category] ?? 'unknown';
    if (skipped !== undefined) return { from, changed: false, skipped };
    if (!dryRun) this.run(['transition', '--key', key, '--status', STARTED_STATUS, '--yes']);
    return { from, changed: true };
  }

  private closeNow(key: string): CloseResult {
    // 済んだ課題は、状態の種類で見て替えない（済みの名は project で違いうる）。
    const { from, category } = this.status(key);
    if (category === 'done') return { from, changed: false };
    this.run(['transition', '--key', key, '--status', DONE_STATUS, '--yes']);
    return { from, changed: true };
  }

  /** 状態の名と種類（new・indeterminate・done）。 */
  private status(key: string): { from: string, category: string } {
    const out = this.run(['view', key, '--fields', 'status', '--json']);
    let status;
    try {
      status = (JSON.parse(out) as JiraView).fields?.status;
    }
    catch {
      throw new TpmError(`acli jira workitem view ${key} の出力が JSON ではありません: ${out.trim().slice(0, 200)}`);
    }
    return { from: status?.name ?? '', category: status?.statusCategory?.key ?? '' };
  }

  private run(args: string[]): string {
    const r = this.exec('acli', ['jira', 'workitem', ...args]);
    if (r.status !== 0) throw new TpmError(`acli jira workitem ${args.join(' ')} が失敗しました（${r.status}）: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout;
  }
}
