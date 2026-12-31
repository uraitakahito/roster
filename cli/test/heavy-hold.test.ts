// 割り当ての「いつまで」の後（AI-130 の段 7。heavy-hold.ts）: いつまでを過ぎても内の回が流れている割り当ては空けない・種ごとの 1 回の上限を越えたら空けて出す。
// 記録と鍵は、試験ごとの一時の folder に閉じる。process は作り物（本物の ps を読まない）。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyEnd, heavyList, heavyPermit, heavyReturn } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { BLENDER_RUN_SECONDS } from '../src/heavy-blender.ts';
import { capSeconds, heldUntil, HOLD_AHEAD_MS, type HoldProcs, holdOf, IDLE_GRACE_MS, overCap, overCapRow, STOP_GRACE_SECONDS } from '../src/heavy-hold.ts';
import { givePermit, LIGHT_RUN_SECONDS, lightPairUntil, lightPartner, MAX_MINUTES, type Permit, permitBusy, permitEnd, permitHeldOver, PERMITS_FILE, readPermits, removePermit } from '../src/heavy.ts';
import { readRuns, type RunEnd, RUNS_FILE, type RunStart } from '../src/heavy-runs.ts';
import { KILL_WAIT_MS, TERM_WAIT_MS } from '../src/heavy-group.ts';
import { holdingSlots } from '../src/push-wait.ts';

/** 12:00:00Z から minutes 分後の時刻。 */
const at = (minutes: number): Date => new Date(Date.parse('2026-12-27T12:00:00.000Z') + minutes * 60_000);
const utc = (minutes: number): string => `${at(minutes).toISOString().slice(0, 19)}Z`;

/** 試験の時計。 */
const clock = { now: at(0) };

/** 一時の folder（base が記録と鍵を置く folder）と、DevOps Engineer メンバーの ctx。 */
function setup() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-hold-')));
  const base = join(root, 'state');
  mkdirSync(join(base, 'project'), { recursive: true });
  mkdirSync(join(root, 'ai'));
  clock.now = at(0);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: join(base, 'project') }, env: { ROSTER_ROLE: 'devops-engineer' }, project: join(root, 'ai'), now: () => clock.now } as unknown as Context;
  return { ctx, base };
}

/** 居る process（pid と始まった時刻の字）だけを答える口。 */
const procsOf = (alive: Record<number, string>, rows: HoldProcs['list'] = () => []): HoldProcs => ({ startedAt: pid => alive[pid], list: rows });

/** 記録に行を書き足す。 */
function seed(base: string, rows: (RunStart | RunEnd)[]) {
  writeFileSync(join(base, RUNS_FILE), `${rows.map(r => JSON.stringify(r)).join('\n')}\n`, { flag: 'a' });
}

/** 割り当ての内の回の始めの行（既定は t-aaaa の、12:00 に始まる割り当ての内の cargo test。pid 7001 の heavy run が流している）。 */
function run(over: Partial<RunStart> = {}): RunStart {
  return { type: 'start', id: over.id ?? `r-${Math.random()}`, at: at(5).toISOString(), pid: 7001, started: 'S1', project: 'ai', key: 't-aaaa', kind: 'cargo', command: 'cargo test', worktree: '/w', dir: '.', shape: 'cargo test', print: '', load: 2, mode: 'permit', slot: utc(0), ...over };
}

/** 割り当てを 1 つ置く（now の時刻で）。 */
function give(base: string, key: string, minutes: number, over: { start?: number, light?: boolean, holdsPushes?: boolean } = {}, procs?: HoldProcs) {
  return givePermit(base, { project: 'ai', key, what: `${key} の試し`, minutes, ...(over.start === undefined ? {} : { start: over.start }), ...(over.light === true ? { light: true, kinds: ['vitest'] } : {}), ...(over.holdsPushes === true ? { holdsPushes: true } : {}) }, () => clock.now, undefined, () => 3, procs === undefined ? undefined : holdOf(base, () => clock.now, procs));
}

