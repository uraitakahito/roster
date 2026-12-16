// 置き場所の図の線の通り道と、線の字の場所を決める（箱の並べは place.ts）。
// Archify に任せると、同じ間を通る線がどれも真ん中の 1 本に重なり、別のつながりに見える。だから、曲がる所をみなここで決め、
// つながりの無い線どうしが同じ所を通る・字がほかの線に載る並べしか無ければ、描かずに行の番号つきで断る。
// Archify は、曲がる所を書いた線を、箱の辺の真ん中にしか付けない（辺の別の高さから出すことはできない）。
import { SUB_PX, textWidth } from './fit.ts';

/** 箱の高さと、上下の箱の間。 */
export const BOX_H = 54;
const ROW_GAP = 60;
/** いちばん左の箱の x と、いちばん上の箱の y。 */
export const LEFT = 40;
const TOP = 56;
/** 横に並べられる列の数（囲みの列の合わせ）。4 列にすると、箱の名と線の字が文書の幅に収まらない。 */
export const MOST_COLUMNS = 3;
/** 箱から囲みの枠線まで（脇を通る線が在る囲みは広くする）。 */
export const PAD = 14;
const WIDE_PAD = 32;
/** 箱から、囲みの上の枠線まで（名の分だけ、余白より広い）・下の枠線まで・名の字の上と下の端まで。 */
const HEAD = 24;
const FOOT = 20;
const NAME = [20, 4] as const;
/** 囲みの枠線と、並んで走る線の間。 */
const CLEAR = 10;
/** 脇を通る線の、箱からの離れ。 */
const ASIDE = 18;
/** 並んだ縦の線どうしの間。 */
const TRACK = 10;
/** 線の字と、枠線・縦の線の間。 */
const LABEL_GAP = 4;
/** これより近い平行な線は、同じ所を通ると見る。 */
const SAME = 6;
/** 1 つの間で、縦の線の順を試す数の上限（5 本の並べ替えまで）。 */
const MOST_ORDERS = 120;
/** 図の全体で、線どうしを見比べる数の上限。越えたら、そこまででいちばん重なりの少ない物で終える。 */
const MOST_COMPARES = 400_000;

/** 図の中の点（x, y）。 */
export type Point = readonly [number, number];
/** 線が出入りする、箱の辺。 */
export type Side = 'left' | 'right' | 'top' | 'bottom';

/** 並べた箱（列は図の全体で左から数える）。 */
export interface Cell {
  col: number
  row: number
  region: string
}

/** 囲みの id と名。 */
export interface Region {
  id: string
  label: string
}

/** 下書きの線（`n` は行の番号）。 */
export interface Link {
  n: number
  from: string
  to: string
  label: string
}

/** 命令が決める線の位置の欄。 */
export interface Placement {
  fromSide?: Side
  toSide?: Side
  via?: Point[]
  labelAt?: Point
}

/** 並べを直さないと描けない所。 */
export interface Problem {
  n: number
  why: string
  /** 線どうしの重なりが在る間は出さない断りか（線を直せば、たいてい一緒に消える）。 */
  minor?: true
}

/** 線の字の場所の候補: 字の真ん中の x・字の下の線の y・字の入る幅。 */
interface Spot {
  x: number
  y: number
  room: number
}

/** 線の通り道。`spots` は字の場所の候補（先の物ほどよい）。 */
interface Way {
  points: Point[]
  fromSide: Side
  toSide: Side
  spots: Spot[]
}

/** 隣り合う 2 つの列の間を渡る線。 */
interface Across {
  index: number
  /** 左から右へ向かうか。 */
  forward: boolean
  /** 左右の端を見分ける名（同じ名の端に集まる線は、幹を 1 本にする）。 */
  left: string
  right: string
  /** 左右の端から、縦の線までの通り道（外側から順）。 */
  leftEnd: Point[]
  rightEnd: Point[]
  /** 上下の辺から出す端。 */
  escaped?: { end: 'left' | 'right', side: 'top' | 'bottom' }
  /** 1 つ隣の間で曲がり、ここはまっすぐ通るだけの線か。 */
  pass: boolean
}

