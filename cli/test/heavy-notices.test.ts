// resource-scheduler の知らせの見回り（AI-130 の段 12。commands/heavy-notices.ts）。サービスは偽の口（知らせの並び・受け取り・居ない回の片付け・
// 動いているか）で、照らすのは roster の側: 知らせごとに、誰の見回りが・片付けるか・台帳に書くか・受け取るか。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyNotices, type HeavyNoticesDeps, NOTICE_BUDGET_MS, NOTICE_CHECK_EVERY_MS, NOTICE_MAX, NOTICE_TAG } from '../src/commands/heavy-notices.ts';
import { heavyAskMail } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { takeLock } from '../src/commands/usage.ts';
import type { Context } from '../src/context.ts';
import { dropFileLock } from '../src/file-lock.ts';
import { permitsDir } from '../src/heavy.ts';
import { type NoticeDoor, noticesOf } from '../src/heavy-notice-door.ts';
import { writePath } from '../src/heavy-path.ts';
import type { Runs, RunStart } from '../src/heavy-runs.ts';
import { readIncidents } from '../src/incidents.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { writeRole } from '../src/roster.ts';
import { world } from './helpers.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

type Notice = Awaited<ReturnType<NoticeDoor['list']>> extends (infer N)[] | 'down' ? N : never;
const NOW = Date.parse('2027-01-01T03:00:00Z');
const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const row = { addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
const at = (ctx: Context, ms: number): Context => ({ ...ctx, now: () => new Date(ms) });

/** 偽のサービス。受け取った知らせは、並びから外れる。 */
function fakeDoor(notices: Notice[], over: Partial<NoticeDoor> = {}) {
  const taken: number[] = [];
  const gone: string[][] = [];
  const state = { health: 'ok' as 'ok' | 'patrolStale' | 'down', list: notices, old: false, takeFails: false };
  const door: NoticeDoor = {
    url: 'http://127.0.0.1:8812',
    health: () => Promise.resolve(state.health),
    list: () => Promise.resolve(state.health === 'down' ? 'down' : state.list.filter(n => !taken.includes(n.id ?? 0))),
    take: (id) => {
      if (state.takeFails) return Promise.resolve(false);
      taken.push(id);
      return Promise.resolve(true);
    },
    gone: (runs) => {
      if (state.old) return Promise.resolve('old');
      gone.push(runs.map(r => `${r.id ?? ''}:${String(r.pid)}:${r.pidStarted ?? ''}`));
      return Promise.resolve({ ended: runs.map(r => r.id ?? ''), cleared: [] });
    },
    ...over,
  };
  return { door, taken, gone, state };
}

/** 心拍の切れた回の知らせ。 */
const unknown = (id: number, run: string, pid: number, over: Record<string, unknown> = {}): Notice => ({
  id,
  kind: 'runUnknown',
  at: new Date(NOW),
  key: 't-x',
  run: { id: run, key: 't-x', kind: 'cargo', at: new Date(NOW - 600_000), pid, pidStarted: `started-${String(pid)}`, unknown: new Date(NOW - 60_000), ...over },
} as unknown as Notice);
const overCap = (id: number, pid: number): Notice => ({ id, kind: 'runOverCap', at: new Date(NOW), key: 't-x', run: { id: `run-${String(id)}`, key: 't-x', kind: 'cargo', at: new Date(NOW - 4_000_000), pid } } as unknown as Notice);
const expired = (id: number, key: string, ask: string): Notice => ({ id, kind: 'askExpired', at: new Date(NOW), key, ask: { id: ask, key, what: 'x', minutes: 20 } } as unknown as Notice);

/** host の控えの回（始めの行だけ）。 */
const hostRuns = (...starts: { id: string, pid: number }[]): Runs => (({
  starts: starts.map(s => ({ type: 'start', id: s.id, at: new Date(NOW - 600_000).toISOString(), key: 't-x', kind: 'cargo', mode: 'permit', pid: s.pid, started: `started-${String(s.pid)}` }) as unknown as RunStart),
  ends: new Map(),
}));

/** 名乗った TPM 側の行（組織の見回り）の世界。名簿に t-x が居る。 */
async function stage() {
  const w = world();
  await hello(w.tpm, TPM);
  writeRole(w.tpm, { key: 't-x', role: 'software-engineer', title: 'SWE t-x', cwd: '/w', address: 'file:x', ...row });
  return { w, tpm: at(w.tpm, NOW) };
}
const tagged = (ctx: Context): string[] => readIncidents(ctx).filter(i => i.tags.includes(NOTICE_TAG)).map(i => i.text);
const depsOf = (door: NoticeDoor, more: Partial<HeavyNoticesDeps> = {}): HeavyNoticesDeps => ({ door: () => door, runs: () => hostRuns(), mail: () => undefined, clock: () => 0, ...more });

describe('動く条件', () => {
  test('手の道（口が無い）・メンバーの session では何もしない', async () => {
    const s = await stage();
    const f = fakeDoor([overCap(1, 700)]);
    expect(await heavyNotices(s.tpm, { sweep: true }, { door: () => undefined })).toEqual([]);
    const member = s.w.role('t-x', 'file:x');
    expect(await heavyNotices(at(member, NOW), { sweep: true }, depsOf(f.door))).toEqual([]);
    expect(f.taken).toEqual([]);
  });

  test('送る時（sweep でない）は 5 分ごと。名乗る時はいつも見る', async () => {
    const s = await stage();
    const f = fakeDoor([]);
    let calls = 0;
    const deps = depsOf({
      ...f.door,
      list: () => {
        calls += 1;
        return Promise.resolve([]);
      },
    });
    await heavyNotices(s.tpm, { sweep: false }, deps);
    await heavyNotices(at(s.tpm, NOW + 60_000), { sweep: false }, deps);
    expect(calls).toBe(1);
    await heavyNotices(at(s.tpm, NOW + 60_000), { sweep: true }, deps);
    await heavyNotices(at(s.tpm, NOW + 60_000 + NOTICE_CHECK_EVERY_MS), { sweep: false }, deps);
    expect(calls).toBe(3);
  });

  test('ほかの範囲の見回りが動いている間（鍵が取れない）は、待たずにその回を見送る', async () => {
    const s = await stage();
    const f = fakeDoor([overCap(1, 700)]);
    const held = takeLock(s.tpm, 'heavy-notices');
    expect(held).toBeDefined();
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toEqual([]);
    expect(f.taken).toEqual([]);
    if (held !== undefined) dropFileLock(held);
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toHaveLength(1);
    expect(tagged(s.tpm)).toHaveLength(1);
  });

  test('口が投げても、呼んだ命令は止めずに 1 行で見送る', async () => {
    const s = await stage();
    const f = fakeDoor([], { list: () => Promise.reject(new Error('壊れた')) });
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toEqual(['割り当ての知らせの見回りを見送った（壊れた）']);
  });
});

describe('心拍の切れた回', () => {
  test('host に process が居なければ、控えの pid と始まった時刻で片付けて受け取る（台帳には書かない）', async () => {
    const s = await stage();
    const f = fakeDoor([unknown(1, 'run-a', 700)]);
    const out = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) }));
    expect(f.gone).toEqual([['run-a:700:started-700']]);
    expect(f.taken).toEqual([1]);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('t-x の回（種 cargo・pid 700・');
    expect(out[0]).toContain('終わった回にした');
    expect(tagged(s.tpm)).toEqual([]);
  });

  test('pid が使い回されていれば（始まった時刻が違う）、居ないと見る', async () => {
    const s = await stage();
    s.w.procs.listed = [{ pid: 700, ppid: 1, args: 'other' }];
    s.w.procs.alive.set(700, { started: 'started-later', ppid: 1, command: 'other' });
    const f = fakeDoor([unknown(1, 'run-a', 700)]);
    await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) }));
    expect(f.gone).toEqual([['run-a:700:started-700']]);
  });

  test('process が居れば、片付けず・受け取らず、組織の見回りが台帳に 1 度書いて手を出す。後で居なくなれば片付ける', async () => {
    const s = await stage();
    s.w.procs.listed = [{ pid: 700, ppid: 1, args: 'roster heavy run' }];
    s.w.procs.add(700);
    const f = fakeDoor([unknown(1, 'run-a', 700)]);
    const deps = depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) });
    const out = await heavyNotices(s.tpm, { sweep: true }, deps);
    expect(f.gone).toEqual([]);
    expect(f.taken).toEqual([]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/心拍が届いていない（process は居る）。手: 共通の DevOps Engineer メンバーに、心拍の届かない訳を確かめさせる。台帳 #\d+$/);
    expect(tagged(s.tpm)).toHaveLength(1);
    // 次の回は出さない（台帳にも書かない）。
    expect(await heavyNotices(s.tpm, { sweep: true }, deps)).toEqual([]);
    expect(tagged(s.tpm)).toHaveLength(1);
    // 居なくなったら片付けて受け取る。
    s.w.procs.listed = [];
    s.w.procs.alive.delete(700);
    const later = await heavyNotices(s.tpm, { sweep: true }, deps);
    expect(f.gone).toEqual([['run-a:700:started-700']]);
    expect(f.taken).toEqual([1]);
    expect(later[0]).toContain('終わった回にした');
  });

  test('ps が読めない回は、居ないと決めない。この host の控えに無い回は片付けず、確かめられないと出す', async () => {
    const s = await stage();
    const f = fakeDoor([unknown(1, 'run-a', 700), unknown(2, 'run-b', 701)]);
    s.w.procs.listed = undefined;
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) }))).toEqual([]);
    expect(f.gone).toEqual([]);
    s.w.procs.listed = [];
    const out = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) }));
    expect(f.gone).toEqual([['run-a:700:started-700']]);
    expect(out.find(l => l.includes('pid 701'))).toContain('process は確かめられない');
    expect(f.taken).toEqual([1]);
  });

  test('host の控えに終わりの行が在る回（終わりの知らせがまだ届いていない）は、片付けず・受け取らず・出さない', async () => {
    const s = await stage();
    const f = fakeDoor([unknown(1, 'run-a', 700)]);
    const runs = hostRuns({ id: 'run-a', pid: 700 });
    runs.ends.set('run-a', { type: 'end', id: 'run-a', at: new Date(NOW).toISOString(), seconds: 3, status: 0 } as unknown as Parameters<typeof runs.ends.set>[1]);
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => runs }))).toEqual([]);
    expect(f.gone).toEqual([]);
    expect(f.taken).toEqual([]);
  });

  test('心拍が戻った・終わった回の知らせは、黙って受け取る', async () => {
    const s = await stage();
    const f = fakeDoor([unknown(1, 'run-a', 700, { unknown: undefined }), unknown(2, 'run-b', 701, { ended: new Date(NOW) })]);
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toEqual([]);
    expect(f.taken).toEqual([1, 2]);
    expect(f.gone).toEqual([]);
  });

  test('片付ける操作を持たない古い版のサービスでは、片付けず・受け取らず・出さない', async () => {
    const s = await stage();
    const f = fakeDoor([unknown(1, 'run-a', 700)]);
    f.state.old = true;
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { runs: () => hostRuns({ id: 'run-a', pid: 700 }) }))).toEqual([]);
    expect(f.taken).toEqual([]);
    expect(tagged(s.tpm)).toEqual([]);
  });
});

