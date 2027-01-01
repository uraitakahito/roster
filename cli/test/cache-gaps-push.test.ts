// リクエストの間隔と cache（request interval）の生きた送り（使用量の取り込みと同じ読みの回）と、送り足し（roster castlist interval-backfill）。AI-75・t-wbzy。
// 控えの行は前の名の欄（gapMs）のままで、castlist 4.0.0 の口（PUT /api/request-intervals/{intervalId}）へは intervalMs に写して送る。
// 偽の castlist（fake-castlist.ts）と、一時の folder に作った写しを使う。本物の castlist と、本物の Claude Code の置き場には触らない。
// 偽の castlist は試験の間で 1 つなので、応答の id は試験ごとに違う字にする（同じ id で違う本文は 409）。
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { sessionStart } from '../src/commands/castlist.ts';
import { CACHE_BACKFILL_FILE, cacheBackfill } from '../src/commands/cache-backfill.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { GAP_REFUSED_FILE, GAP_SEND_MAX, pushUsage, readUsageState } from '../src/commands/usage.ts';
import { MAX_ATTEMPTS } from '../src/commands/work.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { BRIEF, world } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const tpmSid = 'aaaaaaaa-0000-4000-8000-000000000000';
const SID = 'bbbbbbbb-0000-4000-8000-000000000001';
const SID2 = 'bbbbbbbb-0000-4000-8000-000000000002';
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

/** この後に偽の castlist が受けた、リクエストの間隔と cache の行を書くリクエスト。 */
function gaps(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since).filter(r => r.method === 'PUT' && r.path.startsWith('/api/request-intervals/'));
}

/** 受けたリクエストの間隔と cache の行の id（`g-…`）。 */
const ids = (seen: CastlistSeen[]): string[] => seen.map(r => decodeURIComponent(r.path.slice('/api/request-intervals/'.length)));

/** 写しの assistant の行（見本）。read は読めたトークン、w1 は 1 時間の書き。 */
function line(id: string, at: string, read: number, w1 = 0, model = 'claude-opus-5-5'): string {
  return `${JSON.stringify({
    type: 'assistant',
    timestamp: at,
    message: { id, model, usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: read, cache_creation_input_tokens: w1, cache_creation: { ephemeral_1h_input_tokens: w1 } } },
  })}\n`;
}

const compact = (at: string): string => `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: at, compactMetadata: { trigger: 'auto', preTokens: 1, postTokens: 1 } })}\n`;

const startInput = (source: string, sid: string, transcript: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source, transcript_path: transcript, cwd: '/w' });

