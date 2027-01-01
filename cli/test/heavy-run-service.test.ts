// サービスの道の「回」（AI-130 の段 9b）: roster heavy run が resource-scheduler の BeginRun に判じを頼み、答えを手の道と同じ形に直すこと・
// host の控え（heavy-runs.jsonl）に始めと終わりの行を書くこと・回の終わりと素の回を控えからサービスへ送ること・心拍。
// 記録・印・控えは、試験ごとの一時の folder に閉じる。サービスは偽の HTTP の handler（socket は使わない）で、答えは試験が決める
// （判じそのものは resource-scheduler の試験が持つ。ここが照らすのは、roster の側の受け渡し）。子は動かさない（deps.run を替える）。
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyRun, type HeavyRunDeps, RUN_BUSY, RUN_NO_PERMIT, RUN_SPENT } from '../src/commands/heavy-run.ts';
import type { Context } from '../src/context.ts';
import { permitRow, PERMITS_FILE } from '../src/heavy.ts';
import { heavyGuard } from '../src/heavy-guard.ts';
import { beating, beatSend, flushMirror, MIRROR_REFUSED, mirrorSend } from '../src/heavy-mirror.ts';
import { MIRROR_OUTBOX, type MirrorEntry, queueMirror, writeMark } from '../src/heavy-outbox.ts';
import { removePath, writePath } from '../src/heavy-path.ts';
import { beginOnFile, recordsOf } from '../src/heavy-records.ts';
import { RUNS_FILE, type RunStart } from '../src/heavy-runs.ts';
import { SERVICE_WAIT_MS } from '../src/heavy-service.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const STAMP = '2026-12-27T12:00:00Z';
const URL = 'http://127.0.0.1:8812';
const SELF = 4242;

/** サービスの答えの割り当て（wire の形）。 */
const permitWire = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 7, key: 't-x7k2', project: 'ai', what: 'cargo test 2 回', from: '2026-12-27T11:50:00Z', until: '2026-12-27T12:20:00Z', light: false, raw: false, holdsPushes: false, kinds: [], ...over });

/** サービスの答えの回（wire の形）。要る欄は、頼みの本文から写す。 */
const runWire = (b: Record<string, unknown>, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: b.id, key: b.key, project: b.project, kind: b.kind, mode: 'short', at: STAMP, light: false, worktree: b.worktree, realWorktree: b.realWorktree, dir: b.dir, shape: b.shape, print: b.print, command: b.command, load1: b.load1, idle: false, stuck: false, ...over });

/** 始めてよい（短い物として）と答える。 */
const go = (s: NextSeen, over: Record<string, unknown> = {}): NextAnswer => ({ status: 200, body: { outcome: 'go', run: runWire(s.body ?? {}, over), replayed: false, now: STAMP, ...('permit' in over ? { permit: permitWire() } : {}) } });

/** 始めないと答える。 */
const no = (refusal: Record<string, unknown>, permit?: Record<string, unknown>): NextAnswer => ({ status: 200, body: { outcome: 'no', refusal: { wait: false, ...refusal }, ...(permit === undefined ? {} : { permit }), replayed: false, now: STAMP } });

/**
 * 一時の folder に、project・状態の folder・worktree を作り、道の印（サービスの道）を置く。base が、記録・印・控えを置く folder。
 * begin は、偽のサービスが BeginRun に返す答え。回の終わり・心拍・記録の入れには 200 で答える。
 */
