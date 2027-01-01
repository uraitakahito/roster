$version: "2"

// resource-scheduler の API の定義。server の骨（crates/resource-scheduler-sdk/）を、ここから ci/gen.sh で作る。
// 呼ぶ側（roster）の client は、roster の cli/gen/gen.sh が、release の tag のこの定義から作る。
namespace dev.resourcescheduler

use aws.protocols#restJson1
use smithy.test#httpRequestTests
use smithy.test#httpResponseTests
use smithy.framework#ValidationException

/// CPU 負荷の高い命令に資源の割り当てを出す、手元のサーバー。
///
/// - URL は `http://127.0.0.1:8812/`。
/// - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
/// - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
/// - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。書く操作の 503 は、書けたか分からない（送り直す前に読んで確かめる）。
/// - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `{"message": …}`。
@restJson1
@title("resource-scheduler")
service ResourceScheduler {
    version: "2026-12-31"
    operations: [
        GetHealth
        GetState
        GetLines
        PutLines
        PlacePermit
        ListPermits
        RemovePermit
        BeginRun
        BeginShot
        BeatRun
        EndRun
        ReportGone
        ListRuns
        ListNotices
        TakeNotice
        AskPermit
        WithdrawAsk
        ListAsks
        GetScope
        PutScope
        SetAuto
        GetManual
        SetManual
        ExportRecords
        ImportRecords
        ImportHandAsks
        ListHistory
        ReplayHandAsks
    ]
    errors: [
        Forbidden
        PayloadTooLarge
        InternalError
        Unavailable
    ]
}

// ---- 共通の形 ----

/// 時刻（RFC 3339）。
@timestampFormat("date-time")
timestamp DateTime

// ---- 誤り ----

/// 受けない要求（`Host` が 127.0.0.1・localhost でない要求・browser の中のページからの書く要求）。どの操作の前でも効く。
@error("client")
@httpError(403)
structure Forbidden {
    @required
    message: String
}

/// 本文が上限より大きい。どの操作の前でも効く。
@error("client")
@httpError(413)
structure PayloadTooLarge {
    @required
    message: String
}

/// server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
@error("server")
@httpError(500)
structure InternalError {
    @required
    message: String
}

/// 混んでいる・時間がかかりすぎた。読む操作は、少し待って送り直す。
/// 書く操作は、書けたか分からないので、送り直す前に読む操作（`ListPermits`・`GetLines`）で確かめる。
@error("server")
@httpError(503)
@retryable
structure Unavailable {
    @required
    message: String
}

/// 線の値の組が、resource-scheduler の覚えた組と違う。呼ぶ側の版が古いか新しい。
/// 値を替えた版を入れた時は、DevOps が `PutLines` で覚えた組を替える。
@error("client")
@httpError(409)
structure LinesMismatch {
    @required
    message: String
}

/// 「手の道の間」なので、書かない（環境の受け持ちが、判じを host の file の仕組みへ切り替えている）。
/// 送り直しても通らない。`SetManual` で外すまで、読む操作にだけ応える。
@error("client")
@httpError(409)
structure ManualMode {
    @required
    message: String
}

/// 「手の道の間」でないので、判じないで入れる記録は受けない（割り当てと回は、判じる操作で書く）。
@error("client")
@httpError(409)
structure NotManualMode {
    @required
    message: String
}

// ---- 動いているか ----

/// 動いているかと、resource-scheduler の今の時刻。
// 試験の例の id は、ほかの repo の定義と 1 度に build する所（roster の cli/gen）で重ならないよう、頭に ResourceScheduler を付ける。
@readonly
@http(method: "GET", uri: "/healthz")
@httpRequestTests([
    {
        id: "ResourceSchedulerGetHealthRequest"
        documentation: "本文も引数も無い"
        protocol: restJson1
        method: "GET"
        uri: "/healthz"
    }
])
@httpResponseTests([
    {
        id: "ResourceSchedulerGetHealthResponse"
        documentation: "状態・バージョン・今の時刻を返す"
        protocol: restJson1
        code: 200
        headers: { "Content-Type": "application/json" }
        body: """
            {"status":"ok","version":"0.1.0","now":"2026-12-31T00:00:00Z"}"""
        bodyMediaType: "application/json"
        params: { status: "ok", version: "0.1.0", now: 1798675200 }
    }
])
@tags(["動いているか"])
operation GetHealth {
    input := {}

    output := {
        /// `ok`。見回りが固まっている間（最後に済んだ見回りが 60 秒より古い）は `patrolStale`。
        @required
        status: String

        /// resource-scheduler のバージョン。
        @required
        version: String

        /// 最後に済んだ見回りの時刻（見回りの心拍）。起きてから 1 度も済んでいなければ無い。
        patrolled: DateTime

        /// resource-scheduler の今の時刻。
        @required
        now: DateTime
    }
}

// ---- 今の状態 ----

/// 値の出どころが、判じに使えるほど新しいか。
enum SourceStatus {
    /// 使える（取れてから 90 秒以内）。
    FRESH = "fresh"

    /// 古い（取れてから 90 秒を越えた）。
    STALE = "stale"

    /// 取れた時刻が今より先（時計のずれ）。
    FUTURE = "future"

    /// 取れていない。
    MISSING = "missing"
}

/// 値の出どころ 1 つの新しさ。
structure Source {
    /// 出どころの名。`host`（load・コア）・`container`・`pressure`（memory pressure）・`process`。
    @required
    name: String

    @required
    status: SourceStatus

    /// 取れてからの秒（`fresh`・`stale` の時）。先の時刻（`future`）なら、先に進んでいる秒。`missing` なら無い。
    seconds: Long
}

list Sources {
    member: Source
}

/// 名ごとの、使っているコアの数。
structure NamedCores {
    @required
    name: String

    @required
    cores: Double
}

list NamedCoresList {
    member: NamedCores
}

/// host の今の状態（計測 machine-metrics から読んだ値）と、その値が判じに使えるほど新しいか。
///
/// - 計測に聞けない時も 200 で返す。問いが 1 つでも落ちれば `usable` は false で、`metricsError` に訳の鍵が入る。
/// - `usable` が false の間、resource-scheduler は割り当てを自動で出さない。
@readonly
@http(method: "GET", uri: "/state")
@httpRequestTests([
    {
        id: "ResourceSchedulerGetStateRequest"
        documentation: "本文も引数も無い"
        protocol: restJson1
        method: "GET"
        uri: "/state"
    }
])
@httpResponseTests([
    {
        id: "ResourceSchedulerGetStateResponse"
        documentation: "計測に聞けない時: 使えない・出どころは全て missing・訳の鍵"
        protocol: restJson1
        code: 200
        headers: { "Content-Type": "application/json" }
        body: """
            {"now":"2026-12-31T00:00:00Z","usable":false,"sources":[{"name":"host","status":"missing"}],"containers":[],"processes":[],"metricsError":"unreachable"}"""
        bodyMediaType: "application/json"
        params: {
            now: 1798675200
            usable: false
            sources: [
                { name: "host", status: "missing" }
            ]
            containers: []
            processes: []
            metricsError: "unreachable"
        }
    }
])
@tags(["今の状態"])
operation GetState {
    input := {}

    output := {
        /// resource-scheduler の今の時刻（新しさを見た時刻）。
        @required
        now: DateTime

        /// 今の状態を判じに使ってよいか。全ての出どころが新しく、計測への問いが全て答えられ、
        /// `load1`・`cores`・`usedCores`・`memoryPressure` が全て在る時だけ true。
        @required
        usable: Boolean

        /// 出どころごとの新しさ（`host`・`container`・`pressure`・`process` の順）。
        @required
        sources: Sources

        /// 1 分の load average。
        load1: Double

        /// コアの数。
        cores: Integer

        /// 使っているコアの数（1 分の平均）。
        usedCores: Double

        /// memory pressure の段（1 分の内の最大。machine-metrics の値のまま）。
        memoryPressure: Integer

        /// container の名ごとの、使っているコアの数（多い順に 10 まで）。
        @required
        containers: NamedCoresList

        /// process の名ごとの、使っているコアの数（多い順に 10 まで）。
        @required
        processes: NamedCoresList

        /// 計測に聞けなかった訳の鍵（`unreachable`・`timeout`・`returned`・`unreadable`）。聞けた時は無い。
        metricsError: String
    }
}

