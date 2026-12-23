// 圧縮（compacted）の出来事を hook の後に送る（AI-100）。Claude Code は圧縮の印を hook が返った後に写しへ書くので、
// 試験も実の順にする: hook（sessionStart の compact）→ 印を写しに足す → 子（sendCompacted）。偽の castlist（fake-castlist.ts）と一時の写しを使う。
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { readSession, sessionEnd, sessionStart } from '../src/commands/castlist.ts';
import { flushCompactions, pendingCompactions, RESEND_AFTER_MS, sendCompacted, WAIT_MS, type Detach, type PendingCompaction } from '../src/commands/compacted.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { compactionIn, fileIdOf, putRecord } from '../src/castlist.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { startCastlist, type FakeCastlist } from './fake-castlist.ts';
import { BRIEF, world } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-0000000000c0';
const SID = 'bbbbbbbb-0000-4000-8000-0000000000c1';
const NOW = '2026-11-20T12:00:00.000Z';

let fake: FakeCastlist;
const temps: string[] = [];

beforeAll(async () => {
  fake = await startCastlist(NOW);
});

afterAll(async () => {
  await fake.stop();
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

afterEach(() => {
  fake.intercept = undefined;
});

const startInput = (source: string, sid: string, transcript: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source, transcript_path: transcript, cwd: '/w' });
const endInput = (sid: string): string => JSON.stringify({ hook_event_name: 'SessionEnd', session_id: sid, reason: 'other' });
const talk = (at: string): string => `${JSON.stringify({ type: 'user', timestamp: at, message: { content: 'compact_boundary という字は、印ではない' } })}\n`;
const boundary = (at: string, preTokens: number, postTokens: number): string =>
  `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: at, compactMetadata: { trigger: 'auto', preTokens, postTokens, durationMs: 5 } })}\n`;

/** 子を起こした名を控えるだけの口（試験は、子を自分で呼ぶ）。 */
function detached(): { detach: Detach, names: string[] } {
  const names: string[] = [];
  return { names, detach: (_ctx, name) => {
    names.push(name);
    return true;
  } };
}

/** 時計を進める ctx（sleep が時計を進める）。 */
function clocked(ctx: Context, startIso = NOW): Context & { clock: { t: number } } {
  const clock = { t: Date.parse(startIso) };
  return { ...ctx, clock, now: () => new Date(clock.t), sleep: (ms: number) => {
    clock.t += ms;
    return Promise.resolve();
  } };
}

/** castlist を設定した世界で、メンバー 1 人の登場までを済ませる。 */
async function launched(): Promise<{ se: Context, transcript: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'roster-compacted-'));
  temps.push(dir);
  mkdirSync(join(dir, 'p'), { recursive: true });
  const w = world({ castlist: fake.url });
  await startTpm(w.tpm);
  const tpm: Context = { ...w.tpm, env: { ...w.tpm.env, CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:product-manager' } };
  await sessionStart(tpm, startInput('startup', tpmSid, join(dir, 'p', 'tpm.jsonl')));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const base = w.role('t-x7k2', 'file:1');
  const env = roleEnv(requireRole(w.tpm, 't-x7k2'), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  const se: Context = { ...base, env: { ...env, CLAUDE_CODE_SESSION_ID: SID } };
  const transcript = join(dir, 'p', `${SID}.jsonl`);
  writeFileSync(transcript, talk('2026-11-20T11:00:00.000Z'));
  await sessionStart(se, startInput('startup', SID, transcript));
  return { se, transcript };
}

/** この後に偽の castlist が受けた、圧縮の出来事の PUT。 */
function compactedPuts(): () => { path: string, body: Record<string, unknown> }[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since)
    .filter(r => r.method === 'PUT' && r.path.startsWith('/api/events/') && (r.body as { type?: string }).type === 'compacted')
    .map(r => ({ path: r.path, body: r.body as Record<string, unknown> }));
}

const pendingOf = (ctx: Context, name: string): PendingCompaction | undefined => ctx.state.read<PendingCompaction>(`compactions/${name}.jsonc`);

describe('hook（session-start の compact）', () => {
  test('hook では送らず、番号を進め、送る前の控えを書いて子を起こす', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    const got = compactedPuts();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    expect(got()).toEqual([]);
    expect(readSession(se, SID)?.seq.compacted).toBe(1);
    expect(names).toHaveLength(1);
    const p = pendingOf(se, names[0]!);
    expect(p).toMatchObject({ by: `claude.session:${SID}`, session: SID, n: 1, transcript, at: NOW });
    expect(p?.id).toMatch(/-compacted-1$/);
    expect(p?.from).toBeGreaterThan(0);
  });
});

