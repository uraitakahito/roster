// リクエストの間隔と cache（request interval）の送り足し（`roster castlist interval-backfill`。AI-75 の計画 plan-3 の 6 章）。生きた数え（commands/usage.ts）を始める前の
// API リクエストの間隔と cache を、roster のメンバーの写しから数え、生きた送りと同じ id（`g-<応答の id>`）と同じ本文の作りで castlist の PutRequestInterval へ 1 度だけ送る。
// 命令の前の名 `roster castlist cache-backfill` は、1 つのバージョンの間、help に出さない別名で通す（program.ts。t-wbzy）。
// この file と控えの名（cache-gaps/backfill.jsonc）は、castlist 4.0.0 の改名の前の名のまま残す（控えの名と揃える。t-wbzy の plan-4 の 4.）。
//
// 境は時刻でなく、写しの file ごとの gapFrom（生きた数えがその file を初めて読んだ所。usage/<session>.jsonc）。送り足しは、各 file の gapFrom より前のバイトだけを読む。
// gapFrom の無い file（生きた数えの前に閉じたメンバーの写しと、開いたままでまだ生きた数えが読んでいないメンバーの写しと、その subagent の写し）には、
// 送り足しが自分で gapFrom（その時の使用量の files の offset。無ければ 0）を書く。書くのは、生きた送りと同じセッションごとの鍵（usage/<session>.lock）を取ってから。
// こうすると、どちらが先に回っても境は file ごとに 1 つに決まり、同じリクエストを 2 人が送らない（送り手の時刻の違う同じ id が 409 にならない）。
//
// 読むのは、roster の控え（sessions/*.jsonc）に在るメンバーの写しだけ（castlist のセッションに結べる物だけが送れる）。
// 同じ起こしの session が写しを分け合う時（resume・fork）は、使用量の取り込みと同じく、そのリクエストを数えた session だけが送る（usageCheck と同じ引き方）。
// 30 日より前のリクエストは送らない（castlist の窓は 31 日。写しも 30 日ほどで消える）。
// 本番の送りは --yes が要る（無ければ dry-run と同じ数を出して止める）。dry-run と --yes の無い時は、gapFrom も控えも書かない。
//
// 控え（状態の folder）:
// - cache-gaps/backfill.jsonc: 送った行の送り手の時刻と行（id ごと）。castlist は本文の写しに送り手の時刻も入れるので、打ち直す時は同じ時刻で、
//   控えた行を送る（行の額は、その時の値段の表から決まるので、打ち直すまでに表が替わると、作り直した本文は違い 409 になる。同じ本文なら 200）。
//   行の無い控え（前のバージョンが書いた物）は、作り直した行を送り、控えに足す。
import type { Context } from '../context.ts';
import { castlistUrl, putRequestInterval, type Reply } from '../castlist.ts';
import { readGaps, type GapRow } from '../cache-gaps.ts';
import { dropFileLock } from '../file-lock.ts';
import { TpmError } from '../skill-sets.ts';
import { readRequests } from '../usage.ts';
import { agentFiles, countedIds, GAP_REFUSED_FILE, gapBodyOf, readFrom, readUsageState, sweepOrder, takeLock, transcriptOf, writeUsageState, type UsageSessionRecord } from './usage.ts';

/** 送り足した行の送り手の時刻の控え。 */
export const CACHE_BACKFILL_FILE = 'cache-gaps/backfill.jsonc';

/** 送り足しが読む古さの上限（日）。これより前のリクエストは送らない。 */
export const CACHE_BACKFILL_DAYS = 30;

/** 控え（cache-gaps/backfill.jsonc）の形。 */
interface BackfillStore {
  /** row は送った行（前のバージョンの控えには無い）。 */
  items?: Record<string, { sentAt: string, row?: GapRow }>
}

/** 数えた物。 */
export interface CacheBackfillCounts {
  /** 読んだセッション・写しが見つからないセッション・鍵が取れずに飛ばしたセッション（生きた数えが読んでいる最中。打ち直す）。 */
  sessions: { read: number, missing: number, locked: number }
  /** 読んだ file と、そのうち送り足しが gapFrom を書いた（dry-run では、書く）file。 */
  files: { read: number, bordered: number }
  /** 送る行（外れ・1 分以上空いた当たり）。 */
  send: { miss: number, hit: number }
  /** 送らない物: 1 分未満の当たり・ほかの session の写し（resume・fork で写された物）・30 日より前。 */
  skipped: { short: number, copied: number, old: number }
}

/** 送りの結果。created は 201、same は 200（同じ本文が在った）、refused は断られた（cache-gap-refused.jsonl）、notSent は今は通らない（打ち直せば通りうる）。 */
export interface CacheBackfillSent {
  created: number
  same: number
  refused: number
  notSent: number
}

