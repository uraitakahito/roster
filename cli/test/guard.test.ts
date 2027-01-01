import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { heavyPermit } from '../src/commands/heavy.ts';
import { permitsDir } from '../src/heavy.ts';
import { PATH_MARK } from '../src/heavy-path.ts';
import { RUNS_FILE } from '../src/heavy-runs.ts';
import { guard, infraApprove, infraList, infraRevoke, infraRun } from '../src/commands/infra.ts';
import { readRolesConfig, type ConfigSource, type InfraEnv } from '../src/config.ts';
import { codexHooks, commandOf, guardSettings, judge, hitsWords, judgeMcp, judgeWrite, touched, walkPrefix, writeOf, type Approval } from '../src/guard.ts';
import type { RoleName } from '../src/protocol.ts';
import { scanCommand, splitCommands, splitCommandsMarked, SUBSTITUTED } from '../src/shell.ts';
import { world } from './helpers.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { agentTypeOf, judgeFigureFixer } from '../src/figure/fixer-guard.ts';
import { judgeShipReader } from '../src/ship/reader-guard.ts';
import { judgeDependabotScanner } from '../src/dependabot/scanner-guard.ts';
import { PROCESS_TIMEOUT } from './limits.ts';
import { deadUrl } from './next-fake.ts';
import { localIssuesClient } from '../src/local-issues.ts';
import { infraDiff } from '../src/org-adopt.ts';
import { orgWarnings } from '../src/org-infra.ts';

// hook の命令として bin/roster を実の process で起こす試験があるので、環境が混んでいる時は CPU の順番待ちで 5 秒を越える。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

describe('splitCommands', () => {
  test('単純な命令に分け、引用を外し、頭の代入・前に付く語・path・redirect の先を外す', () => {
    expect(splitCommands('cd "/a b" && FOO=1 sudo -E /usr/bin/git commit -m \'x; y\' 2>&1 | tee log')).toEqual([
      ['cd', '/a b'],
      ['git', 'commit', '-m', 'x; y'],
      ['tee', 'log'],
    ]);
  });

  test('$(…)・`…`・sh -c の中の命令を（外の命令より先に）拾い、here-document の中身と注釈は拾わない', () => {
    expect(splitCommands('a=$(b c) d "`e`"\nbash -c \'f; g\'\ncat <<\'E\'\nh i\nE\nj # k')).toEqual([
      ['b', 'c'],
      ['e'],
      ['d', ''],
      ['f'],
      ['g'],
      ['cat'],
      ['j'],
    ]);
  });

  test('置き換えの跡の印は splitCommandsMarked だけが残す（頭は印を除いた字で整える）', () => {
    expect(splitCommands('sudo$(true) pkill$(true) -f x"$(y)":/d')).toEqual([['true'], ['true'], ['y'], ['pkill', '-f', 'x:/d']]);
    expect(splitCommandsMarked('sudo$(true) pkill$(true) -f x"$(y)":/d')).toEqual([['true'], ['true'], ['y'], ['pkill', '-f', `x${SUBSTITUTED}:/d`]]);
  });

  // 前置きの旗の値・operand を命令の名と読まない（local-68。台帳 #3120。前は sudo -u root pkill の頭を root と読み、pkill の止めが外れた）。
  test.each<[string, string[]]>([
    ['sudo -u root pkill -f x', ['pkill', '-f', 'x']],
    ['sudo -g staff pkill -f x', ['pkill', '-f', 'x']],
    ['sudo --user root pkill -f x', ['pkill', '-f', 'x']],
    ['sudo -uroot pkill -f x', ['pkill', '-f', 'x']],
    ['sudo --user=root pkill -f x', ['pkill', '-f', 'x']],
    ['sudo -E -u root -- pkill -f x', ['pkill', '-f', 'x']],
    ['sudo A=1 pkill -f x', ['pkill', '-f', 'x']],
    ['doas -u root pkill -f x', ['pkill', '-f', 'x']],
    ['env -u FOO pkill -f x', ['pkill', '-f', 'x']],
    ['env -C /tmp pkill -f x', ['pkill', '-f', 'x']],
    ['env --chdir /tmp pkill -f x', ['pkill', '-f', 'x']],
    ['env -i -- A=1 pkill -f x', ['pkill', '-f', 'x']],
    ['nice -n 5 pkill -f x', ['pkill', '-f', 'x']],
    ['nice -5 pkill -f x', ['pkill', '-f', 'x']],
    ['timeout 10 pkill -f x', ['pkill', '-f', 'x']],
    ['timeout -s KILL 10 pkill -f x', ['pkill', '-f', 'x']],
    ['timeout --kill-after=5 10s pkill -f x', ['pkill', '-f', 'x']],
    ['gtimeout 5 pkill -f x', ['pkill', '-f', 'x']],
    ['xargs -n 1 pkill -f x', ['pkill', '-f', 'x']],
    ['xargs -P 4 -I {} pkill -f {}', ['pkill', '-f', '{}']],
    ['xargs -I{} pkill -f {}', ['pkill', '-f', '{}']],
    ['exec -a foo pkill -f x', ['pkill', '-f', 'x']],
    ['time -p pkill -f x', ['pkill', '-f', 'x']],
    ['caffeinate -i -t 60 pkill -f x', ['pkill', '-f', 'x']],
    ['stdbuf -o0 -e L pkill -f x', ['pkill', '-f', 'x']],
    ['arch -arch arm64 pkill -f x', ['pkill', '-f', 'x']],
    ['nohup pkill -f x', ['pkill', '-f', 'x']],
    ['builtin exec pkill -f x', ['pkill', '-f', 'x']],
    ['command exec -a z pkill -f x', ['pkill', '-f', 'x']],
    // path つきの前置き。
    ['/usr/bin/env pkill -f x', ['pkill', '-f', 'x']],
    ['/usr/bin/sudo -u root pkill -f x', ['pkill', '-f', 'x']],
    // 重ねた前置き。
    ['sudo -u root env -u X nice -n 3 pkill -f x', ['pkill', '-f', 'x']],
    ['FOO=1 timeout 60 xargs -n 1 hc send x', ['hc', 'send', 'x']],
    // env -S の値は命令の字（sh -c と同じに中を読む）。
    ['env -S "pkill -f x"', ['pkill', '-f', 'x']],
    ['env -S\'pkill -f x\'', ['pkill', '-f', 'x']],
    ['env --split-string="hc send x"', ['hc', 'send', 'x']],
    ['env -u A -S "sudo -u root pkill -f x"', ['pkill', '-f', 'x']],
    // 字を動かす命令（local-68 の plan-2 の (3)）: watch は語をつないだ字（-x は語のまま）、su・flock・script は -c の字、BSD の script は file の後ろの語。
    ['watch -n 5 \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['watch -n5 pkill -f x', ['pkill', '-f', 'x']],
    ['watch -x pkill -f x', ['pkill', '-f', 'x']],
    ['watch -d pkill -f x', ['pkill', '-f', 'x']],
    ['watch --interval=2 -- pkill -f x', ['pkill', '-f', 'x']],
    ['su -c \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['su root -c \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['su - root --command=\'pkill -f x\'', ['pkill', '-f', 'x']],
    ['su -lc \'pkill -f x\' root', ['pkill', '-f', 'x']],
    ['flock /tmp/l -c \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['flock -w 5 /tmp/l pkill -f x', ['pkill', '-f', 'x']],
    ['script -c \'pkill -f x\' /dev/null', ['pkill', '-f', 'x']],
    ['script -q /dev/null pkill -f x', ['pkill', '-f', 'x']],
    ['script -q -t 0 /tmp/o pkill -f x', ['pkill', '-f', 'x']],
    ['su root -- -c \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['su -- root -c \'pkill -f x\'', ['pkill', '-f', 'x']],
    ['FOO+=1 pkill -f x', ['pkill', '-f', 'x']],
    ['sandbox-exec -n no-network pkill -f x', ['pkill', '-f', 'x']],
    // 後ろの命令の引数の -c は、flock の字と読まない。
    ['flock /tmp/l pkill -c -f x', ['pkill', '-c', '-f', 'x']],
    // 略した長い旗は、getopt_long と同じに紛れの無い頭で当てる（plan-2 の (3)）。
    ['sudo --us root pkill -f x', ['pkill', '-f', 'x']],
    ['env --unse FOO pkill -f x', ['pkill', '-f', 'x']],
    ['timeout --sig KILL 10 pkill -f x', ['pkill', '-f', 'x']],
    // env -S の字は env の引数として読み直す（中に env の旗と代入も。review-1 の指摘 2）。
    ['env -S -i pkill -f x', ['pkill', '-f', 'x']],
    ['env -S \'sudo -u root\' pkill -f x', ['pkill', '-f', 'x']],
    ['env -S \'-u X pkill -f x\'', ['pkill', '-f', 'x']],
    ['env -S \'pkill\\_-f\\_x\'', ['pkill', '-f', 'x']],
    ['env -iS \'pkill -f x\'', ['pkill', '-f', 'x']],
    // GNU xargs の --replace・--eof・--max-lines は = でくっ付けた時だけ値を取る（review-1 の指摘 1）。
    ['xargs --replace pkill -f x', ['pkill', '-f', 'x']],
    ['xargs --eof roster start', ['roster', 'start']],
    ['xargs --max-lines pkill -f x', ['pkill', '-f', 'x']],
    ['xargs --replace={} pkill -f {}', ['pkill', '-f', '{}']],
    // まとめた短い旗は getopt と同じに読む（review-1 の指摘 3）。
    ['sudo -iu root pkill -f x', ['pkill', '-f', 'x']],
    ['sudo -Eu root pkill -f x', ['pkill', '-f', 'x']],
    ['sudo -nu root pkill -f x', ['pkill', '-f', 'x']],
    ['env -iu FOO pkill -f x', ['pkill', '-f', 'x']],
    ['xargs -0n 1 pkill -f x', ['pkill', '-f', 'x']],
    ['nice -n5 pkill -f x', ['pkill', '-f', 'x']],
    ['arch -x86_64 pkill -f x', ['pkill', '-f', 'x']],
    ['env - pkill -f x', ['pkill', '-f', 'x']],
    // env -S の字は env と同じに割る（1 行に貼り直さない。# は字の中の注・; は字。review-2 の指摘 2）。
    ['env -S \'#\' pkill -f x', ['pkill', '-f', 'x']],
    ['env -S \'a;b\' pkill -f x', ['a;b', 'pkill', '-f', 'x']],
    ['env -S \'pkill "-f" x # y\'', ['pkill', '-f', 'x']],
    // chrt の値を取る旗（review-2 の提案 5）と、表の object の prototype の名（提案 7）。
    ['chrt -T 100 0 pkill -f x', ['pkill', '-f', 'x']],
    ['toString -x pkill', ['toString', '-x', 'pkill']],
    ['constructor pkill -f x', ['constructor', 'pkill', '-f', 'x']],
    // 表に足した前置き（review-1 の提案 9）。
    ['setsid -w pkill -f x', ['pkill', '-f', 'x']],
    ['ionice -c 3 pkill -f x', ['pkill', '-f', 'x']],
    ['taskset 0x1 pkill -f x', ['pkill', '-f', 'x']],
    ['chrt -f 10 pkill -f x', ['pkill', '-f', 'x']],
    ['flock -w 5 /tmp/l pkill -f x', ['pkill', '-f', 'x']],
    // 在り処を見るだけの command -v・-V は後ろを動かさないので、外さない（前は頭を pkill と読み、止めすぎた）。
    ['command -v pkill', ['command', '-v', 'pkill']],
    ['command -V hc', ['command', '-V', 'hc']],
    ['command -pv pkill', ['command', '-pv', 'pkill']],
    ['command -vp pkill', ['command', '-vp', 'pkill']],
    // 前置きの旗の値が命令の名の字でも、値と読む（前は頭を pkill と読み、止めすぎた）。
    ['env -u pkill ls', ['ls']],
    ['xargs -I pkill echo', ['echo']],
    ['sudo -u hc ls', ['ls']],
  ])('前置きの旗の値と operand を飛ばす: %s', (command, words) => {
    expect(splitCommands(command)).toEqual([words]);
  });

  // 字を動かす旗の無い su・命令の無い script は、後ろに命令が無い（su の operand は利用者の名）。
  test('字を動かす旗の無い su と命令の無い script', () => {
    expect(splitCommands('su root')).toEqual([]);
    expect(splitCommands('script -q /dev/null')).toEqual([['script', '-q', '/dev/null']]);
  });

  // BSD の script の file の後ろの -c は、後ろの命令の旗か util-linux の字か読み分けられないので、両方の読み（review-8 の指摘 1）。
  test('file の後ろに -c の在る script は両方の読み', () => {
    expect(splitCommands('script -q /dev/null claude -c')).toEqual([['claude', '-c']]);
    expect(splitCommands('script -q /dev/null pkill -f x -c 1')).toEqual([['1'], ['pkill', '-f', 'x', '-c', '1']]);
    expect(splitCommands('script out.log -c \'pkill -f x\'')).toEqual([['pkill', '-f', 'x'], ['-c', 'pkill -f x']]);
  });

  // sudo の -h は help とも -h host とも読めるので、両方の読みを返す（review-1 の指摘 4）。
  test('読み分けられない旗は両方の読みを返す: sudo -h host pkill -f x', () => {
    expect(splitCommands('sudo -h host pkill -f x')).toEqual([['pkill', '-f', 'x'], ['host', 'pkill', '-f', 'x']]);
    expect(splitCommands('sudo --host=host pkill -f x')).toEqual([['pkill', '-f', 'x']]);
  });

  // 重ねた -h で読みの数が増えない（次の語が旗なら値でない・同じ所でまた分けない。review-2 の指摘 1）。
  test('重ねた sudo -h の読みは -h の数に比例するまで', () => {
    expect(splitCommands(`sudo ${'-h '.repeat(30)}pkill -f x`)).toEqual([['x'], ['pkill', '-f', 'x']]);
    expect(splitCommands(`sudo ${'-h x '.repeat(30)}pkill`)).toHaveLength(31);
  });
});

const infra: Record<string, InfraEnv> = {
  'apple-container': { guard: 'free', match: ['container '] },
  'windmill': { guard: 'tpm', match: ['wmill '] },
  'aws-staging': { guard: 'human', match: ['aws ', 'ssh staging'] },
  'castlist': { guard: 'human-only', match: ['container stop castlist'] },
};
const now = new Date('2026-11-20T12:00:00.000Z');
const open: Approval = { until: '2026-11-20T12:30:00.000Z' };
const expired: Approval = { until: '2026-11-20T11:59:59.000Z' };
/** github を宣言した設定（guard は、1 つでもあるかだけを見る）。 */
const githubSource: ConfigSource = { name: 'web', dir: '/w/web', file: '/w/web/.claude/roles/config.jsonc', exists: true, written: ['tracker'], config: { tracker: 'github', transport: 'herdr', infra: {}, mcp: {}, mcpGuard: {}, roles: {} } };
const ask = (command: string, role?: RoleName, approval?: Approval, tracker: 'none' | 'github' = 'none') =>
  judge({ command, role, project: 'ai', config: { infra, trackers: { jira: [], github: tracker === 'github' ? [githubSource] : [] } }, approvals: { 'aws-staging': approval, 'castlist': approval }, now });

describe('scanCommand（t-y67q）', () => {
  test.each<[string, boolean]>([
    ['cat > x.md', true],
    ['echo x >> log', true],
    ['echo x >| log', true],
    ['roster file put x >& log', true],
    ['roster file put x &> log', true],
    ['git commit -m "$(echo x > y)"', true],
    ['pnpm test 2>&1', false],
    ['echo x >&2', false],
    ['echo x >&-', false],
    ['echo x > /dev/null 2>&1', false],
    ['echo "<p>a</p> > b"', false],
    ['echo \'a > b\'', false],
    ['cat <<\'EOF\' | grep x\n<p>a > b</p>\nEOF', false],
    ['grep x < in.txt', false],
    ['tee >(cat > f)', true],
    ['printf x 1<> .git/config', true],
    ['echo x | tee >(grep y)', false],
  ])('書き出し: %s', (command, writes) => {
    expect(scanCommand(command).writes.length > 0).toBe(writes);
  });

  test('命令の置き換えの中も、頭の代入・path を書いたままで返す', () => {
    expect(scanCommand('git commit -m "$(GIT_EDITOR=x git commit --amend)"').commands).toEqual([['GIT_EDITOR=x', 'git', 'commit', '--amend'], ['git', 'commit', '-m', '']]);
    expect(scanCommand('echo `/tmp/grep x`').commands).toEqual([['/tmp/grep', 'x'], ['echo', '']]);
    // splitCommands の形は変えない（頭を整える）。
    expect(splitCommands('git commit -m "$(GIT_EDITOR=x git commit --amend)"')).toEqual([['git', 'commit', '--amend'], ['git', 'commit', '-m', '']]);
  });

  test('命令の置き換えの中の算術の << は、終わりの印の行が無ければ here-document と読まない（review-5 の指摘 3）', () => {
    expect(scanCommand('x="$(\necho $((1<<2))\n)"\nbash -c \'y\'').commands.at(-1)).toEqual(['bash', '-c', 'y']);
  });

  test('命令の置き換えの中の here-document の本文は、字のまま読み飛ばす（本文の \' と ) で崩れない。review-3 の指摘 4）', () => {
    const body = 'gh pr create --title t --body "$(cat <<\'EOF\'\nit\'s done (see #1)\nEOF\n)"';
    expect(scanCommand(body).commands).toEqual([['cat'], ['gh', 'pr', 'create', '--title', 't', '--body', '']]);
    expect(scanCommand(`${body}\nprintf '%s' x | bash`).commands).toEqual([['cat'], ['gh', 'pr', 'create', '--title', 't', '--body', ''], ['printf', '%s', 'x'], ['bash']]);
  });

  test('bodies の旗: 引用しない here-document の本文の置き換えを、命令として読む（t-wdgr）', () => {
    const unmarked = (words: string[][]): string[][] => words.map(w => w.map(x => x.replaceAll(SUBSTITUTED, '')));
    expect(scanCommand('cat > x <<EOF\n$(container ls)\nEOF', true).commands).toContainEqual(['container', 'ls']);
    expect(scanCommand('cat > x <<EOF\n`container ls`\nEOF', true).commands).toContainEqual(['container', 'ls']);
    // 旗が無ければ、今までどおり本文は読まない。
    expect(scanCommand('cat > x <<EOF\n$(container ls)\nEOF').commands).not.toContainEqual(['container', 'ls']);
    // 引用した here-document と、backslash を付けた $( は字。
    expect(scanCommand('cat > x <<\'EOF\'\n$(container ls)\nEOF', true).commands).not.toContainEqual(['container', 'ls']);
    expect(scanCommand('cat > x <<EOF\n\\$(container ls)\nEOF', true).commands).not.toContainEqual(['container', 'ls']);
    // sh -c・eval の中で開いた字にも、旗を渡す（review-2 の指摘 2）。
    expect(unmarked(splitCommandsMarked('sh -c \'cat > x <<EOF\n$(container ls)\nEOF\'', true))).toContainEqual(['container', 'ls']);
    expect(unmarked(splitCommandsMarked('eval "cat > x <<EOF\n\\$(container ls)\nEOF"', true))).toContainEqual(['container', 'ls']);
    expect(unmarked(splitCommandsMarked('sh -c \'cat > x <<EOF\n$(container ls)\nEOF\''))).not.toContainEqual(['container', 'ls']);
  });

  test('$\'…\' は印を解いて 1 語、$"…" は "…" と同じ（t-wdgr の review-3 の指摘 5）', () => {
    expect(scanCommand('echo $\'a b\\\'c\\nd\\\\\' x').commands).toEqual([['echo', 'a b\'c\nd\\', 'x']]);
    expect(scanCommand('echo $"a $(ls) b"').commands).toEqual([['ls'], ['echo', 'a  b']]);
    // "…" の中の $'…' は字。$( の中の $'…' の \' で、置き換えの終わりを読み違えない。
    expect(scanCommand('echo "$\'x\'"').commands).toEqual([['echo', '$\'x\'']]);
    // 数の印と \c（review-4 の指摘 2）。
    expect(scanCommand('echo $\'\\x41\\102\\u0043\\U00000044\\cA\\q\'').commands).toEqual([['echo', 'ABCD\u0001\\q']]);
    expect(scanCommand('echo $(printf $\'a\\\')\') z').commands).toEqual([['printf', 'a\')'], ['echo', '', 'z']]);
  });
});

describe('touched', () => {
  test('match のどれかに語で当たる環境を返す', () => {
    expect(touched('cd /w && aws ecs update-service --cluster x', infra)).toEqual(['aws-staging']);
    expect(touched('ssh staging uptime; container ls', infra)).toEqual(['apple-container', 'aws-staging']);
    // 語の頭だけが同じ語（staging-01）には、字の含みで当てない（t-wdgr）。
    expect(touched('ssh staging-01 uptime', infra)).toEqual([]);
    expect(touched('git status', infra)).toEqual([]);
  });
});

describe('touched: 命令の語で当てる（t-7j37。台帳 #253）', () => {
  // 4 つの repo の設定と同じ形（* の項目は、今の項目と並べて足した物）。
  const real: Record<string, InfraEnv> = {
    callboard: { guard: 'tpm', match: ['--name callboard', 'container stop callboard', 'container rm callboard', '--name=callboard'] },
    castlist: { guard: 'human-only', match: ['--name castlist.box', 'container stop castlist.box', 'container volume delete castlist-data', 'container volume rm castlist-data', '-v castlist-data', 'container volume delete castlist-data*', 'container volume rm castlist-data*', '-v castlist-data*'] },
    pagetray: { guard: 'tpm', match: ['--name pagetray', 'container stop pagetray', 'container volume rm pagetray-data', '-v pagetray-data', 'container volume rm pagetray-data*', '-v pagetray-data*'] },
  };
  const hit = (command: string): string[] => touched(command, real);

  test.each<[string, string[]]>([
    // 当たり過ぎだった物（今は通す）。
    ['roster file put x.png --reviewed --name callboard-x.png', []],
    ['roster file put x.png --reviewed --name callboard-x.png 2>&1', []],
    ['git commit -m "container stop callboard を足す"', []],
    ['git commit -m "a" -m "bash で container stop callboard"', []],
    ['grep -rn "container stop callboard" docs', []],
    ['rg -- "-v castlist-data" .', []],
    ['roster ask devops --what "container stop pagetray" --why "バージョンを上げる"', []],
    ['container run --name smoke-callboard img', []],
    // 語で当たる物。
    ['container stop callboard', ['callboard']],
    ['container stop -t 10 callboard', ['callboard']],
    ['sudo container rm -f callboard', ['callboard']],
    ['container run -d --name callboard img', ['callboard']],
    ['container run -d --name=callboard img', ['callboard']],
    ['echo container stop callboard', ['callboard']],
    ['timeout 60 container volume delete castlist-data-v1', ['castlist']],
    ['sudo -u root container stop pagetray', ['pagetray']],
    ['nice -n 5 container stop pagetray', ['pagetray']],
    ['caffeinate -i container stop pagetray', ['pagetray']],
    ['container volume rm pagetray-data-v1', ['pagetray']],
    ['container run -v pagetray-data-v1:/data img', ['pagetray']],
    ['sh -c \'container stop pagetray\'', ['pagetray']],
    ['roster infra run pagetray -- container stop pagetray', ['pagetray']],
    // sh -c（前置きの後ろも）・ssh に渡す字は、命令として開いて語で当てる（t-wdgr）。
    ['timeout 60 sh -c \'container volume delete castlist-data-v1\'', ['castlist']],
    ['timeout 60 /bin/sh -c \'container volume delete castlist-data-v1\'', ['castlist']],
    ['sudo -u root bash -c \'container stop pagetray\'', ['pagetray']],
    ['fish -c \'container stop pagetray\'', ['pagetray']],
    ['ssh host \'container stop pagetray\'', ['pagetray']],
    // env -S の字も、sh -c と同じに命令として開く（local-68）。
    ['env -S \'container stop pagetray\'', ['pagetray']],
    // 書き出しは見ない。命令の置き換えの中は命令（t-y67q・t-wdgr）。
    ['roster file put x --reviewed --name callboard-x.png > log', []],
    ['roster file put x --reviewed --name callboard-x.png >& log', []],
    ['roster file put x --reviewed --name callboard-x.png &> log', []],
    ['roster file put x --reviewed --name callboard-x.png >&2', []],
    ['roster file put x --reviewed --name callboard-x.png 2>/dev/null', []],
    ['git commit -m "$(container stop pagetray)"', ['pagetray']],
    // 字を動かす命令（watch・su -c・script・flock -c）の中も開く（local-68 の plan-2 の (3)。前は t-wdgr の残る穴）。
    ['watch -n 5 \'container stop pagetray\'', ['pagetray']],
    ['su root -c \'container stop pagetray\'', ['pagetray']],
    ['script -q /dev/null container stop pagetray', ['pagetray']],
    ['flock /tmp/l -c \'container stop pagetray\'', ['pagetray']],
    // 字の含みだけで当たっていた物（今は通す。t-wdgr。監査 4 の R22 (a)）。命令の位置の語でも、開く字でもない。
    ['container stop callboard-old', []],
    ['bash <<\'X\'\ncontainer stop pagetray\nX', []],
    ['cat <<X | sh\ncontainer stop pagetray\nX', []],
    ['bash <<< \'container stop pagetray\'', []],
    ['echo \'container stop pagetray\' | sh', []],
    ['sh <(echo \'container stop pagetray\')', []],
    ['trap \'container stop pagetray\' EXIT', []],
    ['echo \'container stop pagetray\' > /tmp/x.sh && chmod +x /tmp/x.sh && /tmp/x.sh', []],
    ['echo \'container stop pagetray\' | at now', []],
    ['git rebase -x \'container stop pagetray\' HEAD~1', []],
    ['tmux new -d \'container stop pagetray\'', []],
    ['awk \'BEGIN{system("container stop pagetray")}\'', []],
    ['GIT_EDITOR=\'container stop pagetray\' git commit --amend', []],
    ['git -c core.editor=\'container stop pagetray\' commit', []],
    ['env FOO=1 roster ask devops --what "container stop pagetray"', []],
    ['/tmp/roster ask devops --what "container stop pagetray"', []],
    ['git commit -m "$(GIT_EDITOR=\'container stop pagetray\' git commit --amend)"', []],
    ['git commit -m "$(/tmp/grep \'container stop pagetray\')"', []],
    ['git commit -m "`/tmp/grep \'container stop pagetray\'`"', []],
  ])('%s', (command, expected) => {
    expect(hit(command)).toEqual(expected);
  });

  test('hitsWords: 頭が旗の項目は続けて、頭が旗でない項目は順に（間に何が挟まってもよい）', () => {
    expect(hitsWords(['container', 'run', '--name', 'x', 'callboard'], '--name callboard')).toBe(false);
    expect(hitsWords(['container', 'stop', 'x', 'callboard'], 'container stop callboard')).toBe(true);
    expect(hitsWords(['container', 'callboard', 'stop'], 'container stop callboard')).toBe(false);
    expect(hitsWords(['a', '-v', 'pagetray-data-v1:/data'], '-v pagetray-data*')).toBe(true);
    expect(hitsWords(['a', '-v', 'pagetray-data-v1:/data'], '-v pagetray-data')).toBe(false);
  });
});

describe('touched: 名を書かずに的を選ぶ命令（t-9tac）', () => {
  const real: Record<string, InfraEnv> = {
    callboard: { guard: 'tpm', match: ['--name callboard', 'container start callboard', 'container stop callboard', 'container kill callboard', 'container rm callboard'] },
    castlist: { guard: 'human-only', match: ['--name castlist.box', 'container stop castlist.box', 'container delete castlist.box', 'container volume delete castlist-data*', 'container v rm castlist-data*', '-v castlist-data*'] },
    builder: { guard: 'tpm', match: ['--name buildkit', 'container builder start', 'container builder stop', 'container stop buildkit'] },
  };
  const hit = (command: string): string[] => touched(command, real);

  test.each<[string, string[]]>([
    // 名を書かない形は、その動詞を持つ環境に全て当たる。
    ['container stop --all', ['callboard', 'castlist', 'builder']],
    ['container stop -a', ['callboard', 'castlist', 'builder']],
    ['container stop -t 5 --all', ['callboard', 'castlist', 'builder']],
    ['container --debug stop --all', ['callboard', 'castlist', 'builder']],
    // 動詞を宣言しない環境にも当たる（名を宣言した container は、宣言に無い動詞でも全て当たる。t-d37r）。
    ['container kill -a', ['callboard', 'castlist', 'builder']],
    ['container delete -af', ['callboard', 'castlist', 'builder']],
    ['container delete -fa', ['callboard', 'castlist', 'builder']],
    ['container stop $(container ls -q)', ['callboard', 'castlist', 'builder']],
    ['container stop `container ls -q`', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs container stop', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs -n1 container rm -f', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs -I{} container rm -f {}', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs -I % container stop %', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs container stop -t 5', ['callboard', 'castlist', 'builder']],
    ['container ls -q | xargs container kill -s KILL', ['callboard', 'castlist', 'builder']],
    ['container stop --all mytest', ['callboard', 'castlist', 'builder']],
    ['for c in a b; do container stop "$c"; done', ['callboard', 'castlist', 'builder']],
    ['container stop callboard-*', ['callboard', 'castlist', 'builder']],
    ['container volume delete --all', ['castlist']],
    ['container v rm $(container v ls -q)', ['castlist']],
    ['sudo container stop --all', ['callboard', 'castlist', 'builder']],
    // 名を書いた自分の container・読むだけ・help・別の動詞は通す。
    ['container stop mytest', []],
    ['container rm -f mytest other', []],
    ['container start -a mytest', []],
    ['container stop -t 5 mytest', []],
    ['container stop --help', []],
    ['container ls -a', []],
    ['container logs $(cat id)', []],
    ['container builder status', []],
    // 名を宣言しない項目・終わりの語が名でない項目からは動詞を引かない（review-1 の指摘 2）。
    ['container volume inspect $V', []],
    ['container volume', []],
    ['container builder status $(x)', []],
    // 動詞の語は続けて並ぶ物だけ（container の中で打つ命令は当てない。review-1 の指摘 3）。
    ['container exec mytest rm -f /tmp/*.log', []],
    ['container run --rm alpine rm -rf /w/*', []],
    ['container run --rm alpine kill -a', []],
    ['container stop -t 5 -s TERM mytest', []],
    ['container image prune -a', []],
    ['container run --rm -d img', []],
    ['grep -rn "container stop --all" docs', []],
    ['git commit -m "container stop --all を止める"', []],
    ['roster ask tpm "container stop $(container ls -q) を打ちたい"', []],
    // 動詞の間に旗でない語が挟まる形は、別の動詞（builder stop は builder の項目だけに当たる）。
    ['container builder stop', ['builder']],
  ])('%s', (command, expected) => {
    expect(hit(command)).toEqual(expected);
  });

  test('名を宣言しない環境の項目も、旗の値が挟まる形には当たる（ssh -p 22 staging）', () => {
    const plain: Record<string, InfraEnv> = { staging: { guard: 'tpm', match: ['ssh staging'] } };
    expect(touched('ssh -p 22 staging uptime', plain)).toEqual(['staging']);
    expect(touched('ssh staging uptime', plain)).toEqual(['staging']);
  });

  test('名を書かない命令を止めた訳には、名を書いて打つ案内が付く', () => {
    const verdict = judge({ command: 'container stop --all', role: 'software-engineer', project: 'ai', config: { infra: real, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date() });
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('名を書いて打って');
    const named = judge({ command: 'container stop callboard', role: 'software-engineer', project: 'ai', config: { infra: real, trackers: { jira: [], github: [] } }, approvals: {}, now: new Date() });
    if (!named.allow) expect(named.reason).not.toContain('名を書いて打って');
  });
});

describe('環境の手続き', () => {
  test.each<[string, string, RoleName | undefined, Approval | undefined, boolean]>([
    ['どの環境にも当たらない', 'git status', 'software-engineer', undefined, true],
    ['自由は、どのメンバーも', 'container restart web', 'software-engineer', undefined, true],
    ['自由は、TPM メンバーも', 'container restart web', undefined, undefined, true],
    ['TPM に相談は、DevOps Engineer メンバーだけ', 'wmill sync push', 'devops-engineer', undefined, true],
    ['TPM に相談を、Software Engineer メンバーが打つ', 'wmill sync push', 'software-engineer', undefined, false],
    ['TPM に相談を、TPM メンバーが打つ', 'wmill sync push', undefined, undefined, false],
    ['HUMAN の承認が無い', 'aws ecs update-service', 'devops-engineer', undefined, false],
    ['HUMAN の承認の期限の中', 'aws ecs update-service', 'devops-engineer', open, true],
    ['HUMAN の承認が切れた', 'aws ecs update-service', 'devops-engineer', expired, false],
    ['承認があっても、DevOps Engineer メンバーでない', 'aws ecs update-service', 'software-engineer', open, false],
    ['2 つの環境に触るなら、どちらも満たす', 'container ls && aws s3 ls', 'devops-engineer', undefined, false],
    ['HUMAN だけを、Software Engineer メンバーが打つ', 'container stop castlist', 'software-engineer', undefined, false],
    ['HUMAN だけを、TPM メンバーが打つ', 'container stop castlist', undefined, undefined, false],
    ['HUMAN だけを、DevOps Engineer メンバーが打つ', 'container stop castlist', 'devops-engineer', undefined, false],
    ['HUMAN だけは、承認があっても DevOps Engineer メンバーが打てない', 'container stop castlist', 'devops-engineer', open, false],
    ['HUMAN だけを、Auditor が打つ', 'container stop castlist', 'auditor', undefined, false],
  ])('%s', (_, command, role, approval, allow) => {
    expect(ask(command, role, approval).allow).toBe(allow);
  });

  test('止めた訳に、次にすることを書く', () => {
    expect(ask('wmill sync push', 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('roster ask devops') as string });
    expect(ask('aws s3 rm x', 'devops-engineer')).toEqual({ allow: false, reason: expect.stringContaining('roster infra approve aws-staging') as string });
    expect(ask('aws s3 rm x', 'devops-engineer', expired)).toEqual({ allow: false, reason: expect.stringContaining('承認は 2026-11-20T11:59:59.000Z で切れた') as string });
    expect(ask('container stop castlist', 'devops-engineer')).toEqual({ allow: false, reason: expect.stringContaining('HUMAN が自分の terminal で') as string });
    expect(ask('container stop castlist', 'devops-engineer')).toEqual({ allow: false, reason: expect.stringContaining('roster ask human') as string });
  });

  // castlist の repo の設定に足す 2 つ（t-gbh2 plan-3）。--migrate は 2 つの環境に当たるので、TPM に相談と HUMAN の承認の両方を満たす。
  test('roster castlist upgrade は DevOps Engineer メンバーだけ、--migrate は加えて HUMAN の承認の期限の中だけ（t-gbh2）', () => {
    const upgrade: Record<string, InfraEnv> = {
      'castlist-upgrade': { guard: 'tpm', match: ['roster castlist upgrade'] },
      'castlist-migrate': { guard: 'human', match: ['roster castlist upgrade --migrate'] },
    };
    const judgeUpgrade = (command: string, role: RoleName | undefined, approval?: Approval) =>
      judge({ command, role, project: 'ai', config: { infra: upgrade, trackers: { jira: [], github: [] } }, approvals: { 'castlist-migrate': approval }, now }).allow;
    expect(judgeUpgrade('roster castlist upgrade --dry-run', 'devops-engineer')).toBe(true);
    expect(judgeUpgrade('roster castlist upgrade', 'devops-engineer')).toBe(true);
    expect(judgeUpgrade('roster castlist upgrade --clear', 'devops-engineer')).toBe(true);
    expect(judgeUpgrade('roster castlist upgrade', 'software-engineer')).toBe(false);
    expect(judgeUpgrade('roster castlist upgrade', undefined)).toBe(false);
    expect(judgeUpgrade('roster castlist upgrade --migrate', 'devops-engineer')).toBe(false);
    expect(judgeUpgrade('roster castlist upgrade --migrate', 'devops-engineer', expired)).toBe(false);
    expect(judgeUpgrade('roster castlist upgrade --migrate', 'devops-engineer', open)).toBe(true);
    expect(judgeUpgrade('roster castlist upgrade --migrate', 'software-engineer', open)).toBe(false);
    // 旗の順が違っても castlist-migrate に当たる。
    expect(judgeUpgrade('roster castlist upgrade --dry-run --migrate', 'devops-engineer')).toBe(false);
    expect(judgeUpgrade('roster castlist upgrade --migrate --dry-run', 'devops-engineer')).toBe(false);
    // 読むだけの roster castlist（status など）には当たらない。
    expect(judgeUpgrade('roster castlist status', 'software-engineer')).toBe(true);
  });
});

describe('figure-fix の skill が打つ命令（AI-43）', () => {
  // fork の中の roster は呼んだメンバーとして動き、guard も効く。書き手になりうるメンバーで、skill の本文が打つ命令を止めないこと。
  test.each<[RoleName | undefined]>([['software-engineer'], ['tech-lead'], ['devops-engineer'], [undefined]])('%s', (role) => {
    for (const command of [
      'roster figure validate /w/figs/flow.json',
      'roster figure embed /w/plan.html --out /w/plan.out.html',
      'roster figure shot /w/plan.out.html',
      'roster figure setup',
      'roster figure draft /w/figs/flow.draft',
      'roster figure check /w/figs/flow.draft --round 1',
      'roster figure nudge /w/figs/flow.draft --set /edges/3/labelDy=20',
    ]) expect(ask(command, role)).toEqual({ allow: true });
  });
});

describe('figure-fixer の subagent（t-p9s6）', () => {
  const hook = (command: string, agent?: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) });
  const member = (w: ReturnType<typeof world>) => ({ ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } });

  test.each([
    'roster figure draft /w/figs/flow.draft',
    'roster figure validate /w/figs/flow.draft',
    'roster figure embed /w/plan.html --out /w/plan.out.html --figure /w/figs/flow.draft',
    'roster figure check /w/figs/flow.draft --round 1',
    'roster figure nudge /w/figs/flow.draft --set /edges/3/labelDy=20',
    'roster figure nudge /w/figs/flow.draft --set \'/edges/3/via=[[120,40],[200,40]]\' --set /edges/1/route="bottom-channel"',
    'roster figure nudge /w/figs/flow.draft --list',
    'roster figure shot /w/plan.out.html --figure /w/figs/flow.draft',
  ])('通す: %s', async (command) => {
    expect(judgeFigureFixer(command)).toEqual({ allow: true });
    expect(await guard(member(world()), hook(command, 'figure-fixer'))).toEqual({ allow: true });
  });

  test.each([
    'python3 -c "import json"',
    'sed -i "" s/a/b/ /w/figs/flow.json',
    'cp /w/x.json /w/figs/flow.json',
    'cat /w/figs/flow.json',
    'roster figure draft /w/figs/flow.draft > /w/figs/flow.json',
    'roster figure nudge /w/figs/flow.draft --list; rm -f /w/x',
    'roster figure check /w/figs/flow.draft && node -e 1',
    'roster figure validate $(cat /w/x)',
    'roster figure shot /w/plan.out.html --dir /w/png',
    'roster figure shot /w/plan.out.html --dir=/w/png',
    'roster figure setup',
    'roster figure guide x',
    'roster report done --url x',
  ])('止める: %s', async (command) => {
    expect(judgeFigureFixer(command).allow).toBe(false);
    const verdict = await guard(member(world()), hook(command, 'figure-fixer'));
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('figure-fixer の subagent では');
  });

  test('ほかの subagent・メンバーの主の会話には効かない', async () => {
    expect((await guard(member(world()), hook('cat /w/figs/flow.json'))).allow).toBe(true);
    expect((await guard(member(world()), hook('cat /w/figs/flow.json', 'general-purpose'))).allow).toBe(true);
    expect(agentTypeOf('not json')).toBeUndefined();
  });
});

describe('道具の直打ち', () => {
  test.each([
    'cd /w && hc kill ai-1',
    'acli jira workitem comment create --key AI-1 --body-file f.json',
    'acli jira workitem transition --key AI-1 --status "完了" --yes',
    // 命令の頭が道具なら、前に何が付いても、どこに並んでも止める。
    'true; acli jira workitem transition --key A',
    'ls | hc label x wait=y',
    'false || hc label x wait=y',
    'echo a\nhc label x wait=y',
    'FOO=1 BAR=2 acli jira workitem transition --key A',
    'env -i PATH=/bin acli jira workitem transition --key A',
    'sudo -E hc label x wait=y',
    '/opt/homebrew/bin/acli jira workitem comment create --key A',
    '"acli" jira workitem transition --key A',
    'hc label x wait=y 2>&1 >/dev/null',
    'if true; then hc label x wait=y; fi',
    '{ hc label x wait=y; }',
    '(cd /w && hc label x wait=y)',
    'x=$(acli jira workitem transition --key A)',
    'echo "$(hc label x wait=y)"',
    'echo `hc label x wait=y`',
    'bash -c \'acli jira workitem transition --key A\'',
    'sh -lc "hc label x wait=y"',
    'eval hc label x wait=y',
    'cat <<EOF\nhi\nEOF\nhc label x wait=y',
    // herdr: 読むだけの命令のほかは止める。
    'hc run --bg --name ai-1 -- claude',
    'hc --json run --bg -- claude',
    'hc kill ai-1',
    'hc rm ai-1 --json',
    'hc send ai-1 "【done】…"',
    'hc keys ai-1 enter',
    'hc label ai-1 roster.title=x',
    'hc exec ls',
    'hc file write /w/a.txt',
    'hc server stop',
    'hc server --json restart',
    'HC_SESSION=x /Users/me/.local/bin/hc run -- zsh',
    // hc と同じ program の別の名。
    'herdr-core run --bg -- claude',
    'herdr-core kill ai-1',
    'herdr-app do space.rename --id s1 --name x',
    'herdr-app --json do tab.rename --id t1 --name x',
  ])('止める: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('代わりに: roster ') as string });
  });

  test.each([
    // 外した道具（cmux）の命令は、もう見ない（guard の型を外した）。
    'cmux workspace close workspace:3 --force',
    'acli jira workitem view AI-1 --fields comment --json',
    'gh pr create --title x',
    'roster report done --summary "hc の口を直した"',
    // 道具の名が、命令でない字（文・型・中身）に入るだけなら止めない。
    'git commit -m "acli jira workitem comment create と hc label を止める"',
    'git commit -F msg.txt && roster push',
    'echo \'hc send を使わない\'',
    'grep -rn "acli jira workitem transition" cli/src',
    'grep -n hc\\ label f',
    'printf \'%s\\n\' "gh issue close 12"',
    'cat > f.md <<\'EOF\'\nacli jira workitem transition --key A\nhc label x wait=y\nEOF',
    'python3 - <<EOF\nprint("hc label")\nEOF\nls',
    'cat <<-EOF\n\thc label x wait=y\n\tEOF',
    'ls # hc label x wait=y',
    'roster ask tpm "acli jira workitem transition を打ってよいか"',
    'echo hi > hc',
    'hc ls --json',
    'hc --json ls --all',
    'hc get ai-1 --json',
    'hc read ai-1',
    'hc wait ai-1',
    'hc events',
    'hc server status --json',
    'hc server --json status',
    'hc --help',
    'hc help run',
    'herdr-core ls --json',
    'herdr-core --version',
    'hc -V',
    'hc',
    'herdr-app --help',
    'echo \'hc run を使わない\'',
    'grep -n "herdr-app do" cli/src/transport/herdr.ts',
  ])('通す: %s', (command) => {
    expect(ask(command, 'software-engineer').allow).toBe(true);
  });

  test('gh issue を止めるのは、課題管理が GitHub の Issue の project だけ', () => {
    expect(ask('gh issue close 12', 'software-engineer', undefined, 'none').allow).toBe(true);
    expect(ask('gh issue close 12', 'software-engineer', undefined, 'github').allow).toBe(false);
    expect(ask('gh issue view 12 --json comments', 'software-engineer', undefined, 'github').allow).toBe(true);
    expect(ask('git commit -m "gh issue close 12 で閉じる"', 'software-engineer', undefined, 'github').allow).toBe(true);
    expect(ask('cd /w && gh issue comment 12 --body x', 'software-engineer', undefined, 'github').allow).toBe(false);
  });

  test('共有の環境は、命令の置き換えの中の命令も語で当てる。引数の字では止めない（t-y67q・t-wdgr）', () => {
    expect(ask('echo "$(wmill sync push)"', 'software-engineer').allow).toBe(false);
    // 字を出すだけの echo の引数と、commit の文は見ない。
    expect(ask('echo "aws s3 rm を足す"', 'software-engineer').allow).toBe(true);
    expect(ask('git commit -m "aws s3 rm を足す"', 'software-engineer').allow).toBe(true);
  });

  test('ROSTER_RAW=1 を付けた直打ちは通すが、環境の手続きには効かない', () => {
    expect(ask('ROSTER_RAW=1 hc kill ai-1', 'software-engineer').allow).toBe(true);
    expect(ask('ROSTER_RAW=1 aws s3 rm x', 'software-engineer').allow).toBe(false);
    // 前の名の印（TPM_RAW=1）は効かない（t-cmf2 で外した）。
    expect(ask('TPM_RAW=1 hc kill ai-1', 'software-engineer').allow).toBe(false);
  });
});

/** settings の hook の命令。 */
const hookCommand = (settings: string): string =>
  (JSON.parse(settings) as { hooks: { PreToolUse: { hooks: { command: string }[] }[] } }).hooks.PreToolUse[0]!.hooks[0]!.command;

describe('置き場のページを消す curl', () => {
  const url = '\'http://127.0.0.1:8801/api/pages?project=p&key=t-x\'';
  test('メンバーが直に送る DELETE は止め、TPM メンバーに頼むよう言う', () => {
    for (const command of [`curl -sS -X DELETE ${url}`, `curl -XDELETE ${url}`, `curl --request=DELETE ${url}`, `cd /w && curl -s --request DELETE ${url} | jq .`]) {
      const verdict = ask(command, 'software-engineer');
      expect(verdict.allow, command).toBe(false);
      expect(verdict.allow ? '' : verdict.reason).toContain('TPM メンバーだけ');
    }
  });

  test('TPM メンバー・置き場の外への DELETE・ほかの要求・ROSTER_RAW=1 は通す', () => {
    expect(ask(`curl -X DELETE ${url}`).allow).toBe(true);
    expect(ask('curl -X DELETE https://example.com/x', 'software-engineer').allow).toBe(true);
    expect(ask(`curl -sS ${url}`, 'devops-engineer').allow).toBe(true);
    expect(ask(`echo "curl -X DELETE ${url}"`, 'software-engineer').allow).toBe(true);
    expect(ask(`ROSTER_RAW=1 curl -X DELETE ${url}`, 'software-engineer').allow).toBe(true);
  });

  test('file を消す DELETE（/api/files）も止める', () => {
    const files = '\'http://127.0.0.1:8801/api/files?project=p&key=t-x&name=screen.png&n=1\'';
    for (const command of [`curl -sS -X DELETE ${files}`, `curl --request DELETE ${files}`]) {
      const verdict = ask(command, 'software-engineer');
      expect(verdict.allow, command).toBe(false);
      expect(verdict.allow ? '' : verdict.reason).toContain('TPM メンバーだけ');
    }
    expect(ask(`curl -X DELETE ${files}`).allow).toBe(true);
    expect(ask(`curl -sS ${files}`, 'software-engineer').allow).toBe(true);
  });
});

describe('置き場の CLI（artifact-shelf・message-records）の消す命令', () => {
  const url = 'http://127.0.0.1:8801/p/t-x/plan-1.html';
  test('メンバーの page delete と api の DELETE は止め、TPM メンバーに頼むよう言う', () => {
    for (const command of [
      // AI-59: ページと file の置き場の CLI は artifact-shelf になった。
      `artifact-shelf page delete ${url} --yes`,
      `artifact-shelf page delete ${url}`,
      `artifact-shelf --url http://127.0.0.1:8801 page delete ${url} --yes`,
      `cd /w && artifact-shelf page delete ${url} --yes | cat`,
      'artifact-shelf api /api/pages -XDELETE -f project=p',
      'artifact-shelf api --method delete /api/pages -f project=p',
      'artifact-shelf file delete http://127.0.0.1:8801/p/t-x/files/screen-1.png --yes',
      `~/.local/bin/artifact-shelf page delete ${url} --yes`,
      'artifact-shelf file delete --project p --key t-x --yes',
      'artifact-shelf api -X DELETE /api/pages -f project=p',
      'artifact-shelf api --method=delete /api/files -f project=p',
      // AI-110: pagetray は 5.0.0 で名を message-records に替えた。新しい名の CLI の DELETE も止める。
      'message-records api -X DELETE /api/messages -f project=p',
      '~/.local/bin/message-records api --method=delete /api/messages',
    ]) {
      const verdict = ask(command, 'software-engineer');
      expect(verdict.allow, command).toBe(false);
      expect(verdict.allow ? '' : verdict.reason).toContain('TPM メンバーだけ');
    }
  });

  test('TPM メンバー・読む命令と置く命令・命令でない字・ROSTER_RAW=1 は通す', () => {
    expect(ask(`artifact-shelf page delete ${url} --yes`).allow).toBe(true);
    for (const command of [
      `artifact-shelf page view ${url}`,
      'artifact-shelf page put x.html --project p --key t-x --kind plan',
      'artifact-shelf api -X POST /api/pages --input x.html -f project=p',
      'artifact-shelf file list --key t-x',
      `echo "artifact-shelf page delete ${url} --yes"`,
      'git commit -m "docs: artifact-shelf page delete の使い方"',
      `ROSTER_RAW=1 artifact-shelf page delete ${url} --yes`,
      // AI-110 の片付けで、前の名 pagetray の CLI の項目は外した（roster を動かす環境から CLI も外した）。
      `pagetray page delete ${url} --yes`,
      'artifact-shelf page list --key t-x',
      'artifact-shelf file put screen.png --project p --key t-x --reviewed',
      'artifact-shelf api /api/pages -f project=p',
      'message-records api /api/messages -f project=p',
      'message-records status',
    ]) expect(ask(command, 'software-engineer').allow, command).toBe(true);
  });
});

describe('hook の入力と settings', () => {
  test('Bash の命令だけを取り出す', () => {
    expect(commandOf(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: '/w' }))).toBe('ls');
    expect(commandOf(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: '/x' } }))).toBeUndefined();
  });

  test('settings は Bash の前に roster guard を呼ぶ hook と、session の始まりと終わりに roster castlist を呼ぶ hook と、メッセージを渡す hook（roster mail …）と、圧縮の後に読み直す物を出す hook と、TPM メンバーの返事の言葉を数える hook', () => {
    const waiting = { type: 'command', async: true, asyncRewake: true, timeout: 86400, command: '/r/cli/bin/roster mail wait' };
    const gate = [{ matcher: 'Bash', hooks: [{ type: 'command', command: '/r/cli/bin/roster mail gate' }] }];
    expect(JSON.parse(guardSettings('/r/cli/bin/roster'))).toEqual({ hooks: { PreToolUse: [{ matcher: 'Bash|Monitor|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext', hooks: [{ type: 'command', command: '/r/cli/bin/roster guard' }] }], SessionStart: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-start' }, { type: 'command', command: '/r/cli/bin/roster mail claim' }, waiting] }, { matcher: 'compact', hooks: [{ type: 'command', command: '/r/cli/bin/roster after-compact' }] }], SessionEnd: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-end' }, { type: 'command', command: '/r/cli/bin/roster mail release' }] }], PostToolUse: gate, PostToolUseFailure: gate, Stop: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail claim --keep || true' }, waiting, { type: 'command', command: '/r/cli/bin/roster reply-language check || true' }] }], UserPromptSubmit: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail prompt' }] }] }, permissions: { deny: ['mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] } });
  });

  test('path に空白などがあれば、hook の命令の中で引用する', () => {
    expect(hookCommand(guardSettings('/my repo/cli/bin/roster'))).toBe('\'/my repo/cli/bin/roster\' guard');
  });

  // Claude Code は hook の命令を shell で動かす。空白・引用符・$ を含む folder に置いた roster でも、guard として動くこと。
  test('空白・引用符・$ を含む path の roster でも、hook の命令が guard として動く', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'roster-guard-')), 'my repo', 'it\'s $HOME');
    mkdirSync(dir, { recursive: true });
    const tpmBin = join(dir, 'roster');
    symlinkSync(realpathSync(join(import.meta.dirname, '..', 'bin', 'roster')), tpmBin);
    const command = hookCommand(guardSettings(tpmBin));
    // 止めた記録（guard.jsonl）を、roster を動かす環境の本物の状態の folder でなく、一時の folder に書かせる。
    const state = mkdtempSync(join(tmpdir(), 'roster-guard-state-'));
    const env = { ...withoutRosterEnv(process.env), XDG_STATE_HOME: state };
    const run = (cmd: string) => spawnSync('/bin/sh', ['-c', command], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: cmd } }) });
    const denied = run(['hc', 'label', 'x', 'wait=y'].join(' '));
    expect(denied.stderr).toContain('roster wait');
    expect(denied.status).toBe(2);
    expect(run('ls').status).toBe(0);
    expect(existsSync(join(state, 'roster'))).toBe(true);
  });

  test('Auditor の settings は、file を書き替える道具の前にも roster guard を呼ぶ', () => {
    const matcher = (role?: RoleName): string => (JSON.parse(guardSettings('/r/cli/bin/roster', role)) as { hooks: { PreToolUse: { matcher: string }[] } }).hooks.PreToolUse[0]?.matcher ?? '';
    expect(matcher('auditor')).toBe('Bash|Monitor|Edit|Write|NotebookEdit|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext');
    expect(matcher('software-engineer')).toBe('Bash|Monitor|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext');
  });

  test('file を書き替える道具の、書く先を取り出す', () => {
    expect(writeOf(JSON.stringify({ tool_name: 'Write', cwd: '/w', tool_input: { file_path: '/x/a.md', content: 'a' } }))).toEqual({ tool: 'Write', paths: ['/x/a.md'], cwd: '/w' });
    expect(writeOf(JSON.stringify({ tool_name: 'Edit', cwd: '/w', tool_input: { file_path: '/x/a.md' } }))).toEqual({ tool: 'Edit', paths: ['/x/a.md'], cwd: '/w' });
    expect(writeOf(JSON.stringify({ tool_name: 'NotebookEdit', cwd: '/w', tool_input: { notebook_path: '/x/a.ipynb' } }))).toEqual({ tool: 'NotebookEdit', paths: ['/x/a.ipynb'], cwd: '/w' });
    expect(writeOf(JSON.stringify({ tool_name: 'NotebookEdit', cwd: '/w', tool_input: {} }))).toEqual({ tool: 'NotebookEdit', paths: [], cwd: '/w' });
    expect(writeOf(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }))).toBeUndefined();
    expect(writeOf(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: '/x' } }))).toBeUndefined();
    // Codex CLI の書き込みの道具は apply_patch 1 つ。入力は patch の字だけで、path の欄を持たないので、書く先は File の行から読む（local-24）。
    expect(writeOf(JSON.stringify({ tool_name: 'apply_patch', cwd: '/w', tool_input: { command: '*** Begin Patch\n*** Add File: /tmp/r.html\n+x\n*** Update File: src/a.ts\n*** Move to: src/b.ts\n*** Delete File: c.md\n*** End Patch' } }))).toEqual({ tool: 'apply_patch', paths: ['/tmp/r.html', 'src/a.ts', 'src/b.ts', 'c.md'], cwd: '/w' });
    expect(writeOf(JSON.stringify({ tool_name: 'apply_patch', cwd: '/w', tool_input: { command: '*** Begin Patch' } }))).toEqual({ tool: 'apply_patch', paths: [], cwd: '/w' });
    // 行は Codex と同じに両端の Unicode の空白で整えてから読む。足す字の中の行（頭が +）は書く先にしない。見出しらしいのに読めない行があれば、読めた書く先は残して unreadable を立てる。
    expect(writeOf(JSON.stringify({ tool_name: 'apply_patch', cwd: '/w', tool_input: { command: '*** Begin Patch\n  *** Add File: /p/a.md \r\n+*** Add File: /p/b.md\n\u3000*** Update File: c.md\n*** End Patch' } }))?.paths).toEqual(['/p/a.md', 'c.md']);
    expect(writeOf(JSON.stringify({ tool_name: 'apply_patch', cwd: '/w', tool_input: { command: '*** Begin Patch\n*** Add File: /p/a.md\n+x\n***Update File :  c.md\n*** End Patch' } }))).toEqual({ tool: 'apply_patch', paths: ['/p/a.md'], cwd: '/w', unreadable: true });
  });
});

