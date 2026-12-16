// 置き場所の図の下書き（*.draft）を読み、Archify の JSON（architecture）にする: 何がどこに在るか（囲みと、その中の箱）。
// 書き方は _shared/figures-place.md。箱と囲みの場所は書いた順からここで決める。位置直し（figure nudge）で動かせるのは線だけ（箱を動かすと、囲みの中と外という意味まで変わりうるため）。
import { COLORS, draftError, ID, SEP } from './draft.ts';
import { LABEL_PX, SUB_PX, textWidth } from './fit.ts';
import type { FigureJson } from './fit.ts';
import { inOrder, readEdge, unknownHead } from './talk.ts';
import type { Edge } from './talk.ts';
import { linesOf, Once } from './time.ts';
import type { Line, TimeDraft } from './time.ts';

/** 位置の欄（図の意味を変えない、線の欄だけ）。 */
export const PLACE_FIELDS = { connections: ['labelAt', 'labelDx', 'labelDy', 'labelSegment', 'fromSide', 'toSide', 'route', 'via'] } as const;

/** 横に並べられる列の数（囲みの列の合わせ）。4 列にすると、箱の名と線の字が文書の幅に収まらない。 */
const MOST_COLUMNS = 3;
/** 箱の高さと、上下の箱の間。 */
const BOX_H = 54;
const ROW_GAP = 60;
/** いちばん左の箱の x と、いちばん上の箱の y。 */
const LEFT = 40;
const TOP = 56;
/** 箱から囲みの枠線まで（脇を通る線が在る囲みは広くする）。 */
const PAD = 14;
const WIDE_PAD = 32;
/** 脇を通る線の、箱からの離れ。 */
const ASIDE = 18;
/** 幹（同じ箱から出る線の、縦の所）どうしの間。 */
const TRACK = 10;
/** 線の字と、枠線・幹の間。 */
const LABEL_GAP = 4;
/** 箱の左右の余白（名と補いが入る幅は、箱の幅からこれを引いた物）。 */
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

/** 並べた箱（列は図の全体で左から数える）。 */
interface Cell {
  col: number
  row: number
  region: string
}

/** 線の位置の欄。 */
type Placement = Partial<Record<(typeof PLACE_FIELDS.connections)[number], unknown>>;

/** 線の通り道: 位置の欄と、字の入る幅。 */
interface Way {
  placement: Placement
  /** 線の字が枠線・幹・箱に載らない幅。 */
  room: number
}

/** JSON の箱の id。下書きの id に `_` は書けないので、別の箱と重ならない。 */
const jsonId = (id: string): string => id.replace('.', '_');

/** 線の字の幅（整えた後の字の大きさで見積もる）。 */
const labelWidth = (link: Link): number => textWidth(link.label, LABEL_PX);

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

/** 図の寸法（列の数で決まる）。 */
class Grid {
  readonly width: number;
  readonly gap: number;

  constructor(columns: number) {
    // 3 列で文書の幅（760）ちょうど。列が少なければ、箱も間も広く取る。
    [this.width, this.gap] = columns >= MOST_COLUMNS ? [140, 130] : [180, 160];
  }

  x(col: number): number {
    return LEFT + col * (this.width + this.gap);
  }

  y(row: number): number {
    return TOP + row * (BOX_H + ROW_GAP);
  }

  middle(row: number): number {
    return this.y(row) + BOX_H / 2;
  }
}

/** Archify が受けるいちばん狭い幅。 */
const LEAST_WIDTH = 320;

/** 列の間を渡る線の、片側の箱に集まる組（幹を 1 本で描く）。 */
interface Trunk {
  /** 幹の側の箱が、間の左に在るか。 */
  left: boolean
  /** 線が、幹の側の箱から出るか（入るなら false）。 */
  outward: boolean
  row: number
  links: { index: number, row: number }[]
}

/**
 * 隣の列へ渡る線の通り道。1 つの箱に集まる線は幹を 1 本にし、字は、線が 1 本だけ届く箱の手前に置く（線の根元が並んで読めなくなるのと、字が枠線に載るのを避ける）。
 * 幹にまとめられない線（両端とも、ほかの線と同じ側を使う・向きが混ざる）は、Archify に任せる。
 */
