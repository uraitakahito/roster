// roster setup（新しい機械の準備。t-85wv の plan-4）。外の命令は偽物（world の answers）で、本物の container・DNS には触らない。
// container の出力は、この機械の Apple Container 1.7.1 で取った本物の形（2026-12-03）。
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { PassThrough } from 'node:stream';
import { askFrom, DNS_CREATE, serviceRuns, setup, type SetupDeps } from '../src/commands/setup.ts';
import type { Context } from '../src/context.ts';
import type { ExecResult } from '../src/exec.ts';
import { pinnedImage, type PinnedName } from '../src/images.ts';
import { world, type World } from './helpers.ts';

const CASTLIST = 'http://127.0.0.1:8802';
const repo = join(import.meta.dirname, '..', '..');

/** 試験用の roster の repo（版の file だけを写す）。worktree なら .git を file にする。 */
function fakeRoot(worktree = false): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-setup-root-')));
  for (const name of ['castlist', 'artifact-shelf', 'pagetray', 'callboard', 'nats']) copyFileSync(join(repo, `.${name}-version`), join(root, `.${name}-version`));
  if (worktree) writeFileSync(join(root, '.git'), 'gitdir: /x/.git/worktrees/y\n');
  else mkdirSync(join(root, '.git'));
  return root;
}

const ok = (stdout: string): ExecResult => ({ status: 0, stdout, stderr: '' });
const box = (name: string, state: 'running' | 'stopped', reference: string): ExecResult => ok(JSON.stringify([{ configuration: { id: name, image: { reference } }, id: name, status: { state } }]));
const noContainer = (name: string): ExecResult => ({ status: 1, stdout: '', stderr: `Error: container not found: ${name}` });
const noVolume = (name: string): ExecResult => ({ status: 1, stdout: '', stderr: `Error: volume not found: ${name}` });

const CONTAINERS = ['castlist.box', 'castlist', 'roster-nats', 'artifact-shelf.box', 'pagetray.box', 'pagetray', 'callboard'];
const VOLUMES = ['castlist-data-v1', 'roster-nats-data', 'artifact-shelf-data-v1', 'pagetray-data-v2'];
const REFS: Record<string, string> = {
  'castlist.box': 'ghcr.io/uraitakahito/castlist:v2.2.2',
  'roster-nats': 'nats:2.15.3',
  'artifact-shelf.box': 'ghcr.io/uraitakahito/artifact-shelf:v1.0.0',
  'pagetray.box': 'ghcr.io/uraitakahito/pagetray:v3.0.0',
  'callboard': 'ghcr.io/uraitakahito/callboard:v1.12.0',
};

/** 機械の様子。containers は名 → 状態（無い名は、無い）。 */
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
  containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'pagetray.box': 'running', 'callboard': 'running' },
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
      : url.endsWith(':8803/')
        ? { status: 200, body: '<p>つながっています 版 2.2.2</p><p>つながっています 版 1.0.0</p><p>つながっています 版 3.0.0</p>' }
        : { status: 200, body: '{"status":"ok"}' }),
  };
}

function setupWorld(m: Machine, options: { worktree?: boolean, config?: Record<string, unknown>, env?: NodeJS.ProcessEnv } = {}): { w: World, ctx: Context } {
  const w = world(options.config ?? { castlist: CASTLIST }, options.env ?? {});
  machine(w, m);
  return { w, ctx: { ...w.tpm, root: fakeRoot(options.worktree) } };
}

/** 変える命令（見るだけの inspect・list・status・--version のほか）。 */
const changes = (w: World): string[] => w.calls.filter(c => c.cmd === 'container' && !['inspect', '--version'].includes(c.args[0] ?? '') && !(c.args[0] === 'volume' && c.args[1] === 'inspect') && !(c.args[0] === 'system' && ['status', 'dns'].includes(c.args[1] ?? ''))).map(c => [c.cmd, ...c.args].join(' '));

