import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createContext } from '../src/context.ts';
import { ownPort } from '../src/roster.ts';
import { TpmError } from '../src/skill-sets.ts';
import { both, NoPort, portsOf } from '../src/transport/ports.ts';
import type { Display, Runtime } from '../src/transport/types.ts';

/** 名だけを持つ偽の口（どの口が選ばれたかを見る）。seatEnv は、居場所の印を読む環境変数の名（無ければ、印を持たない）。 */
const port = (name: string, seatEnv?: string) => both({ name, seat: (env: NodeJS.ProcessEnv) => seatEnv === undefined ? undefined : env[seatEnv] } as unknown as Runtime & Display);

describe('居場所の口の表', () => {
  const ports = portsOf({ herdr: port('herdr'), file: port('file') }, 'file');

  test('宛先の頭（: の前）で口を選ぶ', () => {
    expect(ports.of('herdr:ai-95').runtime).toMatchObject({ name: 'herdr' });
    expect(ports.of('file:tpm').display).toMatchObject({ name: 'file' });
  });

  test('新しい居場所は、名指した頭の口で起こす', () => {
    expect(ports.launch).toBe(ports.of('file:1'));
  });

  test('表に無い頭の宛先（外した道具の、古い名簿の行も）は、今ある口を挙げて止まる', () => {
    expect(() => ports.of('workspace:3')).toThrow(NoPort);
    expect(() => ports.of('workspace:3')).toThrow('宛先 workspace:3 の居場所の口がありません（今ある口: herdr・file）');
    expect(() => ports.of('')).toThrow(TpmError);
  });

  test('起こす口が表に無ければ、表を作る時に止まる', () => {
    expect(() => portsOf({ herdr: port('herdr') }, 'file')).toThrow(TpmError);
  });

  describe('この process が居る居場所の口（here）', () => {
    const two = portsOf({ herdr: port('herdr', 'HC_TERMINAL_ID'), file: port('file', 'ROSTER_ADDRESS') }, 'file');

    test('環境変数の印を持つ口がただ 1 つなら、起こす口でなくても、その口', () => {
      expect(two.here({ HC_TERMINAL_ID: '3' })).toBe(two.of('herdr:a'));
      expect(two.here({ ROSTER_ADDRESS: 'file:1' })).toBe(two.of('file:1'));
    });

    test('印を持つ口が無い・2 つ以上なら、起こす口', () => {
      expect(two.here({})).toBe(two.launch);
      expect(two.here({ HC_TERMINAL_ID: '3', ROSTER_ADDRESS: 'file:1' })).toBe(two.launch);
    });

    test('設定が無ければ herdr で起こし、herdr の居場所に居る名乗る前の TPM メンバーの口も herdr。外した道具（cmux）の印は読まない', () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-here-')));
      const inHerdr = createContext({ XDG_STATE_HOME: join(dir, 'state'), HC_TERMINAL_ID: '3' }, dir);
      expect(inHerdr.ports.launch).toBe(inHerdr.ports.of('herdr:a'));
      expect(ownPort(inHerdr)).toBe(inHerdr.ports.of('herdr:a'));
      const inCmux = createContext({ XDG_STATE_HOME: join(dir, 'state'), CMUX_WORKSPACE_ID: 'W1' }, dir);
      expect(ownPort(inCmux)).toBe(inCmux.ports.launch);
      expect(() => inCmux.ports.of('workspace:1')).toThrow(NoPort);
    });

    test('設定の transport の cmux は、外した事を伝える誤り', () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-here-')));
      mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
      writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), '{ "transport": "cmux" }');
      expect(() => createContext({ XDG_STATE_HOME: join(dir, 'state') }, dir)).toThrow(/config\.jsonc の transport の cmux は外しました（メンバーは herdr で起こします）。この行を消すか、"herdr" にしてください$/);
    });
  });
});
