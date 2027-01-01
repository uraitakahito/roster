import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { CloseIncidentInput, CloseIncidentOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link CloseIncidentCommand}.
 */
export interface CloseIncidentCommandInput extends CloseIncidentInput {
}
/**
 * @public
 *
 * The output of {@link CloseIncidentCommand}.
 */
export interface CloseIncidentCommandOutput extends CloseIncidentOutput, __MetadataBearer {
}
declare const CloseIncidentCommand_base: {
    new (input: CloseIncidentCommandInput): import("@smithy/core/client").CommandImpl<CloseIncidentCommandInput, CloseIncidentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: CloseIncidentCommandInput): import("@smithy/core/client").CommandImpl<CloseIncidentCommandInput, CloseIncidentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 障害を閉じる（`four-keys incident close`）。直したバージョンを名指せば、そのバージョンのデプロイが動き始めた時が終わり。
 * 名指さなければ、閉じた時が終わり。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, CloseIncidentCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, CloseIncidentCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // CloseIncidentInput
 *   number: Number("long"), // required
 *   closedAt: new Date("TIMESTAMP"),
 *   version: "STRING_VALUE",
 * };
 * const command = new CloseIncidentCommand(input);
 * const response = await client.send(command);
 * // { // CloseIncidentOutput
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
 * @param CloseIncidentCommandInput - {@link CloseIncidentCommandInput}
 * @returns {@link CloseIncidentCommandOutput}
 * @see {@link CloseIncidentCommandInput} for command's `input` shape.
 * @see {@link CloseIncidentCommandOutput} for command's `response` shape.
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
export declare class CloseIncidentCommand extends CloseIncidentCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: CloseIncidentInput;
            output: CloseIncidentOutput;
        };
        sdk: {
            input: CloseIncidentCommandInput;
            output: CloseIncidentCommandOutput;
        };
    };
}
