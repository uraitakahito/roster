import { describe, expect, test } from 'vitest';
import { WATCH_EXIT, watchMain, watchPr, watchTag } from '../src/commands/watch.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { FLAKY_TAG, readIncidents } from '../src/incidents.ts';
import { lookStranded, NOT_ACQUIRED, rerunStranded, runIdOf, type Stranded } from '../src/rescue.ts';
import { BRIEF, world, type World } from './helpers.ts';

const REPO = 'o/r';
const PR = 'https://github.com/o/r/pull/7';
const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const text = (s: string): ExecResult => ({ status: 0, stdout: `${s}\n`, stderr: '' });
const NG: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
const LINK = 'https://github.com/o/r/actions/runs/42/job/7';
const RUN_URL = 'https://github.com/o/r/actions/runs/42';

/** runner の付かない取り消しの job（runner の名が空・step 0）。 */
const strandedJob = (id: number, attempt: number, more: Record<string, unknown> = {}) => ({ id, name: 'cli', run_id: 42, run_attempt: attempt, status: 'completed', conclusion: 'cancelled', runner_name: '', steps: [], head_sha: 'abc1234def', workflow_name: 'ci', ...more });
const doneJob = (id: number, name: string, conclusion: string) => ({ id, name, run_id: 42, run_attempt: 1, status: 'completed', conclusion, runner_name: 'GitHub Actions 1', steps: [{}], head_sha: 'abc1234def', workflow_name: 'ci' });
const NOTE_STRANDED = ok([{ annotation_level: 'failure', message: `The job ${NOT_ACQUIRED} of type hosted even after multiple attempts` }, { annotation_level: 'notice', message: 'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.' }]);
const NOTE_NONE = ok([]);
const runJson = (attempt: number, status = 'completed') => ok({ id: 42, name: 'ci', run_attempt: attempt, status, html_url: RUN_URL, head_sha: 'abc1234def' });

/** 命令の字（gh を抜いた引数を空白で並べた物）ごとの答えの並び。聞かれるたびに 1 つ進む（最後の答えは、くり返す）。無い字は fallback か誤り。 */
function scripted(answers: Record<string, ExecResult[]>, fallback?: Exec): { exec: Exec, asked: string[] } {
  const asked: string[] = [];
  const exec: Exec = (cmd, args, options) => {
    const line = args.join(' ');
    asked.push(`${cmd} ${line}`);
    const list = answers[line];
    if (list !== undefined) return (list.length > 1 ? list.shift() : list[0]) as ExecResult;
    if (fallback !== undefined) return fallback(cmd, args, options);
    throw new Error(`思わぬ命令: ${cmd} ${line}`);
  };
  return { exec, asked };
}

/** 試み 1〜n の cli の job（どれも runner の付かない取り消し）と、その annotation の答え。job の id は 7・8・9…。 */
function attempts(n: number): Record<string, ExecResult[]> {
  const out: Record<string, ExecResult[]> = {};
  for (let k = 1; k <= n; k++) {
    out[`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`] = [ok({ jobs: [doneJob(1, 'test', 'success'), strandedJob(6 + k, k)] })];
    out[`api repos/o/r/check-runs/${6 + k}/annotations`] = [NOTE_STRANDED];
  }
  return out;
}

