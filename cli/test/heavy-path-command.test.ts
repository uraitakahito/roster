// roster heavy path（AI-130 の段 9b-4）: 道を見る・切り替える命令。記録・印・控えは、試験ごとの一時の folder に閉じる。
// サービスは偽の HTTP の handler（socket は使わない）で、「手の道の間」の状態・割り当て・入った記録を持つ。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyPath } from '../src/commands/heavy-path.ts';
import { schedulerDownNote } from '../src/commands/setup.ts';
import type { Context } from '../src/context.ts';
import { givePermit, PERMITS_FILE, PERMITS_LOCK, withDirLock } from '../src/heavy.ts';
import { flushMirror } from '../src/heavy-mirror.ts';
import { queueMirror, writeMark } from '../src/heavy-outbox.ts';
import { readPath, removePath, writePath } from '../src/heavy-path.ts';
import { recordsOf } from '../src/heavy-records.ts';
import { RUNS_LOCK } from '../src/heavy-runs.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const STAMP = '2026-12-27T12:00:00Z';
const URL = 'http://127.0.0.1:8812';
/** 道の印を置いた時刻（記録を出す時刻 STAMP より前）。 */
const SINCE = '2026-12-27T11:00:00.000Z';
const ask = { project: 'ai', key: 't-x7k2', what: 'cargo test', minutes: 30 };

/** 一時の folder と、偽のサービスを作る。service.manual が「手の道の間」か、service.permits が出す割り当て。before で答えを替える。 */
function world(role = 'devops-engineer', before: (seen: NextSeen) => NextAnswer | undefined = () => undefined) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-path-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const now = (): Date => new Date(NOW);
  const service = { manual: true, permits: [] as Record<string, unknown>[], runs: [] as Record<string, unknown>[], imported: [] as Record<string, unknown>[] };
  const { handler, seen } = nextHandler((s) => {
    const early = before(s);
    if (early !== undefined) return early;
    if (s.method === 'GET' && s.path === '/manual') return { status: 200, body: { manual: service.manual } };
    if (s.method === 'PUT' && s.path === '/manual') {
      const was = service.manual;
      service.manual = s.body?.on === true;
      return { status: 200, body: { manual: service.manual, was } };
    }
    if (s.method === 'GET' && s.path === '/records') return { status: 200, body: { manual: service.manual, permits: service.permits, runs: service.runs, now: STAMP } };
    if (s.method === 'POST' && s.path === '/records') {
      if (!service.manual) return { status: 409, type: 'NotManualMode', body: '「手の道の間」でない' };
      service.imported.push(s.body ?? {});
      const permits = (s.body?.permits ?? []) as unknown[];
      const runs = (s.body?.runs ?? []) as unknown[];
      return { status: 200, body: { manual: true, permitsAdded: permits.length, permitsKnown: 0, permitsRemoved: 0, runsAdded: runs.length, runsKnown: 0, now: STAMP } };
    }
    return undefined;
  });
  const make = (url: string) => resourceSchedulerClient(url, handler);
  // container inspect の偽物: box.state が 'missing' なら無い、ほかは、その状態の container。
  const box = { state: 'running' as 'running' | 'stopped' | 'stopping' | 'missing' };
  const exec = (_cmd: string, args: string[]) => {
    if (args[0] !== 'inspect') return { status: 1, stdout: '', stderr: `知らない命令: ${args.join(' ')}` };
    if (box.state === 'missing') return { status: 1, stdout: '', stderr: 'Error: not found' };
    return {
      status: 0,
      stderr: '',
      stdout: JSON.stringify([{
        status: { state: box.state },
        configuration: {
          image: { reference: 'ghcr.io/uraitakahito/resource-scheduler@sha256:abc' },
          initProcess: { environment: ['PATH=/bin', 'RESOURCE_SCHEDULER_DB=/data/resource-scheduler.sqlite'] },
          mounts: [{ destination: '/data', options: [], source: '/v/volume.img', type: { volume: { cache: { on: {} }, format: 'ext4', name: 'resource-scheduler-data-v1', sync: { fsync: {} } } } }],
        },
      }]),
    };
  };
  const ctx = { exec, procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env: { ROSTER_ROLE: role, ROSTER_KEY: 'devops' }, project: join(root, 'ai'), now, clients: { resourceScheduler: make } } as unknown as Context;
  const rows = (): string[] => (existsSync(join(base, PERMITS_FILE)) ? readFileSync(join(base, PERMITS_FILE), 'utf8').split('\n').filter(l => l.startsWith('- ')) : []);
  return { ctx, base, box, root, service, seen, rows, now, calls: () => seen.map(s => `${s.method} ${s.path}`) };
}

