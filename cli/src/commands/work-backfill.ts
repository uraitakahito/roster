// 仕事の出来事の送り足し（`roster castlist work-backfill`。t-ytmq の計画 4 の段 4）。生きた送り（commands/work.ts）を始める前に起きた出来事を、
// この project の状態の folder の記録（reviews/・log.jsonl・台帳）から組み、生きた送りと同じ id と同じ本文の作りで castlist の PutWork へ 1 度だけ送る。
// 記録は読むだけ。送るのは、境（work/live-since.jsonc の初めて送れた時刻）より前に起きた物だけ（境から後は、生きた送りが送っている）。
//
// by（誰の出来事か）の引き方:
// 1. 起こしの id が分かる物は、castlist に、その起こし（ラベル tpm.launch）でその時刻に稼働していたセッションを聞く。
//    レビューは生きた送りと同じ resolveAsker（頼みを名指すいちばん古い【ask-review】の行の送り手の起こしと、その行の時刻）、
//    done・merged は自分のメッセージの送り手の起こしと、その行の時刻。
// 2. 起こしの id が無い物（前の版の記録と、台帳の件）だけ、課題の Key と役割のラベルで、その時刻に稼働していたセッションを聞く。ちょうど 1 人でなければ送らない。
//
// 生きた送りが諦めた行（work-refused.jsonl の reason が unresolved か expired）も、同じ id で送り直す（境の後に起きた物も）。
// castlist が断った行（work-refused.jsonl の、ほかの行。送り足しが書いた物も）は送らない（送り直しても通らず、断りの行が重なるだけ）。
// 本番の送りは --yes が要る（無ければ dry-run と同じ数を出して止める）。
//
// 控え（状態の folder）:
// - work/backfill.jsonc: 送った行の送り手の時刻と本文（id ごと）。castlist は本文の写しに送り手の時刻も入れるので、打ち直す時は同じ時刻と同じ本文で送る
//   （同じ本文なら 200。by の引き直しの結果が替わっても 409 にしない）。
import type { Context } from '../context.ts';
import { sessionsAt, castlistUrl, keyClaudeSession, launchSession, listWorkIds, putWork, claudeSessionRef, type Reply, type WorkKind } from '../castlist.ts';
import { ownIncidents } from '../incidents.ts';
import type { Review } from '../reviews.ts';
import { TpmError } from '../skill-sets.ts';
import { askLaunchLine, incidentItem, messageItem, readPendingWork, refNotFound, resolveAsker, reviewWork, workReads, WORK_LIVE_FILE, WORK_PENDING_FILE, WORK_REFUSED_FILE, type PendingWork, type StoredWork, type WorkReads } from './work.ts';

/** 送り足した行の送り手の時刻と本文の控え。 */
export const WORK_BACKFILL_FILE = 'work/backfill.jsonc';

/** by の引き方。stored は前の回に送った本文を使う、recorded は記録に session が在った、launch は起こしで、time は Key と役割と時刻で引けた。 */
export type ResolvePath = 'stored' | 'recorded' | 'launch' | 'time' | 'ambiguous' | 'not-found';

/** 控え（work/backfill.jsonc）の形。 */
interface BackfillStore {
  items?: Record<string, { sentAt: string, body: StoredWork }>
}

/** 送りの結果。created は 201、same は 200（同じ本文が在った）、refused は断られた（work-refused.jsonl）、notSent は今は通らない（後で打ち直せば通りうる）。 */
export interface BackfillSent {
  created: number
  same: number
  refused: number
  notSent: number
}

/** 送り足しの結果。status は 0（済んだ）か 1（castlist が応えない・混んでいる・仕事の口を持たない版で止めた）か 2（--yes が無いので送らなかった）。 */
export interface BackfillResult {
  lines: string[]
  status: number
  /** 種類ごとの、by の引き方の数（外した物は入らない）。 */
  counts: Record<WorkKind, Record<ResolvePath, number>>
  /** 外した物: 控え（work/pending.jsonc）に在る・生きた送りで castlist に在る（諦めた行も、在れば外す）・前に castlist が断った（work-refused.jsonl）。 */
  skipped: { pending: number, live: number, refused: number }
  /** 生きた送りが諦めた行（work-refused.jsonl の unresolved・expired）: 外した物を除いて送り直す物（counts にも入る）と、記録に見当たらない物。 */
  retried: { matched: number, unmatched: number }
  /** dry-run では無い。 */
  sent?: BackfillSent
}

