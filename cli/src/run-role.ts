// roster run-role <Key> --project <folder> --state <folder>: 連携の道具がメンバーの居場所で動かす短い命令。名簿を読み、旗と環境変数を付けて claude（名簿の cli が codex の行は codex）を起こす。
// 起動の命令に長さの上限がある道具でも、model・skill セット・最初の入力を気にせず渡せる。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { codexArgs, codexMcpNames, runCodex, versionWarning, writeCodexHooks, writeCodexSkill } from './codex.ts';
import { guardSettings } from './guard.ts';
import { mcpDenies, memberServers, writeMcpConfig } from './mcp.ts';
import { isTpmRole, ROLES, type RoleName } from './protocol.ts';
import { REPLY_LANGUAGE } from './command.ts';
import type { RoleRecord } from './roster.ts';
import type { RolesConfig } from './config.ts';
import type { State } from './state.ts';
import { ASK_LANGUAGE, type EnvName, LAUNCH_ENV, withEnv } from './env.ts';

/**
 * claude の引数。--add-dir は後ろの語もまとめて folder として読むので、最初の入力の前に -- を置く。
 * --settings で guard（roster guard）の hook を付ける。hook の拒否は bypassPermissions でも効く。見る道具は役割で決まる（guardSettings）。
 * --add-dir の先の settings の hook は読まれないので、ここで渡す。
 * mcp は、設定の mcp 欄から組んだ物（memberMcp）: file があれば --mcp-config で渡し、deny を settings の permissions.deny に足す（--add-dir の先の .mcp.json も読まれないため）。
 * castlist は、設定の castlist の URL（castlistUrl）。在れば、settings の env に計測の値と、中身の旗を切る値を書く（telemetrySettingsEnv。AI-60）。
 */
export function claudeArgs(record: RoleRecord, root: string, mcp: MemberMcp = { deny: [] }, castlist?: string): string[] {
  return [
    '--settings',
    // TPM 側の行（Director が起こす部下の TPM メンバー）は、roster start の 1 行と同じく、役の無い guard の hook と返事の言葉の 1 文で起こす（t-wr54）。
    guardSettings(join(root, 'cli', 'bin', 'roster'), isTpmRole(record.role) ? undefined : record.role, mcp.deny, castlist === undefined ? undefined : telemetrySettingsEnv(castlist)),
    ...(isTpmRole(record.role) ? ['--append-system-prompt', REPLY_LANGUAGE] : []),
    '--model',
    record.model,
    '--effort',
    record.effort,
    '--permission-mode',
    record.permissionMode,
    ...(mcp.file === undefined ? [] : ['--mcp-config', mcp.file]),
    '--add-dir',
    ...record.addDirs,
    '--',
    ROLES[record.role].prompt,
  ];
}

/**
 * メンバーに渡す環境変数。メンバーの roster は、これで project（設定）・状態の folder・自分の Key を知る。PATH の頭に roster の folder を足す。
 * ARTIFACT_SHELF_NO_DELETE は、置き場の CLI（artifact-shelf）に「消す命令は何もせずに止まれ」と伝える（消してよいのは TPM メンバーだけ。guard と二重に守る）。
 * ARTIFACT_SHELF_LANG・MESSAGE_RECORDS_LANG は、置き場とメッセージの記録の CLI の言語を日本語に決める（CLI は言語の環境が無いと英語で出す。メンバーは日本語で読む。AI-48）。
 * メッセージの記録（message-records。前の名 pagetray）は消す操作を持たないので、消すのを止める変数は渡さない（前の PAGETRAY_NO_DELETE・PAGETRAY_LANG は AI-110 でやめた）。
 * 名簿に起こしの id（castlist を設定した時に roster assign・roster audit start が書く）があれば、起こしの印（LAUNCH_ENV）を渡す:
 * 起こしの id・起こした者・頼んだ model と effort（claude の --model・--effort と同じ値）・起こしたばかりの印。受け継いだ印（TPM メンバーの ROSTER_*）は渡さない。
 * 自動の圧縮の窓（CLAUDE_CODE_AUTO_COMPACT_WINDOW）は、名簿の compactWindow があればその値を渡す。無ければ、受け継いだ値も渡さない
 * （undefined の名は、spawn が子に渡さない。roster#431）。castlist の印 tpm.compact-window は、roster が渡した値だけになる。
 * castlist の URL があれば、計測の値（telemetryEnv）を付け、受け継いだ計測の変数（中身の旗・ほかの送り先・BETA の変数）を消す（AI-60）。
 * Code Mode（CLAUDE_CODE_EXPERIMENTAL_CODE_MODE）は、名簿の codeMode が真のメンバーにだけ 1 を渡し、ほかは受け継いだ値も渡さない（castlist の印 tpm.code-mode を、名簿と揃える）。
 */
