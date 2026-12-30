// メンバーに渡す MCP の server（config.jsonc の mcp 欄）。roster がメンバーを起こすたびに、合わせた設定から Claude Code の MCP の設定の JSON を組み（--mcp-config）、
// 書く道具を止める deny を guard の settings（--settings）に足す。宣言した server がつながらない時の警告の枠と、確かめ（roster mcp check）もここ。
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import type { ConfigSource } from './config.ts';
import { shellQuote, splitCommands } from './shell.ts';
import { TpmError } from './skill-sets.ts';

/** MCP の server 1 つ。path は絶対（宣言した設定の repo の root から作る）。 */
export interface McpServer {
  /** server の URL（host は 127.0.0.1 か localhost の http）。 */
  url: string
  /** Claude Code の headersHelper（つなぐ時に動き、header の JSON を stdout に出す命令）の file。 */
  headersHelper: string
  /** 止める道具の名（`mcp__<名>__` を付けずに書く）。 */
  deny: string[]
  /** 設定の仕方を書いた docs の file（警告に出す）。 */
  doc?: string
  /** 許したメンバーにだけ渡す（`roster assign --mcp <名>`）。ふだんのメンバー・TPM メンバーには渡さない。 */
  optIn?: boolean
  /** メンバーから守る file（~/ か / で始まる path）。どのメンバーでも、Bash・Monitor の命令の字と Read・Edit で止める（止めきれない。間違えて読むのを止める守り）。 */
  protect?: string[]
  /** 宣言した設定の呼び名（合わせた設定でだけ付く）。 */
  from?: string[]
  /** 宣言した設定の file（合わせた設定でだけ付く。警告に出す）。 */
  files?: string[]
}

/**
 * 守りだけの項（url・headersHelper の無い mcp の項。local-13）: server を渡さず、守り（止める道具・守る file）だけを宣言する。
 * 組織の設定に書き、clone が無くても班のメンバーの守りが外れないようにする（org-infra.ts）。同じ名の渡す server があれば、その deny・protect に足す。
 */
export interface McpGuard {
  /** 止める道具の名（渡す server があれば、その deny に足す）。 */
  deny: string[]
  /** メンバーから守る file（McpServer.protect と同じ形）。渡す server が無くても止める。 */
  protect?: string[]
  /** 宣言した設定の呼び名（合わせた設定でだけ付く）。 */
  from?: string[]
}

const NAME = /^[a-z0-9][a-z0-9-]*$/;
/** host は 127.0.0.1 か localhost だけ（castlist の欄と同じ守り）。castlist と違い、path（/mcp など）を許す。 */
const MCP_URL = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/[A-Za-z0-9._~/-]*)?$/;
const TOOL = /^[A-Za-z0-9_-]+$/;
/** 守る file の path（~/ か / で始まり、.. ・空白・* を含まない）。 */
const PROTECT = /^(?:~\/|\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\s*]+$/;

/** 宣言した設定の repo の root（<root>/.claude/roles/config.jsonc）。 */
const configRoot = (configFile: string): string => dirname(dirname(dirname(configFile)));

