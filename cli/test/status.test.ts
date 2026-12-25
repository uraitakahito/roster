import { describe, expect, test } from 'vitest';
import { isMember, reportDone, wait } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close, roles, tpmShownTitle } from '../src/commands/tpm-side.ts';
import type { ShownStatus } from '../src/status.ts';
import { putWait, shownWait, statusFile, waitFile } from '../src/status.ts';
import { BRIEF, withPort, world } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const NOW = '2026-11-20T12:00:00.000Z';

/** 見せられない道具。 */
const fail = (): never => {
  throw new Error('道具が落ちた');
};

/** 名簿の、key のメンバーの行。 */
const rowOf = async (w: ReturnType<typeof world>, key: string): Promise<string | undefined> => (await roles(w.tpm)).find(l => l.startsWith(`- ${key} `));

describe('状態 wait を state に持つ', () => {
  test('putWait は status/<宛先>.jsonc に書き、同じ字を居場所に見せる', () => {
    const w = world();
    putWait(w.tpm, 'file:tpm', '作業中: 起動');
    expect(w.wire.status('file:tpm')?.wait).toBe('作業中: 起動');
    expect(w.tpm.state.read<ShownStatus>(statusFile('file:tpm'))).toEqual({ wait: '作業中: 起動', at: NOW });
    expect(statusFile('workspace:12')).toBe('status/workspace-12.jsonc');
  });

  test('見せられなくても、命令を止めずに state を替え、結果に 1 行出す', () => {
    const w = world();
    putWait(w.tpm, 'file:tpm', '前');
    const broken = withPort(w.tpm, { present: fail });
    putWait(broken, 'file:tpm', '後');
    expect(shownWait(w.tpm, 'file:tpm')).toBe('後');
    expect(w.wire.status('file:tpm')?.wait).toBe('前');
    expect(w.printed).toEqual(['居場所に状態（後）を見せられなかった（名簿には出る）: 道具が落ちた']);
  });

  test('roster wait は、居場所に見せられなくても通り、名簿に新しい字が出る', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    const broken = withPort(se, { present: fail });
    expect(wait(broken, 'work', '実装')).toEqual(['状態: 作業中: 実装']);
    expect(w.printed.at(-1)).toContain('居場所に状態（作業中: 実装）を見せられなかった');
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（作業中: 実装）');
  });

  test('道具が丸ごと答えない間も、roster wait はメンバーでも TPM メンバーでも通る（自分の宛先を道具に聞かない）', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    // 居場所の印（seat）は環境から読むので残る。道具に聞く操作は、どれも落ちる。
    const down = { self: fail, alive: fail, list: fail, read: fail, present: fail };
    expect(wait(withPort(se, down), 'work', '実装')).toEqual(['状態: 作業中: 実装']);
    expect(w.printed.at(-1)).toContain('居場所に状態（作業中: 実装）を見せられなかった');
    expect(wait(withPort(w.tpm, down), 'ceo', '答え')).toEqual(['状態: 回答待ち(CEO): 答え']);
    expect(w.printed.at(-1)).toContain('居場所に状態（回答待ち(CEO): 答え）を見せられなかった');
    expect(shownWait(w.tpm, 'file:tpm')).toBe('回答待ち(CEO): 答え');
  });

  test('TPM メンバーの居場所かは、名乗りで覚えた居場所の印で照らす。印の無い前の版の記録だけ、道具に聞く', async () => {
    const w = world();
    await hello(w.tpm);
    expect(w.tpm.state.read('tpm.jsonc')).toEqual({ address: 'file:tpm', seat: 'file:tpm', project: w.tpm.project, title: tpmShownTitle(w.tpm.project) });
    expect(isMember(withPort(w.tpm, { self: fail }))).toBe(true);
    expect(isMember(withPort(w.tpm, { seat: () => 'file:9' }))).toBe(false);
    // この session の環境に印が無い時は、前の道（道具に聞く）に戻る。
    expect(isMember(withPort(w.tpm, { seat: () => undefined }))).toBe(true);
    expect(isMember(withPort(w.tpm, { seat: () => undefined, self: () => 'file:9' }))).toBe(false);
    w.tpm.state.write('tpm.jsonc', { address: 'file:tpm' });
    expect(isMember(w.tpm)).toBe(true);
    expect(isMember(withPort(w.tpm, { self: () => 'file:9' }))).toBe(false);
    expect(isMember(withPort(w.tpm, { self: fail }))).toBe(false);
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
    w.wire.present('file:1', { wait: '道具の側だけの字' });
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

  test('同じ Key のメンバーを同じ宛先で起こし直すと、名乗るまで「状態なし」（前の回の字を出さない）', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    wait(se, 'tpm', 'merge');
    // 居場所を作った時と同じく、その宛先の状態が消えた後は、状態の移りの記録（waits.jsonl）に前の字が残っていても出さない。
    w.tpm.state.remove(statusFile('file:1'));
    expect(await rowOf(w, 't-x7k2')).toContain('file:1（状態なし）');
  });

  test('閉じたら、その宛先の状態を消す', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    await hello(w.role('t-x7k2', 'file:1'));
    await close(w.tpm, 't-x7k2');
    expect(w.tpm.state.read(statusFile('file:1'))).toBeUndefined();
  });

  test('居場所がもう無いメンバーを閉じても、その宛先の状態は消さない（同じ宛先を別の者が使っていることがある）', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    await hello(w.role('t-x7k2', 'file:1'));
    // 居場所が消えた後に、同じ宛先を別の者が使って状態を出した。
    w.wire.stop('file:1');
    w.tpm.state.write(statusFile('file:1'), { wait: '作業中: 別の者', at: NOW } satisfies ShownStatus);
    await close(w.tpm, 't-x7k2');
    expect(shownWait(w.tpm, 'file:1')).toBe('作業中: 別の者');
  });
});

describe('状態と roster wait の記録の片付け', () => {
  test('メンバーを閉じると、その宛先の状態と roster wait の記録が消える', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    wait(se, 'work', '実装');
    expect(w.tpm.state.read(waitFile('file:1'))).toMatchObject({ kind: 'work', text: '作業中: 実装' });
    await close(w.tpm, 't-x7k2');
    expect(w.tpm.state.read(waitFile('file:1'))).toBeUndefined();
    expect(w.tpm.state.read(statusFile('file:1'))).toBeUndefined();
  });

  test('TPM メンバーが名乗ると、名簿にも TPM メンバーにも無い宛先の控えを消し、数を 1 行出す。名簿の宛先と自分の控えは残す', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await hello(se);
    wait(se, 'work', '実装');
    wait(w.tpm, 'ceo', '答え');
    // 閉じる時に消し損ねた物と、外した道具（cmux）の宛先の物。
    for (const address of ['workspace:12', 'workspace:13', 'file:9']) w.tpm.state.write(waitFile(address), { kind: 'work', text: '前', at: NOW });
    w.tpm.state.write(statusFile('workspace:12'), { wait: '作業中: 前', at: NOW });
    expect(await hello(w.tpm)).toContain('名簿に無い宛先の控えを片付けた: 状態 1 個・roster wait の記録 3 個');
    expect(w.tpm.state.list('waits')).toEqual(['file-1', 'file-tpm']);
    expect(w.tpm.state.list('status')).toEqual(['file-1', 'file-tpm']);
    // 消す物が無ければ、行を出さない。
    expect((await hello(w.tpm)).some(l => l.includes('控えを片付けた'))).toBe(false);
  });
});
