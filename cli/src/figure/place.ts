// 置き場所の図の下書き（*.draft）を読み、Archify の JSON（architecture）にする: 何がどこに在るか（囲みと、その中の箱）。
// 書き方は _shared/figures-place.md。箱と囲みの場所は書いた順からここで決める。位置直し（figure nudge）で動かせるのは線だけ（箱を動かすと、囲みの中と外という意味まで変わりうるため）。
import { COLORS, draftError, ID, SEP } from './draft.ts';
import { LABEL_PX, SUB_PX, textWidth } from './fit.ts';
import type { FigureJson } from './fit.ts';
import { BOX_H, Grid, LEFT, MOST_COLUMNS, PAD, routeLinks } from './place-route.ts';
import type { Cell } from './place-route.ts';
import { inOrder, readEdge, unknownHead } from './talk.ts';
import type { Edge } from './talk.ts';
import { linesOf, Once } from './time.ts';
import type { Line, TimeDraft } from './time.ts';

/** 位置の欄（図の意味を変えない、線の欄だけ）。命令がどの線にも labelAt を書き、Archify は labelAt が在ると labelDx・labelDy・labelSegment を見ないので、その 3 つは入れない。 */
export const PLACE_FIELDS = { connections: ['labelAt', 'fromSide', 'toSide', 'via'] } as const;

/** Archify が受けるいちばん小さい図の幅と高さ（余った下の空きは、整える前に preparePlaces が切る）。 */
const LEAST_VIEW = [320, 240] as const;
/** 箱と囲みの左右の余白（字が入る幅は、箱か囲みの幅からこれを引いた物）。 */
const BOX_PAD = 16;

interface Region {
  n: number
  id: string
  label: string
}

interface Box {
  n: number
  /** 下書きの id（`囲み.箱`）。 */
  id: string
  region: string
  label: string
  sublabel: string
  type: string
  /** `\@列,段` で決めた場所（0 から）。 */
  at?: readonly [number, number]
}

type Link = Edge & { n: number };

/** JSON の箱の id。下書きの id に `_` は書けないので、別の箱と重ならない。 */
const jsonId = (id: string): string => id.replace('.', '_');

function readRegion({ n, rest }: Line, regions: readonly Region[]): Region | string {
  const m = /^([^:\s]+):\s*(.*)$/.exec(rest);
  if (m === null) return '囲みの行は「囲み <id>: <名>」';
  const [, id = '', label = ''] = m;
  if (!ID.test(id)) return `囲みの id「${id}」は英小文字で始め、英小文字・数字・- だけ`;
  if (regions.some(r => r.id === id)) return `囲みの id「${id}」を 2 度書いた`;
  if (label === '') return `囲み「${id}」の名が空`;
  return { n, id, label };
}

function readBox({ n, rest }: Line): Box | string {
  const form = '箱 <囲み>.<箱>: 名 | 補い | 色[ | @列,段]';
  const m = /^([^:\s]+):(.*)$/.exec(rest);
  if (m === null) return `箱の行は「${form}」`;
  const [, id = '', body = ''] = m;
  const [region = '', name = '', ...deeper] = id.split('.');
  if (!ID.test(region) || !ID.test(name) || deeper.length > 0) return `箱の id「${id}」は「<囲み>.<箱>」（どちらも英小文字で始め、英小文字・数字・- だけ）`;
  const fields = ` ${body} `.split(SEP).map(f => f.trim());
  if (fields.length < 3 || fields.length > 4) return `箱の欄が ${fields.length} つ（名 | 補い | 色[ | @列,段]。名に「 | 」は書けない）`;
  const [label = '', sublabel = '', color = '', place] = fields;
  if (label === '') return `箱「${id}」の名が空`;
  const type = Object.hasOwn(COLORS, color) ? COLORS[color] : undefined;
  if (type === undefined) return `箱の色「${color}」は ${Object.keys(COLORS).join('・')} のどれか`;
  const box = { n, id, region, label, sublabel, type };
  if (place === undefined) return box;
  const at = /^@(\d{1,2}),(\d{1,2})$/.exec(place);
  if (at === null) return `箱の場所「${place}」は「@列,段」（囲みの中で、左と上から 0 で数える）`;
  return { ...box, at: [Number(at[1]), Number(at[2])] };
}

