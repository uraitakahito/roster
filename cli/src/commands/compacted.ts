// 圧縮（compacted）の出来事を、hook の後に送る（AI-100）。
// Claude Code は、圧縮の印（写しの compact_boundary の行）を、SessionStart（source が compact）の hook がみな返った後に写しへ書く。
// hook の中で写しを読むと印はまだ無く、detail が空になっていた（前の回の印が終わりの 1MB に残っていれば、前の回の値を取り違えた）。
// だから hook（親）は、番号を取り、送る前の控えを書き、子（`roster castlist compacted <控え>`）を detach して起こして返る。子は印を待って読み、送る。
// - compactions/<session>-<番号>.jsonc: 送る前の控え（id・送り手・写しの path と file の印・hook の時の長さ・hook の時刻。決めたら detail）。送れたら消す。
//   送れなかった物は、TPM メンバーの側の片付け（usage.ts の tidyUsage）が、同じ id・本文・時刻で送り直す（castlist は同じ本文を 200 で受け、1 件のまま）。
// - compactions/<session>.starts.jsonl: 回ごとの hook の時の長さ（親だけが足す）。前の回の印を探す時の上限にする（次の回の印を取らない）。
// 子は session の控え（sessions/*.jsonc）を読まず・書かない（SessionEnd の hook と書き合って、居る・番号が巻き戻らないように。review-1 の指摘 1）。
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../context.ts';
import { castlistUrl, compactionIn, fileIdOf, putRecord } from '../castlist.ts';

/** 送る前の控え 1 つ。 */
export interface PendingCompaction {
  /** 出来事の id（番号つき）。 */
  id: string
  /** 送り手（session を指す付随する id）。 */
  by: string
  session: string
  n: number
  /** 写しの path と、hook の時の file の印。印が無い（hook の時に写しを読めなかった）回は、どこからが今回か分からないので空に決める。 */
  transcript?: string
  file?: { ino: number, dev: number }
  /** hook の時の写しの長さ（印はこれより後に書かれる）。 */
  from: number
  /** hook の時刻（送り手の時刻。送り直しも同じ時刻で送る）。 */
  at: string
  /** 決めた detail（決めたら、送り直しもこれを送る）。 */
  detail?: Record<string, unknown>
  /** castlist が断った（409 など）。もう送らない（file は残し、数えられるようにする）。 */
  refused?: { code: number, error: string }
}

const DIR = 'compactions';
const safe = (id: string): string => id.replaceAll(/[^A-Za-z0-9._-]/g, '_');
/** 控えの名（`<session>-<番号>`）。子に渡す引数で、compactions/ の file の名。 */
export const pendingName = (session: string, n: number): string => `${safe(session)}-${n}`;
/** 親が作れる名の形（folder を含まない 1 つの file の名）。 */
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]*-[1-9]\d*$/;
const pendingFile = (name: string): string => `${DIR}/${name}.jsonc`;
const startsFile = (session: string): string => `${DIR}/${safe(session)}.starts.jsonl`;

/** 子が印を待つ長さ。 */
export const WAIT_MS = 30_000;
/** 子が写しを読み直す間。 */
export const POLL_MS = 200;
/** 片付けが送り直すのは、これより古い控え（子がまだ動いている物に手を出さない）。 */
export const RESEND_AFTER_MS = 2 * 60_000;

/** 子を起こす口（試験で替える）。起こせなければ false。 */
export type Detach = (ctx: Context, name: string) => boolean;

/** 子を detach して起こす（stdio は捨てる。hook は待たない）。 */
export const detachChild: Detach = (ctx, name) => {
  try {
    const child = spawn(`${ctx.root}/cli/bin/roster`, ['castlist', 'compacted', name], { detached: true, stdio: 'ignore', env: ctx.env });
    child.on('error', () => undefined);
    child.unref();
    return true;
  }
  catch {
    return false;
  }
};

/**
 * 親（hook の中）: 送る前の控えを書き、子を起こす。番号は呼び手が控えに進めておく。
 * 子を起こせなくても控えは残り、片付けが送る。
 */
export function reserveCompaction(ctx: Context, input: { id: string, by: string, session: string, n: number, transcript?: string }, detach: Detach = detachChild): void {
  const file = input.transcript === undefined ? undefined : fileIdOf(input.transcript);
  const from = file?.size ?? 0;
  ctx.state.append(startsFile(input.session), { n: input.n, from });
  const pending: PendingCompaction = {
    ...input,
    ...(file === undefined ? {} : { file: { ino: file.ino, dev: file.dev } }),
    from,
    at: ctx.now().toISOString(),
  };
  const name = pendingName(input.session, input.n);
  ctx.state.write(pendingFile(name), pending);
  detach(ctx, name);
}

/**
 * 名の控えを読む。名が親の作れる形でない・控えの形でない・控えの session と番号が名と合わないなら undefined
 * （子の命令は手でも打てるので、引数で別の file を控えとして読み書きしない。review-3 の指摘 1）。
 */
