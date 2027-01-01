import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutImageVersionsInput, PutImageVersionsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutImageVersionsCommand}.
 */
export interface PutImageVersionsCommandInput extends PutImageVersionsInput {
}
/**
 * @public
 *
 * The output of {@link PutImageVersionsCommand}.
 */
export interface PutImageVersionsCommandOutput extends PutImageVersionsOutput, __MetadataBearer {
}
declare const PutImageVersionsCommand_base: {
    new (input: PutImageVersionsCommandInput): import("@smithy/core/client").CommandImpl<PutImageVersionsCommandInput, PutImageVersionsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutImageVersionsCommandInput): import("@smithy/core/client").CommandImpl<PutImageVersionsCommandInput, PutImageVersionsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * digest だけで起こしたデプロイのバージョンを足す（CLI の sync が ghcr の packages から読んで送る。AI-55・review-24）。
 * デプロイの行は書き換えず、読む時（数・推し量り・候補・一覧）に、バージョンの無いデプロイのバージョンをこの記録から引く。
 * 同じ digest にもう違うバージョンがあれば、前の物を残して conflicts に数える。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutImageVersionsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutImageVersionsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutImageVersionsInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   versions: [ // ImageVersionList // required
 *     { // ImageVersion
 *       digest: "STRING_VALUE", // required
 *       version: "STRING_VALUE", // required
 *     },
 *   ],
 * };
 * const command = new PutImageVersionsCommand(input);
 * const response = await client.send(command);
 * // { // PutImageVersionsOutput
 * //   added: Number("int"), // required
 * //   known: Number("int"), // required
 * //   conflicts: Number("int"), // required
 * // };
 *
 * ```
 *
 * @param PutImageVersionsCommandInput - {@link PutImageVersionsCommandInput}
 * @returns {@link PutImageVersionsCommandOutput}
 * @see {@link PutImageVersionsCommandInput} for command's `input` shape.
 * @see {@link PutImageVersionsCommandOutput} for command's `response` shape.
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
export declare class PutImageVersionsCommand extends PutImageVersionsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutImageVersionsInput;
            output: PutImageVersionsOutput;
        };
        sdk: {
            input: PutImageVersionsCommandInput;
            output: PutImageVersionsCommandOutput;
        };
    };
}
