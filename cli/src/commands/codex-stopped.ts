// Codex の枠切れで止まったレビューのメンバー（Staff Engineer メンバー）を、外から見つけて起こし直す所（t-a7ub）。
//
// Codex CLI（0.179.0・0.180.0 の core/src/session/turn.rs）は、turn が誤り（usage_limit_exceeded も）で終わると、Stop の hook を呼ばずに turn を閉じる。
// そのため、手を止めた時の hook（castlist codex-limit の知らせと、次のメッセージを待つ mail wait）が立たず、メンバーは知らせも出さず、頼みも受け取れないまま止まる
// （2026-12-24 の t-5f7p で、頼み #2308 が 4 時間半返らなかった）。ここでは、メンバーの会話の記録（rollout）の終わりを外から読んで見つける。
// 見る時: TPM メンバーの側の命令（名乗る時・メンバーへ送る時。reviveStoppedStaff）と、課題のメンバーの roster ask review（居るメンバーへ渡す前。staff.ts）。
import { latestLimit, limitName, limitOver, limitReadOfFile, limitText, rolloutOf, USAGE_LIMIT_EXCEEDED, type CodexLimit } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { addIncident, ledgerBlocked } from '../incidents.ts';
import { openReviews, type Review } from '../reviews.ts';
import { allRoles, isAlive, readRole, type RoleRecord } from '../roster.ts';
import { requireUp } from '../castlist.ts';
import { lastSessionOf } from './castlist.ts';
import { sendFoundIncident } from './messages.ts';
import { ASK_REVIEW_WAIT, launchStaff, STAFF, staffSubject } from './staff.ts';
import { closeMember } from './tpm-side.ts';
import { incidentWork, sendWork } from './work.ts';
import { keyOf, tpmRoleOf } from '../self.ts';
import { resolve } from 'node:path';

/** 止まったと知らせた印（状態の folder の下。会話の id ごと）。同じ会話で 2 度起こし直さない・2 度書かないため。 */
const stoppedMark = (sid: string): string => `codex-stopped/${sid.replaceAll(/[^A-Za-z0-9._-]/g, '_')}.jsonc`;

/** 枠切れで止まったメンバーの会話。limit は、記録の最後の枠の行の枠のうち、割合のいちばん高い物（無ければ undefined）。 */
export interface StoppedStaff {
  sid: string
  limit?: CodexLimit
}

/**
 * Codex CLI で動くレビューのメンバーが、枠切れで止まっているか: 名簿の行の起こし（launch）のいちばん新しい会話の記録で、最後の turn が usage_limit_exceeded で断られ、
 * その後に turn が始まっていない（limitRefused）。Claude Code のメンバー・起こしの控えが無い・記録が読めない時は undefined。
 */
export function stoppedStaff(ctx: Context, member: RoleRecord): StoppedStaff | undefined {
  if (member.role !== STAFF || member.cli !== 'codex' || member.launch === undefined) return undefined;
  const session = lastSessionOf(ctx, member.launch);
  if (session === undefined) return undefined;
  const path = rolloutOf(ctx.env, { session_id: session.session }, session.transcript);
  const read = path === undefined ? undefined : limitReadOfFile(path);
  if (read?.refused !== true) return undefined;
  const limit = [...read.limits ?? []].sort((a, b) => b.usedPercent - a.usedPercent || b.resetsAt - a.resetsAt)[0];
  return { sid: session.session, ...(limit === undefined ? {} : { limit }) };
}

/** この会話を、もう知らせたか。 */
export const stoppedTold = (ctx: Context, sid: string): boolean => ctx.state.read(stoppedMark(sid)) !== undefined;

/** この会話を知らせた印を書く（起こし直す前に書く。起こし直しが落ちても、同じ会話で 2 度起こさない）。 */
export const markStopped = (ctx: Context, sid: string): void => ctx.state.write(stoppedMark(sid), { at: ctx.now().toISOString() });

