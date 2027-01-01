// 文言の方針の置き場と、書ける者（AI-141 の段 2）。
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { guard } from '../src/commands/infra.ts';
import { editorSubagentVerdict, fromSubagent, wordingDenies, wordingFiles, writesWording } from '../src/wording.ts';
import { touchesGuarded, writesGuarded } from '../src/org-adopt.ts';
import { world } from './helpers.ts';

const bash = (command: string, agent?: { id: string, type: string }): string =>
  JSON.stringify({ tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_id: agent.id, agent_type: agent.type }) });
const edit = (tool: string, path: string, agent?: { id: string, type: string }): string =>
  JSON.stringify({ tool_name: tool, tool_input: tool === 'NotebookEdit' ? { notebook_path: path } : { file_path: path }, ...(agent === undefined ? {} : { agent_id: agent.id, agent_type: agent.type }) });
const SUB = { id: 'a1b2c3', type: 'wording-checker' };
const GENERAL = { id: 'a9z8y7', type: 'general-purpose' };

/** key のメンバー（役は role）の周り。 */
const as = (w: ReturnType<typeof world>, role: string, key = role === 'managing-editor' ? 'managing-editor' : 't-x7k2') =>
  ({ ...w.role(key, 'file:1'), env: { ROSTER_KEY: key, ROSTER_ROLE: role } });

describe('文言の方針の file の在り処', () => {
  test('状態の folder の wording/policy.md', () => {
    const w = world();
    expect(wordingFiles(w.tpm.state)).toEqual({ dir: join(w.tpm.state.dir, 'wording'), policy: join(w.tpm.state.dir, 'wording', 'policy.md') });
  });

  test('書けるのは Managing Editor の主の会話だけ（agent_id の在る呼びはサブエージェント）', () => {
    expect(fromSubagent(bash('x'))).toBe(false);
    expect(fromSubagent(bash('x', SUB))).toBe(true);
    expect(fromSubagent('not json')).toBe(false);
    expect(writesWording('managing-editor', bash('x'))).toBe(true);
    expect(writesWording('managing-editor', bash('x', SUB))).toBe(false);
    expect(writesWording('software-engineer', bash('x'))).toBe(false);
    expect(writesWording(undefined, bash('x'))).toBe(false);
  });

  test('permissions.deny の Edit の rule は、Managing Editor のほか（TPM メンバーも）に付ける', () => {
    const w = world();
    const rule = `Edit(/${join(w.tpm.state.dir, 'wording')}/**)`;
    expect(wordingDenies(w.tpm.state, 'software-engineer')).toEqual([rule]);
    expect(wordingDenies(w.tpm.state, undefined)).toEqual([rule]);
    expect(wordingDenies(w.tpm.state, 'managing-editor')).toEqual([]);
    expect(rule.startsWith('Edit(//')).toBe(true);
  });
});

describe('guard: 文言の方針の folder を書く手', () => {
  test('Managing Editor の主の会話は、Edit・Write で方針の file を書ける（読むだけの守りの例外）。project の folder はこれまでどおり止める', async () => {
    const w = world();
    const { policy } = wordingFiles(w.tpm.state);
    const me = as(w, 'managing-editor');
    for (const tool of ['Edit', 'Write']) expect(await guard(me, edit(tool, policy)), tool).toEqual({ allow: true });
    expect(await guard(me, edit('Write', join(wordingFiles(w.tpm.state).dir, 'requests', '141.md')))).toEqual({ allow: true });
    expect((await guard(me, edit('Write', join(w.project, 'README.md')))).allow).toBe(false);
  });

  test('Managing Editor のサブエージェントは、agent type が読まれずに general-purpose で動いても、方針の file を書けない', async () => {
    const w = world();
    const { policy } = wordingFiles(w.tpm.state);
    const me = as(w, 'managing-editor');
    for (const agent of [SUB, GENERAL]) {
      for (const tool of ['Edit', 'Write', 'NotebookEdit']) {
        // 段 3 からは、サブエージェントの書く道具を、方針の folder の守りより前に全て止める（訳はその守りの字）。
        expect(await guard(me, edit(tool, policy, agent)), `${agent.type} ${tool}`).toEqual({ allow: false, reason: expect.stringContaining('Managing Editor の居場所のサブエージェントは') as string });
      }
      expect((await guard(me, bash(`echo x > ${policy}`, agent))).allow, agent.type).toBe(false);
    }
  });

  test('ほかのメンバーと TPM メンバーは、書く道具でも Bash でも書けない・消せない。読むのは通す', async () => {
    const w = world();
    const { dir, policy } = wordingFiles(w.tpm.state);
    mkdirSync(dir, { recursive: true });
    for (const ctx of [as(w, 'software-engineer'), as(w, 'staff-engineer'), w.tpm]) {
      const who = ctx.env.ROSTER_ROLE ?? 'tpm';
      for (const tool of ['Edit', 'Write']) expect((await guard(ctx, edit(tool, policy))).allow, `${who} ${tool}`).toBe(false);
      for (const command of [`echo x > ${policy}`, `echo x >> ${policy}`, `tee ${policy} < /dev/null`, `sed -i s/a/b/ ${policy}`, `rm -rf ${dir}`, `mv ${policy} /tmp/p.md`, `cp /tmp/p.md ${policy}`, `cd ${dir} && echo x > policy.md`]) {
        expect(await guard(ctx, bash(command)), `${who} ${command}`).toEqual({ allow: false, reason: expect.stringContaining('文言の方針の folder') as string });
      }
      expect((await guard(ctx, bash(`cat ${policy}`))).allow, `${who} cat`).toBe(true);
      expect((await guard(ctx, bash(`cp ${policy} /tmp/p.md`))).allow, `${who} cp from`).toBe(true);
    }
  });
});

