// roster mail …: メッセージを NATS JetStream で渡す hook の命令（どのメンバーにも、guard.ts の guardSettings が付ける）。
// どれも hook の入力（stdin の JSON）を読み、Claude Code の作業を誤りで止めない（program.ts が、どの誤りでも exit 0 にする）。
// メンバーが中で起こした subagent（入力に agent_id がある）の中では、何もしない。
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Context } from '../context.ts';
import { sendsMessage, type Verdict } from '../guard.ts';
import { allClaims, claimNamed, claudePid, deliveredKey, deliveredLines, effective, ENDED_FILE, endedLines, recipientName, removeClaim as dropClaim, type EndedHow, type EndedLine, guardedKeys, markGuarded, gateFile, lineCount, markEnded, noticedFile, ownName, readClaim, recordDelivered, removeClaim, stopWaiter, waiterFile, writeClaim, errorDue, logWaiter, mailSeen, type MailSeen, WAITER_WHYS, type WaiterWhy, type DeliveredWhen, type GateMark, type WaiterMark } from '../mail.ts';
import { MAILROOM_LIMITS, type Beacon, type Mailroom, type Recipient, type Stored, type TakeLimit, type Taken } from '../mailroom/types.ts';
import { allRoles, requireTpmSide, type RoleRecord } from '../roster.ts';
import { envOf } from '../env.ts';
import { partyOf, selfParty, type Party } from '../party.ts';
import { copyMessageRecord, MESSAGE_RECORD_FAILURES_FILE, OLD_MESSAGE_RECORD_FAILURES_FILE, recopyMessageRecord, recopyNow, type MessageProgress, type MessageRecordNote } from './message-record.ts';
import { GONE_WAITER_TAG, sendFoundIncident, SENT_LABEL, type Sent } from './messages.ts';
import { runCodex } from '../codex.ts';
import { recordInputTime } from './input-time.ts';
import { addIncident, ledgerBlocked, writeIncident } from '../incidents.ts';
import { sentLog } from '../renamed.ts';
import { relayedAt } from './route.ts';
import { keyOf } from '../self.ts';
import { TpmError } from '../skill-sets.ts';
import { State } from '../state.ts';
import { staleMail } from './stale-mail.ts';

/** hook の入力（stdin の JSON）のうち、読む欄。 */
export interface HookInput {
  session_id?: string
  /** 会話の記録（JSONL）の path。 */
  transcript_path?: string
  /** subagent の中で動いた hook にだけ在る。 */
  agent_id?: string
  /** hook の event の名（`PostToolUse`・`PostToolUseFailure` など）。 */
  hook_event_name?: string
  /** 道具の hook にだけ在る: 道具の呼び出しの id（`toolu_…`）。 */
  tool_use_id?: string
  /** 人の入力の hook（UserPromptSubmit）にだけ在る: 入力の字。待つ者が起こした字（asyncRewake）でも、この hook が動く。 */
  prompt?: string
}

/** hook の入力を読む。JSON として読めなければ、欄の無い入力として扱う（hook は止めない）。 */
export function hookInput(stdin: string): HookInput {
  try {
    const input = JSON.parse(stdin) as unknown;
    return typeof input === 'object' && input !== null ? input : {};
  }
  catch {
    return {};
  }
}

/**
 * 名乗る（SessionStart の hook）: この session が「渡す hook を持つ」と、状態の folder に書く。
 * 送り手は、名乗りに依らず配りの口に置く。名乗りが効いている session では、送る前の検査が本文を出さずに hook に渡させ、待つ命令が動く。
 * Claude Code の pid（mail.ts の claudePid）か、その始まった時刻が分からなければ、名乗らない（前の名乗りも消す。
 * 自分宛ては配りの口に残り、送る前の検査と roster inbox が、命令の結果に本文を出す）。
 * keep（手を止めた時の hook。--keep）: 効いている名乗りがあれば何もしない。無い・効かない時だけ書き直し、書き直した事を待つ者の記録に残す。
 * pid か始まりを取れない時は、前の名乗りを消さず、取れなかった事を記録に残す（手を止めるたびに ps が 1 度落ちるだけで、効く名乗りを消さないため。t-6294）。
 */
export function mailClaim(ctx: Context, stdin: string, options: { keep?: boolean } = {}): void {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return;
  const name = ownName(ctx);
  if (name === undefined) {
    if (options.keep === true) logWaiter(ctx, { why: 'no-name', ...sessionOf(input) });
    return;
  }
  if (options.keep === true && claimNamed(ctx, name) !== undefined) return;
  const found = claudePid(ctx.env, ctx.procs);
  const started = found === undefined ? undefined : ctx.procs.startedAt(found.pid);
  if (found === undefined || started === undefined) {
    if (options.keep === true) logWaiter(ctx, { to: name, why: 'claim-no-pid', ...sessionOf(input) });
    else removeClaim(ctx, name);
    return;
  }
  writeClaim(ctx, { name, party: selfParty(ctx.env), ...(input.session_id === undefined ? {} : { session: input.session_id }), pid: found.pid, started, from: found.from, at: ctx.now().toISOString() });
  if (options.keep === true) logWaiter(ctx, { to: name, why: 'claim-rewritten', ...sessionOf(input) });
}

/** 待つ者の記録に添える session の欄（hook の入力に在る時だけ）。 */
const sessionOf = (input: HookInput): { session?: string } => input.session_id === undefined ? {} : { session: input.session_id };

/**
 * 名乗りを外す（SessionEnd の hook）。待つ命令も止める。
 * 消すのは、終わる session が書いた名乗りだけ（/clear では、次の session の名乗りが先に書かれていても消さない）。
 */
export function mailRelease(ctx: Context, stdin: string): void {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return;
  const name = ownName(ctx);
  if (name === undefined) return;
  const claim = readClaim(ctx, name);
  if (claim !== undefined && input.session_id !== undefined && claim.session !== undefined && claim.session !== input.session_id) return;
  removeClaim(ctx, name);
  stopWaiter(ctx, name);
  ctx.state.remove(waiterFile(name));
}

// ---- 渡す ----

/** hook が 1 度に取り置く量（20 通・本文を合わせて 9,000 字まで）。 */
const TAKE: TakeLimit = { max: 20, chars: 9000 };
/** 頭の 1 通だけを取り置く量（渡し直しの物かを見てから、後ろを取る）。 */
const TOP: TakeLimit = { max: 1, chars: TAKE.chars };

/**
 * hook が 1 度に渡す字の上限。Claude Code は、hook の additionalContext が 1 万字を超えると頭の 2KB だけにするので、
 * 見出しの行を合わせても超えないように、束の後ろを返して収める（頭の 1 通は、超えていても渡す）。
 */
const CONTEXT_MAX = 9800;

/** この受け手に、hook がその id の本文を渡すのは何度目になるか（手元の渡した記録から数える。道具の数える回数ではない）。 */
const nthOf = (ctx: Context, name: Recipient, id: string): number => deliveredLines(ctx).filter(l => l.id === id && l.to === name && l.when !== 'output').length + 1;

/** 渡す字を作る: 頭の行と、メッセージごとに送り手・id・本文。前にも渡した物には「渡し直し n 度目」と付ける。 */
function compose(ctx: Context, name: Recipient, head: string[], batch: Taken[]): string {
  return [
    ...head,
    ...batch.flatMap((m) => {
      const nth = nthOf(ctx, name, m.id);
      const again = nth >= 2 ? `・渡し直し ${nth} 度目（前にも渡したかもしれない）` : '';
      return [`--- ${m.from}（id ${m.id}${m.replyTo === undefined ? '' : `・返事の先 ${m.replyTo}`}${again}）`, m.text];
    }),
    '--- ここまで',
  ].join('\n');
}

/**
 * 今回渡す束を決める。first は、先に取り置いた頭の 1 通（無ければ空）。
 * 頭が渡し直しの物（道具の数える回数が 2 以上）なら、その 1 通だけを渡す（1 通が渡せないせいで、束ごと渡し直しの上限に近づかないように）。
 * 後ろを取ってから返すと、返した回も道具が渡した 1 度に数えるので、頭を見てから後ろを取る。
 * 渡す字が CONTEXT_MAX を超える間は、後ろから 1 通ずつ返す（すぐ取り直せる）。
 */
async function batchOf(ctx: Context, room: Mailroom, name: Recipient, head: string[], first: Taken[]): Promise<Taken[]> {
  const [top] = first;
  if (top === undefined) return [];
  const left = TAKE.chars - top.text.length;
  const taken = top.deliveries >= 2 || left <= 0 ? [top] : [top, ...await room.take(name, { max: TAKE.max - 1, chars: left })];
  let batch = taken;
  while (batch.length > 1 && compose(ctx, name, head, batch).length > CONTEXT_MAX) batch = batch.slice(0, -1);
  const rest = taken.slice(batch.length);
  if (rest.length > 0) await room.giveBack(rest);
  return batch;
}

/** メッセージの本文の頭の見出し（`【brief】…` の brief）。無ければ空。 */
const headingOf = (text: string): string => /^【([^】]+)】/.exec(text)?.[1] ?? '';

