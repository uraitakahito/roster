// roster incident timeline <番号|Key>: 件の前後に起きたことを、state の記録から時刻の順に 1 枚のページにして置く。
// TPM メンバーは読まずに、監査の依頼書に URL を貼る（原因を調べるのはメンバー）。メッセージの本文が入るので、roster を動かす環境の外に写さない。
// castlist を設定していれば、行ごとに、その時刻にそのメンバーを務めていたセッションを castlist に聞いて欄に出す（聞けなければ、そう書いてページは置く）。
import { basename, dirname } from 'node:path';
import { isFolderSkipped, type FolderSkipped } from '../config-folders.ts';
import { callboardUrl, castlistUrl } from '../castlist.ts';
import type { Context } from '../context.ts';
import type { GateStop, GuardStop, WaitChange } from '../evidence.ts';
import { incidentLine, incidentNumber, oldNumber, projectName, projectStateOf, readIncidents, requireIncident, requireLedger, writeIncident, type Incident } from '../incidents.ts';
import { HEADINGS, type HeadingId } from '../protocol.ts';
import { isStaffKey, repoMemberKeys, staffKey, subjectOfStaffKey } from '../roster.ts';
import { TpmError } from '../skill-sets.ts';
import { projectStateDirsIn, State } from '../state.ts';
import type { TrackerWrite } from '../tracker/recorded.ts';
import { returnedIds, seenTimes, type Seen } from '../seen.ts';
import { memberSessionsAt, sessionUrl } from './castlist-read.ts';
import { putPage } from './page.ts';
import { roleOf } from './infra.ts';
import { currentHeading, sentLog } from '../renamed.ts';

/** 件の前後を拾う分の既定。 */
export const DEFAULT_MINUTES = 30;
/** 1 行に出す本文の長さ（これより長い本文は切る。全文は log.jsonl にある）。 */
const TEXT_LIMIT = 600;

/** log.jsonl の 1 行（読む欄だけ）。 */
interface Sent {
  at: string
  key: string
  heading: string
  from: string
  to: string
  text: string
  id: string
  /** 前の版の行だけ（送った後 2 秒の内に届いたのを見たか）。 */
  delivered?: boolean
  replyTo?: string
  /** メンバーからメンバーへじかに送った行（レビューの頼みと判定）。 */
  peer?: true
  /** 送ったメンバー（TPM メンバーは tpm）。前の版の行には無い。 */
  sender?: { key: string }
  /** 届くメンバー。前の版の行には無い。 */
  recipient?: { key: string }
  /** メンバーを起こす時の依頼書で渡した頼みの行（メッセージとしては送っていない）。 */
  launch?: true
  /** ほかの project の TPM メンバーとの間の行（roster other-tpm）: 受けた側の project の状態の folder の名。 */
  otherProject?: string
  /** 時系列が足す: ほかの project の TPM メンバーが送った行（その project の log.jsonl から読んだ）なら、その project の状態の folder の名。 */
  from_project?: string
}

/** infra.jsonl の 1 行（読む欄だけ）。 */
interface InfraRun {
  at: string
  env: string
  key?: string
  command: string[]
  status: number
}

/** 時系列の 1 行。 */
export interface TimelineEvent {
  at: string
  /** 何の記録か（メッセージ・課題への書き込み・guard・入口の検査・wait・infra・台帳）。 */
  kind: 'メッセージ' | '課題管理' | 'guard' | '設定' | '入口の検査' | 'wait' | 'infra' | '台帳'
  /** 誰が（差出人の題・メンバーの Key）。 */
  who: string
  /** 何を。 */
  what: string
  /** 添える印（届いた時刻・行き違い・引き金）。 */
  notes: string[]
  /** 件の引き金のメッセージか。 */
  trigger?: boolean
  /** その行の手のメンバー（課題のメンバーは課題の Key、TPM メンバーは tpm）。castlist のセッションを引く。分からない行は undefined。 */
  member?: string
}

