import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { GetToolUseFrameInput, GetToolUseFrameOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link GetToolUseFrameCommand}.
 */
export interface GetToolUseFrameCommandInput extends GetToolUseFrameInput {
}
/**
 * @public
 *
 * The output of {@link GetToolUseFrameCommand}.
 */
export interface GetToolUseFrameCommandOutput extends GetToolUseFrameOutput, __MetadataBearer {
}
declare const GetToolUseFrameCommand_base: {
    new (input: GetToolUseFrameCommandInput): import("@smithy/core/client").CommandImpl<GetToolUseFrameCommandInput, GetToolUseFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: GetToolUseFrameCommandInput): import("@smithy/core/client").CommandImpl<GetToolUseFrameCommandInput, GetToolUseFrameCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 道具の呼びを、セッションと 1 時間ごとに束ねて、heptascope の受け渡しの形（`heptascope/1` の frame）で読む（3.2.0 から）。
 * heptascope が外のデータソース（`tool-use`）として読む。行の元は、Claude Code が OTLP で送った出来事（`POST /v1/logs`）。
 * - `from`・`to` は、出来事の時刻（`at`）の窓（`from <= at < to`）。どちらも要る。`to - from` は 31 日まで（越えれば 400）。
 * - 1 行は「セッション × 1 時間」で、時刻の順。会話の id（`claude.session` の結び付き）を、その値を初めに持ったセッションに当てる。
 *   当たるセッションの無い出来事は捨て、数を `notes.unboundRows` に出す。
 * - 列は、時刻（1 時間の始め。窓の始めが時の途中なら、初めの時の行は窓の始め）・セッションの id（隠した列）・セッションの名・窓に出たセッションのラベルの鍵ごとの列（鍵の順）・
 *   本会話と subagent のリクエスト・ほかのリクエスト・道具の呼び・JavaScript の中の呼び・model がじかに出した呼び・REPL の
 *   回・出来なかった呼び・結果の大きさ（byte）・リクエストごとの呼び（`aggregate` の比。値は null）・JavaScript の中の呼びの割合（同じ）。
 * - ページに分ける（7.4.0 から。前は 3.5 MiB を越える所で古い方の行を切った）。行は時刻とセッションの id の順で、答えが 3.5 MiB を越える所で
 *   ページを切り、続きの印を `next` に返す。続きは、同じ `from`・`to` に `next` をそのまま足して読む。行は切らない（`truncated` はいつも false）。
 *   ラベルの列と `notes.unboundRows` は窓の全部から出し、どのページも同じ。読む間にそれが替わると、続きの問いは 400（初めから読み直す）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, GetToolUseFrameCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, GetToolUseFrameCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // GetToolUseFrameInput
 *   from: new Date("TIMESTAMP"), // required
 *   to: new Date("TIMESTAMP"), // required
 *   next: "STRING_VALUE",
 * };
 * const command = new GetToolUseFrameCommand(input);
 * const response = await client.send(command);
 * // { // GetToolUseFrameOutput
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
 * //   notes: { // ToolUseNotes
 * //     unboundRows: Number("long"), // required
 * //   },
 * //   next: "STRING_VALUE",
 * // };
 *
 * ```
 *
 * @param GetToolUseFrameCommandInput - {@link GetToolUseFrameCommandInput}
 * @returns {@link GetToolUseFrameCommandOutput}
 * @see {@link GetToolUseFrameCommandInput} for command's `input` shape.
 * @see {@link GetToolUseFrameCommandOutput} for command's `response` shape.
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
export declare class GetToolUseFrameCommand extends GetToolUseFrameCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: GetToolUseFrameInput;
            output: GetToolUseFrameOutput;
        };
        sdk: {
            input: GetToolUseFrameCommandInput;
            output: GetToolUseFrameCommandOutput;
        };
    };
}
