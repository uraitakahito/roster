// Codex CLI でメンバーを起こす時の決め（AI-82）: どの CLI で起こすか、起こす前の置き場（$CODEX_HOME）の確かめ、codex を呼ぶ引数。
// 起こす口（roster run-role）は、名簿の行の cli が codex のメンバーを codex で起こす。Codex で起こせるのは、手順書の読み替え（CODEX_SKILL_SWAPS）を
// 持つ役割だけ（今は Staff Engineer メンバー）。ほかの役割は、メンバーを起こす命令が起こさずに止まる（assertCliReady）。
import { spawnSync, type SpawnSyncOptions, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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

/** 名簿の行に書く Codex の欄（cli と、設定に在る時の model・effort）。 */
export const codexChoice = (config: CliChoice | undefined): CliChoice => ({
  cli: 'codex',
  ...(config?.codexModel === undefined ? {} : { codexModel: config.codexModel }),
  ...(config?.codexEffort === undefined ? {} : { codexEffort: config.codexEffort }),
});

/**
 * Codex で起こす前の確かめ。Claude Code なら何もしない。
 * 置き場の環境変数 CODEX_HOME が無い・その下に login の印が無い時は、HUMAN の手を 1 行で出して止まる
 * （Codex は CODEX_HOME が無いと ~/.codex を読む。そこは別の login・鍵の置き場でありうるので、黙って落ちない）。
 * 手順書の読み替えを持たない役割（今は Staff Engineer メンバーのほか）は、置き場を見る前に止まる。
 */
export function assertCliReady(cli: Cli, role: RoleName, env: NodeJS.ProcessEnv): void {
  if (cli === 'claude') return;
  if (CODEX_SKILL_SWAPS[role] === undefined) {
    throw new TpmError(`${role} を Codex で起こす設定ですが、このバージョンの roster が Codex で起こせるのは Staff Engineer メンバーだけです。メンバーは起こしていません。設定の ${role}.cli を消してください`);
  }
  const home = env.CODEX_HOME;
  if (home === undefined || home === '') {
    throw new TpmError(`${role} を Codex で起こす設定ですが、この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~/.codex は使いません）。HUMAN の手: shell の設定で CODEX_HOME を export し、この命令を打つ session（TPM メンバーか課題のメンバー）を起こし直してください`);
  }
  if (!existsSync(join(home, AUTH_FILE))) {
    throw new TpmError(`${role} を Codex で起こす設定ですが、Codex の置き場（${home}）に login の印（${AUTH_FILE}）がありません。メンバーは起こしていません。HUMAN の手: Claude Code の外の terminal で codex login を打ってください`);
  }
}

/**
 * 役割の手順書（Claude Code の skill の SKILL.md）を Codex CLI の手順書に読み替える表（[前の字, 後の字] の並び）。手順書は 2 つ持たず、起こすたびに同じ file から作る。
 * 表を持つ役割だけが、Codex で起こせる。`${CLAUDE_SKILL_DIR}` は、どの役割でも、元の skill の folder の本当の path に替える（codexSkill）。
 * 前の字が手順書に無ければ、codexSkill が止まる（手順書を直した人が、この表も直す。読み替えの後に Claude Code だけの言葉が残らないことは、試験が本物の手順書で見る）。
 */
export const CODEX_SKILL_SWAPS: Partial<Record<RoleName, [string, string][]>> = {
  'staff-engineer': [
    ['が起こした Claude Code が、最初の入力 `/staff-engineer` で使う。', 'が起こした Codex CLI が、最初の入力 `$staff-engineer` で使う。'],
    // Claude Code だけの欄（Codex CLI は読まない）。
    ['disable-model-invocation: true\n', ''],
    ['Staff Engineer メンバーの Claude Code', 'Staff Engineer メンバーの Codex CLI'],
    ['（file は Read tool と `cat`・`rg` でも読める）', '（file は `cat`・`rg` でも読める）'],
    ['通った後なら Read tool でも読める', '通った後なら `cat`・`rg` でも読める'],
    // Codex CLI には、裏で動かして終わりに起こされる道具が無い。
    ['長い物は Bash の `run_in_background` で）', '長い物も表で打ち、終わるまで待つ）'],
    // Codex CLI の囲い（workspace-write）の中では、container を起こせない（0.179.0 の同じ囲いで `container ls` が止まる）。試しは無しと決めて、ページに書かせる。
    [
      '手元の Bash では流さない（段 1b からは guard が止める）。',
      '手元の shell では流さない（段 1b からは guard が止める）。**Codex CLI の囲いの中では container を起こせないので、`roster review run`・`roster review serve` は動かない。試しはせず（打って確かめ直さない）、レビューのページの「試したこと」に「無し（Codex CLI では試せない）」、「見ていない所」に「動かして確かめていない」と書く。動かさないと判じられない物は、判定を「Not assessed」にする**。',
    ],
    // 差分のバグ探しは、Claude Code の /code-review・/security-review でなく、自分で差分を読む（ほかの agent は起こせない）。
    [
      '差分のバグ探しは、Claude Code の `/code-review` を、自分の場所（メンバーが起きた folder）のまま使う（subagent も同じ folder で起き、PR の head を手元に持つ）（要れば `/security-review` も）。その指摘は、自分で差分を開いて確かめてから載せる。`/code-review` が見ない所（依頼書・計画との合い、repo の決まり、試験が求めを確かめているか、文書とコードの食い違い）は自分で見る。',
      '差分のバグ探しは、PR の clone の `roster review git -- diff origin/main...HEAD` の差分を、自分で読んでする（バグと、安全の穴の両方を探す。周りのコードも開いて確かめてから載せる）。依頼書・計画との合い、repo の決まり、試験が求めを確かめているか、文書とコードの食い違いも見る。',
    ],
  ],
};

/** 手順書の本文を、Codex CLI の物に読み替える。skillDir は、元の skill の folder（`${CLAUDE_SKILL_DIR}` の替わり）。 */
export function codexSkill(role: RoleName, text: string, skillDir: string): string {
  const swaps: [string, string][] = [...(CODEX_SKILL_SWAPS[role] ?? []), ['${CLAUDE_SKILL_DIR}', skillDir]];
  return swaps.reduce((body, [from, to]) => {
    if (!body.includes(from)) throw new TpmError(`${role} の手順書（SKILL.md）に、Codex CLI へ読み替える字が見つかりません: 「${from}」。手順書を直したら、読み替えの表（cli/src/codex.ts の CODEX_SKILL_SWAPS）も直してください。メンバーは起こしていません`);
    return body.replaceAll(from, to);
  }, text);
}

/**
 * Codex CLI のメンバーの自分の場所に置く指示の file（AGENTS.md）。Codex CLI が、会話の始まりに読む。
 * 中身は、返す言葉と、共通の決まり（protocol.md。Claude Code の言葉で書いてある）を読む時の読み替えの表だけ。
 */
export const CODEX_AGENTS = `# roster のメンバー（Codex CLI）

- 返答と報告は日本語で書く。
- 共通の決まり（protocol.md）は、Claude Code の言葉で書いてある。Codex CLI では、下の表のとおりに読み替える。

| 書いてある言葉 | Codex CLI では |
|---|---|
| メンバーを動かす Claude Code | Codex CLI |
| Read tool で読む・Read で読み直す | shell の \`cat\`・\`rg\` で読む |
| Bash・Monitor（shell の命令を動かす道具） | shell の道具 |
| Bash の \`run_in_background\` で打つ・裏で起こして手を止める | 表で打ち、終わるまで待つ（裏で動かして、終わりに起こされる道具は無い） |
| \`/clear\`・\`/model\`・\`/effort\` | 打たない |
| subagent・Skill tool で呼ぶ skill | 使わない（ほかの agent は起こせない） |
`;

/** roster が動きを確かめた Codex CLI のバージョン。これより新しいバージョンでは、起こす時に 1 行の警告を出す（止めない）。 */
export const CODEX_TESTED = '0.179.0';

/**
 * roster の呼ぶ codex で、いつも切る機能（--disable）。
 * daemon_auto_start は、切らないと codex が利用者の常駐（app-server）を勝手に起こす（台帳 #1697）。
 * unified_exec_tty は、守りのために切る: write_stdin（動いている命令に字を流す道具）は PreToolUse の hook を通らないので、
 * tty を切って、命令の入力を閉じたままにする（0.179.0 では write_stdin が「stdin is closed」で断られる。
 * 切らないと、対話の shell を起こして guard の見ない字を流せる）。unified_exec の旗は 0.179.0 では道具を外さない
 * （exec_command と write_stdin は残る。hook には Bash の名で来る）が、外せるバージョンに備えて書いておく。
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
 * 付けるのは runCodex だけ（roster が codex を呼ぶ所は、全て runCodex を通る。旗の付け忘れた呼びを書けない形にする。試験が src を見る）。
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
  /** 置き場の設定に在る MCP の server の名。全て外す（メンバーには渡さない）。 */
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
  // eslint-disable-next-line no-restricted-syntax -- Codex のメンバーに渡す環境を作る（読むのではない）
  return { ...Object.fromEntries(kept), [envName('KEY')]: key };
}

