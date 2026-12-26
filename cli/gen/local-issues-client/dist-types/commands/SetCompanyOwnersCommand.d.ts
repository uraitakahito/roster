import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { SetCompanyOwnersInput, SetCompanyOwnersOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link SetCompanyOwnersCommand}.
 */
export interface SetCompanyOwnersCommandInput extends SetCompanyOwnersInput {
}
/**
 * @public
 *
 * The output of {@link SetCompanyOwnersCommand}.
 */
export interface SetCompanyOwnersCommandOutput extends SetCompanyOwnersOutput, __MetadataBearer {
}
declare const SetCompanyOwnersCommand_base: {
    new (input: SetCompanyOwnersCommandInput): import("@smithy/core/client").CommandImpl<SetCompanyOwnersCommandInput, SetCompanyOwnersCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: SetCompanyOwnersCommandInput): import("@smithy/core/client").CommandImpl<SetCompanyOwnersCommandInput, SetCompanyOwnersCommandOutput, import("..").LocalIssuesClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 会社の GitHub の owner の一覧を書き替える（小文字に寄せ、重なりを除く。100 まで）。
 * CEO だけに許すのは roster の見分け。名は repo にも記録にも残さない。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, SetCompanyOwnersCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, SetCompanyOwnersCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // SetCompanyOwnersInput
 *   owners: [ // OwnerNames // required
 *     "STRING_VALUE",
 *   ],
 *   actor: "STRING_VALUE", // required
 * };
 * const command = new SetCompanyOwnersCommand(input);
 * const response = await client.send(command);
 * // { // SetCompanyOwnersOutput
 * //   owners: [ // OwnerNames // required
 * //     "STRING_VALUE",
 * //   ],
 * // };
 *
 * ```
 *
 * @param SetCompanyOwnersCommandInput - {@link SetCompanyOwnersCommandInput}
 * @returns {@link SetCompanyOwnersCommandOutput}
 * @see {@link SetCompanyOwnersCommandInput} for command's `input` shape.
 * @see {@link SetCompanyOwnersCommandOutput} for command's `response` shape.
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
 * @throws {@link LocalIssuesServiceException}
 * <p>Base exception class for all service exceptions from LocalIssues service.</p>
 *
 *
 * @public
 */
export declare class SetCompanyOwnersCommand extends SetCompanyOwnersCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: SetCompanyOwnersInput;
            output: SetCompanyOwnersOutput;
        };
        sdk: {
            input: SetCompanyOwnersCommandInput;
            output: SetCompanyOwnersCommandOutput;
        };
    };
}
