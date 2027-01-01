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
import { HAND_LIMIT, type Held, joinable, permitEnd, permitHeldOver, LIGHT_LOAD, LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, lightPairUntil, lightPartner, lightStop, LOAD_LIMIT, type Permit, permitOpen, permitsDir, permitStarted, SHORT_COUNT, SHORT_LOAD, SHORT_SECONDS } from '../heavy.ts';
import { type GroupResult, realGroupOps, type RunControl, runInGroup } from '../heavy-group.ts';
import { type LightFs, lightShape, realish, realLightFs } from '../heavy-light.ts';
import { walkPrefix } from '../guard.ts';
import { BLENDER_RUN_SECONDS, blenderShape } from '../heavy-blender.ts';
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import { resourceSchedulerApi } from '../clients.ts';
import { schedulerLines } from '../heavy-lines.ts';
import { type BeatSend, beating, beatSend, type MirrorSend, mirrorSend } from '../heavy-mirror.ts';
import { permitOf, rereadPermits, SERVICE_LIST, SERVICE_NAME, SERVICE_WAIT_MS, type ServiceDeps, type ServiceWay } from '../heavy-service.ts';
import { TpmError } from '../skill-sets.ts';
import { repoScripts } from '../heavy-config.ts';
import { isTrunkServe, readRun, type RunKind, TRUNK_SERVE_REASON } from '../heavy-kind.ts';
import { cargoMade, cargoProfileDir, cargoTarget, carriedLength, fingerprint, goneRuns, nodeModules, lastLength, snapProcs, type RunEnd, type RunProcs, running, type Runs, type RunStart, shortCount, slotUse, spentOf, stuckGuide, stuckText } from '../heavy-runs.ts';
import type { ProcRow } from '../mail.ts';
import { binaryUnder, cargoRuns, countHeavy } from '../push-wait.ts';
import { capSeconds, heldUntil, holdOf, idleServer, pairCap, STOP_GRACE_SECONDS, unshapedIn } from '../heavy-hold.ts';
import { shellQuote } from '../shell.ts';
import { keyOf, roleOf } from '../self.ts';
import { recordsOf } from '../heavy-records.ts';
import { BUSY_RECHECK_MS, BUSY_WAIT_MS, type Refused, refusedOf, RUN_BUSY, type Told } from '../heavy-run-told.ts';