// ---- 線の値 ----

/// 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
/// 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
/// どの値も 1 以上。
structure Lines {
    /// 割り当ての長さの上限（分）。
    @required
    maxMinutes: Integer

    /// 先の割り当ての始まりの上限（今からの時間）。
    @required
    maxAheadHours: Integer

    /// 割り当ての内でも、1 分の load がこれ以上なら始めない。
    @required
    loadLimit: Integer

    /// 短い物の 1 回の長さの上限（秒）。
    @required
    shortSeconds: Integer

    /// 短い物を数える窓（分）。
    @required
    shortWindowMinutes: Integer

    /// 窓の内の短い物の回数の上限。
    @required
    shortCount: Integer

    /// 短い物を流してよい load の上限（これ以上なら流さない）。
    @required
    shortLoad: Integer

    /// 手で流す同じ種の、同時の本数の上限。
    @required
    handLimit: Integer

    /// 終わりの知らせの無い回を、流れていると読む長さ（分）。
    @required
    runningMaxMinutes: Integer

    /// 重ねてよい軽い割り当ての数。受けるのは 2 だけ。
    @required
    lightMax: Integer

    /// 軽い割り当ての 2 つ目を置く時と、重なる間の各回の前の load の線（これ以上なら待つ）。
    @required
    lightLoad: Integer

    /// 重なる間に、後から始まった割り当ての回を止める load の線。
    @required
    lightStopLoad: Integer

    /// 軽い割り当ての 1 回の長さの上限（秒）。
    @required
    lightRunSeconds: Integer

    /// 回数の欄（`runs`・`per30`）の上限。
    @required
    maxRuns: Integer

    /// `per30` の窓（分）。
    @required
    per30Minutes: Integer

    /// Blender の 1 回の長さの上限（秒）。
    @required
    blenderRunSeconds: Integer

    /// 名指しの割り当ての、重なる間に始めた回の長さの上限（分）。無ければ 10（0.6.0 で足した欄。前の版の呼ぶ側の組には無い）。
    pairRunMinutes: Integer
}

/// 覚えている線の値の組を読む。
@readonly
@http(method: "GET", uri: "/lines")
@tags(["線の値"])
operation GetLines {
    input := {}

    output := {
        /// 覚えている組。まだ 1 度も受けていなければ無い。
        lines: Lines
    }
}