/** repo の中の path（.. で外へ出ない・絶対でない）を、絶対の path にする。 */
function inRepo(value: unknown, field: string, configFile: string): string {
  if (typeof value !== 'string' || value.trim() === '' || isAbsolute(value)) throw new TpmError(`${configFile} の ${field} は、この repo の root からの path にしてください（絶対の path は書けません）`);
  const root = configRoot(configFile);
  const path = normalize(join(root, value));
  const rel = relative(root, path);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`)) throw new TpmError(`${configFile} の ${field} は、この repo の中の path にしてください（.. で外へ出られません）: ${value}`);
  return path;
}

/** mcp 欄の項を名ごとに分ける（形の誤りは投げる）。 */
function mcpEntries(value: unknown, configFile: string): [string, Record<string, unknown>][] {
  if (value === undefined) return [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TpmError(`${configFile} の mcp は { "<名>": { "url": …, "headersHelper": …, "deny": […] } } の形にしてください`);
  }
  return Object.entries(value as Record<string, unknown>).map(([name, raw]) => {
    if (!NAME.test(name)) throw new TpmError(`${configFile} の mcp の名は英小文字・数字・- にしてください: ${name}`);
    return [name, typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : {}];
  });
}

/** 守りだけの項か（url も headersHelper も無い）。 */
const guardOnly = (e: Record<string, unknown>): boolean => e.url === undefined && e.headersHelper === undefined;

/** 項の deny と protect を読む。 */
function guardParts(e: Record<string, unknown>, name: string, configFile: string): { deny: string[], protect: string[] } {
  const deny = e.deny ?? [];
  if (!Array.isArray(deny) || !deny.every(t => typeof t === 'string' && TOOL.test(t))) throw new TpmError(`${configFile} の mcp.${name}.deny は、道具の名（英数字・_・-）の配列にしてください`);
  const protect = e.protect ?? [];
  if (!Array.isArray(protect) || !protect.every(p => typeof p === 'string' && PROTECT.test(p))) throw new TpmError(`${configFile} の mcp.${name}.protect は、~/ か / で始まる file の path の配列にしてください（.. と空白・* は書けません）`);
  return { deny: [...new Set(deny as string[])], protect: [...new Set(protect as string[])] };
}

/** config.jsonc の mcp 欄の、守りだけの項（url・headersHelper の無い項）を読む。無ければ空。deny・protect のほかの欄は書けない。 */
export function mcpGuardField(value: unknown, configFile: string): Record<string, McpGuard> {
  const guards: Record<string, McpGuard> = {};
  for (const [name, e] of mcpEntries(value, configFile)) {
    if (!guardOnly(e)) continue;
    const other = Object.keys(e).find(k => k !== 'deny' && k !== 'protect');
    if (other !== undefined) throw new TpmError(`${configFile} の mcp.${name} は url と headersHelper の無い守りだけの項なので、deny と protect のほかの欄（${other}）は書けません`);
    const { deny, protect } = guardParts(e, name, configFile);
    guards[name] = { deny, ...(protect.length === 0 ? {} : { protect }) };
  }
  return guards;
}

/** config.jsonc の mcp 欄の、渡す server を読む（守りだけの項は mcpGuardField）。無ければ空。 */
export function mcpField(value: unknown, configFile: string): Record<string, McpServer> {
  const servers: Record<string, McpServer> = {};
  for (const [name, e] of mcpEntries(value, configFile)) {
    if (guardOnly(e)) continue;
    if (typeof e.url !== 'string' || !MCP_URL.test(e.url)) throw new TpmError(`${configFile} の mcp.${name}.url は http://127.0.0.1:<port>/<path> か http://localhost:<port>/<path> の形にしてください`);
    const { deny, protect } = guardParts(e, name, configFile);
    if (e.optIn !== undefined && typeof e.optIn !== 'boolean') throw new TpmError(`${configFile} の mcp.${name}.optIn は true か false にしてください`);
    servers[name] = {
      url: e.url,
      headersHelper: inRepo(e.headersHelper, `mcp.${name}.headersHelper`, configFile),
      deny,
      ...(e.doc === undefined ? {} : { doc: inRepo(e.doc, `mcp.${name}.doc`, configFile) }),
      ...(e.optIn === true ? { optIn: true } : {}),
      ...(protect.length === 0 ? {} : { protect }),
    };
  }
  return servers;
}

/**
 * 集めた設定の守りだけの項を、合わせた渡す server に足す（local-13）。同じ名の server があれば deny・protect をその server に足し、無ければ守りだけの項のまま返す。
 * 守りだけの項は url を持たないので、url・headersHelper・optIn の比べ（composeMcp）には入れない。
 */
