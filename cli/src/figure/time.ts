// 時間の図の下書き（*.draft）を読み、Archify の JSON にする: 時系列（timeline。いつ起き、どれだけ空いたか）・時間割（waterfall。何に何分かかったか）。
// 書き方は _shared/figures-time.md。点と棒の場所は Archify が時刻と長さから決めるので、位置の欄は無い（figure nudge で動かせない）。
import { draftError, ID, SEP } from './draft.ts';
import type { FigureJson } from './fit.ts';

/** 時系列の色（下書きの字 → Archify の event の kind）。 */
const EVENT_COLORS: Readonly<Record<string, string>> = { 今: 'default', 中: 'action', 悪: 'alert', 良: 'recovery' };
/** 時間割の色（下書きの字 → Archify の span の status）。 */
const SPAN_COLORS: Readonly<Record<string, string>> = { 新: 'ok', 中: 'cancelled', 悪: 'error' };
/** 時刻の行の字 → Archify の meta.timezone。 */
const ZONES: Readonly<Record<string, string>> = { UTC: 'UTC', JST: '+09:00' };
/** 単位の字 → 秒。 */
export const UNIT_SECONDS: Readonly<Record<string, number>> = { 秒: 1, 分: 60, 時間: 3600 };

/** 種類に依らない、読んだ物の形（kinds.ts の Drafted の、位置の欄の無い物）。 */
export interface TimeDraft {
  json: FigureJson
  summary: string
}

/** 1 行の頭の語と残り（`題: x` も `題 x` も受ける）。 */
export interface Line {
  n: number
  head: string
  rest: string
}

/** 空の行と # の行を除き、頭の語と残りに分ける。 */
export function linesOf(text: string): Line[] {
  return text.split('\n').flatMap((raw, i) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return [];
    const m = /^([^\s:]+)(?:\s*:\s*|\s+)(.*)$/.exec(line);
    return [{ n: i + 1, head: m?.[1] ?? line.replace(/:$/, ''), rest: (m?.[2] ?? '').trim() }];
  });
}

/** 1 度だけ書く行（題・時刻・単位）を覚える。 */
export class Once {
  private readonly values = new Map<string, string>();
  private readonly seen = new Set<string>();
  private readonly errors: string[];

  constructor(errors: string[]) {
    this.errors = errors;
  }

  /** 行を覚える。2 度目の行と、allowed に無い値は、誤りに足す。 */
  put(line: Line, allowed?: readonly string[]): void {
    const again = this.seen.has(line.head);
    this.seen.add(line.head);
    if (again) this.errors.push(`${line.n} 行: ${line.head}が 2 つある`);
    else if (line.rest === '') this.errors.push(`${line.n} 行: ${line.head}が空`);
    else if (allowed !== undefined && !allowed.includes(line.rest)) this.errors.push(`${line.n} 行: ${line.head}「${line.rest}」は ${allowed.join('・')} のどれか`);
    else this.values.set(line.head, line.rest);
  }

  /** 値。行が 1 度も無ければ、足りない行を誤りに足す。 */
  get(head: string, missing: string): string {
    if (!this.seen.has(head)) this.errors.push(missing);
    return this.values.get(head) ?? '';
  }
}

/** 「字 | 色」の欄。書き違いなら訳を返す。 */
function labelAndColor(body: string, what: string, name: string, kind: string, colors: Readonly<Record<string, string>>): { label: string, color: string } | string {
  const fields = ` ${body} `.split(SEP).map(f => f.trim());
  const [label = '', color = ''] = fields;
  if (fields.length !== 2) return `${what}の欄が ${fields.length} つ（${name} | 色 の 2 つ。${name}に「 | 」は書けない）`;
  if (label === '') return `${what}の${name}が空`;
  const value = Object.hasOwn(colors, color) ? colors[color] : undefined;
  if (value === undefined) return `${kind}の色「${color}」は ${Object.keys(colors).join('・')} のどれか`;
  return { label, color: value };
}

