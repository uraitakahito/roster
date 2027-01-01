/**
 * @public
 */
export interface AddReviewMarksInput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * レビューの判定（種類が `review` のページだけ）。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 見た物・見てほしい物（足すだけ）。
     * @public
     */
    targets?: string[] | undefined;
}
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
     * castlist が答えたセッション。castlist の無い artifact-shelf が置いた物には無い。
     * @public
     */
    session?: SessionSummary | undefined;
}
/**
 * ページの記録の欄（本文は入らない）。
 * @public
 */
export interface AddReviewMarksOutput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 本文の初めの `<title>`（文字参照を戻し、空白を 1 つにまとめる）。無ければ空。
     * @public
     */
    title: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 本文の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * この server の中の path（`/<project>/<key>/<kind>-<n>.html`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 返事待ちにした時刻。返事を求めていなければ無い。
     * @public
     */
    askedAt?: Date | undefined;
    /**
     * 答えた時刻。まだ答えていなければ無い。
     * @public
     */
    answeredAt?: Date | undefined;
    /**
     * 誰の返事を待つか（`review`・`tpm`）。CEO を待つ・返事を求めていないページには無い。
     * @public
     */
    waitsOn?: string | undefined;
    /**
     * レビューの判定。書いていなければ無い。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 見た物・見てほしい物（書いた順）。無ければ欄が無い。
     * @public
     */
    targets?: string[] | undefined;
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
 * @public
 */
export interface CreateFileInput {
    /**
     * 状態の folder の名。`api`・`.`・`..` は置けない（server が 400）。
     * @public
     */
    project: string | undefined;
    /**
     * Key。`.`・`..` は置けない（server が 400）。
     * @public
     */
    key: string | undefined;
    /**
     * `<語>.<拡張子>`。番号は server が付ける。受ける拡張子かは server が見る（ほかは 415）。
     * @public
     */
    name: string | undefined;
    /**
     * 置いたメンバーの役割。要る（無ければ server が 400）。
     * @public
     */
    role?: string | undefined;
    /**
     * 置いたメンバーの workspace の ID（無ければ空）。
     * @public
     */
    workspace?: string | undefined;
    /**
     * 取り込みの時だけ: 番号。無ければ server が決める。
     * @public
     */
    n?: string | undefined;
    /**
     * 取り込みの時だけ: 置いた時刻（UTC・ミリ秒まで）。無ければ artifact-shelf の今。
     * @public
     */
    createdAt?: Date | undefined;
    /**
     * 古い名（今の `sessionIssuer`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) sessionIssuer を使う
     * @public
     */
    actorIssuer?: string | undefined;
    /**
     * 古い名（今の `sessionRef`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) sessionRef を使う
     * @public
     */
    actorRef?: string | undefined;
    /**
     * 中身の種類。拡張子の種類と同じ物（`;` の後ろと大小は問わない）。
     * @public
     */
    contentType: string | undefined;
    /**
     * file の中身（空は 400。16 MiB まで）。
     * @public
     */
    body: Uint8Array | undefined;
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
     * 取り込みの時だけ: 置き場が縮めた file（名は `.png`・`.jpg`・`.jpeg`、中身は WebP）を、縮めた物のまま置く。
     * `true` の時は、`Content-Type` が `image/webp` で中身の頭が WebP の物だけを受ける（ほかは 415）。返す時の `Content-Type` は
     * `image/webp` で、縮めた印（`shrunkAt`）が付き、二度と縮めない。`false` か無ければ、今までどおり拡張子の種類で見る。
     * @public
     */
    shrunk?: boolean | undefined;
    /**
     * `shrunk` の時だけ: 縮める前の byte の数（分かれば）。
     * @public
     */
    originalSize?: number | undefined;
    /**
     * `shrunk` の時だけ: 縮める前の SHA-256（16 進の小文字。分かれば）。
     * @public
     */
    originalSha256?: string | undefined;
    /**
     * `shrunk` の時だけ: 縮める前の `Content-Type`（`image/png` か `image/jpeg`。分かれば）。
     * @public
     */
    originalType?: string | undefined;
}
/**
 * file の記録の欄（中身は入らない）。
 * @public
 */
