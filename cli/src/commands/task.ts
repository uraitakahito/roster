// roster task: ローカルの課題（local-issues。CEO と AI だけが使う手元の課題の置き場。AI-119 段 6）を足す・読む・結ぶ・上げる。
// 中身は local-issues の server が持ち、roster は生成した client で呼ぶだけ（課題の字を roster の状態の folder に置かない）。
// - 上げる・下げる（raise・lower）は CEO の手。session（Claude Code・Codex CLI の中）からは、CEO の言葉を --ceo で写した時だけ打てる（guard も止める）。
// - refresh は、結んだ外の課題（Jira の ABC-12・GitHub の owner/repo#12）の Key・URL・題・状態だけを読んで写す。外へは書かない。
//   Codex CLI の囲いの中では Jira の道具を呼べないので、refresh を断る。
// - どの命令も、出してよい owner の一覧が空の時・CEO でない道で変わった時の 1 行（outbound.ts の ownersNotice）を頭に出す。
import type * as LocalIssues from '../../gen/local-issues-client/dist-types/index.js';
import type { Context } from '../context.ts';
import { actorOf, allowedOwners, callLocalIssues as call, STATUS_LABEL as STATUS } from '../local-issues.ts';
import { ownersNotice } from '../outbound.ts';
import { rowKeyOf } from '../self.ts';
import { insideCli } from '../session.ts';
import { TpmError } from '../skill-sets.ts';
import { insideJiraFence } from '../tracker/outside.ts';

/** roster task の命令が使う物。 */
export type Ctx = Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>;
type Issue = LocalIssues.Issue | LocalIssues.IssueSummary;

/** 打つ字（短い形も受ける） → local-issues の字。 */
const STATUS_IN: Record<string, string> = {
  todo: 'todo',
  未着手: 'todo',
  in_progress: 'in_progress',
  doing: 'in_progress',
  進行中: 'in_progress',
  waiting: 'waiting',
  待ち: 'waiting',
  done: 'done',
  済み: 'done',
};
/** 下げた時の CEO の言葉の記録（状態の folder の file）。 */
export const LOWERED_LOG = 'local-issues-lowered.jsonl';
/** 結びの種類。 */
const KINDS: Record<string, string> = { related: '関わる', part_of: '分けた一部', blocked_by: '待たされる' };

/** session（AI の CLI の中か、roster が起こした名簿の行）で打たれたか。名簿の Key は guard が替えを止めるので、CLI の印より先に見る（review-23 の指摘 1）。 */
const inSession = (env: NodeJS.ProcessEnv): boolean => rowKeyOf(env) !== undefined || insideCli(env) !== undefined;

/** 打った字の状態を、local-issues の字にする。 */
export function statusOf(text: string): string {
  const s = STATUS_IN[text];
  if (s === undefined) throw new TpmError(`状態は todo（未着手）・in_progress（進行中）・waiting（待ち）・done（済み）のどれかです: ${text}`);
  return s;
}

/** 頭の 1 行（出してよい owner の一覧を、命令のたびに読んでから。応えなければ出さない。命令の本体が応えない訳を出す）。 */
async function notice(ctx: Ctx): Promise<string[]> {
  return ownersNotice(ctx, await allowedOwners(ctx));
}

const time = (d: Date | undefined): string => (d === undefined ? '' : d.toISOString().replace(/\.\d{3}Z$/, 'Z'));

/** 一覧の 1 行。 */
function summaryLine(i: Issue): string {
  const raised = i.raised === undefined ? '' : `  ↑ ${time(i.raised.at)} ${i.raised.by ?? ''}「${i.raised.words ?? ''}」`;
  const wait = i.expectedWait === undefined ? '' : `  待ち: ${i.expectedWait.kind ?? ''} ${i.expectedWait.minutes ?? ''} 分`;
  const links = (i.links ?? []).length === 0 ? '' : `  結び ${(i.links ?? []).length}`;
  return `${i.key ?? ''}  ${STATUS[i.status ?? ''] ?? i.status ?? ''}  ${i.title ?? ''}${raised}${wait}${links}`;
}

