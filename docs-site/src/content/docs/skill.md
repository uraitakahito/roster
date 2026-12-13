---
title: skill
description: skill セット（--add-dir の先）と、skill ごとの起こす人・メンバー・すること
---

## `--add-dir` の先の skill セット

skill は skill セットに分けてあり、`--add-dir` で足した skill セットの skill だけが使える。

| skill セット | 入るとき | skill |
|---|---|---|
| core | いつも（`roster start` と、メンバーを起こす `roster assign`・`roster audit start` が `--add-dir` で渡す） | `/tpm`・`/software-engineer`・`/tech-lead`・`/devops-engineer`・`/staff-engineer`・`/audit`・`audit-evidence`・`figure-fix`・`_shared/protocol.md`・`_shared/audit-charter.md`・`_shared/audit.md`・`_shared/figures.md` |
| dependabot | 起こす folder の `.claude/roles/config.jsonc` の `skill-sets` に `"dependabot"` と書いたとき（[設定](/configuration/)）。`roster assign` は、設定に書いた skill セットを起こすメンバーにも渡す | `/dependabot-triage`・`dependabot-scan`・`/sustaining-engineer` |

skill セット `<名前>` の skill は `skill-sets/<名前>/.claude/skills/` に置く。skill セットは `skill-sets/` の下に兄弟の folder で置く（入れ子にすると、外側の skill セットを足したセッションが内側の skill セットの folder を触ったときに、内側の skill まで見つかりうるため）。

## agent type の定義（`.claude/agents/`）

skill セットの `.claude/agents/<名>.md` は、subagent（Agent tool と `context: fork` の skill が起こす）の定義。種類ごとの意味（組み込みの種類も）は [agent type](/agents/) の頁にある。core の物は、どのメンバーにも `--add-dir` で渡る。Claude Code は `--add-dir` の先の定義も読み、同じ名なら組み込みの agent type より勝つ（Claude Code の文書には書かれていない。2.1.332 の中と手元の試しで確かめた。2026-11-28 t-cjj4）。

| 定義 | model | 何のため |
|---|---|---|
| `Explore` | `haiku` | 組み込みの `Explore` を置き換える。組み込みは親の model を受け継ぎ（Opus より上の model の下では Opus に止める）、メンバーの読むだけの探しが Opus で動いていた（7 日で $98.96）。探しは軽い仕事なので Haiku で動かす（入れる前に、記録の頼み 10 本を Opus と Haiku で比べた） |
| `audit-reader` | `opus` | `audit-evidence` だけが使う、読むだけの subagent。監査の証拠の字をそのまま写す仕事を、`Explore` の Haiku に替えずに今までどおり Opus で動かす |