/** 記録から組んだ 1 件。who は by の引き方の手がかり。 */
interface Candidate {
  kind: WorkKind
  id: string
  /** by を引く時刻（レビューは頼みを渡した行の時刻か頼んだ時刻、ほかは起きた時刻）。 */
  at: string
  who: { session: string } | { launch: string } | { review: Review } | { key: string, role?: string }
  item: (by: string, sentAt: string) => PendingWork
  /** 生きた送りが諦めた行の送り直し。 */
  retry?: true
}

const KINDS: WorkKind[] = ['review', 'done', 'merged', 'incident'];
const PATHS: ResolvePath[] = ['stored', 'recorded', 'launch', 'time', 'ambiguous', 'not-found'];
const PATH_LABEL: Record<ResolvePath, string> = {
  'stored': '前に送った本文',
  'recorded': '記録の session',
  'launch': '起こしで引けた（matched-by-launch）',
  'time': '時刻で引けた（matched-by-time）',
  'ambiguous': '決まらない（ambiguous）',
  'not-found': '見つからない（not-found）',
};

/** 境より前に起きたか。 */
const before = (at: string, cutoff: number): boolean => Date.parse(at) < cutoff;

/**
 * work-refused.jsonl を分ける。retry は、生きた送りが諦めた行（reason が unresolved か expired）: id → 控えていた by（無ければ undefined）。
 * refused は、castlist が断った行（ほかの行。送り足しが書いた物も）の id。同じ id が両方に在れば、断られた方（送り直しても通らない）。
 */
function refusedRows(ctx: Context): { retry: Map<string, string | undefined>, refused: Set<string> } {
  const rows = ctx.state.lines<{ id?: string, reason?: string, body?: Partial<StoredWork> }>(WORK_REFUSED_FILE).filter(r => r.id !== undefined);
  const gaveUp = (r: { reason?: string }): boolean => r.reason === 'unresolved' || r.reason === 'expired';
  const refused = new Set(rows.filter(r => !gaveUp(r)).map(r => r.id ?? ''));
  return { retry: new Map(rows.filter(r => gaveUp(r) && !refused.has(r.id ?? '')).map(r => [r.id ?? '', r.body?.by])), refused };
}

/**
 * 記録から、境より前に起きた出来事と、生きた送りが諦めた行（retry の id。境の後でも）を組む（id の重なりは初めの 1 つ）。
 * 諦めた行のうち by を控えていた物（done・merged・incident は打ったメンバーの session）は、その by で送る。
 */
function candidates(ctx: Context, reads: WorkReads, cutoff: number, retry: Map<string, string | undefined>): Candidate[] {
  const log = reads.log();
  const reviews = reads.reviews();
  const out: Candidate[] = [];
  /** 送る物か。諦めた行なら印を付ける。 */
  const take = (c: Omit<Candidate, 'id' | 'retry'>, occurred: string): void => {
    const id = c.item('', '').id;
    if (retry.has(id)) {
      const by = retry.get(id);
      out.push({ ...c, id, retry: true, ...(by === undefined ? {} : { who: { session: by } }) });
    }
    else if (before(occurred, cutoff)) out.push({ ...c, id });
  };
  for (const r of reviews) {
    if (r.verdict === undefined || r.reviewedAt === undefined) continue;
    const item = (by: string, sentAt: string): PendingWork => {
      const w = reviewWork(ctx, r, reviews, sentAt);
      return { ...w, body: { ...w.body, by } };
    };
    // 頼んだメンバーの session の記録か、頼みの【ask-review】の行の起こしが在れば resolveAsker で、どちらも無ければ Key と時刻で引く。
    const who = r.askerSession !== undefined ? { session: r.askerSession } : askLaunchLine(r, reads) !== undefined ? { review: r } : { key: r.key };
    take({ kind: 'review', at: r.askedAt, who, item }, r.reviewedAt);
  }
  for (const l of log) {
    if ((l.heading !== 'done' && l.heading !== 'merged') || l.id === undefined || l.at === undefined || l.key === undefined) continue;
    const sent = { id: l.id, at: l.at, key: l.key };
    // merged の本文は「【merged】<PR> <一言>…」（roster report merged）。PR は初めの語。
    const target = l.heading === 'merged' ? (l.text ?? '').replace(/^【merged】/, '').trim().split(/\s+/)[0] || undefined : undefined;
    const fields = l.heading === 'done' ? { kind: 'done' as const } : { kind: 'merged' as const, ...(target === undefined ? {} : { target }) };
    const item = (by: string, sentAt: string): PendingWork => messageItem(ctx, by, sent, fields, sentAt);
    const who = l.sender?.launch !== undefined ? { launch: l.sender.launch } : { key: l.sender?.key ?? l.key };
    take({ kind: l.heading, at: l.at, who, item }, l.at);
  }
  // 台帳は roster を動かす環境に 1 つ。この project の、メンバーが書いた件（roster report incident）だけ。
  for (const i of ownIncidents(ctx)) {
    const type = i.type;
    if (i.source !== 'report' || type === undefined) continue;
    const item = (by: string, sentAt: string): PendingWork => incidentItem(ctx, by, { ...i, type }, sentAt);
    take({ kind: 'incident', at: i.at, who: { key: i.by, role: i.role }, item }, i.at);
  }
  const seen = new Set<string>();
  return out.filter(c => !seen.has(c.id) && seen.add(c.id));
}

