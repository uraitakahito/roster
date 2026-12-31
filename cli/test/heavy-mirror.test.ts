// 割り当てと流した回の記録の写しを resource-scheduler へ送る（AI-130 の段 6。heavy-outbox.ts・heavy-mirror.ts）。
// 記録・印・控えは、試験ごとの一時の folder に閉じる。サービスは偽の HTTP の handler（socket は使わない）。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyCancel, heavyEnd, heavyMirror, heavyPermit } from '../src/commands/heavy.ts';
import { heavyRun, type HeavyRunDeps } from '../src/commands/heavy-run.ts';
import type { Context } from '../src/context.ts';
import { beating, beatMirror, flushMirror, MIRROR_LOCK, MIRROR_REFUSED, mirrorDropped, mirrorSend, mirrorSettled, outboxNames, type MirrorSend, type Sent } from '../src/heavy-mirror.ts';
import { MIRROR_MARK, MIRROR_OUTBOX, type MirrorEntry, queueMirror, readMark, runCopy, takeQueued, writeMark } from '../src/heavy-outbox.ts';
import { appendRun, readRuns, type RunEnd, type RunStart, withRuns } from '../src/heavy-runs.ts';
import { newLockOwner, tryTakeLock } from '../src/owned-lock.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { TpmError } from '../src/skill-sets.ts';
import { nextHandler, type NextAnswer, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const URL = 'http://127.0.0.1:8812';
/** どの process にも当たらない pid。 */
const DEAD = 1_073_741_823;
const clock = { now: new Date(NOW) };

/** 一時の folder に、project とその状態の folder と worktree を作る。base が、記録・印・控えを置く folder。 */
function setup(env: Record<string, string> = { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-mirror-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'ai');
  mkdirSync(project);
  const worktree = join(root, 'wt');
  mkdirSync(join(worktree, 'target', 'debug', '.fingerprint'), { recursive: true });
  writeFileSync(join(worktree, 'target', 'debug', '.fingerprint', 'x'), '');
  writeFileSync(join(worktree, 'Cargo.lock'), 'lock-1');
  clock.now = new Date(NOW);
  takeQueued();
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env, project, now: () => clock.now } as unknown as Context;
  const devops = { ...ctx, env: { ROSTER_KEY: 'devops', ROSTER_ROLE: 'devops-engineer' } } as unknown as Context;
  return { ctx, devops, base, worktree };
}

/** 印を置く。 */
const markOn = (base: string): void => writeMark(base, { url: URL, since: NOW, by: 'devops' });

/** 控えを、書いた順に読む。 */
const entries = (base: string): MirrorEntry[] => outboxNames(base).map(n => JSON.parse(readFileSync(join(base, MIRROR_OUTBOX, n), 'utf8')) as MirrorEntry);

/** 偽のサービス（POST /records を受ける）。answer が無ければ、全て受ける。 */
function service(answer: (seen: NextSeen) => NextAnswer | undefined = () => undefined) {
  const ok: NextAnswer = { status: 200, body: { manual: true, permitsAdded: 0, permitsKnown: 0, permitsRemoved: 0, runsAdded: 0, runsKnown: 0, now: '2026-12-27T12:00:00Z' } };
  const { handler, seen } = nextHandler(s => answer(s) ?? (s.method === 'POST' && s.path === '/records' ? ok : undefined));
  const send = mirrorSend(url => resourceSchedulerClient(url, handler));
  return { send, seen, bodies: () => seen.map(s => s.body as { by: string, permits?: Record<string, unknown>[], runs?: Record<string, unknown>[] }) };
}

/** 決まった答えを順に返す送りの口（送った物を残す）。 */
function scripted(answers: Sent[]) {
  const sent: MirrorEntry[] = [];
  const send: MirrorSend = (_url, entry) => {
    sent.push(entry);
    return Promise.resolve(answers.shift() ?? 'sent');
  };
  return { send, sent };
}

