// folders に書いた folder の控え（t-3sew・監査 3 の R17）。
// 設定の無い folder は読み飛ばす（config.ts）が、前に設定を読めた folder の設定が消えた時は、その folder の守り（infra の手続き・mcp の protect）が
// 黙って外れないよう、今までどおり止める。読み飛ばしは、初めて見た時に guard.jsonl へ 1 行だけ残す。
import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { RolesConfig } from './config.ts';
import { actor } from './evidence.ts';
import type { State } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** 状態の folder の中の、控えの file の名（班ごと。班の project の folder の path から作る。組織の状態の folder に班がいくつも入るため。t-wr54）。 */
export const configFoldersFile = (team: string): string => `config-folders/${team.replaceAll(/[^A-Za-z0-9._-]/g, '-')}.jsonc`;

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
/** 控えの中の名の並び（字の並びでなければ空）。 */
const names = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];

/** 控えを読む。無い・読めない・形が違う時は、無い時と同じに扱う（控えの誤りで、みなの命令を止めない）。 */
function readMemo(state: State, file: string): ConfigFoldersMemo {
  try {
    const memo = state.read<unknown>(file);
    const o = typeof memo === 'object' && memo !== null ? memo as Record<string, unknown> : {};
    return { read: sorted(names(o.read)), logged: sorted(names(o.logged)) };
  }
  catch {
    return { read: [], logged: [] };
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
 * - 止めるのは、前に設定を読めた folder の設定が今は無い時だけ（TpmError。守りが開く側に倒さない）。控えが読めない・書けない時は止めない。
 * - 初めて読み飛ばした folder は、guard.jsonl に 1 行残す。
 * - 控えの名は project の folder からの整えた path（web・./web・web/ は同じ）。folders の欄を消すと、控えも消す（後で書き直した時に、前の控えで止めない）。
 * - 控えは変わった時だけ書く。状態の folder がまだ無い時は何もしない（状態の folder を作らない）。
 * 並べて動くメンバーが同時に書けば、行が 2 つになる・控えの read から 1 つが抜けることがある。抜けた間にその folder の設定が消えると、
 * 止めずに読み飛ばす（守りが開く側の揺れ）が、次の命令で合うので、間は短い。
 */
export function settleConfigFolders(config: Pick<RolesConfig, 'folders' | 'skipped' | 'sources'>, state: State, env: NodeJS.ProcessEnv, now: Date = new Date()): void {
  if (!existsSync(state.dir)) return;
  const project = config.sources[0]?.dir ?? '.';
  const file = configFoldersFile(project);
  if (config.folders === undefined) {
    if (existsSync(join(state.dir, file))) quietly('folders の控え', () => state.remove(file));
    return;
  }
  const key = (name: string): string => relative(project, resolve(project, name));
  const before = readMemo(state, file);
  const vanished = config.skipped.filter(s => before.read.includes(key(s.name)));
  if (vanished.length > 0) {
    const own = config.sources[0]?.file ?? '.claude/roles/config.jsonc';
    throw new TpmError(`${own} の folders に書いた ${vanished.map(s => s.name).join('・')} は、前は設定を読めたのに、今は設定がありません（${vanished.map(s => s.file).join('・')}）。その folder の守り（infra の手続き・mcp の protect）が黙って外れないよう、止めています。設定を戻すか、folders から外してください`);
  }
  const named = new Set(config.folders.map(key));
  const skippedKeys = config.skipped.map(s => key(s.name));
  const fresh = config.skipped.filter(s => !before.logged.includes(key(s.name)));
  for (const s of fresh) {
    quietly('guard.jsonl の読み飛ばしの行', () => state.append('guard.jsonl', { at: now.toISOString(), ...actor(env), kind: 'folder-skipped', folder: s.name, file: s.file } satisfies FolderSkipped));
  }
  const after = {
    read: sorted([...before.read, ...config.sources.slice(1).map(s => key(s.name))].filter(n => named.has(n))),
    logged: sorted([...before.logged.filter(n => skippedKeys.includes(n)), ...fresh.map(s => key(s.name))]),
  };
  if (!same(before.read, after.read) || !same(before.logged, after.logged)) quietly('folders の控え', () => state.write(file, after));
}