const A: Pick<Permit, 'key' | 'from' | 'until'> = { key: 't-aaaa', from: utc(0), until: utc(10) };

describe('種ごとの 1 回の上限', () => {
  test('軽い割り当ての内の回は 5 分・Blender の回は 10 分（どちらも止まりきる猶予を足す）・ほかは 60 分', () => {
    expect(capSeconds({ kind: 'vitest', light: true })).toBe(LIGHT_RUN_SECONDS + STOP_GRACE_SECONDS);
    expect(capSeconds({ kind: 'blender' })).toBe(BLENDER_RUN_SECONDS + STOP_GRACE_SECONDS);
    expect(capSeconds({ kind: 'cargo' })).toBe(MAX_MINUTES * 60);
    expect([capSeconds({ kind: 'shot', light: true }), capSeconds({ kind: 'blender' }), capSeconds({ kind: 'image' })]).toEqual([315, 615, 3600]);
  });

  test('止まりきる猶予は、group を止める待ち（SIGTERM の後と SIGKILL の後）の和', () => {
    expect(STOP_GRACE_SECONDS * 1000).toBe(TERM_WAIT_MS + KILL_WAIT_MS);
  });
});

describe('割り当てを空けない時刻（heldUntil）', () => {
  const live = procsOf({ 7001: 'S1' });

  test('いつまでが過ぎるまでは答えない（回が越えるかは、過ぎるまで分からない）。過ぎた時に内の回が流れていれば、始まり＋上限まで空けない', () => {
    const { base } = setup();
    seed(base, [run()]);
    const runs = readRuns(base);
    expect(heldUntil(A, runs, at(9), live)).toBeUndefined();
    expect(heldUntil(A, runs, at(10), live)).toBe(at(65).getTime());
    expect(heldUntil(A, runs, at(64), live)).toBe(at(65).getTime());
  });

  test('回が終わっていれば空ける。終わりの行が無くても、流した heavy run の process が居なければ空ける（親が止まった時・終わりの知らせが欠けた時）', () => {
    const { base } = setup();
    seed(base, [run({ id: 'done' }), { type: 'end', id: 'done', end: at(11).toISOString(), seconds: 360, status: 0 }]);
    expect(heldUntil(A, readRuns(base), at(12), live)).toBeUndefined();
    const lost = setup();
    seed(lost.base, [run()]);
    expect(heldUntil(A, readRuns(lost.base), at(12), procsOf({}))).toBeUndefined();
    // pid が別の process に使い回されていても（始まった時刻が違う）、流れていると読まない。
    expect(heldUntil(A, readRuns(lost.base), at(12), procsOf({ 7001: 'ほかの process' }))).toBeUndefined();
  });

  test('ほかの Key・ほかの割り当ての回、割り当ての外の短い物は数えない', () => {
    const { base } = setup();
    seed(base, [run({ key: 't-bbbb' }), run({ slot: utc(-30) }), run({ mode: 'short', slot: undefined })]);
    expect(heldUntil(A, readRuns(base), at(12), live)).toBeUndefined();
  });

  test('内の回がいくつも流れていれば、上限に届くのがいちばん遅い時刻', () => {
    const { base } = setup();
    seed(base, [run({ at: at(2).toISOString() }), run({ at: at(8).toISOString(), kind: 'vitest', light: true })]);
    expect(heldUntil(A, readRuns(base), at(10), live)).toBe(at(62).getTime());
  });

  test('軽い割り当ての内の回は、始まりから 5 分 15 秒まで', () => {
    const { base } = setup();
    seed(base, [run({ at: at(9).toISOString(), kind: 'vitest', light: true })]);
    expect(heldUntil(A, readRuns(base), at(10), live)).toBe(at(9).getTime() + 315_000);
    expect(heldUntil(A, readRuns(base), new Date(at(9).getTime() + 315_000), live)).toBeUndefined();
  });

  test('組み終えて自分の binary を流しているだけの cargo run（起こしたままの server）は数えない。ps が読めない時は数える', () => {
    const { base } = setup();
    seed(base, [run({ command: 'cargo run -p server', shape: 'cargo run' })]);
    const runs = readRuns(base);
    expect(heldUntil(A, runs, at(12), live)).toBeUndefined();
    expect(heldUntil(A, runs, at(12), procsOf({ 7001: 'S1' }, () => undefined))).toBe(at(65).getTime());
    // 始まりから IDLE_GRACE_MS の内は、組んでいると読む。
    const early = { ...A, until: utc(5) };
    expect(heldUntil(early, runs, new Date(at(5).getTime() + IDLE_GRACE_MS - 1), live)).toBe(at(65).getTime());
  });
});

