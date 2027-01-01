// 外へ出す字の当て（AI-119 の段 8。t-24xf）: shell の命令でない道具（MCP の道具・cloud の session へ字を送る道具）の入力を、ローカルの課題に照らす。
// 的（どの repo へ書くか）を字で読めないので、gist と同じ「的の分からない送り」として、出してよい owner の一覧に依らず、いつも当てる。
// 通すのは、GitHub に届かないと確かめた道具（PASS_TOOLS。道具の名で並べる。server まるごとでは通さない）と、設定の mcp 欄で宣言した server
// （127.0.0.1・localhost だけ。mcp.ts の MCP_URL）の道具。HUMAN の決め（t-24xf の confirm-1 の項目 2「B. 確かめた道具は名で通す」）。
// local-issues が応えない時は、当てる道具を止める（今の outboundGuard と同じ。HUMAN の添え「JiraやGitHubの機能は利用できなくなって問題ないです」）。
import { closeSync, openSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import type { Context } from './context.ts';
import { subagentTranscript } from './fork-agent-guard.ts';
import { OUTBOUND_TOOLS, type Verdict } from './guard.ts';
import { judgeTarget, unknownReason } from './outbound.ts';

/** claude.ai の connector の Atlassian Rovo の道具の名の頭。 */
const ROVO = 'mcp__claude_ai_Atlassian_Rovo__';
/** claude.ai の connector の Claude Docs の道具の名の頭。 */
const DOCS = 'mcp__claude_ai_Claude_Docs__';
/** 組み込みの claude-artifacts の道具の名の頭。 */
const ARTIFACTS = 'mcp__claude-artifacts__';

/**
 * 通す道具（GitHub に届かないと確かめた物。2026-12-27 に t-24xf の SE の session の道具の一覧で読んだ名）。ここに無い道具は、後で足された物も当てる。
 * - Atlassian Rovo: 私の Jira・Confluence を名で読み書きする道具と、読むだけの道具（検索・graph・人）。書く先が Atlassian の site に決まる。
 *   入れない: executeWrite・executeDestructive（discover で見つけた操作を名で呼ぶ。Rovo は GitHub などの外の道具もつなぐ）・addGraphContext・showConfluenceEditor（書く先を確かめていない）。
 * - Claude Docs・claude-artifacts: 書く先が claude.ai の自分の置き場（共有は人が画面で決める）。GitHub へ書く道具が無い。
 * - easel: 手元の画面に図を出すだけ。
 * 入れない（当てる）: Gmail（GitHub の通知のメールへの返信で issue・PR にコメントを付けられる）・Google Calendar・Google Drive・claude-in-chrome（HUMAN の login した Chrome を操る）・
 * 一覧に無い server の道具。
 */
export const PASS_TOOLS: ReadonlySet<string> = new Set([
  ...[
    'atlassianUserInfo',
    'getAccessibleAtlassianResources',
    'atlassianHome',
    'discover',
    'executeRead',
    'search',
    'getJiraIssue',
    'searchJiraIssuesUsingJql',
    'listJiraIssueComments',
    'createJiraIssue',
    'editJiraIssue',
    'addOrEditJiraIssueComment',
    'transitionJiraIssue',
    'getConfluenceContent',
    'searchConfluence',
    'createConfluenceContent',
    'updateConfluenceContent',
    'getGraphContext',
    'getGraphObject',
    'getPeopleInfo',
    'getWorkActivity',
    'getWorkPortfolio',
    'getCollaborators',
    'getLoomObjectsContent',
  ].map(t => `${ROVO}${t}`),
  ...['batch', 'create', 'delete', 'export', 'guide', 'query', 'read', 'update'].map(t => `${DOCS}${t}`),
  ...[
    'copy_asset',
    'copy_file',
    'create_from_type',
    'db_get',
    'db_list',
    'db_profiles',
    'db_query',
    'db_rules_get',
    'db_str_replace',
    'db_usage',
    'db_whoami',
    'db_write',
    'db_write_files',
    'declare_capabilities',
    'delete_artifact',
    'delete_asset',
    'describe_capabilities',
    'describe_type',
    'edit_version',
    'get_artifact',
    'guide',
    'list_artifacts',
    'list_assets',
    'list_files',
    'list_types',
    'pin_artifact',
    'publish_files',
    'publish_version',
    'read_all_comments',
    'read_artifact',
    'read_asset',
    'read_comments',
    'read_declaration',
    'read_file',
    'read_shared_artifact',
    'reply_comment',
    'reply_shared_comment',
    'resolve_comment',
    'unpin_artifact',
    'unwatch',
    'upload_asset',
    'watch',
  ].map(t => `${ARTIFACTS}${t}`),
  'mcp__easel__chart',
]);

/** Workflow の script の、agent を cloud で起こす旗（`isolation: 'remote'`）。在れば script を当てる。 */
const REMOTE_ISOLATION = /isolation['"]?\s*:\s*['"`]remote['"`]/;

/** 入力の字の値を全て（入れ子の JSON の文字列を残らず）。 */
export function inputTexts(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(inputTexts);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(inputTexts);
  return [];
}

/**
 * Workflow の script を file で渡した時（`scriptPath`）の中身。file で渡していなければ undefined、読めなければ null（当てる側に倒す）。
 * 相対の path は、hook の入力の cwd から読む。
 */
export function workflowScript(input: Record<string, unknown>, cwd: string | undefined): string | null | undefined {
  const path = input.scriptPath;
  if (typeof path !== 'string' || path === '') return undefined;
  try {
    return readFileSync(isAbsolute(path) || cwd === undefined ? path : resolve(cwd, path), 'utf8');
  }
  catch {
    return null;
  }
}

/**
 * 当てる道具の呼び出しか（通す道具・shell の道具・file の道具なら false）。
 * mcpServers は、設定の mcp 欄で宣言した server の名（その道具は通す）。script は、Workflow の `scriptPath` の中身（workflowScript）。
 */
export function outboundTool(toolName: string, input: Record<string, unknown>, mcpServers: readonly string[], script?: string | null): boolean {
  if (toolName.startsWith('mcp__')) {
    if (PASS_TOOLS.has(toolName)) return false;
    return !mcpServers.some(s => toolName.startsWith(`mcp__${s}__`));
  }
  if (toolName === 'Agent') return input.isolation === 'remote';
  if (toolName === 'Workflow') {
    // 保存した workflow の名（name）と、前の回の続き（resumeFromRunId）は、中身を読めないので当てる側に倒す（review-7 の指摘 4）。
    if (typeof input.name === 'string' || typeof input.resumeFromRunId === 'string') return true;
    if (script === null) return true;
    return [...inputTexts(input), ...(script === undefined ? [] : [script])].some(t => REMOTE_ISOLATION.test(t));
  }
  return (OUTBOUND_TOOLS as readonly string[]).includes(toolName);
}

/** harness が付けるサブエージェントの id の形（名・`[ref]` 付きの名と分ける）。 */
const AGENT_ID = /^[a-z0-9]{8,64}$/;

/**
 * SendMessage の宛先が、この session の手元のサブエージェントと確かに分かるか（t-ga44。remote でない Agent の prompt を当てない決まりと揃える）。
 * 手元と見るのは 2 つだけ: 宛先が id で、この session の写しの folder に subagents/agent-（id）.jsonl が在る時と、
 * 自分がサブエージェント（hook の入力に agent_id が在る）で、宛先が main の時。名では見分けない（名は相手の session が自分で付ける札で、
 * 同じ名の別の session・cloud の session に解かれうる）。読めない・形の違う時は当てる側に倒す（fork-agent-guard の、読めなければ通す形とは逆）。
 */
export function localSend(input: Record<string, unknown>, stdin: string): boolean {
  const to = input.to;
  if (typeof to !== 'string') return false;
  let hook: { transcript_path?: unknown, agent_id?: unknown };
  try {
    hook = JSON.parse(stdin) as typeof hook;
  }
  catch {
    return false;
  }
  if (to === 'main') return typeof hook.agent_id === 'string' && hook.agent_id !== '';
  if (!AGENT_ID.test(to) || typeof hook.transcript_path !== 'string' || hook.transcript_path === '') return false;
  // 自分がサブエージェントなら、transcript_path は自分の写し（…/subagents/agent-（自分の id）.jsonl）で、手元の兄弟は同じ folder に在る。
  const own = typeof hook.agent_id === 'string' && basename(hook.transcript_path) === `agent-${hook.agent_id}.jsonl`;
  return readableFile(own ? join(dirname(hook.transcript_path), `agent-${to}.jsonl`) : subagentTranscript(hook.transcript_path, to));
}

/** 読める通常の file か（同じ名の folder・読めない file・link の先の無い物は、手元の写しと見ない）。 */
function readableFile(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    closeSync(openSync(path, 'r'));
    return true;
  }
  catch {
    return false;
  }
}

/** 止める訳（字が当たった）。 */
const MATCHED = (tool: string, keys: string[]): string =>
  `${tool} の入力に、ローカルの課題（local-issues）の ${keys.join('・')} が在ります。この道具は書く先を字で読めないので、出してよい owner の一覧に依らず当てます。ローカルの課題の番号・題・中身を、会社の repo へ届きうる道具へ渡さないでください（protocol.md の「ローカルの課題の字を外へ写さない」）。字を除いてから打ち直します。subagent に渡す字なら、番号と題を除くか、file に書いて path で渡します（remote でない Agent の prompt は当てません）。`;

/**
 * 道具の入力の分（infra.ts の guard が、judgeMcp より前に呼ぶ）。当てない道具なら undefined（後ろの決まりへ進む）。
 * 当てる道具は、字が当たれば止め、local-issues が応えなければ止め、ほかは通す。
 */
export async function outboundToolGuard(ctx: Pick<Context, 'env' | 'clients'>, stdin: string, mcpServers: readonly string[]): Promise<Verdict | undefined> {
  const { tool_name: tool, tool_input: raw, cwd } = JSON.parse(stdin) as { tool_name?: unknown, tool_input?: unknown, cwd?: unknown };
  if (typeof tool !== 'string') return undefined;
  const input = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const script = tool === 'Workflow' ? workflowScript(input, typeof cwd === 'string' ? cwd : undefined) : undefined;
  if (!outboundTool(tool, input, mcpServers, script)) return undefined;
  if (tool === 'SendMessage' && localSend(input, stdin)) return undefined;
  const text = [...inputTexts(input), ...(typeof script === 'string' ? [script] : [])].join('\n');
  if (text.trim() === '') return { allow: true };
  const judged = await judgeTarget(ctx, { text, gist: true });
  if (judged.kind === 'matched') return { allow: false, reason: MATCHED(tool, judged.keys) };
  if (judged.kind === 'unknown') return { allow: false, reason: unknownReason(ctx, judged.reason, `${tool} `) };
  return { allow: true };
}
