// folders に書いた folder の控え（t-3sew・監査 3 の R17）。
// 設定の無い folder は読み飛ばす（config.ts）が、前に設定を読めた folder の設定が消えた時は、その folder の守り（infra の手続き・mcp の protect）が
// 黙って外れないよう、今までどおり止める。読み飛ばしは、初めて見た時に guard.jsonl へ 1 行だけ残す。
import { existsSync } from 'node:fs';
import type { RolesConfig } from './config.ts';
import { actor } from './evidence.ts';
import type { State } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** 状態の folder の中の、控えの file の名。 */
export const CONFIG_FOLDERS_FILE = 'config-folders.jsonc';

/** 控えの中身。どちらも folders に書いた path。 */
interface ConfigFoldersMemo {
  /** 設定を読めたことのある folder（folders から外すと忘れる）。 */
  read: string[]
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

/**
 * folders に書いた folder の控えを合わせる（createContext が、どの命令でも呼ぶ）。
 * - 前に設定を読めた folder の設定が今は無ければ、TpmError で止める（守りが開く側に倒さない）。
 * - 初めて読み飛ばした folder は、guard.jsonl に 1 行残す。
 * - 控えは変わった時だけ書く。folders の欄が無い（直下を探す）時と、状態の folder がまだ無い時は何もしない（状態の folder を作らない）。
 * 並べて動く席が同時に書けば、行が 2 つになる・控えの 1 つが抜けることがあるが、次の命令で合う。
 */
export function settleConfigFolders(config: Pick<RolesConfig, 'folders' | 'skipped' | 'sources'>, state: State, env: NodeJS.ProcessEnv, now: Date = new Date()): void {
  if (config.folders === undefined || !existsSync(state.dir)) return;
  const memo = state.read<Partial<ConfigFoldersMemo>>(CONFIG_FOLDERS_FILE) ?? {};
  const before = { read: sorted(memo.read ?? []), logged: sorted(memo.logged ?? []) };
  const vanished = config.skipped.filter(s => before.read.includes(s.name));
  if (vanished.length > 0) {
    const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
    throw new TpmError(`${own} の folders に書いた ${vanished.map(s => s.name).join('・')} は、前は設定を読めたのに、今は設定がありません（${vanished.map(s => s.file).join('・')}）。その folder の守り（infra の手続き・mcp の protect）が黙って外れないよう、止めています。設定を戻すか、folders から外してください`);
  }
  const named = new Set(config.folders);
  const skippedNames = config.skipped.map(s => s.name);
  const fresh = config.skipped.filter(s => !before.logged.includes(s.name));
  for (const s of fresh) {
    state.append('guard.jsonl', { at: now.toISOString(), ...actor(env), kind: 'folder-skipped', folder: s.name, file: s.file } satisfies FolderSkipped);
  }
  const after = {
    read: sorted([...before.read.filter(n => named.has(n)), ...config.sources.slice(1).map(s => s.name).filter(n => named.has(n))]),
    logged: sorted([...before.logged.filter(n => skippedNames.includes(n)), ...fresh.map(s => s.name)]),
  };
  if (!same(before.read, after.read) || !same(before.logged, after.logged)) state.write(CONFIG_FOLDERS_FILE, after);
}
