// 手で流した重い命令の記録（t-mjns の段 1。roster を動かす環境に 1 つ: 許しの記録 load-permits.md の隣の heavy-runs.jsonl）。
// roster heavy run が 1 回に 2 行（始めと終わり）を書き、guard が素で打つ印の枠で素で打った物を 1 行書く。DevOps Engineer メンバーは、流した数を
// メンバーの知らせに頼らずに roster heavy runs で読む（#2671 の「数を知らずに判じる」形を無くす）。短い物の判じ（30 分の数・前の回の長さ）と、
// 流れている回の数え（鍵を放してから子が ps に出るまでの隙を埋める）も、この記録で引く。
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { LOCK_WAIT_MS, RUNNING_MAX_MINUTES, SHORT_SECONDS, SHORT_WINDOW_MINUTES, withDirLock } from './heavy.ts';
import type { RunKind } from './heavy-kind.ts';

/** 記録の file の名。 */
export const RUNS_FILE = 'heavy-runs.jsonl';
/** 読み書きの間だけ持つ鍵の名。heavy run は、判じてから始めの行を書くまで、この鍵を持つ（2 人が同時に打っても 1 人ずつ数える）。 */
export const RUNS_LOCK = 'heavy-runs.lock';
/** 記録を残す長さ（日）。長さの覚え（型ごとのいちばん新しい回）は、これを過ぎても残す。 */
export const KEEP_DAYS = 7;

/** 数える種: 型の種と、共有の口を開く撮り。 */
export type RunGroup = RunKind | 'shot';

/** 流し方。permit は自分の枠の内・short は枠の外の短い物・raw は素で打つ印の枠で素で打った物（guard が書く。終わりの行は無い）。 */
export type RunMode = 'permit' | 'short' | 'raw';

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
   * repo（git の共通の folder。同じ repo の worktree はみな同じ）。長さの覚えは worktree でなく repo で引き継ぐ（課題・PR ごとに worktree を切っても初回にしない。
   * DevOps の答え・Director の決め。t-mjns）。前の版の行（無い）は worktree で引く。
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
}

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

/** 長さの覚えを引く物（repo か、前の版の行なら worktree・folder・型・指紋）。 */
export type LengthShape = Pick<RunStart, 'repo' | 'worktree' | 'dir' | 'shape' | 'print'>;

/** 長さの覚えを引く鍵（同じ repo・folder・型・指紋。lock・toolchain が替われば指紋が替わる）。 */
const lengthKey = (s: LengthShape): string => JSON.stringify([s.repo ?? s.worktree, s.dir, s.shape, s.print]);

/**
 * 残す行: KEEP_DAYS 日の内の行と、長さの鍵ごとの「いちばん新しい 0 で終わった回」「いちばん新しい長い回（SHORT_SECONDS 以上）」（日を過ぎても長さの覚えを忘れない）。
 * repo（前の版の行は worktree）が無くなった型の古い行は落とす。終わりの行は、始めの行が残る物だけ残す。
 */
export function keptRuns(runs: Runs, now: Date, exists: (path: string) => boolean = existsSync): Runs {
  const edge = now.getTime() - KEEP_DAYS * 86_400_000;
  const memory = new Set<string>();
  const seen = new Set<string>();
  for (const s of [...runs.starts].sort((x, y) => Date.parse(y.at) - Date.parse(x.at))) {
    const end = runs.ends.get(s.id);
    if (end === undefined || s.mode === 'raw') continue;
    const tag = end.seconds >= SHORT_SECONDS ? 'long' : end.status === 0 ? 'ok' : undefined;
    if (tag === undefined) continue;
    const k = `${lengthKey(s)}:${tag}`;
    if (seen.has(k)) continue;
    seen.add(k);
    memory.add(s.id);
  }
  const starts = runs.starts.filter(s => Date.parse(s.at) >= edge || (memory.has(s.id) && exists(s.repo ?? s.worktree)));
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
    }
    return answer;
  }, waitMs);
}

/** 1 行を書き足す（終わりの行・guard の raw の行）。 */
export const appendRun = (dir: string, now: () => Date, row: RunStart | RunEnd, waitMs = LOCK_WAIT_MS): void => withRuns(dir, now, () => ({ rows: [row], answer: undefined }), waitMs);

/** pid の生き死にと始まった時刻を見る口（試験で替える）。 */
export interface RunProcs {
  /** その pid の process の始まった時刻の字。居なければ undefined。 */
  startedAt(pid: number): string | undefined
}

/**
 * 回が流れているか: 終わりの行が無く、raw でなく、始まりから RUNNING_MAX_MINUTES 分の内で、pid の process が居て、始まった時刻が記録と合う
 * （SIGKILL で終わりの行を残さずに死んだ回の pid が、ほかの process に使い回されても数えない）。
 */
export function running(s: RunStart, runs: Runs, now: Date, procs: RunProcs): boolean {
  if (runs.ends.has(s.id) || s.mode === 'raw' || s.pid === undefined) return false;
  if (now.getTime() - Date.parse(s.at) > RUNNING_MAX_MINUTES * 60_000) return false;
  const started = procs.startedAt(s.pid);
  return started !== undefined && (s.started === undefined || s.started === started);
}

/** 窓（SHORT_WINDOW_MINUTES 分）の内に、key が枠の外で流した短い物の数（種を合わせて。撮りも）。 */
export function shortCount(runs: Runs, key: string, now: Date): number {
  const edge = now.getTime() - SHORT_WINDOW_MINUTES * 60_000;
  return runs.starts.filter(s => s.key === key && s.mode === 'short' && Date.parse(s.at) > edge).length;
}

/**
 * 前の回の長さの覚え。`long`（どれかの回が SHORT_SECONDS 秒以上: その型・指紋の間は短い物にしない）・秒（いちばん新しい 0 で終わった回の長さ）・
 * `none`（初回: 覚えが無い。落ちた回・止めた回・終わりの行の無い回は、短い物の元にしない）。
 */
export function lastLength(runs: Runs, shape: LengthShape): number | 'long' | 'none' {
  const k = lengthKey(shape);
  let latest: number | undefined;
  for (const s of runs.starts) {
    if (s.mode === 'raw' || lengthKey(s) !== k) continue;
    const end = runs.ends.get(s.id);
    if (end === undefined) continue;
    if (end.seconds >= SHORT_SECONDS) return 'long';
    if (end.status === 0) latest = end.seconds;
  }
  return latest ?? 'none';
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

/** cargo の target の folder（CARGO_TARGET_DIR か、打った folder から上へ辿って最初に Cargo.lock の在る folder の target）。無ければ clean の後とみなす。 */
export function cargoTarget(cwd: string, worktree: string, env: NodeJS.ProcessEnv, exists: (path: string) => boolean = existsSync): string | undefined {
  if (env.CARGO_TARGET_DIR !== undefined && env.CARGO_TARGET_DIR !== '') return resolve(cwd, env.CARGO_TARGET_DIR);
  const lock = nearest(cwd, worktree, 'Cargo.lock', exists);
  return lock === undefined ? undefined : join(dirname(lock), 'target');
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
  if (end !== undefined) return `${end.seconds} 秒・終了 ${end.status ?? end.signal ?? '?'}`;
  if (s.mode === 'raw') return '素で打った（長さは記録しない）';
  return running(s, runs, now, procs) ? '流れている' : '長さ不明（終わりの行が無い）';
};
