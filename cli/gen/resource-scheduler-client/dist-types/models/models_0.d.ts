import type { AskOutcome, AskState, BeginOutcome, HandAnswerHow, HoldReason, Kind, NoticeKind, OutsideReason, PlaceOutcome, RefusalCode, RefusalReason, RemoveHow, RunEndedHow, RunMode, ShortWhy, SourceStatus } from "./enums";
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
 * 頼み 1 つ。
 * @public
 */
export interface Ask {
    /**
     * 頼んだ側が作った id。
     * @public
     */
    id: string | undefined;
    key: string | undefined;
    project: string | undefined;
    what: string | undefined;
    minutes: number | undefined;
    /**
     * 軽い割り当てで流せる形だと、頼んだ側が確かめた。
     * @public
     */
    light: boolean | undefined;
    kinds: Kind[] | undefined;
    runs?: number | undefined;
    per30?: number | undefined;
    /**
     * 頼みの状態。
     * @public
     */
    state: AskState | undefined;
    /**
     * 環境の受け持ちの判じを待っているか（最後の判じ）。
     * @public
     */
    keeper: boolean | undefined;
    /**
     * 自動で割り当てなかった訳（最後の判じ）。
     * @public
     */
    hold?: HoldReason | undefined;
    /**
     * 範囲の外の訳（`hold` が `outside` の時）。
     * @public
     */
    outside: OutsideReason[] | undefined;
    /**
     * 最後の判じに使った 1 分の load（計測から読めた時）。
     * @public
     */
    load1?: number | undefined;
    /**
     * 最後に判じた時刻。
     * @public
     */
    judgedAt?: Date | undefined;
    /**
     * 頼んだ時刻。
     * @public
     */
    askedAt: Date | undefined;
    /**
     * 最後に聞きに来た時刻。
     * @public
     */
    seenAt: Date | undefined;
    /**
     * 置いた割り当ての番号（`placed` の時）。
     * @public
     */
    permitId?: number | undefined;
    /**
     * 自動で置いたか（偽なら、環境の受け持ちが置いた）。
     * @public
     */
    auto: boolean | undefined;
}
/**
 * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
 * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
 * どの値も 1 以上。
 * @public
 */
export interface Lines {
    /**
     * 割り当ての長さの上限（分）。
     * @public
     */
    maxMinutes: number | undefined;
    /**
     * 先の割り当ての始まりの上限（今からの時間）。
     * @public
     */
    maxAheadHours: number | undefined;
    /**
     * 割り当ての内でも、1 分の load がこれ以上なら始めない。
     * @public
     */
    loadLimit: number | undefined;
    /**
     * 短い物の 1 回の長さの上限（秒）。
     * @public
     */
    shortSeconds: number | undefined;
    /**
     * 短い物を数える窓（分）。
     * @public
     */
    shortWindowMinutes: number | undefined;
    /**
     * 窓の内の短い物の回数の上限。
     * @public
     */
    shortCount: number | undefined;
    /**
     * 短い物を流してよい load の上限（これ以上なら流さない）。
     * @public
     */
    shortLoad: number | undefined;
    /**
     * 手で流す同じ種の、同時の本数の上限。
     * @public
     */
    handLimit: number | undefined;
    /**
     * 終わりの知らせの無い回を、流れていると読む長さ（分）。
     * @public
     */
    runningMaxMinutes: number | undefined;
    /**
     * 重ねてよい軽い割り当ての数。受けるのは 2 だけ。
     * @public
     */
    lightMax: number | undefined;
    /**
     * 軽い割り当ての 2 つ目を置く時と、重なる間の各回の前の load の線（これ以上なら待つ）。
     * @public
     */
    lightLoad: number | undefined;
    /**
     * 重なる間に、後から始まった割り当ての回を止める load の線。
     * @public
     */
    lightStopLoad: number | undefined;
    /**
     * 軽い割り当ての 1 回の長さの上限（秒）。
     * @public
     */
    lightRunSeconds: number | undefined;
    /**
     * 回数の欄（`runs`・`per30`）の上限。
     * @public
     */
    maxRuns: number | undefined;
    /**
     * `per30` の窓（分）。
     * @public
     */
    per30Minutes: number | undefined;
    /**
     * Blender の 1 回の長さの上限（秒）。
     * @public
     */
    blenderRunSeconds: number | undefined;
    /**
     * 名指しの割り当ての、重なる間に始めた回の長さの上限（分）。無ければ 10（0.6.0 で足した欄。前のバージョンの呼ぶ側の組には無い）。
     * @public
     */
    pairRunMinutes?: number | undefined;
}
/**
 * @public
 */
