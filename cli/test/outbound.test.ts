// 外へ出す字の当て（outbound.ts。AI-119 段 5・brief-41）。偽の local-issues を相手にする（出してよい owner・課題は作り物）。
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { exec, type Exec } from '../src/exec.ts';
import { localIssuesClient } from '../src/local-issues.ts';
import { ALLOW_STAMP, chunks, CHUNK, outboundCalls, outboundGuard, outboundPush, outboundRecord, outboundTag, ownersNotice, readAllowStamp, repoOf } from '../src/outbound.ts';
import { inputTexts, localSend, outboundTool, outboundToolGuard, PASS_TOOLS, workflowScript } from '../src/outbound-tools.ts';
import { allowSet, ownerNames, ownerStatus } from '../src/commands/task-owner.ts';
import { State } from '../src/state.ts';
import { deadUrl } from './next-fake.ts';

describe('外へ出す命令を読む', () => {
  test('gh の本文を送る命令・-R・--body-file', () => {
    expect(outboundCalls('cd /w && gh pr create -R Example-Org/repo --title t --body-file b.md', '/x', false)).toEqual([
      { kind: 'send', cwd: '/w', files: ['/w/b.md'], repo: 'Example-Org/repo' },
    ]);
    expect(outboundCalls('gh issue comment 3 --repo=example-org/r -F /tmp/c.md', '/x', false)).toEqual([
      { kind: 'send', cwd: '/x', files: ['/tmp/c.md'], repo: 'example-org/r' },
    ]);
    expect(outboundCalls('gh release create v1 --notes-file=n.md', '/x', false)[0]?.files).toEqual(['/x/n.md']);
    // 本文を標準入力から読む `-F -` は file でない（here-document の本文は命令の字で送る）。
    expect(outboundCalls('gh pr comment 1 -F - <<\'EOF\'\nlocal-1\nEOF', '/x', false)[0]?.files).toEqual([]);
  });

  test('gh api は書く method だけ、的は path の repos/<owner>/<repo>', () => {
    expect(outboundCalls('gh api repos/example-org/r/issues/1/comments -F body=@c.md', '/x', false)).toEqual([
      { kind: 'send', cwd: '/x', files: ['/x/c.md'], repo: 'example-org/r' },
    ]);
    expect(outboundCalls('gh api -X PATCH /repos/o/r/pulls/2 --input p.json', '/x', false)[0]).toMatchObject({ repo: 'o/r', files: ['/x/p.json'] });
    expect(outboundCalls('gh api repos/o/r/pulls', '/x', false), '読むだけ').toEqual([]);
  });

  test('gist はいつも、commit は -C と -F を当てる', () => {
    expect(outboundCalls('gh gist create a.txt -d x', '/x', false)).toEqual([{ kind: 'gist', cwd: '/x', files: ['/x/a.txt'] }]);
    expect(outboundCalls('git -C repo commit -F m.txt', '/x', false)).toEqual([{ kind: 'commit', cwd: '/x/repo', files: ['/x/repo/m.txt'] }]);
    expect(outboundCalls('git commit --file=/tmp/m.txt', '/x', false)[0]?.files).toEqual(['/tmp/m.txt']);
    expect(outboundCalls('git commit -m "local-1"', '/x', false)[0]).toEqual({ kind: 'commit', cwd: '/x', files: [] });
  });

  test('素の git push は役割の無い session だけ。URL の的を読む', () => {
    expect(outboundCalls('git push origin x', '/x', false)).toEqual([]);
    expect(outboundCalls('git push origin x', '/x', true)).toEqual([{ kind: 'push', cwd: '/x', files: [], remote: 'origin' }]);
    expect(outboundCalls('git push https://github.com/Example-Org/r.git x', '/x', true)[0]?.repo).toBe('example-org/r');
    expect(outboundCalls('git push git@github.com:Example-Org/r.git x', '/x', true)[0]?.repo).toBe('example-org/r');
    // refspec は URL と読まない。remote の名は、その名の URL を引く（outboundGuard）。
    expect(outboundCalls('git push origin HEAD:refs/heads/feat', '/x', true)).toEqual([{ kind: 'push', cwd: '/x', files: [], remote: 'origin' }]);
    expect(outboundCalls('git push -o ci.skip upstream user/feat/x', '/x', true)).toEqual([{ kind: 'push', cwd: '/x', files: [], remote: 'upstream' }]);
    expect(outboundCalls('git push', '/x', true)).toEqual([{ kind: 'push', cwd: '/x', files: [] }]);
  });

  test('字を出す gh の命令の並び（close --comment・merge・repo edit）と、前置きで包んだ形', () => {
    expect(outboundCalls('gh pr close 3 -R o/r --comment x', '/x', false)[0]).toMatchObject({ kind: 'send', repo: 'o/r' });
    expect(outboundCalls('gh issue close 3 -c x', '/x', false)[0]?.kind).toBe('send');
    expect(outboundCalls('gh repo edit o/r --description x', '/x', false)[0]?.kind).toBe('send');
    expect(outboundCalls('timeout 60 gh pr comment 1 -R o/r -b x', '/x', false)[0]).toMatchObject({ kind: 'send', repo: 'o/r' });
    expect(outboundCalls('gh gist edit abc -a n.md', '/x', false)[0]).toMatchObject({ kind: 'gist', files: ['/x/n.md'] });
  });

  test('gh api の host の付いた path・gists・graphql', () => {
    expect(outboundCalls('gh api -X POST https://api.github.com/repos/o/r/issues -f title=x', '/x', false)[0]).toMatchObject({ kind: 'send', repo: 'o/r' });
    expect(outboundCalls('gh api gists -f description=x', '/x', false)[0]?.kind).toBe('gist');
    expect(outboundCalls('gh api graphql -f query=mutation', '/x', false)[0]?.kind).toBe('anywhere');
  });

  test('つないだ旗と、標準入力に渡した file', () => {
    expect(outboundCalls('gh api repos/o/r/issues --field=body=@a.md -Fx=@b.md --input=c.json', '/x', false)[0]?.files).toEqual(['/x/a.md', '/x/b.md', '/x/c.json']);
    expect(outboundCalls('git commit -aF m.txt', '/x', false)[0]?.files).toEqual(['/x/m.txt']);
    expect(outboundCalls('git commit -aFm.txt', '/x', false)[0]?.files).toEqual(['/x/m.txt']);
    expect(outboundCalls('gh pr comment 1 -F - < notes.md', '/x', false)[0]?.files).toEqual(['/x/notes.md']);
    expect(outboundCalls('cat /tmp/n.md | gh pr comment 1 --body-file -', '/x', false)[0]?.files).toEqual(['/tmp/n.md']);
    expect(outboundCalls('git -c a.b=c -C repo commit -m x', '/x', false)[0]?.cwd).toBe('/x/repo');
  });

  test('gh の引数の PR・Issue の URL を的にする。旗の値の URL は的にしない（local-36）', () => {
    expect(outboundCalls('gh pr edit https://github.com/Example-Org/r/pull/12 --body x', '/x', false)[0]?.repo).toBe('Example-Org/r');
    expect(outboundCalls('gh pr merge --squash https://github.com/o/r/pull/1', '/x', false)[0]?.repo).toBe('o/r');
    expect(outboundCalls('gh pr comment 5 --body https://github.com/o/x/pull/9', '/x', false)[0]?.repo).toBeUndefined();
    expect(outboundCalls('gh issue create --title t --body https://github.com/o/x/issues/1', '/x', false)[0]?.repo).toBeUndefined();
    expect(outboundCalls('gh pr comment 5 -R o/r --body https://github.com/o/x/pull/9', '/x', false)[0]?.repo).toBe('o/r');
    expect(outboundCalls('gh pr review --comment https://github.com/o/r/pull/1 -b x', '/x', false)[0]?.repo).toBe('o/r');
    expect(outboundCalls('gh pr edit --remove-milestone https://github.com/o/r/pull/1', '/x', false)[0]?.repo).toBe('o/r');
  });

  test('字を出すだけの道具・読む命令は見ない', () => {
    expect(outboundCalls('echo gh pr create && grep -n "git commit" x && gh pr view 1 && git log', '/x', true)).toEqual([]);
  });

  test('repo の字を小文字の owner/repo に揃える', () => {
    expect(repoOf('Example-Org/Repo')).toBe('example-org/repo');
    expect(repoOf('git@github.com:Example-Org/repo.git')).toBe('example-org/repo');
    expect(repoOf('repo')).toBeUndefined();
  });

  test('長い字は重ねて切る', () => {
    const text = 'a'.repeat(CHUNK * 2);
    const parts = chunks(text);
    expect(parts.length).toBe(3);
    expect(parts.every(p => p.length <= CHUNK)).toBe(true);
    expect(chunks('short')).toEqual(['short']);
  });
});

