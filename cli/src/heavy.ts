// CPU負荷が高い試し（前の名「重い試し」）の許しの記録（roster を動かす環境に 1 つ: 状態の folder の親の load-permits.md。台帳の folder ledger/ の隣）。
// 許しは「同時に 1 人」。前は DevOps Engineer メンバーが「読む → 空きを判じる → 行を書く」を手でしていて、読むのと書くのの間に鍵が無く、
// project ごとに DevOps Engineer メンバーが居ると、2 人が同じ時に空きと読んで 2 人とも許しえた（t-u523）。
// ここでは、鍵（隣の load-permits.lock）を取ってから読み・確かめ・書きを 1 手でする。file の名と行の形は、手で書いていた時のまま。
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Context } from './context.ts';
import { alive, dropLock, lockHolder, newLockOwner, tryTakeLock } from './owned-lock.ts';
import { TpmError } from './skill-sets.ts';

/** 許しの記録の file の名。 */
export const PERMITS_FILE = 'load-permits.md';
/** 読み書きの間だけ持つ鍵の名（記録の隣の folder。owned-lock.ts）。 */
export const PERMITS_LOCK = 'load-permits.lock';
/** 許しの長さの上限（分）。protocol.md の「許しは長くても 60 分」。 */
export const MAX_MINUTES = 60;
/**
 * load の線（1 分の load average）。これ以上なら、今からの枠を許さない・始めない（protocol.md の「roster を動かす環境の負荷」の「load の線」）。
 * 線の持ち主は DevOps Engineer メンバーで、命令は字に添えるだけで判じない。替える時は protocol.md と同じ PR で替える（t-9eh8）。
 */
export const LOAD_LIMIT = 50;
// メンバーの側の線（t-mjns。`roster heavy run` と、共有の口を開く撮りが当てる）。持ち主は LOAD_LIMIT と同じく DevOps Engineer メンバーで、
// 替える時は protocol.md の「roster を動かす環境の負荷」と同じ PR で替える（試験が protocol.md の字と照らす）。
// 道具が当てるのは、メンバーが自分に当てていた線（始める 50・短い物の線・同時 1 本）だけで、許す・待たせるの判じは heavy permit・hold に残る（R20）。
/** 短い物の 1 回の長さの上限（秒）。前の回がこれより短い時だけ、許し無しで流せる。 */
export const SHORT_SECONDS = 60;
/** 短い物を数える窓（分）。 */
export const SHORT_WINDOW_MINUTES = 30;
/** 窓の内に流せる短い物の回数（種を合わせて・Key ごと。撮りも入る）。 */
export const SHORT_COUNT = 3;
/** 短い物を流してよい 1 分の load の上限（これ以上なら流さない）。 */
export const SHORT_LOAD = 20;
/** push の外で手で流す同じ種（cargo・vitest など）の、同時の本数の上限（ほかの物がこの数以上なら流さない。push の中の HEAVY_LIMIT とは別の線）。 */
export const HAND_LIMIT = 1;
/** 終わりの行の無い回を、流れている物と見る長さ（分）。許しの上限に余りを足した長さ。過ぎたら終わった物（長さ不明）と読む。 */
export const RUNNING_MAX_MINUTES = 90;
/** 先の枠を約束できる長さ（時間）。日や年を打ち違えた始まりを断る。 */
export const MAX_AHEAD_HOURS = 24;
/**
 * 許しの枠の種の欄（kind=）に書ける種（t-mjns 段 2）。roster heavy run の型の表の種と同じ名（heavy-kind.ts の RunKind はこの並びから作る）。
 * 撮り（shot）は入れない（撮りは枠の回数に数えず、今の短い物の数えのまま）。
 */
