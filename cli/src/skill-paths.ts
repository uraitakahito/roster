// 役割が読む skill の SKILL.md と決まり（_shared/protocol.md）の path。文脈を圧縮した後に読み直す物（commands/after-compact.ts）と、
// 起動時に読むはずの物（reads.ts の照らし。commands/reads.ts）が使う。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROLES, type RoleName } from './protocol.ts';
import { skillSetDir } from './skill-sets.ts';

/** この file は <repo>/cli/src/skill-paths.ts にある。 */
export const ROOT = join(import.meta.dirname, '..', '..');

/**
 * 役割の skill の名（Auditor は audit）。Director は `/director` と `/tpm` の 2 つ（`/director` は `/tpm` を読んで従う。t-pdu8 の C2）。
 * 役の無い session（roster が起こしていない）は `/tpm`。
 */
export const skillNames = (role: RoleName | undefined): string[] => {
  if (role === 'director') return ['director', 'tpm'];
  if (role === undefined) return ['tpm'];
  return [ROLES[role].prompt.slice(1).split(' ')[0] ?? role];
};

/** 役割の SKILL.md。core と足した skill セットから探し、無ければ core の path を出す。 */
export function skillPaths(root: string, skillSets: string[], role: RoleName | undefined): string[] {
  const core = join(skillSetDir(root, 'core'), '.claude', 'skills');
  return skillNames(role).map(name => ['core', ...skillSets].map(s => join(skillSetDir(root, s), '.claude', 'skills', name, 'SKILL.md')).find(p => existsSync(p)) ?? join(core, name, 'SKILL.md'));
}

/** 決まり（_shared/protocol.md）。 */
export const protocolPath = (root: string): string => join(skillSetDir(root, 'core'), '.claude', 'skills', '_shared', 'protocol.md');

/** 読み直す file（役割の SKILL.md と _shared/protocol.md）。 */
export const rereadPaths = (root: string, skillSets: string[], role: RoleName | undefined): string[] => [...skillPaths(root, skillSets, role), protocolPath(root)];
