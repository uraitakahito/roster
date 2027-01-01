// メンバーに渡す MCP の server（config.jsonc の mcp 欄）。roster がメンバーを起こすたびに、合わせた設定から Claude Code の MCP の設定の JSON を組み（--mcp-config）、
// 書く道具を止める deny を guard の settings（--settings）に足す。宣言した server がつながらない時の警告の枠と、確かめ（roster mcp check）もここ。
import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { accessSync, constants, existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative, sep } from 'node:path';
import type { ConfigSource } from './config.ts';
import type { RoleName } from './protocol.ts';
import { shellQuote, splitCommands } from './shell.ts';
import { TpmError } from './skill-sets.ts';

/** MCP の server を許せる役割（課題のメンバー。TPM メンバー・Staff Engineer メンバー・Auditor は受けない）。 */
export const MCP_ROLES: readonly RoleName[] = ['software-engineer', 'tech-lead', 'devops-engineer', 'sustaining-engineer'];
/** 項の roles に書ける役（MCP_ROLES と、roles に名指した項だけを受ける visual-designer。AI-136）。 */
export const MCP_ROLES_FIELD: readonly RoleName[] = [...MCP_ROLES, 'visual-designer'];

/** MCP の server 1 つ。path は絶対（宣言した設定の repo の root から作る）。http の server（url と headersHelper）か、stdio の server（command と env）のどちらか。 */
export type McpServer = McpHttpServer | McpStdioServer;

/** http の server。 */
export interface McpHttpServer extends McpCommon {
  /** server の URL（host は 127.0.0.1 か localhost の http）。 */
  url: string
  /** Claude Code の headersHelper（つなぐ時に動き、header の JSON を stdout に出す命令）の file。 */
  headersHelper: string
  command?: undefined
  env?: undefined
}

/** stdio の server（Claude Code がメンバーごとに子の process で起こし、標準入出力で話す。AI-136）。 */
export interface McpStdioServer extends McpCommon {
  /** 起こす file（repo の中。引数は取らない。要る物は file の中か env に書く）。 */
  command: string
  /** 起こす時に足す環境変数（名は英大文字・数字・_。値は 1 行の字）。 */
  env: Record<string, string>
  url?: undefined
  headersHelper?: undefined
}

/** http と stdio の server に共通の欄。 */
interface McpCommon {
  /** 止める道具の名（`mcp__<名>__` を付けずに書く）。 */
  deny: string[]
  /** 設定の仕方を書いた docs の file（警告に出す）。 */
  doc?: string
  /** 許したメンバーにだけ渡す（`roster assign --mcp <名>`）。ふだんのメンバー・TPM メンバーには渡さない。 */
  optIn?: boolean
  /** メンバーから守る file（~/ か / で始まる path）。どのメンバーでも、Bash・Monitor の命令の字と Read・Edit で止める（止めきれない。間違えて読むのを止める守り）。 */
  protect?: string[]
  /** 渡してよい役（MCP_ROLES_FIELD の内）。在れば、許す時（roster assign --mcp）と起こす時の両方で、この役のメンバーにだけ渡す。無ければ役を限らない（visual-designer は受けない）。 */
  roles?: RoleName[]
  /** 宣言した設定の呼び名（合わせた設定でだけ付く）。 */
  from?: string[]
  /** 宣言した設定の file（合わせた設定でだけ付く。警告に出す）。 */
  files?: string[]
}

/**
 * 守りだけの項（url・headersHelper・command の無い mcp の項。local-13）: server を渡さず、守り（止める道具・守る file）だけを宣言する。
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
/** stdio の server の環境変数の名。 */
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
/** 守る file の path（~/ か / で始まり、.. ・空白・* を含まない）。 */
const PROTECT = /^(?:~\/|\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\s*]+$/;

/** 宣言した設定の repo の root（<root>/.claude/roles/config.jsonc）。 */
const configRoot = (configFile: string): string => dirname(dirname(dirname(configFile)));

/**
 * repo の中の path（.. で外へ出ない・絶対でない）を、絶対の path にする。links なら、在る file の symlink を解いた先も repo の中かを見て、
 * 宛先の無い symlink（その path か、root までの親のどれか）は断る（後で宛先を作れば外の file を起こせるため。review-7 の提案 2）。まだ無い file は字だけで見る。
 */
