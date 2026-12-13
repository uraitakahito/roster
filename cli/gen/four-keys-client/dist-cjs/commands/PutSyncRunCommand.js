"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PutSyncRunCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * 取り込みの 1 回を記す。次の回は、種類ごとの最後の印（cursor）から取る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutSyncRunCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutSyncRunCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutSyncRunInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   kind: "STRING_VALUE", // required
 *   cursor: "STRING_VALUE",
 *   startedAt: new Date("TIMESTAMP"), // required
 *   finishedAt: new Date("TIMESTAMP"), // required
 *   summary: "STRING_VALUE", // required
 * };
 * const command = new PutSyncRunCommand(input);
 * const response = await client.send(command);
 * // {};
 *
 * ```
 *
 * @param PutSyncRunCommandInput - {@link PutSyncRunCommandInput}
 * @returns {@link PutSyncRunCommandOutput}
 * @see {@link PutSyncRunCommandInput} for command's `input` shape.
 * @see {@link PutSyncRunCommandOutput} for command's `response` shape.
 * @see {@link FourKeysClientResolvedConfig | config} for FourKeysClient's `config` shape.
 *
 * @throws {@link NotFound} (client fault)
 *  名指した物が無い。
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
 * @public
 */
class PutSyncRunCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "PutSyncRun", schemas_0_1.PutSyncRun$) {
}
exports.PutSyncRunCommand = PutSyncRunCommand;
