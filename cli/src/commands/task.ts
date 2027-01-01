// roster task: ローカルの課題（local-issues。ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場。AI-119 段 6）を足す・読む・結ぶ・上げる。
// 中身は local-issues の server が持ち、roster は生成した client で呼ぶだけ（課題の字を roster の状態の folder に置かない）。
// - 上げる・下げる（raise・lower）は HUMAN の手。session（Claude Code・Codex CLI の中）からは、HUMAN の言葉を --human で写した時だけ打てる（guard も止める）。
// - refresh は、結んだ外の課題（Jira の ABC-12・GitHub の owner/repo#12）の Key・URL・題・状態だけを読んで写す。外へは書かない。
//   Codex CLI の囲いの中では Jira の道具を呼べないので、refresh を断る。
// - 対の課題（t-ga44 の plan-7 の案 2。Jira・GitHub の共有の課題 1 つに 1 つの local-N）: 作る（makePair。roster key --pair・task pair --roster）・
//   在る課題を対にする（task pair --to）・外の今を写す（syncPair。refresh・report end・roster close）。正本は Jira・GitHub で、対の状態は手で替えない（task status が断る）。
// - どの命令も、出してよい owner の一覧が空の時・HUMAN でない道で変わった時の 1 行（outbound.ts の ownersNotice）を頭に出す。
import type * as LocalIssues from '../../gen/local-issues-client/dist-types/index.js';
import type { Context } from '../context.ts';
import { actorOf, allowedOwners, callLocalIssues as call, isLocalKey, LOCAL_KEY, STATUS_LABEL as STATUS } from '../local-issues.ts';
import { ownersNotice } from '../outbound.ts';
import { isTpmRole } from '../protocol.ts';
import { allRoles, inOwnTeam, readRole, requireTpmSide, writeRole } from '../roster.ts';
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
/** 下げた時の HUMAN の言葉の記録（状態の folder の file）。 */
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
    ...(i.counterpart === undefined ? [] : [`対: ${i.counterpart}${i.counterpartRef === undefined ? '（写しはまだ無い）' : `  ${i.counterpartRef.title ?? ''}（${i.counterpartRef.state ?? ''}・${time(i.counterpartRef.copiedAt)} に写した）${i.counterpartRef.url ?? ''}`}`]),
    ...(i.counterpartLostAt === undefined ? [] : [`読めない対: ${time(i.counterpartLostAt)} から（Jira・GitHub で読めない。消えた課題なら roster task status ${i.key ?? ''} done --note "<訳>"）`]),
    ...(i.parent === undefined ? [] : [`親: ${i.parent}`]),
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
  // 順は local-issues の物（HUMAN が上げた課題が上げた新しい順に頭、その後は作った順）。roster は並べ替えない。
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

/**
 * 状態を替える。対の課題（t-ga44）は正本が Jira・GitHub なので、替えずに正本の URL を出して断る（読めない印の付いた対だけ、note（訳）を添えて done にできる）。
 * note は、読めない対を済みにする時だけ受ける（local-issues が本文の終わりに訳の 1 行を足す）。
 */
export async function taskStatus(ctx: Ctx, key: string, status: string, note?: string): Promise<string[]> {
  const s = statusOf(status);
  if (note?.trim() === '') throw new TpmError('--note には訳を書く（空は受けない）');
  const head = await notice(ctx);
  const got = await call(ctx, 'GetIssue', (c, api, o) => c.send(new api.GetIssueCommand({ key }), o));
  const counterpart = got.issue?.counterpart;
  if (counterpart !== undefined) {
    const lost = got.issue?.counterpartLostAt !== undefined;
    if (!lost || s !== 'done' || note === undefined) throw new TpmError(pairRefusal(got.issue?.key ?? key, counterpart, got.issue?.counterpartRef?.url, lost));
  }
  else if (note !== undefined) {
    throw new TpmError('--note は、読めない印の付いた対の課題を済みにする時だけ付けます');
  }
  const out = await call(ctx, 'UpdateIssue', (c, api, o) => c.send(new api.UpdateIssueCommand({ key, status: s, actor: actorOf(ctx.env), ...(note === undefined ? {} : { note: note.trim() }) }), o));
  return [...head, `替えた: ${out.issue?.key ?? key} を ${STATUS[out.issue?.status ?? ''] ?? status} に`];
}

