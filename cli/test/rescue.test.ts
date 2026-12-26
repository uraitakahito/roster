import { describe, expect, test } from 'vitest';
import { WATCH_EXIT, watchMain, watchPr, watchTag } from '../src/commands/watch.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { FLAKY_TAG, readIncidents } from '../src/incidents.ts';
import { lookStranded, NOT_ACQUIRED, rerunStranded, runIdOf, UNFETCHED, type Stranded } from '../src/rescue.ts';
import { BRIEF, world, type World } from './helpers.ts';

const REPO = 'o/r';
const PR = 'https://github.com/o/r/pull/7';
const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const text = (s: string): ExecResult => ({ status: 0, stdout: `${s}\n`, stderr: '' });
const NG: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
const LINK = 'https://github.com/o/r/actions/runs/42/job/7';
const RUN_URL = 'https://github.com/o/r/actions/runs/42';
/** 単体の試験の今（見張りの試験の時計の始めと同じ）。 */
const NOW = new Date('2026-12-10T00:00:00Z');
/** NOW から分だけずらした時刻の字。 */
const at = (minutes: number): string => new Date(NOW.getTime() + minutes * 60_000).toISOString();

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

/** 試みの作りと終わりの時刻（NOW からの分。無ければ時刻の無い答え）。 */
interface Times { created?: number, completed?: number }

/** 試み k の cli の job（runner の付かない取り消し・id は 6 + k）。 */
const timedJob = (k: number, t: Times) =>
  strandedJob(6 + k, k, { ...(t.created === undefined ? {} : { created_at: at(t.created) }), ...(t.completed === undefined ? {} : { completed_at: at(t.completed) }) });

/** 試み 1〜（times の数）の cli の job（どれも runner の付かない取り消し）と、その annotation の答え。times[k - 1] が試み k の時刻。job の id は 7・8・9…。 */
function timed(times: Times[]): Record<string, ExecResult[]> {
  const out: Record<string, ExecResult[]> = {};
  times.forEach((t, i) => {
    const k = i + 1;
    out[`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`] = [ok({ jobs: [doneJob(1, 'test', 'success'), timedJob(k, t)] })];
    out[`api repos/o/r/check-runs/${6 + k}/annotations`] = [NOTE_STRANDED];
  });
  return out;
}

/** 試み 1〜n の cli の job（時刻の無い答え）。 */
const attempts = (n: number): Record<string, ExecResult[]> => timed(Array.from({ length: n }, () => ({})));

