import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ImportHandAsksInput, ImportHandAsksOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ImportHandAsksCommand}.
 */
export interface ImportHandAsksCommandInput extends ImportHandAsksInput {
}
/**
 * @public
 *
 * The output of {@link ImportHandAsksCommand}.
 */
export interface ImportHandAsksCommandOutput extends ImportHandAsksOutput, __MetadataBearer {
}
declare const ImportHandAsksCommand_base: {
    new (input: ImportHandAsksCommandInput): import("@smithy/core/client").CommandImpl<ImportHandAsksCommandInput, ImportHandAsksCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ImportHandAsksCommandInput): import("@smithy/core/client").CommandImpl<ImportHandAsksCommandInput, ImportHandAsksCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 手の道の頼みと答えの記録を、判じないで入れる（host の file の仕組みが残した物）。
 *
 * - 割り当ての判じには使わない（割り当てと回の表には触れない）ので、「手の道の間」でなくても受ける。
 * - 同じ記録を 2 度入れても、行は増えない（頼みは `id`、答えは Key・時刻・形）。同じ `id` で Key の違う頼みは 400。
 * - `asks` を先に、`answers` を後に入れる。どれか 1 つでも入れられなければ、何も入れない（400）。
 * - 答えの `ask` は、入っていない頼みの id でもよい（頼みの行が刈られた後の答え）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ImportHandAsksCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ImportHandAsksCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // ImportHandAsksInput
 *   asks: [ // HandAsks
 *     { // HandAsk
 *       id: "STRING_VALUE", // required
 *       at: new Date("TIMESTAMP"), // required
 *       key: "STRING_VALUE", // required
 *       project: "STRING_VALUE", // required
 *       what: "STRING_VALUE", // required
 *       minutes: Number("int"), // required
 *       load1: Number("double"),
 *     },
 *   ],
 *   answers: [ // HandAnswers
 *     { // HandAnswer
 *       at: new Date("TIMESTAMP"), // required
 *       key: "STRING_VALUE", // required
 *       project: "STRING_VALUE", // required
 *       how: "permit" || "ahead" || "hold" || "busy" || "load", // required
 *       ask: "STRING_VALUE",
 *       what: "STRING_VALUE", // required
 *       load1: Number("double"),
 *       minutes: Number("int"),
 *       permitFrom: new Date("TIMESTAMP"),
 *       permitUntil: new Date("TIMESTAMP"),
 *       light: true || false,
 *       raw: true || false,
 *       holdsPushes: true || false,
 *       kinds: [ // Kinds
 *         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 *       ],
 *       runs: Number("int"),
 *       per30: Number("int"),
 *       retry: new Date("TIMESTAMP"),
 *       holding: Number("int"),
 *     },
 *   ],
 *   by: "STRING_VALUE", // required
 * };
 * const command = new ImportHandAsksCommand(input);
 * const response = await client.send(command);
 * // { // ImportHandAsksOutput
 * //   asksAdded: Number("int"), // required
 * //   asksKnown: Number("int"), // required
 * //   answersAdded: Number("int"), // required
 * //   answersKnown: Number("int"), // required
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ImportHandAsksCommandInput - {@link ImportHandAsksCommandInput}
 * @returns {@link ImportHandAsksCommandOutput}
 * @see {@link ImportHandAsksCommandInput} for command's `input` shape.
 * @see {@link ImportHandAsksCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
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
export declare class ImportHandAsksCommand extends ImportHandAsksCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ImportHandAsksInput;
            output: ImportHandAsksOutput;
        };
        sdk: {
            input: ImportHandAsksCommandInput;
            output: ImportHandAsksCommandOutput;
        };
    };
}
