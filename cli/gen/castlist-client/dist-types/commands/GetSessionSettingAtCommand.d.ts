import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetSessionSettingAtInput, GetSessionSettingAtOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetSessionSettingAtCommand}.
 */
export interface GetSessionSettingAtCommandInput extends GetSessionSettingAtInput {
}
/**
 * @public
 *
 * The output of {@link GetSessionSettingAtCommand}.
 */
export interface GetSessionSettingAtCommandOutput extends GetSessionSettingAtOutput, __MetadataBearer {
}
declare const GetSessionSettingAtCommand_base: {
    new (input: GetSessionSettingAtCommandInput): import("@smithy/core/client").CommandImpl<GetSessionSettingAtCommandInput, GetSessionSettingAtCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetSessionSettingAtCommandInput): import("@smithy/core/client").CommandImpl<GetSessionSettingAtCommandInput, GetSessionSettingAtCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * ある時刻に効いていた model と effort: 受けた時刻（`receivedAt`）がその時刻まで（含む）の行のうち、最新（受けた順で）の 1 つ。
 * 無ければ `setting` が無い。`time` は DB に残す字（UTC・ミリ秒まで。ミリ秒より下は切る）に直して比べ、直した物を `at` で返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetSessionSettingAtCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetSessionSettingAtCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetSessionSettingAtInput
 *   sessionId: "STRING_VALUE", // required
 *   time: new Date("TIMESTAMP"), // required
 * };
 * const command = new GetSessionSettingAtCommand(input);
 * const response = await client.send(command);
 * // { // GetSessionSettingAtOutput
 * //   asOf: new Date("TIMESTAMP"), // required
 * //   sessionId: "STRING_VALUE", // required
 * //   at: new Date("TIMESTAMP"), // required
 * //   setting: { // Setting
 * //     id: "STRING_VALUE",
 * //     actorId: "STRING_VALUE", // required
 * //     model: "STRING_VALUE", // required
 * //     effort: "STRING_VALUE", // required
 * //     source: "STRING_VALUE", // required
 * //     sentAt: new Date("TIMESTAMP"), // required
 * //     receivedAt: new Date("TIMESTAMP"), // required
 * //     clockSkew: true || false, // required
 * //     sessionId: "STRING_VALUE", // required
 * //   },
 * // };
 *
 * ```
 *
 * @param GetSessionSettingAtCommandInput - {@link GetSessionSettingAtCommandInput}
 * @returns {@link GetSessionSettingAtCommandOutput}
 * @see {@link GetSessionSettingAtCommandInput} for command's `input` shape.
 * @see {@link GetSessionSettingAtCommandOutput} for command's `response` shape.
 * @see {@link CastlistClientResolvedConfig | config} for CastlistClient's `config` shape.
 *
 * @throws {@link NotFound} (client fault)
 *  名指した物が無い。
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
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
export declare class GetSessionSettingAtCommand extends GetSessionSettingAtCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetSessionSettingAtInput;
            output: GetSessionSettingAtOutput;
        };
        sdk: {
            input: GetSessionSettingAtCommandInput;
            output: GetSessionSettingAtCommandOutput;
        };
    };
}
