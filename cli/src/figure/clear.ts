// 整えた図（tidy の後の SVG）で、線と線の字を帯の枠線から離す（model を使わない。t-69tc）。
// Archify は線の字を帯の枠線に載せたり、線を帯の枠線の際に通したりする。位置の欄（labelDy など）を替えると Archify が線を引き直して別の傷が出るので、
// 描いた後の SVG の座標だけを動かす: 線の字は自分の線に沿って空いた所へずらし、帯の枠線の際を走る線の横（縦）の所は、帯の中を走る所も含めて、
// 帯の外（帯の間の中ほどか、いちばん外の枠線から離れた所）へ寄せる。
// 図の意味（帯・箱・字・色・線の端）は変えない。線の端の区切り（箱に付く所）は動かさない。

import { scaleOf, textWidth, viewBoxOf } from './fit.ts';

/** 帯の枠線とこれより近く平行に走る線は「際を走る」（映る px）。 */
export const NEAR_PX = 6;
/** 平行に並ぶ長さがこれより短ければ数えない（映る px。枠線を横切る所の角を拾わないため）。 */
export const RUN_PX = 20;
/** 線の字の地と帯の枠線の間に取る余白（映る px）。 */
const LABEL_GAP_PX = 3;
/** 帯の外（上の帯より上・下の帯より下）を走る線を、枠線から離す長さ（映る px）。 */
const OUTSIDE_PX = 14;
/** 線の角の丸み（Archify の線の d の Q の長さ）。 */
const RADIUS = 8;

/** 点。 */
export interface Pt { x: number, y: number }
/** 四角（左上と幅・高さ）。 */
export interface Box { x: number, y: number, w: number, h: number }
/** 帯の枠線 1 本（横なら y が at で x が from〜to、縦なら x が at で y が from〜to）。 */
export interface Rule { horizontal: boolean, at: number, from: number, to: number }

/** 線 1 本（path の属性と点）。 */
interface Edge { key: string, from: string, to: string, label: string, pts: Pt[], moved: boolean }
/** 線の字 1 つ（地の四角と、地からの字の位置）。 */
interface Label { key: string, text: string, box: Box, textAt: Pt, moved: boolean }

/** 属性の数を読む。 */
function num(attrs: string, name: string): number | undefined {
  const v = new RegExp(`(?:^|\\s)${name}="([-0-9.]+)"`).exec(attrs)?.[1];
  return v === undefined ? undefined : Number(v);
}

/** 属性の字を読む。 */
function str(attrs: string, name: string): string {
  return unescape(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? '');
}

/** XML の基本の 5 つ（&amp; など）を解いた字。 */
function unescape(text: string): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&apos;', '\'').replaceAll('&amp;', '&');
}

