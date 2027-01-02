---
title: skill
description: skill セット（--add-dir の先）と、skill ごとの起こす人・メンバー・すること
---

## `--add-dir` の先の skill セット

skill は skill セットに分けてあり、`--add-dir` で足した skill セットの skill だけが使える。

| skill セット | 入るとき | skill |
|---|---|---|
| core | いつも（`roster start` と、メンバーを起こす `roster assign`・`roster audit start` が `--add-dir` で渡す） | `/tpm`・`/director`・`/software-engineer`・`/tech-lead`・`/devops-engineer`・`/staff-engineer`・`/visual-designer`・`/audit`・`audit-evidence`・`figure-fix`・`_shared/protocol.md`・`_shared/audit-charter.md`・`_shared/audit.md`・`_shared/figures.md`・`_shared/figures-time.md` |
| dependabot | 起こす folder の `.claude/roles/config.jsonc` の `skill-sets` に `"dependabot"` と書いたとき（[設定](/configuration/)）。`roster assign` は、設定に書いた skill セットを起こすメンバーにも渡す | `/dependabot-triage`・`dependabot-scan`・`/sustaining-engineer` |

skill セット `<名前>` の skill は `skill-sets/<名前>/.claude/skills/` に置く。skill セットは `skill-sets/` の下に兄弟の folder で置く（入れ子にすると、外側の skill セットを足したセッションが内側の skill セットの folder を触ったときに、内側の skill まで見つかりうるため）。

## agent type の定義（`.claude/agents/`）

skill セットの `.claude/agents/<名>.md` は、subagent（Agent tool と `context: fork` の skill が起こす）の定義。種類ごとの意味（組み込みの種類も）は [agent type](/agents/) の頁にある。core の物は、どのメンバーにも `--add-dir` で渡る。Claude Code は `--add-dir` の先の定義も読み、同じ名なら組み込みの agent type より勝つ（Claude Code の文書には書かれていない）。

| 定義 | 使う所 | model | ツール | `maxTurns` |
|---|---|---|---|---|
| `Explore` | メンバーのコードの探索（読むだけ。組み込みを置き換える） | `haiku` | 書く・外へ出すツールの 9 つを止める | 100 |
| `audit-reader` | skill `audit-evidence` | `opus` | 書く・外へ出すツールの 9 つを止める | 40 |
| `figure-fixer` | skill `figure-fix` | `haiku` | `Read`・`Bash` | 40 |
| `ship-reader` | skill `ship-read` | `haiku`・`effort: low` | `Bash` | 10 |
| `dependabot-scanner` | skill `dependabot-scan` | `haiku`・`effort: low` | `Bash`・`Read` | 付けない |

5 つとも `omitClaudeMd: true` で、CLAUDE.md を読まない。組み込みの `Explore` と同じ欄で、Claude Code の文書に無く、バージョンの中にだけある。

### 読むだけの 2 つ（`Explore`・`audit-reader`）

- `Explore` を Haiku にする訳: 組み込みは親の model を受け継ぐ（Opus より上の model の下では Opus に止める）。メンバーのコードの探索（読むだけ）が Opus で動いていた。探索は軽い仕事なので Haiku で動かす。
- `audit-reader` を Opus にする訳: 監査の証拠の字をそのまま写す仕事なので、`Explore` の Haiku に替えずに今までどおり Opus で動かす。
- 定義し直すと、組み込みのツールの止めは引き継がれない。そこで `disallowedTools` に次の 9 つを書く。
  - `Agent`・`Artifact`・`ArtifactComments`・`ArtifactData`・`ArtifactCheck`・`ExitPlanMode`・`Edit`・`Write`・`NotebookEdit`
  - Claude Code 2.1.332 の Agent tool の説明の `Explore` の行（「All tools except …」）から写した。
  - roster の guard は Artifact を見ないので、ここで止める。
- MCP のツール（課題管理や文書の書き込みなど）は止めない。組み込みの `Explore` と同じで、guard も MCP を見ない。
- バージョンが上がると組み込みの並べが増えうるので、バージョンを上げた時に見直す（`check-skills.mjs` の `READ_ONLY_DENIED`）。

### file を書かない 3 つ（`figure-fixer`・`ship-reader`・`dependabot-scanner`）

3 つとも同じ形で絞る。

- `tools` の欄でツールを絞り、`Write`・`Edit` を渡さない（`check-skills.mjs` の 21 が止める）。
- Bash は、guard が通す命令 1 つだけに絞る。guard は hook の入力の `agent_type` で見分ける。

