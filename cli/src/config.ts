// 起こす folder の .claude/roles/config.jsonc から、層 1 の道具の選び方（課題管理・連携・インフラ）と、メンバーごとの model などの既定を読む。
// 起こす folder の直下の folder にも設定があれば、集めて 1 つに合わせる（composeRolesConfig。上の folder から、下のいくつもの repo を触る課題のため）。
// skill-sets の欄は skill-sets.ts が読む。旗・既定と合わせて決めるのはメンバーを起こす所（commands/tpm-side.ts）。
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { composeMcp, mcpField, mcpGuardField, mergeMcpGuards, type McpGuard, type McpServer } from './mcp.ts';
import { CLIS, type CliChoice, type RoleName, type RoleSettings } from './protocol.ts';
import { shellQuote } from './shell.ts';
import { readConfig, readSkillSets, TpmError } from './skill-sets.ts';
import { currentUnknown } from './renamed.ts';

/** 課題管理の道具。none は「記録を書かない」。 */
export const TRACKERS = ['jira', 'github', 'none'] as const;
/** 課題管理の道具の名前。 */
export type Tracker = typeof TRACKERS[number];

/** メンバーどうしの連携の道具（新しい居場所を起こす口を、これで選ぶ）。file は試験用（ファイルに書くだけ）。 */
export const TRANSPORTS = ['herdr', 'file'] as const;
/** 連携の道具の名前。 */
export type Transport = typeof TRANSPORTS[number];

/**
 * メンバーどうしのメッセージを配る道。nats（NATS JetStream）だけ。書いても書かなくても同じ（いつも NATS で配る）。
 * 前のバージョンの cmux（連携の道具がそのまま運ぶ道）は外した。書いてあれば、設定の誤りにする（messagesField）。
 */
export const MESSAGE_ROUTES = ['nats'] as const;
/** メッセージを配る道の名前。 */
export type MessageRoute = typeof MESSAGE_ROUTES[number];

/**
 * 環境の手続き（変える前に要ること）。触ると誰が困るかで決める。
 * free: 自分だけ（どのメンバーも断りなく）／tpm: 並べて動くメンバー（DevOps Engineer メンバーだけ・TPM に相談）／
 * human: ほかの人（DevOps Engineer メンバーだけ・HUMAN の承認が要る）／
 * human-only: HUMAN だけ（どのメンバーも、承認があっても打てない。HUMAN が自分の terminal で直に打つ）。
 * 並びは緩い順で、設定を合わせる時は後ろ（厳しい方）を取る。
 */
export const GUARDS = ['free', 'tpm', 'human', 'human-only'] as const;
/** 環境の手続きの名前。 */
export type Guard = typeof GUARDS[number];

/**
 * 文書やコメントの食い違いを見つけた時の扱い（設定の欄 on-doc-mismatch。t-z82k）。fix: 直す（worktree で直し PR・【doc-fix】）／report: 直さず、成果のページに挙げるだけ。
 * repo ごとの決め方は doc-mismatch.ts（repo の設定 → project の folder の設定 → 既定 report）。
 */
export const DOC_MISMATCH = ['fix', 'report'] as const;
/** 文書の食い違いの扱いの名前。 */
export type DocMismatch = typeof DOC_MISMATCH[number];

/** インフラの環境 1 つ。match のどれかを含む命令が、この環境に触る命令。 */
export interface InfraEnv {
  guard: Guard
  match: string[]
  /**
   * host を起こし直した後に roster setup が起こす container の名（書いた順に起こす。t-cqm7）。
   * 守りの内か（起こす手が guard でこの環境に当たるか）は、roster setup の段 9 が guard の touched で見る（守りの外の名は起こさない）。
   */
  start?: string[]
  /** start の物を起こした後に、roster setup の確かめが GET する URL（http://127.0.0.1:<port> か http://localhost:<port> に path を続けた物）。 */
  healthz?: string
  /** healthz が 200 を返すまで待つ長さ（秒）。書かなければ、最初の 1 回と、1 秒おきに 10 回（t-gc23）。 */
  healthzSeconds?: number
  /** start の物ごとの「受け付けたか」の見方（container の名 → 見方）。書いた物が受け付けるまで、start で後ろの物を起こさない（t-gc23）。 */
  ready?: Record<string, ReadyProbe>
  /** roster setup がバージョンを比べる container と、バージョンを上げる頁（t-cqm7）。repo は合わせた時に、宣言した設定の folder が入る。 */
  version?: DeclaredVersion
  /** 宣言した設定の呼び名（合わせた設定でだけ付く。sourceLabel の字）。 */
  from?: string[]
  /**
   * 持ち主の project の folder の名（roster other-tpm に書く名と同じ字。t-sgnw）。持ち主でない project の DevOps Engineer メンバーの手を、guard が見る（OWNER_GUARDS の手続きだけ）。
   * 合わせた設定では、project の folder 自身の設定（roster start が写しを書く file）の欄だけが入る。
   */
  owner?: string
  /** 集めた folder（repo）の宣言に書いてあって、読まなかった持ち主（合わせた設定でだけ付く。roster infra list が知らせる）。 */
  ownerIgnored?: { owner: string, from: string }[]
}

/** 持ち主の欄が判じに効く手続き（自由と HUMAN だけは、持ち主に依らず決まる。t-sgnw）。 */
export const OWNER_GUARDS: readonly Guard[] = ['tpm', 'human'];

/** 持ち主の欄に書ける字（project の folder の名。state.ts の PROJECT_NAME と同じ形）。 */
export const OWNER_NAME = /^[A-Za-z0-9._-]{1,128}$/;

/** container が受け付けたかの見方（infra の環境の ready の欄。t-gc23）。host から container の番地の port を見る。 */
export interface ReadyProbe {
  port: number
  /** 書けば GET して 200 を待つ。書かなければ、つながるか（TCP）だけを見る。 */
  path?: string
  /** 待つ長さ（秒）。 */
  seconds: number
}

/** バージョンを比べる宣言（infra の環境の version の欄）。 */
export interface DeclaredVersion {
  /** バージョンを読む container（同じ環境の start に在る名）。 */
  container: string
  /** バージョンを上げる頁（https の URL）。 */
  docs: string
  /** 新しいバージョンの tag を読む repo の folder（宣言した設定の folder。composeRolesConfig が入れる）。 */
  repo?: string
  /** 新しいバージョンの tag を読む GitHub の repo（設定の欄 version.repo に書いた owner/repo。git の repo でない組織の設定のため。local-13）。 */
  github?: string
}

/**
 * castlist の frame（使用量・出来事・仕事の表）に足す設定。roster が、castlist を作って起こす 1 行に -e で渡す（castlist.ts の castlistFrameEnv）。
 * ここで見るのは大まかな形だけで、細かい形は castlist が起きる時に確かめる（形の違う値では castlist が起きない。castlist の docs の「frame に足す設定」）。
 */
