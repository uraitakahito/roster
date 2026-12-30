import { describe, expect, test } from 'vitest';
import { MAX_MINUTES, NONE_GRACE_MS, ONCE_LINE, WATCH_EXIT, WATCH_LOG, WATCH_MINUTES, watchGithub, watchMain, watchPr, watchRun, watchTag, type WatchRecord } from '../src/commands/watch.ts';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { TpmError } from '../src/skill-sets.ts';
import { lookChecks, lookMain, lookRun, lookTag, namedList, parsePr, RUN_GRACE_MS, span } from '../src/watch.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/o/r/pull/7';
const T0 = Date.parse('2026-11-27T12:00:00Z');

const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
/** gh pr checks は、まだの物があると 8、落ちた物があると 1 で終わるが、JSON は出す。 */
const checks = (status: number, ...buckets: string[]): ExecResult => ({ status, stdout: JSON.stringify(buckets.map((bucket, i) => ({ name: `c${i + 1}`, bucket, link: `https://x/${i + 1}` }))), stderr: '' });
const NO_CHECKS: ExecResult = { status: 1, stdout: '', stderr: 'no checks reported on the \'b\' branch' };
const DOWN: ExecResult = { status: 1, stdout: '', stderr: 'Get "https://api.github.com/x": dial tcp: connect: connection refused' };
const HTTP_502: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };

/**
 * 偽の gh と偽の時計を持つメンバー。answers は、gh の頭の 2 語（`pr checks` など）ごとの答えの並びで、聞かれるたびに 1 つ進む（最後の答えは、くり返す）。
 * sleep は、待たずに時計だけ進める。
 */
function member(answers: Record<string, ExecResult[]>) {
  const w = world();
  const asked: string[] = [];
  let now = T0;
  const slept: number[] = [];
  const ctx: Context = {
    ...w.role('AI-41', 'file:swe'),
    exec: (cmd, args) => {
      const head = `${args[0] ?? ''} ${args[1] ?? ''}`;
      asked.push(`${cmd} ${args.join(' ')}`);
      // Actions の回（たまに落ちる試験を探す所）は、答えを書かない試験では「回が無い」と答える。
      const list = answers[head] ?? (args[0] === 'api' && (args[1] ?? '').includes('/actions/runs') ? answers['actions'] ?? [ok({ workflow_runs: [] })] : answers[args[0] ?? '']);
      if (list === undefined) throw new Error(`思わぬ命令: ${cmd} ${args.join(' ')}`);
      return (list.length > 1 ? list.shift() : list[0]) as ExecResult;
    },
    now: () => new Date(now),
    sleep: (ms) => {
      slept.push(ms);
      now += ms;
      return Promise.resolve();
    },
  };
  return { ctx, asked, slept, pass: (ms: number) => void (now += ms), records: () => ctx.state.lines<WatchRecord>(WATCH_LOG) };
}

const JOB = 'https://github.com/o/r/actions/runs/42/job/7';
/** GitHub が、終わった job changes の status を in_progress のまま返す時の check（gh の bucket は pending。2026-12-16 の hexascope の回 49890155896 の形）。 */
const STUCK = [{ name: 'changes', bucket: 'pending', link: JOB }, { name: 'test', bucket: 'pass', link: 'https://github.com/o/r/actions/runs/42/job/8' }];
/** 回 42 の status と、いちばん新しい試みの job の答え。 */
const actions = (status: string, jobs: { id: number, conclusion: string | null }[]): Record<string, ExecResult[]> => ({
  'api repos/o/r/actions/runs/42': [{ status: 0, stdout: `${status}\n`, stderr: '' }],
  'api repos/o/r/actions/runs/42/jobs?filter=latest&per_page=100': [ok({ jobs: jobs.map(j => ({ ...j, status: 'in_progress' })) })],
});

/** PR の head（pr view）と branch の先（gh api …/commits/heads/…）の答え。既定は、どちらも new（追いついている）。 */
const head = (oid: string, state = 'OPEN', headRefName = 't-x/b'): ExecResult => ok({ state, headRefOid: oid, headRefName, headRepository: { name: 'r' }, headRepositoryOwner: { login: 'o' } });
const tip = (sha: string): ExecResult => ({ status: 0, stdout: `${sha}\n`, stderr: '' });
/** watch pr のメンバー: PR の head は、既定で branch の先に追いついている。 */
const prMember = (answers: Record<string, ExecResult[]>) => member({ 'pr view': [head('new')], 'api': [tip('new')], ...answers });

