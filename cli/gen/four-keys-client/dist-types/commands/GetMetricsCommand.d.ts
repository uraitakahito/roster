import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetMetricsInput, GetMetricsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetMetricsCommand}.
 */
export interface GetMetricsCommandInput extends GetMetricsInput {
}
/**
 * @public
 *
 * The output of {@link GetMetricsCommand}.
 */
export interface GetMetricsCommandOutput extends GetMetricsOutput, __MetadataBearer {
}
declare const GetMetricsCommand_base: {
    new (input: GetMetricsCommandInput): import("@smithy/core/client").CommandImpl<GetMetricsCommandInput, GetMetricsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetMetricsCommandInput]): import("@smithy/core/client").CommandImpl<GetMetricsCommandInput, GetMetricsCommandOutput, import("..").FourKeysClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 4 つの数を、repo ごと・週ごと（ISO の週・UTC）と窓の全体で返す。
 * 窓は `from` を含み `to` を含まない。書かなければ、`to` は今の週の終わり（次の月曜）、`from` はその 12 週前。
 * 推し量り（起こし直しの記録が無い release のデプロイ・記し始める前の直しのバージョンの障害）は、既定で変更障害率とデプロイの頻度に入れ、
 * 復元時間には入れない。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { FourKeysClient, GetMetricsCommand } from "four-keys-client"; // ES Modules import
 * // const { FourKeysClient, GetMetricsCommand } = require("four-keys-client"); // CommonJS import
 * // import type { FourKeysClientConfig } from "four-keys-client";
 * const config = {}; // type is FourKeysClientConfig
 * const client = new FourKeysClient(config);
 * const input = { // GetMetricsInput
 *   repo: "STRING_VALUE",
 *   recordedOnly: true || false,
 *   withInferred: true || false,
 *   from: new Date("TIMESTAMP"),
 *   to: new Date("TIMESTAMP"),
 * };
 * const command = new GetMetricsCommand(input);
 * const response = await client.send(command);
 * // { // GetMetricsOutput
 * //   from: new Date("TIMESTAMP"), // required
 * //   to: new Date("TIMESTAMP"), // required
 * //   repos: [ // RepoNumbersList // required
 * //     { // RepoNumbers
 * //       repo: "STRING_VALUE", // required
 * //       deployFrom: "STRING_VALUE", // required
 * //       weeks: [ // WeekNumbersList // required
 * //         { // WeekNumbers
 * //           week: "STRING_VALUE", // required
 * //           monday: "STRING_VALUE", // required
 * //           numbers: { // Numbers
 * //             deployments: Number("int"), // required
 * //             failedDeployments: Number("int"), // required
 * //             inferredFailedDeployments: Number("int"), // required
 * //             changes: Number("int"), // required
 * //             leadTimeMedianHours: Number("double"),
 * //             codingMedianHours: Number("double"),
 * //             pickupMedianHours: Number("double"),
 * //             reviewMedianHours: Number("double"),
 * //             deployMedianHours: Number("double"),
 * //             changeFailureRate: Number("double"),
 * //             recoveries: Number("int"), // required
 * //             recoveryMedianHours: Number("double"),
 * //           },
 * //         },
 * //       ],
 * //       total: {
 * //         deployments: Number("int"), // required
 * //         failedDeployments: Number("int"), // required
 * //         inferredFailedDeployments: Number("int"), // required
 * //         changes: Number("int"), // required
 * //         leadTimeMedianHours: Number("double"),
 * //         codingMedianHours: Number("double"),
 * //         pickupMedianHours: Number("double"),
 * //         reviewMedianHours: Number("double"),
 * //         deployMedianHours: Number("double"),
 * //         changeFailureRate: Number("double"),
 * //         recoveries: Number("int"), // required
 * //         recoveryMedianHours: Number("double"),
 * //       },
 * //       levels: { // Levels
 * //         deploymentFrequency: "STRING_VALUE",
 * //         leadTime: "STRING_VALUE",
 * //         changeFailureRate: "STRING_VALUE",
 * //         recoveryTime: "STRING_VALUE",
 * //       },
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param GetMetricsCommandInput - {@link GetMetricsCommandInput}
 * @returns {@link GetMetricsCommandOutput}
 * @see {@link GetMetricsCommandInput} for command's `input` shape.
 * @see {@link GetMetricsCommandOutput} for command's `response` shape.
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
export declare class GetMetricsCommand extends GetMetricsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetMetricsInput;
            output: GetMetricsOutput;
        };
        sdk: {
            input: GetMetricsCommandInput;
            output: GetMetricsCommandOutput;
        };
    };
}
