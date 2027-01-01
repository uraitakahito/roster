// roster ask devops --heavy を resource-scheduler の頼みの列に通す所と、roster heavy withdraw（AI-130 の段 11）。
// サービスは偽の HTTP の handler。照らすのは roster の側（字から読む種と軽い形・答えごとの進み方・送る物・状態・控え・終了コード）で、
// 列の判じそのものは resource-scheduler の試験と、本物に向けたつなぎの試験が持つ。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askHeavy, ASK_NOT_PLACED, type HeavyAskDeps, heavyWithdraw } from '../src/commands/heavy-ask.ts';
import { splitAssigns } from '../src/commands/heavy-run.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { PERMITS_FILE, permitsDir } from '../src/heavy.ts';
import { askShape } from '../src/heavy-ask-shape.ts';
import { readAsks } from '../src/heavy-asks.ts';
import type { LightFs } from '../src/heavy-light.ts';
import { writePath } from '../src/heavy-path.ts';
import { type HeavyQueue, queueOf } from '../src/heavy-queue.ts';
import { ServiceSilent } from '../src/heavy-service.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { BRIEF, world } from './helpers.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const NOW = Date.parse('2026-12-23T14:00:00Z');
const RUN = 'npx vitest run --maxWorkers=4 test/x.test.ts';
const PERMIT = { id: 7, key: 't-x7k2', project: 'project', what: 'vitest を 3 回', from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:10:00Z', light: true, raw: false, holdsPushes: false, kinds: ['vitest'], runs: 3 };

/** 頼みの 1 行（wire の形）。 */
const row = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, key: 't-x7k2', project: 'project', what: 'vitest を 3 回', minutes: 10, light: true, kinds: ['vitest'], state: 'waiting', keeper: false, outside: [], askedAt: '2026-12-23T14:00:00Z', seenAt: '2026-12-23T14:00:00Z', auto: false, ...over });

/** t-x7k2 の Software Engineer メンバーが名乗った世界に、偽のサービスを付ける。path が偽なら手の道。 */
async function started(answer: (seen: NextSeen) => NextAnswer | undefined, options: { path?: boolean } = {}) {
  const w = world();
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const base = w.role('t-x7k2', 'file:1');
  await hello(base);
  const clock = { now: NOW };
  const { handler, seen } = nextHandler(answer);
  const se = { ...base, now: () => new Date(clock.now), clients: { ...base.clients, resourceScheduler: (url: string) => resourceSchedulerClient(url, handler) } };
  if (options.path !== false) writePath(permitsDir(se), { url: 'http://127.0.0.1:8812', since: new Date(NOW).toISOString(), by: 'devops' });
  const lines: string[] = [];
  const stops: (() => Promise<void>)[] = [];
  let ids = 0;
  const deps: HeavyAskDeps = {
    print: line => lines.push(line),
    sleep: (ms) => {
      clock.now += ms;
      return Promise.resolve();
    },
    cwd: w.project,
    env: {},
    onStop: (stop) => {
      stops.push(stop);
      return () => stops.splice(0);
    },
    newId: () => `ask-${++ids}`,
  };
  const sentToTpm = (): string[] => w.posted('file:tpm').map(m => m.text).filter(t => t.startsWith('【ask-devops】'));
  return { w, se, seen, lines, deps, stops, clock, sentToTpm, waitOf: () => w.wire.status('file:1')?.wait };
}

/** 頼みの呼び（POST /asks）ごとに、順に答えを返す偽のサービス。尽きたら最後の答えを返し続ける。列の読みは list、取り下げは効いたと答える。 */
function service(outcomes: Record<string, unknown>[], list: Record<string, unknown>[] = [], pollSeconds = 30) {
  let n = 0;
  return (s: NextSeen): NextAnswer | undefined => {
    if (s.method === 'GET' && s.path === '/scope') return { status: 200, body: { scope: { kinds: ['cargo', 'vitest', 'playwright'], maxMinutes: 20, maxRuns: 5, maxPer30: 5, loadBelow: 20, pollSeconds, keeperWaitMinutes: 30 }, auto: true } };
    if (s.method === 'GET' && s.path === '/asks') return { status: 200, body: { asks: list, now: '2026-12-23T14:00:00Z' } };
    if (s.method === 'POST' && s.path === '/asks') return { status: 200, body: { holding: [], now: '2026-12-23T14:00:00Z', ...outcomes[Math.min(n++, outcomes.length - 1)] } };
    if (s.method === 'POST' && /^\/asks\/[^/]+\/withdraw$/.test(s.path)) return { status: 200, body: { withdrawn: true } };
    return undefined;
  };
}

