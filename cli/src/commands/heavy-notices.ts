// resource-scheduler（CPU の割り当てのサービス）の知らせの見回り（AI-130 の段 12）。サービスは、人に見てほしい出来事（心拍の切れた回・
// 上限を越えて流れ続けた回・判じ待ちのまま外れた頼み）を「知らせ」として控えるが、読む者が居なかった。届かない頼み（stale-mail.ts）・
// 残った Chrome（chrome-patrol.ts）・Claude Code の枠（claude-stopped.ts）の見回りと同じく、TPM・Director の側の命令が、名乗る時はいつも、
// 送る時は 5 分ごとに見る。host で確かめて片付けられる物（process の居ない回）は片付け、人の手が要る物だけを、台帳と命令の出力に出す。
// 見回りは、メッセージを自分では送らない。サービスの道の間だけ動く（手の道では何もしない）。誤りは、呼んだ命令を止めない。
import type * as ResourceScheduler from '../../gen/resource-scheduler-client/dist-types/index.js';
import type { Context } from '../context.ts';
import { dropFileLock } from '../file-lock.ts';
import { permitsDir } from '../heavy.ts';
import { type NoticeDoor, noticesFor } from '../heavy-notice-door.ts';
import { recordsOf } from '../heavy-records.ts';
import type { Runs } from '../heavy-runs.ts';
import { addIncident, type Incident, ledgerBlocked } from '../incidents.ts';
import { HUMAN_BOSS, readRole, sweepsOrg, teamTpmOf } from '../roster.ts';
import { keyOf, rowKeyOf } from '../self.ts';
import { heavyAskMail } from './messages.ts';
import { takeLock } from './usage.ts';
import { incidentWork, sendWork } from './work.ts';

/** 見回りの間（ミリ秒。5 分）。名乗る時（sweep）は、いつも見る。 */
export const NOTICE_CHECK_EVERY_MS = 300_000;
/** 1 回の見回りの長さの上限（ミリ秒）。越えたら、残りは次の回に回す（TPM の側の命令を待たせない）。 */
export const NOTICE_BUDGET_MS = 5000;
/** 1 回の見回りで扱う知らせの数の上限（残りは次の回）。 */
export const NOTICE_MAX = 20;
/** 台帳の tag。 */
export const NOTICE_TAG = '割り当ての知らせ';
/** 受け取る時に、サービスの記録に残す名。 */
export const NOTICE_BY = 'roster-patrol';
/** 印の鍵の名（usage.ts の takeLock の file になる）。2 つの範囲の見回りが同じ時に動いたら、後の方はその回を見送る（待たない）。 */
const LOCK = 'heavy-notices';
/** 台帳に書いた印（知らせの番号 → 台帳の番号）。まだ受け取っていない知らせの物だけを持つ。keep は、受け取らずに見続ける知らせ（process の居る回）。 */
const NOTICED_FILE = 'heavy-notices/noticed.jsonc';
/** サービスが応えない・見回りが固まっている間の印（戻るまで、台帳に 1 度だけ書く）。 */
const DOWN_FILE = 'heavy-notices/down.jsonc';

interface Mark { n: number, keep?: true }
interface DownMark { since: string, n: number, what: string }

/** 見回りの道具（試験で替える）。 */
export interface HeavyNoticesDeps {
  /** サービスの知らせの口（手の道なら undefined）。 */
  door?: (ctx: Context) => NoticeDoor | undefined
  /** host の控えの回（読めなければ undefined）。 */
  runs?: (ctx: Context) => Runs | undefined
  /** 頼みの id を持つ【ask-devops】と、答えが返っていないか（既定は送ったメッセージの記録から引く）。 */
  mail?: typeof heavyAskMail
  /** 長さを測る時計（ミリ秒）。 */
  clock?: () => number
}

