/**
 * セッションを指す時の短い形。
 * @public
 */
export interface SessionSummary {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    /**
     * `<接頭辞>.<番号>`（番号は出し手と接頭辞ごとに 1 から）。
     * @public
     */
    name: string | undefined;
    /**
     * セッションの種類: `ai` か `human`。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、答えに要る enum のある操作の要求の例（`@httpRequestTests`）から、
     * 空の字の enum を作って落ちる試験を作るため。wire の形は enum と同じ字。ただし smithy diff は、string から enum への型の替えを
     * 壊す変わり（ERROR。ChangedShapeType）とする（2026-11-24 に確かめた）ので、enum に替えるなら v1.0.0 を出す前にする。
     * @public
     */
    kind: string | undefined;
}
/**
 * Describes one specific validation failure for an input member.
 * @public
 */
export interface ValidationExceptionField {
    /**
     * A JSONPointer expression to the structure member whose value failed to satisfy the modeled constraints.
     * @public
     */
    path: string | undefined;
    /**
     * A detailed description of the validation failure.
     * @public
     */
    message: string | undefined;
}
/**
 * 絞り込みの候補 1 つ: 値と、その値の記録の数。
 * @public
 */
export interface FacetCount {
    value: string | undefined;
    count: number | undefined;
    /**
     * 値に添える字。ある時だけ（1.3.0 から。今のメッセージの候補には付かない）。
     * @public
     */
    note?: string | undefined;
}
/**
 * @public
 */
export interface GetHealthInput {
}
/**
 * @public
 */
export interface GetHealthOutput {
    /**
     * いつも `ok`。
     * @public
     */
    status: string | undefined;
    /**
     * message-records のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * 起きてから、送り手の古い名（`actorIssuer`・`actorRef`）で来て、断った要求の数（4.0.0 から断る。3.x では受けた数）。
     * @public
     */
    legacySenderQueries: number | undefined;
}
/**
 * @public
 */
export interface GetMessageFacetsInput {
    /**
     * 今絞っている受け手の名（絞らない。候補に必ず入れる値）。
     * @public
     */
    to?: string | undefined;
    /**
     * 今絞っている送り手の名（絞らない。候補に必ず入れる値）。
     * @public
     */
    from?: string | undefined;
    /**
     * 今絞っている Key（絞らない。候補に必ず入れる値）。
     * @public
     */
    key?: string | undefined;
}
/**
 * @public
 */
export interface GetMessageFacetsOutput {
    /**
     * 状態（`MessageState` の字）ごとの数。
     * @public
     */
    states: FacetCount[] | undefined;
    /**
     * 受け手の名ごとの数。
     * @public
     */
    to: FacetCount[] | undefined;
    /**
     * 送り手の名ごとの数。
     * @public
     */
    from: FacetCount[] | undefined;
    /**
     * Key ごとの数。
     * @public
     */
    keys: FacetCount[] | undefined;
    /**
     * project ごとの数。
     * @public
     */
    projects: FacetCount[] | undefined;
}
/**
 * @public
 */
export interface ListMessagesInput {
    /**
     * URL の 1 段になる字（project・key・メッセージの Key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project?: string | undefined;
    /**
     * URL の 1 段になる字（project・key・メッセージの Key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key?: string | undefined;
    /**
     * 受け手の名（同じ値の物）。
     * @public
     */
    to?: string | undefined;
    /**
     * 送り手の名（同じ値の物）。
     * @public
     */
    from?: string | undefined;
    /**
     * メッセージの状態: `waiting`（まだ届いていない）・`delivered`（届いた）・`undeliverable`（渡せない）・`expired`（期限切れ）・
     * `carried`（ほかの道具で運んだ）。
     * @public
     */
    state?: string | undefined;
    /**
     * メッセージの見出しの名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで（名の一覧は持たない）。
     * @public
     */
    heading?: string | undefined;
    /**
     * 本文と `from`・`to` に含まれる字。
     * @public
     */
    q?: string | undefined;
    /**
     * `-sentAt`（新しい順。既定）か `sentAt`（古い順）。同じ時刻は置いた順（新しい順なら後に置いた物が先）。
     * @public
     */
    sort?: string | undefined;
    /**
     * 1 ページの数（既定 100）。
     * @public
     */
    maxResults?: number | undefined;
    /**
     * 前の答えの `nextToken`。
     * @public
     */
    nextToken?: string | undefined;
    /**
     * 道の id（同じ値の物。4.2.0 から）。`project` を書かなければ、project をまたいで探す。
     * @public
     */
    routeId?: string | undefined;
}
/**
 * 送り手の記録: 置いた時の付随する id と、castlist の答え（置いた時の物。後から書き換えない）。
 * @public
 */
