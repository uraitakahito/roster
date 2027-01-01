// roster castlist upgrade（t-gbh2 plan-3 の案 B）。container と HTTP と DNS は偽物で、本物の castlist には触らない。
// sqlite3 は本物を使う（写しの読み・移行の数え）。偽の container の run が、写しの DB に移行の行を書く（新しいバージョンが起きる時に移行を当てるのに当たる）。
// HTTP は UpgradeDeps に偽物を入れる（test/fake-castlist.ts は Smithy の偽物で、/api/backup の raw の binary を返せないため）。
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { RESTORE_DOCS, readUpgradeMark, upgradeNotice, type UpgradeMark } from '../src/castlist.ts';
import { BACKUP_DIR, castlistUpgrade, castlistUpgradeClear, noteCovers, TRY_CONTAINER, UPGRADE_EXIT, writeBackup, type UpgradeDeps, type UpgradeResult } from '../src/commands/castlist-upgrade.ts';
import type { Context } from '../src/context.ts';
import { backfill } from '../src/four-keys.ts';
import { exec as realExec, type ExecResult } from '../src/exec.ts';
import { writeApproval } from '../src/guard.ts';
import { pinnedImage } from '../src/images.ts';
import { carryRun, extraEnv } from '../src/upgrade-steps.ts';
import { world, type World } from './helpers.ts';

const CASTLIST = 'http://127.0.0.1:8802';
const repo = join(import.meta.dirname, '..', '..');
/** 試験は本物の sqlite3 を使う。無い所（roster review run の container など）では、落ちて見えないよう飛ばす（review-5 の提案 11）。 */
const noSqlite = spawnSync('sqlite3', ['-version']).status !== 0;
const OLD_REF = 'ghcr.io/uraitakahito/castlist:v4.1.0';
const PATH = 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const IP = '192.168.70.237';
/** DNS の番地（既定の network の gateway）。container system を起こし直すと替わるので、決め打ちの頃の 192.168.64.1 と違う値で試す（t-6kws）。 */
const GATEWAY = '192.168.70.1';
const TRY_PORT = 18999;
const INFRA = {
  'castlist-upgrade': { guard: 'tpm', match: ['roster castlist upgrade'] },
  'castlist-migrate': { guard: 'human', match: ['roster castlist upgrade --migrate'] },
};

const ok = (stdout: string): ExecResult => ({ status: 0, stdout, stderr: '' });
const fail = (stderr = 'Error: 落ちた'): ExecResult => ({ status: 1, stdout: '', stderr });
/** castlist の volume の mount（作る 1 行の -v と同じ行き先。Apple Container の inspect の形）。 */
const DATA = { destination: '/data', options: [], source: '/x/volume.img', type: { volume: { cache: { on: {} }, format: 'ext4', name: 'castlist-data-v1', sync: { fsync: {} } } } };
/** container inspect の形（roster を動かす環境の Apple Container 1.7.1 で取った本物の形を縮めた物）。mounts に null を渡すと欄を書かない。 */
const running = (name: string, reference: string, env: string[], state = 'running', mounts: unknown = [DATA]): ExecResult => ok(JSON.stringify([{
  configuration: { id: name, image: { reference }, initProcess: { environment: env }, ...(mounts === null ? {} : { mounts }) },
  id: name,
  status: { state, networks: [{ ipv4Address: `${IP}/24`, hostname: `${name}.`, ipv4Gateway: GATEWAY }] },
}]));
const image = (version: string, env: string[]): ExecResult => ok(JSON.stringify([{ id: 'x', variants: [{ config: { config: { Env: env, Labels: { 'org.opencontainers.image.version': version } } } }] }]));

function sqlite(file: string, sql: string): void {
  execFileSync('sqlite3', [file, sql]);
}

/** castlist の形の DB（actors の行と、済んだ移行 1〜9）。castlist と同じく WAL の形（止まった後は -shm が無い。-readonly では開けない）。 */
function makeDb(file: string, rows: number): void {
  sqlite(file, [
    'PRAGMA journal_mode = WAL;',
    'CREATE TABLE actors (id INTEGER PRIMARY KEY);',
    ...Array.from({ length: rows }, (_, i) => `INSERT INTO actors VALUES (${i + 1});`),
    'CREATE TABLE _sqlx_migrations (version INTEGER PRIMARY KEY, success INTEGER NOT NULL);',
    ...Array.from({ length: 9 }, (_, i) => `INSERT INTO _sqlx_migrations VALUES (${i + 1}, 1);`),
  ].join(''));
}

/** 新しいバージョンが起きる時に当てる移行 0010。 */
const migrate = (file: string): void => sqlite(file, 'CREATE TABLE IF NOT EXISTS extra (id INTEGER); INSERT OR IGNORE INTO _sqlx_migrations VALUES (10, 1);');

/** roster を動かす環境の様子。 */
interface Scene {
  /** 新しいバージョンは移行 0010 を持つ。 */
  migration?: boolean
  /** 落ちる container の命令（`container` の後の字）。 */
  fails?: string[]
  /** 本物を作り直した後の /healthz（既定は新しいバージョンで 200）。 */
  afterHealth?: 'new' | 'down'
  /** 写しの試しの /healthz（既定は新しいバージョンで 200）。 */
  trialHealth?: 'new' | 'down'
  /** 名（DNS）が新しい IP を返す（既定は返す）。 */
  dns?: boolean
  /** 本物の DB を、作り直した後に空にする（行が減る）。 */
  lose?: boolean
  /** 前のバージョンで戻した後の /healthz（既定は前のバージョンで 200）。 */
  backHealth?: 'old' | 'down'
  /** この container の命令（`container` の後の字の頭）が返った所で、signal を受けたとして abort を呼ぶ。 */
  abortAfter?: string
}

