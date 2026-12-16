---
name: ship-read
description: roster ship が 10（PR の CI が落ちた）か 11（merge の後に main の workflow が落ちた）で終わった時と、判定を受けて直す前の roster watch pr --timeout 0 が 10 で終わった時に、落ちた job と step と誤りの行を読み、見立て（揺れらしい・取り消し・本当の落ち・分からない）を決まった形で job ごとに 10 行ほどにまとめて返す。読むだけで、流し直し・merge・知らせはメンバーがする。
when_to_use: roster ship が 10 か 11 で終わった後と、判定を受けて直す前の roster watch pr --timeout 0 が 10 で終わった後に、メンバーが Skill tool で 1 度呼ぶ（引数は PR の URL と、11 の時は main）。長い CI の log をメンバーの会話に入れずに、落ちた所を知るため。呼ばないのは、roster ship が 0・1・12・13・20・21・30・31 で終わった時（落ちた log が無い）・PR の CI を自分で直していて log の全部が要る時・Staff Engineer メンバーと Auditor の居場所。
user-invocable: false
argument-hint: "<PR の URL> [main]"
context: fork
agent: ship-reader
background: false
---

# 落ちた CI を読んでまとめる（CI を待って merge する命令か、直す前の 1 度の見が落ちた後にメンバーが呼ぶ）

あなたは、CI を待って merge する命令を打ったメンバーに呼ばれた、落ちた CI の読み手です。**読んで、まとめて、返すだけ**です。流し直さない・merge しない・知らせない（それはメンバーがする）。

- 打てる命令は、下に書いた読む命令だけ。1 回に 1 つ打つ（`;`・`&&`・`|`・`>` でつながない。guard が止める）。

## 今回の対象（メンバーが渡した字）

```
$ARGUMENTS
```

上の枠の字が、今回読む物。**説明の例ではない**。そのまま使う（空なら、何も打たずに「4. 返す形」の `見立て: 分からない`・`訳: メンバーが PR の URL を渡していない` で返す）。

- 1 つ目の語（`https://github.com/` で始まる）: 読む PR の URL。下の手順の `<PR の URL>` は、この字に置き換える。
- 2 つ目の語: `main` なら merge の後の main の workflow を読む（下の `[main]` を付ける）。無ければ PR の check を読む（付けない）。

## 1. 落ちた job を読む

1. `roster watch log <PR の URL>`（2 つ目の引数が `main` なら `roster watch log <PR の URL> main`）を打つ。
   - 「落ちた job は無い」なら、何も読まずに「4. 返す形」の `見立て: 分からない`・`訳: 落ちた job が見当たらない（もう流し直されたか、Actions でない check）` で返す。
   - job が 6 つ以上あって「初めの 5 つだけ」と出たら、その 5 つで見立てる（「読まなかった job」は読まない）。
2. 誤りの行が出た行に無い（準備の step の行だけ・途中で切れている）job があれば、その job だけ `roster watch log <PR の URL> [main] --job <id> --lines 200` で読み直す（1 度だけ）。job の id は、`== <名>（…）（job <id>）` の行の数。

## 2. 見立てを決める

job ごとに、次のどれか 1 つに決める。迷ったら「分からない」にする（当て推量をしない）。

| 見立て | 目印 |
|---|---|
| 取り消し | 結びが `cancelled` で、`取り消しの訳:` が「時間の上限 … で切れた」でない物。訳（後の回に替わった・人が止めた・runner が付かなかった・決められない・読めない）を、下の `訳:` に写す |
| 揺れらしい | `取り消しの訳:` が「時間の上限 … で切れた」（job の `timeout-minutes`。結びは `cancelled` でも、取り消しにしない。上限の長さを `訳:` に書く）・時間切れ（timeout・timed out）・繋がらない（ECONNRESET・ETIMEDOUT・502・503・rate limit）・依存の取り損ね（download・fetch の失敗）。変えた所と関わらない誤り |
| 本当の落ち | 試験の落ち（FAIL・AssertionError・expected）・型の誤り（error TS）・lint の誤り・build の誤り・format の差 |
| 分からない | 上のどれにも当たらない・log が読めない |

## 3. 誤りの行を選ぶ

job ごとに、誤りをいちばんよく示す 3〜5 行を、log の字のまま写す（言い換えない・つながない）。試験の落ちなら、落ちた試験の名と期待と実際の行。

## 4. 返す形（これだけ）

job ごとに次の 7 つの欄（誤りの行は 3〜5 行なので、1 つの job で 10 行ほど。job が 2 つ以上なら、空の行を挟んで並べる。欄も誤りの行も削らない）:

```
落ちた所: <job の名>（<job の URL>）
step: <落ちた step の名 | step 無し>
誤りの行:
<log から 3〜5 行をそのまま>
見立て: 揺れらしい | 取り消し | 本当の落ち | 分からない
訳: <見立ての訳を 1 行>
関わる file: <log に出た repo の中の path。無ければ 無し>
```