describe('runner の付かない取り消しを見分ける（lookStranded）', () => {
  test('PR の取り消しの check で、job が runner 無し・step 0・annotation あり → 当たる。数は試みから数える', () => {
    const f = scripted({ ...attempts(1), 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/actions/runs/42': [runJson(1)] });
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }])).toEqual({ state: 'stranded', jobs: [{ repo: REPO, run: 42, job: 7, name: 'cli', workflow: 'ci', sha: 'abc1234def', attempt: 1, url: `${RUN_URL}/attempts/1`, stranded: 1 }] });
  });

  test('待ちの間に人が止めた job（annotation 無し）は当たらない', () => {
    const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/check-runs/7/annotations': [NOTE_NONE] });
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }])).toEqual({ state: 'none' });
  });

  test('annotation を読めない・step のある取り消し・runner の付いた取り消しは当たらない', () => {
    const unread = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/check-runs/7/annotations': [NG] });
    expect(lookStranded(unread.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }]).state).toBe('none');
    for (const more of [{ steps: [{ name: 'Set up job' }] }, { runner_name: 'GitHub Actions 3' }]) {
      const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1, more))] });
      expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }]).state).toBe('none');
    }
  });

  test('本当の落ち（取り消しでない check）が 1 つでもあれば、GitHub を読まずに当たらない', () => {
    const f = scripted({});
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }, { name: 'test', url: 'https://github.com/o/r/actions/runs/42/job/1' }]).state).toBe('none');
    expect(lookStranded(f.exec, REPO, [{ name: 'c4', url: 'https://x/4', cancelled: true }]).state).toBe('none');
    expect(f.asked).toEqual([]);
  });

  test('main・tag の回（URL だけ）は、回の job を引き、落ちた job がみな runner の付かない取り消しなら当たる', () => {
    const base = { ...attempts(2), 'api repos/o/r/actions/runs/42': [runJson(2)] };
    const hit = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success'), strandedJob(8, 2)] })] });
    const look = lookStranded(hit.exec, REPO, [{ name: 'ci', url: RUN_URL }]);
    expect(look.state === 'stranded' && look.jobs.map(j => [j.job, j.attempt, j.stranded])).toEqual([[8, 2, 2]]);
    const mixed = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'failure'), strandedJob(8, 2)] })] });
    expect(lookStranded(mixed.exec, REPO, [{ name: 'ci', url: RUN_URL }]).state).toBe('none');
  });

  test('回の URL の id を読む', () => {
    expect(runIdOf(RUN_URL)).toBe(42);
    expect(runIdOf(`${RUN_URL}/attempts/2`)).toBe(42);
    expect(runIdOf(LINK)).toBeUndefined();
    expect(runIdOf(undefined)).toBeUndefined();
  });
});

describe('流し直す（rerunStranded）', () => {
  const s: Stranded = { repo: REPO, run: 42, job: 7, name: 'cli', workflow: 'ci', sha: 'abc', attempt: 1, url: `${RUN_URL}/attempts/1`, stranded: 1 };

  test('回が終わっていれば、回の落ちた job を --failed で流し直す', () => {
    const f = scripted({ 'api repos/o/r/actions/runs/42': [runJson(1)], 'run rerun 42 --failed --repo o/r': [text('')] });
    expect(rerunStranded(f.exec, s)).toEqual({ state: 'rerun' });
    expect(f.asked).toContain('gh run rerun 42 --failed --repo o/r');
  });

  test('回が動いている（ほかが流し直した）なら流し直さない', () => {
    const f = scripted({ 'api repos/o/r/actions/runs/42': [runJson(2, 'queued')] });
    expect(rerunStranded(f.exec, s)).toEqual({ state: 'busy' });
    expect(f.asked.some(a => a.includes('rerun'))).toBe(false);
  });

  test('断られた時、その間にほかが流し直していれば待ち、そうでなければ断られたと返す', () => {
    const raced = scripted({ 'api repos/o/r/actions/runs/42': [runJson(1), runJson(2, 'queued')], 'run rerun 42 --failed --repo o/r': [{ status: 1, stdout: '', stderr: 'run 42 cannot be rerun; its workflow file may be broken' }] });
    expect(rerunStranded(raced.exec, s)).toEqual({ state: 'busy' });
    const refused = scripted({ 'api repos/o/r/actions/runs/42': [runJson(1)], 'run rerun 42 --failed --repo o/r': [{ status: 1, stdout: '', stderr: 'HTTP 403: Resource not accessible' }] });
    expect(rerunStranded(refused.exec, s)).toEqual({ state: 'refused', message: 'HTTP 403: Resource not accessible' });
    // 回を読めない（GitHub が一時応えない）時は、断られたとせず待ちに回す（review-2 の指摘 4）。
    expect(rerunStranded(scripted({ 'api repos/o/r/actions/runs/42': [NG] }).exec, s).state).toBe('busy');
  });
});

/** 担当が名乗った世界。sleep で時計を進める。 */
async function started(): Promise<World & { se: Context }> {
  const w = world();
  await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '実装', brief: BRIEF, wait: 0 });
  const se = w.role('t-x7k2', 'file:1');
  await hello(se);
  w.prs.set(PR, 'OPEN');
  w.prFields.set(PR, { headRefOid: 'abc1234def', headRefName: 't-x7k2/b', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'o' } });
  return { ...w, se };
}

