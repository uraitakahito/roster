// roster heavy run（t-mjns の段 1）: 手で流す重い命令の型の表・メンバーの側の線・流した記録・guard が heavy run の後ろを開くこと。
// 記録と鍵は、試験ごとの一時の folder に閉じる（本物の ~/.local/state/roster/heavy-runs.jsonl を読み書きしない）。子は動かさない（deps.run を替える）。
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyPermit, heavyRuns } from '../src/commands/heavy.ts';
import { BUSY_RECHECK_MS, BUSY_WAIT_MS, heavyRun, type HeavyRunDeps, REFUSED_HEAD, RUN_BUSY, RUN_NO_PERMIT, RUN_REFUSED, RUN_SPENT, splitAssigns } from '../src/commands/heavy-run.ts';
import { realLightFs } from '../src/heavy-light.ts';
import { STOP_GRACE_SECONDS } from '../src/heavy-hold.ts';
import { readRolesConfig } from '../src/config.ts';
import type { Context } from '../src/context.ts';
import { judge } from '../src/guard.ts';
import { givePermit, HAND_LIMIT, LIGHT_LOAD, LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, LOAD_LIMIT, PAIR_RUN_MINUTES, PERMITS_FILE, permitsDir, readPermits, SHORT_COUNT, SHORT_LOAD, SHORT_SECONDS, SHORT_WINDOW_MINUTES } from '../src/heavy.ts';
import { readRun, runKindOf } from '../src/heavy-kind.ts';
import { fingerprint, keptRuns, lastLength, lengthOf, peekRuns, readRuns, type RunEnd, RUNS_FILE, RUNS_LOCK, type RunStart, snapProcs, type StuckProc } from '../src/heavy-runs.ts';
import { rawCommands } from '../src/shell.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const at = (minutesAgo: number): string => new Date(Date.parse(NOW) - minutesAgo * 60_000).toISOString();

/**
 * 試験の時計。1 つだけにして、どの setup の ctx もこれを読み、偽の sleep がこれを進める（setup ごとに時計を持つと、
 * 1 つの試験で setup を 2 度呼んだ時に前の ctx の待ちの輪が終わらない。台帳 #2779・review-13 の指摘 4）。setup が NOW に戻す。
 */
const clock = { now: new Date(NOW) };

/** 一時の folder に、project とその状態の folder と、worktree（Cargo.lock と target）を作る。base が記録と鍵を置く folder。 */
function setup(env: Record<string, string> = { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-run-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'ai');
  mkdirSync(project);
  const worktree = join(root, 'wt');
  mkdirSync(join(worktree, 'target', 'debug', '.fingerprint'), { recursive: true });
  writeFileSync(join(worktree, 'target', 'debug', '.fingerprint', 'x'), '');
  writeFileSync(join(worktree, 'Cargo.lock'), 'lock-1');
  clock.now = new Date(NOW);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env, project, now: () => clock.now } as unknown as Context;
  return { ctx, base, worktree, clock };
}

/** 替えた deps（子は動かさない。ran に渡された argv と env を残す）。 */
function fake(worktree: string, over: Partial<HeavyRunDeps> & { self?: number, alive?: Record<number, string> } = {}) {
  const lines: string[] = [];
  const ran: { argv: string[], env: NodeJS.ProcessEnv }[] = [];
  const self = over.self ?? 4242;
  const alive = { [self]: 'Sun Dec 27 12:00:00 2026', ...over.alive };
  const deps: HeavyRunDeps = {
    load: () => 3,
    procs: { self, list: () => [], startedAt: pid => alive[pid] },
    run: (argv, env) => {
      ran.push({ argv, env });
      return Promise.resolve({ status: 0, signal: null });
    },
    cwd: worktree,
    gitRoot: () => worktree,
    print: line => lines.push(line),
    sleep: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
      return Promise.resolve();
    },
    ...over,
  };
  return { deps, lines, ran };
}

/** CPU の割り当てを 1 つ置く（DevOps Engineer メンバーの命令で）。 */
async function permit(ctx: Context, key = 't-x7k2', options: { raw?: boolean, holdsPushes?: boolean, light?: boolean, start?: string, kind?: string[], runs?: string, per30?: string } = {}) {
  const devops = { ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } } as unknown as Context;
  return await heavyPermit(devops, key, { what: 'cargo test 2 回', minutes: 30, ...options }, () => 3);
}

/** 記録に回を書き足す（始めと、在れば終わり）。 */
function seed(base: string, rows: (RunStart | RunEnd)[]) {
  writeFileSync(join(base, RUNS_FILE), `${rows.map(r => JSON.stringify(r)).join('\n')}\n`, { flag: 'a' });
}

/** 型の記録の始めの行（既定は、この worktree の cargo test を、枠の外で 0 で終えた回の始め）。 */
function startRow(worktree: string, over: Partial<RunStart> = {}): RunStart {
  return { type: 'start', id: over.id ?? `r-${Math.random()}`, at: at(10), project: 'ai', key: 't-x7k2', kind: 'cargo', command: 'cargo test', worktree, dir: '.', shape: 'cargo test', print: '', load: 2, mode: 'short', ...over };
}

describe('型の表（runKindOf・readRun）', () => {
  const kind = (src: string) => runKindOf(rawCommands(src)[0] ?? [], ['ci/build-web.sh']);
  test.each([
    ['cargo test -p x', 'cargo'],
    ['cargo +nightly t', 'cargo'],
    ['cargo --color always clippy', 'cargo'],
    ['timeout 600 cargo build --release', 'cargo'],
    ['CARGO_BUILD_JOBS=4 cargo check', 'cargo'],
    ['vitest run test/a.test.ts', 'vitest'],
    ['npx vitest run', 'vitest'],
    ['pnpm exec vitest', 'vitest'],
    ['pnpm test', 'vitest'],
    ['pnpm --filter cli test', 'vitest'],
    ['npm test', 'vitest'],
    ['pnpm run test', 'vitest'],
    ['node node_modules/vitest/vitest.mjs run', 'vitest'],
    ['npx playwright test', 'playwright'],
    ['playwright test e2e', 'playwright'],
    ['container build -t x .', 'image'],
    ['cargo install --path .', 'cargo'],
    ['cargo llvm-cov --workspace', 'cargo'],
    ['cargo fuzz run x', 'cargo'],
    ['wasm-pack build --release', 'cargo'],
    ['trunk build', 'cargo'],
    ['maturin build -r', 'cargo'],
    ['docker build -t x .', 'image'],
    ['docker buildx build .', 'image'],
    ['maturin develop --release', 'cargo'],
    ['trunk --config Trunk.toml build --release', 'cargo'],
    ['docker -H unix:///x.sock build .', 'image'],
    ['docker buildx --builder b build .', 'image'],
    ['docker image build -t x .', 'image'],
    ['docker builder build .', 'image'],
    ['docker compose build', 'image'],
    ['docker compose -f a.yml -p p build web', 'image'],
    ['docker compose up --build -d', 'image'],
    ['docker compose run --build web', 'image'],
    ['docker compose run -e A=1 --build web', 'image'],
    ['docker compose up --build=true', 'image'],
    ['maturin dev', 'cargo'],
    ['maturin b -r', 'cargo'],
    ['trunk --log info build', 'cargo'],
    ['trunk --color auto build', 'cargo'],
    ['docker-compose build', 'image'],
    ['docker-compose -f a.yml up -d --build', 'image'],
    ['podman compose build', 'image'],
    ['podman build .', 'image'],
    ['./ci/build-web.sh', 'script'],
    ['sh ci/build-web.sh', 'script'],
    ['bash -e ci/build-web.sh', 'script'],
  ])('%s は %s', (src, want) => expect(kind(src)).toBe(want));

  test.each(['cargo fmt', 'cargo --version', 'cargo', 'rg vitest', 'echo cargo test', 'pnpm run lint', 'npx playwright install', 'container ls', 'sh ci/other.sh', 'roster heavy run -- cargo test', 'wasm-pack test', 'trunk serve', 'trunk --config Trunk.toml serve', 'maturin new x', 'docker run x', 'docker buildx ls', 'docker image ls', 'docker compose up -d', 'docker compose -f build.yml up', 'docker-compose ps', 'docker compose logs build', 'docker compose run --rm web echo --build', 'docker compose up --build=false', 'docker compose up -- --build', 'trunk -C Trunk.toml serve'])('%s は型に当たらない', (src) => {
    expect(kind(src)).toBeUndefined();
  });

  test('設定に script が無ければ、script の種は空', () => {
    expect(runKindOf(['sh', 'ci/build-web.sh'])).toBeUndefined();
  });

  test('sh -c の中は、単純な命令 1 つの時だけ受ける', () => {
    expect(readRun(['sh', '-c', 'cargo test -p x'])).toMatchObject({ kind: 'cargo', simple: true, words: ['cargo', 'test', '-p', 'x'] });
    expect(readRun(['bash', '-lc', 'cargo test && cargo build'])).toMatchObject({ kind: undefined, simple: false });
    expect(readRun(['cargo', 'test'])).toMatchObject({ kind: 'cargo', simple: true });
  });
});

describe('guard が heavy run の後ろを開く（plan-1 の review-3 の指摘 1）', () => {
  const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
  const allow = (command: string) => judge({ command, role: 'software-engineer', project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date(NOW) }).allow;
  test.each([
    'roster heavy run -- git push origin x',
    'roster heavy run -- pkill -f vitest',
    'roster heavy run -- claude -p hi',
    'roster heavy run -- gh pr merge 12',
    'roster heavy run -- container build -m 8g .',
    'roster heavy run -- sh -c "cargo test && git push"',
    'sh -c "roster heavy run -- pkill node"',
    // 途中の -- は commander が落とす（子は container build -m 8g .。review-5 の指摘 1）
    'roster heavy run container build -- -m 8g .',
    // 置き換えの跡は値の分からない語のまま（review-5 の指摘 2）
    'roster heavy run -- container build --mount "$(pwd)" .',
    // script の path の roster も（review-5 の指摘 4）
    'node ~/r/cli/src/cli.ts heavy run -- git push origin x',
  ])('%s を止める', command => expect(allow(command)).toBe(false));

  test.each(['roster heavy run -- cargo test -p x', 'roster heavy run -- container build -t x .', 'roster heavy runs --key t-x7k2'])('%s は通す', (command) => {
    expect(allow(command)).toBe(true);
  });
});

