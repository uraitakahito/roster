// バージョンが違う container を上げる手順（t-q6sq）。roster setup はバージョンを上げない（setup.ts の決め #3）。
// バージョンが違う物ごとに、上から順に打つ 1 行（写し・pull・作り直し・名が引けるまでの待ち・確かめ）と、読む頁・実行する人・戻し方を組んで出すだけ。
// 頁は公開の docs（GitHub Pages）だけを指す（ほかの環境・project の外の folder で打っても開ける。repo の中の path と 127.0.0.1 の頁は出さない）。
import { MARK_MOUNT, MODEL_MOUNT, SIGN_MOUNT, SKINS_MOUNT } from './board.ts';
import { pinnedImage, readPinned, type PinnedName } from './images.ts';
import type { Read } from './probe.ts';
import { shellQuote } from './shell.ts';

/** 動いている container の様子（container inspect と、その image の image inspect から）。 */
export interface Running {
  /** 動いている container の名（前の名のこともある）。 */
  name: string
  /** 使っている image の参照（tag か digest）。 */
  reference: string
  /** 今の container の環境変数（`K=V`）。 */
  env: string[]
  /** 使っている image のバージョン（tag か、image の label から）。読めなければ undefined。 */
  version?: string
  /** image の既定の環境変数（`K=V`）。読めなければ undefined。 */
  imageEnv?: string[]
  /** 止まっている（写しを取るには、先に今のバージョンのまま起こす）。 */
  stopped?: boolean
  /**
   * 今の container の mount（container inspect の configuration.mounts を declared-run.ts の mountFlag で読んだ物。local-62）。value は `-v` の値で、
   * 写せない mount には無い（行き先が読めなければ destination も無い）。欄が読めなければ undefined（mount が無いとは読まない）。
   */
  mounts?: Array<{ destination?: string, value?: string }>
}

/** 段 9（設定が宣言した container）の上げる物の、段 3〜8 と違う所（t-vrwz）。 */
export interface DeclaredUpgrade {
  /** 見出しに出す名（環境の名）。 */
  label: string
  /** 目当てのバージョン（repo の release の tag か、バージョンの file）。 */
  version: string
  /** 取って起こす image の参照（`<image>:<tag>@sha256:…`）。 */
  image: string
  recipe: HandRecipe
}

/** 上げる物 1 つ。 */
export interface TargetBase {
  /** 作り直す container の名（新しい名）。 */
  name: string
  running: Running
  /** 新しい名で作る 1 行（setup.ts の serviceRuns。-e は今の container の値に替える。given の名の -e は替えない。今の container の -v のうち、1 行に無い行き先の物を足す）。 */
  run: string[]
  /** roster が設定から値を決めて渡す -e の名（castlist の castlist-frame）。今の container が持っていても、命令は断らず、手順は設定の値を出す。 */
  given?: string[]
  /** 頁の URL の頭（castlist・artifact-shelf・message-records の /api/backup を呼ぶ所）。 */
  base?: string
}

/**
 * 段 3〜8 の物は pinned（バージョンの file）で、段 9 の物は declared で上げる。
 * 段 9 の run は組み終えた 1 行（env は許す名だけ。setup.ts の declaredRun）で、carryRun を通さない（今の container の env と mount を足さない）。
 */
export type Target = (TargetBase & { pinned: PinnedName, declared?: undefined }) | (TargetBase & { pinned?: undefined, declared: DeclaredUpgrade });

const DOCS = 'https://uraitakahito.github.io';

/**
 * lightboard を作り直す時に、今の container に在っても写さない -e。前の鍵 LIGHTBOARD_PAGETRAY_URL（AI-110）と、読まなくなった
 * LIGHTBOARD_FOUR_KEYS_URL（AI-114）・LIGHTBOARD_GITHUB_MARK_FILE（1.36.0 で紋の看板を外した。t-c53r）・LIGHTBOARD_MODEL_FILE（1.36.0 で床の置物を
 * 外した）と、作る 1 行が設定の sign-model-file から mount と一緒に渡す LIGHTBOARD_SIGN_MODEL_FILE（写すと、file を消した後も mount の無い path が
 * 渡り続ける。review-17 の指摘 1 と同じ訳）。設定の skins-dir から渡す LIGHTBOARD_SKINS_DIR も同じ。
 */
export const LIGHTBOARD_RETIRED = ['LIGHTBOARD_PAGETRAY_URL', 'LIGHTBOARD_FOUR_KEYS_URL', 'LIGHTBOARD_GITHUB_MARK_FILE', 'LIGHTBOARD_MODEL_FILE', 'LIGHTBOARD_SIGN_MODEL_FILE', 'LIGHTBOARD_SKINS_DIR'];

/**
 * lightboard を作り直す時に、今の container に在っても写さない mount の行き先（local-62）。看板のモデルの folder は、作る 1 行が設定の
 * sign-model-file の file が在る時だけ付ける。在れば作る 1 行に同じ行き先が在るので写さず、外した後に写すと無い folder の -v で起きなくなる。
 * スキンの folder（設定の skins-dir）も同じ。前の GitHub の mark の folder（t-c53r）と床の置物のモデルの folder（手で足した mount）は、1.36.0 から
 * 読まないので写さない。
 */
export const LIGHTBOARD_RETIRED_MOUNTS = [MARK_MOUNT, MODEL_MOUNT, SIGN_MOUNT, SKINS_MOUNT];