/**
 * 見回り（TPM 側の命令が、名乗る時・メンバーへ送る時に呼ぶ）。メンバーの session では何もしない。
 * - 心拍の切れた回で、host に process が居ない物は、どの範囲の見回りでも片付ける（ReportGone）。
 * - 人へ出す物: 回とサービスの事は組織の見回り（Director・組織の上の TPM 側の行・HUMAN の terminal）、外れた頼みは、頼んだメンバーの班の TPM の見回り。
 */
export async function heavyNotices(ctx: Context, options: { sweep: boolean }, deps: HeavyNoticesDeps = {}): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  if (ledgerBlocked(ctx) !== undefined) return [];
  try {
    return await look(ctx, options, deps);
  }
  catch (e) {
    return [`割り当ての知らせの見回りを見送った（${e instanceof Error ? e.message : String(e)}）`];
  }
}

async function look(ctx: Context, options: { sweep: boolean }, deps: HeavyNoticesDeps): Promise<string[]> {
  const door = (deps.door ?? noticesFor)(ctx);
  if (door === undefined) return [];
  const org = sweepsOrg(ctx);
  const self = rowKeyOf(ctx.env);
  const scope = org ? 'org' : encodeURIComponent(self ?? 'org');
  const now = ctx.now().getTime();
  const checkFile = `heavy-notices/${scope}.check.jsonc`;
  const checked = ctx.state.read<{ at: string }>(checkFile)?.at;
  if (!options.sweep && checked !== undefined && now - Date.parse(checked) < NOTICE_CHECK_EVERY_MS) return [];
  // ほかの範囲の見回りが動いている間は、待たずに見送る（次の回に見る）。
  const held = takeLock(ctx, LOCK);
  if (held === undefined) return [];
  const written: Incident[] = [];
  try {
    ctx.state.write(checkFile, { at: new Date(now).toISOString() });
    return await patrol(ctx, door, { org, self }, deps, written);
  }
  finally {
    dropFileLock(held);
    // 仕事の出来事は、鍵を外した後に送る（castlist が答えない回に、鍵を持ったまま待たない）。
    for (const incident of written) await sendWork(ctx, incidentWork(ctx, incident));
  }
}

/** 回の字（Key・種・pid・始まり。命令の字は入れない）。 */
const runText = (run: ResourceScheduler.Run | undefined, key: string): string =>
  `${key} の回（種 ${run?.kind ?? '?'}・pid ${run?.pid === undefined ? '無し' : String(run.pid)}・${run?.at === undefined ? '?' : run.at.toISOString()} から）`;

