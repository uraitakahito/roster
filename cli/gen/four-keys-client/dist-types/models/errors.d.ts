import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";
import { FourKeysServiceException as __BaseException } from "./FourKeysServiceException";
/**
 * 同じ id の物がもうあり、中身が違う。か、閉じた障害をもう 1 度閉じる。
 * @public
 */
export declare class Conflict extends __BaseException {
    static readonly shapeId: string;
    readonly name: "Conflict";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<Conflict, __BaseException>);
}
/**
 * 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 * @public
 */
export declare class Forbidden extends __BaseException {
    static readonly shapeId: string;
    readonly name: "Forbidden";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<Forbidden, __BaseException>);
}
/**
 * server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
 * @public
 */
export declare class InternalError extends __BaseException {
    static readonly shapeId: string;
    readonly name: "InternalError";
    readonly $fault: "server";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<InternalError, __BaseException>);
}
/**
 * 名指した物が無い。
 * @public
 */
export declare class NotFound extends __BaseException {
    static readonly shapeId: string;
    readonly name: "NotFound";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<NotFound, __BaseException>);
}
/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
export declare class PayloadTooLarge extends __BaseException {
    static readonly shapeId: string;
    readonly name: "PayloadTooLarge";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<PayloadTooLarge, __BaseException>);
}
/**
 * 混んでいる・時間がかかりすぎた。少し待って送り直す。
 * @public
 */
export declare class Unavailable extends __BaseException {
    static readonly shapeId: string;
    readonly name: "Unavailable";
    readonly $fault: "server";
    $retryable: {};
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<Unavailable, __BaseException>);
}
