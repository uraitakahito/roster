// 頼みの列の口（heavy-queue.ts）と、roster heavy asks・scope・auto・permit --ask（AI-130 の段 11）。
// サービスは偽の HTTP の handler（socket は使わない）。照らすのは roster の側の受け渡し（欄・答えの読み・出す字・誰が打てるか）で、
// 列の判じそのものは resource-scheduler の試験と、本物に向けたつなぎの試験（resource-scheduler-e2e.test.ts）が持つ。
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyPermit } from '../src/commands/heavy.ts';
import { heavyAsks, heavyAuto, heavyScope } from '../src/commands/heavy-queue.ts';
import type { Context } from '../src/context.ts';
import { writePath } from '../src/heavy-path.ts';
import { queueOf } from '../src/heavy-queue.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-23T14:00:00.000Z';
const URL = 'http://127.0.0.1:8812';
const LOAD = (): number => 3.2;
const SCOPE = { kinds: ['cargo', 'vitest', 'playwright'], maxMinutes: 20, maxRuns: 5, maxPer30: 5, loadBelow: 20, pollSeconds: 30, keeperWaitMinutes: 30 };

/** 頼みの 1 行（wire の形）。 */
const ask = (id: string, key: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, key, project: 'web-capture', what: 'cargo build --release', minutes: 30, light: false, kinds: [], state: 'waiting', keeper: true, hold: 'outside', outside: ['notLight', 'minutes'], askedAt: '2026-12-23T13:58:00Z', seenAt: '2026-12-23T13:58:00Z', auto: false, ...over });

/** 一時の folder に、project と状態の folder を作る。path が真なら、道の印（サービスの道）を置く。role は、打つメンバーの役割。 */
function world(answer: (seen: NextSeen) => NextAnswer | undefined, options: { path?: boolean, role?: string } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-queue-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'web-capture');
  mkdirSync(project);
  const now = (): Date => new Date(NOW);
  if (options.path !== false) writePath(base, { url: URL, since: NOW, by: 'devops' });
  const { handler, seen } = nextHandler(answer);
  const make = (url: string) => resourceSchedulerClient(url, handler);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env: { ROSTER_ROLE: options.role ?? 'devops-engineer', ROSTER_KEY: 'devops' }, project, now, clients: { resourceScheduler: make } } as unknown as Context;
  return { ctx, base, seen, make };
}

/** 範囲と自動を持つ偽のサービス。 */
function scoped(auto = false) {
  const held = { scope: { ...SCOPE }, auto };
  const answer = (s: NextSeen): NextAnswer | undefined => {
    if (s.method === 'GET' && s.path === '/scope') return { status: 200, body: { scope: held.scope, auto: held.auto } };
    if (s.method === 'PUT' && s.path === '/scope') {
      held.scope = (s.body as { scope: typeof SCOPE }).scope;
      return { status: 200, body: { scope: held.scope } };
    }
    if (s.method === 'PUT' && s.path === '/auto') {
      held.auto = (s.body as { on: boolean }).on;
      return { status: 200, body: { auto: held.auto } };
    }
    return undefined;
  };
  return { held, answer };
}

describe('roster heavy asks', () => {
  test('待っている頼みを、id・Key・何を・訳つきで出す（判じ待ちと、列で待つ頼み）', async () => {
    const w = world(s => s.method === 'GET' && s.path === '/asks'
      ? { status: 200, body: { asks: [ask('a-1', 't-x7k2'), ask('a-2', 't-9abc', { what: 'vitest', minutes: 10, light: true, kinds: ['vitest'], runs: 3, keeper: false, hold: 'notHead', outside: [] })], now: NOW } }
      : undefined, { role: 'software-engineer' });
    expect(await heavyAsks(w.ctx)).toEqual([
      '待っている頼み（頼んだ順。判じ待ちの頼みに割り当てる時は roster heavy permit <Key> … --ask <id>）:',
      '- a-1 | web-capture | t-x7k2 | cargo build --release | 30 分 | DevOps の判じ待ち（範囲の外。訳: 軽い割り当てで流せる形でない・長さが上限を越える） | 頼んだ 2026-12-23T13:58:00Z',
      '- a-2 | web-capture | t-9abc | vitest | 10 分 | 軽い kind=vitest runs=3 | 列で待つ（列の前に、待っている頼みが在る） | 頼んだ 2026-12-23T13:58:00Z',
    ]);
  });

  test('頼みが無ければ「無し」', async () => {
    const w = world(s => s.path === '/asks' ? { status: 200, body: { asks: [], now: NOW } } : undefined);
    expect(await heavyAsks(w.ctx)).toEqual(['待っている頼み: 無し']);
  });

  test('手の道では断る（サービスを呼ばない）', async () => {
    const w = world(() => undefined, { path: false });
    await expect(heavyAsks(w.ctx)).rejects.toThrow(/サービスの道の間だけ/);
    await expect(heavyScope(w.ctx, undefined)).rejects.toThrow(/サービスの道の間だけ/);
    await expect(heavyAuto(w.ctx, 'on')).rejects.toThrow(/サービスの道の間だけ/);
    expect(w.seen).toEqual([]);
  });
});

