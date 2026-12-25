// 組織: Director の project（設定の欄 org が真の project）。組織に状態の folder が 1 つ在り、Director・部下の TPM メンバー・
// そのメンバー・Staff Engineer・Auditor が、みなそれを使う（t-wr54 の PR 3）。部下の project の区切りは、名簿の行の team で持つ。
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { readRolesConfig, rolesConfigFile } from './config.ts';
import { envOf } from './env.ts';
import { stateBase } from './state.ts';
import { TpmError } from './skill-sets.ts';

/** 見ない直下の folder（設定の folders を探す時と同じ）。 */
const SKIP = new Set(['node_modules']);

/** その folder の設定を読む。無い・読めない時は undefined（ほかの folder の設定の誤りで、組織を探すのを止めない）。 */
function configOf(dir: string): ReturnType<typeof readRolesConfig> | undefined {
  if (!existsSync(rolesConfigFile(dir))) return undefined;
  try {
    return readRolesConfig(rolesConfigFile(dir));
  }
  catch {
    return undefined;
  }
}

/** その folder が組織の project か（設定の欄 org が真）。 */
const isOrg = (dir: string): boolean => configOf(dir)?.org === true;

/** その folder から見た組織（自分 → 設定の director の欄が名指す兄弟 → 直下にちょうど 1 つ）。無ければ undefined。 */
function orgAt(dir: string): string | undefined {
  if (isOrg(dir)) return dir;
  const director = configOf(dir)?.director;
  if (director !== undefined) {
    const sibling = join(dirname(dir), director);
    if (isOrg(sibling)) return sibling;
  }
  if (!existsSync(dir)) return undefined;
  const children = readdirSync(dir, { withFileTypes: true })
    .filter(e => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name))
    .map(e => join(dir, e.name))
    .filter(isOrg);
  return children.length === 1 ? children[0] : undefined;
}

/**
 * 起こした folder から組織の project を探す: 自分 → 設定の director の欄が名指す兄弟 → 直下にちょうど 1 つ → 上の folder で同じを見る（home とその上は見ない）。
 * 設定が在り、欄 org も director も無い folder（独り立ちの project）では、上へたどらない（組織に入れない。review-7 の指摘 8）。
 * 見つからなければ、起こした folder が組織（Director の無い設定。TPM メンバー 1 人の組織）。
 */
export function findOrg(dir: string, home: string = homedir()): string {
  const start = resolve(dir);
  const top = resolve(home);
  for (let at = start; ; at = dirname(at)) {
    const found = orgAt(at);
    if (found !== undefined) return found;
    if (standsAlone(at)) return start;
    if (at === top || dirname(at) === at || !at.startsWith(`${top}/`)) return start;
  }
}

/** 設定が在り、欄 org も director も無い folder（上の組織に入らない、独り立ちの project）。 */
function standsAlone(dir: string): boolean {
  if (!existsSync(rolesConfigFile(dir))) return false;
  const config = configOf(dir);
  return config !== undefined && config.org !== true && config.director === undefined;
}

/** 組織の状態の folder の名の頭（project の folder ごとの前の状態の folder と、名と配りの口の名がぶつからないように）。 */
export const ORG_PREFIX = 'org-';

/**
 * 組織の状態の folder: $ROSTER_STATE があればそれ（起こされたメンバーは、起こした側と同じ folder をこれで受け取る）、
 * 無ければ状態の base の下の `org-<組織の project の path を - でつないだ名>`。
 */
export function orgStateDir(org: string, env: NodeJS.ProcessEnv = process.env): string {
  const given = envOf(env, 'STATE');
  if (given) {
    if (!existsSync(given)) throw new TpmError(`$ROSTER_STATE で渡された状態の folder ${given} がありません（空の状態は作りません）。よくある訳は、居場所が古い在り処の path のまま復元されたこと: その居場所を閉じ、起こし直してください`);
    return given;
  }
  return join(stateBase(env), `${ORG_PREFIX}${org.replaceAll(/[^A-Za-z0-9._-]/g, '-')}`);
}
