import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetManualInput, GetManualOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetManualCommand}.
 */
export interface GetManualCommandInput extends GetManualInput {
}
/**
 * @public
 *
 * The output of {@link GetManualCommand}.
 */
export interface GetManualCommandOutput extends GetManualOutput, __MetadataBearer {
}
declare const GetManualCommand_base: {
    new (input: GetManualCommandInput): import("@smithy/core/client").CommandImpl<GetManualCommandInput, GetManualCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetManualCommandInput]): import("@smithy/core/client").CommandImpl<GetManualCommandInput, GetManualCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 「手の道の間」か。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, GetManualCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, GetManualCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new GetManualCommand(input);
 * const response = await client.send(command);
 * // { // GetManualOutput
 * //   manual: true || false, // required
 * // };
 *
 * ```
 *
 * @param GetManualCommandInput - {@link GetManualCommandInput}
 * @returns {@link GetManualCommandOutput}
 * @see {@link GetManualCommandInput} for command's `input` shape.
 * @see {@link GetManualCommandOutput} for command's `response` shape.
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
export declare class GetManualCommand extends GetManualCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetManualOutput;
        };
        sdk: {
            input: GetManualCommandInput;
            output: GetManualCommandOutput;
        };
    };
}
