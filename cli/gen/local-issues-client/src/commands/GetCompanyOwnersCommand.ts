// smithy-typescript generated code
import type { MetadataBearer as __MetadataBearer } from "@smithy/types";

import { _ep0, _mw0, command } from "../commandBuilder";
import type { GetCompanyOwnersInput, GetCompanyOwnersOutput } from "../models/models_0";
import { GetCompanyOwners$ } from "../schemas/schemas_0";

/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetCompanyOwnersCommand}.
 */
export interface GetCompanyOwnersCommandInput extends GetCompanyOwnersInput {}
/**
 * @public
 *
 * The output of {@link GetCompanyOwnersCommand}.
 */
export interface GetCompanyOwnersCommandOutput extends GetCompanyOwnersOutput, __MetadataBearer {}

/**
 * 会社の GitHub の owner の一覧を読む（小文字・名の順）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, GetCompanyOwnersCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, GetCompanyOwnersCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = {};
 * const command = new GetCompanyOwnersCommand(input);
 * const response = await client.send(command);
 * // { // GetCompanyOwnersOutput
 * //   owners: [ // OwnerNames // required
 * //     "STRING_VALUE",
 * //   ],
 * // };
 *
 * ```
 *
 * @param GetCompanyOwnersCommandInput - {@link GetCompanyOwnersCommandInput}
 * @returns {@link GetCompanyOwnersCommandOutput}
 * @see {@link GetCompanyOwnersCommandInput} for command's `input` shape.
 * @see {@link GetCompanyOwnersCommandOutput} for command's `response` shape.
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
 * @throws {@link LocalIssuesServiceException}
 * <p>Base exception class for all service exceptions from LocalIssues service.</p>
 *
 *
 * @public
 */
export class GetCompanyOwnersCommand extends command<GetCompanyOwnersCommandInput, GetCompanyOwnersCommandOutput>(
  _ep0,
  _mw0,
  "GetCompanyOwners",
  GetCompanyOwners$
) {
  /** @internal type navigation helper, not in runtime. */
  protected declare static __types: {
    api: {
      input: {};
      output: GetCompanyOwnersOutput;
    };
    sdk: {
      input: GetCompanyOwnersCommandInput;
      output: GetCompanyOwnersCommandOutput;
    };
  };
}