describe('roster heavy run の判じ', () => {
  test('Key が無い・型に当たらない・sh -c に 2 つ以上は、流さずに断る（1）', async () => {
    const { ctx, worktree } = setup({ ROSTER_ROLE: 'tpm', ROSTER_KEY: 'tpm' });
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(1);
    const m = setup();
    const g = fake(m.worktree);
    expect(await heavyRun(m.ctx, ['ls', '-la'], g.deps)).toBe(1);
    expect(await heavyRun(m.ctx, ['sh', '-c', 'cargo test; cargo build'], g.deps)).toBe(1);
    expect(f.ran.length + g.ran.length).toBe(0);
    expect(g.lines.at(-1)).toBe(`${REFUSED_HEAD}: 終了コード 1`);
  });

  test('trunk serve は型に無いので流さず、trunk build を heavy run で流して dist を別の静かな server で見る訳を出す（local-5）', async () => {
    const { ctx, worktree } = setup();
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['trunk', 'serve', '--port', '8080'], f.deps)).toBe(1);
    expect(f.ran).toEqual([]);
    expect(f.lines.join('\n')).toContain('CPU の割り当ての内で trunk build を roster heavy run で流し、出来た dist を別の静かな server で見て');
  });

  test('枠が無く、前の回を知らない（初回）なら 77 で断り、頼み方を出す', async () => {
    const { ctx, worktree } = setup();
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_NO_PERMIT);
    expect(f.ran).toEqual([]);
    expect(f.lines.join('\n')).toContain('roster ask devops --heavy \'cargo test\' --minutes <分>');
    expect(f.lines.at(-1)).toBe(`${REFUSED_HEAD}: 終了コード ${RUN_NO_PERMIT}`);
  });

  test('自分の始まった枠の内なら流し、始めと終わりの行を残す（CARGO_BUILD_JOBS=4 を付ける）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test', '-p', 'x'], f.deps)).toBe(0);
    expect(f.ran[0]?.argv).toEqual(['cargo', 'test', '-p', 'x']);
    expect(f.ran[0]?.env.CARGO_BUILD_JOBS).toBe('4');
    const runs = readRuns(base);
    expect(runs.starts).toEqual([expect.objectContaining({ key: 't-x7k2', kind: 'cargo', mode: 'permit', slot: '2026-12-27T12:00:00Z', pid: 4242, shape: 'cargo test -p x', dir: '.' })]);
    expect(runs.ends.get(runs.starts[0]?.id ?? '')).toMatchObject({ status: 0 });
  });

  test(`枠の内でも load が ${LOAD_LIMIT} 以上なら 75 で断り、--load の待ち方を出す`, async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree, { load: () => LOAD_LIMIT + 0.5 });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_BUSY);
    expect(f.lines.join('\n')).toContain('roster wait heavy \'cargo test\' --load --until 2026-12-27T12:10:00Z');
  });

  test('前の回が 0 で短く終わっていれば、枠の外でも短い物として流す', async () => {
    const { ctx, base, worktree } = setup();
    const { deps } = fake(worktree);
    const print = (await import('../src/heavy-runs.ts')).fingerprint(worktree, worktree);
    seed(base, [startRow(worktree, { id: 'a', print }), { type: 'end', id: 'a', end: at(9), seconds: 12, status: 0 }]);
    expect(await heavyRun(ctx, ['cargo', 'test'], deps)).toBe(0);
    expect(readRuns(base).starts.at(-1)).toMatchObject({ mode: 'short' });
  });

  test('前の回が落ちた（5 秒で 101）だけなら初回のまま（77。#2671）、どれかが 60 秒以上なら短い物でない（77）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const a = setup();
    const print = fingerprint(a.worktree, a.worktree);
    seed(a.base, [startRow(a.worktree, { id: 'a', print }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 101 }]);
    expect(await heavyRun(a.ctx, ['cargo', 'test'], fake(a.worktree).deps)).toBe(RUN_NO_PERMIT);
    const b = setup();
    const print2 = fingerprint(b.worktree, b.worktree);
    seed(b.base, [
      startRow(b.worktree, { id: 'a', print: print2, at: at(200) }),
      { type: 'end', id: 'a', end: at(198), seconds: SHORT_SECONDS + 1, status: 0 },
      startRow(b.worktree, { id: 'b', print: print2, at: at(100) }),
      { type: 'end', id: 'b', end: at(99), seconds: 10, status: 0 },
    ]);
    const g = fake(b.worktree);
    expect(await heavyRun(b.ctx, ['cargo', 'test'], g.deps)).toBe(RUN_NO_PERMIT);
    expect(g.lines.join('\n')).toContain(`${SHORT_SECONDS} 秒以上かかった回`);
  });

  test('lock（下の folder の物も）か toolchain が替われば初回・打った folder が違えば別の型', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    const sub = join(worktree, 'crates', 'a');
    mkdirSync(sub, { recursive: true });
    const before = fingerprint(sub, worktree);
    writeFileSync(join(sub, 'Cargo.lock'), 'sub-lock');
    expect(fingerprint(sub, worktree)).not.toBe(before);
    seed(base, [startRow(worktree, { id: 'a', print: fingerprint(worktree, worktree) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    expect(lastLength(readRuns(base), { worktree, dir: '.', shape: 'cargo test', print: fingerprint(worktree, worktree) })).toBe(5);
    expect(lastLength(readRuns(base), { worktree, dir: 'crates/a', shape: 'cargo test', print: fingerprint(worktree, worktree) })).toBe('none');
    writeFileSync(join(worktree, 'rust-toolchain.toml'), '[toolchain]');
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_NO_PERMIT);
  });

  test('repo の設定の heavy.scripts に並べた script は型 script（打った folder からの path でも）。設定が壊れていれば断る', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    mkdirSync(join(worktree, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(worktree, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ heavy: { scripts: ['ci/gen.sh'] } }));
    expect(await heavyRun(ctx, ['sh', 'ci/gen.sh'], fake(worktree).deps)).toBe(0);
    const sub = join(worktree, 'web');
    mkdirSync(sub);
    expect(await heavyRun(ctx, ['../ci/gen.sh'], fake(worktree, { cwd: sub }).deps)).toBe(0);
    expect(await heavyRun(ctx, ['sh', 'ci/other.sh'], fake(worktree).deps)).toBe(1);
    // 絶対の path・重ねた / も同じ script（review-7 の指摘 4）
    expect(await heavyRun(ctx, [join(worktree, 'ci', 'gen.sh')], fake(worktree, { cwd: sub }).deps)).toBe(0);
    expect(await heavyRun(ctx, ['bash', 'ci//gen.sh'], fake(worktree).deps)).toBe(0);
    writeFileSync(join(worktree, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ heavy: { scripts: '/x' } }));
    // 型の表に当たる命令は設定を読まずに流す（review-7 の指摘 1）。並べた script だけが、読めない時に断られる
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(0);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['sh', 'ci/gen.sh'], f.deps)).toBe(1);
    expect(f.lines.join('\n')).toContain('heavy.scripts を読めません');
  });

  test('長さの覚えは同じ repo の別の worktree・別の Key から引き継ぐ（作り物の在る worktree だけ。t-mjns の引き継ぎの直し）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    const other = join(worktree, '..', 'wt-old');
    mkdirSync(other);
    writeFileSync(join(other, 'Cargo.lock'), 'lock-1');
    const repo = join(worktree, '..', 'repo.git');
    seed(base, [startRow(other, { id: 'a', key: 't-old', repo, print: fingerprint(other, other) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { repoOf: () => repo }).deps)).toBe(0);
    expect(readRuns(base).starts.at(-1)).toMatchObject({ repo, mode: 'short' });
    // 別の repo からは引き継がない
    expect(await heavyRun(ctx, ['cargo', 'check'], fake(worktree, { repoOf: () => '/elsewhere.git' }).deps)).toBe(RUN_NO_PERMIT);
  });

  test('別の worktree の長い回では締めない・共有の CARGO_TARGET_DIR と cargo・vitest のほかの種は引き継がない（review-9 の指摘 1〜3）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    const other = join(worktree, '..', 'wt-old');
    mkdirSync(other);
    writeFileSync(join(other, 'Cargo.lock'), 'lock-1');
    const repo = join(worktree, '..', 'repo.git');
    const print = fingerprint(other, other);
    seed(base, [
      startRow(other, { id: 'long', key: 't-old', repo, print, at: at(20) }),
      { type: 'end', id: 'long', end: at(18), seconds: 120, status: 0 },
      startRow(other, { id: 'ok', key: 't-old', repo, print, at: at(9) }),
      { type: 'end', id: 'ok', end: at(9), seconds: 5, status: 0 },
      startRow(other, { id: 'pw', key: 't-old', repo, print, kind: 'playwright', shape: 'npx playwright test' }),
      { type: 'end', id: 'pw', end: at(9), seconds: 5, status: 0 },
    ]);
    // 別の worktree の 120 秒の回は、この worktree を締めない（5 秒の短い回を引き継ぐ）
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { repoOf: () => repo }).deps)).toBe(0);
    // playwright は引き継がない
    expect(await heavyRun(ctx, ['npx', 'playwright', 'test'], fake(worktree, { repoOf: () => repo }).deps)).toBe(RUN_NO_PERMIT);
    // 共有の CARGO_TARGET_DIR は引き継がない（この worktree に自分の回が無い型で見る）
    const shared = join(worktree, '..', 'target-shared');
    mkdirSync(join(shared, 'debug', '.fingerprint'), { recursive: true });
    writeFileSync(join(shared, 'debug', '.fingerprint', 'x'), '');
    seed(base, [startRow(other, { id: 'chk', key: 't-old', repo, print, shape: 'cargo check' }), { type: 'end', id: 'chk', end: at(5), seconds: 5, status: 0 }]);
    const before = process.env.CARGO_TARGET_DIR;
    process.env.CARGO_TARGET_DIR = shared;
    try {
      expect(await heavyRun(ctx, ['cargo', 'check'], fake(worktree, { repoOf: () => repo }).deps)).toBe(RUN_NO_PERMIT);
    }
    finally {
      if (before === undefined) delete process.env.CARGO_TARGET_DIR;
      else process.env.CARGO_TARGET_DIR = before;
    }
  });

  test('cargo の作り物の profile の folder', async () => {
    const { cargoProfileDir } = await import('../src/heavy-runs.ts');
    expect([['cargo', 'test'], ['cargo', 'build', '--release'], ['cargo', 'bench'], ['cargo', 'build', '--profile', 'ci'], ['cargo', 'test', '--profile=dev'], ['cargo', 'b', '-r']].map(cargoProfileDir)).toEqual(['debug', 'release', 'release', 'ci', 'debug', 'release']);
  });

  test('引き継いでも、cargo の target が空・vitest の node_modules が無ければ初回', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    const repo = '/r.git';
    const print = fingerprint(worktree, worktree);
    seed(base, [
      startRow(worktree, { id: 'a', repo, print }),
      { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 },
      startRow(worktree, { id: 'b', repo, print, kind: 'vitest', shape: 'vitest run' }),
      { type: 'end', id: 'b', end: at(9), seconds: 2, status: 0 },
    ]);
    const { rmSync } = await import('node:fs');
    // CACHEDIR.TAG だけ・rust-analyzer の check だけ（debug の作り物が無い）の target は、作り済みと見ない（review-9 の指摘 2）
    rmSync(join(worktree, 'target', 'debug'), { recursive: true });
    writeFileSync(join(worktree, 'target', 'CACHEDIR.TAG'), '');
    const empty = fake(worktree, { repoOf: () => repo });
    expect(await heavyRun(ctx, ['cargo', 'test'], empty.deps)).toBe(RUN_NO_PERMIT);
    expect(empty.lines.join('\n')).toContain('作り物（debug）が無いか空か読めない');
    const bare = fake(worktree, { repoOf: () => repo });
    expect(await heavyRun(ctx, ['vitest', 'run'], bare.deps)).toBe(RUN_NO_PERMIT);
    expect(bare.lines.join('\n')).toContain('node_modules が無い');
    mkdirSync(join(worktree, 'node_modules'));
    expect(await heavyRun(ctx, ['vitest', 'run'], fake(worktree, { repoOf: () => repo }).deps)).toBe(0);
  });

  test('Cargo 1.100 の形（build/<crate>/<hash>/fingerprint）の共有の target を、環境変数と頭の代入の両方で作り済みと読む（台帳 #2871）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { rmSync } = await import('node:fs');
    const { ctx, base, worktree } = setup();
    // worktree の中には target が無い（作り物は外の共有の置き場だけ）
    rmSync(join(worktree, 'target'), { recursive: true });
    seed(base, [startRow(worktree, { id: 'a', print: fingerprint(worktree, worktree) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    const shared = join(worktree, '..', 'target-shared');
    // Cargo 1.100 が作る形: .fingerprint が無く、指紋は build/<crate>/<hash>/fingerprint に在る
    mkdirSync(join(shared, 'debug', 'build', 'axum', 'd67debd3dead0f24', 'fingerprint'), { recursive: true });
    writeFileSync(join(shared, 'debug', 'build', 'axum', 'd67debd3dead0f24', 'fingerprint', 'lib-axum'), '');
    writeFileSync(join(shared, 'CACHEDIR.TAG'), '');
    // -- の後ろの代入（roster heavy run -- CARGO_TARGET_DIR=… cargo test。splitAssigns が子の env に移す）
    const assigned = fake(worktree);
    expect(await heavyRun(ctx, [`CARGO_TARGET_DIR=${shared}`, 'cargo', 'test'], assigned.deps)).toBe(0);
    expect(assigned.ran[0]?.env.CARGO_TARGET_DIR).toBe(shared);
    // roster の env に在る形（export と、roster の前に書いた同じ行の代入 CARGO_TARGET_DIR=… roster heavy run -- cargo test）
    const before = process.env.CARGO_TARGET_DIR;
    process.env.CARGO_TARGET_DIR = shared;
    try {
      const f = fake(worktree);
      expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
      expect(f.lines.join('\n')).toContain('短い物として流す');
      // 作り済みでない共有の target（指紋の folder が空・build script の出力だけ。前の形と Cargo 1.100 の形の両方）は、今までどおり初回
      rmSync(join(shared, 'debug', 'build', 'axum', 'd67debd3dead0f24', 'fingerprint', 'lib-axum'));
      mkdirSync(join(shared, 'debug', 'build', 'cc-1a2b', 'out'), { recursive: true });
      mkdirSync(join(shared, 'debug', 'build', 'cc', '1a2b3c4d5e6f7a8b', 'out'), { recursive: true });
      writeFileSync(join(shared, 'debug', 'build', 'cc', '1a2b3c4d5e6f7a8b', 'out', 'libcc.a'), '');
      const empty = fake(worktree);
      expect(await heavyRun(ctx, ['cargo', 'test'], empty.deps)).toBe(RUN_NO_PERMIT);
      expect(empty.lines.join('\n')).toContain('作り物（debug）が無いか空か読めない');
      // 無い共有の target も初回
      rmSync(shared, { recursive: true });
      const gone = fake(worktree);
      expect(await heavyRun(ctx, ['cargo', 'test'], gone.deps)).toBe(RUN_NO_PERMIT);
      expect(gone.lines.join('\n')).toContain('作り物（debug）が無いか');
    }
    finally {
      if (before === undefined) delete process.env.CARGO_TARGET_DIR;
      else process.env.CARGO_TARGET_DIR = before;
    }
  });

  test('Cargo 1.100 の形の worktree の内の target も作り済みと読む', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { rmSync } = await import('node:fs');
    const { ctx, base, worktree } = setup();
    rmSync(join(worktree, 'target', 'debug', '.fingerprint'), { recursive: true });
    mkdirSync(join(worktree, 'target', 'debug', 'build', 'serde', '0123456789abcdef', 'fingerprint'), { recursive: true });
    writeFileSync(join(worktree, 'target', 'debug', 'build', 'serde', '0123456789abcdef', 'fingerprint', 'lib-serde'), '');
    seed(base, [startRow(worktree, { id: 'a', print: fingerprint(worktree, worktree) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(0);
  });

  test('cargo の target が無い（clean の後・新しい worktree）なら初回', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    seed(base, [startRow(worktree, { id: 'a', print: fingerprint(worktree, worktree) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    const { rmSync } = await import('node:fs');
    rmSync(join(worktree, 'target'), { recursive: true });
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_NO_PERMIT);
    expect(f.lines.join('\n')).toContain('作り物（debug）が無いか');
  });

  test(`${SHORT_WINDOW_MINUTES} 分の内に枠の外で ${SHORT_COUNT} 回（種を合わせて・撮りも）流していれば 77`, async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    const print = fingerprint(worktree, worktree);
    seed(base, [
      startRow(worktree, { id: 'a', print, at: at(25) }),
      { type: 'end', id: 'a', end: at(25), seconds: 5, status: 0 },
      startRow(worktree, { id: 'b', kind: 'vitest', shape: 'vitest run', at: at(20) }),
      { type: 'end', id: 'b', end: at(20), seconds: 5, status: 0 },
      startRow(worktree, { id: 'c', kind: 'shot', shape: 'chrome', at: at(5) }),
      { type: 'end', id: 'c', end: at(5), seconds: 2, status: 0 },
      startRow(worktree, { id: 'd', at: at(31) }),
      startRow(worktree, { id: 'e', key: 't-other', at: at(1) }),
    ]);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_NO_PERMIT);
    expect(f.lines.join('\n')).toContain(`${SHORT_WINDOW_MINUTES} 分の内に、割り当ての外で ${SHORT_COUNT} 回`);
  });

  test(`短い物でも load が ${SHORT_LOAD} 以上なら 75 で断り、--load の待ち方を出す`, async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    seed(base, [startRow(worktree, { id: 'a', print: fingerprint(worktree, worktree) }), { type: 'end', id: 'a', end: at(9), seconds: 5, status: 0 }]);
    const f = fake(worktree, { load: () => SHORT_LOAD });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_BUSY);
    expect(f.lines.join('\n')).toContain('--load --until');
  });

  test(`ほかの cargo が ps に ${HAND_LIMIT} 本あれば 75 で断り、--queue の待ち方を出す`, async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree, { procs: { self: 4242, startedAt: () => 'x', list: () => [{ pid: 9000, ppid: 1, args: 'cargo test -p other' }, { pid: 9001, ppid: 9000, args: 'cargo check' }] } });
    expect(await heavyRun(ctx, ['cargo', 'build'], f.deps)).toBe(RUN_BUSY);
    expect(f.lines.join('\n')).toContain('process: cargo の pid 9000');
    expect(f.lines.join('\n')).toContain('--queue --until');
  });

  test('ほかの同じ種が流れている間は 30 秒おきに数え直して待ち、空けば流す（10 分まで。DevOps の答えの (b)）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    let calls = 0;
    const slept: number[] = [];
    const f = fake(worktree, {
      procs: { self: 4242, startedAt: () => 'x', list: () => (calls += 1) <= 3 ? [{ pid: 9000, ppid: 1, args: 'cargo test -p other' }] : [] },
      sleep: (ms) => {
        slept.push(ms);
        clock.now = new Date(clock.now.getTime() + ms);
        return Promise.resolve();
      },
    });
    expect(await heavyRun(ctx, ['cargo', 'build'], f.deps)).toBe(0);
    expect(slept).toEqual([BUSY_RECHECK_MS, BUSY_RECHECK_MS, BUSY_RECHECK_MS]);
    expect(f.lines.filter(l => l.includes('数え直して待つ'))).toHaveLength(1);
    expect(f.lines.join('\n')).toContain('process: cargo の pid 9000');
    expect(f.ran).toHaveLength(1);
  });

  test('待っても空かなければ、10 分で 75 で断る（load で断る時は待たない）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    let waited = 0;
    const busy = fake(worktree, {
      procs: { self: 4242, startedAt: () => 'x', list: () => [{ pid: 9000, ppid: 1, args: 'cargo test -p other' }] },
      sleep: (ms) => {
        waited += ms;
        clock.now = new Date(clock.now.getTime() + ms);
        return Promise.resolve();
      },
    });
    expect(await heavyRun(ctx, ['cargo', 'build'], busy.deps)).toBe(RUN_BUSY);
    expect(waited).toBe(BUSY_WAIT_MS);
    let slept = false;
    const loaded = fake(worktree, { load: () => LOAD_LIMIT, sleep: () => {
      slept = true;
      return Promise.resolve();
    } });
    expect(await heavyRun(ctx, ['cargo', 'build'], loaded.deps)).toBe(RUN_BUSY);
    expect(slept).toBe(false);
  });

  test('記録の流れている回も本数に数える（pid の使い回し・90 分を過ぎた回・raw の行は数えない）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    seed(base, [startRow(worktree, { id: 'live', key: 't-other', pid: 7000, started: 'T1', mode: 'permit' })]);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { alive: { 7000: 'T1' } }).deps)).toBe(RUN_BUSY);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { alive: { 7000: 'T2-reused' } }).deps)).toBe(0);
    const b = setup();
    await permit(b.ctx);
    seed(b.base, [startRow(b.worktree, { id: 'old', key: 't-other', pid: 7000, started: 'T1', mode: 'permit', at: at(91) }), startRow(b.worktree, { id: 'raw', key: 't-other', mode: 'raw' })]);
    expect(await heavyRun(b.ctx, ['cargo', 'test'], fake(b.worktree, { alive: { 7000: 'T1' } }).deps)).toBe(0);
  });

  test('heavy run で起こした組み終えた cargo run（server）は、ほかの heavy run を待たせない。組んでいる間は数える（review-11 の指摘 1）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    seed(base, [startRow(worktree, { id: 'srv', key: 't-other', pid: 7000, started: 'T1', mode: 'permit', shape: 'cargo run -p server', command: 'cargo run -p server' })]);
    const server = [{ pid: 7000, ppid: 1, args: 'node roster heavy run -- cargo run -p server' }, { pid: 7001, ppid: 7000, args: 'cargo run -p server' }, { pid: 7002, ppid: 7001, args: '/w/target/debug/server' }];
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { alive: { 7000: 'T1' }, procs: { self: 4242, startedAt: pid => (pid === 7000 ? 'T1' : 'x'), list: () => server } }).deps)).toBe(0);
    const building = [...server.slice(0, 2), { pid: 7003, ppid: 7001, args: 'sccache /h/.rustup/toolchains/x/bin/rustc --crate-name server' }];
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { procs: { self: 4242, startedAt: pid => (pid === 7000 ? 'T1' : 'x'), list: () => building } }).deps)).toBe(RUN_BUSY);
  });

  test('始まりから 30 秒の内の cargo run は、組み始める前でも数える（review-12 の提案 2）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    seed(base, [startRow(worktree, { id: 'srv', key: 't-other', pid: 7000, started: 'T1', mode: 'permit', shape: 'cargo run -p server', at: NOW })]);
    const idle = [{ pid: 7000, ppid: 1, args: 'node roster heavy run -- cargo run -p server' }, { pid: 7001, ppid: 7000, args: 'cargo run -p server' }];
    const early = fake(worktree, { procs: { self: 4242, startedAt: pid => (pid === 7000 ? 'T1' : 'x'), list: () => idle } });
    expect(await heavyRun(ctx, ['cargo', 'test'], early.deps)).toBe(0);
    expect(early.lines.filter(l => l.includes('数え直して待つ'))).toHaveLength(1);
  });

  test('cargo run は組んだ binary が起きた秒を built に残し、長さの覚えはその秒を使う（起きた後は終わり方を問わず組めた回と見る）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    const cargo = { pid: 4300, ppid: 4242, args: 'cargo run -p server' };
    // 組む間（rustc）の後に、cargo が binary に exec で替わる（子の名が cargo でなくなる）。
    let calls = 0;
    const f = fake(worktree, {
      pollMs: 1,
      procs: { self: 4242, startedAt: () => 'x', list: () => (calls += 1) <= 2 ? [cargo, { pid: 4301, ppid: 4300, args: 'rustc --crate-name server' }] : [{ ...cargo, args: '/w/target/debug/server' }] },
      run: () => new Promise(done => setTimeout(() => done({ status: 1, signal: null }), 40)),
    });
    await heavyRun(ctx, ['cargo', 'run', '-p', 'server'], f.deps);
    const end = readRuns(base).ends.values().next().value as RunEnd;
    expect(typeof end.built).toBe('number');
    // port の塞がりなどで 1 で終わった server も、組めた回（review-13 の指摘 2）。
    expect(lengthOf(end)).toEqual({ seconds: end.built, ok: true });
    expect(lengthOf({ type: 'end', id: 'x', end: NOW, seconds: 3, status: 1 })).toEqual({ seconds: 3, ok: false });
  });

  test('組み始める前に signal で止めた cargo run には built が付かず、組めた回と見ない（review-13 の指摘 1）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    // 依存の読み・鍵の待ちの間（cargo だけが居て、組む process も binary も居ない）に止める。
    const f = fake(worktree, {
      pollMs: 1,
      procs: { self: 4242, startedAt: () => 'x', list: () => [{ pid: 4300, ppid: 4242, args: 'cargo run -p server' }, { pid: 4302, ppid: 4300, args: 'git fetch --tags' }] },
      run: () => new Promise(done => setTimeout(() => done({ status: null, signal: 'SIGINT' }), 40)),
    });
    await heavyRun(ctx, ['cargo', 'run', '-p', 'server'], f.deps);
    const end = readRuns(base).ends.values().next().value as RunEnd;
    expect(end.built).toBeUndefined();
    expect(lengthOf(end).ok).toBe(false);
  });

  test('頭の代入は子の env に移して受ける（guard の止めの訳を写して打っても落ちない。review-11 の指摘 2）', async () => {
    expect(splitAssigns(['CARGO_TARGET_DIR=/w/t', 'RUST_LOG=a=b', 'cargo', 'test', 'X=1'])).toEqual({ assigns: { CARGO_TARGET_DIR: '/w/t', RUST_LOG: 'a=b' }, argv: ['cargo', 'test', 'X=1'] });
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['CARGO_TARGET_DIR=/w/t', 'cargo', 'test'], f.deps)).toBe(0);
    expect(f.ran[0]?.argv).toEqual(['cargo', 'test']);
    expect(f.ran[0]?.env.CARGO_TARGET_DIR).toBe('/w/t');
  });

  test('2 人が同じ時に打つと、後の者は先の者の始めの行で数えて断られる（子が ps に出る前でも）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    let finish: () => void = () => undefined;
    const slow = fake(worktree, { self: 5001, run: async () => new Promise((done) => {
      finish = () => done({ status: 0, signal: null });
    }) });
    const second = fake(worktree, { self: 5002, alive: { 5001: 'Sun Dec 27 12:00:00 2026' } });
    const first = heavyRun(ctx, ['cargo', 'test'], slow.deps);
    expect(await heavyRun(ctx, ['cargo', 'test'], second.deps)).toBe(RUN_BUSY);
    finish();
    expect(await first).toBe(0);
  });

  test('終わりの行を書けなくても、子の終了コードを返す（review-5 の指摘 3）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    const { rmSync } = await import('node:fs');
    const f = fake(worktree, { run: () => {
      rmSync(join(base, RUNS_FILE));
      mkdirSync(join(base, RUNS_FILE));
      return Promise.resolve({ status: 0, signal: null });
    } });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(f.lines.join('\n')).toContain('終わりの行を書けなかった');
  });

  test('型は前置き（timeout・環境の値）を外した語の並び', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    expect(await heavyRun(ctx, ['timeout', '600', 'cargo', 'test'], fake(worktree).deps)).toBe(0);
    expect(readRuns(base).starts.at(-1)).toMatchObject({ shape: 'cargo test' });
  });

  test('子の終了コードをそのまま返し、signal で終われば終わりの行に名を書いて 128＋番号', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { run: () => Promise.resolve({ status: 3, signal: null }) }).deps)).toBe(3);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree, { run: () => Promise.resolve({ status: null, signal: 'SIGTERM' }) }).deps)).toBe(143);
    expect([...readRuns(base).ends.values()].map(e => [e.status, e.signal])).toEqual([[3, undefined], [null, 'SIGTERM']]);
  });
});