describe('上限を越えた回・サービスの止まり', () => {
  test('上限を越えた回は、process が居るかを添えて台帳に書き、手を出して受け取る', async () => {
    const s = await stage();
    s.w.procs.listed = [{ pid: 700, ppid: 1, args: 'x' }];
    const f = fakeDoor([overCap(1, 700), overCap(2, 701)]);
    const out = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door));
    expect(out).toHaveLength(2);
    expect(out[0]).toContain('process はまだ居る）。手: t-x の班の TPM に確かめ、固まっていれば流したメンバーに止めさせる');
    expect(out[1]).toContain('process は居ない）');
    expect(f.taken).toEqual([1, 2]);
    expect(tagged(s.tpm)).toHaveLength(2);
  });

  test('台帳に書いた後で受け取りが落ちたら、次の回は台帳に書かずに受け取りだけをやり直す', async () => {
    const s = await stage();
    const f = fakeDoor([overCap(1, 700)]);
    f.state.takeFails = true;
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toHaveLength(1);
    f.state.takeFails = false;
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toEqual([]);
    expect(f.taken).toEqual([1]);
    expect(tagged(s.tpm)).toHaveLength(1);
  });

  test('応えない・見回りが固まっている間は、戻るまで 1 度だけ台帳に書いて出す。戻ったら 1 行出す', async () => {
    const s = await stage();
    const f = fakeDoor([overCap(1, 700)]);
    f.state.health = 'down';
    const out = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/resource-scheduler（http:\/\/127\.0\.0\.1:8812）が応えない。手: 共通の DevOps Engineer メンバーに知らせる（止まったままなら、DevOps が roster heavy path manual --stopped で手の道へ戻す）。台帳 #\d+$/);
    expect(await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door))).toEqual([]);
    expect(f.taken).toEqual([]);
    f.state.health = 'ok';
    const back = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door));
    expect(back[0]).toContain('が戻った');
    expect(f.taken).toEqual([1]);
    // 固まっている時は、出したうえで知らせも読む。
    f.state.health = 'patrolStale';
    const stale = await heavyNotices(s.tpm, { sweep: true }, depsOf(fakeDoor([]).door, { door: () => ({ ...f.door, list: () => Promise.resolve([]) }) }));
    expect(stale[0]).toContain('サービスの見回りが固まっている');
    expect(tagged(s.tpm).filter(t => t.includes('resource-scheduler（'))).toHaveLength(2);
  });

  test('1 回の見回りは、長さの上限を越えたら残りを次の回に回し、扱う数にも上限が在る', async () => {
    const s = await stage();
    const many = Array.from({ length: NOTICE_MAX + 5 }, (_, i) => overCap(i + 1, 700 + i));
    const f = fakeDoor(many);
    await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door));
    expect(f.taken).toHaveLength(NOTICE_MAX);
    // 時計が上限を越えたら、そこで止める。
    const g = fakeDoor([overCap(1, 700), overCap(2, 701), overCap(3, 702)]);
    let t = 0;
    await heavyNotices(s.tpm, { sweep: true }, depsOf({
      ...g.door,
      take: (id, by) => {
        t += NOTICE_BUDGET_MS;
        return g.door.take(id, by);
      },
    }, { clock: () => t }));
    expect(g.taken).toEqual([1, 2]);
  });
});

