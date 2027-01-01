import { existsSync, mkdirSync, readFileSync, realpathSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import type { Cdp } from '../src/cdp.ts';
import { chromeShot, pageKind, RESIZE_WAIT_SECONDS, SHOT_PROFILE } from '../src/commands/chrome-shot.ts';
import { shotProfileIn } from '../src/commands/chrome-patrol.ts';
import { usesProfile, type ChromeOps } from '../src/commands/chrome.ts';
import type { Context } from '../src/context.ts';
import { heavyPermit } from '../src/commands/heavy.ts';
import { LIGHT_RUN_SECONDS } from '../src/heavy.ts';
import { world } from './helpers.ts';

const URL = 'http://127.0.0.1:8803/board';
const temp = (name: string): string => realpathSync(mkdtempSync(join(tmpdir(), `roster-shot-test-${name}-`)));

/** 偽の CDP（送った要求を残す）。 */
function fakeCdp(options: { noPage?: boolean, failOn?: string, navError?: string } = {}) {
  const sent: { method: string, params: Record<string, unknown>, session?: string }[] = [];
  let closed = false;
  const cdp: Cdp = {
    send(method, params = {}, session) {
      sent.push({ method, params, ...(session === undefined ? {} : { session }) });
      if (method === options.failOn) return Promise.reject(new Error(`${method} が落ちた`));
      if (method === 'Target.getTargets') return Promise.resolve({ targetInfos: options.noPage === true ? [{ targetId: 'b', type: 'browser' }] : [{ targetId: 't1', type: 'page' }] });
      if (method === 'Target.createTarget') return Promise.resolve({ targetId: 't2' });
      if (method === 'Target.attachToTarget') return Promise.resolve({ sessionId: 's1' });
      if (method === 'Page.navigate' && options.navError !== undefined) return Promise.resolve({ frameId: 'f', errorText: options.navError });
      if (method === 'Page.captureScreenshot') return Promise.resolve({ data: Buffer.from('png!').toString('base64') });
      return Promise.resolve({});
    },
    close: () => {
      closed = true;
    },
  };
  return { cdp, sent, closed: () => closed };
}

/**
 * 偽の Chrome（group で起こす口だけ）。起こすと DevToolsActivePort を書き、done の合図で 0 で終わる。
 * stop を渡すと、その訳で止めた回として終わる（上限・load の止め）。check は起こした時に 1 度呼ぶ。
 */
function shotOps(options: { stop?: string, writesPort?: boolean, cdp?: ReturnType<typeof fakeCdp>, load?: () => number, gpu?: () => number | undefined } = {}) {
  const launched: { exe: string, args: string[], limitMs: number }[] = [];
  const procs = new Map<number, string>();
  const cdp = options.cdp ?? fakeCdp();
  const urls: string[] = [];
  const ops: ChromeOps = {
    spawnDetached: () => 0,
    run: () => ({ status: 0, stdout: '', stderr: '', timedOut: false }),
    runWatched(exe, args, limitMs, control) {
      launched.push({ exe, args, limitMs });
      const profile = args.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length) ?? '';
      procs.set(6001, `${exe} --user-data-dir=${profile}`);
      if (options.writesPort !== false) writeFileSync(join(profile, 'DevToolsActivePort'), '9444\n/devtools/browser/abc-1\n');
      control.check();
      return new Promise((resolve) => {
        const end = (): void => {
          procs.delete(6001);
          resolve({ status: 0, stdout: '', stderr: '', stuck: [] });
        };
        if (options.stop !== undefined) {
          procs.delete(6001);
          resolve({ status: 1, stdout: '', stderr: '', stopped: options.stop, stuck: [] });
          return;
        }
        if (control.done?.aborted === true) end();
        else control.done?.addEventListener('abort', end, { once: true });
      });
    },
    cdp: (url) => {
      urls.push(url);
      return Promise.resolve(cdp.cdp);
    },
    commandLine: pid => procs.get(pid),
    pidsUsing: profile => [...procs].filter(([, line]) => usesProfile(line, profile)).map(([pid]) => pid),
    exists: path => !path.includes('missing'),
    signal: (pid) => {
      procs.delete(pid);
    },
    timer: () => undefined,
    stopTimer: () => undefined,
    shot: { load: options.load ?? (() => 3), procs: { self: 4242, startedAt: () => 'T', list: () => [] }, ports: () => [8801], sleep: () => undefined, ...(options.gpu === undefined ? {} : { gpu: options.gpu }) },
  };
  return { ops, launched, cdp, urls };
}

const runsOf = (ctx: Context): Record<string, unknown>[] => {
  const file = join(dirname(ctx.state.dir), 'heavy-runs.jsonl');
  return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>) : [];
};

/** stderr を黙らせて集める。 */
function quiet(): { said: () => string, done: () => void } {
  const spy = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  return { said: () => spy.mock.calls.map(c => String(c[0])).join(''), done: () => spy.mockRestore() };
}

