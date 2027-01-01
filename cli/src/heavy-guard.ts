// guard が素で打った重い命令を止める（t-mjns の段 1 の PR 3。plan-3 の 6）。命令の単純な命令のどれかが型の表（heavy-kind.ts）に当たれば、
// roster heavy run で打つよう止める（命令が枠・短い物・load・本数を見て流し、数を残す）。自分の Key の始まった枠に「素で打つ」印が在れば通し、
// 流した記録に mode raw の始めの行を書く。I/O（割り当ての記録・repo の設定）を読むので、I/O を持たない judge には入れない（commands/infra.ts の guard() から呼ぶ）。
// 当てるのは名簿の Key を持つメンバー（subagent の中・Codex CLI のメンバーも同じ hook）。Key の無い terminal（TPM メンバー・HUMAN）は heavy run が数えられないので止めない。
// ROSTER_RAW=1 では外れない（メンバーが自分で外す旗は作らない。逃げ道は DevOps の印の割り当て）。
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import type { Context } from './context.ts';
import type { Verdict } from './guard.ts';
import { walkPrefix } from './guard.ts';
import { repoScripts } from './heavy-config.ts';
import { isTrunkServe, readRun, type RunKind, runKindOf, shellScriptOf, TRUNK_SERVE_REASON } from './heavy-kind.ts';
import { type RunStart, slotUse, spentOf } from './heavy-runs.ts';
import { permitOpen, permitsDir, permitStarted } from './heavy.ts';
import { keyOf, roleOf } from './self.ts';
import { scanCommand, SHELLS, shellQuote, splitCommandsMarked, SUBSTITUTED } from './shell.ts';
import { recordsFor, recordsOf } from './heavy-records.ts';

/** `sh -c` の中を開く深さの上限。 */
const MAX_DEPTH = 4;

/**
 * 単純な命令の語（印を外した物）の 2 つの並び。頭を整えない形（scanCommand。頭の代入を残す）と、頭を整えた形（eval・頭の sh -c を開く）。
 * どちらも命令の列を全て並べた物なので、同じ命令が両方に出る（回を数える時は、並びごとに数えて多い方を取る）。
 * 頭の sh -c・bash -lc の中も開く（ssh の先の字は手元で流れないので開かない）。
 */