const start = (over: Partial<RunStart> = {}): RunStart => ({ type: 'start', id: 'run-00000001', at: NOW, pid: 4242, project: 'ai', key: 't-x7k2', kind: 'cargo', command: 'cargo test', worktree: '/wt', dir: '.', shape: 'cargo test', print: 'abc', load: 3, mode: 'short', ...over });
const ended = (over: Partial<RunEnd> = {}): RunEnd => ({ type: 'end', id: 'run-00000001', end: '2026-12-27T12:00:20.000Z', seconds: 20, status: 0, ...over });

describe('控える（記録を書く所が、鍵の中で送る物を残す）', () => {
  test('印が無ければ、割り当てを書いても回を書いても、何も控えない', async () => {
    const { devops, base } = setup();
    expect((await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30 }, () => 3)).code).toBe(0);
    appendRun(base, () => clock.now, start());
    expect(existsSync(join(base, MIRROR_OUTBOX))).toBe(false);
    expect(takeQueued()).toEqual([]);
  });

  test('印が在れば、置いた割り当て・取り消した割り当て・終えた割り当てを、書いた順に控える（消した物は、消した時刻と消し方を添える）', async () => {
    const { devops, base } = setup();
    markOn(base);
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30, kind: ['cargo'], runs: '5', light: true }, () => 3);
    await heavyPermit(devops, 't-aaaa', { what: 'e2e', minutes: 10, start: '2026-12-27T13:00:00Z', holdsPushes: true }, () => 3);
    await heavyCancel(devops, 't-aaaa', { from: '2026-12-27T13:00:00Z' });
    clock.now = new Date('2026-12-27T12:05:00.000Z');
    await heavyEnd(devops, 't-x7k2', { from: '2026-12-27T12:00:00Z' });
    expect(entries(base)).toEqual([
      { permits: [{ key: 't-x7k2', project: 'ai', what: 'cargo test', from: '2026-12-27T12:00:00Z', until: '2026-12-27T12:30:00Z', light: true, kinds: ['cargo'], runs: 5 }] },
      { permits: [{ key: 't-aaaa', project: 'ai', what: 'e2e', from: '2026-12-27T13:00:00Z', until: '2026-12-27T13:10:00Z', holdsPushes: true }] },
      { permits: [{ key: 't-aaaa', project: 'ai', what: 'e2e', from: '2026-12-27T13:00:00Z', until: '2026-12-27T13:10:00Z', holdsPushes: true, removed: NOW, removedHow: 'cancel' }] },
      { permits: [{ key: 't-x7k2', project: 'ai', what: 'cargo test', from: '2026-12-27T12:00:00Z', until: '2026-12-27T12:30:00Z', light: true, kinds: ['cargo'], runs: 5, removed: '2026-12-27T12:05:00.000Z', removedHow: 'end' }] },
    ]);
    expect(takeQueued()).toEqual([base]);
  });

  test('重なって書かなかった割り当ては控えない', async () => {
    const { devops, base } = setup();
    markOn(base);
    await heavyPermit(devops, 't-x7k2', { what: 'a', minutes: 30 }, () => 3);
    expect((await heavyPermit(devops, 't-aaaa', { what: 'b', minutes: 30 }, () => 3)).code).not.toBe(0);
    expect(entries(base)).toHaveLength(1);
  });

  test('回は、始めの行と終わりの行を 1 つの写しにする。割り当ての内の回の始めには、その割り当ての写しを添える', async () => {
    const { devops, base } = setup();
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30 }, () => 3);
    // 印は、割り当てを置いた後に置く（印より前の割り当ての回も、割り当てを添えるので入れられる）。
    markOn(base);
    appendRun(base, () => clock.now, start({ mode: 'permit', slot: '2026-12-27T12:00:00Z', started: 'Sun Dec 27 12:00:00 2026' }));
    appendRun(base, () => clock.now, ended({ signal: 'SIGTERM', status: null, stopped: '5 分を越えた', stuck: [{ pid: 9 }], built: 4.5 }));
    const [first, second] = entries(base);
    expect(first).toEqual({
      permits: [{ key: 't-x7k2', project: 'ai', what: 'cargo test', from: '2026-12-27T12:00:00Z', until: '2026-12-27T12:30:00Z' }],
      runs: [{ id: 'run-00000001', key: 't-x7k2', project: 'ai', kind: 'cargo', mode: 'permit', at: NOW, permitFrom: '2026-12-27T12:00:00Z', worktree: '/wt', dir: '.', shape: 'cargo test', print: 'abc', command: 'cargo test', load1: 3, pid: 4242, pidStarted: 'Sun Dec 27 12:00:00 2026' }],
    });
    // 終わりの行だけを書き足した時は、割り当てを添えない（回は、もう割り当てに結んである）。
    expect(second?.permits).toEqual([]);
    expect(second?.runs).toEqual([expect.objectContaining({ id: 'run-00000001', ended: '2026-12-27T12:00:20.000Z', seconds: 20, signal: 'SIGTERM', stopped: '5 分を越えた', stuck: true, built: 4.5 })]);
    expect(second?.runs?.[0]).not.toHaveProperty('status');
  });

  test('始めと終わりを 1 度に書く回（roster push の確かめ）は、1 件の控えになる', () => {
    const { base } = setup();
    markOn(base);
    withRuns(base, () => clock.now, () => ({ rows: [start({ mode: 'push', pid: undefined }), ended()], answer: undefined }));
    expect(entries(base)).toEqual([{ permits: [], runs: [expect.objectContaining({ id: 'run-00000001', mode: 'push', ended: '2026-12-27T12:00:20.000Z', status: 0 })] }]);
  });

  test('サービスが 1 行として受けない字（改行・長い字・空）は、写しの側で直す（記録の file は替えない）', () => {
    const copy = runCopy(start({ command: 'cargo test\n  -p x', shape: '', dir: '', print: '', load: Number.NaN, worktree: 'w'.repeat(1200) }));
    expect(copy.command).toBe('cargo test   -p x');
    expect(copy.shape).toBe('cargo');
    expect(copy.dir).toBe('.');
    expect(copy).not.toHaveProperty('print');
    expect(copy.load1).toBe(0);
    expect(copy.worktree).toHaveLength(1000);
  });

  test('印の file が読めない形なら、印が無いのと同じ（控えない）', () => {
    const { base } = setup();
    writeFileSync(join(base, MIRROR_MARK), '{ こわれた');
    expect(readMark(base)).toBeUndefined();
    queueMirror(base, { runs: [runCopy(start())] });
    expect(existsSync(join(base, MIRROR_OUTBOX))).toBe(false);
  });
});

