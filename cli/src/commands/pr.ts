// roster pr merge: PR のいちばん新しいレビューの判定と、レビューのメンバーが見た commit を確かめてから merge する（t-pq5v の段 1）。
// 判じるのは judgeMerge（gh を打たない）。merge は gh pr merge --match-head-commit で打つので、確かめと merge の間の push は GitHub が断る。
import { mkdirSync } from 'node:fs';
import type { Command } from 'commander';
import { createContext, type Context } from '../context.ts';
import { assertOwnPr } from '../own-pr.ts';
import { isHumanDirect, ROLES } from '../protocol.ts';
import { latestReview, parsePullName, pullKey, readReviews, reviewNote, VERDICTS, type Review } from '../reviews.ts';
import { judgeWording, readGate, readWordingAsks } from '../wording.ts';
import { TpmError } from '../skill-sets.ts';
import { selfOf } from '../self.ts';

/** merge の方法（gh pr merge の旗の名）。 */
export const MERGE_METHODS = ['merge', 'squash', 'rebase'] as const;
/** merge の方法。 */
export type MergeMethod = typeof MERGE_METHODS[number];

/** gh pr view で読んだ PR。 */
export interface PrView {
  state: string
  headRefOid: string
  isDraft: boolean
}

/** judgeMerge の答え: 通すなら、通した頼み。断るなら、その訳。 */
export type MergeJudge = { ok: true, review: Review } | { ok: false, why: string };

/** 見直しを頼む案内。 */
const AGAIN = '見直しを頼んでください（直しや rebase だけなら --light で足りる）';

/**
 * merge してよいかを判じる（gh を打たない）。PR が開いていて draft でなく、その PR（pullKey で揃える）のいちばん新しい頼みの判定が
 * 「Approved」か「Concerns」（「Needs changes」でも roster review allow の記録があれば）で、レビューのメンバーが見た commit が今の head と同じ時だけ通す。
 */
export function judgeMerge(reviews: Review[], url: string, pr: PrView): MergeJudge {
  const no = (why: string): MergeJudge => ({ ok: false, why: `${why}。merge していません` });
  if (pr.state !== 'OPEN') return no(`この PR は開いていません（${pr.state}）`);
  if (pr.isDraft) return no('この PR は draft です（ready にしてから打ってください）');
  const key = pullKey(url);
  const latest = key === undefined ? undefined : latestReview(reviews, key);
  if (latest === undefined) return no(`この PR のレビューの頼みがありません。レビューを頼んでください（roster ask review --url ${url}）`);
  switch (latest.verdict) {
    case undefined:
      return no(`レビュー #${latest.n} の判定がまだです（判定が【review】で届いてから打ってください）`);
    case 'not-assessed':
      return no(`レビュー #${latest.n} の判定は「${VERDICTS['not-assessed']}」です。もう 1 度頼んでください（roster ask review --url ${url}）`);
    case 'reject':
      if (latest.allowed === undefined) return no(`レビュー #${latest.n} の判定は「${VERDICTS.reject}」です。直して見直しを頼むか、受けないなら roster ask tpm --review ${latest.n} で TPM メンバーに上げてください`);
      break;
    case 'approve':
    case 'concerns':
      break;
  }
  if (latest.head === undefined) return no(`レビュー #${latest.n} が見た commit の記録がありません（頼んだ後に push があったか、前のバージョンの頼み）。${AGAIN}`);
  if (latest.head !== pr.headRefOid) return no(`レビューの後に commit が入った（見た ${latest.head.slice(0, 7)}・今 ${pr.headRefOid.slice(0, 7)}）。${AGAIN}`);
  return { ok: true, review: latest };
}

/** gh の JSON を読む。読めなければ止まる。 */
function ghJson<T>(ctx: Context, args: string[], what: string): T {
  const r = ctx.exec('gh', args);
  if (r.status !== 0) throw new TpmError(`${what}を gh で読めません。merge していません: ${r.stderr.trim()}`);
  try {
    return JSON.parse(r.stdout) as T;
  }
  catch {
    throw new TpmError(`${what}を gh で読めません（JSON でない）。merge していません: ${r.stdout.trim()}`);
  }
}

/** 旗が無い時の方法: repo の許す方法が 1 つならそれ。いくつもあるか読めなければ、旗を求めて止まる。 */
function repoMethod(ctx: Context, owner: string, repo: string): MergeMethod {
  const allowed = ghJson<Partial<Record<MergeMethod, unknown>>>(ctx, ['api', `repos/${owner}/${repo}`, '--jq', '{merge:.allow_merge_commit,squash:.allow_squash_merge,rebase:.allow_rebase_merge}'], 'repo の許す merge の方法');
  const methods = MERGE_METHODS.filter(m => allowed[m] === true);
  const [only] = methods;
  if (methods.length === 1 && only !== undefined) return only;
  throw new TpmError(methods.length === 0
    ? 'repo の許す merge の方法を読めません。--merge・--squash・--rebase のどれかを付けて打ち直してください。merge していません'
    : `repo が許す merge の方法がいくつもあります（${methods.join('・')}）。--${methods.join('・--')} のどれかを付けて打ち直してください。merge していません`);
}

/** merge の前の確かめを通った PR（prepareMerge の答え。runMerge に渡す）。 */
export interface MergePlan {
  /** PR の URL（揃えた形）。 */
  url: string
  /** 通した頼み。 */
  review: Review
  /** レビューのメンバーが見た commit（--match-head-commit に渡す）。 */
  head: string
  method: MergeMethod
  /** --not-mine を付けた時の 1 行。 */
  notMine: string[]
}