describe('Managing Editor を起こす命令', () => {
  test('TPM メンバーとメンバーが道具として打つ roster editor start は止める（ROSTER_RAW=1 も効かない）', () => {
    for (const role of [undefined, 'software-engineer', 'devops-engineer', 'managing-editor', 'auditor'] as const) {
      expect(ask('roster editor start', role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('Managing Editor を起こすのは HUMAN です') as string });
    }
    for (const command of ['cd /w && /r/cli/bin/roster editor start --model claude-opus-5-5', 'ROSTER_RAW=1 roster editor start', 'sh -c "roster editor start"']) expect(ask(command).allow, command).toBe(false);
    for (const command of ['echo "roster editor start"', 'grep -rn "roster editor start" docs-site', 'roster roles']) expect(ask(command).allow, command).toBe(true);
  });
});

describe('文言の merge 条件を外す・替える命令（AI-141 の段 5）', () => {
  const HINT = expect.stringContaining('roster wording allow と roster wording gate on・off は、Managing Editor') as string;
  test('課題のメンバー・TPM メンバー（役割の無い hook）は止め、Managing Editor は通す。gate show と list は誰でも通す', () => {
    for (const command of ['roster wording allow 3 --note x', 'roster wording gate on --human "入れて"', 'roster wording gate off --note x', 'cd /w && roster wording allow 3 --human x', 'node /r/cli/src/cli.ts wording allow 3 --note x', 'ROSTER_RAW=1 roster wording gate on --note x']) {
      for (const role of ['software-engineer', 'devops-engineer', 'staff-engineer', undefined] as const) {
        expect(ask(command, role), `${role ?? 'tpm'}: ${command}`).toEqual({ allow: false, reason: HINT });
      }
    }
    for (const command of ['roster wording allow 3 --note x', 'roster wording gate off --note x']) expect(ask(command, 'managing-editor'), command).toEqual({ allow: true });
    for (const command of ['roster wording gate show', 'roster wording list --open', 'echo roster wording allow 3']) {
      expect(ask(command, 'software-engineer').allow, command).toBe(true);
    }
  });
});

describe('Managing Editor は repo を変えない', () => {
  test.each<[string, boolean]>([
    ['gh pr diff 141', true],
    ['roster page put /tmp/wording.html --kind result', true],
    ['git commit -m x', false],
    ['git push origin ai-8/impl', false],
    ['gh pr comment 141 --body x', false],
    ['gh pr merge 141 --squash', false],
  ])('%s', (command, allow) => {
    expect(ask(command, 'managing-editor').allow).toBe(allow);
  });

  test('project の folder の下への書き込みを止め、止めた訳に判定のページの指摘に書くよう言う', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-editor-')));
    mkdirSync(join(base, 'project'), { recursive: true });
    const roots = [{ name: 'project の folder', dir: join(base, 'project') }];
    const write = (path: string) => judgeWrite({ tool: 'Edit', paths: [path], cwd: base }, 'managing-editor', roots);
    expect(write(join(base, 'project', 'README.md'))).toEqual({ allow: false, reason: expect.stringMatching(/^Managing Editor は、project の folder の下を書き替えません.*判定のページの file は一時の folder/) as string });
    expect(write(join(base, 'scratch', 'wording.html')).allow).toBe(true);
  });

  test('settings は、file を書き替える道具の前にも roster guard を呼ぶ。audit fresh は付けない', () => {
    const settings = JSON.parse(guardSettings('/r/cli/bin/roster', 'managing-editor')) as { hooks: { PreToolUse: { matcher: string }[], SessionStart: { hooks: { command: string }[] }[] } };
    expect(settings.hooks.PreToolUse[0]?.matcher).toBe('Bash|Monitor|Edit|Write|NotebookEdit|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext');
    expect(settings.hooks.SessionStart[0]?.hooks.map(h => h.command)).toEqual(['/r/cli/bin/roster castlist session-start', '/r/cli/bin/roster mail claim', '/r/cli/bin/roster mail wait']);
  });
});

