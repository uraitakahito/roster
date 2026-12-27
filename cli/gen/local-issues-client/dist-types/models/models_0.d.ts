/**
 * Describes one specific validation failure for an input member.
 * @public
 */
export interface ValidationExceptionField {
    /**
     * A JSONPointer expression to the structure member whose value failed to satisfy the modeled constraints.
     * @public
     */
    path: string | undefined;
    /**
     * A detailed description of the validation failure.
     * @public
     */
    message: string | undefined;
}
/**
 * @public
 */
export interface CheckOutboundInput {
    /**
     * 外へ出す字（commit の文・PR の本文・コメントなど）。
     * @public
     */
    text: string | undefined;
    /**
     * 的の repo（`owner/repo`。大文字・小文字を問わない）。
     * @public
     */
    repo?: string | undefined;
    /**
     * owner に依らず外へ出る的（gist）。true なら、いつも当てる（`repo` が無い時も当てる）。
     * @public
     */
    gist?: boolean | undefined;
}
/**
 * 当たった物 1 つ。
 * @public
 */
export interface OutboundMatch {
    /**
     * 課題の番号（`local-12`）。`by` が `number` なら、在る課題とは限らない。
     * @public
     */
    key: string | undefined;
    /**
     * 何で当たったか: `number`（番号の字）か `title`（題の字）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface CheckOutboundOutput {
    /**
     * 当てたか（的が出してよい owner の repo でない時）。
     * @public
     */
    checked: boolean | undefined;
    /**
     * 出してよい owner の一覧が 1 つ以上在るか（空なら、みなの的に当てる）。
     * @public
     */
    allowedSet: boolean | undefined;
    /**
     * 当たった物（番号の順）。当てなかった時は空。
     * @public
     */
    matches: OutboundMatch[] | undefined;
}
/**
 * 待ちの長さと種類（先回りして片付けられる課題の、待つ物）。
 * @public
 */
export interface ExpectedWait {
    /**
     * 待つ物: `build`（compile・image の build）か `deploy`（置く・起こし直す）。
     * @public
     */
    kind: string | undefined;
    /**
     * 待つ長さの見込み（分。1〜1440）。
     * @public
     */
    minutes: number | undefined;
}
/**
 * @public
 */
