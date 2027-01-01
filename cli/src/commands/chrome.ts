// roster chrome …: メンバーが手元で Chrome を起こす、ただ 1 つの道（run・start・list・stop）。
// いつも keychain を読ませない旗を付け（src/chrome.ts）、profile は roster が作って片付ける。
// 裏で起こした物は state の chrome.jsonl に、起こした行と止めた行を足していく（台帳 #402・#403・#404）。
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { checkChromeArgs, chromeArgs, DEVTOOLS_PORT_FILE, flagValue, normalizeChromeArgs, readDevToolsPort, readListeningPort, resolveChrome } from '../chrome.ts';
import type { Context } from '../context.ts';
import { LIGHT_RUN_SECONDS, LIGHT_STOP_LOAD, lightStop, type Permit } from '../heavy.ts';
import { holdOf } from '../heavy-hold.ts';
import { groupMembers, realGroupOps, runInGroup } from '../heavy-group.ts';
import { beatLoadOnce, beating, beatSend, mirrorSend } from '../heavy-mirror.ts';
import { type RunEnd, type StuckProc, stuckGuide, stuckText } from '../heavy-runs.ts';
import { beginShot, endShot, realShotPorts, type ShotDeps } from '../heavy-shot.ts';
import { readGpu } from '../heavy-gpu.ts';
import { shellQuote } from '../shell.ts';
import { realProcs } from '../mail.ts';
import { TpmError } from '../skill-sets.ts';
import { keyOf } from '../self.ts';
import { recordsOf } from '../heavy-records.ts';
import { rereadPermits } from '../heavy-service.ts';
import { type Cdp, openCdp } from '../cdp.ts';

/** 起こした・止めた記録の file（state の中）。 */
export const CHROME_RECORD = 'chrome.jsonl';
/** 裏で起こした Chrome が CDP の口を書くのを待つ長さ（ms）。 */
const PORT_WAIT_MS = 10_000;
/** SIGTERM の後、居なくなるのを待つ長さ（ms）。過ぎたら SIGKILL。 */
const STOP_WAIT_MS = 5_000;
/** 待つ間に見直す間（ms）。 */
const POLL_MS = 200;
/** 前で動かす時の既定の長さ（秒）。 */
export const RUN_TIMEOUT_SECONDS = 60;
/** 裏で起こした Chrome を、時計が止めるまでの既定の長さ（分。共通の DevOps の値。t-qsn6）。 */
export const START_MINUTES = 10;
/** start の --minutes の上限（分）。これより長く残った物は、見回りが知らせる（chrome-patrol.ts の CHROME_LONG_MS）。 */
export const START_MINUTES_MAX = 120;

/** Chrome の process を起こす・見る・止める口（試験で替える）。 */
export interface ChromeOps {
  /** 裏で起こし、pid を返す。標準出力・標準エラーは log の file へ。 */
  spawnDetached(exe: string, args: string[], log: string): number
  /** 前で動かし、終わるか timeoutMs を過ぎるまで待つ。過ぎたら止めて timedOut。 */
  run(exe: string, args: string[], timeoutMs: number): { status: number, stdout: string, stderr: string, timedOut: boolean }
  /**
   * 軽い割り当ての内の撮り（local-5）: process group で起こし、everyMs おきに check を呼び、訳が返るか timeoutMs を越えれば group ごと止める
   * （heavy-group.ts の runInGroup。stopped に訳、stuck に止めきれなかった process）。無ければ run で撮る（見張らない。試験の替えの口）。
   */
  runWatched?(exe: string, args: string[], timeoutMs: number, control: { everyMs: number, check: () => string | undefined, done?: AbortSignal }): Promise<{ status: number, stdout: string, stderr: string, stopped?: string, stuck: StuckProc[] }>
  /** CDP の browser の道（`ws://127.0.0.1:<口>/devtools/browser/<id>`）に繋ぐ（roster chrome shot。無ければ本物の WebSocket。試験の替えの口）。 */
  cdp?(url: string): Promise<Cdp>
  /** pid の process の command line。居なければ undefined。 */
  commandLine(pid: number): string | undefined
  /** profile を使う process（command line に profile の path があり、その後ろが /・空白・終わり）の pid（自分は除く）。 */
  pidsUsing(profile: string): number[]
  /** file が在るか。 */
  exists(path: string): boolean
  /** 合図を送る。もう居なくても誤りにしない。 */
  signal(pid: number, sig: 'SIGTERM' | 'SIGKILL'): void
  /** seconds 秒の後に command を打つ時計を、裏で起こし（start の時限。待たない）、pid を返す。出力と誤りは log へ足す。 */
  timer(seconds: number, command: string[], options: { cwd: string, env: NodeJS.ProcessEnv, log: string }): number | undefined
  /** 時計を止める（command line に marker がある時だけ。時計の process group ごと）。 */
  stopTimer(pid: number, marker: string): void
  /** 撮りの数え（共有の口を開く撮りを、短い物の 30 分の数と load に入れる。t-mjns）。無ければ数えない（試験の替えの口）。 */
  shot?: ShotDeps
}

