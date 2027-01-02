// roster castlist …（hook が呼ぶ）と、ほかの命令（guard・hello・close）が castlist に送る物。送る物の形は castlist の Smithy の定義（cli/gen/model/castlist/castlist.smithy。送るのは castlist.ts の registerSession・putRecord）。
// session 1 つが castlist のセッション 1 つ。登録の答え（id と名）は状態の folder の sessions/<session の id>.jsonc に控え、
// 起こし 1 回（$ROSTER_LAUNCH）ごとの session の並びを launches/<起こしの id>.jsonc に控える（/clear と fork の継ぐ線を、前の session から引くため）。
// 出来事・線・model と effort の id は、issuer・session・種類（と、何度も起きる物は番号）で決める。送り直しても同じ id なので、castlist は 2 度足さない
// （castlist の id は issuer をまたいで 1 つなので、issuer の hash を頭に付ける）。
// 番号は、送れた時だけ進める（届かなかった物は、次に同じ id で送り直す）。
// 落ちて終わりを送れなかった session は、hello・roles・assign が居場所の一覧と突き合わせ、推しの幕引き（detail.inferred）を送る（sweep）。
// 居場所の id と一覧は、自分の居場所の口（roster.ts の ownPort）が持つ時だけ使う（今は herdr の口だけ）。
import { basename } from 'node:path';
import { createHash } from 'node:crypto';
import type { Context } from '../context.ts';
import { busyMessage, castlistUrl, downMessage, issuerOf, missingCastlistWarning, modelOf, putRecord, registerSession, requireUp, memberOf, type RecordInput, type Reply } from '../castlist.ts';
import { query } from '../castlist-query.ts';
import { rolloutOf, settingOfFile, type SeenSetting } from '../codex-usage.ts';
import { SHELL_TOOLS, type Verdict } from '../guard.ts';
import { ownPort, type RoleRecord } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { envOf } from '../env.ts';
import type { Cli } from '../protocol.ts';
import { currentSession, sessionRef, sessionType, SESSION_ENV } from '../session.ts';
import { pushOnEnd } from './usage.ts';
import { detachChild, reserveCompaction, type Detach } from './compacted.ts';

/** 控えた session 1 つ（`sessions/<session の id>.jsonc`）。 */
export interface SessionRecord {
  session: string
  /** この会話を動かす AI の CLI（登録した時に控える。無い控えは、Claude Code だけだったバージョンの物で、Claude Code）。 */
  cli?: Cli
  /** castlist の本当の id と名。 */
  id: string
  name: string
  launch?: string
  /** castlist で今居ることになっているか（登場の類を送ったら true、退場の類を送ったら false）。 */
  present: boolean
  /** 何度も起きる出来事の、送れた数（id の番号）。 */
  seq: Record<string, number>
  /** 最後に送った、見た model と effort。 */
  observed?: { model: string, effort: string }
  /** model を読めなかったことを送ったか（session に 1 度だけ送る）。 */
  modelUnreadable?: boolean
  /** Codex CLI: 会話の記録の最後の turn の初めの行が、hook の入力の turn と違った時の、hook の入力の turn の id（同じ turn でもう 1 度違えば、model 不明を送る）。 */
  staleTurn?: string
  /** 登録した時の居場所（口の identity。ref は道具の起こし直しで替わり、uuid は復元で残る）。kind の無い控えは、外した道具（cmux）の口だけだったバージョンの物で、突き合わせでは見ない。 */
  workspace?: { kind?: string, ref?: string, uuid?: string }
  /** 推しの幕引き（roster が、落ちたと推して送った幕引き）で居ないにした。guard が、その session の Bash で再登場を送る印。 */
  endedBy?: 'inferred'
  /** 写し（Claude Code の session の記録。Codex CLI の会話では、会話の記録（rollout））の path。その session の hook の入力から控える。TPM メンバーの側の、トークンの数の取り込みが読む。 */
  transcript?: string
}

/** 起こし 1 回の控え（`launches/<起こしの id>.jsonc`）。 */
interface LaunchRecord {
  /** この起こしの session（現れた順）。 */
  sessions: string[]
  /** 頼んだ model と effort を、もう送ったか（起こしたばかりの印は、初めの 1 度だけ使う）。 */
  requested?: boolean
}

