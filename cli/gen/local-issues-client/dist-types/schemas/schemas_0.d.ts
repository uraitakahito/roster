import { TypeRegistry } from "@smithy/core/schema";
import type { StaticErrorSchema, StaticOperationSchema, StaticStructureSchema } from "@smithy/types";
export declare var LocalIssuesServiceException$: StaticErrorSchema;
export declare var Forbidden$: StaticErrorSchema;
export declare var InternalError$: StaticErrorSchema;
export declare var NotFound$: StaticErrorSchema;
export declare var PayloadTooLarge$: StaticErrorSchema;
export declare var Unavailable$: StaticErrorSchema;
export declare var ValidationException$: StaticErrorSchema;
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
export declare const errorTypeRegistries: TypeRegistry[];
export declare var CheckOutboundInput$: StaticStructureSchema;
export declare var CheckOutboundOutput$: StaticStructureSchema;
export declare var CreateIssueInput$: StaticStructureSchema;
export declare var CreateIssueOutput$: StaticStructureSchema;
export declare var ExpectedWait$: StaticStructureSchema;
export declare var ExternalRef$: StaticStructureSchema;
export declare var GetAllowedOwnersInput$: StaticStructureSchema;
export declare var GetAllowedOwnersOutput$: StaticStructureSchema;
export declare var GetHealthInput$: StaticStructureSchema;
export declare var GetHealthOutput$: StaticStructureSchema;
export declare var GetIssueInput$: StaticStructureSchema;
export declare var GetIssueOutput$: StaticStructureSchema;
export declare var Issue$: StaticStructureSchema;
export declare var IssueSummary$: StaticStructureSchema;
export declare var Link$: StaticStructureSchema;
export declare var LinkIssueInput$: StaticStructureSchema;
export declare var LinkIssueOutput$: StaticStructureSchema;
export declare var ListIssuesInput$: StaticStructureSchema;
export declare var ListIssuesOutput$: StaticStructureSchema;
export declare var LowerIssueInput$: StaticStructureSchema;
export declare var LowerIssueOutput$: StaticStructureSchema;
export declare var OutboundMatch$: StaticStructureSchema;
export declare var PutExternalRefInput$: StaticStructureSchema;
export declare var PutExternalRefOutput$: StaticStructureSchema;
export declare var Raise$: StaticStructureSchema;
export declare var RaiseIssueInput$: StaticStructureSchema;
export declare var RaiseIssueOutput$: StaticStructureSchema;
export declare var UnlinkIssueInput$: StaticStructureSchema;
export declare var UnlinkIssueOutput$: StaticStructureSchema;
export declare var UpdateIssueInput$: StaticStructureSchema;
export declare var UpdateIssueOutput$: StaticStructureSchema;
export declare var ValidationExceptionField$: StaticStructureSchema;
export declare var CheckOutbound$: StaticOperationSchema;
export declare var CreateIssue$: StaticOperationSchema;
export declare var GetAllowedOwners$: StaticOperationSchema;
export declare var GetHealth$: StaticOperationSchema;
export declare var GetIssue$: StaticOperationSchema;
export declare var LinkIssue$: StaticOperationSchema;
export declare var ListIssues$: StaticOperationSchema;
export declare var LowerIssue$: StaticOperationSchema;
export declare var PutExternalRef$: StaticOperationSchema;
export declare var RaiseIssue$: StaticOperationSchema;
export declare var UnlinkIssue$: StaticOperationSchema;
export declare var UpdateIssue$: StaticOperationSchema;