describe('上限を越えて流れ続けている回（overCap）', () => {
  const live = procsOf({ 7001: 'S1' });

  test('上限に届いた後も流れている回は、割り当てを空けて、行に出す。割り当ての行がもう無くても出す', () => {
    const { base } = setup();
    seed(base, [run()]);
    const runs = readRuns(base);
    const permits = [{ ...A, project: 'ai', what: 'x' }];
    expect(overCap(permits, runs, at(64), live)).toEqual([]);
    expect(heldUntil(A, runs, at(65), live)).toBeUndefined();
    const over = overCap(permits, runs, at(65), live);
    expect(over.map(s => s.key)).toEqual(['t-aaaa']);
    expect(overCap([], runs, at(65), live)).toHaveLength(1);
    expect(overCapRow(over[0] as RunStart)).toBe(`- t-aaaa | cargo test（${utc(5)} から・1 回の上限 60 分・heavy run の pid 7001・割り当ての始まり ${utc(0)}）`);
  });

  test('いつまでが過ぎていない割り当ての内の回・終わった回は出さない', () => {
    const { base } = setup();
    seed(base, [run({ kind: 'vitest', light: true }), run({ id: 'done' }), { type: 'end', id: 'done', end: at(70).toISOString(), seconds: 1, status: 0 }]);
    const runs = readRuns(base);
    expect(overCap([{ ...A, until: utc(80), project: 'ai', what: 'x' }], runs, at(75), live)).toEqual([]);
    expect(overCap([{ ...A, project: 'ai', what: 'x' }], runs, at(75), live).map(s => s.kind)).toEqual(['vitest']);
  });
});

