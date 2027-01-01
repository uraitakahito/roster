// 文書に埋めた図を、ブラウザの寸法で検査する（model を使わない）: 字が箱からはみ出す・字と字が重なる・線の字が箱に重なる・映る字が小さすぎる。
// 時系列は札の中に字が収まるか（札の余白は Archify が小さく取るので、緩く見る）、時間割は字が棒に重ならないかを見る。どの図も、図の外へ出た字・塗りの抜けた形（黒）・Archify の英語の残りを見る。
// 帯の枠線との傷（線の字が枠線に載る・線が枠線の際を走る・線が帯の名をかすめる）は助言として数える（止めない。embed が clear.ts で先に離すので、残るのは離せなかった物。t-69tc）。
// 線が箱の枠をかすめるような、ほかの寸法で数えにくい傷は数えない（Haiku の画像の検査が拾う）。
// この script の判じは、ブラウザが要るので CI では試さない。Chrome のある手元でだけ流す試験がある（test/figure-chrome.test.ts）。

import { NEAR_PX, RUN_PX } from './clear.ts';

/** 寸法の検査で見つけた傷 1 つ。 */
export interface Flaw {
  kind: string
  text: string
  node?: string
  px?: number
}

/** 助言の傷の種類（寸法の検査で数えるが、shot を止めない）。 */
export const ADVICE_KINDS: readonly string[] = ['線の字が帯の枠線に載る', '線が帯の枠線の際を走る', '線が帯の名をかすめる'];
/** 線と帯の名の外枠がこれより近ければ「かすめる」（映る px）。 */
export const GRAZE_PX = 8;

/** 箱の内側に取る余白（映る px。縮めた図では SVG の単位に直して当てる）。字の外枠がこの内に入らなければ「はみ出し」。 */
export const INSET = 6;
/** 時系列の札の内側に取る余白（映る px）。 */
export const CARD_INSET = 1;
/** Archify が時間の図と関わりの図に足す英語の字（整える側が外すか、日本語にする物）。残れば、バージョンが替わって整える側の型が外れている。 */
export const LEFTOVER = /Observed events|Sequence participant|Lifecycle state|Measured timing|Illustrative|^Time:|Wall-clock|wall-clock|^Operation$|compressed|UTC[+-]\d|^[0-9.,]+ (s|ms)$/;
/** 下書きから作った関わりの図の、箱の title に残る英語（後ろに状態の補いが付くので、LEFTOVER の「30 s」などの型は、書き手の字に当たる）。 */
export const TITLE_LEFTOVER = /Sequence participant|Lifecycle state/;
/** これより小さく映る字は「小さい字」（px）。 */
export const MIN_PX = 9.5;

