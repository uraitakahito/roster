// 図の下書き（*.draft）を読み、Archify の workflow の JSON にする（roster figure draft）。突き合わせ（意味が同じか）もここ。
// 下書きは書き手が図の意味（帯・箱の名と補いと色・線の端と字と役）を決めて書く物で、命令がそのまま写す（Haiku に読ませない。t-p9s6 の confirm-4）。
// 書き方は _shared/figures.md の「6. Archify で描く」。1 行に 1 つの物を書き、区切りは英字の id と ` | ` と行の頭の語だけ（名の中の - / @ 括弧とぶつけない）。
import { TpmError } from '../skill-sets.ts';
import type { FigureJson } from './fit.ts';

/** 箱の色（下書きの字 → Archify の node の type）。 */
export const COLORS: Readonly<Record<string, string>> = { 今: 'external', 新: 'backend', 悪: 'security', 中: 'cloud', 良: 'database' };
/** 線の役（下書きの字 → Archify の edge の role）。書かなければ普通の線（role を書かない）。 */
export const ROLES: Readonly<Record<string, string>> = { 戻り: 'return', 非同期: 'async', 誤り: 'error' };
/** 帯と箱の id の形。 */
const ID = /^[a-z][a-z0-9-]*$/;
/** 欄の区切り（前後に空白の縦棒。空の欄の「| |」も分ける）。 */
const SEP = /\s\|(?=\s)/;
/** 箱の列の上限（Archify v3.3.2 の workflow の node の col は 0〜5）。 */
export const MAX_COL = 5;

/** 読んだ下書き。 */
export interface Draft {
  title: string
  lanes: { id: string, label: string }[]
  boxes: { lane: string, id: string, label: string, sublabel: string, color: string, col: number, fixed: boolean }[]
  edges: { from: string, to: string, label: string, role: string }[]
}

/** 箱の JSON の id（帯の id と箱の id を _ でつなぐ。下書きの id には _ が無いので重ならない）。 */
export const nodeId = (lane: string, box: string): string => `${lane}_${box}`;