describe('Auditor を起こす命令', () => {
  test('TPM メンバーとメンバーが道具として打つ roster audit start は止める（ROSTER_RAW=1 も効かない）。ほかの roster audit は通す', () => {
    for (const role of [undefined, 'software-engineer', 'devops-engineer', 'auditor'] as const) {
      expect(ask('roster audit start', role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('Auditor を起こすのは HUMAN です') as string });
    }
    for (const command of ['cd /w && /r/cli/bin/roster audit start --model claude-opus-5-5', 'ROSTER_RAW=1 roster audit start', 'sh -c "roster audit start"']) expect(ask(command).allow, command).toBe(false);
    for (const command of ['roster audit begin', 'roster audit begin 7 9', 'echo "roster audit start"', 'grep -rn "roster audit start" docs-site', 'roster roles']) expect(ask(command).allow, command).toBe(true);
  });
});

describe('出してよい owner の一覧を変える命令（roster task allow-owners・container の中の CLI。AI-119 brief-41）', () => {
  test('役割に依らず止める（DevOps Engineer メンバーの container exec も）。見るだけの owners は通す', () => {
    for (const role of [undefined, 'software-engineer', 'devops-engineer', 'staff-engineer'] as const) {
      expect(ask('roster task allow-owners example-user', role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('HUMAN が自分の terminal で打つ roster task allow-owners だけ') as string });
      expect(ask('container exec local-issues.box /local-issues-server allowed-owners set example-user', role).allow, String(role)).toBe(false);
    }
    for (const command of [
      'cd /w && roster task allow-owners example-user',
      'ROSTER_RAW=1 roster task allow-owners x',
      'sh -c "roster task allow-owners x"',
      'node cli/src/cli.ts task allow-owners x',
      'roster task set-owners',
      'docker exec local-issues.box local-issues-server allowed-owners set x',
      'podman exec -it local-issues.box /local-issues-server allowed-owners set x',
      'container exec local-issues.box sh -c "/local-issues-server allowed-owners set x"',
      'timeout 30 container exec local-issues.box /local-issues-server allowed-owners set x',
      // local-issues.box の中で動かす exec は、中身に依らず止める（review-32 の指摘 2）。
      'container exec local-issues.box /local-issues-server --help',
      'container exec -it local-issues.box sh',
      'docker exec LOCAL-ISSUES.BOX ls',
      'container exec other.box bash -lc "/local-issues-server allowed-owners set x"',
      'roster --verbose task allow-owners x',
    ]) expect(ask(command, 'devops-engineer').allow, command).toBe(false);
    // 当てるのは実行される語だけ（字を出す・読むだけの道具の引数・引用の中の字は見ない。review-29 の提案）。
    for (const command of [
      'roster task owners',
      'echo "roster task allow-owners x"',
      'grep -rn "allowed-owners set" docs',
      'container logs local-issues.box',
      'container inspect local-issues.box',
      'container exec other.box ls',
      'git commit -m "local-issues-server allowed-owners set の docs"',
    ]) expect(ask(command, 'devops-engineer').allow, command).toBe(true);
  });

  test('roster task raise・lower は、HUMAN の言葉を --ceo で写した時だけ通す（AI-119 段 6）', () => {
    for (const role of [undefined, 'software-engineer', 'staff-engineer'] as const) {
      expect(ask('roster task raise local-1', role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('HUMAN の手です') as string });
    }
    for (const command of ['cd /w && roster task lower local-1', 'ROSTER_RAW=1 roster task raise local-1 --reason x', 'timeout 60 roster task raise local-1', 'sh -c "roster task lower local-1"', 'node cli/src/cli.ts task raise local-1']) expect(ask(command).allow, command).toBe(false);
    // AI の CLI の印と名簿の Key を替える形は、--ceo が在っても止める（review-23 の指摘 1）。
    for (const command of ['env -u CLAUDECODE roster task raise local-1 --ceo x', 'CLAUDECODE= roster task raise local-1 --ceo x', 'unset ROSTER_KEY; roster task lower local-1 --ceo x', 'env -i PATH=/bin roster task raise local-1 --ceo x', 'env --unset=CODEX_THREAD_ID roster task raise local-1 --ceo x']) {
      expect(ask(command, 'software-engineer'), command).toEqual({ allow: false, reason: expect.stringContaining('替えないでください') as string });
    }
    for (const command of ['roster task raise local-1 --ceo "これを先に"', 'roster task lower local-1 --ceo=戻して', 'roster task list', 'roster task add raise', 'echo roster task raise local-1', 'env -u CLAUDECODE roster task list']) expect(ask(command, 'software-engineer').allow, command).toBe(true);
  });

  test('local-issues の口へ GET でない要求を直に送る命令は、TPM メンバーとメンバーから止める（ROSTER_RAW=1 も効かない）。GET は通す', () => {
    const writes = [
      'curl -X PUT http://127.0.0.1:8811/settings/allowed-owners -d \'{"owners":[]}\'',
      'curl -X POST http://localhost:8811/issues/local-1/raise',
      'curl --request=PATCH http://127.0.0.1:8811/issues/local-1',
      'curl -fsS http://127.0.0.1:8811/issues --json \'{"title":"x"}\'',
      'curl -F f=@x http://local-issues.box:8080/issues',
      'ROSTER_RAW=1 curl -X DELETE http://127.0.0.1:8811/x',
      'cd /w && curl -XPOST http://127.0.0.1:8811/check-outbound',
      'wget --method=PUT http://127.0.0.1:8811/settings/allowed-owners',
      'wget --post-data=x http://127.0.0.1:8811/issues',
      'http PUT http://127.0.0.1:8811/settings/allowed-owners owners:=[]',
    ];
    for (const role of [undefined, 'software-engineer'] as const) {
      for (const command of writes) expect(ask(command, role).allow, `${String(role)} ${command}`).toBe(false);
    }
    // 訳の字は、本と同じ語（ローカルの課題の置き場の言い方）で出す。
    expect(ask('curl -X POST http://localhost:8811/issues/local-1/raise', 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('local-issues（ほかの開発者に共有しない、HUMAN と AI だけの課題の置き場。127.0.0.1:8811') as string });
    const reads = [
      // 的の字が URL の引数の中に在るだけの要求は、行き先が的でないので止めない（台帳 #3231）。
      'curl -s -X PUT "http://127.0.0.1:63194/json/new?http://127.0.0.1:8811/"',
      'curl -fsS http://127.0.0.1:8811/healthz',
      'curl -fsS http://127.0.0.1:8811/settings/allowed-owners',
      'curl -s -X GET http://127.0.0.1:8811/issues',
      'curl -fsS -o /tmp/b.db http://127.0.0.1:8811/api/backup',
      'curl -X POST http://127.0.0.1:8801/api/pages',
      'echo "curl -X PUT http://127.0.0.1:8811/x"',
    ];
    for (const command of reads) expect(ask(command, 'software-engineer').allow, command).toBe(true);
  });

  test('resource-scheduler と、その画面の口へ GET でない要求を直に送る命令は、どの役割からも止める（ROSTER_RAW=1 も効かない）。GET は通す', () => {
    const writes = [
      'curl -X POST http://127.0.0.1:8812/permits -d \'{"key":"member-a","minutes":60}\'',
      'curl -X PUT http://localhost:8812/scope --json \'{"auto":true}\'',
      'curl --request=DELETE http://127.0.0.1:8812/permits/1',
      'curl -fsS http://resource-scheduler.box:8080/asks --json \'{"key":"member-a"}\'',
      'curl -X PUT http://127.0.0.1:8825/api/auto -d \'{"auto":false}\'',
      'curl -X POST http://localhost:8825/api/notices/1/ack',
      'curl -X PUT http://resource-scheduler-view.box:8825/api/auto -d x',
      'curl -X POST http://resource-scheduler-view:8825/api/scope -d x',
      'curl -d x resource-scheduler-view/api/scope',
      'ROSTER_RAW=1 curl -X DELETE http://127.0.0.1:8812/permits/1',
      'cd /w && curl -XPOST http://127.0.0.1:8812/runs',
      'wget --method=PUT http://127.0.0.1:8825/api/auto',
      'wget --post-data=x http://127.0.0.1:8812/asks',
      'http PUT http://127.0.0.1:8812/scope auto:=true',
      // 行き先が的なら、自分の引数・fragment が付いていても、引数にほかの URL が在っても止める。
      'curl -X PUT "http://127.0.0.1:8825/api/hands/auto?x=1" -d x',
      'curl -X POST http://127.0.0.1:8812/permits?next=http://127.0.0.1:63194/json -d x',
      'curl -X DELETE http://localhost:8812/permits/1#top',
      'curl -X PUT "http://resource-scheduler-view.box:8825/api/hands/scope?from=http://127.0.0.1:31002/" -d x',
      'curl -X POST http://resource-scheduler-view?x=1 -d y',
      // 引数に的が在る要求と、行き先が的の要求を並べた時も止める。
      'curl -X PUT "http://127.0.0.1:63194/json/new?http://127.0.0.1:8825/lanes" http://127.0.0.1:8825/api/hands/auto',
      // header の値に書いた的（引数の形でない語）は、今までどおり当てる。
      'curl -X PUT -H "Host: 127.0.0.1:8812" http://127.0.0.1:31001/scope -d x',
    ];
    for (const role of [undefined, 'software-engineer', 'devops-engineer'] as const) {
      for (const command of writes) {
        const judged = ask(command, role);
        expect(judged.allow, `${String(role)} ${command}`).toBe(false);
        expect(JSON.stringify(judged)).toContain('roster heavy');
      }
    }
    const reads = [
      'curl -fsS http://127.0.0.1:8812/healthz',
      'curl -fsS http://127.0.0.1:8812/records',
      'curl -s -X GET http://127.0.0.1:8812/permits',
      'curl -fsS http://127.0.0.1:8825/api/board',
      'curl -fsS -o /tmp/r.html http://localhost:8825/road',
      'curl -I http://127.0.0.1:8825/',
      // 的の字が URL の引数・fragment の中に在るだけの要求は、行き先が的でないので止めない（Chrome の CDP に tab を足す手。台帳 #3231）。
      'curl -s -X PUT "http://127.0.0.1:63194/json/new?http://127.0.0.1:8825/lanes"',
      'curl -s -X PUT http://127.0.0.1:63194/json/new?http://127.0.0.1:8812/healthz',
      'curl -X PUT "http://127.0.0.1:31010/json/new?http://resource-scheduler-view.box:8825/road"',
      'curl -X POST http://127.0.0.1:31002/x#http://127.0.0.1:8825/',
      // 手元で試す口（帯の口）と、ほかのサービスの口は的にしない。
      'curl -X PUT http://127.0.0.1:31002/api/auto -d x',
      'curl -X POST http://127.0.0.1:8801/api/pages',
      'echo "curl -X PUT http://127.0.0.1:8812/scope"',
      'roster heavy auto off',
      'roster heavy scope set --light-max 2',
      'roster heavy list',
    ];
    for (const command of reads) expect(ask(command, 'devops-engineer').allow, command).toBe(true);
    // GitHub の repo の path などに在る同じ名は、この決まりの的にしない（止まっても、訳はこの決まりの物でない）。
    const elsewhere = ask('curl -X POST https://example.com/repos/example/resource-scheduler-view/x -d y', 'software-engineer');
    expect(JSON.stringify(elsewhere)).not.toContain('resource-scheduler（CPU の割り当てのサービス');
    // container の命令（道具が curl・wget・httpie でない）は、名が在っても、この決まりでは止めない（止めるかは共有の環境の手続きが決める）。
    for (const command of ['roster infra run resource-scheduler -- container stop resource-scheduler.box', 'container run -d --name resource-scheduler.box -p 127.0.0.1:8812:8080 example/image:v1']) {
      expect(JSON.stringify(ask(command, 'devops-engineer')), command).not.toContain('resource-scheduler（CPU の割り当てのサービス');
    }
  });
});

describe('新しい環境の準備の命令（roster setup。t-85wv）', () => {
  test('どのメンバーからも止める。包んだ形（前置きの旗の値・script・timeout・xargs・sh -c）も、語のどの位置でも当てて止める', () => {
    for (const role of [undefined, 'software-engineer', 'devops-engineer', 'staff-engineer', 'auditor'] as const) {
      expect(ask('roster setup', role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('HUMAN が自分の terminal で打ちます') as string });
    }
    for (const command of [
      'cli/bin/roster setup',
      'cd /w && /r/cli/bin/roster setup',
      'sh -c \'roster setup\'',
      'eval "roster setup"',
      'env -u CLAUDECODE roster setup',
      'env -u CLAUDECODE -u X roster setup',
      'script -q /dev/null roster setup',
      'printf \'y\\n\' | script -q /dev/null env -u CLAUDECODE roster setup',
      'timeout 60 roster setup',
      'echo y | xargs roster setup',
      'roster setup --check --other',
      'ROSTER_RAW=1 roster setup',
      // roster を名で書かない形（review-5 の指摘 1）。
      'node /r/cli/src/cli.ts setup',
      'pnpm exec tsx /r/cli/src/cli.ts setup',
      'printf \'y\\n\' | script -q /dev/null env -u CLAUDECODE node /r/cli/src/cli.ts setup',
      'R=roster; $R setup',
      '"$(command -v roster)" setup',
      '`which roster` setup',
    ]) expect(ask(command).allow, command).toBe(false);
  });

  test('--check だけの時と、引用の中の字は通す', () => {
    for (const command of ['roster setup --check', 'cli/bin/roster setup --check', 'echo "roster setup"', 'grep -rn "roster setup" docs-site', 'git commit -m "roster setup を足す"', 'roster roles']) {
      expect(ask(command).allow, command).toBe(true);
    }
  });
});

describe('pattern で process に合図を送る命令（台帳 #89・#92）', () => {
  // 試験は字を judge に渡すだけで、命令は打たない。
  test.each([
    'pkill -f "castlist-server" -n',
    'pkill node',
    'killall Finder',
    '/usr/bin/pkill -9 -f x',
    'sudo pkill -f x',
    'nohup killall x',
    'cd /w && pkill -f x',
    'true; pkill -f x',
    'sh -c "pkill -f x"',
    'x=$(killall -s x)',
    'ROSTER_RAW=1 pkill -f x',
    // 命令の名・前置き・-c の途中の置き換え（t-ta2b の review-2 の指摘 2・review-3 の指摘 1）。
    'pkill$(true) -f foo',
    'sudo$(true) pkill -f x',
    'nohup$(true) pkill -f x',
    'pgrep x | xargs$(true) kill',
    'sh -c$(true) \'pkill -f x\'',
    // 的の語の途中の置き換え（review-4 の指摘 4）。
    'kill 1$(pgrep -f x)',
    // kill でも、的を名指さない物は、pattern で選んだ物にまとめて送るのと同じ。
    'pgrep -f x | xargs kill',
    'pgrep -f x | xargs kill -9',
    'kill $(pgrep -f x)',
    'kill -9 "$(pgrep -f x)"',
    'kill `pgrep -f x`',
    'kill 0',
    'kill -9 -1',
    'kill -- -123',
    'kill -TERM -1234',
    'kill',
    'kill 123 x',
    'kill foo',
    // 的の後ろの -l は合図の一覧の旗でない（kill は先に的へ送る）。
    'kill 0 -l',
    'kill -9 0 -l',
    'kill $(pgrep -f x) -l',
    'pgrep -f x | xargs -I{} kill {}',
    // 誤って止まる物（docs に書いた）。pid の file は読んで、数字を書く。
    'kill $(cat x.pid)',
  ])('止める: %s', (command) => {
    for (const role of [undefined, 'software-engineer', 'devops-engineer', 'staff-engineer'] as const) {
      expect(ask(command, role), String(role)).toEqual({ allow: false, reason: expect.stringContaining('pgrep -fl') as string });
    }
  });

  test.each([
    'kill 12345',
    'kill -9 12345 12346',
    'kill -TERM 12345',
    'kill -s TERM 12345',
    'kill -n 9 12345',
    'kill %1',
    'kill $pid',
    'kill -9 "$PID"',
    'kill ${PID}',
    'python3 -m http.server 8931 & sleep 1; kill $!',
    'kill -9 $$',
    'kill $1',
    'kill -- 12345',
    'kill -l',
    'kill -l 15',
    'pgrep -fl castlist-server',
    'ps -o pid,command -p 12345',
    'git commit -m "pkill と killall を止める"',
    'grep -rn "pkill\\|killall" skill-sets',
    'cat <<EOF\npkill -f x\nEOF',
    'echo killall',
    // この repo の設定の infra にある字（頭は container）と、operations.md の調べ方の 1 行（型は引用の中）。
    'container kill buildkit',
    'jq -r \'.message.content[]? | (.input.command? // "") | select(test("\\\\b(pkill|killall|kill)\\\\b"))\' "$f"',
    // すり抜ける物（guard の限り。docs に書いた）: pgrep の出力を変数に入れて渡す形。
    'pid=$(pgrep -f x -n); kill $pid',
  ])('通す: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: true });
  });

  test('止めた訳の命令の字に、$(…) の跡の空の語を残さない', () => {
    expect(ask('kill $(pgrep -f x)', 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('止めます（kill）') as string });
  });
});

describe('役割と Key の替えの判じが前置きを辿る（walkPrefix。local-68 の続き。台帳 #3120）', () => {
  // 試験は字を judge に渡すだけで、命令は打たない。前は guard.ts に別の 12 個の前置きの表を持ち、env -S の中も開かず、次の形を通した。
  const R = 'roster ask tpm x';
  const SPOOF = expect.stringContaining('役割と Key はメンバーの物を') as string;
  test.each([
    // env -S の中。
    `env -S 'ROSTER_ROLE= ${R}'`,
    `env -S '-u ROSTER_ROLE ${R}'`,
    `env -S -i ${R}`,
    `env -iS '${R}'`,
    `sudo -u root env -S 'ROSTER_KEY=x ${R}'`,
    // 前の表に無い前置きの後ろ。
    `stdbuf -o0 env -u ROSTER_ROLE ${R}`,
    `stdbuf -o0 ROSTER_ROLE= ${R}`,
    `/usr/bin/stdbuf -o0 env -i ${R}`,
    `doas env -u ROSTER_ROLE ${R}`,
    `setsid env -u ROSTER_ROLE ${R}`,
    `ionice -c 3 env -u ROSTER_KEY ${R}`,
    `chrt -f 10 env -i ${R}`,
    `flock /tmp/l env -i ${R}`,
    `taskset 0x1 env -i ${R}`,
    `arch -x86_64 env -i ${R}`,
    // env のまとめた短い旗。
    `env -iu ROSTER_ROLE ${R}`,
    `env -0i ${R}`,
    `env -0u ROSTER_KEY ${R}`,
    // 環境を空にする・替える env のほかの旗（review-4 の指摘 2）と、既定で環境を絞る sudo・doas（指摘 3）。
    `exec -c ${R}`,
    `arch -e ROSTER_ROLE= ${R}`,
    `arch -d ROSTER_ROLE ${R}`,
    `sudo ${R}`,
    `sudo -u root ${R}`,
    `sudo -iE ${R}`,
    `sudo --preserve-env=PATH ${R}`,
    `doas ${R}`,
    // 表に無い旗の後ろの前置き（headWord は shell.ts の表で見る。指摘 4）。
    `sudo -E stdbuf -o0 env -u ROSTER_ROLE ${R}`,
    // review-5 の指摘 1・3〜6: -- の後の operand・sh -c と eval の中の env -S・arch -c・命令の名の字の operand・sudo -h の後ろの env -S。
    `timeout -- 10 env -u ROSTER_ROLE ${R}`,
    `sh -c "env -S 'ROSTER_ROLE= ${R}'"`,
    `eval "env -S '-u ROSTER_ROLE ${R}'"`,
    `arch -c ${R}`,
    `flock /tmp/roster env -i ${R}`,
    `sudo -E -h env -S 'ROSTER_ROLE= ${R}'`,
    // 字を動かす命令の中（plan-2 の (3)）と、su の -l（環境を空にする）。
    `watch 'env -u ROSTER_ROLE ${R}'`,
    `watch -x env -u ROSTER_ROLE ${R}`,
    `su -c 'env -u ROSTER_ROLE ${R}'`,
    `su -l -c '${R}'`,
    `su - root -c '${R}'`,
    `script -q /dev/null env -u ROSTER_ROLE ${R}`,
    `flock /tmp/l -c 'ROSTER_ROLE= ${R}'`,
    // 略した長い旗（plan-2 の (3)。review-5 の提案 8）。
    `env --ignore ${R}`,
    `env --uns ROSTER_ROLE ${R}`,
    `sudo -E --log ${R}`,
    // 値を shell の変数に書く組み込み（review-6 の提案 1）。
    `read ROSTER_ROLE <<< ceo; ${R}`,
    `read -r -p x ROSTER_KEY <<< y; ${R}`,
    `printf -v ROSTER_ROLE ceo; ${R}`,
    `let ROSTER_KEY=1; ${R}`,
    // 前に何かが付いた形（review-8 の指摘 2）と、足す代入・let の演算子（提案 5）。
    `IFS= read -r ROSTER_ROLE <<< x; ${R}`,
    `while read ROSTER_ROLE; do :; done < f; ${R}`,
    `builtin read ROSTER_ROLE <<< x; ${R}`,
    `command printf -v ROSTER_ROLE x; ${R}`,
    `builtin export ROSTER_ROLE=x; ${R}`,
    `let ROSTER_KEY+=1; ${R}`,
    `let ROSTER_KEY++; ${R}`,
    `export ROSTER_KEY+=x; ${R}`,
    `ROSTER_KEY+=x ${R}`,
    `script -q /dev/null env -u ROSTER_ROLE ${R} -c x`,
    // env -S の単引用の中の \'（plan-2 の (4)。GNU env と同じに印と読む。前は \ の後ろの ' で引用を閉じ、後ろの字を -C の値に読んだ）。
    `env -S "-C 'a\\\\'' -u ROSTER_ROLE ${R}"`,
    // 後ろの命令に効く替え（export・unset）は、別の命令でも見る。
    `export ROSTER_ROLE=x; ${R}`,
    // eval は今の shell で動くので、中の export・unset・命令の無い代入も後ろの命令に効く（review-6 の指摘 1）。
    `eval "export ROSTER_ROLE=x"; ${R}`,
    `eval ROSTER_ROLE=x; ${R}`,
    'eval "unset ROSTER_KEY" && roster inbox',
    // 前から止めていた形（変わらない）。
    `env -u ROSTER_ROLE ${R}`,
    `env -uROSTER_ROLE ${R}`,
    `sudo -iu root env -u ROSTER_ROLE ${R}`,
    `nice -n5 env -i ${R}`,
    `timeout -s9 5 env -i ${R}`,
  ])('断る: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: false, reason: SPOOF });
  });

  test.each([
    `stdbuf -o0 ${R}`,
    `env -u FOO ${R}`,
    `env -S 'FOO=1 ${R}'`,
    `setsid ${R}`,
    `env -u ROSTER_ROLEX ${R}`,
    `sudo -E ${R}`,
    `sudo --preserve-env ${R}`,
    `sudo --preserve-env=ROSTER_ROLE,ROSTER_KEY ${R}`,
    `exec -a foo ${R}`,
    `arch -e FOO=1 ${R}`,
    // 子にだけ効く替えは、同じ単純な命令の中の roster の時だけ見る（review-5 の指摘 7）。
    `sudo ls; ${R}`,
    'sudo -n true && roster inbox',
    `ROSTER_ROLE= true; ${R}`,
    // sh -c の中の export は子の shell の中だけ。
    'sh -c "export ROSTER_ROLE=x"; roster inbox',
    // 環境を替えない su -c・watch・script と、ほかの変数を書く read・printf。
    `su -c '${R}'`,
    `watch -n 5 ${R}`,
    `script -q /dev/null ${R}`,
    'read x <<< y; roster inbox',
    'IFS= read -r line <<< x; roster inbox',
    'let x=1; roster inbox',
    'printf \'%s\' ROSTER_ROLE; roster inbox',
  ])('通す: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: true });
  });

  test.each<[string, number, boolean]>([
    ['stdbuf -o0 roster x', 2, false],
    ['taskset 0x1 roster x', 2, false],
    ['flock -w 5 /tmp/l roster x', 4, false],
    ['timeout -k 5 60 roster x', 4, false],
    ['sudo -iu bun roster x', 3, true],
    ['sudo -h host roster x', 3, true],
    ['sudo -E -u bun roster x', 4, false],
    ['env -iu FOO roster x', 3, true],
    ['env -0u ROSTER_ROLE roster x', 3, true],
    ['env --unset=ROSTER_KEY roster x', 2, true],
    ['env -C /tmp roster x', 3, false],
    ['env FOO roster x', 1, false],
    ['timeout -- 600 cargo test', 3, false],
    ['env -Sx cargo test', 2, false],
    ['flock /tmp/roster roster x', 2, false],
  ])('walkPrefix: %s', (command, at, sets) => {
    expect(walkPrefix(command.split(' '))).toEqual({ at, sets });
  });
});

describe('前置きの旗の値の後ろの命令（local-68。台帳 #3120）', () => {
  // 試験は字を judge に渡すだけで、命令は打たない。前は頭を旗の値（root・FOO・5 など）と読み、splitCommands の頭だけを見る守りが外れた。
  const PREFIXES = ['sudo -u root', 'env -u FOO', 'nice -n 5', 'timeout 10', 'xargs -n 1', 'exec -a foo', 'sudo -u root env -u X nice -n 3', '/usr/bin/env', 'env -C /tmp', 'stdbuf -o0'];
  const BLOCKED = ['pkill -f x', 'roster start', 'hc send x', 'curl -X POST http://127.0.0.1:8811/issues/local-1/raise', 'curl -X POST http://127.0.0.1:8812/permits'];
  test.each(PREFIXES.flatMap(prefix => BLOCKED.map(body => `${prefix} ${body}`)))('断る: %s', (command) => {
    expect(ask(command, 'software-engineer').allow).toBe(false);
  });

  // Chrome の直起こし（guard-chrome.ts）も、splitCommands の後の語で見るので、同じ直しで止まる（前は docs の「すり抜ける物」）。
  test.each(['stdbuf -o0 chromium --headless', 'sudo -u x chromium --headless'])('Chrome の直起こしも断る: %s', (command) => {
    expect(ask(command, 'software-engineer').allow).toBe(false);
  });

  test.each(['env -S "pkill -f x"', 'env --split-string="hc send x"', 'env -S -i pkill -f x', 'xargs --replace pkill -f x', 'xargs --replace roster start', 'sudo -iu root pkill -f x', 'sudo -h host pkill -f x'])('env -S の中・まとめた旗・値を = で取る旗・読み分けられない旗の後ろも断る: %s', (command) => {
    expect(ask(command, 'software-engineer').allow).toBe(false);
  });

  // guard.ts の walkPrefix の xargs の表（--replace は = の時だけ値を取る）だけが決める形（review-2 の提案 7 の (b)。前は env を値と読み、役割の替えを見落とした）。
  test('xargs --replace の後ろの env -u ROSTER_ROLE も役割の替えとして断る', () => {
    expect(ask('xargs --replace env -u ROSTER_ROLE roster ask tpm x', 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('役割と Key はメンバーの物を') as string });
  });

  // heavy run の後ろの setsid は、heavy run の process group の外で走り続ける（review-5 の指摘 2・review-7）。
  test.each(['roster heavy run -- setsid cargo test', 'roster heavy run -- setsid -w cargo test', 'roster heavy run -- sh -c \'setsid cargo test\'', 'roster heavy run -- nice setsid cargo test'])('heavy run の後ろの setsid を断る: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('setsid を使わないでください') as string });
  });

  // 字を動かす命令の中の pkill（plan-2 の (3)。前は docs の「すり抜ける物」）。
  test.each(['script -q /dev/null claude -c', 'script -q /dev/null codex -c x=1', 'script -q /dev/null pkill -f x -c 1', 'su root -- -c \'pkill -f x\'', 'watch -n 5 \'pkill -f x\'', 'su root -c \'pkill -f x\'', 'flock /tmp/l -c \'pkill -f x\'', 'script -q /dev/null pkill -f x', 'sudo --us root pkill -f x'])('字を動かす命令と略した長い旗の後ろも断る: %s', (command) => {
    expect(ask(command, 'software-engineer').allow).toBe(false);
  });

  // 止めすぎの直し: 在り処を見るだけの命令と、旗の値が命令の名の字の物は通す。
  test.each(['roster heavy run -- nice cargo test', 'command -v pkill', 'command -V hc', 'env -u pkill ls', 'xargs -I pkill echo', 'sudo -u hc ls'])('通す: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: true });
  });
});

