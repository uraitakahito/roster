// たまに落ちる試験（揺れ）を、GitHub Actions の回から見つける（t-q49q）。model を使わない。
// 揺れとは、同じ commit のまま、前の試みで落ちた job が、流し直した試みで通った物。commit を足して通った物は数えない（直したのかもしれない）。
// 見つけた物を台帳に書き、TPM 担当に知らせるのは commands/flaky.ts。ここは GitHub を読んで判じるだけ。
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
  name?: string
  run_attempt?: number
  event?: string
  status?: string
  conclusion?: string | null
  html_url?: string
  created_at?: string
}

/** `GET …/jobs` の 1 行（読む欄だけ）。 */
interface ApiJob {
  name?: string
  conclusion?: string | null
}

/** 揺れの前の側に数える、落ちた job の結び。cancelled（concurrency の取り消し・人が止めた）・startup_failure（設定の誤り）・action_required（承認待ち）は数えない。 */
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

const jobsOf = (exec: Exec, repo: string, path: string): ApiJob[] => api<{ jobs?: ApiJob[] }>(exec, `repos/${repo}/actions/runs/${path}/jobs?per_page=100`).jobs ?? [];
const names = (jobs: ApiJob[], conclusions: Set<string>): Set<string> => new Set(jobs.filter(j => conclusions.has(j.conclusion ?? '')).map(j => j.name ?? '（名無し）'));
const OK = new Set(['success']);

/**
 * 同じ回の流し直し: いちばん新しい試み（n）で通った job のうち、1 つ前の試み（n-1）で落ちた物。
 * その 2 つ前（n-2）でも落ちていた job は数えない（2 度続けて落ちたら本物とみなす決まりと揃える）。
 */
function sameRun(exec: Exec, repo: string, run: ApiRun): string[] {
  const n = run.run_attempt ?? 1;
  if (n < 2 || run.id === undefined) return [];
  const passed = names(jobsOf(exec, repo, `${run.id}/attempts/${n}`), OK);
  const before = [...names(jobsOf(exec, repo, `${run.id}/attempts/${n - 1}`), FAILED)].filter(j => passed.has(j));
  if (before.length === 0 || n < 3) return before;
  const twice = names(jobsOf(exec, repo, `${run.id}/attempts/${n - 2}`), FAILED);
  return before.filter(j => !twice.has(j));
}

/**
 * commit の、終わった回から揺れを探す。
 * - 同じ回の試みを比べる（`run_attempt` が 2 以上の回だけ、試みごとの job を引く。流し直しの無い commit では、回の一覧を 1 度引くだけ）。
 * - main では、同じ workflow の workflow_dispatch の流し直しも比べる（落ちた回の次に作られた回で、同じ名の job が通った）。PR では比べない（PR の別の回は、base の違う merge の commit で流れうる）。
 * - いちばん新しい試み（回）が通っていない workflow は見ない（まだ揺れか本物かが分からない）。
 */
export function lookFlaky(exec: Exec, repo: string, sha: string, where: FlakyWhere): FlakyLook {
  try {
    const all = api<{ workflow_runs?: ApiRun[] }>(exec, `repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`).workflow_runs ?? [];
    const runs = all.filter(r => EVENTS[where].includes(r.event ?? '') && r.status === 'completed');
    const byWorkflow = new Map<string, ApiRun[]>();
    for (const run of runs) byWorkflow.set(run.name ?? '（名無し）', [...(byWorkflow.get(run.name ?? '（名無し）') ?? []), run]);
    const finds: FlakyFind[] = [];
    for (const [workflow, list] of byWorkflow) {
      const sorted = [...list].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
      const last = sorted.at(-1);
      if (last?.id === undefined || last.conclusion !== 'success') continue;
      const again = sameRun(exec, repo, last);
      if (again.length > 0) {
        finds.push({ repo, workflow, jobs: again, sha, runIds: [last.id], failedUrl: `${last.html_url ?? `https://github.com/${repo}/actions/runs/${last.id}`}/attempts/${(last.run_attempt ?? 2) - 1}` });
        continue;
      }
      // 流し直した回の前の、いちばん新しい落ちた回（流し直しを 2 度打って、間に通った回がある時も拾う）。
      const prev = sorted.slice(0, -1).filter(r => FAILED.has(r.conclusion ?? '')).at(-1);
      if (where !== 'main' || last.event !== 'workflow_dispatch' || prev?.id === undefined) continue;
      const passed = names(jobsOf(exec, repo, `${last.id}`), OK);
      // 落ちた回の中で、試みを 2 度続けて落ちた job は数えない（2 度続けて落ちたら本物）。
      const twice = (prev.run_attempt ?? 1) >= 2 ? names(jobsOf(exec, repo, `${prev.id}/attempts/${(prev.run_attempt ?? 2) - 1}`), FAILED) : new Set<string>();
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

/** check の link（`…/actions/runs/<id>/job/<id>`）から、回の id を読む。 */
export function runIdOf(link: string | undefined): number | undefined {
  const m = /\/actions\/runs\/(\d+)/.exec(link ?? '');
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/**
 * 落ちた check の回に、新しい試みが動いているか（流し直した直後の見張りが、前の試みの落ちた check を見て 10 で終えないため）。
 * 読めない時は false（今までどおり「落ちた」で終える）。
 */
export function rerunning(exec: Exec, repo: string, links: (string | undefined)[]): boolean {
  const ids = [...new Set(links.map(runIdOf).filter((id): id is number => id !== undefined))];
  return ids.some((id) => {
    const r = exec('gh', ['api', `repos/${repo}/actions/runs/${id}`, '-q', '.status']);
    return r.status === 0 && ['queued', 'in_progress', 'waiting', 'requested', 'pending'].includes(r.stdout.trim());
  });
}
