import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { composeRolesConfig } from '../src/config.ts';
import { mcpCheckLines, mcpConfigJson, mcpConfigName, mcpDenies, mcpField, mcpGuardField, mcpWarning, roleAllows, probeAll, probeMcp, redact, runHeadersHelper, memberServers, probeStdio, touchesProtected, writeMcpConfig, type McpHttpServer, type McpServer } from '../src/mcp.ts';
import { memberMcp } from '../src/run-role.ts';
import { migrateLegacyJson, State } from '../src/state.ts';

let dir: string;
let n = 0;
/** 設定の file（<root>/.claude/roles/config.jsonc）の path。中身は書かない。 */
const configFileIn = (root: string): string => join(root, '.claude', 'roles', 'config.jsonc');
const tree = (configs: Record<string, object | null>): string => {
  const project = join(dir, `tree-${n++}`);
  for (const [name, body] of Object.entries(configs)) {
    mkdirSync(join(project, name, '.claude', 'roles'), { recursive: true });
    if (body !== null) writeFileSync(configFileIn(join(project, name)), JSON.stringify(body));
  }
  return project;
};
/** 実行できる script を置く。 */
const script = (name: string, body: string, mode = 0o755): string => {
  const file = join(dir, `${n++}-${name}`);
  writeFileSync(file, `#!/bin/sh\n${body}\n`);
  chmodSync(file, mode);
  return file;
};

/** MCP の server の代わり。Authorization が Bearer good の時だけ initialize に答える。 */
let server: Server;
let base: string;
let seen: { auth?: string, body?: string }[] = [];

beforeAll(async () => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-mcp-')));
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => body += c.toString());
    req.on('end', () => {
      seen.push({ auth: req.headers.authorization, body });
      if (req.url === '/slow') return;
      if (req.url === '/notmcp') return res.writeHead(200).end('{"hello":"result"}');
      if (req.url === '/rpcerror') return res.writeHead(200).end('{"jsonrpc":"2.0","id":1,"error":{"code":-32600,"message":"no result for you"}}');
      if (req.url === '/sse') return res.writeHead(200, { 'Content-Type': 'text/event-stream' }).end('event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\n');
      if (req.headers.authorization !== 'Bearer good') return res.writeHead(401).end();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"fake"}}}');
    });
  });
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

describe('mcpField', () => {
  test('書いた server を、repo の root からの path を絶対にして返す', () => {
    const root = tree({ '': null });
    const servers = mcpField({ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'bin/h', deny: ['patch_entity', 'patch_entity'], doc: 'docs/src/mcp.md' } }, configFileIn(root));
    expect(servers).toEqual({ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: join(root, 'bin/h'), deny: ['patch_entity'], doc: join(root, 'docs/src/mcp.md') } });
  });

  test('無ければ空。deny と doc は書かなくてよい', () => {
    const file = configFileIn(tree({ '': null }));
    expect(mcpField(undefined, file)).toEqual({});
    expect(mcpField({ om: { url: 'http://localhost/mcp', headersHelper: 'h' } }, file).om?.deny).toEqual([]);
  });

  test.each([
    [[], /mcp は \{/],
    [{ OM: { url: 'http://127.0.0.1/mcp', headersHelper: 'h' } }, /名は英小文字/],
    [{ om: { url: 'https://example.com/mcp', headersHelper: 'h' } }, /url は http:\/\/127\.0\.0\.1/],
    [{ om: { url: 'http://127.0.0.1.example.com/mcp', headersHelper: 'h' } }, /url は/],
    [{ om: { url: 'http://127.0.0.1:8808/mcp' } }, /headersHelper は、この repo の root からの path/],
    [{ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: '/etc/h' } }, /絶対の path は書けません/],
    [{ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: '../x/h' } }, /\.\. で外へ出られません/],
    [{ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'h', deny: 'patch' } }, /deny は、道具の名/],
    [{ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'h', deny: ['a b'] } }, /deny は、道具の名/],
  ])('形が違えば止める: %j', (value, message) => {
    expect(() => mcpField(value, configFileIn(tree({ '': null })))).toThrow(message);
  });
});

