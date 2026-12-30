// guard が素で打った重い命令を止める（t-mjns の段 1 の PR 3。plan-3 の 6）。命令の単純な命令のどれかが型の表（heavy-kind.ts）に当たれば、
// roster heavy run で打つよう止める（命令が枠・短い物・load・本数を見て流し、数を残す）。自分の Key の始まった枠に「素で打つ」印が在れば通し、
// 流した記録に mode raw の始めの行を書く。I/O（許しの記録・repo の設定）を読むので、I/O を持たない judge には入れない（commands/infra.ts の guard() から呼ぶ）。
// 当てるのは名簿の Key を持つメンバー（subagent の中・Codex CLI のメンバーも同じ hook）。Key の無い terminal（TPM メンバー・CEO）は heavy run が数えられないので止めない。
// ROSTER_RAW=1 では外れない（メンバーが自分で外す旗は作らない。逃げ道は DevOps の印の枠）。
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type { Context } from './context.ts';
import type { Verdict } from './guard.ts';
import { walkPrefix } from './guard.ts';
import { repoScripts } from './heavy-config.ts';
import { readRun, type RunKind, runKindOf, shellScriptOf } from './heavy-kind.ts';
import { appendRun, type RunStart } from './heavy-runs.ts';
import { permitOpen, permitsDir, permitStarted, readPermits } from './heavy.ts';
import { keyOf, roleOf } from './self.ts';
import { scanCommand, SHELLS, shellQuote, splitCommandsMarked, SUBSTITUTED } from './shell.ts';

/** `sh -c` の中を開く深さの上限。 */
const MAX_DEPTH = 4;

/** 単純な命令の語（印を外した物）。頭の sh -c・bash -lc の中も開く（ssh の先の字は手元で流れないので開かない）。 */
function commandsOf(command: string, depth = 0): string[][] {
  // 頭を整えない形（scanCommand。頭の代入を残す）を先に見る（止めの訳に代入を写すため）。頭を整えた形（eval・頭の sh -c を開く）も続けて見る。
  const marked = [...scanCommand(command, true).marked, ...splitCommandsMarked(command, true)];
  const plain = marked.map(words => words.map(w => w.replaceAll(SUBSTITUTED, '')));
  const out: string[][] = [...plain];
  if (depth >= MAX_DEPTH) return out;
  for (const words of plain) {
    const { at } = walkPrefix(words);
    const script = shellScriptOf(words.slice(at));
    if (script !== undefined) out.push(...commandsOf(script, depth + 1));
  }
  return out;
}

/** cwd から上へ辿って、最初に `.git`（folder か file）の在る folder（git の根）。無ければ cwd。git を起こさない（Bash の命令ごとに呼ぶため）。 */
export function worktreeOf(cwd: string, exists: (path: string) => boolean = existsSync): string {
  for (let at = resolve(cwd); ; at = dirname(at)) {
    if (exists(join(at, '.git'))) return at;
    if (dirname(at) === at) return resolve(cwd);
  }
}

/** script らしい命令か（設定の heavy.scripts を読むのは、この時だけ）。 */
function mayBeScript(words: string[]): boolean {
  const { at } = walkPrefix(words);
  const name = words[at] ?? '';
  return name.includes('/') || name.endsWith('.sh') || SHELLS.has(basename(name));
}

/** 素で打った命令の、型に当たる初めの単純な命令（種と語）。当たらなければ undefined。 */
export function heavyIn(command: string, cwd: string, scripts: () => string[]): { kind: RunKind, words: string[] } | undefined {
  for (const words of commandsOf(command)) {
    const kind = runKindOf(words) ?? (mayBeScript(words) ? runKindOf(words, scripts(), cwd) : undefined);
    if (kind !== undefined) return { kind, words };
  }
  return undefined;
}

/**
 * guard の素の重い命令の止め。通すなら undefined を返す（ほかの決まりへ続ける）。止めるなら止める判じ。
 * 「素で打つ」印の枠の内なら通し、記録に mode raw の始めの行を書く（書けなくても通す。流れている回にも長さの元にも使わない行）。
 */
export function heavyGuard(ctx: Context, command: string, cwd: string): Verdict | undefined {
  const key = keyOf(ctx.env);
  if (key === undefined) return undefined;
  const worktree = worktreeOf(cwd);
  const hit = heavyIn(command, cwd, () => {
    try {
      return repoScripts(worktree).map(p => resolve(worktree, p));
    }
    catch {
      // 設定の heavy の欄が読めない時は、並べた script を見ない（ほかの命令は止める。設定の誤りは heavy run が断って知らせる）。
      return [];
    }
  });
  if (hit === undefined) return undefined;
  const now = ctx.now();
  const dir = permitsDir(ctx);
  const raw = (() => {
    try {
      return readPermits(dir).permits.find(p => p.key === key && p.raw === true && permitStarted(p, now) && permitOpen(p, now));
    }
    catch {
      return undefined;
    }
  })();
  if (raw !== undefined) {
    const role = roleOf(ctx.env);
    const start: RunStart = {
      type: 'start',
      id: randomUUID(),
      at: now.toISOString(),
      project: basename(ctx.project),
      key,
      ...(role === undefined ? {} : { role }),
      kind: hit.kind,
      command: command.slice(0, 300),
      worktree,
      dir: relative(worktree, cwd) || '.',
      shape: readRun(hit.words).words.slice(walkPrefix(hit.words).at).join(' '),
      print: '',
      load: 0,
      mode: 'raw',
      slot: raw.from,
    };
    try {
      appendRun(dir, ctx.now, start);
    }
    catch {
      // 記録が書けなくても、印の枠の内は通す（逃げ道なので、記録の誤りで止めない）。
    }
    return undefined;
  }
  // 頭の代入は roster heavy run の前に出す（heavy run の後ろに置くと命令の名に読まれる。heavy run も受けるが、打ち方は前に揃える）。
  // timeout・env などの前置きは外す（heavy run の中では流さない形）。review-11 の指摘 2。
  const { at } = walkPrefix(hit.words);
  const assigns = hit.words.slice(0, at).filter(w => /^[A-Za-z_]\w*=/.test(w));
  const what = [...(assigns.length === 0 ? [] : [`${assigns.map(shellQuote).join(' ')} `]), `roster heavy run -- ${hit.words.slice(at).map(shellQuote).join(' ')}`].join('');
  const here = scanCommand(command, true).marked.length > 1 ? '（cd などの前の命令は、別に打ってから同じ folder で）' : '';
  return {
    allow: false,
    reason: `重い命令（${hit.kind}）を素で打たずに、${what} で打ってください${here}（命令が許しの枠・短い物の線・load・ほかの同じ種の本数を見てから流し、流した数を残します。待つことがあるので、1 分を越えうる時は Bash の run_in_background で）。命令が落ちて流せない時は roster ask devops で頼み、DevOps Engineer メンバーが「素で打つ」印の枠を置きます（protocol.md の「roster を動かす環境の負荷」）。`,
  };
}
