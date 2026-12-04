// roster watch log: 落ちた PR の check・main の workflow の job ごとに、落ちた step と log の終わりの N 行だけを出す（読むだけ。t-pb7b）。
// 手伝い ship-reader（Haiku）が、落ちた所を読むのに使う。Claude Code は長い Bash の出力を file に逃がして頭の 2KB ほどしか渡さないが、
// 誤りの行は log の終わりにあるので、命令の側で終わりを切り出して渡す。何も変えない（流し直さない・merge しない）。
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { lookChecks, parsePr, type PrRef } from '../watch.ts';

/** 既定の行の数と上限。 */
export const LOG_LINES = 60;
const MAX_LINES = 300;
/** 1 度に読む job の数の上限（手伝いの文脈を小さく保つ）。 */
const MAX_JOBS = 5;

/** 読む側（PR の check か、merge の後の main の workflow か）。 */
export type LogSide = 'pr' | 'main';

/** 落ちた job 1 つ。 */
interface FailedJob {
  /** check か job の名。 */
  name: string
  /** job の id（Actions の job の時だけ）。 */
  id?: number
  url?: string
}

/** `gh api repos/<repo>/actions/jobs/<id>` の答え（読む欄だけ）。 */
interface JobView {
  name?: string
  conclusion?: string | null
  html_url?: string
  steps?: { name?: string, conclusion?: string | null }[]
}

const JOB_LINK = /\/actions\/runs\/\d+\/job\/(\d+)/;
const FAILED_CONCLUSIONS = new Set(['failure', 'timed_out', 'cancelled', 'startup_failure']);

function json<T>(ctx: Context, args: string[], what: string): T {
  const r = ctx.exec('gh', args);
  if (r.status !== 0) throw new TpmError(`${what}を gh で読めません: ${r.stderr.trim().split('\n').at(-1) ?? ''}`);
  try {
    return JSON.parse(r.stdout) as T;
  }
  catch {
    throw new TpmError(`${what}を gh で読めません（JSON でない）`);
  }
}

/** PR の今の head の、落ちた（取り消しも）check。Actions の job なら id も。 */
function failedChecks(ctx: Context, pr: PrRef): FailedJob[] {
  const look = lookChecks(ctx.exec, pr);
  if (look.state === 'invalid' || look.state === 'unreachable') throw new TpmError(`PR の check を読めません: ${look.message}`);
  if (look.state !== 'failed') return [];
  return look.failed.map((f) => {
    const id = f.url === undefined ? undefined : JOB_LINK.exec(f.url)?.[1];
    return { name: f.name, ...(f.url === undefined ? {} : { url: f.url }), ...(id === undefined ? {} : { id: Number(id) }) };
  });
}

/** merge の commit で main に動いた workflow の、落ちた job。 */
function failedMainJobs(ctx: Context, pr: PrRef): FailedJob[] {
  const view = json<{ state?: string, mergeCommit?: { oid?: string } | null }>(ctx, ['pr', 'view', pr.url, '--json', 'state,mergeCommit'], 'PR ');
  const sha = view.mergeCommit?.oid;
  if (view.state !== 'MERGED' || sha === undefined) throw new TpmError(`PR はまだ merge されていません（state: ${view.state ?? '?'}）。PR の check を読むなら pr を付ける`);
  const runs = json<{ databaseId?: number, event?: string, conclusion?: string }[]>(ctx, ['run', 'list', '--repo', pr.repo, '--commit', sha, '--limit', '100', '--json', 'databaseId,event,conclusion'], 'main の回');
  const jobs: FailedJob[] = [];
  for (const run of runs) {
    if (run.event === 'pull_request' || run.databaseId === undefined || !FAILED_CONCLUSIONS.has(run.conclusion ?? '') || run.conclusion === 'cancelled') continue;
    const detail = json<{ jobs?: { databaseId?: number, name?: string, conclusion?: string, url?: string }[] }>(ctx, ['run', 'view', String(run.databaseId), '--repo', pr.repo, '--json', 'jobs'], '回の job');
    for (const j of detail.jobs ?? []) {
      if (j.databaseId === undefined || !FAILED_CONCLUSIONS.has(j.conclusion ?? '')) continue;
      jobs.push({ name: j.name ?? '（名無し）', id: j.databaseId, ...(j.url === undefined ? {} : { url: j.url }) });
    }
  }
  return jobs;
}

/** gh の log の行から、job と step の名と時刻の頭を落とす（`<job>\t<step>\t<時刻> <字>` → `<字>`）。 */
export function bareLine(line: string): string {
  const fields = line.split('\t');
  const rest = fields.length >= 3 ? fields.slice(2).join('\t') : line;
  return rest.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '');
}

/** job 1 つの段: 結び・落ちた step・log の終わりの N 行。 */
function jobSection(ctx: Context, repo: string, job: FailedJob, lines: number): string[] {
  const head = `== ${job.name}${job.url === undefined ? '' : `（${job.url}）`}`;
  if (job.id === undefined) return [head, 'GitHub Actions の job でないので、log は読めない（check の URL を開く）'];
  const view = json<JobView>(ctx, ['api', `repos/${repo}/actions/jobs/${job.id}`], 'job ');
  const steps = view.steps ?? [];
  const failedStep = steps.find(s => FAILED_CONCLUSIONS.has(s.conclusion ?? ''));
  const stepLine = steps.length === 0
    ? 'step 無し（step が 1 つも動いていない。runner が取れない・始まる前の取り消しの形）'
    : `落ちた step: ${failedStep?.name ?? '（見つからない）'}`;
  const out = [head, `結び: ${view.conclusion ?? '?'} ／ ${stepLine}`];
  if (steps.length === 0) return [...out, '（log 無し）'];
  const r = ctx.exec('gh', ['run', 'view', '--repo', repo, '--job', String(job.id), '--log-failed']);
  if (r.status !== 0) return [...out, `（log を読めない: ${r.stderr.trim().split('\n').at(-1) ?? ''}）`];
  const all = r.stdout.split('\n').filter(l => l.trim() !== '').map(bareLine);
  if (all.length === 0) return [...out, '（落ちた step の log が空）'];
  return [...out, ...(all.length > lines ? [`（log ${all.length} 行のうち、終わりの ${lines} 行）`] : []), ...all.slice(-lines)];
}

/** 落ちた job ごとに、落ちた step と log の終わりの N 行を出す。 */
export function watchLog(ctx: Context, url: string, options: { side?: LogSide, job?: number, lines?: number } = {}): string[] {
  const pr = parsePr(url);
  if (pr === undefined) throw new TpmError(`PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）を書いてください: ${url}`);
  const lines = options.lines ?? LOG_LINES;
  if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LINES) throw new TpmError(`--lines は 1 から ${MAX_LINES} までの数にしてください`);
  const side = options.side ?? 'pr';
  const found = side === 'pr' ? failedChecks(ctx, pr) : failedMainJobs(ctx, pr);
  const jobs = options.job === undefined ? found : found.filter(j => j.id === options.job);
  if (jobs.length === 0) return [options.job === undefined ? `落ちた job は無い（${side}）` : `job ${options.job} は、落ちた job の中に無い（${side}）`];
  const shown = jobs.slice(0, MAX_JOBS);
  return [
    `落ちた job ${jobs.length} つ（${side}。終わりの ${lines} 行ずつ${jobs.length > MAX_JOBS ? `。初めの ${MAX_JOBS} つだけ。ほかは --job <id> で` : ''}）`,
    ...shown.flatMap(j => jobSection(ctx, pr.repo, j, lines)),
  ];
}