describe('optIn と protect', () => {
  test('読む: optIn は true か false、protect は ~/ か / で始まる path', () => {
    const file = configFileIn(tree({ '': null }));
    expect(mcpField({ w: { url: 'http://127.0.0.1/mcp', headersHelper: 'h', optIn: true, protect: ['~/.config/x/pw', '/etc/x/pat', '~/.config/x/pw'] } }, file).w)
      .toMatchObject({ optIn: true, protect: ['~/.config/x/pw', '/etc/x/pat'] });
    expect(mcpField({ w: { url: 'http://127.0.0.1/mcp', headersHelper: 'h', optIn: false } }, file).w).not.toHaveProperty('optIn');
    expect(() => mcpField({ w: { url: 'http://127.0.0.1/mcp', headersHelper: 'h', optIn: 'yes' } }, file)).toThrow(/optIn は true か false/);
    for (const bad of ['rel/pw', '~/x/../pw', '~/x/*', '~/a b']) {
      expect(() => mcpField({ w: { url: 'http://127.0.0.1/mcp', headersHelper: 'h', protect: [bad] } }, file)).toThrow(/protect は/);
    }
  });

  const read = om();
  const write = om({ headersHelper: '/r/g/bin/om-mcp-write-headers', deny: ['create_lineage'], optIn: true, protect: ['~/.config/g/writer-password', '/abs/pat'] });

  test('memberServers: optIn は許した名の時だけ渡す。許したが宣言に無い名は missing', () => {
    expect(Object.keys(memberServers({ read, write }).servers)).toEqual(['read']);
    expect(Object.keys(memberServers({ read, write }, ['write'], 'software-engineer').servers)).toEqual(['read', 'write']);
    expect(memberServers({ read, write }, ['write', 'read', 'gone'], 'software-engineer').missing).toEqual(['read', 'gone']);
    // roles の無い optIn の項は、課題のメンバー（4 つの役）にだけ渡す（名簿に許しが残っても。review-6 の指摘 1）。
    expect(memberServers({ read, write }, ['write'], 'visual-designer')).toEqual({ servers: { read }, missing: ['write'] });
    expect(memberServers({ read, write }, ['write']).missing).toEqual(['write']);
  });

  test('mcpDenies: 渡す server の道具と、どのメンバーにも守る file の Read・Edit（絶対の path は // を頭に）', () => {
    const { servers } = memberServers({ read, write });
    expect(mcpDenies(servers, { read, write })).toEqual([
      'mcp__read__create_entity',
      'mcp__read__patch_entity',
      'Read(~/.config/g/writer-password)',
      'Edit(~/.config/g/writer-password)',
      'Read(//abs/pat)',
      'Edit(//abs/pat)',
    ]);
  });

  test('touchesProtected: 守る file の名か、その server の headersHelper の名を字に含む命令', () => {
    expect(touchesProtected('cat ~/.config/g/writer-password', { read, write })).toBe('writer-password');
    expect(touchesProtected('/r/g/bin/om-mcp-write-headers | jq .', { read, write })).toBe('om-mcp-write-headers');
    expect(touchesProtected('cat ~/.config/g/reader-token', { read, write })).toBeUndefined();
    expect(touchesProtected('/r/g/bin/om h', { read, write })).toBeUndefined();
    // headersHelper は動かす形だけを止める。直す・見る命令は通す（review-10 の指摘 1）
    expect(touchesProtected('sh /r/g/bin/om-mcp-write-headers', { read, write })).toBe('om-mcp-write-headers');
    expect(touchesProtected('cd /r/g && bin/om-mcp-write-headers', { read, write })).toBe('om-mcp-write-headers');
    expect(touchesProtected('env A=1 bash -x bin/om-mcp-write-headers', { read, write })).toBe('om-mcp-write-headers');
    for (const ok of ['shellcheck bin/om-mcp-write-headers', 'git add bin/om-mcp-write-headers', 'git show HEAD:bin/om-mcp-write-headers', 'rg PAT bin/om-mcp-write-headers']) {
      expect(touchesProtected(ok, { read, write })).toBeUndefined();
    }
  });

  test('roster mcp check: optIn の server は確かめずに、許したメンバーだけに渡すと出す', () => {
    const r = mcpCheckLines({ read, write }, [['read', { ok: true }]], ['write']);
    expect(r.code).toBe(0);
    expect(r.lines[1]).toMatch(/^write: 許したメンバー（roster assign --mcp write）だけに渡す。確かめていない/);
  });
});

