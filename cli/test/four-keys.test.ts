// four-keys（開発の Four Keys を数えるサーバー）に起こし直しを送る所（src/four-keys.ts。AI-55 の段 9）。
// 試験は、偽の four-keys（PutDeployment だけに答える小さな HTTP）と、何も待っていない port を使う。本物の four-keys と container には触らない。
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { backfill, deploymentId, FOUR_KEYS_TIMEOUT_MS, fourKeysClient, OUTBOX, sendStarted, startedEnv, startedImage, startedOf, type Started } from '../src/four-keys.ts';
import { State } from '../src/state.ts';
import { deadUrl } from './next-fake.ts';

const IMAGE = 'ghcr.io/uraitakahito/callboard:v2.1.0@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('送る起こしの絞り', () => {
  test('-d が在り --rm が無い、ghcr の image の container run だけ', () => {
    expect(startedImage(['container', 'run', '-d', '--name', 'callboard', '-p', '127.0.0.1:8803:8080', IMAGE])).toBe(IMAGE);
    expect(startedImage(['container', 'run', '--detach', 'ghcr.io/uraitakahito/authzdesk@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'])).toMatch(/authzdesk@sha256/);
    expect(startedImage(['container', 'run', '-d', '--rm', IMAGE]), '一度きりの run').toBeUndefined();
    expect(startedImage(['container', 'run', IMAGE]), '-d が無い').toBeUndefined();
    expect(startedImage(['container', 'run', '-d', 'nats:2.12']), 'ghcr でない').toBeUndefined();
    expect(startedImage(['container', 'run', '-d', 'ghcr.io/uraitakahito/callboard']), 'tag も digest も無い').toBeUndefined();
    expect(startedImage(['container', 'start', 'callboard'])).toBeUndefined();
  });

  test('id は記録の時刻と環境から作り、落ちた起こしは送らない', () => {
    expect(deploymentId('2026-12-03T13:22:53.216Z', 'callboard')).toBe('roster:2026-12-03T13:22:53.216Z:callboard');
    const entry = { at: '2026-12-03T13:22:53.216Z', env: 'callboard', command: ['container', 'run', '-d', IMAGE], status: 0 };
    expect(startedOf(entry)).toEqual({ id: 'roster:2026-12-03T13:22:53.216Z:callboard', imageRef: IMAGE, startedAt: entry.at, env: 'callboard' });
    expect(startedOf({ ...entry, status: 1 })).toBeUndefined();
  });
});

/** 偽の four-keys。PUT /api/deployments/{id} に、mode で決めた答えを返し、受けた物を覚える。 */
interface Fake {
  url: string
  seen: { id: string, body: Record<string, unknown> }[]
  mode: 'ok' | 'not-found' | 'busy' | 'hang'
  close: () => Promise<void>
}

async function fake(): Promise<Fake> {
  const f: Partial<Fake> & { seen: Fake['seen'], mode: Fake['mode'] } = { seen: [], mode: 'ok' };
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => {
      body += c.toString();
    });
    req.on('end', () => {
      if (f.mode === 'hang') return;
      const id = decodeURIComponent((req.url ?? '').replace('/api/deployments/', ''));
      if (f.mode === 'busy') {
        res.writeHead(503, { 'content-type': 'application/json', 'x-amzn-errortype': 'Unavailable' }).end('{"message":"混んでいる"}');
        return;
      }
      if (f.mode === 'not-found') {
        res.writeHead(404, { 'content-type': 'application/json', 'x-amzn-errortype': 'NotFound' }).end('{"message":"image の repo は無い"}');
        return;
      }
      const parsed = JSON.parse(body) as Record<string, unknown>;
      f.seen.push({ id, body: parsed });
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        created: true,
        deployment: { id, repo: 'uraitakahito/callboard', version: 'v2.1.0', imageRef: parsed.imageRef, startedAt: parsed.startedAt, source: 'roster', receivedAt: parsed.startedAt },
      }));
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  f.close = () => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  return f as Fake;
}

const dirs: string[] = [];
const fakes: Fake[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  for (const f of fakes.splice(0)) await f.close();
});

