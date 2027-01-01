// 関わりの図の下書き（*.draft）を読み、Archify の JSON にする: やりとり（sequence。誰と誰が何往復するか）・状態（lifecycle。今どの状態で、次はどうなるか）。
// 書き方は _shared/figures-flow.md。やりとりの線の高さはここで書いた順に決め、状態の箱の場所は Archify が道から決めるので、位置の欄は無い（figure nudge で動かせない）。
import { COLORS, draftError, ID, SEP } from './draft.ts';
import { SUB_PX, textWidth } from './fit.ts';
import type { FigureJson } from './fit.ts';
import { wrapText } from './tidy.ts';
import { linesOf, Once } from './time.ts';
import type { Line, TimeDraft } from './time.ts';

/** 状態の色（下書きの字 → Archify の state の type）。 */
const STATE_COLORS: Readonly<Record<string, string>> = { 始: 'start', 新: 'active', 今: 'neutral', 中: 'waiting', 良: 'success', 悪: 'failure' };
/** やりとりの線の役（下書きの字 → Archify の message の variant）。戻りと非同期は、どちらも破線。 */
const VARIANTS: Readonly<Record<string, string>> = { 戻り: 'dashed', 非同期: 'dashed', 誤り: 'security' };

/** 線の行を読んだ物。 */
export interface Edge {
  from: string
  to: string
  label: string
  role: string
}

/** 書き違えた id も覚え、それを指す線に「知らない…」を重ねて出さない。 */
class Nodes {
  readonly list: { n: number, id: string, label: string, sublabel: string, type: string }[] = [];
  private readonly bad = new Set<string>();
  private readonly what: string;
  private readonly form: string;
  private readonly kind: string;
  private readonly colors: Readonly<Record<string, string>>;

  constructor(what: string, form: string, kind: string, colors: Readonly<Record<string, string>>) {
    this.what = what;
    this.form = form;
    this.kind = kind;
    this.colors = colors;
  }

  /** 行を読む。書き違いなら訳を返す。 */
  read({ n, rest }: Line): string | undefined {
    const m = /^([^:\s]+):(.*)$/.exec(rest);
    if (m === null) return `${this.what}の行は「${this.what} <id>: ${this.form}」`;
    const [, id = '', body = ''] = m;
    if (this.list.some(n => n.id === id)) return `${this.what}の id「${id}」を 2 度書いた`;
    const why = this.add(n, id, body);
    if (why !== undefined) this.bad.add(id);
    return why;
  }

  private add(n: number, id: string, body: string): string | undefined {
    if (!ID.test(id)) return `${this.what}の id「${id}」は英小文字で始め、英小文字・数字・- だけ`;
    const fields = ` ${body} `.split(SEP).map(f => f.trim());
    const count = this.form.split(' | ').length;
    if (fields.length !== count) return `${this.what}の欄が ${fields.length} つ（${this.form}。名に「 | 」は書けない）`;
    const label = fields[0] ?? '';
    const color = fields.at(-1) ?? '';
    if (label === '') return `${this.what}「${id}」の名が空`;
    const type = Object.hasOwn(this.colors, color) ? this.colors[color] : undefined;
    if (type === undefined) return `${this.kind}の色「${color}」は ${Object.keys(this.colors).join('・')} のどれか`;
    this.list.push({ n, id, label, sublabel: count === 3 ? fields[1] ?? '' : '', type });
    return undefined;
  }

  /** 行のどこにも書かれていない id か。 */
  unknown(id: string): boolean {
    return !this.bad.has(id) && !this.list.some(n => n.id === id);
  }
}

/** 線の行を読む。書き違いなら訳を返す。roles は、その種類で書ける役。 */
export function readEdge(rest: string, kind: string, roles: readonly string[]): Edge | string {
  const m = /^([^\s:|]+)\s+->\s+([^\s:|]+)\s*:(.*)$/.exec(rest);
  const form = `線の行は「線 <から> -> <へ>: <字>${roles.length === 0 ? '' : '[ | <役>]'}」`;
  if (m === null) return form;
  const [, from = '', to = '', body = ''] = m;
  const [label = '', role = '', ...more] = ` ${body} `.split(SEP).map(f => f.trim());
  if (label === '') return `線の字が空（${form}）`;
  if (role !== '' && roles.length === 0) return `${kind}の線に役は書けない（字だけ）`;
  if (more.length > 0) return '線の字に「 | 」は書けない（字 | 役 の 2 つまで）';
  if (role !== '' && !roles.includes(role)) return `線の役「${role}」は ${roles.join('・')} のどれか（普通の線は書かない）`;
  return { from, to, label, role };
}