/**
 * 配りの口の 1 通から、送った記録の行（置き場の記録に書き足す時の元）を作る。送り手の log.jsonl は読まず、受け取った物の本文と、
 * 送り手が持たせた欄（labels: Key・見出し・送り手と受け手の Key・送った時刻。messages.ts の deliver）から作る。
 * だから、送り手の写しと受け手の書き足しの、どちらが置き場に先に着いても、同じ値の記録になる（置き場は、初めに置いた値を保つ）。
 * 欄の無い物は、本文と宛名から作る（Key は空。置き場には Key 無しで写る）。
 * 道の欄（routeId・causeId・causeBy。t-2wz9）も、送った行から写す（受けた側の書き足しが先に着いても、同じ道の記録になる）。
 */
export function sentFrom(m: Stored): Sent {
  const l = m.labels ?? {};
  const { routeId, causeId, causeBy } = sentLine(m);
  return {
    at: l.at ?? m.at,
    key: l.key ?? '',
    heading: l.heading ?? headingOf(m.text),
    from: m.from,
    to: m.to,
    text: m.text,
    id: m.id,
    ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
    ...(routeId === undefined ? {} : { routeId }),
    ...(causeId === undefined ? {} : { causeId }),
    ...(causeBy === undefined ? {} : { causeBy }),
    ...(l.from === undefined ? {} : { sender: { key: l.from } }),
    ...(l.to === undefined ? {} : { recipient: { key: l.to } }),
    carrier: 'nats',
    box: m.to,
  };
}

/** 送った行（SENT_LABEL）の、受けた側が写す欄（道の欄）。行が無い・読めない時は空。字でない欄は除く（causeBy の字の形は、置き場に写す所が見る）。 */
function sentLine(m: Stored): Pick<Sent, 'routeId' | 'causeId' | 'causeBy'> {
  const raw = m.labels?.[SENT_LABEL];
  if (raw === undefined) return {};
  let line: Record<string, unknown>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return {};
    line = parsed as Record<string, unknown>;
  }
  catch {
    return {};
  }
  const text = (name: string): string | undefined => typeof line[name] === 'string' ? line[name] : undefined;
  const fields = { routeId: text('routeId'), causeId: text('causeId'), causeBy: text('causeBy') as Sent['causeBy'] };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
}

/**
 * 束を渡す字を作り、手元の渡した記録を書いてから、「渡せた」（done）を返す。作った字を返す（呼ぶ側が、hook の出力に出す）。
 * 渡した記録は、置き場の記録にも書き足す（状態 delivered・届いた時刻・道・回数）。
 * 記録を書いた後に done が誤りでも、字は返す（本文は出すので、記録は正しい。配りの口が後でもう 1 度渡し、その時は「渡し直し」と付く）。
 */
async function handOver(ctx: Context, room: Mailroom, name: Recipient, when: DeliveredWhen, head: string[], batch: Taken[], input: HookInput): Promise<string> {
  const text = compose(ctx, name, head, batch);
  const lines = lineCount(input.transcript_path);
  for (const m of batch) {
    const line = recordDelivered(ctx, m.id, name, when, lines, input.session_id);
    // 置き場の記録にも写す（待たない。写せなくても止めない）。
    copyMessageRecord(ctx, sentFrom(m), { state: 'delivered', deliveredAt: line.at, via: when, deliveries: line.nth });
  }
  await room.done(batch).catch(() => undefined);
  // メッセージを渡した: 続けて空いた待ち直しの数えを消す（待ち直しの節）。
  ctx.state.remove(rewaitCountFile(name));
  return text;
}

/** hook の出力（stdout の JSON）: 字を Claude Code の文脈に足す。 */
const contextOutput = (event: 'PostToolUse' | 'PostToolUseFailure' | 'UserPromptSubmit', text: string): string => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } });

/**
 * 検査が止めた後に渡す（Bash を使い終えた後の hook。成功の後の PostToolUse と、失敗の後の PostToolUseFailure の両方に付く）。
 * 両方に付ける訳: 結果を pipe で切る書き方（`roster ask … | tail -1`）では、検査が止めても、命令全体の結果は後ろの命令の 0 になり、
 * Claude Code は「成功」と見て PostToolUse を動かす。出力の JSON を返す（event の名は、入力の hook_event_name に合わせる）。出す物が無ければ undefined。
 * 送る前の検査が止めた印（mail.ts の GateMark）が無ければ、配りの口に聞かずに終わる（file を見るだけ。Bash のたびに動くので）。
 * 印があれば、自分宛てを取り置き、止まった訳（印の字）と本文を渡して、印を消す。取り置ける物が無ければ、印を残して何も出さない
 * （打ち直しの検査が、取り置き中かどうかで決める。T8）。
 */
export async function mailGate(ctx: Context, stdin: string): Promise<string | undefined> {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return undefined;
  const name = ownName(ctx);
  const mark = name === undefined ? undefined : ctx.state.read<GateMark>(gateFile(name));
  if (name === undefined || mark === undefined) return undefined;
  const room = await ctx.mailroom();
  const head = [mark.reason, '次が、まだ渡っていなかったメッセージです。読んだうえで、止まった命令を打ち直してください（事情が変わっていたら、中身を変えて打つ）。'];
  const batch = await batchOf(ctx, room, name, head, await room.take(name, TOP));
  if (batch.length === 0) return undefined;
  const text = await handOver(ctx, room, name, 'gate', head, batch, input);
  ctx.state.remove(gateFile(name));
  return contextOutput(input.hook_event_name === 'PostToolUse' ? 'PostToolUse' : 'PostToolUseFailure', text);
}

/**
 * 人が入力した時に渡す（UserPromptSubmit の hook）。出力の JSON を返す。出す物が無ければ undefined。
 * 先に、待つ命令を止める（メンバーが作業を始めた後に、前の待つ命令がメンバーを起こさないように）。自分の名乗りが効いていて、自分宛てがあれば、取り置いて渡す。
 * この hook は、決して exit 2 で終わらせない（人の入力が消える。program.ts が、どの誤りでも exit 0 にする）。
 */
export async function mailPrompt(ctx: Context, stdin: string): Promise<string | undefined> {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return undefined;
  // TPM メンバーの居場所なら、人の入力の時刻を控える（input-time.ts）。落ちても、この後の渡しを止めない。
  try {
    recordInputTime(ctx, input.prompt, NOT_HUMAN_SIGNS);
  }
  catch {
    // 控えられなくても、入力と配りは続ける（【answer】に時刻が付かないだけ）。
  }
  const name = ownName(ctx);
  if (name === undefined) return undefined;
  stopWaiter(ctx, name);
  ctx.state.remove(waiterFile(name));
  // 回が始まった印（Codex CLI の待つ者が、列に積んだ字で回が始まったかを、これで見る。mailQueue）。
  ctx.state.write(turnFile(name), { at: ctx.now().toISOString() } satisfies TurnMark);
  // 人が入力した: 続けて空いた待ち直しの数えを消す。待ち直しの字で起こした時も、Claude Code はこの hook を動かすので、その時は消さない
  // （消すと数えが毎回 1 に戻り、REWAIT_MAX で止まらない。t-569v の merge の後の確かめで見つけた）。
  if (!(input.prompt ?? '').includes(REWAIT_SIGN)) ctx.state.remove(rewaitCountFile(name));
  if (claimNamed(ctx, name) === undefined) return undefined;
  const room = await ctx.mailroom();
  const head = ['roster: 人の入力の前に届いていたメッセージです（メッセージキューから渡した）。人の入力と合わせて扱ってください。'];
  const batch = await batchOf(ctx, room, name, head, await room.take(name, TOP));
  if (batch.length === 0) return undefined;
  return contextOutput('UserPromptSubmit', await handOver(ctx, room, name, 'prompt', head, batch, input));
}

// ---- 待つ ----

/** 待つ命令の終わり方。code が 2 の時だけ、stderr の字を持って Claude Code が session を起こす。 */
export interface WaitResult {
  code: 0 | 2
  stderr?: string
}

const QUIET: WaitResult = { code: 0 };

/** 配りの口の「来るまで待つ」1 回の長さ（ミリ秒。T5・T6）。 */
const WAIT_MS = 30_000;
/** 待つ間に、Claude Code が居るか・止められていないかを見る間（T7）。 */
const TICK_MS = 2000;
/** 何も来なかった回の後に空ける間。 */
const IDLE_MS = 200;
/** 配りの口が応えない間の、試し直しの間（1 秒から倍々、長くて 30 秒）。 */
const BACKOFF_MIN_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
/** 名乗り（同じ SessionStart の hook が書く）を待つ回数と間。 */
const CLAIM_TRIES = 10;
const CLAIM_PAUSE_MS = 500;

/** 手を止めている session を起こす時に、本文の頭に添える行。 */
/** 待つ者が起こした回の字の印（人の入力の時刻の控え（input-time.ts）が、メッセージで起きた回を見分ける。不等号・アンパサンド・引用符を入れない。REWAIT_SIGN の注）。 */
export const WAKE_SIGN = '手を止めている間に届いたメッセージです';
const WAKE_HEAD = [`roster: ${WAKE_SIGN}（メッセージキューから渡した）。`];

