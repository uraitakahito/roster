// roster task（ローカルの課題。AI-119 段 6）の試験。作り物の local-issues（課題を memory に持つ）と、作り物の gh・acli で流す。
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import { externalKey, LOWERED_LOG, pairTitle, readExternal, statusOf, taskAdd, taskLink, taskList, taskLower, taskRaise, taskRefresh, taskShow, taskStatus, taskUnlink } from '../src/commands/task.ts';
import type { Context } from '../src/context.ts';
import type { Exec } from '../src/exec.ts';
import { actorOf, localIssuesClient } from '../src/local-issues.ts';
import { State } from '../src/state.ts';

interface Link { target: string, kind: string, ref?: Record<string, string> }
interface Issue {
  key: string
  title: string
  body: string
  status: string
  createdAt: string
  createdBy: string
  updatedAt: string
  updatedBy: string
  raised?: { at: string, by: string, words: string, reason?: string }
  links: Link[]
}

/** 作り物の local-issues。課題と写しを memory に持ち、受けた要求を並べる。 */
interface Fake {
  url: string
  owners: string[]
  issues: Issue[]
  refs: Map<string, Record<string, string>>
  seen: { path: string, body: Record<string, unknown> }[]
  close: () => Promise<void>
}

async function fake(): Promise<Fake> {
  const f: Partial<Fake> & Pick<Fake, 'owners' | 'issues' | 'refs' | 'seen'> = { owners: ['example-org'], issues: [], refs: new Map(), seen: [] };
  let clock = 0;
  const now = (): string => new Date(Date.UTC(2026, 11, 26, 0, 0, clock++)).toISOString();
  const withRefs = (i: Issue): Issue => ({ ...i, links: i.links.map(l => (f.refs.has(l.target) ? { ...l, ref: f.refs.get(l.target) } : l)) });
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => {
      raw += c.toString();
    });
    req.on('end', () => {
      const body = raw === '' ? {} : JSON.parse(raw) as Record<string, unknown>;
      const url = new URL(req.url ?? '/', 'http://x');
      f.seen.push({ path: `${req.method ?? ''} ${url.pathname}`, body });
      const json = (v: unknown, code = 200): void => {
        res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      };
      const one = /^\/issues\/([^/]+)(?:\/(links|unlink|raise|lower))?$/.exec(url.pathname);
      const issue = one === null ? undefined : f.issues.find(i => i.key === decodeURIComponent(one[1] ?? ''));
      const touch = (i: Issue): void => {
        i.updatedAt = now();
        i.updatedBy = String(body.actor);
      };
      if (url.pathname === '/settings/allowed-owners') return json({ owners: f.owners });
      if (url.pathname === '/issues' && req.method === 'POST') {
        const at = now();
        const i: Issue = { key: `local-${f.issues.length + 1}`, title: String(body.title), body: typeof body.body === 'string' ? body.body : '', status: typeof body.status === 'string' ? body.status : 'todo', createdAt: at, createdBy: String(body.actor), updatedAt: at, updatedBy: String(body.actor), links: [] };
        f.issues.push(i);
        return json({ issue: withRefs(i) }, 201);
      }
      if (url.pathname === '/issues' && req.method === 'GET') {
        // 上げた物が上げた新しい順に頭、その後は作った順（local-issues と同じ）。
        const raised = f.issues.filter(i => i.raised !== undefined).sort((a, b) => (b.raised?.at ?? '').localeCompare(a.raised?.at ?? ''));
        const rest = f.issues.filter(i => i.raised === undefined);
        const status = url.searchParams.get('status');
        return json({ issues: [...raised, ...rest].filter(i => status === null || i.status === status).map(i => withRefs({ ...i, body: '' })) });
      }
      if (url.pathname === '/external-refs' && req.method === 'PUT') {
        const ref = { key: String(body.key), tool: String(body.key).includes('#') ? 'github' : 'jira', url: String(body.url), title: String(body.title), state: String(body.state), copiedAt: now() };
        f.refs.set(ref.key, ref);
        return json({ ref });
      }
      if (issue === undefined) return json({ message: 'その番号の課題は無い' }, 404);
      if (one?.[2] === undefined && req.method === 'GET') return json({ issue: withRefs(issue) });
      if (one?.[2] === undefined && req.method === 'PATCH') {
        if (typeof body.status === 'string') issue.status = body.status;
        touch(issue);
        return json({ issue: withRefs(issue) });
      }
      if (one?.[2] === 'links') issue.links.push({ target: String(body.target).includes('#') ? String(body.target).toLowerCase() : String(body.target), kind: String(body.kind) });
      if (one?.[2] === 'unlink') issue.links = issue.links.filter(l => !(l.target === body.target && l.kind === body.kind));
      if (one?.[2] === 'raise') issue.raised = { at: now(), by: String(body.actor), words: String(body.words), ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) };
      if (one?.[2] === 'lower') delete issue.raised;
      touch(issue);
      return json({ issue: withRefs(issue) });
    });
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  f.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  f.close = () => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
  fakes.push(f as Fake);
  return f as Fake;
}

