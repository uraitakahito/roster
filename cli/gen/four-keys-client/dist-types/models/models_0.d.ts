/**
 * merge した変更（PR）。merge の後は変わらないので、repo と番号で 1 件（2 度目は数えるだけで足さない）。
 * @public
 */
export interface Change {
    number: number | undefined;
    title: string | undefined;
    /**
     * 書いた人（GitHub の login）。
     * @public
     */
    author: string | undefined;
    /**
     * bot が書いた物（Dependabot など）。リードタイムから除く。
     * @public
     */
    isBot: boolean | undefined;
    /**
     * merge した branch の名。
     * @public
     */
    headRef: string | undefined;
    /**
     * 最初の commit の時（書き始め）。
     * @public
     */
    firstCommitAt?: Date | undefined;
    /**
     * PR を開いた時。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 最初の review の時。
     * @public
     */
    firstReviewAt?: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    mergedAt: Date | undefined;
    /**
     * git の commit（40 字の小文字の 16 進）。
     * @public
     */
    mergeSha: string | undefined;
}
/**
 * merge した変更と、そのリードタイム（時間）。まだ数えたデプロイに入っていなければ、デプロイとリードタイムは空。
 * @public
 */
export interface ChangeLead {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    number: number | undefined;
    title: string | undefined;
    author: string | undefined;
    isBot: boolean | undefined;
    /**
     * 課題の Key（`AI-55`・`t-x7k2`。hexascope が AI の使用量と結ぶ）。
     * @public
     */
    issueKey?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    firstCommitAt?: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    createdAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    mergedAt: Date | undefined;
    /**
     * git の commit（40 字の小文字の 16 進）。
     * @public
     */
    mergeSha: string | undefined;
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    deploymentId?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    deployedAt?: Date | undefined;
    leadTimeHours?: number | undefined;
    codingHours?: number | undefined;
    pickupHours?: number | undefined;
    reviewHours?: number | undefined;
    deployHours?: number | undefined;
}
/**
 * @public
 */
export interface CloseIncidentInput {
    /**
     * 障害の番号（1 から。server が出す）。
     * @public
     */
    number: number | undefined;
    /**
     * 閉じた時。書かなければ受けた時。
     * @public
     */
    closedAt?: Date | undefined;
    /**
     * 直したバージョン。
     * @public
     */
    version?: string | undefined;
}
/**
 * @public
 */
export interface Deployment {
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    /**
     * バージョン（`v1.2.3`・`1.2.3`・`v1.2.3-rc.1`）。
     * @public
     */
    version?: string | undefined;
    /**
     * image の名指し（`ghcr.io/<owner>/<名>:v<バージョン>` か `…@sha256:<64 字>`）。
     * @public
     */
    imageRef?: string | undefined;
    /**
     * image の digest（`sha256:` と 64 字の小文字の 16 進）。
     * @public
     */
    digest?: string | undefined;
    /**
     * git の commit（40 字の小文字の 16 進）。
     * @public
     */
    sha?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * デプロイを誰が送ったか: `roster`・`cli`・`release`・`merge`。
     * @public
     */
    source: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    receivedAt: Date | undefined;
}
/**
 * @public
 */
export interface Incident {
    /**
     * 障害の番号（1 から。server が出す）。
     * @public
     */
    number: number | undefined;
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    /**
     * 障害の短い題。
     * @public
     */
    title: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * 開く時に名指した壊したバージョン。
     * @public
     */
    version?: string | undefined;
    /**
     * 壊したデプロイの見立て（名指したバージョンのデプロイか、始まりより前の最後のデプロイ。無ければ空）。
     * @public
     */
    causedBy?: Deployment | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    closedAt?: Date | undefined;
    /**
     * 閉じる時に名指した直したバージョン。
     * @public
     */
    fixedVersion?: string | undefined;
    /**
     * 終わり（直したバージョンのデプロイの始まりか、閉じた時）。開いている間は空。
     * @public
     */
    endedAt?: Date | undefined;
}
/**
 * @public
 */
export interface CloseIncidentOutput {
    incident: Incident | undefined;
}
/**
 * @public
 */
export interface DismissGapInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    /**
     * バージョン（`v1.2.3`・`1.2.3`・`v1.2.3-rc.1`）。
     * @public
     */
    version: string | undefined;
    /**
     * 取り消しの訳。
     * @public
     */
    reason: string | undefined;
}
/**
 * @public
 */
export interface DismissGapOutput {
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
     * four-keys のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * four-keys の今の時刻。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface GetMetricsInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo?: string | undefined;
    /**
     * true なら推し量りをみな使わない（記した物だけで数える）。
     * @public
     */
    recordedOnly?: boolean | undefined;
    /**
     * true なら推し量りの障害を復元時間にも混ぜる。
     * @public
     */
    withInferred?: boolean | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    to?: Date | undefined;
}
/**
 * 窓の全体の段（DORA 2023。DevLake の閾値）。
 * @public
 */
