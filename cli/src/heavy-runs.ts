// 手で流した重い命令の記録（t-mjns の段 1。roster を動かす環境に 1 つ: 割り当ての記録 load-permits.md の隣の heavy-runs.jsonl）。
// roster heavy run が 1 回に 2 行（始めと終わり）を書き、guard が素で打つ印の割り当てで素で打った物を 1 行書く。DevOps Engineer メンバーは、流した数を
// メンバーの知らせに頼らずに roster heavy runs で読む（#2671 の「数を知らずに判じる」形を無くす）。短い物の判じ（30 分の数・前の回の長さ）と、
// 流れている回の数え（鍵を放してから子が ps に出るまでの隙を埋める）も、この記録で引く。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { LOCK_WAIT_MS, PER30_MINUTES, type Permit, readPermits, RUN_KINDS, RUNNING_MAX_MINUTES, SHORT_SECONDS, SHORT_WINDOW_MINUTES, withDirLock } from './heavy.ts';
import { type MirrorEntry, permitCopy, queueMirror, runCopy } from './heavy-outbox.ts';
import type { RunKind } from './heavy-kind.ts';
import type { ProcRow } from './mail.ts';

/** 記録の file の名。 */
export const RUNS_FILE = 'heavy-runs.jsonl';
/** 読み書きの間だけ持つ鍵の名。heavy run は、判じてから始めの行を書くまで、この鍵を持つ（2 人が同時に打っても 1 人ずつ数える）。 */
export const RUNS_LOCK = 'heavy-runs.lock';
/** 記録を残す長さ（日）。長さの覚え（型ごとのいちばん新しい回）は、これを過ぎても残す。 */
export const KEEP_DAYS = 7;

/** 数える種: 型の種と、共有の口を開く撮り。 */
export type RunGroup = RunKind | 'shot';

/**
 * 流し方。permit は自分の割り当ての内・short は割り当ての外の短い物・raw は素で打つ印の割り当てで素で打った物（guard が書く。終わりの行は無い）・
 * push は roster push の確かめ（local-11。確かめが終わってから、始めと終わりの 2 行を 1 度に書く。pid は持たないので、流れている回には数えない）。
 * push の回は、読むだけの記録（AI-130 の材料）: 短い物の数・割り当ての回数・長さの覚え（短い物の判じ）には入れない。
 */
export type RunMode = 'permit' | 'short' | 'raw' | 'push';

/** 長さの覚え（短い物の判じ）に使わない回か（素で打った回と、roster push の確かめの回）。 */
const notRemembered = (s: Pick<RunStart, 'mode'>): boolean => s.mode === 'raw' || s.mode === 'push';

/** 始めの行。 */
export interface RunStart {
  type: 'start'
  /** 回の id（始めと終わりを結ぶ）。 */
  id: string
  /** 始めた時刻（UTC の ISO 8601）。 */
  at: string
  /** 流した process（heavy run）の pid。raw の行には無い。 */
  pid?: number
  /** その pid の process の始まった時刻の字（ps の lstart。pid の使い回しを見分ける）。 */
  started?: string
  project: string
  key: string
  role?: string
  kind: RunGroup
  /** 命令の字（300 字まで）。 */
  command: string
  /** worktree の根（git の根。git の外なら打った folder）。 */
  worktree: string
  /**
   * repo（git の共通の folder。同じ repo の worktree は全て同じ）。長さの覚えは worktree でなく repo で引き継ぐ（課題・PR ごとに worktree を切っても初回にしない。
   * DevOps の答え・Director の決め。t-mjns）。前のバージョンの行（無い）は worktree で引く。
   */
  repo?: string
  /** worktree の根からの相対の、打った folder（根なら `.`）。 */
  dir: string
  /** 命令の型（前置きを外した語の並び）。前の回の長さは、同じ repo・dir・shape・print の回で見る（Key と worktree は問わない）。 */
  shape: string
  /** 指紋（lock・toolchain の hash）。替わったら初回。 */
  print: string
  /** 流す前の 1 分の load。 */
  load: number
  mode: RunMode
  /** 枠の始まり（UTC。枠の内の回だけ）。 */
  slot?: string
  /** 軽い割り当ての内の回（local-5）。 */
  light?: true
  /** 軽い形の回か（名指しの割り当ての内の回だけに付ける。local-91 の C。割り当てを置く時、重なる相手のこの印の無い回の上限の終わりまで 2 つ目を置かない）。 */
  shaped?: true
  /** 始める時に決めた 1 回の上限（秒。止まりきる猶予を含む。名指しの割り当ての内の回だけ。local-91 の C）。空けない時刻と上限の越えに使う。 */
  cap?: number
  /** 撮りの回の始まりの GPU の使用率（%。ioreg で読めた時だけ。線には使わない測り。local-91 の B-2）。 */
  gpu?: number
  /** roster chrome shot の撮る頁の種（口と path の頭。例 8803/board・file。command は 300 字で切られるため。local-102）。 */
  pages?: string[]
  /** 軽い割り当ての内の cargo の回の出力先（realpath）。重なる相手の割り当ての回と照らす（review-3 の 1）。 */
  target?: string
}