interface Rig {
  w: World
  ctx: Context
  deps: UpgradeDeps
  home: string
  /** container の命令（`container` の後の字。見るだけの inspect を除く）。 */
  acts: () => string[]
  /** 本物の作り直しの run の時の印と知らせ。abort を呼んだ時は、その結果と、その時の container の命令。 */
  seen: { mark?: UpgradeMark, notice?: string, aborted?: { result: UpgradeResult, acts: string[] } }
}

/** 試験用の roster の repo（バージョンの file だけ）。 */
function fakeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-upgrade-root-')));
  for (const name of ['castlist', 'artifact-shelf', 'message-records', 'nats']) copyFileSync(join(repo, `.${name}-version`), join(root, `.${name}-version`));
  mkdirSync(join(root, '.git'));
  return root;
}

function rig(scene: Scene = {}, options: { role?: string, config?: Record<string, unknown> } = {}): Rig {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-upgrade-home-')));
  const live = join(home, '..', `${home.split('/').at(-1)}-live.db`);
  makeDb(live, 5);
  const w = world(options.config ?? { castlist: CASTLIST, infra: INFRA }, { ROSTER_ROLE: options.role ?? 'devops-engineer', HOME: home });
  w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH]));
  w.answers.set(`container image inspect ${OLD_REF}`, image('4.1.0', [PATH]));
  w.answers.set('container network inspect default', ok(JSON.stringify([{ id: 'default', status: { ipv4Gateway: GATEWAY, ipv4Subnet: '192.168.70.0/24' } }])));
  w.answers.set(`dig +short @${GATEWAY} castlist.box`, ok(scene.dns === false ? '192.168.70.200\n' : `${IP}\n`));
  for (const f of scene.fails ?? []) w.answers.set(`container ${f}`, fail());
  const root = fakeRoot();
  const target = pinnedImage(root, 'castlist');
  let liveVersion: string | undefined = '4.1.0';
  let tryUp = false;
  let abort: (() => UpgradeResult) | undefined;
  const seen: Rig['seen'] = {};
  const base = w.tpm.exec;
  const ctx: Context = {
    ...w.tpm,
    root,
    exec: (cmd, args, opts) => {
      if (cmd === 'sqlite3') return realExec(cmd, args, opts);
      const r = base(cmd, args, opts);
      if (cmd !== 'container' || r.status !== 0) return r;
      const name = args[args.indexOf('--name') + 1];
      if (args[0] === 'run' && name === TRY_CONTAINER) {
        const volume = args[args.indexOf('-v') + 1]?.replace(/:\/data$/, '') ?? '';
        if (scene.migration === true) migrate(join(volume, 'castlist.db'));
        tryUp = scene.trialHealth !== 'down';
      }
      if (args[0] === 'run' && name === 'castlist.box') {
        if (args.at(-1) === target) {
          seen.mark = readUpgradeMark(ctx);
          seen.notice = upgradeNotice(ctx);
          if (scene.migration === true) migrate(live);
          if (scene.lose === true) sqlite(live, 'DELETE FROM actors;');
          liveVersion = scene.afterHealth === 'down' ? undefined : '7.4.0';
        }
        else liveVersion = scene.backHealth === 'down' ? undefined : '4.1.0';
      }
      if (args[0] === 'stop' && args[1] === 'castlist.box') liveVersion = undefined;
      if (args[0] === 'start' && args[1] === 'castlist.box') liveVersion = scene.backHealth === 'down' ? undefined : '4.1.0';
      if (args[0] === 'stop' && args[1] === TRY_CONTAINER) tryUp = false;
      if (scene.abortAfter !== undefined && abort !== undefined && args.join(' ').startsWith(scene.abortAfter)) {
        const once = abort;
        abort = undefined;
        seen.aborted = { result: once(), acts: acts() };
      }
      return r;
    },
  };
  const health = (version: string | undefined) => version === undefined
    ? { status: 0, body: Buffer.alloc(0) }
    : { status: 200, body: Buffer.from(JSON.stringify({ status: 'ok', version, now: '2026-11-20T12:00:00Z' })) };
  const deps: UpgradeDeps = {
    get: (url) => {
      if (url === `${CASTLIST}/healthz`) return Promise.resolve(health(liveVersion));
      if (url === `${CASTLIST}/api/backup`) return Promise.resolve(liveVersion === undefined ? health(undefined) : { status: 200, body: readFileSync(live) });
      if (url === `http://127.0.0.1:${TRY_PORT}/healthz`) return Promise.resolve(health(tryUp ? '7.4.0' : undefined));
      return Promise.resolve(health(undefined));
    },
    freePort: () => Promise.resolve(TRY_PORT),
    trap: (handler) => {
      abort = handler;
      return () => {
        abort = undefined;
      };
    },
  };
  const acts = () => w.calls.filter(c => c.cmd === 'container' && !['inspect'].includes(c.args[0] ?? '') && !(['image', 'network'].includes(c.args[0] ?? '') && c.args[1] === 'inspect')).map(c => c.args.join(' '));
  return { w, ctx, deps, home, acts, seen };
}

