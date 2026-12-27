$version: "2"

// local-issues の API の定義。server の骨（crates/local-issues-sdk/）を、ここから ci/gen.sh で作る。
// 呼ぶ側（roster）の client は、roster の cli/gen/gen.sh が、release の tag のこの定義から作る。
// 形の決まり（並び・ページ・誰が・外へ出す字の当て方）は、各操作の文に書く。
namespace dev.localissues

use aws.protocols#restJson1
use smithy.test#httpRequestTests
use smithy.test#httpResponseTests
use smithy.framework#ValidationException

/// CEO と AI だけが使う、手元の課題の置き場のサーバー。
///
/// - URL は `http://127.0.0.1:8811/`。
/// - 受けるのは、`Host` が 127.0.0.1・localhost の要求だけ。`Origin` の付いた書く要求も断る（どちらも 403）。
/// - 本文を読めない時は、どの操作も 400（型は `SerializationException`）。
/// - 本文は 4 MiB まで（413）。5 秒で答えられなければ 503。
/// - 誤りの答えは、header `X-Amzn-Errortype` に型の名、本文に `{"message": …}`。
/// - 課題の番号は `local-<数>`。受ける時は大文字・小文字を問わず、返す時はいつも小文字。
/// - 書く操作の `actor` は、書いた人の名（roster が送る CEO・メンバーのセッションの名）。local-issues は名を確かめない
///   （CEO だけに許す操作の見分けは roster がする）。
/// - local-issues は外（Jira・GitHub）へつながらない。外の課題の写しは roster が読んで送る（`PutExternalRef`・`SyncCounterpart`）。
/// - 対の課題: Jira・GitHub の共有の課題 1 つに、ローカルの課題 1 つを対にする（`counterpart`）。正本は Jira・GitHub で、
///   対の課題の題と状態は roster の読み直し（`SyncCounterpart`）が書く（`UpdateIssue` では替えない）。
/// - 子の課題: ローカルの課題は、ローカルの課題 1 つを親に持てる（`parent`）。親が済んでも子は閉じない。
@restJson1
@title("local-issues")
service LocalIssues {
    version: "2026-12-26"
    operations: [
        GetHealth
        CreateIssue
        GetIssue
        ListIssues
        UpdateIssue
        LinkIssue
        UnlinkIssue
        RaiseIssue
        LowerIssue
        PairIssue
        PutExternalRef
        SyncCounterpart
        CheckOutbound
        GetAllowedOwners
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

/// 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
@pattern("^[Ll][Oo][Cc][Aa][Ll]-[1-9][0-9]{0,15}$")
string IssueKey

/// 書いた人の名。
@length(min: 1, max: 100)
string Actor

/// 課題の題。前後の空白だけの題は受けない（400）。
@length(min: 1, max: 200)
string Title

/// 課題の本文（Markdown の字。local-issues は読まない）。
@length(max: 100000)
string Body

/// 課題の状態: `todo`（未着手）・`in_progress`（進行中）・`waiting`（待ち）・`done`（済み）。
@pattern("^(todo|in_progress|waiting|done)$")
string Status

/// 結びの種類: `related`（関わる）・`part_of`（分けた一部）・`blocked_by`（待たされる）。
@pattern("^(related|part_of|blocked_by)$")
string LinkKind

/// 結ぶ相手の Key: 別のローカルの課題（`local-3`）・roster の課題（`t-abcd`）・Jira の課題（`ABC-12`）・
/// GitHub の Issue か PR（`owner/repo#12`。owner と repo は小文字に寄せて持つ）。形は server が読む（違えば 400）。
@length(min: 1, max: 200)
string LinkTargetKey

/// 外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`）。形は server が読む（違えば 400）。
@length(min: 1, max: 200)
string ExternalKey

/// CEO の言葉・訳。
@length(min: 1, max: 2000)
string Words

/// 外の課題の題（写しの題）。課題の題は 200 字までなので、対の課題の題には頭の 200 字を入れる（写しには全部）。
@length(min: 1, max: 1000)
string CopyTitle

/// 外の課題の URL（`https://` で始まる物だけ。形は server が読む）。
@length(min: 1, max: 2000)
string CopyUrl

/// 外の道具の状態の字（そのまま）。
@length(min: 1, max: 100)
string CopyState

/// 外の状態の種類（Jira の status category・GitHub の open と closed から roster が決める）:
/// `todo`（未着手）・`in_progress`（進行中）・`done`（済み）。
@pattern("^(todo|in_progress|done)$")
string CounterpartCategory

/// 読めない対を済みにする訳。
@length(min: 1, max: 500)
string Note

/// 1 ページの数（1〜100。既定 50）。
@range(min: 1, max: 100)
integer MaxResults

/// 次のページの印（前の答えの物をそのまま渡す。形は決めない）。
@length(min: 1, max: 200)
string NextToken

/// 待ちの長さと種類（先回りして片付けられる課題の、待つ物）。
structure ExpectedWait {
    /// 待つ物: `build`（compile・image の build）か `deploy`（置く・起こし直す）。
    @required
    @pattern("^(build|deploy)$")
    kind: String

    /// 待つ長さの見込み（分。1〜1440）。
    @required
    @range(min: 1, max: 1440)
    minutes: Integer
}

/// 上げた印（CEO が、先に始める物として指した）。
structure Raise {
    /// 上げた時刻。
    @required
    at: DateTime

    /// 上げた人。
    @required
    by: String

    /// CEO の言葉（そのまま）。
    @required
    words: String

    /// 訳（任意）。
    reason: String
}

/// 外の課題の写し（Key・URL・題・状態だけ。本文・コメントは持たない）。
structure ExternalRef {
    /// Key（GitHub は小文字に寄せた形）。
    @required
    key: String

    /// 道具: `jira` か `github`（Key の形で決まる）。
    @required
    tool: String

    /// 外の課題の URL（`https://`）。
    @required
    url: String

    /// 外の課題の題（写した時の物）。
    @required
    title: String

    /// 外の道具の状態の字（そのまま）。
    @required
    state: String

    /// 写した時刻。
    @required
    copiedAt: DateTime
}

/// 課題から相手への結び。
structure Link {
    /// 相手の Key（読んで整えた形。ローカルの番号は小文字、GitHub は小文字に寄せる）。
    @required
    target: String

    /// 種類（`related`・`part_of`・`blocked_by`）。
    @required
    kind: String

    /// 相手が外の課題で、写しが在る時の写し。
    ref: ExternalRef
}

list Links {
    member: Link
}

/// 課題の欄（本文を除く）。
@mixin
structure IssueFields {
    /// 番号（`local-12`。いつも小文字）。
    @required
    key: String

    /// 題。
    @required
    title: String

    /// 状態（`todo`・`in_progress`・`waiting`・`done`）。
    @required
    status: String

    /// 作った時刻。
    @required
    createdAt: DateTime

    /// 作った人。
    @required
    createdBy: String

    /// 終わりに変えた時刻（結ぶ・外す・上げる・下げるも変えたに数える）。
    @required
    updatedAt: DateTime

    /// 終わりに変えた人。
    @required
    updatedBy: String

    /// 上げた印。無ければ欄ごと無い。
    raised: Raise

    /// 待ちの長さと種類。無ければ欄ごと無い。
    expectedWait: ExpectedWait

    /// 対の外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`。GitHub は小文字に寄せた形）。対でなければ欄ごと無い。
    counterpart: String

    /// 対の外の課題の写し（写しが在る時だけ）。
    counterpartRef: ExternalRef

    /// 対の外の課題を roster が読めないと書いた時刻（読めない間の初めの時刻。読めれば欄ごと無くなる）。
    counterpartLostAt: DateTime

    /// 親の課題の番号（`local-12`）。無ければ欄ごと無い。
    parent: String

    /// 結び（相手の Key の順）。
    @required
    links: Links
}

/// 課題 1 つ（本文つき）。
structure Issue with [IssueFields] {
    /// 本文。
    @required
    body: String
}

/// 一覧の課題（本文は無い。本文は `GetIssue` で読む）。
structure IssueSummary with [IssueFields] {}

list IssueSummaries {
    member: IssueSummary
}

list OwnerNames {
    member: OwnerName
}

/// GitHub の owner の名（英数字と `-`・`_`。39 字まで）。形は server も読む。
@length(min: 1, max: 39)
string OwnerName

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

/// 名指した課題が無い。
@error("client")
@httpError(404)
structure NotFound {
    @required
    message: String
}

/// 同じ外の課題の対が、もう在る（対は外の課題 1 つに 1 つ）。`PairIssue` では、名指した課題がもう別の対を持つ時も。
/// 送り直した `CreateIssue` もこれで返るので、`key` の課題を使う（2 つ作らない）。
@error("client")
@httpError(409)
structure CounterpartExists {
    @required
    message: String

    /// 在る課題の番号（`local-12`）。
    @required
    key: String
}

/// server の中で失敗した。訳は server の記録に書き、答えの `message` は決まった字にする。
@error("server")
@httpError(500)
structure InternalError {
    @required
    message: String
}

/// 混んでいる・時間がかかりすぎた。少し待って送り直す。
///
/// 書く操作の時間切れは、待つのをやめただけで、書き込みは終わりまで走る（書けたか分からない）。送り直す前に読んで確かめる:
/// `CreateIssue` は送り直すと同じ課題が 2 つできうる（`ListIssues` で在るかを見る。`counterpart` を付けた時は、2 度目が 409
/// `CounterpartExists` で在る番号を返す）。`UnlinkIssue` は、外れていれば 2 度目が 404。
@error("server")
@httpError(503)
@retryable
structure Unavailable {
    @required
    message: String
}

// ---- 動いているか ----

/// 動いているかと、local-issues の今の時刻。
// 試験の例の id は、ほかの repo の定義と 1 度に build する所（roster の cli/gen）で重ならないよう、頭に LocalIssues を付ける。
@readonly
@http(method: "GET", uri: "/healthz")
@httpRequestTests([
    {
        id: "LocalIssuesGetHealthRequest"
        documentation: "本文も引数も無い"
        protocol: restJson1
        method: "GET"
        uri: "/healthz"
    }
])
@httpResponseTests([
    {
        id: "LocalIssuesGetHealthResponse"
        documentation: "状態・バージョン・今の時刻を返す"
        protocol: restJson1
        code: 200
        headers: { "Content-Type": "application/json" }
        body: """
            {"status":"ok","version":"0.1.0","now":"2026-12-26T00:00:00Z"}"""
        bodyMediaType: "application/json"
        params: { status: "ok", version: "0.1.0", now: 1798243200 }
    }
])
@tags(["動いているか"])
operation GetHealth {
    input := {}

    output := {
        /// いつも `ok`。
        @required
        status: String

        /// local-issues のバージョン。
        @required
        version: String

        /// local-issues の今の時刻。
        @required
        now: DateTime
    }
}

// ---- 課題 ----

/// 課題を 1 つ足す。番号は server が採る（同時に足しても重ならない。消した番号も使い直さない）。
///
/// - `counterpart` を付けると、その外の課題の対として作る。同じ外の課題の対が在れば 409 `CounterpartExists`（在る番号を返す）。
///   `title` は 200 字までなので、外の課題の題が長ければ、送る側が頭の 200 字に切って送る（`PairIssue`・`SyncCounterpart` が
///   写しの題から作る対の題と同じ字になり、`CheckOutbound` が写しの題と同じと見る）。
/// - `parent` は在るローカルの課題だけ（無ければ 400）。
@http(method: "POST", uri: "/issues", code: 201)
@httpRequestTests([
    {
        id: "LocalIssuesCreateIssueRequest"
        documentation: "題と書いた人。状態の既定は todo"
        protocol: restJson1
        method: "POST"
        uri: "/issues"
        headers: { "Content-Type": "application/json" }
        body: """
            {"title":"作り物の課題","actor":"example-actor"}"""
        bodyMediaType: "application/json"
        params: { title: "作り物の課題", actor: "example-actor" }
    }
])
@tags(["課題"])
operation CreateIssue {
    input := {
        @required
        title: Title

        body: Body

        /// 状態（既定は `todo`）。
        status: Status

        expectedWait: ExpectedWait

        /// 対にする外の課題の Key。
        counterpart: ExternalKey

        /// 親の課題。
        parent: IssueKey

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        CounterpartExists
    ]
}

/// 課題を 1 つ読む（本文・結び・結んだ外の課題の写しつき）。
@readonly
@http(method: "GET", uri: "/issues/{key}")
@tags(["課題"])
operation GetIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 課題の一覧（本文は無い）。
///
/// - 並び: 上げた印のある課題を、上げた時刻の新しい順に頭へ。その後に残りを作った順（番号の小さい順）。読む側は並べ替えない。
/// - 絞り: `status`（状態）・`linkedTo`（その相手に結んだ課題。外の課題から、結んだローカルの課題を引く）・
///   `parent`（その課題の子）・`counterpart`（その外の課題の対）・`hasCounterpart`（対か、対でないか）。いくつも送ると、みなに合う課題。
/// - `nextToken` は、同じ絞りの前の答えの物を渡す（読めなければ 400）。
@readonly
@paginated(inputToken: "nextToken", outputToken: "nextToken", pageSize: "maxResults", items: "issues")
@http(method: "GET", uri: "/issues")
@httpRequestTests([
    {
        id: "LocalIssuesListIssuesRequest"
        documentation: "絞りとページは query"
        protocol: restJson1
        method: "GET"
        uri: "/issues"
        queryParams: [
            "status=todo"
            "linkedTo=EXAMPLE-1"
            "maxResults=10"
        ]
        params: { status: "todo", linkedTo: "EXAMPLE-1", maxResults: 10 }
    }
    {
        id: "LocalIssuesListIssuesCounterpartRequest"
        documentation: "親・対・対かの絞りも query"
        protocol: restJson1
        method: "GET"
        uri: "/issues"
        queryParams: [
            "parent=local-1"
            "counterpart=EXAMPLE-1"
            "hasCounterpart=true"
            "maxResults=10"
        ]
        params: { parent: "local-1", counterpart: "EXAMPLE-1", hasCounterpart: true, maxResults: 10 }
    }
])
@tags(["課題"])
operation ListIssues {
    input := {
        @httpQuery("status")
        status: Status

        @httpQuery("linkedTo")
        linkedTo: LinkTargetKey

        @httpQuery("parent")
        parent: IssueKey

        @httpQuery("counterpart")
        counterpart: ExternalKey

        @httpQuery("hasCounterpart")
        hasCounterpart: Boolean

        @httpQuery("maxResults")
        maxResults: MaxResults

        @httpQuery("nextToken")
        nextToken: NextToken
    }

    output := {
        @required
        issues: IssueSummaries

        /// 次のページが在る時だけ。
        nextToken: NextToken
    }

    errors: [
        ValidationException
    ]
}

/// 課題の題・本文・状態・待ち・親を変える。送った欄だけを変える（1 つも無ければ 400）。
/// 待ちを外すのは `clearExpectedWait: true`（`expectedWait` と一緒に送ると 400）。親を外すのは `clearParent: true`（`parent` と一緒に送ると 400）。
///
/// - 親: 在るローカルの課題 1 つ。無い課題・自分・自分を祖先に持つ課題（輪）は 400。
/// - 対の課題（`counterpart` を持つ）の題と状態は替えない（400。正本は Jira・GitHub で、題と状態は roster の読み直しが書く）。
///   ただし読めない印（`counterpartLostAt`）の付いた対だけは、`note`（訳）を添えて状態を `done` にできる。
///   `note` は本文の終わりに 1 行足す（`済みにした訳（<書いた人>・<時刻>）: <note>`）。ほかの時に `note` を送ると 400。
@idempotent
@http(method: "PATCH", uri: "/issues/{key}")
@tags(["課題"])
operation UpdateIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        title: Title

        body: Body

        status: Status

        expectedWait: ExpectedWait

        clearExpectedWait: Boolean

        /// 親の課題。
        parent: IssueKey

        clearParent: Boolean

        /// 読めない対を `done` にする時の訳。
        note: Note

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 課題を相手に結ぶ（同じ相手・同じ種類の結びが在れば、そのまま返す）。相手がローカルの課題なら、在る課題だけ（自分は結べない）。
/// ローカルの課題どうしの `part_of` は 400（親（`parent`）を使う。前から在る結びはそのまま）。
@idempotent
@http(method: "PUT", uri: "/issues/{key}/links")
@tags(["結び"])
operation LinkIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        @required
        target: LinkTargetKey

        @required
        kind: LinkKind

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 結びを外す（無ければ 404）。
@idempotent
@http(method: "POST", uri: "/issues/{key}/unlink")
@tags(["結び"])
operation UnlinkIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        @required
        target: LinkTargetKey

        @required
        kind: LinkKind

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 上げた印を付ける（CEO が、先に始める物として指した。付いていれば、時刻・誰・言葉を新しくする）。
/// CEO だけに許すのは roster の見分け（local-issues は誰かを確かめない）。
@idempotent
@http(method: "POST", uri: "/issues/{key}/raise")
@tags(["上げた印"])
operation RaiseIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        @required
        words: Words

        reason: Words

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 上げた印を外す（無ければ、そのまま返す）。
@idempotent
@http(method: "POST", uri: "/issues/{key}/lower")
@tags(["上げた印"])
operation LowerIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
    ]
}