/** 1 本の縦の線にまとめる組。 */
interface Trunk {
  left: boolean
  /** 1 本だけの組は、縦の線を左右のどちらにも寄せられる。 */
  single: boolean
  row: number
  bends: boolean
  links: Across[]
}

const labelWidth = (label: string): number => textWidth(label, SUB_PX);
const yOf = (end: readonly Point[]): number => end.at(-1)?.[1] ?? 0;

/** 図の寸法（列の数で決まる）。 */
export class Grid {
  readonly columns: number;
  readonly width: number;
  readonly gap: number;

  constructor(columns: number) {
    this.columns = columns;
    // 3 列で文書の幅（760）ちょうど。列が少なければ、箱も間も広く取る。
    [this.width, this.gap] = columns >= MOST_COLUMNS ? [140, 130] : [180, 160];
  }

  /** 列の、箱の左の端。 */
  x(col: number): number {
    return LEFT + col * (this.width + this.gap);
  }

  /** 列の、箱の真ん中（横）。 */
  center(col: number): number {
    return this.x(col) + this.width / 2;
  }

  /** 段の、箱の上の端。 */
  y(row: number): number {
    return TOP + row * (BOX_H + ROW_GAP);
  }

  /** 段の、箱の真ん中（縦）。 */
  middle(row: number): number {
    return this.y(row) + BOX_H / 2;
  }

  /** その段の上（-1）か下（1）の、箱の間の真ん中。 */
  between(row: number, way: -1 | 1): number {
    return way < 0 ? this.y(row) - ROW_GAP / 2 : this.y(row) + BOX_H + ROW_GAP / 2;
  }
}

/** 候補を 1 つずつ選んだ組を、先の候補から順に返す。 */
function* choices<T>(lists: readonly (readonly T[])[]): Generator<T[]> {
  const [first, ...rest] = lists;
  if (first === undefined) {
    yield [];
    return;
  }
  for (const item of first) for (const tail of choices(rest)) yield [item, ...tail];
}

/** 並べ替えを、元の順から返す。 */
function* orders<T>(items: readonly T[]): Generator<T[]> {
  if (items.length === 0) yield [];
  for (const [i, item] of items.entries()) for (const tail of orders(items.filter((_, j) => j !== i))) yield [item, ...tail];
}

const segments = (points: readonly Point[]): [Point, Point][] => points.slice(1).map((p, i) => [points[i] ?? p, p]);

/** 2 つの区切りが、同じ所を並んで通るか（交わるだけなら含めない）。 */
function along([a, b]: [Point, Point], [c, d]: [Point, Point]): boolean {
  return ([0, 1] as const).some((axis) => {
    const other = axis === 0 ? 1 : 0;
    if (a[other] !== b[other] || c[other] !== d[other] || Math.abs(a[other] - c[other]) >= SAME) return false;
    return Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) > Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
  });
}

/** 同じ箱から出る・同じ箱へ入る線は、途中まで 1 本に重なってよい（1 本の幹に見える）。 */
const joined = (a: Link, b: Link): boolean => a.from === b.from || a.to === b.to;

type Rect = readonly [left: number, top: number, right: number, bottom: number];
const hits = (a: Rect, b: Rect): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const rectOf = ([a, b]: [Point, Point]): Rect => [Math.min(a[0], b[0]) - 1, Math.min(a[1], b[1]) - 1, Math.max(a[0], b[0]) + 1, Math.max(a[1], b[1]) + 1];

const REORDER = '箱の書く順か @列,段 を替えて、線が入れ違わないようにする。それでも重なるなら、線をまとめるか 2 枚に分ける';