export interface Levels {
    /**
     * DORA 2023 の段: `elite`・`high`・`medium`・`low`。
     * @public
     */
    deploymentFrequency?: string | undefined;
    /**
     * DORA 2023 の段: `elite`・`high`・`medium`・`low`。
     * @public
     */
    leadTime?: string | undefined;
    /**
     * DORA 2023 の段: `elite`・`high`・`medium`・`low`。
     * @public
     */
    changeFailureRate?: string | undefined;
    /**
     * DORA 2023 の段: `elite`・`high`・`medium`・`low`。
     * @public
     */
    recoveryTime?: string | undefined;
}
/**
 * 数（週 1 つ、か窓の全体）。中央値は時間。元が無ければ空。
 * @public
 */
export interface Numbers {
    /**
     * 数えたデプロイ（container の repo は、前と違うバージョンが動き始めた時だけ）。
     * @public
     */
    deployments: number | undefined;
    /**
     * 障害が結ばれた、数えたデプロイ（推し量りの障害も含む）。
     * @public
     */
    failedDeployments: number | undefined;
    /**
     * failedDeployments のうち、推し量りの障害だけが結ばれた物。
     * @public
     */
    inferredFailedDeployments: number | undefined;
    /**
     * リードタイムを数えた変更（bot を除く。数えたデプロイに入った物）。
     * @public
     */
    changes: number | undefined;
    /**
     * 変更のリードタイム（最初の commit → その変更を含むデプロイ）の中央値。
     * @public
     */
    leadTimeMedianHours?: number | undefined;
    /**
     * 書く（最初の commit → PR）の中央値。
     * @public
     */
    codingMedianHours?: number | undefined;
    /**
     * 拾う（PR → 最初の review）の中央値。
     * @public
     */
    pickupMedianHours?: number | undefined;
    /**
     * 見る（最初の review か PR → merge）の中央値。
     * @public
     */
    reviewMedianHours?: number | undefined;
    /**
     * 出す（merge → デプロイ）の中央値。
     * @public
     */
    deployMedianHours?: number | undefined;
    /**
     * 変更障害率（0〜1）。デプロイが無ければ空。
     * @public
     */
    changeFailureRate?: number | undefined;
    /**
     * 復元時間を数えた障害（閉じた物）。
     * @public
     */
    recoveries: number | undefined;
    /**
     * 復元時間（障害の始まり → 終わり）の中央値。
     * @public
     */
    recoveryMedianHours?: number | undefined;
}
/**
 * @public
 */
export interface WeekNumbers {
    /**
     * ISO の週（`2026-W49`。UTC）。
     * @public
     */
    week: string | undefined;
    /**
     * 週の初めの月曜（`2026-11-30`）。
     * @public
     */
    monday: string | undefined;
    /**
     * 数（週 1 つ、か窓の全体）。中央値は時間。元が無ければ空。
     * @public
     */
    numbers: Numbers | undefined;
}
/**
 * @public
 */
export interface RepoNumbers {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    /**
     * 何がデプロイを数える元か: `container`（手元で動き始めた時。roster か CLI が送る）・`release`（release の公開）・`merge`（main への merge）。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、enum のある操作の要求の例から落ちる試験を作るため（castlist の ActorKind と同じ訳）。
     * @public
     */
    deployFrom: string | undefined;
    weeks: WeekNumbers[] | undefined;
    /**
     * 数（週 1 つ、か窓の全体）。中央値は時間。元が無ければ空。
     * @public
     */
    total: Numbers | undefined;
    /**
     * 窓の全体の段（DORA 2023。DevLake の閾値）。
     * @public
     */
    levels: Levels | undefined;
}
/**
 * @public
 */
export interface GetMetricsOutput {
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    to: Date | undefined;
    repos: RepoNumbers[] | undefined;
}
/**
 * @public
 */
export interface GetSyncStateInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
}
/**
 * @public
 */
export interface SyncRun {
    /**
     * 取り込みの種類: `changes`（merge した変更）・`releases`・`commits`（デプロイの間の commit）。
     * @public
     */
    kind: string | undefined;
    cursor?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    finishedAt: Date | undefined;
    summary: string | undefined;
}
/**
 * @public
 */
export interface GetSyncStateOutput {
    runs: SyncRun[] | undefined;
}
/**
 * @public
 */
export interface ListChangesInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    to?: Date | undefined;
}
/**
 * @public
 */
export interface ListChangesOutput {
    changes: ChangeLead[] | undefined;
}
/**
 * @public
 */