const permitWire = { id: 7, key: 't-bbbb', project: 'ai', what: 'vitest', from: '2026-12-27T11:50:00Z', until: '2026-12-27T12:20:00Z', light: false, raw: false, holdsPushes: false, kinds: [] };

describe('roster heavy path（今を見る）', () => {
  test('印が無ければ手の道。写しの印が在れば、サービスの「手の道の間」も出す', async () => {
    const w = world('software-engineer');
    expect(await heavyPath(w.ctx, undefined)).toEqual(['道: 手の道（host の file の仕組みが判じる。印が無い）', 'サービス: 見ていない（道の印も、写しの印も無い）']);
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    expect(await heavyPath(w.ctx, undefined)).toEqual(['道: 手の道（host の file の仕組みが判じる。印が無い）', `サービス（${URL}）: 「手の道の間」（何も判じない）`]);
  });

  test('host の印とサービスの状態が食い違えば、目立つ 1 行を出す。応えない時は、読めないと出す', async () => {
    const w = world('software-engineer');
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    const lines = await heavyPath(w.ctx, undefined);
    expect(lines[0]).toContain('道: サービスの道');
    expect(lines[2]).toMatch(/^⚠ 食い違い: host の印はサービスの道なのに、サービスは「手の道の間」/);
    w.service.manual = false;
    expect(await heavyPath(w.ctx, undefined)).toHaveLength(2);
    const down = world('software-engineer', () => ({ throws: new Error('ECONNREFUSED') }));
    writePath(down.base, { url: URL, since: NOW, by: 'devops' });
    expect((await heavyPath(down.ctx, undefined))[1]).toMatch(/^サービス: 読めない（.*応えません）$/);
  });
});