describe('roster heavy scope', () => {
  test('何も書かなければ、範囲と自動の今を出す（誰でも）', async () => {
    const s = scoped();
    const w = world(s.answer, { role: 'software-engineer' });
    expect(await heavyScope(w.ctx, undefined)).toEqual([
      '自動: 止めている（どの頼みも DevOps の判じに回る）',
      '範囲（自動で割り当ててよい頼みの形）: 種 cargo・vitest・playwright・長さ 20 分まで・回数 5 回まで・30 分に 5 回まで・割り当てる時の load 20 未満',
      '待ち方: 列で待つ頼みは 30 秒の内に聞き直す（来なければ列から外す）・判じを待つ頼みは 30 分で列から外す',
    ]);
  });

  test('set は、書いた欄だけを替えて置く（ほかの欄は今の値のまま）', async () => {
    const s = scoped();
    const w = world(s.answer);
    const lines = await heavyScope(w.ctx, 'set', { kinds: 'vitest,playwright', maxMinutes: '15' });
    expect(s.held.scope).toEqual({ ...SCOPE, kinds: ['vitest', 'playwright'], maxMinutes: 15 });
    expect(w.seen.filter(x => x.method === 'PUT')).toEqual([expect.objectContaining({ path: '/scope', body: { scope: { ...SCOPE, kinds: ['vitest', 'playwright'], maxMinutes: 15 }, by: 'devops' } })]);
    expect(lines[0]).toBe('範囲を置いた（自動を効かせるか・止めるかは替えていない: roster heavy auto）');
    expect(lines[2]).toContain('種 vitest・playwright・長さ 15 分まで');
  });

  test('set は DevOps Engineer メンバーだけ・軽い種だけ・1 以上の整数だけ（断った時はサービスに書かない）', async () => {
    const s = scoped();
    const member = world(s.answer, { role: 'software-engineer' });
    await expect(heavyScope(member.ctx, 'set', { maxMinutes: '15' })).rejects.toThrow(/DevOps Engineer メンバーの命令/);
    const w = world(s.answer);
    await expect(heavyScope(w.ctx, 'set', { kinds: 'vitest,image' })).rejects.toThrow(/image は自動で割り当てない種/);
    await expect(heavyScope(w.ctx, 'set', { maxRuns: '0' })).rejects.toThrow(/--max-runs は 1 以上の整数/);
    await expect(heavyScope(w.ctx, 'set', {})).rejects.toThrow(/替える欄を 1 つは書いてください/);
    await expect(heavyScope(w.ctx, undefined, { maxRuns: '3' })).rejects.toThrow(/roster heavy scope set/);
    expect([...member.seen, ...w.seen].filter(x => x.method === 'PUT')).toEqual([]);
    expect(s.held.scope).toEqual(SCOPE);
  });
});

describe('roster heavy auto', () => {
  test('on で戻し、off で止める（DevOps Engineer メンバーだけ）。同じ向きなら何も替えない', async () => {
    const s = scoped();
    const w = world(s.answer);
    expect((await heavyAuto(w.ctx, 'on'))[0]).toMatch(/^自動を効かせた:/);
    expect(s.held.auto).toBe(true);
    expect((await heavyAuto(w.ctx, 'on'))[0]).toBe('もう自動を効かせています（何も替えていない）');
    expect((await heavyAuto(w.ctx, 'off'))[0]).toMatch(/^自動を止めた:/);
    expect(s.held.auto).toBe(false);
    expect(w.seen.filter(x => x.method === 'PUT').map(x => x.body)).toEqual([{ on: true, by: 'devops' }, { on: false, by: 'devops' }]);
    expect((await heavyAuto(w.ctx, undefined))[0]).toBe('自動: 止めている（どの頼みも DevOps の判じに回る）');
  });

  test('メンバーは見られるが、替えられない', async () => {
    const s = scoped(true);
    const w = world(s.answer, { role: 'software-engineer' });
    expect((await heavyAuto(w.ctx, undefined))[0]).toMatch(/^自動: 効かせている/);
    await expect(heavyAuto(w.ctx, 'off')).rejects.toThrow(/DevOps Engineer メンバーの命令/);
    await expect(heavyAuto(w.ctx, 'stop')).rejects.toThrow(/on か off/);
    expect(s.held.auto).toBe(true);
  });
});