export interface CreateIssueInput {
    /**
     * 課題の題。前後の空白だけの題は受けない（400）。
     * @public
     */
    title: string | undefined;
    /**
     * 課題の本文（Markdown の字。local-issues は読まない）。
     * @public
     */
    body?: string | undefined;
    /**
     * 状態（既定は `todo`）。
     * @public
     */
    status?: string | undefined;
    /**
     * 待ちの長さと種類（先回りして片付けられる課題の、待つ物）。
     * @public
     */
    expectedWait?: ExpectedWait | undefined;
    /**
     * 対にする外の課題の Key。
     * @public
     */
    counterpart?: string | undefined;
    /**
     * 親の課題。
     * @public
     */
    parent?: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * 外の課題の写し（Key・URL・題・状態だけ。本文・コメントは持たない）。
 * @public
 */
export interface ExternalRef {
    /**
     * Key（GitHub は小文字に寄せた形）。
     * @public
     */
    key: string | undefined;
    /**
     * 道具: `jira` か `github`（Key の形で決まる）。
     * @public
     */
    tool: string | undefined;
    /**
     * 外の課題の URL（`https://`）。
     * @public
     */
    url: string | undefined;
    /**
     * 外の課題の題（写した時の物）。
     * @public
     */
    title: string | undefined;
    /**
     * 外の道具の状態の字（そのまま）。
     * @public
     */
    state: string | undefined;
    /**
     * 写した時刻。
     * @public
     */
    copiedAt: Date | undefined;
}
/**
 * 課題から相手への結び。
 * @public
 */
export interface Link {
    /**
     * 相手の Key（読んで整えた形。ローカルの番号は小文字、GitHub は小文字に寄せる）。
     * @public
     */
    target: string | undefined;
    /**
     * 種類（`related`・`part_of`・`blocked_by`）。
     * @public
     */
    kind: string | undefined;
    /**
     * 相手が外の課題で、写しが在る時の写し。
     * @public
     */
    ref?: ExternalRef | undefined;
}
/**
 * 上げた印（CEO が、先に始める物として指した）。
 * @public
 */
export interface Raise {
    /**
     * 上げた時刻。
     * @public
     */
    at: Date | undefined;
    /**
     * 上げた人。
     * @public
     */
    by: string | undefined;
    /**
     * CEO の言葉（そのまま）。
     * @public
     */
    words: string | undefined;
    /**
     * 訳（任意）。
     * @public
     */
    reason?: string | undefined;
}
/**
 * 課題 1 つ（本文つき）。
 * @public
 */
export interface Issue {
    /**
     * 番号（`local-12`。いつも小文字）。
     * @public
     */
    key: string | undefined;
    /**
     * 題。
     * @public
     */
    title: string | undefined;
    /**
     * 状態（`todo`・`in_progress`・`waiting`・`done`）。
     * @public
     */
    status: string | undefined;
    /**
     * 作った時刻。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 作った人。
     * @public
     */
    createdBy: string | undefined;
    /**
     * 終わりに変えた時刻（結ぶ・外す・上げる・下げるも変えたに数える）。
     * @public
     */
    updatedAt: Date | undefined;
    /**
     * 終わりに変えた人。
     * @public
     */
    updatedBy: string | undefined;
    /**
     * 上げた印。無ければ欄ごと無い。
     * @public
     */
    raised?: Raise | undefined;
    /**
     * 待ちの長さと種類。無ければ欄ごと無い。
     * @public
     */
    expectedWait?: ExpectedWait | undefined;
    /**
     * 対の外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`。GitHub は小文字に寄せた形）。対でなければ欄ごと無い。
     * @public
     */
    counterpart?: string | undefined;
    /**
     * 対の外の課題の写し（写しが在る時だけ）。
     * @public
     */
    counterpartRef?: ExternalRef | undefined;
    /**
     * 対の外の課題を roster が読めないと書いた時刻（読めない間の初めの時刻。読めれば欄ごと無くなる）。
     * @public
     */
    counterpartLostAt?: Date | undefined;
    /**
     * 親の課題の番号（`local-12`）。無ければ欄ごと無い。
     * @public
     */
    parent?: string | undefined;
    /**
     * 結び（相手の Key の順）。
     * @public
     */
    links: Link[] | undefined;
    /**
     * 本文。
     * @public
     */
    body: string | undefined;
}
/**
 * @public
 */
export interface CreateIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface GetAllowedOwnersInput {
}
/**
 * @public
 */
export interface GetAllowedOwnersOutput {
    owners: string[] | undefined;
    /**
     * 一覧を最後に変えた時刻。一覧の行が無ければ欄ごと無い。
     * @public
     */
    updatedAt?: Date | undefined;
    /**
     * 一覧を最後に変えた道: `admin-socket`（container の中の口）か `LOCAL_ISSUES_ALLOWED_OWNERS`（起こす時の初めの値）。
     * 名乗りでなく道を書く（書いた人は確かめられない）。一覧の行が無ければ欄ごと無い。
     * @public
     */
    updatedBy?: string | undefined;
}
/**
 * @public
 */
export interface GetHealthInput {
}
/**
 * @public
 */
export interface GetHealthOutput {
    /**
     * いつも `ok`。
     * @public
     */
    status: string | undefined;
    /**
     * local-issues のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * local-issues の今の時刻。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface GetIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
}
/**
 * @public
 */
export interface GetIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * 一覧の課題（本文は無い。本文は `GetIssue` で読む）。
 * @public
 */
export interface IssueSummary {
    /**
     * 番号（`local-12`。いつも小文字）。
     * @public
     */
    key: string | undefined;
    /**
     * 題。
     * @public
     */
    title: string | undefined;
    /**
     * 状態（`todo`・`in_progress`・`waiting`・`done`）。
     * @public
     */
    status: string | undefined;
    /**
     * 作った時刻。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 作った人。
     * @public
     */
    createdBy: string | undefined;
    /**
     * 終わりに変えた時刻（結ぶ・外す・上げる・下げるも変えたに数える）。
     * @public
     */
    updatedAt: Date | undefined;
    /**
     * 終わりに変えた人。
     * @public
     */
    updatedBy: string | undefined;
    /**
     * 上げた印。無ければ欄ごと無い。
     * @public
     */
    raised?: Raise | undefined;
    /**
     * 待ちの長さと種類。無ければ欄ごと無い。
     * @public
     */
    expectedWait?: ExpectedWait | undefined;
    /**
     * 対の外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`。GitHub は小文字に寄せた形）。対でなければ欄ごと無い。
     * @public
     */
    counterpart?: string | undefined;
    /**
     * 対の外の課題の写し（写しが在る時だけ）。
     * @public
     */
    counterpartRef?: ExternalRef | undefined;
    /**
     * 対の外の課題を roster が読めないと書いた時刻（読めない間の初めの時刻。読めれば欄ごと無くなる）。
     * @public
     */
    counterpartLostAt?: Date | undefined;
    /**
     * 親の課題の番号（`local-12`）。無ければ欄ごと無い。
     * @public
     */
    parent?: string | undefined;
    /**
     * 結び（相手の Key の順）。
     * @public
     */
    links: Link[] | undefined;
}
/**
 * @public
 */
export interface LinkIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * 結ぶ相手の Key: 別のローカルの課題（`local-3`）・roster の課題（`t-abcd`）・Jira の課題（`ABC-12`）・
     * GitHub の Issue か PR（`owner/repo#12`。owner と repo は小文字に寄せて持つ）。形は server が読む（違えば 400）。
     * @public
     */
    target: string | undefined;
    /**
     * 結びの種類: `related`（関わる）・`part_of`（分けた一部）・`blocked_by`（待たされる）。
     * @public
     */
    kind: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface LinkIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface ListIssuesInput {
    /**
     * 課題の状態: `todo`（未着手）・`in_progress`（進行中）・`waiting`（待ち）・`done`（済み）。
     * @public
     */
    status?: string | undefined;
    /**
     * 結ぶ相手の Key: 別のローカルの課題（`local-3`）・roster の課題（`t-abcd`）・Jira の課題（`ABC-12`）・
     * GitHub の Issue か PR（`owner/repo#12`。owner と repo は小文字に寄せて持つ）。形は server が読む（違えば 400）。
     * @public
     */
    linkedTo?: string | undefined;
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    parent?: string | undefined;
    /**
     * 外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`）。形は server が読む（違えば 400）。
     * @public
     */
    counterpart?: string | undefined;
    hasCounterpart?: boolean | undefined;
    /**
     * 1 ページの数（1〜100。既定 50）。
     * @public
     */
    maxResults?: number | undefined;
    /**
     * 次のページの印（前の答えの物をそのまま渡す。形は決めない）。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListIssuesOutput {
    issues: IssueSummary[] | undefined;
    /**
     * 次のページが在る時だけ。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface LowerIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface LowerIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface PairIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * 対にする外の課題の Key。
     * @public
     */
    counterpart: string | undefined;
    /**
     * 写しの題（対にした課題の題をこれに替える）。
     * @public
     */
    title: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface PairIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface PutExternalRefInput {
    /**
     * 外の課題の Key（Jira の `ABC-12` か GitHub の `owner/repo#12`）。形は server が読む（違えば 400）。
     * @public
     */
    key: string | undefined;
    url: string | undefined;
    title: string | undefined;
    state: string | undefined;
}
/**
 * @public
 */
export interface PutExternalRefOutput {
    /**
     * 外の課題の写し（Key・URL・題・状態だけ。本文・コメントは持たない）。
     * @public
     */
    ref: ExternalRef | undefined;
}
/**
 * @public
 */
export interface RaiseIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * CEO の言葉・訳。
     * @public
     */
    words: string | undefined;
    /**
     * CEO の言葉・訳。
     * @public
     */
    reason?: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface RaiseIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface SyncCounterpartInput {
    /**
     * 対の外の課題の Key（今、対が持つ Key）。
     * @public
     */
    counterpart: string | undefined;
    /**
     * 外の課題の URL（`https://` で始まる物だけ。形は server が読む）。
     * @public
     */
    url: string | undefined;
    /**
     * 外の課題の題（写しの題）。課題の題は 200 字までなので、対の課題の題には頭の 200 字を入れる（写しには全部）。
     * @public
     */
    title: string | undefined;
    /**
     * 外の道具の状態の字（そのまま）。
     * @public
     */
    state: string | undefined;
    /**
     * 外の状態の種類。無ければ対の課題の状態を替えない。
     * @public
     */
    category?: string | undefined;
    /**
     * roster が外の課題を読めなかった。
     * @public
     */
    lost?: boolean | undefined;
    /**
     * 外の課題が移った先の Key。
     * @public
     */
    movedTo?: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface SyncCounterpartOutput {
    /**
     * 書いた後の対の課題。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface UnlinkIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * 結ぶ相手の Key: 別のローカルの課題（`local-3`）・roster の課題（`t-abcd`）・Jira の課題（`ABC-12`）・
     * GitHub の Issue か PR（`owner/repo#12`。owner と repo は小文字に寄せて持つ）。形は server が読む（違えば 400）。
     * @public
     */
    target: string | undefined;
    /**
     * 結びの種類: `related`（関わる）・`part_of`（分けた一部）・`blocked_by`（待たされる）。
     * @public
     */
    kind: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface UnlinkIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
/**
 * @public
 */
export interface UpdateIssueInput {
    /**
     * 課題の番号（`local-12`）。受ける時は大文字・小文字を問わない。
     * @public
     */
    key: string | undefined;
    /**
     * 課題の題。前後の空白だけの題は受けない（400）。
     * @public
     */
    title?: string | undefined;
    /**
     * 課題の本文（Markdown の字。local-issues は読まない）。
     * @public
     */
    body?: string | undefined;
    /**
     * 課題の状態: `todo`（未着手）・`in_progress`（進行中）・`waiting`（待ち）・`done`（済み）。
     * @public
     */
    status?: string | undefined;
    /**
     * 待ちの長さと種類（先回りして片付けられる課題の、待つ物）。
     * @public
     */
    expectedWait?: ExpectedWait | undefined;
    clearExpectedWait?: boolean | undefined;
    /**
     * 親の課題。
     * @public
     */
    parent?: string | undefined;
    clearParent?: boolean | undefined;
    /**
     * 読めない対を `done` にする時の訳。
     * @public
     */
    note?: string | undefined;
    /**
     * 書いた人の名。
     * @public
     */
    actor: string | undefined;
}
/**
 * @public
 */
export interface UpdateIssueOutput {
    /**
     * 課題 1 つ（本文つき）。
     * @public
     */
    issue: Issue | undefined;
}
