import { join } from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, test } from 'vitest';
import { isMemberSession, keyOf, roleOf, selfOf } from '../src/self.ts';

describe('selfOf', () => {
  test.each([
    { name: 'TPM メンバー（Key も役も無い）', env: {}, self: { key: undefined, role: undefined, roleText: undefined }, member: false },
    { name: 'メンバー', env: { ROSTER_KEY: 't-ab12', ROSTER_ROLE: 'software-engineer' }, self: { key: 't-ab12', role: 'software-engineer', roleText: 'software-engineer' }, member: true },
    { name: 'Auditor', env: { ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' }, self: { key: 'audit', role: 'auditor', roleText: 'auditor' }, member: true },
    { name: '役の名でない字は役にしないが、字は残す', env: { ROSTER_KEY: 'x', ROSTER_ROLE: 'boss' }, self: { key: 'x', role: undefined, roleText: 'boss' }, member: true },
    { name: '空の字は無しとみなす', env: { ROSTER_KEY: '', ROSTER_ROLE: '' }, self: { key: undefined, role: undefined, roleText: undefined }, member: false },
  ])('$name', ({ env, self, member }) => {
    expect(selfOf(env)).toEqual(self);
    expect(keyOf(env)).toBe(self.key);
    expect(roleOf(env)).toBe(self.role);
    expect(isMemberSession(env)).toBe(member);
  });
});

describe('$ROSTER_KEY・$ROSTER_ROLE を読む所は src/self.ts だけ（eslint の規則）', () => {
  const eslint = new ESLint({ cwd: join(import.meta.dirname, '..') });
  const lint = async (text: string, file: string): Promise<string[]> =>
    (await eslint.lintText(text, { filePath: join(import.meta.dirname, '..', file) }))
      .flatMap(r => r.messages.filter(m => m.ruleId === 'no-restricted-syntax').map(m => m.message));

  test('ほかの file で envOf(…, KEY|ROLE)・envName(KEY|ROLE)・ROSTER_KEY・ROSTER_ROLE の欄（分ける書き方も）を読むと止める', async () => {
    const text = [
      'import { envName, envOf } from \'./env.ts\';',
      'export const k = envOf(process.env, \'KEY\');',
      'export const r = envOf(process.env, \'ROLE\');',
      'export const a = process.env.ROSTER_KEY;',
      'export const b = process.env[\'ROSTER_ROLE\'];',
      'export const c = process.env[envName(\'KEY\')];',
      'export const { ROSTER_ROLE: d } = process.env;',
      'export const p = envOf(process.env, \'PROJECT\');',
      '',
    ].join('\n');
    // 型の検査（projectService）は在る file しか読まないので、在る file の名で字を見せる。
    expect(await lint(text, 'src/party.ts')).toHaveLength(6);
  }, 60_000);

  test('src/self.ts では止めない', async () => {
    const text = 'import { envOf } from \'./env.ts\';\nexport const k = envOf(process.env, \'KEY\');\n';
    expect(await lint(text, 'src/self.ts')).toEqual([]);
  }, 60_000);
});
