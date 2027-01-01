import { describe, expect, test } from 'vitest';
import { findFlaky, findFlakyMerged, findPushFlaky, findsFlaky } from '../src/commands/flaky.ts';
import { PUSH_LOG, TIMED_OUT, type PushRecord } from '../src/commands/push.ts';
import { notify, reportIncident } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { jobRefOf, lookFlaky, rerunning } from '../src/flaky.ts';
import { FLAKY_TAG, readIncidents, readIncidentsAsWritten, writeIncident } from '../src/incidents.ts';
import { parsePr, type PrRef } from '../src/watch.ts';
import { BRIEF, world, type World } from './helpers.ts';

const REPO = 'o/r';
const SHA = 'abc1234def';
const PR = parsePr('https://github.com/o/r/pull/7') as PrRef;

const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const runsPath = (sha = SHA) => `repos/${REPO}/actions/runs?head_sha=${sha}&per_page=100`;
const jobsPath = (id: number, attempt?: number) => `repos/${REPO}/actions/runs/${id}${attempt === undefined ? '' : `/attempts/${attempt}`}/jobs?per_page=100`;
const run = (id: number, attempt: number, conclusion: string, more: Record<string, unknown> = {}) => ({ id, name: 'test', run_attempt: attempt, event: 'pull_request', status: 'completed', conclusion, html_url: `https://github.com/${REPO}/actions/runs/${id}`, created_at: '2026-12-04T00:00:00Z', ...more });
const jobs = (...list: [string, string][]) => ok({ jobs: list.map(([name, conclusion]) => ({ name, conclusion })) });

/** gh api の path ごとの答え（無い path は誤り）。 */
function fake(answers: Record<string, ExecResult>): { exec: Exec, asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    exec: (_cmd, args) => {
      const path = args[1] ?? '';
      asked.push(path);
      const a = answers[path];
      if (a === undefined) throw new Error(`思わぬ命令: ${args.join(' ')}`);
      return a;
    },
  };
}

