// 名指した PR が、打ったメンバーの物かを確かめる（t-6ruy）。roster ask review・roster watch pr・roster watch main・roster pr merge が、頼む前・見張る前に使う。
// PR を作った直後に番号を書き違えて、別の課題の PR（merge 済みの物も）にレビューを頼み・見張りを起こす誤りが続いたため（台帳 #759・#808・#848・#849・#868）。
// 判じるのは judgeOwnPr（gh を打たない）。PR を読めない時（gh が応えない・branch の名が返らない）は止めない（頼みと見張りを、GitHub の揺れで止めない）。
import type { Context } from './context.ts';
import { outHeads, outNameOf, type OutName } from './out-name.ts';
import type { RoleName } from './protocol.ts';
import { parsePullName, type PullName } from './reviews.ts';
import { readRole } from './roster.ts';
import { TpmError } from './skill-sets.ts';
import { keyOf } from './self.ts';

/** 確かめるメンバー（PR を出すメンバー）。TPM メンバー・Staff Engineer メンバー・Auditor は、正しく別のメンバーの PR を名指すので見ない。 */
const OWNERS: ReadonlySet<RoleName> = new Set(['software-engineer', 'tech-lead', 'devops-engineer', 'sustaining-engineer']);

/** gh pr view で読んだ PR の欄。 */
export interface OwnPrView {
  number: number
  headRefName: string
  title: string
  state: string
  url?: string
}

/** メンバー（名簿の Key と役と、外へ書く名。t-ga44）。 */
export interface PrActor {
  key: string
  role: RoleName
  /** 名簿の行の外へ書く名（out-name.ts の outNameOf）。無ければ名簿の Key だけで見る。 */
  out?: OutName
}

/** 名指した PR が、命令に合う状態か（ask review・watch pr は開いた PR、watch main は merge 済みの PR を見る）。 */
export type WantState = 'OPEN' | 'MERGED';

/**
 * PR がメンバーの物かを判じる（gh を打たない）。メンバーの物なら undefined、違えば訳。
 * - Sustaining Engineer メンバー（名簿の Key が `<repo>#<番号>`）: repo が同じで、番号が同じか head が `dependabot/` の PR（group の PR は作り直されて番号が替わる）。
 * - ほかのメンバー: head の branch が `<課題の Key を小文字に>/` で始まるか（repo のメンバーは親の課題の Key でも）、PR の題に課題の Key がある。
 *   外へ書く名を持つ行（t-ga44）は、その頭の branch も自分の物: 対の課題は `<対の頭>/` で始まり `<対の頭>/sub-` で始まらない branch、
 *   子は `<対の頭>/sub-<印>-` で始まる branch。題は名簿の Key だけで見る（対の Key は親と子の両方の題に入るので、題では見分けない）。
 */
export function judgeOwnPr(actor: PrActor, pull: Pick<PullName, 'repo' | 'number'>, pr: OwnPrView): string | undefined {
  if (actor.role === 'sustaining-engineer') {
    const m = /^(.+)#(\d+)$/.exec(actor.key);
    if (m === null) return undefined;
    const [, repo = '', n = ''] = m;
    if (repo.toLowerCase() !== pull.repo.toLowerCase()) return `受け持ちの PR（${actor.key}）と別の repo の PR です`;
    if (Number(n) === pr.number || pr.headRefName.startsWith('dependabot/')) return undefined;
    return `受け持ちの PR（${actor.key}）でも、Dependabot の PR でもありません（head: ${pr.headRefName}）`;
  }
  const out = outHeads(actor.out ?? {});
  const heads = [...branchPrefixes(actor.key).map(p => `${p}/`), ...out.heads];
  const but = out.excluded.length === 0 ? '' : `（${out.excluded.join('・')} は除く）`;
  return ownBranch(actor.key, pr, actor.out) ? undefined : `head の branch（${pr.headRefName}）が ${heads.join('・')}${but} で始まらず、題にも ${actor.key} がありません（別の課題の PR）`;
}

/** メンバーの branch の頭（課題の Key の小文字。repo のメンバー `<課題>.<名>` は、親の課題の Key も）。 */
export function branchPrefixes(key: string): string[] {
  const lower = key.toLowerCase();
  const parent = lower.split('.')[0] ?? lower;
  return parent === lower ? [lower] : [lower, parent];
}

/** PR がメンバーの課題の物か（branch の頭か、題の Key）。外へ書く名の頭は、除く頭（子の sub-）で始まる branch を入れない。 */
function ownBranch(key: string, pr: Pick<OwnPrView, 'headRefName' | 'title'>, outName: OutName = {}): boolean {
  const branch = pr.headRefName.toLowerCase();
  const prefixes = branchPrefixes(key);
  if (prefixes.some(p => branch.startsWith(`${p}/`))) return true;
  const out = outHeads(outName);
  if (out.heads.some(h => branch.startsWith(h)) && !out.excluded.some(e => branch.startsWith(e))) return true;
  // 題の Key は、前後が Key の字（英数字・-）でない所だけを見る（AI-4 が AI-47 に当たらないように）。
  const title = pr.title.toLowerCase();
  return prefixes.some((p) => {
    for (let i = title.indexOf(p); i !== -1; i = title.indexOf(p, i + 1)) {
      const before = title[i - 1] ?? '';
      const after = title[i + p.length] ?? '';
      if (!/[a-z0-9-]/.test(before) && !/[a-z0-9-]/.test(after)) return true;
    }
    return false;
  });
}

