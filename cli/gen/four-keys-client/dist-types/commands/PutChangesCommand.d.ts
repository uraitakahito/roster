import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutChangesInput, PutChangesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutChangesCommand}.
 */
export interface PutChangesCommandInput extends PutChangesInput {
}
/**
 * @public
 *
 * The output of {@link PutChangesCommand}.
 */
export interface PutChangesCommandOutput extends PutChangesOutput, __MetadataBearer {
}
declare const PutChangesCommand_base: {
    new (input: PutChangesCommandInput): import("@smithy/core/client").CommandImpl<PutChangesCommandInput, PutChangesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutChangesCommandInput): import("@smithy/core/client").CommandImpl<PutChangesCommandInput, PutChangesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * merge した変更を足す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutChangesCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutChangesCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutChangesInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   changes: [ // ChangeList // required
 *     { // Change
 *       number: Number("long"), // required
 *       title: "STRING_VALUE", // required
 *       author: "STRING_VALUE", // required
 *       isBot: true || false, // required
 *       headRef: "STRING_VALUE", // required
 *       firstCommitAt: new Date("TIMESTAMP"),
 *       createdAt: new Date("TIMESTAMP"), // required
 *       firstReviewAt: new Date("TIMESTAMP"),
 *       mergedAt: new Date("TIMESTAMP"), // required
 *       mergeSha: "STRING_VALUE", // required
 *     },
 *   ],
 * };
 * const command = new PutChangesCommand(input);
 * const response = await client.send(command);
 * // { // PutChangesOutput
 * //   added: Number("int"), // required
 * //   known: Number("int"), // required
 * // };
 *
 * ```
 *
 * @param PutChangesCommandInput - {@link PutChangesCommandInput}
 * @returns {@link PutChangesCommandOutput}
 * @see {@link PutChangesCommandInput} for command's `input` shape.
 * @see {@link PutChangesCommandOutput} for command's `response` shape.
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
export declare class PutChangesCommand extends PutChangesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutChangesInput;
            output: PutChangesOutput;
        };
        sdk: {
            input: PutChangesCommandInput;
            output: PutChangesCommandOutput;
        };
    };
}