/** 偽の local-issues。出してよい owner の一覧と、当てる番号を持つ。 */
interface Fake {
  url: string
  /** 出してよい owner（小文字）。 */
  allowed: string[]
  /** 一覧を最後に変えた時刻・道（無ければ行が無い）。 */
  updatedAt?: string
  updatedBy?: string
  /** CheckOutbound に返す番号（的が出してよい owner の repo でない・gist の時だけ）。 */
  hits: string[]
  seen: { path: string, body: Record<string, unknown> }[]
  /** この数の CheckOutbound から後は、答えずに接続を切る（応えない切れ）。 */
  dropFrom?: number
  close: () => Promise<void>
}

async function fake(): Promise<Fake> {
  const f: Partial<Fake> & Pick<Fake, 'allowed' | 'hits' | 'seen'> = { allowed: [], hits: [], seen: [] };
  const server: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => {
      body += c.toString();
    });
    req.on('end', () => {
      const parsed = body === '' ? {} : JSON.parse(body) as Record<string, unknown>;
      f.seen.push({ path: `${req.method ?? ''} ${req.url ?? ''}`, body: parsed });
      const json = (v: unknown): void => {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      };
      if (req.url === '/settings/allowed-owners' && req.method === 'GET') {
        return json({ owners: f.allowed, ...(f.updatedAt === undefined ? {} : { updatedAt: f.updatedAt, updatedBy: f.updatedBy }) });
      }
      if (req.url === '/check-outbound') {
        const n = f.seen.filter(s => s.path === 'POST /check-outbound').length;
        if (f.dropFrom !== undefined && n >= f.dropFrom) {
          req.socket.destroy();
          return;
        }
        const owner = typeof parsed.repo === 'string' ? parsed.repo.split('/')[0]?.toLowerCase() : undefined;
        const checked = parsed.gist === true || owner === undefined || !f.allowed.includes(owner);
        const text = String(parsed.text);
        const matches = checked ? f.hits.filter(k => text.toLowerCase().includes(k)).map(key => ({ key, by: 'number' })) : [];
        return json({ checked, allowedSet: f.allowed.length > 0, matches });
      }
      res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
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

type Ctx = Pick<Context, 'env' | 'clients' | 'state' | 'now' | 'exec'>;

function tmp(name: string): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), `roster-outbound-${name}-`)));
  dirs.push(dir);
  return dir;
}