function inRepo(value: unknown, field: string, configFile: string, links = false): string {
  if (typeof value !== 'string' || value.trim() === '' || isAbsolute(value)) throw new TpmError(`${configFile} の ${field} は、この repo の root からの path にしてください（絶対の path は書けません）`);
  const root = configRoot(configFile);
  const path = normalize(join(root, value));
  const rel = relative(root, path);
  if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`)) throw new TpmError(`${configFile} の ${field} は、この repo の中の path にしてください（.. で外へ出られません）: ${value}`);
  if (links && existsSync(path)) {
    const real = relative(realpathSync(root), realpathSync(path));
    if (real === '' || real === '..' || real.startsWith(`..${sep}`) || isAbsolute(real)) throw new TpmError(`${configFile} の ${field} は、symlink を解いた先も、この repo の中の file にしてください: ${value}`);
  }
  if (links && !existsSync(path)) {
    for (let p = path; p !== root && p !== dirname(p); p = dirname(p)) {
      if (danglingLink(p)) throw new TpmError(`${configFile} の ${field} の path に、宛先の無い symlink があります（${p}）。宛先を repo の中に作ってから書いてください: ${value}`);
    }
  }
  return path;
}

/** 宛先の無い symlink か（lstat は読めるが、たどった先が無い）。 */
function danglingLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink() && !existsSync(path);
  }
  catch {
    return false;
  }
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

/** 守りだけの項か（url・headersHelper・command のどれも無い）。在れば渡す server の項（org-adopt.ts も、守りを外す時に server の宣言を残すのに使う）。 */
export const guardOnly = (e: Record<string, unknown>): boolean => e.url === undefined && e.headersHelper === undefined && e.command === undefined;

/** 項の roles を読む（無ければ undefined）。 */
function rolesPart(e: Record<string, unknown>, name: string, configFile: string): RoleName[] | undefined {
  if (e.roles === undefined) return undefined;
  if (!Array.isArray(e.roles) || e.roles.length === 0 || !e.roles.every(r => typeof r === 'string' && (MCP_ROLES_FIELD as readonly string[]).includes(r))) {
    throw new TpmError(`${configFile} の mcp.${name}.roles は、${MCP_ROLES_FIELD.join('・')} のうちの役の名の配列（1 つ以上）にしてください`);
  }
  return [...new Set(e.roles as RoleName[])];
}

/** stdio の項の env を読む。 */
function envPart(e: Record<string, unknown>, name: string, configFile: string): Record<string, string> {
  const env = e.env === undefined ? {} : e.env;
  if (typeof env !== 'object' || env === null || Array.isArray(env) || !Object.entries(env).every(([k, v]) => ENV_NAME.test(k) && typeof v === 'string' && !/[\r\n\0]/.test(v))) {
    throw new TpmError(`${configFile} の mcp.${name}.env は、{ "<英大文字・数字・_ の名>": "<1 行の字（NUL を含まない）>" } の形にしてください`);
  }
  return { ...env as Record<string, string> };
}

/** 項の deny と protect を読む。 */
function guardParts(e: Record<string, unknown>, name: string, configFile: string): { deny: string[], protect: string[] } {
  const deny = e.deny ?? [];
  if (!Array.isArray(deny) || !deny.every(t => typeof t === 'string' && TOOL.test(t))) throw new TpmError(`${configFile} の mcp.${name}.deny は、道具の名（英数字・_・-）の配列にしてください`);
  const protect = e.protect ?? [];
  if (!Array.isArray(protect) || !protect.every(p => typeof p === 'string' && PROTECT.test(p))) throw new TpmError(`${configFile} の mcp.${name}.protect は、~/ か / で始まる file の path の配列にしてください（.. と空白・* は書けません）`);
  return { deny: [...new Set(deny as string[])], protect: [...new Set(protect as string[])] };
}

/** config.jsonc の mcp 欄の、守りだけの項（url・headersHelper・command の無い項）を読む。無ければ空。deny・protect のほかの欄は書けない。 */
export function mcpGuardField(value: unknown, configFile: string): Record<string, McpGuard> {
  const guards: Record<string, McpGuard> = {};
  for (const [name, e] of mcpEntries(value, configFile)) {
    if (!guardOnly(e)) continue;
    const other = Object.keys(e).find(k => k !== 'deny' && k !== 'protect');
    if (other !== undefined) throw new TpmError(`${configFile} の mcp.${name} は url・headersHelper・command の無い守りだけの項なので、deny と protect のほかの欄（${other}）は書けません`);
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
    const { deny, protect } = guardParts(e, name, configFile);
    if (e.optIn !== undefined && typeof e.optIn !== 'boolean') throw new TpmError(`${configFile} の mcp.${name}.optIn は true か false にしてください`);
    const roles = rolesPart(e, name, configFile);
    const common = {
      deny,
      ...(e.doc === undefined ? {} : { doc: inRepo(e.doc, `mcp.${name}.doc`, configFile) }),
      ...(e.optIn === true ? { optIn: true } : {}),
      ...(protect.length === 0 ? {} : { protect }),
      ...(roles === undefined ? {} : { roles }),
    };
    if (e.command !== undefined) {
      if (e.url !== undefined || e.headersHelper !== undefined) throw new TpmError(`${configFile} の mcp.${name} は、url と headersHelper（http の server）か command（stdio の server）のどちらかだけを書いてください`);
      servers[name] = { command: inRepo(e.command, `mcp.${name}.command`, configFile, true), env: envPart(e, name, configFile), ...common };
      continue;
    }
    if (e.env !== undefined) throw new TpmError(`${configFile} の mcp.${name}.env は、command の在る stdio の server にだけ書けます`);
    if (typeof e.url !== 'string' || !MCP_URL.test(e.url)) throw new TpmError(`${configFile} の mcp.${name}.url は http://127.0.0.1:<port>/<path> か http://localhost:<port>/<path> の形にしてください`);
    servers[name] = { url: e.url, headersHelper: inRepo(e.headersHelper, `mcp.${name}.headersHelper`, configFile), ...common };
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

/** 字の値の object を、名の順にそろえた JSON にする（env の比べで名の並びの違いを同じと見る）。 */
const sortedJson = (env: Record<string, string> | undefined): string => JSON.stringify(env === undefined ? null : Object.entries(env).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));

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
      if (had.url !== server.url || had.headersHelper !== server.headersHelper || had.command !== server.command || sortedJson(had.env) !== sortedJson(server.env)
        || (had.optIn === true) !== (server.optIn === true) || JSON.stringify([...had.roles ?? []].sort()) !== JSON.stringify([...server.roles ?? []].sort())) {
        throw new TpmError(`mcp.${name} を ${[...had.from ?? [], label(s)].join('・')} が違う url・headersHelper・command・env・optIn・roles で宣言しています。1 つにそろえてください（${s.file}）`);
      }
      const doc = had.doc ?? server.doc;
      const protect = [...new Set([...had.protect ?? [], ...server.protect ?? []])];
      mcp[name] = { ...had, deny: [...new Set([...had.deny, ...server.deny])], ...(doc === undefined ? {} : { doc }), ...(protect.length === 0 ? {} : { protect }), from: [...had.from ?? [], label(s)], files: [...had.files ?? [], s.file] };
    }
  }
  return mcp;
}