describe('割り当てを置く・消す（givePermit・removePermit）', () => {
  const live = procsOf({ 7001: 'S1' });
  const rows = (base: string): string[] => readFileSync(join(base, PERMITS_FILE), 'utf8').split('\n').filter(l => l.startsWith('- '));

  test('いつまでを過ぎても内の回が流れている割り当てとは、重なる割り当てを置かせない。入るいちばん早い始まりは、遅くても空く時刻', () => {
    const { base } = setup();
    expect(give(base, 't-aaaa', 10).kind).toBe('given');
    seed(base, [run()]);
    clock.now = at(12);
    const r = give(base, 't-bbbb', 20, {}, live);
    expect(r).toMatchObject({ kind: 'busy', free: utc(65) });
    expect(r.kind === 'busy' ? r.holding.map(p => p.key) : []).toEqual(['t-aaaa']);
    expect(rows(base)).toHaveLength(1);
  });

  test('いつまでが過ぎるまでは、今までどおり、いつまでの直後から先の割り当てを置ける（内の回が流れていても）', () => {
    const { base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run()]);
    clock.now = at(6);
    expect(give(base, 't-bbbb', 20, { start: at(10).getTime() }, live)).toMatchObject({ kind: 'given', permit: { from: utc(10), until: utc(30) } });
  });

  test('空いていない行は、ほかの割り当てを書く時にも記録に残す。回が終われば、過ぎた行として消える', () => {
    const { base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run({ id: 'r1' })]);
    clock.now = at(12);
    expect(give(base, 't-bbbb', 20, { start: at(70).getTime() }, live).kind).toBe('given');
    expect(rows(base).map(l => l.includes('t-aaaa'))).toEqual([true, false]);
    seed(base, [{ type: 'end', id: 'r1', end: at(13).toISOString(), seconds: 480, status: 0 }]);
    clock.now = at(14);
    expect(give(base, 't-cccc', 10, {}, live).kind).toBe('given');
    expect(rows(base).some(l => l.includes('t-aaaa'))).toBe(false);
  });

  test('空けない時刻の口を作った後（鍵を待つ間）にいつまでが過ぎた割り当ても、空いていないと読む', () => {
    const { base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run()]);
    // いつまでの 3 秒前に作り、いつまでの 1 秒後に聞く。
    clock.now = new Date(at(10).getTime() - 3000);
    const held = holdOf(base, () => clock.now, live);
    expect(held({ ...A, project: 'ai', what: 'x' })).toBeUndefined();
    clock.now = new Date(at(10).getTime() + 1000);
    expect(held({ ...A, project: 'ai', what: 'x' })).toBe(at(65).getTime());
    expect(givePermit(base, { project: 'ai', key: 't-bbbb', what: 'x', minutes: 20 }, () => clock.now, undefined, () => 3, held).kind).toBe('busy');
    // 作った時に、いつまでが HOLD_AHEAD_MS より先の割り当ては照らさない（先の割り当ては、今までどおり置ける）。
    clock.now = new Date(at(10).getTime() - HOLD_AHEAD_MS - 1000);
    const early = holdOf(base, () => clock.now, live);
    clock.now = new Date(at(10).getTime() + 1000);
    expect(early({ ...A, project: 'ai', what: 'x' })).toBeUndefined();
  });

  test('空けない時刻を渡さなければ、今までどおり、いつまでだけで見る', () => {
    const { base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run()]);
    clock.now = at(12);
    expect(give(base, 't-bbbb', 20).kind).toBe('given');
  });

  test('end は、いつまでを過ぎても空いていない行も消せる（DevOps Engineer メンバーが手で空ける）', () => {
    const { base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run()]);
    clock.now = at(12);
    const held = holdOf(base, () => clock.now, live);
    expect(removePermit(base, 'end', { key: 't-aaaa', from: at(0).getTime() }, () => clock.now, undefined, held).removed).toHaveLength(1);
    expect(give(base, 't-bbbb', 20, {}, live).kind).toBe('given');
  });
});

describe('命令の出力（roster heavy permit・list・end）', () => {
  const live = procsOf({ 7001: 'S1' });

  test('待たせる答えと一覧に、空いていない訳と、遅くても空く時刻を出す', async () => {
    const { ctx, base } = setup();
    await heavyPermit(ctx, 't-aaaa', { what: 'cargo test', minutes: 10 }, () => 3, live);
    seed(base, [run()]);
    clock.now = at(12);
    const r = await heavyPermit(ctx, 't-bbbb', { what: 'vitest', minutes: 20 }, () => 3, live);
    expect(r.code).toBe(10);
    expect(r.lines[0]).toContain(`t-aaaa の cargo test、内の回が流れている間（遅くても ${utc(65)} まで）`);
    expect(r.lines[0]).toContain(`${utc(65)} の後に頼み直す`);
    expect(r.lines.join('\n')).toContain(`（いつまでは過ぎたが、内の回が流れているので空けていない。回が終われば空く。遅くても ${utc(65)} に空ける）`);
    const list = await heavyList(ctx, () => 3, live);
    expect(list[0]).toBe('過ぎていない割り当て:');
    expect(list[1]).toContain('t-aaaa');
    expect(list[1]).toContain('内の回が流れているので空けていない');
  });

  test('上限を越えて流れ続けている回を、permit と list の出力に出す（割り当ては空けてある）', async () => {
    const { ctx, base } = setup();
    await heavyPermit(ctx, 't-aaaa', { what: 'cargo test', minutes: 10 }, () => 3, live);
    seed(base, [run()]);
    clock.now = at(66);
    const list = (await heavyList(ctx, () => 3, live)).join('\n');
    expect(list).toContain('過ぎていない割り当て: 無し');
    expect(list).toContain('1 回の上限を越えて流れ続けている回（割り当ては空けた。');
    expect(list).toContain(`- t-aaaa | cargo test（${utc(5)} から`);
    const r = await heavyPermit(ctx, 't-bbbb', { what: 'vitest', minutes: 20 }, () => 3, live);
    expect(r.code).toBe(0);
    expect(r.lines.join('\n')).toContain('1 回の上限を越えて流れ続けている回');
  });

  test('流れている回が無ければ、出力は今までどおり', async () => {
    const { ctx } = setup();
    await heavyPermit(ctx, 't-aaaa', { what: 'cargo test', minutes: 10 }, () => 3, live);
    expect((await heavyList(ctx, () => 3, live)).join('\n')).not.toMatch(/内の回|上限を越えて/);
  });

  test('roster heavy end は、空いていない行を消す', async () => {
    const { ctx, base } = setup();
    await heavyPermit(ctx, 't-aaaa', { what: 'cargo test', minutes: 10 }, () => 3, live);
    seed(base, [run()]);
    clock.now = at(12);
    expect((await heavyEnd(ctx, 't-aaaa', { from: utc(0) }, live))[0]).toBe('消した:');
    expect(readPermits(base).permits).toEqual([]);
  });
});