describe('Codex CLI の会話', () => {
  test('会話の記録は形が違うので読まず、hook でそのまま空の detail を送る（子は起こさない）', async () => {
    const { se } = await launched();
    const CODEX = 'cccccccc-0000-4000-8000-0000000000c2';
    await sessionStart(se, startInput('startup', CODEX, '/nonexistent/rollout.jsonl'), 'codex');
    const { detach, names } = detached();
    const got = compactedPuts();
    await sessionStart(se, startInput('compact', CODEX, '/nonexistent/rollout.jsonl'), 'codex', detach);
    expect(got().map(r => [r.body.by, r.body.detail])).toEqual([[`codex.session:${CODEX}`, {}]]);
    expect(names).toEqual([]);
  });
});

describe('子（castlist compacted）', () => {
  test('hook の後に書かれた印の欄を、hook の時刻で送り、控えを消す', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 300000, 60000) + talk('2026-11-20T12:00:01.000Z'));
    const got = compactedPuts();
    await sendCompacted(clocked(se, '2026-11-20T12:00:03.000Z'), names[0]!);
    expect(got().map(r => [r.body.detail, Date.parse(String(r.body.sentAt))])).toEqual([[{ trigger: 'auto', preTokens: 300000, postTokens: 60000 }, Date.parse(NOW)]]);
    expect(pendingCompactions(se)).toBe(0);
  });

  test('hook の前から在る印（前の回の物）は取らず、待っても今回の印が来なければ空で送る', async () => {
    const { se, transcript } = await launched();
    appendFileSync(transcript, boundary('2026-11-20T11:30:00.000Z', 111, 11) + talk('2026-11-20T11:31:00.000Z'));
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    const got = compactedPuts();
    const child = clocked(se);
    await sendCompacted(child, names[0]!);
    expect(got().map(r => r.body.detail)).toEqual([{}]);
    expect(child.clock.t - Date.parse(NOW)).toBeGreaterThanOrEqual(WAIT_MS);
  });

  test('印が書かれるまで待つ（書きかけの行は読まない）', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    const line = boundary('2026-11-20T11:59:59.500Z', 5, 1);
    appendFileSync(transcript, line.slice(0, 20));
    const child = clocked(se);
    let polls = 0;
    const sleep = child.sleep;
    child.sleep = async (ms: number) => {
      polls += 1;
      if (polls === 3) appendFileSync(transcript, line.slice(20));
      await sleep(ms);
    };
    const got = compactedPuts();
    await sendCompacted(child, names[0]!);
    expect(got().map(r => r.body.detail)).toEqual([{ trigger: 'auto', preTokens: 5, postTokens: 1 }]);
  });

  test('子が遅れて 2 回の印が並んでも、前の回は前の印を、後の回は後の印を取る', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 100, 10) + talk('2026-11-20T12:00:30.000Z'));
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T12:00:59.500Z', 200, 20));
    const got = compactedPuts();
    await sendCompacted(clocked(se), names[0]!);
    await sendCompacted(clocked(se), names[1]!);
    expect(got().map(r => [r.path.endsWith('-compacted-1'), r.path.endsWith('-compacted-2'), r.body.detail])).toEqual([
      [true, false, { trigger: 'auto', preTokens: 100, postTokens: 10 }],
      [false, true, { trigger: 'auto', preTokens: 200, postTokens: 20 }],
    ]);
  });

  test('今回の印が欠け、次の回の印だけが在る時は、今回は空・次の回だけ値', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, talk('2026-11-20T12:00:10.000Z'));
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T12:00:20.000Z', 200, 20));
    const got = compactedPuts();
    await sendCompacted(clocked(se), names[0]!);
    await sendCompacted(clocked(se), names[1]!);
    expect(got().map(r => r.body.detail)).toEqual([{}, { trigger: 'auto', preTokens: 200, postTokens: 20 }]);
  });

  test('写しが縮んだ時は、待たずに空で送る', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    writeFileSync(transcript, 'x\n');
    const got = compactedPuts();
    const child = clocked(se);
    await sendCompacted(child, names[0]!);
    expect(got().map(r => r.body.detail)).toEqual([{}]);
    expect(child.clock.t).toBe(Date.parse(NOW));
  });

  test('写しの file が控えた物でない（差し替わった）時は、読まない', async () => {
    const { transcript } = await launched();
    appendFileSync(transcript, boundary('2026-11-20T12:00:01.000Z', 9, 9));
    const id = fileIdOf(transcript)!;
    expect(compactionIn(transcript, 0, () => undefined, { ino: id.ino, dev: id.dev })).toEqual({ kind: 'found', detail: { trigger: 'auto', preTokens: 9, postTokens: 9 } });
    expect(compactionIn(transcript, 0, () => undefined, { ino: id.ino + 1, dev: id.dev })).toEqual({ kind: 'gone' });
  });

  test('上限を聞いている間に次の回の印が足されても、先に決めた末尾までしか読まない', async () => {
    const { transcript } = await launched();
    const id = fileIdOf(transcript)!;
    const got = compactionIn(transcript, id.size, () => {
      // 聞いた時には、次の回の長さがまだ見えなかった（上限は無い）。末尾を先に決めていなければ、この印を今回の物と読む。
      appendFileSync(transcript, boundary('2026-11-20T12:05:00.000Z', 1, 1));
      return undefined;
    }, { ino: id.ino, dev: id.dev });
    expect(got).toEqual({ kind: 'none' });
  });

  test('hook の時に写しを読めなかった回は、後で前の回の印が見えても取らず、待たずに空で送る', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    const later = `${transcript}.later`;
    await sessionStart(se, startInput('compact', SID, later), undefined, detach);
    expect(pendingOf(se, names[0]!)?.file).toBeUndefined();
    writeFileSync(later, boundary('2026-11-20T11:30:00.000Z', 111, 11));
    const got = compactedPuts();
    const child = clocked(se);
    await sendCompacted(child, names[0]!);
    expect(got().map(r => r.body.detail)).toEqual([{}]);
    expect(child.clock.t).toBe(Date.parse(NOW));
  });

  test('親の作れない名・控えの形でない物・名と合わない控えは、読まず・書かず・送らない', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    const p = pendingOf(se, names[0]!)!;
    se.state.write('compactions/other-1.jsonc', p);
    se.state.write('compactions/broken-1.jsonc', { id: 1 });
    se.state.write('compactions/null-1.jsonc', null);
    const session = JSON.stringify(readSession(se, SID));
    const got = compactedPuts();
    for (const name of [`../sessions/${SID}`, 'a/b-1', 'other-1', 'broken-1', 'null-1', `${names[0]!}.x`]) await sendCompacted(clocked(se), name);
    expect(got()).toEqual([]);
    expect(JSON.stringify(readSession(se, SID))).toBe(session);
    expect(se.state.read('compactions/other-1.jsonc')).toEqual(p);
    expect(se.state.read('compactions/broken-1.jsonc')).toEqual({ id: 1 });
  });

  test('子は session の控えを書かない: 退場の後に子が送っても居ないまま、次の圧縮は別の番号', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    await sessionEnd(se, endInput(SID));
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 7, 3));
    await sendCompacted(clocked(se), names[0]!);
    expect(readSession(se, SID)).toMatchObject({ present: false, seq: { compacted: 1 } });
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    expect(pendingOf(se, names[1]!)?.id).toMatch(/-compacted-2$/);
  });
});

