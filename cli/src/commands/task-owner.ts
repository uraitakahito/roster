// roster task allow-owners・roster task owners: 出してよい GitHub の owner の一覧（外へ出す字を当てずに通す的。AI-119 brief-41 の段 3）。
// allow-owners は HUMAN の terminal だけ（守りを外す向きの変えを HUMAN の手に限るため。guard が session からの形を止める）。
// local-issues の host の口に書く操作は無いので、container の中の CLI を container exec で打つ（local-issues.ts の setAllowedOwners）。
// 名は秘密でないので、どちらも名を出す。
import type { Context } from '../context.ts';
import { allowedOwners, setAllowedOwners } from '../local-issues.ts';
import { ownersNotice, writeAllowStamp } from '../outbound.ts';

/** 打った名を並べる（空白と , で区切る。空の語は除く）。 */
export const ownerNames = (words: readonly string[]): string[] => words.flatMap(w => w.split(/[\s,]+/)).filter(n => n !== '');

/** 打った名を local-issues と同じく小文字にし、重なりを除いて並べる（読み直した一覧と比べるため）。 */
const normalized = (names: readonly string[]): string[] => [...new Set(names.map(n => n.toLowerCase()))].sort();

/** 今の一覧と、前からの差の行。 */
function changeLines(before: readonly string[], owners: readonly string[], at: string, how: string): string[] {
  const added = owners.filter(n => !before.includes(n));
  const removed = before.filter(n => !owners.includes(n));
  return [
    `出してよい owner の一覧: ${owners.length === 0 ? '（空。どの repo へ出す字も当てる）' : owners.join('・')}（${at} に${how}）`,
    ...(added.length === 0 ? [] : [`足した: ${added.join('・')}（その repo へ出す字は当てない）`]),
    ...(removed.length === 0 ? [] : [`外した: ${removed.join('・')}（その repo へも当てる）`]),
    ...(added.length === 0 && removed.length === 0 ? ['前と同じ（足した名も外した名も無い）'] : []),
  ];
}

/** 書けた時刻を残す（書けない時は、次の roster task の命令が「HUMAN でない道で変わった」と出す。一覧は書けている）。 */
function stamp(ctx: Pick<Context, 'state'>, at: string): void {
  try {
    writeAllowStamp(ctx, at);
  }
  catch {
    // 状態の folder に書けない時は、前の時刻のまま。
  }
}

/**
 * allow-owners の本体: 一覧を置き換え、今の一覧と、足した名・外した名を出す。書けた時刻を残す（HUMAN でない変えを見分けるため）。
 * exec が落ちた・答えを読めない時も、server は書く操作を commit まで走らせるので、一覧を読み直し、打った名と同じなら書けたとする（review-32 の提案 4）。
 */
export async function allowSet(ctx: Pick<Context, 'env' | 'clients' | 'exec' | 'state'>, names: string[]): Promise<{ code: number, lines: string[] }> {
  if (names.length === 0) return { code: 1, lines: ['断った: 名が 1 つも無い（一覧を置き換えるので、残す名を全て打つ。何も変えていない）'] };
  const before = await allowedOwners(ctx);
  const r = setAllowedOwners(ctx, names);
  if (r.kind === 'ok') {
    stamp(ctx, r.updatedAt);
    return { code: 0, lines: changeLines(r.before, r.owners, r.updatedAt, '書いた') };
  }
  const after = await allowedOwners(ctx);
  const want = normalized(names);
  if (after?.updatedAt !== undefined && after.updatedAt !== before?.updatedAt && after.owners.join(',') === want.join(',')) {
    stamp(ctx, after.updatedAt);
    return { code: 0, lines: [...changeLines(before?.owners ?? [], after.owners, after.updatedAt, '書いた（exec の答えは読めなかったが、一覧を読み直して確かめた）'), `exec の訳: ${r.reason}`] };
  }
  return { code: 1, lines: [`断った: ${r.reason}（一覧を読み直したが、打った名にはなっていない。roster task owners で確かめる）`] };
}

/** owners の本体: 今の一覧と、最後に変えた時刻・道を出す。 */
export async function ownerStatus(ctx: Pick<Context, 'env' | 'clients' | 'state'>): Promise<string[]> {
  const got = await allowedOwners(ctx);
  if (got === undefined) return ['出してよい owner の一覧: local-issues が応えない（その間、外へ出る命令は全て止まる。roster ask tpm）'];
  const last = got.updatedAt === undefined ? '（まだ一度も入っていない）' : `（最後に変えた: ${got.updatedAt}・${got.updatedBy ?? '道が無い'}）`;
  return [`出してよい owner の一覧: ${got.owners.length === 0 ? '（空）' : got.owners.join('・')}${last}`, ...ownersNotice(ctx, got)];
}