export const PERMIT_KINDS = ['cargo', 'vitest', 'playwright', 'image', 'script'] as const;
/** 種の欄で、型の表の名と読み替えて受ける別の名（Director の指示の字 container は image）。 */
export const KIND_ALIASES: Readonly<Record<string, (typeof PERMIT_KINDS)[number]>> = { container: 'image' };
/** 回数の欄（runs=・per30=）の上限。 */
export const MAX_RUNS = 99;
/** per30 の窓（分）。流す時刻からさかのぼる、すべる窓。 */
export const PER30_MINUTES = 30;
/** 鍵が空くのを待つ長さ（ms）。鍵を持つのは読み書きの間だけなので、ふつうはすぐ空く。 */
export const LOCK_WAIT_MS = 5000;
/** 鍵を取り直す間（ms）。 */
const LOCK_STEP_MS = 20;
/** 記録の頭に置く 1 行（手で読む人に、書く道を知らせる）。 */
export const PERMITS_HEAD = '<!-- CPU負荷が高い試しの許しの記録。roster heavy permit・end・cancel が書く。手で書き足さない（2 人が同じ時に許しうる。t-u523） -->';

/** 許しの 1 行。時刻は UTC の ISO 8601。 */
export interface Permit {
  /** 枠の始まり（流してよくなる時刻。--start が無ければ許した時刻と同じ）。 */
  from: string
  /** いつまで。 */
  until: string
  /** 許した DevOps Engineer メンバーの project の名。 */
  project: string
  /** 流すメンバーの Key。 */
  key: string
  /** 何を流すか。 */
  what: string
  /**
   * push を待たせる印（t-7pju）。roster push は、印の付いた他人の始まった枠の間、確かめを流さずに待つ（push-wait.ts）。
   * 印を付けるのは DevOps Engineer メンバーで、push を止めるべき枠（e2e 一式など）を許す時に `heavy permit --holds-pushes` で付ける。
   */
  holdsPushes?: true
  /**
   * 素で打つ印（t-mjns）。枠の間だけ、guard は素で打った重い命令（cargo・vitest など）を止めずに通す（roster heavy run が落ちて流せない時の逃げ道）。
   * 印を付けるのは DevOps Engineer メンバーで、`heavy permit --raw` で付ける。メンバーが自分で外す旗は作らない。
   */
  raw?: true
  /** 枠の内として流してよい種（t-mjns 段 2。無ければ種を問わない）。外の種は、枠が無いものとして短い物の線で判じる。 */
  kinds?: (typeof PERMIT_KINDS)[number][]
  /** 枠の内の全部の回の上限（打ち直し・落ちた回・名指しの回を含む。撮りは数えない）。 */
  runs?: number
  /** 流す時刻から PER30_MINUTES 分さかのぼる、すべる窓の内の回の上限。 */
  per30?: number
}

/** 記録の file を置く folder: 状態の folder の親（本番は ~/.local/state/roster）。$ROSTER_STATE を一時の folder にした試験は、記録も鍵も一時の folder に閉じる。 */
export const permitsDir = (ctx: Pick<Context, 'state'>): string => dirname(ctx.state.dir);

/** 行の形: `- <始まり> 〜 <いつまで> | <project> | <Key> | <何を>`。 */
const ROW = /^- (\S+) 〜 (\S+) \| (.*?) \| (.*?) \| (.*)$/;

/**
 * push を待たせる印の、行の終わりの字（`- 始まり 〜 いつまで | project | Key | 何を | push を待たせる`）。
 * 前の版の読み手は ROW の「何を」を終わりまで取るので、この字を「何を」の続きに読み、書き直す時もそのまま残す（行の形を崩さない）。
 * うっかりの印を防ぐため、--what は ` | ` を含む字を断る（commands/heavy.ts の oneLine）。
 */
export const HOLDS_PUSHES_MARK = ' | push を待たせる';

/**
 * 素で打つ印の、行の終わりの字（push を待たせる印と並べる時は、その前に置く: `… | 何を | 素で打つ | push を待たせる`）。
 * 前の版の読み手は、push を待たせる印と同じく「何を」の続きに読み、行の形は崩れない。
 */
export const RAW_MARK = ' | 素で打つ';

/**
 * 種と回数の欄（`kind=cargo,vitest runs=15 per30=8`。書いた物だけ）。無ければ空。
 * 欄は「何を」の直後・印の前に置く（`… | 何を | kind=… runs=… per30=… | 素で打つ | push を待たせる`）。前の版の読み手は印を行の終わりの字で
 * 見分けるので、欄を印の後ろに置くと印を読み落とす。前に置けば、前の版は欄を「何を」の続きに読み、印は読める（Director の答え）。
 */
