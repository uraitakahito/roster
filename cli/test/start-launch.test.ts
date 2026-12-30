// roster start がその端末で TPM メンバーを起こす道（t-59ea）。
// 起こすのは cli/bin/roster（sh）で、node の渡した 1 行を、打った shell の環境のまま動かす。
// 起こした claude が、--print の 1 行を打った時と同じ引数・folder・環境変数で起きるかを、実の bin を pty（script）の中で動かして見る。
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, test, vi } from 'vitest';
import { askLaunch, shouldRun, startFd } from '../src/start-launch.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// 実の bin/roster・sh・script・偽の claude（node）を起こすので、環境が混んでいる時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const cli = realpathSync(join(import.meta.dirname, '..'));
const entry = join(cli, 'bin', 'roster');

describe('shouldRun', () => {
  test.each([
    [false, true, true, true, {}, true],
    [true, true, true, true, {}, false],
    [false, false, true, true, {}, false],
    [false, true, false, true, {}, false],
    [false, true, true, false, {}, false],
    [false, true, true, true, { CLAUDECODE: '1' }, false],
    // Codex CLI の中（CLAUDECODE に当たる変数が無いので、会話の id で見る。AI-82）。
    [false, true, true, true, { CODEX_THREAD_ID: 't-1' }, false],
  ])('--print %s・stdin %s・stdout %s・stderr %s・%o → 起こす %s', (print, stdin, stdout, stderr, env, run) => {
    expect(shouldRun({ print, stdin, stdout, stderr, env })).toBe(run);
  });
});

describe('startFd', () => {
  test('bin/roster が開いた fd の番号（3 より前と数でない物は無い）', () => {
    expect(startFd({ ROSTER_START_FD: '3' })).toBe(3);
    expect(startFd({})).toBeUndefined();
    expect(startFd({ ROSTER_START_FD: '1' })).toBeUndefined();
    expect(startFd({ ROSTER_START_FD: 'x' })).toBeUndefined();
  });
});

describe('askLaunch', () => {
  const streams = () => ({ input: new PassThrough(), output: new PassThrough() });
  test('書けない時は、Enter で launch（どの字の後でも）', async () => {
    const { input, output } = streams();
    const p = askLaunch(false, input, output);
    input.write('w\n');
    await expect(p).resolves.toBe('launch');
  });
  test('書ける時は、w で write・空の Enter で launch', async () => {
    const a = streams();
    const p = askLaunch(true, a.input, a.output);
    a.input.write('w\n');
    await expect(p).resolves.toBe('write');
    const b = streams();
    const q = askLaunch(true, b.input, b.output);
    b.input.write('\n');
    await expect(q).resolves.toBe('launch');
  });
  test('書ける時は、ほかの字を聞き直し、次の答えで決める', async () => {
    const { input, output } = streams();
    let said = '';
    output.on('data', (d: Buffer) => {
      said += d.toString();
    });
    const p = askLaunch(true, input, output);
    input.write('y\n');
    await new Promise(r => setImmediate(r));
    input.write('w\n');
    await expect(p).resolves.toBe('write');
    expect(said.split('w と Enter').length - 1).toBe(2);
  });
  test('問いに、起こす役の名を出す（既定は TPM メンバー。local-6）', async () => {
    const said = async (name?: string): Promise<string> => {
      const { input, output } = streams();
      let text = '';
      output.on('data', (d: Buffer) => {
        text += d.toString();
      });
      const p = name === undefined ? askLaunch(false, input, output) : askLaunch(false, input, output, name);
      input.write('\n');
      await p;
      return text;
    };
    expect(await said()).toContain('Enter で TPM メンバーを起こします');
    expect(await said('Director を')).toContain('Enter で Director を起こします');
  });
  test('入力が終われば cancel', async () => {
    const { input, output } = streams();
    const p = askLaunch(true, input, output);
    input.end();
    await expect(p).resolves.toBe('cancel');
  });
});

/** pty の中で命令を動かす script の引数（macOS と Linux で形が違う）。無い OS では undefined。 */
const inPty = (command: string[]): string[] | undefined => {
  if (process.platform === 'darwin') return ['-q', '/dev/null', ...command];
  if (process.platform === 'linux') return ['-qec', command.map(w => `'${w.replaceAll('\'', '\'\\\'\'')}'`).join(' '), '/dev/null'];
  return undefined;
};

/** 違ってよい環境変数（shell と script が自分で替える物。SCRIPT は macOS の script が pty の中に足す）。 */
const MAY_DIFFER = ['SHLVL', '_', 'TERM', 'OLDPWD', 'SCRIPT'];
const dropping = (env: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !MAY_DIFFER.includes(name)));