export function readPending(ctx: Context, name: string): PendingCompaction | undefined {
  if (!NAME.test(name) || name.includes('..')) return undefined;
  const p = ctx.state.read<Partial<PendingCompaction>>(pendingFile(name));
  if (p === undefined || p === null || typeof p !== 'object') return undefined;
  if (typeof p.id !== 'string' || typeof p.by !== 'string' || typeof p.session !== 'string' || typeof p.n !== 'number' || typeof p.from !== 'number' || typeof p.at !== 'string' || Number.isNaN(Date.parse(p.at))) return undefined;
  if (pendingName(p.session, p.n) !== name) return undefined;
  return p as PendingCompaction;
}

/** 次の回の hook の時の長さ（前の回の印を探す上限）。無ければ undefined。 */
function untilOf(ctx: Context, p: PendingCompaction): number | undefined {
  return ctx.state.lines<{ n: number, from: number }>(startsFile(p.session)).find(s => s.n === p.n + 1)?.from;
}

/** 今の写しで、この回の detail を決める。まだ印が無ければ undefined（last なら空に決める）。 */
function decide(ctx: Context, p: PendingCompaction, last: boolean): Record<string, unknown> | undefined {
  if (p.transcript === undefined || p.file === undefined) return {};
  const found = compactionIn(p.transcript, p.from, () => untilOf(ctx, p), p.file);
  if (found.kind === 'found') return found.detail;
  if (found.kind === 'gone' || last) return {};
  return undefined;
}

/** 決めた控えを送る。送れたら消し、断られたら印を付けて残す。castlist が答えない・混んでいる時は残す（片付けが送る）。 */
async function send(ctx: Context, url: string, name: string, p: PendingCompaction & { detail: Record<string, unknown> }): Promise<'ok' | 'down' | 'busy' | 'refused'> {
  const reply = await putRecord(ctx, url, 'events', p.id, { by: p.by, type: 'compacted', detail: p.detail }, new Date(p.at));
  if (reply.kind === 'ok') {
    ctx.state.remove(pendingFile(name));
    return 'ok';
  }
  if (reply.kind === 'refused') {
    ctx.state.write(pendingFile(name), { ...p, refused: { code: reply.code, error: reply.error } } satisfies PendingCompaction);
    process.stderr.write(`roster castlist compacted: events/${p.id} を castlist が断りました（${reply.code}: ${reply.error}）。控え ${pendingFile(name)} を残します\n`);
    return 'refused';
  }
  return reply.kind;
}

/** 子（`roster castlist compacted <控え>`）: 印を WAIT_MS まで待って detail を決め、控えに書いてから送る。 */
export async function sendCompacted(ctx: Context, name: string): Promise<void> {
  const url = castlistUrl(ctx);
  let p = readPending(ctx, name);
  if (url === undefined || p === undefined || p.refused !== undefined) return;
  const start = ctx.now().getTime();
  let detail = p.detail;
  while (detail === undefined) {
    const last = ctx.now().getTime() - start >= WAIT_MS;
    detail = decide(ctx, p, last);
    if (detail === undefined) await ctx.sleep(POLL_MS);
  }
  p = { ...p, detail };
  ctx.state.write(pendingFile(name), p);
  await send(ctx, url, name, { ...p, detail });
}

/** 片付け: 古い控えを送り直す（detail がまだ無ければ、今の写しで決める）。castlist が答えない・混んでいれば、そこで止める。 */
export async function flushCompactions(ctx: Context, url: string): Promise<void> {
  const now = ctx.now().getTime();
  const names = ctx.state.list(DIR);
  for (const name of names) {
    const p = readPending(ctx, name);
    if (p === undefined || p.refused !== undefined || now - Date.parse(p.at) < RESEND_AFTER_MS) continue;
    const detail = p.detail ?? decide(ctx, p, true) ?? {};
    if (p.detail === undefined) ctx.state.write(pendingFile(name), { ...p, detail });
    const sent = await send(ctx, url, name, { ...p, detail });
    if (sent === 'down' || sent === 'busy') return;
  }
  // 終わった session（居ない）で控えの無い物の、長さの記録を消す。居る session の物は、親が足すのと行き違わないよう消さない（review-3 の指摘 3）。
  const live = new Set(ctx.state.list(DIR).map(n => n.replace(/-\d+$/, '')));
  for (const file of starts(ctx)) {
    if (live.has(file)) continue;
    // session の控え（commands/castlist.ts の sessionFile と同じ名）。無い・居ないなら終わった物。
    const session = ctx.state.read<{ present?: boolean }>(`sessions/${file}.jsonc`);
    if (session?.present !== true) ctx.state.remove(startsFile(file));
  }
}

/** 長さの記録のある session（file の名の safe な形）。State.list は .jsonc だけを返すので、folder を直に見る。 */
function starts(ctx: Context): string[] {
  const dir = join(ctx.state.dir, DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.starts.jsonl')).map(f => f.slice(0, -'.starts.jsonl'.length));
}

/** 残っている控えの数（送れなかった回。断られた物を含む）。 */
export function pendingCompactions(ctx: Context): number {
  return ctx.state.list(DIR).length;
}
