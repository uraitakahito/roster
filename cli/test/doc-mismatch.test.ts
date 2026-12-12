// 文書の食い違いの扱いを repo ごとに決める（設定の欄 on-doc-mismatch。t-z82k）。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { composeRolesConfig, type RolesConfig } from '../src/config.ts';
import { docMismatchFor, docMismatchLines, originRepo } from '../src/doc-mismatch.ts';
import type { Exec } from '../src/exec.ts';

/** 一時の folder に、folder の path（'' は project の folder）→ 設定の中身を書き、project の folder を返す。 */
function project(configs: Record<string, Record<string, unknown>>): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-doc-mismatch-')));
  const dir = join(base, 'ai');
  for (const [name, config] of Object.entries(configs)) {
    const roles = join(dir, name, '.claude', 'roles');
    mkdirSync(roles, { recursive: true });
    writeFileSync(join(roles, 'config.jsonc'), JSON.stringify(config));
  }
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** folder の path（project の folder からの path）→ origin の URL を答える偽の git。 */
const gitWith = (dir: string, origins: Record<string, string>): Exec => (cmd, args, options) => {
  const url = Object.entries(origins).find(([name]) => join(dir, name) === options?.cwd)?.[1];
  return cmd === 'git' && args.join(' ') === 'remote get-url origin' && url !== undefined
    ? { status: 0, stdout: `${url}\n`, stderr: '' }
    : { status: 2, stdout: '', stderr: 'error: No such remote \'origin\'' };
};

const ruleOf = (config: RolesConfig, exec: Exec, repo: string | undefined): string => {
  const rule = docMismatchFor({ config, exec }, repo);
  return `${rule.value}（${rule.from}）`;
};

describe('on-doc-mismatch の欄', () => {
  test('fix・report のほかは、file を名指して止まる。書かなければ欄が無い', () => {
    const bad = project({ '': { 'on-doc-mismatch': 'ask' } });
    expect(() => composeRolesConfig(bad)).toThrow(/config\.jsonc の on-doc-mismatch は fix・report のどれかにしてください/);
    expect(composeRolesConfig(project({ '': {} })).sources[0]?.config.onDocMismatch).toBeUndefined();
  });
});

describe('repo ごとの決め方: repo の設定 → project の folder の設定 → 既定 report', () => {
  const ORIGINS = { 'roster': 'git@github.com:me/roster.git', 'web': 'https://github.com/me/web', '../ext': 'https://github.com/me/ext.git' };

  test('設定がどこにも無ければ、みな挙げるだけ（既定）', () => {
    const dir = project({ roster: {}, web: {} });
    const config = composeRolesConfig(dir);
    expect(ruleOf(config, gitWith(dir, ORIGINS), 'me/roster')).toBe('report（既定）');
    expect(docMismatchLines(config)).toEqual(['文書の食い違い: みな挙げるだけ（既定）']);
  });

  test('project の folder の値は、folders に書いた ../ の folder にも、集めていない repo にも効く', () => {
    const dir = project({ '': { 'on-doc-mismatch': 'fix', 'folders': ['roster', '../ext'] }, 'roster': {}, '../ext': {} });
    const config = composeRolesConfig(dir);
    const exec = gitWith(dir, ORIGINS);
    expect(ruleOf(config, exec, 'me/ext')).toBe('fix（この folder の設定）');
    expect(ruleOf(config, exec, 'someone/else')).toBe('fix（この folder の設定）');
    expect(ruleOf(config, exec, undefined)).toBe('fix（この folder の設定）');
    expect(docMismatchLines(config)).toEqual(['文書の食い違い: みな直す（この folder の設定）']);
  });

  test('repo の設定が先に勝つ。origin は git@・https・.git・大文字小文字の違いを見ずに当てる', () => {
    const dir = project({ '': { folders: ['roster', 'web'] }, 'roster': { 'on-doc-mismatch': 'fix' }, 'web': {} });
    const config = composeRolesConfig(dir);
    const exec = gitWith(dir, ORIGINS);
    expect(ruleOf(config, exec, 'Me/Roster')).toBe('fix（roster の設定）');
    expect(ruleOf(config, exec, 'me/web')).toBe('report（既定）');
    expect(docMismatchLines(config)).toEqual(['文書の食い違い: 直す＝roster（roster の設定）。ほかの repo（この folder を含む）は挙げるだけ（既定）']);
  });

  test('fork で origin が自分の fork・folder の設定が無いので読み飛ばした folder の repo は、project の folder の値', () => {
    const dir = project({ '': { 'on-doc-mismatch': 'report', 'folders': ['roster', 'gone'] }, 'roster': { 'on-doc-mismatch': 'fix' } });
    mkdirSync(join(dir, 'gone'));
    const config = composeRolesConfig(dir);
    expect(config.skipped.map(s => s.name)).toEqual(['gone']);
    // fork: PR は upstream/roster、手元の origin は me/roster
    expect(ruleOf(config, gitWith(dir, ORIGINS), 'upstream/roster')).toBe('report（この folder の設定）');
    expect(ruleOf(config, gitWith(dir, { gone: 'https://github.com/me/gone' }), 'me/gone')).toBe('report（この folder の設定）');
  });

  test('repo の fix が、project の folder にはっきり書いた report を覆う時は ⚠ を出す（書いていない既定を覆う時は出さない）', () => {
    const over = composeRolesConfig(project({ '': { 'on-doc-mismatch': 'report', 'folders': ['roster'] }, 'roster': { 'on-doc-mismatch': 'fix' } }));
    expect(docMismatchLines(over)).toEqual([
      '文書の食い違い: 直す＝roster（roster の設定）。ほかの repo（この folder を含む）は挙げるだけ（この folder の設定）',
      '⚠ roster は repo の設定で直す（この folder の設定の report を覆う）',
    ]);
    const quiet = composeRolesConfig(project({ '': { folders: ['roster'] }, 'roster': { 'on-doc-mismatch': 'fix' } }));
    expect(docMismatchLines(quiet).some(l => l.startsWith('⚠'))).toBe(false);
  });
});

describe('originRepo', () => {
  test.each([
    ['git@github.com:o/r.git', 'o/r'],
    ['https://github.com/o/r', 'o/r'],
    ['https://github.com/o/r.git\n', 'o/r'],
    ['ssh://git@github.com/o/r/', 'o/r'],
    ['', undefined],
  ])('%s → %s', (url, want) => {
    expect(originRepo(url)).toBe(want);
  });
});
