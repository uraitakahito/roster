"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __exportStar = (this && this.__exportStar) || function(m, exports) {
    for (var p in m) if (p !== "default" && !Object.prototype.hasOwnProperty.call(exports, p)) __createBinding(exports, m, p);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ResourceSchedulerServiceException = exports.$Command = void 0;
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
__exportStar(require("./ResourceSchedulerClient"), exports);
__exportStar(require("./ResourceScheduler"), exports);
__exportStar(require("./commands"), exports);
var client_1 = require("@smithy/core/client");
Object.defineProperty(exports, "$Command", { enumerable: true, get: function () { return client_1.Command; } });
__exportStar(require("./schemas/schemas_0"), exports);
__exportStar(require("./models/enums"), exports);
__exportStar(require("./models/errors"), exports);
__exportStar(require("./models/models_0"), exports);
var ResourceSchedulerServiceException_1 = require("./models/ResourceSchedulerServiceException");
Object.defineProperty(exports, "ResourceSchedulerServiceException", { enumerable: true, get: function () { return ResourceSchedulerServiceException_1.ResourceSchedulerServiceException; } });
