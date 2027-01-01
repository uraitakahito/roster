// roster infra …: インフラの環境の宣言と承認を見る・書く。roster guard: hook から呼ばれる guard。
import { heavyGuard } from '../heavy-guard.ts';
import { touchesProtected } from '../mcp.ts';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { OWN_LABEL, OWNER_GUARDS, skippedWarnings } from '../config.ts';
import { findOrg } from '../org.ts';
import { composeWithOrg, orgWarnings } from '../org-infra.ts';
import { isOrgOwnerDevops, orgFiles, orgWriteReason, touchesGuarded, touchesOrgFiles, writesGuarded, writesOrgFiles } from '../org-adopt.ts';
import { editorSubagentVerdict, guardedWording, wordingWriteReason, writesWording } from '../wording.ts';
import { projectStateDirsIn, State } from '../state.ts';
import type { Context } from '../context.ts';
import { recordBlenderMcpCall, recordGuardStop, recordReviewGuardHit } from '../evidence.ts';
import { blenderListening, blenderMcpCall, judgeBlenderMcp, LSOF_ARGS, LSOF_TIMEOUT_MS } from '../guard-blender-mcp.ts';
import { commandOf, foreignOwner, foreignTouches, judge, judgeEnv, judgeMcp, judgeWrite, OWNER_REFUSES, readApprovals, removeApproval, writeApproval, writeLabel, writeOf, type Verdict, type WriteCall, type Who } from '../guard.ts';
import { isTpmRole, type Cli } from '../protocol.ts';
import { markCodexHook } from '../codex.ts';
import { allRoles, requireTpmSide } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { castlistGuard } from './castlist.ts';
import { mailGuard, settleWaiter } from './mail.ts';
import { outboundGuard } from '../outbound.ts';
import { signatureGuard } from '../signature.ts';
import { outboundToolGuard } from '../outbound-tools.ts';
import { pagesDir } from './store.ts';
import { ledgerDir } from '../incidents.ts';
import { checkReviewCommand } from '../review-guard.ts';
import { DEPENDABOT_SCANNER, judgeDependabotScanner } from '../dependabot/scanner-guard.ts';
import { agentTypeOf, FIGURE_FIXER, judgeFigureFixer } from '../figure/fixer-guard.ts';
import { judgeShipReader, SHIP_READER } from '../ship/reader-guard.ts';
import { judgeForkAgent } from '../fork-agent-guard.ts';
import { keyOf, roleOf, rowKeyOf, tpmRoleOf } from '../self.ts';

const GUARD_LABEL = { 'free': '自由', 'tpm': 'TPM に相談（DevOps Engineer メンバーだけ）', 'human': 'HUMAN の承認（DevOps Engineer メンバーだけ）', 'human-only': 'HUMAN だけ（どのメンバーも打てない）' } as const;

/** 手を打つ者: 役と、打った project の folder の名（持ち主の欄と比べる。t-sgnw）。 */
export const whoOf = (ctx: Pick<Context, 'env' | 'project'>): Who => ({ role: roleOf(ctx.env), project: basename(ctx.project) });

/** 持ち主でない手の記録（段 1 の間だけ書いた。打った project の状態の folder。断る形では書かない。t-sgnw）。 */
export const OWNER_GUARD_LOG = 'owner-guard.jsonl';

/** 持ち主でない手の記録 1 行。 */
export interface OwnerHit {
  at: string
  env: string
  owner: string
  project: string
  role: string | undefined
  key: string | undefined
  command: string
  /** 当たった所: hook（guard）か roster infra run。 */
  via: 'guard' | 'infra run'
}

/** 持ち主でない手を記録する（段 1 は断らないので、ここで残した。断る形（OWNER_REFUSES）では何もしない）。書けなくても命令は止めない。 */
function recordOwnerHits(ctx: Context, hits: { env: string, owner: string }[], command: string, via: OwnerHit['via']): void {
  if (OWNER_REFUSES || hits.length === 0) return;
  try {
    const at = ctx.now().toISOString();
    for (const { env, owner } of hits) {
      const line: OwnerHit = { at, env, owner, project: basename(ctx.project), role: roleOf(ctx.env), key: rowKeyOf(ctx.env), command, via };
      ctx.state.append(OWNER_GUARD_LOG, line);
    }
  }
  catch (e) {
    process.stderr.write(`roster: ${OWNER_GUARD_LOG} に書けませんでした（命令は通します）: ${e instanceof Error ? e.message : String(e)}\n`);
  }
}

