import { describe, expect, test, vi } from 'vitest';
import { exec } from '../src/exec.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// exec の試験として sh の process を起こすので、環境が混んでいる時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

describe('exec', () => {
  test('標準出力・標準エラー・終了コードを返す', () => {
    expect(exec('/bin/sh', ['-c', 'echo out; echo err >&2; exit 3'])).toEqual({ status: 3, stdout: 'out\n', stderr: 'err\n' });
  });

  test('標準入力と cwd を渡せる', () => {
    expect(exec('/bin/sh', ['-c', 'cat; pwd'], { input: 'in\n', cwd: '/' }).stdout).toBe('in\n/\n');
  });

  test('無い命令は status 127', () => {
    const r = exec('/nope/nope', []);
    expect(r.status).toBe(127);
    expect(r.timedOut).toBeUndefined();
  });

  test('timeout を過ぎたら切り、status 124 と timedOut を返す（無い命令の 127 と分ける）', () => {
    const r = exec('/bin/sh', ['-c', 'echo partial >&2; sleep 5'], { timeout: 300 });
    expect(r).toMatchObject({ status: 124, timedOut: true });
    // 切るまでに書かれた標準エラーは残す（止まった訳の手がかり）。
    expect(r.stderr).toMatch(/^partial\n300 ミリ秒を過ぎたので切りました/);
  });
});
