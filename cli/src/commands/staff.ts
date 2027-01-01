// Staff Engineer メンバーと、レビューのやりとり。
// 課題のメンバーが roster ask review で頼み、Staff Engineer メンバーが roster report review で返す。どちらも TPM メンバーを通らず、相手へじかに届く。
// Staff Engineer メンバーが居なければ、頼みの命令が起こす（依頼書は頼みから作る）。TPM メンバーの roster assign <課題の Key> --role staff-engineer（tpm-side.ts）は、メンバーの起こし直しに残る。
// 判定を受けない時だけ、課題のメンバーが roster ask tpm --review <番号> で TPM メンバーに上げる（messages.ts の askTpm）。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { requireUp } from '../castlist.ts';
import { currentSessionRef } from '../session.ts';
import { assertCliReady, cliFor, codexChoice } from '../codex.ts';
import { latestLimit, limitName, limitOver, limitText } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { docMismatchFor, ruleText } from '../doc-mismatch.ts';
import { ROLES, WAIT, type RoleName } from '../protocol.ts';
import { addReview, leadReviews, openReviews, parsePullName, patchReview, pullKey, readHead, readReviews, recordHead, removeReview, reviewLabel, sameTarget, VERDICTS, type Review, type Verdict } from '../reviews.ts';
import { isAlive, teamTpmOf, isRepoMember, readRole, staffKey, subjectOf, writeRole, type RoleRecord } from '../roster.ts';
import { resolveSettings, type SettingsLayer } from '../settings.ts';
import { skillSetDir, TpmError } from '../skill-sets.ts';
import { carriesReviewNote, insideJiraFence, readsIssueCopy } from '../tracker/outside.ts';
import { copyIssue } from './issue.ts';
import { besidePort, issueCopy, launch, NotStartedError, roleDefaults } from './launch.ts';
import { notAuditor, notRepeatToPeer, oneLine, record, recordLaunchAsk, sender, showWait, toPeer, wait } from './messages.ts';
import { putPage } from './page.ts';
import { pageOwner } from './reply.ts';
import { markBrief, markVerdict } from './review-marks.ts';
import { isPageUrl, pageKey } from './store.ts';
import { assertOwnPr } from '../own-pr.ts';
import { restartStaff, type Restart } from './codex-stopped.ts';
import { checkoutPull, ensurePlace, parsePull, placeDir } from '../review-place.ts';
import { pruneReview } from '../review-run.ts';
import { ownSession, reviewWork, sendWork } from './work.ts';
import { present } from '../status.ts';
import { refuseOneway } from '../oneway-words.ts';

/** Staff Engineer メンバーの役割の名。 */
export const STAFF: RoleName = 'staff-engineer';

/**
 * Staff Engineer メンバーを起こす前の確かめ。課題のメンバーが名簿に居ること（Staff は、その隣に起こす）と、skill が在ること
 * （無いまま起こすと、最初の入力が Unknown command になる）。課題のメンバーの名簿の行を返す。
 */
export function staffSubject(ctx: Context, key: string): RoleRecord {
  const subject = readRole(ctx, key);
  if (subject === undefined) throw new TpmError(`${key} のメンバーが名簿にいません。Staff Engineer メンバーは、課題のメンバーの隣に起こします（roster roles で名簿を見る）`);
  const skill = join(skillSetDir(ctx.root, 'core'), '.claude', 'skills', 'staff-engineer', 'SKILL.md');
  if (!existsSync(skill)) throw new TpmError(`skill /staff-engineer がまだありません（${skill}）。roster の repo を新しくしてから打ってください`);
  return subject;
}

/** HTML に入れる字の escape。 */
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c] ?? c);

/**
 * レビューの依頼書（レビューの頼みから作る）。課題の概要の節を持つ。文は、見る者の役割で分ける:
 * Staff Engineer メンバーには今までの文、Tech Lead メンバー（repo のメンバーの頼み）には、自分の計画と境の取り決めに照らす文。
 */
