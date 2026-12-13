import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutSyncRunInput, PutSyncRunOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutSyncRunCommand}.
 */
export interface PutSyncRunCommandInput extends PutSyncRunInput {
}
/**
 * @public
 *
 * The output of {@link PutSyncRunCommand}.
 */
export interface PutSyncRunCommandOutput extends PutSyncRunOutput, __MetadataBearer {
}
declare const PutSyncRunCommand_base: {
    new (input: PutSyncRunCommandInput): import("@smithy/core/client").CommandImpl<PutSyncRunCommandInput, PutSyncRunCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutSyncRunCommandInput): import("@smithy/core/client").CommandImpl<PutSyncRunCommandInput, PutSyncRunCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 取り込みの 1 回を記す。次の回は、種類ごとの最後の印（cursor）から取る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutSyncRunCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutSyncRunCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutSyncRunInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   kind: "STRING_VALUE", // required
 *   cursor: "STRING_VALUE",
 *   startedAt: new Date("TIMESTAMP"), // required
 *   finishedAt: new Date("TIMESTAMP"), // required
 *   summary: "STRING_VALUE", // required
 * };
 * const command = new PutSyncRunCommand(input);
 * const response = await client.send(command);
 * // {};
 *
 * ```
 *
 * @param PutSyncRunCommandInput - {@link PutSyncRunCommandInput}
 * @returns {@link PutSyncRunCommandOutput}
 * @see {@link PutSyncRunCommandInput} for command's `input` shape.
 * @see {@link PutSyncRunCommandOutput} for command's `response` shape.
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
export declare class PutSyncRunCommand extends PutSyncRunCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutSyncRunInput;
            output: {};
        };
        sdk: {
            input: PutSyncRunCommandInput;
            output: PutSyncRunCommandOutput;
        };
    };
}
