import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { TakeNoticeInput, TakeNoticeOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link TakeNoticeCommand}.
 */
export interface TakeNoticeCommandInput extends TakeNoticeInput {
}
/**
 * @public
 *
 * The output of {@link TakeNoticeCommand}.
 */
export interface TakeNoticeCommandOutput extends TakeNoticeOutput, __MetadataBearer {
}
declare const TakeNoticeCommand_base: {
    new (input: TakeNoticeCommandInput): import("@smithy/core/client").CommandImpl<TakeNoticeCommandInput, TakeNoticeCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: TakeNoticeCommandInput): import("@smithy/core/client").CommandImpl<TakeNoticeCommandInput, TakeNoticeCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 知らせを受け取った事にする（`ListNotices` に出なくなる。歴史としては残る）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, TakeNoticeCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, TakeNoticeCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // TakeNoticeInput
 *   id: Number("long"), // required
 *   by: "STRING_VALUE", // required
 * };
 * const command = new TakeNoticeCommand(input);
 * const response = await client.send(command);
 * // { // TakeNoticeOutput
 * //   taken: true || false, // required
 * // };
 *
 * ```
 *
 * @param TakeNoticeCommandInput - {@link TakeNoticeCommandInput}
 * @returns {@link TakeNoticeCommandOutput}
 * @see {@link TakeNoticeCommandInput} for command's `input` shape.
 * @see {@link TakeNoticeCommandOutput} for command's `response` shape.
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
export declare class TakeNoticeCommand extends TakeNoticeCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: TakeNoticeInput;
            output: TakeNoticeOutput;
        };
        sdk: {
            input: TakeNoticeCommandInput;
            output: TakeNoticeCommandOutput;
        };
    };
}