/** 箱を並べる: 囲みは書いた順に左から、場所の無い箱は囲みの左の列の空いた所へ上から。 */
function arrange(regions: readonly Region[], boxes: readonly Box[], errors: string[]): { cells: Map<string, Cell>, columns: number } {
  const cells = new Map<string, Cell>();
  let columns = 0;
  for (const region of regions) {
    const inside = boxes.filter(b => b.region === region.id);
    const taken = new Map<string, Box>();
    for (const b of inside) {
      if (b.at === undefined) continue;
      const other = taken.get(b.at.join());
      if (other !== undefined) errors.push(`${b.n} 行: 箱「${b.id}」の場所 @${b.at.join()} は、箱「${other.id}」と同じ`);
      taken.set(b.at.join(), b);
    }
    for (const b of inside) {
      let [col, row] = b.at ?? [0, 0];
      if (b.at === undefined) {
        while (taken.has(`0,${row}`)) row += 1;
        col = 0;
        taken.set(`0,${row}`, b);
      }
      cells.set(b.id, { col: columns + col, row, region: region.id });
    }
    columns += Math.max(0, ...inside.map(b => b.at?.[0] ?? 0)) + 1;
  }
  return { cells, columns };
}

/** 置き場所の図の下書きを読む。書き違いは、行の番号つきで並べて止まる。 */
export function readPlaces(text: string): TimeDraft {
  const errors: string[] = [];
  const once = new Once(errors);
  const regions: Region[] = [];
  const boxes: Box[] = [];
  const links: Link[] = [];
  // 書き違えた囲みと箱の id も覚え、それを指す行に「知らない…」を重ねて出さない。
  const badRegions = new Set<string>();
  const badBoxes = new Set<string>();
  const idOf = (rest: string): string => /^[^:\s]+/.exec(rest)?.[0] ?? '';
  for (const line of linesOf(text)) {
    const wrong = (why: string): void => {
      errors.push(`${line.n} 行: ${why}`);
    };
    if (line.head === '題') once.put(line);
    else if (line.head === '囲み') {
      const region = readRegion(line, regions);
      if (typeof region === 'string') {
        wrong(region);
        badRegions.add(idOf(line.rest));
      }
      else regions.push(region);
    }
    else if (line.head === '箱') {
      const box = readBox(line);
      if (typeof box === 'string') wrong(box);
      else if (boxes.some(b => b.id === box.id)) wrong(`箱の id「${box.id}」を 2 度書いた`);
      else if (!regions.some(r => r.id === box.region) && !badRegions.has(box.region)) wrong(`箱が知らない囲み「${box.region}」を指す（囲みの行を先に書く）`);
      else {
        boxes.push(box);
        continue;
      }
      badBoxes.add(idOf(line.rest));
    }
    else if (line.head === '線') {
      const edge = readEdge(line.rest, '置き場所', []);
      if (typeof edge === 'string') wrong(edge);
      else if (edge.from === edge.to) wrong('自分への線は描けない（箱の補いに書く）');
      else {
        const twin = links.find(l => (l.from === edge.from && l.to === edge.to) || (l.from === edge.to && l.to === edge.from));
        if (twin === undefined) links.push({ ...edge, n: line.n });
        else wrong(`箱「${edge.from}」と「${edge.to}」の間の線が 2 本ある（${twin.n} 行）。1 本にまとめて字に両方を書くか、行き来の順が要るなら種類「やりとり」で描く`);
      }
    }
    else errors.push(unknownHead(line, '置き場所', ['題', '囲み', '箱', '線']));
  }
  const title = once.get('題', '題の行が無い');
  if (regions.length === 0 && badRegions.size === 0) errors.push('囲みの行が無い（囲み <id>: <名>）');
  for (const r of regions) {
    if (!boxes.some(b => b.region === r.id) && ![...badBoxes].some(id => id.startsWith(`${r.id}.`))) errors.push(`${r.n} 行: 囲み「${r.id}」に箱が無い（箱 ${r.id}.<箱>: …）`);
  }
  for (const l of links) {
    for (const id of new Set([l.from, l.to])) if (!badBoxes.has(id) && !boxes.some(b => b.id === id)) errors.push(`${l.n} 行: 線が知らない箱「${id}」を指す（箱は「<囲み>.<箱>」）`);
  }
  const { cells, columns } = arrange(regions, boxes, errors);
  if (columns > MOST_COLUMNS) {
    errors.push(regions.length > MOST_COLUMNS
      ? `囲みが ${regions.length} つある。囲みを ${MOST_COLUMNS} つまでに減らすか、2 枚に分ける`
      : `横に ${columns} 列になる（囲みの中の列も数える）。${MOST_COLUMNS} 列までに減らすか、2 枚に分ける`);
  }
  // 並べが決まらないうちは、線の通り道を見ない（直せば消える断りを重ねて出さない）。
  const placed = errors.length === 0;
  const grid = new Grid(columns);
  const { placements, pads, problems } = routeLinks(placed ? links : [], cells, placed ? regions : [], grid);
  errors.push(...problems.map(({ n, why }) => `${n} 行: ${why}`));
  const fits = (n: number, what: string, text: string, px: number, width: number): void => {
    const room = width - BOX_PAD;
    if (textWidth(text, px) > room) errors.push(`${n} 行: ${what}「${text}」が${what.startsWith('囲み') ? '囲み' : '箱'}に入らない（全角で ${Math.floor(room / px)} 字まで）`);
  };
  for (const r of regions) {
    const cols = [...cells.values()].filter(c => c.region === r.id).map(c => c.col);
    if (placed) fits(r.n, `囲み「${r.id}」の名`, r.label, SUB_PX, grid.x(Math.max(...cols)) + grid.width - grid.x(Math.min(...cols)) + 2 * PAD);
  }
  for (const b of boxes) {
    fits(b.n, `箱「${b.id}」の名`, b.label, LABEL_PX, grid.width);
    fits(b.n, `箱「${b.id}」の補い`, b.sublabel, SUB_PX, grid.width);
  }
  if (errors.length > 0) throw draftError(inOrder(errors));
  const bottom = Math.max(...[...cells.values()].map(c => grid.y(c.row))) + BOX_H;
  return {
    json: {
      schema_version: 1,
      diagram_type: 'architecture',
      meta: { title, output: 'x.html', drafted: true, viewBox: [Math.max(LEAST_VIEW[0], grid.x(columns - 1) + grid.width + LEFT), Math.max(LEAST_VIEW[1], bottom + LEFT)] },
      components: boxes.map(({ id, type, label, sublabel }) => {
        const { col, row } = cells.get(id) ?? { col: 0, row: 0 };
        return { id: jsonId(id), type, label, ...(sublabel === '' ? {} : { sublabel }), pos: [grid.x(col), grid.y(row)], size: [grid.width, BOX_H] };
      }),
      boundaries: regions.map(r => ({ kind: 'region', label: r.label, wraps: boxes.filter(b => b.region === r.id).map(b => jsonId(b.id)), pad: pads.get(r.id) ?? PAD })),
      connections: links.map(({ from, to, label }, i) => ({ id: `c${i + 1}`, from: jsonId(from), to: jsonId(to), label, ...placements[i] })),
    },
    summary: `囲み ${regions.length}・箱 ${boxes.length}・線 ${links.length}`,
  };
}

