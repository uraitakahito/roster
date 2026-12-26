const _ARM = "AddReviewMarks";
const _ARMI = "AddReviewMarksInput";
const _ARMO = "AddReviewMarksOutput";
const _C = "Conflict";
const _CF = "CreateFile";
const _CFI = "CreateFileInput";
const _CFO = "CreateFileOutput";
const _CP = "CreatePage";
const _CPI = "CreatePageInput";
const _CPO = "CreatePageOutput";
const _CT = "Content-Type";
const _DF = "DeleteFiles";
const _DFI = "DeleteFilesInput";
const _DFO = "DeleteFilesOutput";
const _DP = "DeletePages";
const _DPI = "DeletePagesInput";
const _DPO = "DeletePagesOutput";
const _F = "Forbidden";
const _FC = "FacetCount";
const _FCa = "FacetCounts";
const _FT = "FileType";
const _FTi = "FileTypes";
const _Fi = "File";
const _Fil = "Files";
const _GFR = "GetFileRules";
const _GFRI = "GetFileRulesInput";
const _GFRO = "GetFileRulesOutput";
const _GH = "GetHealth";
const _GHI = "GetHealthInput";
const _GHO = "GetHealthOutput";
const _GPF = "GetPageFacets";
const _GPFI = "GetPageFacetsInput";
const _GPFO = "GetPageFacetsOutput";
const _GSS = "GetShrinkStatus";
const _GSSI = "GetShrinkStatusInput";
const _GSSO = "GetShrinkStatusOutput";
const _H = "Html";
const _IE = "InternalError";
const _L = "Location";
const _LF = "ListFiles";
const _LFI = "ListFilesInput";
const _LFO = "ListFilesOutput";
const _LP = "ListPages";
const _LPI = "ListPagesInput";
const _LPO = "ListPagesOutput";
const _LR = "ListReviews";
const _LRI = "ListReviewsInput";
const _LRO = "ListReviewsOutput";
const _NF = "NotFound";
const _P = "Page";
const _PTL = "PayloadTooLarge";
const _Pa = "Pages";
const _RO = "ReviewOf";
const _ROe = "ReviewsOf";
const _S = "Sender";
const _SR = "ShrinkRun";
const _SRS = "SetReplyState";
const _SRSI = "SetReplyStateInput";
const _SRSO = "SetReplyStateOutput";
const _SS = "SessionSummary";
const _U = "Unavailable";
const _UMT = "UnsupportedMediaType";
const _VE = "ValidationException";
const _VEF = "ValidationExceptionField";
const _VEFL = "ValidationExceptionFieldList";
const _a = "answered";
const _aA = "askedAt";
const _aAn = "answeredAt";
const _aD = "ageDays";
const _aI = "actorIssuer";
const _aR = "actorRef";
const _ac = "actor";
const _b = "body";
const _c = "client";
const _cA = "createdAt";
const _cT = "contentType";
const _co = "count";
const _e = "error";
const _en = "enabled";
const _es = "escalated";
const _ex = "ext";
const _f = "files";
const _fA = "finishedAt";
const _fL = "fieldList";
const _fa = "failed";
const _h = "http";
const _hE = "httpError";
const _hH = "httpHeader";
const _hQ = "httpQuery";
const _i = "issuer";
const _id = "id";
const _k = "key";
const _ke = "keys";
const _ki = "kind";
const _kin = "kinds";
const _l = "location";
const _lR = "lastRun";
const _lSA = "lastShrunkAt";
const _lSQ = "legacySenderQueries";
const _m = "message";
const _mB = "maxBytes";
const _mR = "maxResults";
const _mT = "mediaType";
const _n = "n";
const _nT = "nextToken";
const _na = "name";
const _no = "note";
const _o = "on";
const _oS = "originalSize";
const _oSr = "originalSha256";
const _oT = "originalType";
const _p = "project";
const _pB = "pendingBytes";
const _pC = "pendingCount";
const _pa = "path";
const _pag = "pages";
const _pr = "projects";
const _q = "quality";
const _q_ = "q";
const _r = "role";
const _rA = "resolvedAt";
const _rW = "reviewWaiting";
const _re = "removed";
const _ref = "ref";
const _rep = "reply";
const _rev = "reviews";
const _ro = "roles";
const _ru = "running";
const _s = "smithy.ts.sdk.synthetic.ai.artifactshelf";
const _sA = "shrunkAt";
const _sAt = "startedAt";
const _sB = "savedBytes";
const _sC = "shrunkCount";
const _sI = "sessionIssuer";
const _sR = "sessionRef";
const _se = "server";
const _sen = "sender";
const _send = "senders";
const _ses = "session";
const _sh = "shrunk";
const _sha = "sha256";
const _si = "size";
const _sk = "skipped";
const _so = "sort";
const _st = "status";
const _sta = "state";
const _sto = "stopped";
const _t = "text/html";
const _tB = "thresholdBytes";
const _ta = "targets";
const _tar = "target";
const _ti = "title";
const _ty = "type";
const _typ = "types";
const _u = "url";
const _v = "verdict";
const _va = "value";
const _ve = "version";
const _ver = "verdicts";
const _w = "workspace";
const _wO = "waitsOn";
const _wa = "waiting";
const _wo = "workspaces";
const n0 = "ai.artifactshelf";
const n1 = "ai.common";
const n2 = "smithy.framework";