describe('揺れを探す（lookFlaky）', () => {
  test('同じ回の試み 1 で落ちた job が、試み 2 で通った → 揺れ', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success')] }),
      [jobsPath(11, 2)]: jobs(['cli', 'success'], ['e2e', 'success']),
      [jobsPath(11, 1)]: jobs(['cli', 'failure'], ['e2e', 'success']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'found', finds: [{ repo: REPO, workflow: 'test', jobs: ['cli'], sha: SHA, runIds: [11], failedUrl: `https://github.com/${REPO}/actions/runs/11/attempts/1` }] });
  });

  test('時間切れ（timed_out）も揺れに数える', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success')] }),
      [jobsPath(11, 2)]: jobs(['cli', 'success']),
      [jobsPath(11, 1)]: jobs(['cli', 'timed_out']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr').state).toBe('found');
  });

  test.each(['cancelled', 'startup_failure', 'action_required'])('前の試みの結びが %s の job は数えない', (conclusion) => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success')] }),
      [jobsPath(11, 2)]: jobs(['cli', 'success']),
      [jobsPath(11, 1)]: jobs(['cli', conclusion]),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'none' });
  });

  describe('動いた後に取り消された job は、annotation を読んで分ける（AI-91）', () => {
    const LIMIT = 'The job has exceeded the maximum execution time of 20m0s';
    const REPLACED = 'Canceling since a higher priority waiting request for ci exists';
    const cut = ok({ jobs: [{ id: 7, name: 'cli', conclusion: 'cancelled', runner_name: 'GitHub Actions 1', steps: [] }] });
    const NOTES = `repos/${REPO}/check-runs/7/annotations?per_page=100`;
    const attempts = { [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success')] }), [jobsPath(11, 2)]: jobs(['cli', 'success']), [jobsPath(11, 1)]: cut };
    const dispatched = {
      [runsPath()]: ok({ workflow_runs: [run(21, 1, 'cancelled', { event: 'push' }), run(22, 1, 'success', { event: 'workflow_dispatch', created_at: '2026-12-04T00:10:00Z' })] }),
      [jobsPath(22)]: jobs(['cli', 'success']),
      [jobsPath(21)]: cut,
    };

    test.each([['同じ回の試み', attempts, 'pr', 11], ['main の workflow_dispatch の流し直し', dispatched, 'main', 21]] as const)('%s: 上限で切れて流し直しで通れば揺れ。後の回に替わった job は数えない', (_name, answers, side, id) => {
      const look = (message: string) => lookFlaky(fake({ ...answers, [NOTES]: ok([{ message }]) }).exec, REPO, SHA, side);
      expect(look(LIMIT)).toMatchObject({ state: 'found', finds: [{ jobs: ['cli'], runIds: [id] }] });
      expect(look(REPLACED)).toEqual({ state: 'none' });
    });

    test('annotation を読めない時は unreadable（揺れが無いと言い切らない）', () => {
      const f = fake({ ...attempts, [NOTES]: { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' } });
      expect(lookFlaky(f.exec, REPO, SHA, 'pr').state).toBe('unreadable');
    });
  });

  test('新しい試みで job が skipped・無い時は数えない', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success')] }),
      [jobsPath(11, 2)]: jobs(['cli', 'skipped']),
      [jobsPath(11, 1)]: jobs(['cli', 'failure'], ['gone', 'failure']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'none' });
  });

  test('試み 1・2 が続けて落ちて試み 3 で通った job は、本物の落ちとみなして数えない', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 3, 'success')] }),
      [jobsPath(11, 3)]: jobs(['cli', 'success'], ['e2e', 'success']),
      [jobsPath(11, 2)]: jobs(['cli', 'failure'], ['e2e', 'failure']),
      [jobsPath(11, 1)]: jobs(['cli', 'failure'], ['e2e', 'success']),
    });
    const look = lookFlaky(f.exec, REPO, SHA, 'pr');
    expect(look).toMatchObject({ state: 'found', finds: [{ jobs: ['e2e'] }] });
  });

  test('流し直しの無い commit は、回の一覧を 1 度引くだけ。いちばん新しい試みが通っていない回は見ない', () => {
    const f = fake({ [runsPath()]: ok({ workflow_runs: [run(11, 1, 'success'), run(12, 2, 'failure', { name: 'lint' }), run(13, 2, 'success', { status: 'in_progress', name: 'docs' })] }) });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'none' });
    expect(f.asked).toEqual([runsPath()]);
  });

  test('PR では、同じ workflow の別の回（違う run id）で通っても数えない', () => {
    const f = fake({ [runsPath()]: ok({ workflow_runs: [run(11, 1, 'failure', { created_at: '2026-12-04T00:00:00Z' }), run(12, 1, 'success', { created_at: '2026-12-04T01:00:00Z' })] }) });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'none' });
  });

  test('main では、落ちた回の後の workflow_dispatch の流し直しで通った job を数える（PR の回は見ない）', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [
        run(21, 1, 'failure', { name: 'docs', event: 'push', created_at: '2026-12-04T00:00:00Z' }),
        run(22, 1, 'success', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:10:00Z' }),
        run(23, 2, 'success', { name: 'test', event: 'pull_request' }),
      ] }),
      [jobsPath(22)]: jobs(['deploy', 'success']),
      [jobsPath(21)]: jobs(['deploy', 'failure']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'main')).toEqual({ state: 'found', finds: [{ repo: REPO, workflow: 'docs', jobs: ['deploy'], sha: SHA, runIds: [21], failedUrl: `https://github.com/${REPO}/actions/runs/21` }] });
  });

  test('main: 落ちた回の後に流し直しを 2 度打っても、いちばん新しい落ちた回と比べる。落ちた回が試みを 2 度続けて落ちていれば数えない', () => {
    const runs = (attempt: number) => ok({ workflow_runs: [
      run(21, attempt, 'failure', { name: 'docs', event: 'push', created_at: '2026-12-04T00:00:00Z' }),
      run(22, 1, 'success', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:10:00Z' }),
      run(23, 1, 'success', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:20:00Z' }),
    ] });
    const answers = { [jobsPath(23)]: jobs(['deploy', 'success']), [jobsPath(21)]: jobs(['deploy', 'failure']), [jobsPath(21, 1)]: jobs(['deploy', 'failure']) };
    expect(lookFlaky(fake({ [runsPath()]: runs(1), ...answers }).exec, REPO, SHA, 'main')).toMatchObject({ state: 'found', finds: [{ jobs: ['deploy'], runIds: [21] }] });
    expect(lookFlaky(fake({ [runsPath()]: runs(2), ...answers }).exec, REPO, SHA, 'main')).toEqual({ state: 'none' });
  });

  test('試みを 3 つ流した時は、隣り合う試みを全て見る（試み 1 で A・試み 2 で B が落ちて、試み 3 で通った）', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 3, 'success')] }),
      [jobsPath(11, 1)]: jobs(['a', 'failure'], ['b', 'success']),
      [jobsPath(11, 2)]: jobs(['a', 'success'], ['b', 'failure']),
      [jobsPath(11, 3)]: jobs(['b', 'success']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toMatchObject({ state: 'found', finds: [{ jobs: ['a', 'b'], failedUrl: `https://github.com/${REPO}/actions/runs/11/attempts/2` }] });
  });

  test('main: 回をまたいで 2 度続けて落ちた job は数えない（push の回で落ち、流し直しの 1 度目も落ち、2 度目で通った）', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [
        run(21, 1, 'failure', { name: 'docs', event: 'push', created_at: '2026-12-04T00:00:00Z' }),
        run(22, 1, 'failure', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:10:00Z' }),
        run(23, 1, 'success', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:20:00Z' }),
      ] }),
      [jobsPath(23)]: jobs(['deploy', 'success']),
      [jobsPath(22)]: jobs(['deploy', 'failure']),
      [jobsPath(21)]: jobs(['deploy', 'failure']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'main')).toEqual({ state: 'none' });
  });

  test('workflow は id で束ねる（名の同じ workflow が 2 つあっても混ぜない）', () => {
    const f = fake({
      [runsPath()]: ok({ workflow_runs: [run(11, 2, 'success', { workflow_id: 1 }), run(12, 1, 'success', { workflow_id: 2, created_at: '2026-12-04T09:00:00Z' })] }),
      [jobsPath(11, 1)]: jobs(['cli', 'failure']),
      [jobsPath(11, 2)]: jobs(['cli', 'success']),
    });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toMatchObject({ state: 'found', finds: [{ workflow: 'test', runIds: [11] }] });
  });

  test('GitHub が応えない時は unreadable（誤りで止めない）', () => {
    const f = fake({ [runsPath()]: { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' } });
    expect(lookFlaky(f.exec, REPO, SHA, 'pr')).toEqual({ state: 'unreadable', message: `${runsPath()}: gh: HTTP 502: Bad Gateway` });
  });
});

describe('流し直した直後の見張り（rerunning）', () => {
  const LINK = 'https://github.com/o/r/actions/runs/42/job/7';
  const tsv = (attempt: number, status: string): ExecResult => ({ status: 0, stdout: `${attempt}\t${status}\n`, stderr: '' });
  const line = (v: string): ExecResult => ({ status: 0, stdout: `${v}\n`, stderr: '' });
  const look = (job: ExecResult, run: ExecResult) => rerunning(fake({ 'repos/o/r/actions/jobs/7': job, 'repos/o/r/actions/runs/42': run }).exec, REPO, [LINK]);

  test('落ちた job の試みより回の試みが新しく、回が終わっていなければ true（流し直し中）', () => {
    expect(jobRefOf(LINK)).toEqual({ run: 42, job: 7 });
    expect(jobRefOf('https://x/2')).toBeUndefined();
    expect(look(line('1'), tsv(2, 'in_progress'))).toBe(true);
    expect(look(line('1'), tsv(2, 'queued'))).toBe(true);
  });

  test('同じ試みの中で、ほかの job がまだ動いているだけなら false（落ちたと分かった所で終える）', () => {
    expect(look(line('1'), tsv(1, 'in_progress'))).toBe(false);
  });

  test('新しい試みも終わった・読めない・Actions でない check は false', () => {
    expect(look(line('1'), tsv(2, 'completed'))).toBe(false);
    expect(look({ status: 1, stdout: '', stderr: 'x' }, tsv(2, 'in_progress'))).toBe(false);
    expect(rerunning(fake({}).exec, REPO, ['https://x/2', undefined])).toBe(false);
  });
});

async function started(): Promise<World & { se: ReturnType<World['role']> }> {
  const w = world();
  await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '実装', brief: BRIEF, wait: 0 });
  const se = w.role('t-x7k2', 'file:1');
  await hello(se);
  return { ...w, se };
}

