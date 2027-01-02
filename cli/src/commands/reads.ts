// roster reads show: メンバーが起動時に読んだ物を、役ごとの読むはずの物と照らして出す（local-114。照らしの関数は reads.ts）。
// メンバーは自分の物を、TPM メンバーは --key で名簿の行の物を見る（show は置き場に送らない）。roster reads sync は、自分の物を照らして置き場に置く（Stop の hook と roster hello が呼ぶ）。
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, normalize } from 'node:path';
import type { Context } from '../context.ts';
import { TpmError } from '../skill-sets.ts';
import { dropFileLock, tryFileLock } from '../file-lock.ts';
import { shortenHome } from '../home.ts';
import { contentHash, importsOf, judge, observe, publicReads, withoutContent, type DiskFile, type Expected, type Mark, type Observed, type PendingCalls, type Reads } from '../reads.ts';
import { maskSecrets, secretLines } from '../secrets.ts';
import { keyOf, roleOf } from '../self.ts';
import { currentSession } from '../session.ts';
import { allRoles, readRole, requireSelf, subjectOf, type RoleRecord } from '../roster.ts';
import { protocolPath, skillPaths } from '../skill-paths.ts';
import { lastSessionOf, readSession } from './castlist.ts';
import { findFiles, postFile } from './file.ts';
import { inStore, pageKey, pagesDir, pagesUrl, selfAddress, sender } from './store.ts';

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

/** roster reads sync の控え（状態の folder の `reads/<session>.json`）。 */
interface SyncState {
  /** 会話の記録の、読み終えた byte の位置。 */
  offset: number
  /** それまでに抜いた出来事（読んだ中身は指紋に替えてある）。 */
  observed: Observed[]
  /** 写しの指紋（reads.ts の contentHash）→ 置き場の URL（秘密の形に当たった物は secret）。 */
  copies: Record<string, string>
  /** 前に置いた reads.json の指紋（照らした時刻を除いた中身の）。同じなら置き直さない。 */
  last: string
  /** 結果をまだ見ていない Read・Bash の呼び（次の sync が、結果の行と結ぶ。多くて PENDING_MAX）。 */
  pending?: [string, { name: string, input: Record<string, unknown>, cwd: string }][]
}

/** 控えに持ち越す、結果の無い呼びの数の上限（中断して結果の返らない呼びが溜まり続けないように、新しい方を残す）。 */
const PENDING_MAX = 50;

/**
 * 控えに持ち越す、結果の無い呼び（新しい方から PENDING_MAX まで）。Bash の命令の字は、秘密の形を伏せて持つ
 * （結果が来るまで読み方を決められないので字を持つが、秘密を状態の folder に書かないため）。
 */
function pendingOf(calls: PendingCalls): NonNullable<SyncState['pending']> {
  return [...calls].slice(-PENDING_MAX).map(([id, call]) => [id, call.name === 'Bash' && typeof call.input.command === 'string' ? { ...call, input: { command: maskSecrets(call.input.command) } } : call]);
}

/** 写しを置く、project の共通の Key（メンバーの Key の file を消しても、ほかのメンバーの写しが消えないように）。 */
export const COPY_KEY = 'reads';

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const safeName = (id: string): string => id.replaceAll(/[^A-Za-z0-9._-]/g, '_');

/** 会話の記録の offset から後の、終わった行（改行まで）を読む。記録が縮んでいたら（作り直し）初めから読む。 */
function readFrom(path: string, offset: number): { lines: unknown[], offset: number, restarted: boolean } {
  const size = statSync(path).size;
  const from = offset > size ? 0 : offset;
  if (size === from) return { lines: [], offset: from, restarted: from !== offset };
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(size - from);
    readSync(fd, buf, 0, buf.length, from);
    const end = buf.lastIndexOf(0x0A);
    if (end < 0) return { lines: [], offset: from, restarted: from !== offset };
    const text = buf.subarray(0, end + 1).toString('utf8');
    const lines = text.split('\n').flatMap((line) => {
      if (line.trim() === '') return [];
      try {
        return [JSON.parse(line) as unknown];
      }
      catch {
        return [];
      }
    });
    return { lines, offset: from + end + 1, restarted: from !== offset };
  }
  finally {
    closeSync(fd);
  }
}