describe('roster heavy path service（手の道 → サービスの道）', () => {
  test('DevOps Engineer メンバーだけが打てる。写しの印が無ければ断る', async () => {
    const member = world('software-engineer');
    await expect(heavyPath(member.ctx, 'service')).rejects.toThrow(/DevOps Engineer メンバーの命令です/);
    await expect(heavyPath(member.ctx, 'manual')).rejects.toThrow(/DevOps Engineer メンバーの命令です/);
    await expect(heavyPath(member.ctx, 'on')).rejects.toThrow(/service か manual/);
    const w = world();
    await expect(heavyPath(w.ctx, 'service')).rejects.toThrow(/写しの印が無い/);
    expect(readPath(w.base)).toBeUndefined();
    expect(w.seen).toEqual([]);
  });

  test('控えを送り切り、今の割り当ての全部を「これが全て」として入れ、印を置いてから「手の道の間」を外す', async () => {
    const w = world();
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    givePermit(w.base, ask, w.now);
    const lines = await heavyPath(w.ctx, 'service');
    expect(lines[0]).toContain('サービスの道に切り替えた');
    expect(lines[1]).toContain('入れた割り当て: 1 つ');
    // 順: 状態を読む → 控え（割り当ての写し）を送る → 全部を入れる → 外す。
    expect(w.calls()).toEqual(['GET /manual', 'POST /records', 'POST /records', 'PUT /manual']);
    expect(w.service.imported[1]).toMatchObject({ replacePermits: true, permits: [{ key: 't-x7k2', what: 'cargo test' }], runs: [] });
    expect(w.service.manual).toBe(false);
    expect(readPath(w.base)).toMatchObject({ url: URL, by: 'devops' });
    // 鍵は手放してある。もう 1 度打っても、何も替えない。
    expect(existsSync(join(w.base, PERMITS_LOCK))).toBe(false);
    expect((await heavyPath(w.ctx, 'service'))[0]).toContain('もうサービスの道です');
  });

  test('サービスが「手の道の間」でない・読めない行が在る・控えを送り切れない・数が合わない時は、手の道のまま', async () => {
    const judging = world();
    writeMark(judging.base, { url: URL, since: NOW, by: 'devops' });
    judging.service.manual = false;
    await expect(heavyPath(judging.ctx, 'service')).rejects.toThrow(/「手の道の間」でない/);

    const bad = world();
    writeMark(bad.base, { url: URL, since: NOW, by: 'devops' });
    writeFileSync(join(bad.base, PERMITS_FILE), '<!-- 頭 -->\n- 読めない行\n');
    await expect(heavyPath(bad.ctx, 'service')).rejects.toThrow(/読めない行が 1 つ在る/);

    let fail = true;
    const down = world('devops-engineer', s => (s.path === '/records' && fail ? { throws: new Error('ECONNREFUSED') } : undefined));
    writeMark(down.base, { url: URL, since: NOW, by: 'devops' });
    queueMirror(down.base, { permits: [{ key: 't-x7k2', project: 'ai', what: 'build', from: STAMP, until: '2026-12-27T12:30:00Z' }] });
    await expect(heavyPath(down.ctx, 'service')).rejects.toThrow(/写しの控えを送り切れない（残り 1 件/);
    expect(readPath(down.base)).toBeUndefined();
    expect(existsSync(join(down.base, PERMITS_LOCK))).toBe(false);
    fail = false;

    const short = world('devops-engineer', s => (s.method === 'POST' && s.path === '/records' ? { status: 200, body: { manual: true, permitsAdded: 0, permitsKnown: 0, permitsRemoved: 0, runsAdded: 0, runsKnown: 0, now: STAMP } } : undefined));
    writeMark(short.base, { url: URL, since: NOW, by: 'devops' });
    givePermit(short.base, ask, short.now);
    await expect(heavyPath(short.ctx, 'service')).rejects.toThrow(/入れた割り当ての数（0）が、host の記録の数（1）と合わない/);
    expect(readPath(short.base)).toBeUndefined();
    expect(short.service.manual).toBe(true);
  });

  test('切り替えの間（記録を入れている間）、手の道の命令は鍵を取れず、記録を書けない', async () => {
    const tried: string[] = [];
    let base = '';
    const w = world('devops-engineer', (s) => {
      if (s.method !== 'POST' || s.path !== '/records') return undefined;
      for (const name of [PERMITS_LOCK, RUNS_LOCK]) {
        try {
          withDirLock(base, name, '記録', () => undefined, 50);
          tried.push(`${name}: 取れた`);
        }
        catch {
          tried.push(`${name}: 取れない`);
        }
      }
      return undefined;
    });
    base = w.base;
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    await heavyPath(w.ctx, 'service');
    expect(tried).toEqual([`${PERMITS_LOCK}: 取れない`, `${RUNS_LOCK}: 取れない`]);
    // 済んだ後は、サービスの道なので、手の道の書き込みは印で断られる。
    expect(() => givePermit(w.base, ask, w.now)).toThrow(/サービスの道/);
  });

  test('「手の道の間」を外せなければ、置いた印を戻す（手の道のまま）', async () => {
    const w = world('devops-engineer', s => (s.method === 'PUT' ? { throws: new Error('ECONNRESET') } : undefined));
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    await expect(heavyPath(w.ctx, 'service')).rejects.toThrow(/切り替えていません（手の道のまま）: 「手の道の間」を外すができません/);
    expect(readPath(w.base)).toBeUndefined();
  });
});

