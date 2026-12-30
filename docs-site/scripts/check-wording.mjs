// repo の字（docs・skill・roster の code と試験・README・workflow）に、読む人の環境や、ある人の手元を前提にした
// 言い方が無いかを見る（pnpm run check）。roster はだれの環境でも動かせる物として公開するので、「この Mac」のように
// 1 台を指す字や、ある人の home の path を書かない（2026-11-23 t-q5mh。castlist の ci/check-wording.sh と同じ考え）。
//
// 1. 語の Mac（macOS・MacOS は当てない）。「roster を動かす環境」「host」と書く
// 2. /Users/<名> と、それを folder の名にした -Users-<名>（見本の名 me は当てない）
// 3. 前の呼び方「費え」。データの名は「トークンの使用量」、画面のサーバーの画面の名は「使用量」（CEO の答え。t-5dhg）
// 4. 前の呼び方「席」。メンバー 1 人ぶんの組は「メンバー」、字を打つ場所は「居場所」、Claude Code の session 1 つは
//    「セッション」（CEO の答え。t-mmen・t-2gjz）。鉤括弧で囲んだ「席」（前の名を書く所）だけは当てない
// 5. 前の呼び方「取り置きの間」。表の名は「リクエストの間隔と cache」（CEO の答え。t-wbzy）。mail の「取り置き」は
//    当てない（語の「取り置き」は止めない）。鉤括弧で囲んだ「取り置きの間」（前の名を書く所）だけは当てない
// 6. 前の呼び方「担当」「アクター」。「メンバー」「セッション」と書く（CEO の答え。t-2gjz）。鉤括弧で囲んだ
//    「担当」「アクター」（前の名を書く所）だけは当てない。cli/gen/ の取った定義は下のとおり見ない
// 7. 1 台を指す「機械」（を動かす機械・この機械・同じ機械・機械の中・外・負荷）。「roster を動かす環境」と書き、
//    起こし直す・止まり・時計・loopback の内外は「host」と書く（CEO の答え。t-3xtr の plan-3）。
//    「機械が見た事実」「機械的に」のように 1 台を指さない語は当てない
// 8. 何を指すかが読めない「重い」（重い試し・重い物・重い build・[重い]・重い件・重い時・機械／道具／環境が重い）。
//    CPU の占有は「CPU負荷が高い試し」、待ちは「順番待ち（前の割り当てと重なる）」「環境が混んでいる（load <数>）」、
//    台帳は「[深刻]」と書く（CEO の答え。t-9eh8）。鉤括弧で囲んだ前の名（「重い試し」「[重い]」）と、
//    castlist の「重い読み」（DB の長い読みの接続。cli/gen/ の取った定義）のような別の意味の語は当てない
//
// 見るのは git が追跡する物と add 前の新しい物（check-refs.mjs と同じ数え方）。lockfile と、この file は見ない。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SELF = relative(REPO, fileURLToPath(import.meta.url));
const RULES = [
  {
    re: /(^|[^A-Za-z])Mac([^A-Za-z]|$)/,
    hint: "1 台を指す「Mac」がある。「roster を動かす環境」「host」と書く",
  },
  {
    re: /[-/]Users[-/](?!me(?:[^A-Za-z]|$))[A-Za-z]/,
    hint: "ある人の home の path がある。見本の名は me にする（/Users/me）",
  },
  {
    re: /費え/,
    hint: "前の呼び方「費え」がある。データの名は「トークンの使用量」、画面のサーバーの画面の名は「使用量」と書く",
  },
  {
    re: /(?<!「)席|席(?!」)/,
    hint: "前の呼び方「席」がある。メンバー 1 人ぶんの組は「メンバー」、字を打つ場所は「居場所」、Claude Code の session 1 つは「セッション」と書く（前の名を書くなら「席」と鉤括弧で囲む）",
  },
  {
    re: /(?<!「)取り置きの間|取り置きの間(?!」)/,
    hint: "前の呼び方「取り置きの間」がある。「リクエストの間隔と cache」と書く（前の名を書くなら「取り置きの間」と鉤括弧で囲む）",
  },
  {
    re: /(?<!「)担当|担当(?!」)/,
    hint: "前の呼び方「担当」がある。「メンバー」と書く（「TPM メンバー」「repo のメンバー」。前の名を書くなら「担当」と鉤括弧で囲む）",
  },
  {
    re: /(?<!「)アクター|アクター(?!」)/,
    hint: "前の呼び方「アクター」がある。Claude Code の session 1 つは「セッション」と書く（前の名を書くなら「アクター」と鉤括弧で囲む）",
  },
  {
    re: /を動かす機械|この機械|同じ機械|機械の(中|外|負荷)/,
    hint: "前の呼び方「機械」で 1 台を指す字がある。「roster を動かす環境」と書き、起こし直す・止まり・時計・loopback の内外は「host」、負荷は「負荷」と書く",
  },
  {
    re: /(?<!「)(重い試し|重い物|重い build|\[重い\]|重い件|重い時)|(重い試し|重い物|重い build|\[重い\]|重い件|重い時)(?!」)|(機械|道具|環境)が重い/,
    hint: "何を指すかが読めない「重い」がある。CPU の占有は「CPU負荷が高い試し」、待ちは「順番待ち（前の割り当てと重なる）」か「環境が混んでいる（load <数>）」、台帳は「[深刻]」と書く（前の名を書くなら「重い試し」「[重い]」と鉤括弧で囲む）",
  },
];

