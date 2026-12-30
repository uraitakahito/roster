// 外へ書く名（t-ga44 の plan-7 の選び A）: git の branch の頭・PR と commit の題の頭に書く課題の名。
// roster の中の Key は local-12 のまま、社の repo には対の Jira・GitHub の Key（CAPTURE-607）を書く（local-N は外へ出す字の守りに当たるため）。
// 名簿の行に、assign の時に覚える（externalKey・subMark）。対の課題の行は externalKey だけ、対の子の行は親をたどった対の Key と、子の印（subMark）を持つ。
// 子の branch は `<対の頭>/sub-<印>-<段>`。印は roster が作る 4 字で、local の番号から作らない（番号を言い替えて外へ書かない。protocol.md の AI-119）。
import { randomInt } from 'node:crypto';
import type { Context } from './context.ts';
import { readRole, type RoleRecord } from './roster.ts';

/** 印に使う字: 英小文字と数字から、読み違えやすい 0・o・1・l・i を除いた 31 字（前の t- の Key と同じ字）。 */
export const SAFE_CHARS = [...'0123456789abcdefghijklmnopqrstuvwxyz'].filter(c => !'0o1li'.includes(c)).join('');

/** 子の印の形（SAFE_CHARS の 4 字）。 */
export const SUB_MARK = new RegExp(`^[${SAFE_CHARS}]{4}$`);

/** 子の印を作る（SAFE_CHARS の 4 字）。pick は 0 以上 n 未満の整数を返す（試験で替える）。 */
export function newSubMark(pick: (n: number) => number = randomInt): string {
  return Array.from({ length: 4 }, () => SAFE_CHARS.charAt(pick(SAFE_CHARS.length))).join('');
}

/** 外へ書く名を持つ、名簿の行の欄。 */
export interface OutName {
  /** 外へ書く名（対の Jira の `ABC-12` か GitHub の `owner/repo#12`）。無ければ名簿の Key を書く。 */
  externalKey?: string
  /** 対の子の印（SAFE_CHARS の 4 字）。対の課題そのものの行は持たない。 */
  subMark?: string
}

/** GitHub の対の Key（`owner/repo#12`）。 */
const GITHUB_PAIR = /^[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+#([1-9][0-9]*)$/;

/**
 * 外へ書く名の、git の branch の頭: Jira の Key は小文字（`capture-607`）、GitHub の `owner/repo#12` は `gh-12`
 * （roster の GitHub の Issue の Key の形。branch の名に `/`・`#` を入れない）。
 */
export function externalHead(externalKey: string): string {
  const gh = GITHUB_PAIR.exec(externalKey);
  return gh === null ? externalKey.toLowerCase() : `gh-${gh[1] ?? ''}`;
}

/**
 * 名簿の行の外へ書く名。行が持たなければ、Staff Engineer メンバーと repo のメンバーは親の課題の行の物（どちらも親の課題の branch を見る・書く）。
 * どれも持たなければ空（名簿の Key を書く）。
 */
export function outNameOf(ctx: Pick<Context, 'state'>, record: Pick<RoleRecord, 'subject' | 'externalKey' | 'subMark'>): OutName {
  const from = record.externalKey === undefined && record.subject !== undefined ? readRole(ctx, record.subject) ?? record : record;
  return {
    ...(from.externalKey === undefined ? {} : { externalKey: from.externalKey }),
    ...(from.externalKey === undefined || from.subMark === undefined ? {} : { subMark: from.subMark }),
  };
}

/** メンバーの branch の頭の、外へ書く名の分: 頭（これで始まる branch を自分の物とする）と、除く頭（対の課題の行は、子の `sub-` を除く）。 */
export function outHeads(out: OutName): { heads: string[], excluded: string[] } {
  if (out.externalKey === undefined) return { heads: [], excluded: [] };
  const head = externalHead(out.externalKey);
  return out.subMark === undefined ? { heads: [`${head}/`], excluded: [`${head}/sub-`] } : { heads: [`${head}/sub-${out.subMark}-`], excluded: [] };
}

/** branch の名の例（`<頭>/<段>`・子は `<頭>/sub-<印>-<段>`）。外へ書く名が無ければ名簿の Key の小文字。 */
export function branchExample(key: string, out: OutName): string {
  if (out.externalKey === undefined) return `${key.toLowerCase()}/<段>`;
  const head = externalHead(out.externalKey);
  return out.subMark === undefined ? `${head}/<段>` : `${head}/sub-${out.subMark}-<段>`;
}

/** 名乗り（roster hello）と assign に出す、外へ書く名の 1 行。 */
export function outNameLine(key: string, out: OutName): string {
  const name = out.externalKey ?? key;
  const why = out.externalKey === undefined ? '対の Jira・GitHub の課題が無いので名簿の Key。社の repo には書けない（守りが止める。社の repo を触るなら roster ask tpm）' : out.subMark === undefined ? '対の課題の Key' : '親の対の課題の Key。子なので branch に印を付ける';
  return `外へ書く名: ${name}（${why}。branch は ${branchExample(key, out)}・PR と commit の題の頭も ${name}）`;
}