/** 線の両端のうち、書かれていない id の訳。 */
function unknownEnds(edges: readonly (Edge & { n: number })[], nodes: Nodes, what: string): string[] {
  return edges.flatMap(e => [...new Set([e.from, e.to])].filter(id => nodes.unknown(id)).map(id => `${e.n} 行: 線が知らない${what}「${id}」を指す`));
}

/** 誤りを行の順に並べる（行の番号の無い物は後ろ）。 */
export const inOrder = (errors: readonly string[]): string[] => {
  const at = (e: string): number => Number(/^(\d+) 行/.exec(e)?.[1] ?? Infinity);
  return [...errors].sort((a, b) => at(a) === at(b) ? 0 : at(a) - at(b));
};

/** その種類に無い頭の語の訳。 */
export const unknownHead = (line: Line, kind: string, heads: readonly string[]): string => `${line.n} 行: 頭の語「${line.head}」は、${kind}では ${heads.join('・')} のどれか`;

/** 初めの線の高さ・線と線の間・区切りの名の分の空き（Archify の SVG の単位 = 映る px）。 */
const FIRST_Y = 170;
const STEP_Y = 44;
const SECTION_Y = 30;
/** 注 1 行の高さと、線と注の間。 */
const NOTE_LINE = 13;
const NOTE_GAP = 6;
/** 注の字の幅の見立てに足す余裕（tidy.ts の rewrapNotes に渡す）。 */
export const NOTE_SLACK = 0.04;
/** 相手の数ごとの、縦の線と縦の線の間（固定したバージョンの Archify が、幅 760 に並べた時の値）。7 人からは並ばない。 */
const LANE_GAPS: Readonly<Record<number, number>> = { 2: 468, 3: 235, 4: 174, 5: 138, 6: 114 };
/** 相手の数ごとの、名の長さの上限（全角の字の数）。これを超えると、字と箱の枠の間が寸法の検査の余白（check.ts の INSET）に足りないか、Archify が断る。 */
const NAME_MOST: Readonly<Record<number, number>> = { 2: 13, 3: 13, 4: 9, 5: 7, 6: 5 };
const MOST = Math.max(...Object.keys(LANE_GAPS).map(Number));
/** 線の端（縦の線から離れる分）の合わせた幅。 */
const EDGE_ENDS = 14;
/** 注の左の空き（縦の線から字まで）と右の空き。 */
const NOTE_PAD = 25;

/** 注が折り返す行の数（折るのは tidy.ts。線の高さを先に決めるので、同じ幅で数える）。 */
function noteLines(note: string, parties: number): number {
  return wrapText(note, SUB_PX, ((LANE_GAPS[parties] ?? 0) - NOTE_PAD) / (1 + NOTE_SLACK)).length;
}

/** 線から、その注の下の端まで（注が無ければ 0）。 */
const noteDepth = (note: string | undefined, parties: number): number => note === undefined ? 0 : NOTE_GAP + NOTE_LINE * noteLines(note, parties);

/** 下書きから作ったやりとりの JSON の、いちばん下の物（線・注・区切り）の下の端（Archify の SVG の単位）。 */
export function talkBottom(json: FigureJson): number {
  const { participants = [], messages = [], segments = [] } = json as { participants?: unknown[], messages?: { y: number, note?: string }[], segments?: { to: number }[] };
  return Math.max(...messages.map(m => m.y + noteDepth(m.note, participants.length)), ...segments.map(s => s.to));
}

