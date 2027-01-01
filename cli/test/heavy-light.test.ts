// 軽い割り当ての内の回の形・出力先（heavy-light.ts）と、process group の止め方（heavy-group.ts）と、止めきれなかった回の数え（stuckAlive）（local-5）。
// file は替えた口（LightFs）で見せ、process は動かさない（GroupOps を替える）。
import { describe, expect, test, vi } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { PROCESS_TIMEOUT } from './limits.ts';
import { KILL_WAIT_MS, realGroupOps, runInGroup, settleGroup, TERM_WAIT_MS, type GroupOps } from '../src/heavy-group.ts';
import { type LightFs, lightShape, realish } from '../src/heavy-light.ts';
import { stuckAlive } from '../src/heavy-runs.ts';
import { realRun } from '../src/commands/heavy-run.ts';

// 本物の process を起こす試験がある。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

/** 替えた file の口。files は在る file と中身、links は実体の別名（path の頭を替える）。 */
function fsOf(files: Record<string, string> = {}, links: Record<string, string> = {}): LightFs {
  const dirs = new Set(['/', '/w', '/w/a', '/w/b', '/t', '/home', '/home/.cargo']);
  const real = (path: string): string | undefined => {
    for (const [from, to] of Object.entries(links)) if (path === from || path.startsWith(`${from}/`)) return to + path.slice(from.length);
    return dirs.has(path) || path in files ? path : undefined;
  };
  return { exists: path => path in files, read: path => files[path], real, cargoHome: '/home/.cargo' };
}

