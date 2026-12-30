---
title: メンバーのあいだの決まり
description: 決まりは protocol.md と roster の CLI に分けてある。層の分け方・見出しの流れ・状態・guard
---

メンバーどうしのやりとりの決まりは、`protocol.md` と `roster` の CLI に分けてある。

CEO の前の名は Product Manager（PM）。2026-12-25 の名の替え（t-pdu8 の C2）より前のメッセージ・記録・ページには、前の名と前の値（見出しの名 `ask-pm`・待ちの種類 `pm`・状態の字 `回答待ち(PM)`・台帳の源と tag `pm-hand`・手続きの値 `pm`・`pm-only`）が残る。`roster` は前の値を今の値に寄せて読み、前の名の命令と旗（`ask pm`・`wait pm`・`--pm` など）も、help に出さずに今の名と同じに動かす（打つと 1 行で今の名を出す）。

- **`protocol.md`**（`skill-sets/core/.claude/skills/_shared/protocol.md`）: いつ・なぜ知らせるか、どの命令を打つか。どのメンバーもこれを読む。
- **`roster` の CLI**（`cli/src/`）: 見出しの表・メッセージの書式・課題への記録・状態の字・名簿。メンバーは `roster` の命令を打ち、命令が道具（hc・herdr-app・acli・gh）を動かす。

