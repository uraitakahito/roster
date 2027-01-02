// roster start が起こす前に、止まっている container を知らせる（AI-143）。
import { PassThrough } from 'node:stream';
import { describe, expect, test } from 'vitest';
import type { InfraEnv } from '../src/config.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { askable, askYesNo, checkStopped, declaredStartEnvs, stoppedNotice } from '../src/start-stopped.ts';

/** 環境の宣言（守りは、起こす名を --name の項で当てる。setup の段 9 と同じく、守りの内の名だけを起こす）。 */
const env = (start?: string[], match: string[] = (start ?? []).map(n => `--name ${n}`)): InfraEnv => ({ guard: 'tpm', match, ...(start === undefined ? {} : { start }) });

const ALL = ['authzdesk-pg.box', 'authzdesk.box', 'four-keys.box', 'heptascope', 'machine-metrics-view'];

const infra: Record<string, InfraEnv> = {
  'machine-metrics-view': env(['machine-metrics-view']),
  'authzdesk': env(['authzdesk-pg.box', 'authzdesk.box']),
  'heptascope': env(['heptascope']),
  // start の無い環境（共有の物の守りだけ）は照らさない。
  'castlist': env(),
  'four-keys': env(['four-keys.box']),
};

/** container の命令の偽物。打った引数を残す。 */
function fakeExec(answers: Record<string, ExecResult>): { exec: Exec, calls: string[][] } {
  const calls: string[][] = [];
  const exec: Exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    return answers[args.join(' ')] ?? { status: 1, stdout: '', stderr: 'unexpected' };
  };
  return { exec, calls };
}

const list = (items: Array<[string, string]>): ExecResult => ({
  status: 0,
  stdout: JSON.stringify(items.map(([id, state]) => ({ id, configuration: { id }, status: { state, networks: [] } }))),
  stderr: '',
});

const LIST = 'list --all --format json';

describe('declaredStartEnvs', () => {
  test('start を書いた環境を、環境の名の順に並べる（start の無い環境は入れない）', () => {
    expect(declaredStartEnvs(infra).map(e => e.env)).toEqual(['authzdesk', 'four-keys', 'heptascope', 'machine-metrics-view']);
    expect(declaredStartEnvs(infra).flatMap(e => e.names)).toEqual(ALL);
  });
  test('`container start <名>` が守りの外になる名を持つ環境に印を付ける（container start の項・前方一致の項も守りの内）', () => {
    const envs = declaredStartEnvs({
      a: env(['a.box'], ['container start a.box']),
      b: env(['b-1', 'b-2'], ['container start b-*']),
      c: env(['c.box', 'c-db.box'], ['--name c.box']),
    });
    expect(envs.map(e => [e.env, e.outside])).toEqual([['a', false], ['b', false], ['c', true]]);
  });
});

