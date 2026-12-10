import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutCacheGapInput, PutCacheGapOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutCacheGapCommand}.
 */
export interface PutCacheGapCommandInput extends PutCacheGapInput {
}
/**
 * @public
 *
 * The output of {@link PutCacheGapCommand}.
 */
export interface PutCacheGapCommandOutput extends PutCacheGapOutput, __MetadataBearer {
}
declare const PutCacheGapCommand_base: {
    new (input: PutCacheGapCommandInput): import("@smithy/core/client").CommandImpl<PutCacheGapCommandInput, PutCacheGapCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutCacheGapCommandInput): import("@smithy/core/client").CommandImpl<PutCacheGapCommandInput, PutCacheGapCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 取り置きの間を 1 行足す（3.2.0 から）。同じ id で同じ本文なら 200（足さない）、同じ id で本文が違えば 409（前の行はそのまま）。
 * 同じ id かは、`by` を引くより先に見る。
 * - 1 行は、アクター 1 人の、要求 1 つ。前の要求からの間（`gapMs`）と、取り置き（prompt の cache）を読めたか（`result`）。
 *   送り手は、前の要求から 1 分以上空いた要求と、外れた要求だけを送る。
 * - `agent` は subagent の種類の名。本会話の要求には付けない。
 * - `at` は要求の時刻（送り手の時計。ミリ秒まで残し、それより下は切る）。castlist の受けた時刻より 5 分を越えて後なら 400
 *   （同じ id かを見た後に見る）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, PutCacheGapCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, PutCacheGapCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // PutCacheGapInput
 *   gapId: "STRING_VALUE", // required
 *   issuer: "STRING_VALUE", // required
 *   by: "STRING_VALUE", // required
 *   at: new Date("TIMESTAMP"), // required
 *   model: "STRING_VALUE", // required
 *   agent: "STRING_VALUE",
 *   gapMs: Number("long"), // required
 *   contextTokens: Number("long"), // required
 *   cacheReadTokens: Number("long"), // required
 *   cacheWrite5mTokens: Number("long"), // required
 *   cacheWrite1hTokens: Number("long"), // required
 *   result: "STRING_VALUE", // required
 *   afterCompaction: true || false, // required
 *   writeCostMicroUsd: Number("long"), // required
 *   sentAt: new Date("TIMESTAMP"), // required
 * };
 * const command = new PutCacheGapCommand(input);
 * const response = await client.send(command);
 * // { // PutCacheGapOutput
 * //   id: "STRING_VALUE", // required
 * //   actorId: "STRING_VALUE", // required
 * //   issuer: "STRING_VALUE", // required
 * //   at: new Date("TIMESTAMP"), // required
 * //   model: "STRING_VALUE", // required
 * //   agent: "STRING_VALUE",
 * //   gapMs: Number("long"), // required
 * //   contextTokens: Number("long"), // required
 * //   cacheReadTokens: Number("long"), // required
 * //   cacheWrite5mTokens: Number("long"), // required
 * //   cacheWrite1hTokens: Number("long"), // required
 * //   result: "STRING_VALUE", // required
 * //   afterCompaction: true || false, // required
 * //   writeCostMicroUsd: Number("long"), // required
 * //   sentAt: new Date("TIMESTAMP"), // required
 * //   receivedAt: new Date("TIMESTAMP"), // required
 * //   clockSkew: true || false, // required
 * //   status: Number("int"), // required
 * // };
 *
 * ```
 *
 * @param PutCacheGapCommandInput - {@link PutCacheGapCommandInput}
 * @returns {@link PutCacheGapCommandOutput}
 * @see {@link PutCacheGapCommandInput} for command's `input` shape.
 * @see {@link PutCacheGapCommandOutput} for command's `response` shape.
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
 *  受けない要求。castlist を動かす機械の外からの名（`Host`）と、browser の中のページからの書く要求（`Origin` の付いた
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
export declare class PutCacheGapCommand extends PutCacheGapCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutCacheGapInput;
            output: PutCacheGapOutput;
        };
        sdk: {
            input: PutCacheGapCommandInput;
            output: PutCacheGapCommandOutput;
        };
    };
}
