// 手で流す重い命令の型の表（t-mjns の段 1）。`roster heavy run` が流してよい命令かを決め、段 1 の PR 3 では guard が素で打った物を止めるのに使う。
// 表は protocol.md の「roster を動かす環境の負荷」の一覧（cargo・vitest・Playwright・gen の script・CPU負荷が高い build）と、
// roster push の数え（push-wait.ts の CARGO_SUBCOMMANDS）に揃える。撮り（共有の口を開く roster chrome run・start）は roster の命令なので、ここでは見ず、
// roster chrome の中で数える。字で見るので、当たらない形（`pnpm run <test でない名>` の中身・Makefile・並べない script）は素通りする（guard と同じく「うっかり」まで）。
import { resolve } from 'node:path';
import { walkPrefix } from './guard.ts';
import { BLENDER_NAMES, backgroundFirst } from './heavy-blender.ts';
import type { RUN_KINDS } from './heavy.ts';
import { cargoBuilds } from './push-wait.ts';
import { rawCommands, SHELLS } from './shell.ts';

/** 型の種。本数と回数を数える単位（30 分の回数は種を合わせて数える）。 */
/** 型の表の種（heavy.ts の RUN_KINDS。割り当ての種の欄は、これに撮りの shot を足した PERMIT_KINDS）。 */
export type RunKind = (typeof RUN_KINDS)[number];

/** 語の名（path の最後の節）。 */
const nameOf = (word: string | undefined): string => (word ?? '').split('/').at(-1) ?? '';

/** package の bin を動かす道具（`npx vitest`・`pnpm exec vitest`）。 */
const PACKAGE_RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'pnpm', 'npm', 'yarn']);
/** PACKAGE_RUNNERS の、bin の前に置く小命令。 */
const RUNNER_WORDS = new Set(['exec', 'dlx', 'x']);
/** PACKAGE_RUNNERS の、値を次の語に取る旗（`pnpm --filter cli test`・`pnpm -C cli test`）。 */
const RUNNER_VALUE_FLAGS = new Set(['-C', '--dir', '--filter', '-F', '--prefix', '-w', '--workspace', '-p', '--package']);

/** 中で rustc の build を流す、cargo でない名の道具と、種 cargo で数える小命令（DevOps の判じ。local-5）。 */
const RUST_BUILDERS = new Map<string, Set<string>>([
  ['wasm-pack', new Set(['build'])],
  ['trunk', new Set(['build'])],
  // maturin の dev・b は develop・build の別名（maturin v1.17.3。review-1 の指摘 3）。
  ['maturin', new Set(['build', 'b', 'develop', 'dev'])],
]);
/** trunk の、値を次の語に取る旗（`trunk --config Trunk.toml build`・`trunk -C Trunk.toml serve`・`trunk --log info build`。review-1 の指摘 1）。 */
const TRUNK_VALUE_FLAGS = new Set(['--config', '-C', '--color', '--log']);

/** docker・podman の、小命令の前に置く値を次の語に取る旗（`docker -H x build`）。 */
const DOCKER_VALUE_FLAGS = new Set(['-c', '--context', '-H', '--host', '--config', '-l', '--log-level', '--tlscacert', '--tlscert', '--tlskey']);
/** docker の、`<小命令> build` の形で image を build する小命令（`docker buildx build`・`docker image build`・`docker builder build`）。 */
const DOCKER_BUILD_GROUPS = new Set(['buildx', 'image', 'builder']);
/** docker compose・docker-compose の、値を次の語に取る旗（`docker compose -f x.yml build`）。 */
const COMPOSE_VALUE_FLAGS = new Set(['-f', '--file', '-p', '--project-name', '--profile', '--env-file', '--project-directory', '--ansi', '--progress', '--parallel']);
/** compose の、`--build` で image を build する小命令（`docker compose up --build`）。 */
const COMPOSE_BUILD_FLAG_SUBS = new Set(['up', 'run', 'create']);
/** compose run の、値を次の語に取る旗（run は service の名で旗の読みを終えるので、名の前の値を飛ばす。review-1 の指摘 2）。 */
const COMPOSE_RUN_VALUE_FLAGS = new Set(['-e', '--env', '--env-from-file', '-l', '--label', '--name', '-p', '--publish', '--pull', '-u', '--user', '-v', '--volume', '-w', '--workdir', '--entrypoint', '--cap-add', '--cap-drop']);
/** 真と読む真偽の値（`--build=true`。cobra の strconv.ParseBool）。 */
const TRUE_WORDS = new Set(['1', 't', 'T', 'true', 'TRUE', 'True']);
/** 単独の compose の道具（`docker-compose build`）。 */
const COMPOSE_TOOLS = new Set(['docker-compose', 'podman-compose']);