/**
 * merge の前の確かめ（gh pr merge は打たない）: 役（見る者と Auditor は merge しない）・PR の URL・自分の課題の PR か・
 * gh pr view で読んだ PR を judgeMerge で判じる・merge の方法。通らなければ TpmError。roster pr merge と roster ship が使う。
 */
export function prepareMerge(ctx: Context, url: string, options: { method?: MergeMethod, notMine?: string }, command = 'roster pr merge'): MergePlan {
  // 見る者（Staff Engineer メンバー）と HUMAN の直下の役（Auditor・Managing Editor）は merge しない（自分で「Approved」を返して merge できないように。AI-141）。
  const role = selfOf(ctx.env).roleText;
  if (role === 'staff-engineer' || isHumanDirect(role)) throw new TpmError(`${isHumanDirect(role) ? `${ROLES[role].label} ` : 'Staff Engineer メンバー'}は ${command} を打ちません（merge は PR を出したメンバーがする）`);
  const pull = parsePullName(url);
  if (pull === undefined) throw new TpmError(`github.com の PR の URL（https://github.com/<owner>/<repo>/pull/<番号>）か <owner>/<repo>#<番号> にしてください: ${url}`);
  // 名指した PR が、自分の課題の物かを確かめる（番号の書き違いで、別の課題の PR を merge しない。own-pr.ts）。
  const notMine = assertOwnPr(ctx, pull.url, { want: 'OPEN', command, ...(options.notMine === undefined ? {} : { notMine: options.notMine }) });
  const pr = ghJson<Partial<PrView>>(ctx, ['pr', 'view', pull.url, '--json', 'state,headRefOid,isDraft'], 'PR ');
  const judged = judgeMerge(readReviews(ctx), pull.url, { state: pr.state ?? '', headRefOid: pr.headRefOid ?? '', isDraft: pr.isDraft === true });
  if (!judged.ok) throw new TpmError(judged.why);
  // 文言の merge 条件（AI-141 の段 5）: merge 条件が入っている時だけ、文言の判定と、判定が見た head を見る。roster ship は待つ前と merge の直前の 2 度ここを通る。
  if (readGate(ctx)?.on === true) {
    const wording = judgeWording(readWordingAsks(ctx), pull.url, pr.headRefOid ?? '');
    if (!wording.ok) throw new TpmError(wording.why);
  }
  const { review } = judged;
  return { url: pull.url, review, head: review.head ?? '', method: options.method ?? repoMethod(ctx, pull.owner, pull.repo), notMine };
}

/**
 * 確かめを通った PR に `gh pr merge <URL> --match-head-commit <見た commit> --<方法>` を打つ。落ちたら TpmError。
 * gh は project の外の folder（状態の folder）で打つ（worktree の中で打つと、手元の branch を動かそうとして落ちることがある）。
 * --delete-branch は付けない（branch の片付けは今どおりメンバーがする）。
 */
export function runMerge(ctx: Context, plan: MergePlan): void {
  mkdirSync(ctx.state.dir, { recursive: true });
  const r = ctx.exec('gh', ['pr', 'merge', plan.url, '--match-head-commit', plan.head, `--${plan.method}`], { cwd: ctx.state.dir });
  if (r.status !== 0) throw new TpmError(`gh pr merge が通りませんでした（確かめた後に push があれば、GitHub が断る）: ${r.stderr.trim()}`);
}

/** merge した時の 2 行（merge した・通した頼み）。 */
export const mergedLines = (plan: MergePlan): string[] => [
  `merge した: ${plan.url}（--${plan.method}・${plan.head.slice(0, 7)}）`,
  `通した頼み: ${reviewNote(plan.review)}${plan.review.page === undefined ? '' : `・レビューのページ ${plan.review.page}`}`,
];

/** PR を merge する（roster pr merge）: prepareMerge で確かめ、runMerge で打つ。 */
export function prMerge(ctx: Context, url: string, options: { method?: MergeMethod, notMine?: string }): string[] {
  const plan = prepareMerge(ctx, url, options);
  runMerge(ctx, plan);
  return [
    ...mergedLines(plan),
    `次: roster watch main ${plan.url} を裏で起こして main の workflow を待ち、roster report merged --pr ${plan.url} で知らせる`,
    ...plan.notMine,
  ];
}

/** `roster pr` の命令を命令の木に足す。 */
export function registerPr(program: Command, print: (lines: string[]) => void): void {
  const pr = program.command('pr').description('PR を扱う');
  pr.command('merge <url>').description('PR のいちばん新しいレビューの判定と、レビューのメンバーが見た commit が今の head と同じかを確かめてから merge する（gh pr merge --match-head-commit。--delete-branch は付けない）')
    .option('--merge', 'merge の commit を作る')
    .option('--squash', 'squash して merge する')
    .option('--rebase', 'rebase して merge する')
    .option('--not-mine <訳>', '自分の課題の物でない PR を、訳を書いて merge する（無ければ、PR の head の branch が <課題の Key>/ で始まらず題にも Key が無い PR は止める）')
    .action((url: string, options: Partial<Record<MergeMethod, boolean>> & { notMine?: string }) => {
      const method = methodOf(options);
      print(prMerge(createContext(), url, { ...(method === undefined ? {} : { method }), ...(options.notMine === undefined ? {} : { notMine: options.notMine }) }));
    });
}

/** --merge・--squash・--rebase の旗から方法を読む（2 つ以上なら止める。無ければ undefined）。 */
export function methodOf(options: Partial<Record<MergeMethod, boolean>>): MergeMethod | undefined {
  const methods = MERGE_METHODS.filter(m => options[m] === true);
  if (methods.length > 1) throw new TpmError('--merge・--squash・--rebase は、どれか 1 つだけを付けてください');
  return methods[0];
}
