// skill-sets/ の SKILL.md の frontmatter が、Claude Code に渡す設定として決まりどおりかを見る（pnpm run check）。
//
// メンバーの居場所には、どの skill セットも --add-dir で全部渡る（cli/src/run-role.ts）。だから model が
// 自分で呼べる skill は、どのメンバーの居場所の一覧にも載り、呼ばれると困る居場所でも呼ばれうる。
// 一覧に載るのは description と when_to_use を続けた字で、disable-model-invocation: true の skill は
// どちらも載らない（Claude Code の skill の文書）。そこで次を止める（2026-11-22 t-cyyr）:
//
// 1. frontmatter が無い・YAML の mapping として読めない（引用符の無い値に「: 」を書くと読めない）
// 2. 欄の名が Claude Code の文書の一覧に無い（知らない欄は黙って無視される。when-to-use など）
// 3. name が SKILL.md の folder の名と違う・description が空
// 4. disable-model-invocation: true でない skill が、when_to_use を持たないか、その中に「呼ばない」場面を書かない
// 5. disable-model-invocation: true の skill が when_to_use を持つ（一覧に載らず、効かない）
// 6. description と when_to_use を合わせて 1,536 字を超える（一覧で切られる）
//
// argument-hint は、/ を打つと命令の名の後ろに出る、渡せる物の手がかり。次も止める（2026-11-22 t-5kex）:
//
// 7. 本文が引数の置き場（$ARGUMENTS・$0〜$9・arguments の欄の $名）を使うのに argument-hint が無い
//    （/ を打つ人に、渡せる物が見えない）
// 8. 本文が引数の置き場を使わないのに argument-hint がある（渡しても効かない物を示す）
// 9. argument-hint が空でない字でない（引用符で囲まない [x] は YAML の配列になり、[ ] が消える）
//
// allowed-tools は、skill を呼んだ turn だけ道具の許可を渡す欄。次も止める（2026-11-22 t-qnfh）:
//
// 10. allowed-tools の欄がある（メンバーは bypassPermissions で起きるので効かず、bypass をやめても
//     呼んだ turn だけしか効かない。許可を渡すならメンバーを起こす旗か settings の allow で）
//
// model・effort は、skill を呼んだ turn の残りだけ model と effort を替える欄（fork なら fork の中だけ）。
// 次も止める（2026-11-22 t-4zk5）:
//
// 11. context: fork でない skill が model か effort の欄を持つ（呼んだ turn だけ効き、次の入力で
//     戻る。メンバーの model・effort は config.jsonc か roster assign の旗で決める）
//
// context: fork は、skill を会話の外の subagent に任せ、結果だけを受け取る欄。subagent には SKILL.md の本文と
// 引数だけが渡り、メンバーの環境変数と guard の hook は受け継ぐ。次も止める（2026-11-22 t-hf43）:
//
// 12. agent か background の欄が context: fork でない skill にある・context の値が fork でない（黙って無視される）
// 13. context: fork の skill が disable-model-invocation: true（メンバーの skill を fork にすると、手順が subagent の
//     中に消え、【brief】や【answer】が届く 2 turn 目からの会話は手順を知らない）
// 14. context: fork の skill が background: false を書かない（既定は裏で動き、呼んだメンバーが結果を待たずに進む）。
//     BACKGROUND_FORKS の skill だけは逆に background: true を書く（呼んだメンバーが返りを待たずに、ほかの頼みを並べる。AI-141 の wording-check）
// 15. context: fork の skill の本文が、読む物のほかの roster の命令を書く（subagent の roster は呼んだメンバーとして
//     動くので、知らせ・状態・名簿が呼んだメンバーの名で変わる。知らせるのは呼んだメンバー）
//
// skill セットの .claude/agents/*.md は、subagent の定義。--add-dir の先の定義も Claude Code が読み、
// 同じ名なら組み込みの agent type より勝つ（文書には無い。Claude Code 2.1.332 の中と、手元の試しで確かめた。
// 2026-11-28 t-cjj4。core の Explore.md で、どのメンバーの Explore も Haiku で動かす）。次も止める:
//
// 16. agent type の定義の frontmatter が無い・YAML の mapping として読めない・欄の名が AGENT_FIELDS に無い
// 17. name が file の名と違う・description が空・model が無い（書かないと親の model を受け継ぎ、定義を置いた訳が消える）
// 18. READ_ONLY_AGENTS の定義の disallowedTools が、READ_ONLY_DENIED を全て持たない（定義し直すと組み込みの
//     止めは引き継がれない。roster の guard は Artifact を見ないので、ここで止める。MCP の道具は、組み込みと同じく止めていない）
// 19. skill の agent の値が、組み込みの agent type の名でも、skill セットの .claude/agents/ にある名でもない
// 20. 同じ名の agent type の定義が、2 つ以上の skill セットにある（どの skill セットも全部渡るので、どちらが勝つかが読む順しだいになる）
// 21. WRITE_FREE_AGENTS の定義が tools の欄を持たない・tools に WRITE_TOOLS のどれかがある（書かないと subagent はすべての
//     道具を受け継ぎ、Edit で図の JSON を書ける。書き手のメンバーの guard は Write・Edit を見ないので、ここで止める。t-p9s6）
//
// 頁「agent type」（src/content/docs/agents.md）は、build の時に dist/agents.json（名・節の URL・要約）を出し、
// castlist がそれを読んで使用量の frame に添え、heptascope の画面が解説を出す（src/pages/agents.json.ts。t-fz5e・t-86rf）。次も止める:
//
// 22. dist/agents.json が読めない・形（version 1・page・agents の name と url と summary）が違う・page が頁「agent type」
//     （astro.config.ts の site ＋ base ＋ /agents/）でない・items（どのデータにも使える形）と agents（前の形）の中身が違う・items の text.en（任意）が字でない・要約が
//     AGENT_SUMMARY_MAX 字を超える・skill セットの agent type の定義の名、BUILTIN_AGENTS、AGENT_DOCS_EXTRA のどれかが
//     JSON に無い（agent type の定義を足した時と、Claude Code のバージョンを上げて組み込みが増えた時の書き足し忘れ。画面は「解説なし」になる）
//
// skill の fork の決まり（12〜15 の続き）:
//
// 23. context: fork の skill が agent を書かない・agent が general-purpose か claude（組み込みの、道具を絞らない種類。どれも
//     subagent が親の model（メンバーなら Opus）とすべての道具で動き、読むだけの手順に費用の高い model を使い、guard でも絞れない。AI-76）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
// 15. fork の skill の本文で打ってよい roster の命令（読むだけの物と、Auditor が証拠に使う時系列のページと、
// file だけを書く図の命令（figure-fix の skill が agent type figure-fixer で打つ。知らせ・状態・名簿は変えない）。
// ここに無い命令は止まるので、roster に命令が増えても、知らせる命令が fork に入り込まない
const FORK_COMMANDS = [
  // 落ちた CI の log を読むだけの命令（ship-read の skill が agent type ship-reader で打つ。t-pb7b）
  "watch log",
  "page path",
  "page list",
  "file path",
  "file list",
  "issue view",
  "incident review",
  "incident follow",
  "incident timeline",
  "roles",
  "infra list",
  "castlist find",
  "castlist show",
  "castlist lineage",
  "castlist events",
  "castlist settings",
  "figure draft",
  "figure validate",
  "figure embed",
  "figure check",
  "figure nudge",
  "figure shot",
];
// protocol.ts は型の import だけなので、Node がそのまま読める（check-refs.mjs の 10 と同じ）
const { COMMANDS } = await import(join(REPO, "cli", "src", "protocol.ts"));
for (const c of FORK_COMMANDS)
  if (!COMMANDS.includes(c))
    throw new Error(
      `FORK_COMMANDS の roster ${c} が cli/src/protocol.ts の COMMANDS に無い`,
    );
