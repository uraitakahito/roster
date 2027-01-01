import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { DismissGapInput, DismissGapOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link DismissGapCommand}.
 */
export interface DismissGapCommandInput extends DismissGapInput {
}
/**
 * @public
 *
 * The output of {@link DismissGapCommand}.
 */
export interface DismissGapCommandOutput extends DismissGapOutput, __MetadataBearer {
}
declare const DismissGapCommand_base: {
    new (input: DismissGapCommandInput): import("@smithy/core/client").CommandImpl<DismissGapCommandInput, DismissGapCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: DismissGapCommandInput): import("@smithy/core/client").CommandImpl<DismissGapCommandInput, DismissGapCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 記し忘れの候補「直しのバージョンで、記した障害に結ばれていない」（`fix-without-incident`）を、障害でないと記して外す
 * （行を足す。外すのは候補だけで、デプロイの数・リードタイム・変更障害率・復元時間は変えない）。バージョンは、その repo に
 * 記したデプロイのある物だけ（無ければ 404）。同じバージョンの 2 度目は 409。戻す手は無い（後で障害と分かれば、障害を記せば数に入る）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, DismissGapCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, DismissGapCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // DismissGapInput
 *   owner: "STRING_VALUE", // required
 *   name: "STRING_VALUE", // required
 *   version: "STRING_VALUE", // required
 *   reason: "STRING_VALUE", // required
 * };
 * const command = new DismissGapCommand(input);
 * const response = await client.send(command);
 * // {};
 *
 * ```
 *
 * @param DismissGapCommandInput - {@link DismissGapCommandInput}
 * @returns {@link DismissGapCommandOutput}
 * @see {@link DismissGapCommandInput} for command's `input` shape.
 * @see {@link DismissGapCommandOutput} for command's `response` shape.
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
export declare class DismissGapCommand extends DismissGapCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: DismissGapInput;
            output: {};
        };
        sdk: {
            input: DismissGapCommandInput;
            output: DismissGapCommandOutput;
        };
    };
}
