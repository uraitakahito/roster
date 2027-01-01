// roster editor …: Managing Editor を起こす（start。HUMAN が打つ）と、Managing Editor の名乗り（AI-141）。
// Managing Editor は HUMAN の直下の常駐 1 人で、文言の方針を持ち、課題のメンバーの頼みで文言を確かめる。
// 起こすのも閉じるのも HUMAN で、roster assign・dismiss・close は Managing Editor を断る（Auditor と同じ。human-direct.ts）。
import { existsSync } from 'node:fs';
import { TpmError } from '../skill-sets.ts';
import type { Command } from 'commander';
import { createContext, type Context } from '../context.ts';
import { modelStatus, ROLES, WAIT } from '../protocol.ts';
import { topTpm, writeRole, type RoleRecord } from '../roster.ts';
import { presentLines, putWait } from '../status.ts';
import { openEditorAskLines } from './editor-desk.ts';
import { startHumanDirect, type StartOptions } from './human-direct.ts';
import { askLine, wordingAllow, wordingGate, wordingList } from './wording.ts';
import { isOpenAsk, readWordingAsks, wordingFiles } from '../wording.ts';

/**
 * Managing Editor を起こす（HUMAN が自分の手で打つ）。名簿に行を書き、居場所を作って、名乗るまで待つ。
 * project に 1 人。もうあれば断る。居場所が消えていれば起こし直す。Codex CLI で起こす設定は断る（human-direct.ts）。
 */
export async function editorStart(ctx: Context, options: StartOptions): Promise<string[]> {
  const { lines } = await startHumanDirect(ctx, 'managing-editor', options, ['この居場所で、文言の方針を Managing Editor にじかに伝える。2 度目からは、先に /clear を打ってから /managing-editor を呼ぶ']);
  return lines;
}

/** 返していない文言の確認の依頼（名乗りで渡す）。無ければ空。 */
function openAsks(ctx: Context): string[] {
  const open = readWordingAsks(ctx).filter(isOpenAsk);
  return open.length === 0 ? [] : [`返していない文言の確認の依頼（${open.length} 件。まだ渡していない物も）:`, ...open.map(a => `  ${askLine(a)}`)];
}

/**
 * Managing Editor が名乗る（roster hello から呼ばれる）。居場所の題と状態を出し、名簿に宛先と時刻を書き、文言の方針の file と知らせの先を返す。
 * TPM メンバーが起きていなくても名乗れる（Managing Editor は TPM メンバーの下に居ない）。
 */
export function editorHello(ctx: Context, record: RoleRecord): string[] {
  // HUMAN が手で起こした居場所のこともあるので、宛先は名乗る時に、自分の居る道具（環境変数の印で選ぶ）に聞く。
  record.address = ctx.ports.here(ctx.env).runtime.self();
  record.helloAt = ctx.now().toISOString();
  const painted = presentLines(ctx, record.address, { title: record.title, color: ROLES[record.role].color, mark: ROLES[record.role].mark, model: modelStatus(record.model, record.effort) });
  putWait(ctx, record.address, WAIT.human('文言の方針・確認の依頼'));
  writeRole(ctx, record);
  const top = topTpm(ctx);
  const { policy } = wordingFiles(ctx.state);
  return [
    `役割: ${ROLES[record.role].label}`,
    `課題の Key: ${record.key}`,
    ...painted,
    `文言の方針の file: ${policy}${existsSync(policy) ? '' : '（まだ無い。HUMAN から方針を受けたら、ここに書く）'}`,
    `知らせの先（組織の上の TPM 側の行）: ${top === undefined ? '無い（起きていない）' : `${ROLES[top.role].label}（${top.address ?? '宛先が無い'}）`}`,
    `自分の宛先: ${record.address}`,
    // 起きていない間に残った頼みと、返していない頼みを渡す（【ask-wording】は起きていない間は送られない。AI-141 の計画の 4 の表）。
    ...openAsks(ctx),
    // 答えていない相談（【ask-editor】）も渡す（AI-141 の段 6）。
    ...((lines: string[]) => lines.length === 0 ? [] : [`答えていない相談（${lines.length} 件。roster report editor-answer --request <番号> で答える）:`, ...lines.map(l => `  ${l}`)])(openEditorAskLines(ctx)),
  ];
}

/** `roster editor` の命令を命令の木に足す。 */
export function registerEditor(program: Command, print: (lines: string[]) => void): void {
  const editor = program.command('editor').description('Managing Editor（HUMAN が起こす。文言の方針を持ち、文言を確かめる）');
  const wording = program.command('wording').description('文言の確認の依頼（Managing Editor が受け、課題のメンバーが roster ask wording で頼む）と、文言の merge 条件');
  wording.command('list').description('文言の確認の依頼の一覧（番号・判定・PR・頼んだメンバー・差分の file）')
    .option('--open', '返していない頼みだけ', false)
    .action((options: { open: boolean }) => print(wordingList(createContext(), options)));
  wording.command('allow <番号>').description('その PR だけ、文言の判定を待たずに merge 条件を満たしたとして通す（Managing Editor は --note、HUMAN は自分の terminal で --human）')
    .option('--human <HUMAN の言葉>', 'HUMAN の言葉の原文（HUMAN の terminal だけ）')
    .option('--note <訳>', '通す訳（Managing Editor だけ）')
    .action((n: string, options: { human?: string, note?: string }) => {
      if (!/^[1-9]\d*$/.test(n)) throw new TpmError('番号は、文言の確認の依頼の番号（1 以上の数）にしてください');
      print(wordingAllow(createContext(), Number(n), options));
    });
  wording.command('gate <on|off|show>').description('文言の merge 条件（merge の前に文言の判定を見るか）を入れる・切る・見る。既定は切れている（Managing Editor は --note、HUMAN は自分の terminal で --human）')
    .option('--human <HUMAN の言葉>', 'HUMAN の言葉の原文（HUMAN の terminal だけ）')
    .option('--note <訳>', '替える訳（Managing Editor だけ）')
    .action((state: string, options: { human?: string, note?: string }) => print(wordingGate(createContext(), state, options)));
  editor.command('start').description('HUMAN が Managing Editor を起こす（居場所を作り、名乗るまで待つ。project に 1 人。Claude Code だけ）')
    .option('--model <model>', 'Managing Editor の model（既定は config.jsonc の managing-editor の欄・$ROSTER_MODEL・役割の既定の順）')
    .option('--effort <effort>', 'Managing Editor の effort（同じ順）')
    .option('--permission-mode <mode>', 'Managing Editor の permission mode（同じ順）')
    .option('--compact-window <トークン数>', 'Managing Editor の自動の圧縮の窓（200000 以上の整数。同じ順で $ROSTER_COMPACT_WINDOW。既定は空で、渡さない）')
    .option('--wait <秒>', '起こした Managing Editor の roster hello を待つ秒（0 なら待たない）', '90')
    .action(async (options: Omit<StartOptions, 'wait'> & { wait: string }) => print(await editorStart(createContext(), { ...options, wait: Number(options.wait) })));
}
