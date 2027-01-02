---
title: roster
description: HUMAN（人）を Claude Code の各メンバーが助けるための skill の一式と、メンバーのあいだの決まりを受け持つ roster の CLI
---

roster は、HUMAN（人）を、Claude Code の各メンバーが助けるための skill の一式です。メンバーどうしのやりとり（メンバーを起こす・メッセージを送る・課題に記録する・共有の環境を守る）は `roster` の CLI が受け持ち、課題管理（Jira・GitHub の Issue）と連携（herdr）の道具は project ごとに設定で選びます。メンバーどうしのメッセージは、メッセージキュー（NATS JetStream）で配ります（herdr は、メンバーの居場所と状態を見せる道具で、メッセージは運びません）。

## skill で呼び出されるメンバー

HUMAN が `roster start` で、組織の Director（Director of Engineering）を起こします（組織が見つからない folder で打つと、その folder を班にし、隣に組織を組む案を出して [y/N] を聞きます。[はじめる](/getting-started/#組織を組む)）。Director は、いくつもの project（班）の TPM の上に立ち、班ごとの TPM と、班に共通の DevOps Engineer を起こし、作品（Blender の 3D のモデル・パワーポイントの基礎デザイン）の課題ごとに Visual Designer を起こします。TPM は、HUMAN の指示を受けて課題ごとにほかのメンバーを起こし、HUMAN とメンバーの間をつなぐメンバーです（組織では、HUMAN との間に Director が入ります）。Staff Engineer は、課題のメンバーがレビューを頼んだ時に、その課題のメンバーと並べて起動します（レビューのやりとりは、TPM を通らず、じかに行います。PR は全て merge の前にレビューを受け、`roster pr merge` で merge します）。いくつもの repo に渡る大きい課題は、Tech Lead がまとめ、repo ごとのメンバー（Software Engineer）を自分で起こします（依頼書・成果・レビューは、TPM を通らず、じかに届きます。repo のメンバーのレビューは、Tech Lead が見ます）。監査のメンバー（Auditor）だけは、TPM の回し方も見るので、HUMAN が起こします。

<figure data-archify="roles"></figure>

図: 組織の形。組織が無ければ、HUMAN が `roster start` で TPM を起こし、TPM が DevOps Engineer も `roster assign devops --role devops-engineer` で起こす。図の Director からの `roster assign` は、班の TPM へは `roster assign tpm/<班> --role tpm --cwd <班の folder>`、共通の DevOps Engineer へは `roster assign devops --role devops-engineer`、Visual Designer へは作品の課題ごとに `roster assign <Key> --role visual-designer`（Director だけが振れる）。

<p class="sr-only">図: HUMAN（人）が、<code>roster start</code> で Director of Engineering（<code>/director</code>）を、<code>roster audit start</code> で Auditor（<code>/audit</code>）を起こす。Director は、<code>roster assign</code> で班ごとの Technical Program Manager（<code>/tpm</code>）と共通の DevOps Engineer（<code>/devops-engineer</code>）を起こす。TPM は、<code>roster assign</code> で Software Engineer（<code>/software-engineer</code>）・Tech Lead（<code>/tech-lead</code>。いくつもの repo に渡る課題）を、<code>/dependabot-triage</code> で Sustaining Engineer（<code>/sustaining-engineer</code>）を起こす。Tech Lead は <code>roster member add</code> で repo ごとのメンバー（Software Engineer。<code>/software-engineer</code>）を起こす。Software Engineer と Tech Lead は、<code>roster ask review</code> で Staff Engineer（<code>/staff-engineer</code>）を起こす（じかに頼み、判定もじかに返る）。</p>

## どこで動くか

メンバーと `roster` の命令は手元の環境で動きます。メッセージ・セッションの台帳・ページ・画面・ローカルの課題は、同じ環境の container が受け持ちます。

<figure data-archify="places"></figure>

図: 手元の環境では、メンバー（Claude Code）が `roster` の命令を打ち（hook も同じ命令を呼ぶ）、命令が台帳と記録を state の folder に書く。命令は、container の NATS にメッセージを送り、castlist にセッションを登録し、artifact-shelf にページを置き、message-records に送った記録を写す。ローカルの課題は container の local-issues（`127.0.0.1:8811`）が持ち、命令が課題を作り・読み書きし（`roster key`・`roster task`）、外へ出す字を番号と題に照らす（[外へ出す字の守り](/local-issues/#外へ出す字の守り)）。届いたメッセージは、hook が NATS から取ってメンバーに渡す。画面の lightboard も container で動き、castlist・artifact-shelf・message-records を読む。GitHub の PR の CI が終わるのを `roster watch` が待ち、結果をメンバーに知らせる。

## 読む順

- [はじめる](/getting-started/): install と、組織を組む手順・`roster start` で起こす 1 行
- [skill](/skill/): skill セットと、skill ごとの起こす人・すること
- [メンバーのあいだの決まり](/protocol/): メンバーどうしの連絡の決まりがどこにあるかと、層の分け方
- [設定](/configuration/): 使う側の project に置く設定（課題管理・連携・インフラの環境）
- [運用](/operations/): repo を移す手順
- [開発](/development/): 試験・判定の道具・この docs の直し方
