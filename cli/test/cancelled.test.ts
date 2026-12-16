// 取り消された回を、時間の上限で切れた物と、後の回に替わった物などに分ける（AI-91）。
import { describe, expect, test } from 'vitest';
import { whyRun } from '../src/cancelled.ts';
import { watchLog } from '../src/commands/watch-log.ts';
import { WATCH_EXIT, watchMain, watchPr, watchTag } from '../src/commands/watch.ts';
import type { Context } from '../src/context.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { lookMain, namedList, parsePr, type PrRef } from '../src/watch.ts';
import { cancelledApi, jobUrl, runId, runUrl, type RunName } from './cancelled-runs.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/o/r/pull/7';
const REF = parsePr(PR) as PrRef;
const NOW = new Date('2026-12-17T12:00:00Z');
const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const HTTP_502: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
const HTTP_403: ExecResult = { status: 1, stdout: '', stderr: 'gh: Resource not accessible by personal access token (HTTP 403)' };

const PASSED = { workflowName: 'test', status: 'completed', conclusion: 'success', event: 'push', createdAt: '2026-12-17T11:00:00Z', url: 'https://github.com/o/r/actions/runs/1', headSha: 'abc' };
const FAILED = { ...PASSED, workflowName: 'lint', conclusion: 'failure', url: 'https://github.com/o/r/actions/runs/2' };
const cancelled = (name: RunName, more: Record<string, unknown> = {}) => ({ ...PASSED, workflowName: name, conclusion: 'cancelled', url: runUrl(name), databaseId: runId(name), ...more });

/** main・tag の回の並びを持つ偽の gh。打たれた gh api の path を控える。override は、その字を含む path への答え。 */
function gh(runs: unknown[], override: [string, ExecResult][] = [], mergedAt = '2026-12-17T11:00:00Z'): { exec: Exec, asked: string[] } {
  const asked: string[] = [];
  const exec: Exec = (_cmd, args) => {
    if (args[0] === 'pr') return ok({ state: 'MERGED', mergeCommit: { oid: 'abc' }, mergedAt });
    if (args[0] === 'run' && args[1] === 'list') return ok(runs);
    const path = args[1] ?? '';
    if (path.includes('/commits/refs')) return { status: 0, stdout: 'abc\n', stderr: '' };
    if (path.includes('/actions/runs?')) return ok({ workflow_runs: [] });
    asked.push(path);
    const answer = override.find(([key]) => path.includes(key))?.[1] ?? cancelledApi(path);
    if (answer === undefined) throw new Error(`思わぬ命令: gh ${args.join(' ')}`);
    return answer;
  };
  return { exec, asked };
}

function member(exec: Exec): Context {
  let now = NOW.getTime();
  return { ...world().role('AI-91', 'file:swe'), exec, now: () => new Date(now), sleep: (ms) => {
    now += ms;
    return Promise.resolve();
  } };
}

