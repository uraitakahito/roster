/**
 * @public
 * @enum
 */
export declare const HoldReason: {
    /**
     * 自動を止めている。環境の受け持ちの判じが要る。
     */
    readonly AUTO_OFF: "autoOff";
    /**
     * 時刻の重なる割り当てが在る。
     */
    readonly BUSY: "busy";
    /**
     * load が範囲の線（`loadBelow`）以上。
     */
    readonly LOAD: "load";
    /**
     * 計測の値が古いか、欠けている。
     */
    readonly METRICS: "metrics";
    /**
     * 列の前に、待っている頼みが在る（環境の受け持ちの判じを待つ頼みは、数えない）。
     */
    readonly NOT_HEAD: "notHead";
    /**
     * 範囲の外。環境の受け持ちの判じが要る。
     */
    readonly OUTSIDE: "outside";
    /**
     * 軽い割り当ての 2 つ目で、load が線（`lightLoad`）以上。
     */
    readonly PAIR_LOAD: "pairLoad";
    /**
     * サービスの見回りが固まっている。環境の受け持ちの判じが要る。
     */
    readonly PATROL_STALE: "patrolStale";
};
/**
 * @public
 */
export type HoldReason = (typeof HoldReason)[keyof typeof HoldReason];
/**
 * @public
 * @enum
 */
export declare const Kind: {
    readonly BLENDER: "blender";
    readonly CARGO: "cargo";
    readonly IMAGE: "image";
    readonly PLAYWRIGHT: "playwright";
    readonly SCRIPT: "script";
    /**
     * 撮り（Chrome の写し）。撮りだけの軽い割り当てに書く。割り当ての回数には数えない。
     */
    readonly SHOT: "shot";
    readonly VITEST: "vitest";
};
/**
 * @public
 */
export type Kind = (typeof Kind)[keyof typeof Kind];
/**
 * @public
 * @enum
 */
export declare const OutsideReason: {
    /**
     * 種が無いか、範囲の種でない物が在る。
     */
    readonly KIND: "kind";
    /**
     * 長さが範囲の上限を越える。
     */
    readonly MINUTES: "minutes";
    /**
     * 軽い割り当てで流せる形でない。
     */
    readonly NOT_LIGHT: "notLight";
    /**
     * 30 分の回数が範囲の上限を越える。
     */
    readonly PER30: "per30";
    /**
     * 回数が範囲の上限を越える。
     */
    readonly RUNS: "runs";
};
/**
 * @public
 */
export type OutsideReason = (typeof OutsideReason)[keyof typeof OutsideReason];
/**
 * @public
 * @enum
 */
export declare const AskState: {
    /**
     * 聞きに来ないので、列から外した。
     */
    readonly EXPIRED: "expired";
    /**
     * 割り当てを置いた。
     */
    readonly PLACED: "placed";
    /**
     * 列で待っている。
     */
    readonly WAITING: "waiting";
    /**
     * 取り下げた。
     */
    readonly WITHDRAWN: "withdrawn";
};
/**
 * @public
 */
export type AskState = (typeof AskState)[keyof typeof AskState];
/**
 * @public
 * @enum
 */
export declare const AskOutcome: {
    /**
     * この id の頼みは、もう閉じている（取り下げた・聞きに来ないので外した）。続けるなら、新しい id で頼み直す。
     */
    readonly CLOSED: "closed";
    /**
     * 環境の受け持ちの判じが要る。今の道（受け持ちへの頼み）で送る。列には順が残る。
     */
    readonly KEEPER: "keeper";
    /**
     * 割り当てを置いた（`permit`）。
     */
    readonly PLACED: "placed";
    /**
     * 列で待つ。聞き直しに来る（`pollSeconds` の内に）。
     */
    readonly WAITING: "waiting";
};
/**
 * @public
 */
export type AskOutcome = (typeof AskOutcome)[keyof typeof AskOutcome];
/**
 * @public
 * @enum
 */
