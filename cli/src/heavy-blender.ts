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

/** 旗の語（値の語を除く）。 */
function flagsOf(own: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < own.length; i += 1) {
    const arg = own[i] ?? '';
    if (arg.startsWith('-')) out.push(arg);
    if (VALUE_FLAGS.has(arg)) i += 1;
  }
  return out;
}

/** 旗の値（無ければ undefined）。`--threads=4` の形も読む。 */
function valueOf(own: readonly string[], names: readonly string[]): string | undefined {
  let found: string | undefined;
  for (let i = 0; i < own.length; i += 1) {
    const arg = own[i] ?? '';
    const eq = names.find(n => n.startsWith('--') && arg.startsWith(`${n}=`));
    if (eq !== undefined) found = arg.slice(eq.length + 1);
    else if (names.includes(arg)) found = own[i + 1];
    if (VALUE_FLAGS.has(arg)) i += 1;
  }
  return found;
}

/** Blender の 1 回の形。problem が在れば流さない（直し方の字）。renders は render の回（CPU の割り当ての内だけ）。 */
export interface BlenderShape { problem?: string, renders: boolean }

/**
 * Blender の引数（実行の file の後ろの語）の形を見る。
 * - --background（-b）を、--python などより前に書く（無い・後ろなら窓が開く）。
 * - -t を 1〜4 で書く（無いと Blender は CPU をみな使う。0 も「みな」）。
 * - render は、-f・-a・--render-* の旗か、--python の script の名・--python-expr の字に render を含む物（script の中の bpy.ops.render は読まないので、名で知らせる）。
 * - -a は -s と -e を書き、frame の数を 120 までにする（書かないと数を読めない）。
 */
export function blenderShape(args: readonly string[]): BlenderShape {
  const own = ownArgs(args);
  const renders = flagsOf(own).some(arg => RENDER_FLAGS.test(arg.split('=')[0] ?? ''))
    || /render/i.test((valueOf(own, ['-P', '--python']) ?? '').split('/').at(-1) ?? '')
    || /render/i.test(valueOf(own, ['--python-expr']) ?? '');
  const how = `例: roster heavy run -- /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -t ${BLENDER_THREADS} --python <script>.py`;
  if (!backgroundFirst(args)) return { renders, problem: `Blender は --background（-b）を --python・-f・-a・作品の file より前に書いて流します（後ろや無しでは窓が開く）。${how}` };
  const threads = valueOf(own, ['-t', '--threads']);
  if (threads === undefined) return { renders, problem: `Blender は -t で本数を 1〜${BLENDER_THREADS} に書いて流します（書かないと CPU をみな使う）。${how}` };
  const n = Number(threads);
  if (!Number.isInteger(n) || n < 1 || n > BLENDER_THREADS) return { renders, problem: `Blender の -t は 1〜${BLENDER_THREADS} です（${threads}。0 は CPU をみな使う）。${how}` };
  if (own.includes('-a') || own.includes('--render-anim')) {
    const start = Number(valueOf(own, ['-s', '--frame-start']));
    const end = Number(valueOf(own, ['-e', '--frame-end']));
    if (!Number.isInteger(start) || !Number.isInteger(end)) return { renders, problem: `-a（--render-anim）は -s と -e を書いて、1 回の frame を ${BLENDER_FRAMES} までにします（書かないと数を読めない）` };
    if (end - start + 1 > BLENDER_FRAMES) return { renders, problem: `-a の 1 回の frame は ${BLENDER_FRAMES} までです（-s ${start} -e ${end} で ${end - start + 1}）。分けて流してください` };
  }
  return { renders };
}