/** 登録のきっかけ。startup・resume・clear・compact・fork は SessionStart の source。guard と hello は、控えが無い session（か、推しの幕引きで居ないにした session）を、その命令が登録した時。 */
type Source = 'startup' | 'resume' | 'clear' | 'compact' | 'fork' | 'guard' | 'hello';
const SOURCES: Source[] = ['startup', 'resume', 'clear', 'compact', 'fork'];

/** 送った結果。 */
type Sent = 'ok' | 'down' | 'busy';

/** 状態の folder の file の名にしてよい字にする。 */
const safe = (id: string): string => id.replaceAll(/[^A-Za-z0-9._-]/g, '_');
const sessionFile = (sid: string): string => `sessions/${safe(sid)}.jsonc`;
const launchFile = (launch: string): string => `launches/${safe(launch)}.jsonc`;

/** 控えた session。無ければ undefined。 */
export const readSession = (ctx: Context, sid: string): SessionRecord | undefined => ctx.state.read<SessionRecord>(sessionFile(sid));

/** 起こし 1 回（名簿の行の launch）の、いちばん新しい session の控え（/clear の後は、後の session）。控えが無ければ undefined。 */
export function lastSessionOf(ctx: Context, launch: string): SessionRecord | undefined {
  const sid = ctx.state.read<LaunchRecord>(launchFile(launch))?.sessions.at(-1);
  return sid === undefined ? undefined : readSession(ctx, sid);
}

/** hook の標準入力（JSON の物）。読めなければ空。 */
function hookInput(stdin: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(stdin) as unknown;
    return typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {};
  }
  catch {
    return {};
  }
}

const text = (value: unknown): string | undefined => typeof value === 'string' && value !== '' ? value : undefined;

/** 答えを、送った結果にする。断られた物（422 など）は、castlist は起きているので止めず、stderr に書いて進む。同じ id で違う本文（409）は、もう在るので済んだとみなす。 */
function settle(reply: Reply, what: string): Sent {
  if (reply.kind === 'down' || reply.kind === 'busy') return reply.kind;
  if (reply.kind === 'refused' && reply.code !== 409) process.stderr.write(`roster castlist: ${what} を castlist が断りました（${reply.code}: ${reply.error}）\n`);
  return 'ok';
}

/** 控えた session を指す、鍵の付随する id（`claude.session:<id>`・`codex.session:<id>`）。 */
const refOf = (record: Pick<SessionRecord, 'session' | 'cli'>): string => sessionRef({ cli: record.cli ?? 'claude', id: record.session });

/**
 * session を動かす CLI。控えが在ればその物。無ければ、命令を打った会話（環境変数）がその session なら、その CLI。
 * どちらでもなければ Claude Code（Claude Code の hook は、入力の session_id だけで来る。Codex CLI の hook には会話の id の変数が渡らないので、Codex CLI の hook は命令の `--cli codex` で名指す。enter の named）。
 */
function cliOf(ctx: Context, sid: string, had: SessionRecord | undefined): Cli {
  if (had?.cli !== undefined) return had.cli;
  const current = currentSession(ctx.env);
  return current?.id === sid ? current.cli : 'claude';
}

/** 出来事（e）・線（l）・model と effort（t）の id: `<頭>-<issuer の hash>-<session>-<種類>[-<番号>]`。 */
function idOf(ctx: Context, head: 'e' | 'l' | 't', sid: string, rest: string): string {
  return `${head}-${createHash('sha256').update(issuerOf(ctx)).digest('hex').slice(0, 8)}-${sid}-${rest}`;
}

/** 出来事・線・model と effort を、決めた id で送る。 */
async function put<K extends keyof RecordInput>(ctx: Context, url: string, kind: K, id: string, body: RecordInput[K]): Promise<Sent> {
  return settle(await putRecord(ctx, url, kind, id, body), `${kind}/${id}`);
}

/** 出来事を送る。seq なら、送れた数の次の番号を id に付け、送れたら数を進める。 */
async function event(ctx: Context, url: string, record: SessionRecord, type: string, detail: Record<string, unknown>, seq = false): Promise<Sent> {
  const n = (record.seq[type] ?? 0) + 1;
  const sent = await put(ctx, url, 'events', idOf(ctx, 'e', record.session, `${type}${seq ? `-${n}` : ''}`), { by: refOf(record), type, detail });
  if (sent !== 'ok') return sent;
  if (seq) record.seq[type] = n;
  if (['entered', 'reentered', 'forked'].includes(type)) {
    record.present = true;
    delete record.endedBy;
  }
  if (['cleared', 'exited', 'closed'].includes(type)) {
    record.present = false;
    if (detail.inferred === true) record.endedBy = 'inferred';
    else delete record.endedBy;
  }
  ctx.state.write(sessionFile(record.session), record);
  return 'ok';
}

