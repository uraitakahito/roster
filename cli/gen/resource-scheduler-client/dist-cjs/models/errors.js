"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotManualMode = exports.Unavailable = exports.PayloadTooLarge = exports.ManualMode = exports.LinesMismatch = exports.InternalError = exports.Forbidden = exports.ValidationException = void 0;
const ResourceSchedulerServiceException_1 = require("./ResourceSchedulerServiceException");
/**
 * A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 * @public
 */
class ValidationException extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "smithy.framework#ValidationException";
    name = "ValidationException";
    $fault = "client";
    /**
     * A list of specific failures encountered while validating the input.
     * A member can appear in this list more than once if it failed to satisfy multiple constraints.
     * @public
     */
    fieldList;
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "ValidationException",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, ValidationException.prototype);
        this.fieldList = opts.fieldList;
    }
}
exports.ValidationException = ValidationException;
/**
 * 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 * @public
 */
class Forbidden extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#Forbidden";
    name = "Forbidden";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "Forbidden",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, Forbidden.prototype);
    }
}
exports.Forbidden = Forbidden;
/**
 * server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
 * @public
 */
class InternalError extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#InternalError";
    name = "InternalError";
    $fault = "server";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "InternalError",
            $fault: "server",
            ...opts,
        });
        Object.setPrototypeOf(this, InternalError.prototype);
    }
}
exports.InternalError = InternalError;
/**
 * 線の値の組が、resource-scheduler の覚えた組と違う。呼ぶ側のバージョンが古いか新しい。
 * 値を替えたバージョンを入れた時は、DevOps が `PutLines` で覚えた組を替える。
 * @public
 */
class LinesMismatch extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#LinesMismatch";
    name = "LinesMismatch";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "LinesMismatch",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, LinesMismatch.prototype);
    }
}
exports.LinesMismatch = LinesMismatch;
/**
 * 「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
 * 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
 * @public
 */
class ManualMode extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#ManualMode";
    name = "ManualMode";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "ManualMode",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, ManualMode.prototype);
    }
}
exports.ManualMode = ManualMode;
/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
class PayloadTooLarge extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#PayloadTooLarge";
    name = "PayloadTooLarge";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "PayloadTooLarge",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, PayloadTooLarge.prototype);
    }
}
exports.PayloadTooLarge = PayloadTooLarge;
/**
 * 混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
 * 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
 * @public
 */
class Unavailable extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#Unavailable";
    name = "Unavailable";
    $fault = "server";
    $retryable = {};
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "Unavailable",
            $fault: "server",
            ...opts,
        });
        Object.setPrototypeOf(this, Unavailable.prototype);
    }
}
exports.Unavailable = Unavailable;
/**
 * 「手の道の間」でないので、判じないで入れる記録は受けない（割り当てと回は、判じる操作で書く）。
 * @public
 */
class NotManualMode extends ResourceSchedulerServiceException_1.ResourceSchedulerServiceException {
    static shapeId = "dev.resourcescheduler#NotManualMode";
    name = "NotManualMode";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "NotManualMode",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, NotManualMode.prototype);
    }
}
exports.NotManualMode = NotManualMode;
