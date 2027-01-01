// 利用者が写して打つ 1 行（cd と claude の命令）を組む。
import { join } from 'node:path';
import { busyMessage, castlistUrl, downMessage, missingCastlistWarning, HUMAN_REF, registerHuman, requireUp } from './castlist.ts';
import type { Context } from './context.ts';
import type { RolesConfig } from './config.ts';
import { TPM_PARTY } from './party.ts';
import type { TpmRole } from './protocol.ts';
import { guardSettings } from './guard.ts';
import { mcpWarning, probeAll, memberServers } from './mcp.ts';
import { memberMcp, withOrgDenies, type MemberMcp } from './run-role.ts';
import { orgFileDenies } from './org-adopt.ts';
import { wordingDenies } from './wording.ts';
import { presentSettingsEnv, resolveSettings } from './settings.ts';
import { shellQuote } from './shell.ts';
import { ASK_LANGUAGE, envName } from './env.ts';
import { sharedInfraWarning, type SourceLookup } from './shared-config.ts';
import { skillSetDir, TpmError } from './skill-sets.ts';

/**
 * TPM メンバーの返事の言葉の決まり。起動の 1 行の --append-system-prompt で、大本の指示（毎回の頼みの頭に付く）に足す。
 * 手順書（tpm/SKILL.md の「返事の言葉」）と同じ文にする（command.test.ts が見る）。手順書の 1 行は会話の中に読まれるだけで、
 * 11-27 に直された後も締めの返事が英語に戻ったため（監査 audit-2 の R13・t-jen6）。
 */
export const REPLY_LANGUAGE = '画面への返事は、誰の・何への返事でも日本語で書く。HUMAN の言葉への返事だけでなく、メンバーのメッセージ・システムの知らせ（連携の道具や hook の包みが英語でも）・tool の結果を受けた回も、手を止める前の締めの返事も同じ。英語の語は、命令・file の名・見出し・原文の写しのほかは訳す。';

/**
 * roster start が起こす TPM 側の役（設定の欄 org が真の project なら director、ほかは役 tpm。t-wr54）。役の skill は `/director`・`/tpm`。
 * `/director` は、`/tpm` を読んで従い、食い違う所だけを読み替える。
 */
export const startRole = (config: Pick<RolesConfig, 'org'>): TpmRole => config.org === true ? 'director' : 'tpm';

/** TPM 側の行の名簿の Key（Director は director、Director の無い組織の TPM メンバーは tpm）。 */
export const tpmKey = (role: TpmRole): string => role === 'director' ? 'director' : TPM_PARTY;

/**
 * roster start が起こす TPM 側の役の、HUMAN に見せる名（Director か TPM メンバー。起こす・起こしていないの字に使う。local-6）。
 * particle（を・は など）を渡せば後ろに付ける。英字で終わる名（Director）の後は、文書の書き方に合わせて空白を挟む。
 */
export const tpmSideName = (role: TpmRole, particle = ''): string => {
  const name = role === 'director' ? 'Director' : 'TPM メンバー';
  return particle === '' ? name : `${name}${/[A-Za-z]$/.test(name) ? ' ' : ''}${particle}`;
};

/**
 * dir に移って TPM メンバーの claude を起こす 1 行を返す。model などは env から resolveSettings('tpm', …) で決める。
 * env に書いてある ROSTER_MODEL などは、1 行の頭（PATH の隣）に写す。`ROSTER_MODEL=… roster start` と 1 回だけ付けた値も、
 * TPM メンバーの環境に入り、roster hello の状態と roster assign で起こすメンバーに効く（profile で export したときと揃う）。
 * core と追加の skill セットを --add-dir で足し、最初の入力は役の skill（/tpm か /director）。$ROSTER_KEY・$ROSTER_ROLE に TPM 側の行の Key と役を渡す（名乗りで名簿の行になる。t-wr54）。--settings で guard（roster guard）の hook を付ける。
 * TPM メンバーが roster を名前だけで打てるように、PATH の頭に roster の folder を足す（メンバーには roster run-role が同じことをする）。
 * ARTIFACT_SHELF_LANG=ja・MESSAGE_RECORDS_LANG=ja も足す（置き場とメッセージの記録の CLI の言語。メンバーには roster run-role が同じ物を渡す。AI-48）。
 * --add-dir は後ろの語もまとめて folder として読むので、最初の入力の前に -- を置く。
 * --append-system-prompt で、Claude Code の大本の指示（system prompt）の後ろに、返事の言葉の 1 文（REPLY_LANGUAGE）を足す。--add-dir の前に置く（後ろに置くと folder として読まれる）。
 * launch は、1 行の頭に足す起こしの印（startTpm が castlist を設定した時に渡す。字のまま足す）。
 * mcp は、設定の mcp 欄から組んだ物（メンバーと同じ。run-role.ts の memberMcp）。file があれば --mcp-config を、deny を settings に足す。--add-dir の前に置く。
 */