export function mergeMcpGuards(servers: Record<string, McpServer>, sources: ConfigSource[], label: (s: ConfigSource) => string): { servers: Record<string, McpServer>, guards: Record<string, McpGuard> } {
  const merged = { ...servers };
  const guards: Record<string, McpGuard> = {};
  for (const s of sources) {
    for (const [name, g] of Object.entries(s.config.mcpGuard)) {
      const had = merged[name];
      if (had !== undefined) {
        const protect = [...new Set([...had.protect ?? [], ...g.protect ?? []])];
        merged[name] = { ...had, deny: [...new Set([...had.deny, ...g.deny])], ...(protect.length === 0 ? {} : { protect }), from: [...had.from ?? [], label(s)] };
        continue;
      }
      const was = guards[name];
      const protect = [...new Set([...was?.protect ?? [], ...g.protect ?? []])];
      guards[name] = { deny: [...new Set([...was?.deny ?? [], ...g.deny])], ...(protect.length === 0 ? {} : { protect }), from: [...was?.from ?? [], label(s)] };
    }
  }
  return { servers: merged, guards };
}

/**
 * 集めた設定の mcp を合わせる。同じ名は deny を足し合わせる（止める方へ寄せる）。url・headersHelper が違えば誤り（どちらにつなぐか決められない）。
 * label は設定の呼び名（config.ts の sourceLabel）。
 */
export function composeMcp(sources: ConfigSource[], label: (s: ConfigSource) => string): Record<string, McpServer> {
  const mcp: Record<string, McpServer> = {};
  for (const s of sources) {
    for (const [name, server] of Object.entries(s.config.mcp)) {
      const had = mcp[name];
      if (had === undefined) {
        mcp[name] = { ...server, from: [label(s)], files: [s.file] };
        continue;
      }
      if (had.url !== server.url || had.headersHelper !== server.headersHelper || (had.optIn === true) !== (server.optIn === true)) {
        throw new TpmError(`mcp.${name} を ${[...had.from ?? [], label(s)].join('・')} が違う url・headersHelper・optIn で宣言しています。1 つにそろえてください（${s.file}）`);
      }
      const doc = had.doc ?? server.doc;
      const protect = [...new Set([...had.protect ?? [], ...server.protect ?? []])];
      mcp[name] = { ...had, deny: [...new Set([...had.deny, ...server.deny])], ...(doc === undefined ? {} : { doc }), ...(protect.length === 0 ? {} : { protect }), from: [...had.from ?? [], label(s)], files: [...had.files ?? [], s.file] };
    }
  }
  return mcp;
}

/** Claude Code の --mcp-config に渡す JSON。headersHelper は shell が読むので、path を引用する。 */
export function mcpConfigJson(mcp: Record<string, McpServer>): { mcpServers: Record<string, { type: 'http', url: string, headersHelper: string }> } {
  return { mcpServers: Object.fromEntries(Object.entries(mcp).map(([name, s]) => [name, { type: 'http' as const, url: s.url, headersHelper: shellQuote(s.headersHelper) }])) };
}

/**
 * メンバーに渡す server（ふだんの server と、許した optIn の server）と、許したが宣言に無い（消えた・optIn でなくなった）名。
 * 名簿の名が消えていても、誤りで止めない（メンバーが起きなくなるのを避ける。#1041）。
 */
export function memberServers(mcp: Record<string, McpServer>, allowed: string[] = []): { servers: Record<string, McpServer>, missing: string[] } {
  const servers = Object.fromEntries(Object.entries(mcp).filter(([name, s]) => s.optIn !== true || allowed.includes(name)));
  return { servers, missing: allowed.filter(name => mcp[name]?.optIn !== true) };
}

/** 守る path を、Claude Code の権限の規則の path にする（~/ はそのまま、絶対の path は // を頭に）。 */
const rulePath = (path: string): string => path.startsWith('~/') ? path : `/${path}`;

/**
 * guard の settings に足す permissions.deny の並び: 渡す server の `mcp__<名>__<道具>` と、どのメンバーにも、宣言した守る file の Read・Edit。
 * all は宣言みな（守る file は、渡さない server の物も止める）。
 */
