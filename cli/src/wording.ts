// 文言の方針の置き場と、書ける者（AI-141）。
// 方針は、状態の folder（組織では全ての班で同じ folder）の wording/policy.md に置く。repo に置かない: repo に置くと直しが PR になり、常駐の Managing Editor が書けないため（計画 plan-2 の段 2）。
// 書けるのは、Managing Editor の主の会話だけ（hook の入力に agent_id が無い）。Managing Editor のサブエージェント・ほかの役・TPM メンバーは書けない（guard が止める）。
import { join } from 'node:path';
import type { Context } from './context.ts';
import type { GuardedPaths } from './org-adopt.ts';
import type { RoleName } from './protocol.ts';

/** 状態の folder の中の、文言の方針の folder（方針の file と、頼みごとの方針の抜き書きを置く）。 */
export const WORDING_DIR = 'wording';
/** 文言の方針の file の名。 */
export const POLICY_FILE = 'policy.md';

/** 文言の方針の folder と file の在り処。 */
export function wordingFiles(state: Pick<Context['state'], 'dir'>): { dir: string, policy: string } {
  const dir = join(state.dir, WORDING_DIR);
  return { dir, policy: join(dir, POLICY_FILE) };
}

/** guard が書き込み・消しを止める物（文言の方針の folder とその中の全て）。 */
export const guardedWording = (state: Pick<Context['state'], 'dir'>): GuardedPaths => ({ files: [], dirs: [wordingFiles(state).dir] });

/** hook の入力に agent_id が在るか（サブエージェントの道具の呼び。agent type が読み込まれず general-purpose で動いた物も、これで見分ける。review-1 の指摘 2）。 */
export function fromSubagent(stdin: string): boolean {
  try {
    const id = (JSON.parse(stdin) as { agent_id?: unknown }).agent_id;
    return typeof id === 'string' && id !== '';
  }
  catch {
    return false;
  }
}

/** 文言の方針の folder を書いてよいか: 役が Managing Editor で、主の会話（サブエージェントでない）の時だけ。 */
export const writesWording = (role: string | undefined, stdin: string): boolean => role === 'managing-editor' && !fromSubagent(stdin);

/** Managing Editor の居場所のサブエージェントに止める道具（shell を動かす道具と、file を書き替える道具）。 */
export const EDITOR_SUBAGENT_DENIED = ['Bash', 'Monitor', 'Edit', 'Write', 'NotebookEdit'] as const;

/**
 * Managing Editor の居場所のサブエージェント（hook の入力に agent_id が在る）の、shell と書く道具の呼びを止める答え（止めなければ undefined）。
 * agent type の値に依らない: 足したばかりの agent type は読み直すまで効かず、fork の skill は general-purpose（Bash・Edit・Write を持つ）で動くため（AI-141 の計画 3-2）。
 * wording-checker は Read・Grep・Glob と用語集の読む口だけを使うので、困らない。
 */
export function editorSubagentVerdict(role: string | undefined, stdin: string): { allow: false, reason: string } | undefined {
  if (role !== 'managing-editor' || !fromSubagent(stdin)) return undefined;
  let tool: unknown;
  try {
    tool = (JSON.parse(stdin) as { tool_name?: unknown }).tool_name;
  }
  catch {
    return undefined;
  }
  if (typeof tool !== 'string' || !(EDITOR_SUBAGENT_DENIED as readonly string[]).includes(tool)) return undefined;
  return { allow: false, reason: `Managing Editor の居場所のサブエージェントは、${tool} を使いません（${EDITOR_SUBAGENT_DENIED.join('・')} を全て止める。AI-141）。使えるのは Read・Grep・Glob と用語集の読む口だけです。渡された差分の file と方針の抜き書きを読み、判定の形で返してください。` };
}

/** 文言の方針の folder を書く手を止める時の訳。 */
export const wordingWriteReason = (hit: string): string =>
  `文言の方針の folder（${hit}）は、Managing Editor の主の会話だけが書きます（方針は HUMAN が Managing Editor に伝え、Managing Editor が書く。AI-141）。方針を替えてほしい時は、HUMAN に伝えるか、roster ask tpm で頼んでください。`;

/**
 * permissions.deny に足す、文言の方針の folder への Edit の rule（Claude Code は Edit・Write・NotebookEdit の手を全て Edit(path) で照らす。org-adopt.ts の orgFileDenies と同じ）。
 * Managing Editor には付けない（主の会話が書く。サブエージェントの手は、guard の読むだけの守りが止める）。
 */
export function wordingDenies(state: Pick<Context['state'], 'dir'>, role: RoleName | undefined): string[] {
  if (role === 'managing-editor') return [];
  return [`Edit(/${wordingFiles(state).dir}/**)`];
}