const dirs: string[] = [];
const fakes: Fake[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  for (const f of fakes.splice(0)) await f.close();
});

type Ctx = Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>;

/** 呼ばれた外の命令。 */
type Call = { cmd: string, args: string[] };

/** 作り物の gh と acli（読む命令だけを答える。ほかは落とす）。 */
function fakeExec(calls: Call[]): Exec {
  return (cmd: string, args: string[]) => {
    calls.push({ cmd, args });
    if (cmd === 'gh' && args[0] === 'api' && args[1] === 'repos/example-org/repo/issues/3') {
      return { status: 0, stdout: JSON.stringify({ title: '作り物の Issue', state: 'open', url: 'https://github.com/example-org/repo/issues/3' }), stderr: '' };
    }
    if (cmd === 'acli' && args.slice(0, 4).join(' ') === 'jira workitem view EXAMPLE-1') {
      return { status: 0, stdout: JSON.stringify({ key: 'EXAMPLE-1', self: 'https://example.atlassian.net/rest/api/3/issue/1', fields: { summary: '作り物の Jira', status: { name: 'To Do' }, description: '本文は写さない' } }), stderr: '' };
    }
    if (cmd === 'acli' && args[3] === 'OLD-5') {
      return { status: 0, stdout: JSON.stringify({ key: 'NEW-9', self: 'https://example.atlassian.net/rest/api/3/issue/9', fields: { summary: '移った課題', status: { name: 'Done' } } }), stderr: '' };
    }
    if (cmd === 'acli' && args[3] === 'OAUTH-1') {
      return { status: 0, stdout: JSON.stringify({ key: 'OAUTH-1', self: 'https://api.atlassian.com/ex/jira/abc/rest/api/3/issue/1', fields: { summary: 'x', status: { name: 'To Do' } } }), stderr: '' };
    }
    return { status: 1, stdout: '', stderr: 'not found' };
  };
}

function ctx(f: Fake, env: NodeJS.ProcessEnv = {}, calls: Call[] = []): Ctx {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-task-')));
  dirs.push(dir);
  return {
    env: { ROSTER_LOCAL_ISSUES_URL: f.url, ...env },
    clients: { localIssues: (u: string) => localIssuesClient(u) } as Context['clients'],
    state: new State(join(dir, 'org')),
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    exec: fakeExec(calls),
  };
}