/** 物ごとの決まり（手で打つ物）。 */
export interface HandRecipe {
  /** 読む頁と、その中の見出し。 */
  docs: string
  /** 実行する人（「TPM に相談」の手続き）。 */
  who: string
  /** バージョンを上げる前の写し（無ければ、data の在り処の一言）。 */
  backup: (base: string | undefined) => string[] | string
  /** ほかの container から名（.box）で引かれるか（作り直した後、DNS に新しい IP が載るまで待つ）。 */
  dns: boolean
  /** 確かめが通らない時（今の参照を受ける）。 */
  restore: (current: string) => string
  /** 戻せない移行を越える時に、作り直す前に試すこと。 */
  trial?: string
  /**
   * 前の名の container から入れ替える時（volume も替わるので、作り直しの 1 行では上げない。AI-110）。roster が起きる前（setup が前の名のせいで
   * 後の段を作れない時）は、HUMAN が素の命令で打つ短い行を出す（local-27）。fromVolume・fromDb は前の volume と中の DB の file の名、toDb は新しい DB の file の名。
   */
  moved?: { from: string, docs: string, why: string, fromVolume: string, fromDb: string, toDb: string }
  /** 作り直す前に、ほかの物のバージョンを見る一言（heptascope の castlist の要るバージョン）。 */
  first?: string
  /** 今の container に在っても写さない -e の名（前の名の鍵で、作り直す 1 行が新しい鍵を渡す物（AI-110）と、新しいバージョンが読まなくなった物（AI-114））。 */
  retired?: string[]
  /** 今の container に在っても写さない mount の行き先（設定から作る 1 行が決める物。local-62）。 */
  retiredMounts?: string[]
}

/** 命令が上げる物（castlist。写し・写しでの試し・作り直し・名を待つ・確かめを roster castlist upgrade がする）。 */
interface CommandRecipe {
  docs: string
  who: string
  /** 打つ 1 行。 */
  command: string
  /** 打ち方の一言（下見と移行の承認）。 */
  how: string
  /** 命令が断る時（前の名・止まっている・image の既定でない -e・作る 1 行に無い mount）の手の手順。打つのは HUMAN（refusedWhy）。 */
  hand: HandRecipe
}

type Recipe = HandRecipe | CommandRecipe;

const devops = (env: string): string => `DevOps Engineer メンバー（container の行の頭に roster infra run ${env} -- を付けて打つ。TPM メンバーに頼む）`;
/**
 * roster が起きる前（setup が前の名のせいで後の段を作れない時）の実行する人（local-27）。roster infra run は役の無い HUMAN を断り、DevOps Engineer
 * メンバーは roster が起きるまで居ないので、HUMAN が素の命令で打つ（guard は HUMAN の terminal に効かない）。素の手は infra.jsonl に残らない。
 */
const HUMAN_BEFORE_ROSTER = 'HUMAN（Claude Code の外の terminal で、下の行をそのまま打つ。行の頭に roster infra run は付けない。roster がまだ起きないので、メンバーには頼めない。素の手は記録（infra.jsonl）に残らないので、date -u の時刻を控えて、roster が起きた後に TPM メンバーに伝える）';
/** 「バージョンを上げる手順」の頭の 1 行（local-27。latest で取ろうとして落ちた）。 */
export const NO_LATEST = 'image に latest の tag は無い（バージョンの tag だけ）。下に書いたバージョンと digest で取る。';
const rerun = (current: string): string => `前のバージョン（${current}）の image を使い、同じ 1 行の命令で起動し直す`;
// 置き場の写し（ページ・メッセージの本文が全て入る）は、repo ごとの folder（無ければ 700）に、umask 077 で 600 で作る
// （castlist の hand.backup と同じ形。各 repo の run.md の「DB の写しを取る」も同じ。t-9z75）。
const ownBackup = (name: string, url: string): string[] => [
  `mkdir -p -m 700 ~/${name}-backups`,
  `B=~/${name}-backups/${name}-$(date +%Y%m%d-%H%M).db`,
  `(umask 077 && curl -fsS -o "$B" ${url}/api/backup)`,
];