function ctx(url: string, run: Exec = exec): Ctx {
  return {
    env: { ROSTER_LOCAL_ISSUES_URL: url },
    clients: { localIssues: (u: string) => localIssuesClient(u) } as Context['clients'],
    // 時刻の file は状態の folder の親に置くので、試験ごとに親も分ける（tmpdir を親にすると試験の間で混ざる）。
    state: new State(join(tmp('state'), 'org')),
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    exec: run,
  };
}

/** origin を `https://github.com/<repo>.git` にした、commit 1 つの git の repo。 */
function repo(origin: string): string {
  const dir = tmp('repo');
  const git = (...args: string[]): void => {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' });
  };
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', `https://github.com/${origin}.git`);
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git('add', 'a.txt');
  git('commit', '-q', '-m', 'first');
  return dir;
}

async function started(): Promise<Fake> {
  const f = await fake();
  fakes.push(f);
  return f;
}

describe('guard の外へ出す字の分', () => {
  test('出してよい owner でない repo へ、番号の在る本文の file を出すと止める', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    const dir = tmp('w');
    writeFileSync(join(dir, 'b.md'), '直した（LOCAL-3 の続き）\n');
    const v = await outboundGuard(c, 'gh pr create -R example-org/r --title t --body-file b.md', dir, 'software-engineer');
    expect(v.allow).toBe(false);
    expect(!v.allow && v.reason).toMatch(/local-3（番号）/);
    // here-document の本文と引用した引数も送る。
    const heredoc = await outboundGuard(c, 'gh issue comment 1 -R example-org/r -F - <<\'EOF\'\nsee local-3\nEOF', dir, 'software-engineer');
    expect(heredoc.allow).toBe(false);
    expect((await outboundGuard(c, 'git commit -m "fix local-3"', repo('example-org/r'), 'software-engineer')).allow).toBe(false);
  });

  test('出してよい owner の repo（大文字でも）・当たらない字は通す', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    expect((await outboundGuard(c, 'gh pr create -R Example-User/r --body "local-3"', tmp('w'), 'software-engineer')).allow).toBe(true);
    expect((await outboundGuard(c, 'gh pr create -R example-org/r --body "ふつうの字"', tmp('w'), 'software-engineer')).allow).toBe(true);
    // 外へ出す命令が無ければ、網に出ない。
    const before = f.seen.length;
    expect((await outboundGuard(c, 'ls && git status', tmp('w'), 'software-engineer')).allow).toBe(true);
    expect(f.seen.length).toBe(before);
  });

  test('一覧が空ならどの repo も、gist はいつも当てる', async () => {
    const f = await started();
    f.hits = ['local-9'];
    const c = ctx(f.url);
    const dir = tmp('w');
    writeFileSync(join(dir, 'n.txt'), 'local-9\n');
    expect((await outboundGuard(c, 'gh gist create n.txt', dir, 'software-engineer')).allow).toBe(false);
    expect((await outboundGuard(c, 'gh pr create -R example-user/r --body local-9', dir, 'software-engineer')).allow).toBe(false);
  });

  test('local-issues が応えない時は、外へ出る命令を全て止め、訳と直し方を出す。git commit は止めない', async () => {
    const c = ctx(await deadUrl());
    const stopped = await outboundGuard(c, 'gh pr create -R example-user/r --body x', tmp('w'), 'software-engineer');
    expect(stopped.allow).toBe(false);
    expect(!stopped.allow && stopped.reason).toMatch(/local-issues（127\.0\.0\.1:\d+）が応えないので止めた/);
    expect(!stopped.allow && stopped.reason).toMatch(/roster ask tpm/);
    expect(!stopped.allow && stopped.reason).toMatch(/前のバージョンの image/);
    expect((await outboundGuard(c, 'gh pr create -R example-org/r --body x', tmp('w'), 'software-engineer')).allow).toBe(false);
    expect((await outboundGuard(c, 'gh gist create -', tmp('w'), 'software-engineer')).allow).toBe(false);
    expect((await outboundGuard(c, 'gh api -X POST repos/example-user/r/issues -f title=x', tmp('w'), 'software-engineer')).allow).toBe(false);
    // 手元に書くだけの commit と、読むだけの命令は止めない。
    expect((await outboundGuard(c, 'git commit -m x', repo('example-user/r'), 'software-engineer')).allow).toBe(true);
    expect((await outboundGuard(c, 'gh pr view 1 -R example-user/r && gh api repos/example-user/r/pulls', tmp('w'), 'software-engineer')).allow).toBe(true);
  });

  test('長い字の後ろの切れが応えなくても、前の当たりは捨てない', async () => {
    const f = await started();
    f.hits = ['local-3'];
    f.dropFrom = 2;
    const c = ctx(f.url);
    const dir = tmp('w');
    writeFileSync(join(dir, 'b.md'), `local-3 ${'x'.repeat(CHUNK * 2)}`);
    const v = await outboundGuard(c, 'gh pr create -R example-org/r --body-file b.md', dir, 'software-engineer');
    expect(!v.allow && v.reason).toMatch(/local-3/);
  });

  test('名指した file を読めない時は、当てる的なら止め、出してよい owner の repo は通す', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    const c = ctx(f.url);
    const missing = await outboundGuard(c, 'cp a /tmp/none.md && gh pr comment 1 -R example-org/r -F /tmp/roster-outbound-none.md', tmp('w'), 'software-engineer');
    expect(!missing.allow && missing.reason).toMatch(/読めない/);
    expect((await outboundGuard(c, 'gh pr comment 1 -R example-user/r -F /tmp/roster-outbound-none.md', tmp('w'), 'software-engineer')).allow).toBe(true);
  });

  test('役割の無い session の素の git push は、出してよい owner の repo だけ通す。応えなければ止める', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    const c = ctx(f.url);
    const other = repo('example-org/r');
    expect((await outboundGuard(c, 'git push origin x', other, undefined)).allow).toBe(false);
    const mine = repo('example-user/r');
    expect((await outboundGuard(c, 'git push origin x', mine, undefined)).allow).toBe(true);
    // origin でない remote の名は、その remote の URL を引く。refspec を的と読まない。
    execFileSync('git', ['remote', 'add', 'upstream', 'https://github.com/example-org/r.git'], { cwd: mine });
    expect((await outboundGuard(c, 'git push upstream feat', mine, undefined)).allow).toBe(false);
    expect((await outboundGuard(c, 'git push origin HEAD:refs/heads/feat', other, undefined)).allow).toBe(false);
    const down = await outboundGuard(ctx(await deadUrl()), 'git push origin x', mine, undefined);
    expect(!down.allow && down.reason).toMatch(/応えないので止めた/);
  });
});