const GROUPS = new Set(
  COMMANDS.filter((c) => c.includes(" ")).map((c) => c.split(" ")[0]),
);
const MAX = 1536;
const FIELDS = new Set([
  "name",
  "description",
  "when_to_use",
  "argument-hint",
  "arguments",
  "disable-model-invocation",
  "user-invocable",
  "allowed-tools",
  "disallowed-tools",
  "model",
  "effort",
  "context",
  "agent",
  "background",
  "hooks",
  "paths",
  "shell",
  "metadata",
  "license",
  "compatibility",
]);

// 16. agent type の定義の欄。Claude Code 2.1.332 の中の、agent type の定義の欄の並べ（JSON の定義の prompt を除く）に、
// .md の frontmatter を読む所が読む color を足した物。omitClaudeMd（CLAUDE.md を読まない）は文書に無く、そのバージョンの実装の中にだけある
const AGENT_FIELDS = new Set([
  "name",
  "description",
  "tools",
  "disallowedTools",
  "model",
  "effort",
  "permissionMode",
  "mcpServers",
  "hooks",
  "maxTurns",
  "autoCompactWindow",
  "skills",
  "initialPrompt",
  "memory",
  "background",
  "omitClaudeMd",
  "isolation",
  "color",
]);
// 18. 読むだけの subagent と、止める道具。Claude Code 2.1.332 の Agent tool の説明の Explore の行
// 「All tools except …」から写した。バージョンが上がると組み込みの並べが増えうるので、バージョンを上げる時に見直す
const READ_ONLY_AGENTS = new Set(["Explore", "audit-reader"]);
// 21. file を手で書かせない subagent（tools の欄で道具を絞る）と、渡さない道具
const WRITE_FREE_AGENTS = new Set([
  "figure-fixer",
  "ship-reader",
  "dependabot-scanner",
  "wording-checker",
]);
// 14. 裏で並べて動かす fork の skill（background: true を書く）。Managing Editor が PR ごとに起こし、同時に 3 つまで並べる（AI-141）
const BACKGROUND_FORKS = new Set(["wording-check"]);
const WRITE_TOOLS = ["Write", "Edit", "NotebookEdit"];
export const READ_ONLY_DENIED = [
  "Agent",
  "Artifact",
  "ArtifactComments",
  "ArtifactData",
  "ArtifactCheck",
  "ExitPlanMode",
  "Edit",
  "Write",
  "NotebookEdit",
];
// 19. 組み込みの agent type の名（Claude Code 2.1.332）
const BUILTIN_AGENTS = new Set([
  "general-purpose",
  "Explore",
  "Plan",
  "claude",
  "statusline-setup",
  "claude-code-guide",
  "web-fetch",
]);
// 23. fork の skill に書かない組み込みの agent type（道具を絞らず、親の model で動く）
const OPEN_AGENTS = ["general-purpose", "claude"];

