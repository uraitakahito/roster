// Archify の SVG を、文書の図の決まり（_shared/figures.md）の形に整える。
// 外す物: 埋め込みの字形・Archify の CSS・metadata（NOTICE の文）・絵の印（icon）・対話の印。
// 足す物: 文書の色の変数を当てる style（図ごと）・幅の指定・lang="ja"・role="img" と aria-label・図ごとの id の頭・作図の 1 行の注。
import { LABEL_PX, PAGE_WIDTH, scaleOf, SUB_PX, textWidth } from './fit.ts';

/** 整える時に要る物。 */
export interface TidyOptions {
  /** 図ごとの頭（id と style の class に付ける。英数字と - だけ）。 */
  prefix: string
  /** 作図の注に書く Archify のバージョン（v3.3.2 など）。 */
  version: string
  /** sequence の図の、矢印ごとの注（JSON の messages[].note。矢印の順）。字を大きくした大きさで折り返し直す。 */
  notes?: readonly (string | undefined)[]
  /** 注の字の幅の見立てに足す余裕（割合）。字の見立ては、英語の語が続く行で実の幅より 3% ほど狭い。 */
  noteSlack?: number
  /** 線の字の地を、字の高さに詰める（下書きから作った関わりの図）。 */
  tightMasks?: boolean
  /** その種類だけの色（`.頭` を渡すと、足す規則を返す）。 */
  style?: (scope: string) => string
  /** 箱の中の字を、箱の中ほどに並べ直すか（既定は並べ直す。時間の図の札と棒は、字の場所を Archify に任せる）。 */
  center?: boolean
}

/** 色の変数を当てる style（図ごとに class で閉じる）。 */
function styleFor(p: string): string {
  const s = `.${p}`;
  return [
    `${s} .t-primary{fill:var(--fg)}`,
    `${s} :is(.t-muted,.t-dim,[class^="t-edge"]){fill:var(--mute)}`,
    `${s} [class^="t-"]:not(.t-primary,.t-muted,.t-dim,[class^="t-edge"]){fill:var(--fg)}`,
    `${s} .c-mask{fill:var(--bg);stroke:none}`,
    `${s} :is(.c-lane,.c-lane-rule,.c-region,.c-security-group){fill:none;stroke:var(--line)}`,
    `${s} .c-lane-wash{fill:var(--card);stroke:none}`,
    `${s} .c-external{fill:var(--bg);stroke:var(--line)}`,
    `${s} :is(.c-backend,.c-frontend){fill:var(--bg);stroke:var(--a)}`,
    `${s} .c-security{fill:var(--bg);stroke:var(--ng)}`,
    `${s} .c-cloud{fill:var(--bg);stroke:var(--mid)}`,
    `${s} :is(.c-database,.c-messagebus){fill:var(--bg);stroke:var(--ok)}`,
    `${s} [data-node-id]>rect:not(.c-mask){stroke-width:2px}`,
    `${s} :is(path,line,polyline)[data-edge-from]{fill:none;stroke:var(--mute)}`,
    // sequence の矢印（線は群の中の path）と寿命の線（群の外の a-default の点線）。
    `${s} [data-edge-from]>path{fill:none;stroke:var(--mute)}`,
    `${s} [data-edge-from]>path.a-emphasis{stroke:var(--a)}`,
    `${s} path.a-default:not([data-edge-from],[data-composition-edge-from]){fill:none;stroke:var(--line)}`,
    `${s} marker .m-emphasis{fill:var(--a)}`,
    `${s} marker :is(polygon,path){fill:var(--mute)}`,
    `${s} .c-grid{display:none}`,
    `${s} text{font-family:inherit}`,
  ].join('');
}

/** 箱の群（箱の <g> の開きから、自分の閉じの </g> まで。icon の <g> を外した後なので、中に <g> は無い）。 */
const NODE_GROUP = /<g [^>]*data-node-id="[^"]*"[^>]*>(?:(?!<g\b)[\s\S])*?<\/g>/g;

