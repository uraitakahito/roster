// メッセージを NATS JetStream で配る道の、手元の物:
// 受け手の名・「渡す hook を持つ」の名乗り・process の見方・送る前の検査の印・渡した記録・届かずに終わった記録。
// どれも状態の folder の file で、配りの口（mailroom/）には聞かない（聞く物は commands/mail.ts と commands/messages.ts）。
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Context } from './context.ts';
import type { Recipient } from './mailroom/types.ts';
import { selfParty, type Party } from './party.ts';
import { CLIS } from './protocol.ts';
import { TpmError } from './skill-sets.ts';

// ---- 受け手の名 ----

/** 受け手の名の長さの上限（配りの口の決まり）。 */
const NAME_MAX = 64;

/** 名の 1 節を作る: 英数字と `-` はそのまま、ほかの字（`_` も）は UTF-8 の byte ごとに `_` と 16 進 2 桁。 */
const encode = (part: string): string =>
  [...Buffer.from(part, 'utf8')].map(b => /[A-Za-z0-9-]/.test(String.fromCharCode(b)) ? String.fromCharCode(b) : `_${b.toString(16).padStart(2, '0')}`).join('');

/**
 * メンバーの組（Key と起こした回）から、配りの受け手の名を作る。違う組は、同じ名にならない
 * （節の中の `_` の後ろは必ず 16 進 2 桁なので、`__` は Key と起こした回の境にしか出ない）。64 字を超える組は誤り。
 * 起こした回の無い組（TPM 側の行。party.ts の partyOf・selfParty）は、Key だけから作る: 起こし直した TPM メンバーが、
 * 前の回に宛てて届いていなかった物を受け取る。前の session と今の session は、名乗りの pid と始まった時刻で見分ける。
 */
export function recipientName(party: Party): Recipient {
  const name = party.launch === undefined ? encode(party.key) : `${encode(party.key)}__${encode(party.launch)}`;
  if (name === '' || name.length > NAME_MAX) throw new TpmError(`受け手の名が作れません（${NAME_MAX} 字まで。Key と起こしの id が長い）: ${party.key}`);
  return name;
}

// ---- process ----

/** process 1 つの、親の pid と命令（argv の頭）。 */
export interface ProcInfo {
  ppid: number
  command: string
}

/**
 * 全ての process の 1 行（Procs.list）。args は引数の並び（ps の args=。語の境は空白）で、ProcInfo の command（ps の comm=。動かした file の path）とは違う字なので、欄の名を分ける。
 */
export interface ProcRow {
  pid: number
  ppid: number
  args: string
}

/** process を見る・止める口（試験で替える）。 */
export interface Procs {
  /** この roster の process の pid。 */
  self: number
  /** その pid の process が始まった時刻の字（比べるだけに使う）。居なければ undefined。 */
  startedAt(pid: number): string | undefined
  /** その pid の process の親と命令。居なければ undefined。 */
  info(pid: number): ProcInfo | undefined
  /** 終わるよう合図（SIGTERM）を送る。もう居なくても誤りにしない。 */
  stop(pid: number): void
  /** 全ての process（1 つの写し）。ps が落ちた・答えない時は undefined（roster push の待ち（push-wait.ts）が、重い確かめを数える。読めなかったと 1 行出す）。 */
  list(): ProcRow[] | undefined
}