- 定義し直すと、組み込みの道具の止めは引き継がれない。読むだけの 2 つは、Claude Code 2.1.332 の Agent tool の説明の `Explore` の行（「All tools except …」）から写した 9 つ（`Agent`・`Artifact`・`ArtifactComments`・`ArtifactData`・`ArtifactCheck`・`ExitPlanMode`・`Edit`・`Write`・`NotebookEdit`）を `disallowedTools` に書く。roster の guard は Artifact を見ないので、ここで止める。MCP の道具（課題管理や文書の書き込みなど）は止めていない（組み込みの `Explore` と同じ。guard も MCP を見ない）。版が上がると組み込みの並べが増えうるので、版上げの時に見直す（`check-skills.mjs` の `READ_ONLY_DENIED`）。
- `figure-fixer`（skill `figure-fix` が使う。Haiku）は、`tools: Read, Bash` で道具を絞り、`omitClaudeMd: true` で CLAUDE.md を読まない。図の JSON を手で書かせないため、Write・Edit を渡さず（`check-skills.mjs` の 21 が止める）、Bash は guard が `roster figure` の命令 1 つだけに絞る（hook の入力の `agent_type` で見分ける）。
- `ship-reader`（skill `ship-read` が使う。Haiku・`effort: low`）は、`tools: Bash` だけで、`omitClaudeMd: true`。落ちた CI を読むだけなので Write・Edit を渡さず（`check-skills.mjs` の 21 が止める）、Bash は guard が読む命令（`roster watch log`・`--json` で読む `gh pr checks`・`gh pr view`・`gh run list`・`gh run view`）の 1 つだけに絞る。流し直し・merge・`roster` の送る命令・待つ形（`--watch`・`gh run watch`）は止める（hook の入力の `agent_type` で見分ける。`cli/src/ship/reader-guard.ts`）。
- `dependabot-scanner`（skill `dependabot-scan` が使う。Haiku・`effort: low`。置き場は dependabot の skill セットの `skill-sets/dependabot/.claude/agents/` で、その skill セットを渡した project にだけ渡る）は、`tools: Bash, Read` で、`omitClaudeMd: true`。Dependabot の PR を読むだけなので Write・Edit を渡さず（`check-skills.mjs` の 21 が止める）、設定の file は Read で読み、Bash は guard が読む命令（`--json` で読む `gh search prs`・`gh pr checks` と、`node` のすぐ後に roster の本体の `cli/src/release-age.ts` の絶対の path を書く形）の 1 つだけに絞る。PR に書き込む `gh`・`roster`・命令をつなぐ字と `$`・待つ形（`--watch`）は止める（`cli/src/dependabot/scanner-guard.ts`）。PR の数で手数が伸びるので `maxTurns` は付けない（AI-76）。
- `omitClaudeMd: true` は、組み込みの `Explore` と同じく CLAUDE.md を読ませない欄（文書に無く、版の中にだけある）。
- `maxTurns` は、subagent の手数（API の呼び出しの数）の上限。得を出すためでなく暴走の止め（輪から出られずに turn を使い続ける）として、直近 14 日の最大より上に置く: `Explore` 100（最大 65）・`figure-fixer` 40（最大 25。直しは 2 回まで）・`audit-reader` 40（最大 26）・`ship-reader` 10（最大 3）（2026-12-12 AI-76）。上限に当たると、subagent はそこで止まり、呼んだメンバーには、途中までの答え（道具を打っている途中で止まれば無い）と「NOTE: this agent stopped at its N-turn limit before finishing.」の文が返る（Agent tool で起こした時も、fork の skill の agent でも。Claude Code 2.1.346 の手元の試しで確かめた。試しでは道具の途中で止まり、答えは無く「It was still calling tools and had produced no report.」が続いた）。止まった後に続きを頼めるかは、手元では試していない。上限に当たった回は、メンバーの写しのこの文で数える。
- 効くのは、定義を merge して roster の本体の checkout を pull した後から。動いているメンバーも、Claude Code が `--add-dir` の先の定義の変わりを読み直すので、起こし直さずに効く（2026-11-28 t-cjj4。pull の直後に、動いているメンバーの `Explore` が `claude-haiku-5-5` で動いた。台帳 #435）。消す時も同じ。ただし**新しく足した種類**は、動いているメンバーが読み直すまで効かない（2026-12-05 t-pb7b。`ship-reader` を足して pull した後、このメンバーでは 20 分ほど Agent tool が「Agent type 'ship-reader' not found」と断った）。その間に、その種類を `agent` に書いた fork の skill を呼ぶと、Claude Code は知らせずに `general-purpose`（親の model。メンバーなら Opus）で動かし、subagent の guard（`agent_type` で見分ける）も効かない（台帳 #956）。これは guard が止める（`cli/src/fork-agent-guard.ts`）: subagent の中の shell の命令（Bash・Monitor）の前に、subagent の写しの初めの入力の `Base directory for this skill: <folder>` から呼んだ skill を引き、その `agent` と hook の入力の `agent_type` が違えば、命令を止めて「agent type がまだ読み込まれていない。少し待って呼び直すか、メンバーを起こし直す」とメンバーへ返させる（止めた事は `guard.jsonl` に残る）。止まるのは初めの命令の前なので、落ちた subagent の費用は 1〜2 回の呼び出しで済む。shell の命令を打たずに終わる subagent は止められない（今の fork の skill は、どれも初めに shell の命令を打つ）。skill の `agent` を別の種類に替えた直後も、メンバーが読み直すまでは前の種類で動くので、同じく止まる（読み直されれば通る）。効いたかは、subagent の写しの `*.meta.json` の `agentType` で見る。skill の本文を直した時も、動いているメンバーは読み直すまで前の字で fork を動かす（同じ日。直した ship-read を merge して pull した後も、このメンバーの fork には前の本文が渡った）。
- Claude Code の版を上げた時は、`--add-dir` の先の定義がまだ読まれるかを確かめる（文書に無い振る舞いなので、黙って読まれなくなりうる。その時は組み込みの `Explore`（Opus）に戻る）。subagent の写しの `*.meta.json` の `model` が `claude-haiku-5-5` なら効いている。
- 戻す時は `Explore.md` を消す（merge して本体を pull すると、動いているメンバーも組み込みの `Explore` に戻る）。

