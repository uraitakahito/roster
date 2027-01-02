// roster setup（新しい環境の準備。t-85wv の plan-4）。外の命令は偽物（world の answers）で、本物の container・DNS には触らない。
// container の出力は、roster を動かす環境の Apple Container 1.7.1 で取った本物の形（2026-12-03）。
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PassThrough } from 'node:stream';
import { askFrom, DNS_CREATE, realDeps, serviceRuns, setup, type SetupDeps } from '../src/commands/setup.ts';
import { rawConfig, readRolesConfig, rolesConfigFile } from '../src/config.ts';
import { createContext, type Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { startedOf } from '../src/four-keys.ts';
import { pinnedImage, type PinnedName } from '../src/images.ts';
import { infraAdopt } from '../src/org-adopt.ts';
import { ORG_CHANGES, type InfraChange } from '../src/org-infra.ts';
import { OPTIONAL_SHARED_INFRA, SCREEN_INFRA, SETUP_INFRA } from '../src/shared-config.ts';
import { orgStateDir } from '../src/org.ts';
import { State } from '../src/state.ts';
import { carryRun, type Running } from '../src/upgrade-steps.ts';
import { mountFlag } from '../src/declared-run.ts';
import { world, type World } from './helpers.ts';
import { deadUrl } from './next-fake.ts';

const CASTLIST = 'http://127.0.0.1:8802';
const repo = join(import.meta.dirname, '..', '..');

/** 試験用の roster の repo（バージョンの file だけを写す）。worktree なら .git を file にする。 */
function fakeRoot(worktree = false): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-setup-root-')));
  for (const name of ['castlist', 'artifact-shelf', 'message-records', 'lightboard', 'local-issues', 'nats']) copyFileSync(join(repo, `.${name}-version`), join(root, `.${name}-version`));
  if (worktree) writeFileSync(join(root, '.git'), 'gitdir: /x/.git/worktrees/y\n');
  else mkdirSync(join(root, '.git'));
  return root;
}

const ok = (stdout: string): ExecResult => ({ status: 0, stdout, stderr: '' });
const box = (name: string, state: 'running' | 'stopped', reference: string, address?: string): ExecResult => ok(JSON.stringify([{ configuration: { id: name, image: { reference }, mounts: [] }, id: name, status: { state, ...(address === undefined ? {} : { networks: [{ ipv4Address: `${address}/24` }] }) } }]));
const noContainer = (name: string): ExecResult => ({ status: 1, stdout: '', stderr: `Error: container not found: ${name}` });
const noVolume = (name: string): ExecResult => ({ status: 1, stdout: '', stderr: `Error: volume not found: ${name}` });

const CONTAINERS = ['castlist.box', 'castlist', 'roster-nats', 'artifact-shelf.box', 'message-records.box', 'pagetray.box', 'lightboard', 'local-issues.box'];
const VOLUMES = ['castlist-data-v1', 'roster-nats-data', 'artifact-shelf-data-v1', 'message-records-data-v1', 'local-issues-data-v1'];
const REFS: Record<string, string> = {
  'castlist.box': 'ghcr.io/uraitakahito/castlist:v7.4.0',
  'roster-nats': 'nats:2.15.3',
  'artifact-shelf.box': 'ghcr.io/uraitakahito/artifact-shelf:v2.3.0',
  'message-records.box': 'ghcr.io/uraitakahito/message-records:v5.1.3',
  'pagetray.box': 'ghcr.io/uraitakahito/pagetray:v4.2.0',
  'lightboard': 'ghcr.io/uraitakahito/lightboard:v1.45.0',
  'local-issues.box': 'ghcr.io/uraitakahito/local-issues:v0.3.0',
};

/** lightboard の入口（/api/home）の答え（1.17.0 の上流の 4 つ）。states は上流の id → 状態（書かない上流は up）。 */
const home = (states: Record<string, string> = {}): string => JSON.stringify({ services: ['castlist', 'artifact-shelf', 'message-records', 'actions-stopwatch'].map(id => ({ id, status: { state: states[id] ?? 'up' } })) });

/** roster を動かす環境の様子。containers は名 → 状態（無い名は、無い）。 */
interface Machine {
  installed?: boolean
  system?: 'running' | 'stopped'
  domains?: string[]
  containers?: Record<string, 'running' | 'stopped'>
  volumes?: string[]
  /** 落ちる命令（`<命令> <引数…>` の字）。 */
  fails?: string[]
}

const PRESENT: Machine = {
  system: 'running',
  domains: ['box', 'waggle'],
  containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'message-records.box': 'running', 'lightboard': 'running', 'local-issues.box': 'running' },
  volumes: VOLUMES,
};

function machine(w: World, m: Machine): void {
  const a = w.answers;
  a.set('container --version', m.installed === false ? { status: 127, stdout: '', stderr: 'spawnSync container ENOENT' } : ok('container CLI version 1.7.1 (build: release, commit: unspeci)\n'));
  a.set('container system status', ok(`FIELD               VALUE\nstatus              ${m.system ?? 'running'}\nclient.version      1.7.1\n`));
  a.set('container system dns list', ok(`DOMAIN\n${(m.domains ?? []).join('\n')}\n`));
  for (const name of CONTAINERS) {
    const state = m.containers?.[name];
    a.set(`container inspect ${name}`, state === undefined ? noContainer(name) : box(name, state, REFS[name] ?? `ghcr.io/uraitakahito/${name}:v0.1.0`));
  }
  for (const v of VOLUMES) a.set(`container volume inspect ${v}`, (m.volumes ?? []).includes(v) ? ok('[]') : noVolume(v));
  for (const f of m.fails ?? []) a.set(f, { status: 1, stdout: '', stderr: 'Error: 落ちた' });
}

interface Fakes extends SetupDeps {
  ttyCalls: string[][]
  asked: string[]
}

/** 外の物とのつなぎの偽物。answer は [y/N] への答え。web が false なら、確かめの GET はつながらない。 */
function fakes(answer = 'y', web = true): Fakes {
  const ttyCalls: string[][] = [];
  const asked: string[] = [];
  return {
    ttyCalls,
    asked,
    tty: (cmd, args) => {
      ttyCalls.push([cmd, ...args]);
      return 0;
    },
    isTty: () => true,
    ask: (q) => {
      asked.push(q);
      return Promise.resolve(answer);
    },
    get: url => Promise.resolve(!web
      ? undefined
      : url.endsWith(':8803/api/home')
        ? { status: 200, body: home() }
        : { status: 200, body: '{"status":"ok"}' }),
    reach: () => Promise.resolve(web),
    nats: () => Promise.resolve(web ? undefined : 'つながらない'),
  };
}

/** 基盤の container の守りの宣言（roster の repo の設定と同梱の file。setup が組織の設定に無い名を書く。local-13 の段 4）。 */
const SHARED_DECLS: Record<string, unknown> = (() => {
  const own = (rawConfig(join(repo, '.claude', 'roles', 'config.jsonc')).infra ?? {}) as Record<string, unknown>;
  const bundled = (rawConfig(join(repo, 'cli', 'shared-infra.jsonc')).infra ?? {}) as Record<string, unknown>;
  return Object.fromEntries(SETUP_INFRA.map(name => [name, own[name] ?? bundled[name]]));
})();

/** bare は、基盤の守りの宣言を設定に足さない（setup が書く道の試験）。 */
function setupWorld(m: Machine, options: { worktree?: boolean, config?: Record<string, unknown>, env?: NodeJS.ProcessEnv, bare?: boolean } = {}): { w: World, ctx: Context } {
  // roster setup は HUMAN の terminal で打つ（roster が起こした TPM 側の居場所でない: Key も役も無い）。
  const given = options.config ?? { castlist: CASTLIST };
  const config = options.bare === true ? given : { ...given, infra: { ...SHARED_DECLS, ...(given.infra as Record<string, unknown> | undefined) } };
  const w = world(config, { ROSTER_KEY: '', ROSTER_ROLE: '', ...options.env });
  machine(w, m);
  return { w, ctx: { ...w.tpm, root: fakeRoot(options.worktree) } };
}

/** 変える命令（見るだけの inspect・image inspect・network inspect・list・status・--version のほか）。 */
const changes = (w: World): string[] => w.calls.filter(c => c.cmd === 'container' && !['inspect', '--version'].includes(c.args[0] ?? '') && !(['volume', 'image', 'network'].includes(c.args[0] ?? '') && c.args[1] === 'inspect') && !(c.args[0] === 'system' && ['status', 'dns'].includes(c.args[1] ?? ''))).map(c => [c.cmd, ...c.args].join(' '));

const infraLines = (ctx: Context): Array<Record<string, unknown>> => {
  try {
    return readFileSync(join(ctx.state.dir, 'infra.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>);
  }
  catch {
    return [];
  }
};

describe('roster setup: 今の環境（全て在って動いている）', () => {
  test('何も打たず、[y/N] も sudo も聞かず、確かめが通って 0', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(f.ttyCalls).toEqual([]);
    expect(f.asked).toEqual([]);
    expect(r.lines.at(-1)).toBe('全て在る。何も実行していない');
    expect(w.printed).toContain('2. DNS の domain box: 在る');
  });

  test('--check も同じく 0（見るだけ）', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
  });

  test('バージョンが違う物は「バージョンが違う」と出すだけで、上げない', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    w.answers.set('container inspect lightboard', box('lightboard', 'running', 'ghcr.io/uraitakahito/lightboard:v0.9.0'));
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(w.printed).toContain('    注: バージョンが違う（今は v0.9.0、roster が求めるのは v1.45.0）。下の「バージョンを上げる手順」の 1 を見る');
    expect(w.printed).toContain('  1. lightboard  v0.9.0 → v1.45.0');
  });

  test('digest で名指して動いている物（tag の無い参照）も、同じバージョンと読む', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const digest = pinnedImage(ctx.root, 'castlist').split('@')[1] ?? '';
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', `ghcr.io/uraitakahito/castlist@${digest}`));
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.join('\n')).not.toContain('バージョンが違う');
  });

  test('止まっている物は「止まっている（起こす）」と分けて聞く。止めた記録が無ければ注を付けない（N なら何も打たない）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'artifact-shelf.box': 'stopped' } });
    const f = fakes('');
    const r = await setup(ctx, { check: false }, f);
    expect(w.printed).toContain('5. artifact-shelf（ページの置き場）: 止まっている（起こす）');
    expect(w.printed).toContain('    y で打つ: container start artifact-shelf.box');
    expect(w.printed.join('\n')).not.toContain('手入れ');
    expect(f.asked).toEqual(['上の「y で打つ」を順に打ちますか [y/N] ']);
    expect(r).toEqual({ lines: ['何も実行していない'], status: 1 });
    expect(changes(w)).toEqual([]);
  });

  test('--check は、写して打つ roster setup の 1 行を先頭に出し、段は名と状態だけを並べる（個々の命令を出さない。t-5x4n・t-8xwt）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'castlist.box': 'stopped', 'lightboard': 'stopped' } });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(r.lines.at(-1)).toBe('動いている物の確かめは通った。止まっている・無い物は、roster setup が起こした後に確かめる');
    expect(w.printed.slice(0, 3)).toEqual([
      `起動する物がある。この folder（${ctx.project}）で次の 1 行を写して実行する。一覧を見せて [y/N] を 1 度聞き、y で順に起動する（下の物を 1 つずつ実行しなくてよい）:`,
      `    ${join(ctx.root, 'cli', 'bin', 'roster')} setup`,
      '',
    ]);
    expect(w.printed).toContain('3. castlist（セッションの台帳）: 止まっている（起こす）');
    expect(w.printed.some(l => l.includes('container start'))).toBe(false);
    expect(w.printed.some(l => l.includes('で打つ:'))).toBe(false);
    expect(changes(w)).toEqual([]);
  });

  test('--check で作る物があれば、先頭の文は「作る・起こす」と言う', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'message-records.box': 'running' } });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(w.printed[0]).toBe(`作る・起動する物がある。この folder（${ctx.project}）で次の 1 行を写して実行する。一覧を見せて [y/N] を 1 度聞き、y で順に作り・起動する（下の物を 1 つずつ実行しなくてよい）:`);
    expect(w.printed).toContain('7. lightboard（画面）: 無い（作る）');
    expect(w.printed.some(l => l.includes('container run'))).toBe(false);
  });

  test('止めた手が infra.jsonl の最後なら、止めた時刻とメンバーを注に添える（後で起こした物・落ちた手は見ない）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'roster-nats': 'stopped', 'message-records.box': 'stopped', 'lightboard': 'stopped' } });
    const at = '2026-12-06T01:23:49.030Z';
    // lightboard: DevOps Engineer メンバーが止めたのが最後（注を付ける）。前のバージョンの字の command も読む。
    ctx.state.append('infra.jsonl', { at: '2026-12-05T00:00:00.000Z', env: 'lightboard', role: 'devops-engineer', key: 'devops', command: 'container start lightboard', status: 0 });
    ctx.state.append('infra.jsonl', { at, env: 'lightboard', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'lightboard'], status: 0 });
    // pagetray: 止めた後に起こした（注を付けない）。
    ctx.state.append('infra.jsonl', { at, env: 'pagetray', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'pagetray.box'], status: 0 });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T02:00:00.000Z', env: 'pagetray', via: 'setup', command: ['container', 'start', 'pagetray.box'], status: 0 });
    // NATS: 止める手が落ちた（注を付けない）。
    ctx.state.append('infra.jsonl', { at, env: 'nats', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'roster-nats'], status: 1 });
    await setup(ctx, { check: true }, fakes());
    const d = new Date(at);
    const two = (n: number): string => String(n).padStart(2, '0');
    const when = `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
    const out = w.printed;
    const lightboard = out.indexOf('7. lightboard（画面）: 止まっている（起こす）');
    expect(out.slice(lightboard + 1, lightboard + 2)).toEqual([
      `    注: ${when} に DevOps Engineer メンバーが止めた（手入れかもしれない。TPM メンバーに聞いてから起こすのがよい）`,
    ]);
    expect(out.filter(l => l.includes('手入れ'))).toHaveLength(1);
  });

  test('注の付いた物がある時は、y で一緒に起こすことを終わりの文と [y/N] の問いに添える（review-1 の指摘 2）', async () => {
    const at = '2026-12-06T01:23:49.030Z';
    const check = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, lightboard: 'stopped' } });
    check.ctx.state.append('infra.jsonl', { at, env: 'lightboard', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'lightboard'], status: 0 });
    await setup(check.ctx, { check: true }, fakes());
    expect(check.w.printed.slice(2, 3)).toEqual(['「注: … が止めた」の付いた物も、y で一緒に起動する。先に TPM メンバーに聞いてから実行する']);
    const run = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, lightboard: 'stopped' } });
    run.ctx.state.append('infra.jsonl', { at, env: 'lightboard', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'lightboard'], status: 0 });
    const f = fakes('');
    await setup(run.ctx, { check: false }, f);
    expect(f.asked).toEqual(['上の「y で打つ」を順に打ちますか（「注: … が止めた」の付いた物も起こす） [y/N] ']);
  });

  test('止めた後の読むだけの手は注を消さない。path の付いた container も読み、役の無い記録・読めない時刻・崩れた行でも落ちない（review-1 の指摘 3・5・6）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'roster-nats': 'stopped', 'lightboard': 'stopped' } });
    ctx.state.append('infra.jsonl', { at: 'いつか', env: 'nats', command: ['/usr/local/bin/container', 'stop', 'roster-nats'], status: 0 });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T01:23:49.030Z', env: 'lightboard', role: 'devops-engineer', command: ['container', 'stop', 'lightboard'], status: 0 });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T01:24:00.000Z', env: 'lightboard', role: 'devops-engineer', command: ['container', 'logs', 'lightboard'], status: 0 });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T01:25:00.000Z', env: 'lightboard', role: 'constructor', status: 0 });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    const text = w.printed.join('\n');
    expect(text).toContain('    注: いつか に HUMAN か TPM メンバーが止めた（手入れかもしれない。TPM メンバーに聞いてから起こすのがよい）');
    expect(text).toMatch(/ {4}注: \d\d-\d\d \d\d:\d\d に DevOps Engineer メンバーが止めた/);
  });

  test('infra.jsonl に JSON でない行があっても、--check は落ちない', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, lightboard: 'stopped' } });
    mkdirSync(ctx.state.dir, { recursive: true });
    writeFileSync(join(ctx.state.dir, 'infra.jsonl'), '{"at":"2026-12-06T01:23:49.030Z","command":["container","stop"\n');
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
  });

  test('バージョンを上げる手順が出ている時は、終わりの文に「この 1 行では打たない」を添える（review-1 の指摘 1）', async () => {
    const { ctx, w } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'castlist.box': 'stopped' } });
    w.answers.set('container inspect lightboard', box('lightboard', 'running', 'ghcr.io/uraitakahito/lightboard:v0.9.0'));
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.slice(2, 3)).toEqual(['下の「バージョンを上げる手順」は、この命令では実行しない（手順の「実行する人」が実行する）']);
  });

  test('前の名の container だけが在れば「在る」と読み、新しい名で作らない（止まっていれば前の名で起こす）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'stopped', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'message-records.box': 'running', 'lightboard': 'running', 'local-issues.box': 'running' } });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual(['container start castlist']);
    const text = w.printed.join('\n');
    expect(text).toContain('前の名 castlist で動かしている');
    // castlist は HUMAN の物なので、infra.jsonl には残さない。
    expect(infraLines(ctx)).toEqual([]);
  });
});

describe('roster setup: 新しい環境', () => {
  test('box だけが無い: sudo の 1 行だけを、端末を渡して 1 度打つ', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, domains: ['waggle'] });
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.ttyCalls).toEqual([['sudo', 'container', 'system', 'dns', 'create', 'box']]);
    expect(DNS_CREATE).toEqual(['sudo', 'container', 'system', 'dns', 'create', 'box']);
    expect(changes(w)).toEqual([]);
    expect(w.calls.some(c => c.cmd === 'sudo')).toBe(false);
    expect(w.printed.join('\n')).toContain('管理者のパスワードを聞く');
  });

  test('全て無い: 順に作り（image はバージョンと digest で名指す）、NATS・artifact-shelf・message-records・lightboard の手を via: setup で infra.jsonl に残す', async () => {
    const { w, ctx } = setupWorld({ system: 'running', domains: [] });
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.ttyCalls).toEqual([[...DNS_CREATE]]);
    const img = (n: PinnedName): string => pinnedImage(ctx.root, n);
    expect(changes(w)).toEqual([
      'container volume create castlist-data-v1',
      `container run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 ${img('castlist')}`,
      'container volume create roster-nats-data',
      `container run -d --name roster-nats -p 127.0.0.1:4222:4222 -v roster-nats-data:/data -v ${join(ctx.root, 'nats')}:/etc/nats:ro ${img('nats')} -c /etc/nats/nats-server.conf`,
      'container volume create artifact-shelf-data-v1',
      `container run -d --name artifact-shelf.box -p 127.0.0.1:8801:8080 -p 127.0.0.1:8800:8080 -v artifact-shelf-data-v1:/data -m 200M -c 1 -e ARTIFACT_SHELF_CASTLIST_URL=http://castlist.box:8080 ${img('artifact-shelf')}`,
      'container volume create message-records-data-v1',
      `container run -d --name message-records.box -p 127.0.0.1:8806:8080 -v message-records-data-v1:/data -m 200M -c 1 -e MESSAGE_RECORDS_CASTLIST_URL=http://castlist.box:8080 ${img('message-records')}`,
      `container run -d --name lightboard -p 127.0.0.1:8803:8080 -m 200M -c 1 -e LIGHTBOARD_CASTLIST_URL=http://castlist.box:8080 -e LIGHTBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080 -e LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080 -e LIGHTBOARD_STOPWATCH_VIEW_LINK_URL=http://127.0.0.1:8820 -e LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821 -e LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822 -e LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823 -e LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824 -e LIGHTBOARD_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825 -e LIGHTBOARD_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826 -e LIGHTBOARD_EXCHANGES_SINCE=2026-11-20T12:00:00Z ${img('lightboard')}`,
      // ローカルの課題（local-27）。出してよい owner の一覧の初めの値（-e LOCAL_ISSUES_ALLOWED_OWNERS）は渡さない。
      'container volume create local-issues-data-v1',
      `container run -d --name local-issues.box -p 127.0.0.1:8811:8080 -v local-issues-data-v1:/data -m 200M -c 1 ${img('local-issues')}`,
    ]);
    for (const n of ['castlist', 'artifact-shelf', 'message-records', 'lightboard', 'local-issues', 'nats'] as const) expect(img(n)).toMatch(/:[0-9v.]+@sha256:[0-9a-f]{64}$/);
    expect(changes(w).join('\n')).not.toContain('LOCAL_ISSUES_ALLOWED_OWNERS');
    const records = infraLines(ctx);
    expect(records.map(l => l.env)).toEqual(['nats', 'nats', 'artifact-shelf', 'artifact-shelf', 'pagetray', 'pagetray', 'lightboard', 'local-issues', 'local-issues']);
    expect(records.every(l => l.via === 'setup' && l.status === 0 && l.role === undefined)).toBe(true);
    expect(r.lines.at(-2)).toBe('準備ができた。roster start で起動できる（組織があれば Director、無ければ TPM メンバー）');
    // 作った時は、一覧が空である事と、HUMAN の roster task allow-owners を言う。
    expect(r.lines.at(-1)).toMatch(/^local-issues を作った。出してよい owner の一覧は空.*roster task allow-owners <owner>/);
  });

  test('設定の castlist-frame を書いた時: 「打つ:」と打った後の行は、写して shell で打てるよう語ごとに引用する（HEXASCOPE-9 の review-10）', async () => {
    const links = { key: [{ url: 'http://127.0.0.1:8803/messages/tasks/{key}', label: { ja: 'メッセージ の記録' } }] };
    const config = { 'castlist': CASTLIST, 'castlist-frame': { links } };
    const quoted = `-e 'CASTLIST_FRAME_LINKS=${JSON.stringify(links)}'`;
    const checked = setupWorld({ system: 'running', domains: [] }, { config });
    await setup(checked.ctx, { check: false }, fakes('n'));
    const shown = checked.w.printed.find(l => l.includes('--name castlist.box'));
    expect(shown).toContain(quoted);
    // 打つ物は argv のまま（引用符は付かない）。出す行だけを引用する。
    const made = setupWorld({ system: 'running', domains: [] }, { config });
    await setup(made.ctx, { check: false }, fakes());
    expect(changes(made.w).find(c => c.includes('--name castlist.box'))).toContain(`-e CASTLIST_FRAME_LINKS=${JSON.stringify(links)}`);
    expect(made.w.printed.find(l => l.startsWith('$ ') && l.includes('--name castlist.box'))).toContain(quoted);
  });

  test('--check は作る物があれば 10 で、聞かず・打たない', async () => {
    const { w, ctx } = setupWorld({ system: 'running', domains: [] });
    const f = fakes();
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(10);
    expect(changes(w)).toEqual([]);
    expect(f.ttyCalls).toEqual([]);
    expect(f.asked).toEqual([]);
  });

  /** container system が止まっていて、container system start の後は after の環境になる。 */
  function systemStopped(after: Machine): { w: World, ctx: Context, f: Fakes } {
    const { w, ctx } = setupWorld({ ...after, system: 'stopped' });
    const f = fakes();
    f.tty = (cmd, args) => {
      f.ttyCalls.push([cmd, ...args]);
      if (args.join(' ') === 'system start') machine(w, after);
      return 0;
    };
    return { w, ctx, f };
  }

  test('container system が止まっていて、起こした後に作る物（sudo の手）があれば、もう 1 度聞く', async () => {
    const { ctx, w, f } = systemStopped({ ...PRESENT, domains: [] });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.ttyCalls).toEqual([['container', 'system', 'start'], [...DNS_CREATE]]);
    expect(f.asked).toEqual([
      '上の「y で打つ」を打ち、続けて 2〜9 の止まっている物も起こしますか（作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」が見つかった時だけ、もう 1 度聞く） [y/N] ',
      '上の「y で打つ」を順に打ちますか [y/N] ',
    ]);
    expect(w.printed).toContain('作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」のどれかが見つかったので、もう 1 度聞く');
  });

  test('container system が止まっていて、起こした後が起こすだけなら、聞き直さずに続けて起こす（y は 1 度。t-8xwt）', async () => {
    const { ctx, w, f } = systemStopped({ ...PRESENT, containers: { 'castlist.box': 'stopped', 'roster-nats': 'stopped', 'artifact-shelf.box': 'stopped', 'message-records.box': 'stopped', 'lightboard': 'stopped', 'local-issues.box': 'stopped' } });
    const r = await setup(ctx, { check: false }, f);
    expect(f.asked).toHaveLength(1);
    expect(w.printed).toContain('2〜9: container system が止まっている間は見られない。y なら、container system を起こしてから見て、止まっている物を続けて起こす（作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」が見つかった時だけ、もう 1 度聞く）');
    expect(w.printed).toContain('起動するだけなので、聞き直さずに続ける');
    expect(f.ttyCalls).toEqual([['container', 'system', 'start']]);
    expect(changes(w)).toEqual(['castlist.box', 'roster-nats', 'artifact-shelf.box', 'message-records.box', 'lightboard', 'local-issues.box'].map(n => `container start ${n}`));
    expect(r.status).toBe(0);
  });

  test('container system が止まっていて、起こした後に「止めた」の注の物があれば、もう 1 度聞く（N なら起こさない）', async () => {
    const { ctx, w, f } = systemStopped({ ...PRESENT, containers: { ...PRESENT.containers, lightboard: 'stopped' } });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T01:23:49.030Z', env: 'lightboard', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'lightboard'], status: 0 });
    let n = 0;
    f.ask = (q) => {
      f.asked.push(q);
      return Promise.resolve(n++ === 0 ? 'y' : '');
    };
    const r = await setup(ctx, { check: false }, f);
    expect(f.asked).toHaveLength(2);
    expect(f.asked[1]).toBe('上の「y で打つ」を順に打ちますか（「注: … が止めた」の付いた物も起こす） [y/N] ');
    expect(r).toEqual({ lines: ['何も実行していない'], status: 1 });
    expect(changes(w)).toEqual([]);
  });

  test('--check で container system が止まっていれば、先頭に 1 行を出し、2〜9 は上の 1 行が起こしてから見ると言う（材料の A。t-8xwt）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, system: 'stopped' });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r).toEqual({ lines: [], status: 10 });
    expect(w.printed).toEqual([
      `起動する物がある。この folder（${ctx.project}）で次の 1 行を写して実行する。一覧を見せて [y/N] を聞き、y で順に起動する（下の物を 1 つずつ実行しなくてよい）:`,
      `    ${join(ctx.root, 'cli', 'bin', 'roster')} setup`,
      '',
      '0. Apple Container: 在る（container CLI version 1.7.1 (build: release, commit: unspeci)）',
      '1. container system: 止まっている（起こす）',
      '    注: 初めての時は、kernel を入れるかを端末で聞かれることがある',
      '2〜9: container system が止まっている間は見られない。上の 1 行が、container system を起こしてから見て、止まっている物を続けて起こす（作る物・管理者のパスワードの要る物・「止めた」の注の物・「止まる」が見つかった時だけ、もう 1 度聞く）',
    ]);
  });

  test('途中で落ちたら、後の手を打たずに 1 で止まる（打ち直せば、済んだ手は在るので飛ばす）', async () => {
    const { w, ctx } = setupWorld({ system: 'running', domains: ['box'], volumes: ['castlist-data-v1'], fails: [] });
    w.answers.set('container volume create roster-nats-data', { status: 1, stdout: '', stderr: 'Error: 落ちた' });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(r.lines[0]).toBe('落ちた（終了コード 1）: container volume create roster-nats-data');
    expect(r.lines.at(-1)).toContain('済んだ手は在るので飛ばす');
    const made = changes(w);
    expect(made.at(-1)).toBe('container volume create roster-nats-data');
    expect(made.some(c => c.includes('artifact-shelf') || c.includes('message-records'))).toBe(false);
    expect(infraLines(ctx).map(l => [l.env, l.status])).toEqual([['nats', 1]]);
  });

  test('sudo を断った（パスワードを誤った・Ctrl-C）ら、段 2 で止まり、後を打たない', async () => {
    const { w, ctx } = setupWorld({ system: 'running', domains: [] });
    const f = fakes();
    f.tty = () => 1;
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines[0]).toBe('落ちた（終了コード 1）: sudo container system dns create box');
    expect(changes(w)).toEqual([]);
  });

  test('worktree から動かしていて NATS を作る時は、NATS の前で止まる（その前の手だけを打つ）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running' }, volumes: ['castlist-data-v1'] }, { worktree: true });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('worktree');
    expect(changes(w)).toEqual([]);
  });

  test('読めない出力（inspect が not found でない誤り）は「在る」と読まず、止まる', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    w.answers.set('container inspect roster-nats', { status: 1, stdout: '', stderr: 'Error: XPC connection error' });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('止まる: container inspect roster-nats: Error: XPC connection error');
    expect(changes(w)).toEqual([]);
  });

  test('Apple Container が入っていなければ、入れる案内を出して止まる', async () => {
    const { w, ctx } = setupWorld({ installed: false });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('Apple Container を入れてから');
  });

  test('確かめで lightboard の入口（/api/home）の必ず要る 1 つが up でなければ 1（名で引けていない）。行に up でない物を出す', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    // castlist と message-records には届くが、artifact-shelf に届かない。
    f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 200, body: home({ 'artifact-shelf': 'down' }) } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines).toContain('    通らない: lightboard の入口（castlist・artifact-shelf・message-records（前の名 pagetray）に、container の名でつながるか）（http://127.0.0.1:8803/api/home・状態 200・up でない: artifact-shelf（down）・見たい物: /api/home の castlist・artifact-shelf・message-records（前の名 pagetray）が全て up）');
    expect(r.lines.join('\n')).toContain('DNS の domain box');
  });
});