/// 在る課題を、外の課題の対にする（個人の課題が先に在った時）。課題の題を写しの題（頭の 200 字）に替える。子はそのまま。
///
/// - 名指した課題がもう別の外の課題の対なら 409 `CounterpartExists`（`key` は名指した課題）。同じ外の課題なら、題だけを替える。
/// - 同じ外の課題の対が別に在れば 409 `CounterpartExists`（`key` はその課題）。
/// - 写し（URL・状態）はここでは書かない（`SyncCounterpart` か `PutExternalRef` で書く）。
@idempotent
@http(method: "PUT", uri: "/issues/{key}/counterpart")
@httpRequestTests([
    {
        id: "LocalIssuesPairIssueRequest"
        documentation: "対の Key と写しの題は本文"
        protocol: restJson1
        method: "PUT"
        uri: "/issues/local-1/counterpart"
        headers: { "Content-Type": "application/json" }
        body: """
            {"counterpart":"EXAMPLE-1","title":"作り物の外の課題","actor":"example-actor"}"""
        bodyMediaType: "application/json"
        params: { key: "local-1", counterpart: "EXAMPLE-1", title: "作り物の外の課題", actor: "example-actor" }
    }
])
@tags(["課題"])
operation PairIssue {
    input := {
        @required
        @httpLabel
        key: IssueKey

        /// 対にする外の課題の Key。
        @required
        counterpart: ExternalKey

        /// 写しの題（対にした課題の題をこれに替える）。
        @required
        title: CopyTitle

        @required
        actor: Actor
    }

    output := {
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
        CounterpartExists
    ]
}

