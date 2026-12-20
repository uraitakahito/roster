// メンバーを動かしている AI の CLI（Claude Code・Codex CLI）の会話を、環境変数から読む所。
// 会話の id と「AI の CLI の中か」は、CLI ごとに変数の名が違う。じかに読まず、ここを通す（AI-82）。
import { CLIS, type Cli } from './protocol.ts';

/** AI の CLI の、文に書く名。 */
export const CLI_NAMES: Record<Cli, string> = { claude: 'Claude Code', codex: 'Codex CLI' };

/** CLI が、自分の中で動く shell の命令に渡す、会話の id の環境変数（Codex CLI の hook の命令には渡らない。hook は入力の session_id で知る）。 */
export const SESSION_ENV: Record<Cli, string> = { claude: 'CLAUDE_CODE_SESSION_ID', codex: 'CODEX_THREAD_ID' };

/** AI の CLI の会話 1 つ（どの CLI の物か・会話の id）。 */
export interface CliSession {
  cli: Cli
  id: string
}

/**
 * この命令を打った会話（環境変数から）。AI の CLI の外で打った時は undefined。
 * 変数が 2 つとも在る時（CLI の中から別の CLI を起こした）は、CLIS の順（Claude Code が先）で決める。roster が起こすメンバーは、起こした側の変数を継がない（居場所の口が抜く）ので、1 つだけを持つ。
 */
export function currentSession(env: NodeJS.ProcessEnv): CliSession | undefined {
  for (const cli of CLIS) {
    const id = env[SESSION_ENV[cli]];
    if (id !== undefined && id !== '') return { cli, id };
  }
  return undefined;
}

/** castlist の付随する id の種類（`claude.session`・`codex.session`）。 */
export const sessionType = (cli: Cli): string => `${cli}.session`;

/** castlist が知る会話の id の種類の一覧。 */
export const SESSION_TYPES: readonly string[] = CLIS.map(sessionType);

/** 会話を指す、castlist の鍵の付随する id（`claude.session:<会話の id>`・`codex.session:<会話の id>`。session の登録の鍵）。 */
export const sessionRef = (session: CliSession): string => `${sessionType(session.cli)}:${session.id}`;

/** この命令を打った会話を指す付随する id（AI の CLI の外で打った時は undefined）。 */
export function currentSessionRef(env: NodeJS.ProcessEnv): string | undefined {
  const session = currentSession(env);
  return session === undefined ? undefined : sessionRef(session);
}

/**
 * AI の CLI の中で打たれたか（どの CLI か。外なら undefined）。Claude Code は CLAUDECODE、Codex CLI は CODEX_THREAD_ID（Codex CLI に CLAUDECODE に当たる変数は無い）で見る。
 * AI の中から打たせない命令（roster setup）と、入れ子に起こさない守り（roster start）が使う。
 */
export function insideCli(env: NodeJS.ProcessEnv): Cli | undefined {
  if ((env.CLAUDECODE ?? '') !== '') return 'claude';
  return (env[SESSION_ENV.codex] ?? '') !== '' ? 'codex' : undefined;
}