function world(begin: (seen: NextSeen, count: number) => NextAnswer = s => go(s), env: Record<string, string> = { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-run-service-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'ai');
  mkdirSync(project);
  const worktree = join(root, 'wt');
  mkdirSync(join(worktree, 'target', 'debug', '.fingerprint'), { recursive: true });
  writeFileSync(join(worktree, 'target', 'debug', '.fingerprint', 'x'), '');
  writeFileSync(join(worktree, 'Cargo.lock'), 'lock-1');
  const clock = { now: new Date(NOW) };
  writePath(base, { url: URL, since: NOW, by: 'devops' });
  let begins = 0;
  const { handler, seen } = nextHandler((s) => {
    if (s.method === 'POST' && s.path === '/runs') {
      begins += 1;
      return begin(s, begins);
    }
    if (s.method === 'POST' && /^\/runs\/[^/]+\/end$/.test(s.path)) return { status: 200, body: { ended: true, now: STAMP } };
    if (s.method === 'POST' && /^\/runs\/[^/]+\/beat$/.test(s.path)) return { status: 200, body: { known: true, now: STAMP } };
    if (s.method === 'POST' && s.path === '/records') return { status: 200, body: { manual: false, permitsAdded: 0, permitsKnown: 0, permitsRemoved: 0, runsAdded: 1, runsKnown: 0, now: STAMP } };
    return undefined;
  });
  const make = (url: string) => resourceSchedulerClient(url, handler);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env, project, now: () => clock.now, clients: { resourceScheduler: make } } as unknown as Context;
  const lines: string[] = [];
  const ran: string[][] = [];
  const deps: HeavyRunDeps = {
    load: () => 3,
    procs: { self: SELF, list: () => [], startedAt: pid => (pid === SELF ? 'Sun Dec 27 12:00:00 2026' : undefined) },
    run: (argv) => {
      ran.push(argv);
      return Promise.resolve({ status: 0, signal: null });
    },
    cwd: worktree,
    gitRoot: () => worktree,
    print: line => lines.push(line),
    sleep: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
      return Promise.resolve();
    },
    beat: () => Promise.resolve(),
  };
  const outbox = (): MirrorEntry[] => {
    try {
      return readdirSync(join(base, MIRROR_OUTBOX)).filter(n => n.endsWith('.json')).sort().map(n => JSON.parse(readFileSync(join(base, MIRROR_OUTBOX, n), 'utf8')) as MirrorEntry);
    }
    catch {
      return [];
    }
  };
  const flush = () => flushMirror(base, mirrorSend(make), 5000, () => clock.now);
  return { ctx, base, worktree, clock, seen, make, deps, lines, ran, outbox, flush, calls: () => seen.map(s => `${s.method} ${s.path}`) };
}

