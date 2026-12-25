import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutWaitInput, PutWaitOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutWaitCommand}.
 */
export interface PutWaitCommandInput extends PutWaitInput {
}
/**
 * @public
 *
 * The output of {@link PutWaitCommand}.
 */
export interface PutWaitCommandOutput extends PutWaitOutput, __MetadataBearer {
}
declare const PutWaitCommand_base: {
    new (input: PutWaitCommandInput): import("@smithy/core/client").CommandImpl<PutWaitCommandInput, PutWaitCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutWaitCommandInput): import("@smithy/core/client").CommandImpl<PutWaitCommandInput, PutWaitCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * メンバーの待ちを 1 行足す（6.2.0 から。t-5f7p）。待ちは、セッションが今何をしているか・何を待っているかの短い字（roster の `roster wait` などが替える）。
 * 同じ id で同じ本文なら 200（足さない）、同じ id で本文が違えば 409（前の行はそのまま）。同じ id かは、`by` を引くより先に見る。
 * - `n` はセッションごとの待ちの通し番号（送り手が採る。1 から）。セッションの最後の待ちは、`n` のいちばん大きい行（受けた順ではない）。
 *   送り直しで古い待ちが後から届いても、最後の待ちは前に戻らない。同じセッションの同じ `n` が別の id で在れば 409。
 * - `kind` は待ちの種類（`work`・`pm`・`ceo`・`tpm`・`review`・`lead`・`other`。`ceo` は 6.5.0 から）。`text` は待ちの字で、種類だけを送る時は付けない。
 * - `hand` は CEO の手を待っているか。
 * - `changedAt` は送り手が待ちを替えた時刻（送り手の時計。ミリ秒まで残し、それより下は切る）。先の時刻でも断らない
 *   （送り直しは長く遅れて届くため）。受けた時刻より 5 分を越えて後の物は、読む時に `skewed` を立てる。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, PutWaitCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, PutWaitCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // PutWaitInput
 *   waitId: "STRING_VALUE", // required
 *   issuer: "STRING_VALUE", // required
 *   by: "STRING_VALUE", // required
 *   n: Number("int"), // required
 *   kind: "STRING_VALUE", // required
 *   text: "STRING_VALUE",
 *   hand: true || false, // required
 *   changedAt: new Date("TIMESTAMP"), // required
 *   sentAt: new Date("TIMESTAMP"), // required
 * };
 * const command = new PutWaitCommand(input);
 * const response = await client.send(command);
 * // { // PutWaitOutput
 * //   id: "STRING_VALUE", // required
 * //   issuer: "STRING_VALUE", // required
 * //   n: Number("int"), // required
 * //   kind: "STRING_VALUE", // required
 * //   text: "STRING_VALUE",
 * //   hand: true || false, // required
 * //   changedAt: new Date("TIMESTAMP"), // required
 * //   sentAt: new Date("TIMESTAMP"), // required
 * //   receivedAt: new Date("TIMESTAMP"), // required
 * //   clockSkew: true || false, // required
 * //   status: Number("int"), // required
 * //   sessionId: "STRING_VALUE", // required
 * // };
 *
 * ```
 *
 * @param PutWaitCommandInput - {@link PutWaitCommandInput}
 * @returns {@link PutWaitCommandOutput}
 * @see {@link PutWaitCommandInput} for command's `input` shape.
 * @see {@link PutWaitCommandOutput} for command's `response` shape.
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
export declare class PutWaitCommand extends PutWaitCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutWaitInput;
            output: PutWaitOutput;
        };
        sdk: {
            input: PutWaitCommandInput;
            output: PutWaitCommandOutput;
        };
    };
}