// ---- 外の課題の写し ----

/// roster が読んだ外の課題の写しを入れる（在れば書き替える）。受けるのは Key・URL・題・状態だけ。
/// 道具は Key の形で決まり、GitHub の Key は小文字に寄せる。URL は `https://` で始まる物だけ。
@idempotent
@http(method: "PUT", uri: "/external-refs")
@tags(["外の課題の写し"])
operation PutExternalRef {
    input := {
        @required
        key: ExternalKey

        @required
        @length(min: 1, max: 2000)
        url: String

        @required
        @length(min: 1, max: 1000)
        title: String

        @required
        @length(min: 1, max: 100)
        state: String
    }

    output := {
        @required
        ref: ExternalRef
    }

    errors: [
        ValidationException
    ]
}

/// roster が読んだ対の外の課題を書く。1 つの transaction で、写し（`PutExternalRef` と同じ）と、対の課題の題・状態・読めない印を書く。
///
/// - 対の課題（`counterpart` の対）が無ければ 404。
/// - 題: 対の課題の題を `title`（頭の 200 字）に替える（前後の空白は除く。写しにも同じ字を入れる）。
/// - 状態: `category` から（`todo`→`todo`・`in_progress`→`in_progress`・`done`→`done`）。`category` が無いか `lost: true` なら替えない
///   （読めない間は、`UpdateIssue` で訳を添えて閉じた状態を保つ）。
/// - `lost: true` なら読めない印（`counterpartLostAt`）を付ける（付いていれば初めの時刻のまま）。`lost` が無いか false なら外す。
///   読めない時も `url`・`title`・`state` は要る（前に読んだ写し（`counterpartRef`）をそのまま送る。送った物を書く）。
/// - `movedTo`（外の課題が移った先）があれば、対の Key と写しの Key を `movedTo` に替える（`url`・`title`・`state` は移った先の物。
///   前の Key の写しは消す。結びの相手の Key は替えない）。移った先の対が別に在れば 409 `CounterpartExists`。
/// - 何も替わらなければ、課題の変えた時刻は替えない（写した時刻は新しくする）。
@idempotent
@http(method: "PUT", uri: "/counterparts")
@httpRequestTests([
    {
        id: "LocalIssuesSyncCounterpartRequest"
        documentation: "Key（/・# を持つ）は本文"
        protocol: restJson1
        method: "PUT"
        uri: "/counterparts"
        headers: { "Content-Type": "application/json" }
        body: """
            {"counterpart":"example/repo#1","url":"https://example.com/1","title":"作り物の外の課題","state":"open","category":"todo","actor":"example-actor"}"""
        bodyMediaType: "application/json"
        params: {
            counterpart: "example/repo#1"
            url: "https://example.com/1"
            title: "作り物の外の課題"
            state: "open"
            category: "todo"
            actor: "example-actor"
        }
    }
])
@tags(["外の課題の写し"])
operation SyncCounterpart {
    input := {
        /// 対の外の課題の Key（今、対が持つ Key）。
        @required
        counterpart: ExternalKey

        @required
        url: CopyUrl

        @required
        title: CopyTitle

        @required
        state: CopyState

        /// 外の状態の種類。無ければ対の課題の状態を替えない。
        category: CounterpartCategory

        /// roster が外の課題を読めなかった。
        lost: Boolean

        /// 外の課題が移った先の Key。
        movedTo: ExternalKey

        @required
        actor: Actor
    }

    output := {
        /// 書いた後の対の課題。
        @required
        issue: Issue
    }

    errors: [
        ValidationException
        NotFound
        CounterpartExists
    ]
}

