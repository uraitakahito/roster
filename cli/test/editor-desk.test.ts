// Managing Editor と組織の上の TPM 側の行の間の道（AI-141 の段 6）: 【edit-request】【ask-editor】【editor-answer】。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askEditor, editorAnswer, editRequest, readEditorAsks } from '../src/commands/editor-desk.ts';
import { editorStart } from '../src/commands/editor.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { sentLog } from '../src/renamed.ts';
import { writeRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

function fakeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-')));
  const dir = join(root, 'skill-sets', 'core', '.claude', 'skills', 'managing-editor');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '# managing-editor');
  return root;
}

/** TPM メンバー・課題のメンバー（t-x7k2）と、editor が true なら名乗った Managing Editor が居る世界。 */
async function setup(editor = true): Promise<World & { se: Context, editor?: Context }> {
  const w = world();
  await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: BRIEF, wait: 0 });
  const seAddress = w.wire.list().find(s => s.title.startsWith('SWE'))?.address ?? '';
  const seBase = w.role('t-x7k2', seAddress);
  const se = { ...seBase, env: { ...seBase.env, ROSTER_ROLE: 'software-engineer' } };
  await hello(se);
  if (!editor) return { ...w, se };
  const root = fakeRoot();
  await editorStart({ ...w.tpm, root }, { wait: 0 });
  const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
  const base = w.role('managing-editor', address);
  const me = { ...base, root, env: { ...base.env, ROSTER_ROLE: 'managing-editor' } };
  await hello(me);
  return { ...w, se, editor: me };
}

describe('Managing Editor と上の TPM 側の行の道', () => {
  test('【edit-request】は上の TPM 側の行へじかに届く。Managing Editor のほかは打てない', async () => {
    const w = await setup();
    const out = await editRequest(w.editor!, '「みな」を「全て」に揃えてほしい（docs/guide.md）');
    expect(out[0]).toMatch(/^送った: 【edit-request】→ /);
    expect(sentLog(w.tpm.state).at(-1)).toMatchObject({ heading: 'edit-request', peer: true });
    await expect(editRequest(w.se, 'x')).rejects.toThrow(/Managing Editor が打ちます/);
    await expect(editRequest(w.editor!, '  ')).rejects.toThrow(/本文が空/);
  });

  test('【ask-editor】は上の TPM 側の行だけが打て、【editor-answer】が返事の先を付けて相談した行へ返る', async () => {
    const w = await setup();
    await expect(askEditor(w.se, 'x')).rejects.toThrow(/組織の上の TPM 側の行.*roster ask tpm/);
    const asked = await askEditor(w.tpm, '課題のメンバーが判定 #3 の指摘 2 を受けないと言う。訳: 用語集の字に合わせた。通してよいか');
    expect(asked).toEqual([expect.stringMatching(/^送った: 【ask-editor】→ /) as string, '相談 #1（答えは【editor-answer】で届く）']);
    const ask = sentLog(w.tpm.state).find(l => l.heading === 'ask-editor');
    expect(readEditorAsks(w.tpm)).toMatchObject([{ n: 1, id: ask?.id }]);
    expect(readEditorAsks(w.tpm)[0]?.answered).toBeUndefined();
    await expect(editorAnswer(w.se, 'x')).rejects.toThrow(/Managing Editor が打ちます/);
    const answered = await editorAnswer(w.editor!, '通してよい。roster wording allow 3 --note で通した');
    expect(answered).toEqual([expect.stringMatching(/^送った: 【editor-answer】→ /) as string, '答えた: 相談 #1']);
    expect(sentLog(w.tpm.state).at(-1)).toMatchObject({ heading: 'editor-answer', replyTo: ask?.id });
    expect(readEditorAsks(w.tpm)[0]?.answered).toBeDefined();
    await expect(editorAnswer(w.editor!, 'また', 1)).rejects.toThrow(/もう答えています/);
    await expect(editorAnswer(w.editor!, 'また')).rejects.toThrow(/答えていない相談が 0 つ/);
  });

  test('答えていない相談が 2 つなら --request で名指す。答えていない相談は名乗りに出る', async () => {
    const w = await setup();
    await askEditor(w.tpm, '一つ目');
    await askEditor(w.tpm, '二つ目');
    await expect(editorAnswer(w.editor!, 'x')).rejects.toThrow(/答えていない相談が 2 つ.*#1 一つ目／#2 二つ目/);
    const again = await hello(w.editor!);
    expect(again.join('\n')).toMatch(/答えていない相談（2 件[\s\S]*相談 #1（[\s\S]*一つ目/);
    expect((await editorAnswer(w.editor!, '二つ目の答え', 2))[1]).toBe('答えた: 相談 #2');
  });

  test('Managing Editor が起きていなければ相談を送らず、記録も書かない', async () => {
    const w = await setup(false);
    await expect(askEditor(w.tpm, 'x')).rejects.toThrow(/Managing Editor が起きていません.*roster editor start/);
    expect(readEditorAsks(w.tpm)).toEqual([]);
  });

  test('組織: Director は打て、部下の TPM メンバーは断られ（roster ask director を示す）、【edit-request】は Director へ届く（review-11 の提案 5）', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering' });
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    writeRole(w.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
    const ai = w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir });
    await hello(ai, { model: 'claude-opus-5-5', effort: 'medium' });
    const root = fakeRoot();
    await editorStart({ ...w.tpm, root }, { wait: 0 });
    const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
    const base = w.role('managing-editor', address);
    const editor = { ...base, root, env: { ...base.env, ROSTER_ROLE: 'managing-editor' } };
    await hello(editor);
    await expect(askEditor(ai, 'x')).rejects.toThrow(/部下の TPM メンバーは roster ask director/);
    expect((await askEditor(w.tpm, '相談'))[1]).toBe('相談 #1（答えは【editor-answer】で届く）');
    await editRequest(editor, '直して');
    const req = sentLog(editor.state).find(l => l.heading === 'edit-request');
    expect(req?.recipient?.key).toBe('director');
  });

  test('送りが落ちたら、取った番号を消す（記録の無い相談を残さない。review-11 の指摘 2）', async () => {
    const w = await setup();
    const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
    w.wire.stop(address);
    await expect(askEditor(w.tpm, 'x')).rejects.toThrow();
    expect(readEditorAsks(w.tpm)).toEqual([]);
  });
});
