// 外へ出す字の当て（outbound.ts。AI-119 段 5）。偽の local-issues を相手にする（会社の owner・課題は作り物）。
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { exec } from '../src/exec.ts';
import { localIssuesClient } from '../src/local-issues.ts';
import { chunks, CHUNK, OWNERS_CACHE, outboundCalls, outboundGuard, outboundPush, outboundTag, ownerHash, ownersNotice, readOwnersCache, repoOf, writeOwnersCache } from '../src/outbound.ts';
import { ownerNames, ownerSet, ownerStatus } from '../src/commands/task-owner.ts';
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

/** 偽の local-issues。会社の owner と、当てる番号を持つ。 */
interface Fake {
  url: string
  owners: string[]
  /** CheckOutbound に返す番号（的が会社の owner か gist の時だけ）。 */
  hits: string[]
  seen: { path: string, body: Record<string, unknown> }[]
  /** この数の CheckOutbound から後は、答えずに接続を切る（応えない切れ）。 */
  dropFrom?: number
  close: () => Promise<void>
}

async function fake(): Promise<Fake> {
  const f: Partial<Fake> & Pick<Fake, 'owners' | 'hits' | 'seen'> = { owners: [], hits: [], seen: [] };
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
      if (req.url === '/settings/company-owners' && req.method === 'GET') return json({ owners: f.owners });
      if (req.url === '/settings/company-owners' && req.method === 'PUT') {
        f.owners = [...new Set((parsed.owners as string[]).map(o => o.toLowerCase()))].sort();
        return json({ owners: f.owners });
      }
      if (req.url === '/check-outbound') {
        const n = f.seen.filter(s => s.path === 'POST /check-outbound').length;
        if (f.dropFrom !== undefined && n >= f.dropFrom) {
          req.socket.destroy();
          return;
        }
        const owner = typeof parsed.repo === 'string' ? parsed.repo.split('/')[0]?.toLowerCase() : undefined;
        const checked = parsed.gist === true || (owner !== undefined && f.owners.includes(owner));
        const text = String(parsed.text);
        const matches = checked ? f.hits.filter(k => text.toLowerCase().includes(k)).map(key => ({ key, by: 'number' })) : [];
        return json({ checked, ownersSet: f.owners.length > 0, matches });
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

function ctx(url: string): Ctx {
  return {
    env: { ROSTER_LOCAL_ISSUES_URL: url },
    clients: { localIssues: (u: string) => localIssuesClient(u) } as Context['clients'],
    state: new State(tmp('state')),
    now: () => new Date('2026-12-26T00:00:00.000Z'),
    exec,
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
  test('会社の owner の repo へ、番号の在る本文の file を出すと止める（名は訳に出さない）', async () => {
    const f = await started();
    f.owners = ['example-org'];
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

  test('会社でない repo・当たらない字は通す', async () => {
    const f = await started();
    f.owners = ['example-org'];
    f.hits = ['local-3'];
    const c = ctx(f.url);
    expect((await outboundGuard(c, 'gh pr create -R sample2/r --body "local-3"', tmp('w'), 'software-engineer')).allow).toBe(true);
    expect((await outboundGuard(c, 'gh pr create -R example-org/r --body "ふつうの字"', tmp('w'), 'software-engineer')).allow).toBe(true);
    // 外へ出す命令が無ければ、網に出ない。
    const before = f.seen.length;
    expect((await outboundGuard(c, 'ls && git status', tmp('w'), 'software-engineer')).allow).toBe(true);
    expect(f.seen.length).toBe(before);
  });

  test('gist はいつも当てる', async () => {
    const f = await started();
    f.hits = ['local-9'];
    const c = ctx(f.url);
    const dir = tmp('w');
    writeFileSync(join(dir, 'n.txt'), 'local-9\n');
    expect((await outboundGuard(c, 'gh gist create n.txt', dir, 'software-engineer')).allow).toBe(false);
  });

  test('応えた後に控えを取り直す（600。名そのものは持たない）', async () => {
    const f = await started();
    f.owners = ['example-org'];
    const c = ctx(f.url);
    await outboundGuard(c, 'gh pr create -R sample2/r --body x', tmp('w'), 'software-engineer');
    const path = join(c.state.dir, OWNERS_CACHE);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, 'utf8')).not.toContain('example-org');
    expect(readOwnersCache(c)?.hashes).toEqual([ownerHash('example-org')]);
  });

  test('local-issues が応えない時は、控えの owner の repo と gist だけ止める', async () => {
    const c = ctx(await deadUrl());
    // 控えが無い（owner を入れていない）なら、守りが無いのと同じく通す。
    expect((await outboundGuard(c, 'gh pr create -R example-org/r --body x', tmp('w'), 'software-engineer')).allow).toBe(true);
    writeOwnersCache(c, ['Example-Org']);
    const stopped = await outboundGuard(c, 'gh pr create -R example-org/r --body x', tmp('w'), 'software-engineer');
    expect(stopped.allow).toBe(false);
    expect(!stopped.allow && stopped.reason).toMatch(/応えない/);
    expect((await outboundGuard(c, 'gh pr create -R sample2/r --body x', tmp('w'), 'software-engineer')).allow).toBe(true);
    expect((await outboundGuard(c, 'gh gist create -', tmp('w'), 'software-engineer')).allow).toBe(false);
  });

  test('長い字の後ろの切れが応えなくても、前の当たりは捨てない', async () => {
    const f = await started();
    f.owners = ['example-org'];
    f.hits = ['local-3'];
    f.dropFrom = 2;
    const c = ctx(f.url);
    const dir = tmp('w');
    writeFileSync(join(dir, 'b.md'), `local-3 ${'x'.repeat(CHUNK * 2)}`);
    const v = await outboundGuard(c, 'gh pr create -R example-org/r --body-file b.md', dir, 'software-engineer');
    expect(!v.allow && v.reason).toMatch(/local-3/);
  });

  test('名指した file を読めない時は、会社の repo なら止め、ほかは通す', async () => {
    const f = await started();
    f.owners = ['example-org'];
    const c = ctx(f.url);
    const missing = await outboundGuard(c, 'cp a /tmp/none.md && gh pr comment 1 -R example-org/r -F /tmp/roster-outbound-none.md', tmp('w'), 'software-engineer');
    expect(!missing.allow && missing.reason).toMatch(/読めない/);
    expect((await outboundGuard(c, 'gh pr comment 1 -R sample2/r -F /tmp/roster-outbound-none.md', tmp('w'), 'software-engineer')).allow).toBe(true);
  });

  test('役割の無い session の、会社の repo への素の git push を止める', async () => {
    const f = await started();
    f.owners = ['example-org'];
    const c = ctx(f.url);
    const company = repo('example-org/r');
    expect((await outboundGuard(c, 'git push origin x', company, undefined)).allow).toBe(false);
    expect((await outboundGuard(c, 'git push origin x', repo('sample2/r'), undefined)).allow).toBe(true);
    // origin でない remote の名は、その remote の URL を引く。refspec を的と読まない。
    const other = repo('sample2/r');
    execFileSync('git', ['remote', 'add', 'upstream', 'https://github.com/example-org/r.git'], { cwd: other });
    expect((await outboundGuard(c, 'git push upstream feat', other, undefined)).allow).toBe(false);
    expect((await outboundGuard(c, 'git push origin HEAD:refs/heads/feat', company, undefined)).allow).toBe(false);
  });
});

describe('roster push の分', () => {
  test('origin に無い commit の文と足した行を当てる。消した行は当てない', async () => {
    const f = await started();
    f.owners = ['example-org'];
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
    // 会社でない owner の repo は当てない。
    const other = repo('sample2/r');
    writeFileSync(join(other, 'a.txt'), 'local-5\n');
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-am', 'add'], { cwd: other, stdio: 'ignore' });
    expect(await outboundPush(c, other, head(other))).toBeUndefined();
  });

  test('branch の名と、tag の名と注釈の文も当てる', async () => {
    const f = await started();
    f.owners = ['example-org'];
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

describe('roster task set-owners・owners', () => {
  test('set は数だけを出し、控えも取り直す。status も名を出さない', async () => {
    const f = await started();
    const c = ctx(f.url);
    expect(ownerNames(' Example-Org, sample2  ')).toEqual(['Example-Org', 'sample2']);
    expect((await ownerSet(c, [])).code).toBe(1);
    const r = await ownerSet(c, ['Example-Org', 'sample2']);
    expect(r).toEqual({ code: 0, lines: ['会社の owner を 2 つ入れた（名は出さない。控えも取り直した）'] });
    expect(f.owners).toEqual(['example-org', 'sample2']);
    expect(readOwnersCache(c)?.hashes.length).toBe(2);
    const status = await ownerStatus(c);
    expect(status).toEqual(['会社の owner: 2 つ（local-issues から読んだ）']);
    expect(status.join('')).not.toMatch(/example-org|sample2/);
  });

  test('一覧が空・控えが無い時と、CEO の set-owners でなく減った時に 1 行を出す', async () => {
    const f = await started();
    const c = ctx(f.url);
    expect(ownersNotice(c)[0]).toMatch(/未設定/);
    await ownerSet(c, ['example-org', 'sample2']);
    expect(ownersNotice(c)).toEqual([]);
    // 口を直に書かれて減った（CEO の set-owners を通らない取り直し）。
    f.owners = ['sample2'];
    const status = await ownerStatus(c);
    expect(status.join('\n')).toMatch(/前の控えより減った/);
    // CEO が set-owners で入れ直せば消える。
    await ownerSet(c, ['sample2']);
    expect(ownersNotice(c)).toEqual([]);
  });

  test('応えない時の status は控えを出す', async () => {
    const c = ctx(await deadUrl());
    expect((await ownerStatus(c))[0]).toBe('会社の owner: local-issues が応えず、控えも無い');
    mkdirSync(c.state.dir, { recursive: true });
    writeOwnersCache(c, ['example-org']);
    expect((await ownerStatus(c))[0]).toMatch(/控えは 1 つ/);
  });
});