describe('記録の残し方と読み', () => {
  test('7 日より古い行は落とし、長さの覚え（0 で終えた回・長い回のいちばん新しい物）は残す。壊れた行は読み飛ばす', () => {
    const { base, worktree } = setup();
    const day = 24 * 60;
    seed(base, [
      startRow(worktree, { id: 'old-ok', at: at(9 * day) }),
      { type: 'end', id: 'old-ok', end: at(9 * day), seconds: 5, status: 0 },
      startRow(worktree, { id: 'older-ok', at: at(10 * day) }),
      { type: 'end', id: 'older-ok', end: at(10 * day), seconds: 6, status: 0 },
      startRow(worktree, { id: 'old-bad', at: at(8 * day) }),
      { type: 'end', id: 'old-bad', end: at(8 * day), seconds: 5, status: 1 },
      startRow(worktree, { id: 'new', at: at(1) }),
    ]);
    writeFileSync(join(base, RUNS_FILE), '{broken\n', { flag: 'a' });
    const kept = keptRuns(readRuns(base), new Date(NOW));
    expect(kept.starts.map(s => s.id)).toEqual(['old-ok', 'new']);
    expect([...kept.ends.keys()]).toEqual(['old-ok']);
    const gone = keptRuns(readRuns(base), new Date(NOW), () => false);
    expect(gone.starts.map(s => s.id)).toEqual(['new']);
  });

  test('roster heavy runs が Key ごとに、枠ごと・短い物の数と回を並べる', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps);
    seed(base, [startRow(worktree, { id: 's', at: at(3), kind: 'vitest', shape: 'vitest run', command: 'vitest run' }), { type: 'end', id: 's', end: at(3), seconds: 4, status: 0 }]);
    const lines = await heavyRuns(ctx, { key: 't-x7k2' }, { startedAt: () => undefined });
    expect(lines[0]).toBe(`t-x7k2（2 回。${SHORT_WINDOW_MINUTES} 分の内の短い物: 1 回／${SHORT_COUNT} 回まで）`);
    expect(lines[1]).toBe('  数: 割り当て 2026-12-27T12:00:00Z・cargo 1 回・短い物・vitest 1 回');
    expect(await heavyRuns(ctx, { slot: '2026-12-27T12:00:00Z', json: true })).toHaveLength(1);
    expect(await heavyRuns(ctx, { key: 'nobody' })).toEqual(['流した記録: 無し（60 分の内・nobody）']);
  });

  test('roster push の確かめの回（mode push。local-11）は、heavy runs に「push の確かめ」で並ぶが、短い物の数・長さの覚えには入らない', async () => {
    const { ctx, base, worktree } = setup();
    seed(base, [
      startRow(worktree, { id: 'p1', at: at(5), mode: 'push', print: fingerprint(worktree, worktree), load: 41.5 }),
      { type: 'end', id: 'p1', end: at(5), seconds: 3, status: 0 },
      startRow(worktree, { id: 'p2', at: at(4), mode: 'push', print: fingerprint(worktree, worktree) }),
      { type: 'end', id: 'p2', end: at(4), seconds: 2, status: 0 },
    ]);
    const lines = await heavyRuns(ctx, { key: 't-x7k2' }, { startedAt: () => undefined });
    expect(lines[0]).toBe(`t-x7k2（2 回（うち push の確かめ 2 回。流した数に写すのは残りの 0 回）。${SHORT_WINDOW_MINUTES} 分の内の短い物: 0 回／${SHORT_COUNT} 回まで）`);
    expect(lines[1]).toBe('  数: push の確かめ・cargo 2 回');
    expect(lines.join('\n')).toContain('push cargo load 41.5 3 秒・終了 0: cargo test');
    expect(lastLength(readRuns(base), { worktree, dir: '.', shape: 'cargo test', print: fingerprint(worktree, worktree) })).toBe('none');
    // 7 日を過ぎた push の回は、長さの覚えとしても残さない。
    const later = keptRuns(readRuns(base), new Date(NOW + 9 * 24 * 60 * 60_000));
    expect(later.starts.map(s => s.id)).toEqual([]);
    // 短い物として流す判じは、push の回の長さを使わない（初回として 77 で断る）。
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(RUN_NO_PERMIT);
  });
});