/** 送るのに要る所だけの Context。envs は設定の four-keys の envs（既定は試験の環境 callboard を名指す）。 */
function ctx(url: string | undefined, envs: string[] | undefined = ['callboard']): Pick<Context, 'env' | 'config' | 'state' | 'clients' | 'now'> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-four-keys-')));
  dirs.push(dir);
  return {
    env: {},
    config: { fourKeys: url, fourKeysEnvs: envs, sources: [{ file: '/project/.claude/roles/config.jsonc' }] } as unknown as Context['config'],
    state: new State(dir),
    clients: { fourKeys: (u: string) => fourKeysClient(u) } as Context['clients'],
    now: () => new Date('2026-12-04T00:00:00.000Z'),
  };
}

const started = (n: number): Started => ({ id: `roster:2026-12-0${n}T00:00:00.000Z:callboard`, imageRef: IMAGE, startedAt: `2026-12-0${n}T00:00:00.000Z` });

describe('送る・溜める・送り直す', () => {
  test('URL が無ければ何もしない', async () => {
    expect(await sendStarted(ctx(undefined), started(1))).toEqual({ outcome: 'off' });
  });

  test('送れれば送り、id・image・時刻・送り手を PutDeployment に書く', async () => {
    const f = await fake();
    fakes.push(f);
    expect(await sendStarted(ctx(f.url), started(1))).toEqual({ outcome: 'sent' });
    expect(f.seen).toEqual([{ id: started(1).id, body: { imageRef: IMAGE, startedAt: '2026-12-01T00:00:00Z', source: 'roster' } }]);
  });

  test('応えなければ 1 件 1 file で溜め、次に送る時に先に、動き始めた順で送る', async () => {
    const c = ctx(await deadUrl());
    const first = await sendStarted(c, started(2));
    expect(first.outcome).toBe('queued');
    expect(first.note).toMatch(/溜めて、次に送る/);
    await sendStarted(c, started(1));
    expect(c.state.list(OUTBOX)).toHaveLength(2);

    const f = await fake();
    fakes.push(f);
    (c.config as { fourKeys?: string }).fourKeys = f.url;
    expect(await sendStarted(c, started(3))).toEqual({ outcome: 'sent' });
    expect(f.seen.map(s => s.id)).toEqual([started(1).id, started(2).id, started(3).id]);
    expect(c.state.list(OUTBOX)).toEqual([]);
  });

  test('503 は溜め、断られた物（404 など）は溜めず refused に残す', async () => {
    const f = await fake();
    fakes.push(f);
    const c = ctx(f.url);
    f.mode = 'busy';
    expect((await sendStarted(c, started(1))).outcome).toBe('queued');
    f.mode = 'not-found';
    const refused = await sendStarted(c, started(2));
    // 溜めの 1 件目も断られて外れる。
    expect(refused.outcome).toBe('refused');
    expect(refused.note).toMatch(/four-keys-refused\.jsonl/);
    expect(c.state.list(OUTBOX)).toEqual([]);
    expect(c.state.lines<{ id: string }>('four-keys-refused.jsonl').map(l => l.id)).toEqual([started(1).id, started(2).id]);
  });

  test('答えない four-keys でも、上限の内に終わる', async () => {
    const f = await fake();
    fakes.push(f);
    f.mode = 'hang';
    const c = ctx(f.url);
    const t0 = Date.now();
    expect((await sendStarted(c, started(1))).outcome).toBe('queued');
    expect(Date.now() - t0).toBeLessThan(FOUR_KEYS_TIMEOUT_MS + 1500);
  });
});

