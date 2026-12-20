import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createContext } from '../src/context.ts';
import { ownPort } from '../src/roster.ts';
import { TpmError } from '../src/skill-sets.ts';
import { both, portsOf } from '../src/transport/ports.ts';
import type { Display, Runtime } from '../src/transport/types.ts';

/** 名だけを持つ偽の口（どの口が選ばれたかを見る）。seatEnv は、居場所の印を読む環境変数の名（無ければ、印を持たない）。 */
const port = (name: string, seatEnv?: string) => both({ name, seat: (env: NodeJS.ProcessEnv) => seatEnv === undefined ? undefined : env[seatEnv] } as unknown as Runtime & Display);

describe('居場所の口の表', () => {
  const ports = portsOf({ workspace: port('cmux'), file: port('file') }, 'file');

  test('宛先の頭（: の前）で口を選ぶ', () => {
    expect(ports.of('workspace:12').runtime).toMatchObject({ name: 'cmux' });
    expect(ports.of('file:tpm').display).toMatchObject({ name: 'file' });
  });

  test('新しい居場所は、名指した頭の口で起こす', () => {
    expect(ports.launch).toBe(ports.of('file:1'));
  });

  test('表に無い頭の宛先は、今ある口を挙げて止まる', () => {
    expect(() => ports.of('pane:3')).toThrow(TpmError);
    expect(() => ports.of('pane:3')).toThrow('宛先 pane:3 の居場所の口がありません（今ある口: workspace・file）');
    expect(() => ports.of('')).toThrow(TpmError);
  });

  test('起こす口が表に無ければ、表を作る時に止まる', () => {
    expect(() => portsOf({ workspace: port('cmux') }, 'file')).toThrow(TpmError);
  });

  describe('この process が居る居場所の口（here）', () => {
    const two = portsOf({ workspace: port('cmux', 'CMUX_WORKSPACE_ID'), herdr: port('herdr', 'HC_TERMINAL_ID') }, 'herdr');

    test('環境変数の印を持つ口がただ 1 つなら、起こす口でなくても、その口', () => {
      expect(two.here({ CMUX_WORKSPACE_ID: 'W1' })).toBe(two.of('workspace:1'));
      expect(two.here({ HC_TERMINAL_ID: '3' })).toBe(two.of('herdr:a'));
    });

    test('印を持つ口が無い・2 つ以上なら、起こす口', () => {
      expect(two.here({})).toBe(two.launch);
      expect(two.here({ CMUX_WORKSPACE_ID: 'W1', HC_TERMINAL_ID: '3' })).toBe(two.launch);
    });

    test('印が 2 つ以上で、中の道具の口に印があれば、起こす口でなくても中の道具の口（外の道具の変数が漏れた terminal）', () => {
      const cmuxFirst = portsOf({ workspace: port('cmux', 'CMUX_WORKSPACE_ID'), herdr: port('herdr', 'HC_TERMINAL_ID') }, 'workspace', 'herdr');
      expect(cmuxFirst.here({ CMUX_WORKSPACE_ID: 'W1', HC_TERMINAL_ID: '3' })).toBe(cmuxFirst.of('herdr:a'));
      expect(cmuxFirst.here({ CMUX_WORKSPACE_ID: 'W1' })).toBe(cmuxFirst.of('workspace:1'));
      expect(cmuxFirst.here({})).toBe(cmuxFirst.launch);
      // 中の道具に印が無ければ、今までどおり起こす口。
      const three = portsOf({ workspace: port('cmux', 'CMUX_WORKSPACE_ID'), herdr: port('herdr', 'HC_TERMINAL_ID'), file: port('file', 'ROSTER_ADDRESS') }, 'file', 'herdr');
      expect(three.here({ CMUX_WORKSPACE_ID: 'W1', ROSTER_ADDRESS: 'file:1' })).toBe(three.launch);
    });

    test('設定の transport が herdr でも、cmux の居場所に居る名乗る前の TPM メンバーの口は cmux（宛先を cmux に聞く）', () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-here-')));
      mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
      writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), '{ "transport": "herdr" }');
      const inCmux = createContext({ XDG_STATE_HOME: join(dir, 'state'), CMUX_WORKSPACE_ID: 'W1' }, dir);
      expect(inCmux.ports.launch).toBe(inCmux.ports.of('herdr:a'));
      expect(ownPort(inCmux)).toBe(inCmux.ports.of('workspace:1'));
      const inHerdr = createContext({ XDG_STATE_HOME: join(dir, 'state'), HC_TERMINAL_ID: '3' }, dir);
      expect(ownPort(inHerdr)).toBe(inHerdr.ports.of('herdr:a'));
      // cmux の変数が漏れた herdr の terminal でも、設定が cmux に戻っていても、herdr に聞く。
      writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), '{ "transport": "cmux" }');
      const leaked = createContext({ XDG_STATE_HOME: join(dir, 'state'), CMUX_WORKSPACE_ID: 'W1', HC_TERMINAL_ID: '3' }, dir);
      expect(leaked.ports.launch).toBe(leaked.ports.of('workspace:1'));
      expect(ownPort(leaked)).toBe(leaked.ports.of('herdr:a'));
    });
  });
});
