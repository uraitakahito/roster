// 名指した PR が、打ったメンバーの物かを確かめる（t-6ruy）。roster ask review・roster watch pr・roster watch main・roster pr merge が、頼む前・見張る前に使う。
// PR を作った直後に番号を書き違えて、別の課題の PR（merge 済みの物も）にレビューを頼み・見張りを起こす誤りが続いたため（台帳 #759・#808・#848・#849・#868）。
// 判じるのは judgeOwnPr（gh を打たない）。PR を読めない時（gh が応えない・branch の名が返らない）は止めない（頼みと見張りを、GitHub の揺れで止めない）。
import type { Context } from './context.ts';
import { envOf } from './env.ts';
import type { RoleName } from './protocol.ts';
import { parsePullName, type PullName } from './reviews.ts';
import { readRole } from './roster.ts';
import { TpmError } from './skill-sets.ts';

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

/** メンバー（名簿の Key と役）。 */
export interface PrActor {
  key: string
  role: RoleName
}

/** 名指した PR が、命令に合う状態か（ask review・watch pr は開いた PR、watch main は merge 済みの PR を見る）。 */
export type WantState = 'OPEN' | 'MERGED';

/**
 * PR がメンバーの物かを判じる（gh を打たない）。メンバーの物なら undefined、違えば訳。
 * - Sustaining Engineer メンバー（名簿の Key が `<repo>#<番号>`）: repo が同じで、番号が同じか head が `dependabot/` の PR（group の PR は作り直されて番号が替わる）。
 * - ほかのメンバー: head の branch が `<課題の Key を小文字に>/` で始まるか（repo のメンバーは親の課題の Key でも）、PR の題に課題の Key がある。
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
  return ownBranch(actor.key, pr) ? undefined : `head の branch（${pr.headRefName}）が ${branchPrefixes(actor.key).map(p => `${p}/`).join('・')} で始まらず、題にも ${actor.key} がありません（別の課題の PR）`;
}

/** メンバーの branch の頭（課題の Key の小文字。repo のメンバー `<課題>.<名>` は、親の課題の Key も）。 */
export function branchPrefixes(key: string): string[] {
  const lower = key.toLowerCase();
  const parent = lower.split('.')[0] ?? lower;
  return parent === lower ? [lower] : [lower, parent];
}

/** PR がメンバーの課題の物か（branch の頭か、題の Key）。 */
function ownBranch(key: string, pr: Pick<OwnPrView, 'headRefName' | 'title'>): boolean {
  const branch = pr.headRefName.toLowerCase();
  const prefixes = branchPrefixes(key);
  if (prefixes.some(p => branch.startsWith(`${p}/`))) return true;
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

/** 打ったメンバー（名簿の Key と役）。メンバーでなければ（TPM メンバー・Product Manager の手元）undefined。 */
export function prActor(ctx: Context): PrActor | undefined {
  const key = envOf(ctx.env, 'KEY');
  if (key === undefined) return undefined;
  const role = readRole(ctx, key)?.role;
  return role === undefined ? undefined : { key, role };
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
