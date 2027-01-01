// 外へ出す字の当ての、命令を動かす folder の読み（outbound-dirs.ts。local-86）。folder は作り物の path（在るかは見ない）。
import { describe, expect, test } from 'vitest';
import { dirCommands, type DirEnv, expandWord } from '../src/outbound-dirs.ts';

const env: DirEnv = { home: '/h' };
/** 外へ出しうる命令ごとの folder（読めなければ undefined）。 */
const dirs = (command: string, cwd = '/ai', given: DirEnv = env): (string[] | undefined)[] => dirCommands(command, cwd, given).map(c => c.dirs);

describe('語を開く', () => {
  test('~・$HOME・${NAME}・知った変数', () => {
    const vars = new Map([['w', ['a', 'b']], ['P', ['/p']]]);
    expect(expandWord('~/x', vars, '/h')).toEqual(['/h/x']);
    expect(expandWord('~', vars, '/h')).toEqual(['/h']);
    expect(expandWord('$HOME/x', vars, '/h')).toEqual(['/h/x']);
    expect(expandWord('${P}/$w/i', vars, '/h')).toEqual(['/p/a/i', '/p/b/i']);
  });

  test('読めない物（知らない変数・~user・置き換え・glob・{a,b}・ほかの形の $）', () => {
    const vars = new Map<string, string[] | undefined>([['u', undefined], ['s', ['a b']]]);
    for (const w of ['$x/y', '~other/x', '\u0000', 'a\u0000b', '*/x', 'a?', '{a,b}', '${x%%y}', '$1', '$u', '$s', '=ls']) expect(expandWord(w, vars, '/h'), w).toBeUndefined();
    expect(expandWord('~/x', vars, undefined)).toBeUndefined();
  });
});

