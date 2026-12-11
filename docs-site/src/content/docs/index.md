---
title: roster
description: Product Manager（人）を Claude Code の各メンバーが助けるための skill の一式と、メンバーのあいだの決まりを受け持つ roster の CLI
---

roster は、Product Manager（人）を、Claude Code の各メンバーが助けるための skill の一式です。メンバーどうしのやりとり（メンバーを起こす・メッセージを送る・課題に記録する・共有の環境を守る）は `roster` の CLI が受け持ち、課題管理（Jira・GitHub の Issue）と連携（cmux）の道具は project ごとに設定で選びます。メンバーどうしのメッセージは、メッセージキュー（NATS JetStream）で配ります（cmux は、メンバーの居場所と状態を見せる道具で、メッセージは運びません）。

## skill で呼び出されるメンバー

Product Manager が TPM メンバーを起こし、TPM メンバーが課題ごとにほかのメンバーを起こします。Staff Engineer メンバーは、課題のメンバーがレビューを頼んだ時に、頼みの命令がその課題の隣に起こします（頼みと判定は、TPM メンバーを通らず、じかに届きます。PR はみな merge の前にレビューを受け、`roster pr merge` で merge します）。いくつもの repo に渡る大きい課題は、Tech Lead メンバーがまとめ、repo ごとのメンバー（Software Engineer メンバー）を自分で起こします（依頼書・成果・レビューは、TPM メンバーを通らず、じかに届きます。repo のメンバーのレビューは、Tech Lead メンバーが見ます）。監査のメンバー（Auditor）だけは、TPM メンバーの回し方も見るので、Product Manager が起こします。

<figure data-archify="roles"></figure>

図: Product Manager（人）が、`roster start` で TPM メンバー（Technical Program Manager。`/tpm`）を、`roster audit start` で Auditor（`/audit`）を起こす。TPM メンバーは、`roster assign` で Software Engineer（`/software-engineer`）・DevOps Engineer（`/devops-engineer`）・Tech Lead（`/tech-lead`。いくつもの repo に渡る課題）を、`/dependabot-triage` で Sustaining Engineer（`/sustaining-engineer`）を起こす。Tech Lead は `roster member add` で repo ごとのメンバー（Software Engineer。`/software-engineer`）を起こす。Software Engineer と Tech Lead は、`roster ask review` で Staff Engineer（`/staff-engineer`）のメンバーを起こす（じかに頼み、判定もじかに返る）。

## 読む順

- [はじめる](/getting-started/): install と、TPM メンバーを起こす 1 行
- [skill](/skill/): skill セットと、skill ごとの起こす人・すること
- [メンバーのあいだの決まり](/protocol/): メンバーどうしの連絡の決まりがどこにあるかと、層の分け方
- [設定](/configuration/): 使う側の project に置く設定（課題管理・連携・インフラの環境）
- [運用](/operations/): repo を移す手順
- [開発](/development/): 試験・判定の道具・この docs の直し方
