import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutLinesInput, PutLinesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutLinesCommand}.
 */
export interface PutLinesCommandInput extends PutLinesInput {
}
/**
 * @public
 *
 * The output of {@link PutLinesCommand}.
 */
export interface PutLinesCommandOutput extends PutLinesOutput, __MetadataBearer {
}
declare const PutLinesCommand_base: {
    new (input: PutLinesCommandInput): import("@smithy/core/client").CommandImpl<PutLinesCommandInput, PutLinesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutLinesCommandInput): import("@smithy/core/client").CommandImpl<PutLinesCommandInput, PutLinesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 覚えている線の値の組を替える（DevOps が、値を替えたバージョンを入れた時に呼ぶ）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, PutLinesCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, PutLinesCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // PutLinesInput
 *   lines: { // Lines
 *     maxMinutes: Number("int"), // required
 *     maxAheadHours: Number("int"), // required
 *     loadLimit: Number("int"), // required
 *     shortSeconds: Number("int"), // required
 *     shortWindowMinutes: Number("int"), // required
 *     shortCount: Number("int"), // required
 *     shortLoad: Number("int"), // required
 *     handLimit: Number("int"), // required
 *     runningMaxMinutes: Number("int"), // required
 *     lightMax: Number("int"), // required
 *     lightLoad: Number("int"), // required
 *     lightStopLoad: Number("int"), // required
 *     lightRunSeconds: Number("int"), // required
 *     maxRuns: Number("int"), // required
 *     per30Minutes: Number("int"), // required
 *     blenderRunSeconds: Number("int"), // required
 *     pairRunMinutes: Number("int"),
 *   },
 *   by: "STRING_VALUE", // required
 * };
 * const command = new PutLinesCommand(input);
 * const response = await client.send(command);
 * // { // PutLinesOutput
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
 * @param PutLinesCommandInput - {@link PutLinesCommandInput}
 * @returns {@link PutLinesCommandOutput}
 * @see {@link PutLinesCommandInput} for command's `input` shape.
 * @see {@link PutLinesCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link ManualMode} (client fault)
 *  「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
 * 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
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
export declare class PutLinesCommand extends PutLinesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutLinesInput;
            output: PutLinesOutput;
        };
        sdk: {
            input: PutLinesCommandInput;
            output: PutLinesCommandOutput;
        };
    };
}