describe('cd と git -C を追う', () => {
  test('台帳 #3160・#3196: cd ~/… && git commit', () => {
    expect(dirs('cd ~/projects/az-worktrees/local-3-docs && git add a && git commit -q -F - <<\'EOF\'\nlocal-3 x\nEOF')).toEqual([['/h/projects/az-worktrees/local-3-docs'], ['/h/projects/az-worktrees/local-3-docs']]);
  });

  test('台帳 #3212: for の中で代入した変数の git -C $d', () => {
    const c = 'cd ~/projects; for w in ai/x-worktrees y-worktrees; do d=$HOME/projects/$w/local-3-h3b; git -C $d commit -q -m "local-3: x" 2>&1 | tail -2; echo "$w $(git -C $d log --oneline -1)"; done';
    expect(dirs(c)[0]).toEqual(['/h/projects/ai/x-worktrees/local-3-h3b', '/h/projects/y-worktrees/local-3-h3b']);
  });

  test('台帳 #2832: 前の代入と for の値の cd $P/$w/…', () => {
    const c = 'P=/p; for w in a b/c; do cd $P/$w/local-3-impl; files=$(git diff --name-only); git add $files; git commit -q -F - <<EOF\nlocal-3 x\nEOF\ndone';
    expect(dirs(c).at(-1)).toEqual(['/p/a/local-3-impl', '/p/b/c/local-3-impl']);
  });

  test('字で書いた path・相対・-C を重ねる・cd だけ', () => {
    expect(dirs('cd /w && git -C r commit -m x')).toEqual([['/w/r']]);
    expect(dirs('cd w; cd ../v; git commit -m x')).toEqual([['/ai/v']]);
    expect(dirs('cd; git commit -m x')).toEqual([['/h']]);
    expect(dirs('git -C /a -C b commit -m x')).toEqual([['/a/b']]);
    expect(dirs('cd -P -- /w && git commit -m x')).toEqual([['/w']]);
  });

  test('読めない先は読めない（置き換え・知らない変数・cd -・pushd・popd・zsh の cd old new）', () => {
    for (const c of ['cd "$(git rev-parse --show-toplevel)" && git commit -m x', 'cd $X && git commit -m x', 'git -C "$d" commit -m x', 'cd - && git commit -m x', 'popd; git commit -m x', 'pushd; git commit -m x', 'cd a b; git commit -m x', 'cd ~u/x; git commit -m x']) {
      const got = dirs(c);
      expect(got.length, c).toBeGreaterThan(0);
      expect(got.at(-1), c).toBeUndefined();
    }
    // 後から字で書いた path へ cd すれば、また読める。
    expect(dirs('cd $X; cd /w; git commit -m x')).toEqual([['/w']]);
  });

  test('subshell と置き換えの中の cd は、外に効かない', () => {
    expect(dirs('(cd /a && git commit -m x); git commit -m y', '/co')).toEqual([['/a'], ['/co']]);
    expect(dirs('echo $(cd /a; git log); git commit -m y', '/co').at(-1)).toEqual(['/co']);
    expect(dirs('sh -c \'cd /a && git commit -m x\'; git commit -m y', '/co')).toEqual([['/a'], ['/co']]);
    expect(dirs('{ cd /a; }; git commit -m y', '/co')).toEqual([['/a']]);
  });

  test('pipe と & の中の cd・代入は、後ろを読めない', () => {
    expect(dirs('cd /a | cat; git commit -m x', '/co')).toEqual([undefined]);
    expect(dirs('true | cd /a; git commit -m x', '/co')).toEqual([undefined]);
    expect(dirs('cd /a & git commit -m x', '/co')).toEqual([undefined]);
    expect(dirs('cd /a &>/dev/null && git commit -m x', '/co')).toEqual([['/a']]);
    expect(dirs('d=/a | cat; git -C $d commit -m x', '/co')).toEqual([undefined]);
  });

  test('if の後は、入る前の物もありうる。else の枝は then を通らずに来る', () => {
    expect(dirs('if test -d /a; then cd /a; fi; git commit -m x', '/co')).toEqual([['/co', '/a']]);
    expect(dirs('if true; then cd /a; else git commit -m x; fi', '/co')).toEqual([['/co', '/a']]);
  });

  test('loop の中: 相対の cd は読めない・命令は前の回の終わりの物もありうる・自分を読む代入は読めない', () => {
    expect(dirs('for w in a b; do cd $w; git commit -m x; done', '/co')).toEqual([undefined]);
    expect(dirs('for w in a b; do git commit -m x; cd /z/$w; done', '/co')).toEqual([['/co', '/z/a', '/z/b']]);
    expect(dirs('d=/a; for w in x y; do d=$d/$w; git -C $d commit -m x; done', '/co')).toEqual([undefined]);
    expect(dirs('while read l; do git -C $l commit -m x; done < list', '/co')).toEqual([undefined]);
    expect(dirs('for w in *; do git -C /a/$w commit -m x; done', '/co')).toEqual([undefined]);
    // 後で値を替える変数は、前の回の終わりの値もありうる。
    expect(dirs('d=/a; for w in x; do git -C $d commit -m x; d=/b; done', '/co')).toEqual([['/a', '/b']]);
  });

  test('review-1 の 1: loop の中の cd $d・続く代入は、前の回の終わりの値でも読む', () => {
    expect(dirs('d=/h/roster; for w in x y; do cd $d; git commit -m x; d=/h/company; done', '/co')).toEqual([['/h/roster', '/h/company']]);
    expect(dirs('d=/a; for w in 1 2 3; do cd $d; git commit -m x; e=$d; d=/b; d=$e; d=/c; done', '/co')).toEqual([['/a', '/c']]);
    expect(dirs('d=/a; e=/b; for w in 1 2 3; do cd $d; git commit -m x; d=$e; e=/c; done', '/co')).toEqual([['/a', '/b', '/c']]);
    expect(dirs('d=/a; while true; do git -C $d commit -m x; d=/b; done', '/co')).toEqual([['/a', '/b']]);
    // 入れ子の loop も、外の回の終わりの物で読む。
    expect(dirs('d=/a; for x in 1; do for y in 2; do git -C $d commit -m x; done; d=/b; done', '/co')).toEqual([['/a', '/b']]);
  });

  test('review-1 の 2: 続く括りに、前の括りの cd を漏らさない', () => {
    for (const c of ['(cd /h/roster); (git commit -m x)', '(cd /h/roster) && (git commit -m x)', '(cd /h/roster)\n(git commit -m x)', '(cd /h/roster); ( (git commit -m x) )', 'echo "$(cd /h/roster)$(git commit -m x)"']) {
      expect(dirs(c, '/h/company'), c).toEqual([['/h/company']]);
    }
  });

  test('review-1 の 3・4・8: || の後ろ・関数の定義・pipe と & に渡した { }', () => {
    expect(dirs('cd /h/company || cd /h/roster; git commit -m x', '/co')).toEqual([['/h/company', '/h/roster']]);
    expect(dirs('d=/a; true || d=/b; git -C $d commit -m x', '/co')).toEqual([['/a', '/b']]);
    expect(dirs('f() { cd /h/roster; }; git commit -m x', '/co')).toEqual([undefined]);
    expect(dirs('function f { cd /h/roster; }; git commit -m x', '/co')).toEqual([undefined]);
    expect(dirs('diff <(git show x) y; cd /a; git commit -m x', '/co').at(-1)).toEqual(['/a']);
    expect(dirs('{ cd /h/roster; } | cat; git commit -m x', '/co')).toEqual([['/co']]);
    expect(dirs('{ cd /h/roster; } & git commit -m x', '/co')).toEqual([['/co']]);
    expect(dirs('for w in a; do cd /h/roster; done | cat; git commit -m x', '/co')).toEqual([['/co']]);
  });

  test('review-1 の 9: env・export・代入の GIT_DIR は、後の git を読めない。commit の文の字は見ない', () => {
    for (const c of ['env GIT_DIR=/c/.git git commit -m x', 'export GIT_DIR=/c/.git; git commit -m x', 'GIT_DIR=/c/.git; export GIT_DIR; git commit -m x', 'sh -c \'GIT_DIR=/c/.git git commit -m x\'']) {
      expect(dirs(`cd /a; ${c}`), c).toEqual([undefined]);
    }
    expect(dirs('cd /a; git commit -m "GIT_DIR=/c/.git"')).toEqual([['/a']]);
    expect(dirs('cd /a; git commit -m x', '/co', { home: '/h', gitDir: true })).toEqual([undefined]);
  });

  test('review-2: case の (a)・&& の後ろ・break・pipe の右の組・gh の GIT_DIR', () => {
    expect(dirs('case x in (a) cd /h/company;; (b) cd /h/roster;; esac; git commit -m x')).toEqual([undefined]);
    // && の後ろの cd は、同じ並びの中では通った物と読み、並びの後は通らなかった物もありうる。
    expect(dirs('test -n "$X" && cd /h/roster; git commit -m x')).toEqual([['/ai', '/h/roster']]);
    expect(dirs('test -d /a && cd /a && git commit -m x')).toEqual([['/a']]);
    expect(dirs('true && d=/b; git -C $d commit -m x')).toEqual([undefined]);
    expect(dirs('d=/a; true && d=/b; git -C $d commit -m x')).toEqual([['/a', '/b']]);
    // 前が cd なら、後ろの cd は前の cd が通れば通る（いつもの形を止めない）。
    expect(dirs('cd /a && cd b; git commit -m x')).toEqual([['/a/b']]);
    expect(dirs('cd ~/w && git add a && git commit -m x; git log')).toEqual([['/h/w'], ['/h/w'], ['/h/w']]);
    expect(dirs('for w in 1; do cd /h/company; break; cd /h/roster; done; git commit -m x')).toEqual([undefined]);
    expect(dirs('cat | { true; cd /h/roster; }; git commit -m x')).toEqual([['/ai', '/h/roster']]);
    expect(dirs('export GIT_DIR=/c/.git; gh pr create --body x')).toEqual([undefined]);
    expect(dirs('cd /a; gh pr create --body "GIT_DIR=/c/.git"')).toEqual([['/a']]);
  });

  test('変数を書き替える命令・source・case・--git-dir・GIT_DIR・CDPATH', () => {
    expect(dirs('d=/a; read d; git -C $d commit -m x')).toEqual([undefined]);
    expect(dirs('d=/a; declare -n d=e; git -C $d commit -m x')).toEqual([undefined]);
    expect(dirs('export d=/a; git -C $d commit -m x')).toEqual([['/a']]);
    expect(dirs('d=/a; d+=/b; git -C $d commit -m x')).toEqual([undefined]);
    expect(dirs('d=(/a /b); git -C $d commit -m x').at(-1)).toBeUndefined();
    expect(dirs('d=; git -C $d commit -m x')).toEqual([undefined]);
    expect(dirs('cd /a; source x.sh; git commit -m x')).toEqual([undefined]);
    expect(dirs('case $x in a) cd /a;; esac; git commit -m x')).toEqual([undefined]);
    expect(dirs('cd /a && git --git-dir=/c/.git commit -m x')).toEqual([undefined]);
    expect(dirs('cd /a && GIT_DIR=/c/.git git commit -m x')).toEqual([undefined]);
    expect(dirs('cd a && git commit -m x', '/co', { home: '/h', cdpath: '/p' })).toEqual([undefined]);
    expect(dirs('cd /a && git commit -m x', '/co', { home: '/h', cdpath: '/p' })).toEqual([['/a']]);
  });

  test('一時の代入・前置きの語・eval', () => {
    expect(dirs('cd /a && X=1 git commit -m x')).toEqual([['/a']]);
    expect(dirs('cd /a && timeout 60 gh pr create --body x')).toEqual([['/a']]);
    expect(dirs('eval "cd /a"; git commit -m x', '/co')).toEqual([['/a']]);
    expect(dirs('command cd /a; builtin cd b; git commit -m x', '/co')).toEqual([['/a/b']]);
  });
});