/**
 * メンバーの codex の引数（画面で起こす）。claudeArgs に当たる。
 * - --no-daemon: 利用者の常駐につながず、この process の中で動かす。
 * - --dangerously-bypass-hook-trust と projects の上書き: 自分の場所を、信頼の画面を出さずに信頼した folder として起こす
 *   （信頼していない folder では、場所の .codex/hooks.json も AGENTS.md も読まれない）。
 * - MCP: 置き場の設定の server を、名ごとに enabled=false で外す（`mcp_servers={}` の上書きは効かない。0.179.0 で確かめた）。
 * - agents.enabled=false・web_search="disabled": ほかの agent を起こす道具と web の検索を切る。
 *   agents.enabled=false は、起こすたびに「-c/--config is deprecated for agents.enabled. Save defaults in config.toml.」の警告が 1 行出るが、外さない:
 *   `--disable multi_agent`（CODEX_OFF）だけでは spawn_agent などの道具が残る。替わりの旗 `--no-subagents` は `codex exec` だけの物で、画面で起こす codex は受けない。
 *   警告の勧める置き場の設定（config.toml）は利用者の物なので、roster は書かない（どれも 0.179.0 の `codex debug prompt-input` と画面の起こしで確かめた）。
 * - shell_environment_policy: 名に KEY・SECRET・TOKEN を含む変数を、メンバーの shell に渡さない（ignore_default_excludes=false。0.179.0 の既定は渡す）。
 *   レビューで読む字は外から来て、囲いは通信を許すので、利用者の環境の鍵をメンバーの命令に見せない。名が絞りに当たる roster の変数
 *   （$ROSTER_KEY・$ROSTER_FOUR_KEYS_URL。siftedBack）だけは set で渡し直す（$ROSTER_KEY が落ちると、メンバーの roster の命令が自分を知れない。Codex は、絞りの後に set を入れる）。
 * - notify=[]: 置き場の設定の notify（回の終わりに呼ぶ外の命令。利用者の app が書き足すことがある）を、roster の起こすメンバーでは呼ばせない。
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
    'notify=[]',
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

/** バージョンの字（`codex-cli 0.179.0` など）から、数の 3 つ組を読む。読めなければ undefined。 */
function versionOf(text: string): [number, number, number] | undefined {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return m === null ? undefined : [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** codex のバージョンが、確かめたバージョンより新しければ、警告の 1 行。同じか古い・読めない時は undefined。 */
export function versionWarning(shown: string): string | undefined {
  const [seen, tested] = [versionOf(shown), versionOf(CODEX_TESTED)];
  if (seen === undefined || tested === undefined) return undefined;
  // 最初に違う桁で大小を決める。
  const at = seen.findIndex((n, i) => n !== tested[i]);
  return at >= 0 && seen[at]! > tested[at]! ? `roster: 警告: Codex CLI のバージョン（${seen.join('.')}）が、roster が動きを確かめたバージョン（${CODEX_TESTED}）より新しい。hook・囲い・旗の動きが変わっていたら、メンバーが正しく動かないことがある` : undefined;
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
 * 起こすたびに書き直す（前のバージョンの物・書き替えられた物を残さない）。Codex の囲いは、場所の .codex を読むだけにするので、起きたメンバーの命令からは書き替えられない（0.179.0 で確かめた）。
 * 返すのは、場所の本当の path（link を解いた字）。信頼の上書きと起こす cwd も、この字に揃える（Codex は本当の path で信頼を引くので、link の字で信頼すると、hook の束が読まれない）。
 */
export function writeCodexHooks(cwd: string, tpmBin: string): string {
  const place = realpathSync(cwd);
  const file = join(place, '.codex', 'hooks.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${codexHooks(tpmBin)}\n`);
  return place;
}

/** 役割の skill の名（最初の入力 `/staff-engineer` の `/` の後ろ）。 */
const skillName = (role: RoleName): string => ROLES[role].prompt.slice(1).split(' ')[0] ?? role;

/** Codex CLI のメンバーの手順書の path（自分の場所の `.agents/skills/<名>/SKILL.md`。Codex CLI は、起きた folder の .agents/skills を探す）。 */
export const codexSkillPath = (place: string, role: RoleName): string => join(place, '.agents', 'skills', skillName(role), 'SKILL.md');

/**
 * 役割の手順書と指示の file を、自分の場所に書く（writeCodexHooks の隣で、起こすたびに書き直す）。
 * 手順書は、skill セットの folder（名簿の addDirs。core が先）の `.claude/skills/<名>/SKILL.md` を読み替えて、`.agents/skills/<名>/SKILL.md` に置く。
 * Codex の囲いは、場所の .agents を読むだけにする作り（source で読んだ。実機では確かめていない）なので、起きたメンバーの命令からは手順書を書き替えられないはず。場所に人の書いた AGENTS.md が在れば、上書きせずに止まる。place は、場所の本当の path（writeCodexHooks の返り）。
 */
export function writeCodexSkill(place: string, role: RoleName, skillSets: string[]): void {
  const sources = skillSets.map(dir => join(dir, '.claude', 'skills', skillName(role)));
  const source = sources.find(dir => existsSync(join(dir, 'SKILL.md')));
  if (source === undefined) throw new TpmError(`${role} の手順書（SKILL.md）が見つかりません（探した所: ${sources.join('・')}）。メンバーは起こしていません`);
  // 人の書いた指示の file を上書きしない（--cwd で project の folder を名指した時など）。roster が書いた物は、頭の行で見分けて書き直す。
  const agents = join(place, 'AGENTS.md');
  if (existsSync(agents) && !readFileSync(agents, 'utf8').startsWith(CODEX_AGENTS.split('\n', 1)[0] ?? '')) throw new TpmError(`${place} に、roster が書いた物でない AGENTS.md が在ります（上書きしません）。メンバーは起こしていません。Codex で起こすメンバーの場所には、AGENTS.md の無い folder を使ってください`);
  const file = codexSkillPath(place, role);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, codexSkill(role, readFileSync(join(source, 'SKILL.md'), 'utf8'), realpathSync(source)));
  writeFileSync(agents, CODEX_AGENTS);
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
