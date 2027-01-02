// メンバーのあいだの決まりのうち、コードが持つ物: メンバーの種類・見出しの表・状態の字の形。
// 「いつ・なぜ送るか」は skill の文（_shared/protocol.md）に書く。ここを変えたら、その表も合わせる。
import type { NoteKind } from './tracker/types.ts';

/** TPM メンバーの居場所の題（メッセージの差出人にも使う）。 */
export const TPM_TITLE = 'Technical Program Manager';
/** 設定の欄 title が director の project で、TPM メンバーの居場所に見せる題（t-sgnw。差出人の名は TPM_TITLE のまま）。 */
export const DIRECTOR_TITLE = 'Director of Engineering';

/**
 * roster の命令の一覧。skill と docs が書いた `roster <命令>` が在るかを docs-site/scripts/check-refs.mjs がこれで見る
 * （その検査は cli の依存を入れずに動くので、命令の木ではなくこの表を読む）。命令の木と揃っているかは試験が見る。
 */
export const COMMANDS = [
  'start',
  'roles',
  'key',
  'assign',
  'close',
  'member add',
  'member brief',
  'member notify',
  'member dismiss',
  'member close',
  'hello',
  'after-compact',
  'inbox',
  'wait',
  'show',
  'ask tpm',
  'ask human',
  'ask devops',
  'ask review',
  'ask wording',
  'ask lead',
  'report note',
  'report merged',
  'report doc-fix',
  'report done',
  'report end',
  'report incident',
  'report audit',
  'report decided',
  'report review',
  'report wording',
  'report merge-request',
  'report not-yet',
  'report recreated',
  'answer',
  'notify',
  'ask director',
  'report director',
  'instruct',
  'director-route list',
  'director-route off',
  'director-route on',
  'dismiss',
  'review list',
  'wording list',
  'wording allow',
  'wording gate',
  'ask editor',
  'report edit-request',
  'report editor-answer',
  'review checkout',
  'review git',
  'review clean',
  'review run',
  'review serve',
  'review stop',
  'review build',
  'review allow',
  'review cli',
  'pr merge',
  'time',
  'image digest',
  'watch pr',
  'watch main',
  'watch tag',
  'watch run',
  'watch github',
  'watch log',
  'ship',
  'push',
  'incident add',
  'incident review',
  'incident tag',
  'incident assign',
  'incident drop',
  'incident close',
  'incident follow',
  'incident timeline',
  'incident migrate',
  'audit start',
  'setup',
  'audit begin',
  'audit fresh',
  'editor start',
  'mcp check',
  'infra list',
  'infra approve',
  'infra revoke',
  'infra run',
  'infra diff',
  'infra adopt',
  'infra log',
  'issue view',
  'issue start',
  'issue close',
  'page put',
  'page path',
  'page list',
  'page reply',
  'page import',
  'page delete',
  'reads show',
  'reads sync',
  'file put',
  'file path',
  'file list',
  'file delete',
  'figure setup',
  'figure guide',
  'figure draft',
  'figure validate',
  'figure embed',
  'figure check',
  'figure nudge',
  'figure shot',
  'figure svg',
  'chrome run',
  'chrome shot',
  'chrome start',
  'chrome list',
  'chrome stop',
  'heavy permit',
  'heavy hold',
  'heavy list',
  'heavy end',
  'heavy cancel',
  'heavy return',
  'heavy drop-bad',
  'heavy mirror',
  'heavy path',
  'heavy asks',
  'heavy scope',
  'heavy auto',
  'heavy withdraw',
  'heavy run',
  'heavy runs',
  'guard',
  'returned check',
  'returned show',
  'reply-language check',
  'mail claim',
  'mail release',
  'mail gate',
  'mail wait',
  'mail prompt',
  'mail left',
  'four-keys backfill',
  'task allow-owners',
  'task owners',
  'task add',
  'task show',
  'task list',
  'task link',
  'task unlink',
  'task status',
  'task raise',
  'task lower',
  'task refresh',
  'task pair',
  'castlist upgrade',
  'castlist session-start',
  'castlist session-end',
  'castlist compacted',
  'castlist codex-limit',
  'castlist usage',
  'castlist usage-check',
  'castlist work-backfill',
  'castlist interval-backfill',
  'castlist find',
  'castlist show',
  'castlist lineage',
  'castlist events',
  'castlist settings',
  'run-role',
] as const;