export function mcpDenies(servers: Record<string, McpServer>, all: Record<string, McpServer> = servers, guards: Record<string, McpGuard> = {}): string[] {
  const tools = Object.entries(servers).flatMap(([name, s]) => s.deny.map(tool => `mcp__${name}__${tool}`));
  const files = protectedFiles(all, guards).flatMap(p => [`Read(${rulePath(p)})`, `Edit(${rulePath(p)})`]);
  return [...tools, ...files];
}

/** 宣言した守る file（~/ のまま）。守りだけの項（guards）の物も入れる。 */
export function protectedFiles(mcp: Record<string, McpServer>, guards: Record<string, McpGuard> = {}): string[] {
  return [...new Set([...Object.values(mcp), ...Object.values(guards)].flatMap(s => s.protect ?? []))];
}

/** headersHelper を包んで動かす命令（この次の語が動かす file）。 */
const RUNNERS = new Set(['sh', 'bash', 'zsh', 'dash', 'env', 'exec', 'source', '.', 'command', 'nohup', 'time']);

/** 単純な命令 1 つが、file を動かすか（頭の語か、包む命令の次の旗でない語が、その名で終わる）。shellcheck・git add などの名指しは動かすに数えない。 */
function runs(words: string[], name: string): boolean {
  const ends = (w: string | undefined): boolean => w !== undefined && (w === name || w.endsWith(`/${name}`));
  if (ends(words[0])) return true;
  let i = 0;
  while (i < words.length && RUNNERS.has(basename(words[i] ?? ''))) {
    i++;
    while (i < words.length && ((words[i] ?? '').startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i] ?? ''))) i++;
    if (ends(words[i])) return true;
  }
  return false;
}

/**
 * 守る file の名を命令の字のどこかに含むか、守る file を持つ server の headersHelper を動かす命令か（guard が Bash・Monitor の命令に当てる。字を替えれば回れる）。当たった字を返す。
 * headersHelper は動かす形だけを止める（script を直す・見る shellcheck・git add・git show などは通す。review-10 の指摘 1）。
 */
export function touchesProtected(command: string, mcp: Record<string, McpServer>, guards: Record<string, McpGuard> = {}): string | undefined {
  const guarded = Object.values(mcp).filter(s => (s.protect ?? []).length > 0);
  const file = protectedFiles(mcp, guards).map(p => basename(p)).find(w => command.includes(w));
  if (file !== undefined) return file;
  const commands = splitCommands(command);
  return guarded.map(s => basename(s.headersHelper)).find(name => commands.some(words => runs(words, name)));
}

/**
 * 状態の folder の中の、MCP の設定の file の名（メンバーごと。TPM メンバーは tpm）。名簿の file と同じく、Key の / や # は _ に替える（roster.ts の fileOf）。
 * 拡張子は .jsonc（中身は JSON）。.json にすると、ほかの roster の命令が起こる時の migrateLegacyJson（state.ts）が .jsonc に名を替え、
 * メンバーの Claude Code が読む前に file が消える（roster#394 の後、新しいメンバーが「MCP config file not found」で起きなかった）。Claude Code は名を見ずに中身を読む。
 */
export const mcpConfigName = (key: string): string => join('mcp', `${key.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`);

/** 宣言が 1 つ以上あれば、状態の folder に MCP の設定を書いて、その file の path を返す（無ければ undefined。旗を付けない）。 */
export function writeMcpConfig(state: { dir: string, write: (name: string, value: unknown) => void }, key: string, mcp: Record<string, McpServer>): string | undefined {
  if (Object.keys(mcp).length === 0) return undefined;
  const name = mcpConfigName(key);
  state.write(name, mcpConfigJson(mcp));
  return join(state.dir, name);
}

/** server 1 つを確かめた結果。ok でなければ、何が落ちたかの 1 行（token の値は書かない）。 */
export type McpProbe = { ok: true } | { ok: false, reason: string };