describe('合わせる（composeRolesConfig の mcp）', () => {
  test('同じ名を、違う headersHelper の file（別の repo の bin/h）で宣言したら止める', () => {
    const project = tree({
      '': { folders: ['glossary', 'other'] },
      'glossary': { mcp: { om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'bin/h' } } },
      'other': { mcp: { om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'bin/h' } } },
    });
    expect(() => composeRolesConfig(project)).toThrow(/mcp\.om を glossary・other が違う url・headersHelper・command・env・optIn・roles で宣言/);
  });

  test('同じ名・同じ url と file なら、deny を足し合わせる', () => {
    const project = tree({
      '': { mcp: { om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'g/bin/h', deny: ['patch_entity'] } }, folders: ['g'] },
      'g': { mcp: { om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'bin/h', deny: ['create_entity', 'patch_entity'], doc: 'docs/mcp.md' } } },
    });
    expect(composeRolesConfig(project).mcp.om).toEqual({ url: 'http://127.0.0.1:8808/mcp', headersHelper: join(project, 'g', 'bin/h'), deny: ['patch_entity', 'create_entity'], doc: join(project, 'g', 'docs/mcp.md'), from: ['この folder', 'g'], files: [join(project, '.claude', 'roles', 'config.jsonc'), join(project, 'g', '.claude', 'roles', 'config.jsonc')] });
  });

  test('同じ file を指す宣言は、deny を足し合わせて 1 つにする', () => {
    const project = tree({ '': { folders: ['g'] }, 'g': { mcp: { om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: 'bin/h', deny: ['patch_entity'], doc: 'docs/mcp.md' } } } });
    const { mcp } = composeRolesConfig(project);
    expect(mcp).toEqual({ om: { url: 'http://127.0.0.1:8808/mcp', headersHelper: join(project, 'g', 'bin/h'), deny: ['patch_entity'], doc: join(project, 'g', 'docs/mcp.md'), from: ['g'], files: [join(project, 'g', '.claude', 'roles', 'config.jsonc')] } });
  });

  test('宣言が無ければ空', () => {
    expect(composeRolesConfig(tree({ '': { tracker: 'none' } })).mcp).toEqual({});
  });
});

const om = (over: Partial<McpHttpServer> = {}): McpHttpServer => ({ url: 'http://127.0.0.1:8808/mcp', headersHelper: '/r/g/bin/om h', deny: ['create_entity', 'patch_entity'], ...over });

describe('Claude Code に渡す物', () => {
  test('--mcp-config の JSON（headersHelper は shell が読むので引用する）と deny の並び', () => {
    expect(mcpConfigJson({ openmetadata: om() })).toEqual({ mcpServers: { openmetadata: { type: 'http', url: 'http://127.0.0.1:8808/mcp', headersHelper: '\'/r/g/bin/om h\'' } } });
    expect(mcpDenies({ openmetadata: om(), x: om({ deny: [] }) })).toEqual(['mcp__openmetadata__create_entity', 'mcp__openmetadata__patch_entity']);
  });

  test('file の名は、名簿と同じく Key の / や # を _ に替える', () => {
    expect(mcpConfigName('owner/repo#12')).toBe(join('mcp', 'owner_repo_12.jsonc'));
    expect(mcpConfigName('t-x7k2.staff')).toBe(join('mcp', 't-x7k2.staff.jsonc'));
  });

  test('書いた file は、ほかの roster の命令が起こる時の名の替え（migrateLegacyJson）に消されない', () => {
    const state = new State(join(dir, `state-${n++}`));
    const file = writeMcpConfig(state, 't-x.swe', { openmetadata: om() }) ?? '';
    migrateLegacyJson(state.dir);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(mcpConfigJson({ openmetadata: om() }));
  });

  test('宣言があれば状態の folder に書いて path を返す。無ければ書かずに undefined', () => {
    const state = new State(join(dir, `state-${n++}`));
    expect(writeMcpConfig(state, 't-x.swe', {})).toBeUndefined();
    const file = writeMcpConfig(state, 't-x.swe', { openmetadata: om() });
    expect(file).toBe(join(state.dir, 'mcp', 't-x.swe.jsonc'));
    expect(JSON.parse(readFileSync(file ?? '', 'utf8'))).toEqual(mcpConfigJson({ openmetadata: om() }));
  });
});

