import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetRequestIntervalFrameInput, GetRequestIntervalFrameOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetRequestIntervalFrameCommand}.
 */
export interface GetRequestIntervalFrameCommandInput extends GetRequestIntervalFrameInput {
}
/**
 * @public
 *
 * The output of {@link GetRequestIntervalFrameCommand}.
 */
export interface GetRequestIntervalFrameCommandOutput extends GetRequestIntervalFrameOutput, __MetadataBearer {
}
declare const GetRequestIntervalFrameCommand_base: {
    new (input: GetRequestIntervalFrameCommandInput): import("@smithy/core/client").CommandImpl<GetRequestIntervalFrameCommandInput, GetRequestIntervalFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetRequestIntervalFrameCommandInput): import("@smithy/core/client").CommandImpl<GetRequestIntervalFrameCommandInput, GetRequestIntervalFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * リクエストの間隔と cache を、heptascope の受け渡しの形（`heptascope/1` の frame）で読む（3.2.0 から。4.0.0 で名を `GetCacheGapFrame`・
 * `/api/frames/cache-gaps`・データソースの名 `castlist-cache` から替えた）。heptascope が外のデータソースとして読む。
 * - `from`・`to` は、リクエストの時刻（`at`）の窓（`from <= at < to`）。どちらも要る。`to - from` は 31 日まで（越えれば 400）。
 * - 1 行はリクエスト 1 つで、リクエストの時刻の順。列は、時刻・セッションの名・窓に出たセッションのラベルの鍵ごとの列（鍵の順）・model・agent
 *   （本会話は `main`）・結果（`hit`・`miss`・圧縮の直後の `after-compaction`）・間隔（分）・文脈の token・書いた token・外れの額（USD）・
 *   リクエストの数・外れの数・外れの割合（`aggregate` の比。値は null）。
 * - ページに分ける（7.4.0 から。前は 3.5 MiB を越える所で古い方の行を切った）。行は時刻と通し番号の順で、答えが 3.5 MiB を越える所でページを切り、
 *   続きの印を `next` に返す。続きは、同じ `from`・`to` に `next` をそのまま足して読む。`next` が無ければ、窓の行はそこまで。行は切らない
 *   （`truncated` はいつも false）。ラベルの列は窓の全部の行のセッションの鍵で決め、どのページも同じ。読む間に列が替わると、続きの問いは 400
 *   （`next` を付けずに初めから読み直す）。ページを辿る間に届いた、印より前の時刻の行は出ない（読み直せば出る）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetRequestIntervalFrameCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetRequestIntervalFrameCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetRequestIntervalFrameInput
 *   from: new Date("TIMESTAMP"), // required
 *   to: new Date("TIMESTAMP"), // required
 *   next: "STRING_VALUE",
 * };
 * const command = new GetRequestIntervalFrameCommand(input);
 * const response = await client.send(command);
 * // { // GetRequestIntervalFrameOutput
 * //   protocol: "STRING_VALUE", // required
 * //   source: { // FrameSource
 * //     name: "STRING_VALUE", // required
 * //     title: { // FrameText
 * //       ja: "STRING_VALUE", // required
 * //       en: "STRING_VALUE", // required
 * //     },
 * //   },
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
 * //   truncated: true || false, // required
 * //   truncatedBy: "STRING_VALUE",
 * //   hints: "DOCUMENT_VALUE", // required
 * //   next: "STRING_VALUE",
 * // };
 *
 * ```
 *
 * @param GetRequestIntervalFrameCommandInput - {@link GetRequestIntervalFrameCommandInput}
 * @returns {@link GetRequestIntervalFrameCommandOutput}
 * @see {@link GetRequestIntervalFrameCommandInput} for command's `input` shape.
 * @see {@link GetRequestIntervalFrameCommandOutput} for command's `response` shape.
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
export declare class GetRequestIntervalFrameCommand extends GetRequestIntervalFrameCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetRequestIntervalFrameInput;
            output: GetRequestIntervalFrameOutput;
        };
        sdk: {
            input: GetRequestIntervalFrameCommandInput;
            output: GetRequestIntervalFrameCommandOutput;
        };
    };
}