export interface CreateFileOutput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 名の語（`screen`）。
     * @public
     */
    name: string | undefined;
    /**
     * 拡張子（`png`）。
     * @public
     */
    ext: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 返す時の `Content-Type`（拡張子から決まる。字の file は `; charset=utf-8` 付き）。
     * @public
     */
    type: string | undefined;
    /**
     * 中身の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * 中身の SHA-256（16 進の小文字）。
     * @public
     */
    sha256: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * この server の中の path（`/<project>/<key>/files/<語>-<n>.<拡張子>`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 要求の `Host` で組んだ、file の URL。
     * @public
     */
    url: string | undefined;
    /**
     * `url` と同じ。
     * @public
     */
    location: string | undefined;
    /**
     * 置き場が縮めた時刻（2.3.0 から。置いて日のたった png・jpg を WebP にした物だけ）。縮めた file の `type`・`size`・`sha256` は
     * 縮めた物（`type` は `image/webp`）。名・拡張子・番号・URL は替わらない。
     * @public
     */
    shrunkAt?: Date | undefined;
    /**
     * 縮めた file の、縮める前の byte の数（分かる物だけ）。
     * @public
     */
    originalSize?: number | undefined;
    /**
     * 縮めた file の、縮める前の SHA-256（分かる物だけ）。
     * @public
     */
    originalSha256?: string | undefined;
    /**
     * 縮めた file の、縮める前の `Content-Type`（分かる物だけ）。
     * @public
     */
    originalType?: string | undefined;
}
/**
 * @public
 */
export interface CreatePageInput {
    /**
     * 状態の folder の名（URL の 1 段目）。`api`・`.`・`..` は置けない（server が 400）。
     * @public
     */
    project: string | undefined;
    /**
     * Key（課題の名）。`.`・`..` は置けない（server が 400）。
     * @public
     */
    key: string | undefined;
    /**
     * 種類（brief・confirm・plan …。名の一覧は持たない）。
     * @public
     */
    kind: string | undefined;
    /**
     * 置いたメンバーの役割。
     * @public
     */
    role: string | undefined;
    /**
     * 置いたメンバーの workspace の ID（無ければ空）。
     * @public
     */
    workspace?: string | undefined;
    /**
     * 取り込みの時だけ: 番号。無ければ server が決める。
     * @public
     */
    n?: string | undefined;
    /**
     * 取り込みの時だけ: 置いた時刻（UTC・ミリ秒まで）。無ければ artifact-shelf の今。
     * @public
     */
    createdAt?: Date | undefined;
    /**
     * 古い名（今の `sessionIssuer`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) sessionIssuer を使う
     * @public
     */
    actorIssuer?: string | undefined;
    /**
     * 古い名（今の `sessionRef`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) sessionRef を使う
     * @public
     */
    actorRef?: string | undefined;
    /**
     * ページの HTML（空は 400）。UTF-8 でなくても受ける（題と検索の字は、読めない byte を置き換えて取る）。
     * @public
     */
    body: Uint8Array | undefined;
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
}
/**
 * ページの記録の欄（本文は入らない）。
 * @public
 */
export interface CreatePageOutput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 本文の初めの `<title>`（文字参照を戻し、空白を 1 つにまとめる）。無ければ空。
     * @public
     */
    title: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 本文の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * この server の中の path（`/<project>/<key>/<kind>-<n>.html`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 要求の `Host` で組んだ、ページの URL。
     * @public
     */
    url: string | undefined;
    /**
     * `url` と同じ。
     * @public
     */
    location: string | undefined;
}
/**
 * @public
 */
export interface DeleteFilesInput {
    /**
     * `.`・`..` は 400（server）。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key?: string | undefined;
    /**
     * `<語>.<拡張子>`。
     * @public
     */
    name?: string | undefined;
    /**
     * 1 つだけ消す時の番号（`key` と `name` が要る）。
     * @public
     */
    n?: string | undefined;
}
/**
 * @public
 */
export interface DeleteFilesOutput {
    /**
     * 消した file の path（`/<project>/<key>/files/<語>-<n>.<拡張子>`。置いた順）。
     * @public
     */
    removed: string[] | undefined;
}
/**
 * @public
 */
export interface DeletePagesInput {
    /**
     * `.`・`..` は 400（server）。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key?: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind?: string | undefined;
    /**
     * 1 枚だけ消す時の番号（`key` と `kind` が要る）。
     * @public
     */
    n?: string | undefined;
}
/**
 * @public
 */