export function limitsText(p: Pick<Permit, 'kinds' | 'runs' | 'per30'>): string {
  const parts = [
    ...(p.kinds === undefined ? [] : [`kind=${p.kinds.join(',')}`]),
    ...(p.runs === undefined ? [] : [`runs=${p.runs}`]),
    ...(p.per30 === undefined ? [] : [`per30=${p.per30}`]),
  ];
  return parts.join(' ');
}

/** 許しを記録の 1 行にする。 */
export const permitRow = (p: Permit): string => `- ${p.from} 〜 ${p.until} | ${p.project} | ${p.key} | ${p.what}${limitsText(p) === '' ? '' : ` | ${limitsText(p)}`}${p.raw === true ? RAW_MARK : ''}${p.holdsPushes === true ? HOLDS_PUSHES_MARK : ''}`;

/** 欄の段の頭（「何を」の後ろの段がこれで始まれば欄と読む）。 */
const LIMIT_HEAD = /^(kind|runs|per30)=/;

/** 種の名を型の表の名にする（別の名は読み替える）。知らない名なら undefined。 */
export function permitKind(name: string): (typeof PERMIT_KINDS)[number] | undefined {
  return (PERMIT_KINDS as readonly string[]).includes(name) ? name as (typeof PERMIT_KINDS)[number] : KIND_ALIASES[name];
}

/** 回数の欄の字を読む（1〜MAX_RUNS の整数）。違えば undefined。 */
const countOf = (text: string): number | undefined => /^[1-9]\d?$/.test(text) && Number(text) <= MAX_RUNS ? Number(text) : undefined;

/**
 * 欄の段を読む。読めない段（知らない欄・同じ欄が 2 つ・種の名が違う・回数が 1〜99 の整数でない・per30 が runs より多い）は undefined
 * （行をみな読めない行にして、締まる側に倒す。review-14 の指摘 3）。
 */
export function readLimits(text: string): Pick<Permit, 'kinds' | 'runs' | 'per30'> | undefined {
  const out: Pick<Permit, 'kinds' | 'runs' | 'per30'> = {};
  for (const part of text.trim().split(/\s+/)) {
    const [name, value, extra] = part.split('=');
    if (value === undefined || extra !== undefined || value === '') return undefined;
    if (name === 'kind' && out.kinds === undefined) {
      const kinds = value.split(',').map(permitKind);
      if (kinds.some(k => k === undefined)) return undefined;
      out.kinds = [...new Set(kinds as (typeof PERMIT_KINDS)[number][])];
    }
    else if (name === 'runs' && out.runs === undefined) {
      out.runs = countOf(value);
      if (out.runs === undefined) return undefined;
    }
    else if (name === 'per30' && out.per30 === undefined) {
      out.per30 = countOf(value);
      if (out.per30 === undefined) return undefined;
    }
    else return undefined;
  }
  if (out.runs !== undefined && out.per30 !== undefined && out.per30 > out.runs) return undefined;
  return out;
}

/** 秒までの UTC の時刻（`2026-12-23T13:41:00Z`。手で書いていた行と同じ形）。 */
const stamp = (date: Date): string => `${date.toISOString().slice(0, 19)}Z`;

/** 記録と引数で受ける時刻の形: UTC を明示した ISO 8601（`2026-12-23T13:41:00Z`。秒の小数は在ってよい）。 */
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * UTC を明示した、実在する時刻の字を ms にする。違えば undefined。
 * `Z` の無い字は受けない: Date がその環境の時刻帯で読み、JST では 9 時間早い時刻になって、効いている許しを過ぎたと読み違える。
 * 実在しない日時（2 月 30 日など）も受けない（Date は次の月へ繰り上げて読む）。
 */
export function utcTime(text: string): number | undefined {
  if (!UTC_TIME.test(text)) return undefined;
  const ms = Date.parse(text);
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 19) !== text.slice(0, 19) ? undefined : ms;
}

/**
 * 頼み直してよくなる時刻（`heavy hold`・`wait heavy` の `--until`）を読む。UTC の形でない・今より前・今から MAX_AHEAD_HOURS 時間＋MAX_MINUTES 分より先は断る
 * （打ち違えた日付が答え・状態の字に載らないように。`givePermit` の start の確かめと揃える。t-9eh8 の review-5）。
 */