/** headersHelper が待つ長さ（Claude Code と同じ 10 秒）。 */
const HELPER_TIMEOUT_MS = 10_000;
/** server が答えるのを待つ長さ。 */
const SERVER_TIMEOUT_MS = 5_000;

/**
 * headersHelper の stderr の行を警告に写す前に、token らしい字を伏せる（Bearer の後・JWT の形の 3 つの組・40 字以上の英数字と _ - の並び）。
 * file の名（openmetadata-reader-token など）は伏せない（つながらない時に、どの file を置くかが分かるように）。
 * headersHelper の決まりは「stderr に値を出さない」だが、set -x などで出てしまった時に、CEO の terminal とメンバーの会話に写さないため。
 */
export const redact = (line: string): string => line
  .replaceAll(/(Bearer\s+)\S+/gi, '$1***')
  .replaceAll(/[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]+/g, '***')
  .replaceAll(/[A-Za-z0-9_-]{40,}/g, '***');

/** headersHelper を Claude Code と同じく shell で動かし、header の object を返す（落ちれば訳）。stderr は頭の 1 行だけ写す（helper は token を stdout にだけ出す決まり）。 */
export function runHeadersHelper(helper: string, env: NodeJS.ProcessEnv): { headers: Record<string, string> } | { reason: string } {
  if (!existsSync(helper)) return { reason: `headersHelper の file がありません: ${helper}` };
  try {
    accessSync(helper, constants.X_OK);
  }
  catch {
    return { reason: `headersHelper の file を動かせません（実行の権限が無い）: ${helper}` };
  }
  const r = spawnSync('/bin/sh', ['-c', shellQuote(helper)], { env, encoding: 'utf8', timeout: HELPER_TIMEOUT_MS });
  if (r.error !== undefined) {
    const timedOut = (r.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
    return { reason: timedOut ? `headersHelper が ${HELPER_TIMEOUT_MS / 1000} 秒の内に終わりません: ${helper}` : `headersHelper を動かせません（${r.error.message}）: ${helper}` };
  }
  if (r.status !== 0) {
    const first = redact((r.stderr ?? '').split('\n').find(l => l.trim() !== '') ?? '');
    return { reason: `headersHelper が ${r.status ?? '?'} で終わりました${first === '' ? '' : `: ${first.trim()}`}` };
  }
  try {
    const parsed: unknown = JSON.parse(r.stdout);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || !Object.values(parsed).every(v => typeof v === 'string')) throw new Error('not an object of strings');
    return { headers: parsed as Record<string, string> };
  }
  catch {
    return { reason: `headersHelper の出力が、字の値の JSON の object ではありません: ${helper}` };
  }
}

/** JSON-RPC の答え 1 つを読む（JSON か、SSE の data: の行）。読めなければ undefined。 */
function rpcReply(text: string): Record<string, unknown> | undefined {
  const bodies = [text, ...text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice('data:'.length))];
  for (const body of bodies) {
    try {
      const v: unknown = JSON.parse(body);
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    }
    catch {
      // 次の形を読む
    }
  }
  return undefined;
}