/**
 * session を登録し（鍵は session。何度登録しても同じセッション）、きっかけの出来事と線を送る。控えには、その時の居場所（自分の居場所の口の identity）も書く。
 * revive なら、推しの幕引きで居ないにした session を、今の居場所で登録し直して、番号つきの再登場（source は guard）だけを送る（線は送らない）。
 * 頼んだ model と effort（$ROSTER_LAUNCH_MODEL・$ROSTER_LAUNCH_EFFORT）は、roster が起こしたばかりの process（$ROSTER_LAUNCH_FRESH）の初めの登録でだけ送る
 * （/clear の後の session は同じ環境変数を持つが、その後に /model で替えたかもしれないので送らない）。
 */
async function enter(ctx: Context, url: string, sid: string, source: Source, revive = false, transcript?: string, named?: Cli, detach: Detach = detachChild): Promise<Sent> {
  const launch = text(envOf(ctx.env, 'LAUNCH'));
  const launched = launch === undefined ? { sessions: [] } : ctx.state.read<LaunchRecord>(launchFile(launch)) ?? { sessions: [] };
  const model = text(envOf(ctx.env, 'LAUNCH_MODEL'));
  const effort = text(envOf(ctx.env, 'LAUNCH_EFFORT'));
  const fresh = ['startup', 'resume', 'guard', 'hello'].includes(source) && envOf(ctx.env, 'LAUNCH_FRESH') === '1' && launched.requested !== true && model !== undefined && effort !== undefined;
  const member = memberOf(ctx);
  const { kind, ref, uuid } = ownPort(ctx)?.runtime.identity?.(ctx.env) ?? {};
  // 自動の圧縮の窓（Claude Code の $CLAUDE_CODE_AUTO_COMPACT_WINDOW）。在る時だけ、ラベルに残す（圧縮の出来事を読む時の、窓の大きさ）。
  const compactWindow = text(ctx.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);
  // Code Mode（$CLAUDE_CODE_EXPERIMENTAL_CODE_MODE。roster assign --code-mode のメンバーにだけ roster run-role が 1 を渡す）。いつも on か off を残す
  // （heptascope で Code Mode のメンバーとほかのメンバーを比べる時、印の無い（無し）は、このバージョンより前に起こしたセッションだけになる。AI-60）。
  const codeMode = ctx.env.CLAUDE_CODE_EXPERIMENTAL_CODE_MODE === '1' ? 'on' : 'off';
  const had = readSession(ctx, sid);
  const cli = named ?? cliOf(ctx, sid, had);
  const reply = await registerSession(ctx, url, {
    kind: 'ai',
    namePrefix: member.prefix,
    labels: {
      'tpm.project': ctx.project,
      // 組織（状態の folder の名）。組織の中の班をまたいで引く時に使う（Director の時系列など。t-wr54）。
      'tpm.org': basename(ctx.state.dir),
      ...(launch === undefined ? {} : { 'tpm.launch': launch }),
      ...(member.key === undefined ? {} : { 'tpm.key': member.key }),
      // Staff Engineer メンバーと、Tech Lead メンバーが起こした repo のメンバーは、親の課題の Key でも引けるようにする（tpm.key はメンバーを 1 人に決める名簿の Key）。
      ...(member.subject === undefined ? {} : { 'tpm.subject': member.subject }),
      'tpm.role': member.role,
      // 名簿の行の boss（送りの上。画面の lightboard が、組織の上下を描くのに使う。t-rjfm）。行が無い・boss の無い前のバージョンの行には付けない。
      ...(member.boss === undefined ? {} : { 'tpm.boss': member.boss }),
      ...(compactWindow === undefined ? {} : { 'tpm.compact-window': compactWindow }),
      'tpm.code-mode': codeMode,
    },
    bindings: [
      { type: sessionType(cli), value: sid },
      ...(ref === undefined ? [] : [{ type: `${kind}.ref`, value: ref }]),
      ...(uuid === undefined ? [] : [{ type: `${kind}.uuid`, value: uuid }]),
    ],
    ...(fresh ? { settings: { model, effort } } : {}),
    cli,
    // 外へ書く名（castlist 7.3.0 の欄。名簿の Key と別に、branch の頭の Key で使用量と変更を結ぶため。t-ga44）。
    ...(member.externalKey === undefined ? {} : { externalKey: member.externalKey }),
  });
  if (reply.kind === 'down' || reply.kind === 'busy') return reply.kind;
  if (reply.kind === 'refused') {
    settle(reply, `session ${sid} の登録`);
    return 'ok';
  }
  const session = reply.body as { id?: unknown, name?: unknown };
  const workspace = ref === undefined && uuid === undefined ? had?.workspace : { kind, ...(ref === undefined ? {} : { ref }), ...(uuid === undefined ? {} : { uuid }) };
  const record: SessionRecord = { ...had, session: sid, ...(cli === 'claude' ? {} : { cli }), id: String(session.id), name: String(session.name), ...(launch === undefined ? {} : { launch }), present: had?.present ?? false, seq: had?.seq ?? {}, ...(workspace === undefined ? {} : { workspace }), ...(transcript === undefined ? {} : { transcript }) };
  ctx.state.write(sessionFile(sid), record);
  if (revive) return await event(ctx, url, record, 'reentered', { source }, true);
  const previous = launched.sessions.filter(s => s !== sid).at(-1);
  if (launch !== undefined) {
    ctx.state.write(launchFile(launch), {
      sessions: launched.sessions.includes(sid) ? launched.sessions : [...launched.sessions, sid],
      ...(fresh || launched.requested === true ? { requested: true } : {}),
    } satisfies LaunchRecord);
  }
  const sent = await sourceEvent(ctx, url, record, source, transcript, detach);
  if (sent !== 'ok') return sent;
  const by = text(envOf(ctx.env, 'LAUNCHED_BY'));
  if (['startup', 'resume', 'guard', 'hello'].includes(source) && previous === undefined && by !== undefined) {
    return await put(ctx, url, 'links', idOf(ctx, 'l', sid, 'launched'), { type: 'launched', from: by, to: refOf(record) });
  }
  if ((source === 'clear' || source === 'fork') && previous !== undefined) {
    return await put(ctx, url, 'links', idOf(ctx, 'l', sid, 'continued'), { type: 'continued', from: refOf(readSession(ctx, previous) ?? { session: previous, cli }), to: refOf(record) });
  }
  return 'ok';
}