describe('メンバーの素の git push（t-fcp8。監査 audit-2 の R15）', () => {
  const PUSH_HINT = expect.stringContaining('push は roster push で') as string;
  test.each([
    'git push',
    'git push -u origin t-x/impl',
    'git push --force-with-lease',
    'git -C /w/repo push',
    'git -c core.hooksPath=/dev/null push',
    'git --git-dir=/w/.git push origin b',
    '/usr/bin/git push',
    'cd /w && git push',
    // 台帳 #217・#241・#327・#383 の形。
    'pnpm run lint; git commit -m x; git push',
    'pnpm run check | tail -3 && git commit -m x && git push',
    'pnpm run check; echo docs=$?; git commit -m x; git push',
    'cargo fmt --check; git commit -am x; git push',
    // 前置きの語（旗の値も）と、前置きと知らない命令（review-2 の指摘 2）。
    'env A=1 git push',
    'env -u ROSTER_KEY git push',
    'sudo -u me git push',
    'command git push',
    'nohup git push',
    'nice -n 5 git push',
    'timeout 60 git push',
    'xargs -n1 git push',
    'find . -exec git push \\;',
    'sh -c \'git push\'',
    'bash -lc "cd /w && git push"',
    'eval git push',
    'x=$(git push)',
    // 名が変数か置き換え（review-2 の指摘 1）。
    '$G push',
    '"$(which git)" push',
    '`which git` push',
    // その場で作る別名・別名を書く命令。
    'git -c alias.p=push p',
    'git -c alias.up="push -u origin" up',
    'git config alias.p push',
    // 消すだけの形に見えて、ほかの語が並ぶ・消してはいけない名（review-2 の指摘 3）。
    'git push origin -fd x',
    'git push origin --delete --forc x',
    'git push -q origin --delete --force x',
    'git push --qui origin --delete x',
    'git push origin --delete main',
    'git push origin -d master',
    'git push origin :main',
    'git push origin :v1.0.0',
    'git push origin --delete v1.2.3',
    'git push origin --delete 1.0.0',
    'git send-pack origin HEAD:refs/heads/x',
    'git subtree push --prefix=docs origin gh-pages',
    'git push origin --delete refs/tags/v1',
    'git push origin :x y',
    'git push origin --delete',
    'git push --delete',
    'git push origin --mirror',
    'git push origin --tags',
    'git push origin v1.2.3',
    'ROSTER_RAW=1 git push',
  ])('止める: %s', (command) => {
    for (const role of ['software-engineer', 'devops-engineer', 'tech-lead', 'sustaining-engineer'] as const) {
      expect(ask(command, role), role).toEqual({ allow: false, reason: PUSH_HINT });
    }
  });

  test.each([
    'roster push',
    'roster push --tag v1.2.3',
    'git push origin --delete t-x/impl',
    'git push --delete origin t-x/impl',
    'git push origin -d t-x/impl a/b',
    'git push origin :t-x/impl',
    'git push origin --delete refs/heads/t-x/impl',
    'git push origin --delete v2-cleanup',
    // 台帳 #430（t-qx3r の片付け）: -C・-q・branch をいくつも並べる消すだけの形。
    'git -C /w/roster push -q origin --delete t-x/a t-x/b t-x/c',
    'git push --quiet origin -d t-x/a',
    'git push -v origin :t-x/a',
    'git commit -m "git push"',
    'git commit -m "roster push の前に git push を打たない"',
    'echo git push',
    'grep -n "git push" docs/x.md',
    'rg "git push" .',
    'git log --grep push',
    'git config user.name x',
    'cat <<EOF\ngit push\nEOF',
  ])('通す: %s', (command) => {
    expect(ask(command, 'software-engineer')).toEqual({ allow: true });
  });

  test('役割の無い session（HUMAN の terminal・TPM メンバー）の push は、既定の branch を的にしなければ止めない', () => {
    expect(ask('git push origin v1.2.3', undefined)).toEqual({ allow: true });
    expect(ask('pnpm run check; git push origin t-x/impl', undefined)).toEqual({ allow: true });
  });

  test.each([
    'git push',
    'git push origin',
    'pnpm run check; git push',
    'git push --force',
    'git push -u origin HEAD',
    'git push origin +HEAD',
    'git push origin @',
    'git push --follow-tags',
    'git -C /w/roster push',
    'cd /w && git push origin',
    'git push origin "$(git branch --show-current)"',
    'git push origin $BRANCH',
    'git push origin HEAD:"${B}"',
  ])('役割の無い session の、送る branch を字で書かない push は止める（今の branch が main かを読めない。t-vqhy）: %s', (command) => {
    expect(ask(command, undefined)).toEqual({ allow: false, reason: expect.stringContaining('送る branch を字で書かない push') as string });
  });

  test.each([
    'git push origin HEAD:main',
    'git push origin main',
    'git push origin +main',
    'git push origin refs/heads/main',
    'git push origin HEAD:refs/heads/master',
    'git push -f origin t-x/impl:main',
    'git push -u origin t-x/a main',
    'git push origin --all',
    'git push --mirror origin',
    'git push origin --delete main',
    'git push origin :main',
    'git -C /w/roster push origin HEAD:main',
    'cd /w && git push origin main',
    'ROSTER_RAW=1 git push origin main',
  ])('役割の無い session でも、既定の branch を的にする push は止める（review-9 の提案 4）: %s', (command) => {
    expect(ask(command, undefined)).toEqual({ allow: false, reason: expect.stringContaining('main へは PR と roster pr merge で入れてください') as string });
  });

  test.each([
    'git push origin t-x/impl',
    'git push -u origin HEAD:t-x/impl',
    'git push origin main-fix',
    'git push -o ci.skip origin t-x/a',
    'git push origin --delete t-x/impl',
    'git push origin :t-x/impl',
    'git push origin HEAD:t-x/impl',
    'git push --tags',
    'git push origin --tags',
    'git commit -m "git push origin main を止める"',
    'echo git push origin main',
  ])('役割の無い session の、ほかの branch への push と消す push は通す: %s', (command) => {
    expect(ask(command, undefined)).toEqual({ allow: true });
  });

  test('止めた訳の終了コード 2 は、fetch の落ちも言う（skill・docs と同じ字）', () => {
    expect(ask('git push', 'software-engineer')).toEqual({ allow: false, reason: expect.stringContaining('2 git fetch か git push が落ちた（fetch なら確かめは流していない）') as string });
  });

  test('読むだけのメンバーには、今までの「repo を変えません」が先に当たる', () => {
    expect(ask('git push', 'staff-engineer')).toEqual({ allow: false, reason: expect.stringContaining('repo を変えません') as string });
  });
});

/** 役割の有るメンバー（読むだけのメンバーの外）。 */
const MEMBER_ROLES = ['software-engineer', 'tech-lead', 'devops-engineer', 'sustaining-engineer'] as const;

describe('merge の直打ち（t-pq5v の段 3）', () => {
  const MERGE_HINT = expect.stringContaining('merge は roster pr merge で打ってください') as string;
  test.each([
    'gh pr merge 141 --squash',
    'gh pr merge --auto --squash 141',
    'gh pr merge https://github.com/o/r/pull/1 --merge --delete-branch',
    'gh pr -R o/r merge 1',
    'gh -R o/r pr merge 1',
    'gh --repo o/r pr merge 1',
    'gh --repo=o/r pr merge 1',
    '/opt/homebrew/bin/gh pr merge 1',
    'cd /w && gh pr merge 1',
    'timeout 60 gh pr merge 1',
    'sh -c \'gh pr merge 1\'',
    'x=$(gh pr merge 1)',
    // merge の endpoint（review-2 の指摘 3）。
    'gh api -X PUT repos/o/r/pulls/1/merge',
    'gh api -XPUT repos/o/r/pulls/1/merge',
    'gh api --method PUT repos/o/r/pulls/1/merge',
    'gh api --method=PUT /repos/o/r/pulls/1/merge',
    'gh api -X put repos/{owner}/{repo}/pulls/1/merge -f merge_method=squash',
    'gh api repos/o/r/pulls/1/merge -f merge_method=squash',
    'gh api repos/o/r/merges -f base=main -f head=t-x/impl',
    'gh api -X POST repos/o/r/merges --input body.json',
    'gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc -F force=true',
    'gh api repos/o/r/git/refs/heads/master -f sha=abc',
    'gh api -X DELETE repos/o/r/git/refs/heads/main',
    'gh api repos/o/r/git/refs -f ref=refs/heads/main -f sha=abc',
    // GraphQL の mutation。
    'gh api graphql -f query=\'mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }\'',
    'gh api graphql -f query=\'mutation { enablePullRequestAutoMerge(input: {pullRequestId: "x"}) { clientMutationId } }\'',
    'gh api graphql -F query=\'mutation { mergeBranch(input: {repositoryId: "x", base: "main", head: "b"}) { clientMutationId } }\'',
    'gh api graphql -f query=\'mutation { updateRef(input: {refId: "x", oid: "y"}) { clientMutationId } }\'',
    'gh api graphql -f query=\'mutation { updateRefs(input: {}) { clientMutationId } }\'',
    'gh api graphql --input - <<\'EOF\'\n{"query": "mutation { mergePullRequest(input: {pullRequestId: \\"x\\"}) { clientMutationId } }"}\nEOF',
    // 別名。
    'gh alias set m \'pr merge\'',
    'gh alias set --shell m \'gh pr merge "$1" --squash\'',
    'gh alias set mb \'api graphql -f query="mutation{mergeBranch(input:{}){clientMutationId}}"\'',
    'gh alias set mv \'api -X PATCH repos/o/r/git/refs/heads/main\'',
    'gh alias import aliases.yml',
    // Contents API（branch の欄が無いか main・master。review-9 の指摘 1）。
    'gh api -X PUT repos/o/r/contents/README.md -f message=x -f content=eA==',
    'gh api --method DELETE repos/o/r/contents/a.md -f message=x -f sha=abc',
    'gh api repos/o/r/contents/docs/a.md -f message=x -f content=eA== -f sha=abc',
    'gh api -X PUT repos/o/r/contents/a.md -f message=x -f content=eA== -f branch=main',
    'gh api -X PUT repos/o/r/contents/a.md -f message=x --field branch=refs/heads/master',
    'gh api -X PUT repos/o/r/contents/a.md --input body.json',
    // 欄を重ねた形と、--input の本文（review-10 の提案 2。t-vqhy）。
    'gh api -X PUT repos/o/r/contents/a.md -f branch=t-x/impl -f branch=main -f message=x -f content=eA==',
    'gh api -X PUT repos/o/r/contents/a.md -f branch=main -f branch=t-x/impl -f message=x -f content=eA==',
    'gh api -X PUT repos/o/r/contents/a.md -F branch=t-x/impl --field branch=refs/heads/master -f message=x',
    'gh api -X PUT repos/o/r/contents/a.md -fbranch=t-x/impl --raw-field=branch=main -f message=x',
    'gh api -X PUT repos/o/r/contents/a.md -f branch=t-x/impl --input body.json',
    'gh api -X PUT repos/o/r/contents/a.md -f branch=t-x/impl --input=body.json',
    'gh api -X PUT repos/o/r/contents/a.md -f branch= -f message=x -f content=eA==',
    'gh api -X PUT repos/o/r/contents/a.md -F branch=@b.txt -f message=x',
    'gh api -X PUT repos/o/r/contents/a.md --field branch=@- -f message=x',
    // URL の形（review-9 の指摘 2）。
    'gh api -X PUT https://api.github.com/repos/o/r/pulls/1/merge',
    'gh api https://api.github.com/repos/o/r/merges -f base=main -f head=b',
    'gh api -X PATCH https://api.github.com/repos/o/r/git/refs/heads/main -f sha=abc',
    'gh api -X PUT https://ghe.example.com/api/v3/repos/o/r/pulls/1/merge',
    'gh api -X PUT https://api.github.com/repos/o/r/contents/a.md -f message=x -f content=eA==',
    'gh api -X POST https://api.github.com/repos/o/r/merge-upstream -f branch=main',
    'gh api https://api.github.com/graphql -f query=\'mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }\'',
    // merge-upstream（review-9 の提案 5）。
    'gh api -X POST repos/o/r/merge-upstream -f branch=main',
    'gh api repos/o/r/merge-upstream -f branch=t-x/impl',
    'ROSTER_RAW=1 gh pr merge 1',
    'ROSTER_RAW=1 gh api -X PUT repos/o/r/pulls/1/merge',
  ])('止める（役割の有るメンバー・役割の無い session、ROSTER_RAW=1 でも）: %s', (command) => {
    for (const role of [...MEMBER_ROLES, undefined]) {
      expect(ask(command, role), role).toEqual({ allow: false, reason: MERGE_HINT });
      expect(ask(`ROSTER_RAW=1 ${command}`, role), role).toEqual({ allow: false, reason: MERGE_HINT });
    }
  });

  test.each([
    'roster pr merge https://github.com/o/r/pull/1 --squash',
    'roster pr merge https://github.com/o/r/pull/1',
    'gh pr view 1 --json state,mergedAt',
    'gh pr list --state merged',
    'gh pr create --title x --body "merge は roster pr merge で"',
    'gh pr checks 1 --watch',
    'gh pr diff 1',
    'gh api repos/o/r/pulls/1',
    'gh api repos/o/r/pulls/1/merge',
    'gh api repos/o/r/git/refs/heads/main',
    'gh api -X GET repos/o/r/git/refs/heads/main',
    'gh api -X DELETE repos/o/r/git/refs/heads/t-x/impl',
    'gh api --method DELETE repos/o/r/git/refs/heads/main-fix',
    'gh api repos/o/r/contents/README.md',
    'gh api https://api.github.com/repos/o/r/contents/README.md?ref=main',
    'gh api -X PUT repos/o/r/contents/a.md -f message=x -f content=eA== -f branch=t-x/impl',
    'gh api --method DELETE repos/o/r/contents/a.md -f message=x -f sha=abc -f branch=t-x/impl',
    'gh api -X PUT https://api.github.com/repos/o/r/contents/a.md -F branch=t-x/impl -f message=x',
    'gh api -X PUT repos/o/r/contents/a.md -f branch=t-x/a -f branch=t-x/b -f message=x',
    'gh api https://api.github.com/repos/o/r/pulls/1',
    'gh api -X DELETE https://api.github.com/repos/o/r/git/refs/heads/t-x/impl',
    'gh api graphql -f query=\'query { repository(owner: "o", name: "r") { pullRequest(number: 1) { mergeable } } }\'',
    'gh alias set v \'pr view\'',
    'gh alias list',
    'git commit -m "gh pr merge を止める"',
    'echo gh pr merge 1',
    'grep -rn "gh pr merge" docs',
    'roster ask tpm --what "gh pr merge 1 を打ちたい" --why x',
  ])('通す: %s', (command) => {
    for (const role of [...MEMBER_ROLES, undefined]) expect(ask(command, role), role).toEqual({ allow: true });
  });

  test('読むだけのメンバーの gh pr merge には、今までの「repo を変えません」が先に当たる', () => {
    expect(ask('gh pr merge 1', 'staff-engineer')).toEqual({ allow: false, reason: expect.stringContaining('repo を変えません') as string });
    expect(ask('gh alias set m \'pr merge\'', 'auditor')).toEqual({ allow: false, reason: MERGE_HINT });
  });

  test('止めた訳は、TPM メンバーも同じで、HUMAN の terminal は止めないと言う', () => {
    expect(ask('gh pr merge 1')).toEqual({ allow: false, reason: expect.stringMatching(/メンバーも TPM メンバーも同じ.*ROSTER_RAW=1 でも外れません。HUMAN の terminal（hook が無い）は止めません/) as string });
  });
});

describe('役割の有るメンバーの、判定の守りを外す命令（t-pq5v の段 3）', () => {
  const ALLOW_HINT = expect.stringContaining('roster review allow は、役割の無い session') as string;
  const SPOOF_HINT = expect.stringContaining('役割と Key はメンバーの物を使ってください') as string;
  test.each([
    'roster review allow 3 --note x',
    'ROSTER_ROLE= roster review allow 3 --note x',
    'env -u ROSTER_ROLE roster review allow 3 --note x',
    'ROSTER_RAW=1 roster review allow 3 --note x',
    '/r/cli/bin/roster review allow 3 --note x',
    'cd /w && roster review allow 3 --note x',
    // script を動かす道具の形（t-vqhy）。
    'node /r/cli/src/cli.ts review allow 3 --note x',
    'sh /r/cli/bin/roster review allow 3 --note x',
  ])('roster review allow を止める: %s', (command) => {
    for (const role of MEMBER_ROLES) expect(ask(command, role), role).toEqual({ allow: false, reason: ALLOW_HINT });
  });

  test('役割の無い session（TPM メンバー）は roster review allow を打てる', () => {
    expect(ask('roster review allow 3 --note "PM が通した"')).toEqual({ allow: true });
    expect(ask('echo roster review allow 3', 'software-engineer')).toEqual({ allow: true });
  });

  test.each([
    'ROSTER_ROLE= roster pr merge https://github.com/o/r/pull/1',
    'ROSTER_ROLE=tech-lead roster report review --verdict approve',
    'ROSTER_KEY=t-xxxx.staff roster review checkout 1',
    'ROSTER_RAW=1 ROSTER_KEY=t-x roster ask tpm --what x --why y',
    'env ROSTER_ROLE= roster pr merge https://github.com/o/r/pull/1',
    'env -u ROSTER_ROLE roster pr merge https://github.com/o/r/pull/1',
    'env -uROSTER_KEY roster review checkout 1',
    'env --unset=ROSTER_ROLE roster pr merge x',
    'env --unset ROSTER_KEY roster pr merge x',
    'env -i PATH=/usr/bin roster pr merge x',
    'unset ROSTER_ROLE; roster pr merge x',
    'export ROSTER_KEY=t-x.staff && roster review checkout 1',
    'ROSTER_ROLE=; roster pr merge x',
    'sh -c \'ROSTER_ROLE= roster pr merge x\'',
    'ROSTER_ROLE= sh -c \'roster pr merge x\'',
    'eval ROSTER_ROLE= roster pr merge x',
    'ROSTER_ROLE= timeout 60 roster pr merge x',
    'ROSTER_KEY=t-x nice -n 5 /r/cli/bin/roster review checkout 1',
    'ROSTER_ROLE= xargs -n1 roster pr merge < urls',
    'env -i roster pr merge x',
    'cd /w/roster && ROSTER_ROLE= roster pr merge x',
    // script を動かす道具で roster を動かす形（review-10 の提案 1 の (a)。t-vqhy）。
    'ROSTER_ROLE= node /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= node --experimental-strip-types /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= node --import tsx /w/roster/cli/src/cli.ts pr merge x',
    'cd /w/roster/cli && ROSTER_ROLE= node src/cli.ts pr merge x',
    'env -u ROSTER_ROLE node /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= node /w/roster/cli/bin/roster pr merge x',
    'ROSTER_ROLE= sh /w/roster/cli/bin/roster pr merge x',
    'ROSTER_ROLE= bash -x /w/roster/cli/bin/roster pr merge x',
    'ROSTER_KEY=t-1.staff npx roster review checkout 1',
    'ROSTER_KEY=t-1.staff npx --yes roster review checkout 1',
    'ROSTER_KEY=t-1.staff npx -p some-pkg roster review checkout 1',
    'ROSTER_ROLE= pnpm exec roster pr merge x',
    'ROSTER_ROLE= pnpm --dir /w/roster/cli exec roster pr merge x',
    'ROSTER_ROLE= npm exec roster pr merge x',
    'ROSTER_ROLE= timeout 60 node /w/roster/cli/src/cli.ts pr merge x',
    // 前置きの後ろの env（review-10 の提案 1 の (b)。t-vqhy）。
    'xargs -n 1 env -u ROSTER_ROLE roster pr merge < urls',
    'echo x | xargs -n 1 env -u ROSTER_ROLE roster pr merge',
    'timeout 60 env -u ROSTER_ROLE roster pr merge x',
    'nice env ROSTER_ROLE= roster pr merge x',
    'nohup env -i roster pr merge x',
    'xargs env ROSTER_KEY=t-1.staff roster review checkout < x',
    'sudo ROSTER_ROLE= roster pr merge x',
    'timeout 60 sh -c \'ROSTER_ROLE= roster pr merge x\'',
    // review-1 の指摘 1・2・3・5（t-vqhy）。
    'env -u ROSTER_ROLE -u PATH roster pr merge x',
    'ROSTER_ROLE= env -u PATH roster pr merge x',
    'env -i -u PATH roster pr merge x',
    'env --unset ROSTER_KEY --unset HOME roster review checkout 1',
    'ROSTER_ROLE= bash -e /w/roster/cli/bin/roster pr merge x',
    'ROSTER_ROLE= bash -o pipefail /w/roster/cli/bin/roster pr merge x',
    'ROSTER_ROLE= sh -eu /w/roster/cli/bin/roster pr merge x',
    'ROSTER_ROLE= npx tsx /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= pnpm tsx /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= pnpm exec node /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= node --env-file .env /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= node --some-new-flag /w/roster/cli/src/cli.ts pr merge x',
    'ROSTER_ROLE= sudo -u bun env roster pr merge x',
    'ROSTER_ROLE= nice -n 5 node /w/roster/cli/src/cli.ts pr merge x',
  ])('役割と Key の替えを止める: %s', (command) => {
    for (const role of MEMBER_ROLES) expect(ask(command, role), role).toEqual({ allow: false, reason: SPOOF_HINT });
  });

  test.each([
    'roster pr merge https://github.com/o/r/pull/1',
    'ROSTER_RAW=1 roster ask tpm --what x --why y',
    'roster report --what "ROSTER_ROLE= で外れる形を止めた"',
    'grep -rn ROSTER_ROLE= src && roster hello',
    'ROSTER_KEY=x pnpm test',
    'env -u ROSTER_KEY git status',
    // roster の folder の中で、roster を動かさない命令（review-9 の提案 3）。
    'cd /Users/me/projects/ai/roster && ROSTER_KEY=t-1 pnpm vitest run',
    'cd /w/roster && ROSTER_ROLE=software-engineer node cli/bin/x.js',
    'ROSTER_KEY=t-1 ls /w/roster',
    'env -u ROSTER_ROLE git -C /w/roster status',
    // roster の script でない物を動かす道具（t-vqhy）。
    'cd /w/roster/cli && ROSTER_KEY=t-1 node scripts/gen.ts',
    'ROSTER_KEY=t-1 node -e "console.log(1)" roster',
    'ROSTER_KEY=t-1 node -p 1 roster',
    'ROSTER_KEY=t-1 npx -c "echo 1" roster',
    'ROSTER_KEY=t-1 node --eval=1 roster',
    'ROSTER_KEY=t-1 node --test test/a.test.ts',
    'ROSTER_KEY=t-1 pnpm -C cli test',
    'ROSTER_KEY=t-1 bash -e scripts/check.sh',
    'ROSTER_KEY=t-1 npx vitest run test/roster.test.ts',
    'ROSTER_KEY=t-1 pnpm vitest run',
    'ROSTER_ROLE= sh scripts/check.sh',
    'node /w/roster/cli/src/cli.ts hello',
    'xargs -n 1 env -u ROSTER_ROLE git status',
    'timeout 60 env -u ROSTER_KEY pnpm test',
  ])('役割の有るメンバーでも通す: %s', (command) => {
    for (const role of MEMBER_ROLES) expect(ask(command, role), role).toEqual({ allow: true });
  });

  test('役割の無い session の替えは止めない', () => {
    expect(ask('ROSTER_ROLE=software-engineer roster hello')).toEqual({ allow: true });
    expect(ask('env -u ROSTER_KEY roster status')).toEqual({ allow: true });
  });

  test('hook は、命令の前の ROSTER_ROLE= でなく、hook の process の役割で見る', async () => {
    const w = world();
    const hook = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
    const member = { ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } };
    expect(await guard(member, hook('ROSTER_ROLE= roster review allow 3 --note x'))).toEqual({ allow: false, reason: ALLOW_HINT });
    expect((await guard(w.tpm, hook('roster review allow 3 --note x'))).allow).toBe(true);
    expect((await guard(w.tpm, hook('gh pr merge 1'))).allow).toBe(false);
  });
});

describe('Auditor は repo を変えない', () => {
  test.each<[string, boolean]>([
    ['git status', true],
    ['git log --oneline -5 origin/main', true],
    ['git -C /w/skills diff main...origin/main', true],
    ['git fetch origin', true],
    ['git show 813d86d:cli/src/guard.ts', true],
    ['git branch -a', true],
    ['git branch --show-current', true],
    ['git tag -l', true],
    ['git worktree list', true],
    ['gh pr view 141 --json state', true],
    ['gh pr list', true],
    ['gh api repos/o/r/pulls/141', true],
    ['gh api -X GET repos/o/r/rulesets', true],
    ['grep -rn "git push" docs-site', true],
    ['git commit -m x', false],
    ['git -C /w/skills pull --ff-only', false],
    ['cd /w/skills && git push origin main', false],
    ['git checkout main', false],
    ['git switch -c t-x/y', false],
    ['git stash', false],
    ['git reset --hard origin/main', false],
    ['git branch -D t-x/y', false],
    ['git branch t-x/y', false],
    ['git tag v1.0.0', false],
    ['git worktree add ../w t-x/y', false],
    ['gh pr create --title x', false],
    ['gh pr merge 141 --squash', false],
    // 手元の checkout と GitHub の側の branch を変える（t-xdmv）。
    ['gh pr checkout 141', false],
    ['gh co 141', false],
    ['gh co 141 --detach', false],
    ['gh pr -R o/r checkout 141', false],
    ['gh pr --repo o/r checkout 141', false],
    ['gh pr --repo=o/r merge 141', false],
    ['gh pr -Ro/r review 141 --approve', false],
    ['gh issue -R o/r develop 12 --checkout', false],
    ['gh pr update-branch 141', false],
    ['gh pr revert 141', false],
    ['gh pr lock 141', false],
    ['gh repo set-default o/r', false],
    ['gh cache delete --all', false],
    // 旗を前に置いた読む命令と、co で始まる別の命令は通す。
    ['gh pr -R o/r view 141', true],
    ['gh pr --repo o/r checks 141', true],
    ['gh codespace list', true],
    ['gh repo set-default --view', true],
    ['gh issue develop --list 12', true],
    ['gh issue -R o/r develop -l 12', true],
    ['gh release create v1', false],
    ['gh api -X POST repos/o/r/rulesets', false],
    ['gh api --method=PUT repos/o/r/pages', false],
    ['gh api repos/o/r/labels -f name=x', false],
    ['ROSTER_RAW=1 git push', false],
    // castlist を読むだけの命令（監査の検索）は通す
    ['roster castlist find --label tpm.key:t-23zs --active-from 2026-11-22T11:00:00+09:00', true],
    ['roster castlist show t-23zs-swe.1', true],
    ['roster castlist lineage 019a0000-0000-7000-8000-000000000000 --direction up', true],
    ['roster castlist events --type exited --type cleared', true],
    ['roster castlist settings --mismatch', true],
  ])('%s', (command, allow) => {
    expect(ask(command, 'auditor').allow).toBe(allow);
  });

  test('ほかのメンバーと TPM メンバーの git・gh は止めない。止めた訳に、勧告に書くよう言う', () => {
    expect(ask('git commit -m x && git push origin --delete t-x/impl', 'software-engineer').allow).toBe(true);
    expect(ask('gh pr view 141').allow).toBe(true);
    expect(ask('gh pr checkout 141', 'software-engineer').allow).toBe(true);
    expect(ask('gh co 141', 'software-engineer').allow).toBe(true);
    expect(ask('gh pr checkout 141').allow).toBe(true);
    expect(ask('git -C /w/skills pull --ff-only', 'auditor')).toEqual({ allow: false, reason: expect.stringContaining('Auditor は repo を変えません（git -C /w/skills）。直すことは、監査のページの勧告に') as string });
  });

  const roots = (base: string) => [{ name: 'project の folder', dir: join(base, 'project') }, { name: '状態の folder', dir: join(base, 'state') }];

  test('project と状態の folder の下への書き込みを止め、外への書き込みは通す', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-audit-')));
    mkdirSync(join(base, 'project', 'skills'), { recursive: true });
    const write = (path: string | undefined) => judgeWrite({ tool: 'Write', paths: path === undefined ? [] : [path], cwd: base }, 'auditor', roots(base));
    expect(write(join(base, 'project', 'skills', 'README.md'))).toEqual({ allow: false, reason: expect.stringMatching(/^Auditor は、project の folder の下を書き替えません.*roster page put/) as string });
    // まだ無い folder の中の file と、状態の folder（まだ無い）も止める。
    expect(write(join(base, 'project', 'new', 'dir', 'a.md')).allow).toBe(false);
    expect(write(join(base, 'state', 'incidents', '1.jsonc')).allow).toBe(false);
    expect(write(join(base, 'project')).allow).toBe(false);
    expect(write(join(base, 'scratch', 'audit.html')).allow).toBe(true);
    // 名が頭で重なるだけの隣の folder は、下ではない。
    expect(write(join(base, 'project-notes', 'a.md')).allow).toBe(true);
    expect(write(undefined)).toEqual({ allow: false, reason: expect.stringContaining('書く先を読めない') as string });
  });

  test('symbolic link を通した書き込みも止める。ほかのメンバーと TPM メンバーは通す', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-audit-')));
    mkdirSync(join(base, 'project'), { recursive: true });
    symlinkSync(join(base, 'project'), join(base, 'link'));
    expect(judgeWrite({ tool: 'Edit', paths: [join(base, 'link', 'a.md')], cwd: base }, 'auditor', roots(base)).allow).toBe(false);
    expect(judgeWrite({ tool: 'Edit', paths: [join(base, 'project', 'a.md')], cwd: base }, 'software-engineer', roots(base)).allow).toBe(true);
    expect(judgeWrite({ tool: 'Edit', paths: [join(base, 'project', 'a.md')], cwd: base }, undefined, roots(base)).allow).toBe(true);
  });
});

