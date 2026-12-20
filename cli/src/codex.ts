// Codex CLI でメンバーを起こす時の決め（AI-82）: どの CLI で起こすか、起こす前の置き場（$CODEX_HOME）の確かめ、codex を呼ぶ引数。
// 起こす口（roster run-role）は、名簿の行の cli が codex のメンバーを codex で起こす。メンバーを起こす命令（roster ask review など）は、
// 手順書が揃うまで、Codex を選んでも起こさずに止まる（assertCliReady）。
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { codexHooks } from './guard.ts';
import { ENV_NAMES, envName } from './env.ts';
import { ROLES, type Cli, type CliChoice, type RoleName } from './protocol.ts';
import type { RoleRecord } from './roster.ts';
import type { State } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** login の印の file（$CODEX_HOME の下。在るかだけを見る。中は読まない）。 */
const AUTH_FILE = 'auth.json';

/** メンバーを起こす CLI を決める: 名指し（課題ごと。roster review cli）→ 設定の cli → Claude Code。 */
export const cliFor = (config: CliChoice | undefined, named?: Cli): Cli => named ?? config?.cli ?? 'claude';

/**
 * Codex で起こす前の確かめ。Claude Code なら何もしない。
 * 置き場の環境変数 CODEX_HOME が無い・その下に login の印が無い時は、Product Manager の手を 1 行で出して止まる
 * （Codex は CODEX_HOME が無いと ~/.codex を読む。そこは別の login・鍵の置き場でありうるので、黙って落ちない）。
 * 置き場が揃っていても、この版では止まる（起こす口（roster run-role）と待つ所は在るが、手順書がまだ無い）。
 */
export function assertCliReady(cli: Cli, role: RoleName, env: NodeJS.ProcessEnv): void {
  if (cli === 'claude') return;
  const home = env.CODEX_HOME;
  if (home === undefined || home === '') {
    throw new TpmError(`${role} を Codex で起こす設定ですが、この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~/.codex は使いません）。Product Manager の手: shell の設定で CODEX_HOME を export し、この命令を打つ session（TPM メンバーか課題のメンバー）を起こし直してください`);
  }
  if (!existsSync(join(home, AUTH_FILE))) {
    throw new TpmError(`${role} を Codex で起こす設定ですが、Codex の置き場（${home}）に login の印（${AUTH_FILE}）がありません。メンバーは起こしていません。Product Manager の手: Claude Code の外の terminal で codex login を打ってください`);
  }
  throw new TpmError(`${role} を Codex で起こす設定ですが、この版の roster は、まだ Codex でメンバーを起こせません。メンバーは起こしていません。設定の ${role}.cli を消してください（課題を名指してあれば、roster review cli <課題の Key> claude で戻す）`);
}

/** roster が動きを確かめた Codex CLI の版。これより新しい版では、起こす時に 1 行の警告を出す（止めない）。 */
export const CODEX_TESTED = '0.179.0';

/**
 * roster の呼ぶ codex で、いつも切る機能（--disable）。
 * daemon_auto_start は、切らないと codex が利用者の常駐（app-server）を勝手に起こす（台帳 #1697）。
 * unified_exec_tty は、守りのために切る: write_stdin（動いている命令に字を流す道具）は PreToolUse の hook を通らないので、
 * tty を切って、命令の入力を閉じたままにする（0.179.0 では write_stdin が「stdin is closed」で断られる。
 * 切らないと、対話の shell を起こして guard の見ない字を流せる）。unified_exec の旗は 0.179.0 では道具を外さない
 * （exec_command と write_stdin は残る。hook には Bash の名で来る）が、外せる版に備えて書いておく。
 * ほかは、メンバーに使わせない道具: 画面・ブラウザ・app・plugin・ほかの agent・待つ道具・絵・目標を切る。
 */
export const CODEX_OFF = [
  'daemon_auto_start',
  'unified_exec',
  'unified_exec_tty',
  'computer_use',
  'browser_use',
  'browser_use_external',
  'browser_use_full_cdp_access',
  'in_app_browser',
  'apps',
  'plugins',
  'multi_agent',
  'sleep_tool',
  'image_generation',
  'goals',
] as const;

/**
 * codex の引数。頭に、いつも切る機能の旗（CODEX_OFF）を付ける。
 * 付けるのは runCodex だけ（roster が codex を呼ぶ所は、みな runCodex を通る。旗の付け忘れた呼びを書けない形にする。試験が src を見る）。
 */