/** castlist.box を変える命令（試しの container と pull のほか）。 */
const touches = (acts: string[]): string[] => acts.filter(a => !a.includes(TRY_CONTAINER) && !a.startsWith('image pull'));

const infraLines = (ctx: Context): Array<Record<string, unknown>> => ctx.state.lines<Record<string, unknown>>('infra.jsonl');

const modeOf = (path: string): number => statSync(path).mode & 0o777;

describe('writeBackup: 写しを本人だけが読める形で作る（t-9z75）', () => {
  const home = () => realpathSync(mkdtempSync(join(tmpdir(), 'roster-backup-home-')));

  test('folder が無ければ 700 で作り、file は 600 で作る', () => {
    const h = home();
    const path = writeBackup(h, 'castlist-backup-x.db', Buffer.from('db'));
    expect(path).toBe(join(h, BACKUP_DIR, 'castlist-backup-x.db'));
    expect(readFileSync(path, 'utf8')).toBe('db');
    expect(modeOf(join(h, BACKUP_DIR))).toBe(0o700);
    expect(modeOf(path)).toBe(0o600);
  });

  test('在る folder の mode は変えず、その中に 600 で作る', () => {
    const h = home();
    mkdirSync(join(h, BACKUP_DIR));
    chmodSync(join(h, BACKUP_DIR), 0o755);
    const path = writeBackup(h, 'castlist-backup-y.db', Buffer.from('db'));
    expect(modeOf(join(h, BACKUP_DIR))).toBe(0o755);
    expect(modeOf(path)).toBe(0o600);
  });

  test('同じ名の file が在れば作り直し、前の file の mode（644）を受け継がない', () => {
    const h = home();
    mkdirSync(join(h, BACKUP_DIR));
    const path = join(h, BACKUP_DIR, 'castlist-backup-z.db');
    writeFileSync(path, 'old', { mode: 0o644 });
    expect(modeOf(path)).toBe(0o644);
    expect(writeBackup(h, 'castlist-backup-z.db', Buffer.from('new'))).toBe(path);
    expect(readFileSync(path, 'utf8')).toBe('new');
    expect(modeOf(path)).toBe(0o600);
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade: 移行無しでバージョンを上げる', () => {
  test('--dry-run は写しで試すまでで止め、castlist.box に触らずに 0', async () => {
    const { ctx, deps, acts, home } = rig();
    const r = await castlistUpgrade(ctx, { dryRun: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(r.lines).toContain('写しで試した: 起きた（移行 無し）');
    expect(r.lines.at(-1)).toBe('下見: 移行は無いので、roster castlist upgrade で上げられます');
    expect(touches(acts())).toEqual([]);
    expect(acts()).toContain(`stop ${TRY_CONTAINER}`);
    expect(acts().at(-1)).toBe(`rm ${TRY_CONTAINER}`);
    expect(readdirSync(join(home, BACKUP_DIR)).filter(f => f.startsWith('castlist-backup-'))).toHaveLength(1);
    // 写しは置き場の folder（700）に、本人だけが読める 600 で作る（t-9z75）。home の直下には作らない。
    expect(modeOf(join(home, BACKUP_DIR))).toBe(0o700);
    expect(modeOf(join(home, BACKUP_DIR, 'castlist-backup-20261120T120000Z.db'))).toBe(0o600);
    expect(readdirSync(home).filter(f => f.startsWith('castlist-backup-'))).toEqual([]);
    expect(readUpgradeMark(ctx)).toBeUndefined();
  });

  test('写し → 試し → 止めて消して作る → 確かめ → 名、の順で上げ、infra.jsonl に書き、印を消して 0', async () => {
    const { ctx, deps, acts, home, seen } = rig();
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    const target = pinnedImage(ctx.root, 'castlist');
    expect(acts()).toEqual([
      `image pull ${target}`,
      `stop ${TRY_CONTAINER}`,
      `rm ${TRY_CONTAINER}`,
      expect.stringMatching(new RegExp(`^run -d --name ${TRY_CONTAINER.replace('.', '\\.')} -p 127\\.0\\.0\\.1:${TRY_PORT}:8080 -v /.+:/data -m 200M -c 1 ${target.replace(/[.@:]/g, '\\$&')}$`)),
      `stop ${TRY_CONTAINER}`,
      `rm ${TRY_CONTAINER}`,
      'stop castlist.box',
      'rm castlist.box',
      `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${target}`,
    ]);
    expect(r.lines).toContain('上げる: v4.1.0 → v7.4.0');
    expect(r.lines).toContain('上げた: castlist.box は v7.4.0（行 5・移行 0009 まで）');
    expect(r.lines).toContain(`名: castlist.box → ${IP}`);
    expect(infraLines(ctx).map(l => [l.env, l.role, (l.command as string[]).slice(1, 3).join(' '), l.status, l.from, l.to])).toEqual([
      ['castlist-upgrade', 'devops-engineer', 'stop castlist.box', 0, 'v4.1.0', 'v7.4.0'],
      ['castlist-upgrade', 'devops-engineer', 'rm castlist.box', 0, 'v4.1.0', 'v7.4.0'],
      ['castlist-upgrade', 'devops-engineer', 'run -d', 0, 'v4.1.0', 'v7.4.0'],
    ]);
    // 入れ替えの間は印があり、ほかのメンバーの 503 の文が「バージョンを上げています」になる。
    expect(seen.mark).toEqual({ startedAt: '2026-11-20T12:00:00.000Z', until: '2026-11-20T12:10:00.000Z', from: 'v4.1.0', to: 'v7.4.0', pid: process.pid });
    expect(seen.notice).toContain('DevOps Engineer メンバーが castlist のバージョンを上げています（v4.1.0 → v7.4.0。見込み 2026-11-20T12:10:00.000Z）');
    expect(readUpgradeMark(ctx)).toBeUndefined();
    // 確かめの写し（-after.db）は消し、前の写しだけが残る。
    expect(readdirSync(join(home, BACKUP_DIR)).filter(f => f.startsWith('castlist-backup-'))).toEqual([expect.stringMatching(/^castlist-backup-20261120T120000Z\.db$/)]);
  });

  test('infra.jsonl に書いた行を、four-keys の backfill が新しいバージョンの起こし直し 1 件として読む', async () => {
    const { ctx, deps } = rig();
    expect((await castlistUpgrade(ctx, {}, deps)).status).toBe(UPGRADE_EXIT.done);
    // 送るのは設定の four-keys の envs に名指した環境だけ（local-27 の段 B）。バージョンを上げる環境の名は castlist-upgrade。
    const named = { ...ctx, env: { ...ctx.env, ROSTER_FOUR_KEYS_URL: 'http://127.0.0.1:1' }, config: { ...ctx.config, fourKeysEnvs: ['castlist-upgrade'] } };
    const r = await backfill(named, { dryRun: true });
    expect(r.lines).toEqual([expect.stringContaining(pinnedImage(ctx.root, 'castlist')), '送る物 1 件（送っていない）']);
  });

  test('今の image が .castlist-version と同じなら、pull も写しもせずに 0', async () => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container inspect castlist.box', running('castlist.box', pinnedImage(ctx.root, 'castlist'), [PATH]));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(r.lines).toEqual(['上げるバージョンはありません（castlist.box はもう v7.4.0）']);
    expect(acts()).toEqual([]);
  });

  test.each([
    ['命令が落ちる', fail('Error: XPC connection error'), 'container network inspect default: Error: XPC connection error'],
    ['番地が無い', ok('[{"id":"default","status":{}}]'), 'container network inspect default の出力に status.ipv4Gateway（IPv4 の番地）が無い'],
    ['JSON でない', ok('default'), 'container network inspect default の出力が JSON の配列でない'],
  ])('DNS の番地が引けなければ（%s）、何も触らずに 1 で断り、訳を出す（t-6kws）', async (_, answer, why) => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container network inspect default', answer);
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toBe(`断った（何も変えていない）: 名を確かめる DNS の番地が引けません: ${why}`);
    expect(acts()).toEqual([]);
    expect(w.calls.filter(c => c.cmd === 'dig')).toEqual([]);
  });

  test('名が 3 分の内に新しい IP を返さなければ 12（上げたバージョンは動いたまま）', async () => {
    const { w, ctx, deps } = rig({ dns: false });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.dns);
    expect(r.lines.at(-1)).toMatch(/^名 castlist\.box が 3 分の内に新しい IP（192\.168\.70\.237）を返しません/);
    expect(w.calls.filter(c => c.cmd === 'dig')).toHaveLength(90);
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade: 移行を伴ってバージョンを上げる', () => {
  test('--dry-run は 20 で、承認の 1 行（バージョンと移行の番号）を出す。castlist.box に触らない', async () => {
    const { ctx, deps, acts } = rig({ migration: true });
    const r = await castlistUpgrade(ctx, { dryRun: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
    expect(r.lines).toContain('写しで試した: 起きた（移行 0010）');
    expect(r.lines.at(-1)).toContain('roster infra approve castlist-migrate --minutes 60 --note "v7.4.0 0010"');
    expect(touches(acts())).toEqual([]);
  });

  // castlist の宣言は、castlist-migrate を TPM に相談にした（t-2ysq）。承認も note の照らしも無く、--migrate で通る。
  const CONSULT_INFRA = { ...INFRA, 'castlist-migrate': { guard: 'tpm', match: ['roster castlist upgrade --migrate'] } };

  test('castlist-migrate が TPM に相談なら、--dry-run の 20 は TPM メンバーへの相談を言い、承認の 1 行を出さない（t-2ysq）', async () => {
    const { ctx, deps, acts } = rig({ migration: true }, { config: { castlist: CASTLIST, infra: CONSULT_INFRA } });
    const r = await castlistUpgrade(ctx, { dryRun: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
    expect(r.lines.at(-1)).toBe('移行があります（v7.4.0 0010。当てた後は前のバージョンへ戻せない。戻すのは写しから）。バージョンと移行の番号を TPM メンバーに返して相談し、答えの後に roster castlist upgrade --migrate を打ってください');
    expect(touches(acts())).toEqual([]);
  });

  test('castlist-migrate が TPM に相談なら、--migrate は承認無しで上げて 0（t-2ysq）', async () => {
    const { ctx, deps } = rig({ migration: true }, { config: { castlist: CASTLIST, infra: CONSULT_INFRA } });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(r.lines).toContain('上げた: castlist.box は v7.4.0（行 5・移行 0010 まで）');
  });

  test('castlist-migrate が HUMAN だけか宣言が無ければ、--dry-run の 20 は相談を勧めず、手続きを見るよう言う（t-2ysq）', async () => {
    for (const infra of [{ ...INFRA, 'castlist-migrate': { guard: 'human-only', match: ['roster castlist upgrade --migrate'] } }, { 'castlist-upgrade': INFRA['castlist-upgrade'] }]) {
      const { ctx, deps } = rig({ migration: true }, { config: { castlist: CASTLIST, infra } });
      const r = await castlistUpgrade(ctx, { dryRun: true }, deps);
      expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
      expect(r.lines.at(-1)).toBe('移行があります（v7.4.0 0010）。環境 castlist-migrate の手続き（roster infra list）を見て、TPM メンバーに返してください');
    }
  });

  // 断るのは、移行の判じの前の環境 castlist-upgrade の役割の確かめ（castlist-migrate の役割の止めは guard.test.ts が見る）。
  test('castlist-migrate が TPM に相談でも、DevOps Engineer メンバーでなければ --migrate は castlist-upgrade の段で断る（t-2ysq）', async () => {
    const { ctx, deps, acts } = rig({ migration: true }, { role: 'software-engineer', config: { castlist: CASTLIST, infra: CONSULT_INFRA } });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('DevOps Engineer メンバーだけ');
    expect(touches(acts())).toEqual([]);
  });

  test('--migrate が無ければ 20 で断る（何も変えていない）', async () => {
    const { ctx, deps, acts } = rig({ migration: true });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
    expect(r.lines.at(-1)).toMatch(/^断った（何も変えていない）: 移行があります/);
    expect(touches(acts())).toEqual([]);
  });

  test('--migrate でも承認が無ければ 20', async () => {
    const { ctx, deps, acts } = rig({ migration: true });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
    expect(r.lines.at(-1)).toContain('HUMAN の承認が要ります');
    expect(touches(acts())).toEqual([]);
  });

  test('承認の note に移行の番号が無ければ 20（別のバージョンを上げる承認を使い回さない）', async () => {
    const { ctx, deps, acts } = rig({ migration: true });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T13:00:00Z', note: 'v7.4.0 にバージョンを上げる' });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.needsApproval);
    expect(r.lines.at(-1)).toContain('承認の note（v7.4.0 にバージョンを上げる）に、バージョンと移行の番号（v7.4.0 0010）が全て語として入っていません');
    expect(touches(acts())).toEqual([]);
  });

  test('--migrate と、バージョンと番号を持つ承認があれば上げて 0。infra.jsonl に移行の番号を残す', async () => {
    const { ctx, deps } = rig({ migration: true });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T13:00:00Z', note: 'PM 承認 v7.4.0 0010' });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(r.lines).toContain('上げた: castlist.box は v7.4.0（行 5・移行 0010 まで）');
    expect(infraLines(ctx).every(l => JSON.stringify(l.migrations) === '["0010"]')).toBe(true);
  });

  test('上げた後に /healthz が応えなければ、戻さずに止めて 11。印は残り、次のバージョンを上げる命令を断り、503 の文がリストアを頼む', async () => {
    const { ctx, deps, acts } = rig({ migration: true, afterHealth: 'down' });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T13:00:00Z', note: 'v7.4.0 0010' });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.stuck);
    expect(r.lines.at(-1)).toMatch(/^戻せません。HUMAN に写し（.+castlist-backup-20261120T120000Z\.db）からのリストアを頼んでください/);
    expect(touches(acts()).slice(-2)).toEqual([expect.stringMatching(/^run -d --name castlist\.box /), 'stop castlist.box']);
    expect(readUpgradeMark(ctx)?.stuck?.backup).toMatch(/castlist-backup-20261120T120000Z\.db$/);
    expect(upgradeNotice(ctx)).toContain('HUMAN');
    expect(upgradeNotice(ctx)).toContain(RESTORE_DOCS);
    const again = await castlistUpgrade(ctx, {}, deps);
    expect(again.status).toBe(UPGRADE_EXIT.refused);
    expect(again.lines.at(-1)).toMatch(/前に始めたバージョンを上げる作業（v4\.1\.0 → v7\.4\.0）が戻せずに止まっています/);
  });

  test('上げた後に行が減ったら、移行があれば戻さずに 11（container は動いたまま）', async () => {
    const { ctx, deps, acts } = rig({ migration: true, lose: true });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T13:00:00Z', note: 'v7.4.0 0010' });
    const r = await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(r.status).toBe(UPGRADE_EXIT.stuck);
    expect(r.lines).toContain('上げた後の確かめが落ちました: 行が減りました（5 → 0）');
    expect(touches(acts()).at(-1)).toMatch(/^run -d --name castlist\.box /);
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade: 戻す', () => {
  test('新しいバージョンの run が落ちたら、前の image で作り直して 10。印は消す', async () => {
    const { ctx, deps, acts } = rig({ fails: [`run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${pinnedImage(fakeRoot(), 'castlist')}`] });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(acts()).slice(-2)).toEqual(['rm castlist.box', `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${OLD_REF}`]);
    expect(r.lines.at(-1)).toMatch(/^戻した: castlist\.box は v4\.1\.0 のまま/);
    expect(readUpgradeMark(ctx)).toBeUndefined();
  });

  test('移行が無く、上げた後に /healthz が応えなければ、前の image で作り直して 10', async () => {
    const { ctx, deps, acts, w } = rig({ afterHealth: 'down' });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(acts()).slice(-3)).toEqual(['stop castlist.box', 'rm castlist.box', `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${OLD_REF}`]);
    // 待ちは時刻と回の両方で区切る（試験の時計は進まないので、回の 60 で終わる）。
    expect(w.slept()).toBeGreaterThanOrEqual(60);
  });

  test('rm が落ちたら、同じ container を start で戻して 10', async () => {
    const { ctx, deps, acts } = rig({ fails: ['rm castlist.box'] });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(acts()).slice(-1)).toEqual(['start castlist.box']);
  });

  test('stop が落ちても castlist が応えていれば、何も変えずに 1', async () => {
    const { ctx, deps, acts } = rig({ fails: ['stop castlist.box'] });
    // stop が落ちた（偽の exec は落ちた命令の後の様子を変えない）ので、castlist は動いたまま。
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(touches(acts())).toEqual(['stop castlist.box']);
    expect(readUpgradeMark(ctx)).toBeUndefined();
  });

  test('前のバージョンで作り直しても /healthz が応えなければ、戻せないとして 11', async () => {
    const { ctx, deps } = rig({ afterHealth: 'down', backHealth: 'down' });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.stuck);
    expect(r.lines).toContain('戻した castlist.box の /healthz が 60 秒の内に v4.1.0 で 200 を返しません');
    expect(readUpgradeMark(ctx)?.stuck).toBeDefined();
  });

  test('入れ替えの途中で signal を受けたら、移行が無ければ前の image で作り直して 10。印は消す', async () => {
    const root = fakeRoot();
    const { ctx, deps, seen } = rig({ abortAfter: `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${pinnedImage(root, 'castlist')}` });
    await castlistUpgrade(ctx, {}, deps);
    expect(seen.aborted?.result.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(seen.aborted?.result.lines).toContain('途中で止められました（signal）');
    expect(touches(seen.aborted?.acts ?? []).slice(-3)).toEqual(['stop castlist.box', 'rm castlist.box', `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${OLD_REF}`]);
  });

  test('移行のあるバージョンでも、新しいバージョンの run の前に signal を受けたら、前の image で作り直して 10（review-6 の指摘 2）', async () => {
    const { ctx, deps, seen } = rig({ migration: true, abortAfter: 'rm castlist.box' });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T15:00:00.000Z', note: 'v7.4.0 0010' });
    await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(seen.aborted?.result.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(seen.aborted?.acts ?? []).at(-1)).toBe(`run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${OLD_REF}`);
  });

  test('移行のあるバージョンで、新しいバージョンの run の後に signal を受けたら、戻さずに戻せない印を書いて 11', async () => {
    const root = fakeRoot();
    const newRun = `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${pinnedImage(root, 'castlist')}`;
    const { ctx, deps, seen } = rig({ migration: true, abortAfter: newRun });
    writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T15:00:00.000Z', note: 'v7.4.0 0010' });
    await castlistUpgrade(ctx, { migrate: true }, deps);
    expect(seen.aborted?.result.status).toBe(UPGRADE_EXIT.stuck);
    expect(touches(seen.aborted?.acts ?? []).at(-1)).toBe(newRun);
  });

  test.each([false, true])('確かめが通った後（名を待つ間）に signal を受けたら、上げたバージョンを残して 12。戻せない印も書かない（移行 %s。review-6 の指摘 1）', async (migration) => {
    const { ctx, deps, seen } = rig({ migration, abortAfter: 'inspect castlist.box' });
    if (migration) writeApproval(ctx.state, ctx.project, 'castlist-migrate', { until: '2026-11-20T15:00:00.000Z', note: 'v7.4.0 0010' });
    await castlistUpgrade(ctx, { migrate: migration }, deps);
    expect(seen.aborted?.result.status).toBe(UPGRADE_EXIT.dns);
    expect(seen.aborted?.result.lines.some(l => l.startsWith('上げた: castlist.box は v7.4.0'))).toBe(true);
    expect(touches(seen.aborted?.acts ?? []).filter(a => a.includes(OLD_REF))).toEqual([]);
    expect(readUpgradeMark(ctx)).toBeUndefined();
  });

  test('前の image の run も落ちたら 11（戻せない）', async () => {
    const root = fakeRoot();
    const { ctx, deps } = rig({ fails: [
      `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${pinnedImage(root, 'castlist')}`,
      `run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${OLD_REF}`,
    ] });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.stuck);
    expect(readUpgradeMark(ctx)?.stuck).toBeDefined();
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade: 断る（castlist.box に触らない）', () => {
  test('DevOps Engineer メンバーでなければ断る', async () => {
    const { ctx, deps, w } = rig({}, { role: 'software-engineer' });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('DevOps Engineer メンバーだけです');
    expect(w.calls).toEqual([]);
  });

  test('環境 castlist-upgrade の持ち主でない project の DevOps なら、バージョンを上げる命令も --clear も断る（t-sgnw の段 3）', async () => {
    const config = { castlist: CASTLIST, infra: { ...INFRA, 'castlist-upgrade': { ...INFRA['castlist-upgrade'], owner: 'someone-else' } } };
    const { ctx, deps, w } = rig({}, { config });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('環境 castlist-upgrade の持ち主は someone-else の project です');
    const clear = await castlistUpgradeClear(ctx, deps);
    expect(clear.status).toBe(UPGRADE_EXIT.refused);
    expect(clear.lines.at(-1)).toContain('環境 castlist-upgrade の持ち主は someone-else の project です');
    expect(w.calls).toEqual([]);
  });

  test('設定に環境 castlist-upgrade が無ければ断る。--migrate は castlist-migrate も要る', async () => {
    const none = rig({}, { config: { castlist: CASTLIST } });
    expect((await castlistUpgrade(none.ctx, {}, none.deps)).lines.at(-1)).toContain('環境 castlist-upgrade がありません');
    const half = rig({}, { config: { castlist: CASTLIST, infra: { 'castlist-upgrade': INFRA['castlist-upgrade'] } } });
    const r = await castlistUpgrade(half.ctx, { migrate: true }, half.deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('環境 castlist-migrate がありません');
    expect(half.w.calls).toEqual([]);
  });

  test('前の名 castlist で動いていれば断る（名の移しは roster setup の段）', async () => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container inspect castlist.box', fail('Error: container not found: castlist.box'));
    w.answers.set('container inspect castlist', running('castlist', OLD_REF, [PATH]));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('castlist が前の名 castlist で動いています');
    expect(acts()).toEqual([]);
  });

  test('今の container に image の既定でない -e があれば断る（作り直すと消えるため）', async () => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH, 'CASTLIST_X=1']));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('image の既定でない環境変数があります（CASTLIST_X）');
    expect(acts()).toEqual([]);
  });

  test('今の container に作り直す 1 行に無い mount があれば断る（作り直すと消えるため。local-62・台帳 #3086）', async () => {
    const { w, ctx, deps, acts } = rig();
    const extra = { destination: '/etc/castlist-extra', options: ['ro'], source: '/Users/me/extra', type: { virtiofs: {} } };
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH], 'running', [DATA, extra]));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('作り直す 1 行に無い mount があります（/etc/castlist-extra）');
    expect(acts()).toEqual([]);
  });

  test('今の container の mount が読めなければ断る（足した mount が消えるか分からない。local-62）', async () => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH], 'running', null));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('今の container の mount が読めません');
    expect(acts()).toEqual([]);
  });

  test('止まっている castlist.box は断る（起こすのは HUMAN）', async () => {
    const { w, ctx, deps, acts } = rig();
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH], 'stopped'));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(acts()).toEqual([]);
  });

  test('写しで新しいバージョンが起きなければ断り、試しの container を消す', async () => {
    const { ctx, deps, acts } = rig({ trialHealth: 'down' });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toMatch(/写しで v7\.4\.0 が起きません: \/healthz が 60 秒の内に/);
    expect(touches(acts())).toEqual([]);
    expect(acts().slice(-2)).toEqual([`stop ${TRY_CONTAINER}`, `rm ${TRY_CONTAINER}`]);
  });

  test('pull が落ちたら断る', async () => {
    const root = fakeRoot();
    const { ctx, deps, acts } = rig({ fails: [`image pull ${pinnedImage(root, 'castlist')}`] });
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(acts()).toEqual([`image pull ${pinnedImage(root, 'castlist')}`]);
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade --clear', () => {
  const stuckMark: UpgradeMark = { startedAt: '2026-11-20T11:00:00.000Z', until: '2026-11-20T11:05:00.000Z', from: 'v4.1.0', to: 'v7.4.0', stuck: { backup: '/x/castlist-backup.db' } };

  test('印が無ければ 0', async () => {
    const { ctx, deps } = rig();
    expect(await castlistUpgradeClear(ctx, deps)).toEqual({ lines: ['バージョンを上げる途中の印はありません'], status: 0 });
  });

  test('/healthz が 200 を返すまでは消さない。返せば消す', async () => {
    const { ctx, deps } = rig();
    ctx.state.write('castlist-upgrade.json', stuckMark);
    const down: UpgradeDeps = { ...deps, get: () => Promise.resolve({ status: 0, body: Buffer.alloc(0) }) };
    expect((await castlistUpgradeClear(ctx, down)).status).toBe(UPGRADE_EXIT.refused);
    expect(readUpgradeMark(ctx)).toBeDefined();
    expect(await castlistUpgradeClear(ctx, deps)).toEqual({ lines: ['バージョンを上げる途中の印を消した'], status: 0 });
    expect(readUpgradeMark(ctx)).toBeUndefined();
  });

  test('DevOps Engineer メンバーでなければ断る', async () => {
    const { ctx, deps } = rig({}, { role: 'tpm' });
    ctx.state.write('castlist-upgrade.json', stuckMark);
    expect((await castlistUpgradeClear(ctx, deps)).status).toBe(UPGRADE_EXIT.refused);
    expect(readUpgradeMark(ctx)).toBeDefined();
  });
});

