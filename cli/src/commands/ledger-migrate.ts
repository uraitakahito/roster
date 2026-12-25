// roster incident migrate: project ごとの古い台帳（状態の folder の incidents/）を、roster を動かす環境に 1 つの台帳（ledger/）へ 1 度だけ移す（AI-61）。
// 番号を残す project（--keep。既定は打った居場所の project）の件は番号のまま、ほかの project の件は元の時刻の順に、その後ろの番号を振り、元の番号を was に残す。
// 移す間は、鍵（ledger/migrating.lock）と、済みの印（ledger/migrated.jsonc）が無いことで、台帳に書く命令が断られる（incidents.ts の ledgerBlocked）。
// 古い folder は消さない（読むだけ。--undo だけが書き戻す）。落ち着いた後に --retire が incidents.retired/ に名を替えて退ける（t-jdcu）。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, renameSync, rmdirSync } from 'node:fs';
import { hostname } from 'node:os';
import { basename, join } from 'node:path';
import type { Command } from 'commander';
import { createContext, type Context } from '../context.ts';
import { actor } from '../evidence.ts';
import { legacyLedgers, ledger, ledgerDir, projectName, projectStateOf, readIncidentsAsWritten, readMark, RETIRED, type Incident, type LedgerMark } from '../incidents.ts';
import { TpmError } from '../skill-sets.ts';
import { State } from '../state.ts';
import { roleOf } from './infra.ts';

const LOCK = 'migrating.lock';
const MARK = 'migrated.jsonc';

/** 移しの鍵。written は、移しが ledger/ に書いた file（--reset が消すのは、これと鍵だけ）。 */
interface Lock {
  at: string
  by: { by: string, role: string }
  /** 移しの process（動いている間は --reset を断る）。 */
  pid: number
  host: string
  written: string[]
}