describe('軽い割り当ての形（lightShape）', () => {
  const fs = fsOf({ '/w/a/Cargo.lock': '' });
  const cargo = (cmd: string, env: NodeJS.ProcessEnv = {}, cwd = '/w/a', f = fs) => lightShape('cargo', cmd.split(' '), env, cwd, f);

  test.each([
    ['cargo test -p x', '/w/a/target'],
    ['cargo t', '/w/a/target'],
    ['cargo nextest run --workspace', '/w/a/target'],
    ['cargo test --profile test', '/w/a/target'],
    ['cargo +nightly test --target-dir /t/x', '/t/x'],
    ['cargo test --target-dir=../b/out', '/w/b/out'],
    ['cargo test -- --release', '/w/a/target'],
    // check・debug の build（local-91 の B-1）。
    ['cargo check -p x', '/w/a/target'],
    ['cargo c --all-targets', '/w/a/target'],
    ['cargo build', '/w/a/target'],
    ['cargo b -p x --tests', '/w/a/target'],
    ['cargo build --profile dev', '/w/a/target'],
  ])('%s は流し、出力先は %s', (cmd, target) => {
    expect(cargo(cmd)).toEqual({ target });
  });

  test.each([
    ['cargo clippy --all-targets', 'cargo check・cargo build（debug）だけ'],
    ['cargo run', 'cargo check・cargo build（debug）だけ'],
    ['cargo test --release', 'debug だけ'],
    ['cargo test -r', 'debug だけ'],
    ['cargo test --profile release', 'debug だけ'],
    ['cargo build --release', 'debug だけ'],
    ['cargo b -r', 'debug だけ'],
    ['cargo check --profile release', 'debug だけ'],
    ['cargo build -j 8', '1〜4'],
    ['cargo test --config build.target-dir="x"', '--config'],
    ['cargo test --manifest-path ../b/Cargo.toml', '--manifest-path'],
    ['cargo test --target-dir a --target-dir b', '1 度だけ'],
    ['wasm-pack test', 'cargo を直に起こす'],
    // 環境を替える前置き（local-68 の review-4 の指摘 1。walkPrefix が arch・doas を辿るようになっても通さない）。
    ['arch -e CARGO_TARGET_DIR=/tmp/x cargo test', '前置きで env か process の組を替える'],
    ['arch -e CARGO_BUILD_JOBS=64 cargo test', '前置きで env か process の組を替える'],
    ['doas cargo test', '前置きで env か process の組を替える'],
    ['exec -c cargo test', '前置きで env か process の組を替える'],
    // setsid は heavy run の process group の外へ逃げる（review-5 の指摘 2）。
    ['setsid cargo test', '前置きで env か process の組を替える'],
  ])('%s は断る（%s）', (cmd, why) => {
    expect(cargo(cmd).problem).toContain(why);
  });

  test.each(['nice -n 5 cargo test', 'timeout 600 cargo test', 'stdbuf -o0 cargo test', 'taskset 0x1 cargo test'])('環境を替えない前置きは通す: %s', (cmd) => {
    expect(cargo(cmd)).toEqual({ target: '/w/a/target' });
  });

  test('env の出力先: CARGO_TARGET_DIR は受け、--target-dir と違えば断る。CARGO_BUILD_TARGET_DIR は断る', () => {
    expect(cargo('cargo test', { CARGO_TARGET_DIR: '/t/shared' })).toEqual({ target: '/t/shared' });
    expect(cargo('cargo test --target-dir /t/shared', { CARGO_TARGET_DIR: '/t/shared' })).toEqual({ target: '/t/shared' });
    expect(cargo('cargo test --target-dir /t/x', { CARGO_TARGET_DIR: '/t/shared' }).problem).toContain('違う場所');
    expect(cargo('cargo test', { CARGO_BUILD_TARGET_DIR: '/t/x' }).problem).toContain('CARGO_BUILD_TARGET_DIR');
  });

  test('cargo の設定が略名（t・c・b）を [alias] に書いていれば、略名を断る。全ての名と、ほかの alias は通す（review-3 の 3）', () => {
    const aliased = fsOf({ '/w/a/Cargo.lock': '', '/w/.cargo/config.toml': '[alias]\nc = "build --release"\nxt = "test -p x"\n' });
    expect(cargo('cargo c', {}, '/w/a', aliased).problem).toContain('略名 c');
    expect(cargo('cargo check', {}, '/w/a', aliased)).toEqual({ target: '/w/a/target' });
    expect(cargo('cargo b', {}, '/w/a', aliased)).toEqual({ target: '/w/a/target' });
    const dotted = fsOf({ '/w/a/Cargo.lock': '', '/home/.cargo/config.toml': 'alias.t = "test --release"\n' });
    expect(cargo('cargo t', {}, '/w/a', dotted).problem).toContain('略名 t');
    const plain = fsOf({ '/w/a/Cargo.lock': '' });
    expect(cargo('cargo b', { CARGO_ALIAS_B: 'build --release' }, '/w/a', plain).problem).toContain('CARGO_ALIAS_B');
    expect(cargo('cargo build', { CARGO_ALIAS_B: 'build --release' }, '/w/a', plain)).toEqual({ target: '/w/a/target' });
  });

  test('上の folder か cargo の家の設定が target-dir を書いていれば断る。Cargo.lock も出力先も無ければ断る', () => {
    expect(cargo('cargo test', {}, '/w/a', fsOf({ '/w/a/Cargo.lock': '', '/w/.cargo/config.toml': '[build]\ntarget-dir = "/t"\n' })).problem).toContain('target-dir');
    expect(cargo('cargo test', {}, '/w/a', fsOf({ '/w/a/Cargo.lock': '', '/home/.cargo/config.toml': 'target-dir="/t"' })).problem).toContain('/home/.cargo/config.toml');
    expect(cargo('cargo test', {}, '/w/a', fsOf({ '/w/a/Cargo.lock': '', '/w/.cargo/config.toml': '[net]\nretry = 2\n' }))).toEqual({ target: '/w/a/target' });
    expect(cargo('cargo test', {}, '/w/b').problem).toContain('Cargo.lock が無く');
  });

  test('出力先は symlink を通した path でも実体の path に読む（在る親まで実体にし、残りを足す）', () => {
    const f = fsOf({ '/w/a/Cargo.lock': '' }, { '/link': '/t' });
    expect(cargo('cargo test --target-dir /link/out', {}, '/w/a', f)).toEqual({ target: '/t/out' });
    expect(realish('/link', f)).toBe('/t');
  });

  test.each([
    ['npx vitest run --maxWorkers=4', undefined],
    ['pnpm exec vitest run test/a.test.ts --max-workers 2', undefined],
    ['node node_modules/vitest/vitest.mjs run --maxWorkers=1', undefined],
    ['npx vitest run', '書いてありません'],
    ['npx vitest run --maxWorkers=5', '1〜4 の整数'],
    ['npx vitest run --maxWorkers=50%', '1〜4 の整数'],
    ['npx vitest run --maxWorkers=2 --maxWorkers=3', '2 度'],
    ['pnpm test --maxWorkers=2', 'vitest を直に起こす形'],
    ['pnpm run test', 'vitest を直に起こす形'],
  ])('vitest: %s', (cmd, why) => {
    const r = lightShape('vitest', cmd.split(' '), {}, '/w/a', fs);
    if (why === undefined) expect(r).toEqual({});
    else expect(r.problem).toContain(why);
  });

  test.each([
    ['npx playwright test --workers=2', undefined],
    ['pnpm exec playwright test -j 1 e2e/a.spec.ts', undefined],
    ['npx playwright test', '書いてありません'],
    ['npx playwright test --workers=3', '1〜2 の整数'],
    ['npx playwright install', 'playwright test を直に起こす形'],
    ['pnpm e2e', 'playwright test を直に起こす形'],
  ])('playwright: %s', (cmd, why) => {
    const r = lightShape('playwright', cmd.split(' '), {}, '/w/a', fs);
    if (why === undefined) expect(r).toEqual({});
    else expect(r.problem).toContain(why);
  });

  test('前置き（env・timeout）は外して読み、image・script の種は軽い割り当てで流さない', () => {
    expect(lightShape('vitest', ['timeout', '60', 'npx', 'vitest', 'run', '--maxWorkers=2'], {}, '/w/a', fs)).toEqual({});
    expect(lightShape('image', ['docker', 'build', '.'], {}, '/w/a', fs).problem).toContain('cargo・vitest・playwright だけ');
  });
});

