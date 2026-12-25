import { describe, expect, test } from 'vitest';
import { editRolesConfig } from '../src/jsonc-edit.ts';
import { parseJsonc } from '../src/jsonc.ts';

const NOTE = 'roster start が写した（2026-12-14）';
// match の字は作り物の名（試験の字が、共有の物を止める命令に見えないように）。
const queue = { guard: 'tpm' as const, match: ['stop fake-queue'] };

describe('editRolesConfig（コメントと並びを残して書き足す。t-c36s）', () => {
  test('infra の終わりに 1 名 1 行で足し、前の欄にカンマを足す。字下げは前の欄に合わせ、行末に注', () => {
    const text = `{
  // 上のコメント
  "skill-sets": ["core"],
  "infra": {
    "box": { "guard": "free", "match": ["stop box"] } // 自分の物
  }
}
`;
    const out = editRolesConfig(text, { add: { queue }, merge: {} }, NOTE);
    expect(out).toBe(`{
  // 上のコメント
  "skill-sets": ["core"],
  "infra": {
    "box": { "guard": "free", "match": ["stop box"] }, // 自分の物
    "queue": { "guard": "tpm", "match": ["stop fake-queue"] } // ${NOTE}
  }
}
`);
  });

  test('末尾のカンマが在れば、カンマを足さない', () => {
    const text = '{\n  "infra": {\n    "box": { "guard": "free", "match": ["x"] },\n  },\n}\n';
    const out = editRolesConfig(text, { add: { queue }, merge: {} }, NOTE);
    expect(parseJsonc(out)).toEqual({ infra: { box: { guard: 'free', match: ['x'] }, queue } });
    expect(out).not.toContain(',,');
  });

  test('infra が無ければ、一番外に castlist と infra を足す', () => {
    const text = '{\n  "skill-sets": ["core"]\n}\n';
    const out = editRolesConfig(text, { castlist: 'http://127.0.0.1:8802', add: { queue }, merge: {} }, NOTE);
    expect(parseJsonc(out)).toEqual({ 'skill-sets': ['core'], 'castlist': 'http://127.0.0.1:8802', 'infra': { queue } });
    expect(out).toContain(`  "castlist": "http://127.0.0.1:8802", // ${NOTE}\n`);
    expect(out).toContain(`    "queue": { "guard": "tpm", "match": ["stop fake-queue"] } // ${NOTE}\n`);
  });

  test('castlist が在れば足さない', () => {
    const out = editRolesConfig('{ "castlist": "http://a" }', { castlist: 'http://b', add: {}, merge: {} }, NOTE);
    expect(parseJsonc(out)).toEqual({ castlist: 'http://a' });
  });

  test('1 行の file・{}・空・コメントだけの file にも書ける', () => {
    for (const text of ['{ "skill-sets": ["core"] }', '{}', '', '// 設定\n']) {
      const out = editRolesConfig(text, { add: { queue }, merge: {} }, NOTE);
      expect((parseJsonc(out) as { infra: unknown }).infra).toEqual({ queue });
    }
    expect(editRolesConfig('// 設定\n', { add: { queue }, merge: {} }, NOTE).startsWith('// 設定\n{')).toBe(true);
  });

  test('合わせる名は、guard の字を替え、match の後ろに項目を足す（ほかの字はそのまま）', () => {
    const text = '{\n  "infra": {\n    "queue": { "guard": "free", "match": ["stop fake-queue" /* 元 */], "start": ["x"] }\n  }\n}\n';
    const out = editRolesConfig(text, { add: {}, merge: { queue: { guard: 'tpm', match: ['rm fake-queue'] } } }, NOTE);
    expect(out).toBe('{\n  "infra": {\n    "queue": { "guard": "tpm", "match": ["stop fake-queue", "rm fake-queue" /* 元 */], "start": ["x"] }\n  }\n}\n');
  });

  test('合わせる名の match が空の配列でも足せる', () => {
    const out = editRolesConfig('{ "infra": { "queue": { "guard": "tpm", "match": [] } } }', { add: {}, merge: { queue: { guard: 'tpm', match: ['a', 'b'] } } }, NOTE);
    expect(parseJsonc(out)).toEqual({ infra: { queue: { guard: 'tpm', match: ['a', 'b'] } } });
  });

  test('持ち主: 足す名は match の後ろに書き、合わせる名は無ければ足し、在れば値を替える（同じなら替えない。t-sgnw）', () => {
    const added = editRolesConfig('{ "infra": {} }', { add: { queue: { ...queue, owner: 'ai' } }, merge: {} }, NOTE);
    expect(parseJsonc(added)).toEqual({ infra: { queue: { ...queue, owner: 'ai' } } });
    const text = '{\n  "infra": {\n    "queue": { "guard": "tpm", "match": ["stop fake-queue"] }, // 写した\n    "box": { "guard": "tpm", "match": ["stop fake-box"], "owner": "web" }\n  }\n}\n';
    const out = editRolesConfig(text, { add: {}, merge: { queue: { guard: 'tpm', match: [], owner: 'ai' }, box: { guard: 'tpm', match: [], owner: 'ai' } } }, NOTE);
    expect(out).toBe('{\n  "infra": {\n    "queue": { "guard": "tpm", "match": ["stop fake-queue"], "owner": "ai" }, // 写した\n    "box": { "guard": "tpm", "match": ["stop fake-box"], "owner": "ai" }\n  }\n}\n');
    expect(editRolesConfig(out, { add: {}, merge: { box: { guard: 'tpm', match: [], owner: 'ai' } } }, NOTE)).toBe(out);
  });

  test('同じ回に足すのと合わせるのを両方できる', () => {
    const text = '{\n  "infra": {\n    "queue": { "guard": "free", "match": ["a"] }\n  }\n}\n';
    const out = editRolesConfig(text, { add: { tray: { guard: 'tpm', match: ['p'] } }, merge: { queue: { guard: 'tpm', match: ['b'] } } }, NOTE);
    expect(parseJsonc(out)).toEqual({ infra: { queue: { guard: 'tpm', match: ['a', 'b'] }, tray: { guard: 'tpm', match: ['p'] } } });
  });

  test('行の終わりが CRLF の file には、CRLF の行を足す（review-3 の指摘 6）', () => {
    const text = '{\r\n  // 設定\r\n  "skill-sets": ["core"]\r\n}\r\n';
    const out = editRolesConfig(text, { castlist: 'http://127.0.0.1:8802', add: { queue }, merge: {} }, NOTE);
    expect(out.replaceAll('\r\n', '')).not.toContain('\n');
    expect(out).toContain('  // 設定\r\n');
    expect(parseJsonc(out)).toEqual({ 'skill-sets': ['core'], 'castlist': 'http://127.0.0.1:8802', 'infra': { queue } });
  });

  test('読めない text・一番外が object でない・infra が object でない text は断る', () => {
    expect(() => editRolesConfig('{ "infra": ', { add: { queue }, merge: {} }, NOTE)).toThrow('JSONC として読めない');
    expect(() => editRolesConfig('[]', { add: { queue }, merge: {} }, NOTE)).toThrow('一番外が object');
    expect(() => editRolesConfig('{ "infra": [] }', { add: { queue }, merge: {} }, NOTE)).toThrow('infra が object');
  });
});
