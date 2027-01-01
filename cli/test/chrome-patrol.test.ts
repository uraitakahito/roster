// 残った Chrome の見回り（t-qsn6・台帳 #2723。commands/chrome-patrol.ts）と、roster close で閉じたメンバーの Chrome を止める形。
// roster close の試験は、実の node の process（command line に profile の path を持つ）を起こして、止まるのを見る。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { ARCHIFY_PROFILE, archifyProfileIn, CHROME_LONG_MS, CHROME_TAG, chromePatrol, exeName, isChromeExe } from '../src/commands/chrome-patrol.ts';
import { CHROME_RECORD, stopChromesOf, usesProfile, type ChromeOps, type ChromeRecord } from '../src/commands/chrome.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readIncidents } from '../src/incidents.ts';
import { writeRole } from '../src/roster.ts';
import { BRIEF, world } from './helpers.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// roster close の試験が、実の node の process を起こして止まるのを待つ。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const temp = (name: string): string => realpathSync(mkdtempSync(join(tmpdir(), `roster-chrome-patrol-${name}-`)));
const HOUR = 3_600_000;
const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HELPER = '/Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Framework.framework/Versions/1/Helpers/Google Chrome Helper (Renderer).app/Contents/MacOS/Google Chrome Helper (Renderer)';

/** 偽の Chrome の口（pid → command line）。SIGTERM・SIGKILL で居なくなる（stubborn の pid は SIGTERM では居なくならない）。 */
function fakeOps(stubborn: number[] = []): ChromeOps & { procs: Map<number, string>, signals: string[] } {
  const procs = new Map<number, string>();
  const signals: string[] = [];
  return {
    procs,
    signals,
    spawnDetached: () => {
      throw new Error('起こさない');
    },
    run: () => {
      throw new Error('起こさない');
    },
    commandLine: pid => procs.get(pid),
    pidsUsing: profile => [...procs].filter(([, line]) => usesProfile(line, profile)).map(([pid]) => pid),
    exists: () => true,
    timer: () => undefined,
    stopTimer: () => undefined,
    signal(pid, sig) {
      signals.push(`${sig} ${String(pid)}`);
      if (sig === 'SIGKILL' || !stubborn.includes(pid)) procs.delete(pid);
    },
  };
}

/** 時を after ミリ秒進めた周り（起こした行の時刻は、周りの今）。 */
const later = (ctx: Context, after: number): Context => ({ ...ctx, now: () => new Date(ctx.now().getTime() + after), sleep: () => Promise.resolve() });

/** roster chrome start の行を足し、偽の口に本体を置く。 */
function started(ctx: Context, ops: ReturnType<typeof fakeOps>, pid: number, key: string | undefined): string {
  const profile = join(temp('p'), `roster-chrome-${key ?? 'x'}`);
  ops.procs.set(pid, `${CHROME} --headless=new --user-data-dir=${profile} --remote-debugging-port=0`);
  ctx.state.append(CHROME_RECORD, { event: 'start', at: ctx.now().toISOString(), pid, key, exe: CHROME, profile, ownProfile: false, log: `${profile}.log`, port: 9333 } satisfies ChromeRecord);
  return profile;
}

