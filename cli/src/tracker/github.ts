// GitHub の Issue の adapter（命令は gh）。repo は project の folder の repo。
import type { Exec } from '../exec.ts';
import { repoOf } from '../outbound.ts';
import { TpmError } from '../skill-sets.ts';
import { noteHead, settle, type CloseResult, type Note, type StartResult, type Tracker, type TrackerComment, type TrackerIssue } from './types.ts';

/** Key は gh-12（workspace の題や branch に使う形）。#12 と 12 も受ける。 */
const KEY = /^(?:gh-|#)?(\d+)$/i;

/** 記録を Markdown にする。段落は空行で分ける。 */
export function noteToMarkdown(note: Note): string {
  return [noteHead(note), ...note.links.map(l => `${l.label}: ${l.url}`), ...note.points].join('\n\n');
}

/** gh issue view --json が返すコメント 1 件。 */
interface GithubComment {
  id: string
  body: string
  author?: { login?: string }
  createdAt?: string
}

const toComment = (c: GithubComment): TrackerComment => ({
  id: c.id,
  text: c.body,
  ...(c.author?.login === undefined ? {} : { author: c.author.login }),
  ...(c.createdAt === undefined ? {} : { created: c.createdAt }),
});

/** GitHub の Issue を読み、記録を書く adapter。 */
export class GithubTracker implements Tracker {
  private readonly exec: Exec;
  private readonly project: string;

  /** project は、gh を打つ folder（その repo の Issue を見る）。 */
  constructor(exec: Exec, project: string) {
    this.exec = exec;
    this.project = project;
  }

  owns(key: string): boolean {
    return KEY.test(key);
  }

  view(key: string): Promise<TrackerIssue> {
    return settle(() => this.viewNow(key));
  }

  /**
   * 書く先の repo: project の folder の origin（`owner/repo`）。gh issue の命令は、全てこの repo を `-R` で名指す（gh が GH_REPO・set-default の印・upstream の
   * remote で別の repo を選ばないように。記録を当てる的・読む Issue・書く Issue・閉じる Issue をそろえる。t-24xf の review-7 の指摘 1・review-8）。読めなければ打たない。
   */
  githubRepo(key: string): Promise<string | undefined> {
    return settle(() => (this.owns(key) ? this.repo() : undefined));
  }

  comment(key: string, note: Note): Promise<void> {
    return settle(() => void this.run(['comment', this.number(key), '--body-file', '-'], noteToMarkdown(note)));
  }

  start(key: string): Promise<StartResult> {
    // Issue は open と closed だけで「進行中」を持たない。label で示すかは、使う project ができた時に決める（t-urb8）。
    return settle<StartResult>(() => {
      this.number(key);
      return { from: '', changed: false, skipped: 'unsupported' };
    });
  }

  close(key: string): Promise<CloseResult> {
    return settle(() => this.closeNow(key));
  }

  private viewNow(key: string): TrackerIssue {
    const n = this.number(key);
    const view = JSON.parse(this.run(['view', n, '--json', 'title,state,url,body,comments'])) as {
      title?: string
      state?: string
      url?: string
      body?: string
      comments?: GithubComment[]
    };
    return {
      key: `gh-${n}`,
      tool: 'GitHub の Issue',
      title: view.title ?? '',
      status: view.state ?? '',
      ...(view.url === undefined ? {} : { url: view.url }),
      body: view.body ?? '',
      comments: (view.comments ?? []).map(toComment),
    };
  }

  private repo(): string {
    const r = this.exec('git', ['remote', 'get-url', 'origin'], { cwd: this.project });
    const repo = r.status === 0 ? repoOf(r.stdout.trim()) : undefined;
    if (repo === undefined) throw new TpmError(`GitHub の Issue の repo を読めません（${this.project} の origin が GitHub の repo の URL でない）。gh issue を打っていません`);
    return repo;
  }

  private closeNow(key: string): CloseResult {
    // PR の本文に Closes #12 と書くと merge で勝手に閉じる。閉じるのは【dismiss】の後のここだけにする。
    const n = this.number(key);
    const out = this.run(['view', n, '--json', 'state']);
    let from;
    try {
      from = (JSON.parse(out) as { state?: string }).state ?? '';
    }
    catch {
      throw new TpmError(`gh issue view ${n} の出力が JSON ではありません: ${out.trim().slice(0, 200)}`);
    }
    if (from === 'CLOSED') return { from, changed: false };
    this.run(['close', n, '--reason', 'completed']);
    return { from, changed: true };
  }

  private number(key: string): string {
    const n = KEY.exec(key)?.[1];
    if (n === undefined) throw new TpmError(`GitHub の Issue の Key ではありません（gh-12 の形）: ${key}`);
    return n;
  }

  private run(args: string[], input?: string): string {
    const r = this.exec('gh', ['issue', ...args, '-R', this.repo()], { cwd: this.project, ...(input === undefined ? {} : { input }) });
    if (r.status !== 0) throw new TpmError(`gh issue ${args.join(' ')} が失敗しました（${r.status}）: ${(r.stderr || r.stdout).trim()}`);
    return r.stdout;
  }
}