describe('cd と git -C の先の repo を的に読む（local-86。台帳 #3160・#3196・#3212・#2832）', () => {
  /** HOME を home にした ctx と、home の下の、出してよい owner の repo 2 つ・会社の repo 1 つ。作業 folder は repo でない folder。 */
  async function setup(): Promise<{ c: Ctx, home: string, mine: string[], other: string, work: string }> {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    const home = tmp('home');
    const place = (from: string, to: string): string => {
      mkdirSync(dirname(join(home, to)), { recursive: true });
      execFileSync('mv', [from, join(home, to)]);
      return join(home, to);
    };
    const mine = [place(repo('example-user/a'), 'projects/a-worktrees/local-3-x'), place(repo('example-user/b'), 'projects/t/b-worktrees/local-3-x')];
    const other = place(repo('example-org/c'), 'projects/c-worktrees/local-3-x');
    return { c: { ...c, env: { ...c.env, HOME: home } }, home, mine, other, work: tmp('ai') };
  }
  const allowed = async (c: Ctx, command: string, cwd: string): Promise<boolean> => (await outboundGuard(c, command, cwd, 'software-engineer')).allow;

  test('#3160・#3196: cd ~/<worktree> && git commit は、的の repo で決める', async () => {
    const { c, work } = await setup();
    const commit = (to: string): string => `cd ~/${to} && git add a.txt && git commit -q -F - <<'EOF'\nlocal-3 直す\nEOF`;
    expect(await allowed(c, commit('projects/a-worktrees/local-3-x'), work)).toBe(true);
    expect(await allowed(c, commit('projects/c-worktrees/local-3-x'), work)).toBe(false);
    expect(await allowed(c, 'cd $HOME/projects/c-worktrees/local-3-x; git commit -m "local-3"', work)).toBe(false);
  });

  test('#3212・#2832: for の中の git -C $d・cd $P/$w は、ありうる repo を全て当てる', async () => {
    const { c, work } = await setup();
    const loop = (ws: string): string => `cd ~/projects; for w in ${ws}; do d=$HOME/projects/$w/local-3-x; git -C $d commit -q -m "local-3: x"; done`;
    expect(await allowed(c, loop('a-worktrees t/b-worktrees'), work)).toBe(true);
    expect(await allowed(c, loop('a-worktrees c-worktrees'), work)).toBe(false);
    const cds = (ws: string): string => `P=~/projects; for w in ${ws}; do cd $P/$w/local-3-x; git commit -q -F - <<EOF\nlocal-3 x\nEOF\ndone`;
    expect(await allowed(c, cds('a-worktrees t/b-worktrees'), work)).toBe(true);
    expect(await allowed(c, cds('t/b-worktrees c-worktrees'), work)).toBe(false);
  });

  test('読めない先・subshell・pipe は、出してよい owner の repo と読まない（作業 folder が出してよい repo でも）', async () => {
    const { c, mine, other } = await setup();
    const [a] = mine;
    expect(await allowed(c, 'git -C $x commit -m "local-3"', a ?? '')).toBe(false);
    expect(await allowed(c, 'cd "$(git rev-parse --show-toplevel)" && git commit -m "local-3"', a ?? '')).toBe(false);
    expect(await allowed(c, `(cd ${a ?? ''} && git commit -m "local-3"); git commit -m "local-3"`, other)).toBe(false);
    expect(await allowed(c, `(cd ${a ?? ''} && git commit -m "local-3")`, other)).toBe(true);
    expect(await allowed(c, `cd ${a ?? ''} | cat; git commit -m "local-3"`, other)).toBe(false);
    const v = await outboundGuard(c, 'for d in $LIST; do git -C $d commit -m "local-3"; done', a ?? '', 'software-engineer');
    expect(!v.allow && v.reason).toMatch(/動かす folder を読めない。「git -C \$d」の後/);
  });
});