describe.skipIf(inPty(['x']) === undefined)('1 行を打った時と、roster start が起こした時は同じ', () => {
  // 1 班（設定の無い folder）と組織（設定の欄 org が真の folder）。組織なら問いと起こす字が Director になり、最初の入力は /director（local-6）。
  test.each([
    { prompt: '/tpm', name: 'TPM メンバーを', config: undefined },
    { prompt: '/director', name: 'Director を', config: '{ "org": true }' },
  ])('偽の claude が受けた引数・folder・環境変数（全部）が同じ。node の環境は入らず、Enter の後の字は claude に届く（$prompt）', ({ prompt, name, config }) => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'start-launch-')));
    // ai の folder の外（一時の folder）で、打った folder と違う folder を名指す。名に空白を入れ、引用も確かめる。
    const work = join(scratch, 'my work');
    mkdirSync(join(work, '.claude', 'roles'), { recursive: true });
    if (config !== undefined) writeFileSync(join(work, '.claude', 'roles', 'config.jsonc'), config);
    const fake = join(scratch, 'fake-bin');
    mkdirSync(fake);
    // 偽の claude: 受けた argv・cwd・環境変数の全部を $OUT に書き、1 行を読んで $OUT.input に書く。
    // 偽の claude は本物の node で動かす（下の偽の node を通さない）。
    writeFileSync(join(fake, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync(process.env.OUT + '.tmp', JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: process.env }));
fs.renameSync(process.env.OUT + '.tmp', process.env.OUT);
if (process.env.READ_LINE === '1') {
  let got = '';
  process.stdin.on('data', (d) => { got += d; if (got.includes('\\n')) { fs.writeFileSync(process.env.OUT + '.input', got); process.exit(0); } });
}
`);
    chmodSync(join(fake, 'claude'), 0o755);
    // 偽の node: nodenv の shim のように NODENV_VERSION を足して本物の node を動かす。roster の node の環境に NODENV_* が入っても、
    // claude には入らないことを見る（review-1 の指摘 1 の形を再現する。review-2 の提案 1）。
    writeFileSync(join(fake, 'node'), `#!/bin/sh\nNODENV_VERSION=from-roster-node\nexport NODENV_VERSION\nexec '${process.execPath}' "$@"\n`);
    chmodSync(join(fake, 'node'), 0o755);
    // 打つ shell の環境: 試験を流すメンバーの roster の環境変数と、Claude Code の印（CLAUDECODE）を抜き、nodenv の印も無い形にする。
    const caller: NodeJS.ProcessEnv = {
      ...Object.fromEntries(Object.entries(withoutRosterEnv(process.env)).filter(([name]) => name !== 'CLAUDECODE' && !name.startsWith('NODENV_'))),
      XDG_STATE_HOME: join(scratch, 'xdg-state'),
      XDG_DATA_HOME: join(scratch, 'xdg-data'),
      PATH: `${fake}:${process.env.PATH ?? ''}`,
    };

    // 1 行の道: --print の字を、打つ shell で動かす。
    const line = execFileSync(entry, ['start', '--print', work], { cwd: scratch, env: caller, encoding: 'utf8' }).trimEnd();
    const byLine = join(scratch, 'line.json');
    execFileSync('sh', ['-c', line], { cwd: scratch, env: { ...caller, OUT: byLine } });

    // 起こす道: 実の bin/roster を pty の中で打つ（castlist・infra を設定していないので警告が出て、Enter を待つ）。
    const byRun = join(scratch, 'run.json');
    // script の stdin は sh の pipe にする（macOS の script は node の pipe〔socket〕を読めない）。Enter を打ち、claude が起きてから hello を打つ
    // （claude が起きた後に打った字は、node でなく claude に届く）。claude が受け取るまで入力を閉じない（閉じると script が pty を閉じ、受け取る前に終わりうる）。
    const typing = `(printf '\\n'; i=0; while [ ! -f "$OUT" ] && [ $i -lt 200 ]; do sleep 0.05; i=$((i+1)); done; printf 'hello\\n'; i=0; while [ ! -f "$OUT.input" ] && [ $i -lt 200 ]; do sleep 0.05; i=$((i+1)); done) | script "$@"`;
    const shown = execFileSync('sh', ['-c', typing, 'sh', ...inPty([entry, 'start', work])!], { cwd: scratch, env: { ...caller, OUT: byRun, READ_LINE: '1' }, encoding: 'utf8', timeout: 20_000 });

    const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as { argv: string[], cwd: string, env: Record<string, string> };
    const a = read(byLine);
    const b = read(byRun);
    expect(shown).toContain(`Enter で ${name}起こします`);
    expect(shown).toContain(`roster: ${name}起こします（`);
    expect(b.argv).toEqual(a.argv);
    expect(b.argv).toContain('--settings');
    expect(b.argv.at(-1)).toBe(prompt);
    expect(b.cwd).toBe(work);
    expect(a.cwd).toBe(work);
    expect(dropping({ ...b.env, READ_LINE: '', OUT: '' })).toEqual(dropping({ ...a.env, READ_LINE: '', OUT: '' }));
    expect(Object.keys(b.env).filter(name => name.startsWith('NODENV_') || name === 'ROSTER_START_FD')).toEqual([]);
    expect(b.env.PWD).toBe(work);
    expect(readFileSync(`${byRun}.input`, 'utf8')).toContain('hello');
  });
});
