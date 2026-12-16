// 取り消された（結びが cancelled の）回の訳を、job の annotation の字で分ける（AI-91）。model を使わない。
// GitHub は、job が timeout-minutes の上限で切れた時も、job と回の結びを cancelled にする（timed_out でない）。結びだけでは、
// 後の回に替わった取り消し（落ちでない）と見分けられず、固まった CI を「通った」と言ってしまう。
// ここは GitHub を読んで分けるだけ。落ちに数えるかは watch.ts の judgeRuns が決める。
import type { Exec } from './exec.ts';

/** 上限で切れた job の annotation の字。後ろに上限（20m0s・6h0m0s など）が続く。 */
const TIMED_OUT = /exceeded the maximum execution time(?: of (\w+))?/;
/** 同じ concurrency の group の、後の回に替わった job の annotation の字。 */
const REPLACED = 'Canceling since a higher priority waiting request';
/** 人（か API）が止めた job の annotation の字。後ろに、止めた者の名が続く。 */
const STOPPED = 'The run was canceled by';
/** runner が付かずに取り消された job の annotation の字（GitHub が付ける。人や concurrency が取り消した job には付かない）。流し直すのは rescue.ts。 */
export const NOT_ACQUIRED = 'was not acquired by Runner';

/** 上限で切れた job。 */
export interface CutJob {
  name: string
  url?: string
  /** annotation にある上限（20m0s など）。 */
  limit?: string
}

/** 取り消しを見分けるのに読む、job の欄（`GET …/actions/jobs/{id}`・`…/jobs` の 1 行）。 */
export interface CancelledJob {
  id?: number
  name?: string
  conclusion?: string | null
  runner_name?: string | null
  steps?: unknown[]
  html_url?: string
}

/** 読めなかった gh の答え（聞き直すかどうかは、watch.ts が字で決める）。 */
export interface Unread {
  state: 'unread'
  status: number
  stderr: string
  stdout: string
}

/**
 * job 1 つの取り消しの訳。
 * - timeout: 上限で切れた。
 * - stopped: 人が止めた。
 * - replaced: 後の回に替わった。
 * - stranded: runner が付かなかった。
 * - unknown: どの字も無い（「The operation was canceled.」だけ・annotation が無い）。
 */
export type JobWhy = { state: 'timeout', limit?: string } | { state: 'stopped' } | { state: 'replaced' } | { state: 'stranded' } | { state: 'unknown' } | Unread;

/** 回 1 つの取り消しの訳（job の訳をまとめた物）。 */
export type RunWhy = { state: 'timeout', jobs: CutJob[] } | { state: 'stopped' } | { state: 'replaced' } | { state: 'stranded' } | { state: 'unknown' } | Unread;

function api<T>(exec: Exec, path: string): T | Unread {
  const r = exec('gh', ['api', path]);
  if (r.status !== 0) return { state: 'unread', status: r.status, stderr: r.stderr, stdout: r.stdout };
  try {
    return JSON.parse(r.stdout) as T;
  }
  catch {
    return { state: 'unread', status: 0, stderr: `${path} の答えを読めない`, stdout: '' };
  }
}

const isUnread = (v: unknown): v is Unread => (v as Partial<Unread> | null)?.state === 'unread';
const badAnswer = (path: string): Unread => ({ state: 'unread', status: 0, stderr: `${path} の答えを読めない`, stdout: '' });

/** job に runner が付いて動いたか。動いていない job は、上限で切れえない（runner の名が付いたまま step が 0 で返る job もある）。 */
export const ran = (job: CancelledJob): boolean => (job.runner_name ?? '') !== '' || (job.steps ?? []).length > 0;

