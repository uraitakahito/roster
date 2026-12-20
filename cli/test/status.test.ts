import { describe, expect, test } from 'vitest';
import { reportDone, wait } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import type { ShownStatus } from '../src/status.ts';
import { forgetStatus, putWait, statusFile, statusWaits } from '../src/status.ts';
import { BRIEF, world } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const NOW = '2026-11-20T12:00:00.000Z';

/** 見せられない道具。 */
const fail = (): never => {
  throw new Error('道具が落ちた');
};

/** 名簿の、key のメンバーの行。 */
const rowOf = async (w: ReturnType<typeof world>, key: string): Promise<string | undefined> => (await roles(w.tpm)).find(l => l.startsWith(`- ${key} `));

describe('状態 wait を state に持つ', () => {
  test('putWait は居場所に見せ、同じ字を status/<宛先>.jsonc に書く', () => {
    const w = world();
    putWait(w.tpm, 'file:tpm', '作業中: 起動');
    expect(w.wire.status('file:tpm')?.wait).toBe('作業中: 起動');
    expect(w.tpm.state.read<ShownStatus>(statusFile('file:tpm'))).toEqual({ wait: '作業中: 起動', at: NOW });
    expect(statusFile('workspace:12')).toBe('status/workspace-12.jsonc');
  });

  test('見せられなければ、state も替えない', () => {
    const w = world();
    putWait(w.tpm, 'file:tpm', '前');
    const broken = { ...w.tpm, workspaces: Object.assign(Object.create(w.wire) as typeof w.wire, { setStatus: fail }) };
    expect(() => putWait(broken, 'file:tpm', '後')).toThrow('道具が落ちた');
    expect(w.tpm.state.read<ShownStatus>(statusFile('file:tpm'))?.wait).toBe('前');
  });

  test('名乗り・roster wait・送る命令の後の待ちが、どれも state に入る', async () => {
    const w = world();
    await hello(w.tpm);
    expect(w.tpm.state.read<ShownStatus>(statusFile('file:tpm'))?.wait).toBe('作業中: 起動');
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    expect(se.state.read<ShownStatus>(statusFile('file:1'))?.wait).toBe('作業中: 依頼書を読む');
    wait(se, 'work', '実装');
    expect(se.state.read<ShownStatus>(statusFile('file:1'))?.wait).toBe('作業中: 実装');
    await reportDone(se, { url: BRIEF, kind: 'result', summary: '要点', points: [], remaining: 'なし', decisions: 'なし' });
    expect(se.state.read<ShownStatus>(statusFile('file:1'))?.wait).toBe('回答待ち(TPM): 次の依頼');
    expect(se.state.read<ShownStatus>(statusFile('file:1'))?.wait).toBe(w.wire.status('file:1')?.wait);
  });
});

describe('名簿は、状態を state から読む', () => {
  test('居場所に見せた字を読み返さない: state の字を出す', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（作業中: 依頼書を読む）');
    // 道具の側の字だけを替えても、名簿には出ない。
    w.wire.setStatus.call(Object.assign(Object.create(w.wire) as typeof w.wire, { self: 'file:1' }), 'wait', '道具の側だけの字');
    expect(w.wire.status('file:1')?.wait).toBe('道具の側だけの字');
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（作業中: 依頼書を読む）');
  });

  test('起こしたばかりで、まだ名乗っていないメンバーは「状態なし」（前にその宛先に居た者の字を出さない）', async () => {
    const w = world();
    await hello(w.tpm);
    // 前に file:1 に居た者の字が残っている。
    w.tpm.state.write(statusFile('file:1'), { wait: '作業中: 前の者', at: NOW } satisfies ShownStatus);
    await assign(w.tpm, 't-x7k2', SE);
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（状態なし）');
  });

  test('status/ の file が無い居場所（前の版で状態を出したメンバー）は、状態の移りの記録の最後の字で答える', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    wait(se, 'tpm', 'merge');
    forgetStatus(w.tpm, 'file:1');
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（回答待ち(TPM): merge）');
    // 同じ宛先でも、別のメンバーの記録は使わない。
    expect(statusWaits(w.tpm)('file:1', 't-zzzz')).toBeUndefined();
  });

  test('閉じたら、その宛先の状態を消す', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    await hello(w.role('t-x7k2', 'file:1'));
    await close(w.tpm, 't-x7k2');
    expect(w.tpm.state.read(statusFile('file:1'))).toBeUndefined();
  });
});