export interface DeletePagesOutput {
    /**
     * 消したページの path（`/<project>/<key>/<kind>-<n>.html`。置いた順）。
     * @public
     */
    removed: string[] | undefined;
}
/**
 * @public
 */
export interface GetFileRulesInput {
}
/**
 * 受ける file の種類 1 つ。
 * @public
 */
export interface FileType {
    /**
     * 拡張子（`.` は付けない）。
     * @public
     */
    ext: string | undefined;
    /**
     * その file を返す時の `Content-Type`。
     * @public
     */
    type: string | undefined;
}
/**
 * @public
 */
export interface GetFileRulesOutput {
    /**
     * 受ける拡張子と、その file を返す時の `Content-Type`。
     * @public
     */
    types: FileType[] | undefined;
    /**
     * file 1 つの大きさの上限（byte）。
     * @public
     */
    maxBytes: number | undefined;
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
     * artifact-shelf のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * 起きてから、送り手の古い名（`actorIssuer`・`actorRef`）で来て、断った要求の数（2.0.0 から断る。1.x では、絞りの `actor` も含めて受けた数）。
     * @public
     */
    legacySenderQueries: number | undefined;
}
/**
 * @public
 */
export interface GetPageFacetsInput {
}
/**
 * 絞り込みの候補 1 つ: 値と、その値の記録の数。
 * @public
 */
export interface FacetCount {
    value: string | undefined;
    count: number | undefined;
    /**
     * 値に添える字（送り手の名・workspace の Key）。ある時だけ（1.3.0 から）。
     * @public
     */
    note?: string | undefined;
}
/**
 * @public
 */
export interface GetPageFacetsOutput {
    /**
     * CEO の返事待ちのページの数。
     * @public
     */
    waiting: number | undefined;
    /**
     * CEO が答えたページの数。
     * @public
     */
    answered: number | undefined;
    /**
     * レビュー待ちのページ（レビューの依頼書）の数。
     * @public
     */
    reviewWaiting: number | undefined;
    /**
     * TPM メンバーに上げて、まだ決まっていないページ（レビューのページ）の数。
     * @public
     */
    escalated: number | undefined;
    /**
     * 送り手（castlist のセッション）ごとの数。
     * @public
     */
    senders: FacetCount[] | undefined;
    /**
     * 役割ごとの数。
     * @public
     */
    roles: FacetCount[] | undefined;
    /**
     * workspace の ID ごとの数。
     * @public
     */
    workspaces: FacetCount[] | undefined;
    /**
     * 種類ごとの数。
     * @public
     */
    kinds: FacetCount[] | undefined;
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
    /**
     * レビューの判定ごとの数。
     * @public
     */
    verdicts: FacetCount[] | undefined;
}
/**
 * @public
 */
export interface GetShrinkStatusInput {
}
/**
 * 縮めの回 1 つの結果。
 * @public
 */
export interface ShrinkRun {
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    finishedAt: Date | undefined;
    /**
     * 縮めて差し替えた件数。
     * @public
     */
    shrunk: number | undefined;
    /**
     * 減った byte の数。
     * @public
     */
    savedBytes: number | undefined;
    /**
     * 縮めずに訳を残した件数（画素が多すぎる・動く png・縮めても小さくならない・子が 2 度落ちた）。
     * @public
     */
    skipped: number | undefined;
    /**
     * 縮めの子が落ちた件数（1 度目は次の回で試し直す）。
     * @public
     */
    failed: number | undefined;
    /**
     * 候補を見終える前に止めた訳（`time-limit`・`closing`・`db: …`）。見終えたら無い。
     * @public
     */
    stopped?: string | undefined;
}
/**
 * @public
 */