/** 対の課題の状態を手で替えようとした時の断り（正本の道具と URL・写し方）。 */
function pairRefusal(key: string, counterpart: string, url: string | undefined, lost: boolean): string {
  const tool = externalKey(counterpart)?.tool === 'github' ? 'GitHub' : 'Jira';
  const at = url === undefined ? ' ' : `（${url}）`;
  const tail = lost ? `。読めない印の付いた対なので、Jira・GitHub から消えた課題なら --note "<訳>" を付けて done にできる` : '';
  return `${key} は ${counterpart} の対の課題です。状態の正本は ${tool}${at}なので、ここでは替えません。${tool} で替え、roster task refresh ${key} で写す${tail}`;
}

/**
 * roster の課題（今動く t- の Key）に `part_of`（分けた一部）で結んだ、済んでいないローカルの課題の番号（t-ga44 の plan-7 の「6.」）。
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

/** openParts の課題を、全て済みにする（roster close）。出す行を返す（投げない。閉じるのは止めない）。 */
export async function doneParts(ctx: Ctx, target: string): Promise<string[]> {
  const open = await openParts(ctx, target);
  if ('error' in open) return [`${target} に結んだローカルの課題を引けなかった（${open.error}）。済みにするなら roster task list --linked-to ${target} で見て roster task status <番号> done`];
  const lines: string[] = [];
  for (const key of open.keys) {
    try {
      await call(ctx, 'UpdateIssue', (c, api, o) => c.send(new api.UpdateIssueCommand({ key, status: 'done', actor: actorOf(ctx.env) }), o));
      lines.push(`ローカルの課題を済みにした: ${key}（${target} の分けた一部）`);
    }
    catch (e) {
      if (!(e instanceof TpmError)) throw e;
      lines.push(`ローカルの課題を済みにできなかった: ${key}（${e.message}）。roster task status ${key} done で打ち直す`);
    }
  }
  return lines;
}

/** 上げる・下げるの、HUMAN の手かの確かめ。session からは --human（HUMAN の言葉）が要る。 */
function humanWords(ctx: Pick<Context, 'env'>, human: string | undefined, what: string): string | undefined {
  if (inSession(ctx.env) && (human === undefined || human.trim() === '')) {
    throw new TpmError(`${what}は HUMAN の手です。session からは、HUMAN の言葉をそのまま --human "<言葉>" で写して打ちます（HUMAN の terminal では要らない）`);
  }
  return human?.trim() === '' ? undefined : human;
}

/** 上げる（HUMAN の手）。 */
export async function taskRaise(ctx: Ctx, key: string, options: { human?: string, reason?: string }): Promise<string[]> {
  const words = humanWords(ctx, options.human, '上げる（raise）');
  const head = await notice(ctx);
  const out = await call(ctx, 'RaiseIssue', (c, api, o) => c.send(new api.RaiseIssueCommand({
    key,
    words: words ?? '（HUMAN が terminal で上げた）',
    actor: actorOf(ctx.env),
    ...(options.reason === undefined ? {} : { reason: options.reason }),
  }), o));
  return [...head, `上げた: ${out.issue?.key ?? key}  ${out.issue?.title ?? ''}`];
}