function crossColumn(col: number, links: readonly Link[], cells: ReadonlyMap<string, Cell>, grid: Grid, pads: ReadonlyMap<string, number>, ways: Way[]): void {
  const padAt = (side: number): number => Math.max(PAD, ...[...cells.values()].filter(c => c.col === side).map(c => pads.get(c.region) ?? PAD));
  const [start, end] = [grid.x(col) + grid.width, grid.x(col + 1)];
  const [from, to] = [start + padAt(col), end - padAt(col + 1)];
  const across = links.flatMap((link, index) => {
    const [a, b] = [cells.get(link.from), cells.get(link.to)];
    if (a === undefined || b === undefined || Math.min(a.col, b.col) !== col || Math.abs(a.col - b.col) !== 1) return [];
    const forward = a.col < b.col;
    ways[index] = { placement: { fromSide: forward ? 'right' : 'left', toSide: forward ? 'left' : 'right' }, room: to - from - LABEL_GAP };
    return [{ index, forward, left: forward ? link.from : link.to, right: forward ? link.to : link.from }];
  });
  const count = (side: 'left' | 'right', id: string): number => across.filter(a => a[side] === id).length;
  const trunks = new Map<string, Trunk>();
  for (const a of across) {
    const left = count('right', a.right) === 1;
    if (!left && count('left', a.left) !== 1) continue;
    const [hub, leaf] = left ? [a.left, a.right] : [a.right, a.left];
    // 同じ箱から出る線と、そこへ入る線が混ざると、幹の矢じりがどちらの物か読めない。
    if (across.some(b => b[left ? 'left' : 'right'] === hub && b.forward !== a.forward)) continue;
    const key = `${left} ${hub}`;
    const trunk = trunks.get(key) ?? { left, outward: a.forward === left, row: cells.get(hub)?.row ?? 0, links: [] };
    trunk.links.push({ index: a.index, row: cells.get(leaf)?.row ?? 0 });
    trunks.set(key, trunk);
  }
  const placed: { row: number, from: number, to: number }[] = [];
  const tracks = { left: 0, right: 0 };
  for (const trunk of [...trunks.values()].sort((a, b) => a.row - b.row)) {
    const side = trunk.left ? 'left' : 'right';
    const x = trunk.left ? from + TRACK * (tracks.left + 1) : to - TRACK * (tracks.right + 1);
    const near = { row: trunk.row, from: Math.min(x, trunk.left ? start : end), to: Math.max(x, trunk.left ? start : end) };
    const runs = [near, ...trunk.links.map(l => ({ row: l.row, from: trunk.left ? x : start, to: trunk.left ? end : x }))];
    // 別の幹と同じ段の横の線が重なるなら、まとめずに Archify に任せる。
    if (runs.some(r => placed.some(p => p.row === r.row && p.from < r.to && r.from < p.to))) continue;
    placed.push(...runs);
    if (trunk.links.some(l => l.row !== trunk.row)) tracks[side] += 1;
    for (const { index, row } of trunk.links) {
      const link = links[index];
      const way = ways[index];
      if (link === undefined || way === undefined) continue;
      const { placement } = way;
      const half = labelWidth(link) / 2 + TRACK;
      const alone = trunk.links.length === 1 && row === trunk.row;
      placement.labelAt = [Math.round(alone ? (from + to) / 2 : trunk.left ? to - half : from + half), grid.middle(row) - (alone ? 8 : -4)];
      if (!alone) way.room = (trunk.left ? to - x : x - from) - TRACK - LABEL_GAP;
      if (row === trunk.row) continue;
      const via = [[x, grid.middle(trunk.row)], [x, grid.middle(row)]];
      placement.via = trunk.outward ? via : via.reverse();
    }
  }
}