/**
 * きっかけの出来事: 起こした・/clear・fork は 1 度きり（決まった id）、続きから開いた・要約したは何度も起きる（番号つき）。
 * 要約（圧縮）は、Claude Code の session なら、ここでは送らない: 圧縮の印は hook が返った後に写しへ書かれるので、番号を取って控えを書き、
 * 子に印を待って送らせる（commands/compacted.ts）。番号は hook の中で進める（子は session の控えを書かない）。
 * Codex CLI の会話の記録は形が違うので読まず、その場で空の detail を送る。
 */
async function sourceEvent(ctx: Context, url: string, record: SessionRecord, source: Source, transcript: string | undefined, detach: Detach): Promise<Sent> {
  switch (source) {
    case 'startup': return event(ctx, url, record, 'entered', {});
    case 'clear': case 'guard': case 'hello': return event(ctx, url, record, 'entered', { source });
    case 'fork': return event(ctx, url, record, 'forked', {});
    case 'resume': return event(ctx, url, record, 'reentered', {}, true);
    case 'compact': {
      if (record.cli === 'codex') return event(ctx, url, record, 'compacted', {}, true);
      const n = (record.seq.compacted ?? 0) + 1;
      record.seq.compacted = n;
      ctx.state.write(sessionFile(record.session), record);
      const path = transcript ?? record.transcript;
      reserveCompaction(ctx, { id: idOf(ctx, 'e', record.session, `compacted-${n}`), by: refOf(record), session: record.session, n, ...(path === undefined ? {} : { transcript: path }) }, detach);
      return 'ok';
    }
  }
}

/** hook の中の誤りは、Claude Code を止めないように stderr に書くだけにする。 */
async function quietly(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  }
  catch (e) {
    process.stderr.write(`roster castlist ${name}: ${(e as Error).message}\n`);
  }
}