// ---- 外へ出す字の当て ----

/// 外へ出す字が、ローカルの課題を写していないかを当てる（roster の guard と push が呼ぶ）。
///
/// - 当てないのは、的が出してよい owner の repo（`repo` の owner が `GetAllowedOwners` の一覧に在る）の時だけで、`checked` が false。
///   ほかの的（一覧に無い owner の repo・`repo` が無い・`gist: true`）と、一覧が空の時は、いつも当てる。
/// - 当たる物: 字の中の `local-<数>`（大文字・小文字を問わない。在る課題かは問わない）と、8 字以上の課題の題（大文字・小文字を問わない）。
/// - 字は本文で受け、記録にも DB にも残さない。答えも字を返さず、当たった課題の番号だけを返す。
@readonly
@http(method: "POST", uri: "/check-outbound")
@httpRequestTests([
    {
        id: "LocalIssuesCheckOutboundRequest"
        documentation: "字は本文で送る（path・query に置かない）"
        protocol: restJson1
        method: "POST"
        uri: "/check-outbound"
        headers: { "Content-Type": "application/json" }
        body: """
            {"text":"see local-1","repo":"example/repo"}"""
        bodyMediaType: "application/json"
        params: { text: "see local-1", repo: "example/repo" }
    }
])
@tags(["外へ出す字の当て"])
operation CheckOutbound {
    input := {
        /// 外へ出す字（commit の文・PR の本文・コメントなど）。
        @required
        text: String

        /// 的の repo（`owner/repo`。大文字・小文字を問わない）。
        @pattern("^[A-Za-z0-9_-]{1,39}/[A-Za-z0-9._-]{1,100}$")
        repo: String

        /// owner に依らず外へ出る的（gist）。true なら、いつも当てる（`repo` が無い時も当てる）。
        gist: Boolean
    }

    output := {
        /// 当てたか（的が出してよい owner の repo でない時）。
        @required
        checked: Boolean

        /// 出してよい owner の一覧が 1 つ以上在るか（空なら、みなの的に当てる）。
        @required
        allowedSet: Boolean

        /// 当たった物（番号の順）。当てなかった時は空。
        @required
        matches: OutboundMatches
    }

    errors: [
        ValidationException
    ]
}

