// Archify に描かせた SVG の扱いの、図の種類（JSON の diagram_type）ごとの違いの表。commands/figure.ts の renderFigure が引く。
import { clearLaneRules } from './clear.ts';
import type { FigureJson } from './fit.ts';
import { finishTimeline, finishWaterfall, prepareTimeline, prepareWaterfall, timelineStyle, waterfallStyle } from './time-svg.ts';

/** 種類ごとの違い。 */
export interface DrawKind {
  /** 箱の幅を字に合わせて決め直せるか（決め直せない種類は、描く幅が文書の幅を超えたら止まる）。 */
  resizable: boolean
  /** 描く幅が文書の幅を超えて止まる時に、書き手へ出す直し方。 */
  narrow: string
  /** 整える前の直し（Archify が画面用に足す部品を外す）。 */
  prepare: (svg: string, json: FigureJson) => string
  /** その種類だけの色（tidySvg の style）。 */
  style?: (scope: string) => string
  /** 箱の中の字を、箱の中ほどに並べ直すか（tidySvg の center）。 */
  center: boolean
  /** 整える時に折り返し直す注（矢印の順）。 */
  notes: (json: FigureJson) => (string | undefined)[] | undefined
  /** 整えた後の、その種類だけの直し。moved に動かした物を返す。 */
  finish: (svg: string, json: FigureJson) => { svg: string, moved: string[] }
}

/** 決まりの無い種類（書き手が JSON を直に書いた図）。 */
const PLAIN: DrawKind = {
  resizable: false,
  narrow: '箱の幅を合わせるのは workflow だけ。箱を減らすか、workflow で描いてください',
  prepare: svg => svg,
  center: true,
  notes: () => undefined,
  finish: svg => ({ svg, moved: [] }),
};

const DRAWS: ReadonlyMap<string, DrawKind> = new Map<string, DrawKind>([
  // clearLaneRules は線の d を workflow の形（L と 8 の Q）で書き直すので、workflow の図だけに当てる。
  ['workflow', { ...PLAIN, resizable: true, finish: svg => clearLaneRules(svg) }],
  ['sequence', { ...PLAIN, notes: json => Array.isArray(json.messages) ? (json.messages as { note?: string }[]).map(m => m.note) : undefined }],
  ['timeline', {
    ...PLAIN,
    narrow: '帯の名と点の字を短くするか、時の幅を分けて 2 枚にしてください',
    prepare: prepareTimeline,
    style: timelineStyle,
    center: false,
    finish: (svg, json) => ({ svg: finishTimeline(svg, json), moved: [] }),
  }],
  ['waterfall', {
    ...PLAIN,
    narrow: '棒の名を短くしてください',
    prepare: prepareWaterfall,
    style: waterfallStyle,
    center: false,
    finish: (svg, json) => ({ svg: finishWaterfall(svg, json), moved: [] }),
  }],
]);

/** diagram_type の扱い。 */
export function drawKind(type: string): DrawKind {
  return DRAWS.get(type) ?? PLAIN;
}