describe('roster chrome shot（local-102）', () => {
  test('URL×大きさの全ての組を撮り、1 枚 1 行で写しの path を出し、終わりに Read の決まりを出す。普通の終わりは止めた回にならない', async () => {
    const ctx = world().role('t-x', 'file:x');
    const out = temp('out');
    const f = shotOps();
    const q = quiet();
    const r = await chromeShot(ctx, ['--use-angle=metal', URL, 'file:///tmp/a.html'], { bin: '/x/chromium', sizes: ['1600x1000', '900x1400'], wait: 20, out }, f.ops);
    const said = q.said();
    q.done();
    expect(r.status).toBe(0);
    const lines = r.stdout.trim().split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe(`写し: ${join(out, 'shot-1-1600x1000.png')}（1600x1000・${URL}・待ち 20 秒）`);
    expect(lines[1]).toBe(`写し: ${join(out, 'shot-1-900x1400.png')}（900x1400・${URL}・待ち ${RESIZE_WAIT_SECONDS} 秒）`);
    expect(lines[4]).toContain('Read で見て');
    expect(readFileSync(join(out, 'shot-2-900x1400.png'), 'utf8')).toBe('png!');
    expect(said).toContain('run_in_background');
    // 口 0・headless・旗は Chrome に渡り、初めは about:blank で起こす。上限は 5 分。
    expect(f.launched[0]?.args).toEqual(expect.arrayContaining(['--remote-debugging-port=0', '--use-angle=metal', 'about:blank']));
    expect(f.launched[0]?.args.some(a => a.startsWith('--headless'))).toBe(true);
    expect(f.launched[0]?.limitMs).toBe(LIGHT_RUN_SECONDS * 1000);
    expect(f.urls).toEqual(['ws://127.0.0.1:9444/devtools/browser/abc-1']);
    expect(f.cdp.sent.filter(s => s.method === 'Page.navigate').map(s => s.params.url)).toEqual([URL, 'file:///tmp/a.html']);
    expect(f.cdp.sent.filter(s => s.method === 'Page.captureScreenshot')).toHaveLength(4);
    expect(f.cdp.closed()).toBe(true);
    // 記録: 始まりに pages、終わりに 0 と loadMax（止めた訳は無い）。profile の名は roster-shot-<Key>-<回の id>-。
    const [start, end] = runsOf(ctx);
    expect(start).toMatchObject({ type: 'start', kind: 'shot', mode: 'short', shape: 'chrome page', pages: ['8803/board', 'file'] });
    expect(end).toMatchObject({ type: 'end', id: start?.id, status: 0, loadMax: 3 });
    expect(end?.stopped).toBeUndefined();
    const profile = f.launched[0]?.args.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length) ?? '';
    expect(profile).toContain(`${SHOT_PROFILE}t-x-${String(start?.id)}-`);
    expect(existsSync(profile)).toBe(false);
  });

  test('始まりの load を含めた load と GPU の最大を、終わりの行に残す', async () => {
    const ctx = world().role('t-x', 'file:x');
    const loads = [4, 9];
    const f = shotOps({ load: () => loads.shift() ?? 2, gpu: () => 37 });
    const q = quiet();
    expect((await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops)).status).toBe(0);
    q.done();
    const [start, end] = runsOf(ctx);
    expect(start?.load).toBe(4);
    expect(end).toMatchObject({ loadMax: 9, gpuMax: 37 });
  });

  test('page が無ければ CDP で 1 つ作る（HTTP の /json は使わない）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps({ cdp: fakeCdp({ noPage: true }) });
    const q = quiet();
    expect((await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops)).status).toBe(0);
    q.done();
    expect(f.cdp.sent.map(s => s.method)).toContain('Target.createTarget');
    expect(f.cdp.sent.find(s => s.method === 'Target.attachToTarget')?.params).toEqual({ targetId: 't2', flatten: true });
  });

  test.each([
    [{ sizes: ['1x1'] }, '--size は'],
    [{ wait: 0 }, '--wait は 1 から 60'],
    [{ wait: 61 }, '--wait は 1 から 60'],
    [{ timeout: LIGHT_RUN_SECONDS + 1 }, '--timeout は 1 から'],
    [{ sizes: ['800x600', '900x600', '1000x600', '1100x600'] }, '6 枚まで'],
  ])('求めの誤り（%o）は、Chrome を起こさず、数えもせずに断る', async (asked, message) => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps();
    await expect(chromeShot(ctx, [URL, 'http://127.0.0.1:8803/a'], { bin: '/x/chromium', ...asked }, f.ops)).rejects.toThrow(message);
    expect(f.launched).toHaveLength(0);
    expect(runsOf(ctx)).toEqual([]);
  });

  test.each(['--remote-debugging-port=9222', '--remote-debugging-pipe', '-remote-debugging-port=1'])('%s は断る', async (flag) => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps();
    await expect(chromeShot(ctx, [flag, URL], { bin: '/x/chromium' }, f.ops)).rejects.toThrow('--remote-debugging-port・--remote-debugging-pipe は書けません');
    expect(f.launched).toHaveLength(0);
  });

  test('URL が無ければ断る', async () => {
    const ctx = world().role('t-x', 'file:x');
    await expect(chromeShot(ctx, ['--use-angle=metal'], { bin: '/x/chromium' }, shotOps().ops)).rejects.toThrow('撮る URL を 1 つ以上');
  });

  test('上限（5 分）で止まれば、撮れた所までを出し、止めた訳を終わりの行に残して 1 で終える', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps({ stop: '5 分を越えた' });
    const q = quiet();
    const r = await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops);
    q.done();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('5 分を越えたので止めました');
    expect(runsOf(ctx)[1]).toMatchObject({ status: 1, stopped: '5 分を越えた' });
  });

  test('CDP が落ちれば、撮れた物を出して 1 で終え、group を片付ける', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps({ cdp: fakeCdp({ failOn: 'Page.captureScreenshot' }) });
    const q = quiet();
    const r = await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops);
    q.done();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('撮れなかった（Page.captureScreenshot が落ちた）');
    expect(runsOf(ctx)[1]).toMatchObject({ status: 1 });
    expect(runsOf(ctx)[1]?.stopped).toBeUndefined();
  });

  test('開けなかった頁（navigate の errorText）は撮らずに 1 で終える', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps({ cdp: fakeCdp({ navError: 'net::ERR_CONNECTION_REFUSED' }) });
    const q = quiet();
    const r = await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops);
    q.done();
    expect(r.status).toBe(1);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain(`${URL} を開けなかった（net::ERR_CONNECTION_REFUSED）`);
    expect(f.cdp.sent.some(s => s.method === 'Page.captureScreenshot')).toBe(false);
  });

  test('Chrome が CDP の口を書かなければ、待って断る', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps({ writesPort: false });
    const q = quiet();
    const r = await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops);
    q.done();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('CDP の口');
  });

  test('軽い割り当て（--kind shot）の内で通り、軽い撮りと記す', async () => {
    const ctx = world().role('t-x', 'file:x');
    const devops = { ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } } as unknown as Context;
    expect((await heavyPermit(devops, 't-x', { what: '撮り', minutes: 10, light: true, kind: ['shot'] }, () => 3)).code).toBe(0);
    const f = shotOps();
    const q = quiet();
    expect((await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, f.ops)).status).toBe(0);
    q.done();
    expect(runsOf(ctx)[0]).toMatchObject({ mode: 'permit', light: true });
  });

  test('割り当ての外は、共有の口でない頁も短い物の数に入れ、30 分の数を越えれば断って訳を添える', async () => {
    const ctx = world().role('t-x', 'file:x');
    mkdirSync(dirname(ctx.state.dir), { recursive: true });
    const f = shotOps();
    const q = quiet();
    for (let i = 0; i < 3; i += 1) expect((await chromeShot(ctx, ['file:///tmp/a.html'], { bin: '/x/chromium', out: temp('out') }, f.ops)).status).toBe(0);
    await expect(chromeShot(ctx, ['file:///tmp/a.html'], { bin: '/x/chromium', out: temp('out') }, f.ops)).rejects.toThrow(/撮り（開く頁）は短い物に数えます[\s\S]*roster chrome shot はどの頁も数える/);
    q.done();
  });

  test('roster chrome start の Chrome が動いていれば待つ（自分の Key の物も数える）', async () => {
    const ctx = world().role('t-x', 'file:x');
    const f = shotOps();
    const live = [['pid 5（t-x・2026-11-20T11:00:00Z に起こした）']];
    const ops = { ...f.ops, shot: { ...f.ops.shot!, chromes: () => live.shift() ?? [] } };
    const q = quiet();
    expect((await chromeShot(ctx, [URL], { bin: '/x/chromium', out: temp('out') }, ops)).status).toBe(0);
    expect(q.said()).toContain('roster chrome start の Chrome が動いている');
    q.done();
  });
});

describe('撮りの頁の種と profile の名', () => {
  test.each([
    ['http://127.0.0.1:8803/board', '8803/board'],
    ['http://localhost:8801/', '8801'],
    ['file:///Users/me/a.html', 'file'],
    ['https://example.com/a/b', 'example.com/a'],
  ])('%s → %s', (url, kind) => {
    expect(pageKind(url)).toBe(kind);
  });

  test('見回りは roster-shot- の profile を command line から読む', () => {
    expect(shotProfileIn('/x/chromium --type=renderer --user-data-dir=/var/tmp/roster-shot-t-x-0f8e2c1a-1111-2222-3333-444455556666-AbC123 --lang=ja')).toBe('/var/tmp/roster-shot-t-x-0f8e2c1a-1111-2222-3333-444455556666-AbC123');
    expect(shotProfileIn('/x/chromium --user-data-dir=/var/tmp/roster-chrome-t-x-abc')).toBeUndefined();
  });
});