describe('memberMcp（メンバーを起こすたびに組む）', () => {
  test('宣言があれば file と deny、無ければ旗を付けない', () => {
    const state = new State(join(dir, `state-${n++}`));
    expect(memberMcp({ mcp: { openmetadata: om() } }, state, 't-x.swe')).toEqual({ file: join(state.dir, 'mcp', 't-x.swe.jsonc'), deny: ['mcp__openmetadata__create_entity', 'mcp__openmetadata__patch_entity'] });
    expect(memberMcp({ mcp: {} }, state, 't-y.swe')).toEqual({ deny: [] });
  });
});

describe('確かめる（probeMcp・runHeadersHelper）', () => {
  const env = { PATH: process.env.PATH };

  test('headersHelper の header で initialize を送り、答えればつながる', async () => {
    seen = [];
    const helper = script('good', `printf '{"Authorization": "Bearer good"}'`);
    expect(await probeMcp(om({ url: `${base}/mcp`, headersHelper: helper }), env)).toEqual({ ok: true });
    expect(seen[0]?.auth).toBe('Bearer good');
    expect(JSON.parse(seen[0]?.body ?? '{}')).toMatchObject({ method: 'initialize' });
  });

  test('つながらない訳を 1 行で返す（token の値は書かない）', async () => {
    const bad = script('bad', `printf '{"Authorization": "Bearer secret-value"}'`);
    const r401 = await probeMcp(om({ url: `${base}/mcp`, headersHelper: bad }), env);
    expect(r401).toEqual({ ok: false, reason: `${base}/mcp が 401 を返しました（token が違う・期限切れ・取り消された）` });
    expect(JSON.stringify(r401)).not.toContain('secret-value');
    const good = script('good', `printf '{"Authorization": "Bearer good"}'`);
    expect(await probeMcp(om({ url: `${base}/notmcp`, headersHelper: good }), env)).toEqual({ ok: false, reason: `${base}/notmcp の答えが MCP の initialize の答えではありません` });
    expect((await probeMcp(om({ url: 'http://127.0.0.1:1/mcp', headersHelper: good }), env)).ok).toBe(false);
    expect(await probeMcp(om({ url: `${base}/rpcerror`, headersHelper: good }), env)).toEqual({ ok: false, reason: `${base}/rpcerror が initialize を断りました: no result for you` });
    expect(await probeMcp(om({ url: `${base}/sse`, headersHelper: good }), env)).toEqual({ ok: true });
  });

  test('headersHelper が無い・動かせない・落ちる・JSON でない', () => {
    expect(runHeadersHelper(join(dir, 'nope'), env)).toEqual({ reason: `headersHelper の file がありません: ${join(dir, 'nope')}` });
    const noexec = script('noexec', 'true', 0o644);
    expect(runHeadersHelper(noexec, env)).toEqual({ reason: `headersHelper の file を動かせません（実行の権限が無い）: ${noexec}` });
    expect(runHeadersHelper(script('fail', 'echo "token の file が読めない: /x/token" >&2; exit 1'), env)).toEqual({ reason: 'headersHelper が 1 で終わりました: token の file が読めない: /x/token' });
    const leaky = runHeadersHelper(script('leaky', 'echo "+ printf Bearer eyJhbGciOiJSUzI1NiJ9.payload-part.sig" >&2; exit 1'), env);
    expect(leaky).toEqual({ reason: 'headersHelper が 1 で終わりました: + printf Bearer ***' });
    const notjson = script('notjson', 'echo Bearer x');
    expect(runHeadersHelper(notjson, env)).toEqual({ reason: `headersHelper の出力が、字の値の JSON の object ではありません: ${notjson}` });
  });
});

describe('redact', () => {
  test('Bearer の後と、長い英数字の並びを伏せる。短い語と path は残す', () => {
    expect(redact('Authorization: Bearer abc.def')).toBe('Authorization: Bearer ***');
    const jwt = ['header-part', 'payload-part', 'sig'].join('.');
    expect(redact(`token=${jwt} end`)).toBe('token=*** end');
    expect(redact(`key=${'a'.repeat(40)} end`)).toBe('key=*** end');
    expect(redact('om-mcp-headers: token の file が読めない: /Users/me/.config/glossary/openmetadata-reader-token（docs/src/mcp.md）'))
      .toBe('om-mcp-headers: token の file が読めない: /Users/me/.config/glossary/openmetadata-reader-token（docs/src/mcp.md）');
  });
});