/** ms 待つ。止める合図が来たら、待たずに返る。眠りが先に終わったら、合図の listener を外す（待つ命令は TICK_MS ごとに呼ぶので、残すと溜まる）。 */
export async function pause(ctx: Pick<Context, 'sleep'>, ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return;
  let wake = (): void => undefined;
  const stopped = new Promise<void>((resolve) => {
    wake = resolve;
  });
  signal.addEventListener('abort', wake, { once: true });
  try {
    await Promise.race([ctx.sleep(ms), stopped]);
  }
  finally {
    signal.removeEventListener('abort', wake);
  }
}

/**
 * 手を止めている間に待つ（Stop と SessionStart の hook。背景で動く）。自分宛てが来たら、stderr に出す本文を持って code 2 で返る（Claude Code が起きる）。
 * code 2 で返るのは、取り置いた本文が 1 通以上ある時だけ（空で起こさない）。ほかは、みな code 0。
 * - 待つ者は、session につき 1 つ（T4）: 動き出す時に、前の待つ命令（印の pid）を止めてから、自分を印に書く。印が自分でなくなったら終わる。
 * - 止められたら（signal。SIGTERM）、取り置いていた物を返して終わる。
 * - 自分の名乗りが効かなくなったら（Claude Code が居ない。T7）終わる。TICK_MS ごとに見る。
 * - 配りの口が応えない間は、間を空けて試し続ける（起こさない）。
 */
export async function mailWait(ctx: Context, stdin: string, signal: AbortSignal): Promise<WaitResult> {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return QUIET;
  const name = ownName(ctx);
  if (name === undefined) {
    logWaiter(ctx, { why: 'no-name', pid: ctx.procs.self, ...sessionOf(input) });
    return QUIET;
  }
  // session の始めは、名乗る hook と並んで動くので、名乗りが書かれるのを少し待つ。
  let claim = claimNamed(ctx, name);
  for (let i = 0; claim === undefined && i < CLAIM_TRIES && !signal.aborted; i++) {
    await pause(ctx, CLAIM_PAUSE_MS, signal);
    claim = claimNamed(ctx, name);
  }
  if (signal.aborted) return QUIET;
  if (claim === undefined) {
    logWaiter(ctx, { to: name, why: 'no-claim', pid: ctx.procs.self, ...sessionOf(input) });
    return QUIET;
  }
  const own = claim;
  stopWaiter(ctx, name);
  const self: WaiterMark = { pid: ctx.procs.self, started: ctx.procs.startedAt(ctx.procs.self) ?? '', transcript: input.transcript_path };
  ctx.state.write(waiterFile(name), self);
  const why = (): WaiterWhy | undefined => !effective(ctx, own) ? 'claude-gone' : ctx.state.read<WaiterMark>(waiterFile(name))?.pid === self.pid ? undefined : 'replaced';
  const leaving = (): boolean => signal.aborted || why() !== undefined;
  // 止める合図のほかで終わる時は、訳を待つ者の記録に残す（止める合図は、作業を始めるたびに来るので残さない）。
  const quit = (): WaitResult => {
    const left = signal.aborted ? undefined : why();
    if (left !== undefined) logWaiter(ctx, { to: name, why: left, pid: self.pid, ...sessionOf(input) });
    return QUIET;
  };
  let errors = 0;
  // 待ち直す時刻（hook の timeout の前）。sh から替わった時は、sh の始めから数える。限りで止めたら、もう待ち直さない。
  const limit = rewaitLimit(ctx, name);
  const since = waitSince(ctx);
  let rewaitAt: number | undefined = since + limit.seconds * 1000;
  let backoff = BACKOFF_MIN_MS;
  // 印は、どう終わっても消さない（止められても。残った印は切れた待つ者で、送る命令が見分ける。消すのは mailPrompt・settleWaiter・mailRelease・clearMember）。
  for (;;) {
    if (leaving()) return quit();
    let room: Mailroom;
    let taken: Taken[] | undefined;
    try {
      room = await ctx.mailroom();
      taken = await pulled(ctx, room, room.wait(name, TOP, WAIT_MS), leaving, signal);
    }
    catch (e) {
      // 配りの口が応えない: 繋ぎを閉じて（次の問いで繋ぎ直す）、間を空けて試し直す。続く時は、初めと WAITER_ERROR_EVERY 度ごとに記録に残す。
      errors++;
      if (errorDue(errors)) logWaiter(ctx, { to: name, why: 'mailroom-error', pid: self.pid, count: errors, note: e instanceof Error ? e.message : String(e), ...sessionOf(input) });
      await ctx.mailroom().then(r => r.close()).catch(() => undefined);
      await pause(ctx, backoff, signal);
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
      continue;
    }
    backoff = BACKOFF_MIN_MS;
    errors = 0;
    if (taken === undefined) return quit();
    if (taken.length === 0) {
      // 何も来ないまま限りを過ぎた: 待ち直す（先に箱を見た後なので、来ていた物は先に渡っている）。
      if (rewaitAt !== undefined && ctx.now().getTime() >= rewaitAt && !leaving()) {
        const text = rewaitDue(ctx, name, self, input, since, limit);
        if (text !== undefined) {
          markEnded(ctx, name, self.pid);
          return { code: 2, stderr: text };
        }
        rewaitAt = undefined;
      }
      await pause(ctx, IDLE_MS, signal);
      continue;
    }
    // 取った所で止められていたら、渡さずに返す（T4。次の hook が取り直す）。
    if (leaving()) {
      await room.giveBack(taken).catch(() => undefined);
      return quit();
    }
    const batch = await batchOf(ctx, room, name, WAKE_HEAD, taken);
    const text = await handOver(ctx, room, name, 'wake', WAKE_HEAD, batch, input);
    markEnded(ctx, name, self.pid);
    return { code: 2, stderr: text };
  }
}

/**
 * 「来るまで待つ」1 回が済むのを待つ。待つ間、TICK_MS ごとに leaving を見て、終わるべき時は undefined を返す
 * （その後に来た物は、取り置かずに返す）。
 */
async function pulled(ctx: Context, room: Mailroom, pulling: Promise<Taken[]>, leaving: () => boolean, signal: AbortSignal): Promise<Taken[] | undefined> {
  const got: { taken?: Taken[], error?: unknown, settled: boolean } = { settled: false };
  const watched = pulling.then((taken) => {
    got.taken = taken;
    got.settled = true;
  }, (error: unknown) => {
    got.error = error;
    got.settled = true;
  });
  while (!got.settled) {
    await Promise.race([watched, pause(ctx, TICK_MS, signal)]);
    if (!got.settled && leaving()) {
      void pulling.then(taken => room.giveBack(taken)).catch(() => undefined);
      return undefined;
    }
  }
  if (got.taken === undefined) throw got.error;
  return got.taken;
}

// ---- 軽い待ち方（NATS の CLI で待つ） ----
// 待つ命令（mailWait）は、Node.js の process が居続ける（メンバー 1 人につき memory が 127MB ほど）。roster を動かす環境に NATS の CLI（nats）があれば、
// 待つ所だけを CLI に任せる（29MB ほど）: cli/bin/roster-mail-wait（sh）が、下の 2 つの段を Node.js で短く動かし、その間を CLI の
// 「置かれた事を聞く」（nats sub。取り置かない）で待つ。hook の命令（roster mail wait）は変わらない。
// 決まり（待つ者は 1 つ・Claude Code が居る間だけ・空で起こさない）は mailWait と同じで、印の pid は sh の process になる。

/**
 * 軽い待ち方の段の終わり方（exit code）。quit は何もせずに終わる、woke は本文を stderr に出して session を起こす（mailWait の code 2 と同じ）、
 * armed は待ってよい（自分宛ては今は無い）、retry は配りの口が応えない（間を空けて試し直す）、heavy は軽い待ち方ができない（mailWait に任せる）、
 * soon は待ってよいが、箱に今は取れない自分宛てが残っている（取り置き中・渡し直し待ち。合図は来ないので、sh が取り置きの長さの後に見直す）。
 */
export const WAIT_STEP = { quit: 0, woke: 2, armed: 10, retry: 11, heavy: 12, soon: 13 } as const;

/** 軽い待ち方の段の結果。stdout は sh が読む 1 行、stderr は起こす時の本文。 */
export interface StepResult {
  code: typeof WAIT_STEP[keyof typeof WAIT_STEP]
  stdout?: string
  stderr?: string
}

/** 合図の後に、配る箱に写されるのを待つ長さ（ミリ秒。NATS の「来るまで待つ」1 回の短い方の限り）。 */
const CHECK_WAIT_MS = 1000;

/**
 * 軽い待ち方の 1 段目（構える）: 名乗りを待ち、前の待つ命令を止め、待つ者の印を sh の process（waiter）で書く（T4）。
 * stdout に、sh が要る物を tab 区切りの 1 行で返す: Claude Code の pid・印の file の path・NATS の URL・合図の宛名。
 * subagent の中・名乗れない時は quit。配りの口が合図の在り処を持たない時（試験用の口）は heavy。
 */