/** 字を一時の file に書いて置き場に送る（置けたら URL）。 */
async function putText(ctx: Context, key: string, name: string, text: string): Promise<string | undefined> {
  const dir = mkdtempSync(join(tmpdir(), 'roster-reads-'));
  try {
    const file = join(dir, name);
    writeFileSync(file, text);
    const ext = name.slice(name.lastIndexOf('.') + 1);
    const query = new URLSearchParams({ project: basename(ctx.state.dir), key: pageKey(key), name, role: roleOf(ctx.env) ?? 'unknown', workspace: selfAddress(ctx), ...sender(ctx) });
    const record = await postFile(ctx, file, ext, query);
    return record === 'taken' ? undefined : `${pagesUrl(ctx.env)}${record.path}`;
  }
  finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * 読んだ時の写しを置く（中身の指紋ごとに 1 つ。共通の Key の下に `read-<指紋の頭 12 字>.txt`）。前に置いた物・置き場に在る物はその URL を使う。
 * 中身は家の folder を ~ に縮めてから置き、秘密の形に当たれば置かずに secret にする。中身が無い（控えから読んだ出来事）時は、置き場に在る物だけを使う。
 */
async function copyOf(ctx: Context, state: SyncState, hash: string, content: string | undefined): Promise<{ copy?: string, copyNote?: 'secret' }> {
  const known = state.copies[hash];
  if (known === 'secret') return { copyNote: 'secret' };
  if (known !== undefined) return { copy: known };
  const text = content === undefined ? undefined : shortenHome(content);
  if (text !== undefined && secretLines(text).length > 0) {
    state.copies[hash] = 'secret';
    return { copyNote: 'secret' };
  }
  const stem = `read-${hash.slice(0, 12)}`;
  const found = await findFiles(ctx, new URLSearchParams({ project: basename(ctx.state.dir), key: COPY_KEY, q: stem, limit: '1' }));
  const url = found[0] !== undefined ? `${pagesUrl(ctx.env)}${found[0].path}` : text === undefined ? undefined : await putText(ctx, COPY_KEY, `${stem}.txt`, text);
  if (url !== undefined) state.copies[hash] = url;
  return url === undefined ? {} : { copy: url };
}

/** 写しを付ける行（読んだ物）。 */
const COPIED = new Set<Mark>(['ok', 'partial', 'stale', 'extra', 'repo', 'other']);

/**
 * `roster reads sync`: 自分の会話の記録の増えた所を読み、照らして、結果（`reads.json`）と読んだ時の写しを置き場に置く（Stop の hook と roster hello が呼ぶ）。
 * - メンバーでない・記録の控えが無い・Codex CLI の会話・ロックが取れない（ほかの sync が動いている）時は、何もせずに終わる。
 * - 照らした結果が前に置いた物と同じなら置かない。置き場か castlist が応えない時は、控えの「前に置いた物」を替えずに終わる（次の sync で置き直す）。
 * - 誤りで止まらない（hook が手を止めるのを妨げない）。出す行は、何をしたかの 1 行。
 */
export async function readsSync(ctx: Context): Promise<string[]> {
  const key = keyOf(ctx.env);
  const record = key === undefined ? undefined : readRole(ctx, key);
  const sid = currentSession(ctx.env)?.id;
  if (record === undefined || sid === undefined) return [];
  const session = readSession(ctx, sid);
  if (session?.cli === 'codex' || session?.transcript === undefined || !existsSync(session.transcript)) return [];
  const lockDir = join(ctx.state.dir, 'reads');
  mkdirSync(lockDir, { recursive: true });
  const held = tryFileLock(join(lockDir, `${safeName(sid)}.lock`), { staleMs: 120_000, at: Date.now(), now: () => Date.now() });
  if (held === undefined) return ['照らし: ほかの sync が動いているので、何もしない'];
  try {
    const stateFile = `reads/${safeName(sid)}.json`;
    const before = ctx.state.read<SyncState>(stateFile) ?? { offset: 0, observed: [], copies: {}, last: '' };
    const chunk = readFrom(session.transcript, before.offset);
    const calls: PendingCalls = new Map(chunk.restarted ? [] : before.pending ?? []);
    const observed = [...chunk.restarted ? [] : before.observed, ...observe(chunk.lines, calls)];
    const leads = record.role === 'tpm' || record.role === 'director';
    const pageFile = (url: string): string | undefined => pageFileOf(ctx.env, url);
    const reads = judge({
      observed,
      expected: expectedOf(ctx, record, session.transcript),
      home: homedir(),
      otherRoleDirs: leads ? [] : allRoles(ctx).filter(r => r.role === 'tpm' || r.role === 'director').map(r => r.cwd),
      disk: diskFile,
      pageFile,
      now: ctx.now(),
    });
    const state: SyncState = { ...before, copies: { ...before.copies } };
    const expected = expectedOf(ctx, record, session.transcript);
    try {
      for (const row of reads.rows) {
        if (row.kind === 'brief') {
          if (row.url !== undefined && row.mark !== 'missing') row.copy = row.url;
          continue;
        }
        if (!COPIED.has(row.mark)) continue;
        // 読んだ後に変わった SKILL.md・protocol.md は、disk の今の中身が読んだ時の物でないので、写しを置かない。
        if (row.mark === 'stale' && (row.kind === 'skill' || row.kind === 'protocol')) continue;
        // 記録に中身の在る物（指示の file）はその中身を、Read・Bash で読んだ物（SKILL.md・protocol.md）は照らした時の disk を写す。
        const disk = row.kind === 'skill' || row.kind === 'protocol' ? diskFile(expected.find(e => shortenHome(e.path) === row.path)?.path ?? '')?.text : undefined;
        const hash = row.hash ?? (disk === undefined ? undefined : contentHash(disk));
        if (hash !== undefined) Object.assign(row, await copyOf(ctx, state, hash, row.content ?? disk));
      }
      const out = publicReads(reads);
      const sig = sha256(JSON.stringify({ ...out, checkedAt: '' }));
      if (sig !== before.last) {
        const url = await putText(ctx, subjectOf(record), 'reads.json', `${JSON.stringify({ ...out, session: sid, key: record.key, role: record.role }, null, 2)}\n`);
        if (url !== undefined) state.last = sig;
      }
    }
    catch (e) {
      // 置き場・castlist が応えない: 控えを書き替えない（次の sync が同じ所を読み直し、読んだ中身から写しを置ける）。
      return [`照らし: 置き場に置けなかった（${(e as Error).message.split('\n')[0] ?? ''}）。次に手を止めた時に置き直す`];
    }
    ctx.state.write(stateFile, { ...state, offset: chunk.offset, observed: withoutContent(observed, homedir(), pageFile), pending: pendingOf(calls) });
    return [state.last === before.last ? '照らし: 変わりが無いので置かなかった' : `照らし: 結果を置いた（読んだ物 ${reads.ring.read} / ${reads.ring.expected}）`];
  }
  finally {
    dropFileLock(held);
  }
}
