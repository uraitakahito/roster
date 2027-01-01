// 課題管理の課題の中身を読む（roster issue view）。どのメンバーも打つ。
// 読むだけで記録を書かないので、設定の tracker が none の project でも、Key の形で道具を選んで読む（ローカルの課題 local-12 は local-issues から。t-ga44）。
// 課題を進行中にする（roster issue start・roster assign）のは TPM メンバーだけ。記録の先（設定の tracker）がある課題だけを替える。
import type { Context } from '../context.ts';
import { allRoles, requireTpmSide } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { GithubTracker } from '../tracker/github.ts';
import { isLocalKey } from '../local-issues.ts';
import { JiraTracker } from '../tracker/jira.ts';
import { jiraTracker, readsCopyOf, saveIssueCopy } from '../tracker/outside.ts';
import type { StartResult, StartSkip, Tracker, TrackerComment, TrackerIssue } from '../tracker/types.ts';
import { putPage } from './page.ts';

/**
 * Key を読める道具。設定の道具が持つ Key ならそれ（gh- の Key は、github を宣言した設定の folder の repo。ローカルの課題の Key は、設定に依らず local-issues）、
 * 無ければ Key の形で選ぶ（Jira が先。gh は project の folder で打つ。t- の Key はどれも持たない）。
 * Jira の道具は、Codex CLI の囲いの中では写しを読む物（tracker/outside.ts）。
 */
export function issueTracker(ctx: Context, key: string): Tracker | undefined {
  return [ctx.tracker, jiraTracker(ctx.exec, ctx.env, ctx.state), new GithubTracker(ctx.exec, ctx.project)].find(t => t.owns(key));
}

/** 道具の認証を確かめる命令。Key の形で選ぶ（設定の道具は、道具を包んだ物なので型では見分けられない）。 */
const authCheck = (ctx: Context, key: string): string => (new JiraTracker(ctx.exec).owns(key) ? 'acli jira auth status' : 'gh auth status');

/**
 * 打ち直す前に確かめる手（「…頼み」で終わる字）。ローカルの課題は認証を持たないので、local-issues が動いているかを見る
 * （Jira の Key の形の LOCAL-12 を acli の案内に回さない。isLocalKey。t-ga44）。
 */
const recheck = (ctx: Context, key: string): string => (isLocalKey(key)
  ? `local-issues が動いているかを roster task show ${key.toLowerCase()} で確かめ、止まっていれば roster ask tpm で頼み`
  : `認証を ${authCheck(ctx, key)} で確かめ、切れていれば HUMAN に login を頼み`);

/** コメントの見出し。書いた人と時刻は、読めたときだけ添える。 */
function commentHead(c: TrackerComment, i: number): string {
  const by = [c.author, c.created].filter(v => v !== undefined);
  return `--- コメント ${i + 1}${by.length === 0 ? '' : `（${by.join('・')}）`}`;
}

/** 課題を読む。読める道具が無い Key・読めなかったときは、直し方を添えて止まる。 */
async function readIssue(ctx: Context, key: string): Promise<TrackerIssue> {
  const tracker = issueTracker(ctx, key);
  if (tracker === undefined) {
    throw new TpmError(`${key} は課題管理の課題の Key ではありません（Jira は AI-12、GitHub の Issue は gh-12、ローカルの課題は local-12 の形）。t- の Key の課題の中身は依頼書にあります`);
  }
  try {
    return await tracker.view(key);
  }
  catch (e) {
    // 囲いの中の Jira は写しを読むだけで、道具の認証は関わらない（誤りの字が次の手を持つ）。ローカルの課題も認証を持たない（local-issues の誤りの字が次の手を持つ）。
    if (!(e instanceof TpmError) || readsCopyOf(ctx, key) || isLocalKey(key)) throw e;
    throw new TpmError(`${e.message}\nKey が正しいかと、認証を ${authCheck(ctx, key)} で確かめてください。認証が無ければ、roster ask tpm で HUMAN に login を頼んでください`);
  }
}

