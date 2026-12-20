// Codex CLI でメンバーを起こす時の決め（AI-82）: CLI の決まる順と、起こす前の置き場の確かめ。
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { assertCliReady, cliFor } from '../src/codex.ts';

describe('メンバーを起こす CLI', () => {
  test('名指し → 設定の cli → Claude Code の順で決まる', () => {
    expect(cliFor(undefined)).toBe('claude');
    expect(cliFor({})).toBe('claude');
    expect(cliFor({ cli: 'codex' })).toBe('codex');
    expect(cliFor({ cli: 'codex' }, 'claude')).toBe('claude');
    expect(cliFor({ cli: 'claude' }, 'codex')).toBe('codex');
    expect(cliFor(undefined, 'codex')).toBe('codex');
  });

  test('Claude Code は、Codex の置き場が無くても止めない', () => {
    expect(() => assertCliReady('claude', 'software-engineer', {})).not.toThrow();
  });

  test('Codex は、置き場の環境変数・login の印が無ければ Product Manager の手を出して止まる。揃っていても、この版では起こさない', () => {
    expect(() => assertCliReady('codex', 'staff-engineer', {})).toThrow(/この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~\/\.codex は使いません）。Product Manager の手: shell の設定で CODEX_HOME を export し、この命令を打つ session（TPM メンバーか課題のメンバー）を起こし直してください/);
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: '' })).toThrow(/この命令を打った session の環境に CODEX_HOME がありません/);
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: home })).toThrow(/login の印（auth\.json）がありません。メンバーは起こしていません。Product Manager の手: Claude Code の外の terminal で codex login を打ってください/);
    writeFileSync(join(home, 'auth.json'), '{}');
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: home })).toThrow(/この版の roster は、まだ Codex でメンバーを起こせません。メンバーは起こしていません/);
  });
});
