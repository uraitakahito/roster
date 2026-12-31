// roster heavy run -- <命令…>（t-mjns の段 1）: 手で流す重い命令（cargo・vitest・Playwright・image の build・設定に並べた script）を、
// メンバーの側の線（protocol.md の「roster を動かす環境の負荷」）に当ててから流し、流した物を記録に残す。
// 線: 自分の枠の内なら load が LOAD_LIMIT 未満、枠の外なら短い物（前の回が SHORT_SECONDS 秒未満で 0 で終わった・窓の内の回数が SHORT_COUNT 未満・load が SHORT_LOAD 未満）。
// 枠に種と回数の欄が在れば（段 2）、回数を使い切った時と、種が外で短い物でもない時は RUN_SPENT で断る（種の外は、その枠が無いものとして短い物の線で判じる）。
// どちらも、ほかの同じ種が HAND_LIMIT 本以上なら流さない。道具は「流さない」向きにだけ判じ、許す・待たせるは DevOps Engineer メンバーの heavy permit・hold に残る（R20）。
// 待たずに断る（Claude Code の Bash は前の命令を 2 分で切るので、命令の中で長く待たない）。断る時の訳に、そのまま打てる頼み方と待ち方を出す。
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { loadavg } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import type { Context } from '../context.ts';
import { HAND_LIMIT, type Held, permitEnd, permitHeldOver, LIGHT_LOAD, LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, lightPairUntil, lightPartner, lightStop, LOAD_LIMIT, PER30_MINUTES, type Permit, permitOpen, permitsDir, permitStarted, SHORT_COUNT, SHORT_LOAD, SHORT_SECONDS, SHORT_WINDOW_MINUTES } from '../heavy.ts';
import { type GroupResult, realGroupOps, type RunControl, runInGroup } from '../heavy-group.ts';
import { type LightFs, lightShape, realish, realLightFs } from '../heavy-light.ts';
import { walkPrefix } from '../guard.ts';
import { BLENDER_RUN_SECONDS, blenderShape } from '../heavy-blender.ts';
import { beating, type MirrorSend, mirrorSend } from '../heavy-mirror.ts';
import { repoScripts } from '../heavy-config.ts';
import { isTrunkServe, readRun, type RunKind, TRUNK_SERVE_REASON } from '../heavy-kind.ts';
import { cargoMade, cargoProfileDir, cargoTarget, carriedLength, fingerprint, nodeModules, lastLength, snapProcs, type RunEnd, type RunProcs, running, type Runs, type RunStart, shortCount, slotUse, spentOf, stuckGuide, stuckText } from '../heavy-runs.ts';
import type { ProcRow } from '../mail.ts';
import { binaryUnder, cargoRuns, countHeavy } from '../push-wait.ts';
import { heldUntil, holdOf, idleServer } from '../heavy-hold.ts';
import { shellQuote } from '../shell.ts';
import { keyOf, roleOf } from '../self.ts';
import { recordsFor, recordsOf } from '../heavy-records.ts';

/** 断った時（ほかの同じ種が流れている・load が線を越えている）の終了コード。 */
export const RUN_BUSY = 75;
/** 断った時（枠が無く、短い物でない）の終了コード。 */
export const RUN_NO_PERMIT = 77;
/** 断った時（枠の回数を使い切った・枠と種が合わず短い物の線にも当たらない）の終了コード（t-mjns 段 2）。 */
export const RUN_SPENT = 76;
/** 断った時（命令の形を受けない・Key が無い・記録が読めない）の終了コード。 */
export const RUN_REFUSED = 1;
/** 断った時の最後の行の頭（子の 75・77 と見分けるため）。 */
export const REFUSED_HEAD = 'roster heavy run が断った（流していない）';
/** 待ち直しの時刻の目安（分）。 */
const RETRY_MINUTES = 10;
/** ほかの同じ種が流れている時に、数え直す間（ms。roster push の RECOUNT_MS と同じ）。 */
export const BUSY_RECHECK_MS = 30_000;
/** ほかの同じ種が流れている時に、断るまで待つ長さ（ms。DevOps の答えの (b)）。 */
export const BUSY_WAIT_MS = 10 * 60_000;
export { IDLE_GRACE_MS } from '../heavy-hold.ts';
/** cargo run の組み終えを見る間（ms）。 */
export const BUILT_POLL_MS = 2_000;
/** 本物の眠り。 */
const realSleep = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));

