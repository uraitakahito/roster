import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { checkKind, gitReason, parsePushChecks, push as pushNow, PUSH_EXIT, PUSH_LOG, pushRetryable, type PushOptions, type PushRecord, type PushResult } from '../src/commands/push.ts';
import type { Context } from '../src/context.ts';
import { exec } from '../src/exec.ts';
import { PERMITS_FILE, PERMITS_HEAD, permitsDir } from '../src/heavy.ts';
import { readRuns } from '../src/heavy-runs.ts';
import { type World, world } from './helpers.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// roster push の確かめと git（clone・commit・push）を実の process で流すので、環境が混んでいる時は CPU の順番待ちで 5 秒を越える。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

// 実の git で、一時の folder に bare の remote と clone を作って試す（roster push は git と確かめの命令を実に打つ）。
const saved: Record<string, string | undefined> = {};
const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
// 流す人の環境の共有の target（CARGO_TARGET_DIR など）を確かめに渡さない（渡ると touch の 1 行が混ざり、touch しない試験が落ちる。t-7je3 の review-1 の指摘 3）。
const CARGO_KEYS = ['CARGO_TARGET_DIR', 'CARGO_BUILD_TARGET_DIR'] as const;
beforeAll(() => {
  for (const [k, v] of Object.entries(GIT_ENV)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  for (const k of CARGO_KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});
afterAll(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function sh(cwd: string, ...args: string[]): string {
  const r = exec('git', args, { cwd });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

/** 試験の push は、本物の load を読まない（混んだ時に本当に 30 秒眠らないように。load を見る試験は load を渡す。local-11）。 */
const push = (ctx: Context, options: PushOptions): PushResult => pushNow(ctx, { load: () => 0, ...options });

const PASS = ['node', '-e', ''];
/** 型の表で vitest と読む確かめ（`vitest run`）。PATH の頭に置いた作り物の vitest（すぐ 0 で終わる）を流す（local-11。待ちは確かめの種で数える）。 */
let fakeBin = '';
beforeAll(() => {
  fakeBin = mkdtempSync(join(tmpdir(), 'roster-push-bin-'));
  writeFileSync(join(fakeBin, 'vitest'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(fakeBin, 'vitest'), 0o755);
});
const vitestCheck = (name: string): Record<string, unknown> => ({ name, run: ['vitest', 'run'], env: { PATH: `${fakeBin}:${process.env.PATH ?? ''}` } });
const FAIL = ['node', '-e', 'console.log("boom-line"); process.exit(3)'];

/** 確かめの宣言（push の欄）を持つ config.jsonc の字。checks が undefined なら push の欄を書かない。 */
const configText = (checks?: unknown[]): string => JSON.stringify(checks === undefined ? { tracker: 'none' } : { push: { checks } }, null, 2);

interface Repo {
  remote: string
  work: string
  ctx: Context
  records: () => PushRecord[]
  /** 周り（時計を進める・process の並びを替える）。 */
  w?: World
}

/** remote（bare）と、main に config を入れた clone。clone は branch b に居る。 */
function repo(checks?: unknown[]): Repo {
  const dir = mkdtempSync(join(tmpdir(), 'roster-push-'));
  const remote = join(dir, 'remote.git');
  const work = join(dir, 'work');
  sh(dir, 'init', '--quiet', '--bare', '-b', 'main', remote);
  sh(dir, 'clone', '--quiet', remote, work);
  sh(work, 'checkout', '--quiet', '-b', 'main');
  mkdirSync(join(work, '.claude', 'roles'), { recursive: true });
  writeFileSync(join(work, '.claude', 'roles', 'config.jsonc'), configText(checks));
  writeFileSync(join(work, 'a.txt'), 'a\n');
  sh(work, 'add', '.claude/roles/config.jsonc', 'a.txt');
  sh(work, 'commit', '--quiet', '-m', 'init');
  sh(work, 'push', '--quiet', '-u', 'origin', 'main');
  sh(work, 'remote', 'set-head', 'origin', 'main');
  sh(work, 'checkout', '--quiet', '-b', 'b');
  writeFileSync(join(work, 'a.txt'), 'b\n');
  sh(work, 'commit', '--quiet', '-am', 'change');
  const w = world();
  const ctx: Context = { ...w.role('t-x', 'file:swe'), exec };
  return { remote, work, ctx, records: () => ctx.state.lines<PushRecord>(PUSH_LOG), w };
}

const remoteSha = (r: Repo, ref: string): string | undefined => {
  const x = exec('git', ['rev-parse', '--verify', '--quiet', ref], { cwd: r.remote });
  return x.status === 0 ? x.stdout.trim() : undefined;
};

describe('roster push', () => {
  test('確かめが全て通れば、確かめた commit を同じ名の branch へ push し、記録に残す', () => {
    const r = repo([{ name: 'one', run: PASS }, { name: 'two', run: PASS }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
    expect(res.lines.join('\n')).toContain('通った: one');
    expect(sh(r.work, 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/b');
    const rec = r.records().at(-1);
    expect(rec).toMatchObject({ result: 'pushed', code: 0, target: 'b', key: 't-x', checks: [{ name: 'one', code: 0 }, { name: 'two', code: 0 }] });
    // 一覧を変えていなければ、差の行も記録の欄も無い。
    expect(rec?.configDiff).toBeUndefined();
    expect(res.lines.join('\n')).not.toContain('確かめの一覧の差');
  });

  test('確かめが 1 つ落ちれば push せず 10。残りの確かめも流し、落ちた出力の終わりを出す', () => {
    const r = repo([{ name: 'bad', run: FAIL }, { name: 'after', run: PASS }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
    const out = res.lines.join('\n');
    expect(out).toContain('落ちた: bad（終了コード 3');
    expect(out).toContain('通った: after');
    expect(out).toContain('boom-line');
    expect(r.records().at(-1)).toMatchObject({ result: 'failed', code: 10 });
  });

  test('落ちた確かめの記録に、log の path・試験の落ちの行・時間切れか・依存が無いかと、git に入っていない file の数を残す（たまに落ちる試験を見分ける材料。t-q49q）', () => {
    // 1 度目は試験の落ちの行を出して落ち、2 度目は通る確かめ（印の file は repo の外に置く）。
    const mark = join(mkdtempSync(join(tmpdir(), 'roster-flaky-')), 'ran');
    // log は vitest の実の形: × の行（終わりに時間）が先に、FAIL の行が後に出る。拾うのは FAIL の行だけ。
    const flaky = ['node', '-e', `const fs=require('fs');if(!fs.existsSync(${JSON.stringify(mark)})){fs.writeFileSync(${JSON.stringify(mark)},'');console.log('   × 揺れる試験 5249ms');console.log(' FAIL  test/x.test.ts > d > 揺れる試験');process.exit(1)}`];
    const r = repo([{ name: 'test', run: flaky }, { name: 'ok', run: PASS }]);
    writeFileSync(join(r.work, 'scratch.txt'), 'x');
    mkdirSync(join(r.work, 'test'));
    writeFileSync(join(r.work, 'test', 'wip.test.ts'), 'x');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.failed);
    const failed = r.records().at(-1);
    expect(failed).toMatchObject({ result: 'failed', untrackedTests: ['test/wip.test.ts'], checks: [{ name: 'test', code: 1, failedTests: ['test/x.test.ts > d > 揺れる試験'] }, { name: 'ok', code: 0 }] });
    expect(failed?.checks[0]?.log).toMatch(/test\.log$/);
    expect(failed?.checks[0]?.timedOut).toBeUndefined();
    expect(failed?.checks[1]).toEqual({ name: 'ok', code: 0, seconds: expect.any(Number) as number });
    const pushed = push(r.ctx, { cwd: r.work });
    expect(pushed.code).toBe(PUSH_EXIT.pushed);
    expect(r.records().at(-1)).toMatchObject({ result: 'pushed', untrackedTests: ['test/wip.test.ts'], sha: failed?.sha });
    // 書いた記録を、そのまま返す（読み直さずに、たまに落ちる試験を探す所へ渡す）。
    expect(pushed.record).toEqual(r.records().at(-1));
  });

  test('確かめ自身が 124 で終わっても、roster が止めた時間切れにしない', () => {
    const r = repo([{ name: 't', run: ['node', '-e', 'process.exit(124)'] }]);
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.failed);
    expect(r.records().at(-1)?.checks[0]).toMatchObject({ code: 124 });
    expect(r.records().at(-1)?.checks[0]?.timedOut).toBeUndefined();
  });

  /** 手元の branch の config.jsonc を書き替えて commit する。 */
  const commitConfig = (r: Repo, text: string, message = 'config'): void => {
    writeFileSync(join(r.work, '.claude', 'roles', 'config.jsonc'), text);
    sh(r.work, 'commit', '--quiet', '-am', message);
  };

  test('一覧は push する commit から読む。branch で消した確かめは流さず、差に出して記録に残し、レビューを頼む案内を出す（t-f73c）', () => {
    const r = repo([{ name: 'bad', run: FAIL }, { name: 'keep', run: PASS }]);
    commitConfig(r, configText([{ name: 'keep', run: PASS }]), 'weaken');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    const out = res.lines.join('\n');
    expect(out).toContain('確かめの一覧の差（main と分かれた所と比べて）: 消した: bad');
    expect(out).toContain('レビューを必ず頼む');
    expect(out).not.toContain('落ちた: bad');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'merge-base', removed: ['bad'], changed: [], added: [] });
  });

  test('main に一覧が無くても、branch で足した一覧で確かめて push する（一覧を足す PR・新しい repo の初めの PR）', () => {
    const r = repo();
    commitConfig(r, configText([{ name: 'x', run: FAIL }]));
    const failed = push(r.ctx, { cwd: r.work });
    expect(failed.code).toBe(PUSH_EXIT.failed);
    expect(failed.lines.join('\n')).toContain('足した: x');
    commitConfig(r, configText([{ name: 'x', run: PASS }]));
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).not.toContain('レビューを必ず頼む');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'merge-base', removed: [], changed: [], added: ['x'] });
  });

  test('同じ名の確かめの欄を変えたら、変えた欄の名を出す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    commitConfig(r, configText([{ name: 'one', run: FAIL, timeoutSeconds: 30 }]));
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('変えた: one（run・timeoutSeconds）');
    expect(r.records().at(-1)?.configDiff).toMatchObject({ changed: ['one'], removed: [] });
  });

  test('main に後から足された確かめは「消した」と読まず、取り込めば流れると出す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', 'main');
    commitConfig(r, configText([{ name: 'one', run: PASS }, { name: 'late', run: FAIL }]), 'add late');
    sh(r.work, 'push', '--quiet', 'origin', 'main');
    sh(r.work, 'checkout', '--quiet', 'b');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    const out = res.lines.join('\n');
    expect(out).toContain('main に後から足された確かめ・変えられた確かめが、この branch に無いか古いまま');
    expect(out).toContain('足された: late');
    expect(out).not.toContain('消した');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'merge-base', removed: [], changed: [], added: [], mainAdded: ['late'] });
  });

  test('push の欄ごと消した branch は、宣言の無い repo と同じに断り、--no-checks なら push する。どちらも差に出す（confirm-1 の項目 2）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    commitConfig(r, configText());
    const refused = push(r.ctx, { cwd: r.work });
    expect(refused.code).toBe(PUSH_EXIT.error);
    expect(refused.lines.join('\n')).toContain('push の欄ごと消した（あった確かめ: one）');
    expect(r.records().at(-1)).toMatchObject({ result: 'refused', configDiff: { sectionRemoved: true, removed: ['one'] } });
    const res = push(r.ctx, { cwd: r.work, noChecks: '欄を外す' });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(r.records().at(-1)).toMatchObject({ result: 'pushed', noChecks: '欄を外す', configDiff: { sectionRemoved: true } });
  });

  test('config.jsonc が作業の木に在って git に入っていなければ、そう言って断る', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'rm', '--quiet', '--cached', '.claude/roles/config.jsonc');
    sh(r.work, 'commit', '--quiet', '-m', 'untrack');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('作業の木に在るが git に入っていない');
  });

  test('push する commit の一覧の形が違えば断る。比べる元の一覧の形が違うだけなら断らず、差は出さない', () => {
    const bad = repo([{ name: 'one', run: PASS }]);
    commitConfig(bad, JSON.stringify({ push: { checks: [] } }));
    const refused = push(bad.ctx, { cwd: bad.work });
    expect(refused.code).toBe(PUSH_EXIT.error);
    expect(refused.lines.join('\n')).toContain('push する commit');
    const r = repo([]);
    commitConfig(r, configText([{ name: 'one', run: PASS }]));
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('その一覧が読めない');
    expect(r.records().at(-1)?.configDiff).toMatchObject({ baseUnreadable: true });
  });

  test('main と分かれた所が取れなければ、origin の既定の branch の先と比べ、そう出す（review-1 の指摘 3）', () => {
    const r = repo([{ name: 'one', run: PASS }, { name: 'two', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', '--orphan', 'o');
    commitConfig(r, configText([{ name: 'one', run: PASS }]), 'orphan');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('main と分かれた所が取れないので');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'default-branch', removed: ['two'], changed: [], added: [] });
  });

  /** main で config.jsonc を書き替えて push し、branch b に戻る。 */
  const advanceMain = (r: Repo, text: string): void => {
    sh(r.work, 'checkout', '--quiet', 'main');
    commitConfig(r, text, 'main config');
    sh(r.work, 'push', '--quiet', 'origin', 'main');
    sh(r.work, 'checkout', '--quiet', 'b');
  };

  test('分かれた後に main が確かめの中身を変えたら、取り込んでいない branch では古いままと出す（review-2 の指摘 1）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    advanceMain(r, configText([{ name: 'one', run: FAIL }]));
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('変えられた: one（run）');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'merge-base', removed: [], changed: [], added: [], mainChanged: ['one'] });
  });

  test('main が宣言を足す前に切った branch は、--no-checks でも断り、取り込むよう言う（review-2 の指摘 2）', () => {
    const r = repo();
    advanceMain(r, configText([{ name: 'one', run: PASS }]));
    const refused = push(r.ctx, { cwd: r.work, noChecks: '古い branch' });
    expect(refused.code).toBe(PUSH_EXIT.error);
    expect(refused.lines.join('\n')).toContain('取り込んでから打つ（--no-checks は受けない）');
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
  });

  test('分かれた所の一覧が読めなければ、origin の既定の branch の先と比べる（review-2 の指摘 3）', () => {
    const r = repo([]);
    advanceMain(r, configText([{ name: 'one', run: PASS }]));
    commitConfig(r, configText([{ name: 'one', run: PASS }, { name: 'two', run: PASS }]));
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('main と分かれた所が読めないので、origin/main の先と比べて');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'default-branch', removed: [], changed: [], added: ['two'] });
  });

  test('dir の下で流し、env を足す', () => {
    const r = repo([{ name: 'where', dir: 'sub', run: ['node', '-e', 'process.exit(process.cwd().endsWith("sub") && process.env.X === "1" ? 0 : 4)'], env: { X: '1' } }]);
    mkdirSync(join(r.work, 'sub'));
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
  });

  test('追われた file の変更が残れば断る。untracked だけなら push し、名を注意に出す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    writeFileSync(join(r.work, 'a.txt'), 'dirty\n');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.error);
    sh(r.work, 'checkout', '--quiet', '--', 'a.txt');
    writeFileSync(join(r.work, 'new.txt'), 'x\n');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('注意: git に入っていない file がある');
    expect(res.lines.join('\n')).toContain('new.txt');
  });

  test('確かめの間に HEAD が動いたら push しない', () => {
    const r = repo([{ name: 'moves', run: ['git', 'commit', '--quiet', '--allow-empty', '-m', 'during'] }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('HEAD か追われている file が動いた');
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
  });

  test('detached と既定の branch の上では断る', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', '--detach');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.error);
    sh(r.work, 'checkout', '--quiet', 'main');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('既定の branch');
  });

  test('origin/main から -b で切った branch（upstream が origin/main）も、同じ名へ push し、upstream を付け直す（review-3 の指摘 1）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', 'main');
    sh(r.work, 'checkout', '--quiet', '-b', 't-x/impl', '--track', 'origin/main');
    sh(r.work, 'commit', '--quiet', '--allow-empty', '-m', 'impl');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.at(-1)).toContain('→ origin/t-x/impl');
    expect(remoteSha(r, 'refs/heads/t-x/impl')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
    expect(remoteSha(r, 'refs/heads/main')).toBe(sh(r.work, 'rev-parse', 'main'));
    expect(sh(r.work, 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/t-x/impl');
  });

  test('別の PR の branch を追う branch も、その PR の branch でなく同じ名へ push する（Dependabot の直しは同じ名の branch を作る）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'push', '--quiet', 'origin', 'main:refs/heads/dependabot/x');
    sh(r.work, 'fetch', '--quiet', 'origin');
    sh(r.work, 'checkout', '--quiet', '-b', 'fix', '--track', 'origin/dependabot/x');
    sh(r.work, 'commit', '--quiet', '--allow-empty', '-m', 'fix');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/fix')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
    expect(remoteSha(r, 'refs/heads/dependabot/x')).toBe(sh(r.work, 'rev-parse', 'main'));
    sh(r.work, 'checkout', '--quiet', '-b', 'dependabot/x', '--track', 'origin/dependabot/x');
    sh(r.work, 'commit', '--quiet', '--allow-empty', '-m', 'fix2');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/dependabot/x')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('時間の限りを過ぎた確かめは止めて、落ちた（時間切れ）にする（review-3 の指摘 2）', () => {
    const r = repo([{ name: 'slow', run: ['node', '-e', 'setTimeout(() => {}, 60000)'], timeoutSeconds: 1 }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('落ちた: slow（終了コード 124');
    expect(res.lines.join('\n')).toContain('時間切れ');
  });

  test('dir が木に無ければ、命令が無いとは言わず dir が無いと出す（review-3 の指摘 9）', () => {
    const r = repo([{ name: 'gone', dir: 'nope', run: PASS }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('dir（nope）が、この木に無い');
  });

  test('package.json があって node_modules が無い dir の確かめが落ちたら、依存を入れる注意を出す（review-3 の指摘 10）', () => {
    const r = repo([{ name: 'deps', dir: 'pkg', run: FAIL }]);
    mkdirSync(join(r.work, 'pkg'));
    writeFileSync(join(r.work, 'pkg', 'package.json'), '{"devDependencies":{"x":"1.0.0"}}');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.lines.join('\n')).toContain('pkg に node_modules が無い');
  });

  test('根で流す確かめが落ち、直下の folder（docs-site）に node_modules が無ければ、その folder を注意に出す（result-2 の残り）', () => {
    const r = repo([{ name: 'site', run: FAIL }]);
    mkdirSync(join(r.work, 'docs-site'));
    writeFileSync(join(r.work, 'docs-site', 'package.json'), '{"devDependencies":{"x":"1.0.0"}}');
    mkdirSync(join(r.work, 'generated'));
    writeFileSync(join(r.work, 'generated', 'package.json'), '{"name":"generated"}');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('docs-site に node_modules が無い');
    // 依存を書いていない package.json（生成物の置き場など）は拾わない（review-13）。
    expect(res.lines.join('\n')).not.toContain('generated');
  });

  test('submodule の指す commit がずれていれば、断る訳にその submodule と直し方を出す（result-2 の残り）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    const dir = mkdtempSync(join(tmpdir(), 'roster-push-sub-'));
    const sub = join(dir, 'sub.git');
    const subWork = join(dir, 'sub');
    sh(dir, 'init', '--quiet', '--bare', '-b', 'main', sub);
    sh(dir, 'clone', '--quiet', sub, subWork);
    sh(subWork, 'commit', '--quiet', '--allow-empty', '-m', 's1');
    sh(subWork, 'push', '--quiet', 'origin', 'HEAD:main');
    sh(r.work, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', sub, 'vendor/sub');
    sh(r.work, 'commit', '--quiet', '-m', 'add sub');
    sh(subWork, 'commit', '--quiet', '--allow-empty', '-m', 's2');
    sh(subWork, 'push', '--quiet', 'origin', 'HEAD:main');
    sh(join(r.work, 'vendor', 'sub'), 'pull', '--quiet', 'origin', 'main');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('submodule の vendor/sub は、指す commit が checkout とずれている');
    expect(res.lines.join('\n')).toContain('git submodule update --init --recursive');
  });

  test('--no-checks の空の訳と、commit の無い branch は断る（review-3 の指摘 6・8）', () => {
    const none = repo();
    expect(push(none.ctx, { cwd: none.work, noChecks: '  ' }).code).toBe(PUSH_EXIT.error);
    sh(none.work, 'checkout', '--quiet', '--orphan', 'empty');
    sh(none.work, 'rm', '-rq', '--cached', '.');
    const res = push(none.ctx, { cwd: none.work, noChecks: '試し' });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('commit が無い');
  });

  test('rebase した branch は --force-with-lease の時だけ上書きする', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
    sh(r.work, 'commit', '--quiet', '--amend', '-m', 'amended');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushFailed);
    expect(push(r.ctx, { cwd: r.work, forceWithLease: true }).code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('宣言が無ければ断り、--no-checks なら訳を記録して push する。宣言があれば --no-checks は断る', () => {
    const none = repo();
    expect(push(none.ctx, { cwd: none.work }).code).toBe(PUSH_EXIT.error);
    expect(push(none.ctx, { cwd: none.work, noChecks: '試し' }).code).toBe(PUSH_EXIT.pushed);
    expect(none.records().at(-1)).toMatchObject({ result: 'pushed', noChecks: '試し', checks: [] });
    const declared = repo([{ name: 'one', run: PASS }]);
    expect(push(declared.ctx, { cwd: declared.work, noChecks: '外したい' }).code).toBe(PUSH_EXIT.error);
  });

  test('--tag: origin の既定の branch に在る commit の tag だけ push する', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'tag', 'v0.0.1', 'main');
    expect(push(r.ctx, { cwd: r.work, tag: 'v0.0.1' }).code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/tags/v0.0.1')).toBe(sh(r.work, 'rev-parse', 'main'));
    sh(r.work, 'tag', 'v0.0.2', 'HEAD');
    expect(push(r.ctx, { cwd: r.work, tag: 'v0.0.2' }).code).toBe(PUSH_EXIT.error);
    expect(remoteSha(r, 'refs/tags/v0.0.2')).toBeUndefined();
    expect(push(r.ctx, { cwd: r.work, tag: 'v9' }).code).toBe(PUSH_EXIT.error);
  });

  test('remote が応えなければ 2（何も push しない）。言葉の設定が日本語でも、訳は fatal の行', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'remote', 'set-url', 'origin', join(r.remote, 'missing'));
    // 日本語の言葉の設定では、git 2.98.0 が行の頭の fatal: まで「致命的 :」に訳し、訳の行を取り違えた（AI-120。台帳 #2394）。
    // CI の git は日本語に訳さないので、打った git が全て誤りの文の言葉を C で受け取ったかも見る（LC_ALL は外し、字の分類は親のまま）。
    vi.stubEnv('LANG', 'ja_JP.UTF-8');
    vi.stubEnv('LC_ALL', 'ja_JP.UTF-8');
    vi.stubEnv('LANGUAGE', 'ja');
    const envs: (string | undefined)[][] = [];
    const real = r.ctx.exec;
    r.ctx = { ...r.ctx, exec: (cmd, args, options) => {
      if (cmd === 'git') envs.push([options?.env?.LC_MESSAGES, options?.env?.LC_ALL, options?.env?.LC_CTYPE]);
      return real(cmd, args, options);
    } };
    let res: ReturnType<typeof push>;
    try {
      res = push(r.ctx, { cwd: r.work });
    }
    finally {
      vi.unstubAllEnvs();
    }
    expect(envs.length).toBeGreaterThan(0);
    expect(envs.every(([messages, all, ctype]) => messages === 'C' && all === undefined && ctype === 'ja_JP.UTF-8')).toBe(true);
    expect(res.code).toBe(PUSH_EXIT.pushFailed);
    // 訳は最後の行（and the repository exists.）でなく fatal の行。git の出力も全て出し、記録に残す（AI-74）。
    expect(res.lines[0]).toContain('does not appear to be a git repository');
    expect(res.lines.join('\n')).toContain('  git| Please make sure you have the correct access rights');
    expect(r.records().at(-1)?.stderr?.some(l => l.includes('Could not read from remote repository'))).toBe(true);
  });

  // git push の落ち（AI-74。台帳 #1014・#1038: 確かめの後の git push が「failed to push some refs」で 1 度落ち、打ち直すと通った）。
  // 1 度目の git push を落ちたことにする exec（then があれば、落とす前に実に打つ: 届いたのに落ちたと言う形）。打った push の数も数える。
  const REMOTE_REJECTED = 'To github.com:o/r.git\n ! [remote rejected] b -> b (cannot lock ref \'refs/heads/b\')\nerror: failed to push some refs to \'github.com:o/r.git\'\n';
  function failingPush(r: Repo, stderr: string, times = 1, reach = false): { pushes: () => number } {
    let n = 0;
    r.ctx = {
      ...r.ctx,
      exec: (cmd, args, options) => {
        if (cmd !== 'git' || args[0] !== 'push') return exec(cmd, args, options);
        n += 1;
        if (n > times) return exec(cmd, args, options);
        if (reach) exec(cmd, args, options);
        return { status: 1, stdout: '', stderr };
      },
    };
    return { pushes: () => n };
  }

  test('git push が訳の分かる断りでなく 1 度落ちたら、待って打ち直して push する。1 度目の訳と出力を出し、記録の retry に残す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    const f = failingPush(r, REMOTE_REJECTED);
    const res = push(r.ctx, { cwd: r.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(f.pushes()).toBe(2);
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
    const out = res.lines.join('\n');
    expect(out).toContain('git push が 1 度落ちた（確かめは通った）: ! [remote rejected] b -> b (cannot lock ref');
    expect(out).toContain('  git| error: failed to push some refs');
    expect(out).toContain('打ち直して通った');
    expect(r.records().at(-1)).toMatchObject({ result: 'pushed', retry: { outcome: 'pushed', first: REMOTE_REJECTED.trim().split('\n') } });
    expect(sh(r.work, 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/b');
  });

  test('打ち直しも落ちたら 2。両方の出力を出し、訳の行は「failed to push some refs」でない行にする', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    const f = failingPush(r, REMOTE_REJECTED, 2);
    const res = push(r.ctx, { cwd: r.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushFailed);
    expect(f.pushes()).toBe(2);
    expect(res.lines.join('\n')).toContain('git push が、打ち直しでも落ちた（確かめは通った）: ! [remote rejected]');
    expect(r.records().at(-1)).toMatchObject({ result: 'push-failed', reason: '! [remote rejected] b -> b (cannot lock ref \'refs/heads/b\')', retry: { outcome: 'push-failed' } });
    expect(r.records().at(-1)?.stderr).toEqual(REMOTE_REJECTED.trim().split('\n'));
  });

  test('1 度目が remote に届いていたら、打ち直さず push 済みにする（upstream も付ける）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    const f = failingPush(r, 'error: failed to push some refs to \'x\'\n', 1, true);
    const res = push(r.ctx, { cwd: r.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(f.pushes()).toBe(1);
    expect(res.lines.join('\n')).toContain('1 度目が届いていた');
    expect(r.records().at(-1)).toMatchObject({ result: 'pushed', retry: { outcome: 'already' } });
    // 打ち直していないので、2 度目の出力は無い（review-3）。
    expect(r.records().at(-1)?.retry?.second).toBeUndefined();
    expect(sh(r.work, 'rev-parse', '--abbrev-ref', '@{u}')).toBe('origin/b');
  });

  test('打ち直しが落ちても、1 度目が届いていた（さっきは ls-remote が読めなかった）なら push 済みにする（review-1 の提案 3）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    let lsRemote = 0;
    let pushes = 0;
    r.ctx = {
      ...r.ctx,
      exec: (cmd, args, options) => {
        if (cmd === 'git' && args[0] === 'ls-remote' && args.includes('refs/heads/b') && ++lsRemote === 1) return { status: 128, stdout: '', stderr: 'fatal: unable to access\n' };
        if (cmd !== 'git' || args[0] !== 'push') return exec(cmd, args, options);
        pushes += 1;
        // 1 度目は届かずに落ち、2 度目は届いたのに落ちたと言う。
        if (pushes === 2) exec(cmd, args, options);
        return { status: 1, stdout: '', stderr: 'error: failed to push some refs to \'x\'\n' };
      },
    };
    const res = push(r.ctx, { cwd: r.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(pushes).toBe(2);
    expect(r.records().at(-1)).toMatchObject({ result: 'pushed', retry: { outcome: 'already', second: ['error: failed to push some refs to \'x\''] } });
  });

  test('記録には git の出力を 20 行より多く残し、画面には終わりの 20 行を出す（review-1 の提案 5）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    const long = ['remote: error: GH013: Repository rule violations found', ...Array.from({ length: 30 }, (_, i) => `remote: - line ${i}`), ' ! [remote rejected] b -> b (push declined due to repository rule violations)', 'error: failed to push some refs to \'x\''].join('\n');
    const f = failingPush(r, long, 2);
    const res = push(r.ctx, { cwd: r.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushFailed);
    expect(f.pushes()).toBe(1);
    expect(r.records().at(-1)?.stderr).toHaveLength(33);
    expect(res.lines.filter(l => l.startsWith('  git| '))).toHaveLength(20);
  });

  test('branch の名に declined を含んでも、一時の落ちは打ち直す。認証の落ちは打ち直さない（review-1 の提案 1・2）', () => {
    const named = repo([{ name: 'one', run: PASS }]);
    const f = failingPush(named, 'To x\n ! [remote rejected] t-1/declined -> t-1/declined (cannot lock ref \'refs/heads/t-1/declined\')\nerror: failed to push some refs to \'x\'\n');
    expect(push(named.ctx, { cwd: named.work, retryDelayMs: 0 }).code).toBe(PUSH_EXIT.pushed);
    expect(f.pushes()).toBe(2);
    const denied = repo([{ name: 'one', run: PASS }]);
    const g = failingPush(denied, 'git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n', 2);
    expect(push(denied.ctx, { cwd: denied.work, retryDelayMs: 0 }).code).toBe(PUSH_EXIT.pushFailed);
    expect(g.pushes()).toBe(1);
  });

  test('remote が先に進んだ（rejected）・hook が断った（declined）落ちは、打ち直さない', () => {
    const moved = repo([{ name: 'one', run: PASS }]);
    expect(push(moved.ctx, { cwd: moved.work }).code).toBe(PUSH_EXIT.pushed);
    sh(moved.work, 'commit', '--quiet', '--amend', '-m', 'amended');
    const counted = failingPush(moved, '', 0);
    const res = push(moved.ctx, { cwd: moved.work, retryDelayMs: 0 });
    expect(res.code).toBe(PUSH_EXIT.pushFailed);
    expect(counted.pushes()).toBe(1);
    expect(res.lines.join('\n')).toContain('! [rejected]');
    expect(moved.records().at(-1)?.retry).toBeUndefined();
    const declined = repo([{ name: 'one', run: PASS }]);
    const f = failingPush(declined, ' ! [remote rejected] b -> b (pre-receive hook declined)\nerror: failed to push some refs to \'x\'\n', 2);
    expect(push(declined.ctx, { cwd: declined.work, retryDelayMs: 0 }).code).toBe(PUSH_EXIT.pushFailed);
    expect(f.pushes()).toBe(1);
  });

  /** 空の remote（main がまだ無い）と、main に初めの commit を作った clone（台帳 #531 の空の repo の初めの push）。 */
  function emptyRepo(checks?: unknown[]): Repo {
    const dir = mkdtempSync(join(tmpdir(), 'roster-push-empty-'));
    const remote = join(dir, 'remote.git');
    const work = join(dir, 'work');
    sh(dir, 'init', '--quiet', '--bare', '-b', 'main', remote);
    sh(dir, 'clone', '--quiet', remote, work);
    sh(work, 'checkout', '--quiet', '-b', 'main');
    mkdirSync(join(work, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(work, '.claude', 'roles', 'config.jsonc'), configText(checks));
    sh(work, 'add', '.claude/roles/config.jsonc');
    sh(work, 'commit', '--quiet', '-m', 'init');
    const w = world();
    const ctx: Context = { ...w.role('t-x', 'file:swe'), exec };
    return { remote, work, ctx, records: () => ctx.state.lines<PushRecord>(PUSH_LOG) };
  }

  test('origin に main がまだ無い空の repo では、main の上から、push する commit の一覧で確かめて初めの push をする', () => {
    const r = emptyRepo([{ name: 'one', run: PASS }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/main')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
    expect(res.lines.join('\n')).toContain('確かめの一覧の差（origin に main がまだ無い（初めの push）ので、空の一覧と比べて）: 足した: one');
    expect(r.records().at(-1)?.configDiff).toEqual({ base: 'none', removed: [], changed: [], added: ['one'] });
  });

  test('空の repo で宣言が無ければ断り、--no-checks なら初めの push をする', () => {
    const r = emptyRepo();
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.error);
    expect(push(r.ctx, { cwd: r.work, noChecks: '初めの push' }).code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/main')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('空の repo でも確かめが落ちれば push しない。tag は断る', () => {
    const r = emptyRepo([{ name: 'bad', run: FAIL }]);
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.failed);
    expect(remoteSha(r, 'refs/heads/main')).toBeUndefined();
    sh(r.work, 'tag', 'v0.0.1');
    expect(push(r.ctx, { cwd: r.work, tag: 'v0.0.1' }).code).toBe(PUSH_EXIT.error);
  });

  test('空の repo の初めの push を main でない branch から打てば断る（その branch が既定の branch になるため。review-5 の指摘 2）', () => {
    const r = emptyRepo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', '-b', 't-x/impl');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('初めの push は main の上から打つ');
    expect(remoteSha(r, 'refs/heads/t-x/impl')).toBeUndefined();
  });

  test('中身の在る remote で main だけが無い（手元の origin/HEAD が古い）時は、初めの push とみなさず 2（review-5 の指摘 1）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'roster-push-trunk-'));
    const remote = join(dir, 'remote.git');
    const work = join(dir, 'work');
    sh(dir, 'init', '--quiet', '--bare', '-b', 'trunk', remote);
    sh(dir, 'clone', '--quiet', remote, work);
    sh(work, 'checkout', '--quiet', '-b', 'trunk');
    writeFileSync(join(work, 'a.txt'), 'a\n');
    sh(work, 'add', 'a.txt');
    sh(work, 'commit', '--quiet', '-m', 'init');
    sh(work, 'push', '--quiet', '-u', 'origin', 'trunk');
    // 既定の branch の名を替える前の clone の形: 手元の origin/HEAD が、もう無い origin/main を指す。
    sh(work, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
    sh(work, 'checkout', '--quiet', '-b', 'main');
    const w = world();
    const ctx: Context = { ...w.role('t-x', 'file:swe'), exec };
    expect(push(ctx, { cwd: work, noChecks: '試し' }).code).toBe(PUSH_EXIT.pushFailed);
    expect(exec('git', ['rev-parse', '--verify', '--quiet', 'refs/heads/main'], { cwd: remote }).status).not.toBe(0);
  });

  test('git の worktree の外では断る', () => {
    const w = world();
    const res = push({ ...w.role('t-x', 'file:swe'), exec }, { cwd: mkdtempSync(join(tmpdir(), 'roster-push-out-')) });
    expect(res.code).toBe(PUSH_EXIT.error);
  });
});

describe('push の欄を読む', () => {
  test('無ければ undefined、形が違えば訳を投げる', () => {
    expect(parsePushChecks('{"tracker":"none"}', 'x')).toBeUndefined();
    expect(parsePushChecks('{"push":{"checks":[{"name":"a","run":["true"]}]}}', 'x')).toEqual([{ name: 'a', run: ['true'] }]);
    expect(() => parsePushChecks('{"push":{"checks":[]}}', 'x')).toThrow('checks');
    expect(() => parsePushChecks('{"push":{"checks":[{"name":"a","run":"true"}]}}', 'x')).toThrow('run');
    expect(() => parsePushChecks('{"push":{"checks":[{"name":"a","run":["t"],"dir":"../x"}]}}', 'x')).toThrow('dir');
    expect(() => parsePushChecks('{"push":{"checks":[{"name":"a","run":["t"]},{"name":"a","run":["t"]}]}}', 'x')).toThrow('2 つ');
  });
});

describe('確かめを 2 列で流す（lane: side。local-28）', () => {
  /** file ができるまで待つ確かめ（5 秒で諦めて落ちる）。順に流すと、相手がまだ流れていないので落ちる。 */
  const waitsFor = (file: string): string[] => ['node', '-e', `const fs=require('fs');const t=Date.now();(function w(){if(fs.existsSync(${JSON.stringify(file)}))process.exit(0);if(Date.now()-t>5000){console.log('相手が来ない');process.exit(9)}setTimeout(w,20)})()`];
  const touches = (file: string): string[] => ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(file)},'')`];
  const marks = (): string => mkdtempSync(join(tmpdir(), 'roster-lane-'));
  const logDirOf = (rec: PushRecord | undefined): string => dirname(rec?.checks.find(c => c.log !== undefined)?.log ?? '');

  test('横の列の確かめは、主の列と同じ時に流れ、結果は設定の順に出て、記録に列と全体の秒が残る', () => {
    const d = marks();
    // 主の列は横の印を待ち、横の列は主の印を待つ: 同じ時に流れていなければ、どちらかが落ちる。
    const r = repo([
      { name: 'lint', run: ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(join(d, 'side'))},'');${waitsFor(join(d, 'main'))[2] as string}`], lane: 'side' },
      { name: 'test', run: ['node', '-e', `require('fs').writeFileSync(${JSON.stringify(join(d, 'main'))},'');${waitsFor(join(d, 'side'))[2] as string}`] },
      { name: 'fmt', run: PASS, lane: 'side' },
    ]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.lines.join('\n')).not.toContain('落ちた');
    expect(res.code).toBe(PUSH_EXIT.pushed);
    const verdicts = res.lines.filter(l => l.startsWith('通った: '));
    expect(verdicts.map(l => l.slice(5, l.indexOf('（')))).toEqual(['lint', 'test', 'fmt']);
    expect(res.lines.join('\n')).toMatch(/2 列で流した: 主の列 test／横の列 lint・fmt（確かめの全体 \d+ 秒・1 分の load の最大 [\d.]+）/);
    const rec = r.records().at(-1);
    expect(rec).toMatchObject({ result: 'pushed', checks: [{ name: 'lint', code: 0, lane: 'side' }, { name: 'test', code: 0 }, { name: 'fmt', code: 0, lane: 'side' }], lanes: { mode: 'two', side: ['lint', 'fmt'], loadStart: 0 } });
    expect(rec?.checks[1]?.lane).toBeUndefined();
    expect(rec?.lanes?.loadMax).toEqual(expect.any(Number));
    expect(rec?.checksSeconds).toEqual(expect.any(Number));
  });

  test('横の列の確かめが落ちれば push せず 10。落ちた log の終わりを今と同じ形で出し、記録に log の path を残す', () => {
    const r = repo([{ name: 'test', run: PASS }, { name: 'lint', run: FAIL, lane: 'side' }, { name: 'fmt', run: PASS, lane: 'side' }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    const out = res.lines.join('\n');
    expect(out).toContain('落ちた: lint（終了コード 3');
    expect(out).toContain('通った: fmt');
    expect(out).toMatch(/--- lint の出力の終わり（全部は .*lint\.log）\nboom-line/);
    expect(out).toContain('push していない: 確かめ 1 つが落ちた（lint）');
    const rec = r.records().at(-1);
    expect(rec?.checks.find(c => c.name === 'lint')).toMatchObject({ code: 3, lane: 'side' });
    expect(rec?.checks.find(c => c.name === 'lint')?.log).toMatch(/lint\.log$/);
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
  });

  test('主の列が落ちても、横の列の終わりを待って、全ての結果を出す', () => {
    const r = repo([{ name: 'lint', run: PASS, lane: 'side' }, { name: 'test', run: FAIL }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('通った: lint');
    expect(res.lines.join('\n')).toContain('落ちた: test（終了コード 3');
  });

  test('確かめを流し始める時の load が 20 以上なら、横を起こさずに設定の順に流し、記録に残す', () => {
    const d = marks();
    // 順に流れるなら、lint は test より先に終わる（test の印はまだ無い）。
    const r = repo([{ name: 'lint', run: touches(join(d, 'lint')), lane: 'side' }, { name: 'test', run: waitsFor(join(d, 'lint')) }]);
    const res = push(r.ctx, { cwd: r.work, load: () => 25 });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('順に流した（横の列を起こさなかった）: 確かめを流し始める時の 1 分の load が 25（20 以上）');
    expect(res.lines.join('\n')).not.toContain('2 列で流した');
    const rec = r.records().at(-1);
    expect(rec?.lanes).toEqual({ mode: 'sequential', side: ['lint'], loadStart: 25, reason: '確かめを流し始める時の 1 分の load が 25（20 以上）' });
    expect(rec?.checks.every(c => c.lane === undefined)).toBe(true);
  });

  test('横の列の確かめが時間切れになったら落ちた（時間切れ）にし、止めた後に孫を残さない', () => {
    const d = marks();
    const pidFile = join(d, 'pid');
    // 確かめ（sh）が孫（sleep）を起こして待つ。sh を止めても孫は残るので、group ごと片付けるのを見る。
    const r = repo([{ name: 'test', run: PASS }, { name: 'slow', run: ['sh', '-c', `sleep 60 & echo $! > ${pidFile}; wait`], lane: 'side', timeoutSeconds: 1 }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('落ちた: slow（終了コード 124');
    expect(res.lines.join('\n')).toContain('時間切れ');
    expect(r.records().at(-1)?.checks.find(c => c.name === 'slow')).toMatchObject({ timedOut: true, lane: 'side' });
    const grandchild = Number(readFileSync(pidFile, 'utf8').trim());
    const gone = (): boolean => exec('ps', ['-o', 'stat=', '-p', String(grandchild)]).stdout.trim() === '';
    for (let i = 0; i < 50 && !gone(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    expect(gone()).toBe(true);
  });

  test('横の列の子は、結果を log の folder の side.jsonc に置く（確かめごとの log は今と同じ path）', () => {
    const r = repo([{ name: 'test', run: PASS }, { name: 'lint', run: FAIL, lane: 'side' }]);
    push(r.ctx, { cwd: r.work });
    const dir = logDirOf(r.records().at(-1));
    expect(existsSync(join(dir, 'side.jsonc'))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'side.jsonc'), 'utf8'))).toMatchObject({ done: true, results: [{ name: 'lint', code: 3 }] });
    expect(readFileSync(join(dir, 'lint.log'), 'utf8')).toContain('boom-line');
  });

  test('横の列の file は、状態の folder の *.json の名替え（migrateLegacyJson）に当たらない名で置く', () => {
    // どの roster の命令も、起きる時に状態の folder の *.json を *.jsonc に替える。流している間に替えられると、親が結果を読めない。
    const r = repo([{ name: 'test', run: PASS }, { name: 'lint', run: PASS, lane: 'side' }]);
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
    const dir = join(r.ctx.state.dir, 'push');
    const names = exec('find', [dir, '-type', 'f']).stdout.trim().split('\n').map(f => f.split('/').at(-1) ?? '');
    expect(names).toContain('side.jsonc');
    expect(names.filter(n => n.endsWith('.json'))).toEqual([]);
  });

  test('横の列も、起こす前に待ちの門を通る: 1 分の load が 40 以上の間は、横の列を起こさずに待つ（review-9 の指摘 1）', () => {
    const d = marks();
    const r = repo([{ name: 'lint', run: touches(join(d, 'lint')), lane: 'side' }, { name: 'test', run: PASS }]);
    const w = r.w as World;
    let load = 55;
    let startedWhileWaiting = false;
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => load,
      waitSleep: (ms) => {
        w.pass(ms);
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
        startedWhileWaiting = existsSync(join(d, 'lint'));
        load = 12;
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(startedWhileWaiting).toBe(false);
    expect(w.printed[0]).toMatch(/^待つ: 環境が混んでいる（1 分の load 55。40 以上の間は待つ）。次の確かめ lint の前。/);
    expect(r.records().at(-1)).toMatchObject({ lanes: { mode: 'two', loadStart: 12 }, waited: { seconds: 30 } });
  });

  test('横の列の確かめが落ちた後は、主の列が待つ訳に当たっても上限まで待たずに止める（review-9 の指摘 2）', () => {
    const r = repo([{ name: 'lint', run: FAIL, lane: 'side' }, vitestCheck('test')]);
    const w = r.w as World;
    w.procs.listed = [{ pid: 9000, ppid: 1, args: 'vitest run' }];
    let sleeps = 0;
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: (ms) => {
        w.pass(ms);
        // 待つ間に、横の列の lint が落ちる。
        if (++sleeps === 1) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
      },
    });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(sleeps).toBe(1);
    expect(res.lines.join('\n')).toContain('落ちた: lint（終了コード 3');
    expect(res.lines.join('\n')).toContain('残りの確かめ 1 つは、前の確かめが落ちた後に待つ訳');
    expect(r.records().at(-1)).toMatchObject({ result: 'failed', checks: [{ name: 'lint', code: 3, lane: 'side' }] });
  });

  /** pid の process が居なくなるまで待つ（5 秒まで）。 */
  const goneSoon = (pid: number): boolean => {
    const gone = (): boolean => exec('ps', ['-o', 'stat=', '-p', String(pid)]).stdout.trim().replace(/^Z.*/, '') === '';
    for (let i = 0; i < 50 && !gone(); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    return gone();
  };

  test('主の列が待ちの上限で止まったら、横の列を group ごと止め、終わっていた分だけを結果にする（review-9 の提案 4）', () => {
    const d = marks();
    const pidFile = join(d, 'pid');
    const r = repo([{ name: 'fast', run: PASS, lane: 'side' }, { name: 'slow', run: ['sh', '-c', `sleep 60 & echo $! > ${pidFile}; wait`], lane: 'side' }, vitestCheck('test')]);
    const w = r.w as World;
    w.procs.listed = [{ pid: 9000, ppid: 1, args: 'vitest run' }];
    let sleeps = 0;
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: (ms) => {
        w.pass(ms);
        // 初めの眠りで、横の列が fast を終えて slow に入るのを待つ。
        if (++sleeps === 1) for (let i = 0; i < 50 && !existsSync(pidFile); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
      },
    });
    expect(res.code).toBe(PUSH_EXIT.waitedOut);
    expect(res.lines.join('\n')).toContain('注意: 横の列を途中で止めた（主の列が待ちで止まった）');
    expect(r.records().at(-1)).toMatchObject({ result: 'waited-out', checks: [{ name: 'fast', code: 0, lane: 'side' }] });
    expect(r.records().at(-1)?.checks).toHaveLength(1);
    expect(goneSoon(Number(readFileSync(pidFile, 'utf8').trim()))).toBe(true);
  });

  test('roster push（親）が居なくなったら、横の列の子が気づいて、自分の group ごと止まる（review-9 の提案 4）', () => {
    const d = marks();
    const pidFile = join(d, 'pid');
    const spec = join(d, 'side-spec.jsonc');
    writeFileSync(spec, JSON.stringify({ root: d, logDir: d, checks: [{ name: 'slow', run: ['sh', '-c', `sleep 60 & echo $! > ${pidFile}; wait`] }] }));
    const runner = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'push-side-run.ts');
    // 偽の親: 子を新しい group で起こし、子の pid を出して、すぐ終わる。
    const parent = exec(process.execPath, ['-e', `const c=require('child_process').spawn(process.execPath,[${JSON.stringify(runner)},${JSON.stringify(spec)}],{detached:true,stdio:'ignore'});c.unref();console.log(c.pid);setTimeout(()=>process.exit(0),1500)`]);
    const child = Number(parent.stdout.trim());
    expect(child).toBeGreaterThan(0);
    expect(existsSync(pidFile)).toBe(true);
    expect(goneSoon(child)).toBe(true);
    expect(goneSoon(Number(readFileSync(pidFile, 'utf8').trim()))).toBe(true);
  });

  test('全て横の列（主の列が無い）なら、列に分けずに順に流す', () => {
    const r = repo([{ name: 'a', run: PASS, lane: 'side' }, { name: 'b', run: PASS, lane: 'side' }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).not.toContain('2 列で流した');
    expect(r.records().at(-1)?.lanes).toBeUndefined();
  });

  test('重い種の確かめを横の列に書くと断る。lane は side だけ', () => {
    expect(() => parsePushChecks(JSON.stringify({ push: { checks: [{ name: 't', run: ['vitest', 'run'], lane: 'side' }] } }), 'x')).toThrow('横の列（lane: side）に書けない');
    expect(() => parsePushChecks(JSON.stringify({ push: { checks: [{ name: 't', run: ['cargo', 'test'], lane: 'side' }] } }), 'x')).toThrow('重い種（cargo）');
    expect(() => parsePushChecks(JSON.stringify({ push: { checks: [{ name: 't', run: ['true'], lane: 'main' }] } }), 'x')).toThrow('lane は "side" だけ');
    expect(parsePushChecks(JSON.stringify({ push: { checks: [{ name: 't', run: ['true'], lane: 'side' }] } }), 'x')).toEqual([{ name: 't', run: ['true'], lane: 'side' }]);
    const r = repo([{ name: 'ok', run: PASS }]);
    writeFileSync(join(r.work, '.claude', 'roles', 'config.jsonc'), configText([{ name: 'ok', run: PASS }, { ...vitestCheck('t'), lane: 'side' }]));
    sh(r.work, 'commit', '--quiet', '-am', 'lane');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.join('\n')).toContain('横の列（lane: side）に書けない');
  });

  test('lane を足した・外した確かめは、一覧の差に「変えた」と出る', () => {
    const r = repo([{ name: 'test', run: PASS }, { name: 'lint', run: PASS }]);
    writeFileSync(join(r.work, '.claude', 'roles', 'config.jsonc'), configText([{ name: 'test', run: PASS }, { name: 'lint', run: PASS, lane: 'side' }]));
    sh(r.work, 'commit', '--quiet', '-am', 'lane');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).toContain('変えた: lint（lane）');
  });

  test('並べの数を絞った試験の命令も、vitest の種と読む（環境で 1 本ずつの数えに入る）', () => {
    expect(checkKind({ name: 't', run: ['pnpm', 'exec', 'vitest', 'run', '--maxWorkers=4'] })).toBe('vitest');
    expect(checkKind({ name: 't', run: ['pnpm', 'test'] })).toBe('vitest');
  });
});

