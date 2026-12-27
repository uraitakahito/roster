"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PutExternalRefCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * roster が読んだ外の課題の写しを入れる（在れば書き替える）。受けるのは Key・URL・題・状態だけ。
 * 道具は Key の形で決まり、GitHub の Key は小文字に寄せる。URL は `https://` で始まる物だけ。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { LocalIssuesClient, PutExternalRefCommand } from "local-issues-client"; // ES Modules import
 * // const { LocalIssuesClient, PutExternalRefCommand } = require("local-issues-client"); // CommonJS import
 * // import type { LocalIssuesClientConfig } from "local-issues-client";
 * const config = {}; // type is LocalIssuesClientConfig
 * const client = new LocalIssuesClient(config);
 * const input = { // PutExternalRefInput
 *   key: "STRING_VALUE", // required
 *   url: "STRING_VALUE", // required
 *   title: "STRING_VALUE", // required
 *   state: "STRING_VALUE", // required
 * };
 * const command = new PutExternalRefCommand(input);
 * const response = await client.send(command);
 * // { // PutExternalRefOutput
 * //   ref: { // ExternalRef
 * //     key: "STRING_VALUE", // required
 * //     tool: "STRING_VALUE", // required
 * //     url: "STRING_VALUE", // required
 * //     title: "STRING_VALUE", // required
 * //     state: "STRING_VALUE", // required
 * //     copiedAt: new Date("TIMESTAMP"), // required
 * //   },
 * // };
 *
 * ```
 *
 * @param PutExternalRefCommandInput - {@link PutExternalRefCommandInput}
 * @returns {@link PutExternalRefCommandOutput}
 * @see {@link PutExternalRefCommandInput} for command's `input` shape.
 * @see {@link PutExternalRefCommandOutput} for command's `response` shape.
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
class PutExternalRefCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "PutExternalRef", schemas_0_1.PutExternalRef$) {
}
exports.PutExternalRefCommand = PutExternalRefCommand;
