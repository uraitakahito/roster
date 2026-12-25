// 状態 wait の字を、roster の state（status/<宛先>.jsonc）に持つ。
// 名簿（roster roles）はここから読み、道具（herdr など）からは読み返さない。道具には見せるだけ（AI-95 の段 1）。
// `waits/<宛先>.jsonc`（roster wait の命令の記録。打った種類・時刻と、手の操作を数えた件の番号）とは別の物: こちらは、どの命令が出した字でも、今見せている 1 つを持つ。
import type { Context } from './context.ts';
import { allRoles, type TpmRecord } from './roster.ts';
import type { View } from './transport/types.ts';
import { INLINE_MS, queueWait, startWaitSend } from './wait-send.ts';

/** 宛先を file の名にする（宛先の : などを替える）。 */
export const addressName = (address: string): string => address.replaceAll(/[^A-Za-z0-9._-]/g, '-');

/** 居場所の状態の file の名（`status/<宛先>.jsonc`）。 */
export const statusFile = (address: string): string => `status/${addressName(address)}.jsonc`;

/** `roster wait` の命令の記録の file の名（`waits/<宛先>.jsonc`）。 */
export const waitFile = (address: string): string => `waits/${addressName(address)}.jsonc`;

/** 居場所に今見せている状態。 */
export interface ShownStatus {
  wait: string
  at: string
}

/**
 * 居場所に見せる（題・説明・色・状態）。見せるのは飾りなので、見せられなくても（道具が答えない・その宛先の口が無い）命令を止めない。
 * 見せられなかった訳を返す（見せられたら undefined）。
 */
export function present(ctx: Context, address: string, view: View): string | undefined {
  try {
    ctx.ports.of(address).display.present(address, view);
    return undefined;
  }
  catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** 見せる欄の呼び名（結果に出す行のため）。 */
const VIEW_NAMES: Record<keyof View, string> = { title: '題', description: '説明', color: '色', mark: '印', model: '状態 model', wait: '状態 wait' };

/** 居場所に見せ、見せられなければ結果に出す 1 行を返す（見せられたら空）。 */
export function presentLines(ctx: Context, address: string, view: View): string[] {
  const failed = present(ctx, address, view);
  const names = (Object.keys(view) as (keyof View)[]).map(k => VIEW_NAMES[k]).join('・');
  return failed === undefined ? [] : [`居場所に見せられなかった（${names}。命令は続けた）: ${failed}`];
}

/**
 * 自分の状態 wait の字を state に持ち、居場所にも見せ、castlist の待ちの表へも送り始める（wait-send.ts。t-5f7p）。address は自分の宛先。
 * 先に state に書く: 名簿は state から読むので、道具に見せられなくても、名簿の字は正しい。castlist へ送る時は、書くのと待ちの番号を採るのを 1 つの鍵の中でする。
 * 見せるのは飾りなので、見せられなくても命令を止めず、結果に 1 行出す。送りも命令を止めない（命令の終わりで、替えた時から 1 秒まで待つ）。
 * 手元の状態の file を書けなければ、今までどおり誤りを投げる。
 * hand は、Product Manager の手を待つ回（`roster wait ceo --hand`）。
 */
export function putWait(ctx: Context, address: string, text: string, options: { hand?: boolean } = {}): void {
  // castlist への送りの締め（替えた時から INLINE_MS）は、ここで決める。鍵を待つ・見せる・送る・控えを書き直すのは、みなその残りを使う。
  const deadline = Date.now() + INLINE_MS;
  const at = ctx.now();
  const queued = queueWait(ctx, { text, hand: options.hand === true, at }, deadline, () => ctx.state.write(statusFile(address), { wait: text, at: at.toISOString() } satisfies ShownStatus));
  const failed = present(ctx, address, { wait: text });
  if (failed !== undefined) ctx.print([`居場所に状態（${text}）を見せられなかった（名簿には出る）: ${failed}`]);
  if (queued !== undefined) startWaitSend(ctx, queued, deadline);
}

/** 居場所を作った時・閉じた時に、その宛先の状態と `roster wait` の記録を消す（宛先が同じ字で使い回されても、前の字を名簿に出さず、前の記録を継がない）。 */
export function forgetStatus(ctx: Context, address: string): void {
  ctx.state.remove(statusFile(address));
  ctx.state.remove(waitFile(address));
}

/**
 * 名簿にも TPM メンバーにも無い宛先の、状態と `roster wait` の記録を消す（TPM メンバーが名乗る時）。
 * 閉じる時に消し損ねた物（居場所が先に無くなったメンバー・外した道具の宛先）が貯まらないように。結果に出す行を返す（消した物が無ければ空）。
 */
export function sweepStatus(ctx: Context): string[] {
  const addresses = [ctx.state.read<TpmRecord>('tpm.jsonc')?.address, ...allRoles(ctx).map(r => r.address)].filter(a => a !== undefined);
  const kept = new Set(addresses.map(addressName));
  const count = (folder: string): number => {
    const gone = ctx.state.list(folder).filter(name => !kept.has(name));
    for (const name of gone) ctx.state.remove(`${folder}/${name}.jsonc`);
    return gone.length;
  };
  const [status, waits] = [count('status'), count('waits')];
  return status + waits === 0 ? [] : [`名簿に無い宛先の控えを片付けた: 状態 ${status} 個・roster wait の記録 ${waits} 個`];
}

/** 宛先から、今見せている状態 wait の字を引く。見せていなければ undefined。 */
export const shownWait = (ctx: Context, address: string): string | undefined => ctx.state.read<ShownStatus>(statusFile(address))?.wait;