describe('素で打つ印（heavy permit --raw）', () => {
  test('2 つの印を並べて書き、前の形の行（印 1 つ・印無し）と同じに読む', async () => {
    const { ctx, base } = setup();
    const r = await permit(ctx, 't-x7k2', { raw: true, holdsPushes: true });
    expect(r.code).toBe(0);
    expect(r.lines[0]).toContain('素で打つ割り当て');
    const text = readFileSync(join(base, PERMITS_FILE), 'utf8');
    expect(text).toContain('| t-x7k2 | cargo test 2 回 | 素で打つ | push を待たせる');
    writeFileSync(join(base, PERMITS_FILE), `${text}- 2026-12-27T13:00:00Z 〜 2026-12-27T13:10:00Z | ai | t-b | build | 素で打つ\n- 2026-12-27T14:00:00Z 〜 2026-12-27T14:10:00Z | ai | t-c | e2e | push を待たせる\n`);
    expect(readPermits(base).permits.map(p => [p.key, p.what, p.raw, p.holdsPushes])).toEqual([
      ['t-x7k2', 'cargo test 2 回', true, true],
      ['t-b', 'build', true, undefined],
      ['t-c', 'e2e', undefined, true],
    ]);
  });
});

describe('線の値と protocol.md の字（持ち主は DevOps。替える時は同じ PR で）', () => {
  const protocol = readFileSync(join(import.meta.dirname, '..', '..', 'skill-sets', 'core', '.claude', 'skills', '_shared', 'protocol.md'), 'utf8');
  test.each([
    [`1 回が ${SHORT_SECONDS} 秒より短く終わる物`],
    [`${SHORT_WINDOW_MINUTES} 分の間に ${SHORT_COUNT} 回まで`],
    [`${SHORT_LOAD} 以上なら流さない`],
    [`${LOAD_LIMIT} 以上なら割り当てない・始めない`],
    [`同時に ${HAND_LIMIT} 本まで`],
    [`${BUSY_RECHECK_MS / 1000} 秒おきに数え直して ${BUSY_WAIT_MS / 60_000} 分まで待ち`],
    [`各回の前に load が ${LIGHT_LOAD} 未満か`],
    [`load が ${LIGHT_STOP_LOAD} を越えたら、**後から始まった割り当ての回を止め**`],
    [`1 回 ${LIGHT_RUN_SECONDS / 60} 分まで`],
  ])('protocol.md に「%s」がある', text => expect(protocol).toContain(text));
});