describe('警告と roster mcp check', () => {
  test('全てつながれば、警告は出さない', () => {
    expect(mcpWarning({ om: om() }, [['om', { ok: true }]])).toEqual([]);
    expect(mcpCheckLines({ om: om() }, [['om', { ok: true }]])).toEqual({ lines: ['om: つながる（http://127.0.0.1:8808/mcp・止める道具 2）'], code: 0 });
  });

  test('つながらない server を、訳・宣言・設定の仕方の頁と並べる', () => {
    const lines = mcpWarning({ om: om({ from: ['../glossary'], files: ['/r/g/.claude/roles/config.jsonc'], doc: '/r/g/docs/src/mcp.md' }) }, [['om', { ok: false, reason: 'headersHelper が 1 で終わりました' }]]);
    expect(lines[1]).toBe('⚠ 警告: MCP の server につながりません: om');
    expect(lines).toContain('  om: headersHelper が 1 で終わりました');
    expect(lines).toContain('    このメンバーの Claude Code では mcp__om__* の道具が使えません（ほかは動く）。');
    expect(lines).toContain('    宣言: /r/g/.claude/roles/config.jsonc の mcp.om（url http://127.0.0.1:8808/mcp・headersHelper /r/g/bin/om h）');
    expect(lines).toContain('    設定の仕方（token の置き場・server の起こし方）: /r/g/docs/src/mcp.md');
    expect(mcpCheckLines({ om: om() }, [['om', { ok: false, reason: 'x' }]]).code).toBe(1);
  });

  test('宣言が無ければ、check は 0 で 1 行', async () => {
    expect(await probeAll({}, {})).toEqual([]);
    expect(mcpCheckLines({}, [])).toEqual({ lines: ['MCP の宣言（config.jsonc の mcp）がありません。メンバーに MCP の server を渡していません'], code: 0 });
  });
});

