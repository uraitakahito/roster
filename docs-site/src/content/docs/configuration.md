---
title: 設定
description: 使う側の project に置く .claude/roles/config.jsonc（課題管理・連携・インフラの環境・メンバーの既定・セッションの台帳。直下の folder の設定も合わせる）、model などの既定を人ごとに決める環境変数、ページの置き場の環境変数、Dependabot の skill の設定
---

## `.claude/roles/config.jsonc`（任意）

`roster start` を打つ project の folder に置くと（組織の形では、組織の folder と班の folder のそれぞれ。Director と HUMAN の terminal の命令は組織の設定を、班の TPM（Technical Program Manager）メンバーとそのメンバーは名簿の行の班の設定を読む。[運用の「組織と班」](/operations/#組織と班)）、道具の選び方・追加の skill セット・起こすメンバーの既定を替えられる。`roster` の命令が読む。project の直下の folder にも設定があれば、集めて 1 つに合わせる（下の「[直下の folder の設定](#直下の-folder-の設定)」）。JSONC（`//`・`/* */` のコメントと、`}`・`]` の前の末尾のカンマを許す JSON）で書く。

古い名前の `.claude/roles/config.json` があると、`roster` の命令はそれを読まずに止まる。`config.jsonc` が無ければ名前を替える `mv` を出す（中身はそのまま JSONC として読めるので、名前を替えるだけで移せる）。両方あれば、`config.json` を消すよう言う（要る中身は先に `config.jsonc` へ移す）。

| 欄 | 中身 | 無いとき |
|---|---|---|
| `tracker` | 課題管理の道具。`jira`（acli）・`github`（その folder の repo の Issue。gh）・`none` | `none`（課題に記録を書かない） |
| `transport` | 連携の道具（メンバーの居場所を作り、題と状態を見せる。メッセージは運ばない）。`herdr`（herdr-core の `hc` で居場所を作り、Herdr.app の窓があれば題と待ちを出す）（`file` は試験用）。新しいメンバーを起こす時の道具。前のバージョンの `cmux` は外した（書いてあれば、設定の誤りで止まる。行を消すか `herdr` にする）。名簿に前のバージョンの宛先（`workspace:` で始まる物）が残っていれば、そのメンバーは「居ない」と読む | `herdr` |
| `messages` | メンバーどうしのメッセージを配る道。書けるのは `nats`（NATS JetStream）だけで、書いても書かなくても同じ（下の「[メッセージを配る道](#メッセージを配る道)」）。前のバージョンの `cmux` は誤りで止まる | `nats`（いつも NATS で配る） |
| `infra` | インフラの環境の宣言。環境の名前（英小文字・数字・`-`）ごとに `guard`（手続き）と `match`（その環境に触る命令の語の並びの配列。語の末尾の `*` は前方一致）。任意で `start`（host を起こし直した後に `roster setup` が起こす container の名の配列。書いた順に起こす。起こすのは、`container start <名>` が guard でその環境に当たる名だけ。当て方は guard と同じで、`container start <名>` の項・前方一致の項（`container start app*`）のほか、`--name <名>` の項でも当たる（guard は名を宣言した container を、どの動詞でも守る）。当たらない名は、`roster setup` が行に注を出して起こさない。`roster start` は、この欄の物が止まっていれば、Director（組織が無ければ TPM メンバー）を起こす前に知らせる（[運用の「止まった時」](/operations/#止まった時pc-の再起動の後など)））、`healthz`（`start` の物を起こした後に確かめる URL。`http://127.0.0.1:<port>` か `http://localhost:<port>` に、path・`?`・`#` を続けた物。port は 1〜65535。`start` と一緒にだけ）、`healthzSeconds`（その環境の物を起こした後に、`healthz` が 200 を返すまで待つ秒数。1〜600 の整数。書かない時・何も起こしていない時・`--check` は、1 秒おきに 10 回まで見直す。`healthz` と一緒にだけ）、`ready`（`{ "<start の名>": { "port": <port>, "path": "/…", "seconds": <秒> } }`。書いた物が受け付けるまで、`start` で後ろの物を起こさない。`port` は container の中の port（host に出していなくてよい）。`path` を書けば GET が 200 を返すか、書かなければつながるか（TCP）を見る。`seconds` は待つ上限で、1〜600 の整数、既定 60。`start` の最後の物には書けない（後ろが無い。`healthz` で見る）。`start` と一緒にだけ）、`version`（`{ "container": "<start の名>", "docs": "<バージョンを上げる頁の https の URL>", "repo": "<owner/repo。任意>" }`。`repo` は、バージョンの tag を読む GitHub の repo（git の repo でない組織の設定に書く。`roster infra adopt` が元の repo を書く）。`roster setup` は、同じ環境の `version` を宣言した repo の clone（本体の checkout）が在ればその folder の tag を読み（組織の `version` が先に効いても、その folder を補う）、clone が無いか tag を読めなければ、この欄の GitHub の repo の tag を `git ls-remote` で読む（公開の repo なら認証は要らない。15 秒で打ち切る）。どちらも読めなければバージョンの注を出さない。`roster setup` が、その container のバージョンと、宣言した repo の本体の `vX.Y.Z` の tag の最も新しい物を比べ、古ければ注を出す。`start` の名が 1 つで、1 行を出さない時（写してよい env の名の一覧に無い名・秘密らしい値・写さない欄など）に当たらなければ、注に代えて、今の container の値を写した、バージョンを上げる 1 行（`roster setup --check` の「バージョンを上げる手順」）を出す。`start` と一緒にだけ）。[運用の段 9](/operations/#設定が宣言した-container段-9) | 宣言なし（guard は環境を見ない） |
| `mcp` | メンバーに渡す MCP の server。名（英小文字・数字・`-`）ごとに、http の server は `url`・`headersHelper`、stdio の server は `command`・`env`。どちらにも `deny`・`protect`・`doc`・`optIn`・`roles`（下の「[メンバーに渡す MCP の server](#メンバーに渡す-mcp-の-servermcp)」） | 渡さない |
| `skill-sets` | core のほかに加える、追加の skill セットの名前の配列 | core だけ |
| `folders` | 設定を集める folder（project の folder からの path）の配列。書くと、直下を探さずに書いた folder だけを集める。`[]` なら集めない | 直下の folder のうち、設定がある物を全部集める |
| `on-doc-mismatch` | 文書やコメントの食い違いを見つけた時に、メンバーが直すか。`fix`（直して PR を出し、merge して【doc-fix】で知らせる）・`report`（直さず、成果のページの「見つけた食い違い」に挙げる。`roster report doc-fix` は断り、台帳に書く）。repo ごとに決まる（下の「[直下の folder の設定](#直下の-folder-の設定)」の合わせ方）。メンバーの `roster hello` の「文書の食い違い」の行と、レビューの依頼書に出る | `report` |
| `org` | 組織の印（`true`・`false`）。`true` の project で `roster start` を打つと、TPM メンバーでなく Director（役 `director`。名簿の Key `director`。skill `/director`。TPM メンバーの skill `/tpm` を読んで従い、食い違う所だけを読み替える）が起きる。居場所の題の尻が `Director of Engineering` になる。前の欄 `title` は t-wr54 で外した（書いてあると止まるので、`title: "director"` は `org: true` に書き替え、ほかは消す）。メッセージの差出人の名は替わらず、打てる者の判じにも使わない。効くのは次の `roster start` から | 無し |
| `director` | 上司の Director の組織の project の folder の名（`"director": "engineering"` など。英数字・`.`・`_`・`-`）。書いた project は、その組織の班になる: その folder で `roster start` を打つと組織で Director が起き（組織の見つけ方。[運用](/operations/#組織と班)）、Director が `roster assign tpm/<班> --role tpm --cwd <この folder>` でこの班の TPM メンバーを起こせるのは、この欄が組織を名指す時だけ（t-wr54）。`roster hello` の設定の行に「上司の Director: …」と出す。組織の Director の `roster hello`・`roster roles` の「部下の班: …」の行に、この folder の名が並ぶ（組織の隣の folder の時だけ） | 無し |
| `push` | `roster push` が push の前に流す確かめの一覧（`checks`）。repo の設定に書き、push する commit の物を読む（下の「[push の前の確かめ](#push-の前の確かめpush)」） | `roster push` は断る（`--no-checks "<訳>"` を付けた時だけ確かめ無しで push） |
| `castlist` | セッションの台帳（castlist）の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`）。project の folder の設定だけが効く（下の「[セッションの台帳（castlist）](#セッションの台帳castlist任意)」） | castlist に何も送らない |
| `castlist-frame` | castlist が frame（`GET /api/frames/usage`。castlist 5.1.0 から）に足す設定。`glossary-url`・`links`・`agent-docs-url`。roster が castlist を作る 1 行に `-e` で渡す。project の folder の設定だけが効く（下の「[castlist の frame に足す設定](#castlist-の-frame-に足す設定castlist-frame任意)」） | `-e` を付けない（castlist は、用語集の link・値からの link・agent type の解説を frame に書かない） |
| `four-keys` | 開発の Four Keys（four-keys）の URL と、起こし直しを送る環境の名（`{ "url": …, "envs": [ … ] }`）。project の folder の設定だけが効く（下の「[開発の Four Keys（four-keys）](#開発の-four-keysfour-keys任意)」） | 起こし直しを送らない |
| `board` | 画面のサーバー（`roster setup` が作る lightboard）を作る 1 行に渡す値。`exchanges-since`・`actions-stopwatch-url`・`sign-model-file`・`skins-dir`（`four-keys-url` と `github-mark-dir` は古い欄で、受けるが渡さない）。project の folder の設定だけが効く（下の「[画面のサーバーに渡す値](#画面のサーバーに渡す値board任意)」） | 返事の先を付け始めた時刻は作る時刻・任意の聞く先は渡さない |
| `software-engineer`・`tech-lead`・`devops-engineer`・`staff-engineer`・`visual-designer`・`auditor`・`managing-editor` | 起こすメンバーの `model`・`effort`・`permissionMode`・`compactWindow`（自動の圧縮の窓。200000 以上の整数を、字か数で書く。下の「[model などの既定の環境変数](#model-などの既定の環境変数任意)」）。メンバーを動かす CLI の `cli`（`claude` か `codex`）と、Codex の時だけ読む `codexModel`・`codexEffort`（下の「[メンバーを動かす CLI](#メンバーを動かす-clicli任意)」） | [環境変数](#model-などの既定の環境変数任意)、それも無ければ既定（Software Engineer メンバーと Tech Lead メンバーは Opus 5.5・medium、DevOps Engineer メンバーは Opus 5.5・low、Staff Engineer メンバーは Opus 5.5・high、Visual Designer メンバーは Opus 5.5・medium、Auditor は Fable 5.2・high、Managing Editor は Opus 5.5・medium、どれも `bypassPermissions`。`compactWindow` はどのメンバーも空で、窓を渡さない） |

```jsonc
{
  // 課題の記録は、この folder の repo の GitHub の Issue に書く
  "tracker": "github",
  "transport": "herdr",
  "infra": {
    "apple-container": {
      "guard": "free",
      "match": ["container "],
    },
    /* staging はほかのチームも使うので、
       HUMAN の承認が要る */
    "aws-staging": {
      "guard": "human",
      "match": ["aws ", "ssh staging"],
    },
  },
  "skill-sets": ["dependabot"],
  // 文書の食い違いは、見つけたメンバーが直す（書かなければ挙げるだけ）
  "on-doc-mismatch": "fix",
  "software-engineer": {
    "model": "claude-opus-5-5",
    "effort": "high",
    "permissionMode": "bypassPermissions",
    // 自動の圧縮の窓（書かなければ Claude Code の既定の窓）
    "compactWindow": "200000",
  },
  "devops-engineer": {
    "model": "claude-opus-5-5",
    "effort": "low",
    "permissionMode": "bypassPermissions",
  },
  "staff-engineer": {
    "model": "claude-opus-5-5",
    "effort": "high",
    "permissionMode": "bypassPermissions",
  },
  "auditor": {
    "model": "claude-fable-5-2",
    "effort": "high",
    "permissionMode": "bypassPermissions",
  },
}
```

### 直下の folder の設定

いくつもの repo を置いた上の folder で TPM メンバーを起こし、1 つの課題で下の repo をまたいで触るときのための決まり。`roster` の命令は、project の folder の設定に加えて、その**直下の folder** の `.claude/roles/config.jsonc` を集め、1 つに合わせて使う。TPM メンバーも、起こしたメンバーも、guard も、合わせた設定を使う。ただし、直下の folder の `infra`（共有の環境の守りの宣言）は読まない（local-13 の段 5。下の表）。守りの宣言の正は[組織の守り](#組織の守り)で、clone を消しても守りは変わらない。

```text
ai/                               ← ここで roster start（設定は任意）
├── roster/.claude/roles/config.jsonc     { "tracker": "jira", "infra": { "pagetray": … } }  ← infra は読まない（下の表）
├── web/.claude/roles/config.jsonc        { "tracker": "github", "skill-sets": ["dependabot"] }
└── notes/                                （設定が無い folder は集めない）
```

組織の形で `ai` が班（設定の欄 `director` が組織を名指す）なら、`ai` で `roster start` を打つと、組織の folder で Director が起きる（`ai` の合わせた設定は、Director が起こした班の TPM メンバーとそのメンバーが読む）。

集めるのは直下の 1 段だけで、名前の順に読む。`.` で始まる folder と `node_modules` は見ない。project の folder の設定に `folders` を書くと、探さずに書いた folder だけを集める（深い folder も、`../authzdesk` のように project の folder の外の folder も書ける）。直下の folder の設定に書いた `folders` は読まない。直下に設定のある folder が無ければ、project の folder の設定だけが効く。

`folders` に書いた folder に設定（`.claude/roles/config.jsonc`）がまだ無い時は、止めずに「宣言なし」として読み飛ばす（設定を入れる前に書いても、全てのメンバーの guard を止めない。t-3sew・監査 3 の R17）。読み飛ばした folder は、`roster hello`（TPM メンバーとメンバー）・`roster start`・`roster infra list` の頭の警告と、状態の folder の `guard.jsonl` の 1 行（初めて見た時だけ。`kind: "folder-skipped"`）に出る。次の時は、今までどおり止まる（どの命令も、guard も「guard が命令を見られません」で止める）:

- project の folder 自身の設定が壊れている（JSONC の誤り・欄の値の誤り・`folders` が配列でない）。
- `folders` に書いた folder の設定が、在って壊れている。古い名前の `config.json` だけがある。

前に設定を読めた folder の設定が消えた時（その repo の checkout で別の branch に替えた・clone を消した など）も、ふつうは止めずに読み飛ばし、同じ警告を出す（local-13 の段 5 まで、いつも止めていた。直下の folder の `infra` を守りに読まなくなったので、消えても `infra` の守りは外れない）。止めるのは、その folder の設定が宣言していた `mcp` の守り（`deny`・`protect`）のうち、今の合わせた設定（組織の守り・project の folder 自身・ほかの folder）に無い項がある時だけ（どの命令も、guard も「guard が命令を見られません」で止める）。`mcp` の渡す server とその守りは今までどおり直下の folder から読むので、組織に取り込んでいない分が黙って外れないため。設定を戻すか、`roster infra adopt --mcp <名> --from <folder>` で組織の設定に取り込んでから `folders` から外す。読めた folder とその `mcp` の守りの控えは、状態の folder の `config-folders/<班>.jsonc`（名は project の folder からの整えた path で持つので、`web`・`./web`・`web/` は同じ）。控えが読めない・形が違う・書けない時は止めず、無い時と同じに扱って書き直す。

| 欄 | 合わせ方 |
|---|---|
| `tracker` | 道具ごとに、宣言した設定を覚える（`none` は足さない）。記録を書く先は、課題の Key の形で選ぶ（下の「[課題の Key](#課題の-key)」）。`gh-12` の記録は、`github` を宣言した folder の repo の Issue に書く（`gh` をその folder で打つ）。`github` を宣言した設定が 2 つ以上あると、`gh-` の Key がどの repo の Issue かが決まらないので止まる（`folders` で 1 つに絞る）。守りでないので、直下の folder からも読む。`jira` を宣言した repo（roster・artifact-shelf・message-records）を全て `folders` から外す班は、project の folder 自身の設定に `"tracker": "jira"` を足す（`folders` を書いて課題管理を宣言した設定が 1 つも無いと、TPM メンバーの `roster hello` に ⚠ の 1 行が出る） |
| `infra` | **直下の folder の値は読まない**（local-13 の段 5）。守りの宣言の正は組織の設定（1 班の形なら project の folder 自身の設定）で、読むのは下の「[組織の守り](#組織の守り)」の層と project の folder 自身の設定だけ。repo の宣言は、`roster infra diff` が組織と比べ、持ち主の DevOps Engineer メンバーが `roster infra adopt` で取り込む。合わせ方は、環境の名前ごとに、同じ名前があれば `match` は足し、`guard` は厳しい方（厳しい順に human-only・ceo・tpm・free）にする。`start` は読んだ順に足して重ねを除き、`healthz`（`healthzSeconds` と組で）と `version` は先に書いた物、`ready` は名ごとに先に書いた物を使う（合わせた後に `start` の最後になった名と、roster の段かほかの環境が先に起こす名の `ready` は使わない）。`version` の tag は `version.repo` の GitHub の repo から読む。どこで打った命令にも効く。`roster infra list` と guard が止めた文に、宣言した設定が出る |
| `mcp` | 名ごとに合わせる。同じ名は `deny` を足し（止める方へ寄せる）、`url`・`headersHelper`・`command`・`env`・`optIn`・`roles` のどれかが違えば止まる。`headersHelper`・`command`・`doc` は、宣言した設定の repo の root からの path なので、別の repo の同じ path は違う file になる。メンバーに渡す server は、今までどおり直下の folder からも読む（glossary の server は `headersHelper` が glossary の repo の中にあるので、渡す班は glossary の clone を残す）。同じ名の `deny`・`protect` も足して読み、組織の設定の守りだけの項と足し合わせる |
| `skill-sets` | 全部を足す（project の folder が先、次に直下の folder を名前の順。重なりは除く）。TPM メンバー（`roster start`）にも、起こすメンバーにも効く |
| `software-engineer`・`tech-lead`・`devops-engineer`・`staff-engineer`・`visual-designer`・`auditor`・`managing-editor` | 合わせない。**メンバーを起こす folder**（`roster assign --cwd`）の設定 > project の folder の設定 の順に、欄ごとに先に値がある物を使う。Auditor と Managing Editor は project の folder で起きるので、project の folder の設定だけ。`--cwd` の folder が別の project でも、効くのはこの欄だけで、ページ・台帳・記録は起こした TPM メンバーの project に入る（[運用の「project の境」](/operations/#ほかの-project-で使う)） |
| `on-doc-mismatch` | 合わせない。PR の repo（`origin` が同じ folder）の設定 > project の folder の設定 > 既定 `report` の順に、先に値がある物を使う（厳しい方ではない）。どの folder の `origin` にも当たらない repo（集めていない repo・fork の PR）と、設定の無いために読み飛ばした folder の repo は、project の folder の値。repo の `fix` が、project の folder に書いた `report` を覆う時は、`roster hello` に ⚠ の行が出る |
| `transport` | project の folder の設定だけ（直下の folder の値は読まない） |
| `messages` | project の folder の設定だけ（直下の folder の値は読まない） |
| `org` | project の folder の設定だけ（直下の folder の値は読まず、`roster hello` の設定の行に「読まない」と出す） |
| `director` | project の folder の設定だけ（直下の folder の値は読まず、`roster hello` の設定の行に「読まない」と出す） |

どの値がどの設定から来たかは、TPM メンバーの `roster hello` が出す。上の図の folder で起こすと、次のように出る（直下に設定のある folder が無ければ、`設定: <file>` と `課題管理: …・連携: …` の 2 行と「文書の食い違い」の行。設定の file が無いための値には「（既定）」が付く）。

```text
TPM メンバーの宛先: herdr:t3
設定（この folder と直下の folder を合わせた物）:
- この folder  /path/to/ai/.claude/roles/config.jsonc（無い）
- roster  課題管理: jira・infra: pagetray
- web  課題管理: github・skill-sets: dependabot
課題管理: Jira の Key（AI-12 の形）→ jira（roster）／gh- の Key → github（web）／local- の Key → local（local-issues。記録は書かない）／t- の Key → 記録しない
連携: herdr（既定）
infra: pagetray（roster）（手続きは roster infra list）
文書の食い違い: 全て挙げるだけ（既定）
名簿: メンバーはいない
```

`roster assign` は、メンバーを起こした folder（`folder:`）と、`--issue` を付けたときの記録の先（`課題の記録: jira（roster の設定）`）を出す。下の repo をいくつも触る課題のメンバーは、`--cwd` を付けずに project の folder で起こす（設定を集めた repo を、全て同じ folder から触れる）。`folders` で project の folder の外の repo（`../authzdesk` など）を集めた時は、その repo も、その worktree の置き場（repo の決まりが無ければ `<repo の親>/<repo の名>-worktrees`。`../authzdesk` なら `../authzdesk-worktrees`）も、project の folder の外にある。メンバーは、外の repo を絶対の path で触る（起こした folder の下に無いので、その repo の `CLAUDE.md` は自動では読み込まれない。メンバーの skill は、触る repo ごとに自分で読む決まり）。

設定のどれか 1 つでも読めない（JSONC の誤り・欄の誤り）と、`roster` の命令は誤りのある file を名指して止まる。guard も「命令を見られない」として、その project のメンバーの shell の命令をすべて止める（守りを素通りさせないため）。集めた repo（直下の folder か、`folders` に書いた folder）の設定を書き替えたら、`roster start -v <folder>` で読めることを確かめる（読んだ設定の file が `config` の行に並ぶ）。

上の folder で起こしたメンバーには、下の repo の `.claude/settings.json`（hook・権限）は効かない（Claude Code は、起こした folder の settings だけを読む）。

### 課題の Key

| `tracker` | Key の形 | 記録 | 課題を進行中にする | 課題を閉じる |
|---|---|---|---|---|
| `jira` | `AI-12` | コメント（ADF・段落だけ） | 状態の種類が始め（To Do・未着手）なら `進行中` に進める | 状態の種類が済み（done）でなければ `完了` に進める |
| `github` | `gh-12`（`#12`・`12` も受ける） | コメント（Markdown） | 何もしない | 開いていれば `completed` で閉じる |
| （どれでも） | `local-12`（`roster key --title` が作るローカルの課題） | 書かない | `todo` なら `in_progress` に進める | 済み（`done`）でなければ `done` にする |
| `none` | `t-x7k2`（前の決まりの `roster key` が作った。新しくは作らない） | 書かない | 何もしない | 何もしない |

記録を書く先は Key の形で決まる: `AI-12` の形は、`jira` を宣言した設定が（project の folder か直下の folder に）1 つでもあれば Jira。`gh-12` の形は、`github` を宣言した設定の folder の repo。宣言した設定が無い道具の Key に `roster assign --issue` を付けると、読んだ設定を並べて止まる。

課題の中身（題・状態・本文・コメント）は、どのメンバーも `roster issue view <Key>` で読む。読むだけで記録を書かないので、`tracker` によらず Key の形で道具を選ぶ（どの設定も宣言していない道具の Key でも、`AI-12` は acli、`gh-12` は gh で読む。`github` を宣言した設定が無ければ、`gh` は project の folder で打つ）。`roster hello` は、メンバーの課題管理の課題（無ければ Key）が読める形なら `課題の中身: roster issue view <Key>` の行を返す。

Codex CLI で動くメンバー（今はレビューのメンバーだけ）は、囲いの中から acli を呼ばない（acli は時々、自分の設定の file を書き直そうとし、そこは囲いの書ける先の外に在る）。Jira の課題の `roster issue view` は、頼む側が囲いの外で読んで置いた写し（状態の folder の `issue-copies/`。`roster ask review` が頼みのたびに置き直す）を、読んだ時刻を添えて出す。判定を返す `roster report review` は、課題への記録「レビュー」を書かず、頼んだメンバーが次に書く記録の中に `レビュー（<判定>）: <レビューのページの URL>` の行が載る。分かれ道は `cli/src/tracker/outside.ts` にまとめてある。

`roster assign` は、Key（`--issue` があればそれ）が読める形なら、振るたびに課題を読んで写しのページ（`<Key>/issue-<番号>.html`）を置き、URL を名簿に書いて、メンバーの `roster hello` と【brief】に `課題の写し: <URL>` として渡す。読めなければメンバーを起こさずに止まる。`--no-issue-copy "<訳>"` を付けると写しを作らずに振り、訳をメンバーに渡す。

`roster assign --issue` は、起こしたメンバーが名乗った後（名乗らずに止まったら替えない。`--wait 0` なら起こした後）と、動いているメンバーに続きの【brief】を送った後に、課題を進行中にする。進行中・完了の課題は替えない（済んだ課題を開け直さない）。替えられなかった時（遷移が無い・認証が切れた）は、メンバーを起こす・依頼書を送るのは止めずに `課題を進行中にできませんでした` の 1 行を出す。打ち直しと揃えは、TPM メンバーの `roster issue start <Key>…`（`--active` で、名簿で【dismiss】を受けていないメンバーの課題を全て。`--dry-run` で、替えずに替わる課題を並べる）。替えた事は `tracker.jsonl` に `op: "start"` で残る。

`roster report end` は、メンバーの課題を閉じる（メンバーの交代の【dismiss】と repo のメンバーの【end】のほかは閉じる。【dismiss】を待たずに終える Sustaining Engineer メンバーも閉じる）。閉じる前に状態を読み、もう済んだ課題（Jira の状態の種類が done・GitHub の closed）は替えない。閉じられなかった時（認証が切れた・遷移が無い・状態の名が `完了` でない・道具が応えない）も、結果のコメントは書いたまま止まらずに【end】を送り、本文の終わりに `課題を閉じられなかった: <Key>（<訳>）` と打ち直し方を足す（止めると【end】が届かず、メンバーが打ち直すと結果のコメントが 2 件になるため）。訳は 300 字で切る（全文は `tracker.jsonl` の `error`）。足した【end】も、30 秒の内の 2 度目は同じ物と見て止める。打ち直しは、TPM メンバーの `roster issue close <Key>…`（名指した課題を閉じ、1 件ずつ `課題を閉じた`・`課題はもう済んでいた`・`課題を閉じられませんでした` の行を出す。何度打っても同じ結果になる）。閉じた事・閉じられなかった事は `tracker.jsonl` に `op: "close"`（`ok`）で残る。

新しいメンバーを起こすとき（交代を含む）、`roster assign` は `--brief` の依頼書（置き場のページでなければ止まる）を読み、課題の概要の節 `<section id="summary">` が無いか、見出しを除いて 40 字に足りなければ、メンバーを起こさずに止まる。続きの【brief】と、`--brief` 無しで起こすメンバー（Dependabot の PR・DevOps Engineer メンバー）では見ない。

課題管理の課題が無い仕事には、どの `tracker` でも `roster key --title "<題>"` が [local-issues](/local-issues/) に作るローカルの課題の Key（`local-12`）を付ける（`--parent <local-N>` で子の課題。打てるのは TPM 側だけ）。番号は local-issues が採り、名簿のメンバーか、控えの folder にページがある Key（前に使った Key）と重なれば止まる。ローカルの課題は設定の `tracker` に依らず課題管理の課題（道具 `local`）として扱い、`roster assign local-12` は名簿の課題管理の課題を `local-12` で埋める（写しのページ・名乗りの後の進行中・`roster report end` の済みが通る。local-issues はコメントを持たないので、記録は書かない）。Key は小文字にそろえる（`LOCAL-12` と打っても `local-12`。Jira の Key には回さない）。`roster key` はもう `t-` の Key を作らない。`roster assign` は、名簿に無い `t-` の Key の形（`t-` と英小文字・数字の 4 字）だけを見て、合えば今どおり受ける（今動く `t-` の課題と、merge の前の試し（`ci/try-launch.sh`）が使う）。今動く `t-` の課題に `part_of` で結んだローカルの課題は、その課題のメンバーを【dismiss】（交代でない物）の後に `roster close` で閉じた時に済みにする。

共有の課題（Jira の課題・GitHub の Issue）を振る時は、`roster key --pair <Key>` が local-issues に作る対のローカルの課題の Key（`local-12`）を付ける（t-ga44。打てるのは TPM 側だけ。在ればその番号）。`roster assign local-12` は、名簿の課題管理の課題を対の Jira・GitHub の Key にする（GitHub の Issue は `gh-12` の形。その道具を宣言した設定が無い・GitHub の Issue が `github` を宣言した設定の repo の物でない時は、記録と済みの写しが通らないので止まる）。記録・進行中・済みは、上の表の `jira`・`github` の行のとおり。名簿にもページにも無い Jira・GitHub の Key をそのまま `roster assign` に渡すと断る（今動く共有の課題は、その Key のまま回す）。外へ書く名（branch・PR と commit の題の頭）と済みの写しは、[ローカルの課題の「共有の課題の対」](/local-issues/#共有の課題の対)にある。

### 環境の手続き

`guard` には手続き（その環境を変える前に要ること。変えると誰が困るかで決める）を書く。guard（`roster guard`）が実行の前に止めるのは、変えてよいメンバーでない手・承認の無い `human` の手・`human-only` の手（[メンバーのあいだの決まり](/protocol/#guard)）。前の値 `ceo`・`ceo-only`（local-78 より前）と `pm`・`pm-only`（C2（2026-12-25）より前）も、同じ手続き（`human`・`human-only`）として読む。下の表の「TPM メンバーに相談」は DevOps Engineer メンバーが自分で踏む手順で、guard は相談したかを見ない（DevOps Engineer メンバーの手は通す）。

project の folder と、集める folder（`folders`。無ければ直下の folder）の設定を合わせても、共有の物（roster を動かす環境に 1 つの台帳・NATS・ページの置き場・画面のサーバー・builder など 10 名。[運用の「ほかの project で使う」](/operations/#ほかの-project-で使う)）の宣言が足りないか古いと、`roster start` が警告の枠を出す（止めはしない）。宣言が無い project では、共有の環境を止める命令を guard が止めないため（ほかの project で TPM メンバーを起こした時に起きる。AI-61）。古いとは、写す元（下）の宣言の `match` の項目が欠けているか、`guard` が写す元より弱いこと。`roster hello` は、この警告を出さない（t-c36s）。

写す元は、roster の repo の上の folder を順に見て（home とその上は見ない）、自分の設定に `castlist` を持ち、合わせた設定で 10 名を全て宣言する、いちばん近い folder（ふつうは roster の repo を置いた folder）。見つかれば、`roster start` は警告の下に「w で書く物」（写す元・書く file・castlist の宛先・足す名・合わせる名）を出し、`w` と Enter で project の folder の設定（組織の形では、見つけた組織の folder の設定）に書いてから起こす（Enter だけなら書かずに起こす）。足す名は `infra` の終わりに 1 名 1 行で、行末に `// roster start が写した（日付）` を付ける。自分の file に在る古い名は、`match` に足りない項目を足し、`guard` を厳しい方にする（その project で足した項目と、厳しくした手続きは消さない）。`castlist` の宛先は、`$ROSTER_CASTLIST_URL` も `castlist` も無い時だけ書く。書く前に、一時の file に書いた後の設定を読み直し、足りない名が消えて元の欄が変わらない時だけ置き換える（file が symlink なら link の先に書き、mode も残す。git の下の file なら、commit するかは自分で決める、と出す）。写す元が見つからない・読めない時は、手で写す手順を出す。

| `guard` | 困る人 | 変えてよいメンバー | 先に要ること |
|---|---|---|---|
| `free` | 自分だけ | どのメンバーも | 無し |
| `tpm` | 並べて動いているほかのメンバー | DevOps Engineer メンバーだけ | TPM メンバーに相談 |
| `human` | ほかの人・ほかのチーム | DevOps Engineer メンバーだけ | HUMAN の承認（TPM メンバーが `roster infra approve <環境> --minutes <分>` で承認を書く） |
| `human-only` | HUMAN が自分の手に取っておく物（起こす・止める・data を消すなど） | どのメンバーも打てない（TPM メンバー・DevOps Engineer メンバー・Auditor も。`roster infra run` も止まり、`roster infra approve` も書けない） | HUMAN が自分の terminal で直に打つ。メンバーは、打ってほしい 1 行を確認のページに書いて `roster ask human` で送る |

`roster infra run <環境> -- <命令>` は、環境の手続きを見てから命令を打ち、打った記録（時刻・環境・役割・Key・命令・終了コード）を状態の folder の `infra.jsonl` に残す。子の標準出力は標準出力へ、標準エラーは標準エラーへ、字をそのまま分けて渡し、終了コードも子の物を返す（`> <file>` で受けた JSON に、標準エラーの進みの行が混ざらない。2027-01-01 の local-67 まで、標準エラーも標準出力に混ぜて出していた）。出力は子が終わってからまとめて出る。

### 環境の持ち主

`owner` には、その環境の持ち主の project の folder の名（班の名。英数字・`.`・`_`・`-` の 1〜128 字）を書く（2026-12-25 t-sgnw）。写す元（ai）の設定には手で書き、ほかの project の設定へは `roster start` が写しに書く（[運用の「ほかの project で使う」](/operations/#ほかの-project-で使う)）。

- 読むのは、project の folder 自身の設定の欄だけ。集める folder（repo）の宣言に書いてあっても読まず、`roster infra list` が「読まない」と添える（repo の 1 行で持ち主が黙って替わらないように）。
- 効くのは、手続きが「TPM メンバーに相談」「HUMAN の承認」の環境だけ。`free`・`human-only` に書いても判じに使わず、`roster infra list` が「この手続きでは効かない」と添える。
- 持ち主が在り、打った DevOps Engineer メンバーの project（`$ROSTER_PROJECT` の folder の名）と違う手は、guard と `roster infra run`・`roster castlist upgrade` が断る（t-sgnw の段 3 から）。素の読むだけの命令（`container logs`・`inspect` など）は通る。`roster infra run` と `roster castlist upgrade` は命令でなく環境の名で判じるので、`-- container logs` や `--dry-run` の読むだけの手も断る。断りの字に、代わりに打つ 1 行（`roster ask tpm …`。TPM メンバーが `roster ask director` で頼む。持ち主が部下の project の時も Director を通す。t-wr54）と、急ぐのに持ち主の TPM メンバー（Director）か DevOps Engineer メンバーが居ない時の道（持ち主の DevOps は Director が起こす。Director が居なければ、TPM メンバーが Director を起こす手だけを HUMAN に頼む）が出る。断る前（段 1）は断らずに、打った project の状態の folder の `owner-guard.jsonl` に 1 行書いていた。持ち主の project の `roster infra list` は、その間の記録を今も数えて出す（hook と `roster infra run` の両方で当たった 1 つの手は 1 件）。戻すなら、断る形にした PR を `git revert` する（定数 `OWNER_REFUSES`・記録の道の試験・docs・skill が一度に戻り、記録する形に戻る。定数だけを戻すと、記録の道を見る試験が戻らない）。欄の無い環境は、今までどおり持ち主を見ない。

`match` は命令の位置の語で当てる（`cli/src/guard.ts` の `touched`）。命令を単純な命令に分け、項目の頭がオプション（`--name db`・`-v db-data*`）なら、container の命令（下）の語に、その語の並びがどこかに続けて現れれば当たる（`./up.sh --name db`・`grep -v db-data` には当てない）。頭がオプションでない（`aws `・`ssh staging`・`container stop db`）なら、語のどこかに頭の語があり、残りの語がその後に順に現れれば当たる（間にオプションや値、`sudo -u root`・`timeout 60` のような前置きが挟まってもよい）。ただし、名を宣言しない環境（`--name`・`--name=`・`-v` の項目の無い環境）の項目は、語が続けて並ぶ時だけ当たる（頭の語の前の前置きのほか、間に挟まってよいのはオプションとその値だけ。`container exec x make clean` は `container clean` に当たらない。2026-11-27 t-9tac）。`make lint deploy` のように別の語が挟まる形も止めたいなら、その形の項目を足す。語は丸ごと一致で、末尾が `*` の語だけ前方一致（`db-data*` は `db-data-v1:/data` に当たる。`*` は語の末尾にだけ書ける）。

当てるのは、命令の位置の語だけ（2026-12-20 t-wdgr。監査 4 の R22 (a)。前は、語で当たらなくても命令の字全体に項目の字が含まれれば止めていた）。見る単純な命令は、次の物。手続きに依らず、どの環境も同じ当て方（`human-only` の環境も）。

- 命令の字の単純な命令（`;`・`&&`・`|`・括弧・`if` などの中も）と、命令の置き換え（`$(…)`・backtick）の中の命令。前置き（`sudo`・`timeout`・`env`・`nohup`・`xargs`・`find -exec`・`command`・`builtin`・`exec` など）の後ろも、path の付いた名（`/usr/local/bin/roster`）も、名で見る。
- `eval` と、shell（`sh`・`bash`・`zsh`・`dash`・`ksh`・`fish`・`csh`・`tcsh`、名が変数か置き換えの `"$SHELL" -c`・`$(command -v bash) -c` も）の `-c` に渡す字（`-c --`・`-c -e` の形も。`--login`・`--norc` などの長いオプションと `--rcfile x`・`--init-file x` の後ろも、fish の `--command`・`--command=` も）と、命令の頭と前置きの後ろの `env -S`・`--split-string` に渡す字（env と同じに語に割り、env の引数として読み直す。local-68）と、字を命令として動かす `watch`（`-x` の時は語のまま）・`su -c`・`flock <file> -c`・`script -c`（util-linux）・BSD と macOS の `script <file> <命令>` の字（local-68）。
- `ssh` に渡す字（オプションとその値を飛ばした後ろの語。`-o RemoteCommand=…`・`ProxyCommand`・`LocalCommand`・`KnownHostsCommand` の値も。宛先の前と後ろのどちらの `-o` も。key の大小を分けず、`=` か空白で切る）と、`gh codespace ssh`（`gh cs ssh`）に渡す字。中の `--name`・`-v` の値を `$(…)` で渡すと、頭に書いた時と同じく、値の分からない語と読む。
- 引用しない here-document（`<<EOF`・`<<1` など、印を `'`・`"`・`\` で引用しない物）の本文の、`$(…)`・backtick の中の命令（shell が動かす。`\$(` は字）。上の `-c`・`eval`・`ssh` の字の中の here-document も同じ。

引用は shell と同じに解いてから語にする（`'…'`・`"…"`、`$'…'` の印（`\n`・`\'`・`\x63`・8 進・`\u`・`\c` など）、`$"…"`）。開いた字の中の `-c`・`eval`・`ssh` もまた開き、4 重まで読む。それより深く包んだ命令は、読み切れないので、どの環境にも触るとみなして止める（包みを浅くして打つ）。

here-document の本文（置き換えの外）・命令の引数・commit の文・探す字の中は見ない。だから PR の本文・`git commit -F - <<'EOF'` の文・`grep`・`git grep`・`sed` の型・python の here-document に環境の名を書いても止まらない。そのかわり、字を命令として動かす道のうち、上に挙げた物のほかは通る（here-document や pipe で shell に流す `bash <<'X'`・`cat x | sh`・here-string・`bash -s`・`source /dev/stdin`、file に書いて動かす、`find -exec` などの後ろの `env -S`・`trap`・`git rebase -x`・`git -c alias`・`tmux`・`sed e`・`npx -c`、`GIT_EDITOR`・`GIT_PAGER`・`GIT_SSH_COMMAND`、python・node・perl・awk・osascript に包む、`./up.sh --name db` のような包みの script のオプション、stdin で `ssh` に渡す字、変数や alias を命令にする、など）。守りは、うっかり打つ手を止める物で、わざと包む手は止めきれない。

自ずと動く file（`~/.zshenv`・`.git/hooks`）に書く命令も通る（次の命令から動く。Write のツールでは前から通る）。広すぎると読むだけの命令も止まり、狭すぎるとすり抜けるので、その環境を変える命令の頭を書く。名の一部で当てていた項目（`ssh staging` が `ssh staging-01` に当たるなど）は、語で当てると当たらない（前は字の含みで止まったが、t-wdgr から通る）。前方一致で当てたい語には `*` を付ける（`ssh staging*`。2026-11-27 t-7j37 で、語で当てる形に替えた。台帳 #253）。

名を書かずに的を選ぶ命令も当てる（2026-11-27 t-9tac）。環境の名は、名を宣言する項目（`--name db`・`--name=db`・`-v db-data*`）から引き、終わりの語がその名の項目（`container stop db`・`container volume rm db-data*`）の、名の前の語を動詞（`container stop`）と読む。命令の中に動詞の語が続けて並び（間に挟まってよいのはオプションとその値だけ）、その後ろの的（オプションと `-s`・`-t` などの値を除いた語）が、無い（xargs で渡す・`-a` だけ）か、字で書いた名（英数字・`_`・`.`・`-`）でない語（`$(…)`・変数・glob・`{}`・`%`）を含むか、`--all` があれば、その環境に触るとみなす（`container stop --all`・`container rm -f $(container ls -q)`・`… | xargs container rm`）。名を宣言しない環境と、終わりの語が名でない項目（`container builder stop`）からは動詞を引かないので、`container volume inspect $V` のような読むだけの命令は止まらない。名を取らない命令（`container system stop`・`container prune`・`container volume prune`）は、項目に書いて当てる（roster の設定の `container-system`）。

container の命令（語のどこかの名が `container` の単純な命令）は、オプションの書き方をそろえてから当てる（2026-11-27 t-ta2b。台帳 #300）。その語より後ろのオプションと、項目の語を、同じ形にそろえる: 長いオプションの `=` を割る（`--name=db` → `--name db`）・`--volume` を `-v` に・`-v=x`・`-vx`・束ねた `-dv x`・`-dvx` を `-v x` に・`--mount` の `source=`（`src=`）の値を `-v` の値に（source の無い字の `--mount type=tmpfs,…` は `-v` にしない）。`--` より後ろと `container exec` の後ろ（container の中で動かす命令の語）はそろえない。`container run` の image より後ろの語（container の中の命令）は、image の位置が値を取るオプションを知らないと決まらないので、そろえて読む（`container run img tar -xzv db-data-v1.tgz` は止まる。`--` を挟めばそろえない）。だから項目は `--name db`・`-v db-data*` の形で書けば、`--name=db`・`--volume=db-data-v1:/data`・`--mount type=volume,source=db-data-v1,target=/data` にも当たる（`--name=db`・`--volume db-data*` の項目を並べなくてよい）。container の命令でない語はそろえず、頭がオプションの項目も当てないので、`grep -- "--name=db"` と、container の語の無い包み（`./up.sh --name=db`）は止まらない（2026-11-28 t-d37r では字の含みで包みのオプションも止めていたが、t-wdgr から通る）。`ssh host '…'`・`sh -c '…'` の中の container の命令は、開いて同じようにそろえるので、`ssh host 'container run --volume=db-data-v1:/data img'` は止まる。

container の命令の `--name`・`-v` の値に、変数（`$N`・`${N}`）・命令の置き換え（`$(…)`・backtick。語の途中の `"$(cat f)":/data` も）・glob の字（`*`・`?`）・xargs と find の置き場（`{}`・`%`）・brace の展開（`{a,b}`）があるか、オプションが語の終わりで値が無ければ（`… | xargs container run --name`）、その所を何でも当たるとみなして項目の値と比べる（`--name "$N"`・`-v "$V":/data` は、名か volume を宣言した環境に全て当たる。`--name "test-$N"` は `db` に当たらない）。同じ行の代入（`N=db; …`）と環境変数は読まない（代入が効くかは shell の形で変わり、guard の process の環境変数は Bash の命令の shell の物と違うため）。`$HOME`・`$PWD`・`$OLDPWD`・`$TMPDIR` は、後ろが `/`・`:`・語の終わりの時は path と読むので、`-v "$PWD:/w"` は当たらない（`${TMPDIR}db-data-v1` のように字が続く時は、空でありうるので読まない。命令の字に、その名が `$` の後ろ以外で出る時（`HOME=x`・`export HOME`）は、同じ行で替えうるので path と読まない）。止める・消す動詞の的も、語の途中の置き換え（`container stop x$(echo y)`）を名を書かない的とみなす。

環境の container・volume の名を的にする container の命令は、宣言に無い動詞でも当てる（止めるかは手続きで決まる。上の「環境の手続き」。2026-11-28 t-d37r。台帳 #312）。名は、名を宣言する項目（`--name db`・`-v db-data*`）から引く。読むだけの動詞（`logs`・`inspect`・`stats`・`list`（`ls`）と、volume の `inspect`・`ls`）と、名の container を的にしない動詞と群（`run`・`create`（名と volume は `--name`・`-v` の項目が当て、image より後ろは container の中の命令の語）・`image`（`i`）・`registry`（`r`）・`machine`（`m`）・`network`（`n`）・`system`（`s`）・`cluster`・`build`・`builder`・`help`）のほかは、`exec`・`cp`・`commit`・`export` も、宣言にある `stop`・`rm` なども、container のバージョンが上がって足された知らない動詞も当てる（疑わしければ止める）。的は、`exec` はオプションとオプションの直後の語を読み進め、オプションの直後でない初めの語までを候補にする（値を取るオプションを数えないので、`-iu root db` の `db` も見落とさない。後ろは container の中の命令なので見ない。`container exec mytest grep db /etc/hosts` は通る）、`cp`（`copy`）は `:` を含む語の `:` より前（`db:/data/x` の `db`。`:` の無い値の分からない語も）、ほかはオプションと `-s`・`-t`・`-o` などの値を除いたどの語も（`--` の後ろは全て）。知っている container の動詞の的は container の名と、volume の群（`container volume …`・`container v …`。次の語を動詞と読む）の的は volume の名と、知らない動詞の的は両方と比べる。的が値の分からない語（`"$N"`・`$(…)`・`{}`）・的が無い（`xargs container exec`。知っている動詞だけ）・`--all` の時も、名を宣言した環境に全て当たるとみなす（自分の container は名を字で書けば通る）。`-h`・`--help` は通す（`exec` は exec 自身のオプションだけ。`container exec db ls --help` の `--help` は container の中の命令のオプションなので止まる）。字を動かさない命令（`grep`・`rg`・`git commit`・`cat`・`echo`・`printf`・`roster`）の引数の `container` の語は container の命令と読まず、知らない動詞は的の語が無ければ当てないので、`grep -n container docs`・`git grep container`・`find . -name container` は通る。`ssh host '…'`・`sh -c '…'` の中も、開いた命令に同じ当て方をする（`ssh host 'container stop -t 5 db'` も止まる。here-document の本文は、置き換えの中のほかは見ない）。だから宣言に `container exec db` や `container rm -f db` のような項目を並べなくてよい（`container stop db` などの項目は、名を書かずに選ぶ命令の動詞を引くのにも使う）。

### 組織の守り

共有の環境の守りの宣言（`infra` と、`mcp` の `deny`・`protect`）は、環境の持ち主の project（組織。Director の project の engineering）の設定に置く（2026-12-31 local-13）。部下の project（班）の命令（guard を含む）は、班の設定に、組織の設定の守りを重ねて読む（集める folder（clone）の `infra` は、段 5 から読まない。`mcp` の渡す server とその `deny`・`protect` は、今までどおり集める folder からも読む）。repo の clone を消しても、守りは外れない。

- **重ね方**: 環境は名ごとに合わせる（`match` は足し、手続きは厳しい方）。組織が宣言する環境の持ち主と、1 つしか取れない欄（`healthz`・`healthzSeconds`・`ready`・`version`）は組織の物を使う。その環境で班の設定に組織と違う持ち主を書いても読まず、`roster infra list` が「読まない」と添える。組織が宣言しない環境（班の設定だけの環境）の持ち主は、今までどおり班の設定の欄から読む。
- **守りだけの `mcp` の項**: `url`・`headersHelper`・`command` の無い項（`"openmetadata": { "deny": […], "protect": […] }`）は、server を渡さず、守りだけを宣言する。`deny`・`protect` のほかの欄は書けない。同じ名の渡す server が集めた設定に在れば、その `deny`・`protect` に足す（`url` などは比べない）。在らなくても、`protect` の file は止める。`roster mcp check` と、メンバーに渡す server の一覧には入らない。
- **控え**: 組織の状態の folder の `infra-good.jsonc` に、組織の設定の守りの宣言の控えを持つ。効く守りは、控えと今の組織の設定を合わせた物なので、組織の設定を手で減らしても（環境・項を消す・手続きを弱める・持ち主を替える・`mcp` の守りを消す）守りは控えより弱まらない。控えが効くのは守りの欄（`match`・`guard`・`owner` と `mcp` の守り）だけで、運びの欄（`start`・`healthz`・`healthzSeconds`・`ready`・`version`）は今の組織の設定の値が効く（守りでないので、adopt を通さずに port などを直せるように）。減らした時は `roster hello`・`roster start`・`roster infra list` の頭に ⚠ の行が出て、組織の状態の folder の `infra-changes.jsonl` に、同じ差につき 1 行が残る。足した物はそのまま効く（控えは替えない）。
- **控えを作る時**: `infra-changes.jsonl` にまだ守りの行（`created`・`adopt`・`manual-added`・`manual-reduced`・`unreadable`）が無い時だけ、初めて読んだ命令が、今の組織の設定から作る（記録に「控えを作った」の 1 行）。組織の在り処は控えに書くので、班の設定の `director` の欄を消しても、メンバー（`$ROSTER_STATE` を受け取り組織を探さない）の読む先は替わらない。
- **読めない時**: 組織の設定が読めない（JSONC の誤り・宣言の形の誤り）なら、班の命令は控えだけで守り、⚠ を出す（止めない）。組織の folder 自身の命令は、自身の設定を読む所で今までどおり止まる。次の時は、どの命令も止める（守りが外れた形で動かないため）: 控えが読めない・控えの宣言の形が違う・控えに守りの宣言が無い・`infra-changes.jsonl` に守りの行があるのに控えが無い（roster の入口が組織を組んだ `org-create` の行は、守りの控えと関わらないので数えない。[はじめるの「組織を組む」](/getting-started/#組織を組む)）・控えがまだ無い時に組織の設定が読めない。直すのは HUMAN が Claude Code の外の terminal で: 組織の設定が正しいのを確かめてから、`infra-changes.jsonl` を別の名に移すと、次の命令が今の組織の設定から控えを作り直す。
- **書く道**（段 2）: 組織の設定の守りは、持ち主の DevOps Engineer メンバー（組織の folder の名の班。組織の無い 1 班の形では、その project の DevOps Engineer メンバーか HUMAN の terminal）が `roster infra adopt <環境>… --from <repo の folder か owner/repo> --note "<訳>"` で書く（`--all` は元の環境と `mcp` の守りを全て、`--mcp <名>…` は `mcp` の守り）。
  - 取り込みは足すだけ（`match` は足し、手続きは厳しい方。持ち主は組織の物を残し、無ければ元の物）。運びの欄（`start`・`healthz`・`healthzSeconds`・`ready`・`version`）は組で写す（元が `start` を書いていれば元の物を、無ければ組織の物を残す）。`version` には元の GitHub の repo を `repo`（`owner/repo`）として書く（組織の設定は git の repo でないので、バージョンの tag を読む repo を名指す）。
  - 書く前に、組織の設定を手で減らしてあれば、控えの守りの欄を戻してから取り込む。書いた後は、控えを書いた後の守りに替える。書く前の組織の設定と控えは、組織の状態の folder の `infra-history/<時刻>/` に写し、記録に 1 行（時刻・打った者・元と commit・訳・替えた項）を残す。
  - 守りを減らすのは `--remove` だけ（書いた名を元の守りの欄に揃え、元に無い名は、書いた時だけ組織から消す。`--all --remove` は元の名だけを揃え、ほかの repo から来た名は消さない。渡す server の `mcp` の項は消さず、`deny`・`protect` だけを空にする）。`--note` に、減らすと決めた Director の言葉（1 班の形では HUMAN の言葉）を書く。`--remove` の無い取り込みで守りが減る形になれば、書かない。
  - **`roster setup` の道**（local-27）: HUMAN の terminal の `roster setup` は、clean な clone（既定の branch に居て、変更も push していない commit も無い）の宣言のうち、組織の守りに足りない物の守りの欄だけを、同じ道（記録の行と書く前の控え）で足す。運びの欄は写さない（組織に無い環境でも書かない。運びの欄は、持ち主の DevOps Engineer メンバーが `roster infra adopt` で取り込む）。[運用](/operations/#新しい環境の準備roster-setup)の「clone の守りの宣言」。
  - 読む: `roster infra diff`（班の集めた設定（clone を含む）の守りの宣言のうち、組織に足りない物。repo の宣言を足した時に、取り込む物を見る）・`roster infra diff --history <時刻>`（書く前の控えと今の組織の設定の、守りの項の差）・`roster infra log [--since <時刻>]`（記録の行）。
- **書き込みの止め**（段 2）: 組織の設定と、組織の状態の folder の `infra-good.jsonc`・`infra-changes.jsonl`・`infra-history/` は、持ち主の DevOps Engineer メンバーのほかは書けない。Bash の書き出し（`>` など）・`tee`・`sed -i`・`perl -i`・`cp` の先・`truncate` などが file そのものに当たる手と、`rm`・`mv`・`rmdir`・`find … -delete` などがそれらを含む folder に当たる手は guard が止める（語の中の `$HOME`・`$ROSTER_STATE` などは開き、glob は守りの file に照らし、同じ行の `cd` は追う）。Edit・Write の道具は settings の `permissions.deny` の `Edit(<path>)` が止め（Claude Code は Write の道具の手も `Edit(<path>)` で照らす。`Write(<path>)` の rule は当たらない）。guard が書く先も見るのは、Edit・Write の道具にも guard の hook が付く読むだけのメンバー（Auditor・Staff Engineer メンバー・Managing Editor）と Codex CLI のメンバーだけ（Codex CLI の `apply_patch` は patch の字の `*** Update File:` などの行で見る）で、ほかのメンバーの Edit・Write の道具の手を止めるのは `permissions.deny` だけ。状態の folder のほかの file は止めない。HUMAN の terminal と、HUMAN が自分で起こした Claude Code には guard が無いので効かない。字を替えて書く手（script の中から書くなど）も止めきれないが、その時も控えが守り、減らした分は記録に残る。
- **戻す**: 取り込みは `roster infra adopt --remove` で戻す。急ぐ時は、HUMAN が Claude Code の外の terminal で、組織の設定と `infra-good.jsonc` の両方を `infra-history/<時刻>/` の物に写して戻す（組織の設定だけを戻すと、控えが残って「手で減らされた」と見られる）。この重ねを入れた PR を `git revert` しても戻せる（組織の状態の folder の `infra-good.jsonc` と `infra-changes.jsonl` は残っても読まれない）。

### push の前の確かめ（`push`）

`roster push`（[運用](/operations/#push-の前の確かめroster-push)）が push の前に流す確かめを、repo ごとの `.claude/roles/config.jsonc` に書く。`roster push` は、**push する commit**（HEAD。作業の木でなく、commit した物）の設定を読む（2026-11-29 t-f73c。前は origin の既定の branch の物を読み、一覧を足す PR・新しい repo の初めの PR を断っていた）。一覧を足す・変える PR は、その PR から変えた一覧で確かめる。branch が一覧に加えた変更（消した・変えた・足した確かめ）は、`git fetch` した origin の既定の branch（`origin/HEAD`、無ければ `main`）と分かれた所（`git merge-base`）の一覧と比べて、push のたびに出し、記録（`pushes.jsonl` の `configDiff`）に残す。main の先でなく分かれた所と比べるのは、main に後から足された確かめを「消した」と読まないため（分かれた後に main が足した・中身を変えた確かめは、branch に無いか古いままなら「取り込めば流れる」と別に出す）。分かれた所が取れない・読めない branch は、origin の既定の branch の先と比べ、そう出す。push する commit に宣言が無く、origin の既定の branch に在る branch（宣言が足される前に切った branch）は、`--no-checks` も受けずに断る（取り込めば済むため）。確かめを消す・変えるのを見るのは PR のレビューで、差に消した・変えたが出たら、メンバーは PR の本文に差と訳を書き、依頼書に無くてもレビューを必ず頼む（`/software-engineer` の 2）。命令が中で読む物（`package.json` の scripts・lint や試験の設定・`ci/*.sh`）も、同じく branch の物を使い、PR の差分とレビューで見る。

| `checks` の 1 つの欄 | 中身 |
|---|---|
| `name` | 確かめの名（英数字と `_`・`.`・`-`。log の file の名にもなる） |
| `run` | 打つ命令の語の並び。shell を通さない（`;`・pipe・`&&` で終了コードが隠れる形を作らない。shell の形が要る確かめは、repo の script にして、その path を書く） |
| `dir` | repo の根からの folder（無ければ根）。`..` と絶対の path は受けない |
| `env` | 足す環境変数（名 → 字。任意） |
| `timeoutSeconds` | 時間の限り（秒。任意。既定 600）。過ぎたら止めて落ちた（時間切れ。終了コード 124）とする |
| `lane` | 流す列（任意。書けるのは `"side"` だけ）。`"side"` と書いた確かめは横の列で、書かない確かめ（主の列）と同じ時に流す（横の列の中は順に 1 つずつ）。軽い確かめ（型・lint・文書の検査など）に書く。重い種（型の表で cargo・vitest・Playwright・image の build と読める `run`）には書けない（命令が、設定の形の誤りとして断る）。確かめを流し始める時の 1 分の load が 20 以上なら、全て設定の順に流す。流し方は [push の前の確かめ](/operations/#push-の前の確かめroster-push) |

```jsonc
{
  "push": {
    "checks": [
      { "name": "cli-lint", "dir": "cli", "run": ["pnpm", "run", "lint"] },
      { "name": "fmt", "run": ["cargo", "fmt", "--all", "--check"] },
    ],
  },
}
```

- path では選ばず、宣言した確かめを毎回全て流す（この repo と castlist・message-records・artifact-shelf・lightboard の CI は、どれも `pull_request` に paths の絞りが無く、どの PR でも流れる。path で選ぶと CI より狭くなる）。
- 入れるのは、CI の中で手元で速く流せる物（型・lint・fmt・docs と字の検査・速い試験）。e2e・image の build・別の OS の job は CI に任せる。長さは、一時の worktree で、作ったばかりの木と 2 回目で測って決める（2026-11-28 t-fcp8: roster は合わせて 40 秒ほど、Rust の repo は clippy の初めの build を入れて 15〜30 秒ほど）。
- 欄の形が違えば、`roster push` は流さずに断る（どこが違うかを出す）。
- 宣言とは別に、`roster push` は組み込みの確かめ `shell-var-boundary` を 1 つ持つ（2026-12-31 local-16。Director の決め）。設定では外せない（`--no-checks` の時も流れる）。中身は、[運用の「push の前の確かめ（roster push）」](/operations/#push-の前の確かめroster-push)にある。

### 手で流す重い命令と撮りの数え（`heavy`）

`roster heavy run`（[運用](/operations/#手で流す重い命令roster-heavy-run)）が型に足す script と、`roster chrome run`・`start` が数える共有の口を書く（t-mjns の段 1 の PR 2）。持ち主は DevOps Engineer メンバー（線の一覧の持ち主）。どちらも書かなければ空（script は足さず、撮りは数えない）。前のバージョンの roster は top の知らない欄を読み飛ばすので、欄を足しても壊れない。

| 欄 | 書く所 | 中身 |
|---|---|---|
| `scripts` | その repo の `.claude/roles/config.jsonc`（打った folder の git の根の物を読む） | 重い script の path の並び（repo の根からの相対。`..` と絶対の path は受けない）。`roster heavy run -- ./ci/gen.sh`・`sh ci/gen.sh`・`bash ci/gen.sh` の形が型 `script` に当たる。中で `cargo build --release`・clippy・image の build をする script を並べる（protocol.md の「script は名でなく中身で判じる」） |
| `shared-ports` | 組織の project（Director の folder。設定の `org` が真の folder）の `.claude/roles/config.jsonc`。組織が無ければ、起こした project の物 | 撮りを数える共有の口の並び（1〜65535 の整数）。Chrome の引数の手元の URL（`http(s)://127.0.0.1`・`localhost`・`[::1]`）の口がこれに在れば、`roster chrome run`・`start` は起こす前に、短い物の 30 分の数（種を合わせて 3 回まで）と load（自分の Key の始まった割り当ての内なら 50 未満、割り当ての外なら 20 未満）を見て、越えていれば起こさずに断る。通せば流した記録（`heavy-runs.jsonl`）に種 `shot` の行を書く（run は終わりの行も）。file:// と一覧に無い口（手元の試しの口・`roster figure` の写し）は数えない。名簿の Key の無い terminal（TPM メンバー・HUMAN）の撮りも数えない |

```jsonc
{
  "heavy": {
    "scripts": ["ci/build-web.sh"],
    "shared-ports": [8800, 8801, 8802, 7070, 7080],
  },
}
```

- 欄の形が違う時は、その欄を使う物だけを断る（通す向きには判じない）。`roster heavy run` は、型の表に当たる命令（cargo・vitest など）を設定を読まずに流し、並べた script を流す時だけ断る。`roster chrome` は、手元の URL の撮りを（共有の口かを決められないので）起こさずに断る。直すのは欄の持ち主で、メンバーは `roster ask devops` で頼む。

### メンバーに渡す MCP の server（`mcp`）

TPM メンバーと、roster が起こす全てのメンバーに、MCP の server を渡す（t-w78y。用語集の server の MCP を、メンバーから読むため。下の例は、用語集の正本 glossary-server の読む口）。Claude Code は、`--add-dir` の先の `.mcp.json` と settings を読まないので、roster がメンバーを起こすたびに、合わせた設定から渡す。

```jsonc
{
  "mcp": {
    "glossary-server": {
      "url": "http://127.0.0.1:8815/mcp", // host は 127.0.0.1 か localhost の http（path は書ける）
      "headersHelper": "bin/glossary-mcp-headers", // この repo の root からの path（.. で外へ出ない）。token の要らない server でも要る（空の header {} を出す file を置く）
      "deny": ["propose_term"], // 止めるツールの名（mcp__<名>__ を付けずに）
      "doc": "docs/src/mcp.md", // 設定の仕方の頁（つながらない時の警告に出す。任意）
    },
  },
}
```

- **渡し方**: `roster run-role`（メンバーを起こす命令）と `roster start` が、起こすたびに合わせた設定を読み、状態の folder の `mcp/<Key>.jsonc`（TPM メンバーは `mcp/tpm.jsonc`。中身は JSON）に Claude Code の MCP の設定（`type: "http"`・`url`・`headersHelper` の絶対の path。stdio の server は `type: "stdio"`・`command` の絶対の path・`env`）を書いて、`claude` に `--mcp-config <file>` を付ける。名簿には持たせないので、設定を直せば、前に振ったメンバーも次に起こす時から効く。**動いているメンバーは、閉じるまで前の設定のまま**（MCP を外したい時も同じ）。宣言が無ければオプションを付けない（今までのメンバーと同じ）。
- **token**: `headersHelper` は、Claude Code がつなぐ時（session の始まり・つなぎ直し）に shell で動かす命令で、`{"Authorization": "Bearer …"}` のような字の値の JSON の object を stdout に出す。token は file から読んで stdout にだけ出し、repo・設定・引数・stderr に書かない（つながらない時の警告は stderr の頭の 1 行を写すので、roster は `Bearer` の後・JWT の形・40 字以上の英数字の並びを伏せてから写す）。
- **止める**: `deny` のツールは、`--settings`（guard の hook）の `permissions.deny` に `mcp__<名>__<ツール>` として足す（roster がいつも書く `mcp__claude-in-chrome`・`RemoteTrigger`・`SendToProject`・`SendToProjectContext` と合わせる。[メンバーのあいだの決まり](/protocol/#guard-と一緒に付く-hook)）。`bypassPermissions` のメンバーでも、ツールの一覧から消える。server の名は、利用者の設定・project の `.mcp.json` の MCP の server と重ねない（roster は `--strict-mcp-config` を付けないので、同じ名の server が在ると、外へ出す字の当て（宣言した server の道具は当てない）がその道具も通す。t-24xf の review-7 の提案 5）。server の側の権限（つなぐ token の持ち主の役）と合わせて守る。server のバージョンを上げてツールの名が変わると、名で止める `deny` は外れるので、バージョンを上げる時に見直す。
- **つながらない時**: `roster start`（HUMAN の terminal で強めて出す）と `roster hello`（TPM メンバー・メンバーの名乗りの頭）が、宣言した server に `headersHelper` の header で MCP の `initialize` を送り（stdio の server は `command` を起こして標準入力に 1 行で送る。答え・時間切れ・終わりのどれでも、標準入力を閉じ、子と子が起こした process が残っていれば SIGTERM、それでも残れば SIGKILL を送り、居なくなるのを待ってから返す。標準入力が閉じても終わらない server では、この後始末で 1〜3 秒が足される。roster の命令を Ctrl-C で止めると、確かめの子には合図が届かず、標準入力が閉じても終わらない server は残りうる。読むだけ。ツールは呼ばない。`headersHelper` は 10 秒・server は 5 秒まで待つ）、つながらない物を警告の枠で出す。止めはしない（その居場所で `mcp__<名>__*` が使えないだけ）。

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚠ 警告: MCP の server につながりません: glossary-server-write
  glossary-server-write: headersHelper が 1 で終わりました: glossary-mcp-write-headers: app client の id の file が読めない: /Users/me/.config/glossary-server/writer/glossary-writer-client-id（docs/src/mcp.md）
    このメンバーの Claude Code では mcp__glossary-server-write__* の道具が使えません（ほかは動く）。
    宣言: /path/to/glossary/.claude/roles/config.jsonc の mcp.glossary-server-write（url http://127.0.0.1:8815/mcp・headersHelper /path/to/glossary/bin/glossary-mcp-write-headers）
    設定の仕方（token の置き場・server の起こし方）: /path/to/glossary/docs/src/mcp.md
  直したら roster mcp check で確かめ、メンバーを起こし直す（動いているメンバーは Claude Code の /mcp でつなぎ直せる）。
  （直すのは、設定の仕方の頁が名指すメンバー。直せないメンバーは、TPM メンバーに伝える）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

- **確かめる**: `roster mcp check` が同じ確かめをして、server ごとに「つながる」か訳を出す（0 全てつながる・宣言が無い、1 つながらない物がある）。メンバーからも打てる。訳は、`headersHelper` の file が無い・動かせない・落ちた（stderr の頭の 1 行）・出力が JSON でない、server が 401・403（token が違う・期限切れ）・ほかの status・届かない・5 秒の内に答えない・MCP の答えでない、stdio の `command` の file が無い・動かせない・答える前に終わった（stderr の頭の 1 行）・`initialize` を断った、のどれか。token の値は出さない。
- **許したメンバーにだけ渡す（`optIn`）**: `"optIn": true` の server は、ふだんのメンバーと TPM メンバーには渡さない。`roster assign <Key> … --mcp <名>` で振ったメンバーにだけ渡す（名簿の `mcp` に残り、起こし直しでも続く）。書く口（用語集の用語を直す提案を出す `glossary-server-write` など）に使う。`roles` の無い項は課題のメンバー（Software Engineer・Tech Lead・DevOps Engineer・Sustaining Engineer）にだけ、`roles` の在る項はその役にだけ付けられ（Visual Designer メンバーには、`roles` に `visual-designer` を名指した項だけ。下の「役の限り」）、`optIn` でない名・宣言に無い名は断る。起こす時も同じ照らしをする。許した名が後で設定から消えた・`optIn` でなくなった・`roles` からその役が外れた時は、その server を渡さずに起こし、`roster hello` が 1 行で知らせる（誤りで止めない）。許したメンバーの `roster hello` は「書く MCP: <名>（TPM メンバーが許した…）」の行を出す。
- **確かめる所**: `roster hello` は、そのメンバーに渡す server だけを確かめる（許していない `optIn` の server の headersHelper は動かさない。書く利用者で login するため）。`roster start` と TPM メンバーの `roster hello` は、`optIn` の server を確かめない。`roster mcp check` は、`optIn` の server を「許したメンバーだけに渡す。確かめていない」と出し、`roles` の在る項のうち打った人の役に無い物（TPM メンバーと HUMAN の terminal では `roles` の在る項の全て）を「役の限りの外なので、確かめていない」と出す（どちらも headersHelper・command を動かさない）。`--with-opt-in` を付けた時だけ、全ての項を確かめる（メンバーからは打てない。DevOps Engineer メンバーと HUMAN の terminal は打てる）。
- **stdio の server（`command`・`env`）**: `url`・`headersHelper` の代わりに `command`（この repo の root からの path。`..` で外へ出ない。在る file は symlink を解いた先も repo の中。引数は取らないので、要る物は file の中か `env` に書く）と `env`（`{ "<英大文字・数字・_ の名>": "<1 行の字。NUL を含まない>" }`。任意）を書くと、Claude Code がメンバーごとに子の process で起こし、標準入出力で話す（AI-136）。`url`・`headersHelper` と一緒には書けない（`env` も `command` の在る項だけ）。`deny`・`doc`・`optIn`・`protect`・`roles` は http の server と同じ（`protect` の在る項は、Bash・Monitor でその `command` を動かす形も、`headersHelper` と同じく止める）。

```jsonc
{
  "mcp": {
    "blender": {
      "command": "scripts/blender-mcp",
      "env": { "BLENDER_MCP_HOST": "127.0.0.1", "BLENDER_MCP_PORT": "9876" },
      "optIn": true,
      "roles": ["visual-designer"],
    },
  },
}
```

- **役の限り（`roles`）**: `"roles": ["visual-designer"]` のように、渡してよい役を 1 つ以上書く（書けるのは `software-engineer`・`tech-lead`・`devops-engineer`・`sustaining-engineer`・`visual-designer`）。役は 2 か所で照らす。許す時（`roster assign … --mcp <名>`）は、`roles` に無い役への許しを断る（Visual Designer メンバーには、`roles` に `visual-designer` を名指した項だけを許せる）。起こす時（`roster run-role`・`roster hello`）は、名簿に許しが残っていても、`roles` にその役が無ければ渡さない（設定の `roles` を狭めれば、前に許したメンバーにも次に起こす時から渡らない。`optIn` の項から `roles` を消すと、課題のメンバーの 4 つの役だけの物に戻り、前に許した Visual Designer メンバーには渡らない）。`roles` の在る項は TPM メンバーと `roster start` にも渡さず、確かめない。書かなければ役を限らない（今までどおり）。
- **守る file（`protect`）**: `"protect": ["~/.config/glossary-server/writer/glossary-writer-password", …]`（`~/` か `/` で始まる path）。どのメンバーでも次の 2 つで止める。DevOps Engineer メンバーの Bash だけは通す（秘密を扱う）。
  - Bash・Monitor: guard が、命令の文字列にその file の名があれば止め、その server の headersHelper（stdio の server は command）を動かす形も止める（直す・見る命令は通す）。
  - Read・Edit: `--settings` の `permissions.deny` に `Read(<path>)`・`Edit(<path>)` を足す（絶対の path は `//` を頭に）。
  Claude Code が MCP をつなぐ時に動かす headersHelper は Bash を通らないので、許したメンバーの書く口は止まらない。**止めきれない**: guard は命令の文字列を調べるので、書き方を替えれば回れる（間違えて読む・動かすのを止める守り）。メンバーの外の process（HUMAN の terminal など）も止めない。

## メンバーを動かす CLI（`cli`・任意）

メンバーの欄（`software-engineer`・`tech-lead`・`devops-engineer`・`staff-engineer`・`visual-designer`・`auditor`・`managing-editor`）に、そのメンバーを動かす CLI を書ける（AI-82）。書かなければ Claude Code。Codex CLI で起こせるのは今は Staff Engineer メンバーだけで、ほかの欄に `codex` を書くと、起こす命令が断る（Managing Editor は、サブエージェントの守りが Codex に無いので Claude Code だけ。AI-141）。

| 欄 | 値 | 書かなければ |
|---|---|---|
| `cli` | `claude`（Claude Code）か `codex`（Codex CLI） | `claude` |
| `codexModel` | Codex の model の id（`cli` が `codex` の時だけ読む。`claude-` で始まる id は断る） | Codex の置き場の設定の既定 |
| `codexEffort` | Codex の effort（同じく `codex` の時だけ読む） | Codex の置き場の設定の既定 |

```jsonc
{
  "staff-engineer": {
    // Claude Code で起こす時の model・effort（今までどおり）
    "model": "claude-opus-5-5",
    "effort": "high",
    // レビューのメンバーを Codex で起こす
    "cli": "codex",
    "codexModel": "gpt-6-sol",
    "codexEffort": "high",
  },
}
```

- `model`・`effort`・`permissionMode`・`compactWindow` は、今までどおり Claude Code の物。Codex の model と effort は別の欄に書く（オプションと環境変数は無い）。
- **課題ごとに名指す**: レビューのメンバー（Staff Engineer メンバー）は、TPM メンバーが `roster review cli <課題の Key> codex|claude` で課題ごとに名指せる（[決まり](/protocol/#staff-engineer-メンバー)）。決まる順は、名指し → 設定の `staff-engineer.cli` → `claude`。名指しは、次に Staff Engineer メンバーを起こす時から効く（動いているメンバーは替えない）。落ちた課題のメンバーを起こし直しても、名指しは残る。`roster close` で課題のメンバーを閉じると、名簿の行と一緒に消える（続けるなら打ち直す）。
- **Codex の置き場**: Codex で起こすには、起こす命令を打つ session（`roster assign` なら TPM メンバー、`roster ask review` なら課題のメンバー）の環境に `CODEX_HOME`（Codex の置き場の folder）が要り、その下に login の印（`auth.json`）が要る（roster は在るかだけを見て、中は読まない）。どちらかが無ければ、メンバーを起こさずに HUMAN の手を 1 行で出して止まる（`CODEX_HOME` が無い時に、Codex の既定の `~/.codex` へ黙って落ちない）。roster の命令が連携の道具の core を起こす時も、`CODEX_HOME` は core へ渡す（決まりの「どの core か」）。
- **このバージョンで Codex で起こせるのは、Staff Engineer メンバーだけ**（役割の手順書を Codex CLI に読み替える表を持つ役割だけ。[決まり](/protocol/#codex-cli-のメンバーの-hook)）。ほかの役割の欄に `cli: "codex"` を書くと、その役割のメンバーを起こす命令が、起こさずに止まる（「Codex で起こせるのは Staff Engineer メンバーだけです」）。Claude Code のメンバーの動きは変わらない。
- **Codex の使った量と上限**: Codex CLI のメンバーの使った量（トークンの数）は、Claude Code と同じに castlist へ送る（額は OpenAI の API の値段で直した目安。Claude Code の額と同じく、契約で払う額ではない）。Codex の 5 時間の枠か 1 週の枠が 80% 以上（戻る時刻が先）なら、Staff Engineer メンバーを起こす命令は、その回を Claude Code で起こして 1 行で知らせる。動いているメンバーの枠が尽きたら（100% 以上か、Codex が枠で turn を断った時）、台帳に書いて TPM メンバーに知らせる。枠切れで止まったレビューのメンバー（Codex は誤りの turn で手を止めた時の hook を呼ばない）は、TPM メンバーの側の命令と `roster ask review` が見つけて、Claude Code で起こし直す（[決まり](/protocol/#codex-cli-のメンバーの-hook)）。設定する欄は無い。

## model などの既定の環境変数（任意）

shell の profile などで書くと、すべての project・すべてのメンバー（TPM メンバーを含む）の model・effort・permissionMode の既定になる。compactWindow（`ROSTER_COMPACT_WINDOW`）だけは、TPM メンバーには効かない。

| 環境変数 | 決める物 | 例 |
|---|---|---|
| `ROSTER_MODEL` | `--model` | `claude-fable-5-2` |
| `ROSTER_EFFORT` | `--effort` | `high` |
| `ROSTER_PERMISSION_MODE` | `--permission-mode` | `bypassPermissions` |
| `ROSTER_COMPACT_WINDOW` | 自動の圧縮の窓（メンバーの Claude Code の `CLAUDE_CODE_AUTO_COMPACT_WINDOW`） | `200000` |

欄ごとに、次の順で先に値がある物を使う（空の字は書かなかったものとみなす）。

| 順 | どこ | 効くメンバー |
|---|---|---|
| 1 | 命令のオプション（`roster assign --model`・`roster assign --compact-window`・`roster audit start --compact-window` など。Sustaining Engineer メンバーは `.claude/dependabot/config.jsonc` に書いた欄を `/dependabot-triage` がオプションにする） | その 1 回 |
| 2 | `.claude/roles/config.jsonc` のメンバーの欄 | Software Engineer・Tech Lead・DevOps Engineer・Staff Engineer・Visual Designer・Auditor・Managing Editor |
| 3 | 環境変数 `ROSTER_MODEL`・`ROSTER_EFFORT`・`ROSTER_PERMISSION_MODE`・`ROSTER_COMPACT_WINDOW` | すべて（TPM メンバーを含む。`ROSTER_COMPACT_WINDOW` は TPM メンバーを除く） |
| 4 | コードの既定（TPM メンバー・Software Engineer メンバー・Tech Lead メンバー・Sustaining Engineer メンバーは Opus 5.5・medium、DevOps Engineer メンバーは Opus 5.5・low、Staff Engineer メンバーは Opus 5.5・high、Visual Designer メンバーは Opus 5.5・medium、Auditor は Fable 5.2・high、Managing Editor は Opus 5.5・medium、どれも `bypassPermissions`。compactWindow はどれも空） | すべて |

```sh
# ~/.zshrc など
export ROSTER_MODEL=claude-fable-5-2
export ROSTER_EFFORT=medium
```

- model は、どこに書いても `claude-` で始まる id（`claude-opus-5-5` など）にする。`opus`・`sonnet`・`haiku`・`opus[1m]` などの別名は、`roster start`・`roster assign`・`roster audit start`・`roster hello` が、どこから来た値か（`--model`・`config.jsonc の <役割>.model`・`$ROSTER_MODEL`）を添えて断る（起こした model を castlist に残す時、別名では何の model か決まらないため）。
- compactWindow は、`roster run-role` がメンバーの Claude Code の環境変数 `CLAUDE_CODE_AUTO_COMPACT_WINDOW` にして渡す（自動の圧縮が始まる文脈の長さ。トークンの数）。どこにも無ければ渡さず、起こした側（TPM メンバーの terminal）から受け継いだ値も消す。castlist のラベル `tpm.compact-window` は、roster が渡した値だけになる。
- compactWindow は、200000 以上の整数（数字だけ。`config.jsonc` では `200000` の数でも書ける）だけを受ける。Claude Code の下限は 100000 だが、窓を 200k より下げるとメンバーの賢さが落ちうる（t-ytmq の result-1）ので、roster が止める。ほかの字（`200k` など）・小さい数は、`roster assign`・`roster audit start`・`roster member add`・`roster ask review` が、どこから来た値か（`--compact-window`・`config.jsonc の <役割>.compactWindow`・`$ROSTER_COMPACT_WINDOW`）を添えて断る（Claude Code は使えない値を黙って無視するため）。
- TPM メンバーの窓は替えない。`roster start` は `ROSTER_COMPACT_WINDOW` を読まず、TPM メンバーの claude に窓を渡さない（書いてあれば、ほかの `ROSTER_*` と同じく 1 行の頭に写し、TPM メンバーが起こすメンバーに届ける）。
- repo のメンバー（`roster member add`。役割は Software Engineer）は `software-engineer` の欄を、Staff Engineer メンバーは `staff-engineer` の欄を読む（Staff Engineer メンバーは、`software-engineer` の欄に書いても受けない）。
- `roster start` は環境変数を読んで、起こす claude（`--print` の 1 行）の `--model`・`--effort`・`--permission-mode` に入れる。TPM メンバーが名乗る `roster hello` も同じ値を状態の `model` に出す（effort は、Claude Code が入れる `$CLAUDE_EFFORT` があればそれ）。
- `roster start` は、書いてある環境変数を、起こす claude の環境変数にも入れる（`--print` の 1 行では頭の `PATH=…` の隣）。`roster assign` は TPM メンバーの居場所で動き、TPM メンバーの Claude Code の環境変数を読むので、profile で export した値も、`ROSTER_MODEL=… roster start` のように起こすときだけ付けた値も、TPM メンバーとメンバーの両方に効く。

## ページの置き場の環境変数（任意）

`roster page put`・`roster page path`・`roster page list`・`roster page import`・`roster page delete` と `roster file put`・`roster file path`・`roster file list`・`roster file delete` が使う、置き場（[メンバーのあいだの決まり](/protocol/#ページの置き場)）の URL と、控えの folder。置き場は roster を動かす環境に 1 つで、project をまたいで同じなので、`.claude/roles/config.jsonc` には書かない。替えるのは、置き場の container の port を替えたときだけ。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_PAGES_DIR` | 控えの folder（置いた・読んだページと file を roster を動かす環境に写す所。前の置き場の folder と同じ） | `$XDG_DATA_HOME/roster/pages`（`$XDG_DATA_HOME` も無ければ `~/.local/share/roster/pages`） |
| `ROSTER_PAGES_URL` | ページの置き場（artifact-shelf）の URL（container の port の publish と同じにする） | `http://127.0.0.1:8801` |
| `ROSTER_MESSAGES_URL` | 送った記録の写し（PutMessage）を置く先、メッセージの記録のサーバー（message-records。前の名 pagetray の 3.0.0 から）の URL。AI-59 で、ページと file は artifact-shelf（8801）に、メッセージの記録は pagetray（今の名 message-records。8806）に分かれた。`ROSTER_PAGES_URL` には倣わない | `http://127.0.0.1:8806` |

- `roster` は置き場（artifact-shelf）とメッセージの記録（message-records。前の名 pagetray）に、pagetray 1.0.0 からの API（`/api/…`。artifact-shelf は同じ道と JSON を引き継いだ）で頼む。頼むのは、定義から生成した client（[開発](/development/#生成した-clientcastlistmessage-records-の定義から)）。ページの本文と file の中身だけは URL の手の道なので、curl で取る（`roster page path`・`roster file path`・取り込みの見比べ）。
- 置き場が応えなければ、頼む物の答えで「置き場が応えません」と出る。呼ぶ操作を持たない古いバージョンの置き場（`NotFound` でない 404。`UnknownOperationException` か誤りの型の無い 404）なら「置き場が、この roster の呼ぶ操作を持たない」と出る（[運用](/operations/#バージョンを上げる)）。
- 頼む物はどれも 1 度だけ送り（送り直さない）、10 秒まで待つ。`AWS_MAX_ATTEMPTS` などの `AWS_*` の環境変数と `~/.aws/config` は読まない。

## セッションの台帳（castlist）（任意）

セッションの台帳（別の repo の [castlist](https://uraitakahito.github.io/castlist/)）は、Claude Code の session 1 つ（TPM メンバー・メンバー・Auditor）と人の HUMAN を、それぞれセッションとして残す、roster と同じ host の中だけのサーバー。誰が誰を起こしたか・どの model と effort で動いたかを、Auditor が後から引く。`roster` が何をいつ送るかは、[メンバーのあいだの決まりの「セッションの台帳（castlist）」](/protocol/#セッションの台帳castlist)にある。

- project の folder の `.claude/roles/config.jsonc` に `"castlist": "http://127.0.0.1:8802"` を書くと、`roster` が castlist に送る。直下の folder の設定に書いた値は読まない（連携と同じ）。
- 書かなければ、`roster` は castlist に何も送らない。`roster start`（stderr。terminal で `NO_COLOR` が無ければ赤の太字）と `roster hello`（出力の頭）が、枠で囲んだ警告を出す（止めない。直下の folder の設定にだけ書いた時は、読まないことも書く）。警告を消すには `castlist` を書く（`roster start` は、写す元が見つかれば `w` で書ける。[環境の手続き](#環境の手続き)）。hook の命令（`roster castlist session-start`・`roster castlist session-end`）はどのメンバーにも付くが、何もしない。メッセージの受け手の名に入る起こしの id は、castlist を設定した時だけ名簿に書かれるので、設定していない project では、同じ Key で起こし直したメンバーが、前のメンバー宛てで残っていた物を受け取る（Key が違うメンバーには届かない。[メンバーのあいだの決まり](/protocol/#届け違い)）。castlist を読む命令（`roster castlist find` など。[メンバーのあいだの決まり](/protocol/#監査の検索を読む)）は、設定していないと言う 1 行で止まり、`roster incident timeline` はセッションの欄を出さない。
- 環境変数 `ROSTER_CASTLIST_URL` があれば、設定の値より先に使う（試験と、port を替えた時のため）。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_CASTLIST_URL` | castlist の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`） | 設定の `castlist`。それも無ければ、castlist に何も送らない |
| `ROSTER_CALLBOARD_URL` | 画面のサーバー（lightboard。変数の名は前の画面のサーバー callboard の名のまま）の URL（同じ形）。`roster castlist …` と `roster incident timeline` が出す、セッションのパネル（時系列の画面）の URL の頭になる（roster は画面のサーバーに何も送らない） | `http://127.0.0.1:8803` |

- `roster` は castlist に、castlist 1.0.0 からの API（`/api/…`）で送る。送るのは、定義から生成した client（[開発](/development/#生成した-clientcastlistmessage-records-の定義から)）。
- `roster report review`・`roster report done`・`roster report merged`・`roster report incident` は、仕事の出来事を castlist の仕事の表（castlist 3.1.0 から）にも送る。送れなかった行は状態の folder の `work/pending.jsonc` に控えて後で送り直し、castlist が断った行は `work-refused.jsonl` に残す（[メンバーのあいだの決まり](/protocol/#仕事の出来事)）。
- 状態 wait の字（待ち）も、替えるたびに castlist の待ちの表（castlist 6.2.0 から）に送る。字は秘密の決まった形を伏せてから送るが、走査が見つけるのは決まった形だけで、形の決まっていない秘密は見つけない（[メンバーのあいだの決まり](/protocol/#待ち)）。
- session の登録のラベルに、`$CLAUDE_CODE_AUTO_COMPACT_WINDOW` が空でなければ、その値を `tpm.compact-window` として付ける。
- session の登録のラベルに、`tpm.code-mode` を付ける（`$CLAUDE_CODE_EXPERIMENTAL_CODE_MODE` がちょうど `1` なら `on`、ほかは `off`。roster は `1` しか渡さない。利用者が自分の settings に `true` などで書いた会話は、Claude Code が Code Mode と読んでも `off` に残る）。
- **ツールの呼びの計測**（castlist 3.2.0 から。AI-60）: castlist を設定した時だけ、`roster run-role` が起こすメンバーの Claude Code に、OTLP の logs を castlist の `POST /v1/logs` へ送らせる。付けるのは `CLAUDE_CODE_ENABLE_TELEMETRY=1`・`OTEL_LOGS_EXPORTER=otlp`・`OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/json`・`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=<castlist>/v1/logs`・`OTEL_METRICS_EXPORTER=none`・`OTEL_TRACES_EXPORTER=none` で、起こす環境と `--settings` の `env` の両方に書く（`--settings` の `env` が環境より先に効くため）。会話の中身・命令・ツールの引数を送るオプション（`OTEL_LOG_USER_PROMPTS` など 6 つ）は `0`、beta の計測（`ENABLE_BETA_TRACING_DETAILED` など）と、利用者の settings の `env` から混ざりうるほかの送り先・header・属性（`OTEL_EXPORTER_OTLP_ENDPOINT`・`OTEL_EXPORTER_OTLP_HEADERS`・`OTEL_EXPORTER_OTLP_LOGS_HEADERS`・`OTEL_RESOURCE_ATTRIBUTES`）は空にして、利用者の環境や settings に何があっても送らない（Claude Code 2.1.340 で、空の字が header と属性を消すことを確かめた）。起こす環境から、ほかの `OTEL_*` は外す。castlist は受けた出来事のうちツールの名・model の名・数だけを残す（[castlist の API](https://uraitakahito.github.io/castlist/api.html)）。メンバーの Bash の子の process には、`OTEL_*` は渡らない（Claude Code が外す）。castlist を設定していない project では何も付けない。
- **Code Mode で起こす**: `roster assign <Key> … --code-mode` で振ったメンバーだけを、`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` で起こす（名簿の `codeMode` に残る）。動いているメンバーには効かない（`roster assign` が 1 行で知らせ、名簿も替えない）。Code Mode にするなら、閉じてから `--code-mode` を付けて振り直す。`--code-mode` を付けずに振り直したメンバーは、ふだんの形で起きる（前の振りから続かない。前のメンバーが Code Mode だった時は、`roster assign` が「外して起こした」の 1 行を出す）。Staff Engineer メンバーには付けられない（`roster assign --role staff-engineer --code-mode` は断る）。`claude -p` では Code Mode は効かない。
- 起こす前（`roster start`・`roster assign`・`roster audit start`・`roster hello`）に `/healthz` を見て、castlist が応えなければ起こさずに止まる（[運用](/operations/#セッションの台帳castlist)）。
- 送る物はどれも 1 度だけ送り（送り直さない）、書く要求と監査の検索は 6 秒まで、`/healthz` は 1 秒まで待つ。`AWS_MAX_ATTEMPTS` などの `AWS_*` の環境変数と `~/.aws/config` は読まない。
- 前のバージョンの設定の欄 `api`（生成した client で送るかの選び）は、もう無い。残っていても、どんな値でも読み飛ばす（消してよい）。

### castlist の frame に足す設定（castlist-frame）（任意）

castlist 5.1.0 から、castlist は使用量・出来事・仕事の表を、列の説明の付いた frame（`GET /api/frames/usage`）で返す。frame に書く link の先は、castlist の環境変数で決まる（castlist の docs の「[動かす](https://uraitakahito.github.io/castlist/run.html)」）。roster は、その値を project の設定に持ち、castlist を作る 1 行に `-e` で渡す（HEXASCOPE-9）。

```jsonc
{
  "castlist": "http://127.0.0.1:8802",
  "castlist-frame": {
    "glossary-url": "http://127.0.0.1:8826",
    "links": {
      "key": [
        {
          "url": "http://127.0.0.1:8803/messages/tasks/{key}",
          "label": { "ja": "メッセージの記録", "en": "Messages" },
        },
      ],
    },
    "agent-docs-url": "https://uraitakahito.github.io/roster/agents.json",
  },
}
```

| 欄 | castlist の環境変数 | 値 |
|---|---|---|
| `glossary-url` | `CASTLIST_FRAME_GLOSSARY_URL` | 用語集の道具の口（`http://` か `https://` で始まる、空白の無い字）。開くのは見る人のブラウザなので、host の口で書く |
| `links` | `CASTLIST_FRAME_LINKS` | 列の名ごとの link の型（JSON の object。roster が 1 行の JSON にして渡す） |
| `agent-docs-url` | `CASTLIST_FRAME_AGENT_DOCS_URL` | agent type の解説の JSON の URL（同じ形）。castlist 5.2.0 から、castlist が起きた時と 10 分ごとに読み、使用量の frame の agent type の列に解説を添える（読むのは castlist の container なので、container から届く URL を書く） |

- 欄はどれも任意で、書いた欄だけを渡す。知らない欄・形の違う値（URL でない字・object でない `links`）は、設定を読む時に誤りで止まる。値の細かい形（path の有無・`https` だけか）は castlist が起きる時に見て、合わなければ castlist が起きない（`roster castlist upgrade` は、写しで試す段で落ちて、本物に触らずに断る）。
- 渡す所は 2 つ: `roster setup` が作る castlist・`roster castlist upgrade` が作り直す castlist（[運用](/operations/#castlist-のバージョンを上げる)）。`-e` は image の参照の前に並ぶ。
- 直下の folder の設定に書いた値は読まない（`castlist` と同じ）。
- **値を替えた時**: 動いている castlist には効かない（環境変数は container を作る時に決まる）。次に `roster castlist upgrade` が作り直す時に、設定の値になる（今の container と値が違えば、命令が名を出す）。バージョンを上げずに値だけを替える命令は無いので、すぐ替えるなら、HUMAN が castlist を止めて消し、`roster setup` で作り直す（data は volume に残る。`roster setup --check` は、状態と、打つ 1 行（`roster setup`）を出し、container を作る行は出さない）。

## 画面のサーバーに渡す値（board）（任意）

`roster setup` が画面のサーバー（今は lightboard。[運用](/operations/#新しい環境の準備roster-setup)の段 7）を作る時に、1 行に `-e` で渡す値。書かなければ、今までどおり作る（t-5f7p）。

```jsonc
{
  "board": {
    "exchanges-since": "2026-11-28T08:21:46Z",
    "actions-stopwatch-url": "http://actions-stopwatch.box:8809",
    "sign-model-file": "/Users/<名>/models/sign.glb",
    "skins-dir": "/Users/<名>/lightboard-skins",
  },
}
```

| 欄 | 渡す環境変数 | 中身 |
|---|---|---|
| `exchanges-since` | `<頭>_EXCHANGES_SINCE` | 返事の先を付け始めた時刻（秒までの UTC。`2026-11-28T08:21:46Z` の形。暦に無い日・24 時は、画面のサーバーが起きる時に断るので、設定を読む時に止める）。書かなければ作る時刻（新しい環境には前の頼みが無いため）。前から動いている環境で作り直す時に、値が作る時刻に戻ると、それより前の、返事の無い頼みが課題の一覧の返事待ちに出なくなるので、その環境の値を書く（[運用](/operations/#画面のサーバーlightboard)の「返事の先を付け始めた時刻」） |
| `actions-stopwatch-url` | `<頭>_ACTIONS_STOPWATCH_URL` | actions-stopwatch の聞く先（`http://<名>.box:<port>`。口は 1〜65535 で省かない。読むのは画面のサーバーの container なので、container の名で引く URL を書く。host の `127.0.0.1` は container の中では container 自身） |
| `sign-model-file` | `-v <file の在る folder>:/etc/lightboard-sign:ro` と `<頭>_SIGN_MODEL_FILE=/etc/lightboard-sign/<file の名>` | 現況の図の看板のモデル（lightboard の GitHub の台座の真上に浮かべる 3D のモデル。lightboard 1.36.0 から読める）の、手元の `.glb` の file（`/` で始まる絶対の path。`~` は開かないので使えない。`:`・`,` は `-v` の区切りなので含めず、名に `=` を含めない。`/` の直下・`..` の段は断る）。読み方と限り（8 MiB まで・三角 5 万まで など）は lightboard の [起こし方の「看板のモデル」](https://uraitakahito.github.io/lightboard/run.html#看板のモデル)。lightboard も roster も、モデルの file を配らない。作る時に file が在る時だけ、file の在る folder を読むだけで mount して渡す（無い folder の `-v` では container ごと起きないため）。無ければ渡さず、`roster setup` が段 7 の行に注を 1 行出す（看板のモデルは描かれない）。folder ごと mount するので、folder にはほかの人に見せてよい物だけを置く。folder を mount するのは、Apple の container で file 1 つの mount を確かめていないため（t-c53r と同じ） |
| `skins-dir` | `-v <folder>:/etc/lightboard-skins:ro` と `<頭>_SKINS_DIR=/etc/lightboard-skins` | スキン（現況と時系列の図の見た目をまとめて替える 1 組: 役割の色と形・図の割り当て・看板のモデル。lightboard 1.36.0 から読める）を置いた、手元の folder（形は `/` で始まる folder の絶対の path。`~` は使えない。`:`・`,` は含めない。`/` だけ・`..` の段・後ろの空白は断る）。直下の folder 1 つがスキン 1 つで、書き方と限りは lightboard の [起こし方の「スキン」](https://uraitakahito.github.io/lightboard/run.html#スキン)。lightboard も roster も、スキンを配らない。作る時に folder が在る時だけ、読むだけで mount して渡す（無い folder の `-v` では container ごと起きないため）。無ければ渡さず、`roster setup` が段 7 の行に注を 1 行出す（設定の画面のスキンは「標準」だけになる）。folder ごと mount するので、ほかの人に見せてよい物だけを置く |
| `github-mark-dir` | 渡さない | **古い欄**。前のバージョンの紋の看板に描いた GitHub の mark の SVG を置いた folder（形は `/` で始まる folder の絶対の path で、今までどおり見る）。lightboard 1.36.0 で紋の看板を外し、`<頭>_GITHUB_MARK_FILE` を読まないので、roster は書いてあっても渡さず、`roster setup` が段 7 の行に古い欄の注を 1 行出す（誤りにしない訳は下の `four-keys-url` と同じ）。設定から消してよい（lightboard 1.35.0 までに戻すなら、先に roster を戻してから書く） |
| `four-keys-url` | 渡さない | **古い欄**。four-keys の聞く先（形は上と同じ）。lightboard 1.17.0 は Four Keys の画面を four-keys-view に移し、`<頭>_FOUR_KEYS_URL` を読まないので、roster は書いてあっても渡さない（AI-114）。欄は受け、形も今までどおり見て、`roster setup` が段 7 の行に古い欄の注を 1 行出す。誤りにしないのは、設定と roster のバージョンを揃えて替える順の縛りを作らず、戻しも易しくするため。設定から消してよい |

- `<頭>` は画面のサーバーの環境変数の頭で、今の lightboard では `LIGHTBOARD`（`cli/src/board.ts` の表の `envPrefix`）。
- 上の帯から stopwatch-view を開く link の頭（`<頭>_STOPWATCH_VIEW_LINK_URL=http://127.0.0.1:8820`。lightboard 1.10.0 から）と four-keys-view を開く link の頭（`<頭>_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821`。lightboard 1.16.1 から）と、上の帯と時系列の画面のセッションのパネルから token-usage-view を開く link の頭（`<頭>_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822`。lightboard 1.19.0 から）と、上の帯から local-issues-view を開く link の頭（`<頭>_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823`。lightboard 1.24.0 から）と machine-metrics-view を開く link の頭（`<頭>_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824`。lightboard 1.31.1 から）と resource-scheduler-view を開く link の頭（`<頭>_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825`。lightboard 1.38.0 から）と glossary-view を開く link の頭（`<頭>_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826`。lightboard 1.40.0 から）は、この欄に無く、いつも渡す（heptascope・authzdesk の link と同じく、入れていない環境でも出る。[運用](/operations/#画面のサーバーlightboard)の「link の頭」）。
- 任意の聞く先の actions-stopwatch は、書いた時だけ lightboard に渡す（入口の確かめ（段 10）は `/api/home` の必ず要る 3 つを 1 つずつ見るので、任意の物が通っても、必ず要る物の落ちを見逃さない）。
- 知らない欄・形の違う値は、設定を読む時に誤りで止まる。
- 直下の folder の設定に書いた値は読まない（`castlist` と同じ）。
- **値を替えた時**: 動いている画面のサーバーには効かない（環境変数は container を作る時に決まる）。次に `roster setup` が作る時に効く。バージョンを上げる時の 1 行は、今の container の `-e` と `-v`（mount）を写すので、この値ではなく、その環境の値になる。ただし `sign-model-file`・`skins-dir` の mount（`-v`）と `<頭>_SIGN_MODEL_FILE`・`<頭>_SKINS_DIR` は写す物でなく、作る 1 行が設定から作るので、バージョンを上げる時も設定の値になる（今の container に無くても作る 1 行の値で渡し、file の名を替えた後も今の container の前の名に替えず、file を消した後は今の container に在っても写さない）。この mount は手で足さない（設定に書く）。1.35.0 までの紋の看板と床の置物の `-e`（`<頭>_GITHUB_MARK_FILE`・`<頭>_MODEL_FILE`）と mount（`/etc/lightboard-assets`・`/etc/lightboard-model`）も、1.36.0 から読まないので写さない。それ以外に手で足した mount は、バージョンを上げる 1 行に写る（local-62）。

## 開発の Four Keys（four-keys）（任意）

[four-keys](https://uraitakahito.github.io/four-keys/) は、デプロイの頻度・変更のリードタイム・変更障害率・復元時間を数える、roster と同じ host の中だけのサーバー（別の repo。AI-55）。`roster` は、手元で container を起こした時（`roster infra run <env> -- container run …` と `roster setup`）に、「どの image が・いつ動き始めたか」を four-keys に送る。障害は `roster` でなく、four-keys の CLI（`four-keys incident open|close`）で記す（[メンバーのあいだの決まり](/protocol/)の「思わぬ出来事」）。

- project の folder の `.claude/roles/config.jsonc` に `"four-keys": { "url": "http://127.0.0.1:8807", "envs": ["heptascope", "lightboard"] }` を書くと、`envs` に名指した環境の起こし直しだけを送る（local-27）。書かなければ何も送らない（警告も出さない）。直下の folder の設定に書いた値は読まない（castlist と同じ）。組織の設定からも重ねて読まないので、命令を打つ project の folder ごとに書く（組織の folder と班の folder の両方で命令を打つなら、両方に書く）。
  - URL の字だけの前の形（`"four-keys": "http://127.0.0.1:8807"`）も読むが、どの環境も送らない（roster を道具として使う別の機械で、その機械の four-keys に roster の基盤の起こし直しを送らないため）。`roster setup --check` は、この形の時に注を 1 行出す。
  - 名指していない環境の起こし直しは、送らず、溜めず、`four-keys-refused.jsonl` にも書かない。命令の出力に「four-keys に送らない: <環境> は four-keys の envs に無い」の 1 行を出す（終了コードは替えない）。`envs` を替える前に溜めた物のうち、名指していない環境の物は、次に送る時に送らずに外す。
  - 環境の名は、`roster infra run <env>` の `<env>`・`roster setup` の段の環境（`artifact-shelf`・`pagetray`（message-records）・`lightboard`・`local-issues`）・`roster castlist upgrade` の `castlist-upgrade`。`roster four-keys backfill --dry-run` は、送らない物の数と環境の名も出す。
- 送るのは、`container run` で `-d` が在り `--rm` が無く、ghcr の image（`ghcr.io/<owner>/<名>` に tag か digest の付いた物）を起こして、終了コードが 0 だった物だけ（一度きりの run と、ghcr でない image は送らない）。
- デプロイの id は `roster:<infra.jsonl に書いた時刻>:<環境>`。2 度送っても four-keys が 1 件にする。
- 過去の起こし直し（four-keys を設定する前の物）は、`roster four-keys backfill` が infra.jsonl の行を同じ絞り（`envs` の名指しも）と同じ id で送る（生きた送りの後に打っても、2 度打っても 1 件。`--dry-run` で送る物を並べる）。溜めには入れず、four-keys が応えなくなった所で止まる（起こしてから打ち直す）。
- 送りは命令を止めない: 1 度だけ送り、2 秒まで待つ。届かなければ（応えない・503）、状態の folder の `four-keys-outbox/` に 1 件 1 file で溜め、次に送る時に先に（動き始めた順で）送る。four-keys が断った物（repo を足していない 404 など）は溜めず、`four-keys-refused.jsonl` に残す（repo を足した後に `roster four-keys backfill` で送り直せる。同じ id なので 2 件にならない。だから初めは、four-keys に `four-keys repo add` で repo を足してから、設定に URL を書く）。どちらの時も stderr に 1 行出し、命令の終了コードは替えない。送りの道の誤り（client を作れない・溜めの file を読めない）でも、命令は止めない。
- 環境変数 `ROSTER_FOUR_KEYS_URL` があれば、設定の URL より先に使う（送る環境は、その時も設定の `envs` で決める）。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_FOUR_KEYS_URL` | four-keys の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`） | 設定の `four-keys`。それも無ければ、何も送らない |

## ローカルの課題（local-issues）（任意）

[local-issues](https://uraitakahito.github.io/local-issues/) は、ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場（別の repo。AI-119）。roster は、外へ出す字の当て（[メンバーのあいだの決まり](/protocol/#守りごとの細目)の「ローカルの課題の字を外へ出す命令」。MCP の道具・字を外へ送る道具の入力と、GitHub の Issue へ書く記録も）で local-issues の `CheckOutbound` を呼ぶ。設定の `mcp` 欄で宣言した server の道具は当てない。設定の欄は無く、既定の口（`http://127.0.0.1:8811`。local-issues の container `local-issues.box` の host の口）を使う。local-issues が応えない間は、外へ出る命令を全て止める（`git commit` と読むだけの命令は止めない）。出してよい owner の一覧を書く `roster task allow-owners` は、口でなく container の中の CLI を `container exec local-issues.box` で打つ（container の名は替えられない）。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_LOCAL_ISSUES_URL` | local-issues の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`。ほかの形なら、外へ出す命令を guard が止める） | `http://127.0.0.1:8811` |

## メッセージを配る道

メンバーどうしのメッセージは、いつも NATS JetStream（[運用](/operations/#メッセージキューnats)）で配る。連携の道具（herdr）は、メッセージを運ばない。project ごとに選ぶ所は無い（roster を使う project では、NATS が動いていること）。

- `.claude/roles/config.jsonc` の `messages` に書けるのは `"nats"` だけで、書いても書かなくても同じ。前のバージョンの `"cmux"` が残っていると、設定の誤りで止まり、その行を消すよう言う。
- `roster start` と `roster assign` は、起こす claude に、メッセージを渡す hook（`roster mail …`）をいつも付ける。前のバージョンで起こした、hook を持たないメンバー宛ての物も NATS に置かれ、そのメンバーの `roster inbox` と送る前の検査が、命令の結果に本文を出す。
- 届き方・送る前の検査・状態の folder の file は、[メンバーのあいだの決まり](/protocol/#メッセージを-nats-で配る道)。確かめ方と戻し方は、[運用](/operations/#届くことを確かめる戻す)。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_NATS_URL` | NATS の URL（container の port の publish と同じにする） | `nats://127.0.0.1:4222` |

## Dependabot の設定

Dependabot の skill を使う project では、`.claude/roles/config.jsonc` の `skill-sets` に `"dependabot"` を書き、次の 2 つを置く。`/tpm` の起動では Dependabot の PR を見ない。HUMAN が言ったときに TPM メンバーが `/dependabot-triage` を呼ぶ。skill セットを書かなければ `/dependabot-triage` は使えない。skill セットを書いても 2 つが無いと `/dependabot-triage` と `/sustaining-engineer` は止まる。

### `.claude/dependabot/config.jsonc`

`/dependabot-triage`・`dependabot-scan`（`/dependabot-triage` が PR の表を作らせる助手の skill）・`/sustaining-engineer` はこの表を読み、欄を `config.<欄>` と書く（表と skill の欄の揃いは `docs-site/scripts/check-refs.mjs` が見る）。`.claude/roles/config.jsonc` と同じく JSONC で書く。古い名前の `config.json` があれば、skill は読まずに止まる（扱いは `.claude/roles/config.json` と同じ）。

| 欄 | 中身 | 例 |
|---|---|---|
| `owner` | GitHub の owner | `"example-org"` |
| `repos` | 対象の repo の名前の配列（fork などは入れない） | `["app", "lib"]` |
| `cwd` | Sustaining Engineer メンバーを起こす folder（無ければ使う側の project の folder） | `"/path/to/workspace"` |
| `maxConcurrent` | 同時に動かす Sustaining Engineer メンバーの数 | `3` |
| `hours` | 依存の version の公開から何時間たったら merge を検討するか | `72` |
| `model` | Sustaining Engineer メンバーの model（無ければ `ROSTER_MODEL`、それも無ければ既定） | `"claude-opus-5-5"` |
| `effort` | Sustaining Engineer メンバーの effort（無ければ `ROSTER_EFFORT`、それも無ければ既定） | `"medium"` |
| `permissionMode` | Sustaining Engineer メンバーの `--permission-mode`（無ければ `ROSTER_PERMISSION_MODE`、それも無ければ既定） | `"bypassPermissions"` |
| `mergeMethod` | `roster ship`（`roster pr merge`）の方法（`--squash` など） | `"squash"` |
| `rebaseWaitMinutes` | `@dependabot rebase` の応じた印 👍 を待つ分 | `20` |

### `.claude/dependabot/rules.md`

その project の決まりを文で書く。skill はこれを手順より先に読み、従う。例: 読むべき memory や教訓・worktree を置く場所・共有の環境を変える操作を誰に頼むか・audit の赤を除外している勧告と課題の番号・使ってはいけない語。
