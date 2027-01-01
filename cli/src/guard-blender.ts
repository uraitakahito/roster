// guard (13): Blender の窓を開く起こしを止める（local-33。DevOps Engineer メンバーの線 (1)）。
// 止めるのは、roster heavy run の外の Blender の起こし（--background を前に書かない物は heavy run の中でも）と、open で Blender か .blend を開く命令（-a・-b・.app の path）。
// --background の起こしも外の命令では止め、roster heavy run の後ろ（judge が見直す子）だけで通す（素で打つ印の割り当て・Key の無い session でも外では止める。review-5 の指摘 1）。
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

/**
 * 命令が Blender を止める形で起こすか（起こすなら、その形）。バージョン・help を見るだけの起こしは通す（飛ばして後ろも見る）。
 * --background を前に書いた起こしも、外の命令では止める（-t・render の割り当て・10 分の止めを heavy run が見られないため。素で打つ印の割り当て・Key の無い session でも。
 * review-5 の指摘 1）。通すのは heavyChild（roster heavy run の後ろの命令を judge が見直す時）の --background の起こしだけ。
 */
export function blenderLaunch(command: string, heavyChild = false): ChromeLaunch | undefined {
  return appLaunch(command, BLENDER_APP, (launch) => {
    if (launch.kind === 'open') return true;
    if (launch.args.length === 1 && LOOK_ONLY.has(launch.args[0] ?? '')) return false;
    return !(heavyChild && backgroundFirst(launch.args));
  });
}

/** 止めた訳（guard の judge が返す）。 */
export function blenderReason(launch: ChromeLaunch): string {
  const line = `roster heavy run -- /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -t ${BLENDER_THREADS} --python <script>.py`;
  if (launch.kind === 'open') {
    return `open で Blender を開く命令は止めます（${launch.target}）。窓が HUMAN の画面に開くため（DevOps Engineer メンバーの線。local-33）。作品は窓を開かずに、CPU の割り当ての内で ${line} で作ってください。見た目は書き出した画像で見ます。`;
  }
  if (backgroundFirst(launch.args)) {
    return `Blender を roster heavy run の外で起こす命令は止めます（${launch.tool}。--background でも。素で打つ印の割り当ての内でも）。本数（-t）・render の割り当て・1 回 10 分の止めを heavy run が見るため（DevOps Engineer メンバーの線。local-33）。${line} の形で流してください。`;
  }
  return `Blender を窓を開いて起こす命令は止めます（${launch.tool}。--background（-b）が無いか、--python・-f・-a・作品の file より後ろ）。窓が HUMAN の画面に開き、本数も数えられないため（DevOps Engineer メンバーの線。local-33）。${line} の形で流してください。`;
}