describe('roster setup: lightboard の入口の上流（t-5f7p の P3）', () => {
  test('必ず要る 1 つが down なら、任意の 2 つが up でも止める（数で数えない。review-1 の指摘 4）', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 200, body: home({ 'message-records': 'down' }) } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(1);
    expect(r.lines.join('\n')).toContain('・up でない: message-records（down）・');
  });

  test('任意の actions-stopwatch は unset・down でも通す', async () => {
    const { ctx } = setupWorld(PRESENT);
    for (const state of ['unset', 'down']) {
      const f = fakes();
      f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 200, body: home({ 'actions-stopwatch': state }) } : { status: 200, body: '{}' });
      expect((await setup(ctx, { check: true }, f)).status, state).toBe(0);
    }
  });

  test('設定の board に古い欄 four-keys-url が在れば、段 7 の行に注を 1 行出す。無ければ出さない（AI-114）', async () => {
    const note = '    注: 設定の board の four-keys-url は古い欄（lightboard 1.17.0 から渡さない。Four Keys の画面は four-keys-view に移した）。設定から消してよい';
    const old = setupWorld(PRESENT, { config: { castlist: CASTLIST, board: { 'four-keys-url': 'http://four-keys.box:8080' } } });
    expect((await setup(old.ctx, { check: true }, fakes())).status).toBe(0);
    const at = old.w.printed.findIndex(l => l.startsWith('7. lightboard'));
    expect(old.w.printed.slice(at, at + 2)).toEqual(['7. lightboard（画面）: 在る（動いている）', note]);
    const now = setupWorld(PRESENT, { config: { castlist: CASTLIST, board: { 'actions-stopwatch-url': 'http://actions-stopwatch.box:8809' } } });
    await setup(now.ctx, { check: true }, fakes());
    expect(now.w.printed.join('\n')).not.toContain('four-keys-url');
  });

  test('/api/home が 404（8803 番を callboard が持ったまま）なら、DNS でなく 8803 番の container を見るよう案内する', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 404, body: '' } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(1);
    const text = r.lines.join('\n');
    expect(text).toContain('（http://127.0.0.1:8803/api/home・状態 404・見たい物: ');
    expect(text).toContain('container list で 8803 番の container を見る');
    expect(text).not.toContain('DNS の domain box');
  });

  test('答えが /api/home の形でなければ止め、そう添える（callboard の分ける前の案内は出さない）', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 200, body: '<p>つながっています</p><p>つながっています</p>' } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(1);
    const text = r.lines.join('\n');
    expect(text).toContain('・答えが /api/home の形でない・');
    expect(text).not.toContain('CALLBOARD_ARTIFACT_SHELF_URL');
    expect(text).toContain('DNS の domain box');
  });
});

describe('roster setup: 前の名と、確かめの URL・[y/N] の読み（review-5）', () => {
  test('前の名の castlist の後ろで artifact-shelf を作る時は、作る前に止める（前の名は DNS で引けず、作ってもつながらない）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'running', 'roster-nats': 'running', 'lightboard': 'running' }, volumes: VOLUMES });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('今は前の名 castlist で動かしている（前の名は DNS で引けない）ので、作ってもつながらない');
    expect(changes(w)).toEqual([]);
  });

  test('前の名が在って確かめが通らない時は、案内で前の名を先に挙げる', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'message-records.box': 'running', 'lightboard': 'running', 'local-issues.box': 'running' } });
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/api/home') ? { status: 200, body: home({ castlist: 'down' }) } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines.join('\n')).toContain('前の名（castlist）で動かしている container がある');
  });

  test('確かめの URL は roster が使う URL（$ROSTER_PAGES_URL・$ROSTER_MESSAGES_URL・$ROSTER_CALLBOARD_URL）', async () => {
    const { ctx } = setupWorld(PRESENT, { env: { ROSTER_PAGES_URL: 'http://127.0.0.1:9801', ROSTER_MESSAGES_URL: 'http://127.0.0.1:9806', ROSTER_CALLBOARD_URL: 'http://127.0.0.1:9803' } });
    const seen: string[] = [];
    const f = fakes();
    f.get = (url) => {
      seen.push(url);
      return Promise.resolve(url.endsWith(':9803/api/home') ? { status: 200, body: home() } : { status: 200, body: '{}' });
    };
    expect((await setup(ctx, { check: true }, f)).status).toBe(0);
    expect(seen).toEqual(['http://127.0.0.1:8802/healthz', 'http://127.0.0.1:9801/healthz', 'http://127.0.0.1:9806/healthz', 'http://127.0.0.1:8811/healthz', 'http://127.0.0.1:9803/api/home']);
  });

  test('[y/N] で入力が終わった（Ctrl-D）時は N と読む（何も打たない）', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const answer = askFrom(input, output, '? ');
    input.end();
    expect(await answer).toBe('');
    const input2 = new PassThrough();
    const answer2 = askFrom(input2, new PassThrough(), '? ');
    input2.write('y\n');
    expect(await answer2).toBe('y');
  });
});

describe('roster setup: --check で止まった物があっても、動いている物を確かめる（t-53kq の案 A）', () => {
  test('止まっている物と、それに依る lightboard の入口は「確かめていない」と出し、動いている物は確かめる。終了コードは 10 のまま', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'message-records.box': 'stopped' } });
    const seen: string[] = [];
    const f = fakes();
    const get = f.get;
    f.get = (url) => {
      seen.push(url);
      return get(url);
    };
    const r = await setup(ctx, { check: true }, f);
    expect(r).toEqual({
      lines: [
        '10. 確かめ（動いている物だけ。止まっている・無い物は、roster setup が起こした後に確かめる）:',
        '    通った: castlist の /healthz（http://127.0.0.1:8802/healthz・状態 200）',
        '    通った: NATS の JetStream（nats://127.0.0.1:4222・答えた）',
        '    通った: artifact-shelf の /healthz（http://127.0.0.1:8801/healthz・状態 200）',
        '    確かめていない: message-records の /healthz（message-records が止まっている。roster setup が起こした後に確かめる）',
        '    通った: local-issues の /healthz（http://127.0.0.1:8811/healthz・状態 200）',
        '    確かめていない: lightboard の入口（message-records が止まっている。roster setup が起こした後に確かめる）',
        '動いている物の確かめは通った。止まっている・無い物は、roster setup が起こした後に確かめる',
      ],
      status: 10,
    });
    // 止まっている物には聞かない（聞くと「通らない」と出て、止まっている訳と混ざる）。
    expect(seen).toEqual(['http://127.0.0.1:8802/healthz', 'http://127.0.0.1:8801/healthz', 'http://127.0.0.1:8811/healthz']);
    expect(changes(w)).toEqual([]);
  });

  test('無い物は「無い」と添える', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'message-records.box': 'running' } });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(r.lines).toContain('    確かめていない: lightboard の入口（lightboard が無い。roster setup が起こした後に確かめる）');
  });

  test('動いている物の確かめが落ちたら「通らない」と案内を出す（終了コードは 10 のまま）', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, lightboard: 'stopped' } });
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8801/healthz') ? undefined : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(10);
    expect(r.lines).toContain('    通らない: artifact-shelf の /healthz（http://127.0.0.1:8801/healthz・つながらない・見たい物: 200）');
    expect(r.lines.at(-1)).toBe('動いている物の確かめが通らない（上の「通らない」）。何も実行していない');
    // 入口を確かめていないので、入口の答えについての案内（DNS・前の名）は出さない（review-1 の指摘 1）。
    expect(r.lines.join('\n')).not.toContain('DNS の domain box');
  });

  test('DNS の domain box が無ければ、container が全て動いていても入口は確かめない（作れば直る物を「通らない」と出さない）', async () => {
    const { ctx } = setupWorld({ ...PRESENT, domains: ['waggle'] });
    const f = fakes();
    const get = f.get;
    f.get = url => url.endsWith(':8803/api/home') ? Promise.reject(new Error('聞いてはいけない')) : get(url);
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(10);
    expect(r.lines[0]).toBe('10. 確かめ（動いている物だけ。止まっている・無い物は、roster setup が起こした後に確かめる）:');
    expect(r.lines).toContain('    確かめていない: lightboard の入口（DNS の domain box が無い。roster setup が起こした後に確かめる）');
    expect(r.lines.at(-1)).toBe('動いている物の確かめは通った。止まっている・無い物は、roster setup が起こした後に確かめる');
  });
});

describe('roster setup: NATS の確かめ（t-53kq）', () => {
  test('roster が使う URL（$ROSTER_NATS_URL）で JetStream に聞く。通れば「答えた」', async () => {
    const { ctx } = setupWorld(PRESENT, { env: { ROSTER_NATS_URL: 'nats://127.0.0.1:9422' } });
    const seen: string[] = [];
    const f = fakes();
    f.nats = (url) => {
      seen.push(url);
      return Promise.resolve(undefined);
    };
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(0);
    expect(seen).toEqual(['nats://127.0.0.1:9422']);
    expect(r.lines[2]).toBe('    通った: NATS の JetStream（nats://127.0.0.1:9422・答えた）');
  });

  test('URL の利用者名とパスワードは行に出さない（つなぐのは元の URL。review-1 の指摘 5）', async () => {
    const { ctx } = setupWorld(PRESENT, { env: { ROSTER_NATS_URL: 'nats://me:secret@127.0.0.1:9422' } });
    const seen: string[] = [];
    const f = fakes();
    f.nats = (url) => {
      seen.push(url);
      return Promise.resolve(undefined);
    };
    const r = await setup(ctx, { check: true }, f);
    expect(seen).toEqual(['nats://me:secret@127.0.0.1:9422']);
    expect(r.lines[2]).toBe('    通った: NATS の JetStream（nats://127.0.0.1:9422・答えた）');
    expect(r.lines.join('\n')).not.toContain('secret');
  });

  test('答えなければ聞き直し、それでも答えなければ「通らない」と、NATS の案内だけを出す（lightboard の DNS の案内は出さない）', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    let asked = 0;
    const f = fakes();
    f.nats = () => {
      asked++;
      return Promise.resolve('JetStream が答えない（timeout）');
    };
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(1);
    expect(asked).toBe(11);
    expect(w.slept()).toBe(10);
    expect(r.lines).toContain('    通らない: NATS の JetStream（nats://127.0.0.1:4222・JetStream が答えない（timeout）・見たい物: JetStream が答える）');
    expect(r.lines).toContain('    NATS の確かめが通らない時は、container logs roster-nats に Server is ready の行と JetStream の行があるかを見る（運用の「メッセージキュー（NATS）」）');
    expect(r.lines.join('\n')).not.toContain('DNS の domain box');
  });

  test('NATS が止まっていれば、--check は聞かずに「確かめていない」と出す', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'roster-nats': 'stopped' } });
    const f = fakes();
    f.nats = () => Promise.reject(new Error('聞いてはいけない'));
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(10);
    expect(r.lines).toContain('    確かめていない: NATS の JetStream（NATS が止まっている。roster setup が起こした後に確かめる）');
    expect(r.lines).toContain('    通った: lightboard の入口（castlist・artifact-shelf・message-records（前の名 pagetray）に、container の名でつながるか）（http://127.0.0.1:8803/api/home・状態 200）');
  });
});

describe('roster setup: 起こし方が運用の docs の 1 行と同じ', () => {
  const docs = readFileSync(join(repo, 'docs-site', 'src', 'content', 'docs', 'operations.md'), 'utf8');
  /** docs の `container run -d --name <名> …` の 1 行（\ で続けた行も合わせ、` の中ならそこまで）の語。 */
  const docRun = (name: string): string => {
    const joined = docs.replaceAll(/\\\n\s*/g, '');
    const m = new RegExp(`container run -d --name ${name.replace('.', '\\.')} [^\`\\n]*`).exec(joined);
    return (m?.[0] ?? '').trim().replaceAll(/\s+/g, ' ');
  };
  const { ctx } = setupWorld(PRESENT);
  const runs = serviceRuns(ctx, CASTLIST);

  test.each([
    ['castlist', 'castlist.box', ['127.0.0.1:8802:8080', '127.0.0.1:<port>:8080']],
    ['artifact-shelf', 'artifact-shelf.box', []],
    ['message-records', 'message-records.box', []],
    ['local-issues', 'local-issues.box', []],
    ['nats', 'roster-nats', [`${join(ctx.root, 'nats')}:/etc/nats:ro`, '<この repo の checkout>/nats:/etc/nats:ro']],
  ] as const)('%s', (key, name, swap) => {
    const doc = docRun(name);
    expect(doc, name).toContain(`--name ${name}`);
    const ours = runs[key].map((w) => {
      if (/@sha256:/.test(w)) return w.replace(/:[^:@/]+@sha256:[0-9a-f]+$/, ':<バージョン>');
      return swap.length === 2 && w === swap[0] ? swap[1] : w;
    });
    expect(ours.join(' ')).toBe(doc);
  });

  test('lightboard（設定の board に、この環境の値を書いた時。t-5f7p の P3。古い欄 four-keys-url は書いても渡さない。AI-114）', () => {
    const made = setupWorld(PRESENT, { config: { castlist: CASTLIST, director: 'engineering', board: { 'exchanges-since': '2026-11-28T08:21:46Z', 'four-keys-url': 'http://four-keys.box:8080', 'actions-stopwatch-url': 'http://actions-stopwatch.box:8809' } } });
    const ours = serviceRuns(made.ctx, CASTLIST).lightboard.map(w => w.replace(/:[^:@/]+@sha256:[0-9a-f]+$/, ':<バージョン>@sha256:<digest>'));
    const doc = docRun('lightboard');
    expect(doc).toContain('-p 127.0.0.1:8803:8080');
    expect(ours.join(' ')).toBe(doc);
  });
});

/** castlist 7.0.0 の直後の替え（heptascope v0.40.0。t-2kbj）。 */
const AFTER_7_0_0 = '     確認が通ったらすぐに: heptascope を v0.40.0 に、castlist と間を空けずに続けて替える（7.0.0 は frame の列の欄 agg を aggregate に替える。heptascope 0.40.0 が先なら、castlist が 7.0.0 になるまで castlist のデータソースは読めない。castlist が先なら、heptascope が 0.40.0 になるまで、0.39.x は比・最大の列を違う値で出す。上げた後、開いている heptascope の画面は読み込み直す。DevOps Engineer メンバーに頼む。https://uraitakahito.github.io/roster/operations/ の「使用量を見る画面（heptascope）」。roster setup は heptascope のバージョンを上げない）';