const asked = (seen: NextSeen[]): NextSeen[] => seen.filter(s => s.method === 'POST' && s.path === '/asks');
const withdrawn = (seen: NextSeen[]): string[] => seen.filter(s => s.method === 'POST' && s.path.endsWith('/withdraw')).map(s => s.path);
const OPTIONS = { heavy: 'vitest を 3 回', minutes: 10, why: '段 11 の確かめ', urgent: false };

describe('roster ask devops --heavy（頼みの列）', () => {
  test('手の道では、今までどおり【ask-devops】を送る（サービスを呼ばない。頼みの行を host に残す）', async () => {
    const s = await started(() => undefined, { path: false });
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN, runs: '3' }, s.deps)).toBe(0);
    expect(s.seen).toEqual([]);
    expect(s.sentToTpm()).toEqual(['【ask-devops】何を: CPU負荷が高い試し: vitest を 3 回／長さ: 10 分ほど／待つ間に止まる物: 無し／なぜ: 段 11 の確かめ／急ぎ: いいえ']);
    expect(readAsks(permitsDir(s.se)).asks).toHaveLength(1);
    expect(s.waitOf()).toContain('割り当て待ち（返事待ち）');
  });

  test('置かれた: 軽い形・種・回数を付けて頼み、同じ id でもう 1 度聞き、割り当てを host の控えに写して 0。メッセージは送らない', async () => {
    const s = await started(service([{ outcome: 'placed', ask: row('ask-1', { state: 'placed', auto: true }), permit: PERMIT }]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN, runs: '3', per30: '3' }, s.deps)).toBe(0);
    const calls = asked(s.seen);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body).toEqual(expect.objectContaining({ id: 'ask-1', key: 't-x7k2', project: 'project', what: 'vitest を 3 回', minutes: 10, light: true, kinds: ['vitest'], runs: 3, per30: 3, by: 'roster' }));
    expect(calls[1]?.body?.id).toBe('ask-1');
    expect(s.sentToTpm()).toEqual([]);
    expect(s.lines[0]).toBe('答え: 割り当てる: t-x7k2 の CPU負荷が高い試し（vitest を 3 回）、2026-12-23T14:00:00Z から 2026-12-23T14:10:00Z まで（軽い割り当て・種 vitest・3 度まで）。resource-scheduler が、自動の範囲の内の頼みとして置いた（メッセージは送っていない）。HUMAN の手: 要りません（判じるのは DevOps）');
    expect(readFileSync(join(permitsDir(s.se), PERMITS_FILE), 'utf8')).toContain('- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | project | t-x7k2 | vitest を 3 回');
    // サービスの道の間は、host に頼みの行を書かない（頼みはサービスの列に在る）。
    expect(readAsks(permitsDir(s.se)).asks).toEqual([]);
  });

  test('列で待つ: 10 秒おきに同じ id で聞き直し、訳が替わった時だけ 1 行出し、置かれたら 0', async () => {
    const s = await started(service([
      { outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }), ahead: 1, holding: [{ ...PERMIT, id: 3, key: 't-9abc' }], free: '2026-12-23T14:10:00Z' },
      { outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }), ahead: 1, holding: [{ ...PERMIT, id: 3, key: 't-9abc' }], free: '2026-12-23T14:10:00Z' },
      { outcome: 'waiting', ask: row('ask-1', { hold: 'load' }) },
      { outcome: 'placed', ask: row('ask-1', { state: 'placed', auto: true }), permit: PERMIT },
    ]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps)).toBe(0);
    expect(asked(s.seen).map(c => c.body?.id)).toEqual(['ask-1', 'ask-1', 'ask-1', 'ask-1', 'ask-1']);
    expect(s.clock.now - NOW).toBe(30_000);
    const waits = s.lines.filter(l => l.startsWith('列で待つ'));
    expect(waits).toHaveLength(2);
    expect(waits[0]).toContain('列で待つ（時刻の重なる割り当てが在る）・前に 1 件・重なる割り当て t-9abc（2026-12-23T14:10:00Z まで）・空く見込み 2026-12-23T14:10:00Z（10 秒おきに聞き直す。2026-12-23T14:30:00Z まで待ち');
    expect(waits[1]).toContain('列で待つ（load が範囲の線以上）');
    expect(s.lines.find(l => l.startsWith('状態:'))).toContain('割り当て待ち（順番待ち）: vitest を 3 回。2026-12-23T14:30:00Z の後に頼み直す');
    expect(s.lines.some(l => l.startsWith('答え: 割り当てる:'))).toBe(true);
    expect(s.sentToTpm()).toEqual([]);
    // 止められた時の後始末は、終わったら外す。
    expect(s.stops).toEqual([]);
    // 列で待つ状態は、置かれたら作業中に戻す。
    expect(s.waitOf()).toBe('作業中: 割り当てを受けた（vitest を 3 回。2026-12-23T14:10:00Z まで）');
  });

  test('判じ待ち: 今までどおり【ask-devops】を送り、本文に頼みの id と訳を添える（host に頼みの行は書かない）', async () => {
    const s = await started(service([{ outcome: 'keeper', ask: row('ask-1', { keeper: true, hold: 'autoOff' }) }]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps)).toBe(0);
    expect(asked(s.seen)).toHaveLength(1);
    expect(s.sentToTpm()).toEqual(['【ask-devops】何を: CPU負荷が高い試し: vitest を 3 回／長さ: 10 分ほど／待つ間に止まる物: 無し／なぜ: 段 11 の確かめ／急ぎ: いいえ／頼みの id: ask-1（resource-scheduler の列で、DevOps の判じを待つ。訳: 自動を止めている。roster heavy asks で見られる）']);
    expect(s.waitOf()).toContain('割り当て待ち（返事待ち）');
    expect(readAsks(permitsDir(s.se)).asks).toEqual([]);
    expect(existsSync(join(permitsDir(s.se), PERMITS_FILE))).toBe(false);
  });

  test('--run が無い頼み・軽い形でない字は、軽い形を付けずに頼む（判じに回る）', async () => {
    const keeper = { outcome: 'keeper', ask: row('ask-1', { keeper: true, light: false, kinds: [], hold: 'outside', outside: ['notLight', 'kind'] }) };
    const s = await started(service([keeper]));
    expect(await askHeavy(s.se, OPTIONS, s.deps)).toBe(0);
    expect(asked(s.seen)[0]?.body).not.toHaveProperty('light');
    expect(asked(s.seen)[0]?.body).not.toHaveProperty('kinds');
    expect(s.sentToTpm()[0]).toContain('訳: 範囲の外。訳: 軽い割り当てで流せる形でない・種が無いか、範囲の種でない。');
    const heavy = await started(service([keeper]));
    expect(await askHeavy(heavy.se, { ...OPTIONS, run: 'cargo build --release' }, heavy.deps)).toBe(0);
    expect(asked(heavy.seen)[0]?.body).toEqual(expect.objectContaining({ kinds: ['cargo'] }));
    expect(asked(heavy.seen)[0]?.body).not.toHaveProperty('light');
    expect(heavy.lines[0]).toMatch(/^--run の字は、軽い割り当てで流せる形でない（.*debug だけ.*）。DevOps の判じに回る$/);
  });

  test('同じ Key の、列で待つ前の頼みは、頼む前に取り下げて 1 行出す。DevOps の判じを待つ頼みは取り下げず、在る事を出す（ほかの Key・置いた頼みは触らない）', async () => {
    const s = await started(service([{ outcome: 'keeper', ask: row('ask-1', { keeper: true, hold: 'autoOff' }) }], [row('old-1'), row('kept-1', { keeper: true, what: 'image の build', minutes: 30 }), row('b-1', { key: 't-9abc' }), row('old-2', { state: 'placed' })]));
    await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps);
    expect(withdrawn(s.seen)).toEqual(['/asks/old-1/withdraw']);
    expect(s.lines[0]).toBe('前の頼みを取り下げた: old-1（vitest を 3 回・10 分。列で待っていた）');
    expect(s.lines[1]).toMatch(/^DevOps の判じを待つ前の頼みが在る: kept-1（image の build・30 分）。取り下げていない。/);
    expect(asked(s.seen)).toHaveLength(1);
  });

  test('聞き直す間隔は、範囲の pollSeconds の半分（10 秒まで）', async () => {
    const waiting = [{ outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }) }, { outcome: 'placed', ask: row('ask-1', { state: 'placed' }), permit: PERMIT }];
    const short = await started(service(waiting, [], 6));
    expect(await askHeavy(short.se, { ...OPTIONS, run: RUN }, short.deps)).toBe(0);
    expect(short.clock.now - NOW).toBe(3000);
    expect(short.lines.find(l => l.startsWith('列で待つ'))).toContain('3 秒おきに聞き直す');
    const long = await started(service(waiting, [], 120));
    expect(await askHeavy(long.se, { ...OPTIONS, run: RUN }, long.deps)).toBe(0);
    expect(long.clock.now - NOW).toBe(10_000);
  });

  test('上限まで待っても置かれなければ、取り下げて 20（頼み直す 1 行を出す）', async () => {
    const s = await started(service([{ outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }) }]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN, wait: '1' }, s.deps)).toBe(ASK_NOT_PLACED);
    expect(withdrawn(s.seen)).toEqual(['/asks/ask-1/withdraw']);
    expect(s.clock.now - NOW).toBe(60_000);
    expect(s.lines.slice(-3)).toEqual(['1 分待ったが、割り当てが置かれなかったので、頼みを取り下げた', `頼み直す: roster ask devops --heavy "vitest を 3 回" --minutes 10 --run "${RUN}" --why "<なぜ>"`, '状態: 作業中: 割り当てを頼み直す（vitest を 3 回）']);
    expect(s.waitOf()).toBe('作業中: 割り当てを頼み直す（vitest を 3 回）');
    expect(s.sentToTpm()).toEqual([]);
  });

  test('待つ間に頼みが列から外れたら（closed）、待つのをやめて 20（頼み直す 1 行を出す）', async () => {
    const s = await started(service([{ outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }) }, { outcome: 'closed', ask: row('ask-1', { state: 'expired' }) }]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps)).toBe(ASK_NOT_PLACED);
    expect(s.lines.slice(-3)[0]).toContain('頼みが列から外れた');
    expect(s.lines.at(-2)).toMatch(/^頼み直す: roster ask devops --heavy/);
    expect(s.waitOf()).toBe('作業中: 割り当てを頼み直す（vitest を 3 回）');
    expect(withdrawn(s.seen)).toEqual([]);
  });

  test('待つ間に判じ待ちへ替わったら（自動を止めた・範囲を替えた）、今の道で送る', async () => {
    const s = await started(service([{ outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }) }, { outcome: 'keeper', ask: row('ask-1', { keeper: true, hold: 'autoOff' }) }]));
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps)).toBe(0);
    expect(s.sentToTpm()).toHaveLength(1);
    expect(s.sentToTpm()[0]).toContain('頼みの id: ask-1');
  });

  test('止められた時（SIGTERM・SIGINT）は、頼みを取り下げ、状態を作業中に戻す', async () => {
    const s = await started(service([{ outcome: 'waiting', ask: row('ask-1', { hold: 'busy' }) }]));
    const sleep = s.deps.sleep;
    s.deps.sleep = async (ms) => {
      await s.stops[0]?.();
      return sleep(ms);
    };
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, s.deps)).toBe(ASK_NOT_PLACED);
    expect(withdrawn(s.seen)).toEqual(['/asks/ask-1/withdraw']);
    expect(asked(s.seen)).toHaveLength(1);
    // 止められた時も、列で待つ状態を作業中に戻す。
    expect(s.waitOf()).toBe('作業中: 割り当てを頼み直す（vitest を 3 回。待つ命令を止めた）');
  });

  test('サービスが応えない時: 初めの頼みなら、送らずに 75。待つ間なら、頼み直す 1 行を出して 75', async () => {
    const silent = new ServiceSilent('割り当ての頼みをしていません: resource-scheduler が 30 秒応えません');
    const queue = (ask: HeavyQueue['ask']): HeavyQueue => ({ url: 'http://127.0.0.1:8812', ask, withdraw: () => Promise.resolve(true), asks: () => Promise.resolve([]), scope: () => Promise.resolve({ scope: { kinds: [], maxMinutes: 20, maxRuns: 5, maxPer30: 5, loadBelow: 20, pollSeconds: 30, keeperWaitMinutes: 30 }, auto: true }), putScope: () => Promise.reject(new Error('呼ばない')), setAuto: () => Promise.reject(new Error('呼ばない')) });
    const first = await started(() => undefined);
    expect(await askHeavy(first.se, { ...OPTIONS, run: RUN }, { ...first.deps, queueFor: () => queue(() => Promise.reject(silent)) })).toBe(75);
    expect(first.lines).toEqual([silent.message, '頼んでいません（メッセージも送っていない）']);
    expect(first.sentToTpm()).toEqual([]);
    const later = await started(() => undefined);
    let n = 0;
    expect(await askHeavy(later.se, { ...OPTIONS, run: RUN }, { ...later.deps, queueFor: () => queue(() => (n++ === 0 ? Promise.resolve({ outcome: 'waiting', ask: { id: 'ask-1', hold: 'busy' }, holding: [], now: new Date(NOW), $metadata: {} } as unknown as Awaited<ReturnType<HeavyQueue['ask']>>) : Promise.reject(silent))) })).toBe(75);
    expect(later.lines.slice(-3, -1)).toEqual([silent.message, `頼み直す: roster ask devops --heavy "vitest を 3 回" --minutes 10 --run "${RUN}" --why "<なぜ>"`]);
  });

  test('応えない時の 1 行は、本物の口の字（--urgent で知らせる）のまま出る', async () => {
    const s = await started(() => ({ throws: new Error('ECONNREFUSED') }));
    const time = { ms: 0 };
    const real = (): HeavyQueue | undefined => queueOf(permitsDir(s.se), { make: url => s.se.clients.resourceScheduler(url), sleep: (ms) => {
      time.ms += ms;
      return Promise.resolve();
    }, clock: () => time.ms });
    expect(await askHeavy(s.se, { ...OPTIONS, run: RUN }, { ...s.deps, queueFor: real })).toBe(75);
    expect(s.lines[0]).toMatch(/resource-scheduler（http:\/\/127\.0\.0\.1:8812）が 30 秒応えません。DevOps Engineer メンバーが手の道へ切り替えるのを待ってください（まだ知らせていなければ roster ask devops --urgent で知らせる）/);
    expect(s.lines[1]).toBe('頼んでいません（メッセージも送っていない）');
    expect(s.sentToTpm()).toEqual([]);
  });

  test('旗の確かめ（サービスを呼ぶ前に断る）', async () => {
    const s = await started(service([]));
    await expect(askHeavy(s.se, { ...OPTIONS, run: RUN, runs: '0' }, s.deps)).rejects.toThrow(/--runs は 1〜/);
    await expect(askHeavy(s.se, { ...OPTIONS, run: RUN, runs: '2', per30: '3' }, s.deps)).rejects.toThrow(/--per30（3）を --runs（2）より多く/);
    await expect(askHeavy(s.se, { ...OPTIONS, run: RUN, wait: '61' }, s.deps)).rejects.toThrow(/--wait は 1〜60/);
    await expect(askHeavy(s.se, { ...OPTIONS, minutes: 61 }, s.deps)).rejects.toThrow(/--minutes/);
    expect(s.seen).toEqual([]);
  });
});