/** 線ごとの通り道を決める。 */
function route(links: readonly Link[], cells: ReadonlyMap<string, Cell>, columns: number): { grid: Grid, ways: Way[], pads: Map<string, number> } {
  const grid = new Grid(columns);
  const ways: Way[] = links.map(() => ({ placement: {}, room: grid.width }));
  const pads = new Map<string, number>();
  const lanes = new Set<number>();
  for (const [index, link] of links.entries()) {
    const [from, to] = [cells.get(link.from), cells.get(link.to)];
    if (from === undefined || to === undefined || from.col !== to.col) continue;
    const [upper, lower] = [Math.min(from.row, to.row), Math.max(from.row, to.row)];
    const between = [...cells.values()].some(c => c.col === from.col && c.row > upper && c.row < lower);
    if (!between) {
      ways[index] = { placement: { labelAt: [Math.round(grid.x(from.col) + grid.width / 2 + 10 + labelWidth(link) / 2), (grid.y(upper) + BOX_H + grid.y(lower)) / 2 + 4] }, room: grid.width / 2 + PAD - 10 - LABEL_GAP };
      continue;
    }
    // 間に箱が在る線は、図の外の側の、箱と枠線の間を通す（1 つの列に 1 本）。
    const side = from.col === columns - 1 ? 'right' : from.col === 0 ? 'left' : undefined;
    if (side === undefined || lanes.has(from.col)) continue;
    lanes.add(from.col);
    pads.set(from.region, WIDE_PAD);
    const x = side === 'right' ? grid.x(from.col) + grid.width + ASIDE : grid.x(from.col) - ASIDE;
    // 字は、線の内側（枠線と反対の側）の、箱の間に置く。
    const inward = (labelWidth(link) / 2 + 10) * (side === 'right' ? -1 : 1);
    ways[index] = { room: grid.width, placement: { fromSide: side, toSide: side, via: [[x, grid.middle(from.row)], [x, grid.middle(to.row)]], labelAt: [Math.round(x + inward), grid.y(to.row) + (to.row > from.row ? -ROW_GAP / 2 : BOX_H + ROW_GAP / 2) + 4] } };
  }
  for (let col = 0; col < columns - 1; col += 1) crossColumn(col, links, cells, grid, pads, ways);
  return { grid, ways, pads };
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
  const { grid, ways, pads } = route(links, cells, columns);
  for (const b of boxes) {
    const room = grid.width - BOX_PAD;
    if (textWidth(b.label, LABEL_PX) > room) errors.push(`${b.n} 行: 箱「${b.id}」の名「${b.label}」が箱に入らない（全角で ${Math.floor(room / LABEL_PX)} 字まで）`);
    if (textWidth(b.sublabel, SUB_PX) > room) errors.push(`${b.n} 行: 箱「${b.id}」の補い「${b.sublabel}」が箱に入らない（全角で ${Math.floor(room / SUB_PX)} 字まで）`);
  }
  for (const [i, l] of links.entries()) {
    const room = ways[i]?.room ?? 0;
    if (labelWidth(l) > room) errors.push(`${l.n} 行: 線の字「${l.label}」が長い（「${l.from}」と「${l.to}」の間は、全角で ${Math.floor(room / LABEL_PX)} 字まで。長い説明は箱の補いか本文に移す）`);
  }
  if (errors.length > 0) throw draftError(inOrder(errors));
  const bottom = Math.max(...[...cells.values()].map(c => grid.y(c.row))) + BOX_H;
  return {
    json: {
      schema_version: 1,
      diagram_type: 'architecture',
      meta: { title, output: 'x.html', drafted: true, viewBox: [Math.max(LEAST_WIDTH, grid.x(columns - 1) + grid.width + LEFT), bottom + LEFT] },
      components: boxes.map(({ id, type, label, sublabel }) => {
        const { col, row } = cells.get(id) ?? { col: 0, row: 0 };
        return { id: jsonId(id), type, label, ...(sublabel === '' ? {} : { sublabel }), pos: [grid.x(col), grid.y(row)], size: [grid.width, BOX_H] };
      }),
      boundaries: regions.map(r => ({ kind: 'region', label: r.label, wraps: boxes.filter(b => b.region === r.id).map(b => jsonId(b.id)), pad: pads.get(r.id) ?? PAD })),
      connections: links.map(({ from, to, label }, i) => ({ id: `c${i + 1}`, from: jsonId(from), to: jsonId(to), label, ...ways[i]?.placement })),
    },
    summary: `囲み ${regions.length}・箱 ${boxes.length}・線 ${links.length}`,
  };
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
