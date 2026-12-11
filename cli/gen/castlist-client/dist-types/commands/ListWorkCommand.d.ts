import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { ListWorkInput, ListWorkOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link ListWorkCommand}.
 */
export interface ListWorkCommandInput extends ListWorkInput {
}
/**
 * @public
 *
 * The output of {@link ListWorkCommand}.
 */
export interface ListWorkCommandOutput extends ListWorkOutput, __MetadataBearer {
}
declare const ListWorkCommand_base: {
    new (input: ListWorkCommandInput): import("@smithy/core/client").CommandImpl<ListWorkCommandInput, ListWorkCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: ListWorkCommandInput): import("@smithy/core/client").CommandImpl<ListWorkCommandInput, ListWorkCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 仕事の出来事の行を、セッションをまたいで読む（3.1.0 から）。条件はどれも AND。並びは受けた順。集計はしない（まとめるのは呼ぶ側）。
 * - `from`・`to` は、起きた時刻（`occurredAt`）の窓（`from <= occurredAt < to`。始めは含み、終わりは含まない）。どちらも要る。
 *   `to - from` は 31 日まで（越えれば 400）。受けた時刻（`receivedAt`）とは比べない。
 * - `label` は `鍵:値`（ListActors の `label` と同じ）。重ねれば、どれも持つセッションの行。`actorId` は、そのセッションの行。
 *   `kind` は、その種類の行。
 * - `actors` は、この頁の行に出てきたセッションを 1 度ずつ（行に初めて出た順）。
 * - 頁は受けた順で後ろから続ける（辿る間に行が足されても、元の組に穴も重なりも出ない）。`nextToken` はこの検索の答えの物を渡す（違えば 400）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, ListWorkCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, ListWorkCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // ListWorkInput
 *   from: new Date("TIMESTAMP"), // required
 *   to: new Date("TIMESTAMP"), // required
 *   label: [ // LabelFilters
 *     "STRING_VALUE",
 *   ],
 *   actorId: "STRING_VALUE",
 *   kind: "STRING_VALUE",
 *   maxResults: Number("int"),
 *   nextToken: "STRING_VALUE",
 *   sessionId: "STRING_VALUE",
 * };
 * const command = new ListWorkCommand(input);
 * const response = await client.send(command);
 * // { // ListWorkOutput
 * //   asOf: new Date("TIMESTAMP"), // required
 * //   work: [ // WorkRows // required
 * //     { // Work
 * //       id: "STRING_VALUE", // required
 * //       actorId: "STRING_VALUE", // required
 * //       issuer: "STRING_VALUE", // required
 * //       kind: "STRING_VALUE", // required
 * //       occurredAt: new Date("TIMESTAMP"), // required
 * //       key: "STRING_VALUE", // required
 * //       verdict: "STRING_VALUE",
 * //       round: Number("int"),
 * //       light: true || false,
 * //       target: "STRING_VALUE",
 * //       targetKind: "STRING_VALUE",
 * //       incidentType: "STRING_VALUE",
 * //       tags: [ // WorkTags
 * //         "STRING_VALUE",
 * //       ],
 * //       sentAt: new Date("TIMESTAMP"), // required
 * //       receivedAt: new Date("TIMESTAMP"), // required
 * //       clockSkew: true || false, // required
 * //       sessionId: "STRING_VALUE", // required
 * //     },
 * //   ],
 * //   actors: [ // WorkActors // required
 * //     { // WorkActor
 * //       id: "STRING_VALUE", // required
 * //       name: "STRING_VALUE", // required
 * //       labels: { // Labels // required
 * //         "<keys>": "STRING_VALUE",
 * //       },
 * //     },
 * //   ],
 * //   nextToken: "STRING_VALUE",
 * //   sessions: [ // WorkSessions // required
 * //     { // WorkSession
 * //       id: "STRING_VALUE", // required
 * //       name: "STRING_VALUE", // required
 * //       labels: { // required
 * //         "<keys>": "STRING_VALUE",
 * //       },
 * //     },
 * //   ],
 * // };
 *
 * ```
 *
 * @param ListWorkCommandInput - {@link ListWorkCommandInput}
 * @returns {@link ListWorkCommandOutput}
 * @see {@link ListWorkCommandInput} for command's `input` shape.
 * @see {@link ListWorkCommandOutput} for command's `response` shape.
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
 *  受けない要求。castlist を動かす機械の外からの名（`Host`）と、browser の中のページからの書く要求（`Origin` の付いた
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
export declare class ListWorkCommand extends ListWorkCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: ListWorkInput;
            output: ListWorkOutput;
        };
        sdk: {
            input: ListWorkCommandInput;
            output: ListWorkCommandOutput;
        };
    };
}