const infraLines = (ctx: Context): Array<Record<string, unknown>> => {
  try {
    return readFileSync(join(ctx.state.dir, 'infra.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l) as Record<string, unknown>);
  }
  catch {
    return [];
  }
};

describe('roster setup: 今の機械（みな在って動いている）', () => {
  test('何も打たず、[y/N] も sudo も聞かず、確かめが通って 0', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(f.ttyCalls).toEqual([]);
    expect(f.asked).toEqual([]);
    expect(r.lines.at(-1)).toBe('みな在ります。何も打っていません');
    expect(w.printed).toContain('2. DNS の domain box: 在る');
  });

  test('--check も同じく 0（見るだけ）', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
  });

  test('版が違う物は「版が違う」と出すだけで、上げない', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    w.answers.set('container inspect callboard', box('callboard', 'running', 'ghcr.io/uraitakahito/callboard:v1.9.0'));
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual([]);
    expect(w.printed.join('\n')).toMatch(/版が違う（今 ghcr\.io\/uraitakahito\/callboard:v1\.9\.0・roster は ghcr\.io\/uraitakahito\/callboard:v1\.12\.0@sha256:/);
  });

  test('digest で名指して動いている物（tag の無い参照）も、同じ版と読む', async () => {
    const { w, ctx } = setupWorld(PRESENT);
    const digest = pinnedImage(ctx.root, 'castlist').split('@')[1] ?? '';
    w.answers.set('container inspect castlist.box', box('castlist.box', 'running', `ghcr.io/uraitakahito/castlist@${digest}`));
    await setup(ctx, { check: true }, fakes());
    expect(w.printed.join('\n')).not.toContain('版が違う');
  });

  test('止まっている物は「止まっている（起こす）」と分け、DevOps の物には注を添えて聞く（N なら何も打たない）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { ...PRESENT.containers, 'artifact-shelf.box': 'stopped' } });
    const f = fakes('');
    const r = await setup(ctx, { check: false }, f);
    expect(w.printed).toContain('5. artifact-shelf（ページの置き場）: 止まっている（起こす）');
    expect(w.printed.join('\n')).toContain('DevOps Engineer 担当が手入れで止めているかもしれない');
    expect(f.asked).toHaveLength(1);
    expect(r).toEqual({ lines: ['何も打っていません'], status: 1 });
    expect(changes(w)).toEqual([]);
  });

  test('前の名の container だけが在れば「在る」と読み、新しい名で作らない（止まっていれば前の名で起こす）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'stopped', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'pagetray.box': 'running', 'callboard': 'running' } });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(0);
    expect(changes(w)).toEqual(['container start castlist']);
    const text = w.printed.join('\n');
    expect(text).toContain('前の名 castlist で動かしている');
    // castlist は Product Manager の物なので、infra.jsonl には残さない。
    expect(infraLines(ctx)).toEqual([]);
  });
});