## skill

| skill | 起こす人 | メンバー | すること |
|---|---|---|---|
| `/tpm` | Product Manager（`roster start` を打つ。`/tpm` は、それが起こす claude の最初の入力） | TPM | Product Manager を助け、課題ごとにメンバーを割り当てる |
| `/software-engineer` | TPM（`roster assign <Key> --role software-engineer`）。分けた課題では Tech Lead メンバー（`roster member add <名>`。repo のメンバー） | Software Engineer | 課題 1 つを受け持つ。`roster hello` で依頼書の URL を受け取り、調査・提案・計画・実装・テストを worktree で進め、成果をページ（置き場の HTML）と PR で出す（PR はみなレビューを受け、`roster ship` で merge する）。TPM メンバーが【dismiss】を送るまで、同じ課題の続きを同じメンバーが受ける |
| `/tech-lead` | TPM（`roster assign <Key> --role tech-lead`） | Tech Lead | いくつもの repo に渡る課題 1 つの全体をまとめる。計画（並べられる仕事の組・分けるかの見立て・メンバーの数）と repo の境の取り決めを書き、repo ごとのメンバー（Software Engineer メンバー）を `roster member add` で起こして依頼書を渡し、その計画と PR をレビューし、repo をまたぐ合わせの PR を出す。自分では repo を受け持たない。repo のメンバーとのやりとりは、TPM メンバーを通らず、じかに届く |
| `/devops-engineer` | TPM（`roster assign devops --role devops-engineer`） | DevOps Engineer | project の設定に書いた環境のビルド・デプロイ・整備と、ページの置き場（環境 `artifact-shelf`）とメッセージの記録（環境 `pagetray`）と画面のサーバー（環境 `callboard`）と使用量を見る画面（環境 `hexascope`）を起こして保つこと。共有の環境を変える前に、環境ごとの手続きに従って、TPM メンバーへの相談か Product Manager の承認を取る |
| `/staff-engineer` | 課題のメンバーの `roster ask review`（Staff Engineer メンバーが居なければ、命令が起こす。依頼書は、命令がレビューの頼みから作る。TPM メンバーの `roster assign <課題の Key> --role staff-engineer` は起こし直し） | Staff Engineer | 課題のメンバーが頼んだ計画・提案のページや PR を、書いた者から離れた目で見て、判定（よい・気になる所あり・直すべき・見られなかった）と指摘をレビューのページで、頼んだメンバーへじかに返す（TPM メンバーを通らない）。Staff Engineer メンバーは課題ごとに、課題のメンバーの隣に立つ。見て助言するだけで、直さない・決めない（読むだけの守りが掛かる）。受けるかは課題のメンバーが決める。運びは [運用](/operations/#レビューstaff-engineer-メンバー) |
| `/audit` | Product Manager（`roster audit start` で Auditor を起こし、その居場所で `/audit`・`/audit <件の番号…>` を呼ぶ） | Auditor | メンバーの仕組み（`roster`・skill・決まり・ページの置き場）を証拠で調べ、指摘と勧告を Product Manager へじかに報告する。台帳の出来事の見直し・原因の調べ・追いかけをする。TPM メンバーの回し方も見る。直さない・決めない（監査の規程は `_shared/audit-charter.md`）。運びは [運用](/operations/#監査auditor) |
| `audit-evidence` | `/audit`（「調べる」の段で、件ごとに Skill tool で呼ぶ。`user-invocable: false` なので / の一覧に出ない） | Auditor の居場所の助手（`context: fork`・`agent: audit-reader` の subagent。`audit-reader` は Opus で動く読むだけの subagent。[agent type の定義](#agent-type-の定義claudeagents)） | 台帳の件 1 つについて、時系列のページと関わる記録を読み、事実と証拠の在り処と字を返す。原因・勧告・扱いは出さない。Auditor は指摘に使う証拠を自分で開いて確かめる |
| `figure-fix` | 文書の書き手（提案・計画・結果の「流れ」「前と後」の図の下書きを書いた後に、図ごとに Skill tool で呼ぶ。`user-invocable: false`） | 書き手の居場所の助手（`context: fork`・`agent: figure-fixer`。agent type figure-fixer は Haiku・道具は Read と Bash・CLAUDE.md を読まない。Bash は guard が `roster figure` の命令だけに絞る） | 図の下書き 1 つを `roster figure draft` で JSON にし、検査を通し、文書の図の写し（`roster figure shot`）を見て位置の欄だけを `roster figure nudge` で 2 回まで直し、`roster figure embed` で整えて置く用の file に埋め、`visual_review`・直した所・残った傷・寸法の検査の結果を返す。図の意味（帯・箱・字・色・線の端）は変えない（embed が下書きと突き合わせる） |
| `ship-read` | `roster ship` か、判定を受けて直す前の `roster watch pr --timeout 0` を打ったメンバー（`roster ship` が 10・11 で、その 1 度の見が 10 で終わった後に Skill tool で呼ぶ。`user-invocable: false`） | メンバーの居場所の助手（`context: fork`・`agent: ship-reader`。agent type ship-reader は Haiku・道具は Bash だけ・CLAUDE.md を読まない。Bash は guard が読む命令だけに絞る） | `roster watch log` で落ちた job の step と log の終わりを読み、job ごとに落ちた所・step・誤りの行・見立て（揺れらしい・取り消し・本当の落ち・分からない）を決まった形で返す。長い log をメンバーの会話に入れない。流し直すか直すかはメンバーが決める |
| `/dependabot-triage` | Product Manager が言ったとき、TPM | TPM | Dependabot の PR を集め、依存の version の公開から 72 時間を判定し、対象の PR ごとに Sustaining Engineer メンバーを起こす。merge（`roster ship`）と居場所を閉じるのも TPM メンバー。`dry-run` で表だけ、`max=<n>` で同時に動かす Sustaining Engineer メンバーの数 |
| `dependabot-scan` | `/dependabot-triage`（Skill tool で呼ぶ。`user-invocable: false` なので / の一覧に出ない） | TPM の居場所の助手（`context: fork`・`agent: dependabot-scanner`。agent type dependabot-scanner は Haiku・道具は Bash と Read・CLAUDE.md を読まない。Bash は guard が読む命令だけに絞る） | Dependabot の PR を集め、公開からの時間と CI を判定して、表を 1 つ返す。誰も起こさず、知らせも送らない。PR ごとの命令の出力が TPM メンバーの会話に残らない |
| `/sustaining-engineer` | TPM（`roster assign "<repo>#<PR>" --role sustaining-engineer`） | Sustaining Engineer | PR 1 本を受け持つ。72 時間の確かめ・直し・CI を緑に・軽いレビュー（`roster ask review --light`）・TPM メンバーに merge を頼む |
