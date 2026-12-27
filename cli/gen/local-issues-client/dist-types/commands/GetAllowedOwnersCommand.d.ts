import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetAllowedOwnersInput, GetAllowedOwnersOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetAllowedOwnersCommand}.
 */
export interface GetAllowedOwnersCommandInput extends GetAllowedOwnersInput {
}
/**
 * @public
 *
 * The output of {@link GetAllowedOwnersCommand}.
 */
export interface GetAllowedOwnersCommandOutput extends GetAllowedOwnersOutput, __MetadataBearer {
}
declare const GetAllowedOwnersCommand_base: {
    new (input: GetAllowedOwnersCommandInput): import("@smithy/core/client").CommandImpl<GetAllowedOwnersCommandInput, GetAllowedOwnersCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetAllowedOwnersCommandInput]): import("@smithy/core/client").CommandImpl<GetAllowedOwnersCommandInput, GetAllowedOwnersCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 出してよい GitHub の owner の一覧を読む（小文字・名の順）。外へ出す字を当てずに通す的（個人の repo の owner など）。
 *
 * - この口（host の口）は読むだけ。一覧を書くのは、container の中だけの unix socket（`LOCAL_ISSUES_ADMIN_SOCKET`）と、
 *   それへ送る CLI `local-issues-server allowed-owners set <名…>` だけ（AI の session から書けないようにするため）。
 * - 一覧の行がまだ無い時は、起こす時に環境変数 `LOCAL_ISSUES_ALLOWED_OWNERS`（`,` 区切り）の名が入る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, GetAllowedOwnersCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, GetAllowedOwnersCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = {};
 * const command = new GetAllowedOwnersCommand(input);
 * const response = await client.send(command);
 * // { // GetAllowedOwnersOutput
 * //   owners: [ // OwnerNames // required
 * //     "STRING_VALUE",
 * //   ],
 * //   updatedAt: new Date("TIMESTAMP"),
 * //   updatedBy: "STRING_VALUE",
 * // };
 *
 * ```
 *
 * @param GetAllowedOwnersCommandInput - {@link GetAllowedOwnersCommandInput}
 * @returns {@link GetAllowedOwnersCommandOutput}
 * @see {@link GetAllowedOwnersCommandInput} for command's `input` shape.
 * @see {@link GetAllowedOwnersCommandOutput} for command's `response` shape.
 * @see {@link LocalIssuesClientResolvedConfig | config} for LocalIssuesClient's `config` shape.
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
export declare class GetAllowedOwnersCommand extends GetAllowedOwnersCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetAllowedOwnersOutput;
        };
        sdk: {
            input: GetAllowedOwnersCommandInput;
            output: GetAllowedOwnersCommandOutput;
        };
    };
}
