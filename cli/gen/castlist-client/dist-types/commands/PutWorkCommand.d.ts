import type { MetadataBearer as __MetadataBearer } from "@smithy/types";
import type { PutWorkInput, PutWorkOutput } from "../models/models_0";
/**
 * @public
 */
export type { __MetadataBearer };
/**
 * @public
 *
 * The input for {@link PutWorkCommand}.
 */
export interface PutWorkCommandInput extends PutWorkInput {
}
/**
 * @public
 *
 * The output of {@link PutWorkCommand}.
 */
export interface PutWorkCommandOutput extends PutWorkOutput, __MetadataBearer {
}
declare const PutWorkCommand_base: {
    new (input: PutWorkCommandInput): import("@smithy/core/client").CommandImpl<PutWorkCommandInput, PutWorkCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    new (input: PutWorkCommandInput): import("@smithy/core/client").CommandImpl<PutWorkCommandInput, PutWorkCommandOutput, import("..").CastlistClientResolvedConfig, import("..").ServiceInputTypes, import("..").ServiceOutputTypes>;
    getEndpointParameterInstructions(): import("@smithy/types").EndpointParameterInstructions;
};
/**
 * 仕事の出来事を 1 行足す（3.1.0 から）。同じ id で同じ本文なら 200（足さない）、同じ id で本文が違えば 409（前の行はそのまま）。
 * 同じ id かは、`by` を引くより先に見る。
 * - 1 行は、セッション 1 つの、課題（`key`）の上の仕事の出来事 1 つ。種類（`kind`）は `review`（レビューを返した）・`done`（仕事を終えた）・
 *   `merged`（merge した）・`incident`（台帳の件を起こした）の 4 つ。
 * - 種類ごとに付ける欄が決まっている。`verdict` は `review` に要り、ほかには付けない。`round`・`light` は `review` だけ、
 *   `target` は `review`・`merged` だけ、`targetKind` は `target` と一緒にだけ。`incidentType` は `incident` に要り、ほかには付けない。
 *   `tags` は `incident` だけ。外れれば 400。この決まりは、同じ id かを見るより先に見る。
 * - `occurredAt` は出来事の起きた時刻（送り手の時計。ミリ秒まで残し、それより下は切る）。castlist の受けた時刻より 5 分を越えて
 *   後なら 400（同じ id かを見た後に見る）。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { CastlistClient, PutWorkCommand } from "castlist-client"; // ES Modules import
 * // const { CastlistClient, PutWorkCommand } = require("castlist-client"); // CommonJS import
 * // import type { CastlistClientConfig } from "castlist-client";
 * const config = {}; // type is CastlistClientConfig
 * const client = new CastlistClient(config);
 * const input = { // PutWorkInput
 *   workId: "STRING_VALUE", // required
 *   issuer: "STRING_VALUE", // required
 *   by: "STRING_VALUE", // required
 *   kind: "STRING_VALUE", // required
 *   occurredAt: new Date("TIMESTAMP"), // required
 *   key: "STRING_VALUE", // required
 *   verdict: "STRING_VALUE",
 *   round: Number("int"),
 *   light: true || false,
 *   target: "STRING_VALUE",
 *   targetKind: "STRING_VALUE",
 *   incidentType: "STRING_VALUE",
 *   tags: [ // WorkTags
 *     "STRING_VALUE",
 *   ],
 *   sentAt: new Date("TIMESTAMP"), // required
 * };
 * const command = new PutWorkCommand(input);
 * const response = await client.send(command);
 * // { // PutWorkOutput
 * //   id: "STRING_VALUE", // required
 * //   actorId: "STRING_VALUE", // required
 * //   issuer: "STRING_VALUE", // required
 * //   kind: "STRING_VALUE", // required
 * //   occurredAt: new Date("TIMESTAMP"), // required
 * //   key: "STRING_VALUE", // required
 * //   verdict: "STRING_VALUE",
 * //   round: Number("int"),
 * //   light: true || false,
 * //   target: "STRING_VALUE",
 * //   targetKind: "STRING_VALUE",
 * //   incidentType: "STRING_VALUE",
 * //   tags: [ // WorkTags
 * //     "STRING_VALUE",
 * //   ],
 * //   sentAt: new Date("TIMESTAMP"), // required
 * //   receivedAt: new Date("TIMESTAMP"), // required
 * //   clockSkew: true || false, // required
 * //   status: Number("int"), // required
 * //   sessionId: "STRING_VALUE", // required
 * // };
 *
 * ```
 *
 * @param PutWorkCommandInput - {@link PutWorkCommandInput}
 * @returns {@link PutWorkCommandOutput}
 * @see {@link PutWorkCommandInput} for command's `input` shape.
 * @see {@link PutWorkCommandOutput} for command's `response` shape.
 * @see {@link CastlistClientResolvedConfig | config} for CastlistClient's `config` shape.
 *
 * @throws {@link ValidationException} (client fault)
 *  A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 *
 * @throws {@link Conflict} (client fault)
 *  同じ id の物がもうあり、中身が違う。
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
export declare class PutWorkCommand extends PutWorkCommand_base {
    /** @internal type navigation helper, not in runtime. */
    protected static __types: {
        api: {
            input: PutWorkInput;
            output: PutWorkOutput;
        };
        sdk: {
            input: PutWorkCommandInput;
            output: PutWorkCommandOutput;
        };
    };
}