/** 線の字の場所を候補から選び、重なりを集める。 */
function check(links: readonly Link[], ways: ReadonlyMap<number, Way>, boxes: readonly Rect[], names: readonly { label: string, rect: Rect }[]): { spots: Map<number, Spot>, problems: Problem[] } {
  const problems: Problem[] = [];
  const spots = new Map<number, Spot>();
  const taken = new Map<number, Rect>();
  const all = [...ways].flatMap(([index, way]) => {
    const link = links[index];
    return link === undefined ? [] : [{ index, link, way, lines: segments(way.points) }];
  });
  for (const [i, a] of all.entries()) {
    const other = all.slice(0, i).find(b => !joined(a.link, b.link) && a.lines.some(s => b.lines.some(t => along(s, t))));
    if (other !== undefined) problems.push({ n: a.link.n, why: `線「${a.link.from}」→「${a.link.to}」が、${other.link.n} 行の線と同じ所を通り、見分けられない（${REORDER}）` });
    const name = names.find(r => a.lines.some(s => hits(r.rect, rectOf(s))));
    if (name !== undefined) problems.push({ n: a.link.n, why: `線「${a.link.from}」→「${a.link.to}」が、囲みの名「${name.label}」を貫く（囲みの名を短くするか、箱の書く順か @列,段 を替える）` });
  }
  for (const { index, link, way, lines } of all) {
    const half = labelWidth(link.label) / 2;
    const rect = ({ x, y }: Spot): Rect => [x - half, y - SUB_PX, x + half, y + 2];
    const blocker = (spot: Spot): string | undefined => {
      const r = rect(spot);
      if (boxes.some(b => hits(r, b))) return '箱';
      if (names.some(b => hits(r, b.rect))) return '囲みの名';
      const line = all.find(o => o.index !== index && o.lines.some(s => hits(r, rectOf(s))));
      if (line !== undefined) return `${line.link.n} 行の線`;
      const label = [...taken].find(([, t]) => hits(r, t));
      return label === undefined ? undefined : `${links[label[0]]?.n ?? 0} 行の線の字`;
    };
    const fits = way.spots.filter(s => half * 2 <= s.room);
    const spot = fits.find(s => blocker(s) === undefined) ?? fits[0] ?? way.spots[0];
    if (spot === undefined || lines.length === 0) continue;
    const on = blocker(spot);
    spots.set(index, spot);
    taken.set(index, rect(spot));
    if (fits.length === 0) {
      const room = Math.max(0, ...way.spots.map(s => s.room));
      problems.push({ n: link.n, why: room < SUB_PX ? `線の字「${link.label}」の入る所が無い（${REORDER}）` : `線の字「${link.label}」が長い（「${link.from}」と「${link.to}」の間は、全角で ${Math.floor(room / SUB_PX)} 字まで。長い説明は箱の補いか本文に移す）` });
      continue;
    }
    if (on !== undefined) problems.push({ n: link.n, why: `線の字「${link.label}」が、${on}に載る（${REORDER}）`, minor: true });
  }
  return { spots, problems };
}

/** 1 つの図の、線の通り道を決める。 */
class Router {
  readonly pads = new Map<string, number>();
  readonly ways = new Map<number, Way>();
  private readonly links: readonly Link[];
  private readonly cells: ReadonlyMap<string, Cell>;
  private readonly grid: Grid;
  private readonly lastRow: number;
  private readonly regions: readonly Region[];
  private readonly boxes: readonly Rect[];
  private readonly budget: { left: number };

  constructor(links: readonly Link[], cells: ReadonlyMap<string, Cell>, regions: readonly Region[], grid: Grid, budget: { left: number }) {
    this.budget = budget;
    this.regions = regions;
    this.boxes = [...cells.values()].map((c): Rect => [grid.x(c.col), grid.y(c.row), grid.x(c.col) + grid.width, grid.y(c.row) + BOX_H]);
    this.links = links;
    this.cells = cells;
    this.grid = grid;
    this.lastRow = Math.max(0, ...[...cells.values()].map(c => c.row));
  }

  /** 今の通り道（`more` を足して）の重なりを集める。見比べた数を上限から引く。 */
  check(more: ReadonlyMap<number, Way> = new Map()): ReturnType<typeof check> {
    this.budget.left -= this.links.length ** 2;
    return check(this.links, new Map([...this.ways, ...more]), this.boxes, this.regions.map(r => ({ label: r.label, rect: this.nameOf(r) })));
  }

  /** 囲みの名の場所（Archify が、左の上の箱のすぐ上に置く。幅は字の 1.1 倍と左右の余白）。 */
  private nameOf({ id, label }: Region): Rect {
    const inside = [...this.cells.values()].filter(c => c.region === id);
    const left = this.grid.x(Math.min(...inside.map(c => c.col))) - (this.pads.get(id) ?? PAD) + 4;
    const top = this.grid.y(Math.min(...inside.map(c => c.row)));
    return [left, top - NAME[0], left + labelWidth(label) * 1.1 + 8, top - NAME[1]];
  }