/** 担当の context の exec を替え、時計を sleep で進める。 */
function seat(se: Context, answers: Record<string, ExecResult[]>, env: Record<string, string> = {}): { ctx: Context, asked: string[] } {
  let now = Date.parse('2026-12-10T00:00:00Z');
  const f = scripted(answers, se.exec);
  const ctx: Context = { ...se, env: { ...se.env, ...env }, exec: f.exec, now: () => new Date(now), sleep: (ms) => {
    now += ms;
    return Promise.resolve();
  } };
  return { ctx, asked: f.asked };
}

const CANCEL = ok([{ name: 'test', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/1' }, { name: 'cli', bucket: 'cancel', link: LINK }]);
const PASS = ok([{ name: 'test', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/1' }, { name: 'cli', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/8' }]);
/** PR の見張りの、決まった答え（head・自分の PR の確かめ）。 */
const PR_BASE: Record<string, ExecResult[]> = { 'api repos/o/r/commits/heads/t-x7k2/b -q .sha': [text('abc1234def')] };

describe('見張りが流し直す（roster watch pr・main・tag）', () => {
  test('watch pr: runner の付かない取り消しを流し直し、新しい試みで通るまで見張って 0 で終わる。台帳に 1 件書き、TPM 担当に送る', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(1),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL, CANCEL, PASS],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted'), text('2\tqueued')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines).toContain(`runner が付かない取り消し（GitHub の容量）: ci / cli（${RUN_URL}/attempts/1） を流し直した（命令の流し直し 1 度目・2 度まで）`);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    const [i] = readIncidents(w.tpm);
    expect(i).toMatchObject({ source: 'watch', type: 'reliability', tags: [FLAKY_TAG], flaky: { where: 'ci', repo: REPO, workflow: 'ci', jobs: ['cli'], runIds: [42] } });
    expect(i?.text).toContain('runner が付かずに取り消された（外の障害');
    expect(i?.text).toContain(`${RUN_URL}/attempts/1`);
    expect(w.posted('tpm').at(-1)?.text).toMatch(/^【incident】#1 信頼性: o\/r の ci \/ cli が、runner が付かずに取り消された/);
  });

  test('watch pr: 同じ回の 2 度目の流し直しは、台帳の同じ件に寄せる（2 件にしない）', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(2),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL, ok([{ name: 'cli', bucket: 'cancel', link: 'https://github.com/o/r/actions/runs/42/job/8' }]), PASS],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/jobs/8 -q .run_attempt': [text('2')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted'), text('2\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/jobs/8': [ok(strandedJob(8, 2))],
      'api repos/o/r/actions/runs/42': [runJson(1), runJson(1), runJson(2), runJson(2)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r', 'gh run rerun 42 --failed --repo o/r']);
    expect(r.lines.some(l => l.includes('命令の流し直し 2 度目'))).toBe(true);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('watch pr: 試み 3 つとも runner が付かなければ流し直さず、10 で終わり、手で流し直さないよう出す', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(3),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [ok([{ name: 'cli', bucket: 'cancel', link: 'https://github.com/o/r/actions/runs/42/job/9' }])],
      'api repos/o/r/actions/jobs/9 -q .run_attempt': [text('3')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('3\tcompleted')],
      'api repos/o/r/actions/jobs/9': [ok(strandedJob(9, 3))],
      'api repos/o/r/actions/runs/42': [runJson(3)],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines.at(-1)).toBe(`runner が付かない取り消しが 3 度続いた: ci / cli（${RUN_URL}/attempts/3）。命令の流し直しは 2 度まで。手では流し直さず、外の障害として roster ask tpm で知らせる（protocol.md の「たまに落ちる試験」）`);
    expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('watch pr: 読むだけの担当（レビューの担当）と --timeout 0 では、流し直さず台帳にも書かず、見分けた事だけを出す', async () => {
    const answers = (): Record<string, ExecResult[]> => ({
      ...PR_BASE,
      ...attempts(1),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/runs/42': [runJson(1)],
    });
    const w = await started();
    for (const [env, options] of [[{ ROSTER_ROLE: 'staff-engineer' }, {}], [{}, { timeout: 0 }]] as const) {
      const s = seat(w.se, answers(), env);
      const r = await watchPr(s.ctx, PR, options);
      expect(r.code).toBe(WATCH_EXIT.failed);
      expect(r.lines.at(-1)).toBe(`runner が付かない取り消し（GitHub の容量）: ci / cli（${RUN_URL}/attempts/1）。この見張りは流し直さない（読むだけの担当か、1 度だけ見る見張り）`);
      expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    }
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('watch pr: 本当の落ちが混ざっていれば、流し直さずに 10 で終わる（今までどおり）', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [ok([{ name: 'test', bucket: 'fail', link: 'https://github.com/o/r/actions/runs/42/job/1' }, { name: 'cli', bucket: 'cancel', link: LINK }])],
      'api repos/o/r/actions/jobs/1 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted')],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines).toHaveLength(2);
    expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
  });

  test('watch pr: GitHub が流し直しを断ったら、10 で終わって訳を出す', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(1),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [{ status: 1, stdout: '', stderr: 'HTTP 403: Resource not accessible' }],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines.at(-1)).toBe(`runner が付かない取り消しを流し直せなかった: ci / cli（${RUN_URL}/attempts/1）（HTTP 403: Resource not accessible）`);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('watch pr: 流し直した直後に GitHub がまだ前の試みを見せていても、同じ回を 2 度流し直さない', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(1),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL, CANCEL, PASS],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    expect((await watchPr(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toHaveLength(1);
  });

  test('watch pr: 流し直した回を待っている所で見張りの長さに達したら、10 でなく 20 で終え、手で流し直さないよう出す（review-2 の指摘 1）', async () => {
    const w = await started();
    const s = seat(w.se, {
      ...PR_BASE,
      ...attempts(1),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [CANCEL],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      // GitHub が、流し直した後も前の試みを見せ続ける（新しい試みがまだ見えない）。
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchPr(s.ctx, PR, { timeout: 2 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: check 2 つのうち 1 つが終わっていない/);
    expect(r.lines.at(-1)).toBe('命令が runner の付かない取り消しを流し直し、その回が runner を待っている。見張りを打ち直せば、流し直した数を GitHub の試みから続けて数える（手では流し直さない）');
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toHaveLength(1);
  });

  test('watch main: 1 つの回に取り消しが 2 つあれば、回を 1 度だけ --failed で流し、台帳も 1 件（review-2 の指摘 2）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'ci', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const passed = [{ ...failedRun[0], conclusion: 'success' }];
    const s = seat(w.se, {
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok(failedRun), ok([{ ...failedRun[0], status: 'queued', conclusion: '' }]), ok(passed)],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [strandedJob(7, 1), strandedJob(5, 1, { name: 'cli-intel' })] })],
      'api repos/o/r/actions/runs/42/attempts/1/jobs?per_page=100': [ok({ jobs: [strandedJob(7, 1), strandedJob(5, 1, { name: 'cli-intel' })] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_STRANDED],
      'api repos/o/r/check-runs/5/annotations': [NOTE_STRANDED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    expect(r.lines.some(l => l.includes('ci / cli（') && l.includes('ci / cli-intel（') && l.includes('を流し直した'))).toBe(true);
    const all = readIncidents(w.tpm);
    expect(all).toHaveLength(1);
    expect(all[0]?.flaky?.jobs).toEqual(['cli', 'cli-intel']);
  });

  test('watch main: 落ちた回の job を引いて見分け、流し直して、新しい試みで通るまで見張る', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'ci', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const queued = [{ ...failedRun[0], status: 'queued', conclusion: '' }];
    const passed = [{ ...failedRun[0], conclusion: 'success' }];
    const s = seat(w.se, {
      ...attempts(1),
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok(failedRun), ok(queued), ok(passed)],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success'), strandedJob(7, 1)] })],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('watch tag: release の check-cli も流し直す（頼る job は GitHub が続けて流す）', async () => {
    const w = await started();
    const tagRun = (status: string, conclusion: string) => ok([{ workflowName: 'release', status, conclusion, event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL, headSha: 'tagsha' }]);
    const s = seat(w.se, {
      ...attempts(1),
      'api repos/o/r/commits/refs/tags/v1.0.0 -q .sha': [text('tagsha')],
      'run list --repo o/r --branch v1.0.0 --event push --limit 100 --json workflowName,status,conclusion,event,createdAt,url,headSha': [tagRun('completed', 'failure'), tagRun('in_progress', ''), tagRun('completed', 'success')],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'check', 'success'), strandedJob(7, 1, { name: 'check-cli' }), { ...doneJob(2, 'push', 'skipped'), status: 'completed' }] })],
      'api repos/o/r/actions/runs/42/attempts/1/jobs?per_page=100': [ok({ jobs: [strandedJob(7, 1, { name: 'check-cli' })] })],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchTag(s.ctx, 'v1.0.0', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines.some(l => l.includes('ci / check-cli') && l.includes('を流し直した'))).toBe(true);
  });
});
