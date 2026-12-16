// Archify に描かせた SVG の扱いの、図の種類（JSON の diagram_type）ごとの違いの表。commands/figure.ts の renderFigure が引く。
import { clearLaneRules } from './clear.ts';
import type { FigureJson } from './fit.ts';
import { finishStates, preparePlaces, prepareStates, prepareTalk, statesStyle, talkStyle, underlayStyle } from './talk-svg.ts';
import { NOTE_SLACK } from './talk.ts';
import { finishTimeline, finishWaterfall, prepareTimeline, prepareWaterfall, timelineStyle, waterfallStyle } from './time-svg.ts';

/** 種類ごとの違い。 */
export interface DrawKind {
  /** 箱の幅を字に合わせて決め直せるか（決め直せない種類は、描く幅が文書の幅を超えたら止まる）。 */
  resizable: boolean
  /** 箱の幅を決め直せない種類で、どこまで縮めて載せてよいか（文書の幅 ÷ 描く幅。これより縮むと、字を大きくし直しても箱に収まらない）。 */
  least: number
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
  /** 注の字の幅の見立てに足す余裕（tidySvg の noteSlack）。 */
  noteSlack: number
  /** 線の字の地を、字の高さに詰めるか（tidySvg の tightMasks）。 */
  tightMasks: boolean
  /** 整えた後の、その種類だけの直し。moved に動かした物を返す。 */
  finish: (svg: string, json: FigureJson) => { svg: string, moved: string[] }
}

/** 決まりの無い種類（書き手が JSON を直に書いた図）。 */
const PLAIN: DrawKind = {
  resizable: false,
  least: 1,
  narrow: '箱の幅を合わせるのは workflow だけ。箱を減らすか、workflow で描いてください',
  prepare: svg => svg,
  center: true,
  notes: () => undefined,
  noteSlack: 0,
  tightMasks: false,
  finish: svg => ({ svg, moved: [] }),
};

const SEQUENCE: DrawKind = { ...PLAIN, notes: json => Array.isArray(json.messages) ? (json.messages as { note?: string }[]).map(m => m.note) : undefined };

/** 下書きから作った図（JSON の meta.drafted）だけの扱い。書き手が JSON を直に書いた同じ種類の図は、DRAWS のまま描く。 */
const DRAFTED: ReadonlyMap<string, DrawKind> = new Map<string, DrawKind>([
  ['sequence', { ...SEQUENCE, noteSlack: NOTE_SLACK, tightMasks: true, narrow: '相手を減らすか、相手の名を短くしてください', prepare: prepareTalk, style: talkStyle }],
  ['lifecycle', { ...PLAIN, least: 0.78, tightMasks: true, narrow: '道の状態を 4 つまで、1 つの状態から分かれる線を 2 つまでにするか、状態の名と線の字を短くしてください', prepare: prepareStates, style: statesStyle, finish: svg => ({ svg: finishStates(svg), moved: [] }) }],
  ['architecture', { ...PLAIN, narrow: '囲みを 3 つまでに減らすか、2 枚に分けてください', prepare: preparePlaces, style: underlayStyle }],
]);

const DRAWS: ReadonlyMap<string, DrawKind> = new Map<string, DrawKind>([
  // clearLaneRules は線の d を workflow の形（L と 8 の Q）で書き直すので、workflow の図だけに当てる。
  ['workflow', { ...PLAIN, resizable: true, finish: svg => clearLaneRules(svg) }],
  ['sequence', SEQUENCE],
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

/** JSON の種類（diagram_type）の扱い。 */
export function drawKind(json: FigureJson): DrawKind {
  const type = json.diagram_type ?? '';
  return (json.meta?.drafted === true ? DRAFTED.get(type) : undefined) ?? DRAWS.get(type) ?? PLAIN;
}