/** 同じ手を hook と roster infra run の両方で記録した時に 1 件と数える長さ。 */
const SAME_HAND_MS = 5_000;

/**
 * 持ち主が owner の環境への、持ち主でない手の記録を、どの project の状態の folder からも読む（roster infra list が出す）。
 * hook と roster infra run の両方で当たった 1 つの手は、同じ Key・同じ環境・5 秒の内なら 1 件に数える。
 */
export function ownerHitsFor(ctx: Pick<Context, 'state'>, owner: string): OwnerHit[] {
  const lines = projectStateDirsIn(dirname(ctx.state.dir))
    .flatMap(dir => new State(dir).lines<OwnerHit>(OWNER_GUARD_LOG))
    .filter(h => h.owner === owner)
    .sort((a, b) => a.at.localeCompare(b.at));
  const kept: OwnerHit[] = [];
  for (const h of lines) {
    const same = kept.some(k => k.project === h.project && k.key === h.key && k.env === h.env && Math.abs(Date.parse(h.at) - Date.parse(k.at)) <= SAME_HAND_MS);
    if (!same) kept.push(h);
  }
  return kept;
}

/** 一覧の 1 行に添える持ち主の字。 */
function ownerText(ctx: Context, name: string, hits: OwnerHit[]): string {
  const env = ctx.config.infra[name]!;
  const ignored = (env.ownerIgnored ?? []).map(i => `（${i.from} の宣言の持ち主 ${i.owner} は読まない）`).join('');
  if (env.owner === undefined) return ignored === '' ? '' : `  持ち主: 欄なし（この project の DevOps が打てる）${ignored}`;
  const inert = OWNER_GUARDS.includes(env.guard) ? '' : '（この手続きでは効かない）';
  const mine = hits.filter(h => h.env === name);
  const last = mine.at(-1);
  const seen = last === undefined ? '' : `  持ち主でない手: ${mine.length} 件（最後 ${last.at}・${last.project}）`;
  return `  持ち主: ${env.owner}${inert}${ignored}${seen}`;
}

function requireEnv(ctx: Context, name: string) {
  const env = ctx.config.infra[name];
  if (env === undefined) throw new TpmError(`設定の infra に環境がありません: ${name}（roster infra list で見る）`);
  return env;
}

/** 承認を書いてよいのは TPM メンバーだけ（HUMAN が決めた後に書く）。 */
const requireApprover = (ctx: Context, command: string): void => requireTpmSide(ctx, command, '承認を書くのは TPM メンバーです（HUMAN が決めた後）。メンバーは roster ask human で頼んでください');

/** 設定にある環境と手続き、「HUMAN の承認」の環境なら今の承認を並べる（`roster infra list`）。 */
export function infraList(ctx: Context): string[] {
  const names = Object.keys(ctx.config.infra);
  // folders に書いたのに設定が無いので読み飛ばした folder（その folder の宣言は入っていない。t-3sew）。
  const skipped = [...orgWarnings(ctx.config), ...skippedWarnings(ctx.config)];
  if (names.length === 0) return [...skipped, '環境の宣言は無い（設定の infra に書く）'];
  const approvals = readApprovals(ctx.state, ctx.config.infra, ctx.project);
  // 持ち主がこの project の環境への、ほかの project の手（断る前の段 1 の間の記録）。
  const hits = ownerHitsFor(ctx, basename(ctx.project));
  const hitLines = hits.length === 0 ? [] : [`持ち主がこの project（${basename(ctx.project)}）の環境への、ほかの project の DevOps の手（断る前の段 1 の間の記録。${OWNER_GUARD_LOG}）: ${hits.length} 件`, ...hits.map(h => `  ${h.at}  ${h.env}  ${h.project}  ${h.key ?? '-'}  ${h.via}  ${h.command}`)];
  return [...skipped, ...names.map((name) => {
    const env = requireEnv(ctx, name);
    const approval = approvals[name];
    const open = approval !== undefined && ctx.now().getTime() < Date.parse(approval.until);
    const state = env.guard !== 'human' ? '' : open ? `  承認あり（${approval.until} まで${approval.note ? `・${approval.note}` : ''}）` : '  承認なし';
    // 直下の folder の設定の宣言なら、どの設定かを添える。
    const from = (env.from ?? []).some(f => f !== OWN_LABEL) ? `  宣言: ${(env.from ?? []).join('・')}` : '';
    return `- ${name}  ${GUARD_LABEL[env.guard]}${state}${ownerText(ctx, name, hits)}  match: ${env.match.map(m => JSON.stringify(m)).join(' ')}${from}`;
  }), ...hitLines];
}

