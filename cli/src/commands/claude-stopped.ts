// Claude Code の利用の枠・credits が切れて止まったメンバーと、model が自分で替わったメンバーの見回り（AI-131）。
// 2026-12-31 に Fable 5.2 で起こしたメンバー 2 人が「You're out of usage credits」で約 6 時間止まり、TPM・Director は裏の sleep と読み違えた。
// Claude Code は、枠・credits の誤りで終わった turn で手を止めた時の知らせを出さないので、会話の記録の終わりを外から読んで見つける
// （Codex CLI の枠切れは codex-stopped.ts。こちらは起こし直さず、台帳に書いて、TPM・Director の命令の出力に出すだけ。決めるのは HUMAN）。
// 形は届かない頼み（stale-mail.ts）・残った Chrome（chrome-patrol.ts）の見回りに合わせる: TPM・Director の側の命令が、名乗る時はいつも、送る時は 5 分ごとに見る。
import { resolve } from 'node:path';
import { tailLines } from '../codex-usage.ts';
import type { Context } from '../context.ts';
import { dropFileLock } from '../file-lock.ts';
import { addIncident, ledgerBlocked, type Incident } from '../incidents.ts';
import { HUMAN_DIRECT, isHumanDirect, isTpmRole, ROLES } from '../protocol.ts';
import { openReviews } from '../reviews.ts';
import { allRoles, HUMAN_BOSS, isAlive, isRepoMember, isStaffKey, readRole, relaunchHint, sweepsOrg, teamTpmOf, type RoleRecord } from '../roster.ts';
import { shellQuote } from '../shell.ts';
import { keyOf, rowKeyOf } from '../self.ts';
import { lastSessionOf } from './castlist.ts';
import { takeLock } from './usage.ts';
import { incidentWork, sendWork } from './work.ts';

/** 台帳の tag（Codex の見回りの `Codexの枠` に合わせる）。 */
export const CLAUDE_LIMIT_TAG = 'Claudeの枠';
/** 見回りの間（ミリ秒。5 分）。名乗る時（sweep）は、いつも見る。 */
export const CLAUDE_CHECK_EVERY_MS = 300_000;
/** 止まりの行が書かれてから、挙げるまでの猶予（ミリ秒。1 分）。書いた直後は、Claude Code が自分で次の行を書く途中のことがある（review-2 の指摘 3）。 */
export const CLAUDE_STOP_GRACE_MS = 60_000;
/** 印の鍵の名（usage.ts の takeLock の file になる。セッションの id とは重ならない）。 */
const LOCK = 'claude-stopped';
/** 台帳に書いた印（`<session>:<行の uuid>` → 台帳の番号と Key）。どの範囲の見回りでも 1 度。 */
const NOTICED_FILE = 'claude-stopped/noticed.jsonc';
/** 範囲ごとに出した印の file。 */
const toldFile = (scope: string): string => `claude-stopped/${scope}.told.jsonc`;

interface Mark {
  n: number
  key: string
}

/** 止まりの訳。credits は credits 切れ、limit は利用の枠（resetsAt は戻る時刻の秒の epoch）、other は訳の分からない rate_limit。 */
export type StopReason = { kind: 'credits' } | { kind: 'limit', what: string, resetsAt?: number } | { kind: 'other', apiError: string };

/** 会話の記録の終わりから見つけた物。uuid は行の uuid、at は行の時刻。 */
export type Finding =
  | { kind: 'stopped', uuid: string, at: string, reason: StopReason, text: string }
  | { kind: 'fallback', uuid: string, at: string, from: string, to: string, text: string };

type Entry = Record<string, unknown>;

const objectOf = (value: unknown): Entry => typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Entry : {};
const stringOf = (value: unknown): string | undefined => typeof value === 'string' && value !== '' ? value : undefined;

function entryOf(line: string): Entry | undefined {
  if (line.trim() === '') return undefined;
  try {
    const parsed = JSON.parse(line) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as Entry : undefined;
  }
  catch {
    return undefined;
  }
}

/** 応答の字（message.content の初めの text）。 */
function textOf(entry: Entry): string {
  const content = objectOf(entry.message).content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  for (const part of content) {
    const text = stringOf(objectOf(part).text);
    if (text !== undefined) return text;
  }
  return '';
}

/** 人・メッセージの入力の行か（meta の行と、道具の結果だけの行は入力でない）。 */
function isInput(entry: Entry): boolean {
  if (entry.type !== 'user' || entry.isMeta === true) return false;
  const content = objectOf(entry.message).content;
  if (typeof content === 'string') return content !== '';
  return Array.isArray(content) && content.some(part => objectOf(part).type !== 'tool_result');
}