export interface Sender {
    /**
     * 付随する id を出した物。
     * @public
     */
    issuer: string | undefined;
    /**
     * 付随する id。
     * @public
     */
    ref: string | undefined;
    /**
     * castlist が答えた時刻（答えの `asOf`）。`session` と一緒にだけある。
     * @public
     */
    resolvedAt?: Date | undefined;
    /**
     * castlist が答えたセッション。castlist の無い message-records が置いた物には無い。
     * @public
     */
    session?: SessionSummary | undefined;
}
/**
 * 一覧のメッセージの記録。
 * @public
 */
export interface Message {
    /**
     * URL の 1 段になる字（project・key・メッセージの Key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * メッセージの id: 英数字と `.`・`_`・`-` で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * Key（課題の名）。書いて置いた時だけ。
     * @public
     */
    key?: string | undefined;
    /**
     * メッセージの見出しの名。
     * @public
     */
    heading: string | undefined;
    /**
     * 送り手の名。
     * @public
     */
    from: string | undefined;
    /**
     * 受け手の名。
     * @public
     */
    to: string | undefined;
    /**
     * 本文（字のまま）。
     * @public
     */
    text: string | undefined;
    /**
     * 送った時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * メッセージの状態: `waiting`（まだ届いていない）・`delivered`（届いた）・`undeliverable`（渡せない）・`expired`（期限切れ）・
     * `carried`（ほかの道具で運んだ）。
     * @public
     */
    state: string | undefined;
    /**
     * 届いた時刻（初めに書かれた物）。まだ無ければ無い。
     * @public
     */
    deliveredAt?: Date | undefined;
    /**
     * どの時に渡したかの名。書いていなければ無い。
     * @public
     */
    via?: string | undefined;
    /**
     * 受け手に本文を出した回数（呼ぶ側が数えて書く）。書いていなければ無い。
     * @public
     */
    deliveries?: number | undefined;
    /**
     * 返事の先のメッセージの id。書いて置いた時だけ。
     * @public
     */
    replyTo?: string | undefined;
    /**
     * message-records が初めて受けた時刻。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 最後に書き足された時刻（置いただけなら `createdAt` と同じ）。
     * @public
     */
    updatedAt: Date | undefined;
    /**
     * 送り手（castlist で確かめた物）。「送った側」の書き込み（`waiting`・`carried`）に、付随する id を書いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 宛先の project の名（ほかの project の受け手へ送った物）。書いて置いた時だけ。
     * @public
     */
    toProject?: string | undefined;
    /**
     * 道の id（道を開いた頼みの id）。書いて置いた時だけ（4.2.0 より前の記録には無い）。
     * @public
     */
    routeId?: string | undefined;
    /**
     * 元の頼みの id。書いて置いた時だけ。
     * @public
     */
    causeId?: string | undefined;
    /**
     * 道への入り方。書いて置いた時だけ。
     * @public
     */
    causeBy?: string | undefined;
    /**
     * `ask-ceo`（前の名 `ask-pm`。同じ物）の行だけ: TPM が CEO に伝えた時刻。書いて置いた時だけ。
     * @public
     */
    relayedAt?: Date | undefined;
    /**
     * `ceoInputAt` の前の名（同じ値を載せる。5.0.x までの呼び手のため。C4 で外す）。
     * @public
     */
    pmInputAt?: Date | undefined;
    /**
     * `answer` の行だけ: answer の前の、TPM の居場所への最後の人の入力の時刻。書いて置いた時だけ（5.1.0 から）。
     * @public
     */
    ceoInputAt?: Date | undefined;
}
/**
 * @public
 */
