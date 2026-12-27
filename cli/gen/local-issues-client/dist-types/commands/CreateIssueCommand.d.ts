import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { CreateIssueInput, CreateIssueOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link CreateIssueCommand}.
 */
export interface CreateIssueCommandInput extends CreateIssueInput {
}
/**
 * @public
 *
 * The output of {@link CreateIssueCommand}.
 */
export interface CreateIssueCommandOutput extends CreateIssueOutput, __MetadataBearer {
}
declare const CreateIssueCommand_base: {
    new (input: CreateIssueCommandInput): import("@smithy/core/client").CommandImpl<CreateIssueCommandInput, CreateIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: CreateIssueCommandInput): import("@smithy/core/client").CommandImpl<CreateIssueCommandInput, CreateIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 課題を 1 つ足す。番号は server が採る（同時に足しても重ならない。消した番号も使い直さない）。
 *
 * - `counterpart` を付けると、その外の課題の対として作る。同じ外の課題の対が在れば 409 `CounterpartExists`（在る番号を返す）。
 *   `title` は 200 字までなので、外の課題の題が長ければ、送る側が頭の 200 字に切って送る（`PairIssue`・`SyncCounterpart` が
 *   写しの題から作る対の題と同じ字になり、`CheckOutbound` が写しの題と同じと見る）。
 * - `parent` は在るローカルの課題だけ（無ければ 400）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, CreateIssueCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, CreateIssueCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // CreateIssueInput
 *   title: "STRING_VALUE", // required
 *   body: "STRING_VALUE",
 *   status: "STRING_VALUE",
 *   expectedWait: { // ExpectedWait
 *     kind: "STRING_VALUE", // required
 *     minutes: Number("int"), // required
 *   },
 *   counterpart: "STRING_VALUE",
 *   parent: "STRING_VALUE",
 *   actor: "STRING_VALUE", // required
 * };
 * const command = new CreateIssueCommand(input);
 * const response = await client.send(command);
 * // { // CreateIssueOutput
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
 * @param CreateIssueCommandInput - {@link CreateIssueCommandInput}
 * @returns {@link CreateIssueCommandOutput}
 * @see {@link CreateIssueCommandInput} for command's `input` shape.
 * @see {@link CreateIssueCommandOutput} for command's `response` shape.
 * @see {@link LocalIssuesClientResolvedConfig | config} for LocalIssuesClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link CounterpartExists} (client fault)
 *  同じ外の課題の対が、もう在る（対は外の課題 1 つに 1 つ）。`PairIssue` では、名指した課題がもう別の対を持つ時も。
 * 送り直した `CreateIssue` もこれで返るので、`key` の課題を使う（2 つ作らない）。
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
export declare class CreateIssueCommand extends CreateIssueCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: CreateIssueInput;
            output: CreateIssueOutput;
        };
        sdk: {
            input: CreateIssueCommandInput;
            output: CreateIssueCommandOutput;
        };
    };
}
