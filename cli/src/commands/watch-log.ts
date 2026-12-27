// roster watch log: 落ちた PR の check・main の workflow の job ごとに、落ちた step と、誤りの所までの log の終わりの N 行だけを出す（読むだけ。t-pb7b）。
// subagent（agent type ship-reader。Haiku）が、落ちた所を読むのに使う。Claude Code は長い Bash の出力を file に逃がして頭の 2KB ほどしか渡さないので、
// 命令の側で誤りの行の辺りを切り出し、行と全体の長さにも上限を置く。何も変えない（流し直さない・merge しない）。
// log は job ごとの API（repos/<repo>/actions/jobs/<id>/logs）で取る: 回のほかの job が走っていても、終わった job なら読め、
// 時間切れ・取り消しで止まった step の log も入る（gh run view --log-failed は、回が終わるまで出さず、結びが failure の step しか出さない）。
// job の log の終わりには後片付けの step が並ぶので、初めの ##[error] の行までを見て、その終わりの N 行を出す。
import { cutText, whyJob, whyRun } from '../cancelled.ts';
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { lookChecks, parsePr, type PrRef } from '../watch.ts';

/** 既定の行の数と上限。 */
export const LOG_LINES = 60;
const MAX_LINES = 300;
/** 1 度に読む job の数の上限（subagent の文脈を小さく保つ）。 */
const MAX_JOBS = 5;
/** 1 行の字の上限と、出力の全体の字の上限（Claude Code の Bash の出力の上限 約 3 万字より小さく）。 */
const MAX_LINE_CHARS = 300;
const MAX_TOTAL_CHARS = 20_000;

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
  conclusion?: string | null
  steps?: { name?: string, conclusion?: string | null }[]
}

/** `gh run list --json …` の 1 行（読む欄だけ）。 */
interface RunRow {
  databaseId?: number
  workflowName?: string
  createdAt?: string
  event?: string
  status?: string
  conclusion?: string
}

const JOB_LINK = /\/actions\/runs\/\d+\/job\/(\d+)/;
/** step・job が落ちた（止まった）結び。 */
const STOPPED = new Set(['failure', 'timed_out', 'cancelled', 'startup_failure']);
/** main の回のうち、読む落ちた回の結び。取り消された回は、roster watch main と同じ分け方（cancelled.ts）で、後の回に替わった物のほかを読む。 */
const RUN_FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
// eslint-disable-next-line no-control-regex -- 端末の色の字（ESC [ … m）を落とすため
const ANSI = /\u001B\[[0-9;?]*[A-Za-z]/g;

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
  return look.failed.map(f => ({ name: f.name, ...(f.url === undefined ? {} : { url: f.url }), ...jobIdOf(f.url) }));
}

/** job の URL から読んだ id（Actions の job の URL でなければ空）。 */
function jobIdOf(url: string | undefined): { id?: number } {
  const id = JOB_LINK.exec(url ?? '')?.[1];
  return id === undefined ? {} : { id: Number(id) };
}

/** 取り消された job の訳の行（取り消しでなければ空）。結びの cancelled だけでは、時間の上限で切れたのか、後の回に替わったのかが分からない。 */
function cancelLine(ctx: Context, repo: string, id: number, conclusion: string | null | undefined): string[] {
  if (conclusion !== 'cancelled') return [];
  const why = whyJob(ctx.exec, repo, id);
  switch (why.state) {
    case 'timeout': return [`取り消しの訳: ${cutText(why.limit)}`];
    case 'stopped': return ['取り消しの訳: 人が止めた'];
    case 'replaced': return ['取り消しの訳: 後の回に替わった'];
    case 'stranded': return ['取り消しの訳: runner が付かなかった'];
    case 'unknown': return ['取り消しの訳: 決められない（annotation に訳の字が無い。時間の上限で切れたのかもしれない）'];
    case 'unread': return [`取り消しの訳: 読めない（${why.stderr.trim().split('\n').at(-1) ?? ''}）`];
  }
}

/**
 * merge の commit で main に動いた workflow の、落ちた job。回の選び方は roster watch main（judgeRuns）と同じ:
 * PR の回（pull_request・pull_request_target）を外し、workflow ごとにいちばん新しい回だけを見る（流し直して通った workflow の、前の落ちた回は読まない）。
 */
