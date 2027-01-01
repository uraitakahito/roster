// CPU負荷が高い試し（前の名「重い試し」）の割り当ての記録（roster を動かす環境に 1 つ: 状態の folder の親の load-permits.md。台帳の folder ledger/ の隣）。
// 割り当ては「同時に 1 人」（軽い割り当てだけは、別の Key の軽い割り当て 1 つと重ねてよい。local-5）。前は DevOps Engineer メンバーが「読む → 空きを判じる → 行を書く」を手でしていて、読むのと書くのの間に鍵が無く、
// project ごとに DevOps Engineer メンバーが居ると、2 人が同じ時に空きと読んで 2 人とも許しえた（t-u523）。
// ここでは、鍵（隣の load-permits.lock）を取ってから読み・確かめ・書きを 1 手でする。file の名と行の形は、手で書いていた時のまま。
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Context } from './context.ts';
import { permitCopy, queueMirror } from './heavy-outbox.ts';
import { readPath, refuseOnServicePath } from './heavy-path.ts';
import { alive, dropLock, lockHolder, newLockOwner, tryTakeLock } from './owned-lock.ts';
import { TpmError } from './skill-sets.ts';

/** 割り当ての記録の file の名。 */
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
 * roster heavy run の型の表の種（heavy-kind.ts の RunKind はこの並びから作る）。割り当ての回数に数える回の種。撮り（shot）は入れない
 * （撮りは roster chrome の回で、枠の回数に数えず、今の短い物の数えのまま）。
 */
export const RUN_KINDS = ['cargo', 'vitest', 'playwright', 'image', 'script', 'blender'] as const;
/**
 * CPU の割り当ての種の欄（kind=）に書ける種（t-mjns 段 2）。型の表の種と、撮りだけの軽い割り当ての種 shot（local-91 の B-2。Director が前の答え
 * 「撮りは種に足さない」を覆した。shot を読める roster が本体に pull された後から置く）。
 */
export const PERMIT_KINDS = [...RUN_KINDS, 'shot'] as const;
/** 種の欄で、型の表の名と読み替えて受ける別の名（Director の指示の字 container は image）。 */
export const KIND_ALIASES: Readonly<Record<string, (typeof PERMIT_KINDS)[number]>> = { container: 'image' };
/**
 * 軽い割り当て（local-5。HUMAN の決め「軽い割り当ては重ねてよい」・線の持ち主の共通の DevOps の線）に書ける種。shot は撮りだけの軽い割り当て（local-91 の B-2）。
 * ほかの種の軽い割り当ての内の撮りも、今までどおり通る。
 */
export const LIGHT_KINDS = ['cargo', 'vitest', 'playwright', 'shot'] as const;
/** 重ねてよい軽い割り当ての数（3 つ目は待たせる）。 */
export const LIGHT_MAX = 2;
/** 軽い割り当てを重ねる時の load の線: 2 つ目の割り当てを置く時（鍵の中で読む）と、重なっている間の各回の前（これ以上なら待つ）。 */
export const LIGHT_LOAD = 20;
/** 重なっている間に、後から始まった枠の回を止める load の線（これを越えたら止める）。 */
export const LIGHT_STOP_LOAD = 40;
/** 軽い割り当ての内の 1 回の長さの上限（秒）。越えたら止める。 */
export const LIGHT_RUN_SECONDS = 300;
/** 回数の欄（runs=・per30=）の上限。 */
export const MAX_RUNS = 99;
/** per30 の窓（分）。流す時刻からさかのぼる、すべる窓。 */
export const PER30_MINUTES = 30;
/** 鍵が空くのを待つ長さ（ms）。鍵を持つのは読み書きの間だけなので、ふつうはすぐ空く。 */
export const LOCK_WAIT_MS = 5000;
/** 鍵を取り直す間（ms）。 */
const LOCK_STEP_MS = 20;
/** 記録の頭に置く 1 行（手で読む人に、書く道を知らせる）。 */
export const PERMITS_HEAD = '<!-- CPU負荷が高い試しの割り当ての記録。roster heavy permit・end・cancel が書く。手で書き足さない（2 人が同じ時に割り当てることがある。t-u523） -->';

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
  /**
   * 軽い割り当ての印（local-5）。ほかの Key の軽い割り当て 1 つと時刻を重ねてよい（重なる間は LIGHT_LOAD・LIGHT_STOP_LOAD の線）。種の欄が要り、種は LIGHT_KINDS だけ。
   * 印を付けるのは DevOps Engineer メンバーで、`heavy permit --light` で付ける。
   */
  light?: true
  /**
   * 名指しの割り当ての印（local-91 の C）。DevOps Engineer メンバーが「重なる間の回は軽い形で流す」条件で名指した割り当てで、軽い割り当てか別の名指しの割り当て
   * 1 つと重ねてよい。重なる間の回は軽い形だけ・1 回 PAIR_RUN_MINUTES 分まで。種の欄が要り、種は LIGHT_KINDS だけ。`heavy permit --pair` で付ける。
   */
  pair?: true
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
 * 前のバージョンの読み手は ROW の「何を」を終わりまで取るので、この字を「何を」の続きに読み、書き直す時もそのまま残す（行の形を崩さない）。
 * うっかりの印を防ぐため、--what は ` | ` を含む字を断る（commands/heavy.ts の oneLine）。
 */
