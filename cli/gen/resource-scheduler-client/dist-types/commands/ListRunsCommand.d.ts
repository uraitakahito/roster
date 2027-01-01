import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListRunsInput, ListRunsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListRunsCommand}.
 */
export interface ListRunsCommandInput extends ListRunsInput {
}
/**
 * @public
 *
 * The output of {@link ListRunsCommand}.
 */
export interface ListRunsCommandOutput extends ListRunsOutput, __MetadataBearer {
}
declare const ListRunsCommand_base: {
    new (input: ListRunsCommandInput): import("@smithy/core/client").CommandImpl<ListRunsCommandInput, ListRunsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListRunsCommandInput]): import("@smithy/core/client").CommandImpl<ListRunsCommandInput, ListRunsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 流れている回（終わりの無い回と、止めきれなかった process が残る回）。始めた順。
 *
 * 終わりの知らせの無い回は、始まりから `runningMaxMinutes`（覚えた線の値）を過ぎたら、流れていると読まない。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ListRunsCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ListRunsCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new ListRunsCommand(input);
 * const response = await client.send(command);
 * // { // ListRunsOutput
 * //   runs: [ // Runs // required
 * //     { // Run
 * //       id: "STRING_VALUE", // required
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       role: "STRING_VALUE",
 * //       kind: "STRING_VALUE", // required
 * //       mode: "permit" || "short" || "raw" || "push", // required
 * //       at: new Date("TIMESTAMP"), // required
 * //       permit: Number("long"),
 * //       permitFrom: new Date("TIMESTAMP"),
 * //       light: true || false, // required
 * //       shaped: true || false, // required
 * //       cap: Number("int"),
 * //       loadMax: Number("double"),
 * //       worktree: "STRING_VALUE", // required
 * //       realWorktree: "STRING_VALUE", // required
 * //       repo: "STRING_VALUE",
 * //       dir: "STRING_VALUE", // required
 * //       shape: "STRING_VALUE", // required
 * //       print: "STRING_VALUE", // required
 * //       target: "STRING_VALUE",
 * //       command: "STRING_VALUE", // required
 * //       load1: Number("double"), // required
 * //       pid: Number("long"),
 * //       pidStarted: "STRING_VALUE",
 * //       idle: true || false, // required
 * //       beat: new Date("TIMESTAMP"),
 * //       unknown: new Date("TIMESTAMP"),
 * //       ended: new Date("TIMESTAMP"),
 * //       endedHow: "end" || "gone",
 * //       seconds: Number("double"),
 * //       status: Number("int"),
 * //       signal: "STRING_VALUE",
 * //       stopped: "STRING_VALUE",
 * //       stuck: true || false, // required
 * //       built: Number("double"),
 * //     },
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ListRunsCommandInput - {@link ListRunsCommandInput}
 * @returns {@link ListRunsCommandOutput}
 * @see {@link ListRunsCommandInput} for command's `input` shape.
 * @see {@link ListRunsCommandOutput} for command's `response` shape.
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
export declare class ListRunsCommand extends ListRunsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: ListRunsOutput;
        };
        sdk: {
            input: ListRunsCommandInput;
            output: ListRunsCommandOutput;
        };
    };
}