/** script の path を比べる形（頭の `./` を外す）。 */
const scriptPath = (word: string): string => word.replace(/^(?:\.\/)+/, '');

/** 旗とその値を飛ばした、初めの旗でない語の位置（無ければ words.length）。 */
function firstPlain(words: string[], from: number, values: Set<string>): number {
  let k = from;
  while (k < words.length) {
    const w = words[k] ?? '';
    if (!w.startsWith('-')) return k;
    k += values.has(w) ? 2 : 1;
  }
  return k;
}

/** compose の後ろの語が image の build か（`build`・`up --build` など）。 */
function composeBuilds(words: string[]): boolean {
  const k = firstPlain(words, 0, COMPOSE_VALUE_FLAGS);
  const sub = words[k];
  if (sub === 'build') return true;
  if (sub === undefined || !COMPOSE_BUILD_FLAG_SUBS.has(sub)) return false;
  // 旗を読むのは `--` の前まで。run は service の名（初めの旗でない語）の後ろを、中で流す命令の引数として読まない（review-1 の指摘 2）。
  const after = words.slice(k + 1);
  const end = sub === 'run' ? firstPlain(after, 0, COMPOSE_RUN_VALUE_FLAGS) : after.length;
  const flags = after.slice(0, end);
  const dashes = flags.indexOf('--');
  return (dashes === -1 ? flags : flags.slice(0, dashes)).some(w => w === '--build' || (w.startsWith('--build=') && TRUE_WORDS.has(w.slice('--build='.length))));
}

/** docker・podman の後ろの語が image の build か（`build`・`buildx build`・`image build`・`builder build`・`compose build`・`compose up --build`）。 */
function dockerBuilds(words: string[]): boolean {
  const k = firstPlain(words, 0, DOCKER_VALUE_FLAGS);
  const sub = words[k];
  if (sub === 'build') return true;
  if (sub === 'compose') return composeBuilds(words.slice(k + 1));
  if (sub !== undefined && DOCKER_BUILD_GROUPS.has(sub)) return words[firstPlain(words, k + 1, sub === 'buildx' ? new Set(['--builder']) : new Set())] === 'build';
  return false;
}

/**
 * 素の `trunk serve` か（local-5。DevOps の判じで型の表には足さず、guard が止めて trunk build を heavy run で流すよう出す。
 * 見張りの組み直しが続いて終わりが無く、heavy run の 1 回の長さと数えに合わないため）。
 */
export function isTrunkServe(words: string[]): boolean {
  const { at } = walkPrefix(words);
  if (nameOf(words[at]) !== 'trunk') return false;
  const rest = words.slice(at + 1);
  return rest[firstPlain(rest, 0, TRUNK_VALUE_FLAGS)] === 'serve';
}

/** trunk serve を止める訳（guard と heavy run が出す。DevOps の判じの字。local-5）。 */
export const TRUNK_SERVE_REASON = '素の trunk serve は流しません（型の表に入れていない。DevOps Engineer メンバーの判じ）。CPU の割り当ての内で trunk build を roster heavy run で流し、出来た dist を別の静かな server で見てください。serve が要るなら roster ask devops で割り当てを頼んでください（DevOps Engineer メンバーが「素で打つ」印の割り当てを置く。protocol.md の「roster を動かす環境の負荷」）';

/** bin の名と、その後ろの語から、型の種を決める（`vitest …`・`playwright test …`）。 */
function binKind(name: string, rest: string[]): RunKind | undefined {
  if (name === 'vitest' || name === 'vitest.mjs') return 'vitest';
  if (name === 'playwright' && rest.find(w => !w.startsWith('-')) === 'test') return 'playwright';
  return undefined;
}

/**
 * 単純な命令（書いたままの語。前置き・頭の代入は walkPrefix で辿る）の型の種。当たらなければ undefined。
 * scripts は repo の設定に並べた重い script の path（無ければ空）。cwd を渡せば、scripts は絶対の path で、語も cwd から絶対の path にして比べる
 * （`/…/ci/a.sh`・`ci//a.sh`・`../ci/a.sh` も当たる。review-7 の指摘 4）。渡さなければ、頭の `./` を外した字で比べる。
 */
