// 仕事の出来事（レビュー・done・merged・incident）を castlist の仕事の表（PutWork）へ送る（t-ytmq）。偽の castlist（fake-castlist.ts）を使い、本物の castlist には触らない。
// 送れなかった行の控え（work/pending.jsonc）と、片付けの送り直し（同じ id と送り手の時刻）、断りの分け方、セッションの登録のラベル、roleEnv も見る。
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { sessionStart } from '../src/commands/castlist.ts';
import { reportDone, reportIncident, reportMerged } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview, reportReview } from '../src/commands/staff.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { tidyUsage } from '../src/commands/usage.ts';
import { flushWork, MAX_AGE_MS, MAX_ATTEMPTS, readPendingWork, reviewWork, workId, WORK_LIVE_FILE, WORK_LOCK_FILE, WORK_REFUSED_FILE } from '../src/commands/work.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { readReviews, type Review } from '../src/reviews.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import type { NextAnswer, NextSeen } from './next-fake.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-000000000000';
const SID = 'bbbbbbbb-0000-4000-8000-000000000001';
const STAFF_SID = 'cccccccc-0000-4000-8000-000000000001';
const NOW = '2026-11-20T12:00:00.000Z';
const PR = 'https://github.com/o/r/pull/7';

let fake: FakeCastlist;

beforeAll(async () => {
  fake = await startCastlist(NOW);
});

afterAll(async () => {
  await fake.stop();
});

afterEach(() => {
  fake.intercept = undefined;
});

/** この後に偽の castlist が受けた、仕事の行を書く要求（intercept が答えた物は入らない）。 */
function mark(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since).filter(r => r.method === 'PUT' && r.path.startsWith('/api/work/'));
}

const startInput = (source: string, sid: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source, transcript_path: '/nonexistent/transcript.jsonl', cwd: '/w' });

const withEnv = (ctx: Context, extra: NodeJS.ProcessEnv): Context => ({ ...ctx, env: { ...ctx.env, ...extra } });