/** Claude Code の --mcp-config の server 1 つ。 */
export type McpConfigEntry = { type: 'http', url: string, headersHelper: string } | { type: 'stdio', command: string, args: string[], env: Record<string, string> };

/** Claude Code の --mcp-config に渡す JSON。headersHelper は shell が読むので、path を引用する（stdio の command は shell を通らないので引用しない）。 */
export function mcpConfigJson(mcp: Record<string, McpServer>): { mcpServers: Record<string, McpConfigEntry> } {
  return {
    mcpServers: Object.fromEntries(Object.entries(mcp).map(([name, s]): [string, McpConfigEntry] => [name, s.command === undefined
      ? { type: 'http', url: s.url, headersHelper: shellQuote(s.headersHelper) }
      : { type: 'stdio', command: s.command, args: [], env: s.env }])),
  };
}

/** server の役の限り（roles）が、その役に渡してよいか（roles の無い項は役を限らない。role が無い（TPM メンバー）なら、roles の在る項は渡さない）。optIn の項は optInAllows で見る。 */
export const roleAllows = (server: Pick<McpServer, 'roles'>, role: RoleName | undefined): boolean => server.roles === undefined || (role !== undefined && server.roles.includes(role));

/**
 * optIn の項を、その役に許せるか（roles の在る項は roles の役、無い項は課題のメンバー（MCP_ROLES）だけ。役が無い（TPM メンバー）なら許さない）。
 * 許す時（roster assign --mcp）と起こす時（memberServers）で同じ物を使う（roles を消した後も、名簿に残った Visual Designer の許しを渡さない。review-6 の指摘 1）。
 */