describe('サービスの道の roster heavy run', () => {
  test('host でしか分からない事を BeginRun に渡し、始めてよい答えなら流して、始めと終わりを host の控えに書く', async () => {
    const w = world();
    expect(await heavyRun(w.ctx, ['cargo', 'test', '-p', 'x'], w.deps)).toBe(0);
    expect(w.ran).toEqual([['cargo', 'test', '-p', 'x']]);
    const asked = w.seen[0]?.body ?? {};
    expect(asked).toMatchObject({ key: 't-x7k2', project: 'ai', role: 'software-engineer', kind: 'cargo', command: 'cargo test -p x', worktree: w.worktree, realWorktree: w.worktree, dir: '.', shape: 'cargo test -p x', load1: 3, carry: true, pid: SELF, pidStarted: 'Sun Dec 27 12:00:00 2026', processes: [], gone: [], by: 'roster' });
    expect(asked.fresh).toBeUndefined();
    expect(asked.lines).toMatchObject({ loadLimit: 50, shortCount: 3 });
    expect(w.lines.some(l => l.includes('短い物として流す'))).toBe(true);
    // host の控えに、サービスと同じ id の始めと終わりの行が在る。
    const runs = recordsOf(w.base).host.readRuns();
    expect(runs.starts).toMatchObject([{ id: asked.id, key: 't-x7k2', kind: 'cargo', mode: 'short', pid: SELF, at: NOW }]);
    expect(runs.ends.get(asked.id as string)).toMatchObject({ status: 0 });
    // 控えの列に積むのは「回の終わり」だけ（サービスが記した始めは、写しを送らない）。
    expect(w.outbox()).toMatchObject([{ end: { id: asked.id, ended: NOW, status: 0 } }]);
    expect(await w.flush()).toMatchObject({ state: 'done', sent: 1 });
    expect(w.calls()).toEqual(['POST /runs', `POST /runs/${String(asked.id)}/end`]);
    expect(w.seen[1]?.body).toMatchObject({ status: 0, ended: STAMP, by: 'roster' });
  });

  test('割り当ての内と答えたら、割り当ての内の回として流し、控えの行に割り当ての始まりを書く', async () => {
    const w = world(s => go(s, { mode: 'permit', permit: 7, permitFrom: '2026-12-27T11:50:00Z' }));
    expect(await heavyRun(w.ctx, ['cargo', 'test'], w.deps)).toBe(0);
    expect(w.lines.some(l => l.includes('割り当て（2026-12-27T11:50:00Z から）の内で流す'))).toBe(true);
    expect(recordsOf(w.base).host.readRuns().starts).toMatchObject([{ mode: 'permit', slot: '2026-12-27T11:50:00Z' }]);
  });

  test('作り物の無い worktree・ps に見えた同じ種・居なくなった回を、host が読んで渡す', async () => {
    const w = world();
    // 作り物を持たない folder（初回）で打つ。
    const bare = join(w.worktree, '..', 'bare');
    mkdirSync(bare);
    writeFileSync(join(bare, 'Cargo.lock'), 'lock-1');
    // host の控えに、終わりの行の無い回が 2 つ: pid 900 は居ない・pid 901 は流れている（その子孫に cargo が居る）。
    const host = recordsOf(w.base).host;
    const row = (id: string, pid: number): RunStart => ({ type: 'start', id, at: NOW, pid, started: `start-${pid}`, project: 'ai', key: 't-aaaa', kind: 'vitest', command: 'npx vitest run', worktree: bare, dir: '.', shape: 'npx vitest run', print: '', load: 1, mode: 'short' });
    host.appendRun(w.ctx.now, row('gone-0001', 900));
    host.appendRun(w.ctx.now, row('live-0001', 901));
    const procs: HeavyRunDeps['procs'] = {
      self: SELF,
      startedAt: pid => (pid === 901 ? 'start-901' : pid === SELF ? 'self' : undefined),
      list: () => [
        { pid: 901, ppid: 1, args: 'node roster heavy run -- sh -c x' },
        { pid: 950, ppid: 901, args: 'cargo test -p y' },
        { pid: 960, ppid: 1, args: 'cargo build' },
      ],
    };
    await heavyRun(w.ctx, ['cargo', 'test'], { ...w.deps, cwd: bare, gitRoot: () => bare, procs });
    const asked = w.seen.find(s => s.path === '/runs')?.body ?? {};
    expect(asked.fresh).toBe(true);
    expect(asked.gone).toEqual([{ id: 'gone-0001', pid: 900, pidStarted: 'start-900' }]);
    expect(asked.processes).toEqual([{ pid: 950, run: 'live-0001' }, { pid: 960 }]);
  });

  test('断りの答えは、手の道と同じ終了コードと字にする', async () => {
    const slot = permitWire({ kinds: ['cargo'], runs: 2 });
    const cases: [Record<string, unknown>, Record<string, unknown> | undefined, number, RegExp][] = [
      [{ code: 'noPermit', reason: 'notShort', short: ['unknown'] }, undefined, RUN_NO_PERMIT, /CPU の割り当てが無く、短い物として流せません:\n {2}この命令（この folder・lock）の、0 で終わった前の回の長さを知りません.*\nCPU の割り当てを頼んでください: roster ask devops --heavy 'cargo test'/],
      [{ code: 'noPermit', reason: 'notShort', short: ['count', 'long'], shortCount: 3 }, undefined, RUN_NO_PERMIT, /30 分の内に、割り当ての外で 3 回流しています.*\n.*前に 60 秒以上かかった回があり/],
      [{ code: 'busy', reason: 'notShort', short: ['load'] }, undefined, RUN_BUSY, /load（1 分）が 3\.00 で、短い物の線（20）以上です\nload が下がってから打ち直してください/],
      [{ code: 'spent', reason: 'notShort', short: ['unknown'], offKind: permitWire({ kinds: ['vitest'] }) }, undefined, RUN_SPENT, /この割り当て（2026-12-27T11:50:00Z から 2026-12-27T12:20:00Z まで）は種 vitest だけで（この命令は cargo）/],
      [{ code: 'spent', reason: 'runsSpent', total: 2, limit: 2 }, slot, RUN_SPENT, /この割り当て（2026-12-27T11:50:00Z から 2026-12-27T12:20:00Z まで）の回数を使い切った（2\/2。打ち直し・落ちた回も数える）/],
      [{ code: 'spent', reason: 'per30Spent', window: 8, limit: 8, next: '2026-12-27T12:10:00Z', inPermit: true }, slot, RUN_SPENT, /の30 分の回数を使い切った（8\/8）。流していません.*\n次に流せる時刻: 2026-12-27T12:10:00Z/],
      [{ code: 'spent', reason: 'lightShape', problem: '--release は流せない' }, slot, RUN_SPENT, /は軽い割り当てで、この形は流せません: --release は流せない/],
      [{ code: 'busy', reason: 'loadLimit' }, slot, RUN_BUSY, /load（1 分）が 3\.00 で、線（50）以上です。CPU の割り当て（2026-12-27T11:50:00Z から 2026-12-27T12:20:00Z まで）の内でも/],
      [{ code: 'busy', reason: 'lightPair', until: '2026-12-27T12:15:00Z' }, undefined, RUN_BUSY, /軽い割り当てが 2 つ重なっている間（2026-12-27T12:15:00Z まで）は、割り当ての外の短い物を流しません\n2026-12-27T12:15:00Z の後に打ち直してください/],
    ];
    for (const [refusal, permit, code, text] of cases) {
      const w = world(() => no(refusal, permit));
      expect(await heavyRun(w.ctx, ['cargo', 'test'], w.deps), JSON.stringify(refusal)).toBe(code);
      expect(w.lines.join('\n')).toMatch(text);
      expect(w.ran).toEqual([]);
      // 始めなかった回は、host の控えにも、控えの列にも残さない。
      expect(recordsOf(w.base).host.readRuns().starts).toEqual([]);
      expect(w.outbox()).toEqual([]);
    }
  });

  test('playwright の前の busyKind に撮りの回が載れば、Chrome を起こすほかの物として待つ（local-102）', async () => {
    const busy = { code: 'busy', reason: 'busyKind', wait: true, busyRuns: [{ id: 'shot-001', key: 't-aaaa', kind: 'shot', command: 'roster chrome run http://127.0.0.1:8801/', at: '2026-12-27T11:58:00Z' }], busyPids: [] };
    const w = world((s, count) => (count < 2 ? no(busy) : go(s)));
    expect(await heavyRun(w.ctx, ['npx', 'playwright', 'test', '--workers=1'], w.deps)).toBe(0);
    expect(w.lines.join('\n')).toMatch(/Chrome を起こすほかの物が動いているので、30 秒おきに見直して待つ.*\n {2}記録: t-aaaa の撮り roster chrome run http:\/\/127.0.0.1:8801\/（2026-12-27T11:58:00Z から）/);
  });

  test('待てる断り（ほかの同じ種・前の割り当ての空き待ち）は、見直しながら待ち、空いたら流す', async () => {
    const busy = { code: 'busy', reason: 'busyKind', wait: true, busyRuns: [{ id: 'other-001', key: 't-aaaa', command: 'cargo build', at: '2026-12-27T11:58:00Z' }], busyPids: [] };
    const w = world((s, count) => (count < 3 ? no(busy) : go(s)));
    expect(await heavyRun(w.ctx, ['cargo', 'test'], w.deps)).toBe(0);
    expect(w.lines.join('\n')).toMatch(/ほかの cargo が流れているので、30 秒おきに数え直して待つ.*\n {2}記録: t-aaaa の cargo build（2026-12-27T11:58:00Z から）/);
    expect(w.calls().filter(c => c === 'POST /runs')).toHaveLength(3);
    // 見直しは、同じ id で頼む（サービスは、同じ id の送り直しを 2 度は数えない）。
    expect(new Set(w.seen.filter(s => s.path === '/runs').map(s => s.body?.id)).size).toBe(1);

    // 待たせている回が 1 回の上限を越えて流れ続けていれば、その印を添える（軽い割り当ての内の回は 5 分）。
    const stale = { ...busy, busyRuns: [{ id: 'other-002', key: 't-aaaa', command: 'cargo test', at: '2026-12-27T11:50:00Z', light: true }] };
    const u = world(() => no(stale));
    expect(await heavyRun(u.ctx, ['cargo', 'test'], u.deps)).toBe(RUN_BUSY);
    expect(u.lines.join('\n')).toContain('記録: t-aaaa の cargo test（2026-12-27T11:50:00Z から。1 回の上限 5 分を越えて流れ続けている。固まっていないかを t-aaaa に確かめる（roster ask tpm））');

    const held = { code: 'busy', reason: 'heldOver', wait: true, partner: permitWire({ key: 't-bbbb', what: 'image の build', from: '2026-12-27T11:00:00Z', until: '2026-12-27T11:50:00Z' }), until: '2026-12-27T12:40:00Z' };
    const v = world(() => no(held, permitWire()));
    expect(await heavyRun(v.ctx, ['cargo', 'test'], v.deps)).toBe(RUN_BUSY);
    expect(v.lines.join('\n')).toMatch(/前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）ので、30 秒おきに見直して待つ（10 分まで）:\n {2}t-bbbb の「image の build」（2026-12-27T11:00:00Z 〜 2026-12-27T11:50:00Z。内の回が流れている。遅くても 2026-12-27T12:40:00Z に空く）/);
  });

  test('サービスが 30 秒応えなければ、始めずに 75 で断り、その id の「始めなかった」を控える', async () => {
    const w = world(() => ({ throws: new Error('timeout') }));
    // サービスの裏の聞き直しの待ちを、試験の時計にする（本物の 30 秒を待たない）。
    let waited = 0;
    const service = { sleep: (ms: number) => {
      waited += ms;
      return Promise.resolve();
    }, clock: () => Date.parse(NOW) + waited };
    expect(await heavyRun(w.ctx, ['cargo', 'test'], { ...w.deps, service })).toBe(RUN_BUSY);
    expect(waited).toBeLessThanOrEqual(SERVICE_WAIT_MS);
    expect(w.lines.join('\n')).toMatch(/resource-scheduler（http:\/\/127\.0\.0\.1:8812）が 30 秒応えないので、始めていません/);
    expect(w.ran).toEqual([]);
    expect(recordsOf(w.base).host.readRuns().starts).toEqual([]);
    const id = w.seen[0]?.body?.id;
    expect(w.outbox()).toMatchObject([{ end: { id, seconds: 0, stopped: '始めなかった（始める呼びの答えが届かなかった）' } }]);
  });

  test('始めてよい答えの後に host の控えへ書けなければ、流さず、その id の「始めなかった」を控える', async () => {
    const w = world();
    // 回の記録の file を folder にして、書き込みを落とす。
    mkdirSync(join(w.base, RUNS_FILE));
    await expect(heavyRun(w.ctx, ['cargo', 'test'], w.deps)).rejects.toThrow();
    expect(w.ran).toEqual([]);
    expect(w.outbox()).toMatchObject([{ end: { id: w.seen[0]?.body?.id, seconds: 0, stopped: expect.stringContaining('始めなかった') as string } }]);
  });

  test('判じる呼びの前に、控え（届いていない回の終わり）を先に送る', async () => {
    const w = world();
    queueMirror(w.base, { end: { id: 'earlier-01', ended: NOW, seconds: 5, status: 0 } });
    expect(await heavyRun(w.ctx, ['cargo', 'test'], w.deps)).toBe(0);
    expect(w.calls().slice(0, 2)).toEqual(['POST /runs/earlier-01/end', 'POST /runs']);
  });

  test('心拍は BeatRun で送り、組み終えていれば idle を添える', async () => {
    const w = world();
    let idle = false;
    const stop = beating(w.base, 'run-00001', mirrorSend(w.make), 5, w.ctx.now, { beat: beatSend(w.make), idle: () => idle });
    await new Promise(done => setTimeout(done, 30));
    idle = true;
    await new Promise(done => setTimeout(done, 30));
    stop();
    const beats = w.seen.filter(s => s.path === '/runs/run-00001/beat').map(s => s.body);
    expect(beats[0]).toEqual({});
    expect(beats.at(-1)).toEqual({ idle: true });
  });
});

