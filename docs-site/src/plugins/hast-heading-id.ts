// 見出しの終わりの {#id} を、その見出しの id にして字から消す Sätteri の HAST プラグイン。
//
// 用語の頁（src/content/docs/glossary.mdx）が並べる断片（src/glossary/*.md。glossary のバージョンから bin/pull で引く）は、
// 見出しを「## メンバー {#member}」の形で書き、ほかの repo と頁から /roster/glossary/#member で引かれる。
// この repo の markdown は remark でなく Sätteri で読むので、remark-heading-id は使えない。ここで同じ事をする。
// 付けた id は、後で動く Astro の heading-ids がそのまま使う（id が在る見出しには slug を付けない）。
import { defineHastPlugin } from "satteri";

const MARK = /\s*\{#([A-Za-z][A-Za-z0-9_-]*)\}\s*$/;

export default defineHastPlugin({
  name: "heading-id",
  element: {
    filter: ["h1", "h2", "h3", "h4", "h5", "h6"],
    visit(node, ctx) {
      const last = node.children.at(-1);
      if (last?.type !== "text") return;
      const m = MARK.exec(last.value);
      if (!m) return;
      const value = last.value.slice(0, m.index);
      ctx.replaceNode(node, {
        type: "element",
        tagName: node.tagName,
        properties: { ...node.properties, id: m[1] },
        children: [
          ...node.children.slice(0, -1),
          ...(value ? [{ type: "text" as const, value }] : []),
        ],
      });
    },
  },
});