describe('重なる相手・push を待たせる割り当て', () => {
  const permit = (over: Partial<Permit>): Permit => ({ from: utc(0), until: utc(10), project: 'ai', key: 't-aaaa', what: 'x', ...over });
  const held = (p: Permit): number | undefined => p.key === 't-aaaa' ? at(14).getTime() : undefined;

  test('空く時刻は、いつまでと空けない時刻の遅い方', () => {
    const p = permit({});
    expect(permitEnd(p)).toBe(at(10).getTime());
    expect(permitEnd(p, held)).toBe(at(14).getTime());
    expect([permitBusy(p, at(12)), permitBusy(p, at(12), held), permitBusy(p, at(14), held)]).toEqual([false, true, false]);
    expect([permitHeldOver(p, at(9), held), permitHeldOver(p, at(12), held), permitHeldOver(p, at(12))]).toEqual([false, true, false]);
  });

  test('軽い割り当ての重なる相手は、いつまでを過ぎても内の回が流れている割り当ても', () => {
    const mine = permit({ key: 't-bbbb', from: utc(5), until: utc(35), light: true });
    const other = permit({ light: true });
    expect(lightPartner([mine, other], mine, at(12))).toBeUndefined();
    expect(lightPartner([mine, other], mine, at(12), held)).toBe(other);
    expect(lightPairUntil([mine, other], at(12))).toBeUndefined();
    expect(lightPairUntil([mine, other], at(12), held)).toBe(utc(14));
  });

  test('push を待たせる印の付いた割り当ては、いつまでを過ぎても内の回が流れている間、push を待たせる', () => {
    const p = permit({ holdsPushes: true });
    expect(holdingSlots([p], 't-bbbb', at(12))).toEqual([]);
    expect(holdingSlots([p], 't-bbbb', at(12), held)).toEqual([p]);
    expect(holdingSlots([p], 't-aaaa', at(12), held)).toEqual([]);
  });
});

