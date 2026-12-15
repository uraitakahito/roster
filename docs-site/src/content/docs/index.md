---
title: roster
description: Product Manager（人）を Claude Code の各メンバーが助けるための skill の一式と、メンバーのあいだの決まりを受け持つ roster の CLI
---

roster は、Product Manager（人）を、Claude Code の各メンバーが助けるための skill の一式です。メンバーどうしのやりとり（メンバーを起こす・メッセージを送る・課題に記録する・共有の環境を守る）は `roster` の CLI が受け持ち、課題管理（Jira・GitHub の Issue）と連携（cmux）の道具は project ごとに設定で選びます。メンバーどうしのメッセージは、メッセージキュー（NATS JetStream）で配ります（cmux は、メンバーの居場所と状態を見せる道具で、メッセージは運びません）。

## skill で呼び出されるメンバー

Product Manager が TPM メンバーを起こし、TPM メンバーが課題ごとにほかのメンバーを起こします。Staff Engineer メンバーは、課題のメンバーがレビューを頼んだ時に、頼みの命令が、その課題のメンバーと並べて起動します（頼みと判定は、TPM メンバーを通らず、じかに届きます。PR はみな merge の前にレビューを受け、`roster pr merge` で merge します）。いくつもの repo に渡る大きい課題は、Tech Lead メンバーがまとめ、repo ごとのメンバー（Software Engineer メンバー）を自分で起こします（依頼書・成果・レビューは、TPM メンバーを通らず、じかに届きます。repo のメンバーのレビューは、Tech Lead メンバーが見ます）。監査のメンバー（Auditor）だけは、TPM メンバーの回し方も見るので、Product Manager が起こします。

<figure data-archify="roles"></figure>

<p class="sr-only">図: Product Manager（人）が、<code>roster start</code> で TPM メンバー（Technical Program Manager。<code>/tpm</code>）を、<code>roster audit start</code> で Auditor（<code>/audit</code>）を起こす。TPM メンバーは、<code>roster assign</code> で Software Engineer（<code>/software-engineer</code>）・DevOps Engineer（<code>/devops-engineer</code>）・Tech Lead（<code>/tech-lead</code>。いくつもの repo に渡る課題）を、<code>/dependabot-triage</code> で Sustaining Engineer（<code>/sustaining-engineer</code>）を起こす。Tech Lead は <code>roster member add</code> で repo ごとのメンバー（Software Engineer。<code>/software-engineer</code>）を起こす。Software Engineer と Tech Lead は、<code>roster ask review</code> で Staff Engineer（<code>/staff-engineer</code>）のメンバーを起こす（じかに頼み、判定もじかに返る）。</p>

## 読む順

- [はじめる](/getting-started/): install と、TPM メンバーを起こす 1 行
- [skill](/skill/): skill セットと、skill ごとの起こす人・すること
- [メンバーのあいだの決まり](/protocol/): メンバーどうしの連絡の決まりがどこにあるかと、層の分け方
- [設定](/configuration/): 使う側の project に置く設定（課題管理・連携・インフラの環境）
- [運用](/operations/): repo を移す手順
- [開発](/development/): 試験・判定の道具・この docs の直し方
