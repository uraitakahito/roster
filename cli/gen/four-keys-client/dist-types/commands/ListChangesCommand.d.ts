import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListChangesInput, ListChangesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListChangesCommand}.
 */
export interface ListChangesCommandInput extends ListChangesInput {
}
/**
 * @public
 *
 * The output of {@link ListChangesCommand}.
 */
export interface ListChangesCommandOutput extends ListChangesOutput, __MetadataBearer {
}
declare const ListChangesCommand_base: {
    new (input: ListChangesCommandInput): import("@smithy/core/client").CommandImpl<ListChangesCommandInput, ListChangesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListChangesCommandInput]): import("@smithy/core/client").CommandImpl<ListChangesCommandInput, ListChangesCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * merge した変更を、merge した順に並べる（窓は merge の時で、`from` を含み `to` を含まない）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, ListChangesCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, ListChangesCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // ListChangesInput
 *   repo: "STRING_VALUE",
 *   from: new Date("TIMESTAMP"),
 *   to: new Date("TIMESTAMP"),
 * };
 * const command = new ListChangesCommand(input);
 * const response = await client.send(command);
 * // { // ListChangesOutput
 * //   changes: [ // ChangeLeadList // required
 * //     { // ChangeLead
 * //       repo: "STRING_VALUE", // required
 * //       number: Number("long"), // required
 * //       title: "STRING_VALUE", // required
 * //       author: "STRING_VALUE", // required
 * //       isBot: true || false, // required
 * //       issueKey: "STRING_VALUE",
 * //       firstCommitAt: new Date("TIMESTAMP"),
 * //       createdAt: new Date("TIMESTAMP"), // required
 * //       mergedAt: new Date("TIMESTAMP"), // required
 * //       mergeSha: "STRING_VALUE", // required
 * //       deploymentId: "STRING_VALUE",
 * //       deployedAt: new Date("TIMESTAMP"),
 * //       leadTimeHours: Number("double"),
 * //       codingHours: Number("double"),
 * //       pickupHours: Number("double"),
 * //       reviewHours: Number("double"),
 * //       deployHours: Number("double"),
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param ListChangesCommandInput - {@link ListChangesCommandInput}
 * @returns {@link ListChangesCommandOutput}
 * @see {@link ListChangesCommandInput} for command's `input` shape.
 * @see {@link ListChangesCommandOutput} for command's `response` shape.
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
export declare class ListChangesCommand extends ListChangesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListChangesInput;
            output: ListChangesOutput;
        };
        sdk: {
            input: ListChangesCommandInput;
            output: ListChangesCommandOutput;
        };
    };
}