describe('CPU の割り当ての種と回数（t-mjns 段 2）', () => {
  /** 枠の始まり（setup の時計の今。permit は今から）。 */
  const SLOT = `${NOW.slice(0, 19)}Z`;
  /** この枠の内の回の始めの行（minutesAgo 分前。枠の始まりより前の時刻でも、slot で枠の回と読む）。 */
  const inSlot = (worktree: string, minutesAgo: number, over: Partial<RunStart> = {}): RunStart => startRow(worktree, { mode: 'permit', slot: SLOT, at: at(minutesAgo), ...over });

  test('runs を使い切ったら、ほかの同じ種が流れていても待たずに 76 で断る（短い物の線にも回さない）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-x7k2', { kind: ['cargo'], runs: '3' });
    seed(base, [inSlot(worktree, 50), inSlot(worktree, 40), inSlot(worktree, 35, { mode: 'raw' })]);
    let slept = 0;
    const f = fake(worktree, { procs: { self: 4242, startedAt: () => 'x', list: () => [{ pid: 9000, ppid: 1, args: 'cargo test -p other' }] }, sleep: () => {
      slept += 1;
      return Promise.resolve();
    } });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_SPENT);
    expect(slept).toBe(0);
    expect(f.lines.join('\n')).toContain('回数を使い切った（3/3。打ち直し・落ちた回も数える）');
    expect(f.lines.join('\n')).toContain('roster ask devops --heavy');
    expect(f.ran).toHaveLength(0);
  });

  test('per30 を使い切ったら 76 で断り、次に流せる時刻を出す（数が per30 を越えていても合う）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-x7k2', { per30: '2' });
    // 30 分の内に 3 回（前のバージョンで流れた回などで per30 を越えている）。次は 2 番目に古い回（20 分前）の 30 分後 = 10 分後。
    seed(base, [inSlot(worktree, 25), inSlot(worktree, 20), inSlot(worktree, 5), inSlot(worktree, 40)]);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_SPENT);
    const text = f.lines.join('\n');
    expect(text).toContain('30 分の回数を使い切った（3/2）');
    expect(text).toContain(`次に流せる時刻: ${new Date(Date.parse(NOW) + 10 * 60_000).toISOString().slice(0, 19)}Z`);
    expect(text).toContain('--queue --until');
  });

  test('per30 の次の時刻が枠の終わりより後なら、この枠ではもう流せないと出す', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-x7k2', { per30: '1' });
    seed(base, [inSlot(worktree, 0)]);
    const f = fake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('割り当ての終わり（');
  });

  test('残りが在れば枠の内として流す。撮りの行と、ほかの Key・ほかの枠の回は数えない', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-x7k2', { runs: '2', per30: '2' });
    seed(base, [
      inSlot(worktree, 5),
      { ...inSlot(worktree, 4), kind: 'shot' } as unknown as RunStart,
      inSlot(worktree, 3, { key: 't-other' }),
      inSlot(worktree, 2, { slot: '2026-12-27T11:00:00Z' }),
    ]);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(0);
    expect(readRuns(base).starts.at(-1)).toMatchObject({ mode: 'permit', slot: SLOT });
    // 2 回目で runs を使い切る。
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(RUN_SPENT);
    expect((await heavyRuns(ctx, { key: 't-x7k2' })).join('\n')).toContain(`割り当て ${SLOT}: 2 度の内 2・30 分の内 2/2`);
  });

  test('種の合わない命令は、枠が無いものとして短い物の線で判じる（通れば短い物として流し、枠の回数に入れない）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-x7k2', { kind: ['vitest'], runs: '1' });
    const print = fingerprint(worktree, worktree);
    seed(base, [startRow(worktree, { id: 'a', print }), { type: 'end', id: 'a', end: at(9), seconds: 12, status: 0 }]);
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(0);
    expect(readRuns(base).starts.at(-1)).toMatchObject({ mode: 'short' });
    expect(readRuns(base).starts.at(-1)?.slot).toBeUndefined();
  });

  test('種が合わず短い物の線にも当たらなければ 76。load だけの越えなら 75（待てば流れる。review-17 の提案 1）', async () => {
    const { fingerprint } = await import('../src/heavy-runs.ts');
    const a = setup();
    await permit(a.ctx, 't-x7k2', { kind: ['vitest'] });
    const none = fake(a.worktree);
    expect(await heavyRun(a.ctx, ['cargo', 'test'], none.deps)).toBe(RUN_SPENT);
    expect(none.lines.join('\n')).toContain('は種 vitest だけで（この命令は cargo）、割り当てが無いものとして短い物の線で見ても流せません');
    const b = setup();
    await permit(b.ctx, 't-x7k2', { kind: ['vitest'] });
    const print = fingerprint(b.worktree, b.worktree);
    seed(b.base, [startRow(b.worktree, { id: 'a', print }), { type: 'end', id: 'a', end: at(9), seconds: 12, status: 0 }]);
    const loaded = fake(b.worktree, { load: () => SHORT_LOAD });
    expect(await heavyRun(b.ctx, ['cargo', 'test'], loaded.deps)).toBe(RUN_BUSY);
    expect(loaded.lines.join('\n')).toContain('--load --until');
  });

  test('欄の無い枠は、前のとおり回数でも種でも断らない', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx);
    seed(base, Array.from({ length: 20 }, (_, i) => inSlot(worktree, 1 + i, { kind: 'vitest' })));
    expect(await heavyRun(ctx, ['cargo', 'test'], fake(worktree).deps)).toBe(0);
  });
});

