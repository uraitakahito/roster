---
title: はじめる
description: Node と pnpm の入れ方・install と、TPM メンバーを起こす 1 行の出し方。Auditor の起こし方。信頼のダイアログ
---

## Node と pnpm を入れる

Node の version は repo の一番上の `.node-version` で決める（GitHub Actions も同じファイルを読む）。nodenv で入れる。

```sh
cd </foo/bar/roster> # rosterの置き場所
nodenv install       # .node-version の version を入れる（入っていれば何もしない）
npm install -g corepack && corepack enable && nodenv rehash   # pnpm を出す（Node 25 から corepack は Node に入っていない）
(cd cli && pnpm -v) # cli/package.json の packageManager の版が出る
```

corepack は、`pnpm` を打った folder から上へ `package.json` を探し、その `packageManager` で pnpm の版を決める。`--dir`（`-C`）の先は見ない。roster の一番上には `package.json` が無いので、`pnpm` は `cli/`（docs なら `docs-site/`）に入ってから打つ。一番上で打つと、corepack が前に使った版か最新の版を出し、それが `packageManager` と合わなければ止まる。

pnpm は Node の version ごとに入る。`.node-version` を上げたら、新しい version でもう 1 度 corepack を入れる。合わない Node で `pnpm install` を打つと、`engines.node` の誤りで止まる（`pnpm-workspace.yaml` の `engineStrict`）。

## 新しい機械で準備する

まっさらな機械を、初めて roster を動かす機械にする時は、TPM メンバーを起こす前に、次の順で準備する（2 度目からは要らない）。

