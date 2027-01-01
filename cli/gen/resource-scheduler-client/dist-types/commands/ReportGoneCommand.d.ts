import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ReportGoneInput, ReportGoneOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ReportGoneCommand}.
 */
export interface ReportGoneCommandInput extends ReportGoneInput {
}
/**
 * @public
 *
 * The output of {@link ReportGoneCommand}.
 */
export interface ReportGoneCommandOutput extends ReportGoneOutput, __MetadataBearer {
}
declare const ReportGoneCommand_base: {
    new (input: ReportGoneCommandInput): import("@smithy/core/client").CommandImpl<ReportGoneCommandInput, ReportGoneCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ReportGoneCommandInput): import("@smithy/core/client").CommandImpl<ReportGoneCommandInput, ReportGoneCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * host が「居ない」と確かめた回を片付ける（回を始めない者が、host で process を確かめた後に呼ぶ。知らせ `runUnknown` を
 * 受け取った見回りなど）。
 *
 * - 片付け方は、`BeginRun` の `gone` と同じ: 終わりの無い回は終わった回にし（`endedHow` は `gone`。長さの覚えにはしない）、
 *   止めきれなかった process の印（`stuck`）が残る回は、その印を外す。記録の pid・その始まった時刻と合う回だけ。
 * - 知らない `id`・合わない回・もう片付いた回は、何も替えない（誤りにしない）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ReportGoneCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ReportGoneCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // ReportGoneInput
 *   gone: [ // GoneRuns // required
 *     { // GoneRun
 *       id: "STRING_VALUE", // required
 *       pid: Number("long"),
 *       pidStarted: "STRING_VALUE",
 *     },
 *   ],
 *   by: "STRING_VALUE", // required
 * };
 * const command = new ReportGoneCommand(input);
 * const response = await client.send(command);
 * // { // ReportGoneOutput
 * //   ended: [ // RunIds // required
 * //     "STRING_VALUE",
 * //   ],
 * //   cleared: [ // required
 * //     "STRING_VALUE",
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ReportGoneCommandInput - {@link ReportGoneCommandInput}
 * @returns {@link ReportGoneCommandOutput}
 * @see {@link ReportGoneCommandInput} for command's `input` shape.
 * @see {@link ReportGoneCommandOutput} for command's `response` shape.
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
export declare class ReportGoneCommand extends ReportGoneCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ReportGoneInput;
            output: ReportGoneOutput;
        };
        sdk: {
            input: ReportGoneCommandInput;
            output: ReportGoneCommandOutput;
        };
    };
}