export const HOLDS_PUSHES_MARK = ' | push を待たせる';

/**
 * 素で打つ印の、行の終わりの字（push を待たせる印と並べる時は、その前に置く: `… | 何を | 素で打つ | push を待たせる`）。
 * 前のバージョンの読み手は、push を待たせる印と同じく「何を」の続きに読み、行の形は崩れない。
 */
export const RAW_MARK = ' | 素で打つ';

/**
 * 軽い割り当ての印の字。「何を」と種の欄の間に置く（`… | 何を | 軽い | kind=cargo runs=10 | 素で打つ`）。前のバージョンの読み手は終わりの段を欄と読むので、
 * 印を欄の後ろに置くと欄を「何を」の続きに読み落とし、種の無い枠と読んで緩む。間に置けば、前のバージョンは印を「何を」の続きに読み、種と回数は読め、
 * 重い割り当てとして重ねない（締まる側。plan-1 の 2 章 1）。
 */
export const LIGHT_MARK = ' | 軽い';
/** 名指しの割り当ての印の字（local-91 の C）。軽い割り当ての印と同じ所に置く。前のバージョンは印を「何を」の続きに読み、重い割り当てとして重ねない（締まる側）。 */
export const PAIR_MARK = ' | 名指し';
/** 名指しの割り当てが重なる間に始めた回の長さの上限（分）。resource-scheduler の線の組の pairRunMinutes と同じ値。 */
export const PAIR_RUN_MINUTES = 10;

/** 重ねてよい割り当てか（軽い割り当てか名指しの割り当て。local-91 の C）。 */
export const joinable = (p: Permit): boolean => p.light === true || p.pair === true;

/**
 * 種と回数の欄（`kind=cargo,vitest runs=15 per30=8`。書いた物だけ）。無ければ空。
 * 欄は「何を」の直後・印の前に置く（`… | 何を | kind=… runs=… per30=… | 素で打つ | push を待たせる`）。前のバージョンの読み手は印を行の終わりの字で
 * 見分けるので、欄を印の後ろに置くと印を読み落とす。前に置けば、前のバージョンは欄を「何を」の続きに読み、印は読める（Director の答え）。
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
export const permitRow = (p: Permit): string => `- ${p.from} 〜 ${p.until} | ${p.project} | ${p.key} | ${p.what}${p.light === true ? LIGHT_MARK : p.pair === true ? PAIR_MARK : ''}${limitsText(p) === '' ? '' : ` | ${limitsText(p)}`}${p.raw === true ? RAW_MARK : ''}${p.holdsPushes === true ? HOLDS_PUSHES_MARK : ''}`;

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
 * （行を全て読めない行にして、締まる側に倒す。review-14 の指摘 3）。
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

/**
 * 許しがまだ効いているか（いつまでが過ぎていない）。いつまでは「新しく回を始めるのを止める時刻」で、回を始めてよいかはこれで見る（AI-130 の段 7）。
 * 割り当てが空いたか（次の割り当てを置けるか・重なる相手か）は permitBusy で見る。
 */