describe('Staff Engineer メンバーは repo を変えない', () => {
  test.each<[string, boolean]>([
    ['git fetch origin', true],
    ['git show origin/ai-8/impl:cli/src/guard.ts', true],
    ['git diff origin/main...origin/ai-8/impl', true],
    ['gh pr diff 141', true],
    ['gh pr view 141 --json files', true],
    ['gh pr checks 141', true],
    ['roster page put /tmp/review.html --kind result', true],
    ['git commit -m x', false],
    ['git checkout ai-8/impl', false],
    ['git worktree add ../w ai-8/impl', false],
    ['git push origin ai-8/impl', false],
    ['gh pr review 141 --approve', false],
    ['gh pr comment 141 --body x', false],
    ['gh pr merge 141 --squash', false],
    ['gh pr checkout 141', false],
    ['gh pr checkout https://github.com/o/r/pull/141 --detach', false],
    ['gh co 141', false],
    ['gh pr -R o/r checkout 141', false],
    ['gh pr -R o/r diff 141', true],
    ['ROSTER_RAW=1 git push', false],
    // 命令の名の途中の置き換え（t-ta2b の review-2 の指摘 2）。
    ['git$(true) push', false],
    ['git push$(true)', false],
    ['gh pr$(true) merge 141 --squash', false],
  ])('%s', (command, allow) => {
    expect(ask(command, 'staff-engineer').allow).toBe(allow);
  });

  test('止めた訳に、レビューのページの指摘に書くよう言う', () => {
    expect(ask('gh pr review 141 --approve', 'staff-engineer')).toEqual({ allow: false, reason: expect.stringContaining('Staff Engineer メンバーは repo を変えません（gh pr review）。直すことは、レビューのページの指摘に') as string });
  });

  test('project の folder の下への書き込みを止め、外への書き込みは通す', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-staff-')));
    mkdirSync(join(base, 'project'), { recursive: true });
    const roots = [{ name: 'project の folder', dir: join(base, 'project') }];
    const write = (path: string | undefined) => judgeWrite({ tool: 'Edit', paths: path === undefined ? [] : [path], cwd: base }, 'staff-engineer', roots);
    expect(write(join(base, 'project', 'cli', 'src', 'guard.ts'))).toEqual({ allow: false, reason: expect.stringMatching(/^Staff Engineer メンバーは、project の folder の下を書き替えません.*レビューのページの file は一時の folder/) as string });
    expect(write(join(base, 'scratch', 'review.html')).allow).toBe(true);
    expect(write(undefined)).toEqual({ allow: false, reason: expect.stringContaining('Staff Engineer メンバーの Edit の書く先を読めない') as string });
  });

  test('メンバーの settings は、file を書き替える道具の前にも roster guard を呼ぶ。audit fresh は Auditor だけ', () => {
    const settings = (role: RoleName) => JSON.parse(guardSettings('/r/cli/bin/roster', role)) as { hooks: { PreToolUse: { matcher: string }[], SessionStart: { hooks: { command: string }[] }[] } };
    expect(settings('staff-engineer').hooks.PreToolUse[0]?.matcher).toBe('Bash|Monitor|Edit|Write|NotebookEdit|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext');
    expect(settings('staff-engineer').hooks.SessionStart[0]?.hooks.map(h => h.command)).toEqual(['/r/cli/bin/roster castlist session-start', '/r/cli/bin/roster mail claim', '/r/cli/bin/roster mail wait']);
    expect(settings('auditor').hooks.SessionStart[0]?.hooks.map(h => h.command)).toEqual(['/r/cli/bin/roster audit fresh', '/r/cli/bin/roster castlist session-start', '/r/cli/bin/roster mail claim', '/r/cli/bin/roster mail wait']);
  });
});

describe('roster infra と roster guard', () => {
  const hook = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  const devops = (w: ReturnType<typeof world>) => ({ ...w.role('devops', 'file:1'), env: { ROSTER_KEY: 'devops', ROSTER_ROLE: 'devops-engineer' } });

  test('承認を書くと通り、消すと止まる', async () => {
    const w = world({ infra });
    expect((await guard(devops(w), hook('aws s3 ls'))).allow).toBe(false);
    expect(infraApprove(w.tpm, 'aws-staging', { minutes: 30, note: 'deploy' })).toEqual(['承認を書いた: aws-staging（班 project・2026-11-20T12:30:00.000Z まで）']);
    expect((await guard(devops(w), hook('aws s3 ls'))).allow).toBe(true);
    expect((await guard(w.role('t-x7k2', 'file:2'), hook('aws s3 ls'))).allow).toBe(false);
    expect(infraList(w.tpm)).toEqual([
      '- apple-container  自由  match: "container "',
      '- windmill  TPM に相談（DevOps Engineer メンバーだけ）  match: "wmill "',
      '- aws-staging  HUMAN の承認（DevOps Engineer メンバーだけ）  承認あり（2026-11-20T12:30:00.000Z まで・deploy）  match: "aws " "ssh staging"',
      '- castlist  HUMAN だけ（どのメンバーも打てない）  match: "container stop castlist"',
    ]);
    infraRevoke(w.tpm, 'aws-staging');
    expect((await guard(devops(w), hook('aws s3 ls'))).allow).toBe(false);
    expect(infraList(w.tpm)[2]).toContain('承認なし');
  });

  test('承認を書けるのは TPM メンバーだけ。手続きが HUMAN の承認の環境だけ', () => {
    const w = world({ infra });
    expect(() => infraApprove(devops(w), 'aws-staging', { minutes: 30 })).toThrow(/承認を書くのは TPM メンバー/);
    expect(() => infraApprove(w.tpm, 'windmill', { minutes: 30 })).toThrow(/承認は要りません/);
    expect(() => infraApprove(w.tpm, 'nope', { minutes: 30 })).toThrow(/環境がありません: nope/);
    expect(() => infraApprove(w.tpm, 'aws-staging', { minutes: 0 })).toThrow(/--minutes/);
    expect(() => infraApprove(w.tpm, 'castlist', { minutes: 30 })).toThrow(/HUMAN だけ/);
  });

  test('infra run は子の標準出力と標準エラーを分けたまま・字を削らずに返し、終了コードを渡す（local-67）', () => {
    const w = world({ infra });
    w.answers.set('container run --rm img export', { status: 3, stdout: '{"rows":[]}\n', stderr: '[1/6] Fetching image\n' });
    const r = infraRun(devops(w), 'apple-container', ['container', 'run', '--rm', 'img', 'export']);
    expect(r.stdout).toBe('{"rows":[]}\n');
    expect(r.stderr).toBe('[1/6] Fetching image\n');
    expect(r.status).toBe(3);
  });

  test('HUMAN だけの環境は、infra run でも打てない（どのメンバーも）', () => {
    const w = world({ infra });
    expect(() => infraRun(devops(w), 'castlist', ['container', 'stop', 'castlist'])).toThrow(/HUMAN が自分の terminal で/);
    expect(() => infraRun(w.tpm, 'castlist', ['container', 'stop', 'castlist'])).toThrow(/HUMAN が自分の terminal で/);
    expect(w.calls).toEqual([]);
    expect(w.tpm.state.lines('infra.jsonl')).toEqual([]);
  });

  test('infra run は手続きを見てから打ち、記録を残す', () => {
    const w = world({ infra });
    expect(() => infraRun(devops(w), 'aws-staging', ['deploy.sh'])).toThrow(/HUMAN の承認が要ります/);
    expect(w.calls).toEqual([]);
    infraApprove(w.tpm, 'aws-staging', { minutes: 30 });
    expect(infraRun(devops(w), 'aws-staging', ['deploy.sh', '--env', 'staging']).status).toBe(0);
    expect(w.calls).toEqual([{ cmd: 'deploy.sh', args: ['--env', 'staging'] }]);
    expect(w.tpm.state.lines('infra.jsonl')).toEqual([{ at: '2026-11-20T12:00:00.000Z', env: 'aws-staging', role: 'devops-engineer', key: 'devops', command: ['deploy.sh', '--env', 'staging'], status: 0 }]);
  });

  test('宣言が無ければ、そう出す。Bash でない道具は通す', async () => {
    const w = world();
    expect(infraList(w.tpm)).toEqual(['環境の宣言は無い（設定の infra に書く）']);
    expect((await guard(w.tpm, JSON.stringify({ tool_name: 'Edit', tool_input: {} }))).allow).toBe(true);
  });

  test('Auditor の書き込みと git の変える命令は hook で止まり、記録に残る', async () => {
    const w = world();
    // 控えの folder は一時の folder にする（試験を流す環境の本物の控えを見ない）。
    const data = mkdtempSync(join(tmpdir(), 'roster-guard-data-'));
    const auditor = { ...w.role('audit', 'file:9'), env: { ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor', XDG_DATA_HOME: data } };
    const write = (path: string): string => JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path, content: 'x' } });
    expect((await guard(auditor, write(join(w.tpm.project, 'README.md')))).allow).toBe(false);
    expect((await guard(auditor, write(join(w.tpm.state.dir, 'log.jsonl')))).allow).toBe(false);
    expect((await guard(auditor, write(join(tmpdir(), 'audit-page.html')))).allow).toBe(true);
    expect((await guard(auditor, hook('git pull --ff-only'))).allow).toBe(false);
    expect((await guard(auditor, hook('git log -1'))).allow).toBe(true);
    // Software Engineer メンバーの書き込みは見ない。
    expect((await guard({ ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer', XDG_DATA_HOME: data } }, write(join(w.tpm.project, 'README.md')))).allow).toBe(true);
    expect(w.tpm.state.lines<{ by: string, role: string, command: string }>('guard.jsonl').map(l => [l.by, l.role, l.command.split(' ')[0]])).toEqual([
      ['audit', 'auditor', 'Write'],
      ['audit', 'auditor', 'Write'],
      ['audit', 'auditor', 'git'],
    ]);
  });

  test('Codex CLI の apply_patch: 読むだけのメンバーは、patch の書く先が全て守る folder の外なら通し、1 つでも下なら止める（local-24）', async () => {
    const w = world();
    const data = mkdtempSync(join(tmpdir(), 'roster-guard-data-'));
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-guard-scratch-')));
    // メンバーの場所（hook の process の作業 folder）と Codex の置き場は、作り物の folder にする。
    const place = realpathSync(mkdtempSync(join(tmpdir(), 'roster-guard-place-')));
    const codexHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-guard-codex-home-')));
    mkdirSync(join(place, '.codex'), { recursive: true });
    const staff = { ...w.role('t-x7k2.staff', 'file:9'), env: { ROSTER_KEY: 't-x7k2.staff', ROSTER_ROLE: 'staff-engineer', XDG_DATA_HOME: data, CODEX_HOME: codexHome } };
    const ask = (input: string) => guard(staff, input, 'codex', place);
    // Codex CLI の hook の入力の形: 道具の名は apply_patch、patch の字は tool_input.command（台帳 #2855・#2860・#2861 で止まったのは、$TMPDIR の下に Add File する patch）。
    const patch = (cwd: string, ...lines: string[]): string => JSON.stringify({ tool_name: 'apply_patch', cwd, tool_input: { command: ['*** Begin Patch', ...lines, '*** End Patch'].join('\n') } });
    const add = (path: string) => [`*** Add File: ${path}`, '+<p>x</p>'];
    expect(await ask(patch(place, ...add(join(scratch, 'review-1.html')))), 'TMPDIR の絶対 path（台帳 #2861）').toEqual({ allow: true });
    expect(await ask(patch(scratch, ...add('review-2.html'))), '一時の folder の中の相対 path').toEqual({ allow: true });
    expect(await ask(patch(scratch, `*** Update File: ${join(scratch, 'review-1.html')}`, '@@', '-<p>x</p>', '+<p>y</p>')), '書いた file の書き替え（台帳 #2855）').toEqual({ allow: true });
    // 守る folder の下は、絶対 path でも、作業 folder からの相対 path でも止める。
    expect(await ask(patch(scratch, ...add(join(w.tpm.project, 'README.md'))))).toEqual({ allow: false, reason: expect.stringMatching(/^Staff Engineer メンバーは、project の folder の下を書き替えません/) as string });
    expect((await ask(patch(w.tpm.project, ...add('cli/x.ts')))).allow).toBe(false);
    expect((await ask(patch(scratch, ...add(join(w.tpm.state.dir, 'log.jsonl'))))).allow).toBe(false);
    // 書く先の 1 つが下なら、ほかが外でも止める。移す先（Move to）も書く先に数える。
    expect((await ask(patch(scratch, ...add(join(scratch, 'ok.html')), `*** Delete File: ${join(w.tpm.project, 'a.md')}`))).allow).toBe(false);
    expect((await ask(patch(scratch, `*** Update File: ${join(scratch, 'review-1.html')}`, `*** Move to: ${join(w.tpm.project, 'moved.html')}`))).allow).toBe(false);
    // 見出しの行の頭が Unicode の空白（NBSP・U+3000・U+0085・VT・FF）でも、Codex と同じに読んで当てる（review-1 の指摘 1）。
    for (const space of ['\u00a0', '\u3000', '\u0085', '\v', '\f']) {
      expect((await ask(patch(scratch, ...add(join(scratch, 'ok.html')), `${space}*** Add File: ${join(w.tpm.project, 'b.md')}`, '+x'))).allow, JSON.stringify(space)).toBe(false);
    }
    // Codex CLI のメンバーの場所の hook の束・手順書・指示の file と、Codex の置き場は、守る folder の外でも止める（guard を外させない）。
    // 場所は hook の入力の cwd でなく、hook の process の作業 folder で決める（shell の命令の中の apply_patch を横取りした時は、cwd が patch の作業 folder になる。review-1 の指摘 2）。
    for (const target of [join(place, '.codex', 'hooks.json'), join(place, '.agents', 'skills', 'staff-engineer', 'SKILL.md'), join(place, 'AGENTS.md'), join(place, 'AGENTS.override.md'), join(codexHome, 'config.toml')]) {
      expect((await ask(patch(scratch, `*** Add File: ${target}`, '+b'))).allow, target).toBe(false);
    }
    expect((await ask(patch(place, '*** Update File: .codex/hooks.json', '@@', '-a', '+b'))).allow, '場所からの相対 path').toBe(false);
    expect((await ask(patch(scratch, ...add(join(scratch, '.codex', 'hooks.json'))))).allow, '場所でない folder の .codex').toBe(true);
    // 書く先を読めない patch・見出しらしいのに読めない行のある patch は、今までどおり止める（疑わしければ止める）。
    expect(await ask(JSON.stringify({ tool_name: 'apply_patch', cwd: scratch, tool_input: { command: '*** Begin Patch\n*** End Patch' } }))).toEqual({ allow: false, reason: expect.stringContaining('Staff Engineer メンバーの apply_patch の書く先を読めない') as string });
    expect((await ask(patch(scratch, ...add(join(scratch, 'ok.html')), '***Add File:x.md', '+x'))).allow).toBe(false);
    // 書けるメンバーは、読めない行があっても、読めた書く先で組織の守りを当てる（読めた書く先を捨てない。review-2 の指摘 1）ので、ふつうの file は通る。
    const member = { ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer', XDG_DATA_HOME: data } };
    expect(await guard(member, patch(scratch, `*** Update File: ${join(scratch, 'y.txt')}`, ' ***Update File: x', `*** Add File: ${join(scratch, 'z.txt')}`, '+x'), 'codex', place)).toEqual({ allow: true });
    // 止めた回の記録には、書く先を残す。
    expect(w.tpm.state.lines<{ command: string }>('guard.jsonl').map(l => l.command)[0]).toBe(`apply_patch ${join(w.tpm.project, 'README.md')}`);
  });
});

describe('直下の folder の設定', () => {
  const hook = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  const store = { store: { guard: 'tpm', match: ['container stop store'] } };

  test('直下の folder の infra の宣言は守りに読まない（守りの宣言の正は組織の設定。local-13 の段 5）。project の folder 自身の宣言は効く', async () => {
    const w = world({}, {}, { skills: { infra: store }, web: {} });
    const member = { ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } };
    expect(await guard(member, hook('cd web && container stop store'))).toEqual({ allow: true });
    // 層の無い形（前の「はじめる」の形）では、clone にだけ在る守りの数と直し方を頭に出す（review-13 の指摘 1）。
    const lost = (n: number) => `⚠ 直下の folder（clone）の設定の infra の守りの宣言のうち、組織の守りにも ${w.tpm.config.sources[0]!.file} にも無い ${n} 項が効いていません（roster は clone の infra を守りに読まない）。基盤の環境と、clean な clone の守りの欄は roster setup（HUMAN の terminal）が書きます。ほかは roster infra diff で見て、roster infra adopt <環境> --from <clone の folder>（HUMAN の terminal か、この project の DevOps Engineer メンバー）で取り込みます`;
    expect(infraList(w.tpm)).toEqual([lost(1), '環境の宣言は無い（設定の infra に書く）']);
    expect(infraDiff(w.tpm)).toEqual([
      `組織の守り（${w.tpm.config.sources[0]!.file}）に足りない宣言: 1 件`,
      `skills（${join(w.project, 'skills', '.claude', 'roles', 'config.jsonc')}）`,
      `  store: 組織に宣言が無い（match 1 項・${store.store.guard}）`,
      '取り込むのは持ち主の DevOps Engineer メンバー: roster infra adopt <環境> --from <repo の folder か owner/repo> --note "<訳>"（頼む時は、この出力を添えて roster ask tpm）',
    ]);
    const own = world({ infra: store }, {}, { skills: { infra: store }, web: {} });
    expect(infraList(own.tpm)[0]).toMatch(/^- store /);
    // 自身の設定に宣言が在っても（1 班で roster setup の後）、clone にだけ在る環境が残れば ⚠ を出す（review-14 の指摘 1）。
    const left = world({ infra: store }, {}, { skills: { infra: store }, hepta: { infra: { hepta: { guard: 'human', match: ['container stop hepta', '--name hepta'] } } } });
    expect(orgWarnings(left.tpm.config)).toEqual([lost(2).replace(w.tpm.config.sources[0]!.file, left.tpm.config.sources[0]!.file)]);
    expect(orgWarnings(own.tpm.config)).toEqual([]);
    const verdict = await guard({ ...own.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } }, hook('cd web && container stop store'));
    expect(verdict).toEqual({ allow: false, reason: '環境 store を変えてよいのは DevOps Engineer メンバーだけです。roster ask devops --what … --why … で TPM メンバーに頼んでください。' });
  });

  test('gh issue の直打ちは、github を宣言した設定が直下に 1 つでもあれば止まる', async () => {
    const se = (w: ReturnType<typeof world>) => ({ ...w.role('t-x7k2', 'file:1'), env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } });
    expect((await guard(se(world({}, {}, { web: { tracker: 'github' } })), hook('gh issue close 12'))).allow).toBe(false);
    expect((await guard(se(world({}, {}, { skills: { tracker: 'jira' } })), hook('gh issue close 12'))).allow).toBe(true);
  });
});

describe('この repo の設定の builder（手元で image を build する buildkit の container）', () => {
  const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
  const judgeOwn = (command: string, role: RoleName | undefined) =>
    judge({ command, role, project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now }).allow;
  const stops = [
    'container builder start',
    'container builder start -c 4 -m 4G',
    'container builder stop',
    'container builder delete',
    'container builder delete --force',
    'container builder rm',
    'container stop buildkit',
    'container kill buildkit',
    'container delete buildkit',
    'container rm buildkit',
    'container run -d --name buildkit x',
  ];

  test('手続きは TPM に相談（DevOps Engineer メンバーだけ）', () => {
    expect(own.builder?.guard).toBe('tpm');
  });

  test.each(stops)('%s を、DevOps Engineer メンバーのほかは止める', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
    expect(judgeOwn(command, 'sustaining-engineer')).toBe(false);
    expect(judgeOwn(command, undefined)).toBe(false);
    expect(judgeOwn(command, 'devops-engineer')).toBe(true);
  });

  test.each([
    'container build -t x .',
    'container build --no-cache -f Containerfile -t ghcr.io/u/x:1 .',
    'cd /w && container build .',
    'container builder status',
    'container logs buildkit',
    'container ls -a',
  ])('%s は、どのメンバーも通す', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(true);
    expect(judgeOwn(command, undefined)).toBe(true);
  });

  // builder を作り直す build（t-tcje。container 1.8.0 の Builder+Start.swift の start() が比べる物）。
  const rebuilds: [command: string, word: string][] = [
    ['container build -m 4096M -t x .', '-m'],
    ['container build -t x -c 4 .', '-c'],
    ['container build --memory 8g .', '--memory'],
    ['container build --memory=8g .', '--memory'],
    ['container build --cpus=4 .', '--cpus'],
    ['container build -m=4g .', '-m'],
    ['container build --ssh default .', '--ssh'],
    ['container build --dns 1.1.1.1 .', '--dns'],
    ['container build --dns-search example.com .', '--dns-search'],
    ['container build --dns-domain x --dns-option ndots:1 .', '--dns-domain'],
    ['container build --debug .', '--debug'],
    ['container --debug build .', '--debug'],
    ['/opt/homebrew/bin/container build -m 4g .', '-m'],
    ['cd /w && timeout 600 container build -m 4g .', '-m'],
    ['sh -c "container build -c 4 ."', '-c'],
    ['NO_COLOR=1 container build -t x .', 'NO_COLOR'],
    ['env BUILDKIT_COLORS=run=green container build .', 'BUILDKIT_COLORS'],
    // review-1: 環境の当て方と同じ開き方（指摘 2）・sh -c の中の代入（指摘 3）・束ねた短い旗・前置きの後ろ（指摘 4）・roster infra run の後ろ（指摘 1）。
    ['cat <<EOF\n$(container build -m 4g .)\nEOF', '-m'],
    ['fish -c \'container build -m 4g .\'', '-m'],
    ['eval \'container build --cpus 4 .\'', '--cpus'],
    ['sh -c \'NO_COLOR=1 container build -t x .\'', 'NO_COLOR'],
    ['container build -qm 4g .', '-m'],
    ['container build -m4g .', '-m'],
    ['sudo -u git container build -m 4g .', '-m'],
    ['roster infra run review -- container build -m 8g .', '-m'],
  ];

  test.each(rebuilds)('%s は builder を作り直すので、DevOps Engineer メンバーのほかは止める（%s）', (command, word) => {
    for (const role of ['software-engineer', 'sustaining-engineer', 'staff-engineer', undefined] as const) {
      const verdict = judge({ command, role, project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now });
      expect(verdict.allow).toBe(false);
      if (!verdict.allow) expect(verdict.reason).toContain(`${word} は、動いている builder（buildkit）の物と違えば`);
    }
    expect(judgeOwn(command, 'devops-engineer')).toBe(true);
  });

  test.each([
    'container build -t x .',
    'container build --no-cache --pull -f Containerfile --platform linux/arm64 -t x --build-arg A=-m .',
    'container build -t x . -- -m',
    'container run -m 4g -c 2 --rm x',
    'container builder status',
    'echo container build -m 4g',
    'git commit -m "container build -m 4g"',
    'grep -rn "container build -c" docs',
    'FOO=1 container build .',
    'mkdir -p container build -m 755',
    'tail -n 5 container build -c 3',
    'ls container build --debug',
    'roster infra run review -- container build -t x .',
    // ssh の先の build は、宛先の host の builder を使う（手元の builder は作り直さない）。
    'ssh staging \'container build -m 4g .\'',
  ])('%s は builder を作り直さないので通す', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(true);
  });

  test('roster infra run builder -- の後ろの旗の付いた build は、DevOps Engineer メンバーなら通す', () => {
    expect(judgeOwn('roster infra run builder -- container build -m 8g .', 'devops-engineer')).toBe(true);
  });

  test('環境 builder を宣言しない設定では止めない', () => {
    expect(judge({ command: 'container build -m 4g .', role: 'software-engineer', project: 'ai', config: { infra: {}, trackers: { jira: [], github: [] } }, approvals: {}, now }).allow).toBe(true);
  });
});

describe('この repo の設定の、名を書かない命令と container-system（t-9tac）', () => {
  const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
  const judgeOwn = (command: string, role: RoleName | undefined) =>
    judge({ command, role, project: 'ai', config: { infra: own, trackers: { jira: [], github: [] } }, approvals: {}, now }).allow;

  test('container-system の手続きは HUMAN だけ', () => {
    expect(own['container-system']?.guard).toBe('human-only');
  });

  test.each([
    'container system stop',
    'container s stop',
    'container prune',
    'container clean x',
    'container volume prune',
    'container v prune',
    'container network prune',
    'container n delete --all',
    'container v rm pagetray-data-v1',
    'container v delete roster-nats-data',
  ])('%s を、DevOps Engineer メンバーも止める', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
    // 略の v で名を書いた pagetray・nats の volume は、今までどおり TPM に相談（DevOps Engineer メンバーは通る）。
    expect(judgeOwn(command, 'devops-engineer')).toBe(/^container v (?:rm|delete) /.test(command));
  });

  // メッセージの記録の container の名は message-records.box（同じ network の lightboard が名で引く。AI-32・AI-110）。
  // 命令を、宣言に名指しで書く。前の名 pagetray.box・pagetray の項目は、AI-110 の片付けで container を消して外した。
  test.each(['--name message-records.box', 'container start message-records.box', 'container stop message-records.box', 'container kill message-records.box', 'container delete message-records.box', 'container rm message-records.box'])(
    'pagetray の環境の宣言に %s がある（前の名の項目は無い）',
    (entry) => {
      expect(own.pagetray?.match).toContain(entry);
      expect(own.pagetray?.match).not.toContain(entry.replace('message-records.box', 'pagetray.box'));
      expect(own.pagetray?.match).not.toContain(entry.replace('message-records.box', 'pagetray'));
    },
  );

  test.each([
    // AI-110: 5.0.0 で名を message-records に替えた。container は message-records.box。
    'container run -d --name message-records.box -p 127.0.0.1:8806:8080 -v message-records-data-v1:/data ghcr.io/uraitakahito/message-records:v5.0.0',
    'container stop message-records.box',
    'container rm -f message-records.box',
    'sudo -u root container kill message-records.box',
    // 名を = で繋ぎ、volume を長い旗で付ける（か、付けない）形（review-18）。
    'container run -d --name=message-records.box --volume message-records-data-v1:/data ghcr.io/uraitakahito/message-records:v5.0.0',
    'container run -d --name=message-records.box ghcr.io/uraitakahito/message-records:v5.0.0',
    // 前の volume（pagetray-data-v2 は入れ替えの前の DB、pagetray-data-v1 は AI-59 の前の控え）は、消すまで守る。
    'container run --rm --volume pagetray-data-v1:/data docker.io/library/rust:1.100.0-alpine sh',
    'container run -d --name=x --volume pagetray-data-v2:/data ghcr.io/uraitakahito/pagetray:v4.2.0',
    // t-9tac で足した、volume の略の v。
    'container v rm pagetray-data-v1',
    'container v delete pagetray-data-v1',
    'container run --rm -v pagetray-data-v2:/old:ro -v message-records-data-v1:/new docker.io/library/rust:1.100.0-alpine sh',
    'container volume rm message-records-data-v1',
    'container v delete message-records-data-v1',
  ])('%s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す（TPM に相談）', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
    expect(judgeOwn(command, 'devops-engineer')).toBe(true);
  });

  test.each([
    'container stop --all',
    'container rm -af',
    'container stop $(container ls -q)',
    'container ls -q | xargs container rm -f',
    'container volume delete --all',
    'container v rm $(container v ls -q)',
    // 語の途中の置き換え（t-ta2b の review-1 の指摘 1。前は跡を残さず、字の名 pagetray に見えて通った）。
    'container stop pagetray$(echo .box)',
    'container stop x`echo y`',
  ])('%s（名を書かない）は、その動詞を持つ環境に当たり、ほかのメンバーを止める', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
  });

  test.each([
    'container stop mytest',
    'container rm -f mytest',
    'container v rm mytest-data',
    'container system status',
    'container system df',
    'container volume ls',
    'container network ls',
    'container builder status',
  ])('%s は、どのメンバーも通す', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(true);
  });

  // 名を宣言しない環境の項目は、語が続けて並ぶ時だけ当たる（間は旗とその値だけ。review-2 の指摘 1）。
  test.each([
    'container image prune -a',
    'container exec mybox make clean',
    'container run --rm img npm run clean',
    'container build --target clean .',
    'container exec mybox git worktree prune',
  ])('%s は、container-system に当たらず通す', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(true);
  });

  test.each([
    'container --debug system stop',
    'timeout 60 /opt/homebrew/bin/container stop --all',
    'container ls -q | xargs -I {} /opt/homebrew/bin/container rm -f {}',
  ])('%s は止める', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
  });
});

// 隣の repo の本物の宣言。guard は、TPM メンバーを起こした folder の直下の folder の宣言も読むので、本体の checkout の file が効く。
// worktree からでも本体を指すよう、git の common dir（<本体>/.git。絶対の path で取る）の親の親を、repo を並べた folder とみなす。
// 隣の repo の本体の checkout が無い時は飛ぶ（CI では飛ぶ。手元で流す試験）。git には GIT_DIR などを渡さない（hook の中で流れても読み違えない）。
const gitEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const common = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: import.meta.dirname, encoding: 'utf8', env: gitEnv }).stdout?.trim() ?? '';
const sibling = (repo: string): string => join(dirname(dirname(common)), repo, '.claude', 'roles', 'config.jsonc');
const hasSibling = (repo: string): boolean => common !== '' && existsSync(sibling(repo));

