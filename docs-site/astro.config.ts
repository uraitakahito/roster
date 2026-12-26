import { defineConfig, passthroughImageService } from "astro/config";
import starlight from "@astrojs/starlight";
import { satteri } from "@astrojs/markdown-satteri";
import hastArchifyFigure from "./src/plugins/hast-archify-figure";
import hastHeadingId from "./src/plugins/hast-heading-id";
import hastRebaseLinks from "./src/plugins/hast-rebase-links";
import hastSplitTableCode from "./src/plugins/hast-split-table-code";
import hastTableShortColumns from "./src/plugins/hast-table-short-columns";

export default defineConfig({
  // user page の origin ＋ repo 名の base。README のドキュメントの URL はこの 2 つから組んだもの
  // （scripts/check-refs.mjs が突き合わせる）。base は src/plugins/hast-rebase-links.ts にもある
  site: "https://uraitakahito.github.io",
  base: "/roster",
  // 画面の絵は lossless WebP で置く。既定の service は描き直す（非可逆で、元より大きくなりうる）ので、そのまま配る
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: "roster",
      // 表の中の code を、code の中では折り返さず、code の間で折り返す。Archify の図の色を Starlight の色に結ぶ
      customCss: ["./src/styles/tables.css", "./src/styles/figures.css"],
      // 日本語だけ。root の locale を ja にすると、Starlight の画面の字（検索・目次など）も日本語になる
      defaultLocale: "root",
      locales: {
        root: { label: "日本語", lang: "ja" },
      },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/uraitakahito/roster",
        },
      ],
      sidebar: [
        { label: "概要", slug: "index" },
        { label: "はじめる", slug: "getting-started" },
        { label: "skill", slug: "skill" },
        { label: "agent type", slug: "agents" },
        { label: "メンバーのあいだの決まり", slug: "protocol" },
        { label: "設定", slug: "configuration" },
        { label: "運用", slug: "operations" },
        { label: "ローカルの課題", slug: "local-issues" },
        { label: "開発", slug: "development" },
        { label: "用語", slug: "glossary" },
      ],
    }),
  ],
  markdown: {
    // 本文の [x](/page/) に base を付ける。Starlight が書き換えるのはナビだけ。
    // 表の中の code を空白ごとに分け、長い code は区切りの字の後で分ける（src/styles/tables.css と組で、表を本文の幅に収める）。
    // 中身の短い列（終了コードの数など）は折り返さない列にする（見出しが 1 字ずつ縦に割れないように）。
    // 見出しの終わりの {#id} を id にする（用語の頁の断片。docs の「開発」の「用語（glossary）」）。
    // 図の印（<figure data-archify="<名>"></figure>）を src/figures/<名>.svg に差し替える
    processor: satteri({
      hastPlugins: [
        hastHeadingId,
        hastRebaseLinks,
        hastSplitTableCode,
        hastTableShortColumns,
        hastArchifyFigure,
      ],
    }),
  },
});
