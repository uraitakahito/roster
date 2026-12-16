// runner が付かずに取り消された job（GitHub の側の容量不足）を見分けて、その job だけを流し直す（AI-79）。model を使わない。
// GitHub は、hosted の runner を取れない job を、15 分ほど待たせた後に取り消す（step 0・runner の名が空）。試験の揺れでなく外の障害なので、
// 見張り（roster watch pr・main・tag と roster ship）が、メンバーの手を待たずに 2 度まで流し直す。台帳に書くのは commands/watch.ts。
// ここは GitHub を読んで判じ、流し直しを打つだけ。
import { NOT_ACQUIRED } from './cancelled.ts';
import type { Exec } from './exec.ts';
import { jobRefOf } from './flaky.ts';
import type { Named } from './watch.ts';

export { NOT_ACQUIRED };

/** 命令が流し直す回数の上限（Product Manager の決定。AI-79 の confirm-1）。初めの試みと合わせて、1 続きの中で runner の付かない試みが 3 つになったら流し直さない（EPISODE_GAP_MS）。 */
export const RESCUE_LIMIT = 2;

/**
 * 付かない取り消しの 1 続きを切る間（AI-80）。前の試みが終わってから次の試みが作られるまでが、これを越えたら、別の続きとみなす。
 * 「2 度まで」は、1 続き（容量不足が続く間に、見張りが続けて流し直す）の中で数える（AI-79 の confirm-1 の「45 分ほど待ってから落ちと出る」）。
 * 見張りは取り消しを見てから 1 分ほどの内に流し直し、20 で終えた見張りもすぐ打ち直されるので、続きの中の間はこれより短い。時間を空けた打ち直しは数え直す。
 */
export const EPISODE_GAP_MS = 30 * 60_000;

/** runner が付かずに取り消された job 1 つ。 */
export interface Stranded {
  repo: string
  run: number
  job: number
  /** job の名（cli など）。 */
  name: string
  /** 回の workflow の名。 */
  workflow: string
  /** 回の head の commit。 */
  sha: string
  /** 取り消された試みの番号。 */
  attempt: number
  /** 試みの番号つきの、回の URL。 */
  url: string
  /** この job が runner の付かないまま取り消された試みの数（今の試みも入れる。今の 1 続きの中だけ。EPISODE_GAP_MS）。 */
  stranded: number
}

/**
 * 見分けた結果。
 * - none: 落ちた物の中に、runner の付かない取り消しで説明できない物がある（本当の落ち・人の取り消し・読めない）。今までどおり落ちたで終える。
 * - stranded: 落ちた物は、みな runner の付かない取り消し。
 */
export type StrandLook = { state: 'none' } | { state: 'stranded', jobs: Stranded[] };

/** `GET …/actions/jobs/{id}`・`…/jobs` の 1 行（読む欄だけ）。 */
interface ApiJob {
  id?: number
  name?: string
  run_id?: number
  run_attempt?: number
  status?: string
  conclusion?: string | null
  runner_name?: string | null
  steps?: unknown[]
  head_sha?: string
  workflow_name?: string
  created_at?: string | null
  completed_at?: string | null
}

/** `GET …/actions/runs/{id}` の読む欄。 */
interface ApiRun {
  id?: number
  name?: string
  run_attempt?: number
  status?: string
  html_url?: string
  head_sha?: string
}

/** 落ちたとみなさない job の結び。 */
const FINE = new Set(['success', 'skipped', 'neutral']);

function api<T>(exec: Exec, path: string): T | undefined {
  const r = exec('gh', ['api', path]);
  if (r.status !== 0) return undefined;
  try {
    return JSON.parse(r.stdout) as T;
  }
  catch {
    return undefined;
  }
}