/** 箱の中の字を、箱の上下の中ほどに並べ直す（字を大きくした分、上の枠に寄るため）。 */
function centerNodeTexts(svg: string): string {
  return svg.replace(NODE_GROUP, (group) => {
    const r = /<rect [^>]*?\sy="([-0-9.]+)"[^>]*?\sheight="([0-9.]+)"/.exec(group);
    if (!r) return group;
    const sizes = [...group.matchAll(/<text [^>]*?font-size="([0-9.]+)"/g)].map(m => Number(m[1]));
    if (sizes.length === 0) return group;
    const gap = sizes.length > 1 ? (sizes[0] ?? 0) * 0.35 : 0;
    const total = sizes.reduce((a, b) => a + b, 0) + gap * (sizes.length - 1);
    let y = Number(r[1]) + Number(r[2]) / 2 - total / 2;
    return group.replace(/(<text [^>]*?\sy=")([-0-9.]+)("[^>]*?font-size="([0-9.]+)")/g, (_m, head: string, _old: string, tail: string, fs: string) => {
      y += Number(fs);
      const at = y - Number(fs) * 0.15;
      y += gap;
      return `${head}${at.toFixed(1)}${tail}`;
    });
  });
}

/** 元の字の大きさ（Archify の SVG の単位）から、縮めた後に 13px（10 以上の字）か 10px（10 より小さい字）で映る大きさ。 */
function enlarged(original: number, scale: number): number {
  return (original >= 10 ? LABEL_PX : SUB_PX) / scale;
}

/**
 * 線の字の地（c-mask の rect）を、大きくした字の幅に左右 3px（映る px）の余白を足した幅と、字の 1.4 倍の高さにする（中心はそのまま。元より小さくはしない）。字の大きさを替える前に呼ぶ。
 * workflow の線の字は `<g data-edge-label>` の中に、sequence の矢印の字は矢印の群の中の `<g data-detail="context">` の中に、地と字がある。
 * tight なら、高さは字の上下の端までにする（線のすぐ上に字を置く図で、地が矢じりや線を切らないように）。
 */
function growEdgeMasks(svg: string, scale: number, tight: boolean): string {
  return svg.replace(/<g (?:[^>]*data-edge-label="[^"]*"[^>]*|data-detail="context")>(?:(?!<g\b)[\s\S])*?<\/g>/g, (group) => {
    const fs = Number(/<text [^>]*?font-size="([0-9.]+)"/.exec(group)?.[1] ?? 0);
    if (!(fs > 0)) return group;
    const size = enlarged(fs, scale);
    const label = /<text [^>]*>([^<]*)<\/text>/.exec(group)?.[1] ?? '';
    return group.replace(/<rect ([^>]*)\/>/, (rect, attrs: string) => {
      const num = (name: string): number | undefined => {
        const v = new RegExp(`(?:^|\\s)${name}="([-0-9.]+)"`).exec(attrs)?.[1];
        return v === undefined ? undefined : Number(v);
      };
      const [x, y, w, h] = [num('x'), num('y'), num('width'), num('height')];
      if (x === undefined || y === undefined || w === undefined || h === undefined) return rect;
      const nw = Math.max(w, textWidth(label, size) + 6 / scale);
      const nh = tight ? size * 1.15 : Math.max(h, size * 1.4);
      const baseline = Number(/<text [^>]*?\sy="([-0-9.]+)"/.exec(group)?.[1] ?? y + h / 2);
      const set = (a: string, name: string, v: number): string => a.replace(new RegExp(`(^|\\s)${name}="[-0-9.]+"`), `$1${name}="${v.toFixed(1)}"`);
      let a = attrs;
      a = set(a, 'x', x + w / 2 - nw / 2);
      a = set(a, 'y', tight ? baseline - size * 0.92 : y + h / 2 - nh / 2);
      a = set(a, 'width', nw);
      a = set(a, 'height', nh);
      return `<rect ${a}/>`;
    });
  });
}