export function roleEnv(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv, castlist?: string): NodeJS.ProcessEnv {
  const launch: Partial<Record<EnvName, string | undefined>> = record.launch === undefined
    ? Object.fromEntries(LAUNCH_ENV.map(name => [name, undefined]))
    : { LAUNCH: record.launch, LAUNCHED_BY: record.launchedBy, LAUNCH_MODEL: record.model, LAUNCH_EFFORT: record.effort, LAUNCH_FRESH: '1' };
  return {
    ...withEnv(env, { ...launch, PROJECT: project, STATE: state, KEY: record.key, ROLE: record.role }),
    // 消す命令を何もせずに止めるのはメンバーだけ（TPM 側の行はページを消せる。review-7 の指摘 2）。
    ARTIFACT_SHELF_NO_DELETE: isTpmRole(record.role) ? undefined : '1',
    ARTIFACT_SHELF_LANG: ASK_LANGUAGE,
    MESSAGE_RECORDS_LANG: ASK_LANGUAGE,
    PATH: `${join(root, 'cli', 'bin')}:${env.PATH ?? ''}`,
    // 自動の圧縮の窓は、起こした側（TPM メンバーの terminal）の物を受け継がず、名簿の値（roster assign などが resolveSettings で決めた物）だけを渡す（t-ytmq）。
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: record.compactWindow,
    ...(castlist === undefined ? {} : { ...dropTelemetry(env), ...telemetryEnv(castlist) }),
    CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: record.codeMode === true ? '1' : undefined,
  };
}

/** 中身を送る旗（どれも既定は送らない）。--settings の env では 0 にして明示で切る。 */
const CONTENT_FLAGS = ['OTEL_LOG_USER_PROMPTS', 'OTEL_LOG_ASSISTANT_RESPONSES', 'OTEL_LOG_TOOL_DETAILS', 'OTEL_LOG_TOOL_CONTENT', 'OTEL_LOG_RAW_API_BODIES', 'OTEL_LOG_MANAGED_SETTINGS'] as const;

/**
 * 利用者の settings の env から castlist への送りに混ざりうる OTEL_* の変数（ほかの送り先・header（会社の collector の token など）・属性）。
 * --settings の env では空にする（Claude Code 2.1.340 で、空の字が header と属性を消すことを確かめた。AI-60 の review-6）。
 */
const FOREIGN_OTLP = ['OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_EXPORTER_OTLP_HEADERS', 'OTEL_EXPORTER_OTLP_LOGS_HEADERS', 'OTEL_RESOURCE_ATTRIBUTES'] as const;

/** 頭が OTEL_ でない計測の変数（BETA_TRACING_ENDPOINT などがあると、出来事が別の送り先へ行き、中身も足される）。--settings の env では空にする。 */
const BETA_TELEMETRY = ['ENABLE_BETA_TRACING_DETAILED', 'BETA_TRACING_ENDPOINT', 'CLAUDE_CODE_ENHANCED_TELEMETRY_BETA', 'ENABLE_ENHANCED_TELEMETRY_BETA'] as const;

/**
 * castlist の URL があればメンバーに付ける計測の値: 出来事（logs）だけを、castlist の /v1/logs へ http/json で送る（数と span は送らない）。
 * 送り先は roster と同じ host の中の castlist（castlistUrl が 127.0.0.1・localhost だけを受ける）。
 */