/** 止めきれなかった process（SIGKILL の後も残った pid と、その始まった時刻）。 */
/**
 * 止めきれなかった process（local-5）。group は、group の照会が読めず残りの pid を確かめられなかった印で、pid はその group の番号
 * （居る process の pid とは限らない。照会で group が空いたと読めるまで残りと読み、kill の的には出さない。review-6 の 4）。
 */
export interface StuckProc { pid: number, started?: string, group?: true }

/** 終わりの行。 */
export interface RunEnd {
  type: 'end'
  id: string
  /** 終えた時刻。 */
  end: string
  /** 長さ（秒）。 */
  seconds: number
  /** 子の終了コード（signal で終わったら null）。 */
  status: number | null
  /** 子を終わらせた signal の名。 */
  signal?: string
  /**
   * 止めきれなかった process（local-5。軽い割り当ての内の回を 5 分・load 40 で止めた時、SIGKILL の後も group に残った物）。在る回は、どれかが居る間
   * 流れている回と読む（heavy run の pid が消えても。review-4 の 3）。
   */
  stuck?: StuckProc[]
  /** 止めた訳（5 分を越えた・load が 40 を越えた。local-5）。 */
  stopped?: string
  /** 撮りの回の終わりの GPU の使用率（%。ioreg で読めた時だけ。local-91 の B-2）。 */
  gpu?: number
  /** 撮りの回の見張りで読んだ load（1 分）の最大（始まりの load を含む。roster chrome shot と見張る chrome run。local-102）。 */
  loadMax?: number
  /** 撮りの回の見張りで読んだ GPU の使用率の最大（%。読めた時だけ。local-102）。 */
  gpuMax?: number
  /** cargo run が組み終えて自分の binary を流し始めるまでの秒（見えた時だけ。長さの覚えは、これを長さに使い、組み終えたので 0 で終わった回と見る。review-11 の指摘 1）。 */
  built?: number
}

/** 長さの覚えに使う長さと、0 で終わった回と見るか（cargo run の組んだ binary が起きた回は、終わり方を問わず組めた回と見る）。 */
export function lengthOf(end: RunEnd): { seconds: number, ok: boolean } {
  // built は組んだ binary が起きた時だけ付くので、built の在る回は終わり方を問わず組めた回（server の 1・130・panic の 101・signal も。review-13 の指摘 1・2）。
  // 止めた回（5 分・load 40）と止めきれなかった回は、0 で終わっていても短く 0 で終えた回と見ない（review-6 の 3）。
  if (end.stopped !== undefined || (end.stuck ?? []).length > 0) return { seconds: end.seconds, ok: false };
  return end.built === undefined ? { seconds: end.seconds, ok: end.status === 0 } : { seconds: end.built, ok: true };
}

/** 読んだ記録: 始めの行と、id ごとの終わりの行。 */
export interface Runs {
  starts: RunStart[]
  ends: Map<string, RunEnd>
}