/** 送り足しの結果。status は 0（済んだ）か 1（castlist が応えない・混んでいる・リクエストの間隔と cache の口を持たないバージョンで止めた）か 2（--yes が無いので送らなかった）。 */
export interface CacheBackfillResult {
  lines: string[]
  status: number
  counts: CacheBackfillCounts
  /** dry-run と --yes の無い時は無い。 */
  sent?: CacheBackfillSent
}

/** 送る行 1 つ（どのセッションの物か）。 */
interface Item {
  sid: string
  row: GapRow
}

/** 止めた訳の 1 行。 */
const downLine = (url: string, r: Exclude<Reply, { kind: 'ok' }>): string =>
  r.kind === 'down'
    ? `castlist（${url}）が応えない`
    : r.kind === 'busy'
      ? `castlist（${url}）が混んでいる（503）`
      : r.code === 404
        ? `castlist（${url}）が、リクエストの間隔と cache の口を持たないバージョン（404。castlist 4.0.0 から）`
        : `castlist（${url}）が断った（${r.code} ${r.error}）`;

/**
 * セッションの写しの file ごとの境（gapFrom）。控えに無い file は、その時の使用量の files の offset（送る途中の控えが在ればその先。無ければ 0）。
 * write なら、生きた送りと同じ鍵を取ってから、無い境を控えに書く（鍵が取れなければ undefined）。
 */
function borders(ctx: Context, record: UsageSessionRecord, paths: string[], write: boolean): { from: Record<string, number>, bordered: number } | undefined {
  const fill = (): { from: Record<string, number>, bordered: number } => {
    const state = readUsageState(ctx, record.session);
    const from: Record<string, number> = { ...state.gapFrom };
    let bordered = 0;
    for (const path of paths) {
      if (from[path] !== undefined) continue;
      from[path] = Math.max(state.files[path] ?? 0, state.pending?.files[path] ?? 0);
      bordered += 1;
    }
    if (write && bordered > 0) writeUsageState(ctx, { ...state, gapFrom: from });
    return { from, bordered };
  };
  if (!write) return fill();
  const held = takeLock(ctx, record.session);
  if (held === undefined) return undefined;
  try {
    return fill();
  }
  finally {
    dropFileLock(held);
  }
}

/**
 * roster のメンバーの写しから、各 file の gapFrom より前のリクエストの間隔と cache の行を作り、castlist へ送る。dryRun は数を出すだけ（送らず、gapFrom も控えも書かない）。
 * yes が無ければ（dryRun でもなければ）、dryRun と同じ数を出し、--yes を言って status 2 で止める。
 * castlist が応えない・混んでいる・リクエストの間隔と cache の口を持たないバージョンなら、そこで止めて status 1（送った物は同じ id と送り手の時刻で残るので、打ち直せばよい）。
 */