// smithy-typescript generated code
import { TypeRegistry } from "@smithy/core/schema";
import type {
  StaticErrorSchema,
  StaticListSchema,
  StaticOperationSchema,
  StaticSimpleSchema,
  StaticStructureSchema,
} from "@smithy/types";

import { ArtifactShelfServiceException } from "../models/ArtifactShelfServiceException";
import {
  Conflict,
  Forbidden,
  InternalError,
  NotFound,
  PayloadTooLarge,
  Unavailable,
  UnsupportedMediaType,
  ValidationException,
} from "../models/errors";

/* eslint no-var: 0 */
const _s_registry = new TypeRegistry(_s);
export var ArtifactShelfServiceException$: StaticErrorSchema = [-3, _s, "ArtifactShelfServiceException", 0, [], []];
_s_registry.registerError(ArtifactShelfServiceException$, ArtifactShelfServiceException);
const n0_registry = new TypeRegistry(n0);
const n1_registry = new TypeRegistry(n1);
const n2_registry = new TypeRegistry(n2);
export var UnsupportedMediaType$: StaticErrorSchema = [-3, n0, _UMT,
  { [_e]: _c, [_hE]: 415 },
  [_m],
  [0], 1
];
n0_registry.registerError(UnsupportedMediaType$, UnsupportedMediaType);
export var Conflict$: StaticErrorSchema = [-3, n1, _C,
  { [_e]: _c, [_hE]: 409 },
  [_m],
  [0], 1
];
n1_registry.registerError(Conflict$, Conflict);
export var Forbidden$: StaticErrorSchema = [-3, n1, _F,
  { [_e]: _c, [_hE]: 403 },
  [_m],
  [0], 1
];
n1_registry.registerError(Forbidden$, Forbidden);
export var InternalError$: StaticErrorSchema = [-3, n1, _IE,
  { [_e]: _se, [_hE]: 500 },
  [_m],
  [0], 1
];
n1_registry.registerError(InternalError$, InternalError);
export var NotFound$: StaticErrorSchema = [-3, n1, _NF,
  { [_e]: _c, [_hE]: 404 },
  [_m],
  [0], 1
];
n1_registry.registerError(NotFound$, NotFound);
export var PayloadTooLarge$: StaticErrorSchema = [-3, n1, _PTL,
  { [_e]: _c, [_hE]: 413 },
  [_m],
  [0], 1
];
n1_registry.registerError(PayloadTooLarge$, PayloadTooLarge);
export var Unavailable$: StaticErrorSchema = [-3, n1, _U,
  { [_e]: _se, [_hE]: 503 },
  [_m],
  [0], 1
];
n1_registry.registerError(Unavailable$, Unavailable);
export var ValidationException$: StaticErrorSchema = [-3, n2, _VE,
  { [_e]: _c },
  [_m, _fL],
  [0, () => ValidationExceptionFieldList], 1
];
n2_registry.registerError(ValidationException$, ValidationException);
/**
 * TypeRegistry instances containing modeled errors.
 * @internal
 *
 */
