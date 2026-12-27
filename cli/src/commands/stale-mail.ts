// 届かないまま残った頼みの見回り（t-6294 PR B）。受け箱に 15 分より長く残り、受け手が 10 分より手を止めている物を見つけ、台帳と班の TPM メンバーに知らせる。
// HEPTASCOPE-15 の【ask-review】#610 は、受け手の Staff が手を止めたまま 10 時間届かず、誰も気づかなかった。送る時の ⚠（待つ者の切れ。messages.ts の
// waiterNotice）は、名乗りの無い受け手を見分けられない。ここは送った後に、TPM・Director の側の命令（tidyMail）が 5 分ごとに見る。
import { statSync } from 'node:fs';
import type { Context } from '../context.ts';
import { addIncident, tagLines } from '../incidents.ts';
import { claimNamed, newestWrite, waiterFile, type Claim, type WaiterMark } from '../mail.ts';
import type { Mailroom, Recipient, Stored } from '../mailroom/types.ts';
import { partyOf, TPM_PARTY } from '../party.ts';
import { isTpmRole, TPM_TITLE } from '../protocol.ts';
import { allRoles, readRole, teamTpmOf, type RoleRecord } from '../roster.ts';
import { rowKeyOf } from '../self.ts';
import type { SessionRecord } from './castlist.ts';
import { nameOfRole } from './mail.ts';
import { deliverSent, incidentBody } from './messages.ts';
import { incidentWork, sendWork } from './work.ts';