export const codexCall = (rest: string[]): string[] => [...CODEX_OFF.flatMap(name => ['--disable', name]), ...rest];

/** codex を呼ぶ、ただ 1 つの所。引数は codexCall を通る。 */
export function runCodex(rest: string[], options: SpawnSyncOptions = {}): SpawnSyncReturns<string | Buffer> {
  return spawnSync('codex', codexCall(rest), options);
}

/** TOML の字（-c の値に書く path・名）。JSON の字の書き方は、TOML の基本の字としても読める。 */
const toml = (text: string): string => JSON.stringify(text);

/** メンバーを起こす時に codex へ渡す物。 */
export interface CodexLaunch {
  /** 囲いの中から書ける folder（自分の場所のほか）。roster の命令が書く所: 状態の folder・台帳・ページの控え。 */
  writable: string[]
  /** 置き場の設定に在る MCP の server の名。みな外す（メンバーには渡さない）。 */
  mcp: string[]
  /** メンバーに渡す環境変数（run-role.ts の codexEnv）。名が絞りに当たる roster の変数を、ここから渡し直す。 */
  env: NodeJS.ProcessEnv
}

/** Codex CLI の既定の絞りに当たる名（名に KEY・SECRET・TOKEN を含む。大文字・小文字は見ない）。 */
const SIFTED = /KEY|SECRET|TOKEN/i;

/**
 * 絞りの後に渡し直す roster の変数（shell_environment_policy.set の中身）: 名が絞りに当たる物（ROSTER_KEY・ROSTER_FOUR_KEYS_URL）で、値の在る物。
 * 渡すのは roster の変数（ENV_NAMES）だけ。利用者の環境のほかの変数は、絞りのまま落とす。
 */
export function siftedBack(key: string, env: NodeJS.ProcessEnv): Record<string, string> {
  const kept = ENV_NAMES.map(envName).filter(name => SIFTED.test(name)).flatMap(name => (env[name] ? [[name, env[name]] as const] : []));
  return { ...Object.fromEntries(kept), [envName('KEY')]: key };
}

/**
 * メンバーの codex の引数（画面で起こす）。claudeArgs に当たる。
 * - --no-daemon: 利用者の常駐につながず、この process の中で動かす。
 * - --dangerously-bypass-hook-trust と projects の上書き: 自分の場所を、信頼の画面を出さずに信頼した folder として起こす
 *   （信頼していない folder では、場所の .codex/hooks.json も AGENTS.md も読まれない）。
 * - MCP: 置き場の設定の server を、名ごとに enabled=false で外す（`mcp_servers={}` の上書きは効かない。0.179.0 で確かめた）。
 * - agents.enabled=false・web_search="disabled": ほかの agent を起こす道具と web の検索を切る。
 * - shell_environment_policy: 名に KEY・SECRET・TOKEN を含む変数を、メンバーの shell に渡さない（ignore_default_excludes=false。0.179.0 の既定は渡す）。
 *   レビューで読む字は外から来て、囲いは通信を許すので、利用者の環境の鍵をメンバーの命令に見せない。名が絞りに当たる roster の変数
 *   （$ROSTER_KEY・$ROSTER_FOUR_KEYS_URL。siftedBack）だけは set で渡し直す（$ROSTER_KEY が落ちると、メンバーの roster の命令が自分を知れない。Codex は、絞りの後に set を入れる）。
 * - 囲い: workspace-write（書けるのは自分の場所と writable）。通信は許す（roster の命令が、メッセージキュー・置き場・GitHub と話す）。承認は聞かない（止めるのは guard の hook と囲い）。
 * - model と effort: 名簿の codexModel・codexEffort が在る時だけ渡す（無ければ置き場の設定の既定）。名簿の model・effort は Claude Code の物なので渡さない。
 * - 最初の入力: 役割の skill を、Codex の呼び方（`$` に skill の名を続ける）で。
 */