describe('roster setup: 新しい機械', () => {
  test('box だけが無い: sudo の 1 行だけを、端末を渡して 1 度打つ', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, domains: ['waggle'] });
    const f = fakes();
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.ttyCalls).toEqual([['sudo', 'container', 'system', 'dns', 'create', 'box']]);
    expect(DNS_CREATE).toEqual(['sudo', 'container', 'system', 'dns', 'create', 'box']);
    expect(changes(w)).toEqual([]);
    expect(w.calls.some(c => c.cmd === 'sudo')).toBe(false);
    expect(w.printed.join('\n')).toContain('管理者のパスワードを聞きます');
  });

  test('みな無い: 順に作り（image は版と digest で名指す）、NATS・artifact-shelf・pagetray・callboard の手を via: setup で infra.jsonl に残す', async () => {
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
      'container volume create pagetray-data-v2',
      `container run -d --name pagetray.box -p 127.0.0.1:8806:8080 -v pagetray-data-v2:/data -m 200M -c 1 -e PAGETRAY_CASTLIST_URL=http://castlist.box:8080 ${img('pagetray')}`,
      `container run -d --name callboard -p 127.0.0.1:8803:8080 -m 200M -c 1 -e CALLBOARD_CASTLIST_URL=http://castlist.box:8080 -e CALLBOARD_ARTIFACT_SHELF_URL=http://artifact-shelf.box:8080 -e CALLBOARD_PAGETRAY_URL=http://pagetray.box:8080 -e CALLBOARD_EXCHANGES_SINCE=2026-11-20T12:00:00Z ${img('callboard')}`,
    ]);
    for (const n of ['castlist', 'artifact-shelf', 'pagetray', 'callboard', 'nats'] as const) expect(img(n)).toMatch(/:[0-9v.]+@sha256:[0-9a-f]{64}$/);
    const records = infraLines(ctx);
    expect(records.map(l => l.env)).toEqual(['nats', 'nats', 'artifact-shelf', 'artifact-shelf', 'pagetray', 'pagetray', 'callboard']);
    expect(records.every(l => l.via === 'setup' && l.status === 0 && l.role === undefined)).toBe(true);
    expect(r.lines.at(-1)).toBe('準備ができました。TPM 担当を起こせます（roster start）');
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

  test('container system が止まっていれば、起こしてから 2〜7 を見て、もう 1 度聞く', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, system: 'stopped', domains: [] });
    const f = fakes();
    f.tty = (cmd, args) => {
      f.ttyCalls.push([cmd, ...args]);
      if (args.join(' ') === 'system start') machine(w, { ...PRESENT, domains: [] });
      return 0;
    };
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(0);
    expect(f.ttyCalls).toEqual([['container', 'system', 'start'], [...DNS_CREATE]]);
    expect(f.asked).toHaveLength(2);
  });

  test('途中で落ちたら、後の手を打たずに 1 で止まる（打ち直せば、済んだ手は在るので飛ばす）', async () => {
    const { w, ctx } = setupWorld({ system: 'running', domains: ['box'], volumes: ['castlist-data-v1'], fails: [] });
    w.answers.set('container volume create roster-nats-data', { status: 1, stdout: '', stderr: 'Error: 落ちた' });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(r.lines[0]).toBe('落ちた（終了コード 1）: container volume create roster-nats-data');
    expect(r.lines.at(-1)).toContain('済んだ手は在るので飛ばします');
    const made = changes(w);
    expect(made.at(-1)).toBe('container volume create roster-nats-data');
    expect(made.some(c => c.includes('artifact-shelf') || c.includes('pagetray'))).toBe(false);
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

  test('確かめで callboard の入口が「つながっています」を 3 つ出さなければ 1（名で引けていない）', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    // castlist と pagetray には届くが、artifact-shelf に届かない（分けた後の入口は 3 節）。
    f.get = url => Promise.resolve(url.endsWith(':8803/') ? { status: 200, body: '<p>つながっています</p><p>届きません</p><p>つながっています</p>' } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: false }, f);
    expect(r.status).toBe(1);
    expect(r.lines.join('\n')).toContain('DNS の domain box');
  });
});

describe('roster setup: まだ分けていない機械（AI-59 の review-11）', () => {
  test('pagetray.box が 2.x で在り artifact-shelf.box が無ければ、何も作らずに止める（8801・8800 が重なるため）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'pagetray.box': 'running', 'callboard': 'running' }, volumes: ['castlist-data-v1', 'roster-nats-data'] });
    w.answers.set('container inspect pagetray.box', box('pagetray.box', 'running', 'ghcr.io/uraitakahito/pagetray:v2.1.1'));
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('この機械は、まだ置き場を分けていない');
    expect(changes(w)).toEqual([]);
  });

  test('前の名 pagetray の container が 2.x でも止める（review-16）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'pagetray': 'running', 'callboard': 'running' }, volumes: ['castlist-data-v1', 'roster-nats-data'] });
    w.answers.set('container inspect pagetray', box('pagetray', 'running', 'ghcr.io/uraitakahito/pagetray:v2.0.0'));
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('pagetray が ghcr.io/uraitakahito/pagetray:v2.0.0');
    expect(changes(w)).toEqual([]);
  });

  test('pagetray.box が 3.0.0 なら、分けた後なので artifact-shelf.box を作る', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'pagetray.box': 'running', 'callboard': 'running' } });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(w.printed).toContain('5. artifact-shelf（ページの置き場）: 無い（作る）');
    expect(w.printed.join('\n')).not.toContain('まだ置き場を分けていない');
  });
});