describe('checkStopped', () => {
  test('container list 1 回で照らし、在って running でない物だけを挙げる（無い物は挙げない）', () => {
    const { exec, calls } = fakeExec({ [LIST]: list([['heptascope', 'stopped'], ['authzdesk.box', 'running'], ['authzdesk-pg.box', 'running'], ['machine-metrics-view', 'stopped'], ['other', 'stopped']]) });
    const check = checkStopped({ exec, config: { infra } as never });
    expect(check).toEqual({ kind: 'ok', names: 5, stopped: ['heptascope', 'machine-metrics-view'] });
    expect(calls).toEqual([['container', 'list', '--all', '--format', 'json']]);
    expect(askable(check)).toBe(true);
    expect(stoppedNotice(check)).toEqual([
      '止まっている container が 2 つあります（組織の設定で start を書いた物）:',
      '  heptascope・machine-metrics-view',
      '先に roster setup を打つと、まとめて起こします（roster start は起こしません）。',
    ]);
  });
  test('全て動いていれば、何も出さず聞かない', () => {
    const { exec } = fakeExec({ [LIST]: list(ALL.map(n => [n, 'running'])) });
    const check = checkStopped({ exec, config: { infra } as never });
    expect(stoppedNotice(check)).toEqual([]);
    expect(askable(check)).toBe(false);
  });
  test('start を書いた環境が無ければ、container の命令を打たない', () => {
    const { exec, calls } = fakeExec({});
    expect(checkStopped({ exec, config: { infra: { castlist: env() } } as never })).toEqual({ kind: 'none' });
    expect(calls).toEqual([]);
  });
  test('container の命令が無い機械では、何も言わない', () => {
    const { exec } = fakeExec({ [LIST]: { status: 127, stdout: '', stderr: 'spawnSync container ENOENT' } });
    expect(stoppedNotice(checkStopped({ exec, config: { infra } as never }))).toEqual([]);
  });
  test('container system が止まっていれば、その旨の 1 行を出して聞く', () => {
    const { exec } = fakeExec({
      [LIST]: { status: 1, stdout: '', stderr: 'Error: XPC connection error' },
      'system status': { status: 1, stdout: 'apiserver is not running and not registered with launchd\n', stderr: '' },
    });
    const check = checkStopped({ exec, config: { infra } as never });
    expect(check).toEqual({ kind: 'system-down' });
    expect(askable(check)).toBe(true);
    expect(stoppedNotice(check)).toHaveLength(1);
    expect(stoppedNotice(check)[0]).toContain('container system が止まっている');
  });
  test('container system は動いているのに読めない時は、知らせるだけで聞かない', () => {
    const { exec } = fakeExec({
      [LIST]: { status: 1, stdout: '', stderr: 'Error: something else\nmore' },
      'system status': { status: 0, stdout: 'apiserver is running\nstatus    running\n', stderr: '' },
    });
    const check = checkStopped({ exec, config: { infra } as never });
    expect(check).toEqual({ kind: 'unreadable', why: 'container list: Error: something else' });
    expect(askable(check)).toBe(false);
  });
  test('無い container が 1 つでも在る環境は、同じ環境の在って止まっている名も挙げない（setup はその環境を起こさない）', () => {
    const { exec } = fakeExec({ [LIST]: list([['authzdesk-pg.box', 'stopped'], ['four-keys.box', 'stopped'], ['heptascope', 'running'], ['machine-metrics-view', 'running']]) });
    expect(checkStopped({ exec, config: { infra } as never })).toEqual({ kind: 'ok', names: 5, stopped: ['four-keys.box'] });
  });
  test('守りの外の名が在る環境は、止まっていても挙げない（setup はその環境を起こさない）', () => {
    const { exec } = fakeExec({ [LIST]: list([['x.box', 'stopped'], ['x-db.box', 'stopped'], ['y', 'stopped']]) });
    const check = checkStopped({ exec, config: { infra: { x: env(['x-db.box', 'x.box'], ['--name x.box']), y: env(['y']) } } as never });
    expect(check).toEqual({ kind: 'ok', names: 3, stopped: ['y'] });
  });
  test('container system status が時間切れなら、止まっているとは言わず読めないにする', () => {
    const { exec } = fakeExec({
      [LIST]: { status: 1, stdout: '', stderr: 'Error: XPC connection error' },
      'system status': { status: 124, stdout: '', stderr: 'ETIMEDOUT', timedOut: true },
    });
    const check = checkStopped({ exec, config: { infra } as never });
    expect(check.kind).toBe('unreadable');
    expect(askable(check)).toBe(false);
  });
  test('時間切れで打ち切った時は container system を見ずに、読めないにする', () => {
    const { exec, calls } = fakeExec({ [LIST]: { status: 124, stdout: '', stderr: 'ETIMEDOUT', timedOut: true } });
    expect(checkStopped({ exec, config: { infra } as never }).kind).toBe('unreadable');
    expect(calls).toHaveLength(1);
  });
  test('JSON でない出力は、読めないにする', () => {
    const { exec } = fakeExec({ [LIST]: { status: 0, stdout: 'ID STATE', stderr: '' } });
    expect(checkStopped({ exec, config: { infra } as never }).kind).toBe('unreadable');
  });
});

describe('askYesNo', () => {
  const ask = async (typed: string | undefined): Promise<string> => {
    const input = new PassThrough();
    const output = new PassThrough();
    const p = askYesNo('? [y/N] ', input, output);
    if (typed === undefined) input.end();
    else input.write(typed);
    return p;
  };
  test.each([
    ['y\n', 'yes'],
    ['Yes\n', 'yes'],
    ['\n', 'no'],
    ['n\n', 'no'],
    ['w\n', 'no'],
  ])('%j → %s', async (typed, answer) => {
    await expect(ask(typed)).resolves.toBe(answer);
  });
  test('入力の終わりは abort', async () => {
    await expect(ask(undefined)).resolves.toBe('abort');
  });
});
