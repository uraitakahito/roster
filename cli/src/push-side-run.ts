// roster push の横の列を流す子（local-28。親は push-side.ts の startSide）。node で直に起こされ、引数は仕事の file（SideSpec）の path 1 つ。
// 確かめを順に 1 つずつ流し、1 つ終わるたびに結果を file に置く（一時の file から名を替えて置くので、親は書きかけを読まない）。
// 親（roster push）は同期で動いて合図を受けられないので、親が居なくなったのは子が気づく: 親の pid が替わったら、自分の group ごと止まる。
// 合図の受け口は置かない（group に SIGTERM が来たら、流している確かめと一緒に既定の動きで終わる）。
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { join } from 'node:path';
import { CHECK_TIMEOUT_SECONDS, missingDirLine, SIDE_FILE, type SideCheck, type SideResult, type SideSpec, type SideState, spawnErrorLine, TIMED_OUT, timeoutLine } from './push-side.ts';

/** 親が居るか・load を見る間（ミリ秒）。 */
const WATCH_MS = 1000;

const specPath = process.argv[2];
if (specPath === undefined) {
  console.error('roster push-side-run: 仕事の file の path が要る');
  process.exit(2);
}
const spec = JSON.parse(readFileSync(specPath, 'utf8')) as SideSpec;
const file = join(spec.logDir, SIDE_FILE);
const parent = process.ppid;
const state: SideState = { pid: process.pid, results: [], loadMax: loadavg()[0] ?? 0, done: false };

function put(): void {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, file);
}

/** 確かめを 1 つ流す（主の列の runCheck と同じ形の結果と log）。 */
function runOne(check: SideCheck): Promise<SideResult> {
  const log = join(spec.logDir, `${check.name}.log`);
  const fd = openSync(log, 'w');
  const start = Date.now();
  const cwd = join(spec.root, check.dir ?? '.');
  const limit = check.timeoutSeconds ?? CHECK_TIMEOUT_SECONDS;
  const seconds = (): number => Math.round((Date.now() - start) / 1000);
  return new Promise((resolve) => {
    if (!existsSync(cwd)) {
      appendFileSync(log, missingDirLine(check.dir));
      closeSync(fd);
      resolve({ name: check.name, code: 127, seconds: 0, log });
      return;
    }
    const child = spawn(check.run[0] as string, check.run.slice(1), { cwd, env: { ...process.env, ...check.env }, stdio: ['ignore', fd, fd] });
    let timedOut = false;
    let settled = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, limit * 1000);
    const finish = (code: number, note?: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (note !== undefined) appendFileSync(log, note);
      closeSync(fd);
      resolve({ name: check.name, code, seconds: seconds(), log, ...(timedOut ? { timedOut: true as const } : {}) });
    };
    child.on('error', e => finish(127, spawnErrorLine(e.message)));
    child.on('close', code => timedOut ? finish(TIMED_OUT, timeoutLine(limit)) : finish(code ?? 1));
  });
}

const watcher = setInterval(() => {
  state.loadMax = Math.max(state.loadMax, loadavg()[0] ?? 0);
  // 親が居なくなった（止められた）: 残りを流さず、流している確かめと孫ごと止まる。
  if (process.ppid !== parent) {
    try {
      process.kill(-process.pid, 'SIGKILL');
    }
    catch {
      process.exit(1);
    }
  }
}, WATCH_MS);

put();
for (const check of spec.checks) {
  state.results.push(await runOne(check));
  state.loadMax = Math.max(state.loadMax, loadavg()[0] ?? 0);
  put();
}
clearInterval(watcher);
state.done = true;
put();
