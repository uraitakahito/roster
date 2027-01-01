// 軽い割り当て（local-5。HUMAN の決め「軽い割り当ては重ねてよい」・線の持ち主の共通の DevOps の線 (1)）の内で流す回の形の判じ。
// 重ねる 2 つの枠が、それぞれ決めた並べの数と長さの内で流れ、同じ worktree・同じ cargo の出力先を使わないように、流してよい形を狭める:
// cargo は test・nextest run・check・build の debug だけ（出力先を決められる形だけ。check・build は local-91 の B-1）、vitest と playwright は直に起こす形で並べの数を書いた物だけ
// （package の script を通す形は、引数が試験の道具に届くかを読めない。Director の答え B）。
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { walkPrefix } from './guard.ts';
import type { RunKind } from './heavy-kind.ts';
import { prefixOf } from './shell.ts';

/** 軽い割り当ての vitest の並べの数の上限（--maxWorkers）。 */
export const LIGHT_VITEST_WORKERS = 4;
/** 軽い割り当ての cargo の並べの数の上限（-j・--jobs。CARGO_BUILD_JOBS と同じ 4）。 */
export const LIGHT_CARGO_JOBS = 4;
/** 軽い割り当ての playwright の並べの数の上限（--workers）。 */
export const LIGHT_PLAYWRIGHT_WORKERS = 2;

/** 語の名（path の最後の節）。 */
const nameOf = (word: string | undefined): string => basename(word ?? '');

/** 判じに要る file の口（試験で替える）。 */
export interface LightFs {
  /** path が在るか。 */
  exists(path: string): boolean
  /** file の中身（読めなければ undefined）。 */
  read(path: string): string | undefined
  /** 在る path の実体の path（在らなければ undefined）。 */
  real(path: string): string | undefined
  /** cargo の家（$CARGO_HOME か ~/.cargo）。 */
  cargoHome: string
}

/** 本物の file の口。 */
export const realLightFs = (env: NodeJS.ProcessEnv): LightFs => ({
  exists: existsSync,
  read: (path) => {
    try {
      return readFileSync(path, 'utf8');
    }
    catch {
      return undefined;
    }
  },
  real: (path) => {
    try {
      return realpathSync(path);
    }
    catch {
      return undefined;
    }
  },
  cargoHome: env.CARGO_HOME !== undefined && env.CARGO_HOME !== '' ? env.CARGO_HOME : join(homedir(), '.cargo'),
});

/** path の実体（在る親までを realpath にし、残りを足す。symlink・別名の path も同じ場所と読む。review-4 の 1）。 */
export function realish(path: string, fs: Pick<LightFs, 'real'>): string {
  const rest: string[] = [];
  let at = resolve(path);
  for (;;) {
    const real = fs.real(at);
    if (real !== undefined) return rest.length === 0 ? real : join(real, ...rest.reverse());
    const up = dirname(at);
    if (up === at) return resolve(path);
    rest.push(basename(at));
    at = up;
  }
}

/** 旗の値（`--x N`・`--x=N`）を全て集める（names のどれか）。 */
function flagValues(words: string[], names: string[]): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (let k = 0; k < words.length; k++) {
    const w = words[k] ?? '';
    for (const name of names) {
      if (w === name) out.push(words[k + 1]);
      else if (w.startsWith(`${name}=`)) out.push(w.slice(name.length + 1));
    }
  }
  return out;
}

/** 並べの数の旗が 1 度だけ・1〜max の整数か。違えば訳。 */
function workersProblem(words: string[], names: string[], max: number, how: string): string | undefined {
  const values = flagValues(words, names);
  if (values.length === 0) return `並べの数（${names[0]}）が書いてありません（書かないと既定の数で並べる）。${how}`;
  if (values.length > 1) return `並べの数（${names[0]}）を 2 度書いています。1 度だけ書いてください`;
  const v = values[0] ?? '';
  if (!/^[1-9]\d*$/.test(v) || Number(v) > max) return `並べの数（${names[0]}）は 1〜${max} の整数にしてください（今 ${JSON.stringify(v)}）`;
  return undefined;
}

