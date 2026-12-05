// 利用者が写して打つ 1 行（cd と claude の命令）を組む。
import { join } from 'node:path';
import { busyMessage, castlistUrl, downMessage, missingCastlistWarning, PM_REF, registerPm, requireUp } from './castlist.ts';
import type { Context } from './context.ts';
import { guardSettings } from './guard.ts';
import { mcpWarning, probeAll, seatServers } from './mcp.ts';
import { seatMcp, type SeatMcp } from './run-role.ts';
import { presentSettingsEnv, resolveSettings } from './settings.ts';
import { shellQuote } from './shell.ts';
import { ASK_LANGUAGE, envName } from './env.ts';
import { skillSetDir, TpmError } from './skill-sets.ts';

/**
 * TPM 担当の返事の言葉の決まり。起動の 1 行の --append-system-prompt で、大本の指示（毎回の頼みの頭に付く）に足す。
 * 手順書（tpm/SKILL.md の「返事の言葉」）と同じ文にする（command.test.ts が見る）。手順書の 1 行は会話の中に読まれるだけで、
 * 11-27 に直された後も締めの返事が英語に戻ったため（監査 audit-2 の R13・t-jen6）。
 */
export const REPLY_LANGUAGE = '画面への返事は、誰の・何への返事でも日本語で書く。Product Manager の言葉への返事だけでなく、担当のメッセージ・システムの知らせ（連携の道具や hook の包みが英語でも）・tool の結果を受けた回も、手を止める前の締めの返事も同じ。英語の語は、命令・file の名・見出し・原文の写しのほかは訳す。';

/** 起こしの印の id の場所（1 行では "$(uuidgen)"、roster start が起こす時は crypto.randomUUID() の値になる）。 */
export const NEW_LAUNCH_ID: unique symbol = Symbol('起こしの id');

/** 環境変数の名と値（値が NEW_LAUNCH_ID なら、起こすたびに作る id）。 */
export type Assign = [string, string | typeof NEW_LAUNCH_ID];

/**
 * TPM 担当を起こす形。1 行に書く道（formatLaunch）と、roster start が claude を起こす道（start-launch.ts の runTpm）は、どちらもこれを使う
 * （同じ引数で起きる。guard の hook は args の --settings の字で渡し、file を挟まない）。
 * bin は PATH の頭に足す folder、assigns は PATH のほかに足す環境変数（書く順）、args は claude の後ろの引数。
 */
export interface TpmLaunch {
  cwd: string
  bin: string
  assigns: Assign[]
  args: string[]
}

/**
 * dir に移って TPM 担当の claude を起こす形を返す。model などは env から resolveSettings('tpm', …) で決める。
 * env に書いてある ROSTER_MODEL などは、環境変数（1 行では頭の PATH の隣）に写す。`ROSTER_MODEL=… roster start` と 1 回だけ付けた値も、
 * TPM 担当の環境に入り、roster hello の状態と roster assign で起こす担当に効く（profile で export したときと揃う）。
 * core と追加の skill セットを --add-dir で足し、最初の入力は /tpm。--settings で guard（roster guard）の hook を付ける。
 * TPM 担当が roster を名前だけで打てるように、PATH の頭に roster の folder を足す（担当には roster run-role が同じことをする）。
 * PAGETRAY_LANG=ja も足す（置き場の CLI の言語。担当には roster run-role が同じ物を渡す。AI-48）。
 * --add-dir は後ろの語もまとめて folder として読むので、最初の入力の前に -- を置く。
 * --append-system-prompt で、Claude Code の大本の指示（system prompt）の後ろに、返事の言葉の 1 文（REPLY_LANGUAGE）を足す。--add-dir の前に置く（後ろに置くと folder として読まれる）。
 * launch は、環境変数の後ろに足す起こしの印（startTpm が castlist を設定した時に渡す）。
 * mcp は、設定の mcp 欄から組んだ物（担当の席と同じ。run-role.ts の seatMcp）。file があれば --mcp-config を、deny を settings に足す。--add-dir の前に置く。
 */
export function tpmLaunch(dir: string, root: string, skillSets: string[], env: NodeJS.ProcessEnv, launch: Assign[] = [], mcp: SeatMcp = { deny: [] }): TpmLaunch {
  const settings = resolveSettings('tpm', { env });
  const addDirs = ['core', ...skillSets].map(s => skillSetDir(root, s));
  const bin = join(root, 'cli', 'bin');
  const args = ['--model', settings.model, '--effort', settings.effort, '--permission-mode', settings.permissionMode, '--settings', guardSettings(join(bin, 'roster'), undefined, mcp.deny), ...(mcp.file === undefined ? [] : ['--mcp-config', mcp.file]), '--append-system-prompt', REPLY_LANGUAGE, '--add-dir', ...addDirs, '--', '/tpm'];
  const assigns: Assign[] = [['PAGETRAY_LANG', ASK_LANGUAGE], ['ARTIFACT_SHELF_LANG', ASK_LANGUAGE], ...presentSettingsEnv(env), ...launch];
  return { cwd: dir, bin, assigns, args };
}

/** 起こす形を、利用者が打つ 1 行（cd と claude の命令）に書く。PATH は打つ shell の $PATH の頭に足し、起こしの id は打つたびに uuidgen で作る。 */
export function formatLaunch(l: TpmLaunch): string {
  const assigns = [`PATH=${shellQuote(l.bin)}:"$PATH"`, ...l.assigns.map(([name, value]) => value === NEW_LAUNCH_ID ? `${name}="$(uuidgen)"` : `${name}=${shellQuote(value)}`)];
  return `cd ${shellQuote(l.cwd)} && ${assigns.join(' ')} ${['claude', ...l.args].map(shellQuote).join(' ')}`;
}