export function retryTime(text: string, now: Date): number {
  const until = utcTime(text);
  if (until === undefined) throw new TpmError(`--until に、頼み直してよくなる時刻を UTC の形（例 2026-12-23T14:00:00Z）で書いてください: ${JSON.stringify(text)}`);
  const second = Math.floor(now.getTime() / 1000) * 1000;
  if (until < second) throw new TpmError(`--until（${text}）が今（${now.toISOString().slice(0, 19)}Z）より前です。もう頼み直してよい時刻なので、待たずに頼み直してください`);
  // 上限は、permit が 10 の時に出す空く時刻（先の枠のいつまで）の取りうる上限と揃える（review-6 の指摘 4）。
  if (until > second + MAX_AHEAD_HOURS * 3600_000 + MAX_MINUTES * 60_000) throw new TpmError(`--until（${text}）が今から ${MAX_AHEAD_HOURS} 時間 ${MAX_MINUTES} 分より先です。日付を確かめてください`);
  return until;
}

/** 許しがまだ効いているか（いつまでが過ぎていない）。 */
export const permitOpen = (p: Permit, now: Date): boolean => Date.parse(p.until) > now.getTime();

/** 枠がもう始まったか（始まりが今か、今より前）。 */
export const permitStarted = (p: Permit, now: Date): boolean => Date.parse(p.from) <= now.getTime();

/**
 * 記録を読む。permits は読めた行、bad は `- ` で始まるのに形の違う行（時刻が UTC の形でない・実在しない・いつまでが始まりより後でない行も）。file が無ければどちらも空。
 * `- ` で始まらない行（頭の 1 行・空の行）は読み飛ばす。
 */
export function readPermits(dir: string): { permits: Permit[], bad: string[] } {
  let text: string;
  try {
    text = readFileSync(join(dir, PERMITS_FILE), 'utf8');
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { permits: [], bad: [] };
    throw e;
  }
  const permits: Permit[] = [];
  const bad: string[] = [];
  for (const line of text.split('\n').map(l => l.trimEnd())) {
    if (!line.startsWith('- ')) continue;
    const [, from, until, project, key, what] = ROW.exec(line) ?? [];
    const [start, end] = [utcTime(from ?? ''), utcTime(until ?? '')];
    if (from === undefined || until === undefined || project === undefined || key === undefined || what === undefined || start === undefined || end === undefined || end <= start) bad.push(line);
    else {
      const marked = what.endsWith(HOLDS_PUSHES_MARK);
      const rest = marked ? what.slice(0, -HOLDS_PUSHES_MARK.length) : what;
      const raw = rest.endsWith(RAW_MARK);
      const body = raw ? rest.slice(0, -RAW_MARK.length) : rest;
      // 「何を」の後ろの段が欄の頭で始まれば欄と読み、読めなければ行を読めない行にする（緩む側に倒さない）。
      const cut = body.lastIndexOf(' | ');
      const tail = cut < 0 ? undefined : body.slice(cut + 3).trim();
      const limits = tail !== undefined && LIMIT_HEAD.test(tail) ? readLimits(tail) : {};
      if (limits === undefined) bad.push(line);
      else {
        const what = (tail !== undefined && LIMIT_HEAD.test(tail) ? body.slice(0, cut) : body).trim();
        permits.push({ from, until, project: project.trim(), key: key.trim(), what, ...limits, ...(raw ? { raw: true as const } : {}), ...(marked ? { holdsPushes: true as const } : {}) });
      }
    }
  }
  return { permits, bad };
}