/** 上げた印を外す（HUMAN の手）。 */
export async function taskLower(ctx: Ctx, key: string, options: { human?: string }): Promise<string[]> {
  const words = humanWords(ctx, options.human, '下げる（lower）');
  const head = await notice(ctx);
  const out = await call(ctx, 'LowerIssue', (c, api, o) => c.send(new api.LowerIssueCommand({ key, actor: actorOf(ctx.env) }), o));
  // LowerIssue は言葉の欄を持たず、上げた印（上げた時の言葉）も消えるので、下げた時の HUMAN の言葉を状態の folder に残す（review-23 の指摘 3。番号と言葉だけ）。
  ctx.state.append(LOWERED_LOG, { at: ctx.now().toISOString(), key: out.issue?.key ?? key, by: actorOf(ctx.env), words: words ?? '（HUMAN が terminal で下げた）' });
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

/** 外の状態の種類（local-issues の SyncCounterpart の category。対の課題を同じ名の状態にする。t-ga44）。 */
export type Category = 'todo' | 'in_progress' | 'done';

/** Jira の状態の種類（statusCategory の key）→ 外の状態の種類。 */
const JIRA_CATEGORY: Readonly<Record<string, Category>> = { new: 'todo', indeterminate: 'in_progress', done: 'done' };

/** 写す 4 つの欄（これだけ。本文・コメントは読まない）。 */
export interface Copied {
  key: string
  url: string
  title: string
  state: string
  /** Jira の課題が移って Key が替わった時の今の Key（結びの写し PutExternalRef へは送らない。対の SyncCounterpart は送る）。 */
  movedTo?: string
  /**
   * 外の状態の種類（Jira は状態の種類から、GitHub は closed の時だけ done。開いた GitHub の Issue は持たない。読めない種類も持たない）。
   * 対の SyncCounterpart だけが送る（結びの写し PutExternalRef へは送らない）。
   */
  category?: Category
}

/** 外の課題を読む（読むだけ。Jira は acli の view、GitHub は gh api の GET）。 */
export function readExternal(ctx: Pick<Context, 'exec'>, target: string): Copied {
  const ext = externalKey(target);
  if (ext === undefined) throw new TpmError(`外の課題の Key ではありません: ${target}`);
  if (ext.tool === 'github') {
    const r = ctx.exec('gh', ['api', `repos/${ext.owner}/${ext.repo}/issues/${ext.number}`, '--jq', '{title: .title, state: .state, url: .html_url}']);
    if (r.status !== 0) throw new TpmError(`${target} を読めません（gh api が ${r.status}）: ${(r.stderr || r.stdout).trim()}`);
    const v = JSON.parse(r.stdout) as { title?: string, state?: string, url?: string };
    return { key: `${ext.owner}/${ext.repo}#${ext.number}`, url: v.url ?? '', title: v.title ?? '', state: v.state ?? '', ...(v.state === 'closed' ? { category: 'done' as const } : {}) };
  }
  const r = ctx.exec('acli', ['jira', 'workitem', 'view', ext.key, '--fields', 'summary,status', '--json']);
  if (r.status !== 0) throw new TpmError(`${target} を読めません（acli が ${r.status}）: ${(r.stderr || r.stdout).trim()}`);
  const v = JSON.parse(r.stdout) as { key?: string, self?: string, fields?: { summary?: string, status?: { name?: string, statusCategory?: { key?: string } } } };
  const site = v.self === undefined ? undefined : new URL(v.self);
  // OAuth で入れた acli は self を api.atlassian.com/ex/jira/<cloudId>/… で返しうる。そこから課題の頁は作れないので写さない（review-23 の提案 5）。
  if (site === undefined || site.hostname === 'api.atlassian.com') throw new TpmError(`${target} の URL を作れません（acli の答えの self が ${site?.origin ?? '無い'}）`);
  const now = v.key ?? ext.key;
  const category = JIRA_CATEGORY[v.fields?.status?.statusCategory?.key ?? ''];
  // 写しは結んだ Key で送る（課題が移って Key が替わっても、結びの相手に当てる。review-23 の提案 4）。URL は今の Key の頁。
  return { key: ext.key, url: `${site.origin}/browse/${now}`, title: v.fields?.summary ?? '', state: v.fields?.status?.name ?? '', ...(now === ext.key ? {} : { movedTo: now }), ...(category === undefined ? {} : { category }) };
}

/**
 * refresh: 課題（無ければ、全て）に結んだ外の課題を読み、写しを入れる。対の課題（t-ga44）も読み直して書く（SyncCounterpart。Key を名指せばその課題、
 * 無ければ済んでいない対を全て）。外の課題が移っていれば、名簿の課題管理の課題も今の Key に替える。全てを見る時は、親が済んで開いた子も挙げる。
 */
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
      const { movedTo, key: refKey, url, title, state } = readExternal(ctx, target);
      const copied = { key: refKey, url, title, state };
      await call(ctx, 'PutExternalRef', (c, api, o) => c.send(new api.PutExternalRefCommand(copied), o));
      lines.push(`写した: ${copied.key}  ${copied.title}（${copied.state}）`);
      if (movedTo !== undefined) lines.push(`  ${copied.key} は ${movedTo} に移った（結び直すなら roster task link・unlink）`);
    }
    catch (e) {
      lines.push(`写せない: ${target}（${e instanceof Error ? e.message : String(e)}）`);
    }
  }
  // 対の課題（済んだ対は、Key を名指した時だけ読み直す。Jira・GitHub で開け直した対も、名指せば戻る）。
  const pairs = issues.filter(i => i.counterpart !== undefined && (key !== undefined || i.status !== 'done'));
  const pairLines: string[] = [];
  for (const pair of pairs) {
    const synced = await syncPair(ctx, pair);
    pairLines.push(...synced.lines, ...(synced.movedTo === undefined ? [] : movedRows(ctx, pair.counterpart ?? '', synced.movedTo)));
  }
  const none = targets.length === 0 && pairs.length === 0 ? ['結んだ外の課題は無い'] : [];
  return [...head, ...none, ...lines, ...pairLines, ...(key === undefined ? openChildren(issues) : [])];
}

