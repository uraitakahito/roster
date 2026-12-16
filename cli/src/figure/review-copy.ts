// レビュー用の写し: ページの図の SVG を字に替えた物（roster page path --review が作る）。
// レビューのメンバーはページの file を丸ごと読むので、目に見えない座標や色の字まで文脈に入る（図の多いページでは字の 8 割）。図の意味だけを字で渡す。

/** 図のすぐ後ろに embed が残した下書き。 */
const SOURCE = /^\s*<pre hidden[^>]*\sdata-fig-src="[^"]*">([\s\S]*?)<\/pre>/;
/** 手描きの図のうち、これより大きい物だけを字にする（小さい物は形のまま残す。字だけにすると、木の行き先や棒の長さが消える）。 */
const HAND_DRAWN_LIMIT = 10 * 1024;

const escapeText = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * 図のすぐ後ろに残す下書き（見えない `<pre>`。id は図の印と同じ）。`#` の行は書き手の控えなので、ページに載せない。
 * hidden だけだと、ページの style の `pre{display:…}` に負けて見えるので、style でも隠す。
 */
export function sourceBlock(id: string, draft: string): string {
  const lines = draft.split('\n').filter(line => line.trim() !== '' && !line.trim().startsWith('#'));
  return `<pre hidden style="display:none" data-fig-src="${id}">${escapeText(lines.join('\n'))}</pre>`;
}

/** 図を字に替えた数と、替えた後の HTML。 */
export interface ReviewCopy {
  html: string
  /** 下書きに替えた図の数。 */
  drafts: number
  /** 図の中の字と線の端に替えた図の数（下書きを残す前のページ）。 */
  texts: number
  /** 図の中の字だけに替えた、大きい手描きの図の数。 */
  drawn: number
}

const attr = (tag: string, name: string): string => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '';

/** 図の中の字（`<text>` ごとに 1 行）。style・defs の字は入れない。 */
function textsOf(svg: string): string[] {
  const body = svg.replace(/<(style|defs)\b[\s\S]*?<\/\1>/g, '');
  return [...body.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/g)]
    .map(m => (m[1] ?? '').replace(/<title\b[\s\S]*?<\/title>/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(t => t !== '');
}

/** Archify の図の線（「a → b: 字」）。端の名は箱の名で書き、同じ名の箱が 2 つあれば帯の名を添える。 */
function edgesOf(svg: string): string[] {
  const nodes = new Map<string, { label: string, context: string }>();
  for (const [tag] of svg.matchAll(/<g\b[^>]*\sdata-node-id="[^"]*"[^>]*>/g)) {
    nodes.set(attr(tag, 'data-node-id'), { label: attr(tag, 'data-node-label'), context: attr(tag, 'data-node-context') });
  }
  const labels = [...nodes.values()].map(n => n.label);
  const name = (id: string): string => {
    const node = nodes.get(id);
    if (node === undefined || node.label === '') return id;
    return node.context !== '' && labels.filter(l => l === node.label).length > 1 ? `${node.label}（${node.context}）` : node.label;
  };
  const seen = new Set<string>();
  return [...svg.matchAll(/<\w+\b[^>]*\sdata-edge-from="[^"]*"[^>]*>/g)].flatMap(([tag]) => {
    const [from, to, label] = [attr(tag, 'data-edge-from'), attr(tag, 'data-edge-to'), attr(tag, 'data-edge-label')];
    // 線の形と線の字が、同じ線の印を別々に持つ。
    const key = attr(tag, 'data-edge-key') || attr(tag, 'data-edge-id') || `${from} ${to} ${label}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [`${name(from)} → ${name(to)}${label === '' ? '' : `: ${label}`}`];
  });
}

/** 頭から閉じまでの `<svg>`（入れ子は外側だけ）の場所。 */
function svgRanges(html: string): [number, number][] {
  const ranges: [number, number][] = [];
  let depth = 0;
  let start = 0;
  for (const m of html.matchAll(/<svg\b[^>]*>|<\/svg>/g)) {
    if (m[0] !== '</svg>') {
      if (m[0].endsWith('/>')) continue;
      if (depth === 0) start = m.index;
      depth += 1;
    }
    else if (depth > 0) {
      depth -= 1;
      if (depth === 0) ranges.push([start, m.index + m[0].length]);
    }
  }
  return ranges;
}

/** ページの図を字に替える。手描きの小さい図と、図でない所は、1 字も変えない。 */
export function reviewCopy(html: string): ReviewCopy {
  const copy: ReviewCopy = { html: '', drafts: 0, texts: 0, drawn: 0 };
  let at = 0;
  for (const [start, end] of svgRanges(html)) {
    const svg = html.slice(start, end);
    const tag = /^<svg\b[^>]*>/.exec(svg)?.[0] ?? '';
    const block = (how: string, lines: string[]): string => `<pre>【図: ${attr(tag, 'aria-label')}】${how}\n${lines.join('\n')}</pre>`;
    let to = end;
    let text: string | undefined;
    if (attr(tag, 'data-fig') === 'archify') {
      const source = SOURCE.exec(html.slice(end));
      if (source !== null) {
        to = end + source[0].length;
        text = block('図の下書き', [source[1] ?? '']);
        copy.drafts += 1;
      }
      else {
        text = block('図の中の字と、線の端。色と形は元のページで見る', [...textsOf(svg), ...edgesOf(svg)]);
        copy.texts += 1;
      }
    }
    else if (Buffer.byteLength(svg) > HAND_DRAWN_LIMIT) {
      text = block('手描きの図の中の字だけ。形は元のページで見る', textsOf(svg));
      copy.drawn += 1;
    }
    if (text === undefined) continue;
    copy.html += html.slice(at, start) + text;
    at = to;
  }
  copy.html += html.slice(at);
  return copy;
}