// 22. 頁「agent type」に節が要る、agent type の定義でも組み込みでもない名（main の回と、種類の分からない subagent。
// どちらも roster usage と heptascope が付ける名）
const AGENT_DOCS_EXTRA = ["main", "agent"];
// 22. 要約の字の数の上限（src/pages/agents.json.ts の SUMMARY_MAX と同じ）
const AGENT_SUMMARY_MAX = 60;

/** dist/agents.json の字を見て、違反の文を返す（22）。names は節が要る agent type の名、page は頁「agent type」の URL */
export function checkAgentDocs(file, text, names, page) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return [`${file}: JSON として読めない（${e.message}）`];
  }
  if (
    doc?.version !== 1 ||
    typeof doc.page !== "string" ||
    typeof doc.items !== "object" ||
    doc.items === null ||
    Array.isArray(doc.items)
  ) {
    return [`${file}: 形が違う（version 1・page・items が要る）`];
  }
  const errors = [];
  if (doc.page !== page) {
    errors.push(
      `${file}: page（${doc.page}）が頁「agent type」（${page}）でない`,
    );
  }
  for (const [name, item] of Object.entries(doc.items)) {
    if (typeof item?.text?.ja !== "string" || typeof item.url !== "string") {
      errors.push(`${file}: items の ${name} に text.ja・url の字が無い`);
      continue;
    }
    if (!item.url.startsWith(`${doc.page}#`)) {
      errors.push(`${file}: ${name} の url が頁（${doc.page}）の節でない`);
    }
    if ([...item.text.ja].length > AGENT_SUMMARY_MAX) {
      errors.push(`${file}: ${name} の要約が ${AGENT_SUMMARY_MAX} 字を超える`);
    }
    if (item.text.en !== undefined && typeof item.text.en !== "string") {
      errors.push(`${file}: ${name} の items の text.en が字でない`);
    }
  }
  for (const n of names) {
    if (!Object.hasOwn(doc.items, n)) {
      errors.push(
        `${file}: agent type ${n} の節が頁「agent type」（src/content/docs/agents.md）に無い`,
      );
    }
  }
  return errors;
}

