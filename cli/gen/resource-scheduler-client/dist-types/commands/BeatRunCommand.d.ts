import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { BeatRunInput, BeatRunOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link BeatRunCommand}.
 */
export interface BeatRunCommandInput extends BeatRunInput {
}
/**
 * @public
 *
 * The output of {@link BeatRunCommand}.
 */
export interface BeatRunCommandOutput extends BeatRunOutput, __MetadataBearer {
}
declare const BeatRunCommand_base: {
    new (input: BeatRunCommandInput): import("@smithy/core/client").CommandImpl<BeatRunCommandInput, BeatRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: BeatRunCommandInput): import("@smithy/core/client").CommandImpl<BeatRunCommandInput, BeatRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 流れている回の心拍。呼ぶ側は、回が流れている間、60 秒ごとに送る。
 *
 * - `load1` を添えると、軽い割り当てが重なる間に load が線（`lightStopLoad`）を越え、自分の割り当てが後から始まった時に、
 *   `stop` を返す（呼ぶ側が回を止める）。線の値は、覚えた組を使う。
 * - 知らない `id`・終わった回には `known: false` を返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, BeatRunCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, BeatRunCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // BeatRunInput
 *   id: "STRING_VALUE", // required
 *   idle: true || false,
 *   load1: Number("double"),
 * };
 * const command = new BeatRunCommand(input);
 * const response = await client.send(command);
 * // { // BeatRunOutput
 * //   known: true || false, // required
 * //   stop: true || false, // required
 * //   partner: { // Permit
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
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param BeatRunCommandInput - {@link BeatRunCommandInput}
 * @returns {@link BeatRunCommandOutput}
 * @see {@link BeatRunCommandInput} for command's `input` shape.
 * @see {@link BeatRunCommandOutput} for command's `response` shape.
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
export declare class BeatRunCommand extends BeatRunCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: BeatRunInput;
            output: BeatRunOutput;
        };
        sdk: {
            input: BeatRunCommandInput;
            output: BeatRunCommandOutput;
        };
    };
}
