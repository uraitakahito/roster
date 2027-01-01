// guard が素で打った重い命令を止める（heavy-guard.ts。t-mjns の段 1 の PR 3）。割り当ての記録と流した記録は、試験ごとの一時の folder に閉じる。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyPermit } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { heavyAll, heavyGuard, heavyIn, worktreeOf } from '../src/heavy-guard.ts';
import { RUNS_FILE } from '../src/heavy-runs.ts';

const NOW = '2026-12-30T12:00:00.000Z';

/** 一時の folder に、状態の folder と git の根（.git）を持つ worktree を作る。 */
function setup(env: Record<string, string> = { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' }) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-guard-')));
  const base = join(root, 'state');
  mkdirSync(join(base, 'project'), { recursive: true });
  const worktree = join(root, 'wt');
  mkdirSync(join(worktree, '.git'), { recursive: true });
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: join(base, 'project') }, env, project: join(root, 'ai'), now: () => new Date(NOW) } as unknown as Context;
  return { ctx, base, worktree };
}

const permit = (ctx: Context, raw: boolean) => heavyPermit({ ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } }, 't-x7k2', { what: 'cargo test', minutes: 30, ...(raw ? { raw: true } : {}) }, () => 3);

describe('heavyGuard', () => {
  test.each([
    'cargo test -p x',
    'cd cli && npx vitest run test/a.test.ts',
    'timeout 600 cargo build --release',
    'sh -c "cargo clippy --all-targets"',
    'pnpm test',
    'docker build -t x .',
    'wasm-pack build',
    'docker compose build',
    'docker compose up --build',
    'docker image build .',
    'maturin develop',
    'trunk build --release',
  ])('素の %s を止め、roster heavy run を勧める', async (command) => {
    const { ctx, worktree } = setup();
    const verdict = await heavyGuard(ctx, command, worktree);
    expect(verdict?.allow).toBe(false);
    expect(verdict !== undefined && !verdict.allow ? verdict.reason : '').toContain('roster heavy run -- ');
  });

  test.each([
    'roster heavy run -- cargo test',
    'roster push',
    'echo cargo test',
    'cargo fmt --check',
    'rg vitest src',
    'ssh box "cargo build --release"',
    'git status',
  ])('%s は通す（ほかの決まりへ続ける）', async (command) => {
    const { ctx, worktree } = setup();
    expect(await heavyGuard(ctx, command, worktree)).toBeUndefined();
  });

  test('止めの訳の打ち方: 頭の代入は roster heavy run の前に、前置きは外し、前の命令が在れば同じ folder で打つと添える（review-11 の指摘 2）', async () => {
    const { ctx, worktree } = setup();
    const reasonOf = async (command: string): Promise<string> => {
      const v = await heavyGuard(ctx, command, worktree);
      return v !== undefined && !v.allow ? v.reason : '';
    };
    expect(await reasonOf('CARGO_TARGET_DIR=/w/target-shared cargo test -p x')).toContain('CARGO_TARGET_DIR=/w/target-shared roster heavy run -- cargo test -p x で打って');
    expect(await reasonOf('timeout 600 cargo build')).toContain('、roster heavy run -- cargo build で打って');
    expect(await reasonOf('cd cli && npx vitest run')).toContain('同じ folder で');
    expect(await reasonOf('cargo test')).not.toContain('同じ folder で');
  });

  test.each([
    'trunk serve',
    'cd web && trunk serve --open',
    'sh -c "trunk --config Trunk.toml serve"',
    'trunk -C Trunk.toml serve',
    'trunk --log info serve',
    'cargo test && trunk serve',
  ])('素の %s を止め、trunk build を heavy run で流して dist を別の静かな server で見る訳を出す（local-5）', async (command) => {
    const { ctx, worktree } = setup();
    const verdict = await heavyGuard(ctx, command, worktree);
    const reason = verdict !== undefined && !verdict.allow ? verdict.reason : '';
    expect(reason).toContain('CPU の割り当ての内で trunk build を roster heavy run で流し、出来た dist を別の静かな server で見て');
    expect(reason).toContain('serve が要るなら roster ask devops で割り当てを頼んで');
    expect(reason).not.toContain('roster heavy run -- trunk serve');
  });

  test('素で打つ印の割り当ての内なら trunk serve も種 cargo で通し、mode raw の行を書く（serve の割り当ては DevOps が置く。local-5）', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, true);
    expect(await heavyGuard(ctx, 'trunk serve', worktree)).toBeUndefined();
    const rows = readFileSync(join(base, RUNS_FILE), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { kind: string, mode: string, shape: string });
    expect(rows.at(-1)).toMatchObject({ kind: 'cargo', mode: 'raw', shape: 'trunk serve' });
  });

  test('Key の無い terminal（TPM メンバー・HUMAN）は止めない', async () => {
    const { ctx, worktree } = setup({ ROSTER_ROLE: 'tpm' });
    expect(await heavyGuard(ctx, 'cargo test', worktree)).toBeUndefined();
  });

  test('ROSTER_RAW=1 でも外れない。印の無い枠でも止める', async () => {
    const { ctx, worktree } = setup({ ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer', ROSTER_RAW: '1' });
    await permit(ctx, false);
    expect((await heavyGuard(ctx, 'cargo test', worktree))?.allow).toBe(false);
  });

  test('自分の始まった枠に「素で打つ」印が在れば通し、記録に mode raw の行を書く', async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, true);
    expect(await heavyGuard(ctx, 'cargo test -p x', worktree)).toBeUndefined();
    const row = JSON.parse(readFileSync(join(base, RUNS_FILE), 'utf8').trim()) as Record<string, unknown>;
    expect(row).toMatchObject({ type: 'start', key: 't-x7k2', kind: 'cargo', mode: 'raw', shape: 'cargo test -p x', slot: '2026-12-30T12:00:00Z' });
  });

  test('設定に並べた script は、script らしい命令の時だけ設定を読んで止める', async () => {
    const { ctx, worktree } = setup();
    mkdirSync(join(worktree, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(worktree, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ heavy: { scripts: ['ci/gen.sh'] } }));
    expect((await heavyGuard(ctx, './ci/gen.sh', worktree))?.allow).toBe(false);
    expect((await heavyGuard(ctx, 'bash ci/gen.sh', join(worktree)))?.allow).toBe(false);
    expect(await heavyGuard(ctx, 'sh ci/other.sh', worktree)).toBeUndefined();
    let read = 0;
    expect(heavyIn('git log', worktree, () => {
      read += 1;
      return [];
    })).toBeUndefined();
    expect(read).toBe(0);
  });
});

