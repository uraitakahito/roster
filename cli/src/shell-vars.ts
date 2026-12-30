/**
 * roster push の組み込みの確かめ `shell-var-boundary`（local-16。Director の決め: 案 B）。
 *
 * shell の script で、変数のすぐ後に ASCII でない字が続く形（`$var（`）を、push する commit が足した行から探す。
 * macOS の bash 3.2 は、UTF-8 の locale で、全角の字の頭の byte（`（` の 0xEF・`、` の 0xE3 など）まで変数の名に読み
 * （macOS の libc の isalnum が英数字と返す）、`set -u` の下で `unbound variable` で止まる。EXIT の trap があると終了コード 0 で終わる。
 * CI の Linux（glibc）では止まらないので、PR の CI では気づけない。`${var}（` と囲めば、どちらでも止まらない。
 *
 * 見るのは、名が .sh・.bash で終わる file と、push する commit の file の 1 行目が shell の shebang の file だけ。
 * 前の空白を除いて `#` で始まる行（注）は見ない（展開する heredoc の中の `#` で始まる行も見落とすが、まれなので受ける）。
 * 単引用の中（`'$var（'`）は展開されないが当たる。そこも `${var}` と書いて害は無いので、逃げ道は作らない。
 */
import type { Context } from './context.ts';

/** 確かめの名（出力と記録に出す）。 */
export const SHELL_VAR_CHECK = 'shell-var-boundary';

const SHELL_NAME = /\.(sh|bash)$/;
/** `#!/bin/bash`・`#!/bin/sh`・`#!/usr/bin/env bash`・`#!/usr/bin/env -S bash -eu` など。 */
const SHEBANG = /^#!\s*(\S*\/)?(env\s+(-\S+\s+)*)?(ba)?sh\b/;
/** `$` と名（英字か _ で始まる）のすぐ後に ASCII でない字。`${var}`・`$1`・`\$var` には当たらない。 */
const HIT = /(?<!\\)\$[A-Za-z_][A-Za-z0-9_]*(?=\P{ASCII})/u;

/** 当たった行 1 つ（line は push する commit の file の行の番号）。 */
export interface ShellVarHit {
  path: string
  line: number
  text: string
}

/** 当てた結果（ok = 当たり無し・hits = 当たった行・error = 差分を読めない）。 */
export type ShellVarScan =
  | { kind: 'ok' }
  | { kind: 'hits', hits: ShellVarHit[] }
  | { kind: 'error', reason: string };

/** 行が当たるか（注の行は当てない）。 */
export function shellVarLine(text: string): boolean {
  return !text.trimStart().startsWith('#') && HIT.test(text);
}

/** file を shell の script と読むか（名か、1 行目の shebang で）。 */
export function isShellScript(path: string, firstLine: string | undefined): boolean {
  return SHELL_NAME.test(path) || (firstLine !== undefined && SHEBANG.test(firstLine));
}

/** `git diff -U0` の出力から、file ごとの足した行（push する commit の行の番号つき）を読む。 */
export function addedLines(diff: string): ShellVarHit[] {
  const out: ShellVarHit[] = [];
  let path: string | undefined;
  let inHunk = false;
  let next = 0;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) {
      path = undefined;
      inHunk = false;
      continue;
    }
    if (!inHunk) {
      // 頭の行（--- a/x・+++ b/x）。足した行の字が「++ 」で始まっても、hunk の中なので取り違えない。
      // 空白を含む path は引用されず、後ろに TAB が付く（review-10 の指摘 1）。
      if (l.startsWith('+++ ')) path = l === '+++ /dev/null' ? undefined : unquote(l.slice(4).replace(/\t$/, '')).replace(/^b\//, '');
      if (!l.startsWith('@@ ')) continue;
    }
    if (l.startsWith('@@ ')) {
      inHunk = true;
      next = Number(/\+(\d+)/.exec(l)?.[1] ?? '0');
      continue;
    }
    if (l.startsWith('+')) {
      if (path !== undefined) out.push({ path, line: next, text: l.slice(1) });
      next++;
    }
    else if (l.startsWith(' ')) next++;
  }
  return out;
}

/** git が引用した path（"b/x y"）を戻す（core.quotePath=false で打つので、8 進の逃がしは無い）。 */
function unquote(p: string): string {
  return p.startsWith('"') && p.endsWith('"') ? p.slice(1, -1).replace(/\\(["\\])/g, '$1') : p;
}

/**
 * push する commit（sha）が base から足した行を当てる。base が undefined なら空の木と比べる（初めの push）。
 * 差分は base と sha の 2 つの木の差なので、当たる commit の上に直しの commit を重ねれば通る（review-7 の指摘 1）。
 */
export function scanShellVars(ctx: Pick<Context, 'exec'>, root: string, base: string | undefined, sha: string): ShellVarScan {
  // 初めの push は、その repo の空の木と比べる（SHA-1 と SHA-256 で値が違うので、git に作らせる。書き込まない）。
  let from = base;
  if (from === undefined) {
    const e = ctx.exec('git', ['hash-object', '-t', 'tree', '/dev/null'], { cwd: root });
    if (e.status !== 0) return { kind: 'error', reason: `空の木を取れない（${e.stderr.trim().split('\n')[0] ?? ''}）` };
    from = e.stdout.trim();
  }
  // 頭の a/・b/ は旗で決める（使う人の diff.noprefix・mnemonicPrefix に依らない。review-10 の提案 2）。
  const d = ctx.exec('git', ['-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/', '--find-renames', '-U0', from, sha], { cwd: root });
  if (d.status !== 0) return { kind: 'error', reason: `git diff が落ちた（${d.stderr.trim().split('\n')[0] ?? ''}）` };
  const candidates = addedLines(d.stdout).filter(h => shellVarLine(h.text));
  if (candidates.length === 0) return { kind: 'ok' };
  const shell = new Map<string, boolean>();
  const isShell = (path: string): boolean => {
    let v = shell.get(path);
    if (v === undefined) {
      const shown = SHELL_NAME.test(path) ? undefined : ctx.exec('git', ['cat-file', '-p', `${sha}:${path}`], { cwd: root });
      v = isShellScript(path, shown?.status === 0 ? shown.stdout.split('\n')[0] : undefined);
      shell.set(path, v);
    }
    return v;
  };
  const hits = candidates.filter(h => isShell(h.path));
  return hits.length === 0 ? { kind: 'ok' } : { kind: 'hits', hits };
}

/** 当たった時の出力の行（file:行・その行・直し方）。 */
export function shellVarLines(hits: ShellVarHit[]): string[] {
  return [
    `--- ${SHELL_VAR_CHECK}（組み込み）: shell の script の足した行に、変数のすぐ後に ASCII でない字が続く形が ${hits.length} か所ある`,
    ...hits.map(h => `${h.path}:${h.line}: ${h.text.trim()}`),
    '直し方: 変数を ${var} で囲む（例: "$ref（…" → "${ref}（…"）。macOS の bash 3.2 は UTF-8 の locale で全角の字の頭の byte まで変数の名に読み、set -u で unbound variable で止まる（EXIT の trap があると 0 で終わる）。CI の Linux では止まらないので、ここで止める',
  ];
}
