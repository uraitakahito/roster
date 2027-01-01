// 届かないまま残った頼みの見回り（t-6294 PR B）。受け箱に 15 分より長く残り、受け手が 10 分より手を止めている物を見つけ、台帳と班の TPM メンバーに知らせる。
// HEPTASCOPE-15 の【ask-review】#610 は、受け手の Staff が手を止めたまま 10 時間届かず、誰も気づかなかった。送る時の ⚠（待つ者の切れ。messages.ts の
// waiterNotice）は、名乗りの無い受け手を見分けられない。ここは送った後に、TPM・Director の側の命令（tidyMail）が 5 分ごとに見る。
import { statSync } from 'node:fs';
import type { Context } from '../context.ts';
import { addIncident, ledgerBlocked } from '../incidents.ts';
import { claimNamed, newestWrite, waiterFile, type Claim, type WaiterMark } from '../mail.ts';
import type { Mailroom, Recipient, Stored } from '../mailroom/types.ts';
import { TPM_PARTY } from '../party.ts';
import { isTpmRole } from '../protocol.ts';
import { allRoles, isRepoMember, isStaffKey, sweepsOrg, teamTpmOf, type RoleRecord } from '../roster.ts';
import { keyOf, rowKeyOf } from '../self.ts';
import type { SessionRecord } from './castlist.ts';
import { nameOfRole } from './mail.ts';
import { incidentWork, sendWork } from './work.ts';

/** 受け箱に残ってから「届かない」と見るまでの長さ（ミリ秒。15 分）。手を止めた受け手には、見直しで 5 分の内に渡るので、15 分残る事だけで異常。 */
export const STALE_AFTER_MS = 900_000;
/** 受け手が手を止めているとみなす長さ（ミリ秒。10 分。会話の記録がこれより長く動いていない）。手を動かしている受け手には、空いた時に渡る。 */
export const STALE_IDLE_MS = 600_000;
/** 見回りの間（ミリ秒。5 分）。名乗る時（sweep）は、いつも見る。 */
export const STALE_CHECK_EVERY_MS = 300_000;
/** 台帳の tag。 */
export const STALE_TAG = '届かない頼み';
/** 台帳に書いた id の file（id → 台帳の番号。まだ受け箱に残っている id だけを持つ）。同じ id は、どの範囲の見回りでも台帳に 2 度書かない。 */
const STALE_NOTICED_FILE = 'mail/stale/noticed.jsonc';

/**
 * 受け箱に残っている物（まだ届いていない）。配る箱に残る物だけを読む（取り口の無い受け手の物も入る）。
 * 預かった物の記録（72 時間ぶん）は読まない: 見回りは 5 分ごとに動くので、軽くするため。
 */
export function boxed(room: Mailroom): Promise<Stored[]> {
  return room.inBoxes();
}

/** 受け手の名ごとの、届いていない通数と最も古い置いた時刻（roster roles が出す。置いてから 15 分より古い物だけ）。配りの口が応えなければ空。 */
export async function stuckByName(ctx: Context): Promise<Map<Recipient, { n: number, oldest: string }>> {
  const out = new Map<Recipient, { n: number, oldest: string }>();
  try {
    const now = ctx.now().getTime();
    for (const m of await boxed(await ctx.mailroom())) {
      if (Date.parse(m.at) + STALE_AFTER_MS > now) continue;
      const was = out.get(m.to);
      out.set(m.to, { n: (was?.n ?? 0) + 1, oldest: was === undefined || m.at < was.oldest ? m.at : was.oldest });
    }
  }
  catch {
    // 配りの口が応えない時は、名簿だけを出す。
  }
  return out;
}

/** 受け箱に残っている id と、置いた時刻（roster review list が出す）。配りの口が応えなければ空。 */
export async function boxedIds(ctx: Context): Promise<Map<string, string>> {
  try {
    return new Map((await boxed(await ctx.mailroom())).map(m => [m.id, m.at]));
  }
  catch {
    return new Map();
  }
}

/** 置いた時刻から今までの分。 */
export const minutesSince = (ctx: Context, at: string): number => Math.floor((ctx.now().getTime() - Date.parse(at)) / 60_000);

/** 時刻の `HH:MMZ`（UTC）。 */
export const hourMinute = (at: string): string => `${new Date(at).toISOString().slice(11, 16)}Z`;

/**
 * 受け手の会話の記録の path: castlist の session の記録のうち、受け手の名の起こしの id（`__` の後）と同じ launch の物で、いちばん新しく書かれた物
 * （/clear の後は、同じ launch に記録が 2 つ以上できる）。無ければ、待つ者の印の transcript（名乗りの無い形では印も書かれないので、印だけには頼らない）。
 */
export function transcriptOf(ctx: Context, name: Recipient, byLaunch: Map<string, string[]> = launchTable(ctx)): string | undefined {
  const cut = name.lastIndexOf('__');
  const launch = cut < 0 ? undefined : name.slice(cut + 2);
  if (launch !== undefined && launch !== '') {
    const paths = (byLaunch.get(launch) ?? [])
      .map(path => ({ path, at: mtimeOf(path) }))
      .filter((r): r is { path: string, at: number } => r.at !== undefined)
      .sort((a, b) => b.at - a.at);
    if (paths[0] !== undefined) return paths[0].path;
  }
  return ctx.state.read<WaiterMark>(waiterFile(name))?.transcript;
}