  /** 箱の上下の辺から出した線が、列 `cols`（初めと終わり）の上を横へ走る高さ: 段 `upper` とその下の段の間で、渡る囲みの枠線から離す。 */
  private level(upper: number, cols: readonly [number, number]): number {
    let [top, bottom] = [0, ROW_GAP];
    for (const { id } of this.regions) {
      const inside = [...this.cells.values()].filter(c => c.region === id);
      if (!inside.some(c => c.col >= cols[0] && c.col <= cols[1])) continue;
      const rows = inside.map(c => c.row);
      if (Math.max(...rows) === upper) top = FOOT;
      if (Math.min(...rows) === upper + 1) bottom = Math.min(bottom, ROW_GAP - Math.max(HEAD, this.pads.get(id) ?? PAD));
    }
    const middle = bottom - top < 2 * CLEAR ? (top + bottom) / 2 : Math.min(Math.max(ROW_GAP / 2, top + CLEAR), bottom - CLEAR);
    return this.grid.y(upper) + BOX_H + middle;
  }

  private ends(index: number): [Cell, Cell] | undefined {
    const link = this.links[index];
    const [from, to] = [this.cells.get(link?.from ?? ''), this.cells.get(link?.to ?? '')];
    return from === undefined || to === undefined ? undefined : [from, to];
  }

  /** 同じ列の箱を結ぶ線。`lanes` は、間に箱が在る線の通る側。 */
  inColumn(lanes: ReadonlyMap<number, 'left' | 'right'>): void {
    const { grid, links } = this;
    const laneOf = (col: number): ('left' | 'right')[] => [...lanes].filter(([i]) => this.ends(i)?.[0].col === col).map(([, side]) => side);
    const steps = links.flatMap((_, index) => {
      const ends = this.ends(index);
      return ends === undefined || ends[0].col !== ends[1].col || lanes.has(index) ? [] : [{ index, from: ends[0], to: ends[1] }];
    });
    for (const { index, from, to } of steps) {
      const down = from.row < to.row;
      const [upper, lower] = down ? [from, to] : [to, from];
      const points: Point[] = [[grid.center(from.col), grid.y(upper.row) + BOX_H], [grid.center(from.col), grid.y(lower.row)]];
      // 右の脇を通る線が在る列では、字を左に置いて、脇の線の字と分け合う。
      const sides = laneOf(from.col);
      const way = sides.includes('right') && !sides.includes('left') ? -1 : 1;
      this.ways.set(index, {
        points: down ? points : points.reverse(),
        fromSide: down ? 'bottom' : 'top',
        toSide: down ? 'top' : 'bottom',
        spots: [{ x: grid.center(from.col) + way * (10 + labelWidth(links[index]?.label ?? '') / 2), y: (grid.y(upper.row) + BOX_H + grid.y(lower.row)) / 2 + 4, room: grid.width / 2 + PAD - 10 - LABEL_GAP }],
      });
    }
    for (const [index, side] of lanes) {
      const ends = this.ends(index);
      if (ends === undefined) continue;
      const [from, to] = ends;
      this.pads.set(from.region, WIDE_PAD);
      const edge = side === 'right' ? grid.x(from.col) + grid.width : grid.x(from.col);
      const x = side === 'right' ? edge + ASIDE : edge - ASIDE;
      // 字は、線の内側（枠線と反対の側）の、箱の間に置く。そこに縦の線も在れば、真ん中までで止める。
      const inward = (labelWidth(this.links[index]?.label ?? '') / 2 + 10) * (side === 'right' ? -1 : 1);
      const y = grid.between(to.row, to.row > from.row ? -1 : 1);
      const shared = steps.some(s => s.from.col === from.col && Math.min(grid.y(s.from.row), grid.y(s.to.row)) < y && y < Math.max(grid.y(s.from.row), grid.y(s.to.row)));
      this.ways.set(index, {
        points: [[edge, grid.middle(from.row)], [x, grid.middle(from.row)], [x, grid.middle(to.row)], [edge, grid.middle(to.row)]],
        fromSide: side,
        toSide: side,
        spots: [{ x: x + inward, y: y + 4, room: (shared ? grid.width / 2 : grid.width) + ASIDE - 10 - LABEL_GAP }],
      });
    }
  }