describe('送る（書いた順に 1 件ずつ。送れなければ残す）', () => {
  /** 控えを n 件作る（回の id は run-0000000<i>）。 */
  const queue = (base: string, n: number): void => {
    for (let i = 1; i <= n; i++) queueMirror(base, { runs: [runCopy(start({ id: `run-0000000${i}` }))] });
  };

  test('印が無ければ off、控えが無ければ何も送らずに done', async () => {
    const { base } = setup();
    const s = scripted([]);
    expect(await flushMirror(base, s.send)).toEqual({ state: 'off', sent: 0, refused: 0, left: 0 });
    markOn(base);
    expect(await flushMirror(base, s.send)).toEqual({ state: 'done', sent: 0, refused: 0, left: 0 });
    expect(s.sent).toEqual([]);
  });

  test('生成した client で ImportRecords（POST /records）に送り、送れた控えを消す。時刻は UTC の字、入れる者は roster', async () => {
    const { devops, base } = setup();
    markOn(base);
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30, kind: ['cargo'] }, () => 3);
    appendRun(base, () => clock.now, start({ mode: 'permit', slot: '2026-12-27T12:00:00Z' }));
    const f = service();
    expect(await flushMirror(base, f.send)).toEqual({ state: 'done', sent: 2, refused: 0, left: 0 });
    expect(f.seen.map(s => `${s.method} ${s.path}`)).toEqual(['POST /records', 'POST /records']);
    const [first, second] = f.bodies();
    expect(first).toEqual({ by: 'roster', permits: [{ key: 't-x7k2', project: 'ai', what: 'cargo test', from: '2026-12-27T12:00:00Z', until: '2026-12-27T12:30:00Z', kinds: ['cargo'] }], runs: [] });
    expect(second?.permits).toHaveLength(1);
    expect(second?.runs).toEqual([expect.objectContaining({ id: 'run-00000001', mode: 'permit', at: '2026-12-27T12:00:00Z', permitFrom: '2026-12-27T12:00:00Z', load1: 3 })]);
    expect(outboxNames(base)).toEqual([]);
  });

  test('サービスが応えなければ、そこでやめて控えを残し、次に送る時に、残りを書いた順で先に送る', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 3);
    const s = scripted(['sent', 'down']);
    expect(await flushMirror(base, s.send)).toEqual({ state: 'down', sent: 1, refused: 0, left: 2 });
    queue(base, 1);
    const again = scripted([]);
    expect(await flushMirror(base, again.send)).toEqual({ state: 'done', sent: 3, refused: 0, left: 0 });
    expect(again.sent.map(e => e.runs?.[0]?.id)).toEqual(['run-00000002', 'run-00000003', 'run-00000001']);
  });

  test('つながらない・503 は応えない（down）、409 は「手の道の間」でない（held）。どちらも控えを残す', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    const dead = service(() => ({ throws: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) }));
    expect((await flushMirror(base, dead.send)).state).toBe('down');
    const busy = service(() => ({ status: 503, type: 'Unavailable', body: '混んでいる' }));
    expect((await flushMirror(base, busy.send)).state).toBe('down');
    const auto = service(() => ({ status: 409, type: 'NotManualMode', body: '「手の道の間」でない' }));
    expect(await flushMirror(base, auto.send)).toEqual({ state: 'held', sent: 0, refused: 0, left: 1 });
    expect(existsSync(join(base, MIRROR_REFUSED))).toBe(false);
  });

  test('サービスが形で断った物（400）は、控えから外して断られた物の file に残し、後ろの物を続けて送る', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 3);
    const f = service(s => (s.body?.runs as { id: string }[] | undefined)?.[0]?.id === 'run-00000002' ? { status: 400, type: 'ValidationException', body: 'runs[0]: 同じ id の回が、別の Key で在る' } : undefined);
    expect(await flushMirror(base, f.send, undefined, () => clock.now)).toEqual({ state: 'done', sent: 2, refused: 1, left: 0 });
    const refused = readFileSync(join(base, MIRROR_REFUSED), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { at: string, reason: string, entry: MirrorEntry });
    expect(refused).toEqual([expect.objectContaining({ at: NOW, reason: '400 runs[0]: 同じ id の回が、別の Key で在る' })]);
    expect(refused[0]?.entry.runs?.[0]?.id).toBe('run-00000002');
  });

  test.each([[404, 'UnknownOperationException'], [500, 'InternalFailure'], [502, 'BadGateway'], [429, 'Throttled'], [401, 'Unauthorized'], [403, 'Forbidden']])('形の誤りでない誤りの答え（%i）は、外さずに控えを残し、訳を返す（直れば通る）', async (status, type) => {
    const { base } = setup();
    markOn(base);
    queue(base, 2);
    const f = service(() => ({ status, type, body: '今は受けない' }));
    const r = await flushMirror(base, f.send);
    expect(r).toMatchObject({ state: 'error', sent: 0, refused: 0, left: 2 });
    expect(r.reason).toMatch(new RegExp(`^${String(status)} `));
    // 1 件目でやめる（後ろの物を先に送らない）。
    expect(f.seen).toHaveLength(1);
    expect(existsSync(join(base, MIRROR_REFUSED))).toBe(false);
  });

  test('形の誤りの 422 も、400 と同じく外す', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    const f = service(() => ({ status: 422, type: 'Unprocessable', body: '形が違う' }));
    expect(await flushMirror(base, f.send)).toEqual({ state: 'done', sent: 0, refused: 1, left: 0 });
  });

  test('guard が控えた物（mirrorDropped）は、その process の命令の終わりでは送らず、控えに残って、次に送る命令が書いた順で先に送る', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    mirrorDropped();
    const s = scripted([]);
    await mirrorSettled(s.send);
    expect(s.sent).toEqual([]);
    expect(outboxNames(base)).toHaveLength(1);
    queueMirror(base, { runs: [runCopy(start({ id: 'run-00000009' }))] });
    await mirrorSettled(s.send);
    expect(s.sent.map(e => e.runs?.[0]?.id)).toEqual(['run-00000001', 'run-00000009']);
  });

  test('読めない控えは、その 1 件だけを外して続ける', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    writeFileSync(join(base, MIRROR_OUTBOX, '0000000000001-0000001-0001.json'), '{ こわれた');
    const s = scripted([]);
    expect(await flushMirror(base, s.send)).toEqual({ state: 'done', sent: 1, refused: 1, left: 0 });
  });

  test('ほかの process が送っている間（鍵を持つ process が居る）は送らない。持ち主の居ない鍵は取り直す', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    const lock = join(base, MIRROR_LOCK);
    expect(tryTakeLock(lock, newLockOwner(), String(process.pid))).toBe(true);
    const s = scripted([]);
    expect(await flushMirror(base, s.send)).toEqual({ state: 'busy', sent: 0, refused: 0, left: 1 });
    expect(s.sent).toEqual([]);
    // 持ち主の pid を、居ない process の物に替える。
    for (const name of readdirSync(lock)) writeFileSync(join(lock, name), String(DEAD));
    expect(await flushMirror(base, s.send)).toEqual({ state: 'done', sent: 1, refused: 0, left: 0 });
    // 送り終えたら鍵を手放す。
    queue(base, 1);
    expect((await flushMirror(base, s.send)).state).toBe('done');
  });

  test('送りの口が誤りを投げても、投げずに error を返し、控えを残す', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 1);
    const r = await flushMirror(base, () => Promise.reject(new TpmError('生成した resource-scheduler の client を読めません')));
    expect(r).toEqual({ state: 'error', sent: 0, refused: 0, left: 1, reason: '生成した resource-scheduler の client を読めません' });
  });

  test('長さの上限を過ぎたら、残りは次に送る', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 2);
    expect(await flushMirror(base, scripted([]).send, 0)).toEqual({ state: 'time', sent: 0, refused: 0, left: 2 });
  });

  test('命令の終わり（mirrorSettled）は、この process が控えた folder を送る', async () => {
    const { base } = setup();
    markOn(base);
    queue(base, 2);
    const s = scripted([]);
    await mirrorSettled(s.send);
    expect(s.sent).toHaveLength(2);
    // 控えていなければ、何も送らない（印も読まない）。
    await mirrorSettled(s.send);
    expect(s.sent).toHaveLength(2);
  });
});