const row = { cwd: '/w', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
const chromeIncidents = (ctx: Context): number => readIncidents(ctx).filter(i => i.tags.includes(CHROME_TAG)).length;
const deps = (ops: ChromeOps, tmp = temp('tmp')): { ops: ChromeOps, tmp: string } => ({ ops, tmp });
/** TPM メンバーが名乗った世界（組織の見回りは、名乗った TPM 側の行の命令が打つ）。 */
async function tpmWorld(): Promise<ReturnType<typeof world>> {
  const w = world();
  await hello(w.tpm);
  return w;
}

describe('roster chrome start の Chrome の見回り', () => {
  test('名簿に居る Key の物は、2 時間までは何もしない。越えたら止めずに台帳に 1 度書き、手の行を出す', async () => {
    const w = await tpmWorld();
    writeRole(w.tpm, { key: 't-x', role: 'software-engineer', title: 'SWE t-x', address: 'file:x', ...row });
    const ops = fakeOps();
    started(w.tpm, ops, 5001, 't-x');
    expect(await chromePatrol(later(w.tpm, HOUR), { sweep: true }, deps(ops))).toEqual([]);
    const out = await chromePatrol(later(w.tpm, CHROME_LONG_MS + 60_000), { sweep: true }, deps(ops));
    const incident = readIncidents(w.tpm).at(-1);
    expect(incident).toMatchObject({ key: 't-x', type: 'efficiency', tags: [CHROME_TAG] });
    expect(incident?.text).toContain('t-x が roster chrome start で起こした Chrome（pid 5001・CDP の口 9333');
    expect(out).toEqual([`残った Chrome: t-x の pid 5001 が 2 時間 1 分 動いている（2 時間を越えた）。手: roster notify t-x で止めるよう伝えるか、使っていないと分かれば roster chrome stop 5001。台帳 #${String(incident?.n)}`]);
    expect(ops.signals).toEqual([]);
    // 2 度は書かない・出さない。
    expect(await chromePatrol(later(w.tpm, CHROME_LONG_MS + 2 * HOUR), { sweep: true }, deps(ops))).toEqual([]);
    expect(chromeIncidents(w.tpm)).toBe(1);
  });

  test('Key の無い起こし（HUMAN の terminal・TPM 側の行）は止めない。2 時間を越えたら知らせる（review-1 の指摘 1）', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    started(w.tpm, ops, 5002, undefined);
    expect(await chromePatrol(later(w.tpm, HOUR), { sweep: true }, deps(ops))).toEqual([]);
    const out = await chromePatrol(later(w.tpm, 3 * HOUR), { sweep: true }, deps(ops));
    expect(out[0]).toContain('残った Chrome: Key の無い起こし の pid 5002 が 3 時間 0 分 動いている');
    expect(out[0]).toContain('手: 起こした者（HUMAN の terminal か TPM 側の行）に確かめて roster chrome stop 5002');
    expect(ops.signals).toEqual([]);
    expect(readIncidents(w.tpm).at(-1)?.text).toContain('Key の無い起こし（HUMAN の terminal か TPM 側の行）が roster chrome start で起こした Chrome');
  });

  test('起こした Key が名簿に無ければ、2 時間を待たずに止め、止めてから台帳に書く', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    const profile = started(w.tpm, ops, 5003, 't-gone');
    const out = await chromePatrol(later(w.tpm, 10 * 60_000), { sweep: true }, deps(ops));
    expect(ops.signals).toEqual(['SIGTERM 5003']);
    const incident = readIncidents(w.tpm).at(-1);
    expect(incident?.text).toContain(`t-gone が roster chrome start で起こした Chrome（pid 5003・profile ${profile}・`);
    expect(incident?.text).toContain('見回りが止めた（止めた: pid 5003）');
    expect(out).toEqual([`残った Chrome: t-gone は名簿に居ないので止めた: pid 5003（10 分）。台帳 #${String(incident?.n)}`]);
    expect(w.tpm.state.lines<ChromeRecord>(CHROME_RECORD).at(-1)).toMatchObject({ event: 'stop', pid: 5003, profile });
  });

  test('メンバーの session では見回らない。5 分の内は見回らない（名乗る時はいつも見る）', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    started(w.tpm, ops, 5004, 't-gone');
    expect(await chromePatrol(w.role('t-x', 'file:x'), { sweep: true }, deps(ops))).toEqual([]);
    expect(await chromePatrol(w.tpm, { sweep: false }, deps(fakeOps()))).toEqual([]);
    // 今の回で見た印があるので、5 分の内の送る時の回は見ない。
    expect(await chromePatrol(later(w.tpm, 60_000), { sweep: false }, deps(ops))).toEqual([]);
    expect((await chromePatrol(later(w.tpm, 60_000), { sweep: true }, deps(ops)))[0]).toContain('t-gone は名簿に居ないので止めた');
  });

  test('部下の TPM メンバーは自分の班の Key だけを知らせ、止める物と Key の無い物は見ない（組織の見回りが見る）', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering', handOver: false });
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    writeRole(w.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', team: '/ai', boss: 'director', ...row });
    writeRole(w.tpm, { key: 'a-1', role: 'software-engineer', title: 'SWE a-1', boss: 'tpm/ai', address: 'file:a1', ...row });
    writeRole(w.tpm, { key: 'e-1', role: 'software-engineer', title: 'SWE e-1', address: 'file:e1', ...row });
    const ops = fakeOps();
    for (const [pid, key] of [[6001, 'a-1'], [6002, 'e-1'], [6003, undefined], [6004, 't-gone']] as const) started(w.tpm, ops, pid, key);
    const ai = w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm' });
    const team = await chromePatrol(later(ai, 3 * HOUR), { sweep: true }, deps(ops));
    expect(team.map(l => l.split(' が ', 1)[0])).toEqual(['残った Chrome: a-1 の pid 6001']);
    expect(ops.signals).toEqual([]);
    const all = await chromePatrol(later(w.tpm, 3 * HOUR), { sweep: true }, deps(ops));
    expect(all.map(l => (l.split(' が ', 1)[0] ?? '').split(' は', 1)[0])).toEqual(['残った Chrome: a-1 の pid 6001', '残った Chrome: e-1 の pid 6002', '残った Chrome: Key の無い起こし の pid 6003', '残った Chrome: t-gone']);
    // a-1 は班の見回りが書いた件を使う（台帳は 1 度）。
    expect(chromeIncidents(w.tpm)).toBe(4);
  });
});

