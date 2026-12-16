// たまに落ちる試験（揺れ）を、GitHub Actions の回から見つける（t-q49q）。model を使わない。
// 揺れとは、同じ commit のまま、前の試みで落ちた job が、流し直した試みで通った物。commit を足して通った物は数えない（直したのかもしれない）。
// 見つけた物を台帳に書き、TPM メンバーに知らせるのは commands/flaky.ts。ここは GitHub を読んで判じるだけ。
import { ran, whyJob, whyRun, type CancelledJob } from './cancelled.ts';
import type { Exec } from './exec.ts';
import type { PrRef } from './watch.ts';

/** 揺れた 1 つの回（workflow）の job。 */
export interface FlakyFind {
  /** owner/repo。 */
  repo: string
  workflow: string
  /** 前の試みで落ち、新しい試みで通った job の名。 */
  jobs: string[]
  /** 見た commit。 */
  sha: string
  /** 落ちた回の id（同じ回の流し直しなら 1 つ。workflow_dispatch の流し直しなら、落ちた回の id）。 */
  runIds: number[]
  /** 落ちた回の URL（試みの番号つき）。 */
  failedUrl: string
}

/** 探した結果。unreadable は、GitHub が応えない・答えを読めない（見張りの結果は変えない）。 */
export type FlakyLook = { state: 'found', finds: FlakyFind[] } | { state: 'none' } | { state: 'unreadable', message: string };

/** `GET /repos/{repo}/actions/runs` の 1 行（読む欄だけ）。 */
interface ApiRun {
  id?: number
  workflow_id?: number
  name?: string
  run_attempt?: number
  event?: string
  status?: string
  conclusion?: string | null
  html_url?: string
  created_at?: string
}

/**
 * 揺れの前の側に数える、落ちた job の結び。startup_failure（設定の誤り）・action_required（承認待ち）は数えない。
 * cancelled は、時間の上限で切れた job だけを timed_out と読み替えて数える（固まった試験が流し直しで通るのも揺れ。AI-91）。後の回に替わった・人が止めた・runner が付かない取り消しは数えない。
 */
const FAILED = new Set(['failure', 'timed_out']);

/** 見る回の event。PR は同じ回の試みだけ、main は同じ回の試みと workflow_dispatch の流し直し。 */
export type FlakyWhere = 'pr' | 'main';
const EVENTS: Readonly<Record<FlakyWhere, readonly string[]>> = {
  pr: ['pull_request', 'pull_request_target'],
  main: ['push', 'workflow_dispatch'],
};

class Unreadable extends Error {}

function api<T>(exec: Exec, path: string): T {
  const r = exec('gh', ['api', path]);
  if (r.status !== 0) throw new Unreadable(`${path}: ${r.stderr.trim().split('\n').at(-1) ?? `gh が終了コード ${r.status} で終わった`}`);
  try {
    return JSON.parse(r.stdout) as T;
  }
  catch {
    throw new Unreadable(`${path} の答えを読めない`);
  }
}

/** 回（か、その試み）の job。取り消された job のうち、時間の上限で切れた物は、結びを timed_out に読み替える（annotation を読むのは、動いた後に取り消された job だけ）。 */
function jobsOf(exec: Exec, repo: string, path: string): CancelledJob[] {
  const jobs = api<{ jobs?: CancelledJob[] }>(exec, `repos/${repo}/actions/runs/${path}/jobs?per_page=100`).jobs ?? [];
  return jobs.map((job) => {
    if (job.conclusion !== 'cancelled' || job.id === undefined || !ran(job)) return job;
    const why = whyJob(exec, repo, job.id);
    if (why.state === 'unread') throw new Unreadable(`取り消された job ${job.id} の annotation: ${why.stderr.trim().split('\n').at(-1) ?? ''}`);
    return why.state === 'timeout' ? { ...job, conclusion: 'timed_out' } : job;
  });
}

/** 回が落ちたか。取り消された回は、時間の上限で切れた job が在る時だけ。 */
function runFailed(exec: Exec, repo: string, run: ApiRun): boolean {
  if (run.conclusion !== 'cancelled' || run.id === undefined) return FAILED.has(run.conclusion ?? '');
  const why = whyRun(exec, repo, run.id);
  if (why.state === 'unread') throw new Unreadable(`取り消された回 ${run.id} の訳: ${why.stderr.trim().split('\n').at(-1) ?? ''}`);
  return why.state === 'timeout';
}
const names = (jobs: CancelledJob[], conclusions: Set<string>): Set<string> => new Set(jobs.filter(j => conclusions.has(j.conclusion ?? '')).map(j => j.name ?? '（名無し）'));
const OK = new Set(['success']);