export async function cacheBackfill(ctx: Context, options: { dryRun?: boolean, yes?: boolean } = {}): Promise<CacheBackfillResult> {
  const url = castlistUrl(ctx);
  if (url === undefined) throw new TpmError('castlist を設定していません（project の folder の設定の castlist か $ROSTER_CASTLIST_URL）');
  const write = options.dryRun !== true && options.yes === true;
  const counts: CacheBackfillCounts = { sessions: { read: 0, missing: 0, locked: 0 }, files: { read: 0, bordered: 0 }, send: { miss: 0, hit: 0 }, skipped: { short: 0, copied: 0, old: 0 } };
  const oldest = new Date(ctx.now().getTime() - CACHE_BACKFILL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const records = sweepOrder(ctx)
    .map(name => ctx.state.read<UsageSessionRecord>(`sessions/${name}.jsonc`))
    // Codex CLI の会話は見ない（会話の記録の形が違い、リクエストの間隔と cache の行は作らない）。
    .filter((s): s is UsageSessionRecord => s !== undefined && s.cli !== 'codex');
  // 同じ起こしの session が写しを分け合う時は、取り込みがそのリクエストを付けた session（控えの id）が送る。
  // まだ取り込んでいないリクエストは、取り込みと同じ順（起こしの古い順）で、先に読んだ session が送る。
  const owner = new Map<string, string>();
  for (const record of records) {
    for (const id of countedIds(readUsageState(ctx, record.session))) if (!owner.has(id)) owner.set(id, record.session);
  }
  const seenByLaunch = new Map<string, Set<string>>();
  const items: Item[] = [];
  for (const record of records) {
    const transcript = transcriptOf(ctx, record);
    if (transcript === undefined) {
      counts.sessions.missing += 1;
      continue;
    }
    const files = [{ path: transcript, agent: undefined as string | undefined }, ...agentFiles(transcript, record.session)];
    const border = borders(ctx, record, files.map(f => f.path), write);
    if (border === undefined) {
      counts.sessions.locked += 1;
      continue;
    }
    counts.sessions.read += 1;
    counts.files.bordered += border.bordered;
    const seen = seenByLaunch.get(record.launch ?? record.session) ?? new Set<string>();
    seenByLaunch.set(record.launch ?? record.session, seen);
    for (const file of files) {
      counts.files.read += 1;
      const until = border.from[file.path] ?? 0;
      if (until === 0) continue;
      const { lines } = readFrom(file.path, 0, until);
      const agent = file.agent === undefined ? {} : { agent: file.agent };
      const mine = new Set(readRequests(lines, agent).ids.filter(id => (owner.get(id) ?? (seen.has(id) ? undefined : record.session)) === record.session));
      const reading = readGaps(lines, { ...agent, send: id => mine.has(id) });
      for (const id of readRequests(lines).ids) seen.add(id);
      counts.skipped.short += reading.short;
      counts.skipped.copied += reading.unsent;
      for (const row of reading.rows) {
        if (row.at < oldest) {
          counts.skipped.old += 1;
          continue;
        }
        counts.send[row.result] += 1;
        items.push({ sid: record.session, row });
      }
    }
  }

  const stored = ctx.state.read<BackfillStore>(CACHE_BACKFILL_FILE)?.items ?? {};
  const again = items.filter(i => stored[i.row.id] !== undefined).length;
  const total = items.length;
  const head = [
    `境: 写しの file ごとの gapFrom（生きた数えが初めて読んだ所）より前のバイト。${CACHE_BACKFILL_DAYS} 日より前（${oldest} より前）のリクエストは送らない`,
    `読んだセッション ${counts.sessions.read}（写しが見つからない ${counts.sessions.missing}・生きた数えが鍵を持っていて飛ばした ${counts.sessions.locked}）・file ${counts.files.read}（うち gapFrom を${write ? '書いた' : '書く'} ${counts.files.bordered}）`,
    `送る物 ${total}（外れ ${counts.send.miss}・1 分以上空いた当たり ${counts.send.hit}。うち前に送った時刻で送り直す ${again}）`,
    `送らない物: 1 分未満の当たり ${counts.skipped.short}・ほかの session の写し（resume・fork）${counts.skipped.copied}・${CACHE_BACKFILL_DAYS} 日より前 ${counts.skipped.old}`,
    ...(counts.sessions.locked === 0 ? [] : ['鍵で飛ばしたセッションは、生きた数えが済んでから打ち直す（送った行は同じ id と送り手の時刻で 1 行のまま）']),
  ];
  if (options.dryRun === true) {
    return { lines: [...head, `dry-run なので送っていない（送る物 ${total} 件。gapFrom も ${CACHE_BACKFILL_FILE} も書いていない）`], status: 0, counts };
  }
  if (options.yes !== true) {
    return { lines: [...head, `送っていない（送る物 ${total} 件。gapFrom も ${CACHE_BACKFILL_FILE} も書いていない）。この数でよければ、同じ命令に --yes を付けて打つ`], status: 2, counts };
  }

  // 送る前に、送り手の時刻と行を控える（途中で止まっても、打ち直しで同じ時刻と本文）。前に控えた行が在れば、作り直した行でなく、それを送る。
  const now = ctx.now().toISOString();
  const sentAt = (id: string): string => stored[id]?.sentAt ?? now;
  const sending = items.map(i => ({ ...i, row: stored[i.row.id]?.row ?? i.row }));
  if (sending.length > 0) ctx.state.write(CACHE_BACKFILL_FILE, { items: { ...stored, ...Object.fromEntries(sending.map(i => [i.row.id, { sentAt: sentAt(i.row.id), row: i.row }])) } } satisfies BackfillStore);
  const sent: CacheBackfillSent = { created: 0, same: 0, refused: 0, notSent: 0 };
  const sentLine = (): string => `送り: 足した（201）${sent.created}・同じ（200）${sent.same}・断られた ${sent.refused}（${GAP_REFUSED_FILE}）・送らなかった ${sent.notSent}`;
  for (const item of sending) {
    const { id, body } = gapBodyOf(item.sid, item.row);
    const reply = await putRequestInterval(ctx, url, id, body, new Date(sentAt(id)));
    if (reply.kind === 'ok') {
      if (reply.code === 201) sent.created += 1;
      else sent.same += 1;
      continue;
    }
    // 応えない・混んでいる・リクエストの間隔と cache の口を持たないバージョン（404）: 続けても通らない。
    if (reply.kind !== 'refused' || reply.code === 404) {
      return { lines: [...head, sentLine(), `${downLine(url, reply)}。${total} 件のうち ${sent.created + sent.same} 件を送った所で止めた。castlist を確かめてから打ち直す（送った物は同じ id と送り手の時刻で 1 行のまま）`], status: 1, counts, sent };
    }
    // 中の失敗: 今は通らないが、打ち直せば通りうる。
    if (reply.code >= 500) sent.notSent += 1;
    else {
      sent.refused += 1;
      ctx.state.append(GAP_REFUSED_FILE, { at: ctx.now().toISOString(), id, session: item.sid, code: reply.code, error: reply.error, source: 'backfill' });
    }
  }
  return { lines: [...head, sentLine()], status: 0, counts, sent };
}