/** 枠・credits の止まりの行（Claude Code が自分で足す `<synthetic>` の誤りの応答で、`error` が rate_limit の物）か。 */
function isLimitError(entry: Entry): boolean {
  return entry.type === 'assistant' && objectOf(entry.message).model === '<synthetic>' && entry.isApiErrorMessage === true && entry.error === 'rate_limit';
}

/** 止まりの訳を分ける（確かめた apiError と limit_kind だけで決め、ほかは断定しない。review-1 の指摘 4）。 */
export function reasonOf(entry: Record<string, unknown>): StopReason {
  const apiError = stringOf(entry.apiError) ?? '';
  const params = objectOf(entry.apiErrorParams);
  const kind = stringOf(params.limit_kind);
  const info = objectOf(params.rate_limit_info);
  if (apiError === 'model_requires_usage_credits' || kind === 'out_of_credits') return { kind: 'credits' };
  if (apiError === 'usage_limit_reached') {
    const resetsAt = typeof info.resetsAt === 'number' ? info.resetsAt : undefined;
    return { kind: 'limit', what: kind ?? stringOf(info.rateLimitType) ?? '?', ...(resetsAt === undefined ? {} : { resetsAt }) };
  }
  return { kind: 'other', apiError: apiError === '' ? '?' : apiError };
}

/** 指定した model と同じか（`[1m]` などの後ろの印を除いて比べる。別名（opus など）は、名に含まれれば同じと見る）。 */
export function sameModel(specified: string, used: string): boolean {
  const bare = (m: string): string => m.replace(/\[[^\]]*\]$/, '').toLowerCase();
  const a = bare(specified);
  const b = bare(used);
  return a === b || (!a.startsWith('claude-') && b.startsWith(`claude-${a}`));
}

/**
 * 会話の記録の終わりの行から、止まりと model の替わりを読む（主会話の行だけ。isSidechain の行は見ない）。
 * 止まり: 後ろから、初めに当たった行で決める。本物の model の応答・入力・model の替わりなら止まっていない。枠・credits の止まりの行なら止まった（review-1 の指摘 1）。
 * 替わり: 終わりの方の最後の model_consent_fallback の行で、替わった先が指定した model と違う物。止まりとは別に判じる。
 */
export function findingsOf(lines: readonly string[], specified: string): Finding[] {
  const out: Finding[] = [];
  let stopDecided = false;
  let fallbackSeen = false;
  for (let i = lines.length - 1; i >= 0 && !(stopDecided && fallbackSeen); i -= 1) {
    const entry = entryOf(lines[i] ?? '');
    if (entry === undefined || entry.isSidechain === true) continue;
    const uuid = stringOf(entry.uuid) ?? '';
    const at = stringOf(entry.timestamp) ?? '';
    const fallback = entry.type === 'system' && entry.subtype === 'model_consent_fallback';
    if (fallback && !fallbackSeen) {
      fallbackSeen = true;
      const to = stringOf(entry.fallbackModel) ?? '';
      if (to !== '' && !sameModel(specified, to)) out.push({ kind: 'fallback', uuid, at, from: stringOf(entry.originalModel) ?? '?', to, text: stringOf(entry.content) ?? '' });
    }
    if (stopDecided) continue;
    if (fallback || isInput(entry)) {
      stopDecided = true;
      continue;
    }
    if (entry.type !== 'assistant') continue;
    if (isLimitError(entry)) {
      stopDecided = true;
      out.push({ kind: 'stopped', uuid, at, reason: reasonOf(entry), text: textOf(entry) });
      continue;
    }
    // 枠でない <synthetic>（つながらない・login が無い など）は決めずに前を見る。本物の model の応答なら止まっていない。
    if (objectOf(entry.message).model !== '<synthetic>') stopDecided = true;
  }
  return out;
}

/** メンバー 1 人を見た結果。readable は記録を読めたか（読めない回は印を捨てない。review-2 の指摘 4）。 */
interface Look {
  role: RoleRecord
  sid: string
  readable: boolean
  findings: Finding[]
}

/** 見回りの範囲の名。組織（Director・組織の上の TPM 側の行・HUMAN の terminal）は org、部下の TPM メンバーは自分の Key（stale-mail.ts と同じ）。 */
const scopeOf = (ctx: Context): string => sweepsOrg(ctx) ? 'org' : encodeURIComponent(rowKeyOf(ctx.env) ?? 'org');

