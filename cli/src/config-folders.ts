// folders に書いた folder の控え（t-3sew・監査 3 の R17）。
// 設定の無い folder は読み飛ばし（config.ts）、⚠ を出す（skippedWarnings）。読み飛ばしは、初めて見た時に guard.jsonl へ 1 行だけ残す。
// 前は設定を読めた folder の設定が消えた時に止めるのは、その folder の mcp の守り（deny・protect）が、今の合わせた設定に無い時だけ（local-13 の段 5 の
// review-13 の指摘 2）。clone の infra は守りに読まないので、消えても守りは外れない（守りの宣言の正は組織の設定）。mcp の渡す server とその守りは、
// 今までどおり clone からも読むので、組織に取り込んでいない分は、黙って外れないよう止める。
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { RolesConfig } from './config.ts';
import { actor } from './evidence.ts';
import { mcpGuardRaw } from './org-infra.ts';
import type { State } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** mcp の守り（名ごとの止める道具と守る file）。 */
type McpGuards = Record<string, { deny: string[], protect?: string[] }>;

/** 状態の folder の中の、控えの file の名（班ごと。班の project の folder の path から作る。組織の状態の folder に班がいくつも入るため。t-wr54）。 */
export const configFoldersFile = (team: string): string => `config-folders/${team.replaceAll(/[^A-Za-z0-9._-]/g, '-')}.jsonc`;

/** 控えの中身。どちらも folders に書いた path。 */
interface ConfigFoldersMemo {
  /** 設定を読めたことのある folder（folders から外すと忘れる）。 */
  read: string[]
  /** 読めた folder の設定が宣言していた mcp の守り（守りの無い folder は持たない。消えた時に、今の設定に無い分があれば止める。local-13 の段 5）。 */
  mcp: Record<string, McpGuards>
  /** 読み飛ばしを guard.jsonl に書いた folder（設定が入るか folders から外すと忘れる。次にまた起きれば、また 1 行）。 */
  logged: string[]
}

/** guard.jsonl の、止めた回でない行: folders に書いた folder を、設定が無いので読み飛ばした（初めて見た時だけ）。 */
export interface FolderSkipped {
  at: string
  by: string
  role: string
  kind: 'folder-skipped'
  /** folders に書いた path。 */
  folder: string
  /** 探した設定の file。 */
  file: string
}

/** guard.jsonl の行が、読み飛ばしの記録か（止めた回の行には kind が無い）。 */
export const isFolderSkipped = (line: object): line is FolderSkipped => 'kind' in line && line.kind === 'folder-skipped';

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort();
const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** 控えの中の名の並び（字の並びでなければ空）。 */
const names = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** 控えの mcp の欄（形の違う所は捨てる）。 */
function guardsOf(value: unknown): Record<string, McpGuards> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const out: Record<string, McpGuards> = {};
  for (const [folder, servers] of Object.entries(value as Record<string, unknown>)) {
    if (typeof servers !== 'object' || servers === null || Array.isArray(servers)) continue;
    const guards: McpGuards = {};
    for (const [name, g] of Object.entries(servers as Record<string, unknown>)) {
      const o = typeof g === 'object' && g !== null ? g as Record<string, unknown> : {};
      const protect = names(o.protect);
      guards[name] = { deny: names(o.deny), ...(protect.length === 0 ? {} : { protect }) };
    }
    out[folder] = guards;
  }
  return out;
}

/** 今の合わせた設定の mcp の守りに無い、前の守りの項（「名の deny 道具」「名の protect file」の字）。 */
function lostGuards(was: McpGuards, config: Pick<RolesConfig, 'mcp' | 'mcpGuard'>): string[] {
  return Object.entries(was).flatMap(([name, g]) => {
    const deny = new Set([...config.mcp[name]?.deny ?? [], ...config.mcpGuard[name]?.deny ?? []]);
    const protect = new Set([...config.mcp[name]?.protect ?? [], ...config.mcpGuard[name]?.protect ?? []]);
    return [...g.deny.filter(t => !deny.has(t)).map(t => `${name} の deny ${t}`), ...(g.protect ?? []).filter(f => !protect.has(f)).map(f => `${name} の protect ${f}`)];
  });
}

/** 控えを読む。無い・読めない・形が違う時は、無い時と同じに扱う（控えの誤りで、みなの命令を止めない）。 */
function readMemo(state: State, file: string): ConfigFoldersMemo {
  try {
    const memo = state.read<unknown>(file);
    const o = typeof memo === 'object' && memo !== null ? memo as Record<string, unknown> : {};
    return { read: sorted(names(o.read)), logged: sorted(names(o.logged)), mcp: guardsOf(o.mcp) };
  }
  catch {
    return { read: [], logged: [], mcp: {} };
  }
}