/** 替えた group の口。left は合図ごとに残る pid の並び（TERM の後・KILL の後）。 */
function groupOps(left: { start: number[] | undefined, term: number[] | undefined, kill: number[] | undefined }) {
  const signals: string[] = [];
  let state: number[] | undefined = left.start;
  let slept = 0;
  const ops: GroupOps = {
    members: () => state,
    signal: (_pgid, sig) => {
      signals.push(sig);
      state = sig === 'SIGTERM' ? left.term : left.kill;
    },
    startedAt: pid => `T${pid}`,
    sleep: (ms) => {
      slept += ms;
      return Promise.resolve();
    },
  };
  return { ops, signals, slept: () => slept };
}

describe('process group の止め方（settleGroup）', () => {
  test('空いていれば合図を送らない', async () => {
    const g = groupOps({ start: [], term: [], kill: [] });
    expect(await settleGroup(100, g.ops)).toEqual([]);
    expect(g.signals).toEqual([]);
  });

  test('TERM で空けば KILL を送らない', async () => {
    const g = groupOps({ start: [100, 101], term: [], kill: [] });
    expect(await settleGroup(100, g.ops)).toEqual([]);
    expect(g.signals).toEqual(['SIGTERM']);
  });

  test(`TERM の後 ${TERM_WAIT_MS / 1000} 秒残れば KILL、その後 ${KILL_WAIT_MS / 1000} 秒残った pid を始まりの時刻と返す`, async () => {
    const g = groupOps({ start: [100, 101], term: [101], kill: [101] });
    expect(await settleGroup(100, g.ops)).toEqual([{ pid: 101, started: 'T101' }]);
    expect(g.signals).toEqual(['SIGTERM', 'SIGKILL']);
    expect(g.slept()).toBe(TERM_WAIT_MS + KILL_WAIT_MS);
  });

  test('ps が読めなければ空いたと読まず、group の番号に「確かめられない」印を付けて返す（pid とは読まない）', async () => {
    const g = groupOps({ start: undefined, term: undefined, kill: undefined });
    expect(await settleGroup(100, g.ops)).toEqual([{ pid: 100, group: true }]);
  });
});