export interface CastlistFrame {
  /** 用語集の URL（`glossary-url`）。 */
  glossaryUrl?: string
  /** 列の値から張る link（`links`。設定には object で書き、ここでは castlist に渡す JSON の字）。 */
  links?: string
  /** エージェントの解説の URL（`agent-docs-url`）。 */
  agentDocsUrl?: string
}

/**
 * 画面のサーバー（roster setup の段 7 が作る lightboard。board.ts）を作る 1 行に渡す値。書いた欄だけ（t-5f7p）。
 * 書かなければ、返事の先を付け始めた時刻は作る時刻になり、任意の聞く先は渡さない。
 */
export interface BoardSettings {
  /** 返事の先を付け始めた時刻（`exchanges-since`。`<頭>_EXCHANGES_SINCE`）。 */
  exchangesSince?: string
  /** four-keys の聞く先（`four-keys-url`。container の名の URL）。古い欄: 読んで受けるが、lightboard 1.17.0 から渡さない（AI-114。注は setup.ts の boardNotes）。 */
  fourKeysUrl?: string
  /** actions-stopwatch の聞く先（`actions-stopwatch-url`。同じ）。 */
  actionsStopwatchUrl?: string
  /**
   * 前のバージョンの紋の看板に描いた GitHub の mark の SVG を置いた手元の folder（`github-mark-dir`。t-c53r）。古い欄: 読んで受けるが、
   * lightboard 1.36.0 で紋の看板を外したので渡さない（注は setup.ts の boardNotes）。
   */
  githubMarkDir?: string
  /**
   * 現況の図の看板のモデル（GitHub の台座の真上に浮かべる `.glb`）の手元の file（`sign-model-file`。絶対の path。lightboard 1.36.0 から）。
   * 在る時だけ、file の在る folder を画面のサーバーに読むだけで mount し、中の path を渡す（setup.ts の boardRun。無ければ渡さず、注を出す）。
   */
  signModelFile?: string
  /**
   * スキン（図の見た目をまとめて替える 1 組）を置いた手元の folder（`skins-dir`。絶対の path。lightboard 1.36.0 から）。
   * 在る時だけ、画面のサーバーに読むだけで mount し、中の path を渡す（setup.ts の boardRun。無ければ渡さず、注を出す）。
   */
  skinsDir?: string
}

/** 設定の file 1 つ（`.claude/roles/` の config）を読んだ物。書かない欄は既定で埋める。 */
export interface FileConfig {
  tracker: Tracker
  transport: Transport
  infra: Record<string, InfraEnv>
  /** メンバーに渡す MCP の server（名 → server）。書かなければ渡さない。 */
  mcp: Record<string, McpServer>
  /** 守りだけの mcp の項（url・headersHelper・command の無い項。名 → 守り。local-13）。 */
  mcpGuard: Record<string, McpGuard>
  /** 起こすメンバーごとの model・effort・permissionMode・compactWindow と、CLI の選び（cli・codexModel・codexEffort）。書いた欄だけ（無い欄は既定）。 */
  roles: Partial<Record<RoleName, Partial<RoleSettings> & CliChoice>>
  /** セッションの台帳（castlist）の URL。書かなければ castlist に何も送らない。 */
  castlist?: string
  /** castlist の frame に足す設定（書いた欄だけ）。設定の欄の名は `castlist-frame`。 */
  castlistFrame?: CastlistFrame
  /** four-keys（開発の Four Keys を数えるサーバー）の URL。書かなければ、起こし直しを送らない。設定の欄の名は `four-keys`。 */
  fourKeys?: string
  /** four-keys に起こし直しを送る環境の名（`four-keys` の欄の `envs`。URL だけの形では無い = どれも送らない。local-27 の段 B）。 */
  fourKeysEnvs?: string[]
  /** 画面のサーバーを作る 1 行に渡す値（書いた欄だけ）。設定の欄の名は `board`。 */
  board?: BoardSettings
  /** メッセージを配る道（書いた時だけ。書いても書かなくても、いつも NATS で配る）。 */
  messages?: MessageRoute
  /** 文書の食い違いの扱い（書いた時だけ）。設定の欄の名は `on-doc-mismatch`。 */
  onDocMismatch?: DocMismatch
  /** 組織の印（書いた時だけ。t-wr54）。真の project で起こす TPM 側の行は Director（役 director）。設定の欄の名は `org`。 */
  org?: boolean
  /** 上司の Director の project の folder の名（書いた時だけ）。設定の欄の名は `director`。 */
  director?: string
}

/** 集めた設定の file 1 つ。 */
export interface ConfigSource {
  /** project の folder からの path。project の folder 自身は ''。 */
  name: string
  /** 設定の file がある folder（`<dir>/.claude/roles/config.jsonc`）。 */
  dir: string
  file: string
  /** file が在ったか（無いのは project の folder 自身だけ）。 */
  exists: boolean
  /** file に書いてあった欄の名前。 */
  written: string[]
  config: FileConfig
}

/** 記録を書く課題管理の道具（none は書かないので入らない）。 */
export type RecordingTracker = Exclude<Tracker, 'none'>;

/**
 * project の folder とその直下の folder の設定を合わせた物。TPM メンバーも、起こしたメンバーも、guard もこれを使う。
 * 課題管理は道具ごとに宣言した設定を持ち（記録の先は課題の Key の形で選ぶ。tracker/routed.ts）、infra は環境の名前ごとに合わせ、
 * 連携とメンバーの既定と castlist は project の folder の設定だけを使う。
 */
export interface RolesConfig {
  transport: Transport
  /** 道具ごとの、宣言した設定（集めた順）。 */
  trackers: Record<RecordingTracker, ConfigSource[]>
  infra: Record<string, InfraEnv>
  /** メンバーに渡す MCP の server（集めた設定を名ごとに合わせた物。mcp.ts の composeMcp）。 */
  mcp: Record<string, McpServer>
  /** 渡す server の無い、守りだけの mcp の項（組織の設定・控えと集めた設定の物を名ごとに合わせた物。mcp.ts の mergeMcpGuards。local-13）。 */
  mcpGuard: Record<string, McpGuard>
  /** 重ねて読んだ組織の守り（org-infra.ts の readOrgLayer。読んでいなければ undefined）。notes は roster hello・start・infra list の頭に出す ⚠ の行。 */
  orgInfra?: { project: string, notes: string[] }
  /** 起こすメンバーごとの model・effort・permissionMode・compactWindow と、CLI の選び（cli・codexModel・codexEffort）。project の folder の設定に書いた欄だけ。 */
  roles: Partial<Record<RoleName, Partial<RoleSettings> & CliChoice>>
  /** セッションの台帳（castlist）の URL（project の folder の設定だけ。$ROSTER_CASTLIST_URL が勝つ。castlist.ts の castlistUrl）。 */
  castlist?: string
  /** castlist の frame に足す設定（project の folder の設定だけ。書いた欄だけ）。 */
  castlistFrame?: CastlistFrame
  /** four-keys の URL（project の folder の設定だけ。$ROSTER_FOUR_KEYS_URL が勝つ。four-keys.ts の fourKeysUrl）。 */
  fourKeys?: string
  /** four-keys に送る環境の名（project の folder の設定だけ。無ければ、どれも送らない。local-27 の段 B）。 */
  fourKeysEnvs?: string[]
  /** 画面のサーバーを作る 1 行に渡す値（project の folder の設定だけ。書いた欄だけ）。 */
  board?: BoardSettings
  /** メッセージを配る道（project の folder の設定に書いた時だけ。書いても書かなくても、いつも NATS で配る）。 */
  messages?: MessageRoute
  /** 組織の印（project の folder の設定に書いた時だけ）。真なら、roster start が起こす TPM 側の行は Director（役 director）。 */
  org?: boolean
  /**
   * 上司の Director の project の folder の名（project の folder の設定に書いた時だけ。t-pdu8 の C2）。この TPM メンバーは、その project の
   * TPM メンバー（Director）の指示を上司の指示として読む（tpm/SKILL.md の「上司の指示」）。名乗りに出すほか、組織を探す時（org.ts の orgAt。この名の兄弟の folder を見る）と、部下の TPM を起こす時の判じ（commands/tpm-side.ts。組織の folder の名と等しいか）に使う。
   */
  director?: string
  /** 集めた設定（project の folder 自身が先頭、次に直下の folder を名前の順）。 */
  sources: ConfigSource[]
  /** project の folder の設定に書いた folders（書いた順・重ねを除いた物）。欄が無ければ undefined（直下を探した）。 */
  folders?: string[]
  /** folders に書いたが、設定の file が無いので読み飛ばした folder（宣言なしとして扱う。t-3sew）。 */
  skipped: SkippedFolder[]
}