export const optInAllows = (server: Pick<McpServer, 'roles'>, role: RoleName | undefined): boolean => role !== undefined && (server.roles === undefined ? MCP_ROLES.includes(role) : server.roles.includes(role));

/**
 * メンバーに渡す server（ふだんの server と、許した optIn の server。役の限り（roles）の在る項は、その役の時だけ）と、許したが宣言に無い（消えた・optIn でなくなった・役が合わない）名。
 * 名簿の名が消えていても、誤りで止めない（メンバーが起きなくなるのを避ける。#1041）。役は起こすたびに照らす（名簿に引き継いだ古い許しも、設定の roles を狭めれば次から渡らない。AI-136）。
 */
export function memberServers(mcp: Record<string, McpServer>, allowed: string[] = [], role?: RoleName): { servers: Record<string, McpServer>, missing: string[] } {
  const servers = Object.fromEntries(Object.entries(mcp).filter(([name, s]) => s.optIn === true ? allowed.includes(name) && optInAllows(s, role) : roleAllows(s, role)));
  return { servers, missing: allowed.filter(name => mcp[name]?.optIn !== true || !optInAllows(mcp[name], role)) };
}

/** 守る path を、Claude Code の権限の規則の path にする（~/ はそのまま、絶対の path は // を頭に）。 */
const rulePath = (path: string): string => path.startsWith('~/') ? path : `/${path}`;

/**
 * guard の settings に足す permissions.deny の並び: 渡す server の `mcp__<名>__<道具>` と、どのメンバーにも、宣言した守る file の Read・Edit。
 * all は宣言全て（守る file は、渡さない server の物も止める）。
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
 * 守る file の名を命令の字のどこかに含むか、守る file を持つ server の headersHelper（stdio の server は command）を動かす命令か（guard が Bash・Monitor の命令に当てる。字を替えれば回れる）。当たった字を返す。
 * headersHelper・command は動かす形だけを止める（script を直す・見る shellcheck・git add・git show などは通す。review-10 の指摘 1）。
 * stdio の server の command は、守る file を読んで道具を出すので、Bash から起こすと optIn・roles・deny を回れる（AI-136 の review-7 の指摘 1）。
 */
export function touchesProtected(command: string, mcp: Record<string, McpServer>, guards: Record<string, McpGuard> = {}): string | undefined {
  const guarded = Object.values(mcp).filter(s => (s.protect ?? []).length > 0).map(s => basename(s.command ?? s.headersHelper));
  const file = protectedFiles(mcp, guards).map(p => basename(p)).find(w => command.includes(w));
  if (file !== undefined) return file;
  const commands = splitCommands(command);
  return guarded.find(name => commands.some(words => runs(words, name)));
}

/**
 * 状態の folder の中の、MCP の設定の file の名（メンバーごと。TPM メンバーは tpm）。名簿の file と同じく、Key の / や # は _ に替える（roster.ts の fileOf）。
 * 拡張子は .jsonc（中身は JSON。状態の folder の 1 件 1 ファイルの形に揃える）。Claude Code は名を見ずに中身を読む。
 * AI-142 までは、どの roster の命令も起きる時に状態の folder の *.json を *.jsonc に名替えしたので、.json で置くと、メンバーの Claude Code が読む前に
 * file が消えた（roster#394 の後、新しいメンバーが「MCP config file not found」で起きなかった）。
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
 * file の名は伏せない（つながらない時に、どの file を置くかが分かるように）。
 * headersHelper の決まりは「stderr に値を出さない」だが、set -x などで出てしまった時に、HUMAN の terminal とメンバーの会話に写さないため。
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

/** stdio の server の後始末で待つ長さ（標準入力を閉じた後・SIGTERM の後のそれぞれ）。 */
const STDIO_EXIT_WAIT_MS = 1_000;
/** 答える前に終わった時、残りの出力が届くのを待つ長さ（exit は出力の読み切りより先に来うる。子孫が出力の口を持てば close が来ない）。 */
const STDIO_DRAIN_MS = 200;