// ---- 対の課題（t-ga44 の plan-7 の案 2）----

/** 対の課題の題: 写しの題の前後の空白を除いた頭の 200 字（local-issues の課題の題の上限。PairIssue・SyncCounterpart が写しの題から作る題と同じ字）。 */
export const pairTitle = (title: string): string => Array.from(title.trim()).slice(0, 200).join('');

/** 対を書く時に読む、対の課題の欄（一覧の行も、作った直後の番号だけの物も受ける）。 */
export interface PairLike {
  key?: string | undefined
  counterpart?: string | undefined
  /** 書く前の状態（無ければ、替えたかを出さない）。 */
  status?: string | undefined
  /** 前の写し（読めない時の印に、そのまま送り直す）。 */
  counterpartRef?: LocalIssues.ExternalRef | undefined
}

/** 対を書いた結果: 出す行と、外の課題が移った時の今の Key。 */
export interface Synced {
  lines: string[]
  movedTo?: string
}

/** 409 CounterpartExists の、在る課題の番号（ほかの誤りは undefined）。 */
const existingPair = (e: unknown): string | undefined => {
  const err = e as { name?: unknown, key?: unknown } | undefined;
  return err?.name === 'CounterpartExists' && typeof err.key === 'string' ? err.key : undefined;
};

/**
 * 課題管理の課題の Key（名簿の欄: Jira の ABC-12・GitHub の gh-12）か対の Key から、対の Key（Jira はそのまま、GitHub は owner/repo#12 の小文字）。
 * 外の課題でなければ undefined。gh- の repo は、github を宣言した設定の folder の origin（読めなければ誤り）。
 */