/**
 * 承認を書く班（班の project の folder の名）。無ければ打った者の班。ほかの班を名指せるのは Director と HUMAN の terminal（行の無い session）だけで、
 * 部下の TPM メンバーは自分の班だけ（t-wr54）。名指した班の設定（その班の TPM 側の行の team）の宣言で、環境を確かめる。
 */
function approveTeam(ctx: Context, team: string | undefined, command: string): Context {
  const own = basename(ctx.project);
  if (team === undefined || team === own) return ctx;
  if (tpmRoleOf(ctx.env) === 'tpm') throw new TpmError(`${command} --team ${team}: 部下の TPM メンバーは、自分の班（${own}）の承認だけを書けます。ほかの班の承認は、roster ask director で Director に頼んでください`);
  const row = allRoles(ctx).find(r => isTpmRole(r.role) && r.team !== undefined && basename(r.team) === team);
  if (row?.team === undefined) throw new TpmError(`班 ${team} が見つかりません（組織の名簿に、その班の TPM 側の行がありません）`);
  return { ...ctx, project: row.team, config: composeWithOrg(row.team, ctx.state, ctx.env) };
}

/** 「HUMAN の承認」の環境に、minutes 分だけ効く承認を書く（`roster infra approve`）。TPM 側だけが打てる。team は承認を書く班（approveTeam）。 */
export function infraApprove(ctx: Context, name: string, options: { minutes: number, note?: string, team?: string }): string[] {
  requireApprover(ctx, 'roster infra approve');
  ctx = approveTeam(ctx, options.team, 'roster infra approve');
  const guardOf = requireEnv(ctx, name).guard;
  if (guardOf === 'human-only') throw new TpmError(`環境 ${name} の手は HUMAN だけのものなので、承認を書いてもメンバーは打てません（HUMAN が自分の terminal で直に打つ）`);
  if (guardOf !== 'human') throw new TpmError(`環境 ${name} の手続きは「HUMAN の承認」ではないので、承認は要りません`);
  if (!Number.isFinite(options.minutes) || options.minutes <= 0) throw new TpmError('--minutes は 1 以上の数にしてください');
  const until = new Date(ctx.now().getTime() + options.minutes * 60_000).toISOString();
  writeApproval(ctx.state, ctx.project, name, { until, ...(options.note === undefined ? {} : { note: options.note }) });
  return [`承認を書いた: ${name}（班 ${basename(ctx.project)}・${until} まで）`];
}

/** 環境の承認を、切れる前に消す（`roster infra revoke`）。TPM メンバーだけが打てる。 */
export function infraRevoke(ctx: Context, name: string, options: { team?: string } = {}): string[] {
  requireApprover(ctx, 'roster infra revoke');
  ctx = approveTeam(ctx, options.team, 'roster infra revoke');
  requireEnv(ctx, name);
  removeApproval(ctx.state, ctx.project, name);
  return [`承認を消した: ${name}`];
}