describe('roster push の分', () => {
  test('origin に無い commit の文と足した行を当てる。消した行は当てない', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-5'];
    const c = ctx(f.url);
    const dir = repo('example-org/r');
    const git = (...args: string[]): void => {
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' });
    };
    const head = (at = dir): string => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: at, encoding: 'utf8' }).trim();
    writeFileSync(join(dir, 'a.txt'), 'local-5\n');
    git('commit', '-q', '-am', 'add');
    expect(await outboundPush(c, dir, head())).toMatch(/local-5/);
    // 消した行だけの commit（足した行と文に番号が無い）は、origin に無い commit がそれだけなら通す。
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(dir, 'a.txt'), 'a\n');
    git('commit', '-q', '-am', 'remove');
    expect(await outboundPush(c, dir, head())).toBeUndefined();
    // 出してよい owner の repo は当てない。
    const mine = repo('example-user/r');
    writeFileSync(join(mine, 'a.txt'), 'local-5\n');
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-am', 'add'], { cwd: mine, stdio: 'ignore' });
    expect(await outboundPush(c, mine, head(mine))).toBeUndefined();
    // 応えない時は、出してよい owner の repo へも止める。
    expect(await outboundPush(ctx(await deadUrl()), mine, head(mine))).toMatch(/応えないので止めた/);
  });

  test('branch の名と、tag の名と注釈の文も当てる', async () => {
    const f = await started();
    f.hits = ['local-7'];
    const c = ctx(f.url);
    const dir = repo('example-org/r');
    const git = (...args: string[]): void => {
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' });
    };
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-q', '-c', 'local-7-fix');
    writeFileSync(join(dir, 'a.txt'), 'b\n');
    git('commit', '-q', '-am', 'change');
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
    expect(await outboundPush(c, dir, sha)).toMatch(/branch の名/);
    git('tag', '-a', 'v1.0.0', '-m', 'see local-7');
    expect(await outboundTag(c, dir, 'v1.0.0')).toMatch(/tag/);
    git('tag', '-a', 'v1.0.1', '-m', 'ふつうの字');
    expect(await outboundTag(c, dir, 'v1.0.1')).toBeUndefined();
  });
});

/** container exec を受ける偽の命令（打った引数を残し、local-issues の CLI の答えを返す）。 */
function fakeExec(answer: { before: string[], owners: string[], updatedAt: string } | 'fail', seen: string[][]): Exec {
  return (cmd, args) => {
    seen.push([cmd, ...args]);
    if (answer === 'fail') return { status: 1, stdout: '', stderr: 'local-issues: /run/local-issues/admin.sock につなげない' };
    return { status: 0, stdout: `${JSON.stringify({ ...answer, updatedBy: 'admin-socket' })}\n`, stderr: '' };
  };
}

