import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, onTestFinished, test, vi } from 'vitest';
import { ALWAYS_FLAGS, chromeArgs, readDevToolsPort, readListeningPort, resolveChrome } from '../src/chrome.ts';
import { CHROME_RECORD, chromeExpire, EXPIRE_LOG, chromeList, chromeRun, chromeStart, chromeStop, START_MINUTES, startedChromeLines, usesProfile, type ChromeOps, type ChromeRecord } from '../src/commands/chrome.ts';
import type { Context } from '../src/context.ts';
import { heavyPermit } from '../src/commands/heavy.ts';
import { MIRROR_OUTBOX, type MirrorEntry } from '../src/heavy-outbox.ts';
import { LIGHT_RUN_SECONDS, SHORT_COUNT } from '../src/heavy.ts';
import { writePath } from '../src/heavy-path.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { world } from './helpers.ts';
import { type NextAnswer, nextHandler, type NextSeen } from './next-fake.ts';

const temp = (name: string): string => realpathSync(mkdtempSync(join(tmpdir(), `roster-chrome-test-${name}-`)));

describe('旗の組み（src/chrome.ts）', () => {
  const home = temp('home');
  const profile = join(temp('p'), 'profile');

  test('いつもの旗を前に置き、headless・profile の後ろにメンバーの引数を置く', () => {
    expect(chromeArgs({ args: ['--screenshot=/x.png', 'https://example.com'], profile }, home)).toEqual([
      '--use-mock-keychain',
      '--password-store=basic',
      '--no-first-run',
      '--no-default-browser-check',
      '--headless=new',
      `--user-data-dir=${profile}`,
      '--screenshot=/x.png',
      'https://example.com',
    ]);
    expect(ALWAYS_FLAGS.slice(0, 2)).toEqual(['--use-mock-keychain', '--password-store=basic']);
  });

  test('メンバーが --headless を書けば足さない。--headed なら付けない。両方は断る', () => {
    expect(chromeArgs({ args: ['--headless=old'], profile }, home).filter(a => a.startsWith('--headless'))).toEqual(['--headless=old']);
    expect(chromeArgs({ args: [], profile, headed: true }, home).some(a => a.startsWith('--headless'))).toBe(false);
    expect(() => chromeArgs({ args: ['--headless'], profile, headed: true }, home)).toThrow('--headed と、Chrome の引数の --headless が両方あります');
  });

  test('CDP の口: --port を渡せば足す。メンバーが同じ値を書いていれば重ねない。違えば断る', () => {
    expect(chromeArgs({ args: [], profile, port: 0 }, home)).toContain('--remote-debugging-port=0');
    expect(chromeArgs({ args: ['--remote-debugging-port=19555'], profile, port: 19555 }, home).filter(a => a.startsWith('--remote-debugging-port'))).toEqual(['--remote-debugging-port=19555']);
    expect(() => chromeArgs({ args: ['--remote-debugging-port=19555'], profile, port: 0 }, home)).toThrow('--port 0 と、Chrome の引数の --remote-debugging-port=19555 が違います');
  });

  test('使わせない旗を断る', () => {
    expect(() => chromeArgs({ args: ['--password-store=keychain'], profile }, home)).toThrow('--password-store=keychain は使えません');
    expect(() => chromeArgs({ args: ['--user-data-dir=/tmp/x'], profile }, home)).toThrow('--user-data-dir は Chrome の引数に書かず');
    expect(() => chromeArgs({ args: ['--profile-directory=Default'], profile }, home)).toThrow('--profile-directory は使えません');
    expect(() => chromeArgs({ args: ['--remote-debugging-address=0.0.0.0'], profile }, home)).toThrow('--remote-debugging-address=0.0.0.0 は使えません');
    expect(chromeArgs({ args: ['--remote-debugging-address=127.0.0.1'], profile }, home)).toContain('--remote-debugging-address=127.0.0.1');
  });

  test('1 本の - の旗も -- の形に揃えて見て、揃えた形を Chrome に渡す（review-3 の指摘 1）', () => {
    expect(() => chromeArgs({ args: ['-password-store=keychain'], profile }, home)).toThrow('--password-store=keychain は使えません');
    expect(() => chromeArgs({ args: ['-user-data-dir=/tmp/x'], profile }, home)).toThrow('--user-data-dir は Chrome の引数に書かず');
    expect(() => chromeArgs({ args: ['-profile-directory=Default'], profile }, home)).toThrow('--profile-directory は使えません');
    expect(() => chromeArgs({ args: ['-remote-debugging-address=0.0.0.0'], profile }, home)).toThrow('--remote-debugging-address=0.0.0.0 は使えません');
    expect(chromeArgs({ args: ['-headless', '-window-size=900,700', 'https://example.com'], profile }, home)).toEqual([
      '--use-mock-keychain',
      '--password-store=basic',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${profile}`,
      '--headless',
      '--window-size=900,700',
      'https://example.com',
    ]);
  });

  test('profile が ~/Library/Application Support の下なら断る（symlink を通しても。まだ無い folder でも）', () => {
    const support = join(home, 'Library', 'Application Support');
    mkdirSync(join(support, 'Google', 'Chrome'), { recursive: true });
    expect(() => chromeArgs({ args: [], profile: join(support, 'Google', 'Chrome') }, home)).toThrow('HUMAN のふだんのブラウザの profile');
    expect(() => chromeArgs({ args: [], profile: join(support, 'Chromium', 'new') }, home)).toThrow('HUMAN のふだんのブラウザの profile');
    const link = join(temp('link'), 'chrome');
    symlinkSync(join(support, 'Google'), link);
    expect(() => chromeArgs({ args: [], profile: join(link, 'Chrome') }, home)).toThrow('HUMAN のふだんのブラウザの profile');
    // macOS の既定の file system は大小を分けない（review-3 の指摘 2）。
    expect(() => chromeArgs({ args: [], profile: join(home, 'library', 'application support', 'Google', 'Chrome') }, home)).toThrow('HUMAN のふだんのブラウザの profile');
  });
});

describe('バイナリの選び（resolveChrome）', () => {
  /** puppeteer の置き場を真似た home（バージョンごとに Chrome for Testing を置く）。 */
  function puppeteerHome(versions: string[]): string {
    const home = temp('pp');
    for (const v of versions) {
      const dir = join(home, '.cache', 'puppeteer', 'chrome', `mac_arm-${v}`, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'Google Chrome for Testing'), '');
    }
    return home;
  }

  test('既定は $ROSTER_CHROME、無ければ Google Chrome。.app は中の実行の file に読み替える', () => {
    expect(resolveChrome(undefined, {})).toBe('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    expect(resolveChrome(undefined, { ROSTER_CHROME: '/opt/chromium/chromium' })).toBe('/opt/chromium/chromium');
    expect(resolveChrome('/Applications/Chromium.app/', {})).toBe('/Applications/Chromium.app/Contents/MacOS/Chromium');
  });

  test('for-testing は、いちばん新しいバージョン。@ でバージョンの頭を絞る', () => {
    const home = puppeteerHome(['155.0.7000.1', '156.0.8078.47', '99.0.1.1']);
    expect(resolveChrome('for-testing', {}, home)).toContain('mac_arm-156.0.8078.47');
    expect(resolveChrome('for-testing@155', {}, home)).toContain('mac_arm-155.0.7000.1');
    expect(() => resolveChrome('for-testing@157', {}, home)).toThrow('Chrome for Testing 157 が');
  });

  test('Chrome の仲間でない名は断る', () => {
    expect(() => resolveChrome('/bin/sh', {})).toThrow('--bin が Chrome の仲間ではありません');
  });
});

describe('DevToolsActivePort（readDevToolsPort）', () => {
  test('起こした時刻より古い file は、前に落ちた Chrome の残りとして読まない', () => {
    const profile = temp('dt');
    writeFileSync(join(profile, 'DevToolsActivePort'), '19555\n/devtools/browser/x\n');
    const old = new Date('2026-11-01T00:00:00Z');
    utimesSync(join(profile, 'DevToolsActivePort'), old, old);
    expect(readDevToolsPort(profile, Date.parse('2026-11-20T00:00:00Z'))).toBeUndefined();
    expect(readDevToolsPort(profile, old.getTime())).toBe(19555);
  });
});

/** Chrome の process の偽物。起こすと親と helper を 1 つ置き、DevToolsActivePort を書く。 */
function fakeOps(options: { port?: number, stubborn?: boolean, helperStays?: boolean, writesPort?: boolean } = {}): ChromeOps & { procs: Map<number, string>, signals: string[], runs: string[][], timers: { seconds: number, command: string[], cwd: string, state: string | undefined, log: string }[], timerStops: string[] } {
  const procs = new Map<number, string>();
  const signals: string[] = [];
  const runs: string[][] = [];
  const timers: { seconds: number, command: string[], cwd: string, state: string | undefined, log: string }[] = [];
  const timerStops: string[] = [];
  let next = 5000;
  const profileOf = (args: string[]): string => args.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length) ?? '';
  return {
    procs,
    signals,
    runs,
    timers,
    timerStops,
    timer(seconds, command, o) {
      timers.push({ seconds, command, cwd: o.cwd, state: o.env.ROSTER_STATE, log: o.log });
      return 7000 + timers.length;
    },
    stopTimer(pid, marker) {
      timerStops.push(`${String(pid)} ${marker}`);
    },
    spawnDetached(exe, args, log) {
      const pid = next += 1;
      procs.set(pid, `${exe} ${args.join(' ')}`);
      procs.set(next += 1, `${exe} Helper --type=renderer --user-data-dir=${profileOf(args)}`);
      // 本物と同じく、口 0 なら DevToolsActivePort を書き、口を決めたなら log に「DevTools listening on」だけを書く。
      const fixed = args.find(a => a.startsWith('--remote-debugging-port='))?.slice('--remote-debugging-port='.length);
      if (options.writesPort !== false) {
        if (fixed === undefined || fixed === '0') writeFileSync(join(profileOf(args), 'DevToolsActivePort'), `${String(options.port ?? 9333)}\n/devtools/browser/x\n`);
        else appendFileSync(log, `DevTools listening on ws://127.0.0.1:${fixed}/devtools/browser/x\n`);
      }
      return pid;
    },
    run(exe, args) {
      runs.push([exe, ...args]);
      procs.set(next += 1, `chrome_crashpad_handler --user-data-dir=${profileOf(args)}`);
      return { status: 0, stdout: 'out', stderr: '', timedOut: false };
    },
    commandLine: pid => procs.get(pid),
    pidsUsing: profile => [...procs].filter(([, line]) => usesProfile(line, profile)).map(([pid]) => pid),
    exists: path => !path.includes('missing'),
    signal(pid, sig) {
      signals.push(`${sig} ${pid}`);
      const line = procs.get(pid) ?? '';
      const helper = line.includes('Helper') || line.includes('crashpad');
      if (sig === 'SIGKILL' || (!options.stubborn && !(helper && options.helperStays === true))) procs.delete(pid);
    },
  };
}

describe('roster chrome start・list・stop', () => {
  /** メンバーの周り（Key は t-x）。 */
  const member = (): Context => world().role('t-x', 'file:x');
  const recordsOf = (ctx: Context): ChromeRecord[] => ctx.state.lines<ChromeRecord>(CHROME_RECORD);

  test('start: 旗を付けて裏で起こし、CDP の URL を出して記録する。前に残った DevToolsActivePort は消してから起こす', async () => {
    const ctx = member();
    const ops = fakeOps({ port: 41234 });
    const profile = temp('given');
    writeFileSync(join(profile, 'DevToolsActivePort'), '1111\n');
    const lines = await chromeStart(ctx, ['--host-resolver-rules=MAP x 127.0.0.1'], { bin: '/x/Google Chrome for Testing', profile }, ops);
    expect(lines).toContain('CDP: http://127.0.0.1:41234');
    const line = ops.procs.get(5001) ?? '';
    for (const flag of ['--use-mock-keychain', '--password-store=basic', '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`]) expect(line).toContain(flag);
    expect(recordsOf(ctx)).toMatchObject([{ event: 'start', pid: 5001, key: 't-x', profile, ownProfile: false, port: 41234 }]);
  });

  test('start: 口を書かなければ、止めて片付け、誤りにする（記録しない）', async () => {
    const ctx = member();
    const ops = fakeOps({ writesPort: false });
    await expect(chromeStart(ctx, [], { bin: '/x/chromium' }, ops)).rejects.toThrow('CDP の口を開きませんでした');
    expect(ops.procs.size).toBe(0);
    expect(recordsOf(ctx)).toEqual([]);
  });

  test('list・stop: 動いている物を出し、止めると親・残りの helper を止め、作った profile を消して list から外す', async () => {
    const ctx = member();
    const ops = fakeOps({ helperStays: true });
    await chromeStart(ctx, [], { bin: '/x/chromium' }, ops);
    const [started] = recordsOf(ctx);
    if (started?.event !== 'start') throw new Error('start の行が無い');
    expect(existsSync(started.profile)).toBe(true);
    expect(chromeList(ctx, ops)[0]).toContain('pid 5001');
    const lines = await chromeStop(ctx, [5001], ops);
    expect(lines[0]).toContain('止めた: pid 5001');
    expect(ops.signals).toEqual(['SIGTERM 5001', 'SIGTERM 5002', 'SIGKILL 5002']);
    expect(ops.procs.size).toBe(0);
    expect(existsSync(started.profile)).toBe(false);
    expect(chromeList(ctx, ops)).toEqual(['動いている Chrome は無い']);
    await expect(chromeStop(ctx, [5001], ops)).rejects.toThrow('pid 5001 は、roster chrome start で起こして動いている Chrome ではありません');
  });

  test('start の時限: 既定 10 分の時計を起こし、記録と行に止める時刻を出す。--minutes で替える・範囲の外は起こさずに断る（t-qsn6）', async () => {
    const ctx = member();
    const ops = fakeOps();
    const lines = await chromeStart(ctx, [], { bin: '/x/chromium' }, ops);
    const [started] = recordsOf(ctx);
    if (started?.event !== 'start') throw new Error('start の行が無い');
    const until = new Date(Date.parse(started.at) + START_MINUTES * 60_000).toISOString();
    expect(started.until).toBe(until);
    // 時計は、消えない state の folder で、絶対の path の roster を打ち、出力を state の log へ足す（review-3 の指摘 1）。
    expect(ops.timers).toEqual([{ seconds: 600, command: [join(ctx.root, 'cli', 'bin', 'roster'), 'chrome', 'expire', '5001', started.at], cwd: ctx.state.dir, state: ctx.state.dir, log: join(ctx.state.dir, EXPIRE_LOG) }]);
    expect(started.timer).toBe(7001);
    expect(lines.at(-1)).toBe(`止める: roster chrome stop 5001（使い終えたら止める。止めなくても ${until} に roster が止める。長く使うなら起こす時に --minutes <分>。120 まで）`);
    expect(chromeList(ctx, ops)[0]).toContain(`（${until} に止める）`);
    await chromeStart(ctx, [], { bin: '/x/chromium', minutes: 45 }, ops);
    expect(ops.timers[1]?.seconds).toBe(2700);
    await expect(chromeStart(ctx, [], { bin: '/x/chromium', minutes: 121 }, ops)).rejects.toThrow('--minutes は 1 から 120 の整数（分）');
    await expect(chromeStart(ctx, [], { bin: '/x/chromium', minutes: 0 }, ops)).rejects.toThrow('--minutes は 1 から 120 の整数（分）');
    expect(ops.timers).toHaveLength(2);
  });

  test('expire: pid と起こした時刻が合う動いている物だけを止める。止めた後・時刻の違う物は何もしない', async () => {
    const ctx = member();
    const ops = fakeOps();
    await chromeStart(ctx, [], { bin: '/x/chromium' }, ops);
    const [started] = recordsOf(ctx);
    if (started?.event !== 'start') throw new Error('start の行が無い');
    expect(await chromeExpire(ctx, 5001, '2000-01-01T00:00:00.000Z', ops)).toEqual([]);
    expect(ops.signals).toEqual([]);
    expect((await chromeExpire(ctx, 5001, started.at, ops))[0]).toContain('時限で止めた: pid 5001');
    expect(recordsOf(ctx).at(-1)).toMatchObject({ event: 'stop', pid: 5001 });
    // 時計が打った expire は、自分（時計）を止めない。
    expect(ops.timerStops).toEqual([]);
    expect(await chromeExpire(ctx, 5001, started.at, ops)).toEqual([]);
  });

  test('stop で止めた時は、時限の時計も（command line の印で照らして）止める', async () => {
    const ctx = member();
    const ops = fakeOps();
    await chromeStart(ctx, [], { bin: '/x/chromium' }, ops);
    const [started] = recordsOf(ctx);
    if (started?.event !== 'start') throw new Error('start の行が無い');
    await chromeStop(ctx, [5001], ops);
    expect(ops.timerStops).toEqual([`7001 chrome expire 5001 ${started.at}`]);
  });

  test('前のバージョンの start の行（until・timer が無い）も list に出し、「時限無し」と書く。stop も止める（review-3 の提案 5）', async () => {
    const ctx = member();
    const ops = fakeOps();
    const profile = temp('old');
    ops.procs.set(5201, `/x/chromium --user-data-dir=${profile}`);
    ctx.state.append(CHROME_RECORD, { event: 'start', at: ctx.now().toISOString(), pid: 5201, key: 't-x', exe: '/x/chromium', profile, ownProfile: false, log: `${profile}.log`, port: 9 } satisfies ChromeRecord);
    expect(chromeList(ctx, ops)[0]).toContain('（時限無し。前のバージョンで起こした物）');
    expect((await chromeStop(ctx, [5201], ops))[0]).toContain('止めた: pid 5201');
    expect(ops.timerStops).toEqual([]);
  });

  test('stop: SIGTERM で居なくならなければ SIGKILL。渡した profile は消さない', async () => {
    const ctx = member();
    const ops = fakeOps({ stubborn: true });
    const profile = temp('keep');
    await chromeStart(ctx, [], { bin: '/x/chromium', profile }, ops);
    await chromeStop(ctx, [5001], ops);
    expect(ops.signals.slice(0, 2)).toEqual(['SIGTERM 5001', 'SIGKILL 5001']);
    expect(existsSync(profile)).toBe(true);
  });

  test('stop: 記録に無い pid と、pid が使い回されて command line に profile が無い物は断る', async () => {
    const ctx = member();
    const ops = fakeOps();
    await chromeStart(ctx, [], { bin: '/x/chromium' }, ops);
    await expect(chromeStop(ctx, [4242], ops)).rejects.toThrow('pid 4242 は');
    ops.procs.set(5001, '/usr/bin/vim notes.txt');
    await expect(chromeStop(ctx, [5001], ops)).rejects.toThrow('pid 5001 は');
    expect(ops.signals).toEqual([]);
    expect(chromeList(ctx, ops)).toEqual(['動いている Chrome は無い']);
  });

  test('list: ほかの Key の物は出さない', async () => {
    const w = world();
    const ops = fakeOps();
    await chromeStart(w.role('t-y', 'file:y'), [], { bin: '/x/chromium' }, ops);
    expect(chromeList(w.role('t-x', 'file:x'), ops)).toEqual(['動いている Chrome は無い']);
    expect(chromeList(w.role('t-y', 'file:y'), ops)[0]).toContain('pid 5001');
  });
});

describe('口を決めて起こした時の口の読み（Chrome は DevToolsActivePort を書かない）', () => {
  test('log の、起こす前の大きさより後ろの「DevTools listening on」から読む', () => {
    const log = join(temp('log'), 'chrome.log');
    writeFileSync(log, 'DevTools listening on ws://127.0.0.1:1111/devtools/browser/old\n');
    const offset = Buffer.byteLength('DevTools listening on ws://127.0.0.1:1111/devtools/browser/old\n');
    expect(readListeningPort(log, offset)).toBeUndefined();
    appendFileSync(log, '[x] ERROR: something\nDevTools listening on ws://127.0.0.1:19555/devtools/browser/new\n');
    expect(readListeningPort(log, offset)).toBe(19555);
    expect(readListeningPort(join(temp('none'), 'x.log'), 0)).toBeUndefined();
  });

  test('start --port 19555: 前の回の log の行を読まず、新しい行の口を出す', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = fakeOps();
    const profile = join(temp('fixed'), 'p');
    mkdirSync(profile);
    writeFileSync(`${profile}.log`, 'DevTools listening on ws://127.0.0.1:1111/devtools/browser/old\n');
    const lines = await chromeStart(ctx, [], { bin: '/x/chromium', profile, port: 19555 }, ops);
    expect(lines).toContain('CDP: http://127.0.0.1:19555');
  });
});

describe('roster chrome の片付けの当て方と支度（review-3）', () => {
  const member = (key = 't-x'): Context => world().role(key, `file:${key}`);

  test('profile の path の後ろが /・空白・終わりの時だけ当てる', () => {
    expect(usesProfile('chrome --user-data-dir=/tmp/p --headless', '/tmp/p')).toBe(true);
    expect(usesProfile('chrome_crashpad_handler --database=/tmp/p/Crashpad', '/tmp/p')).toBe(true);
    expect(usesProfile('chrome --user-data-dir=/tmp/p', '/tmp/p')).toBe(true);
    expect(usesProfile('chrome --user-data-dir=/tmp/p2 --headless', '/tmp/p')).toBe(false);
    expect(usesProfile('chrome --user-data-dir=/Users/me/tmp/p --headless', '/tmp/p')).toBe(false);
  });

  test('stop は、名の似たほかの profile の Chrome に合図を送らない', async () => {
    const ctx = member();
    const ops = fakeOps();
    const base = temp('near');
    const profile = join(base, 'p');
    mkdirSync(profile);
    ops.procs.set(4000, `/x/chromium --user-data-dir=${join(base, 'p2')}`);
    await chromeStart(ctx, [], { bin: '/x/chromium', profile }, ops);
    await chromeStop(ctx, [5001], ops);
    expect(ops.signals.some(s => s.endsWith(' 4000'))).toBe(false);
    expect(ops.procs.has(4000)).toBe(true);
  });

  test('動いている process が使っている profile では起こさない（前の Chrome を片付けで止めないため）', async () => {
    const ctx = member();
    const ops = fakeOps();
    const profile = temp('busy');
    ops.procs.set(4000, `/x/chromium --user-data-dir=${profile}`);
    await expect(chromeStart(ctx, [], { bin: '/x/chromium', profile }, ops)).rejects.toThrow('動いている process が使っています');
    await expect(chromeRun(ctx, [], { bin: '/x/chromium', profile }, ops)).rejects.toThrow('動いている process が使っています');
    expect(ops.signals).toEqual([]);
  });

  test('start: --port が無く、Chrome の引数に口があれば、その口を使う（--port 0 で断らない）', async () => {
    const ctx = member();
    const ops = fakeOps({ port: 19555 });
    const lines = await chromeStart(ctx, ['--remote-debugging-port=19555'], { bin: '/x/chromium' }, ops);
    expect(lines).toContain('CDP: http://127.0.0.1:19555');
    const ports = (ops.procs.get(5001) ?? '').split(' ').filter(a => a.startsWith('--remote-debugging-port'));
    expect(ports).toEqual(['--remote-debugging-port=19555']);
  });

  test('使わせない旗で断った時と、Chrome が無い時は、一時の profile を残さない', async () => {
    // 一時の profile を作る先（tmpdir()）を、この試験だけの空の folder にして、そこに何も残らないことを見る。
    // 共有の $TMPDIR を読むと、中の数（2026-12-04 に 88 万）に比べて遅くなり、負荷の高い時に 5 秒を過ぎた（AI-68）。
    const ctx = member('t-left');
    vi.stubEnv('TMPDIR', temp('left'));
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    const left = (): string[] => readdirSync(tmpdir());
    await expect(chromeStart(ctx, ['--password-store=keychain'], { bin: '/x/chromium' }, fakeOps())).rejects.toThrow('使えません');
    await expect(chromeRun(ctx, ['-password-store=keychain'], { bin: '/x/chromium' }, fakeOps())).rejects.toThrow('使えません');
    await expect(chromeStart(ctx, [], { bin: '/missing/chromium' }, fakeOps())).rejects.toThrow('Chrome がありません: /missing/chromium');
    const throwing = {
      ...fakeOps(),
      spawnDetached: (): number => {
        throw new Error('spawn に落ちた');
      },
    };
    await expect(chromeStart(ctx, [], { bin: '/x/chromium' }, throwing)).rejects.toThrow('spawn に落ちた');
    expect(left()).toEqual([]);
  });
});

describe('roster chrome run', () => {
  test('旗を付けて前で動かし、出力を返す。終わったら残りの子を止め、作った profile を消す', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = fakeOps();
    const r = await chromeRun(ctx, ['--screenshot=/tmp/a.png', 'file:///a.html'], { bin: '/x/chromium' }, ops);
    expect(r).toEqual({ status: 0, stdout: 'out', stderr: '' });
    const args = ops.runs[0] ?? [];
    expect(args.slice(1, 5)).toEqual(['--use-mock-keychain', '--password-store=basic', '--no-first-run', '--no-default-browser-check']);
    const profile = args.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length) ?? '';
    expect(profile).toContain('roster-chrome-t-x-');
    expect(existsSync(profile)).toBe(false);
    expect(ops.procs.size).toBe(0);
  });

  test('長さを過ぎたら 1 で終わり、訳を足す。使わせない旗は起こさずに断る', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), run: () => ({ status: 143, stdout: '', stderr: '', timedOut: true }) };
    const r = await chromeRun(ctx, [], { bin: '/x/chromium', timeout: 3 }, ops);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('3 秒を過ぎたので止めました');
    await expect(chromeRun(ctx, ['--password-store=keychain'], { bin: '/x/chromium' }, fakeOps())).rejects.toThrow('--password-store=keychain は使えません');
  });
});