/** 下書きの字を読む。書き違いは、みな行の番号つきで並べて止まる。 */
export function parseDraft(text: string): Draft {
  const errors: string[] = [];
  const draft: Draft = { title: '', lanes: [], boxes: [], edges: [] };
  const pending: { lane: string, id: string, line: number }[] = [];
  const edges: { from: string, to: string, label: string, role: string, line: number }[] = [];
  const fail = (line: number, why: string): void => {
    errors.push(`${line} 行: ${why}`);
  };
  text.split('\n').forEach((raw, i) => {
    const n = i + 1;
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    const m = /^(\S+)\s+(.*)$/.exec(line) ?? /^(題):(.*)$/.exec(line);
    const head = m?.[1]?.replace(/:$/, '') ?? line;
    const rest = (m?.[2] ?? '').trim();
    if (head === '題') {
      const title = rest.replace(/^:\s*/, '');
      if (draft.title !== '') fail(n, '題が 2 つある');
      else if (title === '') fail(n, '題が空');
      else draft.title = title;
      return;
    }
    if (head === '帯') {
      const lm = /^([^:\s]+):\s*(.*)$/.exec(rest);
      if (lm === null) return fail(n, '帯の行は「帯 <id>: <名>」');
      const [, id = '', label = ''] = lm;
      if (!ID.test(id)) return fail(n, `帯の id「${id}」は英小文字で始め、英小文字・数字・- だけ`);
      if (draft.lanes.some(l => l.id === id)) return fail(n, `帯の id「${id}」を 2 度書いた`);
      if (label === '') return fail(n, `帯「${id}」の名が空`);
      draft.lanes.push({ id, label });
      return;
    }
    if (head === '箱') {
      const bm = /^([^:\s.]+)\.([^:\s]+):(.*)$/.exec(rest); // 名の前の空白は残す（名が空の「:  | 補い」を、欄の数でなく空の名で断るため）
      if (bm === null) return fail(n, '箱の行は「箱 <帯の id>.<id>: <名> | <補い> | <色> [| @<列>]」');
      const [, lane = '', id = '', body = ''] = bm;
      if (!draft.lanes.some(l => l.id === lane)) return fail(n, `箱が知らない帯「${lane}」を指す（帯の行を先に書く）`);
      if (!ID.test(id)) return fail(n, `箱の id「${id}」は英小文字で始め、英小文字・数字・- だけ`);
      if (draft.boxes.some(b => b.lane === lane && b.id === id) || pending.some(b => b.lane === lane && b.id === id)) return fail(n, `箱の id「${lane}.${id}」を 2 度書いた`);
      const fields = body.split(SEP).map(f => f.trim());
      if (fields.length !== 3 && fields.length !== 4) return fail(n, `箱の欄が ${fields.length} つ（名 | 補い | 色 か、名 | 補い | 色 | @列。名や補いに「 | 」は書けない）`);
      const [label = '', sublabel = '', color = '', at] = fields;
      if (label === '') return fail(n, '箱の名が空');
      if (!(color in COLORS)) return fail(n, `箱の色「${color}」は ${Object.keys(COLORS).join('・')} のどれか`);
      let col: number | undefined;
      if (at !== undefined) {
        const am = /^@(\d+)$/.exec(at);
        if (am === null) return fail(n, `4 つ目の欄「${at}」は @<列>（0 から ${MAX_COL}）だけ`);
        col = Number(am[1]);
        if (col > MAX_COL) return fail(n, `列 @${col} は 0 から ${MAX_COL} まで`);
      }
      pending.push({ lane, id, line: n });
      draft.boxes.push({ lane, id, label, sublabel, color, col: col ?? -1, fixed: col !== undefined });
      return;
    }
    if (head === '線') {
      // 線 <箱> -> <箱>、続けて「: <字>」「: <字> | <役>」「: | <役>」「 | <役>」（字の無い線の役）のどれか。
      const em = /^([^\s:|]+)\s+->\s+([^\s:|]+)(.*)$/.exec(rest);
      const tail = em?.[3] ?? '';
      if (em === null || (tail !== '' && !tail.startsWith(':') && !/^\s+\|\s/.test(tail))) return fail(n, '線の行は「線 <帯の id>.<箱の id> -> <帯の id>.<箱の id>[: <字>][ | <役>]」');
      const [, from = '', to = ''] = em;
      const parts = ` ${tail.startsWith(':') ? tail.slice(1) : tail} `.split(SEP).map(f => f.trim());
      if (parts.length > 2) return fail(n, '線の字に「 | 」は書けない（字 | 役 の 2 つまで）');
      const [label = '', role = ''] = parts;
      if (label.startsWith('|')) return fail(n, `線の字「${label}」は | で始められない（役だけなら「: | <役>」）`);
      if (role !== '' && !(role in ROLES)) return fail(n, `線の役「${role}」は ${Object.keys(ROLES).join('・')} のどれか（普通の線は書かない）`);
      edges.push({ from, to, label, role, line: n });
      return;
    }
    fail(n, `頭の語「${head}」は 題・帯・箱・線 のどれか`);
  });
  if (draft.title === '') errors.push('題の行が無い');
  if (draft.lanes.length === 0) errors.push('帯の行が無い');
  // 列: @ の無い箱は、帯の中の並びの順の列。@ の列が、同じ帯のほかの箱の列と重なれば止まる。
  for (const lane of draft.lanes) {
    const cols = new Map<number, string>();
    const boxes = draft.boxes.filter(b => b.lane === lane.id);
    boxes.forEach((b, i) => {
      if (!b.fixed) b.col = i;
      if (b.col > MAX_COL) {
        const at = pending.find(p => p.lane === b.lane && p.id === b.id)?.line ?? 0;
        errors.push(`${at} 行: 帯「${lane.id}」の箱が多く、列が ${MAX_COL} を超える（帯に 6 箱まで）`);
        return;
      }
      const other = cols.get(b.col);
      if (other !== undefined) {
        const at = pending.find(p => p.lane === b.lane && p.id === b.id)?.line ?? 0;
        errors.push(`${at} 行: 箱「${lane.id}.${b.id}」の列 ${b.col} が、箱「${lane.id}.${other}」と重なる（@ の列を替える）`);
        return;
      }
      cols.set(b.col, b.id);
    });
  }
  const known = new Set(draft.boxes.map(b => `${b.lane}.${b.id}`));
  for (const e of edges) {
    for (const end of [e.from, e.to]) if (!known.has(end)) errors.push(`${e.line} 行: 線が知らない箱「${end}」を指す（<帯の id>.<箱の id>）`);
    draft.edges.push({ from: e.from, to: e.to, label: e.label, role: e.role });
  }
  if (errors.length > 0) throw new TpmError(['下書きの書き違い（直してから打ち直す。書き方は _shared/figures.md の「6. Archify で描く」）:', ...errors.map(e => `- ${e}`)].join('\n'));
  return draft;
}

