// Archify に描かせた SVG の扱いの、図の種類（JSON の diagram_type）ごとの違いの表。commands/figure.ts の renderFigure が引く。
import { clearLaneRules } from './clear.ts';
import type { FigureJson } from './fit.ts';

/** 種類ごとの違い。 */
export interface DrawKind {
  /** 箱の幅を字に合わせて決め直せるか（決め直せない種類は、描く幅が文書の幅を超えたら止まる）。 */
  resizable: boolean
  /** 整える時に折り返し直す注（矢印の順）。 */
  notes: (json: FigureJson) => (string | undefined)[] | undefined
  /** 整えた後の、その種類だけの直し。moved に動かした物を返す。 */
  finish: (svg: string) => { svg: string, moved: string[] }
}

/** 決まりの無い種類（書き手が JSON を直に書いた図）。 */
const PLAIN: DrawKind = { resizable: false, notes: () => undefined, finish: svg => ({ svg, moved: [] }) };

const DRAWS: ReadonlyMap<string, DrawKind> = new Map<string, DrawKind>([
  // clearLaneRules は線の d を workflow の形（L と 8 の Q）で書き直すので、workflow の図だけに当てる。
  ['workflow', { ...PLAIN, resizable: true, finish: clearLaneRules }],
  ['sequence', { ...PLAIN, notes: json => Array.isArray(json.messages) ? (json.messages as { note?: string }[]).map(m => m.note) : undefined }],
]);

/** diagram_type の扱い。 */
export function drawKind(type: string): DrawKind {
  return DRAWS.get(type) ?? PLAIN;
}
