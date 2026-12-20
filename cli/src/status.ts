// 状態 wait の字を、roster の state（status/<宛先>.jsonc）に持つ。
// 名簿（roster roles）はここから読み、道具（cmux など）からは読み返さない。道具には見せるだけ（AI-95 の段 1）。
// `waits/<宛先>.jsonc`（roster wait の命令の記録。通知のバナーが読む）とは別の物: こちらは、どの命令が出した字でも、今見せている 1 つを持つ。
import type { Context } from './context.ts';
import type { View } from './transport/types.ts';

/** 宛先を file の名にする（宛先の : などを替える）。 */
export const addressName = (address: string): string => address.replaceAll(/[^A-Za-z0-9._-]/g, '-');

/** 居場所の状態の file の名（`status/<宛先>.jsonc`）。 */
export const statusFile = (address: string): string => `status/${addressName(address)}.jsonc`;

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
 * 自分の状態 wait の字を state に持ち、居場所にも見せる。address は自分の宛先。
 * 先に state に書く: 名簿は state から読むので、道具（cmux など）に見せられなくても、名簿の字は正しい。
 * 見せるのは飾りなので、見せられなくても命令を止めず、結果に 1 行出す。
 */
export function putWait(ctx: Context, address: string, text: string): void {
  ctx.state.write(statusFile(address), { wait: text, at: ctx.now().toISOString() } satisfies ShownStatus);
  const failed = present(ctx, address, { wait: text });
  if (failed !== undefined) ctx.print([`居場所に状態（${text}）を見せられなかった（名簿には出る）: ${failed}`]);
}

/** 居場所を作った時・閉じた時に、その宛先の状態を消す（宛先が同じ字で使い回されても、前の字を名簿に出さない）。 */
export function forgetStatus(ctx: Context, address: string): void {
  ctx.state.remove(statusFile(address));
}

/** 宛先から、今見せている状態 wait の字を引く。見せていなければ undefined。 */
export const shownWait = (ctx: Context, address: string): string | undefined => ctx.state.read<ShownStatus>(statusFile(address))?.wait;
