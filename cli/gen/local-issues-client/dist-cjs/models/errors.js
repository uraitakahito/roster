"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotFound = exports.CounterpartExists = exports.Unavailable = exports.PayloadTooLarge = exports.InternalError = exports.Forbidden = exports.ValidationException = void 0;
const LocalIssuesServiceException_1 = require("./LocalIssuesServiceException");
/**
 * A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 * @public
 */
class ValidationException extends LocalIssuesServiceException_1.LocalIssuesServiceException {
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
class Forbidden extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#Forbidden";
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
class InternalError extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#InternalError";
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
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
class PayloadTooLarge extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#PayloadTooLarge";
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
 *
 * 書く操作の時間切れは、待つのをやめただけで、書き込みは終わりまで走る（書けたか分からない）。送り直す前に読んで確かめる:
 * `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る。`counterpart` を付けた時は、2 度目が 409
 * `CounterpartExists` で在る番号を返す）。`UnlinkIssue` は、外れていれば 2 度目が 404。
 * @public
 */
class Unavailable extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#Unavailable";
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
 * 同じ外の課題の対が、もう在る（対は外の課題 1 つに 1 つ）。`PairIssue` では、名指した課題がもう別の対を持つ時も。
 * 送り直した `CreateIssue` もこれで返るので、`key` の課題を使う（2 つ作らない）。
 * @public
 */
class CounterpartExists extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#CounterpartExists";
    name = "CounterpartExists";
    $fault = "client";
    /**
     * 在る課題の番号（`local-12`）。
     * @public
     */
    key;
    /**
     * @internal
     */
    constructor(opts) {
        super({
            name: "CounterpartExists",
            $fault: "client",
            ...opts,
        });
        Object.setPrototypeOf(this, CounterpartExists.prototype);
        this.key = opts.key;
    }
}
exports.CounterpartExists = CounterpartExists;
/**
 * 名指した課題が無い。
 * @public
 */
class NotFound extends LocalIssuesServiceException_1.LocalIssuesServiceException {
    static shapeId = "dev.localissues#NotFound";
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