export declare const BeginOutcome: {
    /**
     * 始めてよい（始まりを記した）。
     */
    readonly GO: "go";
    /**
     * 始めない。
     */
    readonly NO: "no";
};
/**
 * @public
 */
export type BeginOutcome = (typeof BeginOutcome)[keyof typeof BeginOutcome];
/**
 * @public
 * @enum
 */
export declare const RunEndedHow: {
    /**
     * 命令が終わりを知らせた。
     */
    readonly END: "end";
    /**
     * 終わりの知らせ無しに、process が居ないと host が確かめた。
     */
    readonly GONE: "gone";
};
/**
 * @public
 */
export type RunEndedHow = (typeof RunEndedHow)[keyof typeof RunEndedHow];
/**
 * @public
 * @enum
 */
export declare const RunMode: {
    /**
     * 割り当ての内。
     */
    readonly PERMIT: "permit";
    /**
     * push の確かめ。
     */
    readonly PUSH: "push";
    /**
     * 素で打つ印の割り当てで、守りが通した回。
     */
    readonly RAW: "raw";
    /**
     * 割り当ての外の短い物。
     */
    readonly SHORT: "short";
};
/**
 * @public
 */
export type RunMode = (typeof RunMode)[keyof typeof RunMode];
/**
 * @public
 * @enum
 */
export declare const RefusalCode: {
    /**
     * 待てば流れる。
     */
    readonly BUSY: "busy";
    /**
     * 割り当てが無く、短い物でもない。
     */
    readonly NO_PERMIT: "noPermit";
    /**
     * この割り当てでは流せない。
     */
    readonly SPENT: "spent";
};
/**
 * @public
 */
export type RefusalCode = (typeof RefusalCode)[keyof typeof RefusalCode];
/**
 * @public
 * @enum
 */
export declare const RefusalReason: {
    /**
     * ほかの同じ種が流れている（`busyRuns`・`busyPids`）。
     */
    readonly BUSY_KIND: "busyKind";
    /**
     * 前の割り当て（別の Key。`partner`）が、いつまでを過ぎても流れている回が在るので、まだ空いていない。
     * `until` は、その割り当てを空ける時刻（回が終われば、もっと早く空く）。待てる断り。
     */
    readonly HELD_OVER: "heldOver";
    /**
     * 重なる軽い割り当ての回（`clash`）が、同じ worktree か出力先を使った。
     */
    readonly LIGHT_CLASH: "lightClash";
    /**
     * 軽い割り当てが重なっていて、load が線以上（`partner`）。
     */
    readonly LIGHT_LOAD: "lightLoad";
    /**
     * 軽い割り当てが 2 つ重なっている間は、割り当ての外の短い物を流さない（`until`）。
     */
    readonly LIGHT_PAIR: "lightPair";
    /**
     * 軽い割り当てで流せない形（`problem`）。
     */
    readonly LIGHT_SHAPE: "lightShape";
    /**
     * load が線以上（割り当ての内でも始めない）。
     */
    readonly LOAD_LIMIT: "loadLimit";
    /**
     * 割り当ての外で、短い物として流せない（`short`）。
     */
    readonly NOT_SHORT: "notShort";
    /**
     * 名指しの割り当てが重なる間は、軽い形の外を流さない（`problem`。0.6.0）。
     */
    readonly PAIR_SHAPE: "pairShape";
    /**
     * 名指しの割り当てで軽い形の外の回を始めるには、後に重なる相手（`partner`）の始まり（`until`）まで 1 分も無い（0.6.0）。
     */
    readonly PAIR_SOON: "pairSoon";
    /**
     * 30 分の回数を使い切った（`window`・`limit`・`next`・`inPermit`）。
     */
    readonly PER30_SPENT: "per30Spent";
    /**
     * 割り当ての回数を使い切った（`total`・`limit`）。
     */
    readonly RUNS_SPENT: "runsSpent";
};
/**
 * @public
 */
export type RefusalReason = (typeof RefusalReason)[keyof typeof RefusalReason];
/**
 * @public
 * @enum
 */
