import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { OpenIncidentInput, OpenIncidentOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link OpenIncidentCommand}.
 */
export interface OpenIncidentCommandInput extends OpenIncidentInput {
}
/**
 * @public
 *
 * The output of {@link OpenIncidentCommand}.
 */
export interface OpenIncidentCommandOutput extends OpenIncidentOutput, __MetadataBearer {
}
declare const OpenIncidentCommand_base: {
    new (input: OpenIncidentCommandInput): import("@smithy/core/client").CommandImpl<OpenIncidentCommandInput, OpenIncidentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: OpenIncidentCommandInput): import("@smithy/core/client").CommandImpl<OpenIncidentCommandInput, OpenIncidentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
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
export declare class OpenIncidentCommand extends OpenIncidentCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: OpenIncidentInput;
            output: OpenIncidentOutput;
        };
        sdk: {
            input: OpenIncidentCommandInput;
            output: OpenIncidentCommandOutput;
        };
    };
}