describe('心拍（流れている間だけ届く）', () => {
  test('流れている回には、始めの行の写しに今の時刻の心拍を足して送る。終わった回・記録に無い回・印の無い時は送らない', async () => {
    const { base } = setup();
    appendRun(base, () => clock.now, start());
    const s = scripted([]);
    await beatMirror(base, 'run-00000001', s.send, () => clock.now);
    expect(s.sent).toEqual([]);
    markOn(base);
    clock.now = new Date('2026-12-27T12:01:00.000Z');
    await beatMirror(base, 'run-00000001', s.send, () => clock.now);
    expect(s.sent).toEqual([{ runs: [expect.objectContaining({ id: 'run-00000001', beat: '2026-12-27T12:01:00.000Z' })] }]);
    await beatMirror(base, 'run-99999999', s.send, () => clock.now);
    appendRun(base, () => clock.now, ended());
    takeQueued();
    const after = scripted([]);
    await beatMirror(base, 'run-00000001', after.send, () => clock.now);
    // 終わりの行の控えは送るが（1 件）、心拍は送らない。
    expect(after.sent).toEqual([{ permits: [], runs: [expect.objectContaining({ id: 'run-00000001', ended: '2026-12-27T12:00:20.000Z' })] }]);
  });

  test('控えを送り切れない間（サービスが応えない）は、心拍を送らない（順を保つ）', async () => {
    const { base } = setup();
    markOn(base);
    appendRun(base, () => clock.now, start());
    const s = scripted(['down']);
    await beatMirror(base, 'run-00000001', s.send, () => clock.now);
    expect(s.sent).toHaveLength(1);
    expect(outboxNames(base)).toHaveLength(1);
  });

  test('心拍の輪は、初めに控えを送り、間ごとに心拍を送り、止めると送らない', async () => {
    const { base } = setup();
    markOn(base);
    appendRun(base, () => clock.now, start());
    const s = scripted([]);
    const stop = beating(base, 'run-00000001', s.send, 5, () => clock.now);
    await expect.poll(() => s.sent.filter(e => e.runs?.[0]?.beat !== undefined).length, { timeout: 2000 }).toBeGreaterThanOrEqual(2);
    // 初めの 1 件は、始めの行の控え（心拍でない）。
    expect(s.sent[0]?.runs?.[0]).not.toHaveProperty('beat');
    stop();
    await mirrorSettled(s.send);
    const count = s.sent.length;
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(s.sent).toHaveLength(count);
  });
});

