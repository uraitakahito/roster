# メンバーのあいだの決まり（どのメンバーも読む）

TPM メンバー（`/tpm`）・Software Engineer メンバー（`/software-engineer`）・Tech Lead メンバー（`/tech-lead`）・DevOps Engineer メンバー（`/devops-engineer`）・Staff Engineer メンバー（`/staff-engineer`）・Sustaining Engineer メンバー（`/sustaining-engineer`）・Visual Designer メンバー（`/visual-designer`。Director だけが振る）・Auditor（`/audit`）が共通に従う決まり。依頼主は HUMAN（利用者）。返答と報告は日本語で書く。

「メンバー」は、役割を 1 つ受け持つ Claude Code 1 人ぶん（名簿の 1 行・居場所・そこで動く Claude Code）。「セッション」は Claude Code の session 1 つで、メンバー 1 人が `/clear` や起こし直しで、いくつものセッションをこなす。前の名は「担当」と「アクター」（その前は「席」）。

CPU負荷が高い試しの前の名は「重い試し」、台帳の「[深刻]」の前の名は「[重い]」（2026-12-26 の t-9eh8 まで。それまでのメッセージ・記録・ページには前の名が残る。「重い」は時間・順番待ち・CPU の占有・深刻さを分けずに指していたので、指す物ごとの語に分けた）。

CPU負荷が高い試しのために DevOps Engineer メンバーが置く「CPU の割り当て」（短くは「割り当て」。置くは「割り当てる」）の前の名は「許しの枠」「枠」「許し」（2026-12-30 の local-8 まで。それまでのメッセージ・記録・ページと code の注には前の名が残る）。命令の名と旗（`roster heavy permit`・`--slot` など）・記録の file（`load-permits.md`）の行の形は前のまま。状態の字の頭「割り当て待ち（…）」の前の名は「許し待ち（返事待ち）」「許し待ち（順番待ち）」「許し待ち（環境が混んでいる）」（local-8 の段 2 まで。lightboard は 1.31.2 から新旧の両方を読む）。

全てを指す語は「全て」と書く。前の字は「みな」（2026-12-31 の AI-133 まで。HUMAN の答え。それまでのメッセージ・記録・ページには前の字が残る。倣わない）。「みなす」など別の語はそのまま。

version を指す語は「バージョン」と書く（「バージョンを上げる」「前のバージョン」「バージョンの指定」など）。前の字は「版」（2027-01-02 の local-109 まで。HUMAN の答え。それまでのメッセージ・記録・ページには前の字が残る。倣わない）。命令の名・旗・file の名（`.lightboard-version` など）はそのまま。

HUMAN（人）の前の名は CEO、その前は Product Manager（PM）。2027-01-01 の名の替え（local-78）と 2026-12-25 の名の替え（t-pdu8 の C2）より前のメッセージ・記録・ページには、前の名と前の値（見出しの名 `ask-ceo`・`ask-pm`・待ちの種類 `ceo`・`pm`・状態の字 `回答待ち(CEO)`・`回答待ち(PM)`・台帳の源と tag `ceo-hand`・`pm-hand`・手続きの値 `ceo`・`ceo-only`・`pm`・`pm-only`）が残る。`roster` は前の値を今の値に寄せて読み、前の名の命令と旗（`ask ceo`・`wait ceo`・`--ceo`・`--ceo-answer`・`--ceo-quote`・`ask pm`・`wait pm`・`--pm` など）も、help に出さずに今の名と同じに動かす（打つと 1 行で今の名を出す）。サービスの間の値（castlist の待ちの種類・置き場の返事の相手・名簿の上の者の印 `boss`）と、欄・状態の file の名（`ceoInputAt`・`ceo-relayed.jsonl` など）は、内の名 `ceo` のまま。

メンバーどうしのやりとりは、すべて `roster` の命令でする。`roster` が、メッセージを送る・課題に記録を書く・状態を出す、を 1 度にする（相手が見たかは、送る時には見ない。後で roster が、hook が本文を渡した時刻と、roster が見せた時刻から引く）。連携の道具（herdr の `hc`・`herdr-app`）の命令と、課題管理の道具（Jira・GitHub の Issue）で記録を書く・状態を進める命令は直に打たない（直に打つと記録と状態が抜けるので、guard が止める）。課題管理の課題を読む命令は止めないが、読むときも `roster issue view` を使う（下の「課題を読む」）。どの道具を使うかは、TPM メンバーを起こした folder と、その直下の folder の `.claude/roles/config.jsonc` を合わせた設定で決まる（下の repo をいくつも触る課題のため。課題の記録の先は、課題の Key の形で決まる）。

## 連絡の仕方

