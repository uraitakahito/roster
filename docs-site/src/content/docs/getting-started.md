---
title: はじめる
description: 枠の前に打つ初期化の 1 行（$roster_dir・$roster_ws と PATH）・Node と pnpm の入れ方・組織を組む手順（新しい環境の準備と、班の隣に組織の folder を作る roster setup の案）・roster start で起こす 1 行の出し方・roster のバージョンの上げ方。Auditor の起こし方。信頼のダイアログ
---

roster は組織の形で動く。HUMAN が `roster start` を打つと、組織の folder で Director（Director of Engineering。`/director`）が起き、Director が班の TPM（Technical Program Manager）メンバー（`roster assign tpm/<班> --role tpm --cwd <班の folder>`）と共通の DevOps Engineer メンバー（`roster assign devops --role devops-engineer`）と、作品の課題ごとの Visual Designer メンバー（`roster assign <Key> --role visual-designer`）を起こし、班の TPM メンバーが課題のメンバーを起こす。HUMAN が話すのは Director だけ。初めての機械では、下の「[組織を組む](#組織を組む)」の順に準備する。

## 初期化

この頁と[運用](/operations/)の命令を書いた枠は、roster の clone の置き場所を `$roster_dir`、`roster start` を打つ folder（組織か班の project の folder）を `$roster_ws` と書く。terminal を開いたら、枠を貼る前に、次の 1 行を 1 度打つ（2 度目からは履歴から呼ぶ。zsh なら Ctrl-R を押して `roster_dir` と打つ）。この 1 行の後なら、どの節の枠も書き替えずに貼れる。

```sh
roster_dir=~/projects/ai/roster roster_ws=~/projects/engineering; path=("$roster_dir/cli/bin" $path)
```

- 値は例。機械ごとに、自分の置き場所に書き替える。下の「組織を組む」のとおり班の folder の直下に clone したなら、初めの準備の間は、`roster_ws` を班の folder に、`roster_dir` を `roster_ws` の path に `/roster` を足した path にする（例 `roster_dir=~/work/ai/roster roster_ws=~/work/ai`。左の `roster_dir` を代入する時には `roster_ws` がまだ決まっていないので、`$roster_ws/roster` とは書かない）。組織を組んだ後は、`roster_ws` を組織の folder にしてよい（例の値はこの形）。
- 2 つは、export しない小文字の shell 変数にする。roster は `ROSTER_PROJECT`・`ROSTER_STATE` など `ROSTER_` で始まる環境変数を 30 余り読むので、`ROSTER_` で始めない・export しない（export すると、roster と、roster が起こすメンバーに渡る）。
- `path=(…)` は zsh の書き方で、`$roster_dir/cli/bin` を PATH の頭に足す。枠の `roster` の命令は、この PATH で clone の `cli/bin/roster` を呼ぶ。bash なら `PATH="$roster_dir/cli/bin:$PATH"`。
- 変数も PATH も、打った shell の中だけで効く。ほかの terminal（新しく開いた terminal・Herdr.app の窓で作った terminal）では、先にこの 1 行を打つ。打ち忘れた時は、`${roster_dir:?…}`・`${roster_ws:?…}` が「先に初期化の 1 行を打つ」と出して、その行を止める。bash では止まった行の次の行は動くので、枠の命令は行ごとに `cd "${…:?…}" &&` で始め、今いる folder では動かないようにしてある（folder を名指す `roster start --verbose <folder>` などは除く）。

## Node と pnpm を入れる

Node の version は repo の一番上の `.node-version` で決める。nodenv で入れる。roster の clone がまだなら、先に下の「[組織を組む](#組織を組む)」の 2 をする。

```sh
cd "${roster_dir:?先に初期化の 1 行を打つ}" && nodenv install   # .node-version の version を入れる（入っていれば何もしない）
npm install -g corepack && corepack enable && nodenv rehash   # pnpm を出す（Node 25 から corepack は Node に入っていない）
cd "${roster_dir:?先に初期化の 1 行を打つ}/cli" && pnpm -v   # cli/package.json の packageManager のバージョンが出る
```

## 組織を組む

新しい環境で初めて roster を動かす時に、1 度だけ次の順で準備する。初めに作る folder が班になり、4 の `roster setup` が、その隣に組織の folder（既定の名 `engineering`）を作る。下の例では、班の folder を `<parent>/ai` と書く（名と置き場は自由。home の下に置く）。

```text
<parent>/
├── engineering/   ← 組織: .claude/roles/config.jsonc に castlist と "org": true（4 の roster setup が作る）
└── ai/            ← 班: .claude/roles/config.jsonc に "director": "engineering" と castlist（4 の roster setup が書く。直下に roster の clone）
```

1. Apple Container を入れる（[release](https://github.com/apple/container/releases) の installer）。
2. 班の folder を作り、その直下に roster を clone する。先に上の「[初期化](#初期化)」の 1 行を打つ。この時、`roster_ws` は作る folder の path に、`roster_dir` はその path に `/roster` を足した path にする（`$roster_ws/roster` とは書かない。上の「初期化」の注）。

   ```sh
   mkdir -p "${roster_ws:?先に初期化の 1 行を打つ}" && cd "$roster_ws" && git clone https://github.com/uraitakahito/roster.git
   ```

   castlist・artifact-shelf・message-records・lightboard は clone しない（container は、4 の `roster setup` が公開の image から作る）。それらの container を守る宣言（`guard`・`match`）も、4 の `roster setup` が組織の設定に書く（roster の repo が持つ写しから。[運用の「新しい環境の準備」](/operations/#新しい環境の準備roster-setup)）。roster は直下の folder（clone）の設定から守りの宣言を読まないので、ほかの repo を clone しても守りは増えない（[設定の「直下の folder の設定」](/configuration/#直下の-folder-の設定)。repo の宣言を足す道は[設定の「組織の守り」](/configuration/#組織の守り)）。バージョンの比べは、宣言の `version.repo` の GitHub の repo の tag を読む。
3. Node と pnpm を入れ（上の節）、roster の依存を入れる。

   ```sh
   cd "${roster_dir:?先に初期化の 1 行を打つ}/cli" && pnpm install --frozen-lockfile
   ```

4. 班の folder で `roster setup` を打つ。組織が見つからないので、setup は初めに組織を組む案を出して `この案で組織を組みますか？ [y/N]` と聞く（`--check` は案を出すだけで、何も書かずに 10 で終わる）。y なら、組織の設定（`castlist` と `"org": true`）を作り、班の設定に `"director"` と `castlist` を足してから、組織の準備（container を作る・起こす）に進む。書く前の控えと記録の行は、`roster infra adopt` と同じ形で組織の状態の folder に残り、出力の「戻す:」の行に戻し方が出る（[設定の「組織の守り」](/configuration/#組織の守り)）。

   ```sh
   cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup --check   # 見るだけ（組織を組む案を出す。何も書かない）
   cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup           # 案に y で組織を組み、続けて準備の一覧を見せ、y で作る
   ```

   詳しくは、[運用の「新しい環境の準備（roster setup）」](/operations/#新しい環境の準備roster-setup)にある。前のバージョンの roster の container（前の名 `pagetray.box` など）が残っている機械では、setup が後の段を作れずに止まり、「バージョンを上げる手順」に HUMAN が打つ行を出す（roster がまだ起きないので、DevOps Engineer メンバーには頼めない。[運用の「roster がまだ起きない機械で HUMAN が打つ時」](/operations/#roster-がまだ起きない機械で-human-が打つ時local-27)）。image に latest の tag は無いので、出た行のバージョンと digest で取る。container が止まった時（PC の再起動の後など）も、同じ `roster setup` を打つ（[運用の「止まった時」](/operations/#止まった時pc-の再起動の後など)）。
   画面（heptascope などの、lightboard の上の帯から開く画面とその聞く先）は、setup が宣言を組織の設定に書き、段 9 に並べるが、作らない。無い画面は段 9 に「作る手順」の URL と一緒に出るので、roster start の後に、Director に「無い container を作る」と頼む（作るのは DevOps Engineer メンバー。[運用の「設定が宣言した container（段 9）」](/operations/#設定が宣言した-container段-9)）。
5. 下の「起動のしかた」で `roster start` を打つ（班の folder でも組織の folder でもよい。組織の folder で Director が起きる）。共有の物の宣言が組織の設定に足りないと警告が出るので、`w` で写す（書く先は組織の設定。[運用の「ほかの project で使う」](/operations/#ほかの-project-で使う)）。
6. Director が、班の TPM メンバーを `roster assign tpm/ai --role tpm --cwd <parent>/ai` で起こす（Key は `tpm/<班の folder の名>`）。班の TPM メンバーが落ちた時も、Director が同じ命令で起こし直す。

組織を組んだ後、`roster setup` は班の folder でも組織の folder でも打てる（どちらでも組織の設定の castlist を読む）。同じ `<parent>` の下のほかの folder で打つ `roster start` も、この組織で Director を起こす（[運用の「組織と班」](/operations/#組織と班)）。

### 案のとおりに組めない時

- 組織を組む案は、HUMAN が端末で打った `roster setup`（`--check` でない）と `roster start` だけが聞く。4 の前に `roster start` を打っても同じ案が出て、y なら組んでから Director を起こす（castlist がまだ起きていないと止まるので、その時は 4 の `roster setup` を打ってから、もう 1 度 `roster start`）。N なら何も書かず、何も起こさずに、この節の URL を出して終わる。
- 隣の `engineering` が組織でない物で使われている時は、何も書かずに断る。別の名にするなら `roster setup --org-name <名>`（`roster start` にも同じオプションがある）。`<parent>` の直下に組織が 2 つ以上ある時は、どれにつなぐかを `--org-name <名>` で選ぶ。班の設定に `director` が在れば、その名の組織を組む（違う名で組むなら、先に班の設定の `director` を直す）。
- home そのものと、roster の clone の中では断る（home そのものなら、班にする folder を home の下に作り、そこで打つ。clone の中なら、clone の上の班の folder で打つ）。home の外では案を出さない（roster は home の外で組織を探さない）。
- 手で組むなら: 組織の folder を作って `.claude/roles/config.jsonc` に `{ "castlist": "http://127.0.0.1:8802", "org": true }` を書き、班の folder の設定に `"director": "<組織の folder の名>"` と同じ `castlist` を足す。
- 組織の無い形で動かしていた folder（前のバージョンの 1 班の形）から移す時は、先に動いている TPM メンバーとメンバーを全て閉じてから、その folder で 4 を打つ。班の設定の `castlist` は組織の設定に写り、班の欄も残る（班の TPM メンバーとメンバーは、班の設定の castlist だけを読む）。前の状態の folder（名簿・ページ）は引き継がない（状態の folder は組織ごと。[運用の「組織と班」](/operations/#組織と班)）。


## 起動のしかた

PC を起こし直した後（毎朝も）は、`roster start` の前に `roster setup` で止まっている container を起こす（Apple Container には起き直しの決まりが無く、PC を起こし直すと container は止まったまま。`roster start` は container を起こさない）。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup --check   # 止まっている物を見る（何も起こさない）
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup           # 一覧を見せ、y で、止まっている物をまとめて起こす
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster start --verbose
```

- 段 9 に「無い（setup は作らない）」と出た画面は、setup では作られない。`roster start` で起きた Director（1 班なら TPM メンバー）に、作るよう頼む（作るのは DevOps Engineer メンバー。[運用の「設定が宣言した container（段 9）」](/operations/#設定が宣言した-container段-9)）。
- `roster setup` を打たずに `roster start` を打っても、組織の設定で `start` を書いた container に止まっている物があれば、名を挙げて「先に roster setup」と出し、`このまま Director を起こしますか？ [y/N]` と聞く（1 班なら「TPM メンバーを」。既定は N で、起こさずに終わる。container system が止まっていれば、その旨の 1 行を出して聞く）。知らせるだけで、起こすのは `roster setup`（[運用の「止まった時」](/operations/#止まった時pc-の再起動の後など)）。

`roster start` を打つ。その terminal で、組織の folder で Director（Claude Code）が起きて、最初のプロンプトとして `/director` が送られる。組織が見つからなければ、起こす前に上の「[組織を組む](#組織を組む)」の案を出して [y/N] を聞く。打つのは、Herdr.app の窓で作った terminal（起きたメンバーは、打った terminal を自分の居場所にする）。頭に付けた `ROSTER_MODEL`・`ROSTER_EFFORT` が、起きたメンバーと、そのメンバーが起こすメンバーの model と effort になる（例の値は既定と同じ）。

```sh
cd "${roster_dir:?先に初期化の 1 行を打つ}/cli" && pnpm install --frozen-lockfile   # build は無い（roster は src/ を node で直に動かす）
cd "${roster_ws:?先に初期化の 1 行を打つ}" && ROSTER_MODEL=claude-opus-5-5 ROSTER_EFFORT=medium roster start --verbose   # 今いる folder から組織を探して起こす（見つからなければ、組織を組む案を出して [y/N] を聞く）
roster start --verbose <folder>    # その folder から組織を探して起こす（見つからなければ、その folder を班にして組織を組む案を出して [y/N] を聞く）
roster start --print               # 起こさずに、起こす 1 行を出す（別の terminal で打つ・中身を見る時。組織を組む案は聞かない）
```

いつも同じ値で起こすなら、shell の profile（~/.zshrc など）で export しておく。値が使われる順などは、[設定の「model などの既定の環境変数（任意）」](/configuration/#model-などの既定の環境変数任意)にある。

## roster のバージョンを上げる

roster の repo の main に新しい変更が入ったら、手元の clone を pull して、`roster setup` で止まっている物を起こす。上の「[初期化](#初期化)」の 1 行の後に、次の枠を貼る。

```sh
(
  cd "${roster_dir:?先に初期化の 1 行を打つ}" && git pull --ff-only &&
  cd cli && pnpm install --frozen-lockfile &&
  cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup
)
```

Director（1 班なら TPM メンバー）が動いていなければ、続けて起こす。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster start --verbose
```

- **`( … )` と `&&`**: 枠を subshell で包むので、打った後も今いる folder は変わらない。`&&` でつなぐので、pull か `pnpm install` が失敗したら先へ進まない。
- **`roster setup --check` を前に置かない**: `roster setup` は、y を押す前に `--check` と同じ一覧を見せる。`--check` は作る・起こす物があると 10 で終わるので（[運用の「新しい環境の準備」](/operations/#新しい環境の準備roster-setup)の終了コード）、`&&` でつなぐと、起こす物がある時に限って setup が動かない。一覧だけを見たい時は、`roster setup --check` を別に打つ。

- **なぜ pull が要るか**: `roster` は clone の中の file を読んで動く。pull しないと、`roster setup` は前の宣言（roster が持つ画面の宣言 `cli/screen-infra.jsonc`・基盤の container のバージョンの file `.castlist-version` など）のまま動き、`roster start` の知らせなどの新しい振る舞いも入らない。
- **`pnpm install` はいつも打つ**: 依存（`cli/pnpm-lock.yaml`）が変わったかを見分けなくてよいように、毎回打つ。変わっていなければ何も入れ直さずに終わる。
- **`roster setup` はバージョンを上げない**: 止まっている物を起こし、無い物を作るだけ。動いている container が repo のバージョンの file より古ければ、`--check` の一覧にバージョンの注と上げる手順が出る（上げるのは DevOps Engineer メンバー。[運用の「設定が宣言した container（段 9）」](/operations/#設定が宣言した-container段-9)）。
- **メンバーが動いている間に pull してよいか**: よい。`roster` は build をせず、命令のたびに clone の `src/` を node で直に読む（`cli/bin/roster`）ので、pull の後に打たれた命令と hook から新しい作りで動く。メンバーを閉じなくてよく、動いている Director・TPM メンバーはそのまま使える。ただし、pull の時に動いていた命令（裏で待つ `roster ship`・`roster watch` など）は、起動した時に読んだ作りのまま、終わりまで動く。一部の file（メッセージキューにつなぐ `mailroom/nats.ts`）は初めて使う時に読むので、その命令の中で新旧の作りがまたがることがある。merge や push の途中の命令が動いていない時に pull すると、このまたがりを避けられる。また、動いているメンバーは、起動した時に読んだ skill と決まり（roster の repo の `skill-sets` の中）のまま動く。命令の形や決まりを変えた更新の後は、そのメンバーを閉じて起こし直すと新しい決まりになる。

## Auditor を起こす

監査（メンバーの仕組みが信頼でき、安全で、むだなく回っているかを見る）は、Auditor が `Audit` の居場所でする。Auditor は自動では起きない。HUMAN が自分の手で起こし、その居場所で監査を呼ぶ（目安は週 1）。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster audit start   # 組織か 1 班の project の folder で。Herdr.app の窓で作った terminal で打つ
```

- Herdr.app に `Audit` の居場所ができ、Auditor が名乗って待つ。Auditor は組織に 1 人（どこで打っても、組織の Director の project で起こす。組織が無ければ、打った project で起こす）。もうあれば、起こさずに「その居場所で `/clear` を打ってから、`/audit` を呼んでください」と返す。
- TPM メンバーとほかのメンバーの居場所からは打てない（命令と guard が止める）。
- 既定の model は Fable 5.2・effort は high。替えるなら `--model`・`--effort` を付けるか、`.claude/roles/config.jsonc` の `auditor` に書く。

起きた `Audit` の居場所で打つ。

| 打つ字 | すること |
|---|---|
| `/audit` | 定期の監査 |
| `/audit 7 9` | 臨時の監査。台帳の番号で件を名指す |

2 度目からは、先に `/clear` を打つ。報告の読み方と答え方、Auditor の閉じ方は、[運用の「監査（Auditor）」](/operations/#監査auditor)にある。

## 信頼のダイアログ

`--add-dir` の先が信頼されていないと、対話で起こしたときに「Adding a new directory … trust?」のダイアログで止まる（既定は No・`-p` では出ない）。

![信頼のダイアログ。「Adding a new directory:」と folder の path の下に、This session hasn't worked here before. Is this a directory you created or one you trust? と No, exit（既定）・Yes, add it が出る](../../assets/screens/trust-dialog.webp)

画面は「Adding a new directory:」と folder の path の下の部分。

- 信頼は、信頼した folder が git の repo ならその repo 全体に、そうでなければその下の全部に効く。**この repo は別の git の repo なので、信頼済みの folder の下に置いても信頼は及ばない**（信頼済みの folder の下の、git の repo でない folder では出なかった）。
- 置いた場所ごとに、**この repo の folder で 1 度 Claude Code を対話で起こし**、「Yes, I trust this folder」を選んでおく。信頼は残る。
- 起こしたメンバーがこのダイアログで止まると、メンバーが名乗らない。`roster assign` は 90 秒待っても名乗らなければ画面を読み、このダイアログなら Yes を押さずに閉じて、人に信頼を頼むよう返す。
