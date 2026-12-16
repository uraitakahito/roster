// 表のセルの中の code を、空白ごとに別の code に分け、長い code は区切りの字の後で
// 折り返せるようにする Sätteri の HAST プラグイン。
//
// src/styles/tables.css は、表の中の code を inline-block・nowrap にして、code の中では
// 折り返さず code と code の間で折り返す。そのままだと、空白を含む長い code
// （`roster assign "<repo>#<PR>" --role sustaining-engineer` など）の長さがそのまま列の最小の幅になり、
// 表が本文の幅からあふれて、日本語の列が数字ずつに細る（行がとても高くなる）。
// 原稿で code を空白ごとに分ける決まりは、文を直すうちに破れるので、ここで分ける。
//
// 空白の無い長い code（`cli/src/dependabot/scanner-guard.ts`・`_shared/audit-charter.md`・
// `CLAUDE_CODE_AUTO_COMPACT_WINDOW` など）も、1 つの塊のままだと列の最小の幅を広げる。
// 列の最小の幅の和が本文の幅（45rem）を超えると、表は横に流れ、右の列が切れて見える
// （Starlight の表は overflow: auto。横の scrollbar は表の下の端にしか出ない）。
// そこで LONG 字より長い code は、区切りの字（/ - _ = , : & ?）の後で、間に字を置かずに
// いくつかの code に分け、.split-code の span で包む。見た目は 1 つの code のまま
// （src/styles/tables.css が、つなぎ目の左右の余白を消す）、折り返しはつなぎ目でだけ起きる。
// 表の 1 列目（行の名）では、tables.css がつなぎ目でも折り返さない。
//
// 分けた code の間には、空白で分けた時だけ空白の text を置くので、選んで写すと元の命令に戻る。
import { defineHastPlugin } from "satteri";

const CELLS = new Set(["td", "th"]);

// これより長い code だけを区切りの字で分ける（短い名や引数は 1 つの塊のまま）
const LONG = 12;
const PIECE = /[^/\-_=,:&?]*[/\-_=,:&?]+|[^/\-_=,:&?]+/g;

// 区切りの字の後で分ける。区切りの字だけの所（頭の / や -- など）は次と 1 つにする
function splitLong(word: string): string[] {
  if (word.length <= LONG) return [word];
  const parts: string[] = [];
  let carry = "";
  for (const m of word.match(PIECE) ?? [word]) {
    if (!/[^/\-_=,:&?]/.test(m)) {
      carry += m;
      continue;
    }
    parts.push(carry + m);
    carry = "";
  }
  if (carry) {
    if (parts.length) parts[parts.length - 1] += carry;
    else parts.push(carry);
  }
  return parts;
}

export default defineHastPlugin({
  name: "split-table-code",
  element: {
    filter: ["code"],
    visit(node, ctx) {
      // 中が text 1 つの code だけを見る（入れ子の要素を持つ code は触らない）
      if (node.children.length !== 1 || node.children[0].type !== "text") {
        return;
      }
      const words = node.children[0].value.split(/\s+/).filter(Boolean);
      const pieces = words.map(splitLong);
      if (words.length < 2 && pieces[0].length < 2) return;

      let p = ctx.parent(node);
      while (p && p.type === "element" && !CELLS.has(p.tagName)) {
        p = ctx.parent(p);
      }
      if (!p || p.type !== "element") return;

      const code = (value: string) => ({
        type: "element" as const,
        tagName: "code",
        properties: { ...node.properties },
        children: [{ type: "text" as const, value }],
      });

      ctx.replaceNode(
        node,
        pieces.flatMap((parts, i) => [
          ...(i ? [{ type: "text" as const, value: " " }] : []),
          parts.length < 2
            ? code(parts[0])
            : {
                type: "element" as const,
                tagName: "span",
                properties: { className: ["split-code"] },
                children: parts.map(code),
              },
        ]),
      );
    },
  },
});
