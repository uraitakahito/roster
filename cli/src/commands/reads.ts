// roster reads show: メンバーが起動時に読んだ物を、役ごとの読むはずの物と照らして出す（local-114。照らしの関数は reads.ts）。
// メンバーは自分の物を、TPM メンバーは --key で名簿の行の物を見る。置き場には送らない（送るのは後の段の roster reads sync）。
import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, normalize } from 'node:path';
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { importsOf, judge, observe, publicReads, type DiskFile, type Expected, type Mark, type Reads } from '../reads.ts';
import { allRoles, readRole, requireSelf, type RoleRecord } from '../roster.ts';
import { protocolPath, skillPaths } from '../skill-paths.ts';
import { lastSessionOf } from './castlist.ts';
import { inStore, pagesDir } from './store.ts';

/** disk の file（無い時・読めない時・file でない時は undefined）。 */
export function diskFile(path: string): DiskFile | undefined {
  try {
    if (!existsSync(path) || !statSync(path).isFile()) return undefined;
    return { text: readFileSync(path, 'utf8'), mtimeMs: statSync(path).mtimeMs };
  }
  catch {
    return undefined;
  }
}

/** 置き場のページの URL を控えの file の path にする（置き場の URL でなければ undefined。控えを取りには行かない）。 */
export function pageFileOf(env: NodeJS.ProcessEnv, url: string): string | undefined {
  const rest = inStore(env, url);
  if (rest === undefined) return undefined;
  try {
    return join(pagesDir(env), ...rest.split('/').map(decodeURIComponent));
  }
  catch {
    return undefined;
  }
}

/**
 * HUMAN の CLAUDE.md（Claude Code の設定の folder の物）。設定の folder は、会話の記録の path（`<設定の folder>/projects/<folder の名>/<session>.jsonl`）から引く
 * （hook・命令の環境に CLAUDE_CONFIG_DIR が渡らないことがあるため）。引けなければ CLAUDE_CONFIG_DIR、それも無ければ ~/.claude。
 */
export function userClaude(env: NodeJS.ProcessEnv, transcript?: string): string {
  const projects = transcript === undefined ? undefined : dirname(dirname(transcript));
  const config = projects !== undefined && basename(projects) === 'projects' ? dirname(projects) : env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  return join(config, 'CLAUDE.md');
}

/** cwd から上の folder へたどって在る CLAUDE.md・.claude/CLAUDE.md・CLAUDE.local.md（Claude Code が起動時に読む物。上の物から順に）。家の folder の .claude/CLAUDE.md は HUMAN の物の既定の場所なので除く。 */
export function projectClaudes(cwd: string, home = homedir()): string[] {
  const out: string[] = [];
  for (let dir = normalize(cwd); ; dir = dirname(dir)) {
    for (const name of ['CLAUDE.local.md', join('.claude', 'CLAUDE.md'), 'CLAUDE.md']) {
      const path = join(dir, name);
      if (path !== join(home, '.claude', 'CLAUDE.md') && diskFile(path) !== undefined) out.unshift(path);
    }
    if (dirname(dir) === dir) break;
  }
  return out;
}

/** 名簿の行 1 つの、読むはずの物。 */
export function expectedOf(ctx: Context, record: RoleRecord, transcript?: string): Expected[] {
  const home = homedir();
  const out: Expected[] = [];
  const user = userClaude(ctx.env, transcript);
  const base: Expected[] = [
    ...diskFile(user) === undefined ? [] : [{ kind: 'user' as const, path: user }],
    ...projectClaudes(record.cwd).map(path => ({ kind: 'project' as const, path })),
  ];
  for (const e of base) {
    out.push(e);
    for (const i of importsOf(diskFile(e.path)?.text ?? '', e.path, home)) out.push({ kind: 'import', path: i.path, why: { file: e.path, line: i.line } });
  }
  for (const path of skillPaths(ctx.root, ctx.skillSets, record.role)) out.push({ kind: 'skill', path });
  out.push({ kind: 'protocol', path: protocolPath(ctx.root) });
  if (record.brief !== undefined) out.push({ kind: 'brief', path: pageFileOf(ctx.env, record.brief) ?? record.brief, url: record.brief });
  return out;
}

/** 会話の記録（jsonl）の行を読む。読めない行は飛ばす。 */
export function transcriptLines(path: string): unknown[] {
  return readFileSync(path, 'utf8').split('\n').flatMap((line) => {
    if (line.trim() === '') return [];
    try {
      return [JSON.parse(line) as unknown];
    }
    catch {
      return [];
    }
  });
}

/** 名簿の行 1 つを照らす。記録が無い・Codex CLI の会話なら止まる。 */
export function readsOf(ctx: Context, record: RoleRecord): Reads {
  const session = record.launch === undefined ? undefined : lastSessionOf(ctx, record.launch);
  if (session?.cli === 'codex') throw new TpmError(`${record.key} は Codex CLI の会話なので、照らさない（記録の形が違う）`);
  const transcript = session?.transcript;
  if (transcript === undefined || !existsSync(transcript)) throw new TpmError(`${record.key} の会話の記録の控えがありません（SessionStart の hook がまだ控えていない）`);
  const leads = record.role === 'tpm' || record.role === 'director';
  return judge({
    observed: observe(transcriptLines(transcript)),
    expected: expectedOf(ctx, record, transcript),
    home: homedir(),
    otherRoleDirs: leads ? [] : allRoles(ctx).filter(r => r.role === 'tpm' || r.role === 'director').map(r => r.cwd),
    disk: diskFile,
    pageFile: url => pageFileOf(ctx.env, url),
    now: ctx.now(),
  });
}

const MARKS: Record<Mark, string> = { ok: '✓', partial: '◔', missing: '✗', stale: '◐', extra: '＋', repo: '・', other: '・' };
const WORDS: Record<Mark, string> = { ok: '読んだ', partial: '一部', missing: '読んでいない', stale: '読んだ後に変わった', extra: '別の役の物', repo: '作業の repo の決まり', other: 'そのほかに読んだ物' };

/** 人が読む形の行。 */
export function readsLines(reads: Reads): string[] {
  const lines = [`読むはずの物: ${reads.ring.read} / ${reads.ring.expected} を全部読んだ（圧縮 ${reads.compactions} 回・${reads.checkedAt} に照らした）`];
  for (const r of reads.rows) {
    const note = [
      WORDS[r.mark],
      r.lines === undefined ? undefined : r.lines.seen === 0 ? '行は分からない' : `${r.lines.seen} / ${r.lines.total} 行`,
      r.reason === 'no-file' ? 'file が無い' : r.reason === 'after-compact' ? '圧縮の後に読み直していない' : undefined,
      r.why === undefined ? undefined : `${r.why.file} の ${r.why.line} 行が指す`,
    ].filter(s => s !== undefined).join('・');
    lines.push(`${MARKS[r.mark]} ${r.url ?? r.path}（${note}）`);
  }
  return lines;
}

/** `roster reads show` の旗。 */
export interface ReadsShowOptions {
  /** 名簿の Key（TPM メンバーが、メンバーの物を見る）。無ければ自分。 */
  key?: string
  /** JSON で出す。 */
  json?: boolean
}

/** `roster reads show`。 */
export function readsShow(ctx: Context, options: ReadsShowOptions = {}): string[] {
  const record = options.key === undefined ? requireSelf(ctx) : readRole(ctx, options.key);
  if (record === undefined) throw new TpmError(`名簿に ${options.key ?? ''} がありません`);
  const reads = readsOf(ctx, record);
  return options.json === true ? [JSON.stringify(publicReads(reads), null, 2)] : readsLines(reads);
}
