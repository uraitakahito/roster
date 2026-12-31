// Blender（種 blender）の守り（local-33。DevOps Engineer メンバーの線 (1)(2)(4)）: guard の窓の止め・型の表・heavy run の本数と render の判じ・1 回の上限。
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyPermit } from '../src/commands/heavy.ts';
import { guard } from '../src/commands/infra.ts';
import { heavyRun, type HeavyRunDeps, RUN_NO_PERMIT, RUN_REFUSED, RUN_SPENT } from '../src/commands/heavy-run.ts';
import { readRolesConfig } from '../src/config.ts';
import type { Context } from '../src/context.ts';
import { judge } from '../src/guard.ts';
import { blenderLaunch } from '../src/guard-blender.ts';
import { BLENDER_FRAMES, BLENDER_RUN_SECONDS, BLENDER_THREADS, backgroundFirst, blenderShape } from '../src/heavy-blender.ts';
import { heavyGuard } from '../src/heavy-guard.ts';
import { runKindOf } from '../src/heavy-kind.ts';
import { lightShape, realLightFs } from '../src/heavy-light.ts';
import { readRuns } from '../src/heavy-runs.ts';
import { world } from './helpers.ts';

const NOW = '2026-12-31T12:00:00.000Z';
const BIN = '/Applications/Blender.app/Contents/MacOS/Blender';
/** 勧める形（.glb を書き出すだけの回）。 */
const EXPORT = [BIN, '--background', '--factory-startup', '--python-exit-code', '1', '-t', '4', '--python', 'src/export_glb.py'];

const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
const allow = (command: string): boolean => judge({ command, role: 'visual-designer', project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date(NOW) }).allow;

describe('guard: Blender の窓を開く起こしを止める', () => {
  test.each([
    BIN,
    `${BIN} src/a.blend`,
    `${BIN} --python src/a.py --background`,
    `${BIN} src/a.blend --background -t 4 --python x.py`,
    'blender -t 4 --python x.py',
    'open -a Blender',
    'open -a /Applications/Blender.app',
    'open /Applications/Blender.app',
    'open -b org.blenderfoundation.blender',
    'open designs/local-9/src/a.blend',
    'open -a Blender --args --background',
    `sh -c '${BIN} x.blend'`,
    'B=/Applications/Blender.app/Contents/MacOS/Blender; "$B" --python x.py',
    // heavy run の中でも、窓を開く形は judge が止める
    `roster heavy run -- ${BIN} --python x.py`,
    // heavy run の外では --background でも止める（review-5 の指摘 1）
    EXPORT.join(' '),
    `timeout 600 ${EXPORT.join(' ')}`,
    // 止めない形の後ろの起こしも見る（review-5 の指摘 2）
    'blender --help; open -a Blender',
    `${BIN} --version && ${BIN} x.blend`,
    `roster heavy run -- ${EXPORT.join(' ')}; ${BIN} x.blend`,
  ])('%s を止める', command => expect(allow(command)).toBe(false));

  test.each([
    `${BIN} --version`,
    'blender --help',
    `roster heavy run -- ${EXPORT.join(' ')}`,
    'ls /Applications/Blender.app',
    'git commit -m "blender の守り"',
    'open out/preview.png',
  ])('%s は通す', command => expect(allow(command)).toBe(true));

  test('Chrome の見分けは替わらない（止めない形の後ろの Chrome も止める）', () => {
    expect(allow('chromium --version; chromium --headless --dump-dom x')).toBe(false);
    expect(allow('chromium --version')).toBe(true);
  });

  test('本当の guard の入口でも、--background の直起こしは素で打つ印の割り当ての内・Key の無い session で止まり、heavy run の形は通る（review-5 の指摘 1）', async () => {
    const hook = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
    const w = world();
    const member = { ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'visual-designer' } };
    expect((await guard(member, hook(EXPORT.join(' ')))).allow).toBe(false);
    await heavyPermit({ ...member, env: { ROSTER_ROLE: 'devops-engineer' } }, 't-x7k2', { what: 'Blender の書き出し', minutes: 30, raw: true }, () => 3);
    expect((await guard(member, hook(EXPORT.join(' ')))).allow).toBe(false);
    expect((await guard({ ...member, env: {} }, hook(EXPORT.join(' ')))).allow).toBe(false);
    expect((await guard(member, hook(`roster heavy run -- ${EXPORT.join(' ')}`))).allow).toBe(true);
  });

  test('止めた訳に、heavy run で流す形を出す', () => {
    const r = judge({ command: `${BIN} x.blend`, role: 'visual-designer', project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date(NOW) });
    expect(r.allow).toBe(false);
    expect(r.allow ? '' : r.reason).toContain(`roster heavy run -- ${BIN} --background --factory-startup --python-exit-code 1 -t ${BLENDER_THREADS} --python <script>.py`);
    expect(blenderLaunch('open -a Blender')).toEqual({ kind: 'open', target: 'Blender' });
  });
});