describe('取り消された回の訳を分ける（whyRun）', () => {
  test.each<[RunName, string]>([
    ['timeout', 'timeout'],
    ['timeoutAndFailure', 'timeout'],
    ['timeoutThenReplaced', 'timeout'],
    ['replaced', 'replaced'],
    ['replacedBeforeStart', 'replaced'],
    ['stopped', 'stopped'],
    ['stoppedWhileRunning', 'stopped'],
    ['strandedAndStopped', 'stopped'],
    ['noJobs', 'replaced'],
    ['stranded', 'stranded'],
    ['unexplained', 'unknown'],
    ['replacedAndUnexplained', 'unknown'],
  ])('%s → %s', (name, state) => {
    expect(whyRun(gh([]).exec, 'o/r', runId(name)).state).toBe(state);
  });

  test('上限で切れた job の名・上限・URL を返す（混ざった回では、切れた job だけ）', () => {
    expect(whyRun(gh([]).exec, 'o/r', runId('timeoutThenReplaced'))).toEqual({ state: 'timeout', jobs: [{ name: 'e2e', url: jobUrl('timeoutThenReplaced', 172), limit: '30m0s' }] });
  });

  test('job が 100 を超える回は、頁をめくって、後ろの頁の上限切れも見つける', () => {
    const filler = Array.from({ length: 100 }, (_, i) => ({ id: i + 1, name: `j${i}`, conclusion: 'success' }));
    const cut = { id: 101, name: 'last', conclusion: 'cancelled', runner_name: 'GitHub Actions 9', steps: [] };
    const path = 'repos/o/r/actions/runs/5/jobs?per_page=100';
    const answers: Record<string, unknown> = { [path]: { total_count: 101, jobs: filler }, [`${path}&page=2`]: { total_count: 101, jobs: [cut] }, 'repos/o/r/check-runs/101/annotations?per_page=100': [{ message: 'The job has exceeded the maximum execution time of 20m0s' }] };
    expect(whyRun((_cmd, args) => ok(answers[args[1] ?? '']), 'o/r', 5)).toMatchObject({ state: 'timeout', jobs: [{ name: 'last', limit: '20m0s' }] });
  });

  test('切れた job が 1 つ分かれば、ほかの job の annotation を読めなくても timeout。分からなければ unread', () => {
    const unread = (id: number): [string, ExecResult][] => [[`check-runs/${id}/`, HTTP_502]];
    expect(whyRun(gh([], unread(171)).exec, 'o/r', runId('timeoutThenReplaced')).state).toBe('timeout');
    expect(whyRun(gh([], unread(172)).exec, 'o/r', runId('timeoutThenReplaced')).state).toBe('unread');
    expect(whyRun(gh([], [['/jobs?', { status: 0, stdout: '<html>', stderr: '' }]]).exec, 'o/r', runId('replaced')).state).toBe('unread');
  });
});