/** ps に 1 つ聞く。居ない・聞けない時は undefined。時刻の字が locale で替わらないように、LC_ALL=C で聞く。 */
function ps(format: string, pid: number): string | undefined {
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    const out = execFileSync('ps', ['-o', format, '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim();
    return out === '' ? undefined : out;
  }
  catch {
    return undefined;
  }
}

/** 本物の process を見る口。 */
export const realProcs: Procs = {
  self: process.pid,
  startedAt: pid => ps('lstart=', pid),
  info: (pid) => {
    const m = /^(\d+)\s+(.*)$/.exec(ps('ppid=,comm=', pid) ?? '');
    return m === null ? undefined : { ppid: Number(m[1]), command: m[2] ?? '' };
  },
  stop: (pid) => {
    try {
      process.kill(pid, 'SIGTERM');
    }
    catch {
      // もう居ない。
    }
  },
  list: () => {
    let out: string;
    try {
      out = execFileSync('ps', ['-axo', 'pid=,ppid=,args='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000, maxBuffer: 64 * 1024 * 1024 });
    }
    catch {
      return undefined;
    }
    return out.split('\n').flatMap((line) => {
      const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
      return m === null ? [] : [{ pid: Number(m[1]), ppid: Number(m[2]), args: m[3] ?? '' }];
    });
  },
};

/** Claude Code の pid を渡す環境変数（Claude Code の環境に在る物）。この順に見る。 */
export const PID_ENV = ['CLAUDE_PID'] as const;
/** 親をたどる段の上限。 */
const ANCESTORS_MAX = 12;
/** AI の CLI（Claude Code・Codex CLI）の命令の名（ps の comm＝動かした file の path の、最後の節。path に空白があってもよいように、空白では切らない）。CLI の名（protocol.ts の CLIS）と同じ字。 */
const CLI_COMMANDS: readonly string[] = CLIS;

/** pid をどこから知ったか。 */
export type PidSource = typeof PID_ENV[number] | 'parent';

/**
 * hook の命令から、自分を動かしている AI の CLI（Claude Code。Codex CLI も）の pid を知る（道は、この関数 1 つ）。分からなければ undefined（呼ぶ側は名乗らない）。
 * 自分の親をたどり、(1) 環境変数（PID_ENV）の pid が親の列に居れば、それ。(2) 無ければ、親の列で命令の名が claude か codex の、いちばん近い物（Codex CLI に PID_ENV に当たる変数は無いので、いつもこの道）。
 * 環境変数だけを信じない訳: 外の Claude Code の Bash から起こされた session は、外の pid を受け継ぐ（親の列に居ない pid は使わない）。
 */
export function claudePid(env: NodeJS.ProcessEnv, procs: Procs): { pid: number, from: PidSource } | undefined {
  const ancestors: { pid: number, command: string }[] = [];
  let pid = procs.info(procs.self)?.ppid;
  while (pid !== undefined && pid > 1 && ancestors.length < ANCESTORS_MAX) {
    const info = procs.info(pid);
    if (info === undefined) break;
    ancestors.push({ pid, command: info.command });
    pid = info.ppid;
  }
  for (const name of PID_ENV) {
    const given = Number(env[name]);
    if (ancestors.some(a => a.pid === given)) return { pid: given, from: name };
  }
  const named = ancestors.find(a => CLI_COMMANDS.includes(basename(a.command)));
  return named === undefined ? undefined : { pid: named.pid, from: 'parent' };
}

// ---- 名乗り ----

/** 「渡す hook を持つ」の名乗り（`mail/claims/<受け手の名>.jsonc`）。session の始めの hook が書き、終わりの hook が消す。 */
export interface Claim {
  /** 受け手の名。 */
  name: Recipient
  party: Party
  /** Claude Code の session の id（hook の入力の session_id）。 */
  session?: string
  /** Claude Code の process の pid と、その process が始まった時刻の字。 */
  pid: number
  started: string
  /** pid をどこから知ったか。 */
  from: PidSource
  at: string
}

const CLAIMS = 'mail/claims';
const claimFile = (name: Recipient): string => `${CLAIMS}/${name}.jsonc`;

/** 名乗りが効いているか: pid の process が居て、始まった時刻が合う（番号の使い回しを見分ける）。 */
export const effective = (ctx: Pick<Context, 'procs'>, claim: Pick<Claim, 'pid' | 'started'>): boolean => ctx.procs.startedAt(claim.pid) === claim.started;

/** 名乗りを書く（あれば上書き）。 */
export const writeClaim = (ctx: Context, claim: Claim): void => ctx.state.write(claimFile(claim.name), claim);

/** 名乗りを消す。 */
export const removeClaim = (ctx: Context, name: Recipient): void => ctx.state.remove(claimFile(name));

/** 書いてある名乗り（効いていない物も）。 */
export const allClaims = (ctx: Context): Claim[] => ctx.state.list(CLAIMS).map(name => ctx.state.read<Claim>(claimFile(name))).filter(c => c !== undefined);

/** その名の、書いてある名乗り（効いているかは見ない）。 */
export const readClaim = (ctx: Context, name: Recipient): Claim | undefined => ctx.state.read<Claim>(claimFile(name));

/** その名の、効いている名乗り。無い・効いていなければ undefined。 */
export function claimNamed(ctx: Context, name: Recipient): Claim | undefined {
  const claim = readClaim(ctx, name);
  return claim !== undefined && effective(ctx, claim) ? claim : undefined;
}

/**
 * そのメンバーの、効いている名乗り。受け手の名（recipientName）の file を読む。
 * 起こした回の分からないメンバー（castlist を設定していない project のメンバー）は、Key だけの名。TPM メンバーは、起こした回に依らず 1 つの名。
 */
export function claimOf(ctx: Context, party: Party): Claim | undefined {
  try {
    return claimNamed(ctx, recipientName(party));
  }
  catch (e) {
    if (e instanceof TpmError) return undefined;
    throw e;
  }
}

/** 自分の受け手の名。作れない組（長い）なら undefined。 */
export function ownName(ctx: Pick<Context, 'env'>): Recipient | undefined {
  try {
    return recipientName(selfParty(ctx.env));
  }
  catch (e) {
    if (e instanceof TpmError) return undefined;
    throw e;
  }
}

/** 自分（この session）の名乗りが効いていれば、その名乗り。そうでなければ undefined（渡す hook を持たない session）。 */
export function ownClaim(ctx: Context): Claim | undefined {
  const name = ownName(ctx);
  return name === undefined ? undefined : claimNamed(ctx, name);
}

// ---- 送る前の検査の印 ----

/** 送る前の検査が止めた印（`mail/gate/<受け手の名>.jsonc`）。止めた後の hook が、これを見て本文を渡し、消す。 */
export interface GateMark {
  at: string
  /** 止めたメッセージの id。 */
  ids: string[]
  /** 止めた訳の字（hook が、本文の頭に添えて渡す）。 */
  reason: string
}

/** 検査が止めた印の file。 */
export const gateFile = (name: Recipient): string => `mail/gate/${name}.jsonc`;

/** 「検査では止めない」の印を付けた id を覚える数（受け手ごと）。 */
const PASSED_KEEP = 200;
const passedFile = (name: Recipient): string => `mail/passed/${name}.jsonc`;

/** 「検査では止めない」の印の付いた id（命令の結果に本文を出して通した物。次の送りでは止めない）。 */
export const passedIds = (ctx: Context, name: Recipient): Set<string> => new Set(ctx.state.read<string[]>(passedFile(name)) ?? []);

/** id に「検査では止めない」の印を付ける。 */
export function markPassed(ctx: Context, name: Recipient, ids: string[]): void {
  const had = ctx.state.read<string[]>(passedFile(name)) ?? [];
  ctx.state.write(passedFile(name), [...new Set([...had, ...ids])].slice(-PASSED_KEEP));
}

// ---- 待つ命令の印 ----

/**
 * 待つ命令の印（`mail/waiters/<受け手の名>.jsonc`）。待つ者を、session につき 1 つに保つ。
 * 待つ者は、どう終わっても自分の印を消さない（消すのは、人の入力の hook・道具を使う時の settleWaiter・名乗りを外す hook・メンバーを閉じる時）。
 * だから、pid が居ない印が残っていて、会話の記録も動いていなければ、手を止めたのに起こす者が居ない（切れた。{@link goneWaiter}）。
 */
export interface WaiterMark {
  pid: number
  started: string
  /** 構えた時の hook の入力の transcript_path（会話の記録）。前のバージョンの印には無い（無い印は、切れたかを見分けない）。 */
  transcript?: string
  /** 待つ者が自分から終わった時刻（渡した・待ち直した。exit 2 の道）。止める合図で終わった時は書かない。 */
  ended?: string
}

/** 待つ命令の印の file。 */
export const waiterFile = (name: Recipient): string => `mail/waiters/${name}.jsonc`;

/** 待つ者が自分から終わる時（exit 2 の道）に、印がまだ waiter の物なら、終わった時刻を書く（起こした直後の数秒を、切れたと見ないため）。 */
export function markEnded(ctx: Context, name: Recipient, waiter: number): void {
  const mark = ctx.state.read<WaiterMark>(waiterFile(name));
  if (mark?.pid === waiter) ctx.state.write(waiterFile(name), { ...mark, ended: ctx.now().toISOString() });
}

/** 動いている待つ命令（印の pid が居て、始まった時刻が合い、自分でない）を止める。止めたか。印は消さない（呼ぶ側が書き替えるか消す）。 */
export function stopWaiter(ctx: Context, name: Recipient): boolean {
  const mark = ctx.state.read<WaiterMark>(waiterFile(name));
  if (mark === undefined || mark.pid === ctx.procs.self || ctx.procs.startedAt(mark.pid) !== mark.started) return false;
  ctx.procs.stop(mark.pid);
  return true;
}

// ---- 待つ者の記録 ----

/**
 * 待つ者と名乗りの記録（state の file。1 行に 1 つ）。待つ者が黙って終わる道・名乗りを書き直した・書けなかった・配りの口の誤りが続いた、を残す
 * （t-6294。届かないまま残った頼みの訳を、後から見分けるため。#610 は、見分ける file が閉じた時に消え、どの道も何も残していなかった）。
 * 毎回の構えと、止める合図（SIGTERM。作業を始めるたびに起きる）での終わりは書かない（数が多く、訳の見分けに要らない）。
 */
export const WAITER_LOG_FILE = 'mail-waiter.jsonl';

/**
 * 記録の訳。no-claim: 名乗りを待って無いまま終わった。no-name: 受け手の名が作れない。no-start: 待つ者の始まりの時刻が読めない。
 * claim-rewritten: 手を止めた時の名乗り（--keep）が、無い・効かない名乗りを書き直した。claim-no-pid: Claude Code の pid か始まりを取れず、名乗りを書けなかった。
 * claude-gone: Claude Code が居なくなって終わった。replaced: 待つ者の印が自分でなくなって終わった（止める合図なしに）。
 * mailroom-error: 配りの口が応えない（初めの 1 度と、その後は WAITER_ERROR_EVERY 度ごと）。hook-error: hook の命令が誤りで終わった。
 */
export type WaiterWhy = 'no-claim' | 'no-name' | 'no-start' | 'claim-rewritten' | 'claim-no-pid' | 'claude-gone' | 'replaced' | 'mailroom-error' | 'hook-error';

/** 記録の訳（sh の --left が受ける字）。 */
export const WAITER_WHYS: readonly WaiterWhy[] = ['no-claim', 'no-name', 'no-start', 'claim-rewritten', 'claim-no-pid', 'claude-gone', 'replaced', 'mailroom-error', 'hook-error'];

/** 配りの口の誤りが続く時に、記録に書く間（初めの 1 度と、この数ごと）。 */
export const WAITER_ERROR_EVERY = 10;

/** 誤りが続いた n 度目を、記録に書くか。 */
export const errorDue = (n: number): boolean => n === 1 || (n > 0 && n % WAITER_ERROR_EVERY === 0);

/** 待つ者の記録の 1 行。to は受け手の名（必ず書く。名の食い違いを見分ける）。作れない時だけ無い。 */
export interface WaiterLine {
  at: string
  to?: Recipient
  why: WaiterWhy
  /** 待つ者（sh か node）の pid。 */
  pid?: number
  /** Claude Code の session の id（hook の入力の session_id）。 */
  session?: string
  /** 誤りが続いた数（mailroom-error）。 */
  count?: number
  /** 誤りの字など。 */
  note?: string
}

/** 待つ者の記録に 1 行書く。書けなくても、呼んだ hook を止めない。 */
export function logWaiter(ctx: Pick<Context, 'state' | 'now'>, line: Omit<WaiterLine, 'at'>): void {
  try {
    ctx.state.append(WAITER_LOG_FILE, { at: ctx.now().toISOString(), ...line } satisfies WaiterLine);
  }
  catch {
    // 記録は助け。書けなくても待つ者は続ける。
  }
}

/** 待つ者の記録を読む。 */
export const waiterLines = (ctx: Pick<Context, 'state'>): WaiterLine[] => ctx.state.lines<WaiterLine>(WAITER_LOG_FILE);

// ---- 切れた待つ者 ----

/** 会話の記録が、この長さより長く書かれていなければ、手を止めているとみなす（ミリ秒。10 分）。 */
export const WAITER_IDLE_MS = 600_000;
/**
 * 起こして終わった印（ended が在る）で、手を止めているとみなす長さ（ミリ秒。30 分）。起こされたメンバーは、Bash を使わなければ印が残ったまま
 * 作業を続けるので、長い道具の呼び出し・生成の間を切れたと見ないよう、長く取る（t-569v review-8 の指摘 1）。
 */
export const WAITER_WOKE_IDLE_MS = 1_800_000;
/** 切れたと見た後に、印を読み直すまで待つ長さ（ミリ秒。Stop の hook が新しい待つ者を立てる途中の空きで知らせないため）。 */
export const WAITER_RECHECK_MS = 2000;

/** 切れた待つ者: 残った印と、メンバーが最後に動いた時刻（会話の記録の新しさと ended の新しい方）。 */
export interface GoneWaiter {
  mark: WaiterMark
  since: Date
}

/**
 * 会話の記録がいちばん新しく書かれた時刻（ミリ秒）。親の file と、同じ名の folder の subagents/*.jsonl（前で動く subagent の記録）の mtime で見る。
 * 親の file が読めなければ undefined。
 */
export function newestWrite(transcript: string): number | undefined {
  let newest: number;
  try {
    newest = statSync(transcript).mtimeMs;
  }
  catch {
    return undefined;
  }
  const dir = join(transcript.replace(/\.jsonl$/u, ''), 'subagents');
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.jsonl')) continue;
      try {
        newest = Math.max(newest, statSync(join(dir, f)).mtimeMs);
      }
      catch {
        // 消えた file は飛ばす。
      }
    }
  }
  catch {
    // subagent の folder が無い。
  }
  return newest;
}