/** やりとりの下書きを読む。線と区切りは、書いた順に上から並べる。 */
export function readTalk(text: string): TimeDraft {
  const errors: string[] = [];
  const once = new Once(errors);
  const parties = new Nodes('相手', '名 | 色', 'やりとり', COLORS);
  const edges: (Edge & { n: number, note?: string })[] = [];
  const order: ({ open: string } | { close: true } | { edge: number })[] = [];
  const open: number[] = [];
  let above = '';
  for (const line of linesOf(text)) {
    const fail = (why: string): void => {
      errors.push(`${line.n} 行: ${why}`);
    };
    if (line.head === '題') once.put(line);
    else if (line.head === '相手') {
      const why = parties.read(line);
      if (why !== undefined) fail(why);
    }
    else if (line.head === '線') {
      const edge = readEdge(line.rest, 'やりとり', Object.keys(VARIANTS));
      if (typeof edge === 'string') fail(edge);
      else if (edge.from === edge.to) fail('自分への線は描けない（その前の線の注に書く）');
      else order.push({ edge: edges.push({ ...edge, n: line.n }) - 1 });
    }
    else if (line.head === '注') {
      const last = edges.at(-1);
      if (above === '注') fail('注は 1 つの線に 1 つ');
      else if (above !== '線') fail('注は、線の行のすぐ下に書く');
      else if (line.rest === '') fail('注が空');
      else if (last !== undefined) last.note = line.rest;
    }
    else if (line.head === '区切り') {
      if (line.rest === '') fail('区切りの行は「区切り: <字>」');
      open.push(line.n);
      order.push({ open: line.rest });
    }
    else if (line.head === '区切り終わり') {
      if (open.pop() === undefined) fail('区切り終わりに、対になる「区切り:」が無い');
      else order.push({ close: true });
    }
    else errors.push(unknownHead(line, 'やりとり', ['題', '相手', '線', '注', '区切り', '区切り終わり']));
    above = line.head;
  }
  for (const n of open) errors.push(`${n} 行: 区切りに「区切り終わり」が無い`);
  const title = once.get('題', '題の行が無い');
  errors.push(...unknownEnds(edges, parties, '相手'));
  if (errors.length === 0 && parties.list.length < 2) errors.push('相手の行が 2 つ要る（相手 <id>: 名 | 色）');
  if (errors.length === 0 && edges.length === 0) errors.push('線の行が無い');
  const over = parties.list[MOST];
  if (over !== undefined) errors.push(`${over.n} 行: 相手は ${MOST} つまで（今は ${parties.list.length}。減らすか、2 枚に分ける）`);
  const most = NAME_MOST[parties.list.length] ?? Infinity;
  for (const { n, id, label } of parties.list) if (textWidth(label, 1) > most) errors.push(`${n} 行: 相手「${id}」の名「${label}」が長い（相手が ${parties.list.length} つの時は、全角で ${most} 字まで）`);
  if (errors.length === 0) {
    const at = (id: string): number => parties.list.findIndex(p => p.id === id);
    for (const { n, from, to, label } of edges) {
      const room = Math.floor(((LANE_GAPS[parties.list.length] ?? 0) * Math.abs(at(from) - at(to)) - EDGE_ENDS) / SUB_PX);
      if (textWidth(label, 1) > room) errors.push(`${n} 行: 線の字「${label}」が長い（「${from}」と「${to}」の間は、全角で ${room} 字まで。長い説明は注に移す）`);
    }
  }
  if (errors.length > 0) throw draftError(inOrder(errors));

  const messages: Record<string, unknown>[] = [];
  const segments: { from: number, to: number, label: string }[] = [];
  const stack: { from: number, to: number, label: string }[] = [];
  let y = FIRST_Y;
  /** 今までに描いた物の下の端。 */
  let bottom = FIRST_Y - 20;
  for (const item of order) {
    if ('open' in item) {
      const segment = { from: y - 10, to: 0, label: item.open };
      segments.push(segment);
      stack.push(segment);
      bottom = y + 12;
      y += SECTION_Y;
    }
    else if ('close' in item) {
      bottom += 14;
      y = bottom + 36;
      const segment = stack.pop();
      if (segment !== undefined) segment.to = bottom;
    }
    else {
      const { from = '', to = '', label = '', role = '', note } = edges[item.edge] ?? {};
      messages.push({ from, to, label, y, ...(role === '' ? {} : { variant: VARIANTS[role] }), ...(note === undefined ? {} : { note }) });
      const below = noteDepth(note, parties.list.length);
      bottom = y + below;
      y += STEP_Y + below;
    }
  }
  return {
    json: {
      schema_version: 1,
      diagram_type: 'sequence',
      // drafted: 下書きから作った図だけを、文書の形に詰める（draw.ts）。書き手が直に書いた JSON の図は、今の形のまま。
      meta: { title, output: 'x.html', drafted: true },
      participants: parties.list.map(({ id, type, label }) => ({ id, type, label })),
      ...(segments.length === 0 ? {} : { segments }),
      messages,
    },
    summary: `相手 ${parties.list.length}・線 ${messages.length}${segments.length === 0 ? '' : `・区切り ${segments.length}`}`,
  };
}