export function buildCommand(dir: string, root: string, skillSets: string[], env: NodeJS.ProcessEnv, launch: string[] = [], mcp: MemberMcp = { deny: [] }, role: TpmRole = 'tpm'): string {
  const settings = resolveSettings('tpm', { env });
  const addDirs = ['core', ...skillSets].map(s => skillSetDir(root, s));
  const bin = join(root, 'cli', 'bin');
  const claude = ['claude', '--model', settings.model, '--effort', settings.effort, '--permission-mode', settings.permissionMode, '--settings', guardSettings(join(bin, 'roster'), undefined, mcp.deny), ...(mcp.file === undefined ? [] : ['--mcp-config', mcp.file]), '--append-system-prompt', REPLY_LANGUAGE, '--add-dir', ...addDirs, '--', `/${role}`];
  // eslint-disable-next-line no-restricted-syntax -- roster start の 1 行で TPM 側の行の Key と役を渡す（読むのではない）
  const assigns = [`PATH=${shellQuote(bin)}:"$PATH"`, `${envName('KEY')}=${shellQuote(tpmKey(role))}`, `${envName('ROLE')}=${role}`, `ARTIFACT_SHELF_LANG=${ASK_LANGUAGE}`, `MESSAGE_RECORDS_LANG=${ASK_LANGUAGE}`, ...presentSettingsEnv(env).map(([name, value]) => `${name}=${shellQuote(value)}`), ...launch];
  return `cd ${shellQuote(dir)} && ${assigns.join(' ')} ${claude.map(shellQuote).join(' ')}`;
}

/**
 * roster start: project（ctx.project）で TPM 側の行（組織なら Director、無ければ TPM メンバー）を起こす 1 行を返す。castlist を設定していなければ buildCommand の 1 行だけ。
 * 設定していれば、起きているかを見て（止まっていれば 1 行を出さずに、HUMAN が打つ 1 行を添えて止める）、HUMAN を人のセッションとして登録し、
 * 1 行の頭に起こしの印を付ける: 起こしの id（打つたびに uuidgen で作る）・起こした者（HUMAN）・頼んだ model と effort・起こしたばかりの印。
 * warnings は、castlist の時計がずれている時の 1 行（標準出力の 1 行と分けて出す）。
 * alert は、castlist を設定していない時の警告の枠（強めて出す。missingCastlistWarning）。
 * infra は、共有の物の守り（infra の宣言）が足りない・古い時の警告の枠（強めて出す。shared-config.ts の sharedInfraWarning）。lookup は写す元を探した結果（roster start が探して渡す。既定は「見つからない」）。
 * mcp は、宣言した MCP の server につながらない時の警告の枠（強めて出す。mcp.ts の mcpWarning）。宣言があれば、TPM メンバーの MCP の設定を状態の folder に書き、1 行に --mcp-config を付ける。
 */
export async function startTpm(ctx: Context, lookup: SourceLookup = { kind: 'none' }): Promise<{ warnings: string[], alert: string[], infra: string[], mcp: string[], line: string }> {
  const settings = resolveSettings('tpm', { env: ctx.env });
  const url = castlistUrl(ctx);
  // MCP の確かめと TPM メンバーの MCP の設定は、1 行を組む直前に（castlist が止まっていて 1 行を出さない時は、待たず・書かない）。
  const withMcp = async (): Promise<{ mcp: string[], tpmMcp: MemberMcp }> => ({ mcp: mcpWarning(ctx.config.mcp, await probeAll(memberServers(ctx.config.mcp).servers, ctx.env)), tpmMcp: withOrgDenies(memberMcp(ctx.config, ctx.state, 'tpm'), [...orgFileDenies(ctx, undefined), ...wordingDenies(ctx.state, undefined)]) });
  if (url === undefined) {
    const { mcp, tpmMcp } = await withMcp();
    return { warnings: [], alert: missingCastlistWarning(ctx), infra: sharedInfraWarning(ctx, lookup), mcp, line: buildCommand(ctx.project, ctx.root, ctx.skillSets, ctx.env, [], tpmMcp, startRole(ctx.config)) };
  }
  const done = `${tpmSideName(startRole(ctx.config), 'は')}起こしていません（起こす 1 行も出していません）。`;
  const after = ['打ってから、もう 1 度 roster start を打ってください。'];
  const warnings = await requireUp(ctx, done, after);
  const registered = await registerHuman(ctx, url);
  if (registered.kind === 'busy') throw new TpmError(busyMessage(url, done));
  if (registered.kind === 'down') throw new TpmError(downMessage(ctx, url, done, after));
  if (registered.kind === 'refused') throw new TpmError(`castlist（${url}）が HUMAN の登録を断りました（${registered.code}: ${registered.error}）`);
  const launch = [
    `${envName('LAUNCH')}="$(uuidgen)"`,
    `${envName('LAUNCHED_BY')}=${shellQuote(HUMAN_REF)}`,
    `${envName('LAUNCH_MODEL')}=${shellQuote(settings.model)}`,
    `${envName('LAUNCH_EFFORT')}=${shellQuote(settings.effort)}`,
    `${envName('LAUNCH_FRESH')}=1`,
  ];
  const { mcp, tpmMcp } = await withMcp();
  return { warnings, alert: [], infra: sharedInfraWarning(ctx, lookup), mcp, line: buildCommand(ctx.project, ctx.root, ctx.skillSets, ctx.env, launch, tpmMcp, startRole(ctx.config)) };
}
