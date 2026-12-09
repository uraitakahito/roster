// 仕事の出来事の送り足し（`roster castlist work-backfill`。t-ytmq の計画 4 の段 4）。生きた送り（commands/work.ts）を始める前に起きた出来事を、
// この project の状態の folder の記録（reviews/・log.jsonl・台帳）から組み、生きた送りと同じ id と同じ本文の作りで castlist の PutWork へ 1 度だけ送る。
// 記録は読むだけ。送るのは、境（work/live-since.jsonc の初めて送れた時刻）より前に起きた物だけ（境から後は、生きた送りが送っている）。
//
// by（誰の出来事か）の引き方:
// 1. 起こしの id が分かる物（レビューは頼みを渡した【ask-review】のいちばん古い行の送り手の起こしと、その行の時刻（askLine）、
//    done・merged は自分のメッセージの送り手の起こし）は、
//    castlist に、その起こし（ラベル tpm.launch）でその時刻に稼働していたアクターを聞く（生きた送りの launchSession と同じ）。
// 2. 起こしの id が無い物（前の版の記録と、台帳の件）だけ、課題の Key と役割のラベルで、その時刻に稼働していたアクターを聞く。ちょうど 1 人でなければ送らない。
//
// 控え（状態の folder）:
// - work/backfill.jsonc: 送った行の送り手の時刻（id ごと）。castlist は本文の写しに送り手の時刻も入れるので、打ち直す時は同じ時刻で送る（同じ本文なら 200）。
import type { Context } from '../context.ts';
import { actorsAt, castlistUrl, keySession, launchSession, listWorkIds, putWork, sessionRef, type Reply, type WorkKind } from '../castlist.ts';
import { ownIncidents } from '../incidents.ts';
import type { Party } from '../party.ts';
import { parsePullName, readReviews, type Review } from '../reviews.ts';
import { TpmError } from '../skill-sets.ts';
import { incidentItem, messageItem, readPendingWork, refNotFound, reviewWork, WORK_LIVE_FILE, WORK_PENDING_FILE, WORK_REFUSED_FILE, type PendingWork } from './work.ts';

/** 送り足した行の送り手の時刻の控え。 */
export const WORK_BACKFILL_FILE = 'work/backfill.jsonc';

/** by の引き方。recorded は頼みの記録に session が在った、launch は起こしで、time は Key と役割と時刻で引けた。 */
export type ResolvePath = 'recorded' | 'launch' | 'time' | 'ambiguous' | 'not-found';

/** 送りの結果。created は 201、same は 200（同じ本文が在った）、refused は断られた（work-refused.jsonl）、notSent は今は通らない（後で打ち直せば通りうる）。 */
export interface BackfillSent {
  created: number
  same: number
  refused: number
  notSent: number
}

/** 送り足しの結果。status は 0（済んだ）か 1（castlist が応えない・仕事の口を持たない版で止めた）。 */
export interface BackfillResult {
  lines: string[]
  status: number
  /** 種類ごとの、by の引き方の数（外した物は入らない）。 */
  counts: Record<WorkKind, Record<ResolvePath, number>>
  /** 外した物: 控え（work/pending.jsonc）に在る・生きた送りで castlist に在る。 */
  skipped: { pending: number, live: number }
  /** dry-run では無い。 */
  sent?: BackfillSent
}

/** 記録から組んだ 1 件。who は by の引き方の手がかり。 */
interface Candidate {
  kind: WorkKind
  id: string
  /** by を引く時刻（レビューは頼みを渡した行の時刻か頼んだ時刻、ほかは起きた時刻）。 */
  at: string
  who: { session: string } | { launch: string } | { key: string, role?: string }
  item: (by: string, sentAt: string) => PendingWork
}

const KINDS: WorkKind[] = ['review', 'done', 'merged', 'incident'];
const PATHS: ResolvePath[] = ['recorded', 'launch', 'time', 'ambiguous', 'not-found'];
const PATH_LABEL: Record<ResolvePath, string> = {
  'recorded': '頼みの記録',
  'launch': '起こしで引けた（matched-by-launch）',
  'time': '時刻で引けた（matched-by-time）',
  'ambiguous': '決まらない（ambiguous）',
  'not-found': '見つからない（not-found）',
};

/** 送った記録の行のうち、ここで読む欄。 */
export interface LogLine {
  id?: string
  at?: string
  key?: string
  heading?: string
  text?: string
  sender?: Party
}

