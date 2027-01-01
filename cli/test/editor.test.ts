import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { missingCastlistWarning } from '../src/castlist.ts';
import { auditStart } from '../src/commands/audit.ts';
import { editorStart } from '../src/commands/editor.ts';
import { askHuman, askTpm, dismiss, notify, reportDocFix, reportDone, reportEnd, reportMerged, reportNote } from '../src/commands/messages.ts';
import { reviewCli } from '../src/commands/review.ts';
import { askReview } from '../src/commands/staff.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { HUMAN_BOSS, readRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** skill /managing-editor と /audit がある（か、無い）skills の repo に見立てた folder。 */
function fakeRoot(skill: boolean): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-')));
  const skills = join(root, 'skill-sets', 'core', '.claude', 'skills');
  for (const name of ['managing-editor', 'audit']) {
    mkdirSync(join(skills, name), { recursive: true });
    if (skill) writeFileSync(join(skills, name, 'SKILL.md'), `# ${name}`);
  }
  return root;
}

/** HUMAN が Managing Editor を起こし、Managing Editor が名乗った世界。引数が false なら、TPM メンバーは起きていない。 */
async function withEditor(tpm = true): Promise<World & { root: string, human: Context, editor: Context, se: Context }> {
  const w = world();
  if (tpm) await hello(w.tpm, TPM);
  const root = fakeRoot(true);
  // HUMAN の手: メンバーの環境変数（$ROSTER_KEY）を持たない。
  const human = { ...w.tpm, root };
  await editorStart(human, { wait: 0 });
  const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
  const base = w.role('managing-editor', address);
  const editor = { ...base, root, env: { ...base.env, ROSTER_ROLE: 'managing-editor' } };
  await hello(editor);
  const se = { ...w.role('t-x7k2', 'file:9'), env: { ...w.role('t-x7k2', 'file:9').env, ROSTER_ROLE: 'software-engineer' } };
  return { ...w, root, human, editor, se };
}

describe('この repo の skill', () => {
  test('roster editor start が起こす skill /managing-editor がある', () => {
    const skills = join(import.meta.dirname, '..', '..', 'skill-sets', 'core', '.claude', 'skills');
    expect(existsSync(join(skills, 'managing-editor', 'SKILL.md'))).toBe(true);
  });
});

