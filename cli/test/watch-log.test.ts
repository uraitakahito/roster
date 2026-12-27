// roster watch log（t-pb7b）: 落ちた job ごとに、落ちた step と、誤りの所までの log の終わりの N 行だけを出す（読むだけ）。
import { describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { bareLine, errorTail, fitSection, watchLog } from '../src/commands/watch-log.ts';
import { TpmError } from '../src/skill-sets.ts';
import { cancelledApi, runId } from './cancelled-runs.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/o/r/pull/7';
const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const text = (s: string): ExecResult => ({ status: 0, stdout: s, stderr: '' });
const JOB7 = 'https://github.com/o/r/actions/runs/42/job/7';
const JOB8 = 'https://github.com/o/r/actions/runs/43/job/8';
const T = (s: string): string => `2026-12-05T03:00:00.1234567Z ${s}`;

/** 命令の字（gh の後ろ）から答えを引くメンバー。長い鍵から先に当てる。打った命令も控える。 */
function member(answers: Record<string, ExecResult>) {
  const asked: string[] = [];
  const keys = Object.keys(answers).sort((a, b) => b.length - a.length);
  const ctx: Context = {
    ...world().role('t-pb7b', 'file:swe'),
    exec: (_cmd, args) => {
      const line = args.join(' ');
      asked.push(line);
      const key = keys.find(k => line.startsWith(k));
      if (key === undefined) throw new Error(`思わぬ命令: gh ${line}`);
      return answers[key] as ExecResult;
    },
  };
  return { ctx, asked };
}

/** 落ちた試験の log: 準備の行・試験の行 100 行・##[error]・後片付けの step の行。 */
const LOG = [
  `\uFEFF${T('Current runner version: 2.338.2')}`,
  ...Array.from({ length: 100 }, (_, i) => T(`\u001B[31mline ${i + 1}\u001B[0m`)),
  T('##[error]Process completed with exit code 1.'),
  T('Post job cleanup.'),
  T('Cleaning up orphan processes'),
].join('\n');

describe('roster watch log', () => {
  test('PR の落ちた check ごとに、結び・落ちた step・初めの ##[error] までの終わりの N 行を出す（後片付けの行は出さない。job の API で読む）', () => {
    const s = member({
      'pr checks': ok([{ name: 'test', bucket: 'fail', link: JOB7 }, { name: 'lint', bucket: 'pass', link: 'https://x/2' }]),
      'api repos/o/r/actions/jobs/7/logs': text(LOG),
      'api repos/o/r/actions/jobs/7': ok({ conclusion: 'failure', steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Run tests', conclusion: 'failure' }] }),
    });
    expect(watchLog(s.ctx, PR, { lines: 3 })).toEqual([
      '落ちた job 1 つ（pr。誤りの所までの終わりの 3 行ずつ）',
      `== test（${JOB7}）（job 7）`,
      '結び: failure ／ 落ちた step: Run tests（failure）',
      '（log の初めの ##[error] まで 102 行のうち、終わりの 3 行）',
      'line 99',
      'line 100',
      '##[error]Process completed with exit code 1.',
    ]);
    expect(s.asked).toContain('api repos/o/r/actions/jobs/7/logs --allow-escape-sequences');
    expect(s.asked.some(a => a.includes('--log-failed'))).toBe(false);
  });

  test('時間切れで止まった step（timed_out）も、その log を出す', () => {
    const s = member({
      'pr checks': ok([{ name: 'e2e', bucket: 'fail', link: JOB7 }]),
      'api repos/o/r/actions/jobs/7/logs': text([T('waiting for server'), T('##[error]The action has timed out.')].join('\n')),
      'api repos/o/r/actions/jobs/7': ok({ conclusion: 'failure', steps: [{ name: 'e2e', conclusion: 'timed_out' }] }),
    });
    expect(watchLog(s.ctx, PR).slice(2)).toEqual(['結び: failure ／ 落ちた step: e2e（timed_out）', '（log の初めの ##[error] まで 2 行のうち、終わりの 2 行）', 'waiting for server', '##[error]The action has timed out.']);
  });

  test('step が 1 つも動いていない取り消し（runner が取れない。#943 の形）は「step 無し」と書き、log を引かない', () => {
    const s = member({
      'pr checks': ok([{ name: 'cli (macos-15)', bucket: 'cancel', link: JOB7 }]),
      'api repos/o/r/actions/jobs/7': ok({ conclusion: 'cancelled', steps: [] }),
      'api repos/o/r/check-runs/7/annotations': ok([{ message: 'The job was not acquired by Runner of type hosted even after multiple attempts' }]),
    });
    expect(watchLog(s.ctx, PR).slice(1)).toEqual([
      `== cli (macos-15)（${JOB7}）（job 7）`,
      '結び: cancelled ／ step 無し（step が 1 つも動いていない。runner が取れない・始まる前の取り消しの形） ／ 取り消しの訳: runner が付かなかった',
      '（log 無し）',
    ]);
    expect(s.asked.some(a => a.endsWith('/logs --allow-escape-sequences'))).toBe(false);
  });

  test('Actions でない check は、log を読めないと書く。落ちた物が無ければ 1 行', () => {
    const other = member({ 'pr checks': ok([{ name: 'codecov', bucket: 'fail', link: 'https://codecov.io/x' }]) });
    expect(watchLog(other.ctx, PR)[2]).toBe('GitHub Actions の job でないので、log は読めない（check の URL を開く）');
    const green = member({ 'pr checks': ok([{ name: 'test', bucket: 'pass', link: JOB7 }]), 'pr view': ok({ state: 'OPEN' }) });
    expect(watchLog(green.ctx, PR)).toEqual(['落ちた job は無い（pr）']);
    expect(green.asked).toContain(`pr view ${PR} --json state`);
  });

  test('pr の側で落ちた物が無く、PR が merge 済みなら、main を付けて読めと足す（main を付け忘れた subagent に気づかせる。t-7ts3・台帳 #2636）', () => {
    const merged = member({ 'pr checks': ok([{ name: 'test', bucket: 'pass', link: JOB7 }]), 'pr view': ok({ state: 'MERGED' }) });
    expect(watchLog(merged.ctx, PR)).toEqual(['落ちた job は無い（pr。PR は merge 済み。merge の後の main の workflow の落ちなら main を付けて読む）']);
  });

  test('merge 済みかを読めない時（gh が落ちる・JSON でない）は、元の「落ちた job は無い（pr）」のまま（誤りにしない）', () => {
    for (const answer of [{ status: 1, stdout: '', stderr: 'HTTP 502' }, text('not json')]) {
      const s = member({ 'pr checks': ok([{ name: 'test', bucket: 'pass', link: JOB7 }]), 'pr view': answer });
      expect(watchLog(s.ctx, PR)).toEqual(['落ちた job は無い（pr）']);
    }
  });

  test('--job で名指して見当たらない時は、merge 済みかを読まない', () => {
    const s = member({ 'pr checks': ok([{ name: 'test', bucket: 'pass', link: JOB7 }]) });
    expect(watchLog(s.ctx, PR, { job: 9 })).toEqual(['job 9 は、落ちた job の中に無い（pr）']);
    expect(s.asked.some(a => a.startsWith('pr view'))).toBe(false);
  });

  test('main: roster watch main と同じく、PR の回を外し、workflow ごとにいちばん新しい回だけを見る（流し直して通った前の落ちた回・取り消しは読まない）', () => {
    const run = (databaseId: number, workflowName: string, conclusion: string, createdAt: string, event = 'push') => ({ databaseId, workflowName, conclusion, createdAt, event, status: 'completed' });
    const s = member({
      'pr view': ok({ state: 'MERGED', mergeCommit: { oid: 'abc123' } }),
      'run list': ok([
        run(41, 'docs', 'failure', '2026-12-05T01:00:00Z'),
        run(47, 'docs', 'success', '2026-12-05T02:00:00Z', 'workflow_dispatch'),
        run(43, 'test', 'failure', '2026-12-05T01:00:00Z'),
        { ...run(44, 'e2e', 'cancelled', '2026-12-05T01:00:00Z'), url: 'https://github.com/o/r/actions/runs/44' },
        run(45, 'pr-check', 'failure', '2026-12-05T01:00:00Z', 'pull_request'),
        run(46, 'pr-target', 'failure', '2026-12-05T01:00:00Z', 'pull_request_target'),
      ]),
      'api repos/o/r/actions/runs/44/jobs': cancelledApi(`repos/o/r/actions/runs/${runId('replaced')}/jobs?per_page=100`) as ExecResult,
      'api repos/o/r/check-runs/121/annotations?per_page=100': cancelledApi('repos/o/r/check-runs/121/annotations?per_page=100') as ExecResult,
      'run view 43 --repo o/r --json jobs': ok({ jobs: [{ databaseId: 8, name: 'unit', conclusion: 'failure', url: JOB8 }, { databaseId: 9, name: 'build', conclusion: 'success' }] }),
      'api repos/o/r/actions/jobs/8/logs': text(T('##[error]boom')),
      'api repos/o/r/actions/jobs/8': ok({ conclusion: 'failure', steps: [{ name: 'Test', conclusion: 'failure' }] }),
    });
    expect(watchLog(s.ctx, PR, { side: 'main' })).toEqual([
      '落ちた job 1 つ（main。誤りの所までの終わりの 60 行ずつ）',
      `== unit（${JOB8}）（job 8）`,
      '結び: failure ／ 落ちた step: Test（failure）',
      '（log の初めの ##[error] まで 1 行のうち、終わりの 1 行）',
      '##[error]boom',
    ]);
    for (const id of [41, 44, 45, 46, 47]) expect(s.asked.some(a => a.startsWith(`run view ${id} `)), String(id)).toBe(false);
  });

  test('6 つ目からの job は読まず、名と id を並べる', () => {
    const checks = Array.from({ length: 7 }, (_, i) => ({ name: `j${i + 1}`, bucket: 'cancel', link: `https://github.com/o/r/actions/runs/42/job/${i + 1}` }));
    const answers: Record<string, ExecResult> = { 'pr checks': ok(checks), 'api repos/o/r/check-runs/': ok([]) };
    for (let i = 1; i <= 7; i++) answers[`api repos/o/r/actions/jobs/${i}`] = ok({ conclusion: 'cancelled', steps: [] });
    const out = watchLog(member(answers).ctx, PR);
    expect(out[0]).toBe('落ちた job 7 つ（pr。誤りの所までの終わりの 60 行ずつ。初めの 5 つだけ）');
    expect(out.slice(1, 3)).toEqual(['読まなかった job: j6（job 6。--job 6 で読む）', '読まなかった job: j7（job 7。--job 7 で読む）']);
  });

  test('--job で 1 つだけ読む。merge していない PR の main・--lines・--job の誤り・PR の URL でない字は断る', () => {
    const s = member({
      'pr checks': ok([{ name: 'a', bucket: 'fail', link: JOB7 }, { name: 'b', bucket: 'fail', link: JOB8 }]),
      'api repos/o/r/actions/jobs/8/logs': text(T('x')),
      'api repos/o/r/actions/jobs/8': ok({ conclusion: 'failure', steps: [{ name: 's', conclusion: 'failure' }] }),
      'pr view': ok({ state: 'OPEN', mergeCommit: null }),
    });
    expect(watchLog(s.ctx, PR, { job: 8 })[1]).toBe(`== b（${JOB8}）（job 8）`);
    expect(watchLog(s.ctx, PR, { job: 99 })).toEqual(['job 99 は、落ちた job の中に無い（pr）']);
    expect(() => watchLog(s.ctx, PR, { side: 'main' })).toThrow(/まだ merge されていません/);
    expect(() => watchLog(s.ctx, PR, { lines: 0 })).toThrow(TpmError);
    expect(() => watchLog(s.ctx, PR, { job: Number.NaN })).toThrow(/--job は job の id/);
    expect(() => watchLog(s.ctx, 'o/r#7')).toThrow(/PR の URL/);
  });

  test('bareLine・errorTail: BOM・色・時刻の頭を落とし、長い行を切り、空の行は頭を落とした後で外す。##[error] が無ければ全体の終わり', () => {
    expect(bareLine(`\uFEFF${T('\u001B[36;1mFAIL x.test.ts\u001B[0m')}`)).toBe('FAIL x.test.ts');
    expect(bareLine(T('a'.repeat(400)))).toBe(`${'a'.repeat(300)}…（400 字）`);
    const tail = errorTail([T('one'), T(''), T('two')].join('\n'), 5);
    expect(tail).toEqual({ picked: ['one', 'two'], total: 2, cut: false });
  });
});

describe('fitSection（全体の字の上限に収める。review-8）', () => {
  test('収まれば、そのまま', () => {
    expect(fitSection(['== a', '結び', '（注）', 'x', 'y'], 100)).toEqual(['== a', '結び', '（注）', 'x', 'y']);
  });
  test('収まらなければ、誤りの行がある終わりを残して log の頭から削り、削った数を書く。頭だけでも収まらなければ undefined', () => {
    const log = Array.from({ length: 10 }, (_, i) => `${'z'.repeat(50)}${i}`);
    const rows = fitSection(['== a', '結び', '（注）', ...log, '##[error]boom'], 300);
    expect(rows?.at(-1)).toBe('##[error]boom');
    expect(rows?.[3]).toMatch(/^（出力の上限 20000 字に収めるため、log の頭の \d+ 行を削った）$/);
    expect((rows ?? []).join('\n').length).toBeLessThanOrEqual(300);
    expect(fitSection(['== a', '結び', '（注）', 'x'], 5)).toBeUndefined();
  });
});