describe('roster setup: バージョンが違う物の上げる手順（t-q6sq）', () => {
  const PINS: Array<[string, PinnedName]> = [['castlist.box', 'castlist'], ['roster-nats', 'nats'], ['artifact-shelf.box', 'artifact-shelf'], ['message-records.box', 'message-records'], ['lightboard', 'lightboard']];
  /** 環境変数も持つ container（roster を動かす環境の Apple Container 1.7.1 の inspect の形。2026-12-06）。 */
  /** mounts に null を渡すと、configuration に mounts の欄を書かない（読めない inspect。local-62）。 */
  const running = (name: string, reference: string, env: string[], mounts: unknown = []): ExecResult => ok(JSON.stringify([{ configuration: { id: name, image: { reference }, initProcess: { environment: env }, ...(mounts === null ? {} : { mounts }) }, id: name, status: { state: 'running' } }]));
  /** image inspect の形（variants の config に Env と Labels）。 */
  const image = (version: string | undefined, env: string[]): ExecResult => ok(JSON.stringify([{ id: 'x', variants: [{ config: { config: { Env: env, Labels: version === undefined ? {} : { 'org.opencontainers.image.version': version } } } }] }]));
  const PATH = 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  const CASTLIST_REF = 'ghcr.io/uraitakahito/castlist@sha256:4891fe4835ff0573cec8c3767f8c539d45fa0bc7608230eb01f2c9c51490055e';
  const LIGHTBOARD_ENV = ['LIGHTBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080', 'LIGHTBOARD_LISTEN=0.0.0.0:8080', 'LIGHTBOARD_CASTLIST_URL=http://castlist.box:8080', 'LIGHTBOARD_PAGETRAY_URL=http://pagetray.box:8080', PATH, 'LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z', 'LIGHTBOARD_FOUR_KEYS_URL=http://four-keys.box:8080'];

  /** 全てバージョンの file と同じバージョンで動いている環境。 */
  function pinnedWorld(): { w: World, ctx: Context } {
    const made = setupWorld(PRESENT);
    for (const [name, pin] of PINS) made.w.answers.set(`container inspect ${name}`, box(name, 'running', pinnedImage(made.ctx.root, pin)));
    return made;
  }

  /** HUMAN の画面の 2 件（castlist は digest だけの 2.3.1・lightboard は v0.9.0 で、前に渡していた four-keys の -e が在る。写さない。AI-114）。 */
  function screenWorld(): { w: World, ctx: Context } {
    const made = pinnedWorld();
    made.w.answers.set('container inspect castlist.box', running('castlist.box', CASTLIST_REF, ['CASTLIST_DB=/data/castlist.db', PATH, 'CASTLIST_LISTEN=0.0.0.0:8080']));
    made.w.answers.set(`container image inspect ${CASTLIST_REF}`, image('2.3.1', [PATH, 'CASTLIST_DB=/data/castlist.db', 'CASTLIST_LISTEN=0.0.0.0:8080']));
    made.w.answers.set('container inspect lightboard', running('lightboard', 'ghcr.io/uraitakahito/lightboard:v0.9.0', LIGHTBOARD_ENV));
    made.w.answers.set('container image inspect ghcr.io/uraitakahito/lightboard:v0.9.0', image('0.9.0', [PATH, 'LIGHTBOARD_LISTEN=0.0.0.0:8080']));
    return made;
  }

  /** 出力の image の参照を名に替える（バージョンを上げても試験の字を替えずに済む所だけ）。 */
  const masked = (ctx: Context, lines: string[]): string[] => lines.map(l => PINS.reduce((acc, [, pin]) => acc.replaceAll(pinnedImage(ctx.root, pin), `<${pin} の image>`), l));

  test('画面の 2 件: 注に手順の番号を付け、lightboard を先・castlist を後に、打つ命令を上から順に出す（何も打たない）', async () => {
    const { w, ctx } = screenWorld();
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    const out = masked(ctx, w.printed);
    expect(out).toContain('    注: バージョンが違う（今は v2.3.1、roster が求めるのは v7.4.0）。下の「バージョンを上げる手順」の 2 を見る');
    expect(out).toContain('    注: バージョンが違う（今は v0.9.0、roster が求めるのは v1.45.0）。下の「バージョンを上げる手順」の 1 を見る');
    const from = out.indexOf('バージョンを上げる手順:');
    expect(out.slice(from)).toEqual([
      'バージョンを上げる手順:',
      '  roster setup はバージョンを上げない。下の手順を 1 から順に実行する。',
      '  実行する前に、それぞれの手順のページと CHANGELOG を読む。',
      '  image に latest の tag は無い（バージョンの tag だけ）。下に書いたバージョンと digest で取る。',
      '  1. lightboard  v0.9.0 → v1.45.0',
      '     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run lightboard -- を付けて打つ。TPM メンバーに頼む）',
      '     手順: https://uraitakahito.github.io/roster/operations/ の「画面のサーバー（lightboard）」の「バージョンを上げる」',
      '     取る（digest で名指すので、合わなければ落ちる）:',
      '       container image pull <lightboard の image>',
      '     data は無いので、写しは要らない',
      '     作り直す（-e と -v は今の container から写した）:',
      '       container stop lightboard',
      '       container rm lightboard',
      '       container run -d --name lightboard -p 127.0.0.1:8803:8080 -m 200M -c 1 -e LIGHTBOARD_CASTLIST_URL=http://castlist.box:8080 -e LIGHTBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080 -e LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080 -e LIGHTBOARD_STOPWATCH_VIEW_LINK_URL=http://127.0.0.1:8820 -e LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821 -e LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822 -e LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823 -e LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824 -e LIGHTBOARD_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825 -e LIGHTBOARD_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826 -e LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z <lightboard の image>',
      '     確かめる:',
      '       roster setup --check',
      '     確認が通らない時の戻し方: 前のバージョン（ghcr.io/uraitakahito/lightboard:v0.9.0）の image を使い、同じ 1 行の命令で起動し直す',
      '  2. castlist  v2.3.1 → v7.4.0',
      '     実行する人: DevOps Engineer メンバー（roster castlist upgrade。TPM メンバーに頼む）',
      '     手順: https://uraitakahito.github.io/roster/operations/ の「セッションの台帳（castlist）」の「castlist のバージョンを上げる」',
      '     先に済ませること: callboard を v4.1.0 以上・hexascope を v0.20.0 以上にしてから（3.0.0 は使用量の前の名を外す）',
      '       hexascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る',
      '     先に済ませること: callboard を v5.1.0 以上・artifact-shelf を v1.1.0 以上・message-records（前の名 pagetray）を v3.1.0 以上・hexascope を v0.30.0 以上にしてから（5.0.0 は 4.1.0 で非推奨にした前の名の操作と欄を消す）',
      '     先に済ませること: heptascope を v0.35.0 以上にしてから（6.0.0 は frame の受け渡しの名を heptascope/1 に替える。0.34.x までの hexascope はその frame を断り、データが出ない）',
      '       heptascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る',
      '     打つ（写し・写しでの試し・作り直し・名を待つ・確かめは命令がする。先に --dry-run で下見し、20（移行がある）なら、出た 1 行の手続き（環境 castlist-migrate）の後に --migrate を付けて打つ）:',
      '       roster castlist upgrade',
      '       注意（元に戻せない）: 3.0.0 は起きる時に移行 0004 を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 3.1.0 は起きる時に移行 0005（仕事の出来事の表 work を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 3.2.0 は起きる時に移行 0006（リクエストの間隔と cache の表 cache_gaps）と 0007（道具の呼びの表 tool_events）を当てる（どちらも表を足すだけ）。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 4.0.0 は起きる時に移行 0008（表 cache_gaps の名を request_intervals に替える）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 5.0.0 は起きる時に移行 0009（表と列の名をセッションの名に替える）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.1.0 は起きる時に移行 0010（セッションに列 cli、使用量に列 effort_id を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.2.0 は起きる時に移行 0011（待ちの表 waits を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.4.0 は起きる時に移行 0012（使用量に長い入力の割増の列 3 つを足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.5.0 は起きる時に移行 0013（待ちの表 waits を作り直して、種類の CHECK に新しい種類を足す。前の行はそのまま写す）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 7.3.0 は起きる時に移行 0014（セッションに外へ書く名の列 external_key を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '     確認が通ったらすぐに: hexascope を v0.29.0 と新しい設定（HEXASCOPE_SOURCES・HEXASCOPE_SOURCE_HOSTS の名を request-intervals に替え、HEXASCOPE_SOURCE_ALIASES=castlist-cache=request-intervals を足す）に、castlist の直後に替える（DevOps Engineer メンバーに頼む。https://uraitakahito.github.io/roster/operations/ の「使用量を見る画面（hexascope）」。roster setup は hexascope のバージョンを上げない）',
      '     確認が通ったらすぐに: hexascope を v0.30.0 に、castlist の直後に替える（4.1.0 は道具の呼びとリクエストの間隔の frame の列を session に替えたので、それまで hexascope はこの 2 つの表を使用量と結べない。DevOps Engineer メンバーに頼む。https://uraitakahito.github.io/roster/operations/ の「使用量を見る画面（hexascope）」。roster setup は hexascope のバージョンを上げない）',
      AFTER_7_0_0,
    ]);
  });

  test('出す頁は公開の docs だけ（repo の中の path・127.0.0.1 の頁を出さない。ほかの環境でも開ける）', async () => {
    const { w, ctx } = screenWorld();
    await setup(ctx, { check: true }, fakes());
    const pages = w.printed.filter(l => l.includes('手順: '));
    expect(pages).toHaveLength(2);
    for (const l of pages) expect(l).toMatch(/手順: https:\/\/uraitakahito\.github\.io\//);
    expect(w.printed.join('\n')).not.toMatch(/docs-site|\.md\b|運用の手順/);
  });

  test('--check の無い setup も、上げる手を打たない（作る物が無ければ [y/N] も聞かない）', async () => {
    const { w, ctx } = screenWorld();
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(f.asked).toEqual([]);
    expect(w.printed).toContain('  2. castlist  v2.3.1 → v7.4.0');
  });

  test('バージョンが合っていれば、手順を出さない', async () => {
    const { w, ctx } = pinnedWorld();
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.join('\n')).not.toMatch(/バージョンが違う|バージョンを上げる手順/);
  });

  test('今のバージョンが読めない（label も tag も無い）castlist は、越えるバージョンを越えると読み、命令の 1 行を出す（-e は命令が見る。t-gbh2）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', running('castlist.box', CASTLIST_REF, []));
    w.answers.set(`container image inspect ${CASTLIST_REF}`, image(undefined, []));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed;
    expect(out).toContain(`    注: バージョンが違う（今は ${CASTLIST_REF}、roster が求めるのは v7.4.0）。下の「バージョンを上げる手順」の 1 を見る`);
    expect(out).toContain('     今のバージョンが読めない（image の label が無い）。途中のバージョンの CHANGELOG も見る');
    expect(out).toContain('       roster castlist upgrade');
    expect(out.some(l => l.startsWith('     作り直す'))).toBe(false);
    expect(out.some(l => l.startsWith('       注意（元に戻せない）: 3.0.0 は'))).toBe(true);
  });

  test.each([
    ['止まっている', { state: 'stopped' }, '止まっている'],
    ['image の既定でない -e がある', { env: ['CASTLIST_LOG=debug'] }, 'image の既定でない環境変数（CASTLIST_LOG）がある'],
    ['image の既定の環境変数が読めない', { imageUnread: true }, 'image の既定の環境変数が読めない'],
  ] as const)('命令が断る castlist（%s）は、命令の 1 行でなく HUMAN の手の手順を出す（review-5 の指摘 2）', async (_, scene, why) => {
    const { w, ctx } = pinnedWorld();
    const env: string[] = 'env' in scene ? [...scene.env] : [];
    w.answers.set('container inspect castlist.box', 'state' in scene ? box('castlist.box', 'stopped', CASTLIST_REF) : running('castlist.box', CASTLIST_REF, env));
    w.answers.set(`container image inspect ${CASTLIST_REF}`, 'imageUnread' in scene ? { status: 1, stdout: '', stderr: 'Error: image not found' } : image('4.1.0', []));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed;
    expect(out).toContain(`     実行する人: HUMAN（自分の端末で打つ。メンバーは打てない）。${why}ので、roster castlist upgrade は断る`);
    expect(out).not.toContain('       roster castlist upgrade');
    expect(out.some(l => l.startsWith('     作り直す'))).toBe(true);
  });

  test('知らせるバージョンを越えずにバージョンを上げる時は、読む側の先の上げ・戻せない移行・直後の替えを言わない', async () => {
    const { w, ctx } = pinnedWorld();
    // 今も 7.4.0（label）だが digest が違う castlist（知らせるバージョンを越えない）。
    const ref = 'ghcr.io/uraitakahito/castlist@sha256:0000000000000000000000000000000000000000000000000000000000000000';
    w.answers.set('container inspect castlist.box', running('castlist.box', ref, []));
    w.answers.set(`container image inspect ${ref}`, image('7.4.0', []));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed.join('\n');
    expect(out).toContain(`    注: バージョンが違う（今は v7.4.0（digest が違う: ${ref}）、roster が求めるのは v7.4.0）。下の「バージョンを上げる手順」の 1 を見る`);
    expect(out).toContain(`  1. castlist  v7.4.0（digest が違う: ${ref}） → v7.4.0`);
    expect(out).not.toMatch(/先に:|戻せない:|直後に:/);
  });

  test('前の名 pagetray.box（4.x）は「在る」と読み、バージョンを上げる手順は運用の頁の入れ替えだけを指す（作り直しの 1 行を出さない。AI-110）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect message-records.box', noContainer('message-records.box'));
    w.answers.set('container inspect pagetray.box', box('pagetray.box', 'running', 'ghcr.io/uraitakahito/pagetray:v4.2.0'));
    const r = await setup(ctx, { check: true }, fakes());
    expect(changes(w)).toEqual([]);
    expect(r.status).toBe(0);
    const out = w.printed;
    expect(out).toContain('6. message-records（メッセージの記録）: 在る（動いている）');
    expect(out).toContain('    注: 前の名 pagetray.box で動かしている。次にバージョンを上げる時に、名を message-records.box にして起こし直す');
    const from = out.indexOf('  1. message-records  v4.2.0 → v5.1.3');
    expect(out.slice(from, from + 4)).toEqual([
      '  1. message-records  v4.2.0 → v5.1.3',
      '     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run pagetray -- を付けて打つ。TPM メンバーに頼む）',
      '     手順: https://uraitakahito.github.io/roster/operations/ の「メッセージの記録（message-records）」の「pagetray.box から入れ替える」',
      '     前の名 pagetray.box（volume pagetray-data-v2）から、DB を新しい volume message-records-data-v1 に写して入れ替える（5.0.0 は前の名の環境変数があると起きず、DB の file の名も替わる）。作り直しの 1 行では上げない。前の container と volume は消さない（戻す道）',
    ]);
    expect(out.join('\n')).not.toMatch(/container (stop|rm) pagetray\.box|container run -d --name message-records\.box/);
    // roster が起きている（setup が止まらない）時は、HUMAN の短い行を出さない（local-27）。前の名でも、越える戻せない移行は言う。
    expect(out.join('\n')).not.toContain('IMG=');
    expect(out).toContain('     注意（元に戻せない）: 5.1.0 は起きる時に移行 0007（列 pm_input_at の名を ceo_input_at に替えるだけ。値は動かさない）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）');
    expect(out).toContain('  image に latest の tag は無い（バージョンの tag だけ）。下に書いたバージョンと digest で取る。');
  });

  describe('roster が起きる前の入れ替え（前の名のせいで lightboard を作れない。local-27）', () => {
    /** 初めて起こす機械の形: message-records は前の名 pagetray.box（4.2.0）で動き、lightboard はまだ無い。 */
    function beforeRosterWorld(): { w: World, ctx: Context } {
      const made = pinnedWorld();
      made.w.answers.set('container inspect message-records.box', noContainer('message-records.box'));
      made.w.answers.set('container inspect pagetray.box', box('pagetray.box', 'running', 'ghcr.io/uraitakahito/pagetray:v4.2.0'));
      made.w.answers.set('container inspect lightboard', noContainer('lightboard'));
      return made;
    }
    /** 手順の message-records の塊（実行する人から次の番号の前まで）。 */
    const block = (out: string[]): string[] => {
      const from = out.findIndex(l => /^ {2}\d+\. message-records {2}v4\.2\.0 → v5\.1\.3$/.test(l));
      const rest = out.slice(from + 1);
      const end = rest.findIndex(l => /^ {2}\d+\. /.test(l));
      return rest.slice(0, end < 0 ? undefined : end);
    };
    /** 打つ行（7 字下げ）の字。 */
    const commands = (lines: string[]): string[] => lines.filter(l => l.startsWith('       ')).map(l => l.slice(7));

    test('実行する人は HUMAN の素の手で、行の頭に roster infra run を付けない。止まりの字も HUMAN を指す', async () => {
      const { w, ctx } = beforeRosterWorld();
      const r = await setup(ctx, { check: true }, fakes());
      expect(r.status).toBe(1);
      const out = block(w.printed);
      expect(out[0]).toBe('     実行する人: HUMAN（Claude Code の外の terminal で、下の行をそのまま打つ。行の頭に roster infra run は付けない。roster がまだ起きないので、メンバーには頼めない。素の手は記録（infra.jsonl）に残らないので、date -u の時刻を控えて、roster が起きた後に TPM メンバーに伝える）');
      expect(commands(out).join('\n')).not.toContain('roster infra run');
      expect(w.printed.join('\n')).toContain('先に下の「バージョンを上げる手順」で pagetray.box を message-records.box の名で起動し直してから（roster がまだ起きないので、実行するのは HUMAN。Claude Code の外の terminal で）');
      expect(out).toContain('     注意（元に戻せない）: 5.1.0 は起きる時に移行 0007（列 pm_input_at の名を ceo_input_at に替えるだけ。値は動かさない）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）');
      // 止める前と起こした後に時刻を控える（confirm-1 の項目 3）。
      expect(commands(out).filter(l => l === 'date -u +%Y-%m-%dT%H:%M:%SZ')).toHaveLength(2);
    });

    test('打つ行は全て 72 字より短く、つなぐとバージョンの file の参照・頁の写す script・setup の作る 1 行と同じ', async () => {
      const { w, ctx } = beforeRosterWorld();
      await setup(ctx, { check: true }, fakes());
      const lines = commands(block(w.printed));
      // 出力の行そのまま（字下げ込み）で数える。setup の出力を写してメールで送ると、字下げも折り返しの幅に入る（review-3 の提案 2）。
      for (const l of block(w.printed).filter(l => l.startsWith('       '))) expect(l.length, l).toBeLessThan(72);
      // 値の行を shell のように読んで、つないだ字を見る（$名・${名} を、前に入れた値に替える）。
      const vars = new Map<string, string>();
      const expand = (s: string): string => s.replaceAll(/\$\{?([A-Z][A-Z0-9]*)\}?/g, (_, k: string) => vars.get(k) ?? `$${k}`);
      for (const l of lines) {
        const m = /^([A-Z][A-Z0-9]*)=(.*)$/.exec(l);
        if (m === null) continue;
        const [, key = '', value = ''] = m;
        // 'C=$C'…'' の形は、引用符の中を足す（中の $s は sh -c が読む字なので替えない）。
        const quoted = /^(\$C)?'(.*)'$/.exec(value);
        vars.set(key, quoted === null ? expand(value) : `${quoted[1] === undefined ? '' : vars.get(key) ?? ''}${quoted[2] ?? ''}`);
      }
      expect(vars.get('IMG')).toBe(pinnedImage(ctx.root, 'message-records'));
      expect(vars.get('C')).toBe('for s in "" -wal -shm; do [ ! -e "/old/pages.db$s" ] || cp "/old/pages.db$s" "/new/message-records.db$s"; done; ls -l /new');
      const run = lines.find(l => l.startsWith('container run -d '));
      expect(expand(run ?? '').replaceAll('"', '')).toBe(serviceRuns(ctx, CASTLIST)['message-records'].join(' '));
      expect(lines).toContain('container run --rm -v "$O" -v "$W" "$R" sh -c "$C"');
      expect(vars.get('O')).toBe('pagetray-data-v2:/old:ro');
      expect(vars.get('W')).toBe('message-records-data-v1:/new');
    });

    test('入れ替えのほかの手で打つ物（バージョンの違う NATS）は、実行する人を DevOps のままにし、roster が起きた後に頼むと添える', async () => {
      const { w, ctx } = beforeRosterWorld();
      w.answers.set('container inspect roster-nats', box('roster-nats', 'running', 'nats:2.10.0'));
      await setup(ctx, { check: true }, fakes());
      const out = w.printed;
      const from = out.findIndex(l => /^ {2}\d+\. nats /.test(l));
      expect(from).toBeGreaterThan(-1);
      expect(out[from + 1]).toBe('     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run nats -- を付けて打つ。TPM メンバーに頼む）。roster がまだ起きないので、roster が起きた後に頼む');
      expect(block(out)[0]).toMatch(/^ {5}実行する人: HUMAN/);
    });

    test('ほかの止まり（lightboard が読めない）では、実行する人を替えず、短い行も出さない', async () => {
      const { w, ctx } = beforeRosterWorld();
      w.answers.set('container inspect lightboard', { status: 1, stdout: '', stderr: 'Error: XPC timeout' });
      await setup(ctx, { check: true }, fakes());
      const out = block(w.printed);
      expect(out[0]).toBe('     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run pagetray -- を付けて打つ。TPM メンバーに頼む）');
      expect(out.join('\n')).not.toContain('IMG=');
    });
  });

  test('message-records の 5.1.0 を越えてバージョンを上げる時は、戻せない移行（0007）を言う（t-pdu8）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect message-records.box', box('message-records.box', 'running', 'ghcr.io/uraitakahito/message-records:v5.0.0'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed.join('\n');
    expect(out).toContain('  1. message-records  v5.0.0 → v5.1.3');
    expect(out).toContain('       注意（元に戻せない）: 5.1.0 は起きる時に移行 0007（列 pm_input_at の名を ceo_input_at に替えるだけ。値は動かさない）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）');
    expect(out).not.toMatch(/先に:|直後に:/);
  });

  test('前の名の鍵（LIGHTBOARD_PAGETRAY_URL。AI-110）と読まなくなった鍵（LIGHTBOARD_FOUR_KEYS_URL。AI-114）は、lightboard を作り直す 1 行に写さない', () => {
    const { ctx } = pinnedWorld();
    const run = serviceRuns(ctx, CASTLIST).lightboard;
    const image = pinnedImage(ctx.root, 'lightboard');
    const { argv } = carryRun(run, image, { name: 'lightboard', reference: 'ghcr.io/uraitakahito/lightboard:v1.8.0', env: [...LIGHTBOARD_ENV, 'RUST_LOG=debug'], imageEnv: [PATH, 'LIGHTBOARD_LISTEN=0.0.0.0:8080'] }, [], ['LIGHTBOARD_PAGETRAY_URL', 'LIGHTBOARD_FOUR_KEYS_URL']);
    expect(argv).toContain('LIGHTBOARD_MESSAGE_RECORDS_URL=http://message-records.box:8080');
    expect(argv.join(' ')).not.toContain('PAGETRAY');
    expect(argv.join(' ')).not.toContain('LIGHTBOARD_FOUR_KEYS_URL');
    expect(argv).toContain('LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL=http://127.0.0.1:8821');
    expect(argv).toContain('LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL=http://127.0.0.1:8822');
    expect(argv).toContain('LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL=http://127.0.0.1:8823');
    expect(argv).toContain('LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL=http://127.0.0.1:8824');
    expect(argv).toContain('LIGHTBOARD_RESOURCE_SCHEDULER_VIEW_LINK_URL=http://127.0.0.1:8825');
    expect(argv).toContain('LIGHTBOARD_GLOSSARY_VIEW_LINK_URL=http://127.0.0.1:8826');
    // retired のほかに足した -e は、今までどおり写す。
    expect(argv).toContain('RUST_LOG=debug');
  });

  describe('今の container の mount を写す（local-62）', () => {
    /** Apple Container の inspect の bind の mount（読むだけ）。 */
    const EXTRA = { destination: '/etc/lightboard-extra', options: ['ro'], source: '/Users/me/assets/extra', type: { virtiofs: {} } };
    /** 1.35.0 までの床の置物のモデル（手で足した mount。1.36.0 で床の置物を外した）。 */
    const MODEL = { destination: '/etc/lightboard-model', options: ['ro'], source: '/Users/me/ai-assets/lightboard/suzanne', type: { virtiofs: {} } };
    const lightboardWith = (mounts: unknown): { w: World, ctx: Context } => {
      const made = screenWorld();
      made.w.answers.set('container inspect lightboard', running('lightboard', 'ghcr.io/uraitakahito/lightboard:v0.9.0', LIGHTBOARD_ENV, mounts));
      return made;
    };
    const runLine = (out: string[]): string => out.find(l => l.startsWith('       container run -d --name lightboard ')) ?? '';

    test('手で足した読むだけの mount（:ro）が、バージョンを上げる 1 行に -v で写る', async () => {
      const { w, ctx } = lightboardWith([EXTRA]);
      await setup(ctx, { check: true }, fakes());
      const out = masked(ctx, w.printed);
      expect(out).toContain('     作り直す（-e と -v は今の container から写した）:');
      expect(runLine(out)).toContain(' -e LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z -v /Users/me/assets/extra:/etc/lightboard-extra:ro <lightboard の image>');
    });

    test('1.35.0 までの床の置物のモデルの mount（/etc/lightboard-model）は、バージョンを上げる 1 行に写さない（1.36.0 から読まない）', async () => {
      const { w, ctx } = lightboardWith([MODEL, EXTRA]);
      await setup(ctx, { check: true }, fakes());
      const line = runLine(masked(ctx, w.printed));
      expect(line).toContain(' -v /Users/me/assets/extra:/etc/lightboard-extra:ro <lightboard の image>');
      expect(line).not.toContain('/etc/lightboard-model');
    });

    test('設定の sign-model-file の file の名を替えた後も、バージョンを上げる 1 行は設定の名を渡す（段 7 の given。review-5 の提案 3）', async () => {
      const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-setup-sign-')));
      writeFileSync(join(dir, 'new.glb'), 'glTF');
      const made = setupWorld(PRESENT, { config: { castlist: CASTLIST, board: { 'sign-model-file': join(dir, 'new.glb') } } });
      for (const [name, pin] of PINS) made.w.answers.set(`container inspect ${name}`, box(name, 'running', pinnedImage(made.ctx.root, pin)));
      const before = [...LIGHTBOARD_ENV, 'LIGHTBOARD_SIGN_MODEL_FILE=/etc/lightboard-sign/old.glb'];
      const mount = { destination: '/etc/lightboard-sign', options: ['ro'], source: '/Users/me/old-models', type: { virtiofs: {} } };
      made.w.answers.set('container inspect lightboard', running('lightboard', 'ghcr.io/uraitakahito/lightboard:v0.9.0', before, [mount]));
      made.w.answers.set('container image inspect ghcr.io/uraitakahito/lightboard:v0.9.0', image('0.9.0', [PATH, 'LIGHTBOARD_LISTEN=0.0.0.0:8080']));
      await setup(made.ctx, { check: true }, fakes());
      const line = runLine(masked(made.ctx, made.w.printed));
      expect(line).toContain(`-v ${dir}:/etc/lightboard-sign:ro -e LIGHTBOARD_SIGN_MODEL_FILE=/etc/lightboard-sign/new.glb`);
      expect(line).not.toContain('old.glb');
      expect(line).not.toContain('/Users/me/old-models');
    });

    test('mount が無い時は、1 行に -v を足さず、一言も足さない', async () => {
      const { w, ctx } = lightboardWith([]);
      await setup(ctx, { check: true }, fakes());
      const out = masked(ctx, w.printed);
      expect(out).toContain('     作り直す（-e と -v は今の container から写した）:');
      expect(runLine(out)).not.toContain('-v');
    });

    test('inspect に mount の欄が無い時は、mount が無いと読まず、手で足す一言を出す', async () => {
      const { w, ctx } = lightboardWith(null);
      await setup(ctx, { check: true }, fakes());
      const out = masked(ctx, w.printed);
      expect(out).toContain('     作り直す（-e と -v は今の container から写した。今の container に写せない mount が在る（か mount が読めない）。足した -v があれば container inspect の configuration.mounts を見て手で足す）:');
      expect(runLine(out)).not.toContain('-v');
    });

    test('castlist に作る 1 行に無い mount があれば、命令が断るので手の手順を出し、1 行に -v を写す（台帳 #3086）', async () => {
      const { w, ctx } = screenWorld();
      const extra = { destination: '/etc/castlist-extra', options: ['ro'], source: '/Users/me/extra', type: { virtiofs: {} } };
      w.answers.set('container inspect castlist.box', running('castlist.box', CASTLIST_REF, ['CASTLIST_DB=/data/castlist.db', PATH, 'CASTLIST_LISTEN=0.0.0.0:8080'], [extra]));
      await setup(ctx, { check: true }, fakes());
      const out = masked(ctx, w.printed);
      expect(out).toContain('     実行する人: HUMAN（自分の端末で打つ。メンバーは打てない）。作る 1 行に無い mount（/etc/castlist-extra）があるので、roster castlist upgrade は断る');
      expect(out.find(l => l.startsWith('       container run -d --name castlist.box '))).toContain(' -v /Users/me/extra:/etc/castlist-extra:ro ');
    });

    const NATS_RUN = ['container', 'run', '-d', '--name', 'roster-nats', '-v', 'roster-nats-data:/data', '-v', '/roster/nats:/etc/nats:ro', 'img', '-c', '/etc/nats/nats-server.conf'];
    /** imageEnv に null を渡すと、image の既定の env が読めない形にする。 */
    const nats = (mounts: Running['mounts'], imageEnv: string[] | null = [PATH]): Running => ({ name: 'roster-nats', reference: 'old', env: [PATH], ...(imageEnv === null ? {} : { imageEnv }), ...(mounts === undefined ? {} : { mounts }) });

    test('作る 1 行と同じ行き先の mount は、作る 1 行の物を使い、2 つにしない（ほかの行き先の物は足す）', () => {
      const r = nats([{ destination: '/data', value: 'old-nats-data:/data' }, { destination: '/etc/nats', value: '/old/nats:/etc/nats:ro' }, { destination: '/keys', value: '/Users/me/keys:/keys:ro' }]);
      const { argv, unmounted } = carryRun(NATS_RUN, 'img', r);
      expect(argv).toEqual(['container', 'run', '-d', '--name', 'roster-nats', '-v', 'roster-nats-data:/data', '-v', '/roster/nats:/etc/nats:ro', '-v', '/Users/me/keys:/keys:ro', 'img', '-c', '/etc/nats/nats-server.conf']);
      expect(unmounted).toBe(false);
    });

    test('写せない mount は足さない。作る 1 行と同じ行き先なら一言も出さず、違う行き先か行き先が読めなければ一言を出す', () => {
      expect(carryRun(NATS_RUN, 'img', nats([{ destination: '/data' }]))).toEqual({ argv: NATS_RUN, unread: false, unmounted: false });
      expect(carryRun(NATS_RUN, 'img', nats([{ destination: '/cache' }]))).toEqual({ argv: NATS_RUN, unread: false, unmounted: true });
      expect(carryRun(NATS_RUN, 'img', nats([{}]))).toEqual({ argv: NATS_RUN, unread: false, unmounted: true });
      expect(carryRun(NATS_RUN, 'img', nats(undefined))).toEqual({ argv: NATS_RUN, unread: false, unmounted: true });
    });

    test('image の既定の env が読めなくても、mount は写す（env と mount は別の欄）', () => {
      const { argv, unread, unmounted } = carryRun(NATS_RUN, 'img', nats([{ destination: '/keys', value: '/Users/me/keys:/keys:ro' }], null));
      expect(argv).toContain('/Users/me/keys:/keys:ro');
      expect([unread, unmounted]).toEqual([true, false]);
    });

    test('写せない形の mount は inspect の読みで値を持たない（段 9 と同じ見方。declared-run.ts の mountFlag）', () => {
      expect(mountFlag(MODEL)).toEqual({ kind: 'ok', destination: '/etc/lightboard-model', value: '/Users/me/ai-assets/lightboard/suzanne:/etc/lightboard-model:ro' });
      expect(mountFlag({ destination: '/k', options: ['rw', 'noexec'], source: '/x', type: { virtiofs: {} } })).toEqual({ kind: 'refused', why: '写せない mount', destination: '/k' });
      expect(mountFlag({ options: [], source: '/x', type: { virtiofs: {} } })).toEqual({ kind: 'refused', why: '写せない mount' });
    });
  });

  test('DNS の番地が引けなければ、古い番地を出さず、訳と、番地の見方を出す（t-6kws）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect artifact-shelf.box', box('artifact-shelf.box', 'running', 'ghcr.io/uraitakahito/artifact-shelf:v1.0.0'));
    w.answers.set('container network inspect default', { status: 1, stdout: '', stderr: 'Error: XPC connection error' });
    await setup(ctx, { check: true }, fakes());
    expect(w.printed).toContain('       DNS の番地が引けない（container network inspect default: Error: XPC connection error）。container network inspect default の status.ipv4Gateway を <番地> に入れて打つ:');
    expect(w.printed).toContain('       dig +short @<番地> artifact-shelf.box');
    expect(w.printed.join('\n')).not.toMatch(/dig \+short @\d/);
    // 待つ長さの限り（3 分）と、過ぎた時の手（バージョンは戻さず聞く。castlist-upgrade の確かめと同じ形。t-pdu8）。
    expect(w.printed).toContain('     待つ（ほかの container から名で引けるまで。1 分ほど、長くて 3 分。container list の artifact-shelf.box の IP が出るまで 10 秒ほどおきに打ち直す。3 分を過ぎてもバージョンは戻さず、roster ask tpm）:');
  });

  test('先に上げる読む側が同じ回で上がるなら、その番号を添える（画面のサーバーが callboard でなくなった後も、メッセージの記録で見る）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v4.1.1'));
    w.answers.set('container inspect message-records.box', noContainer('message-records.box'));
    w.answers.set('container inspect pagetray.box', box('pagetray.box', 'running', 'ghcr.io/uraitakahito/pagetray:v3.0.0'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed.join('\n');
    expect(out).toMatch(/ {2}1\. message-records {2}v3\.0\.0 → /);
    expect(out).toContain('（5.0.0 は 4.1.0 で非推奨にした前の名の操作と欄を消す）。message-records は上の 1\n');
  });

  test('4.1.1 からの上げは、5.0.0 の読む側の先の上げと戻せない移行 0009 を言い、写しで先に試す。4.1.0 の直後の替えは言わず、7.0.0 の直後の替え（heptascope v0.40.0）を言う（t-2gjz・t-2kbj）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v4.1.1'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed.join('\n');
    expect(out).toContain('  1. castlist  v4.1.1 → v7.4.0');
    expect(out).toContain('     先に済ませること: callboard を v5.1.0 以上・artifact-shelf を v1.1.0 以上・message-records（前の名 pagetray）を v3.1.0 以上・hexascope を v0.30.0 以上にしてから（5.0.0 は 4.1.0 で非推奨にした前の名の操作と欄を消す）\n');
    expect(out).toContain('       hexascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る');
    expect(out).toContain('     先に試すこと: ');
    expect(out).toContain('       注意（元に戻せない）: 5.0.0 は起きる時に移行 0009（表と列の名をセッションの名に替える）を当てる。');
    expect(out).not.toMatch(/0008|3\.0\.0 は/);
    expect(w.printed.filter(l => l.includes('確認が通ったらすぐに: '))).toEqual([AFTER_7_0_0]);
  });

  test('4.0.0 からの上げは、4.1.0 の直後の替え（hexascope v0.30.0）と 5.0.0 の先の上げ・戻せない移行を言い、4.0.0 の戻せない移行・直後の替えを言わない（t-8m4z・t-2gjz）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v4.0.0'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed.join('\n');
    expect(out).toContain('  1. castlist  v4.0.0 → v7.4.0');
    expect(out).toContain('     確認が通ったらすぐに: hexascope を v0.30.0 に、castlist の直後に替える');
    expect(out).toContain('     先に済ませること: callboard を v5.1.0 以上');
    expect(out).toContain('       注意（元に戻せない）: 5.0.0 は');
    expect(out).not.toMatch(/0008|v0\.29\.0/);
  });

  test('5.2.0 からの上げは、6.0.0 の読む側の先の上げ（heptascope v0.35.0）と 6.1.0・6.2.0・6.4.0・6.5.0 の戻せない移行を言い、直後の替えは 7.0.0 の物（heptascope v0.40.0）だけを言う（t-2kbj）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v5.2.0'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed;
    expect(out).toContain('  1. castlist  v5.2.0 → v7.4.0');
    expect(out.filter(l => l.startsWith('     先に済ませること: '))).toEqual(['     先に済ませること: heptascope を v0.35.0 以上にしてから（6.0.0 は frame の受け渡しの名を heptascope/1 に替える。0.34.x までの hexascope はその frame を断り、データが出ない）']);
    expect(out).toContain('       heptascope は roster setup が見ない。今のバージョンは curl -s http://127.0.0.1:8804/healthz の version で見る');
    expect(out.filter(l => l.includes('注意（元に戻せない）: '))).toEqual([
      '       注意（元に戻せない）: 6.1.0 は起きる時に移行 0010（セッションに列 cli、使用量に列 effort_id を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.2.0 は起きる時に移行 0011（待ちの表 waits を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.4.0 は起きる時に移行 0012（使用量に長い入力の割増の列 3 つを足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 6.5.0 は起きる時に移行 0013（待ちの表 waits を作り直して、種類の CHECK に新しい種類を足す。前の行はそのまま写す）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
      '       注意（元に戻せない）: 7.3.0 は起きる時に移行 0014（セッションに外へ書く名の列 external_key を足すだけ）を当てる。当てた後は、前のバージョンで同じ volume を開けない（戻すのは写しからだけ）',
    ]);
    expect(out.filter(l => l.includes('確認が通ったらすぐに: '))).toEqual([AFTER_7_0_0]);
  });

  test('バージョンをいくつも越えても、読む側のバージョンの見方は 1 度だけ出す', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v2.5.0'));
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.filter(l => l.includes('hexascope は roster setup が見ない。今のバージョンは'))).toHaveLength(1);
    expect(w.printed.filter(l => l.startsWith('     先に済ませること: '))).toHaveLength(3);
  });

  test('写して打つ 1 行は、語ごとに引用符を付ける（-e の値に空白・; があっても割れない）', async () => {
    const { w, ctx } = screenWorld();
    w.answers.set('container inspect lightboard', running('lightboard', 'ghcr.io/uraitakahito/lightboard:v0.9.0', [...LIGHTBOARD_ENV, 'LIGHTBOARD_X=has space', 'LIGHTBOARD_Y=x;rm -rf ~']));
    await setup(ctx, { check: true }, fakes());
    const run = masked(ctx, w.printed).find(l => l.startsWith('       container run -d --name lightboard '));
    expect(run).toContain(`-e 'LIGHTBOARD_X=has space' -e 'LIGHTBOARD_Y=x;rm -rf ~' <lightboard の image>`);
  });

  test('バージョンの file より新しいバージョンで動いている物には、下げる手順を出さず、roster の checkout が古いと出す', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', 'ghcr.io/uraitakahito/castlist:v7.5.0'));
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed).toContain('    注: 今のバージョン v7.5.0 が、roster のバージョンの file（v7.4.0）より新しい。roster の checkout が古い（roster を pull して、もう 1 度 roster setup --check）。下げる手順は出さない');
    expect(w.printed.join('\n')).not.toContain('バージョンを上げる手順');
  });

  // 本物の sqlite3 で数える。無い所（roster review run の container など）では飛ばす（castlist-upgrade.test.ts と同じ）。
  test.skipIf(spawnSync('sqlite3', ['-version']).status !== 0)('castlist の手の手順の写しの確かめは、4.x（表 actors）の DB でも 5.x（表 sessions）の DB でも数える（t-4qug）', async () => {
    const { w, ctx } = pinnedWorld();
    // 止まっている castlist は roster castlist upgrade が断るので、手の手順が出る。
    w.answers.set('container inspect castlist.box', box('castlist.box', 'stopped', 'ghcr.io/uraitakahito/castlist:v4.1.0'));
    await setup(ctx, { check: true }, fakes());
    const sql = w.printed.map(l => /sqlite3 "\$B" '([^']+)'$/.exec(l)?.[1]).find(s => s !== undefined);
    expect(sql).toBeDefined();
    for (const table of ['actors', 'sessions']) {
      const db = join(mkdtempSync(join(tmpdir(), 'roster-setup-backup-')), 'castlist.db');
      execFileSync('sqlite3', [db, `create table ${table}(id text); create table events(id integer); insert into events values (1), (2);`]);
      expect(execFileSync('sqlite3', [db, sql ?? ''], { encoding: 'utf8' }).trim()).toBe('2');
    }
  });

  test('止まっていてバージョンが違う物は、写しの前に今のバージョンのまま起こす 1 行を出す', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect artifact-shelf.box', box('artifact-shelf.box', 'stopped', 'ghcr.io/uraitakahito/artifact-shelf:v1.0.0'));
    await setup(ctx, { check: true }, fakes());
    const out = w.printed;
    const start = out.indexOf('       container start artifact-shelf.box');
    expect(out[start - 1]).toBe('     今は止まっているので、写しを取るために、先に今のバージョンのまま起こす:');
    expect(out[start + 1]).toBe('     写しを取る（落ちたら、先へ進まない）:');
  });

  test('image inspect の variants は、この platform の物から label と Env を読む', async () => {
    const { w, ctx } = pinnedWorld();
    const ref = 'ghcr.io/uraitakahito/castlist@sha256:1111111111111111111111111111111111111111111111111111111111111111';
    w.answers.set('container inspect castlist.box', running('castlist.box', ref, []));
    const arch = process.arch === 'x64' ? 'amd64' : process.arch;
    w.answers.set(`container image inspect ${ref}`, ok(JSON.stringify([{ id: 'x', variants: [
      { config: { architecture: 'unknown' } },
      { config: { architecture: 's390x', config: { Env: [], Labels: { 'org.opencontainers.image.version': '9.9.9' } } } },
      { config: { architecture: arch, config: { Env: [], Labels: { 'org.opencontainers.image.version': '2.5.0' } } } },
    ] }])));
    await setup(ctx, { check: true }, fakes());
    expect(w.printed).toContain('  1. castlist  v2.5.0 → v7.4.0');
  });

  test('前の名で動かしている castlist は、前の名を止めて消し、新しい名で作る（命令は前の名を断るので、HUMAN の手の手順）', async () => {
    const { w, ctx } = pinnedWorld();
    w.answers.set('container inspect castlist.box', noContainer('castlist.box'));
    w.answers.set('container inspect castlist', running('castlist', 'ghcr.io/uraitakahito/castlist:v2.5.0', []));
    await setup(ctx, { check: true }, fakes());
    const out = masked(ctx, w.printed);
    expect(out).toContain('     実行する人: HUMAN（自分の端末で打つ。メンバーは打てない）。前の名 castlist で動いているので、roster castlist upgrade は断る');
    expect(out).not.toContain('       roster castlist upgrade');
    expect(out).toContain('       container stop castlist');
    expect(out).toContain('       container rm castlist');
    expect(out).toContain('       container run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data -m 200M -c 1 <castlist の image>');
  });
});

