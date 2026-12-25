"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PutMessage$ = exports.ListMessages$ = exports.GetMessageFacets$ = exports.GetHealth$ = exports.ValidationExceptionField$ = exports.Sender$ = exports.PutMessageOutput$ = exports.PutMessageInput$ = exports.Message$ = exports.ListMessagesOutput$ = exports.ListMessagesInput$ = exports.GetMessageFacetsOutput$ = exports.GetMessageFacetsInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.FacetCount$ = exports.SessionSummary$ = exports.errorTypeRegistries = exports.ValidationException$ = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.InternalError$ = exports.Forbidden$ = exports.MessageRecordsServiceException$ = void 0;
const _F = "Forbidden";
const _FC = "FacetCount";
const _FCa = "FacetCounts";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GMF = "GetMessageFacets";
const _GMFI = "GetMessageFacetsInput";
const _GMFO = "GetMessageFacetsOutput";
const _IE = "InternalError";
const _LM = "ListMessages";
const _LMI = "ListMessagesInput";
const _LMO = "ListMessagesOutput";
const _M = "Message";
const _Me = "Messages";
const _PM = "PutMessage";
const _PMI = "PutMessageInput";
const _PMO = "PutMessageOutput";
const _PTL = "PayloadTooLarge";
const _S = "Sender";
const _SS = "SessionSummary";
const _U = "Unavailable";
const _VE = "ValidationException";
const _VEF = "ValidationExceptionField";
const _VEFL = "ValidationExceptionFieldList";
const _aI = "actorIssuer";
const _aR = "actorRef";
const _c = "client";
const _cA = "createdAt";
const _cB = "causeBy";
const _cI = "causeId";
const _cIA = "ceoInputAt";
const _co = "count";
const _d = "deliveries";
const _dA = "deliveredAt";
const _e = "error";
const _f = "from";
const _fL = "fieldList";
const _h = "heading";
const _hE = "httpError";
const _hQ = "httpQuery";
const _ht = "http";
const _i = "id";
const _is = "issuer";
const _k = "kind";
const _ke = "key";
const _key = "keys";
const _lSQ = "legacySenderQueries";
const _m = "message";
const _mR = "maxResults";
const _me = "messages";
const _n = "name";
const _nT = "nextToken";
const _no = "note";
const _p = "projects";
const _pIA = "pmInputAt";
const _pa = "path";
const _pr = "project";
const _q = "q";
const _r = "ref";
const _rA = "relayedAt";
const _rAe = "resolvedAt";
const _rI = "routeId";
const _rT = "replyTo";
const _s = "smithy.ts.sdk.synthetic.ai.messagerecords";
const _sA = "sentAt";
const _sI = "sessionIssuer";
const _sR = "sessionRef";
const _se = "server";
const _sen = "sender";
const _ses = "session";
const _so = "sort";
const _st = "status";
const _sta = "states";
const _stat = "state";
const _t = "to";
const _tP = "toProject";
const _te = "text";
const _uA = "updatedAt";
const _v = "value";
const _ve = "version";
const _vi = "via";
const n0 = "ai.common";
const n1 = "smithy.framework";
const n2 = "ai.messagerecords";
// smithy-typescript generated code
const schema_1 = require("@smithy/core/schema");
const errors_1 = require("../models/errors");
const MessageRecordsServiceException_1 = require("../models/MessageRecordsServiceException");
/* eslint no-var: 0 */
const _s_registry = new schema_1.TypeRegistry(_s);
exports.MessageRecordsServiceException$ = [-3, _s, "MessageRecordsServiceException", 0, [], []];
_s_registry.registerError(exports.MessageRecordsServiceException$, MessageRecordsServiceException_1.MessageRecordsServiceException);
const n0_registry = new schema_1.TypeRegistry(n0);
const n1_registry = new schema_1.TypeRegistry(n1);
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
exports.SessionSummary$ = [3, n0, _SS,
    0,
    [_i, _n, _k],
    [0, 0, 0], 3
];
exports.FacetCount$ = [3, n2, _FC,
    0,
    [_v, _co, _no],
    [0, 1, 0], 2
];
exports.GetHealthInput$ = [3, n2, _GHI,
    0,
    [],
    []
];
exports.GetHealthOutput$ = [3, n2, _GHO,
    0,
    [_st, _ve, _lSQ],
    [0, 0, 1], 3
];
exports.GetMessageFacetsInput$ = [3, n2, _GMFI,
    0,
    [_t, _f, _ke],
    [[0, { [_hQ]: _t }], [0, { [_hQ]: _f }], [0, { [_hQ]: _ke }]]
];
exports.GetMessageFacetsOutput$ = [3, n2, _GMFO,
    0,
    [_sta, _t, _f, _key, _p],
    [() => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts], 5
];
exports.ListMessagesInput$ = [3, n2, _LMI,
    0,
    [_pr, _ke, _t, _f, _stat, _h, _q, _so, _mR, _nT, _rI],
    [[0, { [_hQ]: _pr }], [0, { [_hQ]: _ke }], [0, { [_hQ]: _t }], [0, { [_hQ]: _f }], [0, { [_hQ]: _stat }], [0, { [_hQ]: _h }], [0, { [_hQ]: _q }], [0, { [_hQ]: _so }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _rI }]]
];
exports.ListMessagesOutput$ = [3, n2, _LMO,
    0,
    [_me, _nT],
    [() => Messages, 0], 1
];
exports.Message$ = [3, n2, _M,
    0,
    [_pr, _i, _h, _f, _t, _te, _sA, _stat, _cA, _uA, _ke, _dA, _vi, _d, _rT, _sen, _tP, _rI, _cI, _cB, _rA, _pIA, _cIA],
    [0, 0, 0, 0, 0, 0, 5, 0, 5, 5, 0, 5, 0, 1, 0, () => exports.Sender$, 0, 0, 0, 0, 5, 5, 5], 10
];
exports.PutMessageInput$ = [3, n2, _PMI,
    0,
    [_pr, _i, _h, _f, _t, _te, _sA, _stat, _aI, _aR, _ke, _dA, _vi, _d, _rT, _sI, _sR, _tP, _rI, _cI, _cB, _rA, _pIA, _cIA],
    [[0, 1], [0, 1], 0, 0, 0, 0, 5, 0, [0, { [_hQ]: _aI }], [0, { [_hQ]: _aR }], 0, 5, 0, 1, 0, [0, { [_hQ]: _sI }], [0, { [_hQ]: _sR }], 0, 0, 0, 0, 5, 5, 5], 8
];
exports.PutMessageOutput$ = [3, n2, _PMO,
    0,
    [_pr, _i, _h, _f, _t, _te, _sA, _stat, _cA, _uA, _st, _ke, _dA, _vi, _d, _rT, _sen, _tP, _rI, _cI, _cB, _rA, _pIA, _cIA],
    [0, 0, 0, 0, 0, 0, 5, 0, 5, 5, [1, 32], 0, 5, 0, 1, 0, () => exports.Sender$, 0, 0, 0, 0, 5, 5, 5], 11
];
exports.Sender$ = [3, n2, _S,
    0,
    [_is, _r, _rAe, _ses],
    [0, 0, 5, () => exports.SessionSummary$], 2
];
exports.ValidationExceptionField$ = [3, n1, _VEF,
    0,
    [_pa, _m],
    [0, 0], 2
];
var FacetCounts = [1, n2, _FCa,
    0, () => exports.FacetCount$
];
var Messages = [1, n2, _Me,
    0, () => exports.Message$
];
var ValidationExceptionFieldList = [1, n1, _VEFL,
    0, () => exports.ValidationExceptionField$
];
exports.GetHealth$ = [9, n2, _GH,
    { [_ht]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetMessageFacets$ = [9, n2, _GMF,
    { [_ht]: ["GET", "/api/messages/facets", 200] }, () => exports.GetMessageFacetsInput$, () => exports.GetMessageFacetsOutput$
];
exports.ListMessages$ = [9, n2, _LM,
    { [_ht]: ["GET", "/api/messages", 200] }, () => exports.ListMessagesInput$, () => exports.ListMessagesOutput$
];
exports.PutMessage$ = [9, n2, _PM,
    { [_ht]: ["PUT", "/api/projects/{project}/messages/{id}", 200] }, () => exports.PutMessageInput$, () => exports.PutMessageOutput$
];