/** castlist を設定した世界で、TPM メンバーの登場と、メンバー 1 人の assign と登場までを済ませる。置き場は一時の folder。 */
async function launched(): Promise<{ tpm: Context, se: Context, project: string, transcript: string }> {
  const config = mkdtempSync(join(tmpdir(), 'roster-gaps-'));
  temps.push(config);
  const project = join(config, 'projects', '-w');
  mkdirSync(project, { recursive: true });
  const w = world({ castlist: fake.url });
  await startTpm(w.tpm);
  const tpm: Context = { ...w.tpm, env: { ...w.tpm.env, CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:product-manager', CLAUDE_CONFIG_DIR: config } };
  await sessionStart(tpm, startInput('startup', tpmSid, join(project, `${tpmSid}.jsonl`)));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const base = w.role('t-x7k2', 'file:1');
  const env = roleEnv(requireRole(w.tpm, 't-x7k2'), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  const se: Context = { ...base, env: { ...env, CLAUDE_CODE_SESSION_ID: SID, CLAUDE_CONFIG_DIR: config } };
  const transcript = join(project, `${SID}.jsonl`);
  writeFileSync(transcript, '');
  await sessionStart(se, startInput('startup', SID, transcript));
  return { tpm, se, project, transcript };
}

/** 中の失敗（DB の誤り）。 */
const FAIL = { status: 500, type: 'InternalServerError', body: '中の失敗' };

/** リクエストの間隔と cache の口を持たないバージョン（4.0.0 より前。前の道 /api/cache-gaps/ だけを持つ 3.3 も、新しい道は 404）に見立てる。 */
const oldCastlist = (): void => {
  fake.intercept = seen => seen.path.startsWith('/api/request-intervals/') ? { status: 404, type: 'UnknownOperationException', body: '知らない道' } : undefined;
};

describe('生きた送り（使用量の取り込みと同じ読みの回）', () => {
  test('当たり・外れ・圧縮の後を、使用量の行の後に送る。1 分より短い当たりは送らない。初めて読んだ所を gapFrom に控える', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l1a', '2026-11-20T10:00:00.000Z', 20000)
    + line('l1b', '2026-11-20T10:00:20.000Z', 20000)
    + line('l1c', '2026-11-20T10:10:00.000Z', 20000)
    + compact('2026-11-20T10:11:00.000Z')
    + line('l1d', '2026-11-20T10:11:30.000Z', 0, 30000));
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: expect.any(Number) as unknown });
    const sent = seen();
    expect(sent.map(r => r.status)).toEqual([201, 201]);
    expect(sent.map(r => [r.path, (r.body as { result: string }).result, (r.body as { afterCompaction: boolean }).afterCompaction])).toEqual([
      ['/api/request-intervals/g-l1c', 'hit', false],
      ['/api/request-intervals/g-l1d', 'miss', true],
    ]);
    expect(sent[1]?.body).toMatchObject({ by: `claude.session:${SID}`, model: 'claude-opus-5-5', intervalMs: 90_000, contextTokens: 20000, cacheReadTokens: 0, cacheWrite1hTokens: 30000, writeCostMicroUsd: 30000 * 8 });
    expect(sent[1]?.body).not.toHaveProperty('agent');
    expect(sent[1]?.body).not.toHaveProperty('gapMs');
    const state = readUsageState(se, SID);
    expect(state.gapFrom).toEqual({ [transcript]: 0 });
    expect(state.gapPending).toBeUndefined();
    expect(state.gapLast?.[transcript]?.['claude-opus-5-5']?.id).toBe('l1d');
  });

  test('model が替わっても、間隔は同じ model の 1 つ前から。subagent の写しは種類を付ける', async () => {
    const { se, project, transcript } = await launched();
    writeFileSync(transcript, line('l2a', '2026-11-20T10:00:00.000Z', 9000) + line('l2h', '2026-11-20T10:01:00.000Z', 0, 0, 'claude-haiku-5-5') + line('l2b', '2026-11-20T10:03:00.000Z', 9000));
    const sub = join(project, SID, 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-a1.jsonl'), line('l2x', '2026-11-20T10:00:00.000Z', 9000) + line('l2y', '2026-11-20T10:02:00.000Z', 9000));
    writeFileSync(join(sub, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'Explore' }));
    const seen = gaps();
    await pushUsage(se, fake.url, SID);
    expect(seen().map(r => [ids([r])[0], (r.body as { intervalMs: number }).intervalMs, (r.body as { agent?: string }).agent])).toEqual([
      ['g-l2b', 180_000, undefined],
      ['g-l2y', 120_000, 'Explore'],
    ]);
  });

  test('読みが 2 回に分かれた間隔も、控え（gapLast）から続けて数える', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l3a', '2026-11-20T10:00:00.000Z', 9000));
    const seen = gaps();
    await pushUsage(se, fake.url, SID);
    expect(seen()).toEqual([]);
    appendFileSync(transcript, line('l3b', '2026-11-20T10:30:00.000Z', 0, 9000));
    await pushUsage(se, fake.url, SID);
    expect(seen().map(r => [ids([r])[0], (r.body as { intervalMs: number }).intervalMs, (r.body as { result: string }).result])).toEqual([['g-l3b', 1_800_000, 'miss']]);
  });

  test('resume・fork で写された API リクエストは送らないが、次のリクエストの「前のリクエスト」には使う', async () => {
    const { se, project, transcript } = await launched();
    writeFileSync(transcript, line('l4a', '2026-11-20T10:00:00.000Z', 9000) + line('l4b', '2026-11-20T10:05:00.000Z', 9000));
    const seen = gaps();
    await pushUsage(se, fake.url, SID);
    const forked: Context = { ...se, env: { ...se.env, CLAUDE_CODE_SESSION_ID: SID2 } };
    const copy = join(project, `${SID2}.jsonl`);
    writeFileSync(copy, line('l4a', '2026-11-20T10:00:00.000Z', 9000) + line('l4b', '2026-11-20T10:05:00.000Z', 9000) + line('l4c', '2026-11-20T10:20:00.000Z', 9000));
    await sessionStart(forked, startInput('resume', SID2, copy));
    await pushUsage(forked, fake.url, SID2);
    expect(seen().map(r => [ids([r])[0], (r.body as { by: string }).by, (r.body as { intervalMs: number }).intervalMs])).toEqual([
      ['g-l4b', `claude.session:${SID}`, 300_000],
      ['g-l4c', `claude.session:${SID2}`, 900_000],
    ]);
  });

  test('リクエストの間隔と cache の口を持たないバージョン（404）: 使用量の行は送り、リクエストの間隔と cache の行だけを gapPending に残す。バージョンが上がった後の回に送る', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l5a', '2026-11-20T10:00:00.000Z', 9000) + line('l5b', '2026-11-20T10:05:00.000Z', 9000));
    oldCastlist();
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    // 偽の castlist は、intercept が答えたリクエストを記録しない。
    expect(seen()).toEqual([]);
    const kept = readUsageState(se, SID);
    expect(kept.pending).toBeUndefined();
    expect(kept.n).toBe(1);
    expect(kept.gapPending?.map(g => g.row.id)).toEqual(['g-l5b']);
    // 写しが伸びても、残した行は同じ送り手の時刻のまま。新しい行は後ろに足す。
    appendFileSync(transcript, line('l5c', '2026-11-20T10:10:00.000Z', 9000));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(readUsageState(se, SID).gapPending?.map(g => [g.row.id, g.sentAt])).toEqual([['g-l5b', kept.gapPending?.[0]?.sentAt], ['g-l5c', expect.any(String) as unknown]]);
    fake.intercept = undefined;
    // 写しに新しい行が無くても、残した行は送る。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(seen().filter(r => r.status === 201).map(r => ids([r])[0])).toEqual(['g-l5b', 'g-l5c']);
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
  });

  test('castlist が応えない時は、使用量の行と同じく残し、次の回に同じ送り手の時刻で送る。送れた使用量の行の数は替えない', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l6a', '2026-11-20T10:00:00.000Z', 9000) + line('l6b', '2026-11-20T10:05:00.000Z', 9000));
    fake.intercept = seen => seen.path.startsWith('/api/request-intervals/') ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    // 使用量の行が無い回は、応えないをそのまま返す（片付けがそこで止まる）。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    const sentAt = readUsageState(se, SID).gapPending?.[0]?.sentAt;
    fake.intercept = undefined;
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(seen().map(r => [r.status, Date.parse((r.body as { sentAt: string }).sentAt)])).toEqual([[201, Date.parse(sentAt ?? '')]]);
  });

  test(`中の失敗（500）の行は断った行にせず、その行だけ残して後ろの行を送る。${MAX_ATTEMPTS} 回目で cache-gap-refused.jsonl へ移す（生きた送りの行は送り足しが拾わない）`, async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l7a', '2026-11-20T10:00:00.000Z', 9000) + line('l7b', '2026-11-20T10:03:00.000Z', 9000) + line('l7c', '2026-11-20T10:06:00.000Z', 9000));
    fake.intercept = seen => seen.path === '/api/request-intervals/g-l7b' ? FAIL : undefined;
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(seen().map(r => [r.status, ids([r])[0]])).toEqual([[201, 'g-l7c']]);
    expect(readUsageState(se, SID).gapPending?.map(g => [g.row.id, g.attempts])).toEqual([['g-l7b', 1]]);
    expect(se.state.lines(GAP_REFUSED_FILE)).toEqual([]);
    // 使用量の行が無い回は、5xx でない応答が無いので数えない（止まりとも返さない）。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    const state = readUsageState(se, SID);
    expect(state.gapPending?.map(g => g.attempts)).toEqual([1]);
    se.state.write(`usage/${SID}.jsonc`, { ...state, gapPending: state.gapPending?.map(g => ({ ...g, attempts: MAX_ATTEMPTS - 1 })) });
    appendFileSync(transcript, line('l7d', '2026-11-20T10:09:00.000Z', 9000));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(seen().map(r => [r.status, ids([r])[0]])).toEqual([[201, 'g-l7c'], [201, 'g-l7d']]);
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
    expect(se.state.lines(GAP_REFUSED_FILE)).toEqual([expect.objectContaining({ id: 'g-l7b', session: SID, code: 500, reason: 'expired', attempts: MAX_ATTEMPTS, sentAt: state.gapPending?.[0]?.sentAt, row: expect.objectContaining({ id: 'g-l7b' }) as unknown })]);
  });

  test('リクエストの間隔と cache の行が全て 500 の回は、3 行で、その session をやめ、回数を足さない', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, ['l7e', 'l7f', 'l7g', 'l7h', 'l7i'].map((id, i) => line(id, new Date(Date.parse('2026-11-20T10:00:00.000Z') + i * 180_000).toISOString(), 9000)).join(''));
    let failed = 0;
    fake.intercept = (seen) => {
      if (!seen.path.startsWith('/api/request-intervals/')) return undefined;
      failed += 1;
      return FAIL;
    };
    // 使用量の行が通った回は、DB が生きているので、間隔の行の 500 は行のせいとして数える。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: expect.any(Number) as unknown });
    expect(failed).toBe(4);
    expect(readUsageState(se, SID).gapPending?.map(g => g.attempts)).toEqual([1, 1, 1, 1]);
    // 使用量の行が無い回: 前に 5xx を受けた行ばかりで、確かめの行が無いので、3 行でやめる。
    failed = 0;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(failed).toBe(3);
    expect(readUsageState(se, SID).gapPending?.map(g => g.attempts)).toEqual([1, 1, 1, 1]);
  });

  test(`毒の行が回ごとに 1 つずつ増えて 3 つになっても、新しい行は送られ続け、毒の行はそれぞれ ${MAX_ATTEMPTS} 回目で外れる`, async () => {
    const { se, transcript } = await launched();
    const poison = new Set<string>();
    fake.intercept = seen => poison.has(seen.path) ? FAIL : undefined;
    const seen = gaps();
    let t = Date.parse('2026-11-20T10:00:00.000Z');
    const next = (id: string): string => line(id, new Date(t += 180_000).toISOString(), 9000);
    writeFileSync(transcript, next('l7j'));
    for (const round of [1, 2, 3]) {
      poison.add(`/api/request-intervals/g-l7p${round}`);
      appendFileSync(transcript, next(`l7p${round}`) + next(`l7q${round}`));
      expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: expect.any(Number) as unknown });
      expect(ids(seen()).at(-1)).toBe(`g-l7q${round}`);
    }
    const state = readUsageState(se, SID);
    expect(state.gapPending?.map(g => [g.row.id, g.attempts])).toEqual([['g-l7p1', 3], ['g-l7p2', 2], ['g-l7p3', 1]]);
    se.state.write(`usage/${SID}.jsonc`, { ...state, gapPending: state.gapPending?.map(g => ({ ...g, attempts: MAX_ATTEMPTS - 1 })) });
    appendFileSync(transcript, next('l7r'));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: expect.any(Number) as unknown });
    expect(ids(seen()).at(-1)).toBe('g-l7r');
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
    expect(se.state.lines<{ id: string, reason: string }>(GAP_REFUSED_FILE).map(l => [l.id, l.reason])).toEqual([['g-l7p1', 'expired'], ['g-l7p2', 'expired'], ['g-l7p3', 'expired']]);
  });

  test(`1 回に送るのは ${GAP_SEND_MAX} 行まで。残りは控えに残し、次の回に送る`, async () => {
    const { se, transcript } = await launched();
    const start = Date.parse('2026-11-20T00:00:00.000Z');
    writeFileSync(transcript, Array.from({ length: GAP_SEND_MAX + 2 }, (_, i) => line(`l8-${i}`, new Date(start + i * 120_000).toISOString(), 9000)).join(''));
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: expect.any(Number) as unknown });
    expect(seen()).toHaveLength(GAP_SEND_MAX);
    expect(readUsageState(se, SID).gapPending?.map(g => g.row.id)).toEqual([`g-l8-${GAP_SEND_MAX + 1}`]);
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(ids(seen().slice(GAP_SEND_MAX))).toEqual([`g-l8-${GAP_SEND_MAX + 1}`]);
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
  });

  test('写しが短くなって頭から読み直した時は、gapFrom を 0 に下げ、読み直したリクエストも送る', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('l9a', '2026-11-20T10:00:00.000Z', 9000) + line('l9b', '2026-11-20T10:05:00.000Z', 9000) + line('l9c', '2026-11-20T10:10:00.000Z', 9000));
    // 生きた数えを入れる前のバージョンで読み終えた控え（境は今の大きさになる）。
    se.state.write(`usage/${SID}.jsonc`, { session: SID, files: { [transcript]: statSync(transcript).size }, ids: ['l9a', 'l9b', 'l9c'], n: 3 });
    await pushUsage(se, fake.url, SID);
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: statSync(transcript).size });
    writeFileSync(transcript, line('l9d', '2026-11-20T11:00:00.000Z', 9000) + line('l9e', '2026-11-20T11:05:00.000Z', 9000));
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(ids(seen())).toEqual(['g-l9e']);
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: 0 });
  });
});

