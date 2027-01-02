---
title: ローカルの課題
description: roster task の命令（ローカルの課題を足す・読む・結ぶ・上げる・外の課題の写しを取る・共有の課題の対）と、出してよい owner の一覧・外へ出す字の守り
---

ローカルの課題は、チームで共有する課題（Jira・GitHub の Issue）と違い、ほかの開発者に共有しない課題。HUMAN と AI だけが使う。会話や頭の中にしか無かった細かい課題（先回りして片付けられる物・外の課題に書くまでもない物）を、番号 `local-N` で持つ。中身は [local-issues](https://uraitakahito.github.io/local-issues/)が持ち、roster は生成した client で呼ぶだけで、課題の字を repo にも roster の状態の folder にも置かない。local-issues の URL（既定 `http://127.0.0.1:8811`）を替える環境変数は、[設定の「ローカルの課題（local-issues）」](/configuration/#ローカルの課題local-issues任意)にある。

## 命令

| 命令 | すること | 誰が |
|---|---|---|
| `roster key --title <題>` | ローカルの課題を新しく作り（共有の課題と対にしない物）、その番号（`local-N`）だけを出す（振る課題の Key にする。対の課題でなければ、`roster assign local-N` は名簿の課題管理の課題を `local-N` で埋め、名乗り・【end】で課題を進行中・済みにする。記録（コメント）は書かない）。`--parent <local-N>` で子の課題として作る。番号が名簿の行・前に使った Key（置き場のページの folder）と重なれば止まる。応えない時は、打ち直す前に `roster task list` で作れていないかを見る | TPM 側（Director・TPM。メンバーの session からは断る） |
| `roster key --pair <Key>` | 共有の課題（Jira の `ABC-12`・GitHub の `owner/repo#12`。`github` を宣言した設定の repo の Issue なら `gh-12` も）の対の課題の番号（`local-N`）だけを出す。Jira・GitHub を読み（読めなければ作らない）、対が無ければ作り（題は外の題の頭の 200 字）、在ればその番号を出す（同じ Key に 2 つ作らない）。`--title`・`--parent` は付けない（下の「[共有の課題の対](#共有の課題の対)」） | TPM 側（Codex CLI の囲いの中では断る） |
| `roster task add <題>` | 課題を足す。`--body <本文>`・`--status <状態>`・`--wait build:<分>\|deploy:<分>`（待ちの長さ。先回りして片付けられる課題の印） | 誰でも |
| `roster task show <番号>` | 課題 1 つ（本文・結び・外の課題の写し。対の課題は対の Key と写し・読めない印も）を出す | 誰でも |
| `roster task list` | 課題を並べる。HUMAN が上げた物が上げた新しい順に頭、その後は作った順（順は local-issues が決め、roster は並べ替えない）。`--status`・`--linked-to <Key>` で絞る | 誰でも |
| `roster task link <番号> <相手>` | ほかの課題に結ぶ。相手は `local-3`・roster の課題 `t-abcd`・Jira の `ABC-12`・GitHub の `owner/repo#12`。`--kind related\|part_of\|blocked_by`（既定 `related`） | 誰でも |
| `roster task unlink <番号> <相手>` | 結びを外す（`--kind` は結んだ時と同じ） | 誰でも |
| `roster task status <番号> <状態>` | 状態を替える。`todo`・`in_progress`・`waiting`・`done`（`未着手`・`進行中`・`待ち`・`済み` も受ける）。対の課題は替えずに断る（正本の Jira・GitHub で替え、`roster task refresh <番号>` で写す）。読めない印の付いた対だけ、`--note "<訳>"` を付けて `done` にできる（訳は本文の終わりに足す。対でない課題に `--note` は付けない） | 誰でも |
| `roster task raise <番号>` | 先に始める物として上げる。`--reason <訳>` | HUMAN。session からは、HUMAN がそう言った時だけ、その言葉を `--human "<言葉>"` で写して打つ |
| `roster task lower <番号>` | 上げた印を外す（上げた時の言葉も消えるので、下げた時の言葉は状態の folder の `local-issues-lowered.jsonl` に番号と一緒に残す） | HUMAN（`raise` と同じ） |
| `roster task refresh [番号]` | 結んだ外の課題（Jira・GitHub）を読み、Key・URL・題・状態だけを写す。対の課題も読み直し、対の題と状態を書く（済んだ対は番号を名指した時だけ）。番号を書かなければ、全ての結びと済んでいない対を写し、親が済んで開いた子も挙げる | 誰でも（Codex CLI の囲いの中では断る） |
| `roster task pair <Key> --to <local-N>` | 在るローカルの課題を、共有の課題（`roster key --pair` と同じ形の Key）の対にする（ローカルの課題が先の時。題を外の題に替え、子はそのまま）。動いている課題は、次の続きの【brief】で名簿の課題管理の課題が対の Key に替わる（外へ書く名が無ければ、外へ書く名も対の Key になる。もう在る行は替えない） | TPM 側（Codex CLI の囲いの中では断る） |
| `roster task pair --roster` | 名簿の行の課題管理の課題（Jira・GitHub）に、全て対を作る（在れば番号を出す。今動く共有の課題を対に載せる）。部下の TPM メンバーが打つと自分の班の行だけで、ほかの班の Key は 1 行で出す（その班の TPM メンバーが打つ）。Director と HUMAN の terminal は、全ての行 | TPM 側（同じ） |
| `roster task allow-owners <名…>` | 出してよい GitHub の owner の一覧（外へ出す字を当てずに通す的）を置き換える（残す名を全て打つ）。中で `container exec local-issues.box /local-issues-server allowed-owners set <名…>` を打ち（local-issues の host の口には書く操作が無い）、今の一覧と、足した名・外した名を出す | HUMAN の terminal だけ（Claude Code の外。session からは guard が止め、命令も断る。`local-issues.box` への `container exec` も、役割に依らず guard が止める） |
| `roster task owners` | 出してよい owner の一覧と、最後に変えた時刻・道（`admin-socket` か、起こす時の初めの値 `LOCAL_ISSUES_ALLOWED_OWNERS`）を出す | 誰でも |

- 今動く roster の課題（`t-abcd`）に `part_of` で結んだローカルの課題は、その課題のメンバーを【dismiss】（交代でない物）の後に `roster close <t-…>` で閉じた時に済みにする（`related` で結んだ課題は替えない。交代の【dismiss】では見ない。【dismiss】の前に閉じた時は替えずに、結んだ番号を 1 行で出す）。
- 書いた人は、名簿の Key（roster が起こした session）で残る。名簿の Key が無ければ、AI の CLI の中は `ai`、外（HUMAN の terminal）は `human`（local-78 より前の記録は `ceo`）。
- 打った値（状態・待ち・結びの種類）は、local-issues へ送る前に確かめ、違えば訳を出して止まる。
- どの命令も、出してよい owner の一覧が空の時（どの repo へ出す字も当てる）と、一覧が HUMAN の `roster task allow-owners` でない道で変わった時（local-issues の「最後に変えた時刻」が HUMAN の書けた時刻と合わない socket の変え。書けた時刻は組織の状態の folder の親の `allowed-owners-ceo.json` に残す。名は残さない）に、頭に 1 行を出す（HUMAN が一度書いた後に、DB が作り直されて初めの値の行が現れた時も）。時刻の file は守りではなく確かめの印（session からも書ける）。
- local-issues が応えない時は、直し方を出して止まる（container が止まっていれば `roster ask tpm`。起こすのは DevOps の手）。roster を初めて起こす機械（まだメンバーが居ない）では、`roster setup` が段 8 で作り、止まっていれば起こす（HUMAN が打つ。[運用の「ローカルの課題（local-issues）」](/operations/#ローカルの課題local-issues)。local-27）。setup が作った local-issues は、出してよい owner の一覧が空のまま（一覧は HUMAN が `roster task allow-owners` で入れる）。
- HUMAN の terminal の PATH に `roster` が無い時（`zsh: command not found: roster`）は、[はじめるの「初期化」](/getting-started/#初期化)の 1 行を打つか、roster の本体の folder の `cli/bin/roster` を絶対の道で打つ（例 `~/projects/ai/roster/cli/bin/roster task allow-owners <名…>`）。名だけで打つには `ln -sf <roster の本体の folder>/cli/bin/roster ~/.local/bin/roster` で symlink を張る（`~/.local/bin` が PATH に在る時。[運用](/operations/#移す手順)）。

## 共有の課題の対

roster の中の Key は、全てローカルの課題の番号（`local-N`。t-ga44 から。前の `t-` の Key は、今動いている課題だけに残る）。共有の課題（Jira の課題・GitHub の Issue）1 つに、対のローカルの課題を 1 つ持つ（`cli/src/commands/task.ts` の「対の課題」）。

- **振る**: TPM メンバーが `roster key --pair <Key>` で対の `local-N` を出し、`roster assign <local-N>` で振る。`roster assign` は、名簿の課題管理の課題を対の Jira・GitHub の Key にし（違う `--issue` は断る）、記録・進行中・済みは今どおりそちらへ書く。名簿にもページにも無い Jira・GitHub の Key をそのまま `roster assign` に渡すと断る（今動く共有の課題は、その Key のまま済むまで回す）。
- **正本は Jira・GitHub**: 対の状態は手で替えない（`roster task status` が断る）。外の今（題と状態）は、`roster report end` で課題を閉じた時・TPM メンバーの `roster close`・`roster task refresh` が対に写す（Jira の状態の種類で、GitHub の Issue は closed の時だけ済み。開いた Issue は、済んだ対だけを未着手に戻す）。読めなければ、前の写しが在る時だけ読めない印を付ける（状態は替えない）。Jira の課題が移って Key が替わっていれば、対の Key と、名簿の課題管理の課題を今の Key に替える（外へ書く名は替えない。動いている課題の名で、開いた PR の branch の頭と食い違わないため）。
- **外へ書く名**: git の branch の頭・PR の題・commit の題の頭に書く名（`cli/src/out-name.ts`）。対の課題は対の Jira・GitHub の Key（branch の頭は、Jira は小文字の `abc-12`、GitHub の Issue は `gh-12`）。対の子（対の課題を親に `--parent` で作った課題）は親をたどった対の Key で、branch は `<頭>/sub-<4 字の印>-<段>`（印は roster が作り、local の番号から作らない）。対が無ければ名簿の Key（`local-12`）で、社の repo には書けない（下の「外へ出す字の守り」）。名簿の行に覚え（`externalKey`・`subMark`）、`roster assign` と `roster hello` が `外へ書く名: …（branch は …）` の 1 行で出す。

## 上げる・下げるは HUMAN の手

先にどれを始めるかは道具が決めず、HUMAN が指して上げる（AI-119 の HUMAN の決め）。`roster task raise`・`lower` を session から `--human` 無しで打つと、guard が止め（`timeout`・`sh -c` で包んだ形も）、命令も断る。命令の前で AI の CLI の印（`CLAUDECODE`・`CODEX_THREAD_ID`）や名簿の Key（`ROSTER_KEY`）を替える形は、`--human` が在っても guard が止める（替えると HUMAN の terminal と読み、書いた人を `ceo` と残すため）。`--human` には HUMAN の言葉をそのまま写し、自分の読みを足さない（言葉は課題の上げた印に残る）。

## 外の課題の写し（refresh）

- 読むのは roster で、local-issues は外へつながない。Jira は `acli jira workitem view <Key> --fields summary,status --json`、GitHub は `gh api repos/<owner>/<repo>/issues/<番号>`（GET。PR も同じ道で読める）で読み、Key・URL・題・状態だけを local-issues の `PutExternalRef` に送る。本文とコメントは読まない・写さない。
- 外の課題には書かない（記録・状態の書き込みの道を持たない）。
- 読めない課題（無い Key・認証が無い・外の課題の形でない相手）は `写せない:` の行で出して、ほかを続ける。
- Jira の課題が別の project に移って Key が替わった時は、写しは結んだ Key のまま入れ（URL は今の Key の頁）、移ったことを 1 行で出す。
- Jira の URL は、acli の答えの `self` の site に `/browse/<Key>` を付けて作る。OAuth で入れた acli のように `self` が `api.atlassian.com` の形の時は、頁を作れないので写さない。
- Codex CLI の囲いの中では、Jira の道具（acli）を呼べないので断る（`roster issue view` が囲いの外の写しを読むのと同じ訳）。Claude Code のメンバーか TPM メンバーに頼む。

## 外へ出す字の守り

ローカルの課題の番号と題は、会社の repo・gist へ出さない。`gh pr create` などの外へ出す命令と `roster push` は、出す字を local-issues の `CheckOutbound` に照らし、当たれば止める。MCP の道具と字を外へ送る道具（`SendMessage`・cloud で起こす `Agent` など）の入力も、書く先を読めないので、出してよい owner の一覧に依らず当てる（GitHub に届かないと確かめた道具は名で通す。`SendMessage` は、宛先が手元のサブエージェントの id と写しで分かる時と、サブエージェントから `main`（親）へ送る時だけ通す）。課題管理が GitHub の Issue の project では、roster の命令が Issue へ書く記録も書く前に当てる。メンバーの shell から `claude`・`codex` を起こす命令は guard が止める（起こした CLI に守りが効かないため）。**HUMAN が自分で起こす Claude Code には守りが無い**（hook は roster が起こす claude にだけ付く）。細目は [メンバーのあいだの決まり](/protocol/#守りごとの細目) の「ローカルの課題の字を外へ出す命令」と「local-issues の口へ直に書く命令」。

公開の repo の試験と例には、作り物の番号と名（`local-1`・`EXAMPLE-1`・`example-org/repo#3`）だけを使う。