/** frontmatter を読む。読めなければ違反の文を返す */
function frontmatter(file, text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(text);
  if (!m) return { error: `${file}: 頭に --- で囲んだ frontmatter が無い` };
  let fm;
  try {
    fm = parse(m[1]);
  } catch (e) {
    return {
      error: `${file}: frontmatter が YAML として読めない（値に「: 」があれば言い換える）: ${e.message.split("\n")[0]}`,
    };
  }
  if (!fm || typeof fm !== "object" || Array.isArray(fm))
    return { error: `${file}: frontmatter が YAML の mapping でない` };
  return { fm, head: m[0] };
}

/** 道具の並べ（「A, B」の字か配列）を名の配列にする */
function toolList(value) {
  if (typeof value === "string")
    return value
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
  return Array.isArray(value) ? value.map(String) : [];
}

/** 1 つの agent type の定義（.claude/agents/*.md）の字を見て、違反の文を返す（16〜18） */
export function checkAgent(file, text) {
  const { fm, error } = frontmatter(file, text);
  if (error) return [error];
  const errors = [];
  for (const key of Object.keys(fm))
    if (!AGENT_FIELDS.has(key)) errors.push(`${file}: 知らない欄: ${key}`);
  const stem = basename(file).replace(/\.md$/, "");
  if (fm.name !== stem)
    errors.push(`${file}: name（${fm.name}）が file の名（${stem}）と違う`);
  if (typeof fm.description !== "string" || fm.description.trim() === "")
    errors.push(`${file}: description が無い`);
  if (typeof fm.model !== "string" || fm.model.trim() === "")
    errors.push(
      `${file}: model が無い（書かないと親の model を受け継ぐ。親と同じでよければ inherit と書く）`,
    );
  if (READ_ONLY_AGENTS.has(fm.name)) {
    const denied = new Set(toolList(fm.disallowedTools));
    const missing = READ_ONLY_DENIED.filter((t) => !denied.has(t));
    if (missing.length > 0)
      errors.push(
        `${file}: 読むだけの subagent の disallowedTools に ${missing.join("・")} が無い（定義し直すと組み込みの止めは引き継がれない）`,
      );
  }
  if (WRITE_FREE_AGENTS.has(fm.name)) {
    if (fm.tools === undefined)
      errors.push(
        `${file}: tools の欄が無い（書かないと、すべての道具を受け継ぎ、Write・Edit で file を書ける）`,
      );
    else {
      const given = toolList(fm.tools).filter((t) => WRITE_TOOLS.includes(t));
      if (given.length > 0)
        errors.push(
          `${file}: tools に ${given.join("・")} がある（この subagent には file を手で書かせない）`,
        );
    }
  }
  return errors;
}

/** skill の agent の値が、組み込みか定義にある名か（19） */
export function checkAgentRef(file, text, defined) {
  const { fm } = frontmatter(file, text);
  if (!fm || fm.agent === undefined) return [];
  return BUILTIN_AGENTS.has(fm.agent) || defined.has(fm.agent)
    ? []
    : [
        `${file}: agent（${fm.agent}）が組み込みの agent type にも skill セットの .claude/agents/ にも無い`,
      ];
}

