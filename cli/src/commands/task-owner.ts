// roster task allow-owners・roster task owners: 出してよい GitHub の owner の一覧（外へ出す字を当てずに通す的。AI-119 brief-41 の段 3）。
// allow-owners は CEO の terminal だけ（守りを外す向きの変えを CEO の手に限るため。guard が session からの形を止める）。
// local-issues の host の口に書く操作は無いので、container の中の CLI を container exec で打つ（local-issues.ts の setAllowedOwners）。
// 名は秘密でないので、どちらも名を出す。
import type { Context } from '../context.ts';
import { allowedOwners, setAllowedOwners } from '../local-issues.ts';
import { ownersNotice, writeAllowStamp } from '../outbound.ts';

/** 打った名を並べる（空白と , で区切る。空の語は除く）。 */
export const ownerNames = (words: readonly string[]): string[] => words.flatMap(w => w.split(/[\s,]+/)).filter(n => n !== '');

/** allow-owners の本体: 一覧を置き換え、今の一覧と、足した名・外した名を出す。書けた時刻を残す（CEO でない変えを見分けるため）。 */
export function allowSet(ctx: Pick<Context, 'exec' | 'state'>, names: string[]): { code: number, lines: string[] } {
  if (names.length === 0) return { code: 1, lines: ['断った: 名が 1 つも無い（一覧を置き換えるので、残す名をみな打つ。何も変えていない）'] };
  const r = setAllowedOwners(ctx, names);
  if (r.kind === 'failed') return { code: 1, lines: [`断った: ${r.reason}（何も変えていない見込み。roster task owners で確かめる）`] };
  try {
    writeAllowStamp(ctx, r.updatedAt);
  }
  catch {
    // 状態の folder に書けない時は、次の roster task の命令が「CEO でない道で変わった」と出す（一覧は書けている）。
  }
  const added = r.owners.filter(n => !r.before.includes(n));
  const removed = r.before.filter(n => !r.owners.includes(n));
  return {
    code: 0,
    lines: [
      `出してよい owner の一覧: ${r.owners.length === 0 ? '（空。どの repo へ出す字も当てる）' : r.owners.join('・')}（${r.updatedAt} に書いた）`,
      ...(added.length === 0 ? [] : [`足した: ${added.join('・')}（その repo へ出す字は当てない）`]),
      ...(removed.length === 0 ? [] : [`外した: ${removed.join('・')}（その repo へも当てる）`]),
      ...(added.length === 0 && removed.length === 0 ? ['前と同じ（足した名も外した名も無い）'] : []),
    ],
  };
}

/** owners の本体: 今の一覧と、最後に変えた時刻・道を出す。 */
export async function ownerStatus(ctx: Pick<Context, 'env' | 'clients' | 'state'>): Promise<string[]> {
  const got = await allowedOwners(ctx);
  if (got === undefined) return ['出してよい owner の一覧: local-issues が応えない（その間、外へ出る命令はみな止まる。roster ask tpm）'];
  const last = got.updatedAt === undefined ? '（まだ一度も入っていない）' : `（最後に変えた: ${got.updatedAt}・${got.updatedBy ?? '道が無い'}）`;
  return [`出してよい owner の一覧: ${got.owners.length === 0 ? '（空）' : got.owners.join('・')}${last}`, ...ownersNotice(ctx, got)];
}
