import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { VoidDeploymentInput, VoidDeploymentOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link VoidDeploymentCommand}.
 */
export interface VoidDeploymentCommandInput extends VoidDeploymentInput {
}
/**
 * @public
 *
 * The output of {@link VoidDeploymentCommand}.
 */
export interface VoidDeploymentCommandOutput extends VoidDeploymentOutput, __MetadataBearer {
}
declare const VoidDeploymentCommand_base: {
    new (input: VoidDeploymentCommandInput): import("@smithy/core/client").CommandImpl<VoidDeploymentCommandInput, VoidDeploymentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: VoidDeploymentCommandInput): import("@smithy/core/client").CommandImpl<VoidDeploymentCommandInput, VoidDeploymentCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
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
export declare class VoidDeploymentCommand extends VoidDeploymentCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: VoidDeploymentInput;
            output: {};
        };
        sdk: {
            input: VoidDeploymentCommandInput;
            output: VoidDeploymentCommandOutput;
        };
    };
}
