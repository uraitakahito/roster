import { TypeRegistry } from "@smithy/core/schema";
import type { StaticErrorSchema, StaticOperationSchema, StaticStructureSchema } from "@smithy/types";
export declare var MessageRecordsServiceException$: StaticErrorSchema;
export declare var Forbidden$: StaticErrorSchema;
export declare var InternalError$: StaticErrorSchema;
export declare var PayloadTooLarge$: StaticErrorSchema;
export declare var Unavailable$: StaticErrorSchema;
export declare var ValidationException$: StaticErrorSchema;
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
export declare const errorTypeRegistries: TypeRegistry[];
export declare var SessionSummary$: StaticStructureSchema;
export declare var FacetCount$: StaticStructureSchema;
export declare var GetHealthInput$: StaticStructureSchema;
export declare var GetHealthOutput$: StaticStructureSchema;
export declare var GetMessageFacetsInput$: StaticStructureSchema;
export declare var GetMessageFacetsOutput$: StaticStructureSchema;
export declare var ListMessagesInput$: StaticStructureSchema;
export declare var ListMessagesOutput$: StaticStructureSchema;
export declare var Message$: StaticStructureSchema;
export declare var PutMessageInput$: StaticStructureSchema;
export declare var PutMessageOutput$: StaticStructureSchema;
export declare var Sender$: StaticStructureSchema;
export declare var ValidationExceptionField$: StaticStructureSchema;
export declare var GetHealth$: StaticOperationSchema;
export declare var GetMessageFacets$: StaticOperationSchema;
export declare var ListMessages$: StaticOperationSchema;
export declare var PutMessage$: StaticOperationSchema;
