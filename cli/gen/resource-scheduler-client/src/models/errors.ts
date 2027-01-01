// smithy-typescript generated code
import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";

import type { ValidationExceptionField } from "./models_0";
import { ResourceSchedulerServiceException as __BaseException } from "./ResourceSchedulerServiceException";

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
  public static readonly shapeId: string = "dev.resourcescheduler#Forbidden";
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
  public static readonly shapeId: string = "dev.resourcescheduler#InternalError";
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
 * 線の値の組が、resource-scheduler の覚えた組と違う。呼ぶ側のバージョンが古いか新しい。
 * 値を替えたバージョンを入れた時は、DevOps が `PutLines` で覚えた組を替える。
 * @public
 */
export class LinesMismatch extends __BaseException {
  public static readonly shapeId: string = "dev.resourcescheduler#LinesMismatch";
  readonly name = "LinesMismatch" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<LinesMismatch, __BaseException>) {
    super({
      name: "LinesMismatch",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, LinesMismatch.prototype);
  }
}

/**
 * 「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
 * 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
 * @public
 */
export class ManualMode extends __BaseException {
  public static readonly shapeId: string = "dev.resourcescheduler#ManualMode";
  readonly name = "ManualMode" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<ManualMode, __BaseException>) {
    super({
      name: "ManualMode",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, ManualMode.prototype);
  }
}

/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
export class PayloadTooLarge extends __BaseException {
  public static readonly shapeId: string = "dev.resourcescheduler#PayloadTooLarge";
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
 * 混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
 * 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
 * @public
 */
export class Unavailable extends __BaseException {
  public static readonly shapeId: string = "dev.resourcescheduler#Unavailable";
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
 * 「手の道の間」でないので、判じないで入れる記録は受けない（割り当てと回は、判じる操作で書く）。
 * @public
 */
export class NotManualMode extends __BaseException {
  public static readonly shapeId: string = "dev.resourcescheduler#NotManualMode";
  readonly name = "NotManualMode" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<NotManualMode, __BaseException>) {
    super({
      name: "NotManualMode",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, NotManualMode.prototype);
  }
}
