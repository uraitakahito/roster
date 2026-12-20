// roster infra …: インフラの環境の宣言と承認を見る・書く。roster guard: hook から呼ばれる guard。
import { touchesProtected } from '../mcp.ts';
import { dirname } from 'node:path';
import { OWN_LABEL, skippedWarnings } from '../config.ts';
import type { Context } from '../context.ts';
import { recordGuardStop, recordReviewGuardHit } from '../evidence.ts';
import { commandOf, judge, judgeEnv, judgeMcp, judgeWrite, readApprovals, removeApproval, writeApproval, writeOf, type Verdict } from '../guard.ts';
import { ROLE_NAMES, type Cli, type RoleName } from '../protocol.ts';
import { markCodexHook } from '../codex.ts';
import { requireTpmSide } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { castlistGuard } from './castlist.ts';
import { mailGuard, settleWaiter } from './mail.ts';
import { pagesDir } from './store.ts';
import { ledgerDir } from '../incidents.ts';
import { checkReviewCommand } from '../review-guard.ts';
import { envOf } from '../env.ts';
import { DEPENDABOT_SCANNER, judgeDependabotScanner } from '../dependabot/scanner-guard.ts';
import { agentTypeOf, FIGURE_FIXER, judgeFigureFixer } from '../figure/fixer-guard.ts';
import { judgeShipReader, SHIP_READER } from '../ship/reader-guard.ts';
import { judgeForkAgent } from '../fork-agent-guard.ts';

const GUARD_LABEL = { 'free': '自由', 'tpm': 'TPM に相談（DevOps Engineer メンバーだけ）', 'pm': 'PM の承認（DevOps Engineer メンバーだけ）', 'pm-only': 'PM だけ（どのメンバーも打てない）' } as const;

/** 打ったメンバー。$ROSTER_ROLE が無ければ、TPM メンバーか、roster が起こしていない session。 */
export function roleOf(env: NodeJS.ProcessEnv): RoleName | undefined {
  const role = envOf(env, 'ROLE');
  return (ROLE_NAMES as string[]).includes(role ?? '') ? role as RoleName : undefined;
}

function requireEnv(ctx: Context, name: string) {
  const env = ctx.config.infra[name];
  if (env === undefined) throw new TpmError(`設定の infra に環境がありません: ${name}（roster infra list で見る）`);
  return env;
}

/** 承認を書いてよいのは TPM メンバーだけ（Product Manager が決めた後に書く）。 */
const requireApprover = (ctx: Context, command: string): void => requireTpmSide(ctx, command, '承認を書くのは TPM メンバーです（Product Manager が決めた後）。メンバーは roster ask pm で頼んでください');

/** 設定にある環境と手続き、「PM の承認」の環境なら今の承認を並べる（`roster infra list`）。 */
export function infraList(ctx: Context): string[] {
  const names = Object.keys(ctx.config.infra);
  // folders に書いたのに設定が無いので読み飛ばした folder（その folder の宣言は入っていない。t-3sew）。
  const skipped = skippedWarnings(ctx.config);
  if (names.length === 0) return [...skipped, '環境の宣言は無い（設定の infra に書く）'];
  const approvals = readApprovals(ctx.state, ctx.config.infra);
  return [...skipped, ...names.map((name) => {
    const env = requireEnv(ctx, name);
    const approval = approvals[name];
    const open = approval !== undefined && ctx.now().getTime() < Date.parse(approval.until);
    const state = env.guard !== 'pm' ? '' : open ? `  承認あり（${approval.until} まで${approval.note ? `・${approval.note}` : ''}）` : '  承認なし';
    // 直下の folder の設定の宣言なら、どの設定かを添える。
    const from = (env.from ?? []).some(f => f !== OWN_LABEL) ? `  宣言: ${(env.from ?? []).join('・')}` : '';
    return `- ${name}  ${GUARD_LABEL[env.guard]}${state}  match: ${env.match.map(m => JSON.stringify(m)).join(' ')}${from}`;
  })];
}

/** 「PM の承認」の環境に、minutes 分だけ効く承認を書く（`roster infra approve`）。TPM メンバーだけが打てる。 */
export function infraApprove(ctx: Context, name: string, options: { minutes: number, note?: string }): string[] {
  requireApprover(ctx, 'roster infra approve');
  const guardOf = requireEnv(ctx, name).guard;
  if (guardOf === 'pm-only') throw new TpmError(`環境 ${name} の手は Product Manager だけのものなので、承認を書いてもメンバーは打てません（Product Manager が自分の terminal で直に打つ）`);
  if (guardOf !== 'pm') throw new TpmError(`環境 ${name} の手続きは「PM の承認」ではないので、承認は要りません`);
  if (!Number.isFinite(options.minutes) || options.minutes <= 0) throw new TpmError('--minutes は 1 以上の数にしてください');
  const until = new Date(ctx.now().getTime() + options.minutes * 60_000).toISOString();
  writeApproval(ctx.state, name, { until, ...(options.note === undefined ? {} : { note: options.note }) });
  return [`承認を書いた: ${name}（${until} まで）`];
}

/** 環境の承認を、切れる前に消す（`roster infra revoke`）。TPM メンバーだけが打てる。 */
export function infraRevoke(ctx: Context, name: string): string[] {
  requireApprover(ctx, 'roster infra revoke');
  requireEnv(ctx, name);
  removeApproval(ctx.state, name);
  return [`承認を消した: ${name}`];
}