describe('roster setup: 断る（何も作らない）', () => {
  test('Claude Code の中・Codex CLI の中・メンバー・端末でない時は断る（--check は通す）', async () => {
    for (const env of [{ CLAUDECODE: '1' }, { CODEX_THREAD_ID: 't-1' }, { ROSTER_KEY: 't-x' }, { ROSTER_ROLE: 'software-engineer' }]) {
      const { w, ctx } = setupWorld({ system: 'running', domains: [] }, { env });
      await expect(setup(ctx, { check: false }, fakes()), JSON.stringify(env)).rejects.toThrow(/HUMAN が自分の terminal で実行する/);
      expect(w.calls).toEqual([]);
      expect((await setup(ctx, { check: true }, fakes())).status).toBe(10);
    }
    const { w, ctx } = setupWorld({ system: 'running', domains: [] });
    const f = fakes();
    f.isTty = () => false;
    await expect(setup(ctx, { check: false }, f)).rejects.toThrow(/標準入力が端末でない/);
    expect(w.calls).toEqual([]);
  });

  test('castlist の設定が無い folder（project でない folder）では断る', async () => {
    const { w, ctx } = setupWorld(PRESENT, { config: {} });
    await expect(setup(ctx, { check: false }, fakes())).rejects.toThrow(/roster start を打つ project の folder（組織があれば組織の folder/);
    await expect(setup(ctx, { check: true }, fakes())).rejects.toThrow(/castlist の設定が無い/);
    expect(w.calls).toEqual([]);
  });
});