/** 課題 1 つの行。 */
function issueLines(i: LocalIssues.Issue): string[] {
  return [
    `課題: ${i.key ?? ''}`,
    `題: ${i.title ?? ''}`,
    `状態: ${STATUS[i.status ?? ''] ?? i.status ?? ''}`,
    `作った: ${time(i.createdAt)} ${i.createdBy ?? ''}`,
    `変えた: ${time(i.updatedAt)} ${i.updatedBy ?? ''}`,
    ...(i.raised === undefined ? [] : [`上げた: ${time(i.raised.at)} ${i.raised.by ?? ''}「${i.raised.words ?? ''}」${i.raised.reason === undefined ? '' : `（訳: ${i.raised.reason}）`}`]),
    ...(i.expectedWait === undefined ? [] : [`待ち: ${i.expectedWait.kind ?? ''} ${i.expectedWait.minutes ?? ''} 分`]),
    ...((i.links ?? []).length === 0
      ? ['結び: 無し']
      : ['結び:', ...(i.links ?? []).map(l => `  ${KINDS[l.kind ?? ''] ?? l.kind ?? ''} ${l.target ?? ''}${l.ref === undefined ? '' : `  ${l.ref.title ?? ''}（${l.ref.state ?? ''}・${time(l.ref.copiedAt)} に写した）${l.ref.url ?? ''}`}`)]),
    '--- 本文',
    (i.body ?? '') === '' ? '（無し）' : (i.body ?? ''),
  ];
}

/** roster task add の旗。 */
export interface AddOptions {
  body?: string
  status?: string
  wait?: string
}

/** 待ちの長さ（`build:30`・`deploy:5`）。 */
function waitOf(text: string): { kind: string, minutes: number } {
  const m = /^(build|deploy):([1-9][0-9]{0,3})$/.exec(text);
  if (m === null || Number(m[2]) > 1440) throw new TpmError(`--wait は build:<分> か deploy:<分>（1〜1440）の形です: ${text}`);
  return { kind: m[1] ?? '', minutes: Number(m[2]) };
}

/** 課題を足す（番号は local-issues が採る）。 */
export async function taskAdd(ctx: Ctx, title: string, options: AddOptions): Promise<string[]> {
  // 打った値は送る前に確かめる（送る関数の中で投げると、sendOnce が「応えない」と読む。review-23 の指摘 2）。
  const input = {
    title,
    actor: actorOf(ctx.env),
    ...(options.body === undefined ? {} : { body: options.body }),
    ...(options.status === undefined ? {} : { status: statusOf(options.status) }),
    ...(options.wait === undefined ? {} : { expectedWait: waitOf(options.wait) }),
  };
  const head = await notice(ctx);
  const out = await call(ctx, 'CreateIssue', (c, api, o) => c.send(new api.CreateIssueCommand(input), o));
  return [...head, `足した: ${out.issue?.key ?? ''}  ${out.issue?.title ?? ''}`];
}

/** 課題 1 つを出す。 */
export async function taskShow(ctx: Ctx, key: string): Promise<string[]> {
  const head = await notice(ctx);
  const out = await call(ctx, 'GetIssue', (c, api, o) => c.send(new api.GetIssueCommand({ key }), o));
  return [...head, ...(out.issue === undefined ? [] : issueLines(out.issue))];
}

/** roster task list の旗。 */
export interface ListOptions {
  status?: string
  linkedTo?: string
}

/** 課題を並べる（順は local-issues の物）。 */
export async function taskList(ctx: Ctx, options: ListOptions): Promise<string[]> {
  const status = options.status === undefined ? undefined : statusOf(options.status);
  const head = await notice(ctx);
  const lines: string[] = [];
  let nextToken: string | undefined;
  do {
    const token = nextToken;
    const out = await call(ctx, 'ListIssues', (c, api, o) => c.send(new api.ListIssuesCommand({
      maxResults: 100,
      ...(token === undefined ? {} : { nextToken: token }),
      ...(status === undefined ? {} : { status }),
      ...(options.linkedTo === undefined ? {} : { linkedTo: options.linkedTo }),
    }), o));
    lines.push(...(out.issues ?? []).map(summaryLine));
    nextToken = out.nextToken;
  } while (nextToken !== undefined);
  // 順は local-issues の物（CEO が上げた課題が上げた新しい順に頭、その後は作った順）。roster は並べ替えない。
  return [...head, ...(lines.length === 0 ? ['課題は無い'] : lines)];
}