describe('roster heavy path（切り替えの途中で止まった形を、命令で戻す）', () => {
  test('「手の道の間」を外す呼びが通ったのに答えが届かない時は、読み直して、外れていれば印を残して済ませる', async () => {
    const held: { service?: { manual: boolean } } = {};
    const w = world('devops-engineer', (s) => {
      if (s.method !== 'PUT' || held.service === undefined) return undefined;
      held.service.manual = false;
      return { throws: new Error('ECONNRESET') };
    });
    held.service = w.service;
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    expect((await heavyPath(w.ctx, 'service'))[0]).toContain('サービスの道に切り替えた');
    expect(w.calls().slice(-2)).toEqual(['PUT /manual', 'GET /manual']);
    expect(readPath(w.base)).toBeDefined();
    expect(await heavyPath(w.ctx, undefined)).toHaveLength(2);
  });

  test('外せたかを読めない時は印を残し（命令は断られる向き）、打ち直すと外す所だけを済ませる', async () => {
    // 状態の読みと、控えの送り・割り当ての入れ（POST 2 度）は通し、外す所から落とす。
    let fail = false;
    let posts = 0;
    const w = world('devops-engineer', (s) => {
      if (s.method === 'POST' && s.path === '/records' && ++posts === 2) fail = true;
      return fail && s.path === '/manual' ? { throws: new Error('ECONNREFUSED') } : undefined;
    });
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    givePermit(w.base, ask, w.now);
    const { ctx } = w;
    await expect(heavyPath(ctx, 'service')).rejects.toThrow(/切り替えの途中で止まりました: 印は置いたが/);
    expect(readPath(w.base)).toBeDefined();
    expect(w.service.manual).toBe(true);
    fail = false;
    expect((await heavyPath(ctx, undefined)).at(-1)).toMatch(/^⚠ 食い違い: host の印はサービスの道なのに.*roster heavy path service、手の道へ戻すなら roster heavy path manual/);
    const before = w.service.imported.length;
    expect((await heavyPath(ctx, 'service'))[0]).toContain('切り替えの続きを済ませた');
    expect(w.service.manual).toBe(false);
    // 続きは外すだけで、記録を入れ直さない。
    expect(w.service.imported).toHaveLength(before);
  });

  test('印が無いのにサービスが判じている時は、path manual が「手の道の間」に戻すだけをする（host の記録は替えない）', async () => {
    const w = world();
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    givePermit(w.base, ask, w.now);
    w.service.manual = false;
    w.service.permits = [permitWire];
    expect((await heavyPath(w.ctx, undefined)).at(-1)).toMatch(/^⚠ 食い違い: host の印は手の道なのに、サービスは判じている.*roster heavy path manual でサービスを「手の道の間」に戻す/);
    const rows = w.rows();
    expect((await heavyPath(w.ctx, 'manual'))[0]).toContain('を「手の道の間」に戻した');
    expect(w.service.manual).toBe(true);
    expect(w.rows()).toEqual(rows);
    expect(w.calls().filter(c => c === 'GET /records')).toEqual([]);
    expect((await heavyPath(w.ctx, 'manual'))[0]).toContain('もう手の道です（印が無く、サービスも「手の道の間」');
  });
});

