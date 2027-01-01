// roster push: repo に宣言した確かめ（push の前に流す物）を全て流し、全て通った時だけ、確かめた commit を push する（t-fcp8。監査 audit-2 の R15）。
// 確かめの一覧は、push する commit の .claude/roles/config.jsonc の push の欄から読む（t-f73c。一覧を足す PR・新しい repo の初めの PR も、その一覧で確かめて push できる）。
// branch が一覧に加えた変更（消した・変えた・足した）は、main と分かれた所（merge-base）の一覧と比べて毎回出し、記録に残す。消す・変えるのを見るのは PR のレビュー（メンバーは必ず頼む。t-f73c の confirm-1）。
// push の先は、いつも手元の branch と同じ名（upstream では決めない。origin/main から切った branch は origin/main を追うため。review-3 の指摘 1）。
// path では選ばず、宣言した確かめを毎回全て流す（4 repo の主な CI は、どれも pull_request に paths が無い）。
// 確かめは shell を通さずに語の並びで打つ（; や pipe で終了コードが隠れる形を、設定の中にも作らない）。
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, lstatSync, lutimesSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { loadavg } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
import type { Context } from '../context.ts';
import { originRepo } from '../doc-mismatch.ts';
import { gitEnv } from '../exec.ts';
import { walkPrefix } from '../guard.ts';
import { permitsDir } from '../heavy.ts';
import { groupMembers } from '../heavy-group.ts';
import { holdOf } from '../heavy-hold.ts';
import { readRun, type RunKind } from '../heavy-kind.ts';
import { fingerprint } from '../heavy-runs.ts';
import { parseJsonc } from '../jsonc.ts';
import { prunePushLogs, PUSH_LOG_DAYS } from '../push-prune.ts';
import { CHECK_TIMEOUT_SECONDS, missingDirLine, SIDE_LOAD_LIMIT, type SideRun, spawnErrorLine, startSide, TIMED_OUT, timeoutLine } from '../push-side.ts';
import { type HeavyKind, PushWait } from '../push-wait.ts';
import { keyOf, selfOf } from '../self.ts';
import { scanShellVars, SHELL_VAR_CHECK, shellVarLines } from '../shell-vars.ts';
import { recordsOf } from '../heavy-records.ts';

/** 終了コード（roster watch に合わせる）。 */
export const PUSH_EXIT = { pushed: 0, error: 1, pushFailed: 2, failed: 10, waitedOut: 20 } as const;

/** push の記録の file（state の下。roster を動かす環境の外には写さない）。 */
export const PUSH_LOG = 'pushes.jsonl';

/** 宣言した確かめ 1 つ。 */
export interface PushCheck {
  name: string
  /** 打つ命令（語の並び。shell を通さない）。 */
  run: string[]
  /** repo の根からの folder（無ければ根）。 */
  dir?: string
  /** 足す環境変数（値は字）。 */
  env?: Record<string, string>
  /** 時間の限り（秒。無ければ CHECK_TIMEOUT_SECONDS）。過ぎたら止めて「落ちた（時間切れ）」とする。 */
  timeoutSeconds?: number
  /**
   * 流す列（local-28）。side と書いた確かめは横の列で、書かない確かめ（主の列）と同じ時に流す（横の列の中は順に 1 つずつ）。
   * 重い種（cargo・vitest など。型の表で読める物）は書けない。横の列を起こす時の 1 分の load が SIDE_LOAD_LIMIT 以上なら、全て順に流す。
   */
  lane?: 'side'
}

/** roster push の旗と、打った folder。 */
export interface PushOptions {
  /** 命令を打った folder（git の worktree の中）。 */
  cwd: string
  /** release の tag を push する（確かめは流さない。tag の commit が origin の既定の branch に在る時だけ）。 */
  tag?: string
  forceWithLease?: boolean
  /** 宣言の無い repo で、確かめを流さずに push する訳（宣言のある repo では断る）。 */
  noChecks?: string
  /** git push を打ち直す前に待つ長さ（ミリ秒。無ければ PUSH_RETRY_DELAY_MS。試験で 0 にする）。 */
  retryDelayMs?: number
  /** 重い確かめの重なりを待つ間の眠り（ms。無ければ本当に待つ。試験は時計を進める物に替える。push-wait.ts）。 */
  waitSleep?: (ms: number) => void
  /** 今の 1 分の load（無ければ本物。試験で替える。push-wait.ts の PUSH_LOAD_LIMIT）。 */
  load?: () => number
  /**
   * 外へ出す字の当て（outbound.ts の pushOutbound・outboundTagGate。命令の入口が、push の前に非同期で当てた結果）。sha は当てた commit（tag では無し）、
   * refusal は止める訳（通すなら無し）。当てた commit と push する commit が違えば断る（当てた後に commit を足した）。
   */
  outbound?: { sha?: string, refusal?: string }
}

/** 終了コードと、出す行。 */
export interface PushResult {
  code: number
  lines: string[]
  /** pushes.jsonl に書いた記録（書いた時だけ。読み直さずに、たまに落ちる試験を探す所へ渡す。ほかのメンバーの push の行と取り違えないため）。 */
  record?: PushRecord
}

/** 確かめ 1 つの結果。 */
interface CheckResult {
  name: string
  code: number
  seconds: number
  log: string
  /** roster が時間の限りで止めた（確かめ自身が 124 で終わったのと分ける）。 */
  timedOut?: true
}

/**
 * 記録に残す確かめ 1 つの結果。落ちた確かめは、log の path と、たまに落ちる試験を見分ける材料も持つ（t-q49q。commands/flaky.ts の findPushFlaky が読む）:
 * 時間切れか（timedOut）・log の試験の落ちの行（failedTests）・依存（node_modules）が無かったか（missingDeps）。
 */
export interface PushCheckRecord {
  name: string
  code: number
  seconds: number
  log?: string
  timedOut?: true
  failedTests?: string[]
  missingDeps?: true
  /** 横の列で流した（2 列で流した回の、横の列の確かめだけ）。 */
  lane?: 'side'
}

/** push の記録 1 件（pushes.jsonl）。 */
export interface PushRecord {
  at: string
  key?: string
  role?: string
  repo: string
  /** push した先（branch の名か、tags/<tag>）。 */
  target: string
  sha?: string
  checks: PushCheckRecord[]
  /**
   * 確かめを流した時の、git に入っていない試験の file（*.test.*・*.spec.*・tests/ の下など）の並び。
   * 同じ commit の前の落ちと比べ、違えば（作りかけの試験の file を足した・消した）、作業の木が違うので揺れに数えない。
   * 試験でない file（1 度目の確かめが残した物など）は見ない。
   */
  untrackedTests?: string[]
  code: number
  /** waited-out は、重い確かめの重なりを待つ上限を過ぎた（push-wait.ts。確かめは途中まで・push していない）。 */
  result: 'pushed' | 'failed' | 'refused' | 'push-failed' | 'waited-out'
  /** 確かめの前に、重い確かめの重なり・push を待たせる枠を待った（待った時だけ）。秒は push 1 回で合わせた長さ、lines は出した待つ行。 */
  waited?: { seconds: number, lines: string[] }
  noChecks?: string
  /** 断った・落ちた訳（1 行）。 */
  reason?: string
  /** git push（fetch）が落ちた時の、git の誤りの出力（空行を除いた終わりの GIT_ERROR_RECORD_LINES 行）。 */
  stderr?: string[]
  /** git push が 1 度落ちて打ち直した（AI-74）。1 度目の誤りの出力と、打ち直しの結果（already は、1 度目が remote に届いていた）。打ち直しが落ちたのに届いていた時は、2 度目の出力（second）も残す（review-2 の提案 2）。 */
  retry?: { first: string[], outcome: 'pushed' | 'push-failed' | 'already', second?: string[] }
  /** branch が一覧に加えた変更（差が無ければ無い）。 */
  configDiff?: ConfigDiff
  /** 確かめの前に source を touch した（CARGO_TARGET_DIR が worktree の外を指した時だけ。t-7je3）。 */
  touched?: Touched
  /** 確かめを流し始めてから流し終えるまでの秒（待ちも入る。確かめを流した回だけ。2 列で流した回は、確かめの秒の和より短い。local-28）。 */
  checksSeconds?: number
  /**
   * 設定に横の列（lane: side）が在る回の、流し方（local-28）。two は 2 列で流した、sequential は順に流した（reason に訳）。
   * side は横の列の確かめの名、loadStart は流し方を決めた時の 1 分の load、loadMax は 2 列で流した間に見た 1 分の load の最大。
   */
  lanes?: { mode: 'two' | 'sequential', side: string[], loadStart: number, loadMax?: number, reason?: string }
  /** 組み込みの確かめ shell-var-boundary が当てた所（file の path と行の番号を「:」でつないだ字。当たった時だけ。local-16）。 */
  shellVars?: string[]
}

