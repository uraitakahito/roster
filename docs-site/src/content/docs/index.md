---
title: roster
description: Product Manager（人）を Claude Code の各メンバーが助けるための skill の一式と、メンバーのあいだの決まりを受け持つ roster の CLI
---

roster は、Product Manager（人）を、Claude Code の各メンバーが助けるための skill の一式です。メンバーどうしのやりとり（メンバーを起こす・メッセージを送る・課題に記録する・共有の環境を守る）は `roster` の CLI が受け持ち、課題管理（Jira・GitHub の Issue）と連携（herdr）の道具は project ごとに設定で選びます。メンバーどうしのメッセージは、メッセージキュー（NATS JetStream）で配ります（herdr は、メンバーの居場所と状態を見せる道具で、メッセージは運びません）。

## skill で呼び出されるメンバー

Product Manager が TPM（Technical Program Manager）を起こします。TPM は、Product Manager の指示を受けて課題ごとにほかのメンバーを起こし、Product Manager とメンバーの間をつなぐメンバーです。Staff Engineer は、課題のメンバーがレビューを頼んだ時に、その課題のメンバーと並べて起動します（レビューのやりとりは、TPM を通らず、じかに行います。PR はみな merge の前にレビューを受け、`roster pr merge` で merge します）。いくつもの repo に渡る大きい課題は、Tech Lead がまとめ、repo ごとのメンバー（Software Engineer）を自分で起こします（依頼書・成果・レビューは、TPM を通らず、じかに届きます。repo のメンバーのレビューは、Tech Lead が見ます）。監査のメンバー（Auditor）だけは、TPM の回し方も見るので、Product Manager が起こします。

<figure data-archify="roles"></figure>

<p class="sr-only">図: Product Manager（人）が、<code>roster start</code> で TPM（Technical Program Manager。<code>/tpm</code>）を、<code>roster audit start</code> で Auditor（<code>/audit</code>）を起こす。TPM は、<code>roster assign</code> で Software Engineer（<code>/software-engineer</code>）・DevOps Engineer（<code>/devops-engineer</code>）・Tech Lead（<code>/tech-lead</code>。いくつもの repo に渡る課題）を、<code>/dependabot-triage</code> で Sustaining Engineer（<code>/sustaining-engineer</code>）を起こす。Tech Lead は <code>roster member add</code> で repo ごとのメンバー（Software Engineer。<code>/software-engineer</code>）を起こす。Software Engineer と Tech Lead は、<code>roster ask review</code> で Staff Engineer（<code>/staff-engineer</code>）を起こす（じかに頼み、判定もじかに返る）。</p>

## どこで動くか

メンバーと `roster` の命令は手元の環境で動きます。メッセージ・セッションの台帳・ページ・画面は、同じ環境の container が受け持ちます。

<figure data-archify="places"></figure>

図: 手元の環境では、メンバー（Claude Code）が `roster` の命令を打ち（hook も同じ命令を呼ぶ）、命令が台帳と記録を state の folder に書く。命令は、container の NATS にメッセージを送り、castlist にセッションを登録し、artifact-shelf にページを置き、message-records に送った記録を写す。届いたメッセージは、hook が NATS から取ってメンバーに渡す。画面の lightboard も container で動き、castlist・artifact-shelf・message-records を読む。GitHub の PR の CI が終わるのを `roster watch` が待ち、結果をメンバーに知らせる。

## 読む順

- [はじめる](/getting-started/): install と、TPM を起こす 1 行
- [skill](/skill/): skill セットと、skill ごとの起こす人・すること
- [メンバーのあいだの決まり](/protocol/): メンバーどうしの連絡の決まりがどこにあるかと、層の分け方
- [設定](/configuration/): 使う側の project に置く設定（課題管理・連携・インフラの環境）
- [運用](/operations/): repo を移す手順
- [開発](/development/): 試験・判定の道具・この docs の直し方