/** heavy run に要る物（試験で替える）。 */
export interface HeavyRunDeps {
  /** 1 分の load。 */
  load: () => number
  /** process（ps の写し・pid の始まった時刻・自分の pid）。 */
  procs: RunProcs & {
    /** この process の pid（記録の自分の回を数えない）。 */
    self: number
    /** 今の process の一覧（ps。読めなければ undefined）。 */
    list(): ProcRow[] | undefined
  }
  /** 子を動かし、終わるまで待つ（signal を受けたら子の group へ送る）。stuck は、子が終わった後に片付けても group に残った process。 */
  run: (argv: string[], env: NodeJS.ProcessEnv) => Promise<{ status: number | null, signal: string | null, stuck?: GroupResult['stuck'] }>
  /** 打った folder。 */
  cwd: string
  /** 打った folder の git の根（git の外なら undefined）。 */
  gitRoot: (cwd: string) => string | undefined
  /** 打った folder の repo（git の共通の folder。git の外なら undefined）。無ければ worktree で長さを引く。 */
  repoOf?: (cwd: string) => string | undefined
  /** 1 行ずつ出す。 */
  print: (line: string) => void
  /** cargo run の組み終えを見る間（ms。無ければ BUILT_POLL_MS。試験が縮める）。 */
  pollMs?: number
  /** 待つ（ほかの同じ種が流れている時の数え直しの間。無ければ本物の眠り）。 */
  sleep?: (ms: number) => Promise<void>
  /** 軽い割り当ての内の回を、process group で起こして見張り、止める（local-5。無ければ本物の runInGroup）。 */
  runGroup?: (argv: string[], env: NodeJS.ProcessEnv, control: RunControl) => Promise<GroupResult>
  /** 軽い割り当ての判じに使う file の口（無ければ本物）。 */
  lightFs?: LightFs
  /** 軽い割り当ての内の回の見張りの間（ms。無ければ LIGHT_WATCH_MS。試験が縮める）。 */
  watchMs?: number
  /** 写しを resource-scheduler へ送る口（無ければ ctx.clients の client。試験で替える）。 */
  mirror?: MirrorSend
  /** 心拍の間（ms。無ければ 60 秒。試験で替える）。 */
  beatMs?: number
}

/** 軽い割り当ての内の回の、load と割り当ての見張りの間（ms。plan-3 の 2 章 5）。 */
export const LIGHT_WATCH_MS = 10_000;

/** 時刻の字（秒まで・UTC）。 */
const stamp = (ms: number): string => `${new Date(ms).toISOString().slice(0, 19)}Z`;

/** 自分の Key の、始まって過ぎていない枠（いちばん早く始まった物）。いつまでは新しく回を始めるのを止める時刻なので、過ぎた枠では始めない（内の回が流れていても）。 */
const ownSlot = (permits: Permit[], key: string, now: Date): Permit | undefined => permits.find(p => p.key === key && permitStarted(p, now) && permitOpen(p, now));

/**
 * 本物の子の動かし方（軽い割り当ての内の回・Blender の回のほか。AI-130 の段 7）: 子を新しい process group で起こし、SIGINT・SIGTERM・SIGHUP を group へ送り、
 * 子が終わった後に group に残った物（pnpm・shell の下の試験の worker・起こしたままの server）を片付ける。長さでは止めない
 * （server を起こす cargo run が在る。軽い割り当ての内の回と Blender の回だけ、heavyRun が長さと load で止める）。
 * 片付けても残った process は stuck で返す（heavyRun が記録に残し、居る間は流れている回に数える）。
 */
export const realRun = (startedAt: (pid: number) => string | undefined): HeavyRunDeps['run'] => (argv, env) =>
  runInGroup(argv, env, { limitMs: Number.POSITIVE_INFINITY, everyMs: LIGHT_WATCH_MS, check: () => undefined }, realGroupOps(startedAt));

/** 本物の git の根（git の外・git が落ちた時は undefined）。 */
export const realGitRoot = (cwd: string): string | undefined => {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
    return out === '' ? undefined : out;
  }
  catch {
    return undefined;
  }
};

/** 本物の repo（git の共通の folder を絶対の path で。git の外・git が落ちた時は undefined）。 */
export const realRepoOf = (cwd: string): string | undefined => {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
    return out === '' ? undefined : out;
  }
  catch {
    return undefined;
  }
};

/** 本物の load。 */
export const realLoad = (): number => loadavg()[0] ?? 0;

