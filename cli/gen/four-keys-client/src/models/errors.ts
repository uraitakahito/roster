// smithy-typescript generated code
import type { ExceptionOptionType as __ExceptionOptionType } from "@smithy/core/client";

import { FourKeysServiceException as __BaseException } from "./FourKeysServiceException";

/**
 * 同じ id の物がもうあり、中身が違う。か、閉じた障害をもう 1 度閉じる。
 * @public
 */
export class Conflict extends __BaseException {
  public static readonly shapeId: string = "dev.fourkeys#Conflict";
  readonly name = "Conflict" as const;
  readonly $fault = "client" as const;
  /**
   * @internal
   */
  constructor(opts: __ExceptionOptionType<Conflict, __BaseException>) {
    super({
      name: "Conflict",
      $fault: "client",
      ...opts,
    });
    Object.setPrototypeOf(this, Conflict.prototype);
  }
}

/**
 * 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
 * @public
 */
export class Forbidden extends __BaseException {
  public static readonly shapeId: string = "dev.fourkeys#Forbidden";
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
  public static readonly shapeId: string = "dev.fourkeys#InternalError";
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
 * 名指した物が無い。
 * @public
 */
export class NotFound extends __BaseException {
  public static readonly shapeId: string = "dev.fourkeys#NotFound";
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

/**
 * 本文が上限より大きい。どの操作の前でも効く。
 * @public
 */
export class PayloadTooLarge extends __BaseException {
  public static readonly shapeId: string = "dev.fourkeys#PayloadTooLarge";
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
 * @public
 */
export class Unavailable extends __BaseException {
  public static readonly shapeId: string = "dev.fourkeys#Unavailable";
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