/** folders に書いたが、設定の file が無いので読み飛ばした folder。 */
export interface SkippedFolder {
  /** folders に書いた path（project の folder からの path）。 */
  name: string
  /** 探した設定の file。 */
  file: string
}

/** config.jsonc で既定を替えられるメンバー。 */
const CONFIGURABLE_ROLES = ['software-engineer', 'tech-lead', 'devops-engineer', 'staff-engineer', 'visual-designer', 'auditor', 'managing-editor'] as const;
const ROLE_FIELDS = ['model', 'effort', 'permissionMode', 'compactWindow'] as const;
/** Codex で起こす時だけ読む欄（AI-82）。 */
const CODEX_FIELDS = ['codexModel', 'codexEffort'] as const;

const ENV_NAME = /^[a-z0-9-]+$/;

/**
 * project の設定のファイル（<project>/.claude/roles/config.jsonc）。在るかは見ない。
 * 古い名前の config.json があれば、読まずに止める（両方は読まない）。config.jsonc が無ければ名前を替える mv を、両方あれば config.json を消すよう言う。
 */
export function rolesConfigFile(project: string): string {
  const dir = join(project, '.claude', 'roles');
  const legacy = join(dir, 'config.json');
  const file = join(dir, 'config.jsonc');
  if (existsSync(legacy)) {
    // 両方あるときに mv を出すと、写して打った人の config.jsonc を上書きしてしまう。
    if (existsSync(file)) throw new TpmError(`${legacy} と config.jsonc が両方あります。config.json を消してください（要る中身は先に config.jsonc へ移す）`);
    throw new TpmError(`${legacy} は読みません。config.jsonc に名前を替えてください（中身はそのままで読めます）: mv ${shellQuote(legacy)} ${shellQuote(file)}`);
  }
  return file;
}

/** config.jsonc の中身（欄の名前 → 値）。ファイルが無い・object でなければ空。 */
export function rawConfig(configFile: string): Record<string, unknown> {
  const raw = readConfig(configFile);
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
}

/** config.jsonc を読む。ファイルや欄が無ければ既定（課題管理なし・herdr・環境の宣言なし）。誤りなら TpmError。 */
export function readRolesConfig(configFile: string): FileConfig {
  return fileConfig(rawConfig(configFile), configFile);
}

/** 守りの宣言（infra と mcp の欄）だけを読む（ほかの欄は既定）。組織の守りの控えを読む時に使う（org-infra.ts）。label は誤りの字に出す呼び名。 */
export function declarationsConfig(raw: { infra?: unknown, mcp?: unknown }, label: string): FileConfig {
  return fileConfig({ ...(raw.infra === undefined ? {} : { infra: raw.infra }), ...(raw.mcp === undefined ? {} : { mcp: raw.mcp }) }, label);
}

function fileConfig(config: Record<string, unknown>, configFile: string): FileConfig {
  return {
    tracker: oneOf(config.tracker, TRACKERS, 'none', 'tracker', configFile),
    transport: transportField(config.transport, configFile),
    infra: infraField(config.infra, configFile),
    mcp: mcpField(config.mcp, configFile),
    mcpGuard: mcpGuardField(config.mcp, configFile),
    roles: rolesField(config, configFile),
    ...castlistField(config.castlist, configFile),
    ...castlistFrameField(config['castlist-frame'], configFile),
    ...fourKeysField(config['four-keys'], configFile),
    ...boardField(config.board, configFile),
    ...messagesField(config.messages, configFile),
    ...(config['on-doc-mismatch'] === undefined ? {} : { onDocMismatch: oneOf(config['on-doc-mismatch'], DOC_MISMATCH, 'report', 'on-doc-mismatch', configFile) }),
    ...orgField(config.org, config['title'], configFile),
    ...directorField(config.director, configFile),
  };
}

/** org の欄: 組織の印（真偽）。前の欄 title は読まず、org に書き替えるよう止める（t-wr54）。 */
function orgField(value: unknown, title: unknown, configFile: string): Pick<FileConfig, 'org'> {
  if (title !== undefined) throw new TpmError(`${configFile} の title は外しました。Director を起こす project（組織）なら "org": true に書き替え、ほかの project なら消してください（t-wr54）`);
  if (value === undefined) return {};
  if (typeof value !== 'boolean') throw new TpmError(`${configFile} の org は true か false にしてください（true の project で起こす TPM メンバーは Director）`);
  return { org: value };
}

/** director の欄: 上司の Director の project の folder の名（`engineering` など。持ち主の欄と同じ形: 英数字・`.`・`_`・`-`）。 */
function directorField(value: unknown, configFile: string): Pick<FileConfig, 'director'> {
  if (value === undefined) return {};
  if (typeof value !== 'string' || !OWNER_NAME.test(value) || value === '.' || value === '..') {
    throw new TpmError(`${configFile} の director は、上司の Director の project の folder の名（engineering など。英数字・.・_・- の 128 字まで）にしてください`);
  }
  return { director: value };
}

/** transport の欄。無ければ herdr。前のバージョンの cmux は、外した事を伝える誤りにする。 */
function transportField(value: unknown, configFile: string): Transport {
  if (value === 'cmux') throw new TpmError(`${configFile} の transport の cmux は外しました（メンバーは herdr で起こします）。この行を消すか、"herdr" にしてください`);
  return oneOf(value, TRANSPORTS, 'herdr', 'transport', configFile);
}

