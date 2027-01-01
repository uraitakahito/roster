// roster push の待ち（t-7pju）: 確かめを 1 つ流す直前ごとに、ほかの重い確かめ（vitest・cargo）の重なりを数え、
// push を待たせる印の付いた他人の割り当てを見て、多ければ・在れば待つ。数えと push を同じ回に並べる人の手の誤り（台帳 #2571）を、命令で防ぐ。
// local-11（Director の線）: cargo・vitest は環境で 1 本ずつ。確かめの種と同じ種のほかの物が 1 本でも流れていれば待ち、種の違う物とは並ぶ。
// 確かめを流す前ごとに 1 分の load も見て、PUSH_LOAD_LIMIT 以上なら待つ。
// 数えるのは「本」: 当たった process のうち、親をたどって同じ種の当たりが無い物（根）だけ。vitest の worker・cargo-clippy の下の cargo check・
// rustup の proxy の下の toolchain の cargo は、1 本に畳む。この roster push の先祖と子孫（自分の確かめ）は数えない。
// 割り当ての load の線（50・80）は判じない（判じるのは DevOps Engineer メンバー。protocol.md の「roster を動かす環境の負荷」）。
import { join } from 'node:path';
import { PREFIX_NAMES as PREFIXES } from './shell.ts';
import { clipBadLine, type Held, MAX_MINUTES, permitBusy, permitEnd, permitHeldOver, type Permit, permitRow, PERMITS_FILE, permitStarted } from './heavy.ts';
import type { ProcRow, Procs } from './mail.ts';
import { recordsOf } from './heavy-records.ts';

/** 数える種。 */
export type HeavyKind = 'vitest' | 'cargo';

/**
 * 待つ本数の線（確かめと同じ種のほかの物がこの数以上なら待つ。Director の決め「cargo は環境で 1 本ずつ。vitest も同じく 1 本ずつ」。local-11。
 * 前は t-7pju の「同時に 2 本まで」で、種を問わず数えていた）。替える時は protocol.md と同じ PR で替える。
 */
export const HEAVY_LIMIT: Record<HeavyKind, number> = { vitest: 1, cargo: 1 };
/** 確かめを流す前の 1 分の load がこの数以上なら待つ（Director の決め。local-11。12-30 に push の clippy 2 本が重なって 86 に届いた）。 */
export const PUSH_LOAD_LIMIT = 40;
/** 数え直しの間（ms）。 */
export const RECOUNT_MS = 30_000;
/** push 1 回の待ちの上限（ms。待った長さを合わせて）。印の付いた枠のいつまでが先なら、1 度だけそこまで延ばす。 */
export const WAIT_LIMIT_MS = 60 * 60_000;
/** 訳が変わらない間に、待つ行を出し直す間（ms）。 */
export const NOTE_EVERY_MS = 5 * 60_000;

/** cargo の中で数える subcommand（build を伴う物。b・c・t・r・d は cargo の組み込みの略）。Director の決め（t-7pju の brief-4）。 */
// install・llvm-cov・fuzz も中で rustc の build を流す（DevOps の答え。t-mjns の段 1 の PR 3）。
const CARGO_SUBCOMMANDS = new Set(['test', 'clippy', 'build', 'check', 'run', 'doc', 'bench', 'nextest', 'install', 'llvm-cov', 'fuzz', 'b', 'c', 't', 'r', 'd']);
/** cargo の subcommand の前で値を取る旗（値も飛ばす）。 */
const CARGO_VALUE_FLAGS = new Set(['--color', '--config', '-C', '-Z', '--manifest-path']);
/** vitest を起こす包み（次の語が vitest なら、その process を vitest と数える。pnpm の sh -c vitest run・node …/vitest.mjs）。 */
const VITEST_HOSTS = new Set(['node', 'sh', 'bash']);
const VITEST_NAMES = new Set(['vitest', 'vitest.mjs']);