export interface AskPermitInput {
    /**
     * 頼む側が作る id（英数字と `-` の 8 字から 64 字）。
     * @public
     */
    id: string | undefined;
    /**
     * 割り当てを受けるメンバーの Key。
     * @public
     */
    key: string | undefined;
    project: string | undefined;
    /**
     * 何を流すか（1 行）。
     * @public
     */
    what: string | undefined;
    /**
     * 長さ（分）。
     * @public
     */
    minutes: number | undefined;
    /**
     * 軽い割り当てで流せる形だと、頼む側が命令の字から確かめた。
     * @public
     */
    light?: boolean | undefined;
    kinds?: Kind[] | undefined;
    runs?: number | undefined;
    per30?: number | undefined;
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
    /**
     * 頼む者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * CPU の割り当て 1 つ。
 * @public
 */
export interface Permit {
    /**
     * resource-scheduler が付けた番号。
     * @public
     */
    id: number | undefined;
    /**
     * 割り当てを受けるメンバーの Key。
     * @public
     */
    key: string | undefined;
    /**
     * 割り当てた者の project の名。
     * @public
     */
    project: string | undefined;
    /**
     * 何を流すか。
     * @public
     */
    what: string | undefined;
    /**
     * 始まり。
     * @public
     */
    from: Date | undefined;
    /**
     * いつまで。
     * @public
     */
    until: Date | undefined;
    /**
     * 軽い割り当て（別の Key の軽い割り当て 1 つと重ねてよい）。
     * @public
     */
    light: boolean | undefined;
    /**
     * 名指しの割り当て（環境の受け持ちが、重なる間は軽い形で流す条件で重ねてよいと名指した割り当て。0.6.0）。
     * @public
     */
    pair: boolean | undefined;
    /**
     * 素で打つ印。
     * @public
     */
    raw: boolean | undefined;
    /**
     * push を待たせる印。
     * @public
     */
    holdsPushes: boolean | undefined;
    /**
     * 種。空なら、種を絞らない。
     * @public
     */
    kinds: Kind[] | undefined;
    /**
     * 割り当ての内の回数の上限。
     * @public
     */
    runs?: number | undefined;
    /**
     * 30 分の内の回数の上限。
     * @public
     */
    per30?: number | undefined;
    /**
     * いつまでの後も、流れている回が在るので空けない時刻。回が終わるか、回の長さの上限を越えると空く。
     * @public
     */
    heldUntil?: Date | undefined;
}
/**
 * @public
 */
export interface AskPermitOutput {
    /**
     * 頼んだ結果。
     * @public
     */
    outcome: AskOutcome | undefined;
    /**
     * 頼み 1 つ。
     * @public
     */
    ask: Ask | undefined;
    /**
     * 置いた割り当て（`placed` の時）。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 列の前で待っている頼みの数（`waiting`・`keeper` の時）。環境の受け持ちの判じを待つ頼みは、数えない。
     * @public
     */
    ahead?: number | undefined;
    /**
     * 重なる割り当て（`hold` が `busy`・`pairLoad` の時）。
     * @public
     */
    holding: Permit[] | undefined;
    /**
     * 同じ長さの割り当てが入る、いちばん早い始まり（`hold` が `busy` の時）。
     * @public
     */
    free?: Date | undefined;
    /**
     * 判じた時の今。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface BeatRunInput {
    id: string | undefined;
    /**
     * 組み終えて binary を流しているだけの cargo run か。
     * @public
     */
    idle?: boolean | undefined;
    /**
     * 呼ぶ側が host で読んだ 1 分の load。
     * @public
     */
    load1?: number | undefined;
}
/**
 * @public
 */
export interface BeatRunOutput {
    /**
     * 回が在り、終わっていない。
     * @public
     */
    known: boolean | undefined;
    /**
     * 回を止める（軽い割り当てが重なる間の load の線）。
     * @public
     */
    stop: boolean | undefined;
    /**
     * `stop` の時の、重なる相手の割り当て。
     * @public
     */
    partner?: Permit | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * 終わりの知らせが無いまま、process が居ないと host が確かめた回。
 * @public
 */
export interface GoneRun {
    /**
     * 回の id。
     * @public
     */
    id: string | undefined;
    /**
     * host が見て「居ない」と確かめた pid と、その始まった時刻の字（記録の回の物）。
     * 記録の `pid`・`pidStarted` と合う回だけを片付ける。
     * @public
     */
    pid?: number | undefined;
    pidStarted?: string | undefined;
}
/**
 * host の ps に見えた、ほかの同じ種の process（根）。
 * @public
 */
export interface HostProcess {
    pid: number | undefined;
    /**
     * 記録の流れている回の子孫なら、その回の id。
     * @public
     */
    run?: string | undefined;
}
/**
 * @public
 */
export interface BeginRunInput {
    /**
     * 回の id（英数字と `-` の 8 字から 64 字。呼ぶ側が回ごとに作る）。
     * @public
     */
    id: string | undefined;
    key: string | undefined;
    project: string | undefined;
    role?: string | undefined;
    /**
     * 割り当ての種（何を流してよいか）。
     * @public
     */
    kind: Kind | undefined;
    /**
     * 命令の字（記録に残す）。
     * @public
     */
    command: string | undefined;
    /**
     * worktree の字のままの path（長さの覚えの鍵）。
     * @public
     */
    worktree: string | undefined;
    /**
     * worktree の実の path（symlink を解いた物）。重なる軽い割り当ての回と同じ worktree かを、これで照らす。
     * 無ければ `worktree` と同じ。
     * @public
     */
    realWorktree?: string | undefined;
    /**
     * repo（git の共通の folder）。同じ repo のほかの worktree から、長さの覚えを引き継ぐ時に使う。
     * @public
     */
    repo?: string | undefined;
    /**
     * worktree の中の folder。
     * @public
     */
    dir: string | undefined;
    /**
     * 命令の型。
     * @public
     */
    shape: string | undefined;
    /**
     * 長さの覚えを分ける指紋（lock・toolchain など）。
     * @public
     */
    print: string | undefined;
    /**
     * 呼ぶ側が host で読んだ 1 分の load。
     * @public
     */
    load1: number | undefined;
    /**
     * 作り物が無い初回（長さを知らない回とみなす）。
     * @public
     */
    fresh?: boolean | undefined;
    /**
     * 同じ repo のほかの worktree から、長さの覚えを引き継いでよい形か。
     * @public
     */
    carry?: boolean | undefined;
    /**
     * 軽い割り当てで流せない形なら、その訳。
     * @public
     */
    lightProblem?: string | undefined;
    /**
     * host が軽い形かを読んだか（読んで `lightProblem` が無ければ、軽い形の回。名指しの割り当てが重なる間は、
     * 読んでいない回を流さない。0.6.0）。
     * @public
     */
    lightRead?: boolean | undefined;
    /**
     * 軽い cargo の出力先。
     * @public
     */
    target?: string | undefined;
    /**
     * Blender の render。
     * @public
     */
    render?: boolean | undefined;
    /**
     * host の ps に見えた、ほかの同じ種の process（根）。
     * @public
     */
    processes?: HostProcess[] | undefined;
    /**
     * 終わりの知らせが無いまま、process が居ないと host が確かめた回。判じの前に、終わった回にする。
     * 止めきれなかった process の印（`stuck`）が残る回を並べると、その印を外す。
     * @public
     */
    gone?: GoneRun[] | undefined;
    pid?: number | undefined;
    pidStarted?: string | undefined;
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
    /**
     * 呼ぶ者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * 回（CPU 負荷の高い命令 1 度の流し）。
 * @public
 */
export interface Run {
    /**
     * 呼ぶ側が付けた回の id。
     * @public
     */
    id: string | undefined;
    key: string | undefined;
    project: string | undefined;
    role?: string | undefined;
    /**
     * 種の字（`cargo`・`vitest` など）。
     * @public
     */
    kind: string | undefined;
    /**
     * 回の流し方。
     * @public
     */
    mode: RunMode | undefined;
    /**
     * 始めた時刻。
     * @public
     */
    at: Date | undefined;
    /**
     * 割り当ての内の回なら、その割り当ての番号。
     * @public
     */
    permit?: number | undefined;
    /**
     * 割り当ての内の回なら、その割り当ての始まり（Key と始まりで、割り当てを名指せる）。
     * @public
     */
    permitFrom?: Date | undefined;
    /**
     * 軽い割り当ての内の回。
     * @public
     */
    light: boolean | undefined;
    /**
     * 軽い形で流した回（host が形を読み、軽い形だった。0.6.0）。
     * @public
     */
    shaped: boolean | undefined;
    /**
     * 始める時に決めた、この回の長さの上限（秒。名指しの割り当ての回。無ければ既定の上限）。
     * @public
     */
    cap?: number | undefined;
    /**
     * 流れている間の 1 分の load の最大（始まりと心拍で読んだ物。0.6.0）。
     * @public
     */
    loadMax?: number | undefined;
    worktree: string | undefined;
    /**
     * worktree の実の path（symlink を解いた物）。
     * @public
     */
    realWorktree: string | undefined;
    repo?: string | undefined;
    dir: string | undefined;
    shape: string | undefined;
    print: string | undefined;
    /**
     * 軽い cargo の出力先。
     * @public
     */
    target?: string | undefined;
    command: string | undefined;
    /**
     * 流す前に host で読んだ 1 分の load。
     * @public
     */
    load1: number | undefined;
    /**
     * host の process の pid と、その始まった時刻の字（生きているかを host が確かめるための控え）。
     * @public
     */
    pid?: number | undefined;
    pidStarted?: string | undefined;
    /**
     * 組み終えて binary を流しているだけの cargo run。
     * @public
     */
    idle: boolean | undefined;
    /**
     * いちばん新しい心拍。
     * @public
     */
    beat?: Date | undefined;
    /**
     * 心拍が切れて、流れているか分からないと見回りが見た時刻（心拍が 180 秒届かない）。心拍が届けば消える。
     * @public
     */
    unknown?: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    ended?: Date | undefined;
    /**
     * 回の終わり方。
     * @public
     */
    endedHow?: RunEndedHow | undefined;
    /**
     * 長さ（秒）。
     * @public
     */
    seconds?: number | undefined;
    /**
     * 終了コード。
     * @public
     */
    status?: number | undefined;
    signal?: string | undefined;
    /**
     * 命令が止めた訳。
     * @public
     */
    stopped?: string | undefined;
    /**
     * 止めきれなかった process が、まだ居る（居る間は、流れている回に数える）。
     * @public
     */
    stuck: boolean | undefined;
    /**
     * cargo run の、組んだ binary が起きるまでの秒。
     * @public
     */
    built?: number | undefined;
}
/**
 * 回を始めない訳。どの欄が入るかは `reason` で決まる。
 * @public
 */
export interface Refusal {
    /**
     * 断りの重さ。
     * @public
     */
    code: RefusalCode | undefined;
    /**
     * 断りの訳。
     * @public
     */
    reason: RefusalReason | undefined;
    /**
     * 呼ぶ側が、見直しながら待ってよい断りか（ほかの同じ種・重なる間の load）。いつまで待つかは、呼ぶ側が決める。
     * @public
     */
    wait: boolean | undefined;
    /**
     * 種の合わない自分の割り当て（その割り当てが無いものとして判じた）。
     * @public
     */
    offKind?: Permit | undefined;
    problem?: string | undefined;
    /**
     * 回（CPU 負荷の高い命令 1 度の流し）。
     * @public
     */
    clash?: Run | undefined;
    /**
     * `clash` と同じなのが worktree か（偽なら出力先）。
     * @public
     */
    sameWorktree?: boolean | undefined;
    total?: number | undefined;
    limit?: number | undefined;
    busyRuns?: Run[] | undefined;
    busyPids?: number[] | undefined;
    window?: number | undefined;
    /**
     * 次に流せる時刻。
     * @public
     */
    next?: Date | undefined;
    /**
     * `next` が割り当ての内か。
     * @public
     */
    inPermit?: boolean | undefined;
    /**
     * CPU の割り当て 1 つ。
     * @public
     */
    partner?: Permit | undefined;
    /**
     * 重なりが終わる時刻。
     * @public
     */
    until?: Date | undefined;
    short?: ShortWhy[] | undefined;
    shortCount?: number | undefined;
}
/**
 * @public
 */
export interface BeginRunOutput {
    /**
     * 回を始めてよいかの結果。
     * @public
     */
    outcome: BeginOutcome | undefined;
    /**
     * 記した回（`go` の時）。
     * @public
     */
    run?: Run | undefined;
    /**
     * 回が使う自分の割り当て（割り当ての内の時）。始めない時も、判じに使った自分の割り当てが在れば入る
     * （種の合わない割り当ては、`refusal` の `offKind`）。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 始めない訳（`no` の時）。
     * @public
     */
    refusal?: Refusal | undefined;
    /**
     * 同じ `id` の送り直しで、前に記した回を返した。
     * @public
     */
    replayed: boolean | undefined;
    /**
     * 判じた時の今。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface BeginShotInput {
    /**
     * 回の id（英数字と `-` の 8 字から 64 字。呼ぶ側が回ごとに作る）。
     * @public
     */
    id: string | undefined;
    key: string | undefined;
    project: string | undefined;
    role?: string | undefined;
    /**
     * 命令の字（記録に残す）。
     * @public
     */
    command: string | undefined;
    /**
     * 撮りを打った folder（記録に残す）。
     * @public
     */
    worktree: string | undefined;
    /**
     * 撮りの型（開く共有の口。記録に残す）。
     * @public
     */
    shape: string | undefined;
    /**
     * 呼ぶ側が host で読んだ 1 分の load。
     * @public
     */
    load1: number | undefined;
    /**
     * 軽い割り当ての内では起こせない形なら、その訳（裏で動き続ける Chrome）。
     * @public
     */
    lightProblem?: string | undefined;
    /**
     * 終わりの知らせが無いまま、process が居ないと host が確かめた回。判じの前に、終わった回にする。
     * @public
     */
    gone?: GoneRun[] | undefined;
    pid?: number | undefined;
    pidStarted?: string | undefined;
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
    /**
     * 呼ぶ者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface BeginShotOutput {
    /**
     * 回を始めてよいかの結果。
     * @public
     */
    outcome: BeginOutcome | undefined;
    /**
     * 記した回（`go` の時）。
     * @public
     */
    run?: Run | undefined;
    /**
     * 撮りが使う自分の割り当て（割り当ての内の時）。始めない時も、判じに使った自分の割り当てが在れば入る。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 始めない訳（`no` の時）。
     * @public
     */
    refusal?: Refusal | undefined;
    /**
     * 同じ `id` の送り直しで、前に記した回を返した。
     * @public
     */
    replayed: boolean | undefined;
    /**
     * 判じた時の今。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface EndRunInput {
    id: string | undefined;
    /**
     * 長さ（秒）。
     * @public
     */
    seconds: number | undefined;
    /**
     * 終了コード（signal で終わった時は無い）。
     * @public
     */
    status?: number | undefined;
    signal?: string | undefined;
    /**
     * 命令が止めた訳（長さの上限・load の線）。
     * @public
     */
    stopped?: string | undefined;
    /**
     * 止めきれなかった process が、まだ居る。
     * @public
     */
    stuck?: boolean | undefined;
    /**
     * cargo run の、組んだ binary が起きるまでの秒。
     * @public
     */
    built?: number | undefined;
    /**
     * 呼ぶ者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
    /**
     * 回が終わった時刻（呼ぶ側が、終わりを遅れて送る時に添える。今より後なら今に、回の始まりより前なら始まりにする）。無ければ、呼びを受けた今。
     * 流れている回の読みと、割り当てを空けない時刻は、この時刻で決まる。
     * @public
     */
    ended?: Date | undefined;
}
/**
 * @public
 */
export interface EndRunOutput {
    /**
     * この呼びで終わりを記した。
     * @public
     */
    ended: boolean | undefined;
    /**
     * 記録の回（知らない `id` なら無い）。
     * @public
     */
    run?: Run | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ExportRecordsInput {
}
/**
 * @public
 */
export interface ExportRecordsOutput {
    /**
     * 「手の道の間」か。
     * @public
     */
    manual: boolean | undefined;
    permits: Permit[] | undefined;
    runs: Run[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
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
     * `ok`。見回りが固まっている間（最後に済んだ見回りが 60 秒より古い）は `patrolStale`。
     * @public
     */
    status: string | undefined;
    /**
     * resource-scheduler のバージョン。
     * @public
     */
    version: string | undefined;
    /**
     * 最後に済んだ見回りの時刻（見回りの心拍）。起きてから 1 度も済んでいなければ無い。
     * @public
     */
    patrolled?: Date | undefined;
    /**
     * resource-scheduler の今の時刻。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface GetLinesInput {
}
/**
 * @public
 */
export interface GetLinesOutput {
    /**
     * 覚えている組。まだ 1 度も受けていなければ無い。
     * @public
     */
    lines?: Lines | undefined;
}
/**
 * @public
 */
export interface GetManualInput {
}
/**
 * @public
 */
export interface GetManualOutput {
    manual: boolean | undefined;
}
/**
 * @public
 */
export interface GetScopeInput {
}
/**
 * 自動で割り当ててよい範囲（環境の受け持ちが置く）。
 * @public
 */
export interface Scope {
    /**
     * 自動で割り当ててよい種（軽い割り当ての種: cargo・vitest・playwright・shot）。
     * @public
     */
    kinds: Kind[] | undefined;
    /**
     * 1 つの割り当ての長さの上限（分）。
     * @public
     */
    maxMinutes: number | undefined;
    /**
     * 割り当ての内の回数の上限。
     * @public
     */
    maxRuns: number | undefined;
    /**
     * 30 分の内の回数の上限。
     * @public
     */
    maxPer30: number | undefined;
    /**
     * 割り当てる時の 1 分の load の線（これ以上なら割り当てない）。
     * @public
     */
    loadBelow: number | undefined;
    /**
     * 頼んだ側が聞き直しに来る間隔の上限（秒）。これだけ聞きに来ない頼みは、列から外す。
     * @public
     */
    pollSeconds: number | undefined;
    /**
     * 環境の受け持ちの判じを待つ頼みを、列に残す長さ（分）。過ぎたら列から外し、知らせ（`askExpired`）を控える。
     * @public
     */
    keeperWaitMinutes: number | undefined;
}
/**
 * @public
 */
export interface GetScopeOutput {
    /**
     * 自動で割り当ててよい範囲（環境の受け持ちが置く）。
     * @public
     */
    scope: Scope | undefined;
    /**
     * 自動を効かせているか。初めは止めたまま。
     * @public
     */
    auto: boolean | undefined;
}
/**
 * @public
 */
export interface GetStateInput {
}
/**
 * 名ごとの、使っているコアの数。
 * @public
 */
export interface NamedCores {
    name: string | undefined;
    cores: number | undefined;
}
/**
 * 値の出どころ 1 つの新しさ。
 * @public
 */
export interface Source {
    /**
     * 出どころの名。`host`（load・コア）・`container`・`pressure`（memory pressure）・`process`。
     * @public
     */
    name: string | undefined;
    /**
     * 値の出どころが、判じに使えるほど新しいか。
     * @public
     */
    status: SourceStatus | undefined;
    /**
     * 取れてからの秒（`fresh`・`stale` の時）。先の時刻（`future`）なら、先に進んでいる秒。`missing` なら無い。
     * @public
     */
    seconds?: number | undefined;
}
/**
 * @public
 */
export interface GetStateOutput {
    /**
     * resource-scheduler の今の時刻（新しさを見た時刻）。
     * @public
     */
    now: Date | undefined;
    /**
     * 今の状態を判じに使ってよいか。全ての出どころが新しく、計測への問いが全て答えられ、
     * `load1`・`cores`・`usedCores`・`memoryPressure` が全て在る時だけ true。
     * @public
     */
    usable: boolean | undefined;
    /**
     * 出どころごとの新しさ（`host`・`container`・`pressure`・`process` の順）。
     * @public
     */
    sources: Source[] | undefined;
    /**
     * 1 分の load average。
     * @public
     */
    load1?: number | undefined;
    /**
     * コアの数。
     * @public
     */
    cores?: number | undefined;
    /**
     * 使っているコアの数（1 分の平均）。
     * @public
     */
    usedCores?: number | undefined;
    /**
     * memory pressure の段（1 分の内の最大。machine-metrics の値のまま）。
     * @public
     */
    memoryPressure?: number | undefined;
    /**
     * container の名ごとの、使っているコアの数（多い順に 10 まで）。
     * @public
     */
    containers: NamedCores[] | undefined;
    /**
     * process の名ごとの、使っているコアの数（多い順に 10 まで）。
     * @public
     */
    processes: NamedCores[] | undefined;
    /**
     * 計測に聞けなかった訳の鍵（`unreachable`・`timeout`・`returned`・`unreadable`）。聞けた時は無い。
     * @public
     */
    metricsError?: string | undefined;
}
/**
 * 手の道の答えの記録（host の命令が残した 1 行）。同じ Key・同じ時刻（ミリ秒まで）・同じ形の答えを、同じ答えと見る。
 * @public
 */
export interface HandAnswer {
    /**
     * 答えた時刻。
     * @public
     */
    at: Date | undefined;
    key: string | undefined;
    project: string | undefined;
    /**
     * 手の道の答えの形（環境の受け持ちが、host の命令で出した答え）。
     * @public
     */
    how: HandAnswerHow | undefined;
    /**
     * 結んだ頼みの id（頼まれずに置いた割り当ての答えには無い）。
     * @public
     */
    ask?: string | undefined;
    /**
     * 何を流すか（答えた者の字。1 行）。
     * @public
     */
    what: string | undefined;
    /**
     * 答えた時の 1 分の load。
     * @public
     */
    load1?: number | undefined;
    /**
     * 置いた・置こうとした長さ（分）。
     * @public
     */
    minutes?: number | undefined;
    /**
     * 置いた割り当ての始まり（`permit`・`ahead`）。`permitUntil` と一緒に書く。
     * @public
     */
    permitFrom?: Date | undefined;
    /**
     * 置いた割り当てのいつまで。
     * @public
     */
    permitUntil?: Date | undefined;
    /**
     * 置いた割り当てが、軽い割り当てか。
     * @public
     */
    light?: boolean | undefined;
    raw?: boolean | undefined;
    holdsPushes?: boolean | undefined;
    /**
     * 置いた割り当ての種。
     * @public
     */
    kinds?: Kind[] | undefined;
    runs?: number | undefined;
    per30?: number | undefined;
    /**
     * 頼み直す時刻（`hold`・`busy`・`load`）。
     * @public
     */
    retry?: Date | undefined;
    /**
     * 重なった割り当ての数（`busy`）。
     * @public
     */
    holding?: number | undefined;
}
/**
 * 手の道の頼みの記録（host の頼む命令が残した 1 行）。同じ `id` の頼みを、同じ頼みと見る。
 * @public
 */
export interface HandAsk {
    /**
     * 頼みの id（英数字と `-` の 8 字から 64 字）。
     * @public
     */
    id: string | undefined;
    /**
     * 頼んだ時刻。
     * @public
     */
    at: Date | undefined;
    key: string | undefined;
    project: string | undefined;
    /**
     * 何を流すか（頼んだ者の字。1 行）。
     * @public
     */
    what: string | undefined;
    /**
     * 頼んだ長さ（分）。
     * @public
     */
    minutes: number | undefined;
    /**
     * 頼んだ時の 1 分の load。
     * @public
     */
    load1?: number | undefined;
}
/**
 * 手の道の頼み 1 つに、自動の判じを流し直した結果。
 * @public
 */
export interface HandReplay {
    /**
     * 手の道の頼みの記録（host の頼む命令が残した 1 行）。同じ `id` の頼みを、同じ頼みと見る。
     * @public
     */
    ask: HandAsk | undefined;
    /**
     * 結んだ手の道の答え（割り当てを置いた答えが在ればそれ、無ければいちばん新しい答え）。無ければ、まだ答えが入っていない。
     * @public
     */
    answer?: HandAnswer | undefined;
    /**
     * 自動の判じ。`placed` は置けた・`waiting` は列で待たせた・`keeper` は環境の受け持ちの判じへ回した。
     * @public
     */
    outcome: AskOutcome | undefined;
    /**
     * 置かなかった訳。
     * @public
     */
    hold?: HoldReason | undefined;
    /**
     * 範囲の外になる訳。
     * @public
     */
    outside?: OutsideReason[] | undefined;
    /**
     * 自動が置いた割り当ての始まり（`placed`）。
     * @public
     */
    from?: Date | undefined;
    /**
     * 自動が置いた割り当てのいつまで。
     * @public
     */
    until?: Date | undefined;
    /**
     * 判じに使った、頼んだ時に空けていなかった割り当ての数。
     * @public
     */
    holding: number | undefined;
}
/**
 * @public
 */
export interface ImportHandAsksInput {
    asks?: HandAsk[] | undefined;
    answers?: HandAnswer[] | undefined;
    /**
     * 入れる者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface ImportHandAsksOutput {
    /**
     * 新しく足した頼みの数。
     * @public
     */
    asksAdded: number | undefined;
    /**
     * 前から在った頼みの数。
     * @public
     */
    asksKnown: number | undefined;
    /**
     * 新しく足した答えの数。
     * @public
     */
    answersAdded: number | undefined;
    /**
     * 前から在った答えの数。
     * @public
     */
    answersKnown: number | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * 判じないで入れる割り当ての記録（host の file の仕組みが書いた割り当て）。
 * 同じ Key・同じ始まり（秒まで）の割り当てを、同じ割り当てと見る。
 * @public
 */
export interface PermitRecord {
    key: string | undefined;
    project: string | undefined;
    what: string | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    until: Date | undefined;
    light?: boolean | undefined;
    raw?: boolean | undefined;
    holdsPushes?: boolean | undefined;
    kinds?: Kind[] | undefined;
    runs?: number | undefined;
    per30?: number | undefined;
    /**
     * 消した時刻（消した割り当ての記録）。`removedHow` と一緒に書く。
     * @public
     */
    removed?: Date | undefined;
    /**
     * 割り当ての消し方。
     * @public
     */
    removedHow?: RemoveHow | undefined;
}
/**
 * 判じないで入れる回の記録（host の file の仕組みが書いた回）。同じ `id` の回を、同じ回と見る。
 * @public
 */
export interface RunRecord {
    /**
     * 回の id（英数字と `-` の 8 字から 64 字）。
     * @public
     */
    id: string | undefined;
    key: string | undefined;
    project: string | undefined;
    role?: string | undefined;
    /**
     * 種（cargo・vitest などのほか、撮りの `shot` も書ける）。
     * @public
     */
    kind: string | undefined;
    /**
     * 回の流し方。
     * @public
     */
    mode: RunMode | undefined;
    /**
     * 始まり。
     * @public
     */
    at: Date | undefined;
    /**
     * 割り当ての始まり。`mode` が `permit`・`raw` の回に要る（Key と始まりの合う割り当てに結ぶ）。
     * @public
     */
    permitFrom?: Date | undefined;
    light?: boolean | undefined;
    worktree: string | undefined;
    /**
     * 無ければ `worktree` と同じ。
     * @public
     */
    realWorktree?: string | undefined;
    repo?: string | undefined;
    dir: string | undefined;
    shape: string | undefined;
    /**
     * 無ければ空。
     * @public
     */
    print?: string | undefined;
    target?: string | undefined;
    command: string | undefined;
    /**
     * 無ければ 0。
     * @public
     */
    load1?: number | undefined;
    pid?: number | undefined;
    pidStarted?: string | undefined;
    idle?: boolean | undefined;
    /**
     * 最後の心拍。
     * @public
     */
    beat?: Date | undefined;
    /**
     * 終わり（終わった回の記録）。
     * @public
     */
    ended?: Date | undefined;
    /**
     * 無ければ `end`。
     * @public
     */
    endedHow?: RunEndedHow | undefined;
    seconds?: number | undefined;
    status?: number | undefined;
    signal?: string | undefined;
    stopped?: string | undefined;
    stuck?: boolean | undefined;
    built?: number | undefined;
}
/**
 * @public
 */
export interface ImportRecordsInput {
    permits?: PermitRecord[] | undefined;
    replacePermits?: boolean | undefined;
    runs?: RunRecord[] | undefined;
    /**
     * 入れる者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface ImportRecordsOutput {
    /**
     * 入れた時に「手の道の間」だったか。
     * @public
     */
    manual: boolean | undefined;
    /**
     * 新しく足した割り当ての数。
     * @public
     */
    permitsAdded: number | undefined;
    /**
     * 前から在った割り当ての数（中身は記録に合わせた）。
     * @public
     */
    permitsKnown: number | undefined;
    /**
     * `replacePermits` で消した事にした割り当ての数。
     * @public
     */
    permitsRemoved: number | undefined;
    /**
     * 新しく足した回の数。
     * @public
     */
    runsAdded: number | undefined;
    /**
     * 前から在った回の数。
     * @public
     */
    runsKnown: number | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ListAsksInput {
}
/**
 * @public
 */
export interface ListAsksOutput {
    asks: Ask[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ListHistoryInput {
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    until: Date | undefined;
}
/**
 * @public
 */
export interface ListHistoryOutput {
    permits: PermitRecord[] | undefined;
    runs: RunRecord[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ListNoticesInput {
}
/**
 * 知らせ（環境の受け持ちに見てほしい出来事）。
 * @public
 */
export interface Notice {
    id: number | undefined;
    /**
     * 知らせの種類。
     * @public
     */
    kind: NoticeKind | undefined;
    /**
     * 控えた時刻。
     * @public
     */
    at: Date | undefined;
    key?: string | undefined;
    /**
     * 関わる回。
     * @public
     */
    run?: Run | undefined;
    /**
     * 関わる割り当て。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 関わる頼み。
     * @public
     */
    ask?: Ask | undefined;
}
/**
 * @public
 */
export interface ListNoticesOutput {
    notices: Notice[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ListPermitsInput {
}
/**
 * @public
 */
export interface ListPermitsOutput {
    permits: Permit[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ListRunsInput {
}
/**
 * @public
 */
export interface ListRunsOutput {
    runs: Run[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface PlacePermitInput {
    /**
     * 割り当てを受けるメンバーの Key（空白と `|` を含まない）。
     * @public
     */
    key: string | undefined;
    /**
     * 割り当てる者の project の名。
     * @public
     */
    project: string | undefined;
    /**
     * 何を流すか（1 行。` | ` を含まない）。
     * @public
     */
    what: string | undefined;
    /**
     * 長さ（分。1 から `maxMinutes` まで）。
     * @public
     */
    minutes: number | undefined;
    /**
     * 始まり。無ければ今。今より前と、今から `maxAheadHours` より先は断る。
     * @public
     */
    start?: Date | undefined;
    /**
     * 軽い割り当て。種が要り、種は cargo・vitest・playwright・shot だけ。`raw`・`holdsPushes` と並べない。
     * shot（撮り）の軽い割り当てと playwright の軽い割り当ては重ねない。
     * @public
     */
    light?: boolean | undefined;
    /**
     * 名指しの割り当て（0.6.0）。重なる間は、内の回を軽い形で流す条件で、ほかの重ねてよい割り当て 1 つと重ねてよい。
     * 種が要り、種は cargo・vitest・playwright・shot だけ。`light`・`raw`・`holdsPushes` と並べない。
     * @public
     */
    pair?: boolean | undefined;
    raw?: boolean | undefined;
    holdsPushes?: boolean | undefined;
    kinds?: Kind[] | undefined;
    /**
     * 割り当ての内の回数の上限（1 から `maxRuns` まで）。
     * @public
     */
    runs?: number | undefined;
    /**
     * 30 分の内の回数の上限（1 から `maxRuns` まで。`runs` 以下）。
     * @public
     */
    per30?: number | undefined;
    /**
     * 呼ぶ側が host で読んだ 1 分の load。軽い割り当てを重ねる時にだけ使う。
     * @public
     */
    load1?: number | undefined;
    /**
     * 列で待っている頼みの id。置けた時に、Key の合うその頼みを「置いた」にして列から外す
     * （環境の受け持ちが、判じを待つ頼みに手で割り当てる時）。名指した頼みは、今見た事にする
     * （置けなくても、そこから `keeperWaitMinutes` は列に残る）。この Key の待っている頼みに無ければ 400
     * （置いた・取り下げた・列から外した頼みには置かない）。
     * @public
     */
    askId?: string | undefined;
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
    /**
     * 置く者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface PlacePermitOutput {
    /**
     * 割り当てを置いた結果。
     * @public
     */
    outcome: PlaceOutcome | undefined;
    /**
     * 置いた割り当て（`placed` の時）。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 重なる割り当て（`busy`・`load` の時）。
     * @public
     */
    holding: Permit[] | undefined;
    /**
     * 同じ長さの割り当てが入る、いちばん早い始まり（`busy` の時）。`running` の時は、相手の回の上限の終わり。
     * @public
     */
    free?: Date | undefined;
    /**
     * 判じた時の今。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface PutLinesInput {
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
    /**
     * 替えた者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface PutLinesOutput {
    /**
     * 判じに使う線の値の組。正は呼ぶ側（roster）の定数で、resource-scheduler は受けた組を覚える。
     * 判じる操作は、この組を一緒に受け、覚えた組と違えば 409 `LinesMismatch` で断る（呼ぶ者ごとに違う値で判じない）。
     * どの値も 1 以上。
     * @public
     */
    lines: Lines | undefined;
}
/**
 * @public
 */
export interface PutScopeInput {
    /**
     * 自動で割り当ててよい範囲（環境の受け持ちが置く）。
     * @public
     */
    scope: Scope | undefined;
    /**
     * 置く者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface PutScopeOutput {
    /**
     * 自動で割り当ててよい範囲（環境の受け持ちが置く）。
     * @public
     */
    scope: Scope | undefined;
}
/**
 * @public
 */
export interface RemovePermitInput {
    key: string | undefined;
    /**
     * 消す割り当ての始まり。
     * @public
     */
    from: Date | undefined;
    /**
     * 割り当ての消し方。
     * @public
     */
    how: RemoveHow | undefined;
    /**
     * 消す者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface RemovePermitOutput {
    removed: boolean | undefined;
    /**
     * 消した割り当て。
     * @public
     */
    permit?: Permit | undefined;
    /**
     * 消さなかった時の、その Key の残っている割り当て。
     * @public
     */
    others: Permit[] | undefined;
}
/**
 * @public
 */
export interface ReplayHandAsksInput {
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    from: Date | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    until: Date | undefined;
    /**
     * 判じに使う線の値の組（呼ぶ側が持つ物。覚えている組とは照らさず、覚えもしない）。
     * @public
     */
    lines: Lines | undefined;
}
/**
 * @public
 */
export interface ReplayHandAsksOutput {
    items: HandReplay[] | undefined;
    /**
     * 判じに使った範囲。
     * @public
     */
    scope: Scope | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface ReportGoneInput {
    /**
     * host が「居ない」と確かめた回（1 個から 200 個）。
     * @public
     */
    gone: GoneRun[] | undefined;
    /**
     * 呼ぶ者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface ReportGoneOutput {
    /**
     * この呼びで、終わった回にした回の id（`gone` に並べた順）。
     * @public
     */
    ended: string[] | undefined;
    /**
     * この呼びで、止めきれなかった process の印を外した回の id（`gone` に並べた順）。
     * @public
     */
    cleared: string[] | undefined;
    /**
     * 時刻（RFC 3339）。
     * @public
     */
    now: Date | undefined;
}
/**
 * @public
 */
export interface SetAutoInput {
    /**
     * 効かせるなら真、止めるなら偽。
     * @public
     */
    on: boolean | undefined;
    /**
     * 替える者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface SetAutoOutput {
    auto: boolean | undefined;
}
/**
 * @public
 */
export interface SetManualInput {
    /**
     * 「手の道の間」にするなら真、外すなら偽。
     * @public
     */
    on: boolean | undefined;
    /**
     * 替える者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface SetManualOutput {
    manual: boolean | undefined;
    /**
     * 替える前の状態。
     * @public
     */
    was: boolean | undefined;
}
/**
 * @public
 */
export interface TakeNoticeInput {
    id: number | undefined;
    /**
     * 受け取る者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface TakeNoticeOutput {
    /**
     * この呼びで受け取った（もう受け取ってあった・知らない番号なら偽）。
     * @public
     */
    taken: boolean | undefined;
}
/**
 * @public
 */
export interface WithdrawAskInput {
    id: string | undefined;
    /**
     * 取り下げる者の名（記録に残す）。
     * @public
     */
    by: string | undefined;
}
/**
 * @public
 */
export interface WithdrawAskOutput {
    /**
     * この呼びで取り下げた（待っていない頼み・知らない id なら偽）。
     * @public
     */
    withdrawn: boolean | undefined;
    /**
     * 頼みの今（知らない id なら無い）。
     * @public
     */
    ask?: Ask | undefined;
}