/** ほかの同じ種の、流れている本数の訳（ps の根と、記録の流れている回）。 */
function busyOf(kind: RunKind, runs: Runs, now: Date, deps: HeavyRunDeps, partner?: Permit): { count: number, lines: string[] } {
  // 自分の回は、自分の pid の終わりの行の無い回だけ（終わった回は、止めきれなかった残りが居れば、pid が同じでもほかの回に数える）。
  const mine = (s: RunStart): boolean => s.pid === deps.procs.self && !runs.ends.has(s.id);
  const rows = kind === 'cargo' || kind === 'vitest' ? deps.procs.list() : undefined;
  // 記録の cargo run は、ps の数えと同じく、組んでいる間（heavy run の子孫に rustc・build script が居る間）だけ数える
  // （heavy run で起こしたままの server で、ほかの手の cargo を待たせない。review-11 の指摘 1）。
  // 始まりから IDLE_GRACE_MS の内は、組み始める前（依存の読み・build の folder の鍵の待ち）なので数える（review-12 の提案 2）。
  const idle = (s: RunStart): boolean => idleServer(s, rows, now);
  const all = runs.starts.filter(s => s.kind === kind && !mine(s) && running(s, runs, now, deps.procs) && !idle(s));
  // 重なる相手の軽い割り当て（Key と始まり）に合う流れている回を 1 つ選び、その回と、ps のうちその回の pid の子孫の根だけを数えない
  // （2 つの枠でそれぞれ 1 本。止めきれなかった回は選ばない。無関係の ps の根は今どおり数える。review-3 の 6・review-4 の 3）。
  const pair = partner === undefined ? undefined : all.find(s => s.key === partner.key && s.slot === partner.from && s.light === true && (runs.ends.get(s.id)?.stuck ?? []).length === 0);
  const recorded = pair === undefined ? all : all.filter(s => s !== pair);
  const counted = rows === undefined || (kind !== 'cargo' && kind !== 'vitest') ? [] : countHeavy(rows, deps.procs.self)[kind];
  const ps = pair?.pid === undefined || rows === undefined ? counted : counted.filter(pid => !descends(rows, pid, pair.pid as number));
  const count = Math.max(recorded.length, ps.length);
  return {
    count,
    lines: [
      ...recorded.map(s => `  記録: ${s.key} の ${s.command}（${s.at.slice(0, 19)}Z から）`),
      ...(ps.length > recorded.length ? [`  process: ${kind} の pid ${ps.join('・')}`] : []),
    ],
  };
}

/** pid が root の子孫か（ps の写しの親をたどる。輪で止まらないように 64 段まで）。 */
function descends(rows: ProcRow[], pid: number, root: number): boolean {
  const parent = new Map(rows.map(r => [r.pid, r.ppid]));
  let at = parent.get(pid);
  for (let k = 0; at !== undefined && at > 0 && k < 64; k++) {
    if (at === root) return true;
    at = parent.get(at);
  }
  return false;
}

/**
 * `roster heavy run -- <命令…>` の中身。終了コードを返す（子の物か、断った時の RUN_BUSY・RUN_NO_PERMIT・RUN_REFUSED）。
 * 判じ（記録・枠・load・本数）と始めの行は、流した記録の鍵の中で 1 手にする（鍵を放してから子が ps に出るまでも、後の者は始めの行で数える）。
 */