/** server に MCP の initialize を送り、答えるかを見る（読むだけ。道具は呼ばない）。 */
export async function probeMcp(server: McpServer, env: NodeJS.ProcessEnv): Promise<McpProbe> {
  const helper = runHeadersHelper(server.headersHelper, env);
  if ('reason' in helper) return { ok: false, reason: helper.reason };
  const body = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'roster-mcp-check', version: '1' } } };
  try {
    const res = await fetch(server.url, {
      method: 'POST',
      headers: { ...helper.headers, 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) return { ok: false, reason: `${server.url} が ${res.status} を返しました（token が違う・期限切れ・取り消された）` };
    if (!res.ok) return { ok: false, reason: `${server.url} が ${res.status} を返しました` };
    const reply = rpcReply(await res.text());
    if (reply === undefined || (!('result' in reply) && !('error' in reply))) return { ok: false, reason: `${server.url} の答えが MCP の initialize の答えではありません` };
    if ('error' in reply) {
      const message = (reply.error as { message?: unknown } | null)?.message;
      return { ok: false, reason: `${server.url} が initialize を断りました: ${redact(typeof message === 'string' ? message : JSON.stringify(reply.error)).slice(0, 200)}` };
    }
    return { ok: true };
  }
  catch (e) {
    const cause = (e as { cause?: { code?: string } }).cause?.code;
    if ((e as Error).name === 'TimeoutError') return { ok: false, reason: `${server.url} が ${SERVER_TIMEOUT_MS / 1000} 秒の内に答えません` };
    return { ok: false, reason: `${server.url} に届きません${cause === undefined ? '' : `（${cause}）`}` };
  }
}

/** 宣言した server をみな確かめる（宣言が無ければ空）。 */
export async function probeAll(mcp: Record<string, McpServer>, env: NodeJS.ProcessEnv): Promise<[string, McpProbe][]> {
  return await Promise.all(Object.entries(mcp).map(async ([name, s]): Promise<[string, McpProbe]> => [name, await probeMcp(s, env)]));
}

const RULE = '━'.repeat(40);

/**
 * 宣言した MCP の server のうち、つながらない物の警告の枠（みなつながる・宣言が無ければ空）。roster start・roster hello が出す。止めはしない。
 * 設定の仕方: 宣言した設定の file・headersHelper・docs の頁を名指す（token の置き場は docs と headersHelper が持つ）。
 */
export function mcpWarning(mcp: Record<string, McpServer>, probes: [string, McpProbe][]): string[] {
  const failed = probes.filter((p): p is [string, { ok: false, reason: string }] => !p[1].ok);
  if (failed.length === 0) return [];
  return [
    RULE,
    `⚠ 警告: MCP の server につながりません: ${failed.map(([name]) => name).join('・')}`,
    ...failed.flatMap(([name, p]) => {
      const s = mcp[name];
      return [
        `  ${name}: ${p.reason}`,
        `    このメンバーの Claude Code では mcp__${name}__* の道具が使えません（ほかは動く）。`,
        `    宣言: ${s?.files?.join('・') ?? '?'} の mcp.${name}（url ${s?.url ?? '?'}・headersHelper ${s?.headersHelper ?? '?'}）`,
        ...(s?.doc === undefined ? [] : [`    設定の仕方（token の置き場・server の起こし方）: ${s.doc}`]),
      ];
    }),
    '  直したら roster mcp check で確かめ、メンバーを起こし直す（動いているメンバーは Claude Code の /mcp でつなぎ直せる）。',
    '  （直すのは、設定の仕方の頁が名指すメンバー。直せないメンバーは、TPM メンバーに伝える）',
    RULE,
  ];
}

/** roster mcp check の出力（行と終了コード。0 みなつながる・宣言が無い、1 つながらない物がある）。 */
export function mcpCheckLines(mcp: Record<string, McpServer>, probes: [string, McpProbe][], skipped: string[] = []): { lines: string[], code: number } {
  if (probes.length === 0 && skipped.length === 0) return { lines: ['MCP の宣言（config.jsonc の mcp）がありません。メンバーに MCP の server を渡していません'], code: 0 };
  const held = skipped.map(name => `${name}: 許したメンバー（roster assign --mcp ${name}）だけに渡す。確かめていない（headersHelper を動かすと、書く利用者で login するため。確かめるのは CEO か DevOps Engineer メンバーの roster mcp check --with-opt-in）`);
  const lines = probes.map(([name, p]) => `${name}: ${p.ok ? 'つながる' : `つながらない — ${p.reason}`}（${mcp[name]?.url ?? '?'}・止める道具 ${mcp[name]?.deny.length ?? 0}）`);
  const warning = mcpWarning(mcp, probes);
  return { lines: [...lines, ...held, ...warning], code: warning.length === 0 ? 0 : 1 };
}
