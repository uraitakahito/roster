"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetHealthCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * 動いているかと、message-records のバージョン。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { MessageRecordsClient, GetHealthCommand } from "message-records-client"; // ES Modules import
 * // const { MessageRecordsClient, GetHealthCommand } = require("message-records-client"); // CommonJS import
 * // import type { MessageRecordsClientConfig } from "message-records-client";
 * const config = {}; // type is MessageRecordsClientConfig
 * const client = new MessageRecordsClient(config);
 * const input = {};
 * const command = new GetHealthCommand(input);
 * const response = await client.send(command);
 * // { // GetHealthOutput
 * //   status: "STRING_VALUE", // required
 * //   version: "STRING_VALUE", // required
 * //   legacySenderQueries: Number("long"), // required
 * // };
 *
 * ```
 *
 * @param GetHealthCommandInput - {@link GetHealthCommandInput}
 * @returns {@link GetHealthCommandOutput}
 * @see {@link GetHealthCommandInput} for command's `input` shape.
 * @see {@link GetHealthCommandOutput} for command's `response` shape.
 * @see {@link MessageRecordsClientResolvedConfig | config} for MessageRecordsClient's `config` shape.
 *
 * @throws {@link Forbidden} (client fault)
 *  受けない要求。`Host` が 127.0.0.1・localhost でない要求と、browser の中のページからの書く要求（`Origin` の付いた
 * `GET`・`HEAD` のほか）を断る。どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link PayloadTooLarge} (client fault)
 *  本文が上限より大きい。どの操作の前でも効く（server の守りの層。上限は server が決める）。
 *
 * @throws {@link Unavailable} (server fault)
 *  混んでいる・時間がかかりすぎた・呼ぶ先が答えない。少し待って送り直す。
 * 時間切れは、どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link MessageRecordsServiceException}
 * <p>Base exception class for all service exceptions from MessageRecords service.</p>
 *
 *
 * @public
 */
class GetHealthCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "GetHealth", schemas_0_1.GetHealth$) {
}
exports.GetHealthCommand = GetHealthCommand;
