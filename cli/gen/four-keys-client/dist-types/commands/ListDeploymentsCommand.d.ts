import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListDeploymentsInput, ListDeploymentsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListDeploymentsCommand}.
 */
export interface ListDeploymentsCommandInput extends ListDeploymentsInput {
}
/**
 * @public
 *
 * The output of {@link ListDeploymentsCommand}.
 */
export interface ListDeploymentsCommandOutput extends ListDeploymentsOutput, __MetadataBearer {
}
declare const ListDeploymentsCommand_base: {
    new (input: ListDeploymentsCommandInput): import("@smithy/core/client").CommandImpl<ListDeploymentsCommandInput, ListDeploymentsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListDeploymentsCommandInput]): import("@smithy/core/client").CommandImpl<ListDeploymentsCommandInput, ListDeploymentsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * @public
 *
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, ListDeploymentsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, ListDeploymentsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // ListDeploymentsInput
 *   repo: "STRING_VALUE",
 *   from: new Date("TIMESTAMP"),
 *   to: new Date("TIMESTAMP"),
 *   maxResults: Number("int"),
 *   nextToken: "STRING_VALUE",
 * };
 * const command = new ListDeploymentsCommand(input);
 * const response = await client.send(command);
 * // { // ListDeploymentsOutput
 * //   deployments: [ // DeploymentList // required
 * //     { // Deployment
 * //       id: "STRING_VALUE", // required
 * //       repo: "STRING_VALUE", // required
 * //       version: "STRING_VALUE",
 * //       imageRef: "STRING_VALUE",
 * //       digest: "STRING_VALUE",
 * //       sha: "STRING_VALUE",
 * //       startedAt: new Date("TIMESTAMP"), // required
 * //       source: "STRING_VALUE", // required
 * //       receivedAt: new Date("TIMESTAMP"), // required
 * //     },
 * //   ],
 * //   nextToken: "STRING_VALUE",
 * // };
 *
 * ```
 *
 * @param ListDeploymentsCommandInput - {@link ListDeploymentsCommandInput}
 * @returns {@link ListDeploymentsCommandOutput}
 * @see {@link ListDeploymentsCommandInput} for command's `input` shape.
 * @see {@link ListDeploymentsCommandOutput} for command's `response` shape.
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
 */
export declare class ListDeploymentsCommand extends ListDeploymentsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListDeploymentsInput;
            output: ListDeploymentsOutput;
        };
        sdk: {
            input: ListDeploymentsCommandInput;
            output: ListDeploymentsCommandOutput;
        };
    };
}