describe('流す側が、自分の割り当てを返す（roster heavy return）', () => {
  const live = procsOf({ 7001: 'S1' });
  const none = procsOf({});
  /** t-aaaa のメンバーの ctx。 */
  const member = (ctx: Context, key = 't-aaaa'): Context => ({ ...ctx, env: { ROSTER_KEY: key, ROSTER_ROLE: 'software-engineer' } });
  const rows = (base: string): string[] => readPermits(base).permits.map(p => `${p.key} ${p.from}`);

  test('始まった自分の割り当てを返すと、行が消え、次の割り当てがすぐ置ける', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 30);
    clock.now = at(5);
    const out = await heavyReturn(member(ctx), {}, none);
    expect(out[0]).toBe('返した（割り当てを終えた。この後の回は、割り当ての内として流れない）:');
    expect(out[1]).toContain(`- ${utc(0)} 〜 ${utc(30)} | ai | t-aaaa`);
    expect(rows(base)).toEqual([]);
    expect(give(base, 't-bbbb', 20).kind).toBe('given');
  });

  test('ほかのメンバーの割り当ては返せない（自分の Key の行だけを見る）。Key の無い session・TPM 側は打てない', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 30);
    clock.now = at(5);
    expect((await heavyReturn(member(ctx, 't-bbbb'), {}, none))[0]).toBe('返す割り当てが無い（t-bbbb の、始まって過ぎていない割り当ては無い。何も消していない）');
    expect((await heavyReturn(member(ctx, 't-bbbb'), { from: utc(0) }, none))[0]).toContain('返す割り当てが無い');
    expect(rows(base)).toEqual([`t-aaaa ${utc(0)}`]);
    await expect(heavyReturn({ ...ctx, env: {} }, {}, none)).rejects.toThrow('名簿の Key を持つメンバーが、自分の CPU の割り当てを返す命令です');
    await expect(heavyReturn({ ...ctx, env: { ROSTER_KEY: 'tpm', ROSTER_ROLE: 'tpm' } }, {}, none)).rejects.toThrow('名簿の Key を持つメンバー');
  });

  test('内で始めた回が流れている間は返さない。終わりの行が付けば返せる', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 30);
    seed(base, [run({ id: 'r1' })]);
    clock.now = at(8);
    await expect(heavyReturn(member(ctx), {}, live)).rejects.toThrow('この割り当ての内で始めた回が、まだ流れている');
    expect(rows(base)).toEqual([`t-aaaa ${utc(0)}`]);
    // 流した heavy run が居なくなれば（親が止まった・終わりの行が欠けた）、流れていないと読んで返せる。
    expect((await heavyReturn(member(ctx), {}, none))[0]).toContain('返した');
    expect(rows(base)).toEqual([]);
  });

  test('--from が無ければ、始まる前の割り当ては返さない。名指せば取り消す', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 30, { start: at(20).getTime() });
    const out = await heavyReturn(member(ctx), {}, none);
    expect(out[0]).toBe('返す割り当てが無い（t-aaaa の、始まって過ぎていない割り当ては無い。何も消していない）');
    expect(out[1]).toBe('t-aaaa の今の行（返すなら --from <始まり> で名指す）:');
    expect(rows(base)).toEqual([`t-aaaa ${utc(20)}`]);
    expect((await heavyReturn(member(ctx), { from: utc(20) }, none))[0]).toBe('返した（始まる前の割り当てを取り消した）:');
    expect(rows(base)).toEqual([]);
    await expect(heavyReturn(member(ctx), { from: 'きのう' }, none)).rejects.toThrow('UTC の形');
  });

  test('いつまでを過ぎても空いていない割り当て（内の回が流れている）は返せず、回が終われば、過ぎた割り当ては返す物が無い', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 10);
    seed(base, [run({ id: 'r1' })]);
    clock.now = at(12);
    await expect(heavyReturn(member(ctx), {}, live)).rejects.toThrow('まだ流れている');
    expect((await heavyReturn(member(ctx), {}, none))[0]).toContain('返す割り当てが無い');
  });

  test('push を待たせる印の付いた割り当てを返すと、知らせが要らない事を出す', async () => {
    const { ctx, base } = setup();
    give(base, 't-aaaa', 30, { holdsPushes: true });
    clock.now = at(5);
    expect(await heavyReturn(member(ctx), {}, none)).toContain('push を待たせる印も外れた（DevOps Engineer メンバーへの「止めた」の知らせは要らない）');
    expect(holdingSlots(readPermits(base).permits, 't-bbbb', clock.now)).toEqual([]);
  });
});