/**
 * 見回り（TPM 側の命令が、名乗る時・メンバーへ送る時に呼ぶ）: Claude Code で動くメンバーの会話の記録の終わりに、枠・credits の止まりの行か、
 * 指定と違う model への替わりの行があれば、台帳に 1 度だけ書き、打った TPM 側の行の命令の出力に、範囲ごとに 1 度だけ出す。【incident】は送らない。
 * 範囲: 部下の TPM メンバーは自分の班の行（自分と TPM 側の行を除く）、組織の見回りは名簿の全て（自分を除く）。
 * 見るのは、castlist の起こしの控え（launch）が在り、居場所の生きているメンバーだけ（castlist を設定していない project では見回れない）。
 * メンバーの session では何もしない。誤りは呼んだ命令を止めない。
 */
export async function claudeStopped(ctx: Context, options: { sweep: boolean }): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  try {
    // 台帳の移しの印を読めない時も、呼んだ命令を止めない（review-5 の指摘 4）。
    if (ledgerBlocked(ctx) !== undefined) return [];
    return await look(ctx, options);
  }
  catch (e) {
    return [`Claude Code の枠の見回りを見送った（${e instanceof Error ? e.message : String(e)}）`];
  }
}

/** 範囲に入るメンバー。 */
function membersOf(ctx: Context, org: boolean, self: string | undefined): RoleRecord[] {
  return allRoles(ctx).filter((r) => {
    if (r.cli === 'codex' || r.launch === undefined || r.address === undefined || r.key === self) return false;
    if (!org && (isTpmRole(r.role) || teamTpmOf(ctx, r)?.key !== self)) return false;
    return isAlive(ctx, r.address);
  });
}

/** メンバー 1 人の記録を読む（いちばん後に登録した session。更新の時刻では選ばない。review-1 の指摘 5）。 */
function lookAt(ctx: Context, role: RoleRecord): Look | undefined {
  const session = role.launch === undefined ? undefined : lastSessionOf(ctx, role.launch);
  if (session === undefined) return undefined;
  const tail = session.transcript === undefined ? undefined : tailLines(session.transcript);
  if (tail === undefined) return { role, sid: session.session, readable: false, findings: [] };
  return { role, sid: session.session, readable: true, findings: findingsOf(tail.lines, role.model) };
}

async function look(ctx: Context, options: { sweep: boolean }): Promise<string[]> {
  const scope = scopeOf(ctx);
  const org = scope === 'org';
  const self = rowKeyOf(ctx.env);
  const now = ctx.now().getTime();
  const checkFile = `claude-stopped/${scope}.check.jsonc`;
  const checked = ctx.state.read<{ at: string }>(checkFile)?.at;
  if (!options.sweep && checked !== undefined && now - Date.parse(checked) < CLAUDE_CHECK_EVERY_MS) return [];
  const looks = membersOf(ctx, org, self).map(r => lookAt(ctx, r)).filter((l): l is Look => l !== undefined);
  const held = takeLock(ctx, LOCK);
  // ほかの見回りが印を書いている間は見送る（次の回に見る。review-1 の指摘 2）。
  if (held === undefined) return [];
  const out: string[] = [];
  const written: Incident[] = [];
  try {
    ctx.state.write(checkFile, { at: new Date(now).toISOString() });
    const noticed = ctx.state.read<Record<string, Mark>>(NOTICED_FILE) ?? {};
    const told = ctx.state.read<Record<string, Mark>>(toldFile(scope)) ?? {};
    prune(ctx, noticed, looks);
    prune(ctx, told, looks);
    for (const l of looks) {
      for (const f of l.findings) {
        const id = `${l.sid}:${f.uuid}`;
        if (told[id] !== undefined) continue;
        // 書いた直後の止まりは、次の回に見る。
        if (f.kind === 'stopped' && now - Date.parse(f.at) < CLAUDE_STOP_GRACE_MS) continue;
        // 1 件の誤りで、ほかの件の知らせと印を失わない。字を全て組んでから台帳と印を書く（review-5 の指摘 1）。
        try {
          const facts = factsOf(ctx, l.role, f);
          const relay = relayOf(ctx, l.role, org, self, id, f);
          let mark = noticed[id];
          const fresh = mark === undefined;
          if (mark === undefined) {
            const incident = addIncident(ctx, { key: l.role.key, source: 'watch', type: 'efficiency', tags: [CLAUDE_LIMIT_TAG], text: facts });
            written.push(incident);
            mark = { n: incident.n, key: l.role.key };
            noticed[id] = mark;
            ctx.state.write(NOTICED_FILE, noticed);
          }
          told[id] = mark;
          ctx.state.write(toldFile(scope), told);
          out.push(`Claude Code の枠: ${facts}${relay}台帳 #${String(mark.n)}${fresh ? '' : '（書き済み）'}`);
        }
        catch (e) {
          out.push(`Claude Code の枠: ${l.role.key} の 1 件を見送った（${e instanceof Error ? e.message : String(e)}）。次の回に見る`);
        }
      }
    }
    ctx.state.write(NOTICED_FILE, noticed);
    ctx.state.write(toldFile(scope), told);
  }
  finally {
    dropFileLock(held);
  }
  // 仕事の出来事は、鍵を外した後に送る（castlist が答えない回に、鍵を持ったまま待たない。usage.ts の tellUnpriced と同じ）。
  for (const incident of written) await sendWork(ctx, incidentWork(ctx, incident));
  return out;
}

