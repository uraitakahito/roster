import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutDeploymentCommitsInput, PutDeploymentCommitsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutDeploymentCommitsCommand}.
 */
export interface PutDeploymentCommitsCommandInput extends PutDeploymentCommitsInput {
}
/**
 * @public
 *
 * The output of {@link PutDeploymentCommitsCommand}.
 */
export interface PutDeploymentCommitsCommandOutput extends PutDeploymentCommitsOutput, __MetadataBearer {
}
declare const PutDeploymentCommitsCommand_base: {
    new (input: PutDeploymentCommitsCommandInput): import("@smithy/core/client").CommandImpl<PutDeploymentCommitsCommandInput, PutDeploymentCommitsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutDeploymentCommitsCommandInput): import("@smithy/core/client").CommandImpl<PutDeploymentCommitsCommandInput, PutDeploymentCommitsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * デプロイに入った commit（前に動いたデプロイとの間。手元の git の履歴から）を足す。デプロイと commit で 1 件。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutDeploymentCommitsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutDeploymentCommitsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutDeploymentCommitsInput
 *   id: "STRING_VALUE", // required
 *   shas: [ // ShaList // required
 *     "STRING_VALUE",
 *   ],
 * };
 * const command = new PutDeploymentCommitsCommand(input);
 * const response = await client.send(command);
 * // { // PutDeploymentCommitsOutput
 * //   added: Number("int"), // required
 * //   known: Number("int"), // required
 * // };
 *
 * ```
 *
 * @param PutDeploymentCommitsCommandInput - {@link PutDeploymentCommitsCommandInput}
 * @returns {@link PutDeploymentCommitsCommandOutput}
 * @see {@link PutDeploymentCommitsCommandInput} for command's `input` shape.
 * @see {@link PutDeploymentCommitsCommandOutput} for command's `response` shape.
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
export declare class PutDeploymentCommitsCommand extends PutDeploymentCommitsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutDeploymentCommitsInput;
            output: PutDeploymentCommitsOutput;
        };
        sdk: {
            input: PutDeploymentCommitsCommandInput;
            output: PutDeploymentCommitsCommandOutput;
        };
    };
}