/** 課題の題・状態・本文・コメントを出す。 */
export async function issueView(ctx: Context, key: string): Promise<string[]> {
  const issue = await readIssue(ctx, key);
  return [
    ...(issue.copiedAt === undefined ? [] : [`写し: ${issue.copiedAt} に読んだ物（今の中身ではない。Codex CLI で動くメンバーは、頼む側が置いた写しを読む）`]),
    `課題: ${issue.key}（${issue.tool}）`,
    `題: ${issue.title}`,
    `状態: ${issue.status}`,
    ...(issue.url === undefined ? [] : [`URL: ${issue.url}`]),
    '--- 本文',
    issue.body === '' ? '（無し）' : issue.body,
    ...(issue.comments.length === 0 ? ['--- コメント: 無し'] : issue.comments.flatMap((c, i) => [commentHead(c, i), c.text])),
  ];
}

/** HTML に入れる字の escape。 */
const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c] ?? c);

/** 課題の写しのページ（HTML）。本文とコメントは字のまま <pre> に入れる（課題の中の tag は動かさない）。 */
export function issuePage(issue: TrackerIssue, at: Date): string {
  const e = escapeHtml;
  const comments = issue.comments.length === 0
    ? ['<p>無し</p>']
    : issue.comments.map((c, i) => `<h3>${e(commentHead(c, i).replace(/^--- /, ''))}</h3>\n<pre>${e(c.text)}</pre>`);
  return [
    '<!doctype html>',
    `<html lang="ja"><head><meta charset="utf-8"><title>${e(issue.key)} 課題の写し</title>`,
    '<style>body{font:16px/1.7 system-ui,sans-serif;max-width:50rem;margin:0 auto;padding:1rem 16px 3rem}pre{white-space:pre-wrap;background:#f6f7f9;border:1px solid #d4d4d8;padding:.6rem}@media (prefers-color-scheme:dark){body{background:#161618;color:#e8e8ea}pre{background:#202024;border-color:#3a3a3e}}</style>',
    '</head><body>',
    `<h1>${e(issue.key)}: ${e(issue.title)}</h1>`,
    '<ul>',
    `<li>道具: ${e(issue.tool)}</li>`,
    `<li>状態: ${e(issue.status)}</li>`,
    ...(issue.url === undefined ? [] : [`<li>URL: <a href="${e(issue.url)}">${e(issue.url)}</a></li>`]),
    `<li>写した時刻: ${e(at.toISOString())}（roster assign が roster issue view と同じ中身を写した。新しい中身は roster issue view ${e(issue.key)}）</li>`,
    '</ul>',
    '<h2>本文</h2>',
    issue.body === '' ? '<p>無し</p>' : `<pre>${e(issue.body)}</pre>`,
    '<h2>コメント</h2>',
    ...comments,
    '</body></html>',
    '',
  ].join('\n');
}

/**
 * 課題の写しのページを置き、URL を返す（roster assign）。issueKey が読める形でなければ（t- の Key・Dependabot の PR）何もせず undefined。
 * 読めなければ、--no-issue-copy で抜けられることを添えて止まる。ページはメンバーの Key（roleKey）の folder に置く。
 */
export async function copyIssue(ctx: Context, issueKey: string, roleKey: string): Promise<string | undefined> {
  if (issueTracker(ctx, issueKey) === undefined) return undefined;
  let issue;
  try {
    issue = await readIssue(ctx, issueKey);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    throw new TpmError(`${issueKey} の課題の写しを作れませんでした: ${e.message}\n読めないまま振るなら、訳を添えて --no-issue-copy "<訳>" を付けてください（訳はメンバーに届きます）`);
  }
  const at = ctx.now();
  const { url } = await putPage(ctx, { text: issuePage(issue, at) }, 'issue', roleKey);
  // Codex CLI で動くメンバーの roster issue view が読む写し（tracker/outside.ts）。写しを読んだ物（囲いの中で打った時）は、新しい写しにしない。
  if (issue.copiedAt === undefined) saveIssueCopy(ctx.state, issueKey, issue, at);
  return url;
}

