// roster castlist upgrade: castlist のバージョンを `.castlist-version` のバージョンに上げる（t-gbh2 plan-3 の案 B）。打つのは DevOps Engineer メンバー（環境 castlist-upgrade。TPM に相談）。
// 写しを取り、写しで新しいバージョンを試してから、本物を作り直す。移行（_sqlx_migrations の増え）がある時は、--migrate と環境 castlist-migrate の手続き（castlist の宣言は TPM に相談。t-2ysq）が要る。
// 終了コード: 0 = 上げた・上げるバージョンが無い／1 = 断った（何も触っていない）／10 = 戻した／11 = 戻せない／12 = 名（DNS）が引けない／20 = 移行があるのに --migrate が無い（HUMAN の承認の環境なら、承認が無い・note が合わない）。
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CASTLIST_CONTAINER,
  LEGACY_CASTLIST_CONTAINER,
  RESTORE_DOCS,
  UPGRADE_MARK,
  castlistFrameEnv,
  castlistRunArgs,
  envName,
  castlistUrl,
  readUpgradeMark,
  type UpgradeMark,
} from '../castlist.ts';
import type { InfraEnv } from '../config.ts';
import type { Context } from '../context.ts';
import { sendStarted, startedOf, type Started } from '../four-keys.ts';
import { judgeEnv, readApprovals } from '../guard.ts';
import { pinnedImage, readPinned, sameImage } from '../images.ts';
import { alive, dropLock, lockHolder, newLockOwner, tryTakeLock } from '../owned-lock.ts';
import { extraEnv, extraMounts, tagVersion } from '../upgrade-steps.ts';
import { whoOf } from './infra.ts';
import { dnsAddress, inspectContainer, inspectImage } from './setup.ts';
import { keyOf, type roleOf } from '../self.ts';

/** 終了コード。needsApproval（20）は、移行があって先へ進めない時（--migrate が無い・環境の手続きを満たさない）。 */
export const UPGRADE_EXIT = { done: 0, refused: 1, rolledBack: 10, stuck: 11, dns: 12, needsApproval: 20 } as const;

/** バージョンを上げる命令を打つ環境（TPM に相談）。 */
export const UPGRADE_ENV = 'castlist-upgrade';
/** 移行を通す環境（castlist の宣言は TPM に相談。HUMAN の承認で宣言した時は、承認の note にバージョンと増えた移行の番号が全て要る）。 */
export const MIGRATE_ENV = 'castlist-migrate';

/** 写しで試す container の名。 */
export const TRY_CONTAINER = 'upgrade-try.box';

/** 入れ替えにかかる見込み（印の until。出すだけで、命令が生きている間は印を切らない。castlist.ts の upgradeNotice）。 */
const MARK_MINUTES = 10;
/** /healthz を待つ長さ（秒。1 秒ごとに見る。1 回の時間切れが 5 秒なので、回でなく時刻で数える。review-5 の指摘 4）。 */
const HEALTH_SECONDS = 60;
/** 名（DNS）が新しい IP を返すのを待つ回（2 秒ごと。3 分）。 */
const DNS_TRIES = 90;

/** 外への HTTP と空いた口（試験では偽物を入れる）。 */
export interface UpgradeDeps {
  /** GET して状態と本文（`/api/backup` の sqlite の file も）を返す。届かなければ状態 0。 */
  get: (url: string, timeoutMs: number) => Promise<{ status: number, body: Buffer }>
  /** 試しの container に渡す、host の空いた口。 */
  freePort: () => Promise<number>
  /**
   * 入れ替えの間に SIGTERM・SIGINT・SIGHUP を受けたら abort を呼び、その結果を出して終える受け手を付ける。外す関数を返す。
   * 受け手が動くのは、同期で待つ container の命令が返った後（Bash の道具の時間切れで殺されないよう、DevOps の SKILL は裏で打たせる）。
   */
  trap: (abort: () => UpgradeResult) => () => void
}

const SIGNALS: NodeJS.Signals[] = ['SIGTERM', 'SIGINT', 'SIGHUP'];

/** 本物の HTTP（fetch）と、口 0 で開いて閉じた口。 */
export const realDeps: UpgradeDeps = {
  get: async (url, timeoutMs) => {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      return { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
    }
    catch {
      return { status: 0, body: Buffer.alloc(0) };
    }
  },
  freePort: () => new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close(() => resolve(port));
    });
  }),
  trap: (abort) => {
    const on = (): void => {
      const r = abort();
      // process.exit の前に書き切る（console.log は pipe で切れうる）。
      writeSync(1, `${r.lines.join('\n')}\n`);
      process.exit(r.status);
    };
    for (const signal of SIGNALS) process.once(signal, on);
    return () => {
      for (const signal of SIGNALS) process.off(signal, on);
    };
  },
};