describe('roster heavy path manual（サービスの道 → 手の道）', () => {
  test('サービスを「手の道の間」にしてから記録を出し、host の割り当てを置き換えて、印を外す', async () => {
    const w = world();
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    w.service.manual = false;
    w.service.permits = [permitWire];
    w.service.runs = [{ id: 'lost-0001', key: 't-bbbb', project: 'ai', kind: 'vitest', mode: 'permit', at: STAMP, light: false, worktree: '/x', dir: '.', shape: 'vitest', print: '', command: 'npx vitest run', load1: 1, idle: false, stuck: false }];
    // host の控えの古い行は、サービスが出した物で置き換わる。
    writeFileSync(join(w.base, PERMITS_FILE), '<!-- 頭 -->\n- 2026-12-27T10:00:00Z 〜 2026-12-27T10:30:00Z | ai | t-old | 古い控え\n');
    const lines = await heavyPath(w.ctx, 'manual');
    expect(w.calls()).toEqual(['PUT /manual', 'GET /records']);
    expect(w.seen[0]?.body).toEqual({ on: true, by: 'devops' });
    expect(w.service.manual).toBe(true);
    expect(w.rows()).toEqual(['- 2026-12-27T11:50:00Z 〜 2026-12-27T12:20:00Z | ai | t-bbbb | vitest']);
    expect(readPath(w.base)).toBeUndefined();
    expect(lines[0]).toContain('手の道に切り替えた');
    expect(lines[2]).toContain('host では流れていない（t-bbbb の lost-0001');
    // 手の道の命令が、すぐ書ける（鍵は手放してある）。
    expect((await recordsOf(w.base).place(ask, w.now, () => 3)).kind).toBe('busy');
    expect((await heavyPath(w.ctx, 'manual'))[0]).toContain('もう手の道です');
  });

  test('サービスが応えなければ、何も替えない（サービスの道のまま）。記録を出せなかった時は、打ち直せば続きから済む', async () => {
    const down = world('devops-engineer', () => ({ throws: new Error('ECONNREFUSED') }));
    writePath(down.base, { url: URL, since: NOW, by: 'devops' });
    await expect(heavyPath(down.ctx, 'manual')).rejects.toThrow(/「手の道の間」にするができません: resource-scheduler（.*）が応えません/);
    expect(readPath(down.base)).toBeDefined();

    let fail = true;
    const half = world('devops-engineer', s => (s.path === '/records' && fail ? { throws: new Error('ECONNRESET') } : undefined));
    writePath(half.base, { url: URL, since: NOW, by: 'devops' });
    half.service.manual = false;
    await expect(heavyPath(half.ctx, 'manual')).rejects.toThrow(/記録の出しができません/);
    expect(half.service.manual).toBe(true);
    expect(readPath(half.base)).toBeDefined();
    expect((await heavyPath(half.ctx, undefined)).at(-1)).toMatch(/^⚠ 食い違い/);
    fail = false;
    expect((await heavyPath(half.ctx, 'manual'))[0]).toContain('手の道に切り替えた');
    expect(readPath(half.base)).toBeUndefined();
  });
});