/**
 * 環境の名前を名指して命令を打ち、打った記録を infra.jsonl に残す。match に当たらない命令も、同じ手続きで見る。
 * at は記録に書いた時刻（four-keys に送るデプロイの id と動き始めた時に使う。four-keys.ts の startedOf）。
 * 子の標準出力と標準エラーは、分けたまま・字を削らずに返す（呼ぶ側がそれぞれの口へ出す。`> file` で受ける JSON に、標準エラーの進みの行が混ざらないように。local-67）。
 */
export function infraRun(ctx: Context, name: string, command: string[]): { stdout: string, stderr: string, status: number, at: string } {
  const env = requireEnv(ctx, name);
  if (command.length === 0) throw new TpmError('-- の後に、打つ命令を書いてください');
  const who = whoOf(ctx);
  const verdict = judgeEnv(name, env, who, readApprovals(ctx.state, ctx.config.infra, ctx.project)[name], ctx.now());
  if (!verdict.allow) throw new TpmError(verdict.reason);
  const owner = foreignOwner(env, who);
  if (owner !== undefined) recordOwnerHits(ctx, [{ env: name, owner }], command.join(' '), 'infra run');
  const [cmd = '', ...args] = command;
  const r = ctx.exec(cmd, args);
  const at = ctx.now().toISOString();
  ctx.state.append('infra.jsonl', { at, env: name, role: roleOf(ctx.env), key: rowKeyOf(ctx.env), command, status: r.status });
  return { stdout: r.stdout, stderr: r.stderr, status: r.status, at };
}

/**
 * hook の標準入力を読んで決める。shell の命令を動かす道具（Bash・Monitor）と、file を書き替える道具のほかは通す。止めた命令は guard.jsonl に残す。
 * shell の命令（Bash・Monitor）は、手続きと道具の直打ちを見て通す物を、続けて castlist の分（castlistGuard。設定が無ければ何もしない）と、
 * メッセージの分（mailGuard。subagent の中からの送る命令と、同じ返答の中で渡した物がある時の送る命令）で見る。
 * place は、メンバーの場所（hook の process の作業 folder。試験は作り物の folder を渡す）。
 */