export async function mailArm(ctx: Context, stdin: string, waiter: number): Promise<StepResult> {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return { code: WAIT_STEP.quit };
  const name = ownName(ctx);
  if (name === undefined) {
    logWaiter(ctx, { why: 'no-name', pid: waiter, ...sessionOf(input) });
    return { code: WAIT_STEP.quit };
  }
  // session の始めは、名乗る hook と並んで動くので、名乗りが書かれるのを少し待つ（mailWait と同じ）。
  let claim = claimNamed(ctx, name);
  for (let i = 0; claim === undefined && i < CLAIM_TRIES; i++) {
    await ctx.sleep(CLAIM_PAUSE_MS);
    claim = claimNamed(ctx, name);
  }
  if (claim === undefined) {
    logWaiter(ctx, { to: name, why: 'no-claim', pid: waiter, ...sessionOf(input) });
    return { code: WAIT_STEP.quit };
  }
  const started = ctx.procs.startedAt(waiter);
  if (started === undefined) {
    logWaiter(ctx, { to: name, why: 'no-start', pid: waiter, ...sessionOf(input) });
    return { code: WAIT_STEP.quit };
  }
  let beacon: Beacon | undefined;
  try {
    beacon = (await ctx.mailroom()).beacon?.(name);
  }
  catch {
    return { code: WAIT_STEP.heavy };
  }
  if (beacon === undefined) return { code: WAIT_STEP.heavy };
  stopWaiter(ctx, name);
  ctx.state.write(waiterFile(name), { pid: waiter, started, transcript: input.transcript_path } satisfies WaiterMark);
  return { code: WAIT_STEP.armed, stdout: [claim.pid, join(ctx.state.dir, waiterFile(name)), beacon.url, beacon.subject, rewaitLimit(ctx, name).seconds].join('\t') };
}

/**
 * 軽い待ち方の 2 段目（見る）: 自分宛てがあれば取り置いて渡す（woke。本文は stderr）。無ければ armed（sh が、合図を待つ）。
 * 取れなかったのに箱に残っていれば soon（sh が、取り置きの長さの後に見直す）。
 * 合図のすぐ後は、配る箱にまだ写されていないことがあるので、CHECK_WAIT_MS だけ待って取る。
 * 名乗りが効かない・待つ者の印が waiter でない（止められた・次の待つ命令に替わった）時は、取った物を返して quit。配りの口が応えなければ retry。
 */
export async function mailCheck(ctx: Context, stdin: string, waiter: number): Promise<StepResult> {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return { code: WAIT_STEP.quit };
  const name = ownName(ctx);
  if (name === undefined) {
    logWaiter(ctx, { why: 'no-name', pid: waiter, ...sessionOf(input) });
    return { code: WAIT_STEP.quit };
  }
  // 名乗りが効かずに終わる時は、ここで記録に残す（sh は、Claude Code が居ない・印が替わった時だけを書く。node の誤りで終わった回を名乗り無しと読まないため。t-6294 review-4 の指摘 3）。
  const unclaimed = (): StepResult => {
    logWaiter(ctx, { to: name, why: 'no-claim', pid: waiter, ...sessionOf(input) });
    return { code: WAIT_STEP.quit };
  };
  const leaving = (): boolean => claimNamed(ctx, name) === undefined || ctx.state.read<WaiterMark>(waiterFile(name))?.pid !== waiter;
  if (claimNamed(ctx, name) === undefined) return unclaimed();
  if (leaving()) return { code: WAIT_STEP.quit };
  let room: Mailroom;
  let taken: Taken[];
  try {
    room = await ctx.mailroom();
    taken = await room.wait(name, TOP, CHECK_WAIT_MS);
  }
  catch {
    return { code: WAIT_STEP.retry };
  }
  if (taken.length === 0) {
    // 取れなかったが箱に残っている物（ほかの hook が取り置いている・返されて渡し直しを待っている）には、合図が来ない。
    const left = await room.counts(name).catch(() => undefined);
    return { code: left !== undefined && left.waiting + left.held > 0 ? WAIT_STEP.soon : WAIT_STEP.armed };
  }
  // 取った所で止められていたら、渡さずに返す（T4。次の hook が取り直す）。
  if (leaving()) {
    await room.giveBack(taken).catch(() => undefined);
    return claimNamed(ctx, name) === undefined ? unclaimed() : { code: WAIT_STEP.quit };
  }
  const batch = await batchOf(ctx, room, name, WAKE_HEAD, taken);
  const text = await handOver(ctx, room, name, 'wake', WAKE_HEAD, batch, input);
  markEnded(ctx, name, waiter);
  return { code: WAIT_STEP.woke, stderr: text };
}

/**
 * 軽い待ち方の終わりの記録（sh が、止める合図のほかで終わる時に 1 度打つ）: 訳を待つ者の記録に 1 行書く。
 * sh が自分で決める訳（Claude Code が居ない・印が替わった・名乗りが効かなくなった）と、配りの口の誤りが続いた数（count）だけを受ける。
 * node の中で決まる訳（名乗り無しで構えずに終わった など）は、mailArm・mailWait がその場で書く。
 */
export function mailWaiterLeft(ctx: Context, stdin: string, waiter: number, why: string, count?: number): void {
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) return;
  if (!(WAITER_WHYS as readonly string[]).includes(why)) return;
  const name = ownName(ctx);
  logWaiter(ctx, { ...(name === undefined ? {} : { to: name }), why: why as WaiterWhy, pid: waiter, ...(count === undefined || !Number.isInteger(count) ? {} : { count }), ...sessionOf(input) });
}

/** hook の命令（roster mail …）が誤りで終わった事を、待つ者の記録に 1 行書く（stdin は読まない。受け手の名は環境から）。 */
export function mailHookError(ctx: Context, command: string, e: unknown): void {
  const name = ownName(ctx);
  logWaiter(ctx, { ...(name === undefined ? {} : { to: name }), why: 'hook-error', note: `roster mail ${command}: ${e instanceof Error ? e.message : String(e)}` });
}

// ---- 待ち直す（Claude Code の hook の timeout の前に） ----
// Claude Code は、asyncRewake の hook にも timeout（guard.ts の 86400 秒）を効かせ、着いた hook を打ち切る（打ち切りではメンバーは起きない）。
// 待つ者は、その前（REWAIT_SECONDS）に、何も来ていなければメンバーを 1 度起こし、決まった字を見せる。メンバーが 1 行返して手を止めると、Stop の hook が
// 新しい待つ者を立てる（起こされた後と同じ道）。人の入力もメッセージも無いまま REWAIT_MAX 回続いたメンバーでは、待ち直しをやめる（閉じ忘れたメンバーが、
// 1 日ごとに文脈をまるごと読み直し続けないように。CEO の決め、t-569v confirm-2）。

/** 待ち直すまでの長さ（秒。23 時間）。hook の timeout（86400 秒）より短くする。$ROSTER_MAIL_REWAIT_SECONDS で替えられる。 */
export const REWAIT_SECONDS = 82_800;
/** 人の入力もメッセージも無いまま、続けて待ち直す数の限り。 */
export const REWAIT_MAX = 3;
/** 限りの上（秒）。env・file の値もこれで抑える（hook の timeout 86400 秒より後では、待ち直しが効かない）。 */
export const REWAIT_SECONDS_MAX = 85_000;
/** 限りを替える file の秒の下限と、読む古さの限り（消し忘れた file で、数分ごとに文脈を読み直す出費にならないため）。 */
const REWAIT_FILE_MIN_SECONDS = 60;
const REWAIT_FILE_MAX_AGE_MS = 86_400_000;
/**
 * 待ち直しの字の印（人の入力の hook が、待ち直しで起きたのを見分ける。字を変える時は試験も合わせる）。
 * 不等号・アンパサンド・引用符（`<`・`>`・`&`・`"`・`'`）を入れない（Claude Code が hook に渡す時に包み、これらの字を替えるので、本物では合わなくなる。試験では気づけない）。
 */
export const REWAIT_SIGN = '待ち直します（メッセージではありません。届いた物はありません）';
/**
 * 人の入力でない回の字の印（input-time.ts）: 待つ者が起こした回・待ち直しの回・裏の命令の終わりの知らせ。
 * 裏の命令の知らせは、Claude Code が `<task-notification>` の札で包んで渡す。札の不等号は、hook に渡る時に替わりうる（REWAIT_SIGN の注）ので、
 * 不等号を除いた札の名だけで見る（替わっても残る字。人が入力にこの語を書いた回は控えないが、【answer】の時刻が付かないだけで済む。PR #655 の review-8）。
 */