/** 本文が Claude Code の引数の置き場を使うか（前に \ がある $ は置き換わらないので数えない） */
function usesArguments(body, fm) {
  if (/(?<!\\)\$(ARGUMENTS\b|\d)/.test(body)) return true;
  const names =
    typeof fm.arguments === "string"
      ? fm.arguments.split(/\s+/)
      : Array.isArray(fm.arguments)
        ? fm.arguments.map(String)
        : [];
  return names.some((name) => {
    if (name === "") return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<!\\\\)\\$${escaped}(?![\\w-])`).test(body);
  });
}

/** 本文が書く roster の命令（check-refs.mjs の 10 と同じ数え方。「roster の命令」のような字は数えない） */
function tpmCommands(body) {
  const found = [];
  for (const m of body.matchAll(
    /(?<![\w/=-])roster[ \t]+([a-z][a-z-]*)(?:[ \t]+([a-z][a-z-]*))?/g,
  ))
    found.push(GROUPS.has(m[1]) && m[2] ? `${m[1]} ${m[2]}` : m[1]);
  return found;
}

/** 1 つの SKILL.md の字を見て、違反の文を返す */
export function checkSkill(file, text) {
  const { fm, head, error } = frontmatter(file, text);
  if (error) return [error];
  const body = text.slice(head.length);

  const errors = [];
  for (const key of Object.keys(fm))
    if (!FIELDS.has(key)) errors.push(`${file}: 知らない欄: ${key}`);

  const folder = basename(dirname(file));
  if (fm.name !== folder)
    errors.push(`${file}: name（${fm.name}）が folder の名（${folder}）と違う`);
  if (typeof fm.description !== "string" || fm.description.trim() === "")
    errors.push(`${file}: description が無い`);

  const when = fm.when_to_use;
  if (fm["disable-model-invocation"] === true) {
    if (when !== undefined)
      errors.push(
        `${file}: disable-model-invocation: true の skill に when_to_use がある（一覧に載らず効かない）`,
      );
  } else if (typeof when !== "string" || when.trim() === "") {
    errors.push(
      `${file}: model が呼べる skill に when_to_use が無い（呼ぶ場面と呼ばない場面を書く。呼ばせないなら disable-model-invocation: true）`,
    );
  } else if (!when.includes("呼ばない")) {
    errors.push(`${file}: when_to_use に「呼ばない」場面が無い`);
  }

  const length =
    (typeof fm.description === "string" ? fm.description.length : 0) +
    (typeof when === "string" ? when.length : 0);
  if (length > MAX)
    errors.push(
      `${file}: description と when_to_use で ${length} 字（${MAX} 字を超えた分は一覧で切られる）`,
    );

  const hint = fm["argument-hint"];
  if (hint !== undefined && (typeof hint !== "string" || hint.trim() === ""))
    errors.push(
      `${file}: argument-hint が字でない（"[…]" のように引用符で囲む）`,
    );
  if (usesArguments(body, fm)) {
    if (hint === undefined)
      errors.push(
        `${file}: 本文が引数を使うのに argument-hint が無い（渡せる物を書く）`,
      );
  } else if (hint !== undefined) {
    errors.push(`${file}: 本文が引数を使わないのに argument-hint がある`);
  }
  if (Object.hasOwn(fm, "allowed-tools"))
    errors.push(
      `${file}: allowed-tools がある（メンバーは bypassPermissions で起き効かない。効いても呼んだ turn だけ。書かない）`,
    );
  const turnOnly = ["model", "effort"].filter((key) => Object.hasOwn(fm, key));
  if (turnOnly.length > 0 && fm.context !== "fork")
    errors.push(
      `${file}: ${turnOnly.join("・")} は context: fork の skill にだけ書く（呼んだ turn だけ効き、次の入力で戻る。メンバーの model は config.jsonc か roster assign --model で）`,
    );

  if (Object.hasOwn(fm, "context") && fm.context !== "fork")
    errors.push(
      `${file}: context に書けるのは fork だけ（ほかの値は黙って無視される）`,
    );
  if (fm.context !== "fork") {
    const forkOnly = ["agent", "background"].filter((key) =>
      Object.hasOwn(fm, key),
    );
    if (forkOnly.length > 0)
      errors.push(
        `${file}: ${forkOnly.join("・")} は context: fork の skill にだけ書く（fork でなければ黙って無視される）`,
      );
  } else {
    if (fm["disable-model-invocation"] === true)
      errors.push(
        `${file}: メンバーの skill（disable-model-invocation: true）を context: fork にしない（手順が subagent の中に消え、2 turn 目からの会話は手順を知らない）`,
      );
    if (
      BACKGROUND_FORKS.has(fm.name)
        ? fm.background !== true
        : fm.background !== false
    )
      errors.push(
        BACKGROUND_FORKS.has(fm.name)
          ? `${file}: ${fm.name} は裏で並べて動かす fork の skill なので background: true を書く（呼んだ Managing Editor が、返りを待たずにほかの頼みと HUMAN の話を続ける。AI-141）`
          : `${file}: context: fork の skill は background: false を書く（既定は裏で動き、呼んだメンバーが結果を待たずに進む）`,
      );
    if (fm.agent === undefined || OPEN_AGENTS.includes(fm.agent))
      errors.push(
        `${file}: context: fork の skill は agent に ${OPEN_AGENTS.join("・")} でない agent type を書く（書かないか ${OPEN_AGENTS.join("・")} だと、subagent が親の model とすべての道具で動く。model と道具を絞った定義を .claude/agents/ に置く）`,
      );
    const denied = [
      ...new Set(tpmCommands(body).filter((c) => !FORK_COMMANDS.includes(c))),
    ];
    if (denied.length > 0)
      errors.push(
        `${file}: context: fork の skill の本文に roster ${denied.join("・roster ")} がある（subagent の roster は呼んだメンバーとして動く。知らせ・状態・名簿の命令は呼んだメンバーが打つ）`,
      );
  }
  return errors;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // add 前の新しい skill も見る（check-refs.mjs の committable と同じ数え方）
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: REPO, encoding: "utf8" },
  ).split("\n");
  const skills = files.filter(
    (f) => f.startsWith("skill-sets/") && f.endsWith("/SKILL.md"),
  );
  const agents = files.filter((f) =>
    /^skill-sets\/[^/]+\/\.claude\/agents\/[^/]+\.md$/.test(f),
  );
  const names = agents.map((f) => basename(f).replace(/\.md$/, ""));
  const defined = new Set(names);
  const errors = [
    ...[...defined]
      .filter((n) => names.filter((m) => m === n).length > 1)
      .map(
        (n) =>
          `skill-sets/*/.claude/agents/${n}.md: 同じ名の agent type の定義が 2 つ以上の skill セットにある（どちらが勝つかが読む順しだいになる）`,
      ),
    ...skills.flatMap((f) => {
      const text = readFileSync(join(REPO, f), "utf8");
      return [...checkSkill(f, text), ...checkAgentRef(f, text, defined)];
    }),
    ...agents.flatMap((f) =>
      checkAgent(f, readFileSync(join(REPO, f), "utf8")),
    ),
    ...(() => {
      const file = "docs-site/dist/agents.json";
      let text;
      try {
        text = readFileSync(join(REPO, file), "utf8");
      } catch {
        return [`${file}: 無い（pnpm run check は astro build の後に流す）`];
      }
      // 頁の URL は、check-refs.mjs と同じく astro.config.ts の site ＋ base から組む
      const config = readFileSync(
        join(REPO, "docs-site", "astro.config.ts"),
        "utf8",
      );
      const site = config.match(/^\s*site:\s*"([^"]+)"/m)?.[1];
      const base = config.match(/^\s*base:\s*"([^"]+)"/m)?.[1];
      return checkAgentDocs(
        file,
        text,
        [...defined, ...BUILTIN_AGENTS, ...AGENT_DOCS_EXTRA],
        `${site}${base}/agents/`,
      );
    })(),
  ];
  if (errors.length > 0) {
    for (const error of errors) console.error(`✗ ${error}`);
    process.exit(1);
  }
  console.log(
    `✓ check-skills: ${skills.length} skill・${agents.length} agent type の定義`,
  );
}