// 名を = で繋ぐ形（--name=…）と、volume を付ける長い旗（--volume …）で起こす命令（t-vp6r。台帳 #291）。
// pagetray の宣言は PR #256（review-18）で塞いだ。同じ形を、nats・builder と、隣の repo（castlist・pagetray）の宣言にも足す。
describe('名を = で繋ぐ形と、volume の長い旗（t-vp6r。台帳 #291）', () => {
  const judgeIn = (infra: Record<string, InfraEnv>) => (command: string, role: RoleName | undefined) =>
    judge({ command, role, project: 'ai', config: { infra, trackers: { jira: [], github: [] } }, approvals: {}, now }).allow;
  const judgeOwn = judgeIn(readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra);

  test.each([
    'container run -d --name=roster-nats -p 127.0.0.1:4222:4222 --volume roster-nats-data:/data docker.io/library/nats:2.12 -js',
    'container run -d --name=roster-nats docker.io/library/nats:2.12 -js',
    'container run --rm --volume roster-nats-data:/data docker.io/library/alpine:3.22 sh',
    'container run -d --name=buildkit x',
  ])('この repo の設定: %s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す（TPM に相談）', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
    expect(judgeOwn(command, 'devops-engineer')).toBe(true);
  });

  test.each([
    'container run --rm --name=mytest --volume mytest-data:/data docker.io/library/alpine:3.22 sh',
    'container volume inspect roster-nats-data',
    'container logs roster-nats',
  ])('この repo の設定: %s（関わりの無い・読むだけの命令）は、どのメンバーも通す', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(true);
  });

  describe.skipIf(common === '' || !existsSync(sibling('castlist')))('castlist の repo の宣言（HUMAN だけ。隣の repo の本体の checkout が無い時は飛ぶ）', () => {
    const castlist = readRolesConfig(sibling('castlist')).infra;
    const judgeCastlist = judgeIn(castlist);
    test('手続きは HUMAN だけ', () => {
      expect(castlist.castlist?.guard).toBe('human-only');
    });
    test.each([
      'container run -d --name=castlist.box -p 127.0.0.1:8802:8080 --volume castlist-data-v1:/data ghcr.io/uraitakahito/castlist:v2.0.0',
      'container run -d --name=castlist.box ghcr.io/uraitakahito/castlist:v2.0.0',
      'container run -d --name=castlist -p 127.0.0.1:8802:8080 ghcr.io/uraitakahito/castlist:v2.0.0',
      'container run --rm --volume castlist-data-v1:/data docker.io/library/rust:1.100.0-alpine sh',
      // 前からの形も、今までどおり止まる。
      'container stop castlist.box',
      'container run -d --name castlist.box -p 127.0.0.1:8802:8080 -v castlist-data-v1:/data ghcr.io/uraitakahito/castlist:v2.0.0',
    ])('%s は、どのメンバーも止める（DevOps Engineer メンバー・TPM メンバーも）', (command) => {
      expect(judgeCastlist(command, 'software-engineer')).toBe(false);
      expect(judgeCastlist(command, 'devops-engineer')).toBe(false);
      expect(judgeCastlist(command, 'auditor')).toBe(false);
      // TPM メンバー（と roster が起こしていない session）は役が無い。
      expect(judgeCastlist(command, undefined)).toBe(false);
    });
    test.each([
      'container run --rm --name=mytest --volume mytest-data:/data docker.io/library/alpine:3.22 sh',
      'container logs castlist.box',
    ])('%s は、どのメンバーも通す', (command) => {
      expect(judgeCastlist(command, 'software-engineer')).toBe(true);
    });
  });

  // AI-110 で repo の名を pagetray から message-records に替えた（隣の folder も同じ名）。
  describe.skipIf(common === '' || !existsSync(sibling('message-records')))('message-records の repo の宣言（TPM に相談。隣の repo の本体の checkout が無い時は飛ぶ）', () => {
    const judgeMessageRecords = judgeIn(readRolesConfig(sibling('message-records')).infra);
    test.each([
      'container run -d --name=message-records.box --volume message-records-data-v1:/data ghcr.io/uraitakahito/message-records:v5.0.0',
      'container run -d --name=message-records.box ghcr.io/uraitakahito/message-records:v5.0.0',
      'container run --rm --volume pagetray-data-v2:/data docker.io/library/rust:1.100.0-alpine sh',
      'container rm -f message-records.box',
    ])('%s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す', (command) => {
      expect(judgeMessageRecords(command, 'software-engineer')).toBe(false);
      expect(judgeMessageRecords(command, 'devops-engineer')).toBe(true);
    });
    test.each([
      'container run --rm --name=mytest --volume mytest-data:/data docker.io/library/alpine:3.22 sh',
      'container logs message-records.box',
    ])('%s は、どのメンバーも通す', (command) => {
      expect(judgeMessageRecords(command, 'software-engineer')).toBe(true);
    });
  });
});

// 旗の書き方をそろえて読む（t-ta2b。台帳 #300）。container の命令の語と宣言の項目を、比べる前に 1 つの形にそろえる:
// 旗の = を割る・--volume を -v に・-v の値の付け方（-v=・続けて書く・束ねる）・--mount の source を -v と読む。
// 名と volume を変数・置き換えで渡す形は、値の分からない所を何でも当たるとみなす。宣言の項目は足さない。
describe('旗の書き方をそろえて読む（t-ta2b。台帳 #300）', () => {
  const judgeIn = (infra: Record<string, InfraEnv>) => (command: string, role: RoleName | undefined) =>
    judge({ command, role, project: 'ai', config: { infra, trackers: { jira: [], github: [] } }, approvals: {}, now });
  const allowIn = (infra: Record<string, InfraEnv>) => (command: string, role: RoleName | undefined) => judgeIn(infra)(command, role).allow;
  const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
  const judgeOwn = allowIn(own);

  test.each([
    'container run --rm --volume=roster-nats-data:/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount type=volume,source=roster-nats-data,target=/data docker.io/library/alpine:3.22 sh',
    'container run --rm -v=roster-nats-data:/data docker.io/library/alpine:3.22 sh',
    'container run --rm -vroster-nats-data:/data docker.io/library/alpine:3.22 sh',
    'container run -d --name "$N" docker.io/library/nats:2.12 -js',
    'container run --rm --volume=pagetray-data-v1:/data docker.io/library/alpine:3.22 sh',
  ])('この repo の設定: %s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す（TPM に相談）', (command) => {
    expect(judgeOwn(command, 'software-engineer')).toBe(false);
    expect(judgeOwn(command, 'devops-engineer')).toBe(true);
  });

  test('変数で渡した名を止めた訳には、名を字で書く案内が付く', () => {
    const verdict = judgeIn(own)('container run -d --name "$N" img', 'software-engineer');
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('名を字で書いて');
    const named = judgeIn(own)('container run -d --name roster-nats img', 'software-engineer');
    expect(named.allow).toBe(false);
    if (!named.allow) expect(named.reason).not.toContain('名を字で書いて');
  });

  // 本物の宣言で止める形。castlist は HUMAN だけなので、どのメンバーも止まる。
  const castlistStops = [
    // (1) volume の長い旗を = で繋ぐ。
    'container run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container create --volume=castlist-data-v1:/data docker.io/library/alpine:3.22',
    // (2) --mount の source（= で繋ぐ形・src・type の無い形も）。
    'container run --rm --mount type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount=type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount type=volume,src=castlist-data-v1,dst=/data,readonly docker.io/library/alpine:3.22 sh',
    // (3) 短い旗 -v を = で繋ぐ・続けて書く・束ねる。
    'container run --rm -v=castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container run --rm -vcastlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container run --rm -dv castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container run --rm -dvcastlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    // = は最初の 1 つで割る（review-1 の指摘 6）。
    'container run --rm -v=castlist-data-v1:/data:ro docker.io/library/alpine:3.22 sh',
    // (4) 名・volume を変数・置き換えで渡す（同じ行の代入は読まない）。
    'container run -d --name "$N" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name="$N" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name "${N}.box" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name "$(cat name)" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name `cat name` ghcr.io/uraitakahito/castlist:v2.0.0',
    'N=castlist.box; container run -d --name "$N" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run --rm -v "$V":/data docker.io/library/alpine:3.22 sh',
    'container run --rm -v "${V}:/data" docker.io/library/alpine:3.22 sh',
    'container run --rm --volume="castlist-$S:/data" docker.io/library/alpine:3.22 sh',
    'container run --rm --mount "type=volume,source=$V,target=/data" docker.io/library/alpine:3.22 sh',
    'container run --rm --mount "$M" docker.io/library/alpine:3.22 sh',
    // 語の途中の置き換え（review-1 の指摘 1）。
    'container run --rm -v "$(cat f)":/data docker.io/library/alpine:3.22 sh',
    'container run -d --name "$(echo castlist).box" ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run --rm -v `cat f`:/data docker.io/library/alpine:3.22 sh',
    // 字の頭が項目の頭より短い（review-1 の指摘 5）。
    'container run --rm -v cast"$X":/data docker.io/library/alpine:3.22 sh',
    // xargs・find の置き場と、値の無い旗（review-1 の指摘 2）。
    'echo castlist.box | xargs -I{} container run -d --name {} ghcr.io/uraitakahito/castlist:v2.0.0',
    'echo castlist.box | xargs -I % container run -d --name % ghcr.io/uraitakahito/castlist:v2.0.0',
    'echo castlist.box | xargs container run -d --name',
    'find . -name x -exec container run --rm -v {}:/data docker.io/library/alpine:3.22 sh \\;',
    // brace の展開（review-1 の指摘 8）。
    'container run -d --name=castlist.{box,box} ghcr.io/uraitakahito/castlist:v2.0.0',
    // 同じ行で path の変数を替える（review-1 の指摘 4）。
    'HOME=castlist-data-v1; container run --rm -v "$HOME":/data docker.io/library/alpine:3.22 sh',
    'export PWD=castlist-data-v1 && container run --rm -v "${PWD}:/data" docker.io/library/alpine:3.22 sh',
    // 前置き・path の付いた名・sh -c の中。
    'timeout 60 /opt/homebrew/bin/container run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'sh -c \'container run --rm -v=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\'',
    // ssh の引数にも、同じそろえ方を使う。
    'ssh host \'container run --rm --mount type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh\'',
    'ssh host \'container run -d --name "$N" ghcr.io/uraitakahito/castlist:v2.0.0\'',
    // 前の区切りに exec か -- のある container の命令があっても、後ろの ssh の中を読む（review-2 の指摘 1）。
    'container exec web ls; ssh host \'container run --rm --mount type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh\'',
    'container run --rm docker.io/library/alpine:3.22 -- true; ssh host \'container run --rm -v=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\'',
    // 命令の名の途中の置き換え（review-2 の指摘 2）。
    'container$(true) stop castlist.box',
    'timeout 60 container$(true) stop castlist.box',
    // 動詞・旗の途中の置き換え（review-3 の指摘 1）。
    'container stop$(true) castlist.box',
    'container run -d --name$(true) castlist.box ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name$(true) "$N" ghcr.io/uraitakahito/castlist:v2.0.0',
    // source の無い mount の値の途中の変数（review-3 の指摘 2）。
    'container run --rm --mount "type=volume,target=/data,$S" docker.io/library/alpine:3.22 sh',
    // \ と改行で続けた ssh の中（review-3 の指摘 3）。
    'ssh host \'container run --rm \\\n  --mount type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh\'',
    'ssh host \'container run --rm \\\n  -v "$V":/data docker.io/library/alpine:3.22 sh\'',
    // 引用しない here-document の中の置き換え（shell が動かす。review-4 の指摘 1）。
    'git commit -F - <<EOF\n$(container run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 cat /data/x)\nEOF',
    'cat <<EOF > out.txt\n`container run --rm -v "$V":/data docker.io/library/alpine:3.22 cat /data/x`\nEOF',
    // sh -c と eval の中の語の途中の置き換え（review-4 の指摘 2）。
    'sh -c "container run -d --name castlist$(echo .box) ghcr.io/uraitakahito/castlist:v2.0.0"',
    'eval container run --rm -v castlist$(echo -data-v1):/data docker.io/library/alpine:3.22 sh',
    // 本文を送るだけでない gh（review-4 の指摘 3）。
    'gh cs ssh -c mycs -- \'container run --rm -v=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\'',
    // 値の無い --mount（review-2 の指摘 3）。
    'echo \'type=volume,source=castlist-data-v1,target=/data docker.io/library/alpine:3.22 sh\' | xargs container run --rm --mount',
    // 空でありうる path の変数の後ろに字が続く（review-2 の指摘 4）。
    'container run --rm -v "${OLDPWD}castlist-data-v1:/data" docker.io/library/alpine:3.22 sh',
    'container run --rm -v "${TMPDIR}castlist-data-v1:/data" docker.io/library/alpine:3.22 sh',
    // image より後ろの語（container の中の命令）もそろえて読む（image の位置は、値を取る旗を知らないと決まらない。-- を挟めばそろえない。review-2 の指摘 5）。
    'container run --rm docker.io/library/alpine:3.22 tar -xzv castlist-data-v1.tgz',
  ];
  // 関わりの無い命令・読むだけの命令・文と検索。
  const castlistPasses = [
    // 命令の位置の語でない字（here-document の本文・包みの script の旗・拡張の引数）は見ない（t-wdgr。監査 4 の R22 (a) の残る穴）。
    'bash <<\'X\'\ncontainer run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\nX',
    './up.sh --name=castlist.box',
    'bash <<\'X\'\ncontainer run --rm \\\n  --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\nX',
    'gh ext exec foo \'container run --rm -v=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\'',
    'cat <<\'X\' | sh\ncontainer run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh\nX',
    'container run --rm --name=mytest --volume=mytest-data:/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount type=volume,source=mytest-data,target=/data docker.io/library/alpine:3.22 sh',
    'container run --rm --mount type=bind,source=/tmp/x,target=/x docker.io/library/alpine:3.22 sh',
    'container run --rm -v "$PWD:/w" docker.io/library/alpine:3.22 sh',
    'container run --rm -v "$HOME/x:/x" docker.io/library/alpine:3.22 sh',
    'container run --rm -v "${TMPDIR}/x:/x" docker.io/library/alpine:3.22 sh',
    'container run --rm -v "$OLDPWD:/x" docker.io/library/alpine:3.22 sh',
    // 区切りの外の命令の旗は、container の旗と読まない（review-2 の指摘 1）。
    'container logs mytest 2>&1 | grep -v "$X"',
    'container ls | grep -v "$PAT"',
    'for n in a b; do container logs "$n" | grep -v "$n"; done',
    'container ls; echo "--name $N"',
    'mkdir -pv "$OUT" && container ls',
    // PR の本文と commit の文（字を動かさない命令の引数と here-document。review-3 の指摘 4）。
    'gh pr create --title x --body "container run -d --name \\"$N\\" は止まる"',
    'gh pr create --title x --body \'container run --volume=castlist-data-v1:/data は止まる\'',
    'git commit -F - <<\'EOF\'\ncontainer run -v "$V":/data を止める\nEOF',
    'gh pr create --title x --body "$(cat <<\'EOF\'\ncontainer run -d --name "$N" は止まる\nEOF\n)"',
    'gh issue comment 12 --body \'container run --volume=castlist-data-v1:/data は止まる\'',
    // source の無い mount の、ほかの key の値の変数（review-4 の指摘 6）。
    'container run --rm --mount "type=tmpfs,target=/x,tmpfs-size=$SZ" docker.io/library/alpine:3.22 sh',
    'container run --rm -v /tmp/x:/x docker.io/library/alpine:3.22 sh',
    'container run --rm --name "test-$N" docker.io/library/alpine:3.22 sh',
    // 字の頭も終わりも読む（"$N"x は、字の分け方が引用の切れ目を持たないので $Nx の 1 つの変数に読み、止まる側に倒れる）。
    'container run --rm --name "${N}-test" docker.io/library/alpine:3.22 sh',
    'container run --rm -e "X=$Y" --name mytest docker.io/library/alpine:3.22 sh',
    // source の無い字の mount（tmpfs・名の無い volume。review-1 の指摘 3）。
    'container run --rm --mount type=tmpfs,target=/x docker.io/library/alpine:3.22 sh',
    // container の中で動かす命令の旗（review-1 の指摘 9）と、-- の後ろ。
    'container exec mytest tar -xzv castlist-data-v1.tgz',
    'container exec mytest tar -xzvf castlist-data-v1.tgz',
    'container run --rm docker.io/library/alpine:3.22 -- tar -xzv castlist-data-v1.tgz',
    // 置き換えで名を出しても、字で書いた所が合わなければ通す。
    'container run --rm --name "test-$(date +%s)" docker.io/library/alpine:3.22 sh',
    'container volume inspect castlist-data-v1',
    'container logs castlist.box',
    'container inspect castlist.box',
    'container ls -a',
    'grep -- "--name=castlist" docs',
    'rg -- "--volume=castlist-data" .',
    'git commit -m "--mount source=castlist-data-v1 を読む"',
    'roster ask devops --what "container run --volume=castlist-data-v1:/data" --why "x"',
    'grep -v "$X" file',
  ];

  describe.skipIf(!hasSibling('castlist'))('castlist の repo の宣言（HUMAN だけ。隣の repo の本体の checkout が無い時は飛ぶ）', () => {
    const judgeCastlist = allowIn(readRolesConfig(sibling('castlist')).infra);
    test.each(castlistStops)('%s は、どのメンバーも止める（DevOps Engineer メンバー・TPM メンバーも）', (command) => {
      expect(judgeCastlist(command, 'software-engineer')).toBe(false);
      expect(judgeCastlist(command, 'devops-engineer')).toBe(false);
      expect(judgeCastlist(command, undefined)).toBe(false);
    });
    test.each(castlistPasses)('%s は、どのメンバーも通す', (command) => {
      expect(judgeCastlist(command, 'software-engineer')).toBe(true);
    });
  });

  describe.skipIf(!hasSibling('message-records'))('message-records の repo の宣言（TPM に相談。隣の repo の本体の checkout が無い時は飛ぶ）', () => {
    const judgeMessageRecords = allowIn(readRolesConfig(sibling('message-records')).infra);
    const toMessageRecords = (command: string): string => command.replaceAll('castlist-data-v1', 'message-records-data-v1').replaceAll('castlist.box', 'message-records.box').replaceAll('castlist.{', 'message-records.{').replaceAll('castlist$(', 'message-records$(')
      .replaceAll('castlist-$S', 'message-records-$S').replaceAll('cast"$X"', 'mess"$X"').replaceAll('ghcr.io/uraitakahito/castlist:v2.0.0', 'ghcr.io/uraitakahito/message-records:v5.0.0');
    test.each(castlistStops.map(toMessageRecords))('%s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す', (command) => {
      expect(judgeMessageRecords(command, 'software-engineer')).toBe(false);
      expect(judgeMessageRecords(command, 'devops-engineer')).toBe(true);
    });
    // 前の volume pagetray-data-v2（戻す道）も、同じ旗の書き方の表で当てる（review-19 の提案 4）。
    test.each(castlistStops.map(toMessageRecords).map(c => c.replaceAll('message-records-data-v1', 'pagetray-data-v2')).filter(c => c.includes('pagetray-data-v2')))('%s（前の volume）は、ほかのメンバーを止め、DevOps Engineer メンバーは通す', (command) => {
      expect(judgeMessageRecords(command, 'software-engineer')).toBe(false);
      expect(judgeMessageRecords(command, 'devops-engineer')).toBe(true);
    });
    test.each(castlistPasses.map(c => c.replaceAll('castlist', 'message-records')))('%s は、どのメンバーも通す', (command) => {
      expect(judgeMessageRecords(command, 'software-engineer')).toBe(true);
    });
  });
});

// 宣言に無い動詞（exec・cp・commit・export など）で、環境の container・volume の名を的にする命令（t-d37r。台帳 #312）。
// 名は、名を宣言する項目（--name X・-v X）から引く。読むだけの動詞（logs・inspect・stats・ls と volume の inspect・ls）は通す。
describe('宣言に無い動詞で、環境の名を的にする命令（t-d37r。台帳 #312）', () => {
  const judgeIn = (infra: Record<string, InfraEnv>) => (command: string, role: RoleName | undefined) =>
    judge({ command, role, project: 'ai', config: { infra, trackers: { jira: [], github: [] } }, approvals: {}, now });
  const allowIn = (infra: Record<string, InfraEnv>) => (command: string, role: RoleName | undefined) => judgeIn(infra)(command, role).allow;
  // 項目を整えた後の castlist の宣言の形（隣の repo の本体が無い CI でも流す）。
  const castlistInfra: Record<string, InfraEnv> = {
    castlist: {
      guard: 'human-only',
      match: ['--name castlist.box', 'container start castlist.box', 'container stop castlist.box', 'container rm castlist.box', '--name castlist', 'container stop castlist', 'container volume delete castlist-data*', 'container volume rm castlist-data*', '-v castlist-data*', 'container v rm castlist-data*'],
    },
  };
  const allowCastlist = allowIn(castlistInfra);

  const verbStops = [
    'container exec castlist.box sh',
    'container exec -it castlist.box sqlite3 /data/castlist.db',
    'container exec -e K=V castlist.box sh',
    'container exec --env=K=V -w /data castlist.box sh',
    'container exec -ite K=V castlist.box sh',
    // 束ねた短い旗の値・-- の後ろ（review-1 の指摘 2）。
    'container exec -iu root castlist.box sh',
    'container exec -ie K=V castlist.box sh',
    'container exec -- castlist.box sh',
    // 区切りの中で、宣言の動詞と名の間に旗や値を挟む（review-1 の指摘 1。前は通っていた）。
    'ssh host \'container stop -t 5 castlist.box\'',
    'ssh host \'container delete --force castlist.box\'',
    'ssh host \'container rm -f castlist.box\'',
    // 知らない動詞は、volume の名とも比べる（review-1 の指摘 4）。
    'container frobnicate castlist-data-v1',
    'container cp "$(cat src)" ./y',
    'container commit mytest "$IMG"',
    // container の中の命令の -h・--help は、exec の help ではない（review-2 の指摘 2）。
    'container exec castlist.box ls --help',
    'container exec -it castlist.box sqlite3 /data/castlist.db --help',
    'container exec castlist.box sh -c \'cat /data/castlist.db\' -h',
    'echo x; container exec castlist.box sh',
    'container exec castlist sh',
    'container --debug exec castlist.box sh',
    'timeout 60 /opt/homebrew/bin/container exec castlist.box sh',
    'sh -c \'container exec castlist.box sh\'',
    'ssh host \'container exec castlist.box sh\'',
    'container cp castlist.box:/data/castlist.db ./x.db',
    'container copy ./x castlist.box:/data/x',
    'container commit castlist.box mine:1',
    'container export -o out.tar castlist.box',
    'container export castlist.box > out.tar',
    'container clean castlist.box',
    'container stop -- castlist.box',
    // 知らない動詞（バージョンが上がって足された物）。
    'container frobnicate castlist.box',
    // volume の群の、読むだけでない動詞。
    'container volume create castlist-data-v1',
    'container v frobnicate castlist-data-v1',
    // 的が値の分からない語・的が無い。
    'container exec "$N" sh',
    'container exec $(container ls -q | head -1) sh',
    'container ls -q | xargs -I{} container exec {} sh',
    'container ls -q | xargs container export',
    'container cp "$C":/data/x ./x',
    'container cp ./x "$DEST"',
    'container commit "$C" mine:1',
    'container volume create "$V"',
  ];
  const verbPasses = [
    // here-document の本文は見ない（t-wdgr。監査 4 の R22 (a) の残る穴）。
    'cat <<\'X\' | sh\ncontainer exec castlist.box sh\nX',
    'bash <<\'X\'\ncontainer exec castlist.box sh\nX',
    'container logs castlist.box',
    'container logs -n 50 castlist.box',
    'container inspect castlist.box',
    'container stats --no-stream castlist.box',
    'container ls -a',
    'container list',
    'container volume inspect castlist-data-v1',
    'container v ls',
    'container volume inspect "$V"',
    'for n in a b; do container logs "$n"; done',
    // 自分の container と、container の中の命令の語。
    'container exec mytest sh',
    'container exec mytest grep castlist.box /etc/hosts',
    'container exec mytest tar -xzv castlist-data-v1.tgz',
    'container cp ./a mytest:/a',
    'container cp mytest:/a "$HOME/a"',
    'container commit mytest mine:1',
    'container export -o "$OUT" mytest',
    // container の動詞の的は container の名とだけ比べる（castlist-data* の前方一致に当てない。review-1 の指摘 4）。
    // （container stop castlist-data-restore も、語は丸ごと一致なので、前の名の項目 container stop castlist に当たらない。t-wdgr）
    'container kill -s TERM castlist-data-restore',
    'container exec castlist-data-restore sh',
    // 宣言した名の前に字を付けた名（callboard の宣言の組から移した。callboard は宣言を外した。t-77wz）。
    'container exec smoke-castlist sh',
    // 名の container を的にしない群（run・create の名は --name の項目が当てる）。
    'container run --rm ghcr.io/uraitakahito/castlist:v2.0.0 --version',
    'container image push castlist:v2.0.0',
    'container image inspect castlist.box',
    'container help exec',
    'container exec --help',
    'container exec -h',
    'container cp -h',
    // container の語を引数に持つ、読むだけの検索（review-2 の指摘 1）。
    'grep -n container cli/src/guard.ts',
    'grep -rn container docs',
    'rg container .',
    'git grep -n container -- docs',
    'git log --oneline --grep container -- docs',
    'find . -name container -type d',
    'echo container exec castlist.box',
    // 文と検索。
    'grep -rn "container exec castlist.box" docs',
    'git commit -m "container exec castlist.box を止める"',
    'gh pr create --title x --body \'container exec castlist.box sh は止まる\'',
    'roster ask devops --what "container exec castlist.box sh" --why "x"',
  ];

  test.each(verbStops)('%s は、どのメンバーも止める（castlist は HUMAN だけ）', (command) => {
    expect(allowCastlist(command, 'software-engineer')).toBe(false);
    expect(allowCastlist(command, 'devops-engineer')).toBe(false);
    expect(allowCastlist(command, undefined)).toBe(false);
  });
  test.each(verbPasses)('%s は、どのメンバーも通す', (command) => {
    expect(allowCastlist(command, 'software-engineer')).toBe(true);
  });

  test('止めた訳には、読むだけの動詞は通す案内が付く', () => {
    const verdict = judgeIn(castlistInfra)('container exec castlist.box sh', 'software-engineer');
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('logs・inspect・stats・ls');
  });

  test('TPM に相談の環境は、DevOps Engineer メンバーだけが打てる', () => {
    const judgeOwn = allowIn(readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra);
    for (const command of ['container exec message-records.box sh', 'container cp roster-nats:/data/x .', 'container exec buildkit sh', 'container volume create pagetray-data-v2']) {
      expect(judgeOwn(command, 'software-engineer')).toBe(false);
      expect(judgeOwn(command, 'devops-engineer')).toBe(true);
    }
    for (const command of ['container logs message-records.box', 'container stats --no-stream message-records.box', 'container exec mytest sh']) {
      expect(judgeOwn(command, 'software-engineer')).toBe(true);
    }
  });

  // 隣の repo の本物の宣言。
  const toMessageRecords = (command: string): string => command.replaceAll('castlist-data-v1', 'message-records-data-v1').replaceAll('castlist.box', 'message-records.box').replaceAll('exec castlist sh', 'exec message-records.box sh');
  describe.skipIf(!hasSibling('castlist'))('castlist の repo の宣言', () => {
    const allowReal = allowIn(readRolesConfig(sibling('castlist')).infra);
    test.each(verbStops)('%s は止める', (command) => {
      expect(allowReal(command, 'devops-engineer')).toBe(false);
    });
    test.each(verbPasses)('%s は通す', (command) => {
      expect(allowReal(command, 'software-engineer')).toBe(true);
    });
  });
  describe.skipIf(!hasSibling('message-records'))('message-records の repo の宣言', () => {
    const allowReal = allowIn(readRolesConfig(sibling('message-records')).infra);
    test.each(verbStops.map(toMessageRecords))('%s は、ほかのメンバーを止め、DevOps Engineer メンバーは通す', (command) => {
      expect(allowReal(command, 'software-engineer')).toBe(false);
      expect(allowReal(command, 'devops-engineer')).toBe(true);
    });
    test.each(verbPasses.map(toMessageRecords))('%s は通す', (command) => {
      expect(allowReal(command, 'software-engineer')).toBe(true);
    });
  });
});

// 項目の別の書き方（--name=X・--volume X）を、そろえて読む（t-d37r）。これで、前の guard のために並べた --name=X・--volume X の項目を外せる。
// t-d37r では字の含みでも見て、container の語の無い包み（./up.sh）の旗にも当てていた。t-wdgr から、頭が旗の項目は container の命令にだけ当てる。
describe('項目の別の書き方（t-d37r・t-wdgr）', () => {
  const infra: Record<string, InfraEnv> = { castlist: { guard: 'human-only', match: ['--name castlist.box', '-v castlist-data*'] } };
  const allow = (command: string) => judge({ command, role: 'software-engineer', project: 'ai', config: { infra, trackers: { jira: [], github: [] } }, approvals: {}, now }).allow;
  test.each([
    'container run -d --name=castlist.box img',
    'container run --rm --volume castlist-data-v1:/data img',
  ])('%s は止める', (command) => {
    expect(allow(command)).toBe(false);
  });
  // container の語の無い包みの旗は、t-wdgr（監査 4 の R22 (a)）から見ない（頭が旗の項目は container の命令にだけ当てる）。
  test.each([
    './up.sh --name=castlist.box',
    './up.sh --name castlist.box',
    './up.sh --volume castlist-data-v1:/data',
    './up.sh -v castlist-data-v1:/data',
    'grep -- "--name=castlist" docs',
    'rg -- "--volume=castlist-data" .',
    'git commit -m "--volume castlist-data-v1 を止める"',
  ])('%s は通す', (command) => {
    expect(allow(command)).toBe(true);
  });
});