| 定義 | 何をする | Bash で通す命令 | guard |
|---|---|---|---|
| `figure-fixer` | 図 1 つを描き、写しを見て位置だけを直す（置き場所は線だけ。時系列・時間割・やりとり・状態は傷を返すだけ）。図の JSON は手で書かせない | `roster figure` の命令 | `cli/src/figure/fixer-guard.ts` |
| `ship-reader` | 落ちた CI を読むだけ | `roster watch log`・`--json` で読む `gh pr checks`・`gh pr view`・`gh run list`・`gh run view` | `cli/src/ship/reader-guard.ts` |
| `dependabot-scanner` | Dependabot の PR を読むだけ。設定の file は `Read` で読む | `--json` で読む `gh search prs`・`gh pr checks`・`node` のすぐ後に roster の本体の `cli/src/release-age.ts` の絶対の path を書く形 | `cli/src/dependabot/scanner-guard.ts` |

guard がはっきり止める物:

- `ship-reader`: 流し直し・merge・`roster` の送る命令・待つ形（`--watch`・`gh run watch`）。
- `dependabot-scanner`: PR に書き込む `gh`・`roster`・命令をつなぐ字と `$`・待つ形（`--watch`）。

`dependabot-scanner` の置き場は、dependabot の skill セットの `skill-sets/dependabot/.claude/agents/`。その skill セットを渡した project にだけ渡る。

### `maxTurns`（手数の上限）

subagent の手数（API の呼び出しの数）の上限。得を出すためでなく、暴走（輪から出られずに turn を使い続ける）の止めとして、直近 14 日の最大より上に置く（2026-12-12 AI-76）。

| 定義 | `maxTurns` | 直近 14 日の最大 |
|---|---|---|
| `Explore` | 100 | 65 |
| `figure-fixer` | 40 | 25（直しは 2 回まで） |
| `audit-reader` | 40 | 26 |
| `ship-reader` | 10 | 3 |
| `dependabot-scanner` | 付けない（PR の数で手数が伸びる。AI-76） | — |

上限に当たった時:

- subagent はそこで止まる。Agent tool で起こした時も、fork の skill の agent でも同じ。
- 呼んだメンバーには、途中までの答え（ツールを打っている途中で止まれば無い）と「NOTE: this agent stopped at its N-turn limit before finishing.」の文が返る。
- 上限に当たった回は、メンバーの写しのこの文で数える。
- 止まった後に続きを頼めるかは、手元では試していない。

### 定義の変更が反映される時

- 定義を merge して roster の本体の checkout を pull した後から反映される。
- 動いているメンバーにも、起こし直さずに反映される。Claude Code が `--add-dir` の先の定義の変わりを読み直すため。消す時も同じ。
- 次の 3 つは、動いているメンバーが読み直すまで前のまま動く。
  - **新しく足した種類**（読み直すまで使えない）
  - skill の `agent` を別の種類に替えた時（読み直すまで前の種類で動く）
  - skill の本文を直した時（読み直すまで前の字で fork を動かす）
- 反映されたかは、subagent の写しの `*.meta.json` の `agentType` で見る。

#### 読み直す前に、新しい種類の fork の skill を呼ぶと

Claude Code は知らせずに `general-purpose`（親の model。メンバーなら Opus）で動かし、subagent の guard（`agent_type` で見分ける）も効かない。これは guard（`cli/src/fork-agent-guard.ts`）が止める。

1. subagent の中の shell の命令（Bash・Monitor）の前に見る。
2. subagent の写しの初めの入力の `Base directory for this skill: <folder>` から、呼んだ skill を引く。
3. その skill の `agent` と、hook の入力の `agent_type` が違えば、命令を止める。メンバーへは「agent type がまだ読み込まれていない。少し待って呼び直すか、メンバーを起こし直す」と返させる。止めた事は `guard.jsonl` に残る。

- 初めの命令の前に止まるので、落ちた subagent の費用は 1〜2 回の呼び出しで済む。
- skill の `agent` を別の種類に替えた直後も、同じく止まる（読み直されれば通る）。
- shell の命令を打たずに終わる subagent は止められない。今の fork の skill は、どれも初めに shell の命令を打つ。

### Claude Code のバージョンを上げた時

- `--add-dir` の先の定義がまだ読まれるかを確かめる。文書に無い振る舞いなので、黙って読まれなくなりうる。その時は組み込みの `Explore`（Opus）に戻る。
- subagent の写しの `*.meta.json` の `model` が `claude-haiku-5-5` なら効いている。
- 読むだけの 2 つの `disallowedTools` の 9 つも見直す（上の「読むだけの 2 つ」）。