async function patrol(ctx: Context, door: NoticeDoor, who: { org: boolean, self: string | undefined }, deps: HeavyNoticesDeps, written: Incident[]): Promise<string[]> {
  const clock = deps.clock ?? Date.now;
  const began = clock();
  const over = (): boolean => clock() - began > NOTICE_BUDGET_MS;
  const out: string[] = [];
  const record = (key: string, type: 'reliability' | 'efficiency', text: string): number => {
    const incident = addIncident(ctx, { key, source: 'watch', type, tags: [NOTICE_TAG], text });
    written.push(incident);
    return incident.n;
  };
  // 組織の見回りは、サービスが動いているかを先に見る（応えない・見回りが固まっている間は、戻るまで 1 度だけ出す）。
  if (who.org) {
    const health = await door.health();
    const down = ctx.state.read<DownMark>(DOWN_FILE);
    if (health !== 'ok') {
      const what = health === 'down' ? '応えない' : 'サービスの見回りが固まっている（healthz が patrolStale）';
      if (down === undefined) {
        const n = record('devops', 'reliability', `resource-scheduler（${door.url}）が${health === 'down' ? '、見回りの呼びに 3 秒応えない' : `応えるが、${what}`}。道の印はサービスの道のまま。`);
        ctx.state.write(DOWN_FILE, { since: ctx.now().toISOString(), n, what } satisfies DownMark);
        out.push(`割り当ての知らせ: resource-scheduler（${door.url}）が${what}。手: 共通の DevOps Engineer メンバーに知らせる（止まったままなら、DevOps が roster heavy path manual --stopped で手の道へ戻す）。台帳 #${String(n)}`);
      }
      if (health === 'down') return out;
    }
    else if (down !== undefined) {
      ctx.state.remove(DOWN_FILE);
      out.push(`割り当ての知らせ: resource-scheduler（${door.url}）が戻った（${down.since} から「${down.what}」だった。台帳 #${String(down.n)}）`);
    }
  }
  const listed = await door.list();
  if (listed === 'down') return out;
  const noticed = ctx.state.read<Record<string, Mark>>(NOTICED_FILE) ?? {};
  // 印は、まだ受け取っていない知らせの物だけを持ち続ける。
  const ids = new Set(listed.map(n => String(n.id)));
  for (const id of Object.keys(noticed)) if (!ids.has(id)) Reflect.deleteProperty(noticed, id);
  const save = (): void => ctx.state.write(NOTICED_FILE, noticed);
  /** 受け取る。台帳に書いた後で受け取りが落ちた物は、印を残し、次の回は受け取りだけをやり直す。 */
  const take = async (notice: ResourceScheduler.Notice): Promise<boolean> => {
    const done = await door.take(notice.id ?? 0, NOTICE_BY);
    if (done) {
      Reflect.deleteProperty(noticed, String(notice.id));
      save();
    }
    return done;
  };
  const notices = listed.slice(0, NOTICE_MAX);

  // 1. 心拍の切れた回: host の控えと ps で確かめ、居ない回はまとめて片付ける。
  const unknown = notices.filter(n => n.kind === 'runUnknown');
  const alive: ResourceScheduler.Notice[] = [];
  /** この host の控えに無く、process を確かめられない回の知らせ。 */
  const unseen = new Set<ResourceScheduler.Notice>();
  if (unknown.length > 0 && !over()) {
    const rows = ctx.procs.list();
    const runs = (deps.runs ?? (c => recordsOf(permitsDir(c)).host.peekRuns()))(ctx);
    const gone: { notice: ResourceScheduler.Notice, id: string, pid?: number, pidStarted?: string }[] = [];
    for (const notice of unknown) {
      const run = notice.run;
      // 心拍が戻った・回が終わった知らせは、黙って受け取る。
      if (run?.id === undefined || run.ended !== undefined || run.unknown === undefined) {
        if (!over()) await take(notice);
        continue;
      }
      const start = runs?.starts.find(s => s.id === run.id);
      // host の控えに終わりの行が在る回は、終わりの知らせがまだ届いていないだけ（控えの列が後で送る）。「居ない」で終えると、長さと終わり方の記録がうそになる。
      if (runs?.ends.has(run.id) === true) continue;
      // ps が読めない回・この host の控えに無い回は、居ないと決めない（居る回を終えないため）。
      if (rows === undefined) continue;
      if (start?.pid === undefined) {
        alive.push(notice);
        unseen.add(notice);
        continue;
      }
      const started = ctx.procs.startedAt(start.pid);
      const here = rows.some(r => r.pid === start.pid);
      const reused = started !== undefined && start.started !== undefined && started !== start.started;
      if (here && !reused) alive.push(notice);
      else gone.push({ notice, id: run.id, pid: start.pid, ...(start.started === undefined ? {} : { pidStarted: start.started }) });
    }
    if (gone.length > 0 && !over()) {
      const cleared = await door.gone(gone.map(({ id, pid, pidStarted }) => ({ id, ...(pid === undefined ? {} : { pid }), ...(pidStarted === undefined ? {} : { pidStarted }) })), NOTICE_BY);
      // バージョンの古いサービス（ReportGone を持たない）・応えない時は、片付けずに残す（出さない。バージョンを上げた後の回で片付く）。
      if (cleared !== 'down' && cleared !== 'old') {
        for (const g of gone) {
          if (!cleared.ended.includes(g.id) && !cleared.cleared.includes(g.id)) continue;
          out.push(`割り当ての知らせ: ${runText(g.notice.run, g.notice.key ?? '?')}は、終わりの知らせが無いまま process が居なくなっていたので、終わった回にした（割り当てを空けない訳が外れる）`);
          if (!over()) await take(g.notice);
        }
      }
    }
  }

  for (const notice of notices) {
    if (over()) break;
    const id = String(notice.id);
    const key = notice.key ?? notice.run?.key ?? notice.ask?.key ?? '-';
    const mark = noticed[id];
    // 2. 心拍が切れたまま process の居る回・host の控えに無い回: 組織の見回りが 1 度だけ出し、受け取らずに見続ける。
    if (notice.kind === 'runUnknown') {
      if (!who.org || !alive.includes(notice) || mark !== undefined) continue;
      const known = !unseen.has(notice);
      const n = record(key, 'reliability', `${runText(notice.run, key)}の心拍が resource-scheduler に 180 秒届いていないが、${known ? 'host に process は居る' : 'この host の控えに回が無く、process を確かめられない'}（見回りは止めていない）。`);
      noticed[id] = { n, keep: true };
      save();
      out.push(`割り当ての知らせ: ${runText(notice.run, key)}の心拍が届いていない（process は${known ? '居る' : '確かめられない'}）。手: 共通の DevOps Engineer メンバーに、心拍の届かない訳を確かめさせる。台帳 #${String(n)}`);
      continue;
    }
    // 3. 上限を越えて流れ続けた回（割り当てはサービスが空けた）: 組織の見回りが出して受け取る。
    if (notice.kind === 'runOverCap') {
      if (!who.org) continue;
      if (mark === undefined) {
        const rows = ctx.procs.list();
        const pid = notice.run?.pid;
        const still = rows === undefined || pid === undefined ? '確かめられない' : rows.some(r => r.pid === pid) ? 'まだ居る' : '居ない';
        const n = record(key, 'efficiency', `${runText(notice.run, key)}が、1 回の上限を越えて流れ続け、resource-scheduler が割り当てを空けた。host に process は${still}。`);
        noticed[id] = { n };
        save();
        out.push(`割り当ての知らせ: ${runText(notice.run, key)}が上限を越えて流れ続けた（割り当ては空けた。process は${still}）。手: ${key} の班の TPM に確かめ、固まっていれば流したメンバーに止めさせる。台帳 #${String(n)}`);
      }
      await take(notice);
      continue;
    }
    // 4. 判じ待ちのまま外れた頼み: 頼んだメンバーの班の TPM の見回り（班の TPM が部下でないメンバーは組織）が見る。
    if (notice.kind === 'askExpired') {
      const role = readRole(ctx, key);
      const tpm = role === undefined ? undefined : teamTpmOf(ctx, role);
      const underling = tpm !== undefined && tpm.boss !== undefined && tpm.boss !== HUMAN_BOSS;
      if (who.org ? underling : tpm?.key !== who.self) continue;
      if (mark === undefined) {
        const ask = notice.ask;
        const mail = ask?.id === undefined ? undefined : (deps.mail ?? heavyAskMail)(ctx, key, ask.id);
        // 答えが返っている（「待つ」の答えの後に残った頼みなど）・メッセージが見つからない頼みは、出さずに受け取る。
        if (mail?.open === true) {
          const n = record(key, 'efficiency', `${key} の CPU の割り当ての頼み（id ${ask?.id ?? '?'}・${String(ask?.minutes ?? '?')} 分）が、DevOps の判じを待つまま resource-scheduler の列から外れた。【ask-devops】（id ${mail.id}）に、まだ答えが返っていない。`);
          noticed[id] = { n };
          save();
          out.push(`割り当ての知らせ: ${key} の割り当ての頼み（id ${ask?.id ?? '?'}）が、答えの無いまま列から外れた。手: DevOps の答えが届いているかを確かめ（班の TPM は roster ask director）、${key} に roster notify ${key} "<頼み直す事>" --reply-to ${mail.id} で伝える。台帳 #${String(n)}`);
        }
      }
      await take(notice);
    }
  }
  save();
  return out;
}