/**
 * stdio の server を起こし、MCP の initialize を 1 行で送って、答えの行を待つ（読むだけ。道具は呼ばない）。
 * 答えの確定と後始末は分ける（settleStdio。答えた後・時間切れ・終わりのどれでも、子と子孫を止めてから返す）。起こしの同期の誤りも ok でない答えにする（env の値は出さない）。
 */
export async function probeStdio(server: McpStdioServer, env: NodeJS.ProcessEnv, timeoutMs = SERVER_TIMEOUT_MS): Promise<McpProbe> {
  const file = server.command;
  if (!existsSync(file)) return { ok: false, reason: `command の file がありません: ${file}` };
  try {
    accessSync(file, constants.X_OK);
  }
  catch {
    return { ok: false, reason: `command の file を動かせません（実行の権限が無い）: ${file}` };
  }
  let child: ChildProcessWithoutNullStreams;
  try {
    // 子を group の頭にする（後始末で、子が起こした子孫にも合図を送る）。別の group なので、roster の命令を Ctrl-C で止めると子には合図が届かない
    // （標準入力が閉じるので、EOF で終わる server は終わる。終わらない server は残りうる。review-7 の提案 4）。
    child = spawn(file, [], { env: { ...env, ...server.env }, stdio: 'pipe', detached: true });
  }
  catch (e) {
    return { ok: false, reason: `${file} を起こせません（${(e as NodeJS.ErrnoException).code ?? '起こしの誤り'}）` };
  }
  const body = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'roster-mcp-check', version: '1' } } };
  const result = await new Promise<McpProbe>((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    let drain: NodeJS.Timeout | undefined;
    const finish = (r: McpProbe): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(drain);
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, reason: `${file} が ${timeoutMs / 1000} 秒の内に initialize に答えません` }), timeoutMs);
    const ended = (code: number | null): void => {
      const first = redact(err.split('\n').find(l => l.trim() !== '') ?? '').trim();
      finish({ ok: false, reason: `${file} が initialize に答える前に ${code ?? '?'} で終わりました${first === '' ? '' : `: ${first.slice(0, 200)}`}` });
    };
    child.on('error', e => finish({ ok: false, reason: `${file} を起こせません（${(e as NodeJS.ErrnoException).code ?? e.message}）` }));
    child.stderr.on('data', (c: Buffer) => err += c.toString());
    child.stdout.on('data', (c: Buffer) => {
      out += c.toString();
      for (const line of out.split('\n').slice(0, -1)) {
        const reply = rpcReply(line);
        if (reply === undefined || reply.id !== 1) continue;
        if ('error' in reply) {
          const message = (reply.error as { message?: unknown } | null)?.message;
          return finish({ ok: false, reason: `${file} が initialize を断りました: ${redact(typeof message === 'string' ? message : JSON.stringify(reply.error)).slice(0, 200)}` });
        }
        if ('result' in reply) return finish({ ok: true });
      }
    });
    // close は出力を読み切った後に来る。exit の後は、残りの出力を少し待ってから終わりと見る。
    child.on('close', code => ended(code));
    child.on('exit', (code) => {
      drain = setTimeout(() => ended(code), STDIO_DRAIN_MS);
    });
    child.stdin.on('error', () => undefined);
    child.stdin.write(`${JSON.stringify(body)}\n`);
  });
  await settleStdio(child);
  return result;
}

/** group が空いたかを見直す間隔。 */
const GROUP_POLL_MS = 25;

/**
 * stdio の server を止める: 標準入力を閉じて子が終わるのを待ち、group（子と子孫）に SIGTERM を送って空くのを待ち、残れば SIGKILL を送って空くのを待つ。
 * 子が先に終わっても、子孫が group に残りうるので、group が空いたかで見る（合図は届いてすぐには効かない。main の CI で、SIGKILL の直後に残りを見て落ちた。AI-136）。
 * 最後に出力の口を閉じる（残った子孫が持っていても、こちらの命令は終われる）。
 */
