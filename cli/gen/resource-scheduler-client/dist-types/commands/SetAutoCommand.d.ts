import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { SetAutoInput, SetAutoOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link SetAutoCommand}.
 */
export interface SetAutoCommandInput extends SetAutoInput {
}
/**
 * @public
 *
 * The output of {@link SetAutoCommand}.
 */
export interface SetAutoCommandOutput extends SetAutoOutput, __MetadataBearer {
}
declare const SetAutoCommand_base: {
    new (input: SetAutoCommandInput): import("@smithy/core/client").CommandImpl<SetAutoCommandInput, SetAutoCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: SetAutoCommandInput): import("@smithy/core/client").CommandImpl<SetAutoCommandInput, SetAutoCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 自動を止める・戻す（環境の受け持ちの操作）。止めている間は、範囲の内の頼みも受け持ちの判じに回す。
 * 戻す時に、止めている事だけを訳に受け持ちへ回した頼み（`hold` が `autoOff`）は、列から外す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, SetAutoCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, SetAutoCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // SetAutoInput
 *   on: true || false, // required
 *   by: "STRING_VALUE", // required
 * };
 * const command = new SetAutoCommand(input);
 * const response = await client.send(command);
 * // { // SetAutoOutput
 * //   auto: true || false, // required
 * // };
 *
 * ```
 *
 * @param SetAutoCommandInput - {@link SetAutoCommandInput}
 * @returns {@link SetAutoCommandOutput}
 * @see {@link SetAutoCommandInput} for command's `input` shape.
 * @see {@link SetAutoCommandOutput} for command's `response` shape.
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
export declare class SetAutoCommand extends SetAutoCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: SetAutoInput;
            output: SetAutoOutput;
        };
        sdk: {
            input: SetAutoCommandInput;
            output: SetAutoCommandOutput;
        };
    };
}
