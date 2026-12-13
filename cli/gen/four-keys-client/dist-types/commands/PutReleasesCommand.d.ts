import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutReleasesInput, PutReleasesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutReleasesCommand}.
 */
export interface PutReleasesCommandInput extends PutReleasesInput {
}
/**
 * @public
 *
 * The output of {@link PutReleasesCommand}.
 */
export interface PutReleasesCommandOutput extends PutReleasesOutput, __MetadataBearer {
}
declare const PutReleasesCommand_base: {
    new (input: PutReleasesCommandInput): import("@smithy/core/client").CommandImpl<PutReleasesCommandInput, PutReleasesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutReleasesCommandInput): import("@smithy/core/client").CommandImpl<PutReleasesCommandInput, PutReleasesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * release を足す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutReleasesCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutReleasesCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutReleasesInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   releases: [ // ReleaseList // required
 *     { // Release
 *       tag: "STRING_VALUE", // required
 *       sha: "STRING_VALUE", // required
 *       publishedAt: new Date("TIMESTAMP"), // required
 *     },
 *   ],
 * };
 * const command = new PutReleasesCommand(input);
 * const response = await client.send(command);
 * // { // PutReleasesOutput
 * //   added: Number("int"), // required
 * //   known: Number("int"), // required
 * // };
 *
 * ```
 *
 * @param PutReleasesCommandInput - {@link PutReleasesCommandInput}
 * @returns {@link PutReleasesCommandOutput}
 * @see {@link PutReleasesCommandInput} for command's `input` shape.
 * @see {@link PutReleasesCommandOutput} for command's `response` shape.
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
export declare class PutReleasesCommand extends PutReleasesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutReleasesInput;
            output: PutReleasesOutput;
        };
        sdk: {
            input: PutReleasesCommandInput;
            output: PutReleasesCommandOutput;
        };
    };
}