/** 状態の下書きを読む。 */
export function readStates(text: string): TimeDraft {
  const errors: string[] = [];
  const once = new Once(errors);
  const states = new Nodes('状態', '名 | 補い | 色', '状態', STATE_COLORS);
  const edges: (Edge & { n: number })[] = [];
  let roadLine = 0;
  for (const line of linesOf(text)) {
    if (line.head === '題' || line.head === '道') {
      once.put(line);
      if (line.head === '道' && roadLine === 0) roadLine = line.n;
    }
    else if (line.head === '状態') {
      const why = states.read(line);
      if (why !== undefined) errors.push(`${line.n} 行: ${why}`);
    }
    else if (line.head === '線') {
      const edge = readEdge(line.rest, '状態', []);
      if (typeof edge === 'string') errors.push(`${line.n} 行: ${edge}`);
      else if (edge.from === edge.to) errors.push(`${line.n} 行: 自分への線は描けない（状態の補いに書く）`);
      else edges.push({ ...edge, n: line.n });
    }
    else errors.push(unknownHead(line, '状態', ['題', '道', '状態', '線']));
  }
  const title = once.get('題', '題の行が無い');
  const form = '道: <始めの状態> -> … -> <終わりの状態>';
  const road = once.get('道', `道の行が無い（${form}）`).split(/\s+->\s+/).filter(id => id !== '');
  if (road.length === 1) errors.push(`${roadLine} 行: 道の行は「${form}」`);
  else for (const id of new Set(road)) if (states.unknown(id)) errors.push(`${roadLine} 行: 道が知らない状態「${id}」を指す`);
  const twice = road.find((id, i) => road.indexOf(id) !== i);
  if (twice !== undefined) errors.push(`${roadLine} 行: 道に「${twice}」が 2 度ある（戻りは線の行にだけ書く）`);
  errors.push(...unknownEnds(edges, states, '状態'));
  // 書き違えた線は edges に入らないので、ほかの誤りが無い時だけ見る。
  if (errors.length === 0) {
    const gap = road.slice(1).findIndex((to, i) => !edges.some(e => e.from === road[i] && e.to === to));
    if (gap >= 0) errors.push(`${roadLine} 行: 道の「${road[gap]} -> ${road[gap + 1]}」に、線の行が無い（線 ${road[gap]} -> ${road[gap + 1]}: <字>）`);
  }
  if (errors.length > 0) throw draftError(inOrder(errors));
  return {
    json: {
      schema_version: 3,
      diagram_type: 'lifecycle',
      meta: { title, output: 'x.html', drafted: true },
      mainPath: road,
      states: states.list.map(({ id, type, label, sublabel }) => ({ id, type, label, ...(sublabel === '' ? {} : { sublabel }) })),
      transitions: edges.map(({ from, to, label }, i) => ({ id: `t${i + 1}`, from, to, label })),
    },
    summary: `状態 ${states.list.length}・線 ${edges.length}`,
  };
}

/** やりとり・状態の JSON の意味を、人の読む行にする。 */
export function talkMeaning(json: FigureJson): string[] {
  type Row = Record<string, unknown>;
  const j = json as { meta?: Row, mainPath?: unknown[], participants?: Row[], segments?: Row[], messages?: Row[], states?: Row[], transitions?: Row[] };
  const s = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : v === undefined ? '' : JSON.stringify(v));
  const line = (e: Row): string => [`${s(e.from)} -> ${s(e.to)}: ${s(e.label)}`, s(e.variant), s(e.note)].filter(t => t !== '').join(' | ');
  return [
    `題: ${s(j.meta?.title)}`,
    ...(j.mainPath === undefined ? [] : [`道: ${j.mainPath.map(s).join(' -> ')}`]),
    ...(j.participants ?? []).map(p => `相手 ${s(p.id)}: ${s(p.label)} | ${s(p.type)}`),
    ...(j.states ?? []).map(t => `状態 ${s(t.id)}: ${s(t.label)} | ${s(t.sublabel)} | ${s(t.type)}`),
    ...(j.segments ?? []).map(g => `区切り: ${s(g.label)}（${s(g.from)}〜${s(g.to)}）`),
    ...(j.messages ?? []).map((m, i) => `線 ${i + 1}: ${line(m)}（高さ ${s(m.y)}）`),
    ...(j.transitions ?? []).map(t => `線 ${s(t.id)}: ${line(t)}`),
  ];
}
