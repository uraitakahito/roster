import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ImportRecordsInput, ImportRecordsOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ImportRecordsCommand}.
 */
export interface ImportRecordsCommandInput extends ImportRecordsInput {
}
/**
 * @public
 *
 * The output of {@link ImportRecordsCommand}.
 */
export interface ImportRecordsCommandOutput extends ImportRecordsOutput, __MetadataBearer {
}
declare const ImportRecordsCommand_base: {
    new (input: ImportRecordsCommandInput): import("@smithy/core/client").CommandImpl<ImportRecordsCommandInput, ImportRecordsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ImportRecordsCommandInput): import("@smithy/core/client").CommandImpl<ImportRecordsCommandInput, ImportRecordsCommandOutput, import("..").ResourceSchedulerClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 割り当てと回の記録を、判じないで入れる（host の file の仕組みが書いた物）。
 *
 * - 受けるのは「手の道の間」だけ（写しの送りと、手の道から戻す時）。「手の道の間」でなければ 409 `NotManualMode`。
 *   ただし、push の確かめの回（`mode` が `push`）と、素で打つ印の割り当てで守りが通した回（`mode` が `raw`）だけの
 *   呼びは、いつでも受ける（どちらも host が判じて流し、後から入れる。流れている回にも、長さの覚えにも入らない。
 *   素の回は、割り当ての回数にだけ数える）。
 * - 重なり・回数・load は見ない。線の値の組も照らさない。
 * - 同じ記録を 2 度入れても、行は増えない。割り当ては、Key と始まりの合う、まだ消していない行を記録の中身に
 *   替える（消した時刻が在れば、消した事にする）。消した記録は、消した時刻も同じ行が在れば、もう入っている。
 *   始まる前に取り消した（`cancel`）後に同じ Key・同じ始まりで置き直した割り当ては、新しい行。始まってから終えた
 *   （`end`）割り当てと同じ Key・同じ始まりの記録は、遅れて届いた古い記録として受け流す。
 *   回は、同じ `id` の行に、心拍と終わりを足す。終わった回は替えない。Key か `mode` の違う同じ `id` は 400
 *   （push の回の記録で、割り当ての内の回を替えさせない）。
 * - `replacePermits` が真なら、`permits` を「`ExportRecords` が出す割り当ての全て」（今効いている・先の割り当てと、
 *   いつまでを過ぎても空けていない割り当て）として扱い、並べなかった割り当てを消した事にする
 *   （始まっていれば `end`、まだなら `cancel`）。手の道から戻す時に使う。
 * - `permits` を先に、`runs` を後に入れる。どれか 1 つでも入れられなければ、何も入れない（400）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ImportRecordsCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ImportRecordsCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = { // ImportRecordsInput
 *   permits: [ // PermitRecords
 *     { // PermitRecord
 *       key: "STRING_VALUE", // required
 *       project: "STRING_VALUE", // required
 *       what: "STRING_VALUE", // required
 *       from: new Date("TIMESTAMP"), // required
 *       until: new Date("TIMESTAMP"), // required
 *       light: true || false,
 *       raw: true || false,
 *       holdsPushes: true || false,
 *       kinds: [ // Kinds
 *         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 *       ],
 *       runs: Number("int"),
 *       per30: Number("int"),
 *       removed: new Date("TIMESTAMP"),
 *       removedHow: "end" || "cancel",
 *     },
 *   ],
 *   replacePermits: true || false,
 *   runs: [ // RunRecords
 *     { // RunRecord
 *       id: "STRING_VALUE", // required
 *       key: "STRING_VALUE", // required
 *       project: "STRING_VALUE", // required
 *       role: "STRING_VALUE",
 *       kind: "STRING_VALUE", // required
 *       mode: "permit" || "short" || "raw" || "push", // required
 *       at: new Date("TIMESTAMP"), // required
 *       permitFrom: new Date("TIMESTAMP"),
 *       light: true || false,
 *       worktree: "STRING_VALUE", // required
 *       realWorktree: "STRING_VALUE",
 *       repo: "STRING_VALUE",
 *       dir: "STRING_VALUE", // required
 *       shape: "STRING_VALUE", // required
 *       print: "STRING_VALUE",
 *       target: "STRING_VALUE",
 *       command: "STRING_VALUE", // required
 *       load1: Number("double"),
 *       pid: Number("long"),
 *       pidStarted: "STRING_VALUE",
 *       idle: true || false,
 *       beat: new Date("TIMESTAMP"),
 *       ended: new Date("TIMESTAMP"),
 *       endedHow: "end" || "gone",
 *       seconds: Number("double"),
 *       status: Number("int"),
 *       signal: "STRING_VALUE",
 *       stopped: "STRING_VALUE",
 *       stuck: true || false,
 *       built: Number("double"),
 *     },
 *   ],
 *   by: "STRING_VALUE", // required
 * };
 * const command = new ImportRecordsCommand(input);
 * const response = await client.send(command);
 * // { // ImportRecordsOutput
 * //   manual: true || false, // required
 * //   permitsAdded: Number("int"), // required
 * //   permitsKnown: Number("int"), // required
 * //   permitsRemoved: Number("int"), // required
 * //   runsAdded: Number("int"), // required
 * //   runsKnown: Number("int"), // required
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ImportRecordsCommandInput - {@link ImportRecordsCommandInput}
 * @returns {@link ImportRecordsCommandOutput}
 * @see {@link ImportRecordsCommandInput} for command's `input` shape.
 * @see {@link ImportRecordsCommandOutput} for command's `response` shape.
 * @see {@link ResourceSchedulerClientResolvedConfig | config} for ResourceSchedulerClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link NotManualMode} (client fault)
 *  「手の道の間」でないので、判じないで入れる記録は受けない（割り当てと回は、判じる操作で書く）。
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
export declare class ImportRecordsCommand extends ImportRecordsCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ImportRecordsInput;
            output: ImportRecordsOutput;
        };
        sdk: {
            input: ImportRecordsCommandInput;
            output: ImportRecordsCommandOutput;
        };
    };
}
