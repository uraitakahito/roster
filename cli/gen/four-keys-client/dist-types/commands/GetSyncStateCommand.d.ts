import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetSyncStateInput, GetSyncStateOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetSyncStateCommand}.
 */
export interface GetSyncStateCommandInput extends GetSyncStateInput {
}
/**
 * @public
 *
 * The output of {@link GetSyncStateCommand}.
 */
export interface GetSyncStateCommandOutput extends GetSyncStateOutput, __MetadataBearer {
}
declare const GetSyncStateCommand_base: {
    new (input: GetSyncStateCommandInput): import("@smithy/core/client").CommandImpl<GetSyncStateCommandInput, GetSyncStateCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetSyncStateCommandInput): import("@smithy/core/client").CommandImpl<GetSyncStateCommandInput, GetSyncStateCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * repo の取り込みの今: 種類ごとの最後の回。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, GetSyncStateCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, GetSyncStateCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // GetSyncStateInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 * };
 * const command = new GetSyncStateCommand(input);
 * const response = await client.send(command);
 * // { // GetSyncStateOutput
 * //   runs: [ // SyncRunList // required
 * //     { // SyncRun
 * //       kind: "STRING_VALUE", // required
 * //       cursor: "STRING_VALUE",
 * //       startedAt: new Date("TIMESTAMP"), // required
 * //       finishedAt: new Date("TIMESTAMP"), // required
 * //       summary: "STRING_VALUE", // required
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param GetSyncStateCommandInput - {@link GetSyncStateCommandInput}
 * @returns {@link GetSyncStateCommandOutput}
 * @see {@link GetSyncStateCommandInput} for command's `input` shape.
 * @see {@link GetSyncStateCommandOutput} for command's `response` shape.
 * @see {@link FourKeysClientResolvedConfig | config} for FourKeysClient's `config` shape.
 *
 * @throws {@link NotFound} (client fault)
 *  名指した物が無い。
 *
 * @throws {@link Forbidden} (client fault)
 *  受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 *
 * @throws {@link PayloadTooLarge} (client fault)
 *  本文が上限より大きい。どの操作の前でも効く。
 *
 * @throws {@link InternalError} (server fault)
 *  server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
 *
 * @throws {@link Unavailable} (server fault)
 *  混んでいる・時間がかかりすぎた。少し待って送り直す。
 *
 * @throws {@link FourKeysServiceException}
 * <p>Base exception class for all service exceptions from FourKeys service.</p>
 *
 *
 * @public
 */
export declare class GetSyncStateCommand extends GetSyncStateCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetSyncStateInput;
            output: GetSyncStateOutput;
        };
        sdk: {
            input: GetSyncStateCommandInput;
            output: GetSyncStateCommandOutput;
        };
    };
}