/**
 * cargo の後ろの語（`+toolchain`・旗・subcommand…）が、数える subcommand（build を伴う物）を持つか。旗の値は飛ばし、初めの旗でない語で決める。
 * roster push の数え（heavyKind）と、roster heavy run の型の表（heavy-kind.ts。t-mjns）が同じ物を使う。
 */
export function cargoBuilds(args: string[]): boolean {
  const sub = cargoSubcommand(args);
  return sub !== undefined && CARGO_SUBCOMMANDS.has(sub);
}

/** cargo の後ろの語の、初めの旗でない語（subcommand。`+toolchain` と旗の値は飛ばす）。 */
function cargoSubcommand(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const w = args[i] as string;
    if (w.startsWith('+')) continue;
    if (w.startsWith('-')) {
      if (CARGO_VALUE_FLAGS.has(w)) i++;
      continue;
    }
    return w;
  }
  return undefined;
}

/** cargo run（略の r も）の命令か（組み終えて自分の binary を流している間は数えない物）。heavy run の記録の型の字（shape）にも使う。 */
export const cargoRuns = (args: string): boolean => {
  const words = args.trim().split(/\s+/);
  if (nameOf(words[0] ?? '') !== 'cargo') return false;
  const sub = cargoSubcommand(words.slice(1));
  return sub === 'run' || sub === 'r';
};

/** 組む道具を包む物（RUSTC_WRAPPER。次の語の名で見る。review-11 の指摘 5）。 */
const WRAPPERS = new Set(['sccache', 'ccache']);

/** 組んでいる process か（rustc・build script の run。sccache・ccache の包みは次の語で見る）。cargo run を数えるかの見分けに使う。 */
const compiling = (args: string): boolean => {
  const words = args.trim().split(/\s+/);
  const first = nameOf(words[0] ?? '');
  const head = WRAPPERS.has(first) ? nameOf(words[1] ?? '') : first;
  return head === 'rustc' || head.startsWith('build-script-') || head === 'clippy-driver';
};

/** pid の子孫に、組んでいる process が居るか（親の表は rows から作る）。 */
export function compilingUnder(rows: ProcRow[], pid: number): boolean {
  const parent = new Map(rows.map(r => [r.pid, r.ppid]));
  return rows.some((r) => {
    if (!compiling(r.args)) return false;
    let at = parent.get(r.pid);
    for (let i = 0; at !== undefined && at > 0 && i < DEPTH_MAX; i++) {
      if (at === pid) return true;
      at = parent.get(at);
    }
    return false;
  });
}

/** cargo の下で組む・取り寄せる道具として起きる、組んだ binary でない名（cargo run の binary の起きの見分けで外す）。 */
const CARGO_HELPERS = new Set(['git', 'ssh', 'rustup', 'cargo-credential']);

/**
 * pid（heavy run）の下で、cargo run が組んだ binary が起きたか（review-13 の指摘 1・2）。
 * pid の子と、cargo の名の process・前置きの命令（shell.ts の PREFIX_NAMES: timeout・time・sudo など。子を fork する物も）の子を辿り、
 * cargo でも前置きでも組む process でも取り寄せの道具でもない process が居れば起きたと見る
 * （cargo が binary に exec で替わって子の名が変わった時と、cargo の子に binary が居る時の両方。rustc の子の linker・build script の子は辿らない。
 * 前置きを辿らないと、timeout 600 cargo run の timeout を binary と見て、組む前に built が付く。review-16 の指摘 1）。
 */
export function binaryUnder(rows: ProcRow[], pid: number): boolean {
  const children = new Map<number, ProcRow[]>();
  for (const r of rows) children.set(r.ppid, [...(children.get(r.ppid) ?? []), r]);
  const queue = [...(children.get(pid) ?? [])];
  for (let i = 0; i < queue.length && i < 1000; i++) {
    const r = queue[i] as ProcRow;
    const head = nameOf(r.args.trim().split(/\s+/)[0] ?? '');
    if (head === 'cargo' || PREFIXES.has(head) || (head.startsWith('cargo-') && !CARGO_HELPERS.has(head))) queue.push(...(children.get(r.pid) ?? []));
    else if (!compiling(r.args) && !CARGO_HELPERS.has(head)) return true;
  }
  return false;
}

