// 文言の方針の置き場と、書ける者（AI-141）。
// 方針は、状態の folder（組織では全ての班で同じ folder）の wording/policy.md に置く。repo に置かない: repo に置くと直しが PR になり、常駐の Managing Editor が書けないため（計画 plan-2 の段 2）。
// 書けるのは、Managing Editor の主の会話だけ（hook の入力に agent_id が無い）。Managing Editor のサブエージェント・ほかの役・TPM メンバーは書けない（guard が止める）。
import { join } from 'node:path';
import type { Context } from './context.ts';
import type { GuardedPaths } from './org-adopt.ts';
import type { RoleName } from './protocol.ts';
import { pullKey } from './reviews.ts';

/** 状態の folder の中の、文言の方針の folder（方針の file と、依頼ごとの方針の抜き書きを置く）。 */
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

/** 文言の確認の依頼 1 件（状態の folder の wording/asks/番号.jsonc。レビューの reviews/ と同じ形）。 */
export interface WordingAsk {
  /** 依頼の番号（project の中の通し）。 */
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
  /** 差分の元（初めての依頼は PR の base の branch、見直しは前の依頼の head）。 */
  from: string
  /** 差分の file（足した行を持つ。常駐とサブエージェントが読む）。 */
  diff: string
  /** 差分の足した行の数（PR の本文の行も入れる）。 */
  lines: number
  /** PR の base から head までの、見る足した行の指紋（見直しで字が同じなら、前の判定を引き継ぐ）。 */
  print: string
  /** 見直しの時、前の依頼の番号。 */
  previous?: number
  /** 依頼を渡したメッセージの id（判定の返事の先）。常駐が起きていなかった依頼には無い（名乗りの時に渡す）。 */
  ask?: string
  verdict?: WordingVerdict
  /** 判定のページの URL。 */
  page?: string
  summary?: string
  checkedAt?: string
  /** 字が前と同じで、前の依頼の判定を引き継いだ時の、前の依頼の番号（常駐を通していない）。 */
  inherited?: number
  /** 課題のメンバーが判定（Needs changes）を受けずに roster ask tpm --wording で上げた、最初の時刻。 */
  escalatedAt?: string
  /** 返る前に PR の head が替わり、新しい依頼に替わった時の、新しい依頼の番号（返していない依頼の一覧に出さない）。 */
  superseded?: number
  /** 見る足した行が無い（lock・画像・バージョンの字だけ）ので、判定を待たない依頼（merge 条件は満たしたとする。常駐が後で一覧で見る）。 */
  exempt?: true
  /** 判定を待たずに通すと決めた記録（roster wording allow。その依頼の head にだけ効く）。 */
  allowed?: WordingAllowed
}

/** roster wording allow の記録。 */
export interface WordingAllowed {
  /** 決めた者: Managing Editor か、HUMAN（役割の無い session で --human）。 */
  by: 'managing-editor' | 'human'
  at: string
  /** 決めた訳（HUMAN なら、HUMAN の言葉の原文）。 */
  note: string
}

/** 文言の merge 条件（merge の前に文言の判定を見るか）の記録（状態の folder の wording/gate.jsonc。組織では全ての班で同じ folder なので、全ての班に効く）。無ければ merge 条件を見ない。 */
export interface WordingGate {
  on: boolean
  at: string
  by: 'managing-editor' | 'human'
  /** 替えた訳（HUMAN の言葉の原文）。 */
  note: string
}

const GATE_FILE = `${WORDING_DIR}/gate.jsonc`;

/** 文言の merge 条件の記録（無ければ undefined = merge 条件を見ない。既定は切れている。計画の 4 の表）。 */
export const readGate = (ctx: Pick<Context, 'state'>): WordingGate | undefined => ctx.state.read<WordingGate>(GATE_FILE);

/** 文言の merge 条件を替える。 */
export const writeGate = (ctx: Pick<Context, 'state'>, gate: WordingGate): void => ctx.state.write(GATE_FILE, gate);

/** merge 条件を満たすかの答え。 */
export type WordingJudge = { ok: true, ask: WordingAsk } | { ok: false, why: string };