describe('roster heavy run（写しを送っても、流し方と終了コードは変わらない）', () => {
  /** 替えた deps（子は動かさない）。 */
  function fake(worktree: string, over: Partial<HeavyRunDeps> = {}) {
    const lines: string[] = [];
    const deps: HeavyRunDeps = {
      load: () => 3,
      procs: { self: 4242, list: () => [], startedAt: () => 'Sun Dec 27 12:00:00 2026' },
      run: () => Promise.resolve({ status: 0, signal: null }),
      cwd: worktree,
      gitRoot: () => worktree,
      print: line => lines.push(line),
      ...over,
    };
    return { deps, lines };
  }

  test('始めの行（と割り当て）を、回が終わるのを待たずに送り、流れている間は心拍を送り、終わりの行は命令の終わりに送る', async () => {
    const { ctx, devops, base, worktree } = setup();
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30 }, () => 3);
    markOn(base);
    const s = scripted([]);
    let release: () => void = () => undefined;
    const f = fake(worktree, {
      mirror: s.send,
      beatMs: 5,
      run: () => new Promise((done) => {
        release = () => done({ status: 3, signal: null });
      }),
    });
    const running = heavyRun(ctx, ['cargo', 'test'], f.deps);
    await expect.poll(() => s.sent.filter(e => e.runs?.[0]?.beat !== undefined).length, { timeout: 2000 }).toBeGreaterThanOrEqual(1);
    expect(s.sent[0]).toEqual({ permits: [expect.objectContaining({ key: 't-x7k2', from: '2026-12-27T12:00:00Z' })], runs: [expect.objectContaining({ mode: 'permit', permitFrom: '2026-12-27T12:00:00Z', pid: 4242 })] });
    expect(s.sent[0]?.runs?.[0]).not.toHaveProperty('ended');
    release();
    expect(await running).toBe(3);
    await mirrorSettled(s.send);
    expect(s.sent.at(-1)?.runs?.[0]).toMatchObject({ status: 3, ended: NOW });
    expect(outboxNames(base)).toEqual([]);
  });

  test('サービスが落ちていても、命令は止まらず、子の終了コードを返し、写しは控えに残る', async () => {
    const { ctx, devops, base, worktree } = setup();
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30 }, () => 3);
    markOn(base);
    const dead: MirrorSend = () => Promise.resolve('down');
    const f = fake(worktree, { mirror: dead, beatMs: 5 });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    await mirrorSettled(dead);
    expect(readRuns(base).ends.size).toBe(1);
    // 始めの行と終わりの行の 2 件が残る。
    expect(entries(base).map(e => e.runs?.[0]?.ended !== undefined)).toEqual([false, true]);
  });

  test('印が無ければ、送りの口を 1 度も呼ばない', async () => {
    const { ctx, devops, worktree } = setup();
    await heavyPermit(devops, 't-x7k2', { what: 'cargo test', minutes: 30 }, () => 3);
    const s = scripted([]);
    const f = fake(worktree, { mirror: s.send, beatMs: 5 });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    await mirrorSettled(s.send);
    expect(s.sent).toEqual([]);
  });
});

