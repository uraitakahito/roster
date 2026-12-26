import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetUsageFrameInput, GetUsageFrameOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetUsageFrameCommand}.
 */
export interface GetUsageFrameCommandInput extends GetUsageFrameInput {
}
/**
 * @public
 *
 * The output of {@link GetUsageFrameCommand}.
 */
export interface GetUsageFrameCommandOutput extends GetUsageFrameOutput, __MetadataBearer {
}
declare const GetUsageFrameCommand_base: {
    new (input: GetUsageFrameCommandInput): import("@smithy/core/client").CommandImpl<GetUsageFrameCommandInput, GetUsageFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetUsageFrameCommandInput): import("@smithy/core/client").CommandImpl<GetUsageFrameCommandInput, GetUsageFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 使用量・出来事・仕事の表を、heptascope の受け渡しの形（`heptascope/1` の frame）で読む（5.1.0 から）。heptascope が外のデータソース
 * （`castlist`）として読む。列・見せる名・手がかりは、hexascope（今の heptascope）が組み込みの翻訳で作っていた 3 つの表と同じ。
 * - `table` は表の名（`usage`（使用量）・`events`（出来事）・`work`（仕事））。無ければ `usage`。ほかの名は 400。
 * - `from`・`to` は時刻の窓（`from <= 時刻 < to`）。どちらも要る。`to - from` は 366 日まで（越えれば 400）。時刻は、使用量は区間の
 *   終わり（`toAt`）、出来事は castlist が受けた時刻（`receivedAt`）、仕事は起きた時刻（`occurredAt`）。
 * - 1 行は、使用量の行（額の内訳を持つ行だけ）・出来事・仕事の出来事の 1 つで、時刻の順（同じ時刻は受けた順）。
 * - ページに分ける。答えが 3.5 MiB を越える所でページを切り、続きの印を `next` に返す。続きは、同じ `table`・`from`・`to` に `next` を
 *   そのまま足して読む。`next` が無ければ、窓の行はそこまで。行は切らない（`truncated` はいつも false）。
 *   ページを辿る間に届いた行は、出ないことがある（使用量と仕事の時刻は送り手が決めるので、読み終えた所より前に入りうる。読み直せば出る）。
 * - `hints.tables` は、この口が持つ表の一覧（初めが既定の表）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetUsageFrameCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetUsageFrameCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetUsageFrameInput
 *   from: new Date("TIMESTAMP"), // required
 *   to: new Date("TIMESTAMP"), // required
 *   table: "STRING_VALUE",
 *   next: "STRING_VALUE",
 * };
 * const command = new GetUsageFrameCommand(input);
 * const response = await client.send(command);
 * // { // GetUsageFrameOutput
 * //   protocol: "STRING_VALUE", // required
 * //   source: { // FrameSource
 * //     name: "STRING_VALUE", // required
 * //     title: { // FrameText
 * //       ja: "STRING_VALUE", // required
 * //       en: "STRING_VALUE", // required
 * //     },
 * //   },
 * //   table: "STRING_VALUE", // required
 * //   from: new Date("TIMESTAMP"), // required
 * //   to: new Date("TIMESTAMP"), // required
 * //   asOf: new Date("TIMESTAMP"), // required
 * //   fields: [ // FrameFields // required
 * //     { // FrameField
 * //       name: "STRING_VALUE", // required
 * //       type: "STRING_VALUE", // required
 * //       role: "STRING_VALUE", // required
 * //       label: {
 * //         ja: "STRING_VALUE", // required
 * //         en: "STRING_VALUE", // required
 * //       },
 * //       description: {
 * //         ja: "STRING_VALUE", // required
 * //         en: "STRING_VALUE", // required
 * //       },
 * //       unit: "STRING_VALUE",
 * //       currency: "STRING_VALUE",
 * //       log: true || false,
 * //       floor: Number("double"),
 * //       bucket: "STRING_VALUE",
 * //       key: true || false,
 * //       entity: "STRING_VALUE",
 * //       hidden: true || false,
 * //       aggregate: "DOCUMENT_VALUE",
 * //       decimals: "DOCUMENT_VALUE",
 * //       term: "STRING_VALUE",
 * //       links: [ // FrameLinks
 * //         { // FrameLink
 * //           url: "STRING_VALUE", // required
 * //           label: { // FrameLinkLabel
 * //             ja: "STRING_VALUE",
 * //             en: "STRING_VALUE",
 * //           },
 * //           except: [ // FrameLinkExcept
 * //             "STRING_VALUE",
 * //           ],
 * //         },
 * //       ],
 * //       valueNotes: { // FrameValueNotes
 * //         page: "STRING_VALUE",
 * //         items: { // FrameValueNoteItems // required
 * //           "<keys>": { // FrameValueNote
 * //             text: { // FrameValueNoteText
 * //               ja: "STRING_VALUE",
 * //               en: "STRING_VALUE",
 * //             },
 * //             url: "STRING_VALUE",
 * //           },
 * //         },
 * //       },
 * //     },
 * //   ],
 * //   values: [ // FrameColumns // required
 * //     [ // FrameColumn
 * //       "DOCUMENT_VALUE",
 * //     ],
 * //   ],
 * //   next: "STRING_VALUE",
 * //   truncated: true || false, // required
 * //   hints: "DOCUMENT_VALUE", // required
 * // };
 *
 * ```
 *
 * @param GetUsageFrameCommandInput - {@link GetUsageFrameCommandInput}
 * @returns {@link GetUsageFrameCommandOutput}
 * @see {@link GetUsageFrameCommandInput} for command's `input` shape.
 * @see {@link GetUsageFrameCommandOutput} for command's `response` shape.
 * @see {@link CastlistClientResolvedConfig | config} for CastlistClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link Unavailable} (server fault)
 *  混んでいる・時間がかかりすぎた・呼ぶ先が答えない。少し待って送り直す。
 * 時間切れは、どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link InternalError} (server fault)
 *  server の中で失敗した（DB の誤りなど）。送り直しても直らない見込みなので、@retryable は付けない。
 * 訳は server の記録に書き、答えの `message` は決まった字にする（中の誤りの字を外に出さない）。
 *
 * @throws {@link Forbidden} (client fault)
 *  受けない要求。`Host` が 127.0.0.1・localhost でない要求と、browser の中のページからの書く要求（`Origin` の付いた
 * `GET`・`HEAD` のほか）を断る。どの操作の前でも効く（server の守りの層）。
 *
 * @throws {@link PayloadTooLarge} (client fault)
 *  本文が上限より大きい。どの操作の前でも効く（server の守りの層。上限は server が決める）。
 *
 * @throws {@link CastlistServiceException}
 * <p>Base exception class for all service exceptions from Castlist service.</p>
 *
 *
 * @public
 */
export declare class GetUsageFrameCommand extends GetUsageFrameCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetUsageFrameInput;
            output: GetUsageFrameOutput;
        };
        sdk: {
            input: GetUsageFrameCommandInput;
            output: GetUsageFrameCommandOutput;
        };
    };
}