/** castlist の session の記録の、launch → 会話の記録の path の表（見回りの回に 1 度だけ作る。review-6 の提案 4）。 */
export function launchTable(ctx: Context): Map<string, string[]> {
  const table = new Map<string, string[]>();
  for (const n of ctx.state.list('sessions')) {
    const r = ctx.state.read<SessionRecord>(`sessions/${n}.jsonc`);
    if (r?.launch === undefined || r.transcript === undefined) continue;
    table.set(r.launch, [...table.get(r.launch) ?? [], r.transcript]);
  }
  return table;
}

function mtimeOf(path: string): number | undefined {
  try {
    return statSync(path).mtimeMs;
  }
  catch {
    return undefined;
  }
}

/** 同じ Key の名乗りと待つ者の印（名が Key と同じか、Key に `__` を続けて始まる物だけ。ほかの Key の名を拾わない）。見つけた時の様子として台帳に写す。 */
export function sameKeyMarks(ctx: Context, name: Recipient): { claims: Record<string, Claim>, waiters: Record<string, WaiterMark> } {
  const cut = name.lastIndexOf('__');
  const key = cut < 0 ? name : name.slice(0, cut);
  const mine = (n: string): boolean => n === key || n.startsWith(`${key}__`);
  const read = <T>(dir: string): Record<string, T> => Object.fromEntries(ctx.state.list(dir)
    .filter(n => !n.includes('.') && mine(n))
    .map(n => [n, ctx.state.read<T>(`${dir}/${n}.jsonc`)] as const)
    .filter((e): e is readonly [string, T] => e[1] !== undefined));
  return { claims: read<Claim>('mail/claims'), waiters: read<WaiterMark>('mail/waiters') };
}

/** 受け手の名の名簿の行（無ければ undefined）。 */
function roleOfName(ctx: Context, name: Recipient): RoleRecord | undefined {
  return allRoles(ctx).find(r => nameOfRole(r) === name);
}

/** 見回りの範囲の名（state の file の名に使う）。組織（Director・組織の上の TPM 側の行・HUMAN の terminal）は org、部下の TPM メンバーは自分の Key。 */
function scopeOf(ctx: Context): string {
  return sweepsOrg(ctx) ? 'org' : encodeURIComponent(rowKeyOf(ctx.env) ?? 'org');
}

/**
 * 見回り（TPM 側の命令が、名乗る時・メンバーへ送る時に呼ぶ）: 受け箱に STALE_AFTER_MS より長く残り、受け手の会話の記録が STALE_IDLE_MS より
 * 動いていない物を、台帳に 1 通に 1 度だけ書き、打った TPM 側の行の命令の出力に、範囲ごとに 1 度だけ出す。待つ者が生きていても除かない（字を分ける）。
 * 範囲（Director の決め。台帳 #2708・t-wr54 の assertOwnTeam に合わせる）: 部下の TPM メンバーの命令は、自分の班の行（自分を除く）の受け箱だけを見る。
 * Director（組織の上の TPM 側の行）の命令は、組織の全ての受け箱を見る（班の TPM メンバーへは、Director が【director-notify】で知らせる。手が要る時は【instruct】）。【incident】は送らない。
 * メンバーの session では何もしない。名簿に無い受け手は見ない（片付けが掃く）。配りの口が応えなければ何も出さない（次の回に見る）。
 */
export async function staleMail(ctx: Context, options: { sweep: boolean }): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  // 守りの足しなので、ここの誤りで呼んだ命令（名乗り・送る）を止めない（review-6 の指摘 2）。台帳が使えない間は見送る（次の回に見る）。
  if (ledgerBlocked(ctx) !== undefined) return [];
  try {
    return await look(ctx, options);
  }
  catch (e) {
    return [`届かない頼みの見回りを見送った（${e instanceof Error ? e.message : String(e)}）`];
  }
}

