"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VoidDeploymentCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * 間違えて記したデプロイを取り消す（行は消さず、取り消しの行を足す。数・一覧・候補から除く）。同じデプロイの 2 度目は 409。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, VoidDeploymentCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, VoidDeploymentCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // VoidDeploymentInput
 *   id: "STRING_VALUE", // required
 *   reason: "STRING_VALUE", // required
 * };
 * const command = new VoidDeploymentCommand(input);
 * const response = await client.send(command);
 * // {};
 *
 * ```
 *
 * @param VoidDeploymentCommandInput - {@link VoidDeploymentCommandInput}
 * @returns {@link VoidDeploymentCommandOutput}
 * @see {@link VoidDeploymentCommandInput} for command's `input` shape.
 * @see {@link VoidDeploymentCommandOutput} for command's `response` shape.
 * @see {@link FourKeysClientResolvedConfig | config} for FourKeysClient's `config` shape.
 *
 * @throws {@link NotFound} (client fault)
 *  名指した物が無い。
 *
 * @throws {@link Conflict} (client fault)
 *  同じ id の物がもうあり、中身が違う。か、閉じた障害をもう 1 度閉じる。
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
class VoidDeploymentCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "VoidDeployment", schemas_0_1.VoidDeployment$) {
}
exports.VoidDeploymentCommand = VoidDeploymentCommand;
