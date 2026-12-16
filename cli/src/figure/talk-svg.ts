// 関わりの図（やりとり = Archify の sequence・状態 = lifecycle）のうち、下書きから作った図の SVG を、文書に載せる形にする: 英語の補いを外し、上下の余白を切り、種類の色を当てる。
import { viewBoxOf } from './fit.ts';
import type { FigureJson } from './fit.ts';
import { talkBottom } from './talk.ts';

/** やりとりの上の余白（相手の箱の上の端まで。Archify の SVG の単位）。 */
const TALK_TOP = 56;
/** いちばん下の物から相手の縦の線の終わりまでと、そこから図の下の端まで。 */
const TALK_TAIL = 24;
const TALK_FOOT = 16;

/** 箱の title と印に Archify が足す英語（「PM · Sequence participant」）を外す。 */
function plainTitles(svg: string): string {
  return svg.replace(/ · (?:Sequence participant|Lifecycle state)(<\/title>)/g, '$1').replace(/ data-node-context="[^"]*"/g, '');
}

/** やりとり: 英語を外し、上下の余白を切る。Archify は高さを 480 より低くしないので、線が少なければ、縦の線もいちばん下の物のすぐ下で止める。 */
export function prepareTalk(svg: string, json: FigureJson): string {
  const [, , width = 0] = viewBoxOf(svg);
  const end = talkBottom(json) + TALK_TAIL;
  return plainTitles(svg)
    .replace(/viewBox="[^"]*"/, `viewBox="0 ${TALK_TOP} ${width} ${end + TALK_FOOT - TALK_TOP}"`)
    .replace(/(<path d="M ([-0-9.]+) [-0-9.]+ L \2 )[-0-9.]+(" class="a-default"[^>]*stroke-dasharray)/g, `$1${end}$3`);
}

/** 状態: 英語を外し、始まりの印（緑の点と矢じり）に直に書かれた色を外す（statesStyle が、始めの状態の枠と同じ色で塗る）。 */
export function prepareStates(svg: string): string {
  return plainTitles(svg).replace(/<g [^>]*data-lifecycle-initial-marker[\s\S]*?<\/g>/, g => g.replace(/ style="[^"]*"/g, ''));
}

/** やりとりだけの色（整える style に足す）: 戻りと非同期は破線。 */
export function talkStyle(s: string): string {
  return `${s} .a-dashed{stroke-dasharray:5 4}`;
}

/** 状態だけの色（整える style に足す）。箱の色は、状態の種類で決める（Archify の塗りは、暗い画面で黒くなる）。 */
export function statesStyle(s: string): string {
  return [
    // 道の線も、ほかの線と同じ色にする（道は並びで分かる）。
    `${s} path.a-emphasis{stroke:var(--mute);fill:none}`,
    `${s} [data-lifecycle-initial-marker]>:not(.a-emphasis){fill:var(--a);stroke:none}`,
    `${s} marker .m-emphasis{fill:var(--mute)}`,
    `${s} [data-graph-role="automatic-crossover-underlay"]{stroke:var(--bg)}`,
    ...[['success', '--ok'], ['waiting', '--mid'], ['failure', '--ng']].map(([kind, color]) =>
      `${s} [data-node-kind="${kind ?? ''}"]>rect:not(.c-mask){fill:var(--bg);stroke:var(${color ?? ''})}`),
  ].join('');
}