function commandLists(command: string, depth = 0): [string[][], string[][]] {
  const plain = (marked: string[][]): string[][] => marked.map(words => words.map(w => w.replaceAll(SUBSTITUTED, '')));
  const lists: [string[][], string[][]] = [plain(scanCommand(command, true).marked), plain(splitCommandsMarked(command, true))];
  if (depth >= MAX_DEPTH) return lists;
  // 中の命令は、同じ側の並びだけを足す（両方を足すと、同じ命令を 1 つの並びに 2 度数える）。
  return lists.map((list, side) => {
    const out = [...list];
    for (const words of list) {
      const { at } = walkPrefix(words);
      const script = shellScriptOf(words.slice(at));
      if (script !== undefined) out.push(...commandLists(script, depth + 1)[side] ?? []);
    }
    return out;
  }) as [string[][], string[][]];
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

/** 型に当たった単純な命令（種と語）。serve は素の trunk serve（型の表に無いが guard が止める。素で打つ印の割り当てでは種 cargo で通す。local-5）。 */
export interface HeavyHit { kind: RunKind, words: string[], serve?: true }

/**
 * 素で打った命令の、型に当たる単純な命令を全て（t-mjns 段 2。review-14 の指摘 2）。hits は頭を整えない形の並びで当たった物（止めの訳に代入を写すため、初めの物を使う）、
 * count は回の数（2 つの並びのそれぞれで当たった数の多い方。同じ命令が両方の並びに出るので足さない）、each はその並びの命令、kinds は当たった種全て。
 */
export function heavyAll(command: string, cwd: string, scripts: () => string[]): { hits: HeavyHit[], count: number, each: HeavyHit[], kinds: RunKind[] } {
  const hitOf = (words: string[]): HeavyHit | undefined => {
    if (isTrunkServe(words)) return { kind: 'cargo', words, serve: true };
    const kind = runKindOf(words) ?? (mayBeScript(words) ? runKindOf(words, scripts(), cwd) : undefined);
    return kind === undefined ? undefined : { kind, words };
  };
  const [scanned, split] = commandLists(command).map(list => list.map(hitOf).filter((h): h is HeavyHit => h !== undefined)) as [HeavyHit[], HeavyHit[]];
  const hits = [...scanned, ...split];
  // each は回ごとの命令（多い方の並び。記録の行を 1 回に 1 つ書く）。
  const each = split.length > scanned.length ? split : scanned;
  return { hits, count: each.length, each, kinds: [...new Set(hits.map(h => h.kind))] };
}

/** 素で打った命令の、型に当たる初めの単純な命令（種と語）。当たらなければ undefined。 */
export function heavyIn(command: string, cwd: string, scripts: () => string[]): HeavyHit | undefined {
  return heavyAll(command, cwd, scripts).hits[0];
}

/**
 * guard の素の重い命令の止め。通すなら undefined を返す（ほかの決まりへ続ける）。止めるなら止める判じ。
 * 「素で打つ」印の割り当ての内なら通し、記録に mode raw の始めの行を書く（書けなくても通す。流れている回にも長さの元にも使わない行）。
 */
export async function heavyGuard(ctx: Context, command: string, cwd: string): Promise<Verdict | undefined> {
  const key = keyOf(ctx.env);
  if (key === undefined) return undefined;
  const worktree = worktreeOf(cwd);
  const all = heavyAll(command, cwd, () => {
    try {
      return repoScripts(worktree).map(p => resolve(worktree, p));
    }
    catch {
      // 設定の heavy の欄が読めない時は、並べた script を見ない（ほかの命令は止める。設定の誤りは heavy run が断って知らせる）。
      return [];
    }
  });
  const hit = all.hits[0];
  if (hit === undefined) return undefined;
  const now = ctx.now();
  const dir = permitsDir(ctx);
  const raw = (() => {
    try {
      return recordsOf(dir).host.readPermits().permits.find(p => p.key === key && p.raw === true && permitStarted(p, now) && permitOpen(p, now));
    }
    catch {
      return undefined;
    }
  })();
  // 種の欄の在る素で打つ割り当てで、種の外の重い命令が混じれば、素では通さず今の止めの訳を出す（heavy run が短い物の線で判じる。review-17 の提案 2）。
  const fits = raw !== undefined && (raw.kinds === undefined || all.kinds.every(k => raw.kinds?.includes(k) === true));
  if (raw !== undefined && fits) {
    const role = roleOf(ctx.env);
    // 重い命令 1 つに 1 行（cargo test && npx vitest run は 2 回）。輪（for・while・xargs）の中の回は見えないので、protocol.md で 1 度の Bash に 1 つと決める。
    const rows: RunStart[] = all.each.map(({ kind, words }) => {
      return {
        type: 'start',
        id: randomUUID(),
        at: now.toISOString(),
        project: basename(ctx.project),
        key,
        ...(role === undefined ? {} : { role }),
        kind,
        command: command.slice(0, 300),
        worktree,
        dir: relative(worktree, cwd) || '.',
        shape: readRun(words).words.slice(walkPrefix(words).at).join(' '),
        print: '',
        load: 0,
        mode: 'raw',
        slot: raw.from,
      };
    });
    const limited = raw.runs !== undefined || raw.per30 !== undefined;
    try {
      // 数えと行の書き込みは、heavy run と同じく記録の鍵の中の 1 手（2 本が同時に打っても越えない）。
      // サービスの道の間も、host の記録の鍵の中で数える（'host'。守りは、サービスの答えを待てない。書いた素の回は、控えから後でサービスへ入る。AI-130 の段 9b）。
      const spent = await recordsFor(ctx).begin<string[]>(ctx.now, (runs) => {
        const use = slotUse(runs, raw, now);
        const over = spentOf(raw, { total: use.total + all.count - 1, window: use.window + all.count - 1 });
        return over.length > 0 ? { rows: [], answer: over } : { rows, answer: [] };
      }, 'host');
      if (spent.length > 0) {
        return { allow: false, reason: `素で打つ割り当て（${raw.from} から ${raw.until} まで）の${spent.join('・')}（この命令の重い命令 ${all.count} つを足すと越える）。流していません。続けるなら roster ask devops --heavy で頼み直してください（protocol.md の「roster を動かす環境の負荷」）。` };
      }
    }
    catch {
      // 回数の欄の在る枠は、数えられなければ通さない（締まる側）。無い枠は、今までどおり記録の誤りで止めない（逃げ道なので）。
      if (limited) return { allow: false, reason: `素で打つ割り当て（${raw.from} から）の回数を数える記録が読めないので、通しません。少し待って打ち直すか、roster ask devops で知らせてください。` };
    }
    return undefined;
  }
  // 素の trunk serve は heavy run でも流せないので、打ち方でなく trunk build で見る道を出す（DevOps の判じ。local-5）。
  if (all.hits.some(h => h.serve === true)) return { allow: false, reason: `${TRUNK_SERVE_REASON}。` };
  // 頭の代入は roster heavy run の前に出す（heavy run の後ろに置くと命令の名に読まれる。heavy run も受けるが、打ち方は前に揃える）。
  // timeout・env などの前置きは外す（heavy run の中では流さない形）。review-11 の指摘 2。
  const { at } = walkPrefix(hit.words);
  const assigns = hit.words.slice(0, at).filter(w => /^[A-Za-z_]\w*=/.test(w));
  const what = [...(assigns.length === 0 ? [] : [`${assigns.map(shellQuote).join(' ')} `]), `roster heavy run -- ${hit.words.slice(at).map(shellQuote).join(' ')}`].join('');
  const here = scanCommand(command, true).marked.length > 1 ? '（cd などの前の命令は、別に打ってから同じ folder で）' : '';
  return {
    allow: false,
    reason: `重い命令（${hit.kind}）を素で打たずに、${what} で打ってください${here}（命令が CPU の割り当て・短い物の線・load・ほかの同じ種の本数を見てから流し、流した数を残します。待つことがあるので、1 分を越えうる時は Bash の run_in_background で）。命令が落ちて流せない時は roster ask devops で頼み、DevOps Engineer メンバーが「素で打つ」印の割り当てを置きます（protocol.md の「roster を動かす環境の負荷」）。`,
  };
}