/// 覚えている線の値の組を替える（DevOps が、値を替えた版を入れた時に呼ぶ）。
@idempotent
@http(method: "PUT", uri: "/lines")
@tags(["線の値"])
operation PutLines {
    input := {
        @required
        lines: Lines

        /// 替えた者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        lines: Lines
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

// ---- 割り当て ----

/// 割り当ての種（何を流してよいか）。
enum Kind {
    CARGO = "cargo"
    VITEST = "vitest"
    PLAYWRIGHT = "playwright"
    IMAGE = "image"
    SCRIPT = "script"
    BLENDER = "blender"
    /// 撮り（Chrome の写し）。撮りだけの軽い割り当てに書く。割り当ての回数には数えない。
    SHOT = "shot"
}

list Kinds {
    member: Kind
}

/// CPU の割り当て 1 つ。
structure Permit {
    /// resource-scheduler が付けた番号。
    @required
    id: Long

    /// 割り当てを受けるメンバーの Key。
    @required
    key: String

    /// 割り当てた者の project の名。
    @required
    project: String

    /// 何を流すか。
    @required
    what: String

    /// 始まり。
    @required
    from: DateTime

    /// いつまで。
    @required
    until: DateTime

    /// 軽い割り当て（別の Key の軽い割り当て 1 つと重ねてよい）。
    @required
    light: Boolean

    /// 名指しの割り当て（環境の受け持ちが、重なる間は軽い形で流す条件で重ねてよいと名指した割り当て。0.6.0）。
    @required
    pair: Boolean

    /// 素で打つ印。
    @required
    raw: Boolean

    /// push を待たせる印。
    @required
    holdsPushes: Boolean

    /// 種。空なら、種を絞らない。
    @required
    kinds: Kinds

    /// 割り当ての内の回数の上限。
    runs: Integer

    /// 30 分の内の回数の上限。
    per30: Integer

    /// いつまでの後も、流れている回が在るので空けない時刻。回が終わるか、回の長さの上限を越えると空く。
    heldUntil: DateTime
}

list Permits {
    member: Permit
}

/// 割り当てを置いた結果。
enum PlaceOutcome {
    /// 置いた。
    PLACED = "placed"

    /// 時刻の重なる割り当てが在るので、置いていない。
    BUSY = "busy"

    /// 軽い割り当ての 2 つ目で、load が線以上なので、置いていない。
    LOAD = "load"

    /// 重ねてよい形だが、相手の名指しの割り当てで軽い形の外の回が流れていて、その上限の終わり（`free`）が始まりより後なので、
    /// 置いていない（0.6.0）。
    RUNNING = "running"
}

/// 割り当てを置く。重なりの判じと書き込みを、1 つの transaction でする。
///
/// - 時刻の重なる割り当てが無ければ置く。
/// - 重なる割り当てが在れば置かない（`busy`）。ただし重ねてよい割り当て（軽い割り当てと名指しの割り当て）は、別の Key の
///   重ねてよい割り当て 1 つとだけ重ねてよい（始まりの秒が同じ物とは重ねない）。その時は `load1` が要り、線（`lightLoad`）
///   以上なら置かない（`load`）。相手の名指しの割り当てで軽い形の外の回が流れていて、その上限の終わりが始まりより後なら、
///   置かない（`running`。`free` にその終わり）。
/// - 置かなかった時は、重なる割り当てと、同じ長さが入るいちばん早い始まりを返す。
/// - どの結果も 200 で返す。置いたかは `outcome` で見る。
@http(method: "POST", uri: "/permits")
@tags(["割り当て"])
operation PlacePermit {
    input := {
        /// 割り当てを受けるメンバーの Key（空白と `|` を含まない）。
        @required
        key: String

        /// 割り当てる者の project の名。
        @required
        project: String

        /// 何を流すか（1 行。` | ` を含まない）。
        @required
        what: String

        /// 長さ（分。1 から `maxMinutes` まで）。
        @required
        minutes: Integer

        /// 始まり。無ければ今。今より前と、今から `maxAheadHours` より先は断る。
        start: DateTime

        /// 軽い割り当て。種が要り、種は cargo・vitest・playwright・shot だけ。`raw`・`holdsPushes` と並べない。
        /// shot（撮り）の軽い割り当てと playwright の軽い割り当ては重ねない。
        light: Boolean

        /// 名指しの割り当て（0.6.0）。重なる間は、内の回を軽い形で流す条件で、ほかの重ねてよい割り当て 1 つと重ねてよい。
        /// 種が要り、種は cargo・vitest・playwright・shot だけ。`light`・`raw`・`holdsPushes` と並べない。
        pair: Boolean

        raw: Boolean

        holdsPushes: Boolean

        kinds: Kinds

        /// 割り当ての内の回数の上限（1 から `maxRuns` まで）。
        runs: Integer

        /// 30 分の内の回数の上限（1 から `maxRuns` まで。`runs` 以下）。
        per30: Integer

        /// 呼ぶ側が host で読んだ 1 分の load。軽い割り当てを重ねる時にだけ使う。
        load1: Double

        /// 列で待っている頼みの id。置けた時に、Key の合うその頼みを「置いた」にして列から外す
        /// （環境の受け持ちが、判じを待つ頼みに手で割り当てる時）。名指した頼みは、今見た事にする
        /// （置けなくても、そこから `keeperWaitMinutes` は列に残る）。この Key の待っている頼みに無ければ 400
        /// （置いた・取り下げた・列から外した頼みには置かない）。
        askId: String

        @required
        lines: Lines

        /// 置く者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        outcome: PlaceOutcome

        /// 置いた割り当て（`placed` の時）。
        permit: Permit

        /// 重なる割り当て（`busy`・`load` の時）。
        @required
        holding: Permits

        /// 同じ長さの割り当てが入る、いちばん早い始まり（`busy` の時）。`running` の時は、相手の回の上限の終わり。
        free: DateTime

        /// 判じた時の今。
        @required
        now: DateTime
    }

    errors: [
        ValidationException
        LinesMismatch
        ManualMode
    ]
}

/// 空けていない割り当て（消していなくて、いつまでが今より後の物と、いつまでを過ぎても流れている回が在って空けていない物）。始まりの順。
@readonly
@http(method: "GET", uri: "/permits")
@tags(["割り当て"])
operation ListPermits {
    input := {}

    output := {
        @required
        permits: Permits

        @required
        now: DateTime
    }
}

/// 割り当ての消し方。
enum RemoveHow {
    /// 始まった割り当てを終える。
    END = "end"

    /// まだ始まっていない割り当てを取り消す。
    CANCEL = "cancel"
}

/// 割り当てを消す。Key と始まり（秒まで）の両方が合う割り当てだけを消す。
///
/// - `end` は始まった割り当てだけ、`cancel` はまだ始まっていない割り当てだけを消す。
/// - 消せるのは、空けていない割り当てだけ（`ListPermits` が返す物）。
/// - 合う割り当てが無ければ、何も消さずに `removed: false` を返す（遅れて届いた知らせで、後の割り当てを消さないため）。
/// - 消した割り当ても、歴史として DB に残る。
@http(method: "POST", uri: "/permits/remove")
@tags(["割り当て"])
operation RemovePermit {
    input := {
        @required
        key: String

        /// 消す割り当ての始まり。
        @required
        from: DateTime

        @required
        how: RemoveHow

        /// 消す者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        removed: Boolean

        /// 消した割り当て。
        permit: Permit

        /// 消さなかった時の、その Key の残っている割り当て。
        @required
        others: Permits
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

// ---- 回 ----

/// 回の流し方。
enum RunMode {
    /// 割り当ての内。
    PERMIT = "permit"

    /// 割り当ての外の短い物。
    SHORT = "short"

    /// 素で打つ印の割り当てで、守りが通した回。
    RAW = "raw"

    /// push の確かめ。
    PUSH = "push"
}

/// 回の終わり方。
enum RunEndedHow {
    /// 命令が終わりを知らせた。
    END = "end"

    /// 終わりの知らせ無しに、process が居ないと host が確かめた。
    GONE = "gone"
}

/// 回（CPU 負荷の高い命令 1 度の流し）。
structure Run {
    /// 呼ぶ側が付けた回の id。
    @required
    id: String

    @required
    key: String

    @required
    project: String

    role: String

    /// 種の字（`cargo`・`vitest` など）。
    @required
    kind: String

    @required
    mode: RunMode

    /// 始めた時刻。
    @required
    at: DateTime

    /// 割り当ての内の回なら、その割り当ての番号。
    permit: Long

    /// 割り当ての内の回なら、その割り当ての始まり（Key と始まりで、割り当てを名指せる）。
    permitFrom: DateTime

    /// 軽い割り当ての内の回。
    @required
    light: Boolean

    /// 軽い形で流した回（host が形を読み、軽い形だった。0.6.0）。
    @required
    shaped: Boolean

    /// 始める時に決めた、この回の長さの上限（秒。名指しの割り当ての回。無ければ既定の上限）。
    cap: Integer

    /// 流れている間の 1 分の load の最大（始まりと心拍で読んだ物。0.6.0）。
    loadMax: Double

    @required
    worktree: String

    /// worktree の実の path（symlink を解いた物）。
    @required
    realWorktree: String

    repo: String

    @required
    dir: String

    @required
    shape: String

    @required
    print: String

    /// 軽い cargo の出力先。
    target: String

    @required
    command: String

    /// 流す前に host で読んだ 1 分の load。
    @required
    load1: Double

    /// host の process の pid と、その始まった時刻の字（生きているかを host が確かめるための控え）。
    pid: Long

    pidStarted: String

    /// 組み終えて binary を流しているだけの cargo run。
    @required
    idle: Boolean

    /// いちばん新しい心拍。
    beat: DateTime

    /// 心拍が切れて、流れているか分からないと見回りが見た時刻（心拍が 180 秒届かない）。心拍が届けば消える。
    unknown: DateTime

    ended: DateTime

    endedHow: RunEndedHow

    /// 長さ（秒）。
    seconds: Double

    /// 終了コード。
    status: Integer

    signal: String

    /// 命令が止めた訳。
    stopped: String

    /// 止めきれなかった process が、まだ居る（居る間は、流れている回に数える）。
    @required
    stuck: Boolean

    /// cargo run の、組んだ binary が起きるまでの秒。
    built: Double
}

list Runs {
    member: Run
}

/// 終わりの知らせが無いまま、process が居ないと host が確かめた回。
structure GoneRun {
    /// 回の id。
    @required
    id: String

    /// host が見て「居ない」と確かめた pid と、その始まった時刻の字（記録の回の物）。
    /// 記録の `pid`・`pidStarted` と合う回だけを片付ける。
    pid: Long

    pidStarted: String
}

list GoneRuns {
    member: GoneRun
}

list Pids {
    member: Long
}

/// host の ps に見えた、ほかの同じ種の process（根）。
structure HostProcess {
    @required
    pid: Long

    /// 記録の流れている回の子孫なら、その回の id。
    run: String
}

list HostProcesses {
    member: HostProcess
}

/// 回を始めてよいかの結果。
enum BeginOutcome {
    /// 始めてよい（始まりを記した）。
    GO = "go"

    /// 始めない。
    NO = "no"
}

/// 断りの重さ。
enum RefusalCode {
    /// 待てば流れる。
    BUSY = "busy"

    /// この割り当てでは流せない。
    SPENT = "spent"

    /// 割り当てが無く、短い物でもない。
    NO_PERMIT = "noPermit"
}

/// 断りの訳。
enum RefusalReason {
    /// 軽い割り当てで流せない形（`problem`）。
    LIGHT_SHAPE = "lightShape"

    /// 重なる軽い割り当ての回（`clash`）が、同じ worktree か出力先を使った。
    LIGHT_CLASH = "lightClash"

    /// 割り当ての回数を使い切った（`total`・`limit`）。
    RUNS_SPENT = "runsSpent"

    /// ほかの同じ種が流れている（`busyRuns`・`busyPids`）。
    BUSY_KIND = "busyKind"

    /// 30 分の回数を使い切った（`window`・`limit`・`next`・`inPermit`）。
    PER30_SPENT = "per30Spent"

    /// 軽い割り当てが重なっていて、load が線以上（`partner`）。
    LIGHT_LOAD = "lightLoad"

    /// load が線以上（割り当ての内でも始めない）。
    LOAD_LIMIT = "loadLimit"

    /// 軽い割り当てが 2 つ重なっている間は、割り当ての外の短い物を流さない（`until`）。
    LIGHT_PAIR = "lightPair"

    /// 前の割り当て（別の Key。`partner`）が、いつまでを過ぎても流れている回が在るので、まだ空いていない。
    /// `until` は、その割り当てを空ける時刻（回が終われば、もっと早く空く）。待てる断り。
    HELD_OVER = "heldOver"

    /// 割り当ての外で、短い物として流せない（`short`）。
    NOT_SHORT = "notShort"

    /// 名指しの割り当てが重なる間は、軽い形の外を流さない（`problem`。0.6.0）。
    PAIR_SHAPE = "pairShape"

    /// 名指しの割り当てで軽い形の外の回を始めるには、後に重なる相手（`partner`）の始まり（`until`）まで 1 分も無い（0.6.0）。
    PAIR_SOON = "pairSoon"
}

/// 短い物として流せない訳。
enum ShortWhy {
    /// 窓の内の回数が上限以上（`shortCount`）。
    COUNT = "count"

    /// 前に、短い物の長さ以上かかった回が在る。
    LONG = "long"

    /// 前の回の長さを知らない。
    UNKNOWN = "unknown"

    /// load が短い物の線以上。
    LOAD = "load"

    /// Blender の render。
    RENDER = "render"
}

list ShortWhys {
    member: ShortWhy
}

/// 回を始めない訳。どの欄が入るかは `reason` で決まる。
structure Refusal {
    @required
    code: RefusalCode

    @required
    reason: RefusalReason

    /// 呼ぶ側が、見直しながら待ってよい断りか（ほかの同じ種・重なる間の load）。いつまで待つかは、呼ぶ側が決める。
    @required
    wait: Boolean

    /// 種の合わない自分の割り当て（その割り当てが無いものとして判じた）。
    offKind: Permit

    problem: String

    clash: Run

    /// `clash` と同じなのが worktree か（偽なら出力先）。
    sameWorktree: Boolean

    total: Integer

    limit: Integer

    busyRuns: Runs

    busyPids: Pids

    window: Integer

    /// 次に流せる時刻。
    next: DateTime

    /// `next` が割り当ての内か。
    inPermit: Boolean

    partner: Permit

    /// 重なりが終わる時刻。
    until: DateTime

    short: ShortWhys

    shortCount: Integer
}

/// 回を始めてよいかを判じ、よければ始まりを記す。判じと書き込みを、1 つの transaction でする。
///
/// - 判じの順は、自分の割り当て・軽い割り当ての形と相手・割り当ての回数・ほかの同じ種の本数・30 分の回数・load。
///   割り当てが無ければ、短い物の線（30 分の回数・前の回の長さ・load）で判じる。
/// - host でしか分からない事（load・ps の本数・作り物が無い初回か・軽い割り当ての形）は、呼ぶ側が読んで渡す。
/// - 同じ `id` を送り直すと、前に記した回をそのまま返す（`replayed`）。2 度は数えない。線の値の組も照らさない。
/// - どの結果も 200 で返す。始めてよいかは `outcome` で見る。
@http(method: "POST", uri: "/runs")
@tags(["回"])
operation BeginRun {
    input := {
        /// 回の id（英数字と `-` の 8 字から 64 字。呼ぶ側が回ごとに作る）。
        @required
        id: String

        @required
        key: String

        @required
        project: String

        role: String

        @required
        kind: Kind

        /// 命令の字（記録に残す）。
        @required
        command: String

        /// worktree の字のままの path（長さの覚えの鍵）。
        @required
        worktree: String

        /// worktree の実の path（symlink を解いた物）。重なる軽い割り当ての回と同じ worktree かを、これで照らす。
        /// 無ければ `worktree` と同じ。
        realWorktree: String

        /// repo（git の共通の folder）。同じ repo のほかの worktree から、長さの覚えを引き継ぐ時に使う。
        repo: String

        /// worktree の中の folder。
        @required
        dir: String

        /// 命令の型。
        @required
        shape: String

        /// 長さの覚えを分ける指紋（lock・toolchain など）。
        @required
        print: String

        /// 呼ぶ側が host で読んだ 1 分の load。
        @required
        load1: Double

        /// 作り物が無い初回（長さを知らない回とみなす）。
        fresh: Boolean

        /// 同じ repo のほかの worktree から、長さの覚えを引き継いでよい形か。
        carry: Boolean

        /// 軽い割り当てで流せない形なら、その訳。
        lightProblem: String

        /// host が軽い形かを読んだか（読んで `lightProblem` が無ければ、軽い形の回。名指しの割り当てが重なる間は、
        /// 読んでいない回を流さない。0.6.0）。
        lightRead: Boolean

        /// 軽い cargo の出力先。
        target: String

        /// Blender の render。
        render: Boolean

        /// host の ps に見えた、ほかの同じ種の process（根）。
        processes: HostProcesses

        /// 終わりの知らせが無いまま、process が居ないと host が確かめた回。判じの前に、終わった回にする。
        /// 止めきれなかった process の印（`stuck`）が残る回を並べると、その印を外す。
        gone: GoneRuns

        pid: Long

        pidStarted: String

        @required
        lines: Lines

        /// 呼ぶ者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        outcome: BeginOutcome

        /// 記した回（`go` の時）。
        run: Run

        /// 回が使う自分の割り当て（割り当ての内の時）。始めない時も、判じに使った自分の割り当てが在れば入る
        /// （種の合わない割り当ては、`refusal` の `offKind`）。
        permit: Permit

        /// 始めない訳（`no` の時）。
        refusal: Refusal

        /// 同じ `id` の送り直しで、前に記した回を返した。
        @required
        replayed: Boolean

        /// 判じた時の今。
        @required
        now: DateTime
    }

    errors: [
        ValidationException
        LinesMismatch
        ManualMode
    ]
}

/// 撮り（共有の口を開く Chrome）を始めてよいかを判じ、よければ始まりを記す。記した回の種の字は `shot`。
/// 心拍と終わりは、ほかの回と同じ（`BeatRun`・`EndRun`）。
///
/// - 自分の割り当ては、種の欄を見ずに引く（撮りは割り当ての種に書かない）。割り当ての回数にも数えない。
/// - 軽い割り当ての内: `lightProblem` が在れば流さない（`lightShape`）。軽い割り当ての内の撮りが、ほかに流れていれば
///   待たせる（`busyKind`。2 つの割り当てを通じて、撮りは同時に 1 つ）。重なる間は、load が線以上なら待たせる（`lightLoad`）。
/// - 割り当ての内: 前の割り当てが空いていなければ待たせる（`heldOver`）。load が線以上なら始めない（`loadLimit`）。
/// - 割り当ての外: 軽い割り当てが 2 つ重なる間は流さない（`lightPair`）。短い物の数（種を合わせて）と、短い物の load の線を
///   見る（`notShort`）。前の回の長さは見ない。
/// - 同じ `id` の送り直し・線の値の組・`gone` の扱いは `BeginRun` と同じ。どの結果も 200 で返す。
@http(method: "POST", uri: "/shots")
@tags(["回"])
operation BeginShot {
    input := {
        /// 回の id（英数字と `-` の 8 字から 64 字。呼ぶ側が回ごとに作る）。
        @required
        id: String

        @required
        key: String

        @required
        project: String

        role: String

        /// 命令の字（記録に残す）。
        @required
        command: String

        /// 撮りを打った folder（記録に残す）。
        @required
        worktree: String

        /// 撮りの型（開く共有の口。記録に残す）。
        @required
        shape: String

        /// 呼ぶ側が host で読んだ 1 分の load。
        @required
        load1: Double

        /// 軽い割り当ての内では起こせない形なら、その訳（裏で動き続ける Chrome）。
        lightProblem: String

        /// 終わりの知らせが無いまま、process が居ないと host が確かめた回。判じの前に、終わった回にする。
        gone: GoneRuns

        pid: Long

        pidStarted: String

        @required
        lines: Lines

        /// 呼ぶ者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        outcome: BeginOutcome

        /// 記した回（`go` の時）。
        run: Run

        /// 撮りが使う自分の割り当て（割り当ての内の時）。始めない時も、判じに使った自分の割り当てが在れば入る。
        permit: Permit

        /// 始めない訳（`no` の時）。
        refusal: Refusal

        /// 同じ `id` の送り直しで、前に記した回を返した。
        @required
        replayed: Boolean

        /// 判じた時の今。
        @required
        now: DateTime
    }

    errors: [
        ValidationException
        LinesMismatch
        ManualMode
    ]
}

/// 流れている回の心拍。呼ぶ側は、回が流れている間、60 秒ごとに送る。
///
/// - `load1` を添えると、軽い割り当てが重なる間に load が線（`lightStopLoad`）を越え、自分の割り当てが後から始まった時に、
///   `stop` を返す（呼ぶ側が回を止める）。線の値は、覚えた組を使う。
/// - 知らない `id`・終わった回には `known: false` を返す。
@http(method: "POST", uri: "/runs/{id}/beat")
@tags(["回"])
operation BeatRun {
    input := {
        @required
        @httpLabel
        id: String

        /// 組み終えて binary を流しているだけの cargo run か。
        idle: Boolean

        /// 呼ぶ側が host で読んだ 1 分の load。
        load1: Double
    }

    output := {
        /// 回が在り、終わっていない。
        @required
        known: Boolean

        /// 回を止める（軽い割り当てが重なる間の load の線）。
        @required
        stop: Boolean

        /// `stop` の時の、重なる相手の割り当て。
        partner: Permit

        @required
        now: DateTime
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

/// 回の終わりを記す。
///
/// - 終わりは 1 度だけ記す。もう終わった回に送ると、何も替えずに `ended: false` と記録の回を返す。
/// - ただし、止めきれなかった process が居なくなった時は、`stuck: false` で送り直すと、その印だけを外す。
@http(method: "POST", uri: "/runs/{id}/end")
@tags(["回"])
operation EndRun {
    input := {
        @required
        @httpLabel
        id: String

        /// 長さ（秒）。
        @required
        seconds: Double

        /// 終了コード（signal で終わった時は無い）。
        status: Integer

        signal: String

        /// 命令が止めた訳（長さの上限・load の線）。
        stopped: String

        /// 止めきれなかった process が、まだ居る。
        stuck: Boolean

        /// cargo run の、組んだ binary が起きるまでの秒。
        built: Double

        /// 呼ぶ者の名（記録に残す）。
        @required
        by: String

        /// 回が終わった時刻（呼ぶ側が、終わりを遅れて送る時に添える。今より後なら今に、回の始まりより前なら始まりにする）。無ければ、呼びを受けた今。
        /// 流れている回の読みと、割り当てを空けない時刻は、この時刻で決まる。
        ended: DateTime
    }

    output := {
        /// この呼びで終わりを記した。
        @required
        ended: Boolean

        /// 記録の回（知らない `id` なら無い）。
        run: Run

        @required
        now: DateTime
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

/// 回の id の並び。
list RunIds {
    member: String
}

/// host が「居ない」と確かめた回を片付ける（回を始めない者が、host で process を確かめた後に呼ぶ。知らせ `runUnknown` を
/// 受け取った見回りなど）。
///
/// - 片付け方は、`BeginRun` の `gone` と同じ: 終わりの無い回は終わった回にし（`endedHow` は `gone`。長さの覚えにはしない）、
///   止めきれなかった process の印（`stuck`）が残る回は、その印を外す。記録の pid・その始まった時刻と合う回だけ。
/// - 知らない `id`・合わない回・もう片付いた回は、何も替えない（誤りにしない）。
@http(method: "POST", uri: "/runs/gone")
@tags(["回"])
operation ReportGone {
    input := {
        /// host が「居ない」と確かめた回（1 個から 200 個）。
        @required
        gone: GoneRuns

        /// 呼ぶ者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        /// この呼びで、終わった回にした回の id（`gone` に並べた順）。
        @required
        ended: RunIds

        /// この呼びで、止めきれなかった process の印を外した回の id（`gone` に並べた順）。
        @required
        cleared: RunIds

        @required
        now: DateTime
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

/// 流れている回（終わりの無い回と、止めきれなかった process が残る回）。始めた順。
///
/// 終わりの知らせの無い回は、始まりから `runningMaxMinutes`（覚えた線の値）を過ぎたら、流れていると読まない。
@readonly
@http(method: "GET", uri: "/runs")
@tags(["回"])
operation ListRuns {
    input := {}

    output := {
        @required
        runs: Runs

        @required
        now: DateTime
    }
}

// ---- 知らせ ----

/// 知らせの種類。
enum NoticeKind {
    /// 割り当てのいつまでを過ぎて流れていた回が、回の長さの上限を越えたので、割り当てを空けた。
    RUN_OVER_CAP = "runOverCap"

    /// 環境の受け持ちの判じを待つ頼みを、`keeperWaitMinutes` が過ぎたので列から外した（頼んだ側は、頼み直す）。
    ASK_EXPIRED = "askExpired"

    /// 回の心拍が切れて（180 秒届かない）、流れているか分からなくなった。host で、その回の process を確かめる。
    RUN_UNKNOWN = "runUnknown"
}

/// 知らせ（環境の受け持ちに見てほしい出来事）。
structure Notice {
    @required
    id: Long

    @required
    kind: NoticeKind

    /// 控えた時刻。
    @required
    at: DateTime

    key: String

    /// 関わる回。
    run: Run

    /// 関わる割り当て。
    permit: Permit

    /// 関わる頼み。
    ask: Ask
}

list Notices {
    member: Notice
}

/// まだ受け取っていない知らせ。古い順。
@readonly
@http(method: "GET", uri: "/notices")
@tags(["知らせ"])
operation ListNotices {
    input := {}

    output := {
        @required
        notices: Notices

        @required
        now: DateTime
    }
}

/// 知らせを受け取った事にする（`ListNotices` に出なくなる。歴史としては残る）。
@http(method: "POST", uri: "/notices/{id}/take")
@tags(["知らせ"])
operation TakeNotice {
    input := {
        @required
        @httpLabel
        id: Long

        /// 受け取る者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        /// この呼びで受け取った（もう受け取ってあった・知らない番号なら偽）。
        @required
        taken: Boolean
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

// ---- 頼みの列 ----

/// 自動で割り当ててよい範囲（環境の受け持ちが置く）。
structure Scope {
    /// 自動で割り当ててよい種（軽い割り当ての種: cargo・vitest・playwright・shot）。
    @required
    kinds: Kinds

    /// 1 つの割り当ての長さの上限（分）。
    @required
    maxMinutes: Integer

    /// 割り当ての内の回数の上限。
    @required
    maxRuns: Integer

    /// 30 分の内の回数の上限。
    @required
    maxPer30: Integer

    /// 割り当てる時の 1 分の load の線（これ以上なら割り当てない）。
    @required
    loadBelow: Integer

    /// 頼んだ側が聞き直しに来る間隔の上限（秒）。これだけ聞きに来ない頼みは、列から外す。
    @required
    pollSeconds: Integer

    /// 環境の受け持ちの判じを待つ頼みを、列に残す長さ（分）。過ぎたら列から外し、知らせ（`askExpired`）を控える。
    @required
    keeperWaitMinutes: Integer
}

/// 頼みの状態。
enum AskState {
    /// 列で待っている。
    WAITING = "waiting"

    /// 割り当てを置いた。
    PLACED = "placed"

    /// 取り下げた。
    WITHDRAWN = "withdrawn"

    /// 聞きに来ないので、列から外した。
    EXPIRED = "expired"
}

/// 自動では今割り当てない訳。
enum HoldReason {
    /// 範囲の外。環境の受け持ちの判じが要る。
    OUTSIDE = "outside"

    /// 自動を止めている。環境の受け持ちの判じが要る。
    AUTO_OFF = "autoOff"

    /// サービスの見回りが固まっている。環境の受け持ちの判じが要る。
    PATROL_STALE = "patrolStale"

    /// 列の前に、待っている頼みが在る（環境の受け持ちの判じを待つ頼みは、数えない）。
    NOT_HEAD = "notHead"

    /// 計測の値が古いか、欠けている。
    METRICS = "metrics"

    /// load が範囲の線（`loadBelow`）以上。
    LOAD = "load"

    /// 時刻の重なる割り当てが在る。
    BUSY = "busy"

    /// 軽い割り当ての 2 つ目で、load が線（`lightLoad`）以上。
    PAIR_LOAD = "pairLoad"
}

/// 範囲の外になる訳。
enum OutsideReason {
    /// 軽い割り当てで流せる形でない。
    NOT_LIGHT = "notLight"

    /// 種が無いか、範囲の種でない物が在る。
    KIND = "kind"

    /// 長さが範囲の上限を越える。
    MINUTES = "minutes"

    /// 回数が範囲の上限を越える。
    RUNS = "runs"

    /// 30 分の回数が範囲の上限を越える。
    PER30 = "per30"
}

list OutsideReasons {
    member: OutsideReason
}

/// 頼み 1 つ。
structure Ask {
    /// 頼んだ側が作った id。
    @required
    id: String

    @required
    key: String

    @required
    project: String

    @required
    what: String

    @required
    minutes: Integer

    /// 軽い割り当てで流せる形だと、頼んだ側が確かめた。
    @required
    light: Boolean

    @required
    kinds: Kinds

    runs: Integer

    per30: Integer

    @required
    state: AskState

    /// 環境の受け持ちの判じを待っているか（最後の判じ）。
    @required
    keeper: Boolean

    /// 自動で割り当てなかった訳（最後の判じ）。
    hold: HoldReason

    /// 範囲の外の訳（`hold` が `outside` の時）。
    @required
    outside: OutsideReasons

    /// 最後の判じに使った 1 分の load（計測から読めた時）。
    load1: Double

    /// 最後に判じた時刻。
    judgedAt: DateTime

    /// 頼んだ時刻。
    @required
    askedAt: DateTime

    /// 最後に聞きに来た時刻。
    @required
    seenAt: DateTime

    /// 置いた割り当ての番号（`placed` の時）。
    permitId: Long

    /// 自動で置いたか（偽なら、環境の受け持ちが置いた）。
    @required
    auto: Boolean
}

list Asks {
    member: Ask
}

/// 頼んだ結果。
enum AskOutcome {
    /// 割り当てを置いた（`permit`）。
    PLACED = "placed"

    /// 列で待つ。聞き直しに来る（`pollSeconds` の内に）。
    WAITING = "waiting"

    /// 環境の受け持ちの判じが要る。今の道（受け持ちへの頼み）で送る。列には順が残る。
    KEEPER = "keeper"

    /// この id の頼みは、もう閉じている（取り下げた・聞きに来ないので外した）。続けるなら、新しい id で頼み直す。
    CLOSED = "closed"
}

/// 割り当てを頼む・聞き直す。判じと書き込みを、1 つの transaction でする。
///
/// - 頼みの形は、`PlacePermit` と同じ確かめを、列に入れる前に通す（Key・何を・長さ・回数・軽い割り当ての種）。
/// - 初めての `id` なら、列の後ろに並べてから判じる。同じ `id` なら聞き直しで、列の順はそのまま（中身は初めの物を使う）。
/// - 範囲（`GetScope`）の内の頼みで、自動が効いていて、列の頭で、計測の値が新しく、load が範囲の線より低く、
///   時刻の重なる割り当てが無ければ（軽い割り当て 1 つとは重ねてよい。`PlacePermit` と同じ判じ）、
///   今からの軽い割り当てを置く（`placed`）。
/// - 置けなければ列で待つ（`waiting`。訳は `hold`）。`pollSeconds` の内に、同じ `id` で聞き直す。聞きに来ない頼みは外す。
/// - 範囲の外の頼みと、自動を止めている間の頼みは、環境の受け持ちの判じに回す（`keeper`）。待っているのは
///   CPU でなく判じなので、後ろの頼みを止めない（列の頭の数えに入れない）。受け持ちが `PlacePermit` の `askId` で
///   割り当てるか、`WithdrawAsk` で取り下げるか、`keeperWaitMinutes` が過ぎると、列から外れる。長さで外した時は、
///   知らせ（`askExpired`）を控える。
/// - `placed` を受けたら、同じ `id` でもう 1 度聞く（受け取りの印）。自動で置いた割り当ては、`pollSeconds` の内に
///   印も回の始まりも無ければ、取り消す（答えが届かなかった頼みの割り当てを残さない）。
/// - どの結果も 200 で返す。
@http(method: "POST", uri: "/asks")
@tags(["頼みの列"])
operation AskPermit {
    input := {
        /// 頼む側が作る id（英数字と `-` の 8 字から 64 字）。
        @required
        id: String

        /// 割り当てを受けるメンバーの Key。
        @required
        key: String

        @required
        project: String

        /// 何を流すか（1 行）。
        @required
        what: String

        /// 長さ（分）。
        @required
        minutes: Integer

        /// 軽い割り当てで流せる形だと、頼む側が命令の字から確かめた。
        light: Boolean

        kinds: Kinds

        runs: Integer

        per30: Integer

        @required
        lines: Lines

        /// 頼む者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        outcome: AskOutcome

        @required
        ask: Ask

        /// 置いた割り当て（`placed` の時）。
        permit: Permit

        /// 列の前で待っている頼みの数（`waiting`・`keeper` の時）。環境の受け持ちの判じを待つ頼みは、数えない。
        ahead: Integer

        /// 重なる割り当て（`hold` が `busy`・`pairLoad` の時）。
        @required
        holding: Permits

        /// 同じ長さの割り当てが入る、いちばん早い始まり（`hold` が `busy` の時）。
        free: DateTime

        /// 判じた時の今。
        @required
        now: DateTime
    }

    errors: [
        ValidationException
        LinesMismatch
        ManualMode
    ]
}

/// 待っている頼みを取り下げる。置いた後の頼みは取り下げない（割り当ては `RemovePermit` で消す）。
@http(method: "POST", uri: "/asks/{id}/withdraw")
@tags(["頼みの列"])
operation WithdrawAsk {
    input := {
        @required
        @httpLabel
        id: String

        /// 取り下げる者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        /// この呼びで取り下げた（待っていない頼み・知らない id なら偽）。
        @required
        withdrawn: Boolean

        /// 頼みの今（知らない id なら無い）。
        ask: Ask
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

/// 列で待っている頼み。頼んだ順。
@readonly
@http(method: "GET", uri: "/asks")
@tags(["頼みの列"])
operation ListAsks {
    input := {}

    output := {
        @required
        asks: Asks

        @required
        now: DateTime
    }
}

/// 自動で割り当ててよい範囲と、自動を効かせているか。範囲をまだ置いていなければ、初めの値を返す。
@readonly
@http(method: "GET", uri: "/scope")
@tags(["頼みの列"])
operation GetScope {
    input := {}

    output := {
        @required
        scope: Scope

        /// 自動を効かせているか。初めは止めたまま。
        @required
        auto: Boolean
    }
}

/// 範囲を置く（環境の受け持ちの操作）。
@idempotent
@http(method: "PUT", uri: "/scope")
@tags(["頼みの列"])
operation PutScope {
    input := {
        @required
        scope: Scope

        /// 置く者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        scope: Scope
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

/// 自動を止める・戻す（環境の受け持ちの操作）。止めている間は、範囲の内の頼みも受け持ちの判じに回す。
/// 戻す時に、止めている事だけを訳に受け持ちへ回した頼み（`hold` が `autoOff`）は、列から外す。
@idempotent
@http(method: "PUT", uri: "/auto")
@tags(["頼みの列"])
operation SetAuto {
    input := {
        /// 効かせるなら真、止めるなら偽。
        @required
        on: Boolean

        /// 替える者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        auto: Boolean
    }

    errors: [
        ValidationException
        ManualMode
    ]
}

// ---- 手の道の間 ----

/// 「手の道の間」か。
@readonly
@http(method: "GET", uri: "/manual")
@tags(["手の道の間"])
operation GetManual {
    input := {}

    output := {
        @required
        manual: Boolean
    }
}

/// 「手の道の間」にする・外す（環境の受け持ちの操作）。
///
/// - 「手の道の間」は、判じを host の file の仕組み（手の道）へ切り替えている間。この間、resource-scheduler は
///   割り当ても回も頼みも書かない: 書く操作は、この操作と、判じないで入れる `ImportRecords` のほか全て 409 `ManualMode` で
///   断る。読む操作は応える。
/// - 状態は DB に持つ。止めて起こし直しても、外すまで「手の道の間」のまま。
/// - 書く操作と入れ違わない（書く接続は 1 本。この操作が済んだ後に、書き込みは起きない）。
@idempotent
@http(method: "PUT", uri: "/manual")
@tags(["手の道の間"])
operation SetManual {
    input := {
        /// 「手の道の間」にするなら真、外すなら偽。
        @required
        on: Boolean

        /// 替える者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        @required
        manual: Boolean

        /// 替える前の状態。
        @required
        was: Boolean
    }

    errors: [
        ValidationException
    ]
}

// ---- 記録をまとめて出す・判じないで入れる ----

/// 判じないで入れる割り当ての記録（host の file の仕組みが書いた割り当て）。
/// 同じ Key・同じ始まり（秒まで）の割り当てを、同じ割り当てと見る。
structure PermitRecord {
    @required
    key: String

    @required
    project: String

    @required
    what: String

    @required
    from: DateTime

    @required
    until: DateTime

    light: Boolean

    raw: Boolean

    holdsPushes: Boolean

    kinds: Kinds

    runs: Integer

    per30: Integer

    /// 消した時刻（消した割り当ての記録）。`removedHow` と一緒に書く。
    removed: DateTime

    removedHow: RemoveHow
}

list PermitRecords {
    member: PermitRecord
}

/// 判じないで入れる回の記録（host の file の仕組みが書いた回）。同じ `id` の回を、同じ回と見る。
structure RunRecord {
    /// 回の id（英数字と `-` の 8 字から 64 字）。
    @required
    id: String

    @required
    key: String

    @required
    project: String

    role: String

    /// 種（cargo・vitest などのほか、撮りの `shot` も書ける）。
    @required
    kind: String

    @required
    mode: RunMode

    /// 始まり。
    @required
    at: DateTime

    /// 割り当ての始まり。`mode` が `permit`・`raw` の回に要る（Key と始まりの合う割り当てに結ぶ）。
    permitFrom: DateTime

    light: Boolean

    @required
    worktree: String

    /// 無ければ `worktree` と同じ。
    realWorktree: String

    repo: String

    @required
    dir: String

    @required
    shape: String

    /// 無ければ空。
    print: String

    target: String

    @required
    command: String

    /// 無ければ 0。
    load1: Double

    pid: Long

    pidStarted: String

    idle: Boolean

    /// 最後の心拍。
    beat: DateTime

    /// 終わり（終わった回の記録）。
    ended: DateTime

    /// 無ければ `end`。
    endedHow: RunEndedHow

    seconds: Double

    status: Integer

    signal: String

    stopped: String

    stuck: Boolean

    built: Double
}

list RunRecords {
    member: RunRecord
}

/// 今効いている・先の割り当てと、流れている回を、同じ時点で読む。
///
/// 手の道へ切り替える時に、host の file に置く元（`SetManual` で「手の道の間」にした後に読む）。
/// 中身は `ListPermits`・`ListRuns` と同じ。
@readonly
@http(method: "GET", uri: "/records")
@tags(["記録"])
operation ExportRecords {
    input := {}

    output := {
        /// 「手の道の間」か。
        @required
        manual: Boolean

        @required
        permits: Permits

        @required
        runs: Runs

        @required
        now: DateTime
    }
}

/// 割り当てと回の記録を、判じないで入れる（host の file の仕組みが書いた物）。
///
/// - 受けるのは「手の道の間」だけ（写しの送りと、手の道から戻す時）。「手の道の間」でなければ 409 `NotManualMode`。
///   ただし、push の確かめの回（`mode` が `push`）と、素で打つ印の割り当てで守りが通した回（`mode` が `raw`）だけの
///   呼びは、いつでも受ける（どちらも host が判じて流し、後から入れる。流れている回にも、長さの覚えにも入らない。
///   素の回は、割り当ての回数にだけ数える）。
/// - 重なり・回数・load は見ない。線の値の組も照らさない。
/// - 同じ記録を 2 度入れても、行は増えない。割り当ては、Key と始まりの合う、まだ消していない行を記録の中身に
///   替える（消した時刻が在れば、消した事にする）。消した記録は、消した時刻も同じ行が在れば、もう入っている。
///   始まる前に取り消した（`cancel`）後に同じ Key・同じ始まりで置き直した割り当ては、新しい行。始まってから終えた
///   （`end`）割り当てと同じ Key・同じ始まりの記録は、遅れて届いた古い記録として受け流す。
///   回は、同じ `id` の行に、心拍と終わりを足す。終わった回は替えない。Key か `mode` の違う同じ `id` は 400
///   （push の回の記録で、割り当ての内の回を替えさせない）。
/// - `replacePermits` が真なら、`permits` を「`ExportRecords` が出す割り当ての全て」（今効いている・先の割り当てと、
///   いつまでを過ぎても空けていない割り当て）として扱い、並べなかった割り当てを消した事にする
///   （始まっていれば `end`、まだなら `cancel`）。手の道から戻す時に使う。
/// - `permits` を先に、`runs` を後に入れる。どれか 1 つでも入れられなければ、何も入れない（400）。
@http(method: "POST", uri: "/records")
@tags(["記録"])
operation ImportRecords {
    input := {
        permits: PermitRecords

        replacePermits: Boolean

        runs: RunRecords

        /// 入れる者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        /// 入れた時に「手の道の間」だったか。
        @required
        manual: Boolean

        /// 新しく足した割り当ての数。
        @required
        permitsAdded: Integer

        /// 前から在った割り当ての数（中身は記録に合わせた）。
        @required
        permitsKnown: Integer

        /// `replacePermits` で消した事にした割り当ての数。
        @required
        permitsRemoved: Integer

        /// 新しく足した回の数。
        @required
        runsAdded: Integer

        /// 前から在った回の数。
        @required
        runsKnown: Integer

        @required
        now: DateTime
    }

    errors: [
        ValidationException
        NotManualMode
    ]
}

// ---- 手の道の頼みと答えの記録・過ぎた記録を読む・自動の判じを流し直す ----

/// 手の道の頼みの記録（host の頼む命令が残した 1 行）。同じ `id` の頼みを、同じ頼みと見る。
structure HandAsk {
    /// 頼みの id（英数字と `-` の 8 字から 64 字）。
    @required
    id: String

    /// 頼んだ時刻。
    @required
    at: DateTime

    @required
    key: String

    @required
    project: String

    /// 何を流すか（頼んだ者の字。1 行）。
    @required
    what: String

    /// 頼んだ長さ（分）。
    @required
    minutes: Integer

    /// 頼んだ時の 1 分の load。
    load1: Double
}

list HandAsks {
    member: HandAsk
}

/// 手の道の答えの形（環境の受け持ちが、host の命令で出した答え）。
enum HandAnswerHow {
    /// 今からの割り当てを置いた。
    PERMIT = "permit"

    /// 先の割り当てを置いた。
    AHEAD = "ahead"

    /// 待たせた（割り当てを置かない。頼み直す時刻を答えた）。
    HOLD = "hold"

    /// 時刻の重なる割り当てが在って、置かなかった。
    BUSY = "busy"

    /// load が高くて、置かなかった。
    LOAD = "load"
}

/// 手の道の答えの記録（host の命令が残した 1 行）。同じ Key・同じ時刻（ミリ秒まで）・同じ形の答えを、同じ答えと見る。
structure HandAnswer {
    /// 答えた時刻。
    @required
    at: DateTime

    @required
    key: String

    @required
    project: String

    @required
    how: HandAnswerHow

    /// 結んだ頼みの id（頼まれずに置いた割り当ての答えには無い）。
    ask: String

    /// 何を流すか（答えた者の字。1 行）。
    @required
    what: String

    /// 答えた時の 1 分の load。
    load1: Double

    /// 置いた・置こうとした長さ（分）。
    minutes: Integer

    /// 置いた割り当ての始まり（`permit`・`ahead`）。`permitUntil` と一緒に書く。
    permitFrom: DateTime

    /// 置いた割り当てのいつまで。
    permitUntil: DateTime

    /// 置いた割り当てが、軽い割り当てか。
    light: Boolean

    raw: Boolean

    holdsPushes: Boolean

    /// 置いた割り当ての種。
    kinds: Kinds

    runs: Integer

    per30: Integer

    /// 頼み直す時刻（`hold`・`busy`・`load`）。
    retry: DateTime

    /// 重なった割り当ての数（`busy`）。
    holding: Integer
}

list HandAnswers {
    member: HandAnswer
}

/// 手の道の頼みと答えの記録を、判じないで入れる（host の file の仕組みが残した物）。
///
/// - 割り当ての判じには使わない（割り当てと回の表には触れない）ので、「手の道の間」でなくても受ける。
/// - 同じ記録を 2 度入れても、行は増えない（頼みは `id`、答えは Key・時刻・形）。同じ `id` で Key の違う頼みは 400。
/// - `asks` を先に、`answers` を後に入れる。どれか 1 つでも入れられなければ、何も入れない（400）。
/// - 答えの `ask` は、入っていない頼みの id でもよい（頼みの行が刈られた後の答え）。
@http(method: "POST", uri: "/records/asks")
@tags(["記録"])
operation ImportHandAsks {
    input := {
        asks: HandAsks

        answers: HandAnswers

        /// 入れる者の名（記録に残す）。
        @required
        by: String
    }

    output := {
        /// 新しく足した頼みの数。
        @required
        asksAdded: Integer

        /// 前から在った頼みの数。
        @required
        asksKnown: Integer

        /// 新しく足した答えの数。
        @required
        answersAdded: Integer

        /// 前から在った答えの数。
        @required
        answersKnown: Integer

        @required
        now: DateTime
    }

    errors: [
        ValidationException
    ]
}

/// 過ぎた記録も含めて、割り当てと回を読む（消した割り当て・終わった回も出す）。
///
/// - 割り当ては、始まりからいつまでの間が、`from` から `until` の間と重なる物（消した物は、`removed`・`removedHow` が付く）。
/// - 回は、始まりが `from` 以上・`until` より前の物。
/// - `from` から `until` は 24 時間まで（越えれば 400）。長い間を読む時は、分けて呼ぶ。
/// - 形は `ImportRecords` に入れる記録と同じ（host の file の記録と、行ごとに突き合わせるため）。
@readonly
@http(method: "GET", uri: "/records/history")
@tags(["記録"])
operation ListHistory {
    input := {
        @required
        @httpQuery("from")
        from: DateTime

        @required
        @httpQuery("until")
        until: DateTime
    }

    output := {
        @required
        permits: PermitRecords

        @required
        runs: RunRecords

        @required
        now: DateTime
    }

    errors: [
        ValidationException
    ]
}

/// 手の道の頼み 1 つに、自動の判じを流し直した結果。
structure HandReplay {
    @required
    ask: HandAsk

    /// 結んだ手の道の答え（割り当てを置いた答えが在ればそれ、無ければいちばん新しい答え）。無ければ、まだ答えが入っていない。
    answer: HandAnswer

    /// 自動の判じ。`placed` は置けた・`waiting` は列で待たせた・`keeper` は環境の受け持ちの判じへ回した。
    @required
    outcome: AskOutcome

    /// 置かなかった訳。
    hold: HoldReason

    /// 範囲の外になる訳。
    outside: OutsideReasons

    /// 自動が置いた割り当ての始まり（`placed`）。
    from: DateTime

    /// 自動が置いた割り当てのいつまで。
    until: DateTime

    /// 判じに使った、頼んだ時に空けていなかった割り当ての数。
    @required
    holding: Integer
}

list HandReplays {
    member: HandReplay
}

/// 入れてある手の道の頼みに、自動の判じ（範囲の門と、割り当ての重なり）を流し直して、自動なら何と答えたかを出す。何も書かない。
///
/// - 頼んだ時刻が `from` 以上・`until` より前の頼みを、頼んだ順に出す（24 時間まで。越えれば 400）。
/// - 頼みの形（軽い割り当てか・種・回数）は、結んだ答えが置いた割り当ての形を使う。割り当てを置いた答えが無い頼みは、
///   軽い割り当てで流せる形と確かめられないので、範囲の外（`notLight`）にする。
/// - 判じに使う物: 頼んだ時の load（記録の `load1`。無ければ `metrics` で待たせる）・今の範囲・渡された線の値・
///   頼んだ時に空けていなかった割り当て（置いた時刻が頼んだ時刻より前で、その時に消していない・いつまでが過ぎていない物。
///   置いた時刻は、Key と始まりの合う手の道の答えの時刻。答えが入っていない割り当ては、DB に書いた時刻）。
/// - 記録から決まらない物は、次のように置く（結果を読む時に差し引く）: 自動は効いている・見回りは新しい・列の前には誰も居ない・
///   いつまでの後に空けない時刻は見ない。
@http(method: "POST", uri: "/records/asks/replay")
@tags(["記録"])
operation ReplayHandAsks {
    input := {
        @required
        from: DateTime

        @required
        until: DateTime

        /// 判じに使う線の値の組（呼ぶ側が持つ物。覚えている組とは照らさず、覚えもしない）。
        @required
        lines: Lines
    }

    output := {
        @required
        items: HandReplays

        /// 判じに使った範囲。
        @required
        scope: Scope

        @required
        now: DateTime
    }

    errors: [
        ValidationException
    ]
}