/** 確かめの前に touch した物（t-7je3）。 */
export interface Touched {
  /** 時刻を今にした追われた file の数。 */
  files: number
  /** 木に無いので飛ばした path の数（初めていない submodule・sparse checkout の外など）。 */
  skipped: number
  /** worktree の外の target（realpath。重ねない）。 */
  targetDirs: string[]
  /** 外を指した確かめの名。 */
  checks: string[]
}

/** branch が確かめの一覧に加えた変更（main と分かれた所の一覧と、push する commit の一覧の比べ）。 */
export interface ConfigDiff {
  /** 比べた元: main と分かれた所か、それが取れない・読めない時の origin の既定の branch の先か、origin に既定の branch がまだ無い（初めの push）時の空。 */
  base: 'merge-base' | 'default-branch' | 'none'
  /** 消した確かめの名。 */
  removed: string[]
  /** 同じ名で run・dir・env・timeoutSeconds のどれかを変えた確かめの名。 */
  changed: string[]
  /** 足した確かめの名。 */
  added: string[]
  /** push の欄ごと消した。 */
  sectionRemoved?: true
  /** 分かれた後に main に足され、この branch に無い確かめの名（取り込めば流れる。差には数えない）。 */
  mainAdded?: string[]
  /** 分かれた後に main が中身を変え、この branch では古いままの確かめの名（取り込めば新しい中身で流れる。差には数えない）。 */
  mainChanged?: string[]
  /** 比べる元の一覧が読めない（形が違う・object が無い。差は出していない）。 */
  baseUnreadable?: true
}

// 時間の限りの既定と時間切れの終了コードは、横の列の子も使うので push-side.ts に置く。
export { CHECK_TIMEOUT_SECONDS, TIMED_OUT };

/** 落ちた確かめの log から出す終わりの行の数。 */
const TAIL_LINES = 40;
/** 注意に名を出す untracked の file の数。 */
const UNTRACKED_SHOWN = 10;
/** 画面に出す、git の誤りの出力の行の数（終わりから）。 */
const GIT_ERROR_LINES = 20;
/** 記録に残す、git の誤りの出力の行の数（終わりから）。GitHub の決まりの断りは remote: の行が長く、頭の訳（GH013 など）が画面の 20 行から落ちうるので、多めに残す（review-1 の提案 5）。 */
const GIT_ERROR_RECORD_LINES = 200;
/**
 * git push が、訳の分かる断り（rejected・declined）でなく落ちた時に、打ち直す前に待つ長さ（ミリ秒）。
 * 同じ GitHub の repo へ別のメンバーが 1〜2 秒の内に push した時に 1 度落ちた（台帳 #1014・#1038。AI-74）ので、その push が終わるのを待つ。
 */
export const PUSH_RETRY_DELAY_MS = 5000;

/** git の誤りの出力の行（空行を除き、終わりの limit 行。既定は記録に残す数）。 */
export function gitErrorLines(stderr: string, limit = GIT_ERROR_RECORD_LINES): string[] {
  return stderr.split('\n').map(l => l.trimEnd()).filter(l => l.trim() !== '').slice(-limit);
}

/**
 * 訳の 1 行: ref の断りの行（`! [...]`）・`fatal:`・`error:`（`failed to push some refs` は訳を言わないので除く）・`remote: error`/`remote: fatal` の順に探し、無ければ最後の行。
 * 前は最後の行だけを出し、どの落ちも `error: failed to push some refs to …` になって訳が見えなかった（AI-74）。
 */
export function gitReason(stderr: string): string {
  const lines = gitErrorLines(stderr);
  const telling = lines.find(l => /^\s*!\s/.test(l))
    ?? lines.find(l => /^(fatal|error):/.test(l) && !l.includes('failed to push some refs'))
    ?? lines.find(l => /^remote:\s*(fatal|error)/i.test(l));
  return (telling ?? lines.at(-1) ?? '').trim();
}

/**
 * 打ち直しても同じ落ちの形（打ち直さない）:
 * remote が先に進んだ・lease が古い（`! [rejected]`）、remote の hook や決まりの断り（ref の行の訳の `(… hook declined)`・`(push declined …)` と、remote: error: GH013 などの行）、
 * 認証と権限の落ち（Permission denied (publickey)・Authentication failed・ERROR: Permission to … denied・`workflow` scope の無い token）。
 * declined は ref の行の訳の決まった句だけで見る（branch・repo の名は To の行にも `(cannot lock ref 'refs/heads/<名>')` の中にも出るので、名に declined を含むと一時の落ちまで打ち直さなくなるため。review-1 の提案 1・2）。
 */
const NOT_RETRYABLE = [
  /^\s*!\s*\[rejected\]/m,
  /^\s*!\s*\[remote rejected\].*\((?:[\w\s-]*hook declined|push declined\b[^)]*)\)\s*$/m,
  /^remote:\s*error:\s*GH\d{3}\b/m,
  /Permission denied \(|Authentication failed|^ERROR: Permission to \S+ denied|without `workflow` scope/m,
];

/** 打ち直して通りうる落ちか（NOT_RETRYABLE のどれにも当たらない）。 */
export function pushRetryable(stderr: string): boolean {
  return !NOT_RETRYABLE.some(re => re.test(stderr));
}

/** git の誤りの出力を、画面に出す形にする（終わりの GIT_ERROR_LINES 行。行の頭に印を付け、roster の行と分ける）。 */
const gitOutput = (stderr: string[]): string[] => stderr.slice(-GIT_ERROR_LINES).map(l => `  git| ${l}`);