/**
 * 受け手の待つ者が切れていれば、その印と最後に動いた時刻を返す。切れたとみなすのは、全て当たる時だけ:
 * 名乗りが効いている（Claude Code が居る）・印が在って transcript と始まりの時刻を持つ・印の pid が居ない・会話の記録と ended の新しい方が
 * WAITER_IDLE_MS（ended の在る印は WAITER_WOKE_IDLE_MS）より前・WAITER_RECHECK_MS 待って読み直しても同じ印（pid と始まり）で pid が居ない。
 * 名乗りが無い・前の形の印・始まりの時刻が空の印（ps が答えなかった。生きているかを見分けられない）・記録が読めない時は、見分けずに undefined。
 */
export async function goneWaiter(ctx: Context, name: Recipient): Promise<GoneWaiter | undefined> {
  if (claimNamed(ctx, name) === undefined) return undefined;
  const mark = ctx.state.read<WaiterMark>(waiterFile(name));
  const alive = (m: WaiterMark): boolean => ctx.procs.startedAt(m.pid) === m.started;
  if (mark?.transcript === undefined || mark.started === '' || alive(mark)) return undefined;
  const written = newestWrite(mark.transcript);
  if (written === undefined) return undefined;
  const ended = mark.ended === undefined ? Number.NaN : Date.parse(mark.ended);
  const last = Number.isNaN(ended) ? written : Math.max(written, ended);
  if (ctx.now().getTime() - last <= (Number.isNaN(ended) ? WAITER_IDLE_MS : WAITER_WOKE_IDLE_MS)) return undefined;
  await ctx.sleep(WAITER_RECHECK_MS);
  const again = ctx.state.read<WaiterMark>(waiterFile(name));
  if (again?.pid !== mark.pid || again.started !== mark.started || alive(again)) return undefined;
  return { mark, since: new Date(last) };
}