const NOT_HUMAN_SIGNS = [WAKE_SIGN, REWAIT_SIGN, 'task-notification'] as const;
/** 待ち直しの記録の file（届いた記録とは分ける。メッセージではないため）。 */
export const REWAIT_FILE = 'mail-rewait.jsonl';
/** 名ごとに限りを替える file（試し用。秒の数を 1 つ書く）。 */
export const rewaitSecondsFile = (name: Recipient): string => `mail/rewait/${name}.seconds`;
/** 続けて空いた待ち直しの数え。 */
export const rewaitCountFile = (name: Recipient): string => `mail/rewait/${name}.count.jsonc`;

/** 待ち直しの限り（秒）と、どこから決めたか。 */
export interface RewaitLimit {
  seconds: number
  from: 'default' | 'env' | 'file'
}

/** 待ち直しの記録の 1 行。how は、rewait が待ち直した・stop が限りの数で待ち直しをやめた。 */
export interface RewaitLine {
  at: string
  to: Recipient
  how: 'rewait' | 'stop'
  /** 続けて空いた待ち直しの何回目か（stop では、やめる前に待ち直した数）。 */
  n: number
  session?: string
  /** 待ち直した待つ者（印）。 */
  pid: number
  started: string
  /** 待った秒。 */
  waited: number
  limit: number
  from: RewaitLimit['from']
}

/** 待ち直しの限り。名ごとの file（新しい物だけ）・$ROSTER_MAIL_REWAIT_SECONDS・REWAIT_SECONDS の順に見る。 */
export function rewaitLimit(ctx: Context, name: Recipient): RewaitLimit {
  try {
    const file = join(ctx.state.dir, rewaitSecondsFile(name));
    if (ctx.now().getTime() - statSync(file).mtimeMs <= REWAIT_FILE_MAX_AGE_MS) {
      const seconds = Number(readFileSync(file, 'utf8').trim());
      if (Number.isFinite(seconds) && seconds > 0) return { seconds: boundSeconds(seconds, REWAIT_FILE_MIN_SECONDS), from: 'file' };
    }
  }
  catch {
    // file が無い・読めない: 次を見る。
  }
  const seconds = Number(envOf(ctx.env, 'MAIL_REWAIT_SECONDS'));
  if (Number.isFinite(seconds) && seconds > 0) return { seconds: boundSeconds(seconds, 1), from: 'env' };
  return { seconds: REWAIT_SECONDS, from: 'default' };
}

/** 限りの秒を、整数にして min〜REWAIT_SECONDS_MAX に収める（sh は 0〜9 の字だけを受けるので、小数を渡さない）。 */
const boundSeconds = (seconds: number, min: number): number => Math.min(Math.max(Math.round(seconds), min), REWAIT_SECONDS_MAX);

/**
 * 待ち始めた時刻（ミリ秒）。sh から Node.js の待つ命令に替わった時は、sh が始めた時刻（$ROSTER_MAIL_WAIT_SINCE。秒）から数える（替わった所から
 * 数え直すと、hook の timeout を越える）。今より先の時刻・hook の timeout より前の時刻は読まずに、今から数える。
 */
export function waitSince(ctx: Context): number {
  const now = ctx.now().getTime();
  const since = Number(envOf(ctx.env, 'MAIL_WAIT_SINCE')) * 1000;
  return Number.isFinite(since) && since <= now && now - since < 86_400_000 ? since : now;
}

/** 長さ（秒）を、メンバーに見せる字に。 */
const spanOf = (seconds: number): string => seconds >= 3600 ? `${Math.round(seconds / 3600)} 時間` : seconds >= 60 ? `${Math.round(seconds / 60)} 分` : `${seconds} 秒`;

/**
 * 待ち直しの時が来た（自分宛ては無い）: 続けて空いた数が REWAIT_MAX に着いていなければ、数えを足し、記録を 1 行書き、メンバーに見せる字を返す。
 * 着いていれば、「やめた」の行を書いて undefined（待つ者は待ち続け、hook の timeout で終わる）。
 */
function rewaitDue(ctx: Context, name: Recipient, mark: WaiterMark, input: HookInput, since: number, limit: RewaitLimit): string | undefined {
  const done = ctx.state.read<number>(rewaitCountFile(name)) ?? 0;
  const line = (how: RewaitLine['how'], n: number): RewaitLine => ({
    at: ctx.now().toISOString(),
    to: name,
    how,
    n,
    ...(input.session_id === undefined ? {} : { session: input.session_id }),
    pid: mark.pid,
    started: mark.started,
    waited: Math.round((ctx.now().getTime() - since) / 1000),
    limit: limit.seconds,
    from: limit.from,
  });
  if (done >= REWAIT_MAX) {
    ctx.state.append(REWAIT_FILE, line('stop', done));
    return undefined;
  }
  ctx.state.write(rewaitCountFile(name), done + 1);
  ctx.state.append(REWAIT_FILE, line('rewait', done + 1));
  return [
    `roster: 待つ命令が ${spanOf(limit.seconds)}続いたので、${REWAIT_SIGN}。`,
    '道具を使わず、命令も打たず、「待ち直します」とだけ返して手を止めてください。',
  ].join('\n');
}

/**
 * 軽い待ち方の 3 段目（待ち直す。sh が、始めから限りの秒を過ぎた時に呼ぶ）: 先に見る段（mailCheck）と同じに見て、自分宛てがあれば、
 * その本文で起こす（woke）。無ければ、待ち直しの字で起こす（woke）。限りの数で待ち直しをやめた時は armed（sh は、もう待ち直さない）。
 * 箱に取れない物が残っている（soon）・配りの口が応えない（retry）・終わるべき（quit）時は、見る段と同じに返す（sh は、次の見直しで呼び直す）。
 */
export async function mailRewait(ctx: Context, stdin: string, waiter: number, since: number): Promise<StepResult> {
  const checked = await mailCheck(ctx, stdin, waiter);
  if (checked.code !== WAIT_STEP.armed) return checked;
  const name = ownName(ctx);
  const mark = name === undefined ? undefined : ctx.state.read<WaiterMark>(waiterFile(name));
  if (name === undefined || mark?.pid !== waiter) return { code: WAIT_STEP.quit };
  const now = ctx.now().getTime();
  const from = Number.isFinite(since) && since > 0 && since * 1000 <= now ? since * 1000 : now;
  const text = rewaitDue(ctx, name, mark, hookInput(stdin), from, rewaitLimit(ctx, name));
  if (text === undefined) return { code: WAIT_STEP.armed };
  markEnded(ctx, name, waiter);
  return { code: WAIT_STEP.woke, stderr: text };
}

/**
 * メンバーが道具（Bash）を使う時に、残っている待つ命令を止める（roster guard が呼ぶ）。作業を始めた後に、前の待つ命令がメンバーを起こさないように（T4）。
 * 人の入力の時の hook（mailPrompt）が止めるのと同じ事を、入力を経ずに作業が始まった時（メンバーを起こす時に渡した最初の入力・session の始まりの
 * 待つ命令が、名乗りを待っている間に過ぎた入力）にもする。subagent の道具では止めない（メンバーは、手を止めて待っていることがある）。
 */
export function settleWaiter(ctx: Context, stdin: string): void {
  if (hookInput(stdin).agent_id !== undefined) return;
  const name = ownName(ctx);
  if (name === undefined || ctx.state.read<WaiterMark>(waiterFile(name)) === undefined) return;
  stopWaiter(ctx, name);
  ctx.state.remove(waiterFile(name));
}

// ---- 打つ前に止める守り（roster guard）への足し ----

/** guard が見送った回の記録の file（送る命令を書いた返答の行が、会話の記録に見つからなかった回）。 */
export const GUARD_SKIPS_FILE = 'mail-guard.jsonl';

/**
 * 会話の記録（JSONL）の中で、その道具の呼び出し（tool_use の id）を書いた返答の行が、何行目か（空の行は数えない。1 から）。
 * 見つからない・読めない時は undefined。
 */
export function toolUseLine(path: string | undefined, toolUseId: string): number | undefined {
  if (path === undefined || path === '') return undefined;
  let lines: string[];
  try {
    lines = readFileSync(path, 'utf8').split('\n').filter(l => l !== '');
  }
  catch {
    return undefined;
  }
  const found = lines.findIndex((l) => {
    if (!l.includes(toolUseId)) return false;
    try {
      const row = JSON.parse(l) as { type?: string, message?: { content?: unknown } };
      const content = row.message?.content;
      return row.type === 'assistant' && Array.isArray(content) && content.some((c: { type?: string, id?: string } | null) => c?.type === 'tool_use' && c.id === toolUseId);
    }
    catch {
      return false;
    }
  });
  return found === -1 ? undefined : found + 1;
}

/**
 * roster guard に足す守り（Bash の命令が、roster の送る命令・ページを置く命令の時）。
 * - subagent（入力に agent_id がある）の中からの送る命令は止める（送る前の検査も、止めた後に渡す hook も、メンバーの物）。
 * - 同じ返答の中で渡した物がある時は、1 度止める: この命令を書いた返答（会話の記録の中の、この道具の呼び出しの id を持つ行）より後に、
 *   hook が渡した記録（行の数で比べる。同じ session の物だけ）があれば、「渡した物を読んでから打ち直す」と止める。同じ渡した記録では、2 度止めない。
 *   会話の記録にその行が見つからない時は、止めずに、見送った事を GUARD_SKIPS_FILE に残す。
 *   Claude Code 2.1.332 では、PreToolUse の時に、その返答の行がまだ会話の記録に書かれていないので、この守りは働かない（いつも見送る）。
 *   並べた送りは、送る前の検査が時刻で止める（commands/messages.ts の assertNotFresh）。行が先に書かれる版になれば、ここも効く。
 */
