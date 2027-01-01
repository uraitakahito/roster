import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutDeploymentInput, PutDeploymentOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutDeploymentCommand}.
 */
export interface PutDeploymentCommandInput extends PutDeploymentInput {
}
/**
 * @public
 *
 * The output of {@link PutDeploymentCommand}.
 */
export interface PutDeploymentCommandOutput extends PutDeploymentOutput, __MetadataBearer {
}
declare const PutDeploymentCommand_base: {
    new (input: PutDeploymentCommandInput): import("@smithy/core/client").CommandImpl<PutDeploymentCommandInput, PutDeploymentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutDeploymentCommandInput): import("@smithy/core/client").CommandImpl<PutDeploymentCommandInput, PutDeploymentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * デプロイを記す（roster の起こし直し・CLI の `four-keys deploy`）。同じ id で同じ中身なら何もしない（送り直しのため）。
 * バージョン・digest・sha のどれかが要る（merge をデプロイと数える repo は sha だけ）。repo は、名か、repo の image の名・前の名から引く。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutDeploymentCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutDeploymentCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutDeploymentInput
 *   id: "STRING_VALUE", // required
 *   repo: "STRING_VALUE",
 *   version: "STRING_VALUE",
 *   imageRef: "STRING_VALUE",
 *   digest: "STRING_VALUE",
 *   sha: "STRING_VALUE",
 *   startedAt: new Date("TIMESTAMP"), // required
 *   source: "STRING_VALUE", // required
 * };
 * const command = new PutDeploymentCommand(input);
 * const response = await client.send(command);
 * // { // PutDeploymentOutput
 * //   deployment: { // Deployment
 * //     id: "STRING_VALUE", // required
 * //     repo: "STRING_VALUE", // required
 * //     version: "STRING_VALUE",
 * //     imageRef: "STRING_VALUE",
 * //     digest: "STRING_VALUE",
 * //     sha: "STRING_VALUE",
 * //     startedAt: new Date("TIMESTAMP"), // required
 * //     source: "STRING_VALUE", // required
 * //     receivedAt: new Date("TIMESTAMP"), // required
 * //   },
 * //   created: true || false, // required
 * // };
 *
 * ```
 *
 * @param PutDeploymentCommandInput - {@link PutDeploymentCommandInput}
 * @returns {@link PutDeploymentCommandOutput}
 * @see {@link PutDeploymentCommandInput} for command's `input` shape.
 * @see {@link PutDeploymentCommandOutput} for command's `response` shape.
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
export declare class PutDeploymentCommand extends PutDeploymentCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutDeploymentInput;
            output: PutDeploymentOutput;
        };
        sdk: {
            input: PutDeploymentCommandInput;
            output: PutDeploymentCommandOutput;
        };
    };
}