export async function counterpartOf(ctx: Pick<Context, 'tracker'>, issue: string): Promise<string | undefined> {
  const ext = externalKey(issue);
  if (ext?.tool === 'jira') return ext.key;
  if (ext?.tool === 'github') return `${ext.owner}/${ext.repo}#${ext.number}`;
  const gh = /^(?:gh-|#)([1-9][0-9]*)$/i.exec(issue);
  if (gh === null) return undefined;
  const repo = await ctx.tracker.githubRepo?.(issue);
  return repo === undefined ? undefined : `${repo.toLowerCase()}#${gh[1] ?? ''}`;
}

/**
 * 対の Key から、名簿の課題管理の課題の Key（記録・進行中・済みが今の Jira・GitHub の道を通る形）: Jira はそのまま、GitHub は github を宣言した設定の
 * repo の Issue なら gh-12。課題管理に書けない（宣言が無い・別の repo）なら止める（振っても記録と済みの写しが通らないため）。
 */
export async function trackerIssueOf(ctx: Pick<Context, 'tracker'>, counterpart: string): Promise<string> {
  const ext = externalKey(counterpart);
  const issue = ext?.tool === 'github' ? `gh-${ext.number}` : counterpart;
  const { owned, repo } = await reachOf(ctx, issue, ext?.tool === 'github');
  const want = ext?.tool === 'github' ? `${ext.owner}/${ext.repo}` : undefined;
  if (!owned || (want !== undefined && repo?.toLowerCase() !== want)) {
    const why = want === undefined ? 'jira を宣言した設定が無い' : `github を宣言した設定の repo が ${repo ?? '無い'}`;
    throw new TpmError(`対の Key ${counterpart} を名簿の課題管理の課題にできません（${why}）。記録と済みの写しが通らないので振っていません。その課題を扱う repo の .claude/roles/config.jsonc に "tracker" を書いてから打ち直す`);
  }
  return issue;
}

/** 課題管理が Key を持つかと、GitHub の Issue なら書く先の repo（設定が決まらない・repo を読めない時は、持たないとみなす）。 */
async function reachOf(ctx: Pick<Context, 'tracker'>, issue: string, github: boolean): Promise<{ owned: boolean, repo?: string }> {
  try {
    if (!ctx.tracker.owns(issue)) return { owned: false };
    const repo = github ? await ctx.tracker.githubRepo?.(issue) : undefined;
    return { owned: true, ...(repo === undefined ? {} : { repo }) };
  }
  catch {
    return { owned: false };
  }
}

/** 打った Key（Jira の ABC-12・GitHub の owner/repo#12・gh-12）を、対の Key にする。形が違えば止める。 */
export async function pairKeyOf(ctx: Pick<Context, 'tracker'>, key: string): Promise<string> {
  let counterpart: string | undefined;
  try {
    counterpart = await counterpartOf(ctx, key.trim());
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    throw new TpmError(`${key} の repo を読めません（${e.message}）。owner/repo#12 の形で打ち直す`);
  }
  if (counterpart === undefined) throw new TpmError(`対にするのは Jira の課題（ABC-12）か GitHub の Issue（owner/repo#12。github を宣言した設定の repo の Issue なら gh-12 も）です: ${key}`);
  return counterpart;
}

/** 対の Key の対の課題（ListIssues の counterpart の絞り）。無ければ undefined（絞りを知らない古い local-issues の答えも、対の Key で確かめて捨てる）。 */
export async function findPair(ctx: Ctx, counterpart: string): Promise<LocalIssues.IssueSummary | undefined> {
  const out = await call(ctx, 'ListIssues', (c, api, o) => c.send(new api.ListIssuesCommand({ counterpart, maxResults: 1 }), o));
  return (out.issues ?? []).find(i => i.counterpart?.toLowerCase() === counterpart.toLowerCase());
}

/**
 * 読んだ外の課題を、対の課題に書く（SyncCounterpart。写しと、対の題・状態を 1 度に）。状態の種類は読んだ物（Jira の状態の種類・GitHub の closed）で、
 * 開いた GitHub の Issue は、済んだ対だけを未着手に戻す（ほかの時は状態を替えない）。移っていれば movedTo も送る（対の Key を今の Key に替える）。投げない。
 */
async function writePair(ctx: Ctx, pair: PairLike, read: Copied): Promise<Synced> {
  const key = pair.key ?? '';
  const counterpart = pair.counterpart ?? '';
  const reopened = externalKey(counterpart)?.tool === 'github' && read.state === 'open' && pair.status === 'done' ? 'todo' : undefined;
  const category = read.category ?? reopened;
  try {
    const out = await call(ctx, 'SyncCounterpart', (c, api, o) => c.send(new api.SyncCounterpartCommand({
      counterpart,
      url: read.url,
      title: read.title,
      state: read.state,
      actor: actorOf(ctx.env),
      ...(category === undefined ? {} : { category }),
      ...(read.movedTo === undefined ? {} : { movedTo: read.movedTo }),
    }), o));
    const now = out.issue?.status;
    const turned = pair.status === undefined || now === undefined || now === pair.status ? '' : `・対を ${STATUS[now] ?? now} に`;
    return {
      lines: [
        `対を写した: ${key} ← ${read.movedTo ?? counterpart}  ${read.title}（${read.state}${turned}）`,
        ...(read.movedTo === undefined ? [] : [`  ${counterpart} は ${read.movedTo} に移った（対の Key を ${read.movedTo} に替えた）`]),
      ],
      ...(read.movedTo === undefined ? {} : { movedTo: read.movedTo }),
    };
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return { lines: [`対を書けなかった: ${key}（${counterpart}。${e.message}）。roster task refresh ${key} で打ち直す`] };
  }
}

/**
 * 対の外の課題を読み直して書く（refresh・report end・roster close）。読めなければ、前の写しが在る時だけ読めない印（lost）を付ける（状態は替えない）。投げない。
 */
export async function syncPair(ctx: Ctx, pair: PairLike): Promise<Synced> {
  const key = pair.key ?? '';
  const counterpart = pair.counterpart ?? '';
  let read: Copied;
  try {
    read = readExternal(ctx, counterpart);
  }
  catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    // 読めない印も、写しの欄（URL・題・状態）が要るので、前の写しをそのまま送る。
    const ref = pair.counterpartRef;
    const url = ref?.url;
    if (url === undefined) return { lines: [`読めない対: ${key}（${counterpart}。${why}）。前の写しが無いので、読めない印は付けていない`] };
    const last = { url, title: ref?.title ?? '', state: ref?.state ?? '' };
    try {
      await call(ctx, 'SyncCounterpart', (c, api, o) => c.send(new api.SyncCounterpartCommand({ counterpart, ...last, lost: true, actor: actorOf(ctx.env) }), o));
    }
    catch (e2) {
      if (!(e2 instanceof TpmError)) throw e2;
      return { lines: [`読めない対: ${key}（${counterpart}。${why}）。読めない印を付けられなかった（${e2.message}）`] };
    }
    return { lines: [`読めない対: ${key}（${counterpart}。${why}）。読めない印を付けた（状態は替えていない。Jira・GitHub から消えた課題なら roster task status ${key} done --note "<訳>"）`] };
  }
  return await writePair(ctx, pair, read);
}

