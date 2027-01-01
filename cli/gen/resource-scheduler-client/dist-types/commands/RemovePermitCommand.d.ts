import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { RemovePermitInput, RemovePermitOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link RemovePermitCommand}.
 */
export interface RemovePermitCommandInput extends RemovePermitInput {
}
/**
 * @public
 *
 * The output of {@link RemovePermitCommand}.
 */
export interface RemovePermitCommandOutput extends RemovePermitOutput, __MetadataBearer {
}
declare const RemovePermitCommand_base: {
    new (input: RemovePermitCommandInput): import("@smithy/core/client").CommandImpl<RemovePermitCommandInput, RemovePermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: RemovePermitCommandInput): import("@smithy/core/client").CommandImpl<RemovePermitCommandInput, RemovePermitCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 割り当てを消す。Key と始まり（秒まで）の両方が合う割り当てだけを消す。
 *
 * - `end` は始まった割り当てだけ、`cancel` はまだ始まっていない割り当てだけを消す。
 * - 消せるのは、空けていない割り当てだけ（`ListPermits` が返す物）。
 * - 合う割り当てが無ければ、何も消さずに `removed: false` を返す（遅れて届いた知らせで、後の割り当てを消さないため）。
 * - 消した割り当ても、歴史として DB に残る。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, RemovePermitCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, RemovePermitCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // RemovePermitInput
 *   key: "STRING_VALUE", // required
 *   from: new Date("TIMESTAMP"), // required
 *   how: "end" || "cancel", // required
 *   by: "STRING_VALUE", // required
 * };
 * const command = new RemovePermitCommand(input);
 * const response = await client.send(command);
 * // { // RemovePermitOutput
 * //   removed: true || false, // required
 * //   permit: { // Permit
 * //     id: Number("long"), // required
 * //     key: "STRING_VALUE", // required
 * //     project: "STRING_VALUE", // required
 * //     what: "STRING_VALUE", // required
 * //     from: new Date("TIMESTAMP"), // required
 * //     until: new Date("TIMESTAMP"), // required
 * //     light: true || false, // required
 * //     pair: true || false, // required
 * //     raw: true || false, // required
 * //     holdsPushes: true || false, // required
 * //     kinds: [ // Kinds // required
 * //       "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //     ],
 * //     runs: Number("int"),
 * //     per30: Number("int"),
 * //     heldUntil: new Date("TIMESTAMP"),
 * //   },
 * //   others: [ // Permits // required
 * //     {
 * //       id: Number("long"), // required
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       what: "STRING_VALUE", // required
 * //       from: new Date("TIMESTAMP"), // required
 * //       until: new Date("TIMESTAMP"), // required
 * //       light: true || false, // required
 * //       pair: true || false, // required
 * //       raw: true || false, // required
 * //       holdsPushes: true || false, // required
 * //       kinds: [ // required
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       heldUntil: new Date("TIMESTAMP"),
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param RemovePermitCommandInput - {@link RemovePermitCommandInput}
 * @returns {@link RemovePermitCommandOutput}
 * @see {@link RemovePermitCommandInput} for command's `input` shape.
 * @see {@link RemovePermitCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link ManualMode} (client fault)
 *  「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
 * 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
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
export declare class RemovePermitCommand extends RemovePermitCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: RemovePermitInput;
            output: RemovePermitOutput;
        };
        sdk: {
            input: RemovePermitCommandInput;
            output: RemovePermitCommandOutput;
        };
    };
}
