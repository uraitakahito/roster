import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PlacePermitInput, PlacePermitOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PlacePermitCommand}.
 */
export interface PlacePermitCommandInput extends PlacePermitInput {
}
/**
 * @public
 *
 * The output of {@link PlacePermitCommand}.
 */
export interface PlacePermitCommandOutput extends PlacePermitOutput, __MetadataBearer {
}
declare const PlacePermitCommand_base: {
    new (input: PlacePermitCommandInput): import("@smithy/core/client").CommandImpl<PlacePermitCommandInput, PlacePermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PlacePermitCommandInput): import("@smithy/core/client").CommandImpl<PlacePermitCommandInput, PlacePermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 割り当てを置く。重なりの判じと書き込みを、1 つの transaction でする。
 *
 * - 時刻の重なる割り当てが無ければ置く。
 * - 重なる割り当てが在れば置かない（`busy`）。ただし重ねてよい割り当て（軽い割り当てと名指しの割り当て）は、別の Key の
 *   重ねてよい割り当て 1 つとだけ重ねてよい（始まりの秒が同じ物とは重ねない）。その時は `load1` が要り、線（`lightLoad`）
 *   以上なら置かない（`load`）。相手の名指しの割り当てで軽い形の外の回が流れていて、その上限の終わりが始まりより後なら、
 *   置かない（`running`。`free` にその終わり）。
 * - 置かなかった時は、重なる割り当てと、同じ長さが入るいちばん早い始まりを返す。
 * - どの結果も 200 で返す。置いたかは `outcome` で見る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, PlacePermitCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, PlacePermitCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // PlacePermitInput
 *   key: "STRING_VALUE", // required
 *   project: "STRING_VALUE", // required
 *   what: "STRING_VALUE", // required
 *   minutes: Number("int"), // required
 *   start: new Date("TIMESTAMP"),
 *   light: true || false,
 *   pair: true || false,
 *   raw: true || false,
 *   holdsPushes: true || false,
 *   kinds: [ // Kinds
 *     "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 *   ],
 *   runs: Number("int"),
 *   per30: Number("int"),
 *   load1: Number("double"),
 *   askId: "STRING_VALUE",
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
 * const command = new PlacePermitCommand(input);
 * const response = await client.send(command);
 * // { // PlacePermitOutput
 * //   outcome: "placed" || "busy" || "load" || "running", // required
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
 * @param PlacePermitCommandInput - {@link PlacePermitCommandInput}
 * @returns {@link PlacePermitCommandOutput}
 * @see {@link PlacePermitCommandInput} for command's `input` shape.
 * @see {@link PlacePermitCommandOutput} for command's `response` shape.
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
export declare class PlacePermitCommand extends PlacePermitCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PlacePermitInput;
            output: PlacePermitOutput;
        };
        sdk: {
            input: PlacePermitCommandInput;
            output: PlacePermitCommandOutput;
        };
    };
}