  /** 列の間 `col` を渡る線。`bends` は、列を 1 つ飛ばす線が曲がる間。 */
  private across(col: number, bends: ReadonlyMap<number, number>): Across[] {
    const { grid } = this;
    const found = this.links.flatMap((link, index): Across[] => {
      const ends = this.ends(index);
      if (ends === undefined) return [];
      const forward = ends[0].col < ends[1].col;
      const [a, b] = forward ? ends : [ends[1], ends[0]];
      const [left, right] = forward ? [link.from, link.to] : [link.to, link.from];
      if (a.col === b.col || a.col > col || b.col <= col) return [];
      const at = { index, forward, left, right, leftEnd: [[grid.x(a.col) + grid.width, grid.middle(a.row)]] as Point[], rightEnd: [[grid.x(b.col), grid.middle(b.row)]] as Point[], pass: false };
      const bend = bends.get(index) ?? a.col;
      if (bend === col) return [at];
      // 曲がる間は別に在り、ここはまっすぐ通る: 左で曲がったなら右の箱の段、右で曲がるなら左の箱の段。
      return bend < col ? [{ ...at, pass: true, left: `${index}`, leftEnd: at.rightEnd }] : [{ ...at, pass: true, right: `${index}`, rightEnd: at.leftEnd }];
    });
    for (const side of ['left', 'right'] as const) for (const id of new Set(found.map(a => a[side]))) this.escape(found.filter(a => a[side] === id), side, col);
    return found;
  }

  /** 同じ箱の同じ側に、出る線と入る線が混ざると、矢じりがどちらの物か読めない。少ない方の向きを、箱の上下の辺から出す。 */
  private escape(group: readonly Across[], end: 'left' | 'right', col: number): void {
    const { grid } = this;
    const id = group[0]?.[end] ?? '';
    const hub = this.cells.get(id);
    const ways = [group.filter(a => a.forward), group.filter(a => !a.forward)];
    if (hub === undefined || ways.some(w => w.length === 0)) return;
    const far = end === 'left' ? 'rightEnd' : 'leftEnd';
    const flat = (w: readonly Across[]): number => w.filter(a => a.pass || a.escaped !== undefined || yOf(a[far]) === grid.middle(hub.row)).length;
    const [few = []] = ways.sort((a, b) => flat(a) - flat(b) || a.length - b.length);
    for (const a of few) {
      if (a.pass || a.escaped !== undefined) continue;
      const up = yOf(a[far]) < grid.middle(hub.row) || (yOf(a[far]) === grid.middle(hub.row) && hub.row === this.lastRow);
      if (up ? hub.row === 0 : hub.row === this.lastRow) continue;
      const y = this.level(up ? hub.row - 1 : hub.row, end === 'left' ? [hub.col, col] : [col + 1, hub.col]);
      a[end] = `${a.index}`;
      a[end === 'left' ? 'leftEnd' : 'rightEnd'] = [[grid.center(hub.col), up ? grid.y(hub.row) : grid.y(hub.row) + BOX_H], [grid.center(hub.col), y]];
      a.escaped = { end, side: up ? 'top' : 'bottom' };
    }
  }