describe('roster setup: 設定が宣言した container（段 9。t-cqm7）', () => {
  /** heptascope・authzdesk の宣言（infra.<環境>.start・healthz）。 */
  const DECLARED = {
    castlist: CASTLIST,
    infra: {
      heptascope: { guard: 'tpm', match: ['--name heptascope', 'container start heptascope', 'container stop heptascope'], start: ['heptascope'], healthz: 'http://127.0.0.1:8804/healthz' },
      authzdesk: {
        guard: 'tpm',
        match: ['container start authzdesk.box', 'container start authzdesk-openfga.box', 'container start authzdesk-pg.box'],
        start: ['authzdesk-pg.box', 'authzdesk-openfga.box', 'authzdesk.box'],
        healthz: 'http://127.0.0.1:8805/healthz',
      },
    },
  };
  const AUTHZ = ['authzdesk-pg.box', 'authzdesk-openfga.box', 'authzdesk.box'];

  /**
   * 宣言した container の様子を足した環境。started に名があれば、container start の後は running と答える
   * （answers は字ごとに決まった答えなので、起こした後の inspect を running に替える）。stays は起こしても止まったままの名。
   */
  function declaredWorld(states: Record<string, 'running' | 'stopped' | undefined>, options: { stays?: string[], m?: Machine } = {}): { w: World, ctx: Context } {
    const { w, ctx } = setupWorld(options.m ?? PRESENT, { config: DECLARED });
    const set = (name: string, state: 'running' | 'stopped' | undefined): void => {
      w.answers.set(`container inspect ${name}`, state === undefined ? noContainer(name) : box(name, state, `ghcr.io/uraitakahito/${name}:v0.1.0`));
    };
    for (const name of ['heptascope', ...AUTHZ]) set(name, states[name]);
    const exec = ctx.exec;
    return {
      w,
      ctx: {
        ...ctx,
        exec: (cmd, args, o) => {
          const r = exec(cmd, args, o);
          if (cmd === 'container' && args[0] === 'start' && args[1] !== undefined && !(options.stays ?? []).includes(args[1])) set(args[1], 'running');
          return r;
        },
      },
    };
  }

  const RUNNING = { 'heptascope': 'running', 'authzdesk-pg.box': 'running', 'authzdesk-openfga.box': 'running', 'authzdesk.box': 'running' } as const;

  test('宣言が無ければ段 9 の行は出ず、確かめの番号だけが 10 になる', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed.join('\n')).not.toContain('9. 設定が宣言した');
    expect(r.lines[0]).toBe('10. 確かめ:');
  });

  test('全て動いていれば何も打たず、確かめで healthz と container の様子を見て 0', async () => {
    const { w, ctx } = declaredWorld(RUNNING);
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(w.printed).toContain('9. 設定が宣言した container（authzdesk）: 在る（動いている）');
    expect(w.printed).toContain('9. 設定が宣言した container（heptascope）: 在る（動いている）');
    expect(r.lines).toContain('    通った: heptascope（heptascope・http://127.0.0.1:8804/healthz・状態 200）');
    expect(r.lines).toContain('    通った: authzdesk（authzdesk-pg.box・authzdesk-openfga.box・authzdesk.box・http://127.0.0.1:8805/healthz・状態 200）');
    expect(r.lines.at(-1)).toBe('全て在る。何も実行していない');
  });

  test('止まっている heptascope は、--check で行を出して 10（ほかが動いていても）。--check の無い一覧には「y で打つ」を出す', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(changes(w)).toEqual([]);
    const at = w.printed.indexOf('9. 設定が宣言した container（heptascope）: 止まっている（起こす）');
    expect(at).toBeGreaterThan(w.printed.indexOf('7. lightboard（画面）: 在る（動いている）'));
    expect(w.printed[0]).toMatch(/^起動する物がある/);
    const asked = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    await setup(asked.ctx, { check: false }, fakes(''));
    const row = asked.w.printed.indexOf('9. 設定が宣言した container（heptascope）: 止まっている（起こす）');
    expect(asked.w.printed[row + 1]).toBe('    y で打つ: container start heptascope');
  });

  test('--check で 11 個が全て止まっていれば、先頭に 1 行、段は名と状態だけ（authzdesk は起こす名を添える。材料の B。t-8xwt）', async () => {
    const m: Machine = { ...PRESENT, containers: { 'castlist.box': 'stopped', 'roster-nats': 'stopped', 'artifact-shelf.box': 'stopped', 'message-records.box': 'stopped', 'lightboard': 'stopped', 'local-issues.box': 'stopped' } };
    const { w, ctx } = declaredWorld({ 'heptascope': 'stopped', 'authzdesk-pg.box': 'stopped', 'authzdesk-openfga.box': 'stopped', 'authzdesk.box': 'stopped' }, { m });
    const r = await setup(ctx, { check: true }, fakes());
    // 全て止まっていれば、どれも確かめない（t-53kq の案 A）。
    expect(r).toEqual({
      lines: [
        '10. 確かめ（動いている物だけ。止まっている・無い物は、roster setup が起こした後に確かめる）:',
        '    確かめていない: castlist の /healthz（castlist が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: NATS の JetStream（NATS が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: artifact-shelf の /healthz（artifact-shelf が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: message-records の /healthz（message-records が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: local-issues の /healthz（local-issues が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: lightboard の入口（castlist が止まっている・artifact-shelf が止まっている・message-records が止まっている・lightboard が止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: authzdesk（止まっている。roster setup が起こした後に確かめる）',
        '    確かめていない: heptascope（止まっている。roster setup が起こした後に確かめる）',
        '動いている物が無い。roster setup が起こした後に確かめる',
      ],
      status: 10,
    });
    expect(w.printed).toEqual([
      `起動する物がある。この folder（${ctx.project}）で次の 1 行を写して実行する。一覧を見せて [y/N] を 1 度聞き、y で順に起動する（下の物を 1 つずつ実行しなくてよい）:`,
      `    ${join(ctx.root, 'cli', 'bin', 'roster')} setup`,
      '',
      '0. Apple Container: 在る（container CLI version 1.7.1 (build: release, commit: unspeci)）',
      '1. container system: 在る（動いている）',
      '2. DNS の domain box: 在る',
      '3. castlist（セッションの台帳）: 止まっている（起こす）',
      '4. NATS（メンバーどうしのメッセージ）: 止まっている（起こす）',
      '5. artifact-shelf（ページの置き場）: 止まっている（起こす）',
      '6. message-records（メッセージの記録）: 止まっている（起こす）',
      '7. lightboard（画面）: 止まっている（起こす）',
      '8. local-issues（ローカルの課題）: 止まっている（起こす）',
      '9. 設定が宣言した container（authzdesk）: 止まっている（起こす: authzdesk-pg.box・authzdesk-openfga.box・authzdesk.box）',
      '9. 設定が宣言した container（heptascope）: 止まっている（起こす）',
    ]);
  });

  test('y で起こし、via: setup と環境の名で infra.jsonl に残す。container start は four-keys に送らない（デプロイでない）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual(['container start heptascope']);
    expect(infraLines(ctx)).toEqual([expect.objectContaining({ env: 'heptascope', via: 'setup', command: ['container', 'start', 'heptascope'], status: 0 })]);
    expect(startedOf({ at: '2026-12-09T00:00:00.000Z', env: 'heptascope', command: ['container', 'start', 'heptascope'], status: 0 })).toBeUndefined();
    expect(r.lines.at(-1)).toBe('準備ができた。roster start で起動できる（組織があれば Director、無ければ TPM メンバー）');
  });

  test('authzdesk は宣言の順（Postgres → OpenFGA → authzdesk）に、止まっている物だけを起こす', async () => {
    const all = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped', 'authzdesk-openfga.box': 'stopped', 'authzdesk.box': 'stopped' });
    await setup(all.ctx, { check: false }, fakes());
    expect(changes(all.w)).toEqual(AUTHZ.map(n => `container start ${n}`));
    const some = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped', 'authzdesk.box': 'stopped' });
    await setup(some.ctx, { check: false }, fakes());
    expect(changes(some.w)).toEqual(['container start authzdesk-pg.box', 'container start authzdesk.box']);
  });

  test('無い container のある環境は、作らず・起こさず、終わりの文に「無い物があります」を添える（--check は、ほかに無ければ 0）', async () => {
    const { w, ctx } = declaredWorld({ 'heptascope': 'running', 'authzdesk-pg.box': 'stopped', 'authzdesk.box': 'stopped' });
    const check = await setup(ctx, { check: true }, fakes());
    expect(check.status).toBe(0);
    expect(w.printed).toContain('9. 設定が宣言した container（authzdesk）: 無い（setup は作らない）');
    expect(w.printed).toContain('    注: 無い: authzdesk-openfga.box。宣言した repo の docs の「動かす」で作る（宣言: authzdesk）。この環境は起こさない');
    expect(w.printed).toContain('    注: roster start の後に、DevOps Engineer メンバーが作る');
    expect(check.lines.at(-1)).toBe('宣言した container で無い物がある（setup は作らない。上の注）: authzdesk。roster start の後に、TPM メンバー（組織なら Director）に「無い container を作る」と頼む');
    expect(check.lines.some(l => l.includes('authzdesk（'))).toBe(false);
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
  });

  test('--check で ほかの物が止まっていても、動いている heptascope は確かめる（t-53kq の案 A。review-1 の指摘 2）', async () => {
    const { ctx } = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped' });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(r.lines).toContain('    通った: heptascope（heptascope・http://127.0.0.1:8804/healthz・状態 200）');
    expect(r.lines).toContain('    確かめていない: authzdesk（止まっている。roster setup が起こした後に確かめる）');
    expect(r.lines.at(-1)).toBe('動いている物の確かめは通った。止まっている・無い物は、roster setup が起こした後に確かめる');
  });

  test('--check で起こす物がある時は、無い物のある環境も段 10 に 1 行出す（review-1 の指摘 4）', async () => {
    const { ctx } = declaredWorld({ ...RUNNING, 'heptascope': 'stopped', 'authzdesk-openfga.box': undefined });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(r.lines).toContain('    確かめていない: heptascope（止まっている。roster setup が起こした後に確かめる）');
    expect(r.lines).toContain('    確かめていない: authzdesk（setup が起こさない環境。上の段 9 の注）');
  });

  test('止めた手が infra.jsonl の最後の container には、名を添えて注を付ける', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    ctx.state.append('infra.jsonl', { at: '2026-12-06T01:57:36.213Z', env: 'heptascope', role: 'devops-engineer', key: 'devops', command: ['container', 'stop', 'heptascope'], status: 0 });
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.some(l => /^ {4}注: heptascope: .+ に DevOps Engineer メンバーが止めた（手入れかもしれない/.test(l))).toBe(true);
    expect(w.printed).toContain('「注: … が止めた」の付いた物も、y で一緒に起動する。先に TPM メンバーに聞いてから実行する');
  });

  test('healthz が 200 でなければ 1。案内は宣言の docs の「確かめる」で、DNS の案内は出さない', async () => {
    const { ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    const f = fakes();
    const get = f.get;
    f.get = url => url === 'http://127.0.0.1:8804/healthz' ? Promise.resolve({ status: 502, body: '' }) : get(url);
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines).toContain('    通らない: heptascope（heptascope・http://127.0.0.1:8804/healthz・状態 502）');
    expect(r.lines).toContain('    heptascope の確かめが通らない。宣言した repo の docs の「確かめる」を見る（宣言: heptascope）');
    expect(r.lines.join('\n')).not.toContain('DNS');
  });

  test('起こした後に 1 つが動いていなければ（healthz が通っても）1', async () => {
    const { ctx } = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped', 'authzdesk-openfga.box': 'stopped' }, { stays: ['authzdesk-openfga.box'] });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(r.lines).toContain('    通らない: authzdesk（authzdesk-pg.box・authzdesk-openfga.box・authzdesk.box・http://127.0.0.1:8805/healthz・状態 200・動いていない: authzdesk-openfga.box）');
  });

  test('前の段が「止まる」時は段 9 を見ず、打たない', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    w.answers.set('container inspect castlist.box', { status: 1, stdout: '', stderr: 'Error: XPC connection error' });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).not.toContain('9. 設定が宣言した');
    expect(changes(w)).toEqual([]);
  });

  /** infra の宣言を替えた ctx（設定を読み直さずに、合わせた後の形を渡す）。 */
  const withInfra = (ctx: Context, infra: Context['config']['infra']): Context => ({ ...ctx, config: { ...ctx.config, infra: { ...ctx.config.infra, ...infra } } });

  test('前方一致の起こす項だけで覆った名も起こす（guard と同じ当て方。review-2 の提案 3）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped' });
    const c = withInfra(ctx, { authzdesk: { guard: 'tpm', match: ['container start authzdesk*'], start: AUTHZ, healthz: 'http://127.0.0.1:8805/healthz' } });
    const r = await setup(c, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual(['container start authzdesk-pg.box']);
  });

  test('止める項だけで、名を宣言しない環境なら、守りの外として起こさず注を出す（review-6 の指摘 2）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped' });
    const c = withInfra(ctx, { authzdesk: { guard: 'tpm', match: ['container stop authzdesk*', 'container authzdesk*'], start: AUTHZ } });
    const r = await setup(c, { check: true }, fakes());
    expect(changes(w)).toEqual([]);
    expect(r.status).toBe(0);
    expect(w.printed).toContain('9. 設定が宣言した container（authzdesk）: 起こさない（守りの外の名がある）');
    expect(w.printed).toContain('    注: authzdesk-pg.box は宣言の match の守りの外。match に起こす項を書く（宣言: authzdesk）');
    expect(r.lines).toContain('宣言の match の守りの外の名がある環境は、起動していない（上の注）');
  });

  test('名の一部だけが守りの外でも、その環境は全て起こさず、確かめもしない（欠けたまま起こさない。review-10 の指摘 1）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, 'authzdesk-pg.box': 'stopped', 'authzdesk-openfga.box': 'stopped', 'authzdesk.box': 'stopped' });
    const c = withInfra(ctx, { authzdesk: { guard: 'tpm', match: ['container start authzdesk-pg.box', 'container start authzdesk.box'], start: AUTHZ, healthz: 'http://127.0.0.1:8805/healthz' } });
    const r = await setup(c, { check: false }, fakes());
    expect(changes(w)).toEqual([]);
    expect(w.printed).toContain('    注: authzdesk-openfga.box は宣言の match の守りの外。match に起こす項を書く（宣言: authzdesk）');
    expect(r.lines.join('\n')).not.toContain('authzdesk（');
    expect(r.lines).toContain('宣言の match の守りの外の名がある環境は、起動していない（上の注）');
  });

  test('--name の項だけがあれば、起こす項が無くても起こす（guard は名を宣言した container を、どの動詞でも守る。review-7 の指摘 2）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    const c = withInfra(ctx, { heptascope: { guard: 'tpm', match: ['--name heptascope'], start: ['heptascope'] } });
    await setup(c, { check: false }, fakes());
    expect(changes(w)).toEqual(['container start heptascope']);
  });

  test('lightboard の宣言が守りだけ（lightboard #58 の形。start・healthz・version が無い）なら、段 9 に行が出ず、段 10 も 8810 番を見ない', async () => {
    const { w, ctx } = declaredWorld(RUNNING);
    const seen: string[] = [];
    const f = fakes();
    const get = f.get;
    f.get = (url) => {
      seen.push(url);
      return get(url);
    };
    const c = withInfra(ctx, { lightboard: { guard: 'tpm', match: ['--name lightboard', 'container start lightboard', 'container stop lightboard', 'container kill lightboard', 'container delete lightboard', 'container rm lightboard'] } });
    const r = await setup(c, { check: true }, f);
    expect(r.status).toBe(0);
    const text = w.printed.join('\n');
    expect(text).toContain('7. lightboard（画面）: 在る（動いている）');
    expect(text).not.toContain('設定が宣言した container（lightboard）');
    expect(r.lines).toContain('    通った: lightboard の入口（castlist・artifact-shelf・message-records（前の名 pagetray）に、container の名でつながるか）（http://127.0.0.1:8803/api/home・状態 200）');
    expect(seen.filter(u => u.includes(':8810'))).toEqual([]);
  });

  test('段 3〜8 の名と、前の環境の名は、段 9 で 2 度起こさず注を出す（review-2 の提案 4）', async () => {
    const { w, ctx } = declaredWorld({ ...RUNNING, heptascope: 'stopped' });
    const c = withInfra(ctx, {
      heptascope: { guard: 'tpm', match: ['--name heptascope', '--name lightboard'], start: ['lightboard', 'heptascope'] },
      zzz: { guard: 'tpm', match: ['--name heptascope'], start: ['heptascope'] },
    });
    const r = await setup(c, { check: false }, fakes(''));
    expect(r.status).toBe(1);
    const text = w.printed.join('\n');
    expect(text).toContain('    注: lightboard は 段 7 で見るので、ここでは起こさない');
    expect(text).toContain('9. 設定が宣言した container（zzz）: 起こす物が無い（上の注）');
    expect(text).toContain('    注: heptascope は 環境 heptascope で見るので、ここでは起こさない');
    expect(text.match(/y で打つ: container start heptascope/g)).toHaveLength(1);
    expect(text).not.toContain('y で打つ: container start lightboard');
  });

  test('起こす名を全て段 3〜8 に譲った環境（local-issues の運びの欄を持つ組織の設定）は、段 9 の行も段 10 の確かめも出さない（local-27）', async () => {
    const { w, ctx } = declaredWorld(RUNNING);
    const c = withInfra(ctx, { 'local-issues': { guard: 'tpm', match: ['--name local-issues.box', 'container start local-issues.box'], start: ['local-issues.box'], healthz: 'http://127.0.0.1:8811/healthz' } });
    const r = await setup(c, { check: true }, fakes());
    expect(r.status).toBe(0);
    const text = [...w.printed, ...r.lines].join('\n');
    expect(text).toContain('8. local-issues（ローカルの課題）: 在る（動いている）');
    expect(text).not.toContain('設定が宣言した container（local-issues）');
    expect(r.lines).toContain('    通った: local-issues の /healthz（http://127.0.0.1:8811/healthz・状態 200）');
    expect(r.lines.filter(l => l.includes('local-issues'))).toHaveLength(1);
  });

  // バージョンの file を持たない環境（viewer）。heptascope はバージョンの file を持つので、t-vrwz から別の見方（下の「段 9 のバージョンを上げる 1 行」）。
  describe('バージョンの注（t-cqm7）', () => {
    const versioned = (ctx: Context): Context => withInfra(ctx, {
      viewer: { guard: 'tpm', match: ['--name viewer', 'container start viewer'], start: ['viewer'], version: { container: 'viewer', docs: 'https://example.test/run.html', repo: '/repo/viewer' } },
    });
    const tags = (w: World, stdout: string, status = 0, state: 'running' | 'stopped' = 'running'): void => {
      w.answers.set('git -C /repo/viewer tag --list v*', { status, stdout, stderr: '' });
      w.answers.set('container inspect viewer', box('viewer', state, 'ghcr.io/uraitakahito/viewer:v0.1.0'));
    };

    test('動いているバージョンが repo の最新の release より古ければ注を出し、終了コードと打つ手は変えない', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      tags(w, 'v0.0.9\nv0.2.0-rc.1\nv0.1.0\nv0.1.10\nv0.1.2\n');
      const r = await setup(versioned(ctx), { check: true }, fakes());
      expect(r.status).toBe(0);
      expect(changes(w)).toEqual([]);
      // 1 行を組むには registry の digest が要る（偽の docker は読めない答えを返す。組めた時は下の「段 9 のバージョンを上げる 1 行」）。
      expect(w.printed.join('\n')).toContain('    注: viewer: 動いている v0.1.0、repo の新しいバージョン v0.1.10。バージョンを上げる 1 行は出さない（ghcr.io/uraitakahito/viewer:v0.1.10 の digest: registry を読めない（');
      expect(w.printed.join('\n')).toContain('）。バージョンを上げる: https://example.test/run.html');
    });

    test('動いているバージョンの方が新しければ、repo の checkout が古いと出す', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      tags(w, 'v0.0.9\n');
      await setup(versioned(ctx), { check: true }, fakes());
      expect(w.printed.join('\n')).toContain('viewer: 動いている v0.1.0 が、repo（/repo/viewer）の tag の最も新しいバージョン v0.0.9 より新しい。repo の checkout が古い');
    });

    test.each([
      ['同じバージョン', 'v0.1.0\n', 0],
      ['tag が無い', '', 0],
      ['rc だけ', 'v0.2.0-rc.1\n', 0],
      ['git が読めない', '', 128],
    ])('%sなら注を出さない', async (_, stdout, status) => {
      const { w, ctx } = declaredWorld(RUNNING);
      tags(w, stdout, status);
      await setup(versioned(ctx), { check: true }, fakes());
      expect(w.printed.join('\n')).not.toMatch(/動いている v/);
    });

    test('止まっている物も比べる', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      tags(w, 'v0.3.0\n', 0, 'stopped');
      await setup(versioned(ctx), { check: true }, fakes());
      expect(w.printed.join('\n')).toContain('viewer: 動いている v0.1.0、repo の新しいバージョン v0.3.0');
    });

    test('名がいくつもある環境は、1 行を組まず今までどおり注だけ', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      w.answers.set('git -C /repo/authzdesk tag --list v*', ok('v0.2.0\n'));
      const c = withInfra(ctx, { authzdesk: { guard: 'tpm', match: ['container start authzdesk*'], start: AUTHZ, version: { container: 'authzdesk.box', docs: 'https://example.test/authz.html', repo: '/repo/authzdesk' } } });
      await setup(c, { check: true }, fakes());
      expect(w.printed).toContain('    注: authzdesk.box: 動いている v0.1.0、repo の新しいバージョン v0.2.0（release の workflow が通ってから）。バージョンを上げる: https://example.test/authz.html');
      expect(w.calls.some(call => call.cmd === 'docker')).toBe(false);
    });

    // clone が無い（組織の設定の version.repo だけ）か、clone の tag が読めなければ、GitHub の tag を読む（local-13 の段 4）。
    const LS_REMOTE = 'git ls-remote --tags --refs https://github.com/owner/viewer.git refs/tags/v*';
    const onGithub = (ctx: Context, repo?: string): Context => withInfra(ctx, {
      viewer: { guard: 'tpm', match: ['--name viewer', 'container start viewer'], start: ['viewer'], version: { container: 'viewer', docs: 'https://example.test/run.html', github: 'owner/viewer', ...(repo === undefined ? {} : { repo }) } },
    });
    const remote = (w: World, stdout: string, status = 0): void => {
      w.answers.set(LS_REMOTE, { status, stdout, stderr: status === 0 ? '' : 'fatal: unable to access' });
      w.answers.set('container inspect viewer', box('viewer', 'running', 'ghcr.io/uraitakahito/viewer:v0.1.0'));
    };

    test('clone が無ければ、version.repo の GitHub の repo の tag を読む（rc を除き、バージョンの順で最も新しい物）', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      remote(w, 'a1\trefs/tags/v0.1.2\nb2\trefs/tags/v0.1.10\nc3\trefs/tags/v0.2.0-rc.1\n');
      await setup(onGithub(ctx), { check: true }, fakes());
      expect(w.printed.join('\n')).toContain('    注: viewer: 動いている v0.1.0、repo の新しいバージョン v0.1.10。');
      const call = w.calls.find(c => [c.cmd, ...c.args].join(' ') === LS_REMOTE);
      expect(call?.options?.timeout).toBeGreaterThan(0);
      expect(call?.options?.env?.GIT_TERMINAL_PROMPT).toBe('0');
      // 同じ環境で 2 度読まない（review-11 の提案 2）。
      expect(w.calls.filter(c => [c.cmd, ...c.args].join(' ') === LS_REMOTE)).toHaveLength(1);
    });

    test('clone の tag が読めなければ GitHub を読み、GitHub の方が古い時は pull を勧めない', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      w.answers.set('git -C /repo/viewer tag --list v*', { status: 128, stdout: '', stderr: 'fatal: not a git repository' });
      remote(w, 'a1\trefs/tags/v0.0.9\n');
      await setup(onGithub(ctx, '/repo/viewer'), { check: true }, fakes());
      const text = w.printed.join('\n');
      expect(text).toContain('viewer: 動いている v0.1.0 が、GitHub（owner/viewer）の tag の最も新しいバージョン v0.0.9 より新しい（宣言の version.repo が違う repo を指していないか見る）');
      expect(text).not.toContain('git pull');
    });

    test('clone の tag が読めれば、GitHub は読まない', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      tags(w, 'v0.3.0\n');
      await setup(onGithub(ctx, '/repo/viewer'), { check: true }, fakes());
      expect(w.printed.join('\n')).toContain('viewer: 動いている v0.1.0、repo の新しいバージョン v0.3.0');
      expect(w.calls.some(c => c.cmd === 'git' && c.args[0] === 'ls-remote')).toBe(false);
    });

    test('どちらも読めなければ、注を出さずに飛ばす', async () => {
      const { w, ctx } = declaredWorld(RUNNING);
      remote(w, '', 128);
      const r = await setup(onGithub(ctx), { check: true }, fakes());
      expect(r.status).toBe(0);
      expect(w.printed.join('\n')).not.toMatch(/動いている v/);
    });
  });
});

