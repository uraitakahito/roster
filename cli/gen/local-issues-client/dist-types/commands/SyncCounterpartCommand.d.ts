import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { SyncCounterpartInput, SyncCounterpartOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link SyncCounterpartCommand}.
 */
export interface SyncCounterpartCommandInput extends SyncCounterpartInput {
}
/**
 * @public
 *
 * The output of {@link SyncCounterpartCommand}.
 */
export interface SyncCounterpartCommandOutput extends SyncCounterpartOutput, __MetadataBearer {
}
declare const SyncCounterpartCommand_base: {
    new (input: SyncCounterpartCommandInput): import("@smithy/core/client").CommandImpl<SyncCounterpartCommandInput, SyncCounterpartCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: SyncCounterpartCommandInput): import("@smithy/core/client").CommandImpl<SyncCounterpartCommandInput, SyncCounterpartCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * roster が読んだ対の外の課題を書く。1 つの transaction で、写し（`PutExternalRef` と同じ）と、対の課題の題・状態・読めない印を書く。
 *
 * - 対の課題（`counterpart` の対）が無ければ 404。
 * - 題: 対の課題の題を `title`（頭の 200 字）に替える（前後の空白は除く。写しにも同じ字を入れる）。
 * - 状態: `category` から（`todo`→`todo`・`in_progress`→`in_progress`・`done`→`done`）。`category` が無いか `lost: true` なら替えない
 *   （読めない間は、`UpdateIssue` で訳を添えて閉じた状態を保つ）。
 * - `lost: true` なら読めない印（`counterpartLostAt`）を付ける（付いていれば初めの時刻のまま）。`lost` が無いか false なら外す。
 *   読めない時も `url`・`title`・`state` は要る（前に読んだ写し（`counterpartRef`）をそのまま送る。送った物を書く）。
 * - `movedTo`（外の課題が移った先）があれば、対の Key と写しの Key を `movedTo` に替える（`url`・`title`・`state` は移った先の物。
 *   前の Key の写しは消す。結びの相手の Key は替えない）。移った先の対が別に在れば 409 `CounterpartExists`。
 * - 何も替わらなければ、課題の変えた時刻は替えない（写した時刻は新しくする）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, SyncCounterpartCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, SyncCounterpartCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // SyncCounterpartInput
 *   counterpart: "STRING_VALUE", // required
 *   url: "STRING_VALUE", // required
 *   title: "STRING_VALUE", // required
 *   state: "STRING_VALUE", // required
 *   category: "STRING_VALUE",
 *   lost: true || false,
 *   movedTo: "STRING_VALUE",
 *   actor: "STRING_VALUE", // required
 * };
 * const command = new SyncCounterpartCommand(input);
 * const response = await client.send(command);
 * // { // SyncCounterpartOutput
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
 * @param SyncCounterpartCommandInput - {@link SyncCounterpartCommandInput}
 * @returns {@link SyncCounterpartCommandOutput}
 * @see {@link SyncCounterpartCommandInput} for command's `input` shape.
 * @see {@link SyncCounterpartCommandOutput} for command's `response` shape.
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
export declare class SyncCounterpartCommand extends SyncCounterpartCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: SyncCounterpartInput;
            output: SyncCounterpartOutput;
        };
        sdk: {
            input: SyncCounterpartCommandInput;
            output: SyncCounterpartCommandOutput;
        };
    };
}
