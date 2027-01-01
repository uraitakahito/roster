// 公開の repo へ出す字の署名の当て（signature.ts。local-36）。gh repo view は作り物の答え、git は手元の作り物の repo（origin の URL だけを置き、網に出ない）。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { exec, type Exec } from '../src/exec.ts';
import { localIssuesClient } from '../src/local-issues.ts';
import { outboundGuard, outboundPush, repoOf } from '../src/outbound.ts';
import { pushGate, pushSignature, signatureGuard, signaturesIn } from '../src/signature.ts';
import { State } from '../src/state.ts';

const SESSION = 'Claude-Session: https://claude.ai/code/session_x';
const GENERATED = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
const CO = 'Co-Authored-By: Claude <noreply@anthropic.com>';
const VIS = { 'example-user/pub': 'PUBLIC', 'example-user/priv': 'PRIVATE' };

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

/**
 * gh repo view の作り物（repo → visibility。無い repo は落ちる）と、打った gh の命令の控え。repo を名指さなければ、gh と同じく GH_REPO、
 * 無ければ cwd の origin を読む。fail に当たる git の命令は落とす。ほかの git は本物を打つ。
 */
function fakeExec(visibility: Record<string, string>, fail?: (args: string[]) => boolean): { run: Exec, gh: string[][] } {
  const gh: string[][] = [];
  const run: Exec = (cmd, args, options) => {
    if (cmd === 'git' && fail?.(args) === true) return { status: 128, stdout: '', stderr: 'fatal: 作り物の落ち' };
    if (cmd !== 'gh') return exec(cmd, args, options);
    gh.push(args);
    if (args[0] !== 'repo' || args[1] !== 'view') return { status: 1, stdout: '', stderr: 'unknown' };
    const named = args[2]?.startsWith('-') === false ? args[2] : undefined;
    const origin = exec('git', ['remote', 'get-url', 'origin'], options?.cwd === undefined ? {} : { cwd: options.cwd });
    const repo = named ?? options?.env?.GH_REPO ?? (origin.status === 0 ? repoOf(origin.stdout.trim()) : undefined);
    const v = repo === undefined ? undefined : visibility[repo.toLowerCase()];
    return v === undefined ? { status: 1, stdout: '', stderr: 'GraphQL: Could not resolve to a Repository' } : { status: 0, stdout: `${repo} ${v}\n`, stderr: '' };
  };
  return { run, gh };
}
const ctx = (run: Exec) => ({ exec: run, env: {} });

/** origin を `https://github.com/<origin>.git` にした、commit 1 つの repo（origin/main をその commit に置く）。 */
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
function commit(dir: string, message: string, file = 'a.txt'): string {
  const f = join(tmp(), 'msg.txt');
  writeFileSync(f, message);
  writeFileSync(join(dir, file), `${message}\n`);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-F', f);
  return git(dir, 'rev-parse', 'HEAD');
}
const reasonOf = (v: { allow: boolean, reason?: string }): string => (v.allow ? '' : v.reason ?? '');

describe('署名の行を見分ける', () => {
  test('行の頭の session の link と Generated with の行だけ。Co-Authored-By と文の中の言及は当てない', () => {
    expect(signaturesIn(`題\n\n本文\n\n${CO}\n${SESSION}\n`)).toEqual(['『Claude-Session:』の行']);
    expect(signaturesIn(`本文\n\n${GENERATED}\n`)).toEqual(['『Generated with [Claude Code]』の行']);
    expect(signaturesIn('Generated with [Claude Code](https://claude.com/claude-code)')).toHaveLength(1);
    expect(signaturesIn(`> ${SESSION}\n>  ${GENERATED}`)).toHaveLength(2);
    expect(signaturesIn(`題\n\n${CO}\n`)).toEqual([]);
    expect(signaturesIn('説明文に "Claude-Session: …" と書く')).toEqual([]);
    expect(signaturesIn('PR の本文の Generated with [Claude Code] の行を止める')).toEqual([]);
  });
});

