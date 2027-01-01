import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetLinesInput, GetLinesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetLinesCommand}.
 */
export interface GetLinesCommandInput extends GetLinesInput {
}
/**
 * @public
 *
 * The output of {@link GetLinesCommand}.
 */
export interface GetLinesCommandOutput extends GetLinesOutput, __MetadataBearer {
}
declare const GetLinesCommand_base: {
    new (input: GetLinesCommandInput): import("@smithy/core/client").CommandImpl<GetLinesCommandInput, GetLinesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetLinesCommandInput]): import("@smithy/core/client").CommandImpl<GetLinesCommandInput, GetLinesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 覚えている線の値の組を読む。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, GetLinesCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, GetLinesCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new GetLinesCommand(input);
 * const response = await client.send(command);
 * // { // GetLinesOutput
 * //   lines: { // Lines
 * //     maxMinutes: Number("int"), // required
 * //     maxAheadHours: Number("int"), // required
 * //     loadLimit: Number("int"), // required
 * //     shortSeconds: Number("int"), // required
 * //     shortWindowMinutes: Number("int"), // required
 * //     shortCount: Number("int"), // required
 * //     shortLoad: Number("int"), // required
 * //     handLimit: Number("int"), // required
 * //     runningMaxMinutes: Number("int"), // required
 * //     lightMax: Number("int"), // required
 * //     lightLoad: Number("int"), // required
 * //     lightStopLoad: Number("int"), // required
 * //     lightRunSeconds: Number("int"), // required
 * //     maxRuns: Number("int"), // required
 * //     per30Minutes: Number("int"), // required
 * //     blenderRunSeconds: Number("int"), // required
 * //     pairRunMinutes: Number("int"),
 * //   },
 * // };
 *
 * ```
 *
 * @param GetLinesCommandInput - {@link GetLinesCommandInput}
 * @returns {@link GetLinesCommandOutput}
 * @see {@link GetLinesCommandInput} for command's `input` shape.
 * @see {@link GetLinesCommandOutput} for command's `response` shape.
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
export declare class GetLinesCommand extends GetLinesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetLinesOutput;
        };
        sdk: {
            input: GetLinesCommandInput;
            output: GetLinesCommandOutput;
        };
    };
}