/**
 * 課題管理の課題（名簿の欄の Jira・GitHub の Key）の対を、今の外の状態で書く（roster report end で閉じた時・TPM の roster close）。
 * 対は名簿の Key でなく対の Key で引く（今動く共有の課題は、名簿の Key が Jira の Key のため）。対が無ければ何も出さない。出す行を返す（投げない）。
 */
export async function syncPairOf(ctx: Ctx & Pick<Context, 'tracker'>, issue: string): Promise<string[]> {
  try {
    const counterpart = await counterpartOf(ctx, issue);
    if (counterpart === undefined) return [];
    const pair = await findPair(ctx, counterpart);
    if (pair === undefined) return [];
    const synced = await syncPair(ctx, pair);
    return [...synced.lines, ...(synced.movedTo === undefined ? [] : movedRows(ctx, counterpart, synced.movedTo))];
  }
  catch (e) {
    if (!(e instanceof TpmError)) throw e;
    return [`${issue} の対を写せなかった（${e.message}）。TPM メンバーの roster task refresh が写す`];
  }
}

/**
 * 外の課題が移った時: 名簿の行の課題管理の課題を、今の Key に替える（記録・閉じる道は名簿のその欄で動くため）。替えた行を返す。
 * 外へ書く名（子の行の物も）は替えない（assign の時に覚えた名。替えると、開いた PR の branch の頭と食い違い、own-pr の照らしで止まる）。
 */
function movedRows(ctx: Pick<Context, 'state'>, from: string, to: string): string[] {
  const lines: string[] = [];
  for (const row of allRoles(ctx)) {
    if (row.issue !== from) continue;
    row.issue = to;
    writeRole(ctx, row);
    lines.push(`名簿の行を替えた: ${row.key}（課題管理の課題 ${from} → ${to}${row.externalKey === undefined ? '' : `。外へ書く名 ${row.externalKey} は替えていない`}）`);
  }
  return lines;
}

/** 親が済んで、まだ開いた子（refresh が全てを見る時に挙げる。親が済んでも子は自動で閉じない）。 */
function openChildren(issues: Issue[]): string[] {
  const done = new Set(issues.filter(i => i.status === 'done').map(i => i.key));
  return issues.filter(i => i.parent !== undefined && done.has(i.parent) && i.status !== 'done').map(i => `親が済んで開いた子: ${i.key ?? ''}（親 ${i.parent ?? ''}）  ${i.title ?? ''}`);
}

/** makePair の答え: 対の課題の番号・新しく作ったか・写した行。 */
export interface MadePair {
  key: string
  made: boolean
  /** 対の今の Key（外の課題が移っていれば、移った先）。 */
  counterpart: string
  lines: string[]
}