/** by を引く。down は、castlist が応えない・混んでいる・断った（続けても通らない。どれかは Reply の kind）。 */
async function resolve(ctx: Context, url: string, reads: WorkReads, c: Candidate): Promise<{ path: ResolvePath, by?: string } | { down: Exclude<Reply, { kind: 'ok' }> }> {
  if ('session' in c.who) return { path: 'recorded', by: c.who.session };
  if ('review' in c.who) {
    const found = await resolveAsker(ctx, url, c.who.review, reads);
    if (found.kind === 'found') return { path: 'launch', by: found.by };
    return found.kind === 'none' ? { path: 'not-found' } : { down: { kind: found.kind } };
  }
  const at = new Date(c.at);
  if ('launch' in c.who) {
    const found = await launchSession(ctx, url, c.who.launch, at);
    if (found.kind === 'found') return { path: 'launch', by: claudeSessionRef(found.sid) };
    return found.kind === 'none' ? { path: 'not-found' } : { down: found };
  }
  // TPM メンバーはラベル tpm.key を持たない（役割のラベルで引く）。
  const labels = [`tpm.project:${ctx.project}`, ...(c.who.key === 'tpm' ? ['tpm.role:tpm'] : [`tpm.key:${c.who.key}`, ...(c.who.role === undefined ? [] : [`tpm.role:${c.who.role}`])])];
  const listed = await sessionsAt(ctx, url, labels, at);
  if (listed.kind !== 'ok') return { down: listed };
  const [only, ...more] = listed.sessions;
  if (only?.id === undefined) return { path: 'not-found' };
  if (more.length > 0) return { path: 'ambiguous' };
  const found = await keyClaudeSession(ctx, url, only.id);
  if (found.kind === 'found') return { path: 'time', by: claudeSessionRef(found.sid) };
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
 * yes が無ければ（dryRun でもなければ）、dryRun と同じ数を出し、--yes を言って status 2 で止める。
 * 控え（work/pending.jsonc）に在る id（生きた送りの行）と、生きた送りで castlist に在る id（work/backfill.jsonc に無い物）は送らない。
 * castlist が応えない・混んでいる・仕事の口を持たない版なら、そこで止めて status 1（送った物は同じ id と送り手の時刻と本文で残るので、打ち直せばよい）。
 * 前に castlist が断った行（work-refused.jsonl の、諦めた行でない物）は送らない。
 */
export async function workBackfill(ctx: Context, options: { dryRun?: boolean, until?: string, yes?: boolean } = {}): Promise<BackfillResult> {
  const url = castlistUrl(ctx);
  if (url === undefined) throw new TpmError('castlist を設定していません（project の folder の設定の castlist か $ROSTER_CASTLIST_URL）');
  const cutoff = cutoffOf(ctx, options);
  const counts = Object.fromEntries(KINDS.map(k => [k, Object.fromEntries(PATHS.map(p => [p, 0]))])) as BackfillResult['counts'];
  const skipped = { pending: 0, live: 0, refused: 0 };
  const stored = ctx.state.read<BackfillStore>(WORK_BACKFILL_FILE)?.items ?? {};
  const pending = new Set(readPendingWork(ctx).map(i => i.id));
  const reads = workReads(ctx);
  const { retry, refused } = refusedRows(ctx);
  const all = candidates(ctx, reads, cutoff.at, retry);
  const retried = { matched: 0, unmatched: [...retry.keys()].filter(id => !all.some(c => c.id === id)).length };
  const head = [`境: ${cutoff.note} より前に起きた物`];
  const stop = (r: Exclude<Reply, { kind: 'ok' }>, done: string, shown: string[] = []): BackfillResult =>
    ({ lines: [...head, ...shown, `${downLine(url, r)}。${done}止めた。castlist を確かめてから打ち直す（送った物は同じ id と送り手の時刻で 1 行のまま）`], status: 1, counts, skipped, retried });

  // 前に castlist が断った行は送らない（送り直しても通らず、断りの行が重なるだけ）。
  let list = all.filter(c => !refused.has(c.id));
  skipped.refused = all.length - list.length;
  const unrefused = list.length;
  list = list.filter(c => !pending.has(c.id));
  skipped.pending = unrefused - list.length;
  // 生きた送りで送った行（境の直後の初めの送りが、控えに溜まっていた境より前の行も送る）は、送り手の時刻が分からないので送らない（違う時刻で送ると 409）。
  if (list.length > 0) {
    const times = list.map(c => Date.parse(c.item('', '').body.occurredAt));
    // 諦めた行は境の後のこともあるので、窓の終わりはいちばん遅い物の後まで延ばす。
    const there = await listWorkIds(ctx, url, new Date(Math.min(...times)), new Date(Math.max(cutoff.at, Math.max(...times) + 1)));
    if (there.kind !== 'ok') return stop(there, '在る行を読めなかったので、');
    const before = list.length;
    list = list.filter(c => !there.ids.has(c.id) || stored[c.id] !== undefined);
    skipped.live = before - list.length;
  }
  retried.matched = list.filter(c => c.retry === true).length;

  // 前の回に送った行は、控えた送り手の時刻と本文のまま送る（by を引き直さない。結果が替わっても同じ本文で 200）。新しい行は by を引く。
  const now = ctx.now().toISOString();
  const items: PendingWork[] = [];
  for (const c of list) {
    const kept = stored[c.id];
    if (kept !== undefined) {
      counts[c.kind].stored += 1;
      items.push({ id: c.id, sentAt: kept.sentAt, body: kept.body });
      continue;
    }
    const r = await resolve(ctx, url, reads, c);
    if ('down' in r) return stop(r.down, `by を引く途中（${items.length} 件を引いた所）で、送る前に`);
    counts[c.kind][r.path] += 1;
    if (r.by !== undefined) items.push(c.item(r.by, now));
  }
  const kindLines = [
    `種類ごとの数と by の引き方（${PATHS.map(p => PATH_LABEL[p]).join('・')}）:`,
    ...KINDS.map(k => `  ${k} ${PATHS.reduce((n, p) => n + counts[k][p], 0)}（${PATHS.map(p => counts[k][p]).join('・')}）`),
    `外した: 前に断られた（${WORK_REFUSED_FILE}）${skipped.refused}・控え（${WORK_PENDING_FILE}）に在る ${skipped.pending}・生きた送りで castlist に在る ${skipped.live}`,
    `生きた送りが諦めた行（${WORK_REFUSED_FILE} の unresolved・expired）: 送り直す ${retried.matched}（上の数に入る）・記録に見当たらない ${retried.unmatched}`,
  ];
  if (options.dryRun === true) {
    return { lines: [...head, ...kindLines, `dry-run なので送っていない（送る物 ${items.length} 件。${WORK_BACKFILL_FILE} も書いていない）`], status: 0, counts, skipped, retried };
  }
  if (options.yes !== true) {
    return { lines: [...head, ...kindLines, `送っていない（送る物 ${items.length} 件。${WORK_BACKFILL_FILE} も書いていない）。この数でよければ、同じ命令に --yes を付けて打つ`], status: 2, counts, skipped, retried };
  }

  // 送る前に、送り手の時刻と本文を控える（途中で止まっても、打ち直しで同じ時刻と本文）。
  if (items.length > 0) ctx.state.write(WORK_BACKFILL_FILE, { items: { ...stored, ...Object.fromEntries(items.map(i => [i.id, { sentAt: i.sentAt, body: i.body }])) } } satisfies BackfillStore);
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
    // by のセッションをまだ castlist が知らない・中の失敗: 今は通らないが、打ち直せば通りうる（控えには残さない。送り足しを打ち直す）。
    else if ((reply.code === 400 && refNotFound(reply.error)) || reply.code >= 500) sent.notSent += 1;
    else {
      sent.refused += 1;
      ctx.state.append(WORK_REFUSED_FILE, { at: ctx.now().toISOString(), id: item.id, code: reply.code, error: reply.error, body: item.body });
    }
  }
  return { lines: [...head, ...kindLines, sentLine()], status: 0, counts, skipped, retried, sent };
}
