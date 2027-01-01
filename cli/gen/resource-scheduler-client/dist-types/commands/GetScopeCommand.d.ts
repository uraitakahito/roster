import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetScopeInput, GetScopeOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetScopeCommand}.
 */
export interface GetScopeCommandInput extends GetScopeInput {
}
/**
 * @public
 *
 * The output of {@link GetScopeCommand}.
 */
export interface GetScopeCommandOutput extends GetScopeOutput, __MetadataBearer {
}
declare const GetScopeCommand_base: {
    new (input: GetScopeCommandInput): import("@smithy/core/client").CommandImpl<GetScopeCommandInput, GetScopeCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (...[input]: [] | [GetScopeCommandInput]): import("@smithy/core/client").CommandImpl<GetScopeCommandInput, GetScopeCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 自動で割り当ててよい範囲と、自動を効かせているか。範囲をまだ置いていなければ、初めの値を返す。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, GetScopeCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, GetScopeCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new GetScopeCommand(input);
 * const response = await client.send(command);
 * // { // GetScopeOutput
 * //   scope: { // Scope
 * //     kinds: [ // Kinds // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     maxMinutes: Number("int"), // required
 * //     maxRuns: Number("int"), // required
 * //     maxPer30: Number("int"), // required
 * //     loadBelow: Number("int"), // required
 * //     pollSeconds: Number("int"), // required
 * //     keeperWaitMinutes: Number("int"), // required
 * //   },
 * //   auto: true || false, // required
 * // };
 *
 * ```
 *
 * @param GetScopeCommandInput - {@link GetScopeCommandInput}
 * @returns {@link GetScopeCommandOutput}
 * @see {@link GetScopeCommandInput} for command's `input` shape.
 * @see {@link GetScopeCommandOutput} for command's `response` shape.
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
export declare class GetScopeCommand extends GetScopeCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: {};
            output: GetScopeOutput;
        };
        sdk: {
            input: GetScopeCommandInput;
            output: GetScopeCommandOutput;
        };
    };
}
