"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListUsageOutput$ = exports.ListUsageInput$ = exports.ListSettingsOutput$ = exports.ListSettingsInput$ = exports.ListSessionsOutput$ = exports.ListSessionsInput$ = exports.ListSessionSettingsOutput$ = exports.ListSessionSettingsInput$ = exports.ListEventsOutput$ = exports.ListEventsInput$ = exports.Link$ = exports.GraphNode$ = exports.GetUsageFrameOutput$ = exports.GetUsageFrameInput$ = exports.GetToolUseFrameOutput$ = exports.GetToolUseFrameInput$ = exports.GetTimelineOutput$ = exports.GetTimelineInput$ = exports.GetSessionSettingAtOutput$ = exports.GetSessionSettingAtInput$ = exports.GetSessionOutput$ = exports.GetSessionLineageOutput$ = exports.GetSessionLineageInput$ = exports.GetSessionInput$ = exports.GetRequestIntervalFrameOutput$ = exports.GetRequestIntervalFrameInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.GetGraphOutput$ = exports.GetGraphInput$ = exports.FrameValueNoteText$ = exports.FrameValueNotes$ = exports.FrameValueNote$ = exports.FrameText$ = exports.FrameSource$ = exports.FrameLinkLabel$ = exports.FrameLink$ = exports.FrameField$ = exports.EventRow$ = exports.Event$ = exports.Binding$ = exports.errorTypeRegistries = exports.ValidationException$ = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.NotFound$ = exports.InternalError$ = exports.Forbidden$ = exports.Conflict$ = exports.CastlistServiceException$ = void 0;
exports.ListSettings$ = exports.ListSessionSettings$ = exports.ListSessions$ = exports.ListEvents$ = exports.GetUsageFrame$ = exports.GetToolUseFrame$ = exports.GetTimeline$ = exports.GetSessionSettingAt$ = exports.GetSessionLineage$ = exports.GetSession$ = exports.GetRequestIntervalFrame$ = exports.GetHealth$ = exports.GetGraph$ = exports.ValidationExceptionField$ = exports.SessionSummary$ = exports.WorkSession$ = exports.Work$ = exports.UsageSession$ = exports.UsageBucket$ = exports.Usage$ = exports.ToolUseNotes$ = exports.TimelineEvent$ = exports.SettingRow$ = exports.Setting$ = exports.SessionWait$ = exports.SessionState$ = exports.SessionRow$ = exports.SessionResolution$ = exports.SessionBinding$ = exports.ResolveSessionsOutput$ = exports.ResolveSessionsInput$ = exports.RequestedSettings$ = exports.RegisterSessionOutput$ = exports.RegisterSessionInput$ = exports.PutWorkOutput$ = exports.PutWorkInput$ = exports.PutWaitOutput$ = exports.PutWaitInput$ = exports.PutUsageOutput$ = exports.PutUsageInput$ = exports.PutSettingOutput$ = exports.PutSettingInput$ = exports.PutRequestIntervalOutput$ = exports.PutRequestIntervalInput$ = exports.PutLinkOutput$ = exports.PutLinkInput$ = exports.PutEventOutput$ = exports.PutEventInput$ = exports.ListWorkOutput$ = exports.ListWorkInput$ = void 0;
exports.ResolveSessions$ = exports.RegisterSession$ = exports.PutWork$ = exports.PutWait$ = exports.PutUsage$ = exports.PutSetting$ = exports.PutRequestInterval$ = exports.PutLink$ = exports.PutEvent$ = exports.ListWork$ = exports.ListUsage$ = void 0;
const _B = "Binding";
const _Bi = "Bindings";
const _C = "Conflict";
const _E = "Event";
const _ER = "EventRow";
const _ERv = "EventRows";
const _Ev = "Events";
const _F = "Forbidden";
const _FC = "FrameColumn";
const _FCr = "FrameColumns";
const _FF = "FrameField";
const _FFr = "FrameFields";
const _FL = "FrameLink";
const _FLL = "FrameLinkLabel";
const _FLr = "FrameLinks";
const _FS = "FrameSource";
const _FT = "FrameText";
const _FVN = "FrameValueNote";
const _FVNI = "FrameValueNoteItems";
const _FVNT = "FrameValueNoteText";
const _FVNr = "FrameValueNotes";
const _GG = "GetGraph";
const _GGI = "GetGraphInput";
const _GGO = "GetGraphOutput";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GN = "GraphNode";
const _GNr = "GraphNodes";
const _GRIF = "GetRequestIntervalFrame";
const _GRIFI = "GetRequestIntervalFrameInput";
const _GRIFO = "GetRequestIntervalFrameOutput";
const _GS = "GetSession";
const _GSI = "GetSessionInput";
const _GSL = "GetSessionLineage";
const _GSLI = "GetSessionLineageInput";
const _GSLO = "GetSessionLineageOutput";
const _GSO = "GetSessionOutput";
const _GSSA = "GetSessionSettingAt";
const _GSSAI = "GetSessionSettingAtInput";
const _GSSAO = "GetSessionSettingAtOutput";
const _GT = "GetTimeline";
const _GTI = "GetTimelineInput";
const _GTO = "GetTimelineOutput";
const _GTUF = "GetToolUseFrame";
const _GTUFI = "GetToolUseFrameInput";
const _GTUFO = "GetToolUseFrameOutput";
const _GUF = "GetUsageFrame";
const _GUFI = "GetUsageFrameInput";
const _GUFO = "GetUsageFrameOutput";
const _IE = "InternalError";
const _L = "Link";
const _LE = "ListEvents";
const _LEI = "ListEventsInput";
const _LEO = "ListEventsOutput";
const _LS = "ListSessions";
const _LSI = "ListSessionsInput";
const _LSIi = "ListSettingsInput";
const _LSO = "ListSessionsOutput";
const _LSOi = "ListSettingsOutput";
const _LSS = "ListSessionSettings";
const _LSSI = "ListSessionSettingsInput";
const _LSSO = "ListSessionSettingsOutput";
const _LSi = "ListSettings";
const _LU = "ListUsage";
const _LUI = "ListUsageInput";
const _LUO = "ListUsageOutput";
const _LW = "ListWork";
const _LWI = "ListWorkInput";
const _LWO = "ListWorkOutput";
const _Li = "Links";
const _NF = "NotFound";
const _PE = "PutEvent";
const _PEI = "PutEventInput";
const _PEO = "PutEventOutput";
const _PL = "PutLink";
const _PLI = "PutLinkInput";
const _PLO = "PutLinkOutput";
const _PRI = "PutRequestInterval";
const _PRII = "PutRequestIntervalInput";
const _PRIO = "PutRequestIntervalOutput";
const _PS = "PutSetting";
const _PSI = "PutSettingInput";
const _PSO = "PutSettingOutput";
const _PTL = "PayloadTooLarge";
const _PU = "PutUsage";
const _PUI = "PutUsageInput";
const _PUO = "PutUsageOutput";
const _PW = "PutWait";
const _PWI = "PutWaitInput";
const _PWIu = "PutWorkInput";
const _PWO = "PutWaitOutput";
const _PWOu = "PutWorkOutput";
const _PWu = "PutWork";
const _RS = "RequestedSettings";
const _RSI = "RegisterSessionInput";
const _RSIe = "ResolveSessionsInput";
const _RSO = "RegisterSessionOutput";
const _RSOe = "ResolveSessionsOutput";
const _RSe = "RegisterSession";
const _RSes = "ResolveSessions";
const _S = "Setting";
const _SB = "SessionBinding";
const _SBe = "SessionBindings";
const _SR = "SessionResolution";
const _SRe = "SessionRow";
const _SRes = "SessionResolutions";
const _SRess = "SessionRows";
const _SRet = "SettingRow";
const _SRett = "SettingRows";
const _SS = "SessionState";
const _SSe = "SessionSummary";
const _SW = "SessionWait";
const _Se = "Settings";
const _TE = "TimelineEvent";
const _TEi = "TimelineEvents";
const _TUN = "ToolUseNotes";
const _U = "Unavailable";
const _UB = "UsageBucket";
const _UBs = "UsageBuckets";
const _UR = "UsageRows";
const _US = "UsageSession";
const _USs = "UsageSessions";
const _Us = "Usage";
const _VE = "ValidationException";
const _VEF = "ValidationExceptionField";
const _VEFL = "ValidationExceptionFieldList";
const _W = "Work";
const _WR = "WorkRows";
const _WS = "WorkSession";
const _WSo = "WorkSessions";
const _a = "aggregate";
const _aC = "afterCompaction";
const _aF = "activeFrom";
const _aO = "asOf";
const _aRC = "apiRequestCount";
const _aT = "activeTo";
const _ac = "active";
const _ag = "agent";
const _at = "at";
const _b = "bucket";
const _bi = "bindings";
const _bin = "binding";
const _bu = "buckets";
const _by = "by";
const _c = "client";
const _cA = "changedAt";
const _cB = "currentBindings";
const _cMU = "costMicroUsd";
const _cRCMU = "cacheReadCostMicroUsd";
const _cRT = "cacheReadTokens";
const _cS = "clockSkew";
const _cSu = "currentSettings";
const _cT = "contextTokens";
const _cWCMU = "cacheWrite5mCostMicroUsd";
const _cWCMUa = "cacheWrite1hCostMicroUsd";
const _cWT = "cacheWrite5mTokens";
const _cWTa = "cacheWrite1hTokens";
const _cl = "cli";
const _cr = "created";
const _cu = "currency";
const _d = "detail";
const _de = "description";
const _dec = "decimals";
const _dep = "depth";
const _di = "direction";
const _e = "error";
const _eA = "enteredAt";
const _eAx = "exitedAt";
const _eI = "eventId";
const _eK = "externalKey";
const _ed = "edges";
const _ef = "effort";
const _en = "entity";
const _en_ = "en";
const _ev = "events";
const _ex = "except";
const _f = "floor";
const _fA = "fromAt";
const _fEA = "firstEnteredAt";
const _fL = "fieldList";
const _fi = "fields";
const _fr = "from";
const _h = "hidden";
const _hE = "httpError";
const _hQ = "httpQuery";
const _ha = "hand";
const _hi = "hints";
const _ht = "http";
const _i = "id";
const _iCMU = "inputCostMicroUsd";
const _iI = "intervalId";
const _iK = "isKey";
const _iM = "intervalMs";
const _iT = "inputTokens";
const _iTn = "incidentType";
const _in = "include";
const _inf = "inferred";
const _is = "issuer";
const _it = "items";
const _j = "ja";
const _k = "key";
const _ki = "kind";
const _l = "label";
const _lAA = "lastActiveAt";
const _lB = "launchedBy";
const _lEA = "lastExitedAt";
const _lECMU = "longExtraCostMicroUsd";
const _lET = "lastExitType";
const _lI = "linksIn";
const _lIi = "linkId";
const _lO = "linksOut";
const _lRC = "longRequestCount";
const _lTT = "longThresholdTokens";
const _la = "labels";
const _li = "links";
const _lig = "light";
const _lo = "log";
const _m = "message";
const _mR = "maxResults";
const _mi = "mismatch";
const _mo = "model";
const _n = "name";
const _nP = "namePrefix";
const _nT = "nextToken";
const _n_ = "n";
const _ne = "next";
const _no = "nodes";
const _not = "notes";
const _now = "now";
const _o = "order";
const _oA = "occurredAt";
const _oCMU = "outputCostMicroUsd";
const _oT = "outputTokens";
const _p = "page";
const _pTIT = "peakTotalInputTokens";
const _pa = "path";
const _pr = "protocol";
const _pre = "present";
const _pres = "presence";
const _r = "role";
const _rA = "receivedAt";
const _re = "reason";
const _ref = "refs";
const _ref_ = "ref";
const _res = "result";
const _resu = "results";
const _ro = "round";
const _s = "smithy.ts.sdk.synthetic.ai.castlist";
const _sA = "sentAt";
const _sI = "sessionId";
const _sIe = "settingId";
const _sN = "sessionName";
const _sT = "serviceTier";
const _se = "server";
const _ses = "session";
const _sess = "sessions";
const _set = "settings";
const _sett = "setting";
const _sk = "skewed";
const _so = "source";
const _sor = "sort";
const _sp = "speed";
const _spa = "sparse";
const _st = "status";
const _sta = "state";
const _t = "type";
const _tA = "toAt";
const _tB = "truncatedBy";
const _tIT = "totalInputTokens";
const _tK = "targetKind";
const _ta = "table";
const _tag = "tags";
const _tar = "target";
const _te = "term";
const _tex = "text";
const _ti = "title";
const _tim = "time";
const _to = "to";
const _tr = "truncated";
const _u = "unit";
const _uI = "usageId";
const _uR = "unboundRows";
const _ur = "url";
const _us = "usage";
const _v = "value";
const _vN = "valueNotes";
const _va = "values";
const _ve = "version";
const _ver = "verdict";
const _w = "work";
const _wCMU = "writeCostMicroUsd";
const _wFR = "webFetchRequests";
const _wI = "waitId";
const _wIo = "workId";
const _wSR = "webSearchRequests";
const _wa = "wait";
const n0 = "ai.common";
const n1 = "smithy.framework";
const n2 = "ai.castlist";
// smithy-typescript generated code
const schema_1 = require("@smithy/core/schema");
const CastlistServiceException_1 = require("../models/CastlistServiceException");
const errors_1 = require("../models/errors");
/* eslint no-var: 0 */
const _s_registry = new schema_1.TypeRegistry(_s);
exports.CastlistServiceException$ = [-3, _s, "CastlistServiceException", 0, [], []];
_s_registry.registerError(exports.CastlistServiceException$, CastlistServiceException_1.CastlistServiceException);
const n0_registry = new schema_1.TypeRegistry(n0);
const n1_registry = new schema_1.TypeRegistry(n1);
exports.Conflict$ = [-3, n0, _C,
    { [_e]: _c, [_hE]: 409 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.Conflict$, errors_1.Conflict);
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
exports.Binding$ = [3, n2, _B,
    0,
    [_t, _v],
    [0, 0], 2
];
exports.Event$ = [3, n2, _E,
    0,
    [_i, _t, _d, _sA, _rA, _cS, _sI],
    [0, 0, 15, 5, 5, 2, 0], 7
];
exports.EventRow$ = [3, n2, _ER,
    0,
    [_i, _t, _d, _sA, _rA, _cS, _sI, _sN],
    [0, 0, 15, 5, 5, 2, 0, 0], 8
];
exports.FrameField$ = [3, n2, _FF,
    0,
    [_n, _t, _r, _l, _de, _u, _cu, _lo, _f, _b, _k, _en, _h, _a, _dec, _te, _li, _vN],
    [0, 0, 0, () => exports.FrameText$, () => exports.FrameText$, 0, 0, 2, 1, 0, 2, 0, 2, 15, 15, 0, () => FrameLinks, () => exports.FrameValueNotes$], 3
];
exports.FrameLink$ = [3, n2, _FL,
    0,
    [_ur, _l, _ex],
    [0, () => exports.FrameLinkLabel$, 64 | 0], 1
];
exports.FrameLinkLabel$ = [3, n2, _FLL,
    0,
    [_j, _en_],
    [0, 0]
];
exports.FrameSource$ = [3, n2, _FS,
    0,
    [_n, _ti],
    [0, () => exports.FrameText$], 1
];
exports.FrameText$ = [3, n2, _FT,
    0,
    [_j, _en_],
    [0, 0], 2
];
exports.FrameValueNote$ = [3, n2, _FVN,
    0,
    [_tex, _ur],
    [() => exports.FrameValueNoteText$, 0], 1
];
exports.FrameValueNotes$ = [3, n2, _FVNr,
    0,
    [_it, _p],
    [() => FrameValueNoteItems, 0], 1
];
exports.FrameValueNoteText$ = [3, n2, _FVNT,
    0,
    [_j, _en_],
    [0, 0]
];
exports.GetGraphInput$ = [3, n2, _GGI,
    0,
    [_l, _fr, _to],
    [[0, { [_hQ]: _l }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]]
];
exports.GetGraphOutput$ = [3, n2, _GGO,
    0,
    [_aO, _no, _ed],
    [5, () => GraphNodes, () => Links], 3
];
exports.GetHealthInput$ = [3, n2, _GHI,
    0,
    [],
    []
];
exports.GetHealthOutput$ = [3, n2, _GHO,
    0,
    [_st, _ve, _now],
    [0, 0, 5], 3
];
exports.GetRequestIntervalFrameInput$ = [3, n2, _GRIFI,
    0,
    [_fr, _to, _ne],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [0, { [_hQ]: _ne }]], 2
];
exports.GetRequestIntervalFrameOutput$ = [3, n2, _GRIFO,
    0,
    [_pr, _so, _fr, _to, _aO, _fi, _va, _tr, _hi, _tB, _ne],
    [0, () => exports.FrameSource$, 5, 5, 5, () => FrameFields, [() => FrameColumns, 0], 2, 15, 0, 0], 9
];
exports.GetSessionInput$ = [3, n2, _GSI,
    0,
    [_sI],
    [[0, 1]], 1
];
exports.GetSessionLineageInput$ = [3, n2, _GSLI,
    0,
    [_sI, _di, _dep, _t],
    [[0, 1], [0, { [_hQ]: _di }], [1, { [_hQ]: _dep }], [0, { [_hQ]: _t }]], 1
];
exports.GetSessionLineageOutput$ = [3, n2, _GSLO,
    0,
    [_aO, _sI, _no, _ed],
    [5, 0, () => SessionRows, () => Links], 4
];
exports.GetSessionOutput$ = [3, n2, _GSO,
    0,
    [_i, _n, _ki, _is, _sA, _rA, _cS, _la, _bi, _cB, _ev, _set, _lI, _lO, _sta, _aO, _cSu, _cl, _eK],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, () => SessionBindings, () => SessionBindings, () => Events, () => Settings, () => Links, () => Links, () => exports.SessionState$, 5, () => exports.Setting$, 0, 0], 16
];
exports.GetSessionSettingAtInput$ = [3, n2, _GSSAI,
    0,
    [_sI, _tim],
    [[0, 1], [5, { [_hQ]: _tim }]], 2
];
exports.GetSessionSettingAtOutput$ = [3, n2, _GSSAO,
    0,
    [_aO, _sI, _at, _sett],
    [5, 0, 5, () => exports.Setting$], 3
];
exports.GetTimelineInput$ = [3, n2, _GTI,
    0,
    [_l, _fr, _to],
    [[0, { [_hQ]: _l }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]]
];
exports.GetTimelineOutput$ = [3, n2, _GTO,
    0,
    [_aO, _no, _ed, _ev, _set],
    [5, () => GraphNodes, () => Links, () => TimelineEvents, () => Settings], 5
];
exports.GetToolUseFrameInput$ = [3, n2, _GTUFI,
    0,
    [_fr, _to, _ne],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [0, { [_hQ]: _ne }]], 2
];
exports.GetToolUseFrameOutput$ = [3, n2, _GTUFO,
    0,
    [_pr, _so, _fr, _to, _aO, _fi, _va, _tr, _hi, _not, _tB, _ne],
    [0, () => exports.FrameSource$, 5, 5, 5, () => FrameFields, [() => FrameColumns, 0], 2, 15, () => exports.ToolUseNotes$, 0, 0], 10
];
exports.GetUsageFrameInput$ = [3, n2, _GUFI,
    0,
    [_fr, _to, _ta, _ne],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [0, { [_hQ]: _ta }], [0, { [_hQ]: _ne }]], 2
];
exports.GetUsageFrameOutput$ = [3, n2, _GUFO,
    0,
    [_pr, _so, _ta, _fr, _to, _aO, _fi, _va, _tr, _hi, _ne],
    [0, () => exports.FrameSource$, 0, 5, 5, 5, () => FrameFields, [() => FrameColumns, 0], 2, 15, 0], 10
];
exports.GraphNode$ = [3, n2, _GN,
    0,
    [_i, _n, _ki, _is, _sA, _rA, _cS, _sta, _cSu],
    [0, 0, 0, 0, 5, 5, 2, () => exports.SessionState$, () => exports.Setting$], 8
];
exports.Link$ = [3, n2, _L,
    0,
    [_i, _t, _fr, _to, _sA, _rA, _cS],
    [0, 0, 0, 0, 5, 5, 2], 7
];
exports.ListEventsInput$ = [3, n2, _LEI,
    0,
    [_t, _fr, _to, _re, _so, _sk, _mR, _nT, _ses],
    [[64 | 0, { [_hQ]: _t }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [0, { [_hQ]: _re }], [0, { [_hQ]: _so }], [2, { [_hQ]: _sk }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _ses }]]
];
exports.ListEventsOutput$ = [3, n2, _LEO,
    0,
    [_aO, _ev, _nT],
    [5, () => EventRows, 0], 2
];
exports.ListSessionSettingsInput$ = [3, n2, _LSSI,
    0,
    [_sI],
    [[0, 1]], 1
];
exports.ListSessionSettingsOutput$ = [3, n2, _LSSO,
    0,
    [_aO, _sI, _set],
    [5, 0, () => Settings], 3
];
exports.ListSessionsInput$ = [3, n2, _LSI,
    0,
    [_l, _bin, _at, _aF, _aT, _ki, _mo, _ef, _ac, _lB, _sk, _sor, _o, _mR, _nT, _in],
    [[64 | 0, { [_hQ]: _l }], [0, { [_hQ]: _bin }], [5, { [_hQ]: _at }], [5, { [_hQ]: _aF }], [5, { [_hQ]: _aT }], [0, { [_hQ]: _ki }], [0, { [_hQ]: _mo }], [0, { [_hQ]: _ef }], [2, { [_hQ]: _ac }], [0, { [_hQ]: _lB }], [2, { [_hQ]: _sk }], [0, { [_hQ]: _sor }], [0, { [_hQ]: _o }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [64 | 0, { [_hQ]: _in }]]
];
exports.ListSessionsOutput$ = [3, n2, _LSO,
    0,
    [_aO, _sess, _nT],
    [5, () => SessionRows, 0], 2
];
exports.ListSettingsInput$ = [3, n2, _LSIi,
    0,
    [_mo, _ef, _so, _fr, _to, _mi, _sk, _mR, _nT],
    [[0, { [_hQ]: _mo }], [0, { [_hQ]: _ef }], [0, { [_hQ]: _so }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [2, { [_hQ]: _mi }], [2, { [_hQ]: _sk }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
];
exports.ListSettingsOutput$ = [3, n2, _LSOi,
    0,
    [_aO, _set, _nT],
    [5, () => SettingRows, 0], 2
];
exports.ListUsageInput$ = [3, n2, _LUI,
    0,
    [_fr, _to, _l, _mR, _nT, _sI],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [64 | 0, { [_hQ]: _l }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _sI }]], 2
];
exports.ListUsageOutput$ = [3, n2, _LUO,
    0,
    [_aO, _us, _sess, _nT],
    [5, () => UsageRows, () => UsageSessions, 0], 3
];
exports.ListWorkInput$ = [3, n2, _LWI,
    0,
    [_fr, _to, _l, _ki, _mR, _nT, _sI],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [64 | 0, { [_hQ]: _l }], [0, { [_hQ]: _ki }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _sI }]], 2
];
exports.ListWorkOutput$ = [3, n2, _LWO,
    0,
    [_aO, _w, _sess, _nT],
    [5, () => WorkRows, () => WorkSessions, 0], 3
];
exports.PutEventInput$ = [3, n2, _PEI,
    0,
    [_eI, _is, _by, _t, _sA, _d],
    [[0, 1], 0, 0, 0, 5, 15], 5
];
exports.PutEventOutput$ = [3, n2, _PEO,
    0,
    [_i, _t, _d, _sA, _rA, _cS, _st, _sI],
    [0, 0, 15, 5, 5, 2, [1, 32], 0], 8
];
exports.PutLinkInput$ = [3, n2, _PLI,
    0,
    [_lIi, _is, _t, _fr, _to, _sA],
    [[0, 1], 0, 0, 0, 0, 5], 6
];
exports.PutLinkOutput$ = [3, n2, _PLO,
    0,
    [_i, _t, _fr, _to, _sA, _rA, _cS, _st],
    [0, 0, 0, 0, 5, 5, 2, [1, 32]], 8
];
exports.PutRequestIntervalInput$ = [3, n2, _PRII,
    0,
    [_iI, _is, _by, _at, _mo, _iM, _cT, _cRT, _cWT, _cWTa, _res, _aC, _wCMU, _sA, _ag],
    [[0, 1], 0, 0, 5, 0, 1, 1, 1, 1, 1, 0, 2, 1, 5, 0], 14
];
exports.PutRequestIntervalOutput$ = [3, n2, _PRIO,
    0,
    [_i, _is, _at, _mo, _iM, _cT, _cRT, _cWT, _cWTa, _res, _aC, _wCMU, _sA, _rA, _cS, _st, _sI, _ag],
    [0, 0, 5, 0, 1, 1, 1, 1, 1, 0, 2, 1, 5, 5, 2, [1, 32], 0, 0], 17
];
exports.PutSettingInput$ = [3, n2, _PSI,
    0,
    [_sIe, _is, _by, _mo, _ef, _so, _sA],
    [[0, 1], 0, 0, 0, 0, 0, 5], 7
];
exports.PutSettingOutput$ = [3, n2, _PSO,
    0,
    [_mo, _ef, _so, _sA, _rA, _cS, _st, _sI, _i],
    [0, 0, 0, 5, 5, 2, [1, 32], 0, 0], 8
];
exports.PutUsageInput$ = [3, n2, _PUI,
    0,
    [_uI, _is, _by, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa, _ef, _lRC, _lECMU, _lTT],
    [[0, 1], 0, 0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1], 20
];
exports.PutUsageOutput$ = [3, n2, _PUO,
    0,
    [_i, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _rA, _cS, _st, _sI, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa, _tIT, _ef, _lRC, _lECMU, _lTT],
    [0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 5, 2, [1, 32], 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1], 22
];
exports.PutWaitInput$ = [3, n2, _PWI,
    0,
    [_wI, _is, _by, _n_, _ki, _ha, _cA, _sA, _tex],
    [[0, 1], 0, 0, 1, 0, 2, 5, 5, 0], 8
];
exports.PutWaitOutput$ = [3, n2, _PWO,
    0,
    [_i, _is, _n_, _ki, _ha, _cA, _sA, _rA, _cS, _st, _sI, _tex],
    [0, 0, 1, 0, 2, 5, 5, 5, 2, [1, 32], 0, 0], 11
];
exports.PutWorkInput$ = [3, n2, _PWIu,
    0,
    [_wIo, _is, _by, _ki, _oA, _k, _sA, _ver, _ro, _lig, _tar, _tK, _iTn, _tag],
    [[0, 1], 0, 0, 0, 5, 0, 5, 0, 1, 2, 0, 0, 0, 64 | 0], 7
];
exports.PutWorkOutput$ = [3, n2, _PWOu,
    0,
    [_i, _is, _ki, _oA, _k, _sA, _rA, _cS, _st, _sI, _ver, _ro, _lig, _tar, _tK, _iTn, _tag],
    [0, 0, 0, 5, 0, 5, 5, 2, [1, 32], 0, 0, 1, 2, 0, 0, 0, 64 | 0], 10
];
exports.RegisterSessionInput$ = [3, n2, _RSI,
    0,
    [_is, _ki, _nP, _bi, _sA, _la, _set, _cl, _eK],
    [0, 0, 0, () => Bindings, 5, 128 | 0, () => exports.RequestedSettings$, 0, 0], 5
];
exports.RegisterSessionOutput$ = [3, n2, _RSO,
    0,
    [_ses, _cr, _st],
    [() => exports.SessionSummary$, 2, [1, 32]], 3
];
exports.RequestedSettings$ = [3, n2, _RS,
    0,
    [_mo, _ef],
    [0, 0], 2
];
exports.ResolveSessionsInput$ = [3, n2, _RSIe,
    0,
    [_is, _ref],
    [0, 64 | 0], 2
];
exports.ResolveSessionsOutput$ = [3, n2, _RSOe,
    0,
    [_aO, _resu],
    [5, () => SessionResolutions], 2
];
exports.SessionBinding$ = [3, n2, _SB,
    0,
    [_is, _t, _v, _iK, _sA, _rA],
    [0, 0, 0, 2, 5, 5], 6
];
exports.SessionResolution$ = [3, n2, _SR,
    0,
    [_ref_, _ses],
    [0, () => exports.SessionSummary$], 1
];
exports.SessionRow$ = [3, n2, _SRe,
    0,
    [_i, _n, _ki, _is, _sA, _rA, _cS, _la, _pre, _inf, _ur, _fEA, _lEA, _lET, _pres, _sk, _mo, _ef, _cl, _wa, _lAA, _eK],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, 2, 2, 0, 5, 5, 0, 0, 2, 0, 0, 0, () => exports.SessionWait$, 5, 0], 11
];
exports.SessionState$ = [3, n2, _SS,
    0,
    [_pre, _inf, _pres, _eA, _eAx],
    [2, 2, 0, 5, 5], 2
];
exports.SessionWait$ = [3, n2, _SW,
    0,
    [_ki, _ha, _cA, _sk, _tex],
    [0, 2, 5, 2, 0], 4
];
exports.Setting$ = [3, n2, _S,
    0,
    [_mo, _ef, _so, _sA, _rA, _cS, _sI, _i],
    [0, 0, 0, 5, 5, 2, 0, 0], 7
];
exports.SettingRow$ = [3, n2, _SRet,
    0,
    [_mo, _ef, _so, _sA, _rA, _cS, _sI, _sN, _i],
    [0, 0, 0, 5, 5, 2, 0, 0, 0], 8
];
exports.TimelineEvent$ = [3, n2, _TE,
    0,
    [_t, _rA, _inf, _sI, _re],
    [0, 5, 2, 0, 0], 4
];
exports.ToolUseNotes$ = [3, n2, _TUN,
    0,
    [_uR],
    [1], 1
];
exports.Usage$ = [3, n2, _Us,
    0,
    [_i, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _rA, _cS, _sI, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa, _tIT, _ef, _lRC, _lECMU, _lTT],
    [0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 5, 2, 0, 0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 1], 21
];
exports.UsageBucket$ = [3, n2, _UB,
    0,
    [_b, _aRC, _cMU],
    [1, 1, 1], 3
];
exports.UsageSession$ = [3, n2, _US,
    0,
    [_i, _n, _la, _cl],
    [0, 0, 128 | 0, 0], 3
];
exports.Work$ = [3, n2, _W,
    0,
    [_i, _is, _ki, _oA, _k, _sA, _rA, _cS, _sI, _ver, _ro, _lig, _tar, _tK, _iTn, _tag],
    [0, 0, 0, 5, 0, 5, 5, 2, 0, 0, 1, 2, 0, 0, 0, 64 | 0], 9
];
exports.WorkSession$ = [3, n2, _WS,
    0,
    [_i, _n, _la],
    [0, 0, 128 | 0], 3
];
exports.SessionSummary$ = [3, n0, _SSe,
    0,
    [_i, _n, _ki],
    [0, 0, 0], 3
];
exports.ValidationExceptionField$ = [3, n1, _VEF,
    0,
    [_pa, _m],
    [0, 0], 2
];
var Bindings = [1, n2, _Bi,
    0, () => exports.Binding$
];
var EventRows = [1, n2, _ERv,
    0, () => exports.EventRow$
];
var Events = [1, n2, _Ev,
    0, () => exports.Event$
];
var EventTypes = 64 | 0;
var FrameColumn = [1, n2, _FC,
    { [_spa]: 1 }, 15
];
var FrameColumns = [1, n2, _FCr,
    0, [() => FrameColumn,
        0]
];
var FrameFields = [1, n2, _FFr,
    0, () => exports.FrameField$
];
var FrameLinkExcept = 64 | 0;
var FrameLinks = [1, n2, _FLr,
    0, () => exports.FrameLink$
];
var GraphNodes = [1, n2, _GNr,
    0, () => exports.GraphNode$
];
var LabelFilters = 64 | 0;
var Links = [1, n2, _Li,
    0, () => exports.Link$
];
var SessionBindings = [1, n2, _SBe,
    0, () => exports.SessionBinding$
];
var SessionIncludes = 64 | 0;
var SessionRefs = 64 | 0;
var SessionResolutions = [1, n2, _SRes,
    0, () => exports.SessionResolution$
];
var SessionRows = [1, n2, _SRess,
    0, () => exports.SessionRow$
];
var SettingRows = [1, n2, _SRett,
    0, () => exports.SettingRow$
];
var Settings = [1, n2, _Se,
    0, () => exports.Setting$
];
var TimelineEvents = [1, n2, _TEi,
    0, () => exports.TimelineEvent$
];
var UsageBuckets = [1, n2, _UBs,
    0, () => exports.UsageBucket$
];
var UsageRows = [1, n2, _UR,
    0, () => exports.Usage$
];
var UsageSessions = [1, n2, _USs,
    0, () => exports.UsageSession$
];
var WorkRows = [1, n2, _WR,
    0, () => exports.Work$
];
var WorkSessions = [1, n2, _WSo,
    0, () => exports.WorkSession$
];
var WorkTags = 64 | 0;
var ValidationExceptionFieldList = [1, n1, _VEFL,
    0, () => exports.ValidationExceptionField$
];
var FrameValueNoteItems = [2, n2, _FVNI,
    0, 0, () => exports.FrameValueNote$
];
var Labels = 128 | 0;
exports.GetGraph$ = [9, n2, _GG,
    { [_ht]: ["GET", "/api/graph", 200] }, () => exports.GetGraphInput$, () => exports.GetGraphOutput$
];
exports.GetHealth$ = [9, n2, _GH,
    { [_ht]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetRequestIntervalFrame$ = [9, n2, _GRIF,
    { [_ht]: ["GET", "/api/frames/request-intervals", 200] }, () => exports.GetRequestIntervalFrameInput$, () => exports.GetRequestIntervalFrameOutput$
];
exports.GetSession$ = [9, n2, _GS,
    { [_ht]: ["GET", "/api/sessions/{sessionId}", 200] }, () => exports.GetSessionInput$, () => exports.GetSessionOutput$
];
exports.GetSessionLineage$ = [9, n2, _GSL,
    { [_ht]: ["GET", "/api/sessions/{sessionId}/lineage", 200] }, () => exports.GetSessionLineageInput$, () => exports.GetSessionLineageOutput$
];
exports.GetSessionSettingAt$ = [9, n2, _GSSA,
    { [_ht]: ["GET", "/api/sessions/{sessionId}/settings/at", 200] }, () => exports.GetSessionSettingAtInput$, () => exports.GetSessionSettingAtOutput$
];
exports.GetTimeline$ = [9, n2, _GT,
    { [_ht]: ["GET", "/api/timeline", 200] }, () => exports.GetTimelineInput$, () => exports.GetTimelineOutput$
];
exports.GetToolUseFrame$ = [9, n2, _GTUF,
    { [_ht]: ["GET", "/api/frames/tool-use", 200] }, () => exports.GetToolUseFrameInput$, () => exports.GetToolUseFrameOutput$
];
exports.GetUsageFrame$ = [9, n2, _GUF,
    { [_ht]: ["GET", "/api/frames/usage", 200] }, () => exports.GetUsageFrameInput$, () => exports.GetUsageFrameOutput$
];
exports.ListEvents$ = [9, n2, _LE,
    { [_ht]: ["GET", "/api/events", 200] }, () => exports.ListEventsInput$, () => exports.ListEventsOutput$
];
exports.ListSessions$ = [9, n2, _LS,
    { [_ht]: ["GET", "/api/sessions", 200] }, () => exports.ListSessionsInput$, () => exports.ListSessionsOutput$
];
exports.ListSessionSettings$ = [9, n2, _LSS,
    { [_ht]: ["GET", "/api/sessions/{sessionId}/settings", 200] }, () => exports.ListSessionSettingsInput$, () => exports.ListSessionSettingsOutput$
];
exports.ListSettings$ = [9, n2, _LSi,
    { [_ht]: ["GET", "/api/settings", 200] }, () => exports.ListSettingsInput$, () => exports.ListSettingsOutput$
];
exports.ListUsage$ = [9, n2, _LU,
    { [_ht]: ["GET", "/api/usage", 200] }, () => exports.ListUsageInput$, () => exports.ListUsageOutput$
];
exports.ListWork$ = [9, n2, _LW,
    { [_ht]: ["GET", "/api/work", 200] }, () => exports.ListWorkInput$, () => exports.ListWorkOutput$
];
exports.PutEvent$ = [9, n2, _PE,
    { [_ht]: ["PUT", "/api/events/{eventId}", 200] }, () => exports.PutEventInput$, () => exports.PutEventOutput$
];
exports.PutLink$ = [9, n2, _PL,
    { [_ht]: ["PUT", "/api/links/{linkId}", 200] }, () => exports.PutLinkInput$, () => exports.PutLinkOutput$
];
exports.PutRequestInterval$ = [9, n2, _PRI,
    { [_ht]: ["PUT", "/api/request-intervals/{intervalId}", 200] }, () => exports.PutRequestIntervalInput$, () => exports.PutRequestIntervalOutput$
];
exports.PutSetting$ = [9, n2, _PS,
    { [_ht]: ["PUT", "/api/settings/{settingId}", 200] }, () => exports.PutSettingInput$, () => exports.PutSettingOutput$
];
exports.PutUsage$ = [9, n2, _PU,
    { [_ht]: ["PUT", "/api/usage/{usageId}", 200] }, () => exports.PutUsageInput$, () => exports.PutUsageOutput$
];
exports.PutWait$ = [9, n2, _PW,
    { [_ht]: ["PUT", "/api/waits/{waitId}", 200] }, () => exports.PutWaitInput$, () => exports.PutWaitOutput$
];
exports.PutWork$ = [9, n2, _PWu,
    { [_ht]: ["PUT", "/api/work/{workId}", 200] }, () => exports.PutWorkInput$, () => exports.PutWorkOutput$
];
exports.RegisterSession$ = [9, n2, _RSe,
    { [_ht]: ["POST", "/api/sessions", 200] }, () => exports.RegisterSessionInput$, () => exports.RegisterSessionOutput$
];
exports.ResolveSessions$ = [9, n2, _RSes,
    { [_ht]: ["POST", "/api/sessions/resolve", 200] }, () => exports.ResolveSessionsInput$, () => exports.ResolveSessionsOutput$
];