/** 命令の結果: 出す行と終了コード（`UPGRADE_EXIT`）。 */
export interface UpgradeResult {
  lines: string[]
  status: number
}

/** DB の写しを読んだ物。 */
interface DbStats {
  rows: number
  /** _sqlx_migrations の済んだバージョン（小さい順）。 */
  versions: number[]
}

const maxOf = (s: DbStats): number => s.versions.at(-1) ?? 0;
const bare = (v: string): string => v.replace(/^v/, '');
const pad = (n: number): string => String(n).padStart(4, '0');

/**
 * sqlite3 で写しを読む（integrity_check・全表の行の数の合計（_sqlx_migrations を除く）・済んだ移行のバージョン）。読めなければ訳。
 * castlist の DB は WAL の形で、止まった後は -shm が無く -readonly では開けない（sqlite3 の 14）。ふつうに開くと macOS の
 * sqlite3 は閉じた後も -wal・-shm を残すので、一時の folder に写して（-wal があればそれも）開き、folder ごと消す。
 */
function readDb(ctx: Pick<Context, 'exec'>, file: string): DbStats | string {
  const dir = mkdtempSync(join(tmpdir(), 'castlist-read-'));
  try {
    const copy = join(dir, 'castlist.db');
    copyFileSync(file, copy);
    if (existsSync(`${file}-wal`)) copyFileSync(`${file}-wal`, `${copy}-wal`);
    return readDbAt(ctx, copy);
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function readDbAt(ctx: Pick<Context, 'exec'>, file: string): DbStats | string {
  const sql = (q: string) => ctx.exec('sqlite3', [file, q], { timeout: 60_000 });
  const check = sql('PRAGMA integrity_check;');
  if (check.status !== 0) return `sqlite3 が読めません: ${(check.stderr || check.stdout).trim()}`;
  if (check.stdout.trim() !== 'ok') return `integrity_check が ok でない: ${check.stdout.trim().split('\n')[0] ?? ''}`;
  const tables = sql('SELECT name FROM sqlite_master WHERE type = \'table\' AND name NOT LIKE \'sqlite_%\' AND name <> \'_sqlx_migrations\' ORDER BY name;');
  if (tables.status !== 0) return `表の一覧が読めません: ${tables.stderr.trim()}`;
  const names = tables.stdout.split('\n').map(s => s.trim()).filter(s => s !== '');
  let rows = 0;
  if (names.length > 0) {
    const count = sql(`SELECT ${names.map(n => `(SELECT count(*) FROM "${n.replaceAll('"', '""')}")`).join(' + ')};`);
    const n = Number(count.stdout.trim());
    if (count.status !== 0 || !Number.isInteger(n)) return `行の数が読めません: ${(count.stderr || count.stdout).trim()}`;
    rows = n;
  }
  const migrations = sql('SELECT version FROM _sqlx_migrations WHERE success = 1 ORDER BY version;');
  if (migrations.status !== 0) return `_sqlx_migrations が読めません: ${migrations.stderr.trim()}`;
  const versions = migrations.stdout.split('\n').map(s => s.trim()).filter(s => s !== '').map(Number);
  if (versions.some(v => !Number.isInteger(v))) return `_sqlx_migrations のバージョンが数でない: ${migrations.stdout.trim()}`;
  return { rows, versions };
}

/** 承認の note が、バージョンと増えた移行の番号（4 桁）を全て同じ字の語で持つか。 */
export function noteCovers(note: string | undefined, to: string, added: number[]): boolean {
  const words = new Set((note ?? '').split(/\s+/).filter(w => w !== ''));
  return words.has(to) && added.every(n => words.has(pad(n)));
}

/** 時刻を file の名に使える字に。 */
const stamp = (d: Date): string => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

/** 写しの置き場（home の下）。HUMAN が手で写しを取る時と同じ folder（t-9z75）。 */
export const BACKUP_DIR = 'castlist-backups';

/**
 * 写し（中身はメンバーの作業の記録）を、本人だけが読める形で置き場に作り、path を返す。
 * folder は無ければ 700 で作る（在る folder の mode は変えない）。file は作る時から 600 で作る（t-9z75）。
 * 同じ名の file（同じ秒に打ち直した時）は消してから作る。mode は作る時にしか効かないので、在る file の mode を受け継がないため。
 */
export function writeBackup(home: string, name: string, body: Uint8Array): string {
  const dir = join(home, BACKUP_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, name);
  rmSync(path, { force: true });
  writeFileSync(path, body, { mode: 0o600, flag: 'wx' });
  return path;
}

/** 上げる container。本番は castlist.box・castlist-data-v1・設定の URL で、別の物は通しの試し（test/castlist-upgrade-e2e.test.ts）だけが渡す（CLI の旗では受けない）。 */
export interface UpgradeTarget {
  /** container の名。 */
  name: string
  /** data の volume（無ければ castlist-data-v1）。 */
  volume?: string
  /** host から呼ぶ URL（口もここから取る）。 */
  url: string
}

/** `roster castlist upgrade [--dry-run] [--migrate]`。 */
export async function castlistUpgrade(ctx: Context, options: { dryRun?: boolean, migrate?: boolean } = {}, deps: UpgradeDeps = realDeps, at?: UpgradeTarget): Promise<UpgradeResult> {
  const lines: string[] = [];
  const refuse = (why: string): UpgradeResult => ({ lines: [...lines, `断った（何も変えていない）: ${why}`], status: UPGRADE_EXIT.refused });

  // 0. 確かめ
  const url = at?.url ?? castlistUrl(ctx);
  if (url === undefined) return refuse('castlist の設定（castlist の URL）がありません');
  const upgradeEnv = ctx.config.infra[UPGRADE_ENV];
  if (upgradeEnv === undefined) return refuse(`設定の infra に環境 ${UPGRADE_ENV} がありません（roster infra list で見る）`);
  const approvals = readApprovals(ctx.state, ctx.config.infra, ctx.project);
  const who = whoOf(ctx);
  const role = who.role;
  const may = judgeEnv(UPGRADE_ENV, upgradeEnv, who, approvals[UPGRADE_ENV], ctx.now());
  if (!may.allow) return refuse(may.reason);
  const migrateEnv = ctx.config.infra[MIGRATE_ENV];
  if (options.migrate === true && migrateEnv === undefined) return refuse(`設定の infra に環境 ${MIGRATE_ENV} がありません（--migrate は、その環境の承認で移行を通す）`);
  const mark = readUpgradeMark(ctx);
  if (mark?.stuck !== undefined) return refuse(`前に始めたバージョンを上げる作業（${mark.from} → ${mark.to}）が戻せずに止まっています。HUMAN が写し（${mark.stuck.backup}）からリストアした後に roster castlist upgrade --clear で印を消してください（${RESTORE_DOCS}）`);

  mkdirSync(ctx.state.dir, { recursive: true });
  const lock = join(ctx.state.dir, 'castlist-upgrade.lock');
  const owner = newLockOwner();
  if (!takeLock(lock, owner)) return refuse('ほかの roster castlist upgrade が動いています');
  try {
    return await upgradeLocked(ctx, options, deps, { url, name: at?.name ?? CASTLIST_CONTAINER, volume: at?.volume, role, who, lines, refuse, approvals });
  }
  finally {
    dropLock(lock, owner);
  }
}

/** lock を取る。持ち主の process が居なければ、古い lock を消して取り直す。 */
function takeLock(lock: string, owner: string): boolean {
  if (tryTakeLock(lock, owner, String(process.pid))) return true;
  const held = lockHolder(lock);
  if (held === undefined) return tryTakeLock(lock, owner, String(process.pid));
  const pid = Number(held.text);
  if (Number.isInteger(pid) && pid > 0 && alive(pid)) return false;
  dropLock(lock, held.owner);
  return tryTakeLock(lock, owner, String(process.pid));
}

interface Shared {
  url: string
  name: string
  volume: string | undefined
  role: ReturnType<typeof roleOf>
  /** 役と打った project（判じに渡す。役と同じ所から取る。t-sgnw の review-3 の指摘 5）。 */
  who: ReturnType<typeof whoOf>
  lines: string[]
  refuse: (why: string) => UpgradeResult
  approvals: ReturnType<typeof readApprovals>
}

async function upgradeLocked(ctx: Context, options: { dryRun?: boolean, migrate?: boolean }, deps: UpgradeDeps, s: Shared): Promise<UpgradeResult> {
  const { url, name, lines, refuse } = s;
  const box = inspectContainer(ctx, name);
  if (box.kind === 'missing') {
    if (name !== CASTLIST_CONTAINER) return refuse(`container ${name} がありません`);
    const legacy = inspectContainer(ctx, LEGACY_CASTLIST_CONTAINER);
    return refuse(legacy.kind === 'ok'
      ? `castlist が前の名 ${LEGACY_CASTLIST_CONTAINER} で動いています。この命令は ${name} だけを上げます（名の移しは roster setup の段で）`
      : `container ${name} がありません`);
  }
  if (box.kind === 'unreadable') return refuse(box.why);
  if (!box.value.running) return refuse(`container ${name} が動いていません（起こすのは HUMAN）`);
  const reference = box.value.reference;
  const to = readPinned(ctx.root, 'castlist').version;
  if (sameImage(ctx.root, 'castlist', reference)) return { lines: [...lines, `上げるバージョンはありません（${name} はもう ${to}）`], status: UPGRADE_EXIT.done };
  const image = inspectImage(ctx, reference);
  // 動いている container の参照は digest だけのことがあるので、バージョンは image の label から読む（review-5 の提案 8）。
  const fromVersion = image.version ?? tagVersion(reference);
  const from = fromVersion ?? reference;
  const imageEnv = image.env;
  if (imageEnv === undefined) return refuse(`今の image（${reference}）の既定の環境変数が読めません（-e を引き継げるか分からない）`);
  // 設定の castlist-frame の -e は、作り直す時に roster が渡すので、今の container が持っていても断らない（HEXASCOPE-9）。
  const given = castlistFrameEnv(ctx.config);
  const extra = extraEnv(box.value.env, imageEnv, given.map(envName)).map(envName);
  if (extra.length > 0) {
    const hint = extra.some(k => k.startsWith('CASTLIST_FRAME_')) ? '（CASTLIST_FRAME_ の名は、設定の castlist-frame に書けば、roster が渡します）' : '';
    return refuse(`今の container に image の既定でない環境変数があります（${extra.join('・')}）。作り直すと消えるので、手で上げてください${hint}`);
  }
  // 作り直す 1 行（castlistRunArgs）に無い mount は、作り直すと消える（local-62・台帳 #3086）。roster setup --check の手の手順は -v を写す。
  if (box.value.mounts === undefined) return refuse('今の container の mount が読めません（作り直すと足した mount が消えるか分からない）。roster setup --check の手順で手で上げてください');
  const mounts = extraMounts(castlistRunArgs(ctx, url), box.value).left;
  if (mounts.length > 0) return refuse(`今の container に、作り直す 1 行に無い mount があります（${mounts.join('・')}）。作り直すと消えるので、roster setup --check の手順（-v を写す）で手で上げてください`);
  // 名の確かめ（段 6）に使う DNS の番地。引けないまま本物を作り直さないよう、触る前に引く（t-6kws）。
  const dns = dnsAddress(ctx);
  if (dns.kind !== 'ok') return refuse(`名を確かめる DNS の番地が引けません: ${dns.why}`);
  // 戻しは、前の container の -e（image の既定でない行。上の断りを通ったので、設定が渡す名だけ）で作り直す。
  const env = extraEnv(box.value.env, imageEnv);
  const target = pinnedImage(ctx.root, 'castlist');
  const pull = ctx.exec('container', ['image', 'pull', target], { timeout: 600_000 });
  if (pull.status !== 0) return refuse(`container image pull が落ちました: ${(pull.stderr || pull.stdout).trim()}`);
  lines.push(`上げる: ${from} → ${to}`);
  if (given.length > 0) {
    // 値は出さない（名だけ）。今の container に同じ名が在って値が違えば、設定の値に替わる事を出す。
    const changed = given.filter(e => box.value.env.some(c => envName(c) === envName(e) && c !== e)).map(envName);
    lines.push(`渡す設定（-e。設定の castlist-frame）: ${given.map(envName).join('・')}${changed.length > 0 ? `（今の container と値が違う: ${changed.join('・')}）` : ''}`);
  }

  // 1. 写し
  const got = await deps.get(`${url}/api/backup`, 120_000);
  if (got.status !== 200) return refuse(`写し（GET /api/backup）が取れません（${got.status === 0 ? '応えない' : got.status}）`);
  const backup = writeBackup(ctx.env.HOME ?? homedir(), `castlist-backup-${stamp(ctx.now())}.db`, got.body);
  const before = readDb(ctx, backup);
  if (typeof before === 'string') return refuse(`写し ${backup}: ${before}`);
  lines.push(`写し: ${backup}（行 ${before.rows}・移行 ${pad(maxOf(before))} まで）`);

  // 2. 写しで試す
  const trial = await tryOnCopy(ctx, deps, backup, url, to);
  if (typeof trial === 'string') return refuse(`写しで ${to} が起きません: ${trial}`);
  if (trial.rows < before.rows) return refuse(`写しで試した後に行が減りました（${before.rows} → ${trial.rows}）`);
  if (maxOf(trial) < maxOf(before)) return refuse(`写しで試した後に移行のバージョンが下がりました（${pad(maxOf(before))} → ${pad(maxOf(trial))}）`);
  const added = trial.versions.filter(v => v > maxOf(before));
  lines.push(`写しで試した: 起きた（移行 ${added.length === 0 ? '無し' : added.map(pad).join('・')}）`);

  // 3. 移行の判断
  if (added.length > 0) {
    const note = `${to} ${added.map(pad).join(' ')}`;
    const migrateEnv = ctx.config.infra[MIGRATE_ENV];
    const ask = migrateAsk(migrateEnv?.guard, note);
    if (options.dryRun === true) return { lines: [...lines, ask], status: UPGRADE_EXIT.needsApproval };
    if (options.migrate !== true) return { lines: [...lines, `断った（何も変えていない）: ${ask}`], status: UPGRADE_EXIT.needsApproval };
    const approval = s.approvals[MIGRATE_ENV];
    const may = migrateEnv === undefined ? { allow: false, reason: `環境 ${MIGRATE_ENV} がありません` } : judgeEnv(MIGRATE_ENV, migrateEnv, s.who, approval, ctx.now());
    if (!may.allow) return { lines: [...lines, `断った（何も変えていない）: ${may.reason}`], status: UPGRADE_EXIT.needsApproval };
    if (migrateEnv?.guard === 'human' && !noteCovers(approval?.note, to, added)) {
      return { lines: [...lines, `断った（何も変えていない）: 承認の note（${approval?.note ?? '無し'}）に、バージョンと移行の番号（${note}）が全て語として入っていません。TPM メンバーに承認を書き直してもらってください`], status: UPGRADE_EXIT.needsApproval };
    }
  }
  if (options.dryRun === true) return { lines: [...lines, '下見: 移行は無いので、roster castlist upgrade で上げられます'], status: UPGRADE_EXIT.done };

  // 4〜7. 作り直し・確かめ・名を待つ・記録
  return await replace(ctx, deps, s, { dns: dns.value, reference, target, from, fromVersion, to, backup, before, trial, added, env });
}

/** 移行がある時に出す、次の手の 1 行（環境 castlist-migrate の手続きで替える。t-2ysq）。 */
export function migrateAsk(guard: InfraEnv['guard'] | undefined, note: string): string {
  if (guard === 'human') return `移行があります。HUMAN の承認を TPM メンバーに頼み（roster infra approve ${MIGRATE_ENV} --minutes 60 --note "${note}"）、承認の後に roster castlist upgrade --migrate を打ってください`;
  if (guard === 'tpm' || guard === 'free') return `移行があります（${note}。当てた後は前のバージョンへ戻せない。戻すのは写しから）。バージョンと移行の番号を TPM メンバーに返して相談し、答えの後に roster castlist upgrade --migrate を打ってください`;
  // HUMAN だけ・宣言が無い時は、--migrate が通らないので、相談を勧めない。
  return `移行があります（${note}）。環境 ${MIGRATE_ENV} の手続き（roster infra list）を見て、TPM メンバーに返してください`;
}

/** 写しの DB を別の folder に置き、別の名と口で新しいバージョンを起こして /healthz を待ち、止めてから読み直す。 */
async function tryOnCopy(ctx: Context, deps: UpgradeDeps, backup: string, url: string, to: string): Promise<DbStats | string> {
  // 前の回の残り（落ちた回の片付け漏れ）を消す。無ければ落ちるが、見ない。
  ctx.exec('container', ['stop', TRY_CONTAINER], { timeout: 60_000 });
  ctx.exec('container', ['rm', TRY_CONTAINER], { timeout: 60_000 });
  const dir = mkdtempSync(join(tmpdir(), 'castlist-upgrade-'));
  try {
    copyFileSync(backup, join(dir, 'castlist.db'));
    const port = await deps.freePort();
    try {
      const run = ctx.exec('container', castlistRunArgs(ctx, url, { name: TRY_CONTAINER, volume: dir, port }).slice(1), { timeout: 120_000 });
      if (run.status !== 0) return `container run が落ちました: ${(run.stderr || run.stdout).trim()}`;
      if (!await waitHealth(ctx, deps, `http://127.0.0.1:${port}`, to)) return `/healthz が ${HEALTH_SECONDS} 秒の内に ${to} で 200 を返しません`;
    }
    finally {
      ctx.exec('container', ['stop', TRY_CONTAINER], { timeout: 60_000 });
      ctx.exec('container', ['rm', TRY_CONTAINER], { timeout: 60_000 });
    }
    return readDb(ctx, join(dir, 'castlist.db'));
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** /healthz が 200 で、バージョンが to（to が無ければバージョンを見ない）になるまで、HEALTH_SECONDS 秒（と 1 秒ごとの回の数）の内で待つ。 */
async function waitHealth(ctx: Pick<Context, 'sleep' | 'now'>, deps: UpgradeDeps, base: string, to: string | undefined): Promise<boolean> {
  const end = ctx.now().getTime() + HEALTH_SECONDS * 1000;
  for (let i = 0; i < HEALTH_SECONDS && (i === 0 || ctx.now().getTime() < end); i++) {
    if (await healthy(deps, base, to)) return true;
    await ctx.sleep(1000);
  }
  return false;
}

async function healthy(deps: UpgradeDeps, base: string, to: string | undefined): Promise<boolean> {
  const r = await deps.get(`${base}/healthz`, 5000);
  if (r.status !== 200) return false;
  if (to === undefined) return true;
  try {
    const body = JSON.parse(r.body.toString('utf8')) as { version?: unknown };
    return typeof body.version === 'string' && bare(body.version) === bare(to);
  }
  catch {
    return false;
  }
}

interface Plan {
  /** container の名を引く DNS の番地。 */
  dns: string
  reference: string
  target: string
  from: string
  /** 前のバージョン（label か tag から。読めなければ undefined で、戻した後の /healthz はバージョンを見ない）。 */
  fromVersion: string | undefined
  to: string
  backup: string
  before: DbStats
  trial: DbStats
  added: number[]
  /** 前の container の -e（image の既定でない行）。戻しは、設定の今の値でなく、これで作り直す（設定の値が悪くて新しいバージョンが起きない時に、戻しまで起きなくなるのを避ける）。 */
  env: string[]
}

async function replace(ctx: Context, deps: UpgradeDeps, s: Shared, p: Plan): Promise<UpgradeResult> {
  const { url, name, lines } = s;
  const startedAt = ctx.now();
  // pid は、命令が生きている間は見込みを過ぎても印を読ませるため（落ちて残った印は、pid が居ないので切れる。review-5 の指摘 4）。
  const mark: UpgradeMark = { startedAt: startedAt.toISOString(), until: new Date(startedAt.getTime() + MARK_MINUTES * 60_000).toISOString(), from: p.from, to: p.to, pid: process.pid };
  const started: Started[] = [];
  let keepMark = false;
  // どこまで進んだか（signal の時の扱いを分ける。review-6 の指摘 1・2）。
  // untouched: 触る前・down: 前のバージョンを止めた（新しいバージョンはまだ起こしていない。移行は当たっていない）・
  // up: 新しいバージョンの run を打った（移行が当たりうる）・verified: 新しいバージョンの確かめが通った（後は名を待つだけ）。
  let stage: 'untouched' | 'down' | 'up' | 'verified' = 'untouched';
  // container の手を打ち、infra.jsonl に 1 行書く（戻しの run・start も）。動き始めた run は four-keys に送る。
  const act = (args: string[]): boolean => {
    const r = ctx.exec('container', args, { timeout: 120_000 });
    const at = ctx.now().toISOString();
    const command = ['container', ...args];
    ctx.state.append('infra.jsonl', { at, env: UPGRADE_ENV, role: s.role, key: keyOf(ctx.env), command, status: r.status, from: p.from, to: p.to, migrations: p.added.map(pad) });
    const one = startedOf({ at, env: UPGRADE_ENV, command, status: r.status });
    if (one !== undefined) started.push(one);
    if (r.status !== 0) lines.push(`${command.join(' ')} が落ちました: ${(r.stderr || r.stdout).trim()}`);
    return r.status === 0;
  };
  const oldRun = castlistRunArgs(ctx, url, { name, volume: s.volume, image: p.reference, env: p.env }).slice(1);
  const newRun = castlistRunArgs(ctx, url, { name, volume: s.volume }).slice(1);
  const rolledBack = (): UpgradeResult => ({ lines: [...lines, `戻した: ${name} は ${p.from} のまま（写し: ${p.backup}）`], status: UPGRADE_EXIT.rolledBack });
  const stuck = (): UpgradeResult => {
    keepMark = true;
    ctx.state.write(UPGRADE_MARK, { ...mark, stuck: { backup: p.backup } } satisfies UpgradeMark);
    return { lines: [...lines, `戻せません。HUMAN に写し（${p.backup}）からのリストアを頼んでください（${RESTORE_DOCS}）。リストアの後に roster castlist upgrade --clear で印を消します`], status: UPGRADE_EXIT.stuck };
  };
  // 戻した container が前のバージョンで起きたかを見る（起きなければ戻せない。review-5 の提案 7）。
  const settle = async (ok: boolean): Promise<UpgradeResult> => {
    if (!ok) return stuck();
    if (await waitHealth(ctx, deps, url, p.fromVersion)) return rolledBack();
    lines.push(`戻した ${name} の /healthz が ${HEALTH_SECONDS} 秒の内に ${p.fromVersion ?? '前のバージョン'} で 200 を返しません`);
    return stuck();
  };
  // 前の image で作り直す（run が落ちた時と、確かめが落ちた時の戻し）。
  const rollback = (): boolean => {
    act(['stop', name]);
    act(['rm', name]);
    return act(oldRun);
  };
  // 途中で殺された時（deps.trap）。触る前なら何も変えていない。確かめが通った後は、上げたバージョンを残す（戻すと、写しの後の記録を失う
  // リストアを頼ませうる）。新しいバージョンを起こす前なら、移行があっても前のバージョンで作り直せる。起こした後は、移行が無ければ作り直し、あれば戻せない。
  const abort = (): UpgradeResult => {
    lines.push('途中で止められました（signal）');
    if (stage === 'untouched') {
      ctx.state.remove(UPGRADE_MARK);
      return { lines: [...lines, `断った: ${name} には触っていません`], status: UPGRADE_EXIT.refused };
    }
    if (stage === 'verified') {
      ctx.state.remove(UPGRADE_MARK);
      return { lines: [...lines, `上げたバージョンは動いています（名の確かめは止められた。dig +short @${p.dns} ${name} で確かめる）`], status: UPGRADE_EXIT.dns };
    }
    if ((stage === 'up' && p.added.length > 0) || !rollback()) return stuck();
    ctx.state.remove(UPGRADE_MARK);
    return { lines: [...lines, `戻した: ${name} を ${p.from} で作り直した（止められたので /healthz は見ていない。curl ${url}/healthz で確かめる。写し: ${p.backup}）`], status: UPGRADE_EXIT.rolledBack };
  };

  ctx.state.write(UPGRADE_MARK, mark);
  const untrap = deps.trap(abort);
  try {
    let result: UpgradeResult;
    // 4. 作り直し
    stage = 'down';
    if (!act(['stop', name])) {
      if (await healthy(deps, url, undefined)) {
        result = { lines: [...lines, `断った: ${name} を止められませんでした（動いたまま。何も変えていない）`], status: UPGRADE_EXIT.refused };
      }
      else result = await settle(act(['start', name]));
    }
    else if (!act(['rm', name])) {
      result = await settle(act(['start', name]));
    }
    else {
      // run を打つ前に段を進める（run の中で移行が当たりうるので、打った後の signal は戻せない側に倒す）。
      stage = 'up';
      if (!act(newRun)) {
        act(['rm', name]);
        result = await settle(act(oldRun));
      }
      else {
        result = await verify(ctx, deps, s, p, async () => await settle(rollback()), stuck, () => {
          stage = 'verified';
        });
      }
    }
    return { ...result, lines: [...result.lines, ...await sendAll(ctx, started)] };
  }
  finally {
    untrap();
    if (!keepMark) ctx.state.remove(UPGRADE_MARK);
  }
}

/** 5. 確かめと 6. 名を待つ。 */
async function verify(ctx: Context, deps: UpgradeDeps, s: Shared, p: Plan, rollback: () => Promise<UpgradeResult>, stuck: () => UpgradeResult, verified: () => void): Promise<UpgradeResult> {
  const { url, name, lines } = s;
  const fail = async (why: string): Promise<UpgradeResult> => {
    lines.push(`上げた後の確かめが落ちました: ${why}`);
    if (p.added.length === 0) return await rollback();
    // 移行が済んだかもしれない DB は前のバージョンで読めないので戻さない。応えない container は止めて残す（HUMAN がリストアする）。
    ctx.exec('container', ['stop', name], { timeout: 120_000 });
    return stuck();
  };
  if (!await waitHealth(ctx, deps, url, p.to)) return await fail(`/healthz が ${HEALTH_SECONDS} 秒の内に ${p.to} で 200 を返しません`);
  const got = await deps.get(`${url}/api/backup`, 120_000);
  if (got.status !== 200) return await failUp(`写し（GET /api/backup）が取れません（${got.status === 0 ? '応えない' : got.status}）`);
  const after = writeBackup(ctx.env.HOME ?? homedir(), `castlist-backup-${stamp(ctx.now())}-after.db`, got.body);
  const stats = readDb(ctx, after);
  rmSync(after, { force: true });
  if (typeof stats === 'string') return await failUp(stats);
  if (stats.rows < p.before.rows) return await failUp(`行が減りました（${p.before.rows} → ${stats.rows}）`);
  if (maxOf(stats) !== maxOf(p.trial)) return await failUp(`移行のバージョンが写しの試しと違います（試し ${pad(maxOf(p.trial))}・本物 ${pad(maxOf(stats))}）`);
  lines.push(`上げた: ${name} は ${p.to}（行 ${stats.rows}・移行 ${pad(maxOf(stats))} まで）`);
  verified();

  // 6. 名（DNS）を待つ
  const ip = ipOf(ctx, name);
  if (ip === undefined) return { lines: [...lines, `${name} の IP が読めません（container inspect）。dig +short @${p.dns} ${name} で確かめてください`], status: UPGRADE_EXIT.dns };
  for (let i = 0; i < DNS_TRIES; i++) {
    const r = ctx.exec('dig', ['+short', `@${p.dns}`, name], { timeout: 10_000 });
    if (r.status === 0 && r.stdout.split('\n').map(l => l.trim()).includes(ip)) return { lines: [...lines, `名: ${name} → ${ip}`], status: UPGRADE_EXIT.done };
    await ctx.sleep(2000);
  }
  return { lines: [...lines, `名 ${name} が 3 分の内に新しい IP（${ip}）を返しません。上げたバージョンは動いています。名を引く側（container の中から castlist.box を呼ぶ物）が繋がらなければ、roster ask tpm で知らせてください`], status: UPGRADE_EXIT.dns };

  // healthz は通った後の落ち（container は動いている。移行があれば止めずに残す）。
  async function failUp(why: string): Promise<UpgradeResult> {
    lines.push(`上げた後の確かめが落ちました: ${why}`);
    return p.added.length === 0 ? await rollback() : stuck();
  }
}

/** container の IPv4（container inspect の status.networks[0].ipv4Address の / の前）。 */
function ipOf(ctx: Pick<Context, 'exec'>, name: string): string | undefined {
  const r = ctx.exec('container', ['inspect', name]);
  if (r.status !== 0) return undefined;
  try {
    const [first] = JSON.parse(r.stdout) as Array<{ status?: { networks?: Array<{ ipv4Address?: unknown }> } }>;
    const address = first?.status?.networks?.[0]?.ipv4Address;
    return typeof address === 'string' && address !== '' ? address.split('/')[0] : undefined;
  }
  catch {
    return undefined;
  }
}

/** 動き始めた run を four-keys に送る（送れなければ溜める。終了コードは替えない）。出す注を返す。 */
async function sendAll(ctx: Context, started: Started[]): Promise<string[]> {
  const notes: string[] = [];
  for (const one of started) {
    const sent = await sendStarted(ctx, one);
    if (sent.note !== undefined) notes.push(`four-keys: ${sent.note}`);
  }
  return notes;
}

/** `roster castlist upgrade --clear`: /healthz が 200 の時だけ、バージョンを上げる作業の印を消す（リストアの後）。 */
export async function castlistUpgradeClear(ctx: Context, deps: UpgradeDeps = realDeps): Promise<UpgradeResult> {
  const refuse = (why: string): UpgradeResult => ({ lines: [`断った: ${why}`], status: UPGRADE_EXIT.refused });
  const url = castlistUrl(ctx);
  if (url === undefined) return refuse('castlist の設定（castlist の URL）がありません');
  const upgradeEnv = ctx.config.infra[UPGRADE_ENV];
  if (upgradeEnv === undefined) return refuse(`設定の infra に環境 ${UPGRADE_ENV} がありません（roster infra list で見る）`);
  const may = judgeEnv(UPGRADE_ENV, upgradeEnv, whoOf(ctx), readApprovals(ctx.state, ctx.config.infra, ctx.project)[UPGRADE_ENV], ctx.now());
  if (!may.allow) return refuse(may.reason);
  if (readUpgradeMark(ctx) === undefined) return { lines: ['バージョンを上げる作業の印はありません'], status: UPGRADE_EXIT.done };
  if (!await healthy(deps, url, undefined)) return refuse(`castlist（${url}）の /healthz が 200 を返しません。リストアして起きてから打ち直してください`);
  ctx.state.remove(UPGRADE_MARK);
  return { lines: ['バージョンを上げる作業の印を消した'], status: UPGRADE_EXIT.done };
}