/** dir に移って TPM 担当の claude を起こす 1 行（formatLaunch(tpmLaunch(…))）。 */
export function buildCommand(dir: string, root: string, skillSets: string[], env: NodeJS.ProcessEnv, launch: Assign[] = [], mcp: SeatMcp = { deny: [] }): string {
  return formatLaunch(tpmLaunch(dir, root, skillSets, env, launch, mcp));
}

/**
 * roster start: project（ctx.project）で TPM 担当を起こす形（launch）と、それを書いた 1 行（line）を返す。castlist を設定していなければ起こしの印は無い。
 * 設定していれば、起きているかを見て（止まっていれば起こさず・1 行も出さずに、Product Manager が打つ 1 行を添えて止める）、Product Manager を人のアクターとして登録し、
 * 起こしの印を付ける: 起こしの id（起こすたびに作る。1 行では uuidgen）・起こした者（Product Manager）・頼んだ model と effort・起こしたばかりの印。
 * warnings は、castlist の時計がずれている時の 1 行（標準出力の 1 行と分けて出す）。
 * alert は、castlist を設定していない時の警告の枠（強めて出す。missingCastlistWarning）。
 * infra は、環境の宣言（infra）が無い時の警告の枠（強めて出す。missingInfraWarning）。
 * mcp は、宣言した MCP の server につながらない時の警告の枠（強めて出す。mcp.ts の mcpWarning）。宣言があれば、TPM 担当の MCP の設定を状態の folder に書き、1 行に --mcp-config を付ける。
 */
export async function startTpm(ctx: Context): Promise<StartTpm> {
  const settings = resolveSettings('tpm', { env: ctx.env });
  const url = castlistUrl(ctx);
  // MCP の確かめと TPM 担当の MCP の設定は、1 行を組む直前に（castlist が止まっていて 1 行を出さない時は、待たず・書かない）。
  const withMcp = async (): Promise<{ mcp: string[], tpmMcp: SeatMcp }> => ({ mcp: mcpWarning(ctx.config.mcp, await probeAll(seatServers(ctx.config.mcp).servers, ctx.env)), tpmMcp: seatMcp(ctx.config, ctx.state, 'tpm') });
  if (url === undefined) {
    const { mcp, tpmMcp } = await withMcp();
    return withLine({ warnings: [], alert: missingCastlistWarning(ctx), infra: missingInfraWarning(ctx), mcp, launch: tpmLaunch(ctx.project, ctx.root, ctx.skillSets, ctx.env, [], tpmMcp) });
  }
  const done = 'TPM 担当は起こしていません（起こす 1 行も出していません）。';
  const after = ['打ってから、もう 1 度 roster start を打ってください。'];
  const warnings = await requireUp(ctx, done, after);
  const registered = await registerPm(ctx, url);
  if (registered.kind === 'busy') throw new TpmError(busyMessage(url, done));
  if (registered.kind === 'down') throw new TpmError(downMessage(ctx, url, done, after));
  if (registered.kind === 'refused') throw new TpmError(`castlist（${url}）が Product Manager の登録を断りました（${registered.code}: ${registered.error}）`);
  const marks: Assign[] = [
    [envName('LAUNCH'), NEW_LAUNCH_ID],
    [envName('LAUNCHED_BY'), PM_REF],
    [envName('LAUNCH_MODEL'), settings.model],
    [envName('LAUNCH_EFFORT'), settings.effort],
    [envName('LAUNCH_FRESH'), '1'],
  ];
  const { mcp, tpmMcp } = await withMcp();
  return withLine({ warnings, alert: [], infra: missingInfraWarning(ctx), mcp, launch: tpmLaunch(ctx.project, ctx.root, ctx.skillSets, ctx.env, marks, tpmMcp) });
}

/** startTpm の返り。 */
export interface StartTpm {
  warnings: string[]
  alert: string[]
  infra: string[]
  mcp: string[]
  launch: TpmLaunch
  line: string
}

const withLine = (r: Omit<StartTpm, 'line'>): StartTpm => ({ ...r, line: formatLaunch(r.launch) });

const INFRA_RULE = '━'.repeat(40);

/**
 * 合わせた設定に環境の宣言（infra）が 1 つも無い時に、roster start が出す警告の枠（在れば空）。止めはしない。
 * 宣言が無いと、共有の pagetray・NATS・builder を止める命令を guard が止めない（ほかの project で TPM 担当を起こした時に起きる。AI-61）。
 * ほかの project の設定は書かない（写すかは Product Manager が決める）。
 */
export function missingInfraWarning(ctx: Pick<Context, 'config'>): string[] {
  if (Object.keys(ctx.config.infra).length > 0) return [];
  return [
    INFRA_RULE,
    '⚠ 警告: この project の設定に、環境の宣言（infra）がありません',
    `  ${ctx.config.sources[0]?.file ?? '.claude/roles/config.jsonc'} と、集める folder（folders。無ければ直下）の設定のどれにも infra が無いので、`,
    '  共有の pagetray・NATS・builder などを止める命令を、guard が止めません。',
    '  roster の repo の .claude/roles/config.jsonc の infra を写す（docs の運用の「ほかの project で使う」）。',
    '  （写すかは Product Manager が決める。担当は何もしなくてよい。TPM 担当が伝える）',
    INFRA_RULE,
  ];
}
