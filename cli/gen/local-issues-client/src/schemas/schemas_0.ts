const _CI = "CreateIssue";
const _CII = "CreateIssueInput";
const _CIO = "CreateIssueOutput";
const _CO = "CheckOutbound";
const _COI = "CheckOutboundInput";
const _COO = "CheckOutboundOutput";
const _ER = "ExternalRef";
const _EW = "ExpectedWait";
const _F = "Forbidden";
const _GCO = "GetCompanyOwners";
const _GCOI = "GetCompanyOwnersInput";
const _GCOO = "GetCompanyOwnersOutput";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GI = "GetIssue";
const _GII = "GetIssueInput";
const _GIO = "GetIssueOutput";
const _I = "Issue";
const _IE = "InternalError";
const _IS = "IssueSummary";
const _ISs = "IssueSummaries";
const _L = "Link";
const _LI = "LinkIssue";
const _LII = "LinkIssueInput";
const _LIIi = "ListIssuesInput";
const _LIIo = "LowerIssueInput";
const _LIO = "LinkIssueOutput";
const _LIOi = "ListIssuesOutput";
const _LIOo = "LowerIssueOutput";
const _LIi = "ListIssues";
const _LIo = "LowerIssue";
const _Li = "Links";
const _NF = "NotFound";
const _OM = "OutboundMatch";
const _OMu = "OutboundMatches";
const _PER = "PutExternalRef";
const _PERI = "PutExternalRefInput";
const _PERO = "PutExternalRefOutput";
const _PTL = "PayloadTooLarge";
const _R = "Raise";
const _RI = "RaiseIssue";
const _RII = "RaiseIssueInput";
const _RIO = "RaiseIssueOutput";
const _SCO = "SetCompanyOwners";
const _SCOI = "SetCompanyOwnersInput";
const _SCOO = "SetCompanyOwnersOutput";
const _U = "Unavailable";
const _UI = "UnlinkIssue";
const _UII = "UnlinkIssueInput";
const _UIIp = "UpdateIssueInput";
const _UIO = "UnlinkIssueOutput";
const _UIOp = "UpdateIssueOutput";
const _UIp = "UpdateIssue";
const _VE = "ValidationException";
const _VEF = "ValidationExceptionField";
const _VEFL = "ValidationExceptionFieldList";
const _a = "actor";
const _at = "at";
const _b = "body";
const _by = "by";
const _c = "client";
const _cA = "copiedAt";
const _cAr = "createdAt";
const _cB = "createdBy";
const _cEW = "clearExpectedWait";
const _ch = "checked";
const _e = "error";
const _eW = "expectedWait";
const _fL = "fieldList";
const _g = "gist";
const _h = "http";
const _hE = "httpError";
const _hQ = "httpQuery";
const _i = "issue";
const _is = "issues";
const _k = "kind";
const _ke = "key";
const _l = "links";
const _lT = "linkedTo";
const _m = "message";
const _mR = "maxResults";
const _ma = "matches";
const _mi = "minutes";
const _n = "now";
const _nT = "nextToken";
const _o = "owners";
const _oS = "ownersSet";
const _p = "path";
const _r = "repo";
const _ra = "raised";
const _re = "ref";
const _rea = "reason";
const _s = "smithy.ts.sdk.synthetic.dev.localissues";
const _se = "server";
const _st = "status";
const _sta = "state";
const _t = "text";
const _ta = "target";
const _ti = "title";
const _to = "tool";
const _u = "url";
const _uA = "updatedAt";
const _uB = "updatedBy";
const _v = "version";
const _w = "words";
const n0 = "dev.localissues";
const n1 = "smithy.framework";

// smithy-typescript generated code
import { TypeRegistry } from "@smithy/core/schema";
import type { StaticErrorSchema, StaticListSchema, StaticOperationSchema, StaticStructureSchema } from "@smithy/types";

import {
  Forbidden,
  InternalError,
  NotFound,
  PayloadTooLarge,
  Unavailable,
  ValidationException,
} from "../models/errors";
import { LocalIssuesServiceException } from "../models/LocalIssuesServiceException";