/** 切れた待つ者を知らせた印（`mail/waiters/<受け手の名>.noticed.jsonc`）。同じ印の切れは、台帳と【incident】を 1 度だけにする。 */
export interface NoticedMark {
  pid: number
  started: string
  at: string
  /** 書いた台帳の番号。 */
  n: number
}

/** 知らせた印の file（受け手の名に `.` は出ない（recipientName が `_2e` にする）ので、待つ者の印の file と重ならない）。 */
export const noticedFile = (name: Recipient): string => `mail/waiters/${name}.noticed.jsonc`;

// ---- 渡した記録 ----

/** 手元の渡した記録の file。 */
export const DELIVERED_FILE = 'delivered.jsonl';

/** どの時に渡したか: gate は検査が止めた後、wake は手を止めている session を起こした、prompt は人の入力の時、output は命令の結果に出した（届いたには数えない）。 */
export type DeliveredWhen = 'gate' | 'wake' | 'prompt' | 'output';

/** 渡した記録の 1 行。 */
export interface DeliveredLine {
  at: string
  /** メッセージの id。 */
  id: string
  /** 受け手の名。 */
  to: Recipient
  when: DeliveredWhen
  /** hook が、この受け手に本文を渡した何度目か（output の行は 0）。 */
  nth: number
  /** その時の会話の記録（transcript）の行の数。分かる時だけ（guard が、送る命令を書いた返答より後に渡した物かを比べる）。 */
  lines?: number
  /** 渡した session の id（hook の入力の session_id。分かる時だけ。guard が、同じ会話の記録の行の数だけを比べる）。 */
  session?: string
}

