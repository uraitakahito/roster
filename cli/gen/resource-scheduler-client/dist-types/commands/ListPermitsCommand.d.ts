import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListPermitsInput, ListPermitsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListPermitsCommand}.
 */
export interface ListPermitsCommandInput extends ListPermitsInput {
}
/**
 * @public
 *
 * The output of {@link ListPermitsCommand}.
 */
export interface ListPermitsCommandOutput extends ListPermitsOutput, __MetadataBearer {
}
declare const ListPermitsCommand_base: {
    new (input: ListPermitsCommandInput): import("@smithy/core/client").CommandImpl<ListPermitsCommandInput, ListPermitsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListPermitsCommandInput]): import("@smithy/core/client").CommandImpl<ListPermitsCommandInput, ListPermitsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 空けていない割り当て（消していなくて、いつまでが今より後の物と、いつまでを過ぎても流れている回が在って空けていない物）。始まりの順。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ListPermitsCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ListPermitsCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new ListPermitsCommand(input);
 * const response = await client.send(command);
 * // { // ListPermitsOutput
 * //   permits: [ // Permits // required
 * //     { // Permit
 * //       id: Number("long"), // required
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       what: "STRING_VALUE", // required
 * //       from: new Date("TIMESTAMP"), // required
 * //       until: new Date("TIMESTAMP"), // required
 * //       light: true || false, // required
 * //       pair: true || false, // required
 * //       raw: true || false, // required
 * //       holdsPushes: true || false, // required
 * //       kinds: [ // Kinds // required
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       heldUntil: new Date("TIMESTAMP"),
 * //     },
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ListPermitsCommandInput - {@link ListPermitsCommandInput}
 * @returns {@link ListPermitsCommandOutput}
 * @see {@link ListPermitsCommandInput} for command's `input` shape.
 * @see {@link ListPermitsCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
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
 *  混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
 * 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
 *
 * @throws {@link ResourceSchedulerServiceException}
 * <p>Base exception class for all service exceptions from ResourceScheduler service.</p>
 *
 *
 * @public
 */
export declare class ListPermitsCommand extends ListPermitsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: ListPermitsOutput;
        };
        sdk: {
            input: ListPermitsCommandInput;
            output: ListPermitsCommandOutput;
        };
    };
}