/** 字の折り返しの切れ目（この字の後で切ってよい）。Archify の注と同じく、/ . - ? & = # _ と、日本語の字（開き括弧の後と、閉じ括弧・句読点・・・ー・小さい仮名の前では切らない）。 */
function breakAfter(ch: string, next: string | undefined): boolean {
  if (next !== undefined && /[、。）」】』,.)\]・ーぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/.test(next)) return false;
  if (/[（「【『([]/.test(ch)) return false;
  return /[/.\-?&=#_、。]/.test(ch) || (ch.codePointAt(0) ?? 0) > 0x2e7f;
}

/** 字を、大きさ px で幅 limit に収まる行に折り返す（空白で切ったら、空白は落とす。切れ目が無ければ字の所で切る）。 */
export function wrapText(text: string, px: number, limit: number): string[] {
  const lines: string[] = [];
  let line: string[] = [];
  for (const ch of text) {
    if (line.length === 0 && ch === ' ') continue;
    line.push(ch);
    // 幅を超えている間、切れ目を探して前を行にする（切った残りに字を足しても、まだ超えることがある）。
    while (line.length > 1 && textWidth(line.join(''), px) > limit) {
      const last = line.length - 1;
      let cut = last;
      for (let i = last - 1; i >= 0; i--) {
        if (line[i] === ' ' && i > 0) {
          cut = i;
          break;
        }
        if (breakAfter(line[i] ?? '', line[i + 1])) {
          cut = i + 1;
          break;
        }
      }
      lines.push(line.slice(0, cut).join('').trimEnd());
      line = [...line.slice(cut).join('').trimStart()];
    }
  }
  if (line.length > 0) lines.push(line.join(''));
  return lines;
}

/** XML の字に逃がす。 */
function xml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * sequence の図の注を、字を大きくした後の大きさで折り返し直す（Archify は 7 の字で折り返すので、大きくすると隣の寿命の線を越える）。
 * 注は矢印の群（data-edge-key が矢印の順）の中にあり、矢印の渡る寿命の線の間のうち、いちばん広い間（同じ広さなら左）に収める。
 * 字は JSON の注から取る（Archify の行の切れ目で落ちた空白を戻すため）。地（c-mask）は、折り返した字を覆う大きさにし（無ければ足す）、字と一緒に `<g data-detail="note">` で包む（寸法の検査が地と字を組にする）。
 */
function rewrapNotes(svg: string, notes: readonly (string | undefined)[], scale: number, slack: number): string {
  const lifelines = [...svg.matchAll(/<path d="M ([-0-9.]+) [-0-9.]+ L \1 [-0-9.]+" class="a-default"[^>]*stroke-dasharray[^>]*\/>/g)].map(m => Number(m[1])).sort((a, b) => a - b);
  // 矢印の群の頭（属性の並びと、Archify が足す data-edge-id・変化の印の属性に依らない）。
  const starts = [...svg.matchAll(/<g [^>]*\bdata-edge-key="([0-9]+)"[^>]*>/g)].filter(m => /\bdata-edge-from="/.test(m[0]));
  if (lifelines.length < 2 || starts.length === 0) return svg;
  const size = SUB_PX / scale;
  const lineHeight = size * 1.3;
  let out = '';
  let at = 0;
  starts.forEach((start, i) => {
    const from = start.index;
    const to = starts[i + 1]?.index ?? svg.length;
    out += svg.slice(at, from);
    at = to;
    let part = svg.slice(from, to);
    const note = notes[Number(start[1])];
    const text = /<text data-detail="context" x="([-0-9.]+)" y="([-0-9.]+)" class="t-muted" font-size="([0-9.]+)">[\s\S]*?<\/text>/.exec(part);
    const points = /data-composition-points="([-0-9.]+),[-0-9.]+;([-0-9.]+),[-0-9.]+"/.exec(part);
    if (note === undefined || note === '' || text === null || points === null) {
      out += part;
      return;
    }
    const [x, y] = [Number(text[1]), Number(text[2])];
    const [a, b] = [Number(points[1]), Number(points[2])].sort((p, q) => p - q) as [number, number];
    const inside = lifelines.filter(l => l >= a - 8 && l <= b + 8);
    let right = inside.at(-1) ?? b;
    let widest = -1;
    for (let k = 0; k + 1 < inside.length; k++) {
      const gap = (inside[k + 1] ?? 0) - (inside[k] ?? 0);
      if (gap > widest + 0.5) {
        widest = gap;
        right = inside[k + 1] ?? right;
      }
    }
    const lines = wrapText(note, size, (right - x - 6 / scale) / (1 + slack));
    const spans = lines.map((l, k) => `<tspan x="${x}" dy="${k === 0 ? 0 : lineHeight.toFixed(1)}">${xml(l)}</tspan>`).join('');
    const width = Math.max(...lines.map(l => textWidth(l, size))) * (1 + slack);
    const mask = `<rect data-detail="context" data-graph-role="message-note-background" x="${(x - 2).toFixed(1)}" y="${(y - size).toFixed(1)}" width="${(width + 4).toFixed(1)}" height="${((lines.length - 1) * lineHeight + size * 1.3).toFixed(1)}" rx="2" class="c-mask"/>`;
    part = part.replace(/<rect [^>]*data-graph-role="message-note-background"[^>]*\/>/, '');
    // 置き換えは関数で渡す（注の字の $' などを、置き換えの印と読ませない）。
    part = part.replace(text[0], () => `<g data-detail="note">${mask}<text data-detail="context" x="${x}" y="${y}" class="t-muted" font-size="${text[3]}">${spans}</text></g>`);
    out += part;
  });
  return out + svg.slice(at);
}

/** SVG から取り出した字（XML の字なので `&`・`<` は逃がしてある）を、属性の値に入れる形にする（`"` だけを逃がす）。 */
function attr(text: string): string {
  return text.replaceAll('"', '&quot;');
}

/** Archify の SVG（明るい用の 1 枚）を整える。 */
export function tidySvg(source: string, options: TidyOptions): string {
  const p = options.prefix;
  if (!/^[a-z][a-z0-9-]*$/.test(p)) throw new Error(`図の頭は英小文字・数字・- にしてください: ${p}`);
  const scale = scaleOf(source);
  let s = source;
  s = s.replace(/<\?xml[^>]*\?>\s*/, '');
  s = s.replace(/<style>[\s\S]*?<\/style>/g, '');
  s = s.replace(/<metadata[\s\S]*?<\/metadata>/g, '');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<desc[^>]*>[\s\S]*?<\/desc>/g, '');
  s = s.replace(/<rect class="archify-bake-background"[^>]*\/>/g, '');
  s = s.replace(/<pattern[\s\S]*?<\/pattern>/g, '');
  s = s.replace(/<rect [^>]*url\(#grid\)[^>]*\/>/g, '');
  s = s.replace(/<g [^>]*data-semantic-sigil[^>]*>[\s\S]*?<\/g>/g, '');
  if (options.notes !== undefined) s = rewrapNotes(s, options.notes, scale, options.noteSlack ?? 0);
  // 線の字の地を広げてから、字を大きくする（縮めた後に 13px・10px で映るように）。
  s = growEdgeMasks(s, scale, options.tightMasks === true);
  s = s.replace(/font-size="([0-9.]+)"/g, (_m, v: string) => `font-size="${enlarged(Number(v), scale).toFixed(1)}"`);
  if (options.center !== false) s = centerNodeTexts(s);
  // 対話の印（文書の図では働かない）を外す。
  s = s.replace(/\s(tabindex|aria-pressed|data-animate|role)="[^"]*"/g, '');
  s = s.replace(/\saria-label="Focus [^"]*"/g, '');
  s = s.replace(/\sstyle="--step:[0-9]+"/g, '');
  // id に図ごとの頭を付け、中の参照（url(#…)・href="#…"）も替える（1 ページに図を 2 つ置いても重ならない）。
  const ids = [...new Set([...s.matchAll(/\sid="([^"]+)"/g)].map(m => m[1] ?? ''))];
  for (const id of ids) {
    const q = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`(\\s)id="${q}"`, 'g'), `$1id="${p}-${id}"`).replaceAll(`url(#${id})`, `url(#${p}-${id})`).replaceAll(`href="#${id}"`, `href="#${p}-${id}"`);
  }
  const title = /<title id="[^"]*">([^<]*)<\/title>/.exec(s)?.[1] ?? '図';
  s = s.replace(/<svg\b[^>]*>/, (root) => {
    const vb = /viewBox="([^"]+)"/.exec(root)?.[1] ?? `0 0 ${PAGE_WIDTH} 280`;
    const width = Math.min(PAGE_WIDTH, Number(vb.trim().split(/[\s,]+/)[2] ?? PAGE_WIDTH));
    return `<svg viewBox="${vb}" width="100%" role="img" lang="ja" aria-label="${attr(title)}" data-fig="archify" class="${p}" style="max-width:${Math.round(width)}px" xmlns="http://www.w3.org/2000/svg"><!-- 作図: Archify ${options.version}（Apache-2.0） --><style>${styleFor(p)}${options.style?.(`.${p}`) ?? ''}</style>`;
  });
  s = s.replace(/<title id="[^"]*">[^<]*<\/title>/, '');
  s = s.replace(/>\s+</g, '><').trim();
  return s;
}
