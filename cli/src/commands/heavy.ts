// roster heavy …: 重い試しの許しを、鍵の中で読み書きする（protocol.md の「roster を動かす環境の負荷」。中身は heavy.ts）。
// 重い試しが問題になるか（load の線・重い物の一覧）を判じるのは DevOps Engineer メンバーで、命令は「同時に 1 人」だけを守る。
import { loadavg } from 'node:os';
import { basename, join } from 'node:path';
import type { Context } from '../context.ts';
import { endPermit, givePermit, MAX_MINUTES, permitOpen, permitRow, PERMITS_FILE, permitsDir, readPermits } from '../heavy.ts';
import { TpmError } from '../skill-sets.ts';
import { roleOf } from './infra.ts';

/** 待たせた時（過ぎていない許しが在って、書かなかった）の終了コード。 */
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

/** メンバーの Key の字（記録の 1 行の欄になるので、空白と縦棒を受けない）。 */
function requireKey(key: string): void {
  if (!/^[^\s|]+$/.test(key)) throw new TpmError(`メンバーの Key を書いてください（空白と | は書けません）: ${JSON.stringify(key)}`);
}

/**
 * 重い試しを許す行を書く（`roster heavy permit <Key> --what "<何を>" --minutes <分>`）。DevOps Engineer メンバーだけが打てる。
 * 過ぎていない許しが無ければ書いて code 0、在れば書かずに code 10（待たせる）。同じ時に何人が打っても、書けるのは 1 人。
 */
export function heavyPermit(ctx: Context, key: string, options: { what: string, minutes: number }, load: Load = realLoad): { lines: string[], code: number } {
  requireDevops(ctx, 'roster heavy permit');
  requireKey(key);
  const what = options.what.trim();
  if (what === '' || /[\r\n]/.test(what)) throw new TpmError('--what に、何を流すかを 1 行で書いてください');
  if (!Number.isInteger(options.minutes) || options.minutes < 1 || options.minutes > MAX_MINUTES) throw new TpmError(`--minutes は 1〜${MAX_MINUTES} の整数にしてください（許しは長くても ${MAX_MINUTES} 分。越えるなら分けて頼んでもらう）`);
  const dir = permitsDir(ctx);
  const r = givePermit(dir, { project: basename(ctx.project), key, what, minutes: options.minutes }, ctx.now);
  if (r.kind === 'busy') {
    const until = r.holding.map(p => p.until).sort().at(-1) ?? '';
    return { lines: ['待たせる: 過ぎていない許しが在る（何も書いていない）', ...r.holding.map(permitRow), `頼み直す時刻: ${until} の後`, loadLine(load)], code: HEAVY_BUSY };
  }
  return { lines: [`許した: ${key} の ${what}、${r.permit.until} まで（${options.minutes} 分）`, `早く止めた時に消す: roster heavy end ${key} --until ${r.permit.until}`, `記録: ${join(dir, PERMITS_FILE)}`, loadLine(load)], code: 0 };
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
 * Key といつまでの両方が合う許しの行を消す（`roster heavy end <Key> --until <いつまで>`。流すメンバーが早く止めた時）。DevOps Engineer メンバーだけが打てる。
 * 合う行が無ければ何も消さず、その Key の今の行を出す（遅れて届いた知らせで、後の許しを消さない）。
 */
export function heavyEnd(ctx: Context, key: string, options: { until: string }): string[] {
  requireDevops(ctx, 'roster heavy end');
  requireKey(key);
  const until = new Date(options.until);
  if (Number.isNaN(until.getTime())) throw new TpmError(`--until に、消す許しのいつまでを書いてください（roster heavy list の行の、〜 の後の時刻。例 2026-12-23T14:45:00Z）: ${JSON.stringify(options.until)}`);
  const dir = permitsDir(ctx);
  const ended = endPermit(dir, { key, until }, ctx.now);
  if (ended.length > 0) return ['消した:', ...ended.map(permitRow)];
  const at = ctx.now();
  const same = readPermits(dir).permits.filter(p => p.key === key && permitOpen(p, at));
  return [
    `過ぎていない許しに、${key} の ${options.until} までの行は無い（何も消していない。その枠はもう過ぎたか、消してある）`,
    ...(same.length === 0 ? [] : [`${key} の今の行（別の枠。止めたのがこの枠だと確かめてから、そのいつまでで打ち直す）:`, ...same.map(permitRow)]),
  ];
}
