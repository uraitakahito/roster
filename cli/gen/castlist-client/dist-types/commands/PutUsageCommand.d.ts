import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutUsageInput, PutUsageOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutUsageCommand}.
 */
export interface PutUsageCommandInput extends PutUsageInput {
}
/**
 * @public
 *
 * The output of {@link PutUsageCommand}.
 */
export interface PutUsageCommandOutput extends PutUsageOutput, __MetadataBearer {
}
declare const PutUsageCommand_base: {
    new (input: PutUsageCommandInput): import("@smithy/core/client").CommandImpl<PutUsageCommandInput, PutUsageCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutUsageCommandInput): import("@smithy/core/client").CommandImpl<PutUsageCommandInput, PutUsageCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * セッションのトークンの使用量を 1 行足す（2.1.0 から）。同じ id で同じ本文なら 200（足さない）、同じ id で本文が違えば 409（前の行はそのまま）。
 * 同じ id かは、`by` を引くより先に見る。
 * - 1 行は、セッション 1 つの、時計の 1 時間（UTC の時）の内の、同じ種類（`model`・`agent`・`speed`・`serviceTier`）の API リクエストのまとめ。
 *   同じセッション・同じ時・同じ種類の行は、2 つ以上在りうる（送り手が、増えた分を新しい id の行で送る）。
 *   PutSetting の「最新と同じなら足さない」は無い（同じかは、id と本文だけで決める）。
 * - 読む側は、数（`apiRequestCount`・トークンの数・web の検索と取得の回数・`costMicroUsd`・`buckets` の段ごとの数）を足し、
 *   `peakTotalInputTokens` は大きい方を取る。
 * - 名（3.0.0 から）: 前の名 `turns`・`maxContext`・段の `turns` を外し、`apiRequestCount`・`peakTotalInputTokens`・段の
 *   `apiRequestCount` が要る欄になった（2.5.0 は 2 つを並べた）。本文の写し（同じ本文かを見る物）は、前の名の鍵で組む
 *   （2.5.0 までに受けた行の送り直しも、同じ写しになる）。
 * - `fromAt`・`toAt` は区間の初めの API リクエストと終わりの API リクエストの時刻。`fromAt` は `toAt` より後でなく、2 つは同じ UTC の時（年月日と時が同じ）の内（違えば 400）。
 *   ミリ秒まで残す（それより下は切る）。
 * - `buckets` は、total input tokens の段ごとの数。同じ `bucket` は 1 度だけで、`apiRequestCount` の和は行の `apiRequestCount` と、`costMicroUsd` の和は行の
 *   `costMicroUsd` と合う（違えば 400）。並びは問わない（答えは `bucket` の順）。
 * - 額の内訳（`inputCostMicroUsd`・`outputCostMicroUsd`・`cacheReadCostMicroUsd`・`cacheWrite5mCostMicroUsd`・
 *   `cacheWrite1hCostMicroUsd`）は、5 つみな付けるか、みな付けない（一部だけなら 400）。付ければ、和は行の
 *   `costMicroUsd` と合う（違えば 400）。付けない行は、答えにも欄ごと無い。読む側は、在る行の内訳だけを足す。
 * - 長い入力の割増（6.4.0 から。`longRequestCount`・`longExtraCostMicroUsd`・`longThresholdTokens`）は、送り手が値段の表で数えた物。
 *   castlist は境と値段を持たず、上の欄の決まり（組・上限）だけを見る。前の行に後から足す道は無い（行は書き替えない）。
 * - 知らない model の名は、初めて来た時に一覧に足す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, PutUsageCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, PutUsageCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // PutUsageInput
 *   usageId: "STRING_VALUE", // required
 *   issuer: "STRING_VALUE", // required
 *   by: "STRING_VALUE", // required
 *   model: "STRING_VALUE", // required
 *   agent: "STRING_VALUE",
 *   speed: "STRING_VALUE", // required
 *   serviceTier: "STRING_VALUE", // required
 *   fromAt: new Date("TIMESTAMP"), // required
 *   toAt: new Date("TIMESTAMP"), // required
 *   apiRequestCount: Number("long"), // required
 *   inputTokens: Number("long"), // required
 *   outputTokens: Number("long"), // required
 *   cacheReadTokens: Number("long"), // required
 *   cacheWrite5mTokens: Number("long"), // required
 *   cacheWrite1hTokens: Number("long"), // required
 *   webSearchRequests: Number("long"), // required
 *   webFetchRequests: Number("long"), // required
 *   costMicroUsd: Number("long"), // required
 *   inputCostMicroUsd: Number("long"),
 *   outputCostMicroUsd: Number("long"),
 *   cacheReadCostMicroUsd: Number("long"),
 *   cacheWrite5mCostMicroUsd: Number("long"),
 *   cacheWrite1hCostMicroUsd: Number("long"),
 *   peakTotalInputTokens: Number("long"), // required
 *   buckets: [ // UsageBuckets // required
 *     { // UsageBucket
 *       bucket: Number("int"), // required
 *       apiRequestCount: Number("long"), // required
 *       costMicroUsd: Number("long"), // required
 *     },
 *   ],
 *   sentAt: new Date("TIMESTAMP"), // required
 *   effort: "STRING_VALUE",
 *   longRequestCount: Number("long"),
 *   longExtraCostMicroUsd: Number("long"),
 *   longThresholdTokens: Number("long"),
 * };
 * const command = new PutUsageCommand(input);
 * const response = await client.send(command);
 * // { // PutUsageOutput
 * //   id: "STRING_VALUE", // required
 * //   model: "STRING_VALUE", // required
 * //   agent: "STRING_VALUE",
 * //   speed: "STRING_VALUE", // required
 * //   serviceTier: "STRING_VALUE", // required
 * //   fromAt: new Date("TIMESTAMP"), // required
 * //   toAt: new Date("TIMESTAMP"), // required
 * //   apiRequestCount: Number("long"), // required
 * //   inputTokens: Number("long"), // required
 * //   outputTokens: Number("long"), // required
 * //   cacheReadTokens: Number("long"), // required
 * //   cacheWrite5mTokens: Number("long"), // required
 * //   cacheWrite1hTokens: Number("long"), // required
 * //   webSearchRequests: Number("long"), // required
 * //   webFetchRequests: Number("long"), // required
 * //   costMicroUsd: Number("long"), // required
 * //   inputCostMicroUsd: Number("long"),
 * //   outputCostMicroUsd: Number("long"),
 * //   cacheReadCostMicroUsd: Number("long"),
 * //   cacheWrite5mCostMicroUsd: Number("long"),
 * //   cacheWrite1hCostMicroUsd: Number("long"),
 * //   peakTotalInputTokens: Number("long"), // required
 * //   buckets: [ // UsageBuckets // required
 * //     { // UsageBucket
 * //       bucket: Number("int"), // required
 * //       apiRequestCount: Number("long"), // required
 * //       costMicroUsd: Number("long"), // required
 * //     },
 * //   ],
 * //   sentAt: new Date("TIMESTAMP"), // required
 * //   receivedAt: new Date("TIMESTAMP"), // required
 * //   clockSkew: true || false, // required
 * //   status: Number("int"), // required
 * //   totalInputTokens: Number("long"),
 * //   sessionId: "STRING_VALUE", // required
 * //   effort: "STRING_VALUE",
 * //   longRequestCount: Number("long"),
 * //   longExtraCostMicroUsd: Number("long"),
 * //   longThresholdTokens: Number("long"),
 * // };
 *
 * ```
 *
 * @param PutUsageCommandInput - {@link PutUsageCommandInput}
 * @returns {@link PutUsageCommandOutput}
 * @see {@link PutUsageCommandInput} for command's `input` shape.
 * @see {@link PutUsageCommandOutput} for command's `response` shape.
 * @see {@link CastlistClientResolvedConfig | config} for CastlistClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link Conflict} (client fault)
 *  同じ id の物がもうあり、中身が違う。
 *
 * @throws {@link Unavailable} (server fault)
 *  混んでいる・時間がかかりすぎた・呼ぶ先が答えない。少し待って送り直す。
 * 時間切れは、どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link InternalError} (server fault)
 *  server の中で失敗した（DB の誤りなど）。送り直しても直らない見込みなので、@retryable は付けない。
 * 訳は server の記録に書き、答えの `message` は決まった字にする（中の誤りの字を外に出さない）。
 *
 * @throws {@link Forbidden} (client fault)
 *  受けない要求。`Host` が 127.0.0.1・localhost でない要求と、browser の中のページからの書く要求（`Origin` の付いた
 * `GET`・`HEAD` のほか）を断る。どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link PayloadTooLarge} (client fault)
 *  本文が上限より大きい。どの操作の前でも効く（server の守りの層。上限は server が決める）。
 *
 * @throws {@link CastlistServiceException}
 * <p>Base exception class for all service exceptions from Castlist service.</p>
 *
 *
 * @public
 */
export declare class PutUsageCommand extends PutUsageCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutUsageInput;
            output: PutUsageOutput;
        };
        sdk: {
            input: PutUsageCommandInput;
            output: PutUsageCommandOutput;
        };
    };
}
