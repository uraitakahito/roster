// Blender（種 blender）の形の見分け（local-33。DevOps Engineer メンバーの線 (1)(2)(4)）。
// guard（guard-blender.ts）は窓を開く起こしを止め、型の表（heavy-kind.ts）は --background の起こしを種 blender に読み、
// roster heavy run はここで本数の書き方と render かを見て、render を CPU の割り当ての内だけにする。字で見るので、防げるのは「うっかり」まで。

/** Blender の実行の file の名（path を外した名。/Applications/Blender.app/Contents/MacOS/Blender と、PATH の blender）。 */
export const BLENDER_NAMES: ReadonlySet<string> = new Set(['Blender', 'blender']);

/** 1 回で使ってよい本数の上限（-t。DevOps の線 (1)）。 */
export const BLENDER_THREADS = 4;
/** -a 1 回の frame の数の上限（DevOps の線 (2)）。 */
export const BLENDER_FRAMES = 120;
/** 1 回の長さの上限（越えたら止めて知らせる。DevOps の線 (4)）。 */
export const BLENDER_RUN_SECONDS = 600;

/** 窓の無い起こしの旗。 */
const BACKGROUND = new Set(['-b', '--background']);
/** 値を次の語に取る旗（値を作品の file と読まない）。 */
const VALUE_FLAGS = new Set([
  '-P',
  '--python',
  '--python-expr',
  '--python-text',
  '-t',
  '--threads',
  '-o',
  '--render-output',
  '-F',
  '--render-format',
  '-E',
  '--engine',
  '-s',
  '--frame-start',
  '-e',
  '--frame-end',
  '-j',
  '--frame-jump',
  '-f',
  '--render-frame',
  '-x',
  '--use-extension',
  '-S',
  '--scene',
  '--app-template',
  '--addons',
  '--log',
  '--log-level',
  '--debug-value',
  '--env-system-datafiles',
  '--env-system-scripts',
  '--env-system-python',
]);
/** 何かを動かす旗（--background はこれより前に書く。後ろの --background は効かず、窓を開いてから動かす）。 */
const ACTIONS = new Set(['-P', '--python', '--python-expr', '--python-text', '--python-console', '-f', '--render-frame', '-a', '--render-anim']);
/** render する旗（-f・-a と、--render-* の旗。DevOps の線 (2)）。 */
const RENDER_FLAGS = /^(?:-f|-a|--render-.*)$/;

/** Blender の引数を、`--` の前（Blender が読む）だけにする（後ろは script に渡す字）。 */
const ownArgs = (args: readonly string[]): string[] => {
  const end = args.indexOf('--');
  return end === -1 ? [...args] : args.slice(0, end);
};

/** --background（-b）が、動かす旗と作品の file より前にあるか（窓を開かない起こしか）。 */
export function backgroundFirst(args: readonly string[]): boolean {
  const own = ownArgs(args);
  for (let i = 0; i < own.length; i += 1) {
    const arg = own[i] ?? '';
    if (BACKGROUND.has(arg)) return true;
    if (ACTIONS.has(arg) || (!arg.startsWith('-') && /\.blend\d*$/.test(arg))) return false;
    if (VALUE_FLAGS.has(arg)) i += 1;
  }
  return false;
}

/** 引数の 1 つ（旗と、値を取る旗なら値。`--threads=4` の形も分ける。作品の file などの旗でない語は flag が空）。 */
interface Arg { flag: string, value?: string, word: string }

/** Blender が読む引数を、書いた順に旗と値の組にする。 */
function argsOf(own: readonly string[]): Arg[] {
  const out: Arg[] = [];
  for (let i = 0; i < own.length; i += 1) {
    const word = own[i] ?? '';
    const eq = /^(--[a-z-]+)=(.*)$/s.exec(word);
    if (eq !== null) out.push({ flag: eq[1] ?? '', value: eq[2] ?? '', word });
    else if (VALUE_FLAGS.has(word)) {
      out.push({ flag: word, value: own[i + 1], word });
      i += 1;
    }
    else out.push({ flag: word.startsWith('-') ? word : '', word });
  }
  return out;
}