describe('型の表と素の打ち', () => {
  test('--background を前に書いた起こしは種 blender、窓を開く形は種に当てない（guard が止める）', () => {
    expect(runKindOf(EXPORT)).toBe('blender');
    expect(runKindOf(['blender', '-b', '-t', '2', '-P', 'x.py'])).toBe('blender');
    expect(runKindOf([BIN, '--python', 'x.py', '-b'])).toBeUndefined();
    expect(backgroundFirst(['-t', '4', '-b', '-P', 'x.py'])).toBe(true);
    expect(backgroundFirst(['--', '-b'])).toBe(false);
  });

  test('素で打った --background の Blender は heavy-guard が止め、roster heavy run を勧める', async () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-blender-')));
    mkdirSync(join(root, 'state', 'project'), { recursive: true });
    mkdirSync(join(root, 'wt', '.git'), { recursive: true });
    const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: join(root, 'state', 'project') }, env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'visual-designer' }, project: join(root, 'ai'), now: () => new Date(NOW) } as unknown as Context;
    const v = await heavyGuard(ctx, EXPORT.join(' '), join(root, 'wt'));
    expect(v?.allow).toBe(false);
    expect(v?.allow === false ? v.reason : '').toContain('roster heavy run --');
  });

  test('軽い割り当ての種にしない（DevOps の線 (3)）', () => {
    expect(lightShape('blender', EXPORT, {}, '/tmp', realLightFs({}), false).problem).toContain('cargo・vitest・playwright だけ');
  });
});

describe('blenderShape', () => {
  const args = (words: string[]): string[] => words.slice(1);
  test.each([
    [[BIN, '--background', '--python', 'x.py'], '-t で本数を'],
    [[BIN, '--background', '-t', '0', '--python', 'x.py'], '0 は CPU を全て使う'],
    [[BIN, '--background', '-t', '8', '--python', 'x.py'], '1〜4'],
    [[BIN, '--python', 'x.py', '--background', '-t', '4'], '--background（-b）を'],
    [[BIN, '-b', 'a.blend', '-t', '4', '-a'], '-s と -e を書いて'],
    [[BIN, '-b', 'a.blend', '-t', '4', '-s', '1', '-e', String(BLENDER_FRAMES + 1), '-a'], `${BLENDER_FRAMES} までです`],
    // 引数は読む順に見る（review-5 の指摘 3）
    [[BIN, '-b', '--python', 'x.py', '-t', '4'], '--python・-f・-a より前に'],
    [[BIN, '-b', 'a.blend', '-t', '4', '-a', '-s', '1', '-e', '10'], 'その前に -s と -e'],
    [[BIN, '-b', '-t', '4', '--python', 'x.py', '-t', '8', '--python', 'y.py'], '1〜4'],
    [[BIN, '-b', 'a.blend', '-t', '4', '-s', '1', '-e', '10', '-a', '-e', String(BLENDER_FRAMES + 5), '-a'], `${BLENDER_FRAMES} までです`],
  ])('%j は断る（%s）', (words, text) => expect(blenderShape(args(words)).problem).toContain(text));

  test.each([
    [EXPORT, false],
    [[BIN, '-b', '--threads=2', '--python', 'export.py', '--', '-f', '1'], false],
    [[BIN, '-b', '-t', '4', '--python', 'src/render_preview.py'], true],
    [[BIN, '-b', '-t', '4', '--python-expr', 'import bpy; bpy.ops.render.render(write_still=True)'], true],
    [[BIN, '-b', 'a.blend', '-t', '4', '-f', '1'], true],
    [[BIN, '-b', 'a.blend', '-t', '4', '-s', '1', '-e', String(BLENDER_FRAMES), '-a'], true],
    [[BIN, '-b', 'a.blend', '-t', '4', '--render-output', '/tmp/x', '--python', 'x.py'], true],
    // どれか 1 つでも render なら render（review-5 の指摘 4）
    [[BIN, '-b', '-t', '4', '--python', 'src/render_preview.py', '--python', 'src/export.py'], true],
    [[BIN, '-b', '-t', '4', '--python-expr', 'bpy.ops.render.render()', '--python-expr', 'print(1)'], true],
    [[BIN, '-b', '-t', '4', '--python', 'a.py', '--python', 'b.py'], false],
  ])('%j の render は %s', (words, renders) => {
    const shape = blenderShape(args(words));
    expect(shape.problem).toBeUndefined();
    expect(shape.renders).toBe(renders);
  });
});