/** ブラウザで動かす検査（結果は `<pre id="roster-figure-check">` に JSON で書く。Chrome の --dump-dom で読む）。 */
export const CHECK_SCRIPT = `(() => {
  const out = [];
  const inside = (a, b, m) => a.x >= b.x + m && a.y >= b.y + m && a.x + a.width <= b.x + b.width - m && a.y + a.height <= b.y + b.height - m;
  // 重なりは、縦と横の両方が 1px（映る px）を超えた時だけ数える（枠の線に触れるだけの所は数えない）。
  let tol = 1;
  const hit = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > tol && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > tol;
  for (const svg of document.querySelectorAll('svg[data-fig="archify"]')) {
    const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    tol = 1 / scale;
    for (const t of svg.querySelectorAll('text')) {
      const px = parseFloat(getComputedStyle(t).fontSize) * scale;
      if (px < ${MIN_PX}) out.push({ kind: '小さい字', text: t.textContent, px: Math.round(px * 10) / 10 });
    }
    const frame = svg.getBoundingClientRect();
    const timeline = svg.querySelector('[data-timeline-at]') !== null;
    const bars = svg.querySelector('[data-waterfall-start]') !== null;
    for (const t of svg.querySelectorAll('text')) {
      const r = t.getBoundingClientRect();
      if (!inside(r, frame, -1)) out.push({ kind: '図の外へはみ出す', text: t.textContent });
    }
    // 色の決まりに当たらない形は、SVG の既定の黒で塗られる（切り抜きの形は映らないので見ない）。
    for (const e of svg.querySelectorAll('rect,path,circle,polygon,ellipse')) {
      if (e.closest('clipPath,mask') === null && getComputedStyle(e).fill === 'rgb(0, 0, 0)') out.push({ kind: '色の抜けた形', text: e.tagName + ' ' + (e.getAttribute('class') || '') });
    }
    // 書き手の字（名の印のある字・帯の名）は見ない。流れ図と docs の sequence は、線の字などの書き手の字を見分ける印が無いので見ない（下書きから作った関わりの図は、箱の title だけ）。
    const words = timeline || bars ? 'text:not([data-node-label],[data-timeline-lane]>text),title' : 'title';
    if (timeline || bars || svg.hasAttribute('data-drafted')) for (const t of svg.querySelectorAll(words)) {
      if ((timeline || bars ? ${LEFTOVER} : ${TITLE_LEFTOVER}).test(t.textContent.replace(/^.*( · | › )/, ''))) out.push({ kind: '英語の残り', text: t.textContent });
    }
    const nodes = [...svg.querySelectorAll('[data-node-id]')].map(g => ({ g, r: [...g.querySelectorAll('rect')].find(r => !r.classList.contains('c-mask')) })).filter(n => n.r);
    const texts = [];
    for (const n of nodes) {
      const rb = n.r.getBBox();
      for (const t of n.g.querySelectorAll('text')) {
        const b = t.getBBox();
        texts.push({ t, b });
        if (bars) {
          if (hit(b, rb)) out.push({ kind: '字が棒に重なる', text: t.textContent, node: n.g.getAttribute('data-node-id') });
          continue;
        }
        if (timeline) for (const o of nodes) if (o !== n && hit(b, o.r.getBBox())) out.push({ kind: '字が隣の札に重なる', text: t.textContent, node: o.g.getAttribute('data-node-id') });
        if (!inside(b, rb, (timeline ? ${CARD_INSET} : ${INSET}) / scale)) out.push({ kind: 'はみ出し', text: t.textContent, node: n.g.getAttribute('data-node-id') });
      }
    }
    // 線の字の地（c-mask）が箱に重なると、線の矢じりや箱の枠を隠す。地は、同じ親の中の字と組にする
    // （workflow は線の字の群の直の子、sequence は矢印の群の中の字の群・注の群の子）。
    for (const m of svg.querySelectorAll('g[data-edge-label] rect.c-mask')) {
      const b = m.getBBox();
      const label = m.parentNode.querySelector(':scope > text');
      for (const n of nodes) if (hit(b, n.r.getBBox())) out.push({ kind: '線の字の地が箱に重なる', text: label ? label.textContent : '', node: n.g.getAttribute('data-node-id') });
      // 地が字より狭いと、字の端に線が透ける。
      if (label && !inside(label.getBBox(), b, -tol)) out.push({ kind: '線の字が地からはみ出す', text: label.textContent });
    }
    for (const g of svg.querySelectorAll('g[data-edge-label]')) for (const t of g.querySelectorAll('text')) {
      const b = t.getBBox();
      texts.push({ t, b });
      for (const n of nodes) if (hit(b, n.r.getBBox())) out.push({ kind: '線の字が箱に重なる', text: t.textContent, node: n.g.getAttribute('data-node-id') });
    }
    // 箱の中でも線の字でもない字（帯の名など）も、箱と重ならないかを見る。
    const placed = new Set(texts.map(x => x.t));
    for (const t of svg.querySelectorAll('text')) {
      if (placed.has(t)) continue;
      const b = t.getBBox();
      texts.push({ t, b });
      for (const n of nodes) if (hit(b, n.r.getBBox())) out.push({ kind: '字が箱に重なる', text: t.textContent, node: n.g.getAttribute('data-node-id') });
    }
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++)
      if (hit(texts[i].b, texts[j].b)) out.push({ kind: '字の重なり', text: texts[i].t.textContent + ' / ' + texts[j].t.textContent });
    // 帯の枠線（助言。数え方は src/figure/clear.ts の nearRules・crossesRule と同じ）。
    const rules = [...svg.querySelectorAll('rect[data-composition-frame-kind="lane"]')].map(r => r.getBBox()).flatMap(l => [
      { h: true, at: l.y, from: l.x, to: l.x + l.width }, { h: true, at: l.y + l.height, from: l.x, to: l.x + l.width },
      { h: false, at: l.x, from: l.y, to: l.y + l.height }, { h: false, at: l.x + l.width, from: l.y, to: l.y + l.height }]);
    if (rules.length === 0) continue;
    for (const m of svg.querySelectorAll('g[data-edge-label] > rect.c-mask')) {
      const b = m.getBBox();
      const label = m.parentNode.querySelector('text');
      if (rules.some(r => r.h ? r.at > b.y && r.at < b.y + b.height && r.from < b.x + b.width && r.to > b.x : r.at > b.x && r.at < b.x + b.width && r.from < b.y + b.height && r.to > b.y))
        out.push({ kind: '線の字が帯の枠線に載る', text: label ? label.textContent : '' });
    }
    const nameOf = (id) => { const n = [...svg.querySelectorAll('[data-node-id]')].find(g => g.getAttribute('data-node-id') === id); return n ? n.getAttribute('data-node-label') : id; };
    const titles = texts.filter(x => !nodes.some(n => n.g.contains(x.t)) && !x.t.closest('g[data-edge-label]'));
    const near = ${NEAR_PX} / scale;
    const run = ${RUN_PX} / scale;
    const graze = ${GRAZE_PX} / scale;
    for (const p of svg.querySelectorAll('[data-composition-points]')) {
      const pts = p.getAttribute('data-composition-points').split(';').filter(s => s !== '').map(s => s.split(',').map(Number));
      const name = nameOf(p.getAttribute('data-edge-from')) + ' → ' + nameOf(p.getAttribute('data-edge-to'));
      let along = false;
      const grazed = new Set();
      for (let k = 0; k + 1 < pts.length; k++) {
        const [x1, y1] = pts[k];
        const [x2, y2] = pts[k + 1];
        const h = Math.abs(y1 - y2) < 0.5;
        if (h || Math.abs(x1 - x2) < 0.5) {
          const at = h ? y1 : x1;
          const lo = h ? Math.min(x1, x2) : Math.min(y1, y2);
          const hi = h ? Math.max(x1, x2) : Math.max(y1, y2);
          const par = rules.filter(r => r.h === h && Math.min(hi, r.to) - Math.max(lo, r.from) > run);
          // 帯の間の中ほど（反対の側の枠線とも同じ近さ）を走る線は数えない。枠線の真上（離れ 0）は数える。
          if (par.some(r => { const d = Math.abs(r.at - at); return d < near && !(d > 0 && par.some(o => o !== r && Math.sign(o.at - at) === -Math.sign(r.at - at) && Math.abs(Math.abs(o.at - at) - d) <= 1)); })) along = true;
        }
        for (const x of titles) if (Math.max(x1, x2) > x.b.x - graze && Math.min(x1, x2) < x.b.x + x.b.width + graze && Math.max(y1, y2) > x.b.y - graze && Math.min(y1, y2) < x.b.y + x.b.height + graze) grazed.add(x.t.textContent);
      }
      if (along) out.push({ kind: '線が帯の枠線の際を走る', text: name });
      for (const t of grazed) out.push({ kind: '線が帯の名をかすめる', text: name + ' / ' + t });
    }
  }
  const pre = document.createElement('pre');
  pre.id = 'roster-figure-check';
  pre.textContent = JSON.stringify(out);
  document.body.appendChild(pre);
})();`;

/** Chrome の --dump-dom の出力から、検査の結果を読む。読めなければ undefined。 */
export function readFlaws(dom: string): Flaw[] | undefined {
  const m = /<pre id="roster-figure-check">([\s\S]*?)<\/pre>/.exec(dom);
  if (!m) return undefined;
  const text = (m[1] ?? '').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
  return JSON.parse(text) as Flaw[];
}

/** 傷が助言（shot を止めない）か。 */
export function isAdvice(f: Flaw): boolean {
  return ADVICE_KINDS.includes(f.kind);
}

/** 傷 1 つを 1 行の字にする（助言は頭に「助言: 」）。 */
export function flawLine(f: Flaw): string {
  const where = f.node === undefined ? '' : `（箱 ${f.node}）`;
  const px = f.px === undefined ? '' : `（${f.px}px）`;
  return `${isAdvice(f) ? '助言: ' : ''}${f.kind}: ${f.text}${where}${px}`;
}