「メンバー」は、役割を 1 つ受け持つ Claude Code 1 人ぶんの組（名簿の 1 行・herdr の居場所・そこで動く Claude Code）。メンバーは `/clear` の後も同じ物で、Claude Code の session 1 つは「セッション」と呼ぶ（メンバー 1 人が、`/clear` や起こし直しで、いくつものセッションをこなす。[セッションの台帳](#セッションの台帳castlist)）。code と命令では、メンバーを英語で member と書き（`roster member add`・`--members`・名簿の控え `repo-members.jsonl`）、メンバーの居場所は workspace と書く（型の `Workspace…`）。英語の前の名は seat（t-2gjz まで。状態の folder の `file-transport/seats/` は、その名のまま）。前の名は「担当」と「アクター」（2026-12 の t-2gjz まで）、その前は「席」（t-mmen まで）。どれも台帳・監査のページ・ほかの repo には残る。

TPM（Technical Program Manager）メンバーが書く依頼書には、その課題だけのことを書く（ひな形は `skill-sets/core/.claude/skills/tpm/brief-template.md`）。TPM メンバーは振る前に課題を読み（`roster issue view`）、新しいメンバーを起こす依頼書には課題の概要の節を書く。repo や資料を調べて案を出すのはメンバー。

## 層

上の層は下の層の道具を知らない。道具は使う側の project の設定で選ぶ（[設定](/configuration/)）。

| 層 | 中身 | 置き場所 |
|---|---|---|
| 役割 | 誰が何を受け持つか | `skill-sets/` の `SKILL.md` |
| 決まり | 見出し・順番・記録・名簿 | `protocol.md` と、`cli/src/protocol.ts`・`cli/src/roster.ts`・`cli/src/commands/` |
| 連携の道具 | メンバーを起こす・居場所の題と状態を出す（メッセージは運ばない） | `cli/src/transport/`（`herdr`・試験用の `file`） |
| メッセージキュー | メンバーどうしのメッセージを預かり、受け手ごとに配る | `cli/src/mailroom/`（`nats`・試験用の `memory`） |
| 課題管理の道具 | 課題を読む・課題に記録を書く・課題を進行中にする・課題を閉じる | `cli/src/tracker/`（`jira`・`github`・`none`） |
| guard | メンバーの命令の文字列を実行の前に調べて、決まりに反する物（手続きを踏まない共有の環境への手・道具の直打ち・素の `git push`・merge の直打ち・Chrome と AI の CLI の直起こし・ローカルの課題の字を外へ出す物など）を止める（下の「[guard](#guard)」） | `cli/src/guard.ts`・`cli/src/guard-chrome.ts`・`cli/src/guard-cli.ts`・`cli/src/outbound.ts`・`cli/src/outbound-tools.ts`・`cli/src/commands/infra.ts` の `guard` ほか（Claude Code の hook から呼ばれる） |

<figure data-archify="layers"></figure>

図: 役割（SKILL.md）は、`roster report done …` などの決まり（roster の命令）を通して、連携の道具（herdr）・メッセージキュー（NATS JetStream）・課題管理の道具（Jira・GitHub の Issue・なし）を使う。それとは別の道で、役割の shell の命令を guard（roster guard）が見張り、環境（container・サーバー）へ通すか止める。

## 名簿と状態の置き場

`roster` は、TPM メンバーを起こした folder（project）ごとに状態を持つ。置き場所は `~/.local/state/roster/<project の path から作った名>/`（`$XDG_STATE_HOME` があればその下）。

| ファイル | 中身 |
|---|---|
| `roles/<Key>.jsonc` | 名簿。課題の Key → 役割・居場所の宛先・依頼書・課題管理の課題。TPM メンバーと Director も名簿の行で、Key と役は、名簿の tpm（役 `tpm`）か director（役 `director`）。名乗る時に、宛先・居場所の印（`seat`。herdr では `<HC_SESSION>/<HC_TERMINAL_ID>`）・名乗った時刻・班（`team`）・上（`boss`。`ceo`）を書く。メンバーはメッセージを送るたびに TPM 側の行の宛先を読むので、TPM メンバーを起こし直してもメンバーに知らせ直さなくてよい（前の `tpm.jsonc` は t-wr54 で無くした）。Staff Engineer メンバーは、課題のメンバーと並べるために名簿の Key を `<課題の Key>.staff` にし、見ている課題の Key を `subject` に持つ。Tech Lead メンバーが起こした repo のメンバーは、名簿の Key が `<課題の Key>.<名>` で、Tech Lead メンバーの課題の Key を `subject` に持つ（下の「[Tech Lead メンバーと repo のメンバー](#tech-lead-メンバーと-repo-のメンバー)」）。Tech Lead メンバーの行は、TPM メンバーが下げた repo のメンバーの数の上限 `members`（1〜5）を持つことがある（無ければ 5） |
| `repo-members.jsonl` | Tech Lead メンバーが起こした repo のメンバーの控え（時刻・Tech Lead メンバーの課題の Key・repo のメンバーの名簿の Key）。`roster member add` が足し、メンバーを閉じても消さない。出来事の時系列が、閉じたメンバーの記録を親の課題にまとめるのに読む。前の名 `repo-seats.jsonl` だけがあれば、初めて読む時に roster がこの名へ移し、stderr に 1 行出す |
| `reviews/<番号>.jsonc` | レビューの頼み 1 件（下の「Staff Engineer メンバー」。repo のメンバーの頼みは、見る者 `reviewer` が `tech-lead`）。課題の Key・見る物・頼んだメンバーと時刻・渡した依頼書・判定・レビューのページ・返った時刻・TPM メンバーに上げた時刻。レビューを 1 度も頼んでいない project には無い |
| `approvals/<環境>.jsonc` | CEO の承認と期限 |
| `log.jsonl`・`infra.jsonl` | 送ったメッセージ（時刻・Key・見出し・本文・返事の先・送り手と届くメンバー。前の版の行には、送った後 2 秒の内に届いたかの `delivered` もある。今の版は書かず、運んだ道 `carrier: "nats"` と受け手の名を書く。メンバーを起こす時の依頼書で渡した頼みの行は、`carrier: "launch"` と印 `launch: true` を持つ（メッセージとしては送っていない。下の「返事の先」）。見た時刻は `cli/src/seen.ts` の口が、手元の渡した記録 `delivered.jsonl` から引く。運んだ道の無い古い行は、`deliveries.jsonl`・`shown/`・`returned.jsonl` から引く）と、`roster infra run` で打った命令の記録 |
| `message-records.jsonl` | 送った記録を置き場に写せなかった回と、送り手を付けずに置いた回（時刻・メッセージの id・訳の短い字。後の回には `placed` の欄が付く。下の「[ページの置き場](#ページの置き場)」の「送った記録の写し」）。写せた時は書かない。1 度も写しそこねていない project には無い |
| `ceo-relayed.jsonl`・`ceo-input.jsonc` | TPM メンバーの居場所だけ（下の「[道（元の頼み）](#道元の頼み)」）。`ceo-relayed.jsonl` は【ask-ceo】を CEO に伝えた時刻（id ごとに初めの 1 行。`roster wait ceo` が書く）、`ceo-input.jsonc` は人の入力の最後の時刻だけ（入力の字は持たない。人の入力の hook が書く）。`roster answer` が読み、【answer】の `ceoInputAt` を決める。C2（2026-12-25）より前の名の file（`pm-relayed.jsonl`・`pm-input.jsonc`）も読む |
| `deliveries.jsonl` | 前の版の記録（もう増えない。読むだけ）。前の版で cmux が運んだメッセージの、送った・届いた・読んだ時刻の写し。見た時刻の口が、古い行（運んだ道の無い行）の届いた時刻に使う。同じ id の行は後ろが新しい。前の版を使っていない project には無い |
| `tracker.jsonl` | `roster` が課題管理に書いた物（コメント・進行中・済み）。時刻・打ったメンバー・課題・記録の種類・通ったか。課題管理の履歴は人もメンバーも同じ account なので、`roster` の手かどうかはここで見分ける |
| `guard.jsonl`・`gate.jsonl` | guard が止めた命令（頭の 300 字と訳。設定が読めず「guard が命令を見られません」で止めた回も、状態の folder が在れば入る）と、入口の検査が送る・置くのを止めた回（読んでいないメッセージ・merge していない PR・読めない PR・main の workflow がまだ動いている PR・main の workflow を読めない PR・同じメッセージの 2 度送り・TPM メンバーが送って済んでいない物・前の監査の文脈が残ったまま始めようとした監査）。`guard.jsonl` の `kind` の付いた行は止めた回でない: `kind: "folder-skipped"` は、設定の `folders` に書いた folder を、設定が無いので読み飛ばした記録（初めて見た時に 1 行。folder と探した file。[設定](/configuration/)。t-3sew） |
| `config-folders.jsonc` | 設定の `folders` に書いた folder のうち、設定を読めたことのある物（`read`）と、読み飛ばしを `guard.jsonl` に書いた物（`logged`）。前に読めた folder の設定が消えた時に止めるのと、読み飛ばしを 1 度だけ書くのに使う。`folders` を書いていない project には無い |
| `review-guard.jsonl` | Staff Engineer メンバー（と subagent）が打った命令のうち、通す側の表（`cli/src/review-guard.ts`）に無い形と、redirect の書く先（打った手・ツール・命令の頭の 300 字・訳）。段 1a は止めずに記録だけ（t-n4j9。下の「[guard](#guard)」） |
| `audits.jsonl` | 監査線の記録（下の「Auditor」）。Auditor を起こした・新しい文脈になった（メンバーを起こした時と `/clear` の時）・監査を始めた・報告した・決定を渡した・Auditor の置いたページを消した、を 1 行ずつ。Auditor を 1 度も起こしていない project には無い |
| `waits.jsonl` | 状態 `wait` の移り変わり（`waits/<宛先>.jsonc` は最後の 1 つだけ）。`roster time <Key>` が、課題の時間の分けに読む（[運用](/operations/#課題の時間の分けroster-time)） |
| `watch.jsonl` | 見張り（`roster watch`）の 1 回ごとの記録。始めた時刻・種類（`pr`・`main`・`tag`・`run`・`github`・`ship`。`ship` は `roster ship` の 1 回で、merge したかも持つ）・見張った物（PR の URL・repo・`<owner/repo>@<tag>`・`<owner/repo>#<回の id>`）・結果・終了コード・聞いた回数・かかった秒・1 度だけ見たか（長さが 0 の行だけ `once: true`。`--timeout 0` と、`roster ship` の中で残りの長さが 0 になった main の見張り）・打ったメンバーの課題の Key と役割。命令の字やメッセージは入らない。`roster watch` を 1 度も打っていない project には無い（[運用](/operations/#ci-と-github-の見張りroster-watch)） |
| `shown/<宛先>.jsonc` | 前の版の記録（もう書かない。読むだけ）。前の版で、`roster inbox` と送る前の検査が居場所に見せたメッセージの id と、初めて見せた時刻。見た時刻の口（`cli/src/seen.ts`）が、古い行（運んだ道の無い行）の「メンバーがメッセージを見た時」に使う。今の版が見せた物は、`delivered.jsonl` の `output` の行と `mail/passed/` に残る（下の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」） |
| `incidents/<番号>.jsonc` | 前の版の台帳（移した後は読まない。`roster incident migrate --check`・`--undo` だけが読み書きする。`--retire` が `incidents.retired/` に名を替えて退ける）。台帳は今、状態の folder の外の `ledger/` に、roster を動かす環境に 1 つ（下の「[台帳](#台帳)」。AI-61） |
| `incidents.retired/<番号>.jsonc` | 退けた前の版の台帳（`roster incident migrate --retire` が `incidents/` の名を替えた物。消していない。`--check` が読み、`--undo` が名を戻す。t-jdcu） |
| `waits/<宛先>.jsonc` | 居場所が最後に打った `roster wait` の種類と時刻。CEO に手の操作を頼んだ回（`--hand`）を、前の頼みの件に寄せるのに読む。居場所を閉じる時に消え、名簿に無い宛先の物は TPM メンバーの `roster hello` が片付ける（`status/` も同じ） |
| `status/<宛先>.jsonc` | 居場所に今見せている状態 `wait` の字と、見せた時刻（`cli/src/status.ts`）。どの命令が出した字でも、最後の 1 つを持つ（`waits/<宛先>.jsonc` は `roster wait` の命令だけ）。名簿（`roster roles`）が読む。居場所を作った時と閉じた時に消す（居場所がもう無いメンバーを名簿から消す時は消さない。同じ宛先を別の者が使っていることがある） |
| `sessions/<session の id>.jsonc`・`launches/<起こしの id>.jsonc` | castlist に登録した session の本当の id と名・稼働中か・送った出来事の番号・最後に送った見た model と effort・写し（Claude Code の session の記録。Codex CLI の会話は、会話の記録 rollout）の path（[セッションの台帳](#セッションの台帳castlist)）と、起こし 1 回の session の並び。castlist を設定した project にだけある |
| `usage/<session の id>.jsonc`・`usage/<session の id>.lock`・`usage/<session の id>.lock.reclaim`・`usage/checked.jsonc`・`usage-refused.jsonl` | トークンの使用量の取り込み（[下](#トークンの使用量)）の控え: 写しの file ごとの読んだ所・数えた応答の id・送った行の数・送る前に書く「送る行」・中の失敗で送れなかった行（`retry`）と、セッションごとの鍵、残った鍵を外す権利（folder。一度に 1 つの process だけが持つ）、片付けが判じた時刻・次に聞いてよい時刻・次に回るセッション、castlist が断った行の記録。リクエストの間隔と cache（[下](#リクエストの間隔と-cacherequest-interval)）の控え（`gapLast`・`gapFrom`・`gapPending`）も同じ file に持つ。数だけを持ち、会話の字は持たない |
| `cache-gaps/backfill.jsonc`・`cache-gap-refused.jsonl` | リクエストの間隔と cache の送り足し（[下](#リクエストの間隔と-cacherequest-interval)）が送った行の送り手の時刻と行（id ごと）と、castlist が断ったリクエストの間隔と cache の行の記録（生きた送りと送り足し）。名は castlist 4.0.0 の改名の前の名のまま |
| `work/pending.jsonc`・`work/pending.lock`・`work/pending.lock.reclaim`・`work/live-since.jsonc`・`work/backfill.jsonc`・`work-refused.jsonl` | 仕事の出来事（[下](#仕事の出来事)）の控え: 送る前に書く「送る行」（id・送り手の時刻・本文）と、その鍵、残った鍵を外す権利（folder。一度に 1 つの process だけが持つ）、初めて送れた時刻、送り足した行の送り手の時刻、castlist が断った行の記録 |
| `wait/pending.jsonc`・`wait/pending.lock`・`wait/pending.lock.reclaim`・`wait/seq/<会話の id>.jsonc`・`wait-refused.jsonl` | 待ち（[下](#待ち)）の控え: 送る前に書く、セッションごとに最後の 1 つの待ち（id・番号・本文・送り手の時刻）と、その鍵、残った鍵を外す権利（folder。一度に 1 つの process だけが持つ）、セッションごとの最後に採った番号、castlist が断った待ちの id と番号と答えの番号（字は書かない） |

1 件 1 ファイルの物は、`config.jsonc` と同じく JSONC（コメントと末尾のカンマを許す JSON）として読む。`roster` は読んだ値を書き直すので、手で足したコメントは書き直しで消える。足していく記録は 1 行 1 件の JSON（JSON Lines）のまま。記録（`*.jsonl`）は、後から「何が・いつ・誰の手で起きたか」を言うための証拠で、`roster` は消さない。メッセージや命令の字が入るので、roster を動かす環境の外（課題のコメント・PR の本文）には写さない。古い名の `*.json` が残っていれば、`roster` が最初に動いたときに `*.jsonc` に名前を替えて移す。

名簿は「Key → 宛先」を覚えるだけで、動いているかは毎回、連携の道具に聞く（道具が答えない時は「居ない」と読まず、命令が誤りで止まる）。`roster roles` は、名簿にあって居場所が無いメンバーを「消えた」と出す。`roster roles` だけは、道具が答えなくても止まらず、その道具のメンバーの行に「居るか分からない。道具が答えない」と訳を出す。宛先の頭の口がもう無い行（外した道具の cmux で起こした、古い名簿の `workspace:<番号>`）は、道具に聞かずに「消えた」と出す（`roster close` で名簿から消せる）。状態 `wait` の字は、連携の道具から読み返さず、`status/<宛先>.jsonc` から読む（先に file に書き、道具には見せるだけ。見せられなくても命令は止まらず、結果に 1 行出る。この file が無い居場所は「状態なし」と出る）。

## ページの置き場

依頼書・確認・提案・計画・結果の HTML を置く、roster と同じ host の中だけの置き場。ページを DB に持つサーバー（別の repo の artifact-shelf。AI-59 までは pagetray）の container が、`127.0.0.1` だけで待ち受ける（起こし方は [運用](/operations/#ページの置き場artifact-shelf)。起こす・止めるのは DevOps Engineer メンバー）。ページの一覧は画面のサーバー lightboard の画面（`http://127.0.0.1:8803/pages/`。Key の画面は `/pages/?project=<状態の folder の名>&key=<Key>`）で、CEO は、置いたメンバーの役割・居場所（workspace の ID）・Key・種類で絞り、時刻で並べ、題と本文を探して、選んだ 1 枚を同じ画面で読む。

- `roster page put <file> --kind <種類>` が、file を置き場に送り、URL（`<置き場の URL>/<状態の folder の名>/<Key>/<種類>-<番号>.html`）を出す。置いたメンバーの役割（`$ROSTER_ROLE`。TPM メンバーは `tpm`）と居場所の宛先も、一緒に置き場に入る。同じ中身を、roster を動かす環境の控えの folder（`<控えの folder>/<状態の folder の名>/<Key>/<種類>-<番号>.html`）にも写す。種類は `brief`・`confirm`・`proposal`・`plan`・`result`・`review`（Staff Engineer メンバーのレビュー）・`issue`（課題の写し。ふだんは `roster assign` が置く）・`timeline`（時系列。`roster incident timeline` が置く）・`audit`（監査のまとめ。思わぬ出来事の原因と改善案）・`finding`（監査の勧告ごとの詳細。`audit` と同じく Auditor が Key `audit` の folder に置く）。Key はメンバーなら今の課題の Key（Staff Engineer メンバーは、見ている課題の Key）、TPM メンバーは `--key` で書く。課題の Key の `#` と `/`（Dependabot の PR の `<repo>#<PR>` など）は、置き場の folder の名に使えないので `_` に替える（`roster#330` → `roster_330`。`cli/src/commands/store.ts` の `pageKey`。`roster page list`・`roster file list`・`roster page delete` の `--key`・返事待ちの引き・URL の Key との照らし（`report review`・`ask ceo --supersede`）も同じに替える。置き場の記録・URL の Key と、lightboard の Key の画面の `key=` は替えた字（`key=roster_330`）。状態の folder の記録（`file-secret.jsonl` など）は元の Key のまま。t-jdcu）。番号は置き場が決める（同じ Key・同じ種類の次の番号。多くのメンバーが同時に置いても重ならない。消したページの番号も使わない）。置いたページの本文を書き換えるエンドポイントは無い（置き直すと次の番号。置いた後に変わるのは、下の返事の状態だけ）。
- **レビューのページの「見た人」の行**: `roster page put --kind review` は、file の初めの「見た人:」の行に、時刻に替わっていない字（`$`（`$(…)`・変数）・`` ` ``・ひな形の `<時刻>`）が残っていれば、置き場に頼む前に止まる（`cli/src/commands/page.ts` の `assertSeenByFilled`）。file を書くツールは shell の命令を解かないので、`$(date '+%F %R %Z')` と書くと字のまま載り、置いたページは書き換えられないため（2026-12-23 の t-a7aj の review-2）。見るのはこの行だけで、本文の code の例に書いた `$(…)`・本文が同じ字を引いた行と、ほかの種類のページは止めない。
- project は `$ROSTER_PROJECT`、無ければ今いる folder。`.claude/roles/config.jsonc` も TPM メンバーが起きた印（名簿の TPM 側の行）も無い folder（scratchpad など）から `roster page put` を打つと、置き場に頼む前に止まる（その folder の名が別の project として置かれるのを防ぐ）。project の folder で打つか、`$ROSTER_PROJECT` を付ける。
- 置き場が応えなければ、ページは置けない。控えにあるページは読める。`roster ask devops` で起こすよう頼む。
- **送り手**: castlist の設定（[下](#セッションの台帳castlist)）があり、打った会話の id（Claude Code は `$CLAUDE_CODE_SESSION_ID`、Codex CLI は `$CODEX_THREAD_ID`）がある時、`roster page put`・`roster file put`（と、`roster assign` の課題の写し・`roster incident timeline` の時系列）は、置く要求の引数に送り手の付随する id（`session_issuer` は session を登録する時と同じ issuer、`session_ref` は `claude.session:<session の id>`。Codex CLI の会話なら `codex.session:<会話の id>`。artifact-shelf 1.1.0・pagetray 3.1.0 の名。前の名 `actor_issuer`・`actor_ref` は送らない）を付ける。置き場は、受けたその時に castlist に送り手を聞き、記録の `sender` に残す（lightboard のページの一覧に送り手の名が出る）。どちらかが無ければ付けず、今までどおり置く。`roster page import` も付けない（置いたメンバーはわからない）。置き場が断った時は、ページも file も置かれておらず、`roster` は送り直さない。
  - `503`（置き場が castlist に聞けない）: 「castlist に送り手を聞けませんでした」と出て止まる。castlist が起きてから打ち直す。castlist が起きているのに続く時は、`roster report incident` で台帳に挙げる（置き場から castlist に届いていない。[運用](/operations/#起こす)）。
  - `400`（欄 `/sessionRef`。castlist に、この session の登録が無い）: 「castlist に登録が無いと、置き場が答えました（400）」と出て止まる。`/sessionRef` の形の誤り（打ち直しても通らない）は、置き場が断った訳をそのまま出す。session は Bash・Monitor の前に guard が登録するので、打ち直す。続く時は `roster report incident` で台帳に挙げる。
- `roster page path <URL>` が、置き場の URL を控えの file の path にする（Read tool で読むため）。控えに無ければ、置き場から取って控えに写す。前の置き場の `http://127.0.0.1:8800` の URL も、同じ控えの path になる（browser では、置き場が 8800 でも同じ path で返す）。ページの `src`・`href` が相対で参照する file（下）のうち控えに無い物も取り、ページから同じ相対の所に写して、`参照の file:` の行に path を出す（取れなければ `注意:` の行を出し、ページの path は返す）。
- `roster page path <URL> --review` は、レビューで読むための写しを作り、その path を 1 行目に出す。写しは、Archify で描いた図の SVG を、図のすぐ後ろに残してある下書きの字に替えた物（下書きの無い前のページの図は、図の中の字と線の端。手で描いた図は、10 KB を超える物だけ中の字にする）。図のほかは元のページと同じ。控えの同じ folder に `<種類>-<番号>.review.html` の名で書き、ページの控えを消す時に一緒に消す。元のページの path・替えた図の数・写しに無い物（図の形・位置など）も行で出す。字に替える図が無ければ、写しは作らず元のページの path を返す。Staff Engineer メンバーと Tech Lead メンバーがレビューで使う。
- `roster page list` が、置き場のページを絞って探す（`--key`・`--role`・`--workspace`・`--kind`・`--q`・`--reply`。`--json` は記録の配列）。既定は今の project の新しい順 50 件で、`--all-projects` でほかの project も出す。
- **返事の状態**: 置き場は、CEO の返事が要るページに「返事待ち」「答えた」の状態を持ち、lightboard のページの一覧は、操作の帯の「返事待ち N 件」・行の印・絞り込みの「返事」で出す。書くのは `roster` の命令で、メンバーは手で書かない。
  - `roster ask ceo --url <確認の URL>` が、【ask-ceo】を送った後に、そのページを返事待ちにする（置いただけの確認には印が付かない）。
  - `roster ask ceo --supersede <古い確認の URL>`（何度でも）が、この確認で置き換える古い確認の返事待ちを外す。受けるのは同じ Key の返事待ちの確認だけで、別の project・Key・答え済み・送っていない確認・送る確認そのものは、送る前に断る。【ask-ceo】の本文に「置き換える確認:」と URL が載る（log に残る）。置き場が応えない時は確かめずに送り、外せなかったことと `roster page reply <URL> --answered` の直し方を出す。
  - `roster answer <Key> "<答え>"` が、【answer】を返した後に、その Key の返事待ちのページを答えたにする。返事待ちが 2 枚以上ある時は、送る前に止まって URL を並べる（別の確認まで答えたにしないため）。どのページへの答えかを `--url <確認の URL>`（何度でも）で書くか、みなへの答えなら `--all` を付ける。
  - `roster page reply <URL>… --waiting|--answered` が、状態を手で直す（TPM メンバーだけ）。`roster answer` を通らずに済んだ確認と、置き場が応えない間に送った確認に使う。`roster page list --reply waiting` が、今の返事待ちを並べる。`roster dismiss` は、その Key に返事待ちのページが残っていれば URL を出す（止めない）。
  - 置き場が応えない時も、`roster ask ceo`・`roster answer`・`roster dismiss` はメッセージを送り、`置き場の印: 付けていない` と訳を出す。`roster page reply` だけは誤りで止まる。
  - 置き場が `.artifact-shelf-version` より古い版で、呼ぶ操作を持たない時は、置き場に頼む命令はどれも「置き場が、この roster の呼ぶ操作を持たない」で止まる（[運用](/operations/#版を上げる)の 4）。
  - `roster ask ceo` で送っていないページは、状態を持たない（印は付かない）。

<figure data-archify="reply"></figure>

図: 確認のページは、置いただけでは印が無い。`roster ask ceo` で送ると返事待ちになり、一覧の「返事待ち N 件」に入る。`roster answer` で答えたになり、待ちが終わる。返事待ちの間に、新しい確認が `--supersede` で置き換えると、答えが無くても待ちが外れる（印は同じ「答えた」）。

- **送った記録の写し**: `roster` は、メッセージを送るたびに、送った記録（`log.jsonl` の 1 行）を、メッセージの記録のサーバー（message-records。前の名 pagetray の 3.0.0 から送った記録だけを持つ。`http://127.0.0.1:8806`。[運用](/operations/#メッセージの記録message-records)）にも 1 件置く（ページの置き場とは別。AI-59 までは、同じ置き場が両方を持っていた）。CEO は、メッセージの記録の画面（lightboard の `http://127.0.0.1:8803/messages`）で、誰が誰に何を送ったかを見る。写すのは、Key・見出し・送り手の名と受け手の名（下）・本文（8,000 字を超える時は、頭の 7,990 字に「…（長いので切った）」を付ける）・送った時刻・返事の先の id。castlist の設定と session の id があれば、ページを置く時と同じ送り手の付随する id も付ける。
  - 置き場の記録の送り手・受け手の名（`from`・`to`）は、メンバーの Key（人が読む名。TPM メンバーは `tpm`）。配りの受け手の名（Key と起こした回の組。下の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」）とは別。置き場は初めの値から替えないので、替わる居場所の題では書かない（送り手の組の無い前の版の行だけ居場所の題、届くメンバーの分からない行は宛先の字。200 字を超える名は切る）。
  - 状態は、送った時は `waiting`（届くのを待っている）。受け手の hook が渡すと `delivered`、届かないまま終わると `undeliverable`・`expired` になる（下の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」）。`carried`（ほかの道具で運んだ）は、メンバーを起こす時の依頼書で渡した頼みの行（下の「[返事の先](#返事の先)」）と、前の版で cmux が運んだ行の状態で、届いたかは置き場に書いていない。
  - **写せなくても、送りは止めない**。置き場が応えない・古い版・形の誤りのどれでも、送った事と `log.jsonl` は変わらず、命令の出力にも何も出ない。写せなかった事だけが、状態の folder の `message-records.jsonl` に 1 行残る。後から写し直す命令は無い。
  - 置き場が送り手を castlist に聞けない（503）・castlist に登録が無いと断った時は、送り手の付随する id を外して 1 度だけ置き直す（送り手が空の記録になる）。置けたら、その事を `message-records.jsonl` に `placed` の欄を付けて残す。
  - 置き場が答えない時は、送る命令の終わりが 2 秒（置き直しが入ると長くて 4 秒）遅れる。
- **レビューの印**: 置き場は、返事待ちの相手（CEO・レビューのメンバー・TPM メンバー）と、レビューの判定・見た物も持つ。TPM メンバーを通らないレビューのやりとりを、CEO と TPM メンバーが lightboard のページの一覧で追うための物。書くのは `roster` の命令で、メンバーは手で書かない。置き場に写すのは、判定の語・見た物の URL・時刻だけ。
  - `roster ask review` と、Staff Engineer メンバーの起こし直し（`roster ask review`・`roster assign --role staff-engineer`）が、依頼書に見る物（置き場のページは path、PR は URL）を書いて「レビュー待ち」にする。起こし直しで置き換えた前の依頼書は、返っていない頼みがほかに無ければ待ちを外す。
  - `roster report review` が、レビューのページに判定と、済ませた頼みの見る物をみな書き、依頼書を「レビュー済み」にする。ページの一覧は、レビューの行に判定の印と「見た物:」の link、見られたページの行に「レビュー: review-N 判定」を出す。
  - `roster ask tpm --review <番号>` が、レビューのページを「上げた」（TPM メンバーの返事待ち）にする。TPM メンバーは、受けずに進めると決めたら `roster review allow <番号> --note "<決めたこと>"` で、直させると決めたら `roster page reply <URL> --answered --on tpm` で「決まった」にする。ページの一覧の操作の帯に「レビュー待ち N 件」「上げた N 件」が出る。
  - 「返事待ち N 件」・`roster answer` の数・`roster ask ceo --supersede` の確かめは、CEO の待ちだけを見る。`roster page list --reply waiting --on review|tpm` で、ほかの相手の待ちを並べる。`roster dismiss` は、残ったレビュー待ち・上げた件も、相手ごとに並べる。
- `roster page import` が、控えの folder にあって置き場に無いページを、同じ番号・file の時刻で置き場に入れる（DB を失った後。何度打っても同じ結果）。置いたメンバーはわからないので、役割は依頼書と課題の写しだけ `roster`、ほかは `unknown` で入る。控えの `<Key>/files/` の file も同じ決まりで入れる（役割は `unknown`）。
- `roster page delete` が、ページを置き場と控えの folder から消す（戻せない）。**消してよいのは TPM メンバーだけ**で、メンバーの居場所から打つと止まる。Auditor が置いたページ（置いたメンバーの役割が `auditor`）は、CEO の言葉を `--ceo "<言葉>"` に添えなければ消せず、消した事は `audits.jsonl` に残る（メンバーは `roster ask tpm` で、消すページの URL と訳を送って頼む。置き場に消す要求を直に送る `curl` と、置き場の CLI の `artifact-shelf page delete` も guard が止める）。URL を名指すと 1 枚、`--key <Key>` でその Key のページみな、`--project <名>` だけで、その project（状態の folder の名）のページみなを消す（`--key`・`--project` は、合う file も一緒に消す）。まず消す物を一覧で出し、`--yes` を付けたときだけ消す。消したページの URL は `410` を返し、その番号は 2 度使われず、`roster page import` でも入らない。
- ページに付ける画像・PDF・字の file（png・jpg・jpeg・gif・webp・pdf・txt・log・md・csv・json。1 つ 16 MiB まで）は、`roster file` で置き場に上げる。URL は `<置き場の URL>/<状態の folder の名>/<Key>/files/<語>-<番号>.<拡張子>` で、ページからは相対で参照する（同じ Key なら `files/<語>-<番号>.<拡張子>`、別の Key なら `../<Key>/files/…`）。控えも同じ形（`<控えの folder>/<状態の folder の名>/<Key>/files/`）に写すので、置き場でも控えでも図が出る。
  - `roster file put <file>` が上げて、控えに写し、URL と `ページからの参照:` を出す。名は元の file の名から作る（小文字にし、英小文字・数字・`-`・`_` でない字を `-` にする。`--name <語>.<拡張子>` で替えられる）。番号は置き場が決め、同じ名で上げ直すと次の番号。
  - 上げた物は model にも人にも見えるので、画像と PDF は `--reviewed` が無いと止まる（Read tool で見て、token・鍵・個人の情報・ほかの人の画面・roster を動かす環境の path が写っていないか確かめてから付ける）。字の file は秘密の形（GitHub・AWS・Slack・Atlassian の token、`sk-` の鍵、秘密の鍵の頭など）を走査し、当たれば行の番号を出して止まる。わざと上げるなら `--allow-secret`（状態の folder の `file-secret.jsonl` に残る）。EXIF のある JPEG は、上げた上で位置情報の注意を出す。
  - `roster file path <URL>` が控えの path を返す（控えに無ければ取る）。`roster file list` が探す（`--key`・`--role`・`--q`・`--json`・`--all-projects`）。置き場が縮めた file（artifact-shelf 2.3.0 から。置いて 14 日を過ぎた png・jpg は、名のまま中身が WebP になる）は、大きさに `（縮めた。元 <元の大きさ> byte）` を添える（`--json` では `shrunk_at`・`original_size` などの欄）。
  - `roster file delete <URL>…` が消す（**TPM メンバーだけ**。戻せない）。まず消す物と、それを参照している同じ project のページを出し、`--yes` を付けたときだけ消す。消した URL は `410` を返す。
- CEO が読むページ（確認・提案・計画・結果・監査のまとめと勧告の詳細）には、図をページの中の inline の SVG で入れる。どのページにどの図を入れるかは `skill-sets/core/.claude/skills/_shared/protocol.md` の「ページ」の図の項、ひな形（選ぶ問いの木・流れ・前と後・数の棒・並べと、明るい画面と暗い画面の色の変数）は `skill-sets/core/.claude/skills/_shared/figures.md`。提案・計画・結果の図の種類（流れ図・時系列・時間割・やりとり・状態・置き場所）は、読む人の問いで選び（`figures.md` の 6 の表）、Archify で描く（メンバーは図の下書き（`*.draft`）を書き、Haiku で動く skill `figure-fix`（agent type figure-fixer）が `roster figure draft` で JSON にして、文書の図の写しを見て流れ図の位置と置き場所の線を直し、`roster figure embed` が文書の図の形に整えて埋める。手順は `figures.md` の「6. Archify で描く」、作りは [開発](/development/#archify図を描く道具とのつなぎ)）。依頼書は、読むのがメンバーなので要る所だけ。図を入れないページには、入れない訳を頭に 1 行書く。
- project の名に状態の folder の名を使うので、TPM メンバーと、起こされたメンバーとで URL がずれない。課題の folder の URL（`…/<Key>/`）は、その課題で絞った一覧を出す。
- 控えの folder と置き場の URL は、環境変数 `ROSTER_PAGES_DIR`・`ROSTER_PAGES_URL` で替えられる（[設定](/configuration/)）。

## セッションの台帳（castlist）

設定に `castlist` の URL（[設定](/configuration/#セッションの台帳castlist任意)）があれば、`roster` は、Claude Code の session 1 つ（TPM メンバー・メンバー・Auditor）を castlist のセッション 1 つとして登録し、登場から退場までを送る（API は castlist の docs の [API](https://uraitakahito.github.io/castlist/api.html)。コードは `cli/src/castlist.ts`・`cli/src/commands/castlist.ts`）。設定が無ければ、何も送らず、`roster start`（stderr。terminal なら赤の太字）と `roster hello`（出力の頭）が、枠で囲んだ警告を出す（止めない。足す 1 行と、直下の folder の設定にだけ castlist があれば読まないことを書く）。

| いつ | 送る物 |
|---|---|
| `roster start` | `/healthz` を見て、CEO を人のセッション（鍵 `tpm.person:ceo`・名の接頭辞 `ceo`。C2 より前は `tpm.person:product-manager` で、castlist に前の鍵のセッションが残る）として登録する（何度打っても同じセッション）。起こす claude に、起こしの印（下）を付ける |
| session の始まり（SessionStart の hook の `roster castlist session-start`） | session を登録する（鍵は `claude.session:<session の id>`。Codex CLI の会話は `codex.session:<会話の id>`。登録には、session を動かす CLI の名（`cli`。`claude` か `codex`）も載せる。castlist 6.1.0 から持ち、前の版は読み飛ばす。AI-82。自分の居場所が herdr なら、付随する id `herdr.terminal.uuid`（`<HC_SESSION>/<HC_TERMINAL_ID>`）と、hc が答えれば `herdr.terminal.ref`（今の宛先）も付ける。自分の居場所は、名簿に控えた自分の宛先の頭で見る。設定の `transport` の名では決めない）。ラベルは `tpm.project`（行の班の project の folder）・`tpm.org`（組織の状態の folder の名。組織の中の班をまたいで引く時に使う。t-wr54）・`tpm.launch`・`tpm.key`（名簿の Key。TPM 側の行も名簿の tpm・director・`tpm/<班>`）・`tpm.role`（TPM 側の行は役 `tpm`・`director`）・`tpm.boss`（名簿の行の boss。じかの上の行の Key か `ceo`。行が無い・boss の無い前の版の行には付けない。画面の lightboard が組織の上下を描くのに使う。名簿の boss は送りの上なので、Staff Engineer メンバーは班の TPM 側の行の Key になる。t-rjfm）・`tpm.subject`（Staff Engineer メンバーと、Tech Lead メンバーが起こした repo のメンバーだけ。見ている課題（親の課題）の Key。Staff Engineer メンバーの `tpm.key` は `<課題の Key>.staff` で、名の接頭辞は `<課題の Key>-staff`）・`tpm.compact-window`（session の `$CLAUDE_CODE_AUTO_COMPACT_WINDOW` が空でない時だけ。その値）。続けて、source ごとに: 起こした（startup）→ 登場（`entered`）と、起こした者からの線（`launched`）／続きから開いた（resume）→ 再登場（`reentered`）／要約した（compact）→ 要約（`compacted`。Claude Code の session では hook の中で送らず、[下](#トークンの使用量)の「圧縮の出来事」のとおり子が送る）／`/clear` → 新しい session の登場（`entered`・`detail.source` が `clear`）と、同じ起こしの前の session からの継ぐ線（`continued`）／fork → 分身（`forked`）と継ぐ線 |
| session の終わり（SessionEnd の hook の `roster castlist session-end`） | `/clear` なら交代（`cleared`）、ほかは退場（`exited`）。訳は `detail.reason`。続けて、その session のトークンの使用量を送る（[下](#トークンの使用量)） |
| Bash・Monitor の前（`roster guard`） | まだ登録していない session を登録する。推しの幕引き（下）で居ないにした session が打てば、生きていたので、今の居場所で登録し直して番号つきの再登場（`reentered`・`detail.source` が `guard`）を送る（退場・交代・`roster close` の後は送らない）。hook の入力の effort と、写し（transcript）の最後の model（`<synthetic>` は飛ばす）が、前に送った物と違えば「見た」model と effort（`source: observed`）を送る。写しから model を読めなければ（写しの形が変わった）、session に 1 度だけ model 不明（`model_unreadable`）を送る（止めない）。Codex CLI の session は、hook の入力に effort が無いので、会話の記録（rollout）の今の turn の初めの行（`turn_context`）から model と effort を読んで、同じように送る（行の turn の id が hook の入力の `turn_id` と違えば、まだ書かれていないとみなして送らない。同じ turn の 2 度目の命令でも違えば、id の作りが変わったとみなす。会話の記録が無い・行に model か effort が無い・turn の id が合わないままの時は、model 不明を訳（`detail.reason`）つきで送る。AI-82） |
| `roster hello` | 名乗り（`reported_in`）。出力の頭に `セッション: <名>`（`t-23zs-swe.1` など）。推しの幕引きで居ないにした session なら、名乗りの前に、guard と同じく登録し直して再登場（`detail.source` が `hello`）を送る |
| `roster close` | そのメンバーの起こしの session のトークンの使用量を送り（[下](#トークンの使用量)）、起こしのセッションのうち、まだ居る物に幕引き（`closed`） |
| `roster hello`（Auditor を除く）・`roster roles`・`roster assign` | 落ちた session の突き合わせ（下の「推しの幕引き」） |

- **名**: castlist が `<接頭辞>.<番号>` で出す（番号は issuer と接頭辞ごと）。接頭辞は、メンバーが `<Key>-<役割の略>`（`swe`・`lead`・`devops`・`sus`・`staff`。Staff Engineer メンバーは、名簿の Key でなく、見ている課題の Key から作る: `ai-33-staff`。Tech Lead メンバーが起こした repo のメンバーは、名簿の Key から作る: `ai-36-pagetray-swe`）、TPM 側の行が `<班の folder の名>-<役>`（`ai-tpm`・`engineering-director`。TPM 側の行の Key は組織の中で重ならないので、名も重ならない。t-wr54）、Auditor が `<project の folder の名>-audit`。castlist の接頭辞は英小文字・数字・`-` だけなので、`.` でなく `-` でつなぎ、Key の大文字は小文字に、ほかの字は `-` に替える。issuer は `tpm.` と状態の folder の名（英小文字に替える。64 字を超える名は、頭を残して hash を足す）。
- **起こしの印**（環境変数）: 起こす側が付け、hook が読む。`ROSTER_LAUNCH`（起こしの id。`roster start` は起こすたび（`--print` の 1 行は打つたび）に `uuidgen` で作り、`roster assign`・`roster audit start` は名簿の `launch` に書く）・`ROSTER_LAUNCHED_BY`（起こした者。`roster assign` は打った TPM メンバーの `claude.session:<$CLAUDE_CODE_SESSION_ID>`、`roster start` と `roster audit start` は CEO）・`ROSTER_LAUNCH_MODEL`・`ROSTER_LAUNCH_EFFORT`（claude の `--model`・`--effort` と同じ値）・`ROSTER_LAUNCH_FRESH=1`（起こしたばかりの印）。メンバーには `roster run-role` が名簿から付ける。`roster run-role` は、名簿の `compactWindow`（[設定](/configuration/#model-などの既定の環境変数任意)）があれば、それを `CLAUDE_CODE_AUTO_COMPACT_WINDOW` にして渡し、無ければ起こした側から受け継いだ値をメンバーに渡さない。
- **頼んだ model と effort**（`requested`）は、起こしたばかりの process の初めの登録（startup か resume）でだけ送る。`/clear` の後の session は同じ環境変数を持つが、その間に `/model` で替えたかもしれないので送らない。どの起こしで送ったかは状態の folder の `launches/<起こしの id>.jsonc` に残す。
- **id**: 出来事・線・model と effort の id は、issuer・session・種類（と、何度も起きる物は番号）で決める。送り直しても同じ id なので、castlist は 2 度足さない。番号は送れた時だけ進める。登録の答え（本当の id と名）は `sessions/<session の id>.jsonc` に控える。
- **castlist が止まっている時**: `roster start`・`roster assign`・`roster audit start`・`roster hello` は、起こさず・名乗らずに止まり、CEO が自分の terminal で打つ 1 行を出す（project の folder へ移って `roster setup` を打つ 1 行。止まっている物の一覧を見せて `[y/N]` を聞き、y で castlist ほか止まっている物をまとめて起こす。castlist を起こすのは CEO だけ。t-8xwt）。`roster assign` は、TPM メンバーが `roster wait ceo "castlist を起こす" --hand` で CEO に頼むよう添える。hook は何も送らずに終わり（Claude Code を止めない）、登録までは `roster guard` が shell の命令（Bash・Monitor）を同じ 1 行を添えて止める。登録した後も、送る物（見た model と effort など）があるのに止まっていれば止める。`roster close` は止めず、送れなかったと 1 行出す。
- **推しの幕引き**: kill・クラッシュ・host の止まりで落ちた session は、終わりを送れない。そこで roster は、上の 3 つの命令のたびに、打ったメンバーの居場所の道具（今は herdr だけ）の居場所の一覧（`hc ls --json` の terminal。uuid は `<HC_SESSION>/<core の番号>`、ref は宛先）と、控えで「居る」ままの session を突き合わせ、次のどちらかなら幕引き（`closed`。`detail` は `{"inferred": true, "reason": …}`。id は番号つきで、`roster close` の幕引きと別）を送って、控えを居ないにする（出力に 1 行）。castlist はこれを点線の帯と「停止（推し）」で描く。
  - `workspace_gone`: その session の居場所の uuid が、一覧に無い。
  - `superseded`: uuid は残り ref が替わった（道具が起こし直され、居場所を同じ uuid で復元した）うえ、今の組（uuid と今の ref）に別の session が登録した。ref が替わっただけでは送らない（道具が、起こし直しの後に Claude の session を続けることがある）。ref も同じ組に 2 つ居ても、後先を決められないので送らない。
  - 居場所は、登録の時に控え（`sessions/<session の id>.jsonc` の `workspace`）に、種類（`kind`。herdr なら `herdr.terminal`）と一緒に書く。突き合わせるのは、打ったメンバーの居場所と同じ種類の控えだけ（別の道具の居場所は、この一覧に載らないので、消えたと推さない。種類の無い控えと `cmux.workspace` の控えは、外した道具（cmux）の物なので見ない。herdr では、ほかの core の terminal も一覧に載らないので、消えたと決めない）。控えに無い session（前の版で登録した物）は、castlist のセッションの付随する id（種類ごとに最新）から引く。
  - 自分の session は見ない。自分の session の id（`$CLAUDE_CODE_SESSION_ID`。Codex CLI は `$CODEX_THREAD_ID`）が無い（roster の起こした session の外で打った）・一覧が引けない・一覧に自分の組が無い（一覧を信じられない）時は何もしない。打ったメンバーの居場所の道具が、居場所の一覧か登録する id を持たない時（試験用の file）もしない。castlist が応えなければ、そこでやめて 1 行出す。送れなくても命令は止めず、送れなかった session を 1 行で出す。
  - 控えに居場所を書く時は、読み直した控えに居場所だけを足す（その間に session の hook が書いた物を消さない）。
  - 気づけないのは、Claude Code だけが落ちて居場所が残った時。castlist では稼働中のまま残る。
  - 誤って閉じうるのは、生きている session の復元された居場所で、別の pane から roster の起こした session が始まった時（その session を `superseded` で閉じる）。生きていれば、次の Bash か `roster hello` で再登場して戻る。
- **ページと file の送り手**: castlist の設定があれば、`roster page put`・`roster file put` が、置き場に送り手（session の付随する id）を付けて置き、置き場が castlist に聞いて記録に残す（[ページの置き場](#ページの置き場)の「送り手」。置き場の側の設定は [運用](/operations/#起こす) の `ARTIFACT_SHELF_CASTLIST_URL`）。roster は castlist に何も送らない。
- **時計**: 起こす前に見る `/healthz` の時刻と host の時計が 2 秒より離れていれば、`roster report incident` で台帳に挙げるよう 1 行出す（止めない。`roster start` は stderr に出す）。

### トークンの使用量

セッション（session）の total input tokens と使用量を、定常で測るための記録（castlist 2.1.0 から。castlist の側は API の `PutUsage`・`ListUsage`）。roster が、Claude Code の session の記録（写し）から**数だけ**を読んで castlist に送る（コードは、数える `cli/src/usage.ts` と、読んで送る `cli/src/commands/usage.ts`）。会話の字・命令の出力・path は読まず、送らない。

- **1 行**: セッション 1 つの、時計の 10 分の枠（UTC。`:00`〜`:10` など。枠は UTC の時の内に収まる）の内の、同じ種類（model・effort・agent type・speed・service tier）の API リクエストのまとめ。effort（`effort`）は、Claude Code の写しでは assistant の行の `effort`、Codex CLI の会話では使った量の行と同じ turn の初めの行（`turn_context`）の `effort` で、castlist の名の形（英小文字・数字・`.`・`-` の 64 字まで）の時だけ送る（無い・形の違う時は、effort の無い行にまとめる）。castlist 6.1.0 から持ち、前の版は読み飛ばす（AI-82）。API リクエストの数（`apiRequestCount`）・トークンの数（入力・出力・cache の読み・cache の書きの 5 分と 1 時間）・web の検索と取得の回数・額（100 万分の 1 ドル）・最大の total input tokens（`peakTotalInputTokens`）・total input tokens の段（2.5 万刻み）ごとの数。長い入力の割増（castlist 6.4.0 から。t-6pqc）: 値段の表（`cli/src/usage.ts` の `PRICES`）に在る model の行に、長い入力の値段で数えたリクエストの数（`longRequestCount`。total input tokens が表の `long.from` を越えたリクエスト）と、割増で余分になった額（`longExtraCostMicroUsd`。割増の額から、同じリクエストを長い入力でない値段・同じ速いの倍で数えた額を引いた物の和）を送り、境の在る model（Claude Haiku 5.5 の 100,000・gpt-6.3-astra の 272,000）には境（`longThresholdTokens`）も送る。割増の無い model は 0 と 0。値段の表に無い model の行には送らない（境が在るかも分からないので、欄無し）。前の名（`turns`・`maxContext`）は castlist 3.0.0 で外した（2.5.0 の間は両方を送った。t-m4kv）。subagent の API リクエストは、親のセッションに付ける。行の区間（`fromAt`〜`toAt`）は、まとめたリクエストの初めと終わりの時刻。roster の PR #302 より前に送った行は、1 時間（UTC の時）の枠でまとめてある（castlist の行は書き替えられないので、そのまま残る。区間が 10 分の境をまたぐ行は、どの 10 分のリクエストかが分からない）。
- **読む側の決まり**: 同じセッション・同じ枠・同じ種類の行は、2 つ以上在りうる（枠の途中で送った後に、増えた分を新しい行で送る）。数は足し、最大の total input tokens は大きい方を取る。期間で絞る時は、端を時の境に揃える（行が窓に入るかは、行の終わりの時刻で決まる）。
- **額**: 使った量を、API の値段の表（`cli/src/usage.ts` の `PRICES`。いつから効くかの日付つき）に直した目安。定額の契約で払う額ではない。web の検索の値段と、Claude Code が裏で送る API リクエスト（写しに出ない）は入らない。表に無い model のリクエストは、額を 0 で数える（突き合わせの命令が名を出す。TPM メンバーの側の片付けが、model ごとに 1 度だけ台帳に知らせる。tag は `値段の表`。送った行の額は後から替わらないので、知らせを受けたら表に足す）。Codex CLI の会話の model も、OpenAI の API の値段（Standard）で表に載せ、同じに数える（t-c45t。前は月ぎめの契約なので額 0 と決めていた）。表に無い model の知らせも、Claude Code の会話と同じ。長い入力の値段（Haiku 5.5 の 10 万・gpt-6.3-astra の 272,000 を越える API リクエスト）は、表の行が欄ごとに持つ（gpt-6.3-astra は入力・cache が 2 倍、出力が 1.5 倍で、欄で倍が違う）。
- **いつ送るか**（どれも、誤りでも呼んだ命令を止めない）:
  - メンバーが閉じる時（SessionEnd の hook の `roster castlist session-end`）。
  - メンバーを閉じる命令（`roster close`。閉じる前に送る。閉じた後の hook が届くかは、閉じ方による）。
  - TPM メンバーの側の片付け（TPM メンバーが名乗る時と、送る命令を打つ時）。1 時間に 1 度、まだ送っていないセッションをみな見る。長く続く TPM メンバー・hook が届かなかったセッション・前の版で始まったセッションを、ここで拾う。1 回に掛けるのは 3 秒まで（1 つの送りを待つのも、残りの時間まで）で、残りは次の命令で、止めたセッションから続ける。castlist が答えない・混んでいる時は、5 分の間、聞き直さない（TPM メンバーの命令のたびに、送りの時間切れを待たない）。セッションは、起こしごとに、起こしの控えの並び（古い順）で回る。
  - 手で流すなら `roster castlist usage`。
- **写しの在り処**: そのセッションの hook の入力（`transcript_path`）から、セッションの控え（`sessions/<session の id>.jsonc` の `transcript`）に書く。控えに無いセッションは、Claude Code の置き場（`$CLAUDE_CONFIG_DIR`。無ければ `~/.claude`）の `projects/*/<session の id>.jsonl` を探す。subagent の写しは、その隣の `<session の id>/subagents/`。写しは Claude Code が 30 日で消すので、その前に送る（上の片付けが動いていれば、送られる）。Codex CLI の会話（控えの `cli` が `codex`）は、控えに無ければ Codex の置き場（命令を打った session の `$CODEX_HOME`。無ければ探さない）の `sessions/<年>/<月>/<日>/rollout-<時刻>-<会話の id>.jsonl` を探し、Claude Code の置き場は見ない（読み方は [Codex CLI のメンバーの hook](#codex-cli-のメンバーの-hook) の「セッションの台帳」）。
- **2 度数えない**: 1 つの応答は、写しの中で何行にも分かれる（間に別の行を挟む）ので、応答の id で 1 つにする。数えた応答の id（送る途中の控えの物も）は控え（`usage/<session の id>.jsonc`）に持ち、読みを分けた時と、同じ起こしのほかの session の写し（resume・fork で写された行）で、同じ応答を除く。同じセッションを 2 つの process（セッションの hook と TPM メンバーの片付け）が同時に取り込まないよう、セッションごとの鍵（`usage/<session の id>.lock`）を取る（取れなければ待たずに、そのセッションを飛ばす。作りは[仕事の出来事](#仕事の出来事)の鍵と同じ: 10 分より古い鍵は落ちて残った物とみなし、外す権利（隣の folder `usage/<session の id>.lock.reclaim`）を取った 1 つの process だけが、読み直して中身が同じ時だけ外して取り直す。終えて外すのは、鍵が自分の物の時だけ）。
- **送り直し**: 送る前に、送る行（id・送り手の時刻・本文）を控えに書く。途中で落ちたら、次の回に、同じ id・同じ本文で送り直す（castlist は、同じ id で同じ本文なら足さない）。行の id は `u-<issuer の hash>-<session>-<番号>`。castlist が断った行（形の誤り・同じ id で違う本文）は、`usage-refused.jsonl` に残して先へ進む。数の口を持たない版の castlist（2.0.0 まで）には、何も残さず、1 時間後に聞き直す。
- **中の失敗（5xx。503 を除く）**: castlist の DB の誤り（SQLite の locked など）は 500 で返る。その行だけを残して先へ進む（t-smmy）。
  - 送る行（`pending`）を送り終えたら、5xx の行を `retry`（id・送り手の時刻・本文・試した回数 `attempts`）に移し、読んだ所（`files`・数えた応答の id）を進める。送った行の数（番号）には `retry` に移した行も足す（id を使ったので、次の行と重ねない）。
  - 1 回の取り込みで送る順は、前の回の送る行 → 新しく読んだ送る行 → リクエストの間隔と cache の、まだ 5xx を受けていない行 → `retry` → リクエストの間隔と cache の、前に 5xx を受けた行。前に 5xx を受けた行を後に回すので、まだ送っていない行が先に出る。写しが見つからない session でも、`retry` とリクエストの間隔と cache は送る。
  - 5xx を受けた行の `attempts` は、回の終わりに 1 足す。足すのは、その回に 5xx でない応答（200・201・400・409 など）を 1 つでも受けた時だけ（DB が落ちて 5xx しか返らない回は、行のせいでないので数えない）。口は分けずに数える（リクエストの間隔と cache の行が通った回は、使用量の 5xx の行も数える。使用量の口だけが壊れた時は、使用量の行も 24 回で諦める）。24 回（仕事の出来事と同じ `MAX_ATTEMPTS`）に達した行は諦めて、`usage-refused.jsonl` に `reason: "expired"` と本文（`row`）を付けて移す。`usage-check` の「castlist が断った行」に数える。
  - 回の初めから（5xx でない応答を受ける前に）5xx が 3 行続いたら、まだ 5xx を受けていない行を 1 つ確かめに送る（リクエストの間隔と cache の行が先、無ければ・その口を持たない版（404）なら、送る行の残り）。それも 5xx か、そういう行が無ければ、その session の取り込みだけをやめる（控えは今のまま、回数も足さない）。片付けは止めず、次のセッションと仕事の出来事の送り直しへ進む。
  - 残る穴: 控えの残りが、みな前に 5xx を受けた行か、確かめに使える行の無い 3 行以上の 5xx の行だけ（たとえば、閉じた session の送る行が、いつも 5xx の 3 行だけ）の時は、5xx でない応答を受けないので回数が進まず、残り続ける。送る行が残る形では、その session の後の行も読まれない。`usage-check` の違いと、その session の読んだ所が進まないことで分かる。
- **突き合わせ**: `roster castlist usage-check [--from <時刻>] [--to <時刻>]` が、窓（既定は 31 日前〜1 時間前。端は時の境）の内の回を、写しから直に数えた値と、castlist の行の合計を、セッションごとに並べる（読むだけ）。違うセッション・写しが見つからないセッション・値段の表に無い model・Codex CLI の会話の記録で読めなかった使った量の行（と、使った量の行が 1 つも無いセッション。窓で絞らない）・castlist が断った行の数を出す。写しは今の値段の表で数え直すので、表に model を足す前に額 0 で送った行の窓では、額が違うと出る（送った行の額は替わらず、送り直しても合わない）。同じ起こしの session が分け合う回は、取り込みが付けたセッション（そのセッションの控えの id）に数える。
- **圧縮の出来事**: 要約（`compacted`）の `detail` に、写しの圧縮の印の欄をそのまま載せる（`trigger`（自動か人か）・`preTokens`・`postTokens`。読めなければ空）。
  - Claude Code は、圧縮の印（写しの `compact_boundary` の行）を、SessionStart（source が compact）の hook がみな返った後に書く。だから hook（`roster castlist session-start`）は、番号を取り、送る前の控え（状態の folder の `compactions/<session>-<番号>.jsonc`。id・写しの path と file の印・hook の時の写しの長さ・hook の時刻）を書いて、子（`roster castlist compacted <控え>`）を detach して起こし、すぐ返る。子は session の控えを書かない（SessionEnd の hook と書き合わないため）。
  - 子は、写しの、hook の時の長さより後で、次の回の hook の時の長さ（`compactions/<session>.starts.jsonl`）より前の、初めの印を読む（前の回・次の回の印を取らない）。30 秒待っても無い・写しが縮んだ・file が差し替わった・hook の時に写しを読めなかった時は空。子の引数は、親が作れる名で、中の session と番号が名と合う控えだけを受ける。決めた `detail` を控えに書いてから、hook の時刻を送り手の時刻にして送り、送れたら控えを消す。
  - 送れなかった控えは、TPM メンバーの側の片付け（使用量の取り込みと同じ回）が、2 分より古い物を同じ id・本文・時刻で送り直す（届いて答えだけを失った回も、castlist は同じ本文を 200 で受け、1 件のまま）。castlist が断った（409 など）控えは、`refused` を付けて残し、もう送らない。終わった session で控えの無い物の長さの記録（`*.starts.jsonl`）も、この回に消す。残った控えの数で、送れなかった回が分かる。
  - Codex CLI の会話の記録は形が違うので読まず、hook でそのまま空の `detail` を送る。
  - 2026-12-23（AI-100）より前の `compacted` は、ほとんど `detail` が空で、埋まった物も多くが前の回の印の値（取り違え）。castlist の出来事は書き換えられないので、そのまま残る。測りには使わない（要れば写しの印から読む）。

### リクエストの間隔と cache（request interval）

API リクエストごとに、1 つ前のリクエストからの間隔と、prompt の cache を読めたかを、castlist のリクエストの間隔と cache の表に 1 行ずつ残す（castlist 3.2.0 から。castlist の側は API の `PutRequestInterval`（`PUT /api/request-intervals/{intervalId}`。castlist 4.0.0 で `PutCacheGap` から名を替えた。前の道は 404）。AI-75・t-wbzy）。使用量の取り込みと同じ読みの回で、同じ写しから**数だけ**を読む（コードは、数える `cli/src/cache-gaps.ts` と、読んで送る `cli/src/commands/usage.ts`）。

roster の控えの file と欄の名（`gapLast`・`gapFrom`・`gapPending`・控えた行の本文の `gapMs`・`cache-gaps/backfill.jsonc`・`cache-gap-refused.jsonl`）と中の module の名は、castlist 4.0.0 の改名の前の名のまま残す（前の版で積んだ控えを、そのまま読んで送るため）。送る時に、本文の `gapMs` を `intervalMs` に写す（`cli/src/commands/usage.ts` の `gapBodyOf`。id と送り手の時刻は替えない。castlist は本文の写しを前の名の鍵で組むので、3.3 の時に送った行を 4.0.0 に送り直しても 200 になる）。

- **1 行**: セッション 1 つの、API リクエスト 1 つ。行の id は `g-<API の答えの message.id>`（生きた送りでも送り足しでも同じ）。
  - **間隔**（castlist の欄は `intervalMs`。控えは `gapMs`）: 同じ写し（本会話の file か、subagent の file 1 つ）の中の、**同じ model** の 1 つ前のリクエストからの間隔（cache は model ごとなので、間に別の model のリクエストが挟まっても、同じ model の前から取る）。同じ model の前が無いリクエストは行にしない。時刻が戻った時は 0。
  - **文脈の大きさ**（`contextTokens`）: 1 つ前のリクエストの cache の読み + 書き（5 分・1 時間）のトークン。
  - **当たり・外れ**（`result`）: 文脈の大きさが 5,000 トークンより大きく、このリクエストで読めたのがその半分より少なければ外れ（`miss`）。ほかは当たり（`hit`）。
  - **圧縮の後**（`afterCompaction`）: 1 つ前のリクエストとの間に、写しの圧縮の印（`compact_boundary`）が在る。
  - **本会話か subagent か**（`agent`）: subagent の写しなら、その種類（`agentType`。`general-purpose` で `name` があれば `general-purpose:<名>`。名の末の `-<数>` は落とす。[agent type](/agents/)）。本会話なら無い。
  - **書きの額**（`writeCostMicroUsd`）: このリクエストの cache の書きの額（[トークンの使用量](#トークンの使用量)と同じ値段の表で、5 分と 1 時間を分けて数える。100 万分の 1 ドル）。当たりの行にも入れる。
  - **送る行**: 間隔が 1 分以上か、外れの行だけ。1 分より短い当たりは送らない。
- **写されたリクエスト**: 同じ起こしのほかの session の写し（resume・fork で写された行）のリクエストは、使用量と同じく送らないが、次のリクエストの「前のリクエスト」には使う。
- **控え**（`usage/<session の id>.jsonc` の欄）:
  - `gapLast`: 写しの file ごと・model ごとの、1 つ前のリクエスト（応答の id・時刻・文脈の大きさ・その後に圧縮が在ったか）。読みが回をまたいでも間隔が切れないため。使用量の「読んだ所」（`files`）と一緒に進める。控えの無い file（リクエストの間隔と cache を数える前の版で読み進めていた file）は、初めの 1 度だけ頭から読んだ所まで読んで拾う（送らない）。
  - `gapFrom`: 生きた数えが、その file を初めて読んだ所（`files` の offset。バイト）。生きた送りは、ここから後のリクエストだけを送る。前は送り足しの分。既に在れば書き替えない。ただし、写しが短くなって（作り直されて）頭から読み直した時は、0 に下げる（下げないと、読み直したリクエストを使用量には数えても、リクエストの間隔と cache は送らない。前の中身はもう無いので、送り足しとは重ならない）。
  - `gapPending`: 送る行（本文と送り手の時刻）。使用量の「送る行」を書くのと同じ控えの書き込みで（`files` を進める前に）書き、使用量の行を送った後に送る。同じ id の行が既に在れば、前の送り手の時刻のまま。
- **送り直し**: castlist が答えない・混んでいる時は、その行から `gapPending` に残して次の回に、同じ id・同じ送り手の時刻で送る（生きた送りの行は `gapFrom` より後なので、送り足しは拾わない。捨てると失う）。中の失敗（5xx。503 を除く）の行は、その行だけを `gapPending` に残して後ろの行を送り、試した回数（`attempts`）を数える。数え方・24 回で諦めて `cache-gap-refused.jsonl` に `reason: "expired"` で移すこと・3 行続いた時の確かめは、[トークンの使用量](#トークンの使用量)の中の失敗と同じ（1 回の取り込みを通して数える）。使用量の行を送れた回は、リクエストの間隔と cache が送れなくても、送れた使用量の行の数をそのまま返す（使用量の行が無い回だけ、片付けがそこで止まり、少し待って聞き直す）。1 回の取り込みで送るのは 200 行まで（溜まった `gapPending` を 1 回で送り切らず、片付けの時間の上限を大きく越えない）。まだ 5xx を受けていない行を先に、前に 5xx を受けた行を後に並べる。残りは次の回に送る。リクエストの間隔と cache の口を持たない版の castlist（4.0.0 より前。前の道だけを持つ 3.2.0〜3.3 も。404）には、リクエストの間隔と cache の行だけを `gapPending` に残し、使用量の行の送りは止めない（版が上がった後の回に送る）。castlist が断った行（形の誤り・同じ id で違う本文・セッションを引けない）は、`cache-gap-refused.jsonl` に残して先へ進む。
- **送り足し**: 生きた数えを始める前のリクエストは、`roster castlist interval-backfill [--dry-run] [--yes]` が、1 度だけ送る（コードは `cli/src/commands/cache-backfill.ts`。前の名 `cache-backfill` は、1 つの版の間、help に出さない別名で通り、新しい名を stderr に 1 行出す）。
  - 読むのは、この project の状態の folder の控え（`sessions/*.jsonc`）に在るメンバーの写しと、その subagent の写しだけ。各 file の `gapFrom` より前のバイトだけを読む（生きた送りと重ならない）。
  - `gapFrom` の無い file には、生きた送りと同じセッションごとの鍵（`usage/<session の id>.lock`）を取ってから、自分で `gapFrom`（その時の使用量の `files` の offset。送る途中の控えが在ればその先。無ければ 0）を書き、その前だけを送る。鍵が取れないセッション（生きた数えが読んでいる最中）は飛ばして数を出す（打ち直す）。
  - 同じ起こしの session が写しを分け合う時は、そのリクエストを使用量に数えた session が送る（突き合わせと同じ引き方）。30 日より前のリクエストは送らない。
  - 本当に送るのは `--yes` を付けた時だけ。`--dry-run` は数（送る外れ・当たり、送らない 1 分未満の当たり・ほかの session の写し・30 日より前）を出すだけで、`gapFrom` も控えも書かない。どちらも無ければ、同じ数を出して、送らずに終了コード 2 で止める。castlist が答えない・混んでいる・リクエストの間隔と cache の口を持たない版（4.0.0 より前）なら、そこで止めて終了コード 1（控えた行は残り、口のある版で打ち直せば同じ送り手の時刻で送る）。
  - 送った行の送り手の時刻と行（本文）は `cache-gaps/backfill.jsonc` に控え、2 度打っても同じ id・同じ送り手の時刻・同じ本文で送る（castlist は 200 で足さない）。打ち直すまでに値段の表が替わっても、書きの額は控えた行の値のまま（作り直すと本文が違い 409 になる）。行の無い控え（前の版が書いた物）は、作り直した行を送り、控えに足す。castlist の中の失敗（500 など）の行は「送らなかった」に数え、打ち直せば送る。

### 仕事の出来事

セッションが課題の上でした事（レビューを返した・依頼書を終えた・merge した・台帳の件を起こした）を、castlist の仕事の表に 1 行ずつ残す（castlist 3.1.0 から。castlist の側は API の `PutWork`・`ListWork`。コードは `cli/src/commands/work.ts`）。送るのは次の 4 つの命令だけで、どれも castlist を設定した時だけ。送れなくても、命令は止まらない。

| 命令 | `kind` | `by`（セッション） | id | 中身 |
|---|---|---|---|---|
| `roster report review` | `review` | 頼んだメンバーの session（頼みの記録の `askerSession`） | `w-<issuer の hash>-review-<頼みの番号>` | 判定（`verdict`）・何回目のレビューか（`round`。同じ見る物の、前の頼みの数 ＋1。PR は書き方が違っても同じ PR）・軽い見方か（`light`）・見る物の URL（`target`）と種類（`targetKind`。github.com の PR なら `pr`、ほかは `page`）。Key は頼んだメンバーの Key、時刻は判定の時刻。頼み 1 つに 1 行 |
| `roster report done` | `done` | 打ったメンバーの session | `w-<issuer の hash>-msg-<【done】の id>` | Key と、送った時刻 |
| `roster report merged` | `merged` | 打ったメンバーの session | `w-<issuer の hash>-msg-<【merged】の id>` | Key・送った時刻・PR の URL（`target`。`targetKind` は `pr`。PR と読めなければ、どちらも付けない） |
| `roster report incident` | `incident` | 打ったメンバーの session | `w-<issuer の hash>-incident-<件の番号>` | Key・件を書いた時刻・種類（`incidentType`。`--type`）・tag（`tags`。無ければ付けない）。TPM メンバーの `roster incident add` と、`roster report done` の「残り」などで台帳に入る件は送らない |

- **頼んだメンバーの session**: `roster ask review` が、頼んだメンバーの `claude.session:<$CLAUDE_CODE_SESSION_ID>`（Codex CLI の会話なら `codex.session:<$CODEX_THREAD_ID>`）を頼みの記録（`reviews/<番号>.jsonc` の `askerSession`）に書く。この版より前の頼み（`askerSession` の無い物）は、その頼みの番号を名指す【ask-review】の送った記録（`log.jsonl`）の行のうち、いちばん古い物（頼んだ回の行。無ければ頼みの `ask` の行）の送り手の起こしの id と、その行の時刻で、castlist に聞く（ラベル `tpm.launch` で、その時刻に稼働していたセッションの、鍵の付随する id の session）。Staff Engineer メンバーを起こし直すと、頼みの `ask` は新しい行に替わり、その行の送り手は頼んだメンバーの今の起こしなので、起こしと時刻は同じ行から取る。引けなければ、`by` の無いまま控えに残し、送り直す時に引き直す。
- **打ったメンバーの session** は `$CLAUDE_CODE_SESSION_ID`（Codex CLI は `$CODEX_THREAD_ID`）。無ければ（roster の起こした session の外で打った）、誰の出来事か言えないので送らない。
- **控えと送り直し**: 送る前に、送る行（id・送り手の時刻・本文・試した回数・初めて控えた時刻）を `work/pending.jsonc` に書き（同時に書くメンバーが互いの行を消さないよう、鍵 `work/pending.lock` を取る。鍵は隣に書き終えた file を link で置き、空・読めない鍵は取られているとみなして待つ。30 秒より古い鍵は、外す権利（隣の folder `work/pending.lock.reclaim`）を取った 1 つの process だけが、読み直して中身が同じ時だけ外す）、送れたら外す。残った行は、TPM メンバーの側の 1 時間に 1 度の片付け（[トークンの使用量](#トークンの使用量)と同じ回。castlist が答えない・混んでいる回は聞かない）と `roster castlist usage` が、同じ id と同じ送り手の時刻で送り直す（castlist は、同じ id で同じ本文なら足さない）。
  - 残す: castlist が応えない・混んでいる（503）・中の失敗（5xx）・仕事の口を持たない版（404。3.0.0 まで）・`by` のセッションを引けない（400 の ref-not-found。まだ登録の前）と、`by` を引けないレビューの行。
  - 外して `work-refused.jsonl` に残す: ほかの断り（形の誤りの 400・同じ id で違う本文の 409 など）。送り直しても通らない。残す行も、24 回試した・初めて控えてから 7 日たった物は諦めて移す（訳 `reason` は、`by` を引けないレビューなら `unresolved`、ほかは `expired`）。
  - 1 回の送り直しでは、`by` の分かっている行を先に送り、頼みの記録と送った記録は 1 度だけ読む。1 つの要求を待つのは、片付けの残りの時間まで。
  - `roster castlist usage` は、送り直した結果（通った・断られた・残りと、そのうち `by` を引けないレビューの数）を 1 行で出す。
- **初めて送れた時刻**: `work/live-since.jsonc` に 1 度だけ書く（この時刻より前の出来事を、後で記録から送り足す時の境）。
- **送り足し**: 生きた送りより前（`work/live-since.jsonc` の時刻より前）に起きた出来事は、`roster castlist work-backfill [--dry-run] [--until <時刻>] [--yes]` が、この project の状態の folder の記録から 1 度だけ送る（コードは `cli/src/commands/work-backfill.ts`。記録は読むだけ）。本当に送るのは `--yes` を付けた時だけ。`--dry-run` も `--yes` も無ければ、`--dry-run` と同じ数を出して、送らずに終了コード 2 で止める。
  - 読む物: 判定の在る頼み（`reviews/<番号>.jsonc`。時刻は判定の時刻）・送った記録（`log.jsonl`）の【done】【merged】の行（merged の `target` は本文の初めの語。生きた送りと同じく、PR と読めれば URL に揃え、読めなければ付けない）・台帳のこの project の件のうちメンバーが書いた物（`source` が `report`。`add`・`remaining`・`ceo-hand`（前の値 `pm-hand` も）・`watch` は送らない）。id と本文は生きた送りと同じ作り（同じ関数で組む）。
  - 生きた送りが諦めた行（`work-refused.jsonl` の `reason` が `unresolved` か `expired`）も、同じ id で送り直す（境の後に起きた物も）。記録から組み、控えた `by` が在ればそれで送る。出力に、送り直す数と記録に見当たらない数を別に出す。送り直す数は、下の外す物を除いた後の数。
  - 境: `work/live-since.jsonc` の時刻より前に起きた物だけ（その時刻と後は、生きた送りが送った）。まだ無ければ（生きた送りが 1 度も通っていない）、`--until` で境を渡さない限り断る（`--dry-run` は今を境にして、そう出す）。両方あれば早い方。
  - `by` の引き方: (1) 起こしの id が分かる物は、ラベル `tpm.launch` でその時刻に稼働していたセッション。レビューは生きた送りと同じ引き方（頼んだメンバーの session の上の箇条）。【done】【merged】は行の送り手の起こしと、行の時刻。(2) 起こしの id が無い物（前の版の行と台帳の件）だけ、ラベル `tpm.org` と `tpm.key`（台帳の件は書いたメンバーの Key と、`tpm.role` の役割も。TPM 側の行も名簿の Key で引く。t-wr54）で、その時刻に稼働していたセッション。ちょうど 1 人でなければ送らない（2 人以上は「決まらない」、0 人は「見つからない」）。頼みの記録に `askerSession` が在れば、それを使う（出力では「記録の session」）。
  - 外す物: 前に castlist が断った id（`work-refused.jsonl` の、諦めた行でない行。生きた送りと送り足しのどちらが書いた物も。同じ id に諦めた行と断られた行の両方が在れば、断られた方。出力では「前に断られた」。送り直しても通らず、断りの行が重なるだけなので）と、控え（`work/pending.jsonc`）に在る id（生きた送りの行）と、castlist に既に在り、送り足しの控えに無い id（境の直後の初めの送りが、控えに溜まっていた境より前の行を送った物。送り手の時刻が分からず、送れば 409 になる）。
  - 送り手の時刻と本文（`by` も）は、初めて送る時に `work/backfill.jsonc`（id ごと）に控え、打ち直す時は `by` を引き直さず、控えた時刻と本文のまま送る（同じ本文なので 200。引き直すと結果が替わる時も 409 にしない。出力では「前に送った本文」）。2 度打っても 1 行。
  - 送りの結果: 足した（201）・同じ（200）・断られた（`work-refused.jsonl` に残す）・送らなかった（`by` のセッションを castlist がまだ知らない 400 の ref-not-found と 5xx。控えには残さないので、打ち直す）。castlist が応えない・混んでいる（503）・仕事の口を持たない版なら、そこで止めて終了コード 1（どれかを出す。打ち直せばよい）。
  - 出力: 種類ごとの数と `by` の引き方（前に送った本文・記録の session・起こしで引けた・時刻で引けた・決まらない・見つからない）、外した数、生きた送りが諦めた行の数、送りの結果。`--dry-run` は、castlist を GET だけで読んで `by` を引くまでで、送らず、`work/backfill.jsonc` も書かない。

### 待ち

状態 wait の字（待ち。`roster wait` などが替える）を、castlist の待ちの表に 1 行ずつ残す（castlist 6.2.0 から。castlist の側は API の `PutWait` と、読む側の `ListSessions` の `include=wait`。コードは `cli/src/wait-send.ts`。t-5f7p）。lightboard の現況が、メンバーごとの待ちの字と止まっている時間を出すため。

- **送る所**: 状態の字を替える所（`cli/src/status.ts` の `putWait`。`roster wait`・メッセージを送る命令の待ち・名乗り・メッセージキューの障害の表示）がみな送る。手元の file の書き方は替えない。
- **中身**: `by` は打った会話（`$CLAUDE_CODE_SESSION_ID`。Codex CLI は `$CODEX_THREAD_ID`）、`issuer` は登録と同じ。`kind` は字の頭から引き（`作業中`→`work`・`回答待ち(CEO)`→`ceo` など。C2 より前に控えに積んだ待ちは、積んだ時の `pm` のまま送り直す。ほかの字は `other`）、`hand` は `roster wait ceo --hand` の回だけ真。`n` はセッションごとの通し番号で、castlist は `n` のいちばん大きい待ちを最後の待ちとする。
- **字の扱い**（CEO の答え: 字ごと入れ、走査で伏せる）: 秘密の決まった形（字の file を置き場に上げる前の走査と同じ形。`cli/src/secrets.ts`）を `[伏せた]` に替え、手元の home の path を `~/` に縮め、制御文字を空白にし、Unicode の字の数で 256 字に切る。字が残らなければ、種類だけを送る。**走査が見つけるのは鍵の決まった形だけで、人が打った任意のパスワードや、形の決まっていない秘密は見つけない**（待ちの字に秘密を書かない）。castlist の台帳は足すだけなので、入れた字は消せず、castlist を読める者がみな読める。
- **送らない時**: castlist を設定していない project と、AI の CLI の外（会話の id が無い）では、控えも書かず送らない。
- **命令を遅らせない**: 締め（替えた時から 1 秒）を替えた時に決め、控えを書いた後、送りを命令のほかの手と並べて始める。鍵を待つ・答えを待つ・控えを書き直すのは、みなその締めの残りまで。間に合わなければ控えを残して終わる。
- **控えと番号**: 状態の file を書くのと番号を採るのを、鍵 `wait/pending.lock` の中でする（作りは仕事の出来事の鍵と同じ: 残った鍵は、隣の folder `wait/pending.lock.reclaim` を取った 1 つの process だけが、読み直してから外す。違うのは、命令の同期の手の中で待つ所で、鍵を待つのは、替えた時から 1 秒の締めの残り（0.5 秒まで）で、取れなければ手元の字だけを書いて送らない）。手元の状態の file を書けなければ、命令は今までどおり誤りで止まる（番号を進めず、送らない）。控え `wait/pending.jsonc` はセッションごとに最後の 1 つを持ち、同じセッションの新しい待ちが前の物を置き換える。番号は `wait/seq/<会話の id>.jsonc` に持ち、控えを消した後も残す（同じ番号を採り直すと、castlist の決まり（同じセッションの同じ番号は 1 つ）で新しい待ちが 409 になるため）。
- **答えの分け方**: 送れた（201・200）・断られた（400・409。`wait-refused.jsonl` に id と番号と答えの番号だけを残す）は控えから外す。castlist が応えない・混んでいる（503）・中の失敗（5xx）・待ちの口を持たない版（404。6.1.x まで）・`by` のセッションを引けない（400 の ref-not-found）は残す。
- **送り直し**: TPM メンバーの側の片付け（`tidyUsage`。仕事の出来事と同じ回）が、控えを同じ id と同じ本文で、並べて送り直す（締めは入口で決め、期限切れの片付け・送り・控えの書き直しが、みなその残りを使う。全体で 3 秒まで）。AI の CLI の外（会話の id が無い）では送り直さない。替えてから 24 時間を過ぎた控えは、送らずに消す（現況に要るのは今の待ちで、移りは手元の `waits.jsonl` に残る）。

### 監査の検索を読む

Auditor が、件の記録に残っている物（Key・役割・時刻）で castlist を引くための、読むだけの命令（コードは `cli/src/commands/castlist-read.ts`。castlist の側は API の「監査の検索」）。どれも GET だけを送り、castlist にも状態の folder にも書かない（Auditor の guard も止めない）。旗は `cli/src/castlist-query.ts` が castlist の操作の引数に直す（`--active-from`・`--active-to`・`--launched-by` は `activeFrom`・`activeTo`・`launchedBy`、`--limit` は `maxResults`、`--after` は `nextToken`、`settings --session` の `--at` は `time`）。

| 命令 | 聞く所 | 出す物 |
|---|---|---|
| `roster castlist find` | `ListSessions`（`GET /api/sessions`）。`--label <鍵:値>`（何度でも）・`--binding <種類:値>`・`--at`・`--active-from`・`--active-to`・`--active <true\|false>`・`--model`・`--effort`・`--launched-by`・`--skewed`・`--kind`・`--sort`・`--order`・`--limit`・`--after` | セッション 1 つを 1 行（名・種類・状態（稼働中・停止）・最初の登場と最後の退場・最新の model と effort・ラベル・セッションのパネル（時系列の画面）の URL `<画面のサーバー>/timeline?session=<id>`）。続きがあれば、`--after` に渡す `next` |
| `roster castlist show <名か id>` | `GetSession`（`GET /api/sessions/<id>`）と `GetSessionLineage`（`GET /api/sessions/<id>/lineage`） | ラベル・付随する id（種類ごとの最新）・今の状態・最新の model と effort・線の要約（上は人まで、下は 1 段）・セッションのパネルの URL |
| `roster castlist lineage <名か id>` | `GetSessionLineage`（`GET /api/sessions/<id>/lineage`）。`--direction`・`--depth`・`--type` | 点（名と URL）と線 |
| `roster castlist events` | `ListEvents`（`GET /api/events`）。`--type`（何度でも）・`--session`・`--from`・`--to`・`--reason`・`--source`・`--skewed`・`--limit`・`--after` | 出来事 1 つを 1 行（受けた時刻・セッションの名・種類・detail・URL） |
| `roster castlist settings` | `--session` が無ければ `ListSettings`（`GET /api/settings`。`--model`・`--effort`・`--source`・`--from`・`--to`・`--mismatch`・`--skewed`・`--limit`・`--after`）、あれば `GetSession`（行に付けるセッションの名）の後に `ListSessionSettings`（`GET /api/sessions/<id>/settings`）か、`--at` でその時に効いていた 1 行の `GetSessionSettingAt`（`GET /api/sessions/<id>/settings/at`） | model と effort の行（受けた時刻・セッションの名・model と effort と source・URL） |

- **名**: castlist には名で引く道が無い。`show`・`lineage` の引数と `--session`・`--launched-by` の名（`t-23zs-swe.1` など）は、この project の roster が登録して控えた物（状態の folder の `sessions/`）で id にする。控えに無い字は id とみなす（castlist に無ければ、404 の訳に `roster castlist find` で探すよう添える）。CEO のセッションは控えないので、`find --kind human` などで id を探す。
- **時刻**: 時刻の条件は RFC 3339（`2026-11-22T11:00:00+09:00` など）。`roster` が UTC に直して送る。castlist が受けた時刻（`received_at`）と比べる。
- **頁**: 1 度に読むのは 1 頁（`--limit`。castlist の既定は 100）。続きがあれば「続きがある: --after …」の 1 行に、`--after` に渡す字（castlist の `nextToken`）を出す。
- **断る値**: castlist は知らない引数を読み飛ばすので、読めない時刻・`true` か `false` でない `--active`・範囲の外の `--limit`（1〜1000）と `--depth`（1〜20）・`--session` と一緒の `--at` のほかの旗は、`roster` が送らずに断る。ほかの値（決まりの外の `--sort` など）は castlist が断り、訳は castlist の物（引数の名も castlist の名）。
- `--json` は castlist の答えを、欄の名を `snake_case` にした形で出す（無い値は `null`・頁の印は `next`・時刻は UTC のミリ秒まで。`show --json` は `GetSession` の答え。セッションの id と名の欄は `session_id`・`session_name`、一覧は `sessions`）。
- castlist が断ったら（400・404）訳をそのまま出し、止まっていれば `castlist に聞けない（<URL> が応えない）` の 1 行、設定が無ければ設定していないと言う 1 行で、どれも exit 1 で止まる。

## 状態

各メンバーの状態は `model` と `wait` の 2 つだけ。どちらも `roster roles` に出て、`wait` は連携の道具の表示（Herdr.app の tab の名）にも出る（`model` は herdr に出す先が無い）。`wait` は「今、誰が何を待っているか」を 1 つだけ出し、状況が変わるたびに上書きする（`roster wait` などのやりとりの命令が出す。字の形は `protocol.md` の「状態」）。

`roster wait` は、打った種類と時刻を状態の folder の `waits/<宛先>.jsonc` にも書く。TPM メンバーは手が空くと `回答待ち(CEO): 指示` のまま待つので、状態の字だけでは、メンバーのメッセージをひとりで片付けた回と見分けられない。だから TPM メンバーは、CEO に返して手を止める回は毎回 `roster wait ceo` を打つ（`/tpm` の skill）。

### 居場所の印

どの居場所も、役割ごとの印（絵文字）を 1 つ持つ。Herdr.app の space の名の頭に印が出て（`🛠 SWE AI-95: …`）、題を読まずに役割が分かる。印は役割の表（`cli/src/protocol.ts` の `ROLES` の `mark`。TPM メンバーは `TPM_MARK`）にある。

TPM メンバーの居場所の題は、頭に project の folder の名が付く（`📋 ai｜Technical Program Manager`。`cli/src/commands/tpm-side.ts` の `tpmShownTitle`）。project をいくつも動かすと、居場所の一覧に TPM メンバーが並ぶので、どの project の TPM メンバーかを題で見分ける（一覧は題の尻を切るので、名は頭に置く）。設定の欄 `org` が真の project（組織）では、`roster start` が Director（役 `director`）を起こし、尻が `Director of Engineering` になる（`📋 engineering｜Director of Engineering`。[設定](/configuration/)。2026-12-25 t-sgnw。欄は t-wr54 で `title` から `org` に替えた）。替わるのは居場所に見せる字と、`roster start` が起こす skill（`/director`）と名簿の行の Key（`director`）で、メッセージの差出人の名（`TPM_TITLE`）は変わらない。

| 役割 | 印 |
|---|---|
| TPM メンバー | 📋 |
| Software Engineer メンバー | 🛠 |
| Tech Lead メンバー | 🧭 |
| DevOps Engineer メンバー | 🔧 |
| Sustaining Engineer メンバー | 🔄 |
| Staff Engineer メンバー | 🔍 |
| Auditor | 🧾 |

- 課題ごとに印を替えない（同じ課題のメンバーは、題の Key で分かる）。
- どのメンバーも、`roster hello` で名乗る時に自分の居場所に付ける（TPM メンバーの居場所は利用者が作り、Auditor は CEO が手で起こすこともあるため）。起こされるメンバー（`roster assign`・`roster ask review`・`roster audit start`）は、名乗る前から印が出るように、宛先を名簿に書いた後に起こす命令も連携の見せる口（`present`）で付ける。
- 印は飾りなので、付けられなくても止めずに 1 行で知らせる。名乗る時は、題・印・状態を 1 度に見せ、どれかが見せられなければ「居場所に見せられなかった（…。命令は続けた）」と 1 行出して名乗りを続ける（連携の道具が答えない時に、欄の数だけ待たない）。
- 印は起こす時・名乗る時に付くので、前から居るメンバーには、次に `roster hello` を打つ（起こし直す）まで付かない。
- 役割の表は、色の名（`ROLES` の `color`・`TPM_COLOR`。外した道具の cmux が、居場所の左の端の帯に出していた）も持ち、見せる口に渡す。herdr は色を出さない（試験用の `file` の口は控える）。

### herdr の居場所

連携の道具が herdr の時（設定の `transport` が `herdr`。既定）、居場所は herdr-core の terminal 1 つ（`cli/src/transport/herdr.ts`）。

- **宛先**は `herdr:<名>`。名は `<project の folder の名>_<名簿の Key>`（project `ai` の Key `devops` は `ai_devops`、Key `AI-95.staff` は `ai_ai-95-staff`）。project の名を頭に足すのは、同じ core を使う別の project の、同じ Key のメンバー（`devops`・`audit`・たまたま同じになった `t-` の Key）と名を分けるため（t-tyfr）。
  - Key は、小文字にし、a-z・0-9・`-`・`_` のほかの字を `-` に替える。folder の名は、小文字にし、a-z・0-9 のほかの字（`_` も）を `-` に替える（切る前の名では、初めの `_` が project と Key の区切りになる。使える字が 1 つも無い folder の名は、path の hash の 8 字にする）。
  - 32 字より長ければ 23 字までに切り、尻に `-` と、project の folder の path と Key の hash の 8 字を足す（folder の名が 23 字以上だと、切った名に `_` が残らない）。
  - 名を作るのは起こす時だけで、後の命令は名簿に書いた宛先を読む。前の作り（Key だけの名。`herdr:devops`）で起こした居場所は、閉じるまでその名のまま動く。
  - folder の名が、整えた後に同じになる 2 つの project（別の親の下の同じ名の folder・`web.capture` と `web-capture`）は、切らない名（32 字まで）が重なる（切った名は、hash に path が入るので分かれる）。
  - core の番号（`t4`）は宛先にしない。
- **起こす**: `hc run --bg --no-parent --name <名>` で、login shell 越しにメンバーの起こしの命令を打つ。同じ名の終わった terminal が残っていれば先に片付け、動いている terminal が在れば起こさずに止まる（その居場所が誰の物かを確かめるよう出す。起こす前に書いた名簿の行は、宛先の無いまま残ることがあり、名簿に「消えた」と出る。命令は行を消さず、閉じる命令も勧めない: 同じ Key の別の起こしが同じ時に通っていれば、残った行はその起こしの物で、閉じるとその居場所を止めるため。今の名簿の行と居場所の持ち主を確かめてから扱う）。label `herdr.space`・`herdr.tab`（Herdr.app の窓が、space と tab に並べるのに読む）と、題の `roster.title` を付ける。
- **どの core か**は、命令を打った環境（`HC_SESSION` など）で決まる（`hc` が読む。roster は渡さない）。terminal の中の環境は、core を起こした時の環境。core が動いていなければ、`hc` は初めの命令で core を起こすので、roster は `hc` に、残すと決めた変数だけの環境を渡す: `HOME`・`USER`・`LOGNAME`・`SHELL`・`LANG`・`LC_*`・`TMPDIR`・`SSH_AUTH_SOCK`・`HC_*`・`XDG_*`・`HERDR_*`・`CLAUDE_CONFIG_DIR`・`CODEX_HOME`・`PATH`（TPM メンバーの命令が core を起こしても、起こしたメンバーに、打った居場所の印（端末の変数・roster の受け持ち・Claude Code の session）が渡らない。足りない物は、terminal の login の shell が設定から足す）。
- **見せる**: 題と印は label（`roster.title`・`roster.mark`）に持ち、Herdr.app の窓が起きていれば、space の名を `<印> <題>`、tab の名を待ちの字にする（`herdr-app do space.rename`・`tab.rename`）。窓が起きていなければ、何も出さずに続ける（誤りにしない）。色・説明・進みは出さない。
- **知らせ**: roster からは出さない（Herdr.app が、待ちの変わりを自分で知らせる）。
- **ページを開く**（`roster show`）: OS の既定の browser で開く（`open <URL>`）。
- **セッションの台帳**: session を登録する時の居場所の id は、種類 `herdr.terminal`、値 `<HC_SESSION>/<HC_TERMINAL_ID>`（`HC_SESSION` が無ければ、hc の既定の core の名 `default`）。落ちた session の突き合わせは、自分の core（`HC_SESSION` が同じ）の id だけを見て、ほかの core・ほかの道具の session は飛ばす。

## 見出しの流れ

メンバーどうしは、`roster` の命令で見出しの付いたメッセージを送り合う。Software Engineer メンバーの 1 つの課題では、おおよそ次の順に流れる（見出しと命令の一覧は `protocol.md`）。

<figure data-archify="lifecycle"></figure>

図: CEO が TPM メンバーに課題を頼み、TPM メンバーが `roster assign` で Software Engineer メンバーを起こし、メンバーが `roster hello` で名乗る。迷ったとき・決めてほしいときは、メンバーが【ask-tpm】【ask-ceo】を送り、TPM メンバーが CEO に確かめて【answer】を返す。依頼書ごと（提案 → 計画 → 実装）に、メンバーは PR ごとの【merged】と、成果のページの【done】を送る。残り・決めてほしいことがある、または次の段がある時は、TPM メンバーが CEO に見せて続けるか終えるかを聞き、続けるなら【brief】（`roster assign` を同じ Key に）を送る。どれも無い時は、TPM メンバーが聞かずに片付けると決める。最後に TPM メンバーが【dismiss】（`roster dismiss`）を送り、メンバーが【end】（課題を閉じる）を返し、TPM メンバーが CEO に報告し（聞かずに片付けたなら、そう添える）、その後に `roster close` でメンバーの居場所を閉じる。図の枠は名の付いた区間で、自分で決める段は短い区間か注で描いた。

### 返事の先

見出しには、やり取りの中での役がある（`cli/src/protocol.ts` の `HEADINGS` の `turn`）。返事を待つ頼み・返事・片道の知らせの 3 つ。役の欄は必ず書くので、見出しを足して役を決め忘れると、型の検査で止まる。

返事を送る命令は、返事の先（頼みのメッセージの id。送った記録と置き場の記録の `replyTo`）を、旗に頼らず自分で引いて付ける。頼みと返事がつながり、メッセージの記録の画面（lightboard）が、頼みから返事までを 1 つの往復として見せられる（旗を打った時にだけ付く作りでは、返事の 96% に先が無かった）。

| 返事 | 返事の先 | 引き方 |
|---|---|---|
| 【done】 | 【brief】 | その【done】が済ませる依頼書（`--briefs` で名指した物。無ければ、見ていた依頼書のいちばん古い 1 つ）のうち、送った id の分かるいちばん古い物 |
| 【end】 | 【dismiss】 | そのメンバーが受けた、いちばん新しい【dismiss】 |
| 【review】 | 【ask-review】 | 頼みを渡したメッセージ（頼みの記録 `reviews/<番号>.jsonc` の `ask`） |
| 【answer】 | 【ask-ceo】 | 答えた確認のページを送った【ask-ceo】（いくつもあれば、いちばん古い物。ほかの【ask-ceo】には、それぞれを返事の先にした短い【answer】を続ける。下の項）。`--reply-to` があれば、旗が勝つ（名指した 1 つだけ） |
| 前の依頼書を取り消す【brief】（`--supersede`） | 【brief】 | 取り消した依頼書（送った id の分かるいちばん古い物） |
| 前の確認を置き換える【ask-ceo】（`--supersede`） | 【ask-ceo】 | 置き換えた確認を送った【ask-ceo】 |
| 仕事を振る者の【notify】 | 【ask-tpm】【ask-devops】（Tech Lead メンバーは【ask-lead】） | 相手のメンバーの、まだ応えていない問いが 1 つなら、それ（付けたことを結果に 1 行出す）。`--reply-to` があれば旗、`--keep-open` なら付けない。`--no-reply` は、問いが無ければ付けずに送り、問いがあれば送らずに止まって問いを並べる。旗が無く問いが 2 つ以上なら、送らずに止まって問いを並べる |
| 仕事を振る者の続きの【brief】 | 同じ | 相手のメンバーの、まだ応えていない問いが 1 つなら、それ（付けたことを結果に 1 行出す。取り消す依頼書があれば、そちらが勝つ）。問いが 2 つ以上・`--supersede` で 1 つ以上なら、送らずに止まって問いを並べる（問いを結ばずに依頼書を送る形。課題の写しを置く前に止める）。`--keep-open` なら付けずに送る。Staff Engineer メンバーへの依頼書は止めない（レビューの頼みから命令が作る） |
| 仕事を振る者の【dismiss】 | 同じ | 相手のメンバーの、まだ応えていない問いが 1 つなら、それ（付けたことを結果に 1 行出す）。2 つ以上なら付けずに送る（止めない。メンバーの【end】が、送った頼みをみな閉じる） |

- **まだ応えていない問い**: そのメンバー（今の居場所）が送った問いのうち、返事の先に指されておらず、仕事を振る者が「広く応えうる送り」をそのメンバーへ最後に送った時より後の物。広く応えうる送りは、返事の先を持たない【notify】【brief】【dismiss】【answer】（返事の先を付ける前の版の返事も、ここに入る。前の問いを溜めない）。返事の先を名指した送りは、指した問いだけを閉じる（ほかの問いは残り、次の【notify】が返事の先にする）。`--no-reply`・`--keep-open` の【notify】と `--keep-open` の【brief】は、行に印（`noReply: true`）を残し、どの問いも閉じない（広く応えうる送りに入らない）。先を名指さない【notify】は、返事の先を引く前に、同じ本文の 2 度送りを見る。【notify】【brief】が問いで止まった回は、`gate.jsonl` に種類 `asks` で残る。
- **名指した後の残りと、答えが出ているかもしれない印**（t-ga87）: 2026-12-26 に、DevOps Engineer メンバーへの頼み（【ask-devops】）が 2 つ「答えを待つ」に残った。CAPTURE-420 は、道に返った【done】（枠を消した）がメンバーへ返されず、TPM メンバーが次の問いだけを `--reply-to` で名指した。AI-119 は、答えが `--no-reply` で送られ、次の止めが問いを並べた後にも、閉じた別の問いが名指された。今は、`--reply-to` で送った後に、名指した物のほかにまだ応えていない問いがあれば、結果に並べる（止めない）。問いを並べる行（止めの文と、この残り）には、問いごとに、答えが出ているかもしれない印を添える: 問いの後に、仕事を振る者がそのメンバーへ返事の先を付けずに送った【notify】（`noReply` の印。中身は見ないので、関わりの無い知らせも拾う。答えだった時だけ閉じる）と、問いの道（`routeId` が問いの id）に返った【done】（答えなので、メンバーへ返して閉じる。道を自分で開いた問いだけに出る）。
- **問いを閉じずに送る形を止める**（t-b6qd）: 2026-12-26 に、TPM メンバーが、答えの問い（【ask-tpm】）を 1 つずつ持つ 4 人へ、同じ決めを `--no-reply` で送り、4 つの問いが閉じずに、lightboard に「答えを待つ: TPM に相談」が残った。今は、開いた問いのある相手への `--no-reply` の【notify】と、問いを結ばない続きの【brief】は止まり、止めの文が開いた問いと打ち直し方（旗を外す・`--reply-to <id>`・先に【notify】で閉じる・本当に別の話なら `--keep-open`）を出す。
- **Key をいくつも書いた【notify】**: `roster notify <Key> <Key>… "<本文>"`（TPM メンバー。終わりの 1 つを本文と読む）は、同じ本文を Key ごとに送り、返事の先も Key ごとに上の決めで付ける。みな確かめてから送る: Key ごとに、名簿と組・送る前の検査・30 秒の 2 度送り・返事の先の決めを先に通し、1 つでも止まれば、どこにも送らずに Key ごとの訳を並べる。`--reply-to`・`--for` は Key が 1 つの時だけ（id はメンバーごと）。本文が名簿の Key と同じ字なら止める（本文の書き忘れ）。送る途中でメッセージキューが落ちた時は、送れた Key と送っていない Key を出す。
- 返事の先は 1 つしか書けない（置き場の欄が 1 つ）。1 通でいくつもの頼みを閉じる時（`--briefs` に 2 つ以上）は、いちばん古い 1 つだけを指す。`roster answer` で確認をいくつも答えた時（`--all`・`--url` を並べた）は、答えを載せた【answer】がいちばん古い【ask-ceo】を指し、ほかの【ask-ceo】には、それぞれを返事の先にした短い【answer】（「同じ時に送った【answer】に載せたとおり」）を続けて送る（t-xs78。1 通だけだと、2 つ目からの問いが開いたまま数えられ、lightboard の現況に「答えを待つ: CEO に確認」が残った）。`--reply-to` を名指した時は、名指した 1 つだけを指す。短い【answer】の送りが途中で落ちた時は、ページの印と班の TPM への写しを済ませてから、送れた物・まだ閉じていない【ask-ceo】の id と確認の URL・閉じる打ち直し方（`roster answer <Key> --url <URL> --reply-to <id> "…"`）を並べて止まる。
- 頼みが記録に無い時（前の版で起こしたメンバー・記録の抜け）は、返事の先を付けずに送る（送るのを止めない）。
- 片道の知らせ（【merged】【doc-fix】【incident】【note】など）は、返事の先を持たない。【note】（`roster report note`）は、メンバーが返事の要らない知らせを班の TPM メンバーへ送る見出しで、状態を替えず、課題に記録を書かない（repo のメンバーからも TPM メンバーへ。Auditor は打たない。t-9ncz）。lightboard は、`ask-` で始まらない見出しを片道として数えるので、待ちに入らない（見出しの名の訳は lightboard に無く、`note` の字のまま出る）。
- **メンバーを起こす時の頼みの行**: 新しいメンバーへの最初の依頼書と、Staff Engineer メンバーを起こす時のレビューの頼みは、メッセージとしては送らない（起こす時の依頼書で渡す）。メンバーを起こす命令（`roster assign`・`roster member add`・`roster ask review`）は、居場所を作った直後に、その頼みを送った記録に、印（`launch: true`・`carrier: "launch"`）の付いた行として残す（配りの口には置かない。置き場には `carried` の記録として写る）。その返事（最初の【done】・最初の【review】）にも返事の先が付く。Staff Engineer メンバーは、依頼書 1 つに 1 行（判定は依頼書ごとに 1 通で返る）で、行の id を頼みの記録の `ask` に書く。返っていない頼みのままメンバーを起こし直した時は、新しい行が、元の【ask-review】を返事の先に持ち（頼みが、前の頼みを閉じる）、判定は新しい行に返る。行の送り手は、TPM メンバーが起こし直した時も、頼んだ課題のメンバー。印の行は、依頼書の数えに積まない: 最初の依頼書は名簿の `firstBrief` で 1 つだけ数え、印の行からは id だけを借りる。「まだ見ていない物」と 2 度送りの検査にも数えない。行を書けなくても、メンバーは起こし、書けなかった事を命令の結果に 1 行出す。


### 道（元の頼み）

1 つの頼みから出たメッセージを、ほかのメンバーとほかの project まで 1 つの「道」としてつなぐ（t-2wz9）。返事の先（上）は 1 往復しかつながないので、【ask-devops】から DevOps Engineer メンバーへの依頼書、CEO の答えから出たほかの project への頼みなどが、途中で切れていた。送った行（`log.jsonl`）と置き場の記録（pagetray 4.2.0 から）に、3 つの欄を持つ（`cli/src/commands/route.ts`）。

| 欄 | 中身 |
|---|---|
| `routeId` | 道の id。道を開いた頼みの id |
| `causeId` | 元の頼みの id（命令が選んだか、名指した時だけ） |
| `causeBy` | どう決めたか: `opened`（道を開いた）・`reply`（返事。返事の先の道に入る）・`named`（`--for` で名指した）・`picked`（命令が選んだ）・`outside`（道に入らない） |

- **頼みは道を開く**: 【ask-ceo】【ask-tpm】【ask-devops】【ask-director】【instruct】【ask-review】【ask-lead】と、元の頼みも返事の先も無い【brief】（起こす時の頼みの行も）。`routeId` は自分の id。
- **返事は、返事の先の道に入る**（`reply`）: 返事の先の行の `routeId` を写す。返事の先が道に入らない物なら、返事も入らない。返事の先が道の欄の無い前の版の行なら、`causeBy` だけを書く（道を推さない）。
- **ほかは道に入らない**（`outside`。`routeId`・`causeId` を持たない）: 返事の先の無い【notify】（`--no-reply`・`--keep-open`）・【merged】【doc-fix】【incident】・名乗りなど。置き場も、`outside` に `routeId`・`causeId` を置く書き込みを 400 で断る。
- **命令が選ぶのは、取り違えようの無い時だけ**（`picked`。依頼書だけ）: TPM メンバーが返事の先の無い依頼書を DevOps Engineer メンバーに送る時は【ask-devops】、自分のメンバーに送る時は、Director か部下の TPM メンバーから来た【ask-director】【instruct】（組織の `log.jsonl` を読む）が候補。候補は、まだ開いていて元の頼みに使われていない問い: 道の欄を持つ行（この版の後に送った物）で、送ってから 24 時間の内（`CAUSE_WINDOW_MS`）、どの行の返事の先にもなっておらず、送った後にその Key へ【dismiss】が出ていない物。候補が 1 つなら付けて 1 行出し、2 つ以上なら送らずに止めて並べる（課題の写しのページを置く前・メンバーを起こす前に止める）。`--for <id>` で名指すか、`--no-cause` で選ばずに送る（`roster assign`）。**知らせ（【notify】）では選ばない**（どの知らせが相手の頼みを中へ回す物かを、命令は決められない）。
- **名指す**（`named`）: `--for <id>`（`roster assign`・`roster notify`・`roster ask director`・`roster instruct`。知らせを道に入れるのは、これだけ）。自分の送った行か、相手の TPM メンバーから来た行を受け、その行の道に入る。CEO の答えから出たほかの project への頼みは、こうして答えの道に入れる。**時刻の近さや本文では付けない**（名指さない頼みは、新しい道を開く）。
- 道は合わさない（1 つの送りは 1 つの道だけ）。ほかの project をまたぐ時は、置く物の送った行の写し（`sent` の label）が道の欄を運び、受けた側は相手の `log.jsonl` から道を引く。
- 欄を書けない時（前の版の pagetray）も、送るのは止めない。4.1.0 の pagetray は知らない欄を読み飛ばす。

**伝えた時刻と人の入力の時刻**

CEO が答えるまでの長さを、命令が測れるようにする（t-2wz9）。

- **伝えた時刻**（`relayedAt`）: TPM メンバーが `roster wait ceo`（`--hand` は除く）を打った時に、まだ開いている【ask-ceo】（上の候補と同じ数え方で、期限は 7 日。`RELAY_WINDOW_MS`。前の版の行は数えない）が 1 つなら、その時刻を状態の folder の `ceo-relayed.jsonl` に控え、置き場のその【ask-ceo】の記録に書き足す。初めの 1 度だけ（置き場も、あとの値で替えない）。0 か 2 つ以上なら書かない。メンバーの `roster wait ceo` では書かない。
- **人の入力の時刻**（`ceoInputAt`）: 人の入力の hook（UserPromptSubmit の `roster mail prompt`）が、**TPM メンバーの居場所でだけ・最後の時刻だけ**を状態の folder の `ceo-input.jsonc` に控える（入力の字は控えない。`cli/src/commands/input-time.ts`）。待つ者が起こした回（「手を止めている間に届いたメッセージです」）・待ち直しの回・裏の命令の終わりの知らせ（札 `task-notification`。札の不等号は hook に渡る時に替わりうるので、名だけで見る）・subagent の中では控えない（人の入力でない）。`roster answer` は、答えた【ask-ceo】を伝えた時刻（無ければ送った時刻）より後の時刻なら、【answer】の行と置き場の記録の `ceoInputAt` に書く。合う時刻が無ければ書かない。
- hook はどのメンバーも使うので、控えに落ちても、入力とメッセージの渡しを止めない（誤りを呑み、【answer】に時刻が付かないだけ）。

## 入口の検査

メッセージを送る命令は、送る前に次を見る（`cli/src/commands/messages.ts` の `assertRead`・`assertMerged`・`assertNotRepeat`・`assertSettled`）。どれも、課題への記録や課題の写しを書く前に見るので、止まった回は何も残さない。

- **読んでいないメッセージ**: 自分宛てで、メッセージキュー（NATS）にまだ残っているメッセージ（相手が送った時、こちらが手を動かしていて、まだ渡っていない物）があれば、1 度止まる。本文は、止めた直後に hook が渡す（渡す hook を持たない session では、命令の結果に出る）。読んでから同じ命令を打ち直すと送る（細かい決まりは、下の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」の「送る前の検査」）。相手のメッセージを読む前に次を送る行き違い（同じ問いを 2 度送る・答えを待たずに【done】を送る）を減らすため。TPM メンバーは、送る相手のメンバーから来た物だけを見る（ほかのメンバーのメッセージでは止まらない）。送った後で相手が動いた行き違いは防げない。`roster page put` も、確認・提案・計画・結果・レビューのページ（`--kind confirm|proposal|plan|result|review`）を置く前に同じ検査をする（相手の答えを読む前に、古い前提のページを置かないため。`cli/src/commands/page.ts` の `assertReadBeforePut`）。メンバーは TPM メンバーから来た物を、TPM メンバーは `--key` のメンバーから来た物を見る。依頼書・課題の写し・時系列・監査のページは止めない。
- **PR が merge 済みか**: `roster report merged`・`roster report doc-fix`・`roster report end --pr` は、`gh pr view <URL> --json state` が `MERGED` を返さなければ送らない（merge が断られたのに【merged】を送らないため）。`report merged`・`report doc-fix` は、名指した PR が自分の課題の物かも見る（下の「名指した PR の持ち主」。`--not-mine "<訳>"` で外せる）。`gh` で読めない PR は、`--unchecked "<訳>"` で確かめずに送れる（訳はメッセージに載る）。
- **文書の食い違いを直す repo か**: `roster report doc-fix` は、merge 済みと分かった後、PR の repo が文書の食い違いを挙げるだけの repo（設定の欄 `on-doc-mismatch` が `report`。書いていなければ `report`。[設定](/configuration/)）なら、【doc-fix】も課題の記録も送らず、台帳に件（tag `挙げるだけのrepoを直した`）を書いて止まる（`--unchecked` でも同じ）。PR はもう merge されているので、戻すかは TPM メンバーが CEO に聞く（`cli/src/doc-mismatch.ts`。t-z82k）。
- **merge の後の main の workflow**: `roster report merged`・`roster report doc-fix` は、merge 済みと分かった後、merge の commit で main に動いた workflow も見る（`roster report end` は見ない）。判じ方は `roster watch main` と同じで、workflow ごとに、いちばん新しい回で判じる（[運用](/operations/#ci-と-github-の見張りroster-watch)）。メンバーが `gh run list` を打って読む回は要らない。
  - みな終わっていれば、結果を本文の後ろに命令が足して送る（`／main: workflow 2 つ通った`・`／main: 落ちた docs（<URL>）（ほか: 通った 1）`・`／main: この merge で動いた workflow は無い`）。落ちていても止めない。後の回に替わって取り消された回（同じ concurrency の group の `docs` など）は、落ちたにも通ったにも数えず、「・取り消し 1 つ（後の回が済ませたかは見ていない）」と足す。時間の上限で切れた回・人が止めた回・取り消しの訳を決められない回は「落ちた」に入れ、訳を読めなければ送らずに止まる（分け方は [運用](/operations/#ci-と-github-の見張りroster-watch)。AI-91）。
  - まだ動いている時と、merge から 2 分の内（回が、まだ作られきっていないことがある。在る回がみな終わっていても）は、送らずに止まる。落ちた回がもう在っても同じ（みな終わってから送る。送った本文が、後から変わらないように）。`roster watch main <URL>` を裏で起こして待ち、終わってから打ち直す。
  - 落ちた `docs` を `gh workflow run docs.yml --ref main` で流し直した時は、その回が終わってから打てば、新しい回の結果が載る。**ただし、流し直す前に main へ別の merge が入っていると載らない**（流し直した回は、その時の main の先頭の commit で動き、命令は merge の commit の回だけを見る）。その時は「落ちた docs」と出るので、流し直した回の URL と結果を `--note` に書く。
  - `gh` で読めない時は、送らずに止まる（PR の状態を読めない時と同じ）。`--pr` が PR の URL の形でない時（番号だけ、など）も、repo が分からないので止まる。`--unchecked "<訳>"` があれば、main の workflow も見ずに送る（1 つの旗が、merge の確かめと main の workflow の確かめを、両方とも外す。本文には「merge と main の workflow は確かめていない: <訳>」と載る。`roster report end` の本文は、今までどおり「merge は確かめていない: <訳>」）。
- **PR の今の状態を足す**: `roster notify`・`roster member notify`・`roster answer` は本文の、続きの `roster assign`（と `roster member brief`）は依頼書のページと `--note` の、GitHub の PR の URL（`https://github.com/<owner>/<repo>/pull/<番号>`。付き物の `/files`・`#…` は同じ PR）を、出た順に 5 つまで拾い、1 つに `gh pr view <URL> --json state,mergeable,mergedAt` を 1 回（待つのは 10 秒まで）打って、本文の後ろの行に足して送る（`PR の今（roster が 12:00Z に gh で読んだ）: <URL> MERGED（12-19 09:08Z）・<URL> OPEN・main と衝突`。衝突は `衝突なし`・`衝突は未判定`（GitHub が計算中。聞き直さない）もある）。TPM メンバー（Tech Lead メンバー）が覚えで書いた状態が古いまま届かないように、命令が送る時の事実を添える（監査 3 の R24 の (b)。`cli/src/pr-now.ts`）。読めない PR は `読めなかった（<訳>）` と書き、**送りは止めない**。時間切れか GitHub が応えない（5xx・繋がらない・上限）時は、残りの PR を読まずに `読んでいない` と書く（送りを遅らせない）。6 つ目からは `ほか N 件は読んでいない`。足した行は、命令の結果にも `足した:` で出る。新しいメンバーを起こす `roster assign` は、メッセージが無いので、依頼書のページの分を名簿の行（欄 `prNow`）に残し、`roster hello` が `依頼書の PR の今（…）` の行で出す。Staff Engineer メンバーの依頼書（レビューの頼みから命令が作る物）と、Tech Lead メンバーが repo のメンバーを新しく起こす `roster member add` の依頼書は見ない。依頼書のページを読めない時（置き場の外の URL も）は、`--note` の中の PR だけを読む（送りは止めない）。続きの【brief】は、名簿の `prNow` を消す（続きの分は【brief】の本文に載る）。下の 2 度送りの見張りは、足した行を除いた本文で比べる（読んだ時刻・状態が違っても止まる）。足した行で送れる字の数（8000 字）を超える時は、足した事を誤りに書いて止まる。課題の記録（`roster answer` の `決定`）は、足す前の本文で書く。
- **返事の要らない字の問い**（t-9ncz）: 問いの命令（`roster ask tpm`・`ask lead`・`ask devops`・`ask review`・`ask ceo`・`ask director` と、`--waiting-for` の `roster instruct`）は、書き手の欄（本文・`--waiting-for`・`--what`・`--heavy`・`--why`・`--focus`・`--item`）に、返事が要らないと言う字があれば、送らずに止まる（`cli/src/oneway-words.ts`）。返事の要らない知らせを問いで送ると、送り手は回答待ちになり、受け手は本文に従って返さないので、待ちが閉じないため（2026-12-26 の CAPTURE-594。lightboard の現況に 1 時間 15 分の待ちが残った）。
  - 当てる字は、`返事`・`返信`・`返答`・`回答`・`答え`・`応答` の後に、`は`・`も` か何も無しで、`要らない`・`いらない`・`要りません`・`いりません`・`不要`・`無用` が続く形と、英語の `no reply needed`・`no need to reply` など。「返事の要らない知らせ」のように「の」で続ける形は、送り分けを話す本文に多いので当てない。過去の問いの記録（2026-11-21〜12-26 の約 2 万行）では、27 件に当たり、26 件が本当に返事の要らない知らせだった。
  - 当てる前に、開きと閉じが揃った引用（`「…」`・`『…』`・`“…”`・1 行の `"…"`・`` `…` ``・3 つの `` ` `` で囲んだ塊）の中を除く（話すために写した字で止めない）。閉じの無い引用は除かない。`'…'` は英語の略と混ざるので除かない。`--ceo-quote`（CEO の言葉の写し）・`--key`・`--for`・`--url` は見ない。here-document で渡した本文は、命令からは区別できないので、ふつうの本文と同じに見る。
  - 止まった文に、当たった字と、道ごとの待たない送り方が出る: メンバーは `roster report note`（【note】。ask devops では、CPU負荷が高い試しを早く終えた時は送らない・止めた知らせは `--what` のまま字を除く）、部下の TPM メンバーは `roster report director --no-reply`、Director は `--waiting-for` を外した `roster instruct`、ask review・ask ceo は字を除く（判定・答えは必ず返る）。
  - 字が引用でない別の話で、返事を待つ問いなら、`--needs-reply` を付けると見ずに送り、結果に 1 行出す（`--no-reply`（返事の先を付けない）とは別の旗）。
- **同じメッセージの 2 度送り**: 同じ差出人が、同じ宛先に、同じ見出し・本文のメッセージを 30 秒の内に送っていたら、2 度目を送らない（返事の先を旗で名指した時は、返事の先も同じ物だけ。旗の無い送りは、旗の付いた前の送りにも当たる。命令が引いた返事の先は比べない: 1 度目が頼みを済ませると、2 度目には違う物になる）。止まった命令の打ち直しを `;` や `||` で 1 行に続けて書くと、止まらなかった時にも 2 度目が動き、課題の記録も 2 件になるため（実際に起きた）。
- **TPM メンバーが送って済んでいない物**: `roster dismiss` と続きの `roster assign` は、そのメンバーに送って、メンバーがまだ見ていないメッセージ（届いておらず、`roster inbox`・送る前の検査でも見せていない物。assign は【brief】だけ）か、【done】が返っていない依頼書があれば、出して止まる（自分の送った物どうしの行き違いを減らすため）。依頼書は、起こしたときに渡した物と【brief】で送った物を積み（`--after` で送った物も）、【done】（Staff Engineer メンバーは【review】）が 1 つ返るごとに、そのときメンバーが見ていた依頼書のうちいちばん古い物を 1 つ済ませる（メンバーが `roster report done --briefs` で名指した【done】は、名指した依頼書をみな済ませる。名指しは、渡されていて済んでいない依頼書に、URL か、当たるのが 1 つの名で当たらなければ送らずに止まる）。メンバーが見た時は、見た時刻の口（`cli/src/seen.ts`）が決める: hook が本文を渡した時刻と、`roster inbox`・送る前の検査が命令の結果に本文を出した時刻の早い方（時系列のページも同じ口を使う。まだ見ていない依頼書の分に、行き違いの【done】を数えない）。`--supersede` で送った【brief】と【dismiss】は前の依頼書を取り消し、【end】は全部を済ませる。数える【done】・【end】は、今のメンバーが送った物だけ: 送った行と名簿の行の両方に起こしの id（`launch`）があれば、それが同じ物、どちらかに無ければ名乗った時刻より後に送った物（名乗った時刻は、今の起こしで初めて名乗った時刻。`roster hello` の打ち直しでは替わらない。2026-12-26 に、DevOps Engineer メンバーが打ち直すたびに時刻が後ろへ動き、それより前の【done】を数えずに 146 の依頼書が済まないまま残った。t-dpmf）。`--supersede`（取り消す）か `--after`（済ませてから。assign だけ）を付けると送り、本文に一言が載る（一言に並べる名は 5 件まで。多ければ、残りは「ほか N 件（みなで M 件）」と数だけ載せる。メッセージキューの本文の上限 8000 字を越えて送れなくならないように）。`roster answer`・`roster notify` は止めない。
- **TPM メンバーだけの命令**: `roster assign`・`roster close`・`roster notify`・`roster answer`・`roster dismiss` は、メンバーの session（`$ROSTER_KEY` がある）から打つと、何も送らず・書かずに止まる（`cli/src/roster.ts` の `requireTpmSide`。`gate.jsonl` に `tpm-only`。`roster infra approve`・`roster infra revoke`・`roster incident add` も、同じ検査で断って残す）。送り手の名は命令が付けるので、メンバーが打つと TPM メンバーの名で相手に届いてしまうため。
- **前の監査の文脈**: `roster audit begin` は、前の報告の後に新しい文脈（メンバーを起こした・`/clear` した）になっていなければ、監査を始めずに止まる（下の「Auditor」）。

## メッセージを NATS で配る道

メンバーどうしのメッセージは、いつも NATS JetStream（メッセージキュー）で配る。連携の道具（herdr）は運ばない。project ごとに選ぶ所は無い（[設定](/configuration/#メッセージを配る道)）。

**受け手の名と名乗り**

- 配りの受け手の名は、メンバーの組（名簿の Key と、起こした回）から作る（`cli/src/mail.ts` の `recipientName`）。Key の英数字と `-` はそのまま、ほかの字は UTF-8 の byte ごとに `_` と 16 進 2 桁にし、起こした回があれば `__` と続ける（64 字まで）。違う組は同じ名にならない。TPM メンバーだけは、起こした回を付けず、Key だけから作る（Key に当たる所は、TPM メンバーは `tpm`）。TPM メンバーは project に 1 つなので、起こし直した TPM メンバーが、前の TPM メンバー宛てで届いていなかった物を受け取る（前の session と今の session は、名乗りの process の番号と始まった時刻で見分ける）。置き場の記録の `from`・`to`（メンバーの Key）とは別の物。
- メンバーを起こす時に付く hook が、session の始めに「渡す hook を持つ」と名乗る（`roster mail claim`）。名乗りは、状態の folder に、Claude Code の process の番号と、その process が始まった時刻を書いた物。**効いているのは、その番号の process が居て、始まった時刻が合う間だけ**（時刻には頼らない）。session の終わりに消す（`roster mail release`）。Claude Code の process の番号が分からない時は名乗らない。手を止めるたびにも、待つ前に名乗りの抜けだけを書き直す（Stop の hook の `roster mail claim --keep`。効いている名乗りは書き替えず、process の番号が分からなくても前の名乗りを消さない。書き直した・書けなかった事は `mail-waiter.jsonl` に残す。t-6294）。名乗りが効いていない session（渡す hook を持たない。前の版で起こしたメンバーも）宛ての物も NATS に置かれ、その session の送る前の検査と `roster inbox` が、命令の結果に本文を出す（下）。

**届き方**

- 送る命令は、受け手の名乗りが効いているかを見ずに、メッセージを NATS の、受け手の名の箱に置く（名乗る前のメンバー宛ても置く。メンバーの hook が後で渡す）。返事の形（`--reply-to`）でも、届くのは名指したメンバー。送った記録（`log.jsonl`）に、運んだ道（`carrier: "nats"`）と受け手の名が残り、置き場の記録は `waiting` になる。受け手の名が作れない組（64 字を超える）宛ては、送らずに止まる。
- NATS で送る本文は 8,000 字まで（見出しを合わせ、JavaScript の字の長さ＝UTF-16 で数える。絵文字は 2 字に数える。hook が 1 度に渡す字の上限と同じ数え方）。超える時は、送らずに止まる（長い本文はページに書いて、URL を送る）。
- NATS に置く物には、置き場の記録に要る欄（Key・見出し・送り手と受け手の Key・送った時刻）を持たせる。受け手の側は、そこから置き場の記録を書き足すので、送り手の写しと受け手の書き足しの、どちらが先に置き場に着いても、同じ値の記録になる。送った記録の行（本文と id のほか）も持たせる: 送る命令が、置いた直後に落ちて `log.jsonl` に書けなかった時は、TPM メンバーの側の片付け（TPM メンバーが名乗る時と、送る命令の時に 1 時間に 1 度）が、置いてから 1 分を過ぎた物について、その行を `log.jsonl` の末尾に足し（`recovered` の印が付く。済んでいない依頼書の数えは、行を送った時刻の順に読むので、足した行も時刻の所で効く）、「送った記録の抜けを足した」と命令の結果に出す。
- 受け手の session には、hook が本文を渡す。渡す時は 3 つ: **手を止めている間**（`roster mail wait`。背景で待ち、来たら session を起こす）・**人が入力した時**（`roster mail prompt`）・**送る前の検査が止めた直後**（`roster mail gate`。ツール（Bash）を使い終えた後の hook で、成功の後・失敗の後の両方に付ける。結果を pipe で切る書き方（`… | tail -1`）では、検査が止めても命令は「成功」になるため。止めた印が無ければ、file を見るだけで終わる）。どれも、手元の渡した記録（`delivered.jsonl`）を書いてから、NATS に「渡せた」を返す。これが「届いた時刻」になる（`cli/src/seen.ts`）。置き場の記録も `delivered` になる。
- 手を止めている間の待ち方（`roster mail wait`）は 2 つ。roster を動かす環境に NATS の CLI（`nats`）があれば、待つ所だけを CLI に任せる（軽い待ち方。`cli/bin/roster-mail-wait`。手を止めたメンバー 1 人につき memory が 32MB ほど）: 待つ者の印を書き（構える）、自分宛てが置かれた事を CLI で聞き（取り置かない）、聞こえたら Node.js を短く動かして取り置いて渡す。合図が来るのは、新しく置かれた時だけ。合図の無い物は、見直しで渡る: 聞き始める前や NATS と切れていた間に置かれた物は 5 分ごとの見直しで、ほかの hook が取り置いて返した物・取り置きの期限が切れた渡し直しは 30 秒ほど後の見直しで（手を止めたメンバーには、これより早くは渡らない）。CLI が無ければ、Node.js の process が待ち続ける（メンバー 1 人につき 127MB ほど）。CLI があるのにうまく待てない時（合図の空振りが 5 度・CLI の失敗が 3 度続く）も、Node.js の待ち方に替わる。どちらも、待つ者は session につき 1 つで、Claude Code が居る間だけ待ち、本文を取り置いた時だけ session を起こす。
- **待つ命令の長さの限り（24 時間）と待ち直し**（t-569v）: Claude Code は、背景で動く hook（`asyncRewake`）にも、設定の `timeout`（roster は 86400 秒＝24 時間。`cli/src/guard.ts`）を効かせ、着いた hook を打ち切る（[Claude Code の Hooks reference](https://code.claude.com/docs/en/hooks)「Claude Code still enforces `timeout` on a hook you run with `asyncRewake`」。打ち切りではメンバーは起きず、その後に届いた物は、人が入力するまで渡らない）。そこで待つ者は、待ち始めてから 23 時間（`$ROSTER_MAIL_REWAIT_SECONDS` で替えられる。秒の整数に丸め、85000 秒より長い値は 85000 秒に抑える。`timeout` の後では待ち直しが効かないため）何も来なければ、自分からメンバーを 1 度起こし、「待つ命令が 23 時間続いたので、待ち直します（メッセージではありません…）。道具を使わず、命令も打たず、「待ち直します」とだけ返して手を止めてください」と見せる。メンバーが 1 行返して手を止めると、Stop の hook が新しい待つ者を立てる。起こす前に箱を見て、自分宛てがあれば、その本文で起こす。待ち直すたびに `mail-rewait.jsonl` に 1 行書く（届いた記録には書かない）。人の入力もメッセージも無いまま 3 回続けて待ち直したメンバーでは、4 回目は待ち直さず（「やめた」の行を書く）、待つ者は 24 時間で打ち切られる（閉じ忘れたメンバーが、1 日ごとに文脈をまるごと読み直し続けないように。数えは人の入力とメッセージを渡した時と、メンバーを閉じた時に消える。Claude Code は待ち直しの字で起こした時にも人の入力の hook を動かすので、その hook は待ち直しの字なら数えを消さない）。待ち直し 1 回は、23 時間後で prompt cache が切れているので、そのメンバーの文脈（10 万〜31 万 token）を 1 度読み直す分を使う。名ごとに限りを替える file（`mail/rewait/<名>.seconds`。名は受け手の名で、`mail/claims/` の file の名と同じ（Key の英数字と `-` のほかは `_xx` に替えた物。TPM メンバーは `tpm`、起こしの id のあるメンバーは例えば `t-569v__<起こしの id>`・`t-569v_2estaff__<起こしの id>`）。秒の数を 1 つ。60 秒より短ければ 60 秒、85000 秒より長ければ 85000 秒、1 日より古ければ読まない）は、待ち直しをすぐ試すための物で、見終えたら消す。
- 待つ命令は、メンバーが作業を始めたら止める（作業の途中に、メンバーを起こさない）: 人が入力した時の hook（`roster mail prompt`）と、メンバーがツール（Bash）を使う前の guard（`roster guard`。subagent の Bash では止めない）が止める。
- **待つ者の印は、待つ者が自分では消さない**（t-569v）。消すのは、作業を始めた時（上の 2 つ）・session の終わり（`roster mail release`）・メンバーを閉じた時（`roster close`）だけ。待つ者は、待ち始めに会話の記録の path を、本文や待ち直しの字で起こして終わる時に終わった時刻（`ended`）を、印に書く。だから「印が残っているのに、その pid が居ない」は、待つ者が起こさずに切れた（24 時間で打ち切られた・止められた）ことを示す。
- **切れた待つ者を、送る時に見つける**（t-569v）: 送る命令は、メッセージを置いた後に、受け手の印を見る。名乗りが効いていて、印が会話の記録の path と始まった時刻を持ち、印の pid が居なく、会話の記録・その subagent の記録・`ended` のいちばん新しい時刻が 10 分（起こして終わった印、つまり `ended` の在る印は 30 分。起こされたメンバーは、Bash を使わなければ印が残ったまま長いツールの呼び出しを続けうるため）より前で、2 秒後に見直しても同じなら、送った行の下に「⚠ <Key> は <時刻> から手を止めていますが、起こす待つ者が居ません。人が入力するまで届きません（送り直さない）。」の行を出す（送ったことは変わらない。送り直さない。時刻は、メンバーが最後に動いた時刻（会話の記録と `ended` の新しい方）で、待つ者が切れた時刻ではない）。同じ印について 1 度だけ、台帳に tag `待つ者が切れた` で書き、TPM メンバーに【incident】を送る（送り手が TPM メンバーなら台帳だけ。受け手が TPM メンバーなら、起きないので台帳だけ。castlist の仕事の表へは、どちらの時も送る）。知らせた印は `mail/waiters/<受け手の名>.noticed.jsonc` に残り、2 度目からは「知らせ済み」と出る。見る所や知らせで落ちても、送る命令は落ちない（行に訳を出す）。Bash の権限の問いで止まったメンバーは、guard が問いの前に印を消すので見つけない（⚠ が出ないことは、手が動いている証にならない）。この ⚠ は、送った時に待つ者の切れが見えた時だけ出る（名乗りの無い受け手は見分けられない）。
- **届かないまま残った物を、見回りが見つける**（t-6294。`cli/src/commands/stale-mail.ts`）: HEPTASCOPE-15 の【ask-review】は、受け手の Staff が名乗らずに手を止めたまま 10 時間届かず、上の ⚠ も出なかった。そこで、TPM 側の行の命令（メンバーへ送る時・Director の道で送る時に 5 分ごと。名乗る時はいつも）が、受け箱に 15 分より長く残り、受け手の会話の記録が 10 分より動いていない物を探す（手を止めた受け手なら、見直しで 5 分の内に渡るので、15 分残る事だけで異常）。会話の記録の path は、castlist の session の記録のうち、受け手の起こしの id と同じ launch で最も新しく書かれた物（`/clear` の後は 2 つ以上ある）、無ければ待つ者の印から引く。引けなければ「手を動かしているかは見ていない」と添える。前で長く動く道具（Monitor・長い Bash）の間は会話の記録が書かれないので、字は「会話の記録は M 分動いていない」にしてある（Claude Code が時刻の無い行を書き足すのは、閉じた時・`/clear` の時で、手を止めている間は file の更新時刻が動かない。2026-12-27 に手元の記録 60 file で確かめた）。待つ者が生きていても知らせ、字を「待つ者が居ない」「待つ者は居るが渡せていない」に分ける。1 通に 1 度だけ、台帳に tag `届かない頼み` で書き（見つけた時の、同じ Key の名乗りと印の中身も写す。名が Key と同じか、Key に `__` を続けて始まる物だけ）、見回りを打った TPM 側の行の命令の出力に「届かない頼み: …」の行で出す（範囲ごとに 1 度。【incident】は送らない）。範囲は Director の決め（台帳 #2708）: 部下の TPM メンバーの命令は自分の班の行（自分を除く）の受け箱だけを見て自分に出し、Director の命令は組織のみなの受け箱（TPM 側の行も）を見て Director に出す（班の TPM メンバーへは、Director が【director-notify】で知らせる。手が要る時は【instruct】）。台帳は、どちらが見つけても 1 度。手は、先に「受け手を閉じて起こし直す（`roster close` → `roster assign`。Staff Engineer メンバーは課題の Key で `--role staff-engineer`、repo のメンバーは Tech Lead メンバーに `roster notify` で頼む）」で、名乗りが効いている時だけ「受け手の居場所で人が 1 行打っても渡る」を添える（名乗りが無いと、人の入力の hook も渡さない）。`roster roles` の行に「届いていない N 通（最も古い HH:MMZ・M 分）」、`roster review list` の「まだ」に「Staff Engineer メンバーに届いていない・M 分」も出る。TPM メンバー・Director がみな手を止めている間（夜など）は見回らない。
- 1 度に渡すのは 20 通・本文を合わせて 9,000 字まで。前に渡して「渡せた」が返らなかった物は、その 1 通だけを「渡し直し n 度目（前にも渡したかもしれない）」と付けて渡す。
- メンバーが中で起こした subagent の中では、hook は何もしない。
- NATS が応えない時は、どの送る命令も「メッセージキューが応えません。送っていません」で止まり、居場所の状態にそう出る（直してと頼む `roster ask devops` も同じ。課題に記録を書く命令は、記録を書く前に確かめて止まる）。連携の道具に落として送る道は無い。**`roster report incident` だけは、止まらずに台帳に書き**、「メッセージキューが応えないので、TPM メンバーには送っていない（台帳には書いた…）」と出して、誤りにせず終わる（メッセージキューが止まった事を、メッセージキューに頼らずに台帳に残すため。誤りで終わると、打ち直しで台帳に 2 件書かれる）。止まっている事は、台帳と、居場所の状態で気づく。hook は何も渡さずに終わる（待つ命令は、間を空けて試し続ける）。応えなかった回は `gate.jsonl` に `queue` と残る。

**送る前の検査（送る命令・ページを置く命令を打った時）**

検査が聞くのは NATS だけ。自分（この session）の名乗りが効いているかで、形が 2 つある。初めの 3 つは、名乗りが効いている session の形。

- 自分宛てで、まだ渡っていない物が NATS に残っていれば、止まる。**本文は出さない**（見出しと送り手だけを並べる）。止めた直後に hook（`roster mail gate`）が本文を渡すので、読んでから同じ命令を打ち直す。
- 止めた後の打ち直しで、hook が渡していない時: 止めてから 35 秒（取り置きの長さ 30 秒＋5 秒）の内で、取り置き中の物（渡している途中）があれば、もう 1 度止まる（長くて 30 秒待つ）。そうでなければ（取り置き中が無い・35 秒を過ぎた）、hook が働いていないと見て、本文を命令の結果に出して通す。この時は「届いた」とは記録せず、NATS にも残す（hook が後で渡せる）。出した物では、次の送りは止まらない。
- **hook が渡した直後の送り**: hook が、この session の自分宛てを渡してから 2 秒の内に来た送りは、1 度止まる（「直前に、hook がメッセージを渡しました。渡された物を読んでから、同じ命令を打ち直してください」。本文は出さない。`gate.jsonl` に `fresh`）。1 度の返答で送る命令を並べて書くと、前の命令が検査で止まって hook が本文を渡した直後に、後ろの命令が、本文を読む前に書かれたまま動くため。渡された本文を読んで次の命令を書くには 1 回の往復が要るので、2 秒を過ぎた打ち直しは通る。
- NATS が預かった物を配る箱へ写し終えていない時（ふだんは一瞬）は、長くて 2 秒待ち、残っていれば「メッセージキューの写しが遅れています。送っていません」で止まる。
- **名乗りが効いていない session**（渡す hook を持たない: Claude Code の process の番号が分からなかった session・前の版で起こしたメンバー）: 自分宛てで NATS に残っている物のうち、まだ見せていない物があれば、本文を命令の結果に出して 1 度止まる（「まだ読んでいないメッセージが N 件あります」）。見せた物は、「検査では止めない」の印と、渡した記録（`delivered.jsonl`）の `output` で覚えるので、読んだうえでの打ち直しは通る。届いたには数えず、NATS の物も消さない（期限で消える）。NATS が応えない時・写しが遅れている時は、名乗っている時と同じく止まる。 この形になるのは、roster のメンバーの session だけ（メンバー＝`$ROSTER_KEY` がある、か、TPM メンバーが名乗った居場所）。メンバーでない Claude Code の session（人の terminal で打った `roster` など。`$ROSTER_KEY` が無いと、受け手の名は TPM メンバーの名になる）では、検査をせず、`roster inbox` も出すだけで、見せたとは覚えない（TPM メンバーが読まないまま「見せた」にならないように）。
- TPM メンバーがメンバーに送る時は、どちらの形でも、そのメンバーからの物だけで止まる。
- `roster inbox` は、NATS に残っている自分宛てを出す。名乗りが効いている session では、出すだけ（取り置かない・届いたにしない。hook が後で渡し、送る前の検査は、その後も止まる）。名乗りが効いていない session では、まだ見せていない物を出して、見せたと覚える（`output`。ここで見せた物では、送る前の検査は止まらない）。
- `roster mail left`（TPM メンバーだけ）は、NATS に残っている物を、受け手ごとに数と、1 通ごとの見出し・送り手・置いた時刻で出す（読むだけ。渡す hook を持たないメンバー宛ての物は、見せた後も、期限で消えるまで残る。[運用](/operations/#届くことを確かめる戻す)）。

**届かないまま終わった物**（TPM メンバーが `roster hello` を打った時と、メンバーに送る命令を打った時に見る。1 通につき 1 度だけ、命令の結果に 1 行出る）

- **渡せない**: 5 度渡しても「渡せた」が返らなかった物。NATS が渡すのをやめるので、記録して配る箱から片付ける。
- **期限切れ**: 置いてから 72 時間、届かないまま残って消えた物。命令の結果に本文を見せた物（`output`。渡す hook を持たない session）は、受け手が読んでいるので、期限切れに数えない。
- **期限切れ（メンバーを閉じた）**: `roster close` が、その受け手の取り口と残りを消した時に、残っていた物（メンバーの交代の後の close では消さない）。TPM メンバーが名乗る時には、名簿に無い受け手の取り口も掃く。
- どれも `mail-ended.jsonl` に残り、置き場の記録は `undeliverable`・`expired` になる。要る中身なら、TPM メンバーが送り直す。`roster dismiss` と続きの `roster assign` の検査は、これを「届かないまま終わった」と分けて挙げる。

**状態の folder の file**

| ファイル | 中身 |
|---|---|
| `mail/claims/<受け手の名>.jsonc` | 「渡す hook を持つ」の名乗り（メンバーの組・session の id・Claude Code の process の番号と始まった時刻・番号をどこから知ったか） |
| `delivered.jsonl` | 手元の渡した記録。hook が本文を渡すたびに 1 行（メッセージの id・受け手の名・時刻・どの時か（`gate`・`wake`・`prompt`。`output` は、送る前の検査・`roster inbox` が命令の結果に出した回で、届いたには数えない）・何度目か・その時の会話の記録の行の数と session の id） |
| `mail/gate/<受け手の名>.jsonc` | 送る前の検査が止めた印（止めた時刻・止めた id・止めた訳）。止めた後の hook が、これを見て本文を渡し、消す |
| `mail/passed/<受け手の名>.jsonc` | 「検査では止めない」の印を付けた id（命令の結果に本文を出した物。新しい 200 件） |
| `mail/turns/<受け手の名>.jsonc` | 人の入力の hook（`roster mail prompt`）が動いた時刻（回が始まった印）。Codex CLI の待つ者が、会話の列に積んだ字で回が始まったかを、これで見る（積む前に消し、在るかで見る）。名乗りを放す時に消す |
| `mail/waiters/<受け手の名>.jsonc` | 待つ命令の process の番号と始まった時刻（待つ者を、session につき 1 つに保つ。軽い待ち方では `roster-mail-wait` の sh の番号）・会話の記録の path・起こして終わった時刻（`ended`）。待つ者は自分では消さない（上の「切れた待つ者を、送る時に見つける」） |
| `mail/waiters/<受け手の名>.noticed.jsonc` | 切れた待つ者を知らせた印（印の pid と始まった時刻・知らせた時刻・台帳の番号）。同じ印を 2 度知らせない。メンバーを閉じた時に消える |
| `mail-rewait.jsonl` | 待ち直しの記録（時刻・受け手の名・待ち直した（`rewait`）かやめた（`stop`）か・続けて何回目か・session の id・待つ者の番号と始まった時刻・待った秒・限りの秒とどこから決めたか（`default`・`env`・`file`）） |
| `mail/rewait/<受け手の名>.seconds`・`mail/rewait/<受け手の名>.count.jsonc` | 名ごとに待ち直しの限りを替える file（試し用。人が書いて、見終えたら消す。名は `mail/claims/` の file の名と同じ）と、続けて空いた待ち直しの数え |
| `mail-ended.jsonl` | 届かないまま終わった物（id・受け手の名・渡せない・期限切れ・メンバーを閉じた）。メンバーを閉じた物には、居場所を閉じる前の名乗りと待つ者の印の中身と、効いていたか（`seen`）を添える |
| `mail/stale/noticed.jsonc`・`mail/stale/<範囲>.check.jsonc`・`mail/stale/<範囲>.told.jsonc` | 届かない頼みの見回り: 台帳に書いた id（id → 台帳の番号。どの範囲でも 1 度）と、範囲（`org` か部下の TPM メンバーの Key）ごとの、最後に見回った時刻と出した id。どれも、まだ受け箱に残っている id だけを持つ |
| `chrome-patrol/noticed.jsonc`・`chrome-patrol/<範囲>.check.jsonc`・`chrome-patrol/<範囲>.told.jsonc` | 残った Chrome の見回り（t-qsn6。[運用](/operations/#手元で起こす-chromeroster-chrome)）: 2 時間を越えた `roster chrome start` の Chrome について台帳に書いた印（`<pid> <profile>` → 台帳の番号。どの範囲でも 1 度）と、範囲ごとの、最後に見回った時刻と出した印。どれも、まだ動いている物だけを持つ |
| `mail-waiter.jsonl` | 待つ者と名乗りの記録（t-6294）。止める合図のほかで待つ者が終わった訳（名乗りが無い `no-claim`・受け手の名が作れない `no-name`・待つ者の始まりが読めない `no-start`・Claude Code が居ない `claude-gone`・印が替わった `replaced`）、手を止めた時の名乗りが書き直した（`claim-rewritten`）・書けなかった（`claim-no-pid`）、配りの口が応えない（`mailroom-error`。初めの 1 度と、その後は 10 度ごと。続いた数を添える）、hook の命令の誤り（`hook-error`）を、受け手の名・待つ者の番号・session の id と 1 行で残す。毎回の構えと、止める合図（作業を始めるたびに来る）での終わりは書かない |
| `mail/expired-check.jsonc` | 期限切れを最後に判じた時刻（送る命令の時は、1 時間に 1 度だけ判じ直す） |
| `mail/guarded/<受け手の名>.jsonc`・`mail-guard.jsonl` | guard が 1 度止めた渡した記録の行と、見送った回（下の「[guard](#guard)」） |

## Director と部下の TPM メンバーの道

組織（設定の欄 `org` が真の project）の Director と、その下の班の TPM メンバー（名簿の役 `tpm`、Key は `tpm/<班>`、行の `boss` が Director）の間は、この道の命令と見出しで送る（t-pdu8 の C2-D。t-sgnw の plan-18。t-wr54 で組織の中の送りにした）。受け手が、従う物（指示）か意見かを取り違えないように、頭の字で読み分ける。組織の中の TPM メンバーどうし（班と班）は、じかに送らず Director を通す（CEO の決め 2026-12-26 t-wr54。前の仲間の道（other-tpm）は外した）。

| 見出し | 向き | 役 | 命令 | 頭の字（命令が組む） |
|---|---|---|---|---|
| 【ask-director】 | 部下 → Director | 頼み（返事を待つ。答えは【director-notify】） | `roster ask director "<本文>" --waiting-for "<何を>" [--key <Key>] [--ceo-answer <id> --ceo-quote "<原文>"]` | （<Key> の TPM メンバーからの頼み。CEO の決定・承認の代わりにはならない） |
| 【report-director】 | 部下 → Director | 【instruct】への答え（無ければ知らせ） | `roster report director "<本文>" [--reply-to <id>\|--no-reply]` | （<Key> の TPM メンバーからの答え／知らせ） |
| 【instruct】 | Director → 部下 | 頼み（指示か、`--question` の問い。答えは【report-director】） | `roster instruct <部下の Key> "<本文>" --waiting-for "<何を>" [--question]` | 指示: （Director の指示。この中の、優先・順・待たせる・枠の指示に従う。製品の中身と CEO の承認には触れない。CEO の決定と食い違えば CEO の決定で動き、Director と CEO に上げる）。問い: （Director からの問い。指示ではない。事実と意見で答える） |
| 【director-notify】 | Director → 部下 | 【ask-director】への答え（無ければ知らせ） | `roster instruct <部下の Key> "<本文>"`（`--waiting-for` 無し）`[--reply-to <id>\|--no-reply]` | （Director からの答え。CEO の決定・承認の代わりにはならない）／（Director からの知らせ。指示ではない） |

**届け方**

- 組織の状態の folder は 1 つなので、送りは組織の箱の、相手の名簿の行の受け手に置く（ほかのメンバーへの送りと同じ口。TPM 側の行の受け手の名は、起こした回を付けない Key だけ）。送った記録は組織の `log.jsonl` に 1 行（送り手と受け手の Key を `sender`・`recipient` に持つ）。`cli/src/commands/director-route.ts`。
- **打てる者**: `ask director`・`report director` は、行の `boss` が役 `director` の行の、役 `tpm` の行だけ（宛先はその Director）。`instruct` は Director だけで、宛先は自分を `boss` に持つ役 `tpm` の行だけ。
- **返事の組**: 【report-director】は【instruct】に、【director-notify】は【ask-director】に答える。名指さず、相手から来たまだ答えていない頼みが 1 つなら、それを返事の先にする。2 つ以上なら止めて並べる。`--reply-to` は相手から来たまだ答えていない頼みだけを受ける（答えは 1 問に 1 通・知らせや自分の送った物には返せない）。
- **問い返し**: Director が【ask-director】に問い返す時は、先に待たない `roster instruct`（【director-notify】）で答えてから、`--waiting-for` の問いを送る。答えていない【ask-director】が同じ相手から在る時に返事を待つ `instruct` を打つと、命令が止める。
- **道**: 【ask-director】【instruct】は道を開き（`cli/src/commands/route.ts` の `OPENERS`）、自分へ来た物は、中へ回す依頼書の元の頼みの候補になる。

**重み**

- 相手の頼み・答えは、CEO の許しにならない（頭の字に書く）。
- CEO の決定を伝える時は、決定を写した【answer】の id と、その【answer】の「」1 つの中の原文を付ける。原文が「」の中とまるごと合う時だけ通し（部分の一致は断る）、「照らした: 組織の送った記録の【answer】と合う（<id>・<時刻>）」の行を足す。付けなければ「CEO の決定の照らし: 無し」と足す。本文に「照らし」と「:」「：」の続く字は書かせない。
- 本文の終わりに、起こし直す前の TPM メンバーにも分かる返し方を足す。

**止める・戻す・見る**（2 人ずつ）: `roster director-route off|on|list <Key>`。止めるのは CEO の言葉の off だけで、両向きの送りを断る（止めの印 `director-route/off-<2 人の Key の組>.jsonc`）。戻すのは CEO の言葉の on（off・on は `--ceo "<CEO の言葉>"` が要る。記録は `director-route/switches.jsonl`）。list は、止めの印・答えの無い頼み・届かなかった物・直近 10 通・2 週の送りの数を出す（Director は Key を書かなければ部下をみな出す）。

前は、命令が数で止める決まり（1 時間に 40 通・すぐ応えた往復が 6 回続く）があった。CEO が要らないと決めたので外した（2026-12-26 t-4nec）。前の版で命令が立てた止めの印（`by` が `limit`・`streak`）は読まない。前の行の `quick: true` と、台帳の tag `other-tpm` の件は、記録として残る。

**CEO への確認**: メンバーも部下の TPM メンバーも、CEO への確認（【ask-ceo】）は組織の上の TPM 側の行（Director）へ届く。Director が CEO に聞き、`roster answer <Key>` で、確認を送ったメンバーへじかに返す（前の取り次ぎ `--relay`・`--from-director` は外した。t-wr54）。

## 届け違い

今は起きない。前の版では、待っているメッセージを連携の道具（cmux）が持ち、居場所の中の面で次に起きた Claude に配ったので、前の session 宛てで待っていた物が、同じ居場所で起きた別のメンバーの session に配られることがあった（2026-11-23、台帳 #84）。session の始まりの hook（`roster returned check`）が、それを見分けて配らせず、台帳に書き（tag「届け違い」）、TPM メンバーへ【returned】で返していた。

- 今は、メッセージを NATS が運び、受け手の名に名簿の Key と起こした回が入るので、前の session 宛ての物を、別のメンバーの session が受け取ることは無い（上の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」の「受け手の名と名乗り」）。TPM メンバーの名は Key だけで、起こし直した TPM メンバーが前の TPM メンバー宛てを受けるのは決まりどおり。起こした回は castlist を設定した時だけあるので、設定していない project では、同じ Key で起こし直したメンバーが、前のメンバー宛てで残っていた物を受け取る。
- 届け違いの検査と【returned】は外した（今は、どの命令も hook も【returned】を送らない）。`roster returned check` は、前の版が起こしたメンバーの hook がまだ呼ぶので、何もしない命令として残してある（新しく起こすメンバーには付けない）。
- 前の版の記録は残り、読める。`roster returned show <id>`（TPM メンバー。読むだけ）が、返った物の宛先と全文を、送った記録から出す。返した id の控え（`returned.jsonl`）は、もう増えないが、見た時刻の口（`cli/src/seen.ts`）が読み、返した物を「宛先のメンバーはまだ見ていない」とする（`roster dismiss`・続きの `roster assign` の検査と、時系列のページは「届け違いで返した」と出す）。

## Staff Engineer メンバー

Staff Engineer メンバー（役割 `staff-engineer`。題は `レビュー <課題の Key>: <見る物>`、名簿の Key は `<課題の Key>.staff`。skill は `/staff-engineer`）は、課題のメンバーが頼んだ計画・提案・PR を見て助言するメンバー。Staff Engineer メンバーは課題ごとに、課題のメンバーの隣に立つ。**頼み（【ask-review】）と判定（【review】）は、TPM メンバーを通らず、課題のメンバーと Staff Engineer メンバーの間をじかに届く**（メンバーからメンバーへの道は、この 2 通だけ。見出しの表（`cli/src/protocol.ts` の `HEADINGS`）の `peer` の印）。Staff Engineer メンバーは、頼みの命令が起こす。課題のメンバーが判定を受けない時だけ、`roster ask tpm --review <番号>` で TPM メンバーに上がる。いつ頼むか・判定の意味・助言で縛らないことは、決まり（`skill-sets/core/.claude/skills/_shared/protocol.md` の「レビュー」と「連携の 3 つの形」）。コードは `cli/src/reviews.ts`・`cli/src/commands/review.ts` と、`cli/src/commands/staff.ts` の `askReview`・`reportReview`・`launchStaff`、`cli/src/commands/messages.ts` の `toPeer`。

Staff Engineer メンバーの題・説明は、メンバーを起こす命令（`roster ask review`。起こし直しは `roster assign`）が頼みから作る（`cli/src/reviews.ts` の `reviewLabel`）。見る物は、PR なら `PR #<番号>`、置き場のページなら種類の名と file の名（`計画 plan-2`・`提案 proposal-1`・`結果 result-3`、ほかの種類は file の名だけ）。依頼書の頼みが 2 つ以上なら、番号の新しい頼みに `+<残りの数>` を付ける。説明は新しい頼みの見てほしい所（24 字で切る。無ければ付けない。herdr は説明を出さない）。印は 🔍（上の「居場所の印」）。居る Staff Engineer メンバーに頼み（【ask-review】。TPM メンバーの起こし直しでは【brief】）を送る時は、連携の口の `relabel` で題と説明を替え、名簿の題も同じ字にする。替えられなければ名簿は替えず、命令が 1 行で知らせる。Staff Engineer メンバーに `--title` を書くと、`roster assign` は止まる。

<figure data-archify="review"></figure>

図: 課題のメンバーが `roster ask review` で Staff Engineer メンバーに頼み（メンバーが居なければ起こす。居れば【ask-review】）、Staff Engineer メンバーが【review】（`roster report review`。レビューのページと判定）で返す。課題のメンバーは、受けてから指摘を確かめて扱う。「Needs changes」を受けない時だけ、課題のメンバーが【ask-tpm】（`roster ask tpm --review <番号>`）で TPM メンバーに上げ、TPM メンバーが決めて返す（受けずに進めるなら `roster review allow`。要れば CEO に聞く）。最後に、課題のメンバーが `roster pr merge` で merge する（PR の時。見た commit が今の head と同じ時だけ）。

PR はみな、merge の前にレビューを受け、`roster pr merge`（か `roster ship`）で merge する（Dependabot の PR・文書の食い違いだけを直す PR も。例外は無い）。判定の後に commit を足したら、見直し（`--light` で足りる）が返るまで merge しない。計画・提案は、メンバーが要ると見た時と、依頼書に「レビューを受ける」とある時に頼む。

**名指した PR の持ち主**（t-6ruy）: `roster ask review`・`roster watch pr`・`roster watch main`・`roster pr merge`・`roster report merged`・`roster report doc-fix` は、頼む前・見張る前・merge の前・送る前に、名指した PR が打ったメンバーの課題の物かを `gh pr view` で見る（`cli/src/own-pr.ts`。PR を作った直後に番号を書き違え、別の課題の PR（merge 済みの物も）にレビューを頼み・見張りを起こした台帳 #759・#808・#848・#849・#868 のため）。課題のメンバーの物とみなすのは、head の branch が `<課題の Key を小文字に>/` で始まる（repo のメンバー `<課題>.<名>` は、親の課題の Key でも）か、PR の題に課題の Key がある（前後が英数字・`-` でない所だけ）PR。Sustaining Engineer メンバーは、受け持ち（`<repo>#<番号>`）と同じ repo の、同じ番号か head が `dependabot/` の PR（group の PR は作り直されて番号が替わる）。合わせて状態も見る（`ask review`・`watch pr`・`pr merge` は開いた PR、`watch main`・`report merged`・`report doc-fix` は merge 済みの PR。`--unchecked` の【merged】【doc-fix】は gh で読まないので見ない）。違えば、頼まず・見張らず・merge せず・送らずに止まり、訳と、同じ repo の開いた PR のうちメンバーの物らしい物（新しい順に 5 つまで）を出す。見るのは Software Engineer・Tech Lead・DevOps Engineer・Sustaining Engineer メンバーだけ（TPM メンバー・Staff Engineer メンバー・Auditor と、メンバーでない CEO の手元は見ない）。PR を読めない時（gh が応えない・branch の名が返らない）は止めない。正しく別の物を名指す時（Tech Lead メンバーの受け持ちの PR・頼まれて見張る PR など）は `--not-mine "<訳>"` を付ける（確かめずに通し、結果にその 1 行を出す）。

| 命令 | 打つ人 | すること |
|---|---|---|
| `roster ask review --url <見る物> [--url <PR>…] [--focus <見てほしい所>] [--light] [--not-mine <訳>]` | 課題のメンバー | 名指した PR がメンバーの課題の開いた PR かを見て（上の「名指した PR の持ち主」）、頼みを書き（番号は「在れば失敗」で取る）、頼みから依頼書のページ（見る物・見てほしい所・課題のメンバーの依頼書）を作って置く。Staff Engineer メンバーが居なければ（落ちていても）起こして依頼書を名簿の行で渡し（返っていない前の頼みも渡し直す。名乗りを 90 秒まで待つ）、居れば【ask-review】（頭が依頼書の URL）を Staff Engineer メンバーへじかに送る。前の頼みが返っていなければ、後ろに積む（居場所の題は、新しい頼みと `+<返っていない残りの数>`）。まだ Staff Engineer メンバーに渡していない前の頼み（前の流れで TPM メンバーに送られたままの物）があれば、同じ依頼書で一緒に渡す。状態を `回答待ち(レビュー): <見る物>` にする。見る物は、置き場のページか github.com の PR の URL（ほかの host の PR は受けない）。PR は `--url` をいくつも書ける（ページと混ぜない）: 頼みは PR ごとに 1 件、依頼書と【ask-review】は 1 つ。PR の頼みには、頼んだ時の head（`gh pr view --json headRefOid`）を `askedHead` に書く（読めなくても頼む）。`--light` なら、依頼書に「軽い見方でよい（版上げ・CHANGELOG・文書・lock だけの差分。超えていれば普段の見方）」と書く。同じ PR の前の頼みに判定と見た commit があれば、依頼書に前の頼みの番号・見た commit と `roster review git --repo <repo> -- diff <前の head>..refs/remotes/pull/<番号>` の 1 行を載せる（前の判定からの差分を見る）。頼んだ時の head も在れば、GitHub の compare（`gh api repos/<o>/<r>/compare/<前の head>...<head>`）で、その間の commit と file（足した・消した行の数）を 30 ずつまで並べ、前に見た commit が head の祖先でない時（rebase・force push）は `roster review git --repo <repo> -- range-diff refs/remotes/origin/main <前の head> refs/remotes/pull/<番号>` の 1 行も足す（base が main の PR で、前の head が clone に在る時の物）。compare の上限（commit 250・file 300）に当たれば、そう書き、head が前に見た commit より前（behind）・同じ（identical）の時も 1 行添える（読めなければ差の数を載せずに頼む。t-vqhy）。同じ物（PR は `<owner>/<repo>#<番号>` に揃えて比べる）の頼みがまだ返っていなければ、2 度目は断る（判定の後の見直しは通す）。見直しの PR（同じ PR に、判定の返った前の頼みが在る。Key と判定の語は問わない）が在れば、状態の行の前に `CI の見張り:` の 1 行（`roster watch pr` は起こさない・判定を受けて直す時は push の前に `--timeout 0` で 1 度見る）を出す（t-rx6q）。送る前・居場所を作る前に止まった回は、頼みを残さない（送った後・居場所を作った後の失敗では、Staff Engineer メンバーに渡してあるので残す）。Staff Engineer メンバーの model などは設定の `staff-engineer` の欄で決まる（旗は無い） |
| `roster report review --url <レビューのページ> --verdict <判定> --summary <一言> [--review <番号>]` | Staff Engineer メンバー | いちばん古い依頼書の、まだ返していない頼みに判定を書き（`--review` なら、その頼みだけ。まとめた頼みを PR ごとに返す。名指せるのは、いちばん古い依頼書の頼みだけ。先に返した判定は上書きしない）、課題に「レビュー」の記録を書き（Codex CLI で動くメンバーは、Jira の課題には書かない。送った後に頼みの記録へ `carry`（書くはずだった課題）を付け、頼んだメンバーが同じ課題に次に書く記録に `レビュー（<判定>）: <URL>` の行が載ると消える）、頼んだ課題のメンバーへじかに【review】を送り、状態を `回答待ち(レビュー): 次の頼み` にする。判定は `approve`・`concerns`・`reject`・`not-assessed`。ページは、その課題の `review` のページだけを受ける。PR の頼みには、Staff Engineer メンバーが見た commit（`head`）も書く: 頼みより後に出した head（Staff Engineer メンバーの `roster review checkout` か、`roster ask review` がメンバーを起こす時の checkout。`headFrom: checkout`）、無ければ判定の時の head が `askedHead` と同じ時だけそれ（`headFrom: asked`。ただし、頼みより前に出した head が `askedHead` と違えば、作業の木が古いので使わない）。決められなければ（頼んだ後の push・head を読めない・古い作業の木）書かず、【review】と出す行に「見た commit を記録できなかった（<訳>）。merge の前に見直しが要る」と書く。課題のメンバーの居場所が無ければ、送らず・記録も書かずに止まる |
| `roster ask tpm "<訳と案>" --waiting-for <何を> --review <番号>` | 課題のメンバー | 判定を受けずに TPM メンバーに上げる。本文の頭にレビューの番号・判定・レビューのページの URL を足し、頼みの記録に上げた時刻を書く。自分の課題の、判定が「Needs changes」の頼みだけを受ける。2 度上げても、最初に上げた時刻を残す |
| `roster review allow <番号> --note "<決めたこと>" [--url <ページ>]` | 役割の無い session（TPM メンバー・CEO の terminal） | メンバーが `roster ask tpm --review` で上げた「Needs changes」を、受けずに進めると決めた事を頼みの記録（`allowed`）に書き、レビューのページの「上げた」を「決まった」にする（`roster page reply --answered --on tpm` と同じ）。判定が「Needs changes」で上げた、その見る物のいちばん新しい頼みだけを受ける（もう決めてあれば、書き替えずに断る） |
| `roster review cli <課題の Key> <codex\|claude>` | 役割の無い session（TPM メンバー・CEO の terminal） | その課題のレビューのメンバー（Staff Engineer メンバー）を起こす CLI を名指し、課題のメンバーの名簿の行（`reviewCli`）に書く（AI-82）。次に Staff Engineer メンバーを起こす時（`roster ask review`・`roster assign --role staff-engineer`）から効き、動いているメンバーは替えない。決まる順は、名指し → 設定の `staff-engineer.cli` → `claude`（[設定](/configuration/#メンバーを動かす-clicli任意)）。Staff Engineer メンバーの Key・repo のメンバー・Auditor は断る。Codex を選んだ課題は、Staff Engineer メンバーを Codex CLI で起こし、名簿の行に `cli`（と、設定に在る `codexModel`・`codexEffort`）を書く。Codex の置き場が揃っていなければ、起こさずに止まる（依頼書も置かず、頼みも残さない）。Codex の 5 時間の枠か 1 週の枠が 80% 以上なら、その回は Claude Code で起こして 1 行で知らせる（[Codex CLI のメンバーの hook](#codex-cli-のメンバーの-hook) の「枠（5 時間と 1 週）」） |
| `roster pr merge <PR の URL> [--merge\|--squash\|--rebase] [--not-mine <訳>]` | PR を出したメンバー・TPM メンバー（Staff Engineer メンバーと Auditor は打てない） | 名指した PR がメンバーの課題の物かを見て（上の「名指した PR の持ち主」。TPM メンバーは見ない）、その PR（`<owner>/<repo>#<番号>` に揃える）のいちばん新しい頼みで判じ、通れば `gh pr merge <URL> --match-head-commit <見た commit> --<方法>` を状態の folder で打つ（`--delete-branch` は付けない）。断るのは、PR が開いていない・draft・頼みが無い・判定待ち・「Needs changes」（`allowed` が無ければ）・「Not assessed」・見た commit が無い・今の head と違う時（見直しを頼む。直しや rebase だけなら `--light` で足りる）。方法の旗が無ければ、repo の許す方法が 1 つならそれ、いくつもあれば断る。merge の後は今どおり `roster watch main` と `roster report merged`（【merged】【doc-fix】の本文に、その PR のいちばん新しい頼みの番号・判定・見た commit が載る） |
| `roster ship <PR の URL> [--timeout <分>] [--merge\|--squash\|--rebase] [--not-mine <訳>]` | PR を出したメンバー・TPM メンバー（Staff Engineer メンバーと Auditor は打てない） | `roster pr merge` と同じ確かめを、待つ前と merge の直前の 2 度通す（方法の旗が無い時の方法の決め方も同じ。いくつも許す repo では、待たずに 1 で終わる）。PR の CI を `roster watch pr` と同じ見張りで待ち（全体の長さのうち 30 分まで）、**みな通った時だけ** merge し、main の workflow を `roster watch main` と同じ見張りで待つ（全体の残り。既定は全体 50 分）。`roster pr merge` は CI を見ないので、CI を待ってから merge する時はこちら。終了コード: merge していない 1・10・20・30、merge した 0・11・12・21・31、分からない 13（[運用](/operations/#レビューの後の-ci-と-mergeroster-ship)）。merge したかは PR の state（MERGED）で決める（merge の命令が落ちても merge 済みなら main を待ち、merge queue で積んだだけなら 1） |
| `roster assign <課題の Key> --role staff-engineer` | TPM メンバー | メンバーの起こし直し（返っていない頼みがあるのに Staff Engineer メンバーが落ちた・名乗らない時。居場所が残っていれば、先に `roster close <課題の Key>.staff` で閉じる）。返っていない頼みから依頼書を作って置き、メンバーを起こす。Staff Engineer メンバーが居て、まだ依頼書にしていない頼みがあれば【brief】で送る。`--brief`・`--title` は受けない。頼みが無い・課題のメンバーが名簿に居ない・skill が無ければ止まる。`--supersede` は、じかに届いた頼みも含めて取り消し、新しい依頼書に入れ直す |
| `roster review list [--key <Key>]` | 誰でも（読むだけ） | 頼みごとの行と、判定ごとの数・TPM メンバーに上げた数。初めての頼みより後に結果の【done】を出した課題のうち、レビューを頼んでいない課題の数 |
| `roster review checkout <PR の URL>` | Staff Engineer メンバー（課題のメンバーも打てる） | 課題のレビューの場所に、PR の head を出す。Staff Engineer メンバーが打った時だけ、出した head と時刻と自分の Key を、見た commit の表（状態の folder の `review-heads/<課題の Key>/`。PR ごとに 1 file）に書く（課題のメンバーが打っても、Staff Engineer メンバーが見た commit にはならない）。clone が無ければ、GitHub の URL から作る（project の直下に本体があれば物を借り、`--dissociate` で切る）。git の folder は作業の木の外（`<場所>/.git-<repo>/`）。`refs/pull/<番号>/head` を fetch して detach で出し（origin の既定の branch も `origin/main` に取り直す）、push の先は `no-push` にする。見直しでは同じ clone に出し直す（build の物は残す）。手元の git は、いつも `--git-dir`・`--work-tree` を名指し、hook・fsmonitor・外の diff・pager を切り、submodule に降りない形（`diff.ignoreSubmodules=all` など）で打つ（`cli/src/review-place.ts`）。Key と repo の名は、英数字で始まり英数字と `. _ # -` だけの名に限る |
| `roster review git [--repo <名>] [--main <repo>\|<owner>/<repo>] -- <命令…>` | Staff Engineer メンバー | 場所の clone（`--main` なら、GitHub から取り直した main）を、読むだけの git（`show`・`diff`・`log`・`status`・`rev-parse`・`ls-files`・`ls-tree`・`blame`・`grep`・`cat-file`・`merge-base`・`range-diff`）で読む。git の folder を名指して打つので、作業の木の `.git` の file を読まない。`diff`・`show`・`log`・`range-diff` には、命令のすぐ後に `--no-ext-diff` を付けて外の diff を切る（`-c diff.external=` の空の値は、git 2.56 の `git diff` が「cannot run」で落ちた。台帳 #493）。`--ext-diff`・`--textconv`・`-O`・`--open-files-in-pager`・`--output`・`--upload-pack`・`--exec`・submodule の旗は、略した形（2 字以上の頭）も断る。`--main` は project の folder の本体を読まない（本体は pull されるまで古く、project の外の repo（web-capture の下など）は無い。t-rgd2）: 打つたびに、場所の `.main/` の下の clone（git の folder は `.main/.git-<repo>/`。`clonedRepos` に数えず、container にも見せない）へ origin の既定の branch を fetch し、`origin/main` に detach で出して読む。clone が無ければ作る（PR の clone か project の本体があれば物を借り、`--dissociate` で切る）。`<repo>` だけなら、PR の clone（無ければ前に取った main の clone）の origin から URL を引き、どちらも無ければ `<owner>/<repo>` を求めて止まる。取り直せなければ止まり、前に取った古い main は読まない。読んだ commit は stderr に 1 行出す。PR の clone があれば、その `origin/main` も取り直した commit に合わせる（PR の head と今の main を `diff origin/main...HEAD` で比べられる）。`checkout` と `--main` は、場所の repo ごとの lock（`.lock-<repo>/`。`--main` は取り直しから読む命令が終わるまで持つ）で 1 つずつ動き、ほかが持っていれば 2 分まで待つ（取った roster が居なければ古い lock とみなして取り直す） |
| `roster review run [--repo <名>] [--image <node\|rust>] [--memory <量>] -- <命令…>` | Staff Engineer メンバー | 場所の clone の作業の木を、使い捨ての container（Apple の container）で試す（`cli/src/review-run.ts`）。mount は作業の木（`/work`）と課題ごとの cache（`/cache`・cargo の取り込み物）と、流す repo の git の folder（`<場所>/.git-<repo>/`。作業の木の `.git` の file が指す host と同じ path に読むだけで付ける。git を読む検査（docs-site の `check-refs.mjs` の `git ls-files` など）が CI と同じに動く。t-y8ps）だけで、ほかの repo の git の folder・`.main/` の clone・課題のメンバーの worktree・本体・home は見えない。container は `CAP_SYS_ADMIN` を外して起こし、中の root も git の folder を書ける形に mount し直せない（git の folder への書き込みも remount も断られるのを確かめた）ので、手元の git が読む config・hook は container から変えられない。その代わり、container の中のコード（PR の依存の install script を含む）は clone の歴史（PR の head と `origin/main` の歴史。消した file も）を読め、network で外へ送りうる（作業の木の今の中身は、前から送りうる。CEO がこれを承知で通した）。network は専用の `roster-review`（無ければ作る。default の container と手元の口に届かず、npm・crates.io・GitHub に届く）。image は `review/images/` の Containerfile から作る `roster-review-<node\|rust>:<中身の hash>`（無ければ作る。種類は作業の木の `Cargo.toml`・`package.json` で、一番上に無ければ 1 つ下も見る）。メモリの既定は 4G（`run` の `-m` はその container だけに効く。builder を作り直す `build` の `-c`・`-m` は付けない）。同じ課題の中では 1 つずつ（lock。取った roster が切られて居なければ、次の `run` が残った container を止めて取り直す）。container は label（`roster.review.key`・`roster.review.kind`）で課題に結ぶ。serve が動いている間は `run` を断り、serve は課題ごとに 1 つまで。画面には出力の末の 40 行、全部は場所の `logs/` に置く。終了コードは命令の物 |
| `roster review serve … -- <命令…>`・`roster review stop [<名>]` | Staff Engineer メンバー | container を起こしたままにして名と IP を出す（手元から IP で届く。手元の口には出さない）。止めるのは `stop`（その課題の container だけ） |
| `roster review build [<種類>]` | 誰でも | image を作る（無ければ） |
| `roster review clean [<Key>]` | 誰でも | Key の場所を消す。Key が無ければ、名簿に居ない課題の場所のうち 1 時間より古い物を消す |

- **守り**: じかの 2 通も、送る前の検査（読んでいないメッセージ・同じメッセージの 2 度送り）を通る（2 度送りは、相手の宛先で数える）。じかに送った行は、送った記録（`log.jsonl`）に `peer` の印が付く。時系列のページの行き違いの印は、この印のある行では、課題のメンバーと Staff Engineer メンバーの間の逆向きのじかの物だけを相手に数える（`cli/src/commands/timeline.ts`。印の無い、前の流れの【ask-review】【review】は、今までどおり「同じ Key で向きが逆」で数える）。Staff Engineer メンバーの「済んでいない依頼書」には、じかに届いた【ask-review】も数える（`openBriefs`）。
- **見え方**: TPM メンバーは【ask-review】【review】を受け取らない。課題の「レビュー」の記録（Jira の課題では、Codex CLI で動くメンバーは記録を書かず、頼んだメンバーの次の記録に判定の行が載る）・置き場のレビューのページ・`roster review list`・名簿（`roster roles`）・成果のページの「レビュー」の行で見える。メンバーを起こした者（castlist の起こした線）は、課題のメンバーの session になる。
- **Staff Engineer メンバーの場所**（t-n4j9。監査 audit-2 の R14）: Staff Engineer メンバーは、課題ごとのレビューの場所（`${XDG_CACHE_HOME:-~/.cache}/roster/review/<project の path を - でつないだ名>/<課題の Key>/`。`$ROSTER_REVIEW_DIR` で根を替えられる）で起きる（project の folder の外。設定は今までどおり project の folder から読む）。`roster ask review` が、メンバーを起こす前（居れば送る前）に場所を作り、メンバーを起こす時は、見る物が PR なら `roster review checkout` と同じ形で head を出す（出せなくても頼みは止めない）。Staff Engineer メンバーが居る時は出し直さない（前の頼みを見ている途中で作業の木を替えない）。Staff Engineer メンバーが頼みに取りかかる時に `roster review checkout` を打つ。clone と取り直し（`roster review checkout`・`roster review git --main`・`roster ask review` が head を出す所）は `https://github.com/<owner>/<repo>.git` から取り、資格は、その session の gh の login の物を使う（t-a7aj）: github.com の https に限って機械の git の helper（macOS の osxkeychain など。キーチェーンのダイアログを出しうる）を切り、`gh auth git-credential` を helper にして、端末にも聞かせない（通信の跡を出す環境変数は渡さず、跡の字の伏せは入れたままにする。資格の落ち・lock を誤りの字で見分けるので、誤りの文の言葉だけを C にする（`LC_MESSAGES=C`。AI-120））。旗は呼ぶたびに git の命令の前（`git -c … clone`）に渡し、clone の設定には書き残さない。private の repo を見るには、その session の gh が github.com に login していて、その account が repo を読める事が要る（足りなければ、`roster review checkout` と `roster review git --main` は、確かめる事（`gh auth status` など）を出して止まる。`roster ask review` は、同じ文を出して頼みを続ける。public の repo は、資格が無くても取れる）。subagent（`/code-review` の手など）も Staff Engineer メンバーの起きた folder で起きるので、PR の head を探して課題のメンバーの worktree へ行く訳が無い。場所は、Staff Engineer メンバーを `roster close` で閉じる時に（その課題の container を止めてから）消え、名簿に居ない課題の古い場所は、次の `roster ask review` が消す。Claude Code は、信頼していない folder で起こすと信頼のダイアログで止まるので、場所の根（`~/.cache/roster/review/`）を CEO が 1 度だけ信頼しておく（信頼は下の folder に及ぶ）。
- Staff Engineer メンバーに掛かる守りは Auditor と同じ（下の「guard」）: project・状態・ページの控え・台帳とほかの project の状態の folder への書き込みと、`git`・`gh` の変える命令（`gh pr review`・`gh pr comment` も）を止める。レビューは、PR のコメントでなく、置き場のページで返す。
- Staff Engineer メンバーからの `roster report done`・`end`・`merged`・`doc-fix`・`roster ask ceo`・`roster ask review` は断る（【end】を打てると、レビューが済んだだけで課題が済みになる）。`roster ask tpm`・`roster report incident` は打てる。
- TPM メンバーは、Staff Engineer メンバーを名簿の Key（`<課題の Key>.staff`）で名指す（`roster notify`・`roster close`。どちらも、メンバーの session からは断る）。`roster dismiss` は断る（片付ける worktree が無い）。課題のメンバーを `roster close` で閉じると、Staff Engineer メンバーも一緒に閉じる。
- `roster hello` は、課題の Key と名簿の Key の両方を返す。`roster page put` は、課題の Key の folder に置く。`roster incident timeline <課題の Key>` は、Staff Engineer メンバーの行も集める。
- 考えは、[Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) の連携の決まり（横の相談は相手を縛らない・食い違いは上に上げる）と、レビューの形（書いた文脈から切り離す・判定を決まった語で返す・見られなかった時（Not assessed）を Approved と分ける）から借りた。字は写していない。

## Tech Lead メンバーと repo のメンバー

Tech Lead メンバー（役割 `tech-lead`。題は `Lead <課題の Key>: <短い題>`。skill は `/tech-lead`）は、いくつもの repo に渡る課題 1 つの全体をまとめるメンバー。TPM メンバーが `roster assign <課題の Key> --role tech-lead --brief <URL>` で起こす（最初の依頼書は計画まで）。repo のメンバーの数は Tech Lead メンバーが決め（5 人まで。命令が守る）、CEO には計画の報告で知らせる。CEO が少なくしたい時だけ、TPM メンバーが続きの依頼書で `--members <数>` を渡して上限を下げる。Tech Lead メンバーは、repo のメンバー（役割は `software-engineer`）を repo ごとに自分で起こす。Tech Lead メンバーと repo のメンバーは、TPM メンバーを通らず、じかに話す。repo のメンバーの計画と PR は、Tech Lead メンバーがレビューする。手順は skill（`/tech-lead` と、`/software-engineer` の「repo のメンバーの時」）、決まりは `_shared/protocol.md` の「分けた課題の中」。

| 命令 | 打つ者 | すること |
|---|---|---|
| `roster assign <課題の Key> --role tech-lead [--members <数>]` | TPM メンバー | Tech Lead メンバーを起こす。`--members` は、起こしてよい repo のメンバーの数の上限を下げる時だけ付ける（1〜5。無ければ 5。名簿の行の `members` に書く。戻すなら `--members 5`。欄を消す旗は無い）。動いている Tech Lead メンバーへの続きの依頼書に付けると、上限を替える。落ちた Tech Lead メンバーの起こし直しで付けなければ、前の行の上限を受け継ぐ。`--role tech-lead` のほかに付けると断る |
| `roster member add <名> --brief <依頼書の URL> [--cwd <repo の folder>] [--title <短い題>]` | Tech Lead メンバー | 名簿に `<課題の Key>.<名>` の行（役割 `software-engineer`・`subject` は課題の Key・課題管理の課題は Tech Lead メンバーと同じ）を書き、メンバーを起こして、名乗りを待つ。依頼書は名簿の行で渡す（課題の概要の節が要る）。課題の写しは、Tech Lead メンバーが受けた物（か、作らなかった訳）をそのまま渡し、メンバーごとに写し直さない。題は `SWE <課題の Key> <名>: <短い題>`。メンバーを起こす所は `roster assign` と同じ関数（`cli/src/commands/launch.ts` の `launch`）を通るので、hook・色・castlist への知らせは同じ |
| `roster member brief <名> --brief <依頼書の URL> [--note <一言>] [--supersede\|--after] [--keep-open]` | Tech Lead メンバー | 居る repo のメンバーに、次の依頼書を送る（【brief】）。済んでいない前の依頼書があれば止まり、`--supersede`（取り消す）か `--after`（済ませてから）で進む。まだ応えていない【ask-lead】が 2 つ以上（`--supersede` なら 1 つ以上）でも止まる（上の「返事の先」。`--keep-open` で問いを開いたまま送る）。TPM メンバーの続きの `roster assign` と同じ検査と数え |
| `roster member notify <名> <本文> [--reply-to <id>\|--no-reply\|--keep-open]` | Tech Lead メンバー | repo のメンバーに、知らせ・問いへの答えを送る（【notify】。返事の先は、上の「[返事の先](#返事の先)」） |
| `roster member dismiss <名> [--supersede]` | Tech Lead メンバー | repo のメンバーに、片付けの指示を送る（【dismiss】）。repo のメンバーは worktree を片付けて【end】を Tech Lead メンバーへ返す |
| `roster member close <名>` | Tech Lead メンバー | 自分の課題の repo のメンバーを閉じ、名簿から消す。居場所の無いメンバーか、片付けの終わり（【end】）を送ったメンバーだけ（起こし直して、まだ名乗っていないメンバーは、前の回のメンバーの【end】では閉じない）。その repo のメンバーに付いた Staff Engineer メンバーが残っていれば、一緒に閉じる |
| `roster ask lead <問い> --waiting-for <何を>` | repo のメンバー | Tech Lead メンバーに問いを送り（【ask-lead】）、状態を `回答待ち(Lead)` にする。repo のメンバーでないメンバーからは断る |

- **断る物**（`roster member add`）: Tech Lead メンバーでない Claude Code の session・名の形（英小文字・数字・`-`）・名 `staff`（Staff Engineer メンバーの Key とぶつかる）・もう居るメンバー・上限（名簿の `members`、無ければ 5。古い値が 5 を超えていても 5）を超える分。上限は、今の名簿に居る repo のメンバーで数える（落ちたメンバーを同じ名で起こし直すのは数えない）。
- **TPM メンバーの命令**: `roster assign` と `roster dismiss` は、repo のメンバーを断る（名簿の行に親の課題があり、Staff Engineer メンバーでない行。Key の形では見ないので、点を含む課題の Key は今までどおり振れる）。`roster close <課題の Key>` は、残った repo のメンバーも一緒に閉じる。`roster roles` は、居場所の無い repo のメンバーに、Tech Lead メンバーの命令（`roster member add`・`roster member close`）を案内する（repo のメンバーを親の課題にまとめて出す並べ替えは、していない。名簿は Key の順なので、親の課題の次に並ぶ）。`roster assign` は、動いているメンバーと違う `--role` を受けると止まる（名簿は Key 1 つに 1 行なので、役割を替えたつもりの依頼書が今のメンバーに届く。役割を替えるなら、`roster dismiss <Key> --handover` → 【end】 → `roster close <Key>` の後に振る）。
- **名乗り**: repo のメンバーの `roster hello` は、課題の Key（親の課題）・名簿の Key・Tech Lead メンバーの題を返す。ページは、親の課題の folder に置かれる。
- **【copy】**（t-wr54）: メンバーの【ask-ceo】は組織の Director へじかに届き、命令が同じ時に、送ったメンバーの班の TPM メンバーへ【copy】（写し。返事は要らない）を送る。Director の【answer】も、班の TPM メンバーへ返事の要らない【director-notify】で写す（この写しは、`director-route list` の数え・直近と、答えの組に入れない）。
- **上へ送る先**: repo のメンバーの【done】【merged】【doc-fix】【end】は、TPM メンバーでなく、親の課題の Tech Lead メンバーへ届く（`cli/src/commands/messages.ts` の `bossOf`。送る関数・2 度送りの検査・箱へ置けるかの検査の 3 か所が、これで宛先を引く）。Tech Lead メンバーが無ければ、送らず・記録も書かずに止まり、`roster ask tpm` を案内する。【incident】【ask-devops】【ask-tpm】【note】は、repo のメンバーからも TPM メンバーへ届く。【done】の後の状態は `回答待ち(Lead): 次の依頼`、【end】の後は `回答待ち(Lead): メンバーを閉じる`。
- **依頼書の数え**: repo のメンバーでは、「仕事を振る者が送った物」を、記録の行の送り手のメンバーの Key（`sender`）が親の課題の Key かで見分ける（Tech Lead メンバーの題は替わりうるので、題の字では見ない。`fromAssigner`）。Tech Lead メンバーが送る行の Key は、受け手の repo のメンバーの Key（TPM メンバーの送りと同じ）。ほかのメンバーは、今までどおり送り手の題が TPM メンバーの題かで見る。届かないまま終わった物（渡せない・期限切れ）を記録するのは、TPM メンバーの命令の片付けだけなので、Tech Lead メンバーの検査に「届かないまま終わった」と出るのは、その後。
- **終わり方**: Tech Lead メンバーの【end】は、repo のメンバーが名簿に残っていれば断る（メンバーごとに `roster member dismiss` → 【end】 → `roster member close`）。
- **課題管理の課題**: repo のメンバーの片付けの終わり（【end】）は、課題を済みにしない（「課題は閉じない」と出す）。済みにするのは、Tech Lead メンバーの【end】だけ。repo のメンバーが書く記録の 1 行目は、自分の名を添える（`【結果】Software Engineer（pagetray）: …`）。ほかのメンバーの記録の形は変わらない。
- **レビュー**: repo のメンバーの `roster ask review` は、親の課題の Tech Lead メンバーへ【ask-review】をじかに送る（`cli/src/commands/staff.ts` の `askLeadReview`。頼みの記録の `reviewer` が `tech-lead`）。Staff Engineer メンバーは起こさず、Tech Lead メンバーが無ければ、頼まずに止まって `roster ask tpm` を案内する。Tech Lead メンバーは `roster report review` で返す: 自分の課題の repo のメンバーの頼み（頼みの記録の `lead` が自分の Key の物）を束ねて受け、判定は頼んだメンバーへ届く。返していない頼みがいくつもある時は、どの頼みへの判定かを `--review <番号>` で名指す（名指さなければ、頼みの番号・メンバー・見る物を並べて止まる。いくつものメンバーの頼みを、ほかの仕事の合間に見るので、取り違えを命令で止める）。結果に、届けたメンバーと見る物を出す。Staff Engineer メンバーと違う所は 5 つ: (a) 頼みは Tech Lead メンバーの依頼書の列に積まず、【review】は依頼書を済ませない（Tech Lead メンバーの【done】は TPM メンバーの依頼書だけを済ませる。頼みは `reviews/` の記録で数える）、(b) 頼みでレビューのメンバーの依頼書（名簿の `brief`）と題を書き替えない、(c) 判定の後に状態を替えない、(d) 返す頼みと相手を repo のメンバーの Key から引く、(e) レビューの依頼書の文（自分の計画と境の取り決めに照らす）。レビューの依頼書とレビューのページは、親の課題の folder に置かれる。Tech Lead メンバー自身の頼みと、分けない課題の頼みは、今までどおり Staff Engineer メンバーへ行く。【ask-review】は起こした回の受け箱へ届くので、落ちた Tech Lead メンバーを起こし直すと、前の回のメンバーに届いた頼みは今の回のメンバーに渡らない。そこで Tech Lead メンバーの `roster hello` は、返していない頼み（`lead` が自分の Key で、依頼書にした物）を `reviews/` の記録から引き直し、「返していないレビューの頼み: N 件」の下に番号・頼んだメンバー・見る物・依頼書の URL・見てほしい所を並べる（`cli/src/reviews.ts` の `leadReviews`。`roster report review` が返す頼みを引くのも同じ関数）。`roster review list` は、repo のメンバーの頼みに「Tech Lead メンバーが見ている」と出し（頼みは、依頼書を渡したメンバーの起こしの id（`launch`）を持つ。Tech Lead メンバーの今の id と違えば、前の回に渡した頼みとして「前の回の Tech Lead メンバーに渡した。今の回には roster hello が並べる」と出す。t-9tac）、`--key <課題の Key>` で、その課題の repo のメンバー（閉じたメンバーも）の頼みも出す。`roster member close` は、居るメンバーが頼んだレビューが返っていなければ閉じない。居場所の無いメンバーの返っていない頼みは、取り下げる（判定「Not assessed」と訳を書き、依頼書のレビュー待ちの印を外す）。出来事の時系列は、じかの物の行き違いを、送り手と受け手のメンバーの組で見る（前の版の行は、Key の形で見る）。
- **CEO への確認**: repo のメンバーの `roster ask ceo` は断る（`roster ask lead` で Tech Lead メンバーに送り、Tech Lead メンバーがまとめて確認にする）。
- **台帳での名**（castlist）: repo のメンバーの名の接頭辞は、名簿の Key から作る（`ai-36-pagetray-swe`。課題の Key から作ると、同じ課題の repo のメンバーがみな同じ名になる）。Tech Lead メンバーは `ai-36-lead`。ラベル `tpm.subject` に親の課題の Key が入る。
- **出来事の時系列**: `roster incident timeline <課題の Key>` は、その課題の repo のメンバー（と、それに付いた Staff Engineer メンバー）の記録も集める。repo のメンバーは、`roster member add` が起こすたびに足す控え（状態の folder の `repo-members.jsonl`。メンバーを閉じても消さない）と今の名簿で見分ける（Key の頭では見ない。点を含む別の課題の Key を混ぜないため）。
- guard は、`roster member` を送る命令と見る（subagent に打たせない守りが、これで見分ける。`cli/src/guard.ts` の `SENDS`）。

## Auditor

Auditor（役割 `auditor`。題は `Audit`、課題の Key は `audit`。skill は `/audit`）は、メンバーの仕組みを見て勧めるメンバーで、TPM メンバーの回し方も見る。だから Auditor は TPM メンバーの手を通さない。何のために・どこまで・誰に、は監査の規程（`skill-sets/core/.claude/skills/_shared/audit-charter.md`。CEO が承認した物）、どう調べて書くかは監査の手順（`skill-sets/core/.claude/skills/_shared/audit.md`）、CEO の手は [運用](/operations/#監査auditor)。コードは `cli/src/commands/audit.ts`・`cli/src/audits.ts` と、`cli/src/commands/messages.ts` の報告の命令。

| 命令 | 打つ人 | すること |
|---|---|---|
| `roster audit start` | CEO | 名簿に Auditor の行を書き、居場所を作って、名乗るまで待つ（`--model`・`--effort`・`--permission-mode`・`--compact-window`・`--wait`）。Auditor は組織に 1 人で、もうあれば断る。居場所が消えていれば起こし直す。skill `/audit` が無ければ断る |
| `roster setup` | CEO | 新しい環境で、project の folder で 1 度打つ準備。container system・DNS の domain `box`・castlist・NATS・artifact-shelf・message-records・lightboard（画面のサーバー）の無い物だけを順に作り、名でつながるかを確かめる（[運用](/operations/#新しい環境の準備roster-setup)）。`--check` は見るだけで、どのメンバーからも打てる |
| `roster hello` | Auditor | 居場所の題を `Audit` にし、印（🧾）を付け直し、状態を出し、監査の規程・手順の path と、前の監査・答えの出ていない報告を返す。TPM メンバーが起きていなくても名乗れる |
| `roster audit begin [番号…]` | Auditor | 監査を始める（番号があれば、その件の臨時の監査）。**前の報告の後に新しい文脈になっていなければ、始めずに止まる**（`gate.jsonl` に `stale-context`）。通れば、監査の材料（規程・手順・前の監査・答えの出ていない報告・この監査が何回目か（前の報告の数＋1。詳細のページの頭書きの「監査 N」）・台帳の件数）を返す |
| `roster audit fresh` | Auditor の hook | メンバーを起こした時（`startup`）と `/clear` の時（`clear`）に、新しい文脈の印を書く。続きから開いた時（`resume`）と文脈を要約した時（`compact`）は書かない |
| `roster report audit` | Auditor | 監査のページを CEO へじかに報告した、と記録する。`--url` は監査のまとめ（`audit-<番号>.html`）だけを受ける。`--item` は題か勧告の詳細のページ（`finding-<番号>.html`。前の監査の詳細は `audit-<番号>.html`）の URL で、字が詳細の URL で始まれば、詳細の題を頭に付けて写しと記録に載せる（字の中の Key `audit` のページの URL が、まとめと同じ・置き場に無いなら断る。Key `audit` の外の URL はそのまま通す）。TPM メンバーに写し（【audit】）を送り、状態を `回答待ち(CEO): 監査の報告` にする。TPM メンバーが起きていなければ、写しは送らずに記録だけ書く |
| `roster report decided` | Auditor | CEO の決定（する・受け入れる・見送る）を TPM メンバーに渡す（【decided】）。`--url` と、`--do`・`--accept`・`--later` の URL は `roster report audit` と同じに見る（TPM メンバーは「題 URL」の詳細の URL を、振る依頼書に写す）。TPM メンバーが起きていなければ、送らず・記録せずに止まる |

- `roster audit start` は、メンバーの居場所（`$ROSTER_KEY` がある）からは打てない。TPM メンバーとメンバーがツールとして打つのは guard が止める（下の「guard」）。CEO は、Herdr.app の窓で作った terminal で打つ。
- TPM メンバーの `roster assign`（役割 `auditor`・Key `audit`）・`roster dismiss`・`roster close` は、Auditor を断る。`roster notify`・`roster answer` は通る（Auditor の【ask-tpm】への答え）。居場所が消えた Auditor は、`roster roles` に「起こし直すのは CEO」と出る。
- Auditor からの `roster report done`・`end`・`merged`・`doc-fix`・`roster ask ceo`・`roster ask review` は断る（成果は PR や【done】でなく、CEO へじかに出す）。`roster ask tpm`・`roster report incident` は打てる。
- 新しい文脈の印は、Auditor の `--settings` に付けた SessionStart の hook が書く。前の監査の文脈が残ったまま次の監査を始めると、同じ Auditor が自分の前の勧告を自分で追いかけることになるので、`/clear` してから `/audit` を呼ぶ決まりを、この検査で守る。
- TPM メンバーの `roster hello`・`roster roles` は、Auditor を 1 度でも起こした project では、終わりに「前の監査: 2026-11-22（8 日前。目安は週 1）」の 1 行を出す（7 日を過ぎたら「CEO に一言伝える」と添える）。出すだけで、何も起こさない。

## 台帳

思わぬ出来事を、気づいたメンバーがその場で 1 行書く置き場（いつ・何を書くかは `protocol.md` の「思わぬ出来事」「監査」と `/tpm` の「監査」）。コードは `cli/src/incidents.ts` と `cli/src/commands/incident.ts`。

- **roster を動かす環境に 1 つ**: 状態の folder の親の `ledger/incidents/<番号>.jsonc`（本番は `~/.local/state/roster/ledger/`）。どの project のメンバーも同じ台帳に書き、件は `project`（件の project の状態の folder の名。組織の folder）と `team`（件を書いた行の班の project の folder の名。組織に班がいくつもあるので足した。前の版の件には無い。t-wr54）を持つ。前は project ごとの状態の folder の `incidents/` にあり、ほかの project で起きた出来事が監査に出なかった（AI-61）。
- 移しの前（済みの印 `ledger/migrated.jsonc` が無く、どれかの project の状態の folder の `incidents/` に件がある間。鍵が在れば「移しています。数分待つ」、鍵も無ければ「移しがまだ。TPM メンバーに知らせる」）と、戻している間（印が `undoing`）は、台帳に書く命令（`report incident`・`incident add`・`tag`・`assign`・`drop`・`close`・`timeline <番号>`、「なし」でない【done】の「残り」・【end】の「残っている物」、`wait ceo --hand`）を、命令の入口で断る（課題管理・状態・送り・台帳のどれも書く前）。読む命令は、訳を 1 行出す。古い件の無い環境は、印無しで書ける。
- `roster incident review`・`follow` は、既定で自分の project の件だけを出し、`--all-projects` でみなを出す。Auditor は、付けなくてもみなを見る。TPM メンバーの名簿の「台帳: 未決 N 件」と、【done】の「残り」を寄せる先も、自分の project の件だけ。tag の「これで N 件目」は、みなの project を数える。
- 扱いを決める（`tag`・`assign`・`drop`・`close`）のは、件の project の TPM メンバーか Auditor だけ。`timeline`・`follow` は、件の project の状態の folder の記録（`log.jsonl`・名簿など）を読み、ページは打ったメンバーの project に置く。
- 番号を受ける命令は、移す前の番号（`web-capture#3`。project の名の全体か、その終わりの語）も受ける。

移し（`roster incident migrate`。1 度だけ。TPM メンバー・CEO・Software Engineer メンバーが打つ）:

| 旗 | すること |
|---|---|
| 無し | 鍵（`ledger/migrating.lock`）を取り、どの project の状態の folder の `incidents/` もみな読んで `ledger/` に書く。番号を残す project（`--keep <状態の folder の名>`。既定は打ったメンバーの project）の件は番号のまま、ほかは元の時刻の順に、その最大＋1 から振り、元の番号を `was` に残す。書いた件を読み戻して元の中身と比べ、古い folder を読み直して移しの最中に増えた・替わった件が無ければ、済みの印（件数・振り直しの表・古い件ごとの中身の hash）を置く。合わなければ印を置かずに止まる |
| `--dry-run` | 書かずに、振る番号と件数だけを出す |
| `--check` | 印の後に、古い folder へ増えた件・中身の替わった件・無くなった件が無いかを見る（読むだけ。移した直後と翌日に打つ。退けた後は下の `--retire`） |
| `--reset` | 止まった移しを片付ける（印が無い時だけ。鍵を取った process がこの環境で動いていれば断る。鍵に書いた「移しが書いた file」と鍵だけを消す） |
| `--retire` | 移した後、どの project の状態の folder の `incidents/` も `incidents.retired/` に名を替えて退ける（消さない。t-jdcu）。印が `done` で、古い folder が移した時のまま（`--check` と同じ見方。増えた・替わった・無くなった件が無い）の時だけ。替わっていれば、退けずに止まる（`--check` で件を見て、台帳に入れるかを TPM メンバーが決めてから打ち直す）。`incidents.retired/` がもう在る project があれば、どれも替えずに止まる。先に印に退けた時と project を書いてから名を替えるので、途中で止まっても打ち直せる（済んでいれば「退けてあります」）。退けた後も、台帳・前の番号の引き（`was`・振り直しの表）は `ledger/` にあるので変わらない。`--check` は `incidents.retired/` と `incidents/` を分けて見て、どちらにも無い件と、退けた後に `incidents/` に書かれた件（古いコードは最大＋1 から振るので、作り直した `incidents/` では退けた件と番号がぶつかる）も出す。翌日の `--check` が「移した時のまま」と出た後、古い版の roster を打つメンバーが居ない時に打つ（印と名を替える間は鍵を取らない） |
| `--undo` | 戻す: 退けてあれば、先に `incidents.retired/` の名を `incidents/` に戻す（`incidents/` に何か在る project（件のほか、書きかけの tmp・`.DS_Store` も）があれば、何も替えずに止まる）。先に印を `undoing` にして書く命令を断らせ、印の後に書かれた件を件の project の古い folder の最大＋1 の番号に、印の前からの件で中身の替わった物を元の番号に、丸ごと書き戻す（新しい番号 → 古い番号の表を出す）。その後、移しの PR を戻す PR を merge・pull する。後でもう 1 度移す時は、`ledger/` を退けてから（印・鍵・件を、別の名の folder に移してから）`roster incident migrate` を打つ（`undoing` の印が残ったままだと、書く命令も移しも止まる） |


| 入り口 | 命令 | 打つメンバー |
|---|---|---|
| 気づいた出来事 | `roster incident add`・`roster report incident`（【incident】） | TPM メンバー・メンバー |
| 【done】の「残り」・【end】の「残っている物」 | `roster report done`・`roster report end`（「なし」で始まらなければ入る。【end】は、同じ Key の未決の【done】の「残り」があれば、そのいちばん新しい件に寄せる） | メンバー |
| CEO に頼んだ手の操作 | `roster wait ceo "<何を>" --hand`（前の wait がその頼みのまま打ち直したら、前の件に寄せる） | TPM メンバー |

- 番号は、今の最大＋1 から、無い番号の file を「在れば失敗」で作って決める（メンバーが同時に書いても、どの project のメンバーでも、同じ番号にならない）。
- 種類（`--type`）は `reliability`・`safety`・`efficiency`。tag は任意で、書いた時に同じ tag の前の件数を返す（「権限: これで 4 件目」）。【incident】の本文にも、同じ件数の行を `／` で続けて載せる（TPM メンバーが、何件目かを見て振れるように。t-q49q）。
- **命令が書く件（たまに落ちる試験）**: `roster watch pr`・`roster watch main`（通った時）と `roster report merged`・`roster report doc-fix`（`--unchecked` の無い時。merge の commit を見る）が、GitHub Actions の回から揺れを探す（`cli/src/flaky.ts`・`cli/src/commands/flaky.ts`。t-q49q）。
  - 揺れ: 同じ commit で、`failure`・`timed_out` だった job が、すぐ次の試みで `success` になり、通ったまま終わった物（試みが 3 つ以上なら、隣り合う試みをみな見る）。PR は同じ回（run id）の試みだけを比べ、main は workflow_dispatch の流し直し（いちばん新しい落ちた回と、通った回）も比べる。結びが `cancelled` の job は、時間の上限で切れた物だけを `timed_out` と同じに数える（AI-91。annotation を読めなければ「探せなかった」とする）。ほかの `cancelled`・`startup_failure`・`action_required` と、2 度続けて落ちた job（回をまたいでも）は数えない。workflow は id で束ねる。
  - 件は `source: "watch"`・tag「たまに落ちる試験」で、印 `flaky`（`where`・`repo`・`workflow`・`jobs`・`sha`・`runIds`）を持つ。同じ印の件、または落ちた回の URL（`/actions/runs/<id>`）を文に含む件（メンバーが手で書いた件）が在れば書かない。【incident】の本文に「この job で N 件目（前: #… 振った AI-…）」を載せる。
  - 見張り（`roster watch pr`・`main`・`tag`・`roster ship`）は、runner が付かずに取り消された job を流し直した時にも、回ごとに 1 件書く（印の `where` は `ci`・`jobs` は取り消された job・`runIds` はその回。本文に「外の障害」。AI-79。見分け方は [運用](/operations/#ci-と-github-の見張りroster-watch)）。同じ回の 2 度目の流し直しは、同じ印なので書かない。揺れの探しは runner が付かない取り消しを数えないので、流し直して通った回を 2 度書かない。action の取り落とし（「Set up job」で action を取れずに落ちた job。AI-124）を流し直した時も同じく 1 件書く（本文に「action の取り落とし」と落ちた回の URL）。揺れの探しは `failure` を数えるが、本文の回の URL で同じ件と見るので、2 度書かない。
  - `roster push` も、push した時に、同じ repo・同じ sha の前の落ちた記録（`pushes.jsonl`）と比べ、落ちた確かめが今は通っていれば同じように書く（印の `where` は `push`。`cli/src/commands/flaky.ts` の `findPushFlaky`）。確かめごとに、その確かめが落ちた、いちばん新しい記録と比べる（間の push-failed・refused は飛ばす）。数えるのは、roster が止めた時間切れか、log に試験の落ちの行（`FAIL`）がある確かめだけ。終了コード 127・依存（node_modules）が無かった回・git に入っていない試験の file の並びが前と違う時・同じ sha で 2 度続けて落ちた確かめは数えない（作業の木や依存が違えば、commit が同じでも落ちうるため）。前の落ちが無い push でも、送れていない命令の件は送り直す。
  - 送る時は、送る前の未読の検査を通さない（裏の見張りでは、止まった時の印が関わらない所で渡り、送り直しで台帳に 2 件目ができるため）。送れなければ件に `unsent: true` を書き、次に揺れを探す命令が（揺れが見つからなくても）自分の project の `unsent` の件をみな送り直して印を消す。キューに届くかは、メンバーの状態を替えない形で見る（裏の見張りは待っていないため）。探す手が落ちても（GitHub を読めない・台帳に書けない など）、「たまに落ちる試験を探せなかった」の 1 行だけを出し、見張りの終了コードと `report merged` の送った行は変えない。
- 見直す（`roster incident review`）・tag を足す（`roster incident tag`）・扱いを決める（`roster incident assign`・`roster incident drop`・`roster incident close`）のは、TPM メンバーと Auditor（役割 `auditor`）。ほかのメンバーの居場所からは止まる。扱いを決めると、件に誰が決めたか（`decidedBy`。課題の Key と役割）が残る。
- **種類のある件（出来事）を「調べない」「済み」にできるのは Auditor だけ**（`roster incident drop`・`roster incident close`。TPM メンバーの誤りの件を、TPM メンバーが自分で決めないため。tag で分けると、付けなければすり抜けるので、役割で分ける）。種類の無い件（「残り」と「CEO の手」）は TPM メンバーも決められる。名指した件に出来事が 1 つでも混じっていれば、どれも書き替えない。tag を足す・振り先を結ぶのは、TPM メンバーもできる。
- `roster incident follow` は、追いかけの一覧を出す（読むだけ。TPM メンバーと Auditor）。振ったまま（振った件と、振り先が名簿に居るか・最後に返した【done】【end】【merged】）、済みの後の再発（tag ごとに、いちばん新しい済みの後に起きた件）、古い残り（未決の「残り」と「CEO の手」を古い順に）、TPM メンバーの決め（TPM メンバーが調べない・済みにした件。`--since <日付>` で、前の監査より後に絞る）。`--json` もある。
- `roster incident timeline <番号|Key>` が、時系列のページ（種類は `timeline`）を置く（`cli/src/commands/timeline.ts`）。番号なら、引き金のメッセージ（`--msg`）の前後 30 分（`--minutes`）の、その Key の記録を拾い、件に URL を結ぶ。引き金の無い件は、出来事がいつかが分からない（件は出来事のしばらく後に書かれる）ので、その Key の初めから、件を書いた 30 分後までを拾う。Key なら、その Key の記録をみな拾う。並べるのは `log.jsonl`（見た時刻の口 `cli/src/seen.ts` の、届いた・見せた時刻を添える）・`tracker.jsonl`・`guard.jsonl`・`gate.jsonl`・`waits.jsonl`・`infra.jsonl`・台帳。あるメッセージが届く前に、相手（向きが逆）が送ったメッセージがあれば「行き違い」の印を付ける。castlist を設定した project では「セッション」の欄を足し、行ごとに、その時刻にその居場所（名簿の Key。TPM 側の行も名簿の tpm・director・`tpm/<班>`）に居たセッションを castlist に聞いて（`ListSessions`。`GET /api/sessions?label=tpm.org:<組織の状態の folder の名>&label=tpm.key:<Key>&activeFrom=<時刻>&activeTo=<時刻>`。組織の中の班をまたいで引く。t-wr54）、時系列の画面のパネルへの link で出す。castlist が止まっていれば欄に「castlist に聞けない」と書き、ページは置く。移しで件の project の状態の folder を退けた件は、時系列を作らず「記録は退けた」と出す（`roster incident follow` の振り先も同じ。t-wr54）。
- 原因の調べは、Auditor がする（上の「Auditor」。CEO が `Audit` の居場所で `/audit` を呼ぶ）。Auditor は監査のページ（まとめは種類 `audit`、勧告ごとの詳細は `finding`）を置き、`roster report audit` で報告する。CEO が「する」とした改善は、TPM メンバーが課題にして振り、`roster incident assign` で件に振り先を結ぶ。入ったと確かめて `roster incident close` で済みにするのは、次の監査の Auditor。
- 【incident】は課題管理に記録を書かない。台帳の中身と時系列のページは、roster を動かす環境の外に写さない。

## guard

guard は、メンバーが打つ命令の文字列を、実行の前に調べて、通すか止めるかを決める見張り（`roster guard`）。`roster start` と `roster assign` が起こす claude に付ける hook（PreToolUse）が呼ぶ。見るのは shell の命令を動かすツール（Bash と Monitor）と、読むだけのメンバー（Auditor・Staff Engineer メンバー）では file を書き替えるツール（Edit・Write・NotebookEdit）。hook の拒否は `bypassPermissions` でも効く。CEO の terminal には hook が無いので、何も止めない。

止めたら、訳と代わりの手を 1 つの文で返し（標準エラーに `roster guard: …` の 1 行。終了コード 2）、状態の folder の `guard.jsonl` に残す。命令を動かさずに文字列だけを調べるので、防げるのは「うっかり」まで（下の「[文字列の調べ方](#文字列の調べ方)」）。

<figure data-archify="guard-flow"></figure>

図: メンバーが命令を打つと（読むだけのメンバーでは Edit・Write などで file を書き替える時も）、実行の前に hook が `roster guard` を呼ぶ。guard は命令の文字列を調べて、どの守りにも当たらなければ何も出さずに通し、当たれば訳と代わりの手を返して止め、`guard.jsonl` に残す。止められたメンバーは、訳を読んで代わりの手を打つ。

### 止める物

「メンバー」は役割の有るメンバー（その subagent も）、「TPM」は TPM メンバー（役割の無い session）。止まる形・通す形・すり抜ける形の細かい所は、下の「[守りごとの細目](#守りごとの細目)」。

| 何を止めるか | 例 | 誰に効くか | 代わりの手 |
|---|---|---|---|
| 手続きを踏まずに共有の環境に触る命令 | 設定の `infra` の `match` に当たる命令（共有の container を止める・消す） | 環境の手続きで決まる。「TPM に相談」「CEO の承認」は DevOps Engineer メンバーだけ通し、「CEO だけ」は誰も通さない | メンバーは `roster ask devops`。DevOps Engineer メンバーは、「CEO の承認」の環境を確認のページと `roster ask ceo` で取る（承認は TPM メンバーが `roster infra approve` で書く）。「CEO だけ」の環境は、打ってほしい 1 行を確認のページに書いて `roster ask ceo` |
| 連携と課題管理の道具の直打ち | `hc run`・`hc label`・`herdr-app do`・`acli` の記録と状態・`gh issue comment` | メンバー・TPM | `roster` の命令（`roster ask`・`roster report`・`roster wait` など。止めた文が挙げる） |
| 置き場のページと file を消す命令 | 置き場への `curl -X DELETE`・`artifact-shelf` の消す命令 | メンバー | `roster ask tpm` で、消す URL と訳を送って頼む |
| 読むだけのメンバーが repo・設定・記録を変えること | `git commit`・`gh pr comment`・project の folder への Edit | Staff Engineer メンバー・Auditor | レビューの指摘・監査の勧告に書く |
| 素の `git push` | `git push origin <branch>` | メンバー | `roster push`（branch を消す push は通す） |
| ローカルの課題の字を、出してよい owner でない repo・gist へ出す命令（local-issues が応えない時は、外へ出る命令をみな） | 本文に `local-12` を書いた `gh pr create --body-file b.md`・`git commit -F m.txt`・`gh gist create`・TPM の、出してよい owner でない repo への素の `git push` | メンバー・TPM | 字を除いて打ち直す。TPM は `roster push` |
| ローカルの課題の字を、MCP の道具・cloud へ送る道具に渡すこと（local-issues が応えない時は、確かめた道具のほかをみな） | `local-12` を書いた Chrome の操作（`mcp__claude-in-chrome__computer`）・Gmail の送り・`SendMessage`・cloud で起こす `Agent` | メンバー・TPM（その subagent も） | 字を除いて打ち直す |
| local-issues の口へ直に書く命令 | `curl -X POST http://127.0.0.1:8811/issues/local-1/raise` | メンバー・TPM | `roster task` の命令 |
| AI の CLI を shell から起こす命令 | `claude -p …`・`codex exec …`・`npx @anthropic-ai/claude-code …` | メンバー・TPM（その subagent も） | 手を分けるなら subagent（`Agent` の道具）。メンバーを足すなら TPM の `roster assign` |
| 出してよい owner の一覧を変える命令 | `roster task allow-owners x`・`container exec local-issues.box /local-issues-server allowed-owners set x` | メンバー・TPM・DevOps | CEO が自分の terminal で `roster task allow-owners` を打つ（見るだけなら `roster task owners`） |
| merge の直打ちと、TPM の既定の branch への push | `gh pr merge`・TPM の、送る branch を書かない `git push` | メンバー・TPM | `roster pr merge`・`roster ship`。TPM は `git push origin <branch>` と書く |
| CEO が打つ命令 | `roster audit start`・`roster setup`・`roster task allow-owners` | メンバー・TPM | 打たない（見るだけなら `roster setup --check`・`roster task owners`） |
| ローカルの課題を上げる・下げる命令 | `--ceo` の無い `roster task raise`・`roster task lower`・前で `CLAUDECODE`・`ROSTER_KEY` を替える形 | メンバー・TPM | CEO がそう言った時だけ、その言葉を `--ceo "<言葉>"` で写して打つ（[ローカルの課題](/local-issues/)） |
| pattern で選んで process に合図を送る命令 | `pkill`・`killall`・`kill $(pgrep …)` | メンバー・TPM | `pgrep -fl '<型>'` で pid を見て `kill <pid>` |
| Chrome の直起こし | Chrome のバイナリ・`open -a "Google Chrome"` | メンバー・TPM | `roster chrome`（止めた文が、そのまま打てる 1 行を挙げる） |
| 役割と Key を替える命令・判定の守りを外す命令 | `ROSTER_ROLE=… roster …`・`roster review allow` | メンバー | 替えずに打つ。判定を受けない時は `roster ask tpm --review <番号>` |
| 利用者の秘密の file の名を命令の文字列に含む命令 | 設定の `mcp` 欄の `protect` の file の名 | DevOps Engineer メンバーのほか（TPM も） | 許された MCP のツールで使う（TPM メンバーが `roster assign --mcp` で許す） |
| subagent の送る命令 | subagent が打つ `roster ask`・`roster report` | subagent | 送る中身を、呼んだメンバーに返す |
| agent type ごとの守り | `figure-fixer` の subagent が打つ、`roster figure` のほかの命令 | その agent type の subagent | 止めた文のとおり、呼んだメンバーに返す（agent type ごとに通す命令は[開発](/development/#archify図を描く道具とのつなぎ)） |
| castlist に送れない時の命令 | session の初めの命令・model か effort が替わった後の命令（送れないと登録されないので、次の命令もまた止まる） | castlist を設定した project の全員 | 混んでいる（503）なら、少し待って打ち直す。応えないなら、止めた文の 1 行を返答に書く |
| guard が命令を見られない時の命令 | 設定の file が壊れた（どの命令も止まる） | 全員 | 訳を返答に書いて手を止める（`roster ask` も通らない） |

`ROSTER_RAW=1` を命令の文字列に書くと外れるのは、道具の直打ちと、ページと file を消す命令だけ（roster 自身の開発と試しのため。文字列のどこに書いても効く）。ほかの守りは外れない。

### 止まったら

<figure data-archify="guard-stopped"></figure>

図: 止められたら、まず出た訳を読み、何に当たったかを見る。道具の替えなら訳が挙げる代わりの手を打ち、手続きや権限なら `roster ask` で頼み、命令でない文字列に当たっただけなら文字列を file に移す。どの命令も止まる時は、訳を返答に書いて手を止める。書き替えて通すことはしない。

1. 出た文（`roster guard: …`）を読む。何に当たったかと、代わりの手が書いてある。
2. 道具の替えなら、文が挙げる代わりの手を打つ（`roster` の命令・`roster push`・`roster pr merge`・`roster chrome` の 1 行・`kill <pid>`）。
3. 手続きか権限で止まったら、頼む。共有の環境は `roster ask devops`、ページと file を消すことと、レビューの判定を受けない時は `roster ask tpm`、CEO だけの手は、打ってほしい 1 行を確認のページに書いて `roster ask ceo`。
4. 命令でない文字列（`sh -c`・`eval` に渡した文・引用しない here-document の `$(…)` の中・守る file の名など）が当たっただけなら、文字列を file に移して打ち直す（下の「[文字列の調べ方](#文字列の調べ方)」の避け方）。
5. どの命令も止まる時（castlist に送れない・guard が命令を見られない）は、出た文を返答に書いて手を止める。castlist が混んでいる（503）だけなら、少し待って打ち直す。

別の書き方（文字列を割る・包む・変数に入れる・script にする）で通そうとしない（決まりの「共有の環境」）。止めたのが誤りだと思えば、止まった命令と訳を `roster ask tpm` で送る。

### 文字列の調べ方

guard は命令を動かさず、命令の文字列だけを調べる。主な見方は 3 つで、守りごとに違う。

<figure data-archify="guard-text"></figure>

図: 道具の直打ちは、命令を単純な命令に分け、頭の語だけを当てる（引用の中の名は通る）。素の `git push`・`roster setup` などは、単純な命令の語の並びのどこにあっても当てる。共有の環境は、`sh -c`・`eval`・`ssh` に渡す文字列を命令として開いてから（4 重まで）、命令の位置の語に環境の `match` が当たれば止め、here-document の本文・引数・commit の文は見ずに通す。

- **頭の語**（道具の直打ち・ページと file を消す命令・`roster audit start`・`pkill` など）: 命令を `;`・`&&`・`|`・改行などで単純な命令に分け、その頭（実際に打つ道具の命令）だけを見る（`cli/src/shell.ts` の `splitCommands`）。頭の代入（`FOO=1`）・前に付く語（`sudo`・`env`・`if` など）・path は外して見て、`$(…)`・`` `…` ``・`sh -c '…'` の中の命令も見る。引用の中の文字列・here-document の中身・注釈は命令でないので、commit の文や `grep` の型に道具の名が入っても止めない。
- **語の並びのどこでも**（素の `git push`・merge の直打ち・`roster setup`・役割と Key の替え）: 頭だけでなく、単純な命令の語の並びの中を見るので、`cd x && git push`・`env -u X roster setup`・`timeout 60 git push` も止まる。文字列を出す・読むだけの道具（`echo`・`grep` など）の引数と、引用の中（`git commit -m "git push"`）は見ない。
- **命令の位置の語**（共有の環境）: 命令を単純な命令に分けて `match` の語で当てる（[設定](/configuration/) の `infra`）。`$(…)`・backtick の中、`eval` と `sh -c`・`bash -c` などに渡す文字列、`ssh`・`gh codespace ssh` に渡す文字列（`-o RemoteCommand=…` なども）、引用しない here-document の本文の `$(…)` の中も、命令として開いて同じく当てる（4 重まで。それより深い包みは、どの環境にも当たるとみなす）。here-document の本文・命令の引数・commit の文・探す文字列の中は見ない（2026-12-20 t-wdgr。監査 4 の R22 (a)。前は、命令の文字列全体に `match` の文字列が含まれれば止めていた）。だから PR の本文・`git commit -F` の文・`grep` の型・python の here-document に環境の名を書いても止まらない。そのかわり、here-document や pipe で shell に流す形・file に書いて動かす形・python などに包む形は通る（うっかりでなく、わざと包む手は止めきれない）。名を書かずに的を選ぶ命令（`--all`・`-a`・`$(…)`・xargs・変数・glob）は、その動詞を持つ環境にみな当たる（castlist にも当たるので、CEO だけ）。自分の container は、`container ls` で名を見て、名を書いて打つ。container の命令の旗は、書き方をそろえてから当てる（`--name=x`・`--volume=x`・`-v=x`・`-vx`・`--mount …,source=x` は、`--name x`・`-v x` の項目に当たる。container の語の無い包みの script の旗には当てない）。`--name`・`-v` の値を変数・`$(…)` で渡すと、名か volume を宣言した環境にみな当たる（同じ行の代入と環境変数は読まない）。名と volume も変数にせず、そのまま書いて打つ。

命令の文字列全体を見る守りもある（3 つの見方の外）。設定の `mcp` 欄で守る file（利用者の秘密など）は、その名が命令の文字列のどこかに含まれれば止める（引用の中・here-document の中身も）。`gh api graphql` は、命令の文字列に merge の mutation の名（`mergePullRequest` など）があれば止める。`ROSTER_RAW=1` も、命令の文字列のどこに書いても効く。外へ出す字の当て（下の「ローカルの課題の字を外へ出す命令」）も、命令の文字列の全部（here-document の本文・引用の中も）と、`--body-file` などで名指した file の中身を見る。

**命令でない文字列で止まった時の避け方**（共有の環境の名が、命令として読まれる所に入った時）:

- 文書の本文は、Edit・Write のツールで書く（`sed`・`awk` の型は見ないが、`sh -c` や `eval` に渡す文字列は命令として読む）。
- here-document の本文に `$(…)` や `` `…` `` を入れるなら、印を引用する（`<<'EOF'`）か、`\$(` と書く。引用しない印では、中の置き換えが動くので、命令として読む。
- `sh -c`・`bash -c`・`eval`・`ssh` に渡す文字列に環境の名を書かない（`bash -c "echo …"` の中も命令として開く）。
- commit の文（`git commit -m`）と PR の本文（`gh pr create --body`）は、置き換えの外なら止まらない。

guard は文字列だけを調べるので、防げるのは「うっかり」まで。script に包んだ命令や別名、shell の redirect での書き込みはすり抜ける。ほかの人と共有の環境を確実に守るには、メンバーに渡す権限を読むだけにする。

### 守りごとの細目

上の表の行ごとの、止まる形・通す形・すり抜ける形。

- **共有の環境に触る命令**: 設定の `infra` の `match` に当たる命令を、環境の手続きで見る（[設定](/configuration/)）。「CEO だけ」はどのメンバーも通らない（CEO が自分の terminal で直に打つ）。「TPM に相談」と「CEO の承認」は DevOps Engineer メンバーだけが通り、「CEO の承認」は `roster infra approve` で書いた承認の期限の中だけ通る。環境 `builder` を宣言した設定では、名の無い命令でも、builder を作り直す旗（`-c`・`--cpus`・`-m`・`--memory`・`--ssh`・`--dns`・`--dns-domain`・`--dns-option`・`--dns-search`・`--debug`。`--memory=8g`・`-qm`・`-m4g` の形と `container --debug build` も）か、頭の代入の環境変数（`NO_COLOR=`・`BUILDKIT_COLORS=`。`env` の後ろも）を付けた `container build` を、builder の手続きで見る（`cli/src/guard-builder.ts`。2026-12-25 t-tcje。[手元の builder](/operations/#手元の-builderbuildkit)）。値は見ない（同じ値なら作り直さないが、旗を外した build と同じ働きなので、外して打つ）。命令の開き方と前置きの読み方は上の環境の当て方と同じで、`roster infra run <環境> --` の後ろも読む。ssh の先で打つ build は宛先の builder を使うので見ない。すり抜ける物: export した環境変数・外の命令に付けた代入（`NO_COLOR=1 sh -c '…'`）・script・npm の script・container-compose の中の build。
- **道具の直打ち**: herdr の `hc`（同じ program の別の名 `herdr-core` も）のうち読むだけでない命令（`run`・`kill`・`rm`・`send`・`keys`・`label`・`exec`・`file`・`server stop` など。通すのは `ls`・`get`・`read`・`wait`・`events`・`templates`・`schema`・`server status` と、旗だけの `hc --help`。命令ごとの help は `hc help <命令>`）と `herdr-app do`、`acli` の記録と状態、（課題管理が GitHub の Issue の project では）`gh issue comment`・`gh issue close`。`roster` を通さないと記録と状態が抜けるため。課題を読む命令（`acli jira workitem view` など）は止めない。`ROSTER_RAW=1` を命令の文字列のどこかに書くと通す（roster 自身の開発と試しのため）。
- **メンバーが置き場のページと file を消す命令**: 消す要求を直に送る `curl` と、置き場の CLI（`artifact-shelf` と `message-records`）の消す命令。消してよいのは TPM メンバーだけ。`ROSTER_RAW=1` を命令の文字列のどこかに書くと通す。
- **読むだけのメンバーが repo・設定・記録を変えること**: Auditor（役割 `auditor`）と Staff Engineer メンバー（役割 `staff-engineer`）は見て勧めるだけで、直さない。この 2 人だけ、hook を file を書き替えるツール（Edit・Write・NotebookEdit）にも付け、project の folder・状態の folder・ページの控えの folder・台帳とほかの project の状態の folder（状態の folder の親）の下への書き込みを止める（書く先を読めない呼び出しも止める）。shell では、`git` の変える命令（`commit`・`push`・`pull`・`checkout`・`stash` など。`git -C <folder> …` の形も）と、`gh` の変える命令（`pr create`・`pr merge`・`pr review`・`pr comment`・`pr checkout` と別名の `co`・`pr update-branch`・`pr revert`・`issue develop`・`repo set-default`・`release`・書き込みの `api` など。`gh pr -R <repo> checkout …` のように小命令の前に置いた `-R`・`--repo` は除いて見る。出すだけの `repo set-default --view`・`issue develop --list` は通す。すり抜ける物: 利用者が `gh alias set` で足した別名）を止める。読む命令（`git log`・`git diff`・`git fetch`・`gh pr view`）は通す。`ROSTER_RAW=1` は効かない。Staff Engineer メンバーでは、通した命令をさらに通す側の表（`cli/src/review-guard.ts`。字を動かさない道具・読むだけの `gh`・`roster`。素の `git`・path で書いた命令・頭の代入・前置きの語・`<(…)`・置き換えのある here-document は表に無い）に照らし、表に無い形を `review-guard.jsonl` に残す。今は止めない（t-n4j9 の段 1a。記録を見て表を直してから止める。subagent が手元で試験と build を流すのを止めるため。監査 audit-2 の R14）。
- **メンバーの素の `git push`**（2026-11-28 t-fcp8。監査 audit-2 の R15）: push は `roster push`（[運用](/operations/#push-の前の確かめroster-push)）で打つ。`roster push` は repo に宣言した確かめをみな流し、みな通った時だけ push する（確かめと `git commit`・`git push` を 1 行に続け、確かめが落ちたまま push した件が 2 日で 4 件あった。台帳 #217・#241・#327・#383）。頭だけでなく、単純な命令の語の並びの中の `git`（path を外した名）から、git の前に置く旗（値を取る物は値も）を飛ばした先が `push` の物を見るので、`cd x && git push`・`git -C x push`・`env -u X git push`・`nice -n 5 git push`・`timeout 60 git push`・`find … -exec git push`・`sh -c '…'`・`eval`・`$(…)` の中も止まる。名が変数か置き換えの命令（`$G push`・`"$(which git)" push`）の後ろの `push`、その場で作る別名（`git -c alias.p=push p`）と、別名を書く `git config alias.… push` も止める。文字列を出す・読むだけの道具（`echo`・`grep` など）の引数と、引用の中（`git commit -m "git push"`）は見ない。通すのは、branch を消すだけの形（`git push <remote> --delete <名>…`・`-d`・`git push <remote> :<名>…`。出力の量だけを替える `-q`・`--quiet`・`-v`・`--verbose` は並べてよい。ほかの語が 1 つでもあれば止める。消す名が `main`・`master`・`HEAD`・tag の形（`v1.2.3`・`1.2.3` の版の形・`refs/tags/`）でも止める。remote に書く `git send-pack`・`git subtree push` も止める）と、役割の無い session（CEO の terminal と TPM メンバー。TPM メンバーは repo を触らない。ただし TPM メンバーの、既定の branch を的にする push は下の「merge の直打ち」で止める）。`ROSTER_RAW=1` は効かない。すり抜ける物: script の中の `git push`・shell に pipe で渡す文字列（`echo git push | sh`）・shell の別名と関数・前から git の設定に在る別名（後から見つける手は、PR の head の sha が `pushes.jsonl` に無いかを数えること）。
- **ローカルの課題の字を外へ出す命令**（2026-12-26 AI-119 の段 5。`cli/src/outbound.ts`）: ローカルの課題（[local-issues](https://uraitakahito.github.io/local-issues/)。CEO と AI だけが使う手元の課題の置き場）の番号（`local-12`。大文字・小文字を問わない）と 8 字以上の題を、会社の GitHub の repo と gist へ写さないための、うっかり止め（2026-12-27 の brief-41 から、当てる的は「出してよい owner の一覧」に無い repo。前は「会社の owner の一覧」に在る repo だった）。当てる中身（課題の番号と題・出してよい owner の一覧）は local-issues の `CheckOutbound` が持ち、guard は「どの命令が・どの repo へ・どの字を出すか」を読んで送る（roster は題を持たない）。
  - 見る命令: 字を外へ出す `gh` の命令（`pr create|comment|edit|review|close|merge`・`issue create|comment|edit|close`・`release create|edit`・`repo create|edit`・`gist create|edit`）・`gh api` の書き込み（`GET` でない物）・`git commit`。語の並びの中の `gh`・`git` を読むので、`timeout 60 gh …` のように包んだ形も見る。送る字は、命令の文字列の全部（here-document の本文・引用した引数も）と、名指した file の中身（`--body-file`・`-F`・`--notes-file`・`gh api` の `-F <欄>=@<file>`・`--field=…`・`--input`・`git commit -F`・`--file`・`-aF`・gist の file。本文を標準入力から読む `-F -` などの時は、同じ命令の `< <file>` と前の `cat <file> |` の file）。名指した file を命令の前に読めない（同じ命令の中で作る・写す file）時は、的が当てる物（出してよい owner の repo でない・gist）なら止める。
  - 的: `-R`・`--repo`、`gh api` の path の `repos/<owner>/<repo>/…`（頭の `https://api.github.com/` も除いて読む）、無ければ命令を動かす folder（前の `cd` と `git -C`。前の旗の値も飛ばして読む）の origin。gist（`gh gist`・`gh api gists`）は owner に依らず外へ出るので、いつも当てる。的を字で読めない `gh api graphql` も、いつも当てる。的が出してよい owner の repo なら、local-issues は当てずに通す（一覧が空なら、どの repo も当てる）。
  - 役割の無い session（TPM メンバー）の素の `git push` も、的が出してよい owner の repo でなければ止める（手元の path・`file://` の remote は網へ出ないので当てない。ほかの host は、GitHub Enterprise（`*.ghe.com`・自前の host）かを字で見分けられないので、みな当てる。local-issues が応えない時は止める。`roster push` で打つ。役割の有るメンバーの素の push は、上の素の `git push` の守りが先に止める）。的は、始めの旗でない語が URL（`https://…`・`git@host:…`）ならその repo、remote の名ならその remote の URL、無ければ branch の upstream の remote（無ければ origin）。refspec（`HEAD:refs/heads/x`）は的と読まない。`roster push` は、push する branch の名と、commit の文と、差分の足した行（origin のどの branch にも無い commit の物）を同じく当て（字を読めない時は、出してよい owner の repo でなければ止める）、`--tag` は tag の名と注釈の文を当てる（[運用](/operations/#push-の前の確かめroster-push)）。
  - 長い字（1 MiB を越える物）は、重ねて切ってみな送る（local-issues が受けるのは 1 回 4 MiB まで）。どれかの切れが当たれば止め、後ろの切れが応えなくても前の当たりは捨てない。
  - local-issues が応えない時（時間切れ・400・5xx も）: 外へ出る命令を、的に依らずみな止める（出してよい owner の repo へも。CEO の決め「エラーメッセージ等で原因は表示されて欲しいですが、JiraやGitHubの機能は利用できなくなって問題ないです。」）。止める訳に「local-issues（127.0.0.1:8811）が応えないので止めた」と直し方（`roster ask tpm`。DevOps Engineer メンバーが local-issues の本の「止める・起こし直す」で `local-issues.box` を起こす。local-issues の不具合で落ちた時は、直しの PR も止まるので、まず前の版の image で起こし直す）を出す。`git commit`（手元に書くだけ。外へ出るのは push の時で、その時に `roster push` が当てる）と、読むだけの命令は止めない。roster は一覧の控えを持たない（前の会社の owner の控え `company-owners.json` は読まなくなった。file は消さずに残る）。
  - 外へ出す命令が無ければ、網に出ない。CEO の terminal には hook が無いので止まらない。`ROSTER_RAW=1` は効かない。すり抜ける物: 言い替えて写した物・8 字より短い題・script の中の命令・browser や `curl` で GitHub に直に書く物・CEO が自分で起こす Claude Code（下の「止められない物」）。
  - **道具の入力**（2026-12-27 AI-119 の段 8・t-24xf。`cli/src/outbound-tools.ts`）: shell の命令でない道具も、入力の字（入れ子の JSON の文字列をみな）を `CheckOutbound` に照らす。書く先を字で読めないので、gist と同じく、出してよい owner の一覧に依らずいつも当てる。見る道具は、MCP の道具（`mcp__<server>__<道具>`）と、字を外へ送る道具（`SendMessage`・`RemoteTrigger`・`SendToProject`・`SendToProjectContext`、`isolation` が `remote` の `Agent`、script（`script` の字か、`scriptPath` の file の中身。読めなければ当てる）に `isolation: 'remote'` の在る `Workflow`、保存した名（`name`）か前の回の続き（`resumeFromRunId`）で起こす `Workflow`（中身を読めないのでいつも））。通すのは、GitHub に届かないと確かめた道具（道具の名で並べる。server まるごとでは通さない。CEO の決め「確かめた道具は名で通す」）と、設定の `mcp` 欄で宣言した server（127.0.0.1・localhost だけ）の道具: Atlassian Rovo の Jira・Confluence を名で読み書きする道具と読むだけの道具（`executeWrite`・`executeDestructive` は当てる。discover で見つけた操作を名で呼び、Rovo は GitHub などの外の道具もつなぐ）・Claude Docs・claude-artifacts・easel。当てるのは、Gmail（GitHub の通知のメールへの返信で Issue・PR にコメントを付けられる）・Google Calendar・Google Drive・claude-in-chrome と、一覧に無い道具（後で足された物も）。local-issues が応えない時は、当てる道具を止める（Google の道具も止まる。CEO の決め「JiraやGitHubの機能は利用できなくなって問題ないです」）。remote でない `Agent` の prompt は当てない（subagent も同じ hook の下で動き、外へ出す時に当たる）。同じ訳で、`SendMessage` も、宛先が手元のサブエージェントと確かに分かる時だけ当てない（2026-12-30 t-ga44）: 宛先が id で、この session の写しの folder に `subagents/agent-<id>.jsonl` が読める file で在る時（同じ名の folder・読めない file は手元と見ない）と、自分がサブエージェントで宛先が `main` の時。名・`[ref]` 付きの宛先・読めない時は当てる（名は相手の session が自分で付ける札で、同じ名の別の session・cloud の session に解かれうる）。だから手元のサブエージェントの続きは id で送る。
  - **課題管理の記録**（t-24xf。`cli/src/commands/messages.ts` の `record`）: 課題管理が GitHub の Issue の project で、roster の命令（`roster report`・`roster ask ceo`・`roster answer` など）が Issue へ記録を書く時は、書く前に記録の字を、Issue の repo（`gh` を打つ folder の origin）を的にして当てる（roster の中の `gh` は guard を通らないため）。roster の打つ `gh issue`（記録の `comment`・読む `view`・閉じる `close`）は、みな同じ repo を `-R` で名指す（`gh` が `GH_REPO`・`gh repo set-default`・upstream の remote で別の repo を選んで、当てた的と書く先・閉じる先が別にならないように）。origin を読めなければ打たない。当たる・local-issues が応えない時は、記録を書かず、メッセージも送らずに止まる。Jira の記録は当てない（書く先が Atlassian の site に決まる）。
  - **止められない物**: CEO が自分で起こす Claude Code には守りが無い（roster の hook は、`roster start`・`roster assign` が起こす claude にだけ付く。CEO の決め「入れない」。CEO の設定・managed settings に hook を置くかは、CEO が要ると言った時に別の課題にする）。ほかに、言い替えて写した物・8 字より短い題・script や node の中から外へ送る物。
  - 出してよい owner の一覧は local-issues の DB に在り、初めの値は DevOps Engineer メンバーが local-issues を起こす時の `LOCAL_ISSUES_ALLOWED_OWNERS`（一覧の行が無い時だけ入る）。後で変えるのは、CEO が自分の terminal で打つ `roster task allow-owners <名…>` だけ（置き換える。中で `container exec local-issues.box /local-issues-server allowed-owners set <名…>` を打つ。local-issues の host の口には書く操作が無く、書くのは container の中だけの unix socket）。守りを外す向きの変えを CEO の手に限るため、session からの `roster task allow-owners`（前の名 `set-owners` も。`roster` と `task` の間の旗も飛ばす）と、`local-issues.box` を的にする `container exec`・`docker exec`・`podman exec`（命令の中身に依らず。中の形を数え上げると image が替わった時に穴になる。DevOps の手続きに中で動かす手は要らず、見るのは `container logs`・`inspect`・`/healthz`）と、`local-issues-server allowed-owners` を含む命令（途中の `sh -c`・`bash -lc` などの中も）を、役割に依らず（DevOps Engineer メンバーも）guard が止める（`cli/src/guard.ts` の `setsAllowedOwners`。当てるのは実行される語だけで、字を出す・読むだけの道具の引数と引用の中は見ない）。一覧を見るのは `roster task owners`（誰でも。名は秘密でない）。`roster task` の命令は、一覧が空の時と、CEO の `allow-owners` でない道で変わった時（local-issues の「最後に変えた時刻」が CEO の書けた時刻と合わない socket の変えと、CEO が一度書いた後に現れた初めの値の行。初めの値は行が無い時だけ入るので、DB が作り直された時）に 1 行を出す。CEO の書けた時刻は、組織の状態の folder の親（台帳と同じく、組織に依らない所）の `allowed-owners-ceo.json`（600。名は持たない）に残す。session からも書けるので、守りではなく確かめの印。`allow-owners` の `container exec` が落ちた・答えを読めない時は、server が書く操作を commit まで走らせるので、一覧を読み直し、打った名になっていれば書けたとして時刻を残す。
- **local-issues の口へ直に書く命令**（2026-12-26 AI-119 の段 5。`cli/src/guard.ts` の `writesLocalIssues`）: local-issues の口（`127.0.0.1:8811`・`localhost:8811`・`local-issues.box`）には認証が無い。session から GET でない要求を直に送る命令（`curl` の GET・HEAD でない `-X`・`--request` と、本文を送る `-d`・`--data…`・`--json`・`-F`・`--form`・`-T`。`wget` の GET でない `--method` と `--post-…`・`--body-…`。`http`・`xh` の `POST`・`PUT`・`PATCH`・`DELETE` と本文の欄）を、役割に依らず（TPM メンバーも）止める。課題を上げる・下げるのは CEO の手なので、書くのは `roster task` の命令だけにする（出してよい owner の一覧は、host の口に書く操作が無い）。読む `curl`（GET・`/api/backup` の控え）は通す。`ROSTER_RAW=1` は効かない。すり抜ける物: script・node の中から送る要求・口の番号を替えた URL。
- **Auditor を起こす命令**: `roster audit start` を、TPM メンバーとメンバーがツールとして打つこと（Auditor を起こすのは CEO。`ROSTER_RAW=1` は効かない）。
- **新しい環境の準備の命令**（t-85wv）: `roster setup` を、どのメンバーからも打つこと（`sudo` の手を含むので、打つのは CEO の terminal だけ。[運用](/operations/#新しい環境の準備roster-setup)）。頭だけでなく、単純な命令の語のどの位置でも「roster を動かす語（path を外した名が `roster` か、`…/src/cli.ts`）の直後の `setup`」を見るので、`env -u CLAUDECODE roster setup`・`script -q /dev/null roster setup`・`timeout 60 roster setup`・`xargs roster setup`・`node …/src/cli.ts setup`・`sh -c '…'`・`eval` の中も止まる。名が変数か置き換えの命令（`$R setup`・`"$(command -v roster)" setup`）の後ろの `setup` も、何が動くか読めないので止める。通すのは `roster setup --check`（見るだけ）と、引用の中の文字列（`echo "roster setup"`）と、文字列を出す・読むだけの道具（`echo`・`grep` など）の引数。`ROSTER_RAW=1` は効かない。命令の側も、Claude Code の中（`CLAUDECODE`）・メンバー・標準入力が端末でない時は断る。すり抜ける物: script の中の `roster setup`・shell に pipe で渡す文字列（`echo roster setup | sh`）・shell の別名と関数・python の pty などで包んだ形（作るだけで消さないので、害は止めてある物を起こすまで。その時も一覧と [y/N] が出る）。
- **pattern で process に合図を送る命令**: `pkill`・`killall`（引数に依らず）と、pid を名指さない `kill`（的が無い `pgrep … | xargs kill`・的が `$(…)` の `kill $(pgrep …)`・`kill 0`（自分の process group）・`kill -9 -1`（送れる process みな））。pattern で選ぶと思わぬ process に届くため（macOS の `pkill` は pattern の後ろの旗も 2 つ目の pattern に読み、2026-11-23 の朝（05:33 JST）にメンバーの session ごと 29 個の process を止めた。台帳 #89・#92）。`pgrep -fl '<型>'` で pid と command line を見て、当たった数を確かめてから、その数字を `kill <pid>` に書く。`kill` は、的がみな pid・job（`%1`）・変数（`$pid`・`$!`・`$$`）の時だけ通す（通す形を数える。的が `{}`・負の数（process group）でも止める）。`kill -l` も通す。TPM メンバーにも効き、`ROSTER_RAW=1` は効かない。すり抜ける物: pgrep の出力を変数に入れて渡す形（`pid=$(pgrep -f x -n); kill $pid` は、pkill と同じく後ろの `-n` を pattern に読み、当たった pid をみな送る）、`timeout 5 pkill …` のように前に付く語の表に無い命令の後ろ、前に付く語の旗の値の後ろ（`sudo -u root pkill …`・`nice -n 10 pkill …`・`xargs -n 1 kill`・`xargs -I {} kill {}`。旗の値を命令の名と読む）。誤って止まる物: `command -v pkill`（`which pkill` で代える）、pid の file を読む `kill $(cat x.pid)`（file を読んで数字を書く）。
- **AI の CLI の直起こし**（2026-12-27 AI-119 の段 8・t-24xf。`cli/src/guard-cli.ts`）: メンバー・TPM メンバーの shell（`Bash`・`Monitor`）から Claude Code（`claude`）・Codex CLI（`codex`）を起こす命令を、役割に依らず止める（起こした CLI は roster の hook の外で動き、上の外へ出す字の守りが効かないため）。path つきの形（`~/.local/bin/claude`）・`sh -c`・`eval` の中と、`timeout`・`gtimeout`・`caffeinate`・`nice`・`arch`・`sudo`・`doas`・`env`・`xargs`・`stdbuf`・`nohup`・`exec`・`time`・`builtin` で包んだ形（値を取る旗の値も飛ばす。`nice -n 5 claude`・`sudo -u x claude`）と、package の runner（`npx`・`pnpx`・`bunx`・`pnpm`・`npm`・`yarn`・`bun`）で package の名（`@anthropic-ai/claude-code`・`@openai/codex`。`@版`・`-p`・`--package=` の値も）か bin の名（`exec`・`dlx`・`x` の後ろの `claude`・`codex`。`pnpm`・`yarn`・`bun` は初めの語も。`yarn workspace <名>` の後ろも）で起こす形も見る。runner の値を取る旗（`--filter`・`-C`・`--dir`・`--cwd`・`-w` など）は値を飛ばして読み、shell の命令を取る旗（`-c`・`--call`）の値も同じに当てる。通すのは、読むだけの下の命令（`claude` の `--version`・`-v`・`--help`・`-h`・`mcp list`・`mcp get <名>`、`codex` の `--version`・`-V`・`--help`・`-h`・`help`・`mcp list`・`mcp get <名>`・`login status`）と `command -v`・`-V`。字に `claude`・`codex` を含むだけの命令（`grep`・`cat ~/.claude/…`・commit の文・here-document の本文）と、roster が自分の process の中で claude・codex を起こす命令（`roster assign`・`roster start`・`roster review cli` など）は止めない。`ROSTER_RAW=1` は効かない。手を分けるなら subagent（`Agent` の道具。同じ hook の下で動く）を使う。すり抜ける物: script・node の中から起こす CLI、ほかの包む道具の後ろ。
- **Chrome の直起こし**: Chrome・Chromium の仲間（Google Chrome・Chrome for Testing・Chromium・chrome-headless-shell・Microsoft Edge・Brave Browser など）のバイナリを直に起こす命令を、旗があっても止め、`roster chrome` の 1 行を案内する（[手元で起こす Chrome](/operations/#手元で起こす-chromeroster-chrome)。旗を書き忘れると、Chrome が macOS の keychain を読もうとし、CEO の画面にダイアログが出る。2026-11-28。台帳 #402・#403）。`sh -c`・`eval`・`exec`・`xargs`・`nohup`・`$(…)` の中と、`timeout`・`gtimeout`・`caffeinate`・`nice`・`env`（path つきも）・`arch` で包んだ形（重ねても）も見る。道具が変数の時は、名が `ROSTER_CHROME` か、同じ 1 行の中のその変数への代入の値が Chrome の時だけ止める（`"$R" chrome start` は通す）。代入の値が命令の置き換え（`CH=$(ls -d … Chrome for Testing …)`）なら、置き換えの中の文字列に Chrome の名があれば止める。道具が命令の置き換えだけ（`$(mdfind … chromium) --headless`）の時は、その頭の置き換え（`"$(…)"`・backtick も）の中の文字列に Chrome の名があれば止める（引数の置き換えは見ない）。案内の 1 行は、打ってそのまま通る形にする（`$` を含む語は二重引用、PATH で引く名は `"$(command -v chromium)"`、path の分からない Chrome for Testing は `--bin for-testing`、roster chrome が断る旗は外して訳に添える）。`open` の的が Chrome（`-a`・`-b` とまとめた旗・`.app` の path）の時は、別の訳で止める（CEO のふだんの Chrome で開く形。見せたいページは URL を報告に書く）。通すのは、`--version` だけの起こしと、`command -v`・`-V`。TPM メンバーにも効き、`ROSTER_RAW=1` は効かない（`cli/src/guard-chrome.ts`）。すり抜ける物: script・node の `child_process` の中から起こす Chrome、前の命令で変数に入れた path（同じ 1 行に代入が無い）、ほかの包む道具（`stdbuf`・旗の値を取る `sudo -u <名>` など）の後ろ。
- **merge の直打ち**（2026-11-29 t-pq5v の段 3）: merge は `roster pr merge`（上の表）で打つ（レビューのいちばん新しい判定と、レビューのメンバーが見た commit を確かめてから merge する）。止めるのは、`gh pr merge`（`--auto`・`-R o/r`・`gh --repo o/r pr merge` も）、`gh api` の書き込み（`GET` でない `-X`・`-XPUT`・`--method PUT`・`--method=PUT` か、`-f`・`-F`・`--field`・`--raw-field`・`--input`）のうち `repos/<o>/<r>/pulls/<n>/merge`・`repos/<o>/<r>/merges`・`repos/<o>/<r>/merge-upstream`・既定の branch の ref（`git/refs/heads/main`・`master`。`git/refs` に `ref=refs/heads/main` で作る形も）への物と、Contents API（`repos/<o>/<r>/contents/…`。`branch` の欄が 1 つ以上あり、みな main・master でない branch を名指し（値を file から読む `-F branch=@<file>` も通さない）、`--input` が無い時だけ通す。欄が無ければ GitHub は既定の branch に commit を作り、`--input` の時は本文の `branch` を命令の文字列から読めない。欄を重ねた形は gh も断るが、みなを見る。t-vqhy）への物（endpoint は `https://<host>/` と GHES の `api/v3/` の頭を除いて比べる）、`gh api graphql` で命令の文字列に `mergePullRequest`・`enablePullRequestAutoMerge`・`mergeBranch`・`updateRef`・`updateRefs` がある物、merge（か `updateRef`・`git/refs`）を含む別名を作る `gh alias set` と `gh alias import`。役割の有るメンバーも、役割の無い session（hook が付くのは TPM メンバーだけ）も止め、`ROSTER_RAW=1` は効かない。CEO の terminal には hook が無いので止まらない（急ぎの merge と、壊れた `roster pr merge` や guard を戻す PR の merge はそこで打つ）。通すのは、読む `gh api`（`GET`）と、作業の branch の ref を消す `gh api -X DELETE …/git/refs/heads/<branch>`（素の `git push --delete` と揃える）。役割の無い session（TPM メンバー）では、既定の branch を的にする素の `git push`（`git push origin main`・`+main`・`HEAD:main`・`refs/heads/main`・`--all`・`--mirror`・main を消す push）も止める（main へは PR と `roster pr merge` で入れる。役割の有るメンバーの push は上の素の `git push` の守りが止める）。送る branch を字で書かない push（refspec を書かない `git push`・`git push origin`・先が `HEAD`・`@` の refspec・先が置き換えか変数の refspec（`"$(git branch --show-current)"`・`$BRANCH`））も、今の branch が main かを命令の文字列から読めないので止める（TPM メンバーは repo を変えないので、送る先を `git push origin <branch>` と書けば足りる。tag だけを送る `git push --tags` は通す。t-vqhy）。ほかの branch へ字で名指す push と branch を消す push は通す。すり抜ける物: query を file から渡す GraphQL（`-F query=@q.graphql`）・前から在る別名・script の中。
- **役割の有るメンバーの、判定の守りを外す命令**（2026-11-29 t-pq5v の段 3）: `roster review allow`（役割の無い session だけが打つ）と、`roster` を動かす命令（命令の名か、`env`・`timeout`・`xargs` などの後ろの命令の名が `roster`。script を動かす道具（`node`・`sh`・`bash`・`npx`・`pnpm exec`・`npm exec` など。`npx tsx …`・`pnpm exec node …` のように重ねても）の script が `roster` か `…/src/cli.ts` の形も。表に無い旗の後ろの語は、旗の値か script か読めないので、roster の script なら動かすと読む。`cd …/roster && ROSTER_KEY=… pnpm …`・`node scripts/x.ts` は roster を動かさないので通す。t-vqhy）で `ROSTER_ROLE`・`ROSTER_KEY` を替える形（命令の前の代入・`env ROSTER_ROLE=…`・`env -u`・`env --unset`・`env -i`・同じ 1 行の `export`・`unset`。`xargs`・`timeout`・`nice` などの前置きの後ろの `env` と代入も（`xargs -n 1 env -u ROSTER_ROLE roster …`。t-vqhy）。`sh -c`・`eval` の中も）。roster の命令は役割と Key を環境変数で見分けるので、替えるとそのメンバーの物でない役割と Key で動く（`roster pr merge` の役割の確かめ・Staff Engineer メンバーの `roster review checkout`）。guard は hook の process の役割で見るので、命令の前の `ROSTER_ROLE=` では外れない。役割と Key はメンバーの物を使う。`ROSTER_RAW=1` は効かない。すり抜ける物: `env -S '<命令>'` の中の命令・表に無い前置き（`stdbuf` など）・名を替えて写した script（`cp …/cli.ts /tmp/x.ts`）・shell の関数と別名・script の file に包んだ命令（文字列を調べる柵なので、書き方を選ばないと起きない形は塞がない）。
- **利用者の秘密の file の名を命令の文字列に含む命令**: 設定の `mcp` 欄の `protect` に書いた file（書く利用者の秘密など）の名を、命令の文字列のどこかに含む命令と、その server の `headersHelper` を動かす命令を止める（値が会話に出るため。`cli/src/mcp.ts` の `touchesProtected`）。DevOps Engineer メンバーは秘密を扱うので通す。Read・Edit は、settings の `permissions.deny` が止める。書く口は、TPM メンバーが `roster assign --mcp` で許したメンバーの MCP のツールで使う。すり抜ける物: 名を字で書かない形（間違えて読む・動かすのを止める守り）。
- **メッセージを送る命令の 2 つの守り**（`roster ask`・`roster report`・`roster notify`・`roster answer`・`roster dismiss`・`roster assign`・`roster member`・`roster page put` を打つ時。`cli/src/commands/mail.ts` の `mailGuard`）:
  - **subagent の中からの送る命令**: メンバーが中で起こした subagent が打った送る命令は止める（送る前の検査と、止めた後に本文を渡す hook は、メンバーの物）。subagent は、送る中身をメンバーに返す。
  - **同じ返答の中で渡した物がある時**: 送る命令を書いた返答より後に、hook が渡した物があれば、1 度止める（渡された物を読んでから、同じ命令を打ち直す）。返答の位置は、会話の記録（transcript）の中の、そのツールの呼び出しの行で見る。行が見つからない時は止めず、`mail-guard.jsonl` に残す。**Claude Code 2.1.332 では、guard が動く時（PreToolUse）に、その返答の行がまだ会話の記録に書かれていないので、この守りは働かない**（いつも見送る）。並べた送りは、送る前の検査が時刻で止める（上の「[メッセージを NATS で配る道](#メッセージを-nats-で配る道)」の「hook が渡した直後の送り」）。
- **agent type ごとの守り**: hook の入力の `agent_type` が `figure-fixer`・`ship-reader`・`dependabot-scanner` の subagent は、それぞれ決めた命令の 1 つだけを通す。fork の skill が、メンバーの知らない agent type を指して親の model に落ちた subagent の命令も止める（台帳 #956）。通す命令の並びは[開発](/development/#archify図を描く道具とのつなぎ)。
- **castlist に送れない時**: castlist を設定した project では、Bash・Monitor の命令の前に、session の登録と、model・effort の変わりを castlist に送る。送る物があるのに送れなければ止める（[セッションの台帳](#セッションの台帳castlist)）。混んでいる（503）時は、少し待って打ち直す。応えない時は、止めた文が起こし直しの 1 行を挙げるので、それを返答に書く（CEO が打つ）。
- **guard が命令を見られない時**: 設定の file を読めない時など、guard の中で誤りが出たら、通さずに止める（素通りさせない）。訳は「guard が命令を見られません: …」で、状態の folder が在れば `guard.jsonl` に残す（`cli/src/program.ts` の `guard`）。どの命令も止まるので、訳を返答に書いて手を止める（設定を直すのは CEO か TPM メンバー）。

### guard と一緒に付く hook

`roster start` と `roster assign` は、起こす claude に `--settings` で hook を付ける（`roster start` は、端末で起こす時も `--print` の 1 行そのものを動かすので、同じ引数の字で付く。file を挟まない）。その 1 つが guard を呼ぶ hook で、ほかに次の物を付ける。

guard を呼ぶ hook（PreToolUse）の matcher は、`Bash|Monitor`（読むだけのメンバーは `Edit|Write|NotebookEdit` も）に、MCP の道具（`mcp__.*`）と字を外へ送る道具（`SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext`）を足した物（上の「道具の入力」。2026-12-27 t-24xf）。同じ `--settings` の `permissions.deny` には、CEO の login した Chrome を操る道具（`mcp__claude-in-chrome`。server まるごと）と、cloud の session へ字を送る道具（`RemoteTrigger`・`SendToProject`・`SendToProjectContext`）を、どのメンバーにも TPM メンバーにも書く（`bypassPermissions` でも道具の一覧から消える。設定の `mcp` 欄の `deny` と合わせる）。

同じ `--settings` で、session の始まりと終わりに `roster castlist session-start`・`roster castlist session-end` を呼ぶ hook も付ける（[セッションの台帳](#セッションの台帳castlist)。castlist を設定していなければ何もしない）。

同じ `--settings` で、文脈を圧縮した時だけ（SessionStart の matcher `compact`。matcher の無い項とは別の項）`roster after-compact` を呼ぶ hook も、どのメンバーにも TPM メンバーにも付ける。hook の標準出力は圧縮の後の文脈に入るので、命令は「文脈を圧縮した。続ける前に、次を Read で読み直す」と、役割の `SKILL.md` と `_shared/protocol.md` の path を出し、メンバーなら、名簿から受け持ち（課題の Key・今の依頼書・済んでいない依頼書）・返していないレビューの頼み（`roster review list --key` と同じ行）・開いた PR・引き直しの命令（`git worktree list`・`roster page list --key`）を出す。読むだけで、名乗り・送り・状態の書き込みはしない。開いた PR は、branch の頭（課題の Key の小文字と `/`。repo のメンバーは親の課題の Key も）で GitHub の検索（`gh search prs --author @me --state open -- "head:<頭>/"`）を、5 秒の上限を付けて引き、越えた・読めない時は、その検索の 1 行だけを出す（hook が圧縮の後の続きを待たせないため）。読めない物があっても 0 で終わる。メンバーは、この知らせが来たら、読み直してから続ける（`_shared/protocol.md` の「連絡の仕方」）。

同じ `--settings` で、メッセージを渡す hook（`roster mail claim`・`roster mail release`・`roster mail gate`・`roster mail wait`・`roster mail prompt`）も、どのメンバーにも、その後ろに付ける（[メッセージを NATS で配る道](#メッセージを-nats-で配る道)）。TPM メンバーにだけ、手を止める時に返事の言葉を数える hook（`roster reply-language check`）も付ける: 最後の返事の仮名と漢字が 2 割より少なければ、1 回だけ日本語で書き直させる（コードの枠と `` `…` `` の中・URL と path・`>` で写した原文は数えない。`` `…` `` で囲まない file の名と命令の名は数える。中身は[開発](/development/)）。前の版が付けた `roster returned check` の hook は付けない。

#### Codex CLI のメンバーの hook

名簿の行の `cli` が `codex` のメンバーは、`roster run-role` が claude でなく codex を起こす（AI-82。名簿の行に `cli` を書くのは、メンバーを起こす命令。この版で Codex で起こせるのは、手順書の読み替えを持つ Staff Engineer メンバーだけで、ほかの役割は、起こす命令が起こさずに止まる）。Codex CLI には `--settings` が無いので、hook の束は、起こす前に自分の場所の `.codex/hooks.json` に書く。

| hook | 呼ぶ命令 |
|---|---|
| PreToolUse（matcher `Bash\|apply_patch\|mcp__.*`） | `roster guard --cli codex` |
| SessionStart | `roster castlist session-start --cli codex`・`roster mail claim`・`roster mail wait --cli codex`（裏で動かす。`async`・timeout 86400 秒）。別の項（matcher `compact`）で、文脈を圧縮した時だけ `roster after-compact` |
| SessionEnd | `roster castlist session-end`・`roster mail release`（Codex CLI は終わりの hook を 3 秒で切るので、timeout も 3 秒） |
| PostToolUse（matcher `Bash`） | `roster mail gate` |
| UserPromptSubmit | `roster mail prompt` |
| Stop | `roster castlist codex-limit`（枠（5 時間・1 週）が尽きていないかを見る。timeout 5 秒）・`roster mail claim --keep || true`（名乗りの抜けだけを書き直す。node を起こせない時の exit 2 で止めないように `|| true` を付ける）・`roster mail wait --cli codex`（裏で動かす。`async`・timeout 86400 秒） |

- **ツールの名**: Codex CLI の hook は、shell の命令を `Bash`、file の書き替えを `apply_patch`（入力は patch の字だけで、書く先の path の欄が無い）、MCP のツールを `mcp__<server>__<ツール>` の名で渡す。guard は、shell の命令を Claude Code と同じに調べ、読むだけのメンバー（Staff Engineer メンバー・Auditor）では `apply_patch` と MCP のツールをみな止める。
- **起こす引数**: 利用者の常駐（app-server）につながず（`--no-daemon`）、自分の場所を信頼の画面を出さずに信頼した folder として起こし、置き場の設定の MCP の server を名ごとに外し、囲いは `workspace-write`（書けるのは自分の場所と、roster の命令が書く状態の folder・台帳・ページの控え）、承認は聞かない（`never`）。置き場の設定の `notify`（回の終わりに呼ぶ外の命令）は、空の表で上書きして呼ばせない。roster が codex を呼ぶ引数の頭には、いつも切る機能の旗（`--disable`。常駐を勝手に起こす `daemon_auto_start`・画面やブラウザのツール・ほかの agent など）が付く。`unified_exec_tty` も切る: 動いている命令に字を流すツール（`write_stdin`）は PreToolUse の hook を通らないので、命令の入力を閉じたままにして、guard の見ない字を流せなくする。
- **外せないツール**: Codex CLI の画面（TUI）は、自分の MCP の server（`codex_tui`。会話を並べる・作る・送るツール）をいつも足す。設定では外せないので、読むだけのメンバーでは guard が止める（上の matcher）。書けるメンバーを Codex CLI で起こす前に、扱いを決める。
- **hook が動いた印**: guard の hook は、呼ばれるたびに、状態の folder の `codex-hooks/<会話の id>.jsonc` を書く（会話ごとに 1 度）。名簿の行が `codex` のメンバーの `roster hello` は、打った会話（`$CODEX_THREAD_ID`）の印が在る時だけ名乗る。印が無ければ（hook が付かずに起きた・Claude Code の会話から打った）、guard の無いメンバーが動かないよう、名乗らずに止まる。
- **hook の束の守り**: 束はメンバーの自分の場所に在るが、Codex CLI の囲いが、場所の `.codex` を読むだけにする（0.179.0 で、囲いの中の shell からの書き込み・消し・名の替えが断られるのを確かめた）。読むだけのメンバーでは、`apply_patch` も guard がみな止める。束は起こすたびに書き直す。場所が symbolic link を通る path でも、束を書く先・信頼の上書き・起こす cwd は、link を解いた本当の path に揃える（Codex CLI は本当の path で信頼を引く）。書けるメンバーを Codex CLI で起こす前に、`apply_patch` が囲いの決まりに従うかを確かめる（まだ確かめていない）。
- **利用者の hook・指示**: 置き場（`$CODEX_HOME`）の `hooks.json`・`config.toml` の hook と `AGENTS.md` は、メンバーにも読まれる（外す上書きは使っていない）。メンバーに渡したくない物は置き場に置かない。
- **環境変数**: Claude Code の変数（`CLAUDECODE`・`CLAUDE_CODE_*`）は渡さない。名に KEY・SECRET・TOKEN を含む変数は、メンバーの shell に渡さない（Codex CLI の `shell_environment_policy.ignore_default_excludes=false`。レビューで読む字は外から来て、囲いは通信を許すので、利用者の環境の鍵を命令に見せない）。roster の変数のうち、名が絞りに当たる物（`ROSTER_KEY`・`ROSTER_FOUR_KEYS_URL`）は、絞りの後に入る `set` で渡し直す（`cli/src/codex.ts` の `siftedBack`）。`gh` の認証を環境変数（`GH_TOKEN` など）で渡している環境では、メンバーの `gh` に届かない（keyring の login を使う）。
- **セッションの台帳**: session の鍵は `codex.session:<会話の id>`。始まりの hook の入力の `transcript_path`（会話の記録 rollout の path）を、セッションの控えの `transcript` に書く。rollout は Claude Code の写しと形が違うので、要約（圧縮）の出来事の欄は rollout から読まない。model と effort は、guard が今の turn の初めの行から読む（上の [guard の行](#セッションの台帳castlist)）。
- **トークンの使用量**: 終わりの hook・`roster close`・TPM メンバーの側の片付けが、Claude Code と同じ道（[トークンの使用量](#トークンの使用量)）で castlist へ送る。読むのは rollout の使った量の行（`type` が `token_usage_record`）の `usage`（API リクエスト 1 回の数。積み上げの `turn_token_usage`・`thread_token_usage` は読まない）で、読み手は `cli/src/codex-usage.ts`。応答の id（`response_id`。無ければ `turn_id` と行の `ordinal`）で 1 つにする。`input_tokens` は cache の読み（`cached_input_tokens`）と cache の書き（`cache_write_input_tokens`）を含むので、2 つを引いた残りを入力にし、cache の書きは 5 分の欄に入れる。`output_tokens` は考える分（`reasoning_output_tokens`）を含むので、足さない（どちらも Codex CLI 0.179.0 の source で読んだ）。speed と service tier は `standard`（rollout に Fast・Batch の区分の欄が無いので、額も Standard の値段）、web の回数は 0。額は Claude Code と同じに値段の表で数える（cache の書きは 5 分の欄に入るので、表の 5 分の欄に 30 分の書きの値段を置く。12 時間の書きは rollout から見分けられない）。行の送り手は `codex.session:<会話の id>`。使った量の行の、要る値（時刻・`model`・応答の id・`usage`・`input_tokens`・`cached_input_tokens`・`output_tokens`）が無い・数でない時は、0 として送らず、その行を読めなかった行に数える（`cache_write_input_tokens` だけは、無ければ 0。`readCodexLine`）。subagent の写しと、[リクエストの間隔と cache](#リクエストの間隔と-cacherequest-interval) の行は無い（送り足しの命令も、Codex CLI の会話を見ない）。Codex CLI は終わりの hook を 3 秒で切るので、切れて送れなかった分は、TPM メンバーの側の片付けが送る。
- **記録を読めなかった時の知らせ**: Codex CLI の版が上がって記録の形が替わると、数が黙って抜ける。取り込みは、会話ごとに、使った量の行の数・終わった turn（`event_msg` の `task_complete`）の数・読めなかった行の数（訳ごと）を、使用量の控え（`usage/<会話の id>.jsonc` の `codex`）に、読んだ所と一緒に書く。TPM メンバーの側の片付け（1 時間に 1 度）の終わりに、`cli/src/commands/usage.ts` の `tellCodexMarks` が、Codex CLI のセッションの控えを見て、次の 3 つを台帳に書き（種類は信頼性、tag は `Codexの記録`）、TPM メンバーの画面に 1 行出す: 読めなかった行が在る（訳ごと）・turn が 2 つ以上終わったのに使った量の行が 1 つも無い（行の種類の名が替わった見込み）・guard が model と effort を読めなかった（セッションの控えの `modelUnreadable`）。1 回の片付けで、同じ訳のセッションは 1 件にまとめる（セッションの名を 10 まで並べる）。知らせた印（控えの `codexTold`）は、台帳に書けた後に、取り込みと同じ鍵の中で書くので、書けなかった回は次の回に書き直す。どれも、セッションごと（読めなかった行は、セッションと訳ごと）に 1 度だけ知らせる（読めなかった行がその後に増えても件は足さない。今の数は `roster castlist usage-check` が出す）。仕事の出来事（castlist への写し）は、鍵を外した後に、書けた件をまとめて 1 度送る。台帳に書く手は、castlist への送りが誤りの回でも動く（castlist を設定していない project と、台帳が使えない間は動かない）。
- **枠（5 時間と 1 週）**: Codex CLI は、回ごとに、使った量の上限の残りを rollout に書く（`type` が `event_msg` で `payload.type` が `token_count` の行の `rate_limits`。`primary`・`secondary` のうち `window_minutes` が 300 の方が 5 時間の枠、10080 の方が 1 週の枠で、`used_percent` が使った割合、`resets_at` が戻る時刻）。roster は、rollout の終わりの方（512KB）の最後の枠の行の 2 つの枠を読み、枠ごとに、戻る時刻が今より先の時だけ割合を見る（ほかの長さの枠は見ない）。
  - **起こす前**: Codex を選んだ課題の Staff Engineer メンバーを起こす命令は、置き場のいちばん新しい記録（rollout の在る新しい 3 日ぶんの folder の、書かれた時刻の新しい 5 つまで）の枠を読む。どちらかの枠が 80% 以上なら、その回は Claude Code で起こし、出力に「Codex の 5 時間の枠 83%（14:20 に戻る）のため Claude Code で起こした」（時刻は手元の時刻。1 週の枠なら「Codex の 1 週の枠 85%（12/27 09:00 に戻る）のため…」と日も書く。2 つとも当たれば、戻るのが遅い方を書く）と出す（名指しと設定は替えない。次に起こす時にまた読む）。記録が無い・枠の行が無い時は、Codex のまま起こし、読めなかった事を 1 行で出す。
  - **尽きた時**: 手を止めた時の hook（`roster castlist codex-limit`）が、その会話の rollout（hook の入力の `transcript_path`。無ければ置き場を会話の id で探す）の枠を読み、どちらかが 100% 以上か、最後の turn の終わり（`event_msg` の `task_complete`）の `error.codex_error_info` が `usage_limit_exceeded`（Codex が枠で turn を断った。読むのはこの字だけで、`error.message` は読まない）なら、台帳に 1 件書いて（`source: "watch"`・種類は効率性）TPM メンバーに【incident】で知らせる。文は「<Key> の <役割> の Codex CLI で、5 時間の枠が尽きた: 100%（14:20 に戻る）」（1 週の枠なら「1 週の枠が尽きた: 100%（12/27 09:00 に戻る）」。2 つとも尽きていれば、戻るのが遅い方）。100% の枠が無く断られた時は、戻る時刻が先の枠のうち割合のいちばん高い物（同じなら戻るのが遅い方）を尽きた枠とし、文の終わりに「（Codex CLI が usage_limit_exceeded で turn を断った。割合の記録は 96% のまま）」と添える（断られた時も、記録の割合は 100% に届かないことがある。2026-12-23 は 96%。台帳 #1784）。枠の行が 1 つも読めなければ、断られても書かない（印が作れない）。Staff Engineer メンバーの知らせには、返っていないレビューの頼みの数と番号と起こし直しの手（「。返っていないレビューの頼み: 1 件（#12）。起こし直すなら: roster close AI-12.staff → roster assign AI-12 --role staff-engineer」。無ければ「。返っていないレビューの頼みは無い」）を足す。同じ枠では 1 度だけ（知らせた枠の戻る時刻を、状態の folder の `codex-limit.jsonc` に持ち、その時刻を過ぎるまで書かない。今尽きている枠の戻る時刻が、知らせた時刻より 10 分を超えて遅い時（5 時間の枠を知らせた後に 1 週の枠が尽きた時など）だけは、もう 1 度書く。枠は login ごとなので、会話ごとに分けない）。Stop の hook の標準出力は Codex CLI が読みうるので、この命令は何も出さず、どの時も 0 で終わる。この hook が見るのは、ふつうに終わった turn の後だけ（下の「枠切れで止まった時」）。
  - **枠切れで止まった時**: Codex CLI（0.179.0・0.180.0 の `core/src/session/turn.rs`）は、turn が誤り（`usage_limit_exceeded` も）で終わると、Stop の hook を呼ばずに turn を閉じる。そのため、上の知らせも、次のメッセージを待つ `roster mail wait` も立たず、メンバーは頼みを受け取れないまま止まる（2026-12-24 の t-5f7p で、レビューの頼みが 4 時間半返らなかった。t-a7ub）。roster は、Codex CLI で動く Staff Engineer メンバーを外から見る（`cli/src/commands/codex-stopped.ts`）: 名簿の行の起こし（`launch`）のいちばん新しい会話の rollout の終わりで、最後の turn の終わり（`task_complete`）が `usage_limit_exceeded` で、その後に turn が始まっていない（`task_started` が無い）なら、止まったとみなす。
    - **TPM メンバーの側**: 名乗る時とメンバーへ送る命令の後（送った後に見る）に、渡した頼みが返っていない止まったメンバーを閉じ、返っていない頼みを新しい依頼書で渡して起こし直す（枠が 80% 以上なので、Claude Code で起きる。名乗りは 90 秒まで待つ）。台帳に 1 件書き（`source: "watch"`・種類は効率性・tag は `Codexの枠`）、TPM メンバーの画面に出す。文は「<Key>.staff の staff-engineer の Codex CLI が、usage_limit_exceeded で turn を断られて止まっていた（記録の最後の5 時間の枠: 100%（08:25 に戻る））。…返っていないレビューの頼み: 1 件（#12）。閉じて Claude Code で起こし直し、頼みを渡し直した」。起こせなかった時は訳と起こし直しの手（`roster close <課題の Key>.staff → roster assign <課題の Key> --role staff-engineer`）を書く。同じ会話では 1 度だけ（状態の folder の `codex-stopped/<会話の id>.jsonc`。起こす前に書く）。送る命令の受け手そのものは飛ばす（送った直後に閉じると送った物が消え、`roster assign` の【brief】の道が後で古い名簿の行を書き戻すため。受け手は次の TPM メンバーの命令で見る）。台帳に書けない間も起こし直す（書くのだけを飛ばす）。
    - **`roster ask review`**: 居る Codex CLI のメンバーへ渡す前に見る。止まっていれば閉じて起こし直し（まだ知らせていない会話なら、台帳に書いて TPM メンバーに【incident】を送る）、止まっていなくても、Codex の枠が 80% 以上で渡した頼みが返っていない物が無ければ、閉じて Claude Code で起こし直す（起こした後に枠が越えても、居るメンバーが Codex のまま頼みを受け続け、100% で止まったため。台帳 #1978）。渡した頼みが残っている間は閉じない（見ている途中の頼みを捨てない）。この道は、castlist が応えない時も閉じない（起こせずに、受け取れるメンバーを失わない）。止まったメンバーの台帳の件は、起こした結果を見てから書く。
    - **限り**: 止まったかを見る会話は、castlist に登録した時に書く起こしと会話の控え（`launches/`・`sessions/`）から引くので、castlist を設定していない project と、メンバーが起きた時に castlist が止まっていた時は見つけない。TPM メンバーの側と `roster ask review` の起こし直しの間に鍵は無い（閉じてから新しい名簿の行を書くまでの数秒に両方が走ると、2 人起きうる）。TPM メンバーの側の起こし直しは、レビューの場所に PR の head を出さない（メンバーが `roster review checkout` で出す）。
- **手を止めている間の待ち**: 待つ所は Claude Code と同じ待つ者（`cli/bin/roster-mail-wait`）で、起こし方だけが違う。Codex CLI の裏の hook は、どう終わっても会話に何も足さないので、包み（`cli/bin/roster-mail-wait-codex`。`cli/bin/roster` が `roster mail wait --cli codex` をここへ回す）が待つ者を子で動かし、待つ者が本文を取り置いて exit 2 で終わったら、渡す字を会話の列に積む（`roster mail wait --queue <字の file>`。`cli/src/commands/mail.ts` の `mailQueue` が、hook の入力の `session_id` を会話の id にして `codex queue --thread <会話の id> --message <字>` を呼ぶ）。積んだ字は人の入力と同じに回を始め、UserPromptSubmit の hook（`roster mail prompt`）が回の印（`mail/turns/<受け手の名>.jsonc`）を書く。積む段は、積む前に印を消し、30 秒まで印を待つ。積めない・印が来ない時は、台帳に書いて TPM メンバーに知らせる（tag は、切れた待つ者と同じ）。待ち直し（hook の timeout の前に 1 度起こす）の字も、同じ道で積む。包みは、どの時も 0 で終わる。0.179.0 で、1 分の待ち直しの字が列に積まれて回が始まり、次の待つ者が立つのを確かめた。
- **役割の手順書**: 手順書を 2 つ持たない。`roster run-role` が、起こすたびに、skill セットの `.claude/skills/<名>/SKILL.md`（Claude Code の手順書）を読み、Claude Code だけの言葉を読み替えた物を、自分の場所の `.agents/skills/<名>/SKILL.md` に書く（Codex CLI は、最初の入力 `$<名>` でこれを読む）。読み替えるのは、役割ごとの表（`cli/src/codex.ts` の `CODEX_SKILL_SWAPS`）の字だけ: Claude Code → Codex CLI・`/staff-engineer` → `$staff-engineer`・Read tool → `cat`・`rg`・裏で起こす → 表で打って待つ・Claude Code だけの頭の欄（`disable-model-invocation`）を消す・`${CLAUDE_SKILL_DIR}` → skill の folder の本当の path。Staff Engineer メンバーの差分のバグ探し（Claude Code では `/code-review` と `/security-review`）は、PR の clone の `roster review git -- diff origin/main...HEAD` の差分を自分で読む、に読み替える（別の文脈で探す命令は、この版では作らない）。試し（`roster review run`・`roster review serve`）は、Codex CLI の囲いの中では container を起こせず動かないので、「試しはせず、レビューのページの『試したこと』に『無し（Codex CLI では試せない）』、『見ていない所』に『動かして確かめていない』と書く。動かさないと判じられない物は『見られなかった』にする」を足す。表の字が手順書に無ければ、起こさずに止まる。読み替えた後に Claude Code だけの言葉が残れば、試験（`cli/test/codex.test.ts`）が落ちるので、手順書を直した時は表も直す。この表を持たない役割は、Codex では起こせない。
- **指示の file**: 同じ時に、自分の場所の `AGENTS.md` を書く。中身は、返答を日本語で書くことと、決まり（`_shared/protocol.md`。読み替えずに同じ file を読む）を読む時のツールの名の読み替えの表だけ。場所に、roster が書いた物でない `AGENTS.md` が在れば、上書きせずに止まる。
- **文脈を圧縮した後**: SessionStart の source が `compact` の時だけ、Claude Code と同じ `roster after-compact` を呼ぶ。名簿の行の `cli` が `codex` のメンバーには、手順書の path に自分の場所の読み替えの後の物を、頭の行に「次を shell の `cat` で読み直す」と出す（ほかの行は同じ）。
- **版**: 動きを確かめた版（今は 0.179.0）より新しい codex では、起こす時に警告を 1 行出す（止めない）。

guard の hook は shell の命令を動かすツール（Bash と Monitor。Monitor も入力の `command` を shell で動かすので、どのメンバーでも同じに見る。台帳 #416）と、読むだけのメンバーでは file を書き替えるツールにだけ付くので、claude.ai の Atlassian の connector のツールは見ない。メンバーは、`acli` に命令の無い課題の欄（コンポーネントなど）だけを connector で書き、コメントと状態は connector で書かない（決まりの「Jira の課題の欄を書く」）。
