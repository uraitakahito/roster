// roster ship（t-pb7b）: PR の CI を待ち、全て通った時だけ merge し、main の workflow を待つ。
// gh は偽の exec（命令の形で答えを分け、聞かれるたびに並びを 1 つ進める）と偽の時計で動かし、終了コード・merge を打ったか・記録を見る。
import { describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import type { Review } from '../src/reviews.ts';
import { SHIP_EXIT, STATE_TRIES, ship } from '../src/commands/ship.ts';
import { WATCH_LOG, type WatchRecord } from '../src/commands/watch.ts';
import { TpmError } from '../src/skill-sets.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/o/r/pull/7';
const H1 = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b';
const H2 = '5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e';
const T0 = Date.parse('2026-11-27T12:00:00Z');

const ok = (value: unknown): ExecResult => ({ status: 0, stdout: JSON.stringify(value), stderr: '' });
const text = (s: string): ExecResult => ({ status: 0, stdout: `${s}\n`, stderr: '' });
const checks = (status: number, ...buckets: string[]): ExecResult => ({ status, stdout: JSON.stringify(buckets.map((bucket, i) => ({ name: `c${i + 1}`, bucket, link: `https://x/${i + 1}` }))), stderr: '' });
const NO_CHECKS: ExecResult = { status: 1, stdout: '', stderr: 'no checks reported on the \'b\' branch' };
const run = (workflowName: string, status: string, conclusion: string) => ({ workflowName, status, conclusion, event: 'push', createdAt: '2026-11-27T12:00:00Z', url: `https://x/runs/${workflowName}` });
/** merge の後の PR（merge は 1 時間前。main の回の作られきるのを待たない）。 */
const MERGED = ok({ state: 'MERGED', mergeCommit: { oid: 'abc123' }, mergedAt: '2026-11-27T11:00:00Z' });

type Answers = Partial<Record<'judge' | 'head' | 'tip' | 'checks' | 'merge' | 'state' | 'mergeable' | 'main' | 'runs' | 'methods', ExecResult[]>>;

/** 命令の形から、答えの並びの名を決める。 */
function routeOf(args: string[]): keyof Answers | 'actions' | undefined {
  const [a, b] = args;
  const json = args[args.indexOf('--json') + 1] ?? '';
  if (a === 'pr' && b === 'view') {
    if (json === 'state,headRefOid,isDraft') return 'judge';
    if (json.startsWith('state,headRefOid,headRefName')) return 'head';
    if (json === 'state,mergeCommit,mergedAt') return 'main';
    if (json === 'state') return 'state';
    if (json === 'mergeable') return 'mergeable';
  }
  if (a === 'pr' && b === 'checks') return 'checks';
  if (a === 'pr' && b === 'merge') return 'merge';
  if (a === 'run' && b === 'list') return 'runs';
  if (a === 'api' && (b ?? '').includes('/commits/heads/')) return 'tip';
  if (a === 'api' && (b ?? '').includes('/actions/')) return 'actions';
  if (a === 'api' && b === 'repos/o/r') return 'methods';
  return undefined;
}

/** 頼み #1 が「Approved」で H1 を見て、PR の head も H1 のメンバー。answers で答えを替える。 */
function member(answers: Answers = {}, review: Partial<Review> = {}, env: Record<string, string> = {}, actions: (path: string) => ExecResult = () => ok({ workflow_runs: [], jobs: [] })) {
  const w = world();
  const base = w.role('AI-41', 'file:swe');
  const asked: string[][] = [];
  let now = T0;
  const all: Required<Answers> = {
    judge: [ok({ state: 'OPEN', headRefOid: H1, isDraft: false })],
    head: [ok({ state: 'OPEN', headRefOid: H1, headRefName: 'ai-41/b', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'o' } })],
    tip: [text(H1)],
    checks: [checks(0, 'pass', 'pass')],
    merge: [text('')],
    state: [text('MERGED')],
    mergeable: [text('MERGEABLE')],
    main: [MERGED],
    runs: [ok([run('test', 'completed', 'success')])],
    methods: [ok({ merge: true, squash: true, rebase: true })],
    ...answers,
  };
  const ctx: Context = {
    ...base,
    env: { ...base.env, ...env },
    exec: (cmd, args) => {
      asked.push(args);
      const route = routeOf(args);
      if (route === 'actions') return actions(args[1] ?? '');
      const list = route === undefined ? undefined : all[route];
      if (list === undefined) throw new Error(`思わぬ命令: ${cmd} ${args.join(' ')}`);
      return (list.length > 1 ? list.shift() : list[0]) as ExecResult;
    },
    now: () => new Date(now),
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
  };
  ctx.state.write('reviews/1.jsonc', { n: 1, key: 'AI-41', url: PR, by: 'SWE AI-41', askedAt: '2026-11-27T11:00:00.000Z', verdict: 'approve', head: H1, ...review });
  return {
    ctx,
    merges: () => asked.filter(a => a[0] === 'pr' && a[1] === 'merge'),
    watched: () => asked.filter(a => a[0] === 'pr' && a[1] === 'checks').length,
    records: () => ctx.state.lines<WatchRecord>(WATCH_LOG),
  };
}