/** 回の試み n の job。 */
const attemptJobs = (exec: Exec, repo: string, id: number, n: number): CancelledJob[] => jobsOf(exec, repo, `${id}/attempts/${n}`);

/**
 * 同じ回の流し直し: 試みの並びの中で、落ちた（failure・timed_out。時間の上限で切れた物も）すぐ次の試みで通り（success）、そのまま通って終わった job。
 * 落ちた試みのすぐ前の試みでも落ちていた job は数えない（2 度続けて落ちたら本物とみなす決まりと揃える）。
 * 試みを 3 つ以上流した時は、どの隣り合う 2 つも見る（試み 1 で A・試み 2 で B が落ちて試み 3 で通った時も、A を拾う）。
 * 返す attempt は、拾った job の落ちた試みのうち、いちばん新しい物。
 */
function sameRun(exec: Exec, repo: string, run: ApiRun): { jobs: string[], attempt: number } {
  const n = run.run_attempt ?? 1;
  if (n < 2 || run.id === undefined) return { jobs: [], attempt: 0 };
  const id = run.id;
  const byAttempt = Array.from({ length: n }, (_, k) => attemptJobs(exec, repo, id, k + 1));
  const jobNames = new Set(byAttempt.flatMap(list => list.map(j => j.name ?? '（名無し）')));
  const jobs: string[] = [];
  let attempt = 0;
  for (const name of jobNames) {
    // その job が載っている試みだけの並び（--failed の流し直しでは、通った job が次の試みに載らないことがある）。
    const seq = byAttempt.flatMap((list, k) => list.filter(j => (j.name ?? '（名無し）') === name).map(j => ({ k: k + 1, c: j.conclusion ?? '' })));
    if (seq.at(-1)?.c !== 'success') continue;
    let hit = 0;
    for (let i = 0; i + 1 < seq.length; i++) {
      if (FAILED.has(seq[i]?.c ?? '') && seq[i + 1]?.c === 'success' && !FAILED.has(seq[i - 1]?.c ?? '')) hit = seq[i]?.k ?? hit;
    }
    if (hit > 0) {
      jobs.push(name);
      attempt = Math.max(attempt, hit);
    }
  }
  return { jobs, attempt };
}

/**
 * commit の、終わった回から揺れを探す。
 * - 同じ回の試みを比べる（`run_attempt` が 2 以上の回だけ、試みごとの job を引く。流し直しの無い commit では、回の一覧を 1 度引くだけ）。
 * - main では、同じ workflow の workflow_dispatch の流し直しも比べる（いちばん新しい落ちた回と、流し直して通った回）。PR では比べない（PR の別の回は、base の違う merge の commit で流れうる）。
 *   落ちた回の前の試み、または落ちた回のすぐ前の落ちた回でも落ちていた job は数えない（回をまたいでも、2 度続けて落ちたら本物）。
 * - いちばん新しい試み（回）が通っていない workflow は見ない（まだ揺れか本物かが分からない）。
 * - workflow は id で束ねる（名の同じ workflow が 2 つあっても混ぜない）。名は出す字にだけ使う。
 */