describe('サービスの道の控えの列', () => {
  test('守りが素で通した回は、host の記録の鍵の中で数え、素の回だけを ImportRecords で送る（割り当ての写しは添えない）', async () => {
    const w = world();
    // 素で打つ印・種 cargo・回数 1 の割り当ての控え（サービスから読めた写し）。
    writeFileSync(join(w.base, PERMITS_FILE), `${permitRow({ from: '2026-12-27T11:50:00Z', until: '2026-12-27T12:20:00Z', project: 'ai', key: 't-x7k2', what: 'cargo test', kinds: ['cargo'], runs: 1, raw: true })}\n`);
    expect(await heavyGuard(w.ctx, 'cargo test', w.worktree)).toBeUndefined();
    // 2 度目は、host の数えで回数を越えるので通さない（サービスは呼ばない）。
    expect((await heavyGuard(w.ctx, 'cargo test', w.worktree))?.allow).toBe(false);
    expect(w.seen).toEqual([]);
    const queued = w.outbox();
    expect(queued).toHaveLength(1);
    expect(queued[0]?.permits).toBeUndefined();
    expect(queued[0]?.runs).toMatchObject([{ mode: 'raw', key: 't-x7k2', permitFrom: '2026-12-27T11:50:00Z' }]);
    expect(await w.flush()).toMatchObject({ state: 'done', sent: 1 });
    expect(w.calls()).toEqual(['POST /records']);
    expect(w.seen[0]?.body).toMatchObject({ permits: [], runs: [{ mode: 'raw' }] });
  });

  test('手の道の間に控えた割り当てと回の写しは、サービスの道では送らずに外す。push の確かめの回は送る', async () => {
    const w = world();
    // 手の道（写しの印だけ）の間に控える。
    removePath(w.base);
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    const copy = (id: string, mode: 'permit' | 'push') => ({ id, key: 't-x7k2', project: 'ai', kind: 'cargo', mode, at: NOW, worktree: w.worktree, dir: '.', shape: 'cargo test', command: 'cargo test', load1: 1 });
    queueMirror(w.base, { permits: [{ key: 't-x7k2', project: 'ai', what: 'build', from: STAMP, until: '2026-12-27T12:30:00Z' }], runs: [copy('in-permit-1', 'permit')] });
    queueMirror(w.base, { runs: [copy('in-permit-2', 'permit'), copy('push-00001', 'push')] });
    expect(w.outbox()).toHaveLength(2);
    // サービスの道へ替わった後に送る。
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    expect(await w.flush()).toMatchObject({ state: 'done', sent: 1, left: 0 });
    expect(w.calls()).toEqual(['POST /records']);
    expect(w.seen[0]?.body).toMatchObject({ permits: [], runs: [{ id: 'push-00001', mode: 'push' }] });
    // 送らなかった分は、断られた物の file に訳を添えて残る（後で照らせる）。
    const kept = readFileSync(join(w.base, MIRROR_REFUSED), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { reason: string, entry: MirrorEntry });
    expect(kept.map(k => k.reason)).toEqual(['道が替わって送らなかった（今はサービスの道）', '道が替わって送らなかった（今はサービスの道）']);
    expect(kept.flatMap(k => (k.entry.runs ?? []).map(r => r.id))).toEqual(['in-permit-1', 'in-permit-2', 'push-00001']);
  });

  test('file の裏の回の始めは、鍵の中で道の印を読み直す: サービスの道に替わっていれば、判じずに断る（守りの素の回は通す）', () => {
    const w = world();
    const host = recordsOf(w.base).host;
    let judged = 0;
    const decide = () => {
      judged += 1;
      return { rows: [], answer: 'go' };
    };
    expect(() => beginOnFile(w.base, host, w.ctx.now, decide)).toThrow(/回の始めを書いていません: 今はサービスの道です/);
    expect(judged).toBe(0);
    expect(beginOnFile(w.base, host, w.ctx.now, decide, true)).toBe('go');
    removePath(w.base);
    expect(beginOnFile(w.base, host, w.ctx.now, decide)).toBe('go');
  });

  test('手の道へ戻った後は、届いていない「回の終わり」を送らずに外す（終わりの行は host の記録に在る）', async () => {
    const w = world();
    queueMirror(w.base, { end: { id: 'run-00001', ended: NOW, seconds: 5, status: 0 } });
    removePath(w.base);
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    expect(await w.flush()).toMatchObject({ state: 'done', sent: 0, left: 0 });
    expect(w.seen).toEqual([]);
  });

  test('サービスが応えない間、回の終わりは控えに残り、戻ったら送る', async () => {
    let down = true;
    const w = world();
    const send = mirrorSend(url => resourceSchedulerClient(url, nextHandler(s => (down ? { throws: new Error('ECONNREFUSED') } : { status: 200, body: { ended: true, now: STAMP, path: s.path } })).handler));
    await recordsOf(w.base, { make: w.make }).end(w.ctx.now, { type: 'end', id: 'run-00001', end: NOW, seconds: 12, status: 1 });
    expect(await flushMirror(w.base, send)).toMatchObject({ state: 'down', left: 1 });
    down = false;
    expect(await flushMirror(w.base, send)).toMatchObject({ state: 'done', sent: 1, left: 0 });
  });
});