export declare const ShortWhy: {
    /**
     * 窓の内の回数が上限以上（`shortCount`）。
     */
    readonly COUNT: "count";
    /**
     * load が短い物の線以上。
     */
    readonly LOAD: "load";
    /**
     * 前に、短い物の長さ以上かかった回が在る。
     */
    readonly LONG: "long";
    /**
     * Blender の render。
     */
    readonly RENDER: "render";
    /**
     * 前の回の長さを知らない。
     */
    readonly UNKNOWN: "unknown";
};
/**
 * @public
 */
export type ShortWhy = (typeof ShortWhy)[keyof typeof ShortWhy];
/**
 * @public
 * @enum
 */
export declare const SourceStatus: {
    /**
     * 使える（取れてから 90 秒以内）。
     */
    readonly FRESH: "fresh";
    /**
     * 取れた時刻が今より先（時計のずれ）。
     */
    readonly FUTURE: "future";
    /**
     * 取れていない。
     */
    readonly MISSING: "missing";
    /**
     * 古い（取れてから 90 秒を越えた）。
     */
    readonly STALE: "stale";
};
/**
 * @public
 */
export type SourceStatus = (typeof SourceStatus)[keyof typeof SourceStatus];
/**
 * @public
 * @enum
 */
export declare const HandAnswerHow: {
    /**
     * 先の割り当てを置いた。
     */
    readonly AHEAD: "ahead";
    /**
     * 時刻の重なる割り当てが在って、置かなかった。
     */
    readonly BUSY: "busy";
    /**
     * 待たせた（割り当てを置かない。頼み直す時刻を答えた）。
     */
    readonly HOLD: "hold";
    /**
     * load が高くて、置かなかった。
     */
    readonly LOAD: "load";
    /**
     * 今からの割り当てを置いた。
     */
    readonly PERMIT: "permit";
};
/**
 * @public
 */
export type HandAnswerHow = (typeof HandAnswerHow)[keyof typeof HandAnswerHow];
/**
 * @public
 * @enum
 */
export declare const RemoveHow: {
    /**
     * まだ始まっていない割り当てを取り消す。
     */
    readonly CANCEL: "cancel";
    /**
     * 始まった割り当てを終える。
     */
    readonly END: "end";
};
/**
 * @public
 */
export type RemoveHow = (typeof RemoveHow)[keyof typeof RemoveHow];
/**
 * @public
 * @enum
 */
export declare const NoticeKind: {
    /**
     * 環境の受け持ちの判じを待つ頼みを、`keeperWaitMinutes` が過ぎたので列から外した（頼んだ側は、頼み直す）。
     */
    readonly ASK_EXPIRED: "askExpired";
    /**
     * 割り当てのいつまでを過ぎて流れていた回が、回の長さの上限を越えたので、割り当てを空けた。
     */
    readonly RUN_OVER_CAP: "runOverCap";
    /**
     * 回の心拍が切れて（180 秒届かない）、流れているか分からなくなった。host で、その回の process を確かめる。
     */
    readonly RUN_UNKNOWN: "runUnknown";
};
/**
 * @public
 */
export type NoticeKind = (typeof NoticeKind)[keyof typeof NoticeKind];
/**
 * @public
 * @enum
 */
export declare const PlaceOutcome: {
    /**
     * 時刻の重なる割り当てが在るので、置いていない。
     */
    readonly BUSY: "busy";
    /**
     * 軽い割り当ての 2 つ目で、load が線以上なので、置いていない。
     */
    readonly LOAD: "load";
    /**
     * 置いた。
     */
    readonly PLACED: "placed";
    /**
     * 重ねてよい形だが、相手の名指しの割り当てで軽い形の外の回が流れていて、その上限の終わり（`free`）が始まりより後なので、
     * 置いていない（0.6.0）。
     */
    readonly RUNNING: "running";
};
/**
 * @public
 */
export type PlaceOutcome = (typeof PlaceOutcome)[keyof typeof PlaceOutcome];
