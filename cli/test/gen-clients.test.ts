// 生成した client（cli/gen/castlist-client/・cli/gen/artifact-shelf-client/・cli/gen/message-records-client/。cli/gen/gen.sh が作る）が、ESM の roster から読めて、答えを読めるか（AI-36）。
// roster はまだ使わない（使う所は段 6c）。build した JS（dist-cjs/）を createRequire で読み、型は dist-types/ から取る（pnpm run typecheck が見る）。
// 試験の server は 127.0.0.1 の空いた port の node の http サーバーで、決まりの形（restJson1）で答える。本物の castlist・message-records には触らない。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { afterAll, describe, expect, test } from 'vitest';
import type * as ArtifactShelf from '../gen/artifact-shelf-client/dist-types/index.js';
import type * as Castlist from '../gen/castlist-client/dist-types/index.js';
import type * as MessageRecords from '../gen/message-records-client/dist-types/index.js';

const load = createRequire(import.meta.url);

/** 受けた要求 1 件。 */
interface Seen {
  line: string
  contentType: string | undefined
  body: string
}

/** 試験の server を起こし、URL と受けた要求の記録を返す。止めるのは afterAll。 */
async function serve(answer: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ url: string, seen: Seen[] }> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({ line: `${req.method} ${req.url}`, contentType: req.headers['content-type'], body: Buffer.concat(chunks).toString() });
      answer(req, res);
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  afterAll(() => new Promise(resolve => server.close(resolve)));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, seen };
}

/** JSON で答える。 */
function json(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

describe('castlist の client', async () => {
  const { CastlistClient, GetHealthCommand, GetSessionCommand, GetSessionLineageCommand, NotFound } = load('../gen/castlist-client/dist-cjs/index.js') as typeof Castlist;
  const SESSION = '019ab000-0000-7000-8000-000000000001';
  const { url, seen } = await serve((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return json(res, 200, { status: 'ok', version: '1.0.0', now: '2026-11-24T00:00:00Z' });
    // 要る欄（sessionId）の無い答え。
    if (req.method === 'GET' && req.url === `/api/sessions/${SESSION}/lineage`) return json(res, 200, { asOf: '2026-11-24T00:00:00Z', nodes: [], edges: [] });
    json(res, 404, { message: 'そのセッションは無い' }, { 'x-amzn-errortype': 'NotFound' });
  });
  const client = new CastlistClient({ endpoint: url, maxAttempts: 1 });
  afterAll(() => client.destroy());

  test('GetHealth の答えを読み、時刻は Date になる', async () => {
    const out = await client.send(new GetHealthCommand({}));
    expect(out.status).toBe('ok');
    expect(out.version).toBe('1.0.0');
    expect(out.now).toEqual(new Date('2026-11-24T00:00:00Z'));
    expect(seen.at(-1)?.line).toBe('GET /healthz');
  });

  test('決まりの誤り（404 の NotFound）は、生成した誤りの型で届く', async () => {
    const error: unknown = await client.send(new GetSessionCommand({ sessionId: SESSION })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotFound);
    expect((error as Castlist.NotFound).message).toBe('そのセッションは無い');
    expect(seen.at(-1)?.line).toBe(`GET /api/sessions/${SESSION}`);
  });

  test('答えに要る欄が無くても、生成した client は誤りにせず undefined で渡す（roster が無い・空を読めない答えとして見る。castlist.ts の need）', async () => {
    const out = await client.send(new GetSessionLineageCommand({ sessionId: SESSION }));
    expect(seen.at(-1)?.line).toBe(`GET /api/sessions/${SESSION}/lineage`);
    expect(out.sessionId).toBeUndefined();
  });
});

describe('message-records の client（前の名 pagetray の 3.0.0 から、メッセージの記録だけ）', async () => {
  const { GetHealthCommand, MessageRecordsClient, PutMessageCommand } = load('../gen/message-records-client/dist-cjs/index.js') as typeof MessageRecords;
  const { url, seen } = await serve((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return json(res, 200, { status: 'ok', version: '3.0.0' });
    json(res, 201, { project: 'ai', id: 'm-1', key: 'AI-59', heading: 'notify', from: 'tpm', to: 'AI-59', text: '本文', sentAt: '2026-12-03T00:00:00Z', state: 'waiting' });
  });
  const client = new MessageRecordsClient({ endpoint: url, maxAttempts: 1 });
  afterAll(() => client.destroy());

  test('GetHealth の答えを読む', async () => {
    const out = await client.send(new GetHealthCommand({}));
    expect(out.version).toBe('3.0.0');
    expect(seen.at(-1)?.line).toBe('GET /healthz');
  });

  test('PutMessage は道で送り、置いた記録を読む', async () => {
    const out = await client.send(new PutMessageCommand({ project: 'ai', id: 'm-1', key: 'AI-59', heading: 'notify', from: 'tpm', to: 'AI-59', text: '本文', sentAt: new Date('2026-12-03T00:00:00Z'), state: 'waiting' }));
    expect(out.id).toBe('m-1');
    expect(seen.at(-1)?.line.startsWith('PUT /api/projects/ai/messages/m-1')).toBe(true);
  });
});

describe('artifact-shelf の client', async () => {
  const { Conflict, CreatePageCommand, GetHealthCommand, ArtifactShelfClient } = load('../gen/artifact-shelf-client/dist-cjs/index.js') as typeof ArtifactShelf;
  const { url, seen } = await serve((req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return json(res, 200, { status: 'ok', version: '1.0.0' });
    json(res, 409, { message: 'その番号はもう置いてある' }, { 'x-amzn-errortype': 'Conflict' });
  });
  const client = new ArtifactShelfClient({ endpoint: url, maxAttempts: 1 });
  afterAll(() => client.destroy());

  test('GetHealth の答えを読む', async () => {
    const out = await client.send(new GetHealthCommand({}));
    expect(out.status).toBe('ok');
    expect(out.version).toBe('1.0.0');
    expect(seen.at(-1)?.line).toBe('GET /healthz');
  });

  test('CreatePage は道・引数・HTML の本文で送り、決まりの誤り（409 の Conflict）は生成した誤りの型で届く', async () => {
    const body = new TextEncoder().encode('<title>計画</title><p>本文</p>');
    const error: unknown = await client.send(new CreatePageCommand({ project: 'ai', key: 'AI-36', kind: 'plan', role: 'tpm', n: '1', body })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Conflict);
    expect((error as ArtifactShelf.Conflict).message).toBe('その番号はもう置いてある');
    // 引数の並びは決まりに無いので、名と値だけを比べる。
    const sent = seen.at(-1);
    const [line, query] = (sent?.line ?? '').split('?');
    expect(line).toBe('POST /api/projects/ai/keys/AI-36/kinds/plan/pages');
    expect(Object.fromEntries(new URLSearchParams(query))).toEqual({ role: 'tpm', n: '1' });
    expect(sent?.contentType).toBe('text/html');
    expect(sent?.body).toBe('<title>計画</title><p>本文</p>');
  });
});