/** 記録を書き直す。書きかけを読ませないように、隣に書いてから名を替える。 */
function writePermits(dir: string, permits: Permit[]): void {
  const file = join(dir, PERMITS_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${[PERMITS_HEAD, ...permits.map(permitRow)].join('\n')}\n`);
  renameSync(tmp, file);
}

/**
 * 記録の鍵を取って run を動かし、手放す。持ち主の process がもう居ない鍵は取り直す。
 * 居る間は少し待って取り直す。取り直すたびに、その前に上限を見る: 初めの 1 回で取れず、waitMs を過ぎたら、
 * 鍵が空いていても run を動かさずに止まる（待つ間に空いた鍵・持ち主の居ない鍵を片付けた後も同じ）。
 */
export function withPermitsLock<T>(dir: string, run: () => T, waitMs = LOCK_WAIT_MS): T {
  return withDirLock(dir, PERMITS_LOCK, '許しの記録', run, waitMs);
}

/** withPermitsLock の中身: dir の中の name の鍵を取って run を動かし、手放す（heavy-runs.ts の流した記録の鍵も同じ形。what は誤りの字に出す記録の名）。 */
export function withDirLock<T>(dir: string, name: string, what: string, run: () => T, waitMs = LOCK_WAIT_MS): T {
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, name);
  const owner = newLockOwner();
  const deadline = Date.now() + waitMs;
  let holder = 'ほかの命令が持っていた';
  for (let tries = 0; ; tries++) {
    if (tries > 0 && Date.now() >= deadline) throw new TpmError(`${what}の鍵（${lock}）を、${waitMs} ms の内に取れませんでした（${holder}）。何も書いていません。少し待って、同じ命令を打ち直してください`);
    if (tryTakeLock(lock, owner, String(process.pid))) break;
    const held = lockHolder(lock);
    // 今消えた・空（持ち主が手放す途中）なら、すぐ取り直す。
    if (held === undefined) continue;
    const pid = Number(held.text);
    holder = `pid ${held.text} が持っていた。何度打っても止まるなら、ps -p ${held.text} で roster の命令かを確かめる`;
    // 持ち主の process がもう居ない鍵は、見た印だけを消して取り直す。
    if (!Number.isInteger(pid) || !alive(pid)) dropLock(lock, held.owner);
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Math.min(LOCK_STEP_MS, deadline - Date.now())));
  }
  try {
    return run();
  }
  finally {
    dropLock(lock, owner);
  }
}

/** 読めない行が在れば、何も書かずに止まる（空きと読み違えない）。 */
function requireReadable(dir: string, bad: string[]): void {
  if (bad.length > 0) throw new TpmError(`許しの記録（${join(dir, PERMITS_FILE)}）に読めない行があります。何も書いていません。行を「- <始まり（UTC）> 〜 <いつまで（UTC）> | <project> | <メンバーの Key> | <何を>」の形に直すか消してから、打ち直してください:\n${bad.join('\n')}`);
}

/** 始まり（ms）から length（ms）の枠と、時刻の重なる許し。端が接するだけ（前の枠のいつまでと、次の枠の始まりが同じ）なら重ならない。 */
const overlapping = (permits: Permit[], start: number, length: number): Permit[] =>
  permits.filter(p => Date.parse(p.from) < start + length && Date.parse(p.until) > start);

/**
 * start（ms）から後で、length（ms）の枠がどの許しとも重ならない、いちばん早い始まり。空くのは、どれかの許しが終わる時だけなので、いつまでを順に試す。
 * 行に書く時刻は秒までなので、秒に切り上げる（手で書いた行のいつまでに小数が在ると、切り捨てた始まりはまた重なる）。
 */
function nextFree(permits: Permit[], start: number, length: number): number {
  const ends = permits.map(p => Math.ceil(Date.parse(p.until) / 1000) * 1000).filter(t => t > start).sort((a, b) => a - b);
  return ends.find(t => overlapping(permits, t, length).length === 0) ?? start;
}

/** 許しを頼んだ結果。given は書いた許し、busy は時刻の重なる許しが在って書かなかった（holding がその行、free は同じ長さの枠が空く、いちばん早い始まり）。 */
export type PermitResult = { kind: 'given', permit: Permit } | { kind: 'busy', holding: Permit[], free: string };

/**
 * 鍵の中で、start（ms。無ければ今）から minutes 分の枠が、過ぎていないどの許しとも重ならなければ 1 行書く（過ぎた行は消し、始まりの順に並べる）。
 * 重なれば何も書かずに busy を返す。同じ時に何人が打っても、重なる枠で given が返るのは 1 人だけ。
 * 今より前の start は断る: 消した枠と同じ始まりで許し直せると、打ち直した end が後の許しを消しうる（removePermit）。
 */
export function givePermit(dir: string, ask: { project: string, key: string, what: string, minutes: number, start?: number, holdsPushes?: boolean, raw?: boolean } & Pick<Permit, 'kinds' | 'runs' | 'per30'>, now: () => Date, waitMs = LOCK_WAIT_MS): PermitResult {
  return withPermitsLock(dir, () => {
    const { permits, bad } = readPermits(dir);
    requireReadable(dir, bad);
    // 時刻は鍵の中で読む（鍵を待った後の今で、空きと長さを決める）。
    const at = now();
    // 行の時刻は秒までなので、秒に揃えてから比べる。
    const second = Math.floor(at.getTime() / 1000) * 1000;
    const start = ask.start === undefined ? second : Math.floor(ask.start / 1000) * 1000;
    if (start < second) throw new TpmError(`--start（${stamp(new Date(start))}）が今（${stamp(at)}）より前です。何も書いていません。今から流すなら --start を外してください`);
    if (start > second + MAX_AHEAD_HOURS * 3600_000) throw new TpmError(`--start（${stamp(new Date(start))}）が今（${stamp(at)}）から ${MAX_AHEAD_HOURS} 時間より先です。何も書いていません。日付を確かめてください`);
    const length = ask.minutes * 60_000;
    const live = permits.filter(p => permitOpen(p, at));
    const holding = overlapping(live, start, length);
    if (holding.length > 0) return { kind: 'busy', holding, free: stamp(new Date(nextFree(live, start, length))) };
    const limits = { ...(ask.kinds === undefined ? {} : { kinds: ask.kinds }), ...(ask.runs === undefined ? {} : { runs: ask.runs }), ...(ask.per30 === undefined ? {} : { per30: ask.per30 }) };
    const permit: Permit = { from: stamp(new Date(start)), until: stamp(new Date(start + length)), project: ask.project, key: ask.key, what: ask.what, ...limits, ...(ask.raw === true ? { raw: true as const } : {}), ...(ask.holdsPushes === true ? { holdsPushes: true as const } : {}) };
    writePermits(dir, [...live, permit].sort((a, b) => Date.parse(a.from) - Date.parse(b.from)));
    return { kind: 'given', permit };
  }, waitMs);
}

/** 消し方。end は始まった枠（流すメンバーが早く止めた時）、cancel は始まる前の枠（約束の取り消し）。 */
export type Removal = 'end' | 'cancel';

/**
 * 鍵の中で、Key と始まりの両方が合い、消し方に合う行を消す（end は始まった枠だけ、cancel は始まる前の枠だけ）。消した行を返す。
 * 合う行が無ければ、記録を書き替えない（過ぎた行は、次の permit が消す）。
 * Key だけでは消さない: 遅れて届いた「止めた」の知らせで、同じ Key の後の許し（同じメンバーの次の枠・別の project の同じ Key）を消すと、
 * その後の頼みが通ってCPU負荷が高い試しが重なる。いつまででも名指さない: 早く消した後に許し直した枠は、前の枠と同じいつまでになりうる。
 * 始まりは枠ごとに違うので、これが枠を名指す（枠は重ならず、始まった後に消した枠の始まりは今より前なので、許し直しても同じにならない）。
 * 消し方を分けるのは、始まる前に取り消した枠を、同じ Key・同じ始まりで約束し直せるため: 分けないと、遅れた取り消しの打ち直しが、
 * 始まった後の（流している最中の）枠を消し、別の頼みが通って重なる。分ければ、消えうるのは始まる前の枠だけで、流すメンバーが始まりの時刻に
 * roster heavy list で自分の枠を見て気づく。
 */
export function removePermit(dir: string, removal: Removal, slot: { key: string, from: number }, now: () => Date, waitMs = LOCK_WAIT_MS): Permit[] {
  return withPermitsLock(dir, () => {
    const { permits, bad } = readPermits(dir);
    requireReadable(dir, bad);
    const at = now();
    const live = permits.filter(p => permitOpen(p, at));
    const hit = (p: Permit): boolean => p.key === slot.key && utcTime(p.from) === slot.from && permitStarted(p, at) === (removal === 'end');
    const removed = live.filter(hit);
    if (removed.length > 0) writePermits(dir, live.filter(p => !hit(p)));
    return removed;
  }, waitMs);
}