/** 結びの種類（打つ字）。 */
function kindOf(text: string | undefined): string {
  const k = text ?? 'related';
  if (KINDS[k] === undefined) throw new TpmError(`--kind は related（関わる）・part_of（分けた一部）・blocked_by（待たされる）のどれかです: ${k}`);
  return k;
}

/** 課題をほかの課題に結ぶ。 */
export async function taskLink(ctx: Ctx, key: string, target: string, kind: string | undefined): Promise<string[]> {
  const k = kindOf(kind);
  const head = await notice(ctx);
  const out = await call(ctx, 'LinkIssue', (c, api, o) => c.send(new api.LinkIssueCommand({ key, target, kind: k, actor: actorOf(ctx.env) }), o));
  const hint = externalKey(target) === undefined ? [] : [`外の課題の写しは roster task refresh ${out.issue?.key ?? key} で取る`];
  return [...head, `結んだ: ${out.issue?.key ?? key} → ${target}（${KINDS[k]}）`, ...hint];
}

/** 結びを外す。 */
export async function taskUnlink(ctx: Ctx, key: string, target: string, kind: string | undefined): Promise<string[]> {
  const k = kindOf(kind);
  const head = await notice(ctx);
  const out = await call(ctx, 'UnlinkIssue', (c, api, o) => c.send(new api.UnlinkIssueCommand({ key, target, kind: k, actor: actorOf(ctx.env) }), o));
  return [...head, `外した: ${out.issue?.key ?? key} → ${target}（${KINDS[k]}）`];
}

/** 状態を替える。 */
export async function taskStatus(ctx: Ctx, key: string, status: string): Promise<string[]> {
  const s = statusOf(status);
  const head = await notice(ctx);
  const out = await call(ctx, 'UpdateIssue', (c, api, o) => c.send(new api.UpdateIssueCommand({ key, status: s, actor: actorOf(ctx.env) }), o));
  return [...head, `替えた: ${out.issue?.key ?? key} を ${STATUS[out.issue?.status ?? ''] ?? status} に`];
}

/**
 * roster の課題（今動く t- の Key）に `part_of`（分けた一部）で結んだ、済んでいない個人の課題の番号（t-ga44 の plan-7 の「6.」）。
 * 引くのは linkedTo で、結びの種類で絞る（別の訳で related に結んだ課題は入れない）。引けなければ訳の字。
 */
export async function openParts(ctx: Ctx, target: string): Promise<{ keys: string[] } | { error: string }> {
  const found: Issue[] = [];
  try {
    let nextToken: string | undefined;
    do {
      const token = nextToken;
      const out = await call(ctx, 'ListIssues', (c, api, o) => c.send(new api.ListIssuesCommand({ maxResults: 100, linkedTo: target, ...(token === undefined ? {} : { nextToken: token }) }), o));
      found.push(...(out.issues ?? []));
      nextToken = out.nextToken;
    } while (nextToken !== undefined);
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return { error: e.message };
  }
  return { keys: found.filter(i => i.status !== 'done' && (i.links ?? []).some(l => l.target === target && l.kind === 'part_of')).map(i => i.key ?? '') };
}

/** openParts の課題を、みな済みにする（roster close）。出す行を返す（投げない。閉じるのは止めない）。 */
export async function doneParts(ctx: Ctx, target: string): Promise<string[]> {
  const open = await openParts(ctx, target);
  if ('error' in open) return [`${target} に結んだ個人の課題を引けなかった（${open.error}）。済みにするなら roster task list --linked-to ${target} で見て roster task status <番号> done`];
  const lines: string[] = [];
  for (const key of open.keys) {
    try {
      await call(ctx, 'UpdateIssue', (c, api, o) => c.send(new api.UpdateIssueCommand({ key, status: 'done', actor: actorOf(ctx.env) }), o));
      lines.push(`個人の課題を済みにした: ${key}（${target} の分けた一部）`);
    }
    catch (e) {
      if (!(e instanceof TpmError)) throw e;
      lines.push(`個人の課題を済みにできなかった: ${key}（${e.message}）。roster task status ${key} done で打ち直す`);
    }
  }
  return lines;
}

