// roster start が、警告を出した後に待つ所と、w で足りない設定を書いてから起こす流れ（t-c36s）。
// program.ts から出し、偽の castlist で試験に当てる（書いた後に呼び直した startTpm の 1 行で起こす・書けなければ w の無い問いで聞き直す。review-3 の指摘 1）。
import { startTpm } from './command.ts';
import type { Context } from './context.ts';
import { copyLines, writeCopy, type CopyPlan, type SourceLookup } from './shared-config.ts';
import type { LaunchChoice } from './start-launch.ts';

/** startTpm の答え（警告と、起こす 1 行）。 */
export type TpmStart = Awaited<ReturnType<typeof startTpm>>;

/** 待つ所に渡す物。 */
export interface LaunchWait {
  dir: string
  lookup: SourceLookup
  plan: CopyPlan | undefined
  ctx: Context
  start: TpmStart
  /** 書く前に出した警告の行（書いた後の警告と見比べる）。 */
  shown: string[]
  /** 問いを出して答えを待つ（canWrite が false なら w を出さない）。 */
  ask: (canWrite: boolean) => Promise<LaunchChoice>
  /** 書いた設定を読み直した周り。 */
  reload: () => Context
  /** 周りと startTpm の答えから、出す警告の行を作る。 */
  shownOf: (ctx: Context, start: TpmStart) => string[]
  /** 設定を書く（既定は writeCopy。試験は権限に依らず断る関数を渡す。review-4 の指摘 1）。 */
  write?: typeof writeCopy
  /** 1 行を出す（stderr）。 */
  say: (line: string) => void
  now: Date
}

/**
 * 警告の後に待ち、起こす周りと 1 行を返す（やめたら cancel）。plan が在れば書く物を出し、w で書いてから startTpm を呼び直す
 * （castlist の宛先を書いたなら、台帳の確かめ・Product Manager の登録・起こしの印がその 1 行に付く）。呼び直しが投げたら、書いた file を出してから投げ直す。
 * 書けなければ訳を出し、w の無い問いで聞き直す。書いた後の警告に新しい行（台帳の時計のずれなど）があれば、出してもう 1 度待つ（review-3 の指摘 2）。
 */
export async function waitAndCopy(o: LaunchWait): Promise<'cancel' | { ctx: Context, start: TpmStart }> {
  const plan = o.plan;
  if (plan !== undefined) for (const line of copyLines(plan)) o.say(`roster: ${line}`);
  let canWrite = plan !== undefined;
  for (;;) {
    const choice = await o.ask(canWrite);
    if (choice === 'cancel') return 'cancel';
    if (choice === 'launch' || plan === undefined) return { ctx: o.ctx, start: o.start };
    const written = (o.write ?? writeCopy)(o.dir, plan, o.now);
    if (!written.ok) {
      o.say(`roster: 書きませんでした（${written.reason}）。file は元のままです`);
      canWrite = false;
      continue;
    }
    const done = [
      ...(Object.keys(plan.edit.add).length === 0 ? [] : [`足した: ${Object.keys(plan.edit.add).join('・')}`]),
      ...(Object.keys(plan.edit.merge).length === 0 ? [] : [`合わせた: ${Object.keys(plan.edit.merge).join('・')}`]),
      ...(plan.edit.castlist === undefined ? [] : ['castlist の宛先']),
    ];
    o.say(`roster: ${written.file} に書きました（${done.join('・')}）`);
    if (written.git) o.say('roster: この file は git の下にあります（commit するかは自分で決める）');
    const ctx = o.reload();
    let start: TpmStart;
    try {
      start = await startTpm(ctx, o.lookup);
    }
    catch (e) {
      o.say(`roster: file は書きました（${written.file}）`);
      throw e;
    }
    const shown = o.shownOf(ctx, start);
    const before = new Set(o.shown);
    if (shown.some(line => !before.has(line))) {
      for (const line of shown) o.say(line);
      if (await o.ask(false) === 'cancel') return 'cancel';
    }
    return { ctx, start };
  }
}
