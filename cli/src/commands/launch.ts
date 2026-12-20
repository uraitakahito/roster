// メンバーを起こす: 名簿に書き、居場所を作って roster run-role を動かし、名乗るまで待つ。起こす前に決める物（設定に書いたメンバーの既定・課題の写し）も持つ。
// roster assign（tpm-side.ts）・roster audit start（audit.ts）・roster ask review（staff.ts の launchStaff。Staff Engineer メンバー）が使う。
import { randomUUID } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { castlistUrl } from '../castlist.ts';
import { readRolesConfig, rolesConfigFile, TRANSPORTS, type Transport } from '../config.ts';
import { LAUNCH_HEAD, type Context } from '../context.ts';
import { modelStatus, ROLES, type RoleName, type RoleSettings } from '../protocol.ts';
import { readRole, writeRole, type RoleRecord } from '../roster.ts';
import { shellQuote } from '../shell.ts';
import { TpmError } from '../skill-sets.ts';
import { forgetStatus, present } from '../status.ts';
import { NoPort } from '../transport/ports.ts';
import type { Port } from '../transport/types.ts';
import { copyIssue, issueTracker } from './issue.ts';

/** 名乗ったかを見る間（ミリ秒）。 */
const HELLO_INTERVAL_MS = 2000;

/**
 * 居場所に色と印（役割の色と絵文字。ROLES の color・mark）を付ける。飾りなので、付けられなくても止めずに 1 行で知らせる
 * （起こしたメンバーはもう動いていて宛先も名簿に書いてあり、名乗るメンバーは名乗りを続ける）。口は、出せる方だけを出す（cmux は色、herdr は印）。
 */
function paint(ctx: Context, address: string, color: string, mark: string): string[] {
  const failed = present(ctx, address, { color, mark });
  return failed === undefined ? [] : [`居場所の色（${color}）・印（${mark}）を付けられなかった: ${failed}`];
}

/**
 * 名指した道具（roster assign --on。設定の transport と同じ名）の、起こす口。名指さなければ undefined（設定の口で起こす）。
 * 口の表に無い道具（設定で選んでいない試験の口）は、表の誤りで止まる。
 */
export function launchPort(ctx: Context, on: string | undefined): Port | undefined {
  if (on === undefined) return undefined;
  if (!(TRANSPORTS as readonly string[]).includes(on)) throw new TpmError(`--on は ${TRANSPORTS.join('・')} のどれかにしてください: ${on}`);
  return ctx.ports.of(`${LAUNCH_HEAD[on as Transport]}:`);
}

/**
 * 隣に起こすメンバー（Staff Engineer メンバー・repo のメンバー）の口: 隣のメンバーの宛先の口（同じ道具の窓に並べる）。
 * 宛先が無い・その頭の口が表に無ければ undefined（設定の口で起こす）。
 */
export function besidePort(ctx: Context, address: string | undefined): Port | undefined {
  if (address === undefined) return undefined;
  try {
    return ctx.ports.of(address);
  }
  catch (e) {
    if (e instanceof NoPort) return undefined;
    throw e;
  }
}

/** 起こしたメンバーが、待った間に名乗らなかった（居場所は作った後。信頼のダイアログなどで閉じたこともある）。 */
export class NotStartedError extends TpmError {}

/**
 * 名簿の行のメンバーを起こす: 名簿に書き、居場所を作って roster run-role を動かし、名乗るまで wait 秒待つ（0 なら待たない）。
 * again は起こし直しか（出す字が変わる）。more は、起こした行と folder の行の後に出す行。roster assign・roster audit start と、Staff Engineer メンバーを起こす launchStaff（staff.ts）が使う。
 * castlist を設定していれば、起こしの id と、起こした者（launchedBy。castlist の付随する id）を名簿に書く（roster run-role がメンバーの環境変数にする）。
 * 状態の folder は symlink を解いて渡す（古い在り処の symlink を通って起きたメンバーが起こすメンバーにも、新しい path を渡す。t-6ydg）。
 * description は題の下に出す説明。色と印は役割の表（ROLES の color・mark）から、宛先を名簿に書いた後に付ける（paint）。
 * port は起こす口（無ければ、設定の transport の口。roster assign --on と、隣に起こすメンバーが名指す）。
 * spawned は、居場所を作って宛先を名簿に書いた直後（名乗りを待つ前）に呼ぶ（起こす時に渡した頼みを、送った記録に残す所。messages.ts の recordLaunchAsk）。
 * 名乗らなかった回にも、頼みは残る（依頼書は名簿の行で渡してある）。spawned が誤りで止まっても、メンバーは起こし、書けなかった事を結果に 1 行出す。
 */
