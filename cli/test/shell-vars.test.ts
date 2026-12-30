import { describe, expect, test } from 'vitest';
import { addedLines, isShellScript, shellVarLine, shellVarLines } from '../src/shell-vars.ts';

// roster push の組み込みの確かめ shell-var-boundary の当て方（local-16）。push に組んだ形は push.test.ts で実の git で見る。
describe('当てる行（shellVarLine）', () => {
  test('変数のすぐ後に全角の字が続く形に当たる（今回直した形）', () => {
    for (const l of ['echo "取った: $ref（予備の $src から）"', '  ng "$name: $got（決まりは $want）"', 'echo "${failed[*]}（launchctl print $prefix… で）"', 'echo "NG: $1（終了 $code・出力 $out）"', 'x=$var、y']) {
      expect(shellVarLine(l), l).toBe(true);
    }
  });

  test('${var}・数字 1 字の引数・\\$var・空白や ASCII が続く形・注の行には当たらない', () => {
    for (const l of ['echo "取った: ${ref}（予備の $src から）"', 'echo "NG: $1（終了）"', 'echo "\\$ref（"', 'echo "$ref から"', 'echo "$ref:（"', '# 注: $ref（ は止まる', '    # 前に空白のある注 $ref（', 'echo "全角の字だけ（）"']) {
      expect(shellVarLine(l), l).toBe(false);
    }
  });
});

describe('shell の script と読むか（isShellScript）', () => {
  test('名が .sh・.bash で終わるか、1 行目が shell の shebang', () => {
    expect(isShellScript('ci/x.sh', undefined)).toBe(true);
    expect(isShellScript('lib/x.bash', undefined)).toBe(true);
    for (const s of ['#!/bin/bash', '#!/bin/sh', '#!/usr/bin/env bash', '#!/usr/bin/env -S bash -eu', '#! /bin/bash -e']) expect(isShellScript('bin/tool', s), s).toBe(true);
  });

  test('ほかの言語の file は読まない', () => {
    for (const s of ['#!/usr/bin/env perl', '#!/usr/bin/env node', '#!/usr/bin/env zsh', '#!/usr/bin/python3', 'const x = 1']) expect(isShellScript('bin/tool', s), s).toBe(false);
    expect(isShellScript('cli/src/x.ts', undefined)).toBe(false);
    expect(isShellScript('.github/workflows/ci.yml', undefined)).toBe(false);
  });
});

describe('差分の足した行（addedLines）', () => {
  test('file ごとに、push する commit の行の番号つきで読む。「++ 」で始まる足した行を頭の行と取り違えない', () => {
    const diff = [
      'diff --git a/ci/a.sh b/ci/a.sh',
      'index 1..2 100755',
      '--- a/ci/a.sh',
      '+++ b/ci/a.sh',
      '@@ -3,0 +4,2 @@ x',
      '+echo "$a（"',
      '+++ x',
      '@@ -9 +11 @@',
      '-old',
      '+new',
      'diff --git a/gone.sh b/gone.sh',
      'deleted file mode 100644',
      '--- a/gone.sh',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-echo "$b（"',
      'diff --git "a/q\\"t.sh" "b/q\\"t.sh"',
      'new file mode 100644',
      '--- /dev/null',
      '+++ "b/q\\"t.sh"',
      '@@ -0,0 +1 @@',
      '+echo "$c（"',
      'diff --git a/sp ace.sh b/sp ace.sh',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/sp ace.sh\t',
      '@@ -0,0 +1 @@',
      '+echo "$d（"',
    ].join('\n');
    expect(addedLines(diff)).toEqual([
      { path: 'ci/a.sh', line: 4, text: 'echo "$a（"' },
      { path: 'ci/a.sh', line: 5, text: '++ x' },
      { path: 'ci/a.sh', line: 11, text: 'new' },
      { path: 'q"t.sh', line: 1, text: 'echo "$c（"' },
      { path: 'sp ace.sh', line: 1, text: 'echo "$d（"' },
    ]);
  });
});

test('当たった時の字に、file:行 と直し方（${var} で囲む）を出す', () => {
  const out = shellVarLines([{ path: 'ci/pull-image.sh', line: 121, text: '    echo "取った: $ref（予備の $src から）"' }]).join('\n');
  expect(out).toContain('ci/pull-image.sh:121: echo "取った: $ref（予備の $src から）"');
  expect(out).toContain('${var} で囲む');
});
