// 課題の Key の形で道具を選ぶ adapter。設定は project の folder とその直下の folder の物を合わせるので、道具は 1 つに決まらない。
// ローカルの課題の Key（local-12）は、設定に依らず local-issues（道具 local。Jira の形 LOCAL-12 より先に見る。t-ga44）。
// Jira の形（AI-12）は、jira を宣言した設定が 1 つでもあれば Jira。gh- の形は、github を宣言した設定の folder の repo。
// どの設定も宣言していない道具の Key と t- の Key は持たない（記録を書かない）。
import type { ConfigSource, RecordingTracker, RolesConfig } from '../config.ts';
import type { Exec } from '../exec.ts';
import { isLocalKey } from '../local-issues.ts';
import { TpmError } from '../skill-sets.ts';
import { GithubTracker } from './github.ts';
import { JiraTracker } from './jira.ts';
import { settle, type CloseResult, type Note, type StartResult, type Tracker, type TrackerIssue } from './types.ts';

/** Key の記録の先: 道具と、それを宣言した設定（ローカルの課題は設定に依らないので、設定を持たない）。 */
export type Route =
  | { tool: RecordingTracker, source: ConfigSource }
  | { tool: 'local' };

/**
 * Key の記録の先を選ぶ。記録の先が無い Key なら undefined。
 * github を宣言した設定が 2 つ以上あると、gh- の Key がどの repo の Issue かが決まらないので止まる。
 */
export function route(trackers: RolesConfig['trackers'], exec: Exec, key: string): Route | undefined {
  if (isLocalKey(key)) return { tool: 'local' };
  const [jira] = trackers.jira;
  if (jira !== undefined && new JiraTracker(exec).owns(key)) return { tool: 'jira', source: jira };
  const [github, ...more] = trackers.github;
  if (github === undefined || !new GithubTracker(exec, github.dir).owns(key)) return undefined;
  if (more.length > 0) {
    throw new TpmError(`${key} がどの repo の Issue かが決まりません。"tracker": "github" の設定が 2 つ以上あります（${trackers.github.map(s => s.file).join('・')}）。起こした folder の設定の folders で、github の設定を 1 つに絞ってください`);
  }
  return { tool: 'github', source: github };
}

/** 合わせた設定の課題管理。Key ごとに、route が選んだ道具の adapter に渡す。 */
export class RoutedTracker implements Tracker {
  private readonly trackers: RolesConfig['trackers'];
  private readonly exec: Exec;
  private readonly jira: () => Tracker;
  private readonly local: () => Tracker;

  /**
   * jira は、Jira の道具の作り方（Codex CLI の囲いの中では、写しを読む物に替わる。tracker/outside.ts）。
   * local は、ローカルの課題の道具の作り方（tracker/local.ts。context.ts が local-issues の client と一緒に渡す）。
   */
  constructor(trackers: RolesConfig['trackers'], exec: Exec, jira: () => Tracker = () => new JiraTracker(exec), local: () => Tracker = noLocal) {
    this.trackers = trackers;
    this.exec = exec;
    this.jira = jira;
    this.local = local;
  }

  /** 記録を書く先がある Key か。 */
  owns(key: string): boolean {
    return route(this.trackers, this.exec, key) !== undefined;
  }

  view(key: string): Promise<TrackerIssue> {
    return this.picked(key, t => t.view(key));
  }

  /** 記録を持つ道具の Key か（記録の先の無い Key・決まらない Key は、持つとみなす。書くかは owns で見る）。 */
  keepsNotes(key: string): boolean {
    try {
      return route(this.trackers, this.exec, key)?.tool !== 'local';
    }
    catch {
      return true;
    }
  }

  githubRepo(key: string): Promise<string | undefined> {
    return this.picked(key, t => t.githubRepo?.(key) ?? Promise.resolve(undefined));
  }

  comment(key: string, note: Note): Promise<void> {
    return this.picked(key, t => t.comment(key, note));
  }

  start(key: string, dryRun?: boolean): Promise<StartResult> {
    return this.picked(key, t => t.start(key, dryRun));
  }

  close(key: string): Promise<CloseResult> {
    return this.picked(key, t => t.close(key));
  }

  /** 道具を選んで渡す。選べない時（記録の先が無い・決まらない）の誤りも reject にする。 */
  private picked<T>(key: string, run: (tracker: Tracker) => Promise<T>): Promise<T> {
    return settle(() => this.pick(key)).then(run);
  }

  private pick(key: string): Tracker {
    const to = route(this.trackers, this.exec, key);
    if (to === undefined) throw new TpmError(`課題管理の課題ではありません: ${key}`);
    if (to.tool === 'local') return this.local();
    return to.tool === 'jira' ? this.jira() : new GithubTracker(this.exec, to.source.dir);
  }
}

/** ローカルの課題の道具を渡さずに作った時（試験の作り）の道具: Key は持つが、読む・書く手は断る。 */
const noLocal = (): Tracker => {
  const refuse = (): Promise<never> => Promise.reject(new TpmError('ローカルの課題（local-issues）の道具を渡していません'));
  return { owns: isLocalKey, keepsNotes: () => false, view: refuse, comment: refuse, start: refuse, close: refuse };
};