/** 日と時刻が暦に在るか（2026-02-30 や 25:00 は無い）。 */
function realTime(date: string, time: string): boolean {
  const at = new Date(`${date}T${time}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(`${date}T${time}`);
}

/** 時系列の下書きを読む。書き違いは、みな行の番号つきで並べて止まる。 */
export function readTimeline(text: string): TimeDraft {
  const errors: string[] = [];
  const once = new Once(errors);
  const lanes: { id: string, label: string }[] = [];
  const badLanes = new Set<string>();
  const points: { lane: string, date: string, time: string, label: string, kind: string }[] = [];
  let pointLines = 0;
  for (const line of linesOf(text)) {
    const { n, head, rest } = line;
    const fail = (why: string): void => {
      errors.push(`${n} 行: ${why}`);
    };
    if (head === '題') once.put(line);
    else if (head === '時刻') once.put(line, Object.keys(ZONES));
    else if (head === '帯') {
      const m = /^([^:\s]+)\s*:\s*(.*)$/.exec(rest);
      const [, id = '', label = ''] = m ?? [];
      if (m === null) fail('帯の行は「帯 <id>: <名>」');
      else if (lanes.some(l => l.id === id)) fail(`帯の id「${id}」を 2 度書いた`);
      else if (!ID.test(id) || label === '') {
        // 書き違えた帯を指す点に「知らない帯」を重ねて出さない。
        badLanes.add(id);
        fail(ID.test(id) ? `帯「${id}」の名が空` : `帯の id「${id}」は英小文字で始め、英小文字・数字・- だけ`);
      }
      else lanes.push({ id, label });
    }
    else if (head === '点') {
      pointLines += 1;
      const m = /^(\S+)\s+(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d(?::\d\d)?)\s*:\s+(.*)$/.exec(rest);
      const [, lane = '', date = '', clock = '', body = ''] = m ?? [];
      const time = clock.length === 5 ? `${clock}:00` : clock;
      const fields = labelAndColor(body, '点', '字', '時系列', EVENT_COLORS);
      if (m === null) fail('点の行は「点 <帯の id> <年-月-日> <時:分>: <字> | <色>」');
      else if (!lanes.some(l => l.id === lane) && !badLanes.has(lane)) fail(`点が知らない帯「${lane}」を指す（帯の行を先に書く）`);
      else if (!realTime(date, time)) fail(`日か時刻「${date} ${clock}」が正しくない`);
      else if (typeof fields === 'string') fail(fields);
      else points.push({ lane, date, time, label: fields.label, kind: fields.color });
    }
    else fail(`頭の語「${head}」は、時系列では 題・時刻・帯・点 のどれか`);
  }
  const title = once.get('題', '題の行が無い');
  const zone = once.get('時刻', '時刻の行が無い（時刻: UTC か 時刻: JST）');
  if (lanes.length === 0 && badLanes.size === 0) errors.push('帯の行が無い');
  if (pointLines === 0) errors.push('点の行が無い');
  if (errors.length > 0) throw draftError(errors);
  const offset = zone === 'UTC' ? 'Z' : '+09:00';
  return {
    json: {
      schema_version: 1,
      diagram_type: 'timeline',
      meta: { title, output: 'x.html', timezone: ZONES[zone], evidence: 'observed' },
      layout: { width: 560 },
      lanes,
      events: points.map((p, i) => ({ id: `e${i + 1}`, at: `${p.date}T${p.time}${offset}`, title: p.label, lane: p.lane, kind: p.kind })),
    },
    summary: `帯 ${lanes.length}・点 ${points.length}`,
  };
}

/** これより短い全体（秒）は、軸の目盛りを秒で書き分けられない。 */
const SHORTEST = 0.1;

/** 全体の長さ（秒）から、軸に見せる単位を決める。 */
function shownUnit(total: number): string {
  if (total < 120) return '秒';
  return total < 7200 ? '分' : '時間';
}

/** 時間割の下書きを読む。書き違いは、みな行の番号つきで並べて止まる。 */
export function readWaterfall(text: string): TimeDraft {
  const errors: string[] = [];
  const once = new Once(errors);
  const bars: { start: number, length: number, label: string, status: string }[] = [];
  let barLines = 0;
  for (const line of linesOf(text)) {
    const { n, head, rest } = line;
    const fail = (why: string): void => {
      errors.push(`${n} 行: ${why}`);
    };
    if (head === '題') once.put(line);
    else if (head === '単位') once.put(line, Object.keys(UNIT_SECONDS));
    else if (head === '棒') {
      barLines += 1;
      const m = /^(\d+(?:\.\d+)?)\s+\+(\d+(?:\.\d+)?)\s*:\s+(.*)$/.exec(rest);
      const fields = labelAndColor(m?.[3] ?? '', '棒', '名', '時間割', SPAN_COLORS);
      if (m === null) fail('棒の行は「棒 <始め> +<長さ>: <名> | <色>」（数だけ。単位は「単位:」の行）');
      else if (Number(m[2]) === 0) fail('棒の長さが 0（長さの無い出来事は時系列に描く）');
      else if (typeof fields === 'string') fail(fields);
      else bars.push({ start: Number(m[1]), length: Number(m[2]), label: fields.label, status: fields.color });
    }
    else fail(`頭の語「${head}」は、時間割では 題・単位・棒 のどれか`);
  }
  const title = once.get('題', '題の行が無い');
  const unit = once.get('単位', '単位の行が無い（単位: 秒・分・時間）');
  if (barLines === 0) errors.push('棒の行が無い');
  if (errors.length > 0) throw draftError(errors);
  const seconds = UNIT_SECONDS[unit] ?? 1;
  // 記録の数をそのまま写せるように、いちばん早い始めを 0 として描く（軸の単位と目盛りは、幅で決まる）。
  const first = Math.min(...bars.map(b => b.start));
  const total = Math.max(...bars.map(b => b.start + b.length - first)) * seconds;
  if (total < SHORTEST) throw draftError([`全体が ${SHORTEST} 秒より短い（時間割は秒までしか見せられない。表にする）`]);
  // Archify の単位は秒までなので、軸の目盛りが切りのよい数になるように、見せる単位に直した数を「秒」として渡す（字は time-svg.ts が戻す）。
  const show = shownUnit(total);
  const shown = (v: number): number => Number((v * seconds / (UNIT_SECONDS[show] ?? 1)).toFixed(4));
  return {
    json: {
      schema_version: 1,
      diagram_type: 'waterfall',
      meta: { title, output: 'x.html', unit: 's', evidence: 'measured', show },
      // 「21 時間 24 分」「119.99 秒」の幅の分、棒の場所を狭める。
      layout: { width: show === '分' ? 470 : 430 },
      spans: bars.map((b, i) => ({ id: `s${i + 1}`, name: b.label, start: shown(b.start - first), duration: Math.max(shown(b.length), 0.0001), status: b.status })),
    },
    summary: `棒 ${bars.length}`,
  };
}

/** 時系列・時間割の JSON の意味を、人の読む行にする。 */
export function timeMeaning(json: FigureJson): string[] {
  const j = json as { meta?: Record<string, unknown>, lanes?: Record<string, unknown>[], events?: Record<string, unknown>[], spans?: Record<string, unknown>[] };
  const s = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : v === undefined ? '' : JSON.stringify(v));
  return [
    `題: ${s(j.meta?.title)}`,
    ...(j.meta?.timezone === undefined ? [] : [`時刻: ${s(j.meta.timezone)}`]),
    ...(j.meta?.show === undefined ? [] : [`見せる単位: ${s(j.meta.show)}`]),
    ...(j.lanes ?? []).map(l => `帯 ${s(l.id)}: ${s(l.label)}`),
    ...(j.events ?? []).map(e => `点 ${s(e.id)}: 帯 ${s(e.lane)} | ${s(e.at)} | ${s(e.title)} | ${s(e.kind)}`),
    ...(j.spans ?? []).map(b => `棒 ${s(b.id)}: ${s(b.start)} +${s(b.duration)} | ${s(b.name)} | ${s(b.status)}`),
  ];
}