function failedMainJobs(ctx: Context, pr: PrRef): FailedJob[] {
  const view = json<{ state?: string, mergeCommit?: { oid?: string } | null }>(ctx, ['pr', 'view', pr.url, '--json', 'state,mergeCommit'], 'PR ');
  const sha = view.mergeCommit?.oid;
  if (view.state !== 'MERGED' || sha === undefined) throw new TpmError(`PR はまだ merge されていません（state: ${view.state ?? '?'}）。PR の check を読むなら pr を付ける`);
  const runs = json<RunRow[]>(ctx, ['run', 'list', '--repo', pr.repo, '--commit', sha, '--limit', '100', '--json', 'databaseId,workflowName,createdAt,event,status,conclusion'], 'main の回');
  const latest = new Map<string, RunRow>();
  for (const run of runs) {
    if (run.event === 'pull_request' || run.event === 'pull_request_target') continue;
    const name = run.workflowName ?? '（名無し）';
    const seen = latest.get(name);
    if (seen === undefined || (run.createdAt ?? '') > (seen.createdAt ?? '')) latest.set(name, run);
  }
  const jobs: FailedJob[] = [];
  for (const run of latest.values()) {
    if (run.status !== 'completed' || run.databaseId === undefined) continue;
    const why = run.conclusion === 'cancelled' ? whyRun(ctx.exec, pr.repo, run.databaseId) : undefined;
    if (why === undefined ? !RUN_FAILED.has(run.conclusion ?? '') : why.state === 'replaced') continue;
    // 時間の上限で切れた job を先に読む（読む数に上限が在るので、巻き込まれた job の後ろに隠さない）。
    if (why?.state === 'timeout') {
      jobs.push(...why.jobs.map(j => ({ name: j.name, ...jobIdOf(j.url), ...(j.url === undefined ? {} : { url: j.url }) })));
    }
    const detail = json<{ jobs?: { databaseId?: number, name?: string, conclusion?: string, url?: string }[] }>(ctx, ['run', 'view', String(run.databaseId), '--repo', pr.repo, '--json', 'jobs'], '回の job');
    for (const j of detail.jobs ?? []) {
      if (j.databaseId === undefined || !STOPPED.has(j.conclusion ?? '') || jobs.some(seen => seen.id === j.databaseId)) continue;
      jobs.push({ name: j.name ?? '（名無し）', id: j.databaseId, ...(j.url === undefined ? {} : { url: j.url }) });
    }
  }
  return jobs;
}

/** log の 1 行から、BOM・端末の色の字・時刻の頭を落とし、長すぎる行を切る。 */
export function bareLine(line: string): string {
  const bare = line.replace(ANSI, '').replace(/^\uFEFF/, '').replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, '');
  return bare.length > MAX_LINE_CHARS ? `${bare.slice(0, MAX_LINE_CHARS)}…（${bare.length} 字）` : bare;
}

/** job の log から、初めの ##[error] の行まで（無ければ全体）の、終わりの N 行を選ぶ。 */
export function errorTail(log: string, lines: number): { picked: string[], total: number, cut: boolean } {
  const all = log.split('\n').map(bareLine).filter(l => l.trim() !== '');
  const first = all.findIndex(l => l.startsWith('##[error]'));
  const upto = first === -1 ? all : all.slice(0, first + 1);
  return { picked: upto.slice(-lines), total: upto.length, cut: first !== -1 };
}

/** job 1 つの段: 結び・落ちた step・誤りの所までの log の終わりの N 行。 */
function jobSection(ctx: Context, repo: string, job: FailedJob, lines: number): string[] {
  const head = `== ${job.name}${job.url === undefined ? '' : `（${job.url}）`}（job ${job.id ?? '-'}）`;
  if (job.id === undefined) return [head, 'GitHub Actions の job でないので、log は読めない（check の URL を開く）'];
  const view = json<JobView>(ctx, ['api', `repos/${repo}/actions/jobs/${job.id}`], 'job ');
  const steps = view.steps ?? [];
  const failedStep = steps.find(s => STOPPED.has(s.conclusion ?? ''));
  const stepLine = steps.length === 0
    ? 'step 無し（step が 1 つも動いていない。runner が取れない・始まる前の取り消しの形）'
    : `落ちた step: ${failedStep === undefined ? '（見つからない）' : `${failedStep.name ?? '（名無し）'}（${failedStep.conclusion ?? '?'}）`}`;
  const out = [head, [`結び: ${view.conclusion ?? '?'} ／ ${stepLine}`, ...cancelLine(ctx, repo, job.id, view.conclusion)].join(' ／ ')];
  if (steps.length === 0) return [...out, '（log 無し）'];
  const r = ctx.exec('gh', ['api', `repos/${repo}/actions/jobs/${job.id}/logs`, '--allow-escape-sequences']);
  if (r.status !== 0) return [...out, `（log を読めない: ${r.stderr.trim().split('\n').at(-1) ?? ''}）`];
  const { picked, total, cut } = errorTail(r.stdout, lines);
  if (picked.length === 0) return [...out, '（log が空）'];
  const note = `（log の${cut ? '初めの ##[error] まで' : '全体'} ${total} 行のうち、終わりの ${picked.length} 行）`;
  return [...out, note, ...picked];
}

