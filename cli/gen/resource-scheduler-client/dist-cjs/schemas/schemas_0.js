"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ListPermitsInput$ = exports.ListNoticesOutput$ = exports.ListNoticesInput$ = exports.ListHistoryOutput$ = exports.ListHistoryInput$ = exports.ListAsksOutput$ = exports.ListAsksInput$ = exports.Lines$ = exports.ImportRecordsOutput$ = exports.ImportRecordsInput$ = exports.ImportHandAsksOutput$ = exports.ImportHandAsksInput$ = exports.HostProcess$ = exports.HandReplay$ = exports.HandAsk$ = exports.HandAnswer$ = exports.GoneRun$ = exports.GetStateOutput$ = exports.GetStateInput$ = exports.GetScopeOutput$ = exports.GetScopeInput$ = exports.GetManualOutput$ = exports.GetManualInput$ = exports.GetLinesOutput$ = exports.GetLinesInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.ExportRecordsOutput$ = exports.ExportRecordsInput$ = exports.EndRunOutput$ = exports.EndRunInput$ = exports.BeginShotOutput$ = exports.BeginShotInput$ = exports.BeginRunOutput$ = exports.BeginRunInput$ = exports.BeatRunOutput$ = exports.BeatRunInput$ = exports.AskPermitOutput$ = exports.AskPermitInput$ = exports.Ask$ = exports.errorTypeRegistries = exports.ValidationException$ = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.NotManualMode$ = exports.ManualMode$ = exports.LinesMismatch$ = exports.InternalError$ = exports.Forbidden$ = exports.ResourceSchedulerServiceException$ = void 0;
exports.ListPermits$ = exports.ListNotices$ = exports.ListHistory$ = exports.ListAsks$ = exports.ImportRecords$ = exports.ImportHandAsks$ = exports.GetState$ = exports.GetScope$ = exports.GetManual$ = exports.GetLines$ = exports.GetHealth$ = exports.ExportRecords$ = exports.EndRun$ = exports.BeginShot$ = exports.BeginRun$ = exports.BeatRun$ = exports.AskPermit$ = exports.ValidationExceptionField$ = exports.WithdrawAskOutput$ = exports.WithdrawAskInput$ = exports.TakeNoticeOutput$ = exports.TakeNoticeInput$ = exports.Source$ = exports.SetManualOutput$ = exports.SetManualInput$ = exports.SetAutoOutput$ = exports.SetAutoInput$ = exports.Scope$ = exports.RunRecord$ = exports.Run$ = exports.ReportGoneOutput$ = exports.ReportGoneInput$ = exports.ReplayHandAsksOutput$ = exports.ReplayHandAsksInput$ = exports.RemovePermitOutput$ = exports.RemovePermitInput$ = exports.Refusal$ = exports.PutScopeOutput$ = exports.PutScopeInput$ = exports.PutLinesOutput$ = exports.PutLinesInput$ = exports.PlacePermitOutput$ = exports.PlacePermitInput$ = exports.PermitRecord$ = exports.Permit$ = exports.Notice$ = exports.NamedCores$ = exports.ListRunsOutput$ = exports.ListRunsInput$ = exports.ListPermitsOutput$ = void 0;
exports.WithdrawAsk$ = exports.TakeNotice$ = exports.SetManual$ = exports.SetAuto$ = exports.ReportGone$ = exports.ReplayHandAsks$ = exports.RemovePermit$ = exports.PutScope$ = exports.PutLines$ = exports.PlacePermit$ = exports.ListRuns$ = void 0;
const _A = "Ask";
const _AP = "AskPermit";
const _API = "AskPermitInput";
const _APO = "AskPermitOutput";
const _As = "Asks";
const _BR = "BeatRun";
const _BRI = "BeatRunInput";
const _BRIe = "BeginRunInput";
const _BRO = "BeatRunOutput";
const _BROe = "BeginRunOutput";
const _BRe = "BeginRun";
const _BS = "BeginShot";
const _BSI = "BeginShotInput";
const _BSO = "BeginShotOutput";
const _ER = "EndRun";
const _ERI = "EndRunInput";
const _ERIx = "ExportRecordsInput";
const _ERO = "EndRunOutput";
const _EROx = "ExportRecordsOutput";
const _ERx = "ExportRecords";
const _F = "Forbidden";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GL = "GetLines";
const _GLI = "GetLinesInput";
const _GLO = "GetLinesOutput";
const _GM = "GetManual";
const _GMI = "GetManualInput";
const _GMO = "GetManualOutput";
const _GR = "GoneRun";
const _GRo = "GoneRuns";
const _GS = "GetScope";
const _GSI = "GetScopeInput";
const _GSIe = "GetStateInput";
const _GSO = "GetScopeOutput";
const _GSOe = "GetStateOutput";
const _GSe = "GetState";
const _HA = "HandAnswer";
const _HAa = "HandAsk";
const _HAan = "HandAnswers";
const _HAand = "HandAsks";
const _HP = "HostProcess";
const _HPo = "HostProcesses";
const _HR = "HandReplay";
const _HRa = "HandReplays";
const _IE = "InternalError";
const _IHA = "ImportHandAsks";
const _IHAI = "ImportHandAsksInput";
const _IHAO = "ImportHandAsksOutput";
const _IR = "ImportRecords";
const _IRI = "ImportRecordsInput";
const _IRO = "ImportRecordsOutput";
const _L = "Lines";
const _LA = "ListAsks";
const _LAI = "ListAsksInput";
const _LAO = "ListAsksOutput";
const _LH = "ListHistory";
const _LHI = "ListHistoryInput";
const _LHO = "ListHistoryOutput";
const _LM = "LinesMismatch";
const _LN = "ListNotices";
const _LNI = "ListNoticesInput";
const _LNO = "ListNoticesOutput";
const _LP = "ListPermits";
const _LPI = "ListPermitsInput";
const _LPO = "ListPermitsOutput";
const _LR = "ListRuns";
const _LRI = "ListRunsInput";
const _LRO = "ListRunsOutput";
const _MM = "ManualMode";
const _N = "Notice";
const _NC = "NamedCores";
const _NCL = "NamedCoresList";
const _NMM = "NotManualMode";
const _No = "Notices";
const _P = "Permit";
const _PL = "PutLines";
const _PLI = "PutLinesInput";
const _PLO = "PutLinesOutput";
const _PP = "PlacePermit";
const _PPI = "PlacePermitInput";
const _PPO = "PlacePermitOutput";
const _PR = "PermitRecord";
const _PRe = "PermitRecords";
const _PS = "PutScope";
const _PSI = "PutScopeInput";
const _PSO = "PutScopeOutput";
const _PTL = "PayloadTooLarge";
const _Pe = "Permits";
const _R = "Refusal";
const _RG = "ReportGone";
const _RGI = "ReportGoneInput";
const _RGO = "ReportGoneOutput";
const _RHA = "ReplayHandAsks";
const _RHAI = "ReplayHandAsksInput";
const _RHAO = "ReplayHandAsksOutput";
const _RP = "RemovePermit";
const _RPI = "RemovePermitInput";
const _RPO = "RemovePermitOutput";
const _RR = "RunRecord";
const _RRu = "RunRecords";
const _Ru = "Run";
const _Run = "Runs";
const _S = "Scope";
const _SA = "SetAuto";
const _SAI = "SetAutoInput";
const _SAO = "SetAutoOutput";
const _SM = "SetManual";
const _SMI = "SetManualInput";
const _SMO = "SetManualOutput";
const _So = "Source";
const _Sou = "Sources";
const _TN = "TakeNotice";
const _TNI = "TakeNoticeInput";
const _TNO = "TakeNoticeOutput";
const _U = "Unavailable";
const _VE = "ValidationException";
const _VEF = "ValidationExceptionField";
const _VEFL = "ValidationExceptionFieldList";
const _WA = "WithdrawAsk";
const _WAI = "WithdrawAskInput";
const _WAO = "WithdrawAskOutput";
const _a = "auto";
const _aA = "askedAt";
const _aAn = "answersAdded";
const _aAs = "asksAdded";
const _aI = "askId";
const _aK = "asksKnown";
const _aKn = "answersKnown";
const _ah = "ahead";
const _an = "answer";
const _ans = "answers";
const _as = "ask";
const _ask = "asks";
const _at = "at";
const _b = "by";
const _bP = "busyPids";
const _bR = "busyRuns";
const _bRS = "blenderRunSeconds";
const _be = "beat";
const _bu = "built";
const _c = "client";
const _ca = "carry";
const _cap = "cap";
const _cl = "clash";
const _cle = "cleared";
const _co = "command";
const _cod = "code";
const _con = "containers";
const _cor = "cores";
const _d = "dir";
const _e = "error";
const _eH = "endedHow";
const _en = "ended";
const _f = "free";
const _fL = "fieldList";
const _fr = "fresh";
const _fro = "from";
const _g = "gone";
const _h = "hold";
const _hE = "httpError";
const _hL = "handLimit";
const _hP = "holdsPushes";
const _hQ = "httpQuery";
const _hU = "heldUntil";
const _ho = "holding";
const _how = "how";
const _ht = "http";
const _i = "id";
const _iP = "inPermit";
const _id = "idle";
const _it = "items";
const _jA = "judgedAt";
const _k = "key";
const _kWM = "keeperWaitMinutes";
const _ke = "keeper";
const _ki = "kinds";
const _kin = "kind";
const _kn = "known";
const _l = "light";
const _lB = "loadBelow";
const _lL = "loadLimit";
const _lLi = "lightLoad";
const _lM = "lightMax";
const _lMo = "loadMax";
const _lP = "lightProblem";
const _lR = "lightRead";
const _lRS = "lightRunSeconds";
const _lSL = "lightStopLoad";
const _li = "lines";
const _lim = "limit";
const _lo = "load1";
const _m = "message";
const _mAH = "maxAheadHours";
const _mE = "metricsError";
const _mM = "maxMinutes";
const _mP = "memoryPressure";
const _mPa = "maxPer30";
const _mR = "maxRuns";
const _ma = "manual";
const _mi = "minutes";
const _mo = "mode";
const _n = "now";
const _na = "name";
const _ne = "next";
const _no = "notices";
const _o = "outside";
const _oK = "offKind";
const _on = "on";
const _ot = "others";
const _ou = "outcome";
const _p = "project";
const _pA = "permitsAdded";
const _pF = "permitFrom";
const _pI = "permitId";
const _pK = "permitsKnown";
const _pM = "per30Minutes";
const _pR = "permitsRemoved";
const _pRM = "pairRunMinutes";
const _pS = "pidStarted";
const _pSo = "pollSeconds";
const _pU = "permitUntil";
const _pa = "partner";
const _pai = "pair";
const _pat = "patrolled";
const _path = "path";
const _pe = "per30";
const _per = "permit";
const _perm = "permits";
const _pi = "pid";
const _pr = "print";
const _pro = "processes";
const _prob = "problem";
const _r = "runs";
const _rA = "runsAdded";
const _rH = "removedHow";
const _rK = "runsKnown";
const _rMM = "runningMaxMinutes";
const _rP = "replacePermits";
const _rW = "realWorktree";
const _ra = "raw";
const _re = "repo";
const _rea = "reason";
const _ref = "refusal";
const _rem = "removed";
const _ren = "render";
const _rep = "replayed";
const _ret = "retry";
const _ro = "role";
const _ru = "run";
const _s = "smithy.ts.sdk.synthetic.dev.resourcescheduler";
const _sA = "seenAt";
const _sC = "shortCount";
const _sL = "shortLoad";
const _sS = "shortSeconds";
const _sW = "sameWorktree";
const _sWM = "shortWindowMinutes";
const _sc = "scope";
const _se = "server";
const _sec = "seconds";
const _sh = "shape";
const _sha = "shaped";
const _sho = "short";
const _si = "signal";
const _so = "sources";
const _st = "state";
const _sta = "status";
const _star = "start";
const _sto = "stop";
const _stop = "stopped";
const _stu = "stuck";
const _t = "target";
const _ta = "taken";
const _to = "total";
const _u = "usable";
const _uC = "usedCores";
const _un = "until";
const _unk = "unknown";
const _v = "version";
const _w = "what";
const _wa = "wait";
const _was = "was";
const _wi = "window";
const _wit = "withdrawn";
const _wo = "worktree";
const n0 = "dev.resourcescheduler";
const n1 = "smithy.framework";
// smithy-typescript generated code
const schema_1 = require("@smithy/core/schema");
const errors_1 = require("../models/errors");
const ResourceSchedulerServiceException_1 = require("../models/ResourceSchedulerServiceException");
/* eslint no-var: 0 */
const _s_registry = new schema_1.TypeRegistry(_s);
exports.ResourceSchedulerServiceException$ = [-3, _s, "ResourceSchedulerServiceException", 0, [], []];
_s_registry.registerError(exports.ResourceSchedulerServiceException$, ResourceSchedulerServiceException_1.ResourceSchedulerServiceException);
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
exports.LinesMismatch$ = [-3, n0, _LM,
    { [_e]: _c, [_hE]: 409 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.LinesMismatch$, errors_1.LinesMismatch);
exports.ManualMode$ = [-3, n0, _MM,
    { [_e]: _c, [_hE]: 409 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.ManualMode$, errors_1.ManualMode);
exports.NotManualMode$ = [-3, n0, _NMM,
    { [_e]: _c, [_hE]: 409 },
    [_m],
    [0], 1
];
n0_registry.registerError(exports.NotManualMode$, errors_1.NotManualMode);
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
exports.Ask$ = [3, n0, _A,
    0,
    [_i, _k, _p, _w, _mi, _l, _ki, _st, _ke, _o, _aA, _sA, _a, _r, _pe, _h, _lo, _jA, _pI],
    [0, 0, 0, 0, 1, 2, 64 | 0, 0, 2, 64 | 0, 5, 5, 2, 1, 1, 0, 1, 5, 1], 13
];
exports.AskPermitInput$ = [3, n0, _API,
    0,
    [_i, _k, _p, _w, _mi, _li, _b, _l, _ki, _r, _pe],
    [0, 0, 0, 0, 1, () => exports.Lines$, 0, 2, 64 | 0, 1, 1], 7
];
exports.AskPermitOutput$ = [3, n0, _APO,
    0,
    [_ou, _as, _ho, _n, _per, _ah, _f],
    [0, () => exports.Ask$, () => Permits, 5, () => exports.Permit$, 1, 5], 4
];
exports.BeatRunInput$ = [3, n0, _BRI,
    0,
    [_i, _id, _lo],
    [[0, 1], 2, 1], 1
];
exports.BeatRunOutput$ = [3, n0, _BRO,
    0,
    [_kn, _sto, _n, _pa],
    [2, 2, 5, () => exports.Permit$], 3
];
exports.BeginRunInput$ = [3, n0, _BRIe,
    0,
    [_i, _k, _p, _kin, _co, _wo, _d, _sh, _pr, _lo, _li, _b, _ro, _rW, _re, _fr, _ca, _lP, _lR, _t, _ren, _pro, _g, _pi, _pS],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, () => exports.Lines$, 0, 0, 0, 0, 2, 2, 0, 2, 0, 2, () => HostProcesses, () => GoneRuns, 1, 0], 12
];
exports.BeginRunOutput$ = [3, n0, _BROe,
    0,
    [_ou, _rep, _n, _ru, _per, _ref],
    [0, 2, 5, () => exports.Run$, () => exports.Permit$, () => exports.Refusal$], 3
];
exports.BeginShotInput$ = [3, n0, _BSI,
    0,
    [_i, _k, _p, _co, _wo, _sh, _lo, _li, _b, _ro, _lP, _g, _pi, _pS],
    [0, 0, 0, 0, 0, 0, 1, () => exports.Lines$, 0, 0, 0, () => GoneRuns, 1, 0], 9
];
exports.BeginShotOutput$ = [3, n0, _BSO,
    0,
    [_ou, _rep, _n, _ru, _per, _ref],
    [0, 2, 5, () => exports.Run$, () => exports.Permit$, () => exports.Refusal$], 3
];
exports.EndRunInput$ = [3, n0, _ERI,
    0,
    [_i, _sec, _b, _sta, _si, _stop, _stu, _bu, _en],
    [[0, 1], 1, 0, 1, 0, 0, 2, 1, 5], 3
];
exports.EndRunOutput$ = [3, n0, _ERO,
    0,
    [_en, _n, _ru],
    [2, 5, () => exports.Run$], 2
];
exports.ExportRecordsInput$ = [3, n0, _ERIx,
    0,
    [],
    []
];
exports.ExportRecordsOutput$ = [3, n0, _EROx,
    0,
    [_ma, _perm, _r, _n],
    [2, () => Permits, () => Runs, 5], 4
];
exports.GetHealthInput$ = [3, n0, _GHI,
    0,
    [],
    []
];
exports.GetHealthOutput$ = [3, n0, _GHO,
    0,
    [_sta, _v, _n, _pat],
    [0, 0, 5, 5], 3
];
exports.GetLinesInput$ = [3, n0, _GLI,
    0,
    [],
    []
];
exports.GetLinesOutput$ = [3, n0, _GLO,
    0,
    [_li],
    [() => exports.Lines$]
];
exports.GetManualInput$ = [3, n0, _GMI,
    0,
    [],
    []
];
exports.GetManualOutput$ = [3, n0, _GMO,
    0,
    [_ma],
    [2], 1
];
exports.GetScopeInput$ = [3, n0, _GSI,
    0,
    [],
    []
];
exports.GetScopeOutput$ = [3, n0, _GSO,
    0,
    [_sc, _a],
    [() => exports.Scope$, 2], 2
];
exports.GetStateInput$ = [3, n0, _GSIe,
    0,
    [],
    []
];
exports.GetStateOutput$ = [3, n0, _GSOe,
    0,
    [_n, _u, _so, _con, _pro, _lo, _cor, _uC, _mP, _mE],
    [5, 2, () => Sources, () => NamedCoresList, () => NamedCoresList, 1, 1, 1, 1, 0], 5
];
exports.GoneRun$ = [3, n0, _GR,
    0,
    [_i, _pi, _pS],
    [0, 1, 0], 1
];
exports.HandAnswer$ = [3, n0, _HA,
    0,
    [_at, _k, _p, _how, _w, _as, _lo, _mi, _pF, _pU, _l, _ra, _hP, _ki, _r, _pe, _ret, _ho],
    [5, 0, 0, 0, 0, 0, 1, 1, 5, 5, 2, 2, 2, 64 | 0, 1, 1, 5, 1], 5
];
exports.HandAsk$ = [3, n0, _HAa,
    0,
    [_i, _at, _k, _p, _w, _mi, _lo],
    [0, 5, 0, 0, 0, 1, 1], 6
];
exports.HandReplay$ = [3, n0, _HR,
    0,
    [_as, _ou, _ho, _an, _h, _o, _fro, _un],
    [() => exports.HandAsk$, 0, 1, () => exports.HandAnswer$, 0, 64 | 0, 5, 5], 3
];
exports.HostProcess$ = [3, n0, _HP,
    0,
    [_pi, _ru],
    [1, 0], 1
];
exports.ImportHandAsksInput$ = [3, n0, _IHAI,
    0,
    [_b, _ask, _ans],
    [0, () => HandAsks, () => HandAnswers], 1
];
exports.ImportHandAsksOutput$ = [3, n0, _IHAO,
    0,
    [_aAs, _aK, _aAn, _aKn, _n],
    [1, 1, 1, 1, 5], 5
];
exports.ImportRecordsInput$ = [3, n0, _IRI,
    0,
    [_b, _perm, _rP, _r],
    [0, () => PermitRecords, 2, () => RunRecords], 1
];
exports.ImportRecordsOutput$ = [3, n0, _IRO,
    0,
    [_ma, _pA, _pK, _pR, _rA, _rK, _n],
    [2, 1, 1, 1, 1, 1, 5], 7
];
exports.Lines$ = [3, n0, _L,
    0,
    [_mM, _mAH, _lL, _sS, _sWM, _sC, _sL, _hL, _rMM, _lM, _lLi, _lSL, _lRS, _mR, _pM, _bRS, _pRM],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 16
];
exports.ListAsksInput$ = [3, n0, _LAI,
    0,
    [],
    []
];
exports.ListAsksOutput$ = [3, n0, _LAO,
    0,
    [_ask, _n],
    [() => Asks, 5], 2
];
exports.ListHistoryInput$ = [3, n0, _LHI,
    0,
    [_fro, _un],
    [[5, { [_hQ]: _fro }], [5, { [_hQ]: _un }]], 2
];
exports.ListHistoryOutput$ = [3, n0, _LHO,
    0,
    [_perm, _r, _n],
    [() => PermitRecords, () => RunRecords, 5], 3
];
exports.ListNoticesInput$ = [3, n0, _LNI,
    0,
    [],
    []
];
exports.ListNoticesOutput$ = [3, n0, _LNO,
    0,
    [_no, _n],
    [() => Notices, 5], 2
];
exports.ListPermitsInput$ = [3, n0, _LPI,
    0,
    [],
    []
];
exports.ListPermitsOutput$ = [3, n0, _LPO,
    0,
    [_perm, _n],
    [() => Permits, 5], 2
];
exports.ListRunsInput$ = [3, n0, _LRI,
    0,
    [],
    []
];
exports.ListRunsOutput$ = [3, n0, _LRO,
    0,
    [_r, _n],
    [() => Runs, 5], 2
];
exports.NamedCores$ = [3, n0, _NC,
    0,
    [_na, _cor],
    [0, 1], 2
];
exports.Notice$ = [3, n0, _N,
    0,
    [_i, _kin, _at, _k, _ru, _per, _as],
    [1, 0, 5, 0, () => exports.Run$, () => exports.Permit$, () => exports.Ask$], 3
];
exports.Permit$ = [3, n0, _P,
    0,
    [_i, _k, _p, _w, _fro, _un, _l, _pai, _ra, _hP, _ki, _r, _pe, _hU],
    [1, 0, 0, 0, 5, 5, 2, 2, 2, 2, 64 | 0, 1, 1, 5], 11
];
exports.PermitRecord$ = [3, n0, _PR,
    0,
    [_k, _p, _w, _fro, _un, _l, _ra, _hP, _ki, _r, _pe, _rem, _rH],
    [0, 0, 0, 5, 5, 2, 2, 2, 64 | 0, 1, 1, 5, 0], 5
];
exports.PlacePermitInput$ = [3, n0, _PPI,
    0,
    [_k, _p, _w, _mi, _li, _b, _star, _l, _pai, _ra, _hP, _ki, _r, _pe, _lo, _aI],
    [0, 0, 0, 1, () => exports.Lines$, 0, 5, 2, 2, 2, 2, 64 | 0, 1, 1, 1, 0], 6
];
exports.PlacePermitOutput$ = [3, n0, _PPO,
    0,
    [_ou, _ho, _n, _per, _f],
    [0, () => Permits, 5, () => exports.Permit$, 5], 3
];
exports.PutLinesInput$ = [3, n0, _PLI,
    0,
    [_li, _b],
    [() => exports.Lines$, 0], 2
];
exports.PutLinesOutput$ = [3, n0, _PLO,
    0,
    [_li],
    [() => exports.Lines$], 1
];
exports.PutScopeInput$ = [3, n0, _PSI,
    0,
    [_sc, _b],
    [() => exports.Scope$, 0], 2
];
exports.PutScopeOutput$ = [3, n0, _PSO,
    0,
    [_sc],
    [() => exports.Scope$], 1
];
exports.Refusal$ = [3, n0, _R,
    0,
    [_cod, _rea, _wa, _oK, _prob, _cl, _sW, _to, _lim, _bR, _bP, _wi, _ne, _iP, _pa, _un, _sho, _sC],
    [0, 0, 2, () => exports.Permit$, 0, () => exports.Run$, 2, 1, 1, () => Runs, 64 | 1, 1, 5, 2, () => exports.Permit$, 5, 64 | 0, 1], 3
];
exports.RemovePermitInput$ = [3, n0, _RPI,
    0,
    [_k, _fro, _how, _b],
    [0, 5, 0, 0], 4
];
exports.RemovePermitOutput$ = [3, n0, _RPO,
    0,
    [_rem, _ot, _per],
    [2, () => Permits, () => exports.Permit$], 2
];
exports.ReplayHandAsksInput$ = [3, n0, _RHAI,
    0,
    [_fro, _un, _li],
    [5, 5, () => exports.Lines$], 3
];
exports.ReplayHandAsksOutput$ = [3, n0, _RHAO,
    0,
    [_it, _sc, _n],
    [() => HandReplays, () => exports.Scope$, 5], 3
];
exports.ReportGoneInput$ = [3, n0, _RGI,
    0,
    [_g, _b],
    [() => GoneRuns, 0], 2
];
exports.ReportGoneOutput$ = [3, n0, _RGO,
    0,
    [_en, _cle, _n],
    [64 | 0, 64 | 0, 5], 3
];
exports.Run$ = [3, n0, _Ru,
    0,
    [_i, _k, _p, _kin, _mo, _at, _l, _sha, _wo, _rW, _d, _sh, _pr, _co, _lo, _id, _stu, _ro, _per, _pF, _cap, _lMo, _re, _t, _pi, _pS, _be, _unk, _en, _eH, _sec, _sta, _si, _stop, _bu],
    [0, 0, 0, 0, 0, 5, 2, 2, 0, 0, 0, 0, 0, 0, 1, 2, 2, 0, 1, 5, 1, 1, 0, 0, 1, 0, 5, 5, 5, 0, 1, 1, 0, 0, 1], 17
];
exports.RunRecord$ = [3, n0, _RR,
    0,
    [_i, _k, _p, _kin, _mo, _at, _wo, _d, _sh, _co, _ro, _pF, _l, _rW, _re, _pr, _t, _lo, _pi, _pS, _id, _be, _en, _eH, _sec, _sta, _si, _stop, _stu, _bu],
    [0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 5, 2, 0, 0, 0, 0, 1, 1, 0, 2, 5, 5, 0, 1, 1, 0, 0, 2, 1], 10
];
exports.Scope$ = [3, n0, _S,
    0,
    [_ki, _mM, _mR, _mPa, _lB, _pSo, _kWM],
    [64 | 0, 1, 1, 1, 1, 1, 1], 7
];
exports.SetAutoInput$ = [3, n0, _SAI,
    0,
    [_on, _b],
    [2, 0], 2
];
exports.SetAutoOutput$ = [3, n0, _SAO,
    0,
    [_a],
    [2], 1
];
exports.SetManualInput$ = [3, n0, _SMI,
    0,
    [_on, _b],
    [2, 0], 2
];
exports.SetManualOutput$ = [3, n0, _SMO,
    0,
    [_ma, _was],
    [2, 2], 2
];
exports.Source$ = [3, n0, _So,
    0,
    [_na, _sta, _sec],
    [0, 0, 1], 2
];
exports.TakeNoticeInput$ = [3, n0, _TNI,
    0,
    [_i, _b],
    [[1, 1], 0], 2
];
exports.TakeNoticeOutput$ = [3, n0, _TNO,
    0,
    [_ta],
    [2], 1
];
exports.WithdrawAskInput$ = [3, n0, _WAI,
    0,
    [_i, _b],
    [[0, 1], 0], 2
];
exports.WithdrawAskOutput$ = [3, n0, _WAO,
    0,
    [_wit, _as],
    [2, () => exports.Ask$], 1
];
exports.ValidationExceptionField$ = [3, n1, _VEF,
    0,
    [_path, _m],
    [0, 0], 2
];
var Asks = [1, n0, _As,
    0, () => exports.Ask$
];
var GoneRuns = [1, n0, _GRo,
    0, () => exports.GoneRun$
];
var HandAnswers = [1, n0, _HAan,
    0, () => exports.HandAnswer$
];
var HandAsks = [1, n0, _HAand,
    0, () => exports.HandAsk$
];
var HandReplays = [1, n0, _HRa,
    0, () => exports.HandReplay$
];
var HostProcesses = [1, n0, _HPo,
    0, () => exports.HostProcess$
];
var Kinds = 64 | 0;
var NamedCoresList = [1, n0, _NCL,
    0, () => exports.NamedCores$
];
var Notices = [1, n0, _No,
    0, () => exports.Notice$
];
var OutsideReasons = 64 | 0;
var PermitRecords = [1, n0, _PRe,
    0, () => exports.PermitRecord$
];
var Permits = [1, n0, _Pe,
    0, () => exports.Permit$
];
var Pids = 64 | 1;
var RunIds = 64 | 0;
var RunRecords = [1, n0, _RRu,
    0, () => exports.RunRecord$
];
var Runs = [1, n0, _Run,
    0, () => exports.Run$
];
var ShortWhys = 64 | 0;
var Sources = [1, n0, _Sou,
    0, () => exports.Source$
];
var ValidationExceptionFieldList = [1, n1, _VEFL,
    0, () => exports.ValidationExceptionField$
];
exports.AskPermit$ = [9, n0, _AP,
    { [_ht]: ["POST", "/asks", 200] }, () => exports.AskPermitInput$, () => exports.AskPermitOutput$
];
exports.BeatRun$ = [9, n0, _BR,
    { [_ht]: ["POST", "/runs/{id}/beat", 200] }, () => exports.BeatRunInput$, () => exports.BeatRunOutput$
];
exports.BeginRun$ = [9, n0, _BRe,
    { [_ht]: ["POST", "/runs", 200] }, () => exports.BeginRunInput$, () => exports.BeginRunOutput$
];
exports.BeginShot$ = [9, n0, _BS,
    { [_ht]: ["POST", "/shots", 200] }, () => exports.BeginShotInput$, () => exports.BeginShotOutput$
];
exports.EndRun$ = [9, n0, _ER,
    { [_ht]: ["POST", "/runs/{id}/end", 200] }, () => exports.EndRunInput$, () => exports.EndRunOutput$
];
exports.ExportRecords$ = [9, n0, _ERx,
    { [_ht]: ["GET", "/records", 200] }, () => exports.ExportRecordsInput$, () => exports.ExportRecordsOutput$
];
exports.GetHealth$ = [9, n0, _GH,
    { [_ht]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetLines$ = [9, n0, _GL,
    { [_ht]: ["GET", "/lines", 200] }, () => exports.GetLinesInput$, () => exports.GetLinesOutput$
];
exports.GetManual$ = [9, n0, _GM,
    { [_ht]: ["GET", "/manual", 200] }, () => exports.GetManualInput$, () => exports.GetManualOutput$
];
exports.GetScope$ = [9, n0, _GS,
    { [_ht]: ["GET", "/scope", 200] }, () => exports.GetScopeInput$, () => exports.GetScopeOutput$
];
exports.GetState$ = [9, n0, _GSe,
    { [_ht]: ["GET", "/state", 200] }, () => exports.GetStateInput$, () => exports.GetStateOutput$
];
exports.ImportHandAsks$ = [9, n0, _IHA,
    { [_ht]: ["POST", "/records/asks", 200] }, () => exports.ImportHandAsksInput$, () => exports.ImportHandAsksOutput$
];
exports.ImportRecords$ = [9, n0, _IR,
    { [_ht]: ["POST", "/records", 200] }, () => exports.ImportRecordsInput$, () => exports.ImportRecordsOutput$
];
exports.ListAsks$ = [9, n0, _LA,
    { [_ht]: ["GET", "/asks", 200] }, () => exports.ListAsksInput$, () => exports.ListAsksOutput$
];
exports.ListHistory$ = [9, n0, _LH,
    { [_ht]: ["GET", "/records/history", 200] }, () => exports.ListHistoryInput$, () => exports.ListHistoryOutput$
];
exports.ListNotices$ = [9, n0, _LN,
    { [_ht]: ["GET", "/notices", 200] }, () => exports.ListNoticesInput$, () => exports.ListNoticesOutput$
];
exports.ListPermits$ = [9, n0, _LP,
    { [_ht]: ["GET", "/permits", 200] }, () => exports.ListPermitsInput$, () => exports.ListPermitsOutput$
];
exports.ListRuns$ = [9, n0, _LR,
    { [_ht]: ["GET", "/runs", 200] }, () => exports.ListRunsInput$, () => exports.ListRunsOutput$
];
exports.PlacePermit$ = [9, n0, _PP,
    { [_ht]: ["POST", "/permits", 200] }, () => exports.PlacePermitInput$, () => exports.PlacePermitOutput$
];
exports.PutLines$ = [9, n0, _PL,
    { [_ht]: ["PUT", "/lines", 200] }, () => exports.PutLinesInput$, () => exports.PutLinesOutput$
];
exports.PutScope$ = [9, n0, _PS,
    { [_ht]: ["PUT", "/scope", 200] }, () => exports.PutScopeInput$, () => exports.PutScopeOutput$
];
exports.RemovePermit$ = [9, n0, _RP,
    { [_ht]: ["POST", "/permits/remove", 200] }, () => exports.RemovePermitInput$, () => exports.RemovePermitOutput$
];
exports.ReplayHandAsks$ = [9, n0, _RHA,
    { [_ht]: ["POST", "/records/asks/replay", 200] }, () => exports.ReplayHandAsksInput$, () => exports.ReplayHandAsksOutput$
];
exports.ReportGone$ = [9, n0, _RG,
    { [_ht]: ["POST", "/runs/gone", 200] }, () => exports.ReportGoneInput$, () => exports.ReportGoneOutput$
];
exports.SetAuto$ = [9, n0, _SA,
    { [_ht]: ["PUT", "/auto", 200] }, () => exports.SetAutoInput$, () => exports.SetAutoOutput$
];
exports.SetManual$ = [9, n0, _SM,
    { [_ht]: ["PUT", "/manual", 200] }, () => exports.SetManualInput$, () => exports.SetManualOutput$
];
exports.TakeNotice$ = [9, n0, _TN,
    { [_ht]: ["POST", "/notices/{id}/take", 200] }, () => exports.TakeNoticeInput$, () => exports.TakeNoticeOutput$
];
exports.WithdrawAsk$ = [9, n0, _WA,
    { [_ht]: ["POST", "/asks/{id}/withdraw", 200] }, () => exports.WithdrawAskInput$, () => exports.WithdrawAskOutput$
];
