// 記録の口の、サービスの裏（heavy-service.ts）と道の印（heavy-path.ts）。AI-130 の段 9b。
// 記録・印・控えは、試験ごとの一時の folder に閉じる。サービスは偽の HTTP の handler（socket は使わない）で、
// 判じは「影」の folder の上の file の関数（givePermit・removePermit）にさせる。だから「2 つの裏で同じ結果」の試験が照らすのは、
// roster の側の受け渡し（頼みの欄・答えの読み・控えの書き直し・出す字）で、サービスの判じそのものは resource-scheduler の試験が持つ。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { HEAVY_BUSY, heavyCancel, heavyDropBad, heavyEnd, heavyList, heavyPermit } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { copyPermits, givePermit, type Permit, PERMITS_FILE, permitsCopiedAt, readPermits, removePermit } from '../src/heavy.ts';
import { schedulerLines } from '../src/heavy-lines.ts';
import { MIRROR_OUTBOX } from '../src/heavy-outbox.ts';
import { PATH_MARK, readPath, removePath, writePath } from '../src/heavy-path.ts';
import { recordsOf } from '../src/heavy-records.ts';
import type { RunStart } from '../src/heavy-runs.ts';
import { rereadPermits, SERVICE_RETRY_MS, SERVICE_WAIT_MS } from '../src/heavy-service.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { TpmError } from '../src/skill-sets.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-23T14:00:00.000Z';
const URL = 'http://127.0.0.1:8812';
const LOAD = (): number => 3.214;

/** サービスの答えの割り当て（wire の形）。 */
const wire = (p: Permit, id = 1): Record<string, unknown> => ({ id, key: p.key, project: p.project, what: p.what, from: p.from, until: p.until, light: p.light === true, raw: p.raw === true, holdsPushes: p.holdsPushes === true, kinds: p.kinds ?? [], ...(p.runs === undefined ? {} : { runs: p.runs }), ...(p.per30 === undefined ? {} : { per30: p.per30 }) });

/**
 * 一時の folder に、project（名は web-capture）と状態の folder を作る。base が、記録・印・控えを置く folder。
 * path が真なら、道の印（サービスの道）を置く。影（shadow）は、偽のサービスが判じに使う file の記録の folder。
 * before は、偽のサービスが答える前に呼ぶ（答えを替える・投げる）。
 */
function world(path: boolean, before: (seen: NextSeen, count: number) => NextAnswer | undefined = () => undefined) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-service-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  const shadow = join(root, 'shadow');
  mkdirSync(state, { recursive: true });
  mkdirSync(shadow);
  const project = join(root, 'web-capture');
  mkdirSync(project);
  const clock = { now: new Date(NOW) };
  const now = (): Date => clock.now;
  if (path) writePath(base, { url: URL, since: NOW, by: 'devops' });
  let count = 0;
  const { handler, seen } = nextHandler((s) => {
    count += 1;
    const early = before(s, count);
    if (early !== undefined) return early;
    const stampNow = `${now().toISOString().slice(0, 19)}Z`;
    if (s.method === 'GET' && s.path === '/permits') return { status: 200, body: { permits: readPermits(shadow).permits.filter(p => Date.parse(p.until) > now().getTime()).map((p, i) => wire(p, i + 1)), now: stampNow } };
    const b = s.body ?? {};
    if (s.method === 'POST' && s.path === '/permits') {
      const r = givePermit(shadow, { project: b.project as string, key: b.key as string, what: b.what as string, minutes: b.minutes as number, ...(b.start === undefined ? {} : { start: Date.parse(b.start as string) }), ...(b.light === true ? { light: true } : {}), ...(b.raw === true ? { raw: true } : {}), ...(b.holdsPushes === true ? { holdsPushes: true } : {}), ...(b.kinds === undefined ? {} : { kinds: b.kinds as NonNullable<Permit['kinds']> }), ...(b.runs === undefined ? {} : { runs: b.runs as number }), ...(b.per30 === undefined ? {} : { per30: b.per30 as number }) }, now, undefined, () => (b.load1 as number | undefined) ?? 0);
      if (r.kind === 'given') return { status: 200, body: { outcome: 'placed', permit: wire(r.permit), holding: [], now: stampNow } };
      if (r.kind === 'busy') return { status: 200, body: { outcome: 'busy', holding: r.holding.map(p => wire(p)), free: r.free, now: stampNow } };
      return { status: 200, body: { outcome: 'load', holding: r.holding.map(p => wire(p)), now: stampNow } };
    }
    if (s.method === 'POST' && s.path === '/permits/remove') {
      const { removed } = removePermit(shadow, b.how as 'end' | 'cancel', { key: b.key as string, from: Date.parse(b.from as string) }, now);
      return removed[0] === undefined ? { status: 200, body: { removed: false, others: [] } } : { status: 200, body: { removed: true, permit: wire(removed[0]), others: [] } };
    }
    return undefined;
  });
  const make = (url: string) => resourceSchedulerClient(url, handler);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env: { ROSTER_ROLE: 'devops-engineer' }, project, now, clients: { resourceScheduler: make } } as unknown as Context;
  return { ctx, base, shadow, file: join(base, PERMITS_FILE), seen, clock, make, now };
}