1. Apple Container を入れる（[release](https://github.com/apple/container/releases) の installer。管理者のパスワードを聞かれる）。
2. Node と pnpm を入れ（上の節）、roster の `cli/` で `pnpm install --frozen-lockfile` を打つ。
3. project の folder（TPM メンバーを起こす folder）を作り、使う repo（roster・castlist・artifact-shelf・pagetray・callboard）を clone して置く。
4. project の folder で `roster setup` を打つ。DNS の domain `box`・castlist・NATS・artifact-shelf・pagetray・callboard の、無い物だけを順に作る。先に一覧を見せて `[y/N]` で聞き、管理者のパスワードを聞くのは、box が無い時の `sudo container system dns create box` の 1 度だけ。最後に、画面（callboard）が castlist・artifact-shelf・pagetray に名でつながるかを確かめる。

   ```sh
   cd </your/workspace>
   /foo/bar/roster/cli/bin/roster setup --check   # 見るだけ（何も作らない）
   /foo/bar/roster/cli/bin/roster setup
   ```

   打つのは Product Manager の terminal だけ（Claude Code の中からは打てない）。途中で落ちたら、直してから打ち直す（済んだ物は飛ばす）。詳しくは[運用の「新しい機械の準備」](/operations/#新しい機械の準備roster-setup)。

   PC の再起動の後などに container が止まった時も、同じ `roster setup` を 1 度打てば、止まっている物を `[y/N]` 1 つでまとめて起こす（`--check` の「setup が打つ: …」の行を 1 つずつ写して打たなくてよい。[運用の「止まった時」](/operations/#止まった時pc-の再起動の後など)）。使用量の画面（hexascope `http://127.0.0.1:8804/`）・authzdesk・four-keys のように、各 repo の設定が「起こし直す container」（`infra` の `start`）を宣言した物も、同じ一覧の段 8 に出て、一緒に起きる（作るのは、それぞれの repo の docs の「動かす」。[運用の段 8](/operations/#設定が宣言した-container段-8)）。画面が開かない（「接続できません」）時は、まずこれを打つ。
5. 下の「起動のしかた」で TPM メンバーを起こす。

## 起動のしかた

作業する folder で `cli/bin/roster start` を打つ。その terminal で TPM メンバー（Claude Code）が起き、最初の入力 `/tpm` が動く。写して打つ物は無い。

```sh
cd </foo/bar/roster> # rosterの置き場所
cd cli && pnpm install --frozen-lockfile   # build は無い（roster は src/ を node で直に動かす）
cd </your/workspace> # あなたが作業する場所
/foo/bar/roster/cli/bin/roster start --verbose             # 今いる folder で TPM メンバーを起こす
/foo/bar/roster/cli/bin/roster start --verbose <folder>    # その folder で起こす
/foo/bar/roster/cli/bin/roster start --print               # 起こさずに、起こす 1 行を出す（別の terminal で打つ・中身を見る時）
```

メンバーどうしのメッセージは、メッセージキュー（NATS JetStream）で配る。TPM メンバーを起こす前に、roster を動かす機械で NATS が動いていること（起こし方は[運用](/operations/#メッセージキューnats)）。止まっていると、送る命令は「メッセージキューが応えません。送っていません」で止まる（`roster report incident` だけは、台帳に書いて、送っていない事を出して終わる）。

`roster start` は、folder と、その直下の folder の `.claude/roles/config.jsonc`（[設定](/configuration/#直下の-folder-の設定)）を読み、`skill-sets` を確かめて、その terminal で `claude` を起こす（claude が終われば、その終了コードで終わる）。castlist・infra を設定していない警告や、MCP につながらない警告を出した時は、claude の画面が警告を押し流さないよう、「Enter で起こす（やめるなら Ctrl-C）」で 1 度待つ。

`--print` を付けた時と、stdin・stdout・stderr のどれかが端末でない時（`$(roster start)`・メンバーの Bash の中など）・Claude Code の中（`CLAUDECODE=1`）で打った時は、起こさずに、起こす 1 行を stdout に出す（前の版の `roster start` と同じ 1 行。メンバーや TPM メンバーの中で claude が入れ子に起きないため）。端末で起こす時も、動くのはこの 1 行そのもの: node は 1 行を `cli/bin/roster`（sh）に渡して終わり、sh が、打った shell の環境（roster が手を入れる前の `PATH`）のまま `sh -c` で動かす（node の環境〔nodenv の `NODENV_*` など〕は claude に入らず、claude の上に node も残らない。`cli/src/start-launch.ts`）。1 行の中身は次のとおり。

起こす 1 行は素の `sh` で動くので、`claude` は打った shell の `PATH` に要る（alias や shell の関数だけで持つ機械では、`roster start` は「PATH に claude がありません」と出して止まる。その時は `roster start --print` の 1 行を写して打つ）。

```sh
# skill-sets が無い（既定）
cd <folder> && PATH=<repo>/cli/bin:"$PATH" PAGETRAY_LANG=ja ARTIFACT_SHELF_LANG=ja claude --model claude-opus-5-5 --effort medium --permission-mode bypassPermissions --settings '{"hooks":{…}}' --append-system-prompt '画面への返事は…' --add-dir <repo>/skill-sets/core -- /tpm
# "skill-sets": ["dependabot"]
cd <folder> && PATH=<repo>/cli/bin:"$PATH" PAGETRAY_LANG=ja ARTIFACT_SHELF_LANG=ja claude --model claude-opus-5-5 --effort medium --permission-mode bypassPermissions --settings '{"hooks":{…}}' --append-system-prompt '画面への返事は…' --add-dir <repo>/skill-sets/core <repo>/skill-sets/dependabot -- /tpm
```

**最初の入力は `--` の後に置く**（`--add-dir` は後ろの語もまとめて folder として読むため）。

1 行の頭の `PAGETRAY_LANG=ja`・`ARTIFACT_SHELF_LANG=ja` は、メッセージの記録の CLI（`pagetray`）と置き場の CLI（`artifact-shelf`）の言語を日本語に決める（pagetray 2.1.0 から、言語の環境が無いと英語で出す。artifact-shelf も同じ。メンバーには `roster` が同じ物を渡す）。

### model と effort を替える

起こす claude の `--model claude-opus-5-5 --effort medium --permission-mode bypassPermissions` は既定。替えるときは（`--print` の 1 行も書き替えず）、環境変数 `ROSTER_MODEL`・`ROSTER_EFFORT`・`ROSTER_PERMISSION_MODE` を書いてから `roster start` を打つ。

```sh
# いつも替える: shell の profile（~/.zshrc など）で export する。TPM メンバーにも、TPM メンバーが起こすメンバーにも効く
export ROSTER_MODEL=claude-fable-5-2
export ROSTER_EFFORT=medium

# 1 回だけ替える: roster start の前に付ける。起きた TPM メンバーと、その TPM メンバーが起こすメンバーに効く
ROSTER_EFFORT=high /foo/bar/roster/cli/bin/roster start
```

`roster start` は、書いてある `ROSTER_MODEL`・`ROSTER_EFFORT`・`ROSTER_PERMISSION_MODE` を、起こす claude の環境変数にも入れる（`--print` の 1 行では頭の `PATH=…` の隣）。1 回だけ付けた値も TPM メンバーの Claude Code の環境に入るので、TPM メンバーの状態の `model` と、`roster assign` で起こすメンバーに、profile に書いたときと同じに効く。

```sh
# ROSTER_EFFORT=high roster start --print が出す 1 行（skill-sets が無いとき）
cd <folder> && PATH=<repo>/cli/bin:"$PATH" PAGETRAY_LANG=ja ARTIFACT_SHELF_LANG=ja ROSTER_EFFORT=high claude --model claude-opus-5-5 --effort high --permission-mode bypassPermissions --settings '…' --append-system-prompt '画面への返事は…' --add-dir <repo>/skill-sets/core -- /tpm
```

欄ごとに、命令の旗（`roster assign --model` など）> `.claude/roles/config.jsonc` のメンバーの欄 > 環境変数 > コードの既定 の順で、先に値がある物が使われる。project の config に `"devops-engineer": { "effort": "low" }` と書いてあれば、`ROSTER_EFFORT=high` でもその project の DevOps Engineer メンバーは low のまま。表は[設定](/configuration/#model-などの既定の環境変数任意)。

## Auditor を起こす

監査（メンバーの仕組みが信頼でき、安全で、むだなく回っているかを見る）は、Auditor が `Audit` の居場所でする。Auditor は自動では起きない。Product Manager が自分の手で起こし、その居場所で監査を呼ぶ（目安は週 1）。

```sh
cd </your/workspace> # TPM メンバーを起こした folder
/foo/bar/roster/cli/bin/roster audit start   # cmux の中の shell で打つ
```

- cmux に `Audit` の居場所ができ、Auditor が名乗って待つ。Auditor は project に 1 人。もうあれば、起こさずに「その居場所で `/clear` を打ってから、`/audit` を呼んでください」と返す。
- TPM メンバーとほかのメンバーの居場所からは打てない（命令と guard が止める）。
- 既定の model は Fable 5.2・effort は high。替えるなら `--model`・`--effort` を付けるか、`.claude/roles/config.jsonc` の `auditor` に書く。

起きた `Audit` の居場所で打つ。

| 打つ字 | すること |
|---|---|
| `/audit` | 定期の監査 |
| `/audit 7 9` | 臨時の監査。台帳の番号で件を名指す |

2 度目からは、先に `/clear` を打つ。報告の読み方と答え方、Auditor の閉じ方は[運用の「監査」](/operations/#監査auditor)。

## 信頼のダイアログ

`--add-dir` の先が信頼されていないと、対話で起こしたときに「Adding a new directory … trust?」のダイアログで止まる（既定は No・`-p` では出ない）。

![信頼のダイアログ。「Adding a new directory:」と folder の path の下に、This session hasn't worked here before. Is this a directory you created or one you trust? と No, exit（既定）・Yes, add it が出る](../../assets/screens/trust-dialog.webp)

画面は「Adding a new directory:」と folder の path の下の部分。

- 信頼は、信頼した folder が git の repo ならその repo 全体に、そうでなければその下の全部に効く。**この repo は別の git の repo なので、信頼済みの folder の下に置いても信頼は及ばない**（信頼済みの folder の下の、git の repo でない folder では出なかった）。
- 置いた場所ごとに、**この repo の folder で 1 度 Claude Code を対話で起こし**、「Yes, I trust this folder」を選んでおく。信頼は残る。
- 起こしたメンバーがこのダイアログで止まると、メンバーが名乗らない。`roster assign` は 90 秒待っても名乗らなければ画面を読み、このダイアログなら Yes を押さずに閉じて、人に信頼を頼むよう返す。
