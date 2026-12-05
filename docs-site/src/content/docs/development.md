---
title: 開発
description: 試験の流し方・ページの置き場のサーバー（artifact-shelf）とメッセージの記録のサーバー（pagetray）とアクターの台帳（castlist）とのつなぎ・生成した client とつなぎの試験・Dependabot の判定の道具・skill の frontmatter・この docs の見方と公開の流れ
---

## 試験

TypeScript の道具（`roster` と判定の道具）は `cli/` の pnpm の project にある。試験は `cli/` で打つ。Node と pnpm は [はじめる](/getting-started/#node-と-pnpm-を入れる) のとおりに入れる（version は `.node-version`）。

```sh
cd cli
pnpm install --frozen-lockfile
pnpm run typecheck   # 型の検査（tsc）
pnpm run lint        # ESLint（TSDoc の書き方も見る）
pnpm run doccheck    # コメントの抜け（TypeDoc。ページは作らない）
pnpm test            # Vitest
```

build は無い。`cli/bin/roster` は `cli/src/cli.ts` を node で直に動かす（Node が型を消して動かす）ので、main を pull すれば次から新しいコードで動く。そのため `cli/src/` には消せる型だけを書き、import の先は `.ts` と書く（`cli/tsconfig.json` の `erasableSyntaxOnly`・`allowImportingTsExtensions`）。GitHub Actions でも上と同じ順に流す（`.github/workflows/test.yml`）。

試験が `tmpdir()` に作る一時の folder は、回ごとに作る `$TMPDIR`（`cli/test/global-setup.ts`。機械の `$TMPDIR` の下の `roster-vitest-*`）の下にでき、回が普通に終わった時に丸ごと消える（消し切れなければ警告を出すだけで、回は落とさない。止めた回の folder は残るが、`$TMPDIR` の直下には 1 つしか増えない）。試験の中で消さなくてよいが、`tmpdir()` の中を読んで（`readdirSync` など）数を当てる試験は書かない（同じ回のほかの試験の物も入る）。何も残らないことを見る試験は、`vi.stubEnv('TMPDIR', <空の folder>)` でその試験だけの folder にする（`cli/test/chrome.test.ts` の「一時の profile を残さない」。前は機械の `$TMPDIR` を読み、試験の残した 88 万の物のため負荷の高い時に 5 秒を過ぎた。AI-68）。

試験の時間の限りは、止まった試験を見つけるための物で、既定は 5 秒。実の process（git・`cli/bin/roster`・node・sh・Chrome）を起こして終わりを待つ試験を 1 つでも持つ file は、頭で `vi.setConfig({ testTimeout: PROCESS_TIMEOUT })`（30 秒）を打ち、何の process を起こすかを注に書く。本物の Chrome を起こす試験は、試験ごとに `CHROME_TIMEOUT`（180 秒）にする（`cli/test/limits.ts`。機械が重い時、CPU の順番待ちだけで 5 秒を越えて落ちた。AI-68）。process を起こす試験を持たない file には打たない（5 秒を越えたら、試験かコードの誤りを探す）。試験の中でわざと待つ（間を空けて試し直す・切れるのを待つ）試験は、待つ長さに合わせた限りを試験ごとに書く（`cli/test/page-next.test.ts` の 20 秒など）。`PROCESS_TIMEOUT` を打った file では、試験ごとの限りをそれより短くしない。

`cli/src/` のコメントの決まり:

- export した関数・型・class・定数と method には、`/** */` で一言を書く（何か・何を返すか）。`pnpm run doccheck` が抜けを止める（設定は `cli/typedoc.json`）。interface の欄には、名前で分からない物にだけ書く。
- `@param`・`@returns` は書かない。引数は、要る時だけ文の中で名前を出して書く。
- `/** */` の中の `<…>` と `@` は `` `…` `` で囲む（TSDoc が HTML や tag と読む。`pnpm run lint` の `tsdoc/syntax` が止める）。
- file の頭の説明は `//` で書く。

## roster のコード

`cli/src/` は層ごとにファイルを分けてある（層の説明は [担当のあいだの決まり](/protocol/#層)）。

| ファイル | 中身 |
|---|---|
| `cli/src/program.ts` | 命令の木（`roster --help`）。`cli/src/cli.ts` が動かす |
| `cli/src/protocol.ts` | 担当の種類・見出しの表・状態の字の形・命令の一覧 |
| `cli/src/commands/` | 決まりの命令（`tpm-side.ts`・`role-side.ts`・`messages.ts`・`launch.ts`・`staff.ts`・`infra.ts`・`page.ts`・`issue.ts`・`review.ts`） |
| `cli/src/roster.ts`・`cli/src/state.ts`・`cli/src/reviews.ts` | 名簿と、状態の folder と、レビューの頼みの記録 |
| `cli/src/transport/` | 連携の口（`types.ts`。居場所の口 `SeatPort` だけ。メッセージは運ばない）と adapter（`cmux.ts`・`file.ts`） |
| `cli/src/mailroom/` | 配りの口（`types.ts`。預ける・数える・取り置く・渡せたと返す、など）と adapter（`nats.ts`。試験用は `memory.ts`）。担当どうしのメッセージは、いつもここを通る |
| `cli/src/mail.ts`・`cli/src/commands/mail.ts` | メッセージを NATS で配る道の、手元の物（受け手の名・名乗り・印・渡した記録）と、hook の命令（`roster mail …`）・TPM 担当の側の片付け |
| `cli/src/tracker/` | 課題管理の口（`types.ts`）と adapter（`jira.ts`・`github.ts`）、課題の Key の形で adapter を選ぶ `routed.ts` |
| `cli/src/guard.ts` | guard |
| `cli/src/usage.ts` | 席の「トークンの使用量」を、Claude Code の session の記録から数える純な関数（回を読む・値段の表・時計の 10 分の枠と種類ごとの行にまとめる）。castlist の数の表へ送る行の形を作る。file も castlist も触らない。写しを読んで castlist へ送る取り込み・片付け・突き合わせは `cli/src/commands/usage.ts`（[決まりの実装](/protocol/#トークンの使用量)） |
| `cli/src/run-role.ts` | 連携の道具が担当の居場所で動かす `roster run-role`（名簿を読んで claude を起こす） |

- **担当の種類を足す**: `cli/src/protocol.ts` の `ROLES` に足し、名の略（`cli/src/castlist.ts`）を書く。skill は `skill-sets/<名前>/.claude/skills/<役割>/SKILL.md`。合わせる物は、次の 3 つに分かれる。
  - **足さないと落ちる物**: 名の略（書き忘れは型の検査で落ちる）。居場所の色の試験（`cli/test/roster.test.ts` の「居場所の色」。色を並べた表に足す。色は、ほかの役割とも、選んだ居場所の地の青とも紛れない物）。docs に、役割の名と TPM 担当の役割の名（小文字）を並べた文を書くなら、古い名の検査の役割の一覧（`docs-site/scripts/check-old-name.mjs` の `PEERS`。並べた値の中の TPM 担当の名を、道具の古い名でなく内の名と見分けるのに使う）。
  - **要る時だけ足す物**: 設定で既定を替えられるようにするなら `cli/src/config.ts`、読むだけの担当なら `cli/src/guard.ts` の読むだけの担当の表。skill が在るかを見てから起こす役割（今は Staff Engineer 担当だけ。`cli/src/commands/staff.ts` の `staffSubject`）なら、試験が作る偽の skill の folder（`cli/test/helpers.ts` の `staffRoot`）。
  - **足すとよい物（足さなくても落ちない）**: 役割の名を並べた試験の表（`cli/test/castlist.test.ts` の名の接頭辞・`cli/test/config.test.ts` の担当ごとの既定）。docs の役割の表（[決まりの実装](/protocol/#居場所の色) の色・[設定](/configuration/) の担当の欄・[skill](/skill/) の一覧）。担当が読む skill の文で、役割を並べた所（`skill-sets/core/.claude/skills/tpm/SKILL.md` の担当の既定の表と設定の欄の並び・`_shared/protocol.md` の頭の役割の並び。docs と食い違わないように）。
- **見出しを足す・変える**: `cli/src/protocol.ts` の `HEADINGS` と、`skill-sets/core/.claude/skills/_shared/protocol.md` の表を合わせる（`check` が揃いを見る）。
- **命令を足す**: `cli/src/program.ts`（か `cli/src/commands/register.ts`）に足し、`cli/src/protocol.ts` の `COMMANDS` にも書く（試験が命令の木との揃いを、`check` が skill と docs の `roster <命令>` が在るかを見る）。
- **道具を足す**: `transport/` か `tracker/` に口を満たす adapter を書き、`cli/src/config.ts` の選択肢と `cli/src/context.ts`（課題管理は `cli/src/tracker/routed.ts`）に足す。上の層は変えない。連携の口は居場所の口だけで、命令は `ctx.seats`（居場所を作る・題と状態・閉じる）を呼ぶ。メッセージは、配りの口（`ctx.mailroom()`。下の「[NATS JetStream（メッセージキュー）とのつなぎ](#nats-jetstreamメッセージキューとのつなぎ)」）が運ぶ。
- **試し方**: 決まりの命令は、連携を `file`（居場所・状態をファイルに書くだけ）にし、配りの口を試験用の口（memory）に替えた project で、cmux も NATS も無しに試せる（`cli/test/helpers.ts`）。実機で担当を起こして試すときは、`ROSTER_STATE` を先に作った一時の folder（`mktemp -d` など）に向けて本物の名簿を汚さない（`ROSTER_STATE` の folder が無いと、`roster` は空の状態を作らずに止まる）。担当の居場所の中で試験を流しても、試験は roster の環境変数（`ROSTER_*`）を抜いてから `roster` を起こす（`cli/src/env.ts` の `withoutRosterEnv`）。
- **道具を直に打つ**: `roster` が起こした session では、guard が `cmux` のメッセージ・状態・居場所の命令と、`acli`・`gh issue` の記録と状態の命令の直打ちを止める（課題を読む命令は止めない。見るのは単純な命令の頭だけなので、commit の文や here-document に道具の名を書いても止まらない）。担当が置き場に消す要求（`curl -X DELETE …/api/pages…`・`…/api/files…`）を直に送るのも、置き場の CLI の消す命令（`artifact-shelf page delete`・`artifact-shelf file delete`・`artifact-shelf api -X DELETE`。前の名の `pagetray` の同じ命令も）を打つのも止める（消してよいのは TPM 担当だけ。担当には環境変数 `ARTIFACT_SHELF_NO_DELETE=1`・`PAGETRAY_NO_DELETE=1` も渡すので、guard をすり抜けても CLI が消さない）。adapter の開発で直に打つときは、命令の頭に `ROSTER_RAW=1` を付ける。

## artifact-shelf（ページの置き場）と pagetray（メッセージの記録）とのつなぎ

担当が置くページと file を DB に持つサーバー（Rust）は、別の repo [artifact-shelf](https://github.com/uraitakahito/artifact-shelf) に、送った記録を持つサーバーは、別の repo [pagetray](https://github.com/uraitakahito/pagetray) にある（pagetray は、もとは、この repo の folder だった物を履歴ごと分けた。2.x まではページと送った記録の両方を持ち、AI-59 で、ページと file を artifact-shelf に写して分けた。pagetray は 3.0.0 から送った記録だけを持つ）。作り・API の一覧・Rust の開発の手引きは、[artifact-shelf の docs](https://uraitakahito.github.io/artifact-shelf/) と [pagetray の docs](https://uraitakahito.github.io/pagetray/)（どちらも「開発」の章）。この repo が持つのは、その API を定義から生成した client（下の「[生成した client](#生成した-clientcastlistpagetray-の定義から)」）で呼ぶ側（`roster page put`・`path`・`list`・`import`・`delete` は `cli/src/commands/page.ts`、`roster file put`・`path`・`list`・`delete` は `cli/src/commands/file.ts`、置き場に頼む足場と控えの folder は `cli/src/commands/store.ts`、送った記録の写しは `cli/src/commands/message-record.ts`）と、つなぎの試験。ページの本文と file の中身は URL の手の道なので、`store.ts` が curl で取る。

- **合わせる版**: `.artifact-shelf-version` に artifact-shelf の版を、`.pagetray-version` に pagetray の版を、`v<版>@<image の digest>` の形で書く（digest はそれぞれの release にある。今は artifact-shelf `v1.0.1`・pagetray `v3.0.0`。artifact-shelf 1.0.1 は定義を替えていないので、`DEFS` の行は `v1.0.0` のまま）。[運用](/operations/#ページの置き場artifact-shelf)の「ページの置き場」と「メッセージの記録」で起こす image も、この版。つなぎの試験（下の「[つなぎの試験](#つなぎの試験)」）が、この版の image に向けて流す。
- **client の定義**: ページと file は artifact-shelf の定義（`cli/gen/gen.sh` の `DEFS` の artifact-shelf の行。今は `v1.0.0`）から作った client（`cli/gen/artifact-shelf-client/`・`store.ts` の `artifactShelfClient`）で、送った記録は pagetray の定義（同じく pagetray の行。今は `v3.0.0`）から作った client（`cli/gen/pagetray-client/`・`pagetrayClient`）で頼む（AI-59 の段 7 で 2 つに分けた。それまでは pagetray 2.0.0 の定義の 1 つの client で両方に送っていた）。送る先は、ページと file が `ROSTER_PAGES_URL`（無ければ `http://127.0.0.1:8801`）、送った記録が `ROSTER_MESSAGES_URL`（無ければ `http://127.0.0.1:8806`。`store.ts` の `pagesUrl`・`messagesUrl`）。
- **送った記録の写し**: メッセージを送るたびに（`cli/src/commands/messages.ts` の `deliver`）、送った記録（`log.jsonl` の 1 行）を、pagetray に `PutMessage`（`PUT /api/projects/<状態の folder の名>/messages/<メッセージの id>`。pagetray 1.1.0 から）で 1 件置く。Product Manager は、メッセージの記録の画面（callboard の `http://127.0.0.1:8803/messages`。callboard 0.3.0 から）で、誰が誰に何を送ったかを見る。
  - 状態は、送った時は `waiting`（届くのを待っている）。受け手の hook が渡した時・届かないまま終わった時に、受け手の側と TPM 担当の側が書き足す（`delivered`・`undeliverable`・`expired`）。`carried`（ほかの道具で運んだ）は、席を起こす時の依頼書で渡した頼みの行（`carrier` が `launch`）と、前の版で cmux が運んだ行（`carrier` の無い行）の状態で、届いたかは置き場に書いていない。
  - 置き場の記録の `from`・`to` は、担当の Key（人が読む名。TPM 担当は `tpm`）。置き場は初めの値から替えないので、頼みのたびに替わる居場所の題では書かない。配りの受け手の名（Key と起こした回の組。`cli/src/mail.ts` の `recipientName`）とは別。送り手の組の無い前の版の行だけ居場所の題に、届く担当の分からない行は宛先の字に落とす。200 字を超える名は頭の 200 字に切り、空になる時は写さない。
  - **写せなくても、送りは止めない**。置き場が応えない・古い版（操作を持たない 404）・形の誤り（400）のどれでも、誤りを投げず、画面にも出さず、状態の folder の `message-records.jsonl` に 1 行（時刻・id・訳）だけ残す。写せた時は残さない。メッセージの id の形が置き場の決まり（英数字と `.`・`_`・`-` で 128 字まで）に合わない時は、字を替えずに、写さない（これも 1 行残す）。置き場が 2xx を返したのに答えを読めない時は、応えない時と分けて「答えを読めない（置けたかは分からない）」と残す。
  - 送り手の付随する id を付けた要求を、置き場が castlist に聞けない（503）・castlist に登録が無いと断った（400 の `/actorRef`）時は、付随する id を外して 1 度だけ置き直す（送り手が空の記録になる）。置けたら、`message-records.jsonl` の行に `"placed": "without-sender"` を付けて残す（この欄の無い行は、写せなかった回）。
  - `deliver` は、写しを待たずに始め（送りを止めない・遅らせないため）、命令の終わり（`cli/src/program.ts` の `runProgram`。どの誤りで終わる時も）で済むのを待つ。この要求だけは 1 回 2 秒で切る（ほかの置き場の要求は 10 秒）。置き場が答えない時は、送る命令の終わりが 2 秒、置き直しが入ると長くて 4 秒遅れる（「送った: …」の行は先に出る）。試験は、試験ごとに `messageRecordsSettled()` で待つ（`cli/test/setup.ts`）。
- **偽の置き場**: `cli/` のほかの試験は、偽の置き場（`cli/test/helpers.ts` の `FakeStore`）で流す。生成した client に差し込む、新しい API の偽物（状態と決まりは本物と同じ。curl の側は本文の GET だけに答える）。API の形（道・引数の名・JSON の欄）が変わったら、`FakeStore` と `store.ts` の `pagesRequest`・`page.ts`・`file.ts`・`reply.ts`（返事の状態）・`review-marks.ts`（レビューの印）・`message-record.ts`（送った記録の写し）を合わせて直す。`FakeStore` は、送った記録を置く要求を `requests` でなく `messagePuts` に入れる（送る命令のたびに出るので、ページと file の要求の並びを見る試験に混ぜない）。受ける file の種類（`file.ts` の `FILE_TYPES`）は、pagetray の定義（`cli/gen/model/pagetray/pagetray.smithy` の `CreateFile`）の一覧と揃える。
- **artifact-shelf・pagetray を上げる時**: その repo で release を出す → この repo で `.artifact-shelf-version`（か `.pagetray-version`）を新しい版と digest にする PR を出す（つなぎの試験が通る）。roster が呼ぶ操作の定義が替わった版なら、同じ PR で `cli/gen/gen.sh` の `DEFS` の行（tag と SHA-256。artifact-shelf の定義に替える時は、service の shape id も）を替えて client を作り直し、`FakeStore` と呼ぶ側を合わせる → [運用](/operations/#版を上げる)の「版を上げる」で container を作り直し、callboard のページの一覧（pagetray ならメッセージの記録）を見る。API を変える変更は、古い cli でも新しい cli でも通る順に分ける。
- **種類と役割の名**: 一覧は `cli/src/` だけが持つ。サーバーは字の形（英小文字で始まり、英小文字・数字・`-` で 32 字まで）だけを見るので、`cli` に種類や役割を足してもサーバーは変えない。
- **だれが消してよいか**: サーバーは人を見分けない。「消してよいのは TPM 担当だけ」という決まりは、`roster page delete`・`roster file delete` と guard（`cli/src/guard.ts`）が持つ。置き場の CLI（`artifact-shelf`。前の名の `pagetray` も）の消す命令（ページも file も）も、guard と、担当に渡す `ARTIFACT_SHELF_NO_DELETE=1`・`PAGETRAY_NO_DELETE=1` で止める。
- **頼む言語**: castlist（2.2.0 から）と pagetray（2.1.0 から。artifact-shelf も）は、言語を付けない頼みに英語の誤りの文を返す。roster は誤りの文を担当にそのまま出すので、生成した client のどの頼みにも `Accept-Language: ja` を付ける（`cli/src/clients.ts` の `askingJapanese`。client を作る 2 か所 `castlistClient`・`pagetrayClient` が通す）。試験の偽の HTTP（`cli/test/next-fake.ts` の偽の handler と、`cli/test/fake-castlist.ts` の偽の castlist）は、この頭の無い頼みを 400 で断るので、client を作る所を足した時の付け忘れは試験が止める。送り手の断りを見分ける字（`cli/src/commands/store.ts` の `UNREGISTERED`）も、この日本語に依る。置き場の CLI（`artifact-shelf`・`pagetray`）の言語は、担当に渡す `ARTIFACT_SHELF_LANG=ja`・`PAGETRAY_LANG=ja`（`cli/src/run-role.ts`）と、`roster start` の出す 1 行の同じ 2 つ（`cli/src/command.ts`）で日本語に決める。

## castlist（アクターの台帳）とのつなぎ

アクターの台帳のサーバー（Rust）は、別の repo [castlist](https://github.com/uraitakahito/castlist) にある（[castlist の docs](https://uraitakahito.github.io/castlist/)）。この repo が持つのは、その API を定義から作った client で呼ぶ側（`cli/src/castlist.ts`・`cli/src/castlist-query.ts`）と、新しい API を話す偽の castlist（`cli/test/fake-castlist.ts`。試験の process の中の HTTP の server）。

- **合わせる版**: 版は 2 か所にある。image の版と digest は `.castlist-version`（`.pagetray-version` と同じ `v<版>@<image の digest>` の形）だけにあり、つなぎの試験が起こす image も、castlist が止まっていて container も無い時に Product Manager へ出す `container run` の 1 行（`cli/src/castlist.ts` の `castlistRunArgs`。volume は `CASTLIST_VOLUME`、今は `castlist-data-v1`）も、`roster setup` が作る castlist も、ここから読む（`cli/src/images.ts`。2026-12-03 t-85wv まで、1 行の版は `CASTLIST_VERSION` の定めに別にあった）。もう 1 つは、client を作る定義の `cli/gen/gen.sh` の `DEFS` の castlist の行の tag（今は、image も `DEFS` も `v2.4.0`。castlist 2.4.0 は、使用量の行に任意の欄 `totalInputTokens` を足した版で、定義の file が替わったので、`DEFS` と client も作り直した）。
- **castlist を上げる時**: castlist で release を出す（castlist の docs の「[release を出す](https://uraitakahito.github.io/castlist/release.html)」）→ この repo で `.castlist-version` と、それを名指す試験（`cli/test/castlist.test.ts` の `expect(pinned.version).toBe(…)`）を新しい版にする PR を出す。定義の file が替わった版なら（注釈だけの変わりも含む。digest が替わる）、同じ PR で `DEFS` の castlist の行（tag と SHA-256）を替えて client を作り直し、偽の castlist（`/healthz` の `version` も）と `cli/src/castlist.ts`・`cli/src/castlist-query.ts` を合わせる。

## callboard（画面のサーバー）とのつなぎ

castlist と pagetray の画面をまとめるサーバー（Rust）は、別の repo [callboard](https://github.com/uraitakahito/callboard) にある（[callboard の docs](https://uraitakahito.github.io/callboard/)）。この repo の cli は callboard を呼ばない（callboard は、人が browser で見る画面だけを持つ）。この repo が持つのは、起こす版と、[運用](/operations/#画面のサーバーcallboard)の手引きだけ。

- **合わせる版**: `.callboard-version` に、起こす callboard の版を `v<版>@<image の digest>` の形で書く（digest は callboard の release にある。今は `v4.0.2`）。DevOps Engineer 担当は、この版で起こす。この file は `roster setup` が読む（`cli/src/images.ts`。動いている callboard の版と比べて「版が違う」と出す）。`roster setup` の試験（`cli/test/setup.test.ts`）の見本の機械と期待の字は、この版を写しているので、版を上げる時は一緒に替える。callboard を相手にしたつなぎの試験は、この repo に無い（callboard の側が、出した版の castlist と pagetray を相手に試験を流す）。
- **callboard を上げる時**: callboard で release を出す（callboard の docs の「[release を出す](https://uraitakahito.github.io/callboard/release.html)」）→ この repo で `.callboard-version` を新しい版と digest にする PR を出す → [運用](/operations/#画面のサーバーcallboard)の「版を上げる」で container を作り直す。castlist・pagetray の版も上がる時は、`.castlist-version`・`.pagetray-version` の PR と起こし直しを先に済ませる。
- **画面の URL**: アクターのプロフィールの画面の URL（`roster castlist …` と `roster incident timeline` が出す）は、callboard の物（`<callboard>/actors/<id>`。`cli/src/castlist.ts` の `callboardUrl`。既定は `http://127.0.0.1:8803`、`$ROSTER_CALLBOARD_URL` で替えられる）。castlist は 2.0.0 から画面を持たない。メッセージの記録の画面も、callboard の物（`http://127.0.0.1:8803/messages`。0.3.0 から）。ページの一覧も、callboard の物（`http://127.0.0.1:8803/pages/`。0.4.0 から。Key の画面は `/pages/?project=<状態の folder の名>&key=<Key>`）。pagetray は 2.0.0 から画面を持たず、前の画面の URL（`http://127.0.0.1:8801/`・`/<project>/`・`/<project>/<Key>/`・`/messages`）は 404 を返す（前の URL から callboard へは移さない）。この repo の docs と skill と命令の字は、callboard の画面を指す。置いたページの URL（`http://127.0.0.1:8801/<状態の folder の名>/<Key>/…`）は、artifact-shelf が持つ物で、変わらない（AI-59 の前は pagetray が同じ口で持っていた）。

## hexascope（使用量を見る画面）とのつなぎ

AI の使用量（トークンと額）を、見る人が選んだ欄で見る画面（egui の WebAssembly）は、別の repo [hexascope](https://github.com/uraitakahito/hexascope) にある（[hexascope の docs](https://uraitakahito.github.io/hexascope/)）。castlist の `ListUsage`（`GET /api/usage`）を読むだけで、この repo の cli は hexascope を呼ばない。この repo が持つのは、起こす版と、[運用](/operations/#使用量を見る画面hexascope)の手引きだけ。

- **合わせる版**: `.hexascope-version` に、起こす hexascope の版を `v<版>@<image の digest>` の形で書く（digest は hexascope の release にある。今の版は、この file の中身を見る。0.4.0 までは前の名 usagescope で、版の file も `.usagescope-version` だった）。DevOps Engineer 担当は、この版で起こす。この file を読む試験は無い（hexascope を相手にしたつなぎの試験は、この repo に無い）。
- **hexascope を上げる時**: hexascope で release を出す（hexascope の docs の「[release を出す](https://uraitakahito.github.io/hexascope/release.html)」）→ この repo で `.hexascope-version` を新しい版と digest にする PR を出す → [運用](/operations/#使用量を見る画面hexascope)の「版を上げる」で container を作り直す。castlist の版も上がる時は、`.castlist-version` の PR と起こし直しを先に済ませる。

## Archify（図を描く道具）とのつなぎ

文書の「流れ」「前と後」の図は、[Archify](https://github.com/tt-a1i/archify)（Apache-2.0。Node の CLI）で描く。担当が図の意味を下書き（`*.draft`）に書き、`roster figure draft` が JSON にし、`roster figure embed` が Archify で SVG にし、文書の図の決まり（`skill-sets/core/.claude/skills/_shared/figures.md`）の形に整えて埋める（AI-43・t-p9s6）。見た目の確かめと位置の直しは、skill `figure-fix` が agent type figure-fixer（`skill-sets/core/.claude/agents/figure-fixer.md`。Haiku・道具は Read と Bash・`omitClaudeMd`）で、文書の図の写し（`roster figure shot`）を見てする。

- **合わせる版**: `.archify-version` に `<tag>@<commit>` の形で書く（今は `v3.3.2`）。Archify は npm に無いので、`roster figure setup` が tag を浅く取り、`archify/` だけを取り出し、取った HEAD の commit が印と同じかを git で見てから、`$XDG_DATA_HOME`（無ければ `~/.local/share`）の `roster/tools/archify/<commit>/` に置く（一時の folder から rename で置くので、いくつもの席が同時に打っても壊れない）。ほかの命令は取りに行かず、置いていなければ止まる（`cli/src/figure/archify.ts`）。Archify の版を見に行く外への問い合わせは、`ARCHIFY_UPDATE_CHECK_DISABLED=1` で止めて呼ぶ。
- **箱の幅と字の大きさ**（`cli/src/figure/fit.ts`・`cli/src/commands/figure.ts`）: Archify の workflow は描く幅を自分で決め、文書の幅（760）より広いことが多い。整える時に 760 へ縮めるので、縮める分だけ字を大きくし（映る字は箱の名 13px・補いと線の字 10px）、見立てた割合で、その字が入る幅と高さを JSON の箱の `width`・`height` に書いて描き直す。実の割合（760 ÷ 描く幅）が見立て以上になれば決まり、下回れば見立てを割線で下げて描き直す（1〜4 回）。割合が 0.3 を下回る図・8 回で決まらない図は、字が長すぎるので止まる。workflow でない図（lifecycle など）は箱を合わせないので、描く幅が 760 を超えれば止まる。
- **guide**: `roster figure guide "<場面>"` は Archify の `guide` を `--lang en` で打つ（Archify の guide は、日本語の場面を中国語で答えるため）。書き手が図の種類を選ぶ時に使う（`_shared/figures.md` の「6. Archify で描く」）。
- **検査と、描けない図**（`cli/src/commands/figure.ts`）: `roster figure validate <JSON>` は、embed と同じ形（standard・凡例を消す・割合が決まるまで箱の幅と高さを決め直す）で Archify に描かせ、描けなければ、誤りの診断ごとに、JSON の場所と直し方を `[位置]`（箱の位置を替える直し。`figure-fix` の skill が当ててよい。先に並べる）と `[意味]`（線の端・帯・字を替える直し。書き手が直す）に分けて並べる。`roster figure embed` は、描けない図があっても、ほかの図は埋めて置く用の file を書き、描けない図の目印は残して、図ごとの訳を並べる。`--figure <JSON>` を付けると、名指した図が埋まれば通り、ほかの図の訳は「置く用の file にこの図が欠けている」と添えて並べる（skill を図ごとに呼ぶので、ある図の誤りが、ほかの図の直しを止めないように）。埋めた図の根には、JSON の印（symlink を解いた path の hash の頭 12 字。`data-src`）を書き、`roster figure shot --figure <JSON>` がその図だけを検査して撮る（skill が図の名を組み立てて探さなくて済むように。置くページに機械の path を載せないよう、path そのものは書かない）。
- **整える**（`cli/src/figure/tidy.ts`）: Archify の SVG から、埋め込みの字形（JetBrains Mono）・Archify の CSS・metadata（NOTICE の文）・絵の印・対話の印を外し、色の変数を当てる style（図ごとの class で閉じる）・`width="100%"` と `max-width`・`lang="ja"`・`role="img"` と `aria-label`（JSON の `meta.title`）・id の頭（図ごと）・作図の 1 行の注を足す。箱の中の字は、大きくした分、上下の中ほどに並べ直す。
- **寸法の検査**（`cli/src/figure/check.ts`）: `roster figure shot` が、図ごとの HTML に検査の script を入れて Chrome の `--dump-dom` で読み、字が箱の内側 6px（映る px）の余白に入るか・字と字の重なり・線の字とその地（`c-mask`）と帯の名が箱に重なるか・線の字が地からはみ出すか・映る字が 9.5px より小さいかを数える（model を使わない。重なりは縦横とも 1px を超えた時だけ）。帯の枠線との傷（線の字の地を帯の枠線が通る・線が帯の枠線と 6px より近く平行に 20px より長く走る（帯の間の中ほどは除く）・線が帯の名の外枠と 8px より近い）は、助言（`  - 助言: ` の行）として数えて並べるが、shot を止めない（下の「帯の枠線から離す」が先に離し、残るのは離せなかった物。t-69tc）。script の判じは、Chrome のある手元でだけ流す試験（`cli/test/figure-chrome.test.ts`。CI では飛ぶ）で見る。Chrome の在り処は `$ROSTER_CHROME` で替えられる。Chrome に渡す旗（keychain を読ませない旗・headless・profile）は、`roster chrome` と同じ `cli/src/chrome.ts` の `chromeArgs` で組み、Chrome も同じ `resolveChrome` で選ぶ（旗の組みは、ここ 1 か所）。`$ROSTER_CHROME` の名が Chrome の仲間でないと断るので、受けた引数を見る包みで試す時は、包みの file を Chrome の仲間の名（`chrome` など）にする。段 0 の試しでは、字が箱の枠に触れるだけの軽いはみ出しを、Haiku・Sonnet が画像から見落とし、寸法の検査は見つけた（AI-43 の result-1）。
- **帯の枠線から離す**（`cli/src/figure/clear.ts`・t-69tc）: Archify は、線の字を帯の枠線に載せ、線を帯の枠線の際に通すことがある。位置の欄（`labelDy` など）を替えると Archify が線を引き直して別の傷が出る（t-p9s6 の 20 図の比べで、傷のある 10 図のうち figure-fixer が直せたのは 1 図）ので、`roster figure embed`（と validate・check の描き）は、workflow の図だけ、整えた後の SVG の座標だけを動かす（model を使わない）。(1) 線の中の所（両の端の区切りでない、横か縦の所）が帯の枠線と近く平行なら、帯の間の中ほど（ほかの平行な線があれば、その線と枠線の間の中ほど）か、いちばん外の枠線から 14px 外へ寄せ、`data-composition-points` と `d`（角は Archify と同じ 8 の Q。始まりと終わりの所は端の分の 8 を残す）を書き直し、その所に載る線の字も一緒に動かす。隣の区切りの向きが変わる・箱や帯の名に当たる・ほかの線の字の地の下を通る・ほかの線と重ねて走る所へは寄せない。一緒に動いた字の行き先がふさがっていれば、自分の線に沿って置き直し、置けなければその寄せ先を捨てる。寄せは、動く物が無くなるまで 3 回まで回す（寄せた所が空けた場所に、別の所が寄せられるため）。(2) 線の字の地を帯の枠線が通るなら、自分の線に沿って（線の上・線の両わき）、帯の枠線から 3px・箱・帯の名・ほかの字・ほかの線・自分の線の端に当たらない、元に近い所へ地と字をずらす。置ける所が無ければ動かさない（寸法の検査の助言に残る）。embed は動かした物を `  ずらした: ` の行で並べる。図の意味（帯・箱・字・色・線の端）は変えない。
- **下書きと、意味の突き合わせ**（`cli/src/figure/draft.ts`・t-p9s6）: 書き手は図の意味を下書き（`figs/<名>.draft`。1 行に 1 つの物で、`題`・`帯`・`箱`・`線` の行。書き方は `_shared/figures.md` の「6. Archify で描く」）に書き、`roster figure draft <下書き>` が隣の同じ名の `.json` に workflow の JSON を書く（書く先は選べない。同じ下書きからはいつも同じ JSON。箱の id は `<帯の id>_<箱の id>`）。書き違いは、みな行の番号つきで並べて止まる。`roster figure validate`（下書きか、隣に下書きのある JSON）と `roster figure embed`（目印が `.draft` の時は必ず）は、JSON が、位置の欄（下の `PLACEMENT_FIELDS`。下書きで `@` を付けた箱の列は除く）を除いて、下書きから作った JSON と同じかを見て（鍵を並べ替えた全体の字で比べる。足された欄・帯や箱や線の順・同じ行の重なりも違いになる）、違えば止まる（embed は埋めない）。名指しは、下書きでも、隣に下書きのある JSON でも同じ図になる（`figurePair`。図の印は下書きの path から）。目印が JSON を指す前の図は、今までどおり突き合わせない。`embed` の `--out` は、書き手の file の名の拡張子の前に `.out` を足した物だけを書ける。
- **位置の書き替え**（`roster figure nudge`）: 下書きから作った JSON の位置の欄（`PLACEMENT_FIELDS`。Archify v3.3.2 の `workflow.schema.json` から選んだ、箱の `col`・`yOffset` と、線の `labelDx`・`labelDy`・`labelSegment`・`labelAt`・`fromSide`・`toSide`・`route`・`channelX`・`channelY`・`bias`・`via`）だけを `--set <path>=<JSON の値>` で書き（`--unset <path>` で消す。前に無かった欄を直しの後に戻す時。箱の列は消せない）、前と後の値を出す。意味の欄・知らない欄・知らない番号・schema の外の値（型・enum・範囲）・下書きで `@` を付けた箱の列・下書きの無い JSON は断り、JSON を変えない。`--list` は箱と線の番号の表。validate の直し方の `[位置]` には、そのまま打てる nudge の 1 行を添える（`@` の箱の列を動かす直しは `[意味]` と同じ扱い）。Archify の版を上げたら、`PLACEMENT_FIELDS` と `placementValueError` を schema と照らして揃える。
- **visual-check**（`roster figure check`）: 図 1 つを、embed と同じ回し方で縮める割合と箱の幅を決めてから（文書に埋める図と同じ形を写すため）、`$TMPDIR/roster-figure-check-<図の印>/round-<回>/` で Archify の `finalize`（standard）と `visual-check --require-provenance` に通し、測りの結果と 1440×900 の明るい・暗いの png の path を出す（回ごとに folder を分けるのは、変えた図には新しい folder を使う Archify の決まりのため。同じ回を流し直す時は、その回の folder を作り直す）。HTML は終わりに消し、png は残す。visual-check は model を呼ばない。figure-fix は、この命令を測りの関門に使い、傷を見て判じるのは文書の図の png（`roster figure shot`）でする（visual-check の写しは Archify の見る画面で図が小さく縮んで映り、文書の図の傷を見落とした。t-p9s6 の 20 図の比べ）。
- **figure-fixer の席の guard**（`cli/src/figure/fixer-guard.ts`）: hook の入力の `agent_type` が `figure-fixer` の時、shell の命令は `roster figure` の draft・validate・embed・check・nudge・shot の 1 つだけを通し（shot の `--dir` は止める）、命令をつなぐ・書き出す字（`;`・`&`・`|`・`<`・`>`・`` ` ``・`$`・`\`・改行）を止める（図の JSON を手で書き替えさせない）。Write・Edit は agent の定義の `tools` で渡さない（書き手の席の guard の hook は Bash・Monitor だけを見るため）。
- **fork の skill の agent type の guard**（`cli/src/fork-agent-guard.ts`・台帳 #956）: hook の入力に `agent_id` と `agent_type` がある時（subagent の中）、subagent の写し（`transcript_path` が親の写しなら `<親の名>/subagents/agent-<id>.jsonl`）の初めの入力から `Base directory for this skill: <folder>` を読み、その `SKILL.md` が `context: fork` で `agent` が `agent_type` と違えば、shell の命令を止める（席が新しい種類をまだ読み込んでおらず、`general-purpose` に落ちた時）。写し・skill が読めない時は通す。
- **Archify が起こす Chrome**（`cli/src/figure/archify.ts` の `runArchify`）: Archify の `finalize`（browser-check）と `visual-check` は、Chrome を keychain に触らない旗なしで起こす（`export-svg` は Chrome を使わない）。`runArchify` は、`roster chrome` と同じ選び（`$ROSTER_CHROME`・既定の在り処）の Chrome が在れば、Archify の folder に起こし役の script（`roster-chrome`。`exec` で Chrome に替わり、`--use-mock-keychain --password-store=basic` を前に足す）を書き、`ARCHIFY_CHROME` で渡す（台帳 #402〜#404 と同じ、keychain のダイアログを出さないため）。Chrome が無ければ渡さず、Archify が自分で探す。
- **Archify を上げる時**: `.archify-version` を新しい tag と commit にし、`roster figure setup` で取り、試験の fixture（`cli/test/fixtures/archify/workflow-light.svg`）を新しい版の `export-svg` の出力で出し直す（埋め込みの字形の base64・CSS・NOTICE の文は短い置き字に縮める。外の字形と Archify の CSS を repo に入れないため）。`pnpm test`（Chrome のある手元で。`figure-chrome.test.ts` が、整えた図が通り、崩した図が止まることを見る）と、本物の Archify と Chrome で `roster figure embed`・`roster figure shot` を数点流して、整えた図を明るい・暗いで見る（CI では Archify を取りに行かない）。整える処理は Archify の SVG の形に依るので、新しい版の SVG で次が保たれているかも見る: 箱の `<g data-node-id>` の中に `<g>` が無い（icon を外した後）・線の字の `<g data-edge-label>` の中に `rect.c-mask` と `<text>` がある・id を指すのが `url(#…)` と `href="#…"` だけ・字の大きさが `font-size` の属性にある・帯が `data-composition-frame-kind="lane"` の rect で、線の `path` に点の並び（`data-composition-points`）と線の字と同じ `data-edge-key` がある（帯の枠線から離す処理と寸法の検査の助言が読む）。

## NATS JetStream（メッセージキュー）とのつなぎ

担当どうしのメッセージを預かって配る段取り（取り置き・渡せたの確かめ・渡し直し・上限・期限）は、自前で作らず、[NATS](https://nats.io/) の JetStream に任せる。roster が持つのは、それを包む「配りの口」（`cli/src/mailroom/types.ts` の `Mailroom`）と、NATS の言葉（stream・consumer）に写す adapter（`cli/src/mailroom/nats.ts`。公式の client `@nats-io/transport-node`・`@nats-io/jetstream` を使う）。担当どうしのメッセージは、いつもこの口を通る（連携の道具の cmux は運ばない。設定の `messages` は `nats` だけを受け、`cmux` は誤り。`cli/src/config.ts` の `messagesField`）。

- **命令からの使い方**（決まりは[担当のあいだの決まり](/protocol/#メッセージを-nats-で配る道)）:
  - 周り（`cli/src/context.ts` の `Context`）の `mailroom()` が、配りの口を要る時に 1 度だけ作る（NATS の client は、その時に初めて読む。使わない命令と guard の起動を遅くしない。client が `node_modules` に入っていないと、ここで読めず、送る命令は「メッセージキューが応えません」で止まる。[運用](/operations/#依存が増えた-pr-を-merge-した後)）。命令の終わり（`cli/src/program.ts` の `runProgram`）で閉じる。URL は `$ROSTER_NATS_URL`（既定 `nats://127.0.0.1:4222`）、箱を分ける名は状態の folder の名。
  - 送る所（`cli/src/commands/messages.ts` の `deliver`）は、受け手の名乗りを見ずに、受け手の名（`cli/src/mail.ts` の `recipientName`）の箱に置く。送る前の検査（`assertRead`）は、自分の名乗りが効いていれば `assertHandedOver`（配りの口の `lag`・`peek`・`counts` を聞く。本文は出さず、後の hook に渡させる）、効いていなければ `assertUnclaimed`（本文を命令の結果に出して 1 度止まり、見せた物を `shownLines` が覚える）。課題に記録を書く命令は、記録の前に置けるかを確かめる（`assertReachable`）。配りの口が応えない時は、どの送る命令も `queueDown` の誤りで止まる（`roster ask devops` も）。`roster report incident` だけは、その誤り（`QueueDownError`）を受けて台帳に書き、送っていない事を出して 0 で終わる（`reportIncident`）。名乗っている時の検査は、その頭で、hook が自分宛てを渡した直後（2 秒の内。`FRESH_MS`）の送りを 1 度止める（`assertNotFresh`。手元の渡した記録と `ctx.now()` で比べ、配りの口には聞かない）。1 度の返答で並べた送る命令を止めるための物で、会話の記録を見る guard の守り（`cli/src/commands/mail.ts` の `mailGuard`）は、Claude Code 2.1.332 では働かない（PreToolUse の時に、その返答の行がまだ書かれていない）。
  - hook の命令は `cli/src/commands/mail.ts`（`mailClaim`・`mailRelease`・`mailGate`・`mailWait`・`mailPrompt`）。席に付けるのは `cli/src/guard.ts` の `guardSettings`（どの席にも付ける。前の版が付けた `roster returned check` は付けない。その命令は、前の版が起こした席の hook のために、何もしない命令として残してある。`cli/src/program.ts`）。`roster mail gate` は、Bash を使い終えた後の hook（`PostToolUse` と `PostToolUseFailure` の両方）に付ける（結果を pipe で切ると、止まった命令も Claude Code には「成功」に見えるため。出力の JSON の event の名は、入力の `hook_event_name` に合わせる）。hook は、どの誤りでも exit 0 で終わる。exit 2 で終わるのは、待つ命令が本文を取り置いた時だけ。
  - TPM 担当の席にだけ、手を止める時の hook に `roster reply-language check`（`cli/src/commands/reply-language.ts`。数える関数は `cli/src/reply-language.ts`）を、待つ hook の後ろに付ける（`guardSettings` の role が無い時。t-jen6）。入力の `last_assistant_message`（最後の返事の字）から、コードの枠・`` `…` ``・`>` で始まる行・`/` を含む英数字と記号の塊（URL と path。続く日本語は残す）を除き（`` `…` `` で囲まない file の名と命令の名は除かない）、残りの字が 20 字以上で、仮名と漢字が 2 割より少なければ、`{"decision":"block","reason":…}` を返して日本語で書き直させる。書き直させるのは 1 回だけ: 書き直させた時に状態の folder の `reply-language/<session>.jsonc` に印を書き、次の Stop が「印が 3 分の内、かつ `stop_hook_active` が true」の時だけ、書き直しの回として止めずに通す（`stop_hook_active` だけでは、`roster mail wait` が起こした回も通してしまう。印だけでは、書き直しの途中で人が割り込んだ回を通してしまう）。3 分を過ぎた印は、動くたびに消す。残る穴: 書き直しの途中で人が Esc で止めると印が残り、その 3 分の内にメッセージで起こされた回が英語で終わると、書き直しの回と取り違えて通し、`rewritten` と書く。手を止めるたびに、状態の folder の `reply-language.jsonl` に 1 行（時刻・session・道 `ok`・`short`・`block`・`rewritten`・割合・数えた字の数・`stop_hook_active`）を書く。返事の字は書かない。どの誤りでも何も返さずに 0 で終わる。`cli/bin/roster` が node を起こせない時の exit 2 で席を止めないよう、hook の命令は `… reply-language check || true`。
  - 待つ命令（`roster mail wait`）は、`cli/bin/roster` が `cli/bin/roster-mail-wait`（sh）に回す。NATS の CLI（`nats`。`$ROSTER_NATS_CLI` に path を書けばそれ、`none` なら使わない）があれば、sh が段を 2 つ（`roster mail wait --arm`・`--check`。`cli/src/commands/mail.ts` の `mailArm`・`mailCheck`。exit code は `WAIT_STEP`）Node.js で短く動かし、その間を `nats sub <宛名> --count 1`（配りの口の `beacon`。聞くだけで、取り置かない。URL は環境変数 `NATS_URL` で渡す）で待つ。合図は新しく置かれた時だけ来るので、取りこぼしは 5 分ごとの見直しで、取れないまま箱に残っている物（`--check` が `soon` と返す）は 30 秒ほど後の見直しで拾う。待つ者の印が自分かは、印の pid が sh の pid かで見る。CLI が無い・配りの口が `beacon` を持たない（試験用の口）・合図の空振りや CLI の失敗が続く時は、sh が `exec` で `mailWait`（Node.js が待ち続ける）に替わる。sh の試験は `cli/test/mail-wait-sh.test.ts`（node と nats を偽物に替える）。
  - 担当が Bash を使う前の guard（`cli/src/commands/infra.ts` の `guard`）は、残っている待つ命令を止める（`settleWaiter`。subagent の中では止めない）。
  - Claude Code の process の番号を知る道は `cli/src/mail.ts` の `claudePid` の 1 つ: 自分の親の process をたどり、環境変数（`CMUX_CLAUDE_PID`・`CLAUDE_PID`）の番号が親の列に居ればそれ、無ければ親の列で命令の名が `claude` の物。分からなければ名乗らない。process を見る・止めるのは `Context` の `procs`（試験は偽の表に替える）。
  - 届いた時刻は、`cli/src/seen.ts` が、運んだ道が `nats` の行について、手元の渡した記録（`delivered.jsonl`）から決める。前の版で cmux が運んだ古い行（`carrier` の無い行）は、もう増えない古い記録（`deliveries.jsonl`・`shown/`・`returned.jsonl`）から決める（読むだけ。連携の道具には聞かない）。置き場の記録への書き足しは `cli/src/commands/message-record.ts`（`copyMessageRecord` の 3 つ目の引数）。書き足す記録は、送り手の `log.jsonl` を読まず、配りの口の 1 通が運ぶ欄（`Letter` の `labels`。`deliver` が Key・見出し・送り手と受け手の Key・送った時刻を入れる）から作る（`cli/src/commands/mail.ts` の `sentFrom`）。
  - 試験は、`cli/test/helpers.ts` の `world()` が渡す試験用の口で流す（`world().office` が預かる側で、周りごとに別の口＝別の process。`world().procs` が偽の process、`world().pass(ms)` が時計。既定では、置かれた物を、受け手の席の hook がすぐ渡した事にする。`world().hold(<受け手>)` した受け手の分は、`release` まで箱に残る）。名乗った担当の居る世界は `cli/test/mail-helpers.ts`。本物の NATS と本物の Claude Code の hook での確かめは、ふだんの `pnpm test` には入っていない。

- **NATS の中の作り**: 箱（stream）が 3 つと、受け手ごとの取り口（consumer）。箱の名は `roster-<状態の folder の名>-log`・`-work`・`-adv`。
  - 記録の箱（`-log`）: 置かれた物をみな残す（30 日）。同じ id の置き直しを 1 通にする窓（2 分）を持つ。
  - 配る箱（`-work`）: 記録の箱から写しを受ける。渡せたと返った物は消える。届かないまま残った物は 72 時間で消える。**写しを受け始める位置を、箱を作った時刻からにしてある**（書かないと、配る箱を作り直した時に、記録の箱の中身をみな写し直し、届いた物まで渡り直す）。
  - 知らせの箱（`-adv`）: 渡し直しの上限を超えた時に NATS が出す知らせを溜める（30 日）。
  - 取り口: 自分の宛名だけを取る。取り置き 30 秒・渡すのは 5 度まで・1 度に取り置けるのは 20 通まで。
- **段取りの値**は `cli/src/mailroom/types.ts` の `MAILROOM_LIMITS` の 1 か所に書く。箱と取り口は、adapter が要る時に作る（あれば作らない）。値を変えても、もうある箱と取り口は変わらない（変える時は、箱を作り直す手順を足す）。
- **合わせる版**: `.nats-version` に、合わせる NATS の版を `v<版>@<image の digest>` の形で書く。[運用](/operations/#メッセージキューnats)で起こす image も、この版。設定は `nats/nats-server.conf`。
- **試験用の口**: `cli/src/mailroom/memory.ts`。NATS と同じ振る舞いを、memory の上で、渡された時計で動かす。
- **つなぎの試験**: 配りの口が守る振る舞いの試験は `cli/test/mailroom-contract.ts` に 1 つだけ書き、試験用の口（`cli/test/mailroom-memory.test.ts`。ふだんの `pnpm test`）と本物の NATS（`cli/test/mailroom-nats-e2e.test.ts`）の両方に流す。本物に向けた試験は、`$ROSTER_E2E_NATS_URL` に動いている NATS の URL がある時だけ流れる（CI の `nats-e2e.yml` が、`.nats-version` の image を起こして流す）。振る舞いを足す・変える時は、この試験に足して、両方が通ることを見る。
- **手元で流す**: NATS を手元で起こして（[運用](/operations/#メッセージキューnats)の起こし方か、release の binary を `-c nats/nats-server.conf` に倣った設定で）、`cd cli && ROSTER_E2E_NATS_URL=nats://127.0.0.1:<port> pnpm exec vitest run test/mailroom-nats-e2e.test.ts`。試験は、回ごとに違う名の箱を作る（消さない。試しの NATS は、済んだら data ごと消す）。

## 生成した client（castlist・pagetray の定義から）

castlist・artifact-shelf・pagetray の API は、それぞれの repo の Smithy の定義（`model/`）に書いてある。roster が呼ぶ TypeScript の client は、その定義から smithy-typescript で生成し、`cli/gen/<repo>-client/` に入れる（AI-36）。今は castlist の client（`cli/gen/castlist-client/`）と artifact-shelf の client（`cli/gen/artifact-shelf-client/`）と pagetray の client（`cli/gen/pagetray-client/`）で、`cli/gen/gen.sh` の `DEFS` に書いた release の tag の定義から作る（今は castlist が `v2.2.0`、artifact-shelf が `v1.0.0`、pagetray が `v3.0.0`）。roster は、castlist・置き場・メッセージの記録に送る物をみな、これで送る（置き場の本文を取る curl だけが外）。

```sh
cd cli
pnpm install --frozen-lockfile   # tsc と、client が引く @smithy/* など
gen/gen.sh                       # 定義を tag から取り直し、client を作り直す
gen/gen.sh --check               # 取った定義の digest と、作り直した物が入れた物と同じかを見る（CI が流す）
```

- **入れる物**: 取った定義（`cli/gen/model/<repo>/`）と、client ごとに生成した TS（`src/`）・tsc で build した JS（`dist-cjs/`）と型（`dist-types/`）・生成した `package.json`。手で直さない。生成した TS は拡張子の無い import なので、Node が型を消して直に動かせない。そこで build した CJS を入れ、ESM の roster からは `createRequire` で読み、型は `dist-types/` から `import type` で取る（`cli/test/gen-clients.test.ts`）。roster は今までどおり build 無しで動く。`cli/gen/` は `pnpm run lint`・`typecheck`・`doccheck` の外に置く。
- **固める物**: 取る定義の repo・release の tag・SHA-256 は `cli/gen/gen.sh` の `DEFS` の 1 か所に書く。Smithy の CLI の版と digest も `gen.sh` に（pagetray の `ci/gen.sh` と同じ版）、生成器の版は `cli/gen/smithy-build.json` に書く。`smithy-build.json` に名指した Maven の物は、公開から 2 日たっていなければ `gen.sh` が止める（pnpm の `minimumReleaseAge` に合わせた物）。
- **定義を上げる・足す**: `DEFS` の行を替える・足す（1 行に 1 つの file。client を作る file の行には、5 つ目の欄に service の shape id（`ai.artifactshelf#ArtifactShelf` など）を書く。artifact-shelf と pagetray の定義が使う `ai.common` は、castlist の `common.smithy` の行の物を使う）。`gen/gen.sh` を流し、取った定義と作り直した client を同じ commit に入れる。生成した `package.json` の依存が `cli/package.json` の `dependencies` に無ければ `gen.sh` が止めるので、`pnpm add` で足す。
- **使う所**: 読むのは `cli/src/clients.ts`（作る時に必ず書く設定・読み込み・server を問わずに 1 つ送る所 `sendOnce`（client を作る・送る 1 回を切る・誤りを読む）・答えの欄の名を `snake_case` に直す `toSnake`。呼ぶ側の code と `--json` に出す形を、前の API の形のまま使うため）。答えを Reply の形に直すのは server ごと（castlist は `viaNext`、pagetray は `viaPagetray`）。client を作るのは server ごとに 1 か所（castlist は `cli/src/castlist.ts` の `castlistClient`、pagetray は `cli/src/commands/store.ts` の `pagetrayClient`）。castlist を読む操作の、旗（前の API の引数の名）と新しい操作・引数の対応と、答えを前の API の形に直す所は `cli/src/castlist-query.ts`、置き場の API（ページ・file・返事の状態・レビューの印）の対応は `cli/src/commands/store.ts` の `pagesRequest`。作る時に `maxAttempts: 1` と `retryMode` などを書き、送り直さず、`AWS_*` の環境変数と `~/.aws/config` を読ませない（生成した `runtimeConfig` は、書かない欄をそこから読み、3 回まで送り直す）。生成した client は使う時だけ読む（送る物の無い guard の起動を遅くしない）。試験は `Context` の `clients` に、偽の HTTP の handler を持つ client を作る関数を入れる（`cli/test/castlist-next.test.ts`・`cli/test/page-next.test.ts`。偽の handler は `cli/test/next-fake.ts`）。
- **CI**: `.github/workflows/test.yml` の `gen` の job が `gen/gen.sh --check` を流し、続けて入れた物（client ごとの build した JS と取った定義）を 1 byte 替えると `--check` が落ちることを見る。

### つなぎの試験

`.github/workflows/pagetray-e2e.yml` の `e2e` の job が、castlist（`.castlist-version` の版）と artifact-shelf（`.artifact-shelf-version` の版）と pagetray（`.pagetray-version` の版）の image を digest で pull し（`.github/scripts/pull-image.sh`。`nats-e2e.yml` も同じ。registry の一時の誤りは、取るのだけを 3 度まで試し、取り直した回は warning を出す。試験は流し直さない）、同じ docker の network で起こす（castlist は `127.0.0.1:8812`、artifact-shelf は `127.0.0.1:8811`、pagetray は `127.0.0.1:8813`。volume は付けず、空の DB で起こす）。起きた物の `/healthz` の `version` が、書いた版と同じかを見る。artifact-shelf と pagetray は、`ARTIFACT_SHELF_CASTLIST_URL`・`PAGETRAY_CASTLIST_URL` で castlist に送り手を聞く。そこへ roster で、`cli/test/pagetray-e2e.test.ts`（`roster page put`・`path`・`list`・`import`・`delete` を `cli/src/` のすべての役割とページの種類で 1 枚ずつ置いて読む・file・返事の状態・レビューの印・送った記録を置いて `ListMessages` で読む）と `cli/test/castlist-e2e.test.ts`（登録・出来事・線・model と effort・find・show・events・settings、送り手の付いたページと file を置くと置き場が castlist に聞いてアクターを残すこと）を流す。

- 試験に向ける URL は `ROSTER_E2E_PAGES_URL`（置き場。artifact-shelf）・`ROSTER_E2E_MESSAGES_URL`（送った記録。pagetray。無ければ `ROSTER_E2E_PAGES_URL` と同じ。1 つの口で両方を持つ pagetray 2.x に向ける時）・`ROSTER_E2E_CASTLIST_URL`（castlist）。`ROSTER_E2E_PAGES_URL`・`ROSTER_E2E_CASTLIST_URL` が無ければ、その試験は飛ばされる（ふだんの `pnpm test`）。
- 手元で流す: castlist・artifact-shelf・pagetray の、`.castlist-version`・`.artifact-shelf-version`・`.pagetray-version` の tag の source から server を build し（`cargo build --release --bin castlist-server`・`--bin artifact-shelf-server`・`--bin pagetray-server`。その repo の checkout の外の `--target-dir` に）、動いている置き場と castlist と重ならない port で起こす。例 `CASTLIST_DB=<一時の folder>/castlist.db CASTLIST_LISTEN=127.0.0.1:8812 castlist-server`・`ARTIFACT_SHELF_DB=<一時の folder>/shelf.db ARTIFACT_SHELF_LISTEN=127.0.0.1:8811 ARTIFACT_SHELF_CASTLIST_URL=http://127.0.0.1:8812 artifact-shelf-server`・`PAGETRAY_DB=<一時の folder>/messages.db PAGETRAY_LISTEN=127.0.0.1:8813 PAGETRAY_CASTLIST_URL=http://127.0.0.1:8812 pagetray-server` の後に、`cd cli && ROSTER_E2E_PAGES_URL=http://127.0.0.1:8811 ROSTER_E2E_MESSAGES_URL=http://127.0.0.1:8813 ROSTER_E2E_CASTLIST_URL=http://127.0.0.1:8812 pnpm exec vitest run test/pagetray-e2e.test.ts test/castlist-e2e.test.ts`（roster の担当の居場所からは、`env -i` などで `ROSTER_*` を抜いて打つ）。
- 偽物: ほかの試験は、偽の castlist（`cli/test/fake-castlist.ts`）・偽の置き場（`cli/test/helpers.ts` の `FakeStore`）・偽の HTTP の handler（`cli/test/next-fake.ts`。答えを試験が要求ごとに決める）で流す。

## 判定の道具

Dependabot の PR の判定の道具は `cli/src/release-age.ts`（`node cli/src/release-age.ts <owner>/<repo> <PR> [--hours <時間>] [--now <ISO 時刻>]`）。version は PR の差分（pnpm-lock・package-lock・yarn.lock・workflow の `uses:`）から読み、依存の依存も数える。終了コードは 0 対象・10 まだ・20 判定できない・1 道具の誤り。skill は Dependabot の PR を見る repo の folder でこれを打つが、nodenv の `node` の shim は渡された script の folder から `.node-version` を探すので、この repo の version で動く。`cli/bin/roster` も同じ訳で、`~/.local/bin/roster` のような repo の外の symlink から呼ばれても、本当の在り処の path を `node` に渡す sh にしてある。`node_modules` が無い時は、`pnpm install --frozen-lockfile` を打つよう言って 2 で終わる（hook の guard は 2 の時だけ命令を止め、ほかの数では止めずに通すので、1 で終わると guard が走らないまま全担当の Bash が通る）。lock を替えた（pull した）後に install していない時は、`bin/roster` では止めない（exit 1 で止めると、hook は「止めない誤り」として道具を通すので、guard が走らずに全担当の Bash が守り無しで通る）。生成した client は使う時だけ読むので、読めない時は、その命令が「生成した … の client を読めません（…）。cli/ で pnpm install --frozen-lockfile を打ってください」と言って止まり、guard はこれを 2 で止める（守りを外さない向き）。install は guard の外（Product Manager の terminal か、`!` の命令）で打つ。また cmux の通知の hook のように PATH が既定だけで呼ばれたときは、`node`（nodenv の shim）と `cmux`（app の中）を自分で PATH に足す（`node` が見つからなければ、探した所を出して 2 で終わる）。

## skill の frontmatter

`skill-sets/` の `SKILL.md` の frontmatter は、Claude Code に渡す設定。担当の居場所には、どの skill セットも `--add-dir` で全部渡る（`cli/src/run-role.ts`）ので、model が呼べる skill は、どの担当の居場所の一覧にも載る。

- 担当の skill（`roster start` や `roster assign` が最初の入力で呼ぶ物・Product Manager が打つ物）は `disable-model-invocation: true` にする。一覧に載らず、model が自分で呼ばない。`when_to_use` は書かない（書いても効かない）。
- model に呼ばせる skill（今は `/dependabot-triage`・`dependabot-scan`・`audit-evidence`・`figure-fix`）は、`description` に何をするかを、`when_to_use` に呼ぶ場面（言い方の例）と呼ばない場面（どの担当の居場所で呼ばないか）を書く。2 つは一覧で続けて載り、合わせて 1,536 字で切られる。
- 引用符の無い値に「`: `」を書くと YAML として読めない。全角の「：」にするか、言い換える。
- 引数を取る skill（本文で `$ARGUMENTS` などを使う物。今は `/audit`・`/dependabot-triage`・`audit-evidence`・`figure-fix`）は、`argument-hint` に打てる物を書く（例 `"[dry-run] [max=<n>]"`）。/ を打つと、命令の名の後ろに出る。`[` で始まる値は `"…"` で囲む（囲まないと YAML の配列か誤りになる）。引数を取らない skill には書かない。
- `allowed-tools` は書かない。担当はどれも `bypassPermissions` で起きる（[設定](/configuration/)）ので、許可を渡す欄は効かない。bypass をやめても、skill の `allowed-tools` が効くのは skill を呼んだ turn の間だけで、【brief】や【answer】が届いた後の turn には効かない（Claude Code の skills の文書「Pre-approve tools for a skill」）。担当の許可を変えるなら、skill でなく担当を起こす旗（`--permission-mode` など。`cli/src/run-role.ts`）か settings の allow で渡す（2026-11-22 t-qnfh）。道具を絞る `disallowed-tools` は、この決まりの外。
- `model`・`effort` は、`context: fork` の skill にだけ書く。fork でない skill では、この 2 つは skill を呼んだ turn の残りだけ効き、次の入力で session の model・effort に戻る（Claude Code の skills の文書の frontmatter の表）。担当の skill に書くと、最初の依頼書の作業だけが別の model で動き、【brief】や【answer】が届いた後は黙って戻る。状態の model の字も替わらない。担当の model・effort は、`.claude/roles/config.jsonc` の担当の欄か `roster assign --model`・`--effort` で決める（[設定](/configuration/)）。fork の skill では、fork の中の subagent の model・effort になり、呼んだ担当の model は替わらない（2026-11-22 t-4zk5）。
- `context: fork` は、Claude が Skill tool で呼ぶ 1 回きりの仕事にだけ使う。skill を会話の外の subagent（`agent` の欄の種類。既定は `general-purpose`）に任せ、元の会話には結果の文だけが返る。担当の skill（`disable-model-invocation: true`）は fork にしない。手順が subagent の中に消え、【brief】や【answer】が届く 2 turn 目からの会話は手順を知らない。subagent に渡るのは SKILL.md の本文と引数で、会話の履歴は見えない。CLAUDE.md は、`general-purpose` の fork にも入る（Claude Code 2.1.330 では見えなかったが、2.1.335 の subagent の写しには CLAUDE.md の字があった。2026-12-03 t-69tc）。読ませたくない subagent は、agent type の定義に `omitClaudeMd: true` を書く（`figure-fixer`。skill のページの「agent type」）。要る決まりは本文に書くか、`${CLAUDE_SKILL_DIR}` からの path で読ませる（CLAUDE.md に頼らない）。`background: false` を書き、呼んだ turn で結果を受け取る（既定は裏で動き、結果は後の turn に届く）。subagent は担当の環境変数と guard の hook を受け継ぐので、fork の中の `roster` は呼んだ担当として動き、guard も効く。だから本文に書いてよい `roster` の命令は、読む物（`roster page path`・`roster incident timeline` など）と、file だけを書く図の命令（`roster figure draft`・`validate`・`embed`・`check`・`nudge`・`shot`。`figure-fix` が打つ）だけで（`check-skills.mjs` の `FORK_COMMANDS`）、知らせ・状態・名簿の命令は呼んだ担当が打つ。`agent`・`background` は fork の skill にだけ書く（2026-11-22 t-hf43）。`figure-fix` は、model を skill の `model` でなく agent type `figure-fixer`（`agent: figure-fixer`。定義の `model: haiku`）で決める（図の直しと検査の繰り返しを安い model に任せる。AI-43・t-p9s6）。subagent の写しの `*.meta.json` の `agentType` が `figure-fixer`、`model` が `claude-haiku-5-5` になることを確かめてある（2026-12-03 t-69tc の 20 図の比べ）。

`pnpm run check` の `docs-site/scripts/check-skills.mjs` が、欄の名・`name` と folder の揃い・`when_to_use` と `disable-model-invocation` の組・字数・`argument-hint` と本文の引数の組・`allowed-tools` が無いこと・`model` と `effort` が fork の skill にだけあること・fork の skill の組（`agent` と `background` は fork だけ・担当の skill を fork にしない・`background: false`・本文の `roster` の命令は、読む物と file だけを書く図の命令（`FORK_COMMANDS`）だけ）と、skill の `agent` の名が組み込みの agent type か skill セットの `.claude/agents/` にあることを見る。agent type の定義（`skill-sets/*/.claude/agents/*.md`。[skill](/skill/#agent-type-の定義claudeagents)）も、欄の名・`name` と file の名の揃い・`description` と `model` があること・読むだけの subagent（`Explore`・`audit-reader`）の `disallowedTools` が書く道具と外へ出す道具の 9 つ（`READ_ONLY_DENIED`）をみな持つこと・file を手で書かせない subagent（`figure-fixer`。`WRITE_FREE_AGENTS`）が `tools` の欄を持ち、`Write`・`Edit`・`NotebookEdit` を含まないこと・同じ名の定義が 2 つ以上の skill セットに無いことを見る（MCP の道具は止めない。組み込みと同じ）。build が出す `dist/agents.json`（頁 [agent type](/agents/) の名・節の URL・要約。`docs-site/src/pages/agents.json.ts` が見出しと直後の段落から作り、hexascope の画面が読む）も、形・要約の字の数（60 字まで）と、skill セットの agent type の定義の名・組み込みの agent type（`BUILTIN_AGENTS`）・`main`・`agent` の節がみな在ることを見る。

## この docs

原稿は `docs-site/src/content/docs/` の Markdown（Astro + Starlight）。`docs-site/` は `cli/` と別の pnpm の project で、依存と lockfile を自分で持つ。

```sh
cd docs-site                  # docs-site/ で打つ（corepack は docs-site/package.json の packageManager で pnpm の版を決める）
pnpm install --frozen-lockfile
pnpm run dev                  # 手元で見る（http://localhost:4321/roster/）
pnpm run check                # build と、原稿と repo の食い違いの検査
pnpm run format               # code（astro.config.ts・src/ の .ts・scripts/）を Prettier で整える
pnpm run format:check         # 整っているかと、md の中の JSON の塊と *.jsonc を見る（site.yml が流す）
```

Prettier は既定の設定のまま使い、設定のファイルは置かない。原稿の `.md` は Prettier に掛けない（表や日本語の折り返しを崩させないため）。その代わり、`format:check` は `docs-site/scripts/check-md-json.mjs` で repo の `.md`（skill・原稿・README など、git が追跡する物と add 前の新しい物）の中の ` ```json `・` ```jsonc ` の塊だけを取り出し、読めることと、Prettier（`--parser json`・`--parser jsonc`）で整えた形と同じことを見る。repo の `*.jsonc` の file（`.claude/roles/config.jsonc` など）も、file 全体を ` ```jsonc ` の塊と同じに見る。` ```jsonc ` の塊と `*.jsonc` の file は、`roster` が `config.jsonc` を読むのと同じ `cli/src/jsonc.ts` で読む。`<id>` などの置き字は、文字列の中に書けば読める。落ちたら、塊を `prettier --parser json`（`jsonc`）に通した形に書き換える。`cli/` の整形は Prettier でなく ESLint（`@stylistic`）が見る。

Prettier の `--parser jsonc` は複数行の最後に末尾のカンマを付けるが、VS Code は知らない `.jsonc` の末尾のカンマに警告（`jsonc(519)`）を出す。そこで `.vscode/settings.json` が、repo の `*.jsonc` に `.vscode/jsonc.schema.json`（`allowComments`・`allowTrailingCommas` だけの schema）を当てて、警告を出させない。欄の名や型は見ない。

`astro build` は `.md` のページの中で何が落ちても exit 0 で終わるので、`check` は build の後に `docs-site/scripts/check-refs.mjs` を流す。見る物は、ページへのリンク・リンクの見出し（`#` の後ろ。見出しの id は Starlight が作るので、build の書き出しの id を読む）・本文が名指した repo の path（git が追跡する物と、add 前の新しい物だけを数える。build の書き出しなど `.gitignore` にある物は、手元に在っても無いとみなす）・README の URL・skill が名指す原稿の見出し・`config.jsonc` の欄の揃い・skill の中の相対パス（`${CLAUDE_SKILL_DIR}/…` の先）・skill が名指す `_shared/` の決まりの見出し・画面の絵（`docs-site/src/assets/screens/`）と本文の参照の揃い・skill に連携と課題管理の道具の命令が直に書かれていないこと・skill と原稿が書いた `roster` の命令が在ること・`protocol.md` の見出しと `cli/src/protocol.ts` の見出しの表の揃い。続けて `docs-site/scripts/check-skills.mjs` が skill の frontmatter を見る（[skill の frontmatter](#skill-の-frontmatter)）。続けて `docs-site/scripts/check-wording.mjs` が、repo の字（docs・skill・`roster` の code と試験・README・workflow）に、1 台の機械を指す語（`macOS` は当てない）と、ある人の home の path（`/Users/<名>`・`-Users-<名>`。見本の名 `me` は当てない）が無いかを見る。roster はだれの機械でも動かせる物として公開するので、機械は「roster を動かす機械」、cmux のバナーは「通知のバナー」と書く（2026-11-23 t-q5mh）。続けて `docs-site/scripts/check-old-name.mjs` が、git が追跡する物すべて（`cli/src`・`cli/test`・`.github` も。`cli/gen/` の取った定義と生成した client は、ほかの repo の tag の字なので除く）に、道具の古い名（命令の形・入口の path・道具を指す字）が残っていないかを見る。道具の名は 2026-11-23 に替えた（t-v28j）。替えなかった内の名（状態と控えと設定の folder・環境変数・castlist の鍵とラベル・TPM 担当を指す値・skill の名）は当てず、当てない型は file の頭に並べてある。Mermaid の図は書き間違えても検査を通るので、図を変えたら手元で見る。

skill は Pages ではなく原稿の Markdown を読む（`/dependabot-triage` と `/sustaining-engineer` が [設定](/configuration/) を読む）。原稿の見出しや表を変えたら、`check` が skill の読む先を確かめる。

### 公開の流れ

main への push のたびに https://uraitakahito.github.io/roster/ に出す（この repo にタグは無い）。

```mermaid
flowchart LR
  PR["PR"] --> T["test.yml<br/>試験"]
  PR --> C["site.yml<br/>check・format:check（公開しない）"]
  PR -->|"CI が緑 → merge"| M["main"]
  M --> T2["test.yml"]
  M --> D["docs.yml<br/>check → upload-pages-artifact"]
  D --> P["deploy-pages<br/>uraitakahito.github.io/roster/"]
```

`deploy-pages` は、上げた直後の artifact を「0 個」と見て落ちることがある（上げた物が一覧に出るまでの遅れ）。`docs.yml` は落ちても job を止めず、30 秒おいて同じ回の中で 1 度だけやり直す。それでも落ちたら job は赤になる。そのときは `gh workflow run docs.yml --ref main` で新しい回を流す。落ちた回の `gh run rerun` は、前の試みの artifact が残って同じ名の物が 2 つになり、また落ちる。merge した担当は main の回が通ったかを見て、落ちていれば【merged】に書く（`/software-engineer` の 2）。

Pages の deploy を main だけに絞っているのは、`github-pages` の environment の branch の決まりだけ。この決まりは environment を書いた job にしか効かないので、書かない job が `pages: write`・`id-token: write` で `actions/deploy-pages` を流すと、PR の branch からでも本物の site に出る（repo の設定に、Pages の deploy に environment を求める欄は無い）。そこで `check` は `docs-site/scripts/check-workflows.mjs` で、workflow の頭の `permissions` に `pages`・`id-token` の write（と `write-all`）が無いこと、それを持つ job と `actions/deploy-pages` を使う job が `environment: github-pages` を書いていることを見る。PR の検査で落ちても、その PR の workflow はもう走っているので、workflow を足す・変えるときは push の前に手元で `docs-site/` の `pnpm run check` を流す（担当の push は `roster push` で、roster の一覧がこの `check` を流す）。確かめ用の workflow で `deploy-pages` を流す形もこの検査で落ちる。落ちるのを承知で流すなら、`pages`・`id-token` の権限を渡さない。
