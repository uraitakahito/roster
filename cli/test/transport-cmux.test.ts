import { describe, expect, test } from 'vitest';
import type { Exec, ExecResult } from '../src/exec.ts';
import { TpmError } from '../src/skill-sets.ts';
import { CmuxTransport } from '../src/transport/cmux.ts';

/**
 * 打たれた命令を覚え、引数の頭が合う答えを返す偽の exec。時計と待ちも偽物にする（答えの took の分だけ時計が進む）。
 * retry: false で、打ち直さない形（roster banner）にする。
 */
function fake(answers: [prefix: string, result: (Partial<ExecResult> & { took?: number }) | (() => Partial<ExecResult> & { took?: number })][], options: { retry?: boolean } = {}) {
  const calls: { args: string[], timeout?: number }[] = [];
  const waits: number[] = [];
  let clock = 0;
  const exec: Exec = (cmd, args, execOptions) => {
    expect(cmd).toBe('cmux');
    calls.push({ args, ...(execOptions?.timeout === undefined ? {} : { timeout: execOptions.timeout }) });
    const line = args.join(' ');
    const hit = answers.find(([prefix]) => line.startsWith(prefix));
    const { took = 30, ...result } = (typeof hit?.[1] === 'function' ? hit[1]() : hit?.[1]) ?? {};
    clock += took;
    return { status: 0, stdout: '', stderr: '', ...result };
  };
  const sleep = (ms: number): void => {
    waits.push(ms);
    clock += ms;
  };
  const transport = new CmuxTransport(exec, { ...options, now: () => clock, sleep });
  return { exec, calls, waits, transport };
}
const timedOut = { status: 1, stderr: 'Error: Command timed out' };
const refused = { status: 1, stderr: 'Failed to connect to socket at ~/.local/state/cmux/cmux.sock (Connection refused, errno 61)' };
/** 初めの n 回だけ落ちる答え。 */
const failing = (n: number, failure: Partial<ExecResult> & { took?: number }, success: Partial<ExecResult> = {}) => {
  let count = 0;
  return () => (count++ < n ? failure : success);
};
const json = (value: unknown): Partial<ExecResult> => ({ stdout: JSON.stringify(value) });