describe('roster editor start', () => {
  test('HUMAN が打つと、名簿に HUMAN の直下の行を書き、居場所を作る', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    const human = { ...w.tpm, root: fakeRoot(true) };
    expect(await editorStart(human, { wait: 0 })).toEqual([
      '起こした: Managing Editor（file:1・Opus 5.5 · medium）',
      `folder: ${w.project}`,
      'この居場所で、文言の方針を Managing Editor にじかに伝える。2 度目からは、先に /clear を打ってから /managing-editor を呼ぶ',
      '名乗り（roster hello）は待っていない',
    ]);
    expect(w.wire.command('file:1')).toBe(`${human.root}/cli/bin/roster run-role managing-editor --project ${w.project} --state ${w.tpm.state.dir}`);
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'Managing Editor' }]);
    expect(readRole(w.tpm, 'managing-editor')).toMatchObject({ role: 'managing-editor', boss: HUMAN_BOSS, title: 'Managing Editor' });
  });

  test('model などは 旗 > config.jsonc の managing-editor の欄 > 役割の既定', async () => {
    const w = world({ 'managing-editor': { effort: 'high' } });
    const human = { ...w.tpm, root: fakeRoot(true) };
    expect((await editorStart(human, { wait: 0, model: 'claude-fable-5-2' }))[0]).toBe('起こした: Managing Editor（file:1・Fable 5.2 · high）');
  });

  test('Codex CLI で起こす設定は断る（サブエージェントの守りが Codex に無い）', async () => {
    const w = world({ 'managing-editor': { cli: 'codex' } });
    await expect(editorStart({ ...w.tpm, root: fakeRoot(true) }, { wait: 0 })).rejects.toThrow(/managing-editor を Codex で起こす設定ですが/);
    expect(w.wire.list()).toEqual([]);
  });

  test('1 人だけ。もうあれば断り、居場所が消えていれば起こし直す', async () => {
    const w = await withEditor();
    await expect(editorStart(w.human, { wait: 0 })).rejects.toThrow(/Managing Editor の居場所はもうあります（file:1）。その居場所で \/clear を打ってから、\/managing-editor を呼んでください/);
    w.wire.stop('file:1');
    expect(await roles(w.tpm)).toContain('- managing-editor  Managing Editor  消えた（居場所が無い。起こし直すのは HUMAN: roster editor start）');
    expect((await editorStart(w.human, { wait: 0 }))[0]).toBe('起こし直した: Managing Editor（file:2・Opus 5.5 · medium）');
  });

  test('Auditor と並んで居られる（Key が別）', async () => {
    const w = await withEditor();
    expect((await auditStart(w.human, { wait: 0 }))[0]).toBe('起こした: Audit（file:2・Fable 5.2 · high）');
    expect(w.wire.list().map(s => s.title)).toEqual(['Managing Editor', 'Audit']);
  });

  test('メンバーの居場所からは起こせない。skill /managing-editor が無ければ起こさない', async () => {
    const w = await withEditor();
    await expect(editorStart({ ...w.se, root: w.root }, { wait: 0 })).rejects.toThrow(/Managing Editor を起こすのは HUMAN です/);
    await expect(editorStart({ ...world().tpm, root: fakeRoot(false) }, { wait: 0 })).rejects.toThrow(/skill \/managing-editor がまだありません/);
  });

  test('TPM メンバーは、起こせない・依頼書を送れない・【dismiss】を送れない・閉じられない。知らせは送れる', async () => {
    const w = await withEditor();
    await expect(assign(w.tpm, 'managing-editor', { role: 'software-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow('Managing Editor（Key managing-editor）は、HUMAN が roster editor start で起こします');
    await expect(assign(w.tpm, 't-x7k2', { role: 'managing-editor', brief: BRIEF, wait: 0 })).rejects.toThrow(/HUMAN が roster editor start で起こします/);
    await expect(dismiss(w.tpm, 'managing-editor', { handover: false })).rejects.toThrow(/Managing Editor に【dismiss】は送れません/);
    await expect(close(w.tpm, 'managing-editor')).rejects.toThrow('Managing Editor は、HUMAN が起こし、閉じます。roster close では閉じられません（居場所が消えていたら、HUMAN が roster editor start で起こし直す）');
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'Managing Editor' }]);
    expect(await notify(w.tpm, 'managing-editor', { text: '受け取った' })).toEqual(['送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });
});

describe('Managing Editor の roster hello', () => {
  test('題と状態を出し、知らせの先を返す', async () => {
    const w = await withEditor();
    expect(await hello(w.editor)).toEqual([
      ...missingCastlistWarning(w.tpm),
      '役割: Managing Editor',
      '課題の Key: managing-editor',
      `文言の方針の file: ${join(w.tpm.state.dir, 'wording', 'policy.md')}（まだ無い。HUMAN から方針を受けたら、ここに書く）`,
      '知らせの先（組織の上の TPM 側の行）: Technical Program Manager（file:tpm）',
      '自分の宛先: file:1',
    ]);
    expect(w.wire.status('file:1')).toEqual({ model: 'Opus 5.5 · medium', wait: '回答待ち(HUMAN): 文言の方針・確かめの頼み' });
    expect(w.wire.look('file:1')).toEqual({ title: 'Managing Editor', color: 'Yellow' });
  });

  test('TPM メンバーが起きていなくても名乗れる', async () => {
    const w = await withEditor(false);
    expect(await hello(w.editor)).toContain('知らせの先（組織の上の TPM 側の行）: 無い（起きていない）');
  });
});

describe('Managing Editor が打たない命令', () => {
  test('PR・【done】・HUMAN への確認・レビューの頼み・知らせの命令は断る。問いは打てる', async () => {
    const w = await withEditor();
    const page = 'http://127.0.0.1:8801/-p/managing-editor/confirm-1.html';
    for (const [command, run] of [
      ['roster report done', () => reportDone(w.editor, { kind: 'result', summary: 's', remaining: 'なし', decisions: 'なし', points: [] })],
      ['roster report end', () => reportEnd(w.editor, { prs: [], removed: [], left: 'なし' })],
      ['roster report merged', () => reportMerged(w.editor, { pr: 'https://github.com/o/r/pull/7', note: 'x' })],
      ['roster report doc-fix', () => reportDocFix(w.editor, { pr: 'https://github.com/o/r/pull/7', note: 'x' })],
      ['roster ask human', () => askHuman(w.editor, { url: page, items: ['x'], waitingFor: 'x' })],
      ['roster report note', () => reportNote(w.editor, { text: 'x' })],
      ['roster ask review', () => askReview(w.editor, { url: 'https://github.com/o/r/pull/7', wait: 0 })],
    ] as const) await expect(async () => await run(), command).rejects.toThrow(`Managing Editor は ${command} を打ちません。文言の判定と直しの頼みは`);
    expect(w.posted('tpm')).toEqual([]);
    expect((await askTpm(w.editor, { text: '方針の file の置き場を教えてほしい', waitingFor: '置き場' }))[0]).toBe('送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
  });

  test('roster review cli は Managing Editor の行を断る（レビューのメンバーが付かない）', async () => {
    const w = await withEditor();
    expect(() => reviewCli(w.tpm, 'managing-editor', 'codex')).toThrow('Managing Editor には、レビューのメンバーが付きません');
  });
});
