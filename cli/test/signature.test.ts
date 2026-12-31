// 公開の repo へ出す字の署名の当て（signature.ts。local-36）。gh repo view は作り物の答え、git は手元の作り物の repo（origin の URL だけを置き、網に出ない）。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { exec, type Exec } from '../src/exec.ts';
import { localIssuesClient } from '../src/local-issues.ts';
import { outboundGuard, outboundPush, pushOutbound } from '../src/outbound.ts';
import { pushSignature, signatureGuard, signaturesIn } from '../src/signature.ts';
import { State } from '../src/state.ts';

const SESSION = 'Claude-Session: https://claude.ai/code/session_x';
const GENERATED = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
const CO = 'Co-Authored-By: Claude <noreply@anthropic.com>';

/** 出してよい owner を example-user にした、作り物の local-issues（出してよい owner の repo は当てないので、字は見ない）。 */
let server: Server;
let localIssues = '';
beforeAll(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(req.url === '/settings/allowed-owners' ? { owners: ['example-user'] } : { checked: false, matches: [] }));
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  localIssues = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
});
const outboundCtx = (run: Exec) => ({ env: { ROSTER_LOCAL_ISSUES_URL: localIssues }, clients: { localIssues: (u: string) => localIssuesClient(u) } as Context['clients'], exec: run });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'roster-signature-'));
  dirs.push(d);
  return d;
}

/** gh repo view の作り物の答え（repo → visibility。無い repo は落ちる）と、打った gh の命令の控え。git は本物を打つ。 */
function fakeExec(visibility: Record<string, string>): { run: Exec, gh: string[][] } {
  const gh: string[][] = [];
  const run: Exec = (cmd, args, options) => {
    if (cmd !== 'gh') return exec(cmd, args, options);
    gh.push(args);
    const v = args[0] === 'repo' && args[1] === 'view' ? visibility[args[2] ?? ''] : undefined;
    return v === undefined ? { status: 1, stdout: '', stderr: 'GraphQL: Could not resolve to a Repository' } : { status: 0, stdout: `${v}\n`, stderr: '' };
  };
  return { run, gh };
}

/** origin を `https://github.com/<origin>.git` にした、commit 1 つの repo。 */
function repo(origin: string): string {
  const dir = tmp();
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', `https://github.com/${origin}.git`);
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', 'a.txt');
  git(dir, 'commit', '-q', '-m', 'first');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return dir;
}
function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' }).trim();
}
/** 文を file で渡して commit する（文は改行を含む）。 */
function commit(dir: string, message: string): string {
  const f = join(tmp(), 'msg.txt');
  writeFileSync(f, message);
  writeFileSync(join(dir, 'a.txt'), `${message.length}\n`);
  git(dir, 'commit', '-q', '-a', '-F', f);
  return git(dir, 'rev-parse', 'HEAD');
}

describe('署名の字を見分ける', () => {
  test('session の link は行の頭、Generated with はどこでも。Co-Authored-By と文の中の言及は当てない', () => {
    expect(signaturesIn(`題\n\n本文\n\n${CO}\n${SESSION}\n`)).toEqual(['『Claude-Session:』の行']);
    expect(signaturesIn(`本文\n\n${GENERATED}\n`)).toEqual(['『Generated with [Claude Code]』']);
    expect(signaturesIn(`> ${SESSION}\n${GENERATED}`)).toHaveLength(2);
    expect(signaturesIn(`題\n\n${CO}\n`)).toEqual([]);
    expect(signaturesIn('Claude-Session: の行を書かない守りを足す')).toHaveLength(1);
    expect(signaturesIn('題: 本文の Claude-Session: の行を書かない')).toEqual([]);
    expect(signaturesIn(`gh pr edit 3 --body "${SESSION}"`), '引用の始まりの直後').toHaveLength(1);
    expect(signaturesIn('Generated with Claude Code')).toEqual([]);
  });
});