const RECIPES: Record<PinnedName, Recipe> = {
  'castlist': {
    docs: `${DOCS}/roster/operations/ の「セッションの台帳（castlist）」の「castlist のバージョンを上げる」`,
    who: 'DevOps Engineer メンバー（roster castlist upgrade。TPM メンバーに頼む）',
    command: 'roster castlist upgrade',
    how: '写し・写しでの試し・作り直し・名を待つ・確かめは命令がする。先に --dry-run で下見し、20（移行がある）なら、出た 1 行の手続き（環境 castlist-migrate）の後に --migrate を付けて打つ',
    hand: {
      docs: `${DOCS}/castlist/run.html の「バージョンを上げる」`,
      who: 'HUMAN（自分の端末で打つ。メンバーは打てない）',
      // curl が落ちたら sqlite3 を動かさない（無い file を、sqlite3 は空の DB として開く。review-1 の指摘 3）。
      // 数えるのは表 events（castlist の初めの移行 0001 から、どのバージョンでも同じ名。castlist の手順の頁と同じ数え方）。
      // 名の替わる表（4.x までの actors が 5.0.0 から sessions）を名指すと、写しを取る今のバージョンによっては落ちる（t-4qug）。
      // 写しの中身はメンバーの作業の記録なので、置き場の folder（無ければ 700）に、本人だけが読める形（umask 077 で 600）で作る。
      // 命令（roster castlist upgrade の writeBackup）と同じ置き場（t-9z75）。
      backup: base => [
        'mkdir -p -m 700 ~/castlist-backups',
        `B=~/castlist-backups/castlist-backup-$(date +%Y%m%d-%H%M).db`,
        `(umask 077 && curl -fsS -o "$B" ${base ?? 'http://127.0.0.1:8802'}/api/backup) && sqlite3 "$B" 'select count(*) from events'`,
      ],
      dns: true,
      restore: current => `移行が当たる前なら、${rerun(current)}。当たった後は、写し（~/castlist-backups/castlist-backup-<日時>.db）から戻す（同じ頁の「バックアップからリストアする」）`,
      trial: '写しを別の folder に置き、新しいバージョンをその写しで別の口に起こして、移行が流れて数が前と同じかを見る（手順の頁の 3。試しの物は消す）',
    },
  },
  'nats': {
    docs: `${DOCS}/roster/operations/ の「メッセージキュー（NATS）」の「バージョンを上げる」`,
    who: devops('nats'),
    backup: () => 'data は volume（roster-nats-data）に残るので、写しは要らない',
    dns: false,
    restore: rerun,
  },
  'artifact-shelf': {
    docs: `${DOCS}/artifact-shelf/run.html の「バージョンを上げる」`,
    who: devops('artifact-shelf'),
    backup: base => ownBackup('artifact-shelf', base ?? 'http://127.0.0.1:8801'),
    dns: true,
    restore: current => `${rerun(current)}（移行が足されたバージョンなら、取った写しから戻す。同じ頁）`,
  },
  // メッセージの記録（4.x までの名 pagetray。AI-110 で 5.0.0 から名を替えた）。環境の名は、前の名の物を片付けるまで pagetray のまま。
  'message-records': {
    docs: `${DOCS}/message-records/run.html の「バージョンを上げる」`,
    who: devops('pagetray'),
    backup: base => ownBackup('message-records', base ?? 'http://127.0.0.1:8806'),
    dns: true,
    restore: current => `${rerun(current)}（移行が足されたバージョンなら、取った写しから戻す。同じ頁）`,
    moved: {
      from: 'pagetray.box',
      docs: `${DOCS}/roster/operations/ の「メッセージの記録（message-records）」の「pagetray.box から入れ替える」`,
      why: '前の名 pagetray.box（volume pagetray-data-v2）から、DB を新しい volume message-records-data-v1 に写して入れ替える（5.0.0 は前の名の環境変数があると起きず、DB の file の名も替わる）。作り直しの 1 行では上げない。前の container と volume は消さない（戻す道）',
      fromVolume: 'pagetray-data-v2',
      fromDb: 'pages.db',
      toDb: 'message-records.db',
    },
  },
  // 画面のサーバー（t-5f7p の P3 で callboard から入れ替えた。setup の段 7 が作る。board.ts）。
  'lightboard': {
    docs: `${DOCS}/roster/operations/ の「画面のサーバー（lightboard）」の「バージョンを上げる」`,
    who: devops('lightboard'),
    backup: () => 'data は無いので、写しは要らない',
    dns: false,
    restore: rerun,
    // メッセージの記録の前の鍵（AI-110）。作り直す 1 行は新しい鍵 LIGHTBOARD_MESSAGE_RECORDS_URL を渡すので、前の鍵は写さない（lightboard 1.12.0 から前の鍵は読まない）。
    // four-keys の聞く先（AI-114）。lightboard 1.17.0 で Four Keys の画面を four-keys-view に移し、この設定を読まなくなったので写さない（作る 1 行も渡さない）。
    retired: LIGHTBOARD_RETIRED,
    retiredMounts: LIGHTBOARD_RETIRED_MOUNTS,
  },
  // ローカルの課題（setup の段 8 が作る。local-27）。写しの数え方は local-issues の docs の「控えを取る」と同じ（表 issues）。
  'local-issues': {
    docs: `${DOCS}/local-issues/run.html の「バージョンを上げる」`,
    who: devops('local-issues'),
    backup: (base = 'http://127.0.0.1:8811') => [
      'mkdir -p -m 700 ~/local-issues-backups',
      'B=~/local-issues-backups/local-issues-$(date +%Y%m%d-%H%M).db',
      `(umask 077 && curl -fsS -o "$B" ${base}/api/backup) && sqlite3 "$B" 'select count(*) from issues'`,
    ],
    dns: false,
    restore: current => `${rerun(current)}（移行が足されたバージョンなら、取った写しから戻す。同じ頁の「控えから戻す」）`,
    // 出してよい owner の一覧の初めの値（一覧の行が無い時だけ入る）。作る 1 行と同じく、作り直す 1 行にも写さない（serviceRuns の注）。
    retired: ['LOCAL_ISSUES_ALLOWED_OWNERS'],
  },
  // 使用量を見る画面（setup の段 9 で、heptascope の repo の宣言が起こす物。バージョンと digest は .heptascope-version。t-vrwz）。
  'heptascope': {
    docs: `${DOCS}/roster/operations/ の「使用量を見る画面（heptascope）」の「バージョンを上げる」`,
    who: devops('heptascope'),
    backup: () => 'data は無いので、写しは要らない',
    dns: false,
    restore: current => `この repo の .heptascope-version を前のバージョンに戻す PR を先に入れてから、${rerun(current)}（同じ頁の「戻す」）`,
    first: 'castlist が、上げる先の heptascope に要るバージョンより古くないか（heptascope の CHANGELOG と同じ頁の「バージョンを上げる」。古ければ castlist を先に上げる）',
  },

  // 用語集の画面（setup の段 9 で、glossary-view の repo の宣言が起こす物。バージョンと digest は .glossary-view-version。GLOSSARY-3）。
  'glossary-view': {
    docs: `${DOCS}/roster/operations/ の「用語集の画面（glossary-view）」の「バージョンを上げる」`,
    who: devops('glossary-view'),
    backup: () => 'data は無いので、写しは要らない',
    dns: false,
    restore: current => `この repo の .glossary-view-version を前のバージョンに戻す PR を先に入れてから、${rerun(current)}（同じ頁の「戻す」）`,
    first: 'glossary-server が、上げる先の glossary-view に要るバージョンより古くないか（glossary-view の CHANGELOG。古ければ glossary-server を先に上げる）',
  },
};