/**
 * レビューの頼みを渡した【ask-review】の行のうち、送り手の起こしの分かるいちばん古い物の、起こしの id と送った時刻。
 * 頼みの ask（の行）か、本文の「頼み: #番号 …」にその頼みの番号を持つ、同じ Key の行から選ぶ。
 * レビューの担当を起こし直すと、頼みの ask は新しい行（送り手は、頼んだ担当の今の起こし）に替わるので、ask だけを見ると、頼んだ時の起こしを外す。
 * 起こしと時刻は同じ行から取る（今の起こしを、頼んだ時刻で聞くと当たらない）。
 */
export function askLine(log: LogLine[], review: Pick<Review, 'n' | 'key' | 'ask'>): { launch: string, at: string } | undefined {
  const mentions = (text: string): boolean => (/頼み: ((?:#\d+ )+)/.exec(text)?.[1] ?? '').split(' ').includes(`#${review.n}`);
  const lines = log.filter(l => l.heading === 'ask-review' && l.sender?.launch !== undefined && l.at !== undefined
    && (l.id === review.ask || (l.key === review.key && mentions(l.text ?? ''))));
  const oldest = lines.reduce<LogLine | undefined>((a, b) => (a === undefined || Date.parse(b.at ?? '') < Date.parse(a.at ?? '') ? b : a), undefined);
  return oldest?.sender?.launch === undefined || oldest.at === undefined ? undefined : { launch: oldest.sender.launch, at: oldest.at };
}

/** 境より前に起きたか。 */
const before = (at: string, cutoff: number): boolean => Date.parse(at) < cutoff;

/** 記録から、境より前に起きた出来事を組む（id の重なりは初めの 1 つ）。 */
function candidates(ctx: Context, cutoff: number): Candidate[] {
  const log = ctx.state.lines<LogLine>('log.jsonl');
  const reviews = readReviews(ctx);
  const out: Candidate[] = [];
  for (const r of reviews) {
    if (r.verdict === undefined || r.reviewedAt === undefined || !before(r.reviewedAt, cutoff)) continue;
    const item = (by: string, sentAt: string): PendingWork => {
      const w = reviewWork(ctx, r, reviews, sentAt);
      // PR は、書き方が違っても（`<owner>/<repo>#<番号>` も）同じ URL に揃え、種類を pr にする（merged と同じ）。
      const pull = parsePullName(r.url);
      return { ...w, body: { ...w.body, by, ...(pull === undefined ? {} : { target: pull.url, targetKind: 'pr' as const }) } };
    };
    const ask = askLine(log, r);
    const who = r.askerSession !== undefined ? { session: r.askerSession } : ask !== undefined ? { launch: ask.launch } : { key: r.key };
    out.push({ kind: 'review', id: item('', '').id, at: ask?.at ?? r.askedAt, who, item });
  }
  for (const l of log) {
    if ((l.heading !== 'done' && l.heading !== 'merged') || l.id === undefined || l.at === undefined || l.key === undefined || !before(l.at, cutoff)) continue;
    const sent = { id: l.id, at: l.at, key: l.key };
    // merged の本文は「【merged】<PR> <一言>…」（roster report merged）。PR は初めの語。
    const target = l.heading === 'merged' ? (l.text ?? '').replace(/^【merged】/, '').trim().split(/\s+/)[0] || undefined : undefined;
    const fields = l.heading === 'done' ? { kind: 'done' as const } : { kind: 'merged' as const, ...(target === undefined ? {} : { target }) };
    const item = (by: string, sentAt: string): PendingWork => messageItem(ctx, by, sent, fields, sentAt);
    const who = l.sender?.launch !== undefined ? { launch: l.sender.launch } : { key: l.sender?.key ?? l.key };
    out.push({ kind: l.heading, id: item('', '').id, at: l.at, who, item });
  }
  // 台帳は機械に 1 つ。この project の、担当が書いた件（roster report incident）だけ。
  for (const i of ownIncidents(ctx)) {
    const type = i.type;
    if (i.source !== 'report' || type === undefined || !before(i.at, cutoff)) continue;
    const item = (by: string, sentAt: string): PendingWork => incidentItem(ctx, by, { ...i, type }, sentAt);
    out.push({ kind: 'incident', id: item('', '').id, at: i.at, who: { key: i.by, role: i.role }, item });
  }
  const seen = new Set<string>();
  return out.filter(c => !seen.has(c.id) && seen.add(c.id));
}

/** by を引く。down は、castlist が応えない・混んでいる・断った（続けても通らない）。 */
async function resolve(ctx: Context, url: string, c: Candidate): Promise<{ path: ResolvePath, by?: string } | { down: Exclude<Reply, { kind: 'ok' }> }> {
  if ('session' in c.who) return { path: 'recorded', by: c.who.session };
  const at = new Date(c.at);
  if ('launch' in c.who) {
    const found = await launchSession(ctx, url, c.who.launch, at);
    if (found.kind === 'found') return { path: 'launch', by: sessionRef(found.sid) };
    return found.kind === 'none' ? { path: 'not-found' } : { down: found };
  }
  // TPM 担当はラベル tpm.key を持たない（役割のラベルで引く）。
  const labels = [`tpm.project:${ctx.project}`, ...(c.who.key === 'tpm' ? ['tpm.role:tpm'] : [`tpm.key:${c.who.key}`, ...(c.who.role === undefined ? [] : [`tpm.role:${c.who.role}`])])];
  const listed = await actorsAt(ctx, url, labels, at);
  if (listed.kind !== 'ok') return { down: listed };
  const [only, ...more] = listed.actors;
  if (only?.id === undefined) return { path: 'not-found' };
  if (more.length > 0) return { path: 'ambiguous' };
  const found = await keySession(ctx, url, only.id);
  if (found.kind === 'found') return { path: 'time', by: sessionRef(found.sid) };
  return found.kind === 'none' ? { path: 'not-found' } : { down: found };
}

/** 止めた訳の 1 行。 */
const downLine = (url: string, r: Exclude<Reply, { kind: 'ok' }>): string =>
  r.kind === 'down' ? `castlist（${url}）が応えない` : r.kind === 'busy' ? `castlist（${url}）が混んでいる（503）` : `castlist（${url}）が断った（${r.code} ${r.error}）`;

/** 境を決める。live-since が無く --until も無ければ、dry-run は今を境にし、本番は断る。 */
function cutoffOf(ctx: Context, options: { dryRun?: boolean, until?: string }): { at: number, note: string } {
  const live = ctx.state.read<{ at?: string }>(WORK_LIVE_FILE)?.at;
  const until = options.until === undefined ? undefined : Date.parse(options.until);
  if (until !== undefined && Number.isNaN(until)) throw new TpmError(`--until は ISO 8601 の時刻で書いてください: ${options.until ?? ''}`);
  if (live !== undefined) {
    const at = Date.parse(live);
    // --until が初めて送れた時刻より後なら、生きた送りと重ならないよう、初めて送れた時刻を境にする。
    return until !== undefined && until < at
      ? { at: until, note: `--until の ${new Date(until).toISOString()}` }
      : { at, note: `${WORK_LIVE_FILE} の初めて送れた時刻 ${new Date(at).toISOString()}` };
  }
  if (until !== undefined) return { at: until, note: `--until の ${new Date(until).toISOString()}（${WORK_LIVE_FILE} がまだ無い）` };
  if (options.dryRun === true) {
    const now = ctx.now().getTime();
    return { at: now, note: `今 ${new Date(now).toISOString()}（${WORK_LIVE_FILE} がまだ無いので、dry-run は今を境にした。本番は --until が要る）` };
  }
  throw new TpmError(`${WORK_LIVE_FILE} がありません（生きた送りがまだ 1 度も通っていない）。境が決まらないので送りません。境を --until <ISO 8601 の時刻> で渡すか、生きた送りが通ってから打ち直してください`);
}

/**
 * 記録から、境より前の仕事の出来事を castlist へ送る。dryRun は、by を引くまで（castlist は GET だけ）で数を出し、送らず、控えも書かない。
 * 控え（work/pending.jsonc）に在る id（生きた送りの行）と、生きた送りで castlist に在る id（work/backfill.jsonc に無い物）は送らない。
 * castlist が応えない・混んでいる・仕事の口を持たない版なら、そこで止めて status 1（送った物は同じ id と送り手の時刻で残るので、打ち直せばよい）。
 */
export async function workBackfill(ctx: Context, options: { dryRun?: boolean, until?: string } = {}): Promise<BackfillResult> {
  const url = castlistUrl(ctx);
  if (url === undefined) throw new TpmError('castlist を設定していません（project の folder の設定の castlist か $ROSTER_CASTLIST_URL）');
  const cutoff = cutoffOf(ctx, options);
  const counts = Object.fromEntries(KINDS.map(k => [k, Object.fromEntries(PATHS.map(p => [p, 0]))])) as BackfillResult['counts'];
  const skipped = { pending: 0, live: 0 };
  const stored = ctx.state.read<{ sentAt?: Record<string, string> }>(WORK_BACKFILL_FILE)?.sentAt ?? {};
  const pending = new Set(readPendingWork(ctx).map(i => i.id));
  const all = candidates(ctx, cutoff.at);
  const head = [`境: ${cutoff.note} より前に起きた物`];
  const stop = (r: Exclude<Reply, { kind: 'ok' }>, done: string, shown: string[] = []): BackfillResult =>
    ({ lines: [...head, ...shown, `${downLine(url, r)}。${done}止めた。castlist を確かめてから打ち直す（送った物は同じ id と送り手の時刻で 1 行のまま）`], status: 1, counts, skipped });

  let list = all.filter(c => !pending.has(c.id));
  skipped.pending = all.length - list.length;
  // 生きた送りで送った行（境の直後の初めの送りが、控えに溜まっていた境より前の行も送る）は、送り手の時刻が分からないので送らない（違う時刻で送ると 409）。
  if (list.length > 0) {
    const from = new Date(Math.min(...list.map(c => Date.parse(c.item('', '').body.occurredAt))));
    const there = await listWorkIds(ctx, url, from, new Date(cutoff.at));
    if (there.kind !== 'ok') return stop(there, '在る行を読めなかったので、');
    const before = list.length;
    list = list.filter(c => !there.ids.has(c.id) || stored[c.id] !== undefined);
    skipped.live = before - list.length;
  }

  const resolved: { c: Candidate, by: string }[] = [];
  for (const c of list) {
    const r = await resolve(ctx, url, c);
    if ('down' in r) return stop(r.down, `by を引く途中（${resolved.length} 件を引いた所）で、送る前に`);
    counts[c.kind][r.path] += 1;
    if (r.by !== undefined) resolved.push({ c, by: r.by });
  }
  const kindLines = [
    `種類ごとの数と by の引き方（${PATHS.map(p => PATH_LABEL[p]).join('・')}）:`,
    ...KINDS.map(k => `  ${k} ${PATHS.reduce((n, p) => n + counts[k][p], 0)}（${PATHS.map(p => counts[k][p]).join('・')}）`),
    `外した: 控え（${WORK_PENDING_FILE}）に在る ${skipped.pending}・生きた送りで castlist に在る ${skipped.live}`,
  ];
  if (options.dryRun === true) {
    return { lines: [...head, ...kindLines, `dry-run なので送っていない（送る物 ${resolved.length} 件。${WORK_BACKFILL_FILE} も書いていない）`], status: 0, counts, skipped };
  }

  // 送り手の時刻は、前の回に控えた物を使う（同じ本文にして 200 にする）。送る前に控える（途中で止まっても、打ち直しで同じ時刻）。
  const now = ctx.now().toISOString();
  const items = resolved.map(({ c, by }) => c.item(by, stored[c.id] ?? now));
  if (items.length > 0) ctx.state.write(WORK_BACKFILL_FILE, { sentAt: { ...stored, ...Object.fromEntries(items.map(i => [i.id, i.sentAt])) } });
  const sent: BackfillSent = { created: 0, same: 0, refused: 0, notSent: 0 };
  const sentLine = (): string => `送り: 足した（201）${sent.created}・同じ（200）${sent.same}・断られた ${sent.refused}（${WORK_REFUSED_FILE}）・送らなかった ${sent.notSent}`;
  for (const item of items) {
    const { occurredAt, by, ...rest } = item.body;
    const reply = await putWork(ctx, url, item.id, { ...rest, by: by ?? '', occurredAt: new Date(occurredAt) }, new Date(item.sentAt));
    if (reply.kind === 'ok') {
      if (reply.code === 201) sent.created += 1;
      else sent.same += 1;
    }
    // 応えない・混んでいる・仕事の口を持たない版（型の無い 404）: 続けても通らない。
    else if (reply.kind !== 'refused' || reply.code === 404) {
      return { ...stop(reply, `${items.length} 件のうち ${sent.created + sent.same} 件を送った所で`, [...kindLines, sentLine()]), sent };
    }
    // by のアクターをまだ castlist が知らない・中の失敗: 今は通らないが、打ち直せば通りうる（控えには残さない。送り足しを打ち直す）。
    else if ((reply.code === 400 && refNotFound(reply.error)) || reply.code >= 500) sent.notSent += 1;
    else {
      sent.refused += 1;
      ctx.state.append(WORK_REFUSED_FILE, { at: ctx.now().toISOString(), id: item.id, code: reply.code, error: reply.error, body: item.body });
    }
  }
  return { lines: [...head, ...kindLines, sentLine()], status: 0, counts, skipped, sent };
}