describe('guard の分（git commit・gh pr create・gh pr edit）', () => {
  const PUBLIC = { 'example-user/pub': 'PUBLIC', 'example-user/priv': 'PRIVATE' };

  test('再現: 今の外へ出す字の当て（outboundGuard）は、出してよい owner の公開の repo へ署名を出す命令を通す', async () => {
    const dir = repo('example-user/pub');
    const { run } = fakeExec(PUBLIC);
    for (const command of [`git commit -m "local-36: x\n\n${SESSION}"`, `gh pr create --title x --body "${GENERATED}"`, `gh pr edit 3 --body "${SESSION}"`]) {
      expect(await outboundGuard(outboundCtx(run), command, dir, 'software-engineer'), command).toEqual({ allow: true });
      expect(signatureGuard({ exec: run }, command, dir).allow, command).toBe(false);
    }
  });

  test('公開の repo へ出す commit の文に署名が在れば止める。公開でない repo・Co-Authored-By だけは通す', () => {
    const { run, gh } = fakeExec(PUBLIC);
    const pub = repo('example-user/pub');
    const stopped = signatureGuard({ exec: run }, `git commit -m "local-36: x\n\n${CO}\n${SESSION}"`, pub);
    expect(stopped.allow).toBe(false);
    expect(!stopped.allow && stopped.reason).toMatch(/公開の repo（example-user\/pub）へ出す commit の文に、『Claude-Session:』の行が在ります/);
    expect(!stopped.allow && stopped.reason).toMatch(/除いて打ち直す: 命令の字（-m・--body の値・here-document の本文）から/);
    expect(signatureGuard({ exec: run }, `git commit -m "local-36: x\n\n${CO}"`, pub)).toEqual({ allow: true });
    expect(gh, '署名が無ければ gh を打たない').toHaveLength(1);
    expect(signatureGuard({ exec: run }, `git commit -m "x\n\n${SESSION}"`, repo('example-user/priv'))).toEqual({ allow: true });
  });

  test('commit の文の file（-F）を読み、file を書き替える 1 行を出す。その 1 行で除けば通る', () => {
    const { run } = fakeExec(PUBLIC);
    const pub = repo('example-user/pub');
    const msg = join(tmp(), 'msg.txt');
    writeFileSync(msg, `local-36: x\n\n本文\n\n${CO}\n${SESSION}\n`);
    const v = signatureGuard({ exec: run }, `git commit -F ${msg}`, pub);
    expect(v.allow).toBe(false);
    const fix = !v.allow ? /除いて打ち直す: (perl .+?) の後に/.exec(v.reason)?.[1] : undefined;
    expect(fix).toBeDefined();
    execFileSync('sh', ['-c', fix ?? 'false']);
    expect(readFileSync(msg, 'utf8')).toBe(`local-36: x\n\n本文\n\n${CO}\n`);
    expect(signatureGuard({ exec: run }, `git commit -F ${msg}`, pub)).toEqual({ allow: true });
  });

  test('gh pr create の --body-file・gh pr edit の -R と --body を当てる', () => {
    const { run } = fakeExec(PUBLIC);
    const priv = repo('example-user/priv');
    const body = join(tmp(), 'body.md');
    writeFileSync(body, `## 概要\n\nx\n\n${GENERATED}\n`);
    const created = signatureGuard({ exec: run }, `gh pr create -R example-user/pub --title "local-36: x" --body-file ${body}`, priv);
    expect(!created.allow && created.reason).toMatch(/公開の repo（example-user\/pub）へ出す本文.*『Generated with \[Claude Code\]』が在ります.*perl -i -ne/);
    // -R が無ければ作業 folder の origin を的にする。
    expect(signatureGuard({ exec: run }, `gh pr create --title x --body-file ${body}`, priv)).toEqual({ allow: true });
    expect(signatureGuard({ exec: run }, `gh pr edit 12 --repo example-user/pub --body "x\n\n${SESSION}"`, priv).allow).toBe(false);
    expect(signatureGuard({ exec: run }, `gh pr edit 12 --repo example-user/pub --body "x\n\n${CO}"`, priv)).toEqual({ allow: true });
  });

  test('公開かを読めない時は止める（署名を除けば通る）。origin の無い repo は通す', () => {
    const { run } = fakeExec({});
    const v = signatureGuard({ exec: run }, `git commit -m "x\n\n${SESSION}"`, repo('example-user/unknown'));
    expect(!v.allow && v.reason).toMatch(/公開かを gh repo view で読めないので止めた/);
    const bare = tmp();
    git(bare, 'init', '-q');
    expect(signatureGuard({ exec: run }, `git commit -m "x\n\n${SESSION}"`, bare)).toEqual({ allow: true });
  });
});