describe('止めきれなかった回の数え（stuckAlive）', () => {
  const procs = (rows: number[] | undefined, started: Record<number, string>) => ({ self: 1, startedAt: (pid: number) => started[pid], list: () => rows?.map(pid => ({ pid, ppid: 1, args: 'x' })) });

  test('pid と始まりが合えば居る。pid が使い回された（始まりが違う）・全て消えたなら居ない', () => {
    expect(stuckAlive([{ pid: 7, started: 'A' }], procs([7], { 7: 'A' }))).toBe(true);
    expect(stuckAlive([{ pid: 7, started: 'A' }], procs([7], { 7: 'B' }))).toBe(false);
    expect(stuckAlive([{ pid: 7, started: 'A' }, { pid: 8 }], procs([], {}))).toBe(false);
  });

  test('確かめられない group は、group の照会で空いたと読めるまで居る（親が消えて子だけ残っても・照会がまた落ちても）', () => {
    const group = (members: number[] | undefined) => ({ startedAt: () => undefined, list: () => [], group: () => members });
    expect(stuckAlive([{ pid: 100, group: true }], group(undefined))).toBe(true);
    expect(stuckAlive([{ pid: 100, group: true }], group([101]))).toBe(true);
    expect(stuckAlive([{ pid: 100, group: true }], group([]))).toBe(false);
    expect(stuckAlive([{ pid: 100, group: true }], { startedAt: () => undefined })).toBe(true);
  });

  test('ps が読めない・始まりが読めない・list の口が無いなら居る（締まる側）', () => {
    expect(stuckAlive([{ pid: 7, started: 'A' }], procs(undefined, {}))).toBe(true);
    expect(stuckAlive([{ pid: 7, started: 'A' }], procs([7], {}))).toBe(true);
    expect(stuckAlive([{ pid: 7 }], { startedAt: () => undefined })).toBe(true);
  });
});