describe('roster heavy path manual --stopped（サービスが応えない時）', () => {
  test('container が動いている・無い間は断る。旗の組み合わせの誤りも断る', async () => {
    const w = world();
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true })).rejects.toThrow(/resource-scheduler\.box が動いている.*先に container を止める/);
    w.box.state = 'stopping';
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true })).rejects.toThrow(/止まりきっていない（今の状態: stopping）/);
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: '/x' })).rejects.toThrow(/止まりきっていない/);
    w.box.state = 'missing';
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true })).rejects.toThrow(/打つ行を出せません: container resource-scheduler\.box が無い/);
    expect(readPath(w.base)).toBeDefined();
    expect(w.seen).toEqual([]);
    await expect(heavyPath(w.ctx, 'service', {}, { stopped: true })).rejects.toThrow(/--stopped は manual と一緒に/);
    await expect(heavyPath(w.ctx, 'manual', {}, { records: '/x' })).rejects.toThrow(/--records は manual --stopped と一緒に/);
    const member = world('software-engineer');
    await expect(heavyPath(member.ctx, 'manual', {}, { stopped: true })).rejects.toThrow(/DevOps Engineer メンバーの命令です/);
  });

  test('止まっていて --records が無ければ、DB を「手の道の間」にして記録を出す 2 行を出すだけで、何も替えない', async () => {
    const w = world();
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    w.box.state = 'stopped';
    const lines = await heavyPath(w.ctx, 'manual', {}, { stopped: true });
    const run = 'roster infra run resource-scheduler -- container run --rm -v resource-scheduler-data-v1:/data -e RESOURCE_SCHEDULER_DB=/data/resource-scheduler.sqlite ghcr.io/uraitakahito/resource-scheduler@sha256:abc';
    expect(lines[1]).toBe(`  1. DB を「手の道の間」にする:  ${run} manual on --by devops`);
    expect(lines[2]).toBe(`  2. 記録を出す:  (umask 077; ${run} export > ${join(w.base, 'resource-scheduler-export.json')})`);
    expect(lines[4]).toContain('15 分の内の記録だけを受ける');
    expect(lines[4]).toContain('消さずに残す');
    expect(lines[5]).toContain('3 が済むまで container を起こさない');
    expect(lines[3]).toContain('roster heavy path manual --stopped --records');
    expect(readPath(w.base)).toBeDefined();
    expect(w.seen).toEqual([]);
  });

  test('止めた後に DB から出した記録で、手の道になる（「手の道の間」にする前の記録・読めない file は受けない）', async () => {
    const w = world();
    writePath(w.base, { url: URL, since: SINCE, by: 'devops' });
    w.box.state = 'stopped';
    writeFileSync(join(w.base, PERMITS_FILE), '<!-- 頭 -->\n- 2026-12-27T10:00:00Z 〜 2026-12-27T10:30:00Z | ai | t-old | 古い控え\n');
    const file = join(w.root, 'export.json');
    const out = { manual: false, permits: [permitWire], runs: [{ id: 'lost-0001', key: 't-bbbb' }], now: STAMP };
    writeFileSync(file, JSON.stringify(out));
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/「手の道の間」にする前に出した物/);
    writeFileSync(file, '{');
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/JSON として読めない/);
    writeFileSync(file, JSON.stringify({ manual: true, permits: [{ ...permitWire, from: 'いつか' }], runs: [], now: STAMP }));
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/読めない時刻が在る/);
    // 今のサービスの道に切り替える前の記録・出してから 15 分を越えた記録は受けない。
    writeFileSync(file, JSON.stringify({ ...out, manual: true, now: '2026-12-27T10:59:59Z' }));
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/今のサービスの道に切り替える（.*）より前に出した物/);
    writeFileSync(file, JSON.stringify({ ...out, manual: true, now: '2026-12-27T11:44:00Z' }));
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/出してから 16 分経っている/);
    writeFileSync(file, JSON.stringify({ manual: true, permits: [], runs: [] }));
    await expect(heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file })).rejects.toThrow(/出した時刻（now）が無い/);
    expect(readPath(w.base)).toBeDefined();
    expect(w.rows()).toHaveLength(1);

    writeFileSync(file, JSON.stringify({ ...out, manual: true }));
    const lines = await heavyPath(w.ctx, 'manual', {}, { stopped: true, records: file });
    expect(lines[0]).toContain('手の道に切り替えた');
    expect(lines[0]).toContain('この file は消さずに残す');
    expect(existsSync(file)).toBe(true);
    expect(lines[2]).toContain('host では流れていない（t-bbbb の lost-0001');
    expect(w.rows()).toEqual(['- 2026-12-27T11:50:00Z 〜 2026-12-27T12:20:00Z | ai | t-bbbb | vitest']);
    expect(readPath(w.base)).toBeUndefined();
    // サービスは 1 度も呼ばない。手の道の命令が、すぐ書ける。
    expect(w.seen).toEqual([]);
    expect(existsSync(join(w.base, PERMITS_LOCK))).toBe(false);
    expect((await recordsOf(w.base).place(ask, w.now, () => 3)).kind).toBe('busy');
  });

  test('container が無い時も、--records の記録は受ける。鍵を待つ間にほかの命令が切り替えていたら、何も替えない', async () => {
    const file = (w: { root: string }): string => {
      const path = join(w.root, 'export.json');
      writeFileSync(path, JSON.stringify({ manual: true, permits: [permitWire], runs: [], now: STAMP }));
      return path;
    };
    const gone = world();
    writePath(gone.base, { url: URL, since: SINCE, by: 'devops' });
    gone.box.state = 'missing';
    expect((await heavyPath(gone.ctx, 'manual', {}, { stopped: true, records: file(gone) }))[0]).toContain('手の道に切り替えた');
    expect(gone.rows()).toHaveLength(1);

    // 記録を読んだ後・鍵を取る前に、ほかの命令が手の道にして、割り当てを書いた形（時計を読む所で起こす）。
    const late = world();
    writePath(late.base, { url: URL, since: SINCE, by: 'devops' });
    late.box.state = 'stopped';
    const path = file(late);
    (late.ctx as { now: () => Date }).now = () => {
      removePath(late.base);
      return new Date(NOW);
    };
    expect((await heavyPath(late.ctx, 'manual', {}, { stopped: true, records: path }))[0]).toContain('もう手の道です（鍵を待つ間に');
    expect(late.rows()).toEqual([]);
  });
});

