---
title: agent type
description: main（メンバーの主の会話）と subagent の agent type の名と、その意味
---

**agent type** は、subagent（AI の agent が、仕事の一部を任せるために自分の会話の中で起こす子の agent）の種類の名。1 つずつの子は subagent、メンバーの主の会話は main と書く。roster の「メンバー」・「役割」（Software Engineer など）・「セッション」（Claude Code か Codex CLI の会話 1 つ）は agent type ではない。使用量の行では、メンバーの主の会話の回は `main`（roster と castlist が付ける名）、メンバーの中で起こした subagent の回は、その agent type（`Explore`・`figure-fixer` など）で分かれる。

Claude Code では、Agent tool と `context: fork` の skill が subagent を起こし、agent type は hooks の入力の `agent_type` と、写しの隣の `*.meta.json` の `agentType` に出る。下の節に並ぶ subagent の種類は、どれも Claude Code で動くメンバーの物。Codex CLI で動くメンバーは、roster が subagent を起こす道を切っている（[Codex CLI のメンバーの hook](/protocol/#codex-cli-のメンバーの-hook)）ので、使用量は `main` だけになる。

使用量の行（castlist の `agent`）と、それを出す画面（heptascope の「agent type」）に出る名の意味。名は Claude Code が subagent の写しの隣の `*.meta.json` に書いた `agentType`（無ければ `name`。どちらも無いか読めなければ `agent`）で、roster の使用量の取り込み（[メンバーのあいだの決まり](/protocol/#トークンの使用量)）がそのまま castlist に送る（subagent でない回は送らず、画面は `main` と出す）。ただし `general-purpose` で `*.meta.json` に `name`（Agent tool の呼びの名）がある時は、`general-purpose:<名>` と名を添える（名の末の `-2` などの番号は落とす。例 `general-purpose:code-review`。t-c45t。castlist 6.3.0 から、画面の解説は `:` の前の種類の物が付く）。

この頁は、画面が読む物でもある。build の時に、この頁の隣に `agents.json`（`https://uraitakahito.github.io/roster/agents.json`。名・この頁の節の URL・要約）を出し、castlist がそれを読んで使用量の frame に添え、heptascope の画面が、点の吹き出しと右の盤に要約と、この頁への link を出す。

新しく足した種類は、動いているメンバーが定義を読み直すまで使えない。その間に、その種類を指す fork の skill を呼ぶと、Claude Code は知らせずに `general-purpose`（親の model）で動かし、この頁の名も `general-purpose` で出る。roster の guard は、その subagent の初めの shell の命令を止めて、メンバーへ知らせる（台帳 #956。[skill の頁](/skill/)）。

## main

メンバーの主の会話（利用者やほかのメンバーと話す会話）。subagent でない回。

- 使用量の行に `agent` が無い回を、castlist と roster がこの名で呼ぶ。subagent の種類ではないので、agent type の名ではない。

## general-purpose

汎用の subagent。agent type を名指さずに Agent tool で呼ぶと、これで動く。

- Claude Code の組み込み。調べ・探し・いくつもの段の仕事を任せる時の既定。
- skill の `context: fork` で `agent` を書かない時も、この種類で動く。
- 呼んだ名がある時、使用量の行は `general-purpose:<名>`（例 `general-purpose:code-review` は `/code-review` の助手）。名の無い呼びは `general-purpose` のまま。

## Explore

コードの探索（読むだけ）をする役。file と字を探して抜き出し、直さない・判じない。

- 組み込みの種類を、roster が `skill-sets/core/.claude/agents/Explore.md` で置き換えている（Haiku で動く。[skill](/skill/) の「agent type の定義」）。

## Plan

実装の計画を立てる、読むだけの subagent。

- Claude Code の組み込み。

## fork

自分の会話をまるごと受け継いだ分身の subagent。

- Agent tool で `subagent_type: "fork"` と名指して呼ぶ。Claude Code の組み込み。
- skill の `context: fork` とは別物（そちらは `general-purpose` か、skill が `agent` に書いた種類で動く）。

## web-fetch

Web のページを読んで答える subagent。WebFetch を直に持たない時の代わり。

- Claude Code の組み込み。

## claude-code-guide

Claude Code・Agent SDK・Claude API の使い方を答える subagent。

- Claude Code の組み込み。

## statusline-setup

Claude Code の状態の行（status line）を設定する subagent。

- Claude Code の組み込み。

## claude

ほかの種類に当たらない仕事を受ける、何でも屋の subagent。

- Claude Code の組み込み。

## figure-fixer

roster の文書の図を、写しを見て位置だけ直す subagent。

- 位置を直すのは流れ図と、置き場所の線だけ。ほかの種類（時系列・時間割・やりとり・状態）は位置の欄が無いので、見つけた傷を返す。
- skill `figure-fix` だけが使う（Haiku。`skill-sets/core/.claude/agents/figure-fixer.md`）。

## ship-reader

落ちた CI の log を読んで、短くまとめる subagent。

- skill `ship-read` だけが使う（Haiku。`skill-sets/core/.claude/agents/ship-reader.md`）。`roster ship` が 10・11 で終わった時と、判定を受けて直す前の `roster watch pr --timeout 0` が 10 で終わった時に、メンバーが呼ぶ。
- 読むだけ。流し直し・merge・知らせはメンバーがする（guard が、読む命令 1 つだけに絞る）。

## wording-checker

PR 1 つの差分の字を、文言の方針の抜き書きと用語集に照らして、指摘を返す subagent。

- skill `wording-check` だけが使う（Sonnet。`skill-sets/core/.claude/agents/wording-checker.md`）。Managing Editor が依頼ごとに裏で起こし、同時に 3 つまで並べる（AI-141）。
- 読むだけ。道具は Read・Grep・Glob と用語集の読む口（`get_term`・`search_terms`）だけで、判定を送るのは Managing Editor がする（guard も、Managing Editor の居場所のサブエージェントの Bash・Monitor・Edit・Write・NotebookEdit を全て止める）。

## dependabot-scanner

Dependabot の PR を読んで、判定の表を返す subagent。

- skill `dependabot-scan` だけが使う（Haiku。`skill-sets/dependabot/.claude/agents/dependabot-scanner.md`）。TPM（Technical Program Manager）メンバーの `/dependabot-triage` が呼ぶ。
- 読むだけ。PR に書き込まず、誰も起こさない（guard が、`gh search prs`・`gh pr checks`・`release-age.ts` の 1 つだけに絞る）。

## audit-reader

監査の証拠を読むだけの subagent。skill `audit-evidence` だけが使う。

- Opus で動く（`skill-sets/core/.claude/agents/audit-reader.md`）。

## agent

種類の分からない subagent。種類の file が無いか、読めなかった回。

- roster の使用量の取り込み（`cli/src/commands/usage.ts`）が、`*.meta.json` に `agentType` も `name` も無い時と、読めなかった時に付ける名。