export async function heavyRun(ctx: Context, given: string[], deps: HeavyRunDeps): Promise<number> {
  // 頭の代入（NAME=値）は、子の env に移して受ける（guard の止めの訳を写して打っても落ちないように。review-11 の指摘 2）。
  const { assigns, argv } = splitAssigns(given);
  const refuse = (code: number, lines: string[]): number => {
    for (const line of lines) deps.print(line);
    deps.print(`${REFUSED_HEAD}: 終了コード ${code}`);
    return code;
  };
  const key = keyOf(ctx.env);
  if (key === undefined) return refuse(RUN_REFUSED, ['roster heavy run は、名簿の Key を持つメンバーの命令です（TPM メンバー・CEO の terminal は、流した数を Key で数えられない）']);
  if (argv.length === 0) return refuse(RUN_REFUSED, ['流す命令を -- の後ろに書いてください（例: roster heavy run -- cargo test -p x）']);
  const worktree = deps.gitRoot(deps.cwd) ?? deps.cwd;
  // 型の表に当たる命令は、設定を読まずに決める（設定の heavy の欄の誤り 1 つで cargo・vitest まで断らない。review-7 の指摘 1）。
  // 当たらない時だけ、repo の設定の heavy.scripts を読む（読めなければ、その時に断る）。
  let shape = readRun(argv);
  if (shape.simple && shape.kind === undefined) {
    let scripts: string[];
    try {
      scripts = repoScripts(worktree).map(p => resolve(worktree, p));
    }
    catch (e) {
      return refuse(RUN_REFUSED, [`repo の設定の heavy.scripts を読めません（${e instanceof Error ? e.message : String(e)}）。並べた script を流すなら、設定の欄を直してください（docs-site の設定のページの「heavy」）`]);
    }
    shape = readRun(argv, scripts, deps.cwd);
  }
  if (!shape.simple) return refuse(RUN_REFUSED, ['sh -c の中に命令を 2 つ以上つないでいます。1 回の長さと数えが 1 つにまとまるので、命令ごとに roster heavy run で打ってください']);
  const kind = shape.kind;
  if (kind === undefined && isTrunkServe(shape.words)) return refuse(RUN_REFUSED, [TRUNK_SERVE_REASON]);
  if (kind === undefined) return refuse(RUN_REFUSED, [`roster heavy run で流すのは、重い命令の型（cargo の build を伴う命令・vitest・playwright test・image の build・設定に並べた script・--background の Blender）だけです（${argv.slice(0, 3).join(' ')}）。型に当たらない命令は、heavy run で包まずに打ってください`]);
  // Blender は本数（-t）と --background の位置を見て、render かを決める（render は CPU の割り当ての内だけ。DevOps の線 (1)(2)。local-33）。
  const blender = kind === 'blender' ? blenderShape(shape.words.slice(walkPrefix(shape.words).at + 1)) : undefined;
  if (blender?.problem !== undefined) return refuse(RUN_REFUSED, [blender.problem]);
  const dir = relative(worktree, deps.cwd) || '.';
  const print = fingerprint(deps.cwd, worktree);
  const env: NodeJS.ProcessEnv = { ...process.env, ...assigns };
  const notes: string[] = [];
  if (kind === 'cargo') {
    if (env.CARGO_BUILD_JOBS !== undefined && env.CARGO_BUILD_JOBS !== '4') notes.push(`CARGO_BUILD_JOBS=${env.CARGO_BUILD_JOBS} を 4 に替えた（protocol.md の「手で流す重い命令」の項）`);
    env.CARGO_BUILD_JOBS = '4';
  }
  // 作り物・依存の無い worktree では、前の回の長さを使わない（初回）: cargo は使う profile の target/<profile> に指紋が無いか空か読めない
  // （前の形の .fingerprint と Cargo 1.100 の build/<crate>/<hash>/fingerprint の両方を見る。台帳 #2871。CACHEDIR.TAG だけの target を、作り済みと見ない。review-9 の指摘 2・5）・vitest は node_modules が無い。
  const fresh = kind === 'cargo'
    ? (() => {
        const target = cargoTarget(deps.cwd, worktree, env);
        const made = target !== undefined && cargoMade(join(target, cargoProfileDir(shape.words)));
        return made ? undefined : `cargo の target の作り物（${cargoProfileDir(shape.words)}）が無いか空か読めないので（clean の後・新しい worktree）`;
      })()
    : kind === 'vitest' && nodeModules(deps.cwd, worktree) === undefined ? 'node_modules が無いので（依存を入れる前）' : undefined;
  // 別の worktree から短い回の長さを引き継ぐのは、vitest と、worktree の内の target を使う cargo だけ（DevOps の答え・Director の決め。
  // 共有の CARGO_TARGET_DIR は branch を替えた後の 1 度目が長い（protocol.md）、playwright・image・script は作り物の在りかを見られないので、引き継がない。review-9 の指摘 2・3）。
  const carry = kind === 'vitest' || (kind === 'cargo' && (env.CARGO_TARGET_DIR === undefined || env.CARGO_TARGET_DIR === ''));
  const repo = deps.repoOf?.(deps.cwd);
  const what = argv.map(shellQuote).join(' ');
  const base = { project: basename(ctx.project), key, ...(repo === undefined ? {} : { repo }), worktree, dir, shape: shape.words.slice(walkPrefix(shape.words).at).join(' '), print };
  const runsDir = permitsDir(ctx);
  const id = randomUUID();
  // 軽い割り当ての内で流す時の形と出力先（local-5）。割り当てが軽い時だけ当てる。
  const lightFs = deps.lightFs ?? realLightFs(env);
  const light = lightShape(kind, shape.words, env, deps.cwd, lightFs, shape.words !== argv);
  const realWorktree = realish(worktree, lightFs);
  type Decision = { go: false, code: number, lines: string[], busy?: string, head?: string } | { go: true, start: RunStart, slot?: Permit };
  // process の照会（ps）は、記録の鍵を取る前に済ませて控える（鍵の中は file の読み書きだけにする。AI-130 の段 7）。見直すたびに控え直す。
  const decide = (): Promise<Decision> => decideWith(snapProcs(deps.procs, recordsOf(runsDir).host.peekRuns(), ctx.now(), [deps.procs.self]));
  const decideWith = (procs: HeavyRunDeps['procs']): Promise<Decision> => recordsFor(ctx).begin<Decision>(ctx.now, (runs) => {
    const now = ctx.now();
    const load = deps.load();
    const retry = stamp(now.getTime() + RETRY_MINUTES * 60_000);
    const ask = `割り当てを頼み直してください: roster ask devops --heavy ${shellQuote(what)} --minutes <分> --why "<なぜ>"（回数も書く）`;
    // 自分の枠。種の欄が在り、この命令の種が外なら、その枠が無いものとして短い物の線で判じる（Director の答え・t-mjns 段 2）。
    const permits = recordsOf(runsDir).host.readPermits().permits;
    const held = ownSlot(permits, key, now);
    const slot = held !== undefined && (held.kinds === undefined || held.kinds.includes(kind)) ? held : undefined;
    const offKind = held !== undefined && slot === undefined ? held : undefined;
    const use = slot === undefined ? undefined : slotUse(runs, slot, now);
    // 軽い割り当ての内の回（local-5）: 形が外れれば流さない。重なる相手の割り当ての回（終わった回も）と worktree か出力先が同じなら流さない（review-3 の 1）。
    // いつまでを過ぎても内の回が流れている割り当ては、空いていない物として見る（重なる相手・前の割り当て。AI-130 の段 7）。
    const hold: Held = p => heldUntil(p, runs, now, procs);
    const partner = slot === undefined ? undefined : lightPartner(permits, slot, now, hold);
    if (slot?.light === true) {
      if (light.problem !== undefined) {
        return { rows: [], answer: { go: false, code: RUN_SPENT, lines: [`この割り当て（${slot.from} から ${slot.until} まで）は軽い割り当てで、この形は流せません: ${light.problem}`, `重い形を流すなら、${ask}`] } };
      }
      const clash = partner === undefined
        ? undefined
        : runs.starts.find(s => s.key === partner.key && s.slot === partner.from && (realish(s.worktree, lightFs) === realWorktree || (light.target !== undefined && s.target === light.target)));
      if (clash !== undefined && partner !== undefined) {
        return { rows: [], answer: { go: false, code: RUN_SPENT, lines: [
          `重なる軽い割り当て（${partner.key} の ${partner.from} から）の回が、同じ ${realish(clash.worktree, lightFs) === realWorktree ? `worktree（${realWorktree}）` : `cargo の出力先（${light.target ?? ''}）`}を使いました（${clash.at.slice(0, 19)}Z の ${clash.command}）。重なる 2 つの割り当てで同じ worktree・出力先は使いません`,
          '別の worktree か出力先（--target-dir）で打ち直すか、相手の割り当てが終わってから打ってください',
        ] } };
      }
    }
    // runs は待っても空かないので、ほかの同じ種の 10 分の待ちより前に見る（review-14 の指摘 4）。使い切った後は短い物の線に回さない（Director の答え）。
    if (slot !== undefined && use !== undefined && slot.runs !== undefined && use.total >= slot.runs) {
      return { rows: [], answer: { go: false, code: RUN_SPENT, lines: [
        `この割り当て（${slot.from} から ${slot.until} まで）の回数を使い切った（${use.total}/${slot.runs}。打ち直し・落ちた回も数える）。この割り当てではもう流せません（短い物の線にも回しません）`,
        `続けるなら、${ask}`,
      ] } };
    }
    const busy = busyOf(kind, runs, now, { ...deps, procs }, slot?.light === true ? partner : undefined);
    if (busy.count >= HAND_LIMIT) {
      return { rows: [], answer: { go: false, code: RUN_BUSY, lines: [
        `ほかの ${kind} が ${busy.count} 本流れています（手で流す同じ種は同時に ${HAND_LIMIT} 本まで）:`,
        ...busy.lines,
        `終わってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --queue --until ${retry}`,
      ], busy: busy.lines.join('\n') } };
    }
    // 別の Key の前の割り当てが、いつまでを過ぎても空いていない間（内の回が流れている）は、自分の割り当ての回を始めずに待つ
    // （軽い割り当てどうしは重ねてよいので除く。resource-scheduler の芯の HeldOver と同じ）。
    const before = slot === undefined ? [] : permits.filter(p => p.key !== key && permitHeldOver(p, now, hold) && !(slot.light === true && p.light === true));
    if (before.length > 0) {
      const lines = before.map(p => `  ${p.key} の「${p.what}」（${p.from} 〜 ${p.until}。内の回が流れている。遅くても ${stamp(Math.ceil(permitEnd(p, hold) / 1000) * 1000)} に空く）`);
      return { rows: [], answer: { go: false, code: RUN_BUSY, busy: lines.join('\n'), head: `roster heavy run: 前の割り当てが、いつまでを過ぎても空いていない（内の回が流れている）ので、${BUSY_RECHECK_MS / 1000} 秒おきに見直して待つ（${Math.round(BUSY_WAIT_MS / 60_000)} 分まで）:`, lines: [
        '前の割り当てが、いつまでを過ぎても空いていません（内の回が流れている間は、次の割り当ての回を始めません）:',
        ...lines,
        `空いてから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --queue --until ${retry}`,
      ] } };
    }
    if (slot !== undefined && use !== undefined) {
      // per30 は待つ間に空きうるので、ほかの同じ種の待ちの後に見る。
      const spent = spentOf(slot, use);
      if (spent.length > 0) {
        const next = use.next === undefined ? undefined : stamp(use.next);
        const inSlot = use.next !== undefined && use.next < Date.parse(slot.until);
        return { rows: [], answer: { go: false, code: RUN_SPENT, lines: [
          `この割り当て（${slot.from} から ${slot.until} まで）の${spent.join('・')}。流していません（短い物の線にも回しません）`,
          inSlot && next !== undefined
            ? `次に流せる時刻: ${next}（${PER30_MINUTES} 分の内のいちばん古い回が窓を出る時）。待つ間の状態: roster wait heavy ${shellQuote(what)} --queue --until ${next}`
            : `次に流せる時刻が割り当ての終わり（${slot.until}）より後なので、この割り当てではもう流せません。続けるなら、${ask}`,
        ] } };
      }
      // 軽い割り当てが重なっている間は、各回の前に load が LIGHT_LOAD 未満かを見る（以上なら 10 分まで待つ。共通の DevOps の線 (3)）。50 以上の断りより先に見る（重なる間は 50 以上でも待つ。review-6 の 5）。
      if (slot.light === true && partner !== undefined && load >= LIGHT_LOAD) {
        const why = `  load（1 分）${load.toFixed(2)} が、軽い割り当てを重ねる間の線（${LIGHT_LOAD}）以上（重なる割り当て: ${partner.key} の ${partner.from} から）`;
        return { rows: [], answer: { go: false, code: RUN_BUSY, busy: why, head: `roster heavy run: 軽い割り当てが重なっていて load が線（${LIGHT_LOAD}）以上なので、${BUSY_RECHECK_MS / 1000} 秒おきに見直して待つ（${Math.round(BUSY_WAIT_MS / 60_000)} 分まで）:`, lines: [
          why.trim(),
          `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --load --until ${retry}`,
        ] } };
      }
      if (load >= LOAD_LIMIT) {
        return { rows: [], answer: { go: false, code: RUN_BUSY, lines: [
          `load（1 分）が ${load.toFixed(2)} で、線（${LOAD_LIMIT}）以上です。CPU の割り当て（${slot.from} から ${slot.until} まで）の内でも、${LOAD_LIMIT} 以上では始めません`,
          `下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --load --until ${retry}`,
        ] } };
      }
    }
    else {
      // 軽い割り当てが 2 つ重なっている間は、割り当ての外の短い物を流さない（共通の DevOps の線 (2)）。
      const pair = lightPairUntil(permits, now, hold);
      if (pair !== undefined) {
        return { rows: [], answer: { go: false, code: RUN_BUSY, lines: [
          `軽い割り当てが 2 つ重なっている間（${pair} まで）は、割り当ての外の短い物を流しません${offKind === undefined ? '' : `（この割り当ては種 ${(offKind.kinds ?? []).join('・')} だけで、この命令は ${kind}）`}`,
          `${pair} の後に打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --queue --until ${pair}`,
        ] } };
      }
      const count = shortCount(runs, key, now);
      const own = lastLength(runs, base);
      const length = fresh !== undefined ? 'none' : own !== 'none' || !carry ? own : carriedLength(runs, base);
      const why = [
        ...(count >= SHORT_COUNT ? [`${SHORT_WINDOW_MINUTES} 分の内に、割り当ての外で ${count} 回流しています（短い物は種を合わせて ${SHORT_COUNT} 回まで。撮りも数える）`] : []),
        ...(length === 'long' ? [`この命令（この folder・lock）は、前に ${SHORT_SECONDS} 秒以上かかった回があり、短い物でありません`] : []),
        ...(length === 'none' ? [fresh === undefined ? 'この命令（この folder・lock）の、0 で終わった前の回の長さを知りません（初回・lock や toolchain を替えた後・前の回が落ちた。同じ repo のほかの worktree から引き継ぐのは vitest と worktree の内の target の cargo の短い回だけ）' : `${fresh}、長さを知らない初回とみなします`] : []),
        ...(load >= SHORT_LOAD ? [`load（1 分）が ${load.toFixed(2)} で、短い物の線（${SHORT_LOAD}）以上です`] : []),
        ...(blender?.renders === true ? ['Blender の render（-f・-a・--render-* の旗か、--python・--python-text の名か --python-expr の字に render を含む回）は、CPU の割り当ての内だけで流します（短い物は .glb を書き出すだけの回）'] : []),
      ];
      if (why.length > 0) {
        // load だけの越えは、枠と種が合わない時も 75（待てば流れる。review-17 の提案 1）。
        const busyLoad = count < SHORT_COUNT && length !== 'long' && length !== 'none' && blender?.renders !== true;
        return { rows: [], answer: { go: false, code: busyLoad ? RUN_BUSY : offKind === undefined ? RUN_NO_PERMIT : RUN_SPENT, lines: [
          offKind === undefined
            ? `CPU の割り当てが無く、短い物として流せません:`
            : `この割り当て（${offKind.from} から ${offKind.until} まで）は種 ${(offKind.kinds ?? []).join('・')} だけで（この命令は ${kind}）、割り当てが無いものとして短い物の線で見ても流せません:`,
          ...why.map(w => `  ${w}`),
          busyLoad
            ? `load が下がってから打ち直してください。待つ間の状態: roster wait heavy ${shellQuote(what)} --load --until ${retry}`
            : offKind === undefined ? `CPU の割り当てを頼んでください: roster ask devops --heavy ${shellQuote(what)} --minutes <分> --why "<なぜ>"（回数も書く）` : ask,
        ] } };
      }
    }
    const start: RunStart = {
      type: 'start',
      id,
      at: now.toISOString(),
      pid: procs.self,
      ...(started({ ...deps, procs }) === undefined ? {} : { started: started({ ...deps, procs }) }),
      ...base,
      ...(roleOf(ctx.env) === undefined ? {} : { role: roleOf(ctx.env) }),
      kind,
      command: what.slice(0, 300),
      load: Number(load.toFixed(2)),
      mode: slot === undefined ? 'short' : 'permit',
      ...(slot === undefined ? {} : { slot: slot.from }),
      ...(slot?.light === true ? { light: true as const, ...(light.target === undefined ? {} : { target: light.target }) } : {}),
    };
    return { rows: [start], answer: { go: true, start, ...(slot === undefined ? {} : { slot }) } };
  });
  // ほかの同じ種が流れている間は、roster push と同じく BUSY_RECHECK_MS おきに数え直し、BUSY_WAIT_MS まで待ってから断る（鍵の外で待つ。
  // DevOps の答えの (b)。t-mjns の段 1 の PR 3）。待つ行には相手（記録の Key・命令か、ps の pid と command line）を出す。load で断る時は待たない。
  const askedAt = ctx.now().getTime();
  let decision = await decide();
  let shown: string | undefined;
  while (!decision.go && decision.busy !== undefined && ctx.now().getTime() - askedAt < BUSY_WAIT_MS) {
    if (decision.busy !== shown) {
      deps.print(decision.head ?? `roster heavy run: ほかの ${kind} が流れているので、${BUSY_RECHECK_MS / 1000} 秒おきに数え直して待つ（${Math.round(BUSY_WAIT_MS / 60_000)} 分まで。Bash の前で打っていれば 2 分で切られるので、run_in_background で打ち直す）:`);
      for (const line of decision.busy.split('\n')) deps.print(line);
      shown = decision.busy;
    }
    await (deps.sleep ?? realSleep)(BUSY_RECHECK_MS);
    decision = await decide();
  }
  if (!decision.go) return refuse(decision.code, decision.lines);
  const { start } = decision;
  // 始めの行の写しを送り、流れている間は心拍を送る（写しの印が在る時だけ。待たずに始め、子の流れは止めない。AI-130 の段 6）。
  const stopBeat = beating(runsDir, id, deps.mirror ?? mirrorSend(url => ctx.clients.resourceScheduler(url)), deps.beatMs, ctx.now);
  for (const note of notes) deps.print(`roster heavy run: ${note}`);
  deps.print(`roster heavy run: ${start.mode === 'permit' ? `割り当て（${start.slot} から）の内で` : '短い物として'}流す（${kind}・load ${start.load}）`);
  const began = Date.now();
  // cargo run は、子の間 BUILT_POLL_MS おきに ps を見て、組んだ binary が起きた秒を覚える（review-11 の指摘 1）。
  // 長さの覚えはこの秒を使う（起こしたままの server の長さで、次から短い物にならないのを避ける）。「組む process が居ない」で付けると、
  // 組み始める前（依存の読み・鍵の待ち）や見回りの隙にも付くので、binary が起きた時だけ付ける（review-13 の指摘 1・2）。
  let built: number | undefined;
  const poll = kind === 'cargo' && cargoRuns(start.shape)
    ? setInterval(() => {
        try {
          const rows = deps.procs.list();
          if (rows === undefined) return;
          if (binaryUnder(rows, deps.procs.self)) built ??= Math.round((Date.now() - began) / 100) / 10;
        }
        catch {
        // ps が読めない回は見送る。
        }
      }, deps.pollMs ?? BUILT_POLL_MS)
    : undefined;
  // 軽い割り当ての内の回は、process group で起こし、LIGHT_RUN_SECONDS 秒と、重なる相手より後に始まった割り当てなら load LIGHT_STOP_LOAD を見張って止める
  // （流す間も枠の記録を読み直し、途中で相手の枠が始まった時も後の枠かを決め直す。review-3 の 4）。
  let stopLoad: { load: number, partner: Permit } | undefined;
  const mySlot = decision.slot;
  const check = (): string | undefined => {
    if (mySlot === undefined) return undefined;
    const stop = lightStop(recordsOf(runsDir).host.readPermits().permits, mySlot, ctx.now(), deps.load, holdOf(runsDir, ctx.now, deps.procs));
    if (stop === undefined) return undefined;
    stopLoad = stop;
    return `load ${stop.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越えた（後から始まった軽い割り当て）`;
  };
  // Blender の回も group で起こし、1 回 BLENDER_RUN_SECONDS 秒で止める（DevOps の線 (4)。local-33）。
  const grouped = start.light === true || kind === 'blender';
  const control: RunControl = start.light === true
    ? { limitMs: LIGHT_RUN_SECONDS * 1000, everyMs: deps.watchMs ?? LIGHT_WATCH_MS, check }
    : { limitMs: BLENDER_RUN_SECONDS * 1000, everyMs: deps.watchMs ?? LIGHT_WATCH_MS, check: () => undefined };
  const r: { status: number | null, signal: string | null, stopped?: string, stuck?: GroupResult['stuck'] } = grouped
    ? await (deps.runGroup ?? ((a, e, c) => runInGroup(a, e, c, realGroupOps(pid => deps.procs.startedAt(pid)))))(argv, env, control)
    : await deps.run(argv, env).finally(() => clearInterval(poll));
  clearInterval(poll);
  stopBeat();
  const seconds = Math.round((Date.now() - began) / 100) / 10;
  const stuck = r.stuck ?? [];
  const end: RunEnd = { type: 'end', id, end: ctx.now().toISOString(), seconds, status: r.status, ...(r.signal === null ? {} : { signal: r.signal }), ...(built === undefined ? {} : { built }), ...(r.stopped === undefined ? {} : { stopped: r.stopped }), ...(stuck.length === 0 ? {} : { stuck }) };
  try {
    await recordsFor(ctx).end(ctx.now, end);
  }
  catch (e) {
    // 終わりの行を書けなくても、子の終了コードは返す（その回の長さは覚えられず、次は初回になる。review-5 の指摘 3）
    deps.print(`roster heavy run: 終わりの行を書けなかった（${e instanceof Error ? e.message : String(e)}）。この回の長さは記録に残らない`);
  }
  const code = r.status ?? 128 + signalNumber(r.signal);
  deps.print(`roster heavy run: ${kind} ${seconds} 秒・終了 ${r.status ?? r.signal}・load ${start.load}${seconds >= SHORT_SECONDS ? `（${SHORT_SECONDS} 秒以上: 次からこの命令は短い物でない）` : ''}`);
  if (r.stopped !== undefined && kind === 'blender') {
    deps.print(`roster heavy run: Blender の 1 回が ${r.stopped}ので止めた（group ごと止めた）。知らせてください: roster ask devops --what ${shellQuote(`止めた: ${what}（Blender の 1 回が ${BLENDER_RUN_SECONDS / 60} 分を越えた）${start.slot === undefined ? '' : `。受けた割り当ての始まり: ${start.slot}`}`)} --why "Blender の 1 回の上限（protocol.md の「roster を動かす環境の負荷」）"`);
  }
  else if (r.stopped !== undefined) deps.print(`roster heavy run: ${r.stopped}ので止めた（軽い割り当ての内の回。group ごと止めた）`);
  if (stopLoad !== undefined && mySlot !== undefined) {
    // 後から始まった枠が止めて知らせる（共通の DevOps の線 (3)）。枠の始まりは答えの字のまま添える（DevOps Engineer メンバーが heavy end で消す）。
    deps.print(`roster heavy run: 重なる間に load が ${LIGHT_STOP_LOAD} を越えたので、後から始まったこの割り当てを止めた。知らせてください: roster ask devops --what ${shellQuote(`止めた: ${what}（軽い割り当てが重なる間に load ${stopLoad.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越え、後から始まった割り当てなので止めた。重なる割り当て: ${stopLoad.partner.key} の ${stopLoad.partner.from} から）。受けた割り当ての始まり: ${mySlot.from}`)} --why "軽い割り当ての止め（protocol.md の「roster を動かす環境の負荷」）"`);
  }
  if (stuck.length > 0) {
    deps.print(`roster heavy run: 止めきれない process が残っています（${stuckText(stuck)}）。居る間は、この回を流れている回に数えます。${stuckGuide(stuck)}`);
    return RUN_REFUSED;
  }
  return code;
}

/** 頭の代入（`NAME=値`）と、その後ろの命令の語に分ける。 */
export function splitAssigns(words: string[]): { assigns: Record<string, string>, argv: string[] } {
  const assigns: Record<string, string> = {};
  let at = 0;
  for (; at < words.length; at++) {
    const m = /^([A-Za-z_]\w*)=(.*)$/s.exec(words[at] as string);
    if (m === null) break;
    assigns[m[1] as string] = m[2] as string;
  }
  return { assigns, argv: words.slice(at) };
}

/** 自分の process の始まった時刻の字。 */
const started = (deps: HeavyRunDeps): string | undefined => deps.procs.startedAt(deps.procs.self);

/** signal の番号（終了コード 128＋番号）。 */
function signalNumber(signal: string | null): number {
  const table: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 };
  return signal === null ? 0 : table[signal] ?? 0;
}
