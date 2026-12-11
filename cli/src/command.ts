// 利用者が写して打つ 1 行（cd と claude の命令）を組む。
import { join } from 'node:path';
import { busyMessage, castlistUrl, downMessage, missingCastlistWarning, PM_REF, registerPm, requireUp } from './castlist.ts';
import type { Context } from './context.ts';
import { guardSettings } from './guard.ts';
import { mcpWarning, probeAll, memberServers } from './mcp.ts';
import { memberMcp, type MemberMcp } from './run-role.ts';
import { presentSettingsEnv, resolveSettings } from './settings.ts';
import { shellQuote } from './shell.ts';
import { ASK_LANGUAGE, envName } from './env.ts';
import { skillSetDir, TpmError } from './skill-sets.ts';

/**
 * TPM メンバーの返事の言葉の決まり。起動の 1 行の --append-system-prompt で、大本の指示（毎回の頼みの頭に付く）に足す。
 * 手順書（tpm/SKILL.md の「返事の言葉」）と同じ文にする（command.test.ts が見る）。手順書の 1 行は会話の中に読まれるだけで、
 * 11-27 に直された後も締めの返事が英語に戻ったため（監査 audit-2 の R13・t-jen6）。
 */
export const REPLY_LANGUAGE = '画面への返事は、誰の・何への返事でも日本語で書く。Product Manager の言葉への返事だけでなく、メンバーのメッセージ・システムの知らせ（連携の道具や hook の包みが英語でも）・tool の結果を受けた回も、手を止める前の締めの返事も同じ。英語の語は、命令・file の名・見出し・原文の写しのほかは訳す。';

/**
 * dir に移って TPM メンバーの claude を起こす 1 行を返す。model などは env から resolveSettings('tpm', …) で決める。
 * env に書いてある ROSTER_MODEL などは、1 行の頭（PATH の隣）に写す。`ROSTER_MODEL=… roster start` と 1 回だけ付けた値も、
 * TPM メンバーの環境に入り、roster hello の状態と roster assign で起こすメンバーに効く（profile で export したときと揃う）。
 * core と追加の skill セットを --add-dir で足し、最初の入力は /tpm。--settings で guard（roster guard）の hook を付ける。
 * TPM メンバーが roster を名前だけで打てるように、PATH の頭に roster の folder を足す（メンバーには roster run-role が同じことをする）。
 * PAGETRAY_LANG=ja も足す（置き場の CLI の言語。メンバーには roster run-role が同じ物を渡す。AI-48）。
 * --add-dir は後ろの語もまとめて folder として読むので、最初の入力の前に -- を置く。
 * --append-system-prompt で、Claude Code の大本の指示（system prompt）の後ろに、返事の言葉の 1 文（REPLY_LANGUAGE）を足す。--add-dir の前に置く（後ろに置くと folder として読まれる）。
 * launch は、1 行の頭に足す起こしの印（startTpm が castlist を設定した時に渡す。字のまま足す）。
 * mcp は、設定の mcp 欄から組んだ物（メンバーと同じ。run-role.ts の memberMcp）。file があれば --mcp-config を、deny を settings に足す。--add-dir の前に置く。
 */
export function buildCommand(dir: string, root: string, skillSets: string[], env: NodeJS.ProcessEnv, launch: string[] = [], mcp: MemberMcp = { deny: [] }): string {
  const settings = resolveSettings('tpm', { env });
  const addDirs = ['core', ...skillSets].map(s => skillSetDir(root, s));
  const bin = join(root, 'cli', 'bin');
  const claude = ['claude', '--model', settings.model, '--effort', settings.effort, '--permission-mode', settings.permissionMode, '--settings', guardSettings(join(bin, 'roster'), undefined, mcp.deny), ...(mcp.file === undefined ? [] : ['--mcp-config', mcp.file]), '--append-system-prompt', REPLY_LANGUAGE, '--add-dir', ...addDirs, '--', '/tpm'];
  const assigns = [`PATH=${shellQuote(bin)}:"$PATH"`, `PAGETRAY_LANG=${ASK_LANGUAGE}`, `ARTIFACT_SHELF_LANG=${ASK_LANGUAGE}`, ...presentSettingsEnv(env).map(([name, value]) => `${name}=${shellQuote(value)}`), ...launch];
  return `cd ${shellQuote(dir)} && ${assigns.join(' ')} ${claude.map(shellQuote).join(' ')}`;
}