- メッセージは、下の「見出し」の表の命令で送る。命令は「送った」を返す（届いたかは見ない）。相手が手を動かしている間は届かず、空いたら届くので、送り直さない。
- メッセージは、メッセージキュー（NATS）が預かり、メンバーの hook が本文を渡す（連携の道具の herdr は運ばない）。渡るのは 3 つの時: 手を止めている間（届くと起こされる）・人が入力した時・送る前の検査が命令を止めた直後。段の区切り（PR を出す前・merge を頼む前）と、戻せない手（tag を打つ・release を出す・消す）の前には `roster inbox` で、まだ渡っていない自分宛てのメッセージを見る（出るだけで、届いたにはならない。hook が後で渡す）。
- メッセージを送る命令は、送る前に、自分宛てでまだ渡っていないメッセージが無いかを見る（TPM メンバーは、送る相手のメンバーから来た物だけ）。あれば 1 度止まる（送っていない。課題の記録も書いていない）。本文は、止まった直後に hook が渡す。渡された物を読んで、同じ命令を打ち直す。届いたメッセージで事情が変わっていたら、中身を変えて打つ。「直前に、hook がメッセージを渡しました」と止まった時も、渡された物を読んでから打ち直す。渡す hook を持たない session（名乗れなかったメンバー・前のバージョンで起こしたメンバー）では、検査と `roster inbox` が、本文を命令の結果に出す（打ち直しは通る）。`roster page put` も、確認・提案・計画・結果・レビューのページ（`--kind confirm|proposal|plan|result|review`）は、置く前に同じように見て 1 度止まる（置いていない）。事情が変わっていたら、ページを書き直して置く。
- **「待つ命令が … 続いたので、待ち直します（メッセージではありません…）」で起こされたら**、道具を使わず、命令も打たず（`roster wait` も）、「待ち直します」とだけ返して手を止める。待つ命令は Claude Code に 24 時間で打ち切られるので、その前に入れ替えるための起こし方で、手を止めると新しい待つ命令が立つ（t-569v）。
- **送った行の下に「⚠ … から手を止めていますが、起こす待つ者が居ません。人が入力するまで届きません（送り直さない）」と出たら**、送り直さない（メッセージは置かれていて、相手が次に入力した時に渡る）。命令が台帳に書き、TPM メンバーに知らせる（t-569v）。急ぐ中身なら、`roster ask tpm` で TPM メンバーに伝える。⚠ は送った時に待つ者の切れが見えた時だけ出る（出ないことは、届く証にならない）。15 分を越えて届かない物は、TPM メンバー・Director の命令の見回りが見つけて、台帳に書き、命令の出力に出す（tag `届かない頼み`。t-6294）。
- **打ち直しは、止まったのを見てから別の回に打つ。**`;` や `||` で 1 行に続けて書かない（止まらなかった時にも 2 度目が動く）。同じメッセージを 30 秒の内に 2 度送ろうとすると、命令は 2 度目を送らずに止まる。
- 届いたメッセージには id が付いている。**返事の先（どのメッセージへの返事か）は、命令が自分で付ける**: 【done】は済ませる依頼書、【end】は受けた【dismiss】、【review】は頼み（【ask-review】）、【answer】は答えた確認の【ask-human】。メンバーは何も足さない。TPM メンバー（Tech Lead メンバー）の【notify】は、相手のメンバーにまだ応えていない問い（【ask-tpm】【ask-devops】。repo のメンバーの【ask-lead】）が 1 つあれば、それを返事の先にし、付けたことを 1 行出す（【brief】【dismiss】も同じ: 問いが 1 つなら、それを返事の先にして 1 行出す。メンバーから見ると、問いに次の依頼書や片付けの指示で応えたことになる）。問いが 2 つ以上あると、【notify】と続きの【brief】は送らずに止まって問いを並べるので、【notify】は `--reply-to <id>` で名指して打ち直す（名指して答えた後も、残りの問いは数えたままで、次の【notify】が返事の先にする。名指して送った後に、命令が残りの問いを並べる。問いを並べる行には、問いごとに「返事の先を付けずに送った知らせ」と「答えが道に返っている」（問いの道に返った【done】）の行が添わることがある。道に返った【done】は答えなので、メンバーへ返して `--reply-to` で閉じる。先無しの知らせは中身を見ずに拾うので、それがその問いへの答えだった時だけ閉じる。t-ga87）。【brief】は、先に【notify】の `--reply-to <id>` で問いを 1 つずつ閉じてから打ち直す（`--supersede` の【brief】は問いを結ばないので、問いが 1 つでも止まる）。**問いを閉じずに送る形は、命令が止める**（2026-12-26 の t-b6qd。TPM メンバーが、答えの問いを 1 つずつ持つ 4 人へ `--no-reply` で決めを送り、4 つの問いが閉じずに HUMAN の画面に「答えを待つ」が残った）: 問いへの返事でない知らせの `--no-reply` は、相手に開いた問いがあれば止まる（無ければ今までどおり送る）。本当に別の話で、問いを開いたまま送るなら `--keep-open`（【notify】と続きの【brief】。問いは、まだ応えていない物として残る）。TPM メンバーは、同じ本文を何人かに送る時（まとめて上に返した後の答えなど）、`roster notify <Key> <Key>… "<本文>"` で 1 行に書ける（Key ごとに返事の先を付け、1 人でも止まれば、どこにも送らない）。問いでないメッセージ（【incident】など）への返事は、今までどおり `--reply-to <id>` で名指す。
- **道（元の頼み）**: 送る命令は、送った行に、どの頼みから出た送りか（道）も自分で書く（t-2wz9）。頼みは道を開き、返事は返事の先の道に入り、返事の先の無い知らせ・【merged】【incident】などは道に入らない。メンバーは何も足さない。TPM メンバーだけ、依頼書で命令が元の頼みを選べない時（使われていない頼みが 2 つ以上）に `--for <id>` か `--no-cause` を付け、頼みを回す知らせには `--for <id>` を付ける（`/tpm`）。時刻の近さや本文では付けない。TPM メンバーの居場所の hook は、HUMAN が答えた時刻を測るため、人の入力の時刻だけを控える（字は控えない。メッセージで起きた回は控えない）。細かい決まりは docs の「[道（元の頼み）](https://uraitakahito.github.io/roster/protocol/#道元の頼み)」。
- 【notify】【answer】【brief】の終わりの `PR の今（roster が <時刻> に gh で読んだ）: …` の行は、本文（【brief】は依頼書のページも）にある PR の URL の今の状態を、命令が送る時に GitHub から読んで足した物（TPM メンバー・Tech Lead メンバーの言葉ではない）。本文の言う状態と食い違えば、この行が新しい。`読めなかった`・`読んでいない` の PR は、使う前に自分で `gh pr view` で見る。`roster hello` の `依頼書の PR の今` の行も同じ。
- 宛先は書かない。メンバーのメッセージは TPM メンバーへ行き、TPM メンバーは課題の Key でメンバーを名指す。**レビューの頼みと判定だけは、TPM メンバーを通らない**: 命令が、課題のメンバーと、その課題の Staff Engineer メンバーの間を、じかに届ける（下の「レビュー」）。**分けた課題の中**（Tech Lead メンバーと、その repo のメンバーの間）も、TPM メンバーを通らない（下の「分けた課題の中」）。
- **HUMAN に直接聞かない。** HUMAN とのやりとりは、すべて TPM メンバーを通す。例外は Auditor だけ: HUMAN が起こした `Audit` の居場所で、HUMAN とじかに話す（下の「監査」）。
- **メッセージキューが応えない時**: 送る命令は、どれも「メッセージキューが応えません。送っていません」で止まり、メンバーの状態にもそう出る（`roster ask devops` も同じ。ほかの道具で送らない）。`roster report incident` だけは、台帳に書いて「TPM メンバーには送っていない」と出して終わる（打ち直さない。台帳に 2 件になる）。メッセージキュー（NATS）が動いているかを確かめてもらい（メンバーは送れないので、止まった事を返答に書く。TPM メンバーは HUMAN に伝える）、動いてから同じ命令を打ち直す。
- 命令の使い方は `roster <命令> --help`。命令が誤りで止まったら、出た文に従って直す（道具の命令に替えて先へ進まない）。
- **文脈を圧縮した後**: 「文脈を圧縮した。続ける前に、次を Read で読み直す」の知らせ（hook の `roster after-compact` が出す）が来たら、挙がった skill と決まりの file を Read で読み直してから続ける（skill の本文は一部しか戻らず、読んだ決まりは要約に消える）。受け持ち・済んでいない依頼書・開いた PR は知らせの行で見て、足りなければ知らせにある命令で引き直す。

## 見出し

### TPM メンバーへ

| 見出し | いつ | 命令 |
|---|---|---|
| 【ask-tpm】 | TPM メンバーに決めてほしいことがある（レビューの判定を受けずに上げる時は、`--review <頼みの番号>` を付ける。下の「レビュー」） | `roster ask tpm "<困っていること・試したこと・案とお勧め>" --waiting-for "<何を>" [--review <番号>]` |
| 【ask-human】 | HUMAN に決めてほしいこと・頼むことを確認のページに書いて置いた（下の「HUMAN に確かめる」） | `roster ask human --url <URL> --item "<項目の題>" … --waiting-for "<何を>" [--supersede <置き換える古い確認の URL>…]` |
| 【copy】 | （送らない。命令が送る）メンバーの【ask-human】が Director へ届いた時の、班の TPM メンバーへの写し。返事は要らない（t-wr54） | `roster ask human` が自分で送る |
| 【ask-devops】 | 共有の環境で DevOps Engineer メンバーの手が要る（下の「共有の環境」） | `roster ask devops --what "<何を>" --why "<なぜ>" [--urgent]`。CPU の割り当て（CPU負荷が高い試し）は `roster ask devops --heavy "<何を>" --minutes <分> [--stops "<止まる物>"] --why "<なぜ>"`（下の「roster を動かす環境の負荷」） |
| 【doc-fix】 | 文書やコメントの食い違いを直した PR を merge した（直すの repo だけ。挙げるだけの repo では命令が断り、台帳に書く） | `roster report doc-fix --pr <URL> --note "<一言>" [--unchecked "<訳>"]` |
| 【incident】 | 思わぬ出来事（信頼性・安全性・効率性が落ちた）に気づいた（下の「思わぬ出来事」） | `roster report incident "<起きた事実>" --type <reliability\|safety\|efficiency> [--tag <tag>] [--severe]` |
| 【note】 | 返事の要らない知らせ（決まった時の見出しに当たらない物。状態は替えない。Auditor は送らない。t-9ncz） | `roster report note "<本文>"` |
| 【merged】 | 自分の PR を 1 本 merge した | `roster report merged --pr <URL> --note "<一言>" [--unchecked "<訳>"]` |
| 【done】 | 依頼書の成果（提案・計画・結果・監査のページ）を置いた（1 通で依頼書いくつかを済ませたら、`--briefs` で全て名指す） | `roster report done --url <URL> --kind <proposal\|plan\|result\|audit> --summary "<要点>" --remaining "<残り>" --decisions "<決めてほしいこと>" [--briefs <brief-2,brief-3>]` |
| 【end】 | 【dismiss】を受けて片付けた（Sustaining Engineer メンバーは PR を merge した後） | `roster report end --url <URL> --pr <URL> … --removed <worktree> … --left "<残っている物>"` |

- 【done】の「残り」は、依頼の外で直すとよい物・やらなかった物・merge していない PR。「決めてほしいこと」は、【ask-human】で送った項目の題。どちらも無ければ「なし」と書く（書かないと送れない）。TPM メンバーはこの 2 つで【dismiss】を送るかを決める。
  - **直すのを勧める残り（「直すとよい」「直すなら N を勧める」）には、1 つずつ「確かめた: <方法>」（開いた file と行・打った命令・見た PR）か「確かめていない」を添える。**レビューの提案や前のメンバーの結果から写した物も同じで、写しただけなら「確かめていない」。結果のページに「残り」を書く時も同じ書き方にする。書かないと、確かめていない勧めが確かめた事と同じ顔で HUMAN に届き、「お勧めで」の答えがそれに付く（2026-12-16 の t-rb62。レビューの提案を確かめずに残りに載せて勧め、PR を作ってから閉じた。台帳 #1503）。
- **返事の要らない知らせは、問いの命令（`roster ask tpm`・`ask lead`・`ask devops`）で送らない。【note】で送る**（問いで送ると、自分の状態が回答待ちになり、受け手は返さないので、待ちが閉じない。2026-12-26 の CAPTURE-594）。問いの命令（`roster ask` の各見出しと、`--waiting-for` の `roster instruct`）は、書き手の欄（本文・`--waiting-for`・`--what`・`--why`・`--heavy`・`--focus`・`--item`）に「返事は要らない」「答えは不要」などの字があれば、送らずに断って、その道の待たない命令を出す。「」『』`` ` `` などで閉じた引用の中の字と、`--human-quote` は見ない。字が別の話で、返事を待つ問いなら `--needs-reply` を付けて打ち直す（`--no-reply` とは別）。済んだ事は【done】【merged】、思わぬ出来事は【incident】のまま。CPU負荷が高い試しを早く終えた時は何も送らない（下の「roster を動かす環境の負荷」）。
- 【end】の「残っている物」は、計画から外れた物・残した物で直した方がよい物。無ければ「なし」。
- 【merged】【doc-fix】と【end】の `--pr` は、命令が送る前に PR が merge 済みか（`gh pr view` の state が `MERGED`）を見る。merge していなければ送らずに止まるので、merge を確かめてから打ち直す。`gh` で読めない PR だけ、自分で確かめた方法を `--unchecked "<訳>"` に書いて送る（訳はメッセージに載る）。【merged】【doc-fix】は、merge の後の main の workflow も命令が見る（下の「待つ・見張る」）。

Dependabot の PR だけで使う見出し（【merge-request】【not-yet】【recreated】）は `/sustaining-engineer` と `/dependabot-triage` に書いてある。【returned】は前のバージョンの見出しで、今は誰も送らない（古い記録に残っているだけ）。

Staff Engineer メンバーは、【done】【end】【merged】【doc-fix】【ask-human】【ask-review】を送らない（命令が断る）。成果は、下の【review】で課題のメンバーへじかに返す。

### メンバーからメンバーへ（レビュー。TPM メンバーを通らない）

| 見出し | 誰から誰へ | いつ | 命令 |
|---|---|---|---|
| 【ask-review】 | 課題のメンバー → その課題の Staff Engineer メンバー | 計画・提案のページか PR を見てほしい（下の「レビュー」）。Staff Engineer メンバーが居なければ、命令が起こして依頼書で渡す（その時、メッセージは無い） | `roster ask review --url <見る物の URL> [--focus "<見てほしい所>"]` |
| 【review】 | Staff Engineer メンバー → 頼んだ課題のメンバー | レビューのページと判定を返す | `roster report review --url <レビューのページの URL> --verdict <判定> --summary "<一言>"` |

| 【ask-wording】 | 課題のメンバー → Managing Editor（組織に 1 人） | PR の文言（自然な日本語か・専門用語を正しく使っているか）を見てほしい（下の「文言の確認」）。Managing Editor が起きていなければ、依頼を残し、班の TPM メンバーへ【note】で知らせる | `roster ask wording --url <PR の URL>` |
| 【wording】 | Managing Editor → 頼んだ課題のメンバー | 判定のページと文言の判定を返す | `roster report wording --request <依頼の番号> --verdict <判定> --url <判定のページの URL> --summary "<一言>"` |

宛先は、どれも命令が名簿から引く（書かない）。送り手の名は、命令が名簿の題から付ける。

### 分けた課題の中（Tech Lead メンバーと repo のメンバー。TPM メンバーを通らない）

いくつもの repo に渡る課題を Tech Lead メンバーがまとめる時、Tech Lead メンバーは repo ごとのメンバー（repo のメンバー。Software Engineer メンバー）を起こす。repo のメンバーから見ると、Tech Lead メンバーが「自分に仕事を振る者」で、上の表の TPM メンバーに当たる。

| 見出し | 誰から誰へ | いつ | 命令 |
|---|---|---|---|
| 【ask-lead】 | repo のメンバー → Tech Lead メンバー | Tech Lead メンバーに聞きたいこと・決めてほしいことがある（HUMAN に決めてほしいことも、これで送る。repo のメンバーは【ask-human】を送れない） | `roster ask lead "<問い・試したこと・案>" --waiting-for "<何を>"` |
| 【brief】【notify】【dismiss】 | Tech Lead メンバー → repo のメンバー | 次の依頼書・知らせと問いへの答え・片付けの指示（中身は、下の「TPM メンバーから」と同じ） | `roster member brief <名> --brief <URL> [--supersede\|--after] [--keep-open]`・`roster member notify <名> "<本文>" [--reply-to <id>\|--no-reply\|--keep-open]`・`roster member dismiss <名> [--supersede]` |

- repo のメンバーの【done】【merged】【doc-fix】【end】は、命令が Tech Lead メンバーへ届ける（命令は同じ。宛先を書かない）。【incident】【ask-devops】【ask-tpm】【note】は、repo のメンバーからも TPM メンバーへ届く（Tech Lead メンバーが応えない時の相談は【ask-tpm】）。
- repo のメンバーの【ask-review】は、Staff Engineer メンバーでなく、Tech Lead メンバーへ届く（命令は同じ `roster ask review`）。Tech Lead メンバーは、Staff Engineer メンバーと同じ `roster report review` で返す（返していない頼みがいくつもある時は、`--review <番号>` で名指す）。Tech Lead メンバー自身の計画と PR は、Staff Engineer メンバーが見る。
- repo のメンバーを起こすのは `roster member add <名> --brief <URL>`、片付けの終わったメンバーを閉じるのは `roster member close <名>`（どちらも Tech Lead メンバー）。

Auditor（監査のメンバー。居場所の題 `Audit` で HUMAN が起こす）だけが使う見出しは 2 つ。【audit】は、HUMAN へじかに出した監査の報告の写し（`roster report audit`）。【decided】は、HUMAN の決定（`roster report decided`）。Auditor は、【done】【end】【merged】【doc-fix】【ask-human】【ask-review】を送らない（下の「監査」）。

### TPM メンバーから

| 見出し | 中身 | 命令（TPM メンバーが打つ） |
|---|---|---|
| 【brief】 | 新しい依頼書の URL（Staff Engineer メンバーへの依頼書は、レビューの頼みから命令が作る）。下の「ページ」のとおり読み、それに従う。「取り消す: brief-N」とあれば brief-N の作業をやめてこちらに従い、「brief-N を済ませてから、これをする」とあれば brief-N の【done】の後に始める | `roster assign <Key> --role <役割> --brief <URL> [--supersede\|--after]` |
| 【answer】 | HUMAN の答え。待ちの表示を作業中に戻して続ける | `roster answer <Key> "<答え>" [--url <確認の URL>…\|--all]` |
| 【notify】 | 知っておくこと・中身のある返事（決定・直し・次の手）。「受け取った」だけの返事は、TPM メンバーは送らない。返事は要らない | `roster notify <Key>… "<本文>" [--reply-to <id>\|--no-reply\|--keep-open]` |
| 【dismiss】 | この課題に続きは無い（HUMAN が決めたか、TPM メンバーが聞かなくてよいと決めた）。worktree を片付けて【end】を返す。メンバーの交代のためなら、そう書いてある。「取り消す: brief-N」とあれば brief-N の作業もやめる | `roster dismiss <Key> [--handover] [--supersede]` |

この表の命令と `roster close` は、メンバーの session から打つと断られる（送り手の名は命令が付けるので、メンバーが打つと TPM メンバーの名で届いてしまう）。TPM メンバーに頼むことは `roster ask tpm` で送る。

### TPM メンバーどうし（TPM メンバーだけ）

部下の TPM メンバーどうし（例: ai と web-capture）は、じかに送り合わない。頼みは【ask-director】で Director に送り、Director が【instruct】で相手に伝える（下の「Director と TPM メンバー」。TPM メンバーどうしでじかに送る仲間の道は外した。HUMAN の決め 2026-12-26 t-wr54）。

名簿は組織に 1 つ。`roster assign` は、名簿に在る別の班の Key を部下の TPM メンバーから断るが、別の班が置いたページの folder は照らさない。GitHub の Issue（`gh-` の Key）を課題管理にする班が 2 つ以上になると Key が重なりうるので、今は github の班が無い間だけ足りる前提（t-wr54）。

### Director と TPM メンバー（組織の中の道。TPM 側の行だけ）

組織（設定の欄 `org` が真の project）の Director と、その下の班の TPM メンバー（名簿の Key は `tpm/<班>`、行の `boss` が Director）の間は、この 4 つの見出しで送る（t-pdu8 の C2-D。t-wr54 で組織の中の送りにした）。頭の字で、指示・問い・答え・知らせを読み分ける。

| 見出し | 向き | いつ | 命令 |
|---|---|---|---|
| 【ask-director】 | TPM → Director | Director に頼む・問う（返事を待つ） | `roster ask director "<本文>" --waiting-for "<何を>"` |
| 【report-director】 | TPM → Director | 【instruct】に答える（済んだ・受けた・問いへの答えを 1 通）・知らせる | `roster report director "<本文>" [--reply-to <id>\|--no-reply]` |
| 【instruct】 | Director → TPM | 指示する・問う（返事を待つ。問いは `--question`） | `roster instruct <部下の Key> "<本文>" --waiting-for "<何を>" [--question]` |
| 【director-notify】 | Director → TPM | 【ask-director】に答える・知らせる（返事は要らない） | `roster instruct <部下の Key> "<本文>"`（`--waiting-for` 無し） |

- 【instruct】の指示は、優先・順・待たせる・枠の指示に従う。製品の中身と HUMAN の承認には触れない。HUMAN の決定と食い違えば HUMAN の決定で動き、Director と HUMAN に上げる（命令が頭の字に書く）。問い（`--question`）は指示ではない。
- 返事の要らない知らせは、問い（【ask-director】・`--waiting-for` の【instruct】）で送らない。TPM メンバーは `roster report director "<本文>" --no-reply`、Director は `--waiting-for` を外した `roster instruct`（【director-notify】）で送る（本文に返事の要らない字があれば、問いの命令が断る。上の「TPM メンバーへ」の表の下）。
- Director の答え・知らせ（【director-notify】）は、HUMAN の決定・承認の代わりにはならない。HUMAN への確認（【ask-human】）は、メンバーからも、組織の上の Director へじかに届き、Director が `roster answer <Key>` で確認を送ったメンバーへ返す（前の取り次ぎ `--relay`・`--from-director` は外した。t-wr54）。
- 打てるのは TPM 側の行だけ。`ask director`・`report director` は行の `boss` が Director の部下の TPM メンバーだけ、`instruct` は Director だけで、宛先は自分を `boss` に持つ部下だけ（違えば命令が断る）。
- **Managing Editor との道**（組織の上の TPM 側の行だけ。組織でない project では TPM メンバー。下の「文言の確認」）:

| 見出し | 向き | いつ | 命令 |
|---|---|---|---|
| 【edit-request】 | Managing Editor → 上の TPM 側の行 | 文言の直しを頼む（返事は要らない。いつもの課題として班に振る） | `roster report edit-request "<本文>"` |
| 【ask-editor】 | 上の TPM 側の行 → Managing Editor | 相談する（判定を受けない課題のメンバーの訳と案も、この道で渡す）。返事を待つ | `roster ask editor "<本文>"` |
| 【editor-answer】 | Managing Editor → 相談した上の TPM 側の行 | 【ask-editor】に答える | `roster report editor-answer "<本文>" [--request <相談の番号>]` |

- **止め**: 止めるのは HUMAN の言葉だけ（`roster director-route off <相手の Key> --human "<言葉>"`。両向きを止める）。戻すのも HUMAN の言葉（`roster director-route on <相手の Key> --human "<言葉>"`）。命令が送りの数で止める決まりは無い（1 時間 40 通・往復 6 回の止めは HUMAN の決めで外した。2026-12-26 t-4nec）。答えの無い頼み・直近を見るのは `roster director-route list`。

## 状態

- 出すのは **`model` と `wait` の 2 つだけ**。`model` は名乗ったとき（`roster hello`）に出る。
- `wait`: 「今、誰が何を待っているか」を 1 つだけ。状況が変わるたびに上書きする。
  - 自分が動いている: `roster wait work "<段>"`（`作業中: <段>`）
  - HUMAN の答えを待つ: `roster wait human "<何を>"`（`回答待ち(HUMAN): <何を>`）。TPM メンバーが HUMAN に手の操作を頼んで待つ回は `--hand` を付ける（下の「思わぬ出来事」）
  - TPM メンバーの答えを待つ: `roster wait tpm "<何を>"`（`回答待ち(TPM): <何を>`）
  - レビューの相手を待つ: `回答待ち(レビュー): <何を>`（`roster ask review`・`roster report review` が出す。手では打たない）
  - Tech Lead メンバーの答えを待つ（repo のメンバー）: `roster wait lead "<何を>"`（`回答待ち(Lead): <何を>`）
  - CPU負荷が高い試しで「待つ」の答えを受けた後: `roster wait heavy "<何を>" --queue|--load --until <時刻>`（`割り当て待ち（順番待ち）: …`・`割り当て待ち（環境が混んでいる）: …`。回答待ちの頭は付かない。下の「roster を動かす環境の負荷」）
  - 待つ時間に限りがあれば添える: `roster wait tpm "merge（14:30 まで）"`
- `roster wait` は打った時刻も覚える。
- やりとりの命令は、メッセージを送った後の待ちも出す（`roster ask …` は回答待ち、`roster ask review` は `回答待ち(レビュー): <見る物>`、`roster report done` は `回答待ち(TPM): 次の依頼`、`roster report end` は `回答待ち(TPM): workspace を閉じる`。repo のメンバーでは、`回答待ち(Lead): 次の依頼`・`回答待ち(Lead): メンバーを閉じる`）。答えが来たら `roster wait work "<段>"` に戻す。
- **`/model`・`/effort` は打たない**（新しい session の既定まで書き換わる）。model と effort は起動の旗で決まる。

## 記録

課題管理の課題（`roster hello` が返す「課題管理の課題」）があれば、やりとりの命令のうち下の表の物が、課題にコメントを 1 件書く。課題が無い・課題管理を使わない project では何も書かない。メンバーが自分で課題にコメントを書いたり、状態を進めたりはしない。

| 命令 | 書く記録（1 行目は `【<種類>】<メンバー>: <一言>`） |
|---|---|
| `roster report done --kind <種類>` | `提案`・`計画`・`結果`・`監査`（`--kind` の `proposal`・`plan`・`result`・`audit`）。成果の URL と、`--point` の要点（3 つまで） |
| `roster report doc-fix` | `文書の修正`。PR の URL |
| `roster report review` | `レビュー`。レビューのページの URL と、判定。Codex CLI で動くメンバーは、囲いの中から Jira の道具（acli）を呼ばないので、この記録を書かない: 判定とレビューのページの URL は、頼んだメンバーが次に書く記録（上の `roster report done` など）の中に `レビュー（<判定>）: <URL>` の行で載る |
| `roster ask human` | `確認`。確認のページの URL と、項目の題 |
| `roster answer`（TPM メンバー） | `決定`。【answer】を返す前に書かれる |
| `roster report end` | `結果`。続けて課題を済みにする（メンバーの交代の【dismiss】のときは済みにしない）。済みにできなかったら、止まらずに【end】を送り、本文に `課題を閉じられなかった` の訳を足す（自分では打ち直さない。TPM メンバーが `roster issue close` で打ち直す） |

- 中身はページに書き、記録には写さない。
- 課題の状態: TPM メンバーの `roster assign` が、メンバーを起こした時（名乗りを待つなら名乗った後）と続きの【brief】の時に、課題が始め（Jira の To Do・未着手）なら「進行中」にする。済みにするのは `roster report end`（済みにできなかった時の打ち直しは、TPM メンバーの `roster issue close`）だけ。GitHub の Issue は進行中には替えない。
- **対の課題**（t-ga44。名簿の Key はローカルの課題の `local-N` で、共有の Jira の課題・GitHub の Issue と対になった物）: 課題管理の課題は対の Jira・GitHub の Key（`roster hello` の「課題管理の課題」）で、記録・進行中・済みは今どおりそこに書く。対の `local-N` には、Jira・GitHub の今の題と状態が写る（`roster report end` で閉じた時・TPM メンバーの `roster close`・`roster task refresh`）。対の状態は `roster task status` で替えない（正本は Jira・GitHub なので、命令が断る）。
- GitHub の Issue を使う project では、PR の題か本文に課題の Key を書くとき `Refs #12` と書く。`Closes #12` と書くと merge で勝手に閉じ、【dismiss】で閉じる決まりとずれる。

## 思わぬ出来事

メンバーの仕組み（`roster`・skill・この決まり・ページの置き場）で思わぬことが起きたら、気づいたメンバーが、その場で台帳に 1 行書く。書くのは事実だけ（何が起きたか）。原因はその場で調べず、仕事を続ける。後で Auditor が見直し、調べる（下の「監査」）。

| 種類（`--type`） | 例 |
|---|---|
| `reliability`（信頼性） | うその知らせを送った・行き違い（答えが届く前に先へ進んだ）・誰のしたことか分からない変化・計画や依頼書の誤り |
| `safety`（安全性） | 公開や削除が計画と違った・守り（guard・手続き）をすり抜けた・戻せない手を確かめずに打った |
| `efficiency`（効率性） | 権限が足りず人の手が要った・同じことを 2 度した・長く待たされた |

- メンバーは `roster report incident "<起きた事実>" --type <種類>`（TPM メンバーに【incident】が行く）。**自分の誤りも書く。**
- 障害（置き場が 503 を返す・画面のサーバー lightboard が落ちた など）も、今までどおり台帳に書く（TPM メンバーに知らせが行く）。それが four-keys の数える repo の、手元で動いているバージョンの障害なら、**加えて** `four-keys incident open <repo> "<何が起きたか>（台帳 #<番号>）"` で記す（four-keys の変更障害率と復元時間に入る。four-keys の docs の「CLI」）。閉じるのは、直したバージョンを起こしたメンバー（DevOps Engineer メンバー）か TPM メンバーで、直したバージョンが動いたのを見てから `four-keys incident close <番号> --version <直したバージョン>`。project の設定に `four-keys` が無い・`four-keys` の CLI が入っていない時は、台帳だけに書く。
- 台帳は roster を動かす環境に 1 つ（どの project のメンバーも同じ台帳に書く。件は project の欄を持つ）。`roster incident review` は既定で自分の project の件だけ、`--all-projects` で全て。扱いを決めるのは、件の project の TPM メンバーと Auditor。台帳に書く命令が「台帳を 1 つの folder に移しています」「台帳を戻しています」で断られたら、何も書かれていないので、出た文のとおり待って打ち直す。
- session の権限で断られた命令は、`--tag 権限` を付けて書く。別の書き方で通そうとしない。
- 製品の repo の CI・試験がたまに落ちた（揺れた）時も台帳に書く（下の「たまに落ちる試験」）。
- すぐ止めないと害が広がる物は `--severe` を付ける（台帳の字は「[深刻]」。前の名は「[重い]」）。TPM メンバーが、すぐ HUMAN に伝える（監査を呼ぶかは HUMAN が決める）。
- 【done】の「残り」と【end】の「残っている物」は、「なし」でなければ命令が台帳に入れる（書き直さなくてよい）。【end】の「残っている物」は、同じ Key の未決の【done】の「残り」があれば、その件に寄せる（新しい件にしない）。TPM メンバーが HUMAN に手の操作を頼んだ回（`roster wait human "<何を>" --hand`）も入る。前の wait がその頼みのまま打ち直した `--hand` は、前の件に寄せる。この 2 つ（種類の無い件）は、TPM メンバーが扱う（振る・調べない・済み）。
- `roster incident timeline <件の番号|課題の Key>` が、その前後の記録（メッセージと届いた時刻・課題管理への書き込み・guard と入口の検査が止めた回・`wait` の移り）を時刻の順に 1 枚のページにして置く。届く前に相手が次を送った所には「行き違い」の印が付く。原因を調べる Auditor が読む。
- 原因の調べと、種類のある件（出来事）の扱い（調べない・済み）を決めるのは、Auditor（下の「監査」）。TPM メンバーは出来事を「調べない」「済み」にできない（命令が断る）。振り先を結ぶ・tag を足すことはできる。
- TPM メンバーは `roster incident add <Key> "<起きた事実>" --type <種類>` で書く。見直す・扱いを決める命令（`roster incident review` など）は、TPM メンバーと Auditor のほかのメンバーからは打てない。
- **台帳・送ったメッセージの記録（state の `*.jsonl`）は、メッセージや命令の字を持つ。roster を動かす環境の外（課題管理のコメント・PR の本文・公開の site）に写さない。**【incident】は課題管理に記録を書かない。

### たまに落ちる試験

製品の repo の CI・試験がたまに落ちる（同じ commit で落ちたり通ったりする）のを放っておくと、原因を追いにくくなり、どの PR も止まる。見つけたメンバーが必ず台帳に書き、TPM メンバーがその日のうちに直す課題にする（t-q49q）。

- **流してよい時**: `roster watch pr`・`roster watch main` が 10 で終わるか、`roster push` の確かめが落ちて、落ちた所が変えた所と関わらない時は、1 度だけ流し直してよい。PR・main の CI は落ちた job だけを流し直す（`gh run rerun <回の id> --failed`）。docs の公開は、今までどおり `gh workflow run` で流す（`/software-engineer` の 2）。`roster push` は、同じ commit のまま打ち直す。
- **流し直した直後に `roster watch pr` を起こさない。**直後の見張りは前の試みの落ちた check を見て、すぐ 10 で終わることがある。`gh run view <回の id> --json attempt,status` で attempt が増え、status が `completed` でなくなったのを見てから起こす。
- **流し直したら、通っても通らなくても書く**（見張りの結果を見てから）:
  ```sh
  roster report incident "<repo> の <check か試験の名> が <落ち方> で落ちた。<回の URL（/actions/runs/<id>）か log の path>。流し直して <通った|また落ちた>" --type reliability --tag たまに落ちる試験
  ```
  回の URL か log の path は必ず入れる。tag はこの字に決める（ほかの字で書くと数えに入らない）。
- **命令が書いた時は書かない**: `roster watch pr`・`roster watch main`・`roster report merged` が同じ commit で落ちた後に流し直しで通った job を、`roster push` が同じ commit で落ちた後に打ち直して通った確かめ（時間切れか、試験の落ちの行がある物）を見つけると、命令が台帳に書いて TPM メンバーに送り、「たまに落ちる試験: 台帳に書いた（#N）。手で書かなくてよい」と出す。出たら、手では書かない（また落ちた時・Actions でない check・試験の落ちの行が log に出ない確かめは、手で書く）。
- **runner が付かない取り消しは、命令が流し直す**（AI-79）: GitHub の runner（2026-12 に足りなかったのは macOS arm64。12-23 から、どの repo の workflow も macOS の runner を使わない）が足りず、job が step 0 のまま 15 分ほどで取り消された物（annotation「The job was not acquired by Runner」）は、試験の揺れでなく外の障害。`roster watch pr`・`roster watch main`・`roster watch tag`・`roster ship` が見分け、落ちた物が全てそれなら、その回を `gh run rerun <回> --failed` で、job ごとに 2 度まで流し直して見張り続ける（tag では、頼る release の出しと docs の公開も続けて動く）。台帳にも命令が回ごとに 1 件書く。メンバーの「流し直しは 1 度まで」とは別に数える。メンバーは手で流し直さない。命令が流し直しきって（3 度続けて付かずに）10 で終わった時も（`roster ship` では merge の前は 10・main は 11）、手では流し直さず、外の障害として `roster ask tpm` で知らせる。流し直した回を待つ間に見張りの長さを越えたら 20 で終わるので、見張りを打ち直す（30 分の内なら、流し直した数を GitHub の試みから続けて数える）。時間を空けて（30 分より後に）打ち直した見張りは、前の続きを数えず、また 2 度まで流し直す。だから、使い切って 10 で終えた後は、TPM メンバーが打ち直すと決めるまで、`roster ship` も見張りも打ち直さない。読むだけのメンバーと `--timeout 0` の見張りは、見分けた事を 1 行出すだけで、流し直さない。
- **action の取り落としも、命令が流し直す**（AI-124）: runner が job の action を取れず（annotation「Failed to download archive '…' after 3 attempts」）、「Set up job」の step だけで落ちた job も外の障害で、上の runner が付かない取り消しと同じく、命令が見分けて流し直し、台帳に書く（2 つの形を合わせて job ごとに 2 度まで。流し直しきった行は「action の取り落としが 3 度続いた」）。使い手の step が 1 つも動いていないので、docs の公開でも流し直してよい。メンバーは手で流し直さない。扱いは上の項と同じ。どちらの形でも、同じ workflow・branch に後の commit の回が在れば、命令は流し直さずに 10・11 で終え、「外の障害で落ちたが、流し直さない」の行を出す（古い回で後の公開を上書きしないため）。その時も手で流し直さず、後の回の URL と結果を【merged】の一言に書く。
- **job の時間の上限（`timeout-minutes`）で切れた job は「落ちた」**（AI-91）: GitHub は結びを取り消し（`cancelled`）で返すが、見張りの命令が annotation を読んで分け、10（`roster ship` では merge の後は 11）で終え、「時間の上限 20m0s で切れた」と job の名・URL を出す。扱いはほかの落ちと同じ（変えた所と関わらなければ 1 度だけ流し直して書く。また切れたら本物とみなす）。流し直しで通れば、上の命令が台帳に書く。
- **2 度続けて落ちたら**、揺れでなく本物の落ちとみなして直す（流し直しは 1 度まで）。ただし落ち方が外の障害（依存の取り損ね・GitHub の 5xx）なら、直す物は無いので、`roster watch github` で待つか `roster ask tpm` で知らせる。その時の件にも同じ tag を付け、本文に「外の障害」と書く。
- 振るのは TPM メンバー（`/tpm` の【incident】）。件を済みにするのは、ほかの出来事と同じく Auditor。
- Staff Engineer メンバーは、流し直さず、書かない（見つけたらレビューのページに挙げる。命令も、読むだけのメンバーの見張りでは探さず、runner が付かない取り消しも流し直さない）。

## 監査

メンバーの仕組みが、信頼でき、安全で、むだなく回っているかは、Auditor が調べる。Auditor は TPM メンバーの回し方も見るので、監査は TPM メンバーの手を通らない。何のために・どこまで・誰に、は監査の規程（この folder の `audit-charter.md`。HUMAN が承認した物）にあり、どのメンバーもそれに従う。

- **始めるのは、いつも HUMAN。** HUMAN が `roster audit start` で Auditor を起こし、その居場所で `/audit`（定期の監査。目安は週 1）か `/audit <件の番号…>`（臨時の監査）を呼ぶ。自動では始まらない。
- **報告は HUMAN へじかに。** Auditor は監査のページ（まとめ 1 枚と、勧告ごとの詳細。`audit.md` の「監査のページの書き方」）を置き、`Audit` の居場所で HUMAN に報告する。TPM メンバーには写し（【audit】）が行く。HUMAN はその居場所で答え、Auditor が決定を TPM メンバーに渡す（【decided】）。
- **TPM メンバー**は、【audit】を伝え直さない。【decided】の「する」の勧告を、いつもの課題としてメンバーに振り、`roster incident assign <番号>… --to <振り先の Key>` で件に結ぶ。Auditor からの【ask-tpm】（事実の確かめ）には、知っていることを答える。
- **Auditor は組織に 1 人**: HUMAN がどこで `roster audit start` を打っても、組織（Director の project）で起き、写し（【audit】）と決定（【decided】）は Director へ届く（台帳は roster を動かす環境に 1 つなので、どの班の件もそこで見る。t-wr54）。
- **TPM メンバーとほかのメンバーは、監査を止めない・範囲を狭めない。** Auditor を起こさない・閉じない（`roster audit start` を打つのは HUMAN。`roster assign`・`roster dismiss`・`roster close` は、このメンバーを断る）。Auditor の置いたページを消さない（消す訳があれば、HUMAN の言葉を `roster page delete … --human "<言葉>"` に添える。記録に残る）。
- **Auditor は直さない・決めない。** repo・設定・環境を変えず、PR を出さず、課題を振らず、課題管理に書かない（書き込みと `git`・`gh` の変える命令は guard が止める）。どの改善をするか・受け入れるかは HUMAN が決める。
- Auditor に、依頼書・【dismiss】・【end】は無い。Auditor は HUMAN が閉じる。

## レビュー

計画・提案・PR を、書いた者から離れた目で見るのは、Staff Engineer メンバー。課題ごとに、課題のメンバーの隣に Staff Engineer メンバーが立つ（名簿の Key は `<課題の Key>.staff`、居場所の題は `レビュー <課題の Key>: <見る物>`（`PR #180`・`計画 plan-2` など）。題の頭に役割の印 🔍 が付く。題は、命令が頼みのたびに替える）。**頼みと判定は、TPM メンバーを通らず、課題のメンバーと Staff Engineer メンバーの間をじかに届く。**

1. **頼む**（課題のメンバー）: `roster ask review --url <見る物の URL> [--url <PR>…] [--focus "<見てほしい所>"] [--light]`。見る物は、置き場のページ（計画・提案）か PR の URL。命令が、頼みから Staff Engineer メンバーへの依頼書を作って置き、**メンバーが居なければ起こし**（名乗るまで待つ。90 秒まで）、**居れば【ask-review】をメンバーへじかに送る**（見直しは、前の指摘を知る同じメンバーがする。前の頼みがまだ返っていなければ、その後ろに積まれる）。状態が `回答待ち(レビュー): <見る物>` になる。待つ間、レビューに依らない作業は続けてよい。
   - PR の URL は `gh pr create` の答えから写す。`roster ask review`・`roster watch pr`・`roster watch main`・`roster pr merge`・`roster report merged`・`roster report doc-fix` は、名指した PR の head の branch が `<課題の Key を小文字に>/` でも外へ書く名の頭（下の「共有の環境」の「ローカルの課題の字を外へ写さない」。対の課題は `<頭>/`（子の `<頭>/sub-` は除く）、対の子は `<頭>/sub-<印>-`）でも始まらず、題にも課題の Key が無い時と、状態が合わない時（merge 済みの PR にレビューを頼む など）は、止めて、自分の物らしい開いた PR を出す（t-6ruy。台帳 #759・#808・#848・#849・#868）。出た PR を確かめて打ち直す。正しく別の PR を名指す時（Tech Lead メンバーの受け持ち・頼まれて見張る PR など）だけ `--not-mine "<訳>"` を付ける。
2. **見て返す**（Staff Engineer メンバー）: レビューのページを置き（`roster page put <file> --kind review`。課題の Key の folder に入る）、`roster report review` で返す。【review】が、頼んだ課題のメンバーへじかに届き、課題があれば「レビュー」の記録が書かれる（Jira の課題では、Codex CLI で動くメンバーは記録を書かず、頼んだメンバーの次の記録に判定の行が載る。上の「記録」）。
3. **扱う**（課題のメンバー）: レビューのページを読み、指摘を自分で確かめてから扱う。

| 判定 | 意味 | 課題のメンバーのすること |
|---|---|---|
| Approved（`approve`） | 問題なし。このまま進めてよい | 進む |
| Concerns（`concerns`） | 気になる所あり。直した方がよい所がある | 指摘ごとに、直す・直さない（訳）を決めて進む |
| Needs changes（`reject`） | 直しが要る。このまま進めると害がある | 直して、見直しを頼む（もう 1 度 `roster ask review`）。受けないなら、自分で決めずに TPM メンバーに上げる（下） |
| Not assessed（`not-assessed`） | 判じられない。材料が足りない・読めない | 足りない物を足して、頼み直す |

- 判定の字は、日本語の文の中でも英語のまま書く（メッセージ・課題の記録・lightboard の画面も同じ字）。前の字は「よい」「気になる所あり」「直すべき」「見られなかった」（2026-12-25 まで。それまでのメッセージ・記録・ページには前の字が残る）。

- **レビューは助言で、課題のメンバーを縛らない。** 受けるか・直すかは課題のメンバーが決める。
- **意見がぶつかった時だけ、TPM メンバーに上げる。** 課題のメンバーが「Needs changes」を受けない時は、自分で決めず、`roster ask tpm "<受けない訳・案とお勧め>" --waiting-for "<何を>" --review <頼みの番号>` で上げる（TPM メンバーは判定を受け取っていないので、命令がレビューのページの URL を本文に足し、上げたことを頼みの記録に残す。`--review` が受けるのは、自分の課題の、判定が「Needs changes」の頼みだけ）。決まるまで、その PR は merge しない。TPM メンバーは、依頼書と HUMAN の言葉で決まる物は自分で決め、範囲・優先・設計の好みは HUMAN に聞く。レビューのメンバーに伝えることがあれば、TPM メンバーが `roster notify <課題の Key>.staff` で伝える（repo のメンバーの頼みなら、見たのは Tech Lead メンバーなので `roster notify <課題の Key>`）。
- **Staff Engineer メンバーは、直さない・決めない。** repo・PR・ページを変えず、merge もしない（書き込みと `git`・`gh` の変える命令は guard が止める）。merge するのは、今までどおり課題のメンバー。**じかに届くのは、頼みと判定だけ。**そのほかのこと（見る物が読めない・依頼書が足りない）を、課題のメンバーにじかに聞く道は無い: 判定「Not assessed」で返すか、`roster ask tpm` で TPM メンバーに送る。
- **分けた課題では**: repo のメンバーの計画と PR は、その課題の Tech Lead メンバーが見る（repo のメンバーの `roster ask review` が、Tech Lead メンバーへじかに届く。Staff Engineer メンバーは起こさない）。Tech Lead メンバーは、自分の計画と境の取り決めに照らして見て、Staff Engineer メンバーと同じ `roster report review` で返す（返していない頼みがいくつもある時は、`--review <番号>` で名指して返す）。Tech Lead メンバーも、レビューでは直さない（直すのは頼んだメンバー。merge するのも頼んだメンバー）。Tech Lead メンバー自身の計画と PR は、Staff Engineer メンバーが見る。「Needs changes」を受けない時に TPM メンバーへ上げるのは、どちらも同じ。
- **いつ頼むか**: **PR は、全て merge の前に頼む**（文書の食い違いだけを直す PR・Dependabot の PR も。例外は無い）。計画・提案は、置く前に、課題のメンバーが要ると見たら頼む（設計の判断がある・戻しにくい・広く触る、など）。**依頼書に「レビューを受ける」とあれば、計画・提案も必ず頼む。**
- **merge は `roster pr merge <PR の URL> [--merge|--squash|--rebase]` か `roster ship <PR の URL> [--merge|--squash|--rebase]` で打つ**（ほかの道で merge しない。方法の旗は、repo が方法を 1 つだけ許すなら要らない。いくつも許す repo と、許す方法を読めない時は要り、無いと merge せずに 1 で終わる。`roster ship` は、PR の CI が全て通った時だけ、同じ確かめをしてから merge し、main の workflow を待つ）。命令は、その PR のいちばん新しい判定が「Approved」「Concerns」（「Needs changes」は TPM メンバーが `roster review allow` で通した時だけ）で、レビューのメンバーが見た commit が今の head と同じ時だけ merge する。判定が届くまで merge しない。**判定の後に commit を足したら（直し・rebase も）、見直しを頼み、返ってから merge する**（直しや rebase だけなら `--light` で足りる。依頼書に、前に見た commit からの差分を見る 1 行が載る）。
- **まとめて頼む・軽く頼む**: 同じ時に出した PR は、`--url` をいくつも書いて 1 度に頼める（PR だけ。ページと混ぜない。頼みは PR ごとに 1 件で、判定も PR ごとに返ることがある）。バージョンを上げる変更・CHANGELOG・文書・lock だけの差分は、`--light` で軽い見方を頼める。
- **上げた「Needs changes」が決まったら**: TPM メンバー（か HUMAN）が `roster review allow <頼みの番号> --note "<決めたこと>"` で記録し（受けずに進めると決めた時）、レビューのページの「上げた」も「決まった」になる。その後に、課題のメンバーが `roster pr merge` で merge する。
- **残す**: 課題のメンバーは、成果のページ（計画・結果）に「レビュー: 誰が・判定・どう扱ったか」を必ず書く（レビューのページの URL を添える）。計画・提案で頼まなかった時は「レビュー: 無し」と書く。【merged】【doc-fix】の本文には、命令がその PR の頼みの番号・判定を載せる。TPM メンバーと HUMAN は、メッセージを受けなくても、この行・課題の記録・置き場のレビューのページ・`roster review list` でレビューを見られる。
- 頼んだ回数・判定・TPM メンバーに上げた数は、命令が記録する。`roster review list [--key <Key>]` で読める（この記録も、roster を動かす環境の外に写さない）。
- **メンバーを起こす・閉じる**: 起こすのは `roster ask review`（課題のメンバーの命令）。Staff Engineer メンバーの model と effort は、設定（`.claude/roles/config.jsonc` の `staff-engineer`）で決まる。Staff Engineer メンバーを動かす CLI（Claude Code か Codex CLI）は、TPM メンバーが `roster review cli <課題の Key> codex|claude` で課題ごとに名指せる（無ければ設定の `staff-engineer.cli`、それも無ければ Claude Code。メンバーは打てない。Codex の置き場が揃っていなければ、起こさずに止まる。Codex の 5 時間の枠か 1 週の枠が 80% 以上なら、その回は Claude Code で起こし、起こした命令の出力に 1 行で出る）。起こしたメンバーが名乗らない時は、課題のメンバーが `roster ask tpm` で知らせる。Codex CLI のメンバーが枠切れ（`usage_limit_exceeded`）で止まった時は、TPM メンバーの側の命令（名乗る時・メンバーへ送った後）と次の `roster ask review` が見つけて、Claude Code で起こし直す（Codex は誤りの turn で手を止めた時の hook を呼ばないので、メンバーからは知らせが来ない。台帳に書かれる）。Claude Code で動くメンバー（どの役割も）が利用の枠・credits の切れで止まった時と、Claude Code が model を自分で替えた時（`model_consent_fallback`）も、Claude Code は手を止めた時の知らせを出さないので、TPM メンバー・Director の側の命令（名乗る時・送る時）が会話の記録の終わりを読んで見つけ、台帳に書いて命令の出力に出す（起こし直さない。決めるのは HUMAN。AI-131）。`roster ask review` は、Codex の枠が 80% 以上で渡した頼みが残っていない時も、居る Codex のメンバーを閉じて Claude Code で起こし直す。返っていない頼みがあるのにメンバーが落ちた時は、次の `roster ask review` が起こし直す（TPM メンバーも起こし直せる: 居場所が残っていれば `roster close <課題の Key>.staff` で閉じてから、`roster assign <課題の Key> --role staff-engineer`）。Staff Engineer メンバーは、TPM メンバーが課題のメンバーを `roster close` で閉じる時に、一緒に閉じる（先に閉じるなら、TPM メンバーが `roster close <課題の Key>.staff`。課題のメンバーは `roster ask tpm` で頼む）。Staff Engineer メンバーに【dismiss】は送らず、Staff Engineer メンバーは【end】を返さない。

## 文言の確認

前の名: 「文言の確かめ」「文言の門」（2027-01-02 に「文言の確認」「文言の merge 条件」に替えた。命令の名とオプションは替えていない）。

PR の文言（自然な日本語か・専門用語を正しく使っているか）を見るのは、Managing Editor（組織に 1 人。名簿の Key は `managing-editor`、skill `/managing-editor`）。文言の方針は HUMAN から Managing Editor がじかに受け、状態の folder の `wording/policy.md` に書く（書けるのは Managing Editor の主の会話だけ。語の定義は用語集のまま）。Managing Editor は、依頼ごとに読むだけのサブエージェント（skill `wording-check`）を起こして確かめ、判定を返す。**起こすのは HUMAN の `roster editor start` だけ**で、TPM メンバー・Director・メンバーは起こさない・閉じない。

1. **頼む**（課題のメンバー）: PR を出したら、`roster ask wording --url <PR の URL>`。命令が PR の head を読み、その head の差分（PR の本文と、見る file の足した行）を file に書いて、【ask-wording】を Managing Editor へじかに送る。
   - **見直し**: 判定の後に commit を足したら、もう 1 度打つ。file の字も PR の本文も前の判定の時と同じ（rebase だけ）なら、前の判定を引き継ぎ、Managing Editor を通さない。file の字が替われば、前の head からの差分だけを渡す（main を取り込んで入ったほかの PR の字は、命令が除き、除いた file と行の数を差分の頭に書く。local-112）。PR の本文だけを直した時は、本文だけを渡す（本文も文言の確認で見るので、直したら打ち直す）。返る前に head が替われば、前の依頼を「替わった」と記録して新しい依頼を出す（同じ head なら断る）。
   - **対象外**: 見る字が無い PR（足した行が lock・画像・バージョンの字だけ）は、対象外と記録し、Managing Editor を通さない（PR の本文も見ない）。GitHub が差分の字を返さない file が在る PR と、file の数が GitHub の上限に達した PR は、対象外にしない。
   - **取り直し**: compare が差分の字を返さない file（1 行が長い大きな文書など）が在れば、命令が同じ範囲（base...head、見直しなら前の head...head）の compare を diff の形（`gh pr diff` と同じ字）で 1 度取り、その file の字を埋めて渡す。diff の形も字を返さない（GitHub の上限を越えた）file だけが「見ない file」に残り、Managing Editor が Not assessed を返す（local-112）。
   - Managing Editor が起きていなければ、依頼は残り（起きた時の名乗りで渡る）、班の TPM メンバーへ【note】で知らせが行く。
2. **見て返す**（Managing Editor）: 判定のページを置き、`roster report wording` で返す。判定は「レビュー」と同じ 4 つ（Approved・Concerns・Needs changes・Not assessed）。判定と、判定が見た head が記録に残る（課題管理の課題には書かない。判定のページと `roster wording list` で見る）。
3. **扱う**（課題のメンバー）: 判定のページを読み、指摘を自分で確かめてから扱う。Needs changes は直して見直しを頼む。**受けない時は、自分で決めず、`roster ask tpm "<受けない訳・案とお勧め>" --waiting-for "<何を>" --wording <依頼の番号>` で上げる**（命令が依頼の番号・判定・判定のページ・PR を本文に足し、上げたことを依頼の記録に残す。`--wording` が受けるのは、自分の課題の、判定が Needs changes の依頼だけ。TPM メンバー → Director（`roster ask director`）→ Managing Editor（【ask-editor】）と上がる。横の道は作らない）。決まるまで、その PR は merge しない。Managing Editor が訳を受ければ `roster wording allow` で通す。

**文言の merge 条件**: merge 条件が入っている間は、`roster pr merge`・`roster ship` が、その PR のいちばん新しい文言の確認の依頼を見る。依頼が無い・判定がまだ・Not assessed・Needs changes・判定が見た head と今の head が違う PR は、merge しない（Approved・Concerns・対象外・allow の記録なら通す）。

- merge 条件を入れる・切る: `roster wording gate on|off|show`（状態の folder の `wording/gate.jsonc`。組織の全ての班に効く）。既定は切れている。替えるのは、HUMAN が自分の terminal で `--human "<言葉>"`、か Managing Editor が HUMAN の言葉を `--note` に添えて。
- 判定を待たずに通す: `roster wording allow <依頼の番号>`（Managing Editor の `--note "<訳>"`、か HUMAN の terminal の `--human "<言葉>"`）。その依頼の head にだけ効き、後に commit が入れば、また止まる。通した依頼も、判定が無ければ「返していない」に残り、Managing Editor が後で字を見る。頼んだメンバーへの知らせは無い（`roster wording list` か merge の打ち直しで見る）。
- `roster wording allow` と `roster wording gate on|off` を、課題のメンバー・TPM メンバー・Director が打つと guard が止める（`ROSTER_RAW=1` でも外れない）。
- 一覧: `roster wording list [--open]`（番号・判定・PR・頼んだメンバー・差分の file）。

## 連携の 3 つの形

メンバーどうしの連携は、次の 3 つの形でする（考えは [Claude-Code-Game-Studios](https://github.com/Donchitos/Claude-Code-Game-Studios) の連携の決まり Vertical Delegation・Horizontal Consultation・Conflict Resolution から借りた。字は写していない）。

| 形 | 誰と誰 | どの道 |
|---|---|---|
| 縦に任せる | HUMAN → TPM メンバー → メンバー（分けた課題では、Tech Lead メンバー → repo のメンバーが続く。組織（設定の欄 `org` が真の project）では、HUMAN と班の TPM メンバーの間に Director（組織の上の TPM 側の行。skill `/director`）が入り、班の TPM メンバーと Director の間は【ask-director】【instruct】などの Director との道） | 依頼書と【brief】。成果は【done】で戻る。段を飛ばさない（メンバーは HUMAN に直接聞かない。TPM メンバーは repo を調べず、実装しない。repo のメンバーは、Tech Lead メンバーを飛ばして HUMAN への確認を送らない） |
| 横に相談する | 課題のメンバー ⇄ その課題の Staff Engineer メンバー（repo のメンバーのレビューは、Tech Lead メンバーが見る） | 【ask-review】と【review】が、TPM メンバーを通らずじかに届く。答えは助言で、相手を縛らない（上の「レビュー」） |
| 食い違いを上げる | 課題のメンバー → TPM メンバー →（要れば）HUMAN | 助言を受けない時は自分で決めず、`roster ask tpm --review <番号>` で上げる。決まるまで、ぶつかる所は進めない |
| 文言を確かめる | 課題のメンバー ⇄ Managing Editor（組織に 1 人） | 【ask-wording】と【wording】がじかに届く。判定を受けない時は、`roster ask tpm --wording <番号>` で TPM メンバー → Director → Managing Editor（【ask-editor】）と上げる（上の「文言の確認」） |

別の課題のメンバーどうし・DevOps Engineer メンバーとの横の道は無い（TPM メンバーを通る。【ask-tpm】【ask-devops】）。同じ課題の repo のメンバーどうしも、じかには話さない（Tech Lead メンバーを通る。【ask-lead】）。

## 課題を読む

課題の Key が Jira（`AI-12`）か GitHub の Issue（`gh-12`）の形なら、課題の題・状態・本文・コメントを `roster issue view <Key>` で読む。対の課題（上の「記録」）は、課題管理の課題の Jira・GitHub の Key で読む（`roster hello` の `課題の中身:` の行がその Key を出す）。ローカルの課題（`local-12`）も `roster issue view` で local-issues の題・状態・本文を読める（コメントは無い）。

- その Key の道具を宣言した設定が無い project でも読める（設定の `tracker` は `roster` の命令が課題に記録を書くかを決めるだけで、課題は Key の形で道具を選んで読む）。
- `roster hello` が `課題の中身:` の行を返したら、依頼書と一緒に読む。依頼書に Jira や GitHub の URL しか無くても、まずこれで読む。
- 読めなければ、出た誤りのとおりに Key と道具の認証を確かめる。認証が無ければ `roster ask tpm` で、HUMAN に login を頼むことを送る。
- `t-` の Key（前の決まりの Key。今動いている課題だけに残る）には課題管理の課題が無い。中身は依頼書にある。
- **Codex CLI で動くメンバー**の `roster issue view` は、Jira の課題では道具（acli）を呼ばず、頼む側が囲いの外で読んで置いた写しを出す（1 行目に `写し: <読んだ時刻> に読んだ物`。今の中身ではない）。写しは、レビューを頼むたびに置き直される。写しの無い Key は読めない（要るなら、判定「Not assessed」で返すか `roster ask tpm`）。GitHub の Issue は、今までどおり読む。
- 課題の写し: Key が読める形なら、`roster assign` が振るたびに課題を読み、写しのページ（`issue-<番号>.html`）を置く。`roster hello` と【brief】が `課題の写し: <URL>` を返したら、依頼書と一緒に読む（振ったときの中身。新しい中身は `roster issue view`）。読めないまま振られたら `課題の写し: 無し（<訳>）` と出る。

### Jira の課題の欄を書く

依頼書が課題の欄を変えることを求めたとき、`acli` に命令の無い欄（コンポーネントなど）は、claude.ai の Atlassian の connector（`mcp__claude_ai_Atlassian_Rovo__editJiraIssue`）で書く。HUMAN の画面の手に回す前に、まず connector で書けるかを当たる。

| connector で書いてよい | connector で書かない（`roster` の命令で書く） |
|---|---|
| 依頼書が変えることを求めた課題の欄: コンポーネント・ラベル・題・本文など | コメント（記録は `roster report …`・`roster ask human` が書く） |
| | 状態を進める（進行中にするのは `roster assign`、済みにするのは `roster report end`・`roster issue close` だけ） |
| TPM メンバーが課題を作る（たまに落ちる試験を振る時。`/tpm` の「たまに落ちる試験を振る」） | |

- guard は shell の命令（Bash・Monitor）だけを見るので、connector のコメントや状態を進める道具は止めない。止められなくても使わない（使うと記録と状態が抜ける）。
- 書いたら、1 件ずつ `roster issue view <Key>` か connector で読み戻して確かめる。
- connector がつながっていなければ（道具が `/mcp` で認証するようにと返したら）、`roster ask tpm` で HUMAN に認証を頼む。認証は 1 度すれば、ほかのメンバーの session でも使える。
- スペースを作る・課題を別のスペースへ移す・コンポーネントを作るなど、`acli` にも connector にも道具の無い操作は、HUMAN の画面の手になる。手順のページでは、移すと変わる Key でなく、題か古い Key の検索で課題を指す。

## ページ

依頼書・確認・提案・計画・結果・監査は、HTML の file に書いて、roster と同じ host の中の置き場（`127.0.0.1` の artifact-shelf。ページを DB に持つサーバーで、起こすのは DevOps Engineer メンバー）に置く。置いた物を「ページ」と言う。Artifact tool（publish・read・open）は、依頼書と成果には使わない。

- 置く: `roster page put <file> --kind <brief|confirm|proposal|plan|result|review|audit|finding|issue>`（`review` は Staff Engineer メンバーのレビューのページ。`audit` は監査のまとめ、`finding` は勧告ごとの詳細で、どちらも Auditor が置く）。メンバーの Key は今の課題の Key。TPM メンバーは `--key <Key>` を付ける。出た `URL:` を、`roster assign --brief`・`roster ask human --url`・`roster report done --url` に書く。番号は置き場が決める。同じ種類を置き直すと次の番号になり、前のバージョンは残る。置いたメンバーの役割と居場所の宛先も、置き場が覚える。
- 読む: `roster page path <URL>` で file の path にして Read tool で読む（roster を動かす環境の控えの path。控えに無ければ置き場から取る。前の置き場の `8800` の URL も読める）。レビューで読む時は `--review` を付ける（図の SVG を下書きの字に替えた写しの path が 1 行目に、元のページの path が次に出る）。
- 時系列のページ（種類は `timeline`）は、`roster incident timeline` が state の記録から作って置く（下の「思わぬ出来事」）。手では置かない。
- 探す: `roster page list`（今の project の新しい順）。`--key <Key>`・`--role <役割>`・`--workspace <宛先>`・`--kind <種類>`・`--q <語>`・`--reply <waiting|answered>`（返事の状態）・`--on <human|review|tpm>`（`--reply` の待ちの相手。既定は HUMAN）で絞り、`--json` で記録を出す。HUMAN は、ページの一覧（lightboard の `http://127.0.0.1:8803/pages/`）で同じように絞って見る。
- 開く: ページは自動では開かない（`roster ask human`・`roster report done` も開かない）。HUMAN は、ページの一覧（lightboard の `http://127.0.0.1:8803/pages/`）を 1 つ開いておき、新着の印で気づいて読む。その場で開いて人に見せる時だけ `roster show <URL>`。
- 返事の状態: HUMAN の返事が要るページ（確認のページ）には、置き場が「返事待ち」「答えた」の状態を持つ。**メンバーは手で書かない。**`roster ask human` が、送った確認のページを返事待ちにし、TPM メンバーの `roster answer` が答えたにする。HUMAN は、lightboard のページの一覧の「返事待ち N 件」と行の印で、返事が要るページを見分ける。
  - 置いただけの確認のページには印が付かない。`roster ask human` で送って初めて返事待ちになる。
  - 前の確認を置き換える確認（計画を直して「進むか」を聞き直すなど）は、`roster ask human --supersede <古い確認の URL>` で送る。送った後、古い確認の返事待ちが外れる（同じ Key の返事待ちの確認だけを受け、別の Key・答え済み・送っていない確認は送る前に断る）。
  - `roster answer` は、その Key の返事待ちのページが 1 枚なら、それを答えたにする。2 枚以上ある時は、送る前に止まって URL を並べるので、どのページへの答えかを `--url <確認の URL>`（何度でも）で書くか、全てへの答えなら `--all` を付けて打ち直す。いくつも答えた時は、答えを載せた【answer】（いちばん古い【ask-human】への返事）のほかに、ほかの【ask-human】ごとに「同じ時に送った【answer】に載せたとおり」の短い【answer】が届く（確認ごとの問いを閉じるため。t-xs78）。`--reply-to` を名指した時は、名指した問いへの 1 通だけ。
  - 置き場が応えない時は、印は付かないが、メッセージは送られる（`置き場の印: 付けていない` と出る）。`roster ask devops` で知らせる（TPM メンバーは、DevOps Engineer メンバーに振る）。
  - 手で直すのは TPM メンバーだけ: `roster page reply <URL>… --waiting|--answered`。`roster answer` を通らずに済んだ確認（取り下げた・次の依頼書で答えた）を答えたにする時と、置き場が応えない間に送った確認を返事待ちにする時に使う。`roster dismiss` は、その Key に返事待ちのページが残っていれば URL を出す。メンバーは `roster ask tpm` で頼む。
- レビューの印: 置き場は、返事待ちの相手も持つ（HUMAN・レビューのメンバー・TPM メンバー）。**メンバーは手で書かない。**命令が書き、HUMAN の「返事待ち N 件」と `roster answer` の数には入らない。置き場に写すのは、判定の語・見た物の URL・時刻だけ（見てほしい所・判定の一言は写さない）。
  - `roster ask review`（と、メンバーの起こし直し）が、レビューの依頼書に見る物を書いて「レビュー待ち」にする（置き換えた前の依頼書の待ちは外す）。`roster report review` が、レビューのページに判定と見た物を書き、依頼書を「レビュー済み」にする。lightboard のページの一覧は、行に判定の印と「見た物:」の link を、見られたページの行に「レビュー: review-N 判定」を出す。
  - `roster ask tpm --review <番号>` が、レビューのページを「上げた」（TPM メンバーの返事待ち）にする。TPM メンバーは、決めたら `roster page reply <レビューのページの URL> --answered --on tpm` で「決まった」にする。今の上げた件は `roster page list --reply waiting --on tpm`。
  - 手で直す時（置き場が応えない間に送った頼みなど）は、`roster page reply` に `--on review` か `--on tpm` を付ける（付けないと HUMAN の返事待ちになる）。
- 消す: **消してよいのは TPM メンバーだけ**（戻せない。Auditor が置いたページは、HUMAN の言葉を添えなければ TPM メンバーも消せない。上の「監査」）。試しに置いた・置き間違えたページは、メンバーは自分で消さず、`roster ask tpm` で URL と訳を送って頼む（メンバーの居場所からの `roster page delete` と、置き場に消す要求を直に送る `curl`、置き場の CLI の `artifact-shelf page delete` は止まる）。TPM メンバーは `roster page delete <URL>…`（Key ごとなら `--key <Key>`、project ごとなら `--project <名>`。その Key・project の file も一緒に消える）で消す物を見て、`--yes` を付けて消す。控えの file も消える。消したページの URL は 410 を返し、その番号は 2 度使われない。
- 送り手: project に castlist の設定があれば、`roster page put`・`roster file put` は、自分の session を指す付随する id を付けて置く（置き場が castlist に聞き、ページと file の記録に送り手として残す。メンバーは何も足さない）。置き場が断ると、ページも file も置かれていない（`roster` は送り直さない）。
  - 「castlist に送り手を聞けませんでした（503）」: 置き場が castlist に届かない。castlist が起きてから打ち直す（止まっていれば、下の「セッションの台帳」のとおり guard も止まる）。castlist が起きているのに続く時は、`roster report incident` で台帳に挙げる。
  - 「castlist に登録が無いと、置き場が答えました（400）」: この session が castlist にまだ無い。session は guard が Bash・Monitor の前に登録するので、打ち直す。続く時は `roster report incident` で台帳に挙げる。
- 置き場が応えなければ、ページは置けない（`roster page put` が止まる。番号を置き場が決めるため）。控えにあるページは読める。`roster ask devops --what "置き場（artifact-shelf）を起こす" --why "<何が置けないか>"` で頼む。自分では container を起こさない。
- 図: HUMAN が読むページには、下の図を入れる。描く図はページの中に inline の SVG で描く（file に上げない。字で描くので、画面の写しのような写り込みが無い）。file で上げるのは画面の写しだけ。ひな形と描き方は、この folder の `figures.md`。

  | ページ | 入れる図 |
  |---|---|
  | 確認 | 項目ごとに、選ぶ問いの木を 1 つ（HUMAN が答えれば選択肢が決まる問いを 1〜2 つ並べ、書き手の見立ての道を色で示す）。性質の比べは表に任せる。HUMAN が答えて選びが決まる問いが無い項目（2 択で違いが 1 つ・違いが技術の差だけ、など）は図を入れず、訳を 1 行 |
  | 提案 | 案を選ぶ問いの木（確認と同じ形）。案がどこに効くか・何を変えるかの図（Archify で描く。下の「図の種類」） |
  | 計画 | 今と後（前と後）か、段の流れ（どちらも Archify で描く。下の「図の種類」） |
  | 結果 | 変えた所の前と後（Archify で描く。下の「図の種類」）。画面を変えたなら、画面の写しを `roster file put` で上げる |
  | 監査のまとめ（`audit`） | 指摘の数の推移と、勧告ごとの並べ（`figures.md` の「5. 並べ」） |
  | 勧告の詳細（`finding`） | その勧告の件の日ごとの数（`figures.md` の「4. 数の棒」） |
  | 依頼書 | 要る所だけ（読むのはメンバー） |

  - 図の種類は、読む人の問いで選び（`figures.md` の「6. Archify で描く」の表。流れ図・時系列・時間割・やりとり・状態・置き場所）、Archify で描く。迷ったら流れ図。図を足すのでなく、合わない流れ図や長い表を置き換える。
  - 図を入れないページには、入れない訳を頭に 1 行書く（例: 「図: 無し。変えたのは文 1 行だけ」）。
  - 図の中の字は SVG の text で書き（画像の中の字にしない）、`role="img"` と `aria-label` を付ける。色は明るい画面と暗い画面の両方で読めるように、ひな形の色の変数を使う。Archify で描く図は、`roster figure embed` がこの形に整えて埋める（書き手は図の下書きを書き、`roster figure draft` が JSON にし、Haiku で動く skill `figure-fix`（agent type figure-fixer）が 文書の図の写しを見て位置を直す。字は、箱・相手・状態の名が 13px、補いと線の字が 10px、時系列・時間割なら 13px）。
- file（画像・PDF・字の file）: ページに付ける画面の写し・図・log は、置き場に上げて、ページから相対で参照する。受けるのは png・jpg・jpeg・gif・webp・pdf・txt・log・md・csv・json で、1 つ 16 MiB まで（動画・HTML・SVG は受けない）。
  - 上げる: `roster file put <file> --reviewed`（TPM メンバーは `--key <Key>` も）。画像と PDF は、上げる前に Read tool で見て、token・鍵・個人の情報・ほかの人の画面・roster を動かす環境の path が写っていないか確かめる（`--reviewed` が無いと止まる）。字の file は秘密の形を走査し、当たれば行の番号を出して止まる。置き場での名は元の名から作り（`--name <語>.<拡張子>` で替えられる）、番号は置き場が付ける。同じ名で上げ直すと次の番号になり、前の物は残る。
  - ページには、出た `ページからの参照:` の形で相対に書く（同じ Key なら `<img src="files/<語>-<n>.<拡張子>">`、別の Key なら `../<Key>/files/…`）。置き場でも控えでも同じ形で開く。
  - 読む: `roster file path <URL>` で file の path にして Read tool で読む。`roster page path` も、ページが参照する file を控えに写し、`参照の file:` の行に path を出す。探すのは `roster file list`。
  - 消す: ページと同じく TPM メンバーだけ。メンバーは `roster ask tpm` で URL と訳を送って頼む（秘密を上げてしまった時は、すぐ）。TPM メンバーは `roster file delete <URL>…` で消す物と、それを参照しているページを見て、`--yes` を付けて消す。
  - 「置き場が、この roster の呼ぶ操作を持たない」と出たら（ページも file も同じ）、`roster ask devops` で置き場を `.artifact-shelf-version` のバージョンで起こし直すよう頼む。

## HUMAN に確かめる

文書やコメントの食い違い**以外**で HUMAN に決めてほしいことは、確認のページに書いて【ask-human】で送る。課題管理の課題があってもなくても同じ。

1. 確認のページを HTML の file に書く。項目ごとに、背景・選択肢・お勧めとその訳を書き、選択肢を表に、選ぶ時の問い（HUMAN が答えれば決まる物）を図にする（図は上の「ページ」の図の項）。
2. `roster page put <file> --kind confirm` で置く（上の「ページ」）。
3. 出た URL で `roster ask human --url <URL> --item "<項目の題>" … --waiting-for "<何を>"` を打つ。TPM メンバーに【ask-human】が行き、状態が `回答待ち(HUMAN): <何を>` になり、置き場の確認のページが返事待ちになる（上の「ページ」の返事の状態）。**前の確認（まだ返事待ちの物）を置き換えるなら、必ず `--supersede <古い確認の URL>` で名指す**（何度でも）。名指した確認の返事待ちが外れる。名指さないと、答える要の無い確認が HUMAN の画面の「返事待ち」に残り続ける（2026-11-22 の t-23zs の confirm-14）。
4. 答えは【answer】で来る。

- **HUMAN に terminal で roster の命令を打ってもらう手順**（`roster task allow-owners`・`raise`・`roster setup` など）は、「Claude Code の外の terminal で打つ」と書き、PATH に `roster` が無い時の道（`realpath "$(command -v roster)"` で出た `…/cli/bin/roster` の絶対の道）を添える（HUMAN の terminal の PATH に roster が無いことがある。2026-12-27 の AI-119 confirm-6 で `command not found: roster` になった）。

## 文書の食い違い

文書やコメントの食い違いを見つけた時にすることは、メンバーと repo で違う。**repo ごとに、`roster hello` の「文書の食い違い」の行に従う**（直す・挙げるだけ。設定の欄 `on-doc-mismatch` で決まり、書いていなければ挙げるだけ）。

| メンバー | すること |
|---|---|
| TPM メンバー | 自分で直さない。直すの repo の物は、課題として Software Engineer メンバーに回す（`/tpm` の 2）。挙げるだけの repo の物は、【done】に挙がった物を HUMAN への知らせに添えるだけ（HUMAN が直せと言った時だけ回す） |
| Staff Engineer メンバー | **直さない。**レビューのページの指摘に挙げる。直すのは、課題のメンバー。挙げるだけの repo の PR（依頼書の「文書の食い違い」の行で分かる）に、依頼に無い文書やコメントの直しが混ざっていたら「Needs changes」で挙げる（下の「作業の一部」に当たる物は除く） |
| Software Engineer メンバー・Tech Lead メンバー・DevOps Engineer メンバー・Sustaining Engineer メンバー | **直すの repo**: お勧めの直し方で直し、PR をレビュー（`roster ask review`。`--light` で足りる）と merge（`roster pr merge`）まで自分で進める（HUMAN の確認は要らない）。worktree で作業し、PR の題か本文に課題の Key を入れる。merge したら【doc-fix】で知らせ、成果のページにも一覧で載せる。**挙げるだけの repo**: 直さず、成果のページの「見つけた食い違い」の節に、file・今の文・コードの実際・お勧めの直し方を挙げ、【done】の要点に件数を書く |
| Auditor | **直さない。**監査のページの「見つけた食い違い」に、file・今の文・コードの実際・お勧めの直し方を挙げる。HUMAN が通せば、TPM メンバーが課題にして振る |

作業の一部との境は、変更の前か後かで決まる。

- その変更で正しくなくなる文（変更の前は合っていた文）を合わせるのは、どこにあっても作業の一部（例: 関数の既定を 10 から 20 に替える依頼で、README の「既定は 10」を 20 にする）。
- 変更の前から食い違っていた文は、同じ file・同じ行の近くでも、挙げるだけの repo では挙げるだけ（例: 触った関数の上の、前から古かった別の引数の説明）。

文書とコードが食い違うときは、コードの方に合わせる。

## 共有の環境

環境（container・サーバーなど）を変えてよいかは、project の設定に書いた手続きで決まる。`roster infra list` が環境と手続きを出す（組織の守りと project の folder の設定の宣言を合わせた物。直下の folder（clone）の宣言は読まない。どの folder で打った命令にも効く）。

| 手続き | 困る人 | 変えてよいメンバー | 先に要ること |
|---|---|---|---|
| 自由 | 自分だけ | どのメンバーも | 無し |
| TPM に相談 | 並べて動いているほかのメンバー | DevOps Engineer メンバーだけ | 【ask-tpm】で何が止まるかとお勧めを送り、答えを待つ |
| HUMAN の承認 | ほかの人・ほかのチーム | DevOps Engineer メンバーだけ | 【ask-human】で承認を取る。承認は時間を限って効く |
| HUMAN だけ | HUMAN が自分の手に取っておく物 | どのメンバーも打てない（TPM メンバー・DevOps Engineer メンバーも。承認も書けない） | 打ってほしい 1 行と訳を確認のページに書き、【ask-human】で送る。HUMAN が自分の terminal で直に打つ |

- 自分が変えてよくない環境は、自分では変えず【ask-devops】で TPM メンバーに送る。
- guard が実行の前に止めるのは、変えてよいメンバーでない手（「TPM に相談」「HUMAN の承認」で DevOps Engineer メンバーでない手）・承認の無い「HUMAN の承認」の手・「HUMAN だけ」の手。「TPM に相談」の【ask-tpm】は、DevOps Engineer メンバーが自分で踏む手順で、guard は相談したかを見ない（DevOps Engineer メンバーの手は通す）。止まったら、出た文のとおりに頼む（別の書き方で通そうとしない）。
- **持ち主**（t-sgnw）: `roster infra list` に「持ち主: <project>」と出る環境は、その project の DevOps Engineer メンバーだけが変えられる（共有の環境の持ち主は engineering。Director の project）。よその project の DevOps Engineer メンバーの手は、guard と `roster infra run`・`roster castlist upgrade` が断る（素の読むだけの命令 `container logs`・`inspect` などは通る。`roster infra run` と `roster castlist upgrade` は環境の名で判じるので、`-- container logs` や `--dry-run` の読むだけの手も断る）。よその DevOps Engineer メンバーは、【ask-devops】でなく `roster ask tpm` で自分の TPM メンバーに返し、TPM メンバーが `roster ask director` で頼む（持ち主が部下の project の時も、Director を通す。t-wr54）。急ぐのに Director か持ち主の DevOps Engineer メンバーが居ない時も、よその DevOps Engineer メンバーは打たない（持ち主の DevOps Engineer メンバーは Director が起こす。Director が居なければ、TPM メンバーが Director を起こす手だけを HUMAN に頼む。TPM メンバーの skill の Director の節）。
- **組織の守り**（local-13）: 共有の環境の守りの宣言の正は、組織の設定（Director の project の設定）。repo の宣言を足したら、`roster infra diff` で組織に足りない物を出し、出力を添えて `roster ask tpm` で頼む（TPM メンバーが `roster ask director` で持ち主の DevOps Engineer メンバーに回し、`roster infra adopt` で取り込む。取り込むまで、足した守りは組織の設定に入らない）。組織の設定と、組織の状態の folder の `infra-good.jsonc`・`infra-changes.jsonl`・`infra-history/` は、Edit・Write でも Bash でも書かない（持ち主の DevOps のほかは止まる）。
- 名を書かずに container を選ぶ命令（`--all`・`-a`・`$(…)`・xargs・変数・glob と、`system stop`・`prune`）は、共有の環境に全て当たるとみなして止まる（castlist にも当たるので、どのメンバーも打てない）。自分の使い捨ての container は、`container ls` で名を見て、名を書いて打つ。`container run` などの `--name`・`-v`・`--volume`・`--mount` の値も、変数・`$(…)` で渡すと共有の環境に全て当たるとみなして止まる（同じ行の代入も読まない）ので、名と volume は字で書く。共有の環境の container・volume の名を的にする命令は、宣言に無い動詞（`container exec`・`cp`・`commit`・`export` など）でも、変えてよいメンバーでなければ止まる（「TPM に相談」の環境の DevOps Engineer メンバーの手は、上のとおり通る）。状態を見るだけなら、読むだけの `logs`・`inspect`・`stats`・`ls`（volume は `inspect`・`ls`）を使う（通る）。
- process を止めるときは、`pgrep -fl '<型>'` で pid と command line を見て、当たった数を確かめてから、その数字を `kill <pid>` に書く。`pkill`・`killall` と pid を名指さない `kill`（`xargs kill`・`kill $(pgrep …)`）は打たない（guard が止める。macOS の `pkill` は後ろの旗も pattern に読み、2026-11-23 の朝（JST）にメンバーの session ごと 29 個を止めた。台帳 #89）。
- 手元で Chrome・Chromium（Chrome for Testing・chrome-headless-shell・Edge などを含む）を起こすのは `roster chrome` だけ: 読み込みの終わりで撮る撮り（`--screenshot`・`--dump-dom`）は `roster chrome run -- <Chrome の引数>`、頁を開いて待ってから撮る撮り（描き続ける画面・WebGPU の図）は `roster chrome shot [--wait <秒>] [--size <幅>x<高さ>]… -- <Chrome の旗>… <URL>…`（1 回 6 枚・5 分まで。写しの path が 1 枚 1 行で出る。2 分を越えうる撮りは Bash の run_in_background で打つ）、押す操作の要る CDP の撮りは `roster chrome start [--bin for-testing] -- <Chrome の引数>`（pid と CDP の URL が出る）、止めるのは `roster chrome stop <pid>`（使い終えたら自分で止める。`start` の物は、既定 10 分（`--minutes <分>` で 120 まで替える。長く使う撮り・e2e は起こす時に書く）の後に roster が止める。止め忘れの受けとして、閉じたメンバーの `start` の物は `roster close` が止め、2 時間を越えた物は TPM 側の見回りが台帳に書いて知らせる。t-qsn6・台帳 #2723）。命令が `--use-mock-keychain`・`--password-store=basic` などの旗を付け、profile を作って片付ける。旗を書き忘れると、Chrome が macOS の keychain を読もうとし、HUMAN の画面に keychain のパスワードを求めるダイアログが出る（2026-11-28 の t-wafb。台帳 #402・#403）。Chrome のバイナリを直に起こす命令と `open -a "Google Chrome"` は、旗があっても guard が止める。HUMAN に見せたいページは、Chrome で開かずに URL を報告に書く。puppeteer・playwright は 2 つの旗を既定で付けるので、e2e は今のまま流す（`ignoreDefaultArgs` は使わない）。
- 設定に書かれていない環境で、並べて動いているメンバーやほかの人が困りそうな物を変えるときも、先に【ask-tpm】を送る。
- **ローカルの課題の字を外へ写さない**（AI-119）: ローカルの課題（local-issues。`local-12` の番号の課題）の番号・題・中身を、会社の GitHub の repo（PR・Issue・commit の文・差分）と gist に書かない。言い替えて写すのもしない。guard と `roster push` が、外へ出す字を local-issues に照らし、出してよい owner の一覧に無い repo と gist で当たれば止める（うっかり止め。言い替え・browser・`curl` は止まらない）。止まったら、字を除いて打ち直す（commit なら作り直す）。**外へ書く名**（t-ga44）: git の branch の頭・PR の題・commit の題の頭には、`roster hello` が返す `外へ書く名:` の行の名を書く。対の課題は対の Jira・GitHub の Key（branch の頭は、Jira は小文字の `abc-12`、GitHub の Issue は `gh-12`）、対の子は親をたどった対の Key（branch は `<頭>/sub-<4 字の印>-<段>`。印は roster が作り、local の番号から作らない）。対が無ければ名簿の Key（`local-12`）で、社の repo には書けない（社の repo を触るなら `roster ask tpm`）。`roster push` が `local-12/…` の branch で止まったら、外へ書く名で作り直す手（`git branch -m <名>`）を頭に出す。local-issues が応えない間は、外へ出る命令を全て止める（訳と直し方が出る。`roster ask tpm` で知らせる。`git commit` と読むだけの命令は止まらない）。出してよい owner の一覧を変えるのは、HUMAN が自分の terminal で打つ `roster task allow-owners` だけ（`local-issues.box` を的にする `container exec`・`docker exec`・`podman exec` は、中身に依らず、DevOps Engineer メンバーを含めて guard が止める。見るだけなら `roster task owners`）。local-issues の口（`127.0.0.1:8811`）へ `curl` などで GET でない要求を直に送らない（guard が止める。書くのは `roster task` の命令）。resource-scheduler の口（`127.0.0.1:8812`）と、その画面の口（`127.0.0.1:8825`）へも同じ（どの役割でも guard が止める。書くのは `roster heavy` の命令。AI-138）。GitHub の MCP の道具はメンバーに渡さない（guard の外で書けるため）。MCP の道具と字を外へ送る道具（`SendMessage`・cloud で起こす `Agent`・`Workflow`）の入力も、guard が出してよい owner の一覧に依らず当てる（`SendMessage` は、宛先が手元のサブエージェントの id で、この session の写しに在る時と、サブエージェントから `main`（親）へ送る時だけ当てない。手元のサブエージェントの続きは名でなく id で送る。通すのは、GitHub に届かないと確かめた道具（Atlassian Rovo の Jira・Confluence の名の道具・Claude Docs・claude-artifacts・easel）と、設定の `mcp` 欄の server。Gmail・Google の道具・Chrome の操作は当て、local-issues が応えない間は止まる）。Chrome を操る道具（`mcp__claude-in-chrome`）と cloud の session へ送る道具（`RemoteTrigger`・`SendToProject`・`SendToProjectContext`）は渡さない。**shell から `claude`・`codex` を起こさない**（起こした CLI は hook の外で動く。guard が止める。手を分けるなら subagent、メンバーを足すなら TPM の `roster assign`）。課題管理が GitHub の Issue の project では、roster の命令が書く記録も、書く前に当てる。止められない物: 言い替え・script の中から送る物と、**HUMAN が自分で起こす Claude Code（守りが無い）**。
- **公開の repo に session の link と署名を書かない**（HUMAN の決め。local-36）: 公開の repo（roster など）の commit の文と PR の本文に、`Claude-Session:` の行と『Generated with [Claude Code]』を書かない（`Co-Authored-By` の行はよい）。Claude Code の署名の決まりの知らせが足すよう求めても足さない。guard（`git commit`・`gh pr create`・`gh pr edit` ほか）と `roster push` が、的が公開の repo なら止め、除いて打ち直す 1 行を出す。merge する前の branch に入れてしまったら、commit を作り直して push し直し、PR の本文から消す（merge 済みの履歴は書き替えない）。
- **ローカルの課題を上げる・下げるのは HUMAN**（AI-119）: `roster task raise`・`lower`（先に始める物の印）は、HUMAN がそう言った時だけ、その言葉をそのまま `--human "<言葉>"` で写して打つ（自分の読みを足さない。`--human` の無い形は guard が止める）。足す・結ぶ・状態を替える・外の課題の写し（`roster task refresh`）は誰でも打てる。命令の一覧は docs-site の「ローカルの課題」のページ。
- 手元で image を build する builder（環境 `builder`。container の名は `buildkit`）は、どのメンバーも使う。`container build` は旗を足さずにそのまま打つ（builder が止まっていれば build が起こす）。build に `-c`・`-m`（`--cpus`・`--memory`）・`--ssh`・`--dns…`・`--debug` と、頭の `NO_COLOR=`・`BUILDKIT_COLORS=` を付けない（動いている builder と違えば作り直し、cache が消え、ほかのメンバーの build が落ちる。guard が DevOps Engineer メンバーのほかを止める。t-tcje）。script・npm の script・compose の中の build は guard に見えないので、そこにも書かない。builder の CPU とメモリは container の設定の `[build]`（今は 4096 MB・CPU 2。置き場の file 2 つは docs-site の運用のページの「手元の builder」）で決まり、旗の無い build はその値を使う。container-compose で build する service には、同じ値を `deploy.resources.limits.memory` に書く（書かないと compose が 2048 MB を渡し、作り直す）。値を変える・旗が要る時は【ask-devops】（変えるのは DevOps Engineer メンバーで、設定の file 2 つと compose の値を、build の無い間に続けて揃える）。

### roster を動かす環境の負荷（CPU負荷が高い試し）

roster を動かす環境は 1 つで、どの project のメンバーもその上で動く。CPU負荷が高い試しが重なると load が上がり、連携の道具（その時は cmux）が答えなくなって、全てのメンバーの命令（レビューの判定・頼み）が止まる（2026-12-03 の夜。4 人のメンバーが同時に負荷の試しを流し、その環境（10 コア）の load が 166 まで上がった。台帳 #885〜#892）。CPU負荷が高い試しが問題になるかを判じるのは **DevOps Engineer メンバー**（HUMAN の決め。監査 3 の R20）。

- **CPU負荷が高い試し**: 負荷をかける試し（空回しの process を足す など）・同じ試験や e2e を 3 回より多く続けて回す・試験の並べの数を上げて流す・CPU負荷が高い build（Rust の release build・clippy の全体・image の build）。ふつうの `roster push` の確かめと、試験一式の 1 回は入れない（頼まずに流してよい。`roster push` の中で流れる確かめは、clippy や build でも頼まない）。push の確かめの重なりは `roster push` が自分で数えて待つ（確かめ 1 つの前ごとに見る。**cargo・vitest は環境で 1 本ずつ**: cargo の確かめは、ほかの cargo（test・clippy・build・check・run・doc・bench・nextest・install・llvm-cov・fuzz。ほかの push・`roster heavy run`・素の物のどれでも。`cargo run` は子に rustc・build script が居る間だけ）が 1 本でも流れていれば待ち、vitest の確かめも、ほかの vitest が 1 本でも流れていれば待つ。種の違う物（cargo の確かめと、ほかの vitest・Playwright）とは並ぶ。確かめの種は宣言の `run` の語から読む（`pnpm test` は vitest。script の中は読まないので、script の確かめは本数では待たない）。種に依らず、**1 分の load が 40 以上なら待つ**。設定で横の列（`"lane": "side"`）と書いた軽い確かめは、主の列と同じ時に流れる（確かめを流し始める時の load が 20 以上なら順に流す。重い種は横の列に書けないので、1 回の push が流す重い種は 1 本のまま。local-28）。push を待たせる印（`--holds-pushes`）の付いた他人の始まった割り当てが在っても待つ。どれも 30 秒おきに見直す。待ちは合わせて 60 分までで、過ぎたら終了コード 20（待たせている印の付いた割り当てのいつまでが 60 分より先なら、1 度だけそこまで延ばす。docs-site の運用のページの「push の前の確かめ」）。t-7pju・local-11（Director の線））。push は CPU の割り当てを取らないので、軽い割り当ての重なりの数え（2 つまで）には入らない。cargo・vitest・Playwright・image の build の種の確かめの回は、`roster heavy run` と同じ記録に「push の確かめ」として残る（種・長さ・始める前の load。`roster heavy runs` で読める。短い物の数・割り当ての回数・長さの覚えには入らない）。閉じ忘れの vitest（watch のまま残った物など）も数えられ、push を待たせうる。待つ行に出る pid で見つけ、自分の物なら止める（`kill <pid>`）。push の前に人の手で数えない（2026-12-26 の load 102・110 の後に置いた人の手の数えは、命令に移した）。
- **CPU負荷が高い試しの線**（DevOps Engineer メンバーの決め。監査 4 の R20）:
  - **使い捨ての container の中も数える**: `roster review run` などの container も、roster を動かす環境のコアを使う。中の繰り返し・clippy の全体・build にも、上の一覧をそのまま当てる（Staff Engineer メンバーのレビューの試しも同じ。台帳 #1546）。
  - **短い物は外す**: 1 回が 60 秒より短く終わる物（前に流した長さで見る）を、外した物を合わせて 30 分の間に 3 回までなら、CPU負荷が高い試しに入れない（差分だけの clippy・作り済みの上の短い release build・試験 file を名指した vitest の 1 回など。台帳 #1514・#1554）。数え方は命令の種を問わず、cargo・vitest・Playwright・gen の script などを合わせて 30 分に 3 回（種ごとに 3 回ではない。台帳 #2715）。共有の口（組織の project の設定の `heavy.shared-ports`。画面のサーバー・ページの置き場など）を開く撮り（`roster chrome run`・`start`）と、口に依らず全ての `roster chrome shot` も、この 30 分の数に入り、撮りの前の load を命令が見る（越えていれば `roster chrome` が起こさずに断り、待つか頼むかの 1 行を出す。`run`・`start` の file:// と一覧に無い手元の口は数えない。t-mjns。`shot` はどの頁も数える: 描き続ける頁を開いて待つ命令で、重さは口でなく開く頁で決まるから。local-102）。外した物も、流す前に 1 分の load を見て、20 以上なら流さない（CPU負荷が高い試しとして頼む。外した物は割り当ての記録に載らず、何人も重なりうるため）。長さ・30 分の数・load は `roster heavy run` が記録から見て判じる（下の「手で流す重い命令」。前の長さは同じ worktree の記録、vitest と worktree の内の target の cargo は同じ repo のほかの worktree の短い回からも引き継ぐ）。負荷をかける試し・並べの数を上げた流しは外さない。長さを知らない物（初めて流す物、前の回から lock・依存・toolchain・features を替えた後、clean の後、cache の無い所（新しい clone・別の container））も外さない。script は名でなく中身で判じる（中で `cargo build --release`・clippy・image の build をするなら、CPU負荷が高い build と見る。台帳 #1492）。
  - **割り当ての内の打ち直し**: CPU の割り当て（いつまで）の内なら、落ちて直した同じ試し（命令・規模・並べの数が割り当てた物と同じで、落ちた訳だけを直した物）を打ち直してよい（頼み直さない。50・80 の線はそのまま当たる。台帳 #1361）。違う試しを足す時・規模を替える時と、割り当てを越える時は頼み直す。割り当ては書いた中身・回数の内で使う（回数を越える時も、流す前に頼み直す）。CPU の割り当てで流した物は、命令ごとに流した数（打ち直しを含む）を残す: 割り当ての済み・止めたを知らせる時（下の「load の線」の、80 を越えて止めた時。ほかに依頼書が知らせを頼んだ時）はその知らせに、知らせない割り当て（早く終えて返した時・いつまでまで使い切った時）は、その課題の【done】か結果のページに書く。短い物の線で流した物は、割り当ての回数に数えず、別に「短い物: <命令> <数>」と書く。DevOps Engineer メンバーは、その数で割り当ての内かを判じるので、書かれていない数は判じられない（台帳 #2671）。DevOps Engineer メンバーは、割り当ての答えにも「命令ごとに流した数を残す（知らせるか【done】か結果のページに）」と添える。
  - **作り済みの上の差分**: `CARGO_TARGET_DIR` で worktree の外の共有の置き場の作り済みの target を使い回す build は、Cargo.lock の違いが workspace の中の自分の crate のバージョンの行だけで、依存の crate のバージョン・toolchain・features が同じなら、作り済みの上の差分と見る（組み直されるのは workspace の crate だけ）。branch を替えた後の 1 度目は長くなるので、1 度 4 分で見積もり、5 分を越えたら差分でないと見て止めて知らせる（2026-12-26 の t-nast。71〜112 秒の差分の build が branch を替えた 1 度目に 180 秒）。**worktree の外の target（共有の `CARGO_TARGET_DIR`）で build・試験・clippy を流す時は、流す前に自分の workspace の source を全て touch する**（worktree の根で `git ls-files -z | xargs -0 touch -c`。`-c` は、消して commit していない file を作らないため。依存の crate は組み直さず、自分の crate だけを組み直す）。cargo は自分の crate を組み直すかを source の更新時刻で決め、target の中の置き場は folder の path で分かれないので、touch しないと、別の worktree が先に組んだ物を使い、確かめた中身と違う物でうその落ちにもうその通りにもなる（台帳 #2626。git は変わった file だけを書くので、ほかの file は古い時刻のまま）。DevOps Engineer メンバーは、共有の target を使う割り当ての答えに「流す前に touch」と書く。**2 つ以上の worktree が使う target は、どの worktree の内にも置かない**（worktree の外の共有の置き場に置く。例 `<repo>-worktrees/target-shared`）。worktree の内の target（その worktree の `target/`）をほかの worktree に貸さない。借り手の touch（`roster push` は 7831bf7 から自分で打つ）は借り手だけを守り、target を内に持つ持ち主の worktree の build は、借り手が組んだ物を自分の物と見てうそになりうるため（t-7je3）。同じ外の target で、ほかの worktree の cargo が流れている時は、終わってから流す直前にもう 1 度 touch する（touch の後に相手の build に追い越されるため。docs-site の運用のページの「守るのは借りる側だけ」）。DevOps Engineer メンバーは、worktree の内の target を使い回す頼みには割り当てを置かず、外の置き場を使うように答える。
  - **手で流す重い命令は `roster heavy run -- <命令>` で打つ**（t-mjns）: push の外で手で流す cargo（test・clippy・build・check・run・doc・bench・nextest・install・llvm-cov・fuzz）・vitest（`npx vitest`・`pnpm test` など）・Playwright・image の build（`container build`・`docker build`・`docker buildx build`・`docker image build`・`docker compose build`・`docker compose up --build`・`docker-compose build`）・`wasm-pack build`・`trunk build`・`maturin build`・`maturin develop`・`--background` の Blender（下の「Blender」の項）と、repo の設定の `heavy.scripts` に並べた script は、素で打たずに命令を通す。命令が流す前に、自分の CPU の割り当て（在れば割り当ての内として流す）・短い物の線（前の回の長さ・30 分に 3 回・load 20）・load 50・ほかの同じ種の本数（手で流す cargo・vitest は同時に 1 本まで）を見て、通れば流し、始めと終わりを記録に残す（流した数は `roster heavy runs` で読める。人の手の数え・`pgrep` は要らない）。ほかの同じ種が流れていれば 30 秒おきに数え直して 10 分まで待ち（待つ行に相手の Key と命令か、pid と command line が出る）、空かなければ 75 で断る。**断りの訳の pid が自分の物（閉じ忘れの vitest・起こしたままの物）なら、pid を名指して止める**（`kill <pid>`）。組み終えて自分の binary を流しているだけの `cargo run`（起こしたままの server）は数えない（子に rustc・build script が居る間だけ数える。ps でも heavy run の記録でも、`roster push` の数えも同じ。heavy run の記録の回は、組み始める前の始まりから 30 秒の内も数える）。server は `roster heavy run -- cargo run …` で起こしてよい（長さは組んだ binary が起きるまでの秒で覚え、起きた後は server が 0 でなく終わっても組めた回と見る。組み始める前に止めた回は覚えない。組み終えた binary を直に起こしてもよい。binary を流すのは型に当たらない）。頭の代入は `roster heavy run` の前に書く（`CARGO_TARGET_DIR=… roster heavy run -- cargo test`。後ろに書いても子の env に移して受ける）。割り当てが無く短い物でもなければ 77 で断り、頼む 1 行を出す（`roster ask devops --heavy`）。**割り当てに種と回数の欄が在れば（t-mjns 段 2）、割り当ての回数（`--runs`。打ち直し・落ちた回・素で打った回も数え、撮りは数えない）か 30 分の回数（`--per30`。流す時刻からさかのぼる窓）を使い切った時は 76 で断る**（短い物の線にも回さない。30 分の回数なら次に流せる時刻が出る。続けるなら頼み直す）。割り当ての種の外の命令は、その割り当てが無いものとして短い物の線で判じ（通れば短い物として流れ、割り当ての回数に入らない）、当たらなければ 76（load だけの越えなら 75）。流した数と残りは `roster heavy runs` に「15 度の内 14・30 分の内 8/8」と出る。待つことがあるので、1 分を越えうる時は Bash の `run_in_background` で起こす。cargo には今までどおり `CARGO_BUILD_JOBS=4` を付ける。**どの回も process group で起こし、子が終わった後に group に残った process は命令が止める**（子が `&` で裏に残した server も止まる。残したい物は heavy run の外で起こす。止めても残った物は pid が出るので、名指して `kill <pid>`。AI-130）。**素で打つと guard が止める**（名簿の Key を持つメンバーの Bash・Monitor。`sh -c` の中も見る。`ROSTER_RAW=1` では外れない）。命令が落ちて流せない時は `roster ask devops` で頼み、DevOps Engineer メンバーが「素で打つ」印の割り当て（`roster heavy permit … --raw`）を置く（その割り当ての内だけ素で通り、記録に残る。回数の欄の在る印の割り当てでは、guard が 1 度の Bash の重い命令を全て数え、越える命令は通さない。**印の割り当てでは 1 度の Bash に重い命令を 1 つだけ書き、輪（for・while・xargs）で回さない**（輪の中の回は guard に見えない）。種の外の命令は素で通らず、heavy run で打つ）。**素の `trunk serve` は guard が止める**（型の表に入れない。見張りの組み直しが続いて終わりが無い。DevOps Engineer メンバーの判じ。local-5）: 割り当ての内で `trunk build` を `roster heavy run` で流し、出来た dist を別の静かな server で見る。serve が要るなら `roster ask devops` で割り当てを頼む（DevOps Engineer メンバーが、種に cargo を持つか種の欄の無い「素で打つ」印の割り当てを置く。その割り当ての内では種 cargo の 1 回として通る。ふつうの割り当て・種 cargo を持たない印の割り当てでは、heavy run も guard も serve を通さない）。名を挙げきれない物も、中で rustc を流す命令は cargo と、image を build する命令は image の build と見る（guard に見えない物も、線はそのまま当たる。表に無い命令は heavy run が断るので、shell へ標準入力で渡す形（`bash <<'EOF'`・`sh -s < x.sh`）・表に無い script の中の命令は、型の命令に分けて `roster heavy run` で打つか、repo の設定の `heavy.scripts` に並べる。どちらもできず線を越えるなら `roster ask devops --heavy` で割り当てを頼む）。repo の設定の `heavy` の欄から script を外す・名を替える PR は、レビューの見る所に「heavy の欄」を入れ、DevOps Engineer メンバーに知らせ、その Approve を待ってから merge する（merge の前から素で通るため。足す PR は知らせだけでよい）。DevOps Engineer メンバーが、CPU の割り当ての合間に短い build（作り済みの上の差分・1 度 2 分ほど）を差し込んで割り当てることがある（割り当ての記録には書けないので、答えに条件を書き、差し込めなかった時の控えの割り当てを記録に書く）。
  - **Blender（種 `blender`。DevOps Engineer メンバーの線。local-33）**: Blender は窓を開かずに `roster heavy run -- /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python-exit-code 1 -t 4 --python <script>.py` の形で流す。`--background`（`-b`）は `--python`・`-P`・`--python-expr`・`-f`・`-a`・作品の file より前に書く（後ろ・無しでは窓が開く）。**`roster heavy run` の外の Blender の起こし（`--background` でも。素で打つ印の割り当ての内・Key の無い session でも）と、heavy run の中でも窓を開く起こし（`--background` の無い・後ろの Blender）と、`open -a Blender`・`open` で Blender.app か `.blend` を開く命令は guard が止める**（どのメンバーからも。`ROSTER_RAW=1` では外れない。バージョン・help を見るだけの `--version`・`--help` は通す）。本数は `-t 4` 以下を、初めの `--python`・`-f`・`-a` より前に必ず書く（無い・後ろ・0・5 以上は heavy run が断り、書き方を出す。後ろで書き直すなら、それも 4 以下）。**render（Cycles・EEVEE）は CPU の割り当ての内だけ**: `-f`・`-a`・`--render-*` の旗か、`--python`・`--python-text` の名・`--python-expr` の字のどれか 1 つにでも `render` を含む回を render と読み、割り当ての外（77）と、種の欄に blender の無い割り当ての内（76）では短い物にしない（script の中の `bpy.ops.render` は読めないので、render する script は名に `render` を入れる。命令が判じるのは書いた字までで、名に無い render は通ってしまう）。割り当ての外で短い物として流せるのは、render の旗の無い `.glb` を書き出すだけの回で、上の短い物の線（60 秒・30 分に 3 回・load 20・長さを知っている・ほかの Blender が流れていない）に当たる時だけ。1 回の形の上限: 1920×1080 まで・Cycles の samples 64 まで（denoise は使ってよい）・EEVEE の samples 32 まで（script の中なので命令は読まない。自分で守る）・`-a` は、その前に `-s` と `-e` を書いて 1 回 120 frame まで（heavy run が断る）。heavy run は Blender の回を process group で起こし、**1 回 10 分**を越えたら止めて、`roster ask devops` で知らせる 1 行を出す（割り当ての内の回なら、割り当ての始まりも添える）。GPU（Metal）は load に出ないので、render の割り当ての間は GPU を使う物（`roster chrome run`・Playwright）を流さない（`--cycles-device METAL` は使ってよい）。軽い割り当ての種にはしない。
    - **HUMAN の画面の Blender（MCP。AI-136）**: Blender の窓を開かない決まりの例外は 1 つだけ。Director が `--mcp blender` で許した Visual Designer が、HUMAN が起こして待ち受け（`127.0.0.1:9876`）を始めた Blender を、MCP の道具（`mcp__blender__*`）で触る間（手順は visual-designer の skill の 3a）。guard は呼びのたびに待ち受けが Blender の `127.0.0.1:9876` 1 つだけかを見て、`execute_blender_code` の code の頭の照らしの 2 行・止める字（描き・開いている file の上書き・開き替え・file と process と通信を直に触る Python など）・保存の先（`<作品>/out/mcp/` のまだ無い `.blend` に `copy=True`）を照らす。描きは MCP でせず、保存した写しを上のとおり CLI で描く。Bash から 9876 に繋ぐ命令と `blender-mcp` を起こす命令は、どのメンバーからも guard が止める。
  - **browserhive の e2e 一式**: 始めるのは、1 分の load が 30 未満で、cargo が流れていない時だけ（50 未満でない。image の build と台を起こす段で 40〜60 上がるため）。並列は 2 組（`E2E_SETS=2`。3 組は 10 コアで頭に 80 を越えた。2026-12-26 の CAPTURE-602・598）。DevOps Engineer メンバーは、この割り当てを `roster heavy permit … --holds-pushes` で置く（割り当ての間はほかのメンバーの `roster push` も待つ。Director の決め）。
- **流す前に頼む**: `roster ask devops --heavy "<何を>" --minutes <分> [--stops "<待つ間に止まる物>"] --why "<なぜ>"` を送り、答えを待つ（命令が本文を「何を: CPU負荷が高い試し: …／長さ: N 分ほど／待つ間に止まる物: …」の形で作り、状態を「回答待ち(TPM): 割り当て待ち（返事待ち）: …」にする）。依頼書がCPU負荷が高い試しを求めていても同じ。割り当ては長くても 60 分。越えるなら分けて頼む。
  - **流す命令の字を添える**（AI-130 の段 11）: 流す命令が 1 つに決まっていれば、`--run "<流す命令の字>"`（`roster heavy run --` の後ろに書く字 1 つ。例 `--run "npx vitest run --maxWorkers=4 test/x.test.ts"`）と、回数（`--runs <回>`・30 分の回数 `--per30 <回>`）を添える。命令がその字から、種と「軽い割り当てで流せる形か」を `roster heavy run` と同じ読み方で読む（流す時と同じ folder で頼む。つないだ命令・`pnpm test` など並べの数の読めない形・`--run` の無い頼みは、軽い形でない頼みになる）。撮りだけの頼みは、`--run` に撮りの命令の字を書く（`--run "roster chrome shot … <URL>"`。`roster chrome run`・`shot` は撮りの軽い割り当て（種 shot）の形と読む。`start` は軽い形でない。local-102）。
  - **サービスの道の間**（割り当てを resource-scheduler が判じている間。`roster heavy path` で見られる）は、命令が【ask-devops】を送る前に、resource-scheduler の頼みの列に聞く。答えは 3 つ: **置かれた**（自動を効かせていて、頼みが自動の範囲の内で、空いていた。「答え: 割り当てる: …」を出して 0。メッセージは送らないので、そのまま `roster heavy run` で流す）・**列で待つ**（範囲の内だが今は置けない。状態が「割り当て待ち（順番待ち）」になり、命令が聞き直し続けて、置かれたら 0、`--wait <分>`（既定 30）を過ぎたら取り下げて 20。待つ事が在るので Bash の `run_in_background` で打ち、20 なら頼み直す）・**判じ待ち**（範囲の外か、自動を止めている。今までどおり【ask-devops】を送り、答えは【notify】で届く）。自動は、DevOps Engineer メンバーが効かせるまで止めてあり、その間は全ての頼みが判じ待ちになる（今までの道と同じ）。サービスが 30 秒応えなければ、送らずに 75 で終わる（出た 1 行のとおり、まだ知らせていなければ `roster ask devops --what "…" --urgent` で知らせ、DevOps Engineer メンバーが手の道へ切り替えるのを待つ）。
  - 同じ Key の、列で待つ前の頼みは、頼み直す時に命令が取り下げる。DevOps Engineer メンバーの判じを待つ前の頼みは取り下げないので、要らなくなったら `roster heavy withdraw`（自分の待っている頼みを全て取り下げる）を打ち、`roster report note` で知らせる（答えが行き違うため）。
- **割り当ての道**: TPM メンバーは**判じずに** DevOps Engineer メンバーへ回し（居なければ起こす）、DevOps Engineer メンバーの答えをそのまま【notify】で返す（メンバー →【ask-devops】→ TPM メンバー →【brief】→ DevOps Engineer メンバー →【done】→ TPM メンバー →【notify】→ メンバー）。答えは、DevOps Engineer メンバーが命令（`roster heavy permit`・`roster heavy hold`）の出す「答え:」の行を写した物で、「割り当てる: …」「割り当てる（先の割り当て）: …」「順番待ち（前の割り当てと重なる）: … <時刻> の後に頼み直す」「環境が混んでいる（load <数>）: … <時刻> の後に頼み直す」のどれか（どれも「HUMAN の手: 要りません（判じるのは DevOps）」で終わる）。始まりは先の時刻のこともある（空く時刻の割り当てを前もって約束した時）。**先の割り当てを受けたら、始まりの時刻になってから、`roster heavy list` に自分の割り当てが在る事と、load が 50 未満な事を見て、始める**（取り消されていることがある。始まった割り当ては取り消せないので、始まりの前でなく後に見る。50 以上なら始めない。割り当ての内に下がらなければ、使わなかった割り当ての始まりを添えて頼み直す。DevOps Engineer メンバーがその割り当てを消し、ほかの頼みに空ける）。待たされたら、`roster wait heavy "<何を>" --queue|--load --until <答えの時刻>` で状態を「割り当て待ち（順番待ち）: …」か「割り当て待ち（環境が混んでいる）: …」にし（誰の答えも待たないので、回答待ちの頭は付かない）、その時刻の後に自分で頼み直す（TPM メンバーは待たせた頼みを積まない）。**`roster wait heavy` は状態の字を替えるだけで、その時刻に起こさない。時刻に起きるには、Bash の `run_in_background` で `sleep <その時刻までの秒>` を起こし、終わった知らせで起きる（秒は、sleep の前に echo して 0 より大きい事を見る。時刻を過ぎていて 0 以下なら、待たずに次へ進む）**（Director の決め 2026-12-31。先の割り当ての始まりを待つ時も同じ。時刻まで何もせずに手を止めると、誰も起こさないので、割り当てを使わないまま過ぎる）。TPM メンバーは、依頼書に「DevOps Engineer メンバーが割り当てを知らせる」と書かない（DevOps Engineer メンバーには、頼んだメンバーへ届ける道が無い。割り当ては【done】を受けて TPM メンバーが【notify】で返す。台帳 #1341）。
- **割り当ての置き方**（HUMAN の決め「割り当てを短く切る・待ちを割り当てに入れない」2027-01-01。local-91）: 割り当ては頼みごとに分ける（別の頼みの手を 1 本の長い割り当てにまとめない）。heavy run の外で流れる待ち（自動の確かめ直し・container が起きる待ちなど）の間は割り当てを持たない（待ちの後に流す物があれば、その時に短い割り当てを取り直す）。回が流れなくなったら、いつまでを待たずに `roster heavy return` で返す（下の「load の線」）。DevOps Engineer メンバー自身の割り当ても同じ。
- **割り当ての記録**: 割り当てた物は、roster を動かす環境に 1 つの file `~/.local/state/roster/load-permits.md`（台帳の folder `ledger/` の隣）に 1 行で残る（メンバー・project・何を・始まり・いつまで）。**書くのは命令 `roster heavy permit <メンバーの Key> --what "<何を>" --minutes <分> [--start <始まり>] [--kind <種>] [--runs <回>] [--per30 <回>]`**（DevOps Engineer メンバーだけが打てる。file を手で書かない）。回数や種の条件は欄で書く（`--kind`・`--runs`・`--per30`。下の「手で流す重い命令」の 76）。DevOps Engineer メンバーは、今からの割り当てなら load を読んで線の内の時に、この命令を打つ。先の割り当てを約束するなら `--start` を付ける（load は、流すメンバーが始まりの時刻に見る）。メンバーが替わっても、記録は残る。いつまでが過ぎた行は、割り当てていない物として読む。**いつまでは「新しく回を始めるのを止める時刻」で、過ぎた時に内で始めた回がまだ流れていれば、その回が終わるまで（遅くても、回の始まりから 1 回の上限: 軽い割り当ての内の回 5 分・Blender の回 10 分・ほか 60 分まで）割り当ては空かない**（重なる割り当ては置かれず、次の割り当ての内の回は `roster heavy run` が、撮りは `roster chrome run` が始めずに待ち、push を待たせる印も効いたまま。素で打つ印の割り当ての内で素で打つ命令は、guard が待てないので待たせずに通す。上限を越えて流れ続ける回は、割り当てを空けて `roster heavy permit`・`list` の出力に出るので、DevOps Engineer メンバーが確かめる。AI-130）。今の割り当てと先の割り当ては、誰でも `roster heavy list` で見られる。
- **同時に 1 人**（軽い割り当てだけは 2 つまで。下の項）: 命令は、鍵を取ってから記録を読み、時刻の重なる割り当てが無い時だけ 1 行書く（0）。在れば書かずに、重なる行と、同じ長さの割り当てが入るいちばん早い始まりを出す（10。待たせる）。読むのと書くのが 1 手なので、project ごとの DevOps Engineer メンバーが同じ時に判じても、同じ時刻の割り当ては 1 件だけになる（手で書いていた間は、2 人が同じ時に空きと読んで 2 人とも割り当てることがありえた。t-u523）。DevOps Engineer メンバー自身のCPU負荷が高い build も、同じ命令で行を書いて 1 人に数える。
- **軽い割り当ては 2 つまで重ねてよい**（local-5。HUMAN の決め・線は共通の DevOps Engineer メンバーの判じ）: DevOps Engineer メンバーが `roster heavy permit … --light --kind <cargo・vitest・playwright・shot のどれか>` で置いた割り当ては、別の Key の軽い割り当て 1 つと時刻を重ねてよい（撮りだけの頼み（`roster chrome run` の撮りの束など）は `--kind shot` の軽い割り当てで置ける（shot の割り当ての内で数えるのは撮りだけで、heavy run の命令は種の外として短い物の線で判じる。撮りは割り当ての回数（`--runs`）に数えない。shot の割り当てと playwright の割り当ては重ねない（どちらも Chrome を起こし、GPU は load に出ない）。local-91 の B-2）。3 つ目・重い割り当て（種の欄の無い割り当て・image・script の割り当て・`--raw`・`--holds-pushes` の割り当て）とは重ねず、今までどおり待たせる。始まりの秒が同じ割り当ても待たせる。命令は 2 つ目を、鍵の中で読んだ load が 20 未満の時だけ書き、20 以上なら「環境が混んでいる」で待たせる）。軽い割り当ての内の回は `roster heavy run` が次を見る:
  - **流せる形**: cargo は `cargo test`・`cargo nextest run`・`cargo check`・`cargo build` の debug だけ（target が空の初めての build・lock や toolchain を替えた直後の初めの build は 5 分を越えやすいので、重い割り当てで頼む: `--run` を付けずに頼み、`--what` に「初めての build」と書く。`--run` を付けると軽い形と読まれ、自動の範囲の内なら軽い割り当てが置かれて 5 分で止まる。共通の DevOps Engineer メンバーの判じ。local-91）（`--release`・`-r`・dev・test でない `--profile`・`--config`・`--manifest-path`・`CARGO_BUILD_TARGET_DIR`・出力先（target-dir）を書いた cargo の設定の file（打った folder から上と cargo の家の `.cargo/` の下）は断る。略名 `t`・`c`・`b` は、その設定の file の `[alias]` か `CARGO_ALIAS_<名>` が書き替えていれば断る（全ての名で書く）。出力先が決まらない時（`--target-dir`・`CARGO_TARGET_DIR` も `Cargo.lock` も無い）も断る）。vitest は vitest を直に起こす形（`npx vitest run --maxWorkers=4` など）で `--maxWorkers` を 1〜4 で 1 度だけ書いた物、playwright は `playwright test` を直に起こす形で `--workers` を 1〜2 で 1 度だけ書いた物（`pnpm test` など package の script を通す形は、並べの数が届くか読めないので断る）。外れた形は 76 で断る（重い形を流すなら重い割り当てを頼む）。cargo には今までどおり `CARGO_BUILD_JOBS=4` が付く。
  - **重なる 2 つの割り当てで同じ worktree・同じ cargo の出力先を使わない**（相手の割り当ての回が使った物は、終わった後も 76 で断る。symlink を通した path も実体で照らす）。
  - **重なる間は、各回の前に load が 20 未満か**を見る（以上なら 30 秒おきに見直して 10 分まで待ち、下がらなければ 75）。2 つの割り当てで、それぞれ同じ種を 1 本ずつ流してよい（本数の数えから、相手の割り当ての流れている回 1 つとその子孫を外す）。2 つの割り当てが重なる間は、割り当ての外の短い物を流さない（heavy run は 75。共有の口を開く撮りは `roster chrome` が断る（1）。file:// と一覧に無い口の撮りは数えない）。
  - **1 回 5 分まで**: 回は process group ごと起こし、5 分を越えたら group ごと止める（SIGTERM、10 秒の後に SIGKILL）。重なる間に load が 40 を越えたら、**後から始まった割り当ての回を止め**（先の割り当ては止めない）、heavy run が出す `roster ask devops --what "止めた: …"` の 1 行で、その時の load と受けた割り当ての始まりを知らせる。80・50 の線は今までどおり（重なっていない時も同じ）。止めた回は、子が 0 で終わっても 0 で終えた回に数えない。止めても残った process は記録に残り、居る間はその回を流れている回に数える（heavy run が 1 で終わり、pid を出す。名指して `kill <pid>`。ps が読めず中を確かめられない group は pid でなく group の番号で出る。`ps -A -o pid,pgid,command` で中を見て pid を名指す）。
  - **撮り**: 撮りは割り当ての種に書かない。軽い割り当ての内の `roster chrome run`・`roster chrome shot` は割り当ての内の撮りとして通り、割り当てと種をまたいで Chrome は同時に 1 つ（ほかの撮り・playwright の回・`roster chrome start` の生きている Chrome が在れば 30 秒おきに 10 分まで待つ。割り当ての外の撮りと playwright も同じに待つ。local-102）、重なる間は撮りの前の load 20 未満を見て、1 回 5 分まで、後の割り当てなら load 40 を越えた時に止める（Chrome の子も group ごと止め、残りは記録に残して、居る間は次の撮りを待たせる）。軽い割り当ての内では `roster chrome start` を起こさない（裏の Chrome は roster が戻った後も動き続け、線を守れない。待ってから撮るだけなら `roster chrome shot`、押す操作の要る撮りが要るなら重い割り当てを頼む）。GPU は線にせず測りだけ: `roster chrome shot` と見張る `run` の終わりの行に、見張りで読んだ load と GPU の最大（`loadMax`・`gpuMax`）が残り、線は DevOps Engineer メンバーが撮りの記録 20 回・描き続ける画面 3 種以上で決める。
- **名指しの割り当て**（local-91 の C。HUMAN の決め・線は共通の DevOps Engineer メンバーの判じ）: DevOps Engineer メンバーが「重なる間の回は軽い形で流す」条件で `roster heavy permit … --pair --kind <cargo・vitest・playwright・shot のどれか>` と名指して置いた割り当ては、軽い割り当てか別の名指しの割り当て 1 つと時刻を重ねてよい（合わせて 2 つまで。名指しの無い割り当ては今までどおり何とも重ねない。2 つ目を書くのは load 20 未満の時だけ。名指しの割り当てを置けるのはサービスの道の間だけで、手の道の間は命令が断る）。名指しの割り当ての内の回は `roster heavy run` が次を見る:
  - **重ならない間**は、名指しの無い割り当てと同じに流せる（軽い形の外の回も）。ただし、後に重なる相手の割り当てが決まっていれば、軽い形の外の回はその始まりまでに止まる長さで起こす（1 分に満たなければ 76 で断る）。
  - **重なる間**は、軽い割り当てと同じに縛る（流せる形・同じ worktree と出力先を使わない・各回の前の load 20 未満・40 を越えたら後から始まった割り当ての回を止める・割り当ての外の短い物を流さない）。回の長さは 1 回 10 分まで（線の組の `pairRunMinutes`）。外れた形は 76 で断る。
  - 相手の割り当てで軽い形の外の回が流れている間は、2 つ目の割り当てを置かない（その回の上限の終わりまで順番待ち）。
  - 撮りは軽い割り当ての内の撮りと同じで、`roster chrome start` は重ならない間も断る（裏で動き続ける Chrome は判じから見えないため）。
- **load の線**（1 分の load average。`sysctl -n vm.loadavg` の初めの数）: 50 以上なら割り当てない・始めない。流す間は**流すメンバーが見て**、80 を越えたらすぐ止め、`roster ask devops --what "止めた: …"` で「止めた・その時の load・受けた割り当ての始まり（答えに在った UTC の字のまま）」を知らせる（DevOps Engineer メンバーが `roster heavy end <メンバーの Key> --from <始まり>` で、その割り当ての行だけを消す。Key と始まりの両方が合う行が無ければ、何も消さない: 遅れて届いた知らせで、後の割り当てを消さないため。始まりを受けていない割り当ては、消さずにいつまでが過ぎるのを待つ）。**早く終えた時・使わないと決めた時は、`roster heavy return` で自分の割り当てを返す**（知らせは送らない。命令が自分の Key の、始まった割り当ての行を消し、次の頼みにすぐ空く。始まる前の割り当てを返すなら `--from <始まり>` で名指す。内で始めた回が流れている間は返せない。AI-130）。push を待たせる印（`--holds-pushes`）の付いた割り当ては、早く終えたら必ず返す（割り当ての行が残る間、ほかのメンバーの `roster push` が待ち続けるため。返せば「止めた」の知らせは要らない。命令が落ちて返せない時だけ、80 を越えた時と同じ形で知らせ、DevOps Engineer メンバーが `roster heavy end <メンバーの Key> --from <始まり>` で消す）。返さなかった行は、いつまでが過ぎれば消えた物と読む。**返されて空いた時間に、後ろの割り当てを前へ寄せないのが既定**（共通の DevOps Engineer メンバーの判じ。寄せても、待っているメンバーは元の始まりに起きるので、寄せた時刻が届くまで使われない。空いた時間は、新しい頼み・短い物の線・今からの軽い割り当ての重ねで使われる。返した事は、`roster heavy list` の行が消える事で DevOps Engineer メンバーに見える）。例外: 空きが 30 分以上で、後ろに HUMAN の優先の課題が待っている時は、DevOps Engineer メンバーが `roster heavy list` で空きを見て、その 1 つだけを前へ寄せ、Director に知らせる。線の値とCPU負荷が高い試しの一覧は DevOps Engineer メンバーが決め、変える時はこの節を直す。
- **HUMAN・Director に出す字の 3 つの欄**（t-9eh8）: 待つ・割り当てに関わる字（HUMAN・Director への報告の 1 行・確認のページ・状態の字）には、**何が**（「時間がかかる（約 N 分）」「順番待ち（前の割り当てと重なる）」「環境が混んでいる（load <数>）」「CPU負荷が高い（何を）」のどれか）・**いつまで**（終わる・空く・頼み直す時刻）・**HUMAN の手**（「要りません」か「決めてください（何を）」）を書く。CPU負荷が高い試しの割り当て・待ちの HUMAN の手は、いつも「要りません（判じるのは DevOps）」。「決めてください」は、HUMAN が決める物（確認のページ・台帳の [深刻] の件で監査を呼ぶか など）だけに書く。語「重い」は使わない（何を指すかが読めない）。
  - 見本（TPM・Director の報告）: 「t-w8ts: 順番待ち（前の割り当てと重なる）。CPU負荷が高い試し（wasm の release build・約 10 分）の割り当てを待ち、23:06:37Z の後に頼み直します。HUMAN の手: 要りません（判じるのは DevOps）。」
- 割り当ての前に流してしまったら、止めて `roster report incident` で書く（自分の誤り）。
- **load を見る命令と重い命令を 1 行でつながない**: `roster heavy list`・`sysctl -n vm.loadavg`・`pgrep` で数を見てから、次の命令で重い命令を打つ（同じ 1 行・同じ回に並べると、数を見る前に流れる。2026-12-26 の #2490・#2563・#2571）。サブエージェントに重い命令を任せる時は、この節の線（50 で始めない・80 で止める・cargo は同時に 1 本）を依頼に書き写す。DevOps Engineer メンバーも、`roster heavy permit` の答えを見てから、次の命令で【done】を書く（割り当ての時刻を見る前に書くと、字を写せない）。
- roster の命令は、連携の道具（herdr）が答えない時に打ち直さない（居るかを聞く命令は誤りで止まり、`roster roles` は「居るか分からない」と出す）。そうならないように、負荷を上げない。

## 待つ・見張る

GitHub の側が終わるのを待つ仕事（PR の CI・merge の後の main の workflow・release の tag の push で動いた workflow・手で起こした回・GitHub の戻り）は、自分（model）で待たず、見張りの命令 `roster watch` に任せる。待つ間、トークンを使わず、メッセージも届く。

| 待つ物 | 命令 | 既定の長さ |
|---|---|---|
| PR の CI（今の head の commit の check が、全て終わるまで） | `roster watch pr <PR の URL>` | 30 分 |
| merge の後の main の workflow | `roster watch main <PR の URL>` | 30 分 |
| レビューの判定の後の、PR の CI → merge → main の workflow（CI が全て通った時だけ merge） | `roster ship <PR の URL>` | 全体 50 分（PR の CI は 30 分まで） |
| tag の push で動いた workflow（release・docs など） | `roster watch tag <tag> --repo <owner/repo>` | 30 分 |
| 手で起こした回 1 つ（`gh workflow run` で起こした回。branch を ref にした回・main で落ちた workflow の流し直し） | `roster watch run <回の id> --repo <owner/repo>`（回の URL なら `--repo` は要らない） | 60 分 |
| GitHub が応えるようになるまで | `roster watch github [--repo <owner/repo>]` | 120 分 |

- **裏で起こして、手を止める。**Bash の `run_in_background` で打つ（表で打つと、終わるまで手が塞がり、メッセージが届かない）。出力を pipe（`| tail` など）で切らない（終了コードが pipe の最後の命令の物になる。台帳 #1244）。命令が終わると起こされ、終了コードが渡る。**通ったかは、終了コードで決める**: 0 = 通った（戻った）・10 = 落ちた・20 = まだ（長さを過ぎた）・30 = check や回が付いていない・1 = 見張れない。0 のほかは、出力の file を読む（落ちた check の名と URL が出ている）。
- **取り消された回**（AI-91）: 時間の上限で切れた回・人が止めた回は「落ちた」。後の回に替わった回は落ちに数えず、数だけ出す（「・取り消し 1 つ」）。訳を決められない回は、通ったことにせず「落ちた」に「取り消し・訳を決められない」と出すので、URL の回を開いて見る。GitHub が応えずに訳を読めない時は聞き直し、長さを過ぎたら 20、権限などで読めない時は 1 で終わる。
- **30 は「通った」ではない。**check が付いていないだけ。repo に、PR で動く workflow（`watch tag` では、tag で動く workflow）が在るなら、もう 1 度見張る。無い repo なら、そう確かめてから進む。
- `watch tag` が 10 で終わったら、出力の落ちた回を読み、その repo の release の手順（`docs/src/release.md` など）に従う。tag を打ち直さない（出した tag は打ち直さず、直す時は次のバージョン、が castlist・message-records・artifact-shelf・lightboard の決まり）。
- 20（まだ）で終わったら、もう 1 度見張る。2 度続けて過ぎたら、`roster ask tpm` で知らせる。
- 今の様子を 1 回だけ見るなら `--timeout 0`（待たずに終わる）。読むだけのメンバー（Staff Engineer メンバー・Auditor）の `roster watch pr` は、`--timeout` を書かなくても 1 度だけ見て終わる（PR の CI を待つのは課題のメンバーと `roster ship`。local-28）。
- **`--timeout` の単位は分**（秒ではない）。ふつうは付けず、表の既定の長さで待つ。180（3 時間）を越える値は、見張らずに 1 で断る（`roster ship` も。秒のつもりの `--timeout 560` が 9 時間余りの見張りになった。台帳 #1570）。
- GitHub が、終わった check を「まだ」のまま返し続けることがある（台帳 #1569）。`roster watch pr` と `roster ship` は、その check の回が終わっていれば、job の結びで通った・落ちたを決めるので、手で見分けて merge しない。
- **見直しの頼み（判定の後に commit を足して頼み直した回）では、`roster watch pr` を起こさない**（t-rx6q）。見直しの判定はおよそ 1 分で届き、判定の後の `roster ship` が同じ CI を待って落ちも知らせるので、起こすと同じ CI で 2 度起こされる。`roster ask review` も、見直しと見た時（同じ PR に、判定の返った前の頼みが在る）は `CI の見張り:` の 1 行を出す。判定を受けて直す時だけ、直しを push する前に `--timeout 0` で 1 度見る（結果ごとの手は `/software-engineer` の 2）。
- `gh pr checks --watch`・`gh run watch`・`sleep` で待たない。check の数でも待たない。手で起こした回（main で落ちた workflow を `gh workflow run` で流し直した回も）は、新しい回が作られたのを `createdAt` で確かめてから、その id で `roster watch run` を裏で起こして待つ（打ってすぐの `roster watch main` は、前の落ちた回を見て終わる。手順は `/software-engineer` の 2）。`watch run` は後の回に替わって取り消された回も 10（名指した回の仕事は済んでいない）で、回を名指すので 30 は出ない。
- **push は `roster push` を裏で起こす**（確かめを流して数十秒かかりうるため）。メンバーの素の `git push` は guard が止める（branch を消すだけの push は通す。release の tag は `roster push --tag <tag>`）。終了コード: 0 = push した・10 = 確かめが落ちた・1 = 断った・20 = 重い確かめの重なりを待つ上限を過ぎた（push していない。もう 1 度裏で起こす。2 度続けば `roster ask tpm`。待つ形は docs-site の運用のページの「push の前の確かめ」）・2 = `git fetch` か `git push` が落ちた（fetch なら確かめは流していない。git の誤りの出力も出る。remote が先に進んだ（rejected）・hook や決まりの断り・認証の落ちでない git push の落ちは、命令が 5 秒待って 1 度打ち直した後。下の「GitHub が応えない時」）。打ち方は `/software-engineer` の 2。
- **GitHub が応えない時**: `gh`・`roster push`（終了コード 2）・`git fetch` が、5xx や繋がらない誤りで落ちたら、打ち直しを続けない。`roster watch github --repo <落ちた手の owner/repo>` を裏で起こして手を止め、「戻った」（0）で起こされてから、落ちた命令を打ち直す。GitHub の障害は一部だけのことが多く、「戻った」の後も merge・push がまだ落ちることがある。打ち直しがまた落ちたら、もう 1 度見張る。20 で終わったら `roster ask tpm` で知らせる（既定で 2 時間待った後なので、1 度で知らせる）。PR の CI を見張っている間に GitHub が落ちた時は、`roster watch pr` が聞き直し続けるので、何もしなくてよい。
- `roster ship` の終了コードは、merge していない 1・10・20・30、merge した 0・11・12・21・31、分からない 13（手順は `/software-engineer` の 2）。0・11・31 は main の workflow を見終えている。落ちた時（10・11）は、skill `ship-read`（agent type ship-reader。Haiku・読むだけ）で落ちた所を読む。
- `roster pr merge` で merge したら、先に `roster watch main <PR の URL>` を裏で起こして待ち、終わってから `roster report merged`（`roster report doc-fix`）を打つ。命令も、merge の後の main の workflow を見て、結果を本文に足す。merge から 2 分の内と、まだ動いている回がある間は、止まる（落ちた回がもう在っても。全て終わってから送る）。止まったら、`roster watch main <PR の URL>` を裏で起こして待ち、終わってから打ち直す。`--unchecked` は、merge の確かめも main の workflow の確かめも外すので、`gh` で読めない PR の時だけ使う。

## セッションの台帳（castlist）

project の設定に castlist（セッションの台帳）の URL があれば、`roster` が、自分の session の始まり・終わり・名乗り・model と effort を castlist に送る（hook と命令が送るので、メンバーは何も打たない）。

- 設定が無ければ何も送らず、`roster start` と `roster hello` が「⚠ 警告: castlist（セッションの台帳）を設定していません」の枠を出す（止めない）。メンバーは何もしなくてよい（TPM メンバーが HUMAN に伝える）。

- `roster report review`・`roster report done`・`roster report merged`・`roster report incident` は、castlist に仕事の出来事も 1 行送る（メンバーは何も足さない。castlist が止まっていても命令は止まらず、送れなかった物は TPM メンバーの側の片付けが後で送る）。
- `roster hello` の出力の頭に `セッション: <名>`（`t-23zs-swe.1` など）が出る。結果のページや報告で自分を名指す時は、この名を使ってよい。
- castlist が止まっていると、`roster hello` は名乗らずに止まり、guard は castlist に送る物（初めての登録・model と effort の変わり）がある時に shell の命令（Bash・Monitor）を止める（登録済みの session は止まらない）。どちらも、HUMAN が自分の terminal で打つ 1 行（project の folder へ移って `roster setup` を打つ 1 行。止まっている物をまとめて起こす）を出す。その 1 行は自分で打たない（castlist を起こすのは HUMAN だけ。guard も止める）。Bash・Monitor が止まると `roster` の命令も打てないので、TPM メンバーはその 1 行を返答に書いて HUMAN に頼み（打てれば `roster wait human "castlist を起こす" --hand`）、メンバーはその 1 行を返答に書いて止まる（TPM メンバーの Bash も同じく止まるので、HUMAN が起こした後に、TPM メンバーが `roster notify` で打ち直すよう伝える）。起きたら、止まった命令を打ち直す。
- **バージョンを上げている間**: DevOps Engineer メンバーが `roster castlist upgrade` で castlist のバージョンを上げている間（1〜2 分）は、止まった命令が 1 行の代わりに「DevOps Engineer メンバーが castlist のバージョンを上げています（<前> → <後>。<時刻> まで）。待って打ち直してください」と出す（置き場の `roster page put`・`roster file put` の 503 も）。その時は HUMAN に頼まず、待って打ち直す。「バージョンを上げる作業（…）が戻せずに止まっています」と出たら、HUMAN が写しからリストアするまで待つ（TPM メンバーが伝える）。
- castlist の時計がずれていると 1 行出る（止まらない）。出たら `roster report incident` で台帳に挙げる。

## 終わり方

- Software Engineer メンバー・Tech Lead メンバー・DevOps Engineer メンバーは、依頼書 1 つが済むごとに【done】を送り、次の【brief】を待つ。同じ課題の続きは同じメンバーが受ける。【dismiss】が来るまで自分から終えない（`roster report end` は【dismiss】の前には送れない）。
- 自分の居場所（workspace）は自分で閉じない。【end】を送った後、TPM メンバーが報告を受けてから閉じる。
- 分けた課題: repo のメンバーの【dismiss】は Tech Lead メンバーが送り、repo のメンバーの【end】は Tech Lead メンバーへ届く（課題管理の課題は済みにならない）。repo のメンバーは Tech Lead メンバーが `roster member close` で閉じる。Tech Lead メンバーは、repo のメンバーを全て閉じてから【end】を送る（残っていれば、命令が断る）。課題が済みになるのは、Tech Lead メンバーの【end】。
- 自分で作った worktree と branch は、merge の後に消す（`git worktree list` に本体だけが残ること）。
- Staff Engineer メンバーは、レビューを【review】で課題のメンバーへ返し、次の頼み（【ask-review】）を待つ。【done】も【end】も送らない。Staff Engineer メンバーは、TPM メンバーが課題のメンバーと一緒に閉じる（上の「レビュー」）。
- Auditor は、HUMAN が起こし、閉じる。【done】も【end】も送らず、報告と決定の後は次の `/audit` を待つ。
