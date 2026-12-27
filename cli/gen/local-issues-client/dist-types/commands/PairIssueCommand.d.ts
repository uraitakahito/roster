import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PairIssueInput, PairIssueOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PairIssueCommand}.
 */
export interface PairIssueCommandInput extends PairIssueInput {
}
/**
 * @public
 *
 * The output of {@link PairIssueCommand}.
 */
export interface PairIssueCommandOutput extends PairIssueOutput, __MetadataBearer {
}
declare const PairIssueCommand_base: {
    new (input: PairIssueCommandInput): import("@smithy/core/client").CommandImpl<PairIssueCommandInput, PairIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PairIssueCommandInput): import("@smithy/core/client").CommandImpl<PairIssueCommandInput, PairIssueCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 在る課題を、外の課題の対にする（個人の課題が先に在った時）。課題の題を写しの題（頭の 200 字）に替える。子はそのまま。
 *
 * - 名指した課題がもう別の外の課題の対なら 409 `CounterpartExists`（`key` は名指した課題）。同じ外の課題なら、題だけを替える。
 * - 同じ外の課題の対が別に在れば 409 `CounterpartExists`（`key` はその課題）。
 * - 写し（URL・状態）はここでは書かない（`SyncCounterpart` か `PutExternalRef` で書く）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, PairIssueCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, PairIssueCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // PairIssueInput
 *   key: "STRING_VALUE", // required
 *   counterpart: "STRING_VALUE", // required
 *   title: "STRING_VALUE", // required
 *   actor: "STRING_VALUE", // required
 * };
 * const command = new PairIssueCommand(input);
 * const response = await client.send(command);
 * // { // PairIssueOutput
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
 * @param PairIssueCommandInput - {@link PairIssueCommandInput}
 * @returns {@link PairIssueCommandOutput}
 * @see {@link PairIssueCommandInput} for command's `input` shape.
 * @see {@link PairIssueCommandOutput} for command's `response` shape.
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
export declare class PairIssueCommand extends PairIssueCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PairIssueInput;
            output: PairIssueOutput;
        };
        sdk: {
            input: PairIssueCommandInput;
            output: PairIssueCommandOutput;
        };
    };
}