describe('roster task allow-owners・owners', () => {
  test('allow-owners は container exec で置き換え、今の一覧と足した・外した名を出し、書けた時刻を残す', async () => {
    const f = await started();
    const seen: string[][] = [];
    const c = ctx(f.url, fakeExec({ before: ['example-user'], owners: ['example-org', 'sample2'], updatedAt: '2026-12-26T01:02:03.004Z' }, seen));
    expect(ownerNames([' Example-Org, sample2 ', 'x'])).toEqual(['Example-Org', 'sample2', 'x']);
    expect((await allowSet(c, [])).code).toBe(1);
    expect(seen).toEqual([]);
    const r = await allowSet(c, ['Example-Org', 'sample2']);
    expect(seen).toEqual([['container', 'exec', 'local-issues.box', '/local-issues-server', 'allowed-owners', 'set', 'Example-Org', 'sample2']]);
    expect(r).toEqual({ code: 0, lines: [
      '出してよい owner の一覧: example-org・sample2（2026-12-26T01:02:03.004Z に書いた）',
      '足した: example-org・sample2（その repo へ出す字は当てない）',
      '外した: example-user（その repo へも当てる）',
    ] });
    expect(readAllowStamp(c)).toBe('2026-12-26T01:02:03.004Z');
    // 時刻の file は、組織の状態の folder の親に置く（HUMAN が組織の外で打っても同じ file。review-32 の提案 6）。
    const path = join(dirname(c.state.dir), ALLOW_STAMP);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, 'utf8')).not.toMatch(/example/);
  });

  test('exec が落ちたら一覧を読み直し、打った名になっていれば書けたとする。なっていなければ断り、時刻を残さない', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.updatedAt = '2026-12-26T00:00:00.000Z';
    f.updatedBy = 'LOCAL_ISSUES_ALLOWED_OWNERS';
    const c = ctx(f.url, fakeExec('fail', []));
    const refused = await allowSet(c, ['example-org']);
    expect(refused.code).toBe(1);
    expect(refused.lines[0]).toMatch(/container exec local-issues.box が落ちた（終了 1: local-issues: .*つなげない）.*打った名にはなっていない/);
    expect(readAllowStamp(c)).toBeUndefined();
    // exec は時間切れで落ちたが、server は書き終えていた（書く道は commit まで走る。review-32 の提案 4）。
    const late: Exec = (cmd, args) => {
      f.allowed = ['example-org'];
      f.updatedAt = '2026-12-26T03:00:00.000Z';
      f.updatedBy = 'admin-socket';
      return fakeExec('fail', [])(cmd, args);
    };
    const written = await allowSet({ ...c, exec: late }, ['Example-Org']);
    expect(written.code).toBe(0);
    expect(written.lines[0]).toBe('出してよい owner の一覧: example-org（2026-12-26T03:00:00.000Z に書いた（exec の答えは読めなかったが、一覧を読み直して確かめた））');
    expect(written.lines).toContain('外した: example-user（その repo へも当てる）');
    expect(readAllowStamp(c)).toBe('2026-12-26T03:00:00.000Z');
  });

  test('owners は一覧と最後に変えた時刻・道を出し、HUMAN の時刻と合わない変えに 1 行を出す', async () => {
    const f = await started();
    const c = ctx(f.url);
    expect(await ownerStatus(c)).toEqual(['出してよい owner の一覧: （空）（まだ一度も入っていない）', expect.stringMatching(/一覧が空/)]);
    // 初めの値（起こす時の環境変数）は、HUMAN の時刻が無ければ 1 行を出さない。
    f.allowed = ['example-user'];
    f.updatedAt = '2026-12-26T00:00:00.000Z';
    f.updatedBy = 'LOCAL_ISSUES_ALLOWED_OWNERS';
    expect(await ownerStatus(c)).toEqual(['出してよい owner の一覧: example-user（最後に変えた: 2026-12-26T00:00:00.000Z・LOCAL_ISSUES_ALLOWED_OWNERS）']);
    // HUMAN の allow-owners が書けた時刻と同じなら出さない（字の形が違っても同じ時刻）。
    await allowSet({ ...c, exec: fakeExec({ before: ['example-user'], owners: ['example-user', 'sample2'], updatedAt: '2026-12-26T01:00:00Z' }, []) }, ['example-user', 'sample2']);
    f.allowed = ['example-user', 'sample2'];
    f.updatedAt = '2026-12-26T01:00:00.000Z';
    f.updatedBy = 'admin-socket';
    expect(ownersNotice(c, { owners: f.allowed, updatedAt: f.updatedAt, updatedBy: f.updatedBy })).toEqual([]);
    // HUMAN の時刻と合わない socket の変え（guard の外の道）は 1 行を出す。
    f.updatedAt = '2026-12-26T02:00:00.000Z';
    expect((await ownerStatus(c)).join('\n')).toMatch(/HUMAN の roster task allow-owners でない道で 2026-12-26T02:00:00\.000Z に変わった/);
    // HUMAN が書いた後に初めの値の行が現れた（DB が作り直された）時も 1 行を出す（review-32 の提案 3）。
    f.updatedAt = '2026-12-26T04:00:00.000Z';
    f.updatedBy = 'LOCAL_ISSUES_ALLOWED_OWNERS';
    expect((await ownerStatus(c)).join('\n')).toMatch(/初めの値（LOCAL_ISSUES_ALLOWED_OWNERS）で 2026-12-26T04:00:00\.000Z に入り直した/);
  });

  test('応えない時の owners は、外へ出る命令が止まることを出す', async () => {
    const c = ctx(await deadUrl());
    expect((await ownerStatus(c))[0]).toMatch(/local-issues が応えない（その間、外へ出る命令は全て止まる/);
  });
});

describe('push の分の止めない形（review-32 の提案 5）', () => {
  test('TPM の素の push は、手元の path・file の remote なら当てない。網の host は全て当てる（review-33）', async () => {
    const c = ctx(await deadUrl());
    const dir = tmp('local');
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', '/srv/git/r.git'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'file', 'file:///srv/git/r.git'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'ghe', 'https://example-org.ghe.com/o/r.git'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'alias', 'myhost:o/r.git'], { cwd: dir });
    expect((await outboundGuard(c, 'git push origin x', dir, undefined)).allow).toBe(true);
    expect((await outboundGuard(c, 'git push file x', dir, undefined)).allow).toBe(true);
    expect((await outboundGuard(c, 'git push ghe x', dir, undefined)).allow).toBe(false);
    // user の無い ssh の別名の host（scp の形）は網（review-34 の提案）。
    expect((await outboundGuard(c, 'git push alias x', dir, undefined)).allow).toBe(false);
    expect((await outboundGuard(c, 'git push https://git.example.com/o/r.git x', dir, undefined)).allow).toBe(false);
    expect((await outboundGuard(c, 'git push https://github.com/o/r.git x', dir, undefined)).allow).toBe(false);
  });

  test('roster push で字を読めない時も、出してよい owner の repo なら止めない', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    const c = ctx(f.url);
    const mine = repo('example-user/r');
    const other = repo('example-org/r');
    expect(await outboundPush(c, mine, 'f'.repeat(40))).toBeUndefined();
    expect(await outboundPush(c, other, 'f'.repeat(40))).toMatch(/字を読めない/);
  });
});

