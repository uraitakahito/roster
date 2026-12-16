// 表の中の短い字だけの列を、折り返さない列にする Sätteri の HAST プラグイン。
//
// 表の幅は、長い文の列が持っていく。「終了コード」の列（中身は 0・10 などの数）や
// 「merge」の列（した・していない）のように、中身が短い列は細く削られ、見出しや
// 「していない」が 1 字ずつ縦に割れる（日本語は字ごとに折り返せるため）。
// そこで、本文のどのセルも SHORT（px の見積もり）より短い列を見つけ、その列の
// セル（見出しも）に .short-col を付ける。src/styles/tables.css が、その列を折り返さない。
// 見出しは、その列が短い時だけ折り返さない（長い文の列の見出しは、今までどおり折り返せる）。
import { defineHastPlugin } from "satteri";

// 字の幅の見積もり（px）。日本語の字は 1em（16px）、ほかは半分ほど。
// 7 字の日本語（「控えの folder」「していない」ほど）までを短いとみなす。
const SHORT = 112;
const CELLS = new Set(["td", "th"]);

function width(text: string): number {
  let w = 0;
  for (const ch of text.trim())
    w += (ch.codePointAt(0) ?? 0) > 0x2e80 ? 16 : 8.4;
  return w;
}

type El = {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: El[];
};

function rows(node: El): El[] {
  const out: El[] = [];
  for (const c of node.children ?? []) {
    if (c.type !== "element") continue;
    if (c.tagName === "tr") out.push(c);
    else if (
      c.tagName === "thead" ||
      c.tagName === "tbody" ||
      c.tagName === "tfoot"
    )
      out.push(...rows(c));
  }
  return out;
}

export default defineHastPlugin({
  name: "table-short-columns",
  element: {
    filter: ["table"],
    visit(node, ctx) {
      const grid = rows(node as El).map((tr) =>
        (tr.children ?? []).filter(
          (c) => c.type === "element" && CELLS.has(c.tagName ?? ""),
        ),
      );
      const n = Math.max(0, ...grid.map((r) => r.length));
      for (let j = 0; j < n; j++) {
        const col = grid.map((r) => r[j]).filter(Boolean);
        const body = col.filter((c) => c.tagName === "td");
        if (!body.length) continue;
        if (body.some((c) => width(ctx.textContent(c as never)) > SHORT))
          continue;
        for (const c of col) {
          const cls = (c.properties?.className as string[] | undefined) ?? [];
          ctx.setProperty(c as never, "className", [...cls, "short-col"]);
        }
      }
    },
  },
});
