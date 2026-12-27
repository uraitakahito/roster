// 課題管理への書き込みを、状態の folder の tracker.jsonl に残す包み。
// 課題管理の側の履歴は、人もメンバーも同じ account で書くので、誰の手かが分からない。roster が書いた物はここに残る（残っていなければ、roster の手ではない）。
import type { State } from '../state.ts';
import type { CloseResult, Note, NoteKind, StartResult, Tracker, TrackerIssue } from './types.ts';

/** 課題管理への書き込み 1 件（tracker.jsonl）。 */
export interface TrackerWrite {
  at: string
  /** 打ったメンバーの課題の Key（TPM メンバーは tpm）。 */
  by: string
  role: string
  /** 書いた先の課題。 */
  issue: string
  op: 'comment' | 'start' | 'close'
  /** 記録の種類（comment のとき）。 */
  kind?: NoteKind
  /** 道具の命令が通ったか。 */
  ok: boolean
  error?: string
}

/**
 * 中の課題管理にそのまま渡し、書き込み（comment・start・close）だけを tracker.jsonl に残す（local-issues の課題の start・close も残す）。読む命令と、状態を替えなかった start（dry-run を含む）・close（もう済み）は残さない。
 * start と close は状態を読んでから替えるので、読みが落ちた時（認証切れ・課題が無い）も、替えようとして落ちた 1 行（ok: false）として残す。
 */
export class RecordedTracker implements Tracker {
  private readonly inner: Tracker;
  private readonly state: State;
  private readonly who: { by: string, role: string };
  private readonly now: () => Date;

  /** who は打ったメンバー（evidence.ts の actor）。 */
  constructor(inner: Tracker, state: State, who: { by: string, role: string }, now: () => Date = () => new Date()) {
    this.inner = inner;
    this.state = state;
    this.who = who;
    this.now = now;
  }

  owns(key: string): boolean {
    return this.inner.owns(key);
  }

  view(key: string): Promise<TrackerIssue> {
    return this.inner.view(key);
  }

  keepsNotes(key: string): boolean {
    return this.inner.keepsNotes?.(key) ?? true;
  }

  githubRepo(key: string): Promise<string | undefined> {
    return this.inner.githubRepo?.(key) ?? Promise.resolve(undefined);
  }

  comment(key: string, note: Note): Promise<void> {
    return this.write({ issue: key, op: 'comment', kind: note.kind }, () => this.inner.comment(key, note), () => true);
  }

  start(key: string, dryRun?: boolean): Promise<StartResult> {
    if (dryRun === true) return this.inner.start(key, true);
    return this.write({ issue: key, op: 'start' }, () => this.inner.start(key), r => r.changed);
  }

  close(key: string): Promise<CloseResult> {
    return this.write({ issue: key, op: 'close' }, () => this.inner.close(key), r => r.changed);
  }

  /** 書き込みを打ち、通っても失敗しても 1 行残す（失敗は残してから投げ直す）。通った時は、wrote が真の時だけ残す（替えなかった start）。 */
  private async write<T>(what: Pick<TrackerWrite, 'issue' | 'op' | 'kind'>, run: () => Promise<T>, wrote: (result: T) => boolean): Promise<T> {
    const entry = { at: this.now().toISOString(), ...this.who, ...what };
    const result = await run().catch((e: unknown) => {
      this.state.append('tracker.jsonl', { ...entry, ok: false, error: (e as Error).message } satisfies TrackerWrite);
      throw e;
    });
    if (wrote(result)) this.state.append('tracker.jsonl', { ...entry, ok: true } satisfies TrackerWrite);
    return result;
  }
}