describe('送り直し（片付けの flushCompactions）', () => {
  test('子が起きなかった回を、2 分の後に同じ id・時刻で送る（その時に印を読む）', async () => {
    const { se, transcript } = await launched();
    const { detach } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 42, 4));
    const got = compactedPuts();
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + RESEND_AFTER_MS - 1) }, fake.url);
    expect(got()).toEqual([]);
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + RESEND_AFTER_MS) }, fake.url);
    expect(got().map(r => [r.body.detail, Date.parse(String(r.body.sentAt))])).toEqual([[{ trigger: 'auto', preTokens: 42, postTokens: 4 }, Date.parse(NOW)]]);
    expect(pendingCompactions(se)).toBe(0);
  });

  test('castlist が答えなければ控えを残し（決めた detail も）、後で送る', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 8, 2));
    fake.intercept = seen => seen.path.startsWith('/api/events/') ? 'drop' : undefined;
    await sendCompacted(clocked(se), names[0]!);
    expect(pendingOf(se, names[0]!)?.detail).toEqual({ trigger: 'auto', preTokens: 8, postTokens: 2 });
    fake.intercept = undefined;
    const got = compactedPuts();
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + RESEND_AFTER_MS) }, fake.url);
    expect(got().map(r => r.body.detail)).toEqual([{ trigger: 'auto', preTokens: 8, postTokens: 2 }]);
    expect(pendingCompactions(se)).toBe(0);
  });

  test('届いたのに答えを失った回は、送り直しが同じ本文なので 200 で 1 件のまま（時計が進んでも）', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 8, 2));
    const p = pendingOf(se, names[0]!)!;
    // 子が決めて控えに書き、送って届いたが、答えを受ける前に止まった。
    se.state.write(`compactions/${names[0]!}.jsonc`, { ...p, detail: { trigger: 'auto', preTokens: 8, postTokens: 2 } });
    const first = await putRecord(se, fake.url, 'events', p.id, { by: p.by, type: 'compacted', detail: { trigger: 'auto', preTokens: 8, postTokens: 2 } }, new Date(p.at));
    expect(first).toMatchObject({ kind: 'ok', code: 201 });
    const got = compactedPuts();
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + 60 * 60_000) }, fake.url);
    expect(got()).toHaveLength(1);
    expect(pendingCompactions(se)).toBe(0);
    expect(fake.requests().filter(r => r.method === 'PUT' && r.path === `/api/events/${p.id}`)).toHaveLength(2);
  });

  test('壊れた控え（null）が在っても、片付けは後ろの控えを送る', async () => {
    const { se, transcript } = await launched();
    const { detach } = detached();
    se.state.write('compactions/0-1.jsonc', null);
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 3, 1));
    const got = compactedPuts();
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + RESEND_AFTER_MS) }, fake.url);
    expect(got().map(r => r.body.detail)).toEqual([{ trigger: 'auto', preTokens: 3, postTokens: 1 }]);
  });

  test('長さの記録は、居る session の物は残し、終わった session で控えの無い物だけを消す', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    appendFileSync(transcript, boundary('2026-11-20T11:59:59.500Z', 1, 1));
    await sendCompacted(clocked(se), names[0]!);
    const starts = `compactions/${SID}.starts.jsonl`;
    await flushCompactions(se, fake.url);
    expect(se.state.lines(starts)).toHaveLength(1);
    await sessionEnd(se, endInput(SID));
    await flushCompactions(se, fake.url);
    expect(se.state.lines(starts)).toHaveLength(0);
  });

  test('断られた回（409）は、印を付けて残し、もう送らない（数えられる）', async () => {
    const { se, transcript } = await launched();
    const { detach, names } = detached();
    await sessionStart(se, startInput('compact', SID, transcript), undefined, detach);
    const p = pendingOf(se, names[0]!)!;
    await putRecord(se, fake.url, 'events', p.id, { by: p.by, type: 'compacted', detail: { other: true } }, new Date(p.at));
    await sendCompacted(clocked(se), names[0]!);
    expect(pendingOf(se, names[0]!)?.refused?.code).toBe(409);
    const got = compactedPuts();
    await flushCompactions({ ...se, now: () => new Date(Date.parse(NOW) + RESEND_AFTER_MS) }, fake.url);
    expect(got()).toEqual([]);
    expect(pendingCompactions(se)).toBe(1);
  });
});