export { BUSY_RECHECK_MS, BUSY_WAIT_MS, RUN_BUSY, RUN_NO_PERMIT, RUN_SPENT } from '../heavy-run-told.ts';
/** 断った時（命令の形を受けない・Key が無い・記録が読めない）の終了コード。 */
export const RUN_REFUSED = 1;
/** 断った時の最後の行の頭（子の 75・77 と見分けるため）。 */
export const REFUSED_HEAD = 'roster heavy run が断った（流していない）';
/** サービスに渡す一覧（process・居ない回）の上限（サービスの上限と同じ）。 */
const SERVICE_LIST_MAX = SERVICE_LIST;
/** 呼ぶ者の名（サービスの記録に残る）。 */
const SERVICE_BY = SERVICE_NAME;
/** 待ち直しの時刻の目安（分）。 */
const RETRY_MINUTES = 10;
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
  /** サービスの道の心拍（BeatRun）を送る口（無ければ ctx.clients の client。試験で替える）。 */
  beat?: BeatSend
  /** サービスの裏の、聞き直しの待ちと時計（無ければ本物。試験で替える）。 */
  service?: Pick<ServiceDeps, 'sleep' | 'clock'>
  /** roster chrome start で起こして、まだ動いている Chrome の字（1 つ 1 行）。playwright の前に Chrome 1 つに数える（無ければ数えない。local-102）。 */
  chromes?: () => string[]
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
  const pair = partner === undefined ? undefined : all.find(s => s.key === partner.key && s.slot === partner.from && (s.light === true || s.shaped === true) && (runs.ends.get(s.id)?.stuck ?? []).length === 0);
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
  if (key === undefined) return refuse(RUN_REFUSED, ['roster heavy run は、名簿の Key を持つメンバーの命令です（TPM メンバー・HUMAN の terminal は、流した数を Key で数えられない）']);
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
  // 回を始める・終える口（サービスの裏は、文脈の client を使う）。
  const records = recordsOf(runsDir, { make: url => ctx.clients.resourceScheduler(url), ...deps.service });
  const id = randomUUID();
  // 軽い割り当ての内で流す時の形と出力先（local-5）。割り当てが軽い時だけ当てる。
  const lightFs = deps.lightFs ?? realLightFs(env);
  const light = lightShape(kind, shape.words, env, deps.cwd, lightFs, shape.words !== argv);
  const realWorktree = realish(worktree, lightFs);
  type Decision = Refused | { go: true, start: RunStart, slot?: Permit };
  // process の照会（ps）は、記録の鍵を取る前に済ませて控える（鍵の中は file の読み書きだけにする。AI-130 の段 7）。見直すたびに控え直す。
  // roster chrome start の裏の Chrome は、道に依らず host で数える（サービスは知らない。playwright だけ。鍵の外で読み、下の撮りの回の待ちと同じ所で見る）。
  const decide = (): Promise<Decision> => decideWith(snapProcs(deps.procs, recordsOf(runsDir).host.peekRuns(), ctx.now(), [deps.procs.self]), kind === 'playwright' ? deps.chromes?.() ?? [] : []);
  const decideWith = (procs: HeavyRunDeps['procs'], chromes: string[]): Promise<Decision> => records.begin<Decision>(ctx.now, (runs) => {
    const now = ctx.now();
    const load = deps.load();
    const no = (told: Told): { rows: [], answer: Decision } => ({ rows: [], answer: refusedOf(told, { kind, what, retry: stamp(now.getTime() + RETRY_MINUTES * 60_000), stamp }) });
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
    // 名指しの割り当て（local-91 の C）は、重なる相手が居る間だけ軽い割り当てと同じに縛る（重ならない時は、名指しの無い割り当てと同じく流せる）。
    const paired = slot?.pair === true && partner !== undefined;
    const lightish = slot?.light === true || paired;
    if (slot !== undefined && lightish) {
      if (light.problem !== undefined) return no({ why: 'lightShape', slot, problem: light.problem, ...(paired ? { pair: true as const } : {}) });
      const clash = partner === undefined
        ? undefined
        : runs.starts.find(s => s.key === partner.key && s.slot === partner.from && (realish(s.worktree, lightFs) === realWorktree || (light.target !== undefined && s.target === light.target)));
      if (clash !== undefined && partner !== undefined) {
        const sameWorktree = realish(clash.worktree, lightFs) === realWorktree;
        return no({ why: 'lightClash', partner, sameWorktree, used: sameWorktree ? realWorktree : light.target ?? '', at: clash.at, command: clash.command });
      }
    }
    // runs は待っても空かないので、ほかの同じ種の 10 分の待ちより前に見る（review-14 の指摘 4）。使い切った後は短い物の線に回さない（Director の答え）。
    if (slot !== undefined && use !== undefined && slot.runs !== undefined && use.total >= slot.runs) return no({ why: 'runsSpent', slot, total: use.total, limit: slot.runs });
    const busy = busyOf(kind, runs, now, { ...deps, procs }, lightish ? partner : undefined);
    if (busy.count >= HAND_LIMIT) return no({ why: 'busyKind', count: busy.count, lines: busy.lines });
    // playwright は、流れている撮りの回が在れば待つ（Chrome は撮りと playwright を通じて同時に 1 つ。resource-scheduler の decide と同じ。local-102）。
    const shots = kind === 'playwright' ? runs.starts.filter(s => s.kind === 'shot' && running(s, runs, now, procs)) : [];
    if (shots.length > 0) return no({ why: 'chromeBusy', lines: shots.map(s => `  記録: ${s.key} の撮り ${s.command}（${s.at.slice(0, 19)}Z から）`) });
    if (chromes.length > 0) return no({ why: 'chromeBusy', lines: [...chromes.map(l => `  roster chrome start の Chrome: ${l}`), '  止め忘れなら、roster chrome list で見て roster chrome stop <pid> で止める'] });
    // 別の Key の前の割り当てが、いつまでを過ぎても空いていない間（内の回が流れている）は、自分の割り当ての回を始めずに待つ
    // （軽い割り当てどうしは重ねてよいので除く。resource-scheduler の芯の HeldOver と同じ）。
    // 名指しの割り当ての内の回の上限（重なる間は PAIR_RUN_MINUTES 分。重ならない時の軽い形の外の回は、後に重なる相手の始まりまで）。
    const capped = slot === undefined ? {} : pairCap(permits, slot, now, paired, light.problem === undefined);
    const before = slot === undefined ? [] : permits.filter(p => p.key !== key && permitHeldOver(p, now, hold) && (!(joinable(slot) && joinable(p)) || unshapedIn(runs, p, now, procs)));
    if (before.length > 0) return no({ why: 'heldOver', before: before.map(p => ({ key: p.key, what: p.what, from: p.from, until: p.until, free: stamp(Math.ceil(permitEnd(p, hold) / 1000) * 1000) })) });
    if (slot !== undefined && use !== undefined) {
      // per30 は待つ間に空きうるので、ほかの同じ種の待ちの後に見る。
      if (slot.per30 !== undefined && spentOf(slot, use).length > 0) return no({ why: 'per30Spent', slot, window: use.window, limit: slot.per30, ...(use.next === undefined ? {} : { next: use.next }) });
      // 軽い割り当てが重なっている間は、各回の前に load が LIGHT_LOAD 未満かを見る（以上なら 10 分まで待つ。共通の DevOps の線 (3)）。50 以上の断りより先に見る（重なる間は 50 以上でも待つ。review-6 の 5）。
      if (lightish && partner !== undefined && load >= LIGHT_LOAD) return no({ why: 'lightLoad', load, partner });
      if (load >= LOAD_LIMIT) return no({ why: 'loadLimit', load, slot });
      if (capped.soon !== undefined) return no({ why: 'pairSoon', slot, partner: capped.soon });
    }
    else {
      // 軽い割り当てが 2 つ重なっている間は、割り当ての外の短い物を流さない（共通の DevOps の線 (2)）。
      const pair = lightPairUntil(permits, now, hold);
      if (pair !== undefined) return no({ why: 'lightPair', until: pair, ...(offKind === undefined ? {} : { offKind }) });
      const count = shortCount(runs, key, now);
      const own = lastLength(runs, base);
      const length = fresh !== undefined ? 'none' : own !== 'none' || !carry ? own : carriedLength(runs, base);
      const loadOver = load >= SHORT_LOAD;
      const render = blender?.renders === true;
      if (count >= SHORT_COUNT || length === 'long' || length === 'none' || loadOver || render) {
        return no({ why: 'notShort', ...(count >= SHORT_COUNT ? { count } : {}), long: length === 'long', unknown: length === 'none', ...(fresh === undefined ? {} : { fresh }), loadOver, render, load, ...(offKind === undefined ? {} : { offKind }) });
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
      ...(slot?.light === true ? { light: true as const } : {}),
      // 名指しの割り当ての回は、相手が始まる前の回も出力先を残す（後から始まった相手の回と照らす。review-13 の 5）。
      ...((lightish || slot?.pair === true) && light.target !== undefined ? { target: light.target } : {}),
      ...(light.problem === undefined ? { shaped: true as const } : {}),
      ...(capped.cap === undefined ? {} : { cap: capped.cap }),
    };
    return { rows: [start], answer: { go: true, start, ...(slot === undefined ? {} : { slot }) } };
  }, way => viaService(way, procs, chromes));
  // サービスの道の頼み方: host でしか分からない事（load・ps・作り物の在る無し・軽い割り当てで流せない形）を読んで BeginRun に渡し、
  // 答えを手の道と同じ形（終了コードと字）に直す。始めてよいと答えた回の始めの行は、host の控えに書く（AI-130 の段 9b）。
  const viaService = async (way: ServiceWay, procs: HeavyRunDeps['procs'], chromes: string[]): Promise<Decision> => {
    // roster chrome start の Chrome はサービスが知らないので、頼む前に見る（通ると、サービスが回の始まりを記すため。サービスの断りより前になる）。
    if (chromes.length > 0) return refusedOf({ why: 'chromeBusy', lines: [...chromes.map(l => `  roster chrome start の Chrome: ${l}`), '  止め忘れなら、roster chrome list で見て roster chrome stop <pid> で止める'] }, { kind, what, retry: stamp(ctx.now().getTime() + RETRY_MINUTES * 60_000), stamp });
    const now = ctx.now();
    const load = deps.load();
    const host = recordsOf(runsDir).host;
    const runs = host.peekRuns();
    const rows = kind === 'cargo' || kind === 'vitest' ? procs.list() : undefined;
    const flowing = (runs?.starts ?? []).filter(s => s.pid !== undefined && s.pid !== procs.self && running(s, runs as Runs, now, procs));
    const processes = rows === undefined || (kind !== 'cargo' && kind !== 'vitest')
      ? []
      : countHeavy(rows, procs.self)[kind].slice(0, SERVICE_LIST_MAX).map((pid) => {
          const run = flowing.find(s => descends(rows, pid, s.pid as number));
          return { pid, ...(run === undefined ? {} : { run: run.id }) };
        });
    const startedSelf = started({ ...deps, procs });
    const out = await way.ask('回を始める判じ', (client, options) => client.send(new (resourceSchedulerApi().BeginRunCommand)({
      id,
      key,
      project: base.project,
      ...(roleOf(ctx.env) === undefined ? {} : { role: roleOf(ctx.env) }),
      kind,
      command: what.slice(0, 300),
      worktree,
      realWorktree,
      ...(repo === undefined ? {} : { repo }),
      dir,
      shape: base.shape,
      print,
      load1: Number(load.toFixed(2)),
      ...(fresh === undefined ? {} : { fresh: true }),
      ...(carry ? { carry: true } : {}),
      // 形はいつも読んでいる（読んだ印。名指しの割り当てが重なる間に、形を読まない前のバージョンの回を流さないため。local-91 の C）。
      lightRead: true,
      ...(light.problem === undefined ? {} : { lightProblem: light.problem }),
      ...(light.target === undefined ? {} : { target: light.target }),
      ...(blender?.renders === true ? { render: true } : {}),
      processes,
      gone: runs === undefined ? [] : goneRuns(runs, now, procs).slice(0, SERVICE_LIST_MAX),
      pid: procs.self,
      ...(startedSelf === undefined ? {} : { pidStarted: startedSelf }),
      lines: schedulerLines(),
      by: SERVICE_BY,
    }), options));
    if (out === undefined) {
      // 答えが届かなかった: 始めずに断る。呼びが届いていた時のために、この id の「始めなかった」を控える。
      way.giveUp(id, ctx.now());
      return { go: false, code: RUN_BUSY, lines: [
        `resource-scheduler（${way.url}）が ${SERVICE_WAIT_MS / 1000} 秒応えないので、始めていません。DevOps Engineer メンバーが手の道へ切り替えるのを待ってください（まだ知らせていなければ roster ask devops --urgent で知らせる）`,
        `待つ間の状態: roster wait heavy ${shellQuote(what)} --queue --until ${stamp(now.getTime() + RETRY_MINUTES * 60_000)}`,
      ] };
    }
    const slot = out.permit === undefined ? undefined : permitOf(out.permit);
    if (out.outcome === 'go' && out.run !== undefined) {
      const start: RunStart = {
        type: 'start',
        id,
        at: (out.run.at ?? now).toISOString(),
        pid: procs.self,
        ...(startedSelf === undefined ? {} : { started: startedSelf }),
        ...base,
        ...(roleOf(ctx.env) === undefined ? {} : { role: roleOf(ctx.env) }),
        kind,
        command: what.slice(0, 300),
        load: Number(load.toFixed(2)),
        mode: out.run.mode === 'permit' && slot !== undefined ? 'permit' : 'short',
        ...(out.run.mode === 'permit' && slot !== undefined ? { slot: slot.from } : {}),
        ...(out.run.light === true ? { light: true as const } : {}),
        ...((out.run.light === true || out.run.cap !== undefined) && light.target !== undefined ? { target: light.target } : {}),
        ...(out.run.shaped === true ? { shaped: true as const } : {}),
        ...(out.run.cap === undefined ? {} : { cap: out.run.cap }),
      };
      // 送り直しで前の回が返った時（replayed）は、始めの行がもう在る。
      if (out.replayed !== true || host.peekRuns()?.starts.some(s => s.id === id) !== true) {
        try {
          host.appendRun(ctx.now, start);
        }
        catch (e) {
          // host の控えに書けなければ流さない。サービスに、流れている回として残さない（「始めなかった」を控える）。
          way.giveUp(id, now);
          throw e;
        }
      }
      return { go: true, start, ...(start.mode === 'permit' && slot !== undefined ? { slot } : {}) };
    }
    const told = out.refusal === undefined ? undefined : toldOf(out.refusal, slot, load, now);
    if (told === undefined) {
      // 始めてよい答えなのに読めない形（バージョンのずれ）: サービスはもう回を記しているので、「始めなかった」を控える。
      if (out.outcome === 'go') way.giveUp(id, ctx.now());
      throw new TpmError(`resource-scheduler の答え（outcome ${String(out.outcome)}・reason ${String(out.refusal?.reason)}）を読めません。始めていません`);
    }
    return refusedOf(told, { kind, what, retry: stamp(now.getTime() + RETRY_MINUTES * 60_000), stamp });
  };
  // サービスの断りの訳を、手の道と同じ形にする。slot は、判じに使った自分の割り当て。読めない形は undefined。
  // 待たせている回が 1 回の上限（軽い割り当ての内 5 分・Blender 10 分・ほか 60 分）を越えて流れ続けていれば、その印（固まった回を、10 分待って断るまで気づけないのを防ぐ）。
  const overCapMark = (s: ResourceScheduler.Run, now: Date): string => {
    // 上限は、割り当てを空けない時刻の判じ（heavy-hold.ts の capSeconds。止まりきる猶予を含む）と同じ物で見る。
    const cap = capSeconds({ kind: s.kind as RunStart['kind'], ...(s.light === true ? { light: true as const } : {}), ...(s.cap === undefined ? {} : { cap: s.cap }) });
    return s.at !== undefined && now.getTime() - s.at.getTime() > cap * 1000 ? `。1 回の上限 ${String(Math.floor(cap / 60))} 分を越えて流れ続けている。固まっていないかを ${s.key ?? '?'} に確かめる（roster ask tpm）` : '';
  };
  const toldOf = (r: ResourceScheduler.Refusal, slot: Permit | undefined, load: number, now: Date): Told | undefined => {
    const day = (d: Date | undefined): string | undefined => d === undefined ? undefined : stamp(d.getTime());
    const offKind = r.offKind === undefined ? undefined : permitOf(r.offKind);
    const partner = r.partner === undefined ? undefined : permitOf(r.partner);
    switch (r.reason) {
      case 'lightShape':
        return slot === undefined ? undefined : { why: 'lightShape', slot, problem: r.problem ?? light.problem ?? '' };
      case 'pairShape':
        return slot === undefined ? undefined : { why: 'lightShape', slot, problem: r.problem ?? light.problem ?? '', pair: true };
      case 'pairSoon':
        return slot === undefined || partner === undefined ? undefined : { why: 'pairSoon', slot, partner };
      case 'lightClash': {
        const from = day(r.clash?.permitFrom);
        if (r.clash?.key === undefined || from === undefined || r.clash.at === undefined) return undefined;
        const sameWorktree = r.sameWorktree === true;
        return { why: 'lightClash', partner: { key: r.clash.key, from }, sameWorktree, used: sameWorktree ? realWorktree : light.target ?? '', at: r.clash.at.toISOString(), command: r.clash.command ?? '' };
      }
      case 'runsSpent':
        return slot === undefined || r.total === undefined || r.limit === undefined ? undefined : { why: 'runsSpent', slot, total: r.total, limit: r.limit };
      case 'busyKind': {
        // playwright の前に撮りが流れていると、サービスは busyKind で撮りの回を返す（種で見分ける。local-102）。
        const shotRuns = (r.busyRuns ?? []).filter(s => s.kind === 'shot');
        if (kind === 'playwright' && shotRuns.length > 0) return { why: 'chromeBusy', lines: shotRuns.map(s => `  記録: ${s.key ?? '?'} の撮り ${s.command ?? '?'}（${day(s.at) ?? '?'} から）`) };
        const recorded = (r.busyRuns ?? []).map(s => `  記録: ${s.key ?? '?'} の ${s.command ?? '?'}（${day(s.at) ?? '?'} から${overCapMark(s, now)}）`);
        const pids = r.busyPids ?? [];
        return { why: 'busyKind', count: Math.max(recorded.length, pids.length), lines: [...recorded, ...(pids.length > recorded.length ? [`  process: ${kind} の pid ${pids.join('・')}`] : [])] };
      }
      case 'heldOver':
        return partner === undefined ? undefined : { why: 'heldOver', before: [{ key: partner.key, what: partner.what, from: partner.from, until: partner.until, free: day(r.until) ?? partner.until }] };
      case 'per30Spent':
        return slot === undefined || r.window === undefined || r.limit === undefined ? undefined : { why: 'per30Spent', slot, window: r.window, limit: r.limit, ...(r.next === undefined ? {} : { next: r.next.getTime() }) };
      case 'lightLoad':
        return partner === undefined ? undefined : { why: 'lightLoad', load, partner };
      case 'loadLimit':
        return slot === undefined ? undefined : { why: 'loadLimit', load, slot };
      case 'lightPair': {
        const until = day(r.until);
        return until === undefined ? undefined : { why: 'lightPair', until, ...(offKind === undefined ? {} : { offKind }) };
      }
      case 'notShort': {
        const short = r.short ?? [];
        return { why: 'notShort', ...(short.includes('count') ? { count: r.shortCount ?? SHORT_COUNT } : {}), long: short.includes('long'), unknown: short.includes('unknown'), ...(fresh === undefined ? {} : { fresh }), loadOver: short.includes('load'), render: short.includes('render'), load, ...(offKind === undefined ? {} : { offKind }) };
      }
      default:
        return undefined;
    }
  };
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
  // サービスの道では、心拍を BeatRun で送り、cargo run が組み終えていれば idle を添える（下の built）。
  let built: number | undefined;
  const stopBeat = beating(runsDir, id, deps.mirror ?? mirrorSend(url => ctx.clients.resourceScheduler(url)), deps.beatMs, ctx.now, { beat: deps.beat ?? beatSend(url => ctx.clients.resourceScheduler(url)), idle: () => built !== undefined });
  for (const note of notes) deps.print(`roster heavy run: ${note}`);
  deps.print(`roster heavy run: ${start.mode === 'permit' ? `割り当て（${start.slot} から）の内で` : '短い物として'}流す（${kind}・load ${start.load}）`);
  const began = Date.now();
  // cargo run は、子の間 BUILT_POLL_MS おきに ps を見て、組んだ binary が起きた秒を覚える（review-11 の指摘 1）。
  // 長さの覚えはこの秒を使う（起こしたままの server の長さで、次から短い物にならないのを避ける）。「組む process が居ない」で付けると、
  // 組み始める前（依存の読み・鍵の待ち）や見回りの隙にも付くので、binary が起きた時だけ付ける（review-13 の指摘 1・2）。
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
  // サービスの道の間は、見張りが読む割り当ての控えを、流す前に 1 度だけ読み直す（重なる相手の割り当てが、控えに無いことがある。3 秒で切る）。
  if (start.light === true || start.cap !== undefined) {
    const stale = await rereadPermits(runsDir, url => ctx.clients.resourceScheduler(url), ctx.now);
    if (stale !== undefined) deps.print(`roster heavy run: ${stale}`);
  }
  const check = (): string | undefined => {
    if (mySlot === undefined) return undefined;
    const stop = lightStop(recordsOf(runsDir).host.readPermits().permits, mySlot, ctx.now(), deps.load, holdOf(runsDir, ctx.now, deps.procs));
    if (stop === undefined) return undefined;
    stopLoad = stop;
    return `load ${stop.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越えた（後から始まった軽い割り当て）`;
  };
  // Blender の回も group で起こし、1 回 BLENDER_RUN_SECONDS 秒で止める（DevOps の線 (4)。local-33）。
  // 名指しの割り当ての内で上限を決めた回も group で起こし、上限から止まりきる猶予を引いた長さで止める（local-91 の C）。
  // 相手の始まりで切った上限は、もう猶予を引いてあるので、止めは相手の始まりの 2 猶予前になる（締まる側。上限の越えの読みは cap のまま。review-13 の 7）。
  const grouped = start.light === true || start.cap !== undefined || kind === 'blender';
  const control: RunControl = start.cap !== undefined
    ? { limitMs: Math.max(start.cap - STOP_GRACE_SECONDS, 1) * 1000, everyMs: deps.watchMs ?? LIGHT_WATCH_MS, check }
    : start.light === true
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
    await records.end(ctx.now, end);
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