/** 台帳の文: 止まったメンバーと、訳と、返っていない頼みと、どうしたか（after）。 */
export function stoppedText(member: RoleRecord, stopped: StoppedStaff, open: Review[], after: string): string {
  const limit = stopped.limit === undefined ? '' : `（記録の最後の${limitName(stopped.limit)}: ${limitText(stopped.limit)}）`;
  const asks = open.length === 0 ? '返っていないレビューの頼みは無い' : `返っていないレビューの頼み: ${open.length} 件（${open.map(r => `#${r.n}`).join('・')}）`;
  return `${member.key} の ${member.role} の Codex CLI が、${USAGE_LIMIT_EXCEEDED} で turn を断られて止まっていた${limit}。Codex は誤りで終わった turn で Stop の hook を呼ばないので、枠の知らせも次の頼みを待つ hook も立っていなかった。${asks}。${after}`;
}

/** 台帳に 1 件書いて、仕事の出来事を送る。TPM メンバーの側では、命令の出力に出すので送らない。メンバーの側では、TPM メンバーへ【incident】を送る（toTpm）。出す行。 */
export async function tellStopped(ctx: Context, key: string, text: string, toTpm: boolean): Promise<string[]> {
  if (ledgerBlocked(ctx) !== undefined) return [];
  const incident = addIncident(ctx, { key, source: 'watch', type: 'efficiency', tags: ['Codexの枠'], text });
  await sendWork(ctx, incidentWork(ctx, incident));
  if (toTpm) await sendFoundIncident(ctx, incident, []);
  return [`台帳に書きました（#${incident.n}）: ${incident.text}`];
}

/** 返っていない頼みのうち、Staff Engineer メンバーが見る物（repo のメンバーの頼みは Tech Lead メンバーが見る）。 */
export const staffAsks = (ctx: Context, subject: string): Review[] => openReviews(ctx, subject).filter(r => r.reviewer !== 'tech-lead');

/**
 * TPM メンバーの側の片付け（名乗る時・メンバーへ送る時）: 居場所の在る Codex CLI のレビューのメンバーのうち、渡した頼みが返っておらず、枠切れで止まった物（stoppedStaff）を、
 * 閉じて起こし直す（返っていない頼みを、新しい依頼書で渡し直す。起こし直しは、枠が 80% 以上なら Claude Code で起きる。staff.ts の launchStaff）。
 * 同じ会話では 1 度だけ（印を起こす前に書く）。台帳に 1 件書き、出す行を返す。誤りでも、呼んだ命令は止めない（その件の行に訳を書く）。
 * メンバーの session（$ROSTER_KEY の在る）では何もしない（課題のメンバーは roster ask review で見る）。wait は、起こしたメンバーの名乗りを待つ秒（roster ask review と同じ 90 秒。試験は 0）。
 * except は、飛ばす名簿の Key（送る命令の受け手。送った直後に閉じると、送った物が消え、送る命令が後で古い名簿の行を書き戻す。受け手は次の TPM メンバーの命令で見る）。
 * 台帳に書けない間（移している間）も起こし直す（書くのだけを飛ばす。tellStopped）。
 */
export async function reviveStoppedStaff(ctx: Context, options: { wait?: number, except?: string } = {}): Promise<string[]> {
  const wait = options.wait ?? ASK_REVIEW_WAIT;
  if (keyOf(ctx.env) !== undefined) return [];
  const lines: string[] = [];
  let members: RoleRecord[];
  try {
    // 部下の TPM メンバーは自分の班の Staff だけ、Director は組織のみなを起こし直す（t-wr54 の決め事 11）。
    const own = tpmRoleOf(ctx.env) === 'tpm' ? resolve(ctx.project) : undefined;
    members = allRoles(ctx).filter(r => r.role === STAFF && r.cli === 'codex' && r.subject !== undefined && r.address !== undefined && r.key !== options.except && (own === undefined || r.team === undefined || resolve(r.team) === own));
  }
  catch {
    return [];
  }
  for (const member of members) {
    try {
      const subject = member.subject ?? '';
      const open = staffAsks(ctx, subject);
      // 渡した頼みが無ければ（待っているだけのメンバー）、起こし直さない。次の roster ask review が見る。
      if (!open.some(r => r.brief !== undefined) || member.address === undefined || !isAlive(ctx, member.address)) continue;
      const stopped = stoppedStaff(ctx, member);
      if (stopped === undefined || stoppedTold(ctx, stopped.sid)) continue;
      markStopped(ctx, stopped.sid);
      let after: string;
      try {
        const closed = await closeMember(ctx, member);
        const launched = await launchStaff(ctx, staffSubject(ctx, subject), open, {
          wait,
          again: true,
          castlistHint: [`castlist が起きてから、roster assign ${subject} --role staff-engineer で起こし直してください。`],
        });
        const cli = readRole(ctx, member.key)?.cli === 'codex' ? 'Codex CLI' : 'Claude Code';
        after = `閉じて ${cli} で起こし直し、頼みを渡し直した`;
        lines.push(...closed, ...launched);
      }
      catch (e) {
        after = `起こし直せなかった（${(e instanceof Error ? e.message : String(e)).split('\n')[0] ?? ''}）。roster close ${member.key} → roster assign ${subject} --role staff-engineer で起こし直す`;
      }
      lines.unshift(...await tellStopped(ctx, member.key, stoppedText(member, stopped, open, after), false));
    }
    catch {
      // このメンバーは次の回。呼んだ命令を止めない。
    }
  }
  return lines;
}

