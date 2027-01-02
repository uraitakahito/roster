// guard: メンバーが使う道具を、実行の前に見て、通すか止めるかを決める（Claude Code の PreToolUse hook から呼ばれる）。
// 止めるのは次の (1)〜(14)（ほかに、guard() が秘密の file・agent type ごとの守り・castlist・メッセージの分を見る。commands/infra.ts）。(1) project の設定（infra。直下の folder の設定の宣言も合わせる）に書いた環境に触る命令で、手続きが許さない物（「TPM に相談」は DevOps Engineer メンバーなら通す。相談は人の手順。持ち主の欄（t-sgnw）が在れば、持ち主でない project の DevOps Engineer メンバーは断る）。
// (2) 連携と課題管理の道具の直打ち（roster を通さないと、記録と状態が抜ける）。
// (3) メンバーが置き場のページと file を消す命令: 消す要求を直に送る curl と、置き場の CLI（artifact-shelf と message-records）の消す命令
//     （消してよいのは TPM メンバーだけ。roster page delete・roster file delete もメンバーからは止まる）。
// (4) 読むだけのメンバー（Auditor・Staff Engineer メンバー・Managing Editor）が repo・設定・記録を変えること: project の folder・状態の folder・ページの控え・台帳とほかの project の状態の folder の下への書き込み（Edit・Write・NotebookEdit）と、
//     git・gh の変える命令（どちらも見て勧めるだけで、直さない）。
// (5) HUMAN の直下の役を起こす命令（roster audit start・roster editor start。起こすのは HUMAN。AI-141）と、新しい環境の準備の命令（roster setup。--check のほか。打つのは HUMAN。t-85wv）。
// (6) pattern で選んだ process に合図を送る命令（pkill・killall と、pid を名指さない kill。どのメンバーからも。台帳 #89・#92）。
// (7) メンバーの素の git push（push は roster push で打つ。確かめを全て流し、通った時だけ push する。branch を消すだけの push は通す。t-fcp8・監査 audit-2 の R15）。
// (8) Chrome・Chromium のバイナリを直に起こす命令と、open で Chrome を開く命令（旗があっても。起こすのは roster chrome。どのメンバーからも。台帳 #402・#403。guard-chrome.ts）。
// (9) merge の直打ち: gh pr merge・gh api の merge の endpoint（pulls/<n>/merge・merges・merge-upstream）と既定の branch（main・master）の ref への書き込み・
//     既定の branch への Contents API の書き込み・GraphQL の merge の mutation・merge を含む gh alias set と gh alias import
//     （merge は roster pr merge で打つ。判定と見た commit を確かめる。役割の有るメンバーも、役割の無い session（TPM メンバー）も。作業の branch の ref を消す DELETE は通す。t-pq5v の段 3）。
//     役割の無い session の、既定の branch を的にする素の git push（HEAD:main・--all など）と、送る branch を字で書かない git push（refspec 無し・HEAD）も止める
//     （役割の有るメンバーの push は (7) が止める。review-9 の提案 4・t-vqhy）。
// (10) 役割の有るメンバーの、判定の守りを外す命令: roster review allow（役割の無い session だけが打つ）と、roster を動かす命令（node・sh・npx・pnpm exec で roster の script を動かす形も）での
//      ROSTER_ROLE・ROSTER_KEY の替え（命令の前の代入・env -u・env -i・export・unset。xargs などの前置きの後ろの env も。t-vqhy）。
//     役割は hook の process の物で見るので、命令の前の ROSTER_ROLE= では外れない（t-pq5v の段 3。review-2 の指摘 2・review-5 の提案 1）。
// (11) local-issues の口へ直に書く命令（GET のほか。役割の無い session も。AI-119 段 5）。
// (12) AI の CLI（claude・codex。npx・pnpm dlx などで package の名で打つ形も）を shell から起こす命令（読むだけの下の命令は通す）。起こした CLI は roster の hook の外で動き、
//     外へ出す字の守りが効かない（役割に依らず。t-24xf。guard-cli.ts）。
// (13) Blender の起こし（roster heavy run の外では --background でも。後ろでは --background を --python などより前に書かない起こし）と、open で Blender・.blend を開く命令（どのメンバーからも。local-33。guard-blender.ts）。
// (14) Blender の MCP の口（127.0.0.1:9876。認証が無い）に繋ぐ命令（単純な命令ごとに 9876 と nc・/dev/tcp・socket などの字。roster の命令は見ない）と、
//      Blender の MCP の server（blender-mcp）を Bash から起こす命令（どのメンバーからも。AI-136。guard-blender-mcp.ts）。
//      blender の MCP の道具の呼び（mcp__blender__*）は guard() が見る（待ち受けの確かめ・code の照らし）。
// (1) は、命令を単純な命令に分けて match の語で当てる。sh -c（前置きの後ろも）・eval・ssh・gh codespace ssh・命令の置き換え（引用しない here-document の本文の中の物も）に渡す字は、
//     命令として開いて同じく語で当てる。--name X のような旗の項目は container の命令にだけ当てる。here-document の本文・引用した引数・commit の文・探す字の中は見ない（t-wdgr。監査 4 の R22 (a)）。
//     名を書かずに的を選ぶ命令・値を変数で渡す旗・宣言に無い動詞の止めは残る（touchOf）。
//     環境 builder を宣言した設定では、builder を作り直す旗（-c・-m・--ssh・--dns…・--debug）か環境変数（NO_COLOR・BUILDKIT_COLORS）を付けた container build も、builder の手続きで判じる（guard-builder.ts。t-tcje）。
// (2)〜(6)・(8)・(13) の shell の命令は、単純な命令に分け、その頭（実際に打つ道具の命令）だけを見る（(5) の roster setup と (7) は語の並びの中の roster・git も、(9)・(10) は gh・roster も見る。setupCall・pushesBare・mergesDirect）。
// ROSTER_RAW=1（命令の字のどこでも）で外れるのは (2)・(3) だけ。ほかは外れない。commit の文・grep の型・here-document に道具の名が入っても止めない。
// どれも字で見るので、防げるのは「うっかり」まで。script に包んだ命令や、shell の redirect での書き込みはすり抜ける。確実な守りは、メンバーに渡す権限の方で行う。
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { envLabel, OWNER_GUARDS, type InfraEnv, type RolesConfig } from './config.ts';
import { blenderLaunch, blenderReason } from './guard-blender.ts';
import { BLENDER_PORT_REASON, BLENDER_SERVER_REASON, blenderPortCommand, blenderServerCommand } from './guard-blender-mcp.ts';
import { builderRebuild, builderRebuildHint } from './guard-builder.ts';
import { chromeLaunch, chromeReason } from './guard-chrome.ts';
import { agentCliReason, launchesAgentCli } from './guard-cli.ts';
import type { RoleName } from './protocol.ts';
import { flagIn, innerOf, openEnvSplit, prefixOf, rawCommands, readFlag, scanCommand, SHELLS, shellQuote, splitCommands, splitCommandsMarked, SUBSTITUTED, takesScript } from './shell.ts';
import type { State } from './state.ts';

/** 手元の builder（buildkit）の環境の名（この repo の設定と、ほかの project へ写す SHARED_INFRA の名）。 */
const BUILDER_ENV = 'builder';

/** 環境を変えてよいメンバー。 */
const INFRA_ROLE: RoleName = 'devops-engineer';

/** Auditor（session の始まりに roster audit fresh を呼ぶメンバー）。 */
const AUDIT_ROLE: RoleName = 'auditor';

/** 見て勧めるだけで、repo・設定・記録を変えないメンバーと、止めた訳に書く字（name は文の頭に置く名。英字で終わる名は、後ろに空白を空ける）。 */
const READ_ONLY: Partial<Record<RoleName, { name: string, instead: string, how: string }>> = {
  'auditor': {
    name: 'Auditor ',
    instead: '直すことは、監査のページの勧告に書いてください（直すのは、HUMAN が通した後に振られたメンバー）。',
    how: '監査のページの file は一時の folder（$TMPDIR など）に書いて roster page put で置き、見つけた食い違いは監査のページに挙げてください。',
  },
  'managing-editor': {
    name: 'Managing Editor ',
    instead: '直すことは、文言の判定のページの指摘に書くか、組織の上の TPM 側の行（Director。組織でなければ TPM メンバー）に直しを頼んでください（直すのは、振られたメンバー）。',
    how: '判定のページの file は一時の folder（$TMPDIR など）に書いて roster page put で置き、直すことは判定のページの指摘に書いてください。',
  },
  'staff-engineer': {
    name: 'Staff Engineer メンバー',
    instead: '直すことは、レビューのページの指摘に書いてください（直すのは、その課題のメンバー）。',
    how: 'レビューのページの file は一時の folder（$TMPDIR など）に書いて roster page put で置き、直すことはレビューのページの指摘に書いてください。',
  },
};

/** 役割が、読むだけのメンバーなら、その字。 */
const readOnly = (role: RoleName | undefined) => role === undefined ? undefined : READ_ONLY[role];

/** file を書き替える道具（hook が、shell の命令のほかに見る物）。 */
export const WRITE_TOOLS = ['Edit', 'Write', 'NotebookEdit'] as const;

/** Codex CLI の、file を書き替える道具。入力は patch の字 1 つ（tool_input.command）で、書く先の欄を持たない。 */
export const CODEX_WRITE_TOOL = 'apply_patch';

/** MCP の道具の名の頭（Claude Code・Codex CLI のどちらも `mcp__<server>__<道具>`）。 */
const MCP_PREFIX = 'mcp__';

/** Codex CLI の hook が見る道具: shell（Bash）・file の書き替え（apply_patch）・MCP の道具。どの役割でも同じ（通すかは、役割で guard が決める）。 */
export const CODEX_MATCHER = `Bash|${CODEX_WRITE_TOOL}|${MCP_PREFIX}.*`;

/** 承認 1 件（`approvals/<環境>.jsonc`）。until を過ぎたら効かない。 */
export interface Approval {
  until: string
  note?: string
}

/** guard の答え。止めるときは、代わりにどうするかを reason に書く。 */
export type Verdict = { allow: true } | { allow: false, reason: string };

/** hc の、読むだけでない命令（旗だけの `hc --help`・`hc -V` と、下の読むだけの命令は当てない）。 */
const HC_CHANGES = /^(?:hc|herdr-core)(?: -\S+)* (?!-)(?!(?:ls|get|read|wait|events|templates|schema|help|server(?: -\S+)* status)(?: |$))\S/;

/** 直に打たせない道具の命令（単純な命令の語を空白でつないだ字の頭に当てる）と、代わりに使う roster の命令。 */
const DIRECT: [pattern: RegExp, instead: string][] = [
  // herdr（herdr-core の hc と、Herdr.app の herdr-app do）: 読むだけの命令のほかは、全て止める（居場所を起こす・閉じる・字を送る・label を替える・core を止める）。
  [HC_CHANGES, 'roster assign・roster close（TPM メンバー。メンバーは roster ask tpm で頼む）、roster ask …・roster report …、roster wait（読むだけの hc ls・get・read・wait・events・templates・schema・server status は通る。命令ごとの help は hc help <命令>）'],
  [/^herdr-app(?: -\S+)* do\b/, 'roster wait <work|human|tpm> "<何を>"（居場所の題と待ちの字は、roster の命令が Herdr.app に写す）'],
  [/^acli jira workitem (comment create|transition)\b/, 'roster report …・roster ask human・roster answer（記録は命令が書く）'],
  [/^gh issue (comment|close)\b/, 'roster report …・roster ask human・roster answer（記録は命令が書く）'],
];

/** 置き場のページと file を消す要求（curl の DELETE）。 */
const REMOVE_PAGES = /^curl\b.*(?:-X ?|--request[ =])DELETE\b/;
/** 消す要求を受けるエンドポイント（ページと file）。 */
const REMOVE_ENDPOINTS = ['/api/pages', '/api/files'];

/**
 * 置き場の CLI（artifact-shelf と message-records。path で名指した物も）の、ページと file を消す命令: `<CLI> page delete`・`<CLI> file delete` と、
 * API を直に呼ぶ `<CLI> api` の DELETE（method は大文字でも小文字でも通るので、どちらも見る）。AI-59 で、ページと file は artifact-shelf に移った。
 * 前の名 pagetray の CLI は、AI-110 の片付けで外した（roster を動かす環境から CLI を外し、5.0.0 で名を message-records に替えたため）。
 */
const STORE_CLI_REMOVE = [
  /^(?:\S*\/)?(?:message-records|artifact-shelf)\b.*\b(?:page|file) delete\b/,
  /^(?:\S*\/)?(?:message-records|artifact-shelf)\b.*\bapi\b.*(?:-X ?|--method[ =])delete\b/i,
];

/** 単純な命令の頭が、メンバーの打ってはいけない「置き場のページか file を消す命令」か。 */
const removesPages = (head: string): boolean =>
  (REMOVE_PAGES.test(head) && REMOVE_ENDPOINTS.some(endpoint => head.includes(endpoint))) || STORE_CLI_REMOVE.some(pattern => pattern.test(head));

/**
 * local-issues（ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場。AI-119）の口へ、GET でない要求を直に送る命令（curl・wget・httpie・xh）。口には認証が無いので、
 * session から書くのは roster task の命令だけにする（課題を消す・上げる・下げるを直に書かれないため。上げる・下げるは HUMAN の手。出してよい owner の一覧は、host の口に書く操作が無い）。
 * 書く形: curl の GET・HEAD でない -X・--request と、本文を送る旗（-d・--data*・--json・-F・--form・-T・--upload-file）、wget の GET でない --method と --post-*・--body-*、
 * httpie・xh の POST・PUT・PATCH・DELETE の語と、本文の `k=v`・`k:=v`・`@file`。
 */
const LOCAL_ISSUES_URL = /(?:127\.0\.0\.1|localhost):8811\b|\blocal-issues\.box\b/;
const DIRECT_WRITES: [RegExp, RegExp][] = [
  [/^curl\b/, /\s(?:-X ?|--request[ =])(?!GET\b|HEAD\b)[A-Za-z]+|\s(?:-d|--data(?:-[a-z]+)?|--json|-F|--form(?:-string)?|-T|--upload-file)(?:[ =]|\S)/],
  [/^wget\b/, /\s--method[ =](?!GET\b|HEAD\b)[A-Za-z]+|\s--(?:post|body)-(?:data|file)\b/],
  [/^(?:http|https|xh|xhs)\b/, /\s(?:POST|PUT|PATCH|DELETE)\b|\s[^\s=:]+(?::=|=|@)\S|\s@\S/],
];
/**
 * 的を探す字: 語ごとに、URL の引数と fragment（初めの `?`・`#` から後ろ）を除いた物。
 * 的の字は、要求の行き先（host の位置）に在る時だけ見る。引数の中に在る的の字は、行き先でない
 * （例: `roster chrome start` の Chrome の CDP に tab を足す `curl -X PUT "http://127.0.0.1:<CDP の口>/json/new?http://127.0.0.1:8825/lanes"` は、CDP の口への要求。台帳 #3231）。
 * 行き先が的なら、その字は `?` より前に在るので、除いても当たる（緩めるのは、引数の中だけ）。
 */