/** 手を止めて待つ（roster push は同期で動く）。 */
function waitSync(ms: number): void {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 設定の push の欄を読む。無ければ undefined。形が違えば訳を投げる。 */
export function parsePushChecks(text: string, where: string): PushCheck[] | undefined {
  const raw = parseJsonc(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const push = (raw as Record<string, unknown>).push;
  if (push === undefined) return undefined;
  const bad = (what: string): never => {
    throw new Error(`${where} の push の欄の形が違います（${what}）。書き方は docs の「設定」の push の欄`);
  };
  if (typeof push !== 'object' || push === null || Array.isArray(push)) bad('object でない');
  const checks = (push as Record<string, unknown>).checks;
  if (!Array.isArray(checks) || checks.length === 0) bad('checks が 1 つ以上の並びでない');
  const names = new Set<string>();
  return (checks as unknown[]).map((c, i) => {
    if (typeof c !== 'object' || c === null || Array.isArray(c)) return bad(`checks[${i}] が object でない`);
    const o = c as Record<string, unknown>;
    if (typeof o.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(o.name)) bad(`checks[${i}].name は英数字と _ . - の字`);
    const name = o.name as string;
    if (names.has(name)) bad(`name ${name} が 2 つある`);
    names.add(name);
    if (!Array.isArray(o.run) || o.run.length === 0 || !o.run.every(w => typeof w === 'string') || o.run[0] === '') bad(`${name} の run は字の並び（頭の命令の名は空でない）`);
    const check: PushCheck = { name, run: o.run as string[] };
    if (o.dir !== undefined) {
      if (typeof o.dir !== 'string' || isAbsolute(o.dir) || normalize(o.dir).split(/[\\/]/).includes('..')) bad(`${name} の dir は repo の中の相対の path`);
      check.dir = o.dir as string;
    }
    if (o.env !== undefined) {
      if (typeof o.env !== 'object' || o.env === null || Array.isArray(o.env) || !Object.values(o.env).every(v => typeof v === 'string')) bad(`${name} の env は 名 → 字`);
      check.env = o.env as Record<string, string>;
    }
    if (o.timeoutSeconds !== undefined) {
      if (typeof o.timeoutSeconds !== 'number' || !Number.isInteger(o.timeoutSeconds) || o.timeoutSeconds <= 0) bad(`${name} の timeoutSeconds は 1 以上の整数`);
      check.timeoutSeconds = o.timeoutSeconds as number;
    }
    if (o.lane !== undefined) {
      if (o.lane !== 'side') bad(`${name} の lane は "side" だけ（主の列は lane を書かない）`);
      const kind = readRun(check.run).kind;
      if (kind !== undefined) bad(`${name} は重い種（${kind}）なので、横の列（lane: side）に書けない（重い種は主の列で 1 本ずつ流す）`);
      check.lane = 'side';
    }
    return check;
  });
}

/** 設定の file の、repo の根からの path。 */
const CONFIG_PATH = '.claude/roles/config.jsonc';

/** 一覧を読んだ結果: 在る・無い（file か欄が無い）・読めない（形が違う・object が無い）。 */
export type ReadChecks = { kind: 'some', checks: PushCheck[] } | { kind: 'none' } | { kind: 'bad', message: string };

/** commit（rev）の設定の push の欄を読む。file の無さと読めなさ（shallow な clone で object が無いなど）を分ける（review-2 の指摘 4）。 */
function readChecks(ctx: Context, root: string, rev: string, where: string): ReadChecks {
  const listed = git(ctx, root, ['ls-tree', '--name-only', rev, '--', CONFIG_PATH]);
  if (listed.status !== 0) return { kind: 'bad', message: `${where} を読めない（git ls-tree が落ちた）` };
  if (listed.stdout.trim() === '') return { kind: 'none' };
  const shown = git(ctx, root, ['show', `${rev}:${CONFIG_PATH}`]);
  if (shown.status !== 0) return { kind: 'bad', message: `${where} を読めない（git show が落ちた）` };
  try {
    const checks = parsePushChecks(shown.stdout, where);
    return checks === undefined ? { kind: 'none' } : { kind: 'some', checks };
  }
  catch (e) {
    return { kind: 'bad', message: (e as Error).message };
  }
}

/** 確かめ 1 つの、変えた欄の名。 */
function changedFields(a: PushCheck, b: PushCheck): string[] {
  const same = (x: unknown, y: unknown): boolean => JSON.stringify(x) === JSON.stringify(y);
  const sorted = (env?: Record<string, string>) => env === undefined ? undefined : Object.fromEntries(Object.entries(env).sort(([k], [l]) => k.localeCompare(l)));
  return [
    ...(same(a.run, b.run) ? [] : ['run']),
    ...((a.dir ?? '.') === (b.dir ?? '.') ? [] : ['dir']),
    ...(same(sorted(a.env), sorted(b.env)) ? [] : ['env']),
    ...(a.timeoutSeconds === b.timeoutSeconds ? [] : ['timeoutSeconds']),
    ...(a.lane === b.lane ? [] : ['lane']),
  ];
}

/** 差と、変えた欄の名を添えた字（出す行のため）。 */
export interface DiffResult {
  diff: ConfigDiff
  changedDetail: string[]
  mainChangedDetail: string[]
}

/**
 * branch が一覧に加えた変更を、比べる元（main と分かれた所）の一覧と比べて出す。差も注意も無ければ undefined。
 * main の先と比べないのは、取り込んでいない branch で、main に後から足された確かめを「消した」と読まないため（t-f73c の plan-2）。
 * 分かれた後に main が足した・変えた確かめは、branch に無い・古いままなら、差に数えずに mainAdded・mainChanged に出す（review-2 の指摘 1）。
 */
export function diffChecks(baseRef: ConfigDiff['base'], base: ReadChecks, head: PushCheck[] | undefined, main: ReadChecks): DiffResult | undefined {
  if (base.kind === 'bad') return { diff: { base: baseRef, removed: [], changed: [], added: [], baseUnreadable: true }, changedDetail: [], mainChangedDetail: [] };
  const before = base.kind === 'some' ? base.checks : [];
  const after = head ?? [];
  const beforeByName = new Map(before.map(c => [c.name, c]));
  const afterByName = new Map(after.map(c => [c.name, c]));
  const removed = before.filter(c => !afterByName.has(c.name)).map(c => c.name);
  const added = after.filter(c => !beforeByName.has(c.name)).map(c => c.name);
  const changed: string[] = [];
  const changedDetail: string[] = [];
  for (const c of after) {
    const old = beforeByName.get(c.name);
    const fields = old === undefined ? [] : changedFields(old, c);
    if (fields.length === 0) continue;
    changed.push(c.name);
    changedDetail.push(`${c.name}（${fields.join('・')}）`);
  }
  const mainAdded: string[] = [];
  const mainChanged: string[] = [];
  const mainChangedDetail: string[] = [];
  if (baseRef === 'merge-base' && main.kind === 'some') {
    for (const m of main.checks) {
      const old = beforeByName.get(m.name);
      const mine = afterByName.get(m.name);
      if (old === undefined) {
        if (mine === undefined) mainAdded.push(m.name);
        continue;
      }
      const fields = changedFields(old, m);
      if (fields.length === 0 || mine === undefined || changedFields(old, mine).length > 0) continue;
      mainChanged.push(m.name);
      mainChangedDetail.push(`${m.name}（${fields.join('・')}）`);
    }
  }
  const sectionRemoved = before.length > 0 && head === undefined;
  if (removed.length + changed.length + added.length + mainAdded.length + mainChanged.length === 0) return undefined;
  return {
    diff: {
      base: baseRef,
      removed,
      changed,
      added,
      ...(sectionRemoved ? { sectionRemoved: true as const } : {}),
      ...(mainAdded.length > 0 ? { mainAdded } : {}),
      ...(mainChanged.length > 0 ? { mainChanged } : {}),
    },
    changedDetail,
    mainChangedDetail,
  };
}

/** 差を出す行。from は比べた元の字。消した・変えたがあれば、PR の本文に訳を書き、レビューを必ず頼む案内も出す。 */
function diffLines(d: DiffResult, from: string): string[] {
  const { diff } = d;
  if (diff.baseUnreadable === true) return [`注意: 確かめの一覧の差は出していない（${from}、その一覧が読めない）`];
  const parts = [
    ...(diff.sectionRemoved === true ? [`push の欄ごと消した（あった確かめ: ${diff.removed.join('・')}）`] : diff.removed.length > 0 ? [`消した: ${diff.removed.join('・')}`] : []),
    ...(d.changedDetail.length > 0 ? [`変えた: ${d.changedDetail.join('・')}`] : []),
    ...(diff.added.length > 0 ? [`足した: ${diff.added.join('・')}`] : []),
  ];
  const lines = parts.length > 0 ? [`確かめの一覧の差（${from}）: ${parts.join('／')}`] : [];
  if (diff.removed.length + diff.changed.length > 0) lines.push('  → PR の本文に差と訳を書き、依頼書に無くてもレビューを必ず頼む（--focus に「push の一覧の変更」）。判定が届くまで merge しない');
  const behind = [
    ...(diff.mainAdded === undefined ? [] : [`足された: ${diff.mainAdded.join('・')}`]),
    ...(d.mainChangedDetail.length === 0 ? [] : [`変えられた: ${d.mainChangedDetail.join('・')}`]),
  ];
  if (behind.length > 0) lines.push(`注意: main に後から足された確かめ・変えられた確かめが、この branch に無いか古いまま（流していない・古い中身で流した。origin の既定の branch を取り込めば流れる）: ${behind.join('／')}`);
  return lines;
}

/** git を打つ（cwd で）。訳の行（gitReason）と打ち直すか（pushRetryable）を誤りの字で見分けるので、言葉の設定に依らせない（gitEnv。AI-120）。 */
function git(ctx: Context, cwd: string, args: string[]) {
  return ctx.exec('git', args, { cwd, env: gitEnv() });
}

/** git の答えの 1 行目（落ちたら undefined）。 */
function gitLine(ctx: Context, cwd: string, args: string[]): string | undefined {
  const r = git(ctx, cwd, args);
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** origin の既定の branch の名（手元の origin/HEAD、無ければ remote に聞き、それも読めなければ main）。 */
function defaultBranch(ctx: Context, root: string): string {
  const head = gitLine(ctx, root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  if (head !== undefined && head !== '') return head.replace(/^refs\/remotes\/origin\//, '');
  const remote = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(git(ctx, root, ['ls-remote', '--symref', 'origin', 'HEAD']).stdout);
  return remote?.[1] ?? 'main';
}

/** 追われている file の、commit していない変更（無ければ空）。git status が落ちたら undefined（読めない物を「変更が無い」と読まない。review-3 の指摘 7）。 */
function trackedChanges(ctx: Context, root: string): string | undefined {
  const r = git(ctx, root, ['status', '--porcelain', '--untracked-files=no']);
  return r.status === 0 ? r.stdout.trim() : undefined;
}

/** 指す commit が checkout とずれた submodule の path（`git submodule status` の行の頭が +）。submodule が無ければ空。 */
function driftedSubmodules(ctx: Context, root: string): string[] {
  return git(ctx, root, ['submodule', 'status', '--recursive']).stdout.split('\n')
    .filter(l => l.startsWith('+'))
    .map(l => l.slice(1).trim().split(/\s+/)[1] ?? '')
    .filter(p => p !== '');
}

/**
 * 追われている file の変更で断る時の訳。submodule の指す commit のずれは、branch を替えた後に submodule を合わせ忘れた時に出るので、
 * そう言って直し方を出す（t-fcp8 の result-2。capture-ledger の試しで、訳が submodule を言わず戸惑った）。
 */
function changesReason(ctx: Context, root: string): string {
  const drifted = driftedSubmodules(ctx, root);
  const base = '追われている file に commit していない変更がある。commit してから打つ（確かめた木と push する commit を合わせるため）';
  if (drifted.length === 0) return base;
  return `${base}。うち submodule の ${drifted.join('・')} は、指す commit が checkout とずれている（branch を替えた後なら git submodule update --init --recursive で合わせる。submodule を進めたなら、その commit を git add して commit する）`;
}

/** package.json が依存を書いているか（dependencies などに 1 つでも在るか）。読めなければ書いていないとみなす（依存の無い package.json を拾わない。review-13）。 */
function declaresDeps(file: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    return ['dependencies', 'devDependencies', 'optionalDependencies'].some(k => typeof pkg[k] === 'object' && pkg[k] !== null && Object.keys(pkg[k]).length > 0);
  }
  catch {
    return false;
  }
}

/** 依存の入っていない folder（dir と、その直下の folder の package.json のうち、依存を書いていて、隣に node_modules が無い物）。dir は repo の根からの path。 */
function bareDeps(root: string, dir: string): string[] {
  const base = join(root, dir);
  const candidates = [dir, ...(existsSync(base) ? readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.')).map(e => dir === '.' ? e.name : join(dir, e.name)) : [])];
  return candidates.filter(d => existsSync(join(root, d, 'package.json')) && declaresDeps(join(root, d, 'package.json')) && !existsSync(join(root, d, 'node_modules')));
}

/** 秒の字。 */
const secs = (s: number): string => `${s} 秒`;

/** 確かめ 1 つの結果の行。 */
const verdict = (r: CheckResult): string => `${r.code === 0 ? '通った' : '落ちた'}: ${r.name}（終了コード ${r.code}・${secs(r.seconds)}）`;

/** 確かめを 1 つ流す。出力は log の file に書く。 */
function runCheck(root: string, logDir: string, check: PushCheck, now: () => Date): CheckResult {
  const log = join(logDir, `${check.name}.log`);
  const fd = openSync(log, 'w');
  const start = now().getTime();
  const cwd = join(root, check.dir ?? '.');
  const limit = check.timeoutSeconds ?? CHECK_TIMEOUT_SECONDS;
  try {
    if (!existsSync(cwd)) {
      appendFileSync(log, missingDirLine(check.dir));
      return { name: check.name, code: 127, seconds: 0, log };
    }
    const r = spawnSync(check.run[0] as string, check.run.slice(1), {
      cwd,
      env: { ...process.env, ...check.env },
      stdio: ['ignore', fd, fd],
      timeout: limit * 1000,
      killSignal: 'SIGKILL',
    });
    const timedOut = r.error !== undefined && 'code' in r.error && r.error.code === 'ETIMEDOUT';
    if (timedOut) appendFileSync(log, timeoutLine(limit));
    else if (r.error !== undefined) appendFileSync(log, spawnErrorLine(r.error.message));
    const code = timedOut ? TIMED_OUT : r.error === undefined ? (r.status ?? 1) : 127;
    return { name: check.name, code, seconds: Math.round((now().getTime() - start) / 1000), log, ...(timedOut ? { timedOut: true as const } : {}) };
  }
  finally {
    closeSync(fd);
  }
}

/**
 * path の realpath。まだ無い path は、在るいちばん近い祖先の realpath に残りを継ぐ（macOS の /tmp → /private/tmp など、symlink の違いで内を外と読まない）。
 */
function realPathish(path: string): string {
  const rest: string[] = [];
  let p = resolve(path);
  for (;;) {
    try {
      return join(realpathSync(p), ...rest.reverse());
    }
    catch {
      const parent = dirname(p);
      if (parent === p) return resolve(path);
      rest.push(basename(p));
      p = parent;
    }
  }
}

/** 確かめが受ける target の folder の値（確かめの env、無ければ roster push の環境。runCheck が渡すのと同じ。CARGO_TARGET_DIR が先、無ければ CARGO_BUILD_TARGET_DIR）。空は無いとみなす。 */
function targetDirOf(check: PushCheck, env: NodeJS.ProcessEnv): string | undefined {
  const merged = { ...env, ...check.env };
  return [merged.CARGO_TARGET_DIR, merged.CARGO_BUILD_TARGET_DIR].find(v => v !== undefined && v !== '');
}

/**
 * CARGO_TARGET_DIR が worktree の外を指す確かめ（t-7je3）。相対の値は確かめの dir から解く（cargo は cwd から解く）。
 * 外を指す確かめが無ければ undefined。
 */
export function sharedTargets(root: string, checks: PushCheck[], env: NodeJS.ProcessEnv): { targetDirs: string[], checks: string[] } | undefined {
  const realRoot = realPathish(root);
  const dirs = new Set<string>();
  const names: string[] = [];
  for (const check of checks) {
    const value = targetDirOf(check, env);
    if (value === undefined) continue;
    const target = realPathish(resolve(join(root, check.dir ?? '.'), value));
    const rel = relative(realRoot, target);
    const inside = rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
    if (inside) continue;
    dirs.add(target);
    names.push(check.name);
  }
  return names.length === 0 ? undefined : { targetDirs: [...dirs], checks: names };
}

/**
 * worktree の追われた file（submodule の中も）の時刻を、全て同じ今にする（t-7je3。Director の決め「(1) git ls-files -z | xargs -0 touch」を命令の中でする）。
 * symlink は link 自身だけ（指す先は worktree の外もありうる）。木に無い path・folder（初めていない submodule の gitlink）は飛ばす（touch のように空の file を作らない）。
 * ほかの誤りで替えられなければ、その path を返す（確かめを流さずに断るため）。
 */
function touchTracked(ctx: Context, root: string, now: Date): { files: number, skipped: number } | { error: string } {
  const listed = git(ctx, root, ['ls-files', '-z', '--recurse-submodules']);
  if (listed.status !== 0) return { error: `git ls-files が落ちた: ${gitReason(listed.stderr)}` };
  let files = 0;
  let skipped = 0;
  for (const path of listed.stdout.split('\0')) {
    if (path === '') continue;
    const full = join(root, path);
    try {
      if (lstatSync(full).isDirectory()) {
        skipped++;
        continue;
      }
      lutimesSync(full, now, now);
      files++;
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        skipped++;
        continue;
      }
      return { error: `${path} の時刻を替えられない（${(e as Error).message}）` };
    }
  }
  return { files, skipped };
}

/** git に入っていない file（.gitignore の外）。 */
const untrackedFiles = (ctx: Context, root: string): string[] => git(ctx, root, ['ls-files', '--others', '--exclude-standard']).stdout.split('\n').filter(f => f !== '');

/** 試験の file の path（作りかけの試験を拾って落ちた、を見分けるため）。 */
const isTestFile = (path: string): boolean => /\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)(?:tests?|__tests__|e2e)\/|_test\.(?:go|py|rs)$|(?:^|\/)test_[^/]*\.py$/.test(path);

/** 通った確かめの記録（名・終了コード・秒だけ）。 */
const briefOf = ({ name, code, seconds }: CheckResult): PushCheckRecord => ({ name, code, seconds });

/**
 * log の中の、試験の落ちの行（vitest の `FAIL  test/x.test.ts > describe > 名`）。3 つまで。
 * `×` の行は拾わない（終わりにかかった時間が付き、回ごとに字が変わる。file と describe も無い）。
 */
const FAILED_TEST = /^\s*FAIL\s+(\S.*?)\s*$/;
/** 端末の色の字（ESC [ … m）。 */
const COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
function failedTests(log: string): string[] {
  try {
    const found = readFileSync(log, 'utf8').split('\n').map(l => FAILED_TEST.exec(l.replace(COLOR, ''))?.[1]).filter((t): t is string => t !== undefined);
    return [...new Set(found)].slice(0, 3);
  }
  catch {
    return [];
  }
}

/** 落ちた確かめの記録: log の path と、揺れを見分ける材料。 */
function failedRecord(r: CheckResult, check: PushCheck | undefined, root: string): PushCheckRecord {
  const tests = failedTests(r.log);
  const bare = check === undefined ? [] : bareDeps(root, check.dir ?? '.');
  return { ...briefOf(r), log: r.log, ...(r.timedOut === true ? { timedOut: true as const } : {}), ...(tests.length === 0 ? {} : { failedTests: tests }), ...(bare.length === 0 ? {} : { missingDeps: true as const }) };
}

/** log の終わりの行。 */
function tail(log: string): string[] {
  try {
    const lines = readFileSync(log, 'utf8').replace(/\n$/, '').split('\n');
    return lines.slice(-TAIL_LINES);
  }
  catch {
    return [];
  }
}

/** origin の URL から owner/repo（読めなければ repo の folder の名）。 */
function repoName(ctx: Context, root: string): string {
  return originRepo(gitLine(ctx, root, ['remote', 'get-url', 'origin']) ?? '') ?? root.split('/').pop() ?? root;
}

/** 確かめの種（型の表 heavy-kind.ts の readRun で、宣言の run の語から読む。`pnpm test` は vitest。script の中は読まない）。 */
export const checkKind = (check: PushCheck): RunKind | undefined => readRun(check.run).kind;

/** 待ちで本数を数える種（cargo・vitest だけ。Director の線。local-11）。 */
const waitKind = (kind: RunKind | undefined): HeavyKind | undefined => kind === 'cargo' || kind === 'vitest' ? kind : undefined;

/**
 * 重い種の確かめの回を、流した重い命令の記録（heavy-runs.jsonl。roster heavy runs が読む）に書く（local-11。Director の線 (3)「push の確かめの回（種・長さ・load）も出す」）。
 * 確かめが終わってから始めと終わりの 2 行を 1 度に書く（pid を持たせず、流れている回に数えない。数えは ps で見る）。
 * 書けなくても push は止めない（記録は読むための物）。書けなかった訳を返す。
 */
function recordCheck(ctx: Context, root: string, repo: string | undefined, check: PushCheck, kind: RunKind, r: CheckResult, started: Date, load: number): string | undefined {
  const key = keyOf(ctx.env) ?? 'tpm';
  const role = selfOf(ctx.env).roleText;
  const dir = check.dir ?? '.';
  const id = randomUUID();
  try {
    recordsOf(permitsDir(ctx)).host.withRuns(ctx.now, () => ({
      rows: [
        {
          type: 'start',
          id,
          at: started.toISOString(),
          project: basename(ctx.project),
          key,
          ...(role === undefined ? {} : { role }),
          kind,
          command: check.run.join(' ').slice(0, 300),
          worktree: root,
          ...(repo === undefined ? {} : { repo }),
          dir,
          shape: check.run.slice(walkPrefix(check.run).at).join(' '),
          print: fingerprint(join(root, dir), root),
          load: Math.round(load * 100) / 100,
          mode: 'push',
        },
        { type: 'end', id, end: ctx.now().toISOString(), seconds: r.seconds, status: r.code, ...(r.timedOut === true ? { stopped: '時間切れ' } : {}) },
      ],
      answer: undefined,
    }));
    return undefined;
  }
  catch (e) {
    return (e as Error).message;
  }
}

/** roster push の本体。 */
export function push(ctx: Context, options: PushOptions): PushResult {
  const at = ctx.now();
  const key = keyOf(ctx.env);
  const role = selfOf(ctx.env).roleText;
  const root = gitLine(ctx, options.cwd, ['rev-parse', '--show-toplevel']);
  const base = { at: at.toISOString(), ...(key === undefined ? {} : { key }), ...(role === undefined ? {} : { role }) };
  const finish = (record: Omit<PushRecord, 'at' | 'key' | 'role'>, lines: string[]): PushResult => {
    const written: PushRecord = { ...base, ...record };
    ctx.state.append(PUSH_LOG, written);
    return { code: record.code, lines, record: written };
  };
  if (root === undefined) return { code: PUSH_EXIT.error, lines: [`断った: ${options.cwd} は git の worktree の中でない`] };
  const repo = repoName(ctx, root);
  const refuse = (target: string, reason: string, sha?: string, diff?: { result: DiffResult, from: string }): PushResult =>
    finish({ repo, target, ...(sha === undefined ? {} : { sha }), checks: [], code: PUSH_EXIT.error, result: 'refused', reason, ...(diff === undefined ? {} : { configDiff: diff.result.diff }) }, [...(diff === undefined ? [] : diffLines(diff.result, diff.from)), `断った: ${reason}`]);
  const main = defaultBranch(ctx, root);
  const fetched = git(ctx, root, ['fetch', '--quiet', 'origin', main]);
  // origin が空（ref が 1 つも無い。空の repo の初めの push）: fetch は落ちるが、名指し無しの ls-remote は繋がって「無い」（2）を返す。
  // 網の誤り（128）と、中身は在って main だけが無い repo（既定の branch の名を替えた・手元の origin/HEAD が古い）とは分ける（台帳 #531・review-5 の指摘 1）。
  const firstPush = fetched.status !== 0 && git(ctx, root, ['ls-remote', '--exit-code', 'origin']).status === 2;
  if (fetched.status !== 0 && !firstPush) {
    const stderr = gitErrorLines(fetched.stderr);
    return finish({ repo, target: options.tag === undefined ? '' : `tags/${options.tag}`, checks: [], code: PUSH_EXIT.pushFailed, result: 'push-failed', reason: 'fetch が落ちた', stderr }, [`git fetch origin ${main} が落ちた（確かめは流していない・push していない）: ${gitReason(fetched.stderr)}`, ...gitOutput(stderr), '網の誤り（5xx・繋がらない）なら、roster watch github を裏で起こして待ち、戻ってから打ち直す']);
  }

  if (options.tag !== undefined && firstPush) return refuse(`tags/${options.tag}`, `origin に既定の branch（${main}）がまだ無い。release の tag は、main に merge した commit に打つ`);
  if (options.tag !== undefined && options.outbound?.refusal !== undefined) return refuse(`tags/${options.tag}`, options.outbound.refusal);
  if (options.tag !== undefined) return pushTag(ctx, root, main, options.tag, refuse, finish, repo);

  const branch = gitLine(ctx, root, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (branch === undefined) return refuse('', 'HEAD が branch でない（detached）。branch を作ってから打つ');
  const target = branch;
  // 空の repo の初めの push は、既定の branch を作る push なので、main の上からだけ打つ（ほかの名の branch を先に出すと、GitHub はそれを既定の branch にする。review-5 の指摘 2）。
  if (firstPush && target !== main) return refuse(target, `origin が空（ref が 1 つも無い）。初めの push は ${main} の上から打つ（既定の branch を作るため。ほかの名の branch を先に出すと、それが既定の branch になる）`);
  if (target === main && !firstPush) return refuse(target, `既定の branch（${main}）の上にいる。main から branch を切り（git switch -c <名>）、その branch で打つ`);
  if (options.noChecks?.trim() === '') return refuse(target, '--no-checks には訳を書く（空は受けない）');
  const changes = trackedChanges(ctx, root);
  if (changes === undefined) return refuse(target, 'git status が読めない（index.lock など）。git status を見てから打ち直す');
  if (changes !== '') return refuse(target, changesReason(ctx, root));
  const sha = gitLine(ctx, root, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  if (sha === undefined) return refuse(target, 'HEAD に commit が無い');
  if (options.outbound?.sha !== undefined && options.outbound.sha !== sha) return refuse(target, '外へ出す字を当てた後に HEAD が動いた。もう 1 度 roster push', sha);
  if (options.outbound?.refusal !== undefined) return refuse(target, options.outbound.refusal, sha);

  const head = readChecks(ctx, root, sha, `push する commit（${sha.slice(0, 7)}）の ${CONFIG_PATH}`);
  if (head.kind === 'bad') return refuse(target, head.message, sha);
  const checks = head.kind === 'some' ? head.checks : undefined;
  // 比べる元は main と分かれた所。取れない（共通の祖先が無い）・読めない時は、origin の既定の branch の先（review-1 の指摘 3・review-2 の指摘 3）。
  // 初めの push では origin に main が無いので、空の一覧と比べる（手元に古い origin/main が残っていても読まない）。
  const mergeBase = firstPush ? undefined : gitLine(ctx, root, ['merge-base', sha, `origin/${main}`]);
  const mainChecks: ReadChecks = firstPush ? { kind: 'none' } : readChecks(ctx, root, `origin/${main}`, `origin/${main} の ${CONFIG_PATH}`);
  const baseChecks = mergeBase === undefined ? undefined : readChecks(ctx, root, mergeBase, `main と分かれた所（${mergeBase.slice(0, 7)}）の ${CONFIG_PATH}`);
  const atMergeBase = baseChecks !== undefined && baseChecks.kind !== 'bad';
  const from = firstPush
    ? `origin に ${main} がまだ無い（初めの push）ので、空の一覧と比べて`
    : atMergeBase
      ? 'main と分かれた所と比べて'
      : `main と分かれた所が${mergeBase === undefined ? '取れない' : '読めない'}ので、origin/${main} の先と比べて`;
  const result = firstPush
    ? diffChecks('none', { kind: 'none' }, checks, mainChecks)
    : atMergeBase ? diffChecks('merge-base', baseChecks, checks, mainChecks) : diffChecks('default-branch', mainChecks, checks, mainChecks);
  const diff = result === undefined ? undefined : { result, from };
  // 宣言を足す前に切った branch: main の守りを --no-checks で外させず、取り込ませる（欄ごと消した branch は、分かれた所に宣言があるので、ここに当たらない。review-2 の指摘 2）。
  if (checks === undefined && mainChecks.kind === 'some' && !(atMergeBase && baseChecks.kind === 'some')) {
    return refuse(target, `push する commit（${sha.slice(0, 7)}）に確かめの宣言が無いが、origin/${main} には在る（${mergeBase === undefined ? 'main と分かれた所が取れない branch' : '宣言が足される前に切った branch'}）。origin/${main} を取り込んでから打つ（--no-checks は受けない）`, sha, diff);
  }
  if (checks === undefined && options.noChecks === undefined) {
    const untracked = existsSync(join(root, CONFIG_PATH)) && git(ctx, root, ['ls-files', '--error-unmatch', CONFIG_PATH]).status !== 0;
    return refuse(target, `この repo（${repo}）の push する commit（${sha.slice(0, 7)}）の設定に、push の前に流す確かめ（push の欄）が無い。${untracked ? `${CONFIG_PATH} は作業の木に在るが git に入っていない（git add して commit してから打つ）。` : ''}宣言を足すか、--no-checks "<訳>" を付けて打つ（メンバーは、自分で付けずに roster ask tpm で聞く）`, sha, diff);
  }
  if (checks !== undefined && options.noChecks !== undefined) {
    return refuse(target, 'この repo には確かめの宣言があるので、--no-checks は受けない（確かめを外す道にしない）', sha, diff);
  }

  // 組み込みの確かめ（shell-var-boundary。local-16。shell-vars.ts）。repo の宣言とは別に、--no-checks の時も流す（速く、逃げ道にしないため）。
  // 比べる元は main と分かれた所（直しの commit を重ねれば通るように、commit ごとでなく木の差を見る）。初めの push は空の木、
  // 分かれた所が取れない（共通の祖先が無い）時は、確かめの一覧の比べと同じく origin の既定の branch の先。
  const scanned = scanShellVars(ctx, root, firstPush ? undefined : mergeBase ?? `origin/${main}`, sha);
  if (scanned.kind === 'error') return refuse(target, `組み込みの確かめ（${SHELL_VAR_CHECK}）が差分を読めない: ${scanned.reason}`, sha, diff);
  if (scanned.kind === 'hits') {
    const out = [
      ...(diff === undefined ? [] : diffLines(diff.result, diff.from)),
      `落ちた: ${SHELL_VAR_CHECK}（組み込み・${scanned.hits.length} か所）`,
      '',
      ...shellVarLines(scanned.hits),
      '',
      `push していない: 確かめ 1 つが落ちた（${SHELL_VAR_CHECK}）。直して commit し、もう 1 度 roster push（repo の確かめは流していない）`,
    ];
    return finish({ repo, target, sha, checks: [{ name: SHELL_VAR_CHECK, code: 1, seconds: 0 }], code: PUSH_EXIT.failed, result: 'failed', shellVars: scanned.hits.map(h => `${h.path}:${h.line}`), ...(options.noChecks === undefined ? {} : { noChecks: options.noChecks }), ...(diff === undefined ? {} : { configDiff: diff.result.diff }) }, out);
  }

  const lines: string[] = diff === undefined ? [] : diffLines(diff.result, diff.from);
  const untrackedTests = untrackedFiles(ctx, root).filter(isTestFile).sort();
  const carried: { configDiff?: ConfigDiff, touched?: Touched, checksSeconds?: number, lanes?: PushRecord['lanes'] } = diff === undefined ? {} : { configDiff: diff.result.diff };
  const results: CheckResult[] = [];
  /** 横の列で流した確かめの名（2 列で流した回だけ。記録の lane に写す）。 */
  const sideRan = new Set<string>();
  const brief = (r: CheckResult): PushCheckRecord => ({ ...briefOf(r), ...(sideRan.has(r.name) ? { lane: 'side' as const } : {}) });
  // 確かめ 1 つの前ごとに、ほかの重い確かめの重なりと、push を待たせる他人の割り当てを待つ（t-7pju。push-wait.ts）。前の確かめ（自分の子）は、もう終わっている。
  const load = options.load ?? ((): number => loadavg()[0] ?? 0);
  const gate = new PushWait({ procs: ctx.procs, permitsDir: permitsDir(ctx), held: () => holdOf(permitsDir(ctx), ctx.now, { ...ctx.procs, group: groupMembers }), key, load, now: ctx.now, sleep: options.waitSleep ?? waitSync, print: line => ctx.print([line]) });
  const waited = (): { waited?: PushRecord['waited'] } => gate.lines.length === 0 ? {} : { waited: { seconds: Math.round(gate.waitedMs / 1000), lines: gate.lines } };
  if (checks !== undefined) {
    const logDir = join(ctx.state.dir, 'push', `${at.toISOString().replace(/[:.]/g, '-')}-${key ?? 'tpm'}`);
    mkdirSync(logDir, { recursive: true });
    // 7 日より前の回の log の folder を片付ける（1 日に 1 度まで。落ちた回・台帳が指す回は残す。AI-142。push-prune.ts）。片付けが落ちても push は続ける。
    try {
      const pruned = prunePushLogs(ctx, () => ctx.state.lines<PushRecord>(PUSH_LOG).flatMap(r => r.checks.flatMap(c => c.log === undefined ? [] : [c.log])));
      if (pruned !== undefined && pruned.removed.length > 0) ctx.print([`古い push の log の folder を片付けた: ${pruned.removed.length} 個（${PUSH_LOG_DAYS} 日より前。落ちた確かめのある回 ${pruned.kept.failed} 個・台帳が指す回 ${pruned.kept.ledger} 個は残した）`]);
    }
    catch (e) {
      ctx.print([`古い push の log の folder を片付けられなかった（push は続ける）: ${e instanceof Error ? e.message : String(e)}`]);
    }
    // 共有の target（worktree の外）を指す確かめ（t-7je3。Director の決め）。touch は、外を指す初めの確かめの待ちが済んだ後、流す直前にする（下）。
    const shared = sharedTargets(root, checks, process.env);
    let waitedOut: { line: string, reason: string } | undefined;
    let gaveUp: string | undefined;
    // 記録の repo（git の共通の folder。heavy run の行と同じ形。読めなければ書かない）。
    const commonDir = gitLine(ctx, root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const recordRepo = commonDir === undefined || commonDir === '' ? undefined : commonDir;
    // 横の列（local-28。push-side.ts）: lane: side の確かめを、主の列と同じ時に流す。
    // 横の列を起こす前に、横の列の初めの確かめの名で 1 度、待ちの門を通す（種を渡さないので vitest・cargo は数えず、1 分の load 40 と push を待たせる割り当てだけを見る。
    // 順に流す時も、軽い確かめはこの門を通る。review-9 の指摘 1）。門の後の 1 分の load が SIDE_LOAD_LIMIT 以上なら、横を起こさずに、全て設定の順に流す（今までと同じ流し方）。
    // 主の列の初めの確かめの門（ほかの vitest・cargo の本数も見る）は、横の列を起こした後に通すので、主の列がほかの重い確かめを待つ間も、横の列は流れる。
    const sideChecks = checks.filter(c => c.lane === 'side');
    const mainLane = checks.filter(c => c.lane !== 'side');
    const round = (n: number): number => Math.round(n * 100) / 100;
    let side: SideRun | undefined;
    /** 横の列を起こせなかったので、主の列の後に順に流す。 */
    let lateSide = false;
    const checksStart = Date.now();
    if (sideChecks.length > 0 && mainLane.length > 0) {
      const room = gate.room((sideChecks[0] as PushCheck).name);
      if (room.kind === 'timedOut') waitedOut = { line: room.lines.at(-1) as string, reason: room.reason };
      else {
        const at = load();
        const names = sideChecks.map(c => c.name);
        if (at >= SIDE_LOAD_LIMIT) carried.lanes = { mode: 'sequential', side: names, loadStart: round(at), reason: `確かめを流し始める時の 1 分の load が ${round(at)}（${SIDE_LOAD_LIMIT} 以上）` };
        else {
          const s = startSide({ root, logDir, checks: sideChecks }, { sleep: waitSync, now: () => new Date() });
          if ('error' in s) {
            lateSide = true;
            carried.lanes = { mode: 'sequential', side: names, loadStart: round(at), reason: `横の列を起こせなかった（${s.error}）` };
          }
          else {
            side = s;
            carried.lanes = { mode: 'two', side: names, loadStart: round(at) };
          }
        }
      }
    }
    const twoLanes = side !== undefined;
    /** 確かめを順に流す。断る時だけ結果を返す（待ちで止めた時は、waitedOut・gaveUp に訳を残して undefined）。 */
    const runList = (list: PushCheck[]): PushResult | undefined => {
      for (const check of list) {
        // 前に時間切れの確かめが在れば、待つ行にそう添える（spawnSync は直の子だけを止めるので、孫の vitest・cargo は親が替わって残り、ほかの物と数えられる。review-3 の指摘 2）。
        // 直前より前の確かめの時間切れも添える（残り物は後の確かめの間も残りうる。t-7pju の review-4 の提案）。
        const kind = checkKind(check);
        // 前の確かめが落ちていれば（もう push しない）、待つ訳が出たら待たずに止める（local-11 の review-1 の指摘 1）。
        // 2 列の回は、横の列の今までの落ちも見る（待つ間も数え直すたびに見る。横の型や lint が落ちた後に、主の列がほかの vitest を上限まで待たないため。review-9 の指摘 2）。
        const lane = side;
        const room = gate.room(check.name, waitKind(kind), results.filter(r => r.timedOut === true).map(r => r.name), lane === undefined ? results.some(r => r.code !== 0) : () => results.some(r => r.code !== 0) || lane.failed());
        if (room.kind === 'gaveUp') {
          gaveUp = room.reason;
          break;
        }
        if (room.kind === 'timedOut') {
          waitedOut = { line: room.lines.at(-1) as string, reason: room.reason };
          break;
        }
        // 共有の target で流す前に、自分の source を全て touch する（外を指す初めの確かめの直前に 1 度。前に外を指さない確かめが在っても、その後の待ちの後に打つ。review-2 の指摘 1）。cargo は source の時刻で組み直すかを決めるので、
        // 別の worktree の作り済みを、この木の source の物として使わせないため。待ちの前に touch すると、待つ間にほかの worktree が同じ target を組み、
        // 作り済みが touch より新しくなる（review-1 の指摘 1）。
        if (shared !== undefined && carried.touched === undefined && shared.checks.includes(check.name)) {
          const touched = touchTracked(ctx, root, new Date());
          if ('error' in touched) {
            const reason = `CARGO_TARGET_DIR が worktree の外（${shared.targetDirs.join('・')}）を指すので source を touch しようとしたが、${touched.error}`;
            side?.stop('source を touch できずに断った');
            return finish({ repo, target, sha, checks: [], code: PUSH_EXIT.error, result: 'refused', reason, ...waited(), ...carried }, [...lines, `断った: ${reason}。touch できないまま流すと、前の作り済みで確かめることになるので流していない`]);
          }
          carried.touched = { ...touched, ...shared };
          lines.push(`touch した: 追われた file ${touched.files} つ${touched.skipped === 0 ? '' : `（木に無いので飛ばした ${touched.skipped} つ）`}。CARGO_TARGET_DIR が worktree の外の ${shared.targetDirs.join('・')} を指す（確かめ ${shared.checks.join('・')}）ので、共有の target の作り済みを使わせないため`);
        }
        const started = ctx.now();
        const loadAtStart = load();
        const r = runCheck(root, logDir, check, ctx.now);
        results.push(r);
        // 2 列で流す回は、結果の行を、全て終わってから設定の順に出す（下）。
        if (side === undefined) lines.push(verdict(r));
        if (kind !== undefined) {
          const unwritten = recordCheck(ctx, root, recordRepo, check, kind, r, started, loadAtStart);
          if (unwritten !== undefined) lines.push(`注意: ${r.name} の回を、流した重い命令の記録（roster heavy runs）に書けなかった（${unwritten}）。push は続ける`);
        }
      }
      return undefined;
    };
    const refused = waitedOut !== undefined ? undefined : runList(twoLanes || lateSide ? mainLane : checks);
    if (refused !== undefined) return refused;
    if (side !== undefined) {
      // 主の列が待ちで止まった時は、横の列も止める（もう push しない）。そうでなければ、横の列の終わりを待つ。
      const stopped = waitedOut !== undefined || gaveUp !== undefined;
      const out = stopped ? side.stop('主の列が待ちで止まった') : side.wait();
      for (const r of out.results) {
        results.push(r);
        sideRan.add(r.name);
      }
      const index = new Map(checks.map((c, i) => [c.name, i]));
      results.sort((a, b) => (index.get(a.name) ?? 0) - (index.get(b.name) ?? 0));
      const loadMax = round(Math.max(carried.lanes?.loadStart ?? 0, out.loadMax ?? 0, load()));
      carried.lanes = { mode: 'two', side: sideChecks.map(c => c.name), loadStart: carried.lanes?.loadStart ?? 0, loadMax };
      lines.push(...results.map(verdict));
      if (out.cut !== undefined) lines.push(`注意: 横の列を途中で止めた（${out.cut}）`);
      lines.push(`2 列で流した: 主の列 ${mainLane.map(c => c.name).join('・')}／横の列 ${sideChecks.map(c => c.name).join('・')}（確かめの全体 ${secs(Math.round((Date.now() - checksStart) / 1000))}・1 分の load の最大 ${loadMax}）`);
    }
    else if (lateSide && waitedOut === undefined && gaveUp === undefined) {
      const late = runList(sideChecks);
      if (late !== undefined) return late;
      // 結果は、2 列の回と同じく設定の順に並べる（review-9 の提案 5）。
      const index = new Map(checks.map((c, i) => [c.name, i]));
      results.sort((a, b) => (index.get(a.name) ?? 0) - (index.get(b.name) ?? 0));
    }
    if (carried.lanes?.mode === 'sequential' && results.length > 0) lines.push(`順に流した（横の列を起こさなかった）: ${carried.lanes.reason ?? ''}`);
    if (results.length > 0) carried.checksSeconds = Math.round((Date.now() - checksStart) / 1000);
    // 待ちの上限を過ぎても、前の確かめの落ちが在れば、落ちを先に返す（10。打ち直しても同じ落ちで待つだけなので。review-3 の指摘 1）。
    const skipped = checks.length - results.length;
    if (waitedOut !== undefined && results.every(r => r.code === 0)) {
      lines.push(waitedOut.line);
      return finish({ repo, target, sha, checks: results.map(brief), code: PUSH_EXIT.waitedOut, result: 'waited-out', reason: `待ちの上限を過ぎた: ${waitedOut.reason}`, ...waited(), ...carried }, lines);
    }
    const failed = results.filter(r => r.code !== 0);
    if (failed.length > 0) {
      for (const r of failed) lines.push('', `--- ${r.name} の出力の終わり（全部は ${r.log}）`, ...tail(r.log));
      // 根で流す確かめ（site:check が docs-site の依存を使う、など）も拾うため、dir の直下の folder も見る（t-fcp8 の result-2）。
      const bare = [...new Set(checks.filter(c => failed.some(f => f.name === c.name)).flatMap(c => bareDeps(root, c.dir ?? '.')))];
      if (bare.length > 0) lines.push('', `注意: ${bare.join('・')} に node_modules が無い（作ったばかりの worktree なら、依存を入れてから打ち直す。入れ方は repo の設定の push の欄の注）`);
      if (skipped > 0 && gaveUp !== undefined) lines.push('', `残りの確かめ ${skipped} つは、前の確かめが落ちた後に待つ訳（${gaveUp}）が出たので、待たずに流していない`);
      else if (skipped > 0) lines.push('', `残りの確かめ ${skipped} つは、重い確かめの重なりを待つ上限を過ぎたので流していない`);
      lines.push('', `push していない: 確かめ ${failed.length} つが落ちた（${failed.map(r => r.name).join('・')}）。直して commit し、もう 1 度 roster push`);
      const records = results.map((r): PushCheckRecord => r.code === 0 ? brief(r) : { ...failedRecord(r, checks.find(c => c.name === r.name), root), ...(sideRan.has(r.name) ? { lane: 'side' as const } : {}) });
      return finish({ repo, target, sha, checks: records, untrackedTests, code: PUSH_EXIT.failed, result: 'failed', ...waited(), ...carried }, lines);
    }
  }

  // 確かめを裏で流す間に、メンバーが commit を足しうる。確かめた commit と木のままかを、もう 1 度見る。
  if (gitLine(ctx, root, ['rev-parse', 'HEAD']) !== sha || trackedChanges(ctx, root) !== '') {
    return finish({ repo, target, sha, checks: results.map(brief), code: PUSH_EXIT.error, result: 'refused', reason: '確かめの間に HEAD か追われた file が動いた', ...waited(), ...carried }, [...lines, '断った: 確かめを流す間に HEAD か追われている file が動いた（確かめた物と push する物が食い違う）。もう 1 度 roster push']);
  }
  const untracked = untrackedFiles(ctx, root);
  if (untracked.length > 0) {
    const names = untracked.slice(0, UNTRACKED_SHOWN).join('・') + (untracked.length > UNTRACKED_SHOWN ? ` ほか ${untracked.length - UNTRACKED_SHOWN} つ` : '');
    lines.push(`注意: git に入っていない file がある（確かめの木には在るが、push する commit には無い。git add の忘れなら CI で落ちる）: ${names}`);
  }
  const args = ['push', ...(options.forceWithLease === true ? [`--force-with-lease=refs/heads/${target}`] : []), 'origin', `${sha}:refs/heads/${target}`];
  let pushed = git(ctx, root, args);
  // 訳の分かる断りでない落ちは、待って 1 度だけ打ち直す（AI-74）。1 度目が remote に届いていたら（落ちたと言っても）、打ち直さず push 済みとする。
  let retry: PushRecord['retry'];
  if (pushed.status !== 0 && pushRetryable(pushed.stderr)) {
    const first = gitErrorLines(pushed.stderr);
    const delay = options.retryDelayMs ?? PUSH_RETRY_DELAY_MS;
    waitSync(delay);
    lines.push(`git push が 1 度落ちた（確かめは通った）: ${gitReason(pushed.stderr)}。${delay / 1000} 秒待って打ち直す`, ...gitOutput(first));
    const reached = (): boolean => gitLine(ctx, root, ['ls-remote', 'origin', `refs/heads/${target}`])?.split('\t')[0] === sha;
    let outcome: 'pushed' | 'push-failed' | 'already' = 'already';
    let second: string[] | undefined;
    if (!reached()) {
      pushed = git(ctx, root, args);
      if (pushed.status !== 0) second = gitErrorLines(pushed.stderr);
      // 打ち直しが落ちても、1 度目が届いていた（ls-remote がさっきは読めなかった。lease 付きなら手元の古い origin/<target> で stale info になる）なら、push 済みとする（review-1 の提案 3）。
      outcome = pushed.status === 0 ? 'pushed' : reached() ? 'already' : 'push-failed';
    }
    // 2 度目の出力は、打ち直しが落ちたのに届いていた時だけ残す（打ち直しも落ちた時は、記録の stderr に入る。review-3）。
    retry = { first, outcome, ...(outcome === 'already' && second !== undefined ? { second } : {}) };
    if (outcome === 'pushed') lines.push('打ち直して通った（1 度目の出力は、記録 pushes.jsonl の retry に残した）');
    if (outcome === 'already') {
      pushed = { status: 0, stdout: '', stderr: '' };
      lines.push(`origin/${target} はもう ${sha.slice(0, 7)} だった（1 度目が届いていた）ので、push 済みとする`);
      // 手元の origin/<target> を合わせる（upstream を付けるため）。落ちたら、upstream を付けられないことを出す（review-1 の提案 4）。
      if (git(ctx, root, ['fetch', '--quiet', 'origin', target]).status !== 0) lines.push(`注意: git fetch origin ${target} が落ちたので、手元の origin/${target} と upstream は古いまま（次の roster push の先は変わらない）`);
    }
  }
  const record = { repo, target, sha, checks: results.map(brief), ...(checks === undefined ? {} : { untrackedTests }), ...(options.noChecks === undefined ? {} : { noChecks: options.noChecks }), ...waited(), ...carried, ...(retry === undefined ? {} : { retry }) };
  if (pushed.status !== 0) {
    const stderr = gitErrorLines(pushed.stderr);
    return finish({ ...record, code: PUSH_EXIT.pushFailed, result: 'push-failed', reason: gitReason(pushed.stderr), stderr }, [...lines, `git push が${retry === undefined ? '' : '、打ち直しでも'}落ちた（確かめは通った）: ${gitReason(pushed.stderr)}`, ...gitOutput(stderr), '網の誤り（5xx・繋がらない）なら、roster watch github を裏で起こして待ち、戻ってから打ち直す。remote が先に進んでいる（rejected）なら、取り込んでから打ち直す']);
  }
  // origin/main から切った branch は origin/main を追っているので、push した branch を追うように付け直す。
  if (gitLine(ctx, root, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']) !== `origin/${target}`) git(ctx, root, ['branch', `--set-upstream-to=origin/${target}`, branch]);
  return finish({ ...record, code: PUSH_EXIT.pushed, result: 'pushed' }, [...lines, `push した: ${sha.slice(0, 7)} → origin/${target}${options.noChecks === undefined ? `（確かめ ${results.length} つが通った）` : `（確かめ無し: ${options.noChecks}）`}`]);
}

/** release の tag を push する。tag の commit が origin の既定の branch に在る（main で CI を通った）時だけ。 */
function pushTag(ctx: Context, root: string, main: string, tag: string, refuse: (target: string, reason: string, sha?: string) => PushResult, finish: (record: Omit<PushRecord, 'at' | 'key' | 'role'>, lines: string[]) => PushResult, repo: string): PushResult {
  const target = `tags/${tag}`;
  const sha = gitLine(ctx, root, ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`]);
  if (sha === undefined) return refuse(target, `tag ${tag} が手元に無い`);
  if (git(ctx, root, ['merge-base', '--is-ancestor', sha, `origin/${main}`]).status !== 0) {
    return refuse(target, `tag ${tag} の commit（${sha.slice(0, 7)}）が origin/${main} に無い。release の tag は、main に merge した commit に打つ`, sha);
  }
  const pushed = git(ctx, root, ['push', 'origin', `refs/tags/${tag}:refs/tags/${tag}`]);
  if (pushed.status !== 0) {
    const stderr = gitErrorLines(pushed.stderr);
    return finish({ repo, target, sha, checks: [], code: PUSH_EXIT.pushFailed, result: 'push-failed', reason: gitReason(pushed.stderr), stderr }, [`git push が落ちた: ${gitReason(pushed.stderr)}`, ...gitOutput(stderr), 'GitHub が応えないなら、roster watch github を裏で起こして待ち、戻ってから打ち直す']);
  }
  return finish({ repo, target, sha, checks: [], code: PUSH_EXIT.pushed, result: 'pushed' }, [`push した: tag ${tag}（${sha.slice(0, 7)}）→ origin`]);
}
