// 頁「agent type」（src/content/docs/agents.md）から、名・節の URL・要約の一覧を JSON で出す（build の時に dist/agents.json）。
// castlist が読み、使用量の frame の agent type の列に添える。heptascope の画面が、点の吹き出しと右の盤に要約と節への link を出す。
// 同じ解説を 2 つの形で出す。items は、どのデータの値の解説にも使える形（値 → 日英の字と URL。castlist 5.2.0 から
// 読む）。agents は前の形で、hexascope 0.33 までが読む（castlist 6.0.0 で消す。t-86rf）。
// 節は深さ 2 の見出し 1 つ、要約は見出しの直後の段落。URL の anchor は Starlight が付けた見出しの id（render の headings）を使うので、頁とずれない。
// 形が崩れた時（要約が無い・長い・名が重なる）は build を止める。続けて scripts/check-skills.mjs が、出た JSON と agent type の名の一覧を突き合わせる。
import type { APIRoute } from "astro";
import { getEntry, render } from "astro:content";

/** 要約の字の数の上限（画面の吹き出しの 1 行に収める）。 */
const SUMMARY_MAX = 60;

/** Markdown の inline の記法を字だけにする（`code`・[字](URL)・**強め**）。 */
function plain(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]*)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** 本文を深さ 2 の見出しで切り、見出しの字と、直後の段落（空の行までの行を 1 つにした物）を返す。
 * code の塊（```）の中の行は見出しとみなさない。段落は、空の行・見出し・箇条・表・code の塊・引用（>）・
 * Starlight の aside（:::）・HTML（<）の頭で終わる（見出しの直後が平の段落でなければ、要約は空になり build が止まる）。 */
function sections(body: string): { name: string; summary: string }[] {
  const lines = body.split(/\r?\n/);
  const found: { name: string; summary: string }[] = [];
  let fenced = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    const m = /^## (.+)$/.exec(lines[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === "") j++;
    const paragraph: string[] = [];
    while (
      j < lines.length &&
      lines[j].trim() !== "" &&
      !/^(#|- |\* |\d+\. |\||```|>|:::|<)/.test(lines[j])
    ) {
      paragraph.push(lines[j]);
      j++;
    }
    found.push({ name: plain(m[1]), summary: plain(paragraph.join(" ")) });
  }
  return found;
}

export const GET: APIRoute = async ({ site }) => {
  const entry = await getEntry("docs", "agents");
  if (!entry || entry.body === undefined) {
    throw new Error("agents.json: 頁 agents.md が無い");
  }
  const { headings } = await render(entry);
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const page = new URL(`${base}/agents/`, site).href;
  const seen = new Set<string>();
  const agents = sections(entry.body).map(({ name, summary }) => {
    if (seen.has(name))
      throw new Error(`agents.json: 名 ${name} の見出しが 2 つある`);
    seen.add(name);
    if (summary === "")
      throw new Error(`agents.json: ${name} の見出しの直後に要約の段落が無い`);
    if ([...summary].length > SUMMARY_MAX) {
      throw new Error(
        `agents.json: ${name} の要約が ${SUMMARY_MAX} 字を超える（${[...summary].length} 字）`,
      );
    }
    const heading = headings.find((h) => h.depth === 2 && h.text === name);
    if (!heading) throw new Error(`agents.json: ${name} の見出しの id が無い`);
    return { name, url: `${page}#${heading.slug}`, summary };
  });
  const items = Object.fromEntries(
    agents.map(({ name, url, summary }) => [
      name,
      { text: { ja: summary }, url },
    ]),
  );
  return new Response(
    JSON.stringify({ version: 1, page, items, agents }, null, 2) + "\n",
    {
      headers: { "Content-Type": "application/json; charset=utf-8" },
    },
  );
};