describe('判じ待ちのまま外れた頼みと、範囲', () => {
  test('答えが返っていない頼みだけ、台帳に書いて手を出す。答えが返っている・メッセージが無い頼みは、黙って受け取る', async () => {
    const s = await stage();
    const f = fakeDoor([expired(1, 't-x', 'ask-open'), expired(2, 't-x', 'ask-done'), expired(3, 't-x', 'ask-none')]);
    const mail: HeavyNoticesDeps['mail'] = (_ctx, _key, id) => id === 'ask-open' ? { id: 'm-1', open: true } : id === 'ask-done' ? { id: 'm-2', open: false } : undefined;
    const out = await heavyNotices(s.tpm, { sweep: true }, depsOf(f.door, { mail }));
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('t-x の割り当ての頼み（id ask-open）が、答えの無いまま列から外れた');
    expect(out[0]).toContain('roster notify t-x "<頼み直す事>" --reply-to m-1');
    expect(f.taken).toEqual([1, 2, 3]);
    expect(tagged(s.tpm)).toHaveLength(1);
  });

  test('部下の TPM は自分の班の頼みだけを見る（回とサービスの事は出さない）。組織の見回りは、部下の班の頼みを見ない', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering', handOver: false });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    const director = at(w.tpm, NOW);
    await hello(director, TPM);
    writeRole(director, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', ...row });
    writeRole(director, { key: 'a-1', role: 'software-engineer', title: 'SWE a-1', cwd: aiDir, address: 'file:a-1', boss: 'tpm/ai', ...row });
    writeRole(director, { key: 'devops', role: 'devops-engineer', title: 'DevOps', cwd: w.project, address: 'file:d', ...row });
    const ai = at(w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir }), NOW);
    const f = fakeDoor([expired(1, 'a-1', 'ask-a'), expired(2, 'devops', 'ask-d'), overCap(3, 700)]);
    const mail: HeavyNoticesDeps['mail'] = (_ctx, _key, id) => ({ id: `m-${id}`, open: true });
    const fromAi = await heavyNotices(ai, { sweep: true }, depsOf(f.door, { mail }));
    expect(fromAi).toHaveLength(1);
    expect(fromAi[0]).toContain('a-1 の割り当ての頼み（id ask-a）');
    expect(f.taken).toEqual([1]);
    const fromOrg = await heavyNotices(director, { sweep: true }, depsOf(f.door, { mail }));
    expect(fromOrg.some(l => l.includes('devops の割り当ての頼み（id ask-d）'))).toBe(true);
    expect(fromOrg.some(l => l.includes('上限を越えて流れ続けた'))).toBe(true);
    expect(f.taken.sort()).toEqual([1, 2, 3]);
  });

  test('頼みの id を持つ【ask-devops】が無ければ、引く関数は undefined を返す', async () => {
    const s = await stage();
    expect(heavyAskMail(s.tpm, 't-x', 'ask-none')).toBeUndefined();
  });
});