/** messages の欄。書いてあれば nats だけを受ける。前のバージョンの cmux は、外した事を伝える誤りにする。 */
function messagesField(value: unknown, configFile: string): { messages?: MessageRoute } {
  if (value === undefined) return {};
  if (value === 'cmux') throw new TpmError(`${configFile} の messages の cmux は外しました（メッセージは、いつも NATS JetStream で配ります）。この行を消してください`);
  return { messages: oneOf(value, MESSAGE_ROUTES, 'nats', 'messages', configFile) };
}

/** castlist が受けるのは、roster と同じ host の中からだけ（Host が 127.0.0.1 か localhost）。 */
const CASTLIST_URL = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/?$/;

/**
 * four-keys の欄（castlist と同じく、roster と同じ host の中の URL だけを受ける。four-keys も Host が 127.0.0.1・localhost の要求だけを受ける）。
 * 形は `{ "url": "<URL>", "envs": ["<環境>", …] }`（envs に名指した環境の起こし直しだけを送る）か、URL の字だけ（前の形。どの環境も送らない）。
 * URL だけの形も誤りにしないのは、設定と roster のバージョンを揃えて替える順の縛りを作らないため（local-27 の段 B）。
 */
function fourKeysField(value: unknown, configFile: string): Pick<FileConfig, 'fourKeys' | 'fourKeysEnvs'> {
  if (value === undefined) return {};
  const shape = `${configFile} の four-keys は { "url": "http://127.0.0.1:<port>", "envs": ["<環境>", …] } の形にしてください（url は http://127.0.0.1:<port> か http://localhost:<port>）`;
  const urlOf = (u: unknown): string => {
    if (typeof u !== 'string' || !CASTLIST_URL.test(u)) throw new TpmError(shape);
    return u.replace(/\/+$/, '');
  };
  if (typeof value === 'string') return { fourKeys: urlOf(value) };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TpmError(shape);
  const entry = value as Record<string, unknown>;
  const unknown = Object.keys(entry).filter(k => k !== 'url' && k !== 'envs');
  if (unknown.length > 0) throw new TpmError(`${shape}。知らない欄: ${unknown.join('・')}`);
  const envs = entry.envs ?? [];
  if (!Array.isArray(envs) || envs.some(e => typeof e !== 'string' || e === '')) throw new TpmError(`${shape}。envs は環境の名の字の並び`);
  return { fourKeys: urlOf(entry.url), fourKeysEnvs: [...new Set(envs as string[])] };
}

function castlistField(value: unknown, configFile: string): Pick<FileConfig, 'castlist'> {
  if (value === undefined) return {};
  if (typeof value !== 'string' || !CASTLIST_URL.test(value)) throw new TpmError(`${configFile} の castlist は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください`);
  return { castlist: value.replace(/\/+$/, '') };
}

const FRAME_FIELDS = ['glossary-url', 'links', 'agent-docs-url'];
/** 空白の無い http(s) の URL（細かい形は castlist が確かめる）。 */
const FRAME_URL = /^https?:\/\/\S+$/;

/** castlist-frame の欄。書いた欄だけを返す。links は object で受け、castlist に渡す JSON の字にする。 */
function castlistFrameField(value: unknown, configFile: string): Pick<FileConfig, 'castlistFrame'> {
  if (value === undefined) return {};
  const shape = `${configFile} の castlist-frame は { "glossary-url": "<URL>", "links": { … }, "agent-docs-url": "<URL>" } の形にしてください（書く欄だけ）`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TpmError(shape);
  const fields = value as Record<string, unknown>;
  const unknown = Object.keys(fields).filter(k => !FRAME_FIELDS.includes(k));
  if (unknown.length > 0) throw new TpmError(`${shape}。知らない欄: ${unknown.join('・')}`);
  const url = (name: string): string | undefined => {
    const v = fields[name];
    if (v === undefined) return undefined;
    if (typeof v !== 'string' || !FRAME_URL.test(v)) throw new TpmError(`${configFile} の castlist-frame の ${name} は http:// か https:// で始まる、空白の無い URL にしてください`);
    return v;
  };
  const glossaryUrl = url('glossary-url');
  const agentDocsUrl = url('agent-docs-url');
  const links = fields.links;
  if (links !== undefined && (typeof links !== 'object' || links === null || Array.isArray(links))) throw new TpmError(`${configFile} の castlist-frame の links は object（{ "<列の名>": [ { "url": …, "label": … } ] }）で書いてください（字にしない）`);
  return {
    castlistFrame: {
      ...(glossaryUrl === undefined ? {} : { glossaryUrl }),
      ...(links === undefined ? {} : { links: JSON.stringify(links) }),
      ...(agentDocsUrl === undefined ? {} : { agentDocsUrl }),
    },
  };
}

// four-keys-url（lightboard 1.17.0 から渡さない。AI-114）と github-mark-dir（lightboard 1.36.0 から渡さない）は古い欄。消すと、設定と roster のバージョンを揃えて
// 替える順の縛りが出て戻しも難しくなるので、受ける。
const BOARD_FIELDS = ['exchanges-since', 'four-keys-url', 'actions-stopwatch-url', 'github-mark-dir', 'sign-model-file', 'skins-dir'];
/** 秒までの UTC の時刻（画面のサーバーが受ける形）。 */
const BOARD_SINCE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
/** container の中から container の名で引く URL（`http://actions-stopwatch.box:8809` など。host の 127.0.0.1 は、container の中では container 自身）。口は要る（lightboard が起きる時に、口の無い・範囲の外の URL を断る）。 */
const BOARD_URL = /^http:\/\/[a-z0-9][a-z0-9.-]*\.box:(\d{1,5})$/;
/** 手元の folder の絶対の path（container の -v の字に入れられる物）。 */
const BOARD_DIR = /^\/[^:,\n\r]*$/;
/** 看板のモデルの file の絶対の path（folder の段は BOARD_DIR と同じ。名は `.glb` で終わり、`=` を含めない。-e の値に入れるため）。 */
const BOARD_GLB = /^\/[^:,\n\r]*\/[^/:,=\n\r]+\.glb$/;

/** 暦に在る時刻か（Date.parse は 2 月 30 日・24 時を次へ繰り上げて通すので、UTC に戻して元の字と比べる。画面のサーバーは起きる時に、暦に無い時刻を断る。t-5f7p の review-8 の指摘 1）。 */
function onCalendar(since: string): boolean {
  const t = Date.parse(since);
  return !Number.isNaN(t) && new Date(t).toISOString().replace(/\.000Z$/, 'Z') === since;
}

