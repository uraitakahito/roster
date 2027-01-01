import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListHistoryInput, ListHistoryOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListHistoryCommand}.
 */
export interface ListHistoryCommandInput extends ListHistoryInput {
}
/**
 * @public
 *
 * The output of {@link ListHistoryCommand}.
 */
export interface ListHistoryCommandOutput extends ListHistoryOutput, __MetadataBearer {
}
declare const ListHistoryCommand_base: {
    new (input: ListHistoryCommandInput): import("@smithy/core/client").CommandImpl<ListHistoryCommandInput, ListHistoryCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ListHistoryCommandInput): import("@smithy/core/client").CommandImpl<ListHistoryCommandInput, ListHistoryCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 過ぎた記録も含めて、割り当てと回を読む（消した割り当て・終わった回も出す）。
 *
 * - 割り当ては、始まりからいつまでの間が、`from` から `until` の間と重なる物（消した物は、`removed`・`removedHow` が付く）。
 * - 回は、始まりが `from` 以上・`until` より前の物。
 * - `from` から `until` は 24 時間まで（越えれば 400）。長い間を読む時は、分けて呼ぶ。
 * - 形は `ImportRecords` に入れる記録と同じ（host の file の記録と、行ごとに突き合わせるため）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ListHistoryCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ListHistoryCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // ListHistoryInput
 *   from: new Date("TIMESTAMP"), // required
 *   until: new Date("TIMESTAMP"), // required
 * };
 * const command = new ListHistoryCommand(input);
 * const response = await client.send(command);
 * // { // ListHistoryOutput
 * //   permits: [ // PermitRecords // required
 * //     { // PermitRecord
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       what: "STRING_VALUE", // required
 * //       from: new Date("TIMESTAMP"), // required
 * //       until: new Date("TIMESTAMP"), // required
 * //       light: true || false,
 * //       raw: true || false,
 * //       holdsPushes: true || false,
 * //       kinds: [ // Kinds
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       removed: new Date("TIMESTAMP"),
 * //       removedHow: "end" || "cancel",
 * //     },
 * //   ],
 * //   runs: [ // RunRecords // required
 * //     { // RunRecord
 * //       id: "STRING_VALUE", // required
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       role: "STRING_VALUE",
 * //       kind: "STRING_VALUE", // required
 * //       mode: "permit" || "short" || "raw" || "push", // required
 * //       at: new Date("TIMESTAMP"), // required
 * //       permitFrom: new Date("TIMESTAMP"),
 * //       light: true || false,
 * //       worktree: "STRING_VALUE", // required
 * //       realWorktree: "STRING_VALUE",
 * //       repo: "STRING_VALUE",
 * //       dir: "STRING_VALUE", // required
 * //       shape: "STRING_VALUE", // required
 * //       print: "STRING_VALUE",
 * //       target: "STRING_VALUE",
 * //       command: "STRING_VALUE", // required
 * //       load1: Number("double"),
 * //       pid: Number("long"),
 * //       pidStarted: "STRING_VALUE",
 * //       idle: true || false,
 * //       beat: new Date("TIMESTAMP"),
 * //       ended: new Date("TIMESTAMP"),
 * //       endedHow: "end" || "gone",
 * //       seconds: Number("double"),
 * //       status: Number("int"),
 * //       signal: "STRING_VALUE",
 * //       stopped: "STRING_VALUE",
 * //       stuck: true || false,
 * //       built: Number("double"),
 * //     },
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ListHistoryCommandInput - {@link ListHistoryCommandInput}
 * @returns {@link ListHistoryCommandOutput}
 * @see {@link ListHistoryCommandInput} for command's `input` shape.
 * @see {@link ListHistoryCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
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
export declare class ListHistoryCommand extends ListHistoryCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListHistoryInput;
            output: ListHistoryOutput;
        };
        sdk: {
            input: ListHistoryCommandInput;
            output: ListHistoryCommandOutput;
        };
    };
}
