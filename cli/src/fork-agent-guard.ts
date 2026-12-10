// fork の skill（context: fork・agent: <種類>）が、メンバーの知らない agent type を指した時に、Claude Code が知らせずに
// general-purpose（親の model。メンバーなら Opus）で動かすのを止める（台帳 #956。t-pb7b）。
// 新しく足した agent type と直した skill の本文は、動いているメンバーが読み直すまで効かない。その間に呼ぶと、agent type ごとの guard
// （agent_type で見分ける）も効かず、高い model で動く。
// 見る所: subagent の中の shell の命令（Bash・Monitor の PreToolUse）。subagent の写しの初めの入力の「Base directory for this skill: <folder>」から
// 呼んだ skill を引き、その SKILL.md の agent と、hook の入力の agent_type を比べる。違えば命令を止め、メンバーへ返す字を渡す。
// 写し・skill が読めない時は通す（止める訳が分からない物を止めない）。
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Verdict } from './guard.ts';

/** hook の入力のうち、見る欄。 */
interface ForkInput {
  agent_id?: unknown
  agent_type?: unknown
  transcript_path?: unknown
}

/** 写しの頭から読む長さ（初めの入力はここに入る）。 */
const HEAD_BYTES = 256 * 1024;
/** fork の skill の初めの入力の頭の 1 行（skill の字を写した頼みを拾わないよう、頭の行だけを見る）。 */
const SKILL_BASE = /^Base directory for this skill: (.+)$/;

/** subagent の写しの path（hook の transcript_path が subagent 自身の物ならそれ、親の物なら、親の名の folder の subagents/agent-（id）.jsonl）。 */
export function subagentTranscript(transcriptPath: string, agentId: string): string {
  const own = `agent-${agentId}.jsonl`;
  if (basename(transcriptPath) === own) return transcriptPath;
  return join(dirname(transcriptPath), basename(transcriptPath, '.jsonl'), 'subagents', own);
}

/** 写しの頭を読む。 */
function head(file: string): string {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(HEAD_BYTES);
    const n = readSync(fd, buf, 0, HEAD_BYTES, 0);
    return buf.subarray(0, n).toString('utf8');
  }
  finally {
    closeSync(fd);
  }
}

/** 写しの初めの入力（type が user の初めの行）の字。 */
function firstPrompt(text: string): string | undefined {
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let row: { type?: unknown, message?: { content?: unknown } };
    try {
      row = JSON.parse(line) as typeof row;
    }
    catch {
      continue;
    }
    if (row.type !== 'user') continue;
    const content = row.message?.content;
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) return content.map(c => (typeof c === 'object' && c !== null && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).join('\n');
    return undefined;
  }
  return undefined;
}

/** SKILL.md の frontmatter から、fork の skill の agent type（agent）を読む。fork でない・agent が無ければ undefined。 */
export function forkAgentOf(skillMd: string): string | undefined {
  const m = /^---\n([\s\S]*?)\n---/.exec(skillMd);
  const fm = m?.[1];
  if (fm === undefined || !/^context:\s*fork\s*$/m.test(fm)) return undefined;
  return /^agent:\s*["']?([\w-]+)["']?\s*$/m.exec(fm)?.[1];
}

/** subagent の中の shell の命令の前に、呼んだ fork の skill の agent type と、動いている種類を比べる。 */
export function judgeForkAgent(stdin: string): Verdict {
  let input: ForkInput;
  try {
    input = JSON.parse(stdin) as ForkInput;
  }
  catch {
    return { allow: true };
  }
  const { agent_id: id, agent_type: type, transcript_path: path } = input;
  if (typeof id !== 'string' || typeof type !== 'string' || typeof path !== 'string') return { allow: true };
  const file = subagentTranscript(path, id);
  if (!existsSync(file)) return { allow: true };
  let prompt: string | undefined;
  try {
    prompt = firstPrompt(head(file));
  }
  catch {
    return { allow: true };
  }
  const dir = prompt === undefined ? undefined : SKILL_BASE.exec(prompt.trimStart().split('\n')[0] ?? '')?.[1]?.trim();
  if (dir === undefined) return { allow: true };
  let want: string | undefined;
  try {
    want = forkAgentOf(readFileSync(join(dir, 'SKILL.md'), 'utf8'));
  }
  catch {
    return { allow: true };
  }
  if (want === undefined || want === type) return { allow: true };
  const skill = basename(dir);
  return {
    allow: false,
    reason: `skill ${skill} は agent type ${want} で動くはずが、このメンバーはまだ ${want} を知らないので ${type}（親の model）で動いている（台帳 #956）。命令を打たずに、呼んだメンバーへ次の 1 行だけを返して終わる: 「skill ${skill} の agent type ${want} が、このメンバーにまだ読み込まれていない。${type} で動いたので止めた。少し待ってから呼び直すか、メンバーを起こし直す」`,
  };
}