async function look(ctx: Context, options: { sweep: boolean }): Promise<string[]> {
  const scope = scopeOf(ctx);
  const org = scope === 'org';
  const self = rowKeyOf(ctx.env);
  const now = ctx.now().getTime();
  const checkFile = `mail/stale/${scope}.check.jsonc`;
  const checked = ctx.state.read<{ at: string }>(checkFile)?.at;
  if (!options.sweep && checked !== undefined && now - Date.parse(checked) < STALE_CHECK_EVERY_MS) return [];
  let left: Stored[];
  try {
    left = await boxed(await ctx.mailroom());
  }
  catch {
    return [];
  }
  ctx.state.write(checkFile, { at: new Date(now).toISOString() });
  const still = (ids: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(ids).filter(([id]) => left.some(m => m.id === id)));
  // 台帳に書いた id（どの範囲の見回りが書いても 1 度）と、この範囲で出した id。まだ受け箱に残っている id の印だけを持ち続ける。
  const written = still(ctx.state.read<Record<string, number>>(STALE_NOTICED_FILE) ?? {});
  const toldFile = `mail/stale/${scope}.told.jsonc`;
  const told = still(ctx.state.read<Record<string, number>>(toldFile) ?? {});
  const out: string[] = [];
  let byLaunch: Map<string, string[]> | undefined;
  for (const m of left) {
    if (told[m.id] !== undefined || Date.parse(m.at) + STALE_AFTER_MS > now) continue;
    const role = roleOfName(ctx, m.to);
    const tpmSide = m.to === TPM_PARTY || isTpmRole(role?.role);
    // 部下の TPM メンバーは、自分の班の行だけ（TPM 側の行と自分は見ない）。組織の見回りは、名簿の行と TPM 側の受け手を見る。
    if (org ? role === undefined && !tpmSide : role === undefined || tpmSide || role.key === self || teamTpmOf(ctx, role)?.key !== self) continue;
    byLaunch ??= launchTable(ctx);
    const transcript = transcriptOf(ctx, m.to, byLaunch);
    const at = transcript === undefined ? undefined : newestWrite(transcript);
    if (at !== undefined && now - at <= STALE_IDLE_MS) continue;
    const line = await noticeStale(ctx, m, role, tpmSide, at, written[m.id]);
    // 台帳に書けたら、すぐ印を書く（途中の 1 通で落ちても、前に書いた物を次の回に 2 度書かない。review-6 の指摘 2 (b)）。
    written[m.id] = line.n;
    told[m.id] = line.n;
    ctx.state.write(STALE_NOTICED_FILE, written);
    ctx.state.write(toldFile, told);
    out.push(line.text);
  }
  ctx.state.write(STALE_NOTICED_FILE, written);
  ctx.state.write(toldFile, told);
  return out;
}

/**
 * 受け手を閉じて起こし直す手の字（roster assign が断る Key に合わせる。PR C の review-8）。Staff Engineer メンバーは課題の Key で起こし直し、
 * repo のメンバーは Tech Lead メンバーが起こし直す（TPM 側の命令では打てない）。
 */
function relaunchHand(role: RoleRecord): string {
  if (isStaffKey(role.key)) {
    const subject = role.subject ?? role.key.replace(/\.staff$/, '');
    return `受け手を閉じて起こし直す（roster close ${role.key} → roster assign ${subject} --role staff-engineer。返していない頼みは起こし直しが渡し直す）`;
  }
  if (isRepoMember(role)) return `${role.subject ?? ''} の Tech Lead メンバーに、受け手を閉じて起こし直すよう伝える（roster notify ${role.subject ?? ''}。repo のメンバーを起こすのは roster member）`;
  return `受け手を閉じて起こし直す（roster close ${role.key} → roster assign ${role.key} --role ${role.role}）`;
}

/** 1 通の事実の字を作り、まだ台帳に無ければ書く（n があれば、もう書いてある）。台帳の番号と、命令の結果に出す行を返す。 */
async function noticeStale(ctx: Context, m: Stored, role: RoleRecord | undefined, tpmSide: boolean, written: number | undefined, n: number | undefined): Promise<{ n: number, text: string }> {
  const who = tpmSide ? (role === undefined ? 'TPM メンバー' : `${role.title}（TPM 側）`) : role?.key ?? m.to;
  const heading = m.labels?.heading;
  const mark = ctx.state.read<WaiterMark>(waiterFile(m.to));
  const alive = mark !== undefined && mark.started !== '' && ctx.procs.startedAt(mark.pid) === mark.started;
  const claimed = claimNamed(ctx, m.to) !== undefined;
  const idle = written === undefined ? '手を動かしているかは見ていない（会話の記録の path を引けない）' : `会話の記録は ${Math.floor((ctx.now().getTime() - written) / 60_000)} 分動いていない`;
  const hand = role === undefined || tpmSide ? '' : `手: ${relaunchHand(role)}${claimed ? '。名乗りが効いているので、受け手の居場所で人が 1 行打っても渡る' : ''}。`;
  const facts = `${who} 宛ての【${heading ?? '?'}】（${m.from} から。${m.at} に送った。id ${m.id}）が ${minutesSince(ctx, m.at)} 分届いていない。${alive ? '待つ者は居るが渡せていない' : '待つ者が居ない'}・${idle}。${hand}`;
  if (n !== undefined) return { n, text: `届かない頼み: ${facts}台帳 #${n}（書き済み）` };
  const marks = sameKeyMarks(ctx, m.to);
  const incident = addIncident(ctx, { key: role?.key ?? m.to, source: 'report', type: 'reliability', tags: [STALE_TAG], text: `${facts}見つけた時の同じ Key の名乗りと印: ${JSON.stringify(marks)}` });
  // castlist の仕事の表へは、台帳に書いたら必ず送る（noticeGone と同じ。中で呑む）。
  await sendWork(ctx, incidentWork(ctx, incident));
  return { n: incident.n, text: `届かない頼み: ${facts}台帳 #${incident.n}` };
}