describe('送り足し（roster castlist interval-backfill）', () => {
  /** 生きた数えを入れる前のバージョンで、写しを size バイトまで読んだ控え（gapFrom・gapLast が無い）。 */
  const beforeUpgrade = (se: Context, transcript: string, counted: string[]): void => {
    se.state.write(`usage/${SID}.jsonc`, { session: SID, files: { [transcript]: statSync(transcript).size }, ids: counted, n: counted.length });
  };

  test('--dry-run は数を出すだけ（送らず、gapFrom も控えも書かない）。--yes が無ければ status 2', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b1a', '2026-11-20T10:00:00.000Z', 9000) + line('b1b', '2026-11-20T10:00:10.000Z', 9000)
    + line('b1c', '2026-11-20T10:05:00.000Z', 9000) + line('b1d', '2026-11-20T10:05:10.000Z', 0, 9000));
    beforeUpgrade(se, transcript, ['b1a', 'b1b', 'b1c', 'b1d']);
    const seen = gaps();
    const r = await cacheBackfill(tpm, { dryRun: true });
    expect(r.status).toBe(0);
    expect(r.counts.send).toEqual({ miss: 1, hit: 1 });
    expect(r.counts.skipped).toEqual({ short: 1, copied: 0, old: 0 });
    // TPM メンバーの写しは在らない（見つからないセッション）。
    expect(r.counts.sessions).toEqual({ read: 1, missing: 1, locked: 0 });
    expect(r.counts.files).toEqual({ read: 1, bordered: 1 });
    expect(r.lines.at(-1)).toContain('dry-run なので送っていない（送る物 2 件');
    expect(seen()).toEqual([]);
    expect(readUsageState(se, SID).gapFrom).toBeUndefined();
    expect(tpm.state.read(CACHE_BACKFILL_FILE)).toBeUndefined();
    const no = await cacheBackfill(tpm, {});
    expect(no.status).toBe(2);
    expect(no.lines.at(-1)).toContain('--yes を付けて打つ');
    expect(seen()).toEqual([]);
  });

  test('送り足しを先に打った file: gapFrom を書いてその前だけを送り、後の生きた送りは gapFrom から後だけを送る（重ならない）。2 度打っても同じ行と時刻', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b2a', '2026-11-20T10:00:00.000Z', 9000) + line('b2b', '2026-11-20T10:05:00.000Z', 9000));
    beforeUpgrade(se, transcript, ['b2a', 'b2b']);
    const size = statSync(transcript).size;
    const seen = gaps();
    const r = await cacheBackfill(tpm, { yes: true });
    expect(r.status).toBe(0);
    expect(r.sent).toEqual({ created: 1, same: 0, refused: 0, notSent: 0 });
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: size });
    const first = seen();
    expect(ids(first)).toEqual(['g-b2b']);
    // 2 度目: 同じ id・同じ送り手の時刻で、200（409 にしない）。
    const again = await cacheBackfill({ ...tpm, now: () => new Date('2026-11-20T12:30:00.000Z') }, { yes: true });
    expect(again.sent).toEqual({ created: 0, same: 1, refused: 0, notSent: 0 });
    const second = seen().slice(first.length);
    expect(second.map(x => [x.status, (x.body as { sentAt: string }).sentAt])).toEqual([[200, (first[0]?.body as { sentAt: string }).sentAt]]);
    // 生きた送りは、送り足しの書いた境を替えず、後のリクエストだけを送る（前の b2b を「前のリクエスト」に使う）。
    appendFileSync(transcript, line('b2c', '2026-11-20T10:20:00.000Z', 9000));
    await pushUsage(se, fake.url, SID);
    expect(ids(seen().slice(first.length + second.length))).toEqual(['g-b2c']);
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: size });
  });

  test('生きた送りを先に回した file: 生きた送りは gapFrom から後だけ、送り足しはその前だけを送る（重ならない）', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b3a', '2026-11-20T10:00:00.000Z', 9000) + line('b3b', '2026-11-20T10:05:00.000Z', 9000));
    beforeUpgrade(se, transcript, ['b3a', 'b3b']);
    const size = statSync(transcript).size;
    appendFileSync(transcript, line('b3c', '2026-11-20T10:20:00.000Z', 0, 9000));
    const seen = gaps();
    await pushUsage(se, fake.url, SID);
    // 控えの無い file は 1 度だけ頭から読んで、前のリクエスト（b3b）を拾う。
    expect(seen().map(r => [ids([r])[0], (r.body as { intervalMs: number }).intervalMs])).toEqual([['g-b3c', 900_000]]);
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: size });
    const r = await cacheBackfill(tpm, { yes: true });
    expect(r.counts.files.bordered).toBe(0);
    expect(ids(seen())).toEqual(['g-b3c', 'g-b3b']);
  });

  test('生きた数えがまだ読んでいない file は、gapFrom を 0 にして何も送らない（全て生きた送りが送る）。鍵が取られていれば飛ばす', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b4a', '2026-11-20T10:00:00.000Z', 9000) + line('b4b', '2026-11-20T10:05:00.000Z', 9000));
    se.state.write(`usage/${SID}.lock`, { at: NOW, pid: 1 });
    const locked = await cacheBackfill(tpm, { yes: true });
    expect(locked.counts.sessions.locked).toBe(1);
    expect(readUsageState(se, SID).gapFrom).toBeUndefined();
    se.state.remove(`usage/${SID}.lock`);
    const seen = gaps();
    const r = await cacheBackfill(tpm, { yes: true });
    expect(r.counts.send).toEqual({ miss: 0, hit: 0 });
    expect(readUsageState(se, SID).gapFrom).toEqual({ [transcript]: 0 });
    await pushUsage(se, fake.url, SID);
    expect(ids(seen())).toEqual(['g-b4b']);
  });

  test('控えた行を送る（打ち直すまでに値段の表が替わっても、前と同じ本文）。行の無い前のバージョンの控えは、作り直した行を送る', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b6a', '2026-11-20T10:00:00.000Z', 9000) + line('b6b', '2026-11-20T10:05:00.000Z', 0, 9000));
    beforeUpgrade(se, transcript, ['b6a', 'b6b']);
    fake.intercept = seen => seen.path.startsWith('/api/request-intervals/') ? 'drop' : undefined;
    expect((await cacheBackfill(tpm, { yes: true })).status).toBe(1);
    fake.intercept = undefined;
    type Store = { items: Record<string, { sentAt: string, row?: { writeCostMicroUsd: number } }> };
    const store = tpm.state.read<Store>(CACHE_BACKFILL_FILE);
    expect(store?.items['g-b6b']?.row?.writeCostMicroUsd).toBe(9000 * 8);
    // 前の回の値段の表で組んだ行に見立てる。
    const kept = { items: { 'g-b6b': { ...store?.items['g-b6b'], row: { ...store?.items['g-b6b']?.row, writeCostMicroUsd: 12345 } } } };
    tpm.state.write(CACHE_BACKFILL_FILE, kept);
    const seen = gaps();
    const r = await cacheBackfill({ ...tpm, now: () => new Date('2026-11-20T12:30:00.000Z') }, { yes: true });
    expect(r.sent).toEqual({ created: 1, same: 0, refused: 0, notSent: 0 });
    expect(seen().map(x => [(x.body as { writeCostMicroUsd: number }).writeCostMicroUsd, Date.parse((x.body as { sentAt: string }).sentAt)])).toEqual([[12345, Date.parse(store?.items['g-b6b']?.sentAt ?? '')]]);
    // 行の無い控え（前のバージョン）: 作り直した行を送り、控えに行を足す（castlist に在るのは 12345 の本文なので、ここでは 409）。
    tpm.state.write(CACHE_BACKFILL_FILE, { items: { 'g-b6b': { sentAt: store?.items['g-b6b']?.sentAt } } });
    const old = await cacheBackfill(tpm, { yes: true });
    expect(old.sent).toEqual({ created: 0, same: 0, refused: 1, notSent: 0 });
    expect(tpm.state.read<Store>(CACHE_BACKFILL_FILE)?.items['g-b6b']?.row?.writeCostMicroUsd).toBe(9000 * 8);
  });

  test('リクエストの間隔と cache の口を持たないバージョン（404）なら、そこで止めて status 1。控えの行は積んだまま残り、口のあるバージョンで前の時刻のまま送る', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b5a', '2026-11-20T10:00:00.000Z', 9000) + line('b5b', '2026-11-20T10:05:00.000Z', 9000));
    beforeUpgrade(se, transcript, ['b5a', 'b5b']);
    oldCastlist();
    const r = await cacheBackfill(tpm, { yes: true });
    expect(r.status).toBe(1);
    expect(r.lines.at(-1)).toContain('リクエストの間隔と cache の口を持たないバージョン（404');
    type Store = { items: Record<string, { sentAt: string, row?: { gapMs: number } }> };
    const kept = tpm.state.read<Store>(CACHE_BACKFILL_FILE)?.items['g-b5b'];
    expect(kept?.row?.gapMs).toBe(300_000);
    fake.intercept = undefined;
    const seen = gaps();
    expect((await cacheBackfill(tpm, { yes: true })).sent).toEqual({ created: 1, same: 0, refused: 0, notSent: 0 });
    expect(seen().map(x => [ids([x])[0], (x.body as { intervalMs: number }).intervalMs, Date.parse((x.body as { sentAt: string }).sentAt)])).toEqual([['g-b5b', 300_000, Date.parse(kept?.sentAt ?? '')]]);
  });

  test('3.3 の時に積んだ控え（前の名の欄 gapMs）を、4.0.0 の口へ intervalMs に写して送る。id と送り手の時刻は替えない', async () => {
    const { tpm, se, transcript } = await launched();
    writeFileSync(transcript, line('b7a', '2026-11-20T10:00:00.000Z', 9000) + line('b7b', '2026-11-20T10:05:00.000Z', 9000));
    // 送り足しの控え（cache-gaps/backfill.jsonc）と生きた送りの控え（gapPending）を、3.3 の時の形（本文の欄 gapMs）で書く。
    const row = (id: string, at: string, gapMs: number): Record<string, unknown> => ({ id, at, model: 'claude-opus-5-5', result: 'hit', afterCompaction: false, gapMs, contextTokens: 9010, cacheReadTokens: 9000, cacheWrite5mTokens: 0, cacheWrite1hTokens: 0, writeCostMicroUsd: 0 });
    const backfillAt = '2026-11-20T11:00:00.000Z';
    const pendingAt = '2026-11-20T11:30:00.000Z';
    beforeUpgrade(se, transcript, ['b7a', 'b7b']);
    tpm.state.write(CACHE_BACKFILL_FILE, { items: { 'g-b7b': { sentAt: backfillAt, row: row('g-b7b', '2026-11-20T10:05:00.000Z', 300_000) } } });
    const state = readUsageState(se, SID);
    se.state.write(`usage/${SID}.jsonc`, { ...state, gapPending: [{ row: row('g-b7c', '2026-11-20T10:30:00.000Z', 1_500_000), sentAt: pendingAt, attempts: 0 }] });
    const seen = gaps();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    await cacheBackfill(tpm, { yes: true });
    const sent = seen();
    expect(sent.map(x => [x.status, ids([x])[0], (x.body as { intervalMs: number }).intervalMs, Date.parse((x.body as { sentAt: string }).sentAt)])).toEqual([
      [201, 'g-b7c', 1_500_000, Date.parse(pendingAt)],
      [201, 'g-b7b', 300_000, Date.parse(backfillAt)],
    ]);
    for (const x of sent) expect(x.body).not.toHaveProperty('gapMs');
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
  });
});