/**
 * roster start: project（ctx.project）で TPM メンバーを起こす 1 行を返す。castlist を設定していなければ buildCommand の 1 行だけ。
 * 設定していれば、起きているかを見て（止まっていれば 1 行を出さずに、Product Manager が打つ 1 行を添えて止める）、Product Manager を人のセッションとして登録し、
 * 1 行の頭に起こしの印を付ける: 起こしの id（打つたびに uuidgen で作る）・起こした者（Product Manager）・頼んだ model と effort・起こしたばかりの印。
 * warnings は、castlist の時計がずれている時の 1 行（標準出力の 1 行と分けて出す）。
 * alert は、castlist を設定していない時の警告の枠（強めて出す。missingCastlistWarning）。
 * infra は、環境の宣言（infra）が無い時の警告の枠（強めて出す。missingInfraWarning）。
 * mcp は、宣言した MCP の server につながらない時の警告の枠（強めて出す。mcp.ts の mcpWarning）。宣言があれば、TPM メンバーの MCP の設定を状態の folder に書き、1 行に --mcp-config を付ける。
 */
export async function startTpm(ctx: Context): Promise<{ warnings: string[], alert: string[], infra: string[], mcp: string[], line: string }> {
  const settings = resolveSettings('tpm', { env: ctx.env });
  const url = castlistUrl(ctx);
  // MCP の確かめと TPM メンバーの MCP の設定は、1 行を組む直前に（castlist が止まっていて 1 行を出さない時は、待たず・書かない）。
  const withMcp = async (): Promise<{ mcp: string[], tpmMcp: MemberMcp }> => ({ mcp: mcpWarning(ctx.config.mcp, await probeAll(memberServers(ctx.config.mcp).servers, ctx.env)), tpmMcp: memberMcp(ctx.config, ctx.state, 'tpm') });
  if (url === undefined) {
    const { mcp, tpmMcp } = await withMcp();
    return { warnings: [], alert: missingCastlistWarning(ctx), infra: missingInfraWarning(ctx), mcp, line: buildCommand(ctx.project, ctx.root, ctx.skillSets, ctx.env, [], tpmMcp) };
  }
  const done = 'TPM メンバーは起こしていません（起こす 1 行も出していません）。';
  const after = ['打ってから、もう 1 度 roster start を打ってください。'];
  const warnings = await requireUp(ctx, done, after);
  const registered = await registerPm(ctx, url);
  if (registered.kind === 'busy') throw new TpmError(busyMessage(url, done));
  if (registered.kind === 'down') throw new TpmError(downMessage(ctx, url, done, after));
  if (registered.kind === 'refused') throw new TpmError(`castlist（${url}）が Product Manager の登録を断りました（${registered.code}: ${registered.error}）`);
  const launch = [
    `${envName('LAUNCH')}="$(uuidgen)"`,
    `${envName('LAUNCHED_BY')}=${shellQuote(PM_REF)}`,
    `${envName('LAUNCH_MODEL')}=${shellQuote(settings.model)}`,
    `${envName('LAUNCH_EFFORT')}=${shellQuote(settings.effort)}`,
    `${envName('LAUNCH_FRESH')}=1`,
  ];
  const { mcp, tpmMcp } = await withMcp();
  return { warnings, alert: [], infra: missingInfraWarning(ctx), mcp, line: buildCommand(ctx.project, ctx.root, ctx.skillSets, ctx.env, launch, tpmMcp) };
}

const INFRA_RULE = '━'.repeat(40);

/**
 * 合わせた設定に環境の宣言（infra）が 1 つも無い時に、roster start が出す警告の枠（在れば空）。止めはしない。
 * 宣言が無いと、共有の pagetray・NATS・builder を止める命令を guard が止めない（ほかの project で TPM メンバーを起こした時に起きる。AI-61）。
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
    '  （写すかは Product Manager が決める。メンバーは何もしなくてよい。TPM メンバーが伝える）',
    INFRA_RULE,
  ];
}