describe('git の誤りの出力を読む（AI-74）', () => {
  test('訳の行は、ref の断り・fatal・error（failed to push some refs を除く）・remote の誤りの順に探し、無ければ最後の行', () => {
    expect(gitReason('To x\n ! [rejected]        b -> b (fetch first)\nerror: failed to push some refs to \'x\'\nhint: Updates were rejected\n')).toBe('! [rejected]        b -> b (fetch first)');
    expect(gitReason('fatal: unable to access \'https://x/\': The requested URL returned error: 502\n')).toBe('fatal: unable to access \'https://x/\': The requested URL returned error: 502');
    expect(gitReason('remote: fatal error in commit_refs\nTo x\nerror: failed to push some refs to \'x\'\n')).toBe('remote: fatal error in commit_refs');
    expect(gitReason('error: failed to push some refs to \'x\'\n')).toBe('error: failed to push some refs to \'x\'');
    expect(gitReason('')).toBe('');
  });

  test('rejected（remote が先に進んだ・lease が古い）と declined（hook・決まり）だけは打ち直さない', () => {
    expect(pushRetryable(' ! [rejected]        b -> b (non-fast-forward)\n')).toBe(false);
    expect(pushRetryable(' ! [rejected]        b -> b (stale info)\n')).toBe(false);
    expect(pushRetryable(' ! [remote rejected] b -> b (push declined due to repository rule violations)\n')).toBe(false);
    expect(pushRetryable(' ! [remote rejected] b -> b (cannot lock ref \'refs/heads/b\')\n')).toBe(true);
    expect(pushRetryable('remote: fatal error in commit_refs\nerror: failed to push some refs to \'x\'\n')).toBe(true);
    expect(pushRetryable('error: failed to push some refs to \'x\'\n')).toBe(true);
    expect(pushRetryable('To x\n ! [remote rejected] declined -> declined (Internal Server Error)\n')).toBe(true);
    expect(pushRetryable('remote: error: GH013: Repository rule violations found for refs/heads/b.\n')).toBe(false);
    expect(pushRetryable('ERROR: Permission to o/r.git denied to someone.\nfatal: Could not read from remote repository.\n')).toBe(false);
    expect(pushRetryable('fatal: Authentication failed for \'https://github.com/o/r.git/\'\n')).toBe(false);
    expect(pushRetryable(' ! [remote rejected] b -> b (refusing to allow an OAuth App to create or update workflow `.github/workflows/x.yml` without `workflow` scope)\n')).toBe(false);
  });
});