/** バージョンの file を持つ物の、手で打つ決まり（段 9 の heptascope・glossary-view。command で上げる castlist は返さない）。 */
export function handRecipe(name: PinnedName): HandRecipe | undefined {
  const recipe = RECIPES[name];
  return 'command' in recipe ? undefined : recipe;
}

/**
 * 段 9 の、バージョンの file を持たない物の決まり（t-vrwz）。頁は宣言の version.docs。写しは repo ごとに違うので頁を指すだけ。
 * dns は、ほかの container が名で引く物（.box で終わる名）。
 */
export function declaredRecipe(d: { env: string, docs: string, data: boolean, dns: boolean }): HandRecipe {
  return {
    docs: d.docs,
    who: devops(d.env),
    // 写しは配列で返す（止まっている時に「先に今のバージョンのまま起こす」の行を、段 3〜8 と同じく出すため）。
    backup: () => d.data
      ? [`手順の頁（${d.docs}）の写しの手順で取る（写し方は repo ごとに違い、roster は持たない）`]
      : 'data は無いので、写しは要らない',
    dns: d.dns,
    restore: rerun,
  };
}

/** 越える時に知らせるバージョン（読む側を先に上げる・戻せない移行）。castlist の CHANGELOG の 3.0.0 から。 */
interface Milestone {
  version: string
  /** 先に上げる読む側。 */
  readers?: string
  /** 戻せない訳。 */
  irreversible?: string
  /** 先に上げる読む側のバージョンの見方（roster setup が見ない物）。 */
  check?: string
  /** 上げた直後に替える読む側（roster setup が見ない物）。 */
  after?: string
}

