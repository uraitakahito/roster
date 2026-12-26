import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { UpdateIssueInput, UpdateIssueOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link UpdateIssueCommand}.
 */
export interface UpdateIssueCommandInput extends UpdateIssueInput {
}
/**
 * @public
 *
 * The output of {@link UpdateIssueCommand}.
 */
export interface UpdateIssueCommandOutput extends UpdateIssueOutput, __MetadataBearer {
}
declare const UpdateIssueCommand_base: {
    new (input: UpdateIssueCommandInput): import("@smithy/core/client").CommandImpl<UpdateIssueCommandInput, UpdateIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: UpdateIssueCommandInput): import("@smithy/core/client").CommandImpl<UpdateIssueCommandInput, UpdateIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 課題の題・本文・状態・待ちを変える。送った欄だけを変える（1 つも無ければ 400）。
 * 待ちを外すのは `clearExpectedWait: true`（`expectedWait` と一緒に送ると 400）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, UpdateIssueCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, UpdateIssueCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // UpdateIssueInput
 *   key: "STRING_VALUE", // required
 *   title: "STRING_VALUE",
 *   body: "STRING_VALUE",
 *   status: "STRING_VALUE",
 *   expectedWait: { // ExpectedWait
 *     kind: "STRING_VALUE", // required
 *     minutes: Number("int"), // required
 *   },
 *   clearExpectedWait: true || false,
 *   actor: "STRING_VALUE", // required
 * };
 * const command = new UpdateIssueCommand(input);
 * const response = await client.send(command);
 * // { // UpdateIssueOutput
 * //   issue: { // Issue
 * //     key: "STRING_VALUE", // required
 * //     title: "STRING_VALUE", // required
 * //     status: "STRING_VALUE", // required
 * //     createdAt: new Date("TIMESTAMP"), // required
 * //     createdBy: "STRING_VALUE", // required
 * //     updatedAt: new Date("TIMESTAMP"), // required
 * //     updatedBy: "STRING_VALUE", // required
 * //     raised: { // Raise
 * //       at: new Date("TIMESTAMP"), // required
 * //       by: "STRING_VALUE", // required
 * //       words: "STRING_VALUE", // required
 * //       reason: "STRING_VALUE",
 * //     },
 * //     expectedWait: { // ExpectedWait
 * //       kind: "STRING_VALUE", // required
 * //       minutes: Number("int"), // required
 * //     },
 * //     links: [ // Links // required
 * //       { // Link
 * //         target: "STRING_VALUE", // required
 * //         kind: "STRING_VALUE", // required
 * //         ref: { // ExternalRef
 * //           key: "STRING_VALUE", // required
 * //           tool: "STRING_VALUE", // required
 * //           url: "STRING_VALUE", // required
 * //           title: "STRING_VALUE", // required
 * //           state: "STRING_VALUE", // required
 * //           copiedAt: new Date("TIMESTAMP"), // required
 * //         },
 * //       },
 * //     ],
 * //     body: "STRING_VALUE", // required
 * //   },
 * // };
 *
 * ```
 *
 * @param UpdateIssueCommandInput - {@link UpdateIssueCommandInput}
 * @returns {@link UpdateIssueCommandOutput}
 * @see {@link UpdateIssueCommandInput} for command's `input` shape.
 * @see {@link UpdateIssueCommandOutput} for command's `response` shape.
 * @see {@link LocalIssuesClientResolvedConfig | config} for LocalIssuesClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link NotFound} (client fault)
 *  名指した課題が無い。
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
 *  混んでいる・時間がかかりすぎた。少し待って送り直す。
 *
 * 書く操作の時間切れは、待つのをやめただけで、書き込みは終わりまで走る（書けたか分からない）。送り直す前に読んで確かめる:
 * `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る）。`UnlinkIssue` は、外れていれば 2 度目が 404。
 *
 * @throws {@link LocalIssuesServiceException}
 * <p>Base exception class for all service exceptions from LocalIssues service.</p>
 *
 *
 * @public
 */
export declare class UpdateIssueCommand extends UpdateIssueCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: UpdateIssueInput;
            output: UpdateIssueOutput;
        };
        sdk: {
            input: UpdateIssueCommandInput;
            output: UpdateIssueCommandOutput;
        };
    };
}
