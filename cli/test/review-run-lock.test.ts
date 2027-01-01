import { type ChildProcess, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { gitDir, placeDir, workTree } from '../src/review-place.ts';
import { reviewRun } from '../src/review-run.ts';

/** roster の repo の一番上（review/images の Containerfile を読む）。 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = join(ROOT, 'cli', 'src', 'review-run.ts');
/** どの process にも当たらない pid（macOS の pid の上限 99998・Linux の pid_max 4194304 を越える）。切られた roster の pid に使う。 */
const DEAD = 1_073_741_823;
const LEFT = 'roster-review-ai-8-run-old';

let child: ChildProcess | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  child?.kill();
  child = undefined;
});

/** 偽の container の命令で動く ctx と、clone の形（作業の木と外の git の folder）。 */
function setup(answer: (args: string[]) => ExecResult = () => ({ status: 0, stdout: '', stderr: '' })): { ctx: Context, reviewDir: string, place: string, lock: string } {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-run-lock-')));
  const project = join(base, 'project');
  mkdirSync(project);
  const reviewDir = join(base, 'review');
  const ctx = { env: { ROSTER_REVIEW_DIR: reviewDir }, project, root: ROOT, exec: (_: string, args: string[]) => answer(args), now: () => new Date() } as unknown as Context;
  mkdirSync(workTree(ctx, 'AI-8', 'castlist'), { recursive: true });
  mkdirSync(gitDir(ctx, 'AI-8', 'castlist'), { recursive: true });
  writeFileSync(join(workTree(ctx, 'AI-8', 'castlist'), 'Cargo.toml'), '[package]\n');
  const place = placeDir(ctx, 'AI-8');
  return { ctx, reviewDir, place, lock: join(place, 'run.lock') };
}

/** ms だけ、この thread を止める（lock の命令と同じく同期で待つ）。 */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * 別の roster（子の process）に、同じ課題で roster review run を打たせる。子の偽の `container run` は、印の file を置き、hold ms 流してから印を消す。
 * 子の run が流れ始める（印が置かれる）まで、この thread を止めて待つ。
 */
function runInChild(reviewDir: string, project: string, inside: string, hold: number): void {
  const code = `
    const { writeFileSync, rmSync } = await import('node:fs');
    const { reviewRun } = await import(${JSON.stringify(SRC)});
    const exec = (_, args) => {
      if (args[0] === 'run') {
        writeFileSync(${JSON.stringify(inside)}, String(process.pid));
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${hold});
        rmSync(${JSON.stringify(inside)});
      }
      return { status: 0, stdout: '', stderr: '' };
    };
    const ctx = { env: { ROSTER_REVIEW_DIR: ${JSON.stringify(reviewDir)} }, project: ${JSON.stringify(project)}, root: ${JSON.stringify(ROOT)}, exec, now: () => new Date() };
    reviewRun(ctx, 'AI-8', {}, ['true']);
  `;
  // roster の環境変数を渡さない（本物の状態の folder を読み書きしない。tasks/lessons.md）。
  child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { PATH: process.env.PATH ?? '', HOME: tmpdir() }, stdio: 'inherit' });
  const until = Date.now() + 10_000;
  while (!existsSync(inside)) {
    if (Date.now() > until) throw new Error('子の roster の run が流れ始めませんでした');
    pause(20);
  }
}

describe('run の lock の古い lock の取り直し（AI-65）', () => {
  // 切られた roster が残した lock: 前のバージョンの形（印の名が note.json）と、今の形（印の名が <pid>.<uuid>）。
  test.each(['note.json', `${DEAD}.gone`])('2 者が同時に同じ古い lock（印 %s）を「古い」と見ても、先に取り直した者の run が流れている間は流さない', (mark) => {
    let overlapped: boolean | undefined;
    const { ctx, reviewDir, place, lock } = setup((args) => {
      // 子の run が流れている間に自分の run が流れれば、2 つが同時に流れている。
      if (args[0] === 'run') overlapped = existsSync(join(place, 'child-inside'));
      return { status: 0, stdout: '', stderr: '' };
    });
    mkdirSync(lock);
    writeFileSync(join(lock, mark), JSON.stringify({ pid: DEAD, name: LEFT }));
    // 自分が「pid の roster は居ない」と見る、その手の間に、もう 1 つの roster が同じ古い lock を取り直して run を流し始める。
    const kill = process.kill.bind(process);
    let raced = false;
    vi.spyOn(process, 'kill').mockImplementation((pid: number, signal?: string | number) => {
      if (pid === DEAD && signal === 0 && !raced) {
        raced = true;
        runInChild(reviewDir, ctx.project, join(place, 'child-inside'), 1_500);
      }
      return kill(pid, signal);
    });
    expect(() => reviewRun(ctx, 'AI-8', {}, ['true'])).toThrow(/もう流れています/);
    expect(raced).toBe(true);
    expect(overlapped).toBeUndefined();
  }, 20_000);

  test('古い lock の container を先の者が止めた後に、後の者の stop が落ちても、container が居なければ取り直す', () => {
    const listed = JSON.stringify([{ configuration: { id: LEFT, labels: { 'roster.review.key': 'AI-8', 'roster.review.kind': 'run' } } }]);
    let stopped = false;
    const { ctx, lock } = setup((args) => {
      // 自分が container を見た後、stop を打つ前に、ほかの者が止めた見立て。
      if (args[0] === 'ls') return { status: 0, stdout: stopped ? '[]' : listed, stderr: '' };
      if (args[0] === 'stop') {
        stopped = true;
        return { status: 1, stdout: '', stderr: `container ${LEFT} not found` };
      }
      return { status: 0, stdout: '', stderr: '' };
    });
    mkdirSync(lock);
    writeFileSync(join(lock, 'note.json'), JSON.stringify({ pid: DEAD, name: LEFT }));
    const r = reviewRun(ctx, 'AI-8', {}, ['true']);
    expect(r.lines[0]).toBe(`古い lock を取り直した: ${lock}`);
    expect(r.lines).not.toContain(`前に切られた run の container を止めた: ${LEFT}`);
    expect(existsSync(lock)).toBe(false);
  });

  test('印の無い空の lock（持ち主が印を消した後）は、そのまま取る。終わった後に lock も途中の folder も残らない', () => {
    const { ctx, place, lock } = setup();
    mkdirSync(lock);
    expect(reviewRun(ctx, 'AI-8', {}, ['true']).status).toBe(0);
    expect(readdirSync(place).filter(name => name.startsWith('run.lock'))).toEqual([]);
  });
});