/**
 * 対を作るか、在る対の番号を引く（CreateIssue の counterpart。同じ Key の対が在れば 409 の番号。送り直しても 2 つできない）。題は外の題の頭の 200 字。
 * 作った後に外の今を写す（SyncCounterpart）。外の課題を読めなければ止める（作らない）。移った Jira の課題は、前の Key の対が在ればそれを今の Key に移す。
 */
export async function makePair(ctx: Ctx, counterpart: string): Promise<MadePair> {
  const read = readExternal(ctx, counterpart);
  if (read.movedTo !== undefined) {
    const old = await findPair(ctx, read.key);
    if (old?.key !== undefined) {
      // 書けなければ対の Key は前のままなので、名簿の行も替えない。
      const moved = await writePair(ctx, old, read);
      const rows = moved.movedTo === undefined ? [] : movedRows(ctx, read.key, moved.movedTo);
      return { key: old.key, made: false, counterpart: moved.movedTo ?? read.key, lines: [...moved.lines, ...rows] };
    }
  }
  const now = read.movedTo ?? read.key;
  const created = await call(ctx, 'CreateIssue', (c, api, o) => c.send(new api.CreateIssueCommand({ title: pairTitle(read.title), counterpart: now, actor: actorOf(ctx.env) }), o).then(
    out => ({ key: out.issue?.key ?? '', made: true }),
    (e: unknown) => {
      const existing = existingPair(e);
      if (existing === undefined) throw e;
      return { key: existing, made: false };
    },
  ), 'counterpart を付けた CreateIssue は打ち直してよい（作れていれば、在る番号が返る）');
  if (!LOCAL_KEY.test(created.key)) throw new TpmError(`local-issues の答えの番号が local-12 の形ではありません（${created.key === '' ? '無い' : created.key}）。roster task list で作れたかを見て、roster ask tpm で知らせてください`);
  const written = await writePair(ctx, { key: created.key, counterpart: now, ...(created.made ? { status: 'todo' } : {}) }, { ...read, key: now, movedTo: undefined });
  // 移った先の Key で対を作った（か在った）時は、前の Key のままの名簿の行を今の Key に替える（後の report end・close の写しが対を引けるように）。
  const moved = read.movedTo === undefined ? [] : [`  ${read.key} は ${read.movedTo} に移った（対は ${read.movedTo} で持つ）`, ...movedRows(ctx, read.key, read.movedTo)];
  return { ...created, counterpart: now, lines: [...written.lines, ...moved] };
}

/** roster task pair の旗。 */
export interface PairOptions {
  /** 対にする在る課題（local-N）。 */
  to?: string
  /** 名簿の Jira・GitHub の課題管理の課題に、全て対を作る。 */
  roster?: boolean
}

/**
 * 対にする（TPM 側だけ。外を読むので Codex CLI の囲いの中では断る）。
 * - `roster task pair <Key> --to local-N`: 在る課題を対にする（PairIssue。ローカルの課題が先の時。題を外の題に替え、子はそのまま）。
 * - `roster task pair --roster`: 名簿の行の課題管理の課題（Jira・GitHub）に、全て対を作る（使い始めの 1 度。今動く共有の課題を画面に載せる）。
 *   部下の TPM メンバーは自分の班の行だけ（inOwnTeam。ほかの班の Key は 1 行で出す）。Director と HUMAN の terminal は、全ての行。
 */
