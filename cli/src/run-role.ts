// roster run-role <Key> --project <folder> --state <folder>: 連携の道具が担当の居場所で動かす短い命令。名簿を読み、旗と環境変数を付けて claude を起こす。
// 起動の命令に長さの上限がある道具（cmux は 1,024 バイト）でも、model・skill セット・最初の入力を気にせず渡せる。
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { guardSettings } from './guard.ts';
import { mcpDenies, seatServers, writeMcpConfig } from './mcp.ts';
import { ROLES } from './protocol.ts';
import type { RoleRecord } from './roster.ts';
import type { RolesConfig } from './config.ts';
import type { State } from './state.ts';
import { ASK_LANGUAGE, type EnvName, LAUNCH_ENV, withEnv } from './env.ts';

/**
 * claude の引数。--add-dir は後ろの語もまとめて folder として読むので、最初の入力の前に -- を置く。
 * --settings で guard（roster guard）の hook を付ける。hook の拒否は bypassPermissions でも効く。見る道具は役割で決まる（guardSettings）。
 * --add-dir の先の settings の hook は読まれないので、ここで渡す。
 * mcp は、設定の mcp 欄から組んだ物（seatMcp）: file があれば --mcp-config で渡し、deny を settings の permissions.deny に足す（--add-dir の先の .mcp.json も読まれないため）。
 */
export function claudeArgs(record: RoleRecord, root: string, mcp: SeatMcp = { deny: [] }): string[] {
  return [
    '--settings',
    guardSettings(join(root, 'cli', 'bin', 'roster'), record.role, mcp.deny),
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
 * 担当に渡す環境変数。担当の roster は、これで project（設定）・状態の folder・自分の Key を知る。PATH の頭に roster の folder を足す。
 * PAGETRAY_NO_DELETE は、置き場の CLI（pagetray）に「消す命令は何もせずに止まれ」と伝える（消してよいのは TPM 担当だけ。guard と二重に守る）。
 * PAGETRAY_LANG は、置き場の CLI の言語を日本語に決める（pagetray 2.1.0 から、CLI は言語の環境が無いと英語で出す。担当は日本語で読む。AI-48）。
 * AI-59 で置き場の CLI は artifact-shelf になったので、同じ 2 つを ARTIFACT_SHELF_NO_DELETE・ARTIFACT_SHELF_LANG の名でも渡す。
 * 名簿に起こしの id（castlist を設定した時に roster assign・roster audit start が書く）があれば、起こしの印（LAUNCH_ENV）を渡す:
 * 起こしの id・起こした者・頼んだ model と effort（claude の --model・--effort と同じ値）・起こしたばかりの印。受け継いだ印（TPM 担当の ROSTER_*）は渡さない。
 * 自動の圧縮の窓（CLAUDE_CODE_AUTO_COMPACT_WINDOW）は、名簿の compactWindow があればその値を渡す。無ければ、受け継いだ値も渡さない
 * （undefined の名は、spawn が子に渡さない。roster#431）。castlist の印 tpm.compact-window は、roster が渡した値だけになる。
 */
export function roleEnv(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const launch: Partial<Record<EnvName, string | undefined>> = record.launch === undefined
    ? Object.fromEntries(LAUNCH_ENV.map(name => [name, undefined]))
    : { LAUNCH: record.launch, LAUNCHED_BY: record.launchedBy, LAUNCH_MODEL: record.model, LAUNCH_EFFORT: record.effort, LAUNCH_FRESH: '1' };
  return {
    ...withEnv(env, { ...launch, PROJECT: project, STATE: state, KEY: record.key, ROLE: record.role }),
    PAGETRAY_NO_DELETE: '1',
    PAGETRAY_LANG: ASK_LANGUAGE,
    ARTIFACT_SHELF_NO_DELETE: '1',
    ARTIFACT_SHELF_LANG: ASK_LANGUAGE,
    PATH: `${join(root, 'cli', 'bin')}:${env.PATH ?? ''}`,
    // 自動の圧縮の窓は、起こした側（TPM 担当の terminal）の物を受け継がず、名簿の値（roster assign などが resolveSettings で決めた物）だけを渡す（t-ytmq）。
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: record.compactWindow,
  };
}

/** 担当に渡す MCP（--mcp-config の file と、止める道具と守る file の deny）。missing は、許したが宣言に無い名（渡していない）。 */
export interface SeatMcp {
  file?: string
  deny: string[]
  missing?: string[]
}

/**
 * 起こすたびに、合わせた設定の mcp 欄から組む（宣言は名簿に持たせない。設定を直せば、前に振った担当も次に起こす時から効く）。
 * optIn の server は、名簿に許した名（roster assign --mcp）がある担当にだけ渡す。宣言があれば、状態の folder に Claude Code の MCP の設定を書く。
 */
export function seatMcp(config: Pick<RolesConfig, 'mcp'>, state: Pick<State, 'dir' | 'write'>, key: string, allowed: string[] = []): SeatMcp {
  const { servers, missing } = seatServers(config.mcp, allowed);
  const file = writeMcpConfig(state, key, servers);
  return { ...(file === undefined ? {} : { file }), deny: mcpDenies(servers, config.mcp), ...(missing.length === 0 ? {} : { missing }) };
}

/** claude を起こし、終わるまで待って終了コードを返す。 */
export function runRole(record: RoleRecord, project: string, state: string, root: string, env: NodeJS.ProcessEnv = process.env, mcp: SeatMcp = { deny: [] }): number {
  const r = spawnSync('claude', claudeArgs(record, root, mcp), { cwd: record.cwd, env: roleEnv(record, project, state, root, env), stdio: 'inherit' });
  if (r.error) throw r.error;
  return r.status ?? 1;
}
