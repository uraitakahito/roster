// Codex CLI で動くメンバーは、囲いの中から Jira の道具（acli）を呼ばない（t-7ww4）。
// acli は時々、自分の設定の file（~/.config/acli）を書き直そうとし、そこは Codex の囲いの書ける先の外に在るので、落ちる。
// Codex の時だけの分かれ道は、この file にまとめる。問いは 2 つ:
// - 打った者が Codex か（insideJiraFence）: Jira の Key の読みを、囲いの外で読んで置いた写し（状態の folder）に替え、書き込みは断る。
// - 頼む先のメンバーが Codex か（readsIssueCopy）: 頼む側が、頼みのたびに写しを置き直す。
// 判定の記録「レビュー」は、囲いの中では書かず（carriesReviewNote）、頼んだメンバーの次の記録に行を載せる（HUMAN の決め。t-7ww4 の confirm-3 の案 A）。
// GitHub の Issue（gh）は、そのまま。Codex でも acli を使えるようにする時は、insideJiraFence を false にすれば、今までの形に戻る。
import type { Exec } from '../exec.ts';
import type { RoleRecord } from '../roster.ts';
import { insideCli } from '../session.ts';
import { TpmError } from '../skill-sets.ts';
import type { State } from '../state.ts';
import { JiraTracker } from './jira.ts';
import { settle, type CloseResult, type StartResult, type Tracker, type TrackerIssue } from './types.ts';

/** 打った者が、Jira の道具を呼べない所（Codex CLI の囲いの中）に居るか。 */
export const insideJiraFence = (env: NodeJS.ProcessEnv): boolean => insideCli(env) === 'codex';

/** 打った者が、その Key の課題を写しで読むか（囲いの中で、Jira の Key の時）。 */
export const readsCopyOf = (ctx: { env: NodeJS.ProcessEnv, exec: Exec }, key: string): boolean => insideJiraFence(ctx.env) && new JiraTracker(ctx.exec).owns(key);

/** 頼む先のメンバーが、課題を写しで読むか（Codex CLI で動くメンバー）。頼む側は、頼みのたびに写しを置き直す。 */
export const readsIssueCopy = (member: Pick<RoleRecord, 'cli'>): boolean => member.cli === 'codex';

/**
 * 判定を返す時に、課題への記録「レビュー」を書かずに、頼んだメンバーの次の記録へ載せるか:
 * 打った者が囲いの中で、判定を書く先（issue）が、記録の先の在る Jira の課題の時。記録の先の無い課題・GitHub の Issue は、今までどおり。
 */
export function carriesReviewNote(ctx: { env: NodeJS.ProcessEnv, exec: Exec, tracker: Pick<Tracker, 'owns'> }, issue: string | undefined): boolean {
  return issue !== undefined && readsCopyOf(ctx, issue) && ctx.tracker.owns(issue);
}

/** 状態の folder に残す課題の写し（roster issue view と同じ中身と、読んだ時刻）。 */
export interface IssueCopy {
  at: string
  issue: TrackerIssue
}

/** 写しの file の名（Key ごとに 1 つ。新しい写しが前の物を上書きする）。 */
const copyFile = (key: string): string => `issue-copies/${key}.jsonc`;

/**
 * 読んだ課題を、状態の folder に写す（囲いの外で課題の写しのページを置く時に呼ぶ）。
 * file の名は、頼んだ Key（key）で付ける。課題を移すと道具は別の Key を返すが、読む側は頼んだ Key で引く。
 */
export function saveIssueCopy(state: Pick<State, 'write'>, key: string, issue: TrackerIssue, at: Date): void {
  state.write(copyFile(key), { at: at.toISOString(), issue } satisfies IssueCopy);
}

/** 状態の folder の課題の写し（無ければ undefined）。 */
export const readIssueCopy = (state: Pick<State, 'read'>, key: string): IssueCopy | undefined => state.read<IssueCopy>(copyFile(key));

/** 囲いの中から書こうとした時の字。 */
const NO_WRITE = 'Codex CLI で動くメンバーは、囲いの中から Jira の道具（acli）を呼びません';

/**
 * 囲いの中の Jira: 読むのは写し、書くのは断る（acli は 1 度も呼ばない）。
 * 写しが無い Key は、その事と、次の手を出して止まる（acli の認証の案内は出さない）。
 */
export class FencedJira implements Tracker {
  private readonly state: Pick<State, 'read'>;
  private readonly shape: Tracker;

  constructor(state: Pick<State, 'read'>, shape: Tracker) {
    this.state = state;
    this.shape = shape;
  }

  owns(key: string): boolean {
    return this.shape.owns(key);
  }

  view(key: string): Promise<TrackerIssue> {
    return settle(() => {
      const copy = readIssueCopy(this.state, key);
      if (copy === undefined) {
        throw new TpmError(`${key} の課題の写しがありません（${NO_WRITE}。写しは、レビューを頼む側が頼みのたびに置きます）。この課題の中身が要るなら、判定「Not assessed」で返すか、roster ask tpm で頼んでください`);
      }
      return { ...copy.issue, copiedAt: copy.at };
    });
  }

  comment(key: string): Promise<void> {
    return Promise.reject(new TpmError(`${NO_WRITE}。${key} に記録を書いていません`));
  }

  start(key: string): Promise<StartResult> {
    return Promise.reject(new TpmError(`${NO_WRITE}。${key} の状態を替えていません`));
  }

  close(key: string): Promise<CloseResult> {
    return Promise.reject(new TpmError(`${NO_WRITE}。${key} を閉じていません`));
  }
}

/** Jira の道具。囲いの中なら、写しを読む物。外なら、今までどおり acli を呼ぶ物。 */
export function jiraTracker(exec: Exec, env: NodeJS.ProcessEnv, state: Pick<State, 'read'>): Tracker {
  const jira = new JiraTracker(exec);
  return insideJiraFence(env) ? new FencedJira(state, jira) : jira;
}