describe('noteCovers', () => {
  test('バージョンと増えた移行の番号（4 桁）が、全て空白で割った語として入っていること', () => {
    expect(noteCovers('v4.2.0 0010 0011', 'v4.2.0', [10, 11])).toBe(true);
    expect(noteCovers('PM 承認 v4.2.0 0010', 'v4.2.0', [10])).toBe(true);
    expect(noteCovers('v4.2.0 0010', 'v4.2.0', [10, 11])).toBe(false);
    expect(noteCovers('v4.2.0-0010', 'v4.2.0', [10])).toBe(false);
    expect(noteCovers('v4.2.0 10', 'v4.2.0', [10])).toBe(false);
    expect(noteCovers('v6.0.0 0010', 'v4.2.0', [10])).toBe(false);
    expect(noteCovers(undefined, 'v4.2.0', [])).toBe(false);
  });
});

describe.skipIf(noSqlite)('roster castlist upgrade: 設定の castlist-frame（HEXASCOPE-9）', () => {
  const GLOSSARY = 'CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:8808';
  const DOCS = 'CASTLIST_FRAME_AGENT_DOCS_URL=https://example.com/agents.json';
  const config = { 'castlist': CASTLIST, 'infra': INFRA, 'castlist-frame': { 'glossary-url': 'http://127.0.0.1:8808', 'agent-docs-url': 'https://example.com/agents.json' } };
  const RUN = 'run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1';
  const GIVEN = '渡す設定（-e。設定の castlist-frame）: CASTLIST_FRAME_GLOSSARY_URL・CASTLIST_FRAME_AGENT_DOCS_URL';

  test('初めて渡す時（今の container に -e が無い）: 試しと新しいバージョンに -e で渡し、下見に名を出す', async () => {
    const { ctx, deps, acts } = rig({}, { config });
    const dry = await castlistUpgrade(ctx, { dryRun: true }, deps);
    expect(dry.status).toBe(UPGRADE_EXIT.done);
    expect(dry.lines).toContain(GIVEN);
    expect(acts().find(a => a.startsWith(`run -d --name ${TRY_CONTAINER} `))).toContain(` -e ${GLOSSARY} -e ${DOCS} `);
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(touches(acts()).at(-1)).toBe(`${RUN} -e ${GLOSSARY} -e ${DOCS} ${pinnedImage(ctx.root, 'castlist')}`);
  });

  test('設定に書かなければ、渡す設定の行を出さない', async () => {
    const { ctx, deps } = rig();
    const dry = await castlistUpgrade(ctx, { dryRun: true }, deps);
    expect(dry.lines.some(l => l.startsWith('渡す設定'))).toBe(false);
  });

  test('今の container が持つ -e も、設定が渡す名なら断らない（設定の値で作り直し、値が違う名を出す）', async () => {
    const { w, ctx, deps, acts } = rig({}, { config });
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH, 'CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:1', DOCS]));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.done);
    expect(r.lines).toContain(`${GIVEN}（今の container と値が違う: CASTLIST_FRAME_GLOSSARY_URL）`);
    expect(touches(acts()).at(-1)).toBe(`${RUN} -e ${GLOSSARY} -e ${DOCS} ${pinnedImage(ctx.root, 'castlist')}`);
  });

  test('設定に無い -e が今の container に在れば、今までどおり断る。frame の名なら、設定に書くよう添える', async () => {
    const { w, ctx, deps, acts } = rig({}, { config });
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH, GLOSSARY, 'CASTLIST_FRAME_LINKS={}']));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.refused);
    expect(r.lines.at(-1)).toContain('image の既定でない環境変数があります（CASTLIST_FRAME_LINKS）');
    expect(r.lines.at(-1)).toContain('設定の castlist-frame に書けば、roster が渡します');
    expect(acts()).toEqual([]);
  });

  test('戻しは、設定の値でなく、前の container の値で作り直す（設定の値が悪くて起きない時に、戻しも起きなくなるのを避ける）', async () => {
    const { w, ctx, deps, acts } = rig({ afterHealth: 'down' }, { config });
    w.answers.set('container inspect castlist.box', running('castlist.box', OLD_REF, [PATH, 'CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:1']));
    const r = await castlistUpgrade(ctx, {}, deps);
    expect(r.status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(acts()).at(-1)).toBe(`${RUN} -e CASTLIST_FRAME_GLOSSARY_URL=http://127.0.0.1:1 ${OLD_REF}`);
    const none = rig({ afterHealth: 'down' }, { config });
    expect((await castlistUpgrade(none.ctx, {}, none.deps)).status).toBe(UPGRADE_EXIT.rolledBack);
    expect(touches(none.acts()).at(-1)).toBe(`${RUN} ${OLD_REF}`);
  });
});