/** board の欄。書いた欄だけを返す。 */
function boardField(value: unknown, configFile: string): Pick<FileConfig, 'board'> {
  if (value === undefined) return {};
  const shape = `${configFile} の board は { "exchanges-since": "<UTC の時刻>", "four-keys-url": "<URL>", "actions-stopwatch-url": "<URL>", "github-mark-dir": "<folder の絶対の path>", "sign-model-file": "<.glb の file の絶対の path>", "skins-dir": "<folder の絶対の path>" } の形にしてください（書く欄だけ）`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TpmError(shape);
  const fields = value as Record<string, unknown>;
  const unknown = Object.keys(fields).filter(k => !BOARD_FIELDS.includes(k));
  if (unknown.length > 0) throw new TpmError(`${shape}。知らない欄: ${unknown.join('・')}`);
  const since = fields['exchanges-since'];
  if (since !== undefined && (typeof since !== 'string' || !BOARD_SINCE.test(since) || !onCalendar(since))) throw new TpmError(`${configFile} の board の exchanges-since は 2026-11-28T08:21:46Z の形（秒までの UTC。暦に在る日と 00〜23 時）にしてください`);
  const url = (name: string): string | undefined => {
    const v = fields[name];
    if (v === undefined) return undefined;
    const port = typeof v === 'string' ? Number(BOARD_URL.exec(v)?.[1]) : Number.NaN;
    if (typeof v !== 'string' || !(port >= 1 && port <= 65535)) throw new TpmError(`${configFile} の board の ${name} は http://<名>.box:<port> の形（container の名で引く URL。口は 1〜65535 で省かない。終わりの / は付けない）にしてください`);
    return v;
  };
  const fourKeysUrl = url('four-keys-url');
  const actionsStopwatchUrl = url('actions-stopwatch-url');
  const markDir = fields['github-mark-dir'];
  // container の -v に `<folder>:<中>:ro` で渡すので、`:`・`,` と改行を断る（~ は shell を通さないので開かない）。
  // / だけ・.. の段・後ろの空白は、写し間違いで広い folder を見せうるので断る（review-17 の提案 4）。
  const wide = (dir: string): boolean => dir === '/' || dir.split('/').includes('..') || /\s$/.test(dir);
  if (markDir !== undefined && (typeof markDir !== 'string' || !BOARD_DIR.test(markDir) || wide(markDir))) throw new TpmError(`${configFile} の board の github-mark-dir は / で始まる folder の絶対の path（~ は使えない。: と , と改行を含めない。/ だけ・.. の段・後ろの空白も断る）にしてください`);
  // file の在る folder を -v で見せるので、folder の段は github-mark-dir と同じく断る（/ の直下の file は、/ を見せるので断る）。
  const signModel = fields['sign-model-file'];
  if (signModel !== undefined && (typeof signModel !== 'string' || !BOARD_GLB.test(signModel) || wide(dirname(signModel)))) throw new TpmError(`${configFile} の board の sign-model-file は / で始まる .glb の file の絶対の path（~ は使えない。: と , と改行を含めず、名に = を含めない。/ の直下・.. の段も断る）にしてください`);
  const skinsDir = fields['skins-dir'];
  if (skinsDir !== undefined && (typeof skinsDir !== 'string' || !BOARD_DIR.test(skinsDir) || wide(skinsDir))) throw new TpmError(`${configFile} の board の skins-dir は / で始まる folder の絶対の path（~ は使えない。: と , と改行を含めない。/ だけ・.. の段・後ろの空白も断る）にしてください`);
  return {
    board: {
      ...(typeof since === 'string' ? { exchangesSince: since } : {}),
      ...(fourKeysUrl === undefined ? {} : { fourKeysUrl }),
      ...(actionsStopwatchUrl === undefined ? {} : { actionsStopwatchUrl }),
      ...(typeof markDir === 'string' ? { githubMarkDir: markDir } : {}),
      ...(typeof signModel === 'string' ? { signModelFile: signModel } : {}),
      ...(typeof skinsDir === 'string' ? { skinsDir } : {}),
    },
  };
}

function rolesField(config: Record<string, unknown>, configFile: string): RolesConfig['roles'] {
  const roles: RolesConfig['roles'] = {};
  for (const role of CONFIGURABLE_ROLES) {
    const value = config[role];
    if (value === undefined) continue;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TpmError(`${configFile} の ${role} は { "model": …, "effort": …, "permissionMode": …, "compactWindow": …, "cli": … } の形にしてください`);
    const settings: Partial<RoleSettings> & CliChoice = {};
    for (const field of ROLE_FIELDS) {
      const v = (value as Record<string, unknown>)[field];
      if (v === undefined) continue;
      // compactWindow は数（200000）でも書ける。10 進の字にそろえ、値の検査は resolveSettings がする（どこから来た値かを添えるため）。
      if (field === 'compactWindow' && typeof v === 'number') {
        settings[field] = String(v);
        continue;
      }
      if (typeof v !== 'string' || v === '') throw new TpmError(`${configFile} の ${role}.${field} は空でない文字列${field === 'compactWindow' ? 'か数' : ''}にしてください`);
      settings[field] = v;
    }
    const cli = (value as Record<string, unknown>).cli;
    if (cli !== undefined) settings.cli = oneOf(cli, CLIS, 'claude', `${role}.cli`, configFile);
    for (const field of CODEX_FIELDS) {
      const v = (value as Record<string, unknown>)[field];
      if (v === undefined) continue;
      if (typeof v !== 'string' || v === '') throw new TpmError(`${configFile} の ${role}.${field} は空でない文字列にしてください`);
      // Claude の model の id を Codex に渡さない（model の欄と取り違えた時に、起こす前に止める）。
      if (field === 'codexModel' && v.startsWith('claude-')) throw new TpmError(`${configFile} の ${role}.codexModel「${v}」は、Codex の model の id にしてください（claude- で始まる id は model の欄に書く）`);
      settings[field] = v;
    }
    roles[role] = settings;
  }
  return roles;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], fallback: T, field: string, configFile: string): T {
  if (value === undefined) return fallback;
  if (typeof value === 'string' && (choices as readonly string[]).includes(value)) return value as T;
  throw new TpmError(`${configFile} の ${field} は ${choices.join('・')} のどれかにしてください`);
}

function infraField(value: unknown, configFile: string): Record<string, InfraEnv> {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TpmError(`${configFile} の infra は { "<環境の名前>": { "guard": …, "match": […] } } の形にしてください`);
  }
  const infra: Record<string, InfraEnv> = {};
  for (const [name, env] of Object.entries(value as Record<string, unknown>)) {
    if (!ENV_NAME.test(name)) throw new TpmError(`${configFile} の infra の環境の名前は英小文字・数字・- にしてください: ${name}`);
    const e: Record<string, unknown> = typeof env === 'object' && env !== null ? env as Record<string, unknown> : {};
    const match = e.match;
    if (!Array.isArray(match) || match.length === 0 || !match.every(m => typeof m === 'string' && m.trim() !== '')) {
      throw new TpmError(`${configFile} の infra.${name}.match は、空でない文字列の配列にしてください`);
    }
    // * は語の末尾だけ（前方一致の印。guard.ts の hitsWords）。語の中ほどや、* だけの語は書けない。
    const star = (match as string[]).find(m => m.trim().split(/\s+/).some(w => w.slice(0, -1).includes('*') || w === '*'));
    if (star !== undefined) throw new TpmError(`${configFile} の infra.${name}.match の * は、語の末尾にだけ書けます（前方一致の印。* だけの語も書けません）: ${star}`);
    if (e.guard === undefined) throw new TpmError(`${configFile} の infra.${name}.guard がありません（${GUARDS.join('・')}）`);
    infra[name] = {
      // 前の名の手続き（ceo・ceo-only・pm・pm-only）は今の名に寄せて読む（t-pdu8・local-78）。
      guard: oneOf(currentUnknown(e.guard), GUARDS, 'free', `infra.${name}.guard`, configFile),
      match: match as string[],
      ...startFields(e, name, configFile),
      ...ownerField(e, name, configFile),
    };
  }
  return infra;
}