describe('guard の分（git commit・gh pr create・gh pr edit）', () => {
  test('再現: 今の外へ出す字の当て（outboundGuard）は、出してよい owner の公開の repo へ署名を出す命令を通す', async () => {
    const dir = repo('example-user/pub');
    const { run } = fakeExec(VIS);
    for (const command of [`git commit -m "local-36: x\n\n${SESSION}"`, `gh pr create --title x --body "${GENERATED}"`, `gh pr edit 3 --body "${SESSION}"`]) {
      expect(await outboundGuard(outboundCtx(run), command, dir, 'software-engineer'), command).toEqual({ allow: true });
      expect(signatureGuard(ctx(run), command, dir).allow, command).toBe(false);
    }
  });

  test('公開の repo へ出す commit の文に署名が在れば止める。公開でない repo・Co-Authored-By だけは通す。署名が無ければ gh を打たない', () => {
    const { run, gh } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    const stopped = signatureGuard(ctx(run), `git commit -m "local-36: x\n\n${CO}\n${SESSION}"`, pub);
    expect(reasonOf(stopped)).toMatch(/公開の repo（example-user\/pub）へ出す commit の文に、『Claude-Session:』の行が在ります/);
    expect(reasonOf(stopped)).toMatch(/除いて打ち直す: 命令の字（-m・--body の値・here-document の本文）から署名の行を消す/);
    expect(gh).toHaveLength(1);
    expect(signatureGuard(ctx(run), `git commit -m "local-36: x\n\n${CO}"`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), 'git commit -m "PR の本文の Generated with [Claude Code] の行を止める"', pub)).toEqual({ allow: true });
    expect(gh, '署名が無ければ gh を打たない').toHaveLength(1);
    expect(signatureGuard(ctx(run), `git commit -m "x\n\n${SESSION}"`, repo('example-user/priv'))).toEqual({ allow: true });
  });

  test('commit の文の file（-F）と here-document を読む。file を書き替える 1 行で除けば通り、文の中の言及は残る', () => {
    const { run } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    const msg = join(tmp(), 'msg.txt');
    writeFileSync(msg, `local-36: x\n\n説明文に "Claude-Session: …" と書く\n\n${CO}\n${SESSION}\n${GENERATED}\n`);
    const v = signatureGuard(ctx(run), `git commit -F ${msg}`, pub);
    const fix = /除いて打ち直す: (perl .+?) の後に/.exec(reasonOf(v))?.[1];
    expect(fix).toBeDefined();
    execFileSync('sh', ['-c', fix ?? 'false']);
    expect(readFileSync(msg, 'utf8')).toBe(`local-36: x\n\n説明文に "Claude-Session: …" と書く\n\n${CO}\n`);
    expect(signatureGuard(ctx(run), `git commit -F ${msg}`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `git commit -F - <<'EOF'\nlocal-36: x\n\n${SESSION}\nEOF`, pub).allow).toBe(false);
    expect(signatureGuard(ctx(run), `git commit -F - <<'EOF'\nlocal-36: x\n\n${CO}\nEOF`, pub)).toEqual({ allow: true });
  });

  test('gh の的: -R・PR の URL・GH_REPO・作業 folder の repo（公開と非公開を入れ替えても、書く先で決める。origin の無い所も）', () => {
    const { run } = fakeExec(VIS);
    const priv = repo('example-user/priv');
    const pub = repo('example-user/pub');
    const bare = tmp();
    git(bare, 'init', '-q');
    const body = join(tmp(), 'body.md');
    writeFileSync(body, `## 概要\n\nx\n\n${GENERATED}\n`);
    expect(reasonOf(signatureGuard(ctx(run), `gh pr create -R example-user/pub --title "local-36: x" --body-file ${body}`, priv))).toMatch(/公開の repo（example-user\/pub）へ出す本文.*『Generated with \[Claude Code\]』の行が在ります.*perl -CSD -i -ne/);
    expect(signatureGuard(ctx(run), `gh pr create --title x --body-file ${body}`, priv)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `gh pr create --title x --body-file ${body}`, pub).allow).toBe(false);
    // PR の URL の repo（review-1 の指摘 1）。
    expect(signatureGuard(ctx(run), `gh pr edit https://github.com/example-user/pub/pull/12 --body "x\n\n${SESSION}"`, priv).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr edit https://github.com/example-user/pub/pull/12 --body "x\n\n${SESSION}"`, bare).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr edit https://github.com/example-user/priv/pull/12 --body "x\n\n${SESSION}"`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `GH_REPO=example-user/priv gh pr edit 12 --body "${SESSION}"`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `GH_REPO=example-user/pub gh pr edit 12 --body "${SESSION}"`, priv).allow).toBe(false);
    // --body=<値> の値も行の頭から当てる。
    expect(signatureGuard(ctx(run), `gh pr edit 12 --repo example-user/pub --body="${SESSION}"`, priv).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr edit 12 --repo example-user/pub --body "x\n\n${CO}"`, priv)).toEqual({ allow: true });
  });

  test('cd の先の repo を的に読む。読めない folder の gh は止め、commit は通す（local-86）', () => {
    const { run, gh } = fakeExec(VIS);
    const priv = repo('example-user/priv');
    const pub = repo('example-user/pub');
    const home = { exec: run, env: { HOME: dirname(pub) } };
    const name = pub.split('/').at(-1) ?? '';
    expect(signatureGuard(home, `cd ~/${name} && git commit -m "x\n\n${SESSION}"`, priv).allow).toBe(false);
    expect(signatureGuard(home, `cd ${priv} && gh pr edit 12 --body "${SESSION}"`, pub)).toEqual({ allow: true });
    const before = gh.length;
    const dark = signatureGuard(home, `cd $X && gh pr edit 12 --body "${SESSION}"`, priv);
    expect(reasonOf(dark)).toMatch(/動かす folder を読めない。「cd \$X」の後.*公開かを gh repo view で読めないので止めた/);
    expect(gh.length, '読めない folder で gh repo view を打たない').toBe(before);
    expect(signatureGuard(home, `cd $X && git commit -m "x\n\n${SESSION}"`, priv)).toEqual({ allow: true });
  });

  test('Claude Code がふだん打つ -m・--body "$(cat <<\'EOF\' … EOF)" の形と、同じ命令の中で書く --body-file を当てる（review-2 の指摘 1・気になる 2）', () => {
    const { run } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    const sub = (body: string): string => `"$(cat <<'EOF'\n${body}\nEOF\n)"`;
    expect(reasonOf(signatureGuard(ctx(run), `git commit -m ${sub(`local-36: x\n\n${CO}\n${SESSION}`)}`, pub))).toMatch(/commit の文に、『Claude-Session:』の行が在ります/);
    expect(signatureGuard(ctx(run), `git commit -m ${sub(`local-36: x\n\n${CO}`)}`, pub)).toEqual({ allow: true });
    expect(reasonOf(signatureGuard(ctx(run), `gh pr create --title "local-36: x" --body ${sub(`## 概要\n\nx\n\n${GENERATED}`)}`, pub))).toMatch(/『Generated with \[Claude Code\]』の行が在ります/);
    expect(signatureGuard(ctx(run), `gh pr edit 12 --body ${sub(`x\n\n${SESSION}`)}`, pub).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr edit 12 --body ${sub('x')}`, pub)).toEqual({ allow: true });
    // 前から在る file を、同じ命令の中の here-document で書き替えてから出す形（guard は書く前の中身を読む）。
    const body = join(tmp(), 'body.md');
    writeFileSync(body, '前の本文\n');
    expect(signatureGuard(ctx(run), `cat > ${body} <<'EOF'\nx\n\n${GENERATED}\nEOF\ngh pr create --title x --body-file ${body}`, pub).allow).toBe(false);
    expect(signatureGuard(ctx(run), `cat > ${body} <<'EOF'\nx\nEOF\ngh pr create --title x --body-file ${body}`, pub)).toEqual({ allow: true });
  });

  test('GH_REPO は、その gh の命令の頭の代入と export だけを読む。旗の値の URL は的にしない（review-2 の気になる 3・提案 4）', () => {
    const { run } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    const priv = repo('example-user/priv');
    expect(signatureGuard(ctx(run), `GH_REPO=example-user/priv gh pr view 1 && gh pr edit 2 --body "${SESSION}"`, pub).allow).toBe(false);
    expect(signatureGuard(ctx(run), `export GH_REPO=example-user/priv && gh pr edit 2 --body "${SESSION}"`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `gh pr comment 5 --body https://github.com/example-user/priv/pull/9 --body-file - <<'EOF'\n${SESSION}\nEOF`, pub).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr merge --squash https://github.com/example-user/pub/pull/1 --body "${SESSION}"`, priv).allow).toBe(false);
    // 値を取らない旗の後ろの URL も的にする（review-3 の気になる 1）。
    expect(signatureGuard(ctx(run), `gh pr review --comment https://github.com/example-user/pub/pull/1 -b "${SESSION}"`, priv).allow).toBe(false);
    expect(signatureGuard(ctx(run), `gh pr edit --remove-milestone https://github.com/example-user/pub/pull/1 --body "${SESSION}"`, priv).allow).toBe(false);
    // export は gh の命令より前の物だけ（review-3 の提案 2）。
    expect(signatureGuard(ctx(run), `gh pr edit 2 --body "${SESSION}" && export GH_REPO=example-user/priv`, pub).allow).toBe(false);
  });

  test('いくつもの命令をつないだ時は、命令ごとの本文だけを当てる（review-1 の指摘 4）', () => {
    const { run } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    expect(signatureGuard(ctx(run), `echo '${SESSION}' && git commit -m '修正'`, pub)).toEqual({ allow: true });
    const privSigned = `gh pr edit 1 -R example-user/priv --body "${SESSION}"`;
    const pubClean = 'gh pr edit 2 -R example-user/pub --body "x"';
    expect(signatureGuard(ctx(run), `${privSigned} && ${pubClean}`, pub)).toEqual({ allow: true });
    expect(signatureGuard(ctx(run), `${pubClean} && ${privSigned}`, pub)).toEqual({ allow: true });
    expect(reasonOf(signatureGuard(ctx(run), `${pubClean} && gh pr edit 3 -R example-user/pub --body "${SESSION}"`, pub))).toMatch(/example-user\/pub/);
  });

  test('gh pr create --fill は、本文に写す commit の文も当てる（review-1 の気になる 6）', () => {
    const { run } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    git(pub, 'switch', '-q', '-c', 'feat');
    commit(pub, `local-36: x\n\n${SESSION}\n`);
    expect(reasonOf(signatureGuard(ctx(run), 'gh pr create --fill', pub))).toMatch(/--fill をやめ/);
    expect(signatureGuard(ctx(run), 'gh pr create --title x --body y', pub)).toEqual({ allow: true });
    const clean = repo('example-user/pub');
    git(clean, 'switch', '-q', '-c', 'feat');
    commit(clean, `local-36: x\n\n${CO}\n`);
    expect(signatureGuard(ctx(run), 'gh pr create --fill', clean)).toEqual({ allow: true });
  });

  test('読めない file・公開かを読めない時は止める（署名を除けば通る）。公開でない repo なら通す。origin の無い commit は通す（review-1 の指摘 5）', () => {
    const { run } = fakeExec(VIS);
    const missing = join(tmp(), 'nothing.md');
    expect(reasonOf(signatureGuard(ctx(run), `gh pr create --title x --body-file ${missing}`, repo('example-user/pub')))).toMatch(/読めない字.*署名を当てられません/);
    expect(signatureGuard(ctx(run), `gh pr create --title x --body-file ${missing}`, repo('example-user/priv'))).toEqual({ allow: true });
    expect(reasonOf(signatureGuard(ctx(run), `git commit -m "x\n\n${SESSION}"`, repo('example-user/unknown')))).toMatch(/公開かを gh repo view で読めないので止めた/);
    const bare = tmp();
    git(bare, 'init', '-q');
    expect(signatureGuard(ctx(run), `git commit -m "x\n\n${SESSION}"`, bare)).toEqual({ allow: true });
  });
});

