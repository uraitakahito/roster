---
title: 設定
description: 使う側の project に置く .claude/roles/config.jsonc（課題管理・連携・インフラの環境・メンバーの既定・セッションの台帳。直下の folder の設定も合わせる）、model などの既定を人ごとに決める環境変数、ページの置き場の環境変数、Dependabot の skill の設定
---

## `.claude/roles/config.jsonc`（任意）

TPM メンバーを起こした folder（project）に置くと、道具の選び方・追加の skill セット・起こすメンバーの既定を替えられる。`roster` の命令が読む。project の直下の folder にも設定があれば、集めて 1 つに合わせる（下の「[直下の folder の設定](#直下の-folder-の設定)」）。JSONC（`//`・`/* */` のコメントと、`}`・`]` の前の末尾のカンマを許す JSON）で書く。

古い名前の `.claude/roles/config.json` があると、`roster` の命令はそれを読まずに止まる。`config.jsonc` が無ければ名前を替える `mv` を出す（中身はそのまま JSONC として読めるので、名前を替えるだけで移せる）。両方あれば、`config.json` を消すよう言う（要る中身は先に `config.jsonc` へ移す）。

| 欄 | 中身 | 無いとき |
|---|---|---|
| `tracker` | 課題管理の道具。`jira`（acli）・`github`（その folder の repo の Issue。gh）・`none` | `none`（課題に記録を書かない） |
| `transport` | 連携の道具（メンバーの居場所を作り、題と状態を見せる。メッセージは運ばない）。`cmux`（`file` は試験用） | `cmux` |
| `messages` | メンバーどうしのメッセージを配る道。書けるのは `nats`（NATS JetStream）だけで、書いても書かなくても同じ（下の「[メッセージを配る道](#メッセージを配る道)」）。前の版の `cmux` は誤りで止まる | `nats`（いつも NATS で配る） |
| `infra` | インフラの環境の宣言。環境の名前（英小文字・数字・`-`）ごとに `guard`（手続き）と `match`（その環境に触る命令の語の並びの配列。語の末尾の `*` は前方一致）。任意で `start`（host を起こし直した後に `roster setup` が起こす container の名の配列。書いた順に起こす。起こすのは、`container start <名>` が guard でその環境に当たる名だけ。当て方は guard と同じで、`container start <名>` の項・前方一致の項（`container start app*`）のほか、`--name <名>` の項でも当たる（guard は名を宣言した container を、どの動詞でも守る）。当たらない名は、`roster setup` が行に注を出して起こさない）、`healthz`（`start` の物を起こした後に確かめる URL。`http://127.0.0.1:<port>` か `http://localhost:<port>` に、path・`?`・`#` を続けた物。port は 1〜65535。`start` と一緒にだけ）、`healthzSeconds`（その環境の物を起こした後に、`healthz` が 200 を返すまで待つ秒数。1〜600 の整数。書かない時・何も起こしていない時・`--check` は、1 秒おきに 10 回まで見直す。`healthz` と一緒にだけ）、`ready`（`{ "<start の名>": { "port": <port>, "path": "/…", "seconds": <秒> } }`。書いた物が受け付けるまで、`start` で後ろの物を起こさない。`port` は container の中の port（host に出していなくてよい）。`path` を書けば GET が 200 を返すか、書かなければつながるか（TCP）を見る。`seconds` は待つ上限で、1〜600 の整数、既定 60。`start` の最後の物には書けない（後ろが無い。`healthz` で見る）。`start` と一緒にだけ）、`version`（`{ "container": "<start の名>", "docs": "<版を上げる頁の https の URL>" }`。`roster setup` が、その container の版と、宣言した repo の本体の `vX.Y.Z` の tag の最も新しい物を比べ、古ければ注を出す。`start` と一緒にだけ）。[運用の段 8](/operations/#設定が宣言した-container段-8) | 宣言なし（guard は環境を見ない） |
| `mcp` | メンバーに渡す MCP の server。名（英小文字・数字・`-`）ごとに `url`・`headersHelper`・`deny`・`doc`（下の「[メンバーに渡す MCP の server](#メンバーに渡す-mcp-の-servermcp)」） | 渡さない |
| `skill-sets` | core のほかに加える、追加の skill セットの名前の配列 | core だけ |
| `folders` | 設定を集める folder（project の folder からの path）の配列。書くと、直下を探さずに書いた folder だけを集める。`[]` なら集めない | 直下の folder のうち、設定がある物を全部集める |
| `on-doc-mismatch` | 文書やコメントの食い違いを見つけた時に、メンバーが直すか。`fix`（直して PR を出し、merge して【doc-fix】で知らせる）・`report`（直さず、成果のページの「見つけた食い違い」に挙げる。`roster report doc-fix` は断り、台帳に書く）。repo ごとに決まる（下の「[直下の folder の設定](#直下の-folder-の設定)」の合わせ方）。メンバーの `roster hello` の「文書の食い違い」の行と、レビューの依頼書に出る | `report` |
| `push` | `roster push` が push の前に流す確かめの一覧（`checks`）。repo の設定に書き、push する commit の物を読む（下の「[push の前の確かめ](#push-の前の確かめpush)」） | `roster push` は断る（`--no-checks "<訳>"` を付けた時だけ確かめ無しで push） |
| `castlist` | セッションの台帳（castlist）の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`）。project の folder の設定だけが効く（下の「[セッションの台帳（castlist）](#セッションの台帳castlist任意)」） | castlist に何も送らない |
| `castlist-frame` | castlist が frame（`GET /api/frames/usage`。castlist 5.1.0 から）に足す設定。`glossary-url`・`links`・`agent-docs-url`。roster が castlist を作る 1 行に `-e` で渡す。project の folder の設定だけが効く（下の「[castlist の frame に足す設定](#castlist-の-frame-に足す設定castlist-frame任意)」） | `-e` を付けない（castlist は、用語集の link・値からの link・agent type の解説を frame に書かない） |
| `four-keys` | 開発の Four Keys（four-keys）の URL（同じ形）。project の folder の設定だけが効く（下の「[開発の Four Keys（four-keys）](#開発の-four-keysfour-keys任意)」） | 起こし直しを送らない |
| `software-engineer`・`tech-lead`・`devops-engineer`・`staff-engineer`・`auditor` | 起こすメンバーの `model`・`effort`・`permissionMode`・`compactWindow`（自動の圧縮の窓。200000 以上の整数を、字か数で書く。下の「[model などの既定の環境変数](#model-などの既定の環境変数任意)」） | [環境変数](#model-などの既定の環境変数任意)、それも無ければ既定（Software Engineer メンバーと Tech Lead メンバーは Opus 5.5・medium、DevOps Engineer メンバーは Opus 5.5・low、Staff Engineer メンバーは Opus 5.5・high、Auditor は Fable 5.2・high、どれも `bypassPermissions`。`compactWindow` はどのメンバーも空で、窓を渡さない） |

```jsonc
{
  // 課題の記録は、この folder の repo の GitHub の Issue に書く
  "tracker": "github",
  "transport": "cmux",
  "infra": {
    "apple-container": {
      "guard": "free",
      "match": ["container "],
    },
    /* staging はほかのチームも使うので、
       Product Manager の承認が要る */
    "aws-staging": {
      "guard": "pm",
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

いくつもの repo を置いた上の folder で TPM メンバーを起こし、1 つの課題で下の repo をまたいで触るときのための決まり。`roster` の命令は、project の folder の設定に加えて、その**直下の folder** の `.claude/roles/config.jsonc` を集め、1 つに合わせて使う。TPM メンバーも、起こしたメンバーも、guard も、合わせた設定を使う。repo ごとの設定は、その repo で直に起こしたときと同じ file がそのまま効く。

```text
ai/                               ← ここで roster start（設定は任意）
├── roster/.claude/roles/config.jsonc     { "tracker": "jira", "infra": { "pagetray": … } }
├── web/.claude/roles/config.jsonc        { "tracker": "github", "skill-sets": ["dependabot"] }
└── notes/                                （設定が無い folder は集めない）
```

集めるのは直下の 1 段だけで、名前の順に読む。`.` で始まる folder と `node_modules` は見ない。project の folder の設定に `folders` を書くと、探さずに書いた folder だけを集める（深い folder も、`../authzdesk` のように project の folder の外の folder も書ける）。直下の folder の設定に書いた `folders` は読まない。直下に設定のある folder が無ければ、project の folder の設定だけが効く。

`folders` に書いた folder に設定（`.claude/roles/config.jsonc`）がまだ無い時は、止めずに「宣言なし」として読み飛ばす（設定を入れる前に書いても、みなのメンバーの guard を止めない。t-3sew・監査 3 の R17）。読み飛ばした folder は、`roster hello`（TPM メンバーとメンバー）・`roster start`・`roster infra list` の頭の警告と、状態の folder の `guard.jsonl` の 1 行（初めて見た時だけ。`kind: "folder-skipped"`）に出る。次の時は、今までどおり止まる（どの命令も、guard も「guard が命令を見られません」で止める）:

- project の folder 自身の設定が壊れている（JSONC の誤り・欄の値の誤り・`folders` が配列でない）。
- `folders` に書いた folder の設定が、在って壊れている。古い名前の `config.json` だけがある。
- **前に設定を読めた folder の設定が消えた**（その repo の checkout で別の branch に替えた など）。黙って読み飛ばすと、その folder の宣言した infra の手続きと mcp の protect が、動いているメンバーの guard から外れるため。設定を戻すか、`folders` から外す（外せば、読めた folder の控えからも外れる。`folders` の欄ごと消せば、控えも消える）。読めた folder の控えは、状態の folder の `config-folders.jsonc`（名は project の folder からの整えた path で持つので、`web`・`./web`・`web/` は同じ）。控えが読めない・形が違う・書けない時は止めず、無い時と同じに扱って書き直す（控えの誤りで、みなのメンバーを止めない）。

| 欄 | 合わせ方 |
|---|---|
| `tracker` | 道具ごとに、宣言した設定を覚える（`none` は足さない）。記録を書く先は、課題の Key の形で選ぶ（下の「[課題の Key](#課題の-key)」）。`gh-12` の記録は、`github` を宣言した folder の repo の Issue に書く（`gh` をその folder で打つ）。`github` を宣言した設定が 2 つ以上あると、`gh-` の Key がどの repo の Issue かが決まらないので止まる（`folders` で 1 つに絞る） |
| `infra` | 環境の名前ごとに合わせる。同じ名前がいくつもの設定にあれば、`match` は足し、`guard` は厳しい方（厳しい順に pm-only・pm・tpm・free）にする。`start` は集めた順に足して重ねを除き、`healthz`（`healthzSeconds` と組で）と `version` は先に書いた物、`ready` は名ごとに先に書いた物を使う（合わせた後に `start` の最後になった名と、roster の段かほかの環境が先に起こす名の `ready` は使わない）（`version` の tag は、それを書いた設定の folder の repo から読む）。どこで打った命令にも効く。`roster infra list` と guard が止めた文に、宣言した設定が出る |
| `mcp` | 名ごとに合わせる。同じ名は `deny` を足し（止める方へ寄せる）、`url`・`headersHelper` が違えば止まる。`headersHelper` と `doc` は、宣言した設定の repo の root からの path なので、別の repo の同じ path は違う file になる |
| `skill-sets` | 全部を足す（project の folder が先、次に直下の folder を名前の順。重なりは除く）。TPM メンバー（`roster start`）にも、起こすメンバーにも効く |
| `software-engineer`・`tech-lead`・`devops-engineer`・`staff-engineer`・`auditor` | 合わせない。**メンバーを起こす folder**（`roster assign --cwd`）の設定 > project の folder の設定 の順に、欄ごとに先に値がある物を使う。Auditor は project の folder で起きるので、project の folder の設定だけ。`--cwd` の folder が別の project でも、効くのはこの欄だけで、ページ・台帳・記録は起こした TPM メンバーの project に入る（[運用の「project の境」](/operations/#ほかの-project-で使う)） |
| `on-doc-mismatch` | 合わせない。PR の repo（`origin` が同じ folder）の設定 > project の folder の設定 > 既定 `report` の順に、先に値がある物を使う（厳しい方ではない）。どの folder の `origin` にも当たらない repo（集めていない repo・fork の PR）と、設定の無いために読み飛ばした folder の repo は、project の folder の値。repo の `fix` が、project の folder に書いた `report` を覆う時は、`roster hello` に ⚠ の行が出る |
| `transport` | project の folder の設定だけ（直下の folder の値は読まない） |
| `messages` | project の folder の設定だけ（直下の folder の値は読まない） |

どの値がどの設定から来たかは、TPM メンバーの `roster hello` が出す。上の図の folder で起こすと、次のように出る（直下に設定のある folder が無ければ、`設定: <file>` と `課題管理: …・連携: …` の 2 行と「文書の食い違い」の行。設定の file が無いための値には「（既定）」が付く）。

```text
TPM メンバーの宛先: workspace:1
設定（この folder と直下の folder を合わせた物）:
- この folder  /path/to/ai/.claude/roles/config.jsonc（無い）
- roster  課題管理: jira・infra: pagetray
- web  課題管理: github・skill-sets: dependabot
課題管理: Jira の Key（AI-12 の形）→ jira（roster）／gh- の Key → github（web）／t- の Key → 記録しない
連携: cmux（既定）
infra: pagetray（roster）（手続きは roster infra list）
文書の食い違い: みな挙げるだけ（既定）
名簿: メンバーはいない
```

`roster assign` は、メンバーを起こした folder（`folder:`）と、`--issue` を付けたときの記録の先（`課題の記録: jira（roster の設定）`）を出す。下の repo をいくつも触る課題のメンバーは、`--cwd` を付けずに project の folder で起こす（設定を集めた repo を、みな同じ folder から触れる）。`folders` で project の folder の外の repo（`../authzdesk` など）を集めた時は、その repo も、その worktree の置き場（repo の決まりが無ければ `<repo の親>/<repo の名>-worktrees`。`../authzdesk` なら `../authzdesk-worktrees`）も、project の folder の外にある。メンバーは、外の repo を絶対の path で触る（起こした folder の下に無いので、その repo の `CLAUDE.md` は自動では読み込まれない。メンバーの skill は、触る repo ごとに自分で読む決まり）。

設定のどれか 1 つでも読めない（JSONC の誤り・欄の誤り）と、`roster` の命令は誤りのある file を名指して止まる。guard も「命令を見られない」として、その project のメンバーの shell の命令をすべて止める（守りを素通りさせないため）。集めた repo（直下の folder か、`folders` に書いた folder）の設定を書き替えたら、`roster start -v <folder>` で読めることを確かめる（読んだ設定の file が `config` の行に並ぶ）。

上の folder で起こしたメンバーには、下の repo の `.claude/settings.json`（hook・権限）は効かない（Claude Code は、起こした folder の settings だけを読む）。

### 課題の Key

| `tracker` | Key の形 | 記録 | 課題を進行中にする | 課題を閉じる |
|---|---|---|---|---|
| `jira` | `AI-12` | コメント（ADF・段落だけ） | 状態の種類が始め（To Do・未着手）なら `進行中` に進める | 状態の種類が済み（done）でなければ `完了` に進める |
| `github` | `gh-12`（`#12`・`12` も受ける） | コメント（Markdown） | 何もしない | 開いていれば `completed` で閉じる |
| `none` | `t-x7k2`（`roster key` が作る） | 書かない | 何もしない | 何もしない |

記録を書く先は Key の形で決まる: `AI-12` の形は、`jira` を宣言した設定が（project の folder か直下の folder に）1 つでもあれば Jira。`gh-12` の形は、`github` を宣言した設定の folder の repo。宣言した設定が無い道具の Key に `roster assign --issue` を付けると、読んだ設定を並べて止まる。

課題の中身（題・状態・本文・コメント）は、どのメンバーも `roster issue view <Key>` で読む。読むだけで記録を書かないので、`tracker` によらず Key の形で道具を選ぶ（どの設定も宣言していない道具の Key でも、`AI-12` は acli、`gh-12` は gh で読む。`github` を宣言した設定が無ければ、`gh` は project の folder で打つ）。`roster hello` は、メンバーの Key が読める形なら `課題の中身: roster issue view <Key>` の行を返す。

`roster assign` は、Key（`--issue` があればそれ）が読める形なら、振るたびに課題を読んで写しのページ（`<Key>/issue-<番号>.html`）を置き、URL を名簿に書いて、メンバーの `roster hello` と【brief】に `課題の写し: <URL>` として渡す。読めなければメンバーを起こさずに止まる。`--no-issue-copy "<訳>"` を付けると写しを作らずに振り、訳をメンバーに渡す。

`roster assign --issue` は、起こしたメンバーが名乗った後（名乗らずに止まったら替えない。`--wait 0` なら起こした後）と、動いているメンバーに続きの【brief】を送った後に、課題を進行中にする。進行中・完了の課題は替えない（済んだ課題を開け直さない）。替えられなかった時（遷移が無い・認証が切れた）は、メンバーを起こす・依頼書を送るのは止めずに `課題を進行中にできませんでした` の 1 行を出す。打ち直しと揃えは、TPM メンバーの `roster issue start <Key>…`（`--active` で、名簿で【dismiss】を受けていないメンバーの課題をみな。`--dry-run` で、替えずに替わる課題を並べる）。替えた事は `tracker.jsonl` に `op: "start"` で残る。

`roster report end` は、メンバーの課題を閉じる（メンバーの交代の【dismiss】と repo のメンバーの【end】のほかは閉じる。【dismiss】を待たずに終える Sustaining Engineer メンバーも閉じる）。閉じる前に状態を読み、もう済んだ課題（Jira の状態の種類が done・GitHub の closed）は替えない。閉じられなかった時（認証が切れた・遷移が無い・状態の名が `完了` でない・道具が応えない）も、結果のコメントは書いたまま止まらずに【end】を送り、本文の終わりに `課題を閉じられなかった: <Key>（<訳>）` と打ち直し方を足す（止めると【end】が届かず、メンバーが打ち直すと結果のコメントが 2 件になるため）。訳は 300 字で切る（全文は `tracker.jsonl` の `error`）。足した【end】も、30 秒の内の 2 度目は同じ物と見て止める。打ち直しは、TPM メンバーの `roster issue close <Key>…`（名指した課題を閉じ、1 件ずつ `課題を閉じた`・`課題はもう済んでいた`・`課題を閉じられませんでした` の行を出す。何度打っても同じ結果になる）。閉じた事・閉じられなかった事は `tracker.jsonl` に `op: "close"`（`ok`）で残る。

新しいメンバーを起こすとき（交代を含む）、`roster assign` は `--brief` の依頼書（置き場のページでなければ止まる）を読み、課題の概要の節 `<section id="summary">` が無いか、見出しを除いて 40 字に足りなければ、メンバーを起こさずに止まる。続きの【brief】と、`--brief` 無しで起こすメンバー（Dependabot の PR・DevOps Engineer メンバー）では見ない。

課題管理の課題が無い仕事には、どの `tracker` でも `roster key` が作る `t-` と 4 文字のランダムな英数字の Key を付ける（記録は書かれない）。字は英小文字と数字で、読み違えやすい `0`・`o`・`1`・`l`・`i` は使わない。名簿のメンバーと、控えの folder にページがある Key（前に使った Key）とはぶつからない。`roster assign` は、名簿に無い `t-` の Key が `t-` と英小文字・数字 4 文字でなければ止める（名簿にある前の決まりの Key は、そのまま使える）。

### 環境の手続き

`guard` には手続き（その環境を変える前に要ること。変えると誰が困るかで決める）を書く。手続きを踏んでいない命令は、guard（`roster guard`）が実行の前に止める（[メンバーのあいだの決まり](/protocol/#guard)）。

project の folder と、集める folder（`folders`。無ければ直下の folder）の設定を合わせても、共有の物（roster を動かす環境に 1 つの台帳・NATS・ページの置き場・画面のサーバー・builder など 10 名。[運用の「ほかの project で使う」](/operations/#ほかの-project-で使う)）の宣言が足りないか古いと、`roster start` が警告の枠を出す（止めはしない）。宣言が無い project では、共有の環境を止める命令を guard が止めないため（ほかの project で TPM メンバーを起こした時に起きる。AI-61）。古いとは、写す元（下）の宣言の `match` の項目が欠けているか、`guard` が写す元より弱いこと。`roster hello` は、この警告を出さない（t-c36s）。

写す元は、roster の repo の上の folder を順に見て（home とその上は見ない）、自分の設定に `castlist` を持ち、合わせた設定で 10 名をみな宣言する、いちばん近い folder（ふつうは roster の repo を置いた folder）。見つかれば、`roster start` は警告の下に「w で書く物」（写す元・書く file・castlist の宛先・足す名・合わせる名）を出し、`w` と Enter で project の folder の設定に書いてから起こす（Enter だけなら書かずに起こす）。足す名は `infra` の終わりに 1 名 1 行で、行末に `// roster start が写した（日付）` を付ける。自分の file に在る古い名は、`match` に足りない項目を足し、`guard` を厳しい方にする（その project で足した項目と、厳しくした手続きは消さない）。`castlist` の宛先は、`$ROSTER_CASTLIST_URL` も `castlist` も無い時だけ書く。書く前に、一時の file に書いた後の設定を読み直し、足りない名が消えて元の欄が変わらない時だけ置き換える（file が symlink なら link の先に書き、mode も残す。git の下の file なら、commit するかは自分で決める、と出す）。写す元が見つからない・読めない時は、手で写す手順を出す。

| `guard` | 困る人 | 変えてよいメンバー | 先に要ること |
|---|---|---|---|
| `free` | 自分だけ | どのメンバーも | 無し |
| `tpm` | 並べて動いているほかのメンバー | DevOps Engineer メンバーだけ | TPM メンバーに相談 |
| `pm` | ほかの人・ほかのチーム | DevOps Engineer メンバーだけ | Product Manager の承認（TPM メンバーが `roster infra approve <環境> --minutes <分>` で承認を書く） |
| `pm-only` | Product Manager が自分の手に取っておく物（起こす・止める・data を消すなど） | どのメンバーも打てない（TPM メンバー・DevOps Engineer メンバー・Auditor も。`roster infra run` も止まり、`roster infra approve` も書けない） | Product Manager が自分の terminal で直に打つ。メンバーは、打ってほしい 1 行を確認のページに書いて `roster ask pm` で送る |

`match` は命令の語で当てる（`cli/src/guard.ts` の `touched`）。命令を単純な命令に分け、項目の頭が旗（`--name db`・`-v db-data*`）なら、その語の並びがどこかに続けて現れれば当たる。頭が旗でない（`aws `・`ssh staging`・`container stop db`）なら、語のどこかに頭の語があり、残りの語がその後に順に現れれば当たる（間に旗や値、`sudo -u root`・`timeout 60` のような前置きが挟まってもよい）。ただし、名を宣言しない環境（`--name`・`--name=`・`-v` の項目の無い環境）の項目は、語が続けて並ぶ時だけ当たる（頭の語の前の前置きのほか、間に挟まってよいのは旗とその値だけ。`container exec x make clean` は `container clean` に当たらない。2026-11-27 t-9tac）。`make lint deploy` のように別の語が挟まる形も止めたいなら、その形の項目を足す。語は丸ごと一致で、末尾が `*` の語だけ前方一致（`db-data*` は `db-data-v1:/data` に当たる。`*` は語の末尾にだけ書ける）。

語で当たらなくても、命令の字全体に項目の字（`*` を除く）が含まれれば止める（`sh -c`・`ssh`・here-document など、字を命令として動かす道は数えきれないので、疑わしければ止める）。字の含みだけの当たりを通すのは、字が命令として動きうる形でない時だけ（2026-11-28 t-y67q。監査 audit-2 の R3 (a)）: どの単純な命令（命令の置き換え `$(…)`・backtick の中も、頭の代入と path を書いたままで見る）も、次の表に当たり、引用しない here-document（`<<EOF`・`<<1` など、印を `'`・`"`・`\` で引用しない物）の本文に置き換えが無く、命令の名の位置に置き換え（`$(…)echo`）が無い時（どちらも shell が動かす）。手続きに依らず、どの環境も同じ当て方（`pm-only` の環境も）。

| 道具 | 通す形 | 表から外す（字の含みで止める） |
|---|---|---|
| `cat`・`echo`・`printf`・`tee`・`head`・`tail`・`wc`・`sort`・`uniq`・`cut`・`tr`・`diff`・`ls`・`cd`・`pwd`・`mkdir`・`test`・`[`・`true`・`false`・`date`・`jq`・`basename`・`dirname`・`realpath`・`grep`・`rg` | どの旗でも | `sort --compress-program`・`rg --pre`・`rg --pre-glob`・`rg --hostname-bin`（長い旗は、`--` の後ろ 1 字以上の略も） |
| `roster` | どの命令も | `roster infra run` |
| `git` | `commit`・`grep`・`show`・`log`・`diff`・`status`・`rev-parse`・`ls-files`・`blame` | 命令の名の無い形（`git -c … --help` など）・`-c`・`--config-env`・`--exec-path`、`grep` の `-O`（束ねた `-nO…` も）・`--open-files-in-pager`、`--ext-diff`・`--textconv` |
| `gh` | `pr`・`issue`・`release` の本文を送る命令と読む命令、`pr ready`・`pr checks`・`run view`・`run list` | ほかの命令（`alias`・`extension`・`api` など） |
| `pnpm` | `test`・`t`・`run <名>`（前に置いてよい旗は `-C`・`--dir`・`--filter`・`-F`・`-r`・`--recursive`・`-s`・`--silent` だけ） | `exec`・`dlx` と知らない語（script か exec として動く）・ほかの旗 |
| `npx` | 的が `vitest`・`tsc`・`eslint`・`prettier`・`typedoc`（前に置いてよい旗は `--yes`・`-y`・`--no` だけ） | ほかの的とほかの旗（npm の設定はどれも旗で渡せ、`--node-options`・`-c` などが字を動かす） |
| `python`・`python3`・`node` | 命令の字に、命令を起こす呼び出しの字（`subprocess`・`os.system`・`posix_spawn`・`execve`・`child_process`・`execSync`・`exec(`・`system(` など。`cli/src/guard.ts` の `RUN_CALLS`）が無く、前に置く旗が、python は `-u`・`-B`・`-I`・`-c`・`-`、node は `-e`・`--eval`・`-p`・`--print`・`--input-type=…`・`-` だけの時 | 呼び出しの字がある時と、ほかの旗（`node --run`・`--import`・`-r`・`python -m` など） |

- 頭の代入（`GIT_PAGER=…`・`EDITOR=…`）・前置きの語（`sudo`・`env`・`xargs` など）・path の付いた名は、表に当てない。代入だけの命令（`S=/tmp/x`）と `for x in …` は通す。ただし、代入だけの命令（`for` の変数と `printf -v` の名も数える）が環境変数を読む道具（`git`・`gh`・`pnpm`・`npx`・`python`・`node`）と同じ命令に並ぶ時（`GIT_EDITOR=…; git commit`。書き出し済みの変数なら子の process に渡る）と、`PATH`（zsh の `path` も）への代入は通さない。命令の語に、`$名`・`${名}` のほかの展開（`${名:=字}`・`${名::=字}` など、変数を替えうる形）があれば、どの道具でも通さない。
- 設定を読む道具（`git`・`gh`・`pnpm`・`npx`）は、同じ命令に、log（`.log`・`.txt`・`.out`）でない file への書き出し（`>`・`>>`・`>&`・`&>`・`<>`・`tee`・`sort -o`・`uniq` の 2 つ目の引数・git の `--output`）か `python`・`node` があれば、表から外す（`.git/config`・`.git/hooks`・`package.json`・gh の `config.yml` を書いて読ませる形。log を数えないのは、読む側の設定の file の名が決まっているため）。
- python・node は、命令の字だけを見る。script の file や stdin から読む code（`python3 tools/run.py`・`python3 - < x.py`）の中身は見ない（前の命令で書いた file と同じ側）。
- `sed` は表に入れない（GNU の sed は `e` の命令で字を shell に流し、どちらの sed かを guard は見分けられない）。

だから here-document で file を書く命令・pipe の先の `tail`・python で文を書き替える命令・`roster file put x --name db-x.png | tail` や commit の文に環境の名を書いても止まらない。`RUN_CALLS` は止める側を並べる表なので、並べていない API（言い換えた呼び出し・言語の版で増える API）を使う python・node は通る。言語の版を上げる時に見直す。自ずと動く file（`~/.zshenv`・`.git/hooks`）に書く命令も通る（次の命令から動く。Write の道具では前から通る）。広すぎると読むだけの命令も止まり、狭すぎるとすり抜けるので、その環境を変える命令の頭を書く。名の一部で当てていた項目（`ssh staging` が `ssh staging-01` に当たるなど）は、語で当てると当たらず、字の含みで止まる（`ssh` は通す命令に無いので、今は止まる）。前方一致で当てたい語には `*` を付ける（2026-11-27 t-7j37 で、語で当てる形に替えた。台帳 #253）。

名を書かずに的を選ぶ命令も当てる（2026-11-27 t-9tac）。環境の名は、名を宣言する項目（`--name db`・`--name=db`・`-v db-data*`）から引き、終わりの語がその名の項目（`container stop db`・`container volume rm db-data*`）の、名の前の語を動詞（`container stop`）と読む。命令の中に動詞の語が続けて並び（間に挟まってよいのは旗とその値だけ）、その後ろの的（旗と `-s`・`-t` などの値を除いた語）が、無い（xargs で渡す・`-a` だけ）か、字で書いた名（英数字・`_`・`.`・`-`）でない語（`$(…)`・変数・glob・`{}`・`%`）を含むか、`--all` があれば、その環境に触るとみなす（`container stop --all`・`container rm -f $(container ls -q)`・`… | xargs container rm`）。名を宣言しない環境と、終わりの語が名でない項目（`container builder stop`）からは動詞を引かないので、`container volume inspect $V` のような読むだけの命令は止まらない。名を取らない命令（`container system stop`・`container prune`・`container volume prune`）は、項目に書いて当てる（roster の設定の `container-system`）。

container の命令（語のどこかの名が `container` の単純な命令）は、旗の書き方をそろえてから当てる（2026-11-27 t-ta2b。台帳 #300）。その語より後ろの旗と、項目の語を、同じ形にそろえる: 長い旗の `=` を割る（`--name=db` → `--name db`）・`--volume` を `-v` に・`-v=x`・`-vx`・束ねた `-dv x`・`-dvx` を `-v x` に・`--mount` の `source=`（`src=`）の値を `-v` の値に（source の無い字の `--mount type=tmpfs,…` は `-v` にしない）。`--` より後ろと `container exec` の後ろ（container の中で動かす命令の語）はそろえない。`container run` の image より後ろの語（container の中の命令）は、image の位置が値を取る旗を知らないと決まらないので、そろえて読む（`container run img tar -xzv db-data-v1.tgz` は止まる。`--` を挟めばそろえない）。だから項目は `--name db`・`-v db-data*` の形で書けば、`--name=db`・`--volume=db-data-v1:/data`・`--mount type=volume,source=db-data-v1,target=/data` にも当たる（`--name=db`・`--volume db-data*` の項目を並べなくてよい）。字の含みの当たりでも、`--name db` の項目は `--name=db` の字を、`-v db-data*` の項目は `--volume db-data` の字も見るので、container の語の無い包み（`./up.sh --name=db`）も、その項目で止まる（2026-11-28 t-d37r。前は `--name=db`・`--volume db-data*` の項目を並べて当てていた）。container の命令でない語はそろえないので、`grep -- "--name=db"` は `--name=db` の項目にも当たらない（`grep` は字の含みでも当てない）。字の含みの当たりでも、命令の字を `;`・`&`・`|`・括弧・改行の区切りに分けて粗く語に割り、区切りごとに container の命令の旗をそろえて、頭が旗の項目と比べる（`container logs x | grep -v "$X"` の grep の旗は読まない。`\` と改行で続けた行は 1 つの命令に戻してから分ける。どの単純な命令も字を動かさない物（通す命令のほか `cat`・`echo`・`printf` と、本文を送るだけの `gh pr create|comment|edit|review`・`gh issue create|comment|edit`・`gh release create|edit`）なら、この当たりは外す。だから PR の本文や `git commit -F - <<'EOF'` の文に container の命令の字を書いても止まらない。`cat <<X | sh` と、引用しない here-document（`<<EOF`。中の `$(…)` を shell が動かす）に置き換えがある時は読む）（here-document や `ssh host '…'` の中の `--volume=db-data-v1` も止まる）。

container の命令の `--name`・`-v` の値に、変数（`$N`・`${N}`）・命令の置き換え（`$(…)`・backtick。語の途中の `"$(cat f)":/data` も）・glob の字（`*`・`?`）・xargs と find の置き場（`{}`・`%`）・brace の展開（`{a,b}`）があるか、旗が語の終わりで値が無ければ（`… | xargs container run --name`）、その所を何でも当たるとみなして項目の値と比べる（`--name "$N"`・`-v "$V":/data` は、名か volume を宣言した環境にみな当たる。`--name "test-$N"` は `db` に当たらない）。同じ行の代入（`N=db; …`）と環境変数は読まない（代入が効くかは shell の形で変わり、guard の process の環境変数は Bash の命令の shell の物と違うため）。`$HOME`・`$PWD`・`$OLDPWD`・`$TMPDIR` は、後ろが `/`・`:`・語の終わりの時は path と読むので、`-v "$PWD:/w"` は当たらない（`${TMPDIR}db-data-v1` のように字が続く時は、空でありうるので読まない。命令の字に、その名が `$` の後ろ以外で出る時（`HOME=x`・`export HOME`）は、同じ行で替えうるので path と読まない）。止める・消す動詞の的も、語の途中の置き換え（`container stop x$(echo y)`）を名を書かない的とみなす。

環境の container・volume の名を的にする container の命令は、宣言に無い動詞でも止める（2026-11-28 t-d37r。台帳 #312）。名は、名を宣言する項目（`--name db`・`-v db-data*`）から引く。読むだけの動詞（`logs`・`inspect`・`stats`・`list`（`ls`）と、volume の `inspect`・`ls`）と、名の container を的にしない動詞と群（`run`・`create`（名と volume は `--name`・`-v` の項目が当て、image より後ろは container の中の命令の語）・`image`（`i`）・`registry`（`r`）・`machine`（`m`）・`network`（`n`）・`system`（`s`）・`cluster`・`build`・`builder`・`help`）のほかは、`exec`・`cp`・`commit`・`export` も、宣言にある `stop`・`rm` なども、container の版が上がって足された知らない動詞も当てる（疑わしければ止める）。的は、`exec` は旗と旗の直後の語を読み進め、旗の直後でない初めの語までを候補にする（値を取る旗を数えないので、`-iu root db` の `db` も見落とさない。後ろは container の中の命令なので見ない。`container exec mytest grep db /etc/hosts` は通る）、`cp`（`copy`）は `:` を含む語の `:` より前（`db:/data/x` の `db`。`:` の無い値の分からない語も）、ほかは旗と `-s`・`-t`・`-o` などの値を除いたどの語も（`--` の後ろはみな）。知っている container の動詞の的は container の名と、volume の群（`container volume …`・`container v …`。次の語を動詞と読む）の的は volume の名と、知らない動詞の的は両方と比べる。的が値の分からない語（`"$N"`・`$(…)`・`{}`）・的が無い（`xargs container exec`。知っている動詞だけ）・`--all` の時も、名を宣言した環境にみな当たるとみなす（自分の container は名を字で書けば通る）。`-h`・`--help` は通す（`exec` は exec 自身の旗だけ。`container exec db ls --help` の `--help` は container の中の命令の旗なので止まる）。字を動かさない命令（`grep`・`rg`・`git commit`・`cat`・`echo`・`printf`・`roster`）の引数の `container` の語は container の命令と読まず、知らない動詞は的の語が無ければ当てないので、`grep -n container docs`・`git grep container`・`find . -name container` は通る。`ssh host '…'`・here-document の中は、字で書いた名だけを当てる（`ssh host 'container stop -t 5 db'` も止まる）。だから宣言に `container exec db` や `container rm -f db` のような項目を並べなくてよい（`container stop db` などの項目は、名を書かずに選ぶ命令の動詞を引くのにも使う）。

### push の前の確かめ（`push`）

`roster push`（[運用](/operations/#push-の前の確かめroster-push)）が push の前に流す確かめを、repo ごとの `.claude/roles/config.jsonc` に書く。`roster push` は、**push する commit**（HEAD。作業の木でなく、commit した物）の設定を読む（2026-11-29 t-f73c。前は origin の既定の branch の物を読み、一覧を足す PR・新しい repo の初めの PR を断っていた）。一覧を足す・変える PR は、その PR から変えた一覧で確かめる。branch が一覧に加えた変更（消した・変えた・足した確かめ）は、`git fetch` した origin の既定の branch（`origin/HEAD`、無ければ `main`）と分かれた所（`git merge-base`）の一覧と比べて、push のたびに出し、記録（`pushes.jsonl` の `configDiff`）に残す。main の先でなく分かれた所と比べるのは、main に後から足された確かめを「消した」と読まないため（分かれた後に main が足した・中身を変えた確かめは、branch に無いか古いままなら「取り込めば流れる」と別に出す）。分かれた所が取れない・読めない branch は、origin の既定の branch の先と比べ、そう出す。push する commit に宣言が無く、origin の既定の branch に在る branch（宣言が足される前に切った branch）は、`--no-checks` も受けずに断る（取り込めば済むため）。確かめを消す・変えるのを見るのは PR のレビューで、差に消した・変えたが出たら、メンバーは PR の本文に差と訳を書き、依頼書に無くてもレビューを必ず頼む（`/software-engineer` の 2）。命令が中で読む物（`package.json` の scripts・lint や試験の設定・`ci/*.sh`）も、同じく branch の物を使い、PR の差分とレビューで見る。

| `checks` の 1 つの欄 | 中身 |
|---|---|
| `name` | 確かめの名（英数字と `_`・`.`・`-`。log の file の名にもなる） |
| `run` | 打つ命令の語の並び。shell を通さない（`;`・pipe・`&&` で終了コードが隠れる形を作らない。shell の形が要る確かめは、repo の script にして、その path を書く） |
| `dir` | repo の根からの folder（無ければ根）。`..` と絶対の path は受けない |
| `env` | 足す環境変数（名 → 字。任意） |
| `timeoutSeconds` | 時間の限り（秒。任意。既定 600）。過ぎたら止めて落ちた（時間切れ。終了コード 124）とする |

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

- path では選ばず、宣言した確かめを毎回みな流す（この repo と castlist・callboard・pagetray の CI は、どれも `pull_request` に paths の絞りが無く、どの PR でも流れる。path で選ぶと CI より狭くなる）。
- 入れるのは、CI の中で手元で速く流せる物（型・lint・fmt・docs と字の検査・速い試験）。e2e・image の build・別の OS の job は CI に任せる。長さは、一時の worktree で、作ったばかりの木と 2 回目で測って決める（2026-11-28 t-fcp8: roster は合わせて 40 秒ほど、Rust の repo は clippy の初めの build を入れて 15〜30 秒ほど）。
- 欄の形が違えば、`roster push` は流さずに断る（どこが違うかを出す）。

### メンバーに渡す MCP の server（`mcp`）

TPM メンバーと、roster が起こすメンバーみなに、MCP の server を渡す（t-w78y。用語集の正本 OpenMetadata の組み込みの MCP を、メンバーから読むため）。Claude Code は、`--add-dir` の先の `.mcp.json` と settings を読まないので、roster がメンバーを起こすたびに、合わせた設定から渡す。

```jsonc
{
  "mcp": {
    "openmetadata": {
      "url": "http://127.0.0.1:8808/mcp", // host は 127.0.0.1 か localhost の http（path は書ける）
      "headersHelper": "bin/om-mcp-headers", // この repo の root からの path（.. で外へ出ない）
      "deny": ["create_entity", "patch_entity"], // 止める道具の名（mcp__<名>__ を付けずに）
      "doc": "docs/src/mcp.md", // 設定の仕方の頁（つながらない時の警告に出す。任意）
    },
  },
}
```

- **渡し方**: `roster run-role`（メンバーを起こす命令）と `roster start` が、起こすたびに合わせた設定を読み、状態の folder の `mcp/<Key>.jsonc`（TPM メンバーは `mcp/tpm.jsonc`。中身は JSON。`.json` にすると、roster の命令が起こる時に `.jsonc` へ名を替え、メンバーが読む前に消える）に Claude Code の MCP の設定（`type: "http"`・`url`・`headersHelper` の絶対の path）を書いて、`claude` に `--mcp-config <file>` を付ける。名簿には持たせないので、設定を直せば、前に振ったメンバーも次に起こす時から効く。**動いているメンバーは、閉じるまで前の設定のまま**（MCP を外したい時も同じ）。宣言が無ければ旗を付けない（今までのメンバーと同じ）。
- **token**: `headersHelper` は、Claude Code がつなぐ時（session の始まり・つなぎ直し）に shell で動かす命令で、`{"Authorization": "Bearer …"}` のような字の値の JSON の object を stdout に出す。token は file から読んで stdout にだけ出し、repo・設定・引数・stderr に書かない（つながらない時の警告は stderr の頭の 1 行を写すので、roster は `Bearer` の後・JWT の形・40 字以上の英数字の並びを伏せてから写す）。
- **止める**: `deny` の道具は、`--settings`（guard の hook）の `permissions.deny` に `mcp__<名>__<道具>` として足す。`bypassPermissions` のメンバーでも、道具の一覧から消える。server の側の権限（つなぐ token の持ち主の役）と合わせて守る。server の版上げで道具の名が変わると、名で止める `deny` は外れるので、版上げの時に見直す。
- **つながらない時**: `roster start`（Product Manager の terminal で強めて出す）と `roster hello`（TPM メンバー・メンバーの名乗りの頭）が、宣言した server に `headersHelper` の header で MCP の `initialize` を送り（読むだけ。道具は呼ばない。`headersHelper` は 10 秒・server は 5 秒まで待つ）、つながらない物を警告の枠で出す。止めはしない（その居場所で `mcp__<名>__*` が使えないだけ）。

```text
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
⚠ 警告: MCP の server につながりません: openmetadata
  openmetadata: headersHelper が 1 で終わりました: om-mcp-headers: token の file が読めない: /Users/me/.config/glossary/openmetadata-reader-token
    このメンバーの Claude Code では mcp__openmetadata__* の道具が使えません（ほかは動く）。
    宣言: /path/to/glossary/.claude/roles/config.jsonc の mcp.openmetadata（url http://127.0.0.1:8808/mcp・headersHelper /path/to/glossary/bin/om-mcp-headers）
    設定の仕方（token の置き場・server の起こし方）: /path/to/glossary/docs/src/mcp.md
  直したら roster mcp check で確かめ、メンバーを起こし直す（動いているメンバーは Claude Code の /mcp でつなぎ直せる）。
  （直すのは、設定の仕方の頁が名指すメンバー。直せないメンバーは、TPM メンバーに伝える）
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

- **確かめる**: `roster mcp check` が同じ確かめをして、server ごとに「つながる」か訳を出す（0 みなつながる・宣言が無い、1 つながらない物がある）。メンバーからも打てる。訳は、`headersHelper` の file が無い・動かせない・落ちた（stderr の頭の 1 行）・出力が JSON でない、server が 401・403（token が違う・期限切れ）・ほかの status・届かない・5 秒の内に答えない・MCP の答えでない、のどれか。token の値は出さない。
- **許したメンバーにだけ渡す（`optIn`）**: `"optIn": true` の server は、ふだんのメンバーと TPM メンバーには渡さない。`roster assign <Key> … --mcp <名>` で振ったメンバーにだけ渡す（名簿の `mcp` に残り、起こし直しでも続く）。書く口（用語集の用語を直す `openmetadata-write` など）に使う。課題のメンバー（Software Engineer・Tech Lead・DevOps Engineer・Sustaining Engineer）にだけ付けられ、`optIn` でない名・宣言に無い名は断る。許した名が後で設定から消えた・`optIn` でなくなった時は、その server を渡さずに起こし、`roster hello` が 1 行で知らせる（誤りで止めない）。許したメンバーの `roster hello` は「書く MCP: <名>（TPM メンバーが許した…）」の行を出す。
- **確かめる所**: `roster hello` は、そのメンバーに渡す server だけを確かめる（許していない `optIn` の server の headersHelper は動かさない。書く利用者で login するため）。`roster start` と TPM メンバーの `roster hello` は、`optIn` の server を確かめない。`roster mcp check` は、`optIn` の server を「許したメンバーだけに渡す。確かめていない」と出す。`--with-opt-in` を付けた時だけ headersHelper も動かして確かめる（メンバーからは打てない。DevOps Engineer メンバーと Product Manager の terminal は打てる）。
- **守る file（`protect`）**: `"protect": ["~/.config/glossary/openmetadata-writer-password", …]`（`~/` か `/` で始まる path）。どのメンバーでも次の 2 つで止める。DevOps Engineer メンバーの Bash だけは通す（秘密を扱う）。
  - Bash・Monitor: guard が、命令の字にその file の名か、その server の headersHelper の名があれば止める。
  - Read・Edit: `--settings` の `permissions.deny` に `Read(<path>)`・`Edit(<path>)` を足す（絶対の path は `//` を頭に）。
  Claude Code が MCP をつなぐ時に動かす headersHelper は Bash を通らないので、許したメンバーの書く口は止まらない。**止めきれない**: guard は命令の字を見るので、字を替えれば回れる（間違えて読む・動かすのを止める守り）。メンバーの外の process（Product Manager の terminal など）も止めない。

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
| 1 | 命令の旗（`roster assign --model`・`roster assign --compact-window`・`roster audit start --compact-window` など。Sustaining Engineer メンバーは `.claude/dependabot/config.jsonc` に書いた欄を `/dependabot-triage` が旗にする） | その 1 回 |
| 2 | `.claude/roles/config.jsonc` のメンバーの欄 | Software Engineer・Tech Lead・DevOps Engineer・Staff Engineer・Auditor |
| 3 | 環境変数 `ROSTER_MODEL`・`ROSTER_EFFORT`・`ROSTER_PERMISSION_MODE`・`ROSTER_COMPACT_WINDOW` | すべて（TPM メンバーを含む。`ROSTER_COMPACT_WINDOW` は TPM メンバーを除く） |
| 4 | コードの既定（TPM メンバー・Software Engineer メンバー・Tech Lead メンバー・Sustaining Engineer メンバーは Opus 5.5・medium、DevOps Engineer メンバーは Opus 5.5・low、Staff Engineer メンバーは Opus 5.5・high、Auditor は Fable 5.2・high、どれも `bypassPermissions`。compactWindow はどれも空） | すべて |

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
| `ROSTER_MESSAGES_URL` | 送った記録の写し（PutMessage）を置く先、メッセージの記録のサーバー（pagetray 3.0.0 から）の URL。AI-59 で、ページと file は artifact-shelf（8801）に、メッセージの記録は pagetray（8806）に分かれた。`ROSTER_PAGES_URL` には倣わない | `http://127.0.0.1:8806` |

- `roster` は置き場（artifact-shelf）とメッセージの記録（pagetray）に、pagetray 1.0.0 からの API（`/api/…`。artifact-shelf は同じ道と JSON を引き継いだ）で頼む。頼むのは、定義から生成した client（[開発](/development/#生成した-clientcastlistpagetray-の定義から)）。ページの本文と file の中身だけは URL の手の道なので、curl で取る（`roster page path`・`roster file path`・取り込みの見比べ）。
- 置き場が応えなければ、頼む物の答えで「置き場が応えません」と出る。呼ぶ操作を持たない古い版の置き場（`NotFound` でない 404。`UnknownOperationException` か誤りの型の無い 404）なら「置き場が、この roster の呼ぶ操作を持たない」と出る（[運用](/operations/#版を上げる)）。
- 頼む物はどれも 1 度だけ送り（送り直さない）、10 秒まで待つ。`AWS_MAX_ATTEMPTS` などの `AWS_*` の環境変数と `~/.aws/config` は読まない。

## セッションの台帳（castlist）（任意）

セッションの台帳（別の repo の [castlist](https://uraitakahito.github.io/castlist/)）は、Claude Code の session 1 つ（TPM メンバー・メンバー・Auditor）と人の Product Manager を、それぞれセッションとして残す、roster と同じ host の中だけのサーバー。誰が誰を起こしたか・どの model と effort で動いたかを、Auditor が後から引く。`roster` が何をいつ送るかは [メンバーのあいだの決まり](/protocol/#セッションの台帳castlist)。

- project の folder の `.claude/roles/config.jsonc` に `"castlist": "http://127.0.0.1:8802"` を書くと、`roster` が castlist に送る。直下の folder の設定に書いた値は読まない（連携と同じ）。
- 書かなければ、`roster` は castlist に何も送らない。`roster start`（stderr。terminal で `NO_COLOR` が無ければ赤の太字）と `roster hello`（出力の頭）が、枠で囲んだ警告を出す（止めない。直下の folder の設定にだけ書いた時は、読まないことも書く）。警告を消すには `castlist` を書く（`roster start` は、写す元が見つかれば `w` で書ける。[環境の手続き](#環境の手続き)）。hook の命令（`roster castlist session-start`・`roster castlist session-end`）はどのメンバーにも付くが、何もしない。メッセージの受け手の名に入る起こしの id は、castlist を設定した時だけ名簿に書かれるので、設定していない project では、同じ Key で起こし直したメンバーが、前のメンバー宛てで残っていた物を受け取る（Key が違うメンバーには届かない。[メンバーのあいだの決まり](/protocol/#届け違い)）。castlist を読む命令（`roster castlist find` など。[メンバーのあいだの決まり](/protocol/#監査の検索を読む)）は、設定していないと言う 1 行で止まり、`roster incident timeline` はセッションの欄を出さない。
- 環境変数 `ROSTER_CASTLIST_URL` があれば、設定の値より先に使う（試験と、port を替えた時のため）。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_CASTLIST_URL` | castlist の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`） | 設定の `castlist`。それも無ければ、castlist に何も送らない |
| `ROSTER_CALLBOARD_URL` | 画面のサーバー（callboard）の URL（同じ形）。`roster castlist …` と `roster incident timeline` が出す、セッションのパネル（相関図）の URL の頭になる（roster は callboard に何も送らない） | `http://127.0.0.1:8803` |

- `roster` は castlist に、castlist 1.0.0 からの API（`/api/…`）で送る。送るのは、定義から生成した client（[開発](/development/#生成した-clientcastlistpagetray-の定義から)）。
- `roster report review`・`roster report done`・`roster report merged`・`roster report incident` は、仕事の出来事を castlist の仕事の表（castlist 3.1.0 から）にも送る。送れなかった行は状態の folder の `work/pending.jsonc` に控えて後で送り直し、castlist が断った行は `work-refused.jsonl` に残す（[メンバーのあいだの決まり](/protocol/#仕事の出来事)）。
- session の登録のラベルに、`$CLAUDE_CODE_AUTO_COMPACT_WINDOW` が空でなければ、その値を `tpm.compact-window` として付ける。
- session の登録のラベルに、`tpm.code-mode` を付ける（`$CLAUDE_CODE_EXPERIMENTAL_CODE_MODE` がちょうど `1` なら `on`、ほかは `off`。roster は `1` しか渡さない。利用者が自分の settings に `true` などで書いた会話は、Claude Code が Code Mode と読んでも `off` に残る）。
- **道具の呼びの計測**（castlist 3.2.0 から。AI-60）: castlist を設定した時だけ、`roster run-role` が起こすメンバーの Claude Code に、OTLP の logs を castlist の `POST /v1/logs` へ送らせる。付けるのは `CLAUDE_CODE_ENABLE_TELEMETRY=1`・`OTEL_LOGS_EXPORTER=otlp`・`OTEL_EXPORTER_OTLP_LOGS_PROTOCOL=http/json`・`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT=<castlist>/v1/logs`・`OTEL_METRICS_EXPORTER=none`・`OTEL_TRACES_EXPORTER=none` で、起こす環境と `--settings` の `env` の両方に書く（`--settings` の `env` が環境より先に効くため）。会話の中身・命令・道具の引数を送る旗（`OTEL_LOG_USER_PROMPTS` など 6 つ）は `0`、beta の計測（`ENABLE_BETA_TRACING_DETAILED` など）と、利用者の settings の `env` から混ざりうるほかの送り先・header・属性（`OTEL_EXPORTER_OTLP_ENDPOINT`・`OTEL_EXPORTER_OTLP_HEADERS`・`OTEL_EXPORTER_OTLP_LOGS_HEADERS`・`OTEL_RESOURCE_ATTRIBUTES`）は空にして、利用者の環境や settings に何があっても送らない（Claude Code 2.1.340 で、空の字が header と属性を消すことを確かめた）。起こす環境から、ほかの `OTEL_*` は外す。castlist は受けた出来事のうち道具の名・model の名・数だけを残す（[castlist の API](https://uraitakahito.github.io/castlist/api.html)）。メンバーの Bash の子の process には、`OTEL_*` は渡らない（Claude Code が外す）。castlist を設定していない project では何も付けない。
- **Code Mode で起こす**: `roster assign <Key> … --code-mode` で振ったメンバーだけを、`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1` で起こす（名簿の `codeMode` に残る）。動いているメンバーには効かない（`roster assign` が 1 行で知らせ、名簿も替えない）。Code Mode にするなら、閉じてから `--code-mode` を付けて振り直す。`--code-mode` を付けずに振り直したメンバーは、ふだんの形で起きる（前の振りから続かない。前のメンバーが Code Mode だった時は、`roster assign` が「外して起こした」の 1 行を出す）。Staff Engineer メンバーには付けられない（`roster assign --role staff-engineer --code-mode` は断る）。`claude -p` では Code Mode は効かない。
- 起こす前（`roster start`・`roster assign`・`roster audit start`・`roster hello`）に `/healthz` を見て、castlist が応えなければ起こさずに止まる（[運用](/operations/#セッションの台帳castlist)）。
- 送る物はどれも 1 度だけ送り（送り直さない）、書く要求と監査の検索は 6 秒まで、`/healthz` は 1 秒まで待つ。`AWS_MAX_ATTEMPTS` などの `AWS_*` の環境変数と `~/.aws/config` は読まない。
- 前の版の設定の欄 `api`（生成した client で送るかの選び）は、もう無い。残っていても、どんな値でも読み飛ばす（消してよい）。

### castlist の frame に足す設定（castlist-frame）（任意）

castlist 5.1.0 から、castlist は使用量・出来事・仕事の表を、列の説明の付いた frame（`GET /api/frames/usage`）で返す。frame に書く link の先は、castlist の環境変数で決まる（castlist の docs の「[動かす](https://uraitakahito.github.io/castlist/run.html)」）。roster は、その値を project の設定に持ち、castlist を作る 1 行に `-e` で渡す（HEXASCOPE-9）。

```jsonc
{
  "castlist": "http://127.0.0.1:8802",
  "castlist-frame": {
    "glossary-url": "http://127.0.0.1:8808",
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
- 渡す所は 2 つ: `roster setup` が作る castlist・`roster castlist upgrade` が作り直す castlist（[運用](/operations/#castlist-の版を上げる)）。`-e` は image の参照の前に並ぶ。
- 直下の folder の設定に書いた値は読まない（`castlist` と同じ）。
- **値を替えた時**: 動いている castlist には効かない（環境変数は container を作る時に決まる）。次に `roster castlist upgrade` が作り直す時に、設定の値になる（今の container と値が違えば、命令が名を出す）。版を上げずに値だけを替える命令は無いので、すぐ替えるなら、Product Manager が castlist を止めて消し、`roster setup --check` の出す 1 行で作り直す（data は volume に残る）。

## 開発の Four Keys（four-keys）（任意）

[four-keys](https://uraitakahito.github.io/four-keys/) は、デプロイの頻度・変更のリードタイム・変更障害率・復元時間を数える、roster と同じ host の中だけのサーバー（別の repo。AI-55）。`roster` は、手元で container を起こした時（`roster infra run <env> -- container run …` と `roster setup`）に、「どの image が・いつ動き始めたか」を four-keys に送る。障害は `roster` でなく、four-keys の CLI（`four-keys incident open|close`）で記す（[メンバーのあいだの決まり](/protocol/)の「思わぬ出来事」）。

- project の folder の `.claude/roles/config.jsonc` に `"four-keys": "http://127.0.0.1:8807"` を書くと送る。書かなければ何も送らない（警告も出さない）。直下の folder の設定に書いた値は読まない（castlist と同じ）。
- 送るのは、`container run` で `-d` が在り `--rm` が無く、ghcr の image（`ghcr.io/<owner>/<名>` に tag か digest の付いた物）を起こして、終了コードが 0 だった物だけ（一度きりの run と、ghcr でない image は送らない）。
- デプロイの id は `roster:<infra.jsonl に書いた時刻>:<環境>`。2 度送っても four-keys が 1 件にする。
- 過去の起こし直し（four-keys を設定する前の物）は、`roster four-keys backfill` が infra.jsonl の行を同じ絞りと同じ id で送る（生きた送りの後に打っても、2 度打っても 1 件。`--dry-run` で送る物を並べる）。溜めには入れず、four-keys が応えなくなった所で止まる（起こしてから打ち直す）。
- 送りは命令を止めない: 1 度だけ送り、2 秒まで待つ。届かなければ（応えない・503）、状態の folder の `four-keys-outbox/` に 1 件 1 file で溜め、次に送る時に先に（動き始めた順で）送る。four-keys が断った物（repo を足していない 404 など）は溜めず、`four-keys-refused.jsonl` に残す（repo を足した後に `roster four-keys backfill` で送り直せる。同じ id なので 2 件にならない。だから初めは、four-keys に `four-keys repo add` で repo を足してから、設定に URL を書く）。どちらの時も stderr に 1 行出し、命令の終了コードは替えない。送りの道の誤り（client を作れない・溜めの file を読めない）でも、命令は止めない。
- 環境変数 `ROSTER_FOUR_KEYS_URL` があれば、設定の値より先に使う。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_FOUR_KEYS_URL` | four-keys の URL（`http://127.0.0.1:<port>` か `http://localhost:<port>`） | 設定の `four-keys`。それも無ければ、何も送らない |

## メッセージを配る道

メンバーどうしのメッセージは、いつも NATS JetStream（[運用](/operations/#メッセージキューnats)）で配る。連携の道具（cmux）は、メッセージを運ばない。project ごとに選ぶ所は無い（roster を使う project では、NATS が動いていること）。

- `.claude/roles/config.jsonc` の `messages` に書けるのは `"nats"` だけで、書いても書かなくても同じ。前の版の `"cmux"` が残っていると、設定の誤りで止まり、その行を消すよう言う。
- `roster start` と `roster assign` は、起こす claude に、メッセージを渡す hook（`roster mail …`）をいつも付ける。前の版で起こした、hook を持たないメンバー宛ての物も NATS に置かれ、そのメンバーの `roster inbox` と送る前の検査が、命令の結果に本文を出す。
- 届き方・送る前の検査・状態の folder の file は、[メンバーのあいだの決まり](/protocol/#メッセージを-nats-で配る道)。確かめ方と戻し方は、[運用](/operations/#届くことを確かめる戻す)。

| 環境変数 | 決める物 | 無いとき |
|---|---|---|
| `ROSTER_NATS_URL` | NATS の URL（container の port の publish と同じにする） | `nats://127.0.0.1:4222` |

## 通知のバナー（任意）

画面の右上に出る通知のバナーは、cmux が居場所の Claude Code の通知（答え終わった・入力待ちの催促・許可/質問）のたびに出す。メンバーの居場所のバナーまで出ると、Product Manager が見る物が多すぎるので、`roster banner hook` を cmux の通知の hook に置き、居場所の役割 × きっかけで出すか消すかを選ぶ。消した通知も、cmux の通知の一覧と未読の印には残る。roster の名簿に無い居場所（roster の外の Claude Code）は cmux のまま。

### cmux.json に hook を足す

```sh
roster banner setup   # ~/.config/cmux/cmux.json に足す 1 行と手順を出す
roster banner check   # 設定と hook を確かめる
```

`roster banner setup` が出す欄を、`~/.config/cmux/cmux.json` の `notifications.hooks` に Product Manager が足す（roster は cmux.json を書き替えない）。hook は cmux の app から動き、shell の PATH を受け継がない（PATH は macOS の既定の `/usr/bin:/bin:/usr/sbin:/sbin` だけ）。そのため `cli/bin/roster` は、PATH に `node` が無ければ nodenv の shim（`${NODENV_ROOT:-~/.nodenv}/shims`）を、`cmux` が無ければ cmux の app の中の folder を自分で足す。命令は入口を呼ぶだけで、Node と cmux の path を書かないので、Node を上げても替えなくてよい。repo を移したときは打ち直す（[運用](/operations/#移す手順)）。

```sh
[ -x "$HOME/…/cli/bin/roster" ] || { echo '{}'; exit 0; }; exec "$HOME/…/cli/bin/roster" banner hook
```

命令の頭の検査は、入口が無い環境（roster を入れていない環境）で、何も替えずに（`{}` を返して）0 で終わるための物。dotfiles などで同じ cmux.json をいくつもの環境に配っても、roster の無い環境で通知のたびに失敗しない（バナーは cmux のまま出る）。入口が有って動けない時（node が見つからない・roster が落ちる）は、cmux はいつものバナーに加えて「Notification Hook Failed」を出す（黙ってバナーが消えはしない）。古い形の命令（頭に `PATH=…` を書いた物・入口の検査が無い物）が残っていると、`roster banner check` と TPM メンバーの `roster hello` が知らせる。

### `~/.config/roster/banner.jsonc`（任意）

何を出すかの設定。`$XDG_CONFIG_HOME` があれば `$XDG_CONFIG_HOME/roster/banner.jsonc`。バナーを見るのは project でなく人なので、`.claude/roles/config.jsonc` には書かない。無ければ次の既定と同じ。

古い名の頃の在り処 `~/.config/tpm/banner.jsonc` は読まない。そこに file が有れば、`roster banner check` と TPM メンバーの `roster hello` が、移す命令を添えて知らせる（新しい在り処にも有れば、古い方は消してよいと知らせる）。

```jsonc
{
  // 役割: tpm・software-engineer・tech-lead・devops-engineer・staff-engineer・sustaining-engineer・auditor と、ほかをまとめる "*"
  // きっかけ: turn（答え終わった）・idle（入力待ちの催促）・ask（許可/質問）
  // 値: "show"（出す）・"hide"（消す）・"pm-wait"（その回に roster wait pm を打った時だけ出す）
  "banner": {
    "tpm": { "turn": "pm-wait", "idle": "hide", "ask": "show" },
    "auditor": { "turn": "pm-wait", "idle": "hide", "ask": "show" },
    "*": { "turn": "hide", "idle": "hide", "ask": "show" },
  },
  // バナーを消す時に一緒に消す物: sound・paneFlash・reorderWorkspace
  "withBanner": ["sound"],
}
```

- 役割の欄は、書いたきっかけだけを上書きする（`"devops-engineer": { "turn": "show" }` なら、DevOps Engineer メンバーの答え終わったも出す）。
- 役割の名は `cli/src/protocol.ts` の `ROLES` の名と tpm（TPM メンバー）。ここに無い名を書くと、hook は設定を読めないとして止まる（`/dependabot-triage` は TPM メンバーが呼ぶ skill で、役割ではない）。
- `pm-wait` は「前に答え終わった時より後に `roster wait pm` を打った」回だけ出す。TPM メンバーは手が空くと `回答待ち(PM): 指示` のまま待つので、状態の字だけでは、メンバーのメッセージをひとりで片付けた回まで鳴ってしまうため。TPM メンバーは Product Manager に返して手を止める前に `roster wait pm` を打つ。
- 設定を読めない間、hook はバナーを消さず、記録に訳を書く。`roster banner check` が誤りを出す。
- hook が決めたことは、project の状態の folder の `banner.jsonl` に 1 行ずつ書く（7 日で消す）。`roster banner log` が新しい順に出す。
- すべての居場所でまとめて止めたいだけなら、cmux の設定（`notifications.agentTurnComplete`・`agentIdleReminder`・`agentPermissionPrompt`）でもできる。cmux を前にしている間のバナーをすべて消す `notifications.suppressWhenAppFocused` は、残したバナー（Product Manager を待つ・許可/質問）まで消すので勧めない。

## Dependabot の設定

Dependabot の skill を使う project では、`.claude/roles/config.jsonc` の `skill-sets` に `"dependabot"` を書き、次の 2 つを置く。`/tpm` の起動では Dependabot の PR を見ない。Product Manager が言ったときに TPM メンバーが `/dependabot-triage` を呼ぶ。skill セットを書かなければ `/dependabot-triage` は使えない。skill セットを書いても 2 つが無いと `/dependabot-triage` と `/sustaining-engineer` は止まる。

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
