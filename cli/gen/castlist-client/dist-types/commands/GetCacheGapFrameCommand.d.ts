import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetCacheGapFrameInput, GetCacheGapFrameOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetCacheGapFrameCommand}.
 */
export interface GetCacheGapFrameCommandInput extends GetCacheGapFrameInput {
}
/**
 * @public
 *
 * The output of {@link GetCacheGapFrameCommand}.
 */
export interface GetCacheGapFrameCommandOutput extends GetCacheGapFrameOutput, __MetadataBearer {
}
declare const GetCacheGapFrameCommand_base: {
    new (input: GetCacheGapFrameCommandInput): import("@smithy/core/client").CommandImpl<GetCacheGapFrameCommandInput, GetCacheGapFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetCacheGapFrameCommandInput): import("@smithy/core/client").CommandImpl<GetCacheGapFrameCommandInput, GetCacheGapFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 取り置きの間を、hexascope の受け渡しの形（`hexascope/1` の frame）で読む（3.2.0 から）。hexascope が外のデータソースとして読む。
 * - `from`・`to` は、要求の時刻（`at`）の窓（`from <= at < to`）。どちらも要る。`to - from` は 31 日まで（越えれば 400）。
 * - 1 行は要求 1 つで、要求の時刻の順。列は、時刻・アクターの名・窓に出たアクターのラベルの鍵ごとの列（鍵の順）・model・agent
 *   （本会話は `main`）・結果（`hit`・`miss`・圧縮の直後の `after-compaction`）・間（分）・文脈の token・書いた token・外れの額（USD）・
 *   要求の数・外れの数・外れの割合（`agg` の比。値は null）。
 * - 頁に分けない。答えが 3.5 MiB を越える所で古い方の行を切り、`truncated` を立てる（`truncatedBy` は `size`）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetCacheGapFrameCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetCacheGapFrameCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetCacheGapFrameInput
 *   from: new Date("TIMESTAMP"), // required
 *   to: new Date("TIMESTAMP"), // required
 * };
 * const command = new GetCacheGapFrameCommand(input);
 * const response = await client.send(command);
 * // { // GetCacheGapFrameOutput
 * //   protocol: "STRING_VALUE", // required
 * //   source: { // FrameSource
 * //     name: "STRING_VALUE", // required
 * //     title: { // FrameText
 * //       ja: "STRING_VALUE", // required
 * //       en: "STRING_VALUE", // required
 * //     },
 * //   },
 * //   from: new Date("TIMESTAMP"), // required
 * //   to: new Date("TIMESTAMP"), // required
 * //   asOf: new Date("TIMESTAMP"), // required
 * //   fields: [ // FrameFields // required
 * //     { // FrameField
 * //       name: "STRING_VALUE", // required
 * //       type: "STRING_VALUE", // required
 * //       role: "STRING_VALUE", // required
 * //       label: {
 * //         ja: "STRING_VALUE", // required
 * //         en: "STRING_VALUE", // required
 * //       },
 * //       description: {
 * //         ja: "STRING_VALUE", // required
 * //         en: "STRING_VALUE", // required
 * //       },
 * //       unit: "STRING_VALUE",
 * //       currency: "STRING_VALUE",
 * //       log: true || false,
 * //       floor: Number("double"),
 * //       bucket: "STRING_VALUE",
 * //       key: true || false,
 * //       entity: "STRING_VALUE",
 * //       hidden: true || false,
 * //       agg: "DOCUMENT_VALUE",
 * //     },
 * //   ],
 * //   values: [ // FrameColumns // required
 * //     [ // FrameColumn
 * //       "DOCUMENT_VALUE",
 * //     ],
 * //   ],
 * //   truncated: true || false, // required
 * //   truncatedBy: "STRING_VALUE",
 * //   hints: "DOCUMENT_VALUE", // required
 * // };
 *
 * ```
 *
 * @param GetCacheGapFrameCommandInput - {@link GetCacheGapFrameCommandInput}
 * @returns {@link GetCacheGapFrameCommandOutput}
 * @see {@link GetCacheGapFrameCommandInput} for command's `input` shape.
 * @see {@link GetCacheGapFrameCommandOutput} for command's `response` shape.
 * @see {@link CastlistClientResolvedConfig | config} for CastlistClient's `config` shape.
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
export declare class GetCacheGapFrameCommand extends GetCacheGapFrameCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetCacheGapFrameInput;
            output: GetCacheGapFrameOutput;
        };
        sdk: {
            input: GetCacheGapFrameCommandInput;
            output: GetCacheGapFrameCommandOutput;
        };
    };
}