/** 記録の 1 行が始めの行か終わりの行の形か（壊れた行は読み飛ばす）。 */
function rowOf(line: string): RunStart | RunEnd | undefined {
  let row: unknown;
  try {
    row = JSON.parse(line);
  }
  catch {
    return undefined;
  }
  if (typeof row !== 'object' || row === null) return undefined;
  const r = row as Record<string, unknown>;
  if (typeof r.id !== 'string') return undefined;
  if (r.type === 'start' && typeof r.at === 'string' && typeof r.key === 'string' && typeof r.kind === 'string' && typeof r.shape === 'string' && typeof r.mode === 'string') return row as RunStart;
  if (r.type === 'end' && typeof r.end === 'string' && typeof r.seconds === 'number') return row as RunEnd;
  return undefined;
}

/** 記録を読む（無ければ空。壊れた行は飛ばす）。 */
export function readRuns(dir: string): Runs {
  let text: string;
  try {
    text = readFileSync(join(dir, RUNS_FILE), 'utf8');
  }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { starts: [], ends: new Map() };
    throw e;
  }
  const starts: RunStart[] = [];
  const ends = new Map<string, RunEnd>();
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const row = rowOf(line);
    if (row?.type === 'start') starts.push(row);
    else if (row?.type === 'end') ends.set(row.id, row);
  }
  return { starts, ends };
}

/** 長さの覚えを引く物（worktree・repo・folder・型・指紋）。 */
export type LengthShape = Pick<RunStart, 'repo' | 'worktree' | 'dir' | 'shape' | 'print'>;

/** その worktree の内の鍵（同じ worktree・folder・型・指紋。lock・toolchain が替われば指紋が替わる）。長い回の締まりはこの内だけで見る。 */
const ownKey = (s: LengthShape): string => JSON.stringify([s.worktree, s.dir, s.shape, s.print]);

/** repo の内の鍵（同じ repo・folder・型・指紋）。別の worktree から引き継ぐのは、ここで見た 0 で終わった短い回の長さだけ。前のバージョンの行（repo が無い）は worktree で引く。 */
const repoKey = (s: LengthShape): string => JSON.stringify([s.repo ?? s.worktree, s.dir, s.shape, s.print]);

/**
 * 残す行: KEEP_DAYS 日の内の行と、worktree の内の鍵ごとの「いちばん新しい 0 で終わった回」「いちばん新しい長い回（SHORT_SECONDS 以上）」
 * （worktree が在る間）と、repo の内の鍵ごとの「いちばん新しい 0 で終わった短い回」（repo が在る間）。日を過ぎても長さの覚えを忘れない。終わりの行は、始めの行が残る物だけ残す。
 */
export function keptRuns(runs: Runs, now: Date, exists: (path: string) => boolean = existsSync): Runs {
  const edge = now.getTime() - KEEP_DAYS * 86_400_000;
  const memory = new Set<string>();
  const seen = new Set<string>();
  for (const s of [...runs.starts].sort((x, y) => Date.parse(y.at) - Date.parse(x.at))) {
    const end = runs.ends.get(s.id);
    if (end === undefined || notRemembered(s)) continue;
    const length = lengthOf(end);
    const tag = length.seconds >= SHORT_SECONDS ? 'long' : length.ok ? 'ok' : undefined;
    if (tag === undefined) continue;
    // worktree の内の覚え（長い回と短い回）は worktree が在る間、repo で引き継ぐ短い回は repo が在る間だけ残す。
    const own = `${ownKey(s)}:${tag}`;
    if (!seen.has(own)) {
      seen.add(own);
      if (exists(s.worktree)) memory.add(s.id);
    }
    const shared = `repo:${repoKey(s)}`;
    if (tag === 'ok' && !seen.has(shared)) {
      seen.add(shared);
      if (exists(s.repo ?? s.worktree)) memory.add(s.id);
    }
  }
  const starts = runs.starts.filter(s => Date.parse(s.at) >= edge || memory.has(s.id));
  const ids = new Set(starts.map(s => s.id));
  return { starts, ends: new Map([...runs.ends].filter(([id]) => ids.has(id))) };
}