describe('roster push の分', () => {
  test('再現: 今の外へ出す字の当て（outboundPush）は署名の在る commit を通す。pushOutbound は止め、直す 1 行で除けば通る', async () => {
    const { run } = fakeExec({ 'example-user/pub': 'PUBLIC' });
    const dir = repo('example-user/pub');
    git(dir, 'switch', '-q', '-c', 'local-36/impl');
    commit(dir, 'local-36: 1\n');
    const signed = commit(dir, `local-36: 2\n\n本文\n\n${CO}\n${SESSION}\n`);
    commit(dir, `local-36: 3\n\n${GENERATED}\n`);
    const head = git(dir, 'rev-parse', 'HEAD');
    expect(await outboundPush(outboundCtx(run), dir, head)).toBeUndefined();

    const refusal = pushSignature({ exec: run }, dir, head);
    expect(refusal).toMatch(new RegExp(`公開の repo（example-user/pub）へ出す commit の文（${signed.slice(0, 7)}・[0-9a-f]{7}）に、『Claude-Session:』の行と『Generated with \\[Claude Code\\]』が在ります`));
    const fix = /除いて打ち直す: (.+?) の後に roster push --force-with-lease/.exec(refusal ?? '')?.[1];
    expect(fix).toContain(`${signed.slice(0, 12)}^..HEAD`);
    execFileSync('sh', ['-c', fix ?? 'false'], { cwd: dir, stdio: 'ignore' });
    const fixed = git(dir, 'rev-parse', 'HEAD');
    expect(git(dir, 'log', '--format=%B', '-1', `${fixed}~1`)).toBe(`local-36: 2\n\n本文\n\n${CO}`);
    expect(git(dir, 'log', '--format=%s', '-3', fixed).split('\n')).toEqual(['local-36: 3', 'local-36: 2', 'local-36: 1']);
    expect(pushSignature({ exec: run }, dir, fixed)).toBeUndefined();
  });

  test('origin に在る commit は見ない。公開でない repo は通す', () => {
    const { run, gh } = fakeExec({ 'example-user/priv': 'PRIVATE', 'example-user/pub': 'PUBLIC' });
    const pub = repo('example-user/pub');
    commit(pub, `x\n\n${SESSION}\n`);
    git(pub, 'update-ref', 'refs/remotes/origin/feat', 'HEAD');
    commit(pub, `y\n\n${CO}\n`);
    expect(pushSignature({ exec: run }, pub, git(pub, 'rev-parse', 'HEAD'))).toBeUndefined();
    expect(gh).toHaveLength(0);
    const priv = repo('example-user/priv');
    expect(pushSignature({ exec: run }, priv, commit(priv, `x\n\n${SESSION}\n`))).toBeUndefined();
  });

  test('pushOutbound が、外へ出す字の当てと署名の訳をつなぐ', async () => {
    const { run } = fakeExec({ 'example-user/pub': 'PUBLIC' });
    const dir = repo('example-user/pub');
    git(dir, 'switch', '-q', '-c', 'local-36/impl');
    const sha = commit(dir, `local-36: x\n\n${SESSION}\n`);
    const got = await pushOutbound({ ...outboundCtx(run), state: new State(join(tmp(), 'org')) }, dir);
    expect(got?.sha).toBe(sha);
    expect(got?.refusal).toMatch(/公開の repo（example-user\/pub）へ出す commit の文/);
  });
});