describe('重い確かめの重なりを待つ（t-7pju）', () => {
  const vitests = (n: number) => Array.from({ length: n }, (_, i) => ({ pid: 9000 + i, ppid: 1, args: 'vitest run' }));
  const worldOf = (r: Repo): World => r.w as World;

  test('ほかの vitest が 1 本でも在る間は vitest の確かめを流さずに待ち、無くなったら流して push する（待つ行はその場で出し、記録に残す。local-11）', () => {
    const r = repo([vitestCheck('one'), vitestCheck('two')]);
    const w = worldOf(r);
    w.procs.listed = vitests(1);
    let slept = 0;
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: (ms) => {
        w.pass(ms);
        if (++slept === 2) w.procs.listed = [];
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(w.printed[0]).toMatch(/^待つ: ほかの重い確かめ（vitest 1 本: pid 9000。vitest は環境で 1 本ずつ）。次の確かめ one の前。/);
    expect(w.printed[1]).toBe('空いた: 1 分待った。one を流す');
    expect(res.lines.some(l => l.startsWith('待つ:'))).toBe(false);
    expect(r.records()[0]).toMatchObject({ result: 'pushed', waited: { seconds: 60, lines: [w.printed[0], w.printed[1]] } });
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('待ちの上限を過ぎたら、push せずに 20 で終わる', () => {
    const r = repo([vitestCheck('one'), vitestCheck('two')]);
    const w = worldOf(r);
    w.procs.listed = vitests(3);
    const res = push(r.ctx, { cwd: r.work, load: () => 1, waitSleep: ms => w.pass(ms) });
    expect(res.code).toBe(PUSH_EXIT.waitedOut);
    expect(res.lines.at(-1)).toMatch(/^push していない: 待ちの上限を過ぎた（この push で 60 分待った。/);
    expect(r.records()[0]).toMatchObject({ result: 'waited-out', code: 20, checks: [], waited: { seconds: 3600 } });
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
  });

  test('前の確かめが落ちた後に待つ訳が出たら、待たずに 10 で返し、流していない確かめの数と訳を出す（local-11 の review-1 の指摘 1）', () => {
    const r = repo([{ name: 'one', run: FAIL }, vitestCheck('two'), vitestCheck('three')]);
    const w = worldOf(r);
    // one（重い種でない）は数えずに流し、その後は vitest が 1 本のまま（時間切れの孫の残り物など）。
    w.procs.listed = vitests(1);
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: () => {
        throw new Error('待った');
      },
    });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines).toContain('残りの確かめ 2 つは、前の確かめが落ちた後に待つ訳（ほかの重い確かめ（vitest 1 本: pid 9000。vitest は環境で 1 本ずつ））が出たので、待たずに流していない');
    expect(res.lines.at(-1)).toMatch(/^push していない: 確かめ 1 つが落ちた（one）/);
    expect(r.records()[0]).toMatchObject({ result: 'failed', code: 10, checks: [{ name: 'one', code: 3 }] });
    expect(r.records()[0]?.waited).toBeUndefined();
  });

  test('前の確かめが通っていれば、待ちが上限を過ぎた後の 20 のまま（落ちた確かめが無い push は待つ）', () => {
    const r = repo([{ name: 'one', run: PASS }, vitestCheck('two')]);
    const w = worldOf(r);
    w.procs.listed = vitests(1);
    const res = push(r.ctx, { cwd: r.work, load: () => 1, waitSleep: ms => w.pass(ms) });
    expect(res.code).toBe(PUSH_EXIT.waitedOut);
    expect(r.records()[0]).toMatchObject({ result: 'waited-out', checks: [{ name: 'one', code: 0 }], waited: { seconds: 3600 } });
  });

  test('種の違う確かめは並ぶ: vitest が流れていても、重い種でない確かめは待たない（cargo の確かめが vitest で待たないのは push-wait.test.ts の room の試験）', () => {
    const r = repo([{ name: 'lint', run: PASS }]);
    worldOf(r).procs.listed = vitests(3);
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: () => {
        throw new Error('待った');
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
  });

  test('1 分の load が 40 以上の間は、どの確かめの前でも待つ（local-11）', () => {
    const r = repo([{ name: 'lint', run: PASS }]);
    const w = worldOf(r);
    let load = 55;
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => load,
      waitSleep: (ms) => {
        w.pass(ms);
        load = 12;
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(w.printed[0]).toMatch(/^待つ: 環境が混んでいる（1 分の load 55。40 以上の間は待つ）。次の確かめ lint の前。/);
    expect(r.records()[0]).toMatchObject({ waited: { seconds: 30 } });
  });

  test('重い種の確かめの回を、流した重い命令の記録（roster heavy runs）に push の流し方で書く。重い種でない確かめは書かない（local-11）', () => {
    const r = repo([{ name: 'lint', run: PASS }, vitestCheck('test'), { name: 'bad', ...vitestCheck('bad'), run: ['vitest', 'nope'], env: { PATH: '/nonexistent' } }]);
    const res = push(r.ctx, { cwd: r.work, load: () => 7.256 });
    expect(res.code).toBe(PUSH_EXIT.failed);
    const runs = readRuns(permitsDir(r.ctx));
    expect(runs.starts.map(s => s.command)).toEqual(['vitest run', 'vitest nope']);
    const [ok, bad] = runs.starts;
    expect(ok).toMatchObject({ type: 'start', mode: 'push', kind: 'vitest', key: 't-x', load: 7.26, dir: '.', shape: 'vitest run', worktree: realpathSync(r.work) });
    expect(ok?.pid).toBeUndefined();
    expect(runs.ends.get(ok?.id ?? '')).toMatchObject({ type: 'end', status: 0 });
    expect(runs.ends.get(bad?.id ?? '')).toMatchObject({ status: 127 });
  });

  test('割り当ての記録に読めない行が在っても待たずに確かめを流して push し、1 行で知らせる（local-32。前は直されるまで待ち、60 分で 20 を返し、打ち直してもまた待った）', () => {
    const r = repo([{ name: 'lint', run: PASS }, vitestCheck('test')]);
    const w = worldOf(r);
    mkdirSync(permitsDir(r.ctx), { recursive: true });
    writeFileSync(join(permitsDir(r.ctx), PERMITS_FILE), `${PERMITS_HEAD}\n- 2026-12-31T01:00:00Z 〜 2026-12-31T0\n`);
    const res = push(r.ctx, {
      cwd: r.work,
      load: () => 1,
      waitSleep: () => {
        throw new Error('待った');
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(w.printed.filter(l => l.includes('読めない行'))).toEqual([expect.stringMatching(/^割り当ての記録（.*load-permits\.md）の読めない行 1 つを飛ばして読む（初めの行: - 2026-12-31T01:00:00Z 〜 2026-12-31T0）。/)]);
    expect(r.records()[0]).toMatchObject({ result: 'pushed', waited: { seconds: 0 } });
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('確かめを流さない push（宣言の無い repo の --no-checks）は待たない', () => {
    const r = repo();
    worldOf(r).procs.listed = vitests(5);
    const res = push(r.ctx, {
      cwd: r.work,
      noChecks: '試し',
      waitSleep: () => {
        throw new Error('待った');
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
  });
});

describe('共有の target の前に source を touch する（t-7je3）', () => {
  const OLD = new Date('2000-01-01T00:00:00Z');
  // 試験の中で置いた値を、次の試験に残さない（流す人の値は、file の頭の beforeAll で外してある）。
  afterEach(() => {
    for (const k of CARGO_KEYS) delete process.env[k];
  });

  /** 追われた a.txt と、追われていない u.txt の時刻を古くした repo。 */
  function aged(checks: unknown[]): Repo {
    const r = repo(checks);
    writeFileSync(join(r.work, 'u.txt'), 'u\n');
    for (const f of ['a.txt', 'u.txt', '.claude/roles/config.jsonc']) utimesSync(join(r.work, f), OLD, OLD);
    return r;
  }
  const mtime = (r: Repo, f: string): number => statSync(join(r.work, f)).mtimeMs;
  const outside = (): string => join(mkdtempSync(join(tmpdir(), 'roster-shared-target-')), 'target');

  test('roster push の環境の CARGO_TARGET_DIR が worktree の外なら、確かめの前に追われた file を全て touch し、1 行と記録を出す', () => {
    const r = aged([{ name: 'one', run: PASS }]);
    const dir = outside();
    process.env.CARGO_TARGET_DIR = dir;
    // 時刻は実の時計で取る（試験の周りの ctx.now は 2026-11-20 に止まっているので、それで打つと作り済みより古くなる。review-1 の指摘 4）。
    const start = Math.floor(Date.now() / 1000) * 1000;
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(mtime(r, 'a.txt')).toBeGreaterThanOrEqual(start);
    expect(mtime(r, '.claude/roles/config.jsonc')).toBeGreaterThan(OLD.getTime());
    // 追われていない file は触らない。
    expect(mtime(r, 'u.txt')).toBe(OLD.getTime());
    const out = res.lines.join('\n');
    expect(out).toContain('touch した: 追われた file 2 つ');
    expect(out).toContain('確かめ one');
    // touch の行は、確かめの行より先に出る。
    expect(out.indexOf('touch した')).toBeLessThan(out.indexOf('通った: one'));
    expect(r.records().at(-1)?.touched).toEqual({ files: 2, skipped: 0, targetDirs: [realpathSync(dirname(dir)) + '/target'], checks: ['one'] });
  });

  test('確かめの env の値が外なら touch する（環境に無くても）。CARGO_BUILD_TARGET_DIR も見る', () => {
    const r = aged([{ name: 'in', run: PASS }, { name: 'out', run: PASS, env: { CARGO_BUILD_TARGET_DIR: outside() } }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(mtime(r, 'a.txt')).toBeGreaterThan(OLD.getTime());
    expect(r.records().at(-1)?.touched?.checks).toEqual(['out']);
  });

  test('touch は初めの確かめの待ちが済んだ後にする（待つ間にほかの worktree が同じ target を組んでも、作り済みより新しくなる。review-1 の指摘 1）', () => {
    const r = aged([vitestCheck('one')]);
    const w = r.w as World;
    w.procs.listed = Array.from({ length: 2 }, (_, i) => ({ pid: 9000 + i, ppid: 1, args: 'vitest run' }));
    process.env.CARGO_TARGET_DIR = outside();
    let duringWait: number | undefined;
    let wokeAt = 0;
    const res = push(r.ctx, {
      cwd: r.work,
      waitSleep: (ms) => {
        w.pass(ms);
        duringWait = mtime(r, 'a.txt');
        wokeAt = Math.floor(Date.now() / 1000) * 1000;
        w.procs.listed = [];
      },
    });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(duringWait).toBe(OLD.getTime());
    expect(mtime(r, 'a.txt')).toBeGreaterThanOrEqual(wokeAt);
  });

  test('外を指すのが後ろの確かめだけなら、その確かめの直前に touch する（前の確かめの後・その待ちの後。review-2 の指摘 1）', () => {
    const r = aged([{ name: 'first', run: PASS }, { name: 'rust', run: PASS, env: { CARGO_TARGET_DIR: outside() } }]);
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    const out = res.lines.join('\n');
    expect(out.indexOf('通った: first')).toBeLessThan(out.indexOf('touch した'));
    expect(out.indexOf('touch した')).toBeLessThan(out.indexOf('通った: rust'));
    expect(r.records().at(-1)?.touched?.checks).toEqual(['rust']);
  });

  test('touch が落ちたら、確かめを流さずに断る（終了 1。待った記録も残す。review-2 の指摘 2）', () => {
    const r = aged([vitestCheck('one')]);
    const w = r.w as World;
    w.procs.listed = Array.from({ length: 2 }, (_, i) => ({ pid: 9000 + i, ppid: 1, args: 'vitest run' }));
    const ctx: Context = { ...r.ctx, exec: (cmd, args, opts) => args.includes('--recurse-submodules') ? { status: 128, stdout: '', stderr: 'fatal: boom\n' } : exec(cmd, args, opts) };
    process.env.CARGO_TARGET_DIR = outside();
    const res = push(ctx, {
      cwd: r.work,
      waitSleep: (ms) => {
        w.pass(ms);
        w.procs.listed = [];
      },
    });
    expect(res.code).toBe(PUSH_EXIT.error);
    expect(res.lines.at(-1)).toMatch(/^断った: CARGO_TARGET_DIR が worktree の外.*git ls-files が落ちた: fatal: boom。touch できないまま流すと/);
    expect(res.lines.join('\n')).not.toContain('通った: one');
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
    expect(mtime(r, 'a.txt')).toBe(OLD.getTime());
    const rec = r.records().at(-1);
    expect(rec).toMatchObject({ result: 'refused', code: PUSH_EXIT.error, checks: [], waited: { seconds: 30 } });
    expect(rec?.reason).toContain('git ls-files が落ちた');
  });

  test('確かめの env と環境を runCheck と同じに重ねてから引く（確かめの CARGO_TARGET_DIR が内なら、環境の外の CARGO_BUILD_TARGET_DIR では touch しない。review-1 の提案 6）', () => {
    const r = aged([{ name: 'one', run: PASS, env: { CARGO_TARGET_DIR: 'target' } }]);
    process.env.CARGO_BUILD_TARGET_DIR = outside();
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(mtime(r, 'a.txt')).toBe(OLD.getTime());
    expect(r.records().at(-1)?.touched).toBeUndefined();
  });

  test('worktree の内（相対の値・symlink を通した path）・値が無い・空なら touch しない', () => {
    const link = join(mkdtempSync(join(tmpdir(), 'roster-link-')), 'w');
    for (const value of [undefined, '', 'target', '../work/target', '..cache/target', 'LINK']) {
      const r = aged([{ name: 'one', run: PASS }]);
      if (value === 'LINK') symlinkSync(r.work, link);
      if (value !== undefined) process.env.CARGO_TARGET_DIR = value === 'LINK' ? join(link, 'target') : value;
      const res = push(r.ctx, { cwd: r.work });
      expect(res.code, String(value)).toBe(PUSH_EXIT.pushed);
      expect(mtime(r, 'a.txt'), String(value)).toBe(OLD.getTime());
      expect(res.lines.join('\n')).not.toContain('touch した');
      expect(r.records().at(-1)?.touched).toBeUndefined();
    }
  });

  test('submodule の中の追われた file も touch する', () => {
    const sub = repo();
    const r = aged([{ name: 'one', run: PASS }]);
    sh(r.work, '-c', 'protocol.file.allow=always', 'submodule', 'add', '--quiet', sub.remote, 'sub');
    sh(r.work, 'commit', '--quiet', '-m', 'sub');
    utimesSync(join(r.work, 'sub', 'a.txt'), OLD, OLD);
    process.env.CARGO_TARGET_DIR = outside();
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(mtime(r, 'sub/a.txt')).toBeGreaterThan(OLD.getTime());
    // .gitmodules・a.txt・config.jsonc と、submodule の a.txt・config.jsonc。gitlink の folder は数えない。
    expect(r.records().at(-1)?.touched).toMatchObject({ files: 5 });
  });

  test('断る push と、確かめを流さない push（--no-checks）では touch しない', () => {
    const r = aged([{ name: 'one', run: PASS }]);
    process.env.CARGO_TARGET_DIR = outside();
    writeFileSync(join(r.work, 'a.txt'), 'dirty\n');
    utimesSync(join(r.work, 'a.txt'), OLD, OLD);
    utimesSync(join(r.work, '.claude/roles/config.jsonc'), OLD, OLD);
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.error);
    expect(mtime(r, '.claude/roles/config.jsonc')).toBe(OLD.getTime());

    const n = repo();
    utimesSync(join(n.work, 'a.txt'), OLD, OLD);
    expect(push(n.ctx, { cwd: n.work, noChecks: '試し' }).code).toBe(PUSH_EXIT.pushed);
    expect(mtime(n, 'a.txt')).toBe(OLD.getTime());
  });
});

describe('組み込みの確かめ shell-var-boundary（local-16）', () => {
  /** file を書いて commit する（folder も作る）。 */
  const commitFile = (r: Repo, path: string, text: string, msg: string): void => {
    mkdirSync(dirname(join(r.work, path)), { recursive: true });
    writeFileSync(join(r.work, path), text);
    sh(r.work, 'add', path);
    sh(r.work, 'commit', '--quiet', '-m', msg);
  };
  const BAD = '#!/usr/bin/env bash\necho "取った: $ref（予備の $src から）"\n';
  const GOOD = '#!/usr/bin/env bash\necho "取った: ${ref}（予備の $src から）"\n';

  test('(a) shell の script に $var（ を足した commit は、repo の確かめを流さずに 10 で止め、file:行 と直し方を出す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    commitFile(r, 'ci/pull-image.sh', BAD, 'bad');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
    const out = res.lines.join('\n');
    expect(out).toContain('落ちた: shell-var-boundary（組み込み・1 か所）');
    expect(out).toContain('ci/pull-image.sh:2: echo "取った: $ref（予備の $src から）"');
    expect(out).toContain('${var} で囲む');
    expect(out).not.toContain('通った: one');
    expect(r.records().at(-1)).toMatchObject({ result: 'failed', code: 10, shellVars: ['ci/pull-image.sh:2'], checks: [{ name: 'shell-var-boundary', code: 1 }] });
  });

  test('(b) ${var}（・注の行（前に空白があっても）・数字 1 字の引数・shell でない file は通す', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    commitFile(r, 'ci/ok.sh', `${GOOD}  # 注: $ref（ は止まる\necho "NG: $1（終了）"\n`, 'ok');
    commitFile(r, 'cli/src/x.ts', 'const s = `$ref（`;\n', 'ts');
    commitFile(r, 'tool.pl', '#!/usr/bin/env perl\nprint "$ref（";\n', 'perl');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(res.lines.join('\n')).not.toContain('shell-var-boundary');
  });

  test('(c) main に前からある行には当てない（足した行だけを見る）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', 'main');
    commitFile(r, 'ci/old.sh', BAD, 'old on main');
    sh(r.work, 'push', '--quiet', 'origin', 'main');
    sh(r.work, 'checkout', '--quiet', 'b');
    sh(r.work, 'rebase', '--quiet', 'main');
    commitFile(r, 'ci/other.sh', GOOD, 'other');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.pushed);
  });

  test('(d) 当たる commit の上に直しの commit を重ねれば通る（commit ごとでなく、main と分かれた所からの木の差を見る。review-7 の指摘 1）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    commitFile(r, 'ci/pull-image.sh', BAD, 'bad');
    expect(push(r.ctx, { cwd: r.work }).code).toBe(PUSH_EXIT.failed);
    commitFile(r, 'ci/pull-image.sh', GOOD, 'fix');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.pushed);
    expect(remoteSha(r, 'refs/heads/b')).toBe(sh(r.work, 'rev-parse', 'HEAD'));
  });

  test('(e) 名に .sh の無い file も、push する commit の 1 行目が shell の shebang なら当てる（shebang が前からある行でも）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', 'main');
    commitFile(r, 'bin/tool', '#!/usr/bin/env -S bash -eu\necho ok\n', 'tool on main');
    sh(r.work, 'push', '--quiet', 'origin', 'main');
    sh(r.work, 'checkout', '--quiet', 'b');
    sh(r.work, 'rebase', '--quiet', 'main');
    commitFile(r, 'bin/tool', '#!/usr/bin/env -S bash -eu\necho ok\necho "$x、y"\n', 'bad line');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('bin/tool:3: echo "$x、y"');
  });

  test('(g) --no-checks の時も流す（逃げ道にしない）。記録に noChecks の訳を残す', () => {
    const r = repo();
    commitFile(r, 'run.sh', BAD, 'bad');
    const res = push(r.ctx, { cwd: r.work, noChecks: '試し' });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(remoteSha(r, 'refs/heads/b')).toBeUndefined();
    expect(res.lines.join('\n')).toContain('run.sh:2:');
    expect(r.records().at(-1)).toMatchObject({ code: 10, noChecks: '試し' });
  });

  test('path に空白のある file も、使う人の git が diff.noprefix でも当てる（本物の git の出力で。review-10 の指摘 1・提案 2）', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'config', 'diff.noprefix', 'true');
    commitFile(r, 'ci dir/a b.sh', BAD, 'space sh');
    commitFile(r, 'b/run me', BAD, 'space shebang');
    const out = push(r.ctx, { cwd: r.work }).lines.join('\n');
    expect(out).toContain('ci dir/a b.sh:2:');
    expect(out).toContain('b/run me:2:');
  });

  test('main と分かれた所が取れない（共通の祖先が無い）branch は、origin の既定の branch の先と比べて当てる', () => {
    const r = repo([{ name: 'one', run: PASS }]);
    sh(r.work, 'checkout', '--quiet', '--orphan', 'o');
    sh(r.work, 'rm', '-rq', '--cached', '.');
    commitFile(r, '.claude/roles/config.jsonc', configText([{ name: 'one', run: PASS }]), 'config');
    commitFile(r, 'x.sh', BAD, 'orphan bad');
    const res = push(r.ctx, { cwd: r.work });
    expect(res.code).toBe(PUSH_EXIT.failed);
    expect(res.lines.join('\n')).toContain('x.sh:2:');
  });
});