/**
 * 印を捨てる: 名簿に居ない Key の物と、今の回に記録を読めたメンバーの物で、今は見つからない物（止まりが戻った・替わりの行が終わりの方から外れた）。
 * 読めなかったメンバーと、範囲の外のメンバーの印は残す（review-2 の指摘 4）。
 */
function prune(ctx: Context, marks: Record<string, Mark>, looks: readonly Look[]): void {
  const read = new Set(looks.filter(l => l.readable).map(l => l.role.key));
  const found = new Set(looks.flatMap(l => l.findings.map(f => `${l.sid}:${f.uuid}`)));
  for (const [id, mark] of Object.entries(marks)) {
    if (readRole(ctx, mark.key) === undefined || (read.has(mark.key) && !found.has(id))) Reflect.deleteProperty(marks, id);
  }
}

/** 秒の epoch の時刻の字。Date の範囲の外・数でない物は undefined（review-5 の指摘 1）。 */
function isoOf(seconds: number): string | undefined {
  const date = new Date(seconds * 1000);
  return Number.isFinite(date.getTime()) ? date.toISOString().replace(/\.000Z$/, 'Z') : undefined;
}

/** 台帳と出力の字: 見た事実・HUMAN の手・手。 */
export function factsOf(ctx: Context, role: RoleRecord, f: Finding): string {
  const who = `${role.key}（${role.role}・指定 ${role.model}）の Claude Code`;
  if (f.kind === 'fallback') {
    return `${who} が ${f.at} に model を ${f.from} から ${f.to} へ自分で替えた（「${f.text}」）。指定した model と違う。HUMAN の手: 決めてください（このまま続けるか、credits を足して指定の model に戻すか）。手: ${handOf(ctx, role)}。`;
  }
  const resets = f.reason.kind === 'limit' && f.reason.resetsAt !== undefined ? isoOf(f.reason.resetsAt) : undefined;
  const reason = f.reason.kind === 'credits'
    ? 'credits 切れ'
    : f.reason.kind === 'limit'
      ? `利用の枠（${f.reason.what}）切れ。${resets === undefined ? '戻る時刻は記録に無い' : `${resets} に戻る`}`
      : `訳の分からない rate_limit（${f.reason.apiError}）`;
  const ceo = resets !== undefined
    ? '戻るまで待つなら要りません。急ぐなら決めてください（credits を足すか、別の model で起こし直すか）'
    : f.reason.kind === 'other'
      ? '決めてください（記録を確かめてから、credits を足すか、別の model で起こし直すか）'
      : '決めてください（credits を足すか、別の model で起こし直すか）';
  return `${who} が止まっている: 最後の主会話の行が ${f.at} の rate_limit の誤り（${reason}。「${f.text}」）で、その後に入力・応答・model の替わりの行が無い。Claude Code はこの turn で手を止めた時の知らせを出さない。HUMAN の手: ${ceo}。手: 替える前に roster roles と居場所で今も止まっているかを確かめる。${handOf(ctx, role)}。`;
}