const MILESTONES: Partial<Record<PinnedName, Milestone[]>> = {
  'castlist': [{
    version: '3.0.0',
    readers: 'callboard を v4.1.0 以上・hexascope を v0.20.0 以上にしてから（3.0.0 は使用量の前の名を外す）',
    irreversible: '3.0.0 は起きる時に移行 0004 を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
    check: 'hexascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る',
  }, {
    version: '3.1.0',
    irreversible: '3.1.0 は起きる時に移行 0005（仕事の出来事の表 work を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '3.2.0',
    irreversible: '3.2.0 は起きる時に移行 0006（リクエストの間隔と cache の表 cache_gaps）と 0007（道具の呼びの表 tool_events）を当てる（どちらも表を足すだけ）。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '4.0.0',
    irreversible: '4.0.0 は起きる時に移行 0008（表 cache_gaps の名を request_intervals に替える）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
    after: `hexascope を v0.29.0 と新しい設定（HEXASCOPE_SOURCES・HEXASCOPE_SOURCE_HOSTS の名を request-intervals に替え、HEXASCOPE_SOURCE_ALIASES=castlist-cache=request-intervals を足す）に、castlist の直後に替える（DevOps Engineer メンバーに頼む。${DOCS}/roster/operations/ の「使用量を見る画面（hexascope）」。roster setup は hexascope のバージョンを上げない）`,
  }, {
    version: '4.1.0',
    after: `hexascope を v0.30.0 に、castlist の直後に替える（4.1.0 は道具の呼びとリクエストの間隔の frame の列を session に替えたので、それまで hexascope はこの 2 つの表を使用量と結べない。DevOps Engineer メンバーに頼む。${DOCS}/roster/operations/ の「使用量を見る画面（hexascope）」。roster setup は hexascope のバージョンを上げない）`,
  }, {
    version: '5.0.0',
    readers: 'callboard を v5.1.0 以上・artifact-shelf を v1.1.0 以上・message-records（前の名 pagetray）を v3.1.0 以上・hexascope を v0.30.0 以上にしてから（5.0.0 は 4.1.0 で非推奨にした前の名の操作と欄を消す）',
    irreversible: '5.0.0 は起きる時に移行 0009（表と列の名をセッションの名に替える）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
    check: 'hexascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る',
  }, {
    version: '6.0.0',
    readers: 'heptascope を v0.35.0 以上にしてから（6.0.0 は frame の受け渡しの名を heptascope/1 に替える。0.34.x までの hexascope はその frame を断り、データが出ない）',
    check: 'heptascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る',
  }, {
    version: '6.1.0',
    irreversible: '6.1.0 は起きる時に移行 0010（セッションに列 cli、使用量に列 effort_id を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '6.2.0',
    irreversible: '6.2.0 は起きる時に移行 0011（待ちの表 waits を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '6.4.0',
    irreversible: '6.4.0 は起きる時に移行 0012（使用量に長い入力の割増の列 3 つを足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '6.5.0',
    irreversible: '6.5.0 は起きる時に移行 0013（待ちの表 waits を作り直して、種類の CHECK に新しい種類を足す。前の行はそのまま写す）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }, {
    version: '7.0.0',
    after: `heptascope を v0.40.0 に、castlist と間を空けずに続けて替える（7.0.0 は frame の列の欄 agg を aggregate に替える。heptascope 0.40.0 が先なら、castlist が 7.0.0 になるまで castlist のデータソースは読めない。castlist が先なら、heptascope が 0.40.0 になるまで、0.39.x は比・最大の列を違う値で出す。上げた後、開いている heptascope の画面は読み込み直す。DevOps Engineer メンバーに頼む。${DOCS}/roster/operations/ の「使用量を見る画面（heptascope）」。roster setup は heptascope のバージョンを上げない）`,
  }, {
    version: '7.3.0',
    irreversible: '7.3.0 は起きる時に移行 0014（セッションに外へ書く名の列 external_key を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }],
  'local-issues': [{
    version: '0.3.0',
    irreversible: '0.3.0 は起きる時に移行 0002（課題に対・親・読めない印の欄を足す）を当てる。当てた後は、0.2.1 までのバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }],
  'message-records': [{
    version: '5.1.0',
    irreversible: '5.1.0 は起きる時に移行 0007（列 pm_input_at の名を ceo_input_at に替えるだけ。値は動かさない）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
  }],
};

/** `1.2.3` の比べ（頭の v は外す。数でない所は 0 と読む）。 */
export function compare(a: string, b: string): number {
  const parts = (v: string): number[] => v.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map(p => Number.parseInt(p, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** 今のバージョンから roster のバージョンへ上げる時に越えるバージョン（今のバージョンが読めなければ、全て越えると読む）。 */
function crossed(name: PinnedName, current: string | undefined, target: string): Milestone[] {
  return (MILESTONES[name] ?? []).filter(m => compare(m.version, target) <= 0 && (current === undefined || compare(current, m.version) < 0));
}

/** 目当てのバージョン（段 3〜8 はバージョンの file、段 9 は declared）。 */
const targetVersion = (root: string, t: Target): string => t.pinned === undefined ? t.declared.version : readPinned(root, t.pinned).version;

/** 越えるバージョン（段 9 の物は roster が持たない）。 */
const marksOf = (root: string, t: Target): Milestone[] => t.pinned === undefined ? [] : crossed(t.pinned, t.running.version, targetVersion(root, t));

/** 参照の tag のバージョン（`…:v1.2.3`・`nats:2.15.3`。digest だけの参照は undefined）。 */
export function tagVersion(reference: string): string | undefined {
  const last = (reference.split('/').at(-1) ?? '').split('@')[0] ?? '';
  const tag = last.includes(':') ? last.slice(last.indexOf(':') + 1) : '';
  return /^v?\d/.test(tag) ? (tag.startsWith('v') ? tag : `v${tag}`) : undefined;
}

/** 注に出す今のバージョン（読めなければ参照そのもの）。 */
export const shownVersion = (r: Running): string => r.version ?? (r.reference || '不明');

/** 一覧と見出しに出す今のバージョン（バージョンが同じで digest だけが違う時は、そう書く。review-1 の指摘 5）。 */
const shownFrom = (root: string, t: Target): string => t.running.version === targetVersion(root, t) ? `${shownVersion(t.running)}（digest が違う: ${t.running.reference || '不明'}）` : shownVersion(t.running);

/**
 * 今の container の mount のうち、作る 1 行に無い物（local-62）。1 行の -v に同じ行き先が在る物と、retired の行き先の物は数えない（行き先が同じなら
 * 1 行が勝つ。volume の名と設定の folder は roster が決める）。add は写せる物の `-v` の値、left は写せない物も含めた行き先（読めなければ「行き先の読めない物」）。
 * unmounted は、写せない物が残ったか、mount の欄が読めない（mount が無いとは読まない）。carryRun と、castlist の命令が断るか（refusedWhy・命令の段 0）が使う。
 */
export function extraMounts(run: string[], r: Pick<Running, 'mounts'>, retired: string[] = []): { add: string[], left: string[], unmounted: boolean } {
  // 1 行の -v の行き先（`<source>:<行き先>[:ro]`）。
  const destinations = new Set(run.filter((_, i) => run[i - 1] === '-v').map(w => w.replace(/:ro$/, '').split(':').at(-1) ?? ''));
  const rest = (r.mounts ?? []).filter(m => m.destination === undefined || (!destinations.has(m.destination) && !retired.includes(m.destination)));
  return {
    add: rest.flatMap(m => m.value === undefined ? [] : ['-v', m.value]),
    left: rest.map(m => m.destination ?? '行き先の読めない物'),
    unmounted: r.mounts === undefined || rest.some(m => m.value === undefined),
  };
}

/**
 * 新しい名で作る 1 行に、今の container の値を写す（local-62 までの名 carryEnv）。
 * -e: 1 行の -e を今の値にし、今の container が足した -e も写す。fixed は、設定が値を決める -e の名（castlist の castlist-frame）で、
 * 今の値に替えない（設定が勝つ）。retired は、今の container に在っても写さない -e の名（前の名の鍵（AI-110）と、新しいバージョンが読まなくなった物（AI-114））。
 * image の既定の env が読めなければ、足した -e は写さない（unread）。
 * -v: 今の container の mount のうち、1 行の -v に同じ行き先が無く、retiredMounts にも無い物を写す（行き先が同じなら 1 行が勝つ。volume の名と
 * 設定の folder は roster が決める）。残った写せない mount と、mount の欄が読めない時は unmounted（足さずに、手で足す一言を出す）。
 * mount は env と別の欄なので、env が読めなくても写す。足す物は image の前に、-v・-e の順に置く。
 */
export function carryRun(run: string[], image: string, r: Running, fixed: string[] = [], retired: string[] = [], retiredMounts: string[] = []): { argv: string[], unread: boolean, unmounted: boolean } {
  const current = new Map(r.env.filter(e => e.indexOf('=') > 0).map(e => [e.slice(0, e.indexOf('=')), e] as const));
  const argv = run.map((w, i) => {
    if (run[i - 1] !== '-e') return w;
    const key = w.slice(0, w.indexOf('='));
    return fixed.includes(key) ? w : current.get(key) ?? w;
  });
  const given = new Set(run.filter((_, i) => run[i - 1] === '-e').map(w => w.slice(0, w.indexOf('='))));
  const { add: mounts, unmounted } = extraMounts(run, r, retiredMounts);
  const unread = r.imageEnv === undefined;
  const defaults = new Set(r.imageEnv ?? []);
  const extra = unread ? [] : [...current.entries()].filter(([k, e]) => !given.has(k) && !defaults.has(e) && k !== 'PATH' && !retired.includes(k)).flatMap(([, e]) => ['-e', e]);
  const at = argv.indexOf(image);
  const added = [...mounts, ...extra];
  return { argv: at < 0 ? [...argv, ...added] : [...argv.slice(0, at), ...added, ...argv.slice(at)], unread, unmounted };
}

/** 上げる順に並べる（setup の段の順＝呼ばれる側が先。読む側を先に上げるバージョンを越える物は、後ろへ）。 */
function ordered(root: string, targets: Target[]): Target[] {
  const late = (t: Target): boolean => marksOf(root, t).some(m => m.readers !== undefined);
  return [...targets.filter(t => !late(t)), ...targets.filter(late)];
}

/** 一覧の行の注（バージョンが違う）。 */
export function versionNote(root: string, t: Target, index: number): string {
  const target = targetVersion(root, t);
  return t.pinned === undefined
    ? `新しいバージョンがある（今は ${shownFrom(root, t)}、上げる先は ${target}）。下の「バージョンを上げる手順」の ${index + 1} を見る`
    : `バージョンが違う（今は ${shownFrom(root, t)}、roster が求めるのは ${target}）。下の「バージョンを上げる手順」の ${index + 1} を見る`;
}

/**
 * image の既定に無い環境変数（`K=V`）。作り直すと消えるので、roster castlist upgrade は断る。
 * given は、roster が設定から -e で渡す名（castlist の castlist-frame）。作り直しても roster が渡すので、数えない。
 */
export const extraEnv = (env: string[], imageEnv: string[], given: string[] = []): string[] => env.filter(e => !imageEnv.includes(e) && !given.includes(e.split('=')[0] ?? ''));

/** roster castlist upgrade が断る訳（命令の段 0 と同じ見方）。断らなければ undefined。 */
function refusedWhy(t: Target): string | undefined {
  const r = t.running;
  if (r.name !== t.name) return `前の名 ${r.name} で動いている`;
  if (r.stopped === true) return '止まっている';
  if (r.imageEnv === undefined) return 'image の既定の環境変数が読めない';
  const extra = extraEnv(r.env, r.imageEnv, t.given);
  if (extra.length > 0) return `image の既定でない環境変数（${extra.map(e => e.split('=')[0]).join('・')}）がある`;
  // 命令は作る 1 行で作り直すので、足した mount は消える（local-62・台帳 #3086）。手の手順は -v を写す。
  if (r.mounts === undefined) return 'mount が読めない';
  const { left } = extraMounts(t.run, r);
  return left.length > 0 ? `作る 1 行に無い mount（${left.join('・')}）がある` : undefined;
}

/**
 * バージョンが違う物を、上げる順に並べ、手順の行を組む。番号は返す順の物を一覧の注に使う。
 * dns は、container の名を引く DNS の番地を引く（setup.ts の dnsAddress。「待つ」の行を出す時だけ呼ぶ）。
 * beforeRoster は、setup が前の名のせいで後の段を作れない（roster が起きない）時。手で打つ物の実行する人を HUMAN の素の手にし、前の名からの入れ替えは
 * 短い行を出す（local-27。ほかの止まりでは替えない）。
 */
export function upgradeSteps(root: string, targets: Target[], dns: () => Read<string>, beforeRoster = false): { order: Target[], lines: string[] } {
  if (targets.length === 0) return { order: [], lines: [] };
  const order = ordered(root, targets);
  const lines = ['', 'バージョンを上げる手順:', '  roster setup はバージョンを上げない。下の手順を 1 から順に実行する。', '  実行する前に、それぞれの手順のページと CHANGELOG を読む。', `  ${NO_LATEST}`];
  order.forEach((t, i) => {
    const recipe = t.pinned === undefined ? t.declared.recipe : RECIPES[t.pinned];
    const image = t.pinned === undefined ? t.declared.image : pinnedImage(root, t.pinned);
    const marks = marksOf(root, t);
    // 命令が断る castlist（前の名・止まっている・既定でない -e・作る 1 行に無い mount）は、手の手順を出す（review-5 の指摘 2）。
    const why = 'command' in recipe ? refusedWhy(t) : undefined;
    const hand = 'command' in recipe && why !== undefined ? recipe.hand : recipe;
    const moved = 'command' in hand || hand.moved?.from !== t.running.name ? undefined : hand.moved;
    // roster が起きる前に替えるのは、roster を起こすのに要る前の名からの入れ替えの実行する人だけ。ほかの物は、roster が起きた後に今の実行する人に頼む
    // （local-27 の review-3 の指摘 1。NATS などの作り直しの長い 1 行を、記録の残らない素の手で打たせない）。
    const who = beforeRoster && moved !== undefined ? HUMAN_BEFORE_ROSTER : beforeRoster && hand.who.startsWith('DevOps') ? `${hand.who}。roster がまだ起きないので、roster が起きた後に頼む` : hand.who;
    lines.push(`  ${i + 1}. ${t.pinned ?? t.declared.label}  ${shownFrom(root, t)} → ${targetVersion(root, t)}`);
    lines.push(`     実行する人: ${who}${why === undefined ? '' : `。${why}ので、roster castlist upgrade は断る`}`);
    lines.push(`     手順: ${moved?.docs ?? hand.docs}`);
    if (!('command' in hand) && hand.first !== undefined) lines.push(`     先に確かめる: ${hand.first}`);
    if (moved !== undefined) {
      lines.push(`     ${moved.why}`);
      // 前の名からの入れ替えも、バージョンの file のバージョンで起こすので、越える戻せない移行を言う（local-27 の review-1 の指摘 2）。
      for (const m of marks) if (m.irreversible !== undefined) lines.push(`     注意（元に戻せない）: ${m.irreversible}`);
      if (beforeRoster) lines.push(...movedSteps(moved, t, image));
      return;
    }
    const checks = new Set<string>();
    for (const m of marks) {
      if (m.readers === undefined) continue;
      const before = order.slice(0, i).filter(o => o.pinned !== undefined && m.readers?.includes(o.pinned)).map(o => `${o.pinned} は上の ${order.indexOf(o) + 1}`);
      lines.push(`     先に済ませること: ${m.readers}${before.length > 0 ? `。${before.join('・')}` : ''}`);
      // バージョンをいくつも越える時、同じ見方は 1 度だけ出す。
      if (m.check !== undefined && !checks.has(m.check)) {
        checks.add(m.check);
        lines.push(`       ${m.check}`);
      }
    }
    if (t.running.version === undefined) lines.push('     今のバージョンが読めない（image の label が無い）。途中のバージョンの CHANGELOG も見る');
    if ('command' in hand) {
      lines.push(`     打つ（${hand.how}）:`);
      lines.push(`       ${hand.command}`);
      for (const m of marks) if (m.irreversible !== undefined) lines.push(`       注意（元に戻せない）: ${m.irreversible}`);
      for (const m of marks) if (m.after !== undefined) lines.push(`     確認が通ったらすぐに: ${m.after}`);
      return;
    }
    handSteps(lines, hand, t, image, marks, dns);
  });
  return { order, lines };
}

/** 入れ替えの短い行で、元の写す script を割る長さ（字）。 */
const MOVED_PIECE = 40;
/** 写す container の image（運用の頁の「pagetray.box から入れ替える」と同じ。読むだけで付けて写すだけに使う）。 */
export const MOVED_COPY_IMAGE = 'docker.io/library/rust:1.100.0-alpine';

/** argv の旗の値（無ければ undefined）。 */
const flagValue = (argv: string[], flag: string): string | undefined => {
  const at = argv.indexOf(flag);
  return at < 0 ? undefined : argv[at + 1];
};

/**
 * 前の名からの入れ替えの、HUMAN が素の命令で打つ短い行（local-27）。メールで送っても折り返されないように、打つ行は出力の字下げ込みで 72 字より短くする
 * （長い値は短い名に入れて足す。行の終わりのバックスラッシュでの続けは、メールで後ろに空白が付くと崩れるので使わない）。
 * 写しと起こす 1 行は運用の頁の「pagetray.box から入れ替える」の 1〜6 と同じ物で、起こす 1 行の値は setup が作る 1 行（serviceRuns）から取る。
 * 名や volume を変数で渡すので、guard の効くメンバーの道（roster infra run）では止まる。HUMAN の terminal だけで打つ形。
 */
export function movedSteps(moved: NonNullable<HandRecipe['moved']>, t: Target, image: string): string[] {
  const at = image.indexOf('@');
  const digest = image.slice(at + 1);
  const name = flagValue(t.run, '--name') ?? t.name;
  const port = flagValue(t.run, '-p') ?? '';
  const volume = flagValue(t.run, '-v') ?? '';
  const envs = t.run.flatMap((w, i) => t.run[i - 1] === '-e' ? [w] : []);
  const memory = flagValue(t.run, '-m');
  const cpus = flagValue(t.run, '-c');
  const base = t.base ?? 'http://127.0.0.1:8806';
  const newVolume = volume.split(':')[0] ?? '';
  const script = `for s in "" -wal -shm; do [ ! -e "/old/${moved.fromDb}$s" ] || cp "/old/${moved.fromDb}$s" "/new/${moved.toDb}$s"; done; ls -l /new`;
  const pieces: string[] = [];
  for (let rest = script; rest !== ''; rest = rest.slice(MOVED_PIECE)) pieces.push(rest.slice(0, MOVED_PIECE));
  const envNames = envs.map((_, i) => `E${i + 1}`);
  // 名・口・volume・-e・image の値に空白も glob の字も無いので、引用符を付けずに渡す（起こす 1 行を、出力の字下げ込みで 72 字より短くするため。
  // zsh も bash も 1 語のまま渡す）。
  const head = (text: string): { head: string } => ({ head: text });
  const runLine = ['container run -d --name $N -p $P -v $V', ...(memory === undefined ? [] : [`-m ${memory}`]), ...(cpus === undefined ? [] : [`-c ${cpus}`]), ...envNames.map(e => `-e $${e}`), '$IMG'].join(' ');
  const raw: Array<string | { head: string }> = [
    head('1. 値を短い名に入れ、image を取る（echo の字が 1 行で、途中で切れていないかを見る）'),
    `IMG=${image.slice(0, at)}`,
    `IMG=$IMG@${digest.slice(0, 39)}`,
    `IMG=\${IMG}${digest.slice(39)}`,
    'echo "$IMG"',
    `R=${MOVED_COPY_IMAGE}`,
    `U=${base}`,
    'container image pull "$IMG"',
    'container image pull "$R"',
    head('2. 動いている間に写しを取り、件数を控える（落ちたら先へ進まない）'),
    'mkdir -p -m 700 ~/pagetray-backups',
    'B=~/pagetray-backups/before-$(date +%Y%m%d-%H%M).db',
    '(umask 077 && curl -fsS -o "$B" "$U/api/backup") &&',
    '  sqlite3 "$B" \'select count(*) from messages\'',
    head('3. 前の container を止める（消さない。時刻を控える）'),
    'date -u +%Y-%m-%dT%H:%M:%SZ',
    `container stop ${moved.from}`,
    head('4. 新しい volume を作り、前の volume を読むだけで付けて DB を写す'),
    `container volume create ${newVolume}`,
    `O=${moved.fromVolume}:/old:ro`,
    `W=${newVolume}:/new`,
    ...pieces.map((p, i) => i === 0 ? `C='${p}'` : `C=$C'${p}'`),
    'container run --rm -v "$O" -v "$W" "$R" sh -c "$C"',
    head('5. 新しい container を起こし、答えるまで待つ（時刻を控える）'),
    `N=${name}`,
    `P=${port}`,
    `V=${volume}`,
    ...envs.map((e, i) => `${envNames[i]}=${e}`),
    runLine,
    'until curl -fsS "$U/healthz"; do sleep 0.5; done; echo',
    'date -u +%Y-%m-%dT%H:%M:%SZ',
    head('6. 写しをもう 1 つ取り、件数が 2 の控え以上かを見る'),
    'mkdir -p -m 700 ~/message-records-backups',
    'B2=~/message-records-backups/after-$(date +%Y%m%d-%H%M).db',
    '(umask 077 && curl -fsS -o "$B2" "$U/api/backup") &&',
    '  sqlite3 "$B2" \'select count(*) from messages\'',
    head('7. もう 1 度 roster setup を打つ'),
    head('戻す（5 から後で駄目な時だけ。前の volume へ写し戻さない。前の volume は 3 で止めた時のまま）'),
    `container stop ${name}`,
    `container start ${moved.from}`,
  ];
  return raw.map(l => typeof l === 'string' ? `       ${l}` : `     ${l.head}:`);
}

/** 手で打つ物の手順（取る → 写し → 作り直す → 待つ → 確かめる）。 */
function handSteps(lines: string[], recipe: HandRecipe, t: Target, image: string, marks: Milestone[], dns: () => Read<string>): void {
  // 段 9 の物は組み終えた 1 行（env は許す名だけ）なので、今の container の env を足さない（t-vrwz）。
  const { argv, unread, unmounted } = t.declared === undefined ? carryRun(t.run, image, t.running, t.given, recipe.retired, recipe.retiredMounts) : { argv: t.run, unread: false, unmounted: false };
  // 順は各物の docs の「バージョンを上げる」と同じ: 取る（digest の確かめ）→ 写し → 作り直す → 待つ → 確かめる。
  lines.push('     取る（digest で名指すので、合わなければ落ちる）:');
  lines.push(`       container image pull ${image}`);
  const backup = recipe.backup(t.base);
  if (typeof backup === 'string') lines.push(`     ${backup}`);
  else {
    // 止まっている server からは写しが取れない（review-1 の指摘 3）。今のバージョンのまま起こしてから取る。
    if (t.running.stopped === true) {
      lines.push('     今は止まっているので、写しを取るために、先に今のバージョンのまま起こす:');
      lines.push(`       container start ${shellQuote(t.running.name)}`);
    }
    lines.push('     写しを取る（落ちたら、先へ進まない）:');
    for (const l of backup) lines.push(`       ${l}`);
  }
  if (recipe.trial !== undefined && marks.some(m => m.irreversible !== undefined)) lines.push(`     先に試すこと: ${recipe.trial}`);
  // 段 3〜8 の一言は、-e が読めない・mount が写せないの 2 つをつなぐ（どちらも無ければ写したとだけ言う。local-62 の review-1 の指摘 4）。
  const gaps = [
    ...(unread ? ['今の container の -e のうち、image の既定と分けられなかった物は写していない。足した -e があれば足す'] : []),
    ...(unmounted ? ['今の container に写せない mount が在る（か mount が読めない）。足した -v があれば container inspect の configuration.mounts を見て手で足す'] : []),
  ];
  const how = t.declared !== undefined ? '（-p・-v・-m・-c・-e は今の container から写した）' : `（-e と -v は今の container から写した${gaps.map(g => `。${g}`).join('')}）`;
  lines.push(`     作り直す${how}:`);
  // 写して shell で打つ 1 行なので、語ごとに引用符を付ける（値に空白・; があっても割れない。review-1 の指摘 1）。
  lines.push(`       container stop ${shellQuote(t.running.name)}`);
  lines.push(`       container rm ${shellQuote(t.running.name)}`);
  lines.push(`       ${argv.map(shellQuote).join(' ')}`);
  for (const m of marks) if (m.irreversible !== undefined) lines.push(`       注意（元に戻せない）: ${m.irreversible}`);
  if (recipe.dns) {
    lines.push(`     待つ（ほかの container から名で引けるまで。1 分ほど、長くて 3 分。container list の ${t.name} の IP が出るまで 10 秒ほどおきに打ち直す。3 分を過ぎてもバージョンは戻さず、roster ask tpm）:`);
    const address = dns();
    if (address.kind === 'ok') lines.push(`       dig +short @${address.value} ${t.name}`);
    else {
      lines.push(`       DNS の番地が引けない（${address.why}）。container network inspect default の status.ipv4Gateway を <番地> に入れて打つ:`);
      lines.push(`       dig +short @<番地> ${t.name}`);
    }
  }
  lines.push('     確かめる:');
  lines.push('       roster setup --check');
  // 直後の手は、確かめが通った時だけ打つ物なので、「通らない時」より前に出す（review-8 の指摘 2）。
  for (const m of marks) if (m.after !== undefined) lines.push(`     確認が通ったらすぐに: ${m.after}`);
  lines.push(`     確認が通らない時の戻し方: ${recipe.restore(t.running.reference)}`);
}