describe('roster task', () => {
  test('add → link → raise → list は、HUMAN が上げた物を頭に出す', async () => {
    const f = await fake();
    const c = ctx(f);
    expect(await taskAdd(c, '一つ目', {})).toEqual(['足した: local-1  一つ目']);
    await taskAdd(c, '二つ目', { body: '作り物の本文', wait: 'build:30' });
    await taskAdd(c, '三つ目', { status: 'in_progress' });
    expect(await taskLink(c, 'local-1', 'example-org/repo#3', undefined)).toEqual(['結んだ: local-1 → example-org/repo#3（関わる）', '外の課題の写しは roster task refresh local-1 で取る']);
    await taskLink(c, 'local-2', 'local-1', 'blocked_by');
    await taskRaise(c, 'local-3', {});
    await taskRaise(c, 'local-2', { reason: '待ちが長い' });
    const list = await taskList(c, {});
    expect(list.map(l => l.split('  ')[0])).toEqual(['local-2', 'local-3', 'local-1']);
    expect(list[0]).toContain('↑');
    expect(f.seen.find(s => s.path === 'POST /issues' && s.body.title === '二つ目')?.body).toMatchObject({ body: '作り物の本文', expectedWait: { kind: 'build', minutes: 30 }, actor: 'human' });
    expect(f.seen.find(s => s.path === 'POST /issues' && s.body.title === '三つ目')?.body.status).toBe('in_progress');
  });

  test('show・status・unlink・lower', async () => {
    const f = await fake();
    const c = ctx(f);
    await taskAdd(c, '題', { body: '本文' });
    await taskLink(c, 'local-1', 't-abcd', 'part_of');
    await taskRaise(c, 'local-1', {});
    expect(await taskStatus(c, 'local-1', '済み')).toEqual(['替えた: local-1 を 済み に']);
    const shown = await taskShow(c, 'local-1');
    expect(shown).toEqual(expect.arrayContaining(['課題: local-1', '題: 題', '状態: 済み', '  分けた一部 t-abcd', '本文']));
    expect(shown.some(l => l.startsWith('上げた: '))).toBe(true);
    await taskUnlink(c, 'local-1', 't-abcd', 'part_of');
    await taskLower(c, 'local-1', {});
    const after = await taskShow(c, 'local-1');
    expect(after).toContain('結び: 無し');
    expect(after.some(l => l.startsWith('上げた: '))).toBe(false);
    await expect(taskShow(c, 'local-9')).rejects.toThrow(/断りました/);
  });

  test('refresh は Key・URL・題・状態だけを写し、外へは読む命令だけを打つ', async () => {
    const f = await fake();
    const calls: Call[] = [];
    const c = ctx(f, {}, calls);
    await taskAdd(c, '題', {});
    await taskLink(c, 'local-1', 'Example-Org/Repo#3', undefined);
    await taskLink(c, 'local-1', 'EXAMPLE-1', undefined);
    await taskLink(c, 'local-1', 'local-1', undefined);
    expect(await taskRefresh(c, undefined)).toEqual(['写した: EXAMPLE-1  作り物の Jira（To Do）', '写した: example-org/repo#3  作り物の Issue（open）']);
    const puts = f.seen.filter(s => s.path === 'PUT /external-refs').map(s => s.body);
    expect(puts.map(p => Object.keys(p).sort())).toEqual([['key', 'state', 'title', 'url'], ['key', 'state', 'title', 'url']]);
    expect(puts[0]).toEqual({ key: 'EXAMPLE-1', url: 'https://example.atlassian.net/browse/EXAMPLE-1', title: '作り物の Jira', state: 'To Do' });
    expect(JSON.stringify(f.seen)).not.toContain('本文は写さない');
    // 外への命令は読むだけ（gh api に method・欄の旗が無い。acli は view）。
    expect(calls).toEqual([
      { cmd: 'acli', args: ['jira', 'workitem', 'view', 'EXAMPLE-1', '--fields', 'summary,status', '--json'] },
      { cmd: 'gh', args: ['api', 'repos/example-org/repo/issues/3', '--jq', '{title: .title, state: .state, url: .html_url}'] },
    ]);
    expect((await taskShow(c, 'local-1')).some(l => l.includes('作り物の Issue（open・'))).toBe(true);
  });

  test('refresh は読めない外の課題を飛ばして続け、Codex CLI の囲いの中では断る', async () => {
    const f = await fake();
    const c = ctx(f);
    await taskAdd(c, '題', {});
    await taskLink(c, 'local-1', 'example-org/repo#9', undefined);
    await taskLink(c, 'local-1', 'EXAMPLE-1', undefined);
    const out = await taskRefresh(c, 'local-1');
    expect(out[0]).toBe('写した: EXAMPLE-1  作り物の Jira（To Do）');
    expect(out[1]).toMatch(/^写せない: example-org\/repo#9/);
    await expect(taskRefresh(ctx(f, { CODEX_THREAD_ID: 'x' }), undefined)).rejects.toThrow(/Codex CLI の囲い/);
  });

  test('raise・lower は、session からは --ceo の言葉が要る', async () => {
    const f = await fake();
    const c = ctx(f, { CLAUDECODE: '1', ROSTER_KEY: 'EXAMPLE-1' });
    await taskAdd(c, '題', {});
    await expect(taskRaise(c, 'local-1', {})).rejects.toThrow(/HUMAN の手/);
    await expect(taskLower(c, 'local-1', { human: ' ' })).rejects.toThrow(/HUMAN の手/);
    await taskRaise(c, 'local-1', { human: 'これを先に' });
    expect(f.issues[0]?.raised?.words).toBe('これを先に');
  });

  test('名簿の Key が在れば、AI の CLI の印が無くても session と読む（env -u CLAUDECODE。review-23 の指摘 1）', async () => {
    const f = await fake();
    const c = ctx(f, { ROSTER_KEY: 'EXAMPLE-1' });
    await taskAdd(c, '題', {});
    await expect(taskRaise(c, 'local-1', {})).rejects.toThrow(/HUMAN の手/);
    expect(f.issues[0]?.createdBy).toBe('EXAMPLE-1');
    expect(actorOf({ CLAUDECODE: '1' })).toBe('ai');
  });

  test('打ち違いは、local-issues へ送る前に訳を出して止まる（review-23 の指摘 2）', async () => {
    const f = await fake();
    const c = ctx(f);
    await expect(taskAdd(c, '題', { status: 'later' })).rejects.toThrow(/状態は/);
    await expect(taskAdd(c, '題', { wait: 'build:0' })).rejects.toThrow(/--wait は/);
    await expect(taskList(c, { status: 'later' })).rejects.toThrow(/状態は/);
    await expect(taskLink(c, 'local-1', 'local-2', 'foo')).rejects.toThrow(/--kind は/);
    await expect(taskUnlink(c, 'local-1', 'local-2', 'foo')).rejects.toThrow(/--kind は/);
    await expect(taskStatus(c, 'local-1', 'later')).rejects.toThrow(/状態は/);
    expect(f.seen.filter(s => s.path !== 'GET /settings/allowed-owners')).toEqual([]);
  });

  test('lower は HUMAN の言葉を状態の folder に残す（review-23 の指摘 3）', async () => {
    const f = await fake();
    const c = ctx(f, { CLAUDECODE: '1', ROSTER_KEY: 'EXAMPLE-1' });
    await taskAdd(c, '題', {});
    await taskRaise(c, 'local-1', { human: '先に' });
    await taskLower(c, 'local-1', { human: 'やはり後で' });
    expect(c.state.lines(LOWERED_LOG)).toEqual([{ at: '2026-12-26T00:00:00.000Z', key: 'local-1', by: 'EXAMPLE-1', words: 'やはり後で' }]);
  });

  test('Jira の移った課題は結んだ Key で写し、self から頁を作れない時と形の違う相手は「写せない」（review-23 の提案 4〜6）', async () => {
    const f = await fake();
    const c = ctx(f);
    await taskAdd(c, '題', {});
    for (const target of ['OLD-5', 'OAUTH-1', 'LONGPROJECT1-2', 'x-1']) await taskLink(c, 'local-1', target, undefined);
    f.issues[0]?.links.push({ target: 'odd', kind: 'related' });
    const out = await taskRefresh(c, 'local-1');
    expect(out).toContain('写した: OLD-5  移った課題（Done）');
    expect(out).toContain('  OLD-5 は NEW-9 に移った（結び直すなら roster task link・unlink）');
    expect(f.refs.get('OLD-5')?.url).toBe('https://example.atlassian.net/browse/NEW-9');
    expect(out.find(l => l.startsWith('写せない: OAUTH-1'))).toMatch(/URL を作れません/);
    expect(out.find(l => l.startsWith('写せない: LONGPROJECT1-2'))).toMatch(/acli/);
    expect(out.find(l => l.startsWith('写せない: odd'))).toMatch(/外の課題の Key ではありません/);
    expect(out.find(l => l.startsWith('写せない: x-1'))).toMatch(/外の課題の Key ではありません/);
  });

  test('出してよい owner の一覧が空なら、どの命令も頭に 1 行を出す', async () => {
    const f = await fake();
    f.owners = [];
    const c = ctx(f);
    expect((await taskAdd(c, '題', {}))[0]).toMatch(/^注意: 出してよい owner の一覧が空/);
    expect((await taskList(c, {}))[0]).toMatch(/^注意: 出してよい owner の一覧が空/);
  });

  test('local-issues が応えない時は、直し方を出して止まる', async () => {
    const f = await fake();
    const c = ctx(f);
    await f.close();
    fakes.splice(0);
    await expect(taskList(c, {})).rejects.toThrow(/応えません/);
  });

  test('readExternal は状態の種類も読む（Jira は statusCategory、GitHub は closed の時だけ done。t-ga44）。結びの写しへは送らない', async () => {
    const exec: Exec = (cmd: string) => (cmd === 'acli'
      ? { status: 0, stdout: JSON.stringify({ key: 'EXAMPLE-1', self: 'https://example.com/rest/api/3/issue/1', fields: { summary: '作り物', status: { name: '作り物の進行中', statusCategory: { key: 'indeterminate' } } } }), stderr: '' }
      : { status: 0, stdout: JSON.stringify({ title: '作り物', state: 'closed', url: 'https://example.com/example/repo/issues/1' }), stderr: '' });
    expect(readExternal({ exec }, 'EXAMPLE-1').category).toBe('in_progress');
    expect(readExternal({ exec }, 'example/repo#1').category).toBe('done');
    expect(readExternal({ exec: fakeExec([]) }, 'example-org/repo#3').category).toBeUndefined();
    expect(pairTitle('  作り物の題  ')).toBe('作り物の題');
    const f = await fake();
    const c = { ...ctx(f), exec };
    await taskAdd(c, '題', {});
    await taskLink(c, 'local-1', 'EXAMPLE-1', undefined);
    await taskRefresh(c, 'local-1');
    expect(Object.keys(f.seen.find(s => s.path === 'PUT /external-refs')?.body ?? {}).sort()).toEqual(['key', 'state', 'title', 'url']);
  });

  test('打つ字の読み', () => {
    expect(statusOf('進行中')).toBe('in_progress');
    expect(() => statusOf('later')).toThrow(/状態は/);
    expect(externalKey('Example-Org/Repo#12')).toEqual({ tool: 'github', owner: 'example-org', repo: 'repo', number: '12' });
    expect(externalKey('SAMPLE2-8')).toEqual({ tool: 'jira', key: 'SAMPLE2-8' });
    expect(externalKey('local-3')).toBeUndefined();
    expect(externalKey('t-abcd')).toBeUndefined();
    expect(() => readExternal({ exec: fakeExec([]) }, 'local-3')).toThrow(/外の課題の Key/);
    expect(actorOf({})).toBe('human');
    expect(actorOf({ CLAUDECODE: '1', ROSTER_KEY: 'EXAMPLE-1' })).toBe('EXAMPLE-1');
  });
});
