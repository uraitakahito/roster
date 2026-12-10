import { describe, expect, test } from 'vitest';
import { ROLES, TPM_SETTINGS } from '../src/protocol.ts';
import { resolveSettings } from '../src/settings.ts';

const ENV = { ROSTER_MODEL: 'claude-sonnet-5-5', ROSTER_EFFORT: 'high', ROSTER_PERMISSION_MODE: 'acceptEdits' };

describe('resolveSettings', () => {
  test('何も無ければコードの既定（メンバーごと・TPM メンバー）', () => {
    expect(resolveSettings('devops-engineer', { env: {} })).toEqual(ROLES['devops-engineer'].defaults);
    expect(resolveSettings('tpm', { env: {} })).toEqual(TPM_SETTINGS);
    expect(resolveSettings('auditor', { env: {} })).toEqual({ model: 'claude-fable-5-2', effort: 'high', permissionMode: 'bypassPermissions' });
    expect(resolveSettings('staff-engineer', { env: {} })).toEqual({ model: 'claude-opus-5-5', effort: 'high', permissionMode: 'bypassPermissions' });
  });

  test('環境変数はコードの既定に勝つ', () => {
    expect(resolveSettings('software-engineer', { env: ENV })).toEqual({ model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'acceptEdits' });
    expect(resolveSettings('tpm', { env: ENV })).toEqual({ model: 'claude-sonnet-5-5', effort: 'high', permissionMode: 'acceptEdits' });
  });

  test('欄ごとに 旗 > config のメンバーの欄 > 環境変数 > コードの既定', () => {
    expect(resolveSettings('software-engineer', {
      flags: { model: 'claude-fable-5-2', effort: undefined },
      config: { model: 'claude-opus-5-5', effort: 'low' },
      env: { ROSTER_MODEL: 'claude-sonnet-5-5', ROSTER_EFFORT: 'high' },
    })).toEqual({ model: 'claude-fable-5-2', effort: 'low', permissionMode: 'bypassPermissions' });
  });

  test('空の環境変数は書かなかったものとみなす', () => {
    expect(resolveSettings('software-engineer', { env: { ROSTER_MODEL: '', ROSTER_EFFORT: '' } })).toEqual(ROLES['software-engineer'].defaults);
  });
});

describe('resolveSettings の compactWindow（自動の圧縮の窓。t-ytmq）', () => {
  test('コードの既定は、どの役割も空（欄を持たない）', () => {
    for (const role of Object.keys(ROLES) as (keyof typeof ROLES)[]) {
      expect(ROLES[role].defaults).not.toHaveProperty('compactWindow');
      expect(resolveSettings(role, { env: {} })).not.toHaveProperty('compactWindow');
    }
  });

  test('旗 > config のメンバーの欄 > $ROSTER_COMPACT_WINDOW の順', () => {
    const env = { ROSTER_COMPACT_WINDOW: '300000' };
    expect(resolveSettings('software-engineer', { flags: { compactWindow: '500000' }, config: { compactWindow: '400000' }, env })).toMatchObject({ compactWindow: '500000' });
    expect(resolveSettings('software-engineer', { flags: { compactWindow: undefined }, config: { compactWindow: '400000' }, env })).toMatchObject({ compactWindow: '400000' });
    expect(resolveSettings('software-engineer', { env })).toMatchObject({ compactWindow: '300000' });
    expect(resolveSettings('software-engineer', { env: { ROSTER_COMPACT_WINDOW: '' } })).not.toHaveProperty('compactWindow');
    expect(resolveSettings('software-engineer', { env: { ROSTER_COMPACT_WINDOW: '200000' } })).toEqual({ ...ROLES['software-engineer'].defaults, compactWindow: '200000' });
  });

  test.each([
    ['200000 より小さい数', '199999'],
    ['0', '0'],
    ['字の別名', '200k'],
    ['小数', '200000.5'],
    ['頭の 0', '0200000'],
    ['負の数', '-300000'],
    ['空白', ' 200000'],
  ])('%s は、どこから来た値かを添えて断る', (_, value) => {
    expect(() => resolveSettings('software-engineer', { flags: { compactWindow: value }, env: {} })).toThrow(`--compact-window の compactWindow「${value}」は、200000 以上の整数（数字だけ）にしてください`);
    expect(() => resolveSettings('staff-engineer', { config: { compactWindow: value }, env: {} })).toThrow(`config.jsonc の staff-engineer.compactWindow の compactWindow「${value}」は`);
    expect(() => resolveSettings('auditor', { env: { ROSTER_COMPACT_WINDOW: value } })).toThrow(`$ROSTER_COMPACT_WINDOW の compactWindow「${value}」は`);
  });

  test('TPM メンバーは compactWindow を読まない（旗・環境変数があっても欄を持たず、値も検査しない）', () => {
    expect(resolveSettings('tpm', { env: { ROSTER_COMPACT_WINDOW: '200000' } })).toEqual(TPM_SETTINGS);
    expect(resolveSettings('tpm', { flags: { compactWindow: '200000' }, env: { ROSTER_COMPACT_WINDOW: 'x' } })).toEqual(TPM_SETTINGS);
  });
});