/** 命令に合わない状態の訳。合えば undefined。 */
function badState(pr: OwnPrView, want: WantState): string | undefined {
  if (pr.state === want) return undefined;
  return want === 'OPEN' ? `この PR は開いていません（${pr.state}）` : `この PR は merge されていません（${pr.state}）`;
}

/** gh pr view で PR を読む。読めなければ undefined。 */
function viewPr(ctx: Context, url: string): OwnPrView | undefined {
  const r = ctx.exec('gh', ['pr', 'view', url, '--json', 'number,headRefName,title,state']);
  if (r.status !== 0) return undefined;
  try {
    const v = JSON.parse(r.stdout) as Partial<OwnPrView>;
    if (typeof v.headRefName !== 'string' || v.headRefName === '' || typeof v.state !== 'string' || typeof v.number !== 'number') return undefined;
    return { number: v.number, headRefName: v.headRefName, title: typeof v.title === 'string' ? v.title : '', state: v.state };
  }
  catch {
    return undefined;
  }
}

/** メンバーの物らしい、開いた PR（同じ repo の、いちばん新しい 5 つ）。読めなければ空。 */
function candidates(ctx: Context, actor: PrActor, pull: PullName): OwnPrView[] {
  const r = ctx.exec('gh', ['pr', 'list', '--repo', `${pull.owner}/${pull.repo}`, '--state', 'open', '--limit', '100', '--json', 'number,headRefName,title,state,url']);
  if (r.status !== 0) return [];
  try {
    const list = JSON.parse(r.stdout) as unknown;
    if (!Array.isArray(list)) return [];
    return (list as Partial<OwnPrView>[])
      .filter((p): p is OwnPrView => typeof p.number === 'number' && typeof p.headRefName === 'string' && typeof p.state === 'string')
      .map(p => ({ ...p, title: typeof p.title === 'string' ? p.title : '' }))
      .filter(p => p.number !== pull.number && judgeOwnPr(actor, pull, p) === undefined)
      .sort((a, b) => b.number - a.number)
      .slice(0, 5);
  }
  catch {
    return [];
  }
}

/** 打ったメンバー（名簿の Key と役と外へ書く名）。メンバーでなければ（TPM メンバー・HUMAN の手元）undefined。 */
export function prActor(ctx: Context): PrActor | undefined {
  const key = keyOf(ctx.env);
  if (key === undefined) return undefined;
  const row = readRole(ctx, key);
  if (row === undefined) return undefined;
  const out = outNameOf(ctx, row);
  return { key, role: row.role, ...(out.externalKey === undefined ? {} : { out }) };
}

/** assertOwnPr の旗。 */
export interface OwnPrOptions {
  /** 命令に合う PR の状態。 */
  want: WantState
  /** 打った命令（止めた時の行に書く）。 */
  command: string
  /** メンバーの物でない PR を、訳を書いて名指す（--not-mine）。付ければ確かめない。 */
  notMine?: string
}

/**
 * 名指した PR が、打ったメンバーの物で、命令に合う状態かを確かめる。違えば、訳と、メンバーの物らしい開いた PR を出して止める（頼む前・見張る前）。
 * メンバーでない・確かめない役・--not-mine を付けた・PR を読めない時は通す。通した時に出す行を返す（--not-mine を付けた時だけ 1 行）。
 */
export function assertOwnPr(ctx: Context, url: string, options: OwnPrOptions): string[] {
  const notMine = options.notMine?.trim();
  if (notMine !== undefined && notMine !== '') return [`メンバーの物かを確かめずに名指した（--not-mine: ${notMine}）: ${url}`];
  const actor = prActor(ctx);
  const pull = parsePullName(url);
  if (actor === undefined || !OWNERS.has(actor.role) || pull === undefined) return [];
  const pr = viewPr(ctx, pull.url);
  if (pr === undefined) return [];
  const why = judgeOwnPr(actor, pull, pr) ?? badState(pr, options.want);
  if (why === undefined) return [];
  const found = candidates(ctx, actor, pull);
  throw new TpmError([
    `${options.command} を止めました（頼んでいません・見張っていません）: ${pull.url}`,
    `訳: ${why}。PR の番号を書き違えていないか、gh pr create の答えの URL で確かめてください`,
    found.length === 0 ? `${actor.key} の物らしい開いた PR は、この repo に見当たりません` : `${actor.key} の物らしい開いた PR: ${found.map(p => `${p.url ?? `#${p.number}`}（${p.headRefName}）`).join('・')}`,
    `正しく別の物を名指すなら（Tech Lead メンバーの受け持ちの PR・作り直された PR など）、--not-mine "<訳>" を付けて打ち直す`,
  ].join('\n'));
}