async function settleStdio(child: ChildProcessWithoutNullStreams): Promise<void> {
  const exited = (): boolean => child.exitCode !== null || child.signalCode !== null;
  const waitExit = async (ms: number): Promise<boolean> => exited() || await new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(exited()), ms);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  const pgid = child.pid;
  /** group に合図を送る（誰も居なければ false）。 */
  const signal = (name: NodeJS.Signals | 0): boolean => {
    if (pgid === undefined) return false;
    try {
      process.kill(-pgid, name);
      return true;
    }
    catch {
      return false;
    }
  };
  /** group が空くまで（子の終わりも含めて）ms まで待つ。 */
  const emptied = async (ms: number): Promise<boolean> => {
    for (let waited = 0; ; waited += GROUP_POLL_MS) {
      if (exited() && !signal(0)) return true;
      if (waited >= ms) return false;
      await new Promise(resolve => setTimeout(resolve, GROUP_POLL_MS));
    }
  };
  child.stdin.end();
  await waitExit(STDIO_EXIT_WAIT_MS);
  if (!await emptied(0)) {
    signal('SIGTERM');
    if (!await emptied(STDIO_EXIT_WAIT_MS)) {
      signal('SIGKILL');
      await emptied(STDIO_EXIT_WAIT_MS);
    }
  }
  child.stdout.destroy();
  child.stderr.destroy();
  child.unref();
}

/** server に MCP の initialize を送り、答えるかを見る（読むだけ。道具は呼ばない）。 */
export async function probeMcp(server: McpServer, env: NodeJS.ProcessEnv): Promise<McpProbe> {
  if (server.command !== undefined) return await probeStdio(server, env);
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

/** 宣言した server を全て確かめる（宣言が無ければ空）。 */
export async function probeAll(mcp: Record<string, McpServer>, env: NodeJS.ProcessEnv): Promise<[string, McpProbe][]> {
  return await Promise.all(Object.entries(mcp).map(async ([name, s]): Promise<[string, McpProbe]> => [name, await probeMcp(s, env)]));
}

const RULE = '━'.repeat(40);

/**
 * 宣言した MCP の server のうち、つながらない物の警告の枠（全てつながる・宣言が無ければ空）。roster start・roster hello が出す。止めはしない。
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
        `    宣言: ${s?.files?.join('・') ?? '?'} の mcp.${name}（${s?.command === undefined ? `url ${s?.url ?? '?'}・headersHelper ${s?.headersHelper ?? '?'}` : `command ${s.command}`}）`,
        ...(s?.doc === undefined ? [] : [`    設定の仕方（token の置き場・server の起こし方）: ${s.doc}`]),
      ];
    }),
    '  直したら roster mcp check で確かめ、メンバーを起こし直す（動いているメンバーは Claude Code の /mcp でつなぎ直せる）。',
    '  （直すのは、設定の仕方の頁が名指すメンバー。直せないメンバーは、TPM メンバーに伝える）',
    RULE,
  ];
}

/** roster mcp check の出力（行と終了コード。0 全てつながる・宣言が無い、1 つながらない物がある）。 */
export function mcpCheckLines(mcp: Record<string, McpServer>, probes: [string, McpProbe][], skipped: string[] = [], outside: string[] = []): { lines: string[], code: number } {
  if (probes.length === 0 && skipped.length === 0 && outside.length === 0) return { lines: ['MCP の宣言（config.jsonc の mcp）がありません。メンバーに MCP の server を渡していません'], code: 0 };
  const held = skipped.map(name => `${name}: 許したメンバー（roster assign --mcp ${name}）だけに渡す。確かめていない（headersHelper を動かすと、書く利用者で login するため。確かめるのは HUMAN か DevOps Engineer メンバーの roster mcp check --with-opt-in）`);
  const limited = outside.map(name => `${name}: 役の限り（roles: ${mcp[name]?.roles?.join('・') ?? '?'}）の外なので、確かめていない（その役のメンバーの roster hello が確かめる。全てを確かめるのは HUMAN か DevOps Engineer メンバーの roster mcp check --with-opt-in）`);
  const lines = probes.map(([name, p]) => `${name}: ${p.ok ? 'つながる' : `つながらない — ${p.reason}`}（${mcp[name]?.url ?? mcp[name]?.command ?? '?'}・止める道具 ${mcp[name]?.deny.length ?? 0}）`);
  const warning = mcpWarning(mcp, probes);
  return { lines: [...lines, ...held, ...limited, ...warning], code: warning.length === 0 ? 0 : 1 };
}
