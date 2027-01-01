import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { EndRunInput, EndRunOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link EndRunCommand}.
 */
export interface EndRunCommandInput extends EndRunInput {
}
/**
 * @public
 *
 * The output of {@link EndRunCommand}.
 */
export interface EndRunCommandOutput extends EndRunOutput, __MetadataBearer {
}
declare const EndRunCommand_base: {
    new (input: EndRunCommandInput): import("@smithy/core/client").CommandImpl<EndRunCommandInput, EndRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: EndRunCommandInput): import("@smithy/core/client").CommandImpl<EndRunCommandInput, EndRunCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 回の終わりを記す。
 *
 * - 終わりは 1 度だけ記す。もう終わった回に送ると、何も替えずに `ended: false` と記録の回を返す。
 * - ただし、止めきれなかった process が居なくなった時は、`stuck: false` で送り直すと、その印だけを外す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, EndRunCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, EndRunCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // EndRunInput
 *   id: "STRING_VALUE", // required
 *   seconds: Number("double"), // required
 *   status: Number("int"),
 *   signal: "STRING_VALUE",
 *   stopped: "STRING_VALUE",
 *   stuck: true || false,
 *   built: Number("double"),
 *   by: "STRING_VALUE", // required
 *   ended: new Date("TIMESTAMP"),
 * };
 * const command = new EndRunCommand(input);
 * const response = await client.send(command);
 * // { // EndRunOutput
 * //   ended: true || false, // required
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
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param EndRunCommandInput - {@link EndRunCommandInput}
 * @returns {@link EndRunCommandOutput}
 * @see {@link EndRunCommandInput} for command's `input` shape.
 * @see {@link EndRunCommandOutput} for command's `response` shape.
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
export declare class EndRunCommand extends EndRunCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: EndRunInput;
            output: EndRunOutput;
        };
        sdk: {
            input: EndRunCommandInput;
            output: EndRunCommandOutput;
        };
    };
}
