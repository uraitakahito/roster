// roster watch log（t-pb7b）: 落ちた job ごとに、落ちた step と log の終わりの N 行だけを出す（読むだけ）。
import { describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { bareLine, watchLog } from '../src/commands/watch-log.ts';
import { TpmError } from '../src/skill-sets.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/o/r/pull/7';
const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const text = (s: string): ExecResult => ({ status: 0, stdout: s, stderr: '' });
const JOB7 = 'https://github.com/o/r/actions/runs/42/job/7';
const JOB8 = 'https://github.com/o/r/actions/runs/43/job/8';

/** 命令の字（gh の後ろ）から答えを引く席。打った命令も控える。 */
function seat(answers: Record<string, ExecResult>) {
  const asked: string[] = [];
  const ctx: Context = {
    ...world().role('t-pb7b', 'file:swe'),
    exec: (_cmd, args) => {
      const line = args.join(' ');
      asked.push(line);
      const key = Object.keys(answers).find(k => line.startsWith(k));
      if (key === undefined) throw new Error(`思わぬ命令: gh ${line}`);
      return answers[key] as ExecResult;
    },
  };
  return { ctx, asked };
}

const LOG = Array.from({ length: 100 }, (_, i) => `test\tRun tests\t2026-12-05T03:00:${String(i % 60).padStart(2, '0')}.1234567Z line ${i + 1}`).join('\n');

describe('roster watch log', () => {
  test('PR の落ちた check ごとに、結び・落ちた step・log の終わりの N 行（頭の job・step・時刻を落とす）を出す', () => {
    const s = seat({
      'pr checks': ok([{ name: 'test', bucket: 'fail', link: JOB7 }, { name: 'lint', bucket: 'pass', link: 'https://x/2' }]),
      'api repos/o/r/actions/jobs/7': ok({ name: 'test', conclusion: 'failure', steps: [{ name: 'Set up job', conclusion: 'success' }, { name: 'Run tests', conclusion: 'failure' }] }),
      'run view --repo o/r --job 7 --log-failed': text(LOG),
    });
    const out = watchLog(s.ctx, PR, { lines: 3 });
    expect(out).toEqual([
      '落ちた job 1 つ（pr。終わりの 3 行ずつ）',
      `== test（${JOB7}）`,
      '結び: failure ／ 落ちた step: Run tests',
      '（log 100 行のうち、終わりの 3 行）',
      'line 98',
      'line 99',
      'line 100',
    ]);
  });

  test('step が 1 つも動いていない取り消し（runner が取れない。#943 の形）は「step 無し」と書き、log を引かない', () => {
    const s = seat({
      'pr checks': ok([{ name: 'cli (macos-15)', bucket: 'cancel', link: JOB7 }]),
      'api repos/o/r/actions/jobs/7': ok({ name: 'cli (macos-15)', conclusion: 'cancelled', steps: [] }),
    });
    const out = watchLog(s.ctx, PR);
    expect(out.slice(1)).toEqual([
      `== cli (macos-15)（${JOB7}）`,
      '結び: cancelled ／ step 無し（step が 1 つも動いていない。runner が取れない・始まる前の取り消しの形）',
      '（log 無し）',
    ]);
    expect(s.asked.some(a => a.includes('--log-failed'))).toBe(false);
  });

  test('Actions でない check は、log を読めないと書く。落ちた物が無ければ 1 行', () => {
    const other = seat({ 'pr checks': ok([{ name: 'codecov', bucket: 'fail', link: 'https://codecov.io/x' }]) });
    expect(watchLog(other.ctx, PR)[2]).toBe('GitHub Actions の job でないので、log は読めない（check の URL を開く）');
    const green = seat({ 'pr checks': ok([{ name: 'test', bucket: 'pass', link: JOB7 }]) });
    expect(watchLog(green.ctx, PR)).toEqual(['落ちた job は無い（pr）']);
  });

  test('main: merge の commit の回のうち、落ちた回の落ちた job を読む（pull_request の回と取り消しの回は読まない）', () => {
    const s = seat({
      'pr view': ok({ state: 'MERGED', mergeCommit: { oid: 'abc123' } }),
      'run list': ok([
        { databaseId: 43, event: 'push', conclusion: 'failure' },
        { databaseId: 44, event: 'push', conclusion: 'cancelled' },
        { databaseId: 45, event: 'pull_request', conclusion: 'failure' },
        { databaseId: 46, event: 'push', conclusion: 'success' },
      ]),
      'run view 43 --repo o/r --json jobs': ok({ jobs: [{ databaseId: 8, name: 'docs', conclusion: 'failure', url: JOB8 }, { databaseId: 9, name: 'build', conclusion: 'success' }] }),
      'api repos/o/r/actions/jobs/8': ok({ name: 'docs', conclusion: 'failure', steps: [{ name: 'Deploy', conclusion: 'failure' }] }),
      'run view --repo o/r --job 8 --log-failed': text('docs\tDeploy\t2026-12-05T03:00:00.0000000Z Error: deploy failed\n'),
    });
    expect(watchLog(s.ctx, PR, { side: 'main' })).toEqual([
      '落ちた job 1 つ（main。終わりの 60 行ずつ）',
      `== docs（${JOB8}）`,
      '結び: failure ／ 落ちた step: Deploy',
      'Error: deploy failed',
    ]);
    expect(s.asked.some(a => a.startsWith('run view 44') || a.startsWith('run view 45'))).toBe(false);
  });

  test('--job で 1 つだけ読む。merge していない PR の main・--lines の誤り・PR の URL でない字は断る', () => {
    const s = seat({
      'pr checks': ok([{ name: 'a', bucket: 'fail', link: JOB7 }, { name: 'b', bucket: 'fail', link: JOB8 }]),
      'api repos/o/r/actions/jobs/8': ok({ name: 'b', conclusion: 'failure', steps: [{ name: 's', conclusion: 'failure' }] }),
      'run view --repo o/r --job 8 --log-failed': text('b\ts\tx\n'),
      'pr view': ok({ state: 'OPEN', mergeCommit: null }),
    });
    expect(watchLog(s.ctx, PR, { job: 8 })[1]).toBe(`== b（${JOB8}）`);
    expect(watchLog(s.ctx, PR, { job: 99 })).toEqual(['job 99 は、落ちた job の中に無い（pr）']);
    expect(() => watchLog(s.ctx, PR, { side: 'main' })).toThrow(/まだ merge されていません/);
    expect(() => watchLog(s.ctx, PR, { lines: 0 })).toThrow(TpmError);
    expect(() => watchLog(s.ctx, 'o/r#7')).toThrow(/PR の URL/);
  });

  test('bareLine: job・step・時刻の頭を落とす。形の違う行はそのまま', () => {
    expect(bareLine('test\tRun tests\t2026-12-05T03:00:00.1234567Z FAIL x.test.ts')).toBe('FAIL x.test.ts');
    expect(bareLine('plain line')).toBe('plain line');
  });
});