### 戻す時

`Explore.md` を消す。merge して本体を pull すると、動いているメンバーも組み込みの `Explore` に戻る。

## skill

| skill | 起こす人 | メンバー | すること |
|---|---|---|---|
| `/tpm` | 1 班の形: HUMAN（`roster start` を打つ。claude を起動し、最初のプロンプトとして `/tpm` を送る）。組織の形: Director（`roster assign tpm/<班> --role tpm --cwd <班の folder>`。班ごとに 1 人。[はじめる](/getting-started/#組織を組む)） | TPM（Technical Program Manager） | HUMAN を助け、課題ごとにメンバーを割り当てる |
| `/director` | HUMAN（組織の形。設定の欄 `org` が真の folder を `roster start` が見つけた時に、その folder で claude を起動し、最初のプロンプトとして `/director` を送る） | Director（Director of Engineering） | いくつもの project（班）の TPM メンバーの上に立ち、project にまたがる優先・順・枠と共有の環境の頼みを決め、班の TPM メンバーと共通の DevOps Engineer メンバーを起こす。`/tpm` を読んで従い、食い違う所だけを読み替える |
| `/software-engineer` | TPM（`roster assign <Key> --role software-engineer`）。分けた課題では Tech Lead メンバー（`roster member add <名>`。repo のメンバー） | Software Engineer | 課題 1 つを受け持つ。`roster hello` で依頼書の URL を受け取り、調査・提案・計画・実装・テストを worktree で進め、成果をページ（置き場の HTML）と PR で出す（PR は全てレビューを受け、`roster ship` で merge する）。TPM メンバーが【dismiss】を送るまで、同じ課題の続きを同じメンバーが受ける |
| `/tech-lead` | TPM（`roster assign <Key> --role tech-lead`） | Tech Lead | いくつもの repo に渡る課題 1 つの全体をまとめる。計画（並べられる仕事の組・分けるかの見立て・メンバーの数）と repo の境の取り決めを書き、repo ごとのメンバー（Software Engineer メンバー）を `roster member add` で起こして依頼書を渡し、その計画と PR をレビューし、repo をまたぐ合わせの PR を出す。自分では repo を受け持たない。repo のメンバーとのやりとりは、TPM メンバーを通らず、じかに届く |
| `/devops-engineer` | 1 班の形: TPM。組織の形: Director（共通の DevOps Engineer メンバー）。どちらも `roster assign devops --role devops-engineer` | DevOps Engineer | project の設定に書いた環境のビルド・デプロイ・整備と、ページの置き場（環境 `artifact-shelf`）とメッセージの記録（環境 `pagetray`）と画面のサーバー（環境 `lightboard`）と使用量を見る画面（環境 `heptascope`）を起こして保つこと。共有の環境を変える前に、環境ごとの手続きに従って、TPM メンバーへの相談か HUMAN の承認を取る |
| `/staff-engineer` | 課題のメンバーの `roster ask review`（Staff Engineer メンバーが居なければ、命令が起こす。依頼書は、命令がレビューの頼みから作る。TPM メンバーの `roster assign <課題の Key> --role staff-engineer` は起こし直し） | Staff Engineer | 課題のメンバーが頼んだ計画・提案のページや PR を、書いた者から離れた目で見て、判定（Approved・Concerns・Needs changes・Not assessed）と指摘をレビューのページで、頼んだメンバーへじかに返す（TPM メンバーを通らない）。Staff Engineer メンバーは課題ごとに、課題のメンバーの隣に立つ。見て助言するだけで、直さない・決めない（読むだけの守りが掛かる）。受けるかは課題のメンバーが決める。詳しい進め方は「[運用](/operations/#レビューstaff-engineer-メンバー)」 |
| `/visual-designer` | Director（作品の課題ごとに `roster assign <Key> --role visual-designer`。Director のほかが打つと命令が断る） | Visual Designer | 作品の課題 1 つを受け持つ。Blender の Python で 3D のモデルを作って .glb に書き出し、パワーポイント（.pptx）の基礎デザインをする（.pptx の道具は HUMAN が後で決める）。作品は repo の外の `~/projects/engineering/designs/<Key>/` に置き、写しを結果のページで HUMAN に見せる。code の repo は直さない。素材は自作・CC0・SIL OFL の字と macOS の字だけ（local-33）。Director が `--mcp blender` で許した時だけ、HUMAN が待ち受けを始めた画面の Blender の写しを MCP で対話で直す（運用の「[Blender の MCP](/operations/#blender-の-mcphuman-の画面の-blender)」） |
| `/audit` | HUMAN（`roster audit start` で Auditor を起こし、その居場所で `/audit`・`/audit <件の番号…>` を呼ぶ） | Auditor | メンバーの仕組み（`roster`・skill・決まり・ページの置き場）を証拠で調べ、指摘と勧告を HUMAN へじかに報告する。台帳の出来事の見直し・原因の調べ・追いかけをする。TPM メンバーの回し方も見る。直さない・決めない（監査の規程は `_shared/audit-charter.md`）。詳しい進め方は「[運用](/operations/#監査auditor)」 |
| `audit-evidence` | `/audit`（「調べる」の段で、件ごとに Skill tool で呼ぶ。`user-invocable: false` なので / の一覧に出ない） | Auditor が呼ぶ subagent（`context: fork`・`agent: audit-reader` の subagent。`audit-reader` は Opus で動く読むだけの subagent。[agent type の定義](#agent-type-の定義claudeagents)） | 台帳の件 1 つについて、時系列のページと関わる記録を読み、事実と証拠の在り処と字を返す。原因・勧告・扱いは出さない。Auditor は指摘に使う証拠を自分で開いて確かめる |
| `figure-fix` | 文書の書き手（提案・計画・結果の図（流れ図・時系列・時間割・やりとり・状態・置き場所）の下書きを書いた後に、図ごとに Skill tool で呼ぶ。`user-invocable: false`） | 書き手が呼ぶ subagent（`context: fork`・`agent: figure-fixer`。agent type figure-fixer は Haiku・ツールは Read と Bash・CLAUDE.md を読まない。Bash は guard が `roster figure` の命令だけに絞る） | 図の下書き 1 つを `roster figure draft` で JSON にし、検査を通し、文書の図の写し（`roster figure shot`）を見て位置の欄だけを `roster figure nudge` で 2 回まで直し（流れ図と、置き場所の線だけ。ほかの種類は位置の欄が無いので、傷をそのまま返す）、`roster figure embed` で整えて置く用の file に埋め、`visual_review`・直した所・残った傷・寸法の検査の結果を返す。図の意味（帯・囲み・箱・字・色・線の端・線の順・時刻・長さ）は変えない（embed が下書きと突き合わせる） |
| `ship-read` | `roster ship` か、判定を受けて直す前の `roster watch pr --timeout 0` を打ったメンバー（`roster ship` が 10・11 で、その 1 度の見が 10 で終わった後に Skill tool で呼ぶ。`user-invocable: false`） | メンバーが呼ぶ subagent（`context: fork`・`agent: ship-reader`。agent type ship-reader は Haiku・ツールは Bash だけ・CLAUDE.md を読まない。Bash は guard が読む命令だけに絞る） | `roster watch log` で落ちた job の step と log の終わりを読み、job ごとに落ちた所・step・誤りの行・見立て（揺れらしい・取り消し・本当の落ち・分からない）を決まった形で返す。長い log をメンバーの会話に入れない。流し直すか直すかはメンバーが決める |
| `/dependabot-triage` | HUMAN が言ったとき、TPM | TPM | Dependabot の PR を集め、依存の version の公開から 72 時間を判定し、対象の PR ごとに Sustaining Engineer メンバーを起こす。merge（`roster ship`）と居場所を閉じるのも TPM メンバー。`dry-run` で表だけ、`max=<n>` で同時に動かす Sustaining Engineer メンバーの数 |
| `dependabot-scan` | `/dependabot-triage`（Skill tool で呼ぶ。`user-invocable: false` なので / の一覧に出ない） | TPM が呼ぶ subagent（`context: fork`・`agent: dependabot-scanner`。agent type dependabot-scanner は Haiku・ツールは Bash と Read・CLAUDE.md を読まない。Bash は guard が読む命令だけに絞る） | Dependabot の PR を集め、公開からの時間と CI を判定して、表を 1 つ返す。誰も起こさず、知らせも送らない。PR ごとの命令の出力が TPM メンバーの会話に残らない |
| `/sustaining-engineer` | TPM（`roster assign "<repo>#<PR>" --role sustaining-engineer`） | Sustaining Engineer | PR 1 本を受け持つ。72 時間の確かめ・直し・CI を緑に・軽いレビュー（`roster ask review --light`）・TPM メンバーに merge を頼む |