/* eslint no-var: 0 */
const _s_registry = new TypeRegistry(_s);
export var LocalIssuesServiceException$: StaticErrorSchema = [-3, _s, "LocalIssuesServiceException", 0, [], []];
_s_registry.registerError(LocalIssuesServiceException$, LocalIssuesServiceException);
const n0_registry = new TypeRegistry(n0);
const n1_registry = new TypeRegistry(n1);
export var Forbidden$: StaticErrorSchema = [-3, n0, _F,
  { [_e]: _c, [_hE]: 403 },
  [_m],
  [0], 1
];
n0_registry.registerError(Forbidden$, Forbidden);
export var InternalError$: StaticErrorSchema = [-3, n0, _IE,
  { [_e]: _se, [_hE]: 500 },
  [_m],
  [0], 1
];
n0_registry.registerError(InternalError$, InternalError);
export var NotFound$: StaticErrorSchema = [-3, n0, _NF,
  { [_e]: _c, [_hE]: 404 },
  [_m],
  [0], 1
];
n0_registry.registerError(NotFound$, NotFound);
export var PayloadTooLarge$: StaticErrorSchema = [-3, n0, _PTL,
  { [_e]: _c, [_hE]: 413 },
  [_m],
  [0], 1
];
n0_registry.registerError(PayloadTooLarge$, PayloadTooLarge);
export var Unavailable$: StaticErrorSchema = [-3, n0, _U,
  { [_e]: _se, [_hE]: 503 },
  [_m],
  [0], 1
];
n0_registry.registerError(Unavailable$, Unavailable);
export var ValidationException$: StaticErrorSchema = [-3, n1, _VE,
  { [_e]: _c },
  [_m, _fL],
  [0, () => ValidationExceptionFieldList], 1
];
n1_registry.registerError(ValidationException$, ValidationException);
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
export const errorTypeRegistries = [
  _s_registry,
  n0_registry,
  n1_registry,
]
export var CheckOutboundInput$: StaticStructureSchema = [3, n0, _COI,
  0,
  [_t, _r, _g],
  [0, 0, 2], 1
];
export var CheckOutboundOutput$: StaticStructureSchema = [3, n0, _COO,
  0,
  [_ch, _oS, _ma],
  [2, 2, () => OutboundMatches], 3
];
export var CreateIssueInput$: StaticStructureSchema = [3, n0, _CII,
  0,
  [_ti, _a, _b, _st, _eW],
  [0, 0, 0, 0, () => ExpectedWait$], 2
];
export var CreateIssueOutput$: StaticStructureSchema = [3, n0, _CIO,
  0,
  [_i],
  [() => Issue$], 1
];
export var ExpectedWait$: StaticStructureSchema = [3, n0, _EW,
  0,
  [_k, _mi],
  [0, 1], 2
];
export var ExternalRef$: StaticStructureSchema = [3, n0, _ER,
  0,
  [_ke, _to, _u, _ti, _sta, _cA],
  [0, 0, 0, 0, 0, 5], 6
];
export var GetCompanyOwnersInput$: StaticStructureSchema = [3, n0, _GCOI,
  0,
  [],
  []
];
export var GetCompanyOwnersOutput$: StaticStructureSchema = [3, n0, _GCOO,
  0,
  [_o],
  [64 | 0], 1
];
export var GetHealthInput$: StaticStructureSchema = [3, n0, _GHI,
  0,
  [],
  []
];
export var GetHealthOutput$: StaticStructureSchema = [3, n0, _GHO,
  0,
  [_st, _v, _n],
  [0, 0, 5], 3
];
export var GetIssueInput$: StaticStructureSchema = [3, n0, _GII,
  0,
  [_ke],
  [[0, 1]], 1
];
export var GetIssueOutput$: StaticStructureSchema = [3, n0, _GIO,
  0,
  [_i],
  [() => Issue$], 1
];
export var Issue$: StaticStructureSchema = [3, n0, _I,
  0,
  [_ke, _ti, _st, _cAr, _cB, _uA, _uB, _l, _b, _ra, _eW],
  [0, 0, 0, 5, 0, 5, 0, () => Links, 0, () => Raise$, () => ExpectedWait$], 9
];
export var IssueSummary$: StaticStructureSchema = [3, n0, _IS,
  0,
  [_ke, _ti, _st, _cAr, _cB, _uA, _uB, _l, _ra, _eW],
  [0, 0, 0, 5, 0, 5, 0, () => Links, () => Raise$, () => ExpectedWait$], 8
];
export var Link$: StaticStructureSchema = [3, n0, _L,
  0,
  [_ta, _k, _re],
  [0, 0, () => ExternalRef$], 2
];
export var LinkIssueInput$: StaticStructureSchema = [3, n0, _LII,
  0,
  [_ke, _ta, _k, _a],
  [[0, 1], 0, 0, 0], 4
];
export var LinkIssueOutput$: StaticStructureSchema = [3, n0, _LIO,
  0,
  [_i],
  [() => Issue$], 1
];
export var ListIssuesInput$: StaticStructureSchema = [3, n0, _LIIi,
  0,
  [_st, _lT, _mR, _nT],
  [[0, { [_hQ]: _st }], [0, { [_hQ]: _lT }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
];
export var ListIssuesOutput$: StaticStructureSchema = [3, n0, _LIOi,
  0,
  [_is, _nT],
  [() => IssueSummaries, 0], 1
];
export var LowerIssueInput$: StaticStructureSchema = [3, n0, _LIIo,
  0,
  [_ke, _a],
  [[0, 1], 0], 2
];
export var LowerIssueOutput$: StaticStructureSchema = [3, n0, _LIOo,
  0,
  [_i],
  [() => Issue$], 1
];
export var OutboundMatch$: StaticStructureSchema = [3, n0, _OM,
  0,
  [_ke, _by],
  [0, 0], 2
];
export var PutExternalRefInput$: StaticStructureSchema = [3, n0, _PERI,
  0,
  [_ke, _u, _ti, _sta],
  [0, 0, 0, 0], 4
];
export var PutExternalRefOutput$: StaticStructureSchema = [3, n0, _PERO,
  0,
  [_re],
  [() => ExternalRef$], 1
];
export var Raise$: StaticStructureSchema = [3, n0, _R,
  0,
  [_at, _by, _w, _rea],
  [5, 0, 0, 0], 3
];
export var RaiseIssueInput$: StaticStructureSchema = [3, n0, _RII,
  0,
  [_ke, _w, _a, _rea],
  [[0, 1], 0, 0, 0], 3
];
export var RaiseIssueOutput$: StaticStructureSchema = [3, n0, _RIO,
  0,
  [_i],
  [() => Issue$], 1
];
export var SetCompanyOwnersInput$: StaticStructureSchema = [3, n0, _SCOI,
  0,
  [_o, _a],
  [64 | 0, 0], 2
];
export var SetCompanyOwnersOutput$: StaticStructureSchema = [3, n0, _SCOO,
  0,
  [_o],
  [64 | 0], 1
];
export var UnlinkIssueInput$: StaticStructureSchema = [3, n0, _UII,
  0,
  [_ke, _ta, _k, _a],
  [[0, 1], 0, 0, 0], 4
];
export var UnlinkIssueOutput$: StaticStructureSchema = [3, n0, _UIO,
  0,
  [_i],
  [() => Issue$], 1
];
export var UpdateIssueInput$: StaticStructureSchema = [3, n0, _UIIp,
  0,
  [_ke, _a, _ti, _b, _st, _eW, _cEW],
  [[0, 1], 0, 0, 0, 0, () => ExpectedWait$, 2], 2
];
export var UpdateIssueOutput$: StaticStructureSchema = [3, n0, _UIOp,
  0,
  [_i],
  [() => Issue$], 1
];
export var ValidationExceptionField$: StaticStructureSchema = [3, n1, _VEF,
  0,
  [_p, _m],
  [0, 0], 2
];
var IssueSummaries: StaticListSchema = [1, n0, _ISs,
  0, () => IssueSummary$
];
var Links: StaticListSchema = [1, n0, _Li,
  0, () => Link$
];
var OutboundMatches: StaticListSchema = [1, n0, _OMu,
  0, () => OutboundMatch$
];
var OwnerNames = 64 | 0;
var ValidationExceptionFieldList: StaticListSchema = [1, n1, _VEFL,
  0, () => ValidationExceptionField$
];
export var CheckOutbound$: StaticOperationSchema = [9, n0, _CO,
  { [_h]: ["POST", "/check-outbound", 200] }, () => CheckOutboundInput$, () => CheckOutboundOutput$
];
export var CreateIssue$: StaticOperationSchema = [9, n0, _CI,
  { [_h]: ["POST", "/issues", 201] }, () => CreateIssueInput$, () => CreateIssueOutput$
];
export var GetCompanyOwners$: StaticOperationSchema = [9, n0, _GCO,
  { [_h]: ["GET", "/settings/company-owners", 200] }, () => GetCompanyOwnersInput$, () => GetCompanyOwnersOutput$
];
export var GetHealth$: StaticOperationSchema = [9, n0, _GH,
  { [_h]: ["GET", "/healthz", 200] }, () => GetHealthInput$, () => GetHealthOutput$
];
export var GetIssue$: StaticOperationSchema = [9, n0, _GI,
  { [_h]: ["GET", "/issues/{key}", 200] }, () => GetIssueInput$, () => GetIssueOutput$
];
export var LinkIssue$: StaticOperationSchema = [9, n0, _LI,
  { [_h]: ["PUT", "/issues/{key}/links", 200] }, () => LinkIssueInput$, () => LinkIssueOutput$
];
export var ListIssues$: StaticOperationSchema = [9, n0, _LIi,
  { [_h]: ["GET", "/issues", 200] }, () => ListIssuesInput$, () => ListIssuesOutput$
];
export var LowerIssue$: StaticOperationSchema = [9, n0, _LIo,
  { [_h]: ["POST", "/issues/{key}/lower", 200] }, () => LowerIssueInput$, () => LowerIssueOutput$
];
export var PutExternalRef$: StaticOperationSchema = [9, n0, _PER,
  { [_h]: ["PUT", "/external-refs", 200] }, () => PutExternalRefInput$, () => PutExternalRefOutput$
];
export var RaiseIssue$: StaticOperationSchema = [9, n0, _RI,
  { [_h]: ["POST", "/issues/{key}/raise", 200] }, () => RaiseIssueInput$, () => RaiseIssueOutput$
];
export var SetCompanyOwners$: StaticOperationSchema = [9, n0, _SCO,
  { [_h]: ["PUT", "/settings/company-owners", 200] }, () => SetCompanyOwnersInput$, () => SetCompanyOwnersOutput$
];
export var UnlinkIssue$: StaticOperationSchema = [9, n0, _UI,
  { [_h]: ["POST", "/issues/{key}/unlink", 200] }, () => UnlinkIssueInput$, () => UnlinkIssueOutput$
];
export var UpdateIssue$: StaticOperationSchema = [9, n0, _UIp,
  { [_h]: ["PATCH", "/issues/{key}", 200] }, () => UpdateIssueInput$, () => UpdateIssueOutput$
];
