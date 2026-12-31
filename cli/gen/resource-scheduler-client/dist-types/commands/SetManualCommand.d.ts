import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { SetManualInput, SetManualOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link SetManualCommand}.
 */
export interface SetManualCommandInput extends SetManualInput {
}
/**
 * @public
 *
 * The output of {@link SetManualCommand}.
 */
export interface SetManualCommandOutput extends SetManualOutput, __MetadataBearer {
}
declare const SetManualCommand_base: {
    new (input: SetManualCommandInput): import("@smithy/core/client").CommandImpl<SetManualCommandInput, SetManualCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: SetManualCommandInput): import("@smithy/core/client").CommandImpl<SetManualCommandInput, SetManualCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 「手の道の間」にする・外す（環境の受け持ちの操作）。
 *
 * - 「手の道の間」は、判じを host の file の仕組み（手の道）へ切り替えている間。この間、resource-scheduler は
 *   割り当ても回も頼みも書かない: 書く操作は、この操作と、判じないで入れる `ImportRecords` のほか全て 409 `ManualMode` で
 *   断る。読む操作は応える。
 * - 状態は DB に持つ。止めて起こし直しても、外すまで「手の道の間」のまま。
 * - 書く操作と入れ違わない（書く接続は 1 本。この操作が済んだ後に、書き込みは起きない）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, SetManualCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, SetManualCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // SetManualInput
 *   on: true || false, // required
 *   by: "STRING_VALUE", // required
 * };
 * const command = new SetManualCommand(input);
 * const response = await client.send(command);
 * // { // SetManualOutput
 * //   manual: true || false, // required
 * //   was: true || false, // required
 * // };
 *
 * ```
 *
 * @param SetManualCommandInput - {@link SetManualCommandInput}
 * @returns {@link SetManualCommandOutput}
 * @see {@link SetManualCommandInput} for command's `input` shape.
 * @see {@link SetManualCommandOutput} for command's `response` shape.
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
export declare class SetManualCommand extends SetManualCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: SetManualInput;
            output: SetManualOutput;
        };
        sdk: {
            input: SetManualCommandInput;
            output: SetManualCommandOutput;
        };
    };
}