export function runKindOf(words: string[], scripts: readonly string[] = [], cwd?: string): RunKind | undefined {
  const { at } = walkPrefix(words);
  const name = nameOf(words[at]);
  const rest = words.slice(at + 1);
  if (name === 'cargo') return cargoBuilds(rest) ? 'cargo' : undefined;
  if (name === 'container') return rest[0] === 'build' ? 'image' : undefined;
  // 中で rustc の build を流す、cargo でない名の道具（DevOps の答え。t-mjns の段 1 の PR 3・local-5）。名を挙げきれない物は protocol.md の「手で流す重い命令」の項。
  const subs = RUST_BUILDERS.get(name);
  if (subs !== undefined) {
    const sub = rest[firstPlain(rest, 0, name === 'trunk' ? TRUNK_VALUE_FLAGS : new Set())];
    return sub !== undefined && subs.has(sub) ? 'cargo' : undefined;
  }
  // image の build（docker・podman の build・buildx build・image build・compose build・compose up --build と、docker-compose。local-5）。
  if (name === 'docker' || name === 'podman') return dockerBuilds(rest) ? 'image' : undefined;
  if (COMPOSE_TOOLS.has(name)) return composeBuilds(rest) ? 'image' : undefined;
  // Blender の窓を開かない起こし（local-33。窓を開く起こしは guard-blender.ts が止める）。
  if (BLENDER_NAMES.has(name)) return backgroundFirst(rest) ? 'blender' : undefined;
  const bin = binKind(name, rest);
  if (bin !== undefined) return bin;
  if (name === 'node' && rest[0] !== undefined && (nameOf(rest[0]) === 'vitest.mjs' || rest[0].includes('/node_modules/vitest/'))) return 'vitest';
  if (PACKAGE_RUNNERS.has(name)) {
    const k = firstPlain(rest, 0, RUNNER_VALUE_FLAGS);
    const word = rest[k];
    if (word === undefined) return undefined;
    // pnpm test・npm test・pnpm run test・npm t（package の test の script。roster の repo では vitest）。
    if (word === 'test' || word === 't') return name === 'npx' || name === 'pnpx' || name === 'bunx' ? undefined : 'vitest';
    if (word === 'run' && rest[firstPlain(rest, k + 1, RUNNER_VALUE_FLAGS)] === 'test') return 'vitest';
    const binAt = RUNNER_WORDS.has(word) ? firstPlain(rest, k + 1, RUNNER_VALUE_FLAGS) : k;
    return binKind(nameOf(rest[binAt]), rest.slice(binAt + 1));
  }
  const norm = (path: string): string => cwd === undefined ? scriptPath(path) : resolve(cwd, path);
  const listed = new Set(scripts.map(p => cwd === undefined ? scriptPath(p) : resolve(p)));
  if (listed.size === 0) return undefined;
  if (listed.has(norm(words[at] ?? ''))) return 'script';
  if (SHELLS.has(name)) {
    const file = rest.find(w => !w.startsWith('-'));
    if (file !== undefined && listed.has(norm(file))) return 'script';
  }
  return undefined;
}

/** `sh -c '<字>'`・`bash -lc '<字>'` の形なら、その字（shell の -c に渡す字）。違えば undefined。 */
export function shellScriptOf(words: string[]): string | undefined {
  const { at } = walkPrefix(words);
  if (!SHELLS.has(nameOf(words[at]))) return undefined;
  for (let k = at + 1; k < words.length; k++) {
    const w = words[k] ?? '';
    if (!w.startsWith('-')) return undefined;
    if (/^-[a-zA-Z]*c[a-zA-Z]*$/.test(w)) return words[k + 1];
  }
  return undefined;
}

/** heavy run が流す命令（argv）の読み。kind は型の種、simple は単純な命令 1 つか（`sh -c` の中も 1 つか）。 */
export interface RunShape {
  kind: RunKind | undefined
  /** 単純な命令 1 つか（`sh -c '<字>'` なら、その字が単純な命令 1 つか）。 */
  simple: boolean
  /** 種を決めた語（`sh -c` なら中の語）。 */
  words: string[]
}

/**
 * heavy run に渡された argv を読む。argv は shell を通らずにそのまま動かすので、argv 自体は単純な命令 1 つ。
 * `sh -c '<字>'` の形は中を開き、中が単純な命令 1 つの時だけ simple（2 つ以上をまとめると、長さと数えが 1 回にまとまるため。plan-3 の review-4 の提案 2）。
 */
export function readRun(argv: string[], scripts: readonly string[] = [], cwd?: string): RunShape {
  const script = shellScriptOf(argv);
  if (script === undefined) return { kind: runKindOf(argv, scripts, cwd), simple: true, words: argv };
  const inner = rawCommands(script);
  const words = inner[0] ?? [];
  return { kind: inner.length === 1 ? runKindOf(words, scripts, cwd) : undefined, simple: inner.length === 1, words };
}
