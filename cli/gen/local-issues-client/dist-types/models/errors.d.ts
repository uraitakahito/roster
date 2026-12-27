import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";
import { LocalIssuesServiceException as __BaseException } from "./LocalIssuesServiceException";
import type { ValidationExceptionField } from "./models_0";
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
 *
 * 書く操作の時間切れは、待つのをやめただけで、書き込みは終わりまで走る（書けたか分からない）。送り直す前に読んで確かめる:
 * `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る。`counterpart` を付けた時は、2 度目が 409
 * `CounterpartExists` で在る番号を返す）。`UnlinkIssue` は、外れていれば 2 度目が 404。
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
 * 同じ外の課題の対が、もう在る（対は外の課題 1 つに 1 つ）。`PairIssue` では、名指した課題がもう別の対を持つ時も。
 * 送り直した `CreateIssue` もこれで返るので、`key` の課題を使う（2 つ作らない）。
 * @public
 */
export declare class CounterpartExists extends __BaseException {
    static readonly shapeId: string;
    readonly name: "CounterpartExists";
    readonly $fault: "client";
    /**
     * 在る課題の番号（`local-12`）。
     * @public
     */
    key: string | undefined;
    /**
     * @internal
     */
    constructor(opts: __ExceptionOptionType<CounterpartExists, __BaseException>);
}
/**
 * 名指した課題が無い。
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