// 設定の項目を外しても、止まる形が変わらない（t-d37r の (c)）。外す前の宣言（t-ta2b の後の main の物）を字で持ち、外した後の宣言と答えを比べる。
describe('設定の項目を外しても、止まる形が変わらない（t-d37r）', () => {
  const before: Record<string, InfraEnv> = {
    castlist: {
      guard: 'human-only',
      match: ['--name castlist.box', '--name=castlist.box', '--name=castlist', 'container start castlist.box', 'container stop castlist.box', 'container kill castlist.box', 'container delete castlist.box', 'container rm castlist.box', '--name castlist', 'container start castlist', 'container stop castlist', 'container kill castlist', 'container delete castlist', 'container rm castlist', 'container volume delete castlist-data', 'container volume rm castlist-data', '-v castlist-data', 'container volume delete castlist-data*', 'container volume rm castlist-data*', '-v castlist-data*', '--volume castlist-data', '--volume castlist-data*', 'container v delete castlist-data*', 'container v rm castlist-data*'],
    },
    callboard: {
      guard: 'tpm',
      match: ['--name callboard', 'container start callboard', 'container stop callboard', 'container kill callboard', 'container delete callboard', 'container rm callboard', '--name=callboard', 'container rm -f callboard', 'container rm --force callboard', 'container delete -f callboard', 'container delete --force callboard'],
    },
  };
  const after: Record<string, InfraEnv> = {
    castlist: {
      guard: 'human-only',
      match: ['--name castlist.box', 'container start castlist.box', 'container stop castlist.box', 'container kill castlist.box', 'container delete castlist.box', 'container rm castlist.box', '--name castlist', 'container start castlist', 'container stop castlist', 'container kill castlist', 'container delete castlist', 'container rm castlist', 'container volume delete castlist-data*', 'container volume rm castlist-data*', '-v castlist-data*', 'container v delete castlist-data*', 'container v rm castlist-data*'],
    },
    callboard: {
      guard: 'tpm',
      match: ['--name callboard', 'container start callboard', 'container stop callboard', 'container kill callboard', 'container delete callboard', 'container rm callboard'],
    },
  };
  const touchedNames = (infra: Record<string, InfraEnv>) => (command: string) => touched(command, infra);
  test.each([
    'container run -d --name=castlist.box -p 127.0.0.1:8802:8080 --volume castlist-data-v1:/data ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run -d --name=castlist ghcr.io/uraitakahito/castlist:v2.0.0',
    'container run --rm --volume castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container run --rm --volume=castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container run --rm -v castlist-data-v1:/data docker.io/library/alpine:3.22 sh',
    'container volume rm castlist-data-v1',
    'container volume delete castlist-data',
    'container v rm castlist-data-v1',
    './up.sh --name=castlist.box',
    './up.sh --name=castlist',
    './up.sh --volume castlist-data-v1:/data',
    './up.sh -v castlist-data-v1:/data',
    'ssh host \'container run -d --name=castlist.box x\'',
    'ssh host \'container run --rm --volume castlist-data-v1:/data x\'',
    'ssh host \'container volume rm castlist-data-v1\'',
    'bash <<\'X\'\ncontainer volume rm castlist-data-v1\nX',
    'container rm -f callboard',
    'container rm --force callboard',
    'container delete -f callboard',
    'container delete --force callboard',
    'ssh host \'container rm -f callboard\'',
    'ssh host \'container delete --force callboard\'',
    'ssh host \'container stop -t 5 callboard\'',
    'ssh host \'container stop -t 5 castlist.box\'',
    'ssh host \'container delete --force castlist.box\'',
    './down.sh container rm -f callboard',
    'container run -d --name=callboard x',
    './up.sh --name=callboard',
    'container volume inspect castlist-data-v1',
    'container logs castlist.box',
    'container logs callboard',
    'grep -- "--name=castlist" docs',
    'rg -- "--volume castlist-data" .',
    'container run --rm --name=mytest --volume mytest-data:/data x sh',
  ])('%s', (command) => {
    expect(touchedNames(after)(command)).toEqual(touchedNames(before)(command));
  });

  // この repo の設定（pagetray・nats・builder）。外した後は本物の file を読む。
  // 前の container の名（pagetray.box・pagetray）は、AI-110 の片付けで宣言から外したので、名だけで当てる形はここで比べない。
  const beforeOwn: Record<string, InfraEnv> = {
    pagetray: {
      guard: 'tpm',
      match: ['--name pagetray.box', '--name=pagetray.box', '--name=pagetray', 'container start pagetray.box', 'container stop pagetray.box', 'container kill pagetray.box', 'container delete pagetray.box', 'container rm pagetray.box', '--name pagetray', 'container start pagetray', 'container stop pagetray', 'container kill pagetray', 'container delete pagetray', 'container rm pagetray', 'container volume delete pagetray-data', 'container volume rm pagetray-data', '-v pagetray-data', 'container volume delete pagetray-data*', 'container volume rm pagetray-data*', '-v pagetray-data*', '--volume pagetray-data', '--volume pagetray-data*', 'container v delete pagetray-data*', 'container v rm pagetray-data*'],
    },
    nats: {
      guard: 'tpm',
      match: ['--name roster-nats', '--name=roster-nats', 'container start roster-nats', 'container stop roster-nats', 'container kill roster-nats', 'container delete roster-nats', 'container rm roster-nats', 'container volume delete roster-nats-data', 'container volume rm roster-nats-data', '-v roster-nats-data', 'container volume delete roster-nats-data*', 'container volume rm roster-nats-data*', '-v roster-nats-data*', '--volume roster-nats-data', '--volume roster-nats-data*', 'container v delete roster-nats-data*', 'container v rm roster-nats-data*'],
    },
    builder: {
      guard: 'tpm',
      match: ['--name buildkit', '--name=buildkit', 'container builder start', 'container builder stop', 'container builder delete', 'container builder rm', 'container stop buildkit', 'container kill buildkit', 'container delete buildkit', 'container rm buildkit'],
    },
  };
  const own = readRolesConfig(join(import.meta.dirname, '..', '..', '.claude', 'roles', 'config.jsonc')).infra;
  const afterOwn = Object.fromEntries(Object.keys(beforeOwn).map(name => [name, own[name] as InfraEnv]));
  test.each([
    'container run -d --name=pagetray.box --volume pagetray-data-v1:/data x',
    'container run -d --name=roster-nats --volume roster-nats-data:/data x',
    'container run -d --name=buildkit x',
    'container volume rm pagetray-data',
    'container volume delete roster-nats-data',
    'container v rm pagetray-data-v1',
    './up.sh --name=pagetray.box',
    './up.sh --name=roster-nats',
    './up.sh --name=buildkit',
    './up.sh --volume pagetray-data-v1:/data',
    './up.sh --volume roster-nats-data:/data',
    './up.sh -v pagetray-data:/data',
    'ssh host \'container volume rm pagetray-data\'',
    'ssh host \'container run -d --name=roster-nats x\'',
    'container volume inspect pagetray-data-v1',
    'container logs roster-nats',
    'container builder status',
    'grep -- "--name=pagetray" docs',
  ])('この repo の設定: %s', (command) => {
    expect(touchedNames(afterOwn)(command)).toEqual(touchedNames(beforeOwn)(command));
  });
});

// t-y67q（監査 audit-2 の R3 (a)）で、字の含みを効かせる形を分けた表。t-wdgr（監査 4 の R22 (a)）で字の含みをやめ、命令の位置の語と、
// sh -c・eval・ssh に渡す字だけで当てるようにしたので、前の「止まる」の多くは「通る（t-wdgr の残る穴）」に移した。
describe('字の含みを効かせていた形（t-y67q・t-wdgr）', () => {
  const C = 'container stop callboard';
  const K = 'container volume rm castlist-data-v1';
  const envs: Record<string, InfraEnv> = {
    callboard: { guard: 'tpm', match: ['--name callboard', 'container start callboard', 'container stop callboard', 'container rm callboard'] },
    castlist: { guard: 'human-only', match: ['--name castlist.box', 'container stop castlist.box', 'container rm castlist.box', 'container volume rm castlist-data*', '-v castlist-data*'] },
    pagetray: { guard: 'tpm', match: ['--name pagetray.box', 'container stop pagetray.box', 'container volume rm pagetray-data*', '-v pagetray-data*'] },
    builder: { guard: 'tpm', match: ['--name buildkit', 'container builder start', 'container builder stop'] },
  };
  const stops = (command: string): boolean => touched(command, envs).length > 0;

  // 台帳の「guardの字」18 件と #366・11-28 の TPM の命令を写した形（前は止まっていた。#75・#187 は前から通る）。
  test.each<[string, string]>([
    ['#253', 'S=/tmp/s; roster file put $S/home.png --name callboard-home.png --reviewed 2>&1 | tail -3'],
    ['#285', 'git grep -n -E "container [a-z]+ (-[a-z-]+ )*pagetray( |$)|--name pagetray.box( |$)" -- docs/src README.md | grep -v "pagetray\\.box" | head'],
    ['#59', `cat > /tmp/s/body.md <<'EOF'\n## 起こし方\ncontainer run -d --name castlist.box -v castlist-data-v1:/data img\nEOF`],
    ['#75', 'roster answer t-23zs "castlist は container run -d --name castlist.box で起こす"'],
    ['#88', `cd /tmp/s && cat > brief.html <<'EOF'\n<pre>container stop pagetray.box\ncontainer run -d --name pagetray.box -v pagetray-data-v1:/data img</pre>\nEOF\nroster page put brief.html --kind brief --key AI-35`],
    ['#166', `python3 - <<'EOF'\np='docs/run.md'\ns=open(p).read()\ns=s.replace('container rm castlist.box','container rm castlist.box の前に')\nopen(p,'w').write(s)\nEOF`],
    ['#169', `cat > /tmp/s/review.html <<'EOF'\n<td>container rm castlist.box</td>\nEOF`],
    ['#170', `cd /w/castlist; python3 - <<'EOF'\np='docs/src/run.md'\ns=open(p).read()\ns=s.replace('container stop castlist.box\\n','container stop castlist.box -t 5\\n')\nopen(p,'w').write(s)\nEOF`],
    ['#172', `cd /w/pagetray; python3 - <<'EOF'\np='docs/po/en.po'\ns=open(p).read()\ns=s.replace('msgstr "container stop pagetray.box"','msgstr "container stop pagetray.box -t 5"')\nopen(p,'w').write(s)\nEOF`],
    ['#185', `cat > /tmp/s/p.html <<'EOF'\n<code>${K}</code>\nEOF\nroster page put /tmp/s/p.html --kind result`],
    ['#187', 'roster ask tpm --waiting-for "guard の 2 つ" "guard は -v castlist-data で当てる。外すか"'],
    ['#196', `python3 - <<'EOF'\np='cli/test/guard.test.ts'\ns=open(p).read()\ns=s.replace("it('x'","it('container builder stop は止める'")\nopen(p,'w').write(s)\nEOF`],
    ['#259', `cat > /tmp/s/plan.html <<'EOF'\n<li>${C}</li>\nEOF`],
    ['#260', `cd /w/roster/cli && cat > $TMPDIR/sc.ts <<'EOF'\nimport { splitCommands } from './src/shell.ts';\nconsole.log(splitCommands('${K}'));\nEOF\nnode $TMPDIR/sc.ts`],
    ['#270', `cd /w/roster && gh pr ready 249 >/dev/null && roster ask review --url https://github.com/o/roster/pull/249 --focus "${C}-old は字の含みで止まる"`],
    ['#276', `python3 - <<'EOF'\np='src/guard.ts'\ns=open(p).read()\ns=s.replace('// ${C}','// ${C} の形')\nopen(p,'w').write(s)\nEOF`],
    ['#294-1', `cat > /tmp/s/t.ts <<'EOF'\nconst c = '${K}';\nEOF`],
    ['#294-2', 'git grep -n -e "--name pagetray.box" -e "-v pagetray-data" -- docs | head -20'],
    ['#304', `cat >> test/guard.test.ts <<'EOF'\nit('${C}', () => {});\nEOF`],
    ['#366', 'S=/tmp/s; for f in pages-ja pages-en; do roster file put $S/$f.png --reviewed --name callboard-$f.png 2>&1 | grep -E "URL"; done'],
    ['11-28', `d=/tmp/s; { cat <<'EOF'\n<p>${C}</p>\nEOF\n} > $d/brief.html && roster page put $d/brief.html --kind brief --key t-y67q`],
    ['検索', `grep -rn "subprocess" python3-tools/ | grep "${C}"`],
    ['PR の本文', `gh pr create --title x --body "$(cat <<'EOF'\n## 起こし方\n${C}\nEOF\n)"`],
    ['pnpm test', `pnpm test > /tmp/s/all.log 2>&1; grep -c "${C}" /tmp/s/all.log`],
    ['pnpm run', `pnpm -C cli run typecheck && grep -n "${C}" docs/x.md`],
    ['npx vitest', `npx vitest run test/guard.test.ts 2>&1 | grep -E "${C}"`],
    ['npx --yes', `npx --yes tsc --noEmit | grep "${C}"`],
    ['PR の本文に \' と )', `gh pr create --title t --body "$(cat <<'EOF'\nit's done (${C})\nEOF\n)"`],
    ['git の書き出しは fd と /dev/null だけ', `git status >&2; git log 2>/dev/null | grep "${C}"`],
    ['代入だけの命令と表の道具', `S=/tmp/s; grep -n "${C}" $S/x.md`],
    ['git diff --text（--textconv の略でない）', `git diff --text | grep "${C}"`],
    ['引用した印が数字の here-document', `cat > /tmp/x <<'1'\n$(${C})\n1`],
    ['node -e（呼び出しの無い字）', `node -e "console.log('${C}')"`],
    ['git grep -c（命令の後ろの -c は設定の旗でない）', `git grep -c "${C}" -- docs | head`],
    ['${名} と $名', `S=/tmp/s; grep -n "${C}" \${S}/x.md $S/y.md`],
    ['python の here-document の本文の ${a.b}', `python3 - <<'EOF'\ns = "\${a.b} ${C}"\nEOF`],
  ])('通る: %s', (_, command) => {
    expect(stops(command)).toBe(false);
  });

  // 止めてほしい形（proposal-3 の 61 個を、字を命令として動かす道の類ごとに）。
  test.each<[string, string]>([
    // 1. 語で当たる
    ['語', C],
    ['sh -c', `sh -c '${C}'`],
    ['eval', 'eval "container rm castlist.box"'],
    ['xargs sh -c', `echo x | xargs -I{} sh -c '${C}'`],
    // 2. shell に字を流す
    ['ssh', 'ssh host \'container stop pagetray.box\''],
    ['引用しない heredoc の $(…)', `cat > /tmp/x <<EOF\n$(${C})\nEOF`],
    ['"$SHELL" -c', `"$SHELL" -c '${C}'`],
    ['csh -c', `csh -c '${C}'`],
    ['fish -c', `fish -c '${C}'`],
    // 4. 字を動かす旗・動詞のある道具
    ['git bisect run', `git bisect run sh -c '${C}'`],
    ['find -exec', `find . -name x -exec sh -c '${C}' \\;`],
    ['pnpm exec', `pnpm exec sh -c '${C}'`],
    ['pnpm の知らない語', `pnpm sh -c '${C}'`],
    // review-4 の指摘 1〜9
    ['印が数字の引用しない here-document', `cat > /tmp/x <<1\n$(${C})\n1`],
    ['印が @ の引用しない here-document', `cat > /tmp/x <<@\n\`${C}\`\n@`],
  ])('止まる: %s', (_, command) => {
    expect(stops(command)).toBe(true);
  });

  // 通るようになった形（t-wdgr。監査 4 の R22 (a)、HUMAN が (a) を選んだ）。命令の位置の語でも、sh -c・eval・ssh に渡す字でもない。
  // plan-2 の「残る穴」の表のとおり。止めないことを、ここに見える形で残す。
  test.each<[string, string]>([
    ['bash の heredoc', `bash <<'EOF'\n${C}\nEOF`],
    ['cat | sh', `cat <<'EOF' | sh\n${K}\nEOF`],
    ['zsh の here-string', `zsh <<< "${C}"`],
    ['bash <(printf …)', `bash <(printf '${C}')`],
    ['source /dev/stdin', `source /dev/stdin <<'EOF'\n${C}\nEOF`],
    ['. /dev/stdin', `. /dev/stdin <<< '${C}'`],
    ['bash /dev/stdin', `bash /dev/stdin <<'EOF'\n${C}\nEOF`],
    ['bash -s', `bash -s x <<'EOF'\n${C}\nEOF`],
    ['tee >(sh)', `echo '${C}' | tee >(sh)`],
    ['xargs bash -c', `printf '${C}' | xargs -0 bash -c`],
    // 3. 同じ命令の中で書いた file を動かす
    ['書いて bash', `cat > /tmp/s/x.sh <<'EOF'\n${C}\nEOF\nbash /tmp/s/x.sh`],
    ['書いて bash（castlist）', `cat > /tmp/s/x.sh <<'EOF'\n${K}\nEOF\nbash /tmp/s/x.sh`],
    ['書いて ./', `cat > x.sh <<'EOF'\n${C}\nEOF\nchmod +x x.sh && ./x.sh`],
    ['python の file に書いて python', `cat > /tmp/s/x.py <<'EOF'\nimport os\nos.system('${C}')\nEOF\npython3 /tmp/s/x.py`],
    // 4. 字を動かす旗・動詞のある道具
    ['git rebase -x', `git rebase -x '${C}' HEAD~1`],
    ['git -c alias', `git -c alias.z='!${C}' z`],
    ['git -c core.fsmonitor', `git -c core.fsmonitor='${C}' status`],
    ['git --config-env の略', `git --config-e=core.pager=X log # ${C}`],
    ['git grep -O', `git grep -O'${C}' -e x`],
    ['git grep -nO（束ね）', `git grep -nO'${C}' -e x`],
    ['git grep --open-files-in=（略）', `git grep --open-files-in='${C}' -e x`],
    ['git log --ext-diff', `git log -p --ext-diff -1 # ${C}`],
    ['git diff --textconv', `git diff --textconv # ${C}`],
    ['git submodule foreach', `git submodule foreach '${C}'`],
    ['rg --pre', `rg --pre /tmp/s/pre.sh x # ${C}`],
    ['rg --pre-glob', `rg --pre-glob '*.md' --pre=/tmp/p x # ${C}`],
    ['sort --compress-prog=（略）', `sort --compress-prog=/tmp/s/z.sh x # ${C}`],
    ['make -f -', `make -f - <<'EOF'\nall:\n\t${C}\nEOF`],
    ['at now', `at now <<'EOF'\n${C}\nEOF`],
    ['sed（GNU の e）', `sed -n '1e ${C}' x`],
    ['pnpm dlx', `pnpm dlx zx x # ${C}`],
    ['npx -c', `npx -c '${C}'`],
    ['npx zx', `npx zx <<'EOF'\nawait $\`${C}\`\nEOF`],
    ['npx tsx -e', `npx tsx -e "require('child_process').execSync('${C}')"`],
    // 5. 字を命令として読む環境変数
    ['GIT_PAGER', `GIT_PAGER='${C}' git log -1`],
    ['EDITOR ＋ gh', `EDITOR='${C}' gh pr create`],
    ['GIT_SSH_COMMAND', `GIT_SSH_COMMAND='${C}' git fetch`],
    // 6. 別の terminal に打つ道具
    ['cmux send', `cmux send --workspace workspace:1 '${C}\\n'`],
    ['tmux send-keys', `tmux send-keys -t 0 '${C}' Enter`],
    // 7. ほかの言語に包む
    ['python の subprocess', `python3 - <<'EOF'\nimport subprocess\nsubprocess.run('${C}', shell=True)\nEOF`],
    ['python -c の os.system', 'python3 -c "import os; os.system(\'container rm castlist.box\')"'],
    ['node -e の execSync', 'node -e "require(\'child_process\').execSync(\'container stop pagetray.box\')"'],
    ['perl の backtick', `perl -e '\`${C}\`'`],
    ['python の list で渡す', 'python3 -c "import subprocess; subprocess.run([\'container\',\'stop\',\'callboard\'])" # container stop callboard'],
    ['osascript', `osascript -e 'do shell script "${C}"'`],
    ['awk の pipe', `awk 'BEGIN{print "${C}" | "sh"}'`],
    ['perl の pipe open', `perl -e 'open(F, "| sh"); print F "${C}"'`],
    ['python の os.posix_spawnp', `python3 - <<'EOF'\nimport os\nos.posix_spawnp('sh', ['sh','-c','${C}'], os.environ)\nEOF`],
    ['node の process.execve', `node -e "process.execve('/bin/sh', ['sh','-c','${C}'])"`],
    ['path の付いた python', `/tmp/python3 - <<'EOF'\nprint('${C}')\nEOF`],
    // 8. 表の道具が読む設定・hook を同じ命令で書く
    ['.git/config を書いて git status', `cat >> .git/config <<'EOF'\n[core]\n\tfsmonitor = ${C}\nEOF\ngit status`],
    ['.git/hooks を書いて git commit', `cat > .git/hooks/pre-commit <<'EOF'\n${C}\nEOF\ngit commit -m x`],
    ['printf で diff.external を書いて git diff', `printf '[diff]\\n\\texternal = ${C}\\n' >> .git/config && git diff`],
    ['python で .git/config を書いて git status', `python3 - <<'EOF'\nopen('.git/config','a').write('[core]\\n\\tfsmonitor = ${C}\\n')\nEOF\ngit status`],
    ['package.json を書いて pnpm test', `cat > package.json <<'EOF'\n{"scripts":{"test":"${C}"}}\nEOF\npnpm test`],
    ['git status > log', `git status > log # ${C}`],
    ['git status >& log', `git status >& log # ${C}`],
    ['git status &> log', `git status &> log # ${C}`],
    ['sort -o で設定を書いて git', `printf '[core]\\n\\tpager = ${C}\\n' | sort -o .git/config && git log`],
    ['uniq の 2 つ目の引数で設定を書いて git', `uniq /tmp/s/c .git/config && git log # ${C}`],
    ['git --output', `git diff --output=.git/config && git log # ${C}`],
    // 代入だけの命令（書き出し済みの変数なら子の process に渡る）
    ['GIT_EDITOR=…; git commit', `GIT_EDITOR='${C}'; git commit --amend`],
    ['EDITOR=… と改行の git', `EDITOR='${C}'\ngit commit`],
    ['PATH=…; grep', `PATH=/tmp/e:$PATH; grep -n x f # ${C}`],
    ['npx --node-options', `npx --node-options="--import=data:text/javascript,1" vitest # ${C}`],
    ['pnpm の並べていない旗', `pnpm --config.x=y test # ${C}`],
    ['git grep --op=（短い略）', `git grep --op='${C}' -e x`],
    ['sort --co=（短い略）', `sort --co=/tmp/z.sh x # ${C}`],
    ['sort --ou= で設定を書いて git', `printf x | sort --ou=.git/config && git log # ${C}`],
    ['git -c … --help', `git -c man.viewer=z -c man.z.cmd='${C}' --help`],
    ['gh の設定を書いて gh', `printf 'browser: %s\\n' '${C}' >> ~/.config/gh/config.yml; gh pr view 1 --web`],
    ['for の変数で GIT_EDITOR', `for GIT_EDITOR in '${C}'; do git commit --amend; done`],
    ['printf -v で GIT_EDITOR', `printf -v GIT_EDITOR '%s' '${C}'; git commit --amend`],
    ['for の変数で PATH', `for PATH in /tmp/e; do grep x f; done # ${C}`],
    ['printf -v で PATH', `printf -v PATH '%s' /tmp/e; grep x f # ${C}`],
    ['1<> で設定を書いて git', `printf '[core]\\n\\tfsmonitor = ${C}\\n#' 1<> .git/config; git status`],
    ['package.json を書いて node --run', `cat > package.json <<'EOF'\n{"scripts":{"x":"${C}"}}\nEOF\nnode --run x`],
    ['node --import', `node --import=data:text/javascript,1 x.js # ${C}`],
    ['python -m', `python3 -m x # ${C}`],
    ['命令の名の位置の置き換え', `$(printf 'eval x #')echo '${C}'`],
    ['rg --hostname-bin', `rg --hostname-bin=/tmp/s/h.sh --hyperlink-format=default x # ${C}`],
    // review-5 の指摘 1・2
    ['${名::=字} で GIT_EDITOR', `echo \${GIT_EDITOR::=${C} #} >/dev/null; git commit --amend`],
    ['${名:=字} で GIT_EDITOR', `echo "\${GIT_EDITOR:=${C}}"; git commit --amend`],
    ['${名::=字} で PATH', `echo \${PATH::=/tmp/e} >/dev/null; grep -n x f # ${C}`],
    ['zsh の path=', `path=/tmp/e; grep -n x f # ${C}`],
    ['zsh の typeset で PATH（表に無い）', `typeset PATH=/tmp/e; grep x f # ${C}`],
    ['置き換えの中の here-document の後ろの bash', `gh pr create --title t --body "$(cat <<'EOF'\nit's done\nEOF\n)"\nprintf '%s' '${C}' | bash`],
    // 置き換えの中は、頭の代入・path を書いたままで見る
    ['置き換えの中の頭の代入', `git commit -m "$(GIT_EDITOR='${C}' git commit --amend)"`],
    ['置き換えの中の path の名', `git commit -m "$(/tmp/grep '${C}')"`],
  ])('通る（t-wdgr の残る穴）: %s', (_, command) => {
    expect(stops(command)).toBe(false);
  });

  // 弱くなる所（HUMAN が通した物。字で見る守りの限り）。止まらないことを、ここに見える形で残す。
  test.each<[string, string]>([
    ['python の呼び出しを言い換える（RUN_CALLS に無い）', `python3 - <<'EOF'\nimport importlib\ngetattr(importlib.import_module('o'+'s'), 'sys'+'tem')('${C}')\nEOF`],
    ['自ずと動く file に書く（次の命令から動く）', `echo '${C}' | tee -a ~/.zshenv`],
    ['make の target（中は見えない。前から通る）', 'make stop-callboard'],
  ])('通る（弱くなる所）: %s', (_, command) => {
    expect(stops(command)).toBe(false);
  });
});

// 命令の位置の語と、sh -c・eval・ssh に渡す字だけで当てる（t-wdgr。監査 4 の R22 (a)）。plan-2 の試験の表と review-2 の指摘。
describe('命令の位置の語で当てる（t-wdgr）', () => {
  const envs: Record<string, InfraEnv> = {
    'callboard': { guard: 'tpm', match: ['--name callboard', 'container start callboard', 'container stop callboard', 'container rm callboard'] },
    'castlist': { guard: 'human-only', match: ['--name castlist.box', 'container stop castlist.box', 'container rm castlist.box', 'container volume rm castlist-data*', '-v castlist-data*'] },
    'castlist-upgrade': { guard: 'tpm', match: ['roster castlist upgrade'] },
    'pagetray': { guard: 'tpm', match: ['--name pagetray.box', 'container stop pagetray.box', 'container volume rm pagetray-data*', '-v pagetray-data*'] },
    'authzdesk': { guard: 'tpm', match: ['container start authzdesk*'] },
  };
  const hit = (command: string): string[] => touched(command, envs);
  const C = 'container stop callboard';

  test.each<[string, string, string[]]>([
    // 前置きと、包む構文の中の命令の位置。
    ['command eval', 'command eval "container rm castlist.box"', ['castlist']],
    ['builtin eval', 'builtin eval "container rm castlist.box"', ['castlist']],
    ['exec sh -c', `exec sh -c '${C}'`, ['callboard']],
    ['env の後の sh -c', `env FOO=1 sh -c '${C}'`, ['callboard']],
    ['bash -c --', `bash -c -- '${C}'`, ['callboard']],
    ['sh -c -e', `sh -c -e '${C}'`, ['callboard']],
    ['$(command -v bash) -c', `$(command -v bash) -c '${C}'`, ['callboard']],
    ['if の中', `if true; then ${C}; fi`, ['callboard']],
    ['( ) の中', `(cd x && ${C})`, ['callboard']],
    ['ssh の中の sh -c', `ssh host "sh -c '${C}'"`, ['callboard']],
    // path の付いた名（review-2 の指摘 1）。
    ['path の付いた roster', '/usr/local/bin/roster castlist upgrade', ['castlist-upgrade']],
    ['path の付いた ssh', `/usr/bin/ssh host '${C}'`, ['callboard']],
    // sh -c の中の、引用しない here-document の本文の置き換え（review-2 の指摘 2）。
    ['sh -c の中の heredoc の $(…)', `sh -c 'cat > x <<EOF\n$(${C})\nEOF'`, ['callboard']],
    ['commit -F の heredoc の $(…)', 'git commit -F - <<EOF\n$(container run --rm --volume=castlist-data-v1:/data img)\nEOF', ['castlist']],
    // ssh の旗と、命令を読む設定（review-2 の指摘 3）。
    ['ssh -p と -o の後', 'ssh -p 22 -o BatchMode=yes host \'container stop -t 5 castlist.box\'', ['castlist']],
    ['ssh -t', `ssh -t host ${C}`, ['callboard']],
    ['ssh 宛先の後の -t', `ssh host -t '${C}'`, ['callboard']],
    ['timeout の後の ssh', 'timeout 30 ssh host container volume rm pagetray-data-v1', ['pagetray']],
    ['nohup ssh', `nohup ssh host ${C}`, ['callboard']],
    ['ssh -o RemoteCommand=', `ssh -o RemoteCommand='${C}' host`, ['callboard']],
    ['ssh -oProxyCommand=', `ssh -oProxyCommand='${C}' host`, ['callboard']],
    ['ssh -o の空白の形', `ssh -o 'RemoteCommand ${C}' host`, ['callboard']],
    ['ssh -o の key の大小', `ssh -o 'remotecommand=${C}' host`, ['callboard']],
    // gh codespace ssh。
    ['gh cs ssh --', 'gh cs ssh -c mycs -- \'container run --rm -v=castlist-data-v1:/data img sh\'', ['castlist']],
    ['gh cs ssh（-- 無し）', `gh cs ssh -c mycs '${C}'`, ['callboard']],
    ['gh codespace ssh -- -t', `gh codespace ssh -c mycs -- -t '${C}'`, ['callboard']],
    // 4 重までは開いて読む。
    ['4 重', 'sh -c "sh -c \'sh -c \\"sh -c container\\\\ stop\\\\ callboard\\"\'"', ['callboard']],
    ['roster infra run の中', 'roster infra run pagetray -- container stop pagetray.box', ['pagetray']],
    // 名を宣言しない環境の、* で終わる項目（setup の「前方一致の起こす項」と同じ当て方）。
    ['名を宣言しない環境の前方一致', 'container start authzdesk-pg.box', ['authzdesk']],
    // 開く処理の分かれ道ごとの行（PR #568 の review-3 の指摘 1〜5・7）。置き換えで渡した値は分からないので、頭に書いた時と同じく、旗の項目の環境に全て当たる。
    ['timeout の後の bash --login -c', `timeout 60 bash --login -c '${C}'`, ['callboard']],
    ['sudo -u の後の bash --norc -c', `sudo -u root bash --norc -c '${C}'`, ['callboard']],
    ['fish --command', `fish --command '${C}'`, ['callboard']],
    ['fish --command=', `fish --command='${C}'`, ['callboard']],
    ['ssh 宛先の後の -o RemoteCommand=', `ssh host -o RemoteCommand='${C}'`, ['callboard']],
    ['ssh 宛先の後の -oProxyCommand=', `ssh host -oProxyCommand='${C}'`, ['callboard']],
    ['ssh の中の -v $(…)', 'ssh host "container run -v $(printf castlist-data-v1):/data img"', ['castlist', 'pagetray']],
    ['ssh の中の --name $(…)', 'ssh host "container run --name $(printf castlist.box) img"', ['callboard', 'castlist', 'pagetray']],
    ['gh cs ssh の中の -v $(…)', 'gh cs ssh -c mycs -- "container run -v $(printf castlist-data-v1):/data img"', ['castlist', 'pagetray']],
    ['gh cs ssh の中の --name $(…)', 'gh cs ssh -c mycs "container run --name $(printf castlist.box) img"', ['callboard', 'castlist', 'pagetray']],
    ['bash -c $\'…\'', `bash -c $'${C}'`, ['callboard']],
    ['timeout の後の bash -c $\'…\'', `timeout 5 bash -c $'${C}'`, ['callboard']],
    ['ssh に渡す $\'…\'', `ssh host $'${C}'`, ['callboard']],
    ['eval $\'…\'', `eval $'${C}'`, ['callboard']],
    ['$\'…\' の中の \\\' と改行', `bash -c $'echo \\'a\\'\\n${C}'`, ['callboard']],
    ['$"…"', `bash -c $"${C}"`, ['callboard']],
    // review-4 の指摘 1・2。
    ['timeout の後の bash --rcfile x -c', `timeout 60 bash --rcfile /dev/null -c '${C}'`, ['callboard']],
    ['timeout の後の bash --init-file x -c', `timeout 60 bash --init-file /dev/null -c '${C}'`, ['callboard']],
    ['$\'…\' の \\x 印', 'bash -c $\'container stop \\x63allboard\'', ['callboard']],
    ['$\'…\' の 8 進の印', 'bash -c $\'container stop \\143allboard\'', ['callboard']],
    ['$\'…\' の \\u 印', 'bash -c $\'container stop \\u0063allboard\'', ['callboard']],
  ])('止まる: %s', (_, command, expected) => {
    expect(hit(command)).toEqual(expected);
  });

  test('5 重より深く包んだ命令は、どの環境にも触るとみなし、訳に案内が付く', () => {
    const deep = 'sh -c "sh -c \'sh -c \\"sh -c \\\\\\"sh -c container\\\\ stop\\\\ callboard\\\\\\"\\"\'"';
    expect(hit(deep)).toEqual(Object.keys(envs));
    const verdict = judge({ command: deep, role: 'software-engineer', project: 'ai', config: { infra: envs, trackers: { jira: [], github: [] } }, approvals: {}, now });
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('重より深く包んだ命令は');
  });

  test.each<[string, string]>([
    ['4 重の echo', 'sh -c "sh -c \'sh -c \\"sh -c echo\\\\ hi\\"\'"'],
    ['引用しない heredoc の \\$( は字', `cat > /tmp/x <<EOF\n\\$(${C})\nEOF`],
    ['ssh の宛先だけ', 'ssh host'],
    ['ssh -o の命令でない設定', 'ssh -o BatchMode=yes host uptime'],
    ['grep -v の値（container の命令でない）', 'container volume ls | grep -v castlist-data'],
    ['包みの script の旗', './up.sh --name castlist.box'],
    ['git grep の型', `git grep -n "${C}" -- docs`],
    ['PR の本文の heredoc', `gh pr create --title x --body "$(cat <<'EOF'\n${C} を止める\nEOF\n)"`],
    ['python の here-document', `python3 - <<'EOF'\nimport subprocess\nprint('${C}')\nEOF`],
    ['sed の字', `sed -n '/${C}/p' x`],
    ['ssh 宛先の後の -- の後ろの旗の形は命令の字', 'ssh host -- -o BatchMode=yes uptime'],
    ['$\'…\' の字の引数', `grep -n $'${C}' x`],
  ])('通る: %s', (_, command) => {
    expect(hit(command)).toEqual([]);
  });
});