export async function launch(ctx: Context, record: RoleRecord, again: boolean, wait: number, more: string[] = [], launchedBy?: string, description?: string, spawned?: (record: RoleRecord) => void, port: Port = ctx.ports.launch): Promise<string[]> {
  if (castlistUrl(ctx) !== undefined) {
    record.launch = randomUUID();
    if (launchedBy !== undefined) record.launchedBy = launchedBy;
  }
  writeRole(ctx, record);
  const command = [join(ctx.root, 'cli', 'bin', 'roster'), 'run-role', record.key, '--project', ctx.project, '--state', realpathSync(ctx.state.dir)].map(shellQuote).join(' ');
  record.address = port.runtime.launch({ title: record.title, name: record.key, cwd: record.cwd, command, ...(description === undefined ? {} : { description }) });
  // 新しい居場所は、まだ何も見せていない（宛先が前の居場所と同じ字でも、前の字を名簿に出さない）。
  forgetStatus(ctx, record.address);
  writeRole(ctx, record);
  // 記録を書けなくても、メンバーは起こしてある（止めない）。書けなかった事は、結果に 1 行出す（黙って捨てない）。
  const unrecorded: string[] = [];
  try {
    spawned?.(record);
  }
  catch (e) {
    unrecorded.push(`起こす時に渡した頼みを、送った記録に残せなかった（メンバーは起こした。その返事は、返事の先を持たない）: ${e instanceof Error ? e.message : String(e)}`);
  }
  const head = [`${again ? '起こし直した' : '起こした'}: ${record.title}（${record.address}・${modelStatus(record.model, record.effort)}）`, `folder: ${record.cwd}`, ...more, ...paint(ctx, record.address, ROLES[record.role].color, ROLES[record.role].mark), ...unrecorded];
  if (wait === 0) return [...head, '名乗り（roster hello）は待っていない'];
  for (let waited = 0; waited < wait * 1000; waited += HELLO_INTERVAL_MS) {
    if (readRole(ctx, record.key)?.helloAt !== undefined) return [...head, '名乗った（roster hello が来た）'];
    await ctx.sleep(HELLO_INTERVAL_MS);
  }
  if (readRole(ctx, record.key)?.helloAt !== undefined) return [...head, '名乗った（roster hello が来た）'];
  throw new NotStartedError(notStarted(ctx, record, wait));
}

/**
 * 設定に書いたメンバーの既定。欄ごとに、メンバーを起こす folder（--cwd）の設定が先、次に project の folder の設定。
 * 直下の folder の設定どうしは合わせない（メンバーは 1 人で値は 1 つなので、起こす folder で決める）。
 */
export function roleDefaults(ctx: Context, role: RoleName, cwd: string): Partial<RoleSettings> {
  const dir = resolve(cwd);
  const here = dir === ctx.project ? {} : readRolesConfig(rolesConfigFile(dir)).roles[role];
  return { ...ctx.config.roles[role], ...here };
}

/**
 * 課題の写し（名簿に書く欄）。読める形の Key なら写しを置いて URL を、--no-issue-copy ならその訳を返す。読める形でなければ空。
 * 前の写しの欄は、どちらかに上書きするため両方を返す（undefined は消す）。
 */
export async function issueCopy(ctx: Context, issueKey: string, roleKey: string, skip: string | undefined): Promise<Pick<RoleRecord, 'issuePage' | 'issueCopySkipped'>> {
  if (issueTracker(ctx, issueKey) === undefined) return {};
  if (skip !== undefined) {
    if (skip.trim() === '') throw new TpmError('--no-issue-copy には、写しを作らずに振る訳を書いてください');
    return { issuePage: undefined, issueCopySkipped: skip };
  }
  return { issuePage: await copyIssue(ctx, issueKey, roleKey), issueCopySkipped: undefined };
}

/** 名乗らなかった訳を画面から読む。信頼のダイアログと命令の誤りは、居場所を閉じてから知らせる。ほかは居場所を閉じず、起こした命令が終わっているかを添える。 */
function notStarted(ctx: Context, record: RoleRecord, waited: number): string {
  const address = record.address ?? '';
  const runtime = ctx.ports.of(address).runtime;
  const screen = runtime.read(address);
  const head = `${record.title}（${address}）が ${waited} 秒たっても名乗りません。`;
  const closeWorkspace = (): void => {
    runtime.stop(address);
    forgetStatus(ctx, address);
    delete record.address;
    writeRole(ctx, record);
  };
  if (/Adding a new directory|trust/i.test(screen)) {
    closeWorkspace();
    return `${head}信頼のダイアログで止まっていたので、Yes は押さずに閉じました。${record.cwd} と ${ctx.root} で 1 度 Claude Code を対話で起こして信頼するよう、Product Manager に頼んでください。`;
  }
  if (/Unknown command/i.test(screen)) {
    closeWorkspace();
    return `${head}最初の入力 ${ROLES[record.role].prompt} が Unknown command でした（skill セットの folder の誤り）。閉じました。`;
  }
  // 起こした命令がもう終わっている居場所（herdr の終わった terminal。画面は読める）を、残っていると言わない（名簿は「消えた」と出す）。宛先は残す（画面を読み直せる。片付けは roster close）。
  // 道具が答えなくても、読めた画面の終わりは出す（名乗らない訳を探す時は、道具が重い時が多い）。
  let where: string;
  try {
    where = runtime.alive(address) ? '居場所は残してあります。' : `居場所で起こした命令は、もう終わっています（名簿には「消えた」と出る。片付けは roster close ${record.key}）。`;
  }
  catch (error) {
    if (!(error instanceof TpmError)) throw error;
    where = `居場所が残っているか分かりません（道具が答えない: ${error.message.split('\n')[0]}）。`;
  }
  return `${head}${where}画面の終わり:\n${screen.trimEnd().split('\n').slice(-12).join('\n')}`;
}
