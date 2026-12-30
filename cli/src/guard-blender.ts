// guard (13): Blender の窓を開く起こしを止める（local-33。DevOps Engineer メンバーの線 (1)）。
// 止めるのは、--background（-b）を --python などより前に書かない Blender の起こしと、open で Blender か .blend を開く命令（-a・-b・.app の path）。
// --background の起こしは種 blender の重い命令なので、ここでは止めず、素で打てば heavy-guard.ts が roster heavy run へ回す（heavy run の中は judge がまたここで見る）。
// 見分けは guard-chrome.ts の appLaunch を使う（sh -c・eval・包む道具・変数・命令の置き換えの中も、Chrome と同じく見る）。ROSTER_RAW=1 でも外れない。
import { appLaunch, type AppSpec, type ChromeLaunch } from './guard-chrome.ts';
import { BLENDER_NAMES, BLENDER_THREADS, backgroundFirst } from './heavy-blender.ts';

/** Blender の見分け方。 */
const BLENDER_APP: AppSpec = {
  names: BLENDER_NAMES,
  bundles: /^org\.blenderfoundation\.blender/i,
  text: /blender/i,
  files: /\.blend\d*$/,
};

/** 見るだけの起こし（窓を開かない）。 */
const LOOK_ONLY = new Set(['--version', '-v', '--help', '-h']);

/** 命令が Blender の窓を開くか（開くなら、その形）。--background を前に書いた起こしと、版・help を見るだけの起こしは通す。 */
export function blenderLaunch(command: string): ChromeLaunch | undefined {
  const launch = appLaunch(command, BLENDER_APP);
  if (launch === undefined || launch.kind === 'open') return launch;
  if (launch.args.length === 1 && LOOK_ONLY.has(launch.args[0] ?? '')) return undefined;
  return backgroundFirst(launch.args) ? undefined : launch;
}

/** 止めた訳（guard の judge が返す）。 */
export function blenderReason(launch: ChromeLaunch): string {
  const line = `roster heavy run -- /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -t ${BLENDER_THREADS} --python <script>.py`;
  if (launch.kind === 'open') {
    return `open で Blender を開く命令は止めます（${launch.target}）。窓が CEO の画面に開くため（DevOps Engineer メンバーの線。local-33）。作品は窓を開かずに、CPU の割り当ての内で ${line} で作ってください。見た目は書き出した画像で見ます。`;
  }
  return `Blender を窓を開いて起こす命令は止めます（${launch.tool}。--background（-b）が無いか、--python・-f・-a・作品の file より後ろ）。窓が CEO の画面に開き、本数も数えられないため（DevOps Engineer メンバーの線。local-33）。${line} の形で流してください。`;
}