/**
 * SessionStart の hook（`roster castlist session-start`）。session を登録し、source ごとの出来事と線を送る。
 * castlist が止まっていれば何もせずに終わる（hook で Claude Code を止めない。登録まで、guard が shell の命令（Bash・Monitor）を止める）。
 */
export async function sessionStart(ctx: Context, stdin: string, cli?: Cli, detach: Detach = detachChild): Promise<void> {
  await quietly('session-start', async () => {
    const url = castlistUrl(ctx);
    if (url === undefined) return;
    const input = hookInput(stdin);
    const sid = text(input.session_id);
    if (sid === undefined) return;
    const source = SOURCES.find(s => s === input.source) ?? 'startup';
    // Codex CLI の会話の記録（rollout）の path も控える（トークンの数の取り込みが、Codex の読み手で読む）。形が違うので、圧縮の出来事は rollout から読まない。始まりの hook では model も読まない（guard が、今の turn の初めの行から読む）。
    await enter(ctx, url, sid, source, false, text(input.transcript_path), cli, detach);
  });
}

/** SessionEnd の hook（`roster castlist session-end`）。/clear は交代、ほかは退場（訳は detail.reason）。続けて、その session のトークンの数を castlist へ取り込む。 */
export async function sessionEnd(ctx: Context, stdin: string): Promise<void> {
  await quietly('session-end', async () => {
    const url = castlistUrl(ctx);
    if (url === undefined) return;
    const input = hookInput(stdin);
    const sid = text(input.session_id);
    const record = sid === undefined ? undefined : readSession(ctx, sid);
    if (record === undefined) return;
    const reason = text(input.reason) ?? 'other';
    await event(ctx, url, record, reason === 'clear' ? 'cleared' : 'exited', { reason }, true);
    // セッションが終わる時に、トークンの数を取り込む（誤りでも止めない）。写しの path が控えに無ければ、hook の入力から控える。
    // Codex CLI のセッションも同じ（会話の記録は Codex の読み手で読む）。Codex CLI は、この hook を 3 秒で切る。切れて送れなかった分は、TPM メンバーの側の片付けが送る。
    const transcript = text(input.transcript_path);
    if (transcript !== undefined && record.transcript === undefined) ctx.state.write(sessionFile(record.session), { ...readSession(ctx, record.session) ?? record, transcript });
    await pushOnEnd(ctx, record.session);
  });
}

/** guard が castlist のために止める時の文。 */
function stop(ctx: Context, url: string, sent: Exclude<Sent, 'ok'>, tool: string): Verdict {
  const done = `castlist に送れないので、${tool} を止めました。`;
  return { allow: false, reason: sent === 'busy' ? busyMessage(url, done) : downMessage(ctx, url, done, ['この 1 行を HUMAN に渡し、起きたら打ち直してください。']) };
}

/** Claude Code の hook の入力から見た model と effort: model は写しの最後の行から（modelOf）、effort は入力の `effort.level`。effort が無ければ、まだ（none）。 */
function seenOf(input: Record<string, unknown>): SeenSetting {
  const seen = modelOf(input.transcript_path);
  const effort = text((input.effort as { level?: unknown } | undefined)?.level);
  if (seen.kind !== 'found') return seen;
  return effort === undefined ? { kind: 'none' } : { kind: 'found', model: seen.model, effort };
}

/**
 * guard（PreToolUse の shell の命令を動かす道具。SHELL_TOOLS: Bash・Monitor）の castlist の分。Monitor も Bash と同じに見る（t-xdmv）。控えが無い session は先に登録する。
 * 登録した session は、hook の入力の effort と、写しの最後の model を見て、前に送った物と違えば「見た」として送る。model を読めなければ session に 1 度だけ model 不明を送る（止めない）。
 * Codex CLI の session は、hook の入力に effort が無いので、会話の記録（rollout）の今の turn の初めの行から model と effort を読む（codex-usage.ts の settingOfFile。AI-82）。
 * その行は turn の初めの命令の前に書かれるので、同じ turn の 2 度目の命令でも行の turn の id が合わなければ、id の作りが変わったとみなして model 不明（`turn-mismatch`）を送る。
 * 送る物があるのに castlist が止まっていれば止める（送る物が無ければ、castlist に聞かない）。
 */