/**
 * healthz の頭（host の外を見ない）。口の直後は、終わり・/・?・# だけ（`…:8804@example.com/` で host を替えさせない。review-7 の指摘 1）。
 * 口は字で読む（URL の読みは 80 を口から消し、0 を通すため。review-6 の指摘 3）。
 */
const LOCAL_HEALTHZ = /^http:\/\/(?:127\.0\.0\.1|localhost):(\d{1,5})(?:[/?#]\S*)?$/;

/** healthz に書ける URL か（t-cqm7）。 */
export function localHealthz(url: string): boolean {
  const port = LOCAL_HEALTHZ.exec(url)?.[1];
  if (port === undefined || Number(port) < 1 || Number(port) > 65535) return false;
  try {
    const u = new URL(url);
    return (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.username === '' && u.password === '';
  }
  catch {
    return false;
  }
}

/** 環境の宣言の owner（持ち主の project の folder の名。t-sgnw）を読む。書かなければ何も返さない。 */
function ownerField(e: Record<string, unknown>, name: string, configFile: string): Pick<InfraEnv, 'owner'> {
  if (e.owner === undefined) return {};
  if (typeof e.owner !== 'string' || !OWNER_NAME.test(e.owner)) {
    throw new TpmError(`${configFile} の infra.${name}.owner は、持ち主の project の folder の名（英数字・. _ - の 1〜128 字。roster other-tpm に書く名）にしてください`);
  }
  return { owner: e.owner };
}

/** 環境の宣言の start と、start と一緒にだけ書ける欄（healthz・healthzSeconds・ready・version）を読む（t-cqm7・t-gc23）。書かなければ何も返さない。守りの内かは roster setup が見る（InfraEnv.start の注）。 */
function startFields(e: Record<string, unknown>, name: string, configFile: string): Pick<InfraEnv, 'start' | 'healthz' | 'healthzSeconds' | 'ready' | 'version'> {
  const { start, healthz, healthzSeconds, ready, version } = e;
  if (start === undefined) {
    const alone = Object.entries({ healthz, healthzSeconds, ready, version }).find(([, v]) => v !== undefined)?.[0];
    if (alone !== undefined) throw new TpmError(`${configFile} の infra.${name}.${alone} は、start と一緒にだけ書けます`);
    return {};
  }
  if (!Array.isArray(start) || start.length === 0 || !start.every(s => typeof s === 'string' && /^\S+$/.test(s))) {
    throw new TpmError(`${configFile} の infra.${name}.start は、空白の無い container の名の、空でない配列にしてください`);
  }
  if (healthz !== undefined && (typeof healthz !== 'string' || !localHealthz(healthz))) {
    throw new TpmError(`${configFile} の infra.${name}.healthz は http://127.0.0.1:<port> か http://localhost:<port> に path を続けた物にしてください（port は 1〜65535）`);
  }
  if (healthzSeconds !== undefined) {
    if (healthz === undefined) throw new TpmError(`${configFile} の infra.${name}.healthzSeconds は、healthz と一緒にだけ書けます`);
    if (!waitSeconds(healthzSeconds)) throw new TpmError(`${configFile} の infra.${name}.healthzSeconds は 1〜${MAX_WAIT_SECONDS} の整数（秒）にしてください`);
  }
  const names = [...new Set(start as string[])];
  return {
    start: names,
    ...(healthz === undefined ? {} : { healthz }),
    ...(healthzSeconds === undefined ? {} : { healthzSeconds }),
    ...(ready === undefined ? {} : { ready: readyField(ready, names, name, configFile) }),
    ...(version === undefined ? {} : { version: versionField(version, names, name, configFile) }),
  };
}

/** 待つ長さに書ける上限（秒）と、ready の seconds を書かない時の長さ（t-gc23）。 */
const MAX_WAIT_SECONDS = 600;
const READY_SECONDS = 60;
const integerIn = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= max;
const waitSeconds = (value: unknown): value is number => integerIn(value, MAX_WAIT_SECONDS);

/** infra の環境の ready の欄を読む（t-gc23）。start の最後の物には後ろが無く、待ちが使われないので断る（healthz で見る）。 */
function readyField(value: unknown, start: string[], name: string, configFile: string): Record<string, ReadyProbe> {
  const at = `${configFile} の infra.${name}.ready`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TpmError(`${at} は { "<start の名>": { "port": <port>, "path": "/…", "seconds": <秒> } } の形にしてください（path と seconds は省ける）`);
  }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([container, probe]) => {
    if (!start.includes(container)) throw new TpmError(`${at} の ${container} は、同じ環境の start にありません`);
    if (container === start.at(-1)) throw new TpmError(`${at} の ${container} は start の最後なので、待つ物がありません（起きたかは healthz で見る）`);
    const p = typeof probe === 'object' && probe !== null && !Array.isArray(probe) ? probe as Record<string, unknown> : {};
    const { port, path, seconds = READY_SECONDS } = p;
    const unknown = Object.keys(p).find(k => !['port', 'path', 'seconds'].includes(k));
    if (unknown !== undefined) throw new TpmError(`${at} の ${container} に知らない欄があります: ${unknown}（port・path・seconds）`);
    if (!integerIn(port, 65535)) throw new TpmError(`${at} の ${container} の port は 1〜65535 の整数にしてください`);
    if (path !== undefined && (typeof path !== 'string' || !/^\/\S*$/.test(path))) throw new TpmError(`${at} の ${container} の path は / で始まる、空白の無い字にしてください`);
    if (!waitSeconds(seconds)) throw new TpmError(`${at} の ${container} の seconds は 1〜${MAX_WAIT_SECONDS} の整数（秒）にしてください`);
    return [container, { port, ...(path === undefined ? {} : { path }), seconds }];
  }));
}

/** GitHub の repo の名（owner/repo）。 */
export const GITHUB_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** infra の環境の version の欄を読む（t-cqm7）。 */
function versionField(value: unknown, start: string[], name: string, configFile: string): DeclaredVersion {
  const v = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  const { container, docs, repo } = v ?? {};
  if (v === undefined || typeof container !== 'string' || typeof docs !== 'string' || Object.keys(v).some(k => k !== 'container' && k !== 'docs' && k !== 'repo')) {
    throw new TpmError(`${configFile} の infra.${name}.version は { "container": "<start の名>", "docs": "<バージョンを上げる頁の URL>", "repo": "<owner/repo。任意>" } の形にしてください`);
  }
  if (!start.includes(container)) throw new TpmError(`${configFile} の infra.${name}.version.container の ${container} は、同じ環境の start にありません`);
  if (!/^https:\/\/\S+$/.test(docs)) throw new TpmError(`${configFile} の infra.${name}.version.docs は https:// で始まる URL にしてください`);
  if (repo !== undefined && (typeof repo !== 'string' || !GITHUB_REPO.test(repo))) throw new TpmError(`${configFile} の infra.${name}.version.repo は、tag を読む GitHub の repo（owner/repo）にしてください`);
  return { container, docs, ...(repo === undefined ? {} : { github: repo }) };
}