/**
 * 環境の名前を名指して命令を打ち、打った記録を infra.jsonl に残す。match に当たらない命令も、同じ手続きで見る。
 * at は記録に書いた時刻（four-keys に送るデプロイの id と動き始めた時に使う。four-keys.ts の startedOf）。
 */
export function infraRun(ctx: Context, name: string, command: string[]): { lines: string[], status: number, at: string } {
  const env = requireEnv(ctx, name);
  if (command.length === 0) throw new TpmError('-- の後に、打つ命令を書いてください');
  const verdict = judgeEnv(name, env, roleOf(ctx.env), readApprovals(ctx.state, ctx.config.infra)[name], ctx.now());
  if (!verdict.allow) throw new TpmError(verdict.reason);
  const [cmd = '', ...args] = command;
  const r = ctx.exec(cmd, args);
  const at = ctx.now().toISOString();
  ctx.state.append('infra.jsonl', { at, env: name, role: roleOf(ctx.env), key: envOf(ctx.env, 'KEY'), command, status: r.status });
  return { lines: [r.stdout.trimEnd(), r.stderr.trimEnd()].filter(l => l !== ''), status: r.status, at };
}

/**
 * hook の標準入力を読んで決める。shell の命令を動かす道具（Bash・Monitor）と、file を書き替える道具のほかは通す。止めた命令は guard.jsonl に残す。
 * shell の命令（Bash・Monitor）は、手続きと道具の直打ちを見て通す物を、続けて castlist の分（castlistGuard。設定が無ければ何もしない）と、
 * メッセージの分（mailGuard。subagent の中からの送る命令と、同じ返答の中で渡した物がある時の送る命令）で見る。
 */
export async function guard(ctx: Context, stdin: string, cli?: Cli): Promise<Verdict> {
  if (cli === 'codex') {
    // Codex CLI の会話で guard の hook が動いた印（roster hello が、印の無い Codex CLI を名乗らせない。AI-82）。
    const sid = (JSON.parse(stdin) as { session_id?: unknown }).session_id;
    if (typeof sid === 'string' && sid !== '') markCodexHook(ctx.state, sid, ctx.now().toISOString());
  }
  const mcp = judgeMcp(stdin, roleOf(ctx.env));
  if (mcp !== undefined) {
    if (!mcp.allow) recordGuardStop(ctx, (JSON.parse(stdin) as { tool_name: string }).tool_name, mcp.reason);
    return mcp;
  }
  const write = writeOf(stdin);
  if (write !== undefined) {
    const verdict = judgeWrite(write, roleOf(ctx.env), [
      { name: 'project の folder', dir: ctx.project },
      { name: '状態の folder', dir: ctx.state.dir },
      { name: 'ページの控えの folder', dir: pagesDir(ctx.env) },
      // 台帳（ledger/）と、ほかの project の状態の folder は、状態の folder の外（親の下）にあるので、親を名指す
      // （Auditor が件や、ほかの project の記録・古い台帳を Edit・Write で書き替えないように。AI-61）。
      { name: '台帳とほかの project の状態の folder', dir: dirname(ledgerDir(ctx)) },
    ]);
    if (!verdict.allow) recordGuardStop(ctx, `${write.tool} ${write.path ?? ''}`, verdict.reason);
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
  const secret = roleOf(ctx.env) === 'devops-engineer' ? undefined : touchesProtected(command, ctx.config.mcp);
  if (secret !== undefined) {
    const reason = `書く利用者の秘密か、それを読む命令（${secret}）を、メンバーの命令から使わないでください（設定の mcp 欄の protect）。値が会話に出るためです。書く口は、TPM メンバーが roster assign --mcp で許したメンバーの MCP の道具で使います。秘密を扱うのは DevOps Engineer メンバーです。`;
    recordGuardStop(ctx, command, reason);
    return { allow: false, reason };
  }
  // メンバーが Bash を使う＝作業中。残っている待つ命令を止める（作業の途中に、メンバーを起こさせない）。止められなくても、命令の見方は変えない。
  try {
    settleWaiter(ctx, stdin);
  }
  catch {
    // 印の file が読めない時などは、見送る。
  }
  const verdict = judge({ command, role: roleOf(ctx.env), config: ctx.config, approvals: readApprovals(ctx.state, ctx.config.infra), now: ctx.now() });
  const castlist = verdict.allow ? await castlistGuard(ctx, stdin, cli) : verdict;
  // subagent の中からの送る命令と、同じ返答の中で渡した物がある時の送る命令（mail.ts の mailGuard）。
  const mail = castlist.allow ? mailGuard(ctx, stdin, command) : castlist;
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

/** レビューのメンバーの命令を通す側の表に照らし、表に無い形があれば記録する（段 1a。止めない。t-n4j9）。 */
function recordReviewCommand(ctx: Context, stdin: string, command: string): void {
  const check = checkReviewCommand(command);
  if (check.outside.length === 0 && check.writes.length === 0) return;
  const input = JSON.parse(stdin) as { tool_name?: string, agent_id?: unknown, agent_type?: unknown };
  const agent = typeof input.agent_type === 'string' ? input.agent_type : typeof input.agent_id === 'string' ? input.agent_id : 'main';
  recordReviewGuardHit(ctx, { agent, tool: input.tool_name ?? '', command, outside: check.outside, writes: check.writes });
}