/** 直に試験の道具（name の bin）を起こす形なら、道具の名の後ろの語。package の script を通す形（pnpm test など）・当たらない形は undefined。 */
function directBin(words: string[], bins: Set<string>): string[] | undefined {
  const name = nameOf(words[0]);
  if (bins.has(name)) return words.slice(1);
  if (name === 'node' && words[1] !== undefined && bins.has(nameOf(words[1]))) return words.slice(2);
  if (name === 'node' && words[1]?.includes('/node_modules/vitest/') === true) return words.slice(2);
  if (name === 'npx' || name === 'pnpx' || name === 'bunx') {
    const k = words.findIndex((w, i) => i > 0 && !w.startsWith('-'));
    return k > 0 && bins.has(nameOf(words[k])) ? words.slice(k + 1) : undefined;
  }
  if (name === 'pnpm' || name === 'npm' || name === 'yarn') {
    const k = words.findIndex((w, i) => i > 0 && !w.startsWith('-'));
    if (k < 0 || words[k] !== 'exec') return undefined;
    const b = words.findIndex((w, i) => i > k && !w.startsWith('-'));
    return b > 0 && bins.has(nameOf(words[b])) ? words.slice(b + 1) : undefined;
  }
  return undefined;
}

/** cargo の、軽い割り当てで受けない旗（出力先・manifest・設定を替えうる物。review-4 の 1・review-5 の提案 1）。 */
const CARGO_REFUSED_FLAGS = ['--config', '--manifest-path', '-C', '-Z'];

/** cargo の組み込みの略名のうち、軽い割り当てで受ける物（test・check・build）。 */
const ALIAS_NAMES: ReadonlySet<string> = new Set(['t', 'c', 'b']);

/** cargo の設定の字が、略名 name を [alias] に書いているか（`[alias]` の下の `name =` か、`alias.name =`）。 */
function aliasesName(text: string, name: string): boolean {
  let inAlias = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const table = /^\[([^\]]+)\]/.exec(line);
    if (table !== null) {
      inAlias = (table[1] ?? '').trim() === 'alias';
      continue;
    }
    const key = /^([\w.-]+|"[^"]*")\s*=/.exec(line)?.[1]?.replaceAll('"', '');
    if (key === (inAlias ? name : `alias.${name}`)) return true;
  }
  return false;
}

/** 打った folder から上の、cargo の設定の file（出力先を書きうる）。 */
function cargoConfigs(cwd: string, fs: LightFs): string[] {
  const files: string[] = [];
  for (let at = resolve(cwd); ; at = dirname(at)) {
    for (const name of ['config.toml', 'config']) files.push(join(at, '.cargo', name));
    if (dirname(at) === at) break;
  }
  files.push(join(fs.cargoHome, 'config.toml'), join(fs.cargoHome, 'config'));
  return files.filter(f => fs.exists(f));
}

/**
 * 軽い割り当ての内で通す前置き（環境と、後ろの命令の引数を替えない物）。setsid は入れない: 新しい session に移り、heavy run の process group の外で
 * 命令が走り続ける（長さの見張りも止める合図も届かない。local-68 の review-5 の指摘 2）。
 */
const LIGHT_PREFIXES: ReadonlySet<string> = new Set(['nice', 'timeout', 'gtimeout', 'time', 'nohup', 'caffeinate', 'taskset', 'chrt', 'ionice', 'stdbuf', 'flock', 'command', 'builtin']);

/** 判じの答え: 受けないなら problem（訳）、受けるなら cargo の出力先（realpath）。 */
export interface LightShape { problem?: string, target?: string }

/**
 * 軽い割り当ての内で流してよい形か（共通の DevOps の線 (1)・Director の答え B・review-3 の 1・5・review-4 の 1）。words は heavy run の読んだ語
 * （前置きを含む）、env は子に渡す env、cwd は打った folder。受けない時は訳を返す（heavy run が 76 で断る）。
 */
