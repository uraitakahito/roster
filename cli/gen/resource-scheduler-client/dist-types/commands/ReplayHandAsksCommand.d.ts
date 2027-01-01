import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ReplayHandAsksInput, ReplayHandAsksOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ReplayHandAsksCommand}.
 */
export interface ReplayHandAsksCommandInput extends ReplayHandAsksInput {
}
/**
 * @public
 *
 * The output of {@link ReplayHandAsksCommand}.
 */
export interface ReplayHandAsksCommandOutput extends ReplayHandAsksOutput, __MetadataBearer {
}
declare const ReplayHandAsksCommand_base: {
    new (input: ReplayHandAsksCommandInput): import("@smithy/core/client").CommandImpl<ReplayHandAsksCommandInput, ReplayHandAsksCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ReplayHandAsksCommandInput): import("@smithy/core/client").CommandImpl<ReplayHandAsksCommandInput, ReplayHandAsksCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 入れてある手の道の頼みに、自動の判じ（範囲の門と、割り当ての重なり）を流し直して、自動なら何と答えたかを出す。何も書かない。
 *
 * - 頼んだ時刻が `from` 以上・`until` より前の頼みを、頼んだ順に出す（24 時間まで。越えれば 400）。
 * - 頼みの形（軽い割り当てか・種・回数）は、結んだ答えが置いた割り当ての形を使う。割り当てを置いた答えが無い頼みは、
 *   軽い割り当てで流せる形と確かめられないので、範囲の外（`notLight`）にする。
 * - 判じに使う物: 頼んだ時の load（記録の `load1`。無ければ `metrics` で待たせる）・今の範囲・渡された線の値・
 *   頼んだ時に空けていなかった割り当て（置いた時刻が頼んだ時刻より前で、その時に消していない・いつまでが過ぎていない物。
 *   置いた時刻は、Key と始まりの合う手の道の答えの時刻。答えが入っていない割り当ては、DB に書いた時刻）。
 * - 記録から決まらない物は、次のように置く（結果を読む時に差し引く）: 自動は効いている・見回りは新しい・列の前には誰も居ない・
 *   いつまでの後に空けない時刻は見ない。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ReplayHandAsksCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ReplayHandAsksCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // ReplayHandAsksInput
 *   from: new Date("TIMESTAMP"), // required
 *   until: new Date("TIMESTAMP"), // required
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
 * };
 * const command = new ReplayHandAsksCommand(input);
 * const response = await client.send(command);
 * // { // ReplayHandAsksOutput
 * //   items: [ // HandReplays // required
 * //     { // HandReplay
 * //       ask: { // HandAsk
 * //         id: "STRING_VALUE", // required
 * //         at: new Date("TIMESTAMP"), // required
 * //         key: "STRING_VALUE", // required
 * //         project: "STRING_VALUE", // required
 * //         what: "STRING_VALUE", // required
 * //         minutes: Number("int"), // required
 * //         load1: Number("double"),
 * //       },
 * //       answer: { // HandAnswer
 * //         at: new Date("TIMESTAMP"), // required
 * //         key: "STRING_VALUE", // required
 * //         project: "STRING_VALUE", // required
 * //         how: "permit" || "ahead" || "hold" || "busy" || "load", // required
 * //         ask: "STRING_VALUE",
 * //         what: "STRING_VALUE", // required
 * //         load1: Number("double"),
 * //         minutes: Number("int"),
 * //         permitFrom: new Date("TIMESTAMP"),
 * //         permitUntil: new Date("TIMESTAMP"),
 * //         light: true || false,
 * //         raw: true || false,
 * //         holdsPushes: true || false,
 * //         kinds: [ // Kinds
 * //           "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //         ],
 * //         runs: Number("int"),
 * //         per30: Number("int"),
 * //         retry: new Date("TIMESTAMP"),
 * //         holding: Number("int"),
 * //       },
 * //       outcome: "placed" || "waiting" || "keeper" || "closed", // required
 * //       hold: "outside" || "autoOff" || "patrolStale" || "notHead" || "metrics" || "load" || "busy" || "pairLoad",
 * //       outside: [ // OutsideReasons
 * //         "notLight" || "kind" || "minutes" || "runs" || "per30",
 * //       ],
 * //       from: new Date("TIMESTAMP"),
 * //       until: new Date("TIMESTAMP"),
 * //       holding: Number("int"), // required
 * //     },
 * //   ],
 * //   scope: { // Scope
 * //     kinds: [ // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     maxMinutes: Number("int"), // required
 * //     maxRuns: Number("int"), // required
 * //     maxPer30: Number("int"), // required
 * //     loadBelow: Number("int"), // required
 * //     pollSeconds: Number("int"), // required
 * //     keeperWaitMinutes: Number("int"), // required
 * //   },
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ReplayHandAsksCommandInput - {@link ReplayHandAsksCommandInput}
 * @returns {@link ReplayHandAsksCommandOutput}
 * @see {@link ReplayHandAsksCommandInput} for command's `input` shape.
 * @see {@link ReplayHandAsksCommandOutput} for command's `response` shape.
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
export declare class ReplayHandAsksCommand extends ReplayHandAsksCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ReplayHandAsksInput;
            output: ReplayHandAsksOutput;
        };
        sdk: {
            input: ReplayHandAsksCommandInput;
            output: ReplayHandAsksCommandOutput;
        };
    };
}