describe('roster heavy path service（控えが、送り切った後に足された時）', () => {
  test('鍵を取った時に控えが残っていれば、手放して送り直す。3 度続けば、何も替えずに断る', async () => {
    const entry = { permits: [{ key: 't-late', project: 'ai', what: 'build', from: STAMP, until: '2026-12-27T12:30:00Z' }] };
    const w = world();
    writeMark(w.base, { url: URL, since: NOW, by: 'devops' });
    let flushes = 0;
    const once: typeof flushMirror = async (...args) => {
      const out = await flushMirror(...args);
      if (++flushes === 1) queueMirror(w.base, entry);
      return out;
    };
    expect((await heavyPath(w.ctx, 'service', { flush: once }))[0]).toContain('サービスの道に切り替えた');
    expect(flushes).toBe(2);
    // 足された控えは、入れる前に送られている。
    expect(w.calls()).toEqual(['GET /manual', 'POST /records', 'POST /records', 'PUT /manual']);
    expect(w.service.imported[0]).toMatchObject({ permits: [{ key: 't-late' }] });

    const busy = world();
    writeMark(busy.base, { url: URL, since: NOW, by: 'devops' });
    const always: typeof flushMirror = async (...args) => {
      const out = await flushMirror(...args);
      queueMirror(busy.base, entry);
      return out;
    };
    await expect(heavyPath(busy.ctx, 'service', { flush: always })).rejects.toThrow(/送り切るたびに足された（3 度）/);
    expect(readPath(busy.base)).toBeUndefined();
    expect(busy.service.manual).toBe(true);
    expect(busy.calls().filter(c => c === 'PUT /manual')).toEqual([]);
  });
});

describe('roster setup --check の頭の 1 行（schedulerDownNote）', () => {
  test('サービスの道の間に container が止まっている・無い時だけ出す', () => {
    const w = world();
    w.box.state = 'stopped';
    expect(schedulerDownNote(w.ctx)).toEqual([]);
    writePath(w.base, { url: URL, since: NOW, by: 'devops' });
    expect(schedulerDownNote(w.ctx)[0]).toMatch(/^⚠ resource-scheduler（.*resource-scheduler\.box）が止まっている: 今はサービスの道.*roster heavy path manual --stopped/);
    w.box.state = 'missing';
    expect(schedulerDownNote(w.ctx)[0]).toMatch(/が無い: 今はサービスの道/);
    w.box.state = 'running';
    expect(schedulerDownNote(w.ctx)).toEqual([]);
  });
});