/** job の annotation を 1 度読み、取り消しの訳を分ける（既定の 30 件では、警告の多い job で訳の字が漏れうるので、100 件まで引く）。 */
export function whyJob(exec: Exec, repo: string, id: number): JobWhy {
  const path = `repos/${repo}/check-runs/${id}/annotations?per_page=100`;
  const notes = api<{ message?: string }[]>(exec, path);
  if (isUnread(notes)) return notes;
  if (!Array.isArray(notes)) return badAnswer(path);
  const text = notes.map(n => n.message ?? '').join('\n');
  const cut = TIMED_OUT.exec(text);
  if (cut !== null) return { state: 'timeout', ...(cut[1] === undefined ? {} : { limit: cut[1] }) };
  if (text.includes(STOPPED)) return { state: 'stopped' };
  if (text.includes(REPLACED)) return { state: 'replaced' };
  return { state: text.includes(NOT_ACQUIRED) ? 'stranded' : 'unknown' };
}

/** 回の、いちばん新しい試みの job をみな引く（100 を超えれば頁をめくる）。 */
function jobsOf(exec: Exec, repo: string, run: number): CancelledJob[] | Unread {
  const jobs: CancelledJob[] = [];
  for (let page = 1; ; page++) {
    const path = `repos/${repo}/actions/runs/${run}/jobs?per_page=100${page === 1 ? '' : `&page=${page}`}`;
    const answer = api<{ total_count?: number, jobs?: CancelledJob[] }>(exec, path);
    if (isUnread(answer)) return answer;
    if (!Array.isArray(answer.jobs)) return badAnswer(path);
    jobs.push(...answer.jobs);
    if (answer.jobs.length === 0 || jobs.length >= (answer.total_count ?? 0)) return jobs;
  }
}

/**
 * 取り消された回の訳を分ける。
 * - 動いた job は、みな読む（後の回に替わった回の中に、先に上限で切れた job が混ざりうる）。1 つでも上限で切れていれば timeout。
 * - 人が止めた job が在れば stopped（後の回が仕事を済ませるとは言えない。固まった回を人が止めたのかもしれない）。
 * - 動いた job に、訳の分からない物があれば unknown（上限で切れたのではないと言い切れない）。
 * - 動かなかった job は上限で切れえないので、訳の分かる job がまだ無い時だけ、分かるまで読む（docs の公開の形では、待っていた job だけに字が付き、頼る job は空）。
 * - 取り消された job が 1 つも無い回（job が作られる前に替わった、など）は、切れた job が無いので replaced。
 */
export function whyRun(exec: Exec, repo: string, run: number): RunWhy {
  const all = jobsOf(exec, repo, run);
  if (isUnread(all)) return all;
  const cancelled = all.filter(j => j.conclusion === 'cancelled' || j.conclusion === 'timed_out');
  if (cancelled.length === 0) return { state: 'replaced' };
  const read = (job: CancelledJob): { job: CancelledJob, why: JobWhy } => ({
    job,
    why: job.conclusion === 'timed_out' ? { state: 'timeout' } : job.id === undefined ? { state: 'unknown' } : whyJob(exec, repo, job.id),
  });
  const seen = cancelled.filter(ran).map(read);
  const has = (state: JobWhy['state']): boolean => seen.some(s => s.why.state === state);
  if (seen.every(s => s.why.state === 'stranded')) {
    // 動かなかった job: 訳の字が付いた物が 1 つ見つかれば、字の無い job はその連れとみなす。
    for (const job of cancelled.filter(j => !ran(j))) {
      seen.push(read(job));
      if (has('timeout') || has('stopped') || has('replaced')) break;
    }
  }
  const cut = seen.flatMap(({ job, why }) => why.state === 'timeout' ? [{ name: job.name ?? '（名無し）', ...(job.html_url === undefined ? {} : { url: job.html_url }), ...(why.limit === undefined ? {} : { limit: why.limit }) }] : []);
  if (cut.length > 0) return { state: 'timeout', jobs: cut };
  if (has('stopped')) return { state: 'stopped' };
  const unread = seen.map(s => s.why).find(isUnread);
  if (unread !== undefined) return unread;
  if (seen.some(s => ran(s.job) && s.why.state === 'unknown')) return { state: 'unknown' };
  if (has('replaced')) return { state: 'replaced' };
  return { state: has('stranded') ? 'stranded' : 'unknown' };
}

/** 上限で切れた事の字。 */
export const cutText = (limit?: string): string => `時間の上限${limit === undefined ? '' : ` ${limit} `}で切れた`;