describe('worktreeOf', () => {
  test('.git の在る folder まで上へ辿る（無ければ打った folder）', () => {
    const { worktree } = setup();
    const sub = join(worktree, 'cli', 'src');
    mkdirSync(sub, { recursive: true });
    expect(worktreeOf(sub)).toBe(worktree);
    expect(worktreeOf('/', () => false)).toBe('/');
  });
});

describe('素で打つ割り当ての種と回数（t-mjns 段 2。review-14 の指摘 2・review-17 の提案 2）', () => {
  const rawPermit = (ctx: Context, limits: { kind?: string[], runs?: string, per30?: string }) => heavyPermit({ ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } }, 't-x7k2', { what: 'cargo test', minutes: 30, raw: true, ...limits }, () => 3);
  const reason = (v: Awaited<ReturnType<typeof heavyGuard>>): string => (v !== undefined && !v.allow ? v.reason : '');
  const lines = (base: string): Record<string, unknown>[] => readFileSync(join(base, RUNS_FILE), 'utf8').trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>);

  test('1 度の Bash の重い命令を全て数える（同じ命令が 2 つの並びに出ても 2 回にしない）', () => {
    const scripts = (): string[] => [];
    expect(heavyAll('cargo test -p x', '/w', scripts).count).toBe(1);
    expect(heavyAll('FOO=1 cargo test', '/w', scripts).count).toBe(1);
    expect(heavyAll('cargo test && cargo clippy', '/w', scripts).count).toBe(2);
    expect(heavyAll('cargo build && npx vitest run', '/w', scripts)).toMatchObject({ count: 2, kinds: ['cargo', 'vitest'] });
    expect(heavyAll('sh -c "cargo test"', '/w', scripts).count).toBe(1);
  });

  test('重い命令 1 つに 1 行を書き、回数を越える命令は通さない', async () => {
    const { ctx, base, worktree } = setup();
    await rawPermit(ctx, { runs: '3' });
    expect(await heavyGuard(ctx, 'cargo test && cargo clippy', worktree)).toBeUndefined();
    expect(lines(base).map(r => [r.mode, r.shape])).toEqual([['raw', 'cargo test'], ['raw', 'cargo clippy']]);
    // 残り 1 回に 2 つは越える。
    const stop = await heavyGuard(ctx, 'cargo test && cargo test', worktree);
    expect(stop?.allow).toBe(false);
    expect(reason(stop)).toContain('この割り当ての回数を使い切った');
    expect(lines(base)).toHaveLength(2);
    expect(await heavyGuard(ctx, 'cargo test', worktree)).toBeUndefined();
    expect((await heavyGuard(ctx, 'cargo test', worktree))?.allow).toBe(false);
  });

  test('種の外の重い命令が混じれば、素では通さず roster heavy run へ寄せる', async () => {
    const { ctx, base, worktree } = setup();
    await rawPermit(ctx, { kind: ['cargo'] });
    const stop = await heavyGuard(ctx, 'cargo build && npx vitest run', worktree);
    expect(stop?.allow).toBe(false);
    expect(reason(stop)).toContain('roster heavy run -- cargo build');
    expect(() => readFileSync(join(base, RUNS_FILE), 'utf8')).toThrow();
    expect(await heavyGuard(ctx, 'cargo build', worktree)).toBeUndefined();
  });

  test('trunk serve は、種に cargo を持つ素で打つ割り当てでだけ通る（種 image の割り当てでは止める。review-1 の指摘 4）', async () => {
    const image = setup();
    await rawPermit(image.ctx, { kind: ['image'] });
    expect(reason(await heavyGuard(image.ctx, 'trunk serve', image.worktree))).toContain('CPU の割り当ての内で trunk build を roster heavy run で流し');
    const cargo = setup();
    await rawPermit(cargo.ctx, { kind: ['cargo'], runs: '1' });
    expect(await heavyGuard(cargo.ctx, 'trunk serve', cargo.worktree)).toBeUndefined();
    expect((await heavyGuard(cargo.ctx, 'trunk serve', cargo.worktree))?.allow).toBe(false);
  });

  test('per30 も同じく見る', async () => {
    const { ctx, worktree } = setup();
    await rawPermit(ctx, { per30: '1' });
    expect(await heavyGuard(ctx, 'cargo test', worktree)).toBeUndefined();
    expect(reason(await heavyGuard(ctx, 'cargo test', worktree))).toContain('30 分の回数を使い切った');
  });
});
