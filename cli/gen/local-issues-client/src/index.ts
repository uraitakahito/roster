// smithy-typescript generated code
/* eslint-disable */
/**
 * CEO と AI だけが使う、手元の課題の置き場のサーバー。
 *
 * - URL は `http://127.0.0.1:8811/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `{"message": …}`。
 * - 課題の番号は `local-<数>`。受ける時は大文字・小文字を問わず、返す時はいつも小文字。
 * - 書く操作の `actor` は、書いた人の名（roster が送る CEO・メンバーのセッションの名）。local-issues は名を確かめない
 *   （CEO だけに許す操作の見分けは roster がする）。
 * - local-issues は外（Jira・GitHub）へつながらない。外の課題の写しは roster が読んで送る（`PutExternalRef`・`SyncCounterpart`）。
 * - 対の課題: Jira・GitHub の共有の課題 1 つに、ローカルの課題 1 つを対にする（`counterpart`）。正本は Jira・GitHub で、
 *   対の課題の題と状態は roster の読み直し（`SyncCounterpart`）が書く（`UpdateIssue` では替えない）。
 * - 子の課題: ローカルの課題は、ローカルの課題 1 つを親に持てる（`parent`）。親が済んでも子は閉じない。
 *
 * @packageDocumentation
 */
export * from "./LocalIssuesClient";
export * from "./LocalIssues";
export type { ClientInputEndpointParameters } from "./endpoint/EndpointParameters";
export type { RuntimeExtension } from "./runtimeExtensions";
export type { LocalIssuesExtensionConfiguration } from "./extensionConfiguration";
export * from "./commands";
export { Command as $Command } from "@smithy/core/client";
export * from "./pagination";
export * from "./schemas/schemas_0";

export * from "./models/errors";
export * from "./models/models_0";

export { LocalIssuesServiceException } from "./models/LocalIssuesServiceException";