/** メンバーを動かす CLI（Claude Code か Codex CLI。AI-82）。 */
export const CLIS = ['claude', 'codex'] as const;
/** メンバーを動かす CLI の名。 */
export type Cli = typeof CLIS[number];

/**
 * 役割ごとの CLI の選び（設定の `cli`・`codexModel`・`codexEffort`。書いた欄だけ）。
 * `cli` が無ければ Claude Code。`codexModel`・`codexEffort` は Codex で起こす時だけ読み、無ければ Codex の置き場（$CODEX_HOME）の設定の既定。
 * model・effort（RoleSettings）は、今までどおり Claude Code の物。
 */
export interface CliChoice {
  cli?: Cli
  codexModel?: string
  codexEffort?: string
}

/** メンバーを起こすときの claude の旗（--model・--effort・--permission-mode）と、自動の圧縮の窓。 */
export interface RoleSettings {
  model: string
  effort: string
  permissionMode: string
  /**
   * 自動の圧縮の窓（トークンの数の字。roster run-role が Claude Code の $CLAUDE_CODE_AUTO_COMPACT_WINDOW にして渡す）。
   * 書かなければ渡さない（Claude Code の既定の窓）。コードの既定は、どの役割も空。TPM メンバーには効かせない（resolveSettings）。
   */
  compactWindow?: string
}

/** メンバーの種類 1 つの決まり。 */
export interface RoleDef {
  /** 題と記録に書く名前。 */
  label: string
  /** 起こしたときの最初の入力。 */
  prompt: string
  defaults: RoleSettings
  /** 居場所の題（メッセージの差出人にも使う）。メンバーの名は略す（記録には label を書く）。TPM メンバーは同じ Key のメンバーをこの題でも見分けられる。 */
  title: (key: string, short: string) => string
  /**
   * 居場所の色（色の名。出せる道具だけが、左の端の帯に出す。herdr は出さない）。役割ごとに 1 色で、帯の色で役割が分かる。
   * 選んだ居場所の地の青と紛れない色（青・紺・藍・水色・青緑・灰は使わない）で、暗い画面で地から浮く色。
   */
  color: string
  /** 役割の印（絵文字）。色を出せない道具（herdr）で、居場所の題の頭に付けて役割を見分ける。役割ごとに 1 つ。 */
  mark: string
  /** 【dismiss】を待たずに【end】を送ってよいか（PR 1 本を受け持つメンバーは、merge のメッセージで終える）。 */
  endsWithoutDismiss: boolean
}

/** TPM メンバーの居場所の色（RoleDef の color と同じ決め）。名乗る時に自分に付ける。 */
export const TPM_COLOR = 'Amber';
/** TPM メンバーの役割の印（RoleDef の mark と同じ決め）。 */
export const TPM_MARK = '📋';