describe('main・tag の判じ', () => {
  test('上限で切れた回は落ち。job の名・上限・URL を出す', async () => {
    const r = await watchMain(member(gh([PASSED, cancelled('timeout')]).exec), PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe(`落ちた: timeout（job Build&Test: node-24, windows-latest が時間の上限 20m0s で切れた ${jobUrl('timeout', 101)}・${runUrl('timeout')}）`);
    const tag = await watchTag(member(gh([PASSED, cancelled('timeout')]).exec), 'v1', { repo: 'o/r' });
    expect(tag.code).toBe(WATCH_EXIT.failed);
    expect(tag.lines[0]).toContain('時間の上限 20m0s で切れた');
  });

  test.each<RunName>(['replaced', 'replacedBeforeStart', 'noJobs'])('%s は今までどおり、落ちに数えず、取り消しの数を出す', async (name) => {
    const r = await watchMain(member(gh([PASSED, cancelled(name)]).exec), PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines[0]).toContain('取り消し 1 つ（後の回が済ませたかは見ていない）');
  });

  test.each<RunName>(['stopped', 'stoppedWhileRunning'])('人が止めた回（%s）は、「通った」にせず、落ちに「人が止めた」と書く', async (name) => {
    const r = await watchMain(member(gh([PASSED, cancelled(name)]).exec), PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe(`落ちた: ${name}（取り消し・人が止めた・${runUrl(name)}）`);
  });

  test('訳を決められない取り消しは、「通った」にせず、落ちに書き分ける', async () => {
    const r = await watchMain(member(gh([PASSED, cancelled('unexplained')]).exec), PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe(`落ちた: unexplained（取り消し・訳を決められない。時間の上限で切れたのかもしれない・${runUrl('unexplained')}）`);
    // 回の URL を読めない時も同じ。
    expect(lookMain(gh([cancelled('replaced', { url: 'https://x/runs/1' })]).exec, REF, NOW)).toMatchObject({ state: 'failed', failed: [{ doubt: 'unknown' }] });
  });

  test('訳を読めない: 聞き直せる誤りは 20・権限は 1 で終わる。どちらも「通った」にしない', async () => {
    const down = gh([PASSED, cancelled('timeout')], [['/annotations', HTTP_502]]);
    expect(lookMain(down.exec, REF, NOW)).toMatchObject({ state: 'unreachable', message: expect.stringContaining('時間の上限で切れたのかを読めない') as string });
    expect((await watchMain(member(down.exec), PR)).code).toBe(WATCH_EXIT.timeout);
    expect((await watchMain(member(gh([PASSED, cancelled('timeout')], [['/annotations', HTTP_403]]).exec), PR)).code).toBe(WATCH_EXIT.error);
  });

  test('ほかに落ちた回が在れば、読めない取り消しも並べて落ちで返す（分かっている落ちを隠さない）', () => {
    const look = lookMain(gh([FAILED, cancelled('timeout')], [['/annotations', HTTP_502]]).exec, REF, NOW);
    expect(look).toMatchObject({ state: 'failed', passed: 0, failed: [{ name: 'lint' }, { name: 'timeout', doubt: 'unread' }] });
    expect(look.state === 'failed' && namedList(look.failed)).toContain(`timeout（取り消し・訳を読めない・${runUrl('timeout')}）`);
  });

  test('いくつもの回が混ざる時: 上限で切れた物だけが落ちに入り、替わった回は入らない', () => {
    const look = lookMain(gh([PASSED, FAILED, cancelled('replaced'), cancelled('timeoutAndFailure')]).exec, REF, NOW);
    expect(look).toMatchObject({ state: 'failed', passed: 1, pending: 0, failed: [{ name: 'lint' }, { name: 'timeoutAndFailure', cut: [{ name: 'aarch64-cross-builds', limit: '6h0m0s' }] }] });
  });

  test('取り消しの訳を聞くのは、取り消された回が在って、みな終わった時だけ', () => {
    const asks = (runs: unknown[], mergedAt?: string): number => {
      const s = gh(runs, [], mergedAt);
      lookMain(s.exec, REF, NOW);
      return s.asked.length;
    };
    expect(asks([PASSED, FAILED])).toBe(0);
    expect(asks([{ ...PASSED, status: 'in_progress', conclusion: '' }, cancelled('timeout')])).toBe(0);
    expect(asks([PASSED, cancelled('timeout')], '2026-12-17T11:59:30Z')).toBe(0);
    // 回の job の一覧と、取り消された job の annotation で 2 回。動いた job で分かれば、始まらなかった job は読まない。
    expect(asks([PASSED, cancelled('timeout')])).toBe(2);
    expect(asks([PASSED, cancelled('replaced')])).toBe(2);
  });
});

describe('runner が付かない取り消しの流し直し（AI-79）は変えない', () => {
  const rerun = async (runs: unknown[], override: [string, ExecResult][] = []): Promise<{ code: number, reruns: string[] }> => {
    const reruns: string[] = [];
    const s = gh(runs, override);
    const exec: Exec = (cmd, args) => {
      if (args[0] === 'run' && args[1] === 'rerun') {
        reruns.push(args.join(' '));
        return { status: 0, stdout: '', stderr: '' };
      }
      if (args[1] === `repos/o/r/actions/runs/${runId('stranded')}`) return ok({ id: runId('stranded'), name: 'ci', run_attempt: 1, status: 'completed', html_url: runUrl('stranded') });
      return s.exec(cmd, args);
    };
    const r = await watchMain(member(exec), PR, { timeout: 1 });
    return { code: r.code, reruns };
  };

  test.each(['failure', 'cancelled'])('回の結びが %s でも、付かなかった回だけなら流し直す。替わった回が並んでいても同じ', async (conclusion) => {
    const r = await rerun([PASSED, cancelled('replaced'), cancelled('stranded', { conclusion })]);
    expect(r.reruns.length).toBeGreaterThan(0);
    expect(r.reruns[0]).toContain(`run rerun ${runId('stranded')}`);
  });

  test('並んだ回の訳を読めない（502）時も、付かなかった回は流し直す', async () => {
    const r = await rerun([cancelled('replaced'), cancelled('stranded', { conclusion: 'failure' })], [['check-runs/121/', HTTP_502]]);
    expect(r.reruns[0]).toContain(`run rerun ${runId('stranded')}`);
  });

  test.each<RunName>(['timeout', 'stoppedWhileRunning', 'unexplained'])('%s の回が並んでいれば、流し直さず落ちで終える', async (name) => {
    expect(await rerun([cancelled('stranded', { conclusion: 'failure' }), cancelled(name)])).toEqual({ code: WATCH_EXIT.failed, reruns: [] });
  });
});

describe('PR の check', () => {
  const link = jobUrl('timeout', 101);
  const pr = (annotations: ExecResult): Exec => (_cmd, args) => {
    const path = args[1] ?? '';
    if (args[0] === 'pr') return path === 'checks' ? ok([{ name: 'test', bucket: 'cancel', link }, { name: 'lint', bucket: 'pass' }]) : ok({ state: 'MERGED', headRefOid: 'a', headRefName: 't' });
    if (path.endsWith('/annotations?per_page=100')) return annotations;
    return path.includes('/actions/jobs/') && !args.includes('-q') ? ok({ id: 101, conclusion: 'cancelled', runner_name: 'GitHub Actions 1', steps: [] }) : { status: 0, stdout: '1\n', stderr: '' };
  };

  test('上限で切れた check は、取り消しでなく上限と書く。読めなければ「取り消し」のまま（どちらも落ち）', async () => {
    const watched = async (annotations: ExecResult) => watchPr(member(pr(annotations)), PR, { timeout: 0, notMine: '試験' });
    const r = await watched(cancelledApi('repos/o/r/check-runs/101/annotations?per_page=100') as ExecResult);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines.join('\n')).toContain(`test（時間の上限 20m0s で切れた・${link}）`);
    const down = await watched(HTTP_502);
    expect(down.code).toBe(WATCH_EXIT.failed);
    expect(down.lines.join('\n')).toContain(`test（取り消し・${link}）`);
  });
});

describe('roster watch log main', () => {
  test('上限で切れた job を先に読み、訳を書く。替わった回の job は読まない', () => {
    const s = gh([PASSED, cancelled('replaced'), cancelled('timeoutThenReplaced')]);
    const exec: Exec = (cmd, args) => {
      const path = args[1] ?? '';
      if (args[0] === 'run' && path === 'view') return ok({ jobs: [171, 172].map(id => ({ databaseId: id, name: id === 171 ? 'Build' : 'e2e', conclusion: 'cancelled', url: jobUrl('timeoutThenReplaced', id) })) });
      if (path.endsWith('/logs')) return { status: 0, stdout: '2026-12-05T03:00:00.1234567Z waiting\n', stderr: '' };
      if (path.includes('/actions/jobs/')) return ok({ conclusion: 'cancelled', steps: [{ name: 'Run e2e', conclusion: 'cancelled' }] });
      return s.exec(cmd, args);
    };
    const out = watchLog(member(exec), PR, { side: 'main' });
    expect(out[0]).toContain('落ちた job 2 つ');
    expect(out.filter(l => l.startsWith('== ') || l.startsWith('結び'))).toEqual([
      `== e2e（${jobUrl('timeoutThenReplaced', 172)}）（job 172）`,
      '結び: cancelled ／ 落ちた step: Run e2e（cancelled） ／ 取り消しの訳: 時間の上限 30m0s で切れた',
      `== Build（${jobUrl('timeoutThenReplaced', 171)}）（job 171）`,
      '結び: cancelled ／ 落ちた step: Run e2e（cancelled） ／ 取り消しの訳: 後の回に替わった',
    ]);
  });
});