export interface ListDeploymentsInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo?: string | undefined;
    /**
     * この時より後に動き始めた物（含む）。
     * @public
     */
    from?: Date | undefined;
    /**
     * この時より前に動き始めた物（含まない）。
     * @public
     */
    to?: Date | undefined;
    /**
     * 1 頁の数。
     * @public
     */
    maxResults?: number | undefined;
    /**
     * 次の頁の印。中は読まず、前の答えの `nextToken` をそのまま渡す。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListDeploymentsOutput {
    deployments: Deployment[] | undefined;
    /**
     * 次の頁の印。中は読まず、前の答えの `nextToken` をそのまま渡す。
     * @public
     */
    nextToken?: string | undefined;
}
/**
 * @public
 */
export interface ListGapsInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo?: string | undefined;
}
/**
 * @public
 */
export interface Gap {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    /**
     * 候補の種類: `fix-without-incident`（直しのバージョンのデプロイで、記した障害に結ばれていない）・`open-too-long`（7 日を過ぎても
     * 閉じていない障害）・`unknown-version`（バージョンの読めないデプロイ）。
     * @public
     */
    kind: string | undefined;
    /**
     * デプロイが動き始めた時か、障害の始まり。
     * @public
     */
    at: Date | undefined;
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    deploymentId?: string | undefined;
    /**
     * バージョン（直しのバージョンの候補）か digest（バージョンの読めない候補）。
     * @public
     */
    what?: string | undefined;
    /**
     * 障害の番号（閉じていない候補）。
     * @public
     */
    incident?: number | undefined;
    /**
     * 前のバージョン（直しのバージョンの候補。障害を開く時に名指すバージョン）。
     * @public
     */
    previousVersion?: string | undefined;
}
/**
 * @public
 */
export interface ListGapsOutput {
    gaps: Gap[] | undefined;
}
/**
 * @public
 */
export interface ListIncidentsInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo?: string | undefined;
    /**
     * true なら開いている物だけ。
     * @public
     */
    open?: boolean | undefined;
}
/**
 * @public
 */
export interface ListIncidentsOutput {
    incidents: Incident[] | undefined;
}
/**
 * @public
 */
export interface Repo {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    name: string | undefined;
    /**
     * 何がデプロイを数える元か: `container`（手元で動き始めた時。roster か CLI が送る）・`release`（release の公開）・`merge`（main への merge）。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、enum のある操作の要求の例から落ちる試験を作るため（castlist の ActorKind と同じ訳）。
     * @public
     */
    deployFrom: string | undefined;
    image?: string | undefined;
    imageAliases?: string[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    recordingSince?: Date | undefined;
    /**
     * この中身の行を足した時。
     * @public
     */
    updatedAt: Date | undefined;
}
/**
 * @public
 */
export interface ListReposOutput {
    repos: Repo[] | undefined;
}
/**
 * @public
 */
export interface OpenIncidentInput {
    /**
     * repo の名: `<owner>/<name>`（GitHub の名と同じ字）。
     * @public
     */
    repo: string | undefined;
    /**
     * 障害の短い題。
     * @public
     */
    title: string | undefined;
    /**
     * 始まり。書かなければ受けた時。
     * @public
     */
    startedAt?: Date | undefined;
    /**
     * 壊したバージョン。書かなければ時刻で見立てる。
     * @public
     */
    version?: string | undefined;
    /**
     * 送り直しの印（CLI が開くたびに新しく作って付ける）。同じ印の障害がもうあれば、新しく開かずにそれを返す
     * （答えが届く前に時間切れになって打ち直しても、障害を 2 件にしない）。同じ印で repo か題が違えば断る。
     * @public
     */
    clientToken?: string | undefined;
}
/**
 * @public
 */
export interface OpenIncidentOutput {
    incident: Incident | undefined;
}
/**
 * @public
 */
export interface PutChangesInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    /**
     * 取り込みの 1 回で送る数の上限。
     * @public
     */
    changes: Change[] | undefined;
}
/**
 * @public
 */
export interface PutChangesOutput {
    /**
     * 新しく足した数。
     * @public
     */
    added: number | undefined;
    /**
     * もうあった数。
     * @public
     */
    known: number | undefined;
}
/**
 * @public
 */
export interface PutDeploymentInput {
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * repo の名。書かなければ imageRef の image の名から引く。
     * @public
     */
    repo?: string | undefined;
    /**
     * バージョン（`v1.2.3`・`1.2.3`・`v1.2.3-rc.1`）。
     * @public
     */
    version?: string | undefined;
    /**
     * image の名指し（`ghcr.io/<owner>/<名>:v<バージョン>` か `…@sha256:<64 字>`）。
     * @public
     */
    imageRef?: string | undefined;
    /**
     * image の digest（`sha256:` と 64 字の小文字の 16 進）。
     * @public
     */
    digest?: string | undefined;
    /**
     * 送り手が知っている時だけ。
     * @public
     */
    sha?: string | undefined;
    /**
     * 動き始めた時。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * デプロイを誰が送ったか: `roster`・`cli`・`release`・`merge`。
     * @public
     */
    source: string | undefined;
}
/**
 * @public
 */
