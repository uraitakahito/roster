import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetShrinkStatusInput, GetShrinkStatusOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetShrinkStatusCommand}.
 */
export interface GetShrinkStatusCommandInput extends GetShrinkStatusInput {
}
/**
 * @public
 *
 * The output of {@link GetShrinkStatusCommand}.
 */
export interface GetShrinkStatusCommandOutput extends GetShrinkStatusOutput, __MetadataBearer {
}
declare const GetShrinkStatusCommand_base: {
    new (input: GetShrinkStatusCommandInput): import("@smithy/core/client").CommandImpl<GetShrinkStatusCommandInput, GetShrinkStatusCommandOutput, import("..").ArtifactShelfClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetShrinkStatusCommandInput]): import("@smithy/core/client").CommandImpl<GetShrinkStatusCommandInput, GetShrinkStatusCommandOutput, import("..").ArtifactShelfClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 置き場が古い画像を縮める仕事の今の様子（2.3.0 から）。置いて日のたった png・jpg（縮めの候補）の大きさの合計が線を越えると、
 * 置き場は候補が無くなるまで、回を分けて WebP に縮める（docs の api.md の「古い画像を縮める」）。
 * 候補の数・縮めた物の数は、読む時の DB から引く。`lastRun` は、置き場が起きてから終えた、いちばん新しい回（起こし直すと消える）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ArtifactShelfClient, GetShrinkStatusCommand } from "artifact-shelf-client"; // ES Modules import
 * // const { ArtifactShelfClient, GetShrinkStatusCommand } = require("artifact-shelf-client"); // CommonJS import
 * // import type { ArtifactShelfClientConfig } from "artifact-shelf-client";
 * const config = {}; // type is ArtifactShelfClientConfig
 * const client = new ArtifactShelfClient(config);
 * const input = {};
 * const command = new GetShrinkStatusCommand(input);
 * const response = await client.send(command);
 * // { // GetShrinkStatusOutput
 * //   enabled: true || false, // required
 * //   running: true || false, // required
 * //   thresholdBytes: Number("long"), // required
 * //   quality: Number("int"), // required
 * //   ageDays: Number("int"), // required
 * //   pendingCount: Number("long"), // required
 * //   pendingBytes: Number("long"), // required
 * //   shrunkCount: Number("long"), // required
 * //   savedBytes: Number("long"), // required
 * //   lastShrunkAt: new Date("TIMESTAMP"),
 * //   lastRun: { // ShrinkRun
 * //     startedAt: new Date("TIMESTAMP"), // required
 * //     finishedAt: new Date("TIMESTAMP"), // required
 * //     shrunk: Number("int"), // required
 * //     savedBytes: Number("long"), // required
 * //     skipped: Number("int"), // required
 * //     failed: Number("int"), // required
 * //     stopped: "STRING_VALUE",
 * //   },
 * // };
 *
 * ```
 *
 * @param GetShrinkStatusCommandInput - {@link GetShrinkStatusCommandInput}
 * @returns {@link GetShrinkStatusCommandOutput}
 * @see {@link GetShrinkStatusCommandInput} for command's `input` shape.
 * @see {@link GetShrinkStatusCommandOutput} for command's `response` shape.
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
export declare class GetShrinkStatusCommand extends GetShrinkStatusCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetShrinkStatusOutput;
        };
        sdk: {
            input: GetShrinkStatusCommandInput;
            output: GetShrinkStatusCommandOutput;
        };
    };
}