/** roster start が起こす TPM メンバーの model など。 */
export const TPM_SETTINGS: RoleSettings = { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' };

/** Auditor の課題の Key（Auditor は project に 1 人だけ）。 */
export const AUDIT_KEY = 'audit';

/** メンバーの種類。TPM メンバー（役 tpm）と Director（役 director）も名簿の行で、roster start が起こす（t-wr54）。 */
export const ROLES = {
  'tpm': {
    label: 'Technical Program Manager',
    prompt: '/tpm',
    defaults: TPM_SETTINGS,
    /** 居場所の題は、名乗る時に project の folder の名を頭に付けて作る（tpm-side.ts の tpmShownTitle）。 */
    title: () => 'Technical Program Manager',
    color: TPM_COLOR,
    mark: TPM_MARK,
    endsWithoutDismiss: false,
  },
  'director': {
    label: 'Director of Engineering',
    prompt: '/director',
    defaults: TPM_SETTINGS,
    /** 居場所の題は、名乗る時に project の folder の名を頭に付けて作る（tpm-side.ts の tpmShownTitle）。 */
    title: () => 'Director of Engineering',
    color: TPM_COLOR,
    mark: TPM_MARK,
    endsWithoutDismiss: false,
  },
  'software-engineer': {
    label: 'Software Engineer',
    prompt: '/software-engineer',
    defaults: { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`SWE <Key>: <短い題>`）。サイドバーで短い題が切れないよう、メンバーの名を略す。 */
    title: (key, short) => `SWE ${key}: ${short}`,
    color: 'Green',
    mark: '🛠',
    endsWithoutDismiss: false,
  },
  'tech-lead': {
    label: 'Tech Lead',
    prompt: '/tech-lead',
    /** Software Engineer メンバーと同じ（合わせの PR を書き、repo のメンバーの計画と PR を見る）。 */
    defaults: { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`Lead <Key>: <短い題>`）。分けた課題の全体をまとめるメンバーで、課題に 1 人。 */
    title: (key, short) => `Lead ${key}: ${short}`,
    color: 'Red',
    mark: '🧭',
    endsWithoutDismiss: false,
  },
  'devops-engineer': {
    label: 'DevOps Engineer',
    prompt: '/devops-engineer',
    defaults: { model: 'claude-opus-5-5', effort: 'low', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`DevOps`）。DevOps Engineer メンバーは 1 人だけなので、Key を付けない。 */
    title: () => 'DevOps',
    color: 'Orange',
    mark: '🔧',
    endsWithoutDismiss: false,
  },
  'sustaining-engineer': {
    label: 'Sustaining Engineer',
    prompt: '/sustaining-engineer',
    defaults: { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`Sustaining <Key>`）。 */
    title: key => `Sustaining ${key}`,
    color: 'Magenta',
    mark: '🔄',
    endsWithoutDismiss: true,
  },
  'staff-engineer': {
    label: 'Staff Engineer',
    prompt: '/staff-engineer',
    /** Software Engineer メンバーと同じ model で、effort を 1 段上げる（書いた者より深く見る）。 */
    defaults: { model: 'claude-opus-5-5', effort: 'high', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`レビュー <課題の Key>: <見る物>`）。見る物は頼みから命令が作り（reviews.ts の reviewLabel）、頼みのたびに替える。課題のメンバーの隣に、課題ごとに立つ。 */
    title: (key, target) => `レビュー ${key}: ${target}`,
    color: 'Purple',
    mark: '🔍',
    endsWithoutDismiss: false,
  },
  'visual-designer': {
    label: 'Visual Designer',
    prompt: '/visual-designer',
    /** Software Engineer メンバーと同じ（Blender の Python で作品を作り、repo の外の folder に置く。local-33）。 */
    defaults: { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`Design <Key>: <短い題>`）。作品ごとの課題に 1 人で、Director だけが振る（tpm-side.ts の assignMember が断る）。 */
    title: (key, short) => `Design ${key}: ${short}`,
    color: 'Pink',
    mark: '🎨',
    endsWithoutDismiss: false,
  },
  'auditor': {
    label: 'Auditor',
    /** 起きたら名乗って待つ。監査は HUMAN がその居場所で `/audit` を呼んで始める。 */
    prompt: '/audit hello',
    defaults: { model: 'claude-fable-5-2', effort: 'high', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`Audit`）。Auditor は 1 人だけなので、Key を付けない。 */
    title: () => 'Audit',
    color: 'Olive',
    mark: '🧾',
    endsWithoutDismiss: false,
  },
  'managing-editor': {
    label: 'Managing Editor',
    /** 起きたら名乗って待つ。文言の方針は HUMAN がその居場所でじかに伝え、確認の依頼は【ask-wording】で届く（AI-141）。 */
    prompt: '/managing-editor hello',
    /** 確かめは読むだけのサブエージェントがし、常駐は方針と判定をまとめる（AI-141 の計画 plan-2 の 7）。Codex CLI では起こさない（3-2）。 */
    defaults: { model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' },
    /** 居場所の題（`Managing Editor`）。組織に 1 人だけなので、Key を付けない。 */
    title: () => 'Managing Editor',
    color: 'Yellow',
    mark: '✒️',
    endsWithoutDismiss: false,
  },
} as const satisfies Record<string, RoleDef>;

/** メンバーの種類の名前（`--role` に書く字）。 */
export type RoleName = keyof typeof ROLES;
/** メンバーの種類の名前の一覧。 */
export const ROLE_NAMES = Object.keys(ROLES) as RoleName[];

/** TPM 側の役（TPM メンバーと Director）。名簿の行だが、メンバーの命令でなく TPM メンバーの命令を打つ。 */
export const TPM_ROLES = ['tpm', 'director'] as const;
/** TPM 側の役の名前。 */
export type TpmRole = typeof TPM_ROLES[number];
/** TPM 側の役か。 */
export const isTpmRole = (role: string | undefined): role is TpmRole => (TPM_ROLES as readonly string[]).includes(role ?? '');
/**
 * HUMAN の直下の役（AI-141）。HUMAN が自分の手で起こし（start の命令）、HUMAN が閉じる。組織に 1 人で、名簿の Key は固定。
 * TPM メンバー・Director は起こさない（roster assign）・閉じない（roster close・roster dismiss）。merge もしない（PR を出さない）。
 */
export const HUMAN_DIRECT = {
  'auditor': { key: AUDIT_KEY, start: 'roster audit start' },
  'managing-editor': { key: 'managing-editor', start: 'roster editor start' },
} as const satisfies Partial<Record<RoleName, { key: string, start: string }>>;
/** HUMAN の直下の役の名前。 */
export type HumanDirectRole = keyof typeof HUMAN_DIRECT;
/** HUMAN の直下の役か。 */
export const isHumanDirect = (role: string | undefined): role is HumanDirectRole => Object.hasOwn(HUMAN_DIRECT, role ?? '');
/** 名簿の Key が、HUMAN の直下の役の固定の Key なら、その役。 */
export const humanDirectOfKey = (key: string): HumanDirectRole | undefined =>
  (Object.keys(HUMAN_DIRECT) as HumanDirectRole[]).find(role => HUMAN_DIRECT[role].key === key);

/** roster assign --role に書ける役（director は roster start が起こす。tpm は Director だけが起こせる。t-wr54）。 */
export const ASSIGNABLE_ROLES = ROLE_NAMES.filter(r => r !== 'director');

/**
 * 見出し 1 つ。from は送る側、record は課題に書く記録の種類（書かなければ無し）。
 * peer は、メンバーから TPM メンバーへでなく、メンバーからメンバーへじかに届く見出し（レビューの頼みと判定。課題のメンバーと、その課題の Staff Engineer メンバーの間だけ）。
 */
export interface Heading {
  from: 'role' | 'tpm'
  record?: NoteKind
  peer?: true
  /**
   * やり取りの中での役: request は返事を待つ頼み、oneway は返事の要らない片道の知らせ、answers は返事（どの見出しの頼みへの返事か）。
   * 返事を送る命令は、返事の先（頼みのメッセージの id。Sent の replyTo）を自分で引いて付ける（旗に頼らない。commands/messages.ts の「返事の先」）。
   * optional は、返事のことも片道のこともある見出し（【notify】）。
   * 欄は必ず書く: 見出しを足して役を決め忘れると、型の検査（tsc）で止まる。
   */
  turn: 'request' | 'oneway' | { answers: readonly string[], optional?: true }
}

/** 見出しの表。鍵は見出しの名（【ask-tpm】など）で、命令の中での呼び名と同じ。 */
export const HEADINGS = {
  'ask-tpm': { from: 'role', turn: 'request' },
  'ask-human': { from: 'role', record: '確認', turn: 'request' },
  'ask-devops': { from: 'role', turn: 'request' },
  // 課題のメンバーが、計画や PR のレビューを頼む。Staff Engineer メンバーへじかに届く（居なければ、命令が起こして依頼書で渡す）。
  'ask-review': { from: 'role', peer: true, turn: 'request' },
  // repo のメンバー（Tech Lead メンバーが起こす）が、Tech Lead メンバーに問いを送る。答えは【notify】で返る。
  'ask-lead': { from: 'role', turn: 'request' },
  'doc-fix': { from: 'role', record: '文書の修正', turn: 'oneway' },
  'merged': { from: 'role', turn: 'oneway' },
  'done': { from: 'role', turn: { answers: ['brief'] } },
  'end': { from: 'role', record: '結果', turn: { answers: ['dismiss'] } },
  // 課題管理には書かない（台帳の中身は、roster を動かす環境の外に出さない）。
  'incident': { from: 'role', turn: 'oneway' },
  // メンバーが、返事の要らない知らせを班の TPM メンバーへ送る（roster report note。状態を替えない。t-9ncz）。
  'note': { from: 'role', turn: 'oneway' },
  // Auditor だけが送る。audit は HUMAN へじかに出した報告の写し、decided は HUMAN の決定。
  'audit': { from: 'role', turn: 'oneway' },
  'decided': { from: 'role', turn: 'oneway' },
  // Staff Engineer メンバーだけが送る。レビューのページと判定。頼んだ課題のメンバーへじかに届く。
  'review': { from: 'role', record: 'レビュー', peer: true, turn: { answers: ['ask-review'] } },
  // 課題のメンバーが、PR の文言の確認を Managing Editor に頼む（roster ask wording）。Managing Editor へじかに届く（居なければ依頼を残す。AI-141）。
  'ask-wording': { from: 'role', peer: true, turn: 'request' },
  // Managing Editor だけが送る。判定のページと判定。頼んだ課題のメンバーへじかに届く（AI-141）。
  'wording': { from: 'role', peer: true, turn: { answers: ['ask-wording'] } },
  // Managing Editor だけが送る。文言の直しの依頼。組織の上の TPM 側の行（組織では Director、ほかでは TPM メンバー。topTpm）へじかに届く。返事は要らない（AI-141 の段 6）。
  'edit-request': { from: 'role', peer: true, turn: 'oneway' },
  // Managing Editor だけが送る。【ask-editor】への答え。相談した上の TPM 側の行へじかに届く（AI-141 の段 6）。
  'editor-answer': { from: 'role', peer: true, turn: { answers: ['ask-editor'] } },
  // 前のバージョンで、session の始まりの hook（roster returned check）が、前の session 宛てに届いたメッセージを TPM メンバーへ返した見出し。今は送らない（古い行を読む・見せるために残す）。
  'returned': { from: 'role', turn: 'oneway' },
  'merge-request': { from: 'role', turn: 'oneway' },
  'not-yet': { from: 'role', turn: 'oneway' },
  'recreated': { from: 'role', turn: 'oneway' },
  // メンバーが HUMAN への確認（【ask-human】。組織の上の Director へ届く）を送った時に、自分の班の TPM メンバーへ送る写し（返事は要らない。t-wr54 の review-7 の指摘 6）。
  'copy': { from: 'role', turn: 'oneway' },
  'brief': { from: 'tpm', turn: 'request' },
  'answer': { from: 'tpm', record: '決定', turn: { answers: ['ask-human'] } },
  'notify': { from: 'tpm', turn: { answers: ['ask-tpm', 'ask-devops', 'ask-lead'], optional: true } },
  'dismiss': { from: 'tpm', turn: 'request' },
  // 部下の TPM メンバーと、上の Director の間の道（t-pdu8 の C2-D。t-sgnw の plan-18 の 1。t-wr54 で組織の中の送りにした）。
  // ask-director は TPM から Director への頼み（答えは director-notify）、report-director は instruct への答え（無ければ知らせ）。
  // instruct は Director から TPM への指示・問い（返事を待つ。答えは report-director）、director-notify は ask-director への答え（無ければ知らせ）。
  'ask-director': { from: 'tpm', turn: 'request' },
  'report-director': { from: 'tpm', turn: { answers: ['instruct'], optional: true } },
  'instruct': { from: 'tpm', turn: 'request' },
  'director-notify': { from: 'tpm', turn: { answers: ['ask-director'], optional: true } },
  // 組織の上の TPM 側の行だけが送る。Managing Editor への相談（判定を受けない課題のメンバーの訳と案も、TPM メンバー → Director を通ってここへ。答えは editor-answer。AI-141 の段 6）。
  'ask-editor': { from: 'tpm', peer: true, turn: 'request' },
} as const satisfies Record<string, Heading>;

/** 見出しの名（`ask-tpm` など）。 */
export type HeadingId = keyof typeof HEADINGS;

/** メッセージの書式。 */
export const message = (id: HeadingId, body: string): string => `【${id}】${body}`;

/** 状態 wait の字。「今、誰が何を待っているか」を 1 つだけ出す。 */
export const WAIT = {
  /** 自分が動いている。 */
  work: (what: string) => `作業中: ${what}`,
  /** HUMAN（利用者）の答えを待つ。 */
  human: (what: string) => `回答待ち(HUMAN): ${what}`,
  /** TPM メンバーの答えを待つ。 */
  tpm: (what: string) => `回答待ち(TPM): ${what}`,
  /** レビューの相手を待つ（課題のメンバーは判定を、Staff Engineer メンバーは次の頼みを）。 */
  review: (what: string) => `回答待ち(レビュー): ${what}`,
  /** Tech Lead メンバーの答えを待つ（repo のメンバー）。 */
  lead: (what: string) => `回答待ち(Lead): ${what}`,
} as const;
/** 待ちの種類（`roster wait` の kind）。 */
export type WaitKind = keyof typeof WAIT;

/** CPU負荷が高い試し（前の名「重い試し」）の、字の中の名（protocol.md の「roster を動かす環境の負荷」。t-9eh8）。 */
export const HEAVY_TRIAL = 'CPU負荷が高い試し';
/** CPU負荷が高い試しの割り当て・待ちの字の、HUMAN の手の欄。割り当てるかを判じるのは DevOps Engineer メンバーなので、いつもこの字（t-9eh8）。 */
export const HEAVY_NO_HUMAN = 'HUMAN の手: 要りません（判じるのは DevOps）';
/**
 * CPU負荷が高い試しの割り当て待ちの、状態の字の頭（t-9eh8）。返事待ちは TPM メンバーの答え待ちなので `回答待ち(TPM): ` の後に付き、
 * 答えの後の待ち（順番待ち・環境が混んでいる）は誰の答えも待たないので頭に立つ（待ちの種類は other で送られる。castlist の種類は増やさない）。
 * lightboard がこの頭を読んで印を出す（crates/core の permit_wait。lightboard の t-9eh8 の PR で足す）。替える時は、lightboard の解きも揃える。
 * 前の頭は「許し待ち（…）」（local-8 の段 2 まで）。lightboard は 1.31.2 から新旧の両方を読む。
 */
export const HEAVY_WAIT = {
  /** 頼んで、DevOps Engineer メンバーの答えを待つ。 */
  asked: '割り当て待ち（返事待ち）',
  /** 前の割り当てと重なり、その後に頼み直す。 */
  queue: '割り当て待ち（順番待ち）',
  /** load が線の上で、その後に頼み直す。 */
  load: '割り当て待ち（環境が混んでいる）',
} as const;

/** 【done】の後の待ち。 */
export const WAIT_NEXT_BRIEF = WAIT.tpm('次の依頼');
/** repo のメンバーの【done】の後の待ち（次の依頼書は Tech Lead メンバーから来る）。 */
export const WAIT_NEXT_BRIEF_LEAD = WAIT.lead('次の依頼');
/** repo のメンバーの【end】の後の待ち（閉じるのは Tech Lead メンバー）。 */
export const WAIT_MEMBER_CLOSE = WAIT.lead('メンバーを閉じる');
/** 【end】の後の待ち。 */
export const WAIT_CLOSE = WAIT.tpm('workspace を閉じる');

/** model の id を状態の字にする（claude-opus-5-5 → Opus 5.5）。形が違えばそのまま。 */
export function modelLabel(model: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/.exec(model);
  if (m?.[1] === undefined) return model;
  return `${m[1][0]?.toUpperCase()}${m[1].slice(1)} ${m[2]}.${m[3]}`;
}

/** 状態 model の字（Opus 5.5 · medium）。 */
export const modelStatus = (model: string, effort: string): string => `${modelLabel(model)} · ${effort}`;

/**
 * メンバーの状態 model の字。Codex CLI で起こす行（cli が codex）は、名簿の model・effort（Claude Code の物で、Codex には渡らない）でなく、
 * Codex CLI で起こした事と、渡す model・effort を出す（無ければ、置き場（$CODEX_HOME）の設定の既定で動く。AI-82）。
 */
export function memberModelStatus(record: RoleSettings & CliChoice): string {
  if (record.cli !== 'codex') return modelStatus(record.model, record.effort);
  return ['Codex CLI', record.codexModel ?? '置き場の既定の model', ...(record.codexEffort === undefined ? [] : [record.codexEffort])].join(' · ');
}