export async function taskPair(ctx: Context, key: string | undefined, options: PairOptions): Promise<string[]> {
  requireTpmSide(ctx, 'roster task pair');
  if (insideJiraFence(ctx.env)) throw new TpmError('Codex CLI の囲いの中では、外の課題を読めないので対にできません（TPM メンバーが打つ）');
  if (options.roster === true) {
    if (key !== undefined || options.to !== undefined) throw new TpmError('--roster には Key と --to を付けません（名簿の課題管理の課題に全て対を作る）');
    const head = await notice(ctx);
    return [...head, ...await pairRoster(ctx)];
  }
  if (key === undefined || options.to === undefined) throw new TpmError('roster task pair <Jira・GitHub の Key> --to <local-N> か、roster task pair --roster で打つ');
  const to = options.to.toLowerCase();
  if (!LOCAL_KEY.test(to)) throw new TpmError(`--to はローカルの課題の Key（local-12 の形）にしてください: ${options.to}`);
  const counterpart = await pairKeyOf(ctx, key);
  const head = await notice(ctx);
  const read = readExternal(ctx, counterpart);
  const now = read.movedTo ?? read.key;
  // 名簿に行が在れば（動いている課題）、続きの【brief】が課題管理の課題を対の Key に替えられるかを、対にする前に確かめる（通らなければ止める）。
  const row = readRole(ctx, to);
  const issue = row === undefined
    ? undefined
    : await trackerIssueOf(ctx, now).catch((e: unknown) => {
        if (!(e instanceof TpmError)) throw e;
        throw new TpmError(`${to} を ${now} の対にしていません（名簿に ${to} の行が在り、続きの【brief】で課題管理の課題を対の Key にできないため）: ${e.message}`);
      });
  const paired = await call(ctx, 'PairIssue', (c, api, o) => c.send(new api.PairIssueCommand({ key: to, counterpart: now, title: read.title.trim(), actor: actorOf(ctx.env) }), o).then(
    out => ({ status: out.issue?.status }),
    (e: unknown) => {
      const existing = existingPair(e);
      if (existing === undefined) throw e;
      return { existing };
    },
  ));
  if ('existing' in paired) throw new TpmError(`${now} の対がもう在るか、${to} がもう別の対を持ちます（local-issues の答えの番号: ${paired.existing}）。roster task show ${paired.existing} で見る`);
  const written = await writePair(ctx, { key: to, counterpart: now, ...(paired.status === undefined ? {} : { status: paired.status }) }, { ...read, key: now, movedTo: undefined });
  return [
    ...head,
    `対にした: ${to} ↔ ${now}  ${pairTitle(read.title)}`,
    ...written.lines,
    ...(row === undefined ? [] : [`動いている課題: 次の続きの【brief】（roster assign ${to} --role ${row.role} --brief <URL>）で、${hintOf(issue ?? now, now, row.externalKey)}`]),
  ];
}

/** task pair --to の後の続きの【brief】で替わる欄（repairLocal と同じ。在る外へ書く名は替えない）。 */
function hintOf(issue: string, counterpart: string, kept: string | undefined): string {
  if (kept !== undefined) return `名簿の課題管理の課題が ${issue} に替わる（外へ書く名 ${kept} は替えない）`;
  return issue === counterpart ? `名簿の課題管理の課題と外へ書く名が ${counterpart} に替わる` : `名簿の課題管理の課題が ${issue}、外へ書く名が ${counterpart} に替わる`;
}

/** 名簿の行の課題管理の課題（Jira・GitHub）に、全て対を作る（在れば番号を出す）。 */
async function pairRoster(ctx: Context): Promise<string[]> {
  const shared = allRoles(ctx).filter(r => !isTpmRole(r.role) && r.issue !== undefined && !isLocalKey(r.issue));
  const own = shared.filter(r => inOwnTeam(ctx, r));
  const issues = [...new Set(own.map(r => r.issue ?? ''))].sort();
  const others = [...new Set(shared.filter(r => !inOwnTeam(ctx, r)).map(r => r.issue ?? ''))].filter(issue => !issues.includes(issue)).sort();
  const lines: string[] = [];
  for (const issue of issues) {
    try {
      const counterpart = await counterpartOf(ctx, issue);
      if (counterpart === undefined) continue;
      const made = await makePair(ctx, counterpart);
      lines.push(made.made ? `対を作った: ${made.key} ↔ ${made.counterpart}` : `対はもう在った: ${made.key} ↔ ${made.counterpart}`, ...made.lines);
    }
    catch (e) {
      if (!(e instanceof TpmError)) throw e;
      lines.push(`対を作れなかった: ${issue}（${e.message}）`);
    }
  }
  if (lines.length === 0) lines.push('名簿の自分の班の行に Jira・GitHub の課題管理の課題は無い');
  if (others.length > 0) lines.push(`ほかの班の行は見ていない: ${others.join('・')}（その班の TPM メンバーが打つ。部下の TPM メンバーは自分の班の行だけ）`);
  return lines;
}
