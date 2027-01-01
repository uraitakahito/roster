// 仕事の出来事の送り足し（roster castlist work-backfill。t-ytmq の計画 4 の段 4）。偽の castlist（fake-castlist.ts）を使い、本物の castlist には触らない。
// 記録（reviews/・log.jsonl・台帳）は試験が直に書き、セッションは hook（sessionStart）で偽の castlist に登録する。
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { issuerOf } from '../src/castlist.ts';
import { sessionStart } from '../src/commands/castlist.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { WORK_BACKFILL_FILE, workBackfill } from '../src/commands/work-backfill.ts';
import { workId, WORK_LIVE_FILE, WORK_PENDING_FILE, WORK_REFUSED_FILE } from '../src/commands/work.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { projectName, writeIncident, type Incident } from '../src/incidents.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { TpmError } from '../src/skill-sets.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-000000000000';
const SID = 'bbbbbbbb-0000-4000-8000-000000000001';
const NOW = '2026-11-20T12:00:00.000Z';
/** 生きた送りが初めて通った時刻（境）。 */
const LIVE = '2026-11-20T14:00:00.000Z';
const PR = 'https://github.com/o/r/pull/7';
/** 境より前の時刻（NOW から min 分後）。 */
const at = (min: number): string => new Date(Date.parse(NOW) + min * 60_000).toISOString();

let fake: FakeCastlist;

beforeAll(async () => {
  fake = await startCastlist(NOW);
});

afterAll(async () => {
  await fake.stop();
});

/**
 * この後に偽の castlist が受けた要求のうち、書く要求（GET 以外）。待ち（/api/waits/）は数えない: 下ごしらえの命令が状態を替えた時の送りは
 * 裏で進み（wait-send.ts）、記録から送り足す命令の後に届くことがある。送り足す命令は待ちを送らない。
 */
function writes(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since).filter(r => r.method !== 'GET' && !r.path.startsWith('/api/waits/'));
}

const startInput = (sid: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source: 'startup', transcript_path: '/nonexistent/transcript.jsonl', cwd: '/w' });