const go = (s: ReturnType<typeof member>, timeout?: number) => ship(s.ctx, PR, { method: 'squash', ...(timeout === undefined ? {} : { timeout }) });

describe('roster ship', () => {
  test('CI が全て通れば merge し、main の workflow も通って 0。merge は --match-head-commit で 1 度だけ打つ', async () => {
    const s = member({ checks: [checks(8, 'pass', 'pending'), checks(0, 'pass', 'pass')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.passed);
    expect(s.merges()).toEqual([['pr', 'merge', PR, '--match-head-commit', H1, '--squash']]);
    expect(r.lines).toContain(`merge した: ${PR}（--squash・1a2b3c4）`);
    expect(r.lines.some(l => l.startsWith('通った: main の workflow 1 つ'))).toBe(true);
    expect(r.lines.at(-1)).toBe(`次: roster report merged --pr ${PR} --note "<一言>"`);
    const kinds = s.records().map(x => x.kind);
    expect(kinds).toEqual(['pr', 'main', 'ship']);
    expect(s.records().at(-1)).toMatchObject({ kind: 'ship', target: PR, result: 'passed', code: 0, merged: true, key: 'AI-41' });
  });

  test('CI が落ちたら 10 で、merge しない', async () => {
    const s = member({ checks: [checks(1, 'pass', 'fail')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.failed);
    expect(s.merges()).toEqual([]);
    expect(r.lines).toContain('merge していない');
    expect(r.lines.at(-1)).toBe(`次: merge していない。落ちた所は skill ship-read を ${PR} で呼んで読み、protocol.md の「たまに落ちる試験」のとおり、揺れなら 1 度だけ流し直す。直したら見直しを頼み、roster ship を打ち直す`);
    expect(s.records().at(-1)).toMatchObject({ kind: 'ship', result: 'failed', code: 10, merged: false });
  });

  test('merge の後の main で見張りが流し直しきって 11 で終わった時も、手で流し直さず roster ask tpm と出す（AI-79。review-2 の指摘 3）', async () => {
    const runUrl = 'https://github.com/o/r/actions/runs/42';
    const s = member({ runs: [ok([{ workflowName: 'ci', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2026-11-27T12:00:00Z', url: runUrl }])] });
    const job = (id: number, attempt: number) => ({ id, name: 'cli', run_id: 42, run_attempt: attempt, status: 'completed', conclusion: 'cancelled', runner_name: '', steps: [], head_sha: H1, workflow_name: 'ci' });
    const note = ok([{ message: 'The job was not acquired by Runner of type hosted even after multiple attempts' }]);
    const answers: Record<string, ExecResult> = {
      'api repos/o/r/actions/runs/42/jobs?per_page=100': ok({ jobs: [job(9, 3)] }),
      'api repos/o/r/actions/runs/42': ok({ id: 42, name: 'ci', run_attempt: 3, status: 'completed', html_url: runUrl, head_sha: H1 }),
    };
    for (const k of [1, 2, 3]) {
      answers[`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`] = ok({ jobs: [job(6 + k, k)] });
      answers[`api repos/o/r/check-runs/${6 + k}/annotations`] = note;
    }
    const inner = s.ctx.exec;
    s.ctx.exec = (cmd, args, options) => answers[args.join(' ')] ?? inner(cmd, args, options);
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.mainFailed);
    expect(r.lines.some(l => l.startsWith('runner が付かない取り消しが 3 度続いた'))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge した。main の runner が付かない取り消しを、見張りが 2 度流し直しても付かなかった（外の障害）。手では流し直さず、roster ask tpm で知らせてから roster report merged。TPM メンバーが打ち直すと決めるまで、見張りを打ち直さない');
  });

  test('runner が付かない取り消しを見張りが流し直しきって 10 で終わった時は、手で流し直さず roster ask tpm と出す（AI-79）', async () => {
    const link = 'https://github.com/o/r/actions/runs/42/job/9';
    const s = member({ checks: [ok([{ name: 'cli', bucket: 'cancel', link }])] });
    const job = (id: number, attempt: number) => ({ id, name: 'cli', run_id: 42, run_attempt: attempt, status: 'completed', conclusion: 'cancelled', runner_name: '', steps: [], head_sha: H1, workflow_name: 'ci' });
    const note = ok([{ message: 'The job was not acquired by Runner of type hosted even after multiple attempts' }]);
    const answers: Record<string, ExecResult> = {
      'api repos/o/r/actions/jobs/9 -q .run_attempt': text('3'),
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': text('3\tcompleted'),
      'api repos/o/r/actions/jobs/9': ok(job(9, 3)),
      'api repos/o/r/actions/runs/42': ok({ id: 42, name: 'ci', run_attempt: 3, status: 'completed', html_url: 'https://github.com/o/r/actions/runs/42', head_sha: H1 }),
    };
    for (const k of [1, 2, 3]) {
      answers[`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`] = ok({ jobs: [job(6 + k, k)] });
      answers[`api repos/o/r/check-runs/${6 + k}/annotations`] = note;
      answers[`api repos/o/r/check-runs/${6 + k}/annotations?per_page=100`] = note;
    }
    const inner = s.ctx.exec;
    s.ctx.exec = (cmd, args, options) => answers[args.join(' ')] ?? inner(cmd, args, options);
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.failed);
    expect(s.merges()).toEqual([]);
    expect(r.lines.some(l => l.startsWith('runner が付かない取り消しが 3 度続いた'))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge していない。runner が付かない取り消しを、見張りが 2 度流し直しても付かなかった（外の障害）。手では流し直さず、roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない');
  });

  test('action の取り落としを見張りが流し直しきって 10 で終わった時は、取り落としの字で roster ask tpm と出す（AI-124）', async () => {
    const link = 'https://github.com/o/r/actions/runs/42/job/9';
    const s = member({ checks: [ok([{ name: 'deploy', bucket: 'fail', link }])] });
    const job = (id: number, attempt: number) => ({ id, name: 'deploy', run_id: 42, run_attempt: attempt, status: 'completed', conclusion: 'failure', runner_name: 'GitHub Actions 1', steps: [{ name: 'Set up job', conclusion: 'failure' }], head_sha: H1, workflow_name: 'docs' });
    const note = ok([{ message: 'Failed to download archive \'https://codeload.github.com/a/b/tar.gz/0123\' after 3 attempts.' }]);
    const answers: Record<string, ExecResult> = {
      'api repos/o/r/actions/jobs/9 -q .run_attempt': text('3'),
      'api repos/o/r/actions/runs/42 -q [.run_attempt, .status] | @tsv': text('3\tcompleted'),
      'api repos/o/r/actions/jobs/9': ok(job(9, 3)),
      'api repos/o/r/actions/runs/42': ok({ id: 42, name: 'docs', run_attempt: 3, status: 'completed', html_url: 'https://github.com/o/r/actions/runs/42', head_sha: H1 }),
    };
    for (const k of [1, 2, 3]) {
      answers[`api repos/o/r/actions/runs/42/attempts/${k}/jobs?per_page=100`] = ok({ jobs: [job(6 + k, k)] });
      answers[`api repos/o/r/check-runs/${6 + k}/annotations`] = note;
    }
    const inner = s.ctx.exec;
    s.ctx.exec = (cmd, args, options) => answers[args.join(' ')] ?? inner(cmd, args, options);
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.failed);
    expect(s.merges()).toEqual([]);
    expect(r.lines.some(l => l.startsWith('action の取り落としが 3 度続いた'))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge していない。action の取り落としを、見張りが 2 度流し直しても取れなかった（外の障害）。手では流し直さず、roster ask tpm で知らせる。TPM メンバーが打ち直すと決めるまで、roster ship も見張りも打ち直さない');
  });

  test('外の障害で落ちた main の回に後の回が在れば、流し直さず 11 で、手でも流し直さない次の手を出す（AI-124）', async () => {
    const runUrl = 'https://github.com/o/r/actions/runs/42';
    const s = member({ runs: [ok([{ workflowName: 'docs', status: 'completed', conclusion: 'failure', event: 'push', createdAt: '2026-11-27T12:00:00Z', url: runUrl }])] });
    const answers: Record<string, ExecResult> = {
      'api repos/o/r/actions/runs/42/jobs?per_page=100': ok({ jobs: [{ id: 7, name: 'deploy', run_id: 42, run_attempt: 1, status: 'completed', conclusion: 'failure', runner_name: 'GitHub Actions 1', steps: [{ name: 'Set up job', conclusion: 'failure' }], head_sha: H1, workflow_name: 'docs' }] }),
      'api repos/o/r/check-runs/7/annotations': ok([{ message: 'Failed to download archive \'https://codeload.github.com/a/b/tar.gz/0123\' after 3 attempts.' }]),
      'api repos/o/r/actions/runs/42': ok({ id: 42, name: 'docs', run_attempt: 1, status: 'completed', html_url: runUrl, head_sha: H1, workflow_id: 5, head_branch: 'main', created_at: '2026-11-27T12:00:00Z' }),
      'api repos/o/r/actions/workflows/5/runs?branch=main&per_page=20': ok({ workflow_runs: [{ id: 43, created_at: '2026-11-27T12:03:00Z', head_sha: 'later5678', html_url: 'https://github.com/o/r/actions/runs/43' }] }),
    };
    const inner = s.ctx.exec;
    s.ctx.exec = (cmd, args, options) => answers[args.join(' ')] ?? inner(cmd, args, options);
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.mainFailed);
    expect(r.lines.some(l => l.startsWith('外の障害で落ちたが、流し直さない: '))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge した。落ちた main の回は外の障害で、後の回が在るので流し直さない（上の行）。手でも流し直さず、後の回の URL と結果を一言に書いて roster report merged --pr https://github.com/o/r/pull/7');
  });

  test('取り消し（cancel）だけでも 10 で merge せず、取り消しと書き分ける（#943 の形）', async () => {
    const s = member({ checks: [checks(1, 'pass', 'cancel')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.failed);
    expect(s.merges()).toEqual([]);
    expect(r.lines[0]).toBe('落ちた: c2（取り消し・https://x/2）');
  });

  test('check が付かない時は 30 で、merge しない（通ったにしない）', async () => {
    const s = member({ checks: [NO_CHECKS] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.none);
    expect(s.merges()).toEqual([]);
    expect(r.lines.at(-1)).toBe(`次: merge していない。repo に PR で動く workflow が在るはずなら、roster ship ${PR} をもう 1 度`);
  });

  test('check が付かず、PR が main とぶつかっている（CONFLICTING）時は、もう 1 度見張るでなく main を取り込む手を出す（t-9kat。roster #473）', async () => {
    const s = member({ checks: [NO_CHECKS], mergeable: [text('CONFLICTING')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.none);
    expect(s.merges()).toEqual([]);
    expect(r.lines.at(-1)).toBe(`次: merge していない。PR が main とぶつかっていて、CI が動かない（もう 1 度見張っても付かない）。origin/main を取り込み（merge か rebase）、ぶつかりを直して roster push で push し、見直しを頼んでから roster ship ${PR} を打ち直す`);
  });

  test('mergeable が初め UNKNOWN でも、読み直して CONFLICTING なら main を取り込む手（review-1 の指摘 3）', async () => {
    const r = await go(member({ checks: [NO_CHECKS], mergeable: [text('UNKNOWN'), text('CONFLICTING')] }));
    expect(r.lines.at(-1)).toMatch(/^次: merge していない。PR が main とぶつかっていて/);
  });

  test('ぶつかりを読めない（gh が落ちた・UNKNOWN）時は、今までどおりの 30 の手', async () => {
    for (const answer of [text('UNKNOWN'), { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' }]) {
      const r = await go(member({ checks: [NO_CHECKS], mergeable: [answer] }));
      expect(r.lines.at(-1)).toBe(`次: merge していない。repo に PR で動く workflow が在るはずなら、roster ship ${PR} をもう 1 度`);
    }
  });

  test('merge が GitHub の 5xx・GraphQL の誤りで落ちて merge していない 1 なら、次の手に roster watch github を出す（t-9kat。glossary #24・roster #451）', async () => {
    const errors = [
      'gh: HTTP 504: 504 Gateway Timeout (https://api.github.com/graphql)',
      'GraphQL: Something went wrong while executing your query. Please include `C0DE:1234` when reporting this issue.',
      'Post "https://api.github.com/graphql": context deadline exceeded (Client.Timeout exceeded while awaiting headers)',
      'GraphQL: We couldn\'t respond to your request in time. Sorry about that.',
    ];
    for (const stderr of errors) {
      const s = member({ merge: [{ status: 1, stdout: '', stderr }], state: [text('OPEN')] });
      const r = await go(s);
      expect(r.code).toBe(SHIP_EXIT.error);
      expect(r.lines.at(-1)).toBe(`次: merge していない。GitHub が一時に応えない（5xx・GraphQL の誤り）。roster watch github を裏で起こして戻りを待ち、0 で終わったら roster ship ${PR} を打ち直す（戻った後も同じ誤りで落ちるなら、続けて打ち直さず roster ask tpm）`);
    }
  });

  test('merge の直前の確かめが 2 度とも 5xx で読めない 1 でも、roster watch github を出す', async () => {
    const down: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
    const s = member({ judge: [ok({ state: 'OPEN', headRefOid: H1, isDraft: false }), down] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(s.merges()).toEqual([]);
    expect(r.lines.at(-1)).toMatch(/^次: merge していない。GitHub が一時に応えない.*roster watch github/);
  });

  test('GitHub の誤りでない断り（ぶつかり・決まり）の 1 は、今までどおりの手', async () => {
    const s = member({ merge: [{ status: 1, stdout: '', stderr: 'GraphQL: Pull request is not mergeable (mergePullRequest)' }], state: [text('OPEN')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(r.lines.at(-1)).toBe('次: merge していない。上の訳を直してから打ち直す');
  });

  test('見張りの行（揺れの探し）に 5xx の字があっても、断った訳が GitHub の誤りでなければ今までの手（review-1 の指摘 1）', async () => {
    const s = member({ merge: [{ status: 1, stdout: '', stderr: 'GraphQL: Base branch was modified. Review and try the merge again. (mergePullRequest)' }], state: [text('OPEN')] });
    const inner = s.ctx.exec;
    s.ctx.exec = (cmd, args, options) => {
      if (args.join(' ') === `pr view ${PR} --json headRefOid`) return ok({ headRefOid: H1 });
      return args[0] === 'api' && (args[1] ?? '').includes('/actions/') ? { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' } : inner(cmd, args, options);
    };
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(r.lines.some(l => l.includes('HTTP 502'))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge していない。上の訳を直してから打ち直す');
  });

  test('merge の直前の確かめが、1 度目は本当の断り・2 度目は 5xx なら、本当の訳を残して今までの手（review-1 の指摘 1）', async () => {
    const s = member({ judge: [ok({ state: 'OPEN', headRefOid: H1, isDraft: false }), ok({ state: 'OPEN', headRefOid: H2, isDraft: false }), { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' }] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(r.lines.some(l => l.includes('レビューの後に commit が入った'))).toBe(true);
    expect(r.lines.at(-1)).toBe('次: merge していない。上の訳を直してから打ち直す');
  });

  test('始める前の確かめが GitHub の誤りで読めない時は、断りの字に roster watch github の手を足す（ほかの断りには足さない）', async () => {
    const s = member({ judge: [{ status: 1, stdout: '', stderr: 'GraphQL: Something went wrong while executing your query.' }] });
    const e = await go(s).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TpmError);
    const lines = (e as TpmError).message.split('\n');
    expect(lines[0]).toMatch(/^PR を gh で読めません。merge していません: GraphQL: Something went wrong/);
    expect(lines[1]).toMatch(/^次: merge していない。GitHub が一時に応えない.*roster watch github/);
    expect(s.watched()).toBe(0);
    await expect(go(member({}, { verdict: undefined }))).rejects.toThrow(/^レビュー #1 の判定がまだです[^\n]*$/);
  });

  test('判定が無い・判定待ち・head が違う時は、CI を待たずに断る（TpmError・1）', async () => {
    const pending = member({}, { verdict: undefined });
    await expect(go(pending)).rejects.toThrow(/^レビュー #1 の判定がまだです/);
    expect(pending.watched()).toBe(0);
    const pushed = member({ judge: [ok({ state: 'OPEN', headRefOid: H2, isDraft: false })] });
    await expect(go(pushed)).rejects.toThrow(/レビューの後に commit が入った/);
    expect(pushed.watched()).toBe(0);
    expect(pushed.merges()).toEqual([]);
  });

  test('方法の旗が無く、repo が方法をいくつも許す時は、CI を待たずに断る（TpmError・1。t-mvc6）。1 つだけ許すなら、それで merge する', async () => {
    const many = member();
    await expect(ship(many.ctx, PR)).rejects.toThrow(new TpmError('repo が許す merge の方法がいくつもあります（merge・squash・rebase）。--merge・--squash・--rebase のどれかを付けて打ち直してください。merge していません'));
    expect(many.watched()).toBe(0);
    expect(many.merges()).toEqual([]);
    expect(many.records()).toEqual([]);
    const only = member({ methods: [ok({ merge: false, squash: false, rebase: true })] });
    const r = await ship(only.ctx, PR);
    expect(r.code).toBe(SHIP_EXIT.passed);
    expect(only.merges()).toEqual([['pr', 'merge', PR, '--match-head-commit', H1, '--rebase']]);
  });

  test('Staff Engineer メンバーと HUMAN の直下の役（Auditor・Managing Editor）が打つと断る（merge しない）', async () => {
    for (const role of ['staff-engineer', 'auditor', 'managing-editor']) {
      const s = member({}, {}, { ROSTER_ROLE: role });
      await expect(go(s)).rejects.toThrow(/は roster ship を打ちません/);
      expect(s.merges()).toEqual([]);
    }
  });

  test('CI を待つ間に push があり head が替わったら、merge の直前の確かめで 1（merge しない）', async () => {
    const s = member({ judge: [ok({ state: 'OPEN', headRefOid: H1, isDraft: false }), ok({ state: 'OPEN', headRefOid: H2, isDraft: false })] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(s.merges()).toEqual([]);
    expect(r.lines.some(l => l.includes('レビューの後に commit が入った'))).toBe(true);
    expect(s.records().at(-1)).toMatchObject({ code: 1, merged: false });
  });

  test('merge の命令が落ちても PR が merge 済みなら、main を待つ道へ進む。merge されていなければ 1', async () => {
    const down: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
    const done = member({ merge: [down], state: [text('MERGED')] });
    const r = await go(done);
    expect(r.code).toBe(SHIP_EXIT.passed);
    expect(r.lines.some(l => l.startsWith('gh pr merge は落ちたが、PR は merge 済みだった'))).toBe(true);
    const notDone = member({ merge: [down], state: [text('OPEN')] });
    const r2 = await go(notDone);
    expect(r2.code).toBe(SHIP_EXIT.error);
    expect(r2.lines.some(l => l.startsWith('gh pr merge が通りませんでした'))).toBe(true);
    expect(notDone.records().at(-1)).toMatchObject({ code: 1, merged: false });
  });

  test('merge の後の state の読みが 5xx でも、間を空けて読み直し、MERGED が見えたら merge した道へ（review-4 の #1）', async () => {
    const down: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
    const s = member({ merge: [down], state: [down, down, text('MERGED')] });
    expect((await go(s)).code).toBe(SHIP_EXIT.passed);
  });

  test('state を一度も読めなければ 13（merge したか分からない）で、merge したかを記録しない', async () => {
    const down: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
    const s = member({ merge: [down], state: [down] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.unknown);
    expect(r.lines.some(l => l.includes(`PR の state を ${STATE_TRIES} 度読めなかった`))).toBe(true);
    expect(r.lines.at(-1)).toMatch(/^次: merge したか分からない。gh pr view/);
    const rec = s.records().at(-1);
    expect(rec).toMatchObject({ kind: 'ship', code: 13, result: 'invalid' });
    expect(rec?.merged).toBeUndefined();
  });

  test('merge の命令が 0 でも PR が OPEN のまま（merge queue に積んだだけ）なら、merge していない 1 で main を見張らない（review-4 の #2）', async () => {
    const s = member({ state: [text('OPEN')] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(r.lines.some(l => l.includes('merge queue に積んだだけ'))).toBe(true);
    expect(s.records().map(x => x.kind)).toEqual(['pr', 'ship']);
    expect(s.records().at(-1)).toMatchObject({ merged: false });
  });

  test('長さを過ぎた・付いていない時の行は roster ship を打ち直すよう書く（roster watch pr と食い違えない。review-4 の #4）', async () => {
    const s = member({ checks: [NO_CHECKS] });
    const r = await go(s);
    expect(r.lines.join('\n')).not.toContain('roster watch pr');
    expect(r.lines[0]).toContain(`roster ship ${PR}`);
  });

  test('CI を待つ間に PR が閉じられ、見張りが断ったら（TpmError）、ship の行を書いて 1', async () => {
    const s = member({ head: [ok({ state: 'CLOSED', headRefOid: H1, headRefName: 'ai-41/b', headRepository: { name: 'r' }, headRepositoryOwner: { login: 'o' } })], checks: [{ status: 1, stdout: '', stderr: 'gh: Could not resolve to a PullRequest (HTTP 404)' }] });
    const r = await go(s);
    expect(r.code).toBe(SHIP_EXIT.error);
    expect(s.merges()).toEqual([]);
    expect(s.records().at(-1)).toMatchObject({ kind: 'ship', code: 1, merged: false });
  });

  test('merge の直前の確かめは、1 度の読み誤り（5xx）ならやり直して通す。方法は始めに決めた物を使う', async () => {
    const down: ExecResult = { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' };
    const open = ok({ state: 'OPEN', headRefOid: H1, isDraft: false });
    const s = member({ judge: [open, down, open] });
    expect((await go(s)).code).toBe(SHIP_EXIT.passed);
    expect(s.merges()).toHaveLength(1);
  });

  test('merge した後に main が落ちたら 11、見張れなければ 12、workflow が無ければ 31', async () => {
    const failed = member({ runs: [ok([run('test', 'completed', 'failure')])] });
    expect((await go(failed)).code).toBe(SHIP_EXIT.mainFailed);
    const invalid = member({ main: [{ status: 1, stdout: '', stderr: 'gh: Could not resolve to a PullRequest (HTTP 404)' }] });
    const r = await go(invalid);
    expect(r.code).toBe(SHIP_EXIT.mainError);
    expect(r.lines.at(-1)).toMatch(/^次: merge した。roster watch main/);
    const none = member({ runs: [ok([])] });
    expect((await go(none)).code).toBe(SHIP_EXIT.mainNone);
    for (const s of [failed, invalid, none]) expect(s.records().at(-1)?.merged).toBe(true);
  });

  test('長さ: PR の CI は全体のうち 30 分まで（過ぎたら 20・merge しない）、main は残りの全部（過ぎたら 21）', async () => {
    const slow = member({ checks: [checks(8, 'pending')] });
    const r = await go(slow);
    expect(r.code).toBe(SHIP_EXIT.timeout);
    expect(slow.merges()).toEqual([]);
    expect(slow.records().find(x => x.kind === 'pr')?.seconds).toBe(30 * 60);
    const mainSlow = member({ runs: [ok([run('test', 'in_progress', '')])] });
    const r2 = await go(mainSlow, 10);
    expect(r2.code).toBe(SHIP_EXIT.mainTimeout);
    // merge の後の行は roster watch main を打ち直すよう書く（roster ship を打ち直すと、merge 済みで断られる。review-5）
    expect(r2.lines.join('\n')).not.toContain(`roster ship ${PR}`);
    expect(r2.lines.join('\n')).toContain(`roster watch main ${PR}`);
    const ship = mainSlow.records().at(-1);
    expect(ship).toMatchObject({ kind: 'ship', code: 21, merged: true });
    expect(ship?.seconds).toBeLessThanOrEqual(10 * 60);
  });

  test('--timeout が 0 以下なら断る', async () => {
    const s = member();
    await expect(ship(s.ctx, PR, { timeout: 0 })).rejects.toBeInstanceOf(TpmError);
  });

  test('--timeout が長すぎれば、見張りも merge もせずに断る（t-bpkw）', async () => {
    const s = member();
    await expect(go(s, 560)).rejects.toThrow('--timeout の単位は分です。560 は 9 時間 20 分に当たり');
    expect(s.watched()).toBe(0);
    expect(s.merges()).toEqual([]);
  });

  test('status が in_progress のまま残った check: 回が終わって結びが success なら merge し、failure か、回が動いている間は merge しない（t-bpkw）', async () => {
    const stuck: ExecResult = { status: 8, stdout: JSON.stringify([{ name: 'changes', bucket: 'pending', link: 'https://github.com/o/r/actions/runs/42/job/7' }]), stderr: '' };
    const shipWith = async (status: string, conclusion: string) => {
      const s = member({ checks: [stuck] }, {}, {}, path => path.endsWith('/actions/runs/42') ? text(status) : path.includes('/actions/runs/42/jobs') ? ok({ jobs: [{ id: 7, conclusion }] }) : ok({ workflow_runs: [], jobs: [] }));
      return { code: (await go(s)).code, merges: s.merges().length };
    };
    expect(await shipWith('completed', 'success')).toEqual({ code: SHIP_EXIT.passed, merges: 1 });
    expect(await shipWith('completed', 'failure')).toEqual({ code: SHIP_EXIT.failed, merges: 0 });
    expect(await shipWith('in_progress', 'success')).toEqual({ code: SHIP_EXIT.timeout, merges: 0 });
  });
});