describe('roster heavy mirror（印を置く・外す・今を見る）', () => {
  test('on・off は DevOps Engineer メンバーだけ', async () => {
    const { ctx } = setup();
    await expect(heavyMirror(ctx, 'on', {})).rejects.toThrow(/DevOps Engineer メンバーの命令/);
    await expect(heavyMirror(ctx, 'off', {})).rejects.toThrow(/DevOps Engineer メンバーの命令/);
  });

  test('on は印を置く（既定は 127.0.0.1:8812。同じ host の外の URL は断る）。off は印を外し、残りの控えの数を出す', async () => {
    const { devops, base } = setup();
    await expect(heavyMirror(devops, 'on', { url: 'http://example.com:8812' })).rejects.toThrow(/--url は http:\/\/127\.0\.0\.1/);
    expect(readMark(base)).toBeUndefined();
    expect((await heavyMirror(devops, 'on', {}))[0]).toMatch(/^写しの送りを始めた: .*http:\/\/127\.0\.0\.1:8812/);
    expect(readMark(base)).toEqual({ url: URL, since: NOW, by: 'devops' });
    queueMirror(base, { runs: [runCopy(start())] });
    expect(await heavyMirror(devops, 'off', {})).toEqual(['写しの送りを止めた（印を外した。これから書く記録は控えない）', '控えに 1 件残っている（印を置き直すと、次に送る時に先に送る）']);
    expect(readMark(base)).toBeUndefined();
    expect((await heavyMirror(devops, 'off', {}))[0]).toBe('写しの送りは、もう止まっている（印が無い）');
  });

  test('何も書かなければ、誰でも打てる: 控えを送ってから、送りの今を出す', async () => {
    const { ctx, base } = setup();
    expect((await heavyMirror(ctx, undefined, {}))[0]).toMatch(/^写しの送り: 止まっている/);
    markOn(base);
    queueMirror(base, { runs: [runCopy(start())] });
    queueMirror(base, { runs: [runCopy(start({ id: 'run-00000002' }))] });
    expect(await heavyMirror(ctx, undefined, {}, scripted(['sent', 'held']).send)).toEqual([
      `写しの送り: 動いている（${URL} へ。${NOW} から。印を置いた者: devops）`,
      '今の送り: サービスの DB が「手の道の間」でないので受けない（控えは残した）。送った 1 件・断られた 0 件・残り 1 件',
      expect.stringMatching(/^いちばん古い控え: \d{4}-\d{2}-\d{2}T/),
      '頼みと答えの写し: 終わりまで送った。送った 0 行・断られた 0 行・残り 0 byte',
      '断られた物（サービスが形で断り、控えから外した物）: 0 件',
    ]);
    await expect(heavyMirror(ctx, 'いま', {})).rejects.toThrow(/on か off/);
    await expect(heavyMirror(ctx, undefined, { url: URL })).rejects.toThrow(/--url は on と一緒に/);
  });
});