export function telemetryEnv(castlist: string): Record<string, string> {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_METRICS_EXPORTER: 'none',
    OTEL_TRACES_EXPORTER: 'none',
    OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${castlist}/v1/logs`,
  };
}

/**
 * メンバーの --settings の env（利用者の settings より上で効く）: 計測の値と、中身の旗を 0・ほかの送り先と header と属性・BETA の変数を空にした値。
 * Claude Code 2.1.340 で、--settings の env が送り先の変数に効き、0 と空の字が旗を切ることを確かめた（AI-60 の plan-4 の 8 章の 2）。
 */
export function telemetrySettingsEnv(castlist: string): Record<string, string> {
  return {
    ...telemetryEnv(castlist),
    ...Object.fromEntries(CONTENT_FLAGS.map(name => [name, '0'])),
    ...Object.fromEntries([...FOREIGN_OTLP, ...BETA_TELEMETRY].map(name => [name, ''])),
  };
}

/** 受け継いだ計測の変数を消す（OTEL_* の全てと BETA の変数。telemetryEnv が付ける物は、後ろで書き直す）。 */
function dropTelemetry(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries([...Object.keys(env).filter(name => name.startsWith('OTEL_')), ...BETA_TELEMETRY].map(name => [name, undefined]));
}

/** メンバーに渡す MCP（--mcp-config の file と、止める道具と守る file の deny）。missing は、許したが宣言に無い名（渡していない）。 */
export interface MemberMcp {
  file?: string
  deny: string[]
  missing?: string[]
}

/** 組織の守りの file への Edit の rule（Edit・Write の道具の手を全て止める。org-adopt.ts の orgFileDenies）を、settings の permissions.deny に足す（local-13・local-26）。 */
export const withOrgDenies = (mcp: MemberMcp, denies: string[]): MemberMcp => ({ ...mcp, deny: [...mcp.deny, ...denies] });

/**
 * 起こすたびに、合わせた設定の mcp 欄から組む（宣言は名簿に持たせない。設定を直せば、前に振ったメンバーも次に起こす時から効く）。
 * optIn の server は、名簿に許した名（roster assign --mcp）があるメンバーにだけ渡す。宣言があれば、状態の folder に Claude Code の MCP の設定を書く。
 */
export function memberMcp(config: Pick<RolesConfig, 'mcp'> & Partial<Pick<RolesConfig, 'mcpGuard'>>, state: Pick<State, 'dir' | 'write'>, key: string, allowed: string[] = [], role?: RoleName): MemberMcp {
  const { servers, missing } = memberServers(config.mcp, allowed, role);
  const file = writeMcpConfig(state, key, servers);
  return { ...(file === undefined ? {} : { file }), deny: mcpDenies(servers, config.mcp, config.mcpGuard ?? {}), ...(missing.length === 0 ? {} : { missing }) };
}

/**
 * Codex CLI のメンバーに渡す環境変数。roleEnv の物から、Claude Code のための変数（CLAUDECODE・CLAUDE_CODE_*）を除く
 * （受け継いだ CLAUDE_CODE_SESSION_ID が残ると、メンバーの roster が、自分を起こした側の Claude Code の会話と読み違える）。計測の値（Claude Code の OTEL の出来事）も付けない。
 * 頼んだ model と effort の印（LAUNCH_ENV）は、Codex CLI の物（名簿の codexModel・codexEffort）にする。どちらかが無ければ渡さない（castlist には、頼んだ設定を送らない）。
 */
export function codexEnv(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const launched = record.launch !== undefined && record.codexModel !== undefined && record.codexEffort !== undefined;
  const base = withEnv(roleEnv(record, project, state, root, env), { LAUNCH_MODEL: launched ? record.codexModel : undefined, LAUNCH_EFFORT: launched ? record.codexEffort : undefined });
  return Object.fromEntries(Object.entries(base).filter(([name]) => name !== 'CLAUDECODE' && !name.startsWith('CLAUDE_CODE_')));
}

/**
 * codex を起こし、終わるまで待って終了コードを返す。起こす前に、置き場の MCP の server の名を読み（全て外す）、hook の束・役割の手順書・指示の file を自分の場所に書く。
 * writable は、囲いの中から書ける folder（自分の場所のほかに、roster の命令が書く状態の folder など）。
 */
function runCodexRole(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv, writable: string[]): number {
  const roleEnvironment = codexEnv(record, project, state, root, env);
  const mcp = codexMcpNames(roleEnvironment);
  const place = writeCodexHooks(record.cwd, join(root, 'cli', 'bin', 'roster'));
  writeCodexSkill(place, record.role, record.addDirs);
  const version = runCodex(['--version'], { env: roleEnvironment, encoding: 'utf8' });
  const warning = versionWarning(String(version.stdout ?? ''));
  if (warning !== undefined) process.stderr.write(`${warning}\n`);
  const r = runCodex(codexArgs({ ...record, cwd: place }, { writable, mcp, env: roleEnvironment }), { cwd: place, env: roleEnvironment, stdio: 'inherit' });
  if (r.error) throw r.error;
  return r.status ?? 1;
}

/**
 * claude（名簿の cli が codex の行は codex）を起こし、終わるまで待って終了コードを返す。castlist は設定の castlist の URL（在れば計測の値を付ける）。
 * writable は、Codex CLI の囲いの中から書ける folder（無ければ状態の folder だけ）。
 */
export function runRole(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv = process.env, mcp: MemberMcp = { deny: [] }, castlist?: string, writable: string[] = [state]): number {
  if (record.cli === 'codex') return runCodexRole(record, project, state, root, env, writable);
  const r = spawnSync('claude', claudeArgs(record, root, mcp, castlist), { cwd: record.cwd, env: roleEnv(record, project, state, root, env, castlist), stdio: 'inherit' });
  if (r.error) throw r.error;
  return r.status ?? 1;
}