describe('roster push の分', () => {
  test('再現: 今の外へ出す字の当て（outboundPush）は署名の在る commit を通す。pushSignature は止め、直す 1 行で除けば通る', async () => {
    const { run } = fakeExec(VIS);
    const dir = repo('example-user/pub');
    git(dir, 'switch', '-q', '-c', 'local-36/impl');
    commit(dir, 'local-36: 1\n');
    const signed = commit(dir, `local-36: 2\n\n本文\n\n${CO}\n${SESSION}\n`);
    commit(dir, `local-36: 3\n\n${GENERATED}\n`);
    const head = git(dir, 'rev-parse', 'HEAD');
    expect(await outboundPush(outboundCtx(run), dir, head)).toBeUndefined();

    const refusal = pushSignature(ctx(run), dir, head);
    expect(refusal).toMatch(new RegExp(`公開の repo（example-user/pub）へ出す commit の文（${signed.slice(0, 7)}・[0-9a-f]{7}）に、『Claude-Session:』の行と『Generated with \\[Claude Code\\]』の行が在ります`));
    const fix = /除いて打ち直す: (.+?) の後に roster push/.exec(refusal ?? '')?.[1];
    expect(fix).toContain('-- local-36/impl --not --remotes=origin');
    execFileSync('sh', ['-c', fix ?? 'false'], { cwd: dir, stdio: 'ignore' });
    const fixed = git(dir, 'rev-parse', 'HEAD');
    expect(git(dir, 'log', '--format=%B', '-1', `${fixed}~1`)).toBe(`local-36: 2\n\n本文\n\n${CO}`);
    expect(git(dir, 'log', '--format=%s', '-4', fixed).split('\n')).toEqual(['local-36: 3', 'local-36: 2', 'local-36: 1', 'first']);
    expect(git(dir, 'rev-parse', `${fixed}~3`), 'origin に在る親は替わらない').toBe(git(dir, 'rev-parse', 'origin/main'));
    expect(pushSignature(ctx(run), dir, fixed)).toBeUndefined();
  });

  test('直す 1 行は origin に在る merge の相手を書き替えない。初めの commit（空の origin）も書ける（review-1 の指摘 2）', () => {
    const { run } = fakeExec(VIS);
    const dir = repo('example-user/pub');
    const base = git(dir, 'rev-parse', 'HEAD');
    git(dir, 'switch', '-q', '-c', 'feat');
    commit(dir, `local-36: b\n\n${SESSION}\n`);
    // origin/main は、前の署名の在る C へ進んでいる（公開済みの履歴）。
    git(dir, 'switch', '-q', 'main');
    const c = commit(dir, `old\n\n${SESSION}\n`, 'c.txt');
    git(dir, 'update-ref', 'refs/remotes/origin/main', c);
    git(dir, 'switch', '-q', 'feat');
    git(dir, 'merge', '-q', '--no-edit', 'origin/main');
    const fix = /除いて打ち直す: (.+?) の後に roster push/.exec(pushSignature(ctx(run), dir, git(dir, 'rev-parse', 'HEAD')) ?? '')?.[1];
    execFileSync('sh', ['-c', fix ?? 'false'], { cwd: dir, stdio: 'ignore' });
    const head = git(dir, 'rev-parse', 'HEAD');
    expect(git(dir, 'rev-parse', `${head}^2`), 'merge の相手の C は同じ sha').toBe(c);
    expect(git(dir, 'log', '--format=%B', '-1', `${head}^1`)).toBe('local-36: b');
    expect(git(dir, 'rev-parse', `${head}^1^`)).toBe(base);
    expect(pushSignature(ctx(run), dir, head)).toBeUndefined();

    // 空の origin（ref が無い）の初めの push: 親の無い commit も書き替えられる。
    const empty = tmp();
    git(empty, 'init', '-q', '-b', 'main');
    git(empty, 'remote', 'add', 'origin', 'https://github.com/example-user/pub.git');
    const root = commit(empty, `first\n\n${GENERATED}\n`);
    const rootFix = /除いて打ち直す: (.+?) の後に roster push/.exec(pushSignature(ctx(run), empty, root) ?? '')?.[1];
    execFileSync('sh', ['-c', rootFix ?? 'false'], { cwd: empty, stdio: 'ignore' });
    expect(git(empty, 'log', '--format=%B', '-1')).toBe('first');
  });

  test('origin に在る commit は見ない。公開でない repo は通す。文を読めない時は公開でないと読めた repo だけ通す（review-1 の指摘 5）', () => {
    const { run, gh } = fakeExec(VIS);
    const pub = repo('example-user/pub');
    commit(pub, `x\n\n${SESSION}\n`);
    git(pub, 'update-ref', 'refs/remotes/origin/feat', 'HEAD');
    commit(pub, `y\n\n${CO}\n`);
    expect(pushSignature(ctx(run), pub, git(pub, 'rev-parse', 'HEAD'))).toBeUndefined();
    expect(gh).toHaveLength(0);
    const priv = repo('example-user/priv');
    expect(pushSignature(ctx(run), priv, commit(priv, `x\n\n${SESSION}\n`))).toBeUndefined();

    const failing = fakeExec(VIS, args => args[0] === 'log').run;
    expect(pushSignature(ctx(failing), pub, git(pub, 'rev-parse', 'HEAD'))).toMatch(/読めない字（push する commit の文/);
    expect(pushSignature(ctx(failing), priv, git(priv, 'rev-parse', 'HEAD'))).toBeUndefined();
  });

  test('pushGate が、外へ出す字の当てと署名の訳をつなぐ', async () => {
    const { run } = fakeExec(VIS);
    const dir = repo('example-user/pub');
    git(dir, 'switch', '-q', '-c', 'local-36/impl');
    const sha = commit(dir, `local-36: x\n\n${SESSION}\n`);
    const got = await pushGate({ ...outboundCtx(run), state: new State(join(tmp(), 'org')) }, dir);
    expect(got?.sha).toBe(sha);
    expect(got?.refusal).toMatch(/公開の repo（example-user\/pub）へ出す commit の文/);
    git(dir, 'commit', '-q', '--amend', '-m', 'local-36: x');
    expect(await pushGate({ ...outboundCtx(run), state: new State(join(tmp(), 'org')) }, dir)).toEqual({ sha: git(dir, 'rev-parse', 'HEAD') });
  });
});
