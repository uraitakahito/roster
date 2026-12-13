"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Unavailable = exports.PayloadTooLarge = exports.NotFound = exports.InternalError = exports.Forbidden = exports.Conflict = void 0;
const FourKeysServiceException_1 = require("./FourKeysServiceException");
/**
 * 同じ id の物がもうあり、中身が違う。か、閉じた障害をもう 1 度閉じる。
 * @public
 */
class Conflict extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#Conflict";
    name = "Conflict";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "Conflict",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, Conflict.prototype);
    }
}
exports.Conflict = Conflict;
/**
 * 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 * @public
 */
class Forbidden extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#Forbidden";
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
class InternalError extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#InternalError";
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
 * 名指した物が無い。
 * @public
 */
class NotFound extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#NotFound";
    name = "NotFound";
    $fault = "client";
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "NotFound",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, NotFound.prototype);
    }
}
exports.NotFound = NotFound;
/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
class PayloadTooLarge extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#PayloadTooLarge";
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
 * 混んでいる・時間がかかりすぎた。少し待って送り直す。
 * @public
 */
class Unavailable extends FourKeysServiceException_1.FourKeysServiceException {
    static shapeId = "dev.fourkeys#Unavailable";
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