export interface ListMessagesOutput {
    messages: Message[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface PutMessageInput {
    /**
     * project の名。`api`・`.`・`..` は置けない（server が 400）。
     * @public
     */
    project: string | undefined;
    /**
     * メッセージの id（呼ぶ側が付ける。project の中で 1 つ）。`.`・`..` は置けない（server が 400）。
     * @public
     */
    id: string | undefined;
    /**
     * 古い名（今の `sessionIssuer`）。4.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 3.1.0) sessionIssuer を使う
     * @public
     */
    actorIssuer?: string | undefined;
    /**
     * 古い名（今の `sessionRef`）。4.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 3.1.0) sessionRef を使う
     * @public
     */
    actorRef?: string | undefined;
    /**
     * Key（課題の名）。`.`・`..` は置けない（server が 400）。
     * @public
     */
    key?: string | undefined;
    /**
     * メッセージの見出しの名。
     * @public
     */
    heading: string | undefined;
    /**
     * 送り手の名。
     * @public
     */
    from: string | undefined;
    /**
     * 受け手の名。
     * @public
     */
    to: string | undefined;
    /**
     * 本文。字のまま持つ（HTML として解釈しない）。
     * @public
     */
    text: string | undefined;
    /**
     * 送った時刻（UTC・ミリ秒まで）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 状態。書き足す時は、今の状態より強い時だけ替わる。
     * @public
     */
    state: string | undefined;
    /**
     * 届いた時刻（UTC・ミリ秒まで）。まだ無い時だけ入る。
     * @public
     */
    deliveredAt?: Date | undefined;
    /**
     * どの時に渡したかの名。
     * @public
     */
    via?: string | undefined;
    /**
     * 受け手に本文を出した回数（呼ぶ側が数えて書く）。書き足す時は、大きい方を保つ。
     * @public
     */
    deliveries?: number | undefined;
    /**
     * 返事の先のメッセージの id。
     * @public
     */
    replyTo?: string | undefined;
    /**
     * 付随する id を出した物（`sessionRef` と組。片方だけは 400）。
     * @public
     */
    sessionIssuer?: string | undefined;
    /**
     * 付随する id（`種類:値`。`sessionIssuer` と組。片方だけは 400）。
     * @public
     */
    sessionRef?: string | undefined;
    /**
     * 宛先の project の名（ほかの project の受け手へ送った物だけ）。`key` と同じ形（`.`・`..` は置けない。server が 400）。
     * @public
     */
    toProject?: string | undefined;
    /**
     * 道の id（道を開いた頼みの id。4.2.0 から）。記録がまだ空なら入れ、もう入っていれば替えない。
     * @public
     */
    routeId?: string | undefined;
    /**
     * 元の頼みの id（この送りを出す元になった頼み。道を開いた頼みと、返事の先で道に入った物には無い）。記録がまだ空なら入れる。
     * @public
     */
    causeId?: string | undefined;
    /**
     * 道への入り方。記録がまだ空なら入れる。`outside` の記録は `routeId`・`causeId` を持てない（合わせた記録で見る。server が 400）。
     * @public
     */
    causeBy?: string | undefined;
    /**
     * `ask-ceo`（前の名 `ask-pm`。同じ物）の行だけ: TPM が CEO に伝えた時刻（UTC・ミリ秒まで）。記録がまだ空なら入れる（後から書き足す）。
     * @public
     */
    relayedAt?: Date | undefined;
    /**
     * `ceoInputAt` の前の名（同じ物。5.0.x までの呼び手のため。C4 で外す）。
     * @public
     */
    pmInputAt?: Date | undefined;
    /**
     * `answer` の行だけ: answer の前の、TPM の居場所への最後の人の入力の時刻（UTC・ミリ秒まで。5.1.0 から）。記録がまだ空なら入れる。
     * `pmInputAt` と両方を書くなら同じ時刻にする（違えば 400）。
     * @public
     */
    ceoInputAt?: Date | undefined;
}
/**
 * メッセージの記録の欄。
 * @public
 */
export interface PutMessageOutput {
    /**
     * URL の 1 段になる字（project・key・メッセージの Key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * メッセージの id: 英数字と `.`・`_`・`-` で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * Key（課題の名）。書いて置いた時だけ。
     * @public
     */
    key?: string | undefined;
    /**
     * メッセージの見出しの名。
     * @public
     */
    heading: string | undefined;
    /**
     * 送り手の名。
     * @public
     */
    from: string | undefined;
    /**
     * 受け手の名。
     * @public
     */
    to: string | undefined;
    /**
     * 本文（字のまま）。
     * @public
     */
    text: string | undefined;
    /**
     * 送った時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * メッセージの状態: `waiting`（まだ届いていない）・`delivered`（届いた）・`undeliverable`（渡せない）・`expired`（期限切れ）・
     * `carried`（ほかの道具で運んだ）。
     * @public
     */
    state: string | undefined;
    /**
     * 届いた時刻（初めに書かれた物）。まだ無ければ無い。
     * @public
     */
    deliveredAt?: Date | undefined;
    /**
     * どの時に渡したかの名。書いていなければ無い。
     * @public
     */
    via?: string | undefined;
    /**
     * 受け手に本文を出した回数（呼ぶ側が数えて書く）。書いていなければ無い。
     * @public
     */
    deliveries?: number | undefined;
    /**
     * 返事の先のメッセージの id。書いて置いた時だけ。
     * @public
     */
    replyTo?: string | undefined;
    /**
     * message-records が初めて受けた時刻。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 最後に書き足された時刻（置いただけなら `createdAt` と同じ）。
     * @public
     */
    updatedAt: Date | undefined;
    /**
     * 送り手（castlist で確かめた物）。「送った側」の書き込み（`waiting`・`carried`）に、付随する id を書いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 新しく作れば 201、もうある id に書き足せば 200。
     * @public
     */
    status: number | undefined;
    /**
     * 宛先の project の名（ほかの project の受け手へ送った物）。書いて置いた時だけ。
     * @public
     */
    toProject?: string | undefined;
    /**
     * 道の id（道を開いた頼みの id。4.2.0 から）。書いて置いた時だけ。
     * @public
     */
    routeId?: string | undefined;
    /**
     * 元の頼みの id（この送りを出す元になった頼み。道を開いた頼みと、返事の先で道に入った物には無い）。書いて置いた時だけ。
     * @public
     */
    causeId?: string | undefined;
    /**
     * 道への入り方。書いて置いた時だけ。
     * @public
     */
    causeBy?: string | undefined;
    /**
     * `ask-ceo`（前の名 `ask-pm`。同じ物）の行だけ: TPM が CEO に伝えた時刻（UTC・ミリ秒まで）。書いて置いた時だけ。
     * @public
     */
    relayedAt?: Date | undefined;
    /**
     * `ceoInputAt` の前の名（同じ値を載せる。5.0.x までの呼び手のため。C4 で外す）。
     * @public
     */
    pmInputAt?: Date | undefined;
    /**
     * `answer` の行だけ: answer の前の、TPM の居場所への最後の人の入力の時刻（UTC・ミリ秒まで。5.1.0 から）。書いて置いた時だけ。
     * @public
     */
    ceoInputAt?: Date | undefined;
}