  /** 隣の列へ渡る線の通り道: 1 つの箱に集まる線は幹を 1 本にし、幹の順を、重なりが無くなるまで替えてみる。 */
  inGap(col: number, bends: ReadonlyMap<number, number>): void {
    const { grid } = this;
    const padAt = (side: number): number => Math.max(PAD, ...[...this.cells.values()].filter(c => c.col === side).map(c => this.pads.get(c.region) ?? PAD));
    const [from, to] = [grid.x(col) + grid.width + padAt(col), grid.x(col + 1) - padAt(col + 1)];
    const across = this.across(col, bends);
    const trunks = new Map<string, Trunk>();
    for (const a of across) {
      const [lefts, rights] = [across.filter(b => b.left === a.left).length, across.filter(b => b.right === a.right).length];
      const left = rights === 1 || lefts >= rights;
      const key = `${left} ${left ? a.left : a.right} ${a.forward}`;
      const trunk = trunks.get(key) ?? { left, single: lefts === 1 && rights === 1, row: yOf(left ? a.leftEnd : a.rightEnd), bends: false, links: [] };
      trunk.links.push(a);
      trunk.bends ||= yOf(a.leftEnd) !== yOf(a.rightEnd);
      trunks.set(key, trunk);
    }
    const sorted = [...trunks.values()].sort((a, b) => a.row - b.row);
    const still = sorted.filter(t => !t.bends);
    let best: { score: number, ways: Map<number, Way> } | undefined;
    let tries = 0;
    for (const order of orders(sorted.filter(t => t.bends))) {
      for (const flip of order.some(t => t.single) ? [false, true] : [false]) {
        const tracks = { left: 0, right: 0 };
        const placed = order.map((trunk) => {
          const left = trunk.left !== (flip && trunk.single);
          tracks[left ? 'left' : 'right'] += 1;
          return { trunk: { ...trunk, left }, x: left ? from + TRACK * tracks.left : to - TRACK * tracks.right };
        });
        const ways = this.draw([...still.map(trunk => ({ trunk, x: (from + to) / 2 })), ...placed], from, to);
        const score = this.check(ways).problems.length;
        if (best === undefined || score < best.score) best = { score, ways };
      }
      tries += 1;
      if (best?.score === 0 || tries >= MOST_ORDERS || this.budget.left <= 0) break;
    }
    for (const a of across) {
      const way = best?.ways.get(a.index);
      if (!a.pass && way !== undefined) this.ways.set(a.index, way);
    }
  }

  /** 縦の所を決めた組を、線にする。 */
  private draw(placed: readonly { trunk: Trunk, x: number }[], from: number, to: number): Map<number, Way> {
    const bending = placed.filter(p => p.trunk.bends).flatMap(({ trunk, x }) => trunk.links.map((a) => {
      const ys = [yOf(a.leftEnd), yOf(a.rightEnd)];
      return { a, x, top: Math.min(...ys), bottom: Math.max(...ys) };
    }));
    const ways = new Map<number, Way>();
    for (const { trunk, x } of placed) {
      for (const a of trunk.links) {
        const [yl, yr] = [yOf(a.leftEnd), yOf(a.rightEnd)];
        const half = labelWidth(this.links[a.index]?.label ?? '') / 2;
        const points: Point[] = [...a.leftEnd, ...(yl === yr ? [] : [[x, yl], [x, yr]] as Point[]), ...[...a.rightEnd].reverse()];
        const spots: Spot[] = [];
        // 字は、幹と反対の端の手前に置く（上下の辺から出す線は、ほかの線の無い、その辺の側）。
        const atRight = a.escaped === undefined ? trunk.left : a.escaped.end === 'right';
        const y = atRight ? yr : yl;
        const crossing = bending.filter(b => b.a.index !== a.index && b.top < y && y < b.bottom).map(b => b.x);
        if (yl === yr && trunk.links.length === 1) {
          spots.push({ x: (from + to) / 2, y: y - 8, room: to - from - LABEL_GAP });
        }
        else {
          const near = atRight ? Math.max(x, ...crossing) : Math.min(x, ...crossing);
          spots.push({ x: atRight ? to - half - TRACK : from + half + TRACK, y: y + 4, room: Math.abs((atRight ? to : from) - near) - TRACK - LABEL_GAP });
          // 段の替わらない線なら、間の真ん中でもよい（端の手前に、ほかの線の縦が在る時）。
          if (yl === yr) spots.push({ x: (from + to) / 2, y: y + 4, room: to - from - 2 * (TRACK + LABEL_GAP) });
          // 縦の線の上（段の間）。横の線を、ほかの線と分け合う時に使う。
          for (let gap = Math.min(yl, yr) + (BOX_H + ROW_GAP) / 2; gap < Math.max(yl, yr); gap += BOX_H + ROW_GAP) {
            spots.push({ x: Math.min(Math.max(x, from + half + LABEL_GAP), to - half - LABEL_GAP), y: gap + 4, room: to - from - 2 * LABEL_GAP });
          }
        }
        const side = (end: 'left' | 'right'): Side => (a.escaped?.end === end ? a.escaped.side : end === 'left' ? 'right' : 'left');
        ways.set(a.index, { points: a.forward ? points : points.reverse(), fromSide: side(a.forward ? 'left' : 'right'), toSide: side(a.forward ? 'right' : 'left'), spots });
      }
    }
    return ways;
  }
}