describe('本物の process group（runInGroup）', () => {
  const ops = realGroupOps(() => undefined);
  const alive = (marker: string): string => {
    try {
      return execFileSync('pgrep', ['-f', marker], { encoding: 'utf8' }).trim();
    }
    catch {
      return '';
    }
  };

  test('直の子だけが先に終わっても、group に残った孫を片付けてから返す', async () => {
    const marker = `sleep 37.${process.pid}1`;
    const r = await runInGroup(['sh', '-c', `${marker} & exit 0`], process.env, { limitMs: 60_000, everyMs: 50, check: () => undefined }, ops);
    expect(r).toMatchObject({ status: 0, stuck: [] });
    expect(r.stopped).toBeUndefined();
    expect(alive(marker)).toBe('');
  });

  test('重い回の起こし（realRun）も group で起こす: 子の終了コードをそのまま返し、残った孫を片付け、長さでは止めない', async () => {
    const marker = `sleep 37.${process.pid}7`;
    const r = await realRun(() => undefined)(['sh', '-c', `${marker} & exit 3`], process.env);
    expect(r).toMatchObject({ status: 3, signal: null, stuck: [] });
    expect(r).not.toHaveProperty('stopped');
    expect(alive(marker)).toBe('');
  });

  test('重い回の起こしは、roster が受けた SIGTERM を group へ送る（直の子だけでなく孫も止まる）', async () => {
    const marker = `sleep 37.${process.pid}8`;
    const done = realRun(() => undefined)(['sh', '-c', `${marker} & ${marker}`], process.env);
    // 孫（& の sleep）と直の子の下の sleep が起きるまで待つ（pgrep は、字に marker を持つ shell も数える）。
    await vi.waitFor(() => expect(alive(marker).split('\n').length).toBeGreaterThanOrEqual(2), { timeout: 5000 });
    // 本物の合図は送らず、roster の process が受けた時の受け手だけを呼ぶ（試験の process を止めない）。
    process.emit('SIGTERM');
    expect(await done).toMatchObject({ status: null, signal: 'SIGTERM', stuck: [] });
    expect(alive(marker)).toBe('');
  });

  test('長さを越えたら group ごと止め、止めた訳を返す。check が訳を返しても止める', async () => {
    const marker = `sleep 37.${process.pid}2`;
    const r = await runInGroup(['sh', '-c', `${marker} & ${marker}`], process.env, { limitMs: 200, everyMs: 50, check: () => undefined }, ops);
    expect(r.stopped).toBe('0.2 秒を越えた');
    expect(r.stuck).toEqual([]);
    expect(alive(marker)).toBe('');
    let n = 0;
    const s = await runInGroup(['sleep', '30'], process.env, { limitMs: 60_000, everyMs: 50, check: () => (n += 1) >= 2 ? '止めの訳' : undefined }, ops);
    expect(s).toMatchObject({ stopped: '止めの訳', signal: 'SIGTERM', stuck: [] });
  });

  test('呼ぶ側の「終えた」の合図（done）では、group ごと片付けて、止めた訳を書かずに 0 で終える（roster chrome shot。local-102）', async () => {
    const marker = `sleep 37.${process.pid}4`;
    const done = new AbortController();
    const running = runInGroup(['sh', '-c', `${marker} & ${marker}`], process.env, { limitMs: 60_000, everyMs: 50, check: () => undefined, done: done.signal }, ops);
    setTimeout(() => done.abort(), 100);
    const r = await running;
    expect(r).toMatchObject({ status: 0, signal: null, stuck: [] });
    expect(r.stopped).toBeUndefined();
    expect(alive(marker)).toBe('');
  });

  test('止めの合図を受けた子が後始末して 0 で終わっても、止めた回は 0 にしない', async () => {
    const r = await runInGroup(['sh', '-c', `trap 'exit 0' TERM; sleep 37.${process.pid}3 & wait`], process.env, { limitMs: 300, everyMs: 50, check: () => undefined }, ops);
    expect(r.stopped).toBe('0.3 秒を越えた');
    expect(r.status).toBe(1);
    expect(alive(`sleep 37.${process.pid}3`)).toBe('');
  });

  test('止めても直の子が残れば、止めの結びで結果を返し（status 1）、残りを返す', async () => {
    // 合図を送らない口: 直の子（sleep）は止まらず、exit が来ない。
    const stubborn: GroupOps = { ...ops, members: pgid => [pgid], signal: () => undefined, sleep: () => Promise.resolve() };
    const r = await runInGroup(['sleep', '37.' + String(process.pid) + '4'], process.env, { limitMs: 100, everyMs: 20, check: () => undefined }, stubborn);
    expect(r.status).toBe(1);
    expect(r.stuck).toHaveLength(1);
    process.kill(r.stuck[0]?.pid ?? 0, 'SIGKILL');
  });

  test('止めても直の子が残った時、roster の process は子を待たずに終わる（別の process で起こし、終了コード 1 で終わるのを見る）', async () => {
    const src = join(import.meta.dirname, '..', 'src', 'heavy-group.ts');
    const code = `
      const { runInGroup, realGroupOps } = await import(${JSON.stringify(src)});
      const ops = { ...realGroupOps(() => undefined), members: pgid => [pgid], signal: () => undefined, sleep: () => Promise.resolve() };
      const r = await runInGroup(['sleep', '37.${process.pid}6'], process.env, { limitMs: 100, everyMs: 20, check: () => undefined }, ops, { capture: true });
      process.stdout.write(String(r.stuck[0]?.pid ?? 0));
      process.exitCode = r.status;
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH ?? '' }, stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => {
      out += d;
    });
    try {
      // 出力を読み終えてから見る（exit の時点では、子の書いた pid がまだ届いていないことがある。review-8 の提案 1）。
      const status = await new Promise<number | null>(done => child.on('close', s => done(s)));
      expect(status).toBe(1);
      expect(Number(out)).toBeGreaterThan(0);
    }
    finally {
      const left = Number(out);
      if (Number.isInteger(left) && left > 0) {
        try {
          process.kill(left, 'SIGKILL');
        }
        catch {
          // もう居ない。
        }
      }
    }
  });

  test('出力を集める形（撮り）は、まとまった出力も末尾まで返す', async () => {
    const r = await runInGroup(['sh', '-c', 'i=0; while [ $i -lt 2000 ]; do echo "line $i ................................................"; i=$((i+1)); done'], process.env, { limitMs: 60_000, everyMs: 50, check: () => undefined }, ops, { capture: true });
    expect(r.status).toBe(0);
    expect(r.stdout?.trim().split('\n')).toHaveLength(2000);
    expect(r.stdout?.trim().endsWith('line 1999 ................................................')).toBe(true);
  });

  test('出力を集める形（撮り）は stdout・stderr を返す。group の孫が pipe を持っても、子が終われば片付けて返す', async () => {
    const r = await runInGroup(['sh', '-c', `echo out; echo err >&2; sleep 37.${process.pid}5 &`], process.env, { limitMs: 60_000, everyMs: 50, check: () => undefined }, ops, { capture: true });
    expect(r).toMatchObject({ status: 0, stdout: 'out\n', stderr: 'err\n', stuck: [] });
    expect(alive(`sleep 37.${process.pid}5`)).toBe('');
  });
});