describe('道具の入力の分（AI-119 の段 8・t-24xf）', () => {
  const call = (tool: string, input: Record<string, unknown>): string => JSON.stringify({ tool_name: tool, tool_input: input });

  test('当てる道具と通す道具を見分ける', () => {
    // 通す: 確かめた道具（名で並べた物）と、設定の mcp 欄の server。
    expect(outboundTool('mcp__claude_ai_Atlassian_Rovo__addOrEditJiraIssueComment', {}, [])).toBe(false);
    expect(outboundTool('mcp__claude_ai_Claude_Docs__update', {}, [])).toBe(false);
    expect(outboundTool('mcp__claude-artifacts__publish_version', {}, [])).toBe(false);
    expect(outboundTool('mcp__openmetadata__search_metadata', {}, ['openmetadata'])).toBe(false);
    // 当てる: 汎用の書く道具・Google の道具・Chrome の操作・一覧に無い道具（後で足される物も）。
    expect(outboundTool('mcp__claude_ai_Atlassian_Rovo__executeWrite', {}, [])).toBe(true);
    expect(outboundTool('mcp__claude_ai_Atlassian_Rovo__executeDestructive', {}, [])).toBe(true);
    expect(outboundTool('mcp__claude_ai_Gmail__send_message', {}, [])).toBe(true);
    expect(outboundTool('mcp__claude-in-chrome__computer', {}, [])).toBe(true);
    expect(outboundTool('mcp__claude_ai_Claude_Docs__share_to_github', {}, [])).toBe(true);
    expect(outboundTool('mcp__openmetadata-write__patch_entity', {}, ['openmetadata'])).toBe(true);
    // shell・file の道具は、ここでは見ない（Bash は outboundGuard）。
    expect(outboundTool('Bash', { command: 'gh pr create' }, [])).toBe(false);
    expect(outboundTool('Write', {}, [])).toBe(false);
    // Agent は remote の時だけ、Workflow は script に remote の isolation が在る時だけ。SendMessage と cloud へ送る道具はいつも。
    expect(outboundTool('Agent', { prompt: 'x' }, [])).toBe(false);
    expect(outboundTool('Agent', { prompt: 'x', isolation: 'remote' }, [])).toBe(true);
    expect(outboundTool('Agent', { prompt: 'x', isolation: 'worktree' }, [])).toBe(false);
    expect(outboundTool('Workflow', { script: 'agent(\'x\', { label: \'a\' })' }, [])).toBe(false);
    expect(outboundTool('Workflow', { script: 'agent(\'x\', { isolation: \'remote\' })' }, [])).toBe(true);
    // file で渡した script は中身で、保存した名・続きは中身を読めないので当てる（review-7 の指摘 4）。
    expect(outboundTool('Workflow', { scriptPath: '/w/a.js' }, [], 'agent(\'x\', { isolation: \'remote\' })')).toBe(true);
    expect(outboundTool('Workflow', { scriptPath: '/w/a.js' }, [], 'agent(\'x\')')).toBe(false);
    expect(outboundTool('Workflow', { scriptPath: '/w/none.js' }, [], null)).toBe(true);
    expect(outboundTool('Workflow', { name: 'review-changes' }, [])).toBe(true);
    expect(outboundTool('Workflow', { resumeFromRunId: 'wf_abcdef' }, [])).toBe(true);
    expect(outboundTool('SendMessage', { to: 'a', message: 'x' }, [])).toBe(true);
    expect(outboundTool('RemoteTrigger', {}, [])).toBe(true);
    expect(outboundTool('SendToProject', {}, [])).toBe(true);
    // 通す一覧は名で並べ、server まるごとは入れない。
    expect([...PASS_TOOLS].every(t => /^mcp__[^_].*__[A-Za-z_]+$/.test(t))).toBe(true);
  });

  test('Workflow の scriptPath は、hook の cwd から読み、中身も送る。読めなければ null', async () => {
    const dir = tmp('wf');
    writeFileSync(join(dir, 'a.js'), 'agent(\'local-3 を直す\', { isolation: \'remote\' })\n');
    expect(workflowScript({ scriptPath: 'a.js' }, dir)).toMatch(/isolation: 'remote'/);
    expect(workflowScript({ scriptPath: join(dir, 'none.js') }, dir)).toBeNull();
    expect(workflowScript({ script: 'x' }, dir)).toBeUndefined();
    const f = await started();
    f.hits = ['local-3'];
    const v = await outboundToolGuard(ctx(f.url), JSON.stringify({ tool_name: 'Workflow', cwd: dir, tool_input: { scriptPath: 'a.js' } }), []);
    expect(v?.allow).toBe(false);
  });

  test('入れ子の入力の字を全て集める', () => {
    expect(inputTexts({ a: 'x', b: [{ c: 'y' }, 1, true, null], d: { e: 'z' } })).toEqual(['x', 'y', 'z']);
  });

  test('当てる道具の入力に番号が在れば止め、無ければ通す。通す道具は網に出ない', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    const typed = await outboundToolGuard(c, call('mcp__claude-in-chrome__computer', { action: 'type', text: 'see LOCAL-3' }), []);
    expect(typed?.allow).toBe(false);
    expect(typed?.allow === false && typed.reason).toMatch(/mcp__claude-in-chrome__computer の入力に、ローカルの課題（local-issues）の local-3（番号）/);
    // 出してよい owner の一覧に依らず、的の分からない送り（gist の形）で当てる。
    expect(f.seen.at(-1)?.body.gist).toBe(true);
    expect((await outboundToolGuard(c, call('SendMessage', { to: 'sub', message: { text: ['local-3 の続き'] } }), []))?.allow).toBe(false);
    expect((await outboundToolGuard(c, call('mcp__claude-in-chrome__computer', { action: 'type', text: 'ふつうの字' }), []))?.allow).toBe(true);
    const before = f.seen.length;
    expect(await outboundToolGuard(c, call('mcp__claude_ai_Atlassian_Rovo__addOrEditJiraIssueComment', { body: 'local-3' }), [])).toBeUndefined();
    expect(await outboundToolGuard(c, call('Agent', { prompt: 'local-3' }), [])).toBeUndefined();
    expect(f.seen.length).toBe(before);
  });

  test('SendMessage は、宛先が手元のサブエージェントの id と写しで分かる時だけ当てない。名・読めない時は当てる（t-ga44）', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'roster-send-'));
    try {
      const parent = join(dir, 'example-session.jsonl');
      writeFileSync(parent, '');
      mkdirSync(join(dir, 'example-session', 'subagents'), { recursive: true });
      const sub = join(dir, 'example-session', 'subagents', 'agent-a1b2c3d4e5f6a7b8.jsonl');
      writeFileSync(sub, '');
      const hook = (extra: Record<string, unknown>): string => JSON.stringify({ tool_name: 'SendMessage', ...extra });
      // 親から手元の子へ（id と写し）。
      expect(localSend({ to: 'a1b2c3d4e5f6a7b8' }, hook({ transcript_path: parent }))).toBe(true);
      // 写しの無い id・名・[ref] 付き・transcript_path の無い入力は、当てる側。同じ名の folder・読めない file も手元と見ない。
      mkdirSync(join(dir, 'example-session', 'subagents', 'agent-c1b2c3d4e5f6a7b8.jsonl'));
      expect(localSend({ to: 'c1b2c3d4e5f6a7b8' }, hook({ transcript_path: parent }))).toBe(false);
      const unreadable = join(dir, 'example-session', 'subagents', 'agent-d1b2c3d4e5f6a7b8.jsonl');
      writeFileSync(unreadable, '');
      chmodSync(unreadable, 0o000);
      expect(localSend({ to: 'd1b2c3d4e5f6a7b8' }, hook({ transcript_path: parent }))).toBe(false);
      chmodSync(unreadable, 0o600);
      expect(localSend({ to: 'a0000000000000000' }, hook({ transcript_path: parent }))).toBe(false);
      expect(localSend({ to: 'example-name' }, hook({ transcript_path: parent }))).toBe(false);
      expect(localSend({ to: 'a1b2c3d4e5f6a7b8 [ref]' }, hook({ transcript_path: parent }))).toBe(false);
      expect(localSend({ to: 'a1b2c3d4e5f6a7b8' }, hook({}))).toBe(false);
      expect(localSend({ to: 'a1b2c3d4e5f6a7b8' }, 'not json')).toBe(false);
      // 子から親（main）へは、自分がサブエージェントの時だけ。子から手元の兄弟へは、自分の写しの folder で見る。
      expect(localSend({ to: 'main' }, hook({ transcript_path: sub, agent_id: 'a1b2c3d4e5f6a7b8' }))).toBe(true);
      expect(localSend({ to: 'main' }, hook({ transcript_path: parent }))).toBe(false);
      writeFileSync(join(dir, 'example-session', 'subagents', 'agent-b1b2c3d4e5f6a7b8.jsonl'), '');
      expect(localSend({ to: 'b1b2c3d4e5f6a7b8' }, hook({ transcript_path: sub, agent_id: 'a1b2c3d4e5f6a7b8' }))).toBe(true);
      // 手元への送りは local-issues に聞かずに通す（網に出ない）。手元でない送りは今どおり当てる。
      const f = await started();
      f.hits = ['local-3'];
      const c = ctx(f.url);
      const before = f.seen.length;
      expect(await outboundToolGuard(c, hook({ transcript_path: parent, tool_input: { to: 'a1b2c3d4e5f6a7b8', message: 'local-3 の続き' } }), [])).toBeUndefined();
      expect(f.seen.length).toBe(before);
      expect((await outboundToolGuard(c, hook({ transcript_path: parent, tool_input: { to: 'example-name', message: 'local-3 の続き' } }), []))?.allow).toBe(false);
    }
    finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('local-issues が応えない時は、当てる道具を止め、訳と直し方を出す。通す道具は止めない', async () => {
    const c = ctx(await deadUrl());
    const v = await outboundToolGuard(c, call('mcp__claude_ai_Gmail__send_message', { body: 'x' }), []);
    expect(v?.allow).toBe(false);
    expect(v?.allow === false && v.reason).toMatch(/local-issues（127\.0\.0\.1:\d+）が応えないので止めた.*roster ask tpm/s);
    expect(await outboundToolGuard(c, call('mcp__claude_ai_Atlassian_Rovo__getJiraIssue', { issueIdOrKey: 'AI-1' }), [])).toBeUndefined();
  });
});

describe('GitHub の Issue へ書く記録の分（t-24xf）', () => {
  test('出してよい owner でない repo の Issue へ、番号の在る記録を書く前に止める。出してよい owner の repo と当たらない字は通す', async () => {
    const f = await started();
    f.allowed = ['example-user'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    expect(await outboundRecord(c, 'example-org/r', '【結果】SE: local-3 を直した')).toMatch(/GitHub の Issue へ書く記録に、ローカルの課題（local-issues）の local-3（番号） が在ります（的: example-org\/r）/);
    expect(await outboundRecord(c, 'example-user/r', '【結果】SE: local-3 を直した')).toBeUndefined();
    expect(await outboundRecord(c, 'example-org/r', '【結果】SE: 直した')).toBeUndefined();
  });

  test('local-issues が応えない時は、書く前に止める', async () => {
    expect(await outboundRecord(ctx(await deadUrl()), 'example-org/r', '【結果】SE: 直した')).toMatch(/が応えないので止めた/);
  });
});