describe('roster heavy withdraw', () => {
  test('自分の Key の待っている頼みを取り下げる（ほかの Key・置いた頼みは触らない）', async () => {
    const s = await started(service([], [row('a-1'), row('a-2', { keeper: true, what: 'image の build', minutes: 30 }), row('b-1', { key: 't-9abc' }), row('a-3', { state: 'placed' })]));
    const lines = await heavyWithdraw(s.se);
    expect(withdrawn(s.seen)).toEqual(['/asks/a-1/withdraw', '/asks/a-2/withdraw']);
    expect(lines.slice(0, 2)).toEqual(['取り下げた: a-1（vitest を 3 回・10 分）', '取り下げた: a-2（image の build・30 分）']);
  });

  test('頼みが無ければ、そう出す。手の道では断る', async () => {
    const s = await started(service([]));
    expect(await heavyWithdraw(s.se)).toEqual(['取り下げる頼みが無い（t-x7k2 の待っている頼みは、列に無い）']);
    const hand = await started(() => undefined, { path: false });
    await expect(heavyWithdraw(hand.se)).rejects.toThrow(/サービスの道の間だけ/);
  });
});

describe('流す命令の字の読み（askShape）', () => {
  const fs: LightFs = { exists: () => false, read: () => undefined, real: p => p, cargoHome: '/nowhere/.cargo' };
  const read = (run: string): ReturnType<typeof askShape> => askShape(run, { cwd: '/w/cli', env: {}, fs: () => fs, splitAssigns });

  test.each([
    ['npx vitest run --maxWorkers=4 test/x.test.ts', 'vitest'],
    ['roster heavy run -- npx vitest run --maxWorkers=2 "test/a b.test.ts"', 'vitest'],
    ['pnpm exec playwright test --workers=1', 'playwright'],
  ])('軽い形: %s', (run, kind) => {
    expect(read(run)).toEqual({ light: true, kind });
  });

  test.each([
    'roster chrome shot --size 1600x1000 --size 900x1400 -- --use-angle=metal --enable-unsafe-webgpu http://127.0.0.1:8803/board',
    'roster chrome run -- --screenshot=/tmp/a.png http://127.0.0.1:8801/',
    '/Users/me/projects/ai/roster/cli/bin/roster chrome shot http://127.0.0.1:8803/board',
  ])('撮り（roster chrome run・shot）は、撮りの軽い割り当て（種 shot）の形（local-102）: %s', (run) => {
    expect(read(run)).toEqual({ light: true, kind: 'shot' });
  });

  test.each([
    ['roster chrome start -- http://127.0.0.1:8801/', /roster chrome start は裏で Chrome が動き続ける/],
    ['roster chrome list', /撮りの命令（roster chrome run・shot）でない/],
  ])('撮りでない roster chrome は軽い形でない: %s', (run, problem) => {
    const shape = read(run);
    expect(shape.light).toBe(false);
    expect(shape.kind).toBeUndefined();
    expect(shape.problem).toMatch(problem);
  });

  test.each(['cargo check -p x', 'cargo build --target-dir /t/x', 'cargo test --target-dir /t/x'])('軽い形（cargo。自動の範囲に入る。local-91 の B-1）: %s', (run) => {
    const withLock = askShape(run, { cwd: '/w/cli', env: {}, fs: () => ({ ...fs, exists: p => p === '/w/cli/Cargo.lock' }), splitAssigns });
    expect(withLock).toEqual({ light: true, kind: 'cargo' });
  });

  test.each([
    ['npx vitest run test/x.test.ts', 'vitest', /--maxWorkers/],
    ['npx vitest run --maxWorkers=8', 'vitest', /--maxWorkers/],
    ['pnpm test', 'vitest', /./],
    ['cargo build --release', 'cargo', /debug だけ/],
    ['cargo clippy', 'cargo', /cargo check・cargo build（debug）だけ/],
    ['container build -t x .', 'image', /種 image は、軽い割り当ての種/],
  ])('軽い形でない（種は読める）: %s', (run, kind, problem) => {
    const shape = read(run);
    expect(shape.light).toBe(false);
    expect(shape.kind).toBe(kind);
    expect(shape.problem).toMatch(problem);
  });

  test.each([
    ['npx vitest run --maxWorkers=4 a.test.ts && npx vitest run --maxWorkers=4 b.test.ts', /命令 1 つでない/],
    ['npx vitest run --maxWorkers=4 | tail', /命令 1 つでない/],
    ['ls -la', /重い命令の型.*に当たらない/],
    ['', /命令 1 つでない/],
    ['FOO=1', /流す命令が無い/],
  ])('軽い形でない（種も読めない）: %s', (run, problem) => {
    const shape = read(run);
    expect(shape.light).toBe(false);
    expect(shape.kind).toBeUndefined();
    expect(shape.problem).toMatch(problem);
  });

  test('頭の代入は、包みの前でも後ろでも子の env に移して読む（軽い cargo で CARGO_BUILD_TARGET_DIR は受けない）', () => {
    expect(read('CARGO_BUILD_TARGET_DIR=/t roster heavy run -- cargo test -p x').problem).toMatch(/CARGO_BUILD_TARGET_DIR/);
    expect(read('roster heavy run -- CARGO_BUILD_TARGET_DIR=/t cargo test -p x').problem).toMatch(/CARGO_BUILD_TARGET_DIR/);
  });
});
