import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetHealthInput, GetHealthOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetHealthCommand}.
 */
export interface GetHealthCommandInput extends GetHealthInput {
}
/**
 * @public
 *
 * The output of {@link GetHealthCommand}.
 */
export interface GetHealthCommandOutput extends GetHealthOutput, __MetadataBearer {
}
declare const GetHealthCommand_base: {
    new (input: GetHealthCommandInput): import("@smithy/core/client").CommandImpl<GetHealthCommandInput, GetHealthCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetHealthCommandInput]): import("@smithy/core/client").CommandImpl<GetHealthCommandInput, GetHealthCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 動いているかと、resource-scheduler の今の時刻。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, GetHealthCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, GetHealthCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new GetHealthCommand(input);
 * const response = await client.send(command);
 * // { // GetHealthOutput
 * //   status: "STRING_VALUE", // required
 * //   version: "STRING_VALUE", // required
 * //   patrolled: new Date("TIMESTAMP"),
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param GetHealthCommandInput - {@link GetHealthCommandInput}
 * @returns {@link GetHealthCommandOutput}
 * @see {@link GetHealthCommandInput} for command's `input` shape.
 * @see {@link GetHealthCommandOutput} for command's `response` shape.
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
export declare class GetHealthCommand extends GetHealthCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetHealthOutput;
        };
        sdk: {
            input: GetHealthCommandInput;
            output: GetHealthCommandOutput;
        };
    };
}