/** 数を SVG に書く形（0.1 まで。余分な 0 は書かない）。 */
function fmt(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** data-composition-points（`x,y;x,y;…`）を読む。 */
export function readPoints(text: string): Pt[] {
  return text.split(';').filter(s => s !== '').map((s) => {
    const [x, y] = s.split(',').map(Number);
    return { x: x ?? 0, y: y ?? 0 };
  });
}

/** 点の並びから、Archify の形の d（角を Q で丸める。丸みは 8 で、中の所は長さの半分まで。始まりと終わりの所は、端の分の 8 を残す）を作る。 */
export function pathOf(pts: Pt[]): string {
  const first = pts[0];
  if (first === undefined) return '';
  const parts = [`M ${fmt(first.x)} ${fmt(first.y)}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, c, b] = [pts[i - 1], pts[i], pts[i + 1]] as [Pt, Pt, Pt];
    const lin = Math.hypot(c.x - a.x, c.y - a.y);
    const lout = Math.hypot(b.x - c.x, b.y - c.y);
    const r = Math.min(RADIUS, i === 1 ? lin - RADIUS : lin / 2, i === pts.length - 2 ? lout - RADIUS : lout / 2);
    if (r <= 0) continue;
    const before = { x: c.x - (c.x - a.x) / lin * r, y: c.y - (c.y - a.y) / lin * r };
    const after = { x: c.x + (b.x - c.x) / lout * r, y: c.y + (b.y - c.y) / lout * r };
    parts.push(`L ${fmt(before.x)} ${fmt(before.y)} Q ${fmt(c.x)} ${fmt(c.y)} ${fmt(after.x)} ${fmt(after.y)}`);
  }
  const last = pts.at(-1) as Pt;
  parts.push(`L ${fmt(last.x)} ${fmt(last.y)}`);
  return parts.join(' ');
}

/** 2 つの四角が重なるか（m だけ a を広げて見る）。 */
function overlaps(a: Box, b: Box, m = 0): boolean {
  return a.x - m < b.x + b.w && a.x + a.w + m > b.x && a.y - m < b.y + b.h && a.y + a.h + m > b.y;
}

/** 線分が四角の中を通るか（四角は m だけ縮めて見る。線は縦か横）。 */
function segmentHits(p: Pt, q: Pt, b: Box, m = 0): boolean {
  const [x1, x2] = [Math.min(p.x, q.x), Math.max(p.x, q.x)];
  const [y1, y2] = [Math.min(p.y, q.y), Math.max(p.y, q.y)];
  return x2 > b.x + m && x1 < b.x + b.w - m && y2 > b.y + m && y1 < b.y + b.h - m;
}

/** 線分が横か縦か（どちらでもなければ undefined）。 */
function axisOf(p: Pt, q: Pt): 'h' | 'v' | undefined {
  if (Math.abs(p.y - q.y) < 0.5) return 'h';
  if (Math.abs(p.x - q.x) < 0.5) return 'v';
  return undefined;
}

/** 帯の枠線（4 本ずつ）。 */
function rulesOf(lanes: Box[]): Rule[] {
  return lanes.flatMap(l => [
    { horizontal: true, at: l.y, from: l.x, to: l.x + l.w },
    { horizontal: true, at: l.y + l.h, from: l.x, to: l.x + l.w },
    { horizontal: false, at: l.x, from: l.y, to: l.y + l.h },
    { horizontal: false, at: l.x + l.w, from: l.y, to: l.y + l.h },
  ]);
}

/**
 * 線分が、帯の枠線と near より近く平行に run より長く並ぶ枠線（無ければ空）。
 * 帯の間の中ほど（反対の側の枠線とも同じ近さ）を走る線は数えない（帯の間が狭い図では、それより離せないため）。
 */
export function nearRules(p: Pt, q: Pt, rules: Rule[], near: number, run: number): Rule[] {
  const axis = axisOf(p, q);
  if (axis === undefined) return [];
  const at = axis === 'h' ? p.y : p.x;
  const [lo, hi] = axis === 'h' ? [Math.min(p.x, q.x), Math.max(p.x, q.x)] : [Math.min(p.y, q.y), Math.max(p.y, q.y)];
  const along = rules.filter(r => r.horizontal === (axis === 'h') && Math.min(hi, r.to) - Math.max(lo, r.from) > run);
  return along.filter((r) => {
    const d = Math.abs(r.at - at);
    // 枠線の真上（離れ 0）は中ほどでない（符号が 0 なので、反対の側を探さない）。
    return d < near && !(d > 0 && along.some(o => o !== r && Math.sign(o.at - at) === -Math.sign(r.at - at) && Math.abs(Math.abs(o.at - at) - d) <= 1));
  });
}

/** 四角（地）を、帯の枠線が通るか（m だけ広げて見る）。 */
export function crossesRule(b: Box, rules: Rule[], m: number): boolean {
  return rules.some(r => r.horizontal
    ? r.at > b.y - m && r.at < b.y + b.h + m && r.from < b.x + b.w + m && r.to > b.x - m
    : r.at > b.x - m && r.at < b.x + b.w + m && r.from < b.y + b.h + m && r.to > b.y - m);
}

/** 図から読んだ物。 */
interface Parsed { lanes: Box[], titles: Box[], nodes: Map<string, { label: string, box: Box }>, edges: Edge[], labels: Label[], view: Box, scale: number }

/** 整えた SVG から、帯・帯の名・箱・線・線の字を読む。 */
function parse(svg: string): Parsed {
  const vb = viewBoxOf(svg);
  const view = { x: vb[0] ?? 0, y: vb[1] ?? 0, w: vb[2] ?? 0, h: vb[3] ?? 0 };
  const lanes: Box[] = [];
  for (const m of svg.matchAll(/<rect ([^>]*data-composition-frame-kind="lane"[^>]*)\/>/g)) {
    const a = m[1] ?? '';
    lanes.push({ x: num(a, 'x') ?? 0, y: num(a, 'y') ?? 0, w: num(a, 'width') ?? 0, h: num(a, 'height') ?? 0 });
  }
  const nodes = new Map<string, { label: string, box: Box }>();
  for (const m of svg.matchAll(/<g ([^>]*data-node-id="[^"]*"[^>]*)>((?:(?!<g\b)[\s\S])*?)<\/g>/g)) {
    const head = m[1] ?? '';
    const rect = [...(m[2] ?? '').matchAll(/<rect ([^>]*)\/>/g)].map(r => r[1] ?? '').find(a => !/class="c-mask"/.test(a));
    if (rect === undefined) continue;
    nodes.set(str(head, 'data-node-id'), { label: str(head, 'data-node-label'), box: { x: num(rect, 'x') ?? 0, y: num(rect, 'y') ?? 0, w: num(rect, 'width') ?? 0, h: num(rect, 'height') ?? 0 } });
  }
  const edges: Edge[] = [];
  for (const m of svg.matchAll(/<path ([^>]*data-composition-points="[^"]*"[^>]*)\/>/g)) {
    const a = m[1] ?? '';
    edges.push({ key: str(a, 'data-edge-key'), from: str(a, 'data-edge-from'), to: str(a, 'data-edge-to'), label: str(a, 'data-edge-label'), pts: readPoints(str(a, 'data-composition-points')), moved: false });
  }
  const labels: Label[] = [];
  for (const m of svg.matchAll(/<g ([^>]*data-edge-label="[^"]*"[^>]*)><rect ([^>]*)\/><text ([^>]*)>([^<]*)<\/text><\/g>/g)) {
    const [head, rect, text] = [m[1] ?? '', m[2] ?? '', m[3] ?? ''];
    const box = { x: num(rect, 'x') ?? 0, y: num(rect, 'y') ?? 0, w: num(rect, 'width') ?? 0, h: num(rect, 'height') ?? 0 };
    labels.push({ key: str(head, 'data-edge-key'), text: unescape(m[4] ?? ''), box, textAt: { x: (num(text, 'x') ?? 0) - box.x, y: (num(text, 'y') ?? 0) - box.y }, moved: false });
  }
  // 帯の名（箱にも線の字にも入らない字）の外枠を、字の幅の見立てで取る。
  const rest = svg.replace(/<g [^>]*data-(?:node-id|edge-label)="[^"]*"[^>]*>(?:(?!<g\b)[\s\S])*?<\/g>/g, '');
  const titles: Box[] = [];
  for (const m of rest.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)) {
    const a = m[1] ?? '';
    const fs = num(a, 'font-size') ?? 13;
    const w = textWidth(unescape(m[2] ?? ''), fs);
    const anchor = str(a, 'text-anchor');
    const x0 = (num(a, 'x') ?? 0) - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0);
    titles.push({ x: x0, y: (num(a, 'y') ?? 0) - fs * 0.85, w, h: fs * 1.1 });
  }
  return { lanes, titles, nodes, edges, labels, view, scale: scaleOf(svg) };
}

/** 線の名（`<元の箱> → <先の箱>「字」`）。 */
function edgeName(p: Parsed, e: Edge): string {
  const name = (id: string): string => p.nodes.get(id)?.label ?? id;
  return `${name(e.from)} → ${name(e.to)}${e.label === '' ? '' : `「${e.label}」`}`;
}

/**
 * 線の中の所（a → b）を、帯の枠線から離した座標の候補。帯の外の、枠線とほかの線（平行に並ぶ物）の間の中ほどと、いちばん外の枠線から OUTSIDE_PX 離した所。
 * 今より枠線から離れる物だけを、離れが NEAR_PX 以上の物を先に、元の所に近い順に並べる（帯の間が狭い図では、NEAR_PX まで離せない）。
 */
function segmentTargets(p: Parsed, edge: Edge, a: Pt, b: Pt, axis: 'h' | 'v', rules: Rule[]): number[] {
  const at = axis === 'h' ? a.y : a.x;
  const [lo, hi] = axis === 'h' ? [Math.min(a.x, b.x), Math.max(a.x, b.x)] : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
  const lines = [...new Set(rules.filter(r => r.horizontal === (axis === 'h') && r.to > lo && r.from < hi).map(r => r.at))].sort((x, y) => x - y);
  const first = lines[0];
  const last = lines.at(-1);
  if (first === undefined || last === undefined) return [];
  const others: number[] = [];
  for (const o of p.edges) {
    if (o === edge) continue;
    for (let k = 0; k + 1 < o.pts.length; k++) {
      const [c, d] = [o.pts[k], o.pts[k + 1]] as [Pt, Pt];
      if (axisOf(c, d) !== axis) continue;
      const [clo, chi] = axis === 'h' ? [Math.min(c.x, d.x), Math.max(c.x, d.x)] : [Math.min(c.y, d.y), Math.max(c.y, d.y)];
      if (Math.min(hi, chi) - Math.max(lo, clo) > 4) others.push(axis === 'h' ? c.y : c.x);
    }
  }
  const stops = [...new Set([...lines, ...others])].sort((x, y) => x - y);
  const clearance = (c: number): number => Math.min(...lines.map(l => Math.abs(l - c)), ...others.map(o => Math.abs(o - c)));
  const inLane = (c: number): boolean => p.lanes.some(l => axis === 'h' ? c > l.y && c < l.y + l.h : c > l.x && c < l.x + l.w);
  const [vlo, vhi] = axis === 'h' ? [p.view.y + 4, p.view.y + p.view.h - 4] : [p.view.x + 4, p.view.x + p.view.w - 4];
  const cands = [first - OUTSIDE_PX / p.scale, last + OUTSIDE_PX / p.scale];
  for (let i = 0; i + 1 < stops.length; i++) cands.push(((stops[i] ?? 0) + (stops[i + 1] ?? 0)) / 2);
  const now = Math.min(...lines.map(l => Math.abs(l - at)));
  const near = NEAR_PX / p.scale;
  return cands
    .filter(c => c >= vlo && c <= vhi && !inLane(c) && clearance(c) >= 3 / p.scale && clearance(c) > now + 1 / p.scale)
    .sort((x, y) => Number(clearance(y) >= near) - Number(clearance(x) >= near) || Math.abs(x - at) - Math.abs(y - at));
}

/** 線の中の所を動かした後の点の並びが、使えるか（隣の区切りの向きと長さを保ち、箱・帯の名・ほかの線の字に当たらず、ほかの線と重ねて走らない）。 */
function segmentFree(p: Parsed, edge: Edge, pts: Pt[], i: number): boolean {
  for (const j of [i - 1, i + 1]) {
    const [a0, b0, a1, b1] = [edge.pts[j], edge.pts[j + 1], pts[j], pts[j + 1]] as [Pt, Pt, Pt, Pt];
    const before = (b0.x - a0.x) + (b0.y - a0.y);
    const after = (b1.x - a1.x) + (b1.y - a1.y);
    if (Math.sign(before) !== Math.sign(after) || Math.abs(after) < RADIUS) return false;
  }
  for (const j of [i - 1, i, i + 1]) {
    const [a, b] = [pts[j], pts[j + 1]] as [Pt, Pt];
    if ([...p.nodes.values()].some(n => segmentHits(a, b, n.box, 1))) return false;
    if (p.titles.some(t => segmentHits(a, b, t, -2))) return false;
    // ほかの線の字の地の下を通さない（地が線を隠す）。
    if (p.labels.some(l => l.key !== edge.key && segmentHits(a, b, l.box, -1))) return false;
    // ほかの線と重ねて走らない。
    for (const o of p.edges) {
      if (o === edge) continue;
      for (let k = 0; k + 1 < o.pts.length; k++) {
        const [c, d] = [o.pts[k], o.pts[k + 1]] as [Pt, Pt];
        const ax = axisOf(a, b);
        if (ax === undefined || ax !== axisOf(c, d)) continue;
        const gap = ax === 'h' ? Math.abs(a.y - c.y) : Math.abs(a.x - c.x);
        const [lo, hi] = ax === 'h' ? [Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)), Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x))] : [Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)), Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y))];
        if (gap < 4 && hi - lo > 4) return false;
      }
    }
  }
  return true;
}

/** 線の字の地が置けるか（帯の枠線・箱・帯の名・ほかの字・ほかの線・自分の線の端に当たらず、図の中）。 */
function labelFree(p: Parsed, label: Label, box: Box, rules: Rule[]): boolean {
  const s = p.scale;
  if (box.x < p.view.x + 2 || box.y < p.view.y + 2 || box.x + box.w > p.view.x + p.view.w - 2 || box.y + box.h > p.view.y + p.view.h - 2) return false;
  if (crossesRule(box, rules, LABEL_GAP_PX / s)) return false;
  if ([...p.nodes.values()].some(n => overlaps(box, n.box, 2 / s))) return false;
  if (p.titles.some(t => overlaps(box, t, 2 / s))) return false;
  if (p.labels.some(o => o !== label && overlaps(box, o.box, 2 / s))) return false;
  for (const e of p.edges) {
    if (e.key === label.key) {
      // 自分の線の端（矢じりと出る所）は隠さない。
      const [start, end] = [e.pts[0], e.pts.at(-1)];
      if (start !== undefined && overlaps(box, { x: start.x, y: start.y, w: 0, h: 0 }, 4 / s)) return false;
      if (end !== undefined && overlaps(box, { x: end.x, y: end.y, w: 0, h: 0 }, 12 / s)) return false;
      continue;
    }
    for (let k = 0; k + 1 < e.pts.length; k++) if (segmentHits(e.pts[k] as Pt, e.pts[k + 1] as Pt, box, -1)) return false;
  }
  return true;
}

/** 線の字の地を置く所の候補（自分の線に沿って、線の上・線の両わき）。元の所から近い順。 */
function labelCandidates(p: Parsed, label: Label): Box[] {
  const edge = p.edges.find(e => e.key === label.key);
  if (edge === undefined) return [];
  const { w, h } = label.box;
  const c0 = { x: label.box.x + w / 2, y: label.box.y + h / 2 };
  const step = 2 / p.scale;
  const out: { box: Box, d: number }[] = [];
  for (let k = 0; k + 1 < edge.pts.length; k++) {
    const [a, b] = [edge.pts[k], edge.pts[k + 1]] as [Pt, Pt];
    const axis = axisOf(a, b);
    if (axis === undefined) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (let t = 0; t <= len; t += step) {
      const c = { x: a.x + (b.x - a.x) * t / len, y: a.y + (b.y - a.y) * t / len };
      const off = axis === 'h' ? [{ x: 0, y: 0 }, { x: 0, y: -(h / 2 + 2 / p.scale) }, { x: 0, y: h / 2 + 2 / p.scale }] : [{ x: 0, y: 0 }, { x: -(w / 2 + 2 / p.scale), y: 0 }, { x: w / 2 + 2 / p.scale, y: 0 }];
      for (const o of off) {
        const center = { x: c.x + o.x, y: c.y + o.y };
        out.push({ box: { x: center.x - w / 2, y: center.y - h / 2, w, h }, d: Math.hypot(center.x - c0.x, center.y - c0.y) });
      }
    }
  }
  return out.sort((x, y) => x.d - y.d).map(x => x.box);
}

/**
 * 線の i 番目の所が帯の枠線の際を走っていれば、寄せ先の候補を順に試し、使える最初の所へ寄せて、動かした行を返す（寄せなければ undefined）。
 * その所に載る自分の線の字も一緒に動かし、行き先が空いていなければ（labelFree）、自分の線に沿って置き直す。置けなければ、その寄せ先を捨てる。
 */
function shiftSegment(p: Parsed, edge: Edge, i: number, rules: Rule[]): string | undefined {
  const near = NEAR_PX / p.scale;
  const [a, b] = [edge.pts[i], edge.pts[i + 1]] as [Pt, Pt];
  const axis = axisOf(a, b);
  if (axis === undefined || nearRules(a, b, rules, near, RUN_PX / p.scale).length === 0) return undefined;
  const at = axis === 'h' ? a.y : a.x;
  const riding = p.labels.filter((l) => {
    if (l.key !== edge.key) return false;
    const center = { x: l.box.x + l.box.w / 2, y: l.box.y + l.box.h / 2 };
    const along = axis === 'h' ? center.x >= Math.min(a.x, b.x) && center.x <= Math.max(a.x, b.x) : center.y >= Math.min(a.y, b.y) && center.y <= Math.max(a.y, b.y);
    const off = axis === 'h' ? Math.abs(center.y - at) : Math.abs(center.x - at);
    return along && off <= (axis === 'h' ? l.box.h : l.box.w) / 2 + near;
  });
  for (const c of segmentTargets(p, edge, a, b, axis, rules)) {
    const pts = edge.pts.map(q => ({ ...q }));
    for (const j of [i, i + 1]) {
      const q = pts[j] as Pt;
      if (axis === 'h') q.y = c;
      else q.x = c;
    }
    if (!segmentFree(p, edge, pts, i)) continue;
    const before = { pts: edge.pts, boxes: riding.map(l => l.box) };
    edge.pts = pts;
    let placed = true;
    for (const l of riding) {
      const shifted = axis === 'h' ? { ...l.box, y: l.box.y + c - at } : { ...l.box, x: l.box.x + c - at };
      const box = labelFree(p, l, shifted, rules) ? shifted : labelCandidates(p, { ...l, box: shifted }).find(x => labelFree(p, l, x, rules));
      if (box === undefined) {
        placed = false;
        break;
      }
      l.box = box;
    }
    if (!placed) {
      edge.pts = before.pts;
      riding.forEach((l, k) => l.box = before.boxes[k] as Box);
      continue;
    }
    for (const l of riding) l.moved = true;
    edge.moved = true;
    return `線 ${edgeName(p, edge)} の${axis === 'h' ? '横' : '縦'}の所を、帯の枠線の際から離した（${fmt(at)} → ${fmt(c)}）`;
  }
  return undefined;
}

/** 線と線の字を帯の枠線から離した結果。 */
export interface ClearResult {
  /** 直した SVG。 */
  svg: string
  /** 動かした物（1 行に 1 つ）。 */
  moved: string[]
}

/**
 * 整えた SVG の、帯の枠線に載る線の字と、帯の枠線の際を走る線の中の所を動かす。帯の無い図・動かす物の無い図は、そのまま返す。
 * 1. 線の中の所（両の端の区切りでない所）が枠線と近く平行なら、帯の間の中ほどか、帯の外へ枠線から離した所へ寄せる（その所に載る線の字も一緒に）。
 * 2. 線の字の地を帯の枠線が通るなら、自分の線に沿って、何にも当たらない近い所へずらす。
 * 置ける所が無ければ動かさない（寸法の検査の助言に残る）。
 */
export function clearLaneRules(svg: string): ClearResult {
  const p = parse(svg);
  if (p.lanes.length === 0) return { svg, moved: [] };
  const rules = rulesOf(p.lanes);
  const moved: string[] = [];
  // 寄せた所が空けた場所に、別の所が寄せられることがあるので、動く物が無くなるまで回す（3 回まで）。
  for (let round = 0; round < 3; round++) {
    let any = false;
    for (const edge of p.edges) {
      for (let i = 1; i + 2 < edge.pts.length; i++) {
        const line = shiftSegment(p, edge, i, rules);
        if (line === undefined) continue;
        moved.push(line);
        any = true;
      }
    }
    if (!any) break;
  }
  for (const label of p.labels) {
    if (!crossesRule(label.box, rules, 0)) continue;
    const box = labelCandidates(p, label).find(b => labelFree(p, label, b, rules));
    const edge = p.edges.find(e => e.key === label.key);
    if (box === undefined) continue;
    label.box = box;
    label.moved = true;
    moved.push(`線の字「${label.text}」（${edge === undefined ? label.key : edgeName(p, edge)}）を、帯の枠線から外した`);
  }
  let out = svg.replace(/<path ([^>]*data-composition-points="[^"]*"[^>]*)\/>/g, (whole, attrs: string) => {
    const edge = p.edges.find(e => e.key === str(attrs, 'data-edge-key'));
    if (edge?.moved !== true) return whole;
    const pts = edge.pts.map(q => `${fmt(q.x)},${fmt(q.y)}`).join(';');
    return `<path ${attrs.replace(/data-composition-points="[^"]*"/, `data-composition-points="${pts}"`).replace(/(^|\s)d="[^"]*"/, `$1d="${pathOf(edge.pts)}"`)}/>`;
  });
  out = out.replace(/<g ([^>]*data-edge-label="[^"]*"[^>]*)><rect ([^>]*)\/><text ([^>]*)>([^<]*)<\/text><\/g>/g, (whole, head: string, rect: string, text: string, body: string) => {
    const label = p.labels.find(l => l.key === str(head, 'data-edge-key'));
    if (label?.moved !== true) return whole;
    const set = (a: string, name: string, v: number): string => a.replace(new RegExp(`(^|\\s)${name}="[-0-9.]+"`), `$1${name}="${fmt(v)}"`);
    const r = set(set(rect, 'x', label.box.x), 'y', label.box.y);
    const t = set(set(text, 'x', label.box.x + label.textAt.x), 'y', label.box.y + label.textAt.y);
    return `<g ${head}><rect ${r}/><text ${t}>${body}</text></g>`;
  });
  return { svg: out, moved };
}
