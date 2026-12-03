import { type ServiceExceptionOptions as __ServiceExceptionOptions, ServiceException as __ServiceException } from "@smithy/core/client";
export type { __ServiceExceptionOptions };
export { __ServiceException };
/**
 * @public
 *
 * Base exception class for all service exceptions from ArtifactShelf service.
 */
export declare class ArtifactShelfServiceException extends __ServiceException {
    static readonly shapeId: string;
    /**
     * @internal
     */
    constructor(options: __ServiceExceptionOptions);
}
