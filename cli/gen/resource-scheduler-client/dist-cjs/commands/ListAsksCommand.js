"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListAsksCommand = void 0;
const commandBuilder_1 = require("../commandBuilder");
const schemas_0_1 = require("../schemas/schemas_0");
/**
 * 列で待っている頼み。頼んだ順。
 * @example
 * Use a bare-bones client and the command you need to make an API call.
 * ```javascript
 * import { ResourceSchedulerClient, ListAsksCommand } from "resource-scheduler-client"; // ES Modules import
 * // const { ResourceSchedulerClient, ListAsksCommand } = require("resource-scheduler-client"); // CommonJS import
 * // import type { ResourceSchedulerClientConfig } from "resource-scheduler-client";
 * const config = {}; // type is ResourceSchedulerClientConfig
 * const client = new ResourceSchedulerClient(config);
 * const input = {};
 * const command = new ListAsksCommand(input);
 * const response = await client.send(command);
 * // { // ListAsksOutput
 * //   asks: [ // Asks // required
 * //     { // Ask
 * //       id: "STRING_VALUE", // required
 * //       key: "STRING_VALUE", // required
 * //       project: "STRING_VALUE", // required
 * //       what: "STRING_VALUE", // required
 * //       minutes: Number("int"), // required
 * //       light: true || false, // required
 * //       kinds: [ // Kinds // required
 * //         "cargo" || "vitest" || "playwright" || "image" || "script" || "blender" || "shot",
 * //       ],
 * //       runs: Number("int"),
 * //       per30: Number("int"),
 * //       state: "waiting" || "placed" || "withdrawn" || "expired", // required
 * //       keeper: true || false, // required
 * //       hold: "outside" || "autoOff" || "patrolStale" || "notHead" || "metrics" || "load" || "busy" || "pairLoad",
 * //       outside: [ // OutsideReasons // required
 * //         "notLight" || "kind" || "minutes" || "runs" || "per30",
 * //       ],
 * //       load1: Number("double"),
 * //       judgedAt: new Date("TIMESTAMP"),
 * //       askedAt: new Date("TIMESTAMP"), // required
 * //       seenAt: new Date("TIMESTAMP"), // required
 * //       permitId: Number("long"),
 * //       auto: true || false, // required
 * //     },
 * //   ],
 * //   now: new Date("TIMESTAMP"), // required
 * // };
 *
 * ```
 *
 * @param ListAsksCommandInput - {@link ListAsksCommandInput}
 * @returns {@link ListAsksCommandOutput}
 * @see {@link ListAsksCommandInput} for command's `input` shape.
 * @see {@link ListAsksCommandOutput} for command's `response` shape.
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
class ListAsksCommand extends (0, commandBuilder_1.command)(commandBuilder_1._ep0, commandBuilder_1._mw0, "ListAsks", schemas_0_1.ListAsks$) {
}
exports.ListAsksCommand = ListAsksCommand;