describe('roster setup: 受け付けるのを待って起こす（infra の ready と healthzSeconds。t-gc23）', () => {
  const HEALTHZ = 'http://127.0.0.1:8808/health';
  const APP = {
    guard: 'tpm',
    match: ['container start app.box', 'container start app-db.box', 'container start app-search.box'],
    start: ['app-db.box', 'app-search.box', 'app.box'],
    ready: { 'app-db.box': { port: 3306, seconds: 20 }, 'app-search.box': { port: 9200, path: '/_cluster/health', seconds: 30 } },
    healthz: HEALTHZ,
    healthzSeconds: 40,
  };
  const ADDRESS: Record<string, string> = { 'app-db.box': '192.168.66.18', 'app-search.box': '192.168.66.19', 'app.box': '192.168.66.20' };
  type State = 'running' | 'stopped';
  const STOPPED: Record<string, State> = { 'app-db.box': 'stopped', 'app-search.box': 'stopped', 'app.box': 'stopped' };

  /**
   * 打った手と見た物を 1 本の列（log）に残す環境。tries は、見るたびに減る「まだ受け付けない」回数（番地:口 か URL → 回数）。
   * 時計は sleep で進む。falls は、起こした後の何回目かの inspect で止まる名。
   */
  function appWorld(states: Record<string, State>, options: { tries?: Record<string, number>, infra?: Record<string, unknown>, falls?: string, costs?: number } = {}): { w: World, ctx: Context, f: Fakes, log: string[], clock: () => number } {
    const { w, ctx } = setupWorld(PRESENT, { config: { castlist: CASTLIST, infra: { app: options.infra ?? APP } } });
    const set = (name: string, state: State): void => {
      w.answers.set(`container inspect ${name}`, box(name, state, `docker.io/x/${name}:1.0.0`, state === 'running' ? ADDRESS[name] : undefined));
    };
    for (const [name, state] of Object.entries(states)) set(name, state);
    const log: string[] = [];
    const tries = new Map(Object.entries(options.tries ?? {}));
    const start = ctx.now().getTime();
    let at = start;
    const answers = (what: string): boolean => {
      log.push(what);
      at += options.costs ?? 0;
      const left = tries.get(what) ?? 0;
      if (left > 0) tries.set(what, left - 1);
      return left === 0;
    };
    const f = fakes();
    const get = f.get;
    f.reach = (host, port) => Promise.resolve(answers(`${host}:${port}`));
    f.get = url => url === HEALTHZ || url.includes(':9200') ? Promise.resolve(answers(url) ? { status: 200, body: '' } : { status: 503, body: '' }) : get(url);
    const exec = ctx.exec;
    return {
      w,
      f,
      log,
      clock: () => (at - start) / 1000,
      ctx: {
        ...ctx,
        now: () => new Date(at),
        sleep: (ms) => {
          at += ms;
          return Promise.resolve();
        },
        exec: (cmd, args, o) => {
          const r = exec(cmd, args, o);
          if (cmd === 'container' && args[0] === 'start' && args[1] !== undefined) {
            log.push(`start ${args[1]}`);
            set(args[1], args[1] === options.falls ? 'stopped' : 'running');
          }
          return r;
        },
      },
    };
  }
  const ES = 'http://192.168.66.19:9200/_cluster/health';

  test('前の物が受け付けるまで待ってから、順に起こす。一覧には待つ物も出す', async () => {
    const { w, ctx, f, log } = appWorld(STOPPED, { tries: { '192.168.66.18:3306': 2, [ES]: 1, [HEALTHZ]: 15 } });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(log).toEqual([
      'start app-db.box',
      '192.168.66.18:3306',
      '192.168.66.18:3306',
      '192.168.66.18:3306',
      'start app-search.box',
      ES,
      ES,
      'start app.box',
      ...Array.from({ length: 16 }, () => HEALTHZ),
    ]);
    const printed = w.printed.join('\n');
    expect(printed).toContain([
      '    y で打つ: container start app-db.box',
      '    待つ: app-db.box が受け付けるまで（3306 番につながる。20 秒まで）',
      '    y で打つ: container start app-search.box',
      '    待つ: app-search.box が受け付けるまで（9200 番の /_cluster/health が 200。30 秒まで）',
      '    y で打つ: container start app.box',
    ].join('\n'));
    expect(w.printed).toContain('待っている: app-db.box が受け付けるまで（3306 番につながる。20 秒まで）');
    expect(w.printed).toContain(`app が答えるのを待っている（${HEALTHZ}。40 秒まで）`);
    expect(r.lines).toContain(`    通った: app（app-db.box・app-search.box・app.box・${HEALTHZ}・状態 200）`);
  });

  test('もう動いている前の物も待つ（最後の物だけが止まっている時）', async () => {
    const { ctx, f, log } = appWorld({ ...STOPPED, 'app-db.box': 'running', 'app-search.box': 'running' });
    expect((await setup(ctx, { check: false }, f)).status).toBe(0);
    expect(log).toEqual(['192.168.66.18:3306', ES, 'start app.box', HEALTHZ]);
  });

  test('後ろの物が動いていれば、待たない（止まっているのが最初の物だけの時）', async () => {
    const { ctx, f, log } = appWorld({ 'app-db.box': 'stopped', 'app-search.box': 'running', 'app.box': 'running' });
    expect((await setup(ctx, { check: false }, f)).status).toBe(0);
    expect(log).toEqual(['start app-db.box', HEALTHZ]);
  });

  test('秒数の内に受け付けなければ、後ろを起こさずに 1。どれが受け付けなかったかを出す', async () => {
    const { w, ctx, f, clock } = appWorld(STOPPED, { tries: { [ES]: 999 } });
    const r = await setup(ctx, { check: false }, f);
    expect(r).toEqual({
      status: 1,
      lines: [
        '受け付けない: app-search.box: 30 秒の内に受け付けなかった（最後の様子: 状態 503）',
        '    次に起こすはずだった物: container start app.box',
        '後の手は実行していない。直してから、もう 1 度 roster setup を実行する（済んだ手は在るので飛ばす）',
      ],
    });
    expect(changes(w)).toEqual(['container start app-db.box', 'container start app-search.box']);
    expect(clock()).toBe(30);
  });

  test('1 回の見方に時間がかかっても、時刻で切る', async () => {
    const { ctx, f, log, clock } = appWorld(STOPPED, { tries: { '192.168.66.18:3306': 999 }, costs: 2000 });
    expect((await setup(ctx, { check: false }, f)).status).toBe(1);
    expect(log.filter(l => l.endsWith(':3306'))).toHaveLength(7);
    expect(clock()).toBe(20);
  });

  test('起こした物が止まっていたら、上限まで待たずに 1', async () => {
    const { w, ctx, f, clock } = appWorld(STOPPED, { falls: 'app-db.box' });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines[0]).toBe('受け付けない: app-db.box: 止まっている（訳は container logs app-db.box）');
    expect(changes(w)).toEqual(['container start app-db.box']);
    expect(clock()).toBe(0);
  });

  test('healthz が healthzSeconds の内に 200 にならなければ 1', async () => {
    const { ctx, f, clock } = appWorld(STOPPED, { tries: { [HEALTHZ]: 999 } });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines.join('\n')).toContain(`通らない: app（app-db.box・app-search.box・app.box・${HEALTHZ}・状態 503）`);
    expect(clock()).toBe(40);
  });

  test('最後の物が起きてすぐ落ちたら、healthz を上限まで待たずに 1', async () => {
    const { ctx, f, clock } = appWorld(STOPPED, { tries: { [HEALTHZ]: 999 }, falls: 'app.box' });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines.join('\n')).toContain('・状態 503・動いていない: app.box）');
    expect(clock()).toBe(0);
  });

  test.each([true, false])('全て動いていて healthz だけが落ちている時は、長く待たずに 10 回で 1（check: %s）', async (check) => {
    const { w, ctx, f, log, clock } = appWorld({ 'app-db.box': 'running', 'app-search.box': 'running', 'app.box': 'running' }, { tries: { [HEALTHZ]: 999 } });
    expect((await setup(ctx, { check }, f)).status).toBe(1);
    expect(log).toHaveLength(11);
    expect(clock()).toBe(10);
    expect(w.printed.join('\n')).not.toContain('待っている');
  });

  test('待つ間の inspect には打ち切りを付ける（答えなくても待ちが終わる）', async () => {
    const { ctx, f, clock } = appWorld(STOPPED);
    const { exec } = ctx;
    ctx.exec = (cmd, args, o) => o?.timeout === undefined ? exec(cmd, args, o) : { status: 124, stdout: '', stderr: '過ぎたので切りました', timedOut: true };
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines[0]).toContain('受け付けない: app-db.box: 20 秒の内に受け付けなかった（最後の様子: container inspect app-db.box: 過ぎたので切りました');
    expect(clock()).toBe(20);
  });

  test('--check は止まっている物を出して 10。待つ物は出さず、見にも行かない', async () => {
    const { w, ctx, f, log } = appWorld(STOPPED);
    expect((await setup(ctx, { check: true }, f)).status).toBe(10);
    expect(w.printed).toContain('9. 設定が宣言した container（app）: 止まっている（起こす: app-db.box・app-search.box・app.box）');
    expect(w.printed.join('\n')).not.toContain('待つ:');
    expect(log).toEqual([]);
  });

  test('書かない環境は、待たずに起こし、healthz は最初の 1 回と 10 回', async () => {
    const { guard, match, start, healthz } = APP;
    const { w, ctx, f, log } = appWorld(STOPPED, { infra: { guard, match, start, healthz }, tries: { [HEALTHZ]: 999 } });
    expect((await setup(ctx, { check: false }, f)).status).toBe(1);
    expect(log).toEqual(['start app-db.box', 'start app-search.box', 'start app.box', ...Array.from({ length: 11 }, () => HEALTHZ)]);
    expect(w.printed.join('\n')).not.toMatch(/待つ:|待っている/);
  });
});

describe('realDeps.reach（TCP でつながるか。t-gc23）', () => {
  test('開いた口は true、閉じた口は false', async () => {
    const server = createServer();
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    expect(await realDeps.reach('127.0.0.1', port)).toBe(true);
    await new Promise(done => server.close(done));
    expect(await realDeps.reach('127.0.0.1', port)).toBe(false);
  });
});