export const permitOpen = (p: Pick<Permit, 'until'>, now: Date): boolean => Date.parse(p.until) > now.getTime();

/**
 * 割り当ての内で流れている回が、割り当てを空けない時刻（ms）を答える口（いつまでが過ぎていない・流れている回が無い・上限を越えたなら undefined。heavy-hold.ts の holdOf が記録から作る）。
 * いつまでを過ぎても、その割り当ての内で始めた回が流れている間は、種ごとの 1 回の上限まで割り当てを空けない（resource-scheduler の芯の held_until と同じ。AI-130 の段 7）。
 */
export type Held = (p: Permit) => number | undefined;

/** 割り当てが空く時刻（ms）: いつまでと、空けない時刻の遅い方。 */
export const permitEnd = (p: Permit, held?: Held): number => Math.max(Date.parse(p.until), held?.(p) ?? 0);

/** 割り当てがまだ空いていないか（いつまでが過ぎていないか、過ぎても内の回が流れている）。 */
export const permitBusy = (p: Permit, now: Date, held?: Held): boolean => permitEnd(p, held) > now.getTime();

/** いつまでを過ぎたが、内の回が流れていて空いていない割り当てか。 */
export const permitHeldOver = (p: Permit, now: Date, held?: Held): boolean => !permitOpen(p, now) && permitBusy(p, now, held);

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
      const head = (tail !== undefined && LIMIT_HEAD.test(tail) ? body.slice(0, cut) : body).trimEnd();
      const light = head.endsWith(LIGHT_MARK);
      const pair = !light && head.endsWith(PAIR_MARK);
      // 軽い印・名指しの印は、種の欄が在り、種が全て LIGHT_KINDS で、素で打つ印・push を待たせる印と並ばない時だけ読む（ほかは読めない行。緩む側に倒さない）。
      const lightOk = !(light || pair) || (limits?.kinds !== undefined && limits.kinds.every(k => (LIGHT_KINDS as readonly string[]).includes(k)) && !raw && !marked);
      if (limits === undefined || !lightOk) bad.push(line);
      else {
        const what = (light ? head.slice(0, -LIGHT_MARK.length) : pair ? head.slice(0, -PAIR_MARK.length) : head).trim();
        permits.push({ from, until, project: project.trim(), key: key.trim(), what, ...(light ? { light: true as const } : {}), ...(pair ? { pair: true as const } : {}), ...limits, ...(raw ? { raw: true as const } : {}), ...(marked ? { holdsPushes: true as const } : {}) });
      }
    }
  }
  return { permits, bad };
}

/**
 * 記録を書き直す。書きかけを読ませないように、隣に書いてから名を替える。
 * 読めない行（bad）は、読めた行の後ろにそのまま残す（local-35。消すと、DevOps Engineer メンバーが roster heavy list で見て直す材料が無くなる。
 * 時刻を読めないので、過ぎたかも読めず、命令は消さない）。
 */