const destinations = (head: string): string => head.split(' ').map(word => word.replace(/[?#].*$/, '')).join(' ');
/** 単純な命令の頭が、的（`url`）へ GET でない要求を直に送る形か（書く形は上の注）。 */
const writesDirect = (url: RegExp, head: string): boolean =>
  url.test(destinations(head)) && DIRECT_WRITES.some(([tool, write]) => tool.test(head) && write.test(` ${head.split(' ').slice(1).join(' ')}`));
const writesLocalIssues = (head: string): boolean => writesDirect(LOCAL_ISSUES_URL, head);

/**
 * resource-scheduler（CPU の割り当てのサービス。8812）と、その画面の resource-scheduler-view（8825）の口へ、GET でない要求を直に送る命令（AI-138）。
 * どちらの口にも認証が無い。割り当て・頼み・回を書くのは roster heavy の命令だけにする（命令が役割と割り当ての線を見る。直に書くと、線を通らずに割り当てを置ける）。
 * 画面は、手の卓を入れて起こすと、自動の入り切り・範囲・知らせの受け取りを 8812 へ中継するので、同じに止める。書く形の読み方は local-issues の口と同じ。
 * 的は、口の番号（127.0.0.1・localhost の 8812・8825）と、container の名（DNS が答える resource-scheduler.box・resource-scheduler-view.box と、URL の host の位置の resource-scheduler-view。
 * GitHub の repo の path に在る同じ名は的にしない）。
 */
const RESOURCE_SCHEDULER_URL = /(?:127\.0\.0\.1|localhost):(?:8812|8825)\b|\bresource-scheduler(?:-view)?\.box\b|(?:\/\/|\s)resource-scheduler-view(?::\d+)?(?=[/\s?#]|$)/;
const writesResourceScheduler = (head: string): boolean => writesDirect(RESOURCE_SCHEDULER_URL, head);

/** git の、命令の前に置く旗のうち、値を取る物（`git -C <folder> pull` の pull を命令と読むため）。 */
export const GIT_VALUE_FLAGS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path']);
/** git の、repo か checkout を変える命令。 */
const GIT_CHANGES = new Set(['add', 'am', 'apply', 'checkout', 'cherry-pick', 'clean', 'commit', 'merge', 'mv', 'pull', 'push', 'rebase', 'reset', 'restore', 'revert', 'rm', 'stash', 'switch']);
/** git の、引数が読むだけの形なら通す命令と、通す引数（どれにも当たらない引数があれば、変える命令とみなす）。 */
const GIT_READ_ARGS: Record<string, RegExp> = {
  branch: /^(?:-a|-r|-v|-vv|-l|--all|--remotes|--list|--verbose|--show-current|--no-color)$/,
  tag: /^(?:-l|-n\d*|--list)$/,
  worktree: /^list$|^--porcelain$/,
};
/**
 * gh の、変える命令（`gh <語> <語>` の 2 語。`-R`・`--repo` を除いた語で当てる。ghWords）。
 * 手元の checkout か git の設定を変える物（`pr checkout` と gh が初めから持つ別名の `co`・`issue develop`・`repo set-default`）と、GitHub の側を変える物（t-xdmv）。
 */
const GH_CHANGES = /^gh (?:co|pr (?:create|merge|close|edit|ready|reopen|review|comment|checkout|update-branch|revert|lock|unlock)|issue (?:create|edit|delete|reopen|close|comment|develop|transfer|pin|unpin|lock|unlock)|release (?:create|delete|edit|upload)|repo (?:create|delete|edit|rename|archive|sync|fork|set-default)|workflow (?:run|enable|disable)|run (?:rerun|cancel|delete)|cache delete|(?:secret|variable|label) (?:set|delete|create|edit))\b/;
/** GH_CHANGES の命令のうち、この旗があれば出すだけの形（`gh repo set-default --view`・`gh issue develop --list`。review-2 の提案 1）。 */
const GH_READ_FLAGS: Record<string, RegExp> = {
  'repo set-default': /^(?:-v|--view)$/,
  'issue develop': /^(?:-l|--list)$/,
};
/** gh の、repo を名指す旗（値を次の語に取る形と、`-Ro/r`・`--repo=o/r` の形）。小命令の前にも置けるので、当てる前に除く（t-xdmv）。 */
const GH_REPO_FLAG = /^(?:-R|--repo)$/;
const GH_REPO_JOINED = /^(?:-R.|--repo=)/;

/** gh の命令の語から、repo を名指す旗（GH_REPO_FLAG）とその値を除く（`gh pr -R o/r checkout 1` を `gh pr checkout 1` と読む）。 */
export function ghWords(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    if (i > 0 && GH_REPO_FLAG.test(word)) i += 1;
    else if (i === 0 || !GH_REPO_JOINED.test(word)) out.push(word);
  }
  return out;
}
/** gh api の、書き込みになる旗（-X GET のほかの method と、欄を送る旗。欄を送ると POST になる）。 */
const GH_API_WRITES = /^(?:-f|-F|--field|--raw-field|--input)$/;

/** git の命令の語から、命令の名と、その後ろの引数を取り出す。命令が無ければ undefined。 */
export function gitCommand(words: string[]): { name: string, args: string[] } | undefined {
  let i = 1;
  while (i < words.length && (words[i] ?? '').startsWith('-')) i += GIT_VALUE_FLAGS.has(words[i] ?? '') ? 2 : 1;
  const name = words[i];
  return name === undefined ? undefined : { name, args: words.slice(i + 1) };
}

/** 単純な命令（語の並び）が、repo・checkout・GitHub の側を変える git・gh の命令か。 */
function changesRepo(words: string[]): boolean {
  if (words[0] === 'git') {
    const git = gitCommand(words);
    if (git === undefined) return false;
    if (GIT_CHANGES.has(git.name)) return true;
    const read = GIT_READ_ARGS[git.name];
    return read !== undefined && git.args.some(a => !read.test(a));
  }
  if (words[0] !== 'gh') return false;
  const gh = ghWords(words);
  if (GH_CHANGES.test(gh.join(' '))) {
    const read = GH_READ_FLAGS[gh.slice(1, 3).join(' ')];
    return read === undefined || !gh.slice(3).some(a => read.test(a));
  }
  return gh[1] === 'api' && ghApiMethod(gh.slice(2)) !== 'GET';
}

/** gh api の引数から、送る method（大文字）。旗が無ければ、欄を送る旗（GH_API_WRITES）があれば POST、無ければ GET（gh の既定）。 */
export function ghApiMethod(args: string[]): string {
  const method = args.findIndex(a => a === '-X' || a === '--method');
  const named = args.find(a => /^(?:-X|--method=)./.test(a))?.replace(/^(?:-X|--method=)/, '') ?? (method === -1 ? undefined : args[method + 1]);
  return named?.toUpperCase() ?? (args.some(a => GH_API_WRITES.test(a)) ? 'POST' : 'GET');
}

/** gh api の、書けば PR を通らずに既定の branch へ入る endpoint（`{owner}` の置き字も当てる。比べる前に apiPath で揃える）。 */
const MERGE_ENDPOINTS = [
  /^repos\/[^/]+\/[^/]+\/pulls\/[^/]+\/merge$/,
  /^repos\/[^/]+\/[^/]+\/merges$/,
  /^repos\/[^/]+\/[^/]+\/merge-upstream$/,
  /^repos\/[^/]+\/[^/]+\/git\/refs\/heads\/(?:main|master)$/,
];
/** 既定の branch の ref を作る形（`repos/o/r/git/refs` に `-f ref=refs/heads/main`）。 */
const CREATES_DEFAULT_REF = { endpoint: /^repos\/[^/]+\/[^/]+\/git\/refs$/, field: /^ref=refs\/heads\/(?:main|master)$/ };
/** file を commit にして書く endpoint（Contents API）。branch の欄が無ければ、GitHub は既定の branch に commit を作る（review-9 の指摘 1）。 */
const CONTENTS = /^repos\/[^/]+\/[^/]+\/contents\/./;
/** 欄の語が branch の欄なら、その値（旗に繋げた `-fbranch=x`・`--field=branch=x` も）。 */
const branchField = (arg: string): string | undefined => /^branch=(.*)$/.exec(arg.replace(/^(?:-[fF]|--(?:raw-)?field=)/, ''))?.[1];
/**
 * Contents API への書き込みが、既定の branch（main・master）でない branch だけを名指すか: branch の欄が 1 つ以上あり、全て既定の branch でなく、
 * 本文を file から読む `--input` が無い（`--input` の時、欄は本文でなく URL に載り、本文の branch は字で読めない）。値を file から読む `-F branch=@<file>` も、字で読めないので通さない（review-1 の指摘 4）。
 * 欄を重ねた形（`-f branch=t-x -f branch=main`）は gh が断る（unexpected override existing field）が、gh のバージョンで変わりうるので、全てを見る（review-10 の提案 2）。
 */
const writesOtherBranch = (args: string[]): boolean => {
  const branches = args.flatMap(a => branchField(a) ?? []);
  return branches.length > 0
    && branches.every(b => b !== '' && !b.startsWith('@') && !/^(?:refs\/heads\/)?(?:main|master)$/.test(b))
    && !args.some(a => a === '--input' || a.startsWith('--input='));
};

/**
 * gh api の endpoint の語を、比べる形に揃える: ? の後ろ・URL の頭（`https://<host>/`。gh は :// の入った endpoint をそのまま URL に使う）と、
 * その後ろの GHES の `api/v3/`・頭の / を除く（review-9 の指摘 2）。
 */
const apiPath = (arg: string): string =>
  arg.replace(/\?.*$/, '').replace(/^https?:\/\/[^/]+\/(?:api\/v3\/)?/, '').replace(/^\//, '');
/** GraphQL の、merge するか ref を動かす mutation の名（大小を分ける）。 */
const MERGE_MUTATIONS = /\b(?:mergePullRequest|enablePullRequestAutoMerge|mergeBranch|updateRefs?)\b/;

/**
 * 単純な命令（語の並び）の中の gh（path を外した名。`timeout 60 gh …`・`xargs gh …` も）が、merge を直に打つ形か（t-pq5v の段 3）。当たった gh からの語を返す。
 * `gh pr merge`（`-R`・`--repo` は ghWords が除く）・merge の endpoint への gh api の書き込み・merge の mutation を持つ gh api graphql
 * （本文は here-document や `-f query=…` に書くので、命令の字 command 全体で見る）・merge を含む別名を作る `gh alias set` と、別名を読み込む `gh alias import`。
 * 字を出す・読むだけの道具（echo・grep など）の引数は見ない。
 */
function mergesDirect(words: string[], command: string): string[] | undefined {
  if (TEXT_TOOLS.has(words[0] ?? '')) return undefined;
  const at = words.findIndex(w => w.split('/').at(-1) === 'gh');
  if (at === -1) return undefined;
  const gh = ghWords(words.slice(at));
  const [, group, sub] = gh;
  if (group === 'pr' && sub === 'merge') return gh;
  if (group === 'alias') return sub === 'import' || (sub === 'set' && gh.slice(3).some(a => /merge|updateRef|git\/refs/i.test(a))) ? gh : undefined;
  if (group !== 'api') return undefined;
  const args = gh.slice(2);
  const paths = args.map(apiPath);
  if (paths.includes('graphql') || paths.includes('api/graphql')) return MERGE_MUTATIONS.test(command) ? gh : undefined;
  if (ghApiMethod(args) === 'GET') return undefined;
  if (paths.some(p => MERGE_ENDPOINTS.some(e => e.test(p)))) return gh;
  if (paths.some(p => CONTENTS.test(p))) return writesOtherBranch(args) ? undefined : gh;
  return paths.some(p => CREATES_DEFAULT_REF.endpoint.test(p)) && args.some(a => CREATES_DEFAULT_REF.field.test(a)) ? gh : undefined;
}

/** 単純な命令（語の並び）の中の roster（rosterScript。`node …/src/cli.ts` も）が `roster review allow` か。字を出す・読むだけの道具の引数は見ない。 */
const allowsReview = (words: string[]): boolean =>
  !TEXT_TOOLS.has(words[0] ?? '') && words.some((w, i) => rosterScript(w) && words[i + 1] === 'review' && words[i + 2] === 'allow');

/** 単純な命令の中の roster が、文言の merge 条件を外す・替える命令（`roster wording allow`・`roster wording gate on|off`）か（AI-141 の段 5）。`gate show` は読むだけなので当てない。 */
const bypassesWording = (words: string[]): boolean =>
  !TEXT_TOOLS.has(words[0] ?? '') && words.some((w, i) => rosterScript(w) && words[i + 1] === 'wording' && (words[i + 2] === 'allow' || (words[i + 2] === 'gate' && words[i + 3] !== 'show')));

/** roster の命令が役割と課題を見分ける環境変数（命令の前で替えると、メンバーの物でない役割と Key で動く）。 */
const WORKSPACE_ENV = /^ROSTER_(?:ROLE|KEY)$/;
/** 変数を書く・消す shell の命令（`export ROSTER_ROLE=`・`unset ROSTER_KEY`）。`let` は式の中の名（`ROSTER_KEY+=1`・`ROSTER_KEY++`）で、値を書く read・printf -v・getopts は shellVariables で見る。 */
const ENV_SETTERS = new Set(['export', 'unset', 'declare', 'typeset', 'readonly', 'local']);
/** script の file を引数に取って動かす道具（`node …/src/cli.ts`・`npx roster`・`pnpm exec roster`。review-10 の提案 1 の (a)）。shell の `sh <file>` も同じに読む。 */
const RUNNERS = new Set(['node', 'deno', 'bun', 'tsx', 'npx', 'pnpx', 'bunx', 'pnpm', 'npm', 'yarn']);
/** RUNNERS の、script の前に置く小命令の語（`pnpm exec`・`npm exec`・`pnpm dlx`・`yarn dlx`・`deno run`・`bun x`）。 */
const RUNNER_WORDS = new Set(['exec', 'dlx', 'x', 'run']);
/** RUNNERS のうち、package の bin を動かす道具（旗の読み方が node と違う: `-p` は package の名、`-c` は字を動かす）。 */
const PACKAGE_RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'pnpm', 'npm', 'yarn']);
/**
 * script を動かす道具の旗の読み方: 値を次の語に取る旗（値を script と読まない）と、script の file でなく字を動かす旗（後ろは script と読まない。`--eval=1` の形も）。
 * shell は `-c` だけが字を動かし、それは innerOf（shell.ts）が先に読むので、ここでは値の旗だけ（`-o pipefail`。review-1 の指摘 2）。
 */
interface RunnerFlags { values: Set<string>, evals: Set<string> }
const SCRIPT_FLAGS: RunnerFlags = {
  values: new Set(['-r', '--require', '--import', '--loader', '--experimental-loader', '--conditions', '-C', '--env-file', '--env-file-if-exists', '--inspect-port', '--title', '--input-type']),
  evals: new Set(['-e', '--eval', '-p', '--print']),
};
const PACKAGE_FLAGS: RunnerFlags = {
  values: new Set(['-C', '--dir', '--filter', '-F', '--prefix', '-w', '--workspace', '-p', '--package']),
  evals: new Set(['-c', '--call']),
};
const SHELL_FLAGS: RunnerFlags = { values: new Set(['-o', '-O', '+o', '+O']), evals: new Set() };
/** roster を動かす script（path を外した名が roster か、roster の入口の src/cli.ts）。 */
const rosterScript = (word: string | undefined): boolean => word !== undefined && ((word.split('/').at(-1) ?? '') === 'roster' || /(?:^|\/)src\/cli\.ts$/.test(word));

/** 語の path を外した名。 */
const baseName = (word: string | undefined): string => (word ?? '').split('/').at(-1) ?? '';
/** 語が WORKSPACE_ENV の代入か、WORKSPACE_ENV の名そのものか。 */
const namesWorkspaceEnv = (word: string): boolean => WORKSPACE_ENV.test((word.split('=')[0] ?? '').replace(/\+$/, ''));
/** 語が、命令の名になる語（roster・eval・前置き・shell・RUNNERS）か。 */
const headWord = (word: string | undefined): boolean => {
  const name = baseName(word);
  return name === 'roster' || name === 'eval' || prefixOf(name) !== undefined || SHELLS.has(name) || RUNNERS.has(name);
};

/**
 * 単純な命令（書いたままの語）の、頭の代入と前置きの命令（shell.ts の表。いくつ重なっても）を辿り、後ろの命令の名の位置と、辿る間に WORKSPACE_ENV を替えたかを返す。
 * 替える形: 頭の代入（`ROSTER_ROLE= …`）・前置きの後ろの代入（`env ROSTER_ROLE= …`・`sudo ROSTER_KEY=x …`）・env の `-u`・`--unset`（`-uX`・まとめた `-iu X` も）・
 * 環境を空にする旗（`-i` をまとめた字に含む物・`--ignore-environment`・`-`。前置きの後ろの env も。`xargs -n 1 env -u ROSTER_ROLE roster …`。review-10 の提案 1 の (b)）。
 * 前置きの名・値を取る旗（短い旗は getopt と同じ）・operand（`timeout 60`・`taskset 0x1`・`flock /tmp/l`）は shell.ts の表で読む（local-68。前は guard.ts に別の
 * 12 個の表を持ち、`stdbuf -o0 env -u ROSTER_ROLE roster …` などを見落とした。台帳 #3120）。値は、命令の名になる語（`sudo -u bun …` の bun）でも値として飛ばす。
 * env のほかの前置きでは、値を取る字に当たらない旗の後ろの、命令の名にならない語も、値とみなして飛ばす（表に無い値の旗のため）。env の旗は表で全て読めるので、そうしない。
 * 値の旗は、替えたかが分かった後も読み飛ばす（`env -u ROSTER_ROLE -u PATH roster` の PATH を命令の名と読まない。review-1 の指摘 1）。
 * `env -S '<字>'` は開かない（呼ぶ側が openEnvSplit をかけてから渡す）。開いていない時は、値を飛ばす。
 */
export function walkPrefix(words: string[]): { at: number, sets: boolean } {
  let sets = false;
  let k = 0;
  for (; k < words.length && ASSIGNMENT.test(words[k] ?? ''); k += 1) if (namesWorkspaceEnv(words[k] ?? '')) sets = true;
  // 字を動かす旗で動く前置き（su -c・flock … -c）は辿らず、そこを命令の名とする（中は innerOf で読む）。
  for (let prefix = prefixOf(words[k]); prefix !== undefined && !takesScript(words, k); prefix = prefixOf(words[k])) {
    // env の旗は表で全て読めるので、表に無い旗の後ろの語を値と読まない。
    const env = baseName(words[k]) === 'env';
    let operands = prefix.operands ?? 0;
    // 既定で環境を絞る前置き（sudo・doas）は、絞りを外す旗（sudo -E）が無ければ替えと読む（review-4 の指摘 3）。
    let preserved = false;
    let login = false;
    for (k += 1; k < words.length; k += 1) {
      const word = words[k] ?? '';
      if (ASSIGNMENT.test(word)) {
        if (namesWorkspaceEnv(word)) sets = true;
        continue;
      }
      if (word === '--') {
        // `--` の後も、残りの operand（`timeout -- 10`）を飛ばしてから次の前置きへ進む（review-5 の指摘 1）。
        k += 1 + operands;
        break;
      }
      if (word.startsWith('-')) {
        const read = readFlag(prefix, word);
        const value = read.kind === 'next' ? words[k + 1] : read.value;
        // 環境を空にする旗（env の -i・-・exec の -c）と、変数を消す・書く値の旗（env の -u・arch の -d・arch の -e。review-4 の指摘 2）。
        if (flagIn(prefix.clears, word, read)) sets = true;
        if (read.opt !== undefined && prefix.unsets?.has(read.opt) === true && WORKSPACE_ENV.test(value ?? '')) sets = true;
        if (read.opt !== undefined && prefix.assigns?.has(read.opt) === true && namesWorkspaceEnv(value ?? '')) sets = true;
        if (flagIn(prefix.preserves, word, read)) preserved = !word.includes('=') || preservesWorkspaceEnv(word);
        if (flagIn(prefix.logins, word, read)) login = true;
        // 読み分けられない旗（sudo -h）は、次の語が命令の名になる語でなければ値と読む。
        if (read.kind === 'next' || (read.kind === 'split' && read.value === undefined) || (read.kind === 'ambiguous' && !headWord(words[k + 1]) && !(words[k + 1] ?? '-').startsWith('-'))) k += 1;
        continue;
      }
      // operand（lock の file・時間・mask）は、命令の名の字（`flock /tmp/roster`）でも先に飛ばす（review-5 の指摘 5）。
      if (operands > 0) {
        operands -= 1;
        continue;
      }
      if (headWord(word)) break;
      if (env) break;
      const prev = words[k - 1] ?? '';
      if (/^\d+(?:\.\d+)?[smhd]?$/.test(word) || (prev.startsWith('-') && prev !== '--' && readFlag(prefix, prev).opt === undefined)) continue;
      break;
    }
    if (prefix.resets === true && (!preserved || login)) sets = true;
  }
  return { at: k, sets };
}

/** `--preserve-env=<名,…>` が、役割と Key の変数を両方とも残すか。 */
const preservesWorkspaceEnv = (word: string): boolean => {
  const names = (word.split('=')[1] ?? '').split(',');
  return names.includes('ROSTER_ROLE') && names.includes('ROSTER_KEY');
};

/**
 * RUNNERS と shell の命令（at の位置）が、roster の script を動かすか。旗・旗の値・小命令の語を飛ばした初めの語を script と読む。
 * 字を動かす旗（`node -e`）が先にあれば動かさない。script の語が、また script を動かす道具なら、そこから読み直す（`npx tsx …/src/cli.ts`・`pnpm exec node …`。review-1 の指摘 3）。
 * 表に無い旗の後ろの語は、旗の値か script か字で分からないので、roster の script なら動かすと読み、そうでなければ値として飛ばす（疑わしければ止める。review-1 の指摘 5 の (a)）。
 */
function runsRosterScript(words: string[], at: number): boolean {
  const name = baseName(words[at]);
  const flags = SHELLS.has(name) ? SHELL_FLAGS : PACKAGE_RUNNERS.has(name) ? PACKAGE_FLAGS : SCRIPT_FLAGS;
  for (let k = at + 1; k < words.length; k += 1) {
    const word = words[k] ?? '';
    if (flags.evals.has(word.split('=')[0] ?? '')) return false;
    if (flags.values.has(word)) {
      k += 1;
      continue;
    }
    if (/^[-+]/.test(word) || (RUNNER_WORDS.has(word) && !SHELLS.has(name))) continue;
    if (rosterScript(word)) return true;
    if (RUNNERS.has(baseName(word)) || SHELLS.has(baseName(word))) return runsRosterScript(words, k);
    const prev = words[k - 1] ?? '';
    if (k - 1 > at && /^-[^=]*$/.test(prev) && !flags.values.has(prev)) continue;
    return false;
  }
  return false;
}

/**
 * 単純な命令（書いたままの語）が、WORKSPACE_ENV を替えるか、替えるならどこに効くか。same はその命令の子にだけ効く替え（頭と前置きの後ろの代入・env の `-u`・
 * 環境を空にする旗・既定で環境を絞る sudo・doas。walkPrefix）、later は後ろの命令に効く替え（変数を書く命令 `export ROSTER_KEY=x`・`unset ROSTER_ROLE` と、命令の無い代入 `ROSTER_ROLE=`）。
 * sh -c・eval の字の中も見る（sh -c の中の替えは、その命令の中の roster に効くので same。eval の中は中の答えのまま）。env -S の字は開いてから辿る（local-68）。
 */
function workspaceChange(raw: string[]): 'same' | 'later' | undefined {
  const words = openEnvSplit(withoutShellWords(raw));
  // 命令の無い代入（`ROSTER_ROLE=; roster …`）は shell の変数を書き、後ろの命令に効く（export された変数なら子にも渡る）。
  if (words.length > 0 && words.every(w => ASSIGNMENT.test(w))) return words.some(namesWorkspaceEnv) ? 'later' : undefined;
  const { at, sets } = walkPrefix(words);
  // 変数を書く組み込みは、頭の代入と前置き（`IFS= read -r`・`builtin export`・`command printf -v`）を辿った後の名で見る（review-8 の指摘 2）。
  const rest = words.slice(at);
  if (ENV_SETTERS.has(rest[0] ?? '')) return rest.slice(1).some(namesWorkspaceEnv) ? 'later' : undefined;
  if (rest[0] === 'let') return rest.slice(1).some(w => /\bROSTER_(?:ROLE|KEY)\b/.test(w)) ? 'later' : undefined;
  const shellVars = shellVariables(rest);
  if (shellVars !== undefined) return shellVars.some(namesWorkspaceEnv) ? 'later' : undefined;
  if (sets) return 'same';
  // sh -c・eval・su -c・watch などの字は、中の命令を書いたままの語で見る（innerOf）。
  const inner = innerOf(words, at);
  if (inner === undefined) return undefined;
  if (inner.clears === true) return 'same';
  const found = [...inner.scripts.flatMap(script => rawCommands(script)).map(workspaceChange), ...(inner.at === undefined ? [] : [workspaceChange(words.slice(inner.at))])];
  // eval は今の shell で動くので、中の替えの効き方をそのまま返す（中の export は後ろの命令に効く。review-6 の指摘 1）。ほかの中は子の process の中だけなので same。
  if (inner.here === true) return found.includes('later') ? 'later' : found.includes('same') ? 'same' : undefined;
  return found.some(change => change !== undefined) ? 'same' : undefined;
}

/**
 * 値を shell の変数に書く組み込み（read・printf -v・getopts）の、書く変数の名。当たらない命令は undefined（review-6 の提案 1。ROSTER_ROLE はメンバーの shell で
 * export 済みなので、値を書けば後ろの命令の子に渡る）。read は旗の値（-a の名は変数）を除いた語、printf は `-v` の値、getopts は 2 つ目の語。
 */
function shellVariables(words: string[]): string[] | undefined {
  const name = words[0] ?? '';
  if (name === 'getopts') return words.slice(2, 3);
  if (name === 'printf') {
    const v = words.findIndex(w => w.startsWith('-v'));
    return v === -1 ? [] : [words[v] === '-v' ? words[v + 1] ?? '' : (words[v] ?? '').slice(2)];
  }
  if (name !== 'read') return undefined;
  const names: string[] = [];
  for (let k = 1; k < words.length; k += 1) {
    const word = words[k] ?? '';
    if (!word.startsWith('-')) names.push(word);
    else if (/^-[a-zA-Z]*[adinNptu]$/.test(word)) {
      if (word.endsWith('a')) names.push(words[k + 1] ?? '');
      k += 1;
    }
    else if (/^-[a-zA-Z]*a./.test(word)) names.push(word.slice(word.indexOf('a') + 1));
  }
  return names;
}

/**
 * 単純な命令（書いたままの語）が roster を動かすか: 頭の代入と前置きの命令（walkPrefix）の後ろの命令の名が roster（path を外した名）か、
 * 命令が script を動かす道具（RUNNERS と、-c の無い shell）で、その script が roster（rosterScript。`node …/src/cli.ts`・`sh …/bin/roster`・`npx roster`。
 * review-10 の提案 1 の (a)）。sh -c・eval の字の中も見る。引数に roster の path がある命令（`cd …/roster && …`）は動かさない（review-9 の提案 3）。
 */
function runsRoster(raw: string[]): boolean {
  const words = openEnvSplit(withoutShellWords(raw));
  const { at } = walkPrefix(words);
  const name = baseName(words[at]);
  if (name === 'roster') return true;
  const inner = innerOf(words, at);
  if (inner !== undefined) return inner.scripts.some(script => rawCommands(script).some(runsRoster)) || (inner.at !== undefined && runsRoster(words.slice(inner.at)));
  return (SHELLS.has(name) || RUNNERS.has(name)) && runsRosterScript(words, at);
}

/**
 * 命令が roster を動かし（runsRoster）、WORKSPACE_ENV を替えるか（t-pq5v の段 3。review-5 の提案 1）。子にだけ効く替え（same）は、同じ単純な命令の中の
 * roster の時だけ見る（`sudo ls; roster …` の sudo は roster に効かない。local-68 の review-5 の指摘 7）。後ろに効く替え（export・unset）は、1 行の中のどの命令でも見る。
 */
const spoofsWorkspace = (command: string): boolean => {
  const raws = rawCommands(command);
  return raws.some(raw => runsRoster(raw) && workspaceChange(raw) === 'same') || (raws.some(runsRoster) && raws.some(raw => workspaceChange(raw) === 'later'));
};

/** 消すだけの push に並べてよい、出力の量だけを替える旗（字のまま。略しは数えない）。 */
const QUIET_FLAGS = new Set(['-q', '--quiet', '-v', '--verbose']);

/** 消すだけの push で、消してはいけない名（既定の branch と、release の tag のバージョンの形 v1.2.3・1.2.3。review-9 の提案 3）。 */
const KEEP_REFS = /^(?:main|master|HEAD|refs\/tags\/.*|v?\d+\.\d+.*)$/;

/**
 * push の後ろの語が、branch を消すだけの形か（t-fcp8。commit を外へ出さないので確かめが要らない）。
 * 通す形を並べる: remote 1 つと、`--delete` か `-d` 1 つと消す名（1 つ以上）、または remote 1 つと `:<名>` だけ。ほかの語が 1 つでもあれば消すだけと見ない
 * （`-fd` のまとめ・`--forc` などの略しも、並べた形に無いので外れる。review-2 の指摘 3）。消す名が既定の branch・tag の形なら外す。
 */
function deletesOnly(args: string[]): boolean {
  // 出力の量だけを替える旗は、並べてよい（t-qx3r の片付けの -q が止まった。台帳 #430）。略しは数えない。
  const flags = args.filter(a => a.startsWith('-') && !QUIET_FLAGS.has(a));
  const words = args.filter(a => !a.startsWith('-'));
  const [remote, ...names] = words;
  if (remote === undefined || remote.startsWith(':') || names.length === 0) return false;
  const colon = flags.length === 0 && names.every(n => n.startsWith(':') && n.length > 1);
  const flagged = flags.length === 1 && (flags[0] === '--delete' || flags[0] === '-d') && names.every(n => !n.startsWith(':'));
  if (!colon && !flagged) return false;
  return names.every(n => !KEEP_REFS.test(n.replace(/^:/, '').replace(/^refs\/heads\//, '')) && !n.replace(/^:/, '').startsWith('refs/tags/'));
}

/** git の前に置く旗のうち、別名をその場で作る `-c alias.<名>=…`（値に push を含む物）。 */
const aliasesPush = (words: string[]): boolean =>
  words.some((w, i) => (words[i - 1] === '-c' && /^alias\./.test(w) && /push/.test(w)) || (/^-calias\./.test(w) && /push/.test(w)));

/**
 * 素の git push か（t-fcp8。監査 audit-2 の R15）。メンバーの push は roster push で打つ（確かめを全て流し、通った時だけ push する）。
 * 頭だけを見ない: 前置きの語の旗の値（`env -u X`・`nice -n 5`）や、前置きと知らない命令（`timeout 60`・`find … -exec`）の後ろの git も見るため、
 * 単純な命令の語の並びの中の `git`（path を外した名）から読む（review-2 の指摘 2）。sh -c・eval の中は splitCommandsMarked が、
 * 名が置き換えだけの命令（`"$(which git)" push`）は scanCommand の頭を整えない形が拾う（review-2 の指摘 1）。
 * 字を出す・読むだけの道具（echo・grep など）の引数は見ない。branch を消すだけの形は通す。
 */
function pushesBare(command: string): string[] | undefined {
  const lists = [...splitCommandsMarked(command), ...scanCommand(command).marked];
  for (const marked of lists) {
    const words = marked.map(w => w.replaceAll(SUBSTITUTED, ''));
    const name = (words[0] ?? '').split('/').at(-1) ?? '';
    if (TEXT_TOOLS.has(name)) continue;
    // 名が置き換えか変数の命令（何が動くか読めない）の後ろに push の語。
    if ((marked[0] ?? '').includes(SUBSTITUTED) || name === '' || name.startsWith('$')) {
      if (words.slice(1).includes('push')) return words;
      continue;
    }
    for (let j = 0; j < words.length; j++) {
      if ((words[j] ?? '').split('/').at(-1) !== 'git') continue;
      const git = words.slice(j);
      if (aliasesPush(git)) return git;
      const sub = gitCommand(git);
      if (sub?.name === 'config' && sub.args.some(a => /^alias\./.test(a)) && sub.args.some(a => /push/.test(a))) return git;
      if (sub?.name === 'push' && !deletesOnly(sub.args)) return git;
      // remote に書く、push の外の命令（下の段の send-pack と、subtree push。review-9 の提案 2）。
      if (sub?.name === 'send-pack' || (sub?.name === 'subtree' && sub.args.includes('push'))) return git;
    }
  }
  return undefined;
}

/** git push の、値を次の語に取る旗（値を remote・refspec と読まない）。 */
const PUSH_VALUE_FLAGS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
/** 既定の branch の名（refspec の先。`refs/heads/` と強いる印の `+` は除いて比べる）。 */
const DEFAULT_BRANCH = /^(?:main|master)$/;
/** 今の branch を指す refspec の先（字では、どの branch か読めない）。 */
const CURRENT_BRANCH = /^(?:HEAD|@)$/;

/**
 * 素の git push が、既定の branch（main・master）を的にするか（役割の無い session の守り。review-9 の提案 4）。
 * refspec の先（`:` の後ろ、無ければ refspec そのもの）が main・master の物（`main`・`+main`・`HEAD:main`・`x:refs/heads/main`）と、
 * branch を全て送る `--all`・`--mirror`。branch を消すだけの形（deletesOnly）は、ほかの守りと同じく通す（消す名が main なら deletesOnly が外す）。
 * 今の branch を送る形（refspec を書かない `git push`・`git push origin` と、先が `HEAD`・`@` の refspec）と、先が置き換えか変数の refspec は、どの branch か字で読めないので止める
 * （TPM メンバーは repo を変えないので、送る先を字で書けば足りる。tag だけを送る `git push --tags` は通す。t-vqhy）。
 */
function pushesDefault(command: string): string[] | undefined {
  for (const words of splitCommands(command)) {
    if (TEXT_TOOLS.has(words[0] ?? '')) continue;
    for (let j = 0; j < words.length; j++) {
      if ((words[j] ?? '').split('/').at(-1) !== 'git') continue;
      const git = words.slice(j);
      const sub = gitCommand(git);
      if (sub?.name !== 'push') continue;
      const args = sub.args;
      if (args.some(a => a === '--all' || a === '--mirror')) return git;
      if (deletesOnly(args)) continue;
      const operands = args.filter((a, i) => !a.startsWith('-') && !PUSH_VALUE_FLAGS.has(args[i - 1] ?? ''));
      const target = (spec: string): string => (spec.includes(':') ? spec.slice(spec.indexOf(':') + 1) : spec.replace(/^\+/, '')).replace(/^refs\/heads\//, '');
      const specs = operands.slice(1);
      if (specs.length === 0 && !args.includes('--tags')) return git;
      // 置き換え（`"$(git branch --show-current)"` は空の語になる）と変数（`$BRANCH`）の先も、字で読めない（review-1 の指摘 6）。
      if (specs.some(spec => DEFAULT_BRANCH.test(target(spec)) || CURRENT_BRANCH.test(target(spec)) || target(spec) === '' || spec.includes('$') || spec.includes('`'))) return git;
    }
  }
  return undefined;
}

/** HUMAN の直下の役を起こす命令。HUMAN が自分の手で打つ物なので、TPM メンバーとメンバーが道具として打つのは止める（AI-141）。 */
const AUDIT_START = /^roster audit start\b/;
const EDITOR_START = /^roster editor start\b/;
/** TPM 側の行を起こす命令（HUMAN が自分の terminal で打つ。部下の TPM メンバーは Director が roster assign --role tpm で起こす。t-wr54）。 */
const ROSTER_START = /^roster start\b/;
/** 命令の前で替えると、roster task が HUMAN の terminal と読み違える環境変数（AI の CLI の印と名簿の Key）。 */
const HUMAN_TELLS = '(?:CLAUDECODE|CODEX_THREAD_ID|ROSTER_KEY)';
/** HUMAN_TELLS を消す・替える・環境を空にする形（`env -u CLAUDECODE`・`CLAUDECODE= …`・`unset ROSTER_KEY`・`env -i`）。 */
const HUMAN_SPOOF = new RegExp(`(?:\\s-u\\s*${HUMAN_TELLS}\\b|--unset[=\\s]${HUMAN_TELLS}\\b|(?:^|[\\s;&|(])${HUMAN_TELLS}=|\\bunset\\b[^;&|\\n]*\\b${HUMAN_TELLS}\\b|\\benv\\s+(?:\\S+\\s+)*(?:-i|--ignore-environment|-)(?:\\s|$))`);

/**
 * ローカルの課題を上げる・下げる命令（HUMAN の手。AI-119 段 6）で、止める形か。語の並びのどこの roster（roster の script も）でも見る（`timeout 60 roster task raise`・`sh -c "…"`）。
 * 止めるのは、HUMAN の言葉（--human）の無い形と、AI の CLI の印・名簿の Key を替える形（替えると、命令が HUMAN の terminal と読み、書いた人を human と残す。review-23 の指摘 1）。
 */
export function raisesTask(command: string): 'no-words' | 'spoof' | undefined {
  const calls = [...splitCommandsMarked(command), ...scanCommand(command).marked].map(marked => marked.map(w => w.replaceAll(SUBSTITUTED, '')))
    .filter(words => !TEXT_TOOLS.has(baseName(words[0])))
    .flatMap(words => words.flatMap((word, i) => (rosterScript(word) && words[i + 1] === 'task' && (words[i + 2] === 'raise' || words[i + 2] === 'lower') ? [words.slice(i + 3)] : [])));
  if (calls.length === 0) return undefined;
  if (HUMAN_SPOOF.test(command)) return 'spoof';
  // 今の名 --human と、隠した前の名 --ceo（local-78 まで）のどちらでも、言葉を写したと読む。
  return calls.some(args => !args.some(w => ['--human', '--ceo'].some(flag => w === flag || w.startsWith(`${flag}=`)))) ? 'no-words' : undefined;
}

/** container の中で命令を動かす道具の語（`container exec`・`docker exec`・`podman exec`。`container e` などの略は container の道具が持たない）。 */
const EXEC_TOOLS = new Set(['container', 'docker', 'podman']);

/**
 * 出してよい owner の一覧を変えうる命令か（AI-119 brief-41。守りを外す向きの変えは HUMAN の terminal の手に限る）。役割に依らず止める（DevOps Engineer
 * メンバーも。DevOps の手続きに local-issues.box の中で動かす手は要らない。見るのは logs・inspect・/healthz）。当てるのは実行される語だけ
 * （字を出す・読むだけの道具の引数と、引用の中の字は見ない。review-29 の提案）:
 * - roster の命令の `task allow-owners`（前の名 `task set-owners` も。roster と task の間の旗も飛ばす）。
 * - local-issues.box を的にする `container exec`・`docker exec`・`podman exec`（命令の中身に依らず。中の形を数え上げると、image が替わった時に穴になる。review-32 の指摘 2）。
 * - local-issues の server の binary（`local-issues-server`・`/local-issues-server`）の `allowed-owners`。
 * - 語の並びの途中の shell の `-c`・`-lc`・`-ec` など（頭の sh -c は splitCommands が開く）の中。
 */
export function setsAllowedOwners(command: string): boolean {
  return [...splitCommandsMarked(command), ...scanCommand(command).marked].some((marked) => {
    const words = marked.map(w => w.replaceAll(SUBSTITUTED, ''));
    if (TEXT_TOOLS.has(baseName(words[0]))) return false;
    return words.some((word, i) => {
      if (rosterScript(word)) {
        const rest = words.slice(i + 1).filter(w => !w.startsWith('-'));
        if (rest[0] === 'task' && (rest[1] === 'allow-owners' || rest[1] === 'set-owners')) return true;
      }
      if (EXEC_TOOLS.has(baseName(word)) && words[i + 1] === 'exec' && words.slice(i + 2).some(w => /^local-issues\.box$/i.test(w))) return true;
      if (baseName(word) === 'local-issues-server' && words[i + 1] === 'allowed-owners') return true;
      return i > 0 && SHELLS.has(baseName(word)) && /^-[a-z]*c$/.test(words[i + 1] ?? '') && setsAllowedOwners(words[i + 2] ?? '');
    });
  });
}

/**
 * 新しい環境の準備の命令（roster setup）か。HUMAN が自分の terminal で打つ物（sudo の手を含む）なので、どのメンバーからも止める（--check だけの時は通す）。
 * 頭の語だけでなく、単純な命令の語のどの位置でも「名が roster の語の直後の setup」を当てる（`env -u CLAUDECODE roster setup` は頭を CLAUDECODE と読み、
 * `script -q /dev/null roster setup`・`timeout 60 roster setup` は前置きの語の表に無いため。splitCommands は sh -c・eval の中も開く。t-85wv の review-1・review-2）。
 * roster の名は rosterScript で見る（`node …/src/cli.ts setup` も）。名が変数か置き換えの跡の語（`$R setup`・`"$(command -v roster)" setup`）の直後の setup も、
 * 何が動くか読めないので止める（push の守りと同じ。t-85wv の review-5 の指摘 1）。名が置き換えだけの命令は、頭を整えない scanCommand の形で拾う。
 * 引用の中の字（`echo "roster setup"`）は 1 つの語なので当たらない。字を出す・読むだけの道具（echo・grep など）の引数は見ない。
 */
export function setupCall(command: string): boolean {
  return [...splitCommandsMarked(command), ...scanCommand(command).marked].some((marked) => {
    const words = marked.map(w => w.replaceAll(SUBSTITUTED, ''));
    if (TEXT_TOOLS.has(baseName(words[0]))) return false;
    return words.some((word, i) => (rosterScript(word) || (marked[i] ?? '').includes(SUBSTITUTED) || word.startsWith('$'))
      && words[i + 1] === 'setup' && !(words.length === i + 3 && words[i + 2] === '--check'));
  });
}

/** pattern で選んだ process に合図を送る命令（引数に依らず止める）。 */
const PATTERN_KILLERS = new Set(['pkill', 'killall']);
/** kill の、値を取る旗（`-s TERM`・`-n 9`）。 */
const KILL_VALUE_FLAGS = new Set(['-s', '-n']);
/** kill の的として通す字: pid（数字。0 は自分の process group なので外す）・job（`%1`）・変数（`$pid`・`${PID}`・`$!`・`$$`・`$1`）。 */
const KILL_TARGET = /^(?:[1-9]\d*|%\S+|\$\{?[A-Za-z_][A-Za-z0-9_]*\}?|\$[!$\d])$/;

/**
 * 単純な命令（語の並び）が、pattern で選んだ process に合図を送る命令か。pkill・killall はいつも。
 * kill は、的（旗でない引数）が全て pid・job・変数の時だけ通す（通す形を数える。疑わしければ止める）。的が無い（`pgrep … | xargs kill`）・
 * 空の語（`$(pgrep …)` の跡）・`{}`・0・負の数（process group）は止める。`--` の後ろは全て的。
 * `kill -l`・`kill -L`（合図の一覧）は通す。
 */
function killsByPattern(words: string[]): boolean {
  const [name, ...args] = words;
  if (name !== undefined && PATTERN_KILLERS.has(name)) return true;
  if (name !== 'kill') return false;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (arg === '--') {
      targets.push(...args.slice(i + 1));
      break;
    }
    if (arg.startsWith('-') && targets.length === 0) {
      // 合図の一覧。的の後ろの -l は旗でない（kill は先に的へ送る）ので、的の前だけで見る。
      if (arg === '-l' || arg === '-L') return false;
      if (KILL_VALUE_FLAGS.has(arg)) i += 1;
      continue;
    }
    targets.push(arg);
  }
  return targets.length === 0 || targets.some(t => !KILL_TARGET.test(t));
}

/** roster の、メッセージを送る命令と、ページを置く命令（送る前の検査を通る物）。 */
const SENDS = /^roster (?:(?:ask|report|notify|answer|dismiss|assign|member|instruct)\b|page put\b)/;

/** 命令の中に、roster の送る命令（ask・report・notify・answer・dismiss・assign・member・instruct・page put）があるか。単純な命令の頭だけを見る。 */
export const sendsMessage = (command: string): boolean => splitCommands(command).some(words => SENDS.test(words.join(' ')));

/** 命令の字のどこかにこれを書くと、道具の直打ちとページ・file を消す命令を通す（roster 自身の開発と試しのため。止めた訳は頭に書くよう勧める。環境の手続きと、読むだけのメンバーの守りと、HUMAN の直下の役を起こす命令と、pattern で process に合図を送る命令と、メンバーの素の git push と、Chrome の直起こしと、merge の直打ちと、判定の守りを外す命令には効かない）。 */
export const RAW = 'ROSTER_RAW=1';

/** guard に聞く 1 件。打った命令と、決めるのに要る設定・承認・時刻。 */
export interface Asked {
  command: string
  /** 打ったメンバー。TPM メンバーと、roster が起こしていない session は undefined。 */
  role: RoleName | undefined
  /** 打った project の folder の名（basename($ROSTER_PROJECT)。持ち主の欄と比べる。t-sgnw）。 */
  project: string
  config: Pick<RolesConfig, 'infra' | 'trackers'>
  /** 環境の名前 → 承認。 */
  approvals: Record<string, Approval | undefined>
  now: Date
  /** roster heavy run の後ろの命令を見直す時（heavy run が子として流す物。--background の Blender だけを通す。local-33 の review-5 の指摘 1）。 */
  heavyChild?: boolean
}

/** match の語 1 つと命令の語 1 つ。末尾が * の語は前方一致、ほかは丸ごと一致。 */
const wordHits = (pattern: string, word: string | undefined): boolean =>
  word !== undefined && (pattern.endsWith('*') ? word.startsWith(pattern.slice(0, -1)) : word === pattern);

/**
 * 単純な命令 1 つの語に、match の 1 項目が当たるか。
 * - 頭が旗（`--name callboard`・`-v pagetray-data*`）: その語の並びが、どこかに続けて（間に何も挟まらずに）現れる。
 * - 頭が旗でない（`container stop callboard`）: 語のどこかに頭の語があり、残りの語がその後に順に現れる（間に何が挟まってもよい）。
 *   命令の名に揃えないのは、知らない前置きの命令と旗の値（`timeout 60 …`・`sudo -u root …`）を splitCommands が外さないため。
 */
export function hitsWords(words: string[], match: string): boolean {
  const pattern = match.trim().split(/\s+/);
  const [head, ...rest] = pattern;
  if (head === undefined) return false;
  if (head.startsWith('-')) return words.some((_, i) => pattern.every((p, k) => wordHits(p, words[i + k])));
  return words.some((word, i) => {
    if (!wordHits(head, word)) return false;
    let k = 0;
    for (const later of words.slice(i + 1)) if (k < rest.length && wordHits(rest[k] ?? '', later)) k += 1;
    return k === rest.length;
  });
}

/**
 * 引数の字を命令として動かさないと分かっている単純な命令（語の頭が path・頭の代入・前置きの語の無い形だけ）。
 * 宣言に無い動詞の当たりで、container の命令と読まない notContainerCommand が使う。
 * 字を命令として動かす道は道具の数だけあるので、止める側を並べず、通す側を要る物だけ並べる（t-7j37 の review-5）。
 */
function inert(words: string[]): boolean {
  const [name, first, second] = words;
  // roster infra run は、環境に命令を打つ。
  if (name === 'roster') return !(first === 'infra' && second === 'run');
  // git は丸ごと並べない（rebase -x・-c alias が字を動かす）。直後の語が commit の時だけ。
  if (name === 'git') return first === 'commit';
  return name === 'grep' || name === 'rg';
}

/**
 * gh の、本文を送るだけの命令（`gh <語> <語>` の 2 語）。通す側を要る物だけ並べる（alias・extension と、その別の名 cs・ext は、名が決まっていないので止める側には並べない。
 * review-4 の指摘 3）。
 */
export const GH_SENDS = /^gh (?:pr (?:create|comment|edit|review)|issue (?:create|comment|edit)|release (?:create|edit))$/;

/**
 * 宣言に無い動詞の当たり（verbTargets）で、container の命令と読まない単純な命令: inert のほか、字を出すだけの命令（cat・echo・printf）と、
 * 本文を送るだけの gh（GH_SENDS）。引数に container の語を持つ検索・commit・本文（`grep -n container docs`）を、container の命令と読まないため（review-2 の指摘 1）。
 */
function notContainerCommand(words: string[]): boolean {
  const [name] = words;
  if (name === 'cat' || name === 'echo' || name === 'printf') return true;
  if (name === 'gh') return GH_SENDS.test(words.slice(0, 3).join(' '));
  return inert(words);
}

/** 引数も入力も命令として動かさない道具（字を出す・読む・比べる・並べる・場所を移す）。push・merge・setup の守りが、語の並びの中の道具の名を読まない命令に使う。 */
export const TEXT_TOOLS = new Set(['cat', 'echo', 'printf', 'tee', 'head', 'tail', 'wc', 'sort', 'uniq', 'cut', 'tr', 'diff', 'ls', 'cd', 'pwd', 'mkdir', 'test', '[', 'true', 'false', 'date', 'jq', 'basename', 'dirname', 'realpath', 'grep', 'rg']);
/** 命令の頭の、飛ばしてよい shell の語（`for … do x; done` の do・done・`while read …` の while など。review-8 の指摘 2）。 */
const SHELL_WORDS = new Set(['{', '}', 'do', 'done', 'then', 'else', 'fi', '!', 'if', 'elif', 'while', 'until']);
/** 頭の代入（FOO=1）。 */
// 足す代入（`FOO+=1`）も代入（review-8 の提案 5 の周り）。
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*\+?=/;

/** 単純な命令（書いたままの語）の、飛ばしてよい shell の語の後ろ。 */
function withoutShellWords(words: string[]): string[] {
  let k = 0;
  while (k < words.length && SHELL_WORDS.has(words[k] ?? '')) k += 1;
  return words.slice(k);
}

/** 名を宣言する項目（`--name X`・`--name=X`・`-v X`）。X が環境の container か volume の名。 */
const DECLARES_NAME = /^(?:--name[ =]|-v )(\S+)$/;

/** 名の字（末尾の * は前方一致の印なので除いて比べる）。 */
const bareName = (name: string): string => name.replace(/\*$/, '');

/**
 * 環境の、名を書いた項目の動詞（t-9tac）。名は、名を宣言する項目（DECLARES_NAME）から引き、終わりの語がその名の項目
 * （`container stop callboard`・`container volume rm castlist-data*`）だけを「動詞＋名」と読む（`container stop`・`container volume rm`）。
 * 名を宣言しない環境（container-system）と、終わりの語が名でない項目（`container builder stop`・`container volume prune`）からは引かない
 * （引くと `container volume inspect $V` のような読むだけの命令まで止まる。review-1 の指摘 2）。
 */
function verbsOf(env: InfraEnv): string[] {
  const names = new Set(env.match.flatMap(m => DECLARES_NAME.exec(m.trim())?.[1] ?? []).map(bareName));
  return [...new Set(env.match.flatMap((m) => {
    const words = m.trim().split(/\s+/);
    const last = words.at(-1) ?? '';
    return words.length >= 3 && !(words[0] ?? '').startsWith('-') && names.has(bareName(last)) ? [words.slice(0, -1).join(' ')] : [];
  }))];
}

/** 語を道具の名として読んだ字（path と、置き換えの跡の印を除く。`/opt/homebrew/bin/container`・`container$(true)` は container）。 */
const toolName = (word: string): string => unmark(word).split('/').at(-1) ?? '';

/** 語から、置き換えの跡の印を除いた字（印を残した語の、命令の名・動詞・旗を読む所で使う）。 */
const unmark = (word: string): string => word.replaceAll(SUBSTITUTED, '');

/**
 * 単純な命令の語で、動詞に当たった所より後ろの語。当たらなければ undefined。
 * 動詞の語の間に挟まってよいのは旗とその値だけ（`container --debug stop`）。旗でない語が挟まる `container builder stop` は、
 * `container stop` の動詞に当てない（別の動詞）。
 */
function argsAfter(words: string[], verb: string): string[] | undefined {
  const [head, ...rest] = verb.split(' ');
  for (let i = 0; i < words.length; i += 1) {
    // 頭でない位置の path で書いた道具（`timeout 60 /opt/homebrew/bin/container …`）も、名で比べる（review-2 の指摘 4）。
    if (toolName(words[i] ?? '') !== head) continue;
    let j = i + 1;
    let k = 0;
    while (j < words.length && k < rest.length) {
      const word = unmark(words[j] ?? '');
      // 旗と、旗の直後の語（旗の値。`ssh -p 22 staging` の 22）は挟まってよい。旗でも値でもない語（`container exec x make clean` の exec）で切る。
      // 項目の語の終わりの * は前方一致（`container start authzdesk*`。字の含みをやめたので、語で当てる所でも効かせる）。
      if (wordHits(rest[k] ?? '', word)) k += 1;
      else if (!word.startsWith('-') && !unmark(words[j - 1] ?? '').startsWith('-')) break;
      j += 1;
    }
    if (k === rest.length) return words.slice(j);
  }
  return undefined;
}

/** 字で書いた名（的として通す形）。 */
const WRITTEN_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
/** 値を取る旗（container の stop・kill の `-s KILL`・`-t 5`）。値の語は的に数えない。 */
const TARGET_VALUE_FLAGS = new Set(['-s', '--signal', '-t', '--time']);

/**
 * 動詞の後ろの引数が、名を書かずに的を選ぶ形か（t-9tac）。通す形を数える（killsByPattern と同じく、疑わしければ止める。review-1 の指摘 1）:
 * 的（旗と、値を取る旗の値を除いた語）が 1 つ以上あり、どれも字で書いた名（WRITTEN_NAME）で、`--all` が無い時だけ通す。
 * 的が無い（xargs で渡す・`-a` だけ）・置き換えの跡（SUBSTITUTED の印。語の途中の `x$(echo y)` も）・変数・glob・`{}`・`%` は当てる。help（`-h`・`--help`）は何も変えないので当てない。
 * `-a` は名を書いた的と並ぶ時は当てない（container start の `-a` は attach）。stop・rm などで名と `-a`・`--all` を一緒に渡すと、
 * container（1.7.1）が「explicitly supplied container ID(s) conflict with the --all flag」で断るので、害は無い（review-2 の指摘 3）。
 */
function unnamedTarget(args: string[]): boolean {
  const plain = args.map(unmark);
  if (plain.some(a => a === '-h' || a === '--help')) return false;
  if (plain.includes('--all')) return true;
  const targets: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = plain[i] ?? '';
    if (TARGET_VALUE_FLAGS.has(arg)) i += 1;
    else if (!arg.startsWith('-')) targets.push(args[i] ?? '');
  }
  return targets.length === 0 || !targets.every(t => WRITTEN_NAME.test(t));
}

/** container の命令の、名か volume を値に取る旗（normalizeFlags でそろえた後の形）。 */
const VALUE_FLAGS = new Set(['--name', '-v']);

/**
 * 値の分からない所: 変数（`$N`・`${N}`・`$1`・`$@`・裸の `$`）・命令の置き換えの跡（SUBSTITUTED）・glob の字（`*`・`?`）・
 * xargs と find の置き場の字と brace の展開（`{}`・`{a,b}`・`{1..3}`）・xargs -I の置き場によく使う `%`。
 */
const UNKNOWN = new RegExp(`\\$\\{[^}]*\\}|\\$[A-Za-z_][A-Za-z0-9_]*|\\$[0-9@*#?$!-]?|[*?%${SUBSTITUTED}]|\\{[^}]*\\}`);

/**
 * --mount の値（`type=volume,source=<>,target=<>`。key の順に依らない）の source（src）の値。
 * source が無く、値に値の分からない所があれば、値の分からない語（SUBSTITUTED。`--mount "$M"`・`--mount "type=volume,target=/data,$S"` の S が source を持つかもしれない。
 * 値そのものを返すと、値の途中の変数の前の字を項目の頭と比べて外れる。review-3 の指摘 2）。字で書いて source が無ければ undefined（tmpfs・名の無い volume。review-1 の指摘 3）。
 */
const mountSource = (spec: string): string | undefined =>
  spec.split(',').map(part => /^(?:source|src)=(.*)$/s.exec(part)?.[1]).find(source => source !== undefined)
  // 値の分からない所が、key= を持たない所（`$S`・`$M`。source を持つかもしれない）にある時だけ。ほかの key の値（`tmpfs-size=$SZ`）なら当てない（review-4 の指摘 6）。
  ?? (spec.split(',').some(part => !/^[\w-]+=/.test(part) && UNKNOWN.test(part)) ? SUBSTITUTED : undefined);

/**
 * container の命令の旗を、1 つの形にそろえる（t-ta2b。台帳 #300）。宣言の項目の語も同じ関数でそろえるので、項目は書き方ごとに並べなくてよい:
 * - 長い旗の = を、最初の 1 つで割る（`--name=x` → `--name x`。`--mount=type=volume,…` → `--mount type=volume,…`）。
 * - volume の長い旗を短い旗に（`--volume` → `-v`）。
 * - 短い旗を束ねた語（`-v`・`-dv`・`-vx`・`-v=x`・`-dvx`）に v があれば、getopt のように読む: v より前の字は旗のまま、
 *   v より後ろの字があれば -v の値（頭の = は除く）、無ければ次の語が値（`-dvx` → `-d -v x`）。
 * - --mount の source（src）を、volume の旗の値と読む（`--mount type=volume,source=x,target=/d` → `-v x`。mountSource が無ければ、そのまま）。
 * container の旗の読み方で通らない書き方もそろえる（止めても、通らない命令が止まるだけ）。
 * 置き換えの跡の印を残した語（splitCommandsMarked）も受ける: 旗の名の中の印は除き（`--name$(true)` は --name）、値の中の印は残す。
 */
export function normalizeFlags(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] ?? '';
    const long = new RegExp(`^(--[A-Za-z${SUBSTITUTED}][\\w${SUBSTITUTED}-]*)(?:=(.*))?$`, 's').exec(word);
    const short = long === null ? new RegExp(`^-([A-Za-uw-z${SUBSTITUTED}]*)v(.*)$`, 's').exec(word) : null;
    let flag = long === null ? word : unmark(long[1] ?? '');
    let value = long?.[2];
    if (short !== null) {
      if (unmark(short[1] ?? '') !== '') out.push(`-${unmark(short[1] ?? '')}`);
      flag = '-v';
      value = short[2] === '' ? undefined : (short[2] ?? '').replace(/^=/, '');
    }
    if (flag === '--volume') flag = '-v';
    if (flag === '--mount') {
      const spec = value ?? words[i + 1];
      // 値が無い（旗が語の終わり。`… | xargs container run --mount`）時は、値の無い -v にする（-v・--name の値の無い形と同じく当てる。review-2 の指摘 3）。
      if (spec === undefined) {
        out.push('-v');
        continue;
      }
      const source = mountSource(spec);
      if (value === undefined) i += 1;
      out.push(...(source !== undefined ? ['-v', source] : [flag, spec]));
      continue;
    }
    out.push(flag, ...(value === undefined ? [] : [value]));
  }
  return out;
}

/**
 * 単純な命令が container の命令（どこかの語の名が container。`timeout 60 /opt/homebrew/bin/container …` も）なら、その語より後ろの旗をそろえた語。違えば undefined。
 * `--` より後ろと、`container exec`（名と volume の旗を持たない。後ろは container の中で動かす命令の語）の後ろはそろえない
 * （`container exec x tar -xzv castlist-data-v1.tgz` の -xzv を -v と読まない。review-1 の指摘 9）。
 */
function containerWords(words: string[]): string[] | undefined {
  const at = words.findIndex(word => toolName(word) === 'container');
  if (at === -1) return undefined;
  const rest = words.slice(at + 1);
  const plain = rest.map(unmark);
  if (plain.find(word => !word.startsWith('-')) === 'exec') return [...words.slice(0, at), 'container', ...rest];
  const end = plain.includes('--') ? plain.indexOf('--') : rest.length;
  // 名の語も、path と置き換えの跡を除いた名にする（`timeout 60 container$(true) stop x` を項目の `container stop x` に当てる。review-2 の指摘 2）。
  return [...words.slice(0, at), 'container', ...normalizeFlags(rest.slice(0, end)), ...rest.slice(end)];
}

/** いつも絶対の path に広がる変数（`-v "$PWD:/w"` は bind で、volume の名ではない）。 */
const PATH_NAMES = ['HOME', 'PWD', 'OLDPWD', 'TMPDIR'];

/**
 * 命令の字の中で、絶対の path と読んでよい変数を `/` に替える関数。名が `$` の後ろ以外に出る変数（`HOME=x`・`export HOME`・`read HOME`・`for HOME in`）は、
 * 同じ行で値を替えうるので、path と読まない（値の分からない所のまま。同じ行の代入を読まない決めと揃える。review-1 の指摘 4）。
 * 替えるのは、後ろが `/`・`:`・語の終わりの時だけ（`$OLDPWD`・`$TMPDIR` は空のことがあり、`${TMPDIR}castlist-data-v1` は空なら volume の名になる。
 * 後ろが `/`・`:`・終わりなら、空でも volume の名にならない。review-2 の指摘 4）。
 */
function pathReader(command: string): (word: string) => string {
  const names = PATH_NAMES.filter(name => !new RegExp(`(?<![\\w\${])${name}(?!\\w)`).test(command));
  if (names.length === 0) return word => word;
  const variables = new RegExp(`\\$(?:\\{(?:${names.join('|')})\\}|(?:${names.join('|')})(?!\\w))(?=[/:]|$)`, 'g');
  return word => word.replace(variables, '/');
}

/**
 * 旗の値の語が値の分からない所（UNKNOWN）を持ち、その所を何でも当たるとみなすと、項目の値（`castlist.box`・`castlist-data*`）に当たるか。
 * 字で書いた所は読む。値の分からない所が無い語は false（今までの当て方に任せる）。比べ方:
 * - 末尾 * の項目（前方一致）: 語の初めの値の分からない所より前の字を p、項目の * の前の字を q として、p が q で始まるか、q が p で始まれば当たる
 *   （`cast"$X":/data`・`"$V":/data` は castlist-data* に当たる）。
 * - * の無い項目: 語の値の分からない所を `.*` にした型を、項目の字に丸ごと当てる（`"${N}.box"` は castlist.box に当たり、`test-$N`・`"$N"x` は当たらない）。
 */
function unknownValueHits(pattern: string, word: string): boolean {
  const literals = word.split(UNKNOWN);
  if (literals.length === 1) return false;
  if (pattern.endsWith('*')) {
    const prefix = bareName(pattern);
    const head = literals[0] ?? '';
    return head.startsWith(prefix) || prefix.startsWith(head);
  }
  return new RegExp(`^${literals.map(l => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(pattern);
}

/** container の、読むだけの動詞（環境を変えない。メンバーが状態を見る手）。 */
const READ_VERBS = new Set(['logs', 'inspect', 'stats', 'list', 'ls']);
/** volume の群の、読むだけの動詞。 */
const VOLUME_READ_VERBS = new Set(['inspect', 'list', 'ls']);
/** volume の群の名（`container volume …`・略の `container v …`）。 */
const VOLUME_GROUPS = new Set(['volume', 'v']);
/** container を的に取る、知っている動詞（1.7.1 の help から）。的は container の名とだけ比べる。知らない動詞は container と volume の名の両方と比べる。 */
const CONTAINER_VERBS = new Set(['exec', 'cp', 'copy', 'commit', 'export', 'clean', 'start', 'stop', 'kill', 'delete', 'rm', 'prune']);
/**
 * 名の container を的にしない動詞と群（略の i・r・m・n・s も）。run・create は、名と volume を `--name`・`-v` の項目が当て、image より後ろは container の中の命令の語。
 * image・network・system などは、環境の container・volume を名で的にしない（system stop・prune は container-system の宣言が当てる）。
 */
const NOT_TARGETING = new Set(['run', 'create', 'image', 'i', 'registry', 'r', 'machine', 'm', 'network', 'n', 'system', 's', 'cluster', 'build', 'builder', 'help']);
/** 値を取る旗（値の語を的に数えない）。知らない旗は値を取らないと読む（値の語も的に数え、止める側に倒れる）。 */
const VERB_VALUE_FLAGS = new Set([...TARGET_VALUE_FLAGS, '-o', '--output']);

/** 宣言に無い動詞の命令の的。names は的と比べる名の種類、unnamed は名を書かずに選ぶ（的の語が無い・`--all`）か。 */
interface VerbTargets {
  names: ('container' | 'volume')[]
  targets: string[]
  unnamed: boolean
}

/**
 * exec の的の候補（argsAfter と同じ読み方。review-1 の指摘 2）: 旗と、旗の直後の語（値かもしれない）を読み進め、旗の直後でない初めの語までを候補にする。
 * 値を取る旗を数えないので、束ねた短い旗の値（`-iu root castlist.box`）でも的を見落とさない。後ろは container の中の命令なので見ない。`--` の後ろは初めの語。
 */
function execTargets(args: string[]): { targets: string[], help: boolean } {
  const plain = args.map(unmark);
  const targets: string[] = [];
  let help = false;
  for (let k = 0; k < args.length; k += 1) {
    const arg = plain[k] ?? '';
    if (arg === '--') return { targets: [...targets, ...args.slice(k + 1, k + 2)], help };
    // help は exec 自身の旗（候補を読み終える前）だけで見る。後ろの -h・--help は container の中の命令の旗（review-2 の指摘 2）。
    if (arg === '-h' || arg === '--help') help = true;
    if (arg.startsWith('-')) continue;
    targets.push(args[k] ?? '');
    if (!(plain[k - 1] ?? '').startsWith('-')) break;
  }
  return { targets, help };
}

/**
 * container の命令（containerWords の後の語）の、環境を変えうる動詞の的（t-d37r）。動詞が無い・読むだけの動詞・名の container を的にしない動詞・help なら undefined。
 * 宣言にある動詞（stop・rm など）も除かない（`ssh host 'container stop -t 5 x'` の区切りの中は、宣言の項目が語で当たらない。review-1 の指摘 1）。
 * 的: exec は execTargets、cp・copy は `:` を含む語の `:` より前（`:` の無い語は手元の path。値の分からない語は container:path かもしれないので、語ごと）、
 * ほかは旗とその値を除いたどの語も（`--` の後ろは全て的）。volume の群は、その次の語を動詞として読み、的は volume の名。
 */
function verbTargets(words: string[]): VerbTargets | undefined {
  const at = words.findIndex(word => toolName(word) === 'container');
  let i = at + 1;
  const nextVerb = (): string | undefined => {
    while (i < words.length && unmark(words[i] ?? '').startsWith('-')) i += 1;
    i += 1;
    return words[i - 1] === undefined ? undefined : unmark(words[i - 1] ?? '');
  };
  const verb = nextVerb();
  if (verb === undefined || NOT_TARGETING.has(verb) || READ_VERBS.has(verb)) return undefined;
  const volume = VOLUME_GROUPS.has(verb);
  if (volume) {
    const sub = nextVerb();
    if (sub === undefined || VOLUME_READ_VERBS.has(sub)) return undefined;
  }
  const args = words.slice(i);
  const plain = args.map(unmark);
  const names: VerbTargets['names'] = volume ? ['volume'] : CONTAINER_VERBS.has(verb) ? ['container'] : ['container', 'volume'];
  if (verb === 'exec') {
    const { targets, help } = execTargets(args);
    return help ? undefined : { names, targets, unnamed: targets.length === 0 };
  }
  if (plain.some(a => a === '-h' || a === '--help')) return undefined;
  const operands: string[] = [];
  for (let k = 0; k < args.length; k += 1) {
    const arg = plain[k] ?? '';
    if (arg === '--') {
      operands.push(...args.slice(k + 1));
      break;
    }
    if (arg.startsWith('-')) {
      if (VERB_VALUE_FLAGS.has(arg)) k += 1;
      continue;
    }
    operands.push(args[k] ?? '');
  }
  // 的の語が無いのを「名を書かずに選ぶ」と読むのは、的を取ると分かっている動詞だけ。知らない動詞は、container の語を引数に持つ検索
  // （`git grep -n container -- docs`・`find . -name container`。container の後ろの語を動詞と読む）と見分けられないので、的の語が無ければ当てない（review-2 の指摘 1）。
  const unnamed = ((volume || CONTAINER_VERBS.has(verb)) && operands.length === 0) || plain.includes('--all');
  if (verb === 'cp' || verb === 'copy') {
    return { names, targets: operands.flatMap(o => o.includes(':') ? [o.slice(0, o.indexOf(':'))] : UNKNOWN.test(o) ? [o] : []), unnamed };
  }
  return { names, targets: operands, unnamed };
}

/**
 * 命令が環境に触る当たり方: 名を書いた項目に当たる（named）か、名を書かずに的を選ぶ（unnamed）か、名や volume を変数で渡す（variable）か、宣言に無い動詞で名を的にする（verb）か、
 * 開いた字が深すぎて読み切れない（deep）か。
 */
type Touch = 'named' | 'unnamed' | 'variable' | 'verb' | 'deep';

/**
 * 命令が触る環境。命令を単純な命令に分け（envCommands。sh -c・eval・ssh に渡す字と、命令の置き換えの中も開く）、match の項目が単純な命令の語に当たれば触る（hitsWords）。
 * container の命令の語と項目の語は、旗をそろえてから比べる（normalizeFlags）。頭が旗の項目（`--name X`・`-v X*`）は、container の命令の語にだけ当てる。
 * 命令の字の含み（here-document の本文・引用した引数・commit の文・探す字の中）では当てない（t-wdgr。監査 4 の R22 (a)）。
 * 名を書いた項目の動詞に当たり、名を書かずに的を選ぶ命令（`container stop --all`・`container rm $(…)`・`xargs container rm`）も、
 * その環境に触るとみなす（unnamedTarget。どの環境の名にも当たらないので、前は通っていた）。
 * container の命令の --name・-v の値を変数・置き換えで渡し、値の分からない所を何でも当たるとみなすと項目に当たる命令も、触るとみなす（unknownValueHits。t-ta2b）。
 */
export function touched(command: string, infra: Record<string, InfraEnv>): string[] {
  return Object.entries(infra).filter(([, env]) => touchOf(command, env) !== undefined).map(([name]) => name);
}

/** 開いた字をまた開く深さの上限。越えたら、読み切れないので、どの環境にも触るとみなす。 */
const MAX_DEPTH = 4;

/** shell の名（path を外した名）。-c の後ろの字を命令として動かす。 */
const C_SHELLS = new Set([...SHELLS, 'fish', 'csh', 'tcsh']);

/** shell の、値を次の語に取る長い旗（bash の --rcfile・--init-file。review-4 の指摘 1）。 */
const SHELL_VALUE_LONG_FLAGS = new Set(['--rcfile', '--init-file']);

/** ssh の、値を取る旗（OpenSSH の getopt の表。閉じて並べる）。 */
const SSH_VALUE_FLAGS = new Set('BbcDEeFIiJLlmOoPpQRSWw');

/** ssh の -o の、値を手元か宛先で命令として動かす設定（大小を分けない。`Key=Value` も `Key Value` も）。 */
const SSH_COMMAND_OPTION = /^\s*(?:RemoteCommand|ProxyCommand|LocalCommand|KnownHostsCommand)(?:\s*=\s*|\s+)(.*)$/is;

/** gh codespace ssh の、値を取る旗（ssh の旗より前）。 */
const GH_SSH_VALUE_FLAGS = new Set(['-c', '--codespace', '-R', '--repo', '--repo-owner', '--profile', '--server-port', '--debug-file']);

/**
 * 語が shell の名か（`"$SHELL"`・`$(command -v bash)` のように、名が変数か置き換えの語も、何の shell か読めないので shell と見る）。
 * 印を残した語で見る（置き換えの跡の印 SUBSTITUTED）。
 */
const shellLike = (word: string): boolean => C_SHELLS.has(toolName(word)) || word.includes(SUBSTITUTED) || word.startsWith('$');

/**
 * shell の名（at）の後ろの、-c の字。-c（束ねた形も）か fish の --command より後ろの、旗でない初めの語（`--command=x` は x）。
 * `-o x`・`+o x`・`-O x`・`+O x`・`--rcfile x`・`--init-file x` は値を飛ばし、ほかの長い旗（`--login`・`--norc`）は旗だけを飛ばし、`--` の次の語は字（t-wdgr の review-3 の指摘 1・3）。
 */
function cScript(words: string[], at: number): string | undefined {
  let c = false;
  for (let k = at + 1; k < words.length; k += 1) {
    const word = unmark(words[k] ?? '');
    if (word === '--') return c ? words[k + 1] : undefined;
    if (word === '--command') c = true;
    if (word.startsWith('--command=')) return (words[k] ?? '').slice('--command='.length);
    if (SHELL_VALUE_LONG_FLAGS.has(word)) k += 1;
    if (/^--[A-Za-z][\w-]*$/.test(word)) continue;
    if (/^[-+][A-Za-z]+$/.test(word)) {
      if (word.startsWith('-') && word.includes('c')) c = true;
      if (/[oO]$/.test(word)) k += 1;
      continue;
    }
    return c ? words[k] : undefined;
  }
  return undefined;
}

/**
 * ssh の旗を from から読み、命令として開く字。旗と値だけを飛ばし（束ねた形は getopt のように読む）、残りを空白で繋いだ字（宛先も残す。宛先の読み違いで命令を落とさないため）と、
 * -o の命令の設定の値（SSH_COMMAND_OPTION。OpenSSH は宛先の後ろの旗も読むので、宛先の後ろも読む。t-wdgr の review-3 の指摘 2）。
 * 語は印を残したまま受け取り、旗を見る所だけで印を外す（開いた字の中でも、置き換えの値を値の分からない語と読むため。指摘 4）。
 */
function sshScripts(words: string[], from: number): string[] {
  const scripts: string[] = [];
  const option = (value: string | undefined): void => {
    const run = SSH_COMMAND_OPTION.exec(value ?? '')?.[1];
    if (run !== undefined) scripts.push(run);
  };
  /** start から旗を読み、旗でない初めの語の位置を返す（`--` の後ろは旗を読まない）。 */
  const flags = (start: number): number => {
    let k = start;
    for (; k < words.length; k += 1) {
      const word = unmark(words[k] ?? '');
      if (word === '--') return k + 1;
      if (!word.startsWith('-') || word === '-') return k;
      for (let j = 1; j < word.length; j += 1) {
        if (!SSH_VALUE_FLAGS.has(word[j] ?? '')) continue;
        const value = j + 1 < word.length ? (words[k] ?? '').slice(j + 1) : words[++k];
        if (word[j] === 'o') option(value);
        break;
      }
    }
    return k;
  };
  const dest = flags(from);
  if (dest < words.length && unmark(words[dest - 1] ?? '') !== '--') flags(dest + 1);
  const rest = words.slice(dest);
  if (rest.length > 0) scripts.push(rest.join(' '));
  return scripts;
}

/** gh codespace ssh（gh cs ssh）の、gh の旗の後ろ。宛先は gh が付けるので、ssh の旗の後ろは全て命令。 */
function ghSshScripts(words: string[], at: number): string[] {
  let k = at + 3;
  for (; k < words.length; k += 1) {
    const word = unmark(words[k] ?? '');
    if (GH_SSH_VALUE_FLAGS.has(word)) k += 1;
    else if (!word.startsWith('--') || word === '--') break;
  }
  return sshScripts(words, k);
}

/** 単純な命令 1 つ（印を残した語）の中で、命令として動く字（sh -c の字・ssh に渡す字・gh codespace ssh の字）。前置き（timeout・sudo・find -exec など）の後ろも見る。 */
function scriptsOf(words: string[]): string[] {
  const plain = words.map(unmark);
  return words.flatMap((word, k) => {
    if (shellLike(word)) return cScript(words, k) ?? [];
    if (toolName(word) === 'ssh') return sshScripts(words, k + 1);
    if (toolName(word) === 'gh' && (plain[k + 1] === 'codespace' || plain[k + 1] === 'cs') && plain[k + 2] === 'ssh') return ghSshScripts(words, k);
    return [];
  });
}

/**
 * 環境の当て方で見る単純な命令（印を残した語）。頭を整えた形（splitCommandsMarked。eval・頭の sh -c を開き、命令の名の path を外す）と、
 * 頭を整えない形（scanCommand。名が変数か置き換えの命令も残す）の両方に、引用しない here-document の本文の置き換えの中の命令も入れる。
 * どの単純な命令も残したまま、中の sh -c・ssh・gh codespace ssh の字を命令として開いて足す（開いた字もまた開く）。深さが MAX_DEPTH を越えたら undefined。
 */
function envCommands(command: string, depth = 0): string[][] | undefined {
  const commands = [...splitCommandsMarked(command, true), ...scanCommand(command, true).marked];
  const opened: string[][] = [];
  for (const script of commands.flatMap(scriptsOf)) {
    if (depth >= MAX_DEPTH) return undefined;
    const inner = envCommands(script, depth + 1);
    if (inner === undefined) return undefined;
    opened.push(...inner);
  }
  return [...commands, ...opened];
}

/**
 * 命令の中の container build が、builder を作り直しうる旗か環境変数を持てば、その語（guard-builder.ts。t-tcje）。
 * 開き方は環境の当て方と同じ envCommands（sh -c・eval・ssh・here-document の本文の置き換えも。深すぎれば、touchOf が先にどの環境にも当てる）。
 * 命令の名は、頭の代入と前置きの命令を辿った位置（walkPrefix。`timeout 600 container …`・`sudo -u x container …` も読み、`mkdir container build -m 755` は読まない）。
 * `roster infra run <環境> -- <命令>` の後ろも、命令として読む（infraRun は名指した環境の手続きだけを見て動かすため）。
 */
function rebuildsBuilder(command: string): string | undefined {
  const inWords = (words: string[]): string | undefined => {
    const { at } = walkPrefix(words);
    if (baseName(words[at]) === 'roster' && words[at + 1] === 'infra' && words[at + 2] === 'run') {
      const dash = words.indexOf('--', at + 3);
      return dash === -1 ? undefined : inWords(words.slice(dash + 1));
    }
    return builderRebuild(words, at);
  };
  for (const words of envCommands(command) ?? []) {
    const hit = inWords(words.map(unmark));
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** 命令が環境に触る当たり方。触らなければ undefined。 */
function touchOf(command: string, env: InfraEnv): Touch | undefined {
  const opened = envCommands(command);
  if (opened === undefined) return 'deep';
  // 置き換えの跡の印を残した語は、値の分からない語を見分ける所（名を書かない的と、名と volume の旗の値）だけで使う（review-3 の指摘 1）。
  const markedContainers = opened.map(containerWords);
  const marked = markedContainers.map((words, i) => words ?? opened[i] ?? []);
  const commands = marked.map(words => words.map(unmark));
  // 変数の値と、頭が旗の項目で当てるのは、container の命令の語だけ（`grep -v "$X"`・`./up.sh --name X` には当てない）。
  const containers = markedContainers.filter((words): words is string[] => words !== undefined);
  const items = env.match.map(match => normalizeFlags(match.trim().split(/\s+/)));
  const flagItem = (item: string[]): boolean => (item[0] ?? '').startsWith('-');
  // 名を宣言しない環境（container-system）の、頭が旗でない項目は、語が命令の中に続けて並ぶ時だけ語で当てる（間は旗だけ）。
  // 間に何が挟まってもよい hitsWords では、`container exec x make clean` が `container clean` に当たる（review-2 の指摘 1）。
  const verbs = verbsOf(env);
  const hits = (item: string[]): boolean => flagItem(item)
    ? containers.some(words => hitsWords(words.map(unmark), item.join(' ')))
    : commands.some(words => verbs.length === 0 ? argsAfter(words, item.join(' ')) !== undefined : hitsWords(words, item.join(' ')));
  if (items.some(hits)) return 'named';
  const unnamed = (verb: string): boolean => marked.some((words) => {
    const args = argsAfter(words, verb);
    return args !== undefined && unnamedTarget(args);
  });
  if (verbs.some(unnamed)) return 'unnamed';
  const readPaths = pathReader(command);
  // 宣言に無い動詞（exec・cp・commit・export・知らない動詞）で、名を宣言した container か volume を的にする命令（t-d37r）。読むだけの動詞は verbTargets が外す。
  const declared = (flag: string): string[] => items.flatMap(item => item.length === 2 && item[0] === flag ? [item[1] ?? ''] : []);
  const names = { container: declared('--name'), volume: declared('-v') };
  // 字を動かさない単純な命令（grep・rg・git commit・cat・echo・printf・roster など）は、container の語を引数に持っても container の命令と読まない（review-2 の指摘 1）。
  const parsed = markedContainers.flatMap((words, i) => words === undefined || notContainerCommand((opened[i] ?? []).map(unmark)) ? [] : [words]);
  for (const words of parsed) {
    const verb = verbTargets(words);
    const own = verb === undefined ? [] : verb.names.flatMap(kind => names[kind]);
    if (verb === undefined || own.length === 0) continue;
    if (own.some(name => verb.targets.some(target => wordHits(name, unmark(target))))) return 'verb';
    if (verb.unnamed || own.some(name => verb.targets.some(target => unknownValueHits(name, readPaths(target))))) return 'unnamed';
  }
  // 旗が語の終わりにあり値が無い（`… | xargs container run -d --name`。値は後ろから足される）時も、値の分からない語とみなす（review-1 の指摘 2）。
  const variable = ([flag, value, ...rest]: string[]): boolean =>
    flag !== undefined && value !== undefined && rest.length === 0 && VALUE_FLAGS.has(flag)
    && containers.some(words => words.some((word, i) => word === flag && unknownValueHits(value, readPaths(words[i + 1] ?? SUBSTITUTED))));
  return items.some(variable) ? 'variable' : undefined;
}

/** 手を打つ者: 役と、打った project の folder の名（持ち主の欄と比べる。t-sgnw）。 */
export interface Who {
  role: RoleName | undefined
  project: string
}

/**
 * 持ち主でない project の DevOps Engineer メンバーの手を断るか（t-sgnw）。
 * 段 1（false）は断らず、hook と roster infra run が owner-guard.jsonl に記録するだけだった。段 3 で true にした（plan-3 の 3-3 の条件を、2026-12-25 の記録と作り物で見た。t-sgnw の brief-34）。
 * 戻すなら、断る形にした PR を git revert する（記録の道の試験と docs・skill も一緒に戻る。定数だけを戻さない）。
 */
export const OWNER_REFUSES = true;

/**
 * 持ち主でない project の DevOps Engineer メンバーの手か。そうなら持ち主の名を返す（ほかは undefined）。
 * 見るのは、持ち主の欄のある「TPM に相談」「HUMAN の承認」の環境だけ（DevOps でない手は、持ち主に依らず judgeEnv が断る）。
 */
export function foreignOwner(env: InfraEnv, who: Who): string | undefined {
  if (who.role !== INFRA_ROLE || env.owner === undefined || !OWNER_GUARDS.includes(env.guard)) return undefined;
  return env.owner === who.project ? undefined : env.owner;
}

/** 持ち主でない project の DevOps Engineer メンバーの手を断る訳（段 3）。 */
const ownerReason = (name: string, env: InfraEnv, owner: string, who: Who): string =>
  `環境 ${envLabel(name, env)} の持ち主は ${owner} の project です。${who.project} の DevOps Engineer メンバーは打てません。`
  + `代わりに打つ 1 行: roster ask tpm "環境 ${name}（持ち主 ${owner}）で <打ちたい命令> を打ってほしい。なぜ: <訳>" --waiting-for "持ち主の DevOps の手"。`
  + `${who.project} の TPM メンバーが、roster ask director で Director に頼みます（持ち主が Director でなければ、Director が持ち主の TPM メンバーに伝える）。`
  + `急ぐのに持ち主の TPM メンバー（Director）か DevOps Engineer メンバーが居ない時も、よその DevOps は打ちません（持ち主の DevOps は Director が起こし、Director が居なければ、TPM メンバーが Director を起こす手だけを HUMAN に頼みます。TPM メンバーの skill の Director の節）。`;

/** 環境 1 つについて、このメンバーが今、変えてよいか。 */
export function judgeEnv(name: string, env: InfraEnv, who: Who, approval: Approval | undefined, now: Date): Verdict {
  const { role } = who;
  if (env.guard === 'free') return { allow: true };
  if (env.guard === 'human-only') {
    return { allow: false, reason: `環境 ${envLabel(name, env)} の手は HUMAN だけのものです（どのメンバーも、承認があっても打てない）。HUMAN が自分の terminal で直に打ちます。打ってほしい 1 行と訳を確認のページに書き（roster page put）、roster ask human で送ってください。` };
  }
  if (role !== INFRA_ROLE) {
    return { allow: false, reason: `環境 ${envLabel(name, env)} を変えてよいのは DevOps Engineer メンバーだけです。roster ask devops --what … --why … で TPM メンバーに頼んでください。` };
  }
  const owner = foreignOwner(env, who);
  if (OWNER_REFUSES && owner !== undefined) return { allow: false, reason: ownerReason(name, env, owner, who) };
  if (env.guard === 'tpm') return { allow: true };
  if (approval !== undefined && now.getTime() < Date.parse(approval.until)) return { allow: true };
  const expired = approval === undefined ? '' : `（承認は ${approval.until} で切れた）`;
  return {
    allow: false,
    reason: `環境 ${envLabel(name, env)} は、ほかの人と共有です。変えるには HUMAN の承認が要ります${expired}。何を・なぜ・何が止まるかを確認のページに書き（roster page put）、roster ask human で送ってください。承認されたら TPM メンバーが roster infra approve ${name} で承認を書きます。`,
  };
}

/** 名を書かずに的を選ぶ命令を止めた時に、訳に添える字。 */
const UNNAMED_HINT = '（名を書かずに的を選ぶ命令（--all・-a・$(…)・xargs・変数・glob）は、その動詞を持つ環境に全て当たるとみなします。自分の container は、container ls で名を見て、名を書いて打ってください）';

/** 名や volume を変数で渡す命令を止めた時に、訳に添える字。 */
const VARIABLE_HINT = '（container の命令の --name・-v・--volume・--mount の値を、変数・$(…)・glob で渡す命令は、値の分からない所を何でも当たるとみなします（同じ行の代入と環境変数は読まない）。名を字で書いて打ってください）';

/** 宣言に無い動詞で名を的にする命令を止めた時に、訳に添える字。 */
const VERB_HINT = '（環境の container・volume の名を的にする container の命令は、宣言に無い動詞（exec・cp・commit・export など）でも止めます。状態を見るだけなら、読むだけの logs・inspect・stats・ls（volume は inspect・ls）は通します）';

/** 開いた字が深すぎる命令を止めた時に、訳に添える字。 */
const DEEP_HINT = `（sh -c・eval・ssh に渡す字を、${MAX_DEPTH} 重より深く包んだ命令は、読み切れないので、どの環境にも触るとみなします。包みを浅くして打ってください）`;

/** 止めた訳に添える字（当たり方ごと）。 */
const HINTS: Record<Touch, string> = { named: '', unnamed: UNNAMED_HINT, variable: VARIABLE_HINT, verb: VERB_HINT, deep: DEEP_HINT };

/** 命令が触る環境のうち、持ち主でない project の DevOps Engineer メンバーの手になる物（環境の名と持ち主。段 1 の記録に使った。断る形（OWNER_REFUSES）では judge が断るので、記録は書かない。t-sgnw）。持ち主の欄が 1 つも無ければ、当たりを探さない。 */
export function foreignTouches(asked: Pick<Asked, 'command' | 'role' | 'project' | 'config'>): { env: string, owner: string }[] {
  const who = { role: asked.role, project: asked.project };
  const owned = Object.entries(asked.config.infra).filter(([, env]) => foreignOwner(env, who) !== undefined);
  if (owned.length === 0) return [];
  const hits = touched(asked.command, Object.fromEntries(owned));
  // builder を作り直す container build も、judge と同じく環境 builder の手とみなす（名の無い命令なので touched では当たらない。t-tcje）。
  if (owned.some(([name]) => name === BUILDER_ENV) && !hits.includes(BUILDER_ENV) && rebuildsBuilder(asked.command) !== undefined) hits.push(BUILDER_ENV);
  return hits.map(env => ({ env, owner: asked.config.infra[env]!.owner! }));
}

/**
 * `roster heavy run [--] <命令>` の後ろの命令（字。いくつも在れば、全て）。heavy run は guard を通らずに子を動かすので、judge が後ろも同じ規則で見る
 * （heavy run が型に当たらない命令を断っても、型に当たる container build の builder を作り直す旗などは、ここで止める。t-mjns の plan-1 の review-3 の指摘 1）。
 * 開き方は環境の当て方と同じ envCommands（sh -c・eval の中の heavy run も読む）。roster の名は rosterScript で見る（`node …/src/cli.ts heavy run` も）。
 * 後ろは commander の読みに揃える: run の直後が `--` ならその後ろ、そうでなければ run の後ろから初めの `--` を 1 つだけ除いた物（`heavy run container build -- -m 8g .`
 * の子は `container build -m 8g .`。review-5 の指摘 1）。命令の置き換えの跡の語は、値の分からない字（`"…$(:)…"`）に書き戻す（印を消して `''` と読むと、
 * 値の分からない所で止める規則に当たらなくなる。review-5 の指摘 2）。
 */
export function heavyRunInner(command: string): string[] {
  const inner: string[] = [];
  for (const marked of envCommands(command) ?? []) {
    const plain = marked.map(unmark);
    if (TEXT_TOOLS.has(baseName(plain[walkPrefix(plain).at]))) continue;
    plain.forEach((word, i) => {
      if (!rosterScript(word) || plain[i + 1] !== 'heavy' || plain[i + 2] !== 'run') return;
      const after = marked.slice(i + 3);
      const dash = after.findIndex(w => unmark(w) === '--' && !w.includes(SUBSTITUTED));
      const rest = dash === -1 ? after : [...after.slice(0, dash), ...after.slice(dash + 1)];
      if (rest.length > 0) inner.push(rest.map(requote).join(' '));
    });
  }
  return [...new Set(inner)];
}

/** 語を shell の字に書き戻す。置き換えの跡（SUBSTITUTED）は、二重引用の中の `$(:)` にして、値の分からない語のまま読ませる。 */
function requote(word: string): string {
  if (!word.includes(SUBSTITUTED)) return shellQuote(word);
  return `"${word.split(SUBSTITUTED).map(part => part.replace(/[\\"$`]/g, c => `\\${c}`)).join('$(:)')}"`;
}

/**
 * 単純な命令（書いたままの語）が、前置きの setsid で新しい session に移るか（sh -c・eval などの中も）。heavy run は子を新しい process group で起こし、
 * group に止める合図を送るので、setsid の後ろの命令には長さの見張りも止める合図も届かず、子がすぐ終わったと見て割り当てを空ける（local-68 の review-5 の指摘 2・review-7）。
 */
function leavesGroup(raw: string[]): boolean {
  const words = openEnvSplit(withoutShellWords(raw));
  const { at } = walkPrefix(words);
  if (words.slice(0, at).some(word => baseName(word) === 'setsid' && prefixOf(word) !== undefined)) return true;
  const inner = innerOf(words, at);
  if (inner === undefined) return false;
  return inner.scripts.some(script => rawCommands(script).some(leavesGroup)) || (inner.at !== undefined && leavesGroup(words.slice(inner.at)));
}

/** 命令を通すか。環境の手続きを先に見て、次に道具の直打ちを見る。 */
export function judge(asked: Asked): Verdict {
  for (const inner of heavyRunInner(asked.command)) {
    if (rawCommands(inner).some(leavesGroup)) {
      return { allow: false, reason: 'roster heavy run の後ろで setsid を使わないでください。新しい session に移った命令には、heavy run の長さの見張りも止める合図も届かず、割り当ても早く空きます。setsid を外して roster heavy run -- <命令> で打ってください。' };
    }
    const verdict = judge({ ...asked, command: inner, heavyChild: true });
    if (!verdict.allow) return verdict;
  }
  for (const name of touched(asked.command, asked.config.infra)) {
    const env = asked.config.infra[name];
    if (env === undefined) continue;
    const verdict = judgeEnv(name, env, { role: asked.role, project: asked.project }, asked.approvals[name], asked.now);
    if (!verdict.allow) return { allow: false, reason: `${verdict.reason}${HINTS[touchOf(asked.command, env) ?? 'named']}` };
  }
  // builder を作り直す旗か環境変数を付けた container build も、環境 builder の手続きで判じる（名の無い命令なので match の語では当たらない。guard-builder.ts。t-tcje）。
  const builder = asked.config.infra[BUILDER_ENV];
  const rebuild = builder === undefined ? undefined : rebuildsBuilder(asked.command);
  if (builder !== undefined && rebuild !== undefined) {
    const verdict = judgeEnv(BUILDER_ENV, builder, { role: asked.role, project: asked.project }, asked.approvals[BUILDER_ENV], asked.now);
    if (!verdict.allow) return { allow: false, reason: `${verdict.reason}${builderRebuildHint(rebuild)}` };
  }
  const commands = splitCommands(asked.command);
  if (commands.some(words => ROSTER_START.test(words.join(' ')))) {
    return { allow: false, reason: 'roster start は、HUMAN が自分の terminal で打ちます（組織の Director か TPM メンバーを起こす）。部下の TPM メンバーは、Director が roster assign tpm/<班> --role tpm --cwd <班の folder> で起こします。' };
  }
  if (commands.some(words => AUDIT_START.test(words.join(' ')))) {
    return { allow: false, reason: 'Auditor を起こすのは HUMAN です。roster audit start は、HUMAN が自分の手で打ちます（Auditor は TPM メンバーの回し方も見るので、TPM メンバーとメンバーは起こさない）。' };
  }
  if (commands.some(words => EDITOR_START.test(words.join(' ')))) {
    return { allow: false, reason: 'Managing Editor を起こすのは HUMAN です。roster editor start は、HUMAN が自分の手で打ちます（Managing Editor は HUMAN の直下で、TPM メンバー・Director とメンバーは起こさない）。' };
  }
  if (setsAllowedOwners(asked.command)) {
    return { allow: false, reason: '出してよい owner の一覧（外へ出す字を当てずに通す的）を変えるのは、HUMAN が自分の terminal で打つ roster task allow-owners だけです（守りを外す向きの変えを HUMAN の手に限るため。local-issues.box の中で動かす container exec・docker exec・podman exec も、DevOps Engineer メンバーを含めて止めます。状態を見るのは container logs・inspect と /healthz）。一覧を見るだけなら roster task owners。' };
  }
  const raised = raisesTask(asked.command);
  if (raised !== undefined) {
    return { allow: false, reason: raised === 'spoof'
      ? 'roster task raise・lower の前で、AI の CLI の印（CLAUDECODE・CODEX_THREAD_ID）と名簿の Key（ROSTER_KEY）を替えないでください。替えると HUMAN の terminal と読み、書いた人を human と残します。'
      : 'roster task raise・lower（先に始める物を上げる・下げる）は HUMAN の手です。HUMAN がそう言った時だけ、その言葉をそのまま --human "<言葉>" で写して打ちます。' };
  }
  if (setupCall(asked.command)) {
    return { allow: false, reason: 'roster setup（新しい環境の準備。sudo の手を含む）は、HUMAN が自分の terminal で打ちます。TPM メンバーとメンバーは打てません（包んで打つのも止めます）。見るだけなら roster setup --check。' };
  }
  // kill の的は、印の残った語で読む（`kill 1$(pgrep -f x)` の的を pid 1 と読まない。review-4 の指摘 4）。訳に出す字は、印を除く。
  const killer = splitCommandsMarked(asked.command).find(killsByPattern)?.map(word => word.replaceAll(SUBSTITUTED, ''));
  if (killer !== undefined) {
    return { allow: false, reason: `pattern で選んで process に合図を送る命令は止めます（${killer.filter(w => w !== '').slice(0, 3).join(' ')}）。思わぬ process に届くため（macOS の pkill は後ろの旗も pattern に読み、2026-11-23 の朝（JST）にメンバーの session ごと 29 個を止めた）。pgrep -fl '<型>' で pid と command line を見て、当たった数を確かめてから、その数字を kill <pid> に書いてください（pgrep の出力を変数や $(…) で kill に渡すと、見る手が抜けます）。` };
  }
  // (8) Chrome の直起こし（guard-chrome.ts。ROSTER_RAW=1 でも外れない）。
  const chrome = chromeLaunch(asked.command);
  if (chrome !== undefined) return { allow: false, reason: chromeReason(chrome) };
  // (13) Blender の窓を開く起こし（guard-blender.ts。--background の起こしは heavy-guard.ts が roster heavy run へ回す。ROSTER_RAW=1 でも外れない。local-33）。
  const blender = blenderLaunch(asked.command, asked.heavyChild === true);
  if (blender !== undefined) return { allow: false, reason: blenderReason(blender) };
  // (14) Blender の MCP の口（127.0.0.1:9876。認証が無い）に Bash から繋ぐ字（guard-blender-mcp.ts。役割に依らず、ROSTER_RAW=1 でも外れない。AI-136）。
  if (blenderPortCommand(asked.command)) return { allow: false, reason: BLENDER_PORT_REASON };
  if (blenderServerCommand(asked.command)) return { allow: false, reason: BLENDER_SERVER_REASON };
  // (12) AI の CLI（claude・codex）を shell から起こす命令（guard-cli.ts。役割に依らず、ROSTER_RAW=1 でも外れない。t-24xf）。
  const cli = launchesAgentCli(asked.command);
  if (cli !== undefined) return { allow: false, reason: agentCliReason(cli) };
  const reader = readOnly(asked.role);
  if (reader !== undefined) {
    const change = commands.find(changesRepo);
    if (change !== undefined) {
      return { allow: false, reason: `${reader.name}は repo を変えません（${change.slice(0, 3).join(' ')}）。${reader.instead}` };
    }
  }
  // (9) merge の直打ち（t-pq5v の段 3）。役割の有るメンバーも無い session（hook が付くのは TPM メンバーだけ）も止め、ROSTER_RAW=1 でも外さない。
  const merge = commands.map(words => mergesDirect(words, asked.command)).find(words => words !== undefined);
  if (merge !== undefined) {
    return { allow: false, reason: `merge は roster pr merge で打ってください（レビューのいちばん新しい判定と、レビューのメンバーが見た commit を確かめてから merge します。CI を待ってから merge するなら roster ship）。止めたのは ${merge.slice(0, 3).join(' ')} です（gh pr merge・gh api の merge と既定の branch の ref への書き込み・GraphQL の merge・merge の別名を作る gh alias）。メンバーも TPM メンバーも同じで、${RAW} でも外れません。HUMAN の terminal（hook が無い）は止めません。` };
  }
  // 役割の無い session（TPM メンバー）の、既定の branch を的にする素の git push も (9) に並べて止める（役割の有るメンバーは (7) が止める。review-9 の提案 4）。
  const toDefault = asked.role === undefined ? pushesDefault(asked.command) : undefined;
  if (toDefault !== undefined) {
    return { allow: false, reason: `main へは PR と roster pr merge で入れてください（${toDefault.slice(0, 3).join(' ')}）。既定の branch（main・master）を的にする push（HEAD:main・+main・refs/heads/main・--all・--mirror も）と、送る branch を字で書かない push（git push・git push origin・HEAD・@。今の branch が main かを読めない）は、TPM メンバーでも止めます（${RAW} でも外れません）。ほかの branch へ字で名指す push（git push origin <branch>）と、branch を消す push は通します。HUMAN の terminal（hook が無い）は止めません。` };
  }
  // (10) 判定の守りを外す命令（役割の有るメンバーだけ。役割は hook の process の物で見るので、命令の前の ROSTER_ROLE= では外れない）。
  if (asked.role !== undefined && commands.some(allowsReview)) {
    return { allow: false, reason: 'roster review allow は、役割の無い session（TPM メンバー・HUMAN の terminal）だけが打ちます。上げた「Needs changes」は、roster ask tpm --review <番号> で TPM メンバーに上げてください。' };
  }
  // (10) の続き: 文言の merge 条件を外す・替える命令は、Managing Editor のほか（課題のメンバー・TPM メンバー・Director）を止める。HUMAN の terminal（hook が無い）は止めない（AI-141 の段 5）。
  if (asked.role !== 'managing-editor' && commands.some(bypassesWording)) {
    return { allow: false, reason: 'roster wording allow と roster wording gate on・off は、Managing Editor（--note）か、HUMAN が自分の terminal で（--human）打ちます。文言の判定を受けない時は、roster ask tpm で訳と案を上げてください（TPM メンバー・Director から Managing Editor へ伝わる）。' };
  }
  if (asked.role !== undefined && spoofsWorkspace(asked.command)) {
    return { allow: false, reason: '役割と Key はメンバーの物を使ってください。roster の命令は役割と Key を環境変数（ROSTER_ROLE・ROSTER_KEY）で見分けるので、命令の前の ROSTER_ROLE=・ROSTER_KEY=・env -u・env -i・exec -c・arch -e・arch -d と、export・unset で替えると、メンバーの物でない役割と Key で動きます（sudo（-E の無い形）・doas も環境を絞り、役割と Key の無い roster を動かします）。' };
  }
  // メンバーの push は roster push で（t-fcp8）。ROSTER_RAW=1 でも外さない（確かめを外す道にしない）。役割の無い session（HUMAN の terminal・TPM メンバー。TPM メンバーは repo を触らない）には効かない。
  const bare = asked.role === undefined ? undefined : pushesBare(asked.command);
  if (bare !== undefined) {
    return { allow: false, reason: `push は roster push で打ってください（${bare.slice(0, 3).join(' ')}）。roster push は repo に宣言した確かめを全て流し、全て通った時だけ、確かめた commit を push します（Bash の run_in_background で起こして手を止め、終了コードで結果を見る: 0 push した・10 確かめが落ちた・1 断った・2 git fetch か git push が落ちた（fetch なら確かめは流していない））。release の tag は roster push --tag <tag>。branch を消す push（git push origin --delete <branch>）はそのまま打てます。` };
  }
  // (11) local-issues の口へ直に書く命令（AI-119 段 5）。役割の無い session（TPM メンバー）も止める。ROSTER_RAW=1 は効かない（守りを外す道にしない）。
  if (commands.some(words => writesLocalIssues(words.join(' ')))) {
    return { allow: false, reason: 'local-issues（ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場。127.0.0.1:8811・local-issues.box）へは、GET のほかの要求を直に送りません。課題を書くのは roster task の命令、出してよい owner の一覧は HUMAN が自分の terminal で roster task allow-owners を打ちます（host の口には一覧を書く操作が無い）。読むだけ（GET）は通ります。' };
  }
  // (13) resource-scheduler と、その画面の口へ直に書く命令（AI-138）。役割に依らず止める（DevOps Engineer メンバーも roster heavy の命令で書く）。ROSTER_RAW=1 は効かない。
  if (commands.some(words => writesResourceScheduler(words.join(' ')))) {
    return { allow: false, reason: 'resource-scheduler（CPU の割り当てのサービス。127.0.0.1:8812・resource-scheduler.box）と、その画面の resource-scheduler-view（127.0.0.1:8825・resource-scheduler-view.box）へは、GET のほかの要求を直に送りません。割り当て・頼み・回を書くのは roster heavy の命令です（自動の入り切りと範囲は、DevOps Engineer メンバーの roster heavy auto・roster heavy scope set）。読むだけ（GET）は通ります。' };
  }
  if (!asked.command.includes(RAW)) {
    const heads = commands.map(words => words.join(' '));
    if (asked.role !== undefined && heads.some(removesPages)) {
      return { allow: false, reason: `ページと file を消せるのは TPM メンバーだけです。消すページや file の URL と訳を、roster ask tpm で TPM メンバーに送って頼んでください。roster 自身の開発や試しで直に打つなら、命令の頭に ${RAW} を付けてください。` };
    }
    for (const [pattern, instead] of DIRECT) {
      // どの設定も課題管理に GitHub の Issue を使わない project では、gh issue は課題管理の道具ではない。
      if (pattern.source.startsWith('^gh issue') && asked.config.trackers.github.length === 0) continue;
      if (heads.some(h => pattern.test(h))) {
        return { allow: false, reason: `道具を直に打つと、記録と状態が抜けます。代わりに: ${instead}。roster 自身の開発や試しで直に打つなら、命令の頭に ${RAW} を付けてください。` };
      }
    }
  }
  return { allow: true };
}

/**
 * 承認の file（班ごと: `approvals/<班>/<環境>.jsonc`。班は班の project の folder の path 全体から作る名。config-folders と同じ。review-7 の指摘 9）。組織の状態の folder に班がいくつも入るので、
 * ある班に出た HUMAN の承認が、同じ名の環境で、ほかの班にも効かないように分ける（t-wr54）。
 */
const approvalFile = (team: string, name: string): string => `approvals/${team.replaceAll(/[^A-Za-z0-9._-]/g, '-')}/${name}.jsonc`;

/** 設定にある環境ごとの、班の承認を読む。承認が無い環境は undefined。 */
export function readApprovals(state: State, infra: Record<string, InfraEnv>, team: string): Record<string, Approval | undefined> {
  return Object.fromEntries(Object.keys(infra).map(name => [name, state.read<Approval>(approvalFile(team, name))]));
}

/** 班の環境の承認を書く（`roster infra approve`）。 */
export function writeApproval(state: State, team: string, name: string, approval: Approval): void {
  state.write(approvalFile(team, name), approval);
}

/** 班の環境の承認を消す（`roster infra revoke`）。 */
export function removeApproval(state: State, team: string, name: string): void {
  state.remove(approvalFile(team, name));
}

/** shell の命令を動かす道具（Monitor も入力の command を shell で動かす。t-n4j9 の段 0）。 */
export const SHELL_TOOLS = ['Bash', 'Monitor'] as const;
/** cloud の session へ字を送る道具（メンバー・TPM メンバーには permissions.deny で渡さない。t-24xf）。 */
export const CLOUD_SEND_TOOLS = ['RemoteTrigger', 'SendToProject', 'SendToProjectContext'] as const;
/** shell の命令でなく、入力の字を外へ出す字として当てる道具（MCP の道具のほか。outbound-tools.ts。t-24xf）。hook の matcher に足す。 */
export const OUTBOUND_TOOLS = ['SendMessage', 'Agent', 'Workflow', ...CLOUD_SEND_TOOLS] as const;
/** メンバー・TPM メンバーに渡さない道具（permissions.deny）: HUMAN の login した Chrome を操る道具と、cloud の session へ字を送る道具（t-24xf）。 */
export const MEMBER_DENY = ['mcp__claude-in-chrome', ...CLOUD_SEND_TOOLS] as const;

/** hook の標準入力（PreToolUse）から、shell の命令を取り出す。SHELL_TOOLS でなければ undefined。 */
export function commandOf(stdin: string): string | undefined {
  const input = JSON.parse(stdin) as { tool_name?: string, tool_input?: { command?: unknown } };
  if (!(SHELL_TOOLS as readonly string[]).includes(input.tool_name ?? '') || typeof input.tool_input?.command !== 'string') return undefined;
  return input.tool_input.command;
}

/** file を書き替える道具の呼び出し 1 件。paths は書く先（相対の path は cwd から読む）。入力から読めなければ空。unreadable は、書く先として読めない見出しらしい行が在った（apply_patch）。 */
export interface WriteCall {
  tool: string
  paths: string[]
  cwd: string
  unreadable?: boolean
}

/** apply_patch の書く先の見出し（Codex CLI 0.179.0 の apply-patch の streaming_parser.rs が、整えた行の頭に当てる字）。 */
const PATCH_HEADS = ['*** Add File: ', '*** Update File: ', '*** Delete File: ', '*** Move to: '] as const;

/** Rust の str::trim が落とす空白（Unicode の White_Space）。JS の空白の class は U+0085 を含まないので足す（U+FEFF は多く落とすが、読む書く先が増えるだけ）。 */
const RUST_TRIM = /^[\s\u0085]+|[\s\u0085]+$/g;

/**
 * Codex CLI の apply_patch の字から、書く先の path を取り出す（*** Add File・Update File・Delete File・Move to の行。local-13 の review-9 の指摘 1）。
 * Codex と同じに、行を両端の Unicode の空白で整えてから見出しの頭を当て、残りを path にする（頭が NBSP・U+3000 などの見出しも Codex は受ける。local-24 の review-1 の指摘 1）。
 * 見出しらしい行（整えた頭が *** で、見出しの語と : を持つ）を書く先として読めなければ unreadable にする（読むだけのメンバーでは judgeWrite が止める）。
 * 読めた書く先は捨てない（組織の守りの file の当ては、役割に関わらず読めた書く先で判じるため。local-24 の review-2 の指摘 1）。
 */
export function patchTargets(patch: string): { targets: string[], unreadable: boolean } {
  const targets: string[] = [];
  let unreadable = false;
  for (const line of patch.split('\n')) {
    const trimmed = line.replace(RUST_TRIM, '');
    const head = PATCH_HEADS.find(h => trimmed.startsWith(h));
    if (head !== undefined) targets.push(trimmed.slice(head.length));
    else if (/^\*\*\*.*(?:Add|Update|Delete)\s*File\s*:|^\*\*\*.*Move\s*to\s*:/i.test(trimmed)) unreadable = true;
  }
  return { targets, unreadable };
}

/**
 * hook の標準入力（PreToolUse）から、file を書き替える道具の呼び出しを取り出す。WRITE_TOOLS でも Codex CLI の apply_patch でもなければ undefined。
 * apply_patch は書く先の欄を持たないので、patch の字（tool_input.command）の File の行から読む（読むだけのメンバーが $TMPDIR の下を書く手まで
 * 止めていた。台帳 #2855・#2860・#2861。local-24）。cwd は hook の入力の作業 folder（無ければ、この process の作業 folder）。
 */
export function writeOf(stdin: string): WriteCall | undefined {
  const input = JSON.parse(stdin) as { tool_name?: string, cwd?: unknown, tool_input?: { file_path?: unknown, notebook_path?: unknown, command?: unknown, patch?: unknown, input?: unknown } };
  const cwd = typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : process.cwd();
  if (input.tool_name === CODEX_WRITE_TOOL) {
    const patch = [input.tool_input?.command, input.tool_input?.patch, input.tool_input?.input].find((v): v is string => typeof v === 'string') ?? '';
    const { targets, unreadable } = patchTargets(patch);
    return { tool: CODEX_WRITE_TOOL, paths: targets, cwd, ...(unreadable ? { unreadable } : {}) };
  }
  if (!(WRITE_TOOLS as readonly string[]).includes(input.tool_name ?? '')) return undefined;
  const path = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  return { tool: input.tool_name ?? '', paths: typeof path === 'string' && path !== '' ? [path] : [], cwd };
}

/** guard の記録に残す、書く道具の呼び出しの字（道具の名と書く先）。 */
export const writeLabel = (call: WriteCall): string => [call.tool, ...call.paths].join(' ');

/**
 * MCP の道具の呼び出しを通すか。MCP の道具でなければ undefined。読むだけのメンバー（Auditor・Staff Engineer メンバー・Managing Editor）は、MCP の道具を使わない（外へ書く道具を、名で見分けられないため）。
 * この道具で hook が呼ぶのは Codex CLI だけ（codexHooks）。Claude Code のメンバーは、渡す server と permissions.deny で絞る（run-role.ts の memberMcp）。
 */
export function judgeMcp(stdin: string, role: RoleName | undefined): Verdict | undefined {
  const tool = (JSON.parse(stdin) as { tool_name?: unknown }).tool_name;
  if (typeof tool !== 'string' || !tool.startsWith(MCP_PREFIX)) return undefined;
  const reader = readOnly(role);
  if (reader === undefined) return { allow: true };
  return { allow: false, reason: `${reader.name}は、MCP の道具（${tool}）を使いません。${reader.how}` };
}

/** path の在るいちばん近い親（symbolic link をたどった本当の path。case を区別しない file system では disk の字）と、その下のまだ無い名。 */
function existing(path: string): { dir: string, rest: string[] } {
  const rest: string[] = [];
  let dir = resolve(path);
  while (!existsSync(dir) && dirname(dir) !== dir) {
    rest.unshift(basename(dir));
    dir = dirname(dir);
  }
  return { dir: realpathSync.native(dir), rest };
}

/** path を、symbolic link をたどった絶対 path にする。まだ無い file は、在るいちばん近い親までをたどる。 */
function realPath(path: string): string {
  const { dir, rest } = existing(path);
  return join(dir, ...rest);
}

/**
 * 書く先 path が、守る folder root の下（root 自身も）か。在る root は file system に聞く: path の在るいちばん近い親から上へ、
 * dev・ino が root と同じ folder が在るかを見る（case・字の正規化・link の違いを file system が吸う。local-24 の review-2 の指摘 3）。
 * 字でも比べる（まだ無い root と、まだ無い名の下）。caseless なら、字の case を揃えて比べる（区別する volume では止めすぎるだけ）。
 */
function under(path: string, root: string, caseless: boolean): boolean {
  const fold = (p: string) => caseless ? p.toLowerCase() : p;
  const real = realPath(path);
  const top = realPath(root);
  if (fold(real) === fold(top) || fold(real).startsWith(fold(`${top}${sep}`))) return true;
  if (!existsSync(root)) return false;
  const want = statSync(root);
  for (let dir = existing(path).dir; ; dir = dirname(dir)) {
    const got = statSync(dir);
    if (got.dev === want.dev && got.ino === want.ino) return true;
    if (dirname(dir) === dir) return false;
  }
}

/** file system が字の case を区別しないとみなすか（macOS・Windows の既定。区別する volume では止めすぎるだけ）。 */
const CASELESS_FS = process.platform === 'darwin' || process.platform === 'win32';

/** 読むだけのメンバーが書き替えない folder（名は、止めた訳に出す字）。 */
export interface Protected {
  name: string
  dir: string
}

/**
 * file を書き替える道具を通すか。読むだけのメンバー（Auditor・Staff Engineer メンバー・Managing Editor）は、守る folder（project・状態・ページの控え・台帳とほかの project の状態）の下を書き替えない。
 * 書く先がいくつもあれば（apply_patch）、1 つでも下なら止める。書く先を読めない呼び出しも止める（疑わしければ止める）。ほかのメンバーと TPM メンバーは通す。
 */
export function judgeWrite(call: WriteCall, role: RoleName | undefined, roots: Protected[], caseless = CASELESS_FS): Verdict {
  const reader = readOnly(role);
  if (reader === undefined) return { allow: true };
  const { name, how } = reader;
  if (call.paths.length === 0 || call.unreadable === true) return { allow: false, reason: `${name}の ${call.tool} の書く先を読めないので止めます。${how}` };
  for (const target of call.paths) {
    const path = resolve(call.cwd, target);
    const hit = roots.find(r => under(path, r.dir, caseless));
    if (hit !== undefined) return { allow: false, reason: `${name}は、${hit.name} の下を書き替えません（repo・設定・記録は変えない）: ${realPath(path)}。${how}` };
  }
  return { allow: true };
}

/**
 * メンバーの claude に渡す settings（--settings）。道具の前に roster guard を呼ぶ hook。hook の命令は shell が読むので、path を引用する。
 * 見る道具は、shell の命令を動かす道具（SHELL_TOOLS: Bash・Monitor）と、MCP の道具・入力の字を外へ出す道具（OUTBOUND_TOOLS。入力をローカルの課題に照らす。t-24xf）。
 * 読むだけのメンバーだけ、file を書き替える道具（WRITE_TOOLS）も見る（ほかのメンバーでは、書くたびに hook を動かさない）。
 * どのメンバーにも、session の始まりと終わりに castlist に送る hook（roster castlist session-start・session-end）を付ける。castlist を設定していなければ、その命令は何もしない。
 * Auditor には、session の始まりに roster audit fresh を呼ぶ hook も付ける。
 * どのメンバーにも、メッセージを NATS で渡す hook（roster mail …）を、その後ろに付ける:
 * 名乗る・外す（SessionStart・SessionEnd）、検査が止めた後に渡す（Bash を使い終えた後。PostToolUse と PostToolUseFailure の両方）、人の入力の時に渡す（UserPromptSubmit）、
 * 手を止めている間に待つ（Stop と SessionStart。背景で動き、exit 2 で session を起こす）。手を止めるたびに、待つ前に名乗りの抜けだけを書き直す（Stop の mail claim --keep。t-6294）。
 * 前のバージョンが付けた、届け違いを見る hook（roster returned check）は付けない（命令は、前のバージョンが起こしたメンバーのために残してある。何もしない）。
 * どのメンバーにも（TPM メンバーにも）、文脈を圧縮した時だけ（SessionStart の matcher compact）、読み直す物を出す hook（roster after-compact）を、別の項で付ける。
 * TPM メンバー（role を渡さない呼び出し。メンバーは run-role.ts が role を渡す）にだけ、手を止める時に返事の言葉を数える hook（roster reply-language check）を、待つ hook の後ろに付ける（t-jen6）。
 * メンバー（role を渡す呼び出し）にだけ、起動時に読んだ物を、手を止める時に照らして置き場に置く hook（roster reads sync。背景で動かす）を、待つ hook の後ろに付ける（local-114）。
 * `|| true` を付けるのは、cli/bin/roster が node を起こせない時に exit 2 で終わり、待たせる Stop の hook では「止める」と読まれて手を止めるたびに続けさせるため（review-6 の指摘 4）。
 * 手を止めるたびの名乗り直し（mail claim --keep）も待たせる Stop の hook なので、同じく付ける（Codex CLI の Stop も。t-6294 review-4 の指摘 1）。
 * deny は、止める道具（設定の mcp 欄の deny から作った `mcp__<名>__<道具>`。mcp.ts の mcpDenies）。MEMBER_DENY（Chrome を操る道具・cloud へ送る道具）と合わせて
 * permissions.deny に書く（hook と違い、bypassPermissions でも道具の一覧から消える）。
 * env は、メンバーの計測の値（run-role.ts の telemetrySettingsEnv。castlist を設定したメンバーだけ）。あれば env に書く（利用者の settings の env より上で効く。AI-60）。
 */
export function guardSettings(tpmBin: string, role?: RoleName, deny: string[] = [], env?: Record<string, string>): string {
  const hook = (command: string) => ({ type: 'command', command: `${shellQuote(tpmBin)} ${command}` });
  // 待つ命令: 背景で動かし（async）、exit 2 で終わった時に stderr の字で session を起こさせる（asyncRewake）。待つのは長くて 1 日。
  const waiting = { type: 'command', async: true, asyncRewake: true, timeout: 86400, command: `${shellQuote(tpmBin)} mail wait` };
  // 起動時に読んだ物の照らし: 背景で動かし（async。手を止めるのを待たせない）、session を起こさない（asyncRewake を付けない）。誤りでも 0 で終わる（local-114）。
  const reads = { type: 'command', async: true, timeout: 120, command: `${shellQuote(tpmBin)} reads sync || true` };
  // どのメンバーも、shell の命令を動かす道具（Bash・Monitor）を見る（Monitor で打った命令が guard を通らなかった。台帳 #416）。
  // MCP の道具と、入力の字を外へ出す道具（OUTBOUND_TOOLS）も見る（入力をローカルの課題に照らす。outbound-tools.ts。t-24xf）。
  const matcher = [...SHELL_TOOLS, ...(readOnly(role) === undefined ? [] : WRITE_TOOLS), `${MCP_PREFIX}.*`, ...OUTBOUND_TOOLS].join('|');
  // HUMAN の login した Chrome を操る道具と、cloud の session へ字を送る道具は、どのメンバーにも渡さない（MEMBER_DENY。t-24xf）。
  const denied = [...new Set([...deny, ...MEMBER_DENY])];
  return JSON.stringify({
    hooks: {
      PreToolUse: [{ matcher, hooks: [hook('guard')] }],
      // Auditor は、起こされた時と /clear の時に印を書く（前の監査の文脈が残ったまま、次の監査を始めないため）。
      SessionStart: [
        { hooks: [...(role === AUDIT_ROLE ? [hook('audit fresh')] : []), hook('castlist session-start'), hook('mail claim'), waiting] },
        // 文脈を圧縮した時（source が compact）だけ、読み直す物と受け持ちを出す（hook の標準出力が圧縮の後の文脈に入る。t-ytmq の plan-6 の PR 2）。どのメンバーにも、TPM メンバーにも付ける。
        { matcher: 'compact', hooks: [hook('after-compact')] },
      ],
      SessionEnd: [{ hooks: [hook('castlist session-end'), hook('mail release')] }],
      // Bash を使い終えた後（成功の後・失敗の後の両方）。結果を pipe で切る（… | tail -1）と、検査が止めても命令は「成功」になるため。
      PostToolUse: [{ matcher: 'Bash', hooks: [hook('mail gate')] }],
      PostToolUseFailure: [{ matcher: 'Bash', hooks: [hook('mail gate')] }],
      // 手を止めるたびに、名乗りの抜けだけを書き直してから待つ（--keep。効いている名乗りは書き替えず、pid が分からなくても消さない。t-6294）。
      Stop: [{ hooks: role === undefined ? [hook('mail claim --keep || true'), waiting, hook('reply-language check || true')] : [hook('mail claim --keep || true'), waiting, reads] }],
      UserPromptSubmit: [{ hooks: [hook('mail prompt')] }],
    },
    permissions: { deny: denied },
    ...(env === undefined ? {} : { env }),
  });
}

/**
 * Codex CLI のメンバーに渡す hook の束（自分の場所の `.codex/hooks.json` の中身。codex.ts の writeCodexHooks が書く）。guardSettings と同じ命令を、Codex CLI の hook の形で並べる。
 * - 道具の前の guard は、shell・apply_patch・MCP の道具を見る（CODEX_MATCHER）。命令に `--cli codex` を付ける（Codex CLI の hook の命令には会話の id の変数が渡らないので、どの CLI の会話かを命令の字で渡す）。
 * - session の終わりの hook は、Codex CLI が長くても 3 秒で切る。切れた時の退場は、TPM メンバーの側の片付け（推しの幕引き）が送る。
 * - 命令が落ちた後の hook（PostToolUseFailure）は Codex CLI に無い（落ちた命令も PostToolUse で来る）。
 * - 手を止めている間に待つ hook（Stop と SessionStart）は、命令に `--cli codex` を付けて裏で動かす（async。待つのは長くて 1 日）。Codex CLI の裏の hook は、
 *   どう終わっても会話に何も足さない（Claude Code の asyncRewake に当たる物が無い）ので、待つ者が起こす時は、渡す字を会話の列に積む（cli/bin/roster-mail-wait-codex）。
 * - 手を止めた時（Stop）に、枠（5 時間・1 週）が尽きていないかを見る（`castlist codex-limit`。何も出さずに終わる。待つのは 5 秒まで）。
 * - 文脈を圧縮した時（SessionStart の source が compact）だけ、読み直す物と受け持ちを出す（Claude Code と同じ命令。hook の標準出力が model の文脈に入る）。
 */
export function codexHooks(tpmBin: string): string {
  const hook = (command: string, timeout?: number) => ({ type: 'command', command: `${shellQuote(tpmBin)} ${command}`, ...(timeout === undefined ? {} : { timeout }) });
  const waiting = { ...hook('mail wait --cli codex', 86400), async: true };
  return JSON.stringify({
    hooks: {
      PreToolUse: [{ matcher: CODEX_MATCHER, hooks: [hook('guard --cli codex')] }],
      SessionStart: [
        { hooks: [hook('castlist session-start --cli codex'), hook('mail claim'), waiting] },
        { matcher: 'compact', hooks: [hook('after-compact')] },
      ],
      SessionEnd: [{ hooks: [hook('castlist session-end', 3), hook('mail release', 3)] }],
      PostToolUse: [{ matcher: 'Bash', hooks: [hook('mail gate')] }],
      Stop: [{ hooks: [hook('castlist codex-limit', 5), hook('mail claim --keep || true'), waiting] }],
      UserPromptSubmit: [{ hooks: [hook('mail prompt')] }],
    },
  });
}
