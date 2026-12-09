// 原稿の図の印（<figure data-archify="<名>"></figure>）を、src/figures/<名>.svg の中身に差し替える Sätteri の HAST プラグイン。
//
// 図は Archify で描き、roster figure svg で整えた SVG を commit してある（CI は Archify を取りに行かない）。
// <img> にせず、ページに inline で埋める。SVG はページの色の変数（src/styles/figures.css）を読むので、
// Starlight の明るい・暗いの切り替えに付いていき、図の字もページの中で検索できる。
//
// Sätteri は原稿の生の HTML を要素でなく raw の節で渡す（element の filter では当たらない）ので、raw の節を見る。
// 印は 1 行に書き、中は空にする。図の説明は、印のすぐ下の段落「図: …」に書く（印の外なので、差し替えで消えない）。
// 印の名の図が無ければ build を止める。印の数と埋めた図の数は、scripts/check-refs.mjs も build の出力で突き合わせる。
import { readFileSync } from "node:fs";
import { defineHastPlugin } from "satteri";

/** 原稿の図の印の形。 */
export const FIGURE_MARK = /^<figure data-archify="([a-z0-9-]+)"><\/figure>$/;

const FIGURES = new URL("../figures/", import.meta.url);

export default defineHastPlugin({
  name: "archify-figure",
  raw(node, ctx) {
    const name = FIGURE_MARK.exec(node.value.trim())?.[1];
    if (name === undefined) return;
    const svg = readFileSync(new URL(`${name}.svg`, FIGURES), "utf8").trim();
    ctx.replaceNode(node, {
      type: "raw",
      value: `<figure class="archify-figure" data-archify="${name}">${svg}</figure>`,
    });
  },
});