/** 語の名（path の最後の節）。 */
const nameOf = (word: string): string => word.slice(word.lastIndexOf('/') + 1);

/**
 * 引数の並び（ps の args=）が、数える重い確かめの process か。初めの語（と包みの次の語）だけを見る:
 * 引数に vitest の字を持つだけの物（pgrep -fl vitest・rg vitest・until の輪・Claude Code の Bash の包みの zsh）や、
 * path に字を含むだけの物（roster の試験の一時 folder roster-vitest-…）を数えない。
 */
export function heavyKind(args: string): HeavyKind | undefined {
  const words = args.trim().split(/\s+/);
  const head = nameOf(words[0] ?? '');
  if (head === 'cargo' || head === 'cargo-clippy') return cargoBuilds(words.slice(1)) ? 'cargo' : undefined;
  if (VITEST_NAMES.has(head)) return 'vitest';
  if (VITEST_HOSTS.has(head)) {
    const next = words.slice(1).find(w => !w.startsWith('-'));
    if (next !== undefined && (VITEST_NAMES.has(nameOf(next)) || next.includes('/node_modules/vitest/'))) return 'vitest';
  }
  return undefined;
}

/** 親をたどる段の上限（輪になった表で止まらないように）。 */
const DEPTH_MAX = 64;

/** 種ごとの、ほかの重い確かめの根の pid（自分の先祖と子孫は除く）。 */
export type HeavyCount = Record<HeavyKind, number[]>;

/** process の並びから、ほかの重い確かめを本で数える。self は自分（roster push）の pid。 */
export function countHeavy(rows: ProcRow[], self: number): HeavyCount {
  const parent = new Map(rows.map(r => [r.pid, r.ppid]));
  const kind = new Map<number, HeavyKind>();
  for (const r of rows) {
    const k = heavyKind(r.args);
    if (k !== undefined) kind.set(r.pid, k);
  }
  /** pid の先祖を近い順に（自分は入れない）。 */
  const ancestors = (pid: number): number[] => {
    const up: number[] = [];
    let at = parent.get(pid);
    while (at !== undefined && at > 0 && up.length < DEPTH_MAX && !up.includes(at)) {
      up.push(at);
      at = parent.get(at);
    }
    return up;
  };
  const mine = new Set([self, ...ancestors(self)]);
  const args = new Map(rows.map(r => [r.pid, r.args]));
  /** pid の子孫に、組んでいる process が居るか（cargo run は、組む間だけ数える。DevOps の答えの (a)。t-mjns の段 1 の PR 3）。 */
  const builds = (pid: number): boolean => rows.some(r => compiling(r.args) && ancestors(r.pid).includes(pid));
  const count: HeavyCount = { vitest: [], cargo: [] };
  for (const [pid, k] of kind) {
    if (mine.has(pid)) continue;
    const up = ancestors(pid);
    // 自分の子孫（自分の確かめと、その止めきれなかった孫）。
    if (up.includes(self)) continue;
    // 根でない（上に同じ種の当たりが在る）。
    if (up.some(a => kind.get(a) === k)) continue;
    // 組み終えて自分の binary を流しているだけの cargo run（起こしたままの server など）は数えない。
    if (k === 'cargo' && cargoRuns(args.get(pid) ?? '') && !builds(pid)) continue;
    count[k].push(pid);
  }
  for (const k of Object.keys(count) as HeavyKind[]) count[k].sort((a, b) => a - b);
  return count;
}

/**
 * push を待たせる枠: 印が付き、始まっていて、空いていない（いつまでが過ぎていないか、過ぎても内の回が流れている。AI-130 の段 7）、自分でない Key の枠
 * （Key がそのまま合う時だけ自分。Key の無い TPM メンバーには、全て他人の物）。
 */
