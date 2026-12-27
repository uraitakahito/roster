import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { CheckOutboundInput, CheckOutboundOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link CheckOutboundCommand}.
 */
export interface CheckOutboundCommandInput extends CheckOutboundInput {
}
/**
 * @public
 *
 * The output of {@link CheckOutboundCommand}.
 */
export interface CheckOutboundCommandOutput extends CheckOutboundOutput, __MetadataBearer {
}
declare const CheckOutboundCommand_base: {
    new (input: CheckOutboundCommandInput): import("@smithy/core/client").CommandImpl<CheckOutboundCommandInput, CheckOutboundCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: CheckOutboundCommandInput): import("@smithy/core/client").CommandImpl<CheckOutboundCommandInput, CheckOutboundCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 外へ出す字が、ローカルの課題を写していないかを当てる（roster の guard と push が呼ぶ）。
 *
 * - 当てないのは、的が出してよい owner の repo（`repo` の owner が `GetAllowedOwners` の一覧に在る）の時だけで、`checked` が false。
 *   ほかの的（一覧に無い owner の repo・`repo` が無い・`gist: true`）と、一覧が空の時は、いつも当てる。
 * - 当たる物: 字の中の `local-<数>`（大文字・小文字を問わない。在る課題かは問わない）と、8 字以上の課題の題（大文字・小文字を問わない）。
 * - 字は本文で受け、記録にも DB にも残さない。答えも字を返さず、当たった課題の番号だけを返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, CheckOutboundCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, CheckOutboundCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // CheckOutboundInput
 *   text: "STRING_VALUE", // required
 *   repo: "STRING_VALUE",
 *   gist: true || false,
 * };
 * const command = new CheckOutboundCommand(input);
 * const response = await client.send(command);
 * // { // CheckOutboundOutput
 * //   checked: true || false, // required
 * //   allowedSet: true || false, // required
 * //   matches: [ // OutboundMatches // required
 * //     { // OutboundMatch
 * //       key: "STRING_VALUE", // required
 * //       by: "STRING_VALUE", // required
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param CheckOutboundCommandInput - {@link CheckOutboundCommandInput}
 * @returns {@link CheckOutboundCommandOutput}
 * @see {@link CheckOutboundCommandInput} for command's `input` shape.
 * @see {@link CheckOutboundCommandOutput} for command's `response` shape.
 * @see {@link LocalIssuesClientResolvedConfig | config} for LocalIssuesClient's `config` shape.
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
export declare class CheckOutboundCommand extends CheckOutboundCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: CheckOutboundInput;
            output: CheckOutboundOutput;
        };
        sdk: {
            input: CheckOutboundCommandInput;
            output: CheckOutboundCommandOutput;
        };
    };
}
