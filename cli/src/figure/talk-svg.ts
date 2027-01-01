// 関わりの図（やりとり = Archify の sequence・状態 = lifecycle）のうち、下書きから作った図の SVG を、文書に載せる形にする: 英語の補いを外し、上下の余白を切り、種類の色を当てる。置き場所（architecture）の字の大きさを揃えるのも、ここ。
import { viewBoxOf } from './fit.ts';
import type { FigureJson } from './fit.ts';
import { placesHeight } from './place.ts';
import { talkBottom } from './talk.ts';

/** やりとりの上の余白（相手の箱の上の端まで。Archify の SVG の単位）。 */
const TALK_TOP = 56;
/** いちばん下の物から相手の縦の線の終わりまでと、そこから図の下の端まで。 */
const TALK_TAIL = 24;
const TALK_FOOT = 16;

/** 箱の title と印に Archify が足す英語（「HUMAN · Sequence participant」）を外す。 */
function plainTitles(svg: string): string {
  return svg.replace(/ · (?:Sequence participant|Lifecycle state)(<\/title>)/g, '$1').replace(/ data-node-context="[^"]*"/g, '');
}

/** 入れ子の区切り 1 段ごとに、中の枠と名を左右から寄せる幅。 */
const NEST = 8;

/** 入れ子の区切りの枠と名を、深さの分だけ内へ寄せる（Archify はどの枠も同じ幅で描き、外と中の左右が重なる）。 */
function nestSegments(svg: string, json: FigureJson): string {
  const { segments = [] } = json as { segments?: { from: number, to: number }[] };
  const inset = (i: string | undefined): number => {
    const own = segments[Number(i)];
    return own === undefined ? 0 : NEST * segments.slice(0, Number(i)).filter(s => s.to >= own.to).length;
  };
  const shift = (s: string, by: number): string => s.replace(/ x="([-0-9.]+)"/g, (_m, x: string) => ` x="${Number(x) + by}"`);
  return svg
    .replace(/<rect [^>]*data-composition-frame-kind="segment"[^>]*data-composition-frame-id="(\d+)"[^>]*>/g, (rect, i: string) =>
      shift(rect, inset(i)).replace(/ width="([0-9.]+)"/, (_m, w: string) => ` width="${Number(w) - 2 * inset(i)}"`))
    .replace(/<g [^>]*data-segment-id="(\d+)"[^>]*>[\s\S]*?<\/g>/g, (group, i: string) => shift(group, inset(i)));
}

/** やりとり: 英語を外し、入れ子の枠を寄せ、上下の余白を切る。Archify は高さを 480 より低くしないので、線が少なければ、縦の線もいちばん下の物のすぐ下で止める。 */
export function prepareTalk(svg: string, json: FigureJson): string {
  const [, , width = 0] = viewBoxOf(svg);
  const end = talkBottom(json) + TALK_TAIL;
  return nestSegments(plainTitles(svg), json)
    .replace(/viewBox="[^"]*"/, `viewBox="0 ${TALK_TOP} ${width} ${end + TALK_FOOT - TALK_TOP}"`)
    .replace(/(<path d="M ([-0-9.]+) [-0-9.]+ L \2 )[-0-9.]+(" class="a-default"[^>]*stroke-dasharray)/g, `$1${end}$3`);
}

/** 状態: 英語を外し、始まりの印（緑の点と矢じり）に直に書かれた色を外す（statesStyle が、始めの状態の枠と同じ色で塗る）。 */
export function prepareStates(svg: string): string {
  return plainTitles(svg).replace(/<g [^>]*data-lifecycle-initial-marker[\s\S]*?<\/g>/, g => g.replace(/ style="[^"]*"/g, ''));
}

/** 分かれの線の字と、縦の線の間（Archify の SVG の単位）。 */
const BESIDE = 6;

/** 状態: 縦の線の横に置かれた線の字が、大きくした分だけ線に掛かる時は、同じ側へ離す。 */
export function finishStates(svg: string): string {
  return svg.replace(/<g [^>]*data-edge-label="[^"]*"[^>]*data-edge-id="([^"]+)"[^>]*>\s*<rect x="([-0-9.]+)" y="([-0-9.]+)" width="([0-9.]+)" height="([0-9.]+)"[\s\S]*?<\/g>/g, (group, id: string, ...at: string[]) => {
    const [x = 0, y = 0, w = 0, h = 0] = at.slice(0, 4).map(Number);
    const path = new RegExp(`<path [^>]*data-edge-id="${id}"[^>]*data-composition-points="([^"]+)"`).exec(svg)?.[1] ?? '';
    const points = path.split(';').map(p => p.split(',').map(Number) as [number, number]);
    for (const [i, [x1, y1]] of points.slice(0, -1).entries()) {
      const [x2, y2] = points[i + 1] ?? [x1, y1];
      if (x1 !== x2 || Math.max(y1, y2) < y || Math.min(y1, y2) > y + h) continue;
      const by = x + w / 2 < x1 ? Math.min(0, x1 - BESIDE - (x + w)) : Math.max(0, x1 + BESIDE - x);
      return group.replace(/ x="([-0-9.]+)"/g, (_m, v: string) => ` x="${(Number(v) + by).toFixed(1)}"`);
    }
    return group;
  });
}

/** やりとりだけの色（整える style に足す）: 戻りと非同期は破線、誤りは赤。 */
export function talkStyle(s: string): string {
  return `${s} .a-dashed{stroke-dasharray:5 4}${s} path.a-security{stroke:var(--ng);fill:none}${s} marker .m-security{fill:var(--ng)}`;
}

/** 置き場所: 補いと線の字を、全て同じ大きさ（整えた後に 10px）に揃える（Archify は長い字だけを小さくするので、箱ごと・線ごとに大きさが混ざる）。1 段だけの図の、下の空きも切る。 */
export function preparePlaces(svg: string, json: FigureJson): string {
  const [x = 0, y = 0, width = 0, height = 0] = viewBoxOf(svg);
  return svg.replace(/viewBox="[^"]*"/, `viewBox="${x} ${y} ${width} ${Math.min(height, placesHeight(json))}"`).replace(/<text [^>]*(?:data-detail="context"|class="t-edge-)[^>]*>/g, tag => tag.replace(/font-size="[^"]*"/, 'font-size="9"'));
}

/** 線がまたぐ所の地の色（Archify は白を直に書くので、暗い画面で浮く）。 */
export function underlayStyle(s: string): string {
  return `${s} [data-graph-role="automatic-crossover-underlay"]{stroke:var(--bg)}`;
}

/** 状態だけの色（整える style に足す）。箱の色は、状態の種類で決める（Archify の塗りは、暗い画面で黒くなる）。 */
export function statesStyle(s: string): string {
  return [
    // 道の線も、ほかの線と同じ色にする（道は並びで分かる）。
    `${s} path.a-emphasis{stroke:var(--mute);fill:none}`,
    `${s} [data-lifecycle-initial-marker]>:not(.a-emphasis){fill:var(--a);stroke:none}`,
    `${s} marker .m-emphasis{fill:var(--mute)}`,
    underlayStyle(s),
    ...[['success', '--ok'], ['waiting', '--mid'], ['failure', '--ng']].map(([kind, color]) =>
      `${s} [data-node-kind="${kind ?? ''}"]>rect:not(.c-mask){fill:var(--bg);stroke:var(${color ?? ''})}`),
  ].join('');
}