describe('サービスの知らせの口（生成した client に偽の HTTP の handler を差す）', () => {
  /** 道の印を置いた世界の口。path が偽なら手の道。 */
  async function doorOf(answer: (seen: NextSeen) => NextAnswer | undefined, path = true) {
    const s = await stage();
    const { handler, seen } = nextHandler(answer);
    if (path) writePath(permitsDir(s.tpm), { url: 'http://127.0.0.1:8812', since: new Date(NOW).toISOString(), by: 'devops' });
    return { door: noticesOf(permitsDir(s.tpm), url => resourceSchedulerClient(url, handler)), seen };
  }
  const AT = '2027-01-01T03:00:00Z';

  test('手の道（道の印が無い）では、口が無い', async () => {
    expect((await doorOf(() => undefined, false)).door).toBeUndefined();
  });

  test('知らせを読む・受け取る・居ない回を片付ける・動いているかを聞く', async () => {
    const f = await doorOf((s) => {
      if (s.method === 'GET' && s.path === '/healthz') return { status: 200, body: { status: 'patrolStale' } };
      if (s.method === 'GET' && s.path === '/notices') return { status: 200, body: { notices: [{ id: 3, kind: 'runOverCap', at: AT, key: 't-x' }], now: AT } };
      if (s.method === 'POST' && s.path === '/notices/3/take') return { status: 200, body: { notice: { id: 3, kind: 'runOverCap', at: AT }, taken: true } };
      if (s.method === 'POST' && s.path === '/runs/gone') return { status: 200, body: { ended: ['run-a'], cleared: [], now: AT } };
      return undefined;
    });
    const door = f.door as NoticeDoor;
    expect(await door.health()).toBe('patrolStale');
    const listed = await door.list();
    expect(listed === 'down' ? [] : listed.map(n => [n.id, n.kind, n.key])).toEqual([[3, 'runOverCap', 't-x']]);
    expect(await door.take(3, 'roster-patrol')).toBe(true);
    expect(await door.gone([{ id: 'run-a', pid: 700, pidStarted: 'started-700' }], 'roster-patrol')).toEqual({ ended: ['run-a'], cleared: [] });
    expect(f.seen.find(s => s.path === '/runs/gone')?.body).toEqual({ gone: [{ id: 'run-a', pid: 700, pidStarted: 'started-700' }], by: 'roster-patrol' });
    expect(f.seen.find(s => s.path === '/notices/3/take')?.body).toEqual({ by: 'roster-patrol' });
  });

  test('応えない時は投げずに down、片付ける操作を持たない版（404 の UnknownOperationException）は old', async () => {
    const silent = (await doorOf(() => ({ throws: new Error('ECONNREFUSED') }))).door as NoticeDoor;
    expect(await silent.health()).toBe('down');
    expect(await silent.list()).toBe('down');
    expect(await silent.take(1, 'x')).toBe(false);
    expect(await silent.gone([{ id: 'run-a' }], 'x')).toBe('down');
    const old = (await doorOf(() => undefined)).door as NoticeDoor;
    expect(await old.gone([{ id: 'run-a' }], 'x')).toBe('old');
    // 手の道の間の断り（409）は、古い版とは読まない。
    const manual = (await doorOf(() => ({ status: 409, type: 'ManualMode', body: '手の道の間' }))).door as NoticeDoor;
    expect(await manual.gone([{ id: 'run-a' }], 'x')).toBe('down');
  });
});