export function lightShape(kind: RunKind, words: string[], env: NodeJS.ProcessEnv, cwd: string, fs: LightFs, script = false): LightShape {
  // 子の env と語を、流す直前の argv と env から決められる形に限る: sh -c の中・前置きの代入・env・sudo・xargs の包みは、出力先や並べの数を
  // heavy run の見ない所で替えうるので断る（頭の代入は heavy run の前に書けば、子の env に移して照らす。review-6 の 1）。
  if (script) return { problem: '軽い割り当てでは sh -c の中の命令を受けません（中の代入・包みで出力先や並べの数が替わりうる）。命令を直に打ってください' };
  const { at } = walkPrefix(words);
  const prefix = words.slice(0, at);
  // 前置きは、環境と引数を替えない物（LIGHT_PREFIXES）だけを通す。並べた物のほか（env・sudo・doas・xargs・arch・exec など）は断る（local-68 の review-4 の指摘 1。
  // 前は env・sudo・xargs だけを断り、walkPrefix が辿らない arch・doas で止まっていたので、walkPrefix が広がると arch -e … cargo test が通った）。
  const changing = prefix.filter(w => /^[A-Za-z_]\w*=/.test(w) || (prefixOf(w) !== undefined && !LIGHT_PREFIXES.has(nameOf(w))));
  if (changing.length > 0) return { problem: `軽い割り当てでは、前置きで env か process の組を替える形（${changing.join(' ')}）を受けません。頭の代入は roster heavy run の前に書いてください（CARGO_TARGET_DIR=… roster heavy run -- cargo test）` };
  const cmd = words.slice(at);
  if (kind === 'cargo') {
    if (nameOf(cmd[0]) !== 'cargo') return { problem: '軽い割り当ての cargo は、cargo を直に起こす cargo test・cargo nextest run・cargo check・cargo build（debug）だけです（wasm-pack・trunk・maturin などの包みは重い割り当てで）' };
    // `--` の後ろは試験の binary の引数なので見ない。
    const all = cmd.slice(1);
    const dashes = all.indexOf('--');
    const rest = (dashes < 0 ? all : all.slice(0, dashes)).filter(w => !w.startsWith('+'));
    const refused = rest.filter(w => CARGO_REFUSED_FLAGS.some(f => w === f || w.startsWith(`${f}=`)));
    if (refused.length > 0) return { problem: `軽い割り当ての cargo では ${refused.join('・')} を受けません（出力先・manifest・設定を替えうるので、重なる割り当てと出力先を照らせない）` };
    // 並べの数（-j・--jobs）は 4 まで（CARGO_BUILD_JOBS=4 より引数が勝つ。review-6 の 1）。
    const jobs = [...flagValues(rest, ['--jobs', '-j']), ...rest.filter(w => /^-j.+/.test(w) && !w.startsWith('-j=')).map(w => w.slice(2))];
    if (jobs.some(j => j === undefined || !/^[1-9]\d*$/.test(j) || Number(j) > LIGHT_CARGO_JOBS)) return { problem: `軽い割り当ての cargo の並べの数（-j・--jobs）は 1〜${LIGHT_CARGO_JOBS} の整数にしてください（今 ${jobs.join('・')}。書かなければ CARGO_BUILD_JOBS=${LIGHT_CARGO_JOBS}）` };
    const plain = rest.filter(w => !w.startsWith('-'));
    const sub = plain[0];
    // 試験（test・nextest run）と、check・debug の build（local-91 の B-1。共通の DevOps の D1・D2: test と同じ重さの組で、形の縛りと線も同じ）。
    const shaped = sub === 'test' || sub === 't' || (sub === 'nextest' && plain[1] === 'run') || sub === 'check' || sub === 'c' || sub === 'build' || sub === 'b';
    if (!shaped) return { problem: `軽い割り当ての cargo は cargo test・cargo nextest run・cargo check・cargo build（debug）だけです（${['cargo', ...rest.slice(0, 2)].join(' ')}。clippy などは重い割り当てで）` };
    if (rest.includes('--release') || rest.includes('-r')) return { problem: '軽い割り当ての cargo は debug だけです（--release・-r は重い割り当てで）' };
    const profiles = flagValues(rest, ['--profile']);
    if (profiles.some(p => p !== 'dev' && p !== 'test')) return { problem: `軽い割り当ての cargo は debug だけです（--profile ${profiles.join('・')} は重い割り当てで）` };
    if (env.CARGO_BUILD_TARGET_DIR !== undefined && env.CARGO_BUILD_TARGET_DIR !== '') return { problem: '軽い割り当ての cargo では CARGO_BUILD_TARGET_DIR を受けません（出力先を照らすため。--target-dir か CARGO_TARGET_DIR で書く）' };
    // 略名（t・c・b）は cargo の設定の [alias] と CARGO_ALIAS_<名> の環境変数で中身を替えうる（c = "build --release" など）。
    // どちらかが略名を書いていれば、略名を断る（review-3 の 3・review-5）。
    if (ALIAS_NAMES.has(sub ?? '')) {
      const envName = `CARGO_ALIAS_${(sub ?? '').toUpperCase()}`;
      if (env[envName] !== undefined) return { problem: `${envName} が略名 ${sub ?? ''} の中身を替えうるので、軽い割り当てでは略名を受けません（test・check・build の全ての名で書いてください）` };
      const aliased = cargoConfigs(cwd, fs).filter(f => aliasesName(fs.read(f) ?? '', sub ?? ''));
      if (aliased.length > 0) return { problem: `cargo の設定（${aliased.join('・')}）が略名 ${sub ?? ''} を [alias] に書いているので、軽い割り当てでは略名を受けません（test・check・build の全ての名で書いてください）` };
    }
    const configs = cargoConfigs(cwd, fs).filter(f => /target-dir/.test(fs.read(f) ?? ''));
    if (configs.length > 0) return { problem: `cargo の設定（${configs.join('・')}）が出力先（target-dir）を書いているので、軽い割り当てでは出力先を照らせません。重い割り当てで頼んでください` };
    const dirs = flagValues(rest, ['--target-dir']);
    if (dirs.length > 1 || dirs.some(d => d === undefined || d === '')) return { problem: '--target-dir は値を付けて 1 度だけ書いてください' };
    const flag = dirs[0];
    const envDir = env.CARGO_TARGET_DIR !== undefined && env.CARGO_TARGET_DIR !== '' ? env.CARGO_TARGET_DIR : undefined;
    if (flag !== undefined && envDir !== undefined && realish(resolve(cwd, flag), fs) !== realish(resolve(cwd, envDir), fs)) return { problem: `--target-dir（${flag}）と CARGO_TARGET_DIR（${envDir}）が違う場所です。どちらか 1 つにしてください` };
    const explicit = flag ?? envDir;
    if (explicit !== undefined) return { target: realish(resolve(cwd, explicit), fs) };
    for (let dir = resolve(cwd); ; dir = dirname(dir)) {
      if (fs.exists(join(dir, 'Cargo.lock'))) return { target: realish(join(dir, 'target'), fs) };
      if (dirname(dir) === dir) break;
    }
    return { problem: '打った folder から上に Cargo.lock が無く、--target-dir も無いので、出力先を決められません（--target-dir で書く）' };
  }
  if (kind === 'vitest') {
    const args = directBin(cmd, new Set(['vitest', 'vitest.mjs']));
    if (args === undefined) return { problem: `軽い割り当ての vitest は、vitest を直に起こす形（npx vitest run --maxWorkers=${LIGHT_VITEST_WORKERS} など）だけです（package の script を通す形は、並べの数が vitest に届くかを読めない）` };
    const problem = workersProblem(args, ['--maxWorkers', '--max-workers'], LIGHT_VITEST_WORKERS, `例: npx vitest run --maxWorkers=${LIGHT_VITEST_WORKERS}`);
    return problem === undefined ? {} : { problem };
  }
  if (kind === 'playwright') {
    const args = directBin(cmd, new Set(['playwright']));
    if (args === undefined || args.find(w => !w.startsWith('-')) !== 'test') return { problem: `軽い割り当ての playwright は、playwright test を直に起こす形（npx playwright test --workers=${LIGHT_PLAYWRIGHT_WORKERS} など）だけです` };
    const problem = workersProblem(args, ['--workers', '-j'], LIGHT_PLAYWRIGHT_WORKERS, `例: npx playwright test --workers=${LIGHT_PLAYWRIGHT_WORKERS}`);
    return problem === undefined ? {} : { problem };
  }
  return { problem: `軽い割り当ての種は cargo・vitest・playwright だけです（${kind}）` };
}
