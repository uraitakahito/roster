// 時間の図（時系列 = Archify の timeline・時間割 = waterfall）の SVG を、文書に載せる形にする: 英語の部品を外して上の余白を切り（整える前）、時刻と長さの字を日本語にする（整えた後）。
// Archify は英語の字を画面の部品として足し、単位は秒までしか持たない。時刻と長さは、字でなく data-… の印の値から書き直す。
import { LABEL_PX, SUB_PX, textWidth, viewBoxOf } from './fit.ts';
import type { FigureJson } from './fit.ts';

/** 上に残す余白（長い間の印か、軸の字の上の端まで）。Archify の SVG の単位で、外した部品のあった所を切る。 */
const TIMELINE_TOP = 54;
const WATERFALL_TOP = 52;
/** 下の余白のうち、切る分。 */
const BOTTOM_CUT = 10;
/** 時間割の、長さの字の右に残す余白（行の地の右の端まで 20、その内に 12）。 */
const RIGHT_ROOM = 32;

/** 見える枠の上を top、下を BOTTOM_CUT だけ切る。 */
function crop(svg: string, top: number): string {
  return svg.replace(/viewBox="0 0 ([0-9.]+) ([0-9.]+)"/, (_m, w: string, h: string) => `viewBox="0 ${top} ${w} ${Number(h) - top - BOTTOM_CUT}"`);
}

/** 時系列の、画面用の英語の見出し（Observed events・Time: UTC …）を外す。 */
export function prepareTimeline(svg: string): string {
  return crop(svg
    .replace(/<g data-timeline-evidence[\s\S]*?<\/g>/, '')
    .replace(/<text data-timeline-axis-caption[\s\S]*?<\/text>/, ''), TIMELINE_TOP);
}

/** 時間割の、画面用の英語の見出し（Measured timing・Wall-clock …・Operation）と、名の前の点を外し、長さの字が入るまで右へ広げる。 */
export function prepareWaterfall(svg: string, json: FigureJson): string {
  return crop(widen(svg, json)
    .replace(/<g data-waterfall-evidence[\s\S]*?<\/g>/, '')
    .replace(/<text data-waterfall-total[\s\S]*?<\/text>/, '')
    .replace(/<text [^>]*\bwf-caps\b[^>]*>[^<]*<\/text>/, '')
    .replace(/<circle [^>]*\bwf-dot\b[^>]*\/>/g, ''), WATERFALL_TOP);
}