/**
 * PR が merge 済みか。pr の側で落ちた job が無い時に、main を付け忘れたと気づける字を足すためだけに読む（t-7ts3。台帳 #2636）。
 * 助けの字なので、gh が落ちる・JSON でない時は merge 済みでないと見て、元の答えを誤りに変えない。
 */
function isMerged(ctx: Context, pr: PrRef): boolean {
  const r = ctx.exec('gh', ['pr', 'view', pr.url, '--json', 'state']);
  if (r.status !== 0) return false;
  try {
    return (JSON.parse(r.stdout) as { state?: string }).state === 'MERGED';
  }
  catch {
    return false;
  }
}

/** 落ちた job ごとに、落ちた step と、誤りの所までの log の終わりの N 行を出す。 */
export function watchLog(ctx: Context, url: string, options: { side?: LogSide, job?: number, lines?: number } = {}): string[] {
  const pr = parsePr(url);
  if (pr === undefined) throw new TpmError(`PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）を書いてください: ${url}`);
  const lines = options.lines ?? LOG_LINES;
  if (!Number.isInteger(lines) || lines < 1 || lines > MAX_LINES) throw new TpmError(`--lines は 1 から ${MAX_LINES} までの数にしてください`);
  if (options.job !== undefined && (!Number.isInteger(options.job) || options.job < 1)) throw new TpmError('--job は job の id（数）にしてください');
  const side = options.side ?? 'pr';
  const found = side === 'pr' ? failedChecks(ctx, pr) : failedMainJobs(ctx, pr);
  const jobs = options.job === undefined ? found : found.filter(j => j.id === options.job);
  if (jobs.length === 0) {
    if (options.job !== undefined) return [`job ${options.job} は、落ちた job の中に無い（${side}）`];
    return [side === 'pr' && isMerged(ctx, pr) ? '落ちた job は無い（pr。PR は merge 済み。merge の後の main の workflow の落ちなら main を付けて読む）' : `落ちた job は無い（${side}）`];
  }
  const shown = jobs.slice(0, MAX_JOBS);
  const rest = jobs.slice(MAX_JOBS);
  const out = [
    `落ちた job ${jobs.length} つ（${side}。誤りの所までの終わりの ${lines} 行ずつ${rest.length === 0 ? '' : `。初めの ${MAX_JOBS} つだけ`}）`,
    ...rest.map(j => `読まなかった job: ${j.name}（job ${j.id ?? '-'}。--job ${j.id ?? '<id>'} で読む）`),
  ];
  for (const job of shown) {
    const section = fitSection(jobSection(ctx, pr.repo, job, lines), MAX_TOTAL_CHARS - out.join('\n').length - 1);
    if (section === undefined) {
      out.push(`（出力が ${MAX_TOTAL_CHARS} 字に達したので、ここで止めた。残りは --job <id> で読む）`);
      break;
    }
    out.push(...section);
  }
  return out;
}

/** job の段の頭の行の数（== 名・結び・log の行の数の注）。log の行は、その後ろ。 */
const SECTION_HEAD = 3;

/**
 * job の段を、残りの字の数に収める。収まらなければ、誤りの行がある終わりを残し、log の行を頭の方から削る（削った数を注に足す）。
 * 頭の行だけでも収まらなければ undefined。
 */
export function fitSection(section: string[], budget: number): string[] | undefined {
  const size = (rows: string[]): number => rows.join('\n').length;
  if (size(section) <= budget) return section;
  const head = section.slice(0, SECTION_HEAD);
  const log = section.slice(SECTION_HEAD);
  const note = (dropped: number): string => `（出力の上限 ${MAX_TOTAL_CHARS} 字に収めるため、log の頭の ${dropped} 行を削った）`;
  for (let dropped = 1; dropped <= log.length; dropped++) {
    const rows = [...head, note(dropped), ...log.slice(dropped)];
    if (size(rows) <= budget) return rows;
  }
  return undefined;
}
