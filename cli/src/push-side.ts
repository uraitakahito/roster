// roster push の横の列（local-28）: 設定で `"lane": "side"` と書いた軽い確かめを、主の列（試験など）と同じ時に流す。
// roster push は同期で動く（確かめは spawnSync、待ちは同期の眠り）ので、横の列は子の process 1 つ（push-side-run.ts）にまとめ、
// 新しい process group で起こす。子は確かめを順に流し、1 つ終わるたびに結果を file（SIDE_FILE）に置く。親は主の列が終わった後、
// その file と子の生き死にを同期の眠りで見回す。止める時は group ごと止める（孫の tsc・eslint・astro build を残さない）。
// この file は子も読むので、node の組み込みのほかは import しない（子を軽く起こすため）。
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 確かめ 1 つの時間の限りの既定（秒）。 */
export const CHECK_TIMEOUT_SECONDS = 600;
/** 時間切れの終了コード（timeout(1) に合わせる）。 */
export const TIMED_OUT = 124;

/** 確かめを流し始める時の 1 分の load の線。これ以上なら、横を起こさずに順に流す（並べて 40（ほかの push が待ち始める線）を越えないため）。 */
export const SIDE_LOAD_LIMIT = 20;

/**
 * 子が結果を置く file の名（push の log の folder の中）。
 * 拡張子は .jsonc（状態の folder の 1 件 1 ファイルの形に揃える）。AI-142 までは、どの roster の命令も起きる時に状態の folder の *.json を
 * *.jsonc へ名替えしたので、.json で置くと、流している間にほかのメンバーの命令が名を替え、親が結果を読めなくなった。
 */
export const SIDE_FILE = 'side.jsonc';
/** 親が子に渡す仕事の file の名。 */
export const SIDE_SPEC = 'side-spec.jsonc';
/** 子自身の出力（起こせない・落ちた時の跡）の file の名。 */
export const SIDE_LOG = 'side.log';

/** 止める時に、SIGTERM の後 SIGKILL まで待つ長さ（ミリ秒）。 */
export const STOP_GRACE_MS = 10_000;
/** 親が子を見回す間（ミリ秒）。 */
const POLL_MS = 200;
/** 子の生き死にを見る間（見回しの回数。ps を起こすので、file より粗く見る）。 */
const ALIVE_EVERY = 5;
/** 横の列の全体の限りに足す余り（秒。子の起き上がりと file の置きの分）。 */
const SLACK_SECONDS = 30;

/** 横の列で流す確かめ 1 つ（PushCheck の、流すのに要る欄）。 */
export interface SideCheck {
  name: string
  run: string[]
  dir?: string
  env?: Record<string, string>
  timeoutSeconds?: number
}

/** 親が子に渡す仕事。 */
export interface SideSpec {
  root: string
  logDir: string
  checks: SideCheck[]
}

/** 確かめ 1 つの結果（push.ts の CheckResult と同じ形）。 */
export interface SideResult {
  name: string
  code: number
  seconds: number
  log: string
  timedOut?: true
}

/** 子が置く file の中身。 */
export interface SideState {
  pid: number
  results: SideResult[]
  /** 子が流している間に見た、1 分の load の最大。 */
  loadMax: number
  /** 全て流し終えた。 */
  done: boolean
}

/** 横の列の結果。results は spec の checks の順。wait の結果は全て揃う（流せなかった物は落ちた物として入る）。stop の結果は終わっていた分だけ。 */
export interface SideOutcome {
  results: SideResult[]
  loadMax?: number
  /** 途中で止めた・子が居なくなった時の訳（無ければ、全て流し終えた）。 */
  cut?: string
}

/** 起こした横の列。 */
export interface SideRun {
  /** 全て終わるまで待つ（全体の限りを過ぎたら止める）。 */
  wait: () => SideOutcome
  /** 今すぐ group ごと止め、終わっていた分だけを返す。 */
  stop: (why: string) => SideOutcome
  /** 今までに終わった確かめに、落ちた物が在るか（主の列の待ちが、もう push しないと知るため）。 */
  failed: () => boolean
}

/** log に書く行: dir が木に無い（主の列の runCheck と、横の列の子が同じ字を書く）。 */
export const missingDirLine = (dir: string | undefined): string => `dir（${dir ?? '.'}）が、この木に無い（一覧の dir と木の folder が合っていない）\n`;
/** log に書く行: 時間切れで止めた。 */
export const timeoutLine = (limit: number): string => `\n時間切れ: ${limit} 秒を過ぎたので止めた（設定の timeoutSeconds で替えられる）\n`;
/** log に書く行: 命令を起こせなかった。 */
export const spawnErrorLine = (message: string): string => `起こせなかった: ${message}\n`;

/** 起こし方と待ち方の、替えられる所（試験が替える）。 */
export interface SideDeps {
  /** 同期の眠り。 */
  sleep: (ms: number) => void
  /** 今の時刻（全体の限りを数える）。 */
  now: () => Date
}

/** process が生きているか（zombie は死んだと見る。親は同期で動くので、終わった子は zombie のまま残る）。 */
function alive(pid: number): boolean {
  const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  const stat = (r.stdout ?? '').trim();
  return r.status === 0 && stat !== '' && !stat.startsWith('Z');
}

