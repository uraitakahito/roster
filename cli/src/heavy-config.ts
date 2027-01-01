// 設定の heavy の欄（t-mjns の段 1 の PR 2）: 手で流す重い命令の型に足す script と、撮りを数える共有の口。
// どちらも持ち主は DevOps Engineer メンバー（線の一覧の持ち主）。前のバージョンの roster は top の知らない欄を読み飛ばすので、欄を足しても壊れない。
//   - scripts: その repo の重い script の path（worktree の根からの相対）。repo の .claude/roles/config.jsonc に書く（打った repo の物を読む）。
//   - shared-ports: 撮りを数える共有の口（画面のサーバー・ページの置き場など、環境に 1 つの物）。組織の project（Director の folder）の設定に書く。
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { rolesConfigFile } from './config.ts';
import { parseJsonc } from './jsonc.ts';
import { findOrg } from './org.ts';
import { TpmError } from './skill-sets.ts';

/** 設定の heavy の欄を読んだ物（書かない欄は空）。 */
export interface HeavyConfig {
  /** 型の表に足す重い script の path（worktree の根からの相対）。 */
  scripts: string[]
  /** 撮りを数える共有の口。 */
  sharedPorts: number[]
}

const FIELDS = ['scripts', 'shared-ports'];

/** 設定の字から heavy の欄を読む。欄が無ければ空。形が違えば TpmError（通す向きに判じないため、読めない時は呼ぶ側が断る）。 */
export function parseHeavy(text: string, where: string): HeavyConfig {
  const raw = parseJsonc(text) as Record<string, unknown> | null;
  const value = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw.heavy : undefined;
  if (value === undefined) return { scripts: [], sharedPorts: [] };
  const shape = `${where} の heavy は { "scripts": ["<worktree の根からの path>", …], "shared-ports": [<口>, …] } の形にしてください（書く欄だけ）`;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TpmError(shape);
  const fields = value as Record<string, unknown>;
  const unknown = Object.keys(fields).filter(k => !FIELDS.includes(k));
  if (unknown.length > 0) throw new TpmError(`${shape}。知らない欄: ${unknown.join('・')}`);
  const scripts = fields.scripts ?? [];
  if (!Array.isArray(scripts) || !scripts.every((s): s is string => typeof s === 'string' && s !== '' && !isAbsolute(s) && !s.split('/').includes('..'))) {
    throw new TpmError(`${shape}。scripts は worktree の根からの相対の path（.. と絶対の path は受けない）の並び`);
  }
  const ports = fields['shared-ports'] ?? [];
  if (!Array.isArray(ports) || !ports.every((p): p is number => Number.isInteger(p) && (p as number) > 0 && (p as number) < 65536)) {
    throw new TpmError(`${shape}。shared-ports は 1〜65535 の整数の並び`);
  }
  return { scripts: [...new Set(scripts)], sharedPorts: [...new Set(ports)] };
}

/** その folder の設定の heavy の欄（設定の file が無ければ空）。 */
export function readHeavy(dir: string): HeavyConfig {
  const file = rolesConfigFile(dir);
  if (!existsSync(file)) return { scripts: [], sharedPorts: [] };
  return parseHeavy(readFileSync(file, 'utf8'), file);
}

/** 打った repo（worktree の根）の重い script。 */
export const repoScripts = (worktree: string): string[] => readHeavy(worktree).scripts;

/** 撮りを数える共有の口（組織の project の設定。組織が無ければ、起こした project の設定）。 */
export const sharedPorts = (project: string): number[] => readHeavy(findOrg(project)).sharedPorts;