/** restartStaff の答え。closed は、閉じたか。lines は、命令の出力に出す行。tell は、止まったメンバーを閉じた時だけ在る: 起こした結果（after）を見てから、台帳に書いて TPM メンバーに【incident】を送る。 */
export interface Restart {
  /** 閉じたか。 */
  closed: boolean
  /** 命令の出力に出す行。 */
  lines: string[]
  /** 止まったメンバーを閉じた時だけ在る: 起こした結果（after）を台帳の文に足して書き、TPM メンバーに【incident】を送る。出す行を返す。 */
  tell?: (after: string) => Promise<string[]>
}

/**
 * 課題のメンバーの roster ask review が、居るレビューのメンバーへ頼みを渡す前に見る: Codex CLI で動くメンバーを、次のどちらかなら閉じる（呼ぶ側が、新しい頼みと返っていない頼みを持たせて起こし直す）。
 * - 枠切れで止まっている（stoppedStaff）。渡しても受け取れない。まだ知らせていない会話なら、印を書き、起こした後に tell で台帳に書いて TPM メンバーに【incident】を送る。
 * - Codex の枠（5 時間か 1 週）が 80% 以上で、渡した頼みが返っていない物は無い（台帳 #1978。起こした後に枠が越えても、居るメンバーが Codex のまま頼みを受け続け、100% で止まった）。
 *   渡した頼みが残っている間は閉じない（見ている途中の頼みを捨てない）。castlist が応えなければ閉じない（起こせずに、今は受け取れるメンバーを失わない）。起こし直しは、枠が 80% 以上なので Claude Code で起きる。
 */
export async function restartStaff(ctx: Context, member: RoleRecord, subject: string): Promise<Restart> {
  const keep: Restart = { closed: false, lines: [] };
  if (member.cli !== 'codex') return keep;
  const open = staffAsks(ctx, subject);
  const stopped = stoppedStaff(ctx, member);
  if (stopped !== undefined) {
    const fresh = !stoppedTold(ctx, stopped.sid);
    if (fresh) markStopped(ctx, stopped.sid);
    const lines = [`${member.key} は Codex の枠切れ（${USAGE_LIMIT_EXCEEDED}）で止まっていたので、閉じて起こし直す`, ...await closeMember(ctx, member)];
    return { closed: true, lines, ...(fresh ? { tell: async (after: string) => await tellStopped(ctx, member.key, stoppedText(member, stopped, open, after), true) } : {}) };
  }
  const read = latestLimit(ctx.env.CODEX_HOME ?? '');
  const over = read.kind === 'ok' && !open.some(r => r.brief !== undefined) ? limitOver(read.limits, 'switch', ctx.now()) : undefined;
  if (over === undefined) return keep;
  try {
    await requireUp(ctx, '');
  }
  catch {
    return keep;
  }
  return { closed: true, lines: [`Codex の ${limitName(over)} ${limitText(over)}のため、Codex で動く ${member.key} を閉じて起こし直す`, ...await closeMember(ctx, member)] };
}