describe('前の割り当てが、いつまでを過ぎても空いていない間（AI-130 の段 7）', () => {
  /** t-aaaa の 11:30〜12:00 の割り当てと、t-x7k2 の 12:00〜12:30 の先の割り当てを置き、t-aaaa の割り当ての内の回（pid 7001 の heavy run）を 11:50 に始めておく。 */
  async function handover(end?: RunEnd) {
    const s = setup();
    clock.now = new Date(Date.parse(NOW) - 30 * 60_000);
    expect((await permit(s.ctx, 't-aaaa')).code).toBe(0);
    expect((await permit(s.ctx, 't-x7k2', { start: '2026-12-27T12:00:00Z' })).code).toBe(0);
    seed(s.base, [startRow(s.worktree, { id: 'before', key: 't-aaaa', at: at(10), pid: 7001, started: 'S1', mode: 'permit', slot: '2026-12-27T11:30:00Z' }), ...(end === undefined ? [] : [end])]);
    clock.now = new Date(NOW);
    return s;
  }

  test('前の割り当ての内の回が流れている間は、自分の割り当ての回を始めずに 30 秒おきに見直して待ち、空かなければ 75 で断る', async () => {
    const { ctx, worktree } = await handover();
    const f = fake(worktree, { alive: { 7001: 'S1' } });
    expect(await heavyRun(ctx, ['npx', 'vitest', 'run'], f.deps)).toBe(RUN_BUSY);
    expect(f.ran).toEqual([]);
    const out = f.lines.join('\n');
    expect(out).toContain('前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）ので、30 秒おきに見直して待つ');
    expect(out).toContain('t-aaaa の「cargo test 2 回」（2026-12-27T11:30:00Z 〜 2026-12-27T12:00:00Z。内の回が流れている。遅くても 2026-12-27T12:50:00Z に空く）');
    expect(clock.now.getTime() - Date.parse(NOW)).toBeGreaterThanOrEqual(BUSY_WAIT_MS);
  });

  test('前の割り当ての内の回が終わっていれば（か、流した heavy run が居なければ）、待たずに流す', async () => {
    const done = await handover({ type: 'end', id: 'before', end: at(1), seconds: 540, status: 0 });
    const f = fake(done.worktree, { alive: { 7001: 'S1' } });
    expect(await heavyRun(done.ctx, ['npx', 'vitest', 'run'], f.deps)).toBe(0);
    expect(f.ran).toHaveLength(1);
    const gone = await handover();
    const g = fake(gone.worktree);
    expect(await heavyRun(gone.ctx, ['npx', 'vitest', 'run'], g.deps)).toBe(0);
    expect(g.ran).toHaveLength(1);
  });

  test('割り当ての外の命令は、前の割り当てが空いていなくても、今までどおり短い物の線で判じる（待たせるのは、次の割り当ての内の回だけ）', async () => {
    const { ctx, worktree } = await handover();
    const other = { ...ctx, env: { ROSTER_KEY: 't-cccc', ROSTER_ROLE: 'software-engineer' } } as unknown as Context;
    const f = fake(worktree, { alive: { 7001: 'S1' }, self: 4243 });
    expect(await heavyRun(other, ['npx', 'vitest', 'run'], f.deps)).toBe(RUN_NO_PERMIT);
    expect(f.lines.join('\n')).not.toContain('前の割り当てが');
    expect(clock.now.getTime()).toBe(Date.parse(NOW));
  });
});

describe('名指しの割り当ての内の回（local-91 の C）', () => {
  // 手の道の命令は名指しを断るので、記録の口（サービスの道の写しと同じ行）で置く。
  const pairPermit = (ctx: Context, key: string, start?: string) => givePermit(permitsDir(ctx), { project: 'ai', key, what: 'cargo test 2 回', minutes: 30, kinds: ['cargo'], pair: true, ...(start === undefined ? {} : { start: Date.parse(start) }) }, ctx.now, undefined, () => 3);
  const MINE = `${new Date(Date.parse(NOW) + 1000).toISOString().slice(0, 19)}Z`;
  function groupFake(worktree: string, over: Parameters<typeof fake>[1] = {}) {
    const limits: number[] = [];
    const f = fake(worktree, {
      lightFs: realLightFs({ CARGO_HOME: join(dirname(worktree), 'cargo-home') }),
      runGroup: (_argv, _env, control) => {
        limits.push(control.limitMs);
        return Promise.resolve({ status: 0, signal: null, stuck: [] });
      },
      ...over,
    });
    return { ...f, limits };
  }
  const starts = (base: string): RunStart[] => readRuns(base).starts;

  test('軽い割り当てと重なる間は軽い形だけを流し、1 回 10 分（止まりきる猶予を足した上限を始めの行に残す）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, 't-y', { light: true, kind: ['cargo'] });
    pairPermit(ctx, 't-x7k2', MINE);
    clock.now = new Date(Date.parse(NOW) + 2000);
    const f = groupFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'build', '--release'], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('名指しの割り当てで、重なる相手の割り当てが始まっている間は軽い形だけ');
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(f.limits).toEqual([PAIR_RUN_MINUTES * 60 * 1000]);
    expect(starts(base)[0]).toMatchObject({ mode: 'permit', slot: MINE, shaped: true, cap: PAIR_RUN_MINUTES * 60 + STOP_GRACE_SECONDS });
    expect(starts(base)[0]?.light).toBeUndefined();
  });

  test('重ならない間は軽い形の外も流せ、後に重なる相手の始まりまでに上限を切る。1 分に満たなければ 76 で断る', async () => {
    const { ctx, base, worktree } = setup();
    pairPermit(ctx, 't-x7k2');
    const later = `${new Date(Date.parse(NOW) + 10 * 60_000).toISOString().slice(0, 19)}Z`;
    // 名指しの行に重なる軽い割り当ては、サービスの道でだけ置ける（手の道は名指しの行の上に重ねない。local-102）。サービスの写しと同じ行を書く。
    const until = `${new Date(Date.parse(NOW) + 40 * 60_000).toISOString().slice(0, 19)}Z`;
    appendFileSync(join(permitsDir(ctx), PERMITS_FILE), `- ${later} 〜 ${until} | ai | t-y | cargo test 2 回 | 軽い | kind=cargo\n`);
    const f = groupFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'build', '--release'], f.deps)).toBe(0);
    expect(starts(base)[0]).toMatchObject({ cap: 600 - STOP_GRACE_SECONDS });
    expect(starts(base)[0]?.shaped).toBeUndefined();
    expect(f.limits).toEqual([(600 - 2 * STOP_GRACE_SECONDS) * 1000]);
    clock.now = new Date(Date.parse(later) - (60 + STOP_GRACE_SECONDS - 1) * 1000);
    expect(await heavyRun(ctx, ['cargo', 'build', '--release'], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('1 分の内に始まります');
    // 軽い形の回は、相手の始まりで切らない（重なってからも流せる形）。
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(starts(base).at(-1)?.cap).toBeUndefined();
  });

  test('相手の無い名指しの割り当ては、名指しの無い割り当てと同じに流す（上限を決めず group でも起こさない）', async () => {
    const { ctx, base, worktree } = setup();
    pairPermit(ctx, 't-x7k2');
    const f = groupFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'build', '--release'], f.deps)).toBe(0);
    expect(f.limits).toEqual([]);
    expect(f.ran).toHaveLength(1);
    expect(starts(base)[0]?.cap).toBeUndefined();
  });
});