describe('stdio の server と役の限り（roles。AI-136）', () => {
  test('読む: command は repo の中の path を絶対に、env は名と 1 行の値、roles は役の名', () => {
    const root = tree({ '': null });
    const servers = mcpField({ bl: { command: 'scripts/blender-mcp', env: { BLENDER_MCP_HOST: '127.0.0.1', BLENDER_MCP_PORT: '9876' }, optIn: true, roles: ['visual-designer', 'visual-designer'], deny: ['x_for_cli'] } }, configFileIn(root));
    expect(servers).toEqual({ bl: { command: join(root, 'scripts/blender-mcp'), env: { BLENDER_MCP_HOST: '127.0.0.1', BLENDER_MCP_PORT: '9876' }, deny: ['x_for_cli'], optIn: true, roles: ['visual-designer'] } });
    expect(mcpField({ bl: { command: 'bin/s' } }, configFileIn(root)).bl).toEqual({ command: join(root, 'bin/s'), env: {}, deny: [] });
  });

  test.each([
    [{ bl: { command: 'bin/s', url: 'http://127.0.0.1/mcp' } }, /どちらかだけ/],
    [{ bl: { command: 'bin/s', headersHelper: 'h' } }, /どちらかだけ/],
    [{ bl: { command: '/usr/bin/s' } }, /絶対の path は書けません/],
    [{ bl: { command: '../x/s' } }, /\.\. で外へ出られません/],
    [{ bl: { command: 'bin/s', env: { lower: 'x' } } }, /env は/],
    [{ bl: { command: 'bin/s', env: { A: 1 } } }, /env は/],
    [{ bl: { command: 'bin/s', env: { A: 'x\ny' } } }, /env は/],
    [{ bl: { command: 'bin/s', env: ['A'] } }, /env は/],
    [{ bl: { url: 'http://127.0.0.1/mcp', headersHelper: 'h', env: { A: 'x' } } }, /env は、command の在る/],
    [{ bl: { command: 'bin/s', roles: [] } }, /roles は/],
    [{ bl: { command: 'bin/s', roles: ['tpm'] } }, /roles は/],
    [{ bl: { command: 'bin/s', roles: ['staff-engineer'] } }, /roles は/],
    [{ bl: { command: 'bin/s', roles: 'visual-designer' } }, /roles は/],
  ])('形が違えば止める: %j', (value, message) => {
    expect(() => mcpField(value, configFileIn(tree({ '': null })))).toThrow(message);
  });

  test('守りだけの項は command も無い項だけ（command の在る項は渡す server）', () => {
    const file = configFileIn(tree({ '': null }));
    expect(mcpGuardField({ bl: { command: 'bin/s', deny: ['a'] }, g: { deny: ['b'] } }, file)).toEqual({ g: { deny: ['b'] } });
  });

  // 同じ file（g/bin/s）を、上の folder と g の両方から名指す（command の絶対の path が同じなので、ほかの欄の比べが効く）。
  const twice = (top: Record<string, unknown>, g: Record<string, unknown>): string => tree({
    '': { folders: ['g'], mcp: { bl: { command: 'g/bin/s', ...top } } },
    'g': { mcp: { bl: { command: 'bin/s', ...g } } },
  });

  test('同じ command の file でも、env の値・roles・optIn が違えば止める', () => {
    expect(() => composeRolesConfig(twice({ env: { A: 'x' } }, { env: { A: 'y' } }))).toThrow(/mcp\.bl を この folder・g が違う url・headersHelper・command・env・optIn・roles で宣言/);
    expect(() => composeRolesConfig(twice({ roles: ['visual-designer'] }, { roles: ['software-engineer'] }))).toThrow(/違う url・headersHelper・command・env・optIn・roles/);
    expect(() => composeRolesConfig(twice({ roles: ['visual-designer'] }, {}))).toThrow(/違う url・headersHelper・command・env・optIn・roles/);
    expect(() => composeRolesConfig(twice({ optIn: true }, {}))).toThrow(/違う url・headersHelper・command・env・optIn・roles/);
  });

  test('env の名の並び・roles の並びだけが違うなら同じと見て、deny を足す', () => {
    const project = twice({ env: { A: 'x', B: 'y' }, roles: ['visual-designer', 'software-engineer'], deny: ['a'] }, { env: { B: 'y', A: 'x' }, roles: ['software-engineer', 'visual-designer'], deny: ['b'] });
    expect(composeRolesConfig(project).mcp.bl).toMatchObject({ command: join(project, 'g', 'bin/s'), deny: ['a', 'b'] });
  });

  test('違う command の file なら止める', () => {
    const project = tree({ '': { folders: ['a', 'b'] }, 'a': { mcp: { bl: { command: 'bin/s' } } }, 'b': { mcp: { bl: { command: 'bin/s' } } } });
    expect(() => composeRolesConfig(project)).toThrow(/mcp\.bl を a・b が違う/);
  });

  test('env の NUL・null と、symlink を解いた先が repo の外の command は止める（まだ無い file は字だけで見る）', () => {
    const root = tree({ '': null });
    const file = configFileIn(root);
    expect(() => mcpField({ bl: { command: 'bin/s', env: { A: 'x\u0000y' } } }, file)).toThrow(/env は/);
    expect(() => mcpField({ bl: { command: 'bin/s', env: null } }, file)).toThrow(/env は/);
    mkdirSync(join(root, 'bin'), { recursive: true });
    symlinkSync(script('outside', 'exit 0'), join(root, 'bin', 'out'));
    expect(() => mcpField({ bl: { command: 'bin/out' } }, file)).toThrow(/symlink を解いた先も、この repo の中の file/);
    writeFileSync(join(root, 'bin', 'real'), '#!/bin/sh\n', { mode: 0o755 });
    symlinkSync(join(root, 'bin', 'real'), join(root, 'bin', 'in'));
    expect(mcpField({ bl: { command: 'bin/in' } }, file).bl?.command).toBe(join(root, 'bin', 'in'));
    expect(mcpField({ bl: { command: 'bin/not-yet' } }, file).bl?.command).toBe(join(root, 'bin', 'not-yet'));
    // 宛先の無い symlink（その path か親）は断る（後で宛先を作れば外の file を起こせるため。review-7 の提案 2）。
    symlinkSync(join(dir, `nowhere-${n++}`), join(root, 'bin', 'dangling'));
    expect(() => mcpField({ bl: { command: 'bin/dangling' } }, file)).toThrow(/宛先の無い symlink があります/);
    symlinkSync(join(dir, `nowhere-${n++}`), join(root, 'tools'));
    expect(() => mcpField({ bl: { command: 'tools/s' } }, file)).toThrow(/宛先の無い symlink があります/);
  });

  const blender: McpServer = { command: '/r/scripts/blender-mcp', env: { BLENDER_MCP_PORT: '9876' }, deny: ['execute_blender_code_for_cli'], optIn: true, roles: ['visual-designer'] };

  test('touchesProtected: protect の在る stdio の server は、その command を動かす形を止める（見る・直す命令は通す。review-7 の指摘 1）', () => {
    const guarded: McpServer = { ...blender, protect: ['~/.config/x/pw'] };
    expect(touchesProtected('/r/scripts/blender-mcp', { guarded })).toBe('blender-mcp');
    expect(touchesProtected('sh scripts/blender-mcp', { guarded })).toBe('blender-mcp');
    expect(touchesProtected('shellcheck scripts/blender-mcp', { guarded })).toBeUndefined();
    expect(touchesProtected('/r/scripts/blender-mcp', { blender })).toBeUndefined();
  });

  test('--mcp-config の stdio の項（command は shell を通らないので引用しない）', () => {
    expect(mcpConfigJson({ blender, om: om() })).toEqual({ mcpServers: {
      blender: { type: 'stdio', command: '/r/scripts/blender-mcp', args: [], env: { BLENDER_MCP_PORT: '9876' } },
      om: { type: 'http', url: 'http://127.0.0.1:8808/mcp', headersHelper: '\'/r/g/bin/om h\'' },
    } });
  });

  test('memberServers: roles の在る項は、許した名でも、その役の時だけ渡す（起こす時の照らし）。役が合わない許しは missing', () => {
    const open = om({ roles: ['software-engineer'] });
    expect(Object.keys(memberServers({ blender, open }, ['blender'], 'visual-designer').servers)).toEqual(['blender']);
    expect(memberServers({ blender, open }, ['blender'], 'software-engineer')).toEqual({ servers: { open }, missing: ['blender'] });
    // TPM メンバー（役を渡さない）には、roles の在る項を渡さない。
    expect(memberServers({ blender, open, read: om() }).servers).toEqual({ read: om() });
    expect(roleAllows(om(), undefined)).toBe(true);
    expect(roleAllows(blender, undefined)).toBe(false);
  });

  test('memberMcp: 名簿の許しが残っていても、役が合わなければ --mcp-config に書かず、deny にも足さない', () => {
    const state = new State(join(dir, `state-${n++}`));
    const ok = memberMcp({ mcp: { blender } }, state, 'vd', ['blender'], 'visual-designer');
    expect(ok.deny).toEqual(['mcp__blender__execute_blender_code_for_cli']);
    expect(JSON.parse(readFileSync(ok.file ?? '', 'utf8'))).toEqual({ mcpServers: { blender: { type: 'stdio', command: '/r/scripts/blender-mcp', args: [], env: { BLENDER_MCP_PORT: '9876' } } } });
    const no = memberMcp({ mcp: { blender } }, state, 'swe', ['blender'], 'software-engineer');
    expect(no).toEqual({ deny: [], missing: ['blender'] });
  });

  describe('確かめる（probeStdio）', () => {
    const reply = (line: string): string => script('mcp', `read l\nprintf '%s\\n' '${line}'\nsleep 5`);
    test('initialize に result で答えれば つながる。env を足して起こす', async () => {
      const marker = join(dir, `env-${n++}`);
      const file = script('mcp', `read l\nprintf '%s' "$BLENDER_MCP_PORT" > '${marker}'\nprintf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{}}'\nsleep 5`);
      expect(await probeMcp({ command: file, env: { BLENDER_MCP_PORT: '9876' }, deny: [] }, {})).toEqual({ ok: true });
      expect(readFileSync(marker, 'utf8')).toBe('9876');
    });
    test('ほかの行を飛ばし、id 1 の答えを読む', async () => {
      const file = script('mcp', `read l\necho 'log line'\nprintf '%s\\n' '{"jsonrpc":"2.0","method":"x"}' '{"jsonrpc":"2.0","id":1,"result":{}}'\nsleep 5`);
      expect(await probeMcp({ command: file, env: {}, deny: [] }, {})).toEqual({ ok: true });
    });
    /** pid の process が居るか（片付け待ちの zombie は居ない物と見る。親が init に替わった子孫は、少し遅れて片付く）。 */
    const alive = (pid: number): boolean => {
      const r = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
      // ps は pid が無いと 1 で終わる。ほかの落ち（旗を読まない ps など）は、確かめが効かないので投げる。
      if (r.error !== undefined || (r.status !== 0 && r.status !== 1)) throw new Error(`ps で pid ${pid} を見られません: ${r.error?.message ?? r.stderr}`);
      const stat = r.stdout.trim();
      return stat !== '' && !stat.startsWith('Z');
    };
    test('alive は、居る process を居ると見る（確かめが効いている）', () => {
      expect(alive(process.pid)).toBe(true);
    });
    test('答えてすぐ終わる server は つながる（exit が出力の読み切りより先に来ても）', async () => {
      const file = script('mcp', `read l\nprintf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{}}'\nexit 0`);
      expect(await probeMcp({ command: file, env: {}, deny: [] }, {})).toEqual({ ok: true });
    });
    test('答えない server は時間切れ。SIGTERM を受けない子と、子が起こした子孫も止めてから返す', async () => {
      const pids = join(dir, `pids-${n++}`);
      const file = script('mcp', `trap '' TERM\nsleep 30 &\necho "$$ $!" > '${pids}'\nwhile :; do sleep 1; done`);
      const started = Date.now();
      expect(await probeStdio({ command: file, env: {}, deny: [] }, {}, 300)).toEqual({ ok: false, reason: `${file} が 0.3 秒の内に initialize に答えません` });
      expect(Date.now() - started).toBeLessThan(5000);
      const [self, child] = readFileSync(pids, 'utf8').trim().split(' ').map(Number);
      expect(alive(self ?? 0)).toBe(false);
      expect(alive(child ?? 0)).toBe(false);
    });
    test('答えた後も、残る子孫を止める', async () => {
      const pids = join(dir, `pids-${n++}`);
      const file = script('mcp', `sleep 30 &\necho "$!" > '${pids}'\nread l\nprintf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{}}'\nwhile :; do sleep 1; done`);
      expect(await probeMcp({ command: file, env: {}, deny: [] }, {})).toEqual({ ok: true });
      expect(alive(Number(readFileSync(pids, 'utf8').trim()))).toBe(false);
    });
    test('起こしの同期の誤り（env の NUL）は、値を出さずに ok でない答えにする', async () => {
      const r = await probeStdio({ command: script('mcp', 'exit 0'), env: { SECRET: 'x\u0000leak' }, deny: [] }, {});
      expect(r.ok).toBe(false);
      expect(r.ok ? '' : r.reason).toMatch(/を起こせません（/);
      expect(r.ok ? '' : r.reason).not.toContain('leak');
    });
    test('断り・答える前の終わり・file が無い・実行できない', async () => {
      expect(await probeMcp({ command: reply('{"jsonrpc":"2.0","id":1,"error":{"message":"no"}}'), env: {}, deny: [] }, {})).toMatchObject({ ok: false, reason: expect.stringMatching(/initialize を断りました: no$/) as string });
      expect(await probeMcp({ command: script('mcp', 'echo boom >&2\nexit 3'), env: {}, deny: [] }, {})).toMatchObject({ ok: false, reason: expect.stringMatching(/答える前に 3 で終わりました: boom$/) as string });
      expect(await probeMcp({ command: join(dir, 'nope'), env: {}, deny: [] }, {})).toEqual({ ok: false, reason: `command の file がありません: ${join(dir, 'nope')}` });
      expect(await probeMcp({ command: script('mcp', 'exit 0', 0o644), env: {}, deny: [] }, {})).toMatchObject({ ok: false, reason: expect.stringMatching(/実行の権限が無い/) as string });
    });
  });

  test('警告と check の行は、stdio の server を command で名指す', () => {
    const lines = mcpWarning({ blender }, [['blender', { ok: false, reason: 'x' }]]);
    expect(lines.join('\n')).toContain('mcp.blender（command /r/scripts/blender-mcp）');
    expect(mcpCheckLines({ blender }, [['blender', { ok: true }]]).lines[0]).toBe('blender: つながる（/r/scripts/blender-mcp・止める道具 1）');
    const limited = { ...blender, optIn: undefined };
    expect(mcpCheckLines({ limited }, [], [], ['limited'])).toEqual({ code: 0, lines: [expect.stringMatching(/^limited: 役の限り（roles: visual-designer）の外なので、確かめていない/) as string] });
  });
});