/** 正規表現の特別な字を逃がす（pgrep -f に字のまま当てるため）。 */
const escapeRegExp = (s: string): string => s.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * command line が profile を使っているか。path の前が頭・空白・=、後ろが /・空白・終わりの時だけ当てる。
 * `/tmp/p` で `/tmp/p2`（review-3 の指摘 3）にも `/x/tmp/p`（review-4 の提案 1）にも当てず、`--database=<profile>/Crashpad` の形には当たる。
 */
export const usesProfile = (line: string, profile: string): boolean => new RegExp(`(?:^|[ =])${escapeRegExp(profile)}(?:/| |$)`).test(line);

/** 本物の口。 */
export const realChromeOps: ChromeOps = {
  spawnDetached(exe, args, log) {
    const fd = openSync(log, 'a');
    try {
      const child = spawn(exe, args, { detached: true, stdio: ['ignore', fd, fd] });
      // 起こせなかった誤り（ENOENT など）は後で知らせとして来る。受け手が無いと node ごと落ちるので受ける（pid が無いので下で断る）。
      child.on('error', () => undefined);
      child.unref();
      if (child.pid === undefined) throw new TpmError(`Chrome を起こせません: ${exe}`);
      return child.pid;
    }
    finally {
      closeSync(fd);
    }
  },
  run(exe, args, timeoutMs) {
    const r = spawnSync(exe, args, { encoding: 'utf8', timeout: timeoutMs, killSignal: 'SIGTERM', maxBuffer: 64 * 1024 * 1024 });
    const code = r.error !== undefined && 'code' in r.error ? String(r.error.code) : undefined;
    if (r.error !== undefined && code !== 'ETIMEDOUT') return { status: 127, stdout: '', stderr: r.error.message, timedOut: false };
    const timedOut = code === 'ETIMEDOUT' || (r.status === null && r.signal === 'SIGTERM');
    return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', timedOut };
  },
  runWatched(exe, args, timeoutMs, control) {
    // process group で起こし、出力を集めながら見張る（Chrome の helper ごと止め、残りを返す。heavy run と同じ止め方。review-6 の 2）。
    return runInGroup([exe, ...args], process.env, { limitMs: timeoutMs, everyMs: control.everyMs, check: control.check, ...(control.done === undefined ? {} : { done: control.done }) }, realGroupOps(pid => realProcs.startedAt(pid)), { capture: true })
      .then(r => ({ status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', ...(r.stopped === undefined ? {} : { stopped: r.stopped }), stuck: r.stuck }));
  },
  commandLine(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return undefined;
    try {
      const out = execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim();
      return out === '' ? undefined : out;
    }
    catch {
      return undefined;
    }
  },
  pidsUsing(profile) {
    try {
      const out = execFileSync('pgrep', ['-f', '--', `(^|[ =])${escapeRegExp(profile)}(/| |$)`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 });
      return out.split('\n').map(Number).filter(pid => Number.isInteger(pid) && pid > 0 && pid !== process.pid);
    }
    catch {
      return [];
    }
  },
  exists: path => existsSync(path),
  signal(pid, sig) {
    try {
      process.kill(pid, sig);
    }
    catch {
      // もう居ない。
    }
  },
  timer(seconds, command, options) {
    // sh の sleep で待ち、時が来たら命令に替わる（node を待たせない）。detached で、起こした命令と居場所が閉じても残る。
    // 出力と誤りは log へ足す（黙って止め損ねない。review-3 の指摘 1）。
    const fd = openSync(options.log, 'a');
    try {
      const child = spawn('/bin/sh', ['-c', 'sleep "$0"; exec "$@"', String(seconds), ...command], { detached: true, stdio: ['ignore', fd, fd], cwd: options.cwd, env: options.env });
      child.on('error', () => undefined);
      child.unref();
      return child.pid;
    }
    finally {
      closeSync(fd);
    }
  },
  stopTimer(pid, marker) {
    if (!(realChromeOps.commandLine(pid) ?? '').includes(marker)) return;
    try {
      // sh と、その sleep を一緒に止める（detached なので、時計の pid が group の番号）。
      process.kill(-pid, 'SIGTERM');
    }
    catch {
      // もう居ない。
    }
  },
  cdp: openCdp,
  shot: { load: () => loadavg()[0] ?? 0, procs: { self: process.pid, startedAt: pid => realProcs.startedAt(pid), list: () => realProcs.list(), group: groupMembers }, ports: realShotPorts, gpu: readGpu, chromes: (ctx, except) => startedChromeLines(ctx, realChromeOps, except) },
};

/** 起こした行・止めた行。 */
export type ChromeRecord =
  | { event: 'start', at: string, pid: number, key: string | undefined, exe: string, profile: string, ownProfile: boolean, log: string, port: number, until?: string, timer?: number }
  | { event: 'stop', at: string, pid: number, profile: string };

/** 起こした行。 */
export type StartRecord = Extract<ChromeRecord, { event: 'start' }>;

/** run・start の求め。 */
export interface ChromeOptions {
  bin?: string
  headed?: boolean
  profile?: string
  port?: number
  timeout?: number
  /** start の時限（分）。過ぎたら時計が止める。 */
  minutes?: number
}

/**
 * 撮りを数える前の確かめ（Chrome の在り処と、使わせない旗）。数えてから断ると、打ち違えでも 30 分の数を使うため（review-7 の指摘 3）。
 * prepare も同じ物を見る（ここは数えの前に、folder を作らずに見るだけ）。
 */
export function precheck(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps, port?: number): void {
  const exe = resolveChrome(options.bin, ctx.env);
  if (!ops.exists(exe)) throw new TpmError(`Chrome がありません: ${exe}（--bin か $ROSTER_CHROME で在り処を渡す）`);
  checkChromeArgs({ args, ...(options.headed === true ? { headed: true } : {}), ...(port === undefined ? {} : { port }), profile: options.profile === undefined ? tmpdir() : resolve(options.profile) });
}

/** 起こす前の支度: Chrome を選んで在るかを見る・使わせない旗を見る・profile を決める（渡されなければ一時の folder を作り、roster が片付ける）。 */
export function prepare(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps, port?: number, prefix?: string): { exe: string, profile: string, own: boolean, full: string[] } {
  const exe = resolveChrome(options.bin, ctx.env);
  if (!ops.exists(exe)) throw new TpmError(`Chrome がありません: ${exe}（--bin か $ROSTER_CHROME で在り処を渡す）`);
  const launch = { args, ...(options.headed === true ? { headed: true } : {}), ...(port === undefined ? {} : { port }) };
  if (options.profile !== undefined) {
    const profile = resolve(options.profile);
    // 動いている Chrome と同じ profile で起こすと、新しい Chrome は前の Chrome に渡して直ぐ終わり、後の片付けが前の Chrome を止める（review-3 の指摘 3）。
    if (ops.pidsUsing(profile).length > 0) throw new TpmError(`--profile ${profile} は、動いている process が使っています（roster chrome list・pgrep -fl で見る）。別の folder を渡してください`);
    return { exe, profile, own: false, full: chromeArgs({ ...launch, profile }) };
  }
  // 旗は、一時の folder を作る前に見る（断った時に folder を残さない。review-3 の指摘 5）。
  checkChromeArgs({ ...launch, profile: tmpdir() });
  const key = (keyOf(ctx.env) ?? 'x').replaceAll(/[^A-Za-z0-9.-]/g, '-');
  const profile = mkdtempSync(join(tmpdir(), prefix ?? `roster-chrome-${key}-`));
  return { exe, profile, own: true, full: chromeArgs({ ...launch, profile }) };
}

/** 待つ（ctx.sleep で。試験は待たない）。 */
export async function waitUntil(ctx: Context, ms: number, done: () => boolean): Promise<boolean> {
  for (let waited = 0; ; waited += POLL_MS) {
    if (done()) return true;
    if (waited >= ms) return false;
    await ctx.sleep(POLL_MS);
  }
}

/**
 * 親が居なくなった後に、profile を command line に持つ残り（Renderer・GPU の helper・chrome_crashpad_handler）を pid で止め、
 * roster の作った profile を消す（親が居るうちに消すと、Chrome が書き戻して folder が残る）。
 */
export async function tidyUp(ctx: Context, ops: ChromeOps, profile: string, own: boolean): Promise<void> {
  const using = (pid: number): boolean => usesProfile(ops.commandLine(pid) ?? '', profile);
  const rest = ops.pidsUsing(profile);
  for (const pid of rest) ops.signal(pid, 'SIGTERM');
  if (!await waitUntil(ctx, STOP_WAIT_MS, () => !rest.some(using))) {
    for (const pid of rest) if (using(pid)) ops.signal(pid, 'SIGKILL');
  }
  if (own) {
    rmSync(profile, { recursive: true, force: true });
    rmSync(`${profile}.log`, { force: true });
  }
}

/** roster chrome run: 前で動かし、終わるまで待つ（撮り・--dump-dom）。Chrome の出力と終了コードを返す。 */
export async function chromeRun(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps = realChromeOps): Promise<{ status: number, stdout: string, stderr: string }> {
  if (ops.shot !== undefined) precheck(ctx, args, options, ops);
  const shot = ops.shot === undefined ? undefined : await beginShot(ctx, 'roster chrome run', args, ops.shot);
  let status = 1;
  let kept: Pick<RunEnd, 'stopped' | 'stuck'> = {};
  let peak: { load: number, gpu?: number } | undefined;
  // 撮りの始めの行の写しを送り、撮っている間は心拍を送る（写しの印が在る時だけ。AI-130 の段 6）。
  const stopBeat = shot === undefined ? (): void => undefined : beating(shot.dir, shot.id, mirrorSend(url => ctx.clients.resourceScheduler(url)), undefined, ctx.now, { beat: beatSend(url => ctx.clients.resourceScheduler(url)), idle: () => false });
  try {
    // サービスの道の間は、軽い割り当ての見張りが読む割り当ての控えを、撮る前に 1 度だけ読み直す（3 秒で切る）。
    if (shot?.light !== undefined) {
      const stale = await rereadPermits(shot.dir, url => ctx.clients.resourceScheduler(url), ctx.now);
      if (stale !== undefined) process.stderr.write(`roster chrome: ${stale}\n`);
    }
    // 見張る回（軽い・名指しの割り当ての内）は、見張りで読んだ load と GPU の最大を終わりの行に残す（始まりの load を含む。local-102）。
    if (shot?.light !== undefined) peak = { load: shot.load };
    const r = await runChrome(ctx, args, options, ops, shot?.light === undefined || ops.shot === undefined ? undefined : { slot: shot.light, dir: shot.dir, load: ops.shot.load, gpu: ops.shot.gpu, peak });
    status = r.status;
    kept = { ...(r.stopped === undefined ? {} : { stopped: r.stopped }), ...(r.stuck === undefined ? {} : { stuck: r.stuck }) };
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  finally {
    stopBeat();
    if (shot !== undefined && peak !== undefined) await beatLoadOnce(shot.dir, shot.id, beatSend(url => ctx.clients.resourceScheduler(url)), peak.load).catch(() => undefined);
    const maxima = peak === undefined ? {} : { loadMax: Number(peak.load.toFixed(2)), ...(peak.gpu === undefined ? {} : { gpuMax: peak.gpu }) };
    // 止めた訳と止めきれなかった process を終わりの行に残す（残りが居る間、次の撮りはこの撮りを流れている回に数えて待つ。review-6 の 2）。
    const note = shot === undefined ? undefined : await endShot(ctx, shot, status, { ...kept, ...maxima }, ops.shot?.gpu);
    if (note !== undefined) process.stderr.write(`${note}\n`);
  }
}

/** 軽い割り当ての内の撮りの見張りの間（ms。heavy run と同じ）。 */
export const LIGHT_SHOT_WATCH_MS = 10_000;

/** chromeRun の中身（撮りの数えの内側）。light は軽い割り当ての内の撮り（1 回 LIGHT_RUN_SECONDS 秒まで・後の枠なら load 40 で止める。local-5）。 */
async function runChrome(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps, light?: { slot: Permit, dir: string, load: () => number, gpu?: () => number | undefined, peak?: { load: number, gpu?: number } }): Promise<{ status: number, stdout: string, stderr: string, stopped?: string, stuck?: StuckProc[] }> {
  const { exe, profile, own, full } = prepare(ctx, args, options, ops);
  try {
    const asked = options.timeout ?? RUN_TIMEOUT_SECONDS;
    const seconds = light === undefined ? asked : Math.min(asked, LIGHT_RUN_SECONDS);
    if (light !== undefined && ops.runWatched !== undefined) {
      let stop: { load: number, partner: Permit } | undefined;
      const r = await ops.runWatched(exe, full, seconds * 1000, { everyMs: LIGHT_SHOT_WATCH_MS, check: () => {
        if (light.peak !== undefined) {
          light.peak.load = Math.max(light.peak.load, light.load());
          const gpu = light.gpu?.();
          if (gpu !== undefined) light.peak.gpu = Math.max(light.peak.gpu ?? 0, gpu);
        }
        stop = lightStop(recordsOf(light.dir).host.readPermits().permits, light.slot, ctx.now(), light.load, holdOf(light.dir, ctx.now, { ...ctx.procs, group: groupMembers }));
        return stop === undefined ? undefined : `load ${stop.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越えた（後から始まった軽い割り当て）`;
      } });
      const kept = { ...(r.stopped === undefined ? {} : { stopped: r.stopped }), ...(r.stuck.length === 0 ? {} : { stuck: r.stuck }) };
      const left = r.stuck.length === 0 ? '' : `roster chrome: 止めきれない process が残っています（${stuckText(r.stuck)}）。居る間は撮りが流れていると数えます。${stuckGuide(r.stuck)}\n`;
      if (r.stopped !== undefined && stop !== undefined) {
        const what = `止めた: roster chrome run（軽い割り当てが重なる間に load ${stop.load.toFixed(2)} が ${LIGHT_STOP_LOAD} を越え、後から始まった割り当てなので止めた。重なる割り当て: ${stop.partner.key} の ${stop.partner.from} から）。受けた割り当ての始まり: ${light.slot.from}`;
        return { status: 1, stdout: r.stdout, stderr: `${r.stderr}roster chrome: ${r.stopped}ので止めました。知らせてください: roster ask devops --what ${shellQuote(what)} --why "軽い割り当ての止め（protocol.md の「roster を動かす環境の負荷」）"\n${left}`, ...kept };
      }
      if (r.stopped !== undefined) return { status: 1, stdout: r.stdout, stderr: `${r.stderr}roster chrome: ${r.stopped}ので止めました（軽い割り当ての内は 1 回 ${LIGHT_RUN_SECONDS} 秒まで）\n${left}`, ...kept };
      return { status: r.stuck.length === 0 ? r.status : 1, stdout: r.stdout, stderr: `${r.stderr}${left}`, ...kept };
    }
    const r = ops.run(exe, full, seconds * 1000);
    if (r.timedOut) return { status: 1, stdout: r.stdout, stderr: `${r.stderr}roster chrome: ${seconds} 秒を過ぎたので止めました（${light === undefined ? '--timeout で替える' : `軽い割り当ての内は 1 回 ${LIGHT_RUN_SECONDS} 秒まで`}）\n` };
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  }
  finally {
    await tidyUp(ctx, ops, profile, own);
  }
}

/** 時計の出力と誤りを足す log（state の中）。 */
export const EXPIRE_LOG = 'chrome-expire.log';

/** 時計の command line の印（止める前に照らす）。 */
const timerMarker = (r: Pick<StartRecord, 'pid' | 'at'>): string => `chrome expire ${String(r.pid)} ${r.at}`;

/** 記録を読む。 */
export const records = (ctx: Pick<Context, 'state'>): ChromeRecord[] => ctx.state.lines<ChromeRecord>(CHROME_RECORD);

/**
 * 「まだ動いている」の判じ（list・stop・pid の使い回しの検査は、全てこれを使う）:
 * 止めた行が無く、pid が居て、その command line に、起こした時の profile がある。
 */
export function aliveStarts(all: ChromeRecord[], ops: ChromeOps): StartRecord[] {
  const stopped = new Set(all.filter(r => r.event === 'stop').map(r => `${r.pid} ${r.profile}`));
  return all.filter((r): r is StartRecord => r.event === 'start')
    .filter(r => !stopped.has(`${r.pid} ${r.profile}`))
    .filter(r => usesProfile(ops.commandLine(r.pid) ?? '', r.profile));
}

/**
 * host の全ての組織の記録を読む（組織ごとの状態の folder は、撮りと heavy run の記録・割り当ての folder（permitsDir）の下に並ぶ）。
 * 読めない folder・行は飛ばす（数えの漏れより、ほかの組織の壊れた記録で撮りが止まる方を避ける）。
 */
function hostRecords(ctx: Pick<Context, 'state'>): ChromeRecord[] {
  const root = dirname(ctx.state.dir);
  let names: string[];
  try {
    names = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  }
  catch {
    return records(ctx);
  }
  return names.flatMap((name) => {
    const file = join(root, name, CHROME_RECORD);
    if (!existsSync(file)) return [];
    try {
      return readFileSync(file, 'utf8').split('\n').filter(l => l !== '').flatMap((l) => {
        try {
          return [JSON.parse(l) as ChromeRecord];
        }
        catch {
          return [];
        }
      });
    }
    catch {
      return [];
    }
  });
}

/**
 * roster chrome start で起こして、まだ動いている Chrome（host の全ての組織・全ての Key の物。except の Key の物は除く）の字（1 つ 1 行）。
 * 撮りと playwright の heavy run が、起こす前に Chrome 1 つに数える（裏の Chrome は流れている回の記録に出ず、サービスも知らないので、host で見る）。
 */
export function startedChromeLines(ctx: Pick<Context, 'state'>, ops: ChromeOps, except?: string): string[] {
  return aliveStarts(hostRecords(ctx), ops).filter(r => except === undefined || r.key !== except).map(r => `pid ${r.pid}（${r.key ?? '-'}・${r.at.slice(0, 19)}Z に起こした${r.until === undefined ? '' : `・${r.until.slice(0, 19)}Z に止める`}）`);
}

/** roster chrome start: 裏で起こし、pid・CDP の URL・profile・log を出す。 */
export async function chromeStart(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps = realChromeOps): Promise<string[]> {
  const minutes = options.minutes ?? START_MINUTES;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > START_MINUTES_MAX) throw new TpmError(`--minutes は 1 から ${String(START_MINUTES_MAX)} の整数（分）: ${String(options.minutes)}`);
  // 撮りの数えは始めの行で決まる（裏で動く Chrome の長さは測らない）。
  if (ops.shot !== undefined) {
    const written = flagValue(normalizeChromeArgs(args), '--remote-debugging-port');
    precheck(ctx, args, options, ops, options.port ?? (written === undefined ? 0 : undefined));
  }
  const shot = ops.shot === undefined ? undefined : await beginShot(ctx, 'roster chrome start', args, ops.shot);
  // 起こせたら、すぐ終わりの行（0）を書く: roster は戻り、裏の Chrome を見張る者が居ないので、回を流れているままに残さない
  // （サービスの道では、心拍の無い回が「分からない」になり、次の撮りを待たせる。AI-130 の段 9b）。起こせなかった時は 1。
  let status = 1;
  try {
    const out = await startChrome(ctx, args, options, ops, minutes);
    status = 0;
    return out;
  }
  finally {
    const note = shot === undefined ? undefined : await endShot(ctx, shot, status, {}, ops.shot?.gpu);
    if (note !== undefined) process.stderr.write(`${note}\n`);
  }
}

/** chromeStart の中身（撮りの数えの内側）。 */
async function startChrome(ctx: Context, args: string[], options: ChromeOptions, ops: ChromeOps, minutes: number): Promise<string[]> {
  // --port が無く、メンバーが Chrome の引数に口を書いていれば、その口を使う（0 を足さない。review-3 の指摘 4）。
  const written = flagValue(normalizeChromeArgs(args), '--remote-debugging-port');
  const { exe, profile, own, full } = prepare(ctx, args, options, ops, options.port ?? (written === undefined ? 0 : undefined));
  const log = `${profile}.log`;
  const since = ctx.now().getTime();
  // log は足していくので、起こす前の大きさから後ろだけを読む（前の回の行を読まない）。
  const offset = existsSync(log) ? statSync(log).size : 0;
  let pid: number;
  try {
    // 前に落ちた Chrome の口を読まないように、起こす前に消す（読むのも、起こした時刻より新しい物だけ）。
    rmSync(join(profile, DEVTOOLS_PORT_FILE), { force: true });
    pid = ops.spawnDetached(exe, full, log);
  }
  catch (e) {
    if (own) {
      rmSync(profile, { recursive: true, force: true });
      // spawnDetached が開いた log も消す（review-4 の提案 2）。
      rmSync(log, { force: true });
    }
    throw e;
  }
  let port: number | undefined;
  const up = await waitUntil(ctx, PORT_WAIT_MS, () => {
    // 口 0 なら DevToolsActivePort、口を決めたなら log の「DevTools listening on」で知る（Chrome は口を決めると file を書かない）。
    port = readDevToolsPort(profile, since) ?? readListeningPort(log, offset);
    return port !== undefined || ops.commandLine(pid) === undefined;
  });
  if (!up || port === undefined) {
    ops.signal(pid, 'SIGTERM');
    await waitUntil(ctx, STOP_WAIT_MS, () => ops.commandLine(pid) === undefined);
    const tail = existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n').slice(-5) : [];
    await tidyUp(ctx, ops, profile, own);
    throw new TpmError([`Chrome（pid ${pid}）が CDP の口を開きませんでした（10 秒）。止めて片付けました。log の終わり:`, ...tail.map(l => `  ${l}`)].join('\n'));
  }
  const at = new Date(since).toISOString();
  const until = new Date(since + minutes * 60_000).toISOString();
  // 時限の時計（t-qsn6・台帳 #2723）。roster は絶対の path で打ち、同じ状態の folder を読むよう ROSTER_STATE を渡し、
  // 消えうる worktree でなく state の folder で打つ（review-3 の指摘 1）。
  const timer = ops.timer(minutes * 60, [join(ctx.root, 'cli', 'bin', 'roster'), 'chrome', 'expire', String(pid), at], { cwd: ctx.state.dir, env: { ...ctx.env, ROSTER_STATE: ctx.state.dir }, log: join(ctx.state.dir, EXPIRE_LOG) });
  ctx.state.append(CHROME_RECORD, { event: 'start', at, pid, key: keyOf(ctx.env), exe, profile, ownProfile: own, log, port, until, ...(timer === undefined ? {} : { timer }) } satisfies ChromeRecord);
  return [
    `起こした: pid ${pid}（${exe}）`,
    `CDP: http://127.0.0.1:${port}`,
    `profile: ${profile}`,
    `log: ${log}`,
    `止める: roster chrome stop ${pid}（使い終えたら止める。止めなくても ${until} に roster が止める。長く使うなら起こす時に --minutes <分>。${String(START_MINUTES_MAX)} まで）`,
  ];
}

/** roster chrome list: 自分の Key が start で起こし、まだ動いている物（Key が無ければ、全て）。 */
export function chromeList(ctx: Context, ops: ChromeOps = realChromeOps): string[] {
  const key = keyOf(ctx.env);
  const alive = aliveStarts(records(ctx), ops).filter(r => key === undefined || r.key === key);
  if (alive.length === 0) return ['動いている Chrome は無い'];
  return alive.map(r => `pid ${r.pid}  CDP http://127.0.0.1:${r.port}  ${r.at}${r.until === undefined ? '（時限無し。前のバージョンで起こした物）' : `（${r.until} に止める）`}  profile ${r.profile}${key === undefined ? `  Key ${r.key ?? '-'}` : ''}`);
}

/**
 * roster chrome stop: start で起こし、まだ動いている物だけを止める。
 * SIGTERM を送り、5 秒で居なくならなければ SIGKILL。親が居なくなってから、残りの子を pid で止め、roster の作った profile を消す。
 */
export async function chromeStop(ctx: Context, pids: number[], ops: ChromeOps = realChromeOps): Promise<string[]> {
  const alive = aliveStarts(records(ctx), ops);
  const targets = pids.map((pid) => {
    const r = alive.findLast(a => a.pid === pid);
    if (r === undefined) throw new TpmError(`pid ${pid} は、roster chrome start で起こして動いている Chrome ではありません（roster chrome list で見る）。ほかの process は、pgrep -fl '<型>' で pid と command line を見てから kill <pid> で止めてください`);
    return r;
  });
  const lines: string[] = [];
  for (const r of targets) lines.push(await stopStarted(ctx, r, ops));
  return lines;
}

/**
 * profile を使う Chrome の本体（roots）を止め、残りを片付ける: 本体に SIGTERM、5 秒で居なくならなければ SIGKILL。
 * 本体は、command line がまだ profile を使っている時だけ合図する（pid の使い回しで別の process を止めない）。
 * 本体が居なくなってから、profile を command line に持つ残りを tidyUp で止め、own なら profile を消す。
 */
export async function stopProfile(ctx: Context, ops: ChromeOps, roots: number[], profile: string, own: boolean): Promise<void> {
  const using = (pid: number): boolean => usesProfile(ops.commandLine(pid) ?? '', profile);
  const live = roots.filter(using);
  for (const pid of live) ops.signal(pid, 'SIGTERM');
  if (!await waitUntil(ctx, STOP_WAIT_MS, () => !live.some(using))) {
    for (const pid of live) if (using(pid)) ops.signal(pid, 'SIGKILL');
    await waitUntil(ctx, STOP_WAIT_MS, () => !live.some(using));
  }
  await tidyUp(ctx, ops, profile, own);
}

/**
 * start で起こした 1 つを止める（stop・roster close・見回りが使う）: SIGTERM を送り、5 秒で居なくならなければ SIGKILL。
 * 親が居なくなってから、残りの子を pid で止め、roster の作った profile を消し、止めた行を記録する。出す行を返す。
 */
export async function stopStarted(ctx: Context, r: StartRecord, ops: ChromeOps = realChromeOps, options: { byTimer?: boolean } = {}): Promise<string> {
  await stopProfile(ctx, ops, [r.pid], r.profile, r.ownProfile);
  // 時限の時計も止める（時限まで sleep のまま残さない。review-3 の提案 3）。時計の expire から呼ばれた時は止めない（自分の group を止めてしまう）。
  if (r.timer !== undefined && options.byTimer !== true) ops.stopTimer(r.timer, timerMarker(r));
  ctx.state.append(CHROME_RECORD, { event: 'stop', at: ctx.now().toISOString(), pid: r.pid, profile: r.profile } satisfies ChromeRecord);
  return `止めた: pid ${r.pid}${r.ownProfile ? `（profile ${r.profile} を消した）` : ''}`;
}

/**
 * roster chrome expire（help に出さない内の命令。start の時計が打つ）: pid と起こした時刻が記録と合い、まだ動いている物だけを止める。
 * もう止めた・pid が使い回された物は何もしない。出す行を返す（時計の出力は捨てる）。
 */
export async function chromeExpire(ctx: Context, pid: number, at: string, ops: ChromeOps = realChromeOps): Promise<string[]> {
  const r = aliveStarts(records(ctx), ops).findLast(a => a.pid === pid && a.at === at);
  return r === undefined ? [] : [`時限で${await stopStarted(ctx, r, ops, { byTimer: true })}`];
}

/**
 * Key が start で起こし、まだ動いている Chrome を全て止める（roster close がメンバーを閉じる時。t-qsn6）。
 * 止められなかった物も行に出し、誤りにしない（閉じるのを止めない）。出す行を返す（無ければ空）。
 */
export async function stopChromesOf(ctx: Context, key: string, ops: ChromeOps = realChromeOps): Promise<string[]> {
  let mine: StartRecord[];
  try {
    mine = aliveStarts(records(ctx), ops).filter(a => a.key === key);
  }
  catch (e) {
    // 記録が読めなくても閉じるのは止めない（半分閉じた形で落ちない。review-5）。
    return [`Chrome の記録（${CHROME_RECORD}）を読めず、${key} の Chrome を見なかった: ${e instanceof Error ? e.message : String(e)}（roster chrome list で見る）`];
  }
  const lines: string[] = [];
  for (const r of mine) {
    try {
      lines.push(`Chrome を${await stopStarted(ctx, r, ops)}（${key} が roster chrome start で起こした物）`);
    }
    catch (e) {
      lines.push(`Chrome（pid ${r.pid}・${key} が起こした物）を止められなかった: ${e instanceof Error ? e.message : String(e)}（roster chrome list・roster chrome stop ${r.pid}）`);
    }
  }
  return lines;
}
