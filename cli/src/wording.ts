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

/**
 * Managing Editor の居場所のサブエージェントに通す、guard の hook に届く道具（用語集の読む口だけ）。Read・Grep・Glob は hook の matcher に無いので、書かなくても通る。
 * WebFetch・WebSearch も matcher に無いので、この守りでは止まらない（外へ書く道具ではない）。
 */
export const EDITOR_SUBAGENT_ALLOWED = ['mcp__glossary-server__get_term', 'mcp__glossary-server__search_terms'] as const;

/**
 * Managing Editor の居場所のサブエージェント（hook の入力に agent_id が在る）の、hook に届く道具の呼びを、通す物の表のほかは全て止める答え（止めなければ undefined）。
 * shell（Bash・Monitor）・書く道具（Edit・Write・NotebookEdit）・MCP の書く口（用語集の propose_term など）・外へ送る道具（SendMessage・Agent・Workflow など）が止まる。
 * agent type の値に依らない: 足したばかりの agent type は読み直すまで効かず、fork の skill は general-purpose（常駐の全ての道具を持つ）で動くため（AI-141 の計画 3-2・review-5 の指摘 1）。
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
  if (typeof tool === 'string' && (EDITOR_SUBAGENT_ALLOWED as readonly string[]).includes(tool)) return undefined;
  return { allow: false, reason: `Managing Editor の居場所のサブエージェントは、${typeof tool === 'string' ? tool : 'この道具'} を使いません（通すのは Read・Grep・Glob と用語集の読む口 ${EDITOR_SUBAGENT_ALLOWED.join('・')} だけ。AI-141）。渡された差分の file と方針の抜き書きを読み、判定の形で返してください。` };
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

/** 文言の確かめの頼み 1 件（状態の folder の wording/asks/番号.jsonc。レビューの reviews/ と同じ形）。 */
export interface WordingAsk {
  /** 頼みの番号（project の中の通し）。 */
  n: number
  /** 頼んだメンバーの名簿の Key。 */
  key: string
  /** PR の URL。 */
  url: string
  /** 頼んだメンバーの居場所の題。 */
  by: string
  askedAt: string
  /** 見る head（命令が先に読み、差分もこの head を名指して取る）。 */
  head: string
  /** 差分の元（初めての頼みは PR の base の branch、見直しは前の頼みの head）。 */
  from: string
  /** 差分の file（足した行を持つ。常駐とサブエージェントが読む）。 */
  diff: string
  /** 差分の足した行の数（PR の本文の行も入れる）。 */
  lines: number
  /** PR の base から head までの、見る足した行の指紋（見直しで字が同じなら、前の判定を引き継ぐ）。 */
  print: string
  /** 見直しの時、前の頼みの番号。 */
  previous?: number
  /** 頼みを渡したメッセージの id（判定の返事の先）。常駐が起きていなかった頼みには無い（名乗りの時に渡す）。 */
  ask?: string
  verdict?: WordingVerdict
  /** 判定のページの URL。 */
  page?: string
  summary?: string
  checkedAt?: string
  /** 字が前と同じで、前の頼みの判定を引き継いだ時の、前の頼みの番号（常駐を通していない）。 */
  inherited?: number
  /** 返る前に PR の head が替わり、新しい頼みに替わった時の、新しい頼みの番号（返していない頼みの一覧に出さない）。 */
  superseded?: number
}

/** 返していない頼みか（判定が無く、新しい頼みに替わってもいない）。 */
export const isOpenAsk = (a: WordingAsk): boolean => a.verdict === undefined && a.superseded === undefined;

/** 判定の語（レビューと同じ 4 つ）と、字。 */
export const WORDING_VERDICTS = {
  'approve': 'Approved',
  'concerns': 'Concerns',
  'reject': 'Needs changes',
  'not-assessed': 'Not assessed',
} as const;
/** 判定の語（`roster report wording --verdict`）。 */
export type WordingVerdict = keyof typeof WORDING_VERDICTS;

const askFile = (n: number): string => `${WORDING_DIR}/asks/${n}.jsonc`;

/** 頼みの一覧（番号の順）。 */
export function readWordingAsks(ctx: Pick<Context, 'state'>): WordingAsk[] {
  return ctx.state.list(`${WORDING_DIR}/asks`).map(name => ctx.state.read<WordingAsk>(`${WORDING_DIR}/asks/${name}.jsonc`)).filter(a => a !== undefined).sort((a, b) => a.n - b.n);
}

/** 頼みを足す（番号は、無い番号の file を「在れば失敗」で作って決める。同時に頼んでも同じ番号にならない）。diff は番号から決まるので、make が番号を受けて書く。 */
export function addWordingAsk(ctx: Pick<Context, 'state' | 'now'>, make: (n: number) => Omit<WordingAsk, 'n' | 'askedAt'>): WordingAsk {
  const askedAt = ctx.now().toISOString();
  for (let n = Math.max(0, ...readWordingAsks(ctx).map(a => a.n)) + 1; ; n++) {
    const ask: WordingAsk = { n, ...make(n), askedAt };
    if (ctx.state.create(askFile(n), ask)) return ask;
  }
}

/** 頼みに欄を足す。 */
export function patchWordingAsk(ctx: Pick<Context, 'state'>, n: number, fields: Partial<Omit<WordingAsk, 'n'>>): void {
  const ask = ctx.state.read<WordingAsk>(askFile(n));
  if (ask !== undefined) ctx.state.write(askFile(n), { ...ask, ...fields });
}

/** 頼みを消す（送る前に止まった回）。 */
export const removeWordingAsk = (ctx: Pick<Context, 'state'>, n: number): void => ctx.state.remove(askFile(n));

/** 差分の file の在り処（状態の folder の wording/diffs/番号.patch）。 */
export const diffFile = (state: Pick<Context['state'], 'dir'>, n: number): string => join(wordingFiles(state).dir, 'diffs', `${n}.patch`);