/** 図の高さ（いちばん下の箱から決める）。 */
export function placesHeight(json: FigureJson): number {
  const { components = [] } = json as { components?: { pos: [number, number], size: [number, number] }[] };
  return Math.max(...components.map(c => c.pos[1] + c.size[1])) + LEFT;
}

/** 置き場所の図の JSON の意味を、人の読む行にする（線の位置の欄は出さない）。 */
export function placeMeaning(json: FigureJson): string[] {
  type Row = Record<string, unknown>;
  const j = json as { meta?: Row, components?: Row[], boundaries?: Row[], connections?: Row[] };
  const s = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : v === undefined ? '' : JSON.stringify(v));
  return [
    `題: ${s(j.meta?.title)}`,
    ...(j.boundaries ?? []).map(b => `囲み ${s(b.label)}: ${Array.isArray(b.wraps) ? b.wraps.map(s).join('・') : ''}（${s(b.kind)}・余白 ${s(b.pad)}）`),
    ...(j.components ?? []).map(c => `箱 ${s(c.id)}: ${s(c.label)} | ${s(c.sublabel)} | ${s(c.type)}（場所 ${s(c.pos)}・大きさ ${s(c.size)}）`),
    ...(j.connections ?? []).map(c => `線 ${s(c.id)}: ${s(c.from)} -> ${s(c.to)}: ${s(c.label)}`),
  ];
}
