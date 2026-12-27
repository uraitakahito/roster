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
 * 課題の題・本文・状態・待ち・親を変える。送った欄だけを変える（1 つも無ければ 400）。
 * 待ちを外すのは `clearExpectedWait: true`（`expectedWait` と一緒に送ると 400）。親を外すのは `clearParent: true`（`parent` と一緒に送ると 400）。
 *
 * - 親: 在るローカルの課題 1 つ。無い課題・自分・自分を祖先に持つ課題（輪）は 400。
 * - 対の課題（`counterpart` を持つ）の題と状態は替えない（400。正本は Jira・GitHub で、題と状態は roster の読み直しが書く）。
 *   ただし読めない印（`counterpartLostAt`）の付いた対だけは、`note`（訳）を添えて状態を `done` にできる。
 *   `note` は本文の終わりに 1 行足す（`済みにした訳（<書いた人>・<時刻>）: <note>`）。ほかの時に `note` を送ると 400。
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
 *   parent: "STRING_VALUE",
 *   clearParent: true || false,
 *   note: "STRING_VALUE",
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
 * //     counterpart: "STRING_VALUE",
 * //     counterpartRef: { // ExternalRef
 * //       key: "STRING_VALUE", // required
 * //       tool: "STRING_VALUE", // required
 * //       url: "STRING_VALUE", // required
 * //       title: "STRING_VALUE", // required
 * //       state: "STRING_VALUE", // required
 * //       copiedAt: new Date("TIMESTAMP"), // required
 * //     },
 * //     counterpartLostAt: new Date("TIMESTAMP"),
 * //     parent: "STRING_VALUE",
 * //     links: [ // Links // required
 * //       { // Link
 * //         target: "STRING_VALUE", // required
 * //         kind: "STRING_VALUE", // required
 * //         ref: {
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
 * `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る。`counterpart` を付けた時は、2 度目が 409
 * `CounterpartExists` で在る番号を返す）。`UnlinkIssue` は、外れていれば 2 度目が 404。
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