describe('軽い割り当ての内の回（local-5）', () => {
  const PARTNER = `${NOW.slice(0, 19)}Z`;
  const MINE = `${new Date(Date.parse(NOW) + 1000).toISOString().slice(0, 19)}Z`;
  /** 相手（t-y）の軽い割り当てを今から、自分（t-x7k2）の軽い割り当てを 1 秒後から置き、時計を 2 秒進める（重なる。自分が後の割り当て）。 */
  async function pair(ctx: Context, kind = ['cargo']) {
    await permit(ctx, 't-y', { light: true, kind });
    await permit(ctx, 't-x7k2', { light: true, kind, start: MINE });
    clock.now = new Date(Date.parse(NOW) + 2000);
  }
  /** 本物の file の口（cargo の家は一時の folder にする。手元の ~/.cargo の設定を読まない）と、group の替え（ran に残す）。 */
  function lightFake(worktree: string, over: Parameters<typeof fake>[1] = {}, group: Partial<{ stopped: string, stuck: StuckProc[], checks: number, state: { running: boolean } }> = {}) {
    const grouped: string[][] = [];
    const f = fake(worktree, {
      lightFs: realLightFs({ CARGO_HOME: join(dirname(worktree), 'cargo-home') }),
      runGroup: (argv, _env, control) => {
        grouped.push(argv);
        if (group.state !== undefined) group.state.running = true;
        let stopped: string | undefined;
        for (let k = 0; k < (group.checks ?? 0) && stopped === undefined; k++) stopped = control.check();
        return Promise.resolve({ status: stopped === undefined && group.stopped === undefined ? 0 : null, signal: stopped === undefined && group.stopped === undefined ? null : 'SIGTERM', ...(stopped ?? group.stopped) === undefined ? {} : { stopped: stopped ?? group.stopped }, stuck: group.stuck ?? [] });
      },
      ...over,
    });
    return { ...f, grouped };
  }
  const starts = (base: string): RunStart[] => readRuns(base).starts;

  test('軽い割り当ての内の回は process group で流し、始めの行に light と cargo の出力先を残す（deps.run は使わない）', async () => {
    const { ctx, base, worktree } = setup();
    await pair(ctx);
    const f = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(f.grouped).toHaveLength(1);
    expect(f.ran).toHaveLength(0);
    expect(starts(base)[0]).toMatchObject({ light: true, target: join(worktree, 'target'), slot: MINE, mode: 'permit' });
  });

  test('軽い割り当てで受けない形（clippy・release の build・並べの数の無い vitest）は 76 で断り、重い割り当ての頼み方を出す', async () => {
    const { ctx, worktree } = setup();
    await pair(ctx, ['cargo', 'vitest']);
    const f = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'clippy'], f.deps)).toBe(RUN_SPENT);
    expect(await heavyRun(ctx, ['cargo', 'build', '--release'], f.deps)).toBe(RUN_SPENT);
    expect(await heavyRun(ctx, ['cargo', 'test', '--release'], f.deps)).toBe(RUN_SPENT);
    expect(await heavyRun(ctx, ['npx', 'vitest', 'run'], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('軽い割り当てで、この形は流せません');
    expect(f.grouped).toHaveLength(0);
  });

  test('cargo の並べの数（-j・--jobs）は 4 まで。前置きの env・代入と sh -c の中は断る（頭の代入は heavy run の前に書く）', async () => {
    const { ctx, worktree } = setup();
    await pair(ctx);
    const f = lightFake(worktree);
    for (const cmd of [['cargo', 'test', '--jobs=8'], ['cargo', 'test', '-j8'], ['cargo', 'test', '-j', '5'], ['env', 'CARGO_TARGET_DIR=/shared/t', 'cargo', 'test'], ['sh', '-c', 'CARGO_TARGET_DIR=/shared/t cargo test']]) {
      expect(await heavyRun(ctx, cmd, f.deps)).toBe(RUN_SPENT);
    }
    expect(f.lines.join('\n')).toContain('-j・--jobs');
    expect(f.lines.join('\n')).toContain('前置きで env か process の組を替える形');
    expect(f.lines.join('\n')).toContain('sh -c の中の命令を受けません');
    expect(await heavyRun(ctx, ['cargo', 'test', '-j4'], f.deps)).toBe(0);
  });

  test('重なる間は、load が 50 以上でも即座に断らず 20 未満まで待つ（50 から 19 へ下がれば流す・下がらなければ 10 分で 75）', async () => {
    const { ctx, worktree } = setup();
    await pair(ctx);
    let calls = 0;
    const f = lightFake(worktree, { load: () => (calls += 1) <= 1 ? 55 : 19 });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    const g = lightFake(worktree, { load: () => 55 });
    expect(await heavyRun(ctx, ['cargo', 'test'], g.deps)).toBe(RUN_BUSY);
    expect(g.lines.join('\n')).toContain('軽い割り当てを重ねる間の線（20）以上');
  });

  test('相手の枠の回（終わった回も）と同じ worktree か同じ出力先なら 76 で断る。別の worktree・別の出力先なら流す', async () => {
    const { ctx, base, worktree } = setup();
    await pair(ctx);
    seed(base, [startRow(worktree, { key: 't-y', mode: 'permit', slot: PARTNER, light: true, id: 'p1' }), { type: 'end', id: 'p1', end: at(1), seconds: 5, status: 0 }]);
    const f = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('同じ worktree');
  });

  test('別の worktree でも、相手の枠の回と同じ cargo の出力先（.. を含む path も実体で照らす）なら 76 で断る。違う出力先なら流す', async () => {
    const { ctx, base, worktree } = setup();
    await pair(ctx);
    const root = dirname(worktree);
    seed(base, [startRow(join(root, 'wt2'), { key: 't-y', mode: 'permit', slot: PARTNER, light: true, target: join(root, 'shared'), id: 'p2' }), { type: 'end', id: 'p2', end: at(1), seconds: 5, status: 0 }]);
    const f = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test', '--target-dir', join(root, 'wt3', '..', 'shared')], f.deps)).toBe(RUN_SPENT);
    expect(f.lines.join('\n')).toContain('cargo の出力先');
    const g = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test', '--target-dir', join(root, 'mine')], g.deps)).toBe(0);
    expect(starts(base).at(-1)).toMatchObject({ target: join(root, 'mine') });
  });

  test(`重なる間は load が ${'20'} 以上なら 30 秒おきに見直して待ち、下がれば流す`, async () => {
    const { ctx, worktree } = setup();
    await pair(ctx);
    let calls = 0;
    const f = lightFake(worktree, { load: () => (calls += 1) <= 2 ? 25 : 10 });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(f.lines.join('\n')).toContain('軽い割り当てが重なっていて load が線（20）以上');
    expect(f.grouped).toHaveLength(1);
  });

  test('相手の枠の流れている回 1 つと、その子孫の ps は本数に数えない。無関係の ps の根は数える', async () => {
    const { ctx, base, worktree } = setup();
    await pair(ctx);
    seed(base, [startRow(join(dirname(worktree), 'wt2'), { key: 't-y', mode: 'permit', slot: PARTNER, light: true, pid: 7000, started: 'S', at: at(0) })]);
    const tree = [{ pid: 7000, ppid: 1, args: 'node roster heavy run -- cargo test' }, { pid: 7001, ppid: 7000, args: 'cargo test -p y' }];
    const f = lightFake(worktree, { procs: { self: 4242, startedAt: pid => pid === 7000 ? 'S' : 'x', list: () => tree } });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    let slept = 0;
    const g = lightFake(worktree, { procs: { self: 4242, startedAt: pid => pid === 7000 ? 'S' : 'x', list: () => [...tree, { pid: 9000, ppid: 1, args: 'cargo test -p other' }] }, sleep: (ms) => {
      slept += 1;
      clock.now = new Date(clock.now.getTime() + ms);
      return Promise.resolve();
    } });
    expect(await heavyRun(ctx, ['cargo', 'test'], g.deps)).toBe(RUN_BUSY);
    expect(slept).toBeGreaterThan(0);
  });

  test('軽い割り当てが 2 つ重なっている間は、割り当ての外の短い物を 75 で断る', async () => {
    const { ctx, base, worktree } = setup({ ROSTER_KEY: 't-z', ROSTER_ROLE: 'software-engineer' });
    await pair(ctx);
    seed(base, [startRow(worktree, { key: 't-z' }), { type: 'end', id: 'x', end: at(9), seconds: 3, status: 0 }]);
    const f = lightFake(worktree);
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_BUSY);
    expect(f.lines.join('\n')).toContain('軽い割り当てが 2 つ重なっている間');
  });

  test('後から始まった枠は、流す間に load が 40 を越えたら止め、知らせ方を出す。先の枠は止めない', async () => {
    const { ctx, worktree } = setup();
    await pair(ctx);
    // 流し始めるまでは load 10、group で流し始めた後は 45。
    const state = { running: false };
    const load = (): number => state.running ? 45 : 10;
    const f = lightFake(worktree, { load }, { checks: 1, state });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(128 + 15);
    expect(f.lines.join('\n')).toContain('後から始まったこの割り当てを止めた。知らせてください: roster ask devops --what');
    expect(f.lines.join('\n')).toContain(`受けた割り当ての始まり: ${MINE}`);
    const { ctx: ctx2, worktree: wt2 } = setup({ ROSTER_KEY: 't-y', ROSTER_ROLE: 'software-engineer' });
    await pair(ctx2);
    const state2 = { running: false };
    const g = lightFake(wt2, { load: () => state2.running ? 45 : 10 }, { checks: 3, state: state2 });
    expect(await heavyRun(ctx2, ['cargo', 'test'], g.deps)).toBe(0);
    expect(g.lines.join('\n')).not.toContain('止めた');
  });

  test('止めきれなかった process が残れば 1 で終わり、終わりの行に残し、居る間は流れている回に数える', async () => {
    const { ctx, base, worktree } = setup();
    await pair(ctx);
    const f = lightFake(worktree, {}, { stopped: '5 分を越えた', stuck: [{ pid: 8100, started: 'K' }] });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_REFUSED);
    expect(f.lines.join('\n')).toContain('止めきれない process が残っています（pid 8100）');
    expect(readRuns(base).ends.get(starts(base)[0]?.id ?? '')).toMatchObject({ stopped: '5 分を越えた', stuck: [{ pid: 8100, started: 'K' }] });
    const g = lightFake(worktree, { procs: { self: 4242, startedAt: pid => pid === 8100 ? 'K' : 'x', list: () => [{ pid: 8100, ppid: 1, args: 'cargo-test-bin' }] }, sleep: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
      return Promise.resolve();
    } });
    expect(await heavyRun(ctx, ['cargo', 'test'], g.deps)).toBe(RUN_BUSY);
  });

  test('確かめられない group は pid でなく group の番号で案内し、heavy runs の字と次の回の判じは group の照会で揃う', async () => {
    const { ctx, worktree } = setup();
    await pair(ctx);
    const f = lightFake(worktree, {}, { stopped: '5 分を越えた', stuck: [{ pid: 8200, group: true }] });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_REFUSED);
    expect(f.lines.join('\n')).toContain('group 8200（中を確かめられない）');
    expect(f.lines.join('\n')).toContain('ps -A -o pid,pgid,command');
    expect(f.lines.join('\n')).not.toContain('kill 8200');
    // 子だけが残る間は、heavy runs も次の回も残りと読み、group が空けば両方とも残りと読まない。
    let members: number[] | undefined = [8201];
    const procs = { self: 4242, startedAt: () => 'x', list: () => [], group: () => members };
    expect((await heavyRuns(ctx, { key: 't-x7k2' }, procs)).join('\n')).toContain('止めきれない');
    const g = lightFake(worktree, { procs, sleep: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
      return Promise.resolve();
    } });
    expect(await heavyRun(ctx, ['cargo', 'test'], g.deps)).toBe(RUN_BUSY);
    members = undefined;
    expect((await heavyRuns(ctx, { key: 't-x7k2' }, procs)).join('\n')).toContain('止めきれない');
    members = [];
    expect((await heavyRuns(ctx, { key: 't-x7k2' }, procs)).join('\n')).not.toContain('止めきれない');
    const h = lightFake(worktree, { procs });
    expect(await heavyRun(ctx, ['cargo', 'test'], h.deps)).toBe(0);
  });
});