describe('roster heavy run の Blender', () => {
  function setup() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-blender-run-')));
    const base = join(root, 'state');
    mkdirSync(join(base, 'project'), { recursive: true });
    const worktree = join(root, 'designs');
    mkdirSync(worktree);
    writeFileSync(join(worktree, 'CREDITS.md'), '');
    const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: join(base, 'project') }, env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'visual-designer' }, project: join(root, 'ai'), now: () => new Date(NOW) } as unknown as Context;
    return { ctx, base, worktree };
  }
  function fake(worktree: string, stopped?: string) {
    const lines: string[] = [];
    const grouped: { argv: string[], limitMs: number }[] = [];
    const deps: HeavyRunDeps = {
      load: () => 3,
      procs: { self: 4242, list: () => [], startedAt: () => 'Thu Dec 31 12:00:00 2026' },
      run: () => Promise.reject(new Error('Blender は group で流す')),
      runGroup: (argv, _env, control) => {
        grouped.push({ argv, limitMs: control.limitMs });
        // 止めた回は、本物の runInGroup と同じく status 1（heavy-group.ts）。
        return Promise.resolve({ status: stopped === undefined ? 0 : 1, signal: stopped === undefined ? null : 'SIGTERM', ...(stopped === undefined ? {} : { stopped }), stuck: [] });
      },
      cwd: worktree,
      gitRoot: () => undefined,
      print: line => lines.push(line),
      sleep: () => Promise.resolve(),
    };
    return { deps, lines, grouped };
  }
  const permit = (ctx: Context, kind?: string[]) => heavyPermit({ ...ctx, env: { ROSTER_ROLE: 'devops-engineer' } }, 't-x7k2', { what: 'Blender の render 1 回と書き出し 1 回', minutes: 30, ...(kind === undefined ? {} : { kind }) }, () => 3);

  test('本数の無い形は、割り当ての内でも流さずに断る（1）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree);
    expect(await heavyRun(ctx, [BIN, '--background', '--python', 'x.py'], f.deps)).toBe(RUN_REFUSED);
    expect(f.grouped).toEqual([]);
  });

  test('-b が後ろ・-- の後ろだけの形は、型に当たらないので流さずに断る（1）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree);
    expect(await heavyRun(ctx, [BIN, '--python', 'x.py', '-b', '-t', '4'], f.deps)).toBe(RUN_REFUSED);
    expect(await heavyRun(ctx, [BIN, '-t', '4', '--python', 'x.py', '--', '-b'], f.deps)).toBe(RUN_REFUSED);
    expect(f.grouped).toEqual([]);
  });

  test(`割り当ての内なら render も流し、group で ${BLENDER_RUN_SECONDS / 60} 分の上限を付ける`, async () => {
    const { ctx, base, worktree } = setup();
    await permit(ctx, ['blender']);
    const f = fake(worktree);
    expect(await heavyRun(ctx, [BIN, '-b', '-t', '4', '--python', 'render_preview.py'], f.deps)).toBe(0);
    expect(f.grouped).toEqual([{ argv: [BIN, '-b', '-t', '4', '--python', 'render_preview.py'], limitMs: BLENDER_RUN_SECONDS * 1000 }]);
    expect(readRuns(base).starts).toEqual([expect.objectContaining({ kind: 'blender', mode: 'permit' })]);
  });

  test('割り当ての外の render は、前の回が短くても短い物にしない（77）。書き出しだけの回は短い物にする', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx, ['blender']);
    const first = fake(worktree);
    expect(await heavyRun(ctx, EXPORT, first.deps)).toBe(0);
    const render = [BIN, '-b', '-t', '4', '--python', 'src/render.py'];
    expect(await heavyRun(ctx, render, first.deps)).toBe(0);
    // 割り当てが終わった後（devops が消した後）: 前の回の長さを知っている書き出しは短い物、render は断る。
    const later = { ...ctx, now: () => new Date(Date.parse(NOW) + 40 * 60_000) };
    const f = fake(worktree);
    expect(await heavyRun(later, EXPORT, f.deps)).toBe(0);
    expect(await heavyRun(later, render, f.deps)).toBe(RUN_NO_PERMIT);
    expect(f.lines.join('\n')).toContain('Blender の render');
  });

  test('先に render する script を流す回は、前の回が割り当ての内で短く 0 で終わっていても、割り当ての外では 77（review-5 の指摘 4）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx, ['blender']);
    const both = [BIN, '-b', '-t', '4', '--python', 'src/render_preview.py', '--python', 'src/export_glb.py'];
    expect(await heavyRun(ctx, both, fake(worktree).deps)).toBe(0);
    const later = { ...ctx, now: () => new Date(Date.parse(NOW) + 40 * 60_000) };
    expect(await heavyRun(later, both, fake(worktree).deps)).toBe(RUN_NO_PERMIT);
  });

  test('種 cargo だけの割り当ての内の render は、割り当てが無いものとして断る（76）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx, ['cargo']);
    const f = fake(worktree);
    expect(await heavyRun(ctx, [BIN, '-b', '-t', '4', '--python', 'render.py'], f.deps)).toBe(RUN_SPENT);
  });

  test('上限を越えて止めた回は、DevOps Engineer メンバーへの知らせ方を出す（DevOps の線 (4)）', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx);
    const f = fake(worktree, '10 分を越えた');
    expect(await heavyRun(ctx, [BIN, '-b', '-t', '4', '--python', 'render.py'], f.deps)).toBe(1);
    expect(f.lines.join('\n')).toContain('Blender の 1 回が 10 分を越えたので止めた');
    expect(f.lines.join('\n')).toContain('roster ask devops --what');
    // 割り当ての内なら始まりを添える（review-5 の指摘 5）
    expect(f.lines.join('\n')).toContain('受けた割り当ての始まり: 2026-12-31T12:00:00Z');
  });

  test('割り当ての外の短い回を止めた時は、始まりを添えない', async () => {
    const { ctx, worktree } = setup();
    await permit(ctx, ['blender']);
    expect(await heavyRun(ctx, EXPORT, fake(worktree).deps)).toBe(0);
    const later = { ...ctx, now: () => new Date(Date.parse(NOW) + 40 * 60_000) };
    const f = fake(worktree, '10 分を越えた');
    expect(await heavyRun(later, EXPORT, f.deps)).toBe(1);
    expect(f.lines.join('\n')).toContain('Blender の 1 回が 10 分を越えたので止めた');
    expect(f.lines.join('\n')).not.toContain('受けた割り当ての始まり');
  });
});

describe('protocol.md の字（線の値を替える時は同じ PR で）', () => {
  const protocol = readFileSync(join(import.meta.dirname, '..', '..', 'skill-sets', 'core', '.claude', 'skills', '_shared', 'protocol.md'), 'utf8');
  test.each([
    [`-t ${BLENDER_THREADS}`],
    [`1 回 ${BLENDER_RUN_SECONDS / 60} 分`],
    [`${BLENDER_FRAMES} frame`],
  ])('protocol.md に「%s」がある', text => expect(protocol).toContain(text));
});