/** メンバーの周り: roster run-role が付ける環境変数（roleEnv）と、Claude Code の session id。 */
function member(w: World, key: string, address: string, sid: string): Context {
  const base = w.role(key, address);
  const env = roleEnv(requireRole(w.tpm, key), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  return { ...base, root: staffRoot(), env: { ...env, CLAUDE_CODE_SESSION_ID: sid } };
}

/** castlist を設定した世界で、TPM メンバーとメンバー 1 人（t-x7k2・session SID）を登録して名乗らせる。 */
async function launched(config: Record<string, unknown> = { castlist: fake.url }): Promise<{ w: World, tpm: Context, se: Context }> {
  const w = world(config);
  await startTpm(w.tpm);
  const tpm = withEnv(w.tpm, { CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:product-manager' });
  await sessionStart(tpm, startInput('startup', tpmSid));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const se = member(w, 't-x7k2', 'file:1', SID);
  await sessionStart(se, startInput('startup', SID));
  await hello(se);
  return { w, tpm, se };
}

/** メンバーが PR のレビューを頼み、起きた Staff Engineer メンバー（session STAFF_SID）が名乗るまで。staff はその周り。 */
async function reviewing(): Promise<{ w: World, tpm: Context, se: Context, staff: Context, page: () => Promise<string> }> {
  const { w, tpm, se } = await launched();
  await askReview(se, { url: PR, wait: 0 });
  const record = requireRole(w.tpm, 't-x7k2.staff');
  const staff = member(w, 't-x7k2.staff', record.address ?? '', STAFF_SID);
  await sessionStart(staff, startInput('startup', STAFF_SID));
  await hello(staff);
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-work-'))), 'p.html');
  writeFileSync(html, '<title>試し</title>');
  const page = async (): Promise<string> => (await pagePut(staff, html, { kind: 'review' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  return { w, tpm, se, staff, page };
}

/** 頼みの記録から欄を消す（前のバージョンの頼みに見立てる）。 */
function strip(ctx: Context, n: number, ...names: (keyof Review)[]): void {
  const r = readReviews(ctx).find(x => x.n === n);
  if (r !== undefined) ctx.state.write(`reviews/${n}.jsonc`, Object.fromEntries(Object.entries(r).filter(([k]) => !(names as string[]).includes(k))));
}

describe('roster report review', () => {
  test('頼んだメンバーの session を頼みに書き、判定で review の行を送る（by は頼んだメンバー・round 1・target は PR）', async () => {
    const { w, se, staff, page } = await reviewing();
    expect(readReviews(w.tpm)[0]?.askerSession).toBe(`claude.session:${SID}`);
    const puts = mark();
    await reportReview(staff, { url: await page(), verdict: 'concerns', summary: '気になる' });
    const [sent] = puts();
    expect(sent?.path).toBe(`/api/work/${workId(se, 'review', 1)}`);
    expect(sent?.status).toBe(201);
    expect(sent?.body).toMatchObject({ by: `claude.session:${SID}`, kind: 'review', key: 't-x7k2', verdict: 'concerns', round: 1, light: false, target: PR, targetKind: 'pr' });
    expect(sent?.body).not.toHaveProperty('incidentType');
    expect(readPendingWork(w.tpm)).toEqual([]);
    expect(w.tpm.state.read(WORK_LIVE_FILE)).toMatchObject({ at: expect.any(String) as unknown });
  });

  test('同じ PR の 2 度目の頼みは round 2', async () => {
    const { se, staff, page } = await reviewing();
    await reportReview(staff, { url: await page(), verdict: 'concerns', summary: '気になる' });
    await askReview(se, { url: PR, wait: 0 });
    const puts = mark();
    await reportReview(staff, { url: await page(), verdict: 'approve', summary: 'よい' });
    expect(puts().map(r => r.body)).toEqual([expect.objectContaining({ verdict: 'approve', round: 2 })]);
  });

  test('前のバージョンの頼み（session の無い記録）は、頼みのメッセージの送り手の起こしから castlist に聞いて by を決める', async () => {
    const { w, se, staff, page } = await reviewing();
    strip(w.tpm, 1, 'askerSession');
    const puts = mark();
    await reportReview(staff, { url: await page(), verdict: 'approve', summary: 'よい' });
    expect(puts().map(r => [r.path, r.status, r.body?.by])).toEqual([[`/api/work/${workId(se, 'review', 1)}`, 201, `claude.session:${SID}`]]);
  });

  test('by を引けない頼みは、控えに by の無いまま残し、引けない数に数える', async () => {
    const { w, tpm, staff, page } = await reviewing();
    strip(w.tpm, 1, 'askerSession', 'ask');
    // 頼みを渡した記録の行も無い（記録から消えた頼みに見立てる）。
    const log = join(w.tpm.state.dir, 'log.jsonl');
    writeFileSync(log, w.tpm.state.lines<{ heading: string }>('log.jsonl').filter(l => l.heading !== 'ask-review').map(l => `${JSON.stringify(l)}\n`).join(''));
    const puts = mark();
    await reportReview(staff, { url: await page(), verdict: 'approve', summary: 'よい' });
    expect(puts()).toEqual([]);
    expect(readPendingWork(w.tpm)).toEqual([expect.objectContaining({ review: 1, attempts: 1, body: expect.not.objectContaining({ by: expect.anything() as unknown }) as unknown })]);
    expect(await flushWork(tpm, fake.url)).toEqual({ sent: 0, kept: 1, refused: 0, unresolved: 1 });
    expect(readPendingWork(w.tpm)[0]?.attempts).toBe(2);
  });

  test('頼んだ後にメンバーを起こし直し、頼みの ask が新しい起こしの行に替わっても、頼んだ回の行の起こしと時刻で by を引く', async () => {
    const { w, se, staff, page } = await reviewing();
    strip(w.tpm, 1, 'askerSession');
    // Staff Engineer メンバーを起こし直した時の行に見立てる: 送り手は頼んだメンバーの今の（新しい）起こしで、時刻も後。
    w.tpm.state.append('log.jsonl', { at: '2026-11-21T00:00:00.000Z', key: 't-x7k2', heading: 'ask-review', from: 'x', to: 'file:9', text: `【ask-review】${BRIEF} 頼み: #1 ${PR}`, id: 'relaunched-ask', sender: { key: 't-x7k2', launch: 'launch-new' } });
    const r = readReviews(w.tpm).find(x => x.n === 1);
    if (r !== undefined) w.tpm.state.write('reviews/1.jsonc', { ...r, ask: 'relaunched-ask' });
    const puts = mark();
    await reportReview(staff, { url: await page(), verdict: 'approve', summary: 'よい' });
    expect(puts().map(x => [x.path, x.status, x.body?.by])).toEqual([[`/api/work/${workId(se, 'review', 1)}`, 201, `claude.session:${SID}`]]);
  });

  test('PR の target は、揃えた URL（後ろの /files を落とす）', async () => {
    const { se } = await launched();
    const review: Review = { n: 1, key: 't-x7k2', url: `${PR}/files`, by: 'x', askedAt: NOW, verdict: 'approve', reviewedAt: NOW };
    expect(reviewWork(se, review, [review], NOW).body).toMatchObject({ target: PR, targetKind: 'pr' });
  });
});

describe('roster report done・merged・incident', () => {
  test('done は送ったメッセージの id の行（by は自分の session・時刻は送った時刻）', async () => {
    const { se } = await launched();
    const puts = mark();
    await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    const line = se.state.lines<{ id: string, at: string, heading: string }>('log.jsonl').filter(l => l.heading === 'done').at(-1);
    const [sent] = puts();
    expect(sent?.path).toBe(`/api/work/${workId(se, 'msg', line?.id ?? '')}`);
    expect(sent?.body).toMatchObject({ by: `claude.session:${SID}`, kind: 'done', key: 't-x7k2', occurredAt: expect.stringMatching(/^2026-11-20T/) as unknown });
    expect(Date.parse(String(sent?.body?.occurredAt))).toBe(Date.parse(line?.at ?? ''));
    expect(Object.keys(sent?.body ?? {}).sort()).toEqual(['by', 'issuer', 'key', 'kind', 'occurredAt', 'sentAt']);
  });

  test('merged は PR を target（pr）に持つ', async () => {
    const { se } = await launched();
    const puts = mark();
    await reportMerged(se, { pr: PR, note: '入れた', unchecked: '試し' });
    expect(puts().map(r => r.body)).toEqual([expect.objectContaining({ kind: 'merged', target: PR, targetKind: 'pr', by: `claude.session:${SID}` })]);
  });

  test('incident は台帳の番号の行で、--type と tag を持つ', async () => {
    const { se } = await launched();
    const puts = mark();
    const out = await reportIncident(se, { text: 'guard が止めた', type: 'safety', tags: ['guard'], severe: false });
    const n = Number(/#(\d+)/.exec(out[0] ?? '')?.[1]);
    expect(puts().map(r => [r.path, r.body])).toEqual([[`/api/work/${workId(se, 'incident', n)}`, expect.objectContaining({ kind: 'incident', incidentType: 'safety', tags: ['guard'], key: 't-x7k2' })]]);
  });

  test('castlist を設定していなければ、何も送らず控えも書かない', async () => {
    const { w, se } = await launched({});
    const before = fake.requests().length;
    await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    expect(fake.requests().length).toBe(before);
    expect(readPendingWork(w.tpm)).toEqual([]);
  });
});

describe('控えと送り直し', () => {
  /** 仕事の行の要求に、answer で答える（intercept）。受けた要求を返す。 */
  function answering(answer: NextAnswer | 'drop'): NextSeen[] {
    const seen: NextSeen[] = [];
    fake.intercept = (r) => {
      if (!(r.method === 'PUT' && r.path.startsWith('/api/work/'))) return undefined;
      seen.push(r);
      return answer;
    };
    return seen;
  }

  test('castlist が応えない時は控え、片付けが同じ id と同じ送り手の時刻で送り直す', async () => {
    const { w, tpm, se } = await launched();
    const dropped = answering('drop');
    // 送れなくても、命令は止まらずに終わる。
    expect((await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] })).at(-1)).toMatch(/^状態: /);
    const [pending] = readPendingWork(w.tpm);
    expect(pending?.id).toMatch(/^w-[0-9a-f]{8}-msg-/);
    expect(w.tpm.state.read(WORK_LIVE_FILE)).toBeUndefined();
    fake.intercept = undefined;
    w.pass(10 * 60 * 1000);
    const puts = mark();
    await tidyUsage(tpm, { force: true });
    const [resent] = puts();
    expect(resent?.path).toBe(`/api/work/${pending?.id ?? ''}`);
    expect(resent?.status).toBe(201);
    expect(resent?.body?.sentAt).toBe(dropped[0]?.body?.sentAt);
    expect(Date.parse(String(resent?.body?.sentAt))).toBe(Date.parse(pending?.sentAt ?? ''));
    expect(readPendingWork(w.tpm)).toEqual([]);
    expect(w.tpm.state.read(WORK_LIVE_FILE)).toBeDefined();
  });

  test('仕事の口を持たない castlist（404）は控えに残す', async () => {
    const { w, se } = await launched();
    answering({ status: 404, type: 'UnknownOperationException', body: '知らない道' });
    await reportIncident(se, { text: '落ちた', type: 'reliability', tags: [], severe: false });
    expect(readPendingWork(w.tpm)).toHaveLength(1);
    expect(w.tpm.state.lines(WORK_REFUSED_FILE)).toEqual([]);
  });

  test('by のセッションを castlist が知らない（ref-not-found の 400）は控えに残し、登録の後の送り直しで通る', async () => {
    const { w, tpm, se } = await launched();
    const stranger = withEnv(se, { CLAUDE_CODE_SESSION_ID: 'dddddddd-0000-4000-8000-000000000001' });
    const puts = mark();
    await reportIncident(stranger, { text: '落ちた', type: 'efficiency', tags: [], severe: false });
    expect(puts().map(r => r.status)).toEqual([400]);
    expect(readPendingWork(w.tpm)).toHaveLength(1);
    expect(w.tpm.state.lines(WORK_REFUSED_FILE)).toEqual([]);
    await sessionStart(stranger, startInput('startup', 'dddddddd-0000-4000-8000-000000000001'));
    expect(await flushWork(tpm, fake.url)).toEqual({ sent: 1, kept: 0, refused: 0, unresolved: 0 });
  });

  test('ほかの断り（形の誤りの 400・409）は work-refused.jsonl に残して控えから外す', async () => {
    const { w, se } = await launched();
    answering({ status: 400, type: 'ValidationException', body: 'done に target は付けない' });
    await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    answering({ status: 409, type: 'Conflict', body: '同じ id で本文が違う' });
    await reportIncident(se, { text: '落ちた', type: 'reliability', tags: [], severe: false });
    expect(readPendingWork(w.tpm)).toEqual([]);
    expect(w.tpm.state.lines<{ code: number, id: string }>(WORK_REFUSED_FILE).map(l => [l.code, l.id.split('-')[2]])).toEqual([[400, 'msg'], [409, 'incident']]);
  });

  test('鍵の file が空（書いている途中の鍵）なら、取られているとみなして待ち、外れてから書く（行を失わない）', async () => {
    const { w, se } = await launched();
    const lock = join(w.tpm.state.dir, WORK_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, '');
    answering('drop');
    setTimeout(() => rmSync(lock, { force: true }), 200);
    await reportIncident(se, { text: '落ちた', type: 'reliability', tags: [], severe: false });
    expect(readPendingWork(w.tpm).map(i => i.id)).toEqual([expect.stringMatching(/-incident-\d+$/)]);
    expect(existsSync(lock)).toBe(false);
  });

  test('残った古い鍵（空でも）は、中身が変わっていないのを確かめて外し、先へ進む', async () => {
    const { w, se } = await launched();
    const lock = join(w.tpm.state.dir, WORK_LOCK_FILE);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, '');
    const old = new Date(Date.now() - 60 * 1000);
    utimesSync(lock, old, old);
    const puts = mark();
    await reportIncident(se, { text: '落ちた', type: 'reliability', tags: [], severe: false });
    expect(puts().map(r => r.status)).toEqual([201]);
    expect(existsSync(lock)).toBe(false);
  });

  test(`${MAX_ATTEMPTS} 回試した行・7 日たった行は、諦めて work-refused.jsonl に移す`, async () => {
    const { w, tpm } = await launched();
    const body = { kind: 'done' as const, occurredAt: NOW, key: 't-x7k2', by: 'claude.session:ffffffff-0000-4000-8000-000000000001' };
    w.tpm.state.write('work/pending.jsonc', { items: [
      { id: 'w-x-msg-a', sentAt: NOW, body, attempts: MAX_ATTEMPTS, queuedAt: NOW },
      { id: 'w-x-msg-b', sentAt: NOW, body, attempts: 1, queuedAt: new Date(Date.parse(NOW) - MAX_AGE_MS).toISOString() },
      { id: 'w-x-review-1', sentAt: NOW, review: 99, body: { ...body, by: undefined, kind: 'review' as const, verdict: 'approve' }, attempts: MAX_ATTEMPTS, queuedAt: NOW },
      { id: 'w-x-msg-c', sentAt: NOW, body, attempts: 3, queuedAt: NOW },
    ] });
    expect(await flushWork(tpm, fake.url)).toEqual({ sent: 0, kept: 1, refused: 3, unresolved: 0 });
    expect(w.tpm.state.lines<{ id: string, reason: string }>(WORK_REFUSED_FILE).map(l => [l.id, l.reason])).toEqual([['w-x-msg-a', 'expired'], ['w-x-msg-b', 'expired'], ['w-x-review-1', 'unresolved']]);
    // 残った行は、ref-not-found で 1 回試した数が足される。
    expect(readPendingWork(w.tpm)).toEqual([expect.objectContaining({ id: 'w-x-msg-c', attempts: 4 })]);
  });

  test('1 回の送り直しでは、by の分かっている行を先に送る', async () => {
    const { w, tpm, se } = await launched();
    const by = `claude.session:${SID}`;
    w.tpm.state.write('work/pending.jsonc', { items: [
      { id: 'w-x-review-7', sentAt: NOW, review: 99, body: { kind: 'review', occurredAt: NOW, key: 't-x7k2', verdict: 'approve' }, attempts: 0, queuedAt: NOW },
      { id: workId(se, 'msg', 'first'), sentAt: NOW, body: { by, kind: 'done', occurredAt: NOW, key: 't-x7k2' }, attempts: 0, queuedAt: NOW },
    ] });
    const puts = mark();
    expect(await flushWork(tpm, fake.url)).toEqual({ sent: 1, kept: 1, refused: 0, unresolved: 1 });
    expect(puts().map(r => r.path)).toEqual([`/api/work/${workId(se, 'msg', 'first')}`]);
  });
});

describe('セッションの登録のラベルとメンバーの環境', () => {
  test('CLAUDE_CODE_AUTO_COMPACT_WINDOW が在れば、登録のラベル tpm.compact-window に入れる。空・無しなら入れない', async () => {
    const { w } = await launched();
    const since = fake.requests().length;
    const base = member(w, 't-x7k2', 'file:1', 'eeeeeeee-0000-4000-8000-000000000001');
    await sessionStart(withEnv(base, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000' }), startInput('startup', 'eeeeeeee-0000-4000-8000-000000000001'));
    await sessionStart(withEnv(base, { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '' }), startInput('startup', 'eeeeeeee-0000-4000-8000-000000000002'));
    await sessionStart(base, startInput('startup', 'eeeeeeee-0000-4000-8000-000000000003'));
    const labels = fake.requests().slice(since).filter(r => r.method === 'POST' && r.path === '/api/sessions').map(r => (r.body?.labels as Record<string, string>)['tpm.compact-window']);
    expect(labels).toEqual(['400000', undefined, undefined]);
  });

  test('CLAUDE_CODE_EXPERIMENTAL_CODE_MODE が 1 なら、登録のラベル tpm.code-mode を on に、ほか（0・空・無し）なら off にする（AI-60）', async () => {
    const { w } = await launched();
    const since = fake.requests().length;
    const base = member(w, 't-x7k2', 'file:1', 'eeeeeeee-0000-4000-8000-000000000011');
    await sessionStart(withEnv(base, { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' }), startInput('startup', 'eeeeeeee-0000-4000-8000-000000000011'));
    await sessionStart(withEnv(base, { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '0' }), startInput('startup', 'eeeeeeee-0000-4000-8000-000000000012'));
    await sessionStart(withEnv(base, { CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '' }), startInput('startup', 'eeeeeeee-0000-4000-8000-000000000013'));
    await sessionStart(base, startInput('startup', 'eeeeeeee-0000-4000-8000-000000000014'));
    const labels = fake.requests().slice(since).filter(r => r.method === 'POST' && r.path === '/api/sessions').map(r => (r.body?.labels as Record<string, string>)['tpm.code-mode']);
    expect(labels).toEqual(['on', 'off', 'off', 'off']);
  });

  test('--code-mode で振ったメンバーは、roleEnv を通って tpm.code-mode: on で登録される（AI-60）', async () => {
    const { w, tpm } = await launched();
    await assign(tpm, 't-c0de', { ...SE, codeMode: true });
    const since = fake.requests().length;
    const sid = 'eeeeeeee-0000-4000-8000-000000000021';
    await sessionStart(member(w, 't-c0de', 'file:2', sid), startInput('startup', sid));
    const post = fake.requests().slice(since).find(r => r.method === 'POST' && r.path === '/api/sessions');
    expect((post?.body?.labels as Record<string, string>)['tpm.code-mode']).toBe('on');
  });

  test('roleEnv は、受け継いだ CLAUDE_CODE_AUTO_COMPACT_WINDOW を渡さない', async () => {
    const { w } = await launched({});
    const env = roleEnv(requireRole(w.tpm, 't-x7k2'), w.project, w.tpm.state.dir, w.tpm.root, { PATH: '/bin', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' });
    expect(env).toHaveProperty('CLAUDE_CODE_AUTO_COMPACT_WINDOW', undefined);
  });

  test('roleEnv は、名簿の compactWindow を CLAUDE_CODE_AUTO_COMPACT_WINDOW にして渡す（受け継いだ値より名簿の値）', async () => {
    const { w } = await launched({});
    const record = { ...requireRole(w.tpm, 't-x7k2'), compactWindow: '300000' };
    const env = roleEnv(record, w.project, w.tpm.state.dir, w.tpm.root, { PATH: '/bin', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000' });
    expect(env).toHaveProperty('CLAUDE_CODE_AUTO_COMPACT_WINDOW', '300000');
  });
});