/**
 * 文言の判定で merge を通すか（merge 条件が入っている時だけ呼ぶ。pr.ts の prepareMerge）。その PR のいちばん新しい依頼を見る:
 * 依頼が無い・見た head が今の head と違う・判定がまだ・Not assessed・Needs changes（allow が無い）なら止める。対象外・allow・Approved・Concerns なら通す。
 */
export function judgeWording(asks: WordingAsk[], url: string, head: string): WordingJudge {
  const no = (why: string): WordingJudge => ({ ok: false, why: `${why}。merge していません（文言の merge 条件が入っている。AI-141）` });
  const key = pullKey(url);
  const latest = key === undefined ? undefined : asks.filter(a => pullKey(a.url) === key).at(-1);
  if (latest === undefined) return no(`この PR の文言の確認の依頼がありません。roster ask wording --url ${url} で頼んでください`);
  if (latest.head !== head) return no(`文言の確認 #${latest.n} の後に commit が入った（見た ${latest.head.slice(0, 7)}・今 ${head.slice(0, 7)}）。roster ask wording --url ${url} で見直しを頼んでください（字が同じなら前の判定を引き継ぐ）`);
  if (latest.exempt === true || latest.allowed !== undefined) return { ok: true, ask: latest };
  switch (latest.verdict) {
    case undefined:
      return no(`文言の確認 #${latest.n} の判定がまだです（判定が【wording】で届いてから打ってください）`);
    case 'not-assessed':
      return no(`文言の確認 #${latest.n} の判定は「${WORDING_VERDICTS['not-assessed']}」です。もう 1 度頼んでください（roster ask wording --url ${url}）`);
    case 'reject':
      return no(`文言の確認 #${latest.n} の判定は「${WORDING_VERDICTS.reject}」です。直して見直しを頼むか、受けないなら roster ask tpm "<訳と案>" --waiting-for "<何を>" --wording ${latest.n} で上げてください`);
    case 'approve':
    case 'concerns':
      return { ok: true, ask: latest };
  }
}

/**
 * 返していない依頼か（判定が無く、新しい依頼に替わってもおらず、対象外でもない）。allow で通した依頼も、判定が無ければ返していない依頼に残す
 * （常駐が後で字を見直す。名乗りと --open に出る。review-9 の指摘 3）。
 */
export const isOpenAsk = (a: WordingAsk): boolean => a.verdict === undefined && a.superseded === undefined && a.exempt !== true;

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

/** 依頼の一覧（番号の順）。 */
export function readWordingAsks(ctx: Pick<Context, 'state'>): WordingAsk[] {
  return ctx.state.list(`${WORDING_DIR}/asks`).map(name => ctx.state.read<WordingAsk>(`${WORDING_DIR}/asks/${name}.jsonc`)).filter(a => a !== undefined).sort((a, b) => a.n - b.n);
}

/** 依頼を足す（番号は、無い番号の file を「在れば失敗」で作って決める。同時に頼んでも同じ番号にならない）。diff は番号から決まるので、make が番号を受けて書く。 */
export function addWordingAsk(ctx: Pick<Context, 'state' | 'now'>, make: (n: number) => Omit<WordingAsk, 'n' | 'askedAt'>): WordingAsk {
  const askedAt = ctx.now().toISOString();
  for (let n = Math.max(0, ...readWordingAsks(ctx).map(a => a.n)) + 1; ; n++) {
    const ask: WordingAsk = { n, ...make(n), askedAt };
    if (ctx.state.create(askFile(n), ask)) return ask;
  }
}

/** 依頼に欄を足す。 */
export function patchWordingAsk(ctx: Pick<Context, 'state'>, n: number, fields: Partial<Omit<WordingAsk, 'n'>>): void {
  const ask = ctx.state.read<WordingAsk>(askFile(n));
  if (ask !== undefined) ctx.state.write(askFile(n), { ...ask, ...fields });
}

/** 依頼を消す（送る前に止まった回）。 */
export const removeWordingAsk = (ctx: Pick<Context, 'state'>, n: number): void => ctx.state.remove(askFile(n));

/** 差分の file の在り処（状態の folder の wording/diffs/番号.patch）。 */
export const diffFile = (state: Pick<Context['state'], 'dir'>, n: number): string => join(wordingFiles(state).dir, 'diffs', `${n}.patch`);