/** 渡した記録を読む。 */
export const deliveredLines = (ctx: Pick<Context, 'state'>): DeliveredLine[] => ctx.state.lines<DeliveredLine>(DELIVERED_FILE);

/**
 * 渡した記録に 1 行足して返す。何度目か（nth）は、同じ受け手・同じ id の、hook が渡した行（output でない行）の数から出す（output の行は 0）。
 * lines は、その時の会話の記録の行の数、session は渡した session の id（どちらも、分かる時だけ）。
 */
export function recordDelivered(ctx: Context, id: string, to: Recipient, when: DeliveredWhen, lines?: number, session?: string): DeliveredLine {
  const nth = when === 'output' ? 0 : deliveredLines(ctx).filter(l => l.id === id && l.to === to && l.when !== 'output').length + 1;
  const line: DeliveredLine = { at: ctx.now().toISOString(), id, to, when, nth, ...(lines === undefined ? {} : { lines }), ...(session === undefined ? {} : { session }) };
  ctx.state.append(DELIVERED_FILE, line);
  return line;
}

/** guard が 1 度止めた、渡した記録の行を覚える数（受け手ごと）。 */
const GUARDED_KEEP = 200;
const guardedFile = (name: Recipient): string => `mail/guarded/${name}.jsonc`;

/** 渡した記録の行を、1 行ずつ見分ける字。 */
export const deliveredKey = (line: DeliveredLine): string => `${line.at} ${line.id} ${line.nth}`;