export function holdingSlots(permits: Permit[], key: string | undefined, now: Date, held?: Held): Permit[] {
  return permits.filter(p => p.holdsPushes === true && permitStarted(p, now) && permitBusy(p, now, held) && p.key !== key);
}

/** 待ちに要る物（push.ts が ctx から作る。試験は時計と眠りを替える）。 */
export interface PushWaitDeps {
  procs: Pick<Procs, 'self' | 'list'>
  /** 割り当ての記録の folder（heavy.ts の permitsDir）。 */
  permitsDir: string
  /** 割り当てを空けない時刻を答える口を作る（見るたびに作り直す: 流れている回は待つ間に変わる。無ければ、いつまでだけで見る。heavy-hold.ts の holdOf）。 */
  held?: () => Held
  /** 自分の Key（無ければ TPM メンバー）。 */
  key: string | undefined
  /** 今の 1 分の load（試験で替える）。 */
  load: () => number
  /** 今の時刻（試験で替える）。 */
  now: () => Date
  /** 手を止めて待つ（push は sync なので、sync に待つ）。 */
  sleep: (ms: number) => void
  /** 待つ行を、その場で 1 行ずつ出す。 */
  print: (line: string) => void
}

/** 1 度見た、待つ訳（無ければ待たない）。 */
interface Reason {
  /** 待つ行の訳の字。 */
  text: string
  /** 訳が変わったかを比べる字（pid と枠）。 */
  sign: string
  /** 待たせている印の付いた枠のいつまでのうち、いちばん先（ms）。 */
  slotUntil?: number
}