/** Archify は右の余白を「21.4 s」の幅で取るので、「21 時間 24 分」が入るまで、枠と行の地を右へ広げる。 */
function widen(svg: string, json: FigureJson): string {
  const show = shownIn(json);
  if (show === '') return svg;
  const ends = [...svg.matchAll(/<g [^>]*data-waterfall-duration="([0-9.]+)"[^>]*>[\s\S]*?<\/g>/g)].map((m) => {
    const x = /<text x="([0-9.]+)"[^>]*\bwf-num\b/.exec(m[0])?.[1];
    return x === undefined ? 0 : Number(x) + textWidth(clock(Number(m[1]), show), LABEL_PX) + RIGHT_ROOM;
  });
  const width = viewBoxOf(svg)[2] ?? 0;
  const more = Math.ceil(Math.max(0, ...ends) - width);
  if (more <= 0) return svg;
  return svg
    .replace(/viewBox="0 0 [0-9.]+ /, `viewBox="0 0 ${width + more} `)
    .replace(/(<rect [^>]*?\bwidth=")([0-9.]+)("[^>]*\bwf-row\b)/g, (_m, head: string, w: string, tail: string) => `${head}${Number(w) + more}${tail}`);
}

/** 時系列だけの色（整える style に足す）。 */
export function timelineStyle(s: string): string {
  return [
    `${s} .tl-lane{fill:var(--card);stroke:var(--line)}`,
    `${s} :is(.tl-grid,.tl-axis,.tl-lane-line,.tl-stem){stroke:var(--line);fill:none}`,
    `${s} .tl-break-band{fill:var(--bg)}`,
    `${s} .tl-break-chip{fill:var(--bg);stroke:var(--mid)}`,
    `${s} .tl-break-zig{stroke:var(--mid)}`,
    `${s} .tl-halo{fill:var(--bg);stroke:none}`,
    // 色は、札の枠・札の左の棒・軸の上の点の 3 つで同じにする。
    ...[['external', '--a'], ['messagebus', '--mid'], ['security', '--ng'], ['backend', '--ok']].flatMap(([tone, color]) => [
      `${s} :is(.c-${tone}.tl-card,.tl-accent-${tone}){stroke:var(${color})}`,
      // 点の円の class は t-… なので、字の色の決まり（tidy.ts）より強く書く。
      `${s} :is(.tl-pin-${tone},[data-node-id]>circle[class].t-${tone}){fill:var(${color});stroke:none}`,
    ]),
  ].join('');
}

/** 時間割だけの色（整える style に足す）。 */
export function waterfallStyle(s: string): string {
  return [
    `${s} :is(.wf-axis,.wf-grid){stroke:var(--line);fill:none}`,
    `${s} .wf-row-alt{fill:var(--card)}`,
    `${s} [data-waterfall-start]>rect.wf-solid{fill:var(--a);stroke:var(--a);fill-opacity:.75}`,
    `${s} [data-waterfall-status="error"]>rect.wf-solid{fill:var(--ng);stroke:var(--ng)}`,
    `${s} [data-waterfall-status="cancelled"]>rect.wf-solid{fill:var(--mid);stroke:var(--mid)}`,
  ].join('');
}

/** 時間の数を、見せる単位の字にする: 秒は「6 秒」、分は「6:02」（分:秒）、時間は「2 時間 5 分」。0 でない長さは 0 と書かない。 */
export function clock(value: number, show: string): string {
  if (show === '秒') return value > 0 && value < 0.005 ? '0.01 秒未満' : `${Number(value.toFixed(2))} 秒`;
  const total = Math.round(value * 60);
  const [whole, rest] = [Math.floor(total / 60), total % 60];
  if (show === '分' && total === 0 && value > 0) return '1 秒未満';
  if (show === '分') return `${whole}:${String(rest).padStart(2, '0')}`;
  if (total === 0 && value > 0) return '1 分未満';
  return [whole > 0 || rest === 0 ? `${whole} 時間` : '', rest > 0 ? `${rest} 分` : ''].filter(t => t !== '').join(' ');
}

/** 出来事の無い間の長さの字（1 日以上は時間まで、10 分以上は分まで、それより短ければ秒まで）。 */
export function quiet(ms: number): string {
  const seconds = Math.round(ms / 1000);
  const minutes = Math.round(seconds / 60);
  const hours = Math.round(minutes / 60);
  const [big, small, units] = minutes >= 1440
    ? [Math.floor(hours / 24), hours % 24, ['日', '時間']] as const
    : seconds >= 600
      ? [Math.floor(minutes / 60), minutes % 60, ['時間', '分']] as const
      : [Math.floor(seconds / 60), seconds % 60, ['分', '秒']] as const;
  return [big > 0 ? `${big} ${units[0]}` : '', small > 0 || big === 0 ? `${small} ${units[1]}` : ''].filter(t => t !== '').join(' ');
}

/** JSON の meta の、字の欄。 */
function metaText(json: FigureJson, field: string): string {
  const value = (json.meta)?.[field];
  return typeof value === 'string' ? value : '';
}

/** 時間割の、見せる単位（time.ts が JSON の meta に書く）。書き手が直に書いた JSON には無く、その図の字は Archify のまま残す。 */
function shownIn(json: FigureJson): string {
  return metaText(json, 'show');
}

/** 時系列: 長い間の字と、札の title の時刻帯を日本語にし、軸の左に日と時刻帯を書く。 */
export function finishTimeline(svg: string, json: FigureJson): string {
  const raw = metaText(json, 'timezone');
  const zone = raw === '+09:00' ? 'JST' : raw === '' ? 'UTC' : raw;
  let s = svg.replace(/(<g data-timeline-break="" data-break-ms="([0-9]+)") aria-label="[^"]*">([\s\S]*?)<\/g>/g, (_m, head: string, ms: string, body: string) => {
    const text = `≈ ${quiet(Number(ms))}`;
    const width = textWidth(text, LABEL_PX) + 16;
    const chip = /<rect [^>]*\by="([-0-9.]+)"[^>]* height="([0-9.]+)"[^>]*\btl-break-chip\b/.exec(body);
    // 字の中ほどを、札の上下の中ほどに合わせる（字を大きくした分、上へ寄るため）。
    const baseline = Number(chip?.[1]) + Number(chip?.[2]) / 2 + LABEL_PX * 0.38;
    // 札の幅は、中ほどを動かさずに、日本語の字に合わせる。
    const fitted = body
      .replace(/<rect x="([-0-9.]+)"([^>]*?) width="([0-9.]+)"([^>]*\btl-break-chip\b)/, (_r, x: string, mid: string, w: string, tail: string) => `<rect x="${(Number(x) + Number(w) / 2 - width / 2).toFixed(1)}"${mid} width="${width.toFixed(1)}"${tail}`)
      .replace(/(<text [^>]*) y="[-0-9.]+"([^>]*>)[^<]*(<\/text>)/, (_t, open: string, rest: string, close: string) => `${open} y="${baseline.toFixed(1)}"${rest}${text}${close}`);
    return `${head} aria-label="出来事の無い ${quiet(Number(ms))} を省いた">${fitted}</g>`;
  });
  s = s.replace(/(<title>[^<]*) UTC[+-]\d\d:\d\d(<\/title>)/g, (_m, head: string, tail: string) => `${head} ${zone}${tail}`);
  // 日か秒の付いた時刻は、札の幅（Archify が小さい字で決める）に収まるように、補いの字の大きさにする。
  s = s.replace(/(<text [^>]*\btl-time\b[^>]*font-size=")[0-9.]+("[^>]*>(?:\d\d-\d\d |\d\d:\d\d:\d\d<))/g, `$1${SUB_PX}$2`);
  // みな同じ日の時は、軸の目盛りに日が出ない。
  const days = [...new Set([...s.matchAll(/data-timeline-at="\d{4}-(\d\d-\d\d)T/g)].map(m => m[1] ?? ''))];
  const label = days.length === 1 ? `${days[0] ?? ''}（${zone}）` : zone;
  return s.replace(/<g data-timeline-lane=/, lane => `<text x="28" y="92" class="t-muted" font-size="${LABEL_PX}">${label}</text>${lane}`);
}

/** 時間割: 軸の目盛り・棒の長さ・棒の title を、見せる単位の字にする。 */
export function finishWaterfall(svg: string, json: FigureJson): string {
  const show = shownIn(json);
  if (show === '') return svg;
  return svg
    // 軸の目盛り（中ほど揃えの数）。Archify の s・ms は、下書きから作った JSON では見せる単位の数。
    .replace(/(<text [^>]*\bwf-num\b[^>]*text-anchor="middle"[^>]*>)([0-9.,]+) (s|ms)(<\/text>)/g, (_m, open: string, n: string, unit: string, close: string) =>
      `${open}${Number((Number(n.replaceAll(',', '')) / (unit === 'ms' ? 1000 : 1)).toFixed(3))} ${show}${close}`)
    .replace(/<g [^>]*data-waterfall-start="([0-9.]+)"[^>]*data-waterfall-duration="([0-9.]+)"[^>]*>[\s\S]*?<\/g>/g, (bar, start: string, length: string) => bar
      .replace(/<title>[^<]*<\/title>/, () => `<title>${/data-node-label="([^"]*)"/.exec(bar)?.[1] ?? ''} · 始まり ${clock(Number(start), show)} · 長さ ${clock(Number(length), show)}</title>`)
      .replace(/(<text [^>]*\bwf-num\b[^>]*>)[^<]*(<\/text>)/, (_t, open: string, close: string) => `${open}${clock(Number(length), show)}${close}`));
}