export function lookFlaky(exec: Exec, repo: string, sha: string, where: FlakyWhere): FlakyLook {
  try {
    const all = api<{ workflow_runs?: ApiRun[] }>(exec, `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`).workflow_runs ?? [];
    const runs = all.filter(r => EVENTS[where].includes(r.event ?? '') && r.status === 'completed');
    const byWorkflow = new Map<string, ApiRun[]>();
    for (const run of runs) {
      const id = String(run.workflow_id ?? run.name ?? '（名無し）');
      byWorkflow.set(id, [...(byWorkflow.get(id) ?? []), run]);
    }
    const finds: FlakyFind[] = [];
    for (const list of byWorkflow.values()) {
      const sorted = [...list].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
      const last = sorted.at(-1);
      if (last?.id === undefined || last.conclusion !== 'success') continue;
      const workflow = last.name ?? '（名無し）';
      const again = sameRun(exec, repo, last);
      if (again.jobs.length > 0) {
        finds.push({ repo, workflow, jobs: again.jobs, sha, runIds: [last.id], failedUrl: `${last.html_url ?? `https://github.com/${repo}/actions/runs/${last.id}`}/attempts/${again.attempt}` });
        continue;
      }
      // 流し直した回の前の、いちばん新しい落ちた回（流し直しを 2 度打って、間に通った回がある時も拾う）。
      if (where !== 'main' || last.event !== 'workflow_dispatch') continue;
      const prev = sorted.slice(0, -1).findLast(r => runFailed(exec, repo, r));
      if (prev?.id === undefined) continue;
      const passed = names(jobsOf(exec, repo, `${last.id}`), OK);
      // 2 度続けて落ちた job は数えない: 落ちた回の前の試み、または落ちた回のすぐ前の回（落ちていれば）で落ちた物。
      const twice = new Set<string>();
      if ((prev.run_attempt ?? 1) >= 2) for (const j of names(attemptJobs(exec, repo, prev.id, (prev.run_attempt ?? 2) - 1), FAILED)) twice.add(j);
      const before = sorted[sorted.indexOf(prev) - 1];
      if (before?.id !== undefined && runFailed(exec, repo, before)) for (const j of names(jobsOf(exec, repo, `${before.id}`), FAILED)) twice.add(j);
      const jobs = [...names(jobsOf(exec, repo, `${prev.id}`), FAILED)].filter(j => passed.has(j) && !twice.has(j));
      if (jobs.length > 0) finds.push({ repo, workflow, jobs, sha, runIds: [prev.id], failedUrl: prev.html_url ?? `https://github.com/${repo}/actions/runs/${prev.id}` });
    }
    return finds.length === 0 ? { state: 'none' } : { state: 'found', finds };
  }
  catch (e) {
    if (e instanceof Unreadable) return { state: 'unreadable', message: e.message };
    throw e;
  }
}

/** PR の head の commit（`gh pr view --json headRefOid`）か、merge の commit（`mergeCommit`）。読めなければ undefined。 */
export function prSha(exec: Exec, pr: PrRef, which: 'head' | 'merge'): string | undefined {
  const r = exec('gh', ['pr', 'view', pr.url, '--json', which === 'head' ? 'headRefOid' : 'mergeCommit']);
  if (r.status !== 0) return undefined;
  try {
    const v = JSON.parse(r.stdout) as { headRefOid?: string, mergeCommit?: { oid?: string } | null };
    return which === 'head' ? v.headRefOid : v.mergeCommit?.oid ?? undefined;
  }
  catch {
    return undefined;
  }
}

/** check の link（`…/actions/runs/<回>/job/<job>`）から、回の id と job の id を読む。 */
export function jobRefOf(link: string | undefined): { run: number, job: number } | undefined {
  const m = /\/actions\/runs\/(\d+)\/job\/(\d+)/.exec(link ?? '');
  return m?.[1] === undefined || m[2] === undefined ? undefined : { run: Number(m[1]), job: Number(m[2]) };
}

/**
 * 落ちた check の回が、流し直されて新しい試みが動いているか（流し直した直後の見張りが、前の試みの落ちた check を見て 10 で終えないため）。
 * 落ちた job の試みより、回の試みが新しく、回が終わっていない時だけ true。同じ試みの中で、ほかの job がまだ動いているだけなら false（落ちたと分かった所で終える）。
 * 読めない時も false（今までどおり「落ちた」で終える）。
 */
export function rerunning(exec: Exec, repo: string, links: (string | undefined)[]): boolean {
  const refs = links.map(jobRefOf).filter((r): r is { run: number, job: number } => r !== undefined);
  return refs.some(({ run, job }) => {
    const j = exec('gh', ['api', `repos/${repo}/actions/jobs/${job}`, '-q', '.run_attempt']);
    const r = exec('gh', ['api', `repos/${repo}/actions/runs/${run}`, '-q', '[.run_attempt, .status] | @tsv']);
    if (j.status !== 0 || r.status !== 0) return false;
    const [attempt, status] = r.stdout.trim().split('\t');
    return Number(attempt) > Number(j.stdout.trim()) && status !== 'completed';
  });
}