/** 字を 1 行にする（acli の誤りは改行を含む）。 */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** start が替えなかった訳の字。 */
const SKIP_TEXT: Record<StartSkip, string> = { started: 'もう進行中', done: '済み', unknown: '状態の種類が読めない', unsupported: 'GitHub の Issue は状態を替えない' };

/**
 * start の結果の 1 行（出さない時は undefined）。assign は roster assign の中（もう進行中・状態を持たない道具は出さない）、
 * run と dry は roster issue start（名指した課題は全て 1 行を出す）。
 */
function startLine(key: string, r: StartResult, mode: 'assign' | 'run' | 'dry'): string | undefined {
  const from = r.from || '状態なし';
  if (r.changed) return mode === 'dry' ? `替える: ${key}（${from}）` : `課題を進行中にした: ${key}（${from} → 進行中）`;
  const why = SKIP_TEXT[r.skipped ?? 'unknown'];
  if (mode !== 'assign') return `替えない: ${key}（${from}・${why}）`;
  if (r.skipped === 'done') return `課題の状態は替えていない: ${key}（${from}。済んだ課題に依頼書を送った。開け直すなら ${isLocalKey(key) ? `roster task status ${key} in_progress` : 'Jira の画面で'}）`;
  if (r.skipped === 'unknown') return `課題の状態は替えていない: ${key}（${from}・${why}）`;
  return undefined;
}

/**
 * 課題を進行中にし、結果の行を返す（roster assign・roster issue start）。記録の先が無い課題（t- の Key など）は何もしない。
 * 失敗（遷移が無い・認証が切れた・道具が応えない）は投げずに 1 行にする。メンバーを起こす・依頼書を送るのは止めない。
 */
export async function startIssue(ctx: Context, key: string | undefined, mode: 'assign' | 'run' | 'dry' = 'assign'): Promise<string[]> {
  if (key === undefined) return [];
  try {
    // owns も投げうる（github の設定が 2 つ以上ある時の gh- の Key）ので、try の中で見る。
    if (!ctx.tracker.owns(key)) return [];
    const line = startLine(key, await ctx.tracker.start(key, mode === 'dry'), mode);
    return line === undefined ? [] : [line];
  }
  catch (e) {
    return [`課題を進行中にできませんでした: ${key}（${oneLine((e as Error).message)}）。${recheck(ctx, key)}、roster issue start ${key} で打ち直してください`];
  }
}

/** 記録の先がある課題か。設定の誤りで決まらない Key（github の設定が 2 つ以上の gh- の Key）は、無いとみなす。 */
function owns(ctx: Context, key: string): boolean {
  try {
    return ctx.tracker.owns(key);
  }
  catch {
    return false;
  }
}

/** 閉じるのを打ち直す手順（【end】の本文・roster issue close の行）。 */
const closeRetry = (ctx: Context, key: string): string => `${recheck(ctx, key)}、roster issue close ${key} で打ち直す`;

/** 課題を閉じた結果（closeIssue）。 */
export interface CloseOutcome {
  ok: boolean
  /** 出す 1 行。 */
  line: string
  /** 閉じられなかった時、【end】の本文に足す字（TPM メンバーが打ち直せるように、訳と手順を書く）。 */
  failure?: string
}

/** 【end】の本文に載せる、閉じられなかった訳の長さの上限（字）。道具の誤りが長い（HTML の誤りのページなど）と【end】が本文の上限で送れなくなるため。全文は tracker.jsonl の error に残る。 */
const WHY_MAX = 300;

/** 訳を 1 行にし、長ければ切る。 */
const shortWhy = (message: string): string => {
  const line = oneLine(message);
  return line.length <= WHY_MAX ? line : `${line.slice(0, WHY_MAX)}…（全文は tracker.jsonl の error）`;
};

