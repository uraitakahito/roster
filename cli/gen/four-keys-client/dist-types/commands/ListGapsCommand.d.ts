import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListGapsInput, ListGapsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListGapsCommand}.
 */
export interface ListGapsCommandInput extends ListGapsInput {
}
/**
 * @public
 *
 * The output of {@link ListGapsCommand}.
 */
export interface ListGapsCommandOutput extends ListGapsOutput, __MetadataBearer {
}
declare const ListGapsCommand_base: {
    new (input: ListGapsCommandInput): import("@smithy/core/client").CommandImpl<ListGapsCommandInput, ListGapsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListGapsCommandInput]): import("@smithy/core/client").CommandImpl<ListGapsCommandInput, ListGapsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 記し忘れの候補（repo の記し始めた時より後の物。閉じていない障害はみな）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, ListGapsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, ListGapsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // ListGapsInput
 *   repo: "STRING_VALUE",
 * };
 * const command = new ListGapsCommand(input);
 * const response = await client.send(command);
 * // { // ListGapsOutput
 * //   gaps: [ // GapList // required
 * //     { // Gap
 * //       repo: "STRING_VALUE", // required
 * //       kind: "STRING_VALUE", // required
 * //       at: new Date("TIMESTAMP"), // required
 * //       deploymentId: "STRING_VALUE",
 * //       what: "STRING_VALUE",
 * //       incident: Number("long"),
 * //       previousVersion: "STRING_VALUE",
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param ListGapsCommandInput - {@link ListGapsCommandInput}
 * @returns {@link ListGapsCommandOutput}
 * @see {@link ListGapsCommandInput} for command's `input` shape.
 * @see {@link ListGapsCommandOutput} for command's `response` shape.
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
export declare class ListGapsCommand extends ListGapsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListGapsInput;
            output: ListGapsOutput;
        };
        sdk: {
            input: ListGapsCommandInput;
            output: ListGapsCommandOutput;
        };
    };
}