describe('名指した環境だけを送る（local-27 の段 B）', () => {
  test('環境の名は env の欄、無ければ id の終わりから読む（前のバージョンの溜め）', () => {
    expect(startedEnv({ id: 'roster:2026-12-01T00:00:00.000Z:lightboard', env: 'heptascope' })).toBe('heptascope');
    expect(startedEnv({ id: 'roster:2026-12-01T00:00:00.000Z:lightboard' })).toBe('lightboard');
  });

  test('名指していない環境は送らず、溜めず、断りにも書かず、1 行を返す', async () => {
    const f = await fake();
    fakes.push(f);
    for (const envs of [undefined, [], ['heptascope']]) {
      const c = ctx(f.url);
      // 既定の引数に戻らないよう、設定の envs をじかに替える（無い = URL だけの形）。
      (c.config as { fourKeysEnvs?: string[] }).fourKeysEnvs = envs;
      const r = await sendStarted(c, started(1));
      expect(r.outcome).toBe('skipped');
      expect(r.note).toBe('four-keys に送らない: callboard は four-keys の envs に無い（/project/.claude/roles/config.jsonc。送るなら名を足し、roster four-keys backfill で後から送れる）');
      expect(c.state.list(OUTBOX)).toEqual([]);
      expect(c.state.lines('four-keys-refused.jsonl')).toEqual([]);
    }
    expect(f.seen).toEqual([]);
  });

  test('$ROSTER_FOUR_KEYS_URL で URL を渡しても、送る環境は設定の envs で決める', async () => {
    const f = await fake();
    fakes.push(f);
    const c = { ...ctx(undefined, []), env: { ROSTER_FOUR_KEYS_URL: f.url } };
    expect((await sendStarted(c, started(1))).outcome).toBe('skipped');
    expect(f.seen).toEqual([]);
  });

  test('名指していない環境の溜め（前のバージョンの形も）は送らずに外し、名指した物は送る', async () => {
    const c = ctx(await deadUrl(), ['callboard', 'heptascope']);
    await sendStarted(c, started(1));
    await sendStarted(c, { ...started(2), id: 'roster:2026-12-02T00:00:00.000Z:heptascope', env: 'heptascope' });
    // 前のバージョンの溜め（env の欄が無い）の lightboard。
    c.state.create(`${OUTBOX}/old.jsonc`, { id: 'roster:2026-12-03T00:00:00.000Z:lightboard', imageRef: IMAGE, startedAt: '2026-12-03T00:00:00.000Z' });
    expect(c.state.list(OUTBOX)).toHaveLength(3);
    const f = await fake();
    fakes.push(f);
    (c.config as { fourKeys?: string, fourKeysEnvs?: string[] }).fourKeys = f.url;
    (c.config as { fourKeysEnvs?: string[] }).fourKeysEnvs = ['callboard'];
    expect(await sendStarted(c, started(4))).toEqual({ outcome: 'sent' });
    expect(f.seen.map(s => s.id)).toEqual([started(1).id, started(4).id]);
    expect(c.state.list(OUTBOX)).toEqual([]);
    expect(c.state.lines('four-keys-refused.jsonl')).toEqual([]);
  });

  test('backfill も名指した環境だけを送り、送らない数と環境を出す', async () => {
    const f = await fake();
    fakes.push(f);
    const c = ctx(f.url, ['heptascope']);
    const run = ['container', 'run', '-d'];
    c.state.append('infra.jsonl', { at: '2026-11-22T00:00:00.000Z', env: 'heptascope', command: [...run, IMAGE], status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-23T00:00:00.000Z', env: 'lightboard', command: [...run, IMAGE], status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-24T00:00:00.000Z', env: 'castlist-upgrade', command: [...run, IMAGE], status: 0 });
    const dry = await backfill(c, { dryRun: true });
    expect(dry.lines.slice(-2)).toEqual(['送る物 1 件（送っていない）', '名指していないので送らない 2 件（castlist-upgrade・lightboard。設定の four-keys の envs に無い）']);
    const r = await backfill(c);
    expect(r.lines[0]).toBe('送った 1 件・断られた 0 件（four-keys-refused.jsonl）・infra.jsonl の起こし 1 件');
    expect(f.seen.map(s => s.id)).toEqual(['roster:2026-11-22T00:00:00.000Z:heptascope']);
  });
});