export async function castlistGuard(ctx: Context, stdin: string, cli?: Cli): Promise<Verdict> {
  const url = castlistUrl(ctx);
  if (url === undefined) return { allow: true };
  const input = hookInput(stdin);
  const sid = text(input.session_id);
  const tool = (SHELL_TOOLS as readonly string[]).find(t => t === input.tool_name);
  if (tool === undefined || sid === undefined) return { allow: true };
  const had = readSession(ctx, sid);
  // 控えが無ければ登録する。推しの幕引きで居ないにした session が命令を打てば、生きていたので、今の居場所で登録し直して再登場を送る。
  if (had === undefined || (had.present === false && had.endedBy === 'inferred')) {
    const sent = await enter(ctx, url, sid, 'guard', had !== undefined, undefined, cli);
    if (sent !== 'ok') return stop(ctx, url, sent, tool);
  }
  const record = readSession(ctx, sid);
  if (record === undefined) return { allow: true };
  // 写しの path を控える（前のバージョンで始まったセッションは、SessionStart で控えていない。TPM メンバーの側の取り込みが読む）。Codex CLI では、会話の記録（rollout）の path。
  const codex = (cli ?? record.cli) === 'codex';
  const transcript = codex ? rolloutOf(ctx.env, input, record.transcript) : text(input.transcript_path);
  if (transcript !== undefined && record.transcript !== transcript) {
    record.transcript = transcript;
    ctx.state.write(sessionFile(sid), record);
  }
  const turn = text(input.turn_id);
  let seen = codex ? settingOfFile(transcript, turn) : seenOf(input);
  if (seen.kind === 'none' && seen.stale === true && turn !== undefined) {
    if (record.staleTurn === turn) seen = { kind: 'unreadable', reason: 'turn-mismatch' };
    else {
      record.staleTurn = turn;
      ctx.state.write(sessionFile(sid), record);
    }
  }
  if (seen.kind === 'unreadable' && record.modelUnreadable !== true) {
    const sent = await event(ctx, url, record, 'model_unreadable', { reason: seen.reason });
    if (sent !== 'ok') return stop(ctx, url, sent, tool);
    record.modelUnreadable = true;
    ctx.state.write(sessionFile(sid), record);
  }
  if (seen.kind !== 'found') return { allow: true };
  const { model, effort } = seen;
  if (record.observed?.model === model && record.observed.effort === effort) return { allow: true };
  const n = (record.seq.observed ?? 0) + 1;
  const sent = await put(ctx, url, 'settings', idOf(ctx, 't', sid, `observed-${n}`), { by: refOf(record), model, effort, source: 'observed' });
  if (sent !== 'ok') return stop(ctx, url, sent, tool);
  record.seq.observed = n;
  record.observed = { model, effort };
  ctx.state.write(sessionFile(sid), record);
  return { allow: true };
}

/**
 * roster hello の castlist の分: 名乗り（reported_in）を送り、`セッション: <名>` の行を返す。控えが無い session は先に登録する。
 * castlist が止まっていれば、名乗らずに止まる。
 */
async function reportIn(ctx: Context, url: string, sid: string): Promise<string[]> {
  const done = '名乗っていません。';
  const fail = (sent: Exclude<Sent, 'ok'>): TpmError => new TpmError(sent === 'busy' ? busyMessage(url, done) : downMessage(ctx, url, done));
  const had = readSession(ctx, sid);
  // 控えが無ければ登録する。推しの幕引きで居ないにした session なら、名乗りの前に今の居場所で登録し直して再登場を送る（guard と同じ）。
  if (had === undefined || (had.present === false && had.endedBy === 'inferred')) {
    const sent = await enter(ctx, url, sid, 'hello', had !== undefined);
    if (sent !== 'ok') throw fail(sent);
  }
  const record = readSession(ctx, sid);
  if (record === undefined) return ['セッション: わからない（castlist が登録を断った。stderr を見る）'];
  const sent = await event(ctx, url, record, 'reported_in', {}, true);
  if (sent !== 'ok') throw fail(sent);
  return [`セッション: ${record.name}`];
}

/**
 * roster hello（TPM メンバー・メンバー・Auditor）の castlist の分: 起きているかを見て（時計がずれていれば 1 行足す）、名乗りを送る。
 * 設定が無ければ、castlist には送らず、警告の枠（missingCastlistWarning）を返す（名乗りの頭に出る）。
 * 会話の id（Claude Code は $CLAUDE_CODE_SESSION_ID、Codex CLI は $CODEX_THREAD_ID）が無ければ、どのセッションかわからないので、castlist に聞かずに 1 行だけ返す。
 */