/** 上げる・下げるの、CEO の手かの確かめ。session からは --ceo（CEO の言葉）が要る。 */
function ceoWords(ctx: Pick<Context, 'env'>, ceo: string | undefined, what: string): string | undefined {
  if (inSession(ctx.env) && (ceo === undefined || ceo.trim() === '')) {
    throw new TpmError(`${what}は CEO の手です。session からは、CEO の言葉をそのまま --ceo "<言葉>" で写して打ちます（CEO の terminal では要らない）`);
  }
  return ceo?.trim() === '' ? undefined : ceo;
}

/** 上げる（CEO の手）。 */
export async function taskRaise(ctx: Ctx, key: string, options: { ceo?: string, reason?: string }): Promise<string[]> {
  const words = ceoWords(ctx, options.ceo, '上げる（raise）');
  const head = await notice(ctx);
  const out = await call(ctx, 'RaiseIssue', (c, api, o) => c.send(new api.RaiseIssueCommand({
    key,
    words: words ?? '（CEO が terminal で上げた）',
    actor: actorOf(ctx.env),
    ...(options.reason === undefined ? {} : { reason: options.reason }),
  }), o));
  return [...head, `上げた: ${out.issue?.key ?? key}  ${out.issue?.title ?? ''}`];
}

/** 上げた印を外す（CEO の手）。 */
export async function taskLower(ctx: Ctx, key: string, options: { ceo?: string }): Promise<string[]> {
  const words = ceoWords(ctx, options.ceo, '下げる（lower）');
  const head = await notice(ctx);
  const out = await call(ctx, 'LowerIssue', (c, api, o) => c.send(new api.LowerIssueCommand({ key, actor: actorOf(ctx.env) }), o));
  // LowerIssue は言葉の欄を持たず、上げた印（上げた時の言葉）も消えるので、下げた時の CEO の言葉を状態の folder に残す（review-23 の指摘 3。番号と言葉だけ）。
  ctx.state.append(LOWERED_LOG, { at: ctx.now().toISOString(), key: out.issue?.key ?? key, by: actorOf(ctx.env), words: words ?? '（CEO が terminal で下げた）' });
  return [...head, `下げた: ${out.issue?.key ?? key}  ${out.issue?.title ?? ''}`];
}

// ---- 外の課題の写し ----

/** 外の課題の Key（Jira の ABC-12 か GitHub の owner/repo#12）。ほか（local-・t-）は undefined。 */
export function externalKey(target: string): { tool: 'jira', key: string } | { tool: 'github', owner: string, repo: string, number: string } | undefined {
  const gh = /^([A-Za-z0-9_-]{1,39})\/([A-Za-z0-9._-]{1,100})#([1-9][0-9]*)$/.exec(target);
  if (gh !== null) return { tool: 'github', owner: (gh[1] ?? '').toLowerCase(), repo: (gh[2] ?? '').toLowerCase(), number: gh[3] ?? '' };
  if (/^local-/i.test(target) || /^t-/.test(target)) return undefined;
  if (/^[A-Z][A-Z0-9]+-[1-9][0-9]*$/.test(target)) return { tool: 'jira', key: target };
  return undefined;
}

/** 写す 4 つの欄（これだけ。本文・コメントは読まない）。 */
export interface Copied {
  key: string
  url: string
  title: string
  state: string
  /** Jira の課題が移って Key が替わった時の今の Key（local-issues へは送らない）。 */
  movedTo?: string
}

