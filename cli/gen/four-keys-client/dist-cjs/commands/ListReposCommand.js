"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListReposCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * @public
 *
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, ListReposCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, ListReposCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = {};
 * const command = new ListReposCommand(input);
 * const response = await client.send(command);
 * // { // ListReposOutput
 * //   repos: [ // RepoList // required
 * //     { // Repo
 * //       name: "STRING_VALUE", // required
 * //       deployFrom: "STRING_VALUE", // required
 * //       image: "STRING_VALUE",
 * //       imageAliases: [ // ImageAliases
 * //         "STRING_VALUE",
 * //       ],
 * //       recordingSince: new Date("TIMESTAMP"),
 * //       updatedAt: new Date("TIMESTAMP"), // required
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param ListReposCommandInput - {@link ListReposCommandInput}
 * @returns {@link ListReposCommandOutput}
 * @see {@link ListReposCommandInput} for command's `input` shape.
 * @see {@link ListReposCommandOutput} for command's `response` shape.
 * @see {@link FourKeysClientResolvedConfig | config} for FourKeysClient's `config` shape.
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
 * @throws {@link FourKeysServiceException}
 * <p>Base exception class for all service exceptions from FourKeys service.</p>
 *
 *
 */
class ListReposCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "ListRepos", schemas_0_1.ListRepos$) {
}
exports.ListReposCommand = ListReposCommand;
