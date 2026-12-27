"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetIssue$ = exports.GetHealth$ = exports.GetAllowedOwners$ = exports.CreateIssue$ = exports.CheckOutbound$ = exports.ValidationExceptionField$ = exports.UpdateIssueOutput$ = exports.UpdateIssueInput$ = exports.UnlinkIssueOutput$ = exports.UnlinkIssueInput$ = exports.SyncCounterpartOutput$ = exports.SyncCounterpartInput$ = exports.RaiseIssueOutput$ = exports.RaiseIssueInput$ = exports.Raise$ = exports.PutExternalRefOutput$ = exports.PutExternalRefInput$ = exports.PairIssueOutput$ = exports.PairIssueInput$ = exports.OutboundMatch$ = exports.LowerIssueOutput$ = exports.LowerIssueInput$ = exports.ListIssuesOutput$ = exports.ListIssuesInput$ = exports.LinkIssueOutput$ = exports.LinkIssueInput$ = exports.Link$ = exports.IssueSummary$ = exports.Issue$ = exports.GetIssueOutput$ = exports.GetIssueInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.GetAllowedOwnersOutput$ = exports.GetAllowedOwnersInput$ = exports.ExternalRef$ = exports.ExpectedWait$ = exports.CreateIssueOutput$ = exports.CreateIssueInput$ = exports.CheckOutboundOutput$ = exports.CheckOutboundInput$ = exports.errorTypeRegistries = exports.ValidationException$ = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.NotFound$ = exports.InternalError$ = exports.Forbidden$ = exports.CounterpartExists$ = exports.LocalIssuesServiceException$ = void 0;
exports.UpdateIssue$ = exports.UnlinkIssue$ = exports.SyncCounterpart$ = exports.RaiseIssue$ = exports.PutExternalRef$ = exports.PairIssue$ = exports.LowerIssue$ = exports.ListIssues$ = exports.LinkIssue$ = void 0;
const _CE = "CounterpartExists";
const _CI = "CreateIssue";
const _CII = "CreateIssueInput";
const _CIO = "CreateIssueOutput";
const _CO = "CheckOutbound";
const _COI = "CheckOutboundInput";
const _COO = "CheckOutboundOutput";
const _ER = "ExternalRef";
const _EW = "ExpectedWait";
const _F = "Forbidden";
const _GAO = "GetAllowedOwners";
const _GAOI = "GetAllowedOwnersInput";
const _GAOO = "GetAllowedOwnersOutput";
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
const _PI = "PairIssue";
const _PII = "PairIssueInput";
const _PIO = "PairIssueOutput";
const _PTL = "PayloadTooLarge";
const _R = "Raise";
const _RI = "RaiseIssue";
const _RII = "RaiseIssueInput";
const _RIO = "RaiseIssueOutput";
const _SC = "SyncCounterpart";
const _SCI = "SyncCounterpartInput";
const _SCO = "SyncCounterpartOutput";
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
const _aS = "allowedSet";
const _at = "at";
const _b = "body";
const _by = "by";
const _c = "client";
const _cA = "copiedAt";
const _cAr = "createdAt";
const _cB = "createdBy";
const _cEW = "clearExpectedWait";
const _cLA = "counterpartLostAt";
const _cP = "clearParent";
const _cR = "counterpartRef";
const _ca = "category";
const _ch = "checked";
const _co = "counterpart";
const _e = "error";
const _eW = "expectedWait";
const _fL = "fieldList";
const _g = "gist";
const _h = "http";
const _hC = "hasCounterpart";
const _hE = "httpError";
const _hQ = "httpQuery";
const _i = "issue";
const _is = "issues";
const _k = "key";
const _ki = "kind";
const _l = "links";
const _lT = "linkedTo";
const _lo = "lost";
const _m = "message";
const _mR = "maxResults";
const _mT = "movedTo";
const _ma = "matches";
const _mi = "minutes";
const _n = "now";
const _nT = "nextToken";
const _no = "note";
const _o = "owners";
const _p = "parent";
const _pa = "path";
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
const schema_1 = require("@smithy/core/schema");
const errors_1 = require("../models/errors");
const LocalIssuesServiceException_1 = require("../models/LocalIssuesServiceException");
/* eslint no-var: 0 */
const _s_registry = new schema_1.TypeRegistry(_s);
exports.LocalIssuesServiceException$ = [-3, _s, "LocalIssuesServiceException", 0, [], []];
_s_registry.registerError(exports.LocalIssuesServiceException$, LocalIssuesServiceException_1.LocalIssuesServiceException);
const n0_registry = new schema_1.TypeRegistry(n0);
const n1_registry = new schema_1.TypeRegistry(n1);
exports.CounterpartExists$ = [-3, n0, _CE,
    { [_e]: _c, [_hE]: 409 },
    [_m, _k],
    [0, 0], 2
];
n0_registry.registerError(exports.CounterpartExists$, errors_1.CounterpartExists);
exports.Forbidden$ = [-3, n0, _F,
    { [_e]: _c, [_hE]: 403 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.Forbidden$, errors_1.Forbidden);
exports.InternalError$ = [-3, n0, _IE,
    { [_e]: _se, [_hE]: 500 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.InternalError$, errors_1.InternalError);
exports.NotFound$ = [-3, n0, _NF,
    { [_e]: _c, [_hE]: 404 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.NotFound$, errors_1.NotFound);
exports.PayloadTooLarge$ = [-3, n0, _PTL,
    { [_e]: _c, [_hE]: 413 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.PayloadTooLarge$, errors_1.PayloadTooLarge);
exports.Unavailable$ = [-3, n0, _U,
    { [_e]: _se, [_hE]: 503 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.Unavailable$, errors_1.Unavailable);
exports.ValidationException$ = [-3, n1, _VE,
    { [_e]: _c },
    [_m, _fL],
    [0, () => ValidationExceptionFieldList], 1
];
n1_registry.registerError(exports.ValidationException$, errors_1.ValidationException);
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
exports.errorTypeRegistries = [
    _s_registry,
    n0_registry,
    n1_registry,
];
exports.CheckOutboundInput$ = [3, n0, _COI,
    0,
    [_t, _r, _g],
    [0, 0, 2], 1
];
exports.CheckOutboundOutput$ = [3, n0, _COO,
    0,
    [_ch, _aS, _ma],
    [2, 2, () => OutboundMatches], 3
];
exports.CreateIssueInput$ = [3, n0, _CII,
    0,
    [_ti, _a, _b, _st, _eW, _co, _p],
    [0, 0, 0, 0, () => exports.ExpectedWait$, 0, 0], 2
];
exports.CreateIssueOutput$ = [3, n0, _CIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.ExpectedWait$ = [3, n0, _EW,
    0,
    [_ki, _mi],
    [0, 1], 2
];
exports.ExternalRef$ = [3, n0, _ER,
    0,
    [_k, _to, _u, _ti, _sta, _cA],
    [0, 0, 0, 0, 0, 5], 6
];
exports.GetAllowedOwnersInput$ = [3, n0, _GAOI,
    0,
    [],
    []
];
exports.GetAllowedOwnersOutput$ = [3, n0, _GAOO,
    0,
    [_o, _uA, _uB],
    [64 | 0, 5, 0], 1
];
exports.GetHealthInput$ = [3, n0, _GHI,
    0,
    [],
    []
];
exports.GetHealthOutput$ = [3, n0, _GHO,
    0,
    [_st, _v, _n],
    [0, 0, 5], 3
];
exports.GetIssueInput$ = [3, n0, _GII,
    0,
    [_k],
    [[0, 1]], 1
];
exports.GetIssueOutput$ = [3, n0, _GIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.Issue$ = [3, n0, _I,
    0,
    [_k, _ti, _st, _cAr, _cB, _uA, _uB, _l, _b, _ra, _eW, _co, _cR, _cLA, _p],
    [0, 0, 0, 5, 0, 5, 0, () => Links, 0, () => exports.Raise$, () => exports.ExpectedWait$, 0, () => exports.ExternalRef$, 5, 0], 9
];
exports.IssueSummary$ = [3, n0, _IS,
    0,
    [_k, _ti, _st, _cAr, _cB, _uA, _uB, _l, _ra, _eW, _co, _cR, _cLA, _p],
    [0, 0, 0, 5, 0, 5, 0, () => Links, () => exports.Raise$, () => exports.ExpectedWait$, 0, () => exports.ExternalRef$, 5, 0], 8
];
exports.Link$ = [3, n0, _L,
    0,
    [_ta, _ki, _re],
    [0, 0, () => exports.ExternalRef$], 2
];
exports.LinkIssueInput$ = [3, n0, _LII,
    0,
    [_k, _ta, _ki, _a],
    [[0, 1], 0, 0, 0], 4
];
exports.LinkIssueOutput$ = [3, n0, _LIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.ListIssuesInput$ = [3, n0, _LIIi,
    0,
    [_st, _lT, _p, _co, _hC, _mR, _nT],
    [[0, { [_hQ]: _st }], [0, { [_hQ]: _lT }], [0, { [_hQ]: _p }], [0, { [_hQ]: _co }], [2, { [_hQ]: _hC }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
];
exports.ListIssuesOutput$ = [3, n0, _LIOi,
    0,
    [_is, _nT],
    [() => IssueSummaries, 0], 1
];
exports.LowerIssueInput$ = [3, n0, _LIIo,
    0,
    [_k, _a],
    [[0, 1], 0], 2
];
exports.LowerIssueOutput$ = [3, n0, _LIOo,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.OutboundMatch$ = [3, n0, _OM,
    0,
    [_k, _by],
    [0, 0], 2
];
exports.PairIssueInput$ = [3, n0, _PII,
    0,
    [_k, _co, _ti, _a],
    [[0, 1], 0, 0, 0], 4
];
exports.PairIssueOutput$ = [3, n0, _PIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.PutExternalRefInput$ = [3, n0, _PERI,
    0,
    [_k, _u, _ti, _sta],
    [0, 0, 0, 0], 4
];
exports.PutExternalRefOutput$ = [3, n0, _PERO,
    0,
    [_re],
    [() => exports.ExternalRef$], 1
];
exports.Raise$ = [3, n0, _R,
    0,
    [_at, _by, _w, _rea],
    [5, 0, 0, 0], 3
];
exports.RaiseIssueInput$ = [3, n0, _RII,
    0,
    [_k, _w, _a, _rea],
    [[0, 1], 0, 0, 0], 3
];
exports.RaiseIssueOutput$ = [3, n0, _RIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.SyncCounterpartInput$ = [3, n0, _SCI,
    0,
    [_co, _u, _ti, _sta, _a, _ca, _lo, _mT],
    [0, 0, 0, 0, 0, 0, 2, 0], 5
];
exports.SyncCounterpartOutput$ = [3, n0, _SCO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.UnlinkIssueInput$ = [3, n0, _UII,
    0,
    [_k, _ta, _ki, _a],
    [[0, 1], 0, 0, 0], 4
];
exports.UnlinkIssueOutput$ = [3, n0, _UIO,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.UpdateIssueInput$ = [3, n0, _UIIp,
    0,
    [_k, _a, _ti, _b, _st, _eW, _cEW, _p, _cP, _no],
    [[0, 1], 0, 0, 0, 0, () => exports.ExpectedWait$, 2, 0, 2, 0], 2
];
exports.UpdateIssueOutput$ = [3, n0, _UIOp,
    0,
    [_i],
    [() => exports.Issue$], 1
];
exports.ValidationExceptionField$ = [3, n1, _VEF,
    0,
    [_pa, _m],
    [0, 0], 2
];
var IssueSummaries = [1, n0, _ISs,
    0, () => exports.IssueSummary$
];
var Links = [1, n0, _Li,
    0, () => exports.Link$
];
var OutboundMatches = [1, n0, _OMu,
    0, () => exports.OutboundMatch$
];
var OwnerNames = 64 | 0;
var ValidationExceptionFieldList = [1, n1, _VEFL,
    0, () => exports.ValidationExceptionField$
];
exports.CheckOutbound$ = [9, n0, _CO,
    { [_h]: ["POST", "/check-outbound", 200] }, () => exports.CheckOutboundInput$, () => exports.CheckOutboundOutput$
];
exports.CreateIssue$ = [9, n0, _CI,
    { [_h]: ["POST", "/issues", 201] }, () => exports.CreateIssueInput$, () => exports.CreateIssueOutput$
];
exports.GetAllowedOwners$ = [9, n0, _GAO,
    { [_h]: ["GET", "/settings/allowed-owners", 200] }, () => exports.GetAllowedOwnersInput$, () => exports.GetAllowedOwnersOutput$
];
exports.GetHealth$ = [9, n0, _GH,
    { [_h]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetIssue$ = [9, n0, _GI,
    { [_h]: ["GET", "/issues/{key}", 200] }, () => exports.GetIssueInput$, () => exports.GetIssueOutput$
];
exports.LinkIssue$ = [9, n0, _LI,
    { [_h]: ["PUT", "/issues/{key}/links", 200] }, () => exports.LinkIssueInput$, () => exports.LinkIssueOutput$
];
exports.ListIssues$ = [9, n0, _LIi,
    { [_h]: ["GET", "/issues", 200] }, () => exports.ListIssuesInput$, () => exports.ListIssuesOutput$
];
exports.LowerIssue$ = [9, n0, _LIo,
    { [_h]: ["POST", "/issues/{key}/lower", 200] }, () => exports.LowerIssueInput$, () => exports.LowerIssueOutput$
];
exports.PairIssue$ = [9, n0, _PI,
    { [_h]: ["PUT", "/issues/{key}/counterpart", 200] }, () => exports.PairIssueInput$, () => exports.PairIssueOutput$
];
exports.PutExternalRef$ = [9, n0, _PER,
    { [_h]: ["PUT", "/external-refs", 200] }, () => exports.PutExternalRefInput$, () => exports.PutExternalRefOutput$
];
exports.RaiseIssue$ = [9, n0, _RI,
    { [_h]: ["POST", "/issues/{key}/raise", 200] }, () => exports.RaiseIssueInput$, () => exports.RaiseIssueOutput$
];
exports.SyncCounterpart$ = [9, n0, _SC,
    { [_h]: ["PUT", "/counterparts", 200] }, () => exports.SyncCounterpartInput$, () => exports.SyncCounterpartOutput$
];
exports.UnlinkIssue$ = [9, n0, _UI,
    { [_h]: ["POST", "/issues/{key}/unlink", 200] }, () => exports.UnlinkIssueInput$, () => exports.UnlinkIssueOutput$
];
exports.UpdateIssue$ = [9, n0, _UIp,
    { [_h]: ["PATCH", "/issues/{key}", 200] }, () => exports.UpdateIssueInput$, () => exports.UpdateIssueOutput$
];
