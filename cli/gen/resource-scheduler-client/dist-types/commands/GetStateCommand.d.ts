import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetStateInput, GetStateOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetStateCommand}.
 */
export interface GetStateCommandInput extends GetStateInput {
}
/**
 * @public
 *
 * The output of {@link GetStateCommand}.
 */
export interface GetStateCommandOutput extends GetStateOutput, __MetadataBearer {
}
declare const GetStateCommand_base: {
    new (input: GetStateCommandInput): import("@smithy/core/client").CommandImpl<GetStateCommandInput, GetStateCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetStateCommandInput]): import("@smithy/core/client").CommandImpl<GetStateCommandInput, GetStateCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * host の今の状態（計測 machine-metrics から読んだ値）と、その値が判じに使えるほど新しいか。
 *
 * - 計測に聞けない時も 200 で返す。問いが 1 つでも落ちれば `usable` は false で、`metricsError` に訳の鍵が入る。
 * - `usable` が false の間、resource-scheduler は割り当てを自動で出さない。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, GetStateCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, GetStateCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new GetStateCommand(input);
 * const response = await client.send(command);
 * // { // GetStateOutput
 * //   now: new Date("TIMESTAMP"), // required
 * //   usable: true || false, // required
 * //   sources: [ // Sources // required
 * //     { // Source
 * //       name: "STRING_VALUE", // required
 * //       status: "fresh" || "stale" || "future" || "missing", // required
 * //       seconds: Number("long"),
 * //     },
 * //   ],
 * //   load1: Number("double"),
 * //   cores: Number("int"),
 * //   usedCores: Number("double"),
 * //   memoryPressure: Number("int"),
 * //   containers: [ // NamedCoresList // required
 * //     { // NamedCores
 * //       name: "STRING_VALUE", // required
 * //       cores: Number("double"), // required
 * //     },
 * //   ],
 * //   processes: [ // required
 * //     {
 * //       name: "STRING_VALUE", // required
 * //       cores: Number("double"), // required
 * //     },
 * //   ],
 * //   metricsError: "STRING_VALUE",
 * // };
 *
 * ```
 *
 * @param GetStateCommandInput - {@link GetStateCommandInput}
 * @returns {@link GetStateCommandOutput}
 * @see {@link GetStateCommandInput} for command's `input` shape.
 * @see {@link GetStateCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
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
 *  混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
 * 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
 *
 * @throws {@link ResourceSchedulerServiceException}
 * <p>Base exception class for all service exceptions from ResourceScheduler service.</p>
 *
 *
 * @public
 */
export declare class GetStateCommand extends GetStateCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetStateOutput;
        };
        sdk: {
            input: GetStateCommandInput;
            output: GetStateCommandOutput;
        };
    };
}