/** project の folder 自身の設定の呼び名。 */
export const OWN_LABEL = 'この folder';
/** 設定の呼び名（出力に書く字）。project の folder 自身は「この folder」、直下の folder はその path。 */
export const sourceLabel = (source: Pick<ConfigSource, 'name'>): string => source.name === '' ? OWN_LABEL : source.name;

/** 直下の folder を探すときに見ない名前。 */
const SKIP_FOLDERS = new Set(['node_modules']);

/**
 * project の folder の設定に書いた folders（集める folder を、project の folder からの path で名指す）。欄が無ければ undefined（直下を探す）。
 * 重なりと project の folder 自身は除く。
 */
function foldersField(value: unknown, configFile: string, project: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(f => typeof f === 'string' && f.trim() !== '')) {
    throw new TpmError(`${configFile} の folders は、集める folder（この folder からの path）の配列にしてください`);
  }
  return [...new Set(value as string[])].filter(f => resolve(project, f) !== project);
}

/** project の直下の folder のうち、設定（古い名前の config.json を含む）がある物を名前の順に返す。`.` で始まる物と node_modules は見ない。 */
function foldersWithConfig(project: string): string[] {
  return readdirSync(project, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.') && !SKIP_FOLDERS.has(e.name))
    .map(e => e.name)
    .filter(name => ['config.jsonc', 'config.json'].some(f => existsSync(join(project, name, '.claude', 'roles', f))))
    .sort();
}

/**
 * 重ねて読む組織の守り（org-infra.ts の readOrgLayer が作る）。sources は、控え → 今の組織の設定の順（読めない時は控えだけ）で、
 * 設定は守りの宣言（infra と、mcp の守りだけの項）だけを持つ。notes は ⚠ の行。
 */
export interface OrgLayer {
  /** 組織の project の folder。 */
  project: string
  sources: ConfigSource[]
  notes: string[]
}

/** 集めた設定と、folders に書いたのに設定が無いので読み飛ばした folder。 */
interface CollectedSources {
  sources: ConfigSource[]
  /** project の folder の設定に書いた folders。欄が無ければ undefined。 */
  folders?: string[]
  skipped: SkippedFolder[]
}

/**
 * 集める設定を読む: project の folder 自身と、その直下の folder のうち設定がある物（1 段だけ）。
 * project の folder の設定に folders があれば、探さずに書いた folder だけを集める。
 * 書いた folder に設定の file が無ければ、投げずに読み飛ばして skipped に入れる（宣言なしとして扱う。設定の 1 行で全てのメンバーを止めないため。t-3sew・監査 3 の R17）。
 * 設定の file が在って壊れている時と、古い名の config.json だけがある時は、今までどおり投げる（直下の設定も infra・mcp の守りを宣言しうるので、黙って外さない）。
 * 直下の folder の設定に書いた folders は読まない。
 * ownFile は、project の folder 自身の設定として読む file（既定は <project>/.claude/roles/config.jsonc。roster start が書く前の一時の file を確かめる時に渡す）。
 */
function collectConfigSources(project: string, ownFile?: string): CollectedSources {
  const source = (name: string): ConfigSource => {
    const dir = resolve(project, name);
    const file = name === '' && ownFile !== undefined ? ownFile : rolesConfigFile(dir);
    const raw = rawConfig(file);
    return { name, dir, file, exists: existsSync(file), written: Object.keys(raw), config: fileConfig(raw, file) };
  };
  const own = source('');
  const named = foldersField(rawConfig(own.file).folders, own.file, project);
  const folders = (named ?? foldersWithConfig(project)).map(source);
  const skipped = folders.filter(s => !s.exists).map(s => ({ name: s.name, file: s.file }));
  return { sources: [own, ...folders.filter(s => s.exists)], ...(named === undefined ? {} : { folders: named }), skipped };
}

/** 集める設定を読む（collectConfigSources の、集めた設定だけ。読み飛ばした folder は入らない）。 */
export function readConfigSources(project: string): ConfigSource[] {
  return collectConfigSources(project).sources;
}

/** 読み飛ばした folder ごとの警告の 1 行（roster hello・roster start・roster infra list の頭に出す）。 */
export function skippedWarnings(config: Pick<RolesConfig, 'skipped' | 'sources'>): string[] {
  const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
  return config.skipped.map(s => `⚠ ${own} の folders に書いた ${s.name} に、設定がありません（${s.file}）。宣言なしとして読み飛ばしています。設定を入れるか、folders から外してください`);
}

/** 手続きの厳しさ（後ろほど厳しい）。同じ名前の環境がいくつもの設定にあれば、厳しい方にする。 */
export const strictest = (a: Guard, b: Guard): Guard => GUARDS.indexOf(a) >= GUARDS.indexOf(b) ? a : b;

/**
 * project の folder とその直下の folder の設定を合わせる。
 * 課題管理: 道具ごとに、宣言した設定を覚える（none は足さない）。infra: 組織の守り（layer）と project の folder 自身の設定だけを、環境の名前ごとに合わせ、
 * 同じ名前は match を足して厳しい方の手続きにする。直下の folder（clone）の infra は読まない（守りの宣言の正は組織の設定。local-13 の段 5。
 * repo の宣言は roster infra diff が組織と比べ、持ち主の DevOps が roster infra adopt で取り込む）。
 * mcp: 名ごとに合わせ、同じ名は deny を足し合わせる（mcp.ts の composeMcp）。
 * 連携・メンバーの既定・castlist・メッセージを配る道: project の folder の設定だけ（直下の folder の値は読まない）。
 * ownFile は、project の folder 自身の設定として読む file（collectConfigSources と同じ。既定は <project>/.claude/roles/config.jsonc）。
 * layer は、重ねて読む組織の守り（org-infra.ts の readOrgLayer。控え → 今の組織の設定の順）。infra と mcp の守りだけに効き、集めた設定（sources）の先に読む。
 * そのため、先に書いた物を使う欄（healthz・ready・version）と持ち主は、組織の物が効く（宣言の正が組織なので。local-13）。
 */
export function composeRolesConfig(project: string, ownFile?: string, layer?: OrgLayer): RolesConfig {
  const { sources, folders, skipped } = collectConfigSources(project, ownFile);
  const [own] = sources;
  if (own === undefined) throw new TpmError(`設定を読めません: ${project}`);
  const layered = layer?.sources ?? [];
  const all = [...layered, ...sources];
  // infra を読む設定: 組織の守りの層と project の folder 自身だけ（clone の infra は読まない。local-13 の段 5）。mcp は渡す server を clone から読み続ける。
  const guarding = [...layered, own];
  // 組織の層が宣言する環境の名。その名の持ち主は層（控え → 今の file）から、ほかの名は今までどおり project の folder 自身から読む（local-13 の review-6 の指摘 1）。
  const layerNames = new Set(layered.flatMap(s => Object.keys(s.config.infra)));
  const infra: Record<string, InfraEnv> = {};
  for (const s of guarding) {
    for (const [name, declared] of Object.entries(s.config.infra)) {
      const had = infra[name];
      const reads = layerNames.has(name) ? layered.includes(s) : s === own;
      // 持ち主は reads の設定の欄だけを、先に読んだ物から読む。ほかの設定（repo・層が宣言する名での project の folder 自身）の欄は読まず、知らせるために控える
      // （repo の 1 行で持ち主が黙って替わらないように。t-sgnw の review-3 の指摘 1）。project の folder 自身の欄が組織と同じなら、控えない（写しを持つ班が多いため）。
      const env: InfraEnv = { ...declared };
      delete env.owner;
      const owner = had?.owner ?? (reads ? declared.owner : undefined);
      const ignore = !reads && declared.owner !== undefined && !(s === own && declared.owner === owner);
      const ignored = [...had?.ownerIgnored ?? [], ...(ignore ? [{ owner: declared.owner!, from: sourceLabel(s) }] : [])];
      const ownerParts = { ...(owner === undefined ? {} : { owner }), ...(ignored.length === 0 ? {} : { ownerIgnored: ignored }) };
      // start は集めた順に足して重ねを除き、healthz（healthzSeconds と組）・version と、ready の名ごとの見方は先に書いた物。version には宣言した設定の folder を持たせる（t-cqm7）。
      const start = [...new Set([...had?.start ?? [], ...env.start ?? []])];
      const { healthz, healthzSeconds } = had?.healthz === undefined ? env : had;
      const ready = { ...env.ready, ...had?.ready };
      // 組織の守りの設定は git の repo の folder でないので、tag を読む folder を持たせない。後で読む project の folder 自身の設定が同じ環境の version を
      // 書いていれば、その folder を補う（組織の version が勝っても、その folder の tag でバージョンを比べ続ける。local-13 の review-6 の提案 5。
      // 段 5 から clone の設定は読まないので、補うのは project の folder 自身だけ。clone が無ければ roster setup は version.repo の GitHub の tag を読む）。
      const mine = env.version === undefined ? undefined : { ...env.version, ...(layered.includes(s) ? {} : { repo: s.dir }) };
      const version = had?.version === undefined ? mine : had.version.repo === undefined && mine?.repo !== undefined ? { ...had.version, repo: mine.repo } : had.version;
      infra[name] = had === undefined
        ? { ...env, ...(version === undefined ? {} : { version }), ...ownerParts, from: [sourceLabel(s)] }
        : {
            guard: strictest(had.guard, env.guard),
            match: [...new Set([...had.match, ...env.match])],
            ...(start.length === 0 ? {} : { start }),
            ...(healthz === undefined ? {} : { healthz }),
            ...(healthzSeconds === undefined ? {} : { healthzSeconds }),
            ...(Object.keys(ready).length === 0 ? {} : { ready }),
            ...(version === undefined ? {} : { version }),
            ...ownerParts,
            from: [...had.from ?? [], sourceLabel(s)],
          };
    }
  }
  // 控えの呼び名は、控えだけが宣言する環境（組織の設定から減らされた環境）にだけ残す（ほかでは今の設定の呼び名で足りる。断りの字を長くしない）。
  const goodLabels = new Set(layered.slice(0, 1).map(sourceLabel));
  for (const env of Object.values(infra)) {
    const kept = (env.from ?? []).filter(label => !goodLabels.has(label));
    if (kept.length > 0) env.from = kept;
  }
  const declared = (tool: RecordingTracker): ConfigSource[] => sources.filter(s => s.config.tracker === tool);
  const { servers, guards } = mergeMcpGuards(composeMcp(all, sourceLabel), all, sourceLabel);
  return {
    transport: own.config.transport,
    trackers: { jira: declared('jira'), github: declared('github') },
    infra,
    mcp: servers,
    mcpGuard: guards,
    ...(layer === undefined ? {} : { orgInfra: { project: layer.project, notes: layer.notes } }),
    roles: own.config.roles,
    ...(own.config.castlist === undefined ? {} : { castlist: own.config.castlist }),
    ...(own.config.castlistFrame === undefined ? {} : { castlistFrame: own.config.castlistFrame }),
    ...(own.config.fourKeys === undefined ? {} : { fourKeys: own.config.fourKeys }),
    ...(own.config.fourKeysEnvs === undefined ? {} : { fourKeysEnvs: own.config.fourKeysEnvs }),
    ...(own.config.board === undefined ? {} : { board: own.config.board }),
    ...(own.config.messages === undefined ? {} : { messages: own.config.messages }),
    ...(own.config.org === undefined ? {} : { org: own.config.org }),
    ...(own.config.director === undefined ? {} : { director: own.config.director }),
    sources,
    ...(folders === undefined ? {} : { folders }),
    skipped,
  };
}

/** 読んだ設定と、それぞれの課題管理を 1 行に並べる（「この folder＝無い・roster＝jira」）。止まるときの文に添える。 */
export function describeTrackers(sources: ConfigSource[]): string {
  return sources.map(s => `${sourceLabel(s)}＝${s.exists ? s.config.tracker : '無い'}`).join('・');
}

/**
 * 課題管理を宣言した設定が無い時の 1 行（TPM 側の roster hello。local-13 の段 5）: folders を書いた班が、Jira を宣言した clone（roster・artifact-shelf・
 * message-records）を全て外すと、Jira の形の Key の課題に記録を書かなくなる。folders を書かない形（新しく使う 1 班）では出さない。
 */
export function trackerNote(config: Pick<RolesConfig, 'trackers' | 'folders' | 'sources'>): string[] {
  if (config.folders === undefined || config.trackers.jira.length > 0 || config.trackers.github.length > 0) return [];
  const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
  return [`⚠ 課題管理を宣言した設定がありません（読んだ設定: ${describeTrackers(config.sources)}）。Jira の形の Key（ABC-12）の課題には記録を書きません。Jira に書くなら ${own} に "tracker": "jira" を足してください`];
}

/** 集めた設定の skill-sets を足す（集めた順。重なりは除く）。 */
export function composeSkillSets(sources: ConfigSource[], root: string): string[] {
  return [...new Set(sources.flatMap(s => readSkillSets(s.file, root)))];
}

/** 環境の呼び名: project の folder 自身の宣言だけなら名前、直下の folder の宣言があれば「名前（roster の設定）」。 */
export function envLabel(name: string, env: InfraEnv): string {
  const from = env.from ?? [];
  return from.some(f => f !== OWN_LABEL) ? `${name}（${from.join('・')} の設定）` : name;
}