export interface GetShrinkStatusOutput {
    /**
     * 縮めるか（設定 `ARTIFACT_SHELF_SHRINK=off` なら false。false でも候補の数は答える）。
     * @public
     */
    enabled: boolean | undefined;
    /**
     * 今、回が動いているか。
     * @public
     */
    running: boolean | undefined;
    /**
     * 候補の大きさの合計がこれを越えると縮めを始める（byte）。
     * @public
     */
    thresholdBytes: number | undefined;
    /**
     * WebP の質（1〜100）。
     * @public
     */
    quality: number | undefined;
    /**
     * 置いてからこの日数を過ぎた png・jpg が候補。
     * @public
     */
    ageDays: number | undefined;
    /**
     * 今の候補の件数。
     * @public
     */
    pendingCount: number | undefined;
    /**
     * 今の候補の大きさの合計（byte）。
     * @public
     */
    pendingBytes: number | undefined;
    /**
     * 縮めた file の数（これまでの全部）。
     * @public
     */
    shrunkCount: number | undefined;
    /**
     * 縮めて減った byte の数（これまでの全部。元の大きさの分かる物だけ）。
     * @public
     */
    savedBytes: number | undefined;
    /**
     * いちばん新しく縮めた時刻（縮めた物が無ければ無い）。
     * @public
     */
    lastShrunkAt?: Date | undefined;
    /**
     * 置き場が起きてから終えた、いちばん新しい回（まだ無ければ無い）。
     * @public
     */
    lastRun?: ShrinkRun | undefined;
}
/**
 * @public
 */
export interface ListFilesInput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project?: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key?: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role?: string | undefined;
    /**
     * 空（`workspace=`）も条件: workspace を書かずに置いた file（画面から上げた物も）。
     * @public
     */
    workspace?: string | undefined;
    /**
     * 名（`<語>.<拡張子>`）に含まれる字（大小を問わない）。
     * @public
     */
    q?: string | undefined;
    /**
     * `-createdAt`（新しい順。既定）か `createdAt`（古い順）。同じ時刻は置いた順。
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
     * 送り手の castlist のセッションの id。
     * @public
     */
    session?: string | undefined;
    /**
     * 古い名（今の `session`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) session を使う
     * @public
     */
    actor?: string | undefined;
}
/**
 * 一覧の file の記録（中身と url は入らない）。
 * @public
 */
export interface File {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 名の語（`screen`）。
     * @public
     */
    name: string | undefined;
    /**
     * 拡張子（`png`）。
     * @public
     */
    ext: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 返す時の `Content-Type`（拡張子から決まる。字の file は `; charset=utf-8` 付き）。
     * @public
     */
    type: string | undefined;
    /**
     * 中身の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * 中身の SHA-256（16 進の小文字）。
     * @public
     */
    sha256: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * この server の中の path（`/<project>/<key>/files/<語>-<n>.<拡張子>`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 置き場が縮めた時刻（2.3.0 から。置いて日のたった png・jpg を WebP にした物だけ）。縮めた file の `type`・`size`・`sha256` は
     * 縮めた物（`type` は `image/webp`）。名・拡張子・番号・URL は替わらない。
     * @public
     */
    shrunkAt?: Date | undefined;
    /**
     * 縮めた file の、縮める前の byte の数（分かる物だけ）。
     * @public
     */
    originalSize?: number | undefined;
    /**
     * 縮めた file の、縮める前の SHA-256（分かる物だけ）。
     * @public
     */
    originalSha256?: string | undefined;
    /**
     * 縮めた file の、縮める前の `Content-Type`（分かる物だけ）。
     * @public
     */
    originalType?: string | undefined;
}
/**
 * @public
 */