export function codexArgs(record: RoleRecord, launch: CodexLaunch): string[] {
  for (const name of launch.mcp) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new TpmError(`Codex の置き場の設定に、起こす時に外せない名の MCP の server があります: ${name}（名は英数字・_・- だけにしてください）。メンバーは起こしていません`);
  }
  return [
    '--no-daemon',
    '--dangerously-bypass-hook-trust',
    '-c',
    `projects={${toml(record.cwd)}={trust_level="trusted"}}`,
    ...launch.mcp.flatMap(name => ['-c', `mcp_servers.${name}.enabled=false`]),
    '-c',
    'agents.enabled=false',
    '-c',
    'web_search="disabled"',
    '-c',
    'shell_environment_policy.ignore_default_excludes=false',
    '-c',
    `shell_environment_policy.set={${Object.entries(siftedBack(record.key, launch.env)).map(([name, value]) => `${name}=${toml(value)}`).join(',')}}`,
    ...(record.codexModel === undefined ? [] : ['-m', record.codexModel]),
    ...(record.codexEffort === undefined ? [] : ['-c', `model_reasoning_effort=${toml(record.codexEffort)}`]),
    '--sandbox',
    'workspace-write',
    '--ask-for-approval',
    'never',
    '-c',
    'sandbox_workspace_write.network_access=true',
    '-c',
    `sandbox_workspace_write.writable_roots=[${launch.writable.map(toml).join(',')}]`,
    ROLES[record.role].prompt.replace(/^\//, '$'),
  ];
}

/** 版の字（`codex-cli 0.179.0` など）から、数の 3 つ組を読む。読めなければ undefined。 */
function versionOf(text: string): [number, number, number] | undefined {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return m === null ? undefined : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** codex の版が、確かめた版より新しければ、警告の 1 行。同じか古い・読めない時は undefined。 */
export function versionWarning(shown: string): string | undefined {
  const [seen, tested] = [versionOf(shown), versionOf(CODEX_TESTED)];
  if (seen === undefined || tested === undefined) return undefined;
  // 最初に違う桁で大小を決める。
  const at = seen.findIndex((n, i) => n !== tested[i]);
  return at >= 0 && seen[at]! > tested[at]! ? `roster: 警告: Codex CLI の版（${seen.join('.')}）が、roster が動きを確かめた版（${CODEX_TESTED}）より新しい。hook・囲い・旗の動きが変わっていたら、メンバーが正しく動かないことがある` : undefined;
}

/** 置き場の設定に在る MCP の server の名（`codex mcp list --json`）。読めなければ、起こさずに止まる（外せない server を持ったまま起こさない）。 */
export function codexMcpNames(env: NodeJS.ProcessEnv): string[] {
  const r = runCodex(['mcp', 'list', '--json'], { env, encoding: 'utf8' });
  try {
    if (r.status !== 0) throw new Error(String(r.stderr).trim() || `終了コード ${r.status}`);
    return (JSON.parse(String(r.stdout)) as { name: string }[]).map(server => server.name);
  }
  catch (e) {
    throw new TpmError(`Codex の置き場の MCP の一覧（codex mcp list --json）を読めません: ${(e as Error).message}。メンバーは起こしていません`);
  }
}

/**
 * メンバーの hook の束を、自分の場所の .codex/hooks.json に書く（claude の --settings に当たる。Codex は、信頼した folder の .codex/hooks.json を読む）。
 * 起こすたびに書き直す（前の版の物・書き替えられた物を残さない）。Codex の囲いは、場所の .codex を読むだけにするので、起きたメンバーの命令からは書き替えられない（0.179.0 で確かめた）。
 * 返すのは、場所の本当の path（link を解いた字）。信頼の上書きと起こす cwd も、この字に揃える（Codex は本当の path で信頼を引くので、link の字で信頼すると、hook の束が読まれない）。
 */
export function writeCodexHooks(cwd: string, tpmBin: string): string {
  const place = realpathSync(cwd);
  const file = join(place, '.codex', 'hooks.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${codexHooks(tpmBin)}\n`);
  return place;
}

/** hook が動いた印の file（状態の folder の下。会話の id ごと）。 */
const hookMark = (sid: string): string => `codex-hooks/${sid.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`;

/** guard の hook（`roster guard --cli codex`）が、この会話で動いた印を書く。もう在れば書かない。 */
export function markCodexHook(state: Pick<State, 'read' | 'write'>, sid: string, at: string): void {
  if (state.read(hookMark(sid)) === undefined) state.write(hookMark(sid), { at });
}

/**
 * Codex CLI の会話で、guard の hook が動いた印が在るか。印は、shell の命令の前に hook が書くので、命令（roster hello）が動く時にはもう在る。
 * 無ければ、hook の束を読まずに起きた Codex（信頼の上書きが効いていない・hook を切って起こした・roster が起こしていない）で、guard が命令を見ていない。
 */
export const codexHookSeen = (state: Pick<State, 'read'>, sid: string): boolean => state.read(hookMark(sid)) !== undefined;
