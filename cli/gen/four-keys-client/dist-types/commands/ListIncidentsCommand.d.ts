import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListIncidentsInput, ListIncidentsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListIncidentsCommand}.
 */
export interface ListIncidentsCommandInput extends ListIncidentsInput {
}
/**
 * @public
 *
 * The output of {@link ListIncidentsCommand}.
 */
export interface ListIncidentsCommandOutput extends ListIncidentsOutput, __MetadataBearer {
}
declare const ListIncidentsCommand_base: {
    new (input: ListIncidentsCommandInput): import("@smithy/core/client").CommandImpl<ListIncidentsCommandInput, ListIncidentsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListIncidentsCommandInput]): import("@smithy/core/client").CommandImpl<ListIncidentsCommandInput, ListIncidentsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * @public
 *
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, ListIncidentsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, ListIncidentsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // ListIncidentsInput
 *   repo: "STRING_VALUE",
 *   open: true || false,
 * };
 * const command = new ListIncidentsCommand(input);
 * const response = await client.send(command);
 * // { // ListIncidentsOutput
 * //   incidents: [ // IncidentList // required
 * //     { // Incident
 * //       number: Number("long"), // required
 * //       repo: "STRING_VALUE", // required
 * //       title: "STRING_VALUE", // required
 * //       startedAt: new Date("TIMESTAMP"), // required
 * //       version: "STRING_VALUE",
 * //       causedBy: { // Deployment
 * //         id: "STRING_VALUE", // required
 * //         repo: "STRING_VALUE", // required
 * //         version: "STRING_VALUE",
 * //         imageRef: "STRING_VALUE",
 * //         digest: "STRING_VALUE",
 * //         sha: "STRING_VALUE",
 * //         startedAt: new Date("TIMESTAMP"), // required
 * //         source: "STRING_VALUE", // required
 * //         receivedAt: new Date("TIMESTAMP"), // required
 * //       },
 * //       closedAt: new Date("TIMESTAMP"),
 * //       fixedVersion: "STRING_VALUE",
 * //       endedAt: new Date("TIMESTAMP"),
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param ListIncidentsCommandInput - {@link ListIncidentsCommandInput}
 * @returns {@link ListIncidentsCommandOutput}
 * @see {@link ListIncidentsCommandInput} for command's `input` shape.
 * @see {@link ListIncidentsCommandOutput} for command's `response` shape.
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
export declare class ListIncidentsCommand extends ListIncidentsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListIncidentsInput;
            output: ListIncidentsOutput;
        };
        sdk: {
            input: ListIncidentsCommandInput;
            output: ListIncidentsCommandOutput;
        };
    };
}