describe('roster setup: 段 9 のバージョンを上げる 1 行（t-vrwz）', () => {
  const ARCH = process.arch === 'x64' ? 'amd64' : process.arch;
  const D_NEW = `sha256:${'a'.repeat(64)}`;
  const D_OLD = `sha256:${'b'.repeat(64)}`;
  const PATH = 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
  const DOCS = 'https://example.test/run.html';

  /** container inspect の configuration（2026-12-27 に four-keys-view で読んだ Apple Container 1.8.0 の形）。over で欄を替える。 */
  const configuration = (name: string, reference: string, env: string[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
    capAdd: [],
    capDrop: [],
    creationDate: '2026-12-26T23:59:12Z',
    dns: { nameservers: [], options: [], searchDomains: [] },
    id: name,
    image: { descriptor: { digest: D_OLD, mediaType: 'application/vnd.oci.image.index.v1+json', size: 368 }, reference },
    initProcess: { arguments: [], environment: env, executable: `/${name}-server`, rlimits: [], supplementalGroups: [], terminal: false, user: { id: { gid: 0, uid: 0 } }, workingDirectory: '/' },
    labels: {},
    mounts: [],
    networks: [{ network: 'default', options: { hostname: name, mtu: 1280 } }],
    platform: { architecture: ARCH, os: 'linux' },
    publishedPorts: [{ containerPort: 8821, count: 1, hostAddress: '127.0.0.1', hostPort: 8821, proto: 'tcp' }],
    publishedSockets: [],
    readOnly: false,
    resources: { cpuOverhead: 1, cpus: 1, memoryInBytes: 209715200 },
    rosetta: false,
    runtimeHandler: 'container-runtime-linux',
    ssh: false,
    sysctls: {},
    useInit: false,
    virtualization: false,
    ...over,
  });
  const inspected = (c: Record<string, unknown>, state: 'running' | 'stopped' = 'running'): ExecResult => ok(JSON.stringify([{ configuration: c, id: c.id, status: { state } }]));
  /** image inspect の形（この host の platform の variant に、Entrypoint・Env・WorkingDir とバージョンの label）。 */
  const imageOf = (name: string, version: string, env: string[], config: Record<string, unknown> = {}): ExecResult => ok(JSON.stringify([{ id: 'x', variants: [{ config: { architecture: ARCH, config: { Entrypoint: [`/${name}-server`], Env: [PATH, ...env], WorkingDir: '/', Labels: { 'org.opencontainers.image.version': version }, ...config } } }] }]));
  const single = (digest: string): string => JSON.stringify({ Descriptor: { digest, platform: { os: 'linux', architecture: ARCH } }, OCIManifest: { config: { size: 1 }, layers: [] } });

  /**
   * 段 9 の環境 1 つ（名 name・宣言の repo /repo/<env>）を足した環境。docker は、最後の引数（と --verbose）で答える偽物。
   * registry は、docker の答え（無ければ単一の manifest で D_NEW）。
   */
  function declaredUp(o: { env: string, name: string, running: string, tags: string, c: Record<string, unknown>, state?: 'running' | 'stopped', image?: ExecResult, docker?: Record<string, ExecResult> }): { w: World, ctx: Context, docker: string[][] } {
    const { w, ctx } = setupWorld(PRESENT);
    const reference = `ghcr.io/uraitakahito/${o.env}:${o.running}`;
    w.answers.set(`container inspect ${o.name}`, inspected(o.c, o.state));
    w.answers.set(`container image inspect ${reference}`, o.image ?? imageOf(o.name, o.running, []));
    w.answers.set(`git -C /repo/${o.env} tag --list v*`, ok(o.tags));
    const docker: string[][] = [];
    const exec = ctx.exec;
    const c: Context = {
      ...ctx,
      config: { ...ctx.config, infra: { ...ctx.config.infra, [o.env]: { guard: 'tpm', match: [`--name ${o.name}`, `container start ${o.name}`], start: [o.name], version: { container: o.name, docs: DOCS, repo: `/repo/${o.env}` } } } },
      exec: (cmd, args, opts) => {
        if (cmd !== 'docker') return exec(cmd, args, opts);
        docker.push(args.slice(2));
        const target = args.at(-1) ?? '';
        const key = args.includes('--verbose') ? `v ${target}` : target;
        return o.docker?.[key] ?? (args.includes('--verbose') ? ok(single(D_NEW)) : ok('{"schemaVersion":2}'));
      },
    };
    return { w, ctx: c, docker };
  }

  /** バージョンを上げる手順の段（見出しから後）。 */
  const steps = (w: World): string[] => w.printed.slice(w.printed.findIndex(l => l.startsWith('バージョンを上げる手順')));

  test('バージョンの file を持たない環境: 新しい tag の digest を registry で読み、今の container から写した 1 行を出す（何も打たない）', async () => {
    const env = ['FOUR_KEYS_VIEW_LISTEN=0.0.0.0:8821', PATH, 'FOUR_KEYS_VIEW_FOUR_KEYS_URL=http://four-keys.box:8080', 'FOUR_KEYS_VIEW_CASTLIST_URL=http://castlist.box:8080'];
    const { w, ctx, docker } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.1.0\nv0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', env), image: imageOf('four-keys-view', 'v0.1.0', ['FOUR_KEYS_VIEW_LISTEN=0.0.0.0:8821']) });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(docker).toEqual([['manifest', 'inspect', 'ghcr.io/uraitakahito/four-keys-view:v0.2.0'], ['manifest', 'inspect', '--verbose', 'ghcr.io/uraitakahito/four-keys-view:v0.2.0']]);
    expect(w.printed).toContain('    注: 新しいバージョンがある（今は v0.1.0、上げる先は v0.2.0）。下の「バージョンを上げる手順」の 1 を見る');
    const image = `ghcr.io/uraitakahito/four-keys-view:v0.2.0@${D_NEW}`;
    expect(steps(w)).toEqual([
      'バージョンを上げる手順:',
      '  roster setup はバージョンを上げない。下の手順を 1 から順に実行する。',
      '  実行する前に、それぞれの手順のページと CHANGELOG を読む。',
      '  image に latest の tag は無い（バージョンの tag だけ）。下に書いたバージョンと digest で取る。',
      '  1. four-keys-view  v0.1.0 → v0.2.0',
      '     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run four-keys-view -- を付けて打つ。TPM メンバーに頼む）',
      `     手順: ${DOCS}`,
      '     取る（digest で名指すので、合わなければ落ちる）:',
      `       container image pull ${image}`,
      '     data は無いので、写しは要らない',
      '     作り直す（-p・-v・-m・-c・-e は今の container から写した）:',
      '       container stop four-keys-view',
      '       container rm four-keys-view',
      `       container run -d --name four-keys-view -p 127.0.0.1:8821:8821 -m 200M -c 1 -e FOUR_KEYS_VIEW_FOUR_KEYS_URL=http://four-keys.box:8080 -e FOUR_KEYS_VIEW_CASTLIST_URL=http://castlist.box:8080 ${image}`,
      '     確かめる:',
      '       roster setup --check',
      '     確認が通らない時の戻し方: 前のバージョン（ghcr.io/uraitakahito/four-keys-view:v0.1.0）の image を使い、同じ 1 行の命令で起動し直す',
    ]);
  });

  test('volume と bind（ro）を写し、.box の名は名が引けるまで待つ。volume が在れば写しの頁を指す', async () => {
    const mounts = [
      { destination: '/data', options: [], source: '/x/volumes/actions-stopwatch-data-v1/volume.img', type: { volume: { cache: { on: {} }, format: 'ext4', name: 'actions-stopwatch-data-v1', sync: { fsync: {} } } } },
      { destination: '/keys', options: ['ro'], source: '/keys-folder/actions-stopwatch', type: { virtiofs: {} } },
    ];
    const env = ['ACTIONS_STOPWATCH_APP_KEY_FILE=/keys/app.pem', 'ACTIONS_STOPWATCH_APP_ID=123456', PATH];
    const c = configuration('actions-stopwatch.box', 'ghcr.io/uraitakahito/actions-stopwatch:v0.2.0', env, { mounts, resources: { cpuOverhead: 1, cpus: 1, memoryInBytes: 536870912 }, publishedPorts: [{ containerPort: 8809, count: 1, hostAddress: '127.0.0.1', hostPort: 8809, proto: 'tcp' }] });
    const { w, ctx } = declaredUp({ env: 'actions-stopwatch', name: 'actions-stopwatch.box', running: 'v0.2.0', tags: 'v0.3.0\n', c });
    await setup(ctx, { check: true }, fakes());
    const out = steps(w).join('\n');
    expect(out).toContain(`       container run -d --name actions-stopwatch.box -p 127.0.0.1:8809:8809 -v actions-stopwatch-data-v1:/data -v /keys-folder/actions-stopwatch:/keys:ro -m 512M -c 1 -e ACTIONS_STOPWATCH_APP_KEY_FILE=/keys/app.pem -e ACTIONS_STOPWATCH_APP_ID=123456 ghcr.io/uraitakahito/actions-stopwatch:v0.3.0@${D_NEW}`);
    expect(out).toContain(`     写しを取る（落ちたら、先へ進まない）:\n       手順の頁（${DOCS}）の写しの手順で取る（写し方は repo ごとに違い、roster は持たない）`);
    expect(out).not.toContain('先に今のバージョンのまま起こす');
    expect(out).toContain('actions-stopwatch.box');
    expect(out).toMatch(/dig \+short @\S+ actions-stopwatch\.box/);
  });

  test('許す名に無い env が在れば、値を出さずに名だけを書き、1 行を出さない（黙って落とさない）', async () => {
    const env = ['FOUR_KEYS_VIEW_FOUR_KEYS_URL=http://four-keys.box:8080', 'FOUR_KEYS_VIEW_EXTRA=never-print-this', PATH];
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', env) });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain(`    注: four-keys-view: 新しいバージョン v0.2.0 が在るが、バージョンを上げる 1 行は出さない（写してよい名の一覧に無い env（FOUR_KEYS_VIEW_EXTRA））。バージョンを上げる: ${DOCS}`);
    expect(text).not.toContain('never-print-this');
    expect(text).not.toContain('container run');
    expect(text).not.toContain('バージョンを上げる手順');
  });

  test.each([
    ['userinfo の在る URL', 'http://user:pa55word@four-keys.box:8080'],
    ['query の鍵の名', 'http://four-keys.box:8080/?access_token=abc'],
    ['query の key', 'http://four-keys.box:8080/x?api_key=1&y=2'],
    ['長い 16 進', `http://four-keys.box:8080/${'3f9a'.repeat(8)}`],
    ['大文字・小文字・数字の混じる長い続き', 'aZ9k'.repeat(6)],
    ['token の頭', `ghp_${'A1b2'.repeat(9)}`],
    ['小文字と数字の長い続き（path の鍵）', `http://h:8080/x/${'k3j9q8w7'.repeat(4)}`],
    ['大文字と数字の長い続き', 'K3J9Q8W7'.repeat(3)],
    ['user の欄の token', 'https://abc123@four-keys.box:8080'],
    ['fragment の鍵の名', 'http://four-keys.box:8080/#access_token=x'],
    ['query の session', 'http://four-keys.box:8080/?session=x'],
  ])('許す名でも、値が秘密らしい（%s）なら、値を出さずに 1 行を出さない', async (_, value) => {
    const env = [`FOUR_KEYS_VIEW_FOUR_KEYS_URL=${value}`, PATH];
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', env) });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain('バージョンを上げる 1 行は出さない（秘密らしい env（FOUR_KEYS_VIEW_FOUR_KEYS_URL））');
    expect(text).not.toContain(value);
    expect(text).not.toContain('container run');
  });

  test.each([
    ['既定でない欄', { useInit: true }, '既定でない欄 useInit'],
    ['知らない欄', { brandNew: 1 }, '知らない欄 brandNew'],
    ['ラベル', { labels: { a: 'b' } }, '既定でない欄 labels'],
    ['口の幅', { publishedPorts: [{ containerPort: 8821, count: 2, hostAddress: '127.0.0.1', hostPort: 8821, proto: 'tcp' }] }, '写せない口（publishedPorts）'],
    ['割り切れない memory', { resources: { cpuOverhead: 1, cpus: 1, memoryInBytes: 209715201 } }, '写せない resources'],
    ['cpuOverhead', { resources: { cpuOverhead: 2, cpus: 1, memoryInBytes: 209715200 } }, '写せない resources'],
    ['既定でない network', { networks: [{ network: 'other', options: {} }] }, '既定でない欄 networks'],
    ['volume の sync', { mounts: [{ destination: '/data', options: [], source: '/x', type: { volume: { cache: { on: {} }, format: 'ext4', name: 'v', sync: { none: {} } } } }] }, '写せない mount（volume の format・cache・sync が既定でない）'],
    ['hostname が名と違う', { networks: [{ network: 'default', options: { hostname: 'other', mtu: 1280 } }] }, '既定でない欄 networks'],
    ['mtu', { networks: [{ network: 'default', options: { hostname: 'four-keys-view', mtu: 9000 } }] }, '既定でない欄 networks'],
    ['network の知らない欄', { networks: [{ network: 'default', options: { hostname: 'four-keys-view', mtu: 1280 }, mac: 'x' }] }, '既定でない欄 networks'],
    ['ro でない mount の options', { mounts: [{ destination: '/k', options: ['rw', 'noexec'], source: '/x', type: { virtiofs: {} } }] }, '写せない mount'],
  ])('写せない設定（%s）が在れば、欄の名を書いて 1 行を出さない', async (_, over, why) => {
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', [PATH], over) });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain(why);
    expect(text).not.toContain('container run');
  });

  test('image の既定と違う PATH は許す名に無い env として名だけを書き、名の読めない env は字を書かない', async () => {
    const env = ['PATH=/opt/odd/bin', '=never-print-this', 'FOUR_KEYS_VIEW_FOUR_KEYS_URL=http://four-keys.box:8080'];
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', env) });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain('名の読めない env（1 つ）・写してよい名の一覧に無い env（PATH）');
    expect(text).not.toContain('never-print-this');
    expect(text).not.toContain('/opt/odd/bin');
    expect(text).not.toContain('container run');
  });

  test('止まっている volume 持ちは、写しの前に今のバージョンのまま起こす行を出す', async () => {
    const mounts = [{ destination: '/data', options: [], source: '/x/volume.img', type: { volume: { cache: { on: {} }, format: 'ext4', name: 'four-keys-data-v1', sync: { fsync: {} } } } }];
    const c = configuration('four-keys.box', 'ghcr.io/uraitakahito/four-keys:v0.3.0', [PATH], { mounts, publishedPorts: [{ containerPort: 8080, count: 1, hostAddress: '127.0.0.1', hostPort: 8807, proto: 'tcp' }] });
    const { w, ctx } = declaredUp({ env: 'four-keys', name: 'four-keys.box', running: 'v0.3.0', tags: 'v0.4.0\n', c, state: 'stopped' });
    await setup(ctx, { check: true }, fakes());
    const out = steps(w).join('\n');
    expect(out).toContain('     今は止まっているので、写しを取るために、先に今のバージョンのまま起こす:\n       container start four-keys.box\n     写しを取る（落ちたら、先へ進まない）:');
    expect(out).toContain(`-v four-keys-data-v1:/data -m 200M -c 1 ghcr.io/uraitakahito/four-keys:v0.4.0@${D_NEW}`);
  });

  test('起こす引数・user が image の既定と違えば、1 行を出さない（image の既定と同じなら出す）', async () => {
    const over = { initProcess: { arguments: ['--flag'], environment: [PATH], executable: '/four-keys-view-server', rlimits: [], supplementalGroups: [], terminal: false, user: { id: { gid: 65534, uid: 65534 } }, workingDirectory: '/' } };
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', [PATH], over) });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain('起こす引数（executable・arguments）が image の既定と違う');
    expect(text).toContain('user が image の既定と違う');
    const same = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', [PATH], { initProcess: { ...over.initProcess, user: { id: { gid: 0, uid: 0 } } } }), image: imageOf('four-keys-view', 'v0.1.0', [], { Cmd: ['--flag'] }) });
    await setup(same.ctx, { check: true }, fakes());
    expect(same.w.printed.join('\n')).toContain('container run -d --name four-keys-view');
  });

  test.each([
    ['無い（release の前）', { 'ghcr.io/uraitakahito/four-keys-view:v0.2.0': { status: 1, stdout: '', stderr: 'manifest unknown' } }, 'registry にまだ無い（release の workflow が通ってから）'],
    ['読めない', { 'ghcr.io/uraitakahito/four-keys-view:v0.2.0': { status: 1, stdout: '', stderr: 'denied' } }, 'registry を読めない（匿名では読めません'],
    ['index', { 'ghcr.io/uraitakahito/four-keys-view:v0.2.0': ok('{"manifests":[]}') }, 'index（multi-arch）の digest は読めない'],
  ])('registry の digest が%sなら、訳と頁の注だけ', async (_, docker, why) => {
    const { w, ctx } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.1.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.1.0', [PATH]), docker });
    await setup(ctx, { check: true }, fakes());
    const text = w.printed.join('\n');
    expect(text).toContain(`four-keys-view: 動いている v0.1.0、repo の新しいバージョン v0.2.0。バージョンを上げる 1 行は出さない（ghcr.io/uraitakahito/four-keys-view:v0.2.0 の digest: ${why}`);
    expect(text).not.toContain('container run');
  });

  test('バージョンが同じなら registry を読まず、注も手順も出さない', async () => {
    const { w, ctx, docker } = declaredUp({ env: 'four-keys-view', name: 'four-keys-view', running: 'v0.2.0', tags: 'v0.2.0\n', c: configuration('four-keys-view', 'ghcr.io/uraitakahito/four-keys-view:v0.2.0', [PATH]) });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(docker).toEqual([]);
    expect(w.printed.join('\n')).not.toContain('バージョンを上げる');
  });

  describe('バージョンの file を持つ環境（heptascope）', () => {
    const pin = (ctx: Context, text: string): void => writeFileSync(join(ctx.root, '.heptascope-version'), `${text}\n`);
    const hepta = (running: string, tags: string): ReturnType<typeof declaredUp> => declaredUp({ env: 'heptascope', name: 'heptascope', running, tags, c: configuration('heptascope', `ghcr.io/uraitakahito/heptascope:${running}`, ['HEPTASCOPE_SOURCES=castlist=http://castlist.box:8080/api/frames/usage,request-intervals=http://castlist.box:8080/api/frames/request-intervals', PATH]) });

    test('動いているバージョンが留めより古ければ、留めのバージョンと digest で 1 行を出し、registry を読まない', async () => {
      const { w, ctx, docker } = hepta('v0.40.0', 'v0.41.0\n');
      pin(ctx, `v0.41.0@${D_NEW}`);
      await setup(ctx, { check: true }, fakes());
      expect(docker).toEqual([]);
      const out = steps(w);
      expect(out).toContain('  1. heptascope  v0.40.0 → v0.41.0');
      expect(out).toContain('     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run heptascope -- を付けて打つ。TPM メンバーに頼む）');
      expect(out).toContain('     手順: https://uraitakahito.github.io/roster/operations/ の「使用量を見る画面（heptascope）」の「バージョンを上げる」');
      expect(out).toContain('     先に確かめる: castlist が、上げる先の heptascope に要るバージョンより古くないか（heptascope の CHANGELOG と同じ頁の「バージョンを上げる」。古ければ castlist を先に上げる）');
      expect(out).toContain(`       container run -d --name heptascope -p 127.0.0.1:8821:8821 -m 200M -c 1 -e HEPTASCOPE_SOURCES=castlist=http://castlist.box:8080/api/frames/usage,request-intervals=http://castlist.box:8080/api/frames/request-intervals ghcr.io/uraitakahito/heptascope:v0.41.0@${D_NEW}`);
      expect(out.join('\n')).toContain('この repo の .heptascope-version を前のバージョンに戻す PR を先に入れてから');
    });

    test('repo の tag が留めより新しければ、留めを先に上げる注だけ（留めと同じバージョンで動いている時）', async () => {
      const { w, ctx, docker } = hepta('v0.41.0', 'v0.42.0\n');
      pin(ctx, `v0.41.0@${D_NEW}`);
      await setup(ctx, { check: true }, fakes());
      expect(docker).toEqual([]);
      expect(w.printed).toContain('    注: heptascope: repo の新しいバージョン v0.42.0。roster の留めはまだ v0.41.0（開発の docs の「heptascope を上げる時」で roster の .heptascope-version を上げてから）');
      expect(w.printed.join('\n')).not.toContain('バージョンを上げる手順');
    });

    test('留めより新しいバージョンで動いていれば、下げる 1 行を出さず注だけ', async () => {
      const { w, ctx } = hepta('v0.42.0', 'v0.42.0\n');
      pin(ctx, `v0.41.0@${D_NEW}`);
      await setup(ctx, { check: true }, fakes());
      expect(w.printed).toContain('    注: heptascope: roster の留め（v0.41.0）より新しいバージョン v0.42.0 で動いている。roster の留めを上げるのが先か見る。下げるなら運用の docs の heptascope の「戻す」を読む（下げる手順は出さない）');
      expect(w.printed.join('\n')).not.toContain('container run');
    });
  });

  describe('バージョンの file を持つ環境（glossary-view）', () => {
    const pin = (ctx: Context, text: string): void => writeFileSync(join(ctx.root, '.glossary-view-version'), `${text}\n`);
    const ENV = ['GLOSSARY_VIEW_LISTEN=0.0.0.0:8821', 'GLOSSARY_VIEW_UPSTREAM_URL=http://glossary-server.box:8080', PATH];
    const view = (running: string, tags: string): ReturnType<typeof declaredUp> => declaredUp({ env: 'glossary-view', name: 'glossary-view', running, tags, c: configuration('glossary-view', `ghcr.io/uraitakahito/glossary-view:${running}`, ENV), image: imageOf('glossary-view', running, ['GLOSSARY_VIEW_LISTEN=0.0.0.0:8821', PATH]) });

    test('動いているバージョンが留めより古ければ、留めのバージョンと digest で 1 行を出し、registry を読まない', async () => {
      const { w, ctx, docker } = view('v0.1.0', 'v0.2.0\n');
      pin(ctx, `v0.2.0@${D_NEW}`);
      await setup(ctx, { check: true }, fakes());
      expect(docker).toEqual([]);
      const out = steps(w);
      expect(out).toContain('  1. glossary-view  v0.1.0 → v0.2.0');
      expect(out).toContain('     実行する人: DevOps Engineer メンバー（container の行の頭に roster infra run glossary-view -- を付けて打つ。TPM メンバーに頼む）');
      expect(out).toContain('     手順: https://uraitakahito.github.io/roster/operations/ の「用語集の画面（glossary-view）」の「バージョンを上げる」');
      expect(out).toContain('     先に確かめる: glossary-server が、上げる先の glossary-view に要るバージョンより古くないか（glossary-view の CHANGELOG。古ければ glossary-server を先に上げる）');
      expect(out).toContain(`       container run -d --name glossary-view -p 127.0.0.1:8821:8821 -m 200M -c 1 -e GLOSSARY_VIEW_UPSTREAM_URL=http://glossary-server.box:8080 ghcr.io/uraitakahito/glossary-view:v0.2.0@${D_NEW}`);
      expect(out.join('\n')).toContain('この repo の .glossary-view-version を前のバージョンに戻す PR を先に入れてから');
    });

    test('repo の tag が留めより新しければ、留めを先に上げる注だけ（留めと同じバージョンで動いている時）', async () => {
      const { w, ctx, docker } = view('v0.2.0', 'v0.3.0\n');
      pin(ctx, `v0.2.0@${D_NEW}`);
      await setup(ctx, { check: true }, fakes());
      expect(docker).toEqual([]);
      expect(w.printed).toContain('    注: glossary-view: repo の新しいバージョン v0.3.0。roster の留めはまだ v0.2.0（開発の docs の「glossary-view を上げる時」で roster の .glossary-view-version を上げてから）');
      expect(w.printed.join('\n')).not.toContain('バージョンを上げる手順');
    });
  });
});

describe('roster setup: 基盤の container の守りの宣言を、組織の設定に書く（local-13 の段 4）', () => {
  /** 宣言の無い 1 班の形（project の設定に castlist だけ）。root に、roster の repo の設定と同梱の宣言を写す。 */
  function bareWorld(m: Machine = PRESENT, config: Record<string, unknown> = { castlist: CASTLIST }): { w: World, ctx: Context } {
    const { w, ctx } = setupWorld(m, { config, bare: true });
    mkdirSync(join(ctx.root, '.claude', 'roles'), { recursive: true });
    copyFileSync(join(repo, '.claude', 'roles', 'config.jsonc'), join(ctx.root, '.claude', 'roles', 'config.jsonc'));
    mkdirSync(join(ctx.root, 'cli'), { recursive: true });
    copyFileSync(join(repo, 'cli', 'shared-infra.jsonc'), join(ctx.root, 'cli', 'shared-infra.jsonc'));
    w.answers.set(`git -C ${ctx.root} rev-parse HEAD`, ok('0123456789abcdef0123456789abcdef01234567\n'));
    return { w, ctx };
  }
  const file = (ctx: Context): string => rolesConfigFile(ctx.project);
  const adopted = (ctx: Context): InfraChange[] => ctx.state.lines<InfraChange>(ORG_CHANGES).filter(r => r.kind === 'adopt');

  test('同梱の宣言は、roster の repo の設定と合わせて SETUP_INFRA の名をちょうど覆う（どの名も一方だけ）', () => {
    const own = (rawConfig(join(repo, '.claude', 'roles', 'config.jsonc')).infra ?? {}) as Record<string, unknown>;
    const bundled = Object.keys(readRolesConfig(join(repo, 'cli', 'shared-infra.jsonc')).infra);
    const shared = SETUP_INFRA as readonly string[];
    expect(bundled.filter(n => own[n] !== undefined)).toEqual([]);
    expect(bundled.filter(n => !shared.includes(n))).toEqual([]);
    expect(shared.filter(n => own[n] === undefined && !bundled.includes(n))).toEqual([]);
  });

  test('--check は無い名を出して 10 で終わり、設定を書かない', async () => {
    const { w, ctx } = bareWorld();
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    const text = w.printed.join('\n');
    expect(text).toContain(`宣言. 基盤の container の守り（組織の設定）: 無い名を書く（${file(ctx)}）: ${SETUP_INFRA.join('・')}`);
    expect(text).toContain('作る・起動する物がある');
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
    expect(adopted(ctx)).toEqual([]);
  });

  test('y で無い名を書き（adopt の道: 記録の行と書く前の控え）、2 度目は聞かずに書かない', async () => {
    const { w, ctx } = bareWorld();
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.asked).toEqual(['上の「書く」を書きますか [y/N] ']);
    expect(w.printed).toContain(`    書く: 組織の設定に ${SETUP_INFRA.join('・')} の守りの宣言`);
    const written = readRolesConfig(file(ctx)).infra;
    expect(Object.keys(written).sort()).toEqual([...SETUP_INFRA].sort());
    expect(written.castlist?.guard).toBe('human-only');
    expect(readRolesConfig(file(ctx)).castlist).toBe(CASTLIST);
    const [row] = adopted(ctx);
    expect(row?.from).toContain('roster の同梱の宣言');
    expect(row?.commit).toBe('0123456789abcdef0123456789abcdef01234567');
    expect(row?.note).toContain('roster setup');
    expect(existsSync(join(ctx.state.dir, 'infra-history', row?.history ?? 'x', 'config.jsonc'))).toBe(true);
    expect(changes(w)).toEqual([]);
    // 2 度目: 全て在るので、行も問いも無い。
    const again = await setup(ctx, { check: false }, fakes());
    expect(again.status).toBe(0);
    expect(adopted(ctx)).toHaveLength(1);
  });

  test('作る物と一緒なら、作る前に書く（問いは 1 度）', async () => {
    const { w, ctx } = bareWorld({ system: 'running', domains: [] });
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.asked).toHaveLength(1);
    expect(f.asked[0]).toMatch(/^上の「書く」を書き、上の「/);
    const wrote = w.printed.findIndex(l => l.startsWith('取り込んだ（足すだけ）'));
    const firstRun = w.printed.findIndex(l => l.startsWith('$ '));
    expect(wrote).toBeGreaterThanOrEqual(0);
    expect(wrote).toBeLessThan(firstRun);
  });

  test('N なら書かない', async () => {
    const { ctx } = bareWorld();
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: false }, fakes('n'));
    expect(r.status).toBe(1);
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
  });

  test('在る名は書き替えない（無い名だけを書く）', async () => {
    const own = { guard: 'human-only', match: ['container stop castlist.box', 'この班で足した項'] };
    const { ctx } = bareWorld(PRESENT, { castlist: CASTLIST, infra: { castlist: own } });
    await setup(ctx, { check: false }, fakes());
    const written = readRolesConfig(file(ctx)).infra;
    expect(written.castlist?.match).toEqual(own.match);
    expect(Object.keys(written).sort()).toEqual([...SETUP_INFRA].sort());
  });

  test('1 班の形で setup → 手で減らす: 控えが守りを残す（plan-5 の 1 班の形）', async () => {
    const { ctx } = bareWorld();
    await setup(ctx, { check: false }, fakes());
    const raw = rawConfig(file(ctx)) as { infra: Record<string, unknown> };
    delete raw.infra.nats;
    writeFileSync(file(ctx), JSON.stringify(raw));
    const reread = createContext({ ...ctx.env, ROSTER_STATE: ctx.state.dir }, ctx.project);
    expect(reread.config.infra.nats?.match).toContain('container stop roster-nats');
  });

  test('組織の形でも書く（roster infra adopt は組織の形の HUMAN の terminal を断るが、setup の基盤の名だけは例外。review-11 の提案 1）', async () => {
    // 班の folder で打つ HUMAN の terminal: 組織の守りの層は隣の組織の folder（状態の folder も組織の物）。
    const { ctx: team } = bareWorld();
    const org = join(team.project, '..', 'engineering');
    mkdirSync(join(org, '.claude', 'roles'), { recursive: true });
    writeFileSync(rolesConfigFile(org), JSON.stringify({ castlist: CASTLIST, org: true, transport: 'file' }));
    const dir = orgStateDir(org, { ...team.env, ROSTER_STATE: undefined });
    mkdirSync(dir, { recursive: true });
    const ctx: Context = { ...team, state: new State(dir), config: { ...team.config, orgInfra: { project: org, notes: [] } } };
    expect(() => infraAdopt(ctx, ['nats'], { from: ctx.root, note: 'x' })).toThrow(/DevOps Engineer メンバーだけ/);
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(Object.keys(readRolesConfig(rolesConfigFile(org)).infra).sort()).toEqual([...SETUP_INFRA].sort());
    expect(readRolesConfig(file(team)).infra).toEqual({});
    expect(adopted(ctx)).toHaveLength(1);
  });

  test('組織を決められない時（状態の folder が project の物でない）は、行を出さず書かない', async () => {
    const { w, ctx } = bareWorld();
    const other = realpathSync(mkdtempSync(join(tmpdir(), 'roster-setup-other-')));
    const r = await setup({ ...ctx, state: new State(other) }, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed.join('\n')).not.toContain('宣言. 基盤の container の守り');
  });
});