/** 記録を書き直す（書きかけを読ませないように、隣に書いてから名を替える）。 */
function writeRuns(dir: string, runs: Runs): void {
  const file = join(dir, RUNS_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  const lines = [...runs.starts.map(s => JSON.stringify(s)), ...[...runs.ends.values()].map(e => JSON.stringify(e))];
  writeFileSync(tmp, lines.length === 0 ? '' : `${lines.join('\n')}\n`);
  renameSync(tmp, file);
}

/**
 * 鍵の中で記録を読み、decide に渡す。decide が返した行を書き足し、古い行を落として書き直す。decide の答えを返す。
 * heavy run は decide の中で判じ、流すなら始めの行を返す（判じと始めの行が 1 手なので、2 人が同時に打っても、後の者は先の者の始めの行を数える）。
 */
export function withRuns<T>(dir: string, now: () => Date, decide: (runs: Runs) => { rows: (RunStart | RunEnd)[], answer: T }, waitMs = LOCK_WAIT_MS): T {
  return withDirLock(dir, RUNS_LOCK, '流した重い命令の記録', () => {
    const runs = readRuns(dir);
    const { rows, answer } = decide(runs);
    if (rows.length > 0) {
      for (const row of rows) {
        if (row.type === 'start') runs.starts.push(row);
        else runs.ends.set(row.id, row);
      }
      writeRuns(dir, keptRuns(runs, now()));
      // 書き足した回の写しを、サービスへ送る物に控える（鍵の中なので、控えの順は書いた順。AI-130 の段 6）。写しの誤りで、記録の書き込みを落とさない。
      try {
        queueMirror(dir, mirrorOf(dir, runs, rows));
      }
      catch {
        // 写しを作れない時は控えない（記録は書けている）。
      }
    }
    return answer;
  }, waitMs);
}

/**
 * 書き足した行を、サービスへ送る写しにする。回は id ごとに 1 つ（始めの行と、在れば終わりの行を合わせた物）。
 * 割り当ての内の回・素で打った回の始めの行には、その割り当ての写しも添える（サービスは回を Key と始まりで割り当てに結ぶので、
 * 写しの印を置く前に置かれた割り当ての回も入れられるように。同じ割り当てを 2 度入れても、サービスの行は増えない）。
 */
function mirrorOf(dir: string, runs: Runs, rows: (RunStart | RunEnd)[]): MirrorEntry {
  const ids = [...new Set(rows.map(r => r.id))];
  const copies = ids.flatMap((id) => {
    const start = runs.starts.find(s => s.id === id);
    return start === undefined ? [] : [runCopy(start, runs.ends.get(id))];
  });
  const inSlot = rows.filter((r): r is RunStart => r.type === 'start' && r.slot !== undefined && (r.mode === 'permit' || r.mode === 'raw'));
  const permits = inSlot.length === 0 ? [] : readPermits(dir).permits;
  const held = new Map<string, Permit>();
  for (const s of inSlot) {
    const permit = permits.find(p => p.key === s.key && p.from === s.slot);
    if (permit !== undefined) held.set(`${permit.key} ${permit.from}`, permit);
  }
  return { permits: [...held.values()].map(p => permitCopy(p)), runs: copies };
}

/** 1 行を書き足す（終わりの行・guard の raw の行）。 */
export const appendRun = (dir: string, now: () => Date, row: RunStart | RunEnd, waitMs = LOCK_WAIT_MS): void => withRuns(dir, now, () => ({ rows: [row], answer: undefined }), waitMs);

/** pid の生き死にと始まった時刻を見る口（試験で替える）。 */
export interface RunProcs {
  /** その pid の process の始まった時刻の字。居なければ undefined。 */
  startedAt(pid: number): string | undefined
  /** 全ての process（1 つの写し）。ps が落ちた時は undefined。止めきれなかった回の残りを見るのに使う（無ければ、残りは居ると読む。締まる側）。 */
  list?(): ProcRow[] | undefined
  /** process group の中の pid（照会が落ちた時は undefined）。照会できなかった group の残りを見るのに使う（無ければ居ると読む）。 */
  group?(pgid: number): number[] | undefined
}

/**
 * process を今 1 度照会して控え、その控えを答える口を作る（AI-130 の段 7: 記録の鍵の中を file の読み書きだけにするため、鍵を取る前に呼ぶ）。
 * 控えるのは、ps の写し（list）・記録の中で流れているかを聞かれうる pid（running が照会する回: 終わりの行が無く、raw でなく、RUNNING_MAX_MINUTES 分の内の回の pid。
 * 止めきれなかった残りの pid）と extra の pid の始まった時刻・照会できなかった group の中身。控えに無い pid・group（控えた後に書き足された回）は、聞かれた時に照会する。
 * runs が無い（記録が読めない）時は、ps の写しと extra だけを控える。
 */
export function snapProcs<P extends RunProcs>(procs: P, runs: Runs | undefined, now: Date, extra: number[] = []): P {
  const rows = procs.list?.();
  const edge = now.getTime() - RUNNING_MAX_MINUTES * 60_000;
  const want = new Set(extra);
  const groups = new Map<number, number[] | undefined>();
  for (const s of runs?.starts ?? []) {
    if (s.pid !== undefined && s.mode !== 'raw' && !runs?.ends.has(s.id) && Date.parse(s.at) >= edge) want.add(s.pid);
  }
  for (const e of runs?.ends.values() ?? []) {
    for (const p of e.stuck ?? []) {
      if (p.group === true) groups.set(p.pid, procs.group?.(p.pid));
      else want.add(p.pid);
    }
  }
  const started = new Map<number, string | undefined>();
  for (const pid of want) started.set(pid, procs.startedAt(pid));
  return {
    ...procs,
    startedAt: (pid: number) => started.has(pid) ? started.get(pid) : procs.startedAt(pid),
    ...(procs.list === undefined ? {} : { list: () => rows }),
    ...(procs.group === undefined ? {} : { group: (pgid: number) => groups.has(pgid) ? groups.get(pgid) : procs.group?.(pgid) }),
  };
}

/** 記録を読めれば返す（鍵の外の下見。読めない時は undefined。鍵の中の読みが、読めない訳を出す）。 */
export function peekRuns(dir: string): Runs | undefined {
  try {
    return readRuns(dir);
  }
  catch {
    return undefined;
  }
}

/** 止めきれなかった process の字（照会できなかった group は、pid でなく group の番号と書く。kill の的に読ませない）。 */
export const stuckText = (stuck: StuckProc[]): string => stuck.map(p => p.group === true ? `group ${p.pid}（中を確かめられない）` : `pid ${p.pid}`).join('・');

/** 止めきれなかった process の止め方の案内（pid は名指して kill、確かめられない group は中を ps で見てから。heavy run と撮りが使う。review-7 の 4）。 */
export function stuckGuide(stuck: StuckProc[]): string {
  const pids = stuck.filter(p => p.group !== true).map(p => p.pid);
  const groups = stuck.filter(p => p.group === true).map(p => p.pid);
  return [
    ...(pids.length === 0 ? [] : [`pid を名指して止めてください（kill ${pids.join(' ')}）`]),
    ...(groups.length === 0 ? [] : [`group ${groups.join('・')} の中は ps -A -o pid,pgid,command で見て、居る pid を名指して止めてください（group の番号を kill に書かない）`]),
  ].join('。');
}

/**
 * 止めきれなかった process のどれかが居るか。ps の写しが読めない時は居ると読む（照会の落ちを消えたと読まない。review-5 の提案 2）。
 * 写しに pid が在り、始まった時刻が読めない（照会の落ち）か記録と合えば居る。写しに無ければ消えた。
 */
export function stuckAlive(stuck: StuckProc[], procs: RunProcs): boolean {
  // 照会できなかった group は、group が空いたと読めるまで居る（照会がまた落ちても居る）。
  if (stuck.some(p => p.group === true && (procs.group?.(p.pid)?.length ?? 1) > 0)) return true;
  const known = stuck.filter(p => p.group !== true);
  if (known.length === 0) return false;
  const rows = procs.list?.();
  if (rows === undefined) return true;
  const pids = new Set(rows.map(r => r.pid));
  return known.some((p) => {
    if (!pids.has(p.pid)) return false;
    const started = procs.startedAt(p.pid);
    return started === undefined || p.started === undefined || started === p.started;
  });
}

/**
 * 回が流れているか（止めきれなかった回は stuckAlive）: 終わりの行が無く、raw でなく、始まりから RUNNING_MAX_MINUTES 分の内で、pid の process が居て、始まった時刻が記録と合う
 * （SIGKILL で終わりの行を残さずに死んだ回の pid が、ほかの process に使い回されても数えない）。
 */
export function running(s: RunStart, runs: Runs, now: Date, procs: RunProcs): boolean {
  // 止めきれなかった回は、残った process が居る間、長さに依らず流れている（終わりの行が在り、heavy run の pid が消えても。review-4 の 3）。
  const stuck = runs.ends.get(s.id)?.stuck;
  if (stuck !== undefined && stuck.length > 0) return stuckAlive(stuck, procs);
  if (runs.ends.has(s.id) || s.mode === 'raw' || s.pid === undefined) return false;
  if (now.getTime() - Date.parse(s.at) > RUNNING_MAX_MINUTES * 60_000) return false;
  const started = procs.startedAt(s.pid);
  return started !== undefined && (s.started === undefined || s.started === started);
}

/** 枠の回数の使い方（t-mjns 段 2）。total は枠の内の回、window は PER30_MINUTES 分の内の回、next は per30 を使い切った時に次に流せる時刻（ms）。 */
export interface SlotUse { total: number, window: number, next?: number }

/**
 * 枠（Key と始まり）の内の回を数える。数えるのは、Key と slot が合い、mode が permit か raw（guard が素で通した回）で、
 * 種が型の表の種（RUN_KINDS）の始めの行。撮り（shot）は数えない（review-14 の指摘 1）。終わったか・終了コードは問わない（落ちた回も 1 回）。
 * per30 の次に流せる時刻は、窓の内の回を古い順に並べた (数 − per30 + 1) 番目の回の PER30_MINUTES 分後（数が per30 を越えている時も合う。review-14 の指摘 5）。
 */
export function slotUse(runs: Runs, permit: Pick<Permit, 'key' | 'from' | 'per30'>, now: Date): SlotUse {
  const kinds: readonly string[] = RUN_KINDS;
  const mine = runs.starts.filter(s => s.key === permit.key && s.slot === permit.from && (s.mode === 'permit' || s.mode === 'raw') && kinds.includes(s.kind));
  const edge = now.getTime() - PER30_MINUTES * 60_000;
  const recent = mine.map(s => Date.parse(s.at)).filter(t => t > edge).sort((a, b) => a - b);
  const per30 = permit.per30;
  const next = per30 !== undefined && recent.length >= per30 ? (recent[recent.length - per30] ?? now.getTime()) + PER30_MINUTES * 60_000 : undefined;
  return { total: mine.length, window: recent.length, ...(next === undefined ? {} : { next }) };
}

/** 枠の回数の欄（runs・per30）のうち、使い切った物の字（使い切っていなければ空）。 */
export function spentOf(permit: Pick<Permit, 'runs' | 'per30'>, use: SlotUse): string[] {
  return [
    ...(permit.runs !== undefined && use.total >= permit.runs ? [`この割り当ての回数を使い切った（${use.total}/${permit.runs}）`] : []),
    ...(permit.per30 !== undefined && use.window >= permit.per30 ? [`${PER30_MINUTES} 分の回数を使い切った（${use.window}/${permit.per30}）`] : []),
  ];
}

/** 窓（SHORT_WINDOW_MINUTES 分）の内に、key が枠の外で流した短い物の数（種を合わせて。撮りも）。 */
export function shortCount(runs: Runs, key: string, now: Date): number {
  const edge = now.getTime() - SHORT_WINDOW_MINUTES * 60_000;
  return runs.starts.filter(s => s.key === key && s.mode === 'short' && Date.parse(s.at) > edge).length;
}

/**
 * その worktree の内の、前の回の長さの覚え。`long`（どれかの回が SHORT_SECONDS 秒以上: その型・指紋の間は短い物にしない）・
 * 秒（いちばん新しい 0 で終わった回の長さ）・`none`（覚えが無い。落ちた回・止めた回・終わりの行の無い回は、短い物の元にしない）。
 */
export function lastLength(runs: Runs, shape: LengthShape): number | 'long' | 'none' {
  const k = ownKey(shape);
  let latest: number | undefined;
  for (const s of runs.starts) {
    if (notRemembered(s) || ownKey(s) !== k) continue;
    const end = runs.ends.get(s.id);
    if (end === undefined) continue;
    const length = lengthOf(end);
    if (length.seconds >= SHORT_SECONDS) return 'long';
    if (length.ok) latest = length.seconds;
  }
  return latest ?? 'none';
}

/**
 * 同じ repo のほかの worktree から引き継ぐ長さ: repo の内の鍵の、いちばん新しい「0 で終わった短い回（SHORT_SECONDS 未満）」の秒。無ければ `none`。
 * 別の worktree の長い回は見ない（冷えた target の初めの回などで、温まった worktree を締めない。review-9 の指摘 1）。
 */
export function carriedLength(runs: Runs, shape: LengthShape): number | 'none' {
  const k = repoKey(shape);
  let latest: { at: number, seconds: number } | undefined;
  for (const s of runs.starts) {
    if (notRemembered(s) || repoKey(s) !== k) continue;
    const end = runs.ends.get(s.id);
    if (end === undefined) continue;
    const length = lengthOf(end);
    if (!length.ok || length.seconds >= SHORT_SECONDS) continue;
    const at = Date.parse(s.at);
    if (latest === undefined || at > latest.at) latest = { at, seconds: length.seconds };
  }
  return latest?.seconds ?? 'none';
}

/** 指紋を作る lock・toolchain の file の名（打った folder から worktree の根まで上へ辿り、名ごとに最初に在る物を見る）。 */
const PRINT_FILES = ['Cargo.lock', 'rust-toolchain', 'rust-toolchain.toml', 'pnpm-lock.yaml', 'package-lock.json'];

/** folder から根まで上へ辿り、名の file が最初に在る path（無ければ undefined）。 */
function nearest(from: string, root: string, name: string, exists: (path: string) => boolean): string | undefined {
  let at = resolve(from);
  const top = resolve(root);
  for (;;) {
    const file = join(at, name);
    if (exists(file)) return file;
    if (at === top || dirname(at) === at || relative(top, at).startsWith('..')) return undefined;
    at = dirname(at);
  }
}

/** 指紋: 打った folder から上へ辿って最初に在る lock・toolchain の file の、名と中身の hash（無い名は飛ばす）。 */
export function fingerprint(cwd: string, worktree: string, read: (path: string) => string | undefined = readOrUndefined): string {
  const hash = createHash('sha256');
  for (const name of PRINT_FILES) {
    const file = nearest(cwd, worktree, name, p => read(p) !== undefined);
    if (file !== undefined) hash.update(`${relative(worktree, file)}\0${read(file) ?? ''}\0`);
  }
  return hash.digest('hex').slice(0, 16);
}

/** node_modules の folder（打った folder から worktree の根まで上へ辿って最初に在る物）。無ければ依存を入れる前とみなす（vitest の初回）。 */
export const nodeModules = (cwd: string, worktree: string, exists: (path: string) => boolean = existsSync): string | undefined => nearest(cwd, worktree, 'node_modules', exists);

/** cargo の命令の作り物の profile の folder の名（`--release`・`-r`・bench は release、`--profile <名>` は dev・test が debug でほかはその名、無ければ debug）。 */
export function cargoProfileDir(words: string[]): string {
  const at = words.findIndex(w => w === '--profile' || w.startsWith('--profile='));
  const named = at === -1 ? undefined : words[at]?.startsWith('--profile=') === true ? words[at]?.slice('--profile='.length) : words[at + 1];
  if (named !== undefined) return named === 'dev' || named === 'test' ? 'debug' : named === 'bench' ? 'release' : named;
  if (words.includes('--release') || words.includes('-r') || words.includes('bench')) return 'release';
  return 'debug';
}

/** cargo の target の folder（CARGO_TARGET_DIR か、打った folder から上へ辿って最初に Cargo.lock の在る folder の target）。無ければ clean の後とみなす。 */
export function cargoTarget(cwd: string, worktree: string, env: NodeJS.ProcessEnv, exists: (path: string) => boolean = existsSync): string | undefined {
  if (env.CARGO_TARGET_DIR !== undefined && env.CARGO_TARGET_DIR !== '') return resolve(cwd, env.CARGO_TARGET_DIR);
  const lock = nearest(cwd, worktree, 'Cargo.lock', exists);
  return lock === undefined ? undefined : join(dirname(lock), 'target');
}

/**
 * target の profile の folder に、cargo の作り物の指紋が在るか。前の形は `<profile>/.fingerprint/<crate>-<hash>`、
 * Cargo 1.100 の形は `<profile>/build/<crate>/<hash>/fingerprint`（.fingerprint が無い。台帳 #2871・local-25）。どちらかに空でない指紋の folder が 1 つあれば作り済み。
 * CACHEDIR.TAG だけの target・build script の出力だけの `build/<crate>-<hash>/`（前の形）と `build/<crate>/<hash>/out`（Cargo 1.100 の形）は、作り済みと見ない（review-9 の指摘 2・5）。
 * build-dir を target の外に分けた設定（`CARGO_BUILD_BUILD_DIR`・`build.build-dir`）は読まない: 指紋が target の外に置かれるので、作り済みでも初回とみなす（断る側に倒れる。local-25 の review-1 の指摘 1）。
 */
export function cargoMade(profileDir: string): boolean {
  const list = (path: string): string[] => {
    try {
      return readdirSync(path);
    }
    catch {
      return [];
    }
  };
  if (list(join(profileDir, '.fingerprint')).length > 0) return true;
  const build = join(profileDir, 'build');
  return list(build).some(crate => list(join(build, crate)).some(hash => list(join(build, crate, hash, 'fingerprint')).length > 0));
}

/** 読めれば中身、無ければ undefined。 */
function readOrUndefined(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  }
  catch {
    return undefined;
  }
}