const rows = (file: string): string[] => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(l => l.startsWith('- ')) : []);

describe('道の印（resource-scheduler-path.jsonc）', () => {
  test('印が無ければ手の道（サービスを呼ばず、host の記録に書く）', async () => {
    const w = world(false);
    expect(readPath(w.base)).toBeUndefined();
    expect((await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(0);
    expect(w.seen).toEqual([]);
    expect(rows(w.file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build']);
    expect(rows(join(w.shadow, PERMITS_FILE))).toEqual([]);
  });

  test.each([
    ['JSON でない', '{ url: '],
    ['url が無い', '{}'],
    ['url が同じ host でない', '{ "url": "http://example.com:8812" }'],
  ])('読めない印（%s）は、どちらの道とも読まずに断る（何も書かない・サービスも呼ばない）', async (_, text) => {
    const w = world(false);
    writeFileSync(join(w.base, PATH_MARK), text);
    await expect(heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(/道の印（.*）.*何もしていません/);
    await expect(heavyList(w.ctx, LOAD)).rejects.toThrow(TpmError);
    expect(w.seen).toEqual([]);
    expect(existsSync(w.file)).toBe(false);
  });

  test('印を外せば手の道に戻る', async () => {
    const w = world(true);
    removePath(w.base);
    expect((await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(0);
    expect(w.seen).toEqual([]);
  });

  test('手の道の書く関数は、鍵の中で印を読み直し、サービスの道なら書かずに断る（鍵を待つ間に切り替わった時）', () => {
    const w = world(true);
    expect(() => givePermit(w.base, { project: 'ai', key: 't-x7k2', what: 'build', minutes: 10 }, w.now)).toThrow(/割り当てを書いていません: 今はサービスの道です/);
    expect(() => removePermit(w.base, 'end', { key: 't-x7k2', from: Date.parse(NOW) }, w.now)).toThrow(/今はサービスの道です/);
    expect(existsSync(w.file)).toBe(false);
  });
});

describe('サービスの道: 割り当てを置く・読む・消す', () => {
  test('置く: サービスに頼み（頼みの欄・線の値・load を添える）、host の控えに 1 行を足す。写しを送る物には控えない', async () => {
    const w = world(true);
    const r = await heavyPermit(w.ctx, 't-x7k2', { what: 'cargo test', minutes: 30, kind: ['cargo'], light: true, runs: '3', per30: '2' }, LOAD);
    expect(r.code).toBe(0);
    const post = w.seen.find(s => s.method === 'POST' && s.path === '/permits');
    expect(post?.body).toEqual({ key: 't-x7k2', project: 'web-capture', what: 'cargo test', minutes: 30, light: true, kinds: ['cargo'], runs: 3, per30: 2, load1: 3.214, lines: schedulerLines(), by: 'roster' });
    expect(rows(w.file)).toEqual(rows(join(w.shadow, PERMITS_FILE)));
    expect(rows(w.file)).toHaveLength(1);
    expect(existsSync(join(w.base, MIRROR_OUTBOX)) ? readdirSync(join(w.base, MIRROR_OUTBOX)) : []).toEqual([]);
  });

  test('先の割り当ては、始まりを添えて頼む', async () => {
    const w = world(true);
    expect((await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-23T15:00:00Z' }, LOAD)).code).toBe(0);
    expect(w.seen.find(s => s.path === '/permits' && s.method === 'POST')?.body).toMatchObject({ start: '2026-12-23T15:00:00Z' });
    expect(rows(w.file)).toEqual(['- 2026-12-23T15:00:00Z 〜 2026-12-23T15:10:00Z | web-capture | t-x7k2 | build']);
  });

  /** 同じ場面を、手の道（印の無い folder）とサービスの道で流し、命令の出す字と終了コード・host の記録の行を比べる。 */
  async function both(steps: (w: ReturnType<typeof world>) => Promise<unknown[]>): Promise<void> {
    const hand = world(false);
    const service = world(true);
    // 出す字には記録の file の path が入るので、一時の folder の名だけを均して比べる。
    const flat = (w: ReturnType<typeof world>, out: unknown[]): unknown => JSON.parse(JSON.stringify(out).replaceAll(w.base, '<記録>'));
    const a = flat(hand, await steps(hand));
    const b = flat(service, await steps(service));
    expect(b).toEqual(a);
    expect(rows(service.file)).toEqual(rows(hand.file));
    expect(hand.seen).toEqual([]);
    expect(service.seen.length).toBeGreaterThan(0);
  }

  test('2 つの裏で同じ結果: 置く → 重なる頼みは 10 で待たせる → 一覧 → 終える → 置き直せる', async () => {
    await both(async w => [
      await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 30 }, LOAD),
      await heavyPermit(w.ctx, 't-aaaa', { what: 'e2e', minutes: 20 }, LOAD),
      await heavyPermit(w.ctx, 't-aaaa', { what: 'e2e', minutes: 20, start: '2026-12-23T14:30:00Z' }, LOAD),
      await heavyList(w.ctx, LOAD),
      await heavyEnd(w.ctx, 't-x7k2', { from: '2026-12-23T14:00:00Z' }),
      await heavyList(w.ctx, LOAD),
      await heavyPermit(w.ctx, 't-bbbb', { what: 'clippy', minutes: 10 }, LOAD),
    ]);
  });

  test('2 つの裏で同じ結果: 軽い割り当てを重ねる（load が線より下なら置き、線以上なら「環境が混んでいる」で待たせる）', async () => {
    await both(async (w) => {
      const first = await heavyPermit(w.ctx, 't-x7k2', { what: 'cargo test', minutes: 30, kind: ['cargo'], light: true }, LOAD);
      w.clock.now = new Date(Date.parse(NOW) + 1000);
      const hot = await heavyPermit(w.ctx, 't-aaaa', { what: 'vitest', minutes: 30, kind: ['vitest'], light: true }, () => 25);
      const cool = await heavyPermit(w.ctx, 't-aaaa', { what: 'vitest', minutes: 30, kind: ['vitest'], light: true }, LOAD);
      return [first, hot.code, hot.lines.slice(0, 3), cool];
    });
  });

  test('2 つの裏で同じ結果: 取り消す・合わない始まり・消し方の違い', async () => {
    await both(async w => [
      await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-23T15:00:00Z' }, LOAD),
      await heavyEnd(w.ctx, 't-x7k2', { from: '2026-12-23T15:00:00Z' }),
      await heavyCancel(w.ctx, 't-x7k2', { from: '2026-12-23T15:30:00Z' }),
      await heavyCancel(w.ctx, 't-x7k2', { from: '2026-12-23T15:00:00Z' }),
      await heavyList(w.ctx, LOAD),
    ]);
  });

  test('読む: サービスの今の割り当てで、host の控えを置き換える（古い行・読めない行は消え、書き直した時刻が残る）', async () => {
    const w = world(true);
    givePermit(w.shadow, { project: 'ai', key: 't-live', what: 'build', minutes: 30 }, w.now);
    writeFileSync(w.file, '<!-- 頭 -->\n- 2026-12-23T13:00:00Z 〜 2026-12-23T16:00:00Z | ai | t-stale | 古いバージョンが書いた行\n読めない行\n');
    expect(permitsCopiedAt(w.base)).toBeUndefined();
    const lines = await heavyList(w.ctx, LOAD);
    expect(lines.join('\n')).toContain('t-live');
    expect(lines.join('\n')).not.toContain('t-stale');
    expect(readFileSync(w.file, 'utf8')).not.toContain('読めない行');
    expect(rows(w.file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build']);
    expect(permitsCopiedAt(w.base)).toBeTypeOf('number');
  });

  test('置く・消すの控えの書き直しは 1 行だけ（ほかの割り当ての行を消さない）', () => {
    const w = world(true);
    const a: Permit = { from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:30:00Z', project: 'ai', key: 't-a', what: 'a' };
    const b: Permit = { from: '2026-12-23T15:00:00Z', until: '2026-12-23T15:30:00Z', project: 'ai', key: 't-b', what: 'b' };
    copyPermits(w.base, { all: [a] }, w.now);
    copyPermits(w.base, { placed: b }, w.now);
    expect(readPermits(w.base).permits).toEqual([a, b]);
    copyPermits(w.base, { removed: { key: 't-a', from: Date.parse(a.from) } }, w.now);
    expect(readPermits(w.base).permits).toEqual([b]);
  });

  test('読めない行を消す命令は、サービスの道では断る', async () => {
    const w = world(true);
    await expect(heavyDropBad(w.ctx, { line: 'x' })).rejects.toThrow(/サービスの道では、割り当ての記録に読めない行はありません/);
  });
});

describe('サービスが応えない・遅い・断る', () => {
  /** 待ちを時計で進める口（本物の sleep をしない）。 */
  function slow(w: ReturnType<typeof world>) {
    const waits: number[] = [];
    let t = 0;
    const sleep = (ms: number): Promise<void> => {
      waits.push(ms);
      t += ms;
      return Promise.resolve();
    };
    const records = recordsOf(w.base, { make: w.make, sleep, clock: () => t });
    return { records, waits };
  }
  const ask = { project: 'ai', key: 't-x7k2', what: 'build', minutes: 10 };

  test(`応えない: ${SERVICE_RETRY_MS / 1000} 秒おきに聞き直し、${SERVICE_WAIT_MS / 1000} 秒で、置かずに断る（host の控えにも書かない）`, async () => {
    const w = world(true, () => ({ throws: new Error('connect ECONNREFUSED') }));
    const { records, waits } = slow(w);
    await expect(records.place(ask, w.now, LOAD)).rejects.toThrow(/割り当てをしていません: resource-scheduler（http:\/\/127\.0\.0\.1:8812）が 30 秒応えません。DevOps Engineer メンバーが手の道へ切り替えるのを待ってください/);
    expect(waits).toEqual(Array.from({ length: 10 }, () => SERVICE_RETRY_MS));
    expect(w.seen).toHaveLength(11);
    expect(existsSync(w.file)).toBe(false);
    await expect(records.permits()).rejects.toThrow(/割り当ての読みをしていません/);
  });

  test('短い止まりは待つ: 2 度応えず、3 度目に応えれば置く', async () => {
    const w = world(true, (_, count) => (count <= 2 ? { status: 503, type: 'Unavailable', body: '混んでいる' } : undefined));
    const { records, waits } = slow(w);
    expect(await records.place(ask, w.now, LOAD)).toMatchObject({ kind: 'given', permit: { key: 't-x7k2', from: '2026-12-23T14:00:00Z' } });
    expect(waits).toEqual([SERVICE_RETRY_MS, SERVICE_RETRY_MS]);
    expect(rows(w.file)).toHaveLength(1);
  });

  test('遅いが生きている: 答えが届かなかった呼びが置いていた時、聞き直しの「重なる」を、頼んだ物そのものなら置けたと読む', async () => {
    let dropped = false;
    const w = world(true, (s) => {
      if (dropped || s.method !== 'POST') return undefined;
      dropped = true;
      // サービスは置いたが、答えは届かない。
      givePermit(w.shadow, ask, w.now);
      return { throws: new Error('socket hang up') };
    });
    const { records } = slow(w);
    expect(await records.place(ask, w.now, LOAD)).toMatchObject({ kind: 'given', permit: { key: 't-x7k2', what: 'build', from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:10:00Z' } });
    expect(rows(w.file)).toEqual(rows(join(w.shadow, PERMITS_FILE)));
  });

  test('聞き直しの「重なる」が、ほかの者の割り当てなら、待たせる答えのまま（置けたと読まない）', async () => {
    let first = true;
    const w = world(true, () => {
      if (!first) return undefined;
      first = false;
      return { throws: new Error('timeout') };
    });
    givePermit(w.shadow, { ...ask, key: 't-other' }, w.now);
    const { records } = slow(w);
    expect(await records.place(ask, w.now, LOAD)).toMatchObject({ kind: 'busy', free: '2026-12-23T14:10:00Z' });
    expect(rows(w.file)).toEqual([]);
  });

  test('消す: 答えが届かなかった後の聞き直しで「無い」と返ったら、消したかは分からないと出し、控えをサービスの今で置き換える', async () => {
    let dropped = false;
    const w = world(true, (s) => {
      if (dropped || s.path !== '/permits/remove') return undefined;
      dropped = true;
      removePermit(w.shadow, 'end', { key: 't-x7k2', from: Date.parse(NOW) }, w.now);
      return { throws: new Error('socket hang up') };
    });
    givePermit(w.shadow, ask, w.now);
    copyPermits(w.base, { all: readPermits(w.shadow).permits }, w.now);
    const { records } = slow(w);
    expect(await records.remove('end', { key: 't-x7k2', from: Date.parse(NOW) }, w.now)).toEqual({ removed: [], bad: [], unsure: true });
    expect(rows(w.file)).toEqual([]);
  });

  test.each([
    ['ManualMode', /resource-scheduler が「手の道の間」と答えましたが、host の道の印はサービスの道のまま/],
    ['LinesMismatch', /線の値の組が、resource-scheduler の覚えた組と違います/],
  ])('409 %s は、聞き直さずに断り、訳と知らせる先を出す', async (type, message) => {
    const w = world(true, () => ({ status: 409, type, body: '断り' }));
    const r = heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    await expect(r).rejects.toThrow(message);
    // 置く呼びは 1 度だけ（その前の、頼みの列の読みは数えない: 段 11 から、判じを待つ頼みを名指すために読む。読めなくても置く）。
    expect(w.seen.filter(s => s.method === 'POST')).toHaveLength(1);
    expect(existsSync(w.file)).toBe(false);
  });

  test('形の断り（400）は、サービスの訳を出して断る', async () => {
    const w = world(true, s => (s.method === 'POST' ? { status: 400, type: 'ValidationException', body: 'minutes は 1 から 60 まで' } : undefined));
    await expect(heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(/resource-scheduler が断りました（400 minutes は 1 から 60 まで）/);
  });

  test('頼み方を渡さない呼び手は、サービスの道で回を始められない（断る）。終わりの行は host の記録に書き、サービスへ送る物に控える（手の道で始めた回の終わりを失わない）', async () => {
    // 手の道の間に、回を 1 つ始めておく。その後に、サービスの道へ替わる。
    const w = world(false);
    const records = recordsOf(w.base, { make: w.make });
    const start: RunStart = { type: 'start', id: 'r1', at: NOW, project: 'ai', key: 't-x7k2', kind: 'cargo', command: 'cargo test', worktree: w.base, dir: '.', shape: 'cargo test', print: '', load: 2, mode: 'short' };
    expect(await records.begin(w.now, () => ({ rows: [start], answer: 'go' }))).toBe('go');
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    await expect(records.begin(w.now, () => ({ rows: [{ ...start, id: 'r2' }], answer: 'go' }))).rejects.toThrow(/サービスの道でこの回を始める操作をまだ持ちません/);
    await records.end(w.now, { type: 'end', id: 'r1', end: NOW, seconds: 12, status: 0 });
    const runs = records.host.readRuns();
    expect(runs.starts.map(s => s.id)).toEqual(['r1']);
    expect(runs.ends.get('r1')).toMatchObject({ status: 0, seconds: 12 });
    expect(w.seen).toEqual([]);
    const box = readdirSync(join(w.base, MIRROR_OUTBOX)).filter(n => n.endsWith('.json'));
    expect(box.map(n => JSON.parse(readFileSync(join(w.base, MIRROR_OUTBOX, n), 'utf8')) as unknown)).toEqual([{ end: { id: 'r1', ended: NOW, seconds: 12, status: 0 } }]);
  });

  test('答えを受けた後、控えを書く前に手の道へ戻っていたら、控えを書かない（正になった host の記録を、サービスの写しで上書きしない）', async () => {
    // サービスが答える時に、DevOps Engineer メンバーが印を外した（手の道へ戻した）ことにする。
    const w = world(true, () => {
      removePath(w.base);
      return undefined;
    });
    const hand = '- 2026-12-23T16:00:00Z 〜 2026-12-23T16:30:00Z | ai | t-hand | 手の道で置いた割り当て';
    writeFileSync(w.file, `<!-- 頭 -->\n${hand}\n`);
    const records = recordsOf(w.base, { make: w.make });
    expect(await records.place(ask, w.now, LOAD)).toMatchObject({ kind: 'given' });
    expect(rows(w.file)).toEqual([hand]);
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    expect((await records.permits()).permits).toHaveLength(1);
    expect(rows(w.file)).toEqual([hand]);
    expect(copyPermits(w.base, { all: [] }, w.now)).toBe(false);
  });

  test('聞き直しの「重なる」が、同じ Key・何を・長さの、前から在る先の割り当てなら、置けたと読まない（始まりの無い頼みは、呼びの間の始まりだけ）', async () => {
    let first = true;
    const w = world(true, () => {
      if (!first) return undefined;
      first = false;
      return { throws: new Error('timeout') };
    });
    // 15:00 からの先の割り当て（同じ Key・何を・長さ）が在り、14:55 に、始まりを添えずに頼む（重なる）。
    givePermit(w.shadow, { ...ask, start: Date.parse('2026-12-23T15:00:00Z') }, w.now);
    w.clock.now = new Date('2026-12-23T14:55:00.000Z');
    const { records } = slow(w);
    expect(await records.place(ask, w.now, LOAD)).toMatchObject({ kind: 'busy', holding: [{ key: 't-x7k2', from: '2026-12-23T15:00:00Z' }] });
    expect(rows(w.file)).toEqual([]);
  });
});

test('終了コード 10 の答え（待たせる）は、サービスの道でも同じ値', async () => {
  const w = world(true);
  await heavyPermit(w.ctx, 't-x7k2', { what: 'build', minutes: 30 }, LOAD);
  expect((await heavyPermit(w.ctx, 't-aaaa', { what: 'e2e', minutes: 20 }, LOAD)).code).toBe(HEAVY_BUSY);
});

describe('控えの割り当ての読み直し（push の待ち・軽い割り当ての見張りの前に 1 度。AI-130 の段 9b）', () => {
  const light = { project: 'ai', key: 't-bbbb', what: 'vitest', minutes: 20, light: true, kinds: ['vitest' as const] };

  test('手の道では何もしない（サービスを呼ばない）', async () => {
    const w = world(false);
    expect(await rereadPermits(w.base, w.make, w.now)).toBeUndefined();
    expect(w.seen).toEqual([]);
  });

  test('サービスの道では、割り当てを 1 度読んで控えを置き換える（控えに無かった相手の割り当てが入る）', async () => {
    const w = world(true);
    givePermit(w.shadow, light, w.now);
    expect(rows(w.file)).toEqual([]);
    expect(await rereadPermits(w.base, w.make, w.now)).toBeUndefined();
    expect(w.seen.map(s => `${s.method} ${s.path}`)).toEqual(['GET /permits']);
    expect(rows(w.file)).toHaveLength(1);
    expect(rows(w.file)[0]).toContain('t-bbbb');
    expect(permitsCopiedAt(w.base)).toBe(w.now().getTime());
  });

  test('読み直せない時は、聞き直さずに戻る。控えが 10 分より古い（か、読んだ時刻が無い）時だけ 1 行を返す', async () => {
    const w = world(true, () => ({ throws: new Error('ECONNREFUSED') }));
    // 読んだ時刻が無い。
    expect(await rereadPermits(w.base, w.make, w.now)).toMatch(/^注意: 割り当ての控えが古い（サービスから読んだ時刻が無い。resource-scheduler（http:\/\/127\.0\.0\.1:8812）から読み直せなかった: 応えない）。控えのまま判じる$/);
    expect(w.seen).toHaveLength(1);
    // 今、読めた控え（新しい）。
    copyPermits(w.base, { all: [] }, w.now);
    w.clock.now = new Date(w.now().getTime() + 10 * 60_000);
    expect(await rereadPermits(w.base, w.make, w.now)).toBeUndefined();
    w.clock.now = new Date(w.now().getTime() + 60_000);
    expect(await rereadPermits(w.base, w.make, w.now)).toContain('11 分前にサービスから読んだ物');
    expect(rows(w.file)).toEqual([]);
  });

  test('読んでいる間に、ほかの命令が控えに割り当てを足したら、置き換えを見送る（置く前の一覧で、足された行を消さない）', async () => {
    const placed = '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | ai | t-cccc | 間に置いた割り当て';
    // サービスが答える時（置く前の一覧を返す）に、別の命令が控えに 1 行を足したことにする。
    const w = world(true, () => {
      writeFileSync(w.file, `<!-- 頭 -->\n${placed}\n`);
      return undefined;
    });
    expect(await rereadPermits(w.base, w.make, w.now)).toBeUndefined();
    expect(rows(w.file)).toEqual([placed]);
    // サービスの裏の読み（permits）も同じ。
    writeFileSync(w.file, '<!-- 頭 -->\n');
    expect((await recordsOf(w.base, { make: w.make }).permits()).permits).toEqual([]);
    expect(rows(w.file)).toEqual([placed]);
  });

  test('サービスが断った時（形の違う答えなど）も、控えのまま戻る', async () => {
    const w = world(true, () => ({ status: 500, type: 'InternalServerError', body: '落ちた' }));
    expect(await rereadPermits(w.base, w.make, w.now)).toContain('読み直せなかった: 500');
  });
});
