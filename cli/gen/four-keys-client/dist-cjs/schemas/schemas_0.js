"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PutSyncRunInput$ = exports.PutRepoOutput$ = exports.PutRepoInput$ = exports.PutReleasesOutput$ = exports.PutReleasesInput$ = exports.PutImageVersionsOutput$ = exports.PutImageVersionsInput$ = exports.PutDeploymentOutput$ = exports.PutDeploymentInput$ = exports.PutDeploymentCommitsOutput$ = exports.PutDeploymentCommitsInput$ = exports.PutChangesOutput$ = exports.PutChangesInput$ = exports.OpenIncidentOutput$ = exports.OpenIncidentInput$ = exports.Numbers$ = exports.ListReposOutput$ = exports.ListIncidentsOutput$ = exports.ListIncidentsInput$ = exports.ListGapsOutput$ = exports.ListGapsInput$ = exports.ListDeploymentsOutput$ = exports.ListDeploymentsInput$ = exports.ListChangesOutput$ = exports.ListChangesInput$ = exports.Levels$ = exports.Incident$ = exports.ImageVersion$ = exports.GetSyncStateOutput$ = exports.GetSyncStateInput$ = exports.GetMetricsOutput$ = exports.GetMetricsInput$ = exports.GetHealthOutput$ = exports.GetHealthInput$ = exports.Gap$ = exports.DismissGapOutput$ = exports.DismissGapInput$ = exports.Deployment$ = exports.CloseIncidentOutput$ = exports.CloseIncidentInput$ = exports.ChangeLead$ = exports.Change$ = exports.errorTypeRegistries = exports.Unavailable$ = exports.PayloadTooLarge$ = exports.NotFound$ = exports.InternalError$ = exports.Forbidden$ = exports.Conflict$ = exports.FourKeysServiceException$ = void 0;
exports.VoidIncident$ = exports.VoidDeployment$ = exports.PutSyncRun$ = exports.PutRepo$ = exports.PutReleases$ = exports.PutImageVersions$ = exports.PutDeploymentCommits$ = exports.PutDeployment$ = exports.PutChanges$ = exports.OpenIncident$ = exports.ListRepos$ = exports.ListIncidents$ = exports.ListGaps$ = exports.ListDeployments$ = exports.ListChanges$ = exports.GetSyncState$ = exports.GetMetrics$ = exports.GetHealth$ = exports.DismissGap$ = exports.CloseIncident$ = exports.WeekNumbers$ = exports.VoidIncidentOutput$ = exports.VoidIncidentInput$ = exports.VoidDeploymentOutput$ = exports.VoidDeploymentInput$ = exports.SyncRun$ = exports.RepoNumbers$ = exports.Repo$ = exports.Release$ = exports.PutSyncRunOutput$ = void 0;
const _C = "Conflict";
const _CI = "CloseIncident";
const _CII = "CloseIncidentInput";
const _CIO = "CloseIncidentOutput";
const _CL = "ChangeLead";
const _CLL = "ChangeLeadList";
const _CLh = "ChangeList";
const _Ch = "Change";
const _D = "Deployment";
const _DG = "DismissGap";
const _DGI = "DismissGapInput";
const _DGO = "DismissGapOutput";
const _DL = "DeploymentList";
const _F = "Forbidden";
const _G = "Gap";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GL = "GapList";
const _GM = "GetMetrics";
const _GMI = "GetMetricsInput";
const _GMO = "GetMetricsOutput";
const _GSS = "GetSyncState";
const _GSSI = "GetSyncStateInput";
const _GSSO = "GetSyncStateOutput";
const _I = "Incident";
const _IE = "InternalError";
const _IL = "IncidentList";
const _IV = "ImageVersion";
const _IVL = "ImageVersionList";
const _L = "Levels";
const _LC = "ListChanges";
const _LCI = "ListChangesInput";
const _LCO = "ListChangesOutput";
const _LD = "ListDeployments";
const _LDI = "ListDeploymentsInput";
const _LDO = "ListDeploymentsOutput";
const _LG = "ListGaps";
const _LGI = "ListGapsInput";
const _LGO = "ListGapsOutput";
const _LI = "ListIncidents";
const _LII = "ListIncidentsInput";
const _LIO = "ListIncidentsOutput";
const _LR = "ListRepos";
const _LRO = "ListReposOutput";
const _N = "Numbers";
const _NF = "NotFound";
const _OI = "OpenIncident";
const _OII = "OpenIncidentInput";
const _OIO = "OpenIncidentOutput";
const _PC = "PutChanges";
const _PCI = "PutChangesInput";
const _PCO = "PutChangesOutput";
const _PD = "PutDeployment";
const _PDC = "PutDeploymentCommits";
const _PDCI = "PutDeploymentCommitsInput";
const _PDCO = "PutDeploymentCommitsOutput";
const _PDI = "PutDeploymentInput";
const _PDO = "PutDeploymentOutput";
const _PIV = "PutImageVersions";
const _PIVI = "PutImageVersionsInput";
const _PIVO = "PutImageVersionsOutput";
const _PR = "PutReleases";
const _PRI = "PutReleasesInput";
const _PRIu = "PutRepoInput";
const _PRO = "PutReleasesOutput";
const _PROu = "PutRepoOutput";
const _PRu = "PutRepo";
const _PSR = "PutSyncRun";
const _PSRI = "PutSyncRunInput";
const _PSRO = "PutSyncRunOutput";
const _PTL = "PayloadTooLarge";
const _R = "Release";
const _RL = "ReleaseList";
const _RLe = "RepoList";
const _RN = "RepoNumbers";
const _RNL = "RepoNumbersList";
const _Re = "Repo";
const _SR = "SyncRun";
const _SRL = "SyncRunList";
const _U = "Unavailable";
const _VD = "VoidDeployment";
const _VDI = "VoidDeploymentInput";
const _VDO = "VoidDeploymentOutput";
const _VI = "VoidIncident";
const _VII = "VoidIncidentInput";
const _VIO = "VoidIncidentOutput";
const _WN = "WeekNumbers";
const _WNL = "WeekNumbersList";
const _a = "author";
const _ad = "added";
const _at = "at";
const _c = "client";
const _cA = "createdAt";
const _cAl = "closedAt";
const _cB = "causedBy";
const _cFR = "changeFailureRate";
const _cH = "codingHours";
const _cMH = "codingMedianHours";
const _cT = "clientToken";
const _ch = "changes";
const _co = "conflicts";
const _cr = "created";
const _cu = "cursor";
const _d = "digest";
const _dA = "deployedAt";
const _dF = "deploymentFrequency";
const _dFe = "deployFrom";
const _dH = "deployHours";
const _dI = "deploymentId";
const _dMH = "deployMedianHours";
const _de = "deployments";
const _dep = "deployment";
const _e = "error";
const _eA = "endedAt";
const _f = "from";
const _fA = "finishedAt";
const _fCA = "firstCommitAt";
const _fD = "failedDeployments";
const _fRA = "firstReviewAt";
const _fV = "fixedVersion";
const _g = "gaps";
const _h = "http";
const _hE = "httpError";
const _hQ = "httpQuery";
const _hR = "headRef";
const _i = "incident";
const _iA = "imageAliases";
const _iB = "isBot";
const _iFD = "inferredFailedDeployments";
const _iK = "issueKey";
const _iR = "imageRef";
const _id = "id";
const _im = "image";
const _in = "incidents";
const _k = "kind";
const _kn = "known";
const _l = "levels";
const _lT = "leadTime";
const _lTH = "leadTimeHours";
const _lTMH = "leadTimeMedianHours";
const _m = "message";
const _mA = "mergedAt";
const _mR = "maxResults";
const _mS = "mergeSha";
const _mo = "monday";
const _n = "number";
const _nT = "nextToken";
const _na = "name";
const _no = "now";
const _nu = "numbers";
const _o = "owner";
const _op = "open";
const _pA = "publishedAt";
const _pH = "pickupHours";
const _pMH = "pickupMedianHours";
const _pV = "previousVersion";
const _r = "repo";
const _rA = "receivedAt";
const _rH = "reviewHours";
const _rMH = "reviewMedianHours";
const _rMHe = "recoveryMedianHours";
const _rO = "recordedOnly";
const _rS = "recordingSince";
const _rT = "recoveryTime";
const _re = "reason";
const _rec = "recoveries";
const _rel = "releases";
const _rep = "repos";
const _ru = "runs";
const _s = "smithy.ts.sdk.synthetic.dev.fourkeys";
const _sA = "startedAt";
const _se = "server";
const _sh = "sha";
const _sha = "shas";
const _so = "source";
const _st = "status";
const _su = "summary";
const _t = "title";
const _ta = "tag";
const _to = "to";
const _tot = "total";
const _uA = "updatedAt";
const _v = "version";
const _ve = "versions";
const _w = "what";
const _wI = "withInferred";
const _we = "weeks";
const _wee = "week";
const n0 = "dev.fourkeys";
// smithy-typescript generated code
const schema_1 = require("@smithy/core/schema");
const errors_1 = require("../models/errors");
const FourKeysServiceException_1 = require("../models/FourKeysServiceException");
/* eslint no-var: 0 */
const _s_registry = new schema_1.TypeRegistry(_s);
exports.FourKeysServiceException$ = [-3, _s, "FourKeysServiceException", 0, [], []];
_s_registry.registerError(exports.FourKeysServiceException$, FourKeysServiceException_1.FourKeysServiceException);
const n0_registry = new schema_1.TypeRegistry(n0);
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
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
exports.errorTypeRegistries = [
    _s_registry,
    n0_registry,
];
exports.Change$ = [3, n0, _Ch,
    0,
    [_n, _t, _a, _iB, _hR, _cA, _mA, _mS, _fCA, _fRA],
    [1, 0, 0, 2, 0, 5, 5, 0, 5, 5], 8
];
exports.ChangeLead$ = [3, n0, _CL,
    0,
    [_r, _n, _t, _a, _iB, _cA, _mA, _mS, _iK, _fCA, _dI, _dA, _lTH, _cH, _pH, _rH, _dH],
    [0, 1, 0, 0, 2, 5, 5, 0, 0, 5, 0, 5, 1, 1, 1, 1, 1], 8
];
exports.CloseIncidentInput$ = [3, n0, _CII,
    0,
    [_n, _cAl, _v],
    [[1, 1], 5, 0], 1
];
exports.CloseIncidentOutput$ = [3, n0, _CIO,
    0,
    [_i],
    [() => exports.Incident$], 1
];
exports.Deployment$ = [3, n0, _D,
    0,
    [_id, _r, _sA, _so, _rA, _v, _iR, _d, _sh],
    [0, 0, 5, 0, 5, 0, 0, 0, 0], 5
];
exports.DismissGapInput$ = [3, n0, _DGI,
    0,
    [_o, _na, _v, _re],
    [[0, 1], [0, 1], 0, 0], 4
];
exports.DismissGapOutput$ = [3, n0, _DGO,
    0,
    [],
    []
];
exports.Gap$ = [3, n0, _G,
    0,
    [_r, _k, _at, _dI, _w, _i, _pV],
    [0, 0, 5, 0, 0, 1, 0], 3
];
exports.GetHealthInput$ = [3, n0, _GHI,
    0,
    [],
    []
];
exports.GetHealthOutput$ = [3, n0, _GHO,
    0,
    [_st, _v, _no],
    [0, 0, 5], 3
];
exports.GetMetricsInput$ = [3, n0, _GMI,
    0,
    [_r, _rO, _wI, _f, _to],
    [[0, { [_hQ]: _r }], [2, { [_hQ]: _rO }], [2, { [_hQ]: _wI }], [5, { [_hQ]: _f }], [5, { [_hQ]: _to }]]
];
exports.GetMetricsOutput$ = [3, n0, _GMO,
    0,
    [_f, _to, _rep],
    [5, 5, () => RepoNumbersList], 3
];
exports.GetSyncStateInput$ = [3, n0, _GSSI,
    0,
    [_o, _na],
    [[0, 1], [0, 1]], 2
];
exports.GetSyncStateOutput$ = [3, n0, _GSSO,
    0,
    [_ru],
    [() => SyncRunList], 1
];
exports.ImageVersion$ = [3, n0, _IV,
    0,
    [_d, _v],
    [0, 0], 2
];
exports.Incident$ = [3, n0, _I,
    0,
    [_n, _r, _t, _sA, _v, _cB, _cAl, _fV, _eA],
    [1, 0, 0, 5, 0, () => exports.Deployment$, 5, 0, 5], 4
];
exports.Levels$ = [3, n0, _L,
    0,
    [_dF, _lT, _cFR, _rT],
    [0, 0, 0, 0]
];
exports.ListChangesInput$ = [3, n0, _LCI,
    0,
    [_r, _f, _to],
    [[0, { [_hQ]: _r }], [5, { [_hQ]: _f }], [5, { [_hQ]: _to }]]
];
exports.ListChangesOutput$ = [3, n0, _LCO,
    0,
    [_ch],
    [() => ChangeLeadList], 1
];
exports.ListDeploymentsInput$ = [3, n0, _LDI,
    0,
    [_r, _f, _to, _mR, _nT],
    [[0, { [_hQ]: _r }], [5, { [_hQ]: _f }], [5, { [_hQ]: _to }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }]]
];
exports.ListDeploymentsOutput$ = [3, n0, _LDO,
    0,
    [_de, _nT],
    [() => DeploymentList, 0], 1
];
exports.ListGapsInput$ = [3, n0, _LGI,
    0,
    [_r],
    [[0, { [_hQ]: _r }]]
];
exports.ListGapsOutput$ = [3, n0, _LGO,
    0,
    [_g],
    [() => GapList], 1
];
exports.ListIncidentsInput$ = [3, n0, _LII,
    0,
    [_r, _op],
    [[0, { [_hQ]: _r }], [2, { [_hQ]: _op }]]
];
exports.ListIncidentsOutput$ = [3, n0, _LIO,
    0,
    [_in],
    [() => IncidentList], 1
];
exports.ListReposOutput$ = [3, n0, _LRO,
    0,
    [_rep],
    [() => RepoList], 1
];
exports.Numbers$ = [3, n0, _N,
    0,
    [_de, _fD, _iFD, _ch, _rec, _lTMH, _cMH, _pMH, _rMH, _dMH, _cFR, _rMHe],
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1], 5
];
exports.OpenIncidentInput$ = [3, n0, _OII,
    0,
    [_r, _t, _sA, _v, _cT],
    [0, 0, 5, 0, [0, 4]], 2
];
exports.OpenIncidentOutput$ = [3, n0, _OIO,
    0,
    [_i],
    [() => exports.Incident$], 1
];
exports.PutChangesInput$ = [3, n0, _PCI,
    0,
    [_o, _na, _ch],
    [[0, 1], [0, 1], () => ChangeList], 3
];
exports.PutChangesOutput$ = [3, n0, _PCO,
    0,
    [_ad, _kn],
    [1, 1], 2
];
exports.PutDeploymentCommitsInput$ = [3, n0, _PDCI,
    0,
    [_id, _sha],
    [[0, 1], 64 | 0], 2
];
exports.PutDeploymentCommitsOutput$ = [3, n0, _PDCO,
    0,
    [_ad, _kn],
    [1, 1], 2
];
exports.PutDeploymentInput$ = [3, n0, _PDI,
    0,
    [_id, _sA, _so, _r, _v, _iR, _d, _sh],
    [[0, 1], 5, 0, 0, 0, 0, 0, 0], 3
];
exports.PutDeploymentOutput$ = [3, n0, _PDO,
    0,
    [_dep, _cr],
    [() => exports.Deployment$, 2], 2
];
exports.PutImageVersionsInput$ = [3, n0, _PIVI,
    0,
    [_o, _na, _ve],
    [[0, 1], [0, 1], () => ImageVersionList], 3
];
exports.PutImageVersionsOutput$ = [3, n0, _PIVO,
    0,
    [_ad, _kn, _co],
    [1, 1, 1], 3
];
exports.PutReleasesInput$ = [3, n0, _PRI,
    0,
    [_o, _na, _rel],
    [[0, 1], [0, 1], () => ReleaseList], 3
];
exports.PutReleasesOutput$ = [3, n0, _PRO,
    0,
    [_ad, _kn],
    [1, 1], 2
];
exports.PutRepoInput$ = [3, n0, _PRIu,
    0,
    [_o, _na, _dFe, _im, _iA, _rS],
    [[0, 1], [0, 1], 0, 0, 64 | 0, 5], 3
];
exports.PutRepoOutput$ = [3, n0, _PROu,
    0,
    [_r],
    [() => exports.Repo$], 1
];
exports.PutSyncRunInput$ = [3, n0, _PSRI,
    0,
    [_o, _na, _k, _sA, _fA, _su, _cu],
    [[0, 1], [0, 1], 0, 5, 5, 0, 0], 6
];
exports.PutSyncRunOutput$ = [3, n0, _PSRO,
    0,
    [],
    []
];
exports.Release$ = [3, n0, _R,
    0,
    [_ta, _sh, _pA],
    [0, 0, 5], 3
];
exports.Repo$ = [3, n0, _Re,
    0,
    [_na, _dFe, _uA, _im, _iA, _rS],
    [0, 0, 5, 0, 64 | 0, 5], 3
];
exports.RepoNumbers$ = [3, n0, _RN,
    0,
    [_r, _dFe, _we, _tot, _l],
    [0, 0, () => WeekNumbersList, () => exports.Numbers$, () => exports.Levels$], 5
];
exports.SyncRun$ = [3, n0, _SR,
    0,
    [_k, _sA, _fA, _su, _cu],
    [0, 5, 5, 0, 0], 4
];
exports.VoidDeploymentInput$ = [3, n0, _VDI,
    0,
    [_id, _re],
    [[0, 1], 0], 2
];
exports.VoidDeploymentOutput$ = [3, n0, _VDO,
    0,
    [],
    []
];
exports.VoidIncidentInput$ = [3, n0, _VII,
    0,
    [_n, _re],
    [[1, 1], 0], 2
];
exports.VoidIncidentOutput$ = [3, n0, _VIO,
    0,
    [],
    []
];
exports.WeekNumbers$ = [3, n0, _WN,
    0,
    [_wee, _mo, _nu],
    [0, 0, () => exports.Numbers$], 3
];
var __Unit = "unit";
var ChangeLeadList = [1, n0, _CLL,
    0, () => exports.ChangeLead$
];
var ChangeList = [1, n0, _CLh,
    0, () => exports.Change$
];
var DeploymentList = [1, n0, _DL,
    0, () => exports.Deployment$
];
var GapList = [1, n0, _GL,
    0, () => exports.Gap$
];
var ImageAliases = 64 | 0;
var ImageVersionList = [1, n0, _IVL,
    0, () => exports.ImageVersion$
];
var IncidentList = [1, n0, _IL,
    0, () => exports.Incident$
];
var ReleaseList = [1, n0, _RL,
    0, () => exports.Release$
];
var RepoList = [1, n0, _RLe,
    0, () => exports.Repo$
];
var RepoNumbersList = [1, n0, _RNL,
    0, () => exports.RepoNumbers$
];
var ShaList = 64 | 0;
var SyncRunList = [1, n0, _SRL,
    0, () => exports.SyncRun$
];
var WeekNumbersList = [1, n0, _WNL,
    0, () => exports.WeekNumbers$
];
exports.CloseIncident$ = [9, n0, _CI,
    { [_h]: ["POST", "/api/incidents/{number}/close", 200] }, () => exports.CloseIncidentInput$, () => exports.CloseIncidentOutput$
];
exports.DismissGap$ = [9, n0, _DG,
    { [_h]: ["POST", "/api/repos/{owner}/{name}/dismissed-versions", 200] }, () => exports.DismissGapInput$, () => exports.DismissGapOutput$
];
exports.GetHealth$ = [9, n0, _GH,
    { [_h]: ["GET", "/healthz", 200] }, () => exports.GetHealthInput$, () => exports.GetHealthOutput$
];
exports.GetMetrics$ = [9, n0, _GM,
    { [_h]: ["GET", "/api/metrics", 200] }, () => exports.GetMetricsInput$, () => exports.GetMetricsOutput$
];
exports.GetSyncState$ = [9, n0, _GSS,
    { [_h]: ["GET", "/api/repos/{owner}/{name}/sync-state", 200] }, () => exports.GetSyncStateInput$, () => exports.GetSyncStateOutput$
];
exports.ListChanges$ = [9, n0, _LC,
    { [_h]: ["GET", "/api/changes", 200] }, () => exports.ListChangesInput$, () => exports.ListChangesOutput$
];
exports.ListDeployments$ = [9, n0, _LD,
    { [_h]: ["GET", "/api/deployments", 200] }, () => exports.ListDeploymentsInput$, () => exports.ListDeploymentsOutput$
];
exports.ListGaps$ = [9, n0, _LG,
    { [_h]: ["GET", "/api/gaps", 200] }, () => exports.ListGapsInput$, () => exports.ListGapsOutput$
];
exports.ListIncidents$ = [9, n0, _LI,
    { [_h]: ["GET", "/api/incidents", 200] }, () => exports.ListIncidentsInput$, () => exports.ListIncidentsOutput$
];
exports.ListRepos$ = [9, n0, _LR,
    { [_h]: ["GET", "/api/repos", 200] }, () => __Unit, () => exports.ListReposOutput$
];
exports.OpenIncident$ = [9, n0, _OI,
    { [_h]: ["POST", "/api/incidents", 201] }, () => exports.OpenIncidentInput$, () => exports.OpenIncidentOutput$
];
exports.PutChanges$ = [9, n0, _PC,
    { [_h]: ["POST", "/api/repos/{owner}/{name}/changes", 200] }, () => exports.PutChangesInput$, () => exports.PutChangesOutput$
];
exports.PutDeployment$ = [9, n0, _PD,
    { [_h]: ["PUT", "/api/deployments/{id}", 200] }, () => exports.PutDeploymentInput$, () => exports.PutDeploymentOutput$
];
exports.PutDeploymentCommits$ = [9, n0, _PDC,
    { [_h]: ["POST", "/api/deployments/{id}/commits", 200] }, () => exports.PutDeploymentCommitsInput$, () => exports.PutDeploymentCommitsOutput$
];
exports.PutImageVersions$ = [9, n0, _PIV,
    { [_h]: ["POST", "/api/repos/{owner}/{name}/image-versions", 200] }, () => exports.PutImageVersionsInput$, () => exports.PutImageVersionsOutput$
];
exports.PutReleases$ = [9, n0, _PR,
    { [_h]: ["POST", "/api/repos/{owner}/{name}/releases", 200] }, () => exports.PutReleasesInput$, () => exports.PutReleasesOutput$
];
exports.PutRepo$ = [9, n0, _PRu,
    { [_h]: ["PUT", "/api/repos/{owner}/{name}", 200] }, () => exports.PutRepoInput$, () => exports.PutRepoOutput$
];
exports.PutSyncRun$ = [9, n0, _PSR,
    { [_h]: ["POST", "/api/repos/{owner}/{name}/sync-runs", 200] }, () => exports.PutSyncRunInput$, () => exports.PutSyncRunOutput$
];
exports.VoidDeployment$ = [9, n0, _VD,
    { [_h]: ["POST", "/api/deployments/{id}/void", 200] }, () => exports.VoidDeploymentInput$, () => exports.VoidDeploymentOutput$
];
exports.VoidIncident$ = [9, n0, _VI,
    { [_h]: ["POST", "/api/incidents/{number}/void", 200] }, () => exports.VoidIncidentInput$, () => exports.VoidIncidentOutput$
];