const hms = (iso: string): string => iso.slice(11, 19);
const seconds = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 1000);
const cut = (text: string): string => text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT)}…（続きは log.jsonl）` : text;
/** 見た時刻の欄。配った時刻は「届いた」、見せた時刻は「見た」と書き分ける。 */
function seenNote(m: Sent, seen: Seen | undefined, returned: Set<string>): string {
  if (returned.has(m.id)) return '届け違いで返した（宛先のメンバーは見ていない。roster returned show）';
  if (m.launch === true) return 'メンバーを起こす時の依頼書で渡した頼み（メッセージとしては送っていない）';
  // 後ろ半分は、前の版の行が送った時に「まだ届いていない」と書いた時だけ（今の版の行は、送る時に見ない）。
  if (seen === undefined) return `届いた時刻: 分からない${m.delivered === false ? '（送った時は、まだ届いていない）' : ''}`;
  if (seen.by === 'legacy') return '送った時に届いた';
  if (seen.by === 'shown') return `見た: ${hms(seen.at)}（${seconds(m.at, seen.at)} 秒後。届く前に roster が見せた）`;
  return `届いた: ${hms(seen.at)}（${seconds(m.at, seen.at)} 秒後）`;
}

/** 見出しの向き（メンバーから・TPM メンバーから）。知らない見出しは undefined。 */
const direction = (heading: string): 'role' | 'tpm' | undefined => {
  const current = currentHeading(heading);
  return Object.hasOwn(HEADINGS, current) ? HEADINGS[current as HeadingId].from : undefined;
};

/** じかのやりとりの相手の Key（課題のメンバー ⇄ その課題の Staff Engineer メンバー）。 */
const counterpart = (key: string): string => isStaffKey(key) ? subjectOfStaffKey(key) : staffKey(key);

/** 課題管理への書き込みの字（コメントは記録の種類を添えるので、ここに無い）。 */
const TRACKER_OP: Partial<Record<TrackerWrite['op'], string>> = { start: '「進行中」', close: '「済み」' };

/**
 * Key の記録を集めて、時刻の順の行にする。window（from・to の ISO）があれば、その間だけ。
 * メッセージには届いた時刻を添え、届く前に相手が送ったメッセージがあれば「行き違い」の印を付ける。
 */
export function collect(ctx: Context, key: string, window?: { from: string, to: string }, triggerId?: string): TimelineEvent[] {
  // 見た時刻は口から引く（送る前の検査と同じ決め方。時刻が無ければ、送った時刻に倒さず「分からない」にする）。
  const seenAt = seenTimes(ctx, { live: false });
  const returned = returnedIds(ctx);
  // 課題の Key で集めると、その課題の Staff Engineer メンバー（名簿の Key は <課題の Key>.staff）と、Tech Lead メンバーが起こした
  // repo のメンバー（<課題の Key>.<名>。その Staff Engineer メンバーも）の行も入る。repo のメンバーは、起こした時の控えで見分ける（閉じたメンバーは名簿に無い。
  // Key の頭では見ない: 点を含む別の課題の Key（web と web.app）を混ぜない）。
  const keys = new Set([key, ...repoMemberKeys(ctx, key)].flatMap(k => [k, staffKey(k)]));
  const mine = (k: string | undefined): boolean => k !== undefined && keys.has(k);
  // ほかの project の TPM メンバーが、この project へ送った行は、送った側の log.jsonl にある（roster other-tpm）。Key で拾って並べる。
  const own = basename(ctx.state.dir);
  const received = projectStateDirsIn(dirname(ctx.state.dir))
    .filter(d => basename(d) !== own)
    .flatMap(d => sentLog(new State(d)).filter(l => l.otherProject === own && mine(l.key)).map(l => ({ ...l, from_project: basename(d) })));
  const messages: (Sent & { from_project?: string })[] = [...sentLog(ctx.state).filter(l => mine(l.key)), ...received];
  const events: TimelineEvent[] = messages.map((m) => {
    const seen = seenAt(m);
    const arrived = seen?.at;
    const notes = [
      seenNote(m, seen, returned),
      ...(m.replyTo === undefined ? [] : [`返事の先: ${m.replyTo}`]),
      ...(m.from_project !== undefined ? [`ほかの project（${m.from_project}）の TPM メンバーから`] : m.otherProject !== undefined ? [`ほかの project（${m.otherProject}）の TPM メンバーへ`] : []),
    ];
    // 行き違い: これが届く（見せた時刻の方が早ければ、見る）前に、相手が送ったメッセージ。相手は、送り手と受け手の組で見る。じかの物は、記録の行の印（peer）で見分ける
    // （見出しでは見ない。前の版の【ask-review】【review】は TPM メンバーとの間の物で、今までどおり「同じ Key で向きが逆」で数える）。
    // メンバーと TPM メンバーの間の物は、同じ Key で向きが逆の物。じかの物（レビューの頼みと判定）は、課題のメンバーと、その Staff Engineer メンバーの間の、逆向きのじかの物。
    // じかの物を「同じ Key で向きが逆」で数えると、課題のメンバーが続けて TPM メンバーへ送った物や、TPM メンバーからの【notify】まで相手の物に数えてしまう。
    // ほかの project の TPM メンバーとの間の物は、行き違いを探さない（相手の project の記録は、その project の Key で拾い切れない。
    // 同じ Key で向きの逆の物を数えると、自分の project のメンバーとのやりとりを相手の物に数える）。
    if (arrived !== undefined && m.otherProject === undefined) {
      // じかの物の相手は、送り手と受け手のメンバーの組で見る（repo のメンバー ⇄ Tech Lead メンバーのレビューも、課題のメンバー ⇄ Staff Engineer メンバーも）。
      // 組の欄の無い前の版の行は、Key の形（<Key> ⇄ <Key>.staff）で見る。
      const back = (o: Sent): boolean => m.sender !== undefined && m.recipient !== undefined && o.sender !== undefined && o.recipient !== undefined
        ? o.sender.key === m.recipient.key && o.recipient.key === m.sender.key
        : o.key === counterpart(m.key);
      const reply = (o: Sent): boolean => m.peer === true
        ? o.peer === true && back(o)
        : o.peer !== true && o.otherProject === undefined && o.key === m.key && direction(o.heading) !== undefined && direction(o.heading) !== direction(m.heading);
      const crossed = messages.filter(o => reply(o) && o.at > m.at && o.at < arrived);
      if (crossed.length > 0) notes.push(`行き違い: これ${seen?.by === 'shown' ? 'を見る' : 'が届く'}前に、相手が ${crossed.length} 件送った（${crossed.map(o => `【${o.heading}】${hms(o.at)}`).join('・')}）`);
    }
    // 列は、送ったメンバーで決める（Tech Lead メンバーが repo のメンバーへ送った【brief】【dismiss】を、TPM メンバーの列に入れない）。
    // 送り手の欄の無い前の版の行は、見出しの向きで決める（メンバーからなら行の Key、TPM メンバーからなら TPM メンバーの列）。
    const from = direction(m.heading);
    // ほかの project の TPM メンバーが送った行は、この project のメンバーの手でないので、セッションを引かない。
    const member = m.from_project !== undefined ? undefined : m.sender?.key ?? (from === 'role' ? m.key : from === 'tpm' ? 'tpm' : undefined);
    return { at: m.at, kind: 'メッセージ', who: m.from, what: `${cut(m.text)}（id ${m.id}）`, notes, ...(m.id === triggerId ? { trigger: true } : {}), ...(member === undefined ? {} : { member }) };
  });
  for (const w of ctx.state.lines<TrackerWrite>('tracker.jsonl').filter(l => l.issue === key || mine(l.by))) {
    events.push({ at: w.at, kind: '課題管理', who: w.by, what: `${w.issue} に${TRACKER_OP[w.op] ?? `コメント【${w.kind ?? ''}】`}${w.ok ? '' : `（失敗: ${w.error ?? ''}）`}`, notes: [], member: w.by });
  }
  for (const g of ctx.state.lines<GuardStop | FolderSkipped>('guard.jsonl').filter(l => mine(l.by))) {
    // kind の付いた行は止めた回でない（folders に書いた folder を、設定が無いので読み飛ばした。t-3sew）。
    events.push(isFolderSkipped(g)
      ? { at: g.at, kind: '設定', who: g.by, what: `設定の無い folder を読み飛ばした: ${g.folder}`, notes: [g.file], member: g.by }
      : { at: g.at, kind: 'guard', who: g.by, what: `止めた: ${g.command}`, notes: [g.reason], member: g.by });
  }
  for (const g of ctx.state.lines<GateStop>('gate.jsonl').filter(l => mine(l.by))) {
    events.push({ at: g.at, kind: '入口の検査', who: g.by, what: `送るのを止めた（${g.gate}）`, notes: [g.detail], member: g.by });
  }
  for (const w of ctx.state.lines<WaitChange>('waits.jsonl').filter(l => mine(l.by))) {
    events.push({ at: w.at, kind: 'wait', who: w.by, what: w.text, notes: [], member: w.by });
  }
  for (const r of ctx.state.lines<InfraRun>('infra.jsonl').filter(l => l.key === key)) {
    events.push({ at: r.at, kind: 'infra', who: key, what: `${r.env}: ${r.command.join(' ')}`, notes: [`exit ${r.status}`], member: key });
  }
  for (const i of readIncidents(ctx).filter(i => i.project === projectName(ctx) && mine(i.key))) {
    events.push({ at: i.at, kind: '台帳', who: i.by, what: incidentLine(i), notes: [], member: i.by });
  }
  return events
    .filter(e => window === undefined || (e.at >= window.from && e.at <= window.to))
    .sort((a, b) => a.at.localeCompare(b.at));
}

const esc = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/**
 * 行ごとのセッションの欄（HTML）。メンバーの分かる行は、その時刻にそのメンバーを務めていた castlist のセッションを、相関図のパネルへの link で出す。
 * castlist が止まっていれば、その後の行には聞かずに「castlist に聞けない」と書く（ページは置く）。聞けなかった訳は、初めの 1 つを返す。
 */
async function sessionCells(ctx: Context, url: string, events: TimelineEvent[]): Promise<{ cells: string[], failed?: string }> {
  const asked = new Map<string, string>();
  let down = false;
  let failed: string | undefined;
  const cells: string[] = [];
  for (const e of events) {
    if (e.member === undefined) {
      cells.push('-');
      continue;
    }
    if (down) {
      cells.push('castlist に聞けない');
      continue;
    }
    const key = `${e.member} ${e.at}`;
    const had = asked.get(key);
    if (had !== undefined) {
      cells.push(had);
      continue;
    }
    const answer = await memberSessionsAt(ctx, url, e.member, e.at);
    let cell: string;
    if (answer.kind === 'failed') {
      failed ??= answer.reason;
      down = answer.down;
      cell = esc(answer.down ? 'castlist に聞けない' : `castlist に聞けない（${answer.reason}）`);
    }
    else {
      cell = answer.body.sessions.length === 0 ? 'castlist に無い' : answer.body.sessions.map(a => `<a href="${esc(sessionUrl(callboardUrl(ctx), a.id))}">${esc(a.name)}</a>`).join('・');
    }
    asked.set(key, cell);
    cells.push(cell);
  }
  return failed === undefined ? { cells } : { cells, failed };
}

/** 時系列のページの HTML。sessions は行ごとのセッションの欄（HTML。castlist を設定していなければ無く、欄も出さない）。 */
export function render(title: string, lead: string[], events: TimelineEvent[], sessions?: string[]): string {
  const rows = events.map((e, i) => `<tr${e.trigger === true ? ' class="trigger"' : ''}><td class="t">${esc(e.at.slice(0, 10))}<br>${esc(hms(e.at))}</td><td>${esc(e.kind)}</td><td>${esc(e.who)}</td>${sessions === undefined ? '' : `<td>${sessions[i] ?? '-'}</td>`}<td>${esc(e.what)}${e.notes.map(n => `<br><span class="${n.startsWith('行き違い') ? 'cross' : 'note'}">${esc(n)}</span>`).join('')}</td></tr>`);
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>
:root{--bg:#fff;--fg:#1b1b1f;--muted:#5d5d66;--line:#d4d4d8;--soft:#f6f7f9;--warn:#a15c00;--mark:#fff4d6}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#e8e8ea;--muted:#a0a0aa;--line:#3a3a3e;--soft:#202024;--warn:#f0b35a;--mark:#3a3118}}
body{font:15px/1.65 system-ui,sans-serif;max-width:70rem;margin:0 auto;padding:1rem 16px 3rem;background:var(--bg);color:var(--fg)}
h1{font-size:1.3rem}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:.88rem}
th,td{border:1px solid var(--line);padding:.35rem .5rem;vertical-align:top;text-align:left;overflow-wrap:anywhere}th{background:var(--soft);white-space:nowrap}
td.t{white-space:nowrap;font-variant-numeric:tabular-nums}.note{color:var(--muted)}.cross{color:var(--warn);font-weight:600}tr.trigger td{background:var(--mark)}
</style></head><body>
<h1>${esc(title)}</h1>
${lead.map(l => `<p>${esc(l)}</p>`).join('\n')}
<p class="note">時刻は UTC（日本の時刻は +9 時間）。roster が state に残した記録から作った。メッセージの本文が入るので、roster を動かす環境の外に写さない。色の付いた行は、件の引き金のメッセージ。</p>
<div class="scroll"><table>
<tr><th>時刻</th><th>記録</th><th>誰が</th>${sessions === undefined ? '' : '<th>セッション</th>'}<th>何を</th></tr>
${rows.join('\n')}
</table></div>
</body></html>
`;
}