/** guard が「渡した物を読んでから打ち直す」と 1 度止めた、渡した記録の行（同じ行では、2 度止めない）。 */
export const guardedKeys = (ctx: Context, name: Recipient): Set<string> => new Set(ctx.state.read<string[]>(guardedFile(name)) ?? []);

/** 渡した記録の行を、guard が止めた物として覚える。 */
export function markGuarded(ctx: Context, name: Recipient, keys: string[]): void {
  ctx.state.write(guardedFile(name), [...guardedKeys(ctx, name), ...keys].slice(-GUARDED_KEEP));
}

/** file の行の数（空の行は数えない）。読めなければ undefined。 */
export function lineCount(path: string | undefined): number | undefined {
  if (path === undefined || path === '') return undefined;
  try {
    return readFileSync(path, 'utf8').split('\n').filter(l => l !== '').length;
  }
  catch {
    return undefined;
  }
}

// ---- 届かずに終わった記録 ----

/** 届かずに終わった記録の file（TPM メンバーの命令が書く。1 通につき 1 行で、命令の結果に出すのも 1 度だけ）。 */
export const ENDED_FILE = 'mail-ended.jsonl';

/** 届かずに終わった訳: 渡し直しの上限を超えた・期限で消えた・メンバーを閉じた（受け手の取り口を片付けた）。 */
export type EndedHow = 'undeliverable' | 'expired' | 'closed';

/** 届かずに終わった記録の 1 行。 */
export interface EndedLine {
  at: string
  id: string
  to: Recipient
  how: EndedHow
  /** 閉じた時に控えた、受け手の名乗りと待つ者の印の中身（how が closed で、残っていた物がある時）。 */
  seen?: MailSeen
}

/** 受け手の名乗りと待つ者の印の、その時の中身（file の字のまま。効いているかは見ない）と、効いていたか。 */
export interface MailSeen {
  claim?: Claim
  claimEffective?: boolean
  waiter?: WaiterMark
  waiterAlive?: boolean
}

/** 受け手の名乗りと待つ者の印を控える（無い物は欄ごと無い）。 */
export function mailSeen(ctx: Pick<Context, 'state' | 'procs'>, name: Recipient): MailSeen {
  const claim = ctx.state.read<Claim>(claimFile(name));
  const waiter = ctx.state.read<WaiterMark>(waiterFile(name));
  return {
    ...(claim === undefined ? {} : { claim, claimEffective: effective(ctx, claim) }),
    ...(waiter === undefined ? {} : { waiter, waiterAlive: ctx.procs.startedAt(waiter.pid) === waiter.started }),
  };
}

/** 届かずに終わった記録を読む。 */
export const endedLines = (ctx: Context): EndedLine[] => ctx.state.lines<EndedLine>(ENDED_FILE);
