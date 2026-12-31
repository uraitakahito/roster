// smithy-typescript generated code
/* eslint-disable */
/**
 * CPU 負荷の高い命令に資源の割り当てを出す、手元のサーバー。
 *
 * - URL は `http://127.0.0.1:8812/`。
 * - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
 * - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
 * - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。書く操作の 503 は、書けたか分からない（送り直す前に読んで確かめる）。
 * - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `{"message": …}`。
 *
 * @packageDocumentation
 */
export * from "./ResourceSchedulerClient";
export * from "./ResourceScheduler";
export type { ClientInputEndpointParameters } from "./endpoint/EndpointParameters";
export type { RuntimeExtension } from "./runtimeExtensions";
export type { ResourceSchedulerExtensionConfiguration } from "./extensionConfiguration";
export * from "./commands";
export { Command as $Command } from "@smithy/core/client";
export * from "./schemas/schemas_0";

export * from "./models/enums";
export * from "./models/errors";
export * from "./models/models_0";

export { ResourceSchedulerServiceException } from "./models/ResourceSchedulerServiceException";