/** 回の URL（`…/actions/runs/<id>`・`…/attempts/<n>` の付いた物も）から、回の id を読む。 */
export function runIdOf(url: string | undefined): number | undefined {
  const m = /\/actions\/runs\/(\d+)(?:\/attempts\/\d+)?\/?$/.exec(url ?? '');
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/**
 * job が runner の付かないまま取り消されたか。主の条件は annotation の字（人が待ちの間に止めた job も runner 無し・step 0 になるが、この字は付かない）。
 * 結びが cancelled・runner の名が空・step が 0 も添えて見る。annotation を読めなければ、当たらないとみなす（流し直さない）。
 */
function strandedJob(exec: Exec, repo: string, job: ApiJob): boolean {
  return strandedState(exec, repo, job) === 'yes';
}

/** strandedJob の 3 つの答え: yes（付かない取り消し）・no（そうでない）・unread（取り消しの形だが、annotation を読めない）。 */
function strandedState(exec: Exec, repo: string, job: ApiJob): 'yes' | 'no' | 'unread' {
  if (job.id === undefined || job.conclusion !== 'cancelled') return 'no';
  if ((job.runner_name ?? '') !== '' || (job.steps ?? []).length > 0) return 'no';
  const notes = api<{ message?: string }[]>(exec, `repos/${repo}/check-runs/${job.id}/annotations`);
  if (!Array.isArray(notes)) return 'unread';
  return notes.some(n => (n.message ?? '').includes(NOT_ACQUIRED)) ? 'yes' : 'no';
}

/** 時刻の字を ms にする。読めなければ undefined。 */
function timeOf(s: string | null | undefined): number | undefined {
  const t = Date.parse(s ?? '');
  return Number.isNaN(t) ? undefined : t;
}

/** before から after までが EPISODE_GAP_MS を越えたか。時刻が読めなければ越えていないとみなす（流し直しが増える方へ倒さない）。 */
function apart(before: number | undefined, after: number | undefined): boolean {
  return before !== undefined && after !== undefined && after - before > EPISODE_GAP_MS;
}

/**
 * runner の付かないまま取り消された今の job（試み last）から、前の試みへたどり、今の 1 続きの中で取り消された数を数える（AI-80）。
 * - 今の試みが EPISODE_GAP_MS より前に終わっていたら（誰も続けて流し直していない）、今の試みを新しい続きの初めとして 1。
 * - 試みと前の試みの間（前の終わりから次の作りまで）が EPISODE_GAP_MS を越えたら、そこで止める。前の試みは、この続きを起こした取り消しなので数えてから止める。
 * - 前の試みのこの job が、付かない取り消しでない（本当の落ち・人の取り消し・通った）か、試みに無ければ、数えずに止める（続きの切れ目。メンバーの手の流し直しは別に数える。review-1 の指摘 1）。
 * - 前の試み（その一覧か、その job の annotation）を読めない（GitHub が一時応えない）時は、付かない取り消しとして数えてたどり続ける。時刻も無いとみなし、その次の 1 度は間を測らない（流し直しが増える方へ倒さない。review-2 の指摘 1）。
 * - 止めた所より前の試みは GitHub に聞かない。時刻は job の created_at（流し直しで作られた時）と completed_at（取り消された時）。
 */
function strandedCount(exec: Exec, repo: string, current: ApiJob, run: number, name: string, last: number, now: Date): number {
  if (apart(timeOf(current.completed_at), now.getTime())) return 1;
  let count = 1;
  // 間を測る後ろの側の試み。読めない試みを越えた直後は undefined（間を測らない）。
  let next: ApiJob | undefined = current;
  for (let k = last - 1; k >= 1; k--) {
    const jobs = api<{ jobs?: ApiJob[] }>(exec, `repos/${repo}/actions/runs/${run}/attempts/${k}/jobs?per_page=100`)?.jobs;
    const prev = jobs?.find(j => j.name === name);
    const state = jobs === undefined ? 'unread' : prev === undefined ? 'no' : strandedState(exec, repo, prev);
    if (state === 'no') break;
    count++;
    if (state === 'unread' || prev === undefined) {
      next = undefined;
      continue;
    }
    if (next !== undefined && apart(timeOf(prev.completed_at), timeOf(next.created_at))) break;
    next = prev;
  }
  return count;
}

/** 見分けた job（runner の付かない取り消しと分かった物）を、流し直しの数えつきの形にする。回を読めなければ undefined。 */
function describe(exec: Exec, repo: string, job: ApiJob, now: Date): Stranded | undefined {
  if (job.id === undefined || job.run_id === undefined) return undefined;
  const run = api<ApiRun>(exec, `repos/${repo}/actions/runs/${job.run_id}`);
  if (run === undefined) return undefined;
  const attempt = job.run_attempt ?? run.run_attempt ?? 1;
  const name = job.name ?? '（名無し）';
  return {
    repo,
    run: job.run_id,
    job: job.id,
    name,
    workflow: job.workflow_name ?? run.name ?? '（名無し）',
    sha: job.head_sha ?? run.head_sha ?? '',
    attempt,
    url: `${run.html_url ?? `https://github.com/${repo}/actions/runs/${job.run_id}`}/attempts/${attempt}`,
    stranded: strandedCount(exec, repo, job, job.run_id, name, attempt, now),
  };
}

/**
 * 落ちた物（見張りの Named）が、みな runner の付かない取り消しかを見る。
 * - PR の check は、link の job の id で job を読む（取り消しの印の無い check は、本当の落ちとみなす）。
 * - main・tag の workflow は、回の URL から、いちばん新しい試みの job を引き、落ちた job がみな runner の付かない取り消しかを見る。
 * - 取り消しの訳を GitHub から読めなかった回（doubt が unread）は脇に置き、残りだけで見る（後の回に替わっただけかもしれない回が 1 度読めないだけで、流し直しを止めない。流し直した後の見回りで、また読む）。
 * 1 つでも説明できない落ちがあれば none（本当の落ちを、流し直しで 15 分遅らせない）。
 * now は、流し直しの数の 1 続きを切るのに使う（EPISODE_GAP_MS）。
 */
export function lookStranded(exec: Exec, repo: string, all: Named[], now: Date): StrandLook {
  const failed = all.filter(f => f.doubt !== 'unread');
  if (failed.length === 0) return { state: 'none' };
  // GitHub を読む前に、印と字だけで分かる本当の落ち（取り消しの印の無い check・回も job も読めない URL）を外す。
  // 上限で切れた・人が止めた・訳を決められない取り消し（見張りが annotation を読んで印を付けた物）も、流し直さない。
  if (failed.some(f => f.cut !== undefined || f.stopped === true || f.doubt !== undefined || (jobRefOf(f.url) !== undefined && f.cancelled !== true) || (jobRefOf(f.url) === undefined && runIdOf(f.url) === undefined))) return { state: 'none' };
  const found: Stranded[] = [];
  for (const f of failed) {
    const ref = jobRefOf(f.url);
    if (ref !== undefined) {
      if (f.cancelled !== true) return { state: 'none' };
      const job = api<ApiJob>(exec, `repos/${repo}/actions/jobs/${ref.job}`);
      if (job === undefined || !strandedJob(exec, repo, job)) return { state: 'none' };
      const s = describe(exec, repo, job, now);
      if (s === undefined) return { state: 'none' };
      found.push(s);
      continue;
    }
    const run = runIdOf(f.url);
    if (run === undefined) return { state: 'none' };
    const jobs = api<{ jobs?: ApiJob[] }>(exec, `repos/${repo}/actions/runs/${run}/jobs?per_page=100`)?.jobs ?? [];
    const bad = jobs.filter(j => j.status === 'completed' && !FINE.has(j.conclusion ?? ''));
    if (bad.length === 0) return { state: 'none' };
    for (const job of bad) {
      if (!strandedJob(exec, repo, job)) return { state: 'none' };
      const s = describe(exec, repo, job, now);
      if (s === undefined) return { state: 'none' };
      found.push(s);
    }
  }
  return { state: 'stranded', jobs: found };
}

/**
 * 流し直しの結果。
 * - rerun: 流し直した。
 * - busy: 回が終わっていない（ほかの見張りか人が流し直した）・回を読めない（GitHub が一時応えない）。流し直さずに待ち、次の回で見直す。
 * - refused: GitHub が流し直しを断った（訳は message）。
 */
export type RerunResult = { state: 'rerun' } | { state: 'busy' } | { state: 'refused', message: string };

/**
 * 回が今動いているか（ほかの見張りか人が流し直した・回がまだ終わりきっていない）。読めなければ undefined。
 * 終わった新しい試みが在るだけ（ほかの job だけを流し直した）なら動いていないとみなす（待ち続けない）。
 */
function busy(exec: Exec, s: Pick<Stranded, 'repo' | 'run'>): boolean | undefined {
  const run = api<ApiRun>(exec, `repos/${s.repo}/actions/runs/${s.run}`);
  if (run === undefined) return undefined;
  return run.status !== 'completed';
}

/**
 * 回が終わっていて、ほかが流し直していなければ、回の落ちた job を流し直す（`gh run rerun <回> --failed`。頼る job も GitHub が流す）。
 * 落ちた job がみな runner の付かない取り消しと分かった回だけを渡す。1 つの回に取り消しが 2 つあっても、1 度で同じ試みにまとめて流す
 * （job ごとに --job で流すと、1 つ目で回が動き、2 つ目は次の試みに持ち越されて annotation が写らず、見分けられなくなる。review-2 の指摘 2）。
 */
export function rerunStranded(exec: Exec, s: Pick<Stranded, 'repo' | 'run'>): RerunResult {
  if (busy(exec, s) !== false) return { state: 'busy' };
  const r = exec('gh', ['run', 'rerun', String(s.run), '--failed', '--repo', s.repo]);
  if (r.status === 0) return { state: 'rerun' };
  // 断られた間に、ほかの見張りが流し直していれば待ちに回す。
  if (busy(exec, s) === true) return { state: 'busy' };
  return { state: 'refused', message: r.stderr.trim().split('\n').at(-1) ?? `gh が終了コード ${r.status} で終わった` };
}