describe('process の照会は、記録の鍵を取る前に済ませる（AI-130 の段 7）', () => {
  test('heavy run の判じは、鍵の中で process を照会しない（控えた口を使う）', async () => {
    const { ctx, base, worktree } = setup();
    expect((await permit(ctx)).code).toBe(0);
    seed(base, [startRow(worktree, { id: 'other', key: 't-aaaa', kind: 'vitest', at: at(1), pid: 7001, started: 'S1' })]);
    const locked = (): boolean => existsSync(join(base, RUNS_LOCK));
    const asked: { what: string, locked: boolean }[] = [];
    let alive = true;
    const f = fake(worktree, { procs: {
      self: 4242,
      list: () => {
        asked.push({ what: 'list', locked: locked() });
        return [];
      },
      startedAt: (pid) => {
        asked.push({ what: `startedAt ${pid}`, locked: locked() });
        return pid === 4242 ? 'S0' : pid === 7001 && alive ? 'S1' : undefined;
      },
    }, sleep: (ms) => {
      clock.now = new Date(clock.now.getTime() + ms);
      alive = false;
      return Promise.resolve();
    } });
    // ほかの vitest（pid 7001）が流れている間は待ち、見直しで控え直して、居なくなったのを見て流す。
    expect(await heavyRun(ctx, ['npx', 'vitest', 'run'], f.deps)).toBe(0);
    expect(f.ran).toHaveLength(1);
    expect(asked.some(a => a.what === 'startedAt 7001')).toBe(true);
    expect(asked.filter(a => a.locked)).toEqual([]);
  });

  test('控えた口は、控えた時の答えを返し、控えに無い pid は聞かれた時に照会する', () => {
    const { base, worktree } = setup();
    seed(base, [
      startRow(worktree, { id: 'live', pid: 7001, started: 'S1', at: at(1) }),
      startRow(worktree, { id: 'done', pid: 7002, started: 'S2', at: at(2) }),
      { type: 'end', id: 'done', end: at(1), seconds: 5, status: 0 },
      startRow(worktree, { id: 'raw', pid: 7003, mode: 'raw', at: at(1) }),
      startRow(worktree, { id: 'old', pid: 7004, started: 'S4', at: at(200) }),
    ]);
    const calls: number[] = [];
    let now: Record<number, string> = { 7001: 'S1', 7002: 'S2', 7003: 'S3', 7004: 'S4', 9000: 'S9' };
    const snap = snapProcs({ self: 4242, list: () => [{ pid: 1, ppid: 0, args: 'x' }], startedAt: (pid: number) => {
      calls.push(pid);
      return now[pid];
    } }, peekRuns(base), new Date(NOW), [4242]);
    // 控えるのは、流れているかを聞かれうる回（終わりの行が無く、raw でなく、90 分の内）の pid と、名指した pid だけ。
    expect(calls.sort()).toEqual([4242, 7001]);
    now = {};
    expect(snap.startedAt(7001)).toBe('S1');
    expect(snap.startedAt(4242)).toBeUndefined();
    expect(snap.list()).toEqual([{ pid: 1, ppid: 0, args: 'x' }]);
    expect(snap.self).toBe(4242);
    // 控えに無い pid（控えた後に書き足された回）は、その場で照会する。
    now = { 9000: 'S9' };
    expect(snap.startedAt(9000)).toBe('S9');
    // 記録が読めない時（undefined）は、ps の写しと名指した pid だけを控える。
    expect(snapProcs({ startedAt: (pid: number) => `S${pid}` }, undefined, new Date(NOW), [5]).startedAt(5)).toBe('S5');
  });
});

describe('playwright は Chrome を起こすほかの物を待つ（撮りの回・roster chrome start の Chrome。local-102）', () => {
  test('流れている撮りの回が在れば、playwright は待ち、空かなければ断る。cargo は撮りを見ない', async () => {
    const { ctx, base, worktree } = setup();
    expect((await permit(ctx)).code).toBe(0);
    seed(base, [startRow(worktree, { id: 's1', key: 't-y', kind: 'shot', command: 'roster chrome run http://127.0.0.1:8801/', shape: 'chrome 8801', at: new Date(NOW).toISOString(), pid: 900, started: 'S' })]);
    const f = fake(worktree, { alive: { 900: 'S' } });
    expect(await heavyRun(ctx, ['npx', 'playwright', 'test', '--workers=1'], f.deps)).toBe(RUN_BUSY);
    const said = f.lines.join('\n');
    expect(said).toContain('Chrome を起こすほかの物が動いている');
    expect(said).toContain('t-y の撮り roster chrome run http://127.0.0.1:8801/');
    expect(f.ran).toHaveLength(0);
    const g = fake(worktree, { alive: { 900: 'S' } });
    expect(await heavyRun(ctx, ['cargo', 'test'], g.deps)).toBe(0);
  });

  test('roster chrome start の Chrome が動いていれば、playwright は待ち、止め忘れの止め方を出す。止まれば流す', async () => {
    const { ctx, worktree } = setup();
    expect((await permit(ctx)).code).toBe(0);
    const live = [['pid 5（t-z・2026-12-23T14:00:00Z に起こした）']];
    const f = fake(worktree, { chromes: () => live.shift() ?? [] });
    expect(await heavyRun(ctx, ['npx', 'playwright', 'test', '--workers=1'], f.deps)).toBe(0);
    const said = f.lines.join('\n');
    expect(said).toContain('roster chrome start の Chrome: pid 5（t-z');
    expect(said).toContain('roster chrome list で見て roster chrome stop <pid> で止める');
    expect(f.ran).toHaveLength(1);
  });
});

describe('手の道: 前の名指しの割り当ての軽い形の外の回で、次の軽い割り当ての回を待たせる（local-91 の残り (c)）', () => {
  const MIN = 60_000;
  const T0 = Date.parse(NOW);
  function lay(shaped: boolean) {
    const s = setup();
    // 名指しの割り当て（サービスの道から残った行の形。手の道の命令は名指しを断るので、記録の口で置く）と、その後ろに続く軽い割り当て。
    givePermit(permitsDir(s.ctx), { project: 'ai', key: 't-aaaa', what: 'a', minutes: 10, kinds: ['cargo'], pair: true, start: T0 }, () => new Date(T0), undefined, () => 3);
    givePermit(permitsDir(s.ctx), { project: 'ai', key: 't-x7k2', what: 'x', minutes: 20, kinds: ['cargo'], light: true, start: T0 + 10 * MIN }, () => new Date(T0), undefined, () => 3);
    // 名指しの割り当ての内で、軽い形の外（shaped でない）か軽い形の回が、いつまでを過ぎても流れている。
    seed(s.base, [startRow('/other', { id: 'a1', key: 't-aaaa', kind: 'vitest', command: 'npx vitest run', shape: 'vitest run', mode: 'permit', slot: new Date(T0).toISOString().slice(0, 19) + 'Z', at: new Date(T0 + MIN).toISOString(), pid: 900, started: 'S', ...(shaped ? { shaped: true } : {}) })]);
    s.clock.now = new Date(T0 + 10 * MIN + 1000);
    return s;
  }

  test('軽い形の外の回が流れていれば、軽い割り当ての回を始めずに待つ', async () => {
    const { ctx, worktree } = lay(false);
    const f = fake(worktree, { alive: { 900: 'S' }, runGroup: () => Promise.resolve({ status: 0, signal: null, stuck: [] }) });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(RUN_BUSY);
    expect(f.lines.join('\n')).toContain('前の割り当てが、いつまでを過ぎても空いていない');
    expect(f.ran).toHaveLength(0);
  });

  test('流れているのが軽い形の回なら、重ねてよい相手として待たない', async () => {
    const { ctx, worktree } = lay(true);
    const f = fake(worktree, { alive: { 900: 'S' }, runGroup: () => Promise.resolve({ status: 0, signal: null, stuck: [] }) });
    expect(await heavyRun(ctx, ['cargo', 'test'], f.deps)).toBe(0);
    expect(f.lines.join('\n')).not.toContain('前の割り当てが');
  });
});