/** 時刻の字（秒まで・UTC）。 */
const stamp = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;
/** 長さの字。 */
function span(ms: number): string {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} 分${s % 60 === 0 ? '' : ` ${s % 60} 秒`}` : `${s} 秒`;
}

/** load の字（小数 1 桁まで）。 */
const loadText = (load: number): string => `${Math.round(load * 10) / 10}`;

/**
 * 今、待つ訳を見る。kind は次の確かめの種（cargo・vitest でなければ undefined で、本数は数えない。ps も読まない）。
 * onUnread は、process を読めなかった（ps が答えない。数えは 0 本として流す）。onBad は、割り当ての記録に読めない行が在った（飛ばして読む）。
 */
function look(deps: PushWaitDeps, kind: HeavyKind | undefined, onUnread: () => void, onBad: (bad: string[]) => void): Reason | undefined {
  const parts: string[] = [];
  const signs: string[] = [];
  if (kind !== undefined) {
    const rows = deps.procs.list();
    if (rows === undefined) onUnread();
    const others = countHeavy(rows ?? [], deps.procs.self)[kind];
    if (others.length >= HEAVY_LIMIT[kind]) {
      parts.push(`ほかの重い確かめ（${kind} ${others.length} 本: pid ${others.join('・')}。${kind} は環境で 1 本ずつ）`);
      signs.push(`${kind}:${others.join(',')}`);
    }
  }
  // load は字に数を出すが、比べる字には入れない（30 秒ごとに数が動くたびに待つ行を出し直さない）。
  const load = deps.load();
  if (load >= PUSH_LOAD_LIMIT) {
    parts.push(`環境が混んでいる（1 分の load ${loadText(load)}。${PUSH_LOAD_LIMIT} 以上の間は待つ）`);
    signs.push('load');
  }
  const read = recordsOf(deps.permitsDir).host.readPermits();
  const tooLong = (p: Permit): boolean => Date.parse(p.until) - Date.parse(p.from) > MAX_MINUTES * 60_000;
  const permits = read.permits.filter(p => !tooLong(p));
  const bad = [...read.bad, ...read.permits.filter(tooLong).map(permitRow)];
  const at = deps.now();
  const held = deps.held?.();
  const slots = holdingSlots(permits, deps.key, at, held);
  if (slots.length > 0) {
    parts.push(`他人の割り当て（${slots.map(p => `${p.key} の「${p.what}」${p.from} 〜 ${p.until}${permitHeldOver(p, at, held) ? '（過ぎたが、内の回が流れている）' : ''}`).join('・')}）`);
    signs.push(...slots.map(permitRow));
  }
  // 読めない行は飛ばす（待つ訳にしない。local-32）。待つ訳にすると、直されるまで、全ての push が待ちの上限まで止まり、上限で 20 を返しても打ち直しでまた止まる。
  // 読めない行が印の付いた割り当てでも、待つのはその枠の間だけなので、飛ばして流す害は待たないことだけ（heavy permit・end・cancel も、読めない行を飛ばして書く。local-35）。
  // いつまでと始まりの間が MAX_MINUTES を越える行（heavy permit は書かない。いつまでを書き違えた行）も、読めない行と同じに飛ばす（上で除いた。review-1 の指摘 2）。
  if (bad.length > 0) onBad(bad);
  if (parts.length === 0) return undefined;
  const slotUntil = slots.length === 0 ? undefined : Math.max(...slots.map(p => permitEnd(p, held)));
  return { text: parts.join('・'), sign: signs.join('|'), ...(slotUntil === undefined ? {} : { slotUntil }) };
}

/** 待った結果。room は空いた（待たなかったも）、timedOut は上限を過ぎた、gaveUp は待つ訳が在ったが待たなかった（前の確かめが落ちた push）。lines は出した行（記録に残す）。 */
export type WaitResult = { kind: 'room', waitedMs: number, lines: string[] } | { kind: 'timedOut' | 'gaveUp', waitedMs: number, lines: string[], reason: string };

/**
 * push 1 回の待ち。確かめ 1 つの前ごとに room を呼ぶ。待ちの上限は、push 1 回で待った長さを合わせて WAIT_LIMIT_MS。
 * 上限の時刻が、待たせている印の付いた枠のいつまでより前なら、1 度だけそのいつまでまで延ばす（60 分の枠の始まった直後の push が、
 * 先に数で待っていても、枠の終わりの前に止まらないため。続けて置かれた次の枠の分は延ばさない。review-2 の提案 2）。待たせる枠は MAX_MINUTES の内の物だけ（look）なので、延ばすのも今から長くても 60 分（local-32）。
 */
export class PushWait {
  /** 待てる残り（ms）。 */
  private budget = WAIT_LIMIT_MS;
  private extended = false;
  /** ps が読めなかったと、もう出したか。 */
  private unreadSaid = false;
  /** 割り当ての記録の読めない行を、もう出したか。 */
  private badSaid = false;
  /** push 1 回で待った長さ（ms）。 */
  waitedMs = 0;
  /** 出した行（記録に残す）。 */
  readonly lines: string[] = [];

  private readonly deps: PushWaitDeps;

  constructor(deps: PushWaitDeps) {
    this.deps = deps;
  }

  private say(line: string): void {
    this.lines.push(line);
    this.deps.print(line);
  }

  /**
   * 次の確かめ（名・種）を流してよくなるまで待つ。kind は確かめの種（cargo・vitest。ほかは undefined で、load と割り当てだけを見る）。
   * timedOutBefore は、この push で前に時間切れで止めた確かめの名（直前の物に限らない。t-7pju の review-4 の提案）。
   * giveUp は、前の確かめが落ちた（もう push しない）印。待つ訳が在れば待たずに gaveUp を返す（時間切れの孫 1 本の残り物でも 60 分待ってから 10 を返さないため。local-11 の review-1 の指摘 1）。
   */
  room(next: string, kind?: HeavyKind, timedOutBefore: string[] = [], giveUp: boolean | (() => boolean) = false): WaitResult {
    // giveUp が関数なら、待つ間も数え直すたびに見る（横の列の確かめが、主の列の待ちの間に落ちることがある。local-28 の review-9 の指摘 2）。
    const given = (): boolean => typeof giveUp === 'function' ? giveUp() : giveUp;
    // ps が読めない時は、待たずに流し、push 1 回に 1 度だけそう出す（黙って数えずに流すと、重なっても訳を追えない。review-3 の提案 3）。
    // 待たない訳: ps が壊れたままだと、全ての push が止まる。CPU の割り当ては見る。
    const unread = (): void => {
      if (this.unreadSaid) return;
      this.unreadSaid = true;
      this.say(`process を数えられなかった（ps が答えない）。vitest・cargo は数えずに、次の確かめ ${next} を流す（push を待たせる割り当ては見る）`);
    };
    // 割り当ての記録の読めない行は、飛ばして読み、push 1 回に 1 度だけ数と初めの行を出す（local-32。黙って飛ばすと、印の付いた枠の書き損じに誰も気づかない）。
    const bad = (rows: string[]): void => {
      if (this.badSaid) return;
      this.badSaid = true;
      this.say(`割り当ての記録（${join(this.deps.permitsDir, PERMITS_FILE)}）の読めない行 ${rows.length} つを飛ばして読む（初めの行: ${clipBadLine(rows[0] ?? '')}）。push を待たせる印は読めた行だけで見る。DevOps Engineer メンバーに roster heavy list の「読めない行」を直してもらう`);
    };
    const hint = timedOutBefore.length === 0 ? '' : `（前の確かめ ${timedOutBefore.join('・')} は時間切れで止めた。止めきれなかった孫は親が替わるので、その残り物を数えていることがある。ps -p <pid> で見る）`;
    const looked = (): Reason | undefined => {
      const r = look(this.deps, kind, unread, bad);
      return r === undefined || hint === '' || !r.text.startsWith('ほかの重い確かめ') ? r : { ...r, text: `${r.text}${hint}` };
    };
    let reason = looked();
    if (reason === undefined) return { kind: 'room', waitedMs: 0, lines: [] };
    if (given()) return { kind: 'gaveUp', waitedMs: 0, lines: [...this.lines], reason: reason.text };
    const start = this.deps.now().getTime();
    let shown: string | undefined;
    let shownAt = 0;
    for (;;) {
      const at = this.deps.now().getTime();
      if (reason.slotUntil !== undefined && !this.extended && reason.slotUntil > at + this.budget) {
        this.budget = reason.slotUntil - at;
        this.extended = true;
      }
      const left = this.budget;
      if (left <= 0) {
        const waited = at - start;
        this.waitedMs += waited;
        const line = `push していない: 待ちの上限を過ぎた（この push で ${span(this.waitedMs)}待った。待たせた物: ${reason.text}）。もう 1 度 roster push を裏で起こす。2 度続けば roster ask tpm で知らせる`;
        this.lines.push(line);
        return { kind: 'timedOut', waitedMs: waited, lines: [...this.lines], reason: reason.text };
      }
      if (reason.sign !== shown || at - shownAt >= NOTE_EVERY_MS) {
        this.say(`待つ: ${reason.text}。次の確かめ ${next} の前。${RECOUNT_MS / 1000} 秒おきに数え直す（上限 ${stamp(at + left)}）`);
        shown = reason.sign;
        shownAt = at;
      }
      const step = Math.min(RECOUNT_MS, left);
      this.deps.sleep(step);
      const after = this.deps.now().getTime();
      this.budget -= after - at;
      const again = looked();
      if (again === undefined) {
        const waited = after - start;
        this.waitedMs += waited;
        this.say(`空いた: ${span(waited)}待った。${next} を流す`);
        return { kind: 'room', waitedMs: waited, lines: [...this.lines] };
      }
      reason = again;
      if (typeof giveUp === 'function' && giveUp()) {
        const waited = after - start;
        this.waitedMs += waited;
        return { kind: 'gaveUp', waitedMs: waited, lines: [...this.lines], reason: reason.text };
      }
    }
  }
}