export async function castlistHello(ctx: Context): Promise<string[]> {
  const url = castlistUrl(ctx);
  if (url === undefined) return missingCastlistWarning(ctx);
  const sid = currentSession(ctx.env)?.id;
  if (sid === undefined) return [`セッション: わからない（$${SESSION_ENV.claude} も $${SESSION_ENV.codex} も無い。castlist には送っていない）`];
  const skew = await requireUp(ctx, '名乗っていません。');
  return [...await reportIn(ctx, url, sid), ...skew];
}

/** roster close の castlist の分: そのメンバーの起こしのセッションのうち、まだ居る物に幕引き（closed）を送る。送れなければ 1 行を返す（閉じるのは止めない）。 */
export async function closeLaunch(ctx: Context, role: RoleRecord): Promise<string[]> {
  const url = castlistUrl(ctx);
  if (url === undefined || role.launch === undefined) return [];
  const launched = ctx.state.read<LaunchRecord>(launchFile(role.launch));
  const present = (launched?.sessions ?? []).map(sid => readSession(ctx, sid)).filter(r => r?.present === true);
  const failed: (SessionRecord | undefined)[] = [];
  for (const record of present) {
    if (record !== undefined && await event(ctx, url, record, 'closed', {}) !== 'ok') failed.push(record);
  }
  return failed.length === 0 ? [] : [`castlist（${url}）に幕引きを送れませんでした（${failed.map(r => r?.name).join('・')}）。castlist が起きてから送る道は無いので、台帳に要るなら roster report incident で挙げる`];
}

/** 1 つの命令の中で、突き合わせを 1 度だけにする（roster hello は名簿も出すので、2 度呼ばれる）。 */
const swept = new WeakSet<Context>();

/** 居場所の組。 */
type Place = { ref: string, uuid: string };
const isPlace = (w: SessionRecord['workspace']): w is Place => w?.ref !== undefined && w.uuid !== undefined;

/**
 * 控えの居場所。組（ref と uuid）が揃っていなければ castlist のセッションの付随する id（種類ごとに最新）から引き、読み直した控えに居場所だけを足して書く
 * （引く間に、その session の hook が控えを書いても消さない）。引けなければ undefined、castlist が止まっている・混んでいれば、その印。
 */
async function placeOf(ctx: Context, url: string, record: SessionRecord, kind: string): Promise<Place | undefined | Exclude<Sent, 'ok'>> {
  if (isPlace(record.workspace)) return record.workspace;
  const reply = await query(ctx, url, { op: 'GetSession', id: record.id });
  if (reply.kind === 'down' || reply.kind === 'busy') return reply.kind;
  if (reply.kind !== 'ok') return undefined;
  const bindings = (reply.body as { current_bindings?: { type?: unknown, value?: unknown }[] }).current_bindings ?? [];
  const value = (type: string): string | undefined => text(bindings.find(b => b.type === type)?.value);
  const workspace = { kind, ref: value(`${kind}.ref`), uuid: value(`${kind}.uuid`) };
  if (!isPlace(workspace)) return undefined;
  const fresh = readSession(ctx, record.session);
  if (fresh !== undefined) ctx.state.write(sessionFile(record.session), { ...fresh, workspace });
  return workspace;
}

/**
 * 落ちた session の突き合わせ（roster hello・roles・assign が呼ぶ）。自分の居場所の口が、居場所の id と一覧（uuid → ref）を持つ時だけ動く（今は herdr の口）。
 * 一覧と、控えで「居る」ままの session（同じ種類の居場所に登録した物だけ。別の道具の居場所は、この一覧に載らないので見ない）を突き合わせ、
 * 次のどちらかなら推しの幕引き（closed。detail は inferred: true と訳）を番号つきの id で送り、控えを居ないにする。送った session の名の行を返す。
 * - workspace_gone: 居場所の uuid が一覧に無い。
 * - superseded: uuid は残り ref が替わった（道具が起こし直され、居場所を復元した）うえ、今の組（uuid と今の ref）に別の session が登録した
 *   （今の ref は起こし直しの後に振られたので、その session は後から来た）。ref が替わっただけでは送らない（道具が session を続けることがある）。
 *   自分の組（uuid も ref も同じ）に居るほかの session も superseded（1 つの居場所で動く AI の CLI（Claude Code か Codex CLI）は一時に 1 つで、自分が今そこに居るので、後から来たのは自分。
 *   道具が起こし直しの後に居場所を同じ uuid と ref で戻した時。/clear の前の session は cleared で先に居ないになる）。自分と関わらない組に 2 つ居る時は、後先を決められないので送らない。
 * 自分の session は見ない。自分の session の id が無い（roster の起こした session の外で打った）・一覧が引けない・自分の組が一覧に無い（一覧を信じられない）時は、
 * 何もしない。castlist が止まっている・混んでいれば、そこでやめる。送れなくても命令は止めず、送れなかった session を 1 行で出す。
 */