describe('runner の付かない取り消しを見分ける（lookStranded）', () => {
  test('PR の取り消しの check で、job が runner 無し・step 0・annotation あり → 当たる。数は試みから数える', () => {
    const f = scripted({ ...attempts(1), 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/actions/runs/42': [runJson(1)] });
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }], NOW)).toEqual({ state: 'stranded', jobs: [{ kind: 'stranded', repo: REPO, run: 42, job: 7, name: 'cli', workflow: 'ci', sha: 'abc1234def', attempt: 1, url: `${RUN_URL}/attempts/1`, stranded: 1 }] });
  });

  test('待ちの間に人が止めた job（annotation 無し）は当たらない', () => {
    const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/check-runs/7/annotations': [NOTE_NONE] });
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }], NOW)).toEqual({ state: 'none' });
  });

  test('annotation を読めない・step のある取り消し・runner の付いた取り消しは当たらない', () => {
    const unread = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))], 'api repos/o/r/check-runs/7/annotations': [NG] });
    expect(lookStranded(unread.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }], NOW).state).toBe('none');
    for (const more of [{ steps: [{ name: 'Set up job' }] }, { runner_name: 'GitHub Actions 3' }]) {
      const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1, more))] });
      expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }], NOW).state).toBe('none');
    }
  });

  test('本当の落ち（取り消しでない check）が 1 つでもあれば、その job だけを読んで当たらない（取り消しの annotation は読まない）。回も job も読めない URL は GitHub を読まない', () => {
    const f = scripted({ 'api repos/o/r/actions/jobs/1': [ok(doneJob(1, 'test', 'failure'))] });
    expect(lookStranded(f.exec, REPO, [{ name: 'cli', url: LINK, cancelled: true }, { name: 'test', url: 'https://github.com/o/r/actions/runs/42/job/1' }], NOW).state).toBe('none');
    expect(f.asked).toEqual(['gh api repos/o/r/actions/jobs/1']);
    const g = scripted({});
    expect(lookStranded(g.exec, REPO, [{ name: 'c4', url: 'https://x/4', cancelled: true }], NOW).state).toBe('none');
    expect(g.asked).toEqual([]);
  });

  test('main・tag の回（URL だけ）は、回の job を引き、落ちた job がみな runner の付かない取り消しなら当たる', () => {
    const base = { ...attempts(2), 'api repos/o/r/actions/runs/42': [runJson(2)] };
    const hit = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success'), strandedJob(8, 2)] })] });
    const look = lookStranded(hit.exec, REPO, [{ name: 'ci', url: RUN_URL }], NOW);
    expect(look.state === 'stranded' && look.jobs.map(j => [j.job, j.attempt, j.stranded])).toEqual([[8, 2, 2]]);
    const mixed = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'failure'), strandedJob(8, 2)] })] });
    expect(lookStranded(mixed.exec, REPO, [{ name: 'ci', url: RUN_URL }], NOW).state).toBe('none');
  });

  describe('流し直しの数は、付かない取り消しの 1 続きの中だけで数える（AI-80）', () => {
    /** 試み 1〜3 が続けて流し直され、みな付かなかった（artifact-shelf#10 の 12-09 17:22〜18:30 の形）。end は試み 3 の終わり（NOW からの分）。 */
    const chain = (end: number): Times[] => [{ created: end - 68, completed: end - 53 }, { created: end - 52, completed: end - 37 }, { created: end - 15, completed: end }];
    /** PR の check の link から、最後の試みの job を見分けて、その数と GitHub に聞いた命令を返す。 */
    const look = (times: Times[]) => {
      const last = times.length;
      const f = scripted({ ...timed(times), [`api repos/o/r/actions/jobs/${6 + last}`]: [ok(timedJob(last, times[last - 1] as Times))], 'api repos/o/r/actions/runs/42': [runJson(last)] });
      const r = lookStranded(f.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/${6 + last}`, cancelled: true }], NOW);
      return { stranded: r.state === 'stranded' ? r.jobs[0]?.stranded : undefined, asked: f.asked };
    };

    test('今の試みが 30 分より前に終わっていたら（時間を空けて打ち直した）、前の試みを数えず 1 にし、前の試みを GitHub に聞かない', () => {
      const r = look(chain(-142));
      expect(r.stranded).toBe(1);
      expect(r.asked.some(a => a.includes('/attempts/'))).toBe(false);
    });

    test('今の試みが今し方終わり、前の試みも続けて流し直されていれば、今までどおりみな数える（20 で終えた見張りの打ち直し）', () => {
      expect(look(chain(-1)).stranded).toBe(3);
    });

    test('試みの間が 30 分を越えたら、そこで切る。切れ目の前の試み（この続きを起こした取り消し）までを数え、それより前は聞かない', () => {
      // 試み 1・2 は 2 時間前の続き。試み 3 は 2 の終わりから 2 時間後に作られ、4 は 3 に続けて作られた。
      const r = look([{ created: -160, completed: -145 }, { created: -144, completed: -129 }, { created: -9, completed: -6 }, { created: -5, completed: -1 }]);
      expect(r.stranded).toBe(3);
      expect(r.asked.some(a => a.includes('/attempts/1/'))).toBe(false);
    });

    test('30 分ちょうどの間は続きとみなし、越えたら切る（試み 2 の終わりから 3 の作りまで）', () => {
      const four = (gap: number): Times[] => [{ created: -100, completed: -90 }, { created: -89, completed: -3 - gap }, { created: -3, completed: -2 }, { created: -1, completed: -0.5 }];
      expect(look(four(30)).stranded).toBe(4);
      expect(look(four(30.5)).stranded).toBe(3);
      // 今の試みの終わりも、30 分ちょうどまでは今の続き。
      expect(look(chain(-30)).stranded).toBe(3);
      expect(look(chain(-30.5)).stranded).toBe(1);
    });

    test('時刻の無い答えは、続いているとみなす（今までの数え方。流し直しが増える方へ倒さない）', () => {
      expect(look([{}, { created: -20 }, {}]).stranded).toBe(3);
    });

    test('前へたどる途中で、付かない取り消しでない試み・job の無い試みに当たったら、数えずに止める。読めない試みは数えてたどり続ける（review-1・review-2 の指摘 1）', () => {
      // 試み 1 は付かない。試み 2 は試験の揺れで落ち（メンバーが手で流し直した）。試み 3・4 は付かない。
      const times: Times[] = [{ created: -40, completed: -35 }, { created: -34, completed: -30 }, { created: -29, completed: -15 }, { created: -14, completed: -1 }];
      const failed = { ...timed(times), 'api repos/o/r/actions/runs/42/attempts/2/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success'), { ...doneJob(8, 'cli', 'failure'), run_attempt: 2 }] })] };
      const f = scripted({ ...failed, 'api repos/o/r/actions/jobs/10': [ok(timedJob(4, times[3] as Times))], 'api repos/o/r/actions/runs/42': [runJson(4)] });
      const r = lookStranded(f.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/10`, cancelled: true }], NOW);
      expect(r.state === 'stranded' && r.jobs[0]?.stranded).toBe(2);
      expect(f.asked.some(a => a.includes('/attempts/1/'))).toBe(false);
      // 試み 3 に cli の job が無い（一覧が読めた上で無い）時も、そこで止める。
      const missing = scripted({ ...timed(times), 'api repos/o/r/actions/runs/42/attempts/3/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success')] })], 'api repos/o/r/actions/jobs/10': [ok(timedJob(4, times[3] as Times))], 'api repos/o/r/actions/runs/42': [runJson(4)] });
      const m = lookStranded(missing.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/10`, cancelled: true }], NOW);
      expect(m.state === 'stranded' && m.jobs[0]?.stranded).toBe(1);
      // 試み 3 が読めない（GitHub が一時応えない）時は、付かない取り消しとして数え、試み 2・1 をたどる。
      const unread = scripted({ ...timed(times), 'api repos/o/r/actions/runs/42/attempts/3/jobs?per_page=100': [NG], 'api repos/o/r/actions/jobs/10': [ok(timedJob(4, times[3] as Times))], 'api repos/o/r/actions/runs/42': [runJson(4)] });
      const u = lookStranded(unread.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/10`, cancelled: true }], NOW);
      expect(u.state === 'stranded' && u.jobs[0]?.stranded).toBe(4);
      // 試み 3・2 が読めず、試み 1 の終わりと試み 4 の作りが 30 分を越えて離れていても、読めない試みを越えた所では間を測らない。
      const spread: Times[] = [{ created: -61, completed: -46 }, { created: -45, completed: -30 }, { created: -29, completed: -15 }, { created: -14, completed: -1 }];
      const gaps = scripted({ ...timed(spread), 'api repos/o/r/actions/runs/42/attempts/3/jobs?per_page=100': [NG], 'api repos/o/r/actions/runs/42/attempts/2/jobs?per_page=100': [NG], 'api repos/o/r/actions/jobs/10': [ok(timedJob(4, spread[3] as Times))], 'api repos/o/r/actions/runs/42': [runJson(4)] });
      const g = lookStranded(gaps.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/10`, cancelled: true }], NOW);
      expect(g.state === 'stranded' && g.jobs[0]?.stranded).toBe(4);
      // 試み 2 の annotation が読めない時も、数えてたどり続ける。
      const note = scripted({ ...timed(times), 'api repos/o/r/check-runs/8/annotations': [NG], 'api repos/o/r/actions/jobs/10': [ok(timedJob(4, times[3] as Times))], 'api repos/o/r/actions/runs/42': [runJson(4)] });
      const n = lookStranded(note.exec, REPO, [{ name: 'cli', url: `${RUN_URL}/job/10`, cancelled: true }], NOW);
      expect(n.state === 'stranded' && n.jobs[0]?.stranded).toBe(4);
    });

    test('main・tag の道（回の URL から job を引く）でも、時刻で続きを切る（review-1 の指摘 5）', () => {
      const answers = (times: Times[]) => scripted({ ...timed(times), 'api repos/o/r/actions/runs/42': [runJson(3)], 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'success'), timedJob(3, times[2] as Times)] })] });
      const stale = lookStranded(answers(chain(-142)).exec, REPO, [{ name: 'ci', url: RUN_URL }], NOW);
      expect(stale.state === 'stranded' && stale.jobs.map(j => [j.attempt, j.stranded])).toEqual([[3, 1]]);
      const fresh = lookStranded(answers(chain(-1)).exec, REPO, [{ name: 'ci', url: RUN_URL }], NOW);
      expect(fresh.state === 'stranded' && fresh.jobs.map(j => [j.attempt, j.stranded])).toEqual([[3, 3]]);
    });
  });

  test('回の URL の id を読む', () => {
    expect(runIdOf(RUN_URL)).toBe(42);
    expect(runIdOf(`${RUN_URL}/attempts/2`)).toBe(42);
    expect(runIdOf(LINK)).toBeUndefined();
    expect(runIdOf(undefined)).toBeUndefined();
  });
});

/** action の取り落としの job（runner は付いた・step は「Set up job」の 1 つだけで落ちた。2026-12-26 の roster の docs の形）。 */
const unfetchedJob = (id: number, attempt: number, more: Record<string, unknown> = {}) => ({ id, name: 'deploy', run_id: 42, run_attempt: attempt, status: 'completed', conclusion: 'failure', runner_name: 'GitHub Actions 1000071194', steps: [{ name: 'Set up job', number: 1, status: 'completed', conclusion: 'failure' }], head_sha: 'abc1234def', workflow_name: 'docs', ...more });
const ARCHIVE = 'https://codeload.github.com/pnpm/action-setup/tar.gz/73e46992e05b19abd31f2f3c20e0e7370d762115';
/** 台帳 #2512 の回（runs/51988396453）の annotation の写し（failure 2 つ・warning 4 つ）。 */
const NOTE_UNFETCHED = ok([
  { annotation_level: 'failure', message: `Failed to download archive '${ARCHIVE}' after 3 attempts.` },
  { annotation_level: 'failure', message: `Action '${ARCHIVE}' download has timed out. Error: The request was canceled due to the configured HttpClient.Timeout of 100 seconds elapsing.` },
  { annotation_level: 'warning', message: 'Back off 26.479 seconds before retry.' },
  { annotation_level: 'warning', message: `Failed to download action '${ARCHIVE}'. Error: The request was canceled due to the configured HttpClient.Timeout of 100 seconds elapsing.` },
]);
const UNFETCHED_LINK = 'https://github.com/o/r/actions/runs/42/job/7';

describe('action の取り落としを見分ける（AI-124）', () => {
  test('字の定め: 台帳 #2512 の 2 つの failure の字に当たり、warning の取り直しの字には当たらない', () => {
    expect(UNFETCHED.some(r => r.test(`Failed to download archive '${ARCHIVE}' after 3 attempts.`))).toBe(true);
    expect(UNFETCHED.some(r => r.test(`Action '${ARCHIVE}' download has timed out. Error: …`))).toBe(true);
    expect(UNFETCHED.some(r => r.test(`Failed to download action '${ARCHIVE}'. Error: …`))).toBe(false);
  });

  test('PR の落ちの check で、job が「Set up job」だけで落ち、annotation に取り落としの字 → 当たる（kind unfetched）', () => {
    const f = scripted({
      'api repos/o/r/actions/jobs/7': [ok(unfetchedJob(7, 1))],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
    });
    expect(lookStranded(f.exec, REPO, [{ name: 'deploy', url: UNFETCHED_LINK }], NOW)).toEqual({ state: 'stranded', jobs: [{ kind: 'unfetched', repo: REPO, run: 42, job: 7, name: 'deploy', workflow: 'docs', sha: 'abc1234def', attempt: 1, url: `${RUN_URL}/attempts/1`, stranded: 1 }] });
  });

  test('使い手の step が動いた job・Set up job が通った job は、annotation を読まずに当たらない。字の無い・読めない annotation も当たらない', () => {
    const shapes = [
      { steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Run pnpm/action-setup@v6', conclusion: 'failure' }] },
      { steps: [{ name: 'Set up job', conclusion: 'success' }] },
      { steps: [] },
    ];
    for (const more of shapes) {
      const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(unfetchedJob(7, 1, more))] });
      expect(lookStranded(f.exec, REPO, [{ name: 'deploy', url: UNFETCHED_LINK }], NOW).state).toBe('none');
      expect(f.asked.some(a => a.includes('annotations'))).toBe(false);
    }
    for (const note of [ok([{ annotation_level: 'failure', message: 'Process completed with exit code 1.' }]), NG]) {
      const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(unfetchedJob(7, 1))], 'api repos/o/r/check-runs/7/annotations': [note] });
      expect(lookStranded(f.exec, REPO, [{ name: 'deploy', url: UNFETCHED_LINK }], NOW).state).toBe('none');
    }
  });

  test('check の取り消しの印と job の結びが食い違えば当たらない（取り消しの check に failure の job・落ちの check に cancelled の job）', () => {
    const f = scripted({ 'api repos/o/r/actions/jobs/7': [ok(unfetchedJob(7, 1))] });
    expect(lookStranded(f.exec, REPO, [{ name: 'deploy', url: UNFETCHED_LINK, cancelled: true }], NOW).state).toBe('none');
    const g = scripted({ 'api repos/o/r/actions/jobs/7': [ok(strandedJob(7, 1))] });
    expect(lookStranded(g.exec, REPO, [{ name: 'cli', url: LINK }], NOW).state).toBe('none');
  });

  test('main の回: 取り落としの job を見分け、本当の落ちが混ざれば当たらない', () => {
    const base = { 'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED], 'api repos/o/r/actions/runs/42': [runJson(1)] };
    const hit = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1)] })] });
    const look = lookStranded(hit.exec, REPO, [{ name: 'docs', url: RUN_URL }], NOW);
    expect(look.state === 'stranded' && look.jobs.map(j => [j.kind, j.job, j.stranded])).toEqual([['unfetched', 7, 1]]);
    const mixed = scripted({ ...base, 'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [doneJob(1, 'test', 'failure'), unfetchedJob(7, 1)] })] });
    expect(lookStranded(mixed.exec, REPO, [{ name: 'docs', url: RUN_URL }], NOW).state).toBe('none');
  });

  test('前の試みも取り落とし・runner の付かない取り消しなら、同じ 1 続きに合わせて数える', () => {
    const f = scripted({
      'api repos/o/r/actions/jobs/9': [ok(unfetchedJob(9, 3))],
      'api repos/o/r/check-runs/9/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(3)],
      'api repos/o/r/actions/runs/42/attempts/2/jobs?per_page=100': [ok({ jobs: [unfetchedJob(8, 2)] })],
      'api repos/o/r/check-runs/8/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42/attempts/1/jobs?per_page=100': [ok({ jobs: [strandedJob(7, 1, { name: 'deploy' })] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_STRANDED],
    });
    const look = lookStranded(f.exec, REPO, [{ name: 'deploy', url: 'https://github.com/o/r/actions/runs/42/job/9' }], NOW);
    expect(look.state === 'stranded' && look.jobs.map(j => j.stranded)).toEqual([3]);
  });
});

describe('流し直す（rerunStranded）', () => {
  const s: Stranded = { kind: 'stranded', repo: REPO, run: 42, job: 7, name: 'cli', workflow: 'ci', sha: 'abc', attempt: 1, url: `${RUN_URL}/attempts/1`, stranded: 1 };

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

  describe('同じ workflow・branch に後の回が在れば流し直さない（AI-124 の review-1 の指摘 1）', () => {
    const run = ok({ id: 42, name: 'docs', run_attempt: 1, status: 'completed', html_url: RUN_URL, head_sha: 'abc', workflow_id: 5, head_branch: 'main', created_at: '2026-12-26T18:16:02Z' });
    const LIST = 'api repos/o/r/actions/workflows/5/runs?branch=main&per_page=20';
    test('後に作られた回が在れば later（流し直さない）', () => {
      const f = scripted({ 'api repos/o/r/actions/runs/42': [run], [LIST]: [ok({ workflow_runs: [{ id: 43, created_at: '2026-12-26T18:24:04Z', head_sha: 'later5678', html_url: 'https://github.com/o/r/actions/runs/43' }] })] });
      expect(rerunStranded(f.exec, s)).toEqual({ state: 'later', url: 'https://github.com/o/r/actions/runs/43' });
      expect(f.asked.some(a => a.includes('rerun'))).toBe(false);
    });
    test('同じ commit の後の回（push と pull_request）・ほかの repo（fork）の head の回は数えず、流し直す（PR の review-2 の指摘 1）', () => {
      const runs = [
        { id: 44, created_at: '2026-12-26T18:16:05Z', head_sha: 'abc', html_url: 'https://github.com/o/r/actions/runs/44' },
        { id: 45, created_at: '2026-12-26T18:17:00Z', head_sha: 'fork999', head_repository: { full_name: 'someone/r' } },
        { id: 42, created_at: '2026-12-26T18:16:02Z', head_sha: 'abc' },
      ];
      const own = ok({ id: 42, name: 'docs', run_attempt: 1, status: 'completed', html_url: RUN_URL, head_sha: 'abc', workflow_id: 5, head_branch: 'main', created_at: '2026-12-26T18:16:02Z', head_repository: { full_name: 'o/r' } });
      const f = scripted({ 'api repos/o/r/actions/runs/42': [own], [LIST]: [ok({ workflow_runs: runs })], 'run rerun 42 --failed --repo o/r': [text('')] });
      expect(rerunStranded(f.exec, s)).toEqual({ state: 'rerun' });
    });
    test('いちばん新しい回がこの回なら流し直す。一覧を読めなければ待つ', () => {
      const f = scripted({ 'api repos/o/r/actions/runs/42': [run], [LIST]: [ok({ workflow_runs: [{ id: 42, created_at: '2026-12-26T18:16:02Z' }] })], 'run rerun 42 --failed --repo o/r': [text('')] });
      expect(rerunStranded(f.exec, s)).toEqual({ state: 'rerun' });
      const g = scripted({ 'api repos/o/r/actions/runs/42': [run], [LIST]: [NG] });
      expect(rerunStranded(g.exec, s)).toEqual({ state: 'busy' });
    });
  });
});

/** メンバーが名乗った世界。sleep で時計を進める。 */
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

/** メンバーの context の exec を替え、時計を sleep で進める。 */
function member(se: Context, answers: Record<string, ExecResult[]>, env: Record<string, string> = {}): { ctx: Context, asked: string[] } {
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
  test('watch pr: runner の付かない取り消しを流し直し、新しい試みで通るまで見張って 0 で終わる。台帳に 1 件書き、TPM メンバーに送る', async () => {
    const w = await started();
    const s = member(w.se, {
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
    const s = member(w.se, {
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
    // 試み 3 は見張りの時計の今し方に終わった（見張りが今の時刻を ctx.now() から取っていなければ、壁の時計では古い試みになり、数え直して流してしまう）。
    const times: Times[] = [{ created: -40, completed: -32 }, { created: -31, completed: -16 }, { created: -15, completed: -0.5 }];
    const s = member(w.se, {
      ...PR_BASE,
      ...timed(times),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [ok([{ name: 'cli', bucket: 'cancel', link: 'https://github.com/o/r/actions/runs/42/job/9' }])],
      'api repos/o/r/actions/jobs/9 -q .run_attempt': [text('3')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('3\tcompleted')],
      'api repos/o/r/actions/jobs/9': [ok(timedJob(3, times[2] as Times))],
      'api repos/o/r/actions/runs/42': [runJson(3)],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines.at(-1)).toBe(`runner が付かない取り消しが 3 度続いた: ci / cli（${RUN_URL}/attempts/3）。命令の流し直しは 2 度まで。手では流し直さず、外の障害として roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない（protocol.md の「たまに落ちる試験」）`);
    expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('watch pr: 時間を空けて打ち直した見張りは、前の続きの試みを数えずに流し直し、その中で 2 度流して 3 度目で止まる（AI-80）', async () => {
    const w = await started();
    // 試み 1〜3 は 2 時間前に続けて付かなかった（前の見張りが使い切った）。打ち直した見張りが試み 4・5 を起こし、どちらも付かない。
    // 見張りの時計は NOW から始まり、聞く間（20 秒・30 秒）だけ進む。
    const times: Times[] = [{ created: -190, completed: -175 }, { created: -174, completed: -159 }, { created: -158, completed: -142 }, { created: 0, completed: 0.2 }, { created: 0.4, completed: 0.7 }];
    const check = (k: number) => ok([{ name: 'test', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/1' }, { name: 'cli', bucket: 'cancel', link: `${RUN_URL}/job/${6 + k}` }]);
    const s = member(w.se, {
      ...PR_BASE,
      ...timed(times),
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [check(3), check(4), check(5)],
      'api repos/o/r/actions/jobs/9 -q .run_attempt': [text('3')],
      'api repos/o/r/actions/jobs/10 -q .run_attempt': [text('4')],
      'api repos/o/r/actions/jobs/11 -q .run_attempt': [text('5')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('3\tcompleted'), text('4\tcompleted'), text('5\tcompleted')],
      'api repos/o/r/actions/jobs/9': [ok(timedJob(3, times[2] as Times))],
      'api repos/o/r/actions/jobs/10': [ok(timedJob(4, times[3] as Times))],
      'api repos/o/r/actions/jobs/11': [ok(timedJob(5, times[4] as Times))],
      'api repos/o/r/actions/runs/42': [runJson(3), runJson(3), runJson(4), runJson(4), runJson(5)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toHaveLength(2);
    expect(r.lines.some(l => l.includes('命令の流し直し 1 度目'))).toBe(true);
    expect(r.lines.some(l => l.includes('命令の流し直し 2 度目'))).toBe(true);
    expect(r.lines.at(-1)).toBe(`runner が付かない取り消しが 3 度続いた: ci / cli（${RUN_URL}/attempts/5）。命令の流し直しは 2 度まで。手では流し直さず、外の障害として roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない（protocol.md の「たまに落ちる試験」）`);
    // 前の続きの試み 1・2 は、GitHub に聞かない。
    expect(s.asked.some(a => /\/attempts\/[12]\//.test(a))).toBe(false);
  });

  test('watch pr: 読むだけのメンバー（レビューのメンバー）と --timeout 0 では、流し直さず台帳にも書かず、見分けた事だけを出す', async () => {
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
      const s = member(w.se, answers(), env);
      const r = await watchPr(s.ctx, PR, options);
      expect(r.code).toBe(WATCH_EXIT.failed);
      expect(r.lines.at(-1)).toBe(`runner が付かない取り消し（GitHub の容量）: ci / cli（${RUN_URL}/attempts/1）。この見張りは流し直さない（読むだけのメンバーか、1 度だけ見る見張り）`);
      expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    }
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('watch pr: 本当の落ちが混ざっていれば、流し直さずに 10 で終わる（今までどおり）', async () => {
    const w = await started();
    const s = member(w.se, {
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
    const s = member(w.se, {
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
    const s = member(w.se, {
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
    const s = member(w.se, {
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
    expect(r.lines.at(-1)).toBe('命令が外の障害（runner の付かない取り消し・action の取り落とし）を流し直し、その回がまだ終わっていない。見張りを打ち直せば（30 分の内なら）、流し直した数を GitHub の試みから続けて数える（手では流し直さない）');
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toHaveLength(1);
  });

  test('watch main: 1 つの回に取り消しが 2 つあれば、回を 1 度だけ --failed で流し、台帳も 1 件（review-2 の指摘 2）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'ci', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const passed = [{ ...failedRun[0], conclusion: 'success' }];
    const s = member(w.se, {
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
    const s = member(w.se, {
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
    const s = member(w.se, {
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

  test('watch main: docs の公開が action の取り落としで落ちたら流し直し、通るまで見張る。台帳には取り落としの字で 1 件（AI-124）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'docs', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const queued = [{ ...failedRun[0], status: 'queued', conclusion: '' }];
    const passed = [{ ...failedRun[0], conclusion: 'success' }];
    const s = member(w.se, {
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok(failedRun), ok(queued), ok(passed)],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1)] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    expect(r.lines).toContain(`action の取り落とし（runner が action を取れなかった）: docs / deploy（${RUN_URL}/attempts/1） を流し直した（命令の流し直し 1 度目・2 度まで）`);
    const all = readIncidents(w.tpm);
    expect(all).toHaveLength(1);
    expect(all[0]?.tags).toEqual([FLAKY_TAG]);
    expect(all[0]?.text).toBe(`o/r の docs / deploy が、「Set up job」で action を取れずに落ちた（外の障害: runner が codeload.github.com から action を取れなかった。annotation「Failed to download archive … after N attempts」・使い手の step は動いていない）。命令が流し直した（命令が見つけた）。落ちた回 ${RUN_URL}/attempts/1`);
  });

  test('watch main: 取り落としを流し直して通った回は、揺れの探しが同じ回を見つけても台帳は 1 件のまま（review-1 の指摘 4）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'docs', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const s = member(w.se, {
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok(failedRun), ok([{ ...failedRun[0], status: 'queued', conclusion: '' }]), ok([{ ...failedRun[0], conclusion: 'success' }])],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1)] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
      'api repos/o/r/actions/runs?head_sha=merge-sha&per_page=100': [ok({ workflow_runs: [{ id: 42, name: 'docs', workflow_id: 5, event: 'push', status: 'completed', conclusion: 'success', run_attempt: 2, created_at: '2020-01-01T00:00:00Z', html_url: RUN_URL }] })],
      'api repos/o/r/actions/runs/42/attempts/1/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1)] })],
      'api repos/o/r/actions/runs/42/attempts/2/jobs?per_page=100': [ok({ jobs: [unfetchedJob(8, 2, { conclusion: 'success', steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Run actions/checkout@v7', conclusion: 'success' }] })] })],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    // 揺れの探しは、試み 1 の落ちと試み 2 の通りを見つけるが、命令の件（本文に回の URL）と同じ件とみなして書かない。
    expect(s.asked).toContain('gh api repos/o/r/actions/runs/42/attempts/2/jobs?per_page=100');
    expect(r.lines.some(l => l.includes('探せなかった'))).toBe(false);
    expect(r.lines.filter(l => l.startsWith('たまに落ちる試験: 台帳に書いた'))).toHaveLength(1);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('watch main: 同じ workflow・branch に後の回が在れば、流し直さずに 10 で終わり、手でも流し直さないよう出す（review-1 の指摘 1）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const failedRun = [{ workflowName: 'docs', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL }];
    const s = member(w.se, {
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok(failedRun)],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1)] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [ok({ id: 42, name: 'docs', run_attempt: 1, status: 'completed', html_url: RUN_URL, head_sha: 'abc1234def', workflow_id: 5, head_branch: 'main', created_at: '2026-12-26T18:16:02Z' })],
      'api repos/o/r/actions/workflows/5/runs?branch=main&per_page=20': [ok({ workflow_runs: [{ id: 43, created_at: '2026-12-26T18:24:04Z', head_sha: 'later5678', html_url: 'https://github.com/o/r/actions/runs/43' }] })],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    expect(r.lines.some(l => l.startsWith(`外の障害で落ちたが、流し直さない: action の取り落とし: docs / deploy（${RUN_URL}/attempts/1）。後の commit の回（https://github.com/o/r/actions/runs/43）が在るので流し直さない`))).toBe(true);
    expect(readIncidents(w.tpm)).toHaveLength(0);
  });

  test('watch main: 同じ見回りに、流し直す回と後の commit の回が在る回が並べば、流し直した回が通るまで見張り、残った回だけで 10 で終わる（PR の review-2 の指摘 2）', async () => {
    const w = await started();
    w.prs.set(PR, 'MERGED');
    const RUN2 = 'https://github.com/o/r/actions/runs/52';
    const docsFailed = { workflowName: 'docs', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN2 };
    const testFailed = { workflowName: 'test', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2020-01-01T00:00:00Z', url: RUN_URL };
    const s = member(w.se, {
      'run list --repo o/r --commit merge-sha --limit 100 --json workflowName,status,conclusion,event,createdAt,url': [ok([testFailed, docsFailed]), ok([{ ...testFailed, status: 'queued', conclusion: '' }, docsFailed]), ok([{ ...testFailed, conclusion: 'success' }, docsFailed])],
      'api repos/o/r/actions/runs/42/jobs?per_page=100': [ok({ jobs: [unfetchedJob(7, 1, { name: 'cli', workflow_name: 'test' })] })],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
      'api repos/o/r/actions/runs/52/jobs?per_page=100': [ok({ jobs: [unfetchedJob(9, 1, { run_id: 52 })] })],
      'api repos/o/r/check-runs/9/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/52': [ok({ id: 52, name: 'docs', run_attempt: 1, status: 'completed', html_url: RUN2, head_sha: 'abc1234def', workflow_id: 5, head_branch: 'main', created_at: '2026-12-26T18:16:02Z' })],
      'api repos/o/r/actions/workflows/5/runs?branch=main&per_page=20': [ok({ workflow_runs: [{ id: 53, created_at: '2026-12-26T18:24:04Z', head_sha: 'later5678', html_url: 'https://github.com/o/r/actions/runs/53' }] })],
    });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    // 流し直した test の回が通った後に、docs だけで終える。後の回の行は 1 度だけ。
    expect(s.asked.filter(a => a.startsWith('gh run list')).length).toBe(3);
    expect(r.lines.filter(l => l.startsWith('外の障害で落ちたが、流し直さない: '))).toHaveLength(1);
  });

  test('watch pr: 落ちの check（bucket fail）が action の取り落としなら流し直し、通るまで見張って 0 で終わる（review-1 の指摘 2）', async () => {
    const w = await started();
    const fail = ok([{ name: 'deploy', bucket: 'fail', link: UNFETCHED_LINK }]);
    const pass = ok([{ name: 'deploy', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/8' }]);
    const s = member(w.se, {
      ...PR_BASE,
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [fail, fail, pass],
      'api repos/o/r/actions/jobs/7 -q .run_attempt': [text('1')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('1\tcompleted'), text('2\tcompleted')],
      'api repos/o/r/actions/jobs/7': [ok(unfetchedJob(7, 1))],
      'api repos/o/r/check-runs/7/annotations': [NOTE_UNFETCHED],
      'api repos/o/r/actions/runs/42': [runJson(1)],
      'run rerun 42 --failed --repo o/r': [text('')],
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.asked.filter(a => a.startsWith('gh run rerun'))).toEqual(['gh run rerun 42 --failed --repo o/r']);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('watch pr: 試み 3 つとも action の取り落としなら流し直さず、10 で終わり、取り落としの字で手で流し直さないよう出す', async () => {
    const w = await started();
    const s = member(w.se, {
      ...PR_BASE,
      'pr checks https://github.com/o/r/pull/7 --json name,bucket,link': [ok([{ name: 'deploy', bucket: 'fail', link: 'https://github.com/o/r/actions/runs/42/job/9' }])],
      'api repos/o/r/actions/jobs/9 -q .run_attempt': [text('3')],
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': [text('3\tcompleted')],
      'api repos/o/r/actions/jobs/9': [ok(unfetchedJob(9, 3))],
      'api repos/o/r/actions/runs/42': [runJson(3)],
      ...Object.fromEntries([1, 2, 3].flatMap(k => [
        [`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`, [ok({ jobs: [unfetchedJob(6 + k, k)] })]],
        [`api repos/o/r/check-runs/${6 + k}/annotations`, [NOTE_UNFETCHED]],
      ])),
    });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(s.asked.some(a => a.startsWith('gh run rerun'))).toBe(false);
    expect(r.lines.at(-1)).toBe(`action の取り落としが 3 度続いた: docs / deploy（${RUN_URL}/attempts/3）。命令の流し直しは 2 度まで。手では流し直さず、外の障害として roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない（protocol.md の「たまに落ちる試験」）`);
  });
});