/** group に、まだ生きている process が居るか。ps を読めなければ、居ると見る（止める方へ倒す）。 */
function groupAlive(pgid: number): boolean {
  const r = spawnSync('ps', ['-A', '-o', 'pgid=,stat='], { encoding: 'utf8' });
  if (r.status !== 0) return true;
  return (r.stdout ?? '').split('\n').some((line) => {
    const [g, stat] = line.trim().split(/\s+/);
    return Number(g) === pgid && stat !== undefined && !stat.startsWith('Z');
  });
}

/** group に合図を送る（もう居なければ何もしない）。 */
function signalGroup(pgid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pgid, signal);
  }
  catch {
    // もう居ない。
  }
}

function readState(file: string): SideState | undefined {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as SideState;
    return Array.isArray(raw.results) ? raw : undefined;
  }
  catch {
    return undefined;
  }
}

/** 子の script の path。 */
const RUNNER = fileURLToPath(new URL('./push-side-run.ts', import.meta.url));

/**
 * 横の列を起こす。起こせなければ、訳を返す（呼んだ側が、順に流す道に戻す）。
 * 子は新しい process group の頭になる（detached）。親が止められた時は、子が自分で気づいて group ごと止まる（push-side-run.ts）。
 */
export function startSide(spec: SideSpec, deps: SideDeps): SideRun | { error: string } {
  const file = join(spec.logDir, SIDE_FILE);
  let pid: number | undefined;
  try {
    writeFileSync(join(spec.logDir, SIDE_SPEC), JSON.stringify(spec));
    const fd = openSync(join(spec.logDir, SIDE_LOG), 'w');
    try {
      const child = spawn(process.execPath, [RUNNER, join(spec.logDir, SIDE_SPEC)], { detached: true, stdio: ['ignore', fd, fd] });
      // 親は同期で動き続けるので、起こせなかった時の event は受けられない（pid が無いことで見る）。後で投げられないように、受け口だけ置く。
      child.on('error', () => undefined);
      child.unref();
      pid = child.pid;
    }
    finally {
      closeSync(fd);
    }
  }
  catch (e) {
    return { error: (e as Error).message };
  }
  if (pid === undefined) return { error: '横の列の子を起こせなかった' };
  const group = pid;
  const started = deps.now().getTime();
  const limitMs = (spec.checks.reduce((sum, c) => sum + (c.timeoutSeconds ?? CHECK_TIMEOUT_SECONDS), 0) + SLACK_SECONDS) * 1000;

  /** 終わっていた分に、流せなかった物を「落ちた」として足し、spec の順に揃える。 */
  const outcome = (state: SideState | undefined, cut?: string): SideOutcome => {
    const done = new Map((state?.results ?? []).map(r => [r.name, r]));
    const results = spec.checks.map((c): SideResult => {
      const r = done.get(c.name);
      if (r !== undefined) return r;
      const log = join(spec.logDir, `${c.name}.log`);
      try {
        appendFileSync(log, `\n横の列で流しきれなかった: ${cut ?? '横の列の子が、結果を置かずに居なくなった'}\n`);
      }
      catch {
        // log に書けなくても、結果は返す。
      }
      return { name: c.name, code: 127, seconds: 0, log };
    });
    return { results, ...(state === undefined ? {} : { loadMax: state.loadMax }), ...(cut === undefined ? {} : { cut }) };
  };

  /** group ごと止める: SIGTERM、STOP_GRACE_MS の内に居なくならなければ SIGKILL。 */
  const stopGroup = (): void => {
    signalGroup(group, 'SIGTERM');
    for (let waited = 0; waited < STOP_GRACE_MS && groupAlive(group); waited += POLL_MS) deps.sleep(POLL_MS);
    signalGroup(group, 'SIGKILL');
  };

  return {
    wait: () => {
      for (let polls = 0; ; polls++) {
        const state = readState(file);
        if (state?.done === true) {
          // 時間切れで止めた確かめの孫が残っていれば、group ごと片付ける。
          if (state.results.some(r => r.timedOut === true)) signalGroup(group, 'SIGKILL');
          return outcome(state);
        }
        if (deps.now().getTime() - started >= limitMs) {
          stopGroup();
          return outcome(readState(file), `横の列の全体の限り（${limitMs / 1000} 秒）を過ぎたので止めた`);
        }
        if (polls % ALIVE_EVERY === ALIVE_EVERY - 1 && !alive(group)) {
          // 居なくなる直前に置いた結果を読み落とさない。
          const last = readState(file);
          if (last?.done === true) return outcome(last);
          signalGroup(group, 'SIGKILL');
          return outcome(last, '横の列の子が、結果を置かずに居なくなった（跡は同じ folder の side.log）');
        }
        deps.sleep(POLL_MS);
      }
    },
    stop: (why) => {
      stopGroup();
      // 止めた時は、終わっていた分だけを返す（流していない物を「落ちた」に数えない）。
      const state = readState(file);
      const done = new Map((state?.results ?? []).map(r => [r.name, r]));
      return { results: spec.checks.flatMap(c => done.get(c.name) ?? []), ...(state === undefined ? {} : { loadMax: state.loadMax }), cut: why };
    },
    failed: () => (readState(file)?.results ?? []).some(r => r.code !== 0),
  };
}
