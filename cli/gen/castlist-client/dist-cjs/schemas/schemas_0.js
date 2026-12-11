"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListSessionSettingsOutput$ = exports.ListSessionSettingsInput$ = exports.ListEventsOutput$ = exports.ListEventsInput$ = exports.ListActorsOutput$ = exports.ListActorsInput$ = exports.ListActorSettingsOutput$ = exports.ListActorSettingsInput$ = exports.Link$ = exports.GraphNode$ = exports.GetToolUseFrameOutput$ = exports.GetToolUseFrameInput$ = exports.GetTimelineOutput$ = exports.GetTimelineInput$ = exports.GetSessionSettingAtOutput$ = exports.GetSessionSettingAtInput$ = exports.GetSessionOutput$ = exports.GetSessionLineageOutput$ = exports.GetSessionLineageInput$ = exports.GetSessionInput$ = exports.GetRequestIntervalFrameOutput$ = exports.GetRequestIntervalFrameInput$ = exports.GetLineageOutput$ = exports.GetLineageInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.GetGraphOutput$ = exports.GetGraphInput$ = exports.GetActorSettingAtOutput$ = exports.GetActorSettingAtInput$ = exports.GetActorOutput$ = exports.GetActorInput$ = exports.FrameText$ = exports.FrameSource$ = exports.FrameField$ = exports.EventRow$ = exports.Event$ = exports.Binding$ = exports.ActorState$ = exports.ActorRow$ = exports.ActorBinding$ = exports.errorTypeRegistries = exports.ValidationException$ = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.NotFound$ = exports.InternalError$ = exports.Forbidden$ = exports.Conflict$ = exports.CastlistServiceException$ = void 0;
exports.GetActorSettingAt$ = exports.GetActor$ = exports.ValidationExceptionField$ = exports.SessionSummary$ = exports.ActorSummary$ = exports.WorkSession$ = exports.WorkActor$ = exports.Work$ = exports.UsageSession$ = exports.UsageBucket$ = exports.UsageActor$ = exports.Usage$ = exports.ToolUseNotes$ = exports.TimelineEvent$ = exports.SettingRow$ = exports.Setting$ = exports.SessionState$ = exports.SessionRow$ = exports.SessionResolution$ = exports.SessionBinding$ = exports.ResolveSessionsOutput$ = exports.ResolveSessionsInput$ = exports.ResolveActorsOutput$ = exports.ResolveActorsInput$ = exports.Resolution$ = exports.RequestedSettings$ = exports.RegisterSessionOutput$ = exports.RegisterSessionInput$ = exports.RegisterActorOutput$ = exports.RegisterActorInput$ = exports.PutWorkOutput$ = exports.PutWorkInput$ = exports.PutUsageOutput$ = exports.PutUsageInput$ = exports.PutSettingOutput$ = exports.PutSettingInput$ = exports.PutRequestIntervalOutput$ = exports.PutRequestIntervalInput$ = exports.PutLinkOutput$ = exports.PutLinkInput$ = exports.PutEventOutput$ = exports.PutEventInput$ = exports.ListWorkOutput$ = exports.ListWorkInput$ = exports.ListUsageOutput$ = exports.ListUsageInput$ = exports.ListSettingsOutput$ = exports.ListSettingsInput$ = exports.ListSessionsOutput$ = exports.ListSessionsInput$ = void 0;
exports.ResolveSessions$ = exports.ResolveActors$ = exports.RegisterSession$ = exports.RegisterActor$ = exports.PutWork$ = exports.PutUsage$ = exports.PutSetting$ = exports.PutRequestInterval$ = exports.PutLink$ = exports.PutEvent$ = exports.ListWork$ = exports.ListUsage$ = exports.ListSettings$ = exports.ListSessionSettings$ = exports.ListSessions$ = exports.ListEvents$ = exports.ListActorSettings$ = exports.ListActors$ = exports.GetToolUseFrame$ = exports.GetTimeline$ = exports.GetSessionSettingAt$ = exports.GetSessionLineage$ = exports.GetSession$ = exports.GetRequestIntervalFrame$ = exports.GetLineage$ = exports.GetHealth$ = exports.GetGraph$ = void 0;
const _AB = "ActorBinding";
const _ABc = "ActorBindings";
const _AR = "ActorRow";
const _ARc = "ActorRows";
const _AS = "ActorState";
const _ASc = "ActorSummary";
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
const _FS = "FrameSource";
const _FT = "FrameText";
const _GA = "GetActor";
const _GAI = "GetActorInput";
const _GAO = "GetActorOutput";
const _GASA = "GetActorSettingAt";
const _GASAI = "GetActorSettingAtInput";
const _GASAO = "GetActorSettingAtOutput";
const _GG = "GetGraph";
const _GGI = "GetGraphInput";
const _GGO = "GetGraphOutput";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GL = "GetLineage";
const _GLI = "GetLineageInput";
const _GLO = "GetLineageOutput";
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
const _IE = "InternalError";
const _L = "Link";
const _LA = "ListActors";
const _LAI = "ListActorsInput";
const _LAO = "ListActorsOutput";
const _LAS = "ListActorSettings";
const _LASI = "ListActorSettingsInput";
const _LASO = "ListActorSettingsOutput";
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
const _PW = "PutWork";
const _PWI = "PutWorkInput";
const _PWO = "PutWorkOutput";
const _R = "Resolution";
const _RA = "RegisterActor";
const _RAI = "RegisterActorInput";
const _RAIe = "ResolveActorsInput";
const _RAO = "RegisterActorOutput";
const _RAOe = "ResolveActorsOutput";
const _RAe = "ResolveActors";
const _RS = "RequestedSettings";
const _RSI = "RegisterSessionInput";
const _RSIe = "ResolveSessionsInput";
const _RSO = "RegisterSessionOutput";
const _RSOe = "ResolveSessionsOutput";
const _RSe = "RegisterSession";
const _RSes = "ResolveSessions";
const _Re = "Resolutions";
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
const _Se = "Settings";
const _TE = "TimelineEvent";
const _TEi = "TimelineEvents";
const _TUN = "ToolUseNotes";
const _U = "Unavailable";
const _UA = "UsageActor";
const _UAs = "UsageActors";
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
const _WA = "WorkActor";
const _WAo = "WorkActors";
const _WR = "WorkRows";
const _WS = "WorkSession";
const _WSo = "WorkSessions";
const _a = "agg";
const _aC = "afterCompaction";
const _aF = "activeFrom";
const _aI = "actorId";
const _aN = "actorName";
const _aO = "asOf";
const _aRC = "apiRequestCount";
const _aT = "activeTo";
const _ac = "active";
const _act = "actors";
const _acto = "actor";
const _ag = "agent";
const _at = "at";
const _b = "bucket";
const _bi = "bindings";
const _bin = "binding";
const _bu = "buckets";
const _by = "by";
const _c = "client";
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
const _cr = "created";
const _cu = "currency";
const _d = "detail";
const _de = "description";
const _dep = "depth";
const _di = "direction";
const _e = "error";
const _eA = "enteredAt";
const _eAx = "exitedAt";
const _eI = "eventId";
const _ed = "edges";
const _ef = "effort";
const _en = "entity";
const _en_ = "en";
const _ev = "events";
const _f = "floor";
const _fA = "fromAt";
const _fEA = "firstEnteredAt";
const _fL = "fieldList";
const _fi = "fields";
const _fr = "from";
const _h = "hidden";
const _hE = "httpError";
const _hQ = "httpQuery";
const _hi = "hints";
const _ht = "http";
const _i = "issuer";
const _iCMU = "inputCostMicroUsd";
const _iI = "intervalId";
const _iK = "isKey";
const _iM = "intervalMs";
const _iT = "inputTokens";
const _iTn = "incidentType";
const _id = "id";
const _in = "inferred";
const _j = "ja";
const _k = "kind";
const _ke = "key";
const _l = "labels";
const _lB = "launchedBy";
const _lEA = "lastExitedAt";
const _lET = "lastExitType";
const _lI = "linksIn";
const _lIi = "linkId";
const _lO = "linksOut";
const _la = "label";
const _li = "light";
const _lo = "log";
const _m = "message";
const _mR = "maxResults";
const _mi = "mismatch";
const _mo = "model";
const _n = "name";
const _nP = "namePrefix";
const _nT = "nextToken";
const _no = "nodes";
const _not = "notes";
const _now = "now";
const _o = "order";
const _oA = "occurredAt";
const _oCMU = "outputCostMicroUsd";
const _oT = "outputTokens";
const _p = "present";
const _pTIT = "peakTotalInputTokens";
const _pa = "path";
const _pr = "presence";
const _pro = "protocol";
const _r = "role";
const _rA = "receivedAt";
const _re = "reason";
const _ref = "ref";
const _refs = "refs";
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
const _st = "state";
const _sta = "status";
const _t = "type";
const _tA = "toAt";
const _tB = "truncatedBy";
const _tIT = "totalInputTokens";
const _tK = "targetKind";
const _ta = "target";
const _tag = "tags";
const _ti = "title";
const _tim = "time";
const _to = "to";
const _tr = "truncated";
const _u = "url";
const _uI = "usageId";
const _uR = "unboundRows";
const _un = "unit";
const _us = "usage";
const _v = "value";
const _va = "values";
const _ve = "version";
const _ver = "verdict";
const _w = "work";
const _wCMU = "writeCostMicroUsd";
const _wFR = "webFetchRequests";
const _wI = "workId";
const _wSR = "webSearchRequests";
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
exports.ActorBinding$ = [3, n2, _AB,
    0,
    [_i, _t, _v, _iK, _sA, _rA],
    [0, 0, 0, 2, 5, 5], 6
];
exports.ActorRow$ = [3, n2, _AR,
    0,
    [_id, _n, _k, _i, _sA, _rA, _cS, _l, _p, _in, _u, _fEA, _lEA, _lET, _pr, _sk, _mo, _ef],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, 2, 2, 0, 5, 5, 0, 0, 2, 0, 0], 11
];
exports.ActorState$ = [3, n2, _AS,
    0,
    [_p, _in, _pr, _eA, _eAx],
    [2, 2, 0, 5, 5], 2
];
exports.Binding$ = [3, n2, _B,
    0,
    [_t, _v],
    [0, 0], 2
];
exports.Event$ = [3, n2, _E,
    0,
    [_id, _aI, _t, _d, _sA, _rA, _cS, _sI],
    [0, 0, 0, 15, 5, 5, 2, 0], 8
];
exports.EventRow$ = [3, n2, _ER,
    0,
    [_id, _aI, _t, _d, _sA, _rA, _cS, _aN, _sI, _sN],
    [0, 0, 0, 15, 5, 5, 2, 0, 0, 0], 10
];
exports.FrameField$ = [3, n2, _FF,
    0,
    [_n, _t, _r, _la, _de, _un, _cu, _lo, _f, _b, _ke, _en, _h, _a],
    [0, 0, 0, () => exports.FrameText$, () => exports.FrameText$, 0, 0, 2, 1, 0, 2, 0, 2, 15], 3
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
exports.GetActorInput$ = [3, n2, _GAI,
    0,
    [_aI],
    [[0, 1]], 1
];
exports.GetActorOutput$ = [3, n2, _GAO,
    0,
    [_id, _n, _k, _i, _sA, _rA, _cS, _l, _bi, _cB, _ev, _set, _lI, _lO, _st, _aO, _cSu],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, () => ActorBindings, () => ActorBindings, () => Events, () => Settings, () => Links, () => Links, () => exports.ActorState$, 5, () => exports.Setting$], 16
];
exports.GetActorSettingAtInput$ = [3, n2, _GASAI,
    0,
    [_aI, _tim],
    [[0, 1], [5, { [_hQ]: _tim }]], 2
];
exports.GetActorSettingAtOutput$ = [3, n2, _GASAO,
    0,
    [_aO, _aI, _at, _sett],
    [5, 0, 5, () => exports.Setting$], 3
];
exports.GetGraphInput$ = [3, n2, _GGI,
    0,
    [_la, _fr, _to],
    [[0, { [_hQ]: _la }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]]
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
    [_sta, _ve, _now],
    [0, 0, 5], 3
];
exports.GetLineageInput$ = [3, n2, _GLI,
    0,
    [_aI, _di, _dep, _t],
    [[0, 1], [0, { [_hQ]: _di }], [1, { [_hQ]: _dep }], [0, { [_hQ]: _t }]], 1
];
exports.GetLineageOutput$ = [3, n2, _GLO,
    0,
    [_aO, _aI, _no, _ed],
    [5, 0, () => ActorRows, () => Links], 4
];
exports.GetRequestIntervalFrameInput$ = [3, n2, _GRIFI,
    0,
    [_fr, _to],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]], 2
];
exports.GetRequestIntervalFrameOutput$ = [3, n2, _GRIFO,
    0,
    [_pro, _so, _fr, _to, _aO, _fi, _va, _tr, _hi, _tB],
    [0, () => exports.FrameSource$, 5, 5, 5, () => FrameFields, [() => FrameColumns, 0], 2, 15, 0], 9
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
    [_id, _n, _k, _i, _sA, _rA, _cS, _l, _bi, _cB, _ev, _set, _lI, _lO, _st, _aO, _cSu],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, () => SessionBindings, () => SessionBindings, () => Events, () => Settings, () => Links, () => Links, () => exports.SessionState$, 5, () => exports.Setting$], 16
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
    [_la, _fr, _to],
    [[0, { [_hQ]: _la }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]]
];
exports.GetTimelineOutput$ = [3, n2, _GTO,
    0,
    [_aO, _no, _ed, _ev, _set],
    [5, () => GraphNodes, () => Links, () => TimelineEvents, () => Settings], 5
];
exports.GetToolUseFrameInput$ = [3, n2, _GTUFI,
    0,
    [_fr, _to],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }]], 2
];
exports.GetToolUseFrameOutput$ = [3, n2, _GTUFO,
    0,
    [_pro, _so, _fr, _to, _aO, _fi, _va, _tr, _hi, _not, _tB],
    [0, () => exports.FrameSource$, 5, 5, 5, () => FrameFields, [() => FrameColumns, 0], 2, 15, () => exports.ToolUseNotes$, 0], 10
];
exports.GraphNode$ = [3, n2, _GN,
    0,
    [_id, _n, _k, _i, _sA, _rA, _cS, _st, _cSu],
    [0, 0, 0, 0, 5, 5, 2, () => exports.ActorState$, () => exports.Setting$], 8
];
exports.Link$ = [3, n2, _L,
    0,
    [_id, _t, _fr, _to, _sA, _rA, _cS],
    [0, 0, 0, 0, 5, 5, 2], 7
];
exports.ListActorSettingsInput$ = [3, n2, _LASI,
    0,
    [_aI],
    [[0, 1]], 1
];
exports.ListActorSettingsOutput$ = [3, n2, _LASO,
    0,
    [_aO, _aI, _set],
    [5, 0, () => Settings], 3
];
exports.ListActorsInput$ = [3, n2, _LAI,
    0,
    [_la, _bin, _at, _aF, _aT, _k, _mo, _ef, _ac, _lB, _sk, _sor, _o, _mR, _nT],
    [[64 | 0, { [_hQ]: _la }], [0, { [_hQ]: _bin }], [5, { [_hQ]: _at }], [5, { [_hQ]: _aF }], [5, { [_hQ]: _aT }], [0, { [_hQ]: _k }], [0, { [_hQ]: _mo }], [0, { [_hQ]: _ef }], [2, { [_hQ]: _ac }], [0, { [_hQ]: _lB }], [2, { [_hQ]: _sk }], [0, { [_hQ]: _sor }], [0, { [_hQ]: _o }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
];
exports.ListActorsOutput$ = [3, n2, _LAO,
    0,
    [_aO, _act, _nT],
    [5, () => ActorRows, 0], 2
];
exports.ListEventsInput$ = [3, n2, _LEI,
    0,
    [_t, _acto, _fr, _to, _re, _so, _sk, _mR, _nT, _ses],
    [[64 | 0, { [_hQ]: _t }], [0, { [_hQ]: _acto }], [5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [0, { [_hQ]: _re }], [0, { [_hQ]: _so }], [2, { [_hQ]: _sk }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _ses }]]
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
    [_la, _bin, _at, _aF, _aT, _k, _mo, _ef, _ac, _lB, _sk, _sor, _o, _mR, _nT],
    [[64 | 0, { [_hQ]: _la }], [0, { [_hQ]: _bin }], [5, { [_hQ]: _at }], [5, { [_hQ]: _aF }], [5, { [_hQ]: _aT }], [0, { [_hQ]: _k }], [0, { [_hQ]: _mo }], [0, { [_hQ]: _ef }], [2, { [_hQ]: _ac }], [0, { [_hQ]: _lB }], [2, { [_hQ]: _sk }], [0, { [_hQ]: _sor }], [0, { [_hQ]: _o }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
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
    [_fr, _to, _la, _aI, _mR, _nT, _sI],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [64 | 0, { [_hQ]: _la }], [0, { [_hQ]: _aI }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _sI }]], 2
];
exports.ListUsageOutput$ = [3, n2, _LUO,
    0,
    [_aO, _us, _act, _sess, _nT],
    [5, () => UsageRows, () => UsageActors, () => UsageSessions, 0], 4
];
exports.ListWorkInput$ = [3, n2, _LWI,
    0,
    [_fr, _to, _la, _aI, _k, _mR, _nT, _sI],
    [[5, { [_hQ]: _fr }], [5, { [_hQ]: _to }], [64 | 0, { [_hQ]: _la }], [0, { [_hQ]: _aI }], [0, { [_hQ]: _k }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _sI }]], 2
];
exports.ListWorkOutput$ = [3, n2, _LWO,
    0,
    [_aO, _w, _act, _sess, _nT],
    [5, () => WorkRows, () => WorkActors, () => WorkSessions, 0], 4
];
exports.PutEventInput$ = [3, n2, _PEI,
    0,
    [_eI, _i, _by, _t, _sA, _d],
    [[0, 1], 0, 0, 0, 5, 15], 5
];
exports.PutEventOutput$ = [3, n2, _PEO,
    0,
    [_id, _aI, _t, _d, _sA, _rA, _cS, _sta, _sI],
    [0, 0, 0, 15, 5, 5, 2, [1, 32], 0], 9
];
exports.PutLinkInput$ = [3, n2, _PLI,
    0,
    [_lIi, _i, _t, _fr, _to, _sA],
    [[0, 1], 0, 0, 0, 0, 5], 6
];
exports.PutLinkOutput$ = [3, n2, _PLO,
    0,
    [_id, _t, _fr, _to, _sA, _rA, _cS, _sta],
    [0, 0, 0, 0, 5, 5, 2, [1, 32]], 8
];
exports.PutRequestIntervalInput$ = [3, n2, _PRII,
    0,
    [_iI, _i, _by, _at, _mo, _iM, _cT, _cRT, _cWT, _cWTa, _res, _aC, _wCMU, _sA, _ag],
    [[0, 1], 0, 0, 5, 0, 1, 1, 1, 1, 1, 0, 2, 1, 5, 0], 14
];
exports.PutRequestIntervalOutput$ = [3, n2, _PRIO,
    0,
    [_id, _aI, _i, _at, _mo, _iM, _cT, _cRT, _cWT, _cWTa, _res, _aC, _wCMU, _sA, _rA, _cS, _sta, _sI, _ag],
    [0, 0, 0, 5, 0, 1, 1, 1, 1, 1, 0, 2, 1, 5, 5, 2, [1, 32], 0, 0], 18
];
exports.PutSettingInput$ = [3, n2, _PSI,
    0,
    [_sIe, _i, _by, _mo, _ef, _so, _sA],
    [[0, 1], 0, 0, 0, 0, 0, 5], 7
];
exports.PutSettingOutput$ = [3, n2, _PSO,
    0,
    [_aI, _mo, _ef, _so, _sA, _rA, _cS, _sta, _sI, _id],
    [0, 0, 0, 0, 5, 5, 2, [1, 32], 0, 0], 9
];
exports.PutUsageInput$ = [3, n2, _PUI,
    0,
    [_uI, _i, _by, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa],
    [[0, 1], 0, 0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 0, 1, 1, 1, 1, 1], 20
];
exports.PutUsageOutput$ = [3, n2, _PUO,
    0,
    [_id, _aI, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _rA, _cS, _sta, _sI, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa, _tIT],
    [0, 0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 5, 2, [1, 32], 0, 0, 1, 1, 1, 1, 1, 1], 23
];
exports.PutWorkInput$ = [3, n2, _PWI,
    0,
    [_wI, _i, _by, _k, _oA, _ke, _sA, _ver, _ro, _li, _ta, _tK, _iTn, _tag],
    [[0, 1], 0, 0, 0, 5, 0, 5, 0, 1, 2, 0, 0, 0, 64 | 0], 7
];
exports.PutWorkOutput$ = [3, n2, _PWO,
    0,
    [_id, _aI, _i, _k, _oA, _ke, _sA, _rA, _cS, _sta, _sI, _ver, _ro, _li, _ta, _tK, _iTn, _tag],
    [0, 0, 0, 0, 5, 0, 5, 5, 2, [1, 32], 0, 0, 1, 2, 0, 0, 0, 64 | 0], 11
];
exports.RegisterActorInput$ = [3, n2, _RAI,
    0,
    [_i, _k, _nP, _bi, _sA, _l, _set],
    [0, 0, 0, () => Bindings, 5, 128 | 0, () => exports.RequestedSettings$], 5
];
exports.RegisterActorOutput$ = [3, n2, _RAO,
    0,
    [_acto, _cr, _sta],
    [() => exports.ActorSummary$, 2, [1, 32]], 3
];
exports.RegisterSessionInput$ = [3, n2, _RSI,
    0,
    [_i, _k, _nP, _bi, _sA, _l, _set],
    [0, 0, 0, () => Bindings, 5, 128 | 0, () => exports.RequestedSettings$], 5
];
exports.RegisterSessionOutput$ = [3, n2, _RSO,
    0,
    [_ses, _cr, _sta],
    [() => exports.SessionSummary$, 2, [1, 32]], 3
];
exports.RequestedSettings$ = [3, n2, _RS,
    0,
    [_mo, _ef],
    [0, 0], 2
];
exports.Resolution$ = [3, n2, _R,
    0,
    [_ref, _acto],
    [0, () => exports.ActorSummary$], 1
];
exports.ResolveActorsInput$ = [3, n2, _RAIe,
    0,
    [_i, _refs],
    [0, 64 | 0], 2
];
exports.ResolveActorsOutput$ = [3, n2, _RAOe,
    0,
    [_aO, _resu],
    [5, () => Resolutions], 2
];
exports.ResolveSessionsInput$ = [3, n2, _RSIe,
    0,
    [_i, _refs],
    [0, 64 | 0], 2
];
exports.ResolveSessionsOutput$ = [3, n2, _RSOe,
    0,
    [_aO, _resu],
    [5, () => SessionResolutions], 2
];
exports.SessionBinding$ = [3, n2, _SB,
    0,
    [_i, _t, _v, _iK, _sA, _rA],
    [0, 0, 0, 2, 5, 5], 6
];
exports.SessionResolution$ = [3, n2, _SR,
    0,
    [_ref, _ses],
    [0, () => exports.SessionSummary$], 1
];
exports.SessionRow$ = [3, n2, _SRe,
    0,
    [_id, _n, _k, _i, _sA, _rA, _cS, _l, _p, _in, _u, _fEA, _lEA, _lET, _pr, _sk, _mo, _ef],
    [0, 0, 0, 0, 5, 5, 2, 128 | 0, 2, 2, 0, 5, 5, 0, 0, 2, 0, 0], 11
];
exports.SessionState$ = [3, n2, _SS,
    0,
    [_p, _in, _pr, _eA, _eAx],
    [2, 2, 0, 5, 5], 2
];
exports.Setting$ = [3, n2, _S,
    0,
    [_aI, _mo, _ef, _so, _sA, _rA, _cS, _sI, _id],
    [0, 0, 0, 0, 5, 5, 2, 0, 0], 8
];
exports.SettingRow$ = [3, n2, _SRet,
    0,
    [_aI, _mo, _ef, _so, _sA, _rA, _cS, _aN, _sI, _sN, _id],
    [0, 0, 0, 0, 5, 5, 2, 0, 0, 0, 0], 10
];
exports.TimelineEvent$ = [3, n2, _TE,
    0,
    [_aI, _t, _rA, _in, _sI, _re],
    [0, 0, 5, 2, 0, 0], 5
];
exports.ToolUseNotes$ = [3, n2, _TUN,
    0,
    [_uR],
    [1], 1
];
exports.Usage$ = [3, n2, _Us,
    0,
    [_id, _aI, _mo, _sp, _sT, _fA, _tA, _aRC, _iT, _oT, _cRT, _cWT, _cWTa, _wSR, _wFR, _cMU, _pTIT, _bu, _sA, _rA, _cS, _sI, _ag, _iCMU, _oCMU, _cRCMU, _cWCMU, _cWCMUa, _tIT],
    [0, 0, 0, 0, 0, 5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, () => UsageBuckets, 5, 5, 2, 0, 0, 1, 1, 1, 1, 1, 1], 22
];
exports.UsageActor$ = [3, n2, _UA,
    0,
    [_id, _n, _l],
    [0, 0, 128 | 0], 3
];
exports.UsageBucket$ = [3, n2, _UB,
    0,
    [_b, _aRC, _cMU],
    [1, 1, 1], 3
];
exports.UsageSession$ = [3, n2, _US,
    0,
    [_id, _n, _l],
    [0, 0, 128 | 0], 3
];
exports.Work$ = [3, n2, _W,
    0,
    [_id, _aI, _i, _k, _oA, _ke, _sA, _rA, _cS, _sI, _ver, _ro, _li, _ta, _tK, _iTn, _tag],
    [0, 0, 0, 0, 5, 0, 5, 5, 2, 0, 0, 1, 2, 0, 0, 0, 64 | 0], 10
];
exports.WorkActor$ = [3, n2, _WA,
    0,
    [_id, _n, _l],
    [0, 0, 128 | 0], 3
];
exports.WorkSession$ = [3, n2, _WS,
    0,
    [_id, _n, _l],
    [0, 0, 128 | 0], 3
];
exports.ActorSummary$ = [3, n0, _ASc,
    0,
    [_id, _n, _k],
    [0, 0, 0], 3
];
exports.SessionSummary$ = [3, n0, _SSe,
    0,
    [_id, _n, _k],
    [0, 0, 0], 3
];
exports.ValidationExceptionField$ = [3, n1, _VEF,
    0,
    [_pa, _m],
    [0, 0], 2
];
var ActorBindings = [1, n2, _ABc,
    0, () => exports.ActorBinding$
];
var ActorRefs = 64 | 0;
var ActorRows = [1, n2, _ARc,
    0, () => exports.ActorRow$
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
var GraphNodes = [1, n2, _GNr,
    0, () => exports.GraphNode$
];
var LabelFilters = 64 | 0;
var Links = [1, n2, _Li,
    0, () => exports.Link$
];
var Resolutions = [1, n2, _Re,
    0, () => exports.Resolution$
];
var SessionBindings = [1, n2, _SBe,
    0, () => exports.SessionBinding$
];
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
var UsageActors = [1, n2, _UAs,
    0, () => exports.UsageActor$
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
var WorkActors = [1, n2, _WAo,
    0, () => exports.WorkActor$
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
var Labels = 128 | 0;
exports.GetActor$ = [9, n2, _GA,
    { [_ht]: ["GET", "/api/actors/{actorId}", 200] }, () => exports.GetActorInput$, () => exports.GetActorOutput$
];
exports.GetActorSettingAt$ = [9, n2, _GASA,
    { [_ht]: ["GET", "/api/actors/{actorId}/settings/at", 200] }, () => exports.GetActorSettingAtInput$, () => exports.GetActorSettingAtOutput$
];
exports.GetGraph$ = [9, n2, _GG,
    { [_ht]: ["GET", "/api/graph", 200] }, () => exports.GetGraphInput$, () => exports.GetGraphOutput$
];
exports.GetHealth$ = [9, n2, _GH,
    { [_ht]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetLineage$ = [9, n2, _GL,
    { [_ht]: ["GET", "/api/actors/{actorId}/lineage", 200] }, () => exports.GetLineageInput$, () => exports.GetLineageOutput$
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
exports.ListActors$ = [9, n2, _LA,
    { [_ht]: ["GET", "/api/actors", 200] }, () => exports.ListActorsInput$, () => exports.ListActorsOutput$
];
exports.ListActorSettings$ = [9, n2, _LAS,
    { [_ht]: ["GET", "/api/actors/{actorId}/settings", 200] }, () => exports.ListActorSettingsInput$, () => exports.ListActorSettingsOutput$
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
exports.PutWork$ = [9, n2, _PW,
    { [_ht]: ["PUT", "/api/work/{workId}", 200] }, () => exports.PutWorkInput$, () => exports.PutWorkOutput$
];
exports.RegisterActor$ = [9, n2, _RA,
    { [_ht]: ["POST", "/api/actors", 200] }, () => exports.RegisterActorInput$, () => exports.RegisterActorOutput$
];
exports.RegisterSession$ = [9, n2, _RSe,
    { [_ht]: ["POST", "/api/sessions", 200] }, () => exports.RegisterSessionInput$, () => exports.RegisterSessionOutput$
];
exports.ResolveActors$ = [9, n2, _RAe,
    { [_ht]: ["POST", "/api/resolve", 200] }, () => exports.ResolveActorsInput$, () => exports.ResolveActorsOutput$
];
exports.ResolveSessions$ = [9, n2, _RSes,
    { [_ht]: ["POST", "/api/sessions/resolve", 200] }, () => exports.ResolveSessionsInput$, () => exports.ResolveSessionsOutput$
];