/**
 * 課題を済みにする（roster report end・roster issue close）。もう済んだ課題は替えない。
 * 失敗（認証切れ・遷移が無い・道具が応えない。道具の命令の誤り TpmError）は投げずに返す:
 * 【end】の前に止まると、結果のコメントだけが残って【end】が届かず、打ち直すとコメントが 2 件になるため（t-k8jn）。
 */
export async function closeIssue(ctx: Context, key: string): Promise<CloseOutcome> {
  try {
    const r = await ctx.tracker.close(key);
    return { ok: true, line: r.changed ? `課題を閉じた: ${key}` : `課題はもう済んでいた: ${key}（${r.from || '状態なし'}。替えていない）` };
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    const why = shortWhy(e.message);
    return {
      ok: false,
      line: `課題を閉じられませんでした: ${key}（${why}）`,
      failure: `課題を閉じられなかった: ${key}（${why}）。${closeRetry(ctx, key)}`,
    };
  }
}

/** 課題を済みにする（TPM メンバー）。【end】で閉じられなかった課題の打ち直しに使う。名指した課題は全て 1 行を出す。 */
export async function issueClose(ctx: Context, keys: string[]): Promise<string[]> {
  requireTpmSide(ctx, 'roster issue close');
  if (keys.length === 0) throw new TpmError('課題の Key を 1 つ以上書いてください');
  const outside = keys.filter(k => !ctx.tracker.owns(k));
  if (outside.length > 0) throw new TpmError(`記録の先（設定の tracker）が無い課題です: ${outside.join('・')}。状態は替えていません`);
  const lines: string[] = [];
  for (const key of keys) {
    const r = await closeIssue(ctx, key);
    lines.push(r.ok ? r.line : `${r.line}。${closeRetry(ctx, key)}（遷移が無いと出たら、HUMAN に課題管理の画面で済みにしてもらう）`);
  }
  return lines;
}

/** roster issue start の旗。 */
export interface IssueStartOptions {
  /** 名簿で動いているメンバー（【dismiss】を受けていない）の課題を全て見る。 */
  active?: boolean
  /** 状態を読むだけで替えない。 */
  dryRun?: boolean
}

/** 課題を進行中にする（TPM メンバー）。失敗の打ち直しと、入れる前から To Do のまま進んでいる課題を揃えるのに使う。 */
export async function issueStart(ctx: Context, keys: string[], options: IssueStartOptions): Promise<string[]> {
  requireTpmSide(ctx, 'roster issue start');
  if (keys.length > 0 && options.active === true) throw new TpmError('課題の Key と --active は、どちらか 1 つにしてください');
  // Staff と repo のメンバーは、課題のメンバーと同じ課題を持つので、課題ごとに 1 度だけ見る。
  const targets = options.active === true
    ? [...new Set(allRoles(ctx).filter(r => r.dismissed === undefined).map(r => r.issue).filter(i => i !== undefined))].sort()
    : keys;
  if (targets.length === 0) throw new TpmError(options.active === true ? '名簿で動いているメンバーに、課題管理の課題を持つ物がありません' : '課題の Key を 1 つ以上書くか、--active を付けてください');
  if (options.active !== true) {
    // 名指した Key は、ここで投げる誤り（設定の誤り）をそのまま見せる。
    const outside = targets.filter(k => !ctx.tracker.owns(k));
    if (outside.length > 0) throw new TpmError(`記録の先（設定の tracker）が無い課題です: ${outside.join('・')}。状態は替えていません`);
  }
  // --active で記録の先の外の課題は、見なかったと 1 行で出す（揃えが済んだのか、何も見なかったのかを見分けるため）。
  const lines: string[] = [];
  for (const k of targets) lines.push(...owns(ctx, k) ? await startIssue(ctx, k, options.dryRun === true ? 'dry' : 'run') : [`見ない: ${k}（記録の先（設定の tracker）が無い）`]);
  return options.dryRun === true ? [...lines, '（--dry-run: 状態は替えていない）'] : lines;
}