function writePermits(dir: string, permits: Permit[], bad: string[]): void {
  const file = join(dir, PERMITS_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${[PERMITS_HEAD, ...permits.map(permitRow), ...bad].join('\n')}\n`);
  renameSync(tmp, file);
}

/** 読めない行を出す長さの上限（字）。 */
export const BAD_LINE_MAX = 120;
/** 読めない行を、出す長さに切る（push の待ちと heavy permit・end・cancel の 1 行の知らせ。local-32・local-35）。 */
export const clipBadLine = (line: string): string => line.length > BAD_LINE_MAX ? `${line.slice(0, BAD_LINE_MAX)}…` : line;

/**
 * 記録の鍵を取って run を動かし、手放す。持ち主の process がもう居ない鍵は取り直す。
 * 居る間は少し待って取り直す。取り直すたびに、その前に上限を見る: 初めの 1 回で取れず、waitMs を過ぎたら、
 * 鍵が空いていても run を動かさずに止まる（待つ間に空いた鍵・持ち主の居ない鍵を片付けた後も同じ）。
 */
export function withPermitsLock<T>(dir: string, run: () => T, waitMs = LOCK_WAIT_MS): T {
  return withDirLock(dir, PERMITS_LOCK, '割り当ての記録', run, waitMs);
}

/**
 * withDirLock の、待つ仕事を挟める形: 鍵を取り、run（非同期）が終わるまで持つ。道を切り替える命令だけが使う
 * （鍵を持ったまま、サービスを呼ぶ。持っている間、ほかの命令の書き込みは鍵を取れずに断られる）。
 */
export async function holdDirLock<T>(dir: string, name: string, what: string, run: () => Promise<T>, waitMs = LOCK_WAIT_MS): Promise<T> {
  // 鍵を取る所は withDirLock と同じ（取れたら、空の仕事で 1 度手放さずに、自分の印で取り直す隙を作らないように、ここで持ち主の印を作る）。
  mkdirSync(dir, { recursive: true });
  const lock = join(dir, name);
  const owner = newLockOwner();
  const deadline = Date.now() + waitMs;
  for (let tries = 0; ; tries++) {
    if (tries > 0 && Date.now() >= deadline) throw new TpmError(`${what}の鍵（${lock}）を、${waitMs} ms の内に取れませんでした。何も替えていません。少し待って、同じ命令を打ち直してください`);
    if (tryTakeLock(lock, owner, String(process.pid))) break;
    const held = lockHolder(lock);
    if (held === undefined) continue;
    const pid = Number(held.text);
    if (!Number.isInteger(pid) || !alive(pid)) dropLock(lock, held.owner);
    else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, Math.min(LOCK_STEP_MS, deadline - Date.now())));
  }
  try {
    return await run();
  }
  finally {
    dropLock(lock, owner);
  }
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

/** slot（軽い割り当て）と今重なっている相手: 別の Key の、始まって空いていない軽い割り当て（いつまでを過ぎても内の回が流れている物も。無ければ undefined。slot が軽くなければいつも undefined）。 */
export const lightPartner = (permits: Permit[], slot: Permit, now: Date, held?: Held): Permit | undefined => !joinable(slot)
  ? undefined
  : permits.find(p => joinable(p) && p.key !== slot.key && permitStarted(p, now) && permitBusy(p, now, held));

/** 名指しの割り当て slot の後に重なる相手: 別の Key の、まだ始まっていない重ねてよい割り当てのうち、いちばん早く始まる物（local-91 の C。resource-scheduler の next_partner と同じ）。 */
export const nextPartner = (permits: Permit[], slot: Permit, now: Date): Permit | undefined => permits
  .filter(p => joinable(p) && p.key !== slot.key && Date.parse(p.from) > now.getTime())
  .sort((a, b) => Date.parse(a.from) - Date.parse(b.from))[0];

/** slot が、相手より後から始まった枠か（重なる間に load が LIGHT_STOP_LOAD を越えたら、後の枠の回が止める。始まりの秒は重ならないので 1 つに決まる）。 */
export const startsLater = (slot: Permit, partner: Permit): boolean => Date.parse(slot.from) > Date.parse(partner.from);

/**
 * 流している軽い割り当ての回を止めるか（local-5。共通の DevOps の線 (3)）: 読み直した今の割り当て（permits）から今の相手を引き、自分の割り当てが後から始まった割り当てで、load が
 * LIGHT_STOP_LOAD を越えていれば、その load と相手を返す（途中で相手の枠が始まった時も、ここで決め直す。review-3 の 4）。heavy run と撮りが使う。
 */
export function lightStop(permits: Permit[], slot: Permit, now: Date, load: () => number, held?: Held): { load: number, partner: Permit } | undefined {
  const current = permits.find(p => p.key === slot.key && p.from === slot.from) ?? slot;
  const partner = lightPartner(permits, current, now, held);
  if (partner === undefined || !startsLater(current, partner)) return undefined;
  const value = load();
  return value > LIGHT_STOP_LOAD ? { load: value, partner } : undefined;
}

/** 始まった軽い割り当てが 2 つ重なっていれば、重なりが終わる時刻（早い方の空く時刻。秒に切り上げる）。重なっていなければ undefined（重なる間は割り当ての外の短い物を流さない）。 */
export function lightPairUntil(permits: Permit[], now: Date, held?: Held): string | undefined {
  const live = permits.filter(p => joinable(p) && permitStarted(p, now) && permitBusy(p, now, held));
  if (live.length < LIGHT_MAX) return undefined;
  const first = Math.min(...live.map(p => permitEnd(p, held)));
  return stamp(new Date(Math.ceil(first / 1000) * 1000));
}

/** 始まり（ms）から length（ms）の枠と、時刻の重なる許し。端が接するだけ（前の枠の空く時刻と、次の枠の始まりが同じ）なら重ならない。空く時刻は permitEnd。 */
const overlapping = (permits: Permit[], start: number, length: number, held?: Held): Permit[] =>
  permits.filter(p => Date.parse(p.from) < start + length && permitEnd(p, held) > start);

/**
 * 軽い割り当てを、時刻の重なる割り当て（holding）と重ねてよいか（local-5。共通の DevOps の線 (2)・(4)）: 重なるのが 1 つだけ（2 つ目まで。2 つの割り当てのどちらとも
 * 重なる割り当ても 3 つ目に数える、締まる側）で、それが軽い割り当てで、別の Key で、始まりの秒が違う（後から始まった割り当てを 1 つに決めるため。review-3 の 2）。
 * 手の道の置く判じだけが使う。名指しの割り当ては重ねてよい相手に数えない（手の道は名指しを置かないので、当たるのはサービスの道から残った行だけ。
 * 手の道は相手の軽い形の外の回を見ないので、その上に重ねない。締まる側。local-91 の review-14 の提案 1）。
 */
export const joinsLight = (holding: Permit[], key: string, start: number, kinds?: Permit['kinds']): boolean => holding.length === LIGHT_MAX - 1
  && holding.every(p => p.light === true && p.key !== key && Date.parse(p.from) !== start && !chromeClash(p.kinds, kinds));

/**
 * 撮りだけの割り当て（種 shot）と playwright の割り当ての組か（local-91 の B-2。共通の DevOps の D5）。どちらも Chrome を起こし、GPU は load に出ないので重ねない。
 * サービスの道の permit.rs の chrome_clash と同じ判じ。ほかの種の軽い割り当ての内の撮りは、ここでは見ない。
 */
function chromeClash(a: Permit['kinds'], b: Permit['kinds']): boolean {
  const has = (kinds: Permit['kinds'], kind: string): boolean => (kinds ?? []).some(k => k === kind);
  return (has(a, 'shot') && has(b, 'playwright')) || (has(a, 'playwright') && has(b, 'shot'));
}

/**
 * start（ms）から後で、length（ms）の割り当てが入れる、いちばん早い始まり（どの割り当てとも重ならないか、軽い割り当てなら joinsLight）。空くのは、どれかの割り当てが終わる時と、
 * 軽い割り当てなら重なる軽い割り当ての始まりの 1 秒後（同じ秒を断るため）なので、それを順に試す（review-4 の 4）。行に書く時刻は秒までなので、秒に切り上げる
 * （手で書いた行のいつまでに小数が在ると、切り捨てた始まりはまた重なる）。
 */
function nextFree(permits: Permit[], start: number, length: number, light?: { key: string, kinds?: Permit['kinds'] }, held?: Held): number {
  const fits = (t: number): boolean => {
    const holding = overlapping(permits, t, length, held);
    return holding.length === 0 || (light !== undefined && joinsLight(holding, light.key, t, light.kinds));
  };
  const ends = permits.map(p => Math.ceil(permitEnd(p, held) / 1000) * 1000);
  const after = light === undefined ? [] : permits.filter(joinable).map(p => Math.ceil(Date.parse(p.from) / 1000) * 1000 + 1000);
  const candidates = [...new Set([...ends, ...after])].filter(t => t > start).sort((a, b) => a - b);
  return candidates.find(fits) ?? start;
}

/**
 * 割り当てを頼んだ結果。given は書いた割り当て、busy は時刻の重なる割り当てが在って書かなかった（holding がその行、free は同じ長さの割り当てが入る、いちばん早い始まり）、
 * load は軽い割り当てを重ねてよい形だが、鍵の中で読んだ load が LIGHT_LOAD 以上で書かなかった（local-5。時刻の重なりとは別の答え）。
 */
export type PermitResult = ({ kind: 'given', permit: Permit } | { kind: 'busy', holding: Permit[], free: string, running?: true } | { kind: 'load', holding: Permit[], load: number }) & {
  /** 飛ばして読んだ読めない行（記録に残す。local-35）。 */
  bad: string[]
};

/**
 * 鍵の中で、start（ms。無ければ今）から minutes 分の枠が、過ぎていないどの許しとも重ならなければ 1 行書く（過ぎた行は消し、始まりの順に並べる）。
 * 重なれば何も書かずに busy を返す。同じ時に何人が打っても、重なる枠で given が返るのは 1 人だけ。
 * 今より前の start は断る: 消した枠と同じ始まりで許し直せると、打ち直した end が後の許しを消しうる（removePermit）。
 * 読めない行は飛ばして読み（空きは読めた行だけで見る）、書く時も記録に残して、bad で返す（local-35。前は読めない行が在る間は書かずに止まり、
 * 直されるまで DevOps Engineer メンバーが割り当てを書けなかった。push の待ちの local-32 にそろえる）。
 */
export function givePermit(dir: string, ask: { project: string, key: string, what: string, minutes: number, start?: number, holdsPushes?: boolean, raw?: boolean, light?: boolean, pair?: boolean } & Pick<Permit, 'kinds' | 'runs' | 'per30'>, now: () => Date, waitMs = LOCK_WAIT_MS, load: () => number = () => 0, held?: Held): PermitResult {
  return withPermitsLock(dir, () => {
    refuseOnServicePath(dir, '割り当て');
    const { permits, bad } = readPermits(dir);
    // 時刻は鍵の中で読む（鍵を待った後の今で、空きと長さを決める）。
    const at = now();
    // 行の時刻は秒までなので、秒に揃えてから比べる。
    const second = Math.floor(at.getTime() / 1000) * 1000;
    const start = ask.start === undefined ? second : Math.floor(ask.start / 1000) * 1000;
    if (start < second) throw new TpmError(`--start（${stamp(new Date(start))}）が今（${stamp(at)}）より前です。何も書いていません。今から流すなら --start を外してください`);
    if (start > second + MAX_AHEAD_HOURS * 3600_000) throw new TpmError(`--start（${stamp(new Date(start))}）が今（${stamp(at)}）から ${MAX_AHEAD_HOURS} 時間より先です。何も書いていません。日付を確かめてください`);
    const length = ask.minutes * 60_000;
    // 過ぎた行は消すが、内の回が流れていて空いていない行は残す（その間は、重なる割り当てを置かせない。AI-130 の段 7）。
    const live = permits.filter(p => permitBusy(p, at, held));
    const holding = overlapping(live, start, length, held);
    const light = ask.light === true || ask.pair === true ? { key: ask.key, ...(ask.kinds === undefined ? {} : { kinds: ask.kinds }) } : undefined;
    if (holding.length > 0 && (light === undefined || !joinsLight(holding, ask.key, start, ask.kinds))) return { kind: 'busy', holding, free: stamp(new Date(nextFree(live, start, length, light, held))), bad };
    // 重ねる 2 つ目の枠は、鍵の中で読んだ load が LIGHT_LOAD 未満の時だけ書く（共通の DevOps の線 (3)。表示用の読みでは遅い。review-3 の 2）。
    if (holding.length > 0) {
      const now1 = load();
      if (now1 >= LIGHT_LOAD) return { kind: 'load', holding, load: now1, bad };
    }
    const limits = { ...(ask.kinds === undefined ? {} : { kinds: ask.kinds }), ...(ask.runs === undefined ? {} : { runs: ask.runs }), ...(ask.per30 === undefined ? {} : { per30: ask.per30 }) };
    const permit: Permit = { from: stamp(new Date(start)), until: stamp(new Date(start + length)), project: ask.project, key: ask.key, what: ask.what, ...(ask.light === true ? { light: true as const } : {}), ...(ask.pair === true ? { pair: true as const } : {}), ...limits, ...(ask.raw === true ? { raw: true as const } : {}), ...(ask.holdsPushes === true ? { holdsPushes: true as const } : {}) };
    writePermits(dir, [...live, permit].sort((a, b) => Date.parse(a.from) - Date.parse(b.from)), bad);
    // 書いた割り当ての写しを、サービスへ送る物に控える（鍵の中なので、控えの順は書いた順。AI-130 の段 6）。
    queueMirror(dir, { permits: [permitCopy(permit)] });
    return { kind: 'given', permit, bad };
  }, waitMs);
}

/** 消し方。end は始まった枠（流すメンバーが早く止めた時）、cancel は始まる前の枠（約束の取り消し）。 */
export type Removal = 'end' | 'cancel';

/**
 * 鍵の中で、Key と始まりの両方が合い、消し方に合う行を消す（end は始まった枠だけ、cancel は始まる前の枠だけ）。消した行（removed）と、
 * 飛ばして読んだ読めない行（bad。記録に残す。givePermit と同じ。local-35）を返す。
 * 合う行が無ければ、記録を書き替えない（過ぎた行は、次の permit が消す）。
 * Key だけでは消さない: 遅れて届いた「止めた」の知らせで、同じ Key の後の許し（同じメンバーの次の枠・別の project の同じ Key）を消すと、
 * その後の頼みが通ってCPU負荷が高い試しが重なる。いつまででも名指さない: 早く消した後に許し直した枠は、前の枠と同じいつまでになりうる。
 * 始まりは枠ごとに違うので、これが枠を名指す（枠は重ならず、始まった後に消した枠の始まりは今より前なので、許し直しても同じにならない）。
 * 消し方を分けるのは、始まる前に取り消した枠を、同じ Key・同じ始まりで約束し直せるため: 分けないと、遅れた取り消しの打ち直しが、
 * 始まった後の（流している最中の）枠を消し、別の頼みが通って重なる。分ければ、消えうるのは始まる前の枠だけで、流すメンバーが始まりの時刻に
 * roster heavy list で自分の枠を見て気づく。
 */
export function removePermit(dir: string, removal: Removal, slot: { key: string, from: number }, now: () => Date, waitMs = LOCK_WAIT_MS, held?: Held): { removed: Permit[], bad: string[] } {
  return withPermitsLock(dir, () => {
    refuseOnServicePath(dir, '割り当ての消し');
    const { permits, bad } = readPermits(dir);
    const at = now();
    // 空いていない行（いつまでを過ぎても内の回が流れている行）は、書き直しても残す。end は、その行も消せる（DevOps Engineer メンバーが手で空ける）。
    const live = permits.filter(p => permitBusy(p, at, held));
    const hit = (p: Permit): boolean => p.key === slot.key && utcTime(p.from) === slot.from && permitStarted(p, at) === (removal === 'end');
    const removed = live.filter(hit);
    if (removed.length > 0) {
      writePermits(dir, live.filter(p => !hit(p)), bad);
      // 消した割り当ての写し（消した時刻と消し方を添える。サービスは、これで置き直した割り当てと見分ける）。
      queueMirror(dir, { permits: removed.map(p => permitCopy(p, { at, how: removal })) });
    }
    return { removed, bad };
  }, waitMs);
}

/**
 * 鍵の中で、読めない行のうち line と字が同じ 1 つ（行の終わりの空白は見ない）を消す（`roster heavy drop-bad`。local-35 の review-1 の指摘 1）。
 * 手で file を直すと、読み直してから保存するまでに別の命令が書いた割り当てを消しうるので、読めない行を片付けるのも鍵の中でする。
 * 読めた割り当ては過ぎた物も残し、行は命令の形で書き直す（permit・end・cancel と同じ writePermits。別の名の種は型の表の名になる）。合う行が無ければ何も書かない。dropped は消したか、bad は残りの読めない行。
 */
export function dropBadLine(dir: string, line: string, waitMs = LOCK_WAIT_MS): { dropped: boolean, bad: string[] } {
  return withPermitsLock(dir, () => {
    refuseOnServicePath(dir, '読めない行の消し');
    const { permits, bad } = readPermits(dir);
    const at = bad.indexOf(line.trimEnd());
    if (at < 0) return { dropped: false, bad };
    const rest = bad.filter((_, i) => i !== at);
    writePermits(dir, permits, rest);
    return { dropped: true, bad: rest };
  }, waitMs);
}

/** サービスの道の間の、host の控え（サービスから読めた割り当ての写し）を書き直した時刻を置く file の名（記録の隣）。 */
export const PERMITS_COPY_STAMP = 'resource-scheduler-copy.json';

/**
 * サービスの道の間の、host の控えの書き直し（AI-130 の段 9b）。host の記録（load-permits.md）は、サービスの道では正でなく、
 * サービスから読めた割り当ての写しで、待てない所（push の待ち・流している間の見張り・守りの素で打つ印の読み）が今までどおり同期で読む。
 * 書くのは、サービスの呼びが通った後の命令だけ。写しを送る物には控えない（サービスが、もう持っている）。
 * all は、サービスが返した空けていない割り当ての全部で置き換える（読めない行と、古いバージョンの命令が書いた行も消える。書き直した時刻を隣に残す）。
 * placed は 1 行を足し、removed は Key と始まりの合う 1 行を消す（置く・消すの答えは割り当て 1 つなので、ほかの行は残す）。
 * 鍵の中で道の印を読み直し、手の道に戻っていれば書かない（サービスの答えを受けた後、書き直す前に DevOps Engineer メンバーが手の道へ戻した時に、
 * 正になった host の記録を、古いサービスの写しで上書きしないため）。書いたかを返す。
 */
export function copyPermits(dir: string, change: { all: Permit[], seen?: string | undefined } | { placed: Permit } | { removed: { key: string, from: number } }, now: () => Date): boolean {
  return withPermitsLock(dir, () => {
    if (readPath(dir) === undefined) return false;
    const byFrom = (a: Permit, b: Permit): number => Date.parse(a.from) - Date.parse(b.from);
    if ('all' in change) {
      // 読む前の控え（seen）から、控えが替わっていれば（読んでいる間に、ほかの命令が割り当てを置いた・消した）、置き換えを見送る
      // （置く前の一覧で、足された 1 行を消さない。次に呼びが通った時に置き換わる）。
      if ('seen' in change && permitsText(dir) !== change.seen) return false;
      replacePermitsHeld(dir, change.all, now);
      return true;
    }
    const { permits, bad } = readPermits(dir);
    const slot = 'placed' in change ? { key: change.placed.key, from: utcTime(change.placed.from) } : change.removed;
    const rest = permits.filter(p => !(p.key === slot.key && utcTime(p.from) === slot.from));
    writePermits(dir, ('placed' in change ? [...rest, change.placed] : rest).sort(byFrom), bad);
    return true;
  });
}

/**
 * 割り当ての記録を、渡した割り当ての全部で置き換え、書き直した時刻を隣に残す。割り当ての鍵を持っている者だけが呼ぶ
 * （copyPermits と、道を切り替える命令。鍵は取らない）。
 */
export function replacePermitsHeld(dir: string, all: Permit[], now: () => Date): void {
  writePermits(dir, [...all].sort((a, b) => Date.parse(a.from) - Date.parse(b.from)), []);
  const file = join(dir, PERMITS_COPY_STAMP);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ permits: now().toISOString() })}\n`);
  renameSync(tmp, file);
}

/** 割り当ての記録の file の字（無ければ undefined）。サービスから読む前に取り、copyPermits の seen に渡す。 */
export function permitsText(dir: string): string | undefined {
  try {
    return readFileSync(join(dir, PERMITS_FILE), 'utf8');
  }
  catch {
    return undefined;
  }
}

/** 控えの割り当てを、サービスから全部読んで置き換えた時刻（ms）。まだ無い・読めない時は undefined。 */
export function permitsCopiedAt(dir: string): number | undefined {
  try {
    const at = Date.parse((JSON.parse(readFileSync(join(dir, PERMITS_COPY_STAMP), 'utf8')) as { permits?: unknown }).permits as string);
    return Number.isNaN(at) ? undefined : at;
  }
  catch {
    return undefined;
  }
}