describe('guard: Managing Editor の居場所のサブエージェント（段 3）', () => {
  const tool = (name: string, input: Record<string, unknown>, agent?: { id: string, type: string }): string =>
    JSON.stringify({ tool_name: name, tool_input: input, ...(agent === undefined ? {} : { agent_id: agent.id, agent_type: agent.type }) });

  test('agent type に依らず、用語集の読む口のほかの hook に届く道具を全て止める（shell・書く道具・MCP の書く口・外へ送る道具。review-5 の指摘 1）', async () => {
    const w = world();
    const me = as(w, 'managing-editor');
    for (const agent of [SUB, GENERAL]) {
      for (const hook of [
        tool('Bash', { command: 'cat /tmp/x' }, agent),
        tool('Monitor', { command: 'tail -f /tmp/x' }, agent),
        tool('Edit', { file_path: join(w.project, 'README.md') }, agent),
        tool('Write', { file_path: '/tmp/wording-1.html' }, agent),
        tool('NotebookEdit', { notebook_path: '/tmp/x.ipynb' }, agent),
        tool('mcp__glossary-server__propose_term', { term: 'x' }, agent),
        tool('mcp__artifact-shelf__put_page', { html: 'x' }, agent),
        tool('SendMessage', { to: 'main', message: 'x' }, agent),
        tool('Agent', { prompt: 'x' }, agent),
      ]) {
        expect(await guard(me, hook), `${agent.type} ${hook}`).toEqual({ allow: false, reason: expect.stringContaining('Managing Editor の居場所のサブエージェントは') as string });
      }
    }
  });

  test('用語集の読む口は通す（Read・Grep・Glob は hook に届かない）。主の会話の Bash と、ほかの役のサブエージェントは、この守りに当てない', async () => {
    const w = world();
    const me = as(w, 'managing-editor');
    for (const name of ['mcp__glossary-server__get_term', 'mcp__glossary-server__search_terms']) expect(editorSubagentVerdict('managing-editor', tool(name, {}, SUB)), name).toBeUndefined();
    expect(await guard(me, tool('Bash', { command: 'roster hello' }))).toEqual({ allow: true });
    expect(editorSubagentVerdict('software-engineer', tool('Bash', { command: 'ls' }, GENERAL))).toBeUndefined();
    expect(editorSubagentVerdict('managing-editor', 'not json')).toBeUndefined();
  });
});

describe('まだ無い path を、在る親まで上って解く（review-4 の提案 1）', () => {
  test('symlink の下の、まだ無い方針の folder と file を、symlink の字でも解いた字でも当てる', () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-real-')));
    const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-link-'))), 'state');
    symlinkSync(real, link);
    for (const [guarded, target] of [[link, real], [real, link]] as const) {
      const g = { files: [], dirs: [join(guarded, 'wording')] };
      expect(writesGuarded([join(target, 'wording', 'policy.md')], '/', g), `${guarded} ← ${target}`).toBeDefined();
      expect(touchesGuarded(`echo x > ${join(target, 'wording', 'policy.md')}`, '/', g), `${guarded} ← ${target}`).toBeDefined();
      expect(writesGuarded([join(target, 'other', 'x.md')], '/', g)).toBeUndefined();
    }
  });
});
