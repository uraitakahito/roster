// roster start がその端末で TPM 担当を起こす道（t-59ea）。起こす claude が、1 行を打った時と同じ引数・folder・環境変数で起きるかを見る。
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, test, vi } from 'vitest';
import { type Assign, formatLaunch, NEW_LAUNCH_ID, tpmLaunch } from '../src/command.ts';
import { confirmLaunch, launchEnv, runTpm, shouldRun, type Spawn } from '../src/start-launch.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// 実の sh と偽の claude（node）を起こすので、重い時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const root = realpathSync(join(import.meta.dirname, '..', '..'));
/** startTpm が castlist を設定した時に付ける起こしの印と同じ形。 */
const marks: Assign[] = [
  ['ROSTER_LAUNCH', NEW_LAUNCH_ID],
  ['ROSTER_LAUNCHED_BY', 'tpm.person:product-manager'],
  ['ROSTER_LAUNCH_MODEL', 'claude-opus-5-5'],
  ['ROSTER_LAUNCH_EFFORT', 'medium'],
  ['ROSTER_LAUNCH_FRESH', '1'],
];
/** 偽の claude が書き出す環境変数（起こす道が足す物と、利用者が書く物）。 */
const NAMES = ['PATH', 'PAGETRAY_LANG', 'ARTIFACT_SHELF_LANG', 'ROSTER_MODEL', 'ROSTER_EFFORT', ...marks.map(([name]) => name)];

describe('shouldRun', () => {
  test.each([
    [false, true, true, true],
    [true, true, true, false],
    [false, false, true, false],
    [false, true, false, false],
    [false, false, false, false],
  ])('--print %s・stdin %s・stdout %s → 起こす %s', (print, stdin, stdout, run) => {
    expect(shouldRun({ print, stdin, stdout })).toBe(run);
  });
});

describe('launchEnv', () => {
  test('PATH の頭に roster の folder を足し、起こしの id を作り、書いた値を足す', () => {
    const l = tpmLaunch('/w', '/r', [], { ROSTER_MODEL: 'claude-fable-5-2' }, marks);
    const env = launchEnv(l, { PATH: '/usr/bin', HOME: '/h' }, () => 'ID-1');
    expect(env).toMatchObject({ PATH: '/r/cli/bin:/usr/bin', HOME: '/h', PAGETRAY_LANG: 'ja', ARTIFACT_SHELF_LANG: 'ja', ROSTER_MODEL: 'claude-fable-5-2', ROSTER_LAUNCH: 'ID-1', ROSTER_LAUNCH_FRESH: '1' });
  });
  test('起こしの id は起こすたびに替わる（既定は randomUUID）', () => {
    const l = tpmLaunch('/w', '/r', [], {}, marks);
    const a = launchEnv(l, {}).ROSTER_LAUNCH;
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(launchEnv(l, {}).ROSTER_LAUNCH).not.toBe(a);
  });
});

describe('runTpm', () => {
  const l = tpmLaunch('/w', '/r', [], {});
  test('claude を、folder・引数・環境変数を付けて起こし、終了コードを返す', () => {
    const calls: Parameters<Spawn>[] = [];
    const spawn: Spawn = (...a) => {
      calls.push(a);
      return { status: 3, signal: null, error: undefined };
    };
    expect(runTpm(l, { PATH: '/bin' }, spawn)).toBe(3);
    expect(calls).toHaveLength(1);
    const [command, args, options] = calls[0]!;
    expect(command).toBe('claude');
    expect(args).toEqual(l.args);
    expect(options).toMatchObject({ cwd: '/w', stdio: 'inherit', env: { PATH: '/r/cli/bin:/bin', PAGETRAY_LANG: 'ja' } });
  });
  test('claude が無ければ訳を出して 1', () => {
    const lines: string[] = [];
    const error = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
    expect(runTpm(l, {}, () => ({ status: null, signal: null, error }), t => lines.push(t))).toBe(1);
    expect(lines.join('')).toContain('PATH に claude がありません');
  });
  test('signal で終わったら 128 + 番号', () => {
    expect(runTpm(l, {}, () => ({ status: null, signal: 'SIGTERM', error: undefined }))).toBe(143);
  });
});

describe('1 行を打った時と、roster start が起こした時は同じ', () => {
  test('偽の claude が受けた引数・folder・環境変数が、起こしの id の値のほか同じ', () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'start-launch-')));
    // ai の folder の外（一時の folder）で起こす。folder の名に空白を入れ、引用も確かめる。
    const work = join(scratch, 'my work');
    mkdirSync(work);
    const fake = join(scratch, 'fake-bin');
    mkdirSync(fake);
    // 偽の claude: 受けた argv・cwd・環境変数を $OUT に書く。偽の uuidgen: 1 行の "$(uuidgen)" のため（uuidgen の無い機械でも流れる）。
    writeFileSync(join(fake, 'claude'), `#!/usr/bin/env node\nconst names = ${JSON.stringify(NAMES)};\nrequire('node:fs').writeFileSync(process.env.OUT, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: Object.fromEntries(names.map(n => [n, process.env[n]])) }));\n`);
    writeFileSync(join(fake, 'uuidgen'), '#!/bin/sh\necho 00000000-0000-4000-8000-000000000000\n');
    chmodSync(join(fake, 'claude'), 0o755);
    chmodSync(join(fake, 'uuidgen'), 0o755);
    const userEnv = { ROSTER_MODEL: 'claude-fable-5-2', ROSTER_EFFORT: 'high' };
    const l = tpmLaunch(work, root, [], userEnv, marks);
    const base = { ...withoutRosterEnv(process.env), ...userEnv, PATH: `${fake}:${process.env.PATH ?? ''}` };

    const byLine = join(scratch, 'line.json');
    execFileSync('sh', ['-c', formatLaunch(l)], { cwd: scratch, env: { ...base, OUT: byLine } });
    const byRun = join(scratch, 'run.json');
    expect(runTpm(l, { ...base, OUT: byRun })).toBe(0);

    const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as { argv: string[], cwd: string, env: Record<string, string | undefined> };
    const a = read(byLine);
    const b = read(byRun);
    expect(b.argv).toEqual(a.argv);
    expect(b.argv).toContain('--settings');
    expect(b.argv.at(-1)).toBe('/tpm');
    expect(b.cwd).toBe(a.cwd);
    expect(a.cwd).toBe(work);
    expect(a.env.ROSTER_LAUNCH).toBe('00000000-0000-4000-8000-000000000000');
    expect(b.env.ROSTER_LAUNCH).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect({ ...b.env, ROSTER_LAUNCH: undefined }).toEqual({ ...a.env, ROSTER_LAUNCH: undefined });
    expect(b.env.PATH?.startsWith(`${root}/cli/bin:`)).toBe(true);
  });
});

describe('confirmLaunch', () => {
  const streams = () => ({ input: new PassThrough(), output: new PassThrough() });
  test('Enter で true', async () => {
    const { input, output } = streams();
    const p = confirmLaunch(input, output);
    input.write('\n');
    await expect(p).resolves.toBe(true);
  });
  test('入力が終われば false', async () => {
    const { input, output } = streams();
    const p = confirmLaunch(input, output);
    input.end();
    await expect(p).resolves.toBe(false);
  });
});
