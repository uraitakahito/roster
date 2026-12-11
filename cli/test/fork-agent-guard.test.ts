// fork の skill が、メンバーの知らない agent type を指して general-purpose に落ちた時に止める（台帳 #956。t-pb7b）。
// 写しと skill は一時の folder に作り、hook の入力（agent_id・agent_type・transcript_path）を渡して判じる。
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { guard } from '../src/commands/infra.ts';
import { forkAgentOf, judgeForkAgent, subagentTranscript } from '../src/fork-agent-guard.ts';
import { world } from './helpers.ts';

const SKILL = (agent: string, fork = true): string => `---\nname: ship-read\ndescription: x\n${fork ? 'context: fork\n' : ''}agent: ${agent}\nbackground: false\n---\n\n# 本文\n`;

/** 親の写し・subagent の写し・skill の folder を作り、hook の入力を返す。parentPath が true なら、transcript_path は親の写し。 */
function setup(options: { skillAgent?: string, fork?: boolean, agentType: string, prompt?: string, parentPath?: boolean, noSubTranscript?: boolean }) {
  const root = mkdtempSync(join(tmpdir(), 'fork-agent-'));
  const skillDir = join(root, 'skills', 'ship-read');
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(join(skillDir, 'SKILL.md'), SKILL(options.skillAgent ?? 'ship-reader', options.fork ?? true));
  const parent = join(root, 'session-1.jsonl');
  writeFileSync(parent, '');
  const subDir = join(root, 'session-1', 'subagents');
  mkdirSync(subDir, { recursive: true });
  const sub = join(subDir, 'agent-a1.jsonl');
  const prompt = options.prompt ?? `Base directory for this skill: ${skillDir}\n\n# 本文`;
  if (options.noSubTranscript !== true) {
    writeFileSync(sub, [
      JSON.stringify({ type: 'user', message: { role: 'user', content: prompt } }),
      JSON.stringify({ type: 'assistant', message: { content: [] } }),
    ].join('\n'));
  }
  const stdin = JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'roster watch log https://github.com/o/r/pull/7' }, agent_id: 'a1', agent_type: options.agentType, transcript_path: options.parentPath === false ? sub : parent });
  return { stdin, parent, sub, skillDir };
}

describe('fork の skill の agent type（台帳 #956）', () => {
  test('skill が指す種類と違う種類（general-purpose）で動いていれば止め、メンバーへ返す字を渡す', () => {
    const { stdin } = setup({ agentType: 'general-purpose' });
    const v = judgeForkAgent(stdin);
    expect(v.allow).toBe(false);
    if (!v.allow) {
      expect(v.reason).toContain('skill ship-read は agent type ship-reader で動くはずが');
      expect(v.reason).toContain('general-purpose（親の model）で動いている（台帳 #956）');
    }
  });

  test('同じ種類で動いていれば通す。transcript_path が subagent 自身の写しでも引ける', () => {
    expect(judgeForkAgent(setup({ agentType: 'ship-reader' }).stdin)).toEqual({ allow: true });
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', parentPath: false }).stdin).allow).toBe(false);
  });

  test('fork でない skill・agent の無い skill・skill から呼ばれていない subagent・写しが無い時は通す', () => {
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', fork: false }).stdin)).toEqual({ allow: true });
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', prompt: 'ふつうの頼み' }).stdin)).toEqual({ allow: true });
    // skill の字を写した頼み（Base directory の行が頭でない）は、skill から呼ばれた subagent とみなさない（review-13 の提案）
    const { skillDir } = setup({ agentType: 'general-purpose' });
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', prompt: `次の skill を読んで:\nBase directory for this skill: ${skillDir}` }).stdin)).toEqual({ allow: true });
    // 同じ字が頭にあれば止める（写しの頭の空白は落として見る）
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', prompt: `\nBase directory for this skill: ${skillDir}\n\n# 本文` }).stdin).allow).toBe(false);
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', noSubTranscript: true }).stdin)).toEqual({ allow: true });
    expect(judgeForkAgent(setup({ agentType: 'general-purpose', skillAgent: 'general-purpose' }).stdin)).toEqual({ allow: true });
    expect(judgeForkAgent(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }))).toEqual({ allow: true });
    expect(judgeForkAgent('not json')).toEqual({ allow: true });
  });

  test('guard の入口でも止め、止めた事を残す', async () => {
    const w = world();
    const member = { ...w.role('t-pb7b', 'file:1'), env: { ROSTER_KEY: 't-pb7b', ROSTER_ROLE: 'software-engineer' } };
    const v = await guard(member, setup({ agentType: 'general-purpose' }).stdin);
    expect(v.allow).toBe(false);
    expect(await guard(member, setup({ agentType: 'ship-reader' }).stdin)).toEqual({ allow: true });
  });

  test('subagentTranscript・forkAgentOf', () => {
    expect(subagentTranscript('/p/s-1.jsonl', 'a9')).toBe('/p/s-1/subagents/agent-a9.jsonl');
    expect(subagentTranscript('/p/s-1/subagents/agent-a9.jsonl', 'a9')).toBe('/p/s-1/subagents/agent-a9.jsonl');
    expect(forkAgentOf(SKILL('figure-fixer'))).toBe('figure-fixer');
    expect(forkAgentOf(SKILL('figure-fixer', false))).toBeUndefined();
    expect(forkAgentOf('# frontmatter 無し')).toBeUndefined();
  });
});