export function mailGuard(ctx: Context, stdin: string, command: string): Verdict {
  if (!sendsMessage(command)) return { allow: true };
  const input = hookInput(stdin);
  if (input.agent_id !== undefined) {
    return { allow: false, reason: '送る命令（roster ask・report・notify・answer・dismiss・assign・member・instruct・page put・other-tpm）は、subagent でなくメンバーが打ちます。subagent は、送る中身をメンバーに返してください（メンバーが、届いたメッセージを読んだうえで打つ）。' };
  }
  const name = ownName(ctx);
  if (name === undefined || input.tool_use_id === undefined) return { allow: true };
  const hooked = deliveredLines(ctx).filter(l => l.to === name && l.when !== 'output' && l.lines !== undefined && (l.session === undefined || input.session_id === undefined || l.session === input.session_id));
  if (hooked.length === 0) return { allow: true };
  const written = toolUseLine(input.transcript_path, input.tool_use_id);
  if (written === undefined) {
    ctx.state.append(GUARD_SKIPS_FILE, { at: ctx.now().toISOString(), to: name, tool: input.tool_use_id, note: '会話の記録に、この道具の呼び出しの行が見つからない（止めていない）' });
    return { allow: true };
  }
  const guarded = guardedKeys(ctx, name);
  const after = hooked.filter(l => (l.lines ?? 0) >= written && !guarded.has(deliveredKey(l)));
  if (after.length === 0) return { allow: true };
  markGuarded(ctx, name, after.map(deliveredKey));
  return { allow: false, reason: `この命令を書いた後に、メッセージが ${after.length} 件渡されています（同じ返答の中）。渡された物を読んでから、同じ命令を打ち直してください（事情が変わっていたら、中身を変えて打つ）。` };
}

// ---- TPM メンバーの側の片付け ----

/** 届かずに終わった訳の、命令の結果に出す字と、置き場の記録に書く状態と道。 */
const ENDED: Record<EndedHow, { label: string, why: string, state: 'undeliverable' | 'expired', via: string }> = {
  undeliverable: { label: '渡せない', why: `渡し直しの上限（${MAILROOM_LIMITS.maxDeliveries} 度）を超えた`, state: 'undeliverable', via: 'max-deliveries' },
  expired: { label: '期限切れ', why: `届かないまま ${MAILROOM_LIMITS.undeliveredTtlMs / 3_600_000} 時間で消えた`, state: 'expired', via: 'ttl' },
  closed: { label: '期限切れ（メンバーを閉じた）', why: '届かないまま、受け手の取り口を片付けた', state: 'expired', via: 'closed' },
};

/** 期限切れを判じた時刻を覚える file（送る命令のたびには、記録の箱を読み直さない）。 */
const EXPIRED_CHECK_FILE = 'mail/expired-check.jsonc';
/** 送る命令の時に、期限切れを判じ直すまでの間（ミリ秒）。名乗る時は、いつも判じる。 */
const EXPIRED_CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * 届かずに終わった 1 通を記録し（ENDED_FILE。1 通につき 1 行）、置き場の記録に写し、命令の結果に出す 1 行を返す。
 * もう記録してあれば、何もせず undefined（結果に出すのは、1 通につき 1 度だけ）。
 */
function ended(ctx: Context, known: Set<string>, how: EndedHow, m: Stored, seen?: MailSeen): string | undefined {
  if (known.has(m.id)) return undefined;
  known.add(m.id);
  ctx.state.append(ENDED_FILE, { at: ctx.now().toISOString(), id: m.id, to: m.to, how, ...(seen === undefined ? {} : { seen }) } satisfies EndedLine);
  const sent = sentFrom(m);
  const deliveries = deliveredLines(ctx).filter(l => l.id === m.id && l.when !== 'output').length;
  copyMessageRecord(ctx, sent, { state: ENDED[how].state, via: ENDED[how].via, ...(deliveries === 0 ? {} : { deliveries }) });
  // ほかの project の TPM メンバーが置いた物は、送り直すのは相手（相手の roster other-tpm が、届かなかった事を出す）。
  const resend = '要る中身なら、送り直す';
  return `${ENDED[how].label}: 【${sent.heading}】${sent.from} → ${sent.recipient?.key ?? m.to}（${sent.at} に送った。id ${m.id}。${ENDED[how].why}。${resend}）`;
}

/** 写しの打ち直しで、写しの記録の file のどの行まで見たかを覚える file。 */
export const RECOPY_FILE = 'mail/record-recopy.jsonc';
/** 片付けが写しを打ち直すまでの間（ミリ秒。置き場が止まっている間に、送る命令のたびに打ち直さない）。名乗る時は、いつも打ち直す。 */
const RECOPY_EVERY_MS = 60 * 60 * 1000;

/** 写しの打ち直しの覚え。seen は写しの記録の file ごとの、見終えた行の数（file は足すだけなので、行の数で次の行を見分ける）。checked は打ち直した時刻。 */
interface RecopyMark {
  seen: Record<string, number>
  checked: string
}

/** 写しの記録の file（前の版の名の file も）。 */
const FAILURE_FILES = [OLD_MESSAGE_RECORD_FAILURES_FILE, MESSAGE_RECORD_FAILURES_FILE];

/**
 * 手元の記録から、その 1 通の今の進みを作る（t-w6aq）。置き場の強さの順（delivered が、undeliverable・expired より強い）に合わせ、
 * hook が渡した記録（output は届いたに数えない）があれば delivered（初めの渡しの時刻・道、回数は最大の nth）、無い時だけ届かずに終わった記録。
 * 写しが 1 度も落ちなかった時と同じ記録にするため（渡した後に渡し直しの上限を超えた物も、置き場は delivered を保つ）。
 * どちらも無ければ undefined（送った時の状態のまま打ち直す）。
 */
function progressOf(ctx: Context, id: string): MessageProgress | undefined {
  const handed = deliveredLines(ctx).filter(l => l.id === id && l.when !== 'output');
  const deliveries = handed.reduce((n, l) => Math.max(n, l.nth), 0);
  const first = handed[0];
  if (first !== undefined) return { state: 'delivered', deliveredAt: first.at, via: first.when, deliveries };
  const end = endedLines(ctx).find(l => l.id === id);
  return end === undefined ? undefined : { state: ENDED[end.how].state, via: ENDED[end.how].via };
}

/** 打ち直す 1 通: 送った記録の行と、手元の記録から作った今の進みと、CEO に伝えた時刻（【ask-ceo】で、手元に在る時だけ）。 */
interface Recopy {
  sent: Sent
  progress?: MessageProgress
  relayed?: string
}

/**
 * 置き場に写せなかった物（写しの記録の行。前の版の名の file も）のうち、seen より後の行の物を、手元の記録（送った記録・渡した記録・届かずに終わった記録）から作り直す（t-w6aq）。
 * 送り手を付けずに置けた行（placed）と、送った記録に無い id（ほかの project の TPM メンバーが送った物など）は除く。読むだけ。
 */
function recopies(ctx: Context, seen: Record<string, number>): { plan: Recopy[], lines: Record<string, number> } {
  const ids = new Set<string>();
  const lines: Record<string, number> = {};
  for (const file of FAILURE_FILES) {
    const notes = ctx.state.lines<MessageRecordNote>(file);
    lines[file] = notes.length;
    // 行の数で覚えるので、file が消された・短くなった時は、初めから見直す。
    const from = (seen[file] ?? 0) <= notes.length ? (seen[file] ?? 0) : 0;
    for (const n of notes.slice(from)) if (n.placed === undefined) ids.add(n.id);
  }
  const sent = new Map<string, Sent>();
  if (ids.size > 0) for (const line of sentLog(ctx.state)) if (ids.has(line.id) && !sent.has(line.id)) sent.set(line.id, line);
  return { plan: [...sent.values()].map(line => ({ sent: line, progress: progressOf(ctx, line.id), relayed: relayedAt(ctx, line.id) })), lines };
}

/**
 * 片付けの打ち直し: 前の回より後の写しの記録の行の物を、打ち直し始め（recopies）、どこまで見たかを覚える（t-w6aq）。
 * 打ち直した数を返す（済むのは命令の終わり。また写せなければ写しの記録に新しい行が残り、次の回に拾われる）。
 */
export function recopyRecords(ctx: Context): number {
  const { plan, lines } = recopies(ctx, ctx.state.read<RecopyMark>(RECOPY_FILE)?.seen ?? {});
  for (const { sent, progress, relayed } of plan) recopyMessageRecord(ctx, sent, progress, relayed);
  ctx.state.write(RECOPY_FILE, { seen: lines, checked: ctx.now().toISOString() } satisfies RecopyMark);
  return plan.length;
}