/** 役割ごとの手（打つ人も書く。review-1 の指摘 3・review-2 の指摘 2）。model の名は書かない（HUMAN の決めを TPM が読んで選ぶ）。 */
export function handOf(ctx: Context, role: RoleRecord): string {
  if (isTpmRole(role.role)) {
    // 組織の上の行は HUMAN の roster start、部下の班の TPM メンバーは Director の roster assign で起こし直す（review-5 の指摘 3）。
    return role.boss === undefined || role.boss === HUMAN_BOSS
      ? `HUMAN に伝える（組織の上の行は、${relaunchHint(role)}。課題の命令では替えない）`
      : `HUMAN に伝え、Director が居場所を確かめる（居場所が消えていれば、${relaunchHint(role)}。課題の命令では替えない）`;
  }
  if (isHumanDirect(role.role)) return `HUMAN に伝える（${ROLES[role.role].label} を起こし直すのは HUMAN の ${HUMAN_DIRECT[role.role].start}）`;
  const subject = role.subject ?? '';
  if (isStaffKey(role.key)) {
    const open = openReviews(ctx, subject).filter(r => r.reviewer !== 'tech-lead');
    if (open.length === 0) return '返っていないレビューの頼みは無い。次の roster ask review が起こすので、今は手が要らない';
    return `班の TPM が roster close ${role.key} → roster assign ${subject} --role staff-engineer（model は設定の staff-engineer の欄。返っていない頼み ${open.map(r => `#${String(r.n)}`).join('・')} を起こし直しが渡し直す）`;
  }
  if (isRepoMember(role)) return `課題の Tech Lead メンバーに伝える（roster notify ${subject}。repo のメンバーを起こし直すのは Tech Lead の roster member）`;
  const cwd = resolve(role.cwd) === resolve(ctx.project) ? '' : ` --cwd ${shellQuote(role.cwd)}`;
  const children = allRoles(ctx).filter(r => r.subject === role.key).map(r => r.key);
  const brief = role.brief === undefined ? '' : `今の依頼書 ${role.brief}・`;
  return [
    `HUMAN が替えると決めたら、班の TPM が交代する: 止まったメンバーは【end】を返せないので【dismiss】は送らず、閉じる前に roster mail left で ${role.key} 宛ての残りを控え、`,
    `引き継ぎの依頼書（${brief}最後の成果のページ・控えた残りを頭書きに書く）を置いてから roster close ${role.key} → roster assign ${role.key} --role ${role.role} --model <model> --brief <引き継ぎの依頼書>${cwd}`,
    children.length === 0 ? '' : `（close は ${children.join('・')} も閉じる）`,
  ].join('');
}

/**
 * もう一方の範囲へ知らせる手（review-1 の指摘 6・review-2 の指摘 1）。もう一方の範囲でまだ出していない時だけ添える。
 * 部下の TPM メンバーからは Director へ、Director からは、行の班の TPM が部下の TPM メンバーの時だけ、その TPM メンバーへ（--no-reply で問いを閉じない）。
 */
function relayOf(ctx: Context, role: RoleRecord, org: boolean, self: string | undefined, id: string, f: Finding): string {
  const short = shellQuote(summaryOf(role, f));
  if (!org) {
    if (ctx.state.read<Record<string, Mark>>(toldFile('org'))?.[id] !== undefined) return '';
    return `Director にはまだ出ていない: roster report director ${short} --no-reply で知らせる。`;
  }
  if (isTpmRole(role.role)) return '';
  const tpm = teamTpmOf(ctx, role);
  if (tpm === undefined || tpm.key === self || tpm.role !== 'tpm' || tpm.boss === undefined || tpm.boss === HUMAN_BOSS) return '';
  if (ctx.state.read<Record<string, Mark>>(toldFile(encodeURIComponent(tpm.key)))?.[id] !== undefined) return '';
  return `班の TPM（${tpm.key}）にはまだ出ていない: roster instruct ${tpm.key} ${short} --no-reply で知らせる。`;
}

/**
 * もう一方へ知らせる本文: 名簿の Key・役割と、見回りが決めた訳だけで組む（会話の記録の字（替わりの字・知らない apiError）は入れない。review-5 の指摘 2）。
 * 打つ時は shellQuote で 1 つの引数にする。
 */
export function summaryOf(role: RoleRecord, f: Finding): string {
  const what = f.kind === 'fallback' ? 'model が自分で替わった' : f.reason.kind === 'credits' ? 'credits 切れで止まっている' : f.reason.kind === 'limit' ? '利用の枠の切れで止まっている' : '訳の分からない rate_limit で止まっている';
  const at = Number.isFinite(Date.parse(f.at)) ? new Date(f.at).toISOString() : '時刻は読めない';
  return `${role.key}（${role.role}）の Claude Code が ${what}（${at}・台帳 tag ${CLAUDE_LIMIT_TAG}）`;
}
