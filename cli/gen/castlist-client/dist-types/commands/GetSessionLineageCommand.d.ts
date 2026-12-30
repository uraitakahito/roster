import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetSessionLineageInput, GetSessionLineageOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetSessionLineageCommand}.
 */
export interface GetSessionLineageCommandInput extends GetSessionLineageInput {
}
/**
 * @public
 *
 * The output of {@link GetSessionLineageCommand}.
 */
export interface GetSessionLineageCommandOutput extends GetSessionLineageOutput, __MetadataBearer {
}
declare const GetSessionLineageCommand_base: {
    new (input: GetSessionLineageCommandInput): import("@smithy/core/client").CommandImpl<GetSessionLineageCommandInput, GetSessionLineageCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetSessionLineageCommandInput): import("@smithy/core/client").CommandImpl<GetSessionLineageCommandInput, GetSessionLineageCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 起こした・継いだ線を上り下りする。上りは人で止める（人は含む。起点が人なら上らない）。
 * 既定の深さは上 20 段・下 1 段で、`depth` を付ければ両方にそれを使う。`type` は上りと下りの両方の線を絞る。
 * `nodes` は一覧の形を初めの登場の順（同じなら受けた順）に、`edges` は線を受けた順に、重ならずに返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetSessionLineageCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetSessionLineageCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetSessionLineageInput
 *   sessionId: "STRING_VALUE", // required
 *   direction: "STRING_VALUE",
 *   depth: Number("int"),
 *   type: "STRING_VALUE",
 * };
 * const command = new GetSessionLineageCommand(input);
 * const response = await client.send(command);
 * // { // GetSessionLineageOutput
 * //   asOf: new Date("TIMESTAMP"), // required
 * //   sessionId: "STRING_VALUE", // required
 * //   nodes: [ // SessionRows // required
 * //     { // SessionRow
 * //       id: "STRING_VALUE", // required
 * //       name: "STRING_VALUE", // required
 * //       kind: "STRING_VALUE", // required
 * //       issuer: "STRING_VALUE", // required
 * //       sentAt: new Date("TIMESTAMP"), // required
 * //       receivedAt: new Date("TIMESTAMP"), // required
 * //       clockSkew: true || false, // required
 * //       labels: { // Labels // required
 * //         "<keys>": "STRING_VALUE",
 * //       },
 * //       firstEnteredAt: new Date("TIMESTAMP"),
 * //       lastExitedAt: new Date("TIMESTAMP"),
 * //       lastExitType: "STRING_VALUE",
 * //       present: true || false, // required
 * //       inferred: true || false, // required
 * //       presence: "STRING_VALUE",
 * //       skewed: true || false,
 * //       model: "STRING_VALUE",
 * //       effort: "STRING_VALUE",
 * //       url: "STRING_VALUE", // required
 * //       cli: "STRING_VALUE",
 * //       wait: { // SessionWait
 * //         kind: "STRING_VALUE", // required
 * //         text: "STRING_VALUE",
 * //         hand: true || false, // required
 * //         changedAt: new Date("TIMESTAMP"), // required
 * //         skewed: true || false, // required
 * //       },
 * //       lastActiveAt: new Date("TIMESTAMP"),
 * //       externalKey: "STRING_VALUE",
 * //     },
 * //   ],
 * //   edges: [ // Links // required
 * //     { // Link
 * //       id: "STRING_VALUE", // required
 * //       type: "STRING_VALUE", // required
 * //       from: "STRING_VALUE", // required
 * //       to: "STRING_VALUE", // required
 * //       sentAt: new Date("TIMESTAMP"), // required
 * //       receivedAt: new Date("TIMESTAMP"), // required
 * //       clockSkew: true || false, // required
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param GetSessionLineageCommandInput - {@link GetSessionLineageCommandInput}
 * @returns {@link GetSessionLineageCommandOutput}
 * @see {@link GetSessionLineageCommandInput} for command's `input` shape.
 * @see {@link GetSessionLineageCommandOutput} for command's `response` shape.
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
export declare class GetSessionLineageCommand extends GetSessionLineageCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetSessionLineageInput;
            output: GetSessionLineageOutput;
        };
        sdk: {
            input: GetSessionLineageCommandInput;
            output: GetSessionLineageCommandOutput;
        };
    };
}