/** world の偽の gh に、PR の head と、揺れた回を答えさせる。 */
function flakyRuns(w: World, sha = SHA, id = 11): void {
  w.prFields.set(PR.url, { headRefOid: sha });
  w.answers.set(`gh api ${runsPath(sha)}`, ok({ workflow_runs: [run(id, 2, 'success')] }));
  w.answers.set(`gh api ${jobsPath(id, 2)}`, jobs(['cli', 'success']));
  w.answers.set(`gh api ${jobsPath(id, 1)}`, jobs(['cli', 'failure']));
}

describe('見つけた揺れを台帳に書き、TPM メンバーに送る', () => {
  test('1 件書き、【incident】に「この job で N 件目」を載せる。同じ揺れを 2 度見ても 1 件のまま', async () => {
    const w = await started();
    flakyRuns(w);
    const lines = await findFlaky(w.se, PR, 'pr');
    expect(lines).toEqual(['たまに落ちる試験: 台帳に書いた（#1・この job で初めて）。手で書かなくてよい。TPM メンバーに送った']);
    const [i] = readIncidents(w.tpm);
    expect(i).toMatchObject({ n: 1, key: 't-x7k2', source: 'watch', type: 'reliability', tags: [FLAKY_TAG], flaky: { where: 'ci', repo: REPO, workflow: 'test', jobs: ['cli'], sha: SHA, runIds: [11] } });
    expect(i?.unsent).toBeUndefined();
    expect(w.posted('tpm').at(-1)?.text).toBe(`【incident】#1 信頼性: o/r の test / cli が、同じ commit（abc1234）で落ちた後に流し直して通った（命令が見つけた）。落ちた回 https://github.com/o/r/actions/runs/11/attempts/1（tag: ${FLAKY_TAG}）／この job で初めて`);
    const posted = w.posted('tpm').length;
    expect(await findFlaky(w.se, PR, 'pr')).toEqual([]);
    expect(readIncidents(w.tpm)).toHaveLength(1);
    expect(w.posted('tpm')).toHaveLength(posted);
  });

  test('別の commit で同じ job がまた揺れたら、2 件目と前の件の扱いを載せる', async () => {
    const w = await started();
    flakyRuns(w);
    await findFlaky(w.se, PR, 'pr');
    const first = readIncidents(w.tpm)[0];
    if (first !== undefined) writeIncident(w.tpm, { ...first, status: 'assigned', to: 'AI-70' });
    // 別の commit の回は、別の run id（回の id 1 は、id 11 の URL の字に含まれる。字の頭だけで当てない）。
    flakyRuns(w, 'fff0000aaa', 1);
    expect(await findFlaky(w.se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳に書いた（#2・この job で 2 件目（前: #1 振った AI-70））。手で書かなくてよい。TPM メンバーに送った']);
  });

  test('メンバーが回の URL を書いて手で書いた件があれば、書かない', async () => {
    const w = await started();
    flakyRuns(w);
    await reportIncident(w.se, { text: 'o/r の cli が落ちた。https://github.com/o/r/actions/runs/11。流し直して通った', type: 'reliability', tags: [FLAKY_TAG], severe: false });
    expect(await findFlaky(w.se, PR, 'pr')).toEqual([]);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('送れなかった件は unsent にし、次に同じ揺れを見た時に送りだけをやり直す（台帳は 1 件のまま）', async () => {
    const w = await started();
    flakyRuns(w);
    const se = { ...w.se, mailroom: () => Promise.reject(new Error('nats down')) };
    expect(await findFlaky(se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳に書いた（#1・この job で初めて）。手で書かなくてよい。TPM メンバーにはまだ送れていない（次に揺れを探す時に送り直す）']);
    expect(readIncidents(w.tpm)[0]?.unsent).toBe(true);
    const posted = w.posted('tpm').length;
    expect(await findFlaky(w.se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳の #1 を、TPM メンバーに送り直した']);
    expect(readIncidents(w.tpm)).toHaveLength(1);
    expect(readIncidents(w.tpm)[0]?.unsent).toBeUndefined();
    expect(w.posted('tpm')).toHaveLength(posted + 1);
  });

  test('送り直して unsent を消す時、ほかの欄は書いたままの値で残す（C2 より前の値 pm-hand を寄せた値で書き戻さない。t-pdu8）', async () => {
    const w = await started();
    flakyRuns(w);
    await findFlaky({ ...w.se, mailroom: () => Promise.reject(new Error('nats down')) }, PR, 'pr');
    const [written] = readIncidentsAsWritten(w.tpm);
    writeIncident(w.tpm, { ...written!, tags: [...written!.tags, 'pm-hand'] });
    expect(await findFlaky(w.se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳の #1 を、TPM メンバーに送り直した']);
    const [after] = readIncidentsAsWritten(w.tpm);
    expect(after?.unsent).toBeUndefined();
    expect(after?.tags).toEqual([...written!.tags, 'pm-hand']);
  });

  test('送れなかった件は、別の commit を探す時（PR の head の後に merge の commit を見る、ふつうの流れ）にも送り直す', async () => {
    const w = await started();
    flakyRuns(w);
    await findFlaky({ ...w.se, mailroom: () => Promise.reject(new Error('nats down')) }, PR, 'pr');
    expect(readIncidents(w.tpm)[0]?.unsent).toBe(true);
    expect(await findFlakyMerged(w.se, PR.url, undefined)).toEqual(['たまに落ちる試験: 台帳の #1 を、TPM メンバーに送り直した']);
    expect(readIncidents(w.tpm)[0]?.unsent).toBeUndefined();
  });

  test('探す手が思わぬ誤りを投げても、1 行にして返す（見張りの結果・report merged の行を変えない）', async () => {
    const w = await started();
    const se = {
      ...w.se,
      exec: () => {
        throw new Error('exec が落ちた');
      },
    };
    expect(await findFlaky(se, PR, 'pr')).toEqual(['たまに落ちる試験を探せなかった: exec が落ちた']);
  });

  test('手の件を同じ job と数えるのは、repo の名と job の名が語として文に在る時だけ（test・cli を、ほかの語の中で当てない）', async () => {
    const w = await started();
    await reportIncident(w.se, { text: 'other の e2e-cli-test が落ちた', type: 'reliability', tags: [FLAKY_TAG], severe: false });
    await reportIncident(w.se, { text: 'r の cli が落ちた。流し直して通った', type: 'reliability', tags: [FLAKY_TAG], severe: false });
    flakyRuns(w);
    expect(await findFlaky(w.se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳に書いた（#3・この job で 2 件目（前: #2 未決））。手で書かなくてよい。TPM メンバーに送った']);
  });

  test('まだ渡っていないメッセージがあっても、止まらずに送る（送る前の未読の検査を通さない）', async () => {
    const w = await started();
    flakyRuns(w);
    w.hold('file:1');
    await notify(w.tpm, 't-x7k2', { text: '知らせ', noReply: true });
    expect(await findFlaky(w.se, PR, 'pr')).toEqual(['たまに落ちる試験: 台帳に書いた（#1・この job で初めて）。手で書かなくてよい。TPM メンバーに送った']);
  });

  test('読むだけのメンバー（Staff Engineer・Auditor）と、メンバーでない Claude Code の session では探さない', async () => {
    const w = await started();
    flakyRuns(w);
    expect(findsFlaky(w.se)).toBe(true);
    expect(findsFlaky(w.tpm)).toBe(false);
    const staff = { ...w.se, env: { ...w.se.env, ROSTER_KEY: 't-x7k2.staff', ROSTER_ROLE: 'staff-engineer' } };
    expect(await findFlaky(staff, PR, 'pr')).toEqual([]);
    expect(findsFlaky({ ...w.se, env: { ...w.se.env, ROSTER_ROLE: 'auditor' } })).toBe(false);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('merge の後（report merged・doc-fix）: merge の commit を見る。--unchecked・PR の URL でない時は探さない', async () => {
    const w = await started();
    w.answers.set(`gh api ${runsPath('merge-sha')}`, ok({ workflow_runs: [run(21, 1, 'failure', { name: 'docs', event: 'push', created_at: '2026-12-04T00:00:00Z' }), run(22, 1, 'success', { name: 'docs', event: 'workflow_dispatch', created_at: '2026-12-04T00:10:00Z' })] }));
    w.answers.set(`gh api ${jobsPath(22)}`, jobs(['deploy', 'success']));
    w.answers.set(`gh api ${jobsPath(21)}`, jobs(['deploy', 'failure']));
    expect(await findFlakyMerged(w.se, PR.url, '手で見た')).toEqual([]);
    expect(await findFlakyMerged(w.se, '7', undefined)).toEqual([]);
    expect(await findFlakyMerged(w.se, PR.url, undefined)).toEqual(['たまに落ちる試験: 台帳に書いた（#1・この job で初めて）。手で書かなくてよい。TPM メンバーに送った']);
    expect(readIncidents(w.tpm)[0]?.flaky).toMatchObject({ workflow: 'docs', jobs: ['deploy'], sha: 'merge-sha', runIds: [21] });
  });

  test('GitHub を読めない時は 1 行だけ出し、台帳に書かない', async () => {
    const w = await started();
    w.prFields.set(PR.url, { headRefOid: SHA });
    w.answers.set(`gh api ${runsPath()}`, { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' });
    expect(await findFlaky(w.se, PR, 'pr')).toEqual([`たまに落ちる試験を探せなかった: ${runsPath()}: gh: HTTP 502: Bad Gateway`]);
    expect(readIncidents(w.tpm)).toEqual([]);
  });
});

describe('roster push の揺れ（findPushFlaky）', () => {
  const at = (m: number) => `2026-12-04T00:0${m}:00.000Z`;
  const failed = (m: number, check: Partial<PushRecord['checks'][number]>, more: Partial<PushRecord> = {}): PushRecord => ({ at: at(m), repo: REPO, target: 'b', sha: SHA, untrackedTests: [], code: 10, result: 'failed', checks: [{ name: 'cli-test', code: 1, seconds: 50, log: '/s/push/x/cli-test.log', failedTests: ['test/chrome.test.ts > 一時の profile'], ...check }, { name: 'lint', code: 0, seconds: 3 }], ...more });
  const pushed = (m: number, more: Partial<PushRecord> = {}): PushRecord => ({ at: at(m), repo: REPO, target: 'b', sha: SHA, untrackedTests: [], code: 0, result: 'pushed', checks: [{ name: 'cli-test', code: 0, seconds: 50 }, { name: 'lint', code: 0, seconds: 3 }], ...more });
  const run = async (w: World & { se: ReturnType<World['role']> }, ...records: PushRecord[]) => {
    for (const r of records) w.se.state.append(PUSH_LOG, r);
    return findPushFlaky(w.se, records.at(-1) as PushRecord);
  };

  test('同じ commit で試験の落ちの後に通った → 1 件。落ちた試験の名と log を書き、打ち直しても 1 件のまま', async () => {
    const w = await started();
    expect(await run(w, failed(1, {}), pushed(2))).toEqual(['たまに落ちる試験: 台帳に書いた（#1・この job で初めて）。手で書かなくてよい。TPM メンバーに送った']);
    expect(readIncidents(w.tpm)[0]).toMatchObject({ source: 'watch', tags: [FLAKY_TAG], text: 'o/r の roster push の確かめ cli-test（test/chrome.test.ts > 一時の profile）が、同じ commit（abc1234）で落ちた後に打ち直して通った（命令が見つけた）。落ちた回の log /s/push/x/cli-test.log', flaky: { where: 'push', repo: REPO, workflow: 'cli-test', jobs: ['test/chrome.test.ts > 一時の profile'], sha: SHA } });
    expect(await run(w, pushed(3))).toEqual([]);
    expect(readIncidents(w.tpm)).toHaveLength(1);
  });

  test('時間切れ（124）も数える', async () => {
    const w = await started();
    expect(await run(w, failed(1, { code: TIMED_OUT, timedOut: true, failedTests: undefined }), pushed(2))).toHaveLength(1);
    expect(readIncidents(w.tpm)[0]?.text).toContain('cli-test（時間切れ）');
  });

  test.each([
    ['試験の落ちの行も時間切れも無い', { failedTests: undefined }, {}],
    ['終了コード 127（命令・dir が無い）', { code: 127 }, {}],
    ['依存（node_modules）が無かった', { missingDeps: true as const }, {}],
    ['git に入っていない試験の file が違う（作りかけの試験を足した）', {}, { untrackedTests: ['test/new.test.ts'] }],
    ['sha が違う', {}, { sha: 'other' }],
    ['repo が違う', {}, { repo: 'o/other' }],
  ])('数えない: %s', async (_label, check, more) => {
    const w = await started();
    expect(await run(w, failed(1, check, more), pushed(2))).toEqual([]);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('数えない: 同じ commit で 2 度続けて落ちた確かめ（本物）・また落ちた時・前の記録が落ちでない時', async () => {
    const w = await started();
    expect(await run(w, failed(1, {}), failed(2, {}), pushed(3))).toEqual([]);
    expect(await run(w, failed(4, {}), failed(5, {}))).toEqual([]);
    expect(await run(w, pushed(6))).toEqual([]);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('間に push-failed・refused の記録が入っても、その確かめが落ちた、いちばん新しい記録と比べる', async () => {
    const w = await started();
    const between = (m: number, result: 'push-failed' | 'refused'): PushRecord => ({ ...pushed(m), code: result === 'refused' ? 1 : 2, result });
    expect(await run(w, failed(1, {}), between(2, 'push-failed'), between(3, 'refused'), pushed(4))).toHaveLength(1);
  });

  test('確かめごとに比べる: 1 度目に A が落ち、2 度目に A は通って B が落ち、3 度目に push した → A も B も拾う', async () => {
    const w = await started();
    const ab = (m: number, a: number, b: number): PushRecord => ({ ...failed(m, {}), checks: [
      { name: 'a', code: a, seconds: 1, ...(a === 0 ? {} : { failedTests: ['test/a.test.ts > x'] }) },
      { name: 'b', code: b, seconds: 1, ...(b === 0 ? {} : { failedTests: ['test/b.test.ts > y'] }) },
    ] });
    const ok3: PushRecord = { ...pushed(3), checks: [{ name: 'a', code: 0, seconds: 1 }, { name: 'b', code: 0, seconds: 1 }] };
    expect(await run(w, ab(1, 1, 0), ab(2, 0, 1), ok3)).toHaveLength(2);
    expect(readIncidents(w.tpm).map(i => i.flaky?.workflow)).toEqual(['a', 'b']);
  });

  test('前の落ちが無い push でも、送れていない命令の件は送り直す', async () => {
    const w = await started();
    flakyRuns(w);
    await findFlaky({ ...w.se, mailroom: () => Promise.reject(new Error('nats down')) }, PR, 'pr');
    expect(await findPushFlaky(w.se, pushed(1))).toEqual(['たまに落ちる試験: 台帳の #1 を、TPM メンバーに送り直した']);
  });

  test('読むだけのメンバー・git に入っていない試験の file を記録していない前のバージョンの記録では探さない', async () => {
    const w = await started();
    const staff = { ...w.se, env: { ...w.se.env, ROSTER_ROLE: 'staff-engineer' } };
    w.se.state.append(PUSH_LOG, failed(1, {}));
    expect(await findPushFlaky(staff, pushed(2))).toEqual([]);
    const old = pushed(3);
    delete old.untrackedTests;
    expect(await findPushFlaky(w.se, old)).toEqual([]);
  });
});