/** 受け箱に残ってから「届かない」と見るまでの長さ（ミリ秒。15 分）。手を止めた受け手には、見直しで 5 分の内に渡るので、15 分残る事だけで異常。 */
export const STALE_AFTER_MS = 900_000;
/** 受け手が手を止めているとみなす長さ（ミリ秒。10 分。会話の記録がこれより長く動いていない）。手を動かしている受け手には、空いた時に渡る。 */
export const STALE_IDLE_MS = 600_000;
/** 見回りの間（ミリ秒。5 分）。名乗る時（sweep）は、いつも見る。 */
export const STALE_CHECK_EVERY_MS = 300_000;
/** 台帳の tag。 */
export const STALE_TAG = '届かない頼み';
/** 最後に見回った時刻の file。 */
const STALE_CHECK_FILE = 'mail/stale-check.jsonc';
/** 知らせた id の file（id → 台帳の番号。まだ受け箱に残っている id だけを持つ）。同じ id は 2 度知らせない。 */
const STALE_NOTICED_FILE = 'mail/stale-noticed.jsonc';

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
export function transcriptOf(ctx: Context, name: Recipient): string | undefined {
  const cut = name.lastIndexOf('__');
  const launch = cut < 0 ? undefined : name.slice(cut + 2);
  if (launch !== undefined && launch !== '') {
    const paths = ctx.state.list('sessions')
      .map(n => ctx.state.read<SessionRecord>(`sessions/${n}.jsonc`))
      .filter((r): r is SessionRecord & { transcript: string } => r?.launch === launch && r.transcript !== undefined)
      .map(r => ({ path: r.transcript, at: mtimeOf(r.transcript) }))
      .filter((r): r is { path: string, at: number } => r.at !== undefined)
      .sort((a, b) => b.at - a.at);
    if (paths[0] !== undefined) return paths[0].path;
  }
  return ctx.state.read<WaiterMark>(waiterFile(name))?.transcript;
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

/**
 * 見回り（tidyMail が呼ぶ）: 受け箱に STALE_AFTER_MS より長く残り、受け手の会話の記録が STALE_IDLE_MS より動いていない物を、1 通に 1 度だけ
 * 台帳に書き、受け手の班の TPM メンバーに【incident】を送る。命令の結果に出す行を返す。待つ者が生きていても除かない（字を分ける）。
 * 受け手が TPM 側（TPM メンバー・Director）の時と、知らせ先がこの命令を打った TPM メンバー自身の時は、台帳と出す行だけ。名簿に無い受け手は見ない（片付けが掃く）。
 */
export async function staleMail(ctx: Context, room: Mailroom, sweep: boolean): Promise<string[]> {
  const now = ctx.now().getTime();
  const checked = ctx.state.read<{ at: string }>(STALE_CHECK_FILE)?.at;
  if (!sweep && checked !== undefined && now - Date.parse(checked) < STALE_CHECK_EVERY_MS) return [];
  ctx.state.write(STALE_CHECK_FILE, { at: new Date(now).toISOString() });
  const left = await boxed(room);
  const noticed = ctx.state.read<Record<string, number>>(STALE_NOTICED_FILE) ?? {};
  // まだ残っている id の印だけを持ち続ける（届いた物・期限で消えた物の印は捨てる）。
  const keep: Record<string, number> = Object.fromEntries(Object.entries(noticed).filter(([id]) => left.some(m => m.id === id)));
  const out: string[] = [];
  for (const m of left) {
    if (keep[m.id] !== undefined || Date.parse(m.at) + STALE_AFTER_MS > now) continue;
    const role = roleOfName(ctx, m.to);
    const tpmSide = m.to === TPM_PARTY || isTpmRole(role?.role);
    if (role === undefined && !tpmSide) continue;
    const transcript = transcriptOf(ctx, m.to);
    const written = transcript === undefined ? undefined : newestWrite(transcript);
    if (written !== undefined && now - written <= STALE_IDLE_MS) continue;
    const line = await noticeStale(ctx, m, role, tpmSide, written);
    keep[m.id] = line.n;
    out.push(line.text);
  }
  ctx.state.write(STALE_NOTICED_FILE, keep);
  return out;
}

/** 1 通を台帳に書き、要れば班の TPM メンバーへ【incident】を送る。台帳の番号と、命令の結果に出す行を返す。 */
async function noticeStale(ctx: Context, m: Stored, role: RoleRecord | undefined, tpmSide: boolean, written: number | undefined): Promise<{ n: number, text: string }> {
  const who = tpmSide ? 'TPM メンバー' : role?.key ?? m.to;
  const heading = m.labels?.heading;
  const mark = ctx.state.read<WaiterMark>(waiterFile(m.to));
  const alive = mark !== undefined && mark.started !== '' && ctx.procs.startedAt(mark.pid) === mark.started;
  const claimed = claimNamed(ctx, m.to) !== undefined;
  const idle = written === undefined ? '手を動かしているかは見ていない（会話の記録の path を引けない）' : `会話の記録は ${Math.floor((ctx.now().getTime() - written) / 60_000)} 分動いていない`;
  const hand = role === undefined || tpmSide
    ? ''
    : `手: 受け手を閉じて起こし直す（roster close ${role.key} → roster assign ${role.key} --role ${role.role}）${claimed ? '。名乗りが効いているので、受け手の居場所で人が 1 行打っても渡る' : ''}。`;
  const facts = `${who} 宛ての【${heading ?? '?'}】（${m.from} から。${m.at} に送った。id ${m.id}）が ${minutesSince(ctx, m.at)} 分届いていない。${alive ? '待つ者は居るが渡せていない' : '待つ者が居ない'}・${idle}。${hand}`;
  const marks = sameKeyMarks(ctx, m.to);
  const incident = addIncident(ctx, { key: role?.key ?? m.to, source: 'report', type: 'reliability', tags: [STALE_TAG], text: `${facts}見つけた時の同じ Key の名乗りと印: ${JSON.stringify(marks)}` });
  await sendWork(ctx, incidentWork(ctx, incident));
  const told = await tell(ctx, role, tpmSide, incidentBody(incident, tagLines(ctx, incident)));
  return { n: incident.n, text: `届かない頼み: ${facts}台帳 #${incident.n}（${told}）` };
}

/** 受け手の班の TPM メンバーへ【incident】を送る。出す行の字を返す。 */
async function tell(ctx: Context, role: RoleRecord | undefined, tpmSide: boolean, body: string): Promise<string> {
  if (tpmSide || role === undefined) return 'TPM 側の受け手なので、知らせは送っていない';
  const tpm = teamTpmOf(ctx, role);
  const self = rowKeyOf(ctx.env);
  if (tpm === undefined || tpm.address === undefined) return '班の TPM メンバーの宛先が無いので、知らせは送っていない';
  if (tpm.key === self) return 'この命令を打った TPM メンバーが受け持つので、知らせは送っていない';
  const from = self === undefined ? undefined : readRole(ctx, self);
  try {
    await deliverSent(ctx, 'incident', from?.key ?? TPM_PARTY, from?.title ?? TPM_TITLE, tpm.address, body, partyOf(tpm), undefined, {}, true);
    return `班の TPM メンバー（${tpm.title}）に【incident】を送った`;
  }
  catch (e) {
    return `班の TPM メンバー（${tpm.title}）への知らせに落ちた（${e instanceof Error ? e.message : String(e)}）`;
  }
}