/** 片付けの時に、写しを打ち直す頃か（名乗る時はいつも。送る命令の時は RECOPY_EVERY_MS に 1 度）。 */
function recopyDue(ctx: Context, sweep: boolean): boolean {
  const checked = ctx.state.read<RecopyMark>(RECOPY_FILE)?.checked;
  return sweep || checked === undefined || ctx.now().getTime() - Date.parse(checked) >= RECOPY_EVERY_MS;
}

/**
 * roster mail recopy --state <folder> [--dry-run]（help に出さない。t-w6aq）: 名指した状態の folder（片付けの回らない、退いた project の folder）の、
 * 置き場に写せなかった物を、みな打ち直す。読むのはその folder だけで、書くのは置き場だけ（folder の file は書かない。どこまで見たかも覚えないので、何度打っても同じ物を打つ）。
 * 記録は、その folder の名の project に置く（送った時と同じ）。--dry-run は、打つ物の一覧を出すだけ。--id で、打つ物を名指した id に絞る。写せなかった物も、folder の写しの記録には書かず、結果の行に訳を出す。
 */
export async function mailRecopy(ctx: Context, options: { state: string, dryRun?: boolean, id?: string[] }): Promise<string[]> {
  const folder = resolve(options.state);
  if (!existsSync(folder)) throw new TpmError(`状態の folder ${folder} がありません`);
  const target: Context = { ...ctx, state: new State(folder) };
  const only = options.id === undefined ? undefined : new Set(options.id);
  const plan = recopies(target, {}).plan.filter(({ sent }) => only?.has(sent.id) ?? true);
  const missing = [...only ?? []].filter(id => !plan.some(({ sent }) => sent.id === id));
  if (missing.length > 0) throw new TpmError(`写しの記録に無いか、送った記録に無い id です（打っていません）: ${missing.join('・')}`);
  const listed = plan.map(({ sent, progress, relayed }) => {
    const state = progress === undefined ? `送った時の状態（${sent.carrier === 'nats' ? 'waiting' : 'carried'}）` : `${progress.state}（${[progress.via, progress.deliveredAt].filter(v => v !== undefined).join('・')}）`;
    return `- ${sent.id} 【${sent.heading}】${sent.sender?.key ?? sent.from} → ${sent.recipient?.key ?? sent.to}（${sent.at} に送った）: ${state}${relayed === undefined ? '' : `・CEO に伝えた ${relayed}`}`;
  });
  const where = `project ${basename(folder)}`;
  if (options.dryRun === true) return [`打ち直す物: ${plan.length} 通（${where}。--dry-run なので打っていない）`, ...listed];
  const results = await Promise.all(plan.map(({ sent, progress, relayed }) => recopyNow(target, sent, progress, relayed)));
  return [`打ち直した: ${plan.length} 通（${where}）`, ...listed.map((line, i) => `${line} → ${results[i] === undefined ? '置いた' : `写せなかった（${results[i]}）`}`)];
}

/** 名簿の行（か組）の、配りの受け手の名。作れない組（長い）なら undefined。 */
export function nameOfRole(role: Pick<RoleRecord, 'key' | 'role' | 'launch'> | Party): Recipient | undefined {
  try {
    return recipientName('role' in role ? partyOf(role) : role);
  }
  catch {
    return undefined;
  }
}

/** 置かれてから、送った記録に無いのを「抜け」と見るまでの間（ミリ秒。送る命令は、置いたすぐ後に記録を書く）。 */
export const UNLOGGED_AFTER_MS = 60_000;

/**
 * 配りの口の 1 通から、送った記録の行を作り直す（置く時に持たせた行。messages.ts の deliver の SENT_LABEL）。
 * 行を持たない物（前の版が置いた物）・読めない物は undefined（足さない）。
 */
function unlogged(m: Stored): Sent | undefined {
  const raw = m.labels?.[SENT_LABEL];
  if (raw === undefined) return undefined;
  try {
    const line = JSON.parse(raw) as Omit<Sent, 'text' | 'id'>;
    return typeof line.at === 'string' && typeof line.key === 'string' && typeof line.heading === 'string' ? { ...line, text: m.text, id: m.id, recovered: true } : undefined;
  }
  catch {
    return undefined;
  }
}

/**
 * TPM メンバーの側の片付け（TPM メンバーが名乗る時と、送る命令を打つ時に呼ぶ）。命令の結果に出す行を返す。
 * - 渡し直しの上限を超えた物を引いて「渡せない」と記録し、置き場に写す（T2）。
 * - 届かないまま期限で消えた物（記録の箱にあって・配る箱に無く・渡した記録が無く・置いてから期限を過ぎた物）を「期限切れ」と記録し、写す（T3）。
 *   判じるのは、写しの遅れが 0 の時だけ。名乗る時（sweep）はいつも、送る命令の時は EXPIRED_CHECK_EVERY_MS に 1 度。
 * - 同じ時に、置かれたのに送った記録（log.jsonl）に無い物（置いた直後に送る命令が落ちた）を、置いた物が持つ行から足し、置き場にも写す。
 *   置かれてから UNLOGGED_AFTER_MS の内の物は、まだ書いている途中かもしれないので足さない。
 * - sweep（名乗る時）: 名簿に無く、名乗りも効いていない受け手の取り口を掃き、残っていた物を「期限切れ（メンバーを閉じた）」と記録する（N1）。
 * - 置き場に写せなかった物を、手元の記録から作り直して打ち直す（{@link recopyRecords}。名乗る時はいつも、送る命令の時は 1 時間に 1 度。t-w6aq）。
 * どの行も、1 通につき 1 度だけ出る。配りの口が誤りの時は、何も出さずに終わる（呼んだ命令を止めない）。
 */
export async function tidyMail(ctx: Context, options: { sweep: boolean }): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  const out: string[] = [];
  // 置き場に写せなかった物の打ち直し（配りの口が応えなくても打つので、下の try とは別に包む。t-w6aq）。
  // 記録が読めない（壊れた行など）時も、呼んだ命令を止めない（次の回にまた見る）。
  try {
    if (recopyDue(ctx, options.sweep)) recopyRecords(ctx);
  }
  catch {
    // 打ち直しを見送る。
  }
  try {
    const room = await ctx.mailroom();
    const known = new Set(endedLines(ctx).map(l => l.id));
    const keep = (how: EndedHow, m: Stored): void => {
      const line = ended(ctx, known, how, m);
      if (line !== undefined) out.push(line);
    };
    for (const u of await room.undeliverable()) {
      if (u.stored !== undefined) keep('undeliverable', u.stored);
      else out.push(`${ENDED.undeliverable.label}: ${u.to} 宛ての 1 通（中身は、もう期限で消えていた。${ENDED.undeliverable.why}）`);
    }
    const now = ctx.now().getTime();
    const checked = ctx.state.read<{ at: string }>(EXPIRED_CHECK_FILE)?.at;
    if ((options.sweep || checked === undefined || now - Date.parse(checked) >= EXPIRED_CHECK_EVERY_MS) && await room.lag() === 0) {
      // 前に判じた時より後に期限を過ぎた物だけを読む（初めは、記録の箱の残す長さの分）。
      const since = new Date(checked === undefined ? now - MAILROOM_LIMITS.recordTtlMs : Date.parse(checked) - MAILROOM_LIMITS.undeliveredTtlMs - EXPIRED_CHECK_EVERY_MS);
      const outstanding = await room.outstanding();
      // 命令の結果に見せた物（output。渡す hook を持たない session に、検査か roster inbox が出した）も、受け手は読んでいるので、期限切れに数えない
      // （「要る中身なら、送り直す」と勧めると、読んで扱った物を 2 度送ることになる）。
      const handed = new Set(deliveredLines(ctx).map(l => l.id));
      const logged = new Set(sentLog(ctx.state).map(l => l.id));
      for (const m of await room.record(since)) {
        if (Date.parse(m.at) + MAILROOM_LIMITS.undeliveredTtlMs <= now && !outstanding.has(m.id) && !handed.has(m.id)) keep('expired', m);
        // 置かれたのに、送った記録（log.jsonl）に無い物: 置いた直後に送る命令が落ちた。置いた物が持つ行から足す。
        // ほかの project の TPM メンバーが置いた物（欄 other-project が自分の space でない）は、相手が送った物なので足さない（送った記録は相手の log.jsonl にある）。
        const lost = logged.has(m.id) || Date.parse(m.at) + UNLOGGED_AFTER_MS > now ? undefined : unlogged(m);
        if (lost !== undefined) {
          ctx.state.append('log.jsonl', lost);
          logged.add(m.id);
          copyMessageRecord(ctx, lost);
          out.push(`送った記録の抜けを足した: 【${lost.heading}】${lost.from} → ${lost.recipient?.key ?? m.to}（${lost.at} に送った。id ${m.id}。送る命令が、置いた後に記録を書けずに終わっていた: 落ちたか、置けたと分からずに止まった）`);
        }
      }
      ctx.state.write(EXPIRED_CHECK_FILE, { at: new Date(now).toISOString() });
    }
    // 受け箱に 15 分より長く残り、受け手が手を止めている物（届かない頼み）を見回る（5 分ごと。名乗る時はいつも。t-6294）。
    out.push(...await staleMail(ctx, room, options.sweep));
    if (options.sweep) {
      const listed = new Set([nameOfRole(selfParty(ctx.env)), ...allRoles(ctx).map(nameOfRole), ...allClaims(ctx).filter(c => effective(ctx, c)).map(c => c.name)]);
      for (const name of await room.recipients()) {
        if (listed.has(name)) continue;
        const left = await room.clear(name);
        for (const m of left) keep('closed', m);
        dropClaim(ctx, name);
        out.push(`名簿に無い受け手の取り口を片付けた: ${name}（残っていた物 ${left.length} 通）`);
      }
    }
  }
  catch {
    // 配りの口が応えない時は、片付けを見送る（次の回に見る）。
  }
  return out;
}

