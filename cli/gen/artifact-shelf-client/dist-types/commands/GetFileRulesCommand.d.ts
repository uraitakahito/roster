import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetFileRulesInput, GetFileRulesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetFileRulesCommand}.
 */
export interface GetFileRulesCommandInput extends GetFileRulesInput {
}
/**
 * @public
 *
 * The output of {@link GetFileRulesCommand}.
 */
export interface GetFileRulesCommandOutput extends GetFileRulesOutput, __MetadataBearer {
}
declare const GetFileRulesCommand_base: {
    new (input: GetFileRulesCommandInput): import("@smithy/core/client").CommandImpl<GetFileRulesCommandInput, GetFileRulesCommandOutput, import("..").ArtifactShelfClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetFileRulesCommandInput]): import("@smithy/core/client").CommandImpl<GetFileRulesCommandInput, GetFileRulesCommandOutput, import("..").ArtifactShelfClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 受ける file の種類と、1 つの大きさの上限（callboard のページの一覧の画面の、file を上げる枠が、送る前に見る）。
 * 並びは、置き場が種類を断る時の文と同じ。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ArtifactShelfClient, GetFileRulesCommand } from "artifact-shelf-client"; // ES Modules import
 * // const { ArtifactShelfClient, GetFileRulesCommand } = require("artifact-shelf-client"); // CommonJS import
 * // import type { ArtifactShelfClientConfig } from "artifact-shelf-client";
 * const config = {}; // type is ArtifactShelfClientConfig
 * const client = new ArtifactShelfClient(config);
 * const input = {};
 * const command = new GetFileRulesCommand(input);
 * const response = await client.send(command);
 * // { // GetFileRulesOutput
 * //   types: [ // FileTypes // required
 * //     { // FileType
 * //       ext: "STRING_VALUE", // required
 * //       type: "STRING_VALUE", // required
 * //     },
 * //   ],
 * //   maxBytes: Number("long"), // required
 * // };
 *
 * ```
 *
 * @param GetFileRulesCommandInput - {@link GetFileRulesCommandInput}
 * @returns {@link GetFileRulesCommandOutput}
 * @see {@link GetFileRulesCommandInput} for command's `input` shape.
 * @see {@link GetFileRulesCommandOutput} for command's `response` shape.
 * @see {@link ArtifactShelfClientResolvedConfig | config} for ArtifactShelfClient's `config` shape.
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
 * @throws {@link ArtifactShelfServiceException}
 * <p>Base exception class for all service exceptions from ArtifactShelf service.</p>
 *
 *
 * @public
 */
export declare class GetFileRulesCommand extends GetFileRulesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetFileRulesOutput;
        };
        sdk: {
            input: GetFileRulesCommandInput;
            output: GetFileRulesCommandOutput;
        };
    };
}