/** 終わりの行が無い回の、読み（流れている・長さ不明）。heavy runs の出力に使う。 */
export const endText = (s: RunStart, runs: Runs, now: Date, procs: RunProcs): string => {
  const end = runs.ends.get(s.id);
  if (end?.stuck !== undefined && end.stuck.length > 0 && stuckAlive(end.stuck, procs)) return `止めきれない（${stuckText(end.stuck)} が残る。流れている回に数える）`;
  if (end !== undefined) return `${end.seconds} 秒・終了 ${end.status ?? end.signal ?? '?'}${end.stopped === undefined ? '' : `（${end.stopped}）`}`;
  if (s.mode === 'raw') return '素で打った（長さは記録しない）';
  return running(s, runs, now, procs) ? '流れている' : '長さ不明（終わりの行が無い）';
};

/**
 * 終わりの知らせが無いまま process が居なくなった回と、止めきれなかった process が居なくなった回（サービスが、判じの前に片付ける）。
 * host の控えの、pid を持つ回だけ（素の回・push の確かめは、サービスも流れている回に数えない）。
 */
export function goneRuns(runs: Runs, now: Date, procs: RunProcs): { id: string, pid: number, pidStarted?: string }[] {
  const edge = now.getTime() - RUNNING_MAX_MINUTES * 60_000;
  return runs.starts.flatMap((s) => {
    if (s.pid === undefined || s.mode === 'raw' || s.mode === 'push') return [];
    const end = runs.ends.get(s.id);
    const stuck = (end?.stuck ?? []).length > 0;
    // 終わりの行の在る回は、止めきれなかった残りが居なくなった時だけ。無い回は、流れていると読む長さの内で、process が居ない時だけ。
    if (end !== undefined ? !stuck : Date.parse(s.at) < edge) return [];
    if (running(s, runs, now, procs)) return [];
    return [{ id: s.id, pid: s.pid, ...(s.started === undefined ? {} : { pidStarted: s.started }) }];
  });
}
