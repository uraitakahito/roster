// roster task set-owners・roster task owners: 会社の GitHub の owner の一覧（外へ出す字の当ての的。AI-119 段 5）。
// set-owners は CEO の terminal だけ（名を AI に渡さないため。guard が session からの set を止め、命令も標準入力が terminal の時だけ受ける）。
// owners は誰でも打てるが、名は出さず、数と控えの時刻だけを出す。
import type { Context } from '../context.ts';
import { companyOwners, setCompanyOwners } from '../local-issues.ts';
import { readOwnersCache, writeOwnersCache } from '../outbound.ts';

/** 打った字を owner の名に分ける（空白と , で区切る。空の語は除く）。 */
export const ownerNames = (line: string): string[] => line.split(/[\s,]+/).filter(n => n !== '');

/** set の本体（名は読んだ後。出す行に名を書かない）。 */
export async function ownerSet(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>, names: string[]): Promise<{ code: number, lines: string[] }> {
  if (names.length === 0) return { code: 1, lines: ['断った: 名が 1 つも無い（何も変えていない）'] };
  const r = await setCompanyOwners(ctx, names);
  if (r.kind === 'failed') return { code: 1, lines: [`断った: ${r.reason}（何も変えていない）`] };
  writeOwnersCache(ctx, r.owners);
  return { code: 0, lines: [`会社の owner を ${r.owners.length} つ入れた（名は出さない。控えも取り直した）`] };
}

/** status の本体（名は出さない）。 */
export async function ownerStatus(ctx: Pick<Context, 'env' | 'clients' | 'state' | 'now'>): Promise<string[]> {
  const owners = await companyOwners(ctx);
  if (owners !== undefined) {
    writeOwnersCache(ctx, owners);
    return [owners.length === 0 ? '会社の owner: 未設定（外へ出す字の当てが効いていない。CEO が terminal で roster task set-owners を打つ）' : `会社の owner: ${owners.length} つ（local-issues から読んだ）`];
  }
  const cache = readOwnersCache(ctx);
  return [cache === undefined ? '会社の owner: local-issues が応えず、控えも無い' : `会社の owner: local-issues が応えない。控えは ${cache.hashes.length} つ（${cache.at} に取った）`];
}
