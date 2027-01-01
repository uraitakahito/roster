import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";
import type { ValidationExceptionField } from "./models_0";
import { ResourceSchedulerServiceException as __BaseException } from "./ResourceSchedulerServiceException";
/**
 * A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 * @public
 */
export declare class ValidationException extends __BaseException {
    static readonly shapeId: string;
    readonly name: "ValidationException";
    readonly $fault: "client";
    /**
     * A list of specific failures encountered while validating the input.
     * A member can appear in this list more than once if it failed to satisfy multiple constraints.
     * @public
     */
    fieldList?: ValidationExceptionField[] | undefined;
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<ValidationException, __BaseException>);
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
 * 線の値の組が、resource-scheduler の覚えた組と違う。呼ぶ側のバージョンが古いか新しい。
 * 値を替えたバージョンを入れた時は、DevOps が `PutLines` で覚えた組を替える。
 * @public
 */
export declare class LinesMismatch extends __BaseException {
    static readonly shapeId: string;
    readonly name: "LinesMismatch";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<LinesMismatch, __BaseException>);
}
/**
 * 「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
 * 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
 * @public
 */
export declare class ManualMode extends __BaseException {
    static readonly shapeId: string;
    readonly name: "ManualMode";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<ManualMode, __BaseException>);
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
 * 混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
 * 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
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
/**
 * 「手の道の間」でないので、判じないで入れる記録は受けない（割り当てと回は、判じる操作で書く）。
 * @public
 */
export declare class NotManualMode extends __BaseException {
    static readonly shapeId: string;
    readonly name: "NotManualMode";
    readonly $fault: "client";
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<NotManualMode, __BaseException>);
}
