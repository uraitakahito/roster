import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { AskPermitInput, AskPermitOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link AskPermitCommand}.
 */
export interface AskPermitCommandInput extends AskPermitInput {
}
/**
 * @public
 *
 * The output of {@link AskPermitCommand}.
 */
export interface AskPermitCommandOutput extends AskPermitOutput, __MetadataBearer {
}
declare const AskPermitCommand_base: {
    new (input: AskPermitCommandInput): import("@smithy/core/client").CommandImpl<AskPermitCommandInput, AskPermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: AskPermitCommandInput): import("@smithy/core/client").CommandImpl<AskPermitCommandInput, AskPermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 割り当てを頼む・聞き直す。判じと書き込みを、1 つの transaction でする。
 *
 * - 頼みの形は、`PlacePermit` と同じ確かめを、列に入れる前に通す（Key・何を・長さ・回数・軽い割り当ての種）。
 * - 初めての `id` なら、列の後ろに並べてから判じる。同じ `id` なら聞き直しで、列の順はそのまま（中身は初めの物を使う）。
 * - 範囲（`GetScope`）の内の頼みで、自動が効いていて、列の頭で、計測の値が新しく、load が範囲の線より低く、
 *   時刻の重なる割り当てが無ければ（軽い割り当て 1 つとは重ねてよい。`PlacePermit` と同じ判じ）、
 *   今からの軽い割り当てを置く（`placed`）。
 * - 置けなければ列で待つ（`waiting`。訳は `hold`）。`pollSeconds` の内に、同じ `id` で聞き直す。聞きに来ない頼みは外す。
 * - 範囲の外の頼みと、自動を止めている間の頼みは、環境の受け持ちの判じに回す（`keeper`）。待っているのは
 *   CPU でなく判じなので、後ろの頼みを止めない（列の頭の数えに入れない）。受け持ちが `PlacePermit` の `askId` で
 *   割り当てるか、`WithdrawAsk` で取り下げるか、`keeperWaitMinutes` が過ぎると、列から外れる。長さで外した時は、
 *   知らせ（`askExpired`）を控える。
 * - `placed` を受けたら、同じ `id` でもう 1 度聞く（受け取りの印）。自動で置いた割り当ては、`pollSeconds` の内に
 *   印も回の始まりも無ければ、取り消す（答えが届かなかった頼みの割り当てを残さない）。
 * - どの結果も 200 で返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, AskPermitCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, AskPermitCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // AskPermitInput
 *   id: "STRING_VALUE", // required
 *   key: "STRING_VALUE", // required
 *   project: "STRING_VALUE", // required
 *   what: "STRING_VALUE", // required
 *   minutes: Number("int"), // required
 *   light: true || false,
 *   kinds: [ // Kinds
 *     "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 *   ],
 *   runs: Number("int"),
 *   per30: Number("int"),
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
 * const command = new AskPermitCommand(input);
 * const response = await client.send(command);
 * // { // AskPermitOutput
 * //   outcome: "placed" || "waiting" || "keeper" || "closed", // required
 * //   ask: { // Ask
 * //     id: "STRING_VALUE", // required
 * //     key: "STRING_VALUE", // required
 * //     project: "STRING_VALUE", // required
 * //     what: "STRING_VALUE", // required
 * //     minutes: Number("int"), // required
 * //     light: true || false, // required
 * //     kinds: [ // Kinds // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     runs: Number("int"),
 * //     per30: Number("int"),
 * //     state: "waiting" || "placed" || "withdrawn" || "expired", // required
 * //     keeper: true || false, // required
 * //     hold: "outside" || "autoOff" || "patrolStale" || "notHead" || "metrics" || "load" || "busy" || "pairLoad",
 * //     outside: [ // OutsideReasons // required
 * //       "notLight" || "kind" || "minutes" || "runs" || "per30",
 * //     ],
 * //     load1: Number("double"),
 * //     judgedAt: new Date("TIMESTAMP"),
 * //     askedAt: new Date("TIMESTAMP"), // required
 * //     seenAt: new Date("TIMESTAMP"), // required
 * //     permitId: Number("long"),
 * //     auto: true || false, // required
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
 * //     kinds: [ // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     runs: Number("int"),
 * //     per30: Number("int"),
 * //     heldUntil: new Date("TIMESTAMP"),
 * //   },
 * //   ahead: Number("int"),
 * //   holding: [ // Permits // required
 * //     {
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
 * //   ],
 * //   free: new Date("TIMESTAMP"),
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param AskPermitCommandInput - {@link AskPermitCommandInput}
 * @returns {@link AskPermitCommandOutput}
 * @see {@link AskPermitCommandInput} for command's `input` shape.
 * @see {@link AskPermitCommandOutput} for command's `response` shape.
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
export declare class AskPermitCommand extends AskPermitCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: AskPermitInput;
            output: AskPermitOutput;
        };
        sdk: {
            input: AskPermitCommandInput;
            output: AskPermitCommandOutput;
        };
    };
}