describe('upgrade-steps: 設定が渡す -e（HEXASCOPE-9）', () => {
  test('extraEnv は、image の既定と、設定が渡す名を数えない', () => {
    expect(extraEnv([PATH, 'A=1', 'B=2'], [PATH])).toEqual(['A=1', 'B=2']);
    expect(extraEnv([PATH, 'A=1', 'B=2'], [PATH], ['A'])).toEqual(['B=2']);
  });

  test('carryRun は、設定が渡す名の -e を今の container の値に替えない（ほかの -e は今までどおり替える）', () => {
    const run = ['container', 'run', '-e', 'A=new', '-e', 'B=new', 'img'];
    const r = { name: 'x', reference: 'old', env: [PATH, 'A=old', 'B=old', 'C=old'], imageEnv: [PATH] };
    expect(carryRun(run, 'img', r).argv).toEqual(['container', 'run', '-e', 'A=old', '-e', 'B=old', '-e', 'C=old', 'img']);
    expect(carryRun(run, 'img', r, ['A']).argv).toEqual(['container', 'run', '-e', 'A=new', '-e', 'B=old', '-e', 'C=old', 'img']);
  });
});

describe('roster castlist upgrade の旗', () => {
  test('名・volume・口・image を CLI の旗で受けない（試しと戻しだけが中で使う）', async () => {
    const { buildProgram } = await import('../src/program.ts');
    const upgrade = buildProgram().commands.find(c => c.name() === 'castlist')?.commands.find(c => c.name() === 'upgrade');
    expect(upgrade?.options.map(o => o.long).sort()).toEqual(['--clear', '--dry-run', '--migrate']);
  });
});