describe('roster setup: clone の宣言の、組織の守りに足りない守りの欄を書く（local-27 の段 3）', () => {
  const APP = { guard: 'tpm', match: ['--name app.box', 'container stop app.box'], start: ['app.box'], healthz: 'http://127.0.0.1:8899/healthz' };
  /** 1 班の形（基盤の宣言は在る）の project の直下に clone app を置く。clean なら、既定の branch に居て変更も push していない commit も無い。 */
  function cloneWorld(options: { clean?: boolean, own?: Record<string, unknown>, app?: Record<string, unknown> } = {}): { w: World, ctx: Context, dir: string } {
    const made = setupWorld(PRESENT, { config: { castlist: CASTLIST, infra: options.own ?? {} } });
    const dir = join(made.ctx.project, 'app');
    mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
    writeFileSync(rolesConfigFile(dir), JSON.stringify({ infra: { app: options.app ?? APP }, mcp: { tool: { deny: ['delete_thing'] } } }));
    const a = made.w.answers;
    if (options.clean !== false) {
      a.set(`git -C ${dir} symbolic-ref --short refs/remotes/origin/HEAD`, ok('origin/main\n'));
      a.set(`git -C ${dir} rev-parse --abbrev-ref HEAD`, ok('main\n'));
      a.set(`git -C ${dir} status --porcelain`, ok(''));
    }
    mkdirSync(made.ctx.state.dir, { recursive: true });
    const config = createContext({ ...made.ctx.env, ROSTER_STATE: made.ctx.state.dir }, made.ctx.project).config;
    return { w: made.w, ctx: { ...made.ctx, config }, dir };
  }
  const file = (ctx: Context): string => rolesConfigFile(ctx.project);
  const adopted = (ctx: Context): InfraChange[] => ctx.state.lines<InfraChange>(ORG_CHANGES).filter(r => r.kind === 'adopt');

  test('--check は一覧の頭に ⚠ の行と clone・環境ごとの注を出し、10 で終わって書かない。終わりの文にも ⚠ と運びの欄の 1 行', async () => {
    const { w, ctx, dir } = cloneWorld();
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    const at = w.printed.findIndex(l => l.startsWith('⚠ 守りが効いていない宣言: '));
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(w.printed.findIndex(l => l.startsWith('0. Apple Container')));
    expect(w.printed[at]).toBe(`⚠ 守りが効いていない宣言: 3 件（clone の設定にだけ在り、${file(ctx)} に無い。roster は clone の infra を守りに読まない）`);
    expect(w.printed).toContain(`    注: ${dir}: app（match 2 項）・mcp.tool（deny・protect 1 項）`);
    expect(r.lines).toContain('⚠ 守りが効いていない宣言: 3 件（上の「⚠ 守りが効いていない宣言」の注。y で書く。）');
    expect(r.lines).toContain('起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境: app（段 9 では起動しない。roster が起きた後に、持ち主の DevOps Engineer メンバーが roster infra adopt で取り込む）');
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
    expect(adopted(ctx)).toEqual([]);
  });

  test('y で守りの欄だけを足す（運びの欄は書かない・mcp の deny も足す・記録の行と書く前の控え）。2 度目は行を出さない', async () => {
    const { w, ctx, dir } = cloneWorld();
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.asked).toEqual(['上の「書く」を書きますか [y/N] ']);
    expect(w.printed).toContain(`    書く: 組織の設定に ${dir} の app・mcp.tool の守りの欄`);
    const written = readRolesConfig(file(ctx));
    expect(written.infra.app).toEqual({ guard: 'tpm', match: APP.match });
    expect(rawConfig(file(ctx)).mcp).toEqual({ tool: { deny: ['delete_thing'] } });
    const [row] = adopted(ctx);
    expect(row?.from).toBe(realpathSync(dir));
    expect(row?.note).toContain('運びの欄は書かない');
    expect(existsSync(join(ctx.state.dir, 'infra-history', row?.history ?? 'x', 'config.jsonc'))).toBe(true);
    // 書いた後は、⚠ は出さず、運びの欄の 1 行だけが残る。
    expect(r.lines.some(l => l.startsWith('⚠ '))).toBe(false);
    expect(r.lines).toContain('起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境: app（段 9 では起動しない。roster が起きた後に、持ち主の DevOps Engineer メンバーが roster infra adopt で取り込む）');
    expect(changes(w)).toEqual([]);
    // 2 度目: 足りない守りは無いので、⚠ の行も問いも無い（運びの欄の 1 行は残る）。
    const f2 = fakes();
    const again = await setup({ ...ctx, config: createContext({ ...ctx.env, ROSTER_STATE: ctx.state.dir }, ctx.project).config }, { check: false }, f2);
    expect(again.status).toBe(0);
    expect(f2.asked).toEqual([]);
    expect(adopted(ctx)).toHaveLength(1);
    expect(again.lines).toContain('起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境: app（段 9 では起動しない。roster が起きた後に、持ち主の DevOps Engineer メンバーが roster infra adopt で取り込む）');
  });

  test('組織に在る環境は、match を足し手続きを厳しい方に寄せ、運びの欄は組織の物のまま', async () => {
    const own = { app: { guard: 'tpm', match: ['--name app.box'], start: ['app-old.box'], healthz: 'http://127.0.0.1:8898/healthz' } };
    const { ctx } = cloneWorld({ own, app: { ...APP, guard: 'human-only' } });
    await setup(ctx, { check: false }, fakes());
    expect(readRolesConfig(file(ctx)).infra.app).toEqual({ guard: 'human-only', match: [...APP.match], start: ['app-old.box'], healthz: 'http://127.0.0.1:8898/healthz' });
  });

  test('N なら書かず、終わりの文に ⚠ を出す', async () => {
    const { ctx } = cloneWorld();
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: false }, fakes('n'));
    expect(r.status).toBe(1);
    expect(r.lines[0]).toBe('何も実行していない');
    expect(r.lines).toContain('⚠ 守りが効いていない宣言: 3 件（上の「⚠ 守りが効いていない宣言」の注。y で書く。）');
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
  });

  test.each([
    ['既定の branch を読めない', (w: World, dir: string) => w.answers.set(`git -C ${dir} symbolic-ref --short refs/remotes/origin/HEAD`, { status: 1, stdout: '', stderr: 'fatal: ref refs/remotes/origin/HEAD is not a symbolic ref' }), '既定の branch を読めない'],
    ['既定の branch でない', (w: World, dir: string) => w.answers.set(`git -C ${dir} rev-parse --abbrev-ref HEAD`, ok('topic\n')), '既定の branch（main）でない（今 topic）'],
    ['commit していない変更', (w: World, dir: string) => w.answers.set(`git -C ${dir} status --porcelain`, ok(' M .claude/roles/config.jsonc\n')), 'commit していない変更がある'],
    ['push していない commit', (w: World, dir: string) => w.answers.set(`git -C ${dir} merge-base --is-ancestor HEAD origin/main`, { status: 1, stdout: '', stderr: '' }), 'origin/main に無い commit がある（push していない）'],
  ] as const)('clean でない clone（%s）からは書かず、⚠ だけを出す（--check は書く物が無いので 0）', async (_, spoil, why) => {
    const { w, ctx, dir } = cloneWorld();
    spoil(w, dir);
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed.find(l => l.startsWith(`    注: ${dir}: `))).toContain(`書かない: ${why}`);
    expect(r.lines.find(l => l.startsWith('⚠ 守りが効いていない宣言: 3 件'))).toContain('書かない clone の物は');
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
    // y の道でも書かない（問いも無い）。
    const f = fakes();
    expect((await setup(ctx, { check: false }, f)).status).toBe(0);
    expect(f.asked).toEqual([]);
    expect(adopted(ctx)).toEqual([]);
  });

  test('組織の形: 班の設定の宣言は数えず、clone の守りの欄は組織の設定に書き、班の設定は替えない（review-7 の指摘 2）', async () => {
    const own = { team: { guard: 'tpm', match: ['container stop team.box'] } };
    const { w, ctx: made, dir } = cloneWorld({ own });
    // 班の folder で打つ HUMAN の terminal: 組織の守りの層は隣の組織の folder（基盤の宣言は在る。班の宣言 team は組織に無い）。
    const org = join(made.project, '..', 'engineering');
    mkdirSync(join(org, '.claude', 'roles'), { recursive: true });
    const infra = { ...(rawConfig(file(made)).infra ?? {}) } as Record<string, unknown>;
    delete infra.team;
    writeFileSync(rolesConfigFile(org), JSON.stringify({ castlist: CASTLIST, org: true, transport: 'file', infra }));
    const state = orgStateDir(org, { ...made.env, ROSTER_STATE: undefined });
    mkdirSync(state, { recursive: true });
    const ctx: Context = { ...made, state: new State(state), config: { ...made.config, orgInfra: { project: org, notes: [] } } };
    const team = readFileSync(file(ctx), 'utf8');
    const checked = await setup(ctx, { check: true }, fakes());
    expect(checked.status).toBe(10);
    expect(w.printed).toContain(`⚠ 守りが効いていない宣言: 3 件（clone の設定にだけ在り、${rolesConfigFile(org)} に無い。roster は clone の infra を守りに読まない）`);
    expect(w.printed.join('\n')).not.toContain('team（match');
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(readRolesConfig(rolesConfigFile(org)).infra.app).toEqual({ guard: 'tpm', match: APP.match });
    expect(readRolesConfig(rolesConfigFile(org)).infra.team).toBeUndefined();
    expect(readFileSync(file(ctx), 'utf8')).toBe(team);
    expect(adopted(ctx).map(row => row.from)).toEqual([realpathSync(dir)]);
  });

  test('clone の宣言が組織の守りと同じなら、⚠ の行を出さない', async () => {
    // 運びの欄の無い宣言（段 9 の起こしと確かめに当てない）。組織と同じ守りなら、足りない物は無い。
    const app = { guard: 'tpm', match: APP.match };
    const { w, ctx } = cloneWorld({ own: { app }, app });
    writeFileSync(rolesConfigFile(join(ctx.project, 'app')), JSON.stringify({ infra: { app } }));
    const fresh = { ...ctx, config: createContext({ ...ctx.env, ROSTER_STATE: ctx.state.dir }, ctx.project).config };
    const r = await setup(fresh, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed.join('\n')).not.toContain('⚠ 守りが効いていない宣言');
    expect(r.lines.join('\n')).not.toContain('起動の設定（start・healthz・ready・version）をまだ取り込んでいない環境');
  });
});

describe('roster setup: four-keys には名指した環境の起こし直しだけを送る（local-27 の段 B）', () => {
  /** local-issues の container だけが無い機械（段 8 が ghcr の image を container run -d で作る）。 */
  const noIssues: Machine = { ...PRESENT, containers: Object.fromEntries(Object.entries(PRESENT.containers ?? {}).filter(([name]) => name !== 'local-issues.box')) };

  test('名指していない基盤（段 8 の local-issues）の作る 1 行は送らず、1 行を出す', async () => {
    const url = await deadUrl();
    const { w, ctx } = setupWorld(noIssues, { config: { 'castlist': CASTLIST, 'four-keys': { url, envs: ['heptascope'] } } });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w).some(c => c.startsWith('container run -d --name local-issues.box'))).toBe(true);
    expect(w.printed).toContain(`  four-keys に送らない: local-issues は four-keys の envs に無い（${rolesConfigFile(ctx.project)}。送るなら名を足し、roster four-keys backfill で後から送れる）`);
    expect(ctx.state.list('four-keys-outbox')).toEqual([]);
  });

  test('名指した基盤は今どおり送る（four-keys が応えなければ溜める）', async () => {
    const url = await deadUrl();
    const { w, ctx } = setupWorld(noIssues, { config: { 'castlist': CASTLIST, 'four-keys': { url, envs: ['local-issues'] } } });
    expect((await setup(ctx, { check: false }, fakes())).status).toBe(0);
    expect(w.printed.some(l => l.includes('four-keys に起こし直しを送れなかった'))).toBe(true);
    expect(ctx.state.list('four-keys-outbox')).toHaveLength(1);
  });

  test('--check は、URL だけで送る環境を名指していなければ注を出す（名指せば出さない・止めない）', async () => {
    const only = setupWorld(PRESENT, { config: { 'castlist': CASTLIST, 'four-keys': 'http://127.0.0.1:8807' } });
    const r = await setup(only.ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(r.lines).toContain(`注: four-keys の URL はあるが、送る環境を名指していないので、起こし直しを送らない（${rolesConfigFile(only.ctx.project)} の four-keys を { "url": …, "envs": [ … ] } の形にする）`);
    const named = setupWorld(PRESENT, { config: { 'castlist': CASTLIST, 'four-keys': { url: 'http://127.0.0.1:8807', envs: ['heptascope'] } } });
    expect((await setup(named.ctx, { check: true }, fakes())).lines.join('\n')).not.toContain('送る環境を名指していない');
  });
});

describe('roster setup: 画面の宣言を組織の設定に書き、段 9 に並べる（local-113）', () => {
  const bundledFile = join(repo, 'cli', 'screen-infra.jsonc');
  const screens = readRolesConfig(bundledFile).infra;
  const file = (ctx: Context): string => rolesConfigFile(ctx.project);
  const adopted = (ctx: Context): InfraChange[] => ctx.state.lines<InfraChange>(ORG_CHANGES).filter(r => r.kind === 'adopt');
  const TITLE = '宣言. 画面の宣言（組織の設定）';

  /** 基盤の宣言は在る 1 班の形の root に、同梱の画面の宣言を写す。states は画面の container の様子（書かない名は、無い）。 */
  function screenWorld(states: Record<string, 'running' | 'stopped'> = {}, options: { m?: Machine, infra?: Record<string, unknown> } = {}): { w: World, ctx: Context } {
    const { w, ctx } = setupWorld(options.m ?? PRESENT, { config: { castlist: CASTLIST, infra: options.infra ?? {} } });
    mkdirSync(join(ctx.root, 'cli'), { recursive: true });
    copyFileSync(bundledFile, join(ctx.root, 'cli', 'screen-infra.jsonc'));
    w.answers.set(`git -C ${ctx.root} rev-parse HEAD`, ok('0123456789abcdef0123456789abcdef01234567\n'));
    for (const e of Object.values(screens)) {
      for (const name of e.start ?? []) {
        const state = states[name];
        w.answers.set(`container inspect ${name}`, state === undefined ? noContainer(name) : box(name, state, `ghcr.io/uraitakahito/${name}:v0.1.0`));
      }
    }
    return { w, ctx };
  }

  test('同梱の画面の宣言は SCREEN_INFRA の名をちょうど覆い、どの名も start・healthz を持ち、version（repo も）は machine-metrics のほかが持ち、owner を持たない', () => {
    expect(Object.keys(screens).sort()).toEqual([...SCREEN_INFRA].sort());
    for (const [name, e] of Object.entries(screens)) {
      expect(e.start, name).toBeDefined();
      expect(e.healthz, name).toBeDefined();
      // machine-metrics は元の repo が version を書かない（公式の Prometheus の image で動かす。AI-143）。
      expect(e.version?.github, name).toBe(name === 'machine-metrics' ? undefined : `uraitakahito/${name}`);
      expect(e.owner, name).toBeUndefined();
    }
  });

  test('OPTIONAL_SHARED_INFRA とは揃えない（片方だけに在る名は、決めたとおり）', () => {
    const optional = OPTIONAL_SHARED_INFRA as readonly string[];
    const screen = SCREEN_INFRA as readonly string[];
    expect(optional.filter(n => !screen.includes(n)).sort()).toEqual(['authzdesk', 'local-issues']);
    expect(screen.filter(n => !optional.includes(n)).sort()).toEqual(['glossary-server', 'glossary-view', 'machine-metrics', 'machine-metrics-view', 'resource-scheduler', 'resource-scheduler-view']);
  });

  test('--check: 組織の設定に無い画面は宣言の行と段 9 に出て（無い・作る手順の URL）、段 10 は確かめず、10 で終わって書かない', async () => {
    const { w, ctx } = screenWorld({ 'token-usage-view': 'running' });
    const before = readFileSync(file(ctx), 'utf8');
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    const text = w.printed.join('\n');
    expect(text).toContain(`${TITLE}: 無い名と start の無い名を書く（${file(ctx)}）: ${Object.keys(screens).join('・')}`);
    expect(w.printed).toContain('9. 設定が宣言した container（heptascope）: 無い（setup は作らない）');
    expect(w.printed).toContain('    注: 無い: heptascope。作る手順: https://uraitakahito.github.io/heptascope/run.html（宣言: heptascope）。この環境は起こさない');
    expect(w.printed).toContain('    注: roster start の後に、DevOps Engineer メンバーが作る');
    expect(w.printed).toContain('9. 設定が宣言した container（token-usage-view）: 在る（動いている）');
    expect(r.lines).toContain('    確かめていない: heptascope（setup が起こさない環境。上の段 9 の注）');
    // machine-metrics の 2 つも並ぶ（AI-143）。version を書かない machine-metrics は、作る手順を repo の docs の「動かす」で指す。
    expect(w.printed).toContain('9. 設定が宣言した container（machine-metrics）: 無い（setup は作らない）');
    expect(w.printed).toContain('    注: 無い: machine-metrics.box。宣言した repo の docs の「動かす」で作る（宣言: machine-metrics）。この環境は起こさない');
    expect(w.printed).toContain('9. 設定が宣言した container（machine-metrics-view）: 無い（setup は作らない）');
    expect(w.printed).toContain('    注: 無い: machine-metrics-view。作る手順: https://uraitakahito.github.io/machine-metrics-view/run.html（宣言: machine-metrics-view）。この環境は起こさない');
    expect(r.lines.at(-1)).toMatch(/^宣言した container で無い物がある（setup は作らない。上の注）: actions-stopwatch・four-keys・.*heptascope.*。roster start の後に/);
    expect(readFileSync(file(ctx), 'utf8')).toBe(before);
    expect(adopted(ctx)).toEqual([]);
  });

  test('y で書く: 無い名は全ての欄、start の無い名は起動の設定の欄を足し（守りは足すだけ）、start の在る名は替えない。2 度目は行を出さない', async () => {
    const guardOnly = { guard: 'tpm', match: ['この組織で足した項'] };
    const own = { guard: 'tpm', match: ['--name heptascope'], start: ['heptascope'], healthz: 'http://127.0.0.1:9999/healthz' };
    const { w, ctx } = screenWorld({}, { infra: { 'glossary-view': guardOnly, 'heptascope': own } });
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.asked).toEqual(['上の「書く」を書きますか [y/N] ']);
    const names = Object.keys(screens).filter(n => n !== 'heptascope');
    expect(w.printed).toContain(`    書く: 組織の設定に ${names.join('・')} の画面の宣言`);
    const written = readRolesConfig(file(ctx)).infra;
    expect(written.heptascope?.healthz).toBe('http://127.0.0.1:9999/healthz');
    expect(written['glossary-view']?.match).toEqual([...new Set([...guardOnly.match, ...screens['glossary-view']?.match ?? []])]);
    expect(written['glossary-view']?.start).toEqual(['glossary-view']);
    expect(written['token-usage-view']?.version?.github).toBe('uraitakahito/token-usage-view');
    expect(written['token-usage-view']?.owner).toBeUndefined();
    const [row] = adopted(ctx).filter(a => (a.from ?? '').includes('画面の宣言'));
    expect(row?.note).toContain('roster setup');
    expect(existsSync(join(ctx.state.dir, 'infra-history', row?.history ?? 'x', 'config.jsonc'))).toBe(true);
    const printed = w.printed.length;
    const again = await setup(ctx, { check: true }, fakes());
    expect(w.printed.slice(printed).join('\n')).not.toContain(`${TITLE}:`);
    expect(again.status).toBe(0);
  });

  test('container system が止まっている → y で宣言を書いて起こす → 2 回目の一覧に画面が段 9 に並び、終わりの文が無い画面を名指す（review-1 の指摘 1）', async () => {
    const { w, ctx } = screenWorld({}, { m: { ...PRESENT, system: 'stopped' } });
    const f = fakes();
    f.tty = (cmd, args) => {
      f.ttyCalls.push([cmd, ...args]);
      if (args.join(' ') === 'system start') w.answers.set('container system status', ok('FIELD               VALUE\nstatus              running\n'));
      return 0;
    };
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    // 1 回目の一覧（container system が止まっている）で宣言の行が出て、y で書いた後の 2 回目の一覧に画面が並ぶ。
    expect(w.printed.findIndex(l => l.startsWith(`${TITLE}:`))).toBeLessThan(w.printed.indexOf('9. 設定が宣言した container（heptascope）: 無い（setup は作らない）'));
    expect(w.printed).toContain('9. 設定が宣言した container（heptascope）: 無い（setup は作らない）');
    // y の道の段 10 は、無い物のある環境を確かめずに飛ばし（今の決まり）、終わりの文が名指す。
    expect(r.lines.some(l => /^宣言した container で無い物がある（.*）: .*heptascope/.test(l))).toBe(true);
  });

  test('clone に画面の宣言が在り組織に無い時、「⚠ 守りが効いていない宣言」に出さず、画面の宣言の行だけに出す（review-1 の指摘 3）', async () => {
    const { w, ctx } = screenWorld();
    const dir = join(ctx.project, 'heptascope');
    mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
    writeFileSync(rolesConfigFile(dir), JSON.stringify({ infra: { heptascope: screens.heptascope === undefined ? {} : { guard: 'tpm', match: screens.heptascope.match, start: ['heptascope'] } } }));
    w.answers.set(`git -C ${dir} symbolic-ref --short refs/remotes/origin/HEAD`, ok('origin/main\n'));
    w.answers.set(`git -C ${dir} rev-parse --abbrev-ref HEAD`, ok('main\n'));
    w.answers.set(`git -C ${dir} status --porcelain`, ok(''));
    mkdirSync(ctx.state.dir, { recursive: true });
    const config = createContext({ ...ctx.env, ROSTER_STATE: ctx.state.dir }, ctx.project).config;
    const r = await setup({ ...ctx, config }, { check: true }, fakes());
    const text = [...w.printed, ...r.lines].join('\n');
    expect(text).toContain(`${TITLE}: 無い名と start の無い名を書く`);
    expect(text).not.toMatch(/^⚠ 守りが効いていない宣言: /m);
    expect(text).not.toContain('をまだ取り込んでいない環境');
  });

  test('同梱の file が無ければ（roster の repo の外の root）、画面の行も段 9 の重ねも出さない', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(w.printed.join('\n')).not.toContain(TITLE);
  });
});