/** 鍵を取った移しの process が、この環境でまだ動いているか。 */
function alive(lock: Lock): boolean {
  if (lock.host !== hostname()) return false;
  try {
    process.kill(lock.pid, 0);
    return true;
  }
  catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** 古い台帳の 1 件（project・was の欄は無い）。 */
type Legacy = Omit<Incident, 'project' | 'was'>;

/** 古い台帳から読んだ 1 件と、その project と中身の hash。 */
interface Source {
  project: string
  incident: Legacy
  hash: string
}

/** 鍵の順をそろえた JSON（同じ中身なら、書いた順によらず同じ字）。 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** 件の中身の hash。 */
const hashOf = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');

/** hash の表の鍵。 */
const keyOf = (project: string, n: number): string => `${project}#${n}`;

/** 古い台帳の件をみな読む（project の名・番号の順）。folder を名指せば、退けた incidents.retired/ を読む。 */
function readLegacy(ctx: Context, folder = 'incidents'): Source[] {
  return legacyLedgers(ctx, folder).flatMap((dir) => {
    const state = new State(dir);
    const project = basename(dir);
    return state.list(folder)
      .map(name => state.read<Legacy>(`${folder}/${name}.jsonc`))
      .filter(i => i !== undefined)
      .map(incident => ({ project, incident, hash: hashOf(incident) }));
  }).sort((a, b) => a.project.localeCompare(b.project) || a.incident.n - b.incident.n);
}

/** 台帳の 1 件から、古い台帳の形（project・was を除き、番号を元の番号にした物）を作る。 */
function legacyOf(incident: Incident, n: number): Legacy {
  const rest: Partial<Incident> = { ...incident };
  delete rest.project;
  delete rest.was;
  return { ...(rest as Legacy), n };
}

/** 移しを打てるのは、役割の無い session（TPM メンバー・Product Manager の terminal）と Software Engineer メンバー。 */
function requireMigrator(ctx: Context): void {
  const role = roleOf(ctx.env);
  if (role !== undefined && role !== 'software-engineer') {
    throw new TpmError('台帳を移す（roster incident migrate）のは、TPM メンバー・Product Manager・Software Engineer メンバーです');
  }
}

/** 移しの 1 行（元 → 新しい番号）。 */
interface Row {
  source: Source
  n: number
  renumbered: boolean
}

/** 移しの割り振り: 残す project の件は番号のまま、ほかは元の時刻の順に、残す project の最大の後ろから。 */
function allot(sources: Source[], keep: string): { rows: Row[], start?: number } {
  const kept = sources.filter(s => s.project === keep);
  const others = sources.filter(s => s.project !== keep)
    .sort((a, b) => a.incident.at.localeCompare(b.incident.at) || a.project.localeCompare(b.project) || a.incident.n - b.incident.n);
  const start = Math.max(0, ...kept.map(s => s.incident.n)) + 1;
  return {
    rows: [...kept.map(source => ({ source, n: source.incident.n, renumbered: false })), ...others.map((source, i) => ({ source, n: start + i, renumbered: true }))],
    ...(others.length === 0 ? {} : { start }),
  };
}

/** project ごとの件数。 */
function countsOf(sources: Source[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const s of sources) counts[s.project] = (counts[s.project] ?? 0) + 1;
  return counts;
}

/** 件数の 1 行。 */
const countLine = (counts: Record<string, number>): string => Object.entries(counts).map(([p, n]) => `${p} ${n}`).join('・');

/** 古い台帳の今と、印の hash の表との違い（増えた件・中身の替わった件）。 */
function drift(sources: Source[], hashes: Record<string, string>): { added: string[], changed: string[] } {
  const added: string[] = [];
  const changed: string[] = [];
  for (const s of sources) {
    const key = keyOf(s.project, s.incident.n);
    const was = hashes[key];
    if (was === undefined) added.push(key);
    else if (was !== s.hash) changed.push(key);
  }
  return { added, changed };
}

/** `roster incident migrate` の旗。 */
export interface MigrateOptions {
  keep?: string
  dryRun?: boolean
}

/** 古い台帳を ledger/ に移し、突き合わせが合えば済みの印を置く。 */
export function migrate(ctx: Context, options: MigrateOptions = {}): string[] {
  requireMigrator(ctx);
  const l = ledger(ctx);
  if (readMark(ctx) !== undefined) throw new TpmError(`移しは済んでいます（${ledgerDir(ctx)}/${MARK}）。後から古い folder に件が増えていないかは roster incident migrate --check`);
  const sources = readLegacy(ctx);
  if (sources.length === 0) throw new TpmError('移す件がありません（どの project の状態の folder の incidents/ にも件が無い）');
  const keep = options.keep ?? projectName(ctx);
  if (!sources.some(s => s.project === keep)) throw new TpmError(`番号を残す project（--keep）の件がありません: ${keep}（件のある project: ${Object.keys(countsOf(sources)).join('・')}）`);
  const { rows, start } = allot(sources, keep);
  const counts = countsOf(sources);
  const head = [
    `移す件: ${sources.length}（${countLine(counts)}）`,
    `番号を残す project: ${keep}`,
    start === undefined ? '番号を振り直す件: 無い' : `番号を振り直す件: ${rows.filter(r => r.renumbered).length}（#${start} から。元の時刻の順）`,
  ];
  if (options.dryRun === true) {
    return [...head, ...rows.filter(r => r.renumbered).map(r => `  ${keyOf(r.source.project, r.source.incident.n)} → #${r.n}`), '（--dry-run: 何も書いていない）'];
  }
  if (l.read<Lock>(LOCK) !== undefined) throw new TpmError(`ほかの移しが動いているか、前の移しが止まっています（${ledgerDir(ctx)}/${LOCK}）。止まった移しなら roster incident migrate --reset の後に打ち直す`);
  if (l.list('incidents').length > 0) throw new TpmError(`${ledgerDir(ctx)}/incidents に、もう件があります。移しは空の台帳にだけ書きます`);
  const lock: Lock = { at: ctx.now().toISOString(), by: actor(ctx.env), pid: process.pid, host: hostname(), written: [] };
  if (!l.create(LOCK, lock)) throw new TpmError('ほかの移しが、いま鍵を取りました。終わるのを待つ');
  for (const row of rows) {
    const { incident, project } = row.source;
    const file = `incidents/${row.n}.jsonc`;
    const record: Incident = { ...incident, n: row.n, project, ...(row.renumbered ? { was: { project, n: incident.n } } : {}) };
    // 先に鍵に書いてから作る（作った後に落ちても、--reset が消せるように。無い file を消しても困らない）。
    lock.written.push(file);
    l.write(LOCK, lock);
    if (!l.create(file, record)) {
      lock.written.pop();
      l.write(LOCK, lock);
      throw new TpmError(`${ledgerDir(ctx)}/${file} がもう在ります。移しを止めました（印は置いていない）。roster incident migrate --reset の後に打ち直す`);
    }
  }
  // 突き合わせ: 書いた件を読み戻して元の中身と比べ、古い folder を読み直して、移しの最中に増えた・替わった件が無いかを見る。
  // 元の file の hash と比べるので、書いたままの値で読む（前の名の値を寄せると、前の値の件が合わなくなる。t-pdu8）。
  const written = readIncidentsAsWritten(ctx);
  const wrong = rows.filter((row) => {
    const back = written.find(i => i.n === row.n);
    return back === undefined || hashOf(legacyOf(back, row.source.incident.n)) !== row.source.hash;
  });
  if (written.length !== sources.length || wrong.length > 0) {
    throw new TpmError(`突き合わせが合いません（書いた ${written.length}・元 ${sources.length}・中身の違う件 ${wrong.map(r => `#${r.n}`).join('・') || '無い'}）。印は置いていません。訳を確かめて roster incident migrate --reset の後に打ち直す`);
  }
  const hashes = Object.fromEntries(sources.map(s => [keyOf(s.project, s.incident.n), s.hash]));
  const moved = drift(readLegacy(ctx), hashes);
  if (moved.added.length > 0 || moved.changed.length > 0) {
    throw new TpmError(`移しの最中に古い folder が替わりました（増えた: ${moved.added.join('・') || '無い'}／替わった: ${moved.changed.join('・') || '無い'}）。印は置いていません。roster incident migrate --reset の後に打ち直す`);
  }
  const mark: LedgerMark = {
    status: 'done',
    at: ctx.now().toISOString(),
    by: actor(ctx.env),
    keep,
    ...(start === undefined ? {} : { start }),
    counts,
    renumbered: rows.filter(r => r.renumbered).map(r => ({ project: r.source.project, was: r.source.incident.n, n: r.n })),
    hashes,
  };
  l.write(MARK, mark);
  l.remove(LOCK);
  return [...head, `移した: ${written.length} 件（突き合わせが合った）。済みの印を置いた: ${ledgerDir(ctx)}/${MARK}`, ...mark.renumbered.map(r => `  ${keyOf(r.project, r.was)} → #${r.n}`)];
}

/** 古い folder の今と、印の hash の表との違い。退けた後は、incidents.retired/ と incidents/ を分けて見る。 */
interface Survey {
  /** incidents/ の件の数と、incidents.retired/ の件の数。 */
  live: number
  kept: number
  added: string[]
  changed: string[]
  /** 印に在って、incidents/ にも incidents.retired/ にも無い件。 */
  missing: string[]
  /** 退けた後に incidents/ に書かれ、退けた件と番号がぶつかる件（古いコードは incidents/ の最大＋1 から振るので、作り直した incidents/ では 1 から）。 */
  after: string[]
}

/**
 * 古い folder を印と比べる（--check と --retire が使う）。incidents.retired/ に同じ番号がある incidents/ の件は、元の件が替わったのでなく、
 * 退けた後に書かれた件とみる。ほかの件は、印の hash と比べて増えた・替わった・無いを出す。
 */
function survey(ctx: Context, hashes: Record<string, string>): Survey {
  const live = readLegacy(ctx);
  const kept = readLegacy(ctx, RETIRED);
  const keptKeys = new Set(kept.map(s => keyOf(s.project, s.incident.n)));
  const after = live.filter(s => keptKeys.has(keyOf(s.project, s.incident.n)));
  const rest = [...live.filter(s => !keptKeys.has(keyOf(s.project, s.incident.n))), ...kept];
  const { added, changed } = drift(rest, hashes);
  const seen = new Set(rest.map(s => keyOf(s.project, s.incident.n)));
  return {
    live: live.length,
    kept: kept.length,
    added,
    changed,
    missing: Object.keys(hashes).filter(k => !seen.has(k)),
    after: after.map(s => keyOf(s.project, s.incident.n)),
  };
}

/** 違いが無いか。 */
const clean = (v: Survey): boolean => v.added.length === 0 && v.changed.length === 0 && v.missing.length === 0 && v.after.length === 0;

/** 違いの 1 行目の数。 */
const surveyCounts = (v: Survey): string => `増えた ${v.added.length}・替わった ${v.changed.length}・無い ${v.missing.length}${v.after.length === 0 ? '' : `・退けた後に書かれた ${v.after.length}`}`;

/**
 * 済みの印の後に、古い folder へ増えた件と、中身の替わった件と、無くなった件を出す（読むだけ）。
 * 退けた後（--retire）は、退けた incidents.retired/ と、その後に古いコードが作り直した incidents/ を分けて見る。
 */
export function migrateCheck(ctx: Context): string[] {
  const mark = readMark(ctx);
  if (mark === undefined) throw new TpmError('まだ移していません（済みの印が無い）');
  const total = Object.keys(mark.hashes).length;
  const v = survey(ctx, mark.hashes);
  if (clean(v)) {
    return [mark.retired === undefined
      ? `古い folder は、移した時のまま（${total} 件）`
      : `古い folder は、移した時のまま（${total} 件。${mark.retired.at} に ${RETIRED}/ へ退けた: ${v.kept}・incidents/: ${v.live}）`];
  }
  return [
    `古い folder が、移した後に替わっています（古いコードの命令が書いた物。台帳には入っていない）: ${surveyCounts(v)}`,
    ...v.added.map(k => `  増えた: ${k}`),
    ...v.changed.map(k => `  替わった: ${k}`),
    ...v.missing.map(k => `  無い: ${k}（${mark.retired === undefined ? 'incidents/' : `${RETIRED}/ にも incidents/`} にも無い）`),
    ...v.after.map(k => `  退けた後に書かれた: ${k}（incidents/ の新しい件。${RETIRED}/ の同じ番号の件とは別の物）`),
    '  台帳に入れるかは TPM メンバーが決める（roster incident add で書き直すなど）',
  ];
}

/**
 * 移した後、古い folder（どの project の状態の folder の incidents/）を incidents.retired/ に名を替えて退ける（消さない。t-jdcu）。
 * 印が done で、古い folder が移した時のまま（--check と同じ見方）の時だけ。先に印に退ける project を書いてから名を替えるので、途中で止まっても打ち直せる。
 * 退けた後も --check は退けた folder を読み、--undo は名を戻してから書き戻す。台帳と番号の引き（was・振り直しの表）は ledger/ にあるので変わらない。
 */
export function migrateRetire(ctx: Context): string[] {
  requireMigrator(ctx);
  const mark = readMark(ctx);
  if (mark === undefined) throw new TpmError('まだ移していません（済みの印が無い）');
  if (mark.status === 'undoing') throw new TpmError('台帳を戻しています（印が undoing）。退けません');
  const targets = legacyLedgers(ctx);
  if (targets.length === 0) {
    if (mark.retired !== undefined) return [`古い folder は退けてあります（${mark.retired.at}。${mark.retired.projects.join('・')} の ${RETIRED}/）`];
    throw new TpmError('退ける古い folder がありません（どの project の状態の folder の incidents/ にも件が無い）');
  }
  const busy = targets.filter(dir => existsSync(join(dir, RETIRED)));
  if (busy.length > 0) throw new TpmError(`退けた folder がもう在ります: ${busy.map(dir => join(dir, RETIRED)).join('・')}。退けていません。中身を確かめ、別の名に移してから打ち直す`);
  const v = survey(ctx, mark.hashes);
  if (!clean(v)) {
    throw new TpmError(`古い folder が、移した後に替わっています（${surveyCounts(v)}）。退けていません。roster incident migrate --check で件を見て、台帳に入れるかを TPM メンバーが決めてから打ち直す`);
  }
  const projects = [...new Set([...(mark.retired?.projects ?? []), ...targets.map(dir => basename(dir))])];
  ledger(ctx).write(MARK, { ...mark, retired: { at: ctx.now().toISOString(), by: actor(ctx.env), projects } });
  const lines = targets.map((dir) => {
    const count = new State(dir).list('incidents').length;
    renameSync(join(dir, 'incidents'), join(dir, RETIRED));
    return `  ${basename(dir)}: incidents/ → ${RETIRED}/（${count} 件）`;
  });
  return [`古い folder を退けた（名を替えた。消していない）: ${targets.length}`, ...lines, '移した時のままかは roster incident migrate --check。戻すのは --undo（退けた folder の名も戻す）'];
}

/** --undo の前に、退けた folder の名を incidents/ に戻し、印から退けた記録を外した物を返す。incidents/ にも件がある project があれば、何も替えずに止まる。 */
function unretire(ctx: Context, mark: LedgerMark): { mark: LedgerMark, lines: string[] } {
  if (mark.retired === undefined) return { mark, lines: [] };
  const dirs = mark.retired.projects.map(p => projectStateOf(ctx, p).dir).filter(dir => existsSync(join(dir, RETIRED)));
  // incidents/ に何か在れば（件のほか、書きかけの *.tmp・.DS_Store も）、名を戻せないので、どの project も替える前に止める。
  const both = dirs.filter(dir => existsSync(join(dir, 'incidents')) && readdirSync(join(dir, 'incidents')).length > 0);
  if (both.length > 0) {
    throw new TpmError(`退けた folder（${RETIRED}/）と incidents/ の両方に物があります: ${both.map(dir => `${basename(dir)}（${readdirSync(join(dir, 'incidents')).slice(0, 5).join('・')}）`).join('・')}。何も替えていません。incidents/ の物（退けた後に古いコードが書いた件など）を確かめ、別の名に移してから打ち直す`);
  }
  for (const dir of dirs) {
    if (existsSync(join(dir, 'incidents'))) rmdirSync(join(dir, 'incidents'));
    renameSync(join(dir, RETIRED), join(dir, 'incidents'));
  }
  const rest: LedgerMark = { ...mark };
  delete rest.retired;
  return { mark: rest, lines: [`退けた folder の名を incidents/ に戻した: ${dirs.map(dir => basename(dir)).join('・') || '無い'}`] };
}

/** 止まった移しを片付ける: 印が無い時だけ、移しが書いた file と鍵を消す（手で足した件は残る）。 */
export function migrateReset(ctx: Context): string[] {
  requireMigrator(ctx);
  if (readMark(ctx) !== undefined) throw new TpmError('移しは済んでいます（済みの印がある）。戻すなら roster incident migrate --undo');
  const l = ledger(ctx);
  const lock = l.read<Lock>(LOCK);
  if (lock === undefined) return ['片付ける移しはありません（鍵が無い）'];
  if (alive(lock)) throw new TpmError(`移しが動いています（${lock.host} の pid ${lock.pid}）。終わるのを待つ（--reset は止まった移しだけを片付ける）`);
  for (const file of lock.written) l.remove(file);
  l.remove(LOCK);
  return [`止まった移しを片付けた: 移しが書いた ${lock.written.length} 件と鍵を消した（古い folder はそのまま）`];
}

/**
 * 移しを戻す: 先に印を undoing にして台帳に書く命令を断らせ、印の後に台帳に書かれた件と、印の後に中身が替わった件を、件の project の古い folder へ書き戻す。
 * 戻す PR を pull して古いコードに替わるまで、印は undoing のまま（書く命令は断られたまま）。打ち直しても、書き戻した件は 2 度書かない。
 */
export function migrateUndo(ctx: Context): string[] {
  requireMigrator(ctx);
  const l = ledger(ctx);
  const read = readMark(ctx);
  if (read === undefined) throw new TpmError('まだ移していません（済みの印が無い）。止まった移しなら roster incident migrate --reset');
  const { mark, lines: restored } = unretire(ctx, read);
  const undone = mark.undone ?? [];
  let current: LedgerMark = { ...mark, status: 'undoing', undone };
  l.write(MARK, current);
  const back: string[] = [];
  const table: string[] = [];
  // 古い folder へ書き戻すので、書いたままの値で読む（寄せた値を書き戻さない。t-pdu8）。
  for (const incident of readIncidentsAsWritten(ctx)) {
    const origin = incident.was ?? (incident.project === mark.keep ? { project: incident.project, n: incident.n } : undefined);
    const known = origin === undefined ? undefined : mark.hashes[keyOf(origin.project, origin.n)];
    if (origin !== undefined && known !== undefined) {
      // 印の前から在った件: 中身が替わっていれば、元の番号の件に丸ごと書き戻す。
      const legacy = legacyOf(incident, origin.n);
      if (hashOf(legacy) !== known) {
        projectStateOf(ctx, origin.project).write(`incidents/${origin.n}.jsonc`, legacy);
        back.push(`#${incident.n} → ${keyOf(origin.project, origin.n)}`);
      }
      continue;
    }
    // 印の後に書かれた件: 件の project の古い folder の、最大＋1 の番号で書き戻す（もう書き戻した件は飛ばす）。
    if (undone.some(u => u.n === incident.n)) continue;
    const state = projectStateOf(ctx, incident.project);
    for (let n = Math.max(0, ...state.list('incidents').map(Number)) + 1; ; n++) {
      if (state.create(`incidents/${n}.jsonc`, legacyOf(incident, n))) {
        undone.push({ n: incident.n, project: incident.project, to: n });
        current = { ...current, undone };
        l.write(MARK, current);
        table.push(`#${incident.n} → ${keyOf(incident.project, n)}`);
        break;
      }
    }
  }
  return [
    ...restored,
    `戻している: 印を undoing にした（台帳に書く命令は断られる。戻す PR を pull して古いコードに替わるまで、このまま）`,
    `印の前からの件で、中身を書き戻した: ${back.length}`,
    ...back.map(b => `  ${b}`),
    `印の後の件を書き戻した（新しい番号 → 古い folder と番号）: ${table.length}`,
    ...table.map(t => `  ${t}`),
    ...(undone.length > table.length ? [`（前の --undo で書き戻した件: ${undone.length - table.length}）`] : []),
  ];
}

/** `roster incident migrate` を命令の木に足す。 */
export function registerMigrate(incident: Command, print: (lines: string[]) => void): void {
  incident.command('migrate').description('project ごとの古い台帳を、roster を動かす環境に 1 つの台帳（ledger/）へ 1 度だけ移す（TPM メンバー・Product Manager・Software Engineer メンバー）')
    .option('--keep <状態の folder の名>', '番号を残す project（既定は打った居場所の project）')
    .option('--dry-run', '書かずに、振る番号と件数だけを出す')
    .option('--check', '移した後に、古い folder に増えた件・替わった件が無いかを見る（読むだけ）')
    .option('--reset', '止まった移しを片付ける（印が無い時だけ。移しが書いた file と鍵を消す）')
    .option('--undo', '移しを戻す（印を undoing にし、印の後の件と替わった件を古い folder に書き戻す。退けた folder は先に名を戻す）')
    .option('--retire', '移した後、古い folder（incidents/）を incidents.retired/ に名を替えて退ける（消さない。古い folder が移した時のままの時だけ）')
    .action((options: { keep?: string, dryRun?: boolean, check?: boolean, reset?: boolean, undo?: boolean, retire?: boolean }) => {
      const modes = [options.check, options.reset, options.undo, options.retire].filter(v => v === true).length;
      if (modes > 1) throw new TpmError('--check・--reset・--undo・--retire は 1 つだけ付けてください');
      const ctx = createContext();
      if (options.check === true) print(migrateCheck(ctx));
      else if (options.retire === true) print(migrateRetire(ctx));
      else if (options.reset === true) print(migrateReset(ctx));
      else if (options.undo === true) print(migrateUndo(ctx));
      else print(migrate(ctx, { ...(options.keep === undefined ? {} : { keep: options.keep }), ...(options.dryRun === true ? { dryRun: true } : {}) }));
    });
}
