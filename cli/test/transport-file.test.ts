import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { State } from '../src/state.ts';
import { FileTransport } from '../src/transport/file.ts';

let state: State;
const at = (self: string): FileTransport => new FileTransport(state, self);

beforeEach(() => {
  state = new State(realpathSync(mkdtempSync(join(tmpdir(), 'roster-file-transport-'))));
});

describe('FileTransport', () => {
  test('launch は別々の宛先を返し、命令は動かさずに覚える', () => {
    const tpm = at('file:tpm');
    const a = tpm.launch({ title: 'SWE t-a3b4: 題', cwd: '/w', command: 'roster run-role t-a3b4' });
    const b = tpm.launch({ title: 'DevOps', cwd: '/w', command: 'roster run-role devops' });
    expect(a).not.toBe(b);
    expect(tpm.list()).toEqual([{ address: a, title: 'SWE t-a3b4: 題' }, { address: b, title: 'DevOps' }]);
    expect(tpm.command(a)).toBe('roster run-role t-a3b4');
  });

  test('状態は名指した居場所に出し、ほかの居場所から読める', () => {
    const tpm = at('file:tpm');
    const a = tpm.launch({ title: 't', cwd: '/w', command: 'c' });
    expect(tpm.status(a)).toBeUndefined();
    at(a).present(a, { model: 'Opus 5.5 · medium', wait: '作業中: 読む' });
    at(a).present(a, { wait: '回答待ち(TPM): 次の依頼' });
    expect(tpm.status(a)).toEqual({ model: 'Opus 5.5 · medium', wait: '回答待ち(TPM): 次の依頼' });
  });

  test('present の題は、起こした居場所の題を替える（起こされていない居場所は、覚える先が無い）', () => {
    const tpm = at('file:tpm');
    const a = tpm.launch({ title: 'Sustaining app#12', cwd: '/w', command: 'c' });
    at(a).present(a, { title: 'Sustaining app#15' });
    tpm.present('file:tpm', { title: 'Technical Program Manager' });
    expect(tpm.list()).toEqual([{ address: a, title: 'Sustaining app#15' }]);
  });

  test('launch は説明を、present は色を覚える。present はほかの居場所の題と説明を替え、説明が null なら消し、書かなければ残す', () => {
    const tpm = at('file:tpm');
    const a = tpm.launch({ title: 'レビュー t-a3b4: 計画 plan-1', cwd: '/w', command: 'c', description: '名簿の Key' });
    tpm.present(a, { color: 'Purple' });
    const b = tpm.launch({ title: 'SWE t-a3b4: 題', cwd: '/w', command: 'c' });
    expect(tpm.look(a)).toEqual({ title: 'レビュー t-a3b4: 計画 plan-1', description: '名簿の Key', color: 'Purple' });
    expect(tpm.look(b)).toEqual({ title: 'SWE t-a3b4: 題' });
    tpm.present(a, { title: 'レビュー t-a3b4: PR #7', description: null });
    expect(tpm.look(a)).toEqual({ title: 'レビュー t-a3b4: PR #7', color: 'Purple' });
    tpm.present(a, { title: 'レビュー t-a3b4: PR #8', description: '試験' });
    expect(tpm.look(a)).toEqual({ title: 'レビュー t-a3b4: PR #8', description: '試験', color: 'Purple' });
    tpm.present(a, { title: 'レビュー t-a3b4: PR #9' });
    expect(tpm.look(a)).toEqual({ title: 'レビュー t-a3b4: PR #9', description: '試験', color: 'Purple' });
    expect(tpm.look('file:99')).toBeUndefined();
  });

  test('stop した居場所は一覧と状態から消え、alive が偽になる。自分の宛先と居場所の印は、起こした時の宛先', () => {
    const tpm = at('file:tpm');
    const a = tpm.launch({ title: 't', cwd: '/w', command: 'c' });
    at(a).present(a, { wait: '作業中: 読む' });
    expect(tpm.alive(a)).toBe(true);
    tpm.stop(a);
    expect(tpm.alive(a)).toBe(false);
    expect([at(a).self(), at(a).seat()]).toEqual([a, a]);
    expect(tpm.list()).toEqual([]);
    expect(tpm.status(a)).toBeUndefined();
  });
});
