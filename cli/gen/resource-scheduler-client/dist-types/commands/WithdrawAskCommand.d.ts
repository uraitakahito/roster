import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { WithdrawAskInput, WithdrawAskOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link WithdrawAskCommand}.
 */
export interface WithdrawAskCommandInput extends WithdrawAskInput {
}
/**
 * @public
 *
 * The output of {@link WithdrawAskCommand}.
 */
export interface WithdrawAskCommandOutput extends WithdrawAskOutput, __MetadataBearer {
}
declare const WithdrawAskCommand_base: {
    new (input: WithdrawAskCommandInput): import("@smithy/core/client").CommandImpl<WithdrawAskCommandInput, WithdrawAskCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: WithdrawAskCommandInput): import("@smithy/core/client").CommandImpl<WithdrawAskCommandInput, WithdrawAskCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 待っている頼みを取り下げる。置いた後の頼みは取り下げない（割り当ては `RemovePermit` で消す）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, WithdrawAskCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, WithdrawAskCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // WithdrawAskInput
 *   id: "STRING_VALUE", // required
 *   by: "STRING_VALUE", // required
 * };
 * const command = new WithdrawAskCommand(input);
 * const response = await client.send(command);
 * // { // WithdrawAskOutput
 * //   withdrawn: true || false, // required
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
 * // };
 *
 * ```
 *
 * @param WithdrawAskCommandInput - {@link WithdrawAskCommandInput}
 * @returns {@link WithdrawAskCommandOutput}
 * @see {@link WithdrawAskCommandInput} for command's `input` shape.
 * @see {@link WithdrawAskCommandOutput} for command's `response` shape.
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
export declare class WithdrawAskCommand extends WithdrawAskCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: WithdrawAskInput;
            output: WithdrawAskOutput;
        };
        sdk: {
            input: WithdrawAskCommandInput;
            output: WithdrawAskCommandOutput;
        };
    };
}