export const errorTypeRegistries = [
  _s_registry,
  n0_registry,
  n1_registry,
  n2_registry,
]
var Html: StaticSimpleSchema = [0, n0, _H, { [_mT]: _t }, 21];
export var AddReviewMarksInput$: StaticStructureSchema = [3, n0, _ARMI,
  0,
  [_p, _k, _ki, _n, _v, _ta],
  [[0, 1], [0, 1], [0, 1], [0, 1], 0, 64 | 0], 4
];
export var AddReviewMarksOutput$: StaticStructureSchema = [3, n0, _ARMO,
  0,
  [_p, _k, _ki, _n, _ti, _r, _w, _cA, _si, _pa, _sen, _aA, _aAn, _wO, _v, _ta],
  [0, 0, 0, 0, 0, 0, 0, 5, 1, 0, () => Sender$, 5, 5, 0, 0, 64 | 0], 10
];
export var CreateFileInput$: StaticStructureSchema = [3, n0, _CFI,
  0,
  [_p, _k, _na, _cT, _b, _r, _w, _n, _cA, _aI, _aR, _sI, _sR, _sh, _oS, _oSr, _oT],
  [[0, 1], [0, 1], [0, { [_hQ]: _na }], [0, { [_hH]: _CT }], [21, 16], [0, { [_hQ]: _r }], [0, { [_hQ]: _w }], [0, { [_hQ]: _n }], [5, { [_hQ]: _cA }], [0, { [_hQ]: _aI }], [0, { [_hQ]: _aR }], [0, { [_hQ]: _sI }], [0, { [_hQ]: _sR }], [2, { [_hQ]: _sh }], [1, { [_hQ]: _oS }], [0, { [_hQ]: _oSr }], [0, { [_hQ]: _oT }]], 5
];
export var CreateFileOutput$: StaticStructureSchema = [3, n0, _CFO,
  0,
  [_p, _k, _na, _ex, _n, _ty, _si, _sha, _r, _w, _cA, _pa, _u, _l, _sen, _sA, _oS, _oSr, _oT],
  [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 5, 0, 0, [0, { [_hH]: _L }], () => Sender$, 5, 1, 0, 0], 14
];
export var CreatePageInput$: StaticStructureSchema = [3, n0, _CPI,
  0,
  [_p, _k, _ki, _r, _b, _w, _n, _cA, _aI, _aR, _sI, _sR],
  [[0, 1], [0, 1], [0, 1], [0, { [_hQ]: _r }], [() => Html, 16], [0, { [_hQ]: _w }], [0, { [_hQ]: _n }], [5, { [_hQ]: _cA }], [0, { [_hQ]: _aI }], [0, { [_hQ]: _aR }], [0, { [_hQ]: _sI }], [0, { [_hQ]: _sR }]], 5
];
export var CreatePageOutput$: StaticStructureSchema = [3, n0, _CPO,
  0,
  [_p, _k, _ki, _n, _ti, _r, _w, _cA, _si, _pa, _u, _l, _sen],
  [0, 0, 0, 0, 0, 0, 0, 5, 1, 0, 0, [0, { [_hH]: _L }], () => Sender$], 12
];
export var DeleteFilesInput$: StaticStructureSchema = [3, n0, _DFI,
  0,
  [_p, _k, _na, _n],
  [[0, { [_hQ]: _p }], [0, { [_hQ]: _k }], [0, { [_hQ]: _na }], [0, { [_hQ]: _n }]], 1
];
export var DeleteFilesOutput$: StaticStructureSchema = [3, n0, _DFO,
  0,
  [_re],
  [64 | 0], 1
];
export var DeletePagesInput$: StaticStructureSchema = [3, n0, _DPI,
  0,
  [_p, _k, _ki, _n],
  [[0, { [_hQ]: _p }], [0, { [_hQ]: _k }], [0, { [_hQ]: _ki }], [0, { [_hQ]: _n }]], 1
];
export var DeletePagesOutput$: StaticStructureSchema = [3, n0, _DPO,
  0,
  [_re],
  [64 | 0], 1
];
export var FacetCount$: StaticStructureSchema = [3, n0, _FC,
  0,
  [_va, _co, _no],
  [0, 1, 0], 2
];
export var File$: StaticStructureSchema = [3, n0, _Fi,
  0,
  [_p, _k, _na, _ex, _n, _ty, _si, _sha, _r, _w, _cA, _pa, _sen, _sA, _oS, _oSr, _oT],
  [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 5, 0, () => Sender$, 5, 1, 0, 0], 12
];
export var FileType$: StaticStructureSchema = [3, n0, _FT,
  0,
  [_ex, _ty],
  [0, 0], 2
];
export var GetFileRulesInput$: StaticStructureSchema = [3, n0, _GFRI,
  0,
  [],
  []
];
export var GetFileRulesOutput$: StaticStructureSchema = [3, n0, _GFRO,
  0,
  [_typ, _mB],
  [() => FileTypes, 1], 2
];
export var GetHealthInput$: StaticStructureSchema = [3, n0, _GHI,
  0,
  [],
  []
];
export var GetHealthOutput$: StaticStructureSchema = [3, n0, _GHO,
  0,
  [_st, _ve, _lSQ],
  [0, 0, 1], 3
];
export var GetPageFacetsInput$: StaticStructureSchema = [3, n0, _GPFI,
  0,
  [],
  []
];
export var GetPageFacetsOutput$: StaticStructureSchema = [3, n0, _GPFO,
  0,
  [_wa, _a, _rW, _es, _send, _ro, _wo, _kin, _ke, _pr, _ver],
  [1, 1, 1, 1, () => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts, () => FacetCounts], 11
];
export var GetShrinkStatusInput$: StaticStructureSchema = [3, n0, _GSSI,
  0,
  [],
  []
];
export var GetShrinkStatusOutput$: StaticStructureSchema = [3, n0, _GSSO,
  0,
  [_en, _ru, _tB, _q, _aD, _pC, _pB, _sC, _sB, _lSA, _lR],
  [2, 2, 1, 1, 1, 1, 1, 1, 1, 5, () => ShrinkRun$], 9
];
export var ListFilesInput$: StaticStructureSchema = [3, n0, _LFI,
  0,
  [_p, _k, _r, _w, _q_, _so, _mR, _nT, _ses, _ac],
  [[0, { [_hQ]: _p }], [0, { [_hQ]: _k }], [0, { [_hQ]: _r }], [0, { [_hQ]: _w }], [0, { [_hQ]: _q_ }], [0, { [_hQ]: _so }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _ses }], [0, { [_hQ]: _ac }]]
];
export var ListFilesOutput$: StaticStructureSchema = [3, n0, _LFO,
  0,
  [_f, _nT],
  [() => Files, 0], 1
];
export var ListPagesInput$: StaticStructureSchema = [3, n0, _LPI,
  0,
  [_p, _k, _ki, _r, _w, _q_, _rep, _o, _v, _so, _mR, _nT, _ses, _ac],
  [[0, { [_hQ]: _p }], [0, { [_hQ]: _k }], [0, { [_hQ]: _ki }], [0, { [_hQ]: _r }], [0, { [_hQ]: _w }], [0, { [_hQ]: _q_ }], [0, { [_hQ]: _rep }], [0, { [_hQ]: _o }], [0, { [_hQ]: _v }], [0, { [_hQ]: _so }], [1, { [_hQ]: _mR }], [0, { [_hQ]: _nT }], [0, { [_hQ]: _ses }], [0, { [_hQ]: _ac }]]
];
export var ListPagesOutput$: StaticStructureSchema = [3, n0, _LPO,
  0,
  [_pag, _nT],
  [() => Pages, 0], 1
];
export var ListReviewsInput$: StaticStructureSchema = [3, n0, _LRI,
  0,
  [_tar],
  [[64 | 0, { [_hQ]: _tar }]], 1
];
export var ListReviewsOutput$: StaticStructureSchema = [3, n0, _LRO,
  0,
  [_rev],
  [() => ReviewsOf], 1
];
export var Page$: StaticStructureSchema = [3, n0, _P,
  0,
  [_p, _k, _ki, _n, _ti, _r, _w, _cA, _si, _pa, _sen, _aA, _aAn, _wO, _v, _ta],
  [0, 0, 0, 0, 0, 0, 0, 5, 1, 0, () => Sender$, 5, 5, 0, 0, 64 | 0], 10
];
export var ReviewOf$: StaticStructureSchema = [3, n0, _RO,
  0,
  [_tar, _pa, _v],
  [0, 0, 0], 2
];
export var Sender$: StaticStructureSchema = [3, n0, _S,
  0,
  [_i, _ref, _rA, _ses],
  [0, 0, 5, () => SessionSummary$], 2
];
export var SetReplyStateInput$: StaticStructureSchema = [3, n0, _SRSI,
  0,
  [_p, _k, _ki, _n, _sta, _o],
  [[0, 1], [0, 1], [0, 1], [0, 1], 0, 0], 5
];
export var SetReplyStateOutput$: StaticStructureSchema = [3, n0, _SRSO,
  0,
  [_p, _k, _ki, _n, _ti, _r, _w, _cA, _si, _pa, _sen, _aA, _aAn, _wO, _v, _ta],
  [0, 0, 0, 0, 0, 0, 0, 5, 1, 0, () => Sender$, 5, 5, 0, 0, 64 | 0], 10
];
export var ShrinkRun$: StaticStructureSchema = [3, n0, _SR,
  0,
  [_sAt, _fA, _sh, _sB, _sk, _fa, _sto],
  [5, 5, 1, 1, 1, 1, 0], 6
];
export var SessionSummary$: StaticStructureSchema = [3, n1, _SS,
  0,
  [_id, _na, _ki],
  [0, 0, 0], 3
];
export var ValidationExceptionField$: StaticStructureSchema = [3, n2, _VEF,
  0,
  [_pa, _m],
  [0, 0], 2
];
var FacetCounts: StaticListSchema = [1, n0, _FCa,
  0, () => FacetCount$
];
var Files: StaticListSchema = [1, n0, _Fil,
  0, () => File$
];
var FileTypes: StaticListSchema = [1, n0, _FTi,
  0, () => FileType$
];
var Pages: StaticListSchema = [1, n0, _Pa,
  0, () => Page$
];
var Paths = 64 | 0;
var ReviewsOf: StaticListSchema = [1, n0, _ROe,
  0, () => ReviewOf$
];
var ReviewTargets = 64 | 0;
var Targets = 64 | 0;
var ValidationExceptionFieldList: StaticListSchema = [1, n2, _VEFL,
  0, () => ValidationExceptionField$
];
export var AddReviewMarks$: StaticOperationSchema = [9, n0, _ARM,
  { [_h]: ["POST", "/api/projects/{project}/keys/{key}/kinds/{kind}/pages/{n}/review", 200] }, () => AddReviewMarksInput$, () => AddReviewMarksOutput$
];
export var CreateFile$: StaticOperationSchema = [9, n0, _CF,
  { [_h]: ["POST", "/api/projects/{project}/keys/{key}/files", 201] }, () => CreateFileInput$, () => CreateFileOutput$
];
export var CreatePage$: StaticOperationSchema = [9, n0, _CP,
  { [_h]: ["POST", "/api/projects/{project}/keys/{key}/kinds/{kind}/pages", 201] }, () => CreatePageInput$, () => CreatePageOutput$
];
export var DeleteFiles$: StaticOperationSchema = [9, n0, _DF,
  { [_h]: ["DELETE", "/api/files", 200] }, () => DeleteFilesInput$, () => DeleteFilesOutput$
];
export var DeletePages$: StaticOperationSchema = [9, n0, _DP,
  { [_h]: ["DELETE", "/api/pages", 200] }, () => DeletePagesInput$, () => DeletePagesOutput$
];
export var GetFileRules$: StaticOperationSchema = [9, n0, _GFR,
  { [_h]: ["GET", "/api/files/rules", 200] }, () => GetFileRulesInput$, () => GetFileRulesOutput$
];
export var GetHealth$: StaticOperationSchema = [9, n0, _GH,
  { [_h]: ["GET", "/healthz", 200] }, () => GetHealthInput$, () => GetHealthOutput$
];
export var GetPageFacets$: StaticOperationSchema = [9, n0, _GPF,
  { [_h]: ["GET", "/api/pages/facets", 200] }, () => GetPageFacetsInput$, () => GetPageFacetsOutput$
];
export var GetShrinkStatus$: StaticOperationSchema = [9, n0, _GSS,
  { [_h]: ["GET", "/api/shrink", 200] }, () => GetShrinkStatusInput$, () => GetShrinkStatusOutput$
];
export var ListFiles$: StaticOperationSchema = [9, n0, _LF,
  { [_h]: ["GET", "/api/files", 200] }, () => ListFilesInput$, () => ListFilesOutput$
];
export var ListPages$: StaticOperationSchema = [9, n0, _LP,
  { [_h]: ["GET", "/api/pages", 200] }, () => ListPagesInput$, () => ListPagesOutput$
];
export var ListReviews$: StaticOperationSchema = [9, n0, _LR,
  { [_h]: ["GET", "/api/reviews", 200] }, () => ListReviewsInput$, () => ListReviewsOutput$
];
export var SetReplyState$: StaticOperationSchema = [9, n0, _SRS,
  { [_h]: ["PUT", "/api/projects/{project}/keys/{key}/kinds/{kind}/pages/{n}/reply", 200] }, () => SetReplyStateInput$, () => SetReplyStateOutput$
];