function staffBriefPage(subject: RoleRecord, asks: Review[], previous: Map<number, Review>, changes: Map<number, ChangesSince>, place?: string, mismatch: Map<number, string> = new Map()): string {
  const e = escapeHtml;
  const link = (url: string): string => `<a href="${e(url)}">${e(url)}</a>`;
  const light = asks.filter(r => r.light === true);
  // 見直しの頼み: 前の頼みの番号と判定・前に見た commit と、前の判定からの差分を見る 1 行。右はその PR の head の ref
  // （roster review checkout が refs/remotes/pull/<番号> に取る。HEAD は、最後に出した PR なので、まとめた頼みでは別の PR になりうる）。
  // 差の数（commit と file）が読めれば、その下に並べ、前に見た commit が今の head の祖先でなければ（rebase・force push）range-diff の 1 行も足す（t-vqhy）。
  const again = (ask: Review, prev: Review | undefined): string => {
    if (prev?.verdict === undefined) return '';
    const pull = parsePullName(ask.url);
    const seen = prev.head === undefined || pull === undefined
      ? '見た commit の記録は無い。全体を見る'
      : `見た ${e(prev.head.slice(0, 7))}。前の判定からの差分を見る（roster review checkout で出してから）: <code>roster review git --repo ${e(pull.repo)} -- diff ${e(prev.head)}..refs/remotes/pull/${pull.number}</code>`;
    const diff = changes.get(ask.n);
    return `。見直し: 前の頼み #${prev.n}（${VERDICTS[prev.verdict]}・${seen}）${diff === undefined || prev.head === undefined || pull === undefined ? '' : changesList(diff, prev.head, ask.askedHead ?? '', pull)}`;
  };
  const changesList = (diff: ChangesSince, from: string, to: string, pull: { repo: string, number: number }): string => {
    const plus = diff.files.reduce((n, f) => n + f.additions, 0);
    const minus = diff.files.reduce((n, f) => n + f.deletions, 0);
    const more = (shown: number, all: number): string[] => all > shown ? [`<li>ほか ${all - shown}</li>`] : [];
    // compare は commit を 250・file を 300 までしか返さない（review-1 の指摘 8）。commit は total_commits と比べ、file は上限に当たれば「以上」。
    const commits = diff.totalCommits > diff.commits.length ? `${diff.totalCommits} commit（並ぶのは ${diff.commits.length} まで）` : `${diff.commits.length} commit`;
    const files = diff.files.length >= COMPARE_FILES_MAX ? `${diff.files.length} file 以上（数は返った分だけ）` : `${diff.files.length} file`;
    // ahead のほかは、数だけでは読み違えうるので 1 行添える（review-1 の指摘 9・10）。
    const status: Record<string, string> = {
      diverged: `前に見た commit は、頼んだ時の head の祖先でない（rebase か force push）。数は分かれた所からの物で、main の分も含みうる。commit ごとの差（base が main の PR で、前の head が clone に在る時）: <code>roster review git --repo ${e(pull.repo)} -- range-diff refs/remotes/origin/main ${e(from)} refs/remotes/pull/${pull.number}</code>`,
      behind: '頼んだ時の head は、前に見た commit より前（commit を消したか戻した）。消えた commit は数に出ないので、diff の 1 行で見る',
      identical: '頼んだ時の head は、前に見た commit と同じ（変わっていない）',
    };
    return [
      '<ul>',
      `<li>前に見た ${e(from.slice(0, 7))} から頼んだ時の head ${e(to.slice(0, 7))} まで: ${commits}・${files}（+${plus} −${minus}。GitHub の compare・${e(diff.status)}）</li>`,
      ...(status[diff.status] === undefined ? [] : [`<li>${status[diff.status] ?? ''}</li>`]),
      ...diff.commits.slice(0, CHANGES_SHOWN).map(c => `<li>commit: ${e(c)}</li>`),
      ...more(CHANGES_SHOWN, diff.commits.length),
      ...diff.files.slice(0, CHANGES_SHOWN).map(f => `<li>file: ${e(f.filename)}（+${f.additions} −${f.deletions}）</li>`),
      ...more(CHANGES_SHOWN, diff.files.length),
      '</ul>',
    ].join('');
  };
  const [who, how] = isRepoMember(subject)
    ? [`repo のメンバー ${e(subject.key)}`, '見る物を読み、この repo のメンバーの依頼書と、自分の計画・repo の境の取り決めに照らして、レビューのページを置き、roster report review で返す。レビューでは直さない（直すのは、頼んだメンバー）。']
    : [`課題 ${e(subject.key)} のメンバー`, '見る物を読み、課題のメンバーの依頼書と照らして、レビューのページを置き、roster report review で返す。直さない・決めない（レビューは助言）。'];
  return [
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${e(subject.key)} レビューの依頼書</title></head><body>`,
    `<h1>${e(subject.key)}: レビューの依頼書</h1>`,
    '<section id="summary"><h2>課題の概要</h2>',
    `<p>${who}（${e(subject.title)}）が、下の物のレビューを頼んだ。${how}</p>`,
    `<ul><li>${isRepoMember(subject) ? 'この repo のメンバーの依頼書' : '課題のメンバーの依頼書'}: ${subject.brief === undefined ? '無し' : link(subject.brief)}</li></ul>`,
    '</section>',
    '<h2>見る物</h2>',
    '<ul>',
    ...asks.map(r => `<li>頼み #${r.n}: ${link(r.url)}${r.focus === undefined ? '' : `（見てほしい所: ${e(r.focus)}）`}${parsePullName(r.url) === undefined ? `<br>読み方: <code>roster page path ${e(r.url)} --review</code>（図を字に替えた写しと、元のページの path が出る。どちらも開いてよい）` : ''}${again(r, previous.get(r.n))}${mismatch.has(r.n) ? `<br>文書の食い違い: ${e(mismatch.get(r.n) ?? '')}` : ''}</li>`),
    '</ul>',
    ...(light.length === 0 ? [] : [`<p>${light.map(r => `頼み #${r.n}`).join('・')}は、軽い見方でよい（バージョンを上げる変更・CHANGELOG・文書・lock だけの差分。超えていれば普段の見方）。</p>`]),
    ...(place === undefined
      ? []
      : [
          '<h2>自分の場所</h2>',
          `<p>${e(place)}（レビューのメンバーが起きる folder。PR の head は、その下の repo の名の folder に roster review checkout &lt;PR の URL&gt; が出す。clone は roster review git で読む）</p>`,
        ]),
    '</body></html>',
  ].join('\n');
}

/** レビューの頼みから依頼書のページを作って置き、URL を返す。置く folder は、頼んだメンバーの課題の Key（repo のメンバーは、親の課題の folder）。 */
export async function putStaffBrief(ctx: Context, subject: RoleRecord, asks: Review[]): Promise<string> {
  const previous = previousReviews(ctx, asks);
  const changes = new Map<number, ChangesSince>();
  // PR の repo ごとの、文書の食い違いの扱い（挙げるだけの repo の PR に混ざった依頼の外の文書の直しを、レビューが「Needs changes」で止めるため。t-z82k）。
  const mismatch = new Map<number, string>();
  for (const ask of asks) {
    const pull = parsePullName(ask.url);
    if (pull !== undefined) mismatch.set(ask.n, `${pull.owner}/${pull.repo} は${ruleText(docMismatchFor(ctx, `${pull.owner}/${pull.repo}`))}`);
  }
  for (const ask of asks) {
    const from = previous.get(ask.n)?.head;
    const pull = parsePullName(ask.url);
    const diff = from === undefined || ask.askedHead === undefined || pull === undefined ? undefined : changesSince(ctx, pull, from, ask.askedHead);
    if (diff !== undefined) changes.set(ask.n, diff);
  }
  return (await putPage(ctx, { text: staffBriefPage(subject, asks, previous, changes, isRepoMember(subject) ? undefined : placeDir(ctx, subject.key), mismatch) }, 'brief', subjectOf(subject))).url;
}

/** 見直しの依頼書に並べる commit と file の数（超えた分は「ほか N」）。 */
const CHANGES_SHOWN = 30;
/** GitHub の compare が返す file の数の上限。 */
const COMPARE_FILES_MAX = 300;

/** 前に見た commit から頼んだ時の head までの差（GitHub の compare が返す物。commit は 250・file は 300 まで）。 */
export interface ChangesSince {
  /** ahead（前に見た commit の後に足した）・diverged（前に見た commit が head の祖先でない）・identical など。 */
  status: string
  /** 短い sha と、文の 1 行目（compare は 250 まで返す）。 */
  commits: string[]
  /** 間の commit の数（commits が上限で切られても、全ての数）。 */
  totalCommits: number
  files: { filename: string, additions: number, deletions: number }[]
}

/** compare の答えから、ChangesSince の欄だけを出す jq（patch の字は持ち帰らない）。 */
export const COMPARE_JQ = '{status, total_commits, commits: [.commits[] | .sha[0:7] + " " + (.commit.message | split("\\n")[0])], files: [.files[]? | {filename, additions, deletions}]}';

/** 前に見た commit から頼んだ時の head までの差を、GitHub の compare で読む。読めなければ（網の誤り・消えた commit）undefined（依頼書は差の数を載せずに置く）。 */
function changesSince(ctx: Context, pull: { owner: string, repo: string }, from: string, to: string): ChangesSince | undefined {
  const r = ctx.exec('gh', ['api', `repos/${pull.owner}/${pull.repo}/compare/${from}...${to}`, '--jq', COMPARE_JQ]);
  if (r.status !== 0) return undefined;
  try {
    const got = JSON.parse(r.stdout) as Partial<ChangesSince> & { total_commits?: unknown };
    if (typeof got.status !== 'string' || !Array.isArray(got.commits) || !Array.isArray(got.files)) return undefined;
    return {
      status: got.status,
      commits: got.commits.filter((c): c is string => typeof c === 'string'),
      totalCommits: typeof got.total_commits === 'number' ? got.total_commits : got.commits.length,
      files: got.files.filter(f => typeof f.filename === 'string').map(f => ({ filename: f.filename, additions: Number(f.additions) || 0, deletions: Number(f.deletions) || 0 })),
    };
  }
  catch {
    return undefined;
  }
}

/** PR の頼みごとの、同じ PR の前の頼み（判定の返った物のうち、番号のいちばん大きい物）。 */
function previousReviews(ctx: Context, asks: Review[]): Map<number, Review> {
  const all = readReviews(ctx).filter(r => r.verdict !== undefined);
  const out = new Map<number, Review>();
  for (const ask of asks) {
    const key = pullKey(ask.url);
    const prev = key === undefined ? undefined : all.filter(r => r.n < ask.n && pullKey(r.url) === key).at(-1);
    if (prev !== undefined) out.set(ask.n, prev);
  }
  return out;
}

/**
 * 頼みに、渡した依頼書の URL を書く（渡した後に呼ぶ。渡せなかった回に、依頼書にした事にしない）。
 * 頼みが前に持っていた依頼書（置き換えた物）を返す。置き場の印は、その後に markBrief（review-marks.ts）で書く。
 */
export function markBriefed(ctx: Context, asks: Review[], url: string): string[] {
  const previous = asks.flatMap(r => r.brief === undefined ? [] : [r.brief]);
  for (const r of asks) patchReview(ctx, r.n, { brief: url });
  return previous;
}

/**
 * 頼みに、依頼書を渡したメンバーの起こしの id を書く（受け箱は起こした回ごとなので、roster review list が、今の回に届いた頼みかを見分ける）。
 * メンバーが起こしの id を持たない（castlist の無い project。受け箱は Key ごと）なら、前の id を消す。
 */
export function markDelivered(ctx: Context, asks: Review[], member: Pick<RoleRecord, 'launch'>): void {
  for (const r of asks) patchReview(ctx, r.n, { launch: member.launch });
}

/**
 * 起きている Staff Engineer メンバーの題と説明を、新しい依頼書の頼みに替え、名簿の題も同じ字にする。
 * 替えられなければ名簿は替えずに、そのことを 1 行返す（依頼書はもう渡してあるので、止めない）。
 * 送る前の検査（assertRead）は、相手を題で見分ける。この関数より前に Staff Engineer メンバーが前の題で送ったメッセージは、後の検査で拾われない（1 回の assign の中の短い間だけ）。
 */
export function relabelStaff(ctx: Context, member: RoleRecord, subjectKey: string, asks: Review[]): string[] {
  const { target, description } = reviewLabel(asks);
  const title = ROLES[STAFF].title(subjectKey, target);
  // 説明の無い頼みは、前の説明を消す。
  const failed = present(ctx, member.address ?? '', { title, description: description ?? null });
  if (failed !== undefined) {
    return [`居場所の題を替えられなかった（名簿の題は ${member.title} のまま）: ${failed}`];
  }
  member.title = title;
  writeRole(ctx, member);
  return [];
}

/** `launchStaff` に渡す物。 */
export interface LaunchStaffOptions {
  /** model などの旗（TPM メンバーの roster assign だけ。roster ask review からは付けられない）。 */
  flags?: SettingsLayer
  cwd?: string
  issue?: string
  noIssueCopy?: string
  /** 名乗りを待つ秒（0 なら待たない）。 */
  wait: number
  /** 起こし直しか（出す字が変わる）。 */
  again: boolean
  /** castlist が止まっていた時に、止まった訳の後ろに出す行。 */
  castlistHint: string[]
  /** 起こした行の後に出す行（課題の記録の先など）。 */
  more?: (issue: string | undefined) => string[]
}

/**
 * Codex の置き場のいちばん新しい記録から、枠（5 時間と 1 週）を読む。どちらかが 80% 以上（戻る時刻が先）なら替える。switched は、Claude Code に替えるか。line は、起こした出力に足す 1 行
 * （替えない・読めた時は undefined。assertCliReady の後に呼ぶので、置き場（$CODEX_HOME）は在る）。
 */
function codexLimitNote(ctx: Pick<Context, 'env' | 'now'>): { switched: boolean, line: string } | undefined {
  const read = latestLimit(ctx.env.CODEX_HOME ?? '');
  if (read.kind === 'none') return { switched: false, line: `Codex の枠を読めなかった（${read.reason}）ので、Codex のまま起こした` };
  const over = limitOver(read.limits, 'switch', ctx.now());
  if (over === undefined) return undefined;
  return { switched: true, line: `Codex の ${limitName(over)} ${limitText(over)}のため Claude Code で起こした` };
}

/**
 * 起きているレビューのメンバーの課題の写しを置き直す（Codex CLI で動くメンバーだけ。課題を写しで読むので、頼みのたびに新しくする。tracker/outside.ts）。
 * 名簿の行の写しの URL を替える（書くのは呼んだ側）。課題が読めなければ、前の写しのままにして 1 行返す（頼みは止めない）。
 * 写しを作らずに起こしたメンバー（--no-issue-copy）と、囲いの中から頼む時（読めるのは写しだけ）は、何もしない。
 */
async function refreshIssueCopy(ctx: Context, member: RoleRecord): Promise<string[]> {
  const key = member.issue ?? member.subject;
  if (!readsIssueCopy(member) || insideJiraFence(ctx.env) || key === undefined || member.subject === undefined || member.issueCopySkipped !== undefined) return [];
  try {
    const url = await copyIssue(ctx, key, member.subject);
    if (url === undefined) return [];
    member.issuePage = url;
    return [`課題の写しを置き直した: ${url}`];
  }
  catch (e) {
    // どの誤りも受ける（acli が JSON でない物を返した・写しを書けない、も）。ここで投げると、足した頼みが送られないまま残り、打ち直しが止まる。
    return [`課題の写しを新しくできなかった（${(e as Error).message.split('\n')[0] ?? ''}）。前の写しのまま頼んだ`];
  }
}

/**
 * Staff Engineer メンバーを起こす: 頼みから依頼書を作って置き、名簿の行（Key は `<課題の Key>.staff`）を書き、居場所を作る。
 * 題（`レビュー <課題の Key>: <見る物>`）と説明（見てほしい所）は頼みから作り、色は役割の表から付く。
 * 課題のメンバーの roster ask review（Staff Engineer メンバーが居ない時）と、TPM メンバーの roster assign --role staff-engineer（起こし直し）が使う。
 * 起こした者（castlist の launchedBy）は、命令を打った session（roster ask review なら課題のメンバー）。
 */
export async function launchStaff(ctx: Context, subject: RoleRecord, asks: Review[], options: LaunchStaffOptions): Promise<string[]> {
  // Staff Engineer メンバーの記録は、見ている課題の課題管理の課題に書く。
  const issue = options.issue ?? subject.issue;
  // Staff Engineer メンバーは、課題ごとの自分の場所（project の folder の外）で起こす。subagent もそこで起き、PR の head を探しに行かない（t-n4j9 の段 2）。
  // 設定（model など）は、今までどおり project の folder（か、--cwd で名指した folder）から読む。
  const cwd = options.cwd ?? ensurePlace(ctx, subject.key);
  const defaults = roleDefaults(ctx, STAFF, options.cwd ?? ctx.project);
  const settings = resolveSettings(STAFF, { flags: options.flags ?? {}, config: defaults, env: ctx.env });
  // どの CLI で起こすか: 課題の名指し（roster review cli）→ 設定 → Claude Code。Codex の置き場が揃っていなければ、依頼書を置く前に止まる（AI-82）。
  const chosen = cliFor(defaults, subject.reviewCli);
  assertCliReady(chosen, STAFF, ctx.env);
  // Codex の枠（5 時間・1 週）のどれかが残り少なければ（80% 以上を使い、戻る時刻が先）、この回は Claude Code で起こす。枠を読めない時は、Codex のまま起こす。
  const limit = chosen === 'codex' ? codexLimitNote(ctx) : undefined;
  const cli = limit?.switched === true ? 'claude' : chosen;
  // castlist を設定していれば、起きているかを、写しを置く前に見る（止まっていれば、メンバーを起こさずに止まる）。
  const skew = await requireUp(ctx, 'メンバーは起こしていません。', options.castlistHint);
  // 居場所を作る前に読む（読めなければ、メンバーを起こさずに止まる）。
  const copy = await issueCopy(ctx, issue ?? subject.key, subject.key, options.noIssueCopy);
  const label = reviewLabel(asks);
  // 起こすメンバーには、依頼書を名簿の行で渡す（起こせなかった回はメンバーが居ないので、次の回に渡し直す）。
  const briefUrl = await putStaffBrief(ctx, subject, asks);
  const previous = markBriefed(ctx, asks, briefUrl);
  const member: RoleRecord = {
    key: staffKey(subject.key),
    subject: subject.key,
    role: STAFF,
    title: ROLES[STAFF].title(subject.key, label.target),
    cwd,
    addDirs: ['core', ...ctx.skillSets].map(s => skillSetDir(ctx.root, s)),
    // 見ている課題のメンバーの班で、上はその班の TPM 側の行（ask tpm が班の TPM メンバーへ行く。t-wr54）。
    ...(subject.team === undefined ? {} : { team: subject.team }),
    ...(teamTpmOf(ctx, subject)?.key === undefined ? {} : { boss: teamTpmOf(ctx, subject)?.key }),
    ...settings,
    // Codex で起こす時だけ、名簿の行に書く（roster run-role が、この欄で codex を起こす。Claude Code の行は今までと同じ）。
    ...(cli === 'codex' ? codexChoice(defaults) : {}),
    brief: briefUrl,
    firstBrief: briefUrl,
    ...(issue === undefined ? {} : { issue }),
    ...copy,
  };
  const before = readRole(ctx, member.key)?.address;
  let out: string[];
  try {
    // 起こす時に渡した頼みを、送った記録に残す（依頼書 1 つに 1 行。判定は依頼書ごとに 1 通で返るので、その返事の先になる）。
    // 返っていない頼みのまま起こし直した時は、新しい行が、元の頼み（前に渡した【ask-review】のうち、いちばん古い物）を返事の先に持つ
    // （頼みが、前の頼みを閉じる。元の頼みが、返事の無いまま残らない）。頼みの ask は、全て新しい行に替える（判定は、新しい行に返る）。
    const spawned = (made: RoleRecord): void => {
      const last = asks.at(-1);
      if (last === undefined) return;
      const before = asks.find(r => r.ask !== undefined)?.ask;
      const id = recordLaunchAsk(ctx, 'ask-review', subject.key, subject.title, made, `${briefUrl} 頼み: ${asks.map(r => `#${r.n}`).join(' ')} ${last.url}`, subject, before);
      for (const r of asks) patchReview(ctx, r.n, { ask: id });
    };
    out = await launch(ctx, member, options.again, options.wait, [...(options.more?.(issue) ?? []), ...skew, ...(limit === undefined ? [] : [limit.line])], currentSessionRef(ctx.env), label.description, spawned, besidePort(ctx, subject.address));
    markDelivered(ctx, asks, member);
  }
  catch (e) {
    // 居場所ができた後の失敗（名乗らない など）は、頼みが残るので印も付ける。居場所を作る前に止まった回は付けない（依頼書の待ちを残さない）。
    const after = readRole(ctx, member.key)?.address;
    if (e instanceof NotStartedError || (after !== undefined && after !== before)) {
      markDelivered(ctx, asks, member);
      await markBrief(ctx, briefUrl, asks, previous);
    }
    throw e;
  }
  // 置き場の印は、居場所ができた後に付ける。
  return [...out, ...await markBrief(ctx, briefUrl, asks, previous)];
}

// ---- レビュー（課題のメンバーが頼み、Staff Engineer メンバーが返す。どちらも相手へじかに届く） ----

/** github.com の PR の URL か（pullKey で引ける形だけ。`<owner>/<repo>#<番号>` の短い形は見る物にしない）。 */
const isPrUrl = (url: string): boolean => url.startsWith('https://') && parsePullName(url) !== undefined;
/** 置き場のレビューのページの URL の終わり。 */
const REVIEW_PAGE = /\/review-[1-9]\d*\.html(?:[?#].*)?$/;
/** roster ask review が、起こしたメンバーの名乗りを待つ秒の既定（roster assign と同じ）。 */
export const ASK_REVIEW_WAIT = 90;

/** `roster ask review` の旗。 */
export interface AskReviewOptions {
  /** 見る物（置き場のページか PR の URL）。PR なら、いくつも書ける（1 つの依頼書・1 通の【ask-review】で渡す）。 */
  url: string | string[]
  focus?: string
  /** 起こしたメンバーの名乗りを待つ秒（0 なら待たない）。 */
  wait?: number
  /** 軽い見方でよい（バージョンを上げる変更・CHANGELOG・文書・lock だけの差分）。 */
  light?: boolean
  /** 自分の課題の物でない PR を名指す訳（付ければ、PR がメンバーの物かを確かめない。own-pr.ts）。 */
  notMine?: string
  /** 返事の要らない字の当たりを見ずに頼む（--needs-reply。oneway-words.ts）。 */
  needsReply?: boolean
}

/**
 * 課題のメンバーが、計画・提案のページか PR のレビューを頼む（【ask-review】）。TPM メンバーを通らない。
 * 頼みを記録（reviews.ts）に書き、頼みから依頼書を作って置く。Staff Engineer メンバーが無ければ（落ちていても）起こして依頼書を名簿の行で渡し、
 * 居れば【ask-review】（頭が依頼書の URL）を Staff Engineer メンバーへじかに送って、その題と説明を替える。前の頼みがまだ返っていなければ、その後ろに積む（Staff Engineer メンバーは積まれた順にこなす）。
 * まだ Staff Engineer メンバーに渡していない前の頼み（前の流れで TPM メンバーに送られたままの物）があれば、同じ依頼書で一緒に渡す。
 * PR はいくつもまとめて頼める（頼みは PR ごとに 1 件。依頼書と【ask-review】は 1 つ）。PR の頼みには、頼んだ時の head を書く（読めなくても頼む）。
 * 状態を `回答待ち(レビュー)` にする。判定は、Staff Engineer メンバーから【review】でじかに届く。レビューは助言で、頼んだメンバーを縛らない。
 */
export async function askReview(ctx: Context, options: AskReviewOptions): Promise<string[]> {
  // 判定は必ず返るので、待たない形は無い（PR は全て merge の前に頼むので、「頼まない」も勧めない。t-9ncz の review-1 の指摘 4）。
  const checked = refuseOneway({ command: 'roster ask review', heading: 'ask-review', fields: [options.focus], advice: 'レビューの判定は必ず返ります。返事の要らない字を除いて頼んでください。', needsReply: options.needsReply });
  const self = await sender(ctx);
  notAuditor(self, 'roster ask review');
  const urls = [options.url].flat();
  if (urls.length === 0) throw new TpmError('--url で、見る物（置き場のページか PR の URL）を書いてください');
  for (const url of urls) if (!isPageUrl(ctx.env, url) && !isPrUrl(url)) throw new TpmError(`--url は、置き場のページか github.com の PR の URL にしてください（見る物）: ${url}`);
  if (urls.length > 1 && urls.some(url => !isPrUrl(url))) throw new TpmError('--url をいくつも書けるのは PR だけです（ページと混ぜない。ページは 1 つずつ頼む）。頼んでいません');
  const twice = urls.find((url, i) => urls.slice(0, i).some(u => sameTarget(u, url)));
  if (twice !== undefined) throw new TpmError(`--url に同じ PR を 2 度書いています: ${twice}。頼んでいません`);
  // 同じ物（PR は書き方が違っても同じ PR）の、判定待ちの頼みがあれば断る。判定の後の頼み（見直し）は通す。
  const same = openReviews(ctx, self.key).find(r => urls.some(url => sameTarget(r.url, url)));
  if (same !== undefined) throw new TpmError(`同じ物のレビューを、もう頼んであります（#${same.n}。${same.askedAt} に頼んだ）。2 度目は送っていません。判定は ${isRepoMember(self) ? 'Tech Lead メンバー' : 'Staff Engineer メンバー'}から【review】で届きます`);
  // 名指した PR が、自分の課題の開いた PR かを確かめる（番号の書き違いで、別の課題の PR を頼まない。台帳 #759・#808・#848・#849・#868）。
  // PR の head は、下の fields がもう 1 度読む（頼んだ時の head。持ち主の確かめと分けておき、読めない時はどちらも止めない）。
  const notMine = urls.filter(isPrUrl).flatMap(url => assertOwnPr(ctx, url, { want: 'OPEN', command: 'roster ask review', ...(options.notMine === undefined ? {} : { notMine: options.notMine }) }));
  const focus = options.focus?.trim() || undefined;
  // 頼んだメンバーの session（判定の時に、castlist の仕事の表へ送るレビューの行の by。commands/work.ts）。
  const askerSession = ownSession(ctx);
  const fields = (url: string): Omit<Review, 'n' | 'askedAt' | 'key' | 'by'> => {
    const head = isPrUrl(url) ? prHead(ctx, url) : undefined;
    return { url, ...(focus === undefined ? {} : { focus }), ...(options.light === true ? { light: true } : {}), ...(head === undefined ? {} : { askedHead: head }), ...(askerSession === undefined ? {} : { askerSession }) };
  };
  // repo のメンバーの頼みは、親の課題の Tech Lead メンバーが見る（Staff Engineer メンバーは起こさない）。
  if (isRepoMember(self)) return [...await askLeadReview(ctx, self, urls.map(fields), focus), ...checked, ...notMine];
  const subject = staffSubject(ctx, self.key);
  const member = readRole(ctx, staffKey(self.key));
  // 居る Codex CLI のメンバーが枠切れで止まっている（Stop の hook が立たず、頼みを受け取れない）か、Codex の枠が 80% 以上で渡した頼みが残っていなければ、閉じて起こし直す（t-a7ub。codex-stopped.ts）。
  const restart: Restart = member?.address !== undefined && isAlive(ctx, member.address) ? await restartStaff(ctx, member, self.key) : { closed: false, lines: [] };
  const alive = member?.address !== undefined && !restart.closed && isAlive(ctx, member.address);
  // 前の頼みで、Staff Engineer メンバーに渡したがまだ返っていない物（メンバーが居る時は、その後ろに積む）と、まだ渡していない物（前の流れで TPM メンバーに送られたまま、振られていない頼み。一緒に渡す）。
  const open = openReviews(ctx, self.key);
  const before = open.filter(r => r.brief !== undefined);
  const loose = open.filter(r => r.brief === undefined);
  const reviews = urls.map(fields).map(f => addReview(ctx, { key: self.key, ...f, by: self.title }));
  const remove = (): void => {
    for (const r of reviews) removeReview(ctx, r.n);
  };
  const asks = [...loose, ...reviews];
  const place = preparePlace(ctx, self.key, urls, !(member !== undefined && alive));
  let out: string[];
  if (member !== undefined && alive) {
    let url: string;
    let asked: { note: string, id: string };
    // Codex CLI で動くメンバーは、課題を写しで読む。頼みのたびに置き直す（読めなくても、頼みは止めない）。
    const copied = await refreshIssueCopy(ctx, member);
    try {
      url = await putStaffBrief(ctx, subject, asks);
      asked = await toPeer(ctx, self, member, 'ask-review', askBody(url, asks, urls, focus, options.light, before));
    }
    catch (e) {
      // 送る前に止まった頼みを残すと、打ち直しが「もう頼んであります」で止まる。送った後の失敗では消さない（Staff Engineer メンバーにはもう届いている）。
      remove();
      throw e;
    }
    // 判定（【review】）が、この頼みを返事の先にできるように、送った id を頼みに書く。
    for (const r of asks) patchReview(ctx, r.n, { ask: asked.id });
    const previous = markBriefed(ctx, asks, url);
    markDelivered(ctx, asks, member);
    member.brief = url;
    writeRole(ctx, member);
    // Staff Engineer メンバーの題は、返っていない頼みを全て数える（新しい頼みと +<残りの数>）。
    out = [asked.note, ...relabelStaff(ctx, member, self.key, [...before, ...asks]), ...await markBrief(ctx, url, asks, previous), ...place, ...copied];
  }
  else {
    try {
      // Staff Engineer メンバーが居ない・落ちた: 返っていない前の頼み（渡したが返っていない物も、渡せていなかった物も）を、新しい依頼書で渡し直す。
      out = await launchStaff(ctx, subject, [...open, ...reviews], {
        wait: options.wait ?? ASK_REVIEW_WAIT,
        again: member !== undefined,
        castlistHint: ['この 1 行は自分で打たない。roster ask tpm で、castlist が止まっていることを TPM メンバーに知らせ、起きた後にもう 1 度 roster ask review を打ってください。'],
      });
      out.unshift(...restart.lines);
      out.push(...await restart.tell?.('roster ask review が閉じて起こし直した') ?? [], ...place);
    }
    catch (e) {
      // 居場所を作った後の失敗（名乗らなかった など）は、頼みを残す（依頼書は名簿の行で渡してある）。その前に止まった回は、頼みを取り消す（打ち直せる）。
      // 止まったメンバーを閉じた後の失敗は、起こせなかったことを台帳に書いて知らせる（起こした事にしない）。
      const told = await restart.tell?.(`roster ask review が閉じたが、起こし直せなかった（${(e instanceof Error ? e.message : String(e)).split('\n')[0] ?? ''}）。roster close ${staffKey(self.key)} → roster assign ${self.key} --role staff-engineer で起こし直す`).catch(() => []) ?? [];
      const made = readRole(ctx, staffKey(self.key))?.address;
      const spawned = made !== undefined && made !== member?.address;
      if (!(e instanceof NotStartedError) && !spawned) {
        remove();
        // 止まったメンバーを閉じた後に起こせなかった時は、閉じたことも出す（次の roster ask review が起こす）。
        if (restart.closed && e instanceof TpmError) throw new TpmError([...restart.lines, ...told, e.message].join('\n'));
        throw e;
      }
      const message = [...restart.lines, ...told, e instanceof Error ? e.message : String(e)].join('\n');
      throw new TpmError(`${message}\n頼み ${reviews.map(r => `#${r.n}`).join(' ')} は残してあります。Staff Engineer メンバーが名乗らないことを、roster ask tpm で TPM メンバーに知らせてください（TPM メンバーが、残った居場所を roster close ${staffKey(self.key)} で閉じてから起こし直す）。`);
    }
  }
  return [...out, ...checked, ...notMine, ...watchHint(ctx, reviews), ...wait(ctx, 'review', reviewLabel(reviews).target)];
}

/**
 * 見直しの頼み（同じ PR に、判定の返った前の頼みが在る。依頼書の「見直し: 前の頼み #N」と同じ見方）が在れば、CI の見張りを起こさないことを 1 行で知らせる（t-rx6q）。
 * 見直しの判定はおよそ 1 分で届き、判定の後の roster ship が同じ CI を待って落ちも知らせるので、見直しの回の roster watch pr は同じ CI で 2 度起こされるだけになる。
 * 置き場のページの頼みと、初めての PR の頼みには出さない（初めての PR は、今までどおり見張りを起こす）。
 */
function watchHint(ctx: Context, reviews: Review[]): string[] {
  const previous = previousReviews(ctx, reviews);
  const again = reviews.flatMap((r) => {
    const pull = previous.has(r.n) ? parsePullName(r.url) : undefined;
    return pull === undefined ? [] : [pull];
  });
  const [one] = again;
  if (one === undefined) return [];
  const url = again.length === 1 ? one.url : '<PR の URL>';
  return [`CI の見張り: 見直しの頼み（PR ${again.map(p => `${p.repo}#${p.number}`).join('・')}）なので、roster watch pr は起こさない（判定の後の roster ship が同じ CI を待ち、落ちも知らせる）。判定を受けて直す時は、直しを push する前に roster watch pr ${url} --timeout 0 で 1 度見る（結果ごとの手は skill の 2）`];
}

/** 【ask-review】の本文: 依頼書の URL・頼みの番号・見る物・見てほしい所・軽い見方・先に済ませる頼み。 */
function askBody(url: string, asks: Review[], urls: string[], focus: string | undefined, light: boolean | undefined, before: Review[]): string {
  return [
    url,
    `頼み: ${asks.map(r => `#${r.n}`).join(' ')} ${urls.join(' ')}`,
    ...(focus === undefined ? [] : [`見てほしい所: ${focus}`]),
    ...(light === true ? ['軽い見方でよい'] : []),
    ...(before.length === 0 ? [] : [`${before.map(r => `#${r.n}`).join('・')}を済ませてから、これをする`]),
  ].join(' ');
}

/** PR の今の head（gh pr view の headRefOid）。読めなければ undefined（頼みも判定も止めない）。 */
function prHead(ctx: Context, url: string): string | undefined {
  const r = ctx.exec('gh', ['pr', 'view', parsePullName(url)?.url ?? url, '--json', 'headRefOid']);
  if (r.status !== 0) return undefined;
  try {
    const head = (JSON.parse(r.stdout) as { headRefOid?: unknown }).headRefOid;
    return typeof head === 'string' && head !== '' ? head : undefined;
  }
  catch {
    return undefined;
  }
}

/**
 * レビューのメンバーの場所を用意する（t-n4j9 の段 2）: 名簿に居ない古い課題の場所を片付け、この課題の場所を作る。
 * メンバーを起こす時（checkout が true）だけ、見る物が PR 1 つなら head を出す（いくつもの PR は、Staff Engineer メンバーが 1 つずつ roster review checkout で出す）。
 * Staff Engineer メンバーが居る時は出し直さない（前の頼みを見ている途中で作業の木を替えない。
 * Staff Engineer メンバーが頼みに取りかかる時に roster review checkout を打つ。review-8 の指摘 5）。head を出せなくても頼みは止めない。出す行を返す。
 */
function preparePlace(ctx: Context, key: string, urls: string[], checkout: boolean): string[] {
  const lines = pruneReview(ctx, k => readRole(ctx, staffKey(k)) !== undefined);
  const dir = ensurePlace(ctx, key);
  const [url] = urls;
  if (!checkout || urls.length !== 1 || url === undefined || parsePull(url) === undefined) return lines;
  try {
    const { tree, head } = checkoutPull(ctx, key, url);
    // 起こす Staff Engineer メンバーが見る作業の木なので、見た commit の表に、その Key で書く。
    recordHead(ctx, key, url, head, staffKey(key));
    return [...lines, `レビューの場所に PR の head を出した: ${tree}（${head.slice(0, 7)}）`];
  }
  catch (e) {
    return [...lines, `レビューの場所（${dir}）に PR の head を出せませんでした（Staff Engineer メンバーが roster review checkout で打ち直せます）: ${e instanceof Error ? e.message : String(e)}`];
  }
}

/**
 * repo のメンバーのレビューの頼み: 親の課題の Tech Lead メンバーへ、じかに【ask-review】を送る。Tech Lead メンバーが居ない・応えない時は、送らずに止まる
 * （Staff Engineer メンバーは起こさない。TPM メンバーへの相談を案内する）。Tech Lead メンバーは、TPM メンバーの依頼書も受けているので、
 * Tech Lead メンバーの依頼書（名簿の brief）と題は替えない。頼みは、Tech Lead メンバーの依頼書の列には積まれない（messages.ts の openBriefs）。
 */
async function askLeadReview(ctx: Context, self: RoleRecord, asking: Omit<Review, 'n' | 'askedAt' | 'key' | 'by'>[], focus: string | undefined): Promise<string[]> {
  const lead = self.subject === undefined ? undefined : readRole(ctx, self.subject);
  if (lead === undefined || lead.address === undefined || !isAlive(ctx, lead.address)) {
    throw new TpmError(`${self.subject ?? ''} の Tech Lead メンバーがありません。レビューは頼んでいません。roster ask tpm で TPM メンバーに知らせてください`);
  }
  const before = openReviews(ctx, self.key).filter(r => r.brief !== undefined);
  const reviews = asking.map(f => addReview(ctx, { key: self.key, ...f, by: self.title, reviewer: 'tech-lead', lead: lead.key }));
  let url: string;
  let asked: { note: string, id: string };
  try {
    url = await putStaffBrief(ctx, self, reviews);
    asked = await toPeer(ctx, self, lead, 'ask-review', askBody(url, reviews, reviews.map(r => r.url), focus, reviews[0]?.light, before));
  }
  catch (e) {
    // 送る前に止まった頼みを残すと、打ち直しが「もう頼んであります」で止まる。
    for (const r of reviews) removeReview(ctx, r.n);
    throw e;
  }
  for (const r of reviews) patchReview(ctx, r.n, { ask: asked.id });
  const previous = markBriefed(ctx, reviews, url);
  markDelivered(ctx, reviews, lead);
  return [asked.note, ...await markBrief(ctx, url, reviews, previous), ...watchHint(ctx, reviews), ...wait(ctx, 'review', reviewLabel(reviews).target)];
}

/** `roster report review` の旗。 */
export interface ReviewOptions {
  /** レビューのページ（roster page put --kind review で置いた URL）。 */
  url: string
  /** 判定（VERDICTS の語）。 */
  verdict: string
  summary: string
  /**
   * 判定を返す頼みの番号（その頼みだけに書く）。Tech Lead メンバーは、返していない頼みがいくつもある時に名指す。
   * Staff Engineer メンバーは、まとめた頼みの PR ごとに違う判定を返す時に名指す。
   */
  review?: number
}

/** 次のレビューの頼みを待つ（Staff Engineer メンバーの【review】の後）。 */
const WAIT_NEXT_REVIEW = WAIT.review('次の頼み');

/**
 * PR の頼みの、レビューのメンバーが見た commit を決める: 頼みより後にレビューのメンバーが出した head（review-heads の表）があれば、それ（checkout）。
 * 無ければ、判定の時の PR の head が頼んだ時の head と同じ時だけ、それ（asked。見ている間に push が無かった）。
 * ただし、頼みより前にレビューのメンバーが出した head が表にあり、頼んだ時の head と違えば、その作業の木は古いままなので使わない。
 * 決められなければ、その訳の字を返す（head は書かない。merge は見直しを求める）。
 */
function seenHead(ctx: Context, key: string, r: Review): { head: string, headFrom: 'checkout' | 'asked' } | string {
  const out = readHead(ctx, key, r.url);
  if (out !== undefined && out.at >= r.askedAt) return { head: out.head, headFrom: 'checkout' };
  if (r.askedHead === undefined) return '頼んだ時の head を読めず、頼みの後の checkout も無い';
  if (out !== undefined && out.head !== r.askedHead) return 'レビューのメンバーの作業の木が前の head のまま。roster review checkout で出し直してから見直す';
  const now = prHead(ctx, r.url);
  if (now === undefined) return '判定の時の PR の head を読めなかった';
  return now === r.askedHead ? { head: now, headFrom: 'asked' } : '頼んだ後に push があった';
}

/**
 * Staff Engineer メンバーが、レビューのページと判定を返す（【review】）。頼んだ課題のメンバーへじかに届く（TPM メンバーを通らない）。
 * いちばん古い依頼書の頼み（まだ返していない物）に判定を書き、課題があれば記録「レビュー」を書く。--review で名指せば、その頼みだけに書く
 * （名指さなければ、同じ依頼書の、まだ返していない頼みにだけ書く。先に返した判定は上書きしない）。
 * PR の頼みには、レビューのメンバーが見た commit（seenHead）も書く。決められなければ（訳を問わず）、【review】の本文と出す行に、merge の前に見直しが要ると書く。
 * Staff Engineer メンバーの --review は、いちばん古い依頼書の頼みだけを名指せる（後ろの依頼書は、前の依頼書を返してから）。
 * 課題のメンバーの居場所が無ければ、送らず・記録も書かずに止まる（TPM メンバーに知らせる）。
 */
export async function reportReview(ctx: Context, options: ReviewOptions): Promise<string[]> {
  const self = await sender(ctx);
  const lead = self.role === 'tech-lead';
  if (self.role !== 'staff-engineer' && !lead) throw new TpmError('roster report review は、Staff Engineer メンバー（Staff Engineer メンバー）か、repo のメンバーの頼みを受けた Tech Lead メンバーが打ちます。レビューを頼むのは roster ask review');
  if (!Object.hasOwn(VERDICTS, options.verdict)) throw new TpmError(`--verdict は ${Object.keys(VERDICTS).join('・')} のどれかにしてください（${Object.entries(VERDICTS).map(([id, label]) => `${id}＝${label}`).join('・')}）`);
  const verdict = options.verdict as Verdict;
  if (!isPageUrl(ctx.env, options.url) || !REVIEW_PAGE.test(options.url)) throw new TpmError(`--url は、roster page put --kind review で置いたレビューのページの URL にしてください: ${options.url}`);
  const subject = subjectOf(self);
  if (pageOwner(ctx, options.url)?.key !== pageKey(subject)) throw new TpmError(`--url は、${subject} のレビューのページにしてください（別の課題のページ）: ${options.url}`);
  // 返すのは、いちばん古い依頼書の頼みだけ（依頼書は積まれた順にこなす。後ろに積まれた依頼書の頼みは、次の【review】で返す）。
  // Tech Lead メンバーは、自分の課題の repo のメンバーの頼みを束ねて受ける（頼みの lead の欄。頼んだメンバーを閉じた後も引ける）。判定は、頼んだメンバーへ返す。
  const briefed = lead ? leadReviews(ctx, self.key) : readReviews(ctx).filter(r => r.verdict === undefined && r.brief !== undefined && r.reviewer === undefined && r.key === subject);
  if (briefed.length === 0) throw new TpmError(`${subject} に、返していないレビューの頼みがありません（もう返したか、頼みがまだ来ていない）。送っていません`);
  // Tech Lead メンバーは、何人もの repo のメンバーの頼みを、ほかの仕事の合間に見る。どの頼みへの判定かを取り違えないよう、いくつもあれば名指させる。
  const listed = briefed.map(r => `#${r.n} ${r.key} ${r.url}`);
  if (lead && options.review === undefined && briefed.length > 1) {
    throw new TpmError(['返していないレビューの頼みが、いくつもあります。どの頼みへの判定かを --review <番号> で名指してください。送っていません。', ...listed].join('\n'));
  }
  const named = options.review === undefined ? briefed[0] : briefed.find(r => r.n === options.review);
  if (named === undefined) throw new TpmError([`--review の #${options.review ?? ''} は、返していない頼みにありません。送っていません。`, ...listed].join('\n'));
  const first = briefed.filter(r => r.brief === briefed[0]?.brief);
  if (!lead && !first.includes(named)) throw new TpmError([`--review の #${named.n} は、いちばん古い依頼書の頼みではありません。依頼書は積まれた順に返します。送っていません。今の依頼書の頼み:`, ...first.map(r => `#${r.n} ${r.url}`)].join('\n'));
  const asks = options.review === undefined ? briefed.filter(r => r.brief === named.brief) : [named];
  // 見た commit は、レビューのメンバーのレビューの場所の表で引く（Staff Engineer メンバーは課題の Key、Tech Lead メンバーは自分の Key の場所）。
  const seen = new Map(asks.filter(r => pullKey(r.url) !== undefined).map(r => [r.n, seenHead(ctx, lead ? self.key : subject, r)]));
  const unseen = [...seen].flatMap(([n, h]) => typeof h === 'string' ? [asks.length === 1 ? h : `#${n}: ${h}`] : []);
  const unseenNote = unseen.length === 0 ? undefined : `見た commit を記録できなかった（${unseen.join('・')}）。merge の前に見直しが要る`;
  const asker = asks[0]?.key ?? subject;
  const owner = readRole(ctx, asker);
  if (owner === undefined) throw new TpmError(`${asker} のメンバーが名簿にいません。送っていません・記録も書いていません。roster ask tpm で TPM メンバーに知らせてください（レビューのページ: ${options.url}）`);
  const label = VERDICTS[verdict];
  const body = `${options.url} 判定: ${label}／一言: ${options.summary}／頼み: ${asks.map(r => `#${r.n}`).join(' ')}${unseenNote === undefined ? '' : `／${unseenNote}`}`;
  // 相手の居場所と 2 度送りを、課題に記録を書く前に見る。
  await notRepeatToPeer(ctx, self, owner, 'review', body);
  // Codex CLI で動くメンバーは、囲いの中から Jira の道具を呼ばない: 記録「レビュー」を書かず、送れた判定の頼みに carry を付ける
  // （頼んだメンバーの次の記録に、判定とレビューのページの行が載る。tracker/outside.ts・commands/messages.ts の record）。
  const carry = carriesReviewNote(ctx, self.issue);
  const recorded = carry
    ? [`Jira の記録: 頼んだメンバーの次の記録に、判定とレビューのページの行が載る（${self.issue ?? ''}。Codex CLI で動くメンバーは acli を呼ばない）`]
    : await record(ctx, self, { kind: 'レビュー', role: ROLES[self.role].label, summary: oneLine(`${label}: ${options.summary}`), links: [{ label: 'レビュー', url: options.url }], points: [] });
  // 返事の先は、頼みを渡したメッセージ（頼みの記録の ask。前のバージョンの頼みには無い）。頼みの記録は、渡した後に読み直す（ask は渡した時に書かれる）。
  const { note: sent } = await toPeer(ctx, self, owner, 'review', body, readReviews(ctx).find(r => r.n === named.n)?.ask);
  const reviewedAt = ctx.now().toISOString();
  for (const r of asks) {
    const h = seen.get(r.n);
    patchReview(ctx, r.n, { verdict, page: options.url, summary: options.summary, reviewedAt, ...(h === undefined || typeof h === 'string' ? {} : h), ...(carry && self.issue !== undefined ? { carry: self.issue } : {}) });
  }
  // castlist の仕事の表へ、頼み 1 つに 1 行（castlist を設定した時だけ。送れなくても止めない）。
  const all = readReviews(ctx);
  await sendWork(ctx, all.filter(r => asks.some(a => a.n === r.n)).map(r => reviewWork(ctx, r, all, reviewedAt)));
  const marks = await markVerdict(ctx, options.url, verdict, asks);
  const note = unseenNote === undefined ? [] : [unseenNote];
  // Tech Lead メンバーは、レビューのほかの仕事（TPM メンバーの依頼書）も持つので、状態は替えない。
  if (lead) {
    const left = briefed.length - asks.length;
    return [...recorded, sent, `届けた先: ${asker}（頼み ${asks.map(r => `#${r.n} ${r.url}`).join('・')}）`, ...note, ...marks, ...(left === 0 ? [] : [`返していない頼みが、あと ${left} 件あります（roster review list）`])];
  }
  // PR ごとに返す時: 同じ依頼書に、まだ返していない頼みが残れば、それを出す（状態は、残りを返すまで替えない）。
  const rest = briefed.filter(r => r.brief === named.brief && !asks.includes(r));
  if (rest.length > 0) return [...recorded, sent, ...note, ...marks, `同じ依頼書の頼みが、あと ${rest.length} 件返っていません（${rest.map(r => `#${r.n}`).join(' ')}。roster report review --review <番号>）`];
  showWait(ctx, WAIT_NEXT_REVIEW);
  return [...recorded, sent, ...note, ...marks, `状態: ${WAIT_NEXT_REVIEW}`];
}
