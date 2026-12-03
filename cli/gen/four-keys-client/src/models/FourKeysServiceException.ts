// smithy-typescript generated code
import {
  type ServiceExceptionOptions as __ServiceExceptionOptions,
  ServiceException as __ServiceException,
} from "@smithy/core/client";

export type { __ServiceExceptionOptions };

export { __ServiceException };

/**
 * @public
 *
 * Base exception class for all service exceptions from FourKeys service.
 */
export class FourKeysServiceException extends __ServiceException {
  public static readonly shapeId: string = "smithy.ts.sdk.synthetic.dev.fourkeys#FourKeysServiceException";
  /**
   * @internal
   */
  constructor(options: __ServiceExceptionOptions) {
    super(options);
    Object.setPrototypeOf(this, FourKeysServiceException.prototype);
  }
}