describe('CmuxTransport', () => {
  test('self は identify の caller の workspace', () => {
    const { transport } = fake([['--json identify', json({ caller: { workspace_ref: 'workspace:7', surface_ref: 'surface:9' } })]]);
    expect(transport.self()).toBe('workspace:7');
  });

  test('cmux の外では self が TpmError', () => {
    const { transport } = fake([['--json identify', json({})]]);
    expect(() => transport.self()).toThrow(TpmError);
  });

  test('launch は居場所を作って宛先を返し、focus を奪わない', () => {
    const { transport, calls } = fake([['--json workspace create', json({ workspace_ref: 'workspace:12', surface_ref: 'surface:3' })]]);
    expect(transport.launch({ title: 'SWE t-x7k2: 題', cwd: '/w', command: 'roster run-role t-x7k2' })).toBe('workspace:12');
    expect(calls[0]?.args).toEqual(['--json', 'workspace', 'create', '--name', 'SWE t-x7k2: 題', '--cwd', '/w', '--command', 'roster run-role t-x7k2', '--focus', 'false']);
  });

  test('launch は説明を create に渡す。present の色は名指した居場所に付ける', () => {
    const { transport, calls } = fake([['--json workspace create', json({ workspace_ref: 'workspace:12' })]]);
    expect(transport.launch({ title: 'レビュー t-x7k2: PR #7', cwd: '/w', command: 'c', description: '名簿の Key' })).toBe('workspace:12');
    transport.present('workspace:12', { color: 'Purple' });
    expect(calls.map(c => c.args)).toEqual([
      ['--json', 'workspace', 'create', '--name', 'レビュー t-x7k2: PR #7', '--cwd', '/w', '--command', 'c', '--focus', 'false', '--description', '名簿の Key'],
      ['workspace-action', '--workspace', 'workspace:12', '--action', 'set-color', '--color', 'Purple'],
    ]);
  });

  test('present はほかの居場所の説明を替えてから題を替える。説明が null なら消し、書かなければ触らない', () => {
    const { transport, calls } = fake([]);
    transport.present('workspace:12', { title: 'レビュー t-x7k2: PR #8', description: '試験' });
    transport.present('workspace:12', { title: 'レビュー t-x7k2: PR #9', description: null });
    transport.present('workspace:12', { title: 'レビュー t-x7k2: PR #10' });
    expect(calls.map(c => c.args)).toEqual([
      ['workspace-action', '--workspace', 'workspace:12', '--action', 'set-description', '--description', '試験'],
      ['workspace', 'rename', 'workspace:12', '--title', 'レビュー t-x7k2: PR #8'],
      ['workspace-action', '--workspace', 'workspace:12', '--action', 'clear-description'],
      ['workspace', 'rename', 'workspace:12', '--title', 'レビュー t-x7k2: PR #9'],
      ['workspace', 'rename', 'workspace:12', '--title', 'レビュー t-x7k2: PR #10'],
    ]);
  });

  test('present の説明の命令が落ちたら、題は替えない（名簿の題と揃ったまま）', () => {
    const { transport, calls } = fake([['workspace-action', { status: 1, stderr: 'Error: unknown action' }]]);
    expect(() => transport.present('workspace:12', { title: 'レビュー t-x7k2: PR #8', description: '試験' })).toThrow(TpmError);
    expect(calls.some(c => c.args[1] === 'rename')).toBe(false);
  });

  test('1,024 バイトを超える命令は起こさずに TpmError', () => {
    const { transport, calls } = fake([]);
    expect(() => transport.launch({ title: 't', cwd: '/w', command: 'あ'.repeat(342) })).toThrow(/1024 バイト/);
    expect(calls).toHaveLength(0);
  });

  test('list は workspace の ref と題', () => {
    const { transport } = fake([['--json workspace list', json({ workspaces: [{ ref: 'workspace:1', title: 'Technical Program Manager', index: 0 }] })]]);
    expect(transport.list()).toEqual([{ address: 'workspace:1', title: 'Technical Program Manager' }]);
  });

  test('alive は宛先を名指して聞き、出た字は読まない', () => {
    const { transport, calls } = fake([['sidebar-state', { stdout: 'tab=A3CC\n  wait=作業中: 読む icon=hourglass priority=80\n' }]]);
    expect(transport.alive('workspace:1')).toBe(true);
    expect(calls.map(c => c.args)).toEqual([['sidebar-state', '--workspace', 'workspace:1']]);
  });

  test('無い居場所の alive は false', () => {
    const { transport } = fake([['sidebar-state', { status: 1, stderr: 'Error: Workspace ref not found' }]]);
    expect(transport.alive('workspace:999')).toBe(false);
  });

  test('cmux が答えない時の alive は、false にせず誤りで止まる（在る居場所を「消えた」と読まないため）', () => {
    const down = fake([['sidebar-state', refused]]);
    expect(() => down.transport.alive('workspace:1')).toThrow(/Connection refused.*（3 度打ちました）/);
    const slow = fake([['sidebar-state', failing(1, timedOut, { stdout: 'tab=A3CC\n' })]]);
    expect(slow.transport.alive('workspace:1')).toBe(true);
    expect(slow.calls).toHaveLength(2);
  });

  test('cmux の外から打って断られた時の alive は、false にせず 1 度で誤りで止まる（herdr の TPM メンバーが cmux のメンバーを「消えた」と読まないため）', () => {
    for (const stderr of ['Error: ERROR: アクセスが拒否されました。cmux 内で起動されたプロセスのみ接続できます', 'Error: ERROR: Access denied - only processes started inside cmux can connect']) {
      const { transport, calls } = fake([['sidebar-state', { status: 1, stderr }]]);
      expect(() => transport.alive('workspace:1')).toThrow(/cmux の中の session からしか届きません/);
      expect(calls).toHaveLength(1);
    }
    // 引数を写し返しただけの字には当てない（題に同じ字が入った居場所）。
    const echoed = fake([['sidebar-state', { status: 1, stderr: 'Error: Workspace ref not found: ERROR: Access denied' }]]);
    expect(echoed.transport.alive('workspace:999')).toBe(false);
  });

  test('present の状態は鍵ごとの icon と priority を付け、題・色・model・wait の順に打つ（題は名簿と突き合わせる鍵なので先）', () => {
    const { transport, calls } = fake([]);
    transport.present('workspace:7', { color: 'Amber', title: 'TPM', wait: '作業中: 読む', model: 'Opus 5.5 · medium' });
    expect(calls.map(c => c.args)).toEqual([
      ['workspace', 'rename', 'workspace:7', '--title', 'TPM'],
      ['workspace-action', '--workspace', 'workspace:7', '--action', 'set-color', '--color', 'Amber'],
      ['set-status', 'model', 'Opus 5.5 · medium', '--icon', 'sparkle', '--priority', '90'],
      ['set-status', 'wait', '作業中: 読む', '--icon', 'hourglass', '--priority', '80'],
    ]);
  });

  test('present は初めに落ちた所で止まる（答えない cmux を、欄の数だけ待たない）', () => {
    const { transport, calls } = fake([['workspace rename', { status: 1, stderr: 'Error: unknown' }]]);
    expect(() => transport.present('workspace:7', { title: 'TPM', color: 'Amber', model: 'm' })).toThrow(TpmError);
    expect(calls).toHaveLength(1);
    // 状態（飾り）が落ちても、題と色は付いている。
    const late = fake([['set-status', { status: 1, stderr: 'Error: unknown' }]]);
    expect(() => late.transport.present('workspace:7', { title: 'TPM', color: 'Amber', model: 'm' })).toThrow(TpmError);
    expect(late.calls.map(c => c.args[0])).toEqual(['workspace', 'workspace-action', 'set-status']);
  });

  test('seat は環境変数の居場所の id（cmux には聞かない）。無ければ undefined', () => {
    const { transport, calls } = fake([]);
    expect(transport.seat({ CMUX_WORKSPACE_ID: ' U-1 ' })).toBe('U-1');
    expect(transport.seat({})).toBeUndefined();
    expect(calls).toEqual([]);
  });

  test('identity は、ref を cmux に 1 度だけ聞き（打ち直さない）、uuid を環境変数から読む。読めない物は載せない', () => {
    const ok = fake([['--json identify', { stdout: JSON.stringify({ caller: { workspace_ref: 'workspace:7' } }) }]]);
    expect(ok.transport.identity({ CMUX_WORKSPACE_ID: 'U-1' })).toEqual({ kind: 'cmux.workspace', ref: 'workspace:7', uuid: 'U-1' });
    expect(ok.calls).toEqual([{ args: ['--json', 'identify'] }]);
    const down = fake([['--json identify', refused]]);
    expect(down.transport.identity({ CMUX_WORKSPACE_ID: 'U-1' })).toEqual({ kind: 'cmux.workspace', uuid: 'U-1' });
    expect(down.calls).toHaveLength(1);
    expect(down.waits).toEqual([]);
    const broken = fake([['--json identify', { stdout: 'not json' }]]);
    expect(broken.transport.identity({})).toEqual({ kind: 'cmux.workspace' });
  });

  test('read は画面の字を返し、open は名指した居場所で開き、stop は --force を付ける', () => {
    const { transport, calls } = fake([['read-screen', { stdout: 'line 1\n' }]]);
    expect(transport.read('workspace:12')).toBe('line 1\n');
    transport.open('workspace:7', 'https://example.com/a');
    transport.stop('workspace:12');
    expect(calls.map(c => c.args)).toEqual([
      ['read-screen', '--workspace', 'workspace:12'],
      ['open', 'https://example.com/a', '--workspace', 'workspace:7'],
      ['workspace', 'close', 'workspace:12', '--force'],
    ]);
  });

  test('cmux が失敗したら、命令と出力を添えた TpmError', () => {
    const { transport } = fake([['workspace close', { status: 1, stderr: 'Error: Workspace ref not found: workspace:999\n' }]]);
    expect(() => transport.stop('workspace:999')).toThrow(/cmux workspace close workspace:999 --force が失敗しました（1）: Error: Workspace ref not found/);
  });

  describe('時間切れ・接続の拒否の打ち直し（R20 (b)）', () => {
    test('時間切れの後に、2 秒を空けて打ち直して通る', () => {
      const { transport, calls, waits } = fake([['--json workspace list', failing(1, timedOut, json({ workspaces: [] }))]]);
      expect(transport.list()).toEqual([]);
      expect(calls).toHaveLength(2);
      expect(waits).toEqual([2_000]);
    });

    test('打ち直す呼びには 10 秒の上限を渡す', () => {
      const { transport, calls } = fake([]);
      transport.present('workspace:7', { wait: '作業中: 読む' });
      expect(calls[0]?.timeout).toBe(10_000);
    });

    test('上限で切られた（timedOut の印）時も打ち直す', () => {
      const { transport, calls } = fake([['set-status', failing(1, { status: 124, stderr: '10000 ミリ秒を過ぎたので切りました（ETIMEDOUT）', timedOut: true, took: 10_000 })]]);
      transport.present('workspace:7', { wait: '作業中: 読む' });
      expect(calls).toHaveLength(2);
    });

    test('拒否が続くと 3 度で止まり、誤りの文に回数が出る', () => {
      const { transport, calls, waits } = fake([['--json identify', refused]]);
      expect(() => transport.self()).toThrow(/Connection refused.*（3 度打ちました）/);
      expect(calls).toHaveLength(3);
      expect(waits).toEqual([2_000, 5_000]);
    });

    test('ほかの誤りと、cmux が無い（ENOENT）時は打ち直さない', () => {
      const missing = fake([['--json identify', { status: 127, stderr: 'spawnSync cmux ENOENT' }]]);
      expect(() => missing.transport.self()).toThrow(TpmError);
      expect(missing.calls).toHaveLength(1);
      // 打った字を写し返した「timed out」は、時間切れとして読まない。
      const echoed = fake([['workspace rename', { status: 1, stderr: 'Error: invalid title: build timed out' }]]);
      expect(() => echoed.transport.present('workspace:9', { title: 'build timed out' })).toThrow(TpmError);
      expect(echoed.calls.filter(c => c.args[1] === 'rename')).toHaveLength(1);
      const unknown = fake([['workspace rename', { status: 1, stderr: 'Error: Workspace ref not found' }]]);
      expect(() => unknown.transport.present('workspace:9', { title: 't' })).toThrow(/が失敗しました（1）: Error: Workspace ref not found$/);
      expect(unknown.calls.filter(c => c.args[1] === 'rename')).toHaveLength(1);
    });

    test('create・open・close は、時間切れでは打ち直さず、上限も渡さない', () => {
      const { transport, calls } = fake([['--json workspace create', timedOut], ['open', timedOut], ['workspace close', timedOut]]);
      expect(() => transport.launch({ title: 't', cwd: '/w', command: 'c' })).toThrow(TpmError);
      expect(() => transport.open('workspace:7', 'https://example.com/a')).toThrow(TpmError);
      expect(() => transport.stop('workspace:12')).toThrow(TpmError);
      expect(calls.map(c => c.args.slice(0, 3).join(' '))).toEqual(['--json workspace create', 'open https://example.com/a --workspace', 'workspace close workspace:12']);
      expect(calls.every(c => c.timeout === undefined)).toBe(true);
    });

    test('create・close は、接続の拒否なら打ち直す（cmux に届いていない）', () => {
      const { transport, calls } = fake([['--json workspace create', failing(1, refused, json({ workspace_ref: 'workspace:12' }))], ['workspace close', failing(2, refused)]]);
      expect(transport.launch({ title: 't', cwd: '/w', command: 'c' })).toBe('workspace:12');
      transport.stop('workspace:12');
      expect(calls).toHaveLength(5);
    });

    test('時間切れが続くと、見込みが 30 秒を越える 3 度目は打たない', () => {
      // 10 秒の時間切れ → 2 秒待つ → 10 秒の時間切れ。3 度目は 10＋2＋10＋5＋10＝37 秒になるので打たない。
      const { transport, calls, waits } = fake([['set-status', { ...timedOut, took: 10_000 }]]);
      expect(() => transport.present('workspace:7', { wait: 'x' })).toThrow(/（2 度打ちました）/);
      expect(calls).toHaveLength(2);
      expect(waits).toEqual([2_000]);
    });

    test('期限は 1 process に 1 つ: 2 つ目の呼びは、1 つ目が使った残りしか打ち直さない', () => {
      const { transport, calls } = fake([['set-status', { ...timedOut, took: 10_000 }]]);
      expect(() => transport.present('workspace:7', { wait: 'x' })).toThrow(TpmError);
      expect(() => transport.present('workspace:7', { model: 'y' })).toThrow(/が失敗しました（1）: Error: Command timed out$/);
      expect(calls).toHaveLength(3);
    });

    test('retry: false（roster banner の hook）は打ち直さず、上限も渡さない', () => {
      const { transport, calls, waits } = fake([['--json workspace list', timedOut]], { retry: false });
      expect(() => transport.workspacesById()).toThrow(TpmError);
      expect(calls).toEqual([{ args: ['--json', 'workspace', 'list', '--id-format', 'both'] }]);
      expect(waits).toEqual([]);
    });
  });
});