describe('送りの道の誤りで命令を止めない（review-17）', () => {
  test('client を作れなくても投げず、溜める', async () => {
    const c = ctx('http://127.0.0.1:1');
    c.clients = { fourKeys: () => {
      throw new Error('生成した client を読めない');
    } } as unknown as Context['clients'];
    const r = await sendStarted(c, started(1));
    expect(r.outcome).toBe('queued');
    expect(r.note).toMatch(/送りで誤り（生成した four-keys の client を読めません/);
    expect(c.state.list(OUTBOX)).toHaveLength(1);
  });

  test('読めない溜めの file は、その 1 件だけを外し、ほかは送る', async () => {
    const f = await fake();
    fakes.push(f);
    const c = ctx(f.url);
    c.state.create(`${OUTBOX}/roster_2026-12-01.jsonc`, started(1));
    mkdirSync(join(c.state.dir, OUTBOX), { recursive: true });
    writeFileSync(join(c.state.dir, OUTBOX, 'broken.jsonc'), '{ "id": ');
    writeFileSync(join(c.state.dir, OUTBOX, 'odd.jsonc'), '{ "id": 1 }');
    expect(await sendStarted(c, started(2))).toEqual({ outcome: 'sent' });
    expect(f.seen.map(s => s.id)).toEqual([started(1).id, started(2).id]);
    expect(c.state.list(OUTBOX)).toEqual([]);
    expect(c.state.lines<{ id: string, reason: string }>('four-keys-refused.jsonl')).toEqual([
      expect.objectContaining({ id: 'broken', reason: expect.stringMatching(/溜めの file を読めない/) as unknown }),
      expect.objectContaining({ id: 'odd', reason: expect.stringMatching(/溜めの file の形が違う/) as unknown }),
    ]);
  });

  test('2 つ同時に走っても投げず、溜めは空になり、id ごとに届く', async () => {
    const f = await fake();
    fakes.push(f);
    const c = ctx(f.url);
    c.state.create(`${OUTBOX}/a.jsonc`, started(1));
    c.state.create(`${OUTBOX}/b.jsonc`, started(2));
    const [x, y] = await Promise.all([sendStarted(c, started(3)), sendStarted(c, started(4))]);
    expect([x.outcome, y.outcome]).toEqual(['sent', 'sent']);
    expect(c.state.list(OUTBOX)).toEqual([]);
    expect(new Set(f.seen.map(s => s.id))).toEqual(new Set([started(1).id, started(2).id, started(3).id, started(4).id]));
  });
});

describe('過去の起こし直しを送る（backfill）', () => {
  /** infra.jsonl に、infra run と setup が書く形の行を書く。 */
  function lines(c: ReturnType<typeof ctx>): void {
    const run = ['container', 'run'];
    c.state.append('infra.jsonl', { at: '2026-11-22T00:00:00.000Z', env: 'callboard', command: [...run, '-d', '--name', 'callboard', IMAGE], status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-23T00:00:00.000Z', env: 'callboard', via: 'setup', command: [...run, '-d', IMAGE], status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-24T00:00:00.000Z', env: 'callboard', command: [...run, '--rm', IMAGE], status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-25T00:00:00.000Z', env: 'callboard', command: [...run, '-d', IMAGE], status: 1 });
    c.state.append('infra.jsonl', { at: '2026-11-26T00:00:00.000Z', env: 'callboard', command: `${run.join(' ')} -d ${IMAGE}`, status: 0 });
    c.state.append('infra.jsonl', { at: '2026-11-27T00:00:00.000Z', env: 'callboard', command: ['container', 'stop', 'x'], status: 0 });
  }

  test('生きた送りと同じ絞りと id で送り、2 度打っても同じ id', async () => {
    const f = await fake();
    fakes.push(f);
    const c = ctx(f.url);
    lines(c);
    const dry = await backfill(c, { dryRun: true });
    expect(dry.lines.at(-1)).toBe('送る物 3 件（送っていない）');
    expect(f.seen).toEqual([]);
    const r = await backfill(c);
    expect(r).toEqual({ lines: ['送った 3 件・断られた 0 件（four-keys-refused.jsonl）・infra.jsonl の起こし 3 件'], status: 0 });
    const ids = f.seen.map(s => s.id);
    expect(ids).toEqual(['roster:2026-11-22T00:00:00.000Z:callboard', 'roster:2026-11-23T00:00:00.000Z:callboard', 'roster:2026-11-26T00:00:00.000Z:callboard']);
    // 生きた送り（startedOf）と同じ id。
    expect(ids[0]).toBe(startedOf({ at: '2026-11-22T00:00:00.000Z', env: 'callboard', command: ['container', 'run', '-d', IMAGE], status: 0 })?.id);
    // 2 度目も同じ id（four-keys が 1 件にする）。
    await backfill(c);
    expect(f.seen.map(s => s.id).slice(3)).toEqual(ids);
  });

  test('four-keys が応えなければ止まり、溜めには入れない', async () => {
    const c = ctx(await deadUrl());
    lines(c);
    const r = await backfill(c);
    expect(r.status).toBe(1);
    expect(r.lines[0]).toMatch(/応えない。3 件のうち 0 件を送り/);
    expect(c.state.list(OUTBOX)).toEqual([]);
  });

  test('URL が無ければ断る', async () => {
    await expect(backfill(ctx(undefined))).rejects.toThrow(/four-keys の URL がありません/);
  });
});