/** 列を 1 つ飛ばす線が曲がれる間（真ん中の列の、通る段に箱が無い方）。どちらも塞がっていれば、塞ぐ箱の名。 */
function bendsOf(a: Cell, b: Cell, cells: ReadonlyMap<string, Cell>): number[] | string {
  const [left, right] = a.col < b.col ? [a, b] : [b, a];
  const blocking = (row: number): string | undefined => [...cells].find(([, c]) => c.col === left.col + 1 && c.row === row)?.[0];
  const open = [{ bend: left.col, row: right.row }, { bend: left.col + 1, row: left.row }].filter(o => blocking(o.row) === undefined).map(o => o.bend);
  return open.length > 0 ? open : blocking(left.row) ?? '';
}

/** 線ごとの位置の欄・囲みの余白と、並べを直さないと描けない所を返す。 */
export function routeLinks(links: readonly Link[], cells: ReadonlyMap<string, Cell>, regions: readonly Region[], grid: Grid): { placements: Placement[], pads: Map<string, number>, problems: Problem[] } {
  const { columns } = grid;
  const blocked: Problem[] = [];
  /** 道を選べる線: 間に箱が在る線の通る側と、列を 1 つ飛ばす線の曲がる間。 */
  const options: { index: number, lane?: 'left' | 'right', bend?: number }[][] = [];
  for (const [index, link] of links.entries()) {
    const [from, to] = [cells.get(link.from), cells.get(link.to)];
    if (from === undefined || to === undefined) continue;
    const [upper, lower] = [Math.min(from.row, to.row), Math.max(from.row, to.row)];
    if (from.col === to.col) {
      if (![...cells.values()].some(c => c.col === from.col && c.row > upper && c.row < lower)) continue;
      // 図の外の側を先に試す。
      const sides = from.col === columns - 1 ? ['right', 'left'] as const : ['left', 'right'] as const;
      options.push(sides.map(lane => ({ index, lane })));
    }
    else if (Math.abs(from.col - to.col) > 1) {
      const open = bendsOf(from, to, cells);
      if (typeof open === 'string') blocked.push({ n: link.n, why: `線「${link.from}」→「${link.to}」の通り道を、間の箱「${open}」がふさぐ（囲みの順を替えて隣に並べるか、@列,段 で間の箱を別の段に動かす）` });
      else options.push(open.map(bend => ({ index, bend })));
    }
  }
  const skipped = new Set(blocked.map(b => b.n));
  const drawable = links.map(l => (skipped.has(l.n) ? { ...l, from: '', to: '' } : l));
  let best: { router: Router, spots: Map<number, Spot>, problems: Problem[] } | undefined;
  const budget = { left: MOST_COMPARES };
  for (const chosen of choices(options)) {
    const router = new Router(drawable, cells, regions, grid, budget);
    router.inColumn(new Map(chosen.flatMap(c => (c.lane === undefined ? [] : [[c.index, c.lane] as const]))));
    const bends = new Map(chosen.flatMap(c => (c.bend === undefined ? [] : [[c.index, c.bend] as const])));
    for (let col = 0; col < columns - 1; col += 1) router.inGap(col, bends);
    const found = router.check();
    if (best === undefined || found.problems.length < best.problems.length) best = { router, ...found };
    if (found.problems.length === 0 || budget.left <= 0) break;
  }
  const placements = links.map((_, index): Placement => {
    const way = best?.router.ways.get(index);
    const spot = best?.spots.get(index);
    if (way === undefined || spot === undefined) return {};
    const via = way.points.slice(1, -1);
    return { fromSide: way.fromSide, toSide: way.toSide, ...(via.length === 0 ? {} : { via }), labelAt: [Math.round(spot.x), spot.y] };
  });
  const problems = [...blocked, ...best?.problems ?? []];
  return { placements, pads: best?.router.pads ?? new Map<string, number>(), problems: problems.some(p => p.minor !== true) ? problems.filter(p => p.minor !== true) : problems };
}