describe('roster setup: 分ける前の callboard（AI-59 の review-11）', () => {
  test('入口が 2 節ともつながっていて 3 つに足りない時は、DNS でなく CALLBOARD_ARTIFACT_SHELF_URL の無い callboard と案内する', async () => {
    const { ctx } = setupWorld(PRESENT);
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/') ? { status: 200, body: '<p>つながっています 版 2.2.2</p><p>つながっています 版 2.1.1</p>' } : { status: 200, body: '{}' });
    const r = await setup(ctx, { check: true }, f);
    expect(r.status).toBe(1);
    const text = r.lines.join('\n');
    expect(text).toContain('CALLBOARD_ARTIFACT_SHELF_URL が無い');
    expect(text).not.toContain('DNS の domain box');
  });
});

describe('roster setup: 前の名と、確かめの URL・[y/N] の読み（review-5）', () => {
  test('前の名の castlist の後ろで artifact-shelf を作る時は、作る前に止める（前の名は DNS で引けず、作ってもつながらない）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'running', 'roster-nats': 'running', 'callboard': 'running' }, volumes: VOLUMES });
    const r = await setup(ctx, { check: false }, fakes());
    expect(r.status).toBe(1);
    expect(w.printed.join('\n')).toContain('今は前の名 castlist で動かしている（前の名は DNS で引けない）ので、作ってもつながらない');
    expect(changes(w)).toEqual([]);
  });

  test('前の名 pagetray の container（ページも持っていた 2.x）は、メッセージの記録の段の「在る」と読まない（AI-59）', async () => {
    const { w, ctx } = setupWorld({ ...PRESENT, containers: { 'castlist.box': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'pagetray': 'running', 'callboard': 'running' } });
    const r = await setup(ctx, { check: true }, fakes());
    expect(r.status).toBe(10);
    expect(w.printed).toContain('6. pagetray（メッセージの記録）: 無い（作る）');
    expect(w.printed.join('\n')).not.toContain('前の名 pagetray');
  });

  test('前の名が在って確かめが通らない時は、案内で前の名を先に挙げる', async () => {
    const { ctx } = setupWorld({ ...PRESENT, containers: { 'castlist': 'running', 'roster-nats': 'running', 'artifact-shelf.box': 'running', 'pagetray.box': 'running', 'callboard': 'running' } });
    const f = fakes();
    f.get = url => Promise.resolve(url.endsWith(':8803/') ? { status: 200, body: '<p>届きません</p><p>つながっています</p><p>つながっています</p>' } : { status: 200, body: '{}' });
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
      return Promise.resolve(url.endsWith(':9803/') ? { status: 200, body: 'つながっています つながっています つながっています' } : { status: 200, body: '{}' });
    };
    expect((await setup(ctx, { check: true }, f)).status).toBe(0);
    expect(seen).toEqual(['http://127.0.0.1:8802/healthz', 'http://127.0.0.1:9801/healthz', 'http://127.0.0.1:9806/healthz', 'http://127.0.0.1:9803/']);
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
    ['pagetray', 'pagetray.box', []],
    ['nats', 'roster-nats', [`${join(ctx.root, 'nats')}:/etc/nats:ro`, '<この repo の checkout>/nats:/etc/nats:ro']],
  ] as const)('%s', (key, name, swap) => {
    const doc = docRun(name);
    expect(doc, name).toContain(`--name ${name}`);
    const ours = runs[key].map((w) => {
      if (/@sha256:/.test(w)) return w.replace(/:[^:@/]+@sha256:[0-9a-f]+$/, ':<版>');
      return swap.length === 2 && w === swap[0] ? swap[1] : w;
    });
    expect(ours.join(' ')).toBe(doc);
  });
});

describe('roster setup: 断る（何も作らない）', () => {
  test('Claude Code の中・担当の席・端末でない時は断る（--check は通す）', async () => {
    for (const env of [{ CLAUDECODE: '1' }, { ROSTER_KEY: 't-x' }, { ROSTER_ROLE: 'software-engineer' }]) {
      const { w, ctx } = setupWorld({ system: 'running', domains: [] }, { env });
      await expect(setup(ctx, { check: false }, fakes()), JSON.stringify(env)).rejects.toThrow(/Product Manager が自分の terminal で打ちます/);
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
    await expect(setup(ctx, { check: false }, fakes())).rejects.toThrow(/TPM 担当を起こす project の folder/);
    await expect(setup(ctx, { check: true }, fakes())).rejects.toThrow(/castlist の設定がありません/);
    expect(w.calls).toEqual([]);
  });
});