export async function sweep(ctx: Context): Promise<string[]> {
  const url = castlistUrl(ctx);
  const runtime = url === undefined || swept.has(ctx) ? undefined : ownPort(ctx)?.runtime;
  if (url === undefined || runtime?.workspacesById === undefined || runtime.identity === undefined) return [];
  swept.add(ctx);
  let workspaces: Map<string, { address: string }>;
  try {
    workspaces = runtime.workspacesById();
  }
  catch {
    return [];
  }
  const mine = currentSession(ctx.env)?.id;
  const { kind, ref, uuid } = runtime.identity(ctx.env);
  if (mine === undefined || ref === undefined || uuid === undefined || workspaces.get(uuid)?.address !== ref) return [];
  const records = ctx.state.list('sessions')
    .map(name => ctx.state.read<SessionRecord>(`sessions/${name}.jsonc`))
    .filter((r): r is SessionRecord => r !== undefined && r.session !== mine && r.workspace?.kind === kind);
  const stopped = (): string[] => [`castlist（${url}）が応えないので、落ちた session の突き合わせをやめました（次の roster roles などで、また見ます）`];
  const places = new Map<string, Place | undefined>();
  for (const r of records.filter(r => r.present)) {
    const p = await placeOf(ctx, url, r, kind);
    if (p === 'down' || p === 'busy') return stopped();
    places.set(r.session, p);
  }
  // 組ごとの、登録した session（自分も）。
  const at = (p: Place): string => `${p.uuid} ${p.ref}`;
  const byWorkspace = new Map<string, string[]>([[at({ ref, uuid }), [mine]]]);
  for (const r of records) {
    const p = places.get(r.session) ?? r.workspace;
    if (isPlace(p)) byWorkspace.set(at(p), [...byWorkspace.get(at(p)) ?? [], r.session]);
  }
  const closed: string[] = [];
  const failed: string[] = [];
  for (const r of records.filter(r => r.present)) {
    const p = places.get(r.session);
    // 一覧の見る範囲の外の居場所（herdr の、ほかの core の terminal）は、消えたと決めない。
    if (p === undefined || runtime.sees?.(p.uuid) === false) continue;
    const now = workspaces.get(p.uuid)?.address;
    // 自分の組に居るほかの session は、落ちている（1 つの居場所で動く AI の CLI（Claude Code か Codex CLI）は一時に 1 つで、自分が今そこに居る。/clear の前の session は cleared で先に居ないになる）。
    const mineToo = at(p) === at({ ref, uuid });
    const reason = now === undefined
      ? 'workspace_gone'
      : mineToo || (now !== p.ref && (byWorkspace.get(at({ uuid: p.uuid, ref: now })) ?? []).some(s => s !== r.session)) ? 'superseded' : undefined;
    if (reason === undefined) continue;
    // 送る直前に読み直す（その session の guard と書き合わないため）。
    const fresh = readSession(ctx, r.session);
    if (fresh?.present !== true) continue;
    const sent = await event(ctx, url, fresh, 'closed', { inferred: true, reason }, true);
    if (sent === 'ok') closed.push(`${fresh.name}（${reason === 'workspace_gone' ? '居場所が消えた' : '居場所に後から別の session が入った'}）`);
    else {
      failed.push(fresh.name);
      break;
    }
  }
  return [
    ...(closed.length === 0 ? [] : [`castlist: 落ちたと推して幕引きを送った: ${closed.join('・')}`]),
    ...(failed.length === 0 ? [] : [`castlist（${url}）に、落ちたと推した幕引きを送れませんでした（${failed.join('・')}）。castlist が応えないので、残りもやめました（次の roster roles などで、また見ます）`]),
  ];
}