/** 回が始まった印（人の入力の hook が、動くたびに書く）。 */
interface TurnMark {
  /** hook が動いた時刻（ISO）。 */
  at: string
}

/** 回が始まった印の file（受け手ごと）。 */
export const turnFile = (name: Recipient): string => `mail/turns/${name}.jsonc`;

/** 列に積んだ後、回が始まるのを待つ長さと、見る間（ms）。 */
const QUEUE_WAIT_MS = 30_000;
const QUEUE_TICK_MS = 1_000;

/** 会話の列に字を積む（codex queue）。積めたら undefined、落ちたら訳。試験は差し替える。 */
export type QueueCall = (thread: string, text: string, env: NodeJS.ProcessEnv) => string | undefined;

const codexQueue: QueueCall = (thread, text, env) => {
  const r = runCodex(['queue', '--thread', thread, '--message', text], { env, encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] });
  if (r.status === 0) return undefined;
  return r.error?.message ?? (String(r.stderr).trim().split('\n').at(-1) || `終了コード ${r.status}`);
};

/**
 * Codex CLI の待つ者が起こす段（cli/bin/roster-mail-wait-codex が、待つ者が exit 2 で終わった時に呼ぶ。AI-82）。
 * Codex CLI の裏の hook は、どう終わっても会話に何も足さないので、渡す字（text。待つ者が stderr に出した物）を、
 * hook の入力の会話の id（session_id）で、会話の列に積む（codex queue）。手を止めている会話は、列の字で次の回を始める。
 * 積む前に回の印を消し、積んだ後、QUEUE_WAIT_MS まで、回が始まったか（人の入力の hook が、印を書き直したか）を見る。
 * 積めない・回が始まらない時は、台帳に書いて TPM メンバーに知らせる（「起こす待つ者が居ません」と同じ tag。字はもう「渡した」と記録してあるので、黙って落とさない）。
 * 返すのは、起きたか（試験が見る）。hook は誤りにしない。
 */
export async function mailQueue(ctx: Context, stdin: string, text: string, queue: QueueCall = codexQueue): Promise<boolean> {
  const name = ownName(ctx);
  if (name === undefined || text.trim() === '') return false;
  const thread = hookInput(stdin).session_id;
  ctx.state.remove(turnFile(name));
  const started = (): boolean => ctx.state.read<TurnMark>(turnFile(name)) !== undefined;
  const failed = thread === undefined ? 'hook の入力に会話の id（session_id）が無い' : queue(thread, text, ctx.env);
  if (failed === undefined) {
    for (let waited = 0; waited < QUEUE_WAIT_MS && !started(); waited += QUEUE_TICK_MS) await ctx.sleep(QUEUE_TICK_MS);
    if (started()) return true;
  }
  if (ledgerBlocked(ctx) !== undefined) return false;
  const what = failed === undefined
    ? `会話の列に字を積んだが、${QUEUE_WAIT_MS / 1000} 秒の内に回が始まらなかった（回が長いと立つことがある。字は列に残っている。メンバーが次に動く時に渡る）`
    : `会話の列に字を積めなかった（${failed}）。渡す字は、メンバーに渡っていない`;
  const incident = addIncident(ctx, { key: keyOf(ctx.env) ?? '', source: 'watch', type: 'reliability', tags: [GONE_WAITER_TAG], text: `Codex CLI のメンバー ${name} を、待つ者が起こせなかった: ${what}` });
  if (!await sendFoundIncident(ctx, incident, [])) writeIncident(ctx, { ...incident, unsent: true });
  return false;
}

/**
 * 閉じる前の名乗りと待つ者の印の中身（clearMember が、残っていた物の記録に添える。t-6294）。居場所を閉じると Claude Code が止まり、
 * 名乗りの file も SessionEnd の hook が消しうるので、閉じる命令は居場所を閉じる前にこれを取って clearMember に渡す。
 */
export function seenOfRole(ctx: Context, role: RoleRecord): MailSeen | undefined {
  const name = nameOfRole(role);
  return name === undefined ? undefined : mailSeen(ctx, name);
}

/**
 * メンバーを閉じる時の片付け（roster close）: その受け手の取り口と残りを消し、残っていた物を
 * 「期限切れ（メンバーを閉じた）」と記録して写す。名乗りと印も消す。命令の結果に出す行を返す。
 * メンバーの交代（dismiss --handover）の後の close では、消さない（同じ受け手の名を、次のメンバーが継ぐことがある）。
 * seen は、居場所を閉じる前に {@link seenOfRole} で取った控え（残っていた物の記録に添える）。
 */
export async function clearMember(ctx: Context, role: RoleRecord, seen: MailSeen | undefined = seenOfRole(ctx, role)): Promise<string[]> {
  if (role.dismissed === 'handover') return [];
  const name = nameOfRole(role);
  if (name === undefined) return [];
  // 待ち直しの数えも消す（同じ名で起こし直したメンバーが、使い切った数えを継がないように。t-569v review-3 の指摘 1）。
  ctx.state.remove(rewaitCountFile(name));
  ctx.state.remove(turnFile(name));
  try {
    const left = await (await ctx.mailroom()).clear(name);
    const known = new Set(endedLines(ctx).map(l => l.id));
    const lines = left.map(m => ended(ctx, known, 'closed', m, seen)).filter(l => l !== undefined);
    dropClaim(ctx, name);
    ctx.state.remove(gateFile(name));
    stopWaiter(ctx, name);
    ctx.state.remove(waiterFile(name));
    ctx.state.remove(noticedFile(name));
    return lines;
  }
  catch (e) {
    return [`メッセージキューが応えないので、${role.key} の取り口を片付けられなかった（${e instanceof Error ? e.message : String(e)}）。次に TPM メンバーが名乗る時に掃く`];
  }
}

/** roster inbox の、名乗りが効いている session の分: 自分宛てで残っている物を、取り置かずに出すだけ（届いたとは記録しない。hook が後で渡す）。無ければ空。 */
export async function peekInbox(ctx: Context, name: Recipient): Promise<string[]> {
  const letters = await (await ctx.mailroom()).peek(name);
  if (letters.length === 0) return [];
  return [...letters.flatMap(m => [`--- ${m.from}（id ${m.id}）`, m.text]), '--- ここまで（出しただけ。届いたとは記録していない。hook が、この後で渡す）'];
}

/**
 * roster mail left（TPM メンバーだけ）: メッセージキュー（NATS）に残っている物（まだ渡っていない物）を、
 * 受け手ごとに、数と、1 通ごとの見出し・送り手・置いた時刻で出す。取り置かない（読むだけ）。
 * 渡す hook を持たないメンバー（名乗りが効いていない session）宛ての物は、期限で消えるまで残る（そのメンバーの roster inbox と送る前の検査が、本文を出す）。
 * 見る受け手は、取り口のある受け手・名簿のメンバー・名乗りのある受け手・送った記録で NATS に置いた受け手・TPM メンバー。応えなければ、そう出す。
 */
export async function mailLeft(ctx: Context): Promise<string[]> {
  requireTpmSide(ctx, 'roster mail left');
  try {
    const room = await ctx.mailroom();
    const names = new Set<string | undefined>([
      ...await room.recipients(),
      nameOfRole(selfParty(ctx.env)),
      ...allRoles(ctx).map(nameOfRole),
      ...allClaims(ctx).map(c => c.name),
      ...sentLog(ctx.state).map(l => l.box),
    ]);
    const out: string[] = [];
    for (const name of [...names].filter(n => n !== undefined).sort()) {
      const letters = await room.peek(name);
      if (letters.length === 0) continue;
      out.push(`${name}: ${letters.length} 通`, ...letters.map((m) => {
        const sent = sentFrom(m);
        return `- 【${sent.heading}】${m.from}（${m.at} に置いた。id ${m.id}）`;
      }));
    }
    return out.length === 0 ? ['メッセージキューに、残っている物は無い'] : [...out, '中身は、受け手のメンバーの roster inbox か、送った記録（log.jsonl）の同じ id の行で読む'];
  }
  catch (e) {
    return [`メッセージキューが応えません（${e instanceof Error ? e.message : String(e)}）。残りは分かりません`];
  }
}