export async function guard(ctx: Context, stdin: string, cli?: Cli, place: string = process.cwd()): Promise<Verdict> {
  if (cli === 'codex') {
    // Codex CLI の会話で guard の hook が動いた印（roster hello が、印の無い Codex CLI を名乗らせない。AI-82）。
    const sid = (JSON.parse(stdin) as { session_id?: unknown }).session_id;
    if (typeof sid === 'string' && sid !== '') markCodexHook(ctx.state, sid, ctx.now().toISOString());
  }
  // Managing Editor の居場所のサブエージェントは、shell と書く道具を全て使わない（agent type に依らず agent_id で見分ける。AI-141 の段 3）。
  const editorSub = editorSubagentVerdict(roleOf(ctx.env), stdin);
  if (editorSub !== undefined) {
    recordGuardStop(ctx, (JSON.parse(stdin) as { tool_name: string }).tool_name, editorSub.reason);
    return editorSub;
  }
  // 読むだけのメンバーが MCP の道具を使わない決まり（judgeMcp）は、今までどおり Codex CLI のメンバーにだけ当てる（Claude Code のメンバーの hook が
  // MCP の道具を見るのは、t-24xf で入力を当てるため。決まりを広げない）。止める時は、入力の当てより先に止める。
  const mcp = cli === 'codex' ? judgeMcp(stdin, roleOf(ctx.env)) : undefined;
  if (mcp?.allow === false) {
    recordGuardStop(ctx, (JSON.parse(stdin) as { tool_name: string }).tool_name, mcp.reason);
    return mcp;
  }
  // blender の MCP の呼び（HUMAN の画面の Blender に code を流す。AI-136）: 待ち受けの確かめと code の照らし（guard-blender-mcp.ts）。入力の当てより先に見る。
  const blender = blenderMcpCall(stdin);
  if (blender !== undefined) {
    const verdict = judgeBlenderMcp(blender, blenderListening(ctx.exec('lsof', LSOF_ARGS, { timeout: LSOF_TIMEOUT_MS })), findOrg(ctx.project), keyOf(ctx.env));
    recordBlenderMcpCall(ctx, blender, verdict.allow);
    if (!verdict.allow) {
      recordGuardStop(ctx, `mcp__blender__${blender.tool}`, verdict.reason);
      return verdict;
    }
  }
  // MCP の道具と、入力の字を外へ出す道具（SendMessage・remote の Agent など）の入力を、ローカルの課題に照らす（outbound-tools.ts。t-24xf）。
  // judgeMcp の allow の返りより前に置く（後ろでは、MCP の道具が当てに届かない）。
  const tool = await outboundToolGuard(ctx, stdin, Object.keys(ctx.config.mcp));
  if (tool !== undefined) {
    if (!tool.allow) recordGuardStop(ctx, (JSON.parse(stdin) as { tool_name: string }).tool_name, tool.reason);
    return tool;
  }
  if (mcp !== undefined) return mcp;
  const write = writeOf(stdin);
  // 書く道具（Edit・Write・Codex CLI の apply_patch）の書く先が組織の守りの file なら、持ち主の DevOps のほかは止める（Codex CLI には permissions.deny が効かない。local-13 の review-9 の指摘 1）。
  const orgWrite = write === undefined ? undefined : orgWriteVerdict(ctx, write);
  if (orgWrite !== undefined) {
    recordGuardStop(ctx, writeLabel(write!), orgWrite.reason);
    return orgWrite;
  }
  // 文言の方針の folder への書く道具の手: Managing Editor の主の会話は、読むだけの守りの例外として通す。ほかは止める（Codex CLI の apply_patch も。AI-141 の段 2）。
  const wording = write === undefined ? undefined : writesGuarded(write.paths, write.cwd, guardedWording(ctx.state));
  if (write !== undefined && wording !== undefined) {
    if (writesWording(roleOf(ctx.env), stdin) && write.unreadable !== true && write.paths.every(p => writesGuarded([p], write.cwd, guardedWording(ctx.state)) !== undefined)) return { allow: true };
    if (!writesWording(roleOf(ctx.env), stdin)) {
      const reason = wordingWriteReason(wording);
      recordGuardStop(ctx, writeLabel(write), reason);
      return { allow: false, reason };
    }
  }
  if (write !== undefined) {
    const verdict = judgeWrite(write, roleOf(ctx.env), [
      { name: 'project の folder', dir: ctx.project },
      { name: '状態の folder', dir: ctx.state.dir },
      { name: 'ページの控えの folder', dir: pagesDir(ctx.env) },
      // 台帳（ledger/）と、ほかの project の状態の folder は、状態の folder の外（親の下）にあるので、親を名指す
      // （Auditor が件や、ほかの project の記録・古い台帳を Edit・Write で書き替えないように。AI-61）。
      { name: '台帳とほかの project の状態の folder', dir: dirname(ledgerDir(ctx)) },
      // Codex CLI のメンバーの場所の hook の束・手順書・指示の file（codex.ts の writeCodexHooks・writeCodexSkill が書く。AGENTS.override.md は、Codex が AGENTS.md より先に読む）と、
      // Codex の置き場（$CODEX_HOME。hook・設定・AGENTS.md は、ほかの Codex のメンバーにも読まれる）。apply_patch の書く先を読んで通すようにした後も、guard を外す書き替えを止める
      // （囲いが apply_patch に効くかは確かめていない。local-24）。場所は hook の process の作業 folder（Codex は turn の作業 folder で hook を起こし、roster はそこを場所にする）。
      // hook の入力の cwd は使わない（shell の命令の中の apply_patch を Codex が横取りした時は、patch の作業 folder が入る。local-24 の review-1 の指摘 2）。
      { name: '自分の場所の hook の束（.codex）', dir: join(place, '.codex') },
      { name: '自分の場所の手順書（.agents）', dir: join(place, '.agents') },
      { name: '自分の場所の指示の file（AGENTS.md）', dir: join(place, 'AGENTS.md') },
      { name: '自分の場所の指示の file（AGENTS.override.md）', dir: join(place, 'AGENTS.override.md') },
      { name: 'Codex の置き場（$CODEX_HOME）', dir: ctx.env.CODEX_HOME || join(homedir(), '.codex') },
    ]);
    if (!verdict.allow) recordGuardStop(ctx, writeLabel(write), verdict.reason);
    return verdict;
  }
  const command = commandOf(stdin);
  if (command === undefined) return { allow: true };
  // fork の skill が、メンバーの知らない agent type を指して general-purpose（親の model）に落ちた時は、命令を止めてメンバーに返させる（台帳 #956。t-pb7b）。
  const fork = judgeForkAgent(stdin);
  if (!fork.allow) {
    recordGuardStop(ctx, command, fork.reason);
    return fork;
  }
  // agent type figure-fixer の subagent は、roster figure の命令 1 つだけ（図の JSON を手で書き替えさせない。t-p9s6）。通した命令も、続けて同じ決まりで見る。
  if (agentTypeOf(stdin) === FIGURE_FIXER) {
    const fixer = judgeFigureFixer(command);
    if (!fixer.allow) {
      recordGuardStop(ctx, command, fixer.reason);
      return fixer;
    }
  }
  // agent type ship-reader の subagent は、落ちた CI を読む命令 1 つだけ（流し直し・merge・送ることをさせない。t-pb7b）。
  if (agentTypeOf(stdin) === SHIP_READER) {
    const reader = judgeShipReader(command);
    if (!reader.allow) {
      recordGuardStop(ctx, command, reader.reason);
      return reader;
    }
  }
  // agent type dependabot-scanner の subagent は、Dependabot の PR を読む命令 1 つだけ（PR に書き込ませない・roster を打たせない。AI-76）。
  if (agentTypeOf(stdin) === DEPENDABOT_SCANNER) {
    const scanner = judgeDependabotScanner(command);
    if (!scanner.allow) {
      recordGuardStop(ctx, command, scanner.reason);
      return scanner;
    }
  }
  // 設定の mcp 欄で守る file（書く利用者の秘密など）と、その server の headersHelper を、命令の字に含む命令は止める（DevOps Engineer メンバーは秘密を扱うので通す）。
  // 字を替えれば回れる（間違えて読む・動かすのを止める守り）。Read・Edit は settings の permissions.deny が止める（mcp.ts の mcpDenies）。
  const secret = roleOf(ctx.env) === 'devops-engineer' ? undefined : touchesProtected(command, ctx.config.mcp, ctx.config.mcpGuard);
  if (secret !== undefined) {
    const reason = `書く利用者の秘密か、それを読む命令（${secret}）を、メンバーの命令から使わないでください（設定の mcp 欄の protect）。値が会話に出るためです。書く口は、TPM メンバーが roster assign --mcp で許したメンバーの MCP の道具で使います。秘密を扱うのは DevOps Engineer メンバーです。`;
    recordGuardStop(ctx, command, reason);
    return { allow: false, reason };
  }
  // 組織の守りの file（組織の設定・控え・記録・書く前の控え）を書く・消す・移す手は止める（書く道は roster infra adopt。持ち主の DevOps は通す。local-13 の段 2）。
  const files = ctx.config.orgInfra === undefined ? undefined : orgFiles(ctx);
  if (files !== undefined) {
    const hit = isOrgOwnerDevops(ctx.env, ctx.project, files.org) ? undefined : touchesOrgFiles(command, cwdOf(stdin), files, ctx.env);
    if (hit !== undefined) {
      const reason = orgWriteReason(hit, files);
      recordGuardStop(ctx, command, reason);
      return { allow: false, reason };
    }
  }
  // 文言の方針の folder を書く・消す・移す手は、Managing Editor の主の会話のほかは止める（AI-141 の段 2）。
  if (!writesWording(roleOf(ctx.env), stdin)) {
    const hit = touchesGuarded(command, cwdOf(stdin), guardedWording(ctx.state), ctx.env);
    if (hit !== undefined) {
      const reason = wordingWriteReason(hit);
      recordGuardStop(ctx, command, reason);
      return { allow: false, reason };
    }
  }
  // メンバーが Bash を使う＝作業中。残っている待つ命令を止める（作業の途中に、メンバーを起こさせない）。止められなくても、命令の見方は変えない。
  try {
    settleWaiter(ctx, stdin);
  }
  catch {
    // 印の file が読めない時などは、見送る。
  }
  const asked = { command, ...whoOf(ctx), config: ctx.config, approvals: readApprovals(ctx.state, ctx.config.infra, ctx.project), now: ctx.now() };
  const verdict = judge(asked);
  // 段 1 の間は、持ち主でない project の DevOps Engineer メンバーの手を通して記録した（t-sgnw）。断る形では judge が断るので、ここには来ない。
  if (verdict.allow) recordOwnerHits(ctx, foreignTouches(asked), command, 'guard');
  // 素で打った重い命令を、roster heavy run に寄せる（heavy-guard.ts。t-mjns の段 1 の PR 3）。
  const heavy = verdict.allow ? (await heavyGuard(ctx, command, cwdOf(stdin))) ?? verdict : verdict;
  const castlist = heavy.allow ? await castlistGuard(ctx, stdin, cli) : heavy;
  // subagent の中からの送る命令と、同じ返答の中で渡した物がある時の送る命令（mail.ts の mailGuard）。
  const mailed = castlist.allow ? mailGuard(ctx, stdin, command) : castlist;
  // 外へ出す字（gh の本文・gh api の書く method・gist・commit の文）を、ローカルの課題に照らす（outbound.ts。AI-119 段 5）。外へ出す命令が無ければ網に出ない。
  const outbound = mailed.allow ? await outboundGuard(ctx, command, cwdOf(stdin), roleOf(ctx.env)) : mailed;
  // 公開の repo へ出す commit の文と gh の本文の、session の link と署名（signature.ts。local-36）。署名が無ければ網に出ない。
  const mail = outbound.allow ? signatureGuard(ctx, command, cwdOf(stdin)) : outbound;
  if (!mail.allow) recordGuardStop(ctx, command, mail.reason);
  else if (roleOf(ctx.env) === 'staff-engineer') {
    // 段 1a は止めない: 記録が書けなくても命令は通す（guard の命令は、guard() の中の例外を「止める」に替えるため。review-6 の指摘 3）。
    try {
      recordReviewCommand(ctx, stdin, command);
    }
    catch (e) {
      process.stderr.write(`roster guard: review-guard.jsonl に書けませんでした（命令は通します）: ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }
  return mail;
}

/** 書く道具の書く先（Edit・Write の path か、apply_patch の字の File の行。writeOf が読む）が組織の守りの file なら、止める答え（持ち主の DevOps は通す）。 */
function orgWriteVerdict(ctx: Context, write: WriteCall): { allow: false, reason: string } | undefined {
  const files = ctx.config.orgInfra === undefined ? undefined : orgFiles(ctx);
  if (files === undefined || isOrgOwnerDevops(ctx.env, ctx.project, files.org)) return undefined;
  const hit = writesOrgFiles(write.paths, write.cwd, files);
  return hit === undefined ? undefined : { allow: false, reason: orgWriteReason(hit, files) };
}

/** hook の入力の作業 folder（無ければ、この process の作業 folder）。 */
function cwdOf(stdin: string): string {
  const cwd = (JSON.parse(stdin) as { cwd?: unknown }).cwd;
  return typeof cwd === 'string' && cwd !== '' ? cwd : process.cwd();
}

/** レビューのメンバーの命令を通す側の表に照らし、表に無い形があれば記録する（段 1a。止めない。t-n4j9）。 */
function recordReviewCommand(ctx: Context, stdin: string, command: string): void {
  const check = checkReviewCommand(command);
  if (check.outside.length === 0 && check.writes.length === 0) return;
  const input = JSON.parse(stdin) as { tool_name?: string, agent_id?: unknown, agent_type?: unknown };
  const agent = typeof input.agent_type === 'string' ? input.agent_type : typeof input.agent_id === 'string' ? input.agent_id : 'main';
  recordReviewGuardHit(ctx, { agent, tool: input.tool_name ?? '', command, outside: check.outside, writes: check.writes });
}