describe('roster watch pr', () => {
  test('まだの check が、みな通るまで聞き続け、0 で終わる', async () => {
    const s = prMember({ 'pr checks': [checks(8, 'pass', 'pending'), checks(8, 'pass', 'pending'), checks(0, 'pass', 'pass', 'skipping')] });
    const r = await watchPr(s.ctx, PR);
    expect(r).toEqual({ code: WATCH_EXIT.passed, lines: ['通った: check 3 つ（1 分 35 秒）'] });
    // 聞く間は、初めは短く、だんだん空ける。みな終わったのを見た後、間を空けてもう 1 度見てから終える。
    expect(s.slept).toEqual([20_000, 30_000, 45_000]);
    expect(s.asked.slice(0, 3)).toEqual([
      `gh pr view ${PR} --json state,headRefOid,headRefName,headRepository,headRepositoryOwner`,
      'gh api repos/o/r/commits/heads/t-x/b -q .sha',
      `gh pr checks ${PR} --json name,bucket,link`,
    ]);
    expect(s.records()).toEqual([{ at: '2026-11-27T12:00:00.000Z', kind: 'pr', target: PR, result: 'passed', code: 0, polls: 4, seconds: 95, key: 'AI-41' }]);
  });

  test('落ちた check が 1 つ分かれば、ほかがまだでも、そこで 10 で終わり、名と URL を出す', async () => {
    const s = prMember({ 'pr checks': [checks(8, 'pending', 'pending'), checks(1, 'pass', 'fail', 'pending', 'cancel')] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    // 取り消し（cancel）は落ちたに数え、名の横に「取り消し」と書き分ける（runner が取れない回を、試験の落ちと読み違えない。t-pb7b）。
    expect(r.lines).toEqual(['落ちた: c2（https://x/2）・c4（取り消し・https://x/4）', 'ほかの check: 通った 1・まだ 1（20 秒）']);
    expect(s.records()[0]?.result).toBe('failed');
  });

  test('流し直した直後（落ちた check の回に、新しい試みが動いている）は「まだ」と見て待ち、新しい試みで判じる。同じ試みの中でほかの job が動いているだけなら 10（t-q49q）', async () => {
    const link = 'https://github.com/o/r/actions/runs/42/job/7';
    const failed: ExecResult = ok([{ name: 'test', bucket: 'fail', link }, { name: 'lint', bucket: 'pass', link: 'https://x/2' }]);
    const tsv = (attempt: number, status: string): ExecResult => ({ status: 0, stdout: `${attempt}\t${status}\n`, stderr: '' });
    const rerun = prMember({ 'pr checks': [failed, checks(0, 'pass', 'pass')], 'api repos/o/r/actions/jobs/7': [tip('1')], 'api repos/o/r/actions/runs/42': [tsv(2, 'in_progress')] });
    expect((await watchPr(rerun.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    const same = prMember({ 'pr checks': [failed], 'api repos/o/r/actions/jobs/7': [tip('1')], 'api repos/o/r/actions/runs/42': [tsv(1, 'in_progress')] });
    const r = await watchPr(same.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe(`落ちた: test（${link}）`);
  });

  test('check が付かない時は、5 分待ってから 30 で終わる（通ったの 0 にしない）', async () => {
    const s = prMember({ 'pr checks': [NO_CHECKS] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.none);
    expect(r.code).not.toBe(WATCH_EXIT.passed);
    expect(r.lines[0]).toContain('check が付いていない');
    expect(r.lines[0]).toContain('通ったのではない');
    expect(s.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(NONE_GRACE_MS);
    expect(s.records()[0]).toMatchObject({ result: 'none', code: 30 });
  });

  test('check が遅れて付いた時（3 分後）は、付いた check で判じる', async () => {
    const none = Array.from({ length: 5 }, () => NO_CHECKS);
    const s = prMember({ 'pr checks': [...none, { status: 0, stdout: '[]', stderr: '' }, checks(8, 'pending'), checks(0, 'pass')] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines[0]).toMatch(/^通った: check 1 つ/);
  });

  test('push し直して head の commit が替わると、新しい commit の check（まだ）を見て待ち続ける', async () => {
    // gh pr checks は、いつも今の head の commit の check を返す。前の commit で通っていても、替わった後の「まだ」で待つ。
    const s = prMember({ 'pr checks': [checks(8, 'pass', 'pending'), checks(8, 'pending', 'pending', 'pending'), checks(0, 'pass', 'pass', 'pass')] });
    expect((await watchPr(s.ctx, PR)).lines).toEqual(['通った: check 3 つ（1 分 35 秒）']);
  });

  test('GitHub が応えない回（繋がらない・502）を挟んでも、止まらずに聞き直す', async () => {
    const s = prMember({ 'pr checks': [checks(8, 'pending'), DOWN, HTTP_502, checks(0, 'pass')] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.records()[0]?.polls).toBe(5);
  });

  test('上限（rate limit）の 403 は「応えない」に数えて聞き直す。権限の無い 403 は、聞き直さずに 1', async () => {
    const limited: ExecResult = { status: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' };
    const secondary: ExecResult = { status: 1, stdout: '', stderr: 'gh: You have exceeded a secondary rate limit. (HTTP 403)' };
    const s = prMember({ 'pr checks': [limited, secondary, checks(0, 'pass')] });
    expect((await watchPr(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    const denied = prMember({ 'pr checks': [{ status: 1, stdout: '', stderr: 'gh: Resource not accessible by integration (HTTP 403)' }] });
    expect((await watchPr(denied.ctx, PR)).code).toBe(WATCH_EXIT.error);
    expect(denied.slept).toEqual([]);
  });

  test('1 度「みな終わった」を見ても、次に check が増えていれば（遅れて付く check）、待ち続ける', async () => {
    const s = prMember({ 'pr checks': [checks(0, 'pass'), checks(8, 'pass', 'pending'), checks(0, 'pass', 'pass')] });
    const r = await watchPr(s.ctx, PR);
    expect(r.lines[0]).toMatch(/^通った: check 2 つ/);
    expect(s.records()[0]?.polls).toBe(4);
  });

  test('gh が 0 で終わったのに JSON を読めない時は、「check が無い」と言い切らずに聞き直す', async () => {
    const s = prMember({ 'pr checks': [{ status: 0, stdout: 'x', stderr: '' }, checks(0, 'pass')] });
    expect((await watchPr(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    expect(s.records()[0]?.polls).toBe(3);
  });

  test('長さを過ぎたら 20 で終わる（まだの数を出す）', async () => {
    const s = prMember({ 'pr checks': [checks(8, 'pass', 'pending', 'pending')] });
    const r = await watchPr(s.ctx, PR, { timeout: 3 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: check 3 つのうち 2 つが終わっていない/);
    expect(r.lines[0]).toContain(`roster watch pr ${PR}`);
    // 長さより早く終えない: 残りが聞く間より短ければ、残りだけ眠って、長さの所で最後に 1 度見る。
    expect(s.slept.reduce((a, b) => a + b, 0)).toBe(3 * 60_000);
    expect(s.records()[0]).toMatchObject({ result: 'timeout', code: 20, seconds: 180 });
  });

  test('みな終わったのを 1 度見た所で長さを過ぎたら、20 で終わる（字は PR の check の物）', async () => {
    const s = prMember({ 'pr checks': [checks(8, 'pending'), checks(8, 'pending'), checks(0, 'pass')] });
    const r = await watchPr(s.ctx, PR, { timeout: 0.75 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: check 1 つは終わっていたが、続けてもう 1 度は見ていない/);
    expect(r.lines[0]).not.toContain('GitHub');
  });

  test('GitHub が応えないまま長さを過ぎたら、20 で「応えない」と出す', async () => {
    const s = prMember({ 'pr checks': [DOWN] });
    const r = await watchPr(s.ctx, PR, { timeout: 2 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toContain('GitHub が応えない');
    expect(r.lines[0]).toContain('connection refused');
  });

  test('--timeout 0 は、今の様子を 1 回見て、待たずに終わる', async () => {
    const pending = prMember({ 'pr checks': [checks(8, 'pass', 'pending')] });
    expect((await watchPr(pending.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.timeout);
    expect(pending.slept).toEqual([]);
    const passed = prMember({ 'pr checks': [checks(0, 'pass')] });
    expect((await watchPr(passed.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
    const none = prMember({ 'pr checks': [NO_CHECKS] });
    expect((await watchPr(none.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.none);
    expect(none.slept).toEqual([]);
    // 1 度だけ見た見張りは、記録に once を付ける（待つ見張りと分けて数えるため。t-rx6q。待つ見張りに付かないことは、上の記録の試験が見る）
    expect([pending, passed, none].map(s => s.records()[0]?.once)).toEqual([true, true, true]);
  });

  test('PR が無い・認証が無い時は、聞き直さずに 1 で終わる', async () => {
    const s = prMember({ 'pr checks': [{ status: 1, stdout: '', stderr: 'GraphQL: Could not resolve to a PullRequest with the number of 7.' }] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.error);
    expect(r.lines[0]).toMatch(/^見張れない: /);
    expect(s.slept).toEqual([]);
    const auth = prMember({ 'pr checks': [{ status: 4, stdout: '', stderr: 'To get started with GitHub CLI, please run:  gh auth login' }] });
    expect((await watchPr(auth.ctx, PR)).code).toBe(WATCH_EXIT.error);
  });

  test('push の直後で PR の head が branch の先に追いついていない間は、前の commit の落ちた check を見ずに待つ（台帳 #340）', async () => {
    // 1 回目: PR の head は前の commit（old）、branch の先は新しい commit（new）。gh pr checks は前の commit の落ちた check を返すはず。
    const s = member({ 'pr view': [head('old'), head('new')], 'api': [tip('new')], 'pr checks': [checks(0, 'pass', 'pass')] });
    const r = await watchPr(s.ctx, PR);
    expect(r).toEqual({ code: WATCH_EXIT.passed, lines: ['通った: check 2 つ（50 秒）'] });
    // 追いついていない回は、gh pr checks を聞かない。
    expect(s.asked.filter(a => a.startsWith('gh pr checks'))).toHaveLength(2);
  });

  test('追いつかないまま長さを過ぎたら、20 で「追いついていない」と出す', async () => {
    const s = member({ 'pr view': [head('old')], 'api': [tip('new')], 'pr checks': [checks(1, 'fail')] });
    const r = await watchPr(s.ctx, PR, { timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: PR の head が、branch の先（push した commit）に追いついていない/);
    expect(s.asked.some(a => a.startsWith('gh pr checks'))).toBe(false);
  });

  test('branch が無い（merge して消した: 422・404）・head の repo が無い時は、比べずに check で判じる', async () => {
    const gone: ExecResult = { status: 1, stdout: '', stderr: 'gh: No commit found for SHA: heads/t-x/b (HTTP 422)' };
    const s = member({ 'pr view': [head('old')], 'api': [gone], 'pr checks': [checks(0, 'pass')] });
    expect((await watchPr(s.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
    const missing = member({ 'pr view': [head('old')], 'api': [{ status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' }], 'pr checks': [checks(1, 'fail')] });
    expect((await watchPr(missing.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.failed);
    const fork = member({ 'pr view': [ok({ state: 'OPEN', headRefOid: 'old', headRefName: 'b', headRepository: null, headRepositoryOwner: { login: 'f' } })], 'pr checks': [checks(0, 'pass')] });
    expect((await watchPr(fork.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
    expect(fork.asked.some(a => a.startsWith('gh api'))).toBe(false);
  });

  test('merge・close した PR は、branch の先が進んでいても比べずに check で判じる（GitHub は head を止める）', async () => {
    for (const state of ['MERGED', 'CLOSED']) {
      const s = member({ 'pr view': [head('old', state)], 'pr checks': [checks(0, 'pass')] });
      expect((await watchPr(s.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
      expect(s.asked.some(a => a.startsWith('gh api'))).toBe(false);
    }
  });

  test('head の repo を読めない（上限でない 403）時は、見張れないにせず、比べずに check で判じる', async () => {
    const denied: ExecResult = { status: 1, stdout: '', stderr: 'gh: Resource protected by organization SAML enforcement. (HTTP 403)' };
    const s = member({ 'pr view': [head('old')], 'api': [denied], 'pr checks': [checks(0, 'pass')] });
    expect((await watchPr(s.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
  });

  test('branch の名の # ・ ? ・ % は、片ごとに encode して path に入れる（/ は残す）', async () => {
    const s = member({ 'pr view': [head('new', 'OPEN', 'fix/a#12?b%c')], 'api': [tip('new')], 'pr checks': [checks(0, 'pass')] });
    await watchPr(s.ctx, PR, { timeout: 0 });
    expect(s.asked).toContain('gh api repos/o/r/commits/heads/fix/a%2312%3Fb%25c -q .sha');
  });

  test('比べの答え（pr view・branch の先）が 5xx・繋がらない・上限の時は、比べずに進まず、聞き直す', async () => {
    const limited: ExecResult = { status: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' };
    const s = member({ 'pr view': [HTTP_502, head('new')], 'api': [DOWN, limited, tip('new')], 'pr checks': [checks(0, 'pass')] });
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(s.records()[0]?.polls).toBe(5);
    // 前の commit の落ちた check が返る時でも、5xx の間に 10 にしない。
    const shaky = member({ 'pr view': [head('old')], 'api': [HTTP_502], 'pr checks': [checks(1, 'fail')] });
    const t = await watchPr(shaky.ctx, PR, { timeout: 0 });
    expect(t.code).toBe(WATCH_EXIT.timeout);
    expect(t.lines[0]).toContain('GitHub が応えない');
  });

  test('pr view の答えを読めない時は、聞き直す', async () => {
    const s = member({ 'pr view': [ok({}), head('new')], 'api': [tip('new')], 'pr checks': [checks(0, 'pass')] });
    expect((await watchPr(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    // state だけ無い答えも、「開いていない」と見て比べを飛ばさずに聞き直す。
    const noState = member({ 'pr view': [ok({ headRefOid: 'old', headRefName: 'b', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'o' } })], 'pr checks': [checks(1, 'fail')] });
    expect((await watchPr(noState.ctx, PR, { timeout: 0 })).code).toBe(WATCH_EXIT.timeout);
  });

  test('PR の URL でない字は断る', () => {
    const s = member({});
    expect(() => watchPr(s.ctx, '243')).toThrow(TpmError);
    expect(() => watchPr(s.ctx, 'https://github.com/o/r/issues/7')).toThrow(TpmError);
    expect(s.asked).toEqual([]);
  });

  test('負の長さ・数でない長さは断る', async () => {
    const s = prMember({ 'pr checks': [checks(0, 'pass')] });
    await expect(watchPr(s.ctx, PR, { timeout: -1 })).rejects.toThrow(TpmError);
    await expect(watchPr(s.ctx, PR, { timeout: Number('x') })).rejects.toThrow(TpmError);
  });

  test('長すぎる長さは、何も聞かずに断り、単位・何時間に当たるか・秒のつもりの時の打ち方を出す（t-bpkw。台帳 #1570）', async () => {
    const s = prMember({ 'pr checks': [checks(0, 'pass')] });
    await expect(watchPr(s.ctx, PR, { timeout: 560 })).rejects.toThrow('--timeout の単位は分です。560 は 9 時間 20 分に当たり、上限の 180 分（3 時間）を越えるので、見張りを始めていません。560 秒のつもりなら --timeout 10、');
    await expect(watchPr(s.ctx, PR, { timeout: MAX_MINUTES + 1 })).rejects.toThrow(TpmError);
    expect(s.asked).toEqual([]);
    expect(s.records()).toEqual([]);
  });

  test('上限ちょうどと、どの見張りの既定の長さも断らない', async () => {
    const s = prMember({ 'pr checks': [checks(0, 'pass')] });
    for (const timeout of [MAX_MINUTES, ...Object.values(WATCH_MINUTES)]) expect((await watchPr(s.ctx, PR, { timeout })).code).toBe(WATCH_EXIT.passed);
  });

  test('status が in_progress のまま残った check も、回が終わっていれば待ち続けず、結びで 0 か 10 に決める（t-bpkw。台帳 #1569）', async () => {
    const stuck = (conclusion: string) => prMember({ 'pr checks': [ok(STUCK)], ...actions('completed', [{ id: 7, conclusion }]) });
    const passed = stuck('success');
    expect(await watchPr(passed.ctx, PR)).toEqual({ code: WATCH_EXIT.passed, lines: ['通った: check 2 つ（20 秒）'] });
    const failed = await watchPr(stuck('failure').ctx, PR);
    expect(failed.code).toBe(WATCH_EXIT.failed);
    expect(failed.lines[0]).toBe(`落ちた: changes（${JOB}）`);
  });

  test('同じ check でも、回がまだ動いていれば待ち、長さを過ぎたら 20', async () => {
    const s = prMember({ 'pr checks': [ok(STUCK)], ...actions('in_progress', [{ id: 7, conclusion: 'success' }]) });
    expect((await watchPr(s.ctx, PR, { timeout: 3 })).code).toBe(WATCH_EXIT.timeout);
  });
});

/** merge は、既定では 1 時間前（回がまだ作られきっていない「merge の直後」ではない）。 */
const merged = (mergedAt = '2026-11-27T11:00:00Z'): ExecResult => ok({ state: 'MERGED', mergeCommit: { oid: 'abc123' }, mergedAt });
const run = (workflowName: string, status: string, conclusion: string, createdAt = '2026-11-27T12:00:00Z', event = 'push') => ({ workflowName, status, conclusion, event, createdAt, url: `https://x/runs/${workflowName}-${createdAt}` });

describe('roster watch pr（読むだけのメンバー。local-28）', () => {
  const as = (s: ReturnType<typeof member>, env: Record<string, string | undefined>): Context => ({ ...s.ctx, env: { ...s.ctx.env, ...env } });
  const pending = () => prMember({ 'pr checks': [checks(8, 'pass', 'pending'), checks(0, 'pass', 'pass')] });

  test.each(['staff-engineer', 'auditor'])('%s が長さを書かずに打つと、待たずに 1 度だけ見て、1 行を出す', async (role) => {
    const s = pending();
    const r = await watchPr(as(s, { ROSTER_ROLE: role }), PR);
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toBe(ONCE_LINE);
    expect(r.lines[1]).toMatch(/^まだ: check 2 つのうち 1 つが終わっていない.*ほかを先に読む/);
    expect(r.lines[1]).not.toContain('roster ask tpm');
    expect(s.slept).toEqual([]);
    expect(s.records().at(-1)).toMatchObject({ kind: 'pr', once: true, polls: 1, role });
  });

  test('読むだけのメンバーでも、--timeout を書けば、その長さで待つ', async () => {
    const s = pending();
    const r = await watchPr(as(s, { ROSTER_ROLE: 'staff-engineer' }), PR, { timeout: 5 });
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines).not.toContain(ONCE_LINE);
    expect(s.slept.length).toBeGreaterThan(0);
  });

  test('--timeout 0 は今までどおり（行は足さない）', async () => {
    const s = pending();
    const r = await watchPr(as(s, { ROSTER_ROLE: 'staff-engineer' }), PR, { timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines).not.toContain(ONCE_LINE);
  });

  test('ふつうのメンバーは今までどおり待つ', async () => {
    const s = pending();
    const r = await watchPr(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines).not.toContain(ONCE_LINE);
    expect(s.records().at(-1)?.once).toBeUndefined();
  });

  test('名簿の Key の無い session は、役の字が在っても今までどおり待つ', async () => {
    const s = pending();
    const r = await watchPr(as(s, { ROSTER_KEY: undefined, ROSTER_ROLE: 'staff-engineer' }), PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines).not.toContain(ONCE_LINE);
    expect(s.slept.length).toBeGreaterThan(0);
  });
});

describe('roster watch main', () => {
  test('merge の commit の workflow が、みな終わるまで見張る', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'in_progress', ''), run('docs', 'completed', 'success')]), ok([run('test', 'completed', 'success'), run('docs', 'completed', 'success')])] });
    const r = await watchMain(s.ctx, PR);
    expect(r).toEqual({ code: WATCH_EXIT.passed, lines: ['通った: main の workflow 2 つ（25 秒）'] });
    // 通ったのを見たら、5 秒の後に 2 度目を見る（local-28）。
    expect(s.slept).toEqual([20_000, 5_000]);
    expect(s.asked).toContain('gh run list --repo o/r --commit abc123 --limit 100 --json workflowName,status,conclusion,event,createdAt,url');
  });

  test('merge の直後で回がまだ無い時は「まだ」と見て待ち、作られたら判じる', async () => {
    const s = member({ 'pr view': [merged('2026-11-27T11:59:50Z')], 'run list': [ok([]), ok([]), ok([run('test', 'completed', 'success')])] });
    expect((await watchMain(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    // merge から 2 分の間は、在る回がみな終わっていても「まだ」（回が、まだ作られきっていないことがある）。
    expect(s.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(RUN_GRACE_MS - 10_000);
  });

  test('merge から 2 分を過ぎても回が無ければ、30（付いていない）で終わる', async () => {
    const s = member({ 'pr view': [merged('2026-11-27T11:00:00Z')], 'run list': [ok([])] });
    const r = await watchMain(s.ctx, PR, { timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.none);
    expect(r.lines[0]).toContain('main の workflow が付いていない');
  });

  test('merge から 2 分の内に 1 回だけ見ると（--timeout 0）、終わっていても「まだ」で、字は「0 つが終わっていない」にしない', async () => {
    const s = member({ 'pr view': [merged('2026-11-27T11:59:50Z')], 'run list': [ok([run('test', 'completed', 'success')])] });
    const r = await watchMain(s.ctx, PR, { timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: main の workflow 1 つは終わっているが、merge から 2 分の内/);
  });

  test('落ちた workflow が分かっても、ほかがまだ動いている間は待ち、みな終わってから 10 で終わる', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'in_progress', ''), run('docs', 'completed', 'failure')]), ok([run('test', 'in_progress', ''), run('docs', 'completed', 'failure')]), ok([run('test', 'completed', 'success'), run('docs', 'completed', 'failure')])] });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[1]).toMatch(/^ほかの main の workflow: 通った 1・まだ 0/);
    expect(s.slept).toEqual([20_000, 20_000]);
  });

  test('落ちた workflow が分かっても、merge から 2 分の内は待つ。長さを過ぎたら、分かっている所で 10', async () => {
    const fresh = member({ 'pr view': [merged('2026-11-27T11:59:50Z')], 'run list': [ok([run('docs', 'completed', 'failure')])] });
    expect((await watchMain(fresh.ctx, PR)).code).toBe(WATCH_EXIT.failed);
    expect(fresh.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(RUN_GRACE_MS - 10_000);
    const long = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'in_progress', ''), run('docs', 'completed', 'failure')])] });
    const r = await watchMain(long.ctx, PR, { timeout: 2 });
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[1]).toMatch(/まだ 1/);
  });

  test('落ちた workflow があれば 10 で終わる', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'completed', 'success'), run('docs', 'completed', 'failure')])] });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe('落ちた: docs（https://x/runs/docs-2026-11-27T12:00:00Z）');
  });

  test('始めの 10 分は 20 秒おきに聞き、その後は間を延ばす（長くて 60 秒）', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'in_progress', '')])] });
    expect((await watchMain(s.ctx, PR, { timeout: 14 })).code).toBe(WATCH_EXIT.timeout);
    expect(s.slept.slice(0, 30)).toEqual(Array.from({ length: 30 }, () => 20_000));
    expect(s.slept.slice(30)).toEqual([20_000, 30_000, 45_000, 60_000, 60_000, 25_000]);
  });

  test('1 度通った後にまた動き出したら、20 秒おきに戻る（2 度続けて見るまで通ったにしない）', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [ok([run('test', 'completed', 'success')]), ok([run('test', 'completed', 'success'), run('docs', 'in_progress', '')]), ok([run('test', 'completed', 'success'), run('docs', 'completed', 'success')])] });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines[0]).toMatch(/^通った: main の workflow 2 つ/);
    expect(s.slept).toEqual([5_000, 20_000, 5_000]);
  });

  test('merge から 2 分の内は、終わっていても 5 秒おきにせず、2 分を過ぎてから 2 度見る', async () => {
    const s = member({ 'pr view': [merged('2026-11-27T11:59:50Z')], 'run list': [ok([run('test', 'completed', 'success')])] });
    expect((await watchMain(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    expect(s.slept).toEqual([20_000, 20_000, 20_000, 20_000, 20_000, 20_000, 5_000]);
  });

  test('GitHub が応えない間は、始めの 10 分の内でも間を延ばす', async () => {
    const s = member({ 'pr view': [merged()], 'run list': [HTTP_502, HTTP_502, ok([run('test', 'completed', 'success')])] });
    expect((await watchMain(s.ctx, PR)).code).toBe(WATCH_EXIT.passed);
    expect(s.slept).toEqual([20_000, 30_000, 5_000]);
  });

  test('merge していない PR は、聞き直さずに 1 で終わる', async () => {
    const s = member({ 'pr view': [ok({ state: 'OPEN', mergeCommit: null, mergedAt: null })] });
    const r = await watchMain(s.ctx, PR);
    expect(r.code).toBe(WATCH_EXIT.error);
    expect(r.lines[0]).toContain('まだ merge されていません');
  });
});

describe('lookMain（roster report merged も使う判じ方）', () => {
  const pr = parsePr(PR);
  if (pr === undefined) throw new Error('PR の URL を読めない');
  const look = (runs: unknown[], mergedAt: string, now: number) => lookMain((_, args) => (args[1] === 'view' ? merged(mergedAt) : ok(runs)), pr, new Date(now));

  test('同じ commit に docs が 2 回（落ちた後に、流し直して通った）なら、新しい回で判じて「通った」', () => {
    const runs = [run('docs', 'completed', 'failure', '2026-11-27T12:00:00Z'), run('docs', 'completed', 'success', '2026-11-27T12:05:00Z', 'workflow_dispatch'), run('test', 'completed', 'success')];
    expect(look(runs, '2026-11-27T11:59:50Z', T0 + 600_000)).toEqual({ state: 'passed', total: 2 });
  });

  test('流し直した回が動いている間は「まだ」', () => {
    const runs = [run('docs', 'completed', 'failure', '2026-11-27T12:00:00Z'), run('docs', 'in_progress', '', '2026-11-27T12:05:00Z', 'workflow_dispatch')];
    expect(look(runs, '2026-11-27T11:59:50Z', T0 + 600_000)).toEqual({ state: 'pending', done: 0, total: 1 });
  });

  test('PR の check の回（pull_request）は数えない', () => {
    const runs = [run('test', 'completed', 'failure', '2026-11-27T11:50:00Z', 'pull_request')];
    expect(look(runs, '2026-11-27T11:00:00Z', T0)).toEqual({ state: 'none' });
  });

  test('merge から 2 分の内は、在る回がみな終わっていても「まだ」。落ちた回は、その間でも返す', () => {
    const at = '2026-11-27T12:00:00Z';
    expect(look([run('test', 'completed', 'success')], at, T0 + 60_000)).toEqual({ state: 'pending', done: 1, total: 1 });
    expect(look([run('test', 'completed', 'failure')], at, T0 + 60_000)).toMatchObject({ state: 'failed' });
    expect(look([run('test', 'completed', 'success')], at, T0 + RUN_GRACE_MS)).toEqual({ state: 'passed', total: 1 });
  });

  test('gh pr view の答えを読めない時は、「merge していない」と言い切らない（応えない）', () => {
    expect(lookMain(() => ({ status: 0, stdout: 'x', stderr: '' }), pr, new Date(T0))).toEqual({ state: 'unreachable', message: 'gh pr view の答えを読めない' });
  });

  test('回が無い: merge から 1 分なら「まだ」、3 分なら「無い」。merge の時刻が読めなければ「まだ」', () => {
    const at = '2026-11-27T12:00:00Z';
    expect(look([], at, T0 + 60_000)).toEqual({ state: 'pending', done: 0, total: 0 });
    expect(look([], at, T0 + RUN_GRACE_MS + 60_000)).toEqual({ state: 'none' });
    expect(lookMain((_, args) => (args[1] === 'view' ? ok({ state: 'MERGED', mergeCommit: { oid: 'a' } }) : ok([])), pr, new Date(T0))).toEqual({ state: 'pending', done: 0, total: 0 });
  });

  test('gh run list が読めない時は「応えない」（通った・無い、とは言わない）', () => {
    expect(lookMain((_, args) => (args[1] === 'view' ? merged() : HTTP_502), pr, new Date(T0))).toEqual({ state: 'unreachable', message: 'gh: HTTP 502: Bad Gateway' });
  });
});

describe('lookChecks', () => {
  const pr = parsePr(PR);
  if (pr === undefined) throw new Error('PR の URL を読めない');
  test('数では判じない: check が 3 つでも 5 つでも、みな終わっていれば「通った」', () => {
    expect(lookChecks(() => checks(0, 'pass', 'pass', 'skipping'), pr)).toEqual({ state: 'passed', total: 3 });
    expect(lookChecks(() => checks(0, 'pass', 'pass', 'pass', 'pass', 'pass'), pr)).toEqual({ state: 'passed', total: 5 });
  });

  test('知らない bucket は「まだ」に倒す', () => {
    expect(lookChecks(() => checks(0, 'pass', 'new-bucket'), pr)).toEqual({ state: 'pending', done: 1, total: 2 });
  });

  /** check の一覧と、Actions の答え（無い命令は GitHub が応えない）で 1 度見る。 */
  const look = (list: unknown[], answers: Record<string, ExecResult[]>) => {
    const asked: string[] = [];
    const result = lookChecks((_, args) => {
      asked.push(args.join(' '));
      return args[1] === 'checks' ? ok(list) : answers[`${args[0]} ${args[1]}`]?.[0] ?? HTTP_502;
    }, pr);
    return { result, asked };
  };
  const PENDING = { state: 'pending', done: 1, total: 2 };

  test.each([
    ['success', { state: 'passed', total: 2 }],
    ['skipped', { state: 'passed', total: 2 }],
    ['neutral', { state: 'passed', total: 2 }],
    ['failure', { state: 'failed', failed: [{ name: 'changes', url: JOB }], passed: 1, pending: 0 }],
    ['timed_out', { state: 'failed', failed: [{ name: 'changes', url: JOB }], passed: 1, pending: 0 }],
    ['cancelled', { state: 'failed', failed: [{ name: 'changes', url: JOB, cancelled: true }], passed: 1, pending: 0 }],
    ['stale', PENDING],
  ])('回が終わっていれば「まだ」の check を job の結びで判じる: %s', (conclusion, expected) => {
    expect(look(STUCK, actions('completed', [{ id: 7, conclusion }])).result).toEqual(expected);
  });

  test('動いている check を終わったと読み違えない: 回が動いている・流し直しで新しい試みに無い・結びが無い・読めない時は「まだ」', () => {
    // 回がまだ動いている（流し直した回も。回の status は、いちばん新しい試みの物）。job は聞かない。
    const running = look(STUCK, actions('in_progress', [{ id: 7, conclusion: 'success' }]));
    expect(running.result).toEqual(PENDING);
    expect(running.asked.some(a => a.includes('/jobs'))).toBe(false);
    // 流し直した回が終わっていて、check は前の試みの job（7）を指したまま。前の試みの結びで決めない。
    expect(look(STUCK, actions('completed', [{ id: 70, conclusion: 'success' }])).result).toEqual(PENDING);
    expect(look(STUCK, actions('completed', [{ id: 7, conclusion: null }])).result).toEqual(PENDING);
    expect(look(STUCK, {}).result).toEqual(PENDING);
    const { 'api repos/o/r/actions/runs/42': completed } = actions('completed', []);
    expect(look(STUCK, { 'api repos/o/r/actions/runs/42': completed ?? [] }).result).toEqual(PENDING);
  });

  test('Actions の job でない check は聞かずに「まだ」。「まだ」の物が無ければ何も足して聞かない。同じ回は 1 度だけ聞く', () => {
    const other = look([{ name: 'ext', bucket: 'pending', link: 'https://ci.example.com/1' }, STUCK[1]], {});
    expect(other.result).toEqual(PENDING);
    expect(other.asked).toHaveLength(1);
    expect(look([STUCK[1]], {}).asked).toHaveLength(1);
    const two = look([STUCK[0], { name: 'lint', bucket: 'pending', link: 'https://github.com/o/r/actions/runs/42/job/9' }], actions('completed', [{ id: 7, conclusion: 'success' }, { id: 9, conclusion: 'success' }]));
    expect(two.result).toEqual({ state: 'passed', total: 2 });
    expect(two.asked).toHaveLength(3);
  });
});

describe('roster watch github', () => {
  test('1 度応えただけでは「戻った」としない。続けて 2 度応えたら 0', async () => {
    const up: ExecResult = { status: 0, stdout: '5000\n', stderr: '' };
    const s = member({ api: [DOWN, up, HTTP_502, up, up] });
    const r = await watchGithub(s.ctx);
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines[0]).toMatch(/^戻った: GitHub が応えた/);
    expect(s.records()[0]).toMatchObject({ kind: 'github', target: 'github', polls: 5 });
    expect(s.asked[0]).toBe('gh api rate_limit -q .rate.limit');
  });

  test('--repo があれば、その repo を読めるかで見る', async () => {
    const s = member({ api: [{ status: 0, stdout: 'o/r\n', stderr: '' }] });
    expect((await watchGithub(s.ctx, { repo: 'o/r' })).code).toBe(WATCH_EXIT.passed);
    expect(s.asked[0]).toBe('gh api repos/o/r -q .full_name');
    expect(() => watchGithub(s.ctx, { repo: 'r' })).toThrow(TpmError);
  });

  test('上限（rate limit）に当たっても、止まらずに聞き直す', async () => {
    const s = member({ api: [{ status: 1, stdout: '', stderr: 'gh: API rate limit exceeded (HTTP 403)' }, { status: 0, stdout: '1', stderr: '' }] });
    expect((await watchGithub(s.ctx)).code).toBe(WATCH_EXIT.passed);
  });

  test('応えないまま長さを過ぎたら 20', async () => {
    const s = member({ api: [DOWN] });
    const r = await watchGithub(s.ctx, { timeout: 5 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toContain('roster watch github');
  });

  test('--timeout 0 は、1 回見て、応えれば 0・応えなければ 20', async () => {
    expect((await watchGithub(member({ api: [{ status: 0, stdout: '1', stderr: '' }] }).ctx, { timeout: 0 })).code).toBe(WATCH_EXIT.passed);
    expect((await watchGithub(member({ api: [DOWN] }).ctx, { timeout: 0 })).code).toBe(WATCH_EXIT.timeout);
  });
});

describe('見張りの字', () => {
  test('PR の URL を読む', () => {
    expect(parsePr('https://github.com/o/r/pull/7/files')).toEqual({ repo: 'o/r', number: 7, url: PR });
    expect(parsePr('o/r#7')).toBeUndefined();
  });

  test('秒を、分と秒にする', () => {
    expect(span(42)).toBe('42 秒');
    expect(span(252)).toBe('4 分 12 秒');
  });
});

/** tag の回。既定は、tag の commit（tagsha）の push の回で、作られたのは 1 時間前（作られきっていない、ではない）。 */
const tagRun = (workflowName: string, status: string, conclusion: string, headSha = 'tagsha', createdAt = '2026-11-27T11:00:00Z') => ({ workflowName, status, conclusion, event: 'push', createdAt, url: `https://x/runs/${workflowName}-${headSha}`, headSha });
const tagSha = (sha = 'tagsha'): ExecResult => ({ status: 0, stdout: `${sha}\n`, stderr: '' });
const NO_TAG: ExecResult = { status: 1, stdout: '', stderr: 'gh: No commit found for SHA: refs/tags/v9.9.9 (HTTP 422)' };
const REPO = 'o/r';

describe('lookTag', () => {
  const at = (iso: string): Date => new Date(iso);
  const T = at('2026-11-27T12:00:00Z');
  const gh = (...answers: ExecResult[]) => {
    const asked: string[] = [];
    const exec = (cmd: string, args: string[]): ExecResult => {
      asked.push(`${cmd} ${args.join(' ')}`);
      return answers.shift() as ExecResult;
    };
    return { asked, exec };
  };

  test('tag の commit を引き、その sha の push の回だけを、main と同じ判じ方で見る（gh に渡す字も）', () => {
    const g = gh(tagSha(), ok([tagRun('release', 'completed', 'success'), tagRun('docs', 'completed', 'success'), tagRun('release', 'completed', 'failure', 'oldsha')]));
    expect(lookTag(g.exec, REPO, 'v2.1.1', T, T)).toEqual({ state: 'passed', total: 2 });
    expect(g.asked).toEqual([
      'gh api repos/o/r/commits/refs/tags/v2.1.1 -q .sha',
      'gh run list --repo o/r --branch v2.1.1 --event push --limit 100 --json workflowName,status,conclusion,event,createdAt,url,headSha',
    ]);
  });

  test('落ちた回・まだの回（取り消された回は cancelled.test.ts）', () => {
    expect(lookTag(gh(tagSha(), ok([tagRun('release', 'completed', 'failure'), tagRun('docs', 'completed', 'success')])).exec, REPO, 'v1', T, T))
      .toEqual({ state: 'failed', failed: [{ name: 'release', url: 'https://x/runs/release-tagsha' }], passed: 1, pending: 0 });
    expect(lookTag(gh(tagSha(), ok([tagRun('release', 'in_progress', ''), tagRun('docs', 'completed', 'success')])).exec, REPO, 'v1', T, T))
      .toEqual({ state: 'pending', done: 1, total: 2 });
  });

  test('回が無い: 始めて 2 分の内は「まだ」、過ぎたら none。回が在って、作られて 2 分の内は「まだ」', () => {
    expect(lookTag(gh(tagSha(), ok([])).exec, REPO, 'v1', T, new Date(T.getTime() + RUN_GRACE_MS - 1))).toEqual({ state: 'pending', done: 0, total: 0 });
    expect(lookTag(gh(tagSha(), ok([])).exec, REPO, 'v1', T, new Date(T.getTime() + RUN_GRACE_MS))).toEqual({ state: 'none' });
    // 打ち直した tag の古い回しか無い時も、回が無いと見る。
    expect(lookTag(gh(tagSha(), ok([tagRun('release', 'completed', 'success', 'oldsha')])).exec, REPO, 'v1', T, new Date(T.getTime() + RUN_GRACE_MS))).toEqual({ state: 'none' });
    const fresh = [tagRun('release', 'completed', 'success', 'tagsha', '2026-11-27T11:59:30Z'), tagRun('docs', 'completed', 'success', 'tagsha', '2026-11-27T11:59:30Z')];
    expect(lookTag(gh(tagSha(), ok(fresh)).exec, REPO, 'v1', T, T)).toEqual({ state: 'pending', done: 2, total: 2 });
    // 始めた時刻が今でも、回が作られて 2 分を過ぎていれば判じる（古い tag を --timeout 0 で見る時）。
    expect(lookTag(gh(tagSha(), ok(fresh)).exec, REPO, 'v1', T, at('2026-11-27T12:01:31Z'))).toEqual({ state: 'passed', total: 2 });
  });

  test('tag が無い（422・404）は invalid。5xx・繋がらない・上限は unreachable', () => {
    const missing = lookTag(gh(NO_TAG).exec, REPO, 'v9.9.9', T, T);
    expect(missing.state).toBe('invalid');
    expect(missing.state === 'invalid' ? missing.message : '').toContain('tag v9.9.9 が o/r に無い');
    expect(lookTag(gh({ status: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' }).exec, REPO, 'v1', T, T).state).toBe('invalid');
    expect(lookTag(gh(HTTP_502).exec, REPO, 'v1', T, T).state).toBe('unreachable');
    expect(lookTag(gh(tagSha(), DOWN).exec, REPO, 'v1', T, T).state).toBe('unreachable');
    expect(lookTag(gh({ status: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' }).exec, REPO, 'v1', T, T).state).toBe('unreachable');
    expect(lookTag(gh(tagSha(), { status: 0, stdout: 'x', stderr: '' }).exec, REPO, 'v1', T, T).state).toBe('unreachable');
  });

  test('tag の名の / と # は、片ごとに encode して path に入れる', () => {
    const g = gh(tagSha(), ok([]));
    lookTag(g.exec, REPO, 'cli/v1#2', T, T);
    expect(g.asked[0]).toBe('gh api repos/o/r/commits/refs/tags/cli/v1%232 -q .sha');
  });
});

describe('roster watch tag', () => {
  test('落ちた回が分かっても、ほかが動いている間は待ち、みな終わってから 10 で終わる', async () => {
    const s = member({ 'api': [tagSha()], 'run list': [ok([tagRun('release', 'completed', 'failure'), tagRun('docs', 'in_progress', '')]), ok([tagRun('release', 'completed', 'failure'), tagRun('docs', 'completed', 'success')])] });
    const r = await watchTag(s.ctx, 'v2.1.1', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines).toEqual(['落ちた: release（https://x/runs/release-tagsha）', 'ほかの tag の workflow: 通った 1・まだ 0（20 秒）']);
    expect(s.records()).toEqual([{ at: '2026-11-27T12:00:00.000Z', kind: 'tag', target: 'o/r@v2.1.1', result: 'failed', code: 10, polls: 2, seconds: 20, key: 'AI-41' }]);
  });

  test('みな通ったのを、間を空けて 2 度見てから 0 で終わる', async () => {
    const s = member({ 'api': [tagSha()], 'run list': [ok([tagRun('release', 'in_progress', ''), tagRun('docs', 'completed', 'success')]), ok([tagRun('release', 'completed', 'success'), tagRun('docs', 'completed', 'success')])] });
    const r = await watchTag(s.ctx, 'v2.1.1', { repo: REPO });
    expect(r).toEqual({ code: WATCH_EXIT.passed, lines: ['通った: tag の workflow 2 つ（50 秒）'] });
  });

  test('--timeout 0 で古い tag を見ると、1 回で 0（20 にならない）', async () => {
    const s = member({ 'api': [tagSha()], 'run list': [ok([tagRun('release', 'completed', 'success'), tagRun('docs', 'completed', 'success')])] });
    expect((await watchTag(s.ctx, 'v2.1.1', { repo: REPO, timeout: 0 })).code).toBe(WATCH_EXIT.passed);
  });

  test('回の無い tag: --timeout 0 は 20（回がまだ作られていない）、既定は 5 分待って 30', async () => {
    const now = member({ 'api': [tagSha()], 'run list': [ok([])] });
    const r = await watchTag(now.ctx, 'v1', { repo: REPO, timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toMatch(/^まだ: tag の workflow の回がまだ作られていない/);
    const later = member({ 'api': [tagSha()], 'run list': [ok([])] });
    const n = await watchTag(later.ctx, 'v1', { repo: REPO });
    expect(n.code).toBe(WATCH_EXIT.none);
    expect(n.lines[0]).toContain('通ったのではない');
    expect(later.slept.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(NONE_GRACE_MS);
  });

  test('回が作られて 2 分の内に長さを過ぎたら、20 の行は「回が作られてから 2 分の内」（merge の字でない）', async () => {
    const s = member({ 'api': [tagSha()], 'run list': [ok([tagRun('release', 'completed', 'success', 'tagsha', '2026-11-27T12:00:00Z')])] });
    const r = await watchTag(s.ctx, 'v1', { repo: REPO, timeout: 0 });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toContain('回が作られてから 2 分の内');
    expect(r.lines[0]).not.toContain('merge');
    expect(r.lines[0]).toContain('roster watch tag v1 --repo o/r');
  });

  test('tag が無い時は、聞き直さずに 1 で終わる', async () => {
    const s = member({ api: [NO_TAG] });
    const r = await watchTag(s.ctx, 'v9.9.9', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.error);
    expect(r.lines[0]).toMatch(/^見張れない: tag v9.9.9 が o\/r に無い/);
    expect(s.slept).toEqual([]);
  });

  test('--repo の形の誤り・tag の名の誤りは断る', () => {
    const s = member({});
    expect(() => watchTag(s.ctx, 'v1', { repo: 'r' })).toThrow(TpmError);
    expect(() => watchTag(s.ctx, 'v1', { repo: 'https://github.com/o/r' })).toThrow(TpmError);
    expect(() => watchTag(s.ctx, '', { repo: REPO })).toThrow(TpmError);
    expect(() => watchTag(s.ctx, 'v 1', { repo: REPO })).toThrow(TpmError);
    expect(() => watchTag(s.ctx, '--repo', { repo: REPO })).toThrow(TpmError);
    expect(s.asked).toEqual([]);
  });
});

describe('lookRun', () => {
  const RUN = 'https://github.com/o/r/actions/runs/123';
  const run = (status: string, conclusion: string) => ({ workflowName: 'docs-shots', status, conclusion, event: 'workflow_dispatch', createdAt: '2026-11-27T11:00:00Z', url: RUN, headSha: 'abc' });
  const gh = (...answers: ExecResult[]) => {
    const asked: string[] = [];
    const exec = (cmd: string, args: string[]): ExecResult => {
      asked.push(`${cmd} ${args.join(' ')}`);
      return answers.shift() as ExecResult;
    };
    return { asked, exec };
  };

  test('名指した回を gh run view で読み、main と同じ判じ方で見る（gh に渡す字も）', () => {
    const g = gh(ok(run('completed', 'success')));
    expect(lookRun(g.exec, REPO, 123)).toEqual({ state: 'passed', total: 1 });
    expect(g.asked).toEqual(['gh run view 123 --repo o/r --json workflowName,status,conclusion,event,createdAt,url,headSha']);
    expect(lookRun(gh(ok(run('in_progress', ''))).exec, REPO, 123)).toEqual({ state: 'pending', done: 0, total: 1 });
    expect(lookRun(gh(ok(run('completed', 'failure'))).exec, REPO, 123)).toEqual({ state: 'failed', failed: [{ name: 'docs-shots', url: RUN }], passed: 0, pending: 0 });
  });

  test('後の回に替わった取り消しは、通ったでなく落ちた（名指した回の仕事は済んでいない）', () => {
    // job の無い取り消しは「後の回に替わった」と読まれる（cancelled.test.ts の noJobs）。
    const look = lookRun(gh(ok(run('completed', 'cancelled')), ok({ total_count: 0, jobs: [] })).exec, REPO, 123);
    expect(look).toEqual({ state: 'failed', failed: [{ name: 'docs-shots', url: RUN, cancelled: true, replaced: true }], passed: 0, pending: 0 });
    expect(look.state === 'failed' ? namedList(look.failed) : '').toBe(`docs-shots（取り消し・後の回に替わった（この回の仕事は済んでいない）・${RUN}）`);
  });

  test('回が無いは invalid。5xx・繋がらない・上限・読めない答えは unreachable', () => {
    const missing = lookRun(gh({ status: 1, stdout: '', stderr: 'could not find any workflow run with ID 9' }).exec, REPO, 9);
    expect(missing.state === 'invalid' ? missing.message : '').toContain('回 9 が o/r に無い');
    expect(lookRun(gh({ status: 1, stdout: '', stderr: 'HTTP 404: Not Found (https://api.github.com/repos/o/r/actions/runs/9)' }).exec, REPO, 9).state).toBe('invalid');
    expect(lookRun(gh(HTTP_502).exec, REPO, 9).state).toBe('unreachable');
    expect(lookRun(gh(DOWN).exec, REPO, 9).state).toBe('unreachable');
    expect(lookRun(gh({ status: 1, stdout: '', stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)' }).exec, REPO, 9).state).toBe('unreachable');
    expect(lookRun(gh({ status: 0, stdout: 'x', stderr: '' }).exec, REPO, 9).state).toBe('unreachable');
  });
});

describe('roster watch run', () => {
  const RUN = 'https://github.com/o/r/actions/runs/123';
  const run = (status: string, conclusion: string) => ok({ workflowName: 'docs-shots', status, conclusion, event: 'workflow_dispatch', createdAt: '2026-11-27T11:00:00Z', url: RUN, headSha: 'abc' });

  test('動いている回を待ち、終わったのを 2 度見てから 0 で終わる。記録の target は <repo>#<id>', async () => {
    const s = member({ 'run view': [run('queued', ''), run('in_progress', ''), run('completed', 'success')] });
    const r = await watchRun(s.ctx, '123', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.passed);
    expect(r.lines).toEqual([expect.stringMatching(/^通った: 回 1 つ（/)]);
    expect(s.records()).toEqual([expect.objectContaining({ kind: 'run', target: 'o/r#123', result: 'passed', code: 0, polls: 4 })]);
  });

  test('落ちた回は 10。回の URL で名指せば --repo は要らない', async () => {
    const s = member({ 'run view': [run('completed', 'failure')] });
    const r = await watchRun(s.ctx, `${RUN}/attempts/2`);
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toBe(`落ちた: docs-shots（${RUN}）`);
    expect(s.asked[0]).toBe('gh run view 123 --repo o/r --json workflowName,status,conclusion,event,createdAt,url,headSha');
  });

  test('画面から写した job の URL（前後の空白・--repo の大文字も）でも回の id を読む', async () => {
    const s = member({ 'run view': [run('completed', 'success')] });
    expect((await watchRun(s.ctx, ` ${RUN}/job/7 `, { repo: 'O/R' })).code).toBe(WATCH_EXIT.passed);
    expect(s.asked[0]).toContain('gh run view 123 --repo o/r');
  });

  test('後の回に替わった取り消しは、1 度目の見で 10 で終わる（2 度見を待たない）', async () => {
    const s = member({ 'run view': [run('completed', 'cancelled')], 'actions': [ok({ total_count: 0, jobs: [] })] });
    const r = await watchRun(s.ctx, '123', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.failed);
    expect(r.lines[0]).toContain('取り消し・後の回に替わった（この回の仕事は済んでいない）');
    expect(s.records()).toEqual([expect.objectContaining({ kind: 'run', result: 'failed', polls: 1 })]);
    expect(s.slept).toEqual([]);
  });

  test('長さを過ぎたら 20 で、もう 1 度打つ命令を出す。既定の長さは 60 分', async () => {
    const s = member({ 'run view': [run('in_progress', '')] });
    const r = await watchRun(s.ctx, '123', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.timeout);
    expect(r.lines[0]).toContain('roster watch run 123 --repo o/r');
    expect(s.slept.reduce((a, b) => a + b, 0)).toBe(WATCH_MINUTES.run * 60_000);
    expect(WATCH_MINUTES.run).toBe(60);
  });

  test('回が無い時は、聞き直さずに 1 で終わる', async () => {
    const s = member({ 'run view': [{ status: 1, stdout: '', stderr: 'could not find any workflow run with ID 123' }] });
    const r = await watchRun(s.ctx, '123', { repo: REPO });
    expect(r.code).toBe(WATCH_EXIT.error);
    expect(s.slept).toEqual([]);
  });

  test('id の形・--repo の無い id・URL と --repo の食い違い・長すぎる --timeout は断る（gh に聞かない）', async () => {
    const s = member({});
    expect(() => watchRun(s.ctx, 'abc', { repo: REPO })).toThrow(TpmError);
    expect(() => watchRun(s.ctx, '123')).toThrow(TpmError);
    expect(() => watchRun(s.ctx, '123', { repo: 'r' })).toThrow(TpmError);
    expect(() => watchRun(s.ctx, RUN, { repo: 'o/other' })).toThrow(TpmError);
    await expect(watchRun(s.ctx, '123', { repo: REPO, timeout: MAX_MINUTES + 1 })).rejects.toThrow(TpmError);
    expect(s.asked).toEqual([]);
  });
});