list OutboundMatches {
    member: OutboundMatch
}

/// 当たった物 1 つ。
structure OutboundMatch {
    /// 課題の番号（`local-12`）。`by` が `number` なら、在る課題とは限らない。
    @required
    key: String

    /// 何で当たったか: `number`（番号の字）か `title`（題の字）。
    @required
    by: String
}

// ---- 設定 ----

/// 出してよい GitHub の owner の一覧を読む（小文字・名の順）。外へ出す字を当てずに通す的（個人の repo の owner など）。
///
/// - この口（host の口）は読むだけ。一覧を書くのは、container の中だけの unix socket（`LOCAL_ISSUES_ADMIN_SOCKET`）と、
///   それへ送る CLI `local-issues-server allowed-owners set <名…>` だけ（AI の session から書けないようにするため）。
/// - 一覧の行がまだ無い時は、起こす時に環境変数 `LOCAL_ISSUES_ALLOWED_OWNERS`（`,` 区切り）の名が入る。
@readonly
@http(method: "GET", uri: "/settings/allowed-owners")
@tags(["設定"])
operation GetAllowedOwners {
    input := {}

    output := {
        @required
        owners: OwnerNames

        /// 一覧を最後に変えた時刻。一覧の行が無ければ欄ごと無い。
        updatedAt: DateTime

        /// 一覧を最後に変えた道: `admin-socket`（container の中の口）か `LOCAL_ISSUES_ALLOWED_OWNERS`（起こす時の初めの値）。
        /// 名乗りでなく道を書く（書いた人は確かめられない）。一覧の行が無ければ欄ごと無い。
        updatedBy: String
    }
}