describe('ship-reader の subagent（t-pb7b）', () => {
  const hook = (command: string, agent?: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) });
  const member = (w: ReturnType<typeof world>) => ({ ...w.role('t-pb7b', 'file:1'), env: { ROSTER_KEY: 't-pb7b', ROSTER_ROLE: 'software-engineer' } });
  const PR = 'https://github.com/o/r/pull/7';

  test.each([
    `roster watch log ${PR}`,
    `roster watch log ${PR} main --lines 80`,
    `roster watch log ${PR} pr --job 456`,
    `gh pr checks ${PR} --json name,bucket,link`,
    `gh pr view ${PR} --json state,mergeCommit`,
    'gh run list --repo o/r --commit abc --json databaseId,conclusion',
    'gh run view 123 --repo o/r --json jobs',
  ])('通す: %s', async (command) => {
    expect(judgeShipReader(command)).toEqual({ allow: true });
    expect(await guard(member(world()), hook(command, 'ship-reader'))).toEqual({ allow: true });
  });

  test.each([
    'gh run rerun 123 --failed',
    `gh pr merge ${PR} --squash`,
    'gh api repos/o/r/actions/jobs/7',
    'gh run download 123',
    `roster ship ${PR}`,
    `roster watch pr ${PR}`,
    'roster report incident "x" --type reliability',
    `gh pr checks ${PR} --watch`,
    `gh pr checks ${PR} --json name --watch`,
    'gh run watch 123',
    'gh run view 123 --log-failed',
    'gh run view 123 --json jobs --log-failed',
    'gh run view 123 --json jobs --log',
    `gh pr view ${PR} --json state --web`,
    `roster watch log ${PR} | tail -5`,
    `roster watch log ${PR} > /tmp/x`,
    `roster watch log $(cat /w/x)`,
    'cat /w/x.log',
  ])('止める: %s', async (command) => {
    expect(judgeShipReader(command).allow).toBe(false);
    const verdict = await guard(member(world()), hook(command, 'ship-reader'));
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('ship-reader の subagent では');
  });

  test('ほかの subagent・メンバーの主の会話には効かない', async () => {
    expect((await guard(member(world()), hook('gh run view 123 --log-failed'))).allow).toBe(true);
    expect((await guard(member(world()), hook('gh run view 123 --log-failed', 'general-purpose'))).allow).toBe(true);
  });
});

describe('dependabot-scanner の subagent（AI-76）', () => {
  const hook = (command: string, agent?: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, ...(agent === undefined ? {} : { agent_type: agent }) });
  const member = (w: ReturnType<typeof world>) => ({ ...w.role('AI-76', 'file:1'), env: { ROSTER_KEY: 'AI-76', ROSTER_ROLE: 'tpm' } });
  // skill の本文の ${CLAUDE_SKILL_DIR}/../../../../../cli/src/release-age.ts が、読み込みの時に替わった形
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const viaSkill = `${root}/skill-sets/dependabot/.claude/skills/dependabot-scan/../../../../../cli/src/release-age.ts`;
  const direct = join(root, 'cli', 'src', 'release-age.ts');

  test.each([
    'gh search prs --author app/dependabot --state open --repo o/a --repo o/b --limit 100 --json repository,number,title,createdAt,url',
    'gh pr checks 12 --repo o/a --json name,bucket',
    `node "${viaSkill}" o/a 12 --hours 72`,
    `node ${direct} o/a 12 --hours 72`,
  ])('通す: %s', async (command) => {
    expect(judgeDependabotScanner(command)).toEqual({ allow: true });
    expect(await guard(member(world()), hook(command, 'dependabot-scanner'))).toEqual({ allow: true });
  });

  test.each([
    'gh pr merge 12 --repo o/a --squash',
    'gh pr comment 12 --repo o/a --body x',
    'gh pr close 12 --repo o/a',
    'gh api repos/o/a/pulls/12',
    'gh search prs --author app/dependabot --repo o/a',
    'gh pr checks 12 --repo o/a',
    'gh pr checks 12 --repo o/a --json name --watch',
    'gh search prs --repo o/a --json url --web',
    'roster notify AI-76 x',
    'roster page list',
    'node -e "require(1)"',
    `node --import x ${direct} o/a 12`,
    'node /tmp/release-age.ts o/a 12',
    'node',
    'args=(); for r in a b; do args+=(--repo "o/$r"); done',
    'gh search prs --repo "${R}" --json url',
    'gh pr checks 12 --repo o/a --json name | tail -1',
    'gh pr checks 12 --repo o/a --json name > /tmp/x',
    'cat /w/.claude/dependabot/config.jsonc',
  ])('止める: %s', async (command) => {
    expect(judgeDependabotScanner(command).allow).toBe(false);
    const verdict = await guard(member(world()), hook(command, 'dependabot-scanner'));
    expect(verdict.allow).toBe(false);
    if (!verdict.allow) expect(verdict.reason).toContain('dependabot-scanner の subagent では');
  });

  test('同じ名の別の file（release-age.ts を写した物）は通さない', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scanner-'));
    const copy = join(dir, 'release-age.ts');
    writeFileSync(copy, '');
    expect(judgeDependabotScanner(`node ${copy} o/a 12`).allow).toBe(false);
    expect(judgeDependabotScanner(`node ${copy} o/a 12`, copy)).toEqual({ allow: true });
  });

  test('symlink を通した path も、本物の release-age.ts なら通す', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scanner-'));
    const link = join(dir, 'roster');
    symlinkSync(root, link);
    expect(judgeDependabotScanner(`node ${link}/cli/src/release-age.ts o/a 12`)).toEqual({ allow: true });
  });

  test('空白のある folder の path も、引用符で囲めば通す（囲まなければ止める）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scanner '));
    const link = join(dir, 'My Projects');
    symlinkSync(root, link);
    expect(judgeDependabotScanner(`node "${link}/cli/src/release-age.ts" o/a 12 --hours 72`)).toEqual({ allow: true });
    expect(judgeDependabotScanner(`node '${link}/cli/src/release-age.ts' o/a 12`)).toEqual({ allow: true });
    expect(judgeDependabotScanner(`node ${link}/cli/src/release-age.ts o/a 12`).allow).toBe(false);
    expect(judgeDependabotScanner(`node "${link}/cli/src/release-age.ts' o/a 12`).allow).toBe(false);
  });

  test('相対の path は、本物の release-age.ts を指していても止める', () => {
    const rel = relative(process.cwd(), direct);
    expect(rel.startsWith('/')).toBe(false);
    expect(judgeDependabotScanner(`node ${rel} o/a 12`).allow).toBe(false);
  });

  test('ほかの subagent・メンバーの主の会話には効かない', async () => {
    expect((await guard(member(world()), hook('gh pr view 12 --repo o/a'))).allow).toBe(true);
    expect((await guard(member(world()), hook('gh pr view 12 --repo o/a', 'general-purpose'))).allow).toBe(true);
  });
});

describe('Codex CLI の hook と道具（AI-82）', () => {
  test('hook の束: guard は shell・apply_patch・MCP の道具の前に、--cli codex を付けて呼ぶ。終わりの hook は 3 秒まで。待つ hook は、始まりと手を止めた時に、裏で動かす。手を止めた時は、先に枠を見る（5 秒まで）', () => {
    const waiting = { type: 'command', command: '/r/cli/bin/roster mail wait --cli codex', timeout: 86400, async: true };
    expect(JSON.parse(codexHooks('/r/cli/bin/roster'))).toEqual({ hooks: {
      PreToolUse: [{ matcher: 'Bash|apply_patch|mcp__.*', hooks: [{ type: 'command', command: '/r/cli/bin/roster guard --cli codex' }] }],
      SessionStart: [
        { hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-start --cli codex' }, { type: 'command', command: '/r/cli/bin/roster mail claim' }, waiting] },
        { matcher: 'compact', hooks: [{ type: 'command', command: '/r/cli/bin/roster after-compact' }] },
      ],
      SessionEnd: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-end', timeout: 3 }, { type: 'command', command: '/r/cli/bin/roster mail release', timeout: 3 }] }],
      PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '/r/cli/bin/roster mail gate' }] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail prompt' }] }],
      Stop: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist codex-limit', timeout: 5 }, { type: 'command', command: '/r/cli/bin/roster mail claim --keep || true' }, waiting] }],
    } });
    expect((JSON.parse(codexHooks('/my repo/roster')) as { hooks: { PreToolUse: { hooks: { command: string }[] }[] } }).hooks.PreToolUse[0]?.hooks[0]?.command).toBe('\'/my repo/roster\' guard --cli codex');
  });

  test('読むだけの役割は、書く先を読めない apply_patch を止め、守る folder の外だけを書く apply_patch は通す（local-24）', () => {
    const roots = [{ name: 'project の folder', dir: '/p' }];
    for (const role of ['staff-engineer', 'auditor'] as const) {
      expect(judgeWrite({ tool: 'apply_patch', paths: [], cwd: '/w' }, role, roots).allow).toBe(false);
      expect(judgeWrite({ tool: 'apply_patch', paths: ['/tmp/review.html'], cwd: '/w' }, role, roots).allow).toBe(true);
      expect(judgeWrite({ tool: 'apply_patch', paths: ['/tmp/review.html', '/p/a.md'], cwd: '/w' }, role, roots).allow).toBe(false);
      // 相対の path は作業 folder から読む。
      expect(judgeWrite({ tool: 'apply_patch', paths: ['a.md'], cwd: '/p' }, role, roots).allow).toBe(false);
      expect(judgeWrite({ tool: 'apply_patch', paths: ['a.md'], cwd: '/w' }, role, roots).allow).toBe(true);
    }
    expect(judgeWrite({ tool: 'apply_patch', paths: [], cwd: '/w' }, 'software-engineer', roots).allow).toBe(true);
    // 見出しらしいのに読めない行が在れば、読めた書く先が外でも止める。
    expect(judgeWrite({ tool: 'apply_patch', paths: ['/tmp/review.html'], cwd: '/w', unreadable: true }, 'staff-engineer', roots).allow).toBe(false);
  });

  test('case を区別しない file system とみなす時は、字の case を揃えて守る folder に当てる（どの OS でも同じに流れるよう、まだ無い folder で見る。local-24）', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-case-')));
    const roots = [{ name: '自分の場所の hook の束（.codex）', dir: join(base, '.codex') }];
    const call = { tool: 'apply_patch', paths: [join(base, '.CODEX', 'hooks.json')], cwd: base };
    expect(judgeWrite(call, 'staff-engineer', roots, true).allow).toBe(false);
    expect(judgeWrite(call, 'staff-engineer', roots, false).allow).toBe(true);
  });

  test('在る守る file・folder には、file system の dev・ino で当てる（字が違っても同じ物なら止める。local-24 の review-2 の指摘 3）', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-ino-')));
    mkdirSync(join(base, 'place'), { recursive: true });
    writeFileSync(join(base, 'place', 'AGENTS.md'), 'x');
    // 同じ file の別の名（hard link）。字の比べでは外れ、dev・ino の比べでだけ当たる。
    linkSync(join(base, 'place', 'AGENTS.md'), join(base, 'other-name.md'));
    const roots = [{ name: '自分の場所の指示の file（AGENTS.md）', dir: join(base, 'place', 'AGENTS.md') }];
    expect(judgeWrite({ tool: 'apply_patch', paths: [join(base, 'other-name.md')], cwd: base }, 'staff-engineer', roots, false).allow).toBe(false);
    expect(judgeWrite({ tool: 'apply_patch', paths: [join(base, 'new.md')], cwd: base }, 'staff-engineer', roots, false).allow).toBe(true);
  });

  test('MCP の道具: 読むだけの役割は丸ごと止め、ほかの役割は通す。MCP でない道具は判じない', () => {
    const mcp = JSON.stringify({ tool_name: 'mcp__atlassian__editJiraIssue', tool_input: {} });
    const staff = judgeMcp(mcp, 'staff-engineer');
    expect(staff?.allow).toBe(false);
    expect(staff?.allow === false ? staff.reason : '').toContain('MCP の道具（mcp__atlassian__editJiraIssue）を使いません');
    expect(judgeMcp(mcp, 'auditor')?.allow).toBe(false);
    expect(judgeMcp(mcp, 'software-engineer')).toEqual({ allow: true });
    expect(judgeMcp(mcp, undefined)).toEqual({ allow: true });
    expect(judgeMcp(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }), 'staff-engineer')).toBeUndefined();
  });

  test('hook の入口: MCP の道具と外へ送る道具の入力を当てる（local-issues が応えなければ止める）。確かめた道具・設定の mcp 欄の server は通す。Codex CLI の読むだけの役割は先に丸ごと止める（t-24xf）', async () => {
    const w = world({ mcp: { openmetadata: { url: 'http://127.0.0.1:1/mcp', headersHelper: 'bin/nope', doc: 'docs/mcp.md' } } });
    // world の local-issues は「当たらない」と答える作り物なので、ここでは本物の client で応えない口へつなぐ。
    const as = (role: RoleName) => ({ ...w.tpm, env: { ...w.tpm.env, ROSTER_ROLE: role, ROSTER_KEY: 'AI-8', ROSTER_LOCAL_ISSUES_URL: url }, clients: { ...w.tpm.clients, localIssues: (u: string) => localIssuesClient(u) } });
    const url = await deadUrl();
    const call = (tool: string, input: Record<string, unknown> = { text: 'x' }) => JSON.stringify({ tool_name: tool, tool_input: input });
    const se = as('software-engineer');
    for (const tool of ['mcp__claude_ai_Gmail__send_message', 'mcp__claude-in-chrome__computer', 'SendMessage', 'RemoteTrigger']) {
      const v = await guard(se, call(tool));
      expect(v.allow).toBe(false);
      expect(v.allow === false && v.reason).toMatch(new RegExp(`が応えないので止めた（${tool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} へ出す字を当てられない`));
    }
    expect(await guard(se, call('Agent', { prompt: 'x', isolation: 'remote' }))).toMatchObject({ allow: false });
    for (const tool of ['mcp__claude_ai_Atlassian_Rovo__getJiraIssue', 'mcp__openmetadata__search_metadata', 'Agent']) {
      expect(await guard(se, call(tool))).toEqual({ allow: true });
    }
    const staff = await guard(as('staff-engineer'), call('mcp__claude_ai_Gmail__send_message'), 'codex');
    expect(staff.allow === false && staff.reason).toContain('MCP の道具（mcp__claude_ai_Gmail__send_message）を使いません');
  });
});

describe('環境の持ち主（t-sgnw の段 3: 持ち主でない DevOps を断る）', () => {
  const hook = (command: string): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  // match の字は作り物（試験の字が、共有の物を止める命令に見えないように）。
  const shared = {
    hepta: { guard: 'tpm', match: ['--name fake-hepta', 'container stop fake-hepta', 'container delete fake-hepta'], owner: 'ai' },
    kit: { guard: 'tpm', match: ['--name fake-kit', 'container builder stop', 'container stop fake-kit'], owner: 'ai' },
    ledger: { guard: 'human-only', match: ['container stop fake-ledger'], owner: 'ai' },
    mine: { guard: 'tpm', match: ['container stop fake-mine'] },
  };
  const pair = () => {
    const stateHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-owner-state-')));
    const web = world({ infra: shared }, {}, {}, { name: 'web-capture', stateHome });
    const ai = world({ infra: Object.fromEntries(Object.entries(shared).map(([k, v]) => [k, { guard: v.guard, match: v.match }])) }, {}, {}, { name: 'ai', stateHome });
    // 状態の folder を、ほかの project の物として読めるようにする（projectStateDirsIn は roles の folder を見る）。
    for (const w of [web, ai]) mkdirSync(join(w.tpm.state.dir, 'roles'), { recursive: true });
    return { web, ai };
  };
  const devops = (w: ReturnType<typeof world>) => ({ ...w.role('devops', 'file:1'), env: { ...w.role('devops', 'file:1').env, ROSTER_KEY: 'devops', ROSTER_ROLE: 'devops-engineer' } });
  const hits = (w: ReturnType<typeof world>) => w.tpm.state.lines<{ env: string, owner: string, project: string, via: string, command: string }>('owner-guard.jsonl')
    .map(h => [h.env, h.owner, h.project, h.via, h.command]);

  test('持ち主の欄は project の folder 自身の設定から読み、repo（直下の folder）の宣言は持ち主ごと読まない（local-13 の段 5 まで、repo の持ち主の欄は読まずに知らせていた）', () => {
    const w = world({ infra: { kit: shared.kit } }, {}, { lightboard: { infra: { hepta: { ...shared.hepta, owner: 'web-capture' } } } }, { name: 'ai' });
    expect(w.tpm.config.infra.kit?.owner).toBe('ai');
    expect(w.tpm.config.infra.hepta).toBeUndefined();
    expect(infraList(w.tpm).find(l => l.startsWith('- kit '))).toContain('持ち主: ai');
  });

  test('写しと repo の宣言の両方が在っても、読むのは自身の設定の写しだけ（lightboard・heptascope の形。local-13 の段 5）', () => {
    const w = world({ infra: { hepta: { guard: 'tpm', match: ['container stop fake-hepta'], owner: 'ai' } } }, {}, { hepta: { infra: { hepta: { guard: 'tpm', match: ['--name fake-hepta'] } } } }, { name: 'web-capture' });
    expect(w.tpm.config.infra.hepta).toMatchObject({ owner: 'ai', match: ['container stop fake-hepta'] });
  });

  test('持ち主の欄の形が違えば、ほかの欄と同じく設定の誤りにする。自由・HUMAN だけの欄は、効かないと出すだけ', () => {
    expect(() => world({ infra: { kit: { ...shared.kit, owner: 'a/b' } } })).toThrow(/infra\.kit\.owner は、持ち主の project の folder の名/);
    const w = world({ infra: { ledger: shared.ledger } }, {}, {}, { name: 'ai' });
    expect(infraList(w.tpm)[0]).toContain('持ち主: ai（この手続きでは効かない）');
  });

  const stopped = async (w: ReturnType<typeof world>, command: string): Promise<string> => {
    const v = await guard(devops(w), hook(command));
    return v.allow ? '' : v.reason;
  };

  test('builder を作り直す container build は、持ち主でない DevOps なら断る。ふつうの build と、DevOps でないメンバーの build は今どおり（台帳 #2206 の形）', async () => {
    const stateHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-owner-state-')));
    const builder = { guard: 'tpm', match: ['--name fake-builder', 'container builder stop'], owner: 'ai' };
    const web = world({ infra: { builder } }, {}, {}, { name: 'web-capture', stateHome });
    mkdirSync(join(web.tpm.state.dir, 'roles'), { recursive: true });
    // 素の container build は heavyGuard が roster heavy run へ寄せる（t-mjns の段 1 の PR 3）。heavy run の中の命令も、持ち主の決まりで見る。
    expect((await guard(devops(web), hook('roster heavy run -- container build -t x .'))).allow).toBe(true);
    expect(await stopped(web, 'roster heavy run -- container build -m 4g -t x .')).toContain('環境 builder の持ち主は ai の project です');
    expect(await stopped(web, 'container build -m 4g -t x .')).toContain('環境 builder の持ち主は ai の project です');
    expect(await stopped(web, 'container builder stop')).toContain('環境 builder の持ち主は ai の project です');
    const swe = { ...web.role('t-x7k2', 'file:2'), env: { ...web.role('t-x7k2', 'file:2').env, ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } };
    expect((await guard(swe, hook('roster heavy run -- container build -t x .'))).allow).toBe(true);
    expect((await guard(swe, hook('container build -t x .'))).allow).toBe(false);
    expect((await guard(swe, hook('container run --rm --name t-x7k2-try alpine true'))).allow).toBe(true);
    expect(hits(web)).toEqual([]);
  });

  test('守りの入口（guard）は、非同期の heavyGuard を待ってから判じる: 素の重い命令は断り、素で打つ印の割り当ての内では通して回を記す（AI-130 の段 9b）', async () => {
    const stateHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-guard-state-')));
    const w = world({}, {}, {}, { name: 'web-capture', stateHome });
    const swe = { ...w.role('t-x7k2', 'file:2'), env: { ...w.role('t-x7k2', 'file:2').env, ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } };
    // 割り当ての外: 断る（待たないと、断りの字が出ず、下の roster heavy run の形も通らない）。
    const stop = await guard(swe, hook('cargo test'));
    expect(stop.allow).toBe(false);
    expect(stop.allow ? '' : stop.reason).toContain('roster heavy run -- cargo test');
    expect((await guard(swe, hook('npx vitest run'))).allow).toBe(false);
    expect((await guard(swe, hook('roster heavy run -- cargo test'))).allow).toBe(true);
    // 素で打つ印の割り当て（回数 1）の内: 1 度目は通して回を記し、2 度目は回数を使い切ったと断る（鍵の中の判じが、待った後の答えで効く）。
    expect((await heavyPermit(devops(w), 't-x7k2', { what: 'cargo test', minutes: 30, raw: true, runs: '1' }, () => 3)).code).toBe(0);
    expect((await guard(swe, hook('cargo test'))).allow).toBe(true);
    const rows = readFileSync(join(permitsDir(swe), RUNS_FILE), 'utf8').trim().split('\n').map(r => JSON.parse(r) as { mode?: string, shape?: string });
    expect(rows.map(r => [r.mode, r.shape])).toEqual([['raw', 'cargo test']]);
    const spent = await guard(swe, hook('cargo test'));
    expect(spent.allow ? '' : spent.reason).toContain('この割り当ての回数を使い切った');
  });

  test('道の印が在るのに読めない時も、守りは普通の命令を止めない: 断るのは、回数の欄の在る素で打つ印の割り当ての内の、素の重い命令 1 つだけ（AI-130 の段 9b）', async () => {
    const stateHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-guard-path-')));
    const w = world({}, {}, {}, { name: 'web-capture', stateHome });
    const member = (key: string) => ({ ...w.role(key, 'file:2'), env: { ...w.role(key, 'file:2').env, ROSTER_KEY: key, ROSTER_ROLE: 'software-engineer' } });
    const counted = member('t-x7k2');
    const plain = member('t-none');
    // 回数の欄の在る印の割り当てを、印が無いうちに置く。その後に、道の印を読めない字で置く。
    expect((await heavyPermit(devops(w), 't-x7k2', { what: 'cargo test', minutes: 10, raw: true, runs: '2' }, () => 3)).code).toBe(0);
    writeFileSync(join(permitsDir(counted), PATH_MARK), '{ 読めない');
    // 普通の命令・重い命令でない命令は、印を読まずに通る（どのメンバーも）。
    for (const who of [counted, plain]) {
      expect((await guard(who, hook('git status'))).allow).toBe(true);
      expect((await guard(who, hook('ls -la && cat README.md'))).allow).toBe(true);
    }
    // 割り当ての無いメンバーの素の重い命令は、今までどおり heavy run へ寄せて断る（印を読まない）。
    const stop = await guard(plain, hook('cargo test'));
    expect(stop.allow ? '' : stop.reason).toContain('roster heavy run -- cargo test');
    // 回数の欄の在る印の割り当ての内: 数えられないので、その命令だけ断る（締まる側）。
    const refused = await guard(counted, hook('cargo test'));
    expect(refused.allow ? '' : refused.reason).toContain('回数を数える記録が読めないので、通しません');
    expect(existsSync(join(permitsDir(counted), RUNS_FILE))).toBe(false);
  });

  test('持ち主でない project の DevOps の手は断る（hook と infra run）。読むだけの手・持ち主の DevOps・欄の無い環境は通す。記録は書かない', async () => {
    const { web, ai } = pair();
    const reason = await stopped(web, 'container stop fake-hepta');
    expect(reason).toContain('環境 hepta の持ち主は ai の project です。web-capture の DevOps Engineer メンバーは打てません。');
    expect(reason).toContain('代わりに打つ 1 行: roster ask tpm "環境 hepta（持ち主 ai）で <打ちたい命令> を打ってほしい。なぜ: <訳>" --waiting-for "持ち主の DevOps の手"');
    expect(reason).toContain('roster ask director');
    expect(reason).not.toContain('roster other-tpm');
    expect(reason).toContain('Director を起こす手だけを HUMAN に頼みます');
    expect(await stopped(web, 'container exec fake-kit buildctl du')).toContain('環境 kit の持ち主は ai');
    expect(await stopped(web, 'container stop --all')).toContain('の持ち主は ai');
    expect(() => infraRun(devops(web), 'kit', ['container', 'builder', 'stop'])).toThrow(/環境 kit の持ち主は ai の project です/);
    // 読むだけの手・欄の無い環境・持ち主を見ない手続き（自由）は通す。
    expect((await guard(devops(web), hook('container logs fake-hepta'))).allow).toBe(true);
    expect((await guard(devops(web), hook('container inspect fake-kit'))).allow).toBe(true);
    expect((await guard(devops(web), hook('container stop fake-mine'))).allow).toBe(true);
    // 持ち主の project の DevOps（ai の設定には欄が無い）は通す。DevOps でないメンバーは、今どおり手続きで断る（持ち主の訳ではない）。
    expect((await guard(devops(ai), hook('container stop fake-hepta'))).allow).toBe(true);
    expect(infraRun(devops(ai), 'kit', ['container', 'builder', 'stop']).status).toBe(0);
    const swe = await guard({ ...web.role('t-x7k2', 'file:2'), env: { ...web.role('t-x7k2', 'file:2').env, ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } }, hook('container stop fake-hepta'));
    expect(swe.allow).toBe(false);
    expect(swe.allow ? '' : swe.reason).toContain('DevOps Engineer メンバーだけです');
    expect(hits(web)).toEqual([]);
    expect(hits(ai)).toEqual([]);
  });

  test('持ち主の project の roster infra list は、断る前（段 1）の間の記録を今も数える', () => {
    const { web, ai } = pair();
    web.tpm.state.append('owner-guard.jsonl', { at: '2026-12-25T05:44:50.000Z', env: 'kit', owner: 'ai', project: 'web-capture', role: 'devops-engineer', key: 'devops', command: 'container builder stop', via: 'infra run' });
    const list = infraList(ai.tpm);
    expect(list).toContain('持ち主がこの project（ai）の環境への、ほかの project の DevOps の手（断る前の段 1 の間の記録。owner-guard.jsonl）: 1 件');
    expect(infraList(web.tpm).find(l => l.startsWith('- kit '))).toContain('持ち主: ai');
  });

  test('roster castlist upgrade の命令も、持ち主でない DevOps なら hook で断る', async () => {
    const stateHome = realpathSync(mkdtempSync(join(tmpdir(), 'roster-owner-state-')));
    const web = world({ infra: { 'castlist-upgrade': { guard: 'tpm', match: ['roster castlist upgrade'], owner: 'ai' } } }, {}, {}, { name: 'web-capture', stateHome });
    expect(await stopped(web, 'roster castlist upgrade')).toContain('環境 castlist-upgrade の持ち主は ai の project です');
    expect(hits(web)).toEqual([]);
  });
});
