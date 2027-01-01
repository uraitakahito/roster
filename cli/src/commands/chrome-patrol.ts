// 残った Chrome の見回り（t-qsn6・台帳 #2723）。届かない頼みの見回り（stale-mail.ts）と同じく、TPM・Director の側の命令が名乗る時・送る時に
// 5 分ごとに見る。roster chrome start の Chrome が約 27 時間止め忘れられて CPU を 4 つ分使い、Archify の visual-check の Chrome が親の居ない孤児で
// 9 時間残った。どちらも DevOps が load の訳を探して見つけるまで、誰も気づかなかった。
// 止めるのは、使う者が居ないと言える物だけ（起こした Key が名簿に無い・本体が孤児の Archify の Chrome）。名簿に居る者と、Key の無い起こし
// （HUMAN の terminal・TPM 側の行）の Chrome は止めず、2 時間を越えたら台帳と命令の出力で知らせる。
import { readdirSync, realpathSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { CHROME_NAMES } from '../chrome.ts';
import type { Context } from '../context.ts';
import { addIncident, ledgerBlocked } from '../incidents.ts';
import type { ProcRow } from '../mail.ts';
import { readRole, sweepsOrg, teamTpmOf } from '../roster.ts';
import { keyOf, rowKeyOf } from '../self.ts';
import { aliveStarts, realChromeOps, records, stopProfile, stopStarted, type ChromeOps, type StartRecord } from './chrome.ts';
import { incidentWork, sendWork } from './work.ts';
import { SHOT_PROFILE } from './chrome-shot.ts';
import { permitsDir } from '../heavy.ts';
import { recordsOf } from '../heavy-records.ts';

/** roster chrome start の Chrome を「長く残った」と見る長さ（ミリ秒。2 時間）。t-nast の起こした回は 25〜30 分で止めていた。 */
export const CHROME_LONG_MS = 7_200_000;
/** 見回りの間（ミリ秒。5 分）。名乗る時（sweep）は、いつも見る。 */
export const CHROME_CHECK_EVERY_MS = 300_000;
/** 台帳の tag（DevOps が #2723 に付けた物と同じ）。 */
export const CHROME_TAG = 'chrome-left-running';
/** Archify の visual-check が作る一時の profile の名の頭（Archify v3.3.2 の bin/visual-check.mjs）。 */
export const ARCHIFY_PROFILE = 'archify-visual-check-profile-';
/** 使う process の無い Archify の profile の folder を消すまでの古さ（ミリ秒。1 時間）。 */
export const ARCHIFY_DIR_STALE_MS = 3_600_000;
/** 台帳に書いた印（`<pid> <profile>` → 台帳の番号。まだ動いている物だけを持つ）。どの範囲の見回りでも 2 度書かない。 */
const NOTICED_FILE = 'chrome-patrol/noticed.jsonc';

/** 見回りの道具（試験で替える）。 */
export interface ChromePatrolDeps {
  ops: ChromeOps
  /** 一時の folder（Archify の profile の置き場）。 */
  tmp: string
}

/**
 * 見回り（TPM 側の命令が、名乗る時・メンバーへ送る時に呼ぶ）。範囲は staleMail と同じ: 部下の TPM メンバーは自分の班の Key の Chrome だけ、
 * 組織の見回り（Director・組織の上の TPM 側の行・HUMAN の terminal）は全て。止める物（名簿に無い Key・Archify の孤児）と、Key の無い起こしと、
 * 古い Archify の profile の folder は、組織の見回りだけが見る。メンバーの session では何もしない。誤りは呼んだ命令を止めない。
 */
export async function chromePatrol(ctx: Context, options: { sweep: boolean }, deps: ChromePatrolDeps = { ops: realChromeOps, tmp: tmpdir() }): Promise<string[]> {
  if (keyOf(ctx.env) !== undefined) return [];
  if (ledgerBlocked(ctx) !== undefined) return [];
  try {
    return await look(ctx, options, deps);
  }
  catch (e) {
    return [`残った Chrome の見回りを見送った（${e instanceof Error ? e.message : String(e)}）`];
  }
}

async function look(ctx: Context, options: { sweep: boolean }, deps: ChromePatrolDeps): Promise<string[]> {
  const org = sweepsOrg(ctx);
  const self = rowKeyOf(ctx.env);
  const scope = org ? 'org' : encodeURIComponent(self ?? 'org');
  const now = ctx.now().getTime();
  const checkFile = `chrome-patrol/${scope}.check.jsonc`;
  const checked = ctx.state.read<{ at: string }>(checkFile)?.at;
  if (!options.sweep && checked !== undefined && now - Date.parse(checked) < CHROME_CHECK_EVERY_MS) return [];
  ctx.state.write(checkFile, { at: new Date(now).toISOString() });
  const out: string[] = [];
  const alive = aliveStarts(records(ctx), deps.ops);
  const idOf = (r: StartRecord): string => `${String(r.pid)} ${r.profile}`;
  // 印は、まだ動いている物だけを持ち続ける。
  const ids = new Set(alive.map(idOf));
  const keep = (file: string): Record<string, number> => Object.fromEntries(Object.entries(ctx.state.read<Record<string, number>>(file) ?? {}).filter(([id]) => ids.has(id)));
  const written = keep(NOTICED_FILE);
  const toldFile = `chrome-patrol/${scope}.told.jsonc`;
  const told = keep(toldFile);
  for (const r of alive) {
    const role = r.key === undefined ? undefined : readRole(ctx, r.key);
    if (r.key !== undefined && role === undefined) {
      if (org) out.push(await stopOwnerless(ctx, deps.ops, r));
      continue;
    }
    if (now - Date.parse(r.at) <= CHROME_LONG_MS || told[idOf(r)] !== undefined) continue;
    // 部下の TPM メンバーは、自分の班の Key だけ（Key の無い起こしは組織の見回りが見る）。
    if (!org && (role === undefined || role.key === self || teamTpmOf(ctx, role)?.key !== self)) continue;
    const n = written[idOf(r)] ?? await noticeLong(ctx, r);
    written[idOf(r)] = n;
    told[idOf(r)] = n;
    ctx.state.write(NOTICED_FILE, written);
    ctx.state.write(toldFile, told);
    out.push(longLine(ctx, r, n));
  }
  ctx.state.write(NOTICED_FILE, written);
  ctx.state.write(toldFile, told);
  if (org) out.push(...await archifyOrphans(ctx, deps), ...archifyDirs(ctx, deps), ...await shotOrphans(ctx, deps));
  return out;
}

/** 起こしてから今までの分。 */
const minutesSince = (ctx: Context, at: string): number => Math.floor((ctx.now().getTime() - Date.parse(at)) / 60_000);

/** 長さの字（「3 時間 5 分」）。 */
const span = (minutes: number): string => minutes < 60 ? `${String(minutes)} 分` : `${String(Math.floor(minutes / 60))} 時間 ${String(minutes % 60)} 分`;

/** 台帳に書き、castlist の仕事の表へも送る（stale-mail.ts の noticeStale と同じ）。台帳の番号を返す。 */
async function record(ctx: Context, key: string, text: string): Promise<number> {
  const incident = addIncident(ctx, { key, source: 'report', type: 'efficiency', tags: [CHROME_TAG], text });
  await sendWork(ctx, incidentWork(ctx, incident));
  return incident.n;
}

/** 起こした Key が名簿に無い（閉じ方が roster close でなかった）物を止め、止めてから台帳に書く（review-1 の指摘 8）。 */
async function stopOwnerless(ctx: Context, ops: ChromeOps, r: StartRecord): Promise<string> {
  const minutes = minutesSince(ctx, r.at);
  const stopped = await stopStarted(ctx, r, ops);
  const n = await record(ctx, r.key ?? '-', `${r.key ?? '-'} が roster chrome start で起こした Chrome（pid ${String(r.pid)}・profile ${r.profile}・${r.at} から ${span(minutes)}）が、起こした Key が名簿に無いまま動いていた。見回りが止めた（${stopped}）。`);
  return `残った Chrome: ${r.key ?? '-'} は名簿に居ないので止めた: pid ${String(r.pid)}（${span(minutes)}）。台帳 #${String(n)}`;
}

/** 2 時間を越えた物を台帳に書く（止めない）。 */
async function noticeLong(ctx: Context, r: StartRecord): Promise<number> {
  const who = r.key === undefined ? 'Key の無い起こし（HUMAN の terminal か TPM 側の行）が' : `${r.key} が`;
  return await record(ctx, r.key ?? '-', `${who} roster chrome start で起こした Chrome（pid ${String(r.pid)}・CDP の口 ${String(r.port)}・profile ${r.profile}）が、${r.at} から ${span(minutesSince(ctx, r.at))} 動いている（見回りは止めていない）。`);
}

/** 2 時間を越えた物の、命令の出力の 1 行（手つき）。 */
function longLine(ctx: Context, r: StartRecord, n: number): string {
  const hand = r.key === undefined
    ? `起こした者（HUMAN の terminal か TPM 側の行）に確かめて roster chrome stop ${String(r.pid)}`
    : `roster notify ${r.key} で止めるよう伝えるか、使っていないと分かれば roster chrome stop ${String(r.pid)}`;
  return `残った Chrome: ${r.key ?? 'Key の無い起こし'} の pid ${String(r.pid)} が ${span(minutesSince(ctx, r.at))} 動いている（${String(CHROME_LONG_MS / 3_600_000)} 時間を越えた）。手: ${hand}。台帳 #${String(n)}`;
}

/** command line の頭の実行の file の名（path の最後の節）。path に空白があってもよいように、最初の「 -」の前までを path と見る。 */
export function exeName(args: string): string {
  const cut = args.search(/ -/);
  return basename(cut < 0 ? args : args.slice(0, cut));
}

/** Chrome の仲間の実行の file か（本体・Helper・crashpad の handler）。起こし役の見張り（sh）は当たらない。 */
export function isChromeExe(name: string): boolean {
  return CHROME_NAMES.has(name) || name === 'chrome_crashpad_handler' || [...CHROME_NAMES].some(n => name.startsWith(`${n} Helper`));
}

/** command line の中の Archify の profile の path。無ければ undefined。 */
export function archifyProfileIn(args: string): string | undefined {
  return new RegExp(`(?:^|[ =])(/\\S*/${ARCHIFY_PROFILE}[A-Za-z0-9]+)(?=/| |$)`).exec(args)?.[1];
}

/** profile の folder を消してよいか: 一時の folder の直下の、Archify の名の形の folder。 */
function ownedByArchify(profile: string, tmp: string): boolean {
  try {
    return basename(profile).startsWith(ARCHIFY_PROFILE) && realpathSync(dirname(profile)) === realpathSync(tmp);
  }
  catch {
    return false;
  }
}

/**
 * Archify の Chrome の孤児（起こし役の見張りが落ちた時の受け）: 同じ Archify の profile を持つ Chrome の仲間の process の組みのうち、
 * 組みの外に親を持つ物（本体）が、全て親 1 の物。本体を止め、残りを片付け、profile の folder を消してから台帳に書く。
 * 本体がまだ Archify の子なら（使っている）、helper が親 1 でも止めない（review-1 の指摘 3）。ps が読めなければ何もしない。
 */
async function archifyOrphans(ctx: Context, deps: ChromePatrolDeps): Promise<string[]> {
  const rows = ctx.procs.list();
  if (rows === undefined) return [];
  const groups = new Map<string, ProcRow[]>();
  for (const row of rows) {
    const profile = archifyProfileIn(row.args);
    if (profile === undefined || !isChromeExe(exeName(row.args))) continue;
    groups.set(profile, [...groups.get(profile) ?? [], row]);
  }
  const out: string[] = [];
  for (const [profile, group] of groups) {
    const pids = new Set(group.map(r => r.pid));
    const roots = group.filter(r => !pids.has(r.ppid));
    if (roots.length === 0 || roots.some(r => r.ppid !== 1)) continue;
    const own = ownedByArchify(profile, deps.tmp);
    await stopProfile(ctx, deps.ops, roots.map(r => r.pid), profile, own);
    const n = await record(ctx, 'archify', `Archify の Chrome（profile ${profile}・本体 pid ${roots.map(r => String(r.pid)).join('・')}・process ${String(group.length)} 個）が、親の居ない孤児で動いていた。見回りが止めた${own ? '（profile の folder も消した）' : ''}。`);
    out.push(`残った Chrome: Archify の孤児を止めた（pid ${roots.map(r => String(r.pid)).join('・')}・${basename(profile)}）。台帳 #${String(n)}`);
  }
  return out;
}

/** 一時の folder の直下の、使う process の無い、古い Archify の profile の folder を消す（見張りが止めた後・Archify が残した物）。台帳には書かない。 */
function archifyDirs(ctx: Context, deps: ChromePatrolDeps): string[] {
  let base: string;
  let names: string[];
  try {
    base = realpathSync(deps.tmp);
    names = readdirSync(base).filter(n => n.startsWith(ARCHIFY_PROFILE));
  }
  catch {
    return [];
  }
  let removed = 0;
  for (const name of names) {
    const dir = join(base, name);
    try {
      if (ctx.now().getTime() - statSync(dir).mtimeMs <= ARCHIFY_DIR_STALE_MS) continue;
      if (deps.ops.pidsUsing(dir).length > 0 || deps.ops.pidsUsing(join(deps.tmp, name)).length > 0) continue;
      rmSync(dir, { recursive: true, force: true });
      removed += 1;
    }
    catch {
      // 同じ時にほかの見回りが消した物・読めない物は飛ばす。
    }
  }
  return removed === 0 ? [] : [`残った Chrome: 使う process の無い Archify の profile の folder を ${String(removed)} 個消した（${base}）`];
}

/** command line の中の roster chrome shot の profile の path（`roster-shot-<Key>-<回の id>-<印>`）。無ければ undefined。 */
export function shotProfileIn(args: string): string | undefined {
  return new RegExp(`(?:^|[ =])(/\\S*/${SHOT_PROFILE}[A-Za-z0-9.-]+)(?=/| |$)`).exec(args)?.[1];
}

/** profile の名の中の回の id（heavy-runs.jsonl の始まりの行と結ぶ）。 */
const SHOT_ID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-[A-Za-z0-9]+$/;

/**
 * roster chrome shot の Chrome の孤児（roster が SIGKILL・Bash の時間切れで消え、新しい process group の Chrome が残った物。local-102）:
 * profile の名の回の id から heavy-runs.jsonl の始まりの行を引き、その roster の pid が居なければ（始まった時刻で pid の使い回しを見分ける）、
 * 本体を止め、残りを片付け、profile の folder を消してから台帳に書く。始まりの行が無い（Key の無い撮り）時は、本体が全て親 1 の物だけを止める。
 */
async function shotOrphans(ctx: Context, deps: ChromePatrolDeps): Promise<string[]> {
  const rows = ctx.procs.list();
  if (rows === undefined) return [];
  const groups = new Map<string, ProcRow[]>();
  for (const row of rows) {
    const profile = shotProfileIn(row.args);
    if (profile === undefined || !isChromeExe(exeName(row.args))) continue;
    groups.set(profile, [...groups.get(profile) ?? [], row]);
  }
  if (groups.size === 0) return [];
  const starts = recordsOf(permitsDir(ctx)).host.peekRuns()?.starts ?? [];
  const out: string[] = [];
  for (const [profile, group] of groups) {
    const pids = new Set(group.map(r => r.pid));
    const roots = group.filter(r => !pids.has(r.ppid));
    if (roots.length === 0) continue;
    const id = SHOT_ID.exec(basename(profile))?.[1];
    const start = id === undefined ? undefined : starts.find(s => s.id === id);
    if (start === undefined ? roots.some(r => r.ppid !== 1) : start.pid !== undefined && ctx.procs.startedAt(start.pid) !== undefined && (start.started === undefined || ctx.procs.startedAt(start.pid) === start.started)) continue;
    const own = ownedByShot(profile, deps.tmp);
    await stopProfile(ctx, deps.ops, roots.map(r => r.pid), profile, own);
    const who = start === undefined ? 'Key の無い' : `${start.key} の`;
    const n = await record(ctx, start?.key ?? '-', `${who} roster chrome shot の Chrome（profile ${profile}・本体 pid ${roots.map(r => String(r.pid)).join('・')}・process ${String(group.length)} 個${start === undefined ? '' : `・回 ${start.id}・${start.at} から`}）が、起こした roster が居ないまま動いていた。見回りが止めた${own ? '（profile の folder も消した）' : ''}。`);
    out.push(`残った Chrome: roster chrome shot の孤児を止めた（${who}撮り・pid ${roots.map(r => String(r.pid)).join('・')}・${basename(profile)}）。台帳 #${String(n)}`);
  }
  return out;
}

/** profile の folder を消してよいか: 一時の folder の直下の、roster chrome shot の名の形の folder。 */
function ownedByShot(profile: string, tmp: string): boolean {
  try {
    return basename(profile).startsWith(SHOT_PROFILE) && realpathSync(dirname(profile)) === realpathSync(tmp);
  }
  catch {
    return false;
  }
}