/** 1 つの file の字を見て、当たった行を返す。 */
export function checkWording(file, text) {
  const errors = [];
  text.split("\n").forEach((line, i) => {
    for (const { re, hint } of RULES)
      if (re.test(line))
        errors.push(`${file}:${i + 1}: ${hint}: ${line.trim()}`);
  });
  return errors;
}

// 見張りが本当に当てるか・当ててはいけない物を当てないかを、毎回先に確かめる
const MUST_HIT = [
  "この Mac の外に写さない",
  "Mac のバナー",
  "置き場は Mac に 1 つ",
  "/Users/takahito/projects",
  "-Users-takahito-projects-ai",
  "トークンの数と費えを送る",
  "repo の席を起こす",
  "Staff Engineer メンバーの席",
  "TPM 担当へ送る",
  "アクターの台帳",
  "「担当者」を替えた",
  "「その席で /clear を打ってから」",
  "取り置きの間を送る",
  "roster を動かす機械の外に写さない",
  "この機械では流せない",
  "同じ機械の中のサーバー",
  "### 機械の負荷（重い試し）",
  "CDP を機械の外に開く",
  "重い試しの許しを頼む",
  "#3 [重い] 安全性",
  "重い時は 5 秒を越える",
  "道具が重い時が多い",
  "重い build を流す",
  // 鉤括弧が片側だけの字も当てる（review-6 の指摘 3）。
  "「重い試しの許し待ち」",
  "重い試し」の許し",
  "「[重い]の件",
];
const MUST_PASS = [
  "macOS の通知",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Users/me/roster",
  "-Users-me-my-work-app",
  "uraitakahito.github.io",
  "トークンの使用量を送る",
  "前の名は「席」（t-mmen まで）",
  "repo のメンバーを起こす",
  "前の名は「担当」と「アクター」",
  "取り置きの期限",
  "「取り置きの間」を替えた",
  "機械が見た事実の知らせには当たらない",
  "機械で決まる値",
  "機械的に替える",
  "roster を動かす環境の外に写さない",
  "host の時計が 5 秒ずれています",
  "前の名は「重い試し」",
  "前の名「[重い]」の件",
  "重い読みの接続（2 本）",
  "CPU負荷が高い試しの許し",
];
for (const s of MUST_HIT)
  if (checkWording("self", s).length === 0)
    throw new Error(`check-wording の見張りが当てない: ${s}`);
for (const s of MUST_PASS)
  if (checkWording("self", s).length > 0)
    throw new Error(`check-wording の見張りが当ててしまう: ${s}`);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard"],
    { cwd: REPO, encoding: "utf8" },
  )
    .split("\n")
    .filter((f) => f !== "" && f !== SELF && !f.endsWith("pnpm-lock.yaml"))
    // cli/gen/ の取った定義と生成した client は、castlist・artifact-shelf・message-records の release の tag の字で、roster では替えられない（check-old-name と同じ。AI-36）。
    .filter((f) => !/^cli\/gen\/(model|[^/]+-client)\//.test(f))
    .filter((f) => !/\.(png|jpe?g|gif|ico|webp|pdf|woff2?)$/i.test(f));
  const errors = files.flatMap((f) => {
    let text;
    try {
      text = readFileSync(join(REPO, f), "utf8");
    } catch {
      return []; // 消した物（add 前に消した file）
    }
    return checkWording(f, text);
  });
  if (errors.length > 0) {
    for (const error of errors) console.error(`✗ ${error}`);
    process.exit(1);
  }
  console.log(`✓ check-wording: ${files.length} file`);
}