describe('Archify の Chrome の孤児の見回り', () => {
  /** 一時の folder の下に Archify の profile を作り、ps の並びに本体・helper・見張りを置く。 */
  function archify(w: ReturnType<typeof world>, ops: ReturnType<typeof fakeOps>, tmp: string, mainParent: number, name = `${ARCHIFY_PROFILE}abc123`): string {
    const profile = join(tmp, name);
    mkdirSync(profile);
    const rows = [
      { pid: 700, ppid: mainParent, args: `${CHROME} --use-mock-keychain --headless=new --remote-debugging-pipe --user-data-dir=${profile} about:blank` },
      { pid: 701, ppid: 700, args: `${HELPER} --type=renderer --user-data-dir=${profile}` },
      { pid: 702, ppid: 1, args: `/Applications/Google Chrome.app/Contents/Frameworks/x/Helpers/chrome_crashpad_handler --database=${profile}/Crashpad` },
      // 起こし役の見張り（sh）も command line に profile を持つ。Chrome の仲間ではない。
      { pid: 703, ppid: 1, args: `/bin/sh /x/roster-chrome --headless=new --remote-debugging-pipe --user-data-dir=${profile} about:blank` },
    ];
    w.procs.listed = rows;
    for (const r of rows) ops.procs.set(r.pid, r.args);
    return profile;
  }

  test('本体の親が 1（孤児）なら、本体を止め、残りを片付け、profile の folder を消して、台帳に書く', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    const tmp = temp('tmp');
    const profile = archify(w, ops, tmp, 1);
    const out = await chromePatrol(w.tpm, { sweep: true }, deps(ops, tmp));
    expect(ops.signals[0]).toBe('SIGTERM 700');
    expect(ops.procs.size).toBe(0);
    expect(existsSync(profile)).toBe(false);
    const incident = readIncidents(w.tpm).at(-1);
    expect(incident).toMatchObject({ key: 'archify', tags: [CHROME_TAG] });
    expect(incident?.text).toContain(`Archify の Chrome（profile ${profile}・本体 pid 700・702・process 3 個）が、親の居ない孤児で動いていた。見回りが止めた（profile の folder も消した）。`);
    expect(out).toEqual([`残った Chrome: Archify の孤児を止めた（pid 700・702・${ARCHIFY_PROFILE}abc123）。台帳 #${String(incident?.n)}`]);
  });

  test('本体がまだ Archify の子なら、親 1 の helper（crashpad）があっても止めない（review-1 の指摘 3）', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    const tmp = temp('tmp');
    const profile = archify(w, ops, tmp, 555);
    expect(await chromePatrol(w.tpm, { sweep: true }, deps(ops, tmp))).toEqual([]);
    expect(ops.signals).toEqual([]);
    expect(existsSync(profile)).toBe(true);
  });

  test('ps が読めなければ、Archify の孤児は見ない', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    const tmp = temp('tmp');
    archify(w, ops, tmp, 1);
    w.procs.listed = undefined;
    expect(await chromePatrol(w.tpm, { sweep: true }, deps(ops, tmp))).toEqual([]);
    expect(ops.signals).toEqual([]);
  });

  test('使う process の無い 1 時間より古い Archify の profile の folder を消す（新しい物・使っている物・ほかの名は残す）', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    const tmp = temp('tmp');
    const old = (name: string): string => {
      const dir = join(tmp, name);
      mkdirSync(dir);
      const t = (w.tpm.now().getTime() - 2 * HOUR) / 1000;
      utimesSync(dir, t, t);
      return dir;
    };
    const stale = old(`${ARCHIFY_PROFILE}old1`);
    const used = old(`${ARCHIFY_PROFILE}used`);
    ops.procs.set(900, `${CHROME} --user-data-dir=${used}`);
    const other = old('roster-chrome-t-x-abc');
    mkdirSync(join(tmp, `${ARCHIFY_PROFILE}fresh`));
    w.procs.listed = [];
    const out = await chromePatrol(w.tpm, { sweep: true }, deps(ops, tmp));
    expect(out).toEqual([`残った Chrome: 使う process の無い Archify の profile の folder を 1 個消した（${tmp}）`]);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(used)).toBe(true);
    expect(existsSync(other)).toBe(true);
    expect(existsSync(join(tmp, `${ARCHIFY_PROFILE}fresh`))).toBe(true);
  });

  test('command line の読み: 実行の file の名・Chrome の仲間・Archify の profile', () => {
    expect(exeName(`${CHROME} --headless=new`)).toBe('Google Chrome');
    expect(exeName(`${HELPER} --type=renderer`)).toBe('Google Chrome Helper (Renderer)');
    expect(isChromeExe('Google Chrome')).toBe(true);
    expect(isChromeExe('Google Chrome Helper (GPU)')).toBe(true);
    expect(isChromeExe('chrome_crashpad_handler')).toBe(true);
    expect(isChromeExe(exeName('/bin/sh /x/roster-chrome --headless=new'))).toBe(false);
    expect(archifyProfileIn(`x --user-data-dir=/private/var/T/${ARCHIFY_PROFILE}Ab12 about:blank`)).toBe(`/private/var/T/${ARCHIFY_PROFILE}Ab12`);
    expect(archifyProfileIn(`x --database=/var/T/${ARCHIFY_PROFILE}Ab12/Crashpad`)).toBe(`/var/T/${ARCHIFY_PROFILE}Ab12`);
    expect(archifyProfileIn('x --user-data-dir=/var/T/roster-chrome-t-x-1')).toBeUndefined();
  });
});