/** 外の課題を読む（読むだけ。Jira は acli の view、GitHub は gh api の GET）。 */
export function readExternal(ctx: Pick<Context, 'exec'>, target: string): Copied {
  const ext = externalKey(target);
  if (ext === undefined) throw new TpmError(`外の課題の Key ではありません: ${target}`);
  if (ext.tool === 'github') {
    const r = ctx.exec('gh', ['api', `repos/${ext.owner}/${ext.repo}/issues/${ext.number}`, '--jq', '{title: .title, state: .state, url: .html_url}']);
    if (r.status !== 0) throw new TpmError(`${target} を読めません（gh api が ${r.status}）: ${(r.stderr || r.stdout).trim()}`);
    const v = JSON.parse(r.stdout) as { title?: string, state?: string, url?: string };
    return { key: `${ext.owner}/${ext.repo}#${ext.number}`, url: v.url ?? '', title: v.title ?? '', state: v.state ?? '' };
  }
  const r = ctx.exec('acli', ['jira', 'workitem', 'view', ext.key, '--fields', 'summary,status', '--json']);
  if (r.status !== 0) throw new TpmError(`${target} を読めません（acli が ${r.status}）: ${(r.stderr || r.stdout).trim()}`);
  const v = JSON.parse(r.stdout) as { key?: string, self?: string, fields?: { summary?: string, status?: { name?: string } } };
  const site = v.self === undefined ? undefined : new URL(v.self);
  // OAuth で入れた acli は self を api.atlassian.com/ex/jira/<cloudId>/… で返しうる。そこから課題の頁は作れないので写さない（review-23 の提案 5）。
  if (site === undefined || site.hostname === 'api.atlassian.com') throw new TpmError(`${target} の URL を作れません（acli の答えの self が ${site?.origin ?? '無い'}）`);
  const now = v.key ?? ext.key;
  // 写しは結んだ Key で送る（課題が移って Key が替わっても、結びの相手に当てる。review-23 の提案 4）。URL は今の Key の頁。
  return { key: ext.key, url: `${site.origin}/browse/${now}`, title: v.fields?.summary ?? '', state: v.fields?.status?.name ?? '', ...(now === ext.key ? {} : { movedTo: now }) };
}

/** refresh: 課題（無ければ、みな）に結んだ外の課題を読み、写しを入れる。 */
export async function taskRefresh(ctx: Ctx, key: string | undefined): Promise<string[]> {
  if (insideJiraFence(ctx.env)) throw new TpmError('Codex CLI の囲いの中では、外の課題を読めないので refresh を断ります（Claude Code のメンバーか TPM メンバーに頼む）');
  const head = await notice(ctx);
  const issues: Issue[] = [];
  if (key !== undefined) {
    const out = await call(ctx, 'GetIssue', (c, api, o) => c.send(new api.GetIssueCommand({ key }), o));
    if (out.issue !== undefined) issues.push(out.issue);
  }
  else {
    let nextToken: string | undefined;
    do {
      const token = nextToken;
      const out = await call(ctx, 'ListIssues', (c, api, o) => c.send(new api.ListIssuesCommand({ maxResults: 100, ...(token === undefined ? {} : { nextToken: token }) }), o));
      issues.push(...(out.issues ?? []));
      nextToken = out.nextToken;
    } while (nextToken !== undefined);
  }
  const linked = [...new Set(issues.flatMap(i => (i.links ?? []).map(l => l.target ?? '')))].sort();
  // ローカルと roster の課題は写す物が無い。どちらでもなく外の課題の形でもない相手は、黙って飛ばさず出す（review-23 の提案 6）。
  const targets = linked.filter(t => !/^local-/i.test(t) && !/^t-/.test(t));
  const lines: string[] = [];
  for (const target of targets) {
    try {
      const { movedTo, ...copied } = readExternal(ctx, target);
      await call(ctx, 'PutExternalRef', (c, api, o) => c.send(new api.PutExternalRefCommand(copied), o));
      lines.push(`写した: ${copied.key}  ${copied.title}（${copied.state}）`);
      if (movedTo !== undefined) lines.push(`  ${copied.key} は ${movedTo} に移った（結び直すなら roster task link・unlink）`);
    }
    catch (e) {
      lines.push(`写せない: ${target}（${e instanceof Error ? e.message : String(e)}）`);
    }
  }
  return [...head, ...(targets.length === 0 ? ['結んだ外の課題は無い'] : lines)];
}
