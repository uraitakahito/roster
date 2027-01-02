---
title: 運用
description: この repo を別の folder へ移す手順、Node の version の上げ方、依存が増えた PR を merge した後の手、セッションの台帳（castlist）が止まった時、ページの置き場（artifact-shelf）とメッセージの記録（message-records）の起こし方と保ち方、画面のサーバー（lightboard）の起こし方、使用量を見る画面（heptascope）の起こし方、メッセージキュー（NATS）の起こし方と止まった時、手元の builder（buildkit）の守り、レビュー（Staff Engineer メンバー）と監査（Auditor）の運び、課題の時間の分け（roster time）、image の digest を registry で読む（roster image digest）、CI と GitHub の見張り（roster watch）、push の前の確かめ（roster push）、メンバーが落ちた後の調べ方
---

## 課題の時間の分け（roster time）

課題に時間がかかった時に、何に使われたか（メンバーの手が動いていたのか・誰かの答えを待っていたのか・仕組み全体が止まっていたのか）を、メンバーの状態の記録から集計して表示する。1 つの課題を複数のメンバーで分担した時（[分けた課題](#分けた課題tech-lead-メンバーと-repo-のメンバー)）に、かかる時間が短くなったかを、後から確かめるのにも使える。読むだけの命令で、どのメンバーも打てるので、TPM（Technical Program Manager）メンバーに聞けばよい。

```sh
roster time AI-36            # 始めから終わりまで・どれかのメンバーが作業中だった時間・長い空き・メンバーごとの時間
roster time AI-36 --gap 30   # 長い空きとみなす長さ（分。既定は 60）
```

- 集めるのは、その課題のメンバー・Staff Engineer メンバー・Tech Lead メンバーが起こした repo のメンバー（とその Staff Engineer メンバー）の、状態 `wait` の移りの記録（状態の folder の `waits.jsonl`）。TPM メンバーの状態は入れない。
- **メンバーごと**: 状態の字の種類（作業中・HUMAN 待ち・TPM 待ち・Lead 待ち・レビュー待ち）ごとの時間。Staff Engineer メンバーが次の頼みを待つ間は「次の頼み待ち」と分けて出す（課題のメンバーが判定を待つ「レビュー待ち」と混ぜない）。決まった字に当たらない状態（`メッセージキューが応えません`・`メッセージキューの写しが遅れています`）は、その字を名にして数える。状態は、次に替えるまで続いたとして数える。片付けの終わり（【end】）を送った後の状態は、次に作業中になるまで、どの種類にも数えない（メンバーが閉じられるのを待つ間。メンバーを交代した Key では、次のメンバーの名乗りから、また数える）。メンバーの最後の状態は、課題の最後の記録の時刻まで続いたとする（1 行目に、最後の記録が何かを出す）。メンバーの分を足すと、始めから終わりまでより長くなる。
- **どれかのメンバーが作業中**: メンバーの作業中の間を、重なりを 1 度だけ数えて足した物。
- **長い空き**: どのメンバーの記録（状態の移り・送ったメッセージ・送る前の検査や guard が止めた回）も、決めた長さより長く動かなかった間。空きごとに、その間のメンバーの状態を出す（片付けを終えたメンバーは出さない）。**空きは「roster の命令を打たなかった間」**なので、メンバーが roster を打たずに長く手を動かした間（大きい実装・長い試験）も空きに入る。状態が「作業中」のまま空いた間（host の止まり・利用の上限など）は、状態だけでは見えないので、「うち、長い空きに重なる分」で見る。HUMAN の答えを待った間も、空きとして出る（状態が HUMAN 待ち・TPM 待ち）。
- 測れない物: subagent の動き・CI の待ち・Claude Code の session の記録の時刻は読まない（roster の記録だけを読む）。メンバーを閉じた時刻も、状態の記録に無い。状態は、メンバーが `roster wait` などで替えた字なので、答えが来た後に `roster wait work` を打ち忘れると、動いていた間も待ちに数えられる。session の記録も見た集計より、空きと待ちを多めに見積もる。
- 状態の移りを書くのは、`roster hello`（メンバーの名乗り）・`roster wait`・送る命令（【done】の後の待ちなど）・メッセージキューの止まり。メンバーの名乗りとメッセージキューの止まりは、この命令を入れたバージョンから書くので、それより前の課題は、最初の `roster wait` から数え始まる（メンバーを交代した後のメンバーも、同じく最初の `roster wait work` から）。

## 起動時に読んだ物の照らし（roster reads）

`roster reads show` は、メンバーが起動時に読んだ物を、役ごとの読むはずの物と照らして出す（local-114）。メンバーは自分の物を、TPM メンバーは `--key <名簿の Key>` でメンバーの物を見る。`--json` で JSON を出す。置き場には送らない。

- 読むはずの物: HUMAN の CLAUDE.md（設定の folder は会話の記録の path から引く）・名簿の cwd から上の folder の CLAUDE.md・`.claude/CLAUDE.md`・`CLAUDE.local.md`（家の folder の `.claude/CLAUDE.md` は除く）・それらが取り込みの書き方（`@path`）で指す file・役割の SKILL.md・`_shared/protocol.md`・名簿の今の依頼書。
- 読んだかは、メンバーの会話の記録（名簿の行にある起こしのうち、いちばん新しい session の控えの `transcript`）から見る。見るのは、起動時と圧縮の後の指示の読み込み（`instructions`）・skill の読み込み・Read（返した行の番号を重ねて、全部か一部かを見る）・Bash（`cd` と同じ命令の中の単純な代入を解き、`cat` と `-n` の無い `sed` は全部、`sed -n '<a>,<b>p'` はその行（範囲が幾つあっても、それぞれの行だけ）。出力を pipe で絞った物（後ろがそのまま見せる `cat`・`less`・`more`・`tee` と、空の行だけを落とす `grep -v '^$'` のほか）と、ほかの命令で名指しただけの物・redirect（`>` など）の先・出力を file に書いた物は数えない）。依頼書は、`roster page path` の出力の path を読んだ時に読んだとする。
- いちばん後の圧縮の境より前の読みは、境が残した行でなければ数えない（「圧縮の後に読み直していない」と出す）。
- 印: ✓ 全部読んだ・◔ 一部だけ読んだ（protocol.md）・✗ 読んでいない（file が無い時は「file が無い」）・◐ 読んだ後に file が変わった（指示の file は記録の中身と disk を前後の空白を落として比べ、SKILL.md と protocol.md は disk の変えた時刻で比べる）・＋ 別の役の物（TPM・Director の名簿の cwd の auto memory を、TPM・Director でないメンバーが読んだ）。読むはずの物の外の auto memory と、作業の途中で読み込んだ入れ子の CLAUDE.md（作業の repo の決まり）も並べる。初めの行の数は「全部読んだ読むはずの物 / 読むはずの物」。
- `roster reads sync` は、自分の会話の記録の増えた所だけを読んで照らし、結果（`reads.json`。課題の Key の下。Staff Engineer メンバーも、頼んだ課題の Key の下）と、読んだ時の写し（中身の指紋ごとに 1 つ。project に共通の Key `reads` の下の `read-<指紋の頭 12 字>.txt`）を置き場に置く。打つのは、`roster hello` の終わりと、メンバーが手を止めるたびの Stop の hook（裏で動かす）。読んだ位置・前の結果・結果をまだ見ていない Read・Bash の呼び（次の sync が結果と結ぶ）は状態の folder の `reads/<session>.json` に持ち（Bash の命令は字を持たず、名指した file と読み方に解いて持つ）、同じ folder のロックを取れない時（ほかの sync が動いている）は何もしない。結果が前に置いた物と同じなら置かない。写しは、中身の家の folder を `~` に縮めてから置き、秘密の形に当たる物は置かずに行に `copyNote: secret` だけを残す。置き場か castlist が応えない時は、控えを替えずに 1 行を出して 0 で終わり、次の sync が同じ所を読み直して置く。依頼書の行の写しは、そのページの URL。SKILL.md・protocol.md は、照らした時の disk の中身を写す（読んだ後に変わった ◐ の行は、disk の中身が読んだ時の物でないので写さない）。
- path は家の folder を `~` に縮めて出し、JSON に読んだ中身は入れない。会話の記録の `session_context` の行（HUMAN の email が入る）は読まない。Codex CLI の会話は記録の形が違うので照らさない。

## image の digest を registry で読む（roster image digest）

公開の image の digest・tag の在る無し・大きさを、registry（ghcr.io・ECR Public・Docker Hub）から読む。バージョンを上げる PR とそのレビューで、release の本文の digest が registry の今の値と同じかを照らす時に使う。読むだけの命令で、どのメンバーも打てる（監査 4 の R27 (b)）。

```sh
roster image digest ghcr.io/uraitakahito/castlist:v7.4.0                # digest・platform・大きさ（index なら platform ごとの digest）
roster image digest nats:2.15.3@sha256:<digest>                          # tag が今その digest を指しているか
```

- 起こす 1 行の `<image>:<tag>@sha256:…` は、そのまま渡せる。バージョンの file（`.castlist-version` など）の `v<バージョン>@sha256:…` から作る時は、頭に `<image>:` を付ける（nats は tag に `v` が付かないので、`v` を外して `nats:2.15.3@sha256:…` にする。起こす 1 行と同じ形）。

- 終了コード: 0 読めた（digest を付けたなら一致）・10 付けた digest と違う（tag と digest を両方付けて、その digest が repo に無い時も）・30 tag（digest だけなら digest）が registry に無い・1 読めない（docker が無い・つながらない・私有の image で断られた・index の tag に子（platform）の digest を付けた・env に `DOCKER_AUTH_CONFIG` が立っている）。tag も digest も無い参照は断る（latest を黙って読まない）。
- 中で `docker manifest inspect` を打つ（docker の CLI が要る。daemon は要らない）。docker には毎回作る設定の folder（`--config`）を渡し、その `config.json` には、どこにも無い名の host（`roster.invalid`）を 1 つだけ `auths` に書く。鍵の書き込みが全て空の設定だと、docker は OS の既定の鍵の置き場（macOS なら `docker-credential-osxkeychain`）を探して使うため（台帳 #1641）。これで keychain の鍵や login は使わず、docker が取るのは匿名の pull の token だけになる。env の `DOCKER_AUTH_CONFIG` の鍵は `--config` を回りうるので、それが立っていたら docker を打たずに 1 で断る（外してから打つ）。私有の image は読めない。1 回の docker は 60 秒で切る。
- curl で manifest を聞かないのは、registry が公開の image でも匿名の token を `Authorization` に付けないと答えず、その curl を HUMAN の設定の hook（`curl-loopback-only`。roster の repo の外）が止めるため。
- index（multi-arch）の digest そのものは `docker manifest inspect` が出さない。`@sha256:…` を付けると、tag と digest でそれぞれ読んだ index の子（digest・mediaType・大きさ・platform）の並びが同じかで照らす。照らせるのは「子が全て同じ」までで、index の上の annotations は見ない（digest で読んだ側は、docker が registry の値と照らす）。
- 上流が tag を打ち直すと、バージョンの file の digest と tag の今の値が違って 10 になる（2026-12-20 の `nats:2.15.3` は windows の platform が差し替わっていた）。roster は digest で起こすので、起こす物は変わらない。

## CI と GitHub の見張り（roster watch）

PR の CI・merge の後の main の workflow・release の tag の push で動いた workflow・手で起こした回・GitHub の戻りを待つ仕事は、model を使わない命令 `roster watch` が受け持つ。メンバーは、この命令を**裏で起こして**（Claude Code の Bash の「裏で動かす」）手を止める。命令が終わると Claude Code がメンバーを起こし、終了コードを渡す。待つ間、メンバーはトークンを使わず、ほかのメンバーからのメッセージも届く。読むだけの命令で、どのメンバーも打てる。

```sh
roster watch pr <PR の URL>              # PR の今の head の commit の check が、全て終わるまで（既定 30 分）
roster watch main <PR の URL>            # merge した PR の、merge の commit で main に動いた workflow が、全て終わるまで（既定 30 分）
roster watch tag <tag> --repo <owner/repo>  # tag の push で動いた workflow（release・docs など）が、全て終わるまで（既定 30 分）
roster watch run <回の id> --repo <owner/repo>  # 名指した回 1 つが終わるまで（既定 60 分。回の URL なら --repo は要らない）
roster watch github [--repo <owner/repo>]  # GitHub が応えるようになるまで（既定 120 分）
roster watch pr <PR の URL> --timeout 0  # 今の様子を 1 回見て、待たずに終わる（--timeout の単位は分。上限は 180）
```

| 終了コード | 意味 | 出す行 |
|---|---|---|
| 0 | 通った（`watch github` は、戻った） | `通った: check 5 つ（4 分 12 秒）` |
| 10 | 落ちた物がある | 落ちた check・workflow の名と URL。`watch pr` は、ほかがまだ動いていても、1 つ分かった時に終わる。`watch main` は、全て終わるまで待ってから終わる（`roster report merged` が、全て終わるまで送らないため）。`watch tag` も、全て終わるまで待つ（release の手順の次の段へ、全て見てから進むため）。`watch run` は、後の回に替わって取り消された回も 10（名指した回の仕事は済んでいない） |
| 20 | まだ（長さを過ぎた。GitHub が応えないまま過ぎた時も） | まだの数と、もう 1 度見張る命令 |
| 30 | check・workflow の回が付いていない | 「通ったのではない」と出す。**0 にしない**（GitHub が遅い時に、CI を見ずに merge へ進まないため） |
| 1 | 見張れない（PR が無い・認証や権限が無い・merge していない PR の `watch main`・PR の URL でない字・`watch tag` の tag が無い・`watch run` の回が無い・名指した PR が自分の課題の物でない・`--timeout` が 180 分を越える） | 訳 |

`watch pr`・`watch main` は、見張る前に、名指した PR が打ったメンバーの課題の物か（[決まり](/protocol/)の「名指した PR の持ち主」。違う物を正しく見張る時は `--not-mine "<訳>"`）と、命令に合う状態か（`watch pr` は開いた PR、`watch main` は merge 済みの PR）を見て、違えば見張らずに 1 で終わる。

- **数では待たない。** `watch pr` は、付いている check が全て終わったかで判じる（docs と skill だけの PR は check が 3 つ、など、数は PR で違う）。check が 1 つも付いていない間は 5 分まで待ち、付かなければ 30 で終わる。毎回、先に PR の head と branch の先（push した commit）を比べ、違う間は「まだ」と見て check を読まない（push の直後は、PR の head が前の commit のままで、`gh pr checks` が前の commit の落ちた check を返し、10 で終わっていた。2026-11-27 の roster #270、台帳 #340）。PR が開いていない時（merge・close した PR は、GitHub が head を止めるが、branch は進みうる）・branch が無い時（merge して消した）・head の repo が無いか読めない時は比べない。
- **「まだ」のまま残った check を待ち続けない**（t-bpkw）: GitHub は、終わった job の check の `status` を `in_progress` のまま返し続けることがある（`conclusion` は `success` で、回は `completed`。2026-12-16 の hexascope #179、台帳 #1569）。`watch pr`（と、それを使う `roster ship` の merge の前・`roster watch log`）は、「まだ」の check が在る時、link の回を引き、回が `completed` なら、その回のいちばん新しい試みの job（`actions/runs/<回>/jobs?filter=latest`）の `conclusion` で、通った・落ちた・取り消しを決める。動いている check を終わったと読み違えないように、次のどれかなら「まだ」のまま待つ: 回が終わっていない（流し直した回も）・check の job がいちばん新しい試みに無い（前の試みの結びでは決めない）・`conclusion` が無いか知らない値・読めない・GitHub Actions でない check。`watch main`・`watch tag`・`roster report merged` は、job でなく回の `status` で判じるので、この形では止まらない。
- **長すぎる `--timeout` は断る**（t-bpkw）: 単位は分。180 分（3 時間）を越えると、見張らずに 1 で終わり、打った値が何時間に当たるかと、秒のつもりだった時の打ち方を出す（`roster ship` も同じ）。秒のつもりの `--timeout 560` が、9 時間 20 分の見張りになったため（台帳 #1570）。知らせて続けないのは、裏で起こした命令の出力は、終わるまで読まれないため。
- **1 度見ただけでは「通った」にしない。** 全て終わったのを、間を空けて 2 度続けて見てから 0 で終わる（遅れて付く check・遅れて作られる回を待つため。`--timeout 0` は 1 度だけ見る）。
- `watch main` は、PR の check の回（`pull_request`）を数えず、workflow ごとに、いちばん新しい回で判じる（落ちた `docs` を `gh workflow run docs.yml --ref main` で流し直した時は、新しい回を見る）。merge から 2 分の間は、回が無くても・在る回が全て終わっていても「まだ」と見る（回が、まだ作られきっていないことがある）。後の回に替わって取り消された回は「落ちた」に数えない: `docs` は同じ concurrency の group で、merge が続くと、後の回が待っている回を取り消して公開する（見張りは、後の回が済ませたかまでは見ない。通った数には入れず、行に「・取り消し 1 つ」と出す）。取り消し（`cancelled`）には時間の上限で切れた回も混ざるので、訳で分ける（次の項）。
- **取り消しの訳を分ける**（AI-91）: GitHub は、job が `timeout-minutes` で切れた時も、回と job の結びを `cancelled` で返す。`watch main`・`watch tag`・`watch run`・`roster ship`（merge の後の main）・`roster report merged`・`roster report doc-fix` は、取り消された回の job を引き、job の annotation（`check-runs/<job>/annotations`）の字で分ける（`cli/src/cancelled.ts`）。聞くのは、取り消された回が在って、全て終わった時だけ（1 つの回に、job の一覧と、取り消された job ごとの annotation）。

  | 訳 | annotation の字 | 扱い |
  |---|---|---|
  | 時間の上限で切れた job が 1 つでも在る | `The job has exceeded the maximum execution time of 20m0s` | 落ち。`e2e（job build が時間の上限 20m0s で切れた <job の URL>・<回の URL>）` と出す |
  | 人が止めた | `The run was canceled by` | 落ち。「取り消し・人が止めた」と出す。替わった回と違い、仕事を済ませる後の回が無い（固まった CI を人が止めた回も、この形になる） |
  | 後の回に替わった | `Canceling since a higher priority waiting request` | 落ちに数えない（「・取り消し 1 つ」）。`watch run` だけは落ち（名指した回の仕事は済んでいない。「取り消し・後の回に替わった（この回の仕事は済んでいない）」と出す） |
  | runner が付かなかった | `The job was not acquired by Runner` | 流し直す（下の「runner が付かない取り消しを流し直す」） |
  | 決められない（動いた job に、上のどの字も無い） | — | 落ち。「取り消し・訳を決められない。時間の上限で切れたのかもしれない」と出す。通ったことにすると、切れた回を見落とすため |
  | 読めない | — | 5xx などは「まだ」（聞き直し、長さを過ぎたら 20。`roster report merged` は送らずに止まる）、権限などは見張れない（1。`roster ship` は 12）。ほかに落ちた回が在れば、「取り消し・訳を読めない」と並べて落ち |

  `watch pr` では、取り消された check は前から落ちなので終了コードは変わらず、上限で切れた物に「時間の上限 20m0s で切れた」と書く（読めなければ「取り消し」のまま）。
- `watch tag` は、tag の commit の sha を引き（注釈付きの tag も commit の sha になる）、`gh run list --branch <tag> --event push` の回のうち、その sha の物だけを、`watch main` と同じ判じ方で見る（workflow ごとに、いちばん新しい回・取り消しは訳で分ける・全て終わるまで待つ）。sha で絞るのは、消して別の commit に打ち直した tag の古い回を数えないため（同じ commit に打ち直すと、前の回も同じ sha なので見る。出した tag は打ち直さないのが release の決まり）。軽い tag には時刻が無いので、回が無い間は見張りを始めてから 2 分、回が在る間はいちばん古い回が作られてから 2 分を、回がまだ作られきっていないと見る。tag で動く workflow の無い repo の tag は、打った直後と見分けられないので、`--timeout 0` では 20（回がまだ作られていない）、既定の長さでは 5 分待って 30 で終わる。castlist・message-records・artifact-shelf は、`v*` の tag の push で `release`（image を作って置く）と `docs` が動く（release は 3〜5 分）。lightboard は `release` だけが動く。
- `watch run` は、branch を ref に `gh workflow run` で起こした回など、PR・main・tag に付かない回を、id（か回の URL）で名指して待つ（lightboard の説明書の写しを撮り直す script が使う。t-wwfw）。`gh run view <id>` の答えを `watch main` と同じ判じ方で見る（取り消しは訳で分け、runner の付かない取り消し・action の取り落としは流し直す）。回の集まりでは数えない「後の回に替わった」取り消しも、名指した回の仕事（artifact など）は済んでいないので 10 にする。回を名指すので 30 は出ない。外の障害の流し直しで、同じ workflow・同じ branch に後の commit の回が在る時は、ほかの見張りと同じく流し直さずに 10 で終わる（PR の branch で起こした回なら、PR の回が後に立ちうる。その時は script を打ち直して新しい回を起こす）。既定の長さは、job の上限が 40 分の回と runner の待ちが収まる 60 分。
- `watch github` は、続けて 2 度応えたら「戻った」とする（戻りかけの揺れで起こさない）。`--repo` があればその repo を読めるかで、無ければ API が応えるかで見る。GitHub の障害は一部だけのことが多いので、落ちた手に近い repo を `--repo` で名指す（API が応えても、merge・push・Actions がまだ落ちていることはある。「戻った」の後に打ち直した命令がまた落ちたら、もう 1 度見張る）。上限（rate limit）に当たった時も、見張りは止まらずに聞き直す。
- 聞く間は 20 秒から始め、長く待つほど空ける（長くて 60 秒）。`watch main`（と `roster ship` の main の見張り）だけは、始めの 10 分は間を延ばさずに 20 秒おきに聞き、全て通ったのを 1 度見たら 5 秒の後に 2 度目を見て終える（GitHub が応えない間は、始めの 10 分の内でも間を延ばす。メンバーは、この見張りが終わるまで【merged】を送れずに手を止めているため。遅れて作られる回は、merge から 2 分の待ちが受ける。1 回聞くと `gh` を 2 度呼ぶので、3 分ほどの見張りで聞く回数は 6 回ほどから 10 回ほどになる）。GitHub が応えない間も、`watch pr`・`watch main`・`watch tag`・`watch run` は止まらずに聞き直す。途中の様子は出さない（メンバーが読む字を増やさないため）。
- **読むだけのメンバーの `watch pr`**（local-28）: 名簿の Key を持つ Staff Engineer メンバー・Auditor が、`--timeout` を書かずに `roster watch pr` を打つと、命令が長さを 0 に替え、1 度だけ見て終わる（`--timeout 0` と同じ道。記録に `once`・揺れを探さない・流し直さない）。結果の前に「読むだけのメンバーの見張りなので、待たずに 1 度だけ見た」の行を出す。PR の CI を待つのは課題のメンバーの見張りと `roster ship` で、レビューは CI を待たずに進める決まり（Staff Engineer メンバーが待った見張りが 26 回・中央 167 秒あった）。`--timeout <分>` を書けば、その長さで待つ。名簿の Key の無い session（HUMAN が自分で起こした Claude Code・人の terminal）と、ほかのメンバーは今までどおり待つ。`watch main`・`watch tag`・`watch run`・`watch github` は替えない。
- **たまに落ちる試験を拾う**（t-q49q）: `watch pr` と `watch main` が 0（通った）で終わった時、同じ commit の GitHub Actions の回に、前の試みで落ちて流し直しで通った job が無いかを見る（`cli/src/flaky.ts`）。在れば台帳に書き（種類 `reliability`・tag「たまに落ちる試験」・`source: "watch"`）、TPM メンバーへ【incident】を送って、行に「台帳に書いた（#N）。手で書かなくてよい」と出す。見つけ方と書き方は、[メンバーのあいだの決まりの「台帳」](/protocol/#台帳)にある。探せなかった時（GitHub が応えない）は 1 行出すだけで、終了コードは変えない。`--timeout 0` と、読むだけのメンバー（Staff Engineer メンバー・Auditor）の見張りでは探さない。`watch tag`・`watch run` でも探さない（探すのは PR と merge の commit の回だけ）。
- **流し直した直後の「落ちた」**: `watch pr` は、落ちた check（link の `/actions/runs/<回>/job/<job>`）の job の試みより回の試み（`run_attempt`）が新しく、回が終わっていなければ（流し直し中）、「落ちた」でなく「まだ」と見る。同じ試みの中でほかの job がまだ動いているだけなら、今までどおり 10 で終える（`gh run rerun --failed` の直後に起こした見張りが、前の試みの落ちた check を見て 10 で終えないため）。
- **runner が付かない取り消しを流し直す**（AI-79）: `watch pr`・`watch main`・`watch tag`・`watch run`（と、それを使う `roster ship`）は、落ちた物が全て「runner が付かずに取り消された job」なら、終えずに、その回を `gh run rerun <回> --failed` で流し直して見張り続ける（`cli/src/rescue.ts`。落ちた job が全て取り消しと分かった回だけなので、流れるのは取り消された job と、それに頼る job）。GitHub は、hosted の runner（2026-12 は macOS arm64 の容量不足）を取れない job を、15 分ほど待たせて step 0・runner の名が空のまま取り消す。
  - 見分け: 主の条件は、job の annotation（`check-runs/<job>/annotations`）の「The job was not acquired by Runner」の字。結びが `cancelled`・runner の名が空・step 0 も添えて見る。人が待ちの間に止めた job も runner 無し・step 0 になるが、annotation にこの字が無いので当たらない。annotation を読めない時は流し直さない（main・tag で、付かなかった回のほかに、訳を読めない取り消しの回が並ぶ時は、付かなかった回だけを流し直し、読めなかった回は次の見回りでまた読む）。PR は check の link の job を、main・tag は回の URL から、いちばん新しい試みの job を引いて見る。本当の落ち（取り消しでない check・runner の付いた取り消し・時間の上限で切れた回・人が止めた回・訳を決められない回）が 1 つでも混ざれば、今までどおり 10 で終える。
  - 回数: job ごとに、付かない取り消しの 1 続きの中で 2 度まで（HUMAN の決定。AI-80）。数は命令の中で覚えず、GitHub の回の試みごとに、その job が runner の付かない取り消しだったかを見て数える（見張りを打ち直しても、2 つの見張りが同じ PR を見ても合う）。1 続きは試みの時刻で切る: 前の試みが終わってから次の試みが作られるまでが 30 分を越えたら、前の試み（この続きを起こした取り消し）より前は数えない。今の試みが 30 分より前に終わっていれば（時間を空けて打ち直した）、今の試みから数え直す（`cli/src/rescue.ts` の `EPISODE_GAP_MS`。時刻は job の `created_at`・`completed_at`）。前へたどる途中で、その job が付かない取り消しでない試み（本当の落ち・人の取り消し・通った）か、その job の無い試みに当たったら、数えずに止める（メンバーの手の流し直しは別に数える）。前の試み（その一覧か annotation）を読めない時は、付かない取り消しとして数えてたどり続ける（流し直しが増える方へ倒さない）。数え直すので、使い切って 10 で終えた後に 30 分を越えて打ち直すと、命令はもう 2 度流す。使い切った後は、TPM メンバーが打ち直すと決めるまで打ち直さない。3 度続けば、流し直さずに 10 で終え、「手では流し直さず、外の障害として `roster ask tpm` で知らせる」の行を出す（`roster ship` は、merge の前は 10・main は 11 で、次の手の行も `roster ask tpm` にする）。付かない試みは 1 回 15 分なので、流し直しが続くと見張りの長さ（30 分）を越える。流し直した回を待つ所で長さに達したら、10 でなく 20（まだ）で終え、「命令が流し直し、その回が runner を待っている」の行を出す。30 分の内に打ち直した見張りが、試みから続きを数える。
  - 重なり: 回が終わっていない（ほかの見張りか人が流し直した）時と、回を読めない（GitHub が一時応えない）時は、流し直さずに待つ。流し直しを GitHub が断った時も、その間にほかが流し直していれば待ち、そうでなければ訳を出して 10 で終える。同じ見張りは、同じ試みから 2 度流し直さない（流し直した直後に GitHub がまだ前の試みを見せる間）。1 つの回に取り消しが 2 つあっても、回を 1 度だけ流す（job ごとに `--job` で流すと、2 つ目は次の試みに持ち越され、持ち越しの job には annotation が写らないので見分けられない）。
  - tag: release の workflow で取り消された job（`check-cli` など）を流し直すと、それを `needs` に持つ job（release の出し・docs の公開）も GitHub が続けて流す。出すのは、確かめを通った同じ tag の commit だけ。
  - 台帳: 流し直した時に、回ごとに 1 件だけ書き（印の `jobs` は、その回の取り消された job 全て）（種類 `reliability`・tag「たまに落ちる試験」・本文に「外の障害」と回の URL）、TPM メンバーへ【incident】を送る。同じ回の 2 度目の流し直しは、同じ件に寄せる（書かない）。揺れの探し（上の項）は runner が付かない取り消しを数えないので、流し直して通った回を 2 度書かない。
  - 読むだけのメンバー（Staff Engineer メンバー・Auditor）・メンバーでない Claude Code の session・`--timeout 0` の見張りでは、流し直さず台帳にも書かず、見分けた事を 1 行出すだけ。
- **action の取り落としを流し直す**（AI-124）: runner が job の action を `codeload.github.com` から取れず（100 秒の時間切れを 3 度。runner が自分で取り直した後）、「Set up job」の step だけで落ちた job も、上の「runner が付かない取り消し」と同じく外の障害として、見張りが流し直す（2026-12-26 の roster の `docs` の公開が `pnpm/action-setup` で落ちた。台帳 #2512）。action の取り直しは runner がするので、repo の側（workflow の欄）からは回数も時間切れも変えられない。取る action は、どの workflow にもある。
  - 見分け: 結びが `failure`・step が「Set up job」の 1 つだけで、それが `failure`・job の annotation に「Failed to download archive '…' after N attempts」か「Action '…' download has timed out」の字（`cli/src/rescue.ts` の `UNFETCHED`）。使い手の step が 1 つも動いていないので、流し直しに副作用が無い（`docs` の公開も、artifact を上げる前に落ちているので、下の「`gh run rerun` を使わない」の重なりは起きない）。使い手の step が 1 つでも動いた job（依存の取り損ねなど）・字の無い job・annotation を読めない job は当たらず、今までどおり落ちたで終える。PR では、取り消しの印の無い落ちた check も job を読む（形の合わない job は annotation を読まない）。
  - 回数・1 続き・重なり・台帳・読むだけのメンバーは、上の「runner が付かない取り消し」と同じ（2 つの形を合わせて、job ごとに 1 続きの中で 2 度まで）。行と台帳の本文は「action の取り落とし」の字になり、流し直しきった行は「action の取り落としが 3 度続いた」で始まる（`roster ship` は、それを見て次の手の行を `roster ask tpm` にする）。揺れの探しは `failure` を数えるが、命令の件の本文に落ちた回の URL があるので、同じ回を 2 度書かない。
  - 解きの落ち（action の在り処を聞く所の「Failed to resolve action download info」）は、今は見ない（今度の形だけを見る。見たら足す）。バージョンや名の誤り（「Unable to resolve action」）は流し直しても通らないので、足す時も分ける。
- **後の commit の回が在れば流し直さない**（AI-124）: 上の 2 つの形のどちらでも、流し直す前に、同じ workflow・同じ branch（tag）に、落ちた回より後に作られた、後の commit（`head_sha` が違う）の回が在るかを見る（`actions/workflows/<id>/runs?branch=<branch>&per_page=20`）。同じ commit の回（push と pull_request の両方で動く workflow が同じ commit に立てる回）と、ほかの repo（fork）の head の回は数えない（置き換えにならないので、今までどおり流し直す）。在れば流し直さず、「外の障害で落ちたが、流し直さない: …。後の commit の回（<URL>）が在るので流し直さない」の行を 1 度出す。同じ見回りに流し直した回が在れば、その回が終わるまで見張り続け、残った回だけで 10・11 で終える。古い回を流し直すと後の回より後に終わりうるため（`docs` の公開は concurrency の group `pages`・`cancel-in-progress: false` なので、後の commit の公開を前の commit の公開で上書きする。取り落としは落ちるまで 6 分ほどかかり、その間に次の merge が来ることは珍しくない）。後の回が後の commit で同じ workflow を流すので、手でも流し直さない（`roster ship` は次の手の行を「後の回の URL と結果を一言に書いて `roster report merged`」にする）。一覧を読めない時は、流し直さずに待つ。
- **落ちた所を読む**（t-pb7b）: `roster watch log <PR の URL> [pr|main] [--job <id>] [--lines <N>]` は、落ちた PR の check（`pr`。既定）か merge の後の main の workflow（`main`。`watch main` と同じく、PR の回を外し、workflow ごとにいちばん新しい回）の job ごとに、結び・落ちた step（step が 1 つも動いていなければ「step 無し」。runner が取れない取り消しの形）・取り消しの訳（`cancelled` の job だけ。「時間の上限 20m0s で切れた」など。`main` では、取り消された回のうち、後の回に替わった回は読まず、上限で切れた job から先に並べる）・log の初めの `##[error]` までの終わりの N 行（既定 60。時刻・色の字は落とし、1 行 300 字・全体 2 万字まで）だけを出す。log は job ごとの API で取る（回のほかの job が走っていても、終わった job なら読め、時間切れの step の log も入る）。終わりの後片付けの step は外す。読むだけ（見張らない・流し直さない）で、`watch.jsonl` にも書かない。Claude Code は長い Bash の出力の頭しか渡さないので、命令の側で切り出す。subagent（agent type ship-reader。skill `ship-read`）が使う。一度に読む job は 5 つまでで、ほかは名と id を並べる。落ちた job が無ければ「落ちた job は無い（pr）」（main の側では「（main）」）の 1 行で、`pr` の側で PR が merge 済みなら「PR は merge 済み。merge の後の main の workflow の落ちなら main を付けて読む」を括弧に足す（`main` を付け忘れた読み手に気づかせる。merge 済みかを読めない時は足さない。t-7ts3）。skill `ship-read` は、渡された引数を命令の行（`roster watch log $ARGUMENTS`）にそのまま埋め、subagent に写させる（条件の文から `main` を付けるかを選ばせると、Haiku が落とした。台帳 #2636）。
- 終わった見張り 1 回につき 1 行が、状態の folder の `watch.jsonl` に残る（始めた時刻とかかった秒を持つ。[決まりの記録](/protocol/)）。課題ごとに、CI を何分待ったかを後から数えられる。1 度だけ見て終えた行（`--timeout 0` と、`roster ship` の中で残りの長さが 0 になった main の見張り）には `once: true` が付く（待つ見張りと分けて数えるため。t-rx6q）。途中で止められた見張り（メンバーが閉じた・メンバーが止めた）は残らない。

## レビューの後の CI と merge（roster ship）

`roster ship <PR の URL>` は、レビューの判定の後の「PR の CI を待つ → 全て通った時だけ merge → main の workflow を待つ」を 1 つにまとめる（t-pb7b）。メンバーは判定を読んだ回に裏で起こして手を止め、終わった時に 1 度だけ起こされる（`roster watch pr`・`roster pr merge`・`roster watch main` を順に打つと、そのたびにメンバーの model が起こされる）。`roster pr merge` は CI を見ないので、CI の確かめはこの命令が持つ。

- **待つ前に確かめる**: `roster pr merge` と同じ確かめ（役・名指した PR の持ち主・開いている・draft でない・いちばん新しい判定・見た commit と今の head）を、CI を待つ前に通す。方法も決める: オプション（`--merge`・`--squash`・`--rebase`）が無ければ、repo の許す方法が 1 つならそれ、いくつもあるか読めなければ断る（roster・heptascope は 3 つとも許すので、オプションが要る）。断る時は待たずに 1。merge の直前にも、もう 1 度通す（待つ間の push・判定の見直しを止める）。
- **全て通った時だけ merge**: PR の CI は `roster watch pr` と同じ見張りで待つ（全体の長さのうち 30 分まで。runner が付かない取り消し・action の取り落としの流し直しも同じ。merge の後の main も）。0（通った）の時だけ merge する。落ちた・取り消し（落ちたの行に「取り消し」と書く）・check が付いていない・長さを過ぎた・見張れない時は merge しない。
- **merge したかは PR の state で決める**: merge を打った後、PR の state を読み（読めなければ 5 秒空けて 4 度まで）、MERGED の時だけ merge した道へ進む。merge の命令が落ちても（GitHub の 5xx など）merge 済みなら進み、命令が通っても OPEN のまま（merge queue に積んだだけ）なら、merge していない（1）で終わる。state を読めなければ 13（分からない）。
- **merge の後は main を待つ**: `roster watch main` と同じ見張りで、全体の残りの長さ待つ。ここからの誤りは、全て merge した終わり方（12）にする。
- **長さ**: `--timeout` は全体の長さ（単位は分。既定 50、上限 180）。メンバーの session のキャッシュが 1 時間で切れる前に起こすため。

| 終了コード | merge | 意味 |
|---|---|---|
| 0 | した | CI が通り、main の workflow も通った |
| 11 | した | main の workflow が落ちた |
| 12 | した | main の workflow を見張れなかった |
| 21 | した | main の workflow が長さの内に終わらなかった |
| 31 | した | main で動いた workflow が無い |
| 10 | していない | PR の CI が落ちた（取り消し・時間の上限で切れた物も含む。runner が付かない取り消し・action の取り落としだけなら、見張りが 2 度まで流し直してから。上の「runner が付かない取り消しを流し直す」「action の取り落としを流し直す」） |
| 20 | していない | PR の CI が長さの内に終わらなかった |
| 30 | していない | PR に check が付いていない（通ったのではない）。PR が main とぶつかっている（mergeable が CONFLICTING）時は、CI が動かないので、次の手に「main を取り込む」を出す（t-9kat） |
| 1 | していない | 始める前・merge の直前の確かめで断った（方法のオプションが要るのに無い時も）、merge を断られた、merge queue に積んだだけ、PR の CI を見張れない。訳が GitHub の一時の誤り（5xx・GraphQL の「Something went wrong」・繋がらない・上限）なら、次の手に `roster watch github` を出す（始める前の確かめで断った時は、断りの字の後に。t-9kat） |
| 13 | 分からない | merge を打った後に、PR の state を読めなかった（`gh pr view <URL> --json state` で見て、MERGED なら `roster watch main`、OPEN なら `roster ship` を打ち直す） |

PR を merge するメンバー（Software Engineer・Tech Lead・DevOps Engineer の各メンバーと、Dependabot の PR を merge する TPM メンバー）は、PR を出した時の `roster watch pr`（レビューと並べて CI の落ちに早く気づく）はそのままに（見直しの頼みでは起こさない。`roster ask review` の出す `CI の見張り:` の 1 行。t-rx6q）、判定の後は `roster pr merge`・`roster watch main` の代わりにこの命令を使う（`/software-engineer` の 2。TPM メンバーは `/dependabot-triage` の【merge-request】）。落ちた時（10・11）は、skill `ship-read`（agent type ship-reader。Haiku・読むだけ）で、`roster watch log` の出力から落ちた所をまとめさせる（長い log をメンバーの会話に入れない）。出力の最後の行に、次に打つ命令が出る。中の見張りは `watch.jsonl` に `pr`・`main` の行を書き、足して `ship` の行（終了コードと merge したか）を 1 つ書く。`ship` の行の秒は中の `pr`・`main` の行と重なるので、CI を待った時間を足す時は `ship` の行を外す。

## push の前の確かめ（roster push）

メンバーの push は `roster push` で打つ（2026-11-28 t-fcp8。監査 audit-2 の R15。確かめと `git commit`・`git push` を 1 行に続け、確かめが落ちたまま push した件が 2 日で 4 件あった）。`roster push` は、repo の設定に宣言した確かめ（[設定](/configuration/#push-の前の確かめpush)）を全て流し、全て通った時だけ、確かめた commit を push する。確かめは数十秒かかりうるので、メンバーは `roster watch` と同じく**裏で起こして**手を止める。メンバーの素の `git push` は guard が止める（branch を消すだけの push は通す。[決まり](/protocol/)）。

```sh
roster push                       # 今の branch を、origin の同じ名の branch へ
roster push --force-with-lease    # rebase した branch（remote が動いていない時だけ上書き。--force は受けない）
roster push --tag v1.2.3          # release の tag（確かめは流さない。tag の commit が origin の既定の branch に在る時だけ）
roster push --no-checks "<訳>"    # push する commit に宣言が無い時だけ（宣言があれば・宣言を足す前に切った branch は断る）
```

| 終了コード | 意味 |
|---|---|
| 0 | push した |
| 10 | 確かめが落ちた（push していない。組み込みの確かめ `shell-var-boundary` が当たった時も。下の項）。落ちた確かめの名・終了コード（時間切れは 124）・出力の終わり 40 行と、全部の log の path を出す。落ちた確かめの dir とその直下の folder に、依存を書いた `package.json` があって `node_modules` が無ければ、依存を入れる注意も出す（根で流す確かめが `docs-site` の依存を使う形も拾う） |
| 1 | 断った（git の worktree の外・detached・既定の branch の上（origin にその branch が在る時）・HEAD に commit が無い・追われている file に commit していない変更がある（submodule の指す commit が checkout とずれていれば、その submodule の名と `git submodule update --init --recursive` を出す）・`git status` が読めない・push する commit に宣言が無い・push する commit に宣言が無く origin の既定の branch に在る（宣言が足される前に切った branch。取り込めば済むので `--no-checks` も断る）・宣言の形が違う・`--no-checks` の訳が空・確かめの間に HEAD か追われた file が動いた・push する commit の字にローカルの課題が当たった・その当ての後に HEAD が動いた・共有の target の前の touch で時刻を替えられない file があった・組み込みの確かめ `shell-var-boundary` が差分を読めない（初めの push で空の木を取る `git hash-object` か、`git diff` が落ちた）） |
| 2 | `git fetch` が落ちた（確かめは流していない）か、`git push` が落ちた（確かめは通った）。どちらかは出る行で分かる。訳の 1 行（ref の断りの `! [...]`・`fatal:`・`error:` の行。訳を言わない `failed to push some refs` は選ばない）と、git の誤りの出力の終わり 20 行（`  git| ` の行）を出す（訳を字で見分けるので、git は誤りの文の言葉だけを C にして（`LC_MESSAGES=C`。親の `LC_ALL` は外し、字の分類に移す）打ち、出力は英語になる。hook などが継ぐ字の分類は変えない）。網の誤りなら `roster watch github` で待って打ち直す（remote が先に進んで断られたなら、取り込んでから打ち直す） |
| 20 | 重い確かめの重なり・load・push を待たせる割り当てを待つ上限を過ぎた（push していない。確かめは途中まで。それまでの確かめに落ちが在れば 10）。待たせた物の行と「もう 1 度 roster push を裏で起こす。2 度続けば roster ask tpm で知らせる」を出す |

- **重い確かめの重なりと load を待つ**（2026-12-27 t-7pju。数えと push を同じ回に並べて重ねた件 #2571。2026-12-30 local-11 で、cargo・vitest を環境で 1 本ずつにし、load 40 の待ちを足した。Director の線。12-30 14:54Z に、別の課題の push の clippy 2 本が同時に流れ、1 分の load が 86 に届いた）: 確かめを 1 つ流す直前ごとに（初めの確かめの前も）、確かめの種を宣言の `run` の語から読み（`roster heavy run` の型の表と同じ。`cargo clippy`・`cargo test` は cargo、`vitest run`・`pnpm test`・`pnpm run test` は vitest。script の中は読まない）、cargo か vitest の確かめなら `ps -axo pid=,ppid=,args=` を 1 度読み、同じ種のほかの物を「本」で数える。次のどれかの間は、確かめを流さずに 30 秒おきに見直して待つ。
  - vitest の確かめで、ほかの vitest が 1 本でも流れている。初めの語の名が `vitest`・`vitest.mjs`、または初めの語が `node`・`sh`・`bash` で、オプションを飛ばした次の語の名が `vitest`・`vitest.mjs` か `/node_modules/vitest/` の下を指す process（`pnpm test` の `sh -c vitest run`・worker も当たる）。引数に vitest の字を持つだけの物（`pgrep -fl vitest`・`rg vitest`・待ちの `until` の輪・Claude Code の Bash の包みの zsh）と、path に字を含むだけの物は数えない。
  - cargo の確かめで、ほかの cargo が 1 本でも流れている（ほかの `roster push`・`roster heavy run`・素で打った物のどれでも）。初めの語の名が `cargo` か `cargo-clippy` で、オプション（`--color`・`--config`・`-C`・`-Z`・`--manifest-path` は値も）と toolchain の語（`+stable`）を飛ばした次の語が `test`・`clippy`・`build`・`check`・`run`・`doc`・`bench`・`nextest`・`install`・`llvm-cov`・`fuzz`（と略の `b`・`c`・`t`・`r`・`d`）の process。`cargo run`（`r`）は、子孫に rustc・`build-script-*`・clippy-driver が居る間だけ数える（組み終えて自分の binary を流しているだけの物、起こしたままの server などは数えない。t-mjns）。
  - 種の違う物とは並ぶ（cargo の確かめは、ほかの vitest・Playwright では待たない。vitest の確かめも、ほかの cargo では待たない）。cargo・vitest でない確かめ（lint・型・docs の検査・script）は本数では待たず、`ps` も読まない（下の load と割り当てだけを見る）。
  - 1 分の load（`os.loadavg()` の初めの数）が 40 以上。確かめの種に依らない。待つ行は `待つ: 環境が混んでいる（1 分の load <数>。40 以上の間は待つ）…`（数が動いても、訳が変わらなければ行は 5 分おきにだけ出し直す）。
  - push を待たせる印の付いた、始まっていて過ぎていない、自分でない Key の CPU の割り当て（`roster heavy permit --holds-pushes`。`roster heavy list` の行の終わりの `| push を待たせる`）。Key がそのまま合う時だけ自分の物。割り当ての記録の読めない行（`roster heavy list` の「読めない行」）と、いつまでと始まりの間が 60 分を越える行（`roster heavy permit` は書かない。いつまでを書き違えた行）は飛ばして読み、待つ訳にしない（push 1 回に 1 度、`割り当ての記録（<path>）の読めない行 <N> つを飛ばして読む（初めの行: …）` の 1 行を出す。初めの行は 120 字で切る。2026-12-31 local-32。前は読めない行が在る間も待ち、直されるまで、全ての push が 60 分ずつ止まった。いつまでを書き違えた行では、そのいつまでまで延ばして待った）。
  - 「本」は、当たった process のうち親をたどって同じ種の当たりが無い物（根）だけを数える（vitest の worker・`cargo-clippy` の下の `cargo check`・rustup の proxy の下の toolchain の `cargo` は 1 本に畳む）。この `roster push` の先祖と子孫（自分の確かめ）は数えない。ただし、時間切れで止めた確かめの孫（`pnpm` の下の vitest・cargo など）は、直の子だけが止まって親が pid 1 に替わるので、ほかの物として数える（本当に CPU を使っているため。その時は待つ行に「前の確かめ <名> は時間切れで止めた。…残り物を数えていることがある」と添える。直前より前の確かめの時間切れも、全て名を並べて添える）。container の中の process は見えないので数えない。`ps` が落ちた・答えない時は、push 1 回に 1 度「process を数えられなかった」と出し、数えずに流す（CPU の割り当ては見る）。
  - 待つ間は、待ち始めと訳が変わった時に 1 行、変わらなければ 5 分おきに 1 行を、その場で出す（`待つ: ほかの重い確かめ（vitest 1 本: pid …。vitest は環境で 1 本ずつ）。次の確かめ <名> の前。30 秒おきに数え直す（上限 <時刻>）`。空いたら `空いた: <長さ>待った。<名> を流す`）。pid を出すので、閉じ忘れた vitest が push を止めていれば `ps -p <pid>` で見られる。待つ行はその場で出るが、確かめごとの「通った・落ちた」の行は終わりにまとめて出るので、出力の file では待つ行が前の確かめの行より先に並ぶ（どの確かめの前かは、待つ行の「次の確かめ <名>」で読む）。
  - 待ちは push 1 回で合わせて 60 分まで（上限の時刻が、待たせている印の付いた割り当てのいつまでより前なら、1 度だけそのいつまでまで延ばす。割り当ては長くても 60 分なので、延ばすのもその時から長くても 60 分）。過ぎたら終了 20。ただし、前の確かめが落ちていれば、落ちを先に返す（終了 10。流していない確かめの数を添える）。前の確かめが落ちた push（もう push しない）は、残りの確かめの前に待つ訳が出たら、待たずにそこで止めて 10 を返す（`残りの確かめ <N> つは、前の確かめが落ちた後に待つ訳（…）が出たので、待たずに流していない`。時間切れの確かめの孫の残り物 1 本だけで 60 分待たないため。local-11 の review-1）。待った時は、記録の `waited`（秒と待つ行）に残す。待たずに流すオプションは無い（Director の決め）。
  - 割り当ての load の線（50・80）は判じない（判じるのは DevOps Engineer メンバー。push の待ちの線は上の 40）。push は CPU の割り当てを取らないので、軽い割り当ての重なりの数え（2 つまで）には入らない（入れると merge が止まる。Director の線）。tag の push と、確かめを流さない push（`--no-checks`）は待たない。
  - 数えと確かめの起こしの間に鍵は無いので、2 つの push がほぼ同じ時に数えると、どちらも 0 本と読んで同じ種の確かめが 2 本流れることがある（30 秒おきの見直しは push ごとにずれるので、起きる見込みは低い）。
- **push の確かめの回を、流した重い命令の記録に残す**（2026-12-30 local-11。Director の線。AI-130 の材料）: 種が cargo・vitest・Playwright・image の build の確かめは、終わった後に、`roster heavy run` と同じ記録（状態の folder の隣の `heavy-runs.jsonl`）に始めと終わりの 2 行を書く（流し方 `push`・種・命令・worktree・dir・始める前の 1 分の load・長さ（秒）・終了コード。時間切れは `stopped` に「時間切れ」）。`roster heavy runs` に `push の確かめ・<種> <N> 回` と行が出る（Key の頭の回数には `（うち push の確かめ M 回。流した数に写すのは残りの K 回）` と分けて出す。【done】・結果のページに写す流した数は残りの方）。pid を持たせないので流れている回には数えず（数えは `ps` で見る）、短い物の 30 分の数・割り当ての回数・長さの覚え（短い物の判じ）にも入れない。記録に書けなくても push は止めず、`注意: … 書けなかった` の 1 行を出す。
- **共有の target の前の touch**（2026-12-27 t-7je3。台帳 #2626）: 確かめのどれかが受ける `CARGO_TARGET_DIR`（無ければ `CARGO_BUILD_TARGET_DIR`。確かめの `env` の値が先、無ければ `roster push` の環境の値。空は無いとみなす）が worktree の外を指す時は、外を指す初めの確かめの直前に 1 度（その確かめの前の、重い確かめの重なりを待った後。待つ間にほかの worktree が同じ target を組むと、作り済みが touch より新しくなるため）、worktree の追われた file（`git ls-files -z --recurse-submodules`。submodule の中も）の更新時刻を全て今にし、`touch した: 追われた file <N> つ…` の 1 行を出す（記録の `touched` に、数・飛ばした数・外の target・確かめの名）。cargo は自分の crate を組み直すかを source の更新時刻で決めるので、ほかの worktree が先に組んだ作り済みを、この木の source の物として使わせないため（うその落ち・うその通りになる）。相対の値は確かめの `dir` から解き、worktree の根とどちらも realpath にして比べる（symlink の違いで内を外と読まない）。symlink は link 自身の時刻だけを替え（`touch` と違い、指す先は触らない。worktree の外を指す link の source は守らない）、木に無い path と folder（初めていない submodule）は飛ばす（作らない）。時刻を替えられない file があれば、確かめを流さずに断る（終了 1）。断る push と、確かめを流さない push（`--tag`・`--no-checks`）では touch しない。`.cargo/config.toml` の `build.target-dir` と cargo の `--target-dir` のオプションは見ない（使い回すなら環境変数で渡す）。**守るのは借りる側だけ**: target の持ち主の worktree（target が内）の次の `roster push` は touch しないので、借りた側が組んだ作り済みを持ち主の source の物として使いうる。だから、2 つ以上の worktree が使う target は、どの worktree の内にも置かない（外の共有の置き場に置き、内の target を貸さない。[メンバーのあいだの決まり](/protocol/)の「作り済みの上の差分」）。同じ外の target を並べて使う借り手どうしも、touch の後に相手の build に追い越されうる（その時は、相手の cargo が終わってから、流す直前に手でもう 1 度 touch する）。worktree を別の worktree の中に置いた形で、中の worktree の target を指す値は、内と読む（`git worktree list` は見ない）。どの merge の commit から効くかは、結果のページ（t-7je3）にある。
- **組み込みの確かめ `shell-var-boundary`**（2026-12-31 local-16。Director の決め）: repo の宣言の確かめの前に、push する commit が main と分かれた所（`git merge-base`。初めの push は空の木、分かれた所が取れない branch は origin の既定の branch の先）から足した行を見る。shell の script（名が `.sh`・`.bash` で終わる file と、push する commit の file の 1 行目が `#!/bin/bash`・`#!/bin/sh`・`#!/usr/bin/env bash`・`#!/usr/bin/env -S bash …` などの file）の足した行に、変数のすぐ後に ASCII でない字が続く形（`$ref（`・`$prefix…`・`$x、`）があれば、repo の確かめを流さずに 10 で終わり、`<file>:<行>: <その行>` と直し方を出す。直し方は `${ref}（` と囲むこと。macOS の bash 3.2 は、UTF-8 の locale で全角の字の頭の byte まで変数の名に読み、`set -u` の下で `unbound variable` で止まる（EXIT の trap があると終了コード 0 で終わり、止まりに気づけない）。CI の Linux（glibc）では止まらないので、PR の CI では見つからない。`${var}`・`$1`（数字 1 字の引数）・`\$var` と、前の空白を除いて `#` で始まる行（注）は当てない（展開する heredoc の中の `#` で始まる行も見落とす）。単引用の中（展開されない）も当てるが、そこも `${var}` と書いて害は無いので、外すオプションは無い（`--no-checks` の時も流す）。木の差を見るので、当たる commit の上に直しの commit を重ねれば通る。記録には `shellVars`（`<file>:<行>`）を残す。`roster push` を通らない push（HUMAN の手・GitHub の画面での直し）は止まらない。perl・TypeScript・yml は見ない（今の repo の workflow の `runs-on` は全て Linux なので、`run:` の中の同じ形は止まらない。macOS の runner を足すなら見直す）。
- **2 列で流す**（2026-12-31 local-28）: 設定で `"lane": "side"` と書いた確かめ（横の列。軽い物だけ）は、書かない確かめ（主の列）と同じ時に流す。横の列の中は順に 1 つずつ。
  - 流し方は、確かめを流し始める時の 1 分の load で決める: 20 未満なら 2 列、20 以上なら横を起こさずに、全て設定の順に流す（`順に流した（横の列を起こさなかった）: …` の 1 行を出す）。20 は、並べても 40（ほかの push が待ち始める線）を越えないための線。roster の測り（2026-12-31。試験の並べの数 4）では、並べた回の最大が 20.58、試験の並べの数を既定のまま並べた回は 41.25 だった。だから、主の列の試験は並べの数を絞って書く（roster の設定は `--maxWorkers=4`）。横の列も、起こす前に 1 度、待ちの門（上の「重い確かめの重なりと load を待つ」）を通る: 横の列の初めの確かめの名で、1 分の load 40 と push を待たせる割り当てを見て、当たれば横も主も流さずに待つ（重い種でないので、ほかの vitest・cargo の本数は数えない。順に流す時の軽い確かめと同じ）。流し方を決める load は、この門の後に読む。主の列の初めの確かめの門（本数も見る）は横の列を起こした後に通すので、主の列がほかの vitest・cargo を待つ間も、横の列は流れる。横の列の確かめが落ちた後は、主の列が待つ訳に当たっても待たずに止める（待つ間に落ちた時は、次の数え直し（30 秒おき）で止める。もう push しない回が上限まで待たないため）。
  - 重い種（cargo・vitest・Playwright・image の build）は横の列に書けない（設定の形の誤りとして断る）。1 回の push が流す重い種は今までどおり 1 本ずつなので、ほかの push の待ちの数えは変わらない。全て横の列の設定（主の列が無い）は、列に分けずに順に流す。
  - 作り: `roster push` は同期で動くので、横の列は子の process 1 つ（`cli/src/push-side-run.ts`）にまとめ、新しい process group で起こす。子は、確かめが 1 つ終わるたびに、結果を push の log の folder の `side.jsonc` に置く（一時の file から名を替えて置く）。親は主の列が終わった後、0.2 秒おきにこの file を、1 秒おきに子の生き死にを見て、全て揃うまで待つ。確かめごとの log は、今と同じ path（`push/<時刻>-<Key>/<名>.log`）に置く。子自身の出力は同じ folder の `side.log`。
  - 止め方: 横の確かめの時間切れは、子がその確かめを止め（終了コード 124）、全て終わった後に親が group ごと片付ける（孫を残さない。子が止めるのは確かめの直の子だけなので、時間切れの確かめの孫は、横の列の終わりまでは残りうる）。横の列の全体の限り（確かめの限りの和に 30 秒）を過ぎた時・主の列が待ちで止まった時は、親が group ごと止める（SIGTERM、10 秒の後に SIGKILL）。`roster push` 自身が止められた時は、子が親の居なくなったのに気づいて、自分の group ごと止まる（1 秒おきに見る）。子が結果を置かずに居なくなった確かめは、落ちた（終了コード 127）とする。
  - 出す行と記録: 2 列で流した回は、確かめごとの行を、全て終わってから設定の順に出し、`2 列で流した: 主の列 …／横の列 …（確かめの全体 <秒>・1 分の load の最大 <数>）` を足す。記録（`pushes.jsonl`）には、`lanes`（`mode` は `two` か `sequential`・横の列の名・決めた時の load `loadStart`・2 列で流した間に見た load の最大 `loadMax`（子が 1 秒おきに見た数と、親が始めと終わりに見た数）・順に流した訳 `reason`）と、確かめの全体の秒 `checksSeconds`（設定に横の列が無い回にも付く）を足す。横の列で流した確かめの行には `lane: "side"` が付く。
  - 一覧の差: `lane` を足す・外すのも「変えた」に出る（`変えた: <名>（lane）`）。前のバージョンの `roster` は `lane` を読み飛ばして順に流す。
- 確かめは、落ちても残りを全て流す（1 度で全部の落ちを見せる）。ただし、落ちた後の確かめの前に待つ訳（同じ種のほかの物・load 40・push を待たせる割り当て）が出たら、待たずにそこで止める（上の「重い確かめの重なりと load を待つ」）。1 つにつき時間の限りがあり（既定 600 秒。設定の `timeoutSeconds`）、過ぎたら止めて落ちた（時間切れ）とする（止まったまま返らない確かめで、裏の `roster push` が返らなくならないため）。出力は状態の folder の `push/` の下の log に書き、画面には 1 つにつき 1 行（名・終了コード・秒）を出す。`push/` の下の回ごとの folder のうち 7 日より前の回の物は、`roster push` が確かめを流す回に、1 日に 1 度まで消す（片付けた時刻は状態の folder の `push-prune.jsonc`。`--no-checks` と tag の push では片付けない）。消すのは、`pushes.jsonl` に記録が在り、その記録の確かめが全て通った回だけ。落ちた確かめのある回（記録が log の path を持つ）・記録の無い回と確かめの記録が空の回（途中で止まった push など。落ちた log が入っていうる）・台帳の件が path を指す回・名の頭の時刻を読めない folder は残す。台帳を 1 つの folder に移す前の環境では片付けない（AI-142。`cli/src/push-prune.ts`）。
- **外へ出す字の当て**（2026-12-26 AI-119 の段 5）: 確かめの前に、push する branch の名と、commit の文と、差分の足した行（origin のどの branch にも無い commit の物）を、ローカルの課題（local-issues）の `CheckOutbound` に照らす。的は origin の repo で、出してよい owner の repo でない時だけ local-issues が当てる。当たれば断る（終了 1。当たった課題の番号を出す。字を除いて commit を作り直してから打ち直す）。branch の名がローカルの課題の番号（`local-12/…`）の時は、訳の頭に、外へ書く名で作り直す手（`git branch -m <外へ書く名の頭>/<段>` と、commit の題の頭も書き直すこと。外へ書く名が無ければ `roster ask tpm` で頼む手）を出す（t-ga44。`cli/src/outbound.ts` の `localBranchHint`）。local-issues が応えない時は、的に依らず断る（訳と直し方を出す。local-issues が戻ってから打ち直す）。当てた後に HEAD が動いたら断る。`--tag` は、tag の名と注釈の文だけを当てる（commit は main に在る物なので当てない）。決まりは、[メンバーのあいだの決まりの「守りごとの細目」](/protocol/#守りごとの細目)の「ローカルの課題の字を外へ出す命令」にある。
- **公開の repo へ出す署名の当て**（2026-12-31 local-36。`cli/src/signature.ts` の `pushSignature`）: 確かめの前に、同じく push する commit（origin のどの branch にも無い物）の文に、session の link の行か Claude Code の生成の署名の行（型は[メンバーのあいだの決まり](/protocol/#守りごとの細目)の「公開の repo へ出す署名」）が在り、origin が公開の repo（`gh repo view` の visibility が `PUBLIC`）なら断る（終了 1。当たった commit と、文から除く 1 行を出す。1 行は `git filter-branch --msg-filter` で、同じ範囲（`<branch> --not --remotes=origin`）の commit の文だけを書き替える。origin に在る親と merge の相手は替わらず、空の origin への初めの commit も書ける。origin の branch に出した後なら `--force-with-lease` で打ち直す）。`Co-Authored-By` の行と差分は見ない。visibility は署名が在った時だけ読み、控えは持たない。読めない時と、commit の文を読めない（`git log` が落ちた）時は、公開でないと読めた repo のほかは断る（署名を除けば visibility に依らず通る）。
- 初めに HEAD の sha を取り、確かめの後に HEAD と追われた file が同じかをもう 1 度見てから、その sha を push する（裏で流す間に commit を足しても、確かめていない commit は出ない）。git に入っていない file（`.gitignore` に無い物）は、確かめの木には在るが commit には無いので、名を注意に出す（断らない）。
- push の先は、いつも手元の branch と同じ名（upstream では決めない。`origin/main` から `-b` で切った branch は `origin/main` を追うため）。push の後、upstream を push した branch に付け直す。Dependabot の PR を直す時は、PR の branch と同じ名の手元の branch を作る（`git worktree add -b <PR の branch の名> <置き場所> --track origin/<PR の branch の名>`）。
- 確かめの一覧は push する commit の物を読み（[設定](/configuration/#push-の前の確かめpush)）、branch が一覧に加えた変更を、確かめの前に `確かめの一覧の差（main と分かれた所と比べて）: 消した: …／変えた: …（run・env）／足した: …` の 1 行で出す。消した・変えたがあれば、PR の本文に差と訳を書き、レビューを必ず頼む案内も出す。push の欄ごと消した branch は、宣言の無い repo と同じに断る（`--no-checks "<訳>"` なら push する）。main と分かれた後に main に足された・中身を変えられた確かめは、branch に無いか古いままなら、注意に名を出す（取り込めば流れる）。
- **空の repo の初めの push**: origin が空（ref が 1 つも無い）の時は、`git fetch` の落ちを網の誤りと読まず（名指し無しの `git ls-remote --exit-code origin` が「無い」（2）を返すかで見分ける。中身が在って `main` だけが無い repo は、今どおり終了 2）、初めの push として扱う。既定の branch を作る push なので `main` の上からだけ打てる（ほかの名の branch から打つと断る。先に出した branch を GitHub が既定の branch にするため）。push する commit の一覧で確かめる（差は空の一覧と比べて、全て「足した」）。一覧が無ければ、宣言の無い repo と同じく `--no-checks "<訳>"` で push する。tag は断る（2026-11-29 t-f73c。台帳 #531）。
- **git push の 1 度の打ち直し**: git push が落ち、出力が remote の先に進んだ・lease が古い（`! [rejected]`）でも、remote の hook や決まりの断り（ref の行の訳の `(… hook declined)`・`(push declined …)` と `remote: error: GH013` などの行）でも、認証・権限の落ち（`Permission denied (publickey)`・`Authentication failed`・`ERROR: Permission to … denied`・`workflow` scope の無い token）でもなければ、5 秒待って 1 度だけ打ち直す（2026-12-05 AI-74。hexascope で、別のメンバーが同じ GitHub の repo へ 1〜2 秒の内に push した時に、確かめの後の git push が `failed to push some refs` で 2 度落ち、同じ commit の打ち直しで通った。台帳 #1014・#1038）。打ち直す前と、打ち直しが落ちた後に、`git ls-remote` で origin のその branch を見て、もう push する sha なら（1 度目が届いていた）、push 済みとする。1 度目の訳と出力は画面に出し、記録の `retry` に残す。打ち直しも落ちたら終了 2。
- 1 回につき 1 行が、状態の folder の `pushes.jsonl` に残る（時刻・Key・repo・先・sha・確かめごとの終了コードと秒・結果・確かめの全体の秒 `checksSeconds`・2 列の流し方 `lanes`（上の「2 列で流す」）・`--no-checks` の訳・一覧の差 `configDiff`（`base`（`merge-base` か、分かれた所が取れない・読めない時の `default-branch` か、初めの push の `none`）・`removed`・`changed`・`added`・`sectionRemoved`・`mainAdded`・`mainChanged`・`baseUnreadable`。差が無ければ無い）・待った時の `waited`（秒と待つ行）・共有の target の前に touch した時の `touched`（`files`・`skipped`・`targetDirs`・`checks`）・git push か fetch が落ちた時の git の誤りの出力 `stderr`（終わりの 200 行。画面は 20 行）・打ち直した時の `retry`（1 度目の出力 `first` と結果 `outcome`: `pushed`・`push-failed`・1 度目が届いていた `already`。打ち直しが落ちたのに届いていた時は 2 度目の出力 `second` も））。確かめが落ちて止めた回（10）は、前なら CI で落ちていた回として数えられる。
- 落ちた確かめの行は、log の path（`log`）と、たまに落ちる試験を見分ける材料を持つ。roster が止めた時間切れなら `timedOut`、log の試験の落ちの行（vitest の `FAIL`。`×` の行は時間が付くので拾わない）は `failedTests`、依存が無かったなら `missingDeps`。確かめを流した記録は、git に入っていない試験の file の並び（`untrackedTests`）も持つ。push した時に、同じ commit の前の落ちた記録と比べ、落ちた確かめが今は通っていれば、台帳に書いて TPM メンバーに送る（[決まりの記録の台帳](/protocol/#台帳)。t-q49q）。

## 移す手順

1. TPM メンバーのほかに動いているメンバー（Auditor も含む）が 0 のときに行う。
2. `mv <今の folder> <新しい folder>`（git の履歴ごと移る）。
3. 新しい folder で 1 度 Claude Code を対話で起こして信頼する（[信頼のダイアログ](/getting-started/#信頼のダイアログ)。信頼は path に付くので、移すたびに要る）。
4. 新しい folder の `cli/` で `pnpm install --frozen-lockfile` を打つ（`cd <新しい folder>/cli && pnpm install --frozen-lockfile`）。`~/.local/bin/roster` の symlink を張っていれば張り直す（`ln -sf <新しい folder>/cli/bin/roster ~/.local/bin/roster`）。
5. 動いている TPM 側の行は、上の行（Director か、組織の無い 1 班の TPM メンバー）は HUMAN が `roster start` で、班の TPM メンバーは Director が `roster assign tpm/<班> --role tpm --cwd <班の folder>` で起こし直す（guard の hook と `roster` の在り処が古い folder を指しているため）。メンバーを起こすオプションは `roster assign` が自分の場所から求めるので直さない。

使う側の project の folder を移したときは、状態の folder（`~/.local/state/roster/org-<組織の project の path から作った名>/`。組織が無ければ、`roster start` を打った project の path から作る）も変わる。組織の形では、組織の folder を移すと替わり、班の folder だけを移しても替わらない（状態の folder は組織に 1 つ）。`$ROSTER_STATE` を渡したメンバーは、渡された folder を使う。メンバーが 0 のときに移せば、古い folder は消してよい。

## 古い在り処と古い名から移る

道具の名を roster に替えたので（t-v28j）、在り処と環境変数も roster の名にした（t-6ydg）。

| 物 | 今の名 | 古い名 |
|---|---|---|
| 状態の folder | `~/.local/state/roster/` | `~/.local/state/tpm/` |
| 控えの folder | `~/.local/share/roster/pages/` | `~/.local/share/tpm/pages/` |
| 環境変数 | `ROSTER_KEY`・`ROSTER_STATE`・`ROSTER_MODEL` など | `TPM_KEY`・`TPM_STATE`・`TPM_MODEL` など |

- **folder**: 古い名の folder が本物の folder（symlink でない）で在れば、`roster` は空の状態を作らずに止まり、移す 1 行（`mv ~/.local/state/tpm ~/.local/state/roster && ln -s roster ~/.local/state/tpm`。控えも同じ形）を出す。移した後、その環境で移す前に起きたメンバー（古い path を持つメンバー）が居なくなったら、古い名の symlink は消してよい（`rm "${XDG_STATE_HOME:-$HOME/.local/state}/tpm" "${XDG_DATA_HOME:-$HOME/.local/share}/tpm"`）。両方が本物の folder なら（移す間に古い在り処へ書かれた）、割れていると言って止まる。
- **渡された状態の folder が無い時**: `$ROSTER_STATE`（か `--state`）の folder が無ければ、作らずに止まる（古い在り処の path のまま復元された居場所）。その居場所を閉じ、TPM メンバーが起こし直す。
- **環境変数**: `roster` は新しい名だけを読む。古い名を読んでいたバージョンから上げる前に、その環境で移す前に起きた居場所を閉じ、TPM 側の行を起こし直す（上の行（Director か、組織の無い 1 班の TPM メンバー）は HUMAN が `roster start` で、班の TPM メンバーは Director が `roster assign tpm/<班> --role tpm --cwd <班の folder>` で）。メンバーの名を古い名（`TPM_KEY`・`TPM_STATE` など）だけで持つ居場所では、`roster` は止まり、閉じて起こし直すよう言う（その居場所を閉じた時の退場は、castlist に残らない）。利用者が書く古い名（`TPM_MODEL` など）と、古い `roster start` の 1 行の起こしの印（`TPM_LAUNCH` など）が残っていれば、TPM メンバーの `roster hello` が知らせる。`guard` を通す開発の印も `ROSTER_RAW=1` だけ。

## Node の version を上げる

1. repo の一番上の `.node-version` を新しい version（`26.14.0` のように patch まで）に書き替える。nodenv は `26` のような頭だけの version を受けない。GitHub Actions の 3 つの workflow も `node-version-file` でこのファイルを読むので、ほかは書き替えない。
2. 手元で `nodenv install` と、corepack の入れ直し（[Node と pnpm を入れる](/getting-started/#node-と-pnpm-を入れる)）。
3. 新しい version で試験と docs の検査を流してから PR にする（[開発](/development/)）。major を上げるときは `cli/package.json` と `docs-site/package.json` の `engines.node` と、`@types/node` も合わせる。

## 依存が増えた PR を merge した後

依存が増えた PR（`cli/package.json` と `cli/pnpm-lock.yaml` が変わる PR）を merge した後は、本体の checkout の `cli/` で `pnpm install --frozen-lockfile` を打つ（`cd <本体の checkout>/cli && pnpm install --frozen-lockfile`）。打つのは HUMAN か、頼まれたメンバー。

- 打たないと、新しい依存を読む命令が「module が無い」で落ちる。`cli/bin/roster` が入口で見るのは `cli/` の下の `node_modules` の folder が在るかだけで（無ければ、`pnpm install --frozen-lockfile` を打つよう言って 2 で終わり、guard も起きないのでメンバーの Bash が全て止まる）、folder が在って依存が 1 つ足りない時は、入口を通り、その依存を読む所で初めて落ちる。
- 2026-11-27 に、NATS の client が入っておらず、メッセージキューに繋げなかった。NATS の client は、配りの口を作る時に初めて読むので、この時は、送る命令が「メッセージキューが応えません。送っていません」で止まり、括弧の中に module が見つからない訳が出る（NATS が動いていても出る）。

## 分けた課題（Tech Lead メンバーと repo のメンバー）

いくつもの repo に渡る大きい課題は、1 つの課題の中にメンバーを増やして、repo ごとに並べて進められる。まとめるのは Tech Lead メンバーで、repo を 1 つずつ受け持つのは Software Engineer メンバー（repo のメンバー）。決まりは `skill-sets/core/.claude/skills/_shared/protocol.md` の「分けた課題の中」、命令の作りは、[メンバーのあいだの決まりの「Tech Lead メンバーと repo のメンバー」](/protocol/#tech-lead-メンバーと-repo-のメンバー)にある。

- **頼み方**: TPM メンバーに「この課題は Tech Lead メンバーにまとめさせて」と言う。言わなくても、TPM メンバーが課題を読んで勧めることがある。メンバーを増やすと使うトークンが増えるので、互いに依らない大きな仕事の組が 2 つ以上ある課題に向く（repo の間に順がある課題は、分けてもあまり縮まない）。
- **運び**: Tech Lead メンバーが、まず計画（並べられる仕事の組・分けるかの見立て・メンバーの数・repo の境の取り決め）を出す。**メンバーの数は Tech Lead メンバーが決める**（5 人まで。HUMAN には計画の報告で知らされ、確認では聞かれない）。6 人目は命令が断る。HUMAN が少なくしたい時は、TPM メンバーが `--members` で上限を下げる。
- **画面**: Herdr.app に `🧭 Lead <課題の Key>: <題>` と、`🛠 SWE <課題の Key> <名>: <題>`（repo のメンバー）が並ぶ（頭の絵文字は役割の印）。repo のメンバーの依頼書・成果・問い・レビューは、Tech Lead メンバーとの間をじかに届き、TPM メンバーを通らない。やりとりは、「メッセージの記録」の画面（lightboard の `http://127.0.0.1:8803/messages`）と、課題の folder のページ、課題管理の記録（repo のメンバーの記録は `Software Engineer（<名>）` と出る）で見られる。
- **HUMAN への確認**は、Tech Lead メンバーがまとめて送る（repo のメンバーは送れない）。
- **レビュー**: repo のメンバーの計画と PR は Tech Lead メンバーが見る。Tech Lead メンバーの計画と PR は Staff Engineer メンバーが見る。
- **終わり**: Tech Lead メンバーが、repo のメンバーを片付けて閉じてから終える。課題管理の課題が済みになるのは、Tech Lead メンバーが終えた時。
- model などを替えるなら、`.claude/roles/config.jsonc` の `tech-lead`（repo のメンバーは `software-engineer`。メンバーを起こす folder の設定が先に効く）に書く（[設定](/configuration/)）。

## レビュー（Staff Engineer メンバー）

計画・提案・PR を、書いた者から離れた目で見るのは Staff Engineer メンバー。Staff Engineer メンバーは、課題のメンバーがレビューを頼んだ時に、頼みの命令（`roster ask review`）がその課題の隣に起こす。頼みと判定は、TPM メンバーを通らず、課題のメンバーと Staff Engineer メンバーの間をじかに届く（決まりは `skill-sets/core/.claude/skills/_shared/protocol.md` の「レビュー」）。HUMAN の手は、ふだんは無い。

- **PR は、全てレビューを受ける**（Dependabot の PR・文書の食い違いだけを直す PR も）。merge は `roster pr merge`（か `roster ship`）で打ち、判定が届くまでと、判定の後に足した commit の見直しが返るまでは通らない。バージョンを上げる変更・CHANGELOG・文書・lock だけの PR は、軽い見方（`--light`）で頼める。
- **計画・提案のレビューを必ず受けさせたい課題**は、TPM メンバーに頼む時にそう言う（「この課題はレビューを受けさせて」）。TPM メンバーが依頼書に「レビューを受ける」と書き、メンバーは計画・提案も必ず頼む。言わなければ、計画・提案はメンバーが要ると見た時だけ頼む。
- 頼まれると、Herdr.app に `🔍 レビュー <課題の Key>: <見る物>`（`🔍 レビュー t-uepv: PR #180` など）の居場所ができる。題の頭の印（印は役割ごと。[居場所の印](/protocol/#居場所の印)）で、ほかのメンバーと分かる。同じ Staff Engineer メンバーに次の頼みが届くと、題はその頼みに替わる。Staff Engineer メンバーは見る物と依頼書を読み、レビューのページ（lightboard のページの一覧で、役割 `staff-engineer`・種類 `review`）を置いて返す。課題管理の課題には「レビュー」の記録が付く（Jira の課題では、Codex CLI で動くメンバーは記録を書かず、頼んだメンバーの次の記録に判定の行が載る）。
- レビューは助言で、受けるかは課題のメンバーが決める。メンバーが「Needs changes」を受けない時だけ TPM メンバーに上がり（`roster ask tpm --review <番号>`）、範囲・優先・設計の好みに関わる物は、TPM メンバーが HUMAN に聞く。受けずに進めると決まったら、TPM メンバーか HUMAN が `roster review allow <番号> --note "<決めたこと>"` で記録し、`roster pr merge` が通るようになる。TPM メンバーは、上がってこないレビューのメッセージを受け取らない。
- Staff Engineer メンバーは、課題のメンバーと一緒に TPM メンバーが閉じる。
- model などを替えるなら、`.claude/roles/config.jsonc` の `staff-engineer` に書く（[設定](/configuration/)）。Staff Engineer メンバーは頼みの命令が起こすので、課題ごとにオプションで替える手は無い（TPM メンバーがメンバーを起こし直す時だけ、`roster assign --model`・`--effort` が効く）。既定は Opus 5.5・high。
- 起こした Staff Engineer メンバーが名乗らない（信頼のダイアログなど）時は、課題のメンバーが TPM メンバーに知らせ、TPM メンバーが HUMAN に頼む。
- どれだけ頼まれ、どう判じられたかは、`roster review list` で読める（TPM メンバーに聞けばよい）。

```sh
roster review list            # 頼みごとの行と、判定ごとの数・TPM メンバーに上げた数・レビューを頼んでいない課題の数
roster review list --key AI-12
```

出る行は「番号・課題の Key・判定（まだなら、レビューのメンバーに渡していない・Staff Engineer メンバーが見ている（repo のメンバーの頼みは Tech Lead メンバーが見ている）・前の回の Staff Engineer メンバーに渡した（Tech Lead メンバーなら、前の回の Tech Lead メンバーに渡した。今の回には roster hello が並べる）・渡したが、レビューのメンバーがもう居ない。TPM メンバーに上げた頼みには、その印）・見る物・頼んだ時刻と返るまでの分・レビューのページ」。終わりの行の「レビューを頼んでいない課題」は、初めての頼みより後に結果の【done】を出した課題のうち、1 度も頼まなかった課題。PR は全て頼むので、ここに出るのは、PR を出さず計画・提案も頼まなかった課題か、決まりから外れた課題。

## 監査（Auditor）

監査は、HUMAN が呼んだ時にだけ始まる（自動では始まらない。目安は週 1）。Auditor は TPM メンバーの回し方も見るので、メンバーを起こすのも、呼ぶのも、報告を読んで答えるのも、HUMAN が `Audit` の居場所でじかにする。決まりは監査の規程（`skill-sets/core/.claude/skills/_shared/audit-charter.md`）。

### Auditor を起こす（初めと、host を起こし直した後）

Herdr.app の窓で作った terminal で、組織か 1 班の project の folder に移って打つ（どこで打っても組織で起こす。組織が無ければ打った project）。枠は[はじめるの「初期化」](/getting-started/#初期化)の 1 行の後に貼る。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster audit start   # 組織か 1 班の project の folder で
```

- Herdr.app に `Audit` の居場所ができ、Auditor が名乗って待つ。Auditor は組織に 1 人（どこで打っても、組織で起こす）で、もうあれば「その居場所で `/clear` を打ってから、`/audit` を呼んでください」と断る。
- この命令は HUMAN が自分の手で打つ。TPM メンバーとほかのメンバーが打つと guard が止める。
- model などを替えるなら `--model`・`--effort` を付けるか、`.claude/roles/config.jsonc` の `auditor` に書く（[設定](/configuration/)）。既定は Fable 5.2・high。

### 監査を呼ぶ

`Audit` の居場所で打つ。

| 打つ字 | すること |
|---|---|
| `/audit` | 定期の監査。台帳の出来事を見直し、調べ、前の勧告と「残り」を追いかけ、報告する |
| `/audit 7 9` | 臨時の監査。名指した件（台帳の番号）を調べ、報告する |

- **2 度目からは、先に `/clear` を打つ。** 前の監査の文脈が残ったままだと、Auditor が自分の前の勧告を自分で追いかけることになる。`/clear` していなければ、Auditor は監査を始めずに止まり、`/clear` を頼む（`roster audit begin` が、前の報告の後に `/clear` したかを記録で見る）。
- Auditor は件ごとの証拠集めを、会話の外の助手（`audit-evidence`。`context: fork`）に任せる。助手が返すのは事実と証拠の在り処と字だけで、Auditor は指摘に使う証拠を自分で開いて確かめてから、原因と勧告を書く。監査のページの指摘には「自分で確かめた証拠」が載る。
- 「[深刻]」（前の名「[重い]」）の件が台帳に入ると、TPM メンバーが伝えてくる。調べさせるなら、`Audit` の居場所で `/audit <番号>` を呼ぶ。

### 報告を読んで、答える

1. 監査が済むと、Auditor が `Audit` の居場所で手を止める。居場所の画面に、要点と、決めてほしいこと（勧告ごとに、する・受け入れる・見送る）が出ている。詳しくは監査のページ（lightboard のページの一覧で、役割 `auditor`）。まとめ（種類 `audit`）で全体を見て、勧告ごとの詳細（種類 `finding`。まとめの表と「決めてほしいこと」から link）で、選べる手の比べ・お勧めの訳・何もしないとどうなるかを読んで決める。
2. **その居場所に答えを書く**（「R1 はする、R2 は受け入れる、R3 は見送る」）。TPM メンバーを通さない。
3. Auditor が、受け入れた件を台帳に書き、決定を組織の上の TPM 側の行（組織では Director、1 班では TPM メンバー）に渡す。組織では、Director が「する」の勧告を班の TPM メンバーへ渡し、班の TPM メンバー（1 班では TPM メンバー）が課題にしてメンバーに振る。渡す先が起きていなければ、Auditor はそう言って待つ（渡す先を起こした後に、送り直させる）。

### Auditor を閉じる・起こし直す

- Auditor は HUMAN が閉じる（Herdr.app で居場所を閉じる）。TPM メンバーは閉じられない。閉じても、監査のページ・台帳・監査線の記録（状態の folder の `audits.jsonl`）は残る。
- 閉じた・消えた後は、上の `roster audit start` で起こし直す。

## 文言の確認（Managing Editor）

PR の文言（自然な日本語か・専門用語を正しく使っているか）は、Managing Editor が確かめる（AI-141）。HUMAN は、Managing Editor を起こし、文言の方針をその居場所でじかに伝え、文言の merge 条件を入れるか決める。決まりは `protocol.md` の「文言の確認」、命令は[メンバーのあいだの決まり](/protocol/#managing-editor)。

### Managing Editor を起こす（初めと、host を起こし直した後）

Herdr.app の窓で作った terminal で、組織か 1 班の project の folder に移って打つ。枠は[はじめるの「初期化」](/getting-started/#初期化)の 1 行の後に貼る。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster editor start   # 組織か 1 班の project の folder で
```

- Herdr.app に `Managing Editor` の居場所ができ、Managing Editor が名乗って待つ。組織に 1 人で、もうあれば断る。
- この命令は HUMAN が自分の手で打つ。TPM メンバーとほかのメンバーが打つと guard が止める。
- model などは `.claude/roles/config.jsonc` の `managing-editor` に書く（[設定](/configuration/)）。動かす CLI は Claude Code だけ。

### 方針を伝える

`Managing Editor` の居場所に、文言の方針（揃える字・避ける言い方など）を書く。Managing Editor が状態の folder の `wording/policy.md` に書き、確かめに使う。語の定義は用語集（glossary-server）のまま。2 度目からは、先に `/clear` を打ってから `/managing-editor` を呼ぶ。

### 文言の merge 条件を入れる・切る

merge 条件が入っている間は、`roster ship`・`roster pr merge` が、文言の判定の無い PR を merge しない。既定は切れている。Herdr.app の窓で作った terminal で、組織か 1 班の project の folder に移って打つ（merge 条件の記録は、その project の状態の folder の `wording/gate.jsonc` に書かれ、組織では全ての班に効く。ほかの folder で打つと、別の状態の folder に書かれ、merge 条件が入らない）。枠は[はじめるの「初期化」](/getting-started/#初期化)の 1 行の後に貼る。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster wording gate on --human "<HUMAN の言葉>"   # 組織か 1 班の project の folder で
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster wording gate off --human "<HUMAN の言葉>"
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster wording gate show
```

- 急ぎで 1 つの PR だけを判定を待たずに通すなら、同じ folder で `roster wording allow <依頼の番号> --human "<言葉>"`（依頼の番号は `roster wording list --open`。番号は状態の folder ごと）。その依頼の head にだけ効く。
- すぐ戻す時は `gate off`（merge 条件だけを切る。依頼と Managing Editor は残る）。

### Managing Editor を閉じる・起こし直す

- Managing Editor は HUMAN が閉じる（Herdr.app で居場所を閉じる）。閉じても、方針の file・依頼の記録・判定のページは残る。閉じている間の依頼は残り、起こした時の名乗りで渡る（merge 条件が入っていれば、その間の PR は merge されない）。
- 閉じた・消えた後は、上の `roster editor start` で起こし直す。

## 新しい環境の準備（roster setup）

新しい環境で初めて roster を動かす時に、HUMAN が 1 度打つ命令。container system・DNS の domain `box`・castlist・NATS・artifact-shelf・message-records・lightboard（画面のサーバー）・local-issues（ローカルの課題）のうち、無い物だけを順に作り、最後に lightboard の入口で、container どうしが名でつながるかを確かめる（t-85wv）。枠は[はじめるの「初期化」](/getting-started/#初期化)の 1 行の後に貼る。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup --check   # 見るだけ（何も作らない）。$roster_ws は roster start を打つ project の folder（組織があれば組織か班の folder。組織の設定に castlist の設定が要る）
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup           # 一覧を見せ、[y/N] で y なら、無い物を順に作る
```

- **前に要る物**（この命令は作らない）: Apple Container を入れる（installer。管理者のパスワードを聞かれる）・project の folder を作り、その直下に roster を clone する（ほかの repo は clone しない。守りの宣言は下の「基盤の守りの宣言」が書く）・Node と pnpm と roster の `pnpm install`。打つ命令は、[はじめるの「組織を組む」](/getting-started/#組織を組む)にある。
- **組織を組む案**（AI-148）: 打った folder から組織が見つからない時（`roster start` と同じ探し方）、setup は初めに、その folder を班にし、隣に組織の folder（班の設定の `director`、無ければ `engineering`。`--org-name <名>` で替える）を作る案を出して `[y/N]` を聞く。y なら、組織の設定（`castlist` と `"org": true`。castlist は班の設定の値、無ければ `http://127.0.0.1:8802`）を作り、班の設定に `director` と（無ければ）同じ `castlist` を足し（ほかの欄はそのまま）、書く前の控え（組織の状態の folder の `infra-history/` に `team-config.jsonc`）と記録の行（`infra-changes.jsonl` の `org-create`）を残してから、組織で準備を続ける。N なら何も書かずに 1 で終わる。`--check` は案を出して 10 で終わる（設定に castlist の在る folder は、案の後に今までどおり見る。終了コードは 10）。HUMAN の端末でない時は聞かない（今までどおり断る）。隣の名が組織でない物で使われている・上の folder に組織が 2 つ以上・班の `director` と違う名・home そのもの・roster の clone の中では、何も書かずに 1 で断る。home の外では案を出さず、訳の 1 行を出して今までどおり進む（roster は home の外で組織を探さない）。`--check` は、断る場合も案を出さない場合も、訳の注を出して今までどおり見る。`roster start` も、端末で起こす時は同じ案を出して `[y/N]` を聞く（`--print`・端末でない時は聞かずに、端末で打てば案が出る事だけを知らせる）。
- **--check の出し方**: 作る・起こす物があれば、先頭に写して打つ 1 行（`roster setup`）を出し、段は名と状態だけを並べる（個々の命令は出さない。`--check` の無い `roster setup` が、`[y/N]` の前に「y で打つ: …」の行で見せる。t-8xwt）。続けて、段 10 の確かめを動いている物だけで流す（t-53kq）。止まっている・無い物と、それに依る確かめ（lightboard の入口は castlist・artifact-shelf・message-records・lightboard のどれかが止まっているか、DNS の domain box が無ければ）は、聞かずに「確かめていない: <名>（<物> が止まっている。roster setup が起こした後に確かめる）」と出す。段 9 の、無い物のある環境は「確かめていない: <環境>（setup が起こさない環境。上の段 9 の注）」と出す。画面のサーバー・DNS・前の名の案内は、入口を確かめて通らない時だけ出す。動いている物が「通らない」なら、起こしても直らない障害なので、起こす前に分かる。container system が止まっている時は、どれも見られないので確かめを出さない。
- **基盤の守りの宣言**（local-13）: setup が作る基盤の container（castlist・NATS・artifact-shelf・message-records・lightboard と、builder・review・container-system・castlist のバージョンを上げる作業と移行。`shared-config.ts` の `SHARED_INFRA`）と local-issues（`SETUP_INFRA`。local-issues は写す元を探す時に全て要る名 `SHARED_INFRA` には入れない。local-27）の守りの宣言が、組織の設定（1 班の形なら project の folder の設定）に無ければ、一覧の頭の「宣言. 基盤の container の守り（組織の設定）」の行に無い名を出し、y で作る手の前に書く（足すだけ。在る名は書き替えない）。書く道は `roster infra adopt` と同じで、組織の状態の folder の `infra-changes.jsonl` に記録の行（元は roster の repo の設定と `cli/shared-infra.jsonc`・その commit）が、`infra-history/` に書く前の控えが残る。`--check` は書かずに 10 で終える。clone の repo の宣言が組織の守りに足りない時は、次の項の行を出す（`roster start --verbose` は、今までどおり `roster infra diff` の 1 行目の数を出す）。状態の folder が組織（1 班の形なら project）の物でない時は、行を出さず書かない。組織の形でも書ける（`roster infra adopt` は組織の形の HUMAN の terminal を断るが、この道だけは例外: setup 自身が HUMAN の terminal だけに打たせ、書くのは無い基盤の名と、clean な clone の守りの欄だけ（運びの欄は書かない。次の項）。HUMAN の terminal は、もとより組織の設定をじかに直せる）。
- **clone の守りの宣言**（local-27）: 集めた folder（clone）の設定の守りの宣言のうち、組織の守り（控えと今の組織の設定。1 班の形なら project の folder の設定）に足りない物（`roster infra diff` と同じ照らし方。上の基盤の名で書く物は除く）があれば、一覧の頭に「⚠ 守りが効いていない宣言: <N> 件」の行を出し、clone と環境ごとに足りない数を注に出す（環境は足す `match` の数と、組織より厳しい手続き。`mcp` は足す `deny`・`protect` の数）。y で、**守りの欄だけ**（`match`・手続き・持ち主と、`mcp` の `deny`・`protect`）を足す（手続きは厳しい方。運びの欄 `start`・`healthz`・`healthzSeconds`・`ready`・`version` は、組織に無い環境でも書かない）。書く道は `roster infra adopt` と同じで、clone ごとに記録の行と書く前の控えが残る。
  - 書くのは、clean な clone の物だけ: origin の既定の branch（`origin/HEAD` の印）に居て、commit していない変更が無く、HEAD が origin の既定の branch と同じかその祖先（fetch はしない）。そうでない clone（既定の branch を読めない時も）は書かず、注に訳を出す。直してから `roster setup` を打ち直すか、持ち主の DevOps Engineer メンバーが `roster infra adopt` で取り込む。
  - N・`--check`・書けない clone の時は、終わりの文にも「⚠ 守りが効いていない宣言: <N> 件」を出す。書く物が clean でない clone の物だけなら、`--check` は 10 にしない（setup の手で直せないため）。
  - clone が `start` を書いた環境で、組織の宣言に `start` が無い物は、終わりの文に「起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境: <名>」を出す（段 9 では起動しない。roster が起きた後に、持ち主の DevOps Engineer メンバーが `roster infra adopt` で取り込む）。
- **前の形（clone を並べた）から上げる時**（local-13 の段 5）: 前の「はじめる」は、roster の横に castlist・artifact-shelf・message-records・lightboard も clone し、その設定から守りの宣言を読ませていた。段 5 から roster は clone の `infra` を守りに読まないので、上げた後は、project の folder の設定に無い守りが効かない（`roster hello`・`roster start`・`roster infra list` の頭に、clone にだけ在って効いていない項の数の ⚠ が出る。組織の形の班でも、組織の設定に取り込み漏れた項があれば出る）。Claude Code の外の terminal で、次の順に打つ:
  1. `roster setup`（基盤の環境の守りの宣言と、clean な clone の守りの欄を、project の folder の設定に書く。上の 2 項）。
  2. `roster infra diff`（clone にだけ在る守りの宣言が残っていないかを見る）。
  3. 残っていれば（clean でない clone の物と、運びの欄）`roster infra adopt --all --from <clone の folder> --note "<訳>"`（clone ごとに。書くのは project の folder の設定）。`roster infra diff` の 1 行目が「足りない宣言は無い」になり、⚠ も消えれば、clone は消してよい（`mcp` の渡す server の在る clone は残す。[設定](/configuration/#直下の-folder-の設定)の `mcp` の行）。
- **段**: 0 Apple Container が在るか → 1 `container system start`（止まっていれば。初めては kernel を入れるか端末で聞かれることがある）→ 2 `sudo container system dns create box`（無ければ）→ 3 castlist → 4 NATS → 5 artifact-shelf（ページの置き場）→ 6 message-records（メッセージの記録）→ 7 lightboard（画面のサーバー。`cli/src/board.ts` の行）→ 8 local-issues（ローカルの課題。下の「[ローカルの課題（local-issues）](#ローカルの課題local-issues)」。local-27）→ 9 設定が宣言した container（下の「設定が宣言した container」）→ 10 確かめ（castlist・artifact-shelf・message-records・local-issues の `/healthz`、NATS の JetStream が答えるか、lightboard の入口（`/api/home`）で castlist・artifact-shelf・message-records の 3 つが全て `up` か、段 9 の環境の `healthz` と container の様子）。後の段は前の段に依るので、ある段が落ちたら、後の段はしない（段 8 までのどれかが「止まる」時は、段 9 も見ない）。container system が止まっている間は 2〜9 を見られないので、1 度目の y で container system を起こしてから 2〜9 を見て、起こすだけ（`container start`）なら聞き直さずに続けて起こす。作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」が見つかった時だけ、もう 1 度聞く（t-8xwt）。
- **管理者の権限**: `sudo` で打つのは、段 2 の固定の 1 行だけ（box が無い時だけ）。shell を通さず、端末をそのまま渡して打つので、パスワードは sudo が聞く（roster は読まない・渡さない）。
- **作るだけ**: 止める・消す・作り直す・バージョンを上げることはしない。在る物は飛ばす。前の名の container（`castlist` と、4.x の `pagetray.box`）も「在る」と読む（`pagetray.box` のバージョンを上げる手順は、運用の「[pagetray.box から入れ替える](#pagetraybox-から入れ替えるai-1101-度だけ)」を指す。AI-110。前の名のせいで後の段を作れない時（roster がまだ起きない時）は、打つ人を HUMAN にして、HUMAN が素の命令で打つ短い行も出す。[roster がまだ起きない機械で HUMAN が打つ時](#roster-がまだ起きない機械で-human-が打つ時local-27)。local-27）。止まっている物は「止まっている（起こす）」と分けて出す（NATS・artifact-shelf・message-records・lightboard は、この project の状態の folder の `infra.jsonl` で、その container を名指した最後の起こす・止める手（読むだけの `logs`・`inspect` などは見ない）が止める手（`container stop`・`kill`）なら、止めた時刻とメンバーを注に添える。DevOps Engineer メンバーが手入れで止めたかもしれないため。記録の無い止まり・後で起こした物には注を付けない。読むのはこの project の記録だけなので、ほかの project のメンバーが止めた物には注が付かない。t-5x4n。[y/N] の既定は N）。動いているバージョンが、この repo の `.<名>-version` に書いたバージョンと違う物は、行に「バージョンが違う」と出し、一覧の後に「バージョンを上げる手順」を上げる順に出す（打つ人・公開の docs の頁・写し・pull・作り直す 1 行・名が引けるまでの待ち・確かめ・戻し方。作り直す 1 行の `-e` と `-v`（mount）は今の container から写す。`-v` は、作る 1 行に同じ行き先が無い物だけを足し（同じ行き先なら作る 1 行の volume・folder を使う）、lightboard の看板のモデルの mount は写さない（設定の `sign-model-file` から作る）。前の GitHub の mark と床の置物の mount も写さない（lightboard 1.36.0 から読まない）。写せない形の mount が在る・mount が読めない時は、足さずに「手で足す」と添える。local-62。castlist 3.0.0 を越える時は、読む側（callboard・hexascope）を先に上げることと、戻せない移行 0004 も添える。t-q6sq）。この命令は上げない（上げるのは DevOps Engineer メンバー。castlist は `roster castlist upgrade` で、その命令が断る時だけ HUMAN の手。手順は、castlist の docs の「[バージョンを上げる](https://uraitakahito.github.io/castlist/run.html)」と、この頁のそれぞれの節）。
- **image** は、バージョンの file（`.castlist-version` など）のバージョンと digest を並べた参照（`<image>:<tag>@sha256:…`）で起こす。digest が合わなければ、取りに行って落ちる。
- **打てる所**: HUMAN の terminal だけ。Claude Code の中（`CLAUDECODE`）・Codex CLI の中（`CODEX_THREAD_ID`）・メンバー（`ROSTER_KEY`・`ROSTER_ROLE`）・標準入力が端末でない時は、命令が断る。guard も、どのメンバーからも止める（`--check` だけの時は通す。[メンバーのあいだの決まり](/protocol/#guard)）。project でない folder で打つと、何も作らずに断る（記録の在り処と castlist の port が、打った folder で決まるため）。
- **手続きの外の道**: NATS・artifact-shelf・message-records・lightboard と、段 9 の環境（heptascope・authzdesk・four-keys など）は「TPM に相談」の環境で、ふだんは DevOps Engineer メンバーが `roster infra run` で打つ。新しく roster を動かす環境には、まだメンバーが居ないので、この命令が、無い物を作る（止まっている物を起こす。段 9 は起こすだけ）時だけ直に打つ。打った 1 行は、状態の folder の `infra.jsonl` に、`via: "setup"` を付けて残す（DevOps Engineer メンバーが後で読める）。castlist は HUMAN の物なので残さない。
- **途中で落ちた時**: 落ちた 1 行と出力の終わりを出し、後の手を打たずに 1 で終わる。直してから、もう 1 度打つ（済んだ手は在るので飛ばす）。
- **worktree**: NATS は roster の `nats/` を mount するので、roster の worktree から打つと、NATS を作る段で断る（worktree を消すと設定を失うため）。本体の checkout の `cli/bin/roster` で打つ。
- **NATS の確かめ**: roster が使う URL（`$ROSTER_NATS_URL`。既定 `nats://127.0.0.1:4222`）に繋ぎ、JetStream の API（`$JS.API.INFO`）に 1 度聞いて、答えれば「通った」（t-53kq）。roster はメッセージを JetStream の箱に預けるので、繋がるだけでは「使える」と言えない。読むだけで、箱（stream）も取り口（consumer）も作らない。1 回の問いは 2 秒で打ち切り、ほかの確かめと同じく 1 秒おきに 10 回まで聞き直す。行は `通った: NATS の JetStream（nats://127.0.0.1:4222・答えた）`（URL に利用者名とパスワードがあれば、行からは消す）、通らない時は訳（`つながらない`・`JetStream が答えない（…）`）を出し、[メッセージキュー（NATS）](#メッセージキューnats)の log を見る案内を添える。
- **終了コード**: 0 = 全て在る（作った時は確かめも通った）・1 = 止まった・断った・打たなかった・確かめが通らない・10 = `--check` で作る・起こす物がある（動いている物の確かめが通らない時も 10。どれが通らないかは「通らない」の行で見る）。
- 控えからページを取り込む手（[控えから取り込む](#控えから取り込む)）は、この命令に入れていない。

### 設定が宣言した container（段 9）

castlist などの 6 つのほかに、project の設定の `infra` の宣言（組織の守りと project の folder 自身の設定。local-13 の段 5 から、直下の folder の宣言は読まない）のうち `start` を書いた環境（heptascope・authzdesk・four-keys など。宣言の元は各 repo の `.claude/roles/config.jsonc` で、持ち主の DevOps Engineer メンバーが `roster infra adopt` で組織の設定に取り込む。書き方は [設定](/configuration/) の `infra`）も、同じ一覧に「9. 設定が宣言した container（<環境>）」の行で出す（t-cqm7）。

- **画面の宣言**（local-113）: lightboard の上の帯から開く画面と、その聞く先（heptascope・glossary-view・glossary-server・token-usage-view・stopwatch-view・actions-stopwatch・four-keys-view・four-keys・local-issues-view・machine-metrics-view・machine-metrics・resource-scheduler-view・resource-scheduler。`cli/src/shared-config.ts` の `SCREEN_INFRA`）は、宣言の写し（`cli/screen-infra.jsonc`。守りの欄と起動の設定の欄。`owner` は書かない）が roster の repo にある。組織の設定に無い名と、名は在るが `start` の無い名があれば、一覧の頭に「宣言. 画面の宣言（組織の設定）」の行を出し、y で、作る手の前に書く（守りの欄は足すだけ・起動の設定の欄は写しの物。`start` の在る名は替えない。書く道は `roster infra adopt` と同じで、記録の行と書く前の控えが残る）。`--check` は書かないが、段 9 には書く前の画面の宣言を重ねて並べるので、新しい環境でも全ての画面が段 9 に出る（container system が止まっている間は、段 2 より先を見ないので、宣言の行にだけ出る）。写しの名は、clone の守りの行と「起動の設定をまだ取り込んでいない環境」の数えから外す（2 度書かない。clone の宣言が写しより多く持つ守りは、書いた後の一覧に出る）。写しの元は各 repo の `.claude/roles/config.jsonc` で、宣言を足す・替える時は、元の repo と一緒に写しも直す。

- **起こすだけ**: 止まっている物を、`start` に書いた順に `container start <名>` で起こす（authzdesk は Postgres → OpenFGA → authzdesk）。作らない・消さない・バージョンを上げない。バージョンを上げるのは、今までどおり DevOps Engineer メンバー（この頁のそれぞれの節）。
- **待つのは、`ready` を書いた物だけ**: 宣言の `ready` に見方を書いた物は、受け付けるまで待ってから、`start` で後ろの物を起こす（t-gc23）。host に口を出さない container も、host から container の番地へはつながるので、番地を `container inspect` で読み、宣言した port につながるか（`path` があれば、GET が 200 を返すか）を 1 秒おきに見る。もう動いている前の物も待つ。「y で打つ」の行の間に「待つ: …」と出し、待つ間は「待っている: …」と出す。`seconds`（既定 60 秒）の内に受け付けないか、待つ物が止まっていたら、「受け付けない: <名>: <訳>」と出して 1 で終わり、後の手は打たない。直してから、もう 1 度 `roster setup` を打てば、済んだ物を飛ばして続きから起こす。
- **`ready` を書かない物は待たない**: 続けて起こす。前の物より先に起きて落ちたら、段 10 が「動いていない」で知らせるので、少し待って、もう 1 度 `roster setup` を打てば起きる。
- **守りの内の名だけ**: `container start <名>` が guard でその環境に当たる名だけを起こす（当て方は [設定](/configuration/) の `infra`）。当たらない名が 1 つでもある環境は、無い物がある環境と同じく、その環境を全て起こさず確かめもしない（欠けたまま起こさない）。行に守りの外の名の注を出し、終わりの文に「守りの外の名がある環境は、起こしていません」を添える。
- **2 度起こさない**: 段 3〜8 の名（`castlist.box`・`roster-nats`・`lightboard` など）と、環境の名の順で前の環境に書かれた名は、段 9 では起こさず、行に注を出す。
- **バージョンの注と、バージョンを上げる 1 行**: `version` を書いた環境は、その container のバージョン（image の tag か label）と、宣言した repo の本体の `vX.Y.Z` の tag の最も新しい物を比べる（clone が無いか tag を読めなければ、`version.repo` の GitHub の repo の tag。[設定](/configuration/) の `version`）。動いているバージョンの方が新しければ、repo の checkout が古いと出す（GitHub の tag で比べた時は、`version.repo` の repo の名を確かめるよう出す）。古ければ、次のように出す（t-vrwz）。どれも打つ手と終了コードは変えない（バージョンを上げるのは、手順の「実行する人」の DevOps Engineer メンバー）。
  - **`start` の名が 1 つの環境**: 段 3〜8 と同じ形の「バージョンを上げる手順」（取る・写し・作り直す・待つ・確かめる）を、一覧の後に出す。作り直す 1 行は、今の container の `container inspect` から写す（口・volume と bind の mount・`-m`・`-c`・env）。image は `<image>:<新しい tag>@sha256:…` で、digest は registry から読む（`roster image digest` と同じ匿名の docker。バージョンの注が出た時だけ読むので、ふだんの `--check` は registry に行かない）。volume を持つ環境は、写しを宣言の頁の手順で取るよう指す。名が `.box` で終わる物は、ほかの container から名で引けるまで待つ行も出す。
  - **バージョンを留めた file を持つ環境（heptascope・glossary-view）**: 上げる先のバージョンと digest は、この repo の `.heptascope-version`（下の「[使用量を見る画面（heptascope）](#使用量を見る画面heptascope)」）・`.glossary-view-version`（下の「[用語集の画面（glossary-view）](#用語集の画面glossary-view)」）に書いた物。registry は読まない。その file と同じバージョンで動いていて、repo の tag が file より新しい時は、file を先に上げる注だけ（file より古いバージョンで動いていれば、file に書いたバージョンへ上げる 1 行も出す）。動いているバージョンが file より新しい時も、下げる 1 行を出さず注だけ。
  - **1 行を出さない時**: 次のどれかなら、1 行を出さず、訳（値は書かない）と頁の注だけを出す。env に、写してよい名の一覧（`cli/src/declared-run.ts` の `CARRY_ENV`。image ごとに roster が 1 か所で持ち、足すには roster の PR とレビューが要る）に無い名がある。写してよい名でも、値が秘密らしい（名の終わりが `PASSWORD`・`TOKEN`・`KEY` など、userinfo の在る URL・query か fragment の鍵の名・区切りの無い英字と数字の長い続き・token や鍵の頭）。1 行が写さない欄（`useInit`・`labels`・既定でない network・起こす引数が image の既定と違う・口の幅・知らない欄など）が既定の値でない。registry の digest が読めない（release の前・index）。
  - **`start` の名がいくつもある環境**（authzdesk など）と、`version` を書かない環境（machine-metrics など）は、今までどおり注だけ（「動いている v…、repo の新しいバージョン v…（release の workflow が通ってから）。バージョンを上げる: <頁>」）。
- **無い物がある環境**: 行に「無い（setup は作らない）」と出し、その環境は起こさない（順に依る物を、欠けたまま起こさないため）。作り方は、宣言した repo の docs の「動かす」にある（`version` を書いた環境は、注に `version.docs` の頁の URL を「作る手順」として出す）。roster start の後に、DevOps Engineer メンバーが作る（終わりの文が、無い物のある環境を名指し、TPM メンバー（組織なら Director）に頼むよう出す）。ほかの段は止めず、終了コードにも入れない（終わりの文に「宣言した container で無い物がある」を添える）。
- **手入れの注**: 6 つと同じく、`infra.jsonl` の最後の起こす・止める手が止める手なら、行に container の名と止めた時刻・メンバーを添える。
- **確かめ（段 10）**: `--check` で止まっている環境は、確かめずに「確かめていない」と出す（t-53kq）。`healthz` を書いた環境は、その URL が 200 を返すかを見る（1 秒おきに 10 回まで見直す。`healthzSeconds` を書いた環境の物をこの回で起こした時は、その秒数まで待つ。起こした物が止まっていたら、そこでやめる）。続けて `start` の名を全て見直し、動いていない物があれば「通らない」にする（`container start` は起きた所で返るので、後ろの物が前の物を待たずに落ちうる。authzdesk の `/healthz` は OpenFGA に訊かない）。段 9 の確かめだけが通らない時は、宣言した repo の docs の「確かめる」を見る。
- **four-keys には送らない**: 起こし直しはデプロイでないので、段 3〜8 の「起こす」と同じく、four-keys に送らない（送るのは `container run -d` で作った時だけで、それも設定の `four-keys` の `envs` に名指した環境だけ。段 5〜8 の基盤も同じ。[設定](/configuration/#開発の-four-keysfour-keys任意)。local-27）。
- 宣言は、project の設定の `folders` が名指す各 repo の本体の作業の木から読む。宣言を変えた PR を merge したら、その repo の本体を `git pull --ff-only` する（しないと、`roster setup` は前の宣言のまま）。roster の repo の宣言（画面の宣言・基盤のバージョンの file）も同じで、pull から起こすまでの手順は[はじめるの「roster のバージョンを上げる」](/getting-started/#roster-のバージョンを上げる)にある。

### 止まった時（PC の再起動の後など）

castlist・NATS・artifact-shelf・message-records・lightboard・local-issues と、設定が宣言した container（heptascope・authzdesk・four-keys など。[段 9](#設定が宣言した-container段-9)）が止まった時も、同じ `roster setup` を 1 度打てば、止まっている物をまとめて起こす（Apple Container には起き直しの決まりが無く、PC を起こし直すと container は止まったまま）。止まっている物を 1 つずつ写して打たなくてよい。枠は[はじめるの「初期化」](/getting-started/#初期化)の 1 行の後に貼る。

```sh
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup --check   # 止まっている物を見る（先頭に、写して打つ 1 行が出る）
cd "${roster_ws:?先に初期化の 1 行を打つ}" && roster setup           # 一覧を見せ、[y/N] の y 1 つで、止まっている物を順に起こす（container system も止まっていれば、起こしてから続けて起こす）
```

- 行に「注: <月-日 時:分> に DevOps Engineer メンバーが止めた」が付いた物は、手入れの途中かもしれない。y は、注の付いた物も含めて止まっている物を全て起こす（選んで残す道は無い）。注があれば、TPM メンバーに聞いてから打つ。
- 起こすだけの時は、y 1 つで済む。container system を起こした後に、作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」が見つかった時だけ、もう 1 度 `[y/N]` を聞く。
- 一覧の後に「バージョンを上げる手順」が出ていても、`roster setup` はバージョンを上げない（手順の「実行する人」が実行する）。
- 実行する人（DevOps Engineer メンバー）は、「バージョンを上げる手順」を、`roster setup --check` の出力のその項の頭から次の項の頭まで（いちばん下の項は出力の終わりまで）、切らずに読む。`grep | head`・`tail` で切らない（項の終わりの方に、取る・作り直す 1 行が出る。頭の数行だけを読んで 1 行を見落とした。台帳 #2644・t-f3pz）。
- castlist が止まっていると、メンバーは名乗れず、guard が castlist に送る物（初めての登録・model と effort の変わり）のある shell の命令を止める（登録済みの session は止まらない）。先に起こす。

`roster start` は container を起こさないが、起こす前に、組織の設定（1 班なら project の設定）で `start` を書いた環境の container を `container list --all` 1 回で照らし、在って動いていない物があれば名を挙げて「先に roster setup」と出す。挙げるのは setup が起こす物だけで、無い container が 1 つでも在る環境と、守りの外の名が在る環境（段 9 が「起こさない」にする環境）は、同じ環境のほかの名が止まっていても挙げない（AI-143。`cli/src/start-stopped.ts`）。その端末で起こす時は `このまま Director を起こしますか？ [y/N]` と聞き、y の時だけ起こす（既定は N で、起こさずに終了コード 1。Ctrl-C は 130）。container system が止まっていれば、照らせない旨の 1 行を出して同じく聞く。起こさない時（`--print`・端末でない・script から打つ）は、知らせるだけで聞かず、起こす 1 行を出す。無い container（作っていない物）は挙げない（setup は段 9 の物を作らない）。照らせない時（container system は動いているのに `container list` が落ちた・`container list` か `container system status` が 5 秒で答えない）は、その旨の 1 行だけで起こすのは止めない。castlist は、この前に `/healthz` で見る（止まっていれば起こさずに止まる。[セッションの台帳（castlist）](#セッションの台帳castlist)）。`--verbose` は照らした名の数とかかった時間（ミリ秒）を出す。

## セッションの台帳（castlist）

メンバーと HUMAN のセッションを残す、roster と同じ host の中だけのサーバー（別の repo の [castlist](https://uraitakahito.github.io/castlist/)。`roster` が何を送るかは [メンバーのあいだの決まり](/protocol/#セッションの台帳castlist)、つなぐ設定は [設定](/configuration/#セッションの台帳castlist任意)）。**起こす・止める・data の volume を消すのは HUMAN だけ**で、命令は HUMAN が自分の terminal で直に打つ（手順は castlist の docs の「[動かす](https://uraitakahito.github.io/castlist/run.html)」）。バージョンを上げるのは DevOps Engineer メンバーで、`roster castlist upgrade` だけで打つ（下の「[castlist のバージョンを上げる](#castlist-のバージョンを上げる)」）。

- castlist を設定した project で castlist が止まっていると、`roster start`・`roster assign`・`roster audit start`・`roster hello` は起こさず・名乗らずに止まり、打つ 1 行を出す。1 行は、project の folder へ移って `roster setup` を打つ形（`cd <project> && <roster>/cli/bin/roster setup`）で、container の命令は出さない。PC の起こし直しの後は castlist のほかも止まっているので、`roster setup` が一覧を見せて `[y/N]` を聞き、y で止まっている物をまとめて起こす（無ければ作る。前の名 `castlist` の container も起こす。[止まった時](#止まった時pc-の再起動の後など)。t-8xwt）。castlist が無い時に `roster setup` が作る 1 行は `container run -d --name castlist.box -p 127.0.0.1:<port>:8080 -v castlist-data-v1:/data -m 200M -c 1 ghcr.io/uraitakahito/castlist:<バージョン>`（`<port>` は設定の URL の port、`<バージョン>` は、この repo の `.castlist-version` のバージョンと digest を並べた参照（`v2.2.2@sha256:…`）。digest で名指すので、digest の確かめが起こす手そのものになる。起こし方の在り処は `cli/src/castlist.ts` の `castlistRunArgs` 1 つで、`roster castlist upgrade` も同じ物を使う。設定に `castlist-frame` を書いていれば、image の前に `-e CASTLIST_FRAME_…=<値>` が並ぶ。[設定](/configuration/#castlist-の-frame-に足す設定castlist-frame任意)）。
- メンバーの居場所では、guard が castlist に送る物のある shell の命令（Bash・Monitor）を止め、メンバーが TPM メンバーに 1 行を渡す。TPM メンバーは `roster wait human "castlist を起こす" --hand` で HUMAN に頼む。
- host を起こし直すと止まったままになる。project の folder で `roster setup` を打つ（container system から順に、止まっている物をまとめて起こす）。castlist だけを起こす 1 行は出さない。一覧に「止めた」の注の付いた物（手入れの途中かもしれない）があれば、y の前に TPM メンバーに聞く（y は注の物も起こす。t-8xwt）。
- 止めている間の session の始まりと終わりは、castlist に残らない（hook は送らずに終わる）。起きた後の初めの Bash・Monitor の命令で、guard が登録する。
- 監査では、Auditor が `roster castlist find`・`roster castlist show`・`roster castlist lineage`・`roster castlist events`・`roster castlist settings` でセッションを引く（読むだけ。[メンバーのあいだの決まり](/protocol/#監査の検索を読む)）。止まっている間は `castlist に聞けない` の 1 行で止まり、`roster incident timeline` はセッションの欄に「castlist に聞けない」と書いてページを置く。
- 答えを手で確かめ直す時だけ、castlist を動かす環境の terminal で、同じ GET を `curl` で打つ（例 `curl -s -H 'Accept-Language: ja' 'http://127.0.0.1:8802/api/sessions?label=tpm.key%3At-23zs'`。引数の名は castlist の API の名（`activeFrom`・`maxResults` など。`roster castlist` のオプションの名とは違う）で、時刻は UTC（`Z`）で書く。引数は castlist の docs の [API](https://uraitakahito.github.io/castlist/api.html) の「監査の検索」）。ふだんは `roster castlist …` を使う（名を id にし、行ごとにセッションのパネル（時系列の画面）の URL を添える）。書く要求（POST・PUT）は手で送らない。`-H 'Accept-Language: ja'` は、誤りの文を日本語で受けるため（castlist 2.2.0 から、言語を付けない頼みには英語で返る）。
- **トークンの使用量**（castlist 2.1.0 から）: roster が、メンバーが閉じる時・メンバーを閉じる命令・TPM メンバーの 1 時間に 1 度の片付けで、Claude Code の session の記録と Codex CLI の会話の記録（rollout）から数だけを読んで castlist に送る（[メンバーのあいだの決まり](/protocol/#トークンの使用量)）。人の手は要らない。見るのは token-usage-view の画面（`http://127.0.0.1:8822/`。セッション 1 つは `/?session=<id>`。lightboard の上の帯と時系列の画面のパネルから開く。lightboard 1.20.0 から、前の URL `8803/usage/` はそこへ 308 で送る。AI-118）。
  - 抜けていないかを見る: `roster castlist usage-check`（窓の既定は 31 日前〜1 時間前。読むだけ）。「合わないセッション」が出たら、`roster castlist usage`（まだ送っていないセッションを全て送る。上限なし）の後に、もう 1 度。それでも合わなければ `roster report incident` で台帳に挙げる。
  - Codex CLI の会話の記録（rollout）で、使った量の行を読めなかった・1 つも無かった・model と effort を読めなかった時は、TPM メンバーの側の片付けが台帳に書く（tag は `Codexの記録`。[Codex CLI のメンバーの hook](/protocol/#codex-cli-のメンバーの-hook)）。Codex CLI のバージョンが上がって記録の形が替わった見込みなので、読み手（`cli/src/codex-usage.ts`）を直す課題にする。`usage-check` も同じ数を出す。
  - castlist が止まっていた間・古いバージョンの間の分は、起きた後の片付けで送られる。ただし session の記録は Claude Code が 30 日で消すので、その前に送られていない分は戻らない。
  - castlist が断った行は、状態の folder の `usage-refused.jsonl` に残る（`usage-check` が数を出す）。中の失敗（500 など）の行は、その行だけを控え（`usage/<session の id>.jsonc` の `retry`）に残して先へ進み、後の回に送り直す。24 回送れなければ諦めて、同じ file に `reason: "expired"` と本文（`row`）を付けて移す（送り直す命令は無い）。
  - どの行も 5xx の session（DB が落ちている）は、その session だけを後の回に回し、片付けは次のセッションへ進む。この間は回数を数えない。
- **仕事の出来事**（castlist 3.1.0 から）: `roster report review`・`done`・`merged`・`incident` が castlist の仕事の表に 1 行送る（[メンバーのあいだの決まり](/protocol/#仕事の出来事)）。人の手は要らない。送れなかった行は状態の folder の `work/pending.jsonc` に残り、TPM メンバーの 1 時間に 1 度の片付けと `roster castlist usage` が送り直す。castlist が断った行は `work-refused.jsonl` に残る。
  - 生きた送りより前の出来事は、1 度だけ `roster castlist work-backfill` で記録から送り足す（[送り足し](/protocol/#仕事の出来事)）。TPM メンバーは、先に `roster castlist work-backfill --dry-run` を打ち、種類ごとの数と `by` の引き方（起こしで引けた・時刻で引けた・決まらない・見つからない）を見てから、`--dry-run` の代わりに `--yes` を付けて打つ（どちらも無ければ、同じ数を出して送らずに止まる）。決まらない・見つからない物は送らない。`work/live-since.jsonc` がまだ無い（生きた送りが 1 度も通っていない）間は、`--until <時刻>` で境を渡さない限り断る。2 度打っても 1 行のまま（同じ id と、控えた送り手の時刻と本文）。前に castlist が断った行は送らない。
- **待ち**（castlist 6.2.0 から）: 状態 wait の字を替えるたびに、castlist の待ちの表に 1 行送る（[メンバーのあいだの決まり](/protocol/#待ち)）。人の手は要らない。送れなかった待ちは状態の folder の `wait/pending.jsonc` に残り、TPM メンバーの片付けが送り直す（替えてから 24 時間を過ぎた物は消す）。castlist が断った待ちは `wait-refused.jsonl` に id と番号だけが残る。字は秘密の決まった形を伏せてから送るが、走査が見つけるのは決まった形だけで、形の決まっていない秘密は見つけない。
- **リクエストの間隔と cache（request interval）**（castlist 3.2.0 から。4.0.0 で castlist の側の名と道を替えた。roster は 4.0.0 の道 `PUT /api/request-intervals/{intervalId}` に送る）: 使用量と同じ回に、API リクエストごとの間隔と cache（1 分以上空いたか、cache を読めなかったリクエスト）を castlist に送る（[メンバーのあいだの決まり](/protocol/#リクエストの間隔と-cacherequest-interval)）。人の手は要らない。castlist が 4.0.0 より前の間（4.0.0 の道が 404）・応えない間は、行を控え（`usage/<session の id>.jsonc` の `gapPending`）に残し、後の回に送る（1 回に 200 行まで）。中の失敗（500 など）の行は、使用量と同じく、その行だけを残して先へ進み、24 回送れなければ `reason: "expired"` で移す。castlist が断った行は `cache-gap-refused.jsonl` に残る。
  - 生きた数えより前のリクエストは、1 度だけ `roster castlist interval-backfill` で写しから送り足す（[送り足し](/protocol/#リクエストの間隔と-cacherequest-interval)。前の名 `cache-backfill` も 1 つのバージョンの間は通り、新しい名を出す）。TPM メンバーは、castlist を 4.0.0 に上げた後に、先に `roster castlist interval-backfill --dry-run` を打ち、数（送る外れ・当たり、送らない物）を見てから、`--dry-run` の代わりに `--yes` を付けて打つ（どちらも無ければ、同じ数を出して送らずに止まる）。「鍵で飛ばした」セッションが出たら、少し後に打ち直す。2 度打っても 1 行のまま（同じ id と、控えた送り手の時刻と行。間に値段の表が替わっても同じ本文）。写しは Claude Code が 30 日で消すので、その前に打つ。

### castlist のバージョンを上げる

この repo の `.castlist-version` が上がった時（上げ方は [開発](/development/#castlistセッションの台帳とのつなぎ)の「castlist を上げる時」）、DevOps Engineer メンバーが `roster castlist upgrade` で上げる（環境 `castlist-upgrade`。手続きは「TPM に相談」。t-gbh2）。読む側の要るバージョン（castlist の `CHANGELOG.md`。3.0.0 は callboard 4.1.0・hexascope 0.20.0 から）より古い物を先に上げる。`roster setup --check` の「バージョンを上げる手順」も、この命令の 1 行を出す（命令が断る時、つまり前の名 `castlist` で動いている・止まっている・設定の `castlist-frame` が渡す物のほかに image の既定でない `-e` がある・image の既定の環境変数が読めない・作り直す 1 行に無い mount（`-v`）がある・mount が読めない時は、代わりに HUMAN の手の手順を出す。手の手順の 1 行は足した `-v` も写す。local-62）。

**設定の `castlist-frame`**（[設定](/configuration/#castlist-の-frame-に足す設定castlist-frame任意)。HEXASCOPE-9）: 命令は、写しで試す container にも、作り直す container にも、設定の値を `-e` で渡し、出力に「渡す設定（-e。設定の castlist-frame）: <名>」を出す（値は出さない。今の container と値が違う名は「今の container と値が違う」と添える）。今の container が同じ名の `-e` を持っていても断らない（設定の値に替わる）。設定に書いていない `CASTLIST_FRAME_…` が今の container に在る時は、作り直すと消えるので断る（設定に書けば通る）。確かめが落ちて戻す時は、設定の今の値でなく、前の container の値で作り直す。値の形が合わなければ、写しで試す段で castlist が起きず、本物に触らずに 1 で断る。

命令は数分かかる（pull は 10 分まで）。**Bash のツールの `run_in_background` で起こし、終わった知らせの終了コードで結果を見る**（前で打つと、ツールの時間切れの 2 分で殺されうる）。殺された時は、入れ替えの前なら何も変えずに 1、新しいバージョンを起こす前なら前のバージョンで作り直して 10、起こした後なら移行が無ければ前のバージョンで作り直して 10・移行があれば戻せない印を書いて 11、確かめが通った後（名を待つ間）なら上げたバージョンを残して 12 で終える。受けるのは、同期で待つ container の命令（pull は 10 分まで、ほかは 2 分まで）が返った後で、`SIGKILL` は受けられない。

印と lock は、打った project の状態の folder に置く。castlist は roster を動かす環境に 1 つなので、castlist を使う project が同じ環境に 2 つ以上になったら、印と lock を project の外へ移す（今は roster の 1 つだけ）。

1. `roster castlist upgrade --dry-run`: 今の container（`castlist.box`）を読み、image を pull し、`/api/backup` の写し（`$HOME/castlist-backups/castlist-backup-<時刻>.db`。HUMAN が手で写しを取る時と同じ置き場で、folder が無ければ 700 で作る。中身はメンバーの作業の記録なので、file は作る時から本人だけが読める 600）を取り、写しで新しいバージョンを試す（container `upgrade-try.box`・空いた口。終われば消す）。本物には触らない。移行が無ければ 0、あれば 20 で、増えた移行の番号（`0010` など）と次の手の 1 行を出す。
2. 移行がある時: 当てた後は前のバージョンへ戻せない（戻すのは写しから）。`--migrate` は環境 `castlist-migrate`（手続きは「TPM に相談」。t-2ysq で HUMAN の承認を外した）に当たる。DevOps Engineer メンバーがバージョンと移行の番号を TPM メンバーに返し、TPM メンバーが、戻せないこと・止まる 1〜2 分・写しの在り処を見て答える。答えを得てから `--migrate` を付けて打つ。「TPM に相談」では命令がバージョンと番号を照らさないので、TPM メンバーは答えにバージョンと番号を書き、DevOps Engineer メンバーは打つ直前の、roster の本体の checkout（命令が読む所）の `.castlist-version` が答えのバージョンと違えば打たずに下見からやり直す（環境を「HUMAN の承認」で宣言した project では、今までどおり TPM メンバーが確認のページで HUMAN に聞き、`roster infra approve castlist-migrate --minutes 60 --note "v<バージョン> <番号>…"` で承認を書く。バージョンと増えた番号を全て空白で区切って書き、命令が note を語に割って照らし、違えば 20 で止まる）。
3. `roster castlist upgrade`（移行がある時は `--migrate`）: 写しと試しをもう 1 度してから、本物を止めて消して作り直す（`castlistRunArgs` の形。名・volume・口・image をオプションで渡す道は無い）。止まるのは 1〜2 分で、その間はほかのメンバーの止まった命令が「バージョンを上げています（見込み <時刻>）。待って打ち直してください」と出す（状態の folder の `castlist-upgrade.json` の印。命令の pid が生きている間だけ読み、済めば消す）。`/healthz` のバージョン・行の数・移行の最大を写しと比べ、`castlist.box` の名が DNS に新しい IP を返すまで待つ（3 分まで。DNS の番地は container system を起こし直すと替わるので、初めに `container network inspect default` の `status.ipv4Gateway` から引き、引けなければ何も触らずに 1 で断る。1 の下見も同じ）。打った container の命令は `infra.jsonl` に残り、four-keys に起こし直しとして送る。

| 終了コード | 意味 | 次の手 |
|---|---|---|
| 0 | 上げた・上げるバージョンが無い | 済み。TPM メンバーが動いているメンバーに知らせる |
| 1 | 断った（何も触っていない） | 出た訳を読む。前の名 `castlist` で動いている・止まっている・設定の `castlist-frame` に無い `-e` を足して起こしてある・作り直す 1 行に無い mount（`-v`）がある・mount が読めない時は、HUMAN の手（`roster setup --check` がその手順を出す。手の手順の 1 行は足した `-v` も写す） |
| 10 | 戻した（前のバージョンで作り直し、`/healthz` が前のバージョンで 200。signal で止められた時は `/healthz` を見ていないので、出た文の `curl` で確かめる） | 出た訳を TPM メンバーに返す。直してから打ち直す |
| 11 | 戻せない（移行を当てた後に落ちた・前のバージョンで作り直しても起きない） | HUMAN が写しからリストアする（castlist の docs の「バックアップからリストアする」）。起きたら DevOps Engineer メンバーが `roster castlist upgrade --clear` で印を消す（`/healthz` が 200 の時だけ消す） |
| 12 | 名（DNS）が新しい IP を返さない・名を待つ間に止められた | 新しいバージョンは動いている。出た IP と DNS の答えを TPM メンバーに返す（castlist の docs の「初めて起こす」の DNS の domain `box` を見る） |
| 20 | 移行があるのに `--migrate` が無い（「HUMAN の承認」の宣言では、承認が無い・承認の note が合わない） | 上の 2 |

- 前の名 `castlist` の container で動いている間は、命令は断る（名を移すのは HUMAN の手。`roster setup --check` がその手順を出す）。
- 手で container の命令を打って上げない（`castlist.box` を作り直す命令は「HUMAN だけ」の環境 `castlist` に当たり、guard が止める）。

## ページの置き場（artifact-shelf）

依頼書と成果のページを置く、roster と同じ host の中だけの置き場。メンバーが `roster page put` で置いたページと `roster file put` で上げた file を DB に持ち、API で渡すサーバー（別の repo の [artifact-shelf](https://github.com/uraitakahito/artifact-shelf)。この repo とのつなぎは [開発](/development/#artifact-shelfページの置き場と-message-recordsメッセージの記録とのつなぎ)）を、Apple Container（`container` CLI）で動かす。`127.0.0.1` だけで待ち受け、LAN にもインターネットにも開かない。起こす・止める・直すのは DevOps Engineer メンバーで、命令は `roster infra run artifact-shelf -- <命令>` で打つ（artifact-shelf の repo の `.claude/roles/config.jsonc` が、環境 `artifact-shelf` を「TPM に相談」の手続きで宣言している）。

AI-59（2026-12）までは、pagetray 2.x が同じ口（8801・8800）でページとメッセージの記録の両方を持っていた。切り替えで、ページと file は artifact-shelf に、メッセージの記録は pagetray 3.0.0（[メッセージの記録](#メッセージの記録message-records)）に分けた。前の volume `pagetray-data-v1`（切り替えの前の DB の控え）は、2026-12-03 に消した。置いたページの URL（`http://127.0.0.1:8801/…`・`http://127.0.0.1:8800/…`）は、切り替えの前と同じ。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/artifact-shelf:<バージョン>`。バージョンと digest は、この repo の `.artifact-shelf-version`（`v<バージョン>@<digest>`。この repo の cli と合わせてあるバージョン） |
| container | `artifact-shelf.box`（同じ network の lightboard が、この名で届く。`127.0.0.1:8801` と `127.0.0.1:8800` → 中の 8080。メモリは Apple Container の下限の 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8801`（ページは `/<状態の folder の名>/<Key>/<種類>-<番号>.html`、ページが参照する file は `/<状態の folder の名>/<Key>/files/<語>-<番号>.<拡張子>`）。artifact-shelf は画面を持たない。ページの一覧の画面は lightboard にある（[画面のサーバー](#画面のサーバーlightboard)）。`http://127.0.0.1:8801/` は 404 を返す。`http://127.0.0.1:8800/` は、前の置き場（Nginx。今は無い）の port。前に置いたページの URL と、ページの中の link を同じ path で開けるように、同じ container が待ち受ける |
| CLI | `artifact-shelf`（置き場を端末から操作する命令。release に macOS arm64 用の binary が付く。入れ方と命令は artifact-shelf の docs の「[CLI](https://uraitakahito.github.io/artifact-shelf/cli.html)」）。メンバーは `roster page` を使い、`artifact-shelf` は人の手元と、`roster` を通さない場面で使う。メンバーの `artifact-shelf page delete` は guard が止める |
| 控えの folder | `~/.local/share/roster/pages/`（`roster` が、置いた・読んだページと file を roster を動かす環境に写す所。container には mount しない） |
| DB | 名前つきの volume `artifact-shelf-data-v1`（中の `/data/pages.db`）。roster を動かす環境の folder は mount しない |

**手順は、artifact-shelf の docs の「[動かす](https://uraitakahito.github.io/artifact-shelf/run.html)」にある**（起こす・確かめる・DB のバックアップを取る・バックアップから戻す・止める・バージョンを上げる）。そこの命令のうち、container と volume に触る物は、頭に `roster infra run artifact-shelf --` を付けて打つ。下は、この repo の側の決まりだけを書く。

### 起こす

```sh
container image pull ghcr.io/uraitakahito/artifact-shelf:<バージョン>
container volume create artifact-shelf-data-v1     # 初めての時だけ
roster infra run artifact-shelf -- container run -d --name artifact-shelf.box \
  -p 127.0.0.1:8801:8080 \
  -p 127.0.0.1:8800:8080 \
  -v artifact-shelf-data-v1:/data \
  -m 200M -c 1 \
  -e ARTIFACT_SHELF_CASTLIST_URL=http://castlist.box:8080 \
  ghcr.io/uraitakahito/artifact-shelf:<バージョン>
```

- `<バージョン>` は `.artifact-shelf-version` の `@` の前（`v2.3.0` など）。pull した image の digest が `@` の後ろと同じかを見る（見方は artifact-shelf の docs の「[起こす](https://uraitakahito.github.io/artifact-shelf/run.html#起こす)」）。
- 新しい環境では、[新しい環境の準備](#新しい環境の準備roster-setup)（`roster setup`）が同じ形で作る。上の `container run` の 1 行を替える時は、`cli/src/commands/setup.ts` の `serviceRuns` も替える（試験 `cli/test/setup.test.ts` が、この 1 行と同じかを当てる）。
- `-p` には必ず `127.0.0.1:` を書く。`-p 8801:8080` と書くと LAN に開く。
- container の名は `artifact-shelf.box`。Apple Container の DNS は、domain `box` の付いた名だけを答えるので、画面のサーバー（lightboard）は、この名で置き場に届く。
- `ARTIFACT_SHELF_CASTLIST_URL` は、置き場が送り手を castlist（[セッションの台帳](#セッションの台帳castlist)）に聞く先。`roster page put`・`roster file put` は、castlist の設定がある project では送り手（session の付随する id）を付けて置き、置き場が受けたその時に castlist に聞いて記録に残す（[メンバーのあいだの決まり](/protocol/#ページの置き場)）。container の中の `127.0.0.1` は container 自身なので、castlist の container `castlist.box` に名でつなぐ（Apple Container の DNS が domain `box` の名を答える）。
- `ARTIFACT_SHELF_CASTLIST_URL` を書いた置き場は、castlist が止まっている・名で届かない間、送り手を付けた置く要求を `503` で断る（何も置かない。`roster page put` は「castlist に送り手を聞けませんでした」と出す）。castlist を起こすのは HUMAN（[セッションの台帳](#セッションの台帳castlist)）。castlist が起きているのに続く時は、置き場から `castlist.box` に届いていない（同じ network に居ない・名が違う）。
- 8801 が使われていたら別の port にし、メンバーが使う URL を環境変数 `ROSTER_PAGES_URL`（[設定](/configuration/)）で合わせる。
- 起こしたら、artifact-shelf の docs の「[確かめる](https://uraitakahito.github.io/artifact-shelf/run.html#確かめる)」をする。試しのページを置いたら、TPM メンバーが `roster page delete <URL> --yes` で消す（[メンバーのあいだの決まり](/protocol/#ページの置き場)）。
- 「確かめる」の後に、lightboard のページの一覧を見る。ページの一覧が 200 で開き、置き場の `/` が 404 を返すこと。出力を結果のページに載せる。

  ```sh
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8803/pages/   # 200
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8801/         # 404
  ```

- 画面を読むだけで見る手順は、[画面のサーバー](#画面のサーバーlightboard)の「確かめる」にある（ページの一覧は `/api/pages` の中身で見る）。browser で一覧を見ることを、HUMAN に頼まない。どちらかが違ったら、違った所を【ask-tpm】で知らせる。

### 止める・host を起こし直した後

- 止めている間、メンバーはページを置けず（番号をサーバーが決めるため）、lightboard のページの一覧は、artifact-shelf に聞けない訳を出す（`/api/pages` が断る）（メンバーは、控えにあるページなら読める）。先に【ask-tpm】を送り、答えを待つ。止めるのは `roster infra run artifact-shelf -- container stop artifact-shelf.box`。DB は volume に残る。
- host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に y 1 つで起こす（[止まった時](#止まった時pc-の再起動の後など)）。メンバーが 1 つだけ起こす時は、`container system start` の後に DevOps Engineer メンバーが `roster infra run artifact-shelf -- container start artifact-shelf.box` を打ち、「確かめる」をする。
- volume（`artifact-shelf-data-v1`）は消さない。消す命令（`container volume delete`・`rm`）と、付けて起こす命令（`-v artifact-shelf-data…`。バックアップから戻す時の書き込みも）は、artifact-shelf の repo の `.claude/roles/config.jsonc` が「TPM に相談」の手続きに入れてある。切り替えの前の volume `pagetray-data-v1` は 2026-12-03 に消した。
- **DB のバックアップ**は、バージョンを上げる前と volume に触る前に取る。置き場は `~/artifact-shelf-backups/`（無ければ 700 で作る）で、file は作る時から 600（`mkdir -p -m 700 ~/artifact-shelf-backups && (umask 077 && curl -fsS -o ~/artifact-shelf-backups/artifact-shelf-$(date +%Y%m%d-%H%M).db http://127.0.0.1:8801/api/backup)`。CLI が入っていれば `(umask 077 && artifact-shelf backup -o ~/artifact-shelf-backups/artifact-shelf-$(date +%Y%m%d-%H%M).db)` でも同じ。2.0.1 までの CLI は umask のままの mode で作るので、umask 077 を付ける。手順は artifact-shelf の docs の「[DB のバックアップを取る](https://uraitakahito.github.io/artifact-shelf/run.html#db-のバックアップを取る)」）。本文は控えの folder にも残るが、置いたメンバーの役割と workspace の ID は DB にだけある。

### 控えから取り込む

DB を失い、写しも無くて、空の volume で起こした時は、控えの folder のページを置き場に入れる。

```sh
roster page import
```

- 控えにあって置き場に無いページと file（`<Key>/files/`）を、同じ番号・file の時刻で入れる。何度打っても同じ結果になる。
- 置いたメンバーはわからないので、役割は依頼書と課題の写しだけ `roster`、ほかは `unknown`、居場所は空で入る（DB のバックアップから戻せば、これらも戻る）。
- 「消したページ」と出た物は、置き場で消した番号（`roster page delete`）。控えにだけ残っていた物で、入れない。
- 「ぶつかった」と出たページは、同じ番号に別の中身が置き場にある。入れていないので、要る物なら `roster page put` で置き直す。
- 「置き場で縮めてあった」と出た file は、置き場が WebP に縮めた物（artifact-shelf 2.3.0 から。置いて 14 日を過ぎた png・jpg を、名のまま縮める）。控えの元の画像と中身が違うのは縮めたからなので、比べずに飛ばす。控えの中身が WebP の物（縮めた後に `roster file path` などで取った物）は、置き場に無ければ「縮めた物」として入れる（`+` の行に `（縮めた物）`）。控えの元の png・jpg を入れた物は、14 日を過ぎていれば置き場がまた縮める。

### バージョンを上げる

artifact-shelf の新しいバージョンが出て、この repo の `.artifact-shelf-version` が上がった時（上げ方は [開発](/development/#artifact-shelfページの置き場と-message-recordsメッセージの記録とのつなぎ)の「artifact-shelf・message-records を上げる時」）。

1. artifact-shelf の `CHANGELOG.md` で、API のバージョンが変わるか・移行の SQL が足されるかを見る。
2. 【ask-tpm】で止める時を決める。
3. artifact-shelf の docs の「[バージョンを上げる](https://uraitakahito.github.io/artifact-shelf/run.html#バージョンを上げる)」のとおりに、DB のバックアップを取り、container を作り直して、確かめる（volume はそのまま付く）。確かめた後に、上の「起こす」のとおり lightboard のページの一覧を見る。
4. `roster page`・`roster file` などが「置き場が、この roster の呼ぶ操作を持たない」と言って止まる時は、置き場が `.artifact-shelf-version` より古いバージョンで動いている。`.artifact-shelf-version` のバージョンで起こし直す。

pagetray の 0.8.x から 1.0.0 へは、API と移行の SQL が全て替わり volume も替わったので、この手順でなく、pagetray の docs の「release を出す」の「切り替え」でした（その節は message-records 5.0.0 の docs から外した）（済み。切り替えの前の volume は 2026-11-26 に消したので、1.0.0 より前には戻せない）。pagetray 2.x から artifact-shelf と pagetray 3.0.0 へ分けたのも、この手順でなく、AI-59 の切り替えでした（済み）。

### 秘密を上げてしまった時

メンバーが token などの写った file を上げてしまったら、TPM メンバーが `roster file delete <URL> --yes` で消す（[メンバーのあいだの決まり](/protocol/#ページの置き場)）。置き場の DB からは消えるが、**前に取った DB のバックアップ（`~/artifact-shelf-backups/` の物・2026-12 より前に home の直下に取った `~/artifact-shelf-*.db`・切り替えの前の `~/pagetray-*.db`）には残る**（切り替えの前の volume `pagetray-data-v1` は 2026-12-03 に消した）。消した後に新しくバックアップを取り、古いバックアップを消す。その token は、漏れた物として取り消す（作り直す）。

### ほかの project で使う

置き場・台帳・NATS などの共有の物は roster を動かす環境に 1 つで、どの project のメンバーも同じ物を使う（lightboard のページの一覧では project で絞れる）。ほかの project で TPM メンバーを起こすとき（組織の形では、班の folder を足すときと組織の folder）は、その project の `.claude/roles/config.jsonc` に、共有の物の宣言（`infra`）と台帳の宛先（`castlist`）が要る（無いと、その project のメンバーは共有の物を止める命令を断りなく打てる。[設定](/configuration/#環境の手続き)）。共有の物は次の 10 名（`cli/src/shared-config.ts` の `SHARED_INFRA`）。

`castlist`・`castlist-upgrade`・`castlist-migrate`・`nats`・`artifact-shelf`・`pagetray`・`lightboard`・`builder`・`review`・`container-system`

ほかに、写す元に在れば写す名が 9 個ある（`OPTIONAL_SHARED_INFRA`。local-13 の段 5 から、写す元の folder 自身の設定（と組織の守り）に在る物だけで、無くても写す元を探すのを止めない。2026-12-25 t-sgnw。`four-keys-view` は 2026-12-26 AI-114、`token-usage-view` は 2026-12-26 AI-118、`local-issues` は 2026-12-26 AI-119、`local-issues-view` は 2026-12-26 AI-121。`openmetadata` は、用語集の道具を glossary-server に替えて止めたので 2027-01 に外した）。写す元に無い名は、`roster start --verbose` が出す。

`heptascope`・`actions-stopwatch`・`four-keys`・`authzdesk`・`stopwatch-view`・`four-keys-view`・`token-usage-view`・`local-issues`・`local-issues-view`

**持ち主**（t-sgnw）: 写す時、手続きが「TPM メンバーに相談」「HUMAN の承認」の名には、写す元の宣言の `owner`（持ち主の project。共有の環境なら engineering）を写す（写す元の宣言に `owner` が無ければ書かない。手続きは写す元の物で見るので、写す先が「HUMAN だけ」に厳しくした名にも持ち主を書く。2026-12-25 t-sgnw の plan-13）。持ち主でない project の DevOps Engineer メンバーがその環境に手を打つと、guard が断る（t-sgnw の段 3 から。前の段 1 は断らずに `owner-guard.jsonl` に書くだけだった。[設定](/configuration/#環境の持ち主)）。写しの持ち主が写す元と違えば、`roster start` は古い名として警告し、`w` で写す元の宣言の持ち主に書き替える。

- **`roster start` で写す**: 宣言が足りない・古い project で `roster start` を打つと、警告の下に「w で書く物」が出る。`w` と Enter で、写す元（roster の repo の上の、台帳の宛先と 10 名の宣言を持つ folder）の宣言を project の folder の設定（組織の形では、見つけた組織の folder の設定。班の folder の設定には書かない。班は組織の守りを重ねて読むので、写さなくても守られる。[設定](/configuration/#組織の守り)）に書いてから起こす（[設定](/configuration/#環境の手続き)）。写すのは守り（`guard` と `match`）だけで、起こし方（`start`・`healthz`・`version`）は写さない。写した宣言は守りであると同時に、その project から共有の物の手続き（`roster infra run`・`roster castlist upgrade`）を使えるようにもする（手で写した時と同じ。承認はその project の物）。
- **手で写す**: 写す元が見つからない・読めない時は、写す元の folder で `roster infra list` を打ち、上の 10 名（と在れば写す名）の `guard` と `match` を写し、その 2 つの手続きの名には `owner` も書く。設定の `folders` に共有の物の repo の folder を書いても、その `infra` の宣言は読まない（local-13 の段 5。[設定](/configuration/#直下の-folder-の設定)）。組織の形の班なら、組織の守りが覆う。
- 共有の物を足した時は、`SHARED_INFRA` にも足す（`roster setup` が作る物は、試験が照らす。作らない物の足し忘れは、`roster start --verbose` が「一覧に無い名」として挙げる）。roster の repo の設定に無い名は、守りの宣言を `cli/shared-infra.jsonc` にも写す（`roster setup` が組織の設定に無い名を書く元。どの名も、roster の repo の設定と `cli/shared-infra.jsonc` のどちらか一方だけに書く。試験が照らす。local-13）。元の repo の宣言を替えた時も、ここを直す。

## メッセージの記録（message-records）

メンバーが送ったメッセージの記録を持つ、roster と同じ host の中だけのサーバー（別の repo の [message-records](https://github.com/uraitakahito/message-records)。4.x までの名は pagetray で、5.0.0 から名を替えた（AI-110）。3.0.0 から、メッセージの記録だけを持つ。AI-59）。`roster` は、メッセージを送るたびに、送った記録を `PutMessage` で置く（[メンバーのあいだの決まり](/protocol/#ページの置き場)の「送った記録の写し」）。メッセージの記録の画面と課題の一覧は lightboard にある（[画面のサーバー](#画面のサーバーlightboard)）。`127.0.0.1` だけで待ち受ける。起こす・止める・直すのは DevOps Engineer メンバーで、命令は `roster infra run pagetray -- <命令>` で打つ（この repo と message-records の repo の `.claude/roles/config.jsonc` が、環境 `pagetray` を「TPM に相談」の手続きで宣言している。環境の名は、前の名の container と CLI を片付けるまで pagetray のまま）。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/message-records:<バージョン>`。バージョンと digest は、この repo の `.message-records-version`（`v<バージョン>@<digest>`）。前の image `ghcr.io/uraitakahito/pagetray` は消さない（前のバージョンへ戻す道） |
| container | `message-records.box`（同じ network の lightboard が、この名で届く。`127.0.0.1:8806` → 中の 8080。メモリは Apple Container の下限の 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8806`。roster が送る先は `ROSTER_MESSAGES_URL`（無ければ `http://127.0.0.1:8806`。[設定](/configuration/)）。ページの置き場の `ROSTER_PAGES_URL` には倣わない |
| DB | 名前つきの volume `message-records-data-v1`（中の `/data/message-records.db`）。4.x の `pagetray-data-v2`（中の `/data/pages.db`）は、入れ替えの後も消さずに残す（戻す道）。AI-59 の切り替えの前の `pagetray-data-v1` は 2026-12-03 に消した |

**手順は、message-records の docs の「[動かす](https://uraitakahito.github.io/message-records/run.html)」にある**。そこの命令のうち、container と volume に触る物は、頭に `roster infra run pagetray --` を付けて打つ。

### 起こす

```sh
container image pull ghcr.io/uraitakahito/message-records:<バージョン>
container volume create message-records-data-v1     # 初めての時だけ
roster infra run pagetray -- container run -d --name message-records.box \
  -p 127.0.0.1:8806:8080 \
  -v message-records-data-v1:/data \
  -m 200M -c 1 \
  -e MESSAGE_RECORDS_CASTLIST_URL=http://castlist.box:8080 \
  ghcr.io/uraitakahito/message-records:<バージョン>
```

- `<バージョン>` は `.message-records-version` の `@` の前（`v5.0.0` など）。pull した image の digest が `@` の後ろと同じかを見る。
- 新しい環境では、`roster setup` が同じ形で作る。上の 1 行を替える時は、`cli/src/commands/setup.ts` の `serviceRuns` も替える（試験 `cli/test/setup.test.ts` が当てる）。
- `MESSAGE_RECORDS_CASTLIST_URL` は、送り手を castlist に聞く先（ページの置き場の `ARTIFACT_SHELF_CASTLIST_URL` と同じ形）。5.0.0 は前の名の環境変数（`PAGETRAY_*`）が付いていると起きずに止まる。
- 起こしたら、message-records の docs の「[確かめる](https://uraitakahito.github.io/message-records/run.html#確かめる)」をし、lightboard のメッセージの記録（`http://127.0.0.1:8803/messages`）が開き、`/api/messages` が中身を返すことを見る。

### 止まっている時・写し・バージョンを上げる

- 止まっている間も、メンバーはメッセージを送れる（送る命令は、記録を写せなくても止まらない）。写せなかった事は、状態の folder の `message-record-failures.jsonl` に 1 行残る（AI-110 までの名は `message-records.jsonl`）。残った行は、TPM メンバーの側の片付け（名乗る時と、送る命令の時に 1 時間に 1 度）が、手元の記録（送った記録・渡した記録・届かずに終わった記録）から作り直して打ち直すので、戻った後に記録が埋まり、届いた印も付く（t-w6aq。前は打ち直さず、届いた印の写しが落ちた物が「まだ届いていない」のまま残った）。lightboard のメッセージの記録と課題の一覧は、message-records に聞けない訳を出す。止めるのは `roster infra run pagetray -- container stop message-records.box`。
- host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に y 1 つで起こす（[止まった時](#止まった時pc-の再起動の後など)）。メンバーが 1 つだけ起こす時は、DevOps Engineer メンバーが `roster infra run pagetray -- container start message-records.box` を打つ。
- volume（`message-records-data-v1`）は消さない。**DB の写し**は、バージョンを上げる前と volume に触る前に取る。置き場は `~/message-records-backups/`（無ければ 700 で作る）で、file は作る時から 600（`mkdir -p -m 700 ~/message-records-backups && (umask 077 && curl -fsS -o ~/message-records-backups/message-records-$(date +%Y%m%d-%H%M).db http://127.0.0.1:8806/api/backup)`。手順は message-records の docs の「[DB の写しを取る](https://uraitakahito.github.io/message-records/run.html#db-の写しを取る)」）。前の名の写しの置き場 `~/pagetray-backups/` は消さない。
- バージョンを上げるのは、この repo の `.message-records-version` が上がった時。message-records の docs の「[バージョンを上げる](https://uraitakahito.github.io/message-records/run.html#バージョンを上げる)」のとおりにする（止める時は、先に【ask-tpm】）。

### pagetray.box から入れ替える（AI-110。1 度だけ）

4.x の `pagetray.box`（volume `pagetray-data-v2`）で動いている環境を、5.0.0 の `message-records.box` に入れ替える手順。DB を新しい volume に写すので、`roster setup --check` の「バージョンを上げる手順」の作り直しの 1 行では上げない（`roster setup --check` も、この節を指す）。前の container と volume は消さず、戻す道に残す（消すのは前の container だけで、1 日ほど動きを見た後の片付け）。この環境では 2026-12-25 に入れ替え、同じ日の片付けで前の container `pagetray.box` を消した（volume `pagetray-data-v2` と前の image は残す。guard の宣言からも `pagetray.box` を外したので、`roster infra run pagetray --` で打つ時も宣言では止まらない）。止まるのは 3 から 5 の間で、前の 2 回から十数秒と見る（その間に送ったメッセージは届くが、記録の写しが残らない）。message-records の docs の「[5.0.0 に上げる](https://uraitakahito.github.io/message-records/run.html#500-に上げるpagetray-から改名したバージョン)」を、この環境の名と値で 1 行ずつにした物。

image のバージョンと digest は、この repo の `.message-records-version` の物（下の `<バージョン>` は `v<バージョン>@sha256:<digest>`）。image に latest の tag は無い（バージョンの tag だけ）。`roster setup --check` の「バージョンを上げる手順」は、バージョンの file のバージョンと、越える戻せない移行（5.1.0 の 0007）も出す。

打つのは DevOps Engineer メンバーで、時刻は TPM メンバーが決める（動いているメンバーの少ない時）。roster がまだ起きない機械（初めて起こす機械で、前の名のせいで `roster setup` が lightboard を作れない時）では、下の「[roster がまだ起きない機械で HUMAN が打つ時](#roster-がまだ起きない機械で-human-が打つ時local-27)」。先に見ること:

- lightboard（8803）が、新しい鍵 `LIGHTBOARD_MESSAGE_RECORDS_URL` を読むバージョンで動いている（`curl -s http://127.0.0.1:8803/healthz` の `version` が、この repo の `.lightboard-version` のバージョン）。
- この repo の切り替えの PR（`.message-records-version` を足した物）が、レビューを通り CI が通って、merge を待っている（merge は 7 の直後。setup の確かめが新しい名を見るため）。
- four-keys に image の名 `uraitakahito/message-records` が足してある（無いと、5 の起こしを four-keys が断る）。

1. 取って、digest を照らす:

   ```sh
   roster image digest ghcr.io/uraitakahito/message-records:<バージョン>
   container image pull ghcr.io/uraitakahito/message-records:<バージョン>
   container image pull docker.io/library/rust:1.100.0-alpine
   ```

2. 動いている間に写しを取り、件数を控える（戻すための控え）:

   ```sh
   mkdir -p -m 700 ~/pagetray-backups
   B=~/pagetray-backups/pagetray-$(date +%Y%m%d-%H%M)-before-rename.db
   (umask 077 && curl -fsS -o "$B" http://127.0.0.1:8806/api/backup) && sqlite3 "$B" 'select count(*) from messages'
   ```

3. 前の container を止める（消さない。ここから止まり始める。時刻を控える）:

   ```sh
   date -u +%Y-%m-%dT%H:%M:%SZ
   roster infra run pagetray -- container stop pagetray.box
   ```

4. 新しい volume を作り、前の volume を読むだけ（`:ro`）で付けて、DB と、在れば `-wal`・`-shm` も、同じ名替えで写す（`-wal` を置き去りにすると、その中の書き込みが新しい DB から外れる）:

   ```sh
   roster infra run pagetray -- container volume create message-records-data-v1
   roster infra run pagetray -- container run --rm -v pagetray-data-v2:/old:ro -v message-records-data-v1:/new docker.io/library/rust:1.100.0-alpine sh -c 'for s in "" -wal -shm; do [ ! -e "/old/pages.db$s" ] || cp "/old/pages.db$s" "/new/message-records.db$s"; done; ls -l /new'
   ```

5. 新しい container を起こし、答えるまで待つ（答えたら止まりが終わる。時刻を控える）:

   ```sh
   roster infra run pagetray -- container run -d --name message-records.box -p 127.0.0.1:8806:8080 -v message-records-data-v1:/data -m 200M -c 1 -e MESSAGE_RECORDS_CASTLIST_URL=http://castlist.box:8080 ghcr.io/uraitakahito/message-records:<バージョン>
   until curl -fsS http://127.0.0.1:8806/healthz; do sleep 0.5; done; echo; date -u +%Y-%m-%dT%H:%M:%SZ
   ```

   `/healthz` の `version` が、`.message-records-version` のバージョンであること（この環境で 2026-12-25 に入れ替えた時は `5.0.0`）。`roster infra run` の出力に `roster: four-keys` の行（four-keys が起こしを受けなかった・溜めた）が無いこと。

6. 写しをもう 1 つ取り、件数が 2 の控え以上かを見る（2 は動いている間に取ったので、2 と 3 の間に置かれた記録の分だけ多くなりうる。少なければ WAL を写し漏らしている。下の「戻す」）:

   ```sh
   mkdir -p -m 700 ~/message-records-backups
   B=~/message-records-backups/message-records-$(date +%Y%m%d-%H%M)-after-rename.db
   (umask 077 && curl -fsS -o "$B" http://127.0.0.1:8806/api/backup) && sqlite3 "$B" 'select count(*) from messages'
   ```

7. lightboard を新しい鍵で作り直す。先に `container inspect lightboard` で今の `-e` を見て、[画面のサーバー](#画面のサーバーlightboard)の「起こす」の 1 行と値の違う物は、今の値にする。替えるのは鍵 1 つだけ（`LIGHTBOARD_PAGETRAY_URL=http://pagetray.box:8080` を `LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080` に）:

   ```sh
   roster infra run lightboard -- container stop lightboard
   roster infra run lightboard -- container rm lightboard
   ```

   続けて、画面のサーバーの「起こす」の 1 行を打ち、`curl -s http://127.0.0.1:8803/api/home` の `message-records` が `up` であることを見る。

8. DevOps Engineer メンバーが済みを知らせ、切り替えの PR のメンバーが、すぐ merge して、この repo の本体の checkout を `git pull --ff-only` する。その後に `roster setup --check` が通ること（段 6 が `message-records.box` を「在る」と読む）。
9. 確かめる: 新しく送ったメッセージが lightboard の `http://127.0.0.1:8803/messages` に出る。止まった長さ（3 と 5 の時刻の差）と、抜けた記録（project ごとの状態の folder の、前の名 `message-records.jsonl` と新しい名 `message-record-failures.jsonl` の、3 から 8 の間の行。merge の前は前の名に書かれる）を書き留める。

10. この環境の CLI を入れ替える: `message-records` の release の macOS arm64 用の binary を `~/.local/bin/message-records` に入れ（release の `.sha256` で照らす）、前の `~/.local/bin/pagetray` と、その補完を外す（呼ぶ物が無いのを見てから）。roster の guard は、前の名 `pagetray` の CLI の消す命令を止めない（AI-110 の片付けで外した）。4.x の CLI の `api` は、どの method でも `--url` の先へ送るので、残すと置き場（artifact-shelf）のページを消す要求も打てる。

**戻す**（5 から後で駄目な時）: `roster infra run pagetray -- container stop message-records.box` で止め、前の volume のまま前の container を起こす（下の 2 行目）。前の volume は 3 で止めた時のままで、5 の後に新しい DB に入った記録は前の volume に無い。

入れたバージョンが 5.1.0 以上（バージョンの file の今のバージョン）なら、写し戻さない。5.1.0 は起きる時に戻せない移行 0007 を当てるので、写し戻した DB は前の image（4.x）で開けない（message-records の CHANGELOG）。写し戻してよいのは、5.0.x で入れ替えて、前のバージョンが 4.2.x の時だけ（5.0.0 は移行を足していない。この環境は 2026-12-25 に 5.0.0 で入れ替え、前のバージョンは 4.2.0）。その時だけ、前の volume に残った `-wal`・`-shm` を先に消してから逆向きに写す（1 行目。残すと、写した DB と合わない WAL を SQLite が当て、DB を壊しうる）:

```sh
roster infra run pagetray -- container run --rm -v message-records-data-v1:/new:ro -v pagetray-data-v2:/old docker.io/library/rust:1.100.0-alpine sh -c 'rm -f /old/pages.db-wal /old/pages.db-shm && for s in "" -wal -shm; do [ ! -e "/new/message-records.db$s" ] || cp "/new/message-records.db$s" "/old/pages.db$s"; done; ls -l /old'
roster infra run pagetray -- container start pagetray.box
```

前の container を片付けで消した後は、2 行目の代わりに、前のバージョン（4.2.0）の docs の「動かす」の起こす 1 行で、前の volume `pagetray-data-v2` から `pagetray.box` を作り直す。

続けて、lightboard を、7 と同じ形で鍵だけを前の鍵（`LIGHTBOARD_PAGETRAY_URL=http://pagetray.box:8080`）に戻して作り直し、切り替えの PR を merge していたら revert する。前の鍵を読むのは lightboard 1.11.0 までなので（1.12.0 から読まず、新しい鍵が無ければ起きない）、その時は image も 1.11.0 にする。

project の境（どの記録が project ごとに分かれ、どれを越えて読めるか。AI-61）:

- project は、名簿の行の班（`team`。行が無ければ `$ROSTER_PROJECT`、それも無ければ組織か打った folder）で決まる。状態の folder（`~/.local/state/roster/org-<組織の project の path の、英数字と . _ - の外の字を - に替えた名>`。組織が無ければ打った project の path）は組織に 1 つで、班の TPM メンバーとそのメンバーも同じ folder を使う。メンバーには、行の班の project と組織の状態の folder が渡る（`$ROSTER_STATE`）。
- ページの project 名（置き場の `/<project 名>/<Key>/…` と、lightboard の絞り）は、状態の folder の名で決まる（`$ROSTER_STATE` を替えると、ページの project 名も替わる）。
- `roster page list`・`roster file list` は、既定で自分の project の物だけを出し、`--all-projects` で全てを出す。`roster page path`・`roster file path` は project を確かめず、ほかの project のページ・file の URL でも控えに取って返す。
- `roster assign --cwd <folder>` で別の project の folder にメンバーを起こしても、ページ・台帳・記録・メッセージは、全て組織の状態の folder に入る（状態の folder は組織に 1 つ。1 班の形では、起こした TPM メンバーの project）。`--cwd` の folder の設定から効くのは、メンバーの既定（model・effort・permissionMode。[設定](/configuration/#直下の-folder-の設定)）だけで、課題管理・castlist・infra は起こした側の設定のまま。その project だけの記録に残したいなら、組織の外の project（探す範囲に組織が無い folder）で、1 班の形として TPM メンバーを起こし（`roster start <folder>`）、そこから振る。
- guard は、役割の有るメンバーで `ROSTER_ROLE`・`ROSTER_KEY` を替える打ち方（命令の前の `ROSTER_ROLE=`・`export`・`unset`・`env -u`・`env -i`）だけを止める。`ROSTER_PROJECT`・`ROSTER_STATE` の替えは止めないので、頭に付ければ、ほかの project の名簿や記録も読み書きできてしまう。メンバーは、ほかの project の物を読む時も `--all-projects` と `page path` を使い、これらの変数を替えない。

#### roster がまだ起きない機械で HUMAN が打つ時（local-27）

初めて起こす機械で、message-records が前の名 `pagetray.box` で動いていると、`roster setup` は段 7（lightboard）を作れずに止まる（lightboard は `message-records.box` の名でつなぐ）。roster が起きないので、DevOps Engineer メンバーに頼む道が無い。`roster infra run` は打った者の役を見て判じ（`cli/src/guard.ts` の `judgeEnv`）、役の無い HUMAN の terminal を断る。guard は Claude Code のメンバーの命令だけに効き、HUMAN が自分で開いた terminal の素の命令には効かないので、この時は HUMAN が素の命令で打つ（2026-12-31 に、初めて起こす機械で setup が止まった。Director の解説 finding-3〜5）。

- 打つ行は、`roster setup --check`（か `roster setup`）の「バージョンを上げる手順」の message-records の項に出る。実行する人が HUMAN になり、行の頭に `roster infra run` が付かず、`.message-records-version` のバージョンと digest まで入った短い行（出力の字下げ込みで、どれも 72 字より短い。出力を写してメールで送っても折り返されない）が 1〜6 の順に出る。頁の上の 1〜6 の行は写さない（`<バージョン>` の読み替えが要り、行が長い）。
- 打つ所は Claude Code の外の terminal で、project の folder（`roster start` を打つ folder。ふつうは roster の clone の親）。PATH に `roster` が無い時は、[はじめるの「初期化」](/getting-started/#初期化)の 1 行を打つか、`realpath "$(command -v roster)"` で出た `…/cli/bin/roster` の絶対の道で打つ（例 `roster/cli/bin/roster setup --check`）。
- 短い行は、名・volume・image を短い名（`IMG`・`N`・`P`・`V` など）に入れて渡す。digest は `IMG=` の 3 行に分けて足す（`echo "$IMG"` の字が 1 行で、途中で切れていないかを見てから進む）。4 の写す script も `C=` の行に分けて足し、`sh -c "$C"` で渡す。行の終わりの `\` での続けは使わない（メールで後ろに空白が付くと崩れる）。名を変数で渡すので、メンバーの道（`roster infra run`）では guard が止める。HUMAN の terminal だけで打つ形。
- 起こす 1 行の `-e` は、setup が作る 1 行と同じ（`MESSAGE_RECORDS_CASTLIST_URL` だけ）。`MESSAGE_RECORDS_DB`・`MESSAGE_RECORDS_LISTEN` は image の既定と同じなので渡さない。
- 先に見ること（上の 3 つ）は要らない（lightboard はまだ無い。切り替えの PR は merge 済み。素の手は four-keys に送られないので、four-keys の断りも無い）。
- **記録**: HUMAN の素の手は、打った記録（`infra.jsonl`）に残らず、four-keys にも送られない（`roster four-keys backfill` も `infra.jsonl` から送るので拾わない）。短い行の 3（止める前）と 5（起こした後）に `date -u` の行があるので、出た時刻を控え、roster が起きた後に TPM メンバーに伝える。
- 戻すのは、出た行の終わりの「戻す」（前の volume へ写し戻さず、前の container を起こす。上の「戻す」と同じ訳）。
- 済んだら `roster setup` を打ち直す。lightboard が作られて通れば、`roster start` で起こす。castlist のバージョンを上げる作業などほかの「バージョンを上げる手順」は、実行する人が今のまま出る（DevOps Engineer メンバーの物は「roster が起きた後に頼む」と添えて出る）ので、roster が起きた後に TPM メンバーから頼む。

## ローカルの課題（local-issues）

ローカルの課題（`local-N`）を持つ、roster と同じ host の中だけのサーバー（別の repo の [local-issues](https://github.com/uraitakahito/local-issues)）。`roster key`・`roster task` と、外へ出す字の当て（`roster push` など）が読む（[ローカルの課題](/local-issues/)）。無いと、`roster key` で Key を作れず、外へ出す命令も止まる。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/local-issues:<バージョン>`。バージョンと digest は、この repo の `.local-issues-version`（`v<バージョン>@<digest>`）。image に latest の tag は無い |
| container | `local-issues.box`（`127.0.0.1:8811` → 中の 8080。メモリは 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8811`。roster が読む先は `ROSTER_LOCAL_ISSUES_URL`（無ければ `http://127.0.0.1:8811`） |
| DB | 名前つきの volume `local-issues-data-v1`（中の `/data/local-issues.db`） |

**手順は、local-issues の docs の「[動かす](https://uraitakahito.github.io/local-issues/run.html)」にある**。そこの命令のうち、container と volume に触る物は、頭に `roster infra run local-issues --` を付けて打つ。

### 起こす

```sh
container image pull ghcr.io/uraitakahito/local-issues:<バージョン>
container volume create local-issues-data-v1     # 初めての時だけ
roster infra run local-issues -- container run -d --name local-issues.box \
  -p 127.0.0.1:8811:8080 \
  -v local-issues-data-v1:/data \
  -m 200M -c 1 \
  ghcr.io/uraitakahito/local-issues:<バージョン>
```

- `<バージョン>` は `.local-issues-version` の `@` の前（`v0.3.0` など）。pull した image の digest が `@` の後ろと同じかを見る。
- 新しい環境では、`roster setup` が段 8 で同じ形で作る（local-27）。上の 1 行を替える時は、`cli/src/commands/setup.ts` の `serviceRuns` も替える（試験 `cli/test/setup.test.ts` が当てる）。
- 段 8 は段 7 の後ろなので、段 7 までのどれかが「止まる」間は作らない（前の名 `pagetray.box` のせいで lightboard を作れない初めての機械など）。その止まりを直してから `roster setup` を打ち直すと作る（[roster がまだ起きない機械で HUMAN が打つ時](#roster-がまだ起きない機械で-human-が打つ時local-27)の終わりの打ち直し）。
- **`-e LOCAL_ISSUES_ALLOWED_OWNERS` は付けない**（local-issues の docs の 1 行は付ける）。この値は、出してよい owner の一覧の行がまだ無い時に初めの値として入る。一覧が空のままにしたい project（ローカルの課題の字をどの repo にも出さない）で付けると、その名が照らさずに出す owner になり、HUMAN の `roster task allow-owners` を通らずに守りが外れる（別の機械で見つかった）。一覧は、HUMAN が Claude Code の外の terminal で `roster task allow-owners <owner>` を打って入れる。setup が作った時も、終わりの文がそう言う。
- 組織の設定の `local-issues` の宣言に運びの欄（`start`・`healthz`・`version`）があっても、段 9 は見ない（名を段 8 が見るので、段 9 の行も段 10 の確かめも出さない）。宣言は消さずに残してよい。バージョンは、宣言の `version`（GitHub の tag と比べる注）でなく、この repo の `.local-issues-version` で見る。
- 起こしたら、local-issues の docs の「確かめる」をし、`roster task list` が答えることを見る。

### 止まっている時・写し・バージョンを上げる

- host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に起こす（[止まった時](#止まった時pc-の再起動の後など)）。メンバーが 1 つだけ起こす時は、DevOps Engineer メンバーが `roster infra run local-issues -- container start local-issues.box` を打つ。
- バージョンを上げるのは、この repo の `.local-issues-version` が上がった時。`roster setup --check` の「バージョンを上げる手順」に、写し・作り直しの 1 行（今の container から写す。`-e LOCAL_ISSUES_ALLOWED_OWNERS` は写さない）・確かめが出る。写しと戻すは、local-issues の docs の「控えを取る」「控えから戻す」。0.3.0 は起きる時に戻せない移行 0002 を当てる（0.2.1 までのバージョンで同じ volume を開けない）。

## 画面のサーバー（lightboard）

castlist（セッションの台帳）と artifact-shelf（ページの置き場）と message-records（メッセージの記録）などの記録を、1 つの画面にまとめるサーバー（別の repo の [lightboard](https://github.com/uraitakahito/lightboard)。Rust・WebAssembly・egui。callboard の作り直しで、web-capture の t-dex3 が作った。t-5f7p で 2026-12-24 に callboard（deprecated）から入れ替え、この repo の一覧と `.callboard-version` から callboard を外した。callboard の container・手元の image・守りの宣言は、t-5f7p の片付けの順で消す（宣言が効くうちに `roster infra run callboard --` で container を消し、その後に project の folder の設定の `folders` から callboard を外す。先に外すと `roster infra run callboard` が断る））。castlist・artifact-shelf・message-records・actions-stopwatch の記録を API で読み、画面に渡す（上流は lightboard 1.17.0 から 4 つ。1.16.1 までは four-keys も読んでいた。Four Keys の画面は 1.17.0 で別の repo の four-keys-view に移した。AI-114）。data は持たない（DB も volume も無い）。画面の URL の port（8803）と path は callboard から引き継いだので、前の URL も link もそのまま開く（時系列の画面（前の名は相関図）の前の URL `/graph/network`・`/actors` などは開かない。HUMAN の決め。t-u35f）。Apple Container（`container` CLI）で動かし、`127.0.0.1` だけで待ち受ける。起こす・止める・バージョンを上げるのは DevOps Engineer メンバーで、命令は `roster infra run lightboard -- <命令>` で打つ（lightboard の repo の `.claude/roles/config.jsonc` が、環境 `lightboard` を「TPM に相談」の手続きで宣言している。手元の本体は `../web-capture/lightboard` で、project の folder の設定の `folders` が名指す。[設定](/configuration/#直下の-folder-の設定)の「直下の folder の設定」）。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/lightboard:<バージョン>`。バージョンと digest は、この repo の `.lightboard-version`（`v<バージョン>@<digest>`） |
| container | `lightboard`（`127.0.0.1:8803` → 中の 8080。メモリは Apple Container の下限の 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8803/`（入口。上流ごとに、つながっているか）。画面の path は、時系列のほかは callboard と同じ: 時系列（`/timeline`。`?session=<id>` でセッションのパネル）・メッセージの記録（`/messages`）・課題の一覧と課題の筋（`/messages/tasks`・`/messages/tasks/<Key>`）・ページの一覧（`/pages/`）。前の使用量の画面の URL（`/usage/`・`/usage` と、その下の道）は、lightboard 1.20.0 から画面を返さず、`LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL` の頭の `/`（ここでは token-usage-view の `http://127.0.0.1:8822/`）へ、引数を付けずに 308 で送る（設定が無ければ 404。AI-118）。前の Four Keys の画面の URL（`/four-keys/`・`/four-keys`）は、lightboard 1.17.0 から画面を返さず、`LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL` の頭の `/`（ここでは four-keys-view の `http://127.0.0.1:8821/`）へ、引数を字のまま付けて 308 で送る（設定が無ければ 404）。現況（`/board`）と設定（`/settings/sound`・`/settings/look`・`/settings/board`・`/settings/saved`・`/settings/about`。上の帯の右の端の歯車で開く。音・言葉と見た目・現況・覚えている物・この画面について。`/settings` は音の画面へ送る。lightboard 1.7.0 から、後ろの 3 つは 1.10.0 から）は callboard に無かった画面。どの path にも同じ 1 枚（WebAssembly の画面）を返し、画面が API（`/api/home`・`/api/tasks`・`/api/messages`・`/api/pages`・`/api/network/…`・新着の知らせ `/api/events`）を読む。`/healthz` は生きているかとバージョンを返す（上流には聞かない）。ページの本文と file の中身は、artifact-shelf（8801）が持ち、browser が artifact-shelf から直に読む |
| 聞く先 | `LIGHTBOARD_CASTLIST_URL=http://castlist.box:8080`・`LIGHTBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080`・`LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080`（この 3 つは必ず要る。メッセージの記録の鍵は新しい名の物だけを読み、無ければ起きない（lightboard 1.12.0 から。t-pdu8））・`LIGHTBOARD_ACTIONS_STOPWATCH_URL=http://actions-stopwatch.box:8809`（**任意**で、この環境では書く。書かなければ、時系列の画面の CI の帯が出ないだけ）。`LIGHTBOARD_FOUR_KEYS_URL` は lightboard 1.17.0 から読まない（渡しても害は無いが、`roster setup` は渡さず、バージョンを上げる 1 行も今の container から写さない。AI-114）。名と中身は callboard の `CALLBOARD_…` と揃えてある。組織の段の上に立つ project は `LIGHTBOARD_DIRECTOR_PROJECT=engineering`（**任意**。lightboard 1.13.0 から。Director の project の folder の名。lightboard 1.14.0 からは、役 `director` の行が在れば書かなくても組織を描き、この値は役 `tpm` のまま上に立つ前のバージョンの行のためだけに読む。t-rjfm）。全て container の名でつなぐ（Apple Container の DNS は、domain `box` の付いた名だけを答える。container の中の `127.0.0.1` は container 自身なので、host の port には届かない） |
| 返事の先を付け始めた時刻 | `LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z`（起こす時に、聞く先と一緒に渡す）。roster が、命令で引ける返事（依頼書・片付け・レビュー・確認への返事と、問いが 1 つの時の【notify】）に返事の先（`replyTo`）を付けるようになった時刻（#295・#297・#298 のうち最後の #298 を、この環境の本体の checkout に入れた時刻。その後も、頼みが記録に無い時・問いが 2 つ以上で名指さなかった時などは、返事の先が付かない）。課題の一覧（`/messages/tasks`）と課題の筋（`/messages/tasks/<Key>`）が、それより前に送った頼みを、返事が無くても返事待ちにしない。渡さなくても起きるが、前の頼みが全て返事待ちに見える。ほかの環境で動かす時は、その環境で roster を #298 より新しくした時刻にする（callboard の `CALLBOARD_EXCHANGES_SINCE` と同じ値・同じ訳） |
| link の頭 | `LIGHTBOARD_ARTIFACT_SHELF_LINK_URL`・`LIGHTBOARD_HEPTASCOPE_LINK_URL`・`LIGHTBOARD_AUTHZDESK_LINK_URL`。既定（`http://127.0.0.1:8801`・`8804`・`8805`）のままでよいので渡さない（heptascope・authzdesk の link は、入れていない環境でもいつも上の帯に出る）。`LIGHTBOARD_STOPWATCH_VIEW_LINK_URL=http://127.0.0.1:8820`（上の帯から stopwatch-view を開く頭。lightboard 1.10.0 から）と `LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821`（上の帯から four-keys-view を開く頭。lightboard 1.16.1 から）と `LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822`（上の帯と時系列の画面のセッションのパネルから token-usage-view を開く頭。lightboard 1.19.0 から）と `LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823`（上の帯から local-issues-view を開く頭。lightboard 1.24.0 から。AI-121）・`LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824`（上の帯から machine-metrics-view を開く頭。lightboard 1.31.1 から。t-ga44）・`LIGHTBOARD_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825`（上の帯から resource-scheduler-view を開く頭。lightboard 1.38.0 から。AI-138）・`LIGHTBOARD_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826`（上の帯から glossary-view を開く頭。lightboard 1.40.0 から。GLOSSARY-3）は lightboard が既定を持たず、渡さないと link が出ないので、ほかの link に揃えていつも渡す（`cli/src/commands/setup.ts` の `STOPWATCH_VIEW_LINK`・`FOUR_KEYS_VIEW_LINK`・`TOKEN_USAGE_VIEW_LINK`・`LOCAL_ISSUES_VIEW_LINK`・`MACHINE_METRICS_VIEW_LINK`・`RESOURCE_SCHEDULER_VIEW_LINK`・`GLOSSARY_VIEW_LINK`） |
| 待ち受け | `LIGHTBOARD_LISTEN`（container の中。既定は `0.0.0.0:8080`。ふだんは渡さない） |
| data | 無い。止めても、消しても、起こし直せば元のまま |

設定の名・中身・既定は、lightboard の [`crates/server/src/config.rs`](https://github.com/uraitakahito/lightboard/blob/main/crates/server/src/config.rs) の頭の表にある。下は、この repo の側の決まりだけを書く。

- **起こすバージョン**: `.lightboard-version` の 1 行（`v<バージョン>@sha256:<digest>`）。起こす前に、registry の tag が今その digest を指すかを `roster image digest ghcr.io/uraitakahito/lightboard:<バージョン>@sha256:<digest>` で照らす（lightboard の release にも digest が書いてある）。起こす行には tag だけでなく digest も書く（照らした後に tag の指す先が変わっても、手元に同じ名の古い image が在っても、バージョンの file の image を起こすため）。
- **起こす**:

  ```sh
  roster infra run lightboard -- container run -d --name lightboard \
    -p 127.0.0.1:8803:8080 \
    -m 200M -c 1 \
    -e LIGHTBOARD_CASTLIST_URL=http://castlist.box:8080 \
    -e LIGHTBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080 \
    -e LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080 \
    -e LIGHTBOARD_ACTIONS_STOPWATCH_URL=http://actions-stopwatch.box:8809 \
    -e LIGHTBOARD_STOPWATCH_VIEW_LINK_URL=http://127.0.0.1:8820 \
    -e LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821 \
    -e LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822 \
    -e LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823 \
    -e LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824 \
    -e LIGHTBOARD_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825 \
    -e LIGHTBOARD_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826 \
    -e LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z \
    -e LIGHTBOARD_DIRECTOR_PROJECT=engineering \
    ghcr.io/uraitakahito/lightboard:<バージョン>@sha256:<digest>
  ```

  `-p` には必ず `127.0.0.1:` を書く（`-p 8803:8080` と書くと LAN に開く）。この 1 行は、設定の [`board`](/configuration/#画面のサーバーに渡す値board任意) に上の 2 つの値（`exchanges-since`・`actions-stopwatch-url`）を書き、設定の欄 [`director`](/configuration/) に `engineering` を書いた時に `roster setup` が作る 1 行と同じ（試験 `cli/test/setup.test.ts` が照らす）。
- **看板のモデル**（任意。lightboard 1.36.0 から）: 設定の `board` に [`sign-model-file`](/configuration/#画面のサーバーに渡す値board任意) を書き、その `.glb` の file が在れば、`roster setup` の 1 行は image の前に `-v <file の在る folder>:/etc/lightboard-sign:ro` と `-e LIGHTBOARD_SIGN_MODEL_FILE=/etc/lightboard-sign/<file の名>` を足す（上の 1 行は欄を書かない時の物）。モデルの file は repo・image に入れない（lightboard の [起こし方の「看板のモデル」](https://uraitakahito.github.io/lightboard/run.html#看板のモデル)）。file が無ければ足さず、段 7 の行に注が出る。lightboard がモデルを読むのは起きる時だけなので、file を置き替えたら作り直す。file を手元の clone の中に置くなら、その clone の branch を替えると物が替わり、file の無い branch では、次に作り直した時に看板のモデルが渡らない（作る 1 行は作る時だけ在るかを見る。作り直さずに起こし直すと、無い folder の mount で container ごと起きない）。1.35.0 までの紋の看板（設定の古い欄 `github-mark-dir`・`LIGHTBOARD_GITHUB_MARK_FILE`）と床の置物（`LIGHTBOARD_MODEL_FILE`）は渡さず、バージョンを上げる 1 行にも写さない。
- **スキン**（任意。lightboard 1.36.0 から）: 設定の `board` に [`skins-dir`](/configuration/#画面のサーバーに渡す値board任意) を書き、その folder が在れば、`roster setup` の 1 行は image の前に `-v <folder>:/etc/lightboard-skins:ro` と `-e LIGHTBOARD_SKINS_DIR=/etc/lightboard-skins` を足す。スキンは repo・image に入れない（lightboard の [起こし方の「スキン」](https://uraitakahito.github.io/lightboard/run.html#スキン)）。folder が無ければ足さず、段 7 の行に注が出る。lightboard がスキンを読むのは起きる時だけなので、folder の中身を替えたら作り直す（起こし直しでも読み直す）。folder を手元の clone の中に置くなら、看板のモデルと同じく、その clone の branch を替える時は folder が在る事を見る（無い branch で作り直すとスキンが渡らず、作り直さずに起こし直すと、無い folder の mount で container ごと起きない）。
- **起こす順**: 上流より先に起こしてもよい（聞けない間は、入口に届かない訳を出す）。
- **新しい環境では**: [新しい環境の準備](#新しい環境の準備roster-setup)（`roster setup`）の段 7 が、上の 1 行の形で作る（名・口・環境変数の頭・入口の確かめ方は `cli/src/board.ts` の表の行）。`LIGHTBOARD_EXCHANGES_SINCE` は、設定の `board` の `exchanges-since` に書いた時刻、無ければ作った時刻（新しい環境には前の頼みが無いため。前から動いている環境で作り直すなら、上の表の値を書く）。`LIGHTBOARD_ACTIONS_STOPWATCH_URL` は、設定の `actions-stopwatch-url` に書いた時だけ渡す（新しい環境には actions-stopwatch がまだ無いことがあるため。起こしたら、設定に書いて作り直す）。設定の `four-keys-url` は古い欄で、書いてあっても渡さず、段 7 の行に注を 1 行出す（lightboard 1.17.0 から。AI-114）。`LIGHTBOARD_DIRECTOR_PROJECT` は、`roster setup` を打った project の設定の欄 `director`（上司の Director の project の folder の名）、無ければ設定の欄 `org` が真の project 自身の folder の名を渡し、どちらも無ければ渡さない（t-pdu8）。バージョンを上げる時の 1 行は、`roster setup --check` が今の container の `-e` を写して出す（上の表の値でなく、その環境の値になる。前の名の鍵 `LIGHTBOARD_PAGETRAY_URL`（AI-110）と、1.17.0 から読まない `LIGHTBOARD_FOUR_KEYS_URL`（AI-114）は写さない。作る 1 行に在って今の container に無い `-e`〔1.10.0 より前で作った container の `LIGHTBOARD_STOPWATCH_VIEW_LINK_URL` など〕は、作る 1 行の値で足す）。段 10 の入口の確かめは `/api/home` を読み、castlist・artifact-shelf・message-records の 3 つが全て `up` かを 1 つずつ見る（actions-stopwatch は `unset`・`down` でも通す。1.16.1 までの答えに在る four-keys は見ない。通らない時は、行に `up` でない上流を出す）。
- **確かめる**: `container list` で動いていること。`curl -s http://127.0.0.1:8803/healthz` の `status` が `ok`、`version` が起こしたバージョン（`.lightboard-version` の `@` の前の `v` を除いた物）、`web` が `built` であること。`lsof -nP -iTCP:8803 -sTCP:LISTEN` で `127.0.0.1:8803` だけに開いていること。`curl -s http://127.0.0.1:8803/api/home` で上流の 4 つ（castlist・artifact-shelf・message-records・actions-stopwatch。lightboard 1.17.0 から）が全て `up` であること（actions-stopwatch を渡さずに起こした環境では、それは `unset`）。画面の path は、どれも同じ 1 枚を返して 200 になるので、200 だけで見ない: 画面の API（`/api/tasks`・`/api/messages`・`/api/pages`）が 200 で中身を返すこと（課題が 1 つ以上ある など。上流の一部が落ちても 200 を返す API がある）。`curl -sI http://127.0.0.1:8803/four-keys/` が 308 で、`location` が `http://127.0.0.1:8821/` であること（前の Four Keys の画面の URL を four-keys-view へ送る。`/api/four-keys` は 1.17.0 で消えたので見ない）。`curl -sI http://127.0.0.1:8803/usage/` が 308 で、`location` が `http://127.0.0.1:8822/` であること（前の使用量の画面の URL を token-usage-view へ送る。`/api/usage` は 1.20.0 で消えたので見ない）。新着の知らせ（`/api/events`）がつながること。画面（メッセージ・課題の一覧・ページ・時系列の画面・現況）が開き、ざっと中身が出ていること。`container logs lightboard` に誤りの行が無いこと。
- **止まっている時**: 画面が開けないだけで、メンバーの仕事（ページを置く・メッセージを送る・セッションの登録）は止まらない（lightboard は上流を読むだけ）。castlist と artifact-shelf は画面を持たない（castlist は 2.0.0 から）ので、セッションの画面（時系列の画面。セッションのパネルも）とページの一覧は、lightboard が止まっている間は見られない。`roster castlist …`・`roster page list` の命令（読むだけ）と、置いたページの URL（8801）は、そのまま使える。止めるのは `roster infra run lightboard -- container stop lightboard`（「TPM に相談」の手続き）。host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、段 7 が y 1 つで起こし、段 10 で入口も確かめる。メンバーが起こす時は、DevOps Engineer メンバーが `roster infra run lightboard -- container start lightboard` で起こし、「確かめる」をする。
- **バージョンを上げる**: lightboard の新しいバージョンが出て、この repo の `.lightboard-version` が上がった時（上げ方は [開発](/development/#lightboard画面のサーバーとのつなぎ)の「lightboard を上げる時」）。lightboard の `CHANGELOG.md` の上流の要るバージョンを見て、上流がそのバージョンより古ければ、先にそちらを上げる（castlist を上げるのは DevOps Engineer メンバーで、`roster castlist upgrade`。[castlist のバージョンを上げる](#castlist-のバージョンを上げる)）。その後、`roster setup --check` が出す 1 行で、container を消して、新しいバージョンで起こし直す（data が無いので、写しも移行も要らない）。
- **戻す**: この repo の `.lightboard-version` を前のバージョンに戻す PR を先に入れてから、前のバージョンの image で起こし直す（バージョンの file が新しいままだと、次に起こし直す時に、また新しいバージョンで起こしてしまう）。上流も戻す時は、それぞれのバージョンの file の PR を戻して前のバージョンで起こし直してから、lightboard を戻す。前の画面のサーバー callboard へ戻す手は、もう無い（一覧とバージョンの file から外した）。

## 使用量を見る画面（heptascope）

AI の使用量（トークンと額）を、見る人が選んだ項目で見る画面（別の repo の [heptascope](https://github.com/uraitakahito/heptascope)。egui の WebAssembly。AI-46。0.34.x までの名は hexascope で、0.35.0 で image・設定（環境変数）・container の名を替えた）。設定に書いたデータソース（受け渡しの frame を返す口）の frame を中継して、画面に渡す（0.32.0 から、castlist の API を自分では呼ばない。0.31.x までは、castlist の `ListUsage`・`ListEvents` を読んで frame にする翻訳を中に持っていた。HEXASCOPE-9）。8804 では、castlist が自分で返す frame の口 3 つを読む（下の表の「データソース」）。data は持たない（DB も volume も無い）。Apple Container（`container` CLI）で動かし、`127.0.0.1` だけで待ち受ける。起こす・止める・バージョンを上げるのは DevOps Engineer メンバーだけで、命令は `roster infra run heptascope -- <命令>` で打つ（ほかのメンバーは `roster ask devops` で頼む。heptascope の repo の `.claude/roles/config.jsonc` が、環境 `heptascope` を「TPM に相談」の手続きで宣言している。heptascope の本体は project の folder の外（`ai` の隣の `heptascope`）にあり、project の folder の設定の `folders` に `../heptascope` と書いて、その宣言を合わせて読む。[設定](/configuration/#直下の-folder-の設定)の「直下の folder の設定」）。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/heptascope:<バージョン>`。バージョンと digest は、この repo の `.heptascope-version`（`v<バージョン>@<digest>`） |
| container | `heptascope`（`127.0.0.1:8804` → 中の 8080。メモリは Apple Container の下限の 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8804/`（入口）。`/healthz` が生きているかを返す |
| 聞く先 | castlist の frame の口（`http://castlist.box:8080/api/frames/…`。下の「データソース」の値に書く）。container の名でつなぐ（lightboard の「聞く先」と同じ訳）。castlist は 6.0.0 から（受け渡しの名を `heptascope/1` で渡すバージョン。0.36.0 は前の名 `hexascope/1` の frame を読まず、castlist 5.2.x に向けると画面が「読めません」と出す。項目の名と値の解説は castlist 5.2.0 から frame に書く） |
| 前の名の設定 | 頭が `HEXASCOPE_` の設定が 1 つでも在れば、起きない（0.35.0 から。前の名ごとに今の名を出す）。0.34.x までの起こす行を写す時は、名の頭を `HEPTASCOPE_` に替え、今は読まない設定（`HEXASCOPE_CASTLIST_URL`・`HEXASCOPE_CASTLIST_GLOSSARY_URL`・`HEXASCOPE_CASTLIST_LINKS`・`HEXASCOPE_AGENT_DOCS_URL`・`HEXASCOPE_FOUR_KEYS_URL`・`HEXASCOPE_CALLBOARD_LINK_URL`）は外す |
| agent type の解説 | heptascope の設定ではない（0.34.0 から）。castlist の設定 `CASTLIST_FRAME_AGENT_DOCS_URL=https://uraitakahito.github.io/roster/agents.json`（この repo の docs の頁「[agent type](/agents/)」が出す JSON。書く所は [設定](/configuration/#castlist-の-frame-に足す設定castlist-frame任意)の `agent-docs-url`）で、castlist が JSON を読み、frame の agent type の列に値ごとの要約と節への link を添える。画面は、それを点の吹き出しと右の盤に出す。castlist に書かなければ解説を出さないだけ |
| 用語集の link | heptascope の設定ではない（0.32.0 から）。castlist の設定 `CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:8826`（用語集の画面 glossary-view の口。2027-01-01 に、前の用語集の道具 OpenMetadata の項の頁の口 `8808` から替えた）で、castlist が frame の列の `term` を `<URL>/glossary/<用語集の名>.<用語の名>` で書き、画面の左右の盤の、項目の名の横の ℹ を押した枠に link が出る（右の盤は 0.32.3 から。前は値の下に出た）。開くのは見る人のブラウザなので、container の名でなく host の口で書く。用語集の画面が無い環境では書かない（書くと、開けない link が出る） |
| 値からの link | heptascope の設定ではない（0.32.0 から）。castlist の設定 `CASTLIST_FRAME_LINKS={"key":[{"url":"http://127.0.0.1:8803/messages/tasks/{key}","label":{"ja":"メッセージの記録","en":"Messages"}}]}` で、castlist が課題の列 `key`（使用量の表と仕事の表）に link の型を書き、選んだ点の右の盤の課題の値の下に「メッセージの記録 ↗」が出て、押すと lightboard の課題の筋が新しい tab で開く（t-qppj）。課題の無い点（「（無し）」）には出ない。開くのは見る人のブラウザなので、lightboard の host の口で書く。行き先（lightboard の path）は heptascope に書かない（heptascope は行き先を知らない汎用の作り） |
| データソース | `HEPTASCOPE_SOURCES`（0.32.0 から必ず要る。書かなければ、訳を出して起きない。受け渡しの frame を返すデータソースを `名=http://<host>:<port>/<path>` で `,` で並べる）。8804 では `HEPTASCOPE_SOURCES=castlist=http://castlist.box:8080/api/frames/usage,request-intervals=http://castlist.box:8080/api/frames/request-intervals,tool-use=http://castlist.box:8080/api/frames/tool-use` を書く（`castlist` は使用量・出来事・仕事の 3 つの表。castlist 5.1.0 から。`request-intervals` はリクエストの間隔と cache（AI-75）、`tool-use` はメンバーのツールの呼びとリクエストをセッションと 1 時間ごとに束ねた物（AI-60）。どちらも castlist 4.0.0 からの frame の口）。castlist の frame の口は `Host` が `127.0.0.1`・`localhost` でないリクエストを断るので、`HEPTASCOPE_SOURCE_HOSTS=castlist=127.0.0.1,request-intervals=127.0.0.1,tool-use=127.0.0.1` も書く（つなぐ先は替わらない）。前の名で開いた画面の URL も通るように、`HEPTASCOPE_SOURCE_ALIASES=castlist-cache=request-intervals` も書く（前の名 = 今の名）。画面の左の盤の頭に、データソースの切り替えが、書いた順に出る |
| 既定のデータソース | `HEPTASCOPE_DEFAULT_SOURCE`（0.32.0 から。任意）。書けば、URL の `#source` もブラウザに覚えたデータソースも無い人が、そのデータソースで開く（`source` の無い問いもそこへ回る）。書かなければ既定は無く、初めて開いた人に「データソースを選んでください」が出る（0.46.0 から。前は `HEPTASCOPE_SOURCES` に初めに書いた名。選んだ物はブラウザが覚える）。8804 では書かない（HUMAN の決め: 初めは何も選ばない）。`#source=castlist` の URL は今までどおり開く |
| four-keys | 0.17.0 から読まない（four-keys の表示をやめた。t-uh32） |
| 待ち受け | `HEPTASCOPE_LISTEN`（container の中。既定は `0.0.0.0:8080`。ふだんは渡さない） |
| data | 無い。止めても、消しても、起こし直せば元のまま |

**手順は、heptascope の docs の「[動かす](https://uraitakahito.github.io/heptascope/run.html)」にある**。そこの命令のうち、container に触る物は、頭に `roster infra run heptascope --` を付けて打つ。下は、この repo の側の決まりだけを書く。

- **起こすバージョン**: `.heptascope-version` のバージョン。`<バージョン>` は `@` の前。取った image の digest が `@` の後ろと同じかを見る（見方は、上の「ページの置き場」の「起こす」と同じ）。
- **起こす**:

  ```sh
  roster infra run heptascope -- container run -d --name heptascope \
    -p 127.0.0.1:8804:8080 \
    -m 200M -c 1 \
    -e HEPTASCOPE_SOURCES=castlist=http://castlist.box:8080/api/frames/usage,request-intervals=http://castlist.box:8080/api/frames/request-intervals,tool-use=http://castlist.box:8080/api/frames/tool-use \
    -e HEPTASCOPE_SOURCE_HOSTS=castlist=127.0.0.1,request-intervals=127.0.0.1,tool-use=127.0.0.1 \
    -e HEPTASCOPE_SOURCE_ALIASES=castlist-cache=request-intervals \
    ghcr.io/uraitakahito/heptascope:<バージョン>
  ```

  `-p` には必ず `127.0.0.1:` を書く（`-p 8804:8080` と書くと LAN に開く）。
- **額の既知の欠け**: 次の 2 つは、額 0 のまま castlist に残る（行は書き替えないので、直さない。HUMAN の決定 2026-12-24、t-c45t）。この期間を含めて合計する時は、額が少なく出る。
  - roster に PR #640（t-c45t）を入れる前に送った Codex CLI の会話の行（値段の表に Codex の model を載せていなかった。2026-12-24 までに 62 行で、API の値段で直すと $59.3）。
  - `claude-opus-5-6` の 283 行（2026-12-23 15:00〜19:41Z。値段の表に無かった。直すと約 $458。t-8sad で表に足した）。
- **起こす順**: castlist より先に起こしてもよい（聞けない間は、画面に「（データソースの名）に届きません」と訳を出す）。
- **確かめる**: heptascope の docs の「[確かめる](https://uraitakahito.github.io/heptascope/run.html#確かめる)」を、1 から 6 まで流す（`/healthz` の `version` が起こしたバージョン（`.heptascope-version` の `@` の前）で `web` が `built` か・`127.0.0.1:8804` だけに開いているか・入口の画面（8804 は既定を書かないので、初めて開いたブラウザには「データソースを選んでください」が出る。選べば散布図）・記録の頭の行）。castlist のバージョンが 6.0.0 より古くないことも見る。記録の頭の行は `heptascope <バージョン> listen=… sources=castlist(host=127.0.0.1),request-intervals(host=127.0.0.1),tool-use(host=127.0.0.1)` の形（0.35.0 から。0.32.0〜0.34.x は頭が `hexascope`。0.45.x までは後ろに ` default=castlist` が続いた。`sources=` はデータソースの名と、送る `Host` を替えた印で、聞く先は出さない。0.46.0 からは、`HEPTASCOPE_DEFAULT_SOURCE` を書いた時だけ後ろに ` default=<名>` が続くので、8804 では `default=` が無い）。`/api/sources` に `default` が無く（0.46.0 から。8804 は既定を書かない）、項が上の 3 つかも見る。
- **止まっている時**: 使用量の画面が開けないだけで、メンバーの仕事と castlist は止まらない（heptascope は castlist を読むだけ）。止めるのは `roster infra run heptascope -- container stop heptascope`（「TPM に相談」の手続き）。host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に y 1 つで起こし、`/healthz` も確かめる（heptascope の repo の宣言の `start`・`healthz`。[段 9](#設定が宣言した-container段-9)）。メンバーが起こす時は、DevOps Engineer メンバーが `roster infra run heptascope -- container start heptascope` で起こし、「確かめる」をする。
- **バージョンを上げる**: heptascope の新しいバージョンが出て、この repo の `.heptascope-version` が上がった時（上げ方は [開発](/development/#heptascope使用量を見る画面とのつなぎ)の「heptascope を上げる時」）。castlist が上げる先の heptascope に要るバージョンより古ければ、先にそちらを上げる（castlist を上げるのは DevOps Engineer メンバーで、`roster castlist upgrade`。[castlist のバージョンを上げる](#castlist-のバージョンを上げる)）。0.40.0 と castlist 7.0.0（列の欄 `agg` を `aggregate` に替えた組）は、どちらが先でも間の崩れがあるので、間を空けずに続けて当て、開いている画面を読み込み直す（heptascope が先なら castlist のデータソースが読めない。castlist が先なら 0.39.x が比・最大の列を違う値で出す）。その後、heptascope の docs の「[バージョンを上げる](https://uraitakahito.github.io/heptascope/run.html#バージョンを上げる)」の手順で、container を消して、新しいバージョンで起こし直す（data が無いので、写しも移行も要らない。手順の 4 の「release の digest」は、`.heptascope-version` の `@` の後ろで照らす。release の値と同じ）。0.34.x 以前（前の名 hexascope のバージョン）から上げる時は、先に 0.35.0 に上げて castlist を 6.0.0 にしてから、0.36.0 以降へ上げる（0.36.0 は前の名の受け渡しを読まない）。名を替えた時は前の名の container を止めて残し、0.36.0 に上げた後に消した（戻す時は下の「戻す」）。起こす行は上の「起こす」の新しい名で打つ（heptascope の docs の「[0.34.x 以前から上げる](https://uraitakahito.github.io/heptascope/run.html#034x-以前から上げる)」）。
- **戻す**: この repo の `.heptascope-version` を前のバージョンに戻す PR を先に入れてから、前のバージョンの image で起こし直す（バージョンの file が新しいままだと、次に起こし直す時に、また新しいバージョンで起こしてしまう）。0.34.x 以前（前の名 hexascope のバージョン）へ戻す時は、前の名で起こす: image は `ghcr.io/uraitakahito/hexascope:<バージョン>`、バージョンの file は `.hexascope-version`、container の名は `hexascope`（container に触る命令の頭は `roster infra run hexascope --`）、設定の名の頭は `HEXASCOPE_`（heptascope の docs の「[戻す](https://uraitakahito.github.io/heptascope/run.html#戻す)」）。前の名の container・GitHub の package・手元の image は、名を替えた後に消したので、image はどこからも取れない（要る時は、heptascope の repo の tag を取り出し、その `Containerfile` で作り直す。作り直した image の digest は release の物と違うので、バージョンの file には作り直した image の digest を書き、release の digest では照らさない）。heptascope の repo の `.claude/roles/config.jsonc` から `infra.hexascope` の宣言をもう消していたら、`roster infra run hexascope` は断るので、先にそれを戻す PR を入れ、heptascope の本体を `git pull --ff-only` してから起こす（下の usagescope と同じ訳）。0.34.x 以前のバージョンは castlist 6.0.0 の frame（`heptascope/1`）を読めないので、castlist も 5.2.x へ戻す。0.33.x 以前のバージョンは、agent type の解説を画面が自分で `agents.json` の前の欄 `agents` から読んだが、その欄はもう出していないので、戻すと解説が出ない（ほかは動く）。0.4.0 以前（前の名 usagescope のバージョン）へ戻す時は、前の名で起こす（heptascope の docs の「動かす」の「[戻す](https://uraitakahito.github.io/heptascope/run.html#戻す)」）: image は `ghcr.io/uraitakahito/usagescope:<バージョン>`（package を消した後は手元の image の倉の物）、聞く先は `USAGESCOPE_CASTLIST_URL`、container の名は `usagescope`（container に触る命令の頭は `roster infra run usagescope --`）、バージョンの file は `.usagescope-version`。heptascope の repo の `.claude/roles/config.jsonc` から `infra.usagescope` の宣言をもう消していたら、先にそれを戻す PR を入れ、heptascope の本体（project の folder の設定の `folders` が名指す作業の木）を `git pull --ff-only` してから起こす（宣言は GitHub の main でなく本体の作業の木から読まれるので、pull しないと、merge しても `roster infra run usagescope` は断ったまま）。

## 用語集の画面（glossary-view）

用語集（glossary-server が持つ用語）を見る画面（別の repo の [glossary-view](https://github.com/uraitakahito/glossary-view)。GLOSSARY-3）。glossary-server の API を読むだけで、data は持たない（DB も volume も無い）。Apple Container（`container` CLI）で動かし、`127.0.0.1` だけで待ち受ける。起こす・止める・バージョンを上げるのは DevOps Engineer メンバーだけで、命令は `roster infra run glossary-view -- <命令>` で打つ。lightboard の帯の「用語集 ↗」と、castlist の frame の用語の link（`CASTLIST_FRAME_GLOSSARY_URL`）が、この画面を開く。

| 物 | 値 |
|---|---|
| image | `ghcr.io/uraitakahito/glossary-view:<バージョン>`。バージョンと digest は、この repo の `.glossary-view-version`（`v<バージョン>@<digest>`） |
| container | `glossary-view`（`127.0.0.1:8826` → 中の 8826。メモリは Apple Container の下限の 200 MiB、CPU は 1） |
| URL | `http://127.0.0.1:8826/`（一覧）。`/healthz` が生きているかを返す |
| 聞く先 | `GLOSSARY_VIEW_UPSTREAM_URL=http://glossary-server.box:8080`（glossary-server。container の名でつなぐ）。鍵も token も渡さない |
| data | 無い。止めても、消しても、起こし直せば元のまま |

**手順は、glossary-view の docs の「[動かす](https://uraitakahito.github.io/glossary-view/run.html)」にある**。そこの命令のうち、container に触る物は、頭に `roster infra run glossary-view --` を付けて打つ。下は、この repo の側の決まりだけを書く。

- **起こすバージョン**: `.glossary-view-version` のバージョン。glossary-view の docs の行の `latest` を、`<バージョン>@<digest>`（file の中身そのまま）に替えて打つ（取った image の digest が file と同じ物だけが起きる）。
- **止まっている時**: 用語集の画面と、そこへの link が開けないだけで、メンバーの仕事は止まらない。host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に起こし、`/healthz` も確かめる（glossary-view の repo の宣言の `start`・`healthz`。[段 9](#設定が宣言した-container段-9)）。
- **バージョンを上げる**: glossary-view の新しいバージョンが出て、この repo の `.glossary-view-version` が上がった時（上げ方は [開発](/development/#glossary-view用語集の画面とのつなぎ)の「glossary-view を上げる時」）。`roster setup --check` が、動いているバージョンが古ければ、`.glossary-view-version` のバージョンと digest で作り直す 1 行を出す。glossary-view の docs の[上げる手順](https://uraitakahito.github.io/glossary-view/run.html#%E3%83%90%E3%83%BC%E3%82%B8%E3%83%A7%E3%83%B3%E3%82%92%E4%B8%8A%E3%81%92%E3%82%8B)（glossary-view は glossary-team の repo）で、container を消して、新しいバージョンで起こし直す（data が無いので、写しも移行も要らない）。そのバージョンが、動いている glossary-server より新しいバージョンを要る時は、先に glossary-server を上げる（glossary-view の CHANGELOG）。
- **戻す**: この repo の `.glossary-view-version` を前のバージョンに戻す PR を先に入れてから、前のバージョンの image で起こし直す（バージョンの file が新しいままだと、次の `roster setup --check` が、また新しいバージョンへ上げる 1 行を出す）。

## メッセージキュー（NATS）

メンバーどうしのメッセージを預かり、受け手ごとに配る段取り（取り置き・渡せたの確かめ・渡し直し・上限・期限）を受け持つ、既存のオープンソース [NATS](https://nats.io/) の server（JetStream を入れて使う）。roster は、これを「配りの口」（`cli/src/mailroom/`。[開発](/development/#nats-jetstreamメッセージキューとのつなぎ)）の向こうに置く。**メンバーどうしのメッセージは、いつもここを通る**（連携の道具の herdr は運ばない。roster を使う project では、NATS が動いていること。下の「[届くことを確かめる・戻す](#届くことを確かめる戻す)」）。Apple Container（`container` CLI）で動かし、`127.0.0.1` だけで待ち受ける。起こす・止める・上げるのは DevOps Engineer メンバーで、命令は `roster infra run nats -- <命令>` で打つ（この repo の `.claude/roles/config.jsonc` の「TPM に相談」）。

| 物 | 値 |
|---|---|
| image | `nats:<バージョン>`（Docker Hub の公式の image）。バージョンと digest は、この repo の `.nats-version`（`v<バージョン>@<digest>`。つなぎの試験が流しているバージョン） |
| container | `roster-nats`（`127.0.0.1:4222` → 中の 4222） |
| 設定 | この repo の `nats/nats-server.conf`（container の `/etc/nats` に読むだけで付ける）。預かった物を書くたびに disk に書く（`sync_interval: always`） |
| data | 名前つきの volume `roster-nats-data`（中の `/data`）。届いていないメッセージ・取り口の位置・取り置き・記録が入る |

### 起こす

```sh
container image pull nats:<バージョン>
container volume create roster-nats-data     # 初めての時だけ
roster infra run nats -- container run -d --name roster-nats \
  -p 127.0.0.1:4222:4222 \
  -v roster-nats-data:/data \
  -v <この repo の checkout>/nats:/etc/nats:ro \
  nats:<バージョン> -c /etc/nats/nats-server.conf
```

- `<バージョン>` は `.nats-version` の `@` の前から頭の `v` を取った物（`2.15.3` など）。pull した image の digest が `@` の後ろと同じかを見る。
- 新しい環境では、[新しい環境の準備](#新しい環境の準備roster-setup)（`roster setup`）が同じ形で作る（`<この repo の checkout>` は roster の本体の checkout。worktree から打つと断る）。上の `container run` の 1 行を替える時は、`cli/src/commands/setup.ts` の `serviceRuns` も替える（試験 `cli/test/setup.test.ts` が、この 1 行と同じかを当てる）。
- `-p` には必ず `127.0.0.1:` を書く。NATS は置いた者を確かめないので、LAN に開かない。
- 起きたかは `container logs roster-nats` の `Server is ready` と `Version:` の行で見る。roster から使えるか（JetStream が答えるか）は、`roster setup --check` の段 10 の `NATS の JetStream` の行で見る（読むだけ）。
- 箱（stream）と取り口（consumer）は、roster が要る時に作る。手で作らない。

### 止める・host を起こし直した後

- 止めている間、**どのメンバーも、どこへも送れない**（送る命令は全て「メッセージキューが応えません。送っていません」で止まり、居場所の状態（Herdr.app の tab の名）に「メッセージキューが応えません」と出る。直してと頼む `roster ask devops` も同じ）。課題に記録を書く命令は、記録を書く前に止まる。確認・提案・計画・結果・レビューのページを置く `roster page put` も、置く前の検査で止まる。
- 連携の道具に落として送る道は無い。`roster report incident` だけは、止まらずに台帳に書き、「メッセージキューが応えないので、TPM メンバーには送っていない（台帳には書いた…）」と出して終わる。止まっている事は、台帳と、居場所の状態で気づく（止まった回は `gate.jsonl` に `queue` と残る）。
- だから、止める前に、止めると【ask-tpm】で知らせ、答えを待つ。止めるのは `roster infra run nats -- container stop roster-nats`。
- host を起こし直すと止まったままになる。HUMAN が `roster setup` を打てば、ほかの container と一緒に y 1 つで起こす（[止まった時](#止まった時pc-の再起動の後など)）。メンバーが 1 つだけ起こす時は、`container system start` の後に DevOps Engineer メンバーが `roster infra run nats -- container start roster-nats` を打つ。預かった物・取り置き・取り口の位置は volume から戻る（取り置き中だった物は、取った時から 30 秒の所で渡し直される）。
- volume（`roster-nats-data`）は消さない。

### 届くことを確かめる・戻す

roster を使う project では、NATS が動いていること（project ごとに入れる・外す設定は無い。[設定](/configuration/#メッセージを配る道)・届き方は[メンバーのあいだの決まり](/protocol/#メッセージを-nats-で配る道)）。`.claude/roles/config.jsonc` に前のバージョンの `"messages": "cmux"` が残っていると、設定の誤りで止まるので、その行を消す。

**確かめる**

1. NATS が起きていることを見る（上の「起こす」）。
2. 前のバージョンで起こしたメンバー（メッセージを渡す hook を持たないメンバー）は、起こし直すと hook を持つ（上の行（Director か、組織の無い 1 班の TPM メンバー）は HUMAN が `roster start` で、班の TPM メンバーは Director が `roster assign tpm/<班> --role tpm --cwd <班の folder>` で、メンバーは `roster assign` で）。起こし直すまでも、そのメンバー宛ての物は NATS に置かれ、そのメンバーの `roster inbox` と送る前の検査が、命令の結果に本文を出す（手を止めている間には届かない）。
3. 確かめ: 起こしたメンバーの状態の folder に `mail/claims/<受け手の名>.jsonc` が出来ていること。そのメンバーに送ったメッセージの `log.jsonl` の行に `"carrier":"nats"` が付き、渡った後に `delivered.jsonl` に行が足されること。メッセージの記録の画面（lightboard の `http://127.0.0.1:8803/messages`）では、状態が「まだ届いていない」から「届いた」に、押さずに替わる。

**見張る物**

- 名乗りが出来ないメンバー（Claude Code の process の番号が分からない起こし方）には、hook が渡さない。そのメンバー宛ての物は NATS に残り、そのメンバーの `roster inbox` と送る前の検査が、命令の結果に本文を出す（残りは 72 時間で消える）。`mail/claims/` に file が無ければ、これ。
- `delivered.jsonl` に `"when":"output"` の行が増えるのは、渡す hook が働いていない印（名乗っていないメンバーに、`roster inbox`・送る前の検査が本文を命令の結果に出した回か、名乗っているメンバーで、止めた後に渡す hook が働かず、検査が本文を出して通した回）。
- TPM メンバーの命令の結果に「渡せない」「期限切れ」の行が出たら、その 1 通は届いていない。要る中身なら送り直す。
- NATS を止めている間は、どのメンバーもどこへも送れない（上の「止める・host を起こし直した後」）。居場所の状態に「メッセージキューが応えません」と出ていないか、台帳に「TPM メンバーには送っていない」件が無いかを見る。
- `roster mail left`（TPM メンバーだけ。読むだけ）が、NATS に残っている物（まだ渡っていない物）を、受け手ごとに出す。

**戻す**

cmux で運ぶ道は、設定では戻せない（コードから外してある）。戻すのは、cmux の道を外した PR（roster の「cmux でメッセージを運ぶ道を外しきる」の PR）を戻す（revert する）こと。

1. 戻す前に、TPM メンバーが `roster mail left` を打ち、NATS に残っている物を、受け手ごとに見る。
2. 残っていれば、受け手に渡るのを待つ（手を止めた時・人の入力の時に hook が渡す）か、TPM メンバーが、その中身を、戻した後に送り直す。
3. その PR を戻し、TPM メンバーとメンバーを起こし直す（メンバーの hook は、起こした時のバージョンの物）。

### NATS の CLI（待つ命令を軽くする。任意）

roster を動かす環境に NATS の CLI（`nats`。[nats-io/natscli](https://github.com/nats-io/natscli) の公式の release）があると、手を止めているメンバーの待つ命令が、Node.js の process を居続けさせずに、CLI で待つ（手を止めたメンバー 1 人につき、memory が 127MB ほど → 32MB ほど。届き方は[メンバーのあいだの決まり](/protocol/#メッセージを-nats-で配る道)）。無くても動く（今までどおり Node.js で待つ）。

- 入れるのは DevOps Engineer メンバー（メンバーは【ask-devops】で頼む）。公式の release の binary を、checksum（`SHA256SUMS`）を照らして `~/.local/bin/nats` に置く（`PATH` に無い時も、roster は `~/.local/bin/nats`・`/opt/homebrew/bin/nats`・`/usr/local/bin/nats` を探す。ほかの所なら `$ROSTER_NATS_CLI` に path を書く）。2026-11-27 に v0.5.2 を入れた。
- 入れた後・外した後に、メンバーを起こし直す要は無い（次に手を止めた時の待つ命令から替わる）。
- 使わせない時は、メンバーを起こす環境に `ROSTER_NATS_CLI=none` を書く。
- 確かめ: 手を止めているメンバーが居れば、`pgrep -fl 'nats sub roster\.'` に `nats sub roster.<project>.msg.<受け手の名> --count 1` が、メンバーの数だけ出る（NATS の URL は環境変数で渡すので、ここには出ない）。
- バージョンを上げたら、`nats sub` が、つないだ後に stderr へ `Subscribing on <subject>` の行を出すかを確かめる。roster の待つ命令（`cli/bin/roster-mail-wait`）は、この行を待ってから自分宛てを見る（聞き始める前に見て、合図を取りこぼさないため）。行が出ないと、毎回 10 秒ほど待ってから見るので、落ちずに遅くなる。
- NATS の CLI の context（`nats context`。`~/.config/nats`）は作らない・選ばない。選んであると、CLI がその context の認証や TLS で繋ごうとして、roster の client と違う繋ぎ方になる（繋げない時は、3 度で Node.js の待ち方に替わる）。

### バージョンを上げる

NATS の release を見て、`.nats-version` を新しいバージョンと digest にする PR を出す（つなぎの試験 `nats-e2e` が、その image に向けて通る）。`nats-e2e` は、同じ digest の image を ECR Public（`public.ecr.aws/docker/library/nats`）・mirror.gcr.io・Docker Hub の順に試し、取れた所から取る（ECR Public にまだ載っていない digest でも、次の写しから取る）。3 つとも取れずに落ちたら、取る段の warning で registry ごとの訳を見る。merge の後に、container を新しいバージョンで作り直す（volume はそのまま付ける）。

## 組織と班

いくつもの project を、Director が 1 つの組織にまとめて受け持つ形（t-wr54）。組織は設定の欄 `org` が真の project（engineering）で、班は設定の欄 `director` が組織を名指す project（ai・web-capture）。

- **状態の folder は組織に 1 つ**（`~/.local/state/roster/org-<組織の project の path>`）。Director・部下の TPM メンバー・そのメンバー・Staff Engineer メンバー・Auditor が、全てこれを使う。班の区切りは名簿の行の `team`（班の project の folder）と `boss`（じかの上の Key）で持ち、設定・課題管理・infra の持ち主は、行の `team` の設定を読む。`$ROSTER_STATE` の無い命令（HUMAN の terminal）は、打った folder から組織を探して選ぶ。
- **組織の見つけ方**（`cli/src/org.ts`）: 名指した folder（無ければ打った folder）から、自分 → 設定の `director` の欄が名指す兄弟 → 直下にちょうど 1 つ → 上の folder（home まで）の順に、`org` が真の設定を探す。設定が在っても `org` も `director` も無い folder（repo の push の設定だけの folder など）は、上へたどる（home の外は上へ進まず、直下に組織が 2 つあれば選ばない。この範囲に組織があれば、どこで打っても組織の Director が起きる）。見つからなければ、名指した folder が組織（Director の無い設定。TPM メンバー 1 人の組織）。ただし HUMAN が端末で打った `roster start`・`roster setup` は、見つからない時に、その folder を班にし、隣に組織を組む案を出して `[y/N]` を聞く（N なら何も書かず、起こさない。[はじめるの「組織を組む」](/getting-started/#組織を組む)・上の「新しい環境の準備」の「組織を組む案」）。
- **起こし方**: HUMAN は、組織の folder か班の folder で `roster start` を打つと、組織で Director（`org` が無ければ TPM メンバー）を起こす。部下の TPM メンバーは、Director が `roster assign tpm/<班> --role tpm --cwd <班の folder>` で起こす（Key は `tpm/<班の folder の名>`。班の設定の `director` が組織を名指す時だけ。落ちた部下も同じ命令で起こし直す）。Director の `roster hello`・`roster roles` は、名簿の頭に「部下の班: ai・web-capture」の 1 行を出す（組織の隣の folder のうち、設定の `director` が組織を名指す物。組織の見つけ方と同じく、`.` で始まる folder と `node_modules` は見ない。無ければ「部下の班: 無し（班の設定に "director": "<組織の folder の名>" を書く）」。Director が班を自分で探さないため。AI-151）。閉じるのは `roster close tpm/<班>` で、その班のメンバーが名簿に残っている間は断る（先に班の課題を閉じる）。居場所の中からの素の `roster start` は guard が止める。Auditor は、HUMAN がどこで `roster audit start` を打っても組織で起き、写しと決定は Director へ届く。
- **送り**: 成果・merge の知らせ・【end】・問いは行の `boss` へ、思わぬ出来事・共有の環境の頼み・TPM メンバーへの相談は班の TPM メンバー（`boss` をたどった最初の TPM 側の行）へ届く。【ask-human】は、メンバーからも、組織の上の TPM 側の行（Director）へ届き、班の TPM メンバーには【copy】の写しが行く。`roster answer` を打てるのは Director だけで、答えは班の TPM メンバーへ【director-notify】の写しが行く（返事は要らない）。課題の記録の先は、打った者の名簿の行の `team`（班）の設定と、その `folders` の repo の設定の課題管理で決まる（行の無い HUMAN の terminal は、組織の設定）。ただし `roster answer` の決定の記録は、打った Director の設定で決まるので、班にだけ書いた課題管理は、組織の設定の `folders` に班の repo を入れて読ませる（`cli/src/commands/messages.ts` の answer）。
- **片付けと、ほかの班の行**: 名簿全体に掛かる片付け（届かない物・期限切れ・名簿に無い受け手の掃除・状態の字・トークンの数の取り込み）は Director だけがする。止まった Codex の Staff の起こし直しは、部下の TPM メンバーは自分の班の Staff だけ。部下の TPM メンバーの `close`・`dismiss`・`notify`・`review allow`・`assign` は、自分の班の行にだけ打てる（Director はどの行にも打てる）。
- **班ごとの file**: folders の控え（`config-folders/<班>.jsonc`）と HUMAN の承認（`approvals/<班>/<環境>.jsonc`）は班ごと（班の名は、班の project の folder の path 全体から作る）。`roster infra approve|revoke` は `--team <班>` で班を名指す（Director と HUMAN の terminal だけがほかの班を名指せる。部下の TPM メンバーは自分の班だけ）。

- **名簿の Key の重なり**: 組織の名簿は 1 つなので、`roster assign` は、名簿に在る別の班の Key を部下の TPM メンバーから断る。別の班が置いたページの folder は照らさない（ページの folder からは、どの班の物か引けない）。そのため、GitHub の Issue（`gh-` の Key。repo の番号）を課題管理にする班が 2 つ以上になると、閉じた後に同じ Key が別の班で使われ、ページの folder が混ざりうる。今は github の班が無い間だけ足りる前提（t-wr54）。

### 移しの手順（t-wr54）

project ごとの状態の folder から、組織の状態の folder へ移す時の手順。前の記録は移さずに退ける（HUMAN の言葉「データや挙動は後方互換性を担保する必要はありません」）。

1. **merge の仕方**: 動いている組みの前提（`tpm.jsonc`）を消す PR（t-wr54 の PR 2〜5）は、積んだ branch で作ってレビューを受け、移しの日にまとめて merge する。その日は、roster の repo へのほかの merge を止める。roster の repo は merge した branch を消さないので、次の形で順に merge する。
   - 方法は `--merge`（merge commit。積んだ PR の head が替わらず、レビューの判定がそのまま効く）。
   - 前の PR の merge の後、次の PR を merge する前に `gh pr edit <番号> --base main` で base を付け替える（head は替わらない）。
   - merge のたびに、`git merge-base --is-ancestor <その PR の head> origin/main` で、main がその PR の head を含むことを見る。
   - merge するのは、移しの前の組みの Software Engineer メンバー（TPM メンバーが居るまま）。本体は pull しない（GitHub での merge は、本体を pull するまで動いている組みに効かない）。
2. **居場所を閉じる**: TPM メンバーが動いている課題を【dismiss】で閉じ、HUMAN が TPM メンバー・Director・Auditor の居場所を閉じる。
3. **本体を pull**: HUMAN の terminal で `git -C <roster の repo> pull --ff-only`。
4. **前の状態の folder を退ける**: HUMAN の terminal で、`~/.local/state/roster/` の下の project の状態の folder（`tpm.jsonc` か `roles/` を持つ物）を、日付の付いた `retired-<日付>/` へ動かす。前の監査の記録もここに入り、捨てる。`ledger/`（台帳）と `load-permits.md` は動かさない。
5. **設定を替える**: 組織の project（engineering）の設定の欄 `title` を `"org": true` に替える。`roster start` の `w` で上の folder（`~/projects`）に書かれた設定があれば消す。班の設定の `director` は今のまま。
6. **組み直す**: Director の居場所の `~/projects/engineering/CLAUDE.md`（repo の外）の起こし方の行（`roster assign devops … --cwd ~/projects/ai` など）を、組織の形に直しておく。HUMAN がどこかで `roster start` を打つ（組織の Director が名乗る）。Director が `roster assign tpm/<班> --role tpm --cwd <班の folder>` で部下の TPM メンバーを起こし、`roster roles` に状態の字つきで出るのを見る。HUMAN が `roster audit start` を打ち、「前の監査は無い」と出るのを見る。
7. **画面**: lightboard 1.13.0 は役 `director` の行を TPM と見ないので、移した後は組織の段・TPM の並び・TPM 宛ての数えが崩れる（t-wr54 の PR 4 の調べ）。役 `director`・組織の中の記録・ラベル `tpm.boss` を扱うバージョンは lightboard 1.14.0（t-rjfm）から。移した後は、`.lightboard-version` のバージョンで作り直す。作り直し（渡す値の `DIRECTOR_PROJECT` など）は、Director が共通の DevOps Engineer メンバーに振る（環境 `lightboard` は「TPM に相談」）。前の space の NATS の stream と、前の project のページは残す（新しい組みは読まない）。
8. **片付け**: 新しい組みで 1 つの課題を最後まで流してから、`retired-<日付>/` を消す。

**戻し方**: 新しい組みの居場所を全て閉じ、PR 5→4→3→2 の merge commit を `git revert -m 1 <merge commit>` で戻して（merge commit なので `-m 1` が要る）本体を pull する。`retired-<日付>/` の folder を元の名に戻し、組織の設定を `title: "director"` に戻して、今までどおり HUMAN が project ごとに `roster start` を打つ。組織の状態の folder は `org-` で始まる名なので、前の folder とぶつからない。

## Director との道

Director と部下の TPM メンバーが送り合う道（決まりは[決まりの仕組み](/protocol/)の「Director と部下の TPM メンバーの道」）。部下の TPM メンバーどうしでじかに送る道は無い（Director を通す。HUMAN の決め 2026-12-26 t-wr54）。使うには、両方の TPM 側の行が名乗っている事（名簿の行に宛先が在る）が要る。

- **すぐ止める**: HUMAN が止めると言ったら、どちらかが `roster director-route off <相手の Key> --human "<言葉>"` を打つ。両向きの送りを断る。箱に残った物は、今のまま渡る（害は無い）。
- **戻す**: `roster director-route on <相手の Key> --human "<HUMAN の言葉>"`。止めた・戻した記録は `director-route/switches.jsonl` に残る。命令が送りの数で止める決まりは無い（1 時間 40 通・往復 6 回の止めは、HUMAN の決めで外した。2026-12-26 t-4nec）。
- **見る**: メッセージの記録の画面（lightboard の `/messages`）には、組織の記録として出る（見出しは【ask-director】【report-director】【instruct】【director-notify】）。2 人の間の今（止めの印・答えの無い頼み・届かなかった物・直近）は `roster director-route list`、件の前後は `roster incident timeline`。

## 1.0.0 への切り替え（済み）

castlist と pagetray は、1.0.0 で API も DB も替えた（AI-36 の切り替え。castlist は `castlist-data-v1`、pagetray は `pagetray-data-v1` の volume で動いた。AI-59 の後は、[ページの置き場](#ページの置き場artifact-shelf)と[メッセージの記録](#メッセージの記録message-records)）。切り替えの前の volume（`castlist-data`・`pagetray-data`）は 2026-11-26 に消したので、1.0.0 より前のバージョンには戻せない。この repo の roster も、1.0.0 からの API だけを話す。

## 図を描く道具（Archify）

文書の図を Archify で描くメンバーの命令（`roster figure embed`・`roster figure shot`）は、roster を動かす環境に置いた Archify を使う。置くのは `roster figure setup`（どのメンバーが打ってもよい。置いてあれば何もしない）。初めてと、`.archify-version` を上げる PR を merge した後に 1 度打つ。GitHub からバージョンを固定して取り、commit を確かめて `$XDG_DATA_HOME`（無ければ `~/.local/share`）の `roster/tools/archify/<commit>/` に置く。前の setup が途中で殺されて残した一時の folder（`.tmp-*`）は、次の setup が消す（[開発](/development/#archify図を描く道具とのつなぎ)）。`roster figure shot` は Chrome（`/Applications/Google Chrome.app`。在り処が違えば `$ROSTER_CHROME`）を、下の `roster chrome` と同じオプションで起こす。

## Blender の MCP（HUMAN の画面の Blender）

Visual Designer が、HUMAN の画面の Blender で開いた作品の写しを、公式の Blender MCP（`blender-mcp`。[公式の repo](https://projects.blender.org/lab/blender_mcp)）で問い、一手ずつ直す（AI-136）。roster の設定の `mcp.blender` が宣言し、Director が `roster assign <Key> --role visual-designer --mcp blender` で許したメンバーにだけ渡る（`optIn`・`roles`。[設定](/configuration/#メンバーに渡す-mcp-の-servermcp)）。Visual Designer の手順は skill の「3a」、guard の見張りは、[メンバーのあいだの決まりの「guard」](/protocol/#guard)にある。

- **入れる物（DevOps Engineer メンバー。1 度）**: MCP の server は、公式の repo の commit `dbbf836` の `mcp/`（バージョン 1.0.2）を `uv tool install` で入れる（head を追わない。バージョンを上げるのは別の課題）。`scripts/blender-mcp` は uv の tool の置き場（`uv tool dir` と同じ決め方: `$UV_TOOL_DIR`・`$XDG_DATA_HOME/uv/tools`・`~/.local/share/uv/tools` の順）の `blender-mcp/` のバージョンが 1.0.2 の時だけ、繋ぐ先を `BLENDER_MCP_HOST=127.0.0.1`・`BLENDER_MCP_PORT=9876` に決めて `blender-mcp --transport stdio` を起こす（入っていない・バージョンが違えば訳を出して 1 で終わる）。Blender の add-on は、同じ commit の `addon/blender_mcp_addon/` から作った extension の zip を、作品の folder の外の決まった置き場に置き、sha256 を記録する。組織の設定の `mcp` に、守りだけの項 `blender`（roster の設定と同じ `deny`）を足す（`roster infra diff`・`roster infra adopt --mcp blender --from <roster の folder>`）。
- **確かめ**: `uv tool list` で `blender-mcp v1.0.2`（公式の `mcp/pyproject.toml` の package の名とバージョン）が出て、`roster mcp check --with-opt-in` で `blender` が「つながる」（MCP の server が起き、initialize に答える。Blender の待ち受けは要らない）。
- **消す道具**（`deny`）: `*_for_cli` の 6 つ（MCP の server が heavy run の外で `blender --background` を起こす）と `render_viewport_to_path`・`render_thumbnail_to_path`（HUMAN の画面の Blender で描く）。描きは CLI の `roster heavy run` に残す。
- **HUMAN の手**: add-on を入れるのは 1 度（待ち受けが勝手に始まらない順で入れ、Auto Start を切り、Host を `127.0.0.1` にする）。使うたびに、Director が頼んだ `work/` の写しを開いて待ち受けを始め、済んだら止める。待ち受けには認証が無いので、使う間だけにする。手順は Director が HUMAN に確認のページで出す。

## 手元で起こす Chrome（roster chrome）

メンバーが手元で Chrome・Chromium を起こす道は `roster chrome` 1 つ。Chrome をそのまま起こすと、Chrome が macOS の keychain（「Chrome Safe Storage」など）を読もうとし、HUMAN の画面に keychain のパスワードを求めるダイアログが出る（2026-11-28。台帳 #402・#403・#404）。`roster chrome` は、いつも次のオプションをメンバーの引数の前に付ける: `--use-mock-keychain`・`--password-store=basic`（keychain を読ませない）、`--no-first-run`・`--no-default-browser-check`（初めの画面と「既定のブラウザ」の問いを出さない）。メンバーが `--headless` を書かず、`--headed` でもなければ `--headless=new` も付ける。

| 命令 | すること |
|---|---|
| `roster chrome run [--bin …] [--profile <dir>] [--timeout <秒>] -- <Chrome の引数>` | 前で動かし、終わるまで待つ（`--screenshot=<png>`・`--dump-dom` の撮り）。Chrome の出力と終了コードを返す。`--timeout`（既定 60 秒）を過ぎたら止めて 1 で終わる |
| `roster chrome shot [--bin …] [--headed] [--wait <秒>] [--size <幅>x<高さ>]… [--out <folder>] [--timeout <秒>] -- <Chrome のオプション>… <URL>…` | 頁を開いて待ってから撮る（描き続ける画面・WebGPU の図。local-102）。URL×大きさ（既定 1280x800）の全ての組を、1 回 6 枚・5 分まで（`--timeout` で短くだけできる）。`--wait` は 1〜60 秒（既定 15。大きさを替えた後は 2 秒）。口 0 で新しい process group に起こし、`DevToolsActivePort` の browser の道に WebSocket で繋ぐ（HTTP の `/json/*` は使わない。`--remote-debugging-port`・`--remote-debugging-pipe` は断る）。撮り終えたら group ごと片付けて 0 で終え（止めた回と記さない）、写しの path を 1 枚 1 行で出す。開けなかった頁（`Page.navigate` の `errorText`）は撮らずに 1 で終える。`--profile` は受けない（profile の名が下の形にならず、見回りの外になるため）。profile は `roster-shot-<Key>-<回の id>-…` で、roster が殺されて残った Chrome は TPM 側の見回りが止めて台帳に書く。撮りの数えは口に依らない（下の「撮り」） |
| `roster chrome start [--bin …] [--profile <dir>] [--port <n>] -- <Chrome の引数>` | 裏で起こし、pid・CDP の URL（`http://127.0.0.1:<口>`）・profile・log を出す。口は既定で Chrome が選ぶ（`--port 0`）。`--port` が無く、Chrome の引数に `--remote-debugging-port=<n>` を書いていれば、その口を使う。TPM メンバーが口の帯を分けた時は `--port` で帯の中を書く。`--minutes <分>`（既定 10・120 まで）の後に roster が止める（下の「時限」） |
| `roster chrome list` | 自分の Key が `start` で起こし、まだ動いている物と、止める時刻（前のバージョンで起こした物は「時限無し」） |
| `roster chrome stop <pid>…` | `start` で起こした物だけを止める。SIGTERM の後 5 秒で居なくならなければ SIGKILL。親が居なくなってから、command line に profile の path を持つ残り（path の後ろが `/`・空白・終わりの物だけ。Renderer・GPU の helper など）を pid で止め、roster が作った profile と log を消す |

- **起こす Chrome**（`--bin`）: 既定は `$ROSTER_CHROME`、無ければ `/Applications/Google Chrome.app`。`.app` の path は中の実行の file に読み替える。`for-testing` は、puppeteer が `~/.cache/puppeteer/chrome/` に置いた Chrome for Testing のいちばん新しいバージョン（`for-testing@156` でバージョンの頭を絞る）。Chrome の仲間（Google Chrome・Chrome for Testing・Chromium・chrome-headless-shell・Microsoft Edge・Brave Browser など）でなければ断る。
- **profile**: `--profile` が無ければ、一時の folder（`$TMPDIR/roster-chrome-<Key>-XXXX`）を作り、`run` は終わりに、`start` は `stop` で消す。`--profile` で渡した folder は消さない。動いている process が使っている folder を `--profile` で渡すと断る（新しい Chrome は前の Chrome に渡して直ぐ終わり、片付けが前の Chrome を止めるため）。オプションの検査は一時の folder を作る前にするので、断った時に folder は残らない。
- **使わせないオプション**（断って、訳を出す）: `--password-store=` の basic 以外の値、Chrome の引数の `--user-data-dir`（`--profile` で渡す）と `--profile-directory`、loopback の外の `--remote-debugging-address`、`--headed` とメンバーの `--headless` の両方、`--port` と違う値の `--remote-debugging-port`。`--profile` が（symlink を解き、大小を分けずに比べて）`~/Library/Application Support/` の下なら断る（HUMAN のふだんのブラウザの profile）。Chromium は 1 本の `-` のオプション（`-password-store=keychain`）も同じオプションとして受けるので、`-` 1 本で始まるオプションは `--` の形に揃えて見て、揃えた形を Chrome に渡す。`--port` は 0〜65535、`--timeout` は 1 以上の整数。
- **記録**: `start` は state の `chrome.jsonl` に起こした行（止める時刻 `until`・時計の pid `timer` を含む）を、`stop`・`expire`・`roster close`・見回りは止めた行を足す。「まだ動いている」は、止めた行が無く、pid が居て、その command line に起こした時の profile がある物（`list` と `stop` は同じ判じ方をする。pid が使い回されていても当てない）。
- **口の知り方**: 口 0 なら、Chrome が profile に書く `DevToolsActivePort` から読む。起こす前に残った file を消し、起こした時刻より新しい file だけを読む（前に落ちた Chrome の口を読まない）。口を決めた時は、Chrome はこの file を書かないので、log の、起こす前の大きさより後ろに出た `DevTools listening on ws://…:<口>/` の行から読む。10 秒で口が開かなければ、止めて片付け、log の終わりを出して誤りにする。
- **時限**（t-qsn6・台帳 #2723）: `start` は、Chrome を起こして記録した後に、裏の時計を 1 つ起こす（detached の `/bin/sh` の `sleep`。時が来たら roster の内の命令 `expire`（`chrome` の下。help に出さない。引数は pid と起こした時刻）に替わる）。`expire` は、記録の pid と起こした時刻が合い、まだ動いている物だけを `stop` と同じ手で止める（もう止めた・pid が使い回された物は何もしない）。既定は **10 分**（共通の DevOps の値）で、今までの使い方（25〜30 分）より短い。長く使う撮り・e2e は、起こす時に `--minutes` を書く。止める時刻は `start` の出力と `list` に出る。時計は、消えない state の folder で、絶対の path の `roster` を、同じ state を読む `ROSTER_STATE` を渡して打ち、出力と誤りを state の `chrome-expire.log` に足す。記録に時計の pid（`timer`）を持ち、`stop`・`roster close` で止めた時は時計も止める（command line の印を照らしてから、時計の process group ごと）。
- **止め忘れの受け**（t-qsn6・台帳 #2723。t-nast の `start` の Chrome が約 27 時間残り、CPU を 4 つ分使った）: `roster close`（と子のメンバーの片付け）は、閉じるメンバーの Key が `start` で起こし、まだ動いている物を `stop` と同じ手で止め、出力に `Chrome を止めた: pid N` を出す（止められなくても閉じる）。TPM 側の命令（名乗る時・送る時。5 分ごと。範囲は届かない頼みの見回りと同じ）が、残った Chrome を見回る:
  - 起こした Key があり、その Key が名簿に無い物: 止め、止めてから台帳に書く（tag `chrome-left-running`。組織の見回りだけ）。
  - 起こしてから 2 時間を越えた物（Key が名簿に居る・Key が無い。HUMAN の terminal と TPM 側の行の起こしは Key が無い）: 止めない。台帳に 1 度書き、見回りを打った命令の出力に、止めるよう伝える手の 1 行を出す（部下の TPM メンバーは自分の班の Key だけ。Key の無い物は組織の見回り）。
  - Archify の Chrome（profile `archify-visual-check-profile-*`）で、Chrome の仲間の process の組みのうち本体（組みの外に親を持つ物）が全て親 1（孤児）の物: 本体を止め、残りを片付け、`$TMPDIR` の直下の profile の folder を消し、台帳に書く（組織の見回りだけ。本体がまだ Archify の子なら、親 1 の helper があっても止めない）。ふだんは Archify の起こし役の見張りが止める（[開発](/development/#archify図を描く道具とのつなぎ) の「Archify が起こす Chrome」）。この行は見張りが落ちた時の受け。
  - `$TMPDIR` の直下の、使う process の無い、1 時間より古い `archify-visual-check-profile-*` の folder: 消す（台帳には書かない。組織の見回りだけ）。
- puppeteer・playwright は 2 つのオプションを既定で付けるので、e2e や BrowserHive の撮り（container の Chromium に繋ぐ）は `roster chrome` を通さなくてよい。`ignoreDefaultArgs` は使わない。

## 手元の builder（buildkit）

メンバーが手元で image を build する時に、Apple Container の `container build` が使う container（名は `buildkit`）。roster を動かす環境に 1 つで、並べて動いているメンバーが全て同じ物を使う。止める・消す・作り直すと、ほかのメンバーの build が途中で落ちる。この repo の `.claude/roles/config.jsonc` が、環境 `builder` を「TPM に相談」の手続きで宣言している（変えてよいのは DevOps Engineer メンバーだけ）。

| 命令 | guard |
|---|---|
| `container build …`（下のオプションの無い物）・`container builder status`・`container logs buildkit` | 止めない（どのメンバーも打つ） |
| `container builder start`・`stop`・`delete`・`rm`、container の名を名指す `container stop`・`kill`・`delete`・`rm buildkit`、`--name buildkit`・`--name=buildkit` | DevOps Engineer メンバーだけ。`roster infra run builder -- <命令>` で打つ |
| builder を作り直すオプション（`-c`・`--cpus`・`-m`・`--memory`・`--ssh`・`--dns`・`--dns-domain`・`--dns-option`・`--dns-search`・`--debug`）か、頭の代入の `NO_COLOR=`・`BUILDKIT_COLORS=` を付けた `container build` | DevOps Engineer メンバーだけ（`cli/src/guard-builder.ts`。2026-12-25 t-tcje）。値は見ない |

- `container build` は、builder が止まっていれば自分で起こす（Apple Container 1.8.0）。だからメンバーは `container builder start` を打たない。host を起こし直した後も、初めの build が起こす。
- **作り直す条件**（Apple Container 1.8.0 の `Sources/ContainerBuild/Builder+Start.swift` の `start()`。`container build` も `container builder start` も、打つたびにこれを通る）: 動いている builder（止めてある builder も）と、この打ち方の次のどれか 1 つでも違えば、builder を止めて消し、作り直す。作り直すと BuildKit の cache（builder の container の中にある）が消え、並んで走るほかのメンバーの build が落ちる。

  | 比べる物 | この打ち方の値の出どころ |
  |---|---|
  | CPU・メモリ | オプション `-c`・`-m`。無ければ container の設定の `[build] cpus`・`memory`（バイトにして比べるので、`4096M` と `4096mb` は同じ） |
  | ssh の転送 | オプション `--ssh default`（`SSH_AUTH_SOCK` が在る時だけ転送する）。転送して起きた builder は、オプションの無い build で作り直される |
  | DNS | オプション `--dns`・`--dns-domain`・`--dns-option`・`--dns-search`。無ければ設定の `[container]` の DNS |
  | debug | オプション `--debug`。無ければ設定の `[build] debug` |
  | 色の環境変数 | `NO_COLOR`・`BUILDKIT_COLORS`（打った process の環境の物） |
  | builder の image | 設定の `[build] image`（container のバージョンを上げると替わる。バージョンを上げた後の初めの build は、作り直しを避けられない） |

- **builder の大きさが決まる所**: container の設定の `[build]`（`memory = "4096mb"`・`cpus = 2`。2026-12-25 に 2048 MB から上げた）。file は 2 つで、CLI は打つたびに、appRoot の写し（`container system start` の時だけ `~/.config/container/config.toml` を写した物）と、install の folder の `/opt/homebrew/etc/container/config.toml` をこの順に読む（先が勝つ）。2 つに同じ中身を置くので、仕組みを起こし直した後も値は変わらない。今の値は `container system property list` の `[build]` で、今の builder の大きさは `container inspect buildkit` で見る。
- **同じ値に保つ物**: container-compose（1.3.1）は、build のたびに `--cpus`（service の `deploy.resources.limits.cpus`、無ければ 2）と `--memory`（`deploy.resources.limits.memory`、無ければ 2048MB）を必ず渡す（`mem_limit` は build に使わない）。compose の build は compose の process の中で動くので、guard には見えない。だから compose で build する service には、設定と同じ値を `deploy.resources.limits.memory` に書く（web-capture の capture-ledger の `x-build-deploy` の 4096MB と、chromium-server-docker の chromium）。値の無い compose の file（設定を上げる前に切った branch の物など）で build すると、2048 MB に作り直す。
- **メンバーは `container build` に上のオプションと環境変数を付けない。** guard が DevOps Engineer メンバーのほかを止め、訳に「外して打つ」を出す。同じ値のオプションは作り直さないが、オプションを外した build と同じ働きなので、値は見ずに止める（同じ値かを読むには、上の設定の file 2 つの重なりと大きさの字の読みを guard に写す要があり、写しがずれると作り直すオプションを通す）。見る所は環境の当て方と同じ（`sh -c`・`eval`・here-document の本文の置き換えの中・`timeout`・`sudo` などの前置きの後ろ・`roster infra run <環境> --` の後ろ。束ねた短いオプション `-qm`・`-m4g` も）。ssh の先で打つ build は宛先の builder を使うので見ない。すり抜ける物: export した環境変数と、親から継いだ環境変数・外の命令に付けた代入（`NO_COLOR=1 sh -c '…'`）・script・npm の script・compose の中の build。builder の大きさ・ssh の転送・DNS を変える要があれば、`roster ask devops` で頼む。
- **大きさを変える時**（DevOps Engineer メンバー）: 先に【ask-tpm】で、build の無い窓を決めてもらう（ほかの project の compose の値も替える要があるため）。窓の中で、設定の file 2 つと compose の値を続けて揃える（片方だけを替えて build が流れると、オプションの無い build と compose の build が交互に作り直す）。その後、`container inspect buildkit` の `startedDate` を控え、オプションの無い build と compose の build を 1 度ずつ流して、どちらの後も `startedDate` が同じで、新しい大きさであることを見る。
- 起こし直す（中から名前が引けないなど）のは DevOps Engineer メンバーで、先に【ask-tpm】で何が止まるか（その間の build）を送る。`roster infra run builder -- container builder stop` の後に `roster infra run builder -- container builder start`。オプションを付けずに起こすと設定の大きさになる。

## CPU の割り当て（roster heavy）

CPU負荷が高い試しの前の名は「重い試し」（t-9eh8 まで）。CPU の割り当て（置くは「割り当てる」）の前の名は「許しの枠」「枠」「許し」（local-8 まで。命令の名とオプション・記録の file の行の形は前のまま）。状態の字の頭「割り当て待ち（…）」の前の名は「許し待ち（…）」。

CPU負荷が高い試し（負荷の試し・CPU負荷が高い build など）は、roster を動かす環境で同時に 1 人だけが流す（軽い割り当て（`--light`）だけは、別の Key の軽い割り当て 1 つと重ねてよい。下の「軽い割り当て」）。割り当てるかを判じるのは DevOps Engineer メンバーで、線の値とCPU負荷が高い試しの一覧は、メンバーの決まり（`skill-sets/core/.claude/skills/_shared/protocol.md` の「roster を動かす環境の負荷」）にある。割り当ての記録は、その環境に 1 つの file（`~/.local/state/roster/load-permits.md`。どの project の DevOps Engineer メンバーも同じ file を使う）で、`roster heavy` が読み書きする。

| 命令 | すること |
|---|---|
| `roster heavy permit <メンバーの Key> --what "<何を>" --minutes <分> [--start <始まり>] [--holds-pushes] [--raw] [--light] [--pair] [--kind <種>] [--runs <回>] [--per30 <回>] [--ask <id>\|--no-ask]` | DevOps Engineer メンバーだけが打てる。`--light` で軽い割り当ての印を付ける（種の欄が要り、種は cargo・vitest・playwright・shot だけ。shot は撮り（`roster chrome run`）だけの割り当てで、撮りは回数に数えず、shot と playwright の軽い割り当ては重ねない。local-91 の B-2。`--raw`・`--holds-pushes` とは並べない。行の「何を」と欄の間に `\| 軽い` と書く。前のバージョンの roster は印を「何を」の続きに読み、重い割り当てとして重ねない）。`--pair` で名指しの割り当ての印を付ける（種の決まりは `--light` と同じ。`--light`・`--raw`・`--holds-pushes` とは並べない。行の同じ所に `\| 名指し` と書く。下の「名指しの割り当て」。local-91 の C）。軽い割り当ては、別の Key の軽い割り当て 1 つと時刻を重ねて書ける（3 つ目・重い割り当て・始まりの秒が同じ割り当てとは重ねない。2 つ目は、鍵の中で読んだ 1 分の load が 20 未満の時だけ書き、20 以上なら何も書かずに 10 で「環境が混んでいる」を出す。下の「軽い割り当て」）。`--kind`（cargo・vitest・playwright・image・script・blender・shot。container は image と読む。繰り返すか `,` で並べる）・`--runs`（割り当ての内の全部の回。1〜99）・`--per30`（流す時刻から 30 分さかのぼる窓の内の回。1〜99・`--runs` 以下）で、種と回数の欄を書く（下の「手で流す重い命令」の 76。行の「何を」の直後・印の前に `\| kind=cargo runs=15 per30=8` と書く。前のバージョンの roster が印を読み落とさないため。軽い割り当ての印だけは「何を」と欄の間に置く: `… \| 何を \| 軽い \| kind=cargo runs=2`）。欄の読めない行（`runs=1５` など）は読めない行になり、その Key は割り当てが無い扱いになる（`roster push` は読めない行を飛ばして読み、待たない。push 1 回に 1 度、1 行で知らせる。[push の前の確かめ](#push-の前の確かめroster-push)）。`--raw` で、素で打つ印を付ける（下の「手で流す重い命令」。`roster heavy run` が落ちて流せない時の逃げ道）。`--holds-pushes` で、push を待たせる印を付ける（下の「行の形」。割り当てが始まってから終わるまで、ほかのメンバーの `roster push` は確かめを流さずに待つ。[push の前の確かめ](#push-の前の確かめroster-push)）。`--start`（UTC。無ければ今）から `--minutes` 分の割り当てと、時刻の重なる割り当てが無ければ 1 行書く（終了コード 0）。在れば何も書かずに、重なる行と、同じ長さの割り当てが入るいちばん早い始まりを出す（10。軽い割り当ては、別の Key の軽い割り当て 1 つとなら重ねて書く。上の `--light`）。前の割り当てのいつまでと次の割り当ての始まりが同じなら、重ならない。今より前と、24 時間より先の `--start` は断る。いつまでが過ぎた行は、書く時に消す。記録の読めない行は飛ばして読み（空きは読めた行だけで見る）、書く時も記録に残し、出力の終わりに `割り当ての記録（<path>）の読めない行 <N> つを飛ばして読んだ（初めの行: …）` の 1 行を出す（初めの行は 120 字で切る。`roster heavy end`・`roster heavy cancel` も同じ。2026-12-31 local-35。前は読めない行が在る間は何も書かずに止まり、直されるまで割り当てを書けなかった）。`--minutes` は 1〜60 |
| `roster heavy hold <メンバーの Key> --what "<何を>" --until <頼み直す時刻>` | DevOps Engineer メンバーだけが打てる。load が高くて待たせる時の「答え:」の行を作る（記録は書かない）。今の load を添え、線（50）の下でも断らずにそう 1 行添える（待たせるかは DevOps Engineer メンバーが判じる） |
| `roster heavy list` | 過ぎていない割り当て（先の割り当ても。いつまでを過ぎても内の回が流れていて空いていない割り当ても）・1 回の上限を越えて流れ続けている回・今の 1 分の load を出す（読むだけ。誰でも打てる） |
| `roster heavy drop-bad --line "<行>"` | DevOps Engineer メンバーだけが打てる。割り当ての記録の読めない行のうち、字の合う 1 つを鍵の中で消す（字は `roster heavy list` の「読めない行」から写す。行の終わりの空白は見ない。読めた割り当ては過ぎた物も残し、行は命令の形で書き直す（`permit`・`end`・`cancel` と同じ。別の名の種 `container` は `image` になる）。合う行が無ければ何も書かない。local-35） |
| `roster heavy mirror [on\|off] [--url <URL>]` | 割り当てと流した回の記録の写しを、resource-scheduler（CPU の割り当てのサービス）へ送る印を置く・外す・今を見る（下の「写しを resource-scheduler へ送る」）。`on`・`off` は DevOps Engineer メンバーだけが打てる。後ろに何も書かなければ誰でも打てて、控えを送ってから、送った数・断られた数・残りを出す |
| `roster heavy path [service\|manual] [--stopped] [--records <file>]` | 割り当てと流した回を誰が判じるか（道）を見る・切り替える。何も書かなければ今を見る（誰でも）。`service`・`manual` は DevOps Engineer メンバーだけ（下の「道を切り替える」） |
| `roster heavy withdraw` | サービスの道の間だけ。自分の Key の、待っている割り当ての頼み（列で待つ頼み・DevOps Engineer メンバーの判じを待つ頼み）を取り下げる（名簿の Key を持つメンバー） |
| `roster heavy asks` | サービスの道の間だけ。resource-scheduler の頼みの列で待つ頼み（頼んだ順。DevOps Engineer メンバーの判じを待つ頼みも）を、id・Key・何を・訳つきで出す（読むだけ。誰でも打てる。下の「頼みの列と自動の範囲」） |
| `roster heavy scope [set <オプション…>]` | サービスの道の間だけ。自動で割り当ててよい頼みの形（範囲）と、自動を効かせているかを見る（誰でも）。`set` は DevOps Engineer メンバーだけが打てて、書いた欄（`--kinds`・`--max-minutes`・`--max-runs`・`--max-per30`・`--load-below`・`--poll-seconds`・`--keeper-wait-minutes`）だけを替えて範囲を置く |
| `roster heavy auto [on\|off]` | サービスの道の間だけ。自動の割り当てを効かせているかを見る（誰でも）。`on` で戻し、`off` で止める（DevOps Engineer メンバーだけ。共有の環境の切り替え） |
| `roster heavy run -- <命令…>` | メンバーが手で流す重い命令を、メンバーの側の線に当ててから流し、記録に残す（下の「手で流す重い命令」） |
| `roster heavy runs [--key <Key>] [--since <分>] [--slot <始まり>] [--json]` | `roster heavy run` が流した記録（と `roster push` の重い種の確かめの回。行は `push`。[push の前の確かめ](#push-の前の確かめroster-push)）を Key ごとに読む（読むだけ。誰でも打てる。既定は 60 分の内。`--slot` はその始まりの割り当ての内の回だけ） |
| `roster heavy end <メンバーの Key> --from <始まり>` | DevOps Engineer メンバーだけが打てる。Key と始まりの両方が合う、始まった割り当ての行だけを消す（流すメンバーが早く止めた時・始めずに割り当てを返した時）。合う行が無ければ記録を書き替えず、その Key の今の行を出す |
| `roster heavy cancel <メンバーの Key> --from <始まり>` | DevOps Engineer メンバーだけが打てる。約束した先の割り当てを取り消す。Key と始まりの両方が合う、始まる前の割り当ての行だけを消す |
| `roster heavy return [--from <始まり>]` | 流すメンバーが、自分の割り当てを返す（AI-130 の段 7。名簿の Key を持つメンバーが、自分の Key の割り当てだけ）。始まった割り当ては終えた物（`end`）、始まる前の割り当ては取り消した物（`cancel`）として行を消す（消し方も写しも、DevOps Engineer メンバーの `end`・`cancel` と同じ）。`--from` が無ければ、始まった割り当てが 1 つの時だけ、それを返す（始まる前の割り当ては、名指した時だけ）。内で始めた回がまだ流れている間は返さない（1 で終わり、流れている回を出す）。返す物が無ければ、何も消さずに訳を出す |

- **同時に 1 人の守り方**: `permit`・`end`・`cancel` は、記録の隣の鍵（`load-permits.lock`。`cli/src/owned-lock.ts` の、持ち主の印を持つ folder）を取ってから、読む・確かめる・書くを 1 手でする。project ごとの DevOps Engineer メンバーが同じ時に打っても、重なる割り当てを書けるのは 1 人（軽い割り当ては、軽い割り当て 1 つと重なる 2 つ目を書けるのが 1 人。3 つ目は書かない。手で書いていた間は、読むのと書くのの間に鍵が無かった。t-u523）。鍵を持つのは読み書きの間だけで、持ち主の process がもう居ない鍵は取り直す。初めの 1 回で取れず、5 秒を過ぎたら、何も書かずに 1 で終わる（打ち直す）。
- **いつまでの後**（AI-130 の段 7。`cli/src/heavy-hold.ts`）: いつまでは「新しく回を始めるのを止める時刻」。いつまでが過ぎた時に、その割り当ての内で始めた回（`roster heavy run`・撮り）がまだ流れていれば、割り当ては空かない: `permit` は重なる割り当てを置かず（入るいちばん早い始まりは、遅くても空く時刻）、記録の行も残し、次の割り当ての内の回は始めずに待ち（`roster heavy run` が 30 秒おきに見直して 10 分まで。空かなければ 75。割り当ての内の撮り `roster chrome run` も同じ間で待つ。素で打つ印の割り当ての内で素で打つ命令は、guard が待てないので、待たせずに通す）、push を待たせる印も効いたまま、軽い割り当ての重なる相手にも数える。回が終われば、その時に空く。流れているかは、流した heavy run の process が居るかで見る（終わりの行が無くても、その process が居なければ空ける）。空けないのは、回の始まりから種ごとの 1 回の上限まで（軽い割り当ての内の回 5 分 15 秒・Blender の回 10 分 15 秒・ほか 60 分。15 秒は止まりきる猶予）。上限を越えて流れ続ける回は割り当てを空け、`permit`・`list` の出力に「1 回の上限を越えて流れ続けている回」として出す（DevOps Engineer メンバーが、固まっていないかを確かめる）。手で空けるなら `roster heavy end <Key> --from <始まり>`（空いていない行も消せる）。組み終えて自分の binary を流しているだけの `cargo run`（起こしたままの server）は、流れている回に数えない。いつまでが過ぎるまでは今までどおりで、先の割り当ては、いつまでの直後から置ける（resource-scheduler の芯は、いつまでの前から「回の始まり＋上限」まで空けないと読む。ここは違う）。
- **`end` が Key だけで消さない訳**: 「止めた」の知らせは遅れて届くことがある。前の割り当てが過ぎた後に同じ Key の次の割り当て（同じメンバーの次の割り当て・別の project の同じ Key）が書かれていると、Key だけで消せば後の割り当てが消え、次の頼みが通ってCPU負荷が高い試しが重なる。いつまででも名指さない: 早く消した後に置き直した割り当ては、前の割り当てと同じいつまでになりうる。始まりは割り当てごとに違う（割り当ては重ならず、今より前の始まりは書けない）ので、これが割り当てを名指す。`permit` が始まりを出し、DevOps Engineer メンバーの答え・TPM メンバーの中継・流すメンバーの「止めた」の知らせが、その字を運ぶ。`end` には運ばれた字を使い、`list` の今の行から写さない（今の行は、後の割り当てのことがある）。
- **`end` と `cancel` を分ける訳**: 取り消した先の割り当ては、同じ Key・同じ始まりで約束し直せる。1 つの命令で消すと、遅れた取り消しの打ち直しが、始まった後の（流している最中の）割り当てを消し、別の頼みが通って重なる。分ければ、消えうるのは始まる前の割り当てだけで、流すメンバーが始まりの時刻に `roster heavy list` を見て気づく。
- **答えの行**（t-9eh8）: `permit`・`hold` は、出力の頭に「答え:」の 1 行を出す（割り当てる・割り当てる（先の割り当て）・順番待ち（前の割り当てと重なる）・環境が混んでいる。どれも「HUMAN の手: 要りません（判じるのは DevOps）」で終わる）。DevOps Engineer メンバーはこの行を【done】の要点に写し、TPM メンバーはそのままメンバーへ返す。頼むメンバーは `roster ask devops --heavy "<何を>" --minutes <分> [--stops "<待つ間に止まる物>"] --why "<なぜ>"` で頼み（本文を決まった形で作り、状態を「割り当て待ち（返事待ち）」にする）、「待つ」の答えを受けたら `roster wait heavy "<何を>" --queue|--load --until <時刻>` を打つ（状態の字は「割り当て待ち（順番待ち）: …」などで、回答待ちの頭を付けない。待ちの種類は other で castlist に送られる）。状態の字の頭（`cli/src/protocol.ts` の `HEAVY_WAIT`）は lightboard が読んで印を出すので、替える時は lightboard も揃える。
- **命令が判じない物**: 割り当てるか・待たせるか（`permit`・`hold`）の load の線は、命令は見ない。今の load を出すだけで、今からの割り当ては DevOps Engineer メンバーが、先の割り当ては流すメンバーが始まりの時刻に判じる。`roster heavy run` が当てるのは、メンバーが自分に当てていた線（始める 50・短い物の線・同時 1 本）だけ（下の「手で流す重い命令」）。
- **行の形**: `- <始まり（UTC）> 〜 <いつまで（UTC）> | <project> | <メンバーの Key> | <何を>`。push を待たせる印の付いた割り当ては、終わりに ` | push を待たせる` が付く（2026-12-27 t-7pju。前のバージョンの roster は、これを「何を」の続きに読み、書き直す時もそのまま残す）。素で打つ印の付いた割り当ては ` | 素で打つ` が付く（2 つとも付く時は ` | 素で打つ | push を待たせる` の順。t-mjns）。`permit`・`hold` の `--what` は、欄の区切りと印の区切りに使う ` | `（前後に空白の縦棒）を含む字を断る。project は、命令を打った project の folder の名。時刻は UTC を明示した形（`2026-12-23T14:00:00Z`）だけを読む（`Z` の無い字は、その環境の時刻帯で読まれて 9 時間ずれるため）。`- ` で始まるのに形の違う行（時刻が UTC の形でない・実在しない・いつまでが始まりより後でない行も）は読めない行で、`permit`・`end`・`cancel` は飛ばして読み、書き直す時も記録に残し、出力の終わりに 1 行で知らせる（2026-12-31 local-35。前は何も書かずに止まり、直されるまで割り当てを書けなかった）。止まらないので、割り当てたかは今までどおり終了コードと頭の「答え:」の行で見る。空きは読めた行だけで見るので、読めない行が本物の割り当てなら、それと重なる割り当てを書きうる。片付けは file を手で書かず `roster heavy drop-bad --line '<行>'` で消す（鍵の中で消すので、手で読み直してから保存するまでに別の命令が書いた割り当てを消さない。local-35 の review-1）。流している最中の割り当て（始まりが今より前）だった行は消さずに、頼んだメンバーと終わりの時刻を TPM メンバーに確かめ、試しが終わるまで残す（始まった割り当ては同じ始まりで置き直せず、今から置き直すと end の始まりと回数の数えが前の割り当てに結び付かない。local-35 の review-2）。始まる前の約束だった行は、元の Key・何を・始まり・長さ・欄を控えてから消し、同じ始まりの `--start` で `permit` を打ち直して終了コードを見る（10 で置き直せなければ、TPM メンバーに知らせて頼んだメンバーへ伝えてもらう）。

### 手で流す重い命令（roster heavy run）

`roster heavy run -- <命令…>`（t-mjns の段 1）は、メンバーが push の外で手で流す重い命令を、メンバーの側の線（[メンバーのあいだの決まり](/protocol/)の「roster を動かす環境の負荷」）に当ててから流し、流した物を記録に残す。人の手でしていた数え（流す前の load・ほかの cargo・30 分の回数・流した数の書き出し）を、命令に移す。割り当てる・待たせるの判じは、今までどおり DevOps Engineer メンバーの `permit`・`hold` に残る（道具は「流さない」向きにだけ判じる）。

- **流してよい命令の型**（`cli/src/heavy-kind.ts`）: cargo の build を伴う命令（`test`・`clippy`・`build`・`check`・`run`・`doc`・`bench`・`nextest`・`install`・`llvm-cov`・`fuzz` と略名。roster push の数えと同じ表）と、中で rustc の build を流す `wasm-pack build`・`trunk build`・`maturin build`・`maturin develop`（種 cargo）・vitest（`npx`・`pnpm exec`・`pnpm test`・`npm test`・`pnpm run test` の形も）・`playwright test`・`container build` と、docker・podman の `build`・`buildx build`・`image build`・`builder build`・`compose build`・`compose up|run|create --build`、`docker-compose`・`podman-compose` の同じ形（種 image。DevOps Engineer メンバーの判じ。local-5）・`--background`（`-b`）を前に書いた Blender（種 blender。下の「Blender」。local-33）。`trunk serve` は型に入れず、heavy run も guard も断る（下の「guard の止め」）。repo の設定の `heavy.scripts` に並べた script（[設定](/configuration/#手で流す重い命令と撮りの数えheavy)）も。型に当たらない命令は断る（heavy run は guard を通らずに子を動かすので、何でも流す口にしない）。`sh -c '<字>'` は、中が単純な命令 1 つの時だけ受ける。guard は、`roster heavy run --` の後ろの命令にも今の規則を全て当てる（素の `git push`・`pkill`・AI の CLI・merge の直打ち・builder を作り直すオプションの付いた `container build` などは止まる）。
- **線**（値は `cli/src/heavy.ts` の `LOAD_LIMIT` の隣。持ち主は DevOps Engineer メンバーで、替える時は protocol.md と同じ PR で替える。試験が protocol.md の字と照らす）:
  - ほかの同じ種（cargo・vitest は ps の根と記録の流れている回、ほかの種は記録の流れている回）が 1 本以上流れていれば、`roster push` と同じく 30 秒おきに数え直して 10 分まで待ち（待つ行に相手の Key と命令か、pid と command line を出す。訳が変わった時だけ出し直す）、空かなければ 75 で断る（`roster wait heavy … --queue` の打ち方を出す）。playwright は、Chrome を起こすほかの物（流れている撮りの回と、host の全ての組織の `roster chrome start` の生きている Chrome）が在れば、同じく待って 75 で断る（Chrome は撮りと playwright を通じて同時に 1 つ）。ps の数えは push と同じで、組み終えて自分の binary を流しているだけの `cargo run`（子に rustc・build script が居ない物）は数えない。記録の流れている回の `cargo run` も、その heavy run の子孫に組む process が居る間だけ数える（heavy run で起こしたままの server で、ほかの手の cargo を待たせない。始まりから 30 秒の内は、組み始める前でも数える）。`cargo run` は、子の間 2 秒おきに ps を見て、組んだ binary が起きた秒（heavy run の子が cargo から binary に替わったか、cargo の子に組む process・取り寄せの道具でない process が出た秒）を終わりの行の `built` に残し、長さの覚えはその秒を使う（binary が起きた回は、server を signal で止めても、port の塞がりや panic で 0 でなく終わっても組めた回と見る。起きる前に止めた・組む誤りで落ちた回は `built` が無く、終了コードで見る）。
  - 自分の Key の始まった割り当ての内なら、1 分の load が 50 以上で 75 で断る（`--load` の打ち方を出す）。軽い割り当てが重なる間は、この断りより先に、load 20 以上なら 30 秒おきに 10 分まで待つ（下の「軽い割り当て」）。
  - **割り当ての種と回数**（t-mjns 段 2）: 割り当てに `kind=` が在り、命令の種が外なら、その割り当てが無いものとして下の短い物の線で判じる（通れば `short` で流し、割り当ての回数に入れない。当たらなければ 76、load だけの越えなら 75）。`runs=` を使い切っていれば（その Key・その割り当ての始まりの `permit` と `raw` の回。終了コードは問わない。撮りの `shot` は数えない）、ほかの同じ種の待ちより前に 76 で断る。`per30=` を使い切っていれば（今から 30 分の内の回）、待ちの後に 76 で断り、次に流せる時刻（窓の内の回を古い順に並べた、(数 − per30 + 1) 番目の回の 30 分後）を出す。使い切った後は短い物の線に回さない（続けるなら頼み直す）。数えと始めの行の書き込みは同じ鍵の中の 1 手。
  - 割り当ての外なら、短い物の時だけ流す: 同じ worktree（Key は問わない）・打った folder・命令の型・指紋（打った folder から上へ辿って最初に在る `Cargo.lock`・`rust-toolchain(.toml)`・`pnpm-lock.yaml`・`package-lock.json` の hash）の、いちばん新しい 0 で終わった回が 60 秒未満で、同じ型・指紋の回に 60 秒以上の回が無く、Key ごとに種を合わせて 30 分の内の短い物が 3 回未満で、load が 20 未満。前の回を知らない（初回・lock や toolchain を替えた後・前の回が落ちた・cargo の使う profile の作り物の指紋（前の形の `<target>/<profile>/.fingerprint/` か、Cargo 1.100 の形の `<target>/<profile>/build/<crate>/<hash>/fingerprint/`。`<target>` は `CARGO_TARGET_DIR` か `Cargo.lock` の隣の `target`。build-dir を target の外に分けた設定は読まないので、分けると作り済みでも初回とみなす）が無いか空・vitest の node_modules が無い）時と、回数の越えは 77 で断り、`roster ask devops --heavy` の打ち方を出す。load だけが越えている時は 75。
  - cargo には `CARGO_BUILD_JOBS=4` を付ける（ほかの値なら 4 に替えて 1 行出す）。
- **起こし方**（AI-130 の段 7。`cli/src/heavy-group.ts`）: どの回も、子を新しい process group で起こす。roster が受けた SIGINT・SIGTERM・SIGHUP は group へ送る（直の子だけでなく、pnpm・shell の下の試験の worker まで止まる）。子が終わった後に group に残った process は片付ける（SIGTERM、10 秒の後に SIGKILL）ので、**子が裏に残して戻る process（`&` で起こした server など）は、回の終わりに止まる**（残したい物は、heavy run の外で起こす）。片付けても残った process は記録の終わりの行に残し、居る間はその回を流れている回に数える（heavy run は 1 で終わり、pid を出す）。長さで止めるのは、軽い割り当ての内の回（5 分）と Blender の回（10 分）だけ（ほかの回は止めない。server を起こす `cargo run` が在る）。子は端末の前面の group でないので、端末から標準入力を読む命令は流せない。
  - **Blender**（種 blender。DevOps Engineer メンバーの線。local-33。`cli/src/heavy-blender.ts`）: 引数は Blender が読む順に見る: `-t`（`--threads`）を初めの動かすオプション（`--python`・`-f`・`-a` など）より前に 1〜4 で書かない回（無い・後ろ・0・5 以上。後ろの書き直しも 1〜4）と、`-a` の前に `-s`・`-e` が無いか 1 回 120 frame を越える回は、流さずに 1 で断る（書き方を出す）。`-f`・`-a`・`--render-*` のオプションか、`--python`・`--python-text` の名・`--python-expr` の字のどれか 1 つにでも `render` を含む回を render と読み、割り当ての外では短い物にしない（77。前の回が短くても）。種の欄に blender の無い割り当ての内では、割り当てが無いものとして同じく判じる（76）。render のオプションの無い回（`.glb` の書き出し）は、ほかの種と同じ短い物の線で判じる。ほかの Blender が流れていれば待つ（同時に 1 本）。軽い割り当ての種にしない。Blender の回は process group で起こし、1 回 10 分（`BLENDER_RUN_SECONDS`）を越えたら group ごと止め、`roster ask devops --what` で知らせる 1 行を出す（割り当ての内の回なら、割り当ての始まりを添える）。解像度・samples（Cycles 64・EEVEE 32）・1920×1080 の上限は script の中なので読まない（protocol.md の線で、メンバーが守る）。
- **長さの引き継ぎ**（t-mjns の引き継ぎの直し）: この worktree に前の回が無ければ、同じ repo（git の共通の folder）のほかの worktree の、同じ folder・型・指紋のいちばん新しい 0 で終わった短い回（60 秒未満）の長さを引き継ぐ。引き継ぐのは vitest と、worktree の内の target を使う cargo だけ（共有の `CARGO_TARGET_DIR` は branch を替えた後の 1 度目が長いので、playwright・image・script は作り物の在りかを見られないので、引き継がない）。60 秒以上の回の締まりは、その worktree の内だけで見る（別の worktree の冷えた初めの回で、温まった worktree を締めない）。
- **鍵**: 判じと始めの行の書き足しは、記録の隣の鍵（`heavy-runs.lock`）の中で 1 手にする。鍵を放してから子が ps に出るまでの間も、後の者は始めの行（流れている回）で数える。process の照会（ps の写し・記録の回の pid の始まった時刻・group の中身）は、鍵を取る前に 1 度済ませて控え、鍵の中はその控えで判じる（鍵の中を file の読み書きだけにする。`heavy-runs.ts` の `snapProcs`。`roster heavy run` と撮り。待って見直すたびに控え直す。控えた後に書き足された回の pid だけは、鍵の中で照会する。AI-130 の段 7）。割り当ての記録の鍵（`load-permits.lock`）と、この鍵を重ねて取る所は無い（割り当てを置く・消す命令は、流れている回を鍵の前に読んで控える。`heavy-hold.ts` の `holdOf`）。
- **記録の口**（AI-130 の段 9a。`cli/src/heavy-records.ts`）: 割り当ての記録（`load-permits.md`）と流した回の記録（`heavy-runs.jsonl`）は、命令・守り・push の待ち・撮りのどれも、1 つの口（`recordsOf(<記録の folder>)`）を通して読み書きする。file を直に読み書きする低い関数（`cli/src/heavy.ts`・`cli/src/heavy-runs.ts`）を、口のほかから引くと lint（`no-restricted-imports`）が止める。口の操作は 2 つに分かれる（段 9b）: **操作の名で呼ぶ非同期の物**（割り当てを読む `permits`・置く `place`・消す `remove`・読めない行を消す `dropBad`、回を読む `runs`・始める `begin`・終える `end`）と、**host の記録を同期で読み書きする物**（`host` の下。待てない所だけが使う: push の待ちと確かめの回・流している間の見張り・守りの素で打つ印の読み・空けない時刻の読み・心拍）。非同期の操作の裏は 2 つで、操作のたびに**道の印**（記録の隣の `resource-scheduler-path.jsonc`。`cli/src/heavy-path.ts`）を読んで選ぶ。印が無ければ**手の道**（file の裏。動きは口を通す前と同じ）、在れば**サービスの道**（`cli/src/heavy-service.ts`。判じと書きは resource-scheduler が持つ）。印を置く・外すのは DevOps Engineer メンバーの切り替えの命令だけで、今は置かれていない（全て手の道）。読めない印は、どちらの道とも読まずに断る。手の道の書く関数は、記録の鍵の中で印を読み直し、サービスの道に替わっていれば書かずに断る。
  - **サービスの道の割り当て**: 読む（`ListPermits`）・置く（`PlacePermit`。頼みの欄と線の値の組 `cli/src/heavy-lines.ts`・host で読んだ load を添える）・消す（`RemovePermit`）。1 度の呼びは 3 秒で切り、応えない・混んでいる時は 3 秒おきに聞き直して、30 秒で何もせずに断る（DevOps Engineer メンバーが手の道へ切り替えるのを待つ 1 行を出す）。答えが届かなかった後の聞き直しで「重なる」と返った割り当てが、頼んだ物そのもの（Key・何を・長さが合い、始まりが頼んだ始まりと同じ。始まりを添えない頼みなら、初めの呼びから終わりの呼びまでの間）なら、置けたと読む。消す呼びが同じ形で「無い」と返ったら、「消したかは分からない」と今の割り当てを出す。
  - **host の控え**: サービスの道の間、host の記録（`load-permits.md`）は、サービスから読めた割り当ての写しになる（同期で読む所が、今までどおり読む）。呼びが通るたびに命令が書き直す: 読むは全部を置き換え（読めない行・古い行は消える。書き直した時刻は隣の `resource-scheduler-copy.json`）、置く・消すは 1 行を足す・消す。写しを送る物（`resource-scheduler-outbox/`）には控えない。書き直しは、記録の鍵の中で道の印を読み直し、手の道に戻っていれば書かない（正になった host の記録を、サービスの写しで上書きしない）。
  - **サービスの道の回**（`roster heavy run`。`cli/src/commands/heavy-run.ts`）: 始めてよいかは、サービスが判じて記す（`BeginRun`。判じと始まりの記しは 1 つの transaction）。命令は、host でしか分からない事（1 分の load・ps に見えた同じ種の process・作り物の無い初回か・軽い割り当てで流せない形・終わりの知らせの無いまま居なくなった回）を読んで渡し、答えを手の道と同じ終了コード（75・76・77）と字に直す（字は `cli/src/heavy-run-told.ts` の 1 つの関数から出す）。待てる断りは、今までどおり 30 秒おきに同じ id で頼み直して 10 分まで待つ。サービスが 30 秒応えなければ、始めずに 75 で断り（始めてよい答えの後に host の控えへ書けなかった時も、流さずに）、その id の「始めなかった」を控えの列に積む（呼びが届いていた時に、流れている回として残さない）。
  - **host の控え（回）**: サービスが始めてよいと答えた回の始めの行と、終わりの行は、host の記録（`heavy-runs.jsonl`）にも書く（同期で読む所・`roster heavy runs`・流している間の見張りが、今までどおり host から読む）。
  - **控えの列**（`resource-scheduler-outbox`）: サービスの道の間に積むのは、host が判じて流した回（push の確かめの回・守りが素で通した回。`ImportRecords`）と、「回の終わり」（`EndRun`。host の終わった時刻を添える）だけ。送り先は道の印の URL。送る時にも同じ絞りを掛け、手の道の間に控えた割り当てと回の写しは、サービスの道では送らずに外す（手の道へ戻った後の「回の終わり」も外す。終わりの行は host の記録に在る）。送らずに外した分は、訳（「道が替わって送らなかった」）を添えて、断られた物の file（`resource-scheduler-refused.jsonl`）に残す。手の道の回の始めは、記録の鍵の中で道の印を読み直し、鍵を待つ間にサービスの道へ替わっていれば、判じずに断る（打ち直せば、サービスが判じる）。回の終わりは命令の終わりに送り、送れなければ控えに残って、次に送る時に先に送る。判じる呼び（割り当てを置く・消す、回を始める）の前にも、控えを先に送る（3 秒で切り、送れなくても呼びは続ける）。
  - **守りの素の回**: 素で打つ印の割り当ての内の素の重い命令は、サービスの道の間も、守りが host の記録の鍵の中で数えて通す（守りは、サービスの答えを待たない）。書いた素の回は、控えの列からサービスへ入る（サービスは、割り当ての回数にだけ数える）。
  - **心拍**: サービスの道では、流れている間 60 秒ごとに `BeatRun` を送る。`cargo run` が組み終えて自分の binary を流しているだけの時は `idle` を添える（ほかの手の cargo を待たせない）。答えの `stop` は使わない（軽い割り当ての回を止めるのは、host の見張り）。
  - **控えが古い時**（`rereadPermits`。`cli/src/heavy-service.ts`）: サービスの道の間、`roster push` の待ちと、軽い割り当ての内の回・撮りの見張りは、host の控えの割り当てを同期で読む。始める前に 1 度だけ、サービスから割り当てを読み直して控えを置き換える（3 秒で切り、聞き直さない。push も回も止めない）。読み直せず、控えが 10 分より古い（か、読んだ時刻が無い）時は「注意: 割り当ての控えが古い…控えのまま判じる」の 1 行を出す。
  - **サービスの道の撮り**（`roster chrome run`・`shot`・`start`。`cli/src/heavy-shot.ts`）: 共有の口を開く撮りを始めてよいかも、サービスが判じて記す（`BeginShot`）。命令は、host で読んだ load と居なくなった回を渡し、答えを手の道と同じ字（断る・30 秒おきに見直して待つ・起こす）に直す。始めと終わりの行は host の控えにも書き、撮っている間は `BeatRun` を送る。応えない時は、起こさずに断って「始めなかった」を控える。
  - `roster chrome start` は、どちらの道でも、起こせたらすぐ終わりの行（0）を書く（roster は戻り、裏の Chrome を見張る者が居ないので、流れている回に残さない。30 分の数には、今までどおり入る）。
- **記録**（`~/.local/state/roster/heavy-runs.jsonl`。割り当ての記録の隣）: 1 回に始めの行（時刻・pid と、その始まった時刻・project・Key・役・種・命令・repo・worktree・打った folder・型・指紋・流す前の load・流し方（`permit` 割り当ての内・`short` 短い物・`raw` 素で打つ印の割り当てで素で打った物）・割り当ての始まり）と、終わりの行（時刻・秒・終了コード・signal）。終わりの行が無く、pid が居て始まった時刻が合い、始まりから 90 分の内の回を「流れている」と読む（ほかは長さ不明）。7 日より古い行は書き足す時に落とし、型ごとのいちばん新しい 0 で終えた回と 60 秒以上の回は残す。壊れた行は読み飛ばす。
- **終了コード**: 子の物をそのまま返す（signal で終われば 128＋番号）。命令が断った時だけ 75・76（割り当ての回数を使い切った・割り当ての種の外で短い物でもない）・77・1（受けない形）で、最後の行に「roster heavy run が断った（流していない）」と出す。1 分を越えそうな物は、Bash の `run_in_background` で起こす（前で打って Claude Code に切られると、SIGTERM で子を止めて終わりの行を書く）。
- **撮り**: 共有の口（組織の設定の `heavy.shared-ports`）を開く `roster chrome run`・`start` と、口に依らず全ての `roster chrome shot` も、短い物の 30 分の数と load に入る（長さの線と本数は当てない）。越えていれば `roster chrome` が Chrome を起こさずに断る。記録の種は `shot`（`shot` の共有の口でない頁の始まりの行の `shape` は `chrome page`）。Chrome を起こす回（撮りと playwright）と `roster chrome start` の生きている Chrome は、種と割り当てをまたいで同時に 1 つ（local-102）。`roster chrome shot` の始まりの行は撮る頁の種（`pages`。例 `8803/board`・`file`）を、`shot` と見張る `run`（軽い・名指しの割り当ての内）の終わりの行は見張りで読んだ load（始まりの load を含む）と GPU の最大（`loadMax`・`gpuMax`）を持つ。サービスの道では、終わりの行の前に `loadMax` を載せた `BeatRun` を 1 度送り、サーバーの `runs.load_max` を揃える。
- **頭の代入**: `roster heavy run -- NAME=値 cargo …` の頭の代入は、子の env に移して受ける（guard の訳は代入を `roster heavy run` の前に出す）。
- **guard の止め**（段 1 の PR 3。`cli/src/heavy-guard.ts`）: 名簿の Key を持つメンバーの Bash・Monitor の命令（subagent の中も）の単純な命令のどれか（`sh -c`・`bash -lc` の中も開く。ssh の先は開かない）が上の型に当たれば、guard が止めて `roster heavy run -- <命令>` の打ち方を出す。`heavy.scripts` の script は、script らしい命令（path の付いた名・`.sh`・shell の後ろ）の時だけ、打った folder から上へ辿った git の根の設定を読んで見る。Key の無い terminal（TPM メンバー・Director・HUMAN）は止めない。`ROSTER_RAW=1` では外れない。shell へ標準入力で渡す形（`bash <<'EOF'`・`sh -s < x.sh`）と script の中は開かない（うっかりの守り。線は protocol.md のとおり当たる）。素の `trunk serve`（`sh -c` の中も）は型に無いが止め、訳に「割り当ての内で `trunk build` を heavy run で流し、出来た dist を別の静かな server で見る（serve が要るなら DevOps Engineer メンバーに割り当てを頼む）」を出す（`cli/src/heavy-kind.ts` の `TRUNK_SERVE_REASON`。見張りの組み直しが続いて終わりが無く、heavy run の 1 回の長さと数えに合わないため。local-5）。素で打つ印の割り当てのうち、種の欄が無いか種に cargo を持つ割り当ての内なら、種 cargo の 1 回として通す（ほかの種の印の割り当て・ふつうの割り当てでは止めたまま。heavy run も通さない）。
- **軽い割り当て**（local-5）: `heavy permit --light` の割り当ての内の回は、形を狭めて流す。cargo は `cargo test`・`cargo nextest run`・`cargo check`・`cargo build` の debug だけ（target が空の初めての build・lock や toolchain を替えた直後の初めの build は 5 分を越えやすいので、重い割り当てで頼む（`--run` を付けずに頼み、`--what` に「初めての build」と書く。付けると軽い形と読まれ、自動で軽い割り当てが置かれる）。`--release`・`-r`・dev・test でない `--profile`・`--config`・`--manifest-path`・`CARGO_BUILD_TARGET_DIR`・出力先（target-dir）を書いた `.cargo/config.toml`、`[alias]` か `CARGO_ALIAS_<名>` が書き替えた略名 `t`・`c`・`b`、出力先の決まらない形は断る）、vitest は vitest を直に起こす形で `--maxWorkers` を 1〜4 で 1 度、playwright は `playwright test` を直に起こす形で `--workers` を 1〜2 で 1 度（package の script を通す形は断る）。外れた形は 76。始めの行に `light` と cargo の出力先（`--target-dir` > `CARGO_TARGET_DIR` > `Cargo.lock` の隣の `target`。実体の path）を残す。重なる相手の割り当て（別の Key の始まった軽い割り当て）が在れば: 相手の割り当ての回（終わった回も）と同じ worktree か出力先なら 76、各回の前の load が 20 以上なら 30 秒おきに 10 分まで待って 75、同じ種の本数の数えから相手の割り当ての流れている回 1 つと、ps のうちその回の子孫を外す（止めきれなかった回は外さない）。2 つの軽い割り当てが重なる間は、割り当ての外の短い物を 75 で断り、割り当ての外の共有の口の撮りは `roster chrome` が断る（終了コード 1。file:// と一覧に無い口の撮りは数えないので断らない）。回は process group で起こし、10 秒おきに割り当ての記録と load を読み直し、5 分を越えた時と、重なる相手より後に始まった割り当てで load が 40 を越えた時に group ごと止める（SIGTERM、10 秒の後に SIGKILL、5 秒の後に残った pid を終わりの行の `stuck` に残す。止めた訳は `stopped`）。40 で止めたら、知らせる `roster ask devops --what "止めた: …"` の 1 行を出す。`stuck` の在る回は、残りの process が居る間（ps が読めない時も）流れている回に数え、heavy run は 1 で終わる。軽い割り当ての内の `roster chrome run` は、2 つの割り当てを通じて 1 つずつ（ほかの撮りが流れていれば 30 秒おきに 10 分まで待つ）・重なる間は load 20 未満・1 回 5 分まで・後の割り当てなら load 40 で止める。`roster chrome start` は軽い割り当ての内では断る。撮りも Chrome を process group で起こし、止めきれなかった process は終わりの行の `stuck` に残し、居る間は次の撮りを待たせる。
- **名指しの割り当て**（local-91 の C。`cli/src/heavy.ts` の `joinable`・`nextPartner`、`cli/src/heavy-hold.ts` の `pairCap`）: `heavy permit --pair` の割り当ては、軽い割り当てと同じく重ねてよい割り当てで、軽い割り当てか別の名指しの割り当て 1 つと重ねて書ける。内の回は、重なる相手が始まっている間だけ軽い割り当ての内の回と同じに縛る（形・worktree と出力先・load 20・40 の止め・同じ種の本数の数え）。外れた形は 76（「名指しの割り当てで、重なる相手の割り当てが始まっている間は軽い形だけ」）。回の上限は始める時に決め、始めの行の `cap`（秒。止まりきる猶予 15 秒を含む）に残す: 重なる間の回は `PAIR_RUN_MINUTES`（10 分）＋猶予、重ならない間の軽い形の外の回は後に重なる相手の始まりから猶予を引いた時刻まで（1 分に満たなければ 76）。`cap` の在る回は process group で起こし、`cap` から猶予を引いた長さで止める。空けない時刻と上限の越え（`capSeconds`）は `cap` を先に見る。形の読めた回は始めの行に `shaped` を残す。撮りは軽い割り当ての内の撮りと同じで、重なるかに依らず `light` と記し、`roster chrome start` は重ならない間も断る。前の割り当て（別の Key）がいつまでを過ぎて空けていない間は、重ねてよいどうしでも、その内で軽い形の外の回が流れていれば待たせる（`heldOver`）。サービスの道では、置く答えの `running`（相手の名指しの割り当てで軽い形の外の回が流れている）を順番待ちと同じに出し、`BeginRun` にはいつも `lightRead` を添える（形を読んだ印。名指しの割り当てが重なる間、形を読まない前のバージョンの回はサービスが断る）。名指しの割り当てを置けるのはサービスの道の間だけで、手の道の `permit` は `--pair` を断る（手の道の置く判じは流れている回を見ず `running` を出せない。手の道の記録をサービスへ戻す写しにも名指しの欄が無い）。手の道へ切り替えた後も、サービスの道で置いた名指しの割り当ての行は、控えから読み、内の回は上の決まりで判じる。
- **素で打つ印**: `heavy permit --raw` の割り当ての間は、heavy run が落ちて流せない時に素で打てる（guard が、その Key の始まった印の割り当ての内の素の命令を通し、記録に mode `raw` の始めの行を書く。流れている回にも長さの元にも数えない。印を付けるのは DevOps Engineer メンバーで、メンバーが自分で外すオプションは無い）。回数の欄の在る印の割り当てでは、guard が 1 度の Bash の重い命令を全て数え（`cargo test && cargo clippy` は 2 回）、記録の鍵の中で数えて越える命令は通さず、重い命令 1 つに 1 行を書く（記録が読めない時も通さない）。輪の中の回は見えないので、1 度の Bash に 1 つと決めている。種の欄の外の重い命令が混じれば、素では通さず heavy run の打ち方を出す。

### 頼みと答えの記録（heavy-asks.jsonl）

割り当ての記録は置いた割り当てしか持たず、待たせた頼みは積まない。頼んでから答えまでの長さと、待たせた答えを後で測れるように、頼みと答えを、割り当ての記録の隣の file（`~/.local/state/roster/heavy-asks.jsonl`）に 1 行ずつ足して残す（AI-130 の段 6）。割り当ての判じには使わない（読むのは測りだけ）。書き損ねても命令は止まらない。

- **頼みの行**（`type` が `ask`）: `roster ask devops --heavy` が、送れた後に書く。id・時刻・Key・project・何を・長さ（分）・頼んだ時の 1 分の load。頼みの訳（`--why`）と、待つ間に止まる物（`--stops`）は残さない。
- **答えの行**（`type` が `answer`）: `roster heavy permit` と `roster heavy hold` が書く。時刻・Key・答えの種（`how`）・答えた時の load と、置いた割り当ての形（始まり・いつまで・印・種・回数）か、頼み直す時刻。答えの種は、今からの割り当てを置いた `permit`・先の割り当てを置いた `ahead`・待たせた `hold`（`roster heavy hold`）・時刻の重なりで置かなかった `busy`・軽い割り当てを重ねる線の上で置かなかった `load`。
- **結び**: 答えは、その Key の、まだ閉じていない頼み（24 時間の内）の id を `ask` の欄に持つ。同じ Key の頼みがいくつも開いていれば、答えの長さ（分）と合う頼みを先に、その中でいちばん古い物に結ぶ（長さも同じ頼みが重なった時と、忘れられた頼みが残っている時は、結びが入れ替わりうる）。`permit`・`ahead`・`hold` は頼みを閉じ、`busy`・`load` は閉じない（その後に先の割り当てを置き直すと、同じ頼みに結ばれる）。頼まれずに置いた割り当て（DevOps Engineer メンバー自身の build・前へ寄せた置き直し）の答えは、その Key に開いた頼みが無い時だけ、`ask` の欄を持たない（開いた頼みが在れば、それに結ばれる）。
- この記録は、resource-scheduler へはまだ送らない（サービスへ入れる口と、サービスの自動の判じの流し直しは、後の段でサービスの側に足す）。

### 道を切り替える（roster heavy path）

割り当てと流した回を判じる所（道）は 2 つ: **手の道**（host の file の仕組み。印が無い）と **サービスの道**（resource-scheduler が判じる。印 `~/.local/state/roster/resource-scheduler-path.jsonc` が在る）。切り替えるのは DevOps Engineer メンバーだけで、命令が自分で道を替える事は無い（AI-130 の段 9b）。

- **見る**（`roster heavy path`。誰でも）: host の印の道と、サービスの側の状態（「手の道の間」か、判じているか）を出す。2 つが食い違えば（切り替えの途中で止まった）、「⚠ 食い違い」の 1 行を出す。
- **サービスの道へ**（`roster heavy path service`）: 写しの印（`roster heavy mirror on`）が在り、サービスが「手の道の間」の時だけ進む。先に写しの控えを送り切り、host の 2 つの鍵（割り当ての鍵 → 流した回の鍵）を取って、今の割り当ての全部を「これが全て」として入れ（`ImportRecords` の `replacePermits`。file に無い割り当ては、サービスの側でも消える）、入った数が host の数と合えば印を置き、最後にサービスの「手の道の間」を外す。読めない行が在る・控えを送り切れない・数が合わない時は、何も替えない（手の道のまま）。外す呼びの答えが届かない時は、サービスの今を読み直す: 外れていれば済み、「手の道の間」のままなら印を戻し、読めなければ印を残して止まる（命令は断られる向き）。
- **手の道へ**（`roster heavy path manual`。サービスが応える時）: 2 つの鍵を持ったまま、サービスを「手の道の間」にし（その後、サービスは何も出さない）、今効いている・先の割り当てを出して（`ExportRecords`）host の記録を置き換え、印を外す。流した回は、host の控えにもう在る（サービスが流れていると見ていて、host では流れていない回が在れば、数と Key を出す）。サービスが応えなければ何も替えない。
- **途中で止まった時**（`roster heavy path` が「⚠ 食い違い」を出す）: 印はサービスの道なのに、サービスが「手の道の間」（命令は断られる）なら、`roster heavy path service` が外す所だけを済ませ、`roster heavy path manual` が手の道へ戻す。印は手の道なのに、サービスが判じているなら、`roster heavy path manual` がサービスを「手の道の間」に戻すだけをする（host の記録は替えない）。
- 鍵を持つのは、鍵の中の呼び（1 度 1.5 秒まで・3 度まで）の間で、長くても 4.5 秒（ほかの命令が鍵を待つ 5 秒より短い）。その間、ほかの命令の記録の書き込みは待つ。
- **手の道へ（サービスが応えない時）**（`roster heavy path manual --stopped`）: container（`resource-scheduler.box`）が止まっている事を確かめてから進む（動いていれば断る。遅いだけ・網が切れただけで生きているサービスが、後から割り当てを書かないように、先に止める。止まったと読むのは、状態が `stopped` の時と、container が無い時だけで、止まりかけは断る）。オプションだけで打つと、何も替えずに、打つ 3 行を出す: (1) 同じ image の使い捨ての container で volume の DB を「手の道の間」にする（`roster infra run resource-scheduler -- container run --rm -v <volume>:/data … manual on --by <名>`）、(2) 記録を出す（`(umask 077; roster infra run resource-scheduler -- … export > <file>)`。記録はメンバーの名・命令の字・worktree の path を持つので、自分だけが読める file に出す）、(3) `roster heavy path manual --stopped --records <file>`。1・2 は共有の環境の手で、持ち主の DevOps Engineer メンバーが打つ（この命令は container を起こさない。共有の volume を的にする手は、素で打つと守りが止めるので、守りと記録を通す `roster infra run` の形で出す）。2 の file は、3 の後も消さずに残す（戻す時に、切り替えた時の DB の記録と照らす控えになる）。3 は、file が「手の道の間」にした後の記録（`manual` が真）で、出した時刻（`now`）が今のサービスの道に切り替えた時刻より後・出してから 15 分の内の時だけ、その割り当てで host の記録を置き換え、印を外す（前の切り替えの時の file で、今の割り当てを置き換えない）。3 が済むまで container を起こさない（起こすと 3 は断る）。container が無い時は、打つ行を出せないので、同じ形の 2 行を自分で組んで打ち、出した file を `--records` で渡す。元にするのは DB から出した記録で、host の控えではない。container を起こし直しても、DB は「手の道の間」のまま起きるので、戻す時は `roster heavy path service`。
- **`roster setup --check` の頭の 1 行**: サービスの道の間に `resource-scheduler.box` が止まっている・無い時は、一覧より前に「⚠ resource-scheduler … が止まっている」の 1 行を出す（その間、割り当てと、手で流す cargo・vitest などの命令が始まらない）。手の道の間は出さない。

### 頼みの列と自動の範囲（roster heavy asks・scope・auto）

サービスの道の間、resource-scheduler は、割り当ての頼みの列と、自動で割り当ててよい頼みの形（範囲）を持つ（AI-130 の段 11。手の道には無いので、手の道ではどの命令も「サービスの道の間だけ」と断る）。自動は、初めは止めてある。止めている間は、どの頼みも DevOps Engineer メンバーの判じに回る（今までの道）。

- **頼む**（メンバーの `roster ask devops --heavy "<何を>" --minutes <分> --run "<流す命令の字>" [--runs <回>] [--per30 <回>] [--wait <分>] --why "<なぜ>"`）: サービスの道の間、命令は【ask-devops】を送る前に、resource-scheduler の頼みの列に聞く（手の道では、今までどおり送るだけ）。`--run` は `roster heavy run --` の後ろに書く字 1 つで、命令がそこから種と「軽い割り当てで流せる形か」を読む（`roster heavy run` と同じ関数。つないだ命令・`pnpm test` など並べの数が読めない形・`--run` の無い頼みは、軽い形でない頼みになる。軽い形かは打った folder でも替わるので、流す時と同じ folder で頼む）。撮りの命令（`roster chrome run`・`shot`。path 付き・`roster heavy run --` の包みも）は、heavy run の関数でなく撮りの読みで、撮りの軽い割り当て（種 shot）の形と読む（1 回の長さ・Chrome 1 つ・load は流す時に `roster chrome` が見る）。`roster chrome start` は軽い形でない。範囲（`PutScope` の `kinds`）に shot が無い間は、撮りの頼みも「種」で範囲の外になり、DevOps Engineer メンバーの判じに回る（local-102）。同じ Key の、列で待つ前の頼みは、先に取り下げて 1 行出す。DevOps Engineer メンバーの判じを待つ前の頼み（もう【ask-devops】を送った物）は取り下げず、在る事を 1 行出す。答えは 3 つ:
  - **置かれた**（自動を効かせていて、範囲の内で、空いていた）: 割り当てを host の控えに写し、「答え: 割り当てる: …」を出して 0。メッセージは送らない。そのまま `roster heavy run` で流す。
  - **列で待つ**（範囲の内だが、今は置けない）: 状態を「割り当て待ち（順番待ち）」にし、同じ id で聞き直し続ける（サービスは、範囲の `pollSeconds` の内に聞きに来ない頼みを列から外す。間隔は `pollSeconds` の半分で、10 秒まで）。終わる時（置かれた・取り下げた・応えない）に、状態を作業中に戻す。待つ訳が替わるたびに 1 行出し、置かれたら 0。`--wait`（既定 30 分・60 分まで）を過ぎたら取り下げて 20。止められた時（SIGTERM・SIGINT）も取り下げる。待つ事が在るので、Bash の `run_in_background` で打つ。頼みが列から外れていた時も 20 で、頼み直す 1 行を出す。
  - **判じ待ち**（範囲の外・自動を止めている）: 今までどおり【ask-devops】を送り、本文に頼みの id と判じ待ちの訳を添える。答えはメッセージで届く。
  - サービスが 30 秒応えない時は、送らずに 75（`roster heavy run` の 75 と同じ。DevOps Engineer メンバーが手の道へ切り替えるのを待つ）。
  - サービスの道の間は、host の頼みの記録（`heavy-asks.jsonl`）に頼みの行を書かない（頼みはサービスの列に在る。答えの行は今までどおり書く）。
- **取り下げる**（`roster heavy withdraw`）: 自分の Key の待っている頼みを全て取り下げる。判じを待っていた頼みを取り下げた時は、割り当てが要らなくなった事を `roster report note` で知らせる（答えが行き違うため）。
- **列を見る**（`roster heavy asks`。誰でも）: 待っている頼みを頼んだ順に出す。行は id・project・Key・何を・長さ・形（軽い・種・回数）・待っている訳（「DevOps の判じ待ち」か「列で待つ」と、その訳）・頼んだ時刻。
- **頼みを名指して割り当てる**（`roster heavy permit <Key> … --ask <id>`）: 判じを待つ頼みに割り当てる時は、頼みの id を名指す。置けたら、その頼みは「置いた」になり、列から外れる（名指さないと、置いた後も頼みが列に残り、30 分の後に長さで外れる）。**`--ask` を書かなくても、その Key の判じを待つ頼みが 1 つだけで、形（軽い形か・種の組が同じで、割り当ての長さが頼みの長さ以下）が置く割り当てと合えば、命令が自分で名指し、頼みの id・何を・長さを 1 行出す**。形が合わなければ、名指さずに置いて頼みを出す（同じ Key に、列の頼みと別の中身の割り当てを置く時に、頼みを「置いた」にしないため。その頼みへの割り当てなら `--ask <id>` で置き直す）。2 つ以上なら、名指さずに置いて、頼みを並べる。名指した id が列に無ければ（長さで外れた・取り下げられた）、名指さずに置いて 1 行出す。列を読んだ後、置く前に頼みが外れて断られた時も、名指さずにもう 1 度置いて 1 行出す。**`--no-ask` は、列を読まず、名指さずに置く**（別の中身の割り当てと分かっている時）。先の割り当て（`--start`）にも使える。今は置けない範囲の外の頼みには、空く時刻からの先の割り当てを名指して置く（先の割り当てと重なる頼みには、自動で割り当てない。範囲の外の頼みが、後から来る軽い頼みに待たされ続けないため）。
- **範囲を見る・置く**（`roster heavy scope`・`roster heavy scope set <オプション…>`）: 何も書かなければ、範囲と、自動を効かせているかを出す。`set` は、書いた欄だけを替える（ほかの欄は今の値のまま）。種は軽い割り当ての種（cargo・vitest・playwright・shot）だけ（shot を範囲に入れるかは共有の切り替えなので Director に諮る。入れた範囲は resource-scheduler 0.4.0 に戻す前に外す）。値の確かめは resource-scheduler もする。置くのは 1 人ずつ（今の値を読んでから全ての欄を置くので、2 人が同じ時に置くと、後の方が先の方の欄を戻す）。
- **自動を止める・戻す**（`roster heavy auto off`・`on`）: 止めると、どの頼みも判じに回る（置いてある割り当ては、そのまま）。戻すと、範囲の内の頼みには、空いていれば resource-scheduler が軽い割り当てを置く。止めていた事だけを訳に判じ待ちだった頼みは、戻した時に列から外れる（頼んだメンバーが頼み直す）。共有の環境の切り替えなので、打つ前に Director に諮る。

### サービスの知らせの見回り

resource-scheduler は、人に見てほしい出来事を「知らせ」として控える（`GET /notices`）。roster の TPM・Director の側の命令が、名乗る時はいつも、メンバーへ送る時は 5 分ごとに、この知らせを読む（AI-130 の段 12。`cli/src/commands/heavy-notices.ts`）。サービスの道の間だけ動き、手の道では何もしない。host で確かめて片付けられる物は片付け、人の手が要る物だけを、台帳（tag `割り当ての知らせ`）と命令の出力の「割り当ての知らせ: …」の行に出す。見回りは、メッセージを自分では送らない。

| 知らせ | host で見る事 | 見回りのする事 | 誰の見回りが出すか |
|---|---|---|---|
| 心拍の切れた回（`runUnknown`） | host の控えの pid の process が居ない（か、始まった時刻が違う） | `ReportGone`（`POST /runs/gone`）で終わった回にし、知らせを受け取る。台帳には書かず、片付けた 1 行を出す | どの範囲でも |
| 同じ | process が居る（か、この host の控えに回が無い） | 台帳に 1 度書き、手（共通の DevOps Engineer メンバーに確かめさせる）を出す。知らせは受け取らずに見続け、居なくなれば片付け、心拍が戻るか回が終われば黙って受け取る | 組織 |
| 上限を越えて流れ続けた回（`runOverCap`） | process が居るか | 台帳に書き、手（班の TPM に確かめ、固まっていれば流したメンバーに止めさせる）を出して受け取る | 組織 |
| 判じ待ちのまま外れた頼み（`askExpired`） | 頼みの id を持つ【ask-devops】に、答えが返っているか（送ったメッセージの記録） | 返っていなければ台帳に書き、手（答えを確かめ、`roster notify <Key> … --reply-to <id>` で伝える）を出して受け取る。返っている・メッセージが見つからない頼みは、黙って受け取る | 頼んだメンバーの班の TPM（班が組織の直下なら組織） |
| サービスが 3 秒応えない・`healthz` が `patrolStale` | — | 戻るまで 1 度だけ台帳に書き、手（共通の DevOps Engineer メンバーに知らせる）を出す。戻ったら 1 行出す | 組織 |

- 見回りは、TPM の側の命令を待たせない: サービスへの呼びは 1 度 3 秒で切って聞き直さず、1 回の見回りは 5 秒・知らせ 20 個までで、残りは次の回に回す。2 つの範囲の見回りが同じ時に動いたら、後の方はその回を見送る。誤りは「見送った」の 1 行で、呼んだ命令は止めない。
- ps が読めない回は、居ないと決めない（居る回を終えないため）。host の控えに終わりの行が在る回（終わりの知らせがまだサービスに届いていないだけの回）も片付けない（控えの列が後で送る）。台帳に書いてから受け取るので、受け取りが落ちても、次の回は台帳に書かずに受け取りだけをやり直す。
- `ReportGone` を持たないバージョン（0.4.0 より前）の resource-scheduler では、居ない回を片付けず、受け取らず、出さない（バージョンを上げた後の回で片付く）。
- 見回りは、誰かが TPM の側の命令を打った時だけ動く。誰も打たない間の受けは、今までどおり回の種ごとの上限（5 分・10 分・60 分）。
- `roster heavy run` が、ほかの同じ種の回を待つ行（75 の前）には、待たせている回が 1 回の上限を越えて流れ続けていれば、その印が添う。

### 写しを resource-scheduler へ送る（roster heavy mirror）

割り当てと流した回の記録の正は、今の file（`load-permits.md`・`heavy-runs.jsonl`）のまま。その写しを、resource-scheduler（CPU の割り当てのサービス。`http://127.0.0.1:8812`）へ送れる（AI-130 の段 6）。サービスは写しを貯めるだけで、割り当ての判じは今の file の仕組みのまま変わらない（サービスの判じに切り替えるのは後の段）。

- **入り切り**: 記録の隣の印（`~/.local/state/roster/resource-scheduler.jsonc`。URL・置いた時刻・置いた者）が在る間だけ送る。置くのは `roster heavy mirror on [--url <URL>]`、外すのは `roster heavy mirror off`（DevOps Engineer メンバーだけ。URL は同じ host の中だけで、無ければ `http://127.0.0.1:8812`）。印が無い環境と試験では、何も控えず、何も送らない。印を置く前に書いた記録は送らない（置いた後に流した回の割り当てだけは、回と一緒に送る）。
- **控える**: 記録を書く 3 つの所（割り当てを置く・消す、回の行を書き足す。`roster heavy run`・`roster push` の確かめ・撮り・guard の素の行が全て通る）が、記録の鍵の中で、書いた中身と同じ物を `resource-scheduler-outbox/` に 1 件 1 file で控える（名の順が書いた順）。消した割り当てには、消した時刻と消し方（`end`・`cancel`）を添える。回は、始めの行と終わりの行を合わせた 1 つの写しにする。過ぎた割り当ての行を記録から落とすのは、消しとして送らない。`roster heavy drop-bad` も送らない。
- **送る**: 記録を書いた命令の終わりに、控えを書いた順に 1 件ずつ、サービスの判じないで入れる口（`ImportRecords`。`POST /records`）へ送る（1 件 3 秒・1 度の送りは 5 秒まで。入れる者の名は `roster`）。`roster heavy run` は、始めの行を回が終わるのを待たずに送る。送るのは鍵（`resource-scheduler-outbox.lock`）を持った 1 つの命令だけ（順を保つため）。guard（Bash の前の hook）は控えるだけで送らない（控えは残り、次に記録を書いた命令の終わり・心拍・`roster heavy mirror` が、書いた順で先に送る）。同じ記録を 2 度送っても、サービスの行は増えない。
- **送れない時**: サービスが応えない・混んでいる（503）・サービスの DB が「手の道の間」でない（409）時は、そこでやめて控えを残し、次に送る時に先に送る。命令は止まらず、終了コードも変わらない。サービスが形で断った物（400・422）は、送り直しても通らないので、控えから外して `resource-scheduler-refused.jsonl` に、時刻・訳・中身を 1 行で残す。そのほかの誤りの答え（バージョンが古い 404・設定の誤りの 401・403・一時の誤りの 429・5xx）は、直れば通るので、そこでやめて控えを残し、訳を `roster heavy mirror` が出す。控えに上限は無い（サービスを長く止めるなら、印を外す）。
- **心拍**: `roster heavy run` の回と撮り（`roster chrome run`・`shot`）が流れている間は、60 秒ごとに心拍を送る（控えを送り切った時だけ。心拍は控えない）。`roster chrome start` の回は命令が戻るので、心拍を送らない。
- **頼みと答えの記録**（AI-130 の段 8）: 頼みと答えの記録（`heavy-asks.jsonl`）の写しも、サービスの手の道の頼みと答えを入れる口（`ImportHandAsks`。`POST /records/asks`。resource-scheduler 0.2.0 から）へ送る。サービスは、入った記録の上で自動の判じを流し直して、DevOps Engineer メンバーの判じと比べる（測りだけ）。控えは使わない: 記録は足すだけなので、どこまで送ったか（頭からの byte の数）を `resource-scheduler-asks.sent` に覚え、まだ送っていない書き終えた行を 200 行ずつ送る（印を置く前の行も送る）。送るのは、行を足した命令（`roster ask devops --heavy`・`roster heavy permit`・`roster heavy hold`）の終わりと `roster heavy mirror`。応えない・直れば通る誤り（口を持たないバージョンの 404 など）の時は、覚えを進めずにやめる（割り当てと回の控えの列には並ばないので、そちらの送りは止めない）。サービスは、1 行でも形が違えば呼びの全てを断るので、形で断られた塊は半分に割って送り直し、断られた行だけを `resource-scheduler-refused.jsonl` に残して先へ進む（良い行は巻き込まない）。覚えの所が行の頭でない時（記録を置き直した時）は、頭から送り直す。サービスは同じ記録を増やさないので、鍵は取らない（2 つの命令が同じ行を同じ時に送って断られると、断られた物の file に同じ `name` の行が 2 つ残る。読む時は `name` で 1 つと見る）。
- **見る**: `roster heavy mirror` が、印・今の送りの結果・残りの控えの数・いちばん古い控えの時刻・頼みと答えの写しの結果（送った行・断られた行・残りの byte）・断られた物の数を出す。サービスの側は `curl http://127.0.0.1:8812/records` で読む。

## レビューの container（roster-review）

Staff Engineer メンバーが、PR を試す使い捨ての container（`roster review run`・`serve`。[メンバーのあいだの決まり](/protocol/#staff-engineer-メンバー)）と、その周り。設定の `infra` の `review`（手続きは自由。名の頭が `roster-review` の物だけ）。

| 物 | 名 | いつ作られ、いつ消えるか |
|---|---|---|
| container | `roster-review-<Key>-<run\|serve>-<時刻>` | `run` は流し終えると消える（`--rm`）。`serve` は `roster review stop` か、メンバーを `roster close` で閉じた時に止まって消える |
| network | `roster-review` | 初めての `run`・`serve` が作る。残しておく（default・ほかの network の container と手元の口には届かない） |
| image | `roster-review-node:<hash>`・`roster-review-rust:<hash>` | 無ければ `run` が作る（`review/images/` の Containerfile の中身が替われば、次の `run` が新しい名で作る）。古いバージョンの image は残る |
| 作業の木と cache | `${XDG_CACHE_HOME:-~/.cache}/roster/review/<project>/<Key>/` | メンバーを閉じる時に消える。課題ごとで共有しない（Apple の container の volume は同時に 2 つに付かず、host の folder の共有は cargo の lock が効かない） |

- 消す時は、名を `container ls`・`container image ls`・`container network ls` で見て、名を書いて 1 つずつ消す（`container rm roster-review-…`・`container image delete roster-review-node:<hash>`・`container network delete roster-review`）。`prune`・`--all` は使わない（HUMAN だけの環境に当たる）。
- 同時に動く数: 1 つの課題で、`run` か `serve` の 1 つだけ（4 GB）。並ぶレビューのメンバーの数だけ 4 GB ずつ要る。Bash の時間切れで切られた `run` の container は、中の命令が終わるまで動き続けるが、次の `run`（か `roster close`）が止める。
- disk の目安（2026-11-28 の段 0）: rust の image 1.3 GB ほど、castlist の clone の `target/` 4.4 GB ほど（課題ごと）。

## メンバーが落ちた後の調べ方

メンバーの Claude Code の session・連携の道具・container が思わず止まった時に、何が・いつ・どの process の合図で止まったかを、後から引く手順。2026-11-23 の朝（05:33:17 JST）に、メンバーの session が打った `pkill -f "castlist-server" -n` が、command line に `-n` を含む process すべてに SIGTERM を送り、メンバーの session 3 つ・その時の連携の道具（cmux）の helper・container がいっせいに止まった件（台帳 #89）は、この 3 つの手で元まで追えた。見張りは置いていないので、記録は macOS と Claude Code が元から残す物だけ。

- 打つのは読むだけの命令に限る。process を止める・合図を送る命令は、確かめのためにも打たない。
- 今は、`pkill`・`killall` と pid を名指さない `kill` を、roster が起こした session では guard が止める（[メンバーのあいだの決まり](/protocol/#guard)）。止まるのは「うっかり」までで、script に包んだ物や HUMAN の手元の session は止めない。
- 分かった事実は `roster report incident` で台帳に書く（[メンバーのあいだの決まり](/protocol/#台帳)）。原因を調べ、扱いを決めるのは Auditor。
- 下の命令の日時は、今朝の件の値。落ちた時刻に替えて打つ。

### 先に、刈られる前に残す

macOS の記録（unified log）は、OS が古い物から自分で刈る（目安は約 3 週間）。Claude Code の transcript も、既定では 30 日で消える。落ちたと気づいたら、日を置かずに 1 と 3 の行を file に書き出しておく（`… > ~/crash-20261123.log`。roster を動かす環境の中に置き、外に写さない）。

記録がいつの分から残っているかは、`/usr/bin/log stats | sed -n '/== archive/,/^end:/p'` の `start:` で見る（2 分ほどかかる）。

### 1. macOS の記録から、終わり方と合図の送り手を引く

```sh
/usr/bin/log show --start "2026-11-23 05:33:00" --end "2026-11-23 05:35:00" --style compact \
  --predicate 'process == "launchd" AND eventMessage CONTAINS "exited due to"' \
  | grep -v mdworker
```

今朝の件では、こう出た（抜き書き）。

```text
05:33:17.661 … [gui/501/application.com.cmuxterm.cua.… [96743]:] exited due to SIGTERM | sent by pkill[89723], ran for …
05:33:17.788 … [gui/501/com.apple.container.container-network-vmnet.default [31628]:] exited due to SIGTERM | sent by pkill[89723], ran for …
05:34:13.587 … [gui/501/com.apple.container.container-runtime-linux.pagetray [37192]:] exited due to SIGTERM | sent by launchd[1], ran for …
```

- zsh では `log` が shell の組み込みの命令で、`log show …` は `too many arguments` で止まる。`/usr/bin/log` と path で書く。
- 時刻は host の時間帯で書き、そのまま出る。
- `exited due to` の後ろが終わり方（SIGTERM・SIGKILL など）、`sent by` の後ろが合図を送った process と pid。`sent by launchd[1]` は launchd が止めた（上の行の daemon が止まった後の片付けなど）。今朝は、`pkill[89723]` が先に container の network の daemon を止め、約 1 分後に launchd が container の runtime を止めた。
- 出るのは launchd の job だけ（cmux の helper `application.com.cmuxterm.…`、container の daemon `com.apple.container.…`、container ごとの runtime `com.apple.container.container-runtime-linux.<container の名>`）。Claude Code の session は launchd の job でないので出ない。session は 2 で見る。
- `mdworker`（Spotlight）が `sent by mds` で止まる行は、いつも多く出るので grep で外す。job の名（`[gui/501/…]` の所）は `--predicate` の `eventMessage` に入らないので、名で絞るのも grep でする。
- 送り手の pid（`pkill[89723]`）からは、打った session は分からない。2 で、その時刻の少し前に打たれた命令を探す。

### 2. transcript から、最後の時刻と打った命令を引く

transcript は `<Claude Code の設定の folder>/projects/<起こした folder の path の / を - にした名>/<session の id>.jsonl`（設定の folder は `CLAUDE_CONFIG_DIR`、無ければ `~/.claude`）。中の時刻は UTC（`Z`）。

落ちた頃に書くのが止まった transcript ごとに、最後の時刻・file・最後に打った命令を出す。落ちた session はその後に書き足されないので、file の更新の時刻が落ちた頃に入る（`-newermt` の日時は host の時間帯）。

```sh
cd "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
find . -name '*.jsonl' -newermt '2026-11-23 05:30' ! -newermt '2026-11-23 05:40' | while read -r f; do
  printf '%s\t%s\t%s\n' \
    "$(jq -r 'select(.timestamp) | .timestamp' "$f" | tail -1)" "$f" \
    "$(jq -r 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use") | (.input.command // .name) | .[0:120]' "$f" | tail -1)"
done | sort
```

合図を送った命令は、1 の `sent by` の時刻の前の数分に、どこかの session が打った `kill`・`pkill`・`killall` を探す（時刻は UTC で書く。05:33 JST は前の日の 20:33Z）。

```sh
find . -name '*.jsonl' -newermt '2026-11-23 05:20' | while read -r f; do
  jq -r --arg f "$f" 'select(.type=="assistant" and .timestamp >= "2026-11-22T20:28" and .timestamp <= "2026-11-22T20:34")
    | .timestamp as $t | .message.content[]? | select(.type=="tool_use") | (.input.command? // "")
    | select(test("\\b(pkill|killall|kill)\\b")) | "\($t)\t\($f)\t\(.[0:160])"' "$f"
done
```

- 今朝の件では、1 つ目で 20:28Z〜20:33Z に書くのが止まった transcript が 4 本並び、2 つ目で 20:33:15.193Z（05:33:15 JST）に castlist の folder の session が `pkill -f "castlist-server" -n` を打っていたのが出た。`sent by pkill` の 2 秒前。
- folder の名は `-` で始まる（`-Users-me-work`）。`./` を付けずに `jq … -Users-me-work/….jsonl` と書くと、jq が option と読んで止まる。`find .` の出力は `./` で始まるので、そのまま渡せる。
- file の名が session の id。どのメンバーの session かは、Auditor が `roster castlist` で引く（[セッションの台帳](#セッションの台帳castlist)）。

### 3. container の起動の時刻を見る

```sh
container list --all
/usr/bin/log show --start "2026-11-23 05:33:00" --end "2026-11-23 06:10:00" --style compact \
  --predicate 'process == "launchd" AND (eventMessage CONTAINS "exited due to" OR eventMessage CONTAINS "Successfully spawned")' \
  | grep 'container-runtime-linux\.\(artifact-shelf\|message-records\|pagetray\|castlist\)'
```

- `container list --all` の `STARTED` は、最後に起きた時刻（UTC）だけ。その後にもう 1 度起こし直すと書き替わる（今朝の castlist.box は 05:36:49 に起き直したが、06:05 にバージョンを上げて起こし直したので、`STARTED` は 06:05 の物になっていた）。
- 止まった時刻と、それまでの起き直しの時刻は、2 つ目の命令の行（launchd の `exited due to` と `Successfully spawned`）に残る。今朝は、pagetray・castlist.box とも 05:34:13 に止まり、05:36:49（castlist.box）と 05:39:05（pagetray）に起き直していた。
- container の exit code と、起こし直す前の `container logs` は残らない（container の CLI の上流の issue #2402）。container の中の process がきれいに止まったのか、VM ごと切られたのかは、ここからは分からない。
- それは、道具が自分で残す記録で分かる（pagetray は 0.7.0 から、castlist は 0.3.0 から。artifact-shelf も同じ形）。`curl -s http://127.0.0.1:8801/api/logs`（artifact-shelf。message-records は `curl -s http://127.0.0.1:8806/api/logs`、castlist は `curl -s http://127.0.0.1:8802/api/logs`）が、終わり方の印と、起こし直す前の時刻つきの行を返す。起きるたびに出る `previous: …` の行が、前回の終わり方（きれいに止まった・panic・誤りで終わった・停止の印なし）。「停止の印なし」は、合図も来ずに切られたことまでで、VM ごと切られた・SIGKILL・メモリ不足のどれかは見分けない（誰が止めたかも、道具からは見えない。上の host の側の記録を合わせて読む）。読み方は artifact-shelf の docs の「[落ちた後に調べる](https://uraitakahito.github.io/artifact-shelf/run.html)」・message-records の docs の「[落ちた後に調べる](https://uraitakahito.github.io/message-records/run.html)」と、castlist の docs の「[落ちた後に調べる](https://uraitakahito.github.io/castlist/run.html)」。
