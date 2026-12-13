import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutRepoInput, PutRepoOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutRepoCommand}.
 */
export interface PutRepoCommandInput extends PutRepoInput {
}
/**
 * @public
 *
 * The output of {@link PutRepoCommand}.
 */
export interface PutRepoCommandOutput extends PutRepoOutput, __MetadataBearer {
}
declare const PutRepoCommand_base: {
    new (input: PutRepoCommandInput): import("@smithy/core/client").CommandImpl<PutRepoCommandInput, PutRepoCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutRepoCommandInput): import("@smithy/core/client").CommandImpl<PutRepoCommandInput, PutRepoCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 測る repo を足す・替える。替えた時も行を足し、repo ごとに新しい行を読む（同じ中身なら何も足さない）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, PutRepoCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, PutRepoCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // PutRepoInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   deployFrom: "STRING_VALUE", // required
 *   image: "STRING_VALUE",
 *   imageAliases: [ // ImageAliases
 *     "STRING_VALUE",
 *   ],
 *   recordingSince: new Date("TIMESTAMP"),
 * };
 * const command = new PutRepoCommand(input);
 * const response = await client.send(command);
 * // { // PutRepoOutput
 * //   repo: { // Repo
 * //     name: "STRING_VALUE", // required
 * //     deployFrom: "STRING_VALUE", // required
 * //     image: "STRING_VALUE",
 * //     imageAliases: [ // ImageAliases
 * //       "STRING_VALUE",
 * //     ],
 * //     recordingSince: new Date("TIMESTAMP"),
 * //     updatedAt: new Date("TIMESTAMP"), // required
 * //   },
 * // };
 *
 * ```
 *
 * @param PutRepoCommandInput - {@link PutRepoCommandInput}
 * @returns {@link PutRepoCommandOutput}
 * @see {@link PutRepoCommandInput} for command's `input` shape.
 * @see {@link PutRepoCommandOutput} for command's `response` shape.
 * @see {@link FourKeysClientResolvedConfig | config} for FourKeysClient's `config` shape.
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
export declare class PutRepoCommand extends PutRepoCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutRepoInput;
            output: PutRepoOutput;
        };
        sdk: {
            input: PutRepoCommandInput;
            output: PutRepoCommandOutput;
        };
    };
}
