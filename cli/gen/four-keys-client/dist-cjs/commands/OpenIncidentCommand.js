"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OpenIncidentCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * 障害を開く（`four-keys incident open`）。壊したデプロイは、バージョンを名指せばそれ、名指さなければ
 * 始まりより前にその repo で最後に動き始めたデプロイに結ぶ。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, OpenIncidentCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, OpenIncidentCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // OpenIncidentInput
 *   repo: "STRING_VALUE", // required
 *   title: "STRING_VALUE", // required
 *   startedAt: new Date("TIMESTAMP"),
 *   version: "STRING_VALUE",
 *   clientToken: "STRING_VALUE",
 * };
 * const command = new OpenIncidentCommand(input);
 * const response = await client.send(command);
 * // { // OpenIncidentOutput
 * //   incident: { // Incident
 * //     number: Number("long"), // required
 * //     repo: "STRING_VALUE", // required
 * //     title: "STRING_VALUE", // required
 * //     startedAt: new Date("TIMESTAMP"), // required
 * //     version: "STRING_VALUE",
 * //     causedBy: { // Deployment
 * //       id: "STRING_VALUE", // required
 * //       repo: "STRING_VALUE", // required
 * //       version: "STRING_VALUE",
 * //       imageRef: "STRING_VALUE",
 * //       digest: "STRING_VALUE",
 * //       sha: "STRING_VALUE",
 * //       startedAt: new Date("TIMESTAMP"), // required
 * //       source: "STRING_VALUE", // required
 * //       receivedAt: new Date("TIMESTAMP"), // required
 * //     },
 * //     closedAt: new Date("TIMESTAMP"),
 * //     fixedVersion: "STRING_VALUE",
 * //     endedAt: new Date("TIMESTAMP"),
 * //   },
 * // };
 *
 * ```
 *
 * @param OpenIncidentCommandInput - {@link OpenIncidentCommandInput}
 * @returns {@link OpenIncidentCommandOutput}
 * @see {@link OpenIncidentCommandInput} for command's `input` shape.
 * @see {@link OpenIncidentCommandOutput} for command's `response` shape.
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
class OpenIncidentCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "OpenIncident", schemas_0_1.OpenIncident$) {
}
exports.OpenIncidentCommand = OpenIncidentCommand;