export interface PutDeploymentOutput {
    deployment: Deployment | undefined;
    /**
     * 新しく足したか（false は、同じ id・同じ中身の物がもうあった）。
     * @public
     */
    created: boolean | undefined;
}
/**
 * @public
 */
export interface PutDeploymentCommitsInput {
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    id: string | undefined;
    shas: string[] | undefined;
}
/**
 * @public
 */
export interface PutDeploymentCommitsOutput {
    added: number | undefined;
    known: number | undefined;
}
/**
 * image の digest のバージョン（ghcr の packages の記録の、バージョンと読める tag）。repo と digest で 1 件。
 * @public
 */
export interface ImageVersion {
    /**
     * image の digest（`sha256:` と 64 字の小文字の 16 進）。
     * @public
     */
    digest: string | undefined;
    /**
     * バージョン（`v1.2.3`・`1.2.3`・`v1.2.3-rc.1`）。
     * @public
     */
    version: string | undefined;
}
/**
 * @public
 */
export interface PutImageVersionsInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    versions: ImageVersion[] | undefined;
}
/**
 * @public
 */
export interface PutImageVersionsOutput {
    added: number | undefined;
    known: number | undefined;
    /**
     * 同じ digest に、もう違うバージョンがあった数。
     * @public
     */
    conflicts: number | undefined;
}
/**
 * release（下書きでも pre-release でもない物）。repo と tag で 1 件。
 * @public
 */
export interface Release {
    tag: string | undefined;
    /**
     * tag の指す commit。
     * @public
     */
    sha: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    publishedAt: Date | undefined;
}
/**
 * @public
 */
export interface PutReleasesInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    releases: Release[] | undefined;
}
/**
 * @public
 */
export interface PutReleasesOutput {
    added: number | undefined;
    known: number | undefined;
}
/**
 * @public
 */
export interface PutRepoInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    /**
     * 何がデプロイを数える元か: `container`（手元で動き始めた時。roster か CLI が送る）・`release`（release の公開）・`merge`（main への merge）。
     * enum にしないのは、smithy-rs（codegen-server 0.1.40）が、enum のある操作の要求の例から落ちる試験を作るため（castlist の ActorKind と同じ訳）。
     * @public
     */
    deployFrom: string | undefined;
    /**
     * container の repo の image の名（`ghcr.io/<owner>/<名>`。tag と digest を除く）。
     * @public
     */
    image?: string | undefined;
    /**
     * 前の image の名（`usagescope` など）。この名で来たデプロイも、この repo の物とする。
     * @public
     */
    imageAliases?: string[] | undefined;
    /**
     * 記し始めた時。これより前の直しのバージョンは、推し量りで障害とする。
     * @public
     */
    recordingSince?: Date | undefined;
}
/**
 * @public
 */
export interface PutRepoOutput {
    repo: Repo | undefined;
}
/**
 * @public
 */
export interface PutSyncRunInput {
    /**
     * GitHub の owner。
     * @public
     */
    owner: string | undefined;
    /**
     * GitHub の repo の名（owner を除く）。
     * @public
     */
    name: string | undefined;
    /**
     * 取り込みの種類: `changes`（merge した変更）・`releases`・`commits`（デプロイの間の commit）。
     * @public
     */
    kind: string | undefined;
    /**
     * 次の回の印（changes は取れた中で最も新しい merge の時）。
     * @public
     */
    cursor?: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    startedAt: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    finishedAt: Date | undefined;
    /**
     * 何件取ったか・何が落ちたか（人が読む字）。名を result にしないのは、生成した Rust の Result と重なるため。
     * @public
     */
    summary: string | undefined;
}
/**
 * @public
 */
export interface PutSyncRunOutput {
}
/**
 * @public
 */
export interface VoidDeploymentInput {
    /**
     * 送り手が決めるデプロイの id（2 度送っても 1 件にするため）。英数字・`-`・`.`・`_`・`:` で 128 字まで。
     * @public
     */
    id: string | undefined;
    /**
     * 取り消しの訳。
     * @public
     */
    reason: string | undefined;
}
/**
 * @public
 */
export interface VoidDeploymentOutput {
}
/**
 * @public
 */
export interface VoidIncidentInput {
    /**
     * 障害の番号（1 から。server が出す）。
     * @public
     */
    number: number | undefined;
    /**
     * 取り消しの訳。
     * @public
     */
    reason: string | undefined;
}
/**
 * @public
 */
export interface VoidIncidentOutput {
}
