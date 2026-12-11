# 依頼書のひな形

TPM メンバーが Software Engineer メンバー・Tech Lead メンバー・DevOps Engineer メンバーに渡す依頼書（Tech Lead メンバーが repo のメンバーに渡す依頼書も、このひな形で書く。その時は `--key` を付けずに置き、`roster member add <名> --brief <URL>`・`roster member brief <名> --brief <URL>` で渡す。Staff Engineer メンバーへの依頼書は、`roster assign --role staff-engineer` がレビューの頼みから作るので、書かない）。HTML の file に書いて `roster page put <file> --kind brief --key <Key>` で置き（protocol.md の「ページ」）、出た URL を `roster assign <Key> … --brief <URL>` で渡す（メンバーが動いていれば【brief】で届き、いなければ起こされたメンバーが `roster hello` で受け取る）。

**書かない物**: 連絡の仕方・見出しの表・状態・終わり方・文書の食い違いの扱い・共有の環境の扱い・TPM メンバーの宛先。これらは `/software-engineer`・`/tech-lead`・`/devops-engineer` と `_shared/protocol.md`、`roster` の命令にある。依頼書には、その課題だけのことを書く。

## 欄

| 欄 | 中身 |
|---|---|
| 題 | 何をするか 1 行（例: 「案 2 の計画を立てる」） |
| 頭書き | 課題の Key（`SKILL.md` の 2。Jira・GitHub の Issue の Key なら、メンバーは `roster issue view` で課題を読む）・repo か folder・前の依頼書や成果の URL |
| 課題の概要 | 新しいメンバーを起こす依頼書だけ。何が求められているか（あなたの言葉で 3〜8 行）・受け入れの条件（原文のまま）・わからない所（無ければ「なし」）。形は下の「課題の概要の節」 |
| やること | 番号付きで。どこまでやるか（提案まで・計画まで・実装まで）をはっきり書く |
| 前提 | その課題だけの決まり（破壊的でよいか・後方互換を考えるか・触ってはいけない物・使う model の指示）。レビューを必ず受けさせる課題は、渡す相手で書き分ける: Software Engineer メンバー・DevOps Engineer メンバーには「レビューを受ける: 計画と PR を Staff Engineer メンバーに頼む」、Tech Lead メンバー（分けた課題）には「レビューを受ける: Tech Lead メンバーの計画と PR は Staff Engineer メンバーに頼む。repo のメンバーの計画と PR は Tech Lead メンバーが見る」、Tech Lead メンバーが repo のメンバーに渡す依頼書には「レビューを受ける: 計画と PR を Tech Lead メンバーに頼む」（これは、必ず受けさせる課題に限らず、どの repo のメンバーの依頼書にも書く。`tech-lead/SKILL.md` の 4。`SKILL.md` の 2・protocol.md の「レビュー」） |
| 材料 | 読む物（貼られた文・ファイル・URL）。長い文は `<pre>` でそのまま |
| TPM が知っていること | 調べ済みのこと・試して駄目だったこと |
| 成果の形 | 何を出せば終わりか（`roster page put` で置く提案・計画・結果のページ・PR）。メンバーは【done】の後に次の【brief】か【dismiss】を待つので、「【done】の後は待つ」とは書かなくてよい |

## 書き方

- 1 段の読む列。節の題と短い文。図は要る所だけ（依頼書を読むのはメンバーなので、protocol.md の「ページ」の図の項の表の外）。計画の図のある節を写す時は、図ごと写す。
- 決まった言い回しより、その課題の具体（ファイル名・コマンド・数）を書く。
- 承認された計画の節で手を頼む時は、言い替えず、その節を `<blockquote>` でそのまま写す（特に消す・戻せない手）。足す・変える所があれば、写した節の外に別に書く（言い替えると、計画の条件が落ちる）。
- 案をいくつか出させる依頼書（提案まで）には、続きの依頼書でも、「やること」の頭に次の 2 つを書く。
  - **目的**: Product Manager が何のために決めたいか（例: 「責務が違うので分けたい」）。Product Manager の言葉から読めなければ、振る前に一言聞く。
  - **案の軸**: 何を変えて案を分けるか（例: 「どこまで切り離すか」）。Product Manager が言っていなければ、聞くか、「軸はメンバーが選び、選んだ軸と訳を提案の頭に書く」と書く。
- Product Manager が言っていない前提（今の振る舞いを守る など）を足さない。「遅い」「手間」など改善の依頼なら、速くする案の前に「その処理がそもそも要るか」を問わせる。
- Product Manager の答えが要ることが先にわかっていれば、「Product Manager に確かめること」として依頼書に書き、メンバーに確認のページを書かせる（protocol.md の「Product Manager に確かめる」）。
- 「課題に成果の URL のコメントを足す」は書かなくてよい。記録は `roster` の命令が書く（protocol.md の「記録」）。

## 課題の概要の節

`<section id="summary">` で囲む。新しいメンバーを起こすとき、`roster assign` はこの節が無いか、見出しを除いて 40 字に足りなければ止まる（中身の良し悪しは見ないので、字の数を満たすために埋めない）。課題があれば `roster issue view <Key>` で読んでから書き、課題が無ければ Product Manager の言葉から書く（`SKILL.md` の 2 の「振る前に課題をつかむ」）。

```html
<section id="summary">
<h2>課題の概要</h2>
<p>（何が求められているか・なぜ。3〜8 行）</p>
<h3>受け入れの条件</h3>
<ul><li>（課題の原文のまま。無ければ「書かれていない」）</li></ul>
<h3>わからない所</h3>
<ul><li>（無ければ「なし」）</li></ul>
</section>
```

## 監査は依頼書で振らない

思わぬ出来事の原因の調べと、台帳の出来事の見直しは、Auditor がする（`SKILL.md` の 6）。Auditor は Product Manager が起こし、その居場所で `/audit` を呼ぶので、監査の依頼書は書かない。Auditor の報告で「する」と決まった改善は、上の欄のとおり、いつもの依頼書でメンバーに振る（頭書きに、【decided】の勧告の詳細のページの URL を書く。詳細の無い勧告は、まとめの URL と勧告の番号）。