/** 書く・足すの誤りは飲み込み、stderr に 1 行だけ出す（控えと記録が書けないことで、命令を止めない）。 */
function quietly(what: string, write: () => void): void {
  try {
    write();
  }
  catch (e) {
    process.stderr.write(`roster: ${what}を書けませんでした（命令は続けます）: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}

/**
 * folders に書いた folder の控えを合わせる（createContext が、どの命令でも呼ぶ）。
 * - 止めるのは、前に設定を読めた folder の設定が今は無く、その folder の mcp の守りのうち、今の合わせた設定（組織の守りとほかの folder を含む）に無い
 *   項がある時だけ（TpmError。local-13 の段 5 の review-13 の指摘 2。infra は守りに読まないので見ない）。控えが読めない・書けない時は止めない。
 * - 初めて読み飛ばした folder は、guard.jsonl に 1 行残す。
 * - 控えの名は project の folder からの整えた path（web・./web・web/ は同じ）。folders の欄を消すと、控えも消す（後で書き直した時に、前の控えで止めない）。
 * - 控えは変わった時だけ書く。状態の folder がまだ無い時は何もしない（状態の folder を作らない）。
 * 並べて動くメンバーが同時に書けば、行が 2 つになる・控えの read から 1 つが抜けることがある（次の命令で合う）。
 */
export function settleConfigFolders(config: Pick<RolesConfig, 'folders' | 'skipped' | 'sources' | 'mcp' | 'mcpGuard'>, state: State, env: NodeJS.ProcessEnv, now: Date = new Date()): void {
  if (!existsSync(state.dir)) return;
  const project = config.sources[0]?.dir ?? '.';
  const file = configFoldersFile(project);
  if (config.folders === undefined) {
    if (existsSync(join(state.dir, file))) quietly('folders の控え', () => state.remove(file));
    return;
  }
  const key = (name: string): string => relative(project, resolve(project, name));
  const before = readMemo(state, file);
  const lost = config.skipped.flatMap((s) => {
    const items = before.read.includes(key(s.name)) ? lostGuards(before.mcp[key(s.name)] ?? {}, config) : [];
    return items.length === 0 ? [] : [{ s, items }];
  });
  if (lost.length > 0) {
    const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
    throw new TpmError(`${own} の folders に書いた ${lost.map(l => l.s.name).join('・')} は、前は設定を読めたのに、今は設定がありません（${lost.map(l => l.s.file).join('・')}）。その folder の mcp の守り（${lost.flatMap(l => l.items).join('・')}）が、組織の設定にもほかの設定にも無く、黙って外れるので止めています。設定を戻すか、組織の設定に取り込んで（roster infra adopt --mcp <名> --from <folder>）から folders から外してください`);
  }
  const named = new Set(config.folders.map(key));
  const skippedKeys = config.skipped.map(s => key(s.name));
  const fresh = config.skipped.filter(s => !before.logged.includes(key(s.name)));
  for (const s of fresh) {
    quietly('guard.jsonl の読み飛ばしの行', () => state.append('guard.jsonl', { at: now.toISOString(), ...actor(env), kind: 'folder-skipped', folder: s.name, file: s.file } satisfies FolderSkipped));
  }
  const read = sorted([...before.read, ...config.sources.slice(1).map(s => key(s.name))].filter(n => named.has(n)));
  // mcp の守りは、今読めた folder は今の物に替え、読み飛ばした folder は前の物を残す（戻るまで止め続けるため）。folders から外した folder は忘れる。
  const mcp: Record<string, McpGuards> = {};
  for (const n of read) {
    const now = config.sources.slice(1).find(s => key(s.name) === n);
    const guards = now === undefined ? before.mcp[n] : mcpGuardRaw(now.config);
    if (guards !== undefined && Object.keys(guards).length > 0) mcp[n] = guards;
  }
  const after = {
    read,
    logged: sorted([...before.logged.filter(n => skippedKeys.includes(n)), ...fresh.map(s => key(s.name))]),
    ...(Object.keys(mcp).length === 0 ? {} : { mcp }),
  };
  if (!same(before.read, after.read) || !same(before.logged, after.logged) || JSON.stringify(before.mcp) !== JSON.stringify(after.mcp ?? {})) quietly('folders の控え', () => state.write(file, after));
}