/** Blender の 1 回の形。problem が在れば流さない（直し方の字）。renders は render の回（CPU の割り当ての内だけ）。 */
export interface BlenderShape { problem?: string, renders: boolean }

/** 本数の旗。 */
const THREADS = new Set(['-t', '--threads']);
/** script を動かす旗（値が script の path か text の名か式）。 */
const PYTHON = new Set(['-P', '--python', '--python-text', '--python-expr']);

/**
 * Blender の引数（実行の file の後ろの語）の形を、Blender が読む順に見る（後ろに書いた旗は、前の動きに効かない。review-5 の指摘 3）。
 * - --background（-b）を、--python などより前に書く（無い・後ろなら窓が開く）。
 * - -t を 1〜4 で、初めの動かす旗（--python・-f・-a など）より前に書く。後ろで書き直すなら、それも 1〜4（無いと Blender は CPU を全て使う。0 も「全て」）。
 * - -a は、その前に -s と -e を書き、frame の数を 120 までにする（書かないと数を読めない）。-a が 2 つなら、それぞれで見る。
 * - render は、-f・-a・--render-* の旗か、--python・--python-text の名・--python-expr の字のどれか 1 つにでも render を含む物
 *   （script の中の bpy.ops.render は読まないので、名で知らせる。review-5 の指摘 4）。
 */
export function blenderShape(args: readonly string[]): BlenderShape {
  const list = argsOf(ownArgs(args));
  const renders = list.some(a => RENDER_FLAGS.test(a.flag) || (PYTHON.has(a.flag) && /render/i.test(a.flag === '--python-expr' ? a.value ?? '' : (a.value ?? '').split('/').at(-1) ?? '')));
  const how = `例: roster heavy run -- /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -t ${BLENDER_THREADS} --python <script>.py`;
  const shape = (problem: string): BlenderShape => ({ renders, problem });
  if (!backgroundFirst(args)) return shape(`Blender は --background（-b）を --python・-f・-a・作品の file より前に書いて流します（後ろや無しでは窓が開く）。${how}`);
  let threads: number | undefined;
  let start: number | undefined;
  let end: number | undefined;
  for (const a of list) {
    if (THREADS.has(a.flag)) {
      const n = Number(a.value);
      if (!Number.isInteger(n) || n < 1 || n > BLENDER_THREADS) return shape(`Blender の -t は 1〜${BLENDER_THREADS} です（${a.value ?? '値が無い'}。0 は CPU を全て使う）。${how}`);
      threads = n;
    }
    else if (a.flag === '-s' || a.flag === '--frame-start') start = Number(a.value);
    else if (a.flag === '-e' || a.flag === '--frame-end') end = Number(a.value);
    if (ACTIONS.has(a.flag) && threads === undefined) return shape(`Blender は -t で本数を 1〜${BLENDER_THREADS} に、--python・-f・-a より前に書いて流します（書かない・後ろでは CPU を全て使う）。${how}`);
    if (a.flag === '-a' || a.flag === '--render-anim') {
      if (start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end)) return shape(`-a（--render-anim）は、その前に -s と -e を書いて、1 回の frame を ${BLENDER_FRAMES} までにします（書かない・後ろでは数を読めない）`);
      if (end - start + 1 > BLENDER_FRAMES) return shape(`-a の 1 回の frame は ${BLENDER_FRAMES} までです（-s ${start} -e ${end} で ${end - start + 1}）。分けて流してください`);
    }
  }
  if (threads === undefined) return shape(`Blender は -t で本数を 1〜${BLENDER_THREADS} に書いて流します（書かないと CPU を全て使う）。${how}`);
  return { renders };
}