export interface ListFilesOutput {
    files: File[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListPagesInput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project?: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key?: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind?: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role?: string | undefined;
    /**
     * 空（`workspace=`）も条件: workspace を書かずに置いたページ。
     * @public
     */
    workspace?: string | undefined;
    /**
     * 題と本文の字で探す語（空白で分ける）。
     * @public
     */
    q?: string | undefined;
    /**
     * 返事の状態: `waiting`（求めて、まだ答えていない）か `answered`（答えた）。
     * @public
     */
    reply?: string | undefined;
    /**
     * `reply` の待ちの相手（既定 `pm`）。`reply` と一緒にだけ書く。
     * @public
     */
    on?: string | undefined;
    /**
     * レビューの判定。
     * @public
     */
    verdict?: string | undefined;
    /**
     * `-createdAt`（新しい順。既定）か `createdAt`（古い順）。同じ時刻は置いた順（新しい順なら後に置いた物が先）。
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
     * 送り手の castlist のセッションの id。
     * @public
     */
    session?: string | undefined;
    /**
     * 古い名（今の `session`）。2.0.0 から、あれば 400 で断る（断るために形だけ残す）。
     *
     * @deprecated (since 1.1.0) session を使う
     * @public
     */
    actor?: string | undefined;
}
/**
 * 一覧のページの記録（本文と url は入らない）。
 * @public
 */
export interface Page {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 本文の初めの `<title>`（文字参照を戻し、空白を 1 つにまとめる）。無ければ空。
     * @public
     */
    title: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 本文の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * この server の中の path（`/<project>/<key>/<kind>-<n>.html`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 返事待ちにした時刻。返事を求めていなければ無い。
     * @public
     */
    askedAt?: Date | undefined;
    /**
     * 答えた時刻。まだ答えていなければ無い。
     * @public
     */
    answeredAt?: Date | undefined;
    /**
     * 誰の返事を待つか（`review`・`tpm`）。CEO を待つ・返事を求めていないページには無い。
     * @public
     */
    waitsOn?: string | undefined;
    /**
     * レビューの判定。書いていなければ無い。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 見た物・見てほしい物（書いた順）。無ければ欄が無い。
     * @public
     */
    targets?: string[] | undefined;
}
/**
 * @public
 */
export interface ListPagesOutput {
    pages: Page[] | undefined;
    /**
     * 次のページの印。終わりなら無い。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListReviewsInput {
    /**
     * 見られたページの path（`/<project>/<key>/<kind>-<n>.html`）。
     * @public
     */
    target: string[] | undefined;
}
/**
 * 見られたページと、それを見たレビューのページ。
 * @public
 */
export interface ReviewOf {
    /**
     * 見られたページの path。
     * @public
     */
    target: string | undefined;
    /**
     * レビューのページの path。
     * @public
     */
    path: string | undefined;
    /**
     * レビューの判定。書いていなければ無い。
     * @public
     */
    verdict?: string | undefined;
}
/**
 * @public
 */
export interface ListReviewsOutput {
    reviews: ReviewOf[] | undefined;
}
/**
 * @public
 */
export interface SetReplyStateInput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * `waiting`（返事を求める）か `answered`（答えた）。
     * @public
     */
    state: string | undefined;
    /**
     * 待ちの相手（既定 `pm`）。
     * @public
     */
    on?: string | undefined;
}
/**
 * ページの記録の欄（本文は入らない）。
 * @public
 */
export interface SetReplyStateOutput {
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    project: string | undefined;
    /**
     * URL の 1 段になる字（project・key）: 英数字と `.`・`_`・`-` で 255 字まで。
     * @public
     */
    key: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    kind: string | undefined;
    /**
     * ページの番号（種類ごと）と file の番号（語と拡張子ごと）。id なので数の字にする: 頭に 0 の無い 1 以上の数（18 桁まで）。
     * @public
     */
    n: string | undefined;
    /**
     * 本文の初めの `<title>`（文字参照を戻し、空白を 1 つにまとめる）。無ければ空。
     * @public
     */
    title: string | undefined;
    /**
     * 種類と役割の名: 英小文字で始まり、英小文字・数字・`-` で 32 字まで。
     * @public
     */
    role: string | undefined;
    /**
     * workspace の ID: 英数字と `:`・`.`・`_`・`-` で 64 字まで（空でもよい）。
     * @public
     */
    workspace: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 本文の byte の数。
     * @public
     */
    size: number | undefined;
    /**
     * この server の中の path（`/<project>/<key>/<kind>-<n>.html`）。
     * @public
     */
    path: string | undefined;
    /**
     * 送り手。付随する id を書いて置いた時だけ。
     * @public
     */
    sender?: Sender | undefined;
    /**
     * 返事待ちにした時刻。返事を求めていなければ無い。
     * @public
     */
    askedAt?: Date | undefined;
    /**
     * 答えた時刻。まだ答えていなければ無い。
     * @public
     */
    answeredAt?: Date | undefined;
    /**
     * 誰の返事を待つか（`review`・`tpm`）。CEO を待つ・返事を求めていないページには無い。
     * @public
     */
    waitsOn?: string | undefined;
    /**
     * レビューの判定。書いていなければ無い。
     * @public
     */
    verdict?: string | undefined;
    /**
     * 見た物・見てほしい物（書いた順）。無ければ欄が無い。
     * @public
     */
    targets?: string[] | undefined;
}
