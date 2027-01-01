import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListNoticesInput, ListNoticesOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListNoticesCommand}.
 */
export interface ListNoticesCommandInput extends ListNoticesInput {
}
/**
 * @public
 *
 * The output of {@link ListNoticesCommand}.
 */
export interface ListNoticesCommandOutput extends ListNoticesOutput, __MetadataBearer {
}
declare const ListNoticesCommand_base: {
    new (input: ListNoticesCommandInput): import("@smithy/core/client").CommandImpl<ListNoticesCommandInput, ListNoticesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [ListNoticesCommandInput]): import("@smithy/core/client").CommandImpl<ListNoticesCommandInput, ListNoticesCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * まだ受け取っていない知らせ。古い順。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ListNoticesCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ListNoticesCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new ListNoticesCommand(input);
 * const response = await client.send(command);
 * // { // ListNoticesOutput
 * //   notices: [ // Notices // required
 * //     { // Notice
 * //       id: Number("long"), // required
 * //       kind: "runOverCap" || "askExpired" || "runUnknown", // required
 * //       at: new Date("TIMESTAMP"), // required
 * //       key: "STRING_VALUE",
 * //       run: { // Run
 * //         id: "STRING_VALUE", // required
 * //         key: "STRING_VALUE", // required
 * //         project: "STRING_VALUE", // required
 * //         role: "STRING_VALUE",
 * //         kind: "STRING_VALUE", // required
 * //         mode: "permit" || "short" || "raw" || "push", // required
 * //         at: new Date("TIMESTAMP"), // required
 * //         permit: Number("long"),
 * //         permitFrom: new Date("TIMESTAMP"),
 * //         light: true || false, // required
 * //         shaped: true || false, // required
 * //         cap: Number("int"),
 * //         loadMax: Number("double"),
 * //         worktree: "STRING_VALUE", // required
 * //         realWorktree: "STRING_VALUE", // required
 * //         repo: "STRING_VALUE",
 * //         dir: "STRING_VALUE", // required
 * //         shape: "STRING_VALUE", // required
 * //         print: "STRING_VALUE", // required
 * //         target: "STRING_VALUE",
 * //         command: "STRING_VALUE", // required
 * //         load1: Number("double"), // required
 * //         pid: Number("long"),
 * //         pidStarted: "STRING_VALUE",
 * //         idle: true || false, // required
 * //         beat: new Date("TIMESTAMP"),
 * //         unknown: new Date("TIMESTAMP"),
 * //         ended: new Date("TIMESTAMP"),
 * //         endedHow: "end" || "gone",
 * //         seconds: Number("double"),
 * //         status: Number("int"),
 * //         signal: "STRING_VALUE",
 * //         stopped: "STRING_VALUE",
 * //         stuck: true || false, // required
 * //         built: Number("double"),
 * //       },
 * //       permit: { // Permit
 * //         id: Number("long"), // required
 * //         key: "STRING_VALUE", // required
 * //         project: "STRING_VALUE", // required
 * //         what: "STRING_VALUE", // required
 * //         from: new Date("TIMESTAMP"), // required
 * //         until: new Date("TIMESTAMP"), // required
 * //         light: true || false, // required
 * //         pair: true || false, // required
 * //         raw: true || false, // required
 * //         holdsPushes: true || false, // required
 * //         kinds: [ // Kinds // required
 * //           "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //         ],
 * //         runs: Number("int"),
 * //         per30: Number("int"),
 * //         heldUntil: new Date("TIMESTAMP"),
 * //       },
 * //       ask: { // Ask
 * //         id: "STRING_VALUE", // required
 * //         key: "STRING_VALUE", // required
 * //         project: "STRING_VALUE", // required
 * //         what: "STRING_VALUE", // required
 * //         minutes: Number("int"), // required
 * //         light: true || false, // required
 * //         kinds: [ // required
 * //           "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //         ],
 * //         runs: Number("int"),
 * //         per30: Number("int"),
 * //         state: "waiting" || "placed" || "withdrawn" || "expired", // required
 * //         keeper: true || false, // required
 * //         hold: "outside" || "autoOff" || "patrolStale" || "notHead" || "metrics" || "load" || "busy" || "pairLoad",
 * //         outside: [ // OutsideReasons // required
 * //           "notLight" || "kind" || "minutes" || "runs" || "per30",
 * //         ],
 * //         load1: Number("double"),
 * //         judgedAt: new Date("TIMESTAMP"),
 * //         askedAt: new Date("TIMESTAMP"), // required
 * //         seenAt: new Date("TIMESTAMP"), // required
 * //         permitId: Number("long"),
 * //         auto: true || false, // required
 * //       },
 * //     },
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ListNoticesCommandInput - {@link ListNoticesCommandInput}
 * @returns {@link ListNoticesCommandOutput}
 * @see {@link ListNoticesCommandInput} for command's `input` shape.
 * @see {@link ListNoticesCommandOutput} for command's `response` shape.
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
export declare class ListNoticesCommand extends ListNoticesCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: ListNoticesOutput;
        };
        sdk: {
            input: ListNoticesCommandInput;
            output: ListNoticesCommandOutput;
        };
    };
}