/** 読んだ下書きを workflow の JSON にする（同じ下書きからは、いつも同じ JSON）。 */
export function draftToJson(draft: Draft): FigureJson {
  return {
    schema_version: 2,
    diagram_type: 'workflow',
    meta: { title: draft.title, output: 'x.html' },
    lanes: draft.lanes.map(l => ({ id: l.id, label: l.label })),
    nodes: draft.boxes.map(b => ({
      id: nodeId(b.lane, b.id),
      lane: b.lane,
      col: b.col,
      type: COLORS[b.color] ?? 'external',
      label: b.label,
      ...(b.sublabel === '' ? {} : { sublabel: b.sublabel }),
    })),
    edges: draft.edges.map((e, i) => {
      const [fl = '', fb = ''] = e.from.split('.');
      const [tl = '', tb = ''] = e.to.split('.');
      return {
        id: `e${i + 1}`,
        from: nodeId(fl, fb),
        to: nodeId(tl, tb),
        ...(e.label === '' ? {} : { label: e.label }),
        ...(e.role === '' ? {} : { role: ROLES[e.role] }),
      };
    }),
  };
}

/** JSON の意味（位置の欄を除いた物）。帯・箱（id・帯・名・補い・色）・線（id・端・字・役）・\@ で決めた箱の列。 */
function meaningOf(json: FigureJson, fixed: ReadonlySet<string>): string[] {
  const j = json as { meta?: { title?: unknown }, lanes?: { id?: unknown, label?: unknown }[], nodes?: Record<string, unknown>[], edges?: Record<string, unknown>[] };
  const s = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : v === undefined ? '' : JSON.stringify(v));
  const out = [`題: ${s(j.meta?.title)}`];
  for (const l of j.lanes ?? []) out.push(`帯 ${s(l.id)}: ${s(l.label)}`);
  for (const n of j.nodes ?? []) out.push(`箱 ${s(n.id)}: 帯 ${s(n.lane)} | ${s(n.label)} | ${s(n.sublabel)} | ${s(n.type)}${fixed.has(s(n.id)) ? ` | 列 ${s(n.col)}` : ''}`);
  for (const e of j.edges ?? []) out.push(`線 ${s(e.id)}: ${s(e.from)} -> ${s(e.to)} | ${s(e.label)} | ${s(e.role)}`);
  return out;
}

/**
 * 位置の欄（PLACEMENT_FIELDS。\@ で決めた箱の col は残す）を除き、object の鍵を並べ替えた字（配列の順は残す）。
 * 下書きから作った JSON とこれが同じなら、意味は同じ（足された欄・帯や箱や線の順・同じ行の重なりも違いになる。review-6 の指摘 2）。
 */
function canonical(json: FigureJson, fixed: ReadonlySet<string>): string {
  const copy = JSON.parse(JSON.stringify(json)) as Record<string, unknown>;
  for (const kind of ['nodes', 'edges'] as const) {
    for (const item of (copy[kind] ?? []) as Record<string, unknown>[]) {
      for (const f of PLACEMENT_FIELDS[kind]) if (!(kind === 'nodes' && f === 'col' && fixed.has(String(item.id)))) delete item[f];
    }
  }
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sort(copy));
}

/** JSON の意味が下書きと同じかを見る。違う所の行（下書きの側・JSON の側）を返す（同じなら空）。 */
export function meaningDiff(draft: Draft, json: FigureJson): string[] {
  const fixed = fixedNodes(draft);
  const made = draftToJson(draft);
  if (canonical(made, fixed) === canonical(json, fixed)) return [];
  const want = meaningOf(made, fixed);
  const have = meaningOf(json, fixed);
  const lines: string[] = [];
  for (const w of want) if (!have.includes(w)) lines.push(`下書き: ${w}`);
  for (const h of have) if (!want.includes(h)) lines.push(`JSON: ${h}`);
  return lines.length > 0 ? lines : ['JSON: 位置の欄のほかに、下書きから作った JSON と違う所がある（足された欄・帯や箱や線の順・同じ行の重なりなど）'];
}

/**
 * 位置の欄（図の意味を変えない欄）。Archify v3.3.2 の schemas/workflow.schema.json の nodes・edges の欄から選んだ。
 * 箱の width・height は命令が字から決めるので入れない。版を上げたら、schema と照らして揃える。
 */
export const PLACEMENT_FIELDS: Readonly<Record<'nodes' | 'edges', readonly string[]>> = {
  nodes: ['col', 'yOffset'],
  edges: ['labelDx', 'labelDy', 'labelSegment', 'labelAt', 'fromSide', 'toSide', 'route', 'channelX', 'channelY', 'bias', 'via'],
};

/** 下書きで \@ の列を決めた箱の JSON の id。 */
export function fixedNodes(draft: Draft): Set<string> {
  return new Set(draft.boxes.filter(b => b.fixed).map(b => nodeId(b.lane, b.id)));
}