describe('roster heavy permit --ask（頼みを名指して割り当てる）', () => {
  /** 頼みの列と、割り当てを置く呼びを持つ偽のサービス。 */
  const service = (asks: Record<string, unknown>[]) => (s: NextSeen): NextAnswer | undefined => {
    if (s.method === 'GET' && s.path === '/asks') return { status: 200, body: { asks, now: NOW } };
    if (s.method === 'POST' && s.path === '/permits') {
      const b = s.body ?? {};
      return { status: 200, body: { outcome: 'placed', permit: { id: 1, key: b.key, project: b.project, what: b.what, from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:10:00Z', light: false, raw: false, holdsPushes: false, kinds: [] }, holding: [], now: NOW } };
    }
    return undefined;
  };
  const placed = (seen: NextSeen[]): unknown => seen.find(x => x.method === 'POST' && x.path === '/permits')?.body?.askId;

  test('--ask の id が、その Key の判じを待つ頼みに在れば名指す（形が合わなくても）', async () => {
    const w = world(service([ask('a-1', 't-x7k2'), ask('a-2', 't-x7k2')]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, light: true, kind: ['vitest'], ask: 'a-2' }, LOAD);
    expect(r.code).toBe(0);
    expect(placed(w.seen)).toBe('a-2');
    expect(r.lines).toContain('頼みを名指した: a-2（cargo build --release・30 分）。置けたら、この頼みは列から外れる');
    expect(r.lines[0]).toMatch(/^答え: 割り当てる:/);
  });

  test('--ask が無くても、判じを待つ頼みが 1 つだけで形が合えば、命令が名指す（ほかの Key の頼み・列で待つ頼みは数えない。割り当ての長さは頼み以下でよい）', async () => {
    const w = world(service([ask('a-1', 't-x7k2'), ask('b-1', 't-9abc'), ask('a-3', 't-x7k2', { keeper: false, hold: 'notHead' })]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(placed(w.seen)).toBe('a-1');
    expect(r.lines.join('\n')).toContain('頼みを名指した: a-1（cargo build --release・30 分）。t-x7k2 の判じを待つ頼みが 1 つだけで、形（軽い形か・種・長さ）が合うので、命令が名指した');
  });

  test.each([
    ['軽い形かが違う', ask('a-1', 't-x7k2', { light: true, kinds: ['vitest'] }), { what: 'build', minutes: 10 }],
    ['種が違う', ask('a-1', 't-x7k2', { light: true, kinds: ['vitest'] }), { what: 'cargo test', minutes: 10, light: true, kind: ['cargo'] }],
    ['割り当ての方が長い', ask('a-1', 't-x7k2', { minutes: 5 }), { what: 'build', minutes: 10 }],
  ])('判じを待つ頼みが 1 つでも、形が合わなければ（%s）名指さずに置いて、頼みを出す', async (_, waiting, options) => {
    const w = world(service([waiting]));
    const r = await heavyPermit(w.ctx, 't-x7k2', options, LOAD);
    expect(r.code).toBe(0);
    expect(placed(w.seen)).toBeUndefined();
    expect(r.lines.join('\n')).toMatch(/形（軽い形か・種・長さ）が置く割り当てと合わないので、名指していない（この頼みへの割り当てなら --ask a-1 で置き直す）: a-1（/);
  });

  test('--no-ask は、列を読まず、名指さずに置く', async () => {
    const w = world(service([ask('a-1', 't-x7k2')]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, ask: false }, LOAD);
    expect(r.code).toBe(0);
    expect(placed(w.seen)).toBeUndefined();
    expect(w.seen.filter(s => s.path === '/asks')).toEqual([]);
    expect(r.lines.join('\n')).not.toContain('頼み');
  });

  test('判じを待つ頼みが 2 つ以上なら、名指さずに置いて並べる', async () => {
    const w = world(service([ask('a-1', 't-x7k2'), ask('a-2', 't-x7k2', { what: 'image の build' })]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(r.code).toBe(0);
    expect(placed(w.seen)).toBeUndefined();
    expect(r.lines.join('\n')).toContain('t-x7k2 の判じを待つ頼みが 2 つ在るので、名指していない（名指すなら --ask <id>。列は roster heavy asks）: a-1（cargo build --release・30 分）・a-2（image の build・30 分）');
  });

  test('名指した頼みが列に無ければ（長さで外れた・取り下げられた）、名指さずに置いて 1 行出す', async () => {
    const w = world(service([ask('a-1', 't-9abc')]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, ask: 'a-9' }, LOAD);
    expect(r.code).toBe(0);
    expect(placed(w.seen)).toBeUndefined();
    expect(r.lines).toContain('名指した頼み a-9 は、t-x7k2 の判じを待つ頼みに無い（長さで列から外れたか、取り下げられた）。名指さずに置く');
  });

  test('列を読んだ後、置く前に頼みが外れて 400 で断られたら、名指さずにもう 1 度置いて 1 行出す', async () => {
    let reads = 0;
    const base = service([]);
    const w = world((s) => {
      // 1 度目の読みには頼みが在り、置く呼びが断られた後の読みには無い。
      if (s.method === 'GET' && s.path === '/asks') return { status: 200, body: { asks: (reads++ === 0) ? [ask('a-1', 't-x7k2')] : [], now: NOW } };
      if (s.method === 'POST' && s.path === '/permits' && s.body?.askId !== undefined) return { status: 400, type: 'ValidationException', body: '頼みが待っていない' };
      return base(s);
    });
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(r.code).toBe(0);
    expect(w.seen.filter(s => s.method === 'POST' && s.path === '/permits').map(s => s.body?.askId)).toEqual(['a-1', undefined]);
    expect(r.lines).toContain('名指した頼み a-1 は、置く前に列から外れた（長さで外れたか、取り下げられた）。名指さずに置いた');
    expect(r.lines.join('\n')).not.toContain('頼みを名指した');
  });

  test('400 で断られても、頼みがまだ列に在れば（別の訳の断り）、置き直さずに断りを返す', async () => {
    const w = world((s) => {
      if (s.method === 'GET' && s.path === '/asks') return { status: 200, body: { asks: [ask('a-1', 't-x7k2')], now: NOW } };
      if (s.method === 'POST' && s.path === '/permits') return { status: 400, type: 'ValidationException', body: '長さが合わない' };
      return undefined;
    });
    await expect(heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(/resource-scheduler が断りました（400/);
    expect(w.seen.filter(s => s.method === 'POST')).toHaveLength(1);
  });

  test('頼みが無ければ、今までどおり（名指さない・足す行も無い）', async () => {
    const w = world(service([]));
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(placed(w.seen)).toBeUndefined();
    expect(r.lines.join('\n')).not.toContain('頼み');
  });

  test('頼みの操作を持たない古いサービスでは、--ask が無ければ今までどおり置く。--ask が在れば断る', async () => {
    const old = (s: NextSeen): NextAnswer | undefined => s.path === '/asks' ? undefined : service([])(s);
    const w = world(old);
    expect((await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(0);
    await expect(heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, ask: 'a-1' }, LOAD)).rejects.toThrow(/頼みの列の読み/);
  });

  test('手の道では、--ask を断る（何も書かない）', async () => {
    const w = world(() => undefined, { path: false });
    await expect(heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, ask: 'a-1' }, LOAD)).rejects.toThrow(/--ask（頼みを名指して割り当てる）は、サービスの道の間だけ/);
    expect(w.seen).toEqual([]);
  });
});

describe('頼みの列の口（queueOf）', () => {
  test('手の道なら undefined。サービスの道なら、頼む・取り下げるを、欄を付けて呼ぶ', async () => {
    const hand = world(() => undefined, { path: false });
    expect(queueOf(hand.base, { make: hand.make })).toBeUndefined();
    const w = world((s) => {
      if (s.method === 'POST' && s.path === '/asks') return { status: 200, body: { outcome: 'keeper', ask: ask('a-1', 't-x7k2'), holding: [], now: NOW } };
      if (s.method === 'POST' && s.path === '/asks/a-1/withdraw') return { status: 200, body: { withdrawn: true } };
      return undefined;
    });
    const queue = queueOf(w.base, { make: w.make });
    const out = await queue?.ask({ id: 'a-1', key: 't-x7k2', project: 'web-capture', what: 'vitest', minutes: 10, light: true, kinds: ['vitest'], runs: 3 });
    expect(out?.outcome).toBe('keeper');
    expect(w.seen[0]?.body).toEqual(expect.objectContaining({ id: 'a-1', key: 't-x7k2', project: 'web-capture', what: 'vitest', minutes: 10, light: true, kinds: ['vitest'], runs: 3, by: 'roster' }));
    expect(w.seen[0]?.body?.lines).toBeDefined();
    expect(await queue?.withdraw('a-1')).toBe(true);
  });
});