/** castlist を設定した世界で、TPM メンバーとメンバー t-x7k2（session SID）を登録する。launch はメンバーの起こしの id。 */
async function launched(): Promise<{ w: World, tpm: Context, launch: string }> {
  const w = world({ castlist: fake.url });
  await startTpm(w.tpm);
  const tpm = { ...w.tpm, env: { ...w.tpm.env, CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:product-manager' } };
  await sessionStart(tpm, startInput(tpmSid));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const se = member(w, SID);
  await sessionStart(se, startInput(SID));
  await hello(se);
  return { w, tpm, launch: requireRole(w.tpm, 't-x7k2').launch ?? '' };
}

/** メンバー t-x7k2 の周り（session sid）。 */
function member(w: World, sid: string): Context {
  const base = w.role('t-x7k2', 'file:1');
  const env = roleEnv(requireRole(w.tpm, 't-x7k2'), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  return { ...base, root: staffRoot(), env: { ...env, CLAUDE_CODE_SESSION_ID: sid } };
}

/** 送った記録の行（log.jsonl）を足す。sender が無ければ前のバージョンの行。 */
function logLine(ctx: Context, id: string, heading: string, when: string, text: string, sender?: { key: string, launch?: string }): void {
  ctx.state.append('log.jsonl', { at: when, key: 't-x7k2', heading, from: '計画と実装', to: 'tpm', text, id, ...(sender === undefined ? {} : { sender }) });
}

/** 台帳の件を足す。 */
function incident(ctx: Context, n: number, fields: Partial<Incident>): void {
  writeIncident(ctx, { n, at: at(30), project: projectName(ctx), key: 't-x7k2', by: 't-x7k2', role: 'software-engineer', source: 'report', type: 'safety', text: '起きた', tags: ['guard'], severe: false, status: 'open', ...fields });
}

/** 境を書く（生きた送りが通った印）。 */
const live = (ctx: Context): void => ctx.state.write(WORK_LIVE_FILE, { at: LIVE });

describe('roster castlist work-backfill', () => {
  test('dry-run は by を引いて数を出すだけで、PUT も控えも書かない', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    const puts = writes();
    const r = await workBackfill(tpm, { dryRun: true });
    expect(r.status).toBe(0);
    expect(r.counts.done.launch).toBe(1);
    expect(r.sent).toBeUndefined();
    expect(puts()).toEqual([]);
    expect(tpm.state.read(WORK_BACKFILL_FILE)).toBeUndefined();
    expect(r.lines.at(-1)).toMatch(/dry-run なので送っていない（送る物 1 件/);
  });

  test('起こしの分かる done・merged・レビューは、起こしで引いて送る（id・本文は生きた送りと同じ作り）', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm2', 'merged', at(20), `【merged】${PR} 入れた`, { key: 't-x7k2', launch });
    logLine(tpm, 'ask1', 'ask-review', at(5), '【ask-review】見て', { key: 't-x7k2', launch });
    tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-x7k2', url: PR, by: '計画と実装', askedAt: at(5), ask: 'ask1', verdict: 'approve', reviewedAt: at(15) });
    const puts = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.counts.review.launch + r.counts.done.launch + r.counts.merged.launch).toBe(3);
    expect(r.sent).toEqual({ created: 3, same: 0, refused: 0, notSent: 0 });
    const byPath = new Map(puts().map(p => [p.path, p.body]));
    expect(byPath.get(`/api/work/${workId(tpm, 'msg', 'm1')}`)).toMatchObject({ by: `claude.session:${SID}`, kind: 'done', key: 't-x7k2' });
    expect(byPath.get(`/api/work/${workId(tpm, 'msg', 'm2')}`)).toMatchObject({ kind: 'merged', target: PR, targetKind: 'pr' });
    expect(byPath.get(`/api/work/${workId(tpm, 'review', 1)}`)).toMatchObject({ kind: 'review', verdict: 'approve', round: 1, light: false, target: PR, targetKind: 'pr', by: `claude.session:${SID}` });
    expect(Date.parse(String(byPath.get(`/api/work/${workId(tpm, 'review', 1)}`)?.occurredAt))).toBe(Date.parse(at(15)));
  });

  test('頼んだメンバーを、頼んだ後に起こし直しても（頼みの ask が新しい行に替わっても）、頼んだ時の起こしで引く', async () => {
    const { w, tpm, launch } = await launched();
    live(tpm);
    // 起こし直したメンバー（別の起こし・別の session）。
    const again = { ...member(w, 'bbbbbbbb-0000-4000-8000-000000000009'), env: { ...member(w, 'bbbbbbbb-0000-4000-8000-000000000009').env, ROSTER_LAUNCH: 'launch-again' } };
    await sessionStart(again, startInput('bbbbbbbb-0000-4000-8000-000000000009'));
    logLine(tpm, 'ask1', 'ask-review', at(5), `【ask-review】https://example.com/brief 頼み: #1 ${PR}`, { key: 't-x7k2', launch });
    logLine(tpm, 'ask2', 'ask-review', at(30), `【ask-review】https://example.com/brief2 頼み: #1 ${PR}`, { key: 't-x7k2', launch: 'launch-again' });
    tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-x7k2', url: `${PR}/files`, by: '計画と実装', askedAt: at(5), ask: 'ask2', verdict: 'approve', reviewedAt: at(40) });
    const puts = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.counts.review.launch).toBe(1);
    expect(puts().map(p => p.body)).toEqual([expect.objectContaining({ kind: 'review', by: `claude.session:${SID}`, target: PR, targetKind: 'pr' })]);
  });

  test('起こしの無い行は Key と時刻で引く。2 人当たれば ambiguous、居なければ not-found で、どちらも送らない', async () => {
    const { w, tpm } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2' });
    logLine(tpm, 'm2', 'done', at(11), '【done】済んだ', { key: 't-none' });
    let r = await workBackfill(tpm, { dryRun: true });
    expect(r.counts.done).toMatchObject({ 'time': 1, 'not-found': 1, 'ambiguous': 0 });
    // 同じ Key の 2 人目のセッション（別の session）が居れば、決まらない。
    await sessionStart(member(w, 'bbbbbbbb-0000-4000-8000-000000000002'), startInput('bbbbbbbb-0000-4000-8000-000000000002'));
    const puts = writes();
    r = await workBackfill(tpm, { yes: true });
    expect(r.counts.done).toMatchObject({ 'time': 0, 'not-found': 1, 'ambiguous': 1 });
    expect(r.sent).toEqual({ created: 0, same: 0, refused: 0, notSent: 0 });
    expect(puts()).toEqual([]);
  });

  test('境（live-since）の時刻とその後に起きた物は送らない。控え（pending）に在る id も送らない', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm2', 'done', LIVE, '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm3', 'done', at(200), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm4', 'done', at(12), '【done】済んだ', { key: 't-x7k2', launch });
    tpm.state.write(WORK_PENDING_FILE, { items: [{ id: workId(tpm, 'msg', 'm4'), sentAt: at(12), body: {} }] });
    const puts = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.skipped).toEqual({ pending: 1, live: 0, refused: 0 });
    expect(puts().map(p => p.path)).toEqual([`/api/work/${workId(tpm, 'msg', 'm1')}`]);
  });

  test('台帳は、この project の report の件だけ（種類と tag を持つ）。Key と役割で引く', async () => {
    const { tpm } = await launched();
    live(tpm);
    incident(tpm, 1, {});
    incident(tpm, 2, { source: 'add' });
    incident(tpm, 3, { source: 'remaining', type: undefined });
    incident(tpm, 4, { project: 'other-project' });
    incident(tpm, 5, { source: 'watch' });
    incident(tpm, 6, { source: 'human-hand' });
    const puts = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.counts.incident.time).toBe(1);
    expect(puts().map(p => [p.path, p.body])).toEqual([[`/api/work/${workId(tpm, 'incident', 1)}`, expect.objectContaining({ kind: 'incident', incidentType: 'safety', tags: ['guard'], by: `claude.session:${SID}` })]]);
  });

  test('2 度目は同じ送り手の時刻で送り、全て 200。生きた送りで castlist に在る id は送らない', async () => {
    const { w, tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    incident(tpm, 1, {});
    const first = writes();
    expect((await workBackfill(tpm, { yes: true })).sent).toEqual({ created: 2, same: 0, refused: 0, notSent: 0 });
    const sentAt = first().map(p => p.body?.sentAt);
    w.pass(60 * 60 * 1000);
    // 生きた送りが、境の直後に、控えに溜まっていた境より前の行を送った物（送り足しの控えに無い）。
    await fake.send('PUT', `/api/work/${encodeURIComponent(workId(tpm, 'msg', 'live1'))}`, { issuer: issuerOf(tpm), by: `claude.session:${SID}`, kind: 'done', key: 't-x7k2', occurredAt: at(40), sentAt: LIVE });
    logLine(tpm, 'live1', 'done', at(40), '【done】済んだ', { key: 't-x7k2', launch });
    const second = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.sent).toEqual({ created: 0, same: 2, refused: 0, notSent: 0 });
    expect(r.skipped.live).toBe(1);
    expect(second().map(p => [p.status, p.body?.sentAt])).toEqual(sentAt.map(s => [200, s]));
    expect(tpm.state.lines(WORK_REFUSED_FILE)).toEqual([]);
  });

  test('生きた送りが諦めた行（unresolved・expired）は、境の後でも同じ id で送り直し、別に数える', async () => {
    const { w, tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(200), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'ask1', 'ask-review', at(150), `【ask-review】https://example.com/brief 頼み: #1 ${PR}`, { key: 't-x7k2', launch });
    tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-x7k2', url: PR, by: '計画と実装', askedAt: at(150), ask: 'ask1', verdict: 'concerns', reviewedAt: at(210) });
    logLine(tpm, 'm2', 'done', at(220), '【done】済んだ', { key: 't-x7k2', launch });
    const refused = (id: string, reason: string, by?: string): void => tpm.state.append(WORK_REFUSED_FILE, { at: at(300), id, reason, error: '諦めた', body: { kind: 'done', ...(by === undefined ? {} : { by }) } });
    refused(workId(tpm, 'msg', 'm1'), 'expired', `claude.session:${SID}`);
    refused(workId(tpm, 'review', 1), 'unresolved');
    // ほかの断り（409 など）と、記録に無い id は送り直さない。
    tpm.state.append(WORK_REFUSED_FILE, { at: at(300), id: workId(tpm, 'msg', 'm2'), code: 409, error: '同じ id で本文が違う', body: {} });
    refused(workId(tpm, 'msg', 'gone'), 'expired');
    w.pass(5 * 60 * 60 * 1000);
    const puts = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.retried).toEqual({ matched: 2, unmatched: 1 });
    expect(r.counts.done.recorded).toBe(1);
    expect(r.counts.review.launch).toBe(1);
    expect(r.lines.join('\n')).toMatch(/諦めた行.*送り直す 2.*記録に見当たらない 1/);
    expect(puts().map(p => [p.path, p.status, p.body?.by])).toEqual([
      [`/api/work/${workId(tpm, 'review', 1)}`, 201, `claude.session:${SID}`],
      [`/api/work/${workId(tpm, 'msg', 'm1')}`, 201, `claude.session:${SID}`],
    ]);
    // 2 度目は同じ本文で 200。
    const again = writes();
    expect((await workBackfill(tpm, { yes: true })).sent).toEqual({ created: 0, same: 2, refused: 0, notSent: 0 });
    expect(again().map(p => p.status)).toEqual([200, 200]);
  });

  test('--yes が無ければ、dry-run と同じ数を出して status 2 で止め、送らず控えも書かない', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    const puts = writes();
    const r = await workBackfill(tpm);
    const dry = await workBackfill(tpm, { dryRun: true });
    expect(r.status).toBe(2);
    expect(r.counts).toEqual(dry.counts);
    expect(r.lines.slice(0, -1)).toEqual(dry.lines.slice(0, -1));
    expect(r.lines.at(-1)).toMatch(/--yes を付けて打つ/);
    expect(puts()).toEqual([]);
    expect(tpm.state.read(WORK_BACKFILL_FILE)).toBeUndefined();
  });

  test('前に castlist が断った行（諦めた行でない物。送り足しが書いた物も）は送らず「前に断られた」に数える。2 度目も断りの行を足さない', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm2', 'done', at(11), '【done】済んだ', { key: 't-x7k2', launch });
    logLine(tpm, 'm3', 'done', at(12), '【done】済んだ', { key: 't-x7k2', launch });
    // m2 は生きた送りが 409 で断られた。m3 は諦めた後に断られた（断られた方が勝つ）。
    tpm.state.append(WORK_REFUSED_FILE, { at: at(20), id: workId(tpm, 'msg', 'm2'), code: 409, error: '同じ id で本文が違う', body: {} });
    tpm.state.append(WORK_REFUSED_FILE, { at: at(20), id: workId(tpm, 'msg', 'm3'), reason: 'expired', error: '諦めた', body: {} });
    tpm.state.append(WORK_REFUSED_FILE, { at: at(21), id: workId(tpm, 'msg', 'm3'), code: 400, error: '形が違う', body: {} });
    // m1 は送り足しが送り、castlist が断る（400）。
    fake.intercept = r => r.method === 'PUT' && r.path.startsWith('/api/work/') ? { status: 400, type: 'ValidationException', body: '形が違う' } : undefined;
    try {
      const first = await workBackfill(tpm, { yes: true });
      expect(first.skipped.refused).toBe(2);
      expect(first.sent).toEqual({ created: 0, same: 0, refused: 1, notSent: 0 });
      expect(first.lines.join('\n')).toMatch(/前に断られた（work-refused.jsonl）2/);
    }
    finally {
      fake.intercept = undefined;
    }
    const lines = tpm.state.lines(WORK_REFUSED_FILE).length;
    const puts = writes();
    const second = await workBackfill(tpm, { yes: true });
    expect(second.skipped.refused).toBe(3);
    expect(second.retried.matched).toBe(0);
    expect(puts()).toEqual([]);
    expect(tpm.state.lines(WORK_REFUSED_FILE)).toHaveLength(lines);
  });

  test('2 度目は、前に送った本文（by も）をそのまま送る。引き直すと決まらなくなっても 200', async () => {
    const { w, tpm } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2' });
    const first = writes();
    expect((await workBackfill(tpm, { yes: true })).counts.done.time).toBe(1);
    expect(tpm.state.read<{ items: Record<string, { body: { by: string } }> }>(WORK_BACKFILL_FILE)?.items[workId(tpm, 'msg', 'm1')]?.body.by).toBe(`claude.session:${SID}`);
    // 同じ Key の 2 人目が居ると、時刻で引くと決まらない。
    await sessionStart(member(w, 'bbbbbbbb-0000-4000-8000-000000000002'), startInput('bbbbbbbb-0000-4000-8000-000000000002'));
    expect((await workBackfill(tpm, { dryRun: true })).counts.done).toMatchObject({ stored: 1, ambiguous: 0 });
    const second = writes();
    const r = await workBackfill(tpm, { yes: true });
    expect(r.sent).toEqual({ created: 0, same: 1, refused: 0, notSent: 0 });
    expect(second().map(p => p.body)).toEqual([first()[0]?.body]);
  });

  test('merged の初めの語が PR と読めなければ、target を付けない', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'merged', at(10), '【merged】入れた（PR の URL を書き忘れた）', { key: 't-x7k2', launch });
    const puts = writes();
    await workBackfill(tpm, { yes: true });
    const [sent] = puts();
    expect(sent?.body).toMatchObject({ kind: 'merged' });
    expect(sent?.body).not.toHaveProperty('target');
    expect(sent?.body).not.toHaveProperty('targetKind');
  });

  test('live-since が無ければ、--until が無い限り断る。dry-run は今を境にする', async () => {
    const { w, tpm, launch } = await launched();
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    w.pass(60 * 60 * 1000);
    await expect(workBackfill(tpm, { yes: true })).rejects.toThrow(TpmError);
    await expect(workBackfill(tpm, { yes: true })).rejects.toThrow(/--until/);
    const dry = await workBackfill(tpm, { dryRun: true });
    expect(dry.lines[0]).toMatch(/dry-run は今を境にした/);
    expect(dry.counts.done.launch).toBe(1);
    const puts = writes();
    const r = await workBackfill(tpm, { until: at(11), yes: true });
    expect(r.sent?.created).toBe(1);
    expect(puts()).toHaveLength(1);
    await expect(workBackfill(tpm, { until: 'きのう', yes: true })).rejects.toThrow(/ISO 8601/);
  });

  test('castlist が応えなければ、送る前に止めて status 1', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'm1', 'done', at(10), '【done】済んだ', { key: 't-x7k2', launch });
    fake.intercept = () => 'drop';
    try {
      const r = await workBackfill(tpm, { yes: true });
      expect(r.status).toBe(1);
      expect(r.lines.at(-1)).toMatch(/応えない/);
      expect(tpm.state.read(WORK_BACKFILL_FILE)).toBeUndefined();
    }
    finally {
      fake.intercept = undefined;
    }
  });

  test('レビューの by を引く時に castlist が混んでいれば（503）、混んでいると言って status 1', async () => {
    const { tpm, launch } = await launched();
    live(tpm);
    logLine(tpm, 'ask1', 'ask-review', at(5), `【ask-review】https://example.com/brief 頼み: #1 ${PR}`, { key: 't-x7k2', launch });
    tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-x7k2', url: PR, by: '計画と実装', askedAt: at(5), ask: 'ask1', verdict: 'approve', reviewedAt: at(15) });
    fake.intercept = r => r.method === 'GET' && r.path === '/api/sessions' ? { status: 503, type: 'Unavailable', body: '混んでいる' } : undefined;
    try {
      const r = await workBackfill(tpm, { yes: true });
      expect(r.status).toBe(1);
      expect(r.lines.at(-1)).toMatch(/混んでいる（503）/);
    }
    finally {
      fake.intercept = undefined;
    }
  });
});
