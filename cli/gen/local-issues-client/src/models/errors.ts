// smithy-typescript generated code
import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";

import { LocalIssuesServiceException as __BaseException } from "./LocalIssuesServiceException";
import type { ValidationExceptionField } from "./models_0";

/**
 * A standard error for input validation failures.
 * This should be thrown by services when a member of the input structure
 * falls outside of the modeled or documented constraints.
 * @public
 */
export class ValidationException extends __BaseException {
  public static readonly shapeId: string = "smithy.framework#ValidationException";
  readonly name = "ValidationException" as const;
  readonly $fault = "client" as const;
  /**
   * A list of specific failures encountered while validating the input.
   * A member can appear in this list more than once if it failed to satisfy multiple constraints.
   * @public
   */
  fieldList?: ValidationExceptionField[] | undefined;

  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<ValidationException, __BaseException>) {
    super({
      name: "ValidationException",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, ValidationException.prototype);
    this.fieldList = opts.fieldList;
  }
}

/**
 * 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 * @public
 */
export class Forbidden extends __BaseException {
  public static readonly shapeId: string = "dev.localissues#Forbidden";
  readonly name = "Forbidden" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<Forbidden, __BaseException>) {
    super({
      name: "Forbidden",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, Forbidden.prototype);
  }
}

/**
 * server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
 * @public
 */
export class InternalError extends __BaseException {
  public static readonly shapeId: string = "dev.localissues#InternalError";
  readonly name = "InternalError" as const;
  readonly $fault = "server" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<InternalError, __BaseException>) {
    super({
      name: "InternalError",
      $fault: "server",
      ...opts,
    });
    Object.setPrototypeOf(this, InternalError.prototype);
  }
}

/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
export class PayloadTooLarge extends __BaseException {
  public static readonly shapeId: string = "dev.localissues#PayloadTooLarge";
  readonly name = "PayloadTooLarge" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<PayloadTooLarge, __BaseException>) {
    super({
      name: "PayloadTooLarge",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, PayloadTooLarge.prototype);
  }
}

/**
 * 混んでいる・時間がかかりすぎた。少し待って送り直す。
 *
 * 書く操作の時間切れは、待つのをやめただけで、書き込みは終わりまで走る（書けたか分からない）。送り直す前に読んで確かめる:
 * `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る）。`UnlinkIssue` は、外れていれば 2 度目が 404。
 * @public
 */
export class Unavailable extends __BaseException {
  public static readonly shapeId: string = "dev.localissues#Unavailable";
  readonly name = "Unavailable" as const;
  readonly $fault = "server" as const;
  $retryable = {};
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<Unavailable, __BaseException>) {
    super({
      name: "Unavailable",
      $fault: "server",
      ...opts,
    });
    Object.setPrototypeOf(this, Unavailable.prototype);
  }
}

/**
 * 名指した課題が無い。
 * @public
 */
export class NotFound extends __BaseException {
  public static readonly shapeId: string = "dev.localissues#NotFound";
  readonly name = "NotFound" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<NotFound, __BaseException>) {
    super({
      name: "NotFound",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, NotFound.prototype);
  }
}
