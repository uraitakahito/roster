// 状態 wait の字を、roster の state（status/<宛先>.jsonc）に持つ。
// 名簿（roster roles）はここから読み、道具（cmux など）からは読み返さない。道具には見せるだけ（AI-95 の段 1）。
// `waits/<宛先>.jsonc`（roster wait の命令の記録。通知のバナーが読む）とは別の物: こちらは、どの命令が出した字でも、今見せている 1 つを持つ。
import type { Context } from './context.ts';
import type { WaitChange } from './evidence.ts';

/** 宛先を file の名にする（宛先の : などを替える）。 */
export const addressName = (address: string): string => address.replaceAll(/[^A-Za-z0-9._-]/g, '-');

/** 居場所の状態の file の名（`status/<宛先>.jsonc`）。 */
export const statusFile = (address: string): string => `status/${addressName(address)}.jsonc`;

/** 居場所に今見せている状態。 */
export interface ShownStatus {
  wait: string
  at: string
}

/** 自分の状態 wait の字を居場所に見せ、state にも持つ。address は自分の宛先。見せられなければ（道具が落ちれば）state も替えない。 */
export function putWait(ctx: Context, address: string, text: string): void {
  ctx.workspaces.setStatus('wait', text);
  ctx.state.write(statusFile(address), { wait: text, at: ctx.now().toISOString() } satisfies ShownStatus);
}

/** 居場所を作った時・閉じた時に、その宛先の状態を消す（宛先が同じ字で使い回されても、前の字を名簿に出さない）。 */
export function forgetStatus(ctx: Context, address: string): void {
  ctx.state.remove(statusFile(address));
}

/**
 * 宛先とメンバーの Key から、今見せている状態 wait の字を引く関数を返す。見せていなければ undefined。
 * status/ の file が無い居場所（この file を書く前の版で状態を出したまま、次の状態を出していないメンバー）は、状態の移りの記録（waits.jsonl）の、その宛先とメンバーの最後の字で答える。
 * 記録は、要る時に 1 度だけ読む。
 */
export function statusWaits(ctx: Context): (address: string, key: string) => string | undefined {
  let changes: WaitChange[] | undefined;
  return (address, key) => {
    const shown = ctx.state.read<ShownStatus>(statusFile(address));
    if (shown !== undefined) return shown.wait;
    changes ??= ctx.state.lines<WaitChange>('waits.jsonl');
    return changes.findLast(c => c.address === address && c.by === key)?.text;
  };
}
