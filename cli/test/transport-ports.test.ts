import { describe, expect, test } from 'vitest';
import { TpmError } from '../src/skill-sets.ts';
import { both, portsOf } from '../src/transport/ports.ts';
import type { Display, Runtime } from '../src/transport/types.ts';

/** 名だけを持つ偽の口（どの口が選ばれたかを見る）。 */
const port = (name: string) => both({ name } as unknown as Runtime & Display);

describe('居場所の口の表', () => {
  const ports = portsOf({ workspace: port('cmux'), file: port('file') }, 'file');

  test('宛先の頭（: の前）で口を選ぶ', () => {
    expect(ports.of('workspace:12').runtime).toEqual({ name: 'cmux' });
    expect(ports.of('file:tpm').display).toEqual({ name: 'file' });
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
});