describe('roster close で、閉じたメンバーの Chrome を止める', () => {
  test('stopChromesOf: その Key の動いている物だけを止め、止めた行を出す。ほかの Key の物は止めない', async () => {
    const w = await tpmWorld();
    const ops = fakeOps();
    started(w.tpm, ops, 5101, 't-x');
    started(w.tpm, ops, 5102, 't-y');
    const lines = await stopChromesOf(later(w.tpm, 0), 't-x', ops);
    expect(lines).toEqual(['Chrome を止めた: pid 5101（t-x が roster chrome start で起こした物）']);
    expect(ops.signals).toEqual(['SIGTERM 5101']);
    expect(ops.procs.has(5102)).toBe(true);
  });

  test('stopChromesOf: 記録が読めなくても落ちず、見なかったと 1 行出す（閉じるのを止めない。review-5）', async () => {
    const w = await tpmWorld();
    const broken = (): never => {
      throw new Error('壊れた行');
    };
    const ctx: Context = { ...w.tpm, state: Object.assign(Object.create(Object.getPrototypeOf(w.tpm.state) as object) as typeof w.tpm.state, w.tpm.state, { lines: broken }) };
    expect(await stopChromesOf(ctx, 't-x', fakeOps())).toEqual(['Chrome の記録（chrome.jsonl）を読めず、t-x の Chrome を見なかった: 壊れた行（roster chrome list で見る）']);
  });

  test('roster close: 閉じたメンバーが start で起こして残した process（実の process）を止め、行に出す', async () => {
    const w = await tpmWorld();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    await hello(w.role('t-x7k2', 'file:1'));
    // command line に profile の path を持つ、実の process（Chrome の代わり）。
    const profile = join(temp('close'), 'roster-chrome-t-x7k2-abc');
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)', profile], { stdio: 'ignore' });
    const pid = child.pid ?? 0;
    const exited = new Promise(resolve => child.on('exit', resolve));
    w.tpm.state.append(CHROME_RECORD, { event: 'start', at: w.tpm.now().toISOString(), pid, key: 't-x7k2', exe: process.execPath, profile, ownProfile: false, log: `${profile}.log`, port: 9333 } satisfies ChromeRecord);
    try {
      const out = await close(w.tpm, 't-x7k2');
      expect(out).toContain(`Chrome を止めた: pid ${String(pid)}（t-x7k2 が roster chrome start で起こした物）`);
      await exited;
      expect(w.tpm.state.lines<ChromeRecord>(CHROME_RECORD).at(-1)).toMatchObject({ event: 'stop', pid });
    }
    finally {
      child.kill('SIGKILL');
    }
  });
});
