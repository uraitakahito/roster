import type { DocumentType as __DocumentType } from "@smithy/types";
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
 * 付随する id 1 つ（claude.session・tpm.person・cmux.workspace.ref など）。
 * @public
 */
export interface Binding {
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    type: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    value: string | undefined;
}
/**
 * @public
 */
export interface GetGraphInput {
    /**
     * このラベル（`鍵:値`）を持つセッション。
     * @public
     */
    label?: string | undefined;
    /**
     * 登録を受けた時刻の窓の始め（含む）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 登録を受けた時刻の窓の終わり（含む）。
     * @public
     */
    to?: Date | undefined;
}
/**
 * 線 1 つ（欄は LinkFields）。
 * @public
 */
export interface Link {
    /**
     * 送り手が付ける id（出来事・線・model と effort・トークンの使用量・仕事の出来事・リクエストの間隔と cache・待ち）: 空白の無い ASCII の印字できる字で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 線の種類: 起こした（`launched`）・後を継いだ（`continued`）。
     * @public
     */
    type: string | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    from: string | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    to: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
}
/**
 * model と effort 1 つ（欄は SettingFields）。
 * @public
 */
export interface Setting {
    /**
     * 送り手の id。登録の時に頼んだ物には無い。
     * @public
     */
    id?: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort: string | undefined;
    /**
     * model と effort の出: 頼んだ（`requested`）・見た（`observed`）。
     * @public
     */
    source: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * 今の状態。
 * @public
 */
export interface SessionState {
    /**
     * 居る・居ないを替える出来事（6 種）の最新の種類（受けた順で）。1 つも無ければ無い。
     * @public
     */
    presence?: string | undefined;
    /**
     * 居るか（`presence` が entered・reentered・forked）。
     * @public
     */
    present: boolean | undefined;
    /**
     * 今の停止が推し（最後の居る出来事より後の初めの退場が、`detail.inferred` が JSON の true の `closed`）か。居る間は false。
     * @public
     */
    inferred: boolean | undefined;
    /**
     * 初めの `entered` を受けた時刻。
     * @public
     */
    enteredAt?: Date | undefined;
    /**
     * 最後の退場（cleared・exited・closed）を受けた時刻。
     * @public
     */
    exitedAt?: Date | undefined;
}
/**
 * 図の点 1 つ: 登録の欄と、今の状態と、最新の model と effort。
 * @public
 */
export interface GraphNode {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    /**
     * `<接頭辞>.<番号>`。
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
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * 登録の送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 登録を受けた castlist の時刻。
     * @public
     */
    receivedAt: Date | undefined;
    /**
     * 送り手の時刻と受けた時刻が 5 分より離れていたか。
     * @public
     */
    clockSkew: boolean | undefined;
    /**
     * 今の状態（GetSession の state と同じ形）。
     * @public
     */
    state: SessionState | undefined;
    /**
     * model と effort の最新（受けた順で）。1 つも無ければ無い。
     * @public
     */
    currentSettings?: Setting | undefined;
}
/**
 * @public
 */
export interface GetGraphOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 絞った組と、組に触れる線の向こうの端のセッション（受けた順）。
     * @public
     */
    nodes: GraphNode[] | undefined;
    /**
     * 組に触れる線の全部（受けた順）。
     * @public
     */
    edges: Link[] | undefined;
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
     * castlist のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * castlist の今の時刻。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface GetRequestIntervalFrameInput {
    /**
     * リクエストの時刻（`at`）の窓の始め（含む）。
     * @public
     */
    from: Date | undefined;
    /**
     * リクエストの時刻（`at`）の窓の終わり（含まない）。`from` から 31 日まで。
     * @public
     */
    to: Date | undefined;
    /**
     * 続きの印（前のページの答えの `next` を、そのまま渡す。7.4.0 から）。
     * @public
     */
    next?: string | undefined;
}
/**
 * 言語ごとの字。
 * @public
 */
export interface FrameText {
    ja: string | undefined;
    en: string | undefined;
}
/**
 * link の名（言語ごとの字。どちらも任意）。
 * @public
 */
export interface FrameLinkLabel {
    ja?: string | undefined;
    en?: string | undefined;
}
/**
 * 値からの link 1 つ。
 * @public
 */
export interface FrameLink {
    /**
     * link の型（http(s) の絶対 URL。置き字 `\{列の名\}` に、その行の値が入る）。
     * @public
     */
    url: string | undefined;
    /**
     * link の名（言語ごとの字。どちらも任意）。
     * @public
     */
    label?: FrameLinkLabel | undefined;
    /**
     * link を出さない値の字（16 まで）。
     * @public
     */
    except?: string[] | undefined;
}
/**
 * 解説の 1 行（言語ごとの字。どちらか 1 つは在る）。
 * @public
 */
export interface FrameValueNoteText {
    ja?: string | undefined;
    en?: string | undefined;
}
/**
 * 値 1 つの解説。
 * @public
 */
export interface FrameValueNote {
    /**
     * 解説の 1 行（言語ごとの字。どちらか 1 つは在る）。
     * @public
     */
    text: FrameValueNoteText | undefined;
    /**
     * 詳しいページ（http(s) の絶対 URL）。
     * @public
     */
    url?: string | undefined;
}
/**
 * 列の値の解説（1 行の文と、詳しいページの URL）。
 * @public
 */
export interface FrameValueNotes {
    /**
     * 解説の全体のページ（http(s) の絶対 URL）。
     * @public
     */
    page?: string | undefined;
    /**
     * 値の字ごとの解説（200 件まで）。
     * @public
     */
    items: Record<string, FrameValueNote> | undefined;
}
/**
 * frame の列の記述（heptascope の受け渡しの `fields` の 1 つ）。
 * @public
 */
export interface FrameField {
    name: string | undefined;
    /**
     * `datetime`・`string`・`integer`・`number`。
     * @public
     */
    type: string | undefined;
    /**
     * `time`・`dimension`・`measure`。
     * @public
     */
    role: string | undefined;
    /**
     * 言語ごとの字。
     * @public
     */
    label?: FrameText | undefined;
    /**
     * 言語ごとの字。
     * @public
     */
    description?: FrameText | undefined;
    /**
     * UCUM の単位。
     * @public
     */
    unit?: string | undefined;
    /**
     * ISO 4217 の通貨。
     * @public
     */
    currency?: string | undefined;
    /**
     * 既定で log の軸にするか。
     * @public
     */
    log?: boolean | undefined;
    /**
     * log の軸の下の端（正の数）。無ければ 1。
     * @public
     */
    floor?: number | undefined;
    /**
     * `time` の列だけ。点に束ねる時の枠（ISO 8601 の長さ。例 `PT1H`）。
     * @public
     */
    bucket?: string | undefined;
    /**
     * `dimension` の列だけ。真なら、束ねる時の鍵。
     * @public
     */
    key?: boolean | undefined;
    /**
     * `dimension` の列の値が何の鍵か（例 `session`）。heptascope が同じ印の列どうしで表を結ぶ。
     * @public
     */
    entity?: string | undefined;
    /**
     * 真なら、束ねと結びの鍵には使うが、画面の欄の選び・絞り・表には出さない。
     * @public
     */
    hidden?: boolean | undefined;
    /**
     * 束ねる時のまとめ方（`sum` などの字か、`\{"ratio": [分子, 分母]\}`）。
     * @public
     */
    aggregate?: __DocumentType | undefined;
    /**
     * 数を見せる時の小数の桁（数 n なら n 桁に固定、`\{"min": n, "max": m\}` なら n 桁から m 桁）。
     * @public
     */
    decimals?: __DocumentType | undefined;
    /**
     * 列を説明する用語集の項の URL（http(s) の絶対 URL）。設定 `CASTLIST_FRAME_GLOSSARY_URL` が在る時だけ。
     * @public
     */
    term?: string | undefined;
    /**
     * 値からの link（4 つまで）。設定 `CASTLIST_FRAME_LINKS` に、この列を書いた時だけ。
     * @public
     */
    links?: FrameLink[] | undefined;
    /**
     * 値の解説。使用量の表の列 `agent` だけ。設定 `CASTLIST_FRAME_AGENT_DOCS_URL` の file を読めている時だけ。
     * @public
     */
    valueNotes?: FrameValueNotes | undefined;
}
/**
 * frame の出どころ。
 * @public
 */
export interface FrameSource {
    name: string | undefined;
    /**
     * 言語ごとの字。
     * @public
     */
    title?: FrameText | undefined;
}
/**
 * @public
 */
export interface GetRequestIntervalFrameOutput {
    /**
     * 受け渡しのバージョン（`heptascope/1`）。
     * @public
     */
    protocol: string | undefined;
    /**
     * frame の出どころ。
     * @public
     */
    source: FrameSource | undefined;
    /**
     * 問いの窓の始め。
     * @public
     */
    from: Date | undefined;
    /**
     * 問いの窓の終わり。
     * @public
     */
    to: Date | undefined;
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 列の記述（`values` と同じ並び）。
     * @public
     */
    fields: FrameField[] | undefined;
    /**
     * 列ごとの値の並び（どの列も同じ長さ。無い値は null）。
     * @public
     */
    values: (__DocumentType | null)[][] | undefined;
    /**
     * 行を切ったか（7.4.0 からページに分けるので、いつも false。7.3.0 までは、答えの大きさの上限で古い方の行を切ると true）。
     * @public
     */
    truncated: boolean | undefined;
    /**
     * 切った訳。7.4.0 からは書かない（7.3.0 までは、切った時に `size`）。
     * @public
     */
    truncatedBy?: string | undefined;
    /**
     * 画面の手がかり（既定の散布図の軸と色・使用量と仕事の表との結び）。
     * @public
     */
    hints: __DocumentType | undefined;
    /**
     * 続きの印（7.4.0 から。欄の並びを変えないよう終わりに置く）。窓の行がこのページで終わりなら無い。
     * @public
     */
    next?: string | undefined;
}
/**
 * @public
 */
export interface GetSessionInput {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * 付随する id 1 つ（行のまま）。
 * @public
 */
export interface SessionBinding {
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    issuer: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    type: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    value: string | undefined;
    /**
     * 鍵か（登録の初めの物）。
     * @public
     */
    isKey: boolean | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
}
/**
 * 出来事 1 つ（欄は EventFields）。
 * @public
 */
export interface Event {
    /**
     * 送り手が付ける id（出来事・線・model と effort・トークンの使用量・仕事の出来事・リクエストの間隔と cache・待ち）: 空白の無い ASCII の印字できる字で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 出来事の種類（10 種）。
     * 居る・居ないを替えるのは entered・reentered・forked（居る）と cleared・exited・closed（居ない）。
     * @public
     */
    type: string | undefined;
    /**
     * 送られた JSON の物と同じ中身（無ければ空の物）。鍵の順と字の並びは、送られた物と同じとは限らない。
     * @public
     */
    detail: __DocumentType | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface GetSessionOutput {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    /**
     * `<接頭辞>.<番号>`。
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
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * 登録の送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 登録を受けた castlist の時刻。
     * @public
     */
    receivedAt: Date | undefined;
    /**
     * 送り手の時刻と受けた時刻が 5 分より離れていたか。
     * @public
     */
    clockSkew: boolean | undefined;
    /**
     * ラベル（登録の時に書いた物）。
     * @public
     */
    labels: Record<string, string> | undefined;
    /**
     * 付随する id の全部（受けた順）。
     * @public
     */
    bindings: SessionBinding[] | undefined;
    /**
     * 種類ごとの最新（種類の順）。
     * @public
     */
    currentBindings: SessionBinding[] | undefined;
    /**
     * 出来事の全部（受けた順）。
     * @public
     */
    events: Event[] | undefined;
    /**
     * model と effort の全部（受けた順）。
     * @public
     */
    settings: Setting[] | undefined;
    /**
     * model と effort の最新（受けた順で）。1 つも無ければ無い。
     * @public
     */
    currentSettings?: Setting | undefined;
    /**
     * このセッションへの線（受けた順）。
     * @public
     */
    linksIn: Link[] | undefined;
    /**
     * このセッションからの線（受けた順）。
     * @public
     */
    linksOut: Link[] | undefined;
    /**
     * 今の状態。
     * @public
     */
    state: SessionState | undefined;
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * セッションを動かす CLI の名（6.1.0 から。例 `claude`・`codex`）。登録で送られなかった行は、鍵の付随する id の種類（`claude.session`・`codex.session`）から引く。どちらでも分からなければ無い。
     * @public
     */
    cli?: string | undefined;
    /**
     * 外へ書く課題の名（7.3.0 から。登録の `externalKey` のまま）。登録で送られなかったセッションには無い。
     * @public
     */
    externalKey?: string | undefined;
}
/**
 * @public
 */
export interface GetSessionLineageInput {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
    /**
     * `up`・`down`・`both`（既定）。
     * @public
     */
    direction?: string | undefined;
    /**
     * 辿る段の数（1 から 20）。無ければ上 20 段・下 1 段。
     * @public
     */
    depth?: number | undefined;
    /**
     * 線の種類で絞る（上りと下りの両方）。
     * @public
     */
    type?: string | undefined;
}
/**
 * セッションの最後の待ち（PutWait の行から）。
 * @public
 */
export interface SessionWait {
    /**
     * 待ちの種類（7 種）: `work`（作業中）・`ceo`（CEO の答え待ち。6.5.0 から）・`pm`（`ceo` の前の名。同じ意味で受け続ける）・
     * `tpm`（TPM メンバーの答え待ち）・`review`（レビュー待ち）・`lead`（Tech Lead メンバーの答え待ち）・`other`（ほか。メッセージキューが
     * 応えない時の表示など）。castlist は送られた字をそのまま残して返し、`pm` を `ceo` に読み替えない。
     * @public
     */
    kind: string | undefined;
    /**
     * 待ちの字（送られた時だけ）。
     * @public
     */
    text?: string | undefined;
    /**
     * CEO の手を待っているか。
     * @public
     */
    hand: boolean | undefined;
    /**
     * 送り手が待ちを替えた時刻。
     * @public
     */
    changedAt: Date | undefined;
    /**
     * `changedAt` が受けた時刻より 5 分を越えて後（送り手の時計が進んでいる見込み。止まっている時間は分からない）。
     * @public
     */
    skewed: boolean | undefined;
}
/**
 * 一覧の 1 行（セッション）。
 * @public
 */
export interface SessionRow {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    name: string | undefined;
    /**
     * セッションの種類: `ai` か `human`。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、答えに要る enum のある操作の要求の例（`@httpRequestTests`）から、
     * 空の字の enum を作って落ちる試験を作るため。wire の形は enum と同じ字。ただし smithy diff は、string から enum への型の替えを
     * 壊す変わり（ERROR。ChangedShapeType）とする（2026-11-24 に確かめた）ので、enum に替えるなら v1.0.0 を出す前にする。
     * @public
     */
    kind: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    issuer: string | undefined;
    /**
     * 登録の送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 登録を受けた castlist の時刻。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * ラベル（JSON の鍵の順は決まらない）。
     * @public
     */
    labels: Record<string, string> | undefined;
    /**
     * 初めの登場（entered・reentered・forked）を受けた時刻。
     * @public
     */
    firstEnteredAt?: Date | undefined;
    /**
     * 最後の退場（cleared・exited・closed）を受けた時刻。
     * @public
     */
    lastExitedAt?: Date | undefined;
    /**
     * 最後の退場の種類。
     * @public
     */
    lastExitType?: string | undefined;
    /**
     * 今稼働中か。
     * @public
     */
    present: boolean | undefined;
    /**
     * 今の停止が推しか（GetSession の `state.inferred` と同じ）。
     * @public
     */
    inferred: boolean | undefined;
    /**
     * 稼働を替える出来事（6 種）の最新の種類（GetSession の `state.presence` と同じ）。1 つも無ければ無い。
     * 1.1.0 で足した欄（前のバージョンの答えには無い）。
     * @public
     */
    presence?: string | undefined;
    /**
     * 時刻ずれの行（登録・出来事・model と effort のどれか）を持つか（ListSessions の絞りの `skewed` と同じ意味。線は見ない）。
     * `clockSkew` は登録だけの印で、これとは別。1.1.0 で足した欄（前のバージョンの答えには無い）。
     * @public
     */
    skewed?: boolean | undefined;
    /**
     * 最新の model（受けた順で）。
     * @public
     */
    model?: string | undefined;
    /**
     * 最新の effort（受けた順で）。
     * @public
     */
    effort?: string | undefined;
    /**
     * セッションの盤（lightboard の時系列の画面で、そのセッションを選んだ画面）の path と query（`/timeline?session=\{id\}`）。画面は lightboard が出す（castlist は 2.0.0 から画面を持たない）。7.0.0 までは前の画面の名（相関図）の path（`/graph/network?session=\{id\}`）、3.3.0 より前はプロフィールの path（`/actors/\{id\}`）で、どちらも今の lightboard は送らない（開くと 404）。
     * @public
     */
    url: string | undefined;
    /**
     * セッションを動かす CLI の名（6.1.0 から。例 `claude`・`codex`）。登録で送られなかった行は、鍵の付随する id の種類（`claude.session`・`codex.session`）から引く。どちらでも分からなければ無い。
     * @public
     */
    cli?: string | undefined;
    /**
     * 最後の待ち（`n` のいちばん大きい行。6.2.0 から）。ListSessions に `include=wait` を付けた時だけ、待ちのあるセッションに在る。
     * @public
     */
    wait?: SessionWait | undefined;
    /**
     * 最後に道具を呼んだ時刻（鍵の `claude.session` の道具の呼びのうち、`kind` が `tool` の最後の `at`。6.2.0 から）。
     * 道具の呼びは、その会話の id を鍵として初めに持ったセッションだけに当てる（別の出し手が後から同じ値を鍵にしたセッションには付かない）。
     * ListSessions に `include=wait` を付けた時だけ、道具の呼びのあるセッションに在る。
     * @public
     */
    lastActiveAt?: Date | undefined;
    /**
     * 外へ書く課題の名（7.3.0 から。登録の `externalKey` のまま）。登録で送られなかったセッションには無い。
     * lightboard が、CI の run（branch の頭の Key）を、それを受け持つセッションに結ぶのに読む。
     * @public
     */
    externalKey?: string | undefined;
}
/**
 * @public
 */
export interface GetSessionLineageOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 起点のセッション。
     * @public
     */
    sessionId: string | undefined;
    /**
     * 起点と、辿って着いたセッション（初めの登場の順。同じなら受けた順）。
     * @public
     */
    nodes: SessionRow[] | undefined;
    /**
     * 辿った線（受けた順）。
     * @public
     */
    edges: Link[] | undefined;
}
/**
 * @public
 */
export interface GetSessionSettingAtInput {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
    /**
     * 効いていた物を引く時刻。
     * @public
     */
    time: Date | undefined;
}
/**
 * @public
 */
export interface GetSessionSettingAtOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
    /**
     * 問いの時刻を、比べた形（UTC・ミリ秒まで）に直した物。
     * @public
     */
    at: Date | undefined;
    /**
     * その時に効いていた行。無ければ無い。
     * @public
     */
    setting?: Setting | undefined;
}
/**
 * @public
 */
export interface GetTimelineInput {
    /**
     * このラベル（`鍵:値`）を持つセッション。
     * @public
     */
    label?: string | undefined;
    /**
     * 登録を受けた時刻の窓の始め（含む）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 登録を受けた時刻の窓の終わり（含む）。
     * @public
     */
    to?: Date | undefined;
}
/**
 * タイムラインの出来事 1 つ（帯と印に要る欄だけ。`detail` の全部は GetSession・ListEvents で読む）。
 * @public
 */
export interface TimelineEvent {
    /**
     * 出来事の種類（10 種）。
     * 居る・居ないを替えるのは entered・reentered・forked（居る）と cleared・exited・closed（居ない）。
     * @public
     */
    type: string | undefined;
    /**
     * 出来事を受けた castlist の時刻。
     * @public
     */
    receivedAt: Date | undefined;
    /**
     * 推しの幕引きか（`closed` で、`detail.inferred` が JSON の true）。
     * @public
     */
    inferred: boolean | undefined;
    /**
     * `detail.reason`（字の時だけ）。
     * @public
     */
    reason?: string | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface GetTimelineOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 絞った組と、組に触れる線の向こうの端のセッション（受けた順）。GetGraph の `nodes` と同じ。
     * @public
     */
    nodes: GraphNode[] | undefined;
    /**
     * 組に触れる線の全部（受けた順）。GetGraph の `edges` と同じ。
     * @public
     */
    edges: Link[] | undefined;
    /**
     * 点のセッションの出来事の全部（受けた順）。
     * @public
     */
    events: TimelineEvent[] | undefined;
    /**
     * 点のセッションの model と effort の行の全部（受けた順）。
     * @public
     */
    settings: Setting[] | undefined;
}
/**
 * @public
 */
export interface GetToolUseFrameInput {
    /**
     * 出来事の時刻（`at`）の窓の始め（含む）。
     * @public
     */
    from: Date | undefined;
    /**
     * 出来事の時刻（`at`）の窓の終わり（含まない）。`from` から 31 日まで。
     * @public
     */
    to: Date | undefined;
    /**
     * 続きの印（前のページの答えの `next` を、そのまま渡す。7.4.0 から）。
     * @public
     */
    next?: string | undefined;
}
/**
 * 道具の呼びの frame の、行にしなかった物の数。
 * @public
 */
export interface ToolUseNotes {
    /**
     * 窓の出来事のうち、当たるセッションの無い（名乗っていない会話の）出来事の数。
     * @public
     */
    unboundRows: number | undefined;
}
/**
 * @public
 */
export interface GetToolUseFrameOutput {
    /**
     * 受け渡しのバージョン（`heptascope/1`）。
     * @public
     */
    protocol: string | undefined;
    /**
     * frame の出どころ。
     * @public
     */
    source: FrameSource | undefined;
    /**
     * 問いの窓の始め。
     * @public
     */
    from: Date | undefined;
    /**
     * 問いの窓の終わり。
     * @public
     */
    to: Date | undefined;
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 列の記述（`values` と同じ並び）。
     * @public
     */
    fields: FrameField[] | undefined;
    /**
     * 列ごとの値の並び（どの列も同じ長さ。無い値は null）。
     * @public
     */
    values: (__DocumentType | null)[][] | undefined;
    /**
     * 行を切ったか（7.4.0 からページに分けるので、いつも false。7.3.0 までは、答えの大きさの上限で古い方の行を切ると true）。
     * @public
     */
    truncated: boolean | undefined;
    /**
     * 切った訳。7.4.0 からは書かない（7.3.0 までは、切った時に `size`）。
     * @public
     */
    truncatedBy?: string | undefined;
    /**
     * 画面の手がかり（主の量・既定の散布図と空間の軸・使用量と仕事の表との結び）。
     * @public
     */
    hints: __DocumentType | undefined;
    /**
     * 行にしなかった物の数。
     * @public
     */
    notes: ToolUseNotes | undefined;
    /**
     * 続きの印（7.4.0 から。欄の並びを変えないよう終わりに置く）。窓の行がこのページで終わりなら無い。
     * @public
     */
    next?: string | undefined;
}
/**
 * @public
 */
export interface GetUsageFrameInput {
    /**
     * 時刻の窓の始め（含む）。
     * @public
     */
    from: Date | undefined;
    /**
     * 時刻の窓の終わり（含まない）。`from` から 366 日まで。
     * @public
     */
    to: Date | undefined;
    /**
     * 表の名（`usage`・`events`・`work`）。無ければ `usage`。
     * @public
     */
    table?: string | undefined;
    /**
     * 続きの印（前のページの答えの `next` を、そのまま渡す）。
     * @public
     */
    next?: string | undefined;
}
/**
 * @public
 */
export interface GetUsageFrameOutput {
    /**
     * 受け渡しのバージョン（`heptascope/1`）。
     * @public
     */
    protocol: string | undefined;
    /**
     * frame の出どころ。
     * @public
     */
    source: FrameSource | undefined;
    /**
     * 答えた表の名。
     * @public
     */
    table: string | undefined;
    /**
     * 問いの窓の始め。
     * @public
     */
    from: Date | undefined;
    /**
     * 問いの窓の終わり。
     * @public
     */
    to: Date | undefined;
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 列の記述（`values` と同じ並び）。
     * @public
     */
    fields: FrameField[] | undefined;
    /**
     * 列ごとの値の並び（どの列も同じ長さ。無い値は null）。
     * @public
     */
    values: (__DocumentType | null)[][] | undefined;
    /**
     * 続きの印。窓の行がこのページで終わりなら無い。
     * @public
     */
    next?: string | undefined;
    /**
     * 行を切ったか（ページに分けるので、いつも false）。
     * @public
     */
    truncated: boolean | undefined;
    /**
     * 画面の手がかり（既定の軸と色・主の量・見せる画面・表どうしの結び・表の一覧）。
     * @public
     */
    hints: __DocumentType | undefined;
}
/**
 * @public
 */
export interface ListEventsInput {
    /**
     * 出来事の種類。重ねれば、どれか。
     * @public
     */
    type?: string[] | undefined;
    /**
     * 受けた時刻の窓の始め（含む）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 受けた時刻の窓の終わり（含む）。
     * @public
     */
    to?: Date | undefined;
    /**
     * `detail.reason` がこの字と等しい。
     * @public
     */
    reason?: string | undefined;
    /**
     * `detail.source` がこの字と等しい。
     * @public
     */
    source?: string | undefined;
    /**
     * 時刻ずれの行（true だけ）。
     * @public
     */
    skewed?: boolean | undefined;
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
     * このセッションの出来事。
     * @public
     */
    session?: string | undefined;
}
/**
 * 探した出来事の 1 行（出来事の欄に、セッションの名を足した物）。
 * @public
 */
export interface EventRow {
    /**
     * 送り手が付ける id（出来事・線・model と effort・トークンの使用量・仕事の出来事・リクエストの間隔と cache・待ち）: 空白の無い ASCII の印字できる字で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 出来事の種類（10 種）。
     * 居る・居ないを替えるのは entered・reentered・forked（居る）と cleared・exited・closed（居ない）。
     * @public
     */
    type: string | undefined;
    /**
     * 送られた JSON の物と同じ中身（無ければ空の物）。鍵の順と字の並びは、送られた物と同じとは限らない。
     * @public
     */
    detail: __DocumentType | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
    /**
     * セッションの名（`<接頭辞>.<番号>`）。
     * @public
     */
    sessionName: string | undefined;
}
/**
 * @public
 */
export interface ListEventsOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 受けた順。
     * @public
     */
    events: EventRow[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListSessionsInput {
    /**
     * ラベル（`鍵:値`）。重ねれば、どれも持つセッション。
     * @public
     */
    label?: string[] | undefined;
    /**
     * 付随する id（`種類:値`）。
     * @public
     */
    binding?: string | undefined;
    /**
     * `binding` を引く時刻（既定は `asOf`）。`binding` と一緒にだけ付ける。
     * @public
     */
    at?: Date | undefined;
    /**
     * 稼働した期間の窓の始め（両端を含む）。
     * @public
     */
    activeFrom?: Date | undefined;
    /**
     * 稼働した期間の窓の終わり（両端を含む）。
     * @public
     */
    activeTo?: Date | undefined;
    /**
     * セッションの種類: `ai` か `human`。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、答えに要る enum のある操作の要求の例（`@httpRequestTests`）から、
     * 空の字の enum を作って落ちる試験を作るため。wire の形は enum と同じ字。ただし smithy diff は、string から enum への型の替えを
     * 壊す変わり（ERROR。ChangedShapeType）とする（2026-11-24 に確かめた）ので、enum に替えるなら v1.0.0 を出す前にする。
     * @public
     */
    kind?: string | undefined;
    /**
     * その名の model の行を 1 つでも持つ。
     * @public
     */
    model?: string | undefined;
    /**
     * その名の effort の行を 1 つでも持つ。
     * @public
     */
    effort?: string | undefined;
    /**
     * 今稼働中か。
     * @public
     */
    active?: boolean | undefined;
    /**
     * このセッションが起こした（launched）。
     * @public
     */
    launchedBy?: string | undefined;
    /**
     * 時刻ずれの行を持つ（true だけ）。
     * @public
     */
    skewed?: boolean | undefined;
    /**
     * `entered`（初めの登場。既定）か `exited`（最後の退場）。
     * @public
     */
    sort?: string | undefined;
    /**
     * `asc`（既定）か `desc`。
     * @public
     */
    order?: string | undefined;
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
     * 行に足す欄（6.2.0 から）。`wait` で、最後の待ち（`wait`）と最後に道具を呼んだ時刻（`lastActiveAt`）を足す。付けなければ足さない。
     * @public
     */
    include?: string[] | undefined;
}
/**
 * @public
 */
export interface ListSessionsOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    sessions: SessionRow[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListSessionSettingsInput {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface ListSessionSettingsOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    sessionId: string | undefined;
    /**
     * 受けた順。
     * @public
     */
    settings: Setting[] | undefined;
}
/**
 * @public
 */
export interface ListSettingsInput {
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model?: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort?: string | undefined;
    /**
     * `requested`（頼んだ）か `observed`（見た）。
     * @public
     */
    source?: string | undefined;
    /**
     * 受けた時刻の窓の始め（含む）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 受けた時刻の窓の終わり（含む）。
     * @public
     */
    to?: Date | undefined;
    /**
     * 見た物が、その前に頼んだ物と違う行（true だけ）。
     * @public
     */
    mismatch?: boolean | undefined;
    /**
     * 時刻ずれの行（true だけ）。
     * @public
     */
    skewed?: boolean | undefined;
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
}
/**
 * 探した model と effort の 1 行（model と effort の欄に、セッションの名を足した物）。
 * @public
 */
export interface SettingRow {
    /**
     * 送り手の id。登録の時に頼んだ物には無い。
     * @public
     */
    id?: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort: string | undefined;
    /**
     * model と effort の出: 頼んだ（`requested`）・見た（`observed`）。
     * @public
     */
    source: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
    /**
     * セッションの名（`<接頭辞>.<番号>`）。
     * @public
     */
    sessionName: string | undefined;
}
/**
 * @public
 */
export interface ListSettingsOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 受けた順。
     * @public
     */
    settings: SettingRow[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListUsageInput {
    /**
     * 区間の終わりの時刻（`toAt`）の窓の始め（含む）。
     * @public
     */
    from: Date | undefined;
    /**
     * 区間の終わりの時刻（`toAt`）の窓の終わり（含まない）。`from` から 31 日まで。
     * @public
     */
    to: Date | undefined;
    /**
     * ラベル（`鍵:値`）。重ねれば、どれも持つセッションの行。
     * @public
     */
    label?: string[] | undefined;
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
     * そのセッションの行。
     * @public
     */
    sessionId?: string | undefined;
}
/**
 * トークンの使用量の行に出てきたセッション（id・名・ラベル・CLI）。
 * @public
 */
export interface UsageSession {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    /**
     * `<接頭辞>.<番号>`。
     * @public
     */
    name: string | undefined;
    /**
     * ラベル（JSON の鍵の順は決まらない）。
     * @public
     */
    labels: Record<string, string> | undefined;
    /**
     * セッションを動かす CLI の名（6.1.0 から。例 `claude`・`codex`）。登録で送られなかった行は、鍵の付随する id の種類（`claude.session`・`codex.session`）から引く。どちらでも分からなければ無い。
     * @public
     */
    cli?: string | undefined;
}
/**
 * total input tokens の段 1 つの、API リクエストの数と額。
 * @public
 */
export interface UsageBucket {
    /**
     * total input tokens の段の番号: n 段は n×25,000 以上 (n+1)×25,000 未満のトークン。40 は 1,000,000 以上。
     * @public
     */
    bucket: number | undefined;
    /**
     * その段の API リクエストの数（3.0.0 から。前の名は `turns`）。
     * @public
     */
    apiRequestCount: number | undefined;
    /**
     * その段の額（100 万分の 1 ドル）。
     * @public
     */
    costMicroUsd: number | undefined;
}
/**
 * トークンの使用量の 1 行（欄は UsageFields）。
 * @public
 */
export interface Usage {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * subagent の agent type。main の API リクエストなら無い。
     * @public
     */
    agent?: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    speed: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    serviceTier: string | undefined;
    /**
     * 区間の初めの API リクエストの時刻（ミリ秒まで）。
     * @public
     */
    fromAt: Date | undefined;
    /**
     * 区間の終わりの API リクエストの時刻（ミリ秒まで）。
     * @public
     */
    toAt: Date | undefined;
    /**
     * API リクエストの数（3.0.0 から。前の名は `turns`）。
     * @public
     */
    apiRequestCount: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    inputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    outputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheReadTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite5mTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite1hTokens: number | undefined;
    /**
     * web の検索の回数。
     * @public
     */
    webSearchRequests: number | undefined;
    /**
     * web の取得の回数。
     * @public
     */
    webFetchRequests: number | undefined;
    /**
     * 額（100 万分の 1 ドル）。
     * @public
     */
    costMicroUsd: number | undefined;
    /**
     * `inputTokens` の額（100 万分の 1 ドル）。額の内訳の 5 つは、送られた行にだけ在り、在れば和が `costMicroUsd` と合う。
     * @public
     */
    inputCostMicroUsd?: number | undefined;
    /**
     * `outputTokens` の額。
     * @public
     */
    outputCostMicroUsd?: number | undefined;
    /**
     * `cacheReadTokens` の額。
     * @public
     */
    cacheReadCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite5mTokens` の額。
     * @public
     */
    cacheWrite5mCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite1hTokens` の額。
     * @public
     */
    cacheWrite1hCostMicroUsd?: number | undefined;
    /**
     * 区間で最大の total input tokens（3.0.0 から。前の名は `maxContext`）。同じ時の行をまとめる時は、大きい方を取る。
     * @public
     */
    peakTotalInputTokens: number | undefined;
    /**
     * total input tokens の段ごとの数（`bucket` の順）。
     * @public
     */
    buckets: UsageBucket[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 区間の total input tokens の和（2.4.0 から）。total input tokens は、1 つの API リクエストで送った量（入力 ＋ cache 読み ＋
     * cache 書き。出力は入らない。用語集の「total input tokens」）。castlist が `inputTokens`・`cacheReadTokens`・`cacheWrite5mTokens`・
     * `cacheWrite1hTokens` の和を出す（送り手は送らない。前に足した行にも在る）。同じ時の行をまとめる時は、足す。
     * 2.4.0 からの server はいつも付けるが、定義は任意の欄にする（required を足すと、前のバージョンの答えを読む client を壊すため）。
     * 欄の並びを替えないよう、mixin の UsageFields でなく、Usage と PutUsage の答えの終わりに置く（2 つで同じ記述）。
     * @public
     */
    totalInputTokens?: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
    /**
     * その区間の effort（6.1.0 から）。送り手が送らなかった行（6.1.0 より前に受けた行も）には無い。
     * 欄の並びを替えないよう、totalInputTokens と同じく、Usage と PutUsage の答えの終わりに置く（2 つで同じ記述）。
     * @public
     */
    effort?: string | undefined;
    /**
     * 長い入力の割増の値段で数えた API リクエストの数（6.4.0 から）。送り手が送らなかった行（6.4.0 より前に受けた行も）には無い。
     * 在る行は、割増の無い model でも在る（0）。`longExtraCostMicroUsd` と 2 つとも在るか、2 つとも無い（2 つで同じ記述）。
     * @public
     */
    longRequestCount?: number | undefined;
    /**
     * 長い入力の割増で余分になった額（6.4.0 から。100 万分の 1 ドル）。在る無しは `longRequestCount` と同じ（2 つで同じ記述）。
     * @public
     */
    longExtraCostMicroUsd?: number | undefined;
    /**
     * その行の model の長い入力の割増の境（6.4.0 から）。境の無い model の行と、送り手が送らなかった行には無い（2 つで同じ記述）。
     * @public
     */
    longThresholdTokens?: number | undefined;
}
/**
 * @public
 */
export interface ListUsageOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 受けた順。
     * @public
     */
    usage: Usage[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
    /**
     * このページの行に出てきたセッションを 1 度ずつ（行に初めて出た順）。
     * @public
     */
    sessions: UsageSession[] | undefined;
}
/**
 * @public
 */
export interface ListWorkInput {
    /**
     * 起きた時刻（`occurredAt`）の窓の始め（含む）。
     * @public
     */
    from: Date | undefined;
    /**
     * 起きた時刻（`occurredAt`）の窓の終わり（含まない）。`from` から 31 日まで。
     * @public
     */
    to: Date | undefined;
    /**
     * ラベル（`鍵:値`）。重ねれば、どれも持つセッションの行。
     * @public
     */
    label?: string[] | undefined;
    /**
     * その種類の行。
     * @public
     */
    kind?: string | undefined;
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
     * そのセッションの行。
     * @public
     */
    sessionId?: string | undefined;
}
/**
 * 仕事の出来事の行に出てきたセッション（id・名・ラベル）。
 * @public
 */
export interface WorkSession {
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    id: string | undefined;
    /**
     * `<接頭辞>.<番号>`。
     * @public
     */
    name: string | undefined;
    /**
     * ラベル（JSON の鍵の順は決まらない）。
     * @public
     */
    labels: Record<string, string> | undefined;
}
/**
 * 仕事の出来事の 1 行（欄は WorkFields）。
 * @public
 */
export interface Work {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * 仕事の出来事の種類（4 種）: `review`（レビューを返した）・`done`（仕事を終えた）・`merged`（merge した）・`incident`（台帳の件を起こした）。
     * @public
     */
    kind: string | undefined;
    /**
     * 出来事の起きた時刻（ミリ秒まで）。
     * @public
     */
    occurredAt: Date | undefined;
    /**
     * 課題の Key。
     * @public
     */
    key: string | undefined;
    /**
     * レビューの答え（`review` の行だけ）。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 何回目のレビューか（`review` の行で、送られた時だけ）。
     * @public
     */
    round?: number | undefined;
    /**
     * 軽いレビューか（`review` の行で、送られた時だけ）。
     * @public
     */
    light?: boolean | undefined;
    /**
     * 出来事の先の URL（`review`・`merged` の行で、送られた時だけ）。
     * @public
     */
    target?: string | undefined;
    /**
     * `target` の種類（送られた時だけ）。
     * @public
     */
    targetKind?: string | undefined;
    /**
     * 件の種類（`incident` の行だけ）。
     * @public
     */
    incidentType?: string | undefined;
    /**
     * 件の印（`incident` の行で、送られた時だけ。送られた並び）。
     * @public
     */
    tags?: string[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface ListWorkOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 受けた順。
     * @public
     */
    work: Work[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
    /**
     * このページの行に出てきたセッションを 1 度ずつ（行に初めて出た順）。
     * @public
     */
    sessions: WorkSession[] | undefined;
}
/**
 * @public
 */
export interface PutEventInput {
    /**
     * 送り手の決める id。
     * @public
     */
    eventId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * 出来事のセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * 出来事の種類（10 種）。
     * 居る・居ないを替えるのは entered・reentered・forked（居る）と cleared・exited・closed（居ない）。
     * @public
     */
    type: string | undefined;
    /**
     * JSON の物（無ければ `\{\}`）。
     * 無い時の要求の例は書かない: smithy-rs（codegen-server 0.1.40）は、例の params に無い Document を、
     * 無い物（None）でなく JSON の null（Some(Null)）として比べる試験を作り、読んだ物（None）と合わずに落ちるため。
     * 無い時の振る舞いは、server の試験（crates/server/tests/events.rs）が見る。
     * @public
     */
    detail?: __DocumentType | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * 出来事の欄（GetSession の出来事と、PutEvent の答えで同じ形）。
 * @public
 */
export interface PutEventOutput {
    /**
     * 送り手が付ける id（出来事・線・model と effort・トークンの使用量・仕事の出来事・リクエストの間隔と cache・待ち）: 空白の無い ASCII の印字できる字で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 出来事の種類（10 種）。
     * 居る・居ないを替えるのは entered・reentered・forked（居る）と cleared・exited・closed（居ない）。
     * @public
     */
    type: string | undefined;
    /**
     * 送られた JSON の物と同じ中身（無ければ空の物）。鍵の順と字の並びは、送られた物と同じとは限らない。
     * @public
     */
    detail: __DocumentType | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface PutLinkInput {
    /**
     * 送り手の決める id。
     * @public
     */
    linkId: string | undefined;
    /**
     * 出し手。`from` と `to` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * 線の種類: 起こした（`launched`）・後を継いだ（`continued`）。
     * @public
     */
    type: string | undefined;
    /**
     * 起こした・前のセッション（鍵の付随する id）。
     * @public
     */
    from: string | undefined;
    /**
     * 起こされた・後を継いだセッション（鍵の付随する id）。
     * @public
     */
    to: string | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * 線の欄（`from` が `to` を起こした・`to` が `from` の後を継いだ）。GetSession の線と、PutLink の答えで同じ形。
 * 答えの `from`・`to` はセッションの id（PutLink の要求の `from`・`to` は付随する id の参照 `種類:値` で、castlist が引き当てた物）。
 * @public
 */
export interface PutLinkOutput {
    /**
     * 送り手が付ける id（出来事・線・model と effort・トークンの使用量・仕事の出来事・リクエストの間隔と cache・待ち）: 空白の無い ASCII の印字できる字で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 線の種類: 起こした（`launched`）・後を継いだ（`continued`）。
     * @public
     */
    type: string | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    from: string | undefined;
    /**
     * セッションの id（castlist が出す UUID v7 の字。小文字の 16 進）。
     * @public
     */
    to: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
}
/**
 * @public
 */
export interface PutRequestIntervalInput {
    /**
     * 送り手の決める id。
     * @public
     */
    intervalId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * リクエストを送ったセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * リクエストの時刻（送り手の時計）。castlist の受けた時刻より 5 分を越えて後にしない。
     * @public
     */
    at: Date | undefined;
    /**
     * リクエストの model の名（models の表は引かない）。
     * @public
     */
    model: string | undefined;
    /**
     * subagent の種類の名（例 `Explore`）。本会話のリクエストには付けない。
     * @public
     */
    agent?: string | undefined;
    /**
     * 前のリクエストからの間隔（ミリ秒）。
     * @public
     */
    intervalMs: number | undefined;
    /**
     * 文脈の大きさ: 同じ model の 1 つ前のリクエストが cache から読んだ token と書いた token（5 分・1 時間）の和。
     * @public
     */
    contextTokens: number | undefined;
    /**
     * cache から読んだ token の数。
     * @public
     */
    cacheReadTokens: number | undefined;
    /**
     * 5 分の cache に書いた token の数。
     * @public
     */
    cacheWrite5mTokens: number | undefined;
    /**
     * 1 時間の cache に書いた token の数。
     * @public
     */
    cacheWrite1hTokens: number | undefined;
    /**
     * cache を読めた（`hit`）か、cache に書き直した（`miss`）か。
     * @public
     */
    result: string | undefined;
    /**
     * 圧縮（compaction）の直後のリクエストか。
     * @public
     */
    afterCompaction: boolean | undefined;
    /**
     * cache に書いた額（100 万分の 1 USD）。
     * @public
     */
    writeCostMicroUsd: number | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * リクエストの間隔と cache の欄（PutRequestInterval の答え）。付けなかった欄は無い。
 * @public
 */
export interface PutRequestIntervalOutput {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * リクエストの時刻（ミリ秒まで）。
     * @public
     */
    at: Date | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * subagent の種類の名（送られた時だけ）。
     * @public
     */
    agent?: string | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    intervalMs: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    contextTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheReadTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite5mTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite1hTokens: number | undefined;
    /**
     * リクエストの間隔と cache の結果（2 種）: `hit`（cache を読めた）・`miss`（cache に書き直した）。
     * @public
     */
    result: string | undefined;
    afterCompaction: boolean | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    writeCostMicroUsd: number | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface PutSettingInput {
    /**
     * 送り手の決める id。
     * @public
     */
    settingId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * model と effort のセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort: string | undefined;
    /**
     * model と effort の出: 頼んだ（`requested`）・見た（`observed`）。
     * @public
     */
    source: string | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * model と effort の欄（GetSession の model と effort と、PutSetting の答えで同じ形）。
 * @public
 */
export interface PutSettingOutput {
    /**
     * 送り手の id。登録の時に頼んだ物には無い。
     * @public
     */
    id?: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort: string | undefined;
    /**
     * model と effort の出: 頼んだ（`requested`）・見た（`observed`）。
     * @public
     */
    source: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文か、最新と同じなら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface PutUsageInput {
    /**
     * 送り手の決める id。
     * @public
     */
    usageId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * トークンを使ったセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * subagent の agent type。main の API リクエストなら付けない。
     * @public
     */
    agent?: string | undefined;
    /**
     * 速さの種類の名（例 `standard`）。
     * @public
     */
    speed: string | undefined;
    /**
     * service tier の名（例 `standard`）。
     * @public
     */
    serviceTier: string | undefined;
    /**
     * 区間の初めの API リクエストの時刻。
     * @public
     */
    fromAt: Date | undefined;
    /**
     * 区間の終わりの API リクエストの時刻。`fromAt` と同じ UTC の時の内。
     * @public
     */
    toAt: Date | undefined;
    /**
     * API リクエストの数（3.0.0 から。前の名は `turns`）。
     * @public
     */
    apiRequestCount: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    inputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    outputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheReadTokens: number | undefined;
    /**
     * 5 分の cache に書いたトークンの数。
     * @public
     */
    cacheWrite5mTokens: number | undefined;
    /**
     * 1 時間の cache に書いたトークンの数。
     * @public
     */
    cacheWrite1hTokens: number | undefined;
    /**
     * web の検索の回数。
     * @public
     */
    webSearchRequests: number | undefined;
    /**
     * web の取得の回数。
     * @public
     */
    webFetchRequests: number | undefined;
    /**
     * 額（100 万分の 1 ドル）。
     * @public
     */
    costMicroUsd: number | undefined;
    /**
     * `inputTokens` の額（100 万分の 1 ドル）。額の内訳の 5 つ（`inputCostMicroUsd`・`outputCostMicroUsd`・
     * `cacheReadCostMicroUsd`・`cacheWrite5mCostMicroUsd`・`cacheWrite1hCostMicroUsd`）は、みな付けるか、みな付けない。
     * @public
     */
    inputCostMicroUsd?: number | undefined;
    /**
     * `outputTokens` の額。
     * @public
     */
    outputCostMicroUsd?: number | undefined;
    /**
     * `cacheReadTokens` の額。
     * @public
     */
    cacheReadCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite5mTokens` の額。
     * @public
     */
    cacheWrite5mCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite1hTokens` の額。
     * @public
     */
    cacheWrite1hCostMicroUsd?: number | undefined;
    /**
     * 区間で最大の total input tokens（3.0.0 から。前の名は `maxContext`）。
     * @public
     */
    peakTotalInputTokens: number | undefined;
    /**
     * total input tokens の段ごとの数。
     * @public
     */
    buckets: UsageBucket[] | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * その区間の API リクエストの effort（6.1.0 から。例 `high`）。分からなければ付けない。
     * 付けた時だけ、同じ id の本文の比べに入る（付けない送り直しは、前のバージョンで受けた行と同じ本文になる）。
     * 欄の並びを替えないよう、終わりに置く。
     * @public
     */
    effort?: string | undefined;
    /**
     * その区間の API リクエストのうち、長い入力の割増の値段で数えた数（6.4.0 から）。割増は、total input tokens が
     * model の境（`longThresholdTokens`）を越えた API リクエストを、リクエストの全部の欄で高い値段にする物（Claude Haiku 5.5 の
     * 100,000 token・gpt-6.3-astra の 272,000 token など。境と値段は送り手の値段の表が持つ）。
     * `longExtraCostMicroUsd` と 2 つとも付けるか、2 つとも付けない（一方だけなら 400）。付けるなら `apiRequestCount` 以下（越えれば 400）。
     * 割増の無い model の行は 0 で送ってよい。読む側は、欄の在る行を「送り手が割増を数えた行」と読む。無い行は、前の行（6.4.0 より前）か、
     * 送り手が割増を数えなかった行（roster では値段の表に無い model の行）で、どちらも段（`buckets`）から数える。
     * 付けた時だけ、同じ id の本文の比べに入る。欄の並びを替えないよう、終わりに置く。
     * @public
     */
    longRequestCount?: number | undefined;
    /**
     * 長い入力の割増で余分になった額（6.4.0 から。100 万分の 1 ドル）: 割増のリクエストの額から、同じリクエストを長い入力の
     * 割増でない値段（速いリクエストの倍は同じに掛ける）で数えた額を引いた物（長い入力の分だけ）。`costMicroUsd` 以下（越えれば 400）。`longRequestCount` が 0 なら 0（違えば 400）。
     * 付けた時だけ、同じ id の本文の比べに入る。
     * @public
     */
    longExtraCostMicroUsd?: number | undefined;
    /**
     * その行の model の長い入力の割増の境（6.4.0 から。total input tokens がこれを越えると割増）。境の無い model には付けない。
     * `longRequestCount` を付けた時だけ付けられ（無しに付ければ 400）、`longRequestCount` が 1 以上なら要る（無ければ 400）。
     * 付けた時だけ、同じ id の本文の比べに入る。
     * @public
     */
    longThresholdTokens?: number | undefined;
}
/**
 * トークンの使用量の欄（PutUsage の答えと、ListUsage の行で同じ形。2.4.0 で足した totalInputTokens は、2 つの終わりに別に置く）。
 * @public
 */
export interface PutUsageOutput {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * subagent の agent type。main の API リクエストなら無い。
     * @public
     */
    agent?: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    speed: string | undefined;
    /**
     * 値: 空でなく、制御文字（Unicode の Cc）の無い、256 字までの字。
     * @public
     */
    serviceTier: string | undefined;
    /**
     * 区間の初めの API リクエストの時刻（ミリ秒まで）。
     * @public
     */
    fromAt: Date | undefined;
    /**
     * 区間の終わりの API リクエストの時刻（ミリ秒まで）。
     * @public
     */
    toAt: Date | undefined;
    /**
     * API リクエストの数（3.0.0 から。前の名は `turns`）。
     * @public
     */
    apiRequestCount: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    inputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    outputTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheReadTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite5mTokens: number | undefined;
    /**
     * 0 以上の数（トークンの数・web の検索と取得の回数・額・total input tokens）。
     * @public
     */
    cacheWrite1hTokens: number | undefined;
    /**
     * web の検索の回数。
     * @public
     */
    webSearchRequests: number | undefined;
    /**
     * web の取得の回数。
     * @public
     */
    webFetchRequests: number | undefined;
    /**
     * 額（100 万分の 1 ドル）。
     * @public
     */
    costMicroUsd: number | undefined;
    /**
     * `inputTokens` の額（100 万分の 1 ドル）。額の内訳の 5 つは、送られた行にだけ在り、在れば和が `costMicroUsd` と合う。
     * @public
     */
    inputCostMicroUsd?: number | undefined;
    /**
     * `outputTokens` の額。
     * @public
     */
    outputCostMicroUsd?: number | undefined;
    /**
     * `cacheReadTokens` の額。
     * @public
     */
    cacheReadCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite5mTokens` の額。
     * @public
     */
    cacheWrite5mCostMicroUsd?: number | undefined;
    /**
     * `cacheWrite1hTokens` の額。
     * @public
     */
    cacheWrite1hCostMicroUsd?: number | undefined;
    /**
     * 区間で最大の total input tokens（3.0.0 から。前の名は `maxContext`）。同じ時の行をまとめる時は、大きい方を取る。
     * @public
     */
    peakTotalInputTokens: number | undefined;
    /**
     * total input tokens の段ごとの数（`bucket` の順）。
     * @public
     */
    buckets: UsageBucket[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 区間の total input tokens の和（2.4.0 から）。total input tokens は、1 つの API リクエストで送った量（入力 ＋ cache 読み ＋
     * cache 書き。出力は入らない。用語集の「total input tokens」）。castlist が `inputTokens`・`cacheReadTokens`・`cacheWrite5mTokens`・
     * `cacheWrite1hTokens` の和を出す（送り手は送らない。前に足した行にも在る）。同じ時の行をまとめる時は、足す。
     * 2.4.0 からの server はいつも付けるが、定義は任意の欄にする（required を足すと、前のバージョンの答えを読む client を壊すため）。
     * 欄の並びを替えないよう、mixin の UsageFields でなく、Usage と PutUsage の答えの終わりに置く（2 つで同じ記述）。
     * @public
     */
    totalInputTokens?: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
    /**
     * その区間の effort（6.1.0 から）。送り手が送らなかった行（6.1.0 より前に受けた行も）には無い。
     * 欄の並びを替えないよう、totalInputTokens と同じく、Usage と PutUsage の答えの終わりに置く（2 つで同じ記述）。
     * @public
     */
    effort?: string | undefined;
    /**
     * 長い入力の割増の値段で数えた API リクエストの数（6.4.0 から）。送り手が送らなかった行（6.4.0 より前に受けた行も）には無い。
     * 在る行は、割増の無い model でも在る（0）。`longExtraCostMicroUsd` と 2 つとも在るか、2 つとも無い（2 つで同じ記述）。
     * @public
     */
    longRequestCount?: number | undefined;
    /**
     * 長い入力の割増で余分になった額（6.4.0 から。100 万分の 1 ドル）。在る無しは `longRequestCount` と同じ（2 つで同じ記述）。
     * @public
     */
    longExtraCostMicroUsd?: number | undefined;
    /**
     * その行の model の長い入力の割増の境（6.4.0 から）。境の無い model の行と、送り手が送らなかった行には無い（2 つで同じ記述）。
     * @public
     */
    longThresholdTokens?: number | undefined;
}
/**
 * @public
 */
export interface PutWaitInput {
    /**
     * 送り手の決める id（roster は待ちを替える時に作る UUID）。
     * @public
     */
    waitId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * 待ちを替えたセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * セッションごとの待ちの通し番号（1 から）。
     * @public
     */
    n: number | undefined;
    /**
     * 待ちの種類（`work`・`pm`・`ceo`・`tpm`・`review`・`lead`・`other`。`ceo` は 6.5.0 から）。
     * @public
     */
    kind: string | undefined;
    /**
     * 待ちの字。種類だけの時は付けない。
     * @public
     */
    text?: string | undefined;
    /**
     * CEO の手を待っているか。
     * @public
     */
    hand: boolean | undefined;
    /**
     * 送り手が待ちを替えた時刻（送り手の時計）。
     * @public
     */
    changedAt: Date | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * 待ちの欄（PutWait の答え）。付けなかった欄は無い。
 * @public
 */
export interface PutWaitOutput {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * 待ちの通し番号（1 以上）。
     * @public
     */
    n: number | undefined;
    /**
     * 待ちの種類（7 種）: `work`（作業中）・`ceo`（CEO の答え待ち。6.5.0 から）・`pm`（`ceo` の前の名。同じ意味で受け続ける）・
     * `tpm`（TPM メンバーの答え待ち）・`review`（レビュー待ち）・`lead`（Tech Lead メンバーの答え待ち）・`other`（ほか。メッセージキューが
     * 応えない時の表示など）。castlist は送られた字をそのまま残して返し、`pm` を `ceo` に読み替えない。
     * @public
     */
    kind: string | undefined;
    /**
     * 待ちの字（送られた時だけ）。
     * @public
     */
    text?: string | undefined;
    hand: boolean | undefined;
    /**
     * 送り手が待ちを替えた時刻（ミリ秒まで）。
     * @public
     */
    changedAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * @public
 */
export interface PutWorkInput {
    /**
     * 送り手の決める id。
     * @public
     */
    workId: string | undefined;
    /**
     * 出し手。`by` は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * 仕事をしたセッション（鍵の付随する id）。
     * @public
     */
    by: string | undefined;
    /**
     * 出来事の種類（`review`・`done`・`merged`・`incident`）。
     * @public
     */
    kind: string | undefined;
    /**
     * 出来事の起きた時刻（送り手の時計）。castlist の受けた時刻より 5 分を越えて後にしない。
     * @public
     */
    occurredAt: Date | undefined;
    /**
     * 課題の Key（例 `t-ytmq`）。
     * @public
     */
    key: string | undefined;
    /**
     * レビューの答え。`kind` が `review` の時に要り、ほかでは付けない。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 何回目のレビューか（1 から）。`kind` が `review` の時だけ。
     * @public
     */
    round?: number | undefined;
    /**
     * 軽いレビューか。`kind` が `review` の時だけ。
     * @public
     */
    light?: boolean | undefined;
    /**
     * 出来事の先の URL（レビューしたページ・PR など）。`kind` が `review`・`merged` の時だけ。
     * @public
     */
    target?: string | undefined;
    /**
     * `target` の種類（`page`・`pr`）。`target` と一緒にだけ。
     * @public
     */
    targetKind?: string | undefined;
    /**
     * 件の種類。`kind` が `incident` の時に要り、ほかでは付けない。
     * @public
     */
    incidentType?: string | undefined;
    /**
     * 件の印。`kind` が `incident` の時だけ。並びは送られたまま残す。
     * @public
     */
    tags?: string[] | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
}
/**
 * 仕事の出来事の欄（PutWork の答えと、ListWork の行で同じ形）。付けなかった欄は無い。
 * @public
 */
export interface PutWorkOutput {
    /**
     * 送り手の id。
     * @public
     */
    id: string | undefined;
    /**
     * 出し手。
     * @public
     */
    issuer: string | undefined;
    /**
     * 仕事の出来事の種類（4 種）: `review`（レビューを返した）・`done`（仕事を終えた）・`merged`（merge した）・`incident`（台帳の件を起こした）。
     * @public
     */
    kind: string | undefined;
    /**
     * 出来事の起きた時刻（ミリ秒まで）。
     * @public
     */
    occurredAt: Date | undefined;
    /**
     * 課題の Key。
     * @public
     */
    key: string | undefined;
    /**
     * レビューの答え（`review` の行だけ）。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 何回目のレビューか（`review` の行で、送られた時だけ）。
     * @public
     */
    round?: number | undefined;
    /**
     * 軽いレビューか（`review` の行で、送られた時だけ）。
     * @public
     */
    light?: boolean | undefined;
    /**
     * 出来事の先の URL（`review`・`merged` の行で、送られた時だけ）。
     * @public
     */
    target?: string | undefined;
    /**
     * `target` の種類（送られた時だけ）。
     * @public
     */
    targetKind?: string | undefined;
    /**
     * 件の種類（`incident` の行だけ）。
     * @public
     */
    incidentType?: string | undefined;
    /**
     * 件の印（`incident` の行で、送られた時だけ。送られた並び）。
     * @public
     */
    tags?: string[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
    clockSkew: boolean | undefined;
    /**
     * 新しく足せば 201、同じ id で同じ本文なら 200。
     * @public
     */
    status: number | undefined;
    /**
     * 行のセッションの id。
     * @public
     */
    sessionId: string | undefined;
}
/**
 * 頼んだ model と effort。
 * @public
 */
export interface RequestedSettings {
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    model: string | undefined;
    /**
     * 出し手・付随する id の種類・ラベルの鍵・model・effort の名: 英小文字・数字・`-`・`.` で 64 字まで。
     * @public
     */
    effort: string | undefined;
}
/**
 * @public
 */
export interface RegisterSessionInput {
    /**
     * 出し手（tpm など）。名の番号と鍵は、出し手ごとに分かれる。
     * @public
     */
    issuer: string | undefined;
    /**
     * セッションの種類: `ai` か `human`。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、答えに要る enum のある操作の要求の例（`@httpRequestTests`）から、
     * 空の字の enum を作って落ちる試験を作るため。wire の形は enum と同じ字。ただし smithy diff は、string から enum への型の替えを
     * 壊す変わり（ERROR。ChangedShapeType）とする（2026-11-24 に確かめた）ので、enum に替えるなら v1.0.0 を出す前にする。
     * @public
     */
    kind: string | undefined;
    /**
     * 名の接頭辞（名は `<接頭辞>.<番号>`）。
     * @public
     */
    namePrefix: string | undefined;
    /**
     * ラベル（project など）。新しく作った時だけ書く。
     * @public
     */
    labels?: Record<string, string> | undefined;
    /**
     * 付随する id。初めの物が鍵（1 つのセッションにだけ付く）。鍵でない物は、同じ種類の最新と違う時だけ足す。
     * @public
     */
    bindings: Binding[] | undefined;
    /**
     * 送り手の時刻。
     * @public
     */
    sentAt: Date | undefined;
    /**
     * 頼んだ model と effort。最新と違う時だけ足す。
     * @public
     */
    settings?: RequestedSettings | undefined;
    /**
     * セッションを動かす CLI の名（6.1.0 から。例 `claude`・`codex`）。新しく作った時だけ書く（鍵が既にあれば読まない）。
     * @public
     */
    cli?: string | undefined;
    /**
     * 外へ書く課題の名（7.3.0 から。Jira の `ABC-12` か GitHub の `owner/repo#12`）。git の branch の頭・PR の題に書く名で、名簿の Key（ラベル `tpm.key`）とは別に持つ。
     * 新しく作った時だけ書く（鍵が既にあれば読まない）。
     * @public
     */
    externalKey?: string | undefined;
}
/**
 * @public
 */
export interface RegisterSessionOutput {
    /**
     * セッションを指す時の短い形。
     * @public
     */
    session: SessionSummary | undefined;
    /**
     * 新しく作ったか。
     * @public
     */
    created: boolean | undefined;
    /**
     * 新しく作れば 201、鍵が既にあれば 200。
     * @public
     */
    status: number | undefined;
}
/**
 * @public
 */
export interface ResolveSessionsInput {
    /**
     * 出し手。鍵は出し手の中で引く。
     * @public
     */
    issuer: string | undefined;
    /**
     * 引く参照（1 から 100 個）。
     * @public
     */
    refs: string[] | undefined;
}
/**
 * 参照 1 つの答え。
 * @public
 */
export interface SessionResolution {
    /**
     * 問いの参照のまま。
     * @public
     */
    ref: string | undefined;
    /**
     * 引けたセッション。引けなければ無い。
     * @public
     */
    session?: SessionSummary | undefined;
}
/**
 * @public
 */
export interface ResolveSessionsOutput {
    /**
     * 読み始める前の castlist の時刻。
     * @public
     */
    asOf: Date | undefined;
    /**
     * 問いと同じ順。
     * @public
     */
    results: SessionResolution[] | undefined;
}