describe('撮りの数え（共有の口を開く run・start。t-mjns の段 1 の PR 2）', () => {
  const shot = (load = 3) => ({ load: () => load, procs: { self: 4242, startedAt: () => 'T' }, ports: () => [8801, 7080] });
  const runsOf = (ctx: Context): string[] => {
    const file = join(dirname(ctx.state.dir), 'heavy-runs.jsonl');
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];
  };

  const URL_8801 = 'http://127.0.0.1:8801/x.html';

  test('共有の口の撮りは、始めと終わりの行を書き、3 回まで通して 4 回目を断る（Chrome を起こさない）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: shot() };
    for (let i = 0; i < 3; i += 1) expect((await chromeRun(ctx, ['--screenshot=/tmp/a.png', 'http://127.0.0.1:8801/x.html'], { bin: '/x/chromium' }, ops)).status).toBe(0);
    // 記録は書き足す時に始めの行・終わりの行の順へ並べ直す（heavy-runs.ts の withRuns）ので、数で見る
    expect(runsOf(ctx).map(l => (JSON.parse(l) as { type: string }).type).sort()).toEqual(['end', 'end', 'end', 'start', 'start', 'start']);
    expect(JSON.parse(runsOf(ctx)[0] ?? '{}')).toMatchObject({ kind: 'shot', key: 't-x', mode: 'short', shape: 'chrome 8801' });
    await expect(chromeRun(ctx, ['http://localhost:7080/'], { bin: '/x/chromium' }, ops)).rejects.toThrow('30 分の内に、割り当ての外で 3 回');
    expect(ops.runs).toHaveLength(3);
  });

  test('撮りの始まりと終わりの行に GPU の使用率を残す。読めなければ書かない（local-91 の B-2）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const seen = [41, 57];
    const ops = { ...fakeOps(), shot: { ...shot(), gpu: () => seen.shift() } };
    expect((await chromeRun(ctx, ['--screenshot=/tmp/a.png', URL_8801], { bin: '/x/chromium' }, ops)).status).toBe(0);
    const rows = runsOf(ctx).map(l => JSON.parse(l) as { type: string, gpu?: number });
    expect(rows.find(r => r.type === 'start')?.gpu).toBe(41);
    expect(rows.find(r => r.type === 'end')?.gpu).toBe(57);
    const none = world().role('t-x', 'file:x');
    expect((await chromeRun(none, ['--screenshot=/tmp/a.png', URL_8801], { bin: '/x/chromium' }, { ...fakeOps(), shot: { ...shot(), gpu: () => undefined } })).status).toBe(0);
    expect(runsOf(none).every(l => !('gpu' in (JSON.parse(l) as object)))).toBe(true);
  });

  test('load が 20 以上なら断り、--load の待ち方を出す（start も）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: shot(20) };
    await expect(chromeStart(ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow('--load --until');
    expect(ops.procs.size).toBe(0);
  });

  test('file://・一覧に無い口の撮りは数えない（load を見ない）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: shot(99) };
    expect((await chromeRun(ctx, ['file:///a.html'], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect((await chromeRun(ctx, ['http://127.0.0.1:18810/'], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect(runsOf(ctx)).toEqual([]);
  });

  test('Chrome が無い・使わせない旗の打ち違えは、数える前に断る（30 分の数を使わない。review-7 の指摘 3）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: shot() };
    await expect(chromeRun(ctx, ['http://127.0.0.1:8801/'], { bin: '/x/missing/chromium' }, ops)).rejects.toThrow('Chrome がありません');
    await expect(chromeRun(ctx, ['-password-store=keychain', 'http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow('使えません');
    await expect(chromeStart(ctx, ['-password-store=keychain', 'http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow('使えません');
    expect(runsOf(ctx)).toEqual([]);
  });

  test('起こせた start は、すぐ終わりの行（0）を書く（裏の Chrome を、流れている回に残さない）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: shot() };
    await chromeStart(ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops);
    expect(runsOf(ctx).map(l => JSON.parse(l) as { type: string, status?: number }).map(r => [r.type, r.status])).toEqual([['start', undefined], ['end', 0]]);
  });

  test('起こせなかった start は終わりの行（1）を書く', async () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = { ...fakeOps({ writesPort: false }), shot: shot() };
    await expect(chromeStart(ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow('CDP の口を開きませんでした');
    expect(runsOf(ctx).map(l => JSON.parse(l) as { type: string, status?: number }).map(r => [r.type, r.status])).toEqual([['start', undefined], ['end', 1]]);
  });
});

describe('軽い割り当ての内の撮り（local-5）', () => {
  const shot = (load = 3) => ({ load: () => load, procs: { self: 4242, startedAt: () => 'T', list: () => [] }, ports: () => [8801], sleep: () => undefined });
  const URL = 'http://127.0.0.1:8801/x.html';
  /** 相手（t-y）の軽い割り当てを今から、t-x の軽い割り当てを 1 秒後から置き、時計を 2 秒進める。 */
  async function pair() {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    const devops = { ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } } as unknown as Context;
    const now = ctx.now().getTime();
    expect((await heavyPermit(devops, 't-y', { what: 'y', minutes: 30, kind: ['playwright'], light: true }, () => 3)).code).toBe(0);
    expect((await heavyPermit(devops, 't-x', { what: 'x', minutes: 30, kind: ['playwright'], light: true, start: new Date(now + 1000).toISOString().slice(0, 19) + 'Z' }, () => 3)).code).toBe(0);
    w.pass(2000);
    return { w, ctx, now };
  }
  const seedShot = (ctx: Context, row: Record<string, unknown>) => appendFileSync(join(dirname(ctx.state.dir), 'heavy-runs.jsonl'), `${JSON.stringify({ type: 'start', id: 'o1', at: ctx.now().toISOString(), project: 'x', key: 't-y', kind: 'shot', command: 'roster chrome run', worktree: '/w', dir: '.', shape: 'chrome 8801', print: '', load: 2, mode: 'permit', light: true, pid: 999, started: 'T', ...row })}\n`);

  test('別の Key の前の割り当てが、いつまでを過ぎても空いていない間（内の回が流れている）は、自分の割り当ての内の撮りを起こさずに待ち、空けば撮る（AI-130 の段 7）', async () => {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    const devops = { ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } } as unknown as Context;
    const from = Math.floor(ctx.now().getTime() / 1000) * 1000;
    const utc = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
    expect((await heavyPermit(devops, 't-y', { what: 'y', minutes: 10 }, () => 3)).code).toBe(0);
    expect((await heavyPermit(devops, 't-x', { what: 'x', minutes: 30, start: utc(from + 600_000) }, () => 3)).code).toBe(0);
    appendFileSync(join(dirname(ctx.state.dir), 'heavy-runs.jsonl'), `${JSON.stringify({ type: 'start', id: 'y1', at: new Date(from + 60_000).toISOString(), pid: 900, started: 'S', project: 'x', key: 't-y', kind: 'cargo', command: 'cargo test', worktree: '/w', dir: '.', shape: 'cargo test', print: '', load: 2, mode: 'permit', slot: utc(from) })}\n`);
    w.pass(601_000);
    let alive = true;
    const procs = { self: 4242, startedAt: (pid: number) => pid === 900 && alive ? 'S' : 'T', list: () => [] };
    const ops = { ...fakeOps(), shot: { ...shot(), procs, sleep: (ms: number) => {
      w.pass(ms);
      alive = false;
    } } };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect((await chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect(stderr.mock.calls.map(c => String(c[0])).join('')).toContain('前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）: t-y の「y」');
    stderr.mockRestore();
    expect(ops.runs).toHaveLength(1);
  });

  test('start は断り、Chrome を起こさない', async () => {
    const { ctx } = await pair();
    const ops = { ...fakeOps(), shot: shot() };
    await expect(chromeStart(ctx, [URL], { bin: '/x/chromium' }, ops)).rejects.toThrow('roster chrome start を起こしません');
    expect(ops.procs.size).toBe(0);
  });

  test('run は見張って流し、長さは 5 分までに縮め、後の枠で load が 40 を越えたら止めて知らせ方を出す', async () => {
    const { ctx } = await pair();
    const asked: number[] = [];
    let load = 3;
    const ops = { ...fakeOps(), shot: { ...shot(), load: () => load }, runWatched: (_exe: string, _args: string[], timeoutMs: number, control: { check: () => string | undefined }) => {
      asked.push(timeoutMs);
      load = 45;
      const stopped = control.check();
      return Promise.resolve({ status: 1, stdout: '', stderr: '', ...(stopped === undefined ? {} : { stopped }), stuck: [] });
    } };
    const r = await chromeRun(ctx, [URL], { bin: '/x/chromium', timeout: 900 }, ops);
    expect(asked).toEqual([300_000]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('roster ask devops --what');
    expect(r.stderr).toContain('受けた割り当ての始まり');
  });

  test('2 つの割り当てを通じて Chrome は 1 つ: ほかの軽い割り当ての撮りが流れていれば待ち、10 分で断る', async () => {
    const { w, ctx } = await pair();
    seedShot(ctx, {});
    let slept = 0;
    const ops = { ...fakeOps(), shot: { ...shot(), sleep: (ms: number) => {
      slept += 1;
      w.pass(ms);
    } } };
    await expect(chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).rejects.toThrow('10 分待っても空きませんでした');
    expect(slept).toBe(20);
    expect(ops.runs).toHaveLength(0);
  });

  test('重なる間は load 20 以上なら待ち、下がれば撮る', async () => {
    const { w, ctx } = await pair();
    let calls = 0;
    const ops = { ...fakeOps(), shot: { ...shot(), load: () => (calls += 1) <= 2 ? 25 : 5, sleep: (ms: number) => w.pass(ms) } };
    expect((await chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect(ops.runs).toHaveLength(1);
  });

  test('止めきれなかった撮りは終わりの行に残りを書き、残りが居る間は次の軽い割り当ての撮りを待たせる。消えれば撮る', async () => {
    const { w, ctx } = await pair();
    let alive = true;
    const procs = { self: 4242, startedAt: (pid: number) => pid === 777 && alive ? 'S' : 'T', list: () => alive ? [{ pid: 777, ppid: 1, args: 'chrome_crashpad_handler' }] : [] };
    const ops = { ...fakeOps(), shot: { ...shot(), procs, sleep: (ms: number) => {
      w.pass(ms);
      alive = false;
    } }, runWatched: () => Promise.resolve({ status: 1, stdout: '', stderr: '', stopped: '300 秒を越えた', stuck: [{ pid: 777, started: 'S' }] }) };
    const r = await chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('止めきれない process が残っています（pid 777）');
    const ends = readFileSync(join(dirname(ctx.state.dir), 'heavy-runs.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { type: string, stuck?: unknown, stopped?: string }).filter(e => e.type === 'end');
    expect(ends[0]).toMatchObject({ stopped: '300 秒を越えた', stuck: [{ pid: 777, started: 'S' }] });
    // 次の撮りは、残りが居る間は待ち（sleep の後に消える）、消えたら撮る。
    const next = { ...ops, runWatched: () => Promise.resolve({ status: 0, stdout: '', stderr: '', stuck: [] }) };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect((await chromeRun(ctx, [URL], { bin: '/x/chromium' }, next)).status).toBe(0);
    expect(stderr.mock.calls.map(c => String(c[0])).join('')).toContain('Chrome を起こす回が流れている（t-x の撮り');
    stderr.mockRestore();
  });

  test('Chrome は撮りと playwright を通じて 1 つ: 割り当ての外の撮りも、流れている playwright の回で待ち、終われば撮る（local-102）', async () => {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    mkdirSync(dirname(ctx.state.dir), { recursive: true });
    appendFileSync(join(dirname(ctx.state.dir), 'heavy-runs.jsonl'), `${JSON.stringify({ type: 'start', id: 'p1', at: ctx.now().toISOString(), project: 'x', key: 't-y', kind: 'playwright', command: 'npx playwright test --workers=1', worktree: '/w', dir: '.', shape: 'playwright test', print: '', load: 2, mode: 'short', pid: 999, started: 'S' })}\n`);
    let alive = true;
    const procs = { self: 4242, startedAt: (pid: number) => pid === 999 && alive ? 'S' : 'T', list: () => [] };
    const ops = { ...fakeOps(), shot: { ...shot(), procs, sleep: (ms: number) => {
      w.pass(ms);
      alive = false;
    } } };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect((await chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect(stderr.mock.calls.map(c => String(c[0])).join('')).toContain('Chrome を起こす回が流れている（t-y の playwright npx playwright test --workers=1');
    stderr.mockRestore();
    expect(ops.runs).toHaveLength(1);
  });

  test('割り当ての外の撮りは、流れている軽くない撮りでも待つ（Chrome は軽い割り当ての内かに依らず 1 つ。local-102）', async () => {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    mkdirSync(dirname(ctx.state.dir), { recursive: true });
    seedShot(ctx, { mode: 'short', light: undefined });
    const ops = { ...fakeOps(), shot: { ...shot(), sleep: (ms: number) => w.pass(ms) } };
    await expect(chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).rejects.toThrow('10 分待っても空きませんでした');
    expect(ops.runs).toHaveLength(0);
  });

  test('roster chrome start の Chrome が動いている間は、撮りを待ち、止め忘れの止め方を出す。start 自身は数えない（local-102）', async () => {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    const live = [['pid 5（t-z・2026-12-23T14:00:00Z に起こした）']];
    const ops = { ...fakeOps(), shot: { ...shot(), chromes: () => live.shift() ?? [], sleep: (ms: number) => w.pass(ms) } };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    expect((await chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).status).toBe(0);
    const said = stderr.mock.calls.map(c => String(c[0])).join('');
    stderr.mockRestore();
    expect(said).toContain('roster chrome start の Chrome が動いている');
    expect(said).toContain('pid 5（t-z');
    expect(said).toContain('roster chrome list で見て roster chrome stop <pid> で止める');
    // start は、自分の Key の start の Chrome を数えない（別の Key の物は数えて待つ）。
    const one = (_c: unknown, except?: string) => (except === 't-z' ? [] : ['pid 5（t-z）']);
    const own = w.role('t-z', 'file:z');
    await expect(chromeStart(own, [URL], { bin: '/x/chromium' }, { ...fakeOps(), shot: { ...shot(), chromes: one } })).resolves.toBeDefined();
    const waits = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await expect(chromeStart(ctx, [URL], { bin: '/x/chromium' }, { ...fakeOps(), shot: { ...shot(), chromes: one, sleep: (ms: number) => w.pass(ms) } })).rejects.toThrow(/roster chrome start の Chrome が動いている/);
    waits.mockRestore();
  });

  test('割り当ての外の撮りは、短い物の断り（30 分の数）を Chrome の待ちより先に返す（resource-scheduler の decide_shot と同じ順。local-102）', async () => {
    const w = world();
    const ctx = w.role('t-x', 'file:x');
    const ops = { ...fakeOps(), shot: { ...shot(), chromes: () => ['pid 5（t-z）'], sleep: () => {
      throw new Error('待たない');
    } } };
    mkdirSync(dirname(ctx.state.dir), { recursive: true });
    for (let i = 0; i < SHORT_COUNT; i += 1) seedShot(ctx, { id: `s${String(i)}`, mode: 'short', light: undefined, key: 't-x' });
    await expect(chromeRun(ctx, [URL], { bin: '/x/chromium' }, ops)).rejects.toThrow(/短い物に数えます/);
  });

  test('roster chrome start の Chrome は host の全ての組織の記録から数え、except の Key の物を除く（local-102）', () => {
    const ctx = world().role('t-x', 'file:x');
    const ops = fakeOps();
    const profile = temp('other-org');
    ops.procs.set(5301, `/x/chromium --user-data-dir=${profile}`);
    const other = join(dirname(ctx.state.dir), 'org--other');
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, CHROME_RECORD), `${JSON.stringify({ event: 'start', at: ctx.now().toISOString(), pid: 5301, key: 't-q', exe: '/x/chromium', profile, ownProfile: false, log: `${profile}.log`, port: 9 } satisfies ChromeRecord)}\nnot json\n`);
    expect(startedChromeLines(ctx, ops)).toEqual([expect.stringContaining('pid 5301（t-q・')]);
    expect(startedChromeLines(ctx, ops, 't-q')).toEqual([]);
  });

  test('2 つの軽い割り当てが重なる間は、割り当ての外の撮りを断る', async () => {
    const { w } = await pair();
    const other = w.role('t-z', 'file:z');
    const ops = { ...fakeOps(), shot: shot() };
    await expect(chromeRun(other, [URL], { bin: '/x/chromium' }, ops)).rejects.toThrow('軽い割り当てが 2 つ重なっている間');
  });
});

describe('サービスの道の撮り（BeginShot。AI-130 の段 9b）', () => {
  const STAMP = '2026-12-27T12:00:00Z';
  const shot = (load = 3) => ({ load: () => load, procs: { self: 4242, startedAt: () => 'T', list: () => [] }, ports: () => [8801], sleep: () => undefined });
  /** 道の印を置き、偽のサービスを差した ctx を作る。begin が、BeginShot の答えを決める。 */
  const service = (begin: (seen: NextSeen, count: number) => NextAnswer) => {
    const base = world().role('t-x', 'file:x');
    const dir = dirname(base.state.dir);
    writePath(dir, { url: 'http://127.0.0.1:8812', since: STAMP, by: 'devops' });
    let count = 0;
    const { handler, seen } = nextHandler((s) => {
      if (s.method === 'POST' && s.path === '/shots') {
        count += 1;
        return begin(s, count);
      }
      if (s.method === 'POST' && /^\/runs\/[^/]+\/(end|beat)$/.test(s.path)) return { status: 200, body: { ended: true, known: true, now: STAMP } };
      return undefined;
    });
    const ctx = { ...base, clients: { ...base.clients, resourceScheduler: (url: string) => resourceSchedulerClient(url, handler) } };
    const rows = (): { type: string, id: string, status?: number, mode?: string, kind?: string, slot?: string }[] => {
      const file = join(dir, 'heavy-runs.jsonl');
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l) as { type: string, id: string }) : [];
    };
    const outbox = (): MirrorEntry[] => existsSync(join(dir, MIRROR_OUTBOX)) ? readdirSync(join(dir, MIRROR_OUTBOX)).filter(n => n.endsWith('.json')).sort().map(n => JSON.parse(readFileSync(join(dir, MIRROR_OUTBOX, n), 'utf8')) as MirrorEntry) : [];
    return { ctx, seen, rows, outbox, shots: () => seen.filter(s => s.path === '/shots') };
  };
  const go = (s: NextSeen, over: Record<string, unknown> = {}, slot?: Record<string, unknown>): NextAnswer => ({ status: 200, body: { outcome: 'go', replayed: false, now: STAMP, ...(slot === undefined ? {} : { permit: slot }), run: { id: s.body?.id, key: 't-x', project: 'x', kind: 'shot', mode: 'short', at: STAMP, light: false, worktree: '/x', dir: '.', shape: s.body?.shape, print: '', command: s.body?.command, load1: 3, idle: false, stuck: false, ...over } } });
  const no = (refusal: Record<string, unknown>, permit?: Record<string, unknown>): NextAnswer => ({ status: 200, body: { outcome: 'no', replayed: false, now: STAMP, refusal: { wait: false, ...refusal }, ...(permit === undefined ? {} : { permit }) } });
  const permit = { id: 3, key: 't-x', project: 'x', what: '撮り', from: '2026-12-27T11:50:00Z', until: '2026-12-27T12:20:00Z', light: true, raw: false, holdsPushes: false, kinds: ['vitest'] };

  test('host で読んだ事を BeginShot に渡し、始めてよい答えなら撮って、始めと終わりを host の控えに書き、終わりを控える', async () => {
    const w = service(s => go(s));
    const ops = { ...fakeOps(), shot: shot() };
    expect((await chromeRun(w.ctx, ['--screenshot=/tmp/a.png', 'http://127.0.0.1:8801/x.html'], { bin: '/x/chromium' }, ops)).status).toBe(0);
    const asked = w.shots()[0]?.body ?? {};
    expect(asked).toMatchObject({ key: 't-x', shape: 'chrome 8801', load1: 3, gone: [], pid: 4242, pidStarted: 'T', by: 'roster' });
    expect(asked.command).toContain('roster chrome run');
    expect(asked.lightProblem).toBeUndefined();
    expect(w.rows().map(r => [r.type, r.id, r.kind ?? r.status])).toEqual([['start', asked.id, 'shot'], ['end', asked.id, 0]]);
    expect(w.outbox()).toMatchObject([{ end: { id: asked.id, status: 0 } }]);
    expect(ops.runs).toHaveLength(1);
  });

  test('断りの答えは、手の道と同じ字で断る（Chrome を起こさない）', async () => {
    const cases: [Record<string, unknown>, Record<string, unknown> | undefined, RegExp][] = [
      [{ code: 'noPermit', reason: 'notShort', short: ['count'], shortCount: 3 }, undefined, /30 分の内に、割り当ての外で 3 回流しています（種を合わせて 3 回まで）\n.*roster ask devops --heavy/],
      [{ code: 'busy', reason: 'notShort', short: ['load'] }, undefined, /load（1 分）が 3\.00 で、短い物の線（20）以上です\n.*--load --until/],
      [{ code: 'busy', reason: 'loadLimit' }, permit, /線（50）以上です。CPU の割り当て（2026-12-27T11:50:00Z から）の内でも始めません/],
      [{ code: 'busy', reason: 'lightPair', until: '2026-12-27T12:15:00Z' }, undefined, /軽い割り当てが 2 つ重なっている間（2026-12-27T12:15:00Z まで）は、割り当ての外の撮り（共有の口 8801）を起こしません/],
    ];
    for (const [refusal, slot, text] of cases) {
      const w = service(() => no(refusal, slot));
      const ops = { ...fakeOps(), shot: shot() };
      await expect(chromeRun(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops), JSON.stringify(refusal)).rejects.toThrow(text);
      expect(ops.runs).toEqual([]);
      expect(w.rows()).toEqual([]);
      expect(w.outbox()).toEqual([]);
    }
  });

  test('待てる断り（軽い割り当ての撮りが流れている）は、同じ id で見直して待ち、空けば撮る。軽い割り当ての内の撮りとして控える', async () => {
    const busy = { code: 'busy', reason: 'busyKind', wait: true, busyRuns: [{ id: 'o1', key: 't-y', command: 'roster chrome run http://127.0.0.1:8801/', at: '2026-12-27T11:59:00Z' }] };
    const w = service((s, count) => (count < 3 ? no(busy, permit) : go(s, { mode: 'permit', light: true, permit: 3, permitFrom: '2026-12-27T11:50:00Z' }, permit)));
    const ops = { ...fakeOps(), shot: shot() };
    expect((await chromeRun(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).status).toBe(0);
    expect(w.shots()).toHaveLength(3);
    expect(new Set(w.shots().map(s => s.body?.id)).size).toBe(1);
    expect(w.rows()[0]).toMatchObject({ type: 'start', mode: 'permit', slot: '2026-12-27T11:50:00Z', light: true });
  });

  test('名指しの割り当ての内の撮りも、軽い撮りの止め（1 回 5 分・load の見張り）をかけて流す（local-91 の C の review-13 の 1）', async () => {
    const pair = { ...permit, light: false, pair: true };
    const w = service(s => go(s, { mode: 'permit', light: true, permit: 3, permitFrom: '2026-12-27T11:50:00Z' }, pair));
    const limits: number[] = [];
    const ops = { ...fakeOps(), shot: shot(), runWatched: (_exe: string, _args: string[], timeoutMs: number) => {
      limits.push(timeoutMs);
      return Promise.resolve({ status: 0, stdout: '', stderr: '', stuck: [] });
    } };
    expect((await chromeRun(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium', timeout: 900 }, ops)).status).toBe(0);
    expect(limits).toEqual([LIGHT_RUN_SECONDS * 1000]);
  });

  test('start は、軽い割り当てで流せない訳を添えて頼み、起こせたらすぐ終わりを控える。軽い割り当ての内なら断る', async () => {
    const w = service(s => go(s));
    await chromeStart(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, { ...fakeOps(), shot: shot() });
    expect(w.shots()[0]?.body?.lightProblem).toContain('裏の Chrome は roster が戻った後も動き続け');
    expect(w.rows().map(r => [r.type, r.status])).toEqual([['start', undefined], ['end', 0]]);
    expect(w.outbox()).toMatchObject([{ end: { status: 0 } }]);

    const v = service(s => no({ code: 'spent', reason: 'lightShape', problem: s.body?.lightProblem }, permit));
    const ops = { ...fakeOps(), shot: shot() };
    await expect(chromeStart(v.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow(/軽い割り当て（2026-12-27T11:50:00Z から）の内では roster chrome start を起こしません（裏の Chrome は/);
    expect(ops.procs.size).toBe(0);
  });

  test('サービスが応えなければ、起こさずに断り、その id の「始めなかった」を控える', async () => {
    const w = service(() => ({ throws: new Error('timeout') }));
    // サービスの裏の聞き直しの待ちを、試験の時計にする（本物の 30 秒を待たない）。
    let waited = 0;
    const ops = { ...fakeOps(), shot: { ...shot(), service: { sleep: (ms: number) => {
      waited += ms;
      return Promise.resolve();
    }, clock: () => Date.parse(STAMP) + waited } } };
    await expect(chromeRun(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow(/が 30 秒応えないので、撮りを始めていません/);
    expect(ops.runs).toEqual([]);
    expect(w.outbox()).toMatchObject([{ end: { id: w.shots()[0]?.body?.id, seconds: 0 } }]);
  });

  test('始めてよい答えが読めない形なら、起こさずに断り、「始めなかった」を控える。読めない断りは控えない', async () => {
    const w = service(() => ({ status: 200, body: { outcome: 'go', replayed: false, now: STAMP } }));
    const ops = { ...fakeOps(), shot: shot() };
    await expect(chromeRun(w.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, ops)).rejects.toThrow(/答え（outcome go・reason undefined）を読めません。撮りを始めていません/);
    expect(ops.runs).toEqual([]);
    expect(w.outbox()).toMatchObject([{ end: { id: w.shots()[0]?.body?.id, seconds: 0 } }]);
    const v = service(() => no({ code: 'busy', reason: 'runsSpent' }));
    await expect(chromeRun(v.ctx, ['http://127.0.0.1:8801/'], { bin: '/x/chromium' }, { ...fakeOps(), shot: shot() })).rejects.toThrow(/読めません/);
    expect(v.outbox()).toEqual([]);
  });
});