/**
 * 件の番号か課題の Key を受け、時系列のページを置いて URL を返す。
 * 番号なら、引き金のメッセージの前後 minutes 分を拾い、件に URL を結ぶ。引き金が無い件は、出来事がいつかが分からない
 * （件は、出来事のしばらく後に書かれることが多い）ので、その Key の初めから、件を書いた minutes 分後までを拾う。
 * Key なら、その Key の記録をみな拾う。
 */
export async function incidentTimeline(ctx: Context, target: string, options: { minutes?: number } = {}): Promise<string[]> {
  const minutes = options.minutes ?? DEFAULT_MINUTES;
  if (!Number.isFinite(minutes) || minutes <= 0) throw new TpmError('--minutes は 1 以上の数にしてください');
  // 件を名指した時は、件に時系列の URL を書くので、台帳が使えない間はページを置く前に止める。
  // 数・#数は件の番号。<字>#<数> は、移した時に振り直した件の元の番号に当たる時だけ件で、当たらなければ Key（roster#330 など）。
  const plain = /^#?[1-9]\d*$/.test(target);
  if (plain) requireLedger(ctx);
  const n = plain ? String(incidentNumber(ctx, target)) : oldNumber(ctx, target)?.toString();
  if (n !== undefined && !plain) requireLedger(ctx);
  let incident: Incident | undefined;
  let events: TimelineEvent[];
  let title: string;
  let lead: string[];
  let key = target;
  if (n === undefined) {
    events = collect(ctx, key);
    title = `${key} の時系列`;
    lead = [`${key} の記録をみな並べた（${events.length} 行）。`];
  }
  else {
    incident = requireIncident(ctx, Number(n));
    key = incident.key;
    // 件の記録は、件の project の状態の folder にある（ほかの project の件なら、その folder を読む。ページは今の居場所の project に置く）。
    const home = incident.project === projectName(ctx) ? ctx : { ...ctx, state: projectStateOf(ctx, incident.project) };
    const trigger = incident.msg === undefined ? undefined : sentLog(home.state).find(l => l.id === incident?.msg);
    const center = Date.parse(trigger?.at ?? incident.at);
    const window = { from: trigger === undefined ? '' : new Date(center - minutes * 60_000).toISOString(), to: new Date(center + minutes * 60_000).toISOString() };
    events = collect(home, key, window, incident.msg);
    title = `台帳 #${incident.n}（${key}）の時系列`;
    lead = [
      `件: ${incidentLine(incident)}`,
      trigger === undefined
        ? `引き金のメッセージが${incident.msg === undefined ? '書かれていない' : `（id ${incident.msg}）log.jsonl に無い`}ので、${key} の初めから、件を書いた時刻（${hms(incident.at)}）の ${minutes} 分後までの記録を並べた（${events.length} 行）。`
        : `引き金のメッセージ（${hms(trigger.at)}）の前後 ${minutes} 分の、${key} の記録（${events.length} 行）。`,
    ];
  }
  if (events.length === 0) throw new TpmError(`${key} の記録がありません（Key を確かめる。記録は state の log.jsonl など）`);
  const castlist = castlistUrl(ctx);
  const sessions = castlist === undefined ? undefined : await sessionCells(ctx, castlist, events);
  if (castlist !== undefined) {
    const failed = sessions?.failed === undefined ? '' : `聞けなかった行がある: ${sessions.failed}`;
    lead.push(`セッションの欄は、castlist（${castlist}）に、その時刻にそのメンバー（課題のメンバーは課題の Key、TPM メンバーは tpm）を務めていたセッションを聞いた答え（名は、画面のサーバー lightboard の相関図のパネルへの link）。${failed}`);
  }
  const { url } = await putPage(ctx, { text: render(title, lead, events, sessions?.cells) }, 'timeline', key);
  if (incident !== undefined) writeIncident(ctx, { ...incident, timeline: url });
  // 番号は roster を動かす環境に 1 つなので、ほかの project の件なら、その project を名指す（古い番号のつもりで打ったメンバーが気づくように）。
  const elsewhere = incident !== undefined && incident.project !== projectName(ctx) && roleOf(ctx.env) !== 'auditor' ? [`件の project: ${incident.project}（この居場所の project と違う。番号は roster を動かす環境に 1 つ。移す前の番号なら <project>#<番号> で名指す）`] : [];
  return [`時系列を置いた（${events.length} 行）: ${url}`, ...(incident === undefined ? [] : [`件に結んだ: #${incident.n}`]), ...elsewhere];
}
