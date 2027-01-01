import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { BeginRunInput, BeginRunOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link BeginRunCommand}.
 */
export interface BeginRunCommandInput extends BeginRunInput {
}
/**
 * @public
 *
 * The output of {@link BeginRunCommand}.
 */
export interface BeginRunCommandOutput extends BeginRunOutput, __MetadataBearer {
}
declare const BeginRunCommand_base: {
    new (input: BeginRunCommandInput): import("@smithy/core/client").CommandImpl<BeginRunCommandInput, BeginRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: BeginRunCommandInput): import("@smithy/core/client").CommandImpl<BeginRunCommandInput, BeginRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 回を始めてよいかを判じ、よければ始まりを記す。判じと書き込みを、1 つの transaction でする。
 *
 * - 判じの順は、自分の割り当て・軽い割り当ての形と相手・割り当ての回数・ほかの同じ種の本数・30 分の回数・load。
 *   割り当てが無ければ、短い物の線（30 分の回数・前の回の長さ・load）で判じる。
 * - host でしか分からない事（load・ps の本数・作り物が無い初回か・軽い割り当ての形）は、呼ぶ側が読んで渡す。
 * - 同じ `id` を送り直すと、前に記した回をそのまま返す（`replayed`）。2 度は数えない。線の値の組も照らさない。
 * - どの結果も 200 で返す。始めてよいかは `outcome` で見る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, BeginRunCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, BeginRunCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // BeginRunInput
 *   id: "STRING_VALUE", // required
 *   key: "STRING_VALUE", // required
 *   project: "STRING_VALUE", // required
 *   role: "STRING_VALUE",
 *   kind: "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot", // required
 *   command: "STRING_VALUE", // required
 *   worktree: "STRING_VALUE", // required
 *   realWorktree: "STRING_VALUE",
 *   repo: "STRING_VALUE",
 *   dir: "STRING_VALUE", // required
 *   shape: "STRING_VALUE", // required
 *   print: "STRING_VALUE", // required
 *   load1: Number("double"), // required
 *   fresh: true || false,
 *   carry: true || false,
 *   lightProblem: "STRING_VALUE",
 *   lightRead: true || false,
 *   target: "STRING_VALUE",
 *   render: true || false,
 *   processes: [ // HostProcesses
 *     { // HostProcess
 *       pid: Number("long"), // required
 *       run: "STRING_VALUE",
 *     },
 *   ],
 *   gone: [ // GoneRuns
 *     { // GoneRun
 *       id: "STRING_VALUE", // required
 *       pid: Number("long"),
 *       pidStarted: "STRING_VALUE",
 *     },
 *   ],
 *   pid: Number("long"),
 *   pidStarted: "STRING_VALUE",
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
 * const command = new BeginRunCommand(input);
 * const response = await client.send(command);
 * // { // BeginRunOutput
 * //   outcome: "go" || "no", // required
 * //   run: { // Run
 * //     id: "STRING_VALUE", // required
 * //     key: "STRING_VALUE", // required
 * //     project: "STRING_VALUE", // required
 * //     role: "STRING_VALUE",
 * //     kind: "STRING_VALUE", // required
 * //     mode: "permit" || "short" || "raw" || "push", // required
 * //     at: new Date("TIMESTAMP"), // required
 * //     permit: Number("long"),
 * //     permitFrom: new Date("TIMESTAMP"),
 * //     light: true || false, // required
 * //     shaped: true || false, // required
 * //     cap: Number("int"),
 * //     loadMax: Number("double"),
 * //     worktree: "STRING_VALUE", // required
 * //     realWorktree: "STRING_VALUE", // required
 * //     repo: "STRING_VALUE",
 * //     dir: "STRING_VALUE", // required
 * //     shape: "STRING_VALUE", // required
 * //     print: "STRING_VALUE", // required
 * //     target: "STRING_VALUE",
 * //     command: "STRING_VALUE", // required
 * //     load1: Number("double"), // required
 * //     pid: Number("long"),
 * //     pidStarted: "STRING_VALUE",
 * //     idle: true || false, // required
 * //     beat: new Date("TIMESTAMP"),
 * //     unknown: new Date("TIMESTAMP"),
 * //     ended: new Date("TIMESTAMP"),
 * //     endedHow: "end" || "gone",
 * //     seconds: Number("double"),
 * //     status: Number("int"),
 * //     signal: "STRING_VALUE",
 * //     stopped: "STRING_VALUE",
 * //     stuck: true || false, // required
 * //     built: Number("double"),
 * //   },
 * //   permit: { // Permit
 * //     id: Number("long"), // required
 * //     key: "STRING_VALUE", // required
 * //     project: "STRING_VALUE", // required
 * //     what: "STRING_VALUE", // required
 * //     from: new Date("TIMESTAMP"), // required
 * //     until: new Date("TIMESTAMP"), // required
 * //     light: true || false, // required
 * //     pair: true || false, // required
 * //     raw: true || false, // required
 * //     holdsPushes: true || false, // required
 * //     kinds: [ // Kinds // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     runs: Number("int"),
 * //     per30: Number("int"),
 * //     heldUntil: new Date("TIMESTAMP"),
 * //   },
 * //   refusal: { // Refusal
 * //     code: "busy" || "spent" || "noPermit", // required
 * //     reason: "lightShape" || "lightClash" || "runsSpent" || "busyKind" || "per30Spent" || "lightLoad" || "loadLimit" || "lightPair" || "heldOver" || "notShort" || "pairShape" || "pairSoon", // required
 * //     wait: true || false, // required
 * //     offKind: {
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
 * //       kinds: [ // required
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       heldUntil: new Date("TIMESTAMP"),
 * //     },
 * //     problem: "STRING_VALUE",
 * //     clash: {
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
 * //     sameWorktree: true || false,
 * //     total: Number("int"),
 * //     limit: Number("int"),
 * //     busyRuns: [ // Runs
 * //       "<Run>",
 * //     ],
 * //     busyPids: [ // Pids
 * //       Number("long"),
 * //     ],
 * //     window: Number("int"),
 * //     next: new Date("TIMESTAMP"),
 * //     inPermit: true || false,
 * //     partner: {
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
 * //       kinds: [ // required
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       heldUntil: new Date("TIMESTAMP"),
 * //     },
 * //     until: new Date("TIMESTAMP"),
 * //     short: [ // ShortWhys
 * //       "count" || "long" || "unknown" || "load" || "render",
 * //     ],
 * //     shortCount: Number("int"),
 * //   },
 * //   replayed: true || false, // required
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param BeginRunCommandInput - {@link BeginRunCommandInput}
 * @returns {@link BeginRunCommandOutput}
 * @see {@link BeginRunCommandInput} for command's `input` shape.
 * @see {@link BeginRunCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link LinesMismatch} (client fault)
 *  線の値の組が、resource-scheduler の覚えた組と違う。呼ぶ側のバージョンが古いか新しい。
 * 値を替えたバージョンを入れた時は、DevOps が `PutLines` で覚えた組を替える。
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
export declare class BeginRunCommand extends BeginRunCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: BeginRunInput;
            output: BeginRunOutput;
        };
        sdk: {
            input: BeginRunCommandInput;
            output: BeginRunCommandOutput;
        };
    };
}
