// roster heavy …: 重い試しの許しを、鍵の中で読み書きする（protocol.md の「roster を動かす環境の負荷」。中身は heavy.ts）。
// 重い試しが問題になるか（load の線・重い物の一覧）を判じるのは DevOps Engineer メンバーで、命令は「同時に 1 人」だけを守る。
import { loadavg } from 'node:os';
import { basename, join } from 'node:path';
import type { Context } from '../context.ts';
import { givePermit, MAX_MINUTES, permitOpen, permitRow, PERMITS_FILE, permitsDir, readPermits, type Removal, removePermit, utcTime } from '../heavy.ts';
import { assertKey } from '../roster.ts';
import { shellQuote } from '../shell.ts';
import { TpmError } from '../skill-sets.ts';
import { roleOf } from './infra.ts';

/** 待たせた時（時刻の重なる許しが在って、書かなかった）の終了コード。 */
export const HEAVY_BUSY = 10;

/** 今の 1 分の load average を読む（試験で替える）。 */
export type Load = () => number;

const realLoad: Load = () => loadavg()[0] ?? 0;

/** 今の load の 1 行。許すかの線（protocol.md）は DevOps Engineer メンバーが判じるので、数だけを出す。 */
const loadLine = (load: Load): string => `今の load（1 分）: ${load().toFixed(2)}`;

/** 許しを書く・消すのは DevOps Engineer メンバーだけ（判じるのがそのメンバーなので）。 */
function requireDevops(ctx: Context, command: string): void {
  if (roleOf(ctx.env) !== 'devops-engineer') throw new TpmError(`${command} は DevOps Engineer メンバーの命令です（重い試しが問題になるかを判じるのは、そのメンバー）。重い試しの許しは roster ask devops で頼んでください。今の許しは roster heavy list で見られます`);
}

/**
 * 重い試しを許す行を書く（`roster heavy permit <Key> --what "<何を>" --minutes <分> [--start <始まり>]`）。DevOps Engineer メンバーだけが打てる。
 * 枠（--start から --minutes 分。--start が無ければ今から）と時刻の重なる許しが無ければ書いて code 0、在れば書かずに code 10（待たせる）。
 * 先の枠も約束できる。同じ時に何人が打っても、重なる枠を書けるのは 1 人。
 */
export function heavyPermit(ctx: Context, key: string, options: { what: string, minutes: number, start?: string }, load: Load = realLoad): { lines: string[], code: number } {
  requireDevops(ctx, 'roster heavy permit');
  assertKey(key);
  const what = options.what.trim();
  if (what === '' || /[\r\n]/.test(what)) throw new TpmError('--what に、何を流すかを 1 行で書いてください');
  if (!Number.isInteger(options.minutes) || options.minutes < 1 || options.minutes > MAX_MINUTES) throw new TpmError(`--minutes は 1〜${MAX_MINUTES} の整数にしてください（許しは長くても ${MAX_MINUTES} 分。越えるなら分けて頼んでもらう）`);
  const start = options.start === undefined ? undefined : utcTime(options.start);
  if (options.start !== undefined && start === undefined) throw new TpmError(`--start に、枠の始まりを UTC の形（例 2026-12-23T14:00:00Z）で書いてください: ${JSON.stringify(options.start)}`);
  const dir = permitsDir(ctx);
  const r = givePermit(dir, { project: basename(ctx.project), key, what, minutes: options.minutes, ...(start === undefined ? {} : { start }) }, ctx.now);
  if (r.kind === 'busy') {
    return { lines: ['待たせる: 時刻の重なる許しが在る（何も書いていない）', ...r.holding.map(permitRow), `${options.minutes} 分の枠が空く、いちばん早い始まり: ${r.free}（約束するなら --start ${r.free}、しないなら頼み直す時刻として答える）`, loadLine(load)], code: HEAVY_BUSY };
  }
  return { lines: [`許した: ${key} の ${what}、${r.permit.from} から ${r.permit.until} まで（${options.minutes} 分）`, `枠の始まり: ${r.permit.from}（答えに添える。早く止めた時に消す 1 行: roster heavy end ${shellQuote(key)} --from ${r.permit.from}）`, `記録: ${join(dir, PERMITS_FILE)}`, loadLine(load)], code: 0 };
}

/** 過ぎていない許しと、今の load を出す（`roster heavy list`）。読むだけで、誰でも打てる。 */
export function heavyList(ctx: Context, load: Load = realLoad): string[] {
  const { permits, bad } = readPermits(permitsDir(ctx));
  const at = ctx.now();
  const live = permits.filter(p => permitOpen(p, at));
  return [
    ...(live.length === 0 ? ['過ぎていない許し: 無し'] : ['過ぎていない許し:', ...live.map(permitRow)]),
    ...(bad.length === 0 ? [] : ['読めない行（roster heavy permit は、これが在る間は書かない）:', ...bad]),
    loadLine(load),
  ];
}

/**
 * Key と始まりの両方が合う、始まった枠の行を消す（`roster heavy end <Key> --from <始まり>`。流すメンバーが早く止めた時）。DevOps Engineer メンバーだけが打てる。
 * 合う行が無ければ何も書き替えず、その Key の今の行を出す（遅れて届いた知らせ・打ち直した end で、後の許しを消さない）。
 */
export const heavyEnd = (ctx: Context, key: string, options: { from: string }): string[] => remove(ctx, 'end', key, options.from);

/**
 * Key と始まりの両方が合う、始まる前の枠の行を消す（`roster heavy cancel <Key> --from <始まり>`。約束の取り消し）。DevOps Engineer メンバーだけが打てる。
 * 始まった枠は消さない（遅れた取り消しで、約束し直して流している最中の枠を消さない。heavy.ts の removePermit）。
 */
export const heavyCancel = (ctx: Context, key: string, options: { from: string }): string[] => remove(ctx, 'cancel', key, options.from);

/** end と cancel の中身。 */
function remove(ctx: Context, removal: Removal, key: string, fromText: string): string[] {
  requireDevops(ctx, `roster heavy ${removal}`);
  assertKey(key);
  const from = utcTime(fromText);
  if (from === undefined) throw new TpmError(`--from に、消す枠の始まりを、UTC の形（例 2026-12-23T14:00:00Z）で書いてください（許した時に命令が出し、答えと「止めた」の知らせに添えられた時刻）: ${JSON.stringify(fromText)}`);
  const dir = permitsDir(ctx);
  const removed = removePermit(dir, removal, { key, from }, ctx.now);
  if (removed.length > 0) return ['消した:', ...removed.map(permitRow)];
  const at = ctx.now();
  const same = readPermits(dir).permits.filter(p => p.key === key && permitOpen(p, at));
  const slot = same.find(p => utcTime(p.from) === from);
  if (slot !== undefined) {
    return [
      removal === 'end'
        ? '何も消していない: この枠はまだ始まっていない。流して止めた枠ではない（前の枠を約束し直した物のことがある）。約束を取り消す時だけ roster heavy cancel を打つ'
        : '何も消していない: この枠はもう始まっている（流している最中のことがある）。流すメンバーが止めたと知らせてきた時だけ roster heavy end を打つ',
      permitRow(slot),
    ];
  }
  return [
    `過ぎていない許しに、${key} の ${fromText} に始まる枠は無い（何も消していない。その枠はもう過ぎたか、消してある）`,
    ...(same.length === 0 ? [] : [`${key} の今の行は、始まりが違う別の枠なので消さない。この行の時刻で打ち直さない:`, ...same.map(permitRow)]),
  ];
}
