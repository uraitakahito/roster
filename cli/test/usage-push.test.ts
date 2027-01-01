// トークンの使用量の取り込み（session の記録から数えて castlist へ送る）。偽の castlist（fake-castlist.ts）と、一時の folder に作った写しを使う。
// 本物の castlist と、本物の Claude Code の置き場（~/.claude・$CLAUDE_CONFIG_DIR）には触らない（置き場は、試験ごとの一時の folder に向ける）。
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { sessionEnd, sessionStart, readSession } from '../src/commands/castlist.ts';
import { guard } from '../src/commands/infra.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close } from '../src/commands/tpm-side.ts';
import { MAX_ATTEMPTS } from '../src/commands/work.ts';
import { marksOf, pushUsage, readUsageState, sweepOrder, sweepUsage, tidyUsage, usageCheck, USAGE_CHECK_EVERY_MS, USAGE_RETRY_MS, withHelperName } from '../src/commands/usage.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { ledgerDir, readIncidents } from '../src/incidents.ts';
import { requireRole } from '../src/roster.ts';
import { roleEnv } from '../src/run-role.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { BRIEF, world, type World } from './helpers.ts';
import type { NextSeen } from './next-fake.ts';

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

/** この後に偽の castlist が受けた、数の行を書く要求。 */
function mark(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since).filter(r => r.method === 'PUT' && r.path.startsWith('/api/usage/'));
}

/** 写しの assistant の行（見本）。effort を渡すと、行の上の段に effort を持つ（Claude Code 2.x の形）。 */
function line(id: string, at: string, usage: Record<string, unknown> = {}, model = 'claude-opus-5-5', effort?: string): string {
  return `${JSON.stringify({
    type: 'assistant',
    timestamp: at,
    ...(effort === undefined ? {} : { effort }),
    message: { id, model, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0, speed: 'standard', service_tier: 'standard', ...usage } },
  })}\n`;
}

const other = (at: string): string => `${JSON.stringify({ type: 'user', timestamp: at, message: { content: '字は読まない' } })}\n`;

/** Claude Code の置き場に見立てた一時の folder（projects/<メンバーを起こした folder>/）。 */
function home(): { config: string, project: string } {
  const config = mkdtempSync(join(tmpdir(), 'roster-usage-'));
  temps.push(config);
  const project = join(config, 'projects', '-w');
  mkdirSync(project, { recursive: true });
  return { config, project };
}

const startInput = (source: string, sid: string, transcript: string): string =>
  JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source, transcript_path: transcript, cwd: '/w' });
const endInput = (sid: string, transcript: string): string => JSON.stringify({ hook_event_name: 'SessionEnd', session_id: sid, reason: 'other', transcript_path: transcript });

const withEnv = (ctx: Context, extra: NodeJS.ProcessEnv): Context => ({ ...ctx, env: { ...ctx.env, ...extra } });

/** castlist を設定した世界で、TPM メンバーの登場と、メンバー 1 人の assign までを済ませる。置き場は一時の folder。 */
async function launched(): Promise<{ w: World, tpm: Context, se: Context, config: string, project: string, transcript: string }> {
  const { config, project } = home();
  const w = world({ castlist: fake.url });
  await startTpm(w.tpm);
  const tpm = withEnv(w.tpm, { CLAUDE_CODE_SESSION_ID: tpmSid, ROSTER_LAUNCH: 'launch-tpm', ROSTER_LAUNCHED_BY: 'tpm.person:product-manager', CLAUDE_CONFIG_DIR: config });
  await sessionStart(tpm, startInput('startup', tpmSid, join(project, `${tpmSid}.jsonl`)));
  await hello(tpm);
  await assign(tpm, 't-x7k2', SE);
  const base = w.role('t-x7k2', 'file:1');
  const env = roleEnv(requireRole(w.tpm, 't-x7k2'), w.project, w.tpm.state.dir, w.tpm.root, base.env);
  const se: Context = { ...base, env: { ...env, CLAUDE_CODE_SESSION_ID: SID, CLAUDE_CONFIG_DIR: config } };
  const transcript = join(project, `${SID}.jsonl`);
  return { w, tpm, se, config, project, transcript };
}

describe('メンバーが閉じる時の hook（roster castlist session-end）', () => {
  test('写しの API リクエストを、時計の 10 分の枠と種類ごとの行にして castlist へ送り、どこまで読んだかを控える', async () => {
    const { se, transcript } = await launched();
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + other('2026-11-20T10:05:01.000Z') + line('m1', '2026-11-20T10:05:02.000Z')
    + line('m2', '2026-11-20T10:09:59.000Z', { cache_creation_input_tokens: 30, cache_creation: { ephemeral_1h_input_tokens: 30 } })
    + line('m3', '2026-11-20T10:50:00.000Z') + line('m4', '2026-11-20T11:01:00.000Z'));
    await sessionStart(se, startInput('startup', SID, transcript));
    expect(readSession(se, SID)?.transcript).toBe(transcript);
    const puts = mark();
    await sessionEnd(se, endInput(SID, transcript));
    const sent = puts();
    // 10:05 と 10:09 は同じ枠（10:00〜10:10）で 1 行。10:50 は同じ時の別の枠、11:01 は次の時で、それぞれ 1 行。
    expect(sent.map(r => r.status)).toEqual([201, 201, 201]);
    expect(sent.map(r => r.path)).toEqual([1, 2, 3].map(n => expect.stringMatching(new RegExp(`^/api/usage/u-[0-9a-f]{8}-${SID}-${n}$`)) as unknown));
    expect(sent[0]?.body).toMatchObject({
      by: `claude.session:${SID}`,
      model: 'claude-opus-5-5',
      speed: 'standard',
      serviceTier: 'standard',
      apiRequestCount: 2,
      inputTokens: 200,
      outputTokens: 20,
      cacheReadTokens: 2000,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 30,
      webSearchRequests: 0,
      webFetchRequests: 0,
      peakTotalInputTokens: 1130,
      buckets: [{ bucket: 0, apiRequestCount: 2, costMicroUsd: (sent[0]?.body as { costMicroUsd: number }).costMicroUsd }],
    });
    expect(sent[0]?.body).not.toHaveProperty('agent');
    // 送る本文の時刻は、秒がちょうどなら小数を書かない形（送る client の決まり）。
    expect(sent[0]?.body).toMatchObject({ fromAt: '2026-11-20T10:05:00Z', toAt: '2026-11-20T10:09:59Z' });
    expect(sent[1]?.body).toMatchObject({ apiRequestCount: 1, fromAt: '2026-11-20T10:50:00Z', toAt: '2026-11-20T10:50:00Z' });
    expect(sent[2]?.body).toMatchObject({ apiRequestCount: 1, fromAt: '2026-11-20T11:01:00Z', toAt: '2026-11-20T11:01:00Z' });
    const state = readUsageState(se, SID);
    expect(state.n).toBe(3);
    expect(state.ids).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(state.pending).toBeUndefined();
    expect(Object.keys(state.files)).toEqual([transcript]);
  });

  test('2 度目は、増えた分だけを送る。読みの切れ目をまたいだ応答と、書いている途中の行は、2 度数えない', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    const url = fake.url;
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T10:06:00.000Z'));
    // 書いている途中の行（改行で終わっていない）。
    appendFileSync(transcript, line('m3', '2026-11-20T10:07:00.000Z').slice(0, 40));
    expect(await pushUsage(se, url, SID)).toEqual({ kind: 'ok', sent: 1 });
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T10:06:00.000Z') + line('m3', '2026-11-20T10:07:00.000Z')
    + line('m2', '2026-11-20T10:07:01.000Z') + line('m4', '2026-11-20T10:08:00.000Z'));
    const puts = mark();
    expect(await pushUsage(se, url, SID)).toEqual({ kind: 'ok', sent: 1 });
    // 同じ 1 時間の、増えた分の行（読む側が足す）。
    expect(puts().map(r => (r.body as { apiRequestCount: number }).apiRequestCount)).toEqual([2]);
    expect(readUsageState(se, SID).ids).toEqual(['m1', 'm2', 'm3', 'm4']);
    expect(await pushUsage(se, url, SID)).toEqual({ kind: 'none' });
  });

  test('subagent の写しは、種類を付けた別の行で、親のセッションに付ける', async () => {
    const { se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const sub = join(project, SID, 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-a1.jsonl'), line('a1', '2026-11-20T10:06:00.000Z', {}, 'claude-haiku-5-5'));
    writeFileSync(join(sub, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'Explore' }));
    const puts = mark();
    await pushUsage(se, fake.url, SID);
    expect(puts().map(r => [(r.body as { model: string }).model, (r.body as { agent?: string }).agent, (r.body as { by: string }).by])).toEqual([
      ['claude-haiku-5-5', 'Explore', `claude.session:${SID}`],
      ['claude-opus-5-5', undefined, `claude.session:${SID}`],
    ]);
  });
});

describe('general-purpose の助手の名（t-c45t）', () => {
  test('general-purpose で meta に名があれば general-purpose:<名>（末の番号は落とす）。ほかの種類と名の無い時は種類のまま', async () => {
    const { se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const sub = join(project, SID, 'subagents');
    mkdirSync(sub, { recursive: true });
    const metas: [string, Record<string, unknown>][] = [
      ['a1', { agentType: 'general-purpose', name: 'code-review' }],
      ['a2', { agentType: 'general-purpose', name: 'code-review-2' }],
      ['a3', { agentType: 'general-purpose' }],
      ['a4', { agentType: 'Explore', name: 'find' }],
    ];
    for (const [id, meta] of metas) {
      writeFileSync(join(sub, `agent-${id}.jsonl`), line(id, '2026-11-20T10:06:00.000Z', {}, 'claude-haiku-5-5'));
      writeFileSync(join(sub, `agent-${id}.meta.json`), JSON.stringify(meta));
    }
    const puts = mark();
    await pushUsage(se, fake.url, SID);
    const agents = puts().map(r => (r.body as { agent?: string }).agent);
    expect([...new Set(agents)].sort()).toEqual(['Explore', 'general-purpose', 'general-purpose:code-review', undefined].sort());
  });

  test('withHelperName は空の名・空白だけの名を添えない', () => {
    expect(withHelperName('general-purpose', '  ')).toBe('general-purpose');
    expect(withHelperName('general-purpose', 'review-12')).toBe('general-purpose:review');
    expect(withHelperName('general-purpose', 3)).toBe('general-purpose');
    expect(withHelperName('Explore', 'x')).toBe('Explore');
  });
});

describe('CLI の名と effort（castlist 6.1.0。AI-82）', () => {
  test('登録は CLI の名（claude）を送る。使用量の行は effort ごとに分け、在る行にだけ effort を付ける', async () => {
    const { se, transcript } = await launched();
    const since = fake.requests().length;
    await sessionStart(se, startInput('startup', SID, transcript));
    const register = fake.requests().slice(since).filter(r => r.method === 'POST' && r.path === '/api/sessions');
    expect(register.map(r => (r.body as { cli?: string }).cli)).toEqual(['claude']);
    writeFileSync(transcript, [
      line('m1', '2026-11-20T10:05:00.000Z', {}, undefined, 'high'),
      line('m2', '2026-11-20T10:06:00.000Z', {}, undefined, 'medium'),
      line('m3', '2026-11-20T10:07:00.000Z', {}, undefined, 'high'),
      line('m4', '2026-11-20T10:08:00.000Z'),
      line('m5', '2026-11-20T10:09:00.000Z', {}, undefined, 'High'),
    ].join(''));
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 3 });
    const bodies = puts().map(r => r.body as { effort?: string, apiRequestCount: number });
    // 形の違う effort（High）は effort なしの行に入る。
    expect(bodies.map(b => [b.effort, b.apiRequestCount])).toEqual([[undefined, 2], ['high', 2], ['medium', 1]]);
    expect(Object.hasOwn(bodies[0]!, 'effort')).toBe(false);
  });

  test('effort を送る前の roster が控えた行（pending・retry）は、写しに effort が在っても、控えた id・時刻・本文のまま送る（effort を足すと 409）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z', {}, undefined, 'high') + line('m2', '2026-11-20T11:05:00.000Z', {}, undefined, 'high'));
    let n = 0;
    // 1 行目は castlist に届き、2 行目で落ちる。
    fake.intercept = seen => seen.path.startsWith('/api/usage/') && (n += 1) === 2 ? 'drop' : undefined;
    const first = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    fake.intercept = undefined;
    expect(first().map(r => r.status)).toEqual([201]);
    // 控えを、前のバージョンの roster が書いた形（effort が無い）に書き替える。1 行目は前のバージョンが送った本文（effort なし）で castlist に在る形にするため、別の id にする。
    const state = readUsageState(se, SID);
    const pending = state.pending!;
    const old = pending.rows.map((r, i) => {
      const row: Record<string, unknown> = { ...r.row };
      delete row.effort;
      return { ...r, ...(i === 0 ? { id: `${r.id}-old` } : {}), row };
    });
    se.state.write(`usage/${SID}.jsonc`, { ...state, pending: { ...pending, rows: old } });
    expect(JSON.stringify(readUsageState(se, SID))).not.toContain('effort');
    const later: Context = { ...se, now: () => new Date('2026-11-20T13:00:00.000Z') };
    const puts = mark();
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    const sent = puts();
    expect(sent.map(r => r.status)).toEqual([201, 201]);
    expect(sent.map(r => r.path.split('/').at(-1))).toEqual(old.map(r => r.id));
    for (const [i, r] of sent.entries()) {
      expect(r.body).not.toHaveProperty('effort');
      expect(new Date((r.body as { sentAt: string }).sentAt).toISOString()).toBe(old[i]?.sentAt);
    }
    // 同じ控えを、もう 1 度送り直しても 200（本文が同じ）。
    se.state.write(`usage/${SID}.jsonc`, { ...state, pending: { ...pending, rows: old } });
    const again = mark();
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    expect(again().map(r => r.status)).toEqual([200, 200]);
  });
});

describe('長い入力の割増（castlist 6.4.0。t-6pqc）', () => {
  test('値段の表に在る model の行は、割増の数・余分の額（割増の無い model は 0 と 0）と、境の在る model は境を送る。表に無い model の行は欄を送らない', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, [
      // total input tokens 120,100（100,000 を越える）: 割増の値段で 6,075、割増でない値段で 1,215。
      line('m1', '2026-11-20T10:05:00.000Z', { cache_read_input_tokens: 120_000 }, 'claude-haiku-5-5'),
      line('m2', '2026-11-20T10:06:00.000Z', {}, 'claude-haiku-5-5'),
      line('m3', '2026-11-20T10:07:00.000Z'),
      line('m4', '2026-11-20T10:08:00.000Z', {}, 'claude-unpriced-9'),
    ].join(''));
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 3 });
    type Body = { model: string, apiRequestCount: number, costMicroUsd: number, longRequestCount?: number, longExtraCostMicroUsd?: number, longThresholdTokens?: number };
    const bodies = new Map(puts().map(r => [(r.body as Body).model, r.body as Body]));
    expect(puts().map(r => r.status)).toEqual([201, 201, 201]);
    expect(bodies.get('claude-haiku-5-5')).toMatchObject({ apiRequestCount: 2, costMicroUsd: 6_100, longRequestCount: 1, longExtraCostMicroUsd: 4_860, longThresholdTokens: 100_000 });
    expect(bodies.get('claude-opus-5-5')).toMatchObject({ longRequestCount: 0, longExtraCostMicroUsd: 0 });
    expect(bodies.get('claude-opus-5-5')).not.toHaveProperty('longThresholdTokens');
    const unpriced = bodies.get('claude-unpriced-9')!;
    for (const key of ['longRequestCount', 'longExtraCostMicroUsd', 'longThresholdTokens']) expect(unpriced).not.toHaveProperty(key);
  });

  test('割増を送る前の roster が控えた行（pending）は、値段の表に在る model でも欄を足さずに送り直し、先に受けた castlist は 200 で済む（欄を足すと 409）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z', { cache_read_input_tokens: 120_000 }, 'claude-haiku-5-5') + line('m2', '2026-11-20T11:05:00.000Z', {}, 'claude-haiku-5-5'));
    let n = 0;
    // 1 行目は castlist に届き、2 行目で落ちる。
    fake.intercept = seen => seen.path.startsWith('/api/usage/') && (n += 1) === 2 ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    fake.intercept = undefined;
    // 控えを、前のバージョンの roster が書いた形（割増の欄が無い）に書き替え、1 行目は前のバージョンが送った本文で castlist に在る形にする（別の id で送っておく）。
    const state = readUsageState(se, SID);
    const pending = state.pending!;
    expect(pending.rows.every(r => 'longRequestCount' in r.row)).toBe(true);
    const old = pending.rows.map((r, i) => {
      const row: Record<string, unknown> = { ...r.row };
      for (const key of ['longRequestCount', 'longExtraCostMicroUsd', 'longThresholdTokens']) delete row[key];
      return { ...r, ...(i === 0 ? { id: `${r.id}-old` } : {}), row };
    });
    se.state.write(`usage/${SID}.jsonc`, { ...state, pending: { ...pending, rows: old } });
    expect(JSON.stringify(readUsageState(se, SID))).not.toContain('longRequestCount');
    const later: Context = { ...se, now: () => new Date('2026-11-20T13:00:00.000Z') };
    const first = mark();
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    for (const r of first()) expect(r.body).not.toHaveProperty('longRequestCount');
    // 同じ控えを、もう 1 度送り直すと、先に受けた castlist は 200（本文が同じ）。
    se.state.write(`usage/${SID}.jsonc`, { ...state, pending: { ...pending, rows: old } });
    const again = mark();
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    expect(again().map(r => r.status)).toEqual([200, 200]);
  });
});

describe('送りの途中で落ちた時', () => {
  test('castlist が応えない時は、送る行を控えに残し、次の回に、同じ id・同じ本文で送り直す（その間に写しが伸びていても）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    fake.intercept = seen => seen.path.startsWith('/api/usage/') ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    const pending = readUsageState(se, SID).pending;
    expect(pending?.rows).toHaveLength(1);
    expect(readUsageState(se, SID).n).toBe(0);
    fake.intercept = undefined;
    appendFileSync(transcript, line('m2', '2026-11-20T10:06:00.000Z'));
    const later: Context = { ...se, now: () => new Date('2026-11-20T13:00:00.000Z') };
    const puts = mark();
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    const sent = puts();
    expect(sent.map(r => r.path.split('-').at(-1))).toEqual(['1', '2']);
    // 送り直しの行は、控えた時刻と本文のまま（castlist は、本文の写しに送り手の時刻も入れる）。
    expect((sent[0]?.body as { apiRequestCount: number, sentAt: string }).apiRequestCount).toBe(1);
    expect(new Date((sent[0]?.body as { sentAt: string | number }).sentAt).toISOString()).toBe(pending?.rows[0]?.sentAt);
    expect(readUsageState(se, SID).pending).toBeUndefined();
    expect(readUsageState(se, SID).ids).toEqual(['m1', 'm2']);
  });

  test('1 行目が castlist に足された後に落ちても、送り直しは 200 で済み、2 重に足されない', async () => {
    const { se, tpm, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T11:05:00.000Z'));
    let n = 0;
    fake.intercept = seen => seen.path.startsWith('/api/usage/') && (n += 1) === 2 ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    fake.intercept = undefined;
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    expect(puts().map(r => r.status)).toEqual([200, 201]);
    expect(await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {})).toContain('合った: どのセッションも、API リクエストの数と額が一致');
  });

  test('更新の前に前の名（turns・maxContext）で控えた行も、新しい名に読み替えて送り、送れていた行は 200 で済む（t-m4kv）', async () => {
    const { se, tpm, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T11:05:00.000Z'));
    let n = 0;
    fake.intercept = seen => seen.path.startsWith('/api/usage/') && (n += 1) === 2 ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    fake.intercept = undefined;
    // 控えを、前のバージョンの roster が書いた形（前の名だけ）に書き替える。
    const state = readUsageState(se, SID);
    const old = (row: Record<string, unknown>): Record<string, unknown> => {
      const { apiRequestCount, peakTotalInputTokens, buckets, ...rest } = row;
      return { ...rest, turns: apiRequestCount, maxContext: peakTotalInputTokens, buckets: (buckets as Record<string, unknown>[]).map(({ apiRequestCount: c, ...b }) => ({ ...b, turns: c })) };
    };
    const pending = state.pending!;
    se.state.write(`usage/${SID}.jsonc`, { ...state, pending: { ...pending, rows: pending.rows.map(r => ({ ...r, row: old(r.row as unknown as Record<string, unknown>) })) } });
    expect(JSON.stringify(readUsageState(se, SID).pending)).not.toContain('apiRequestCount');
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    const sent = puts();
    expect(sent.map(r => r.status)).toEqual([200, 201]);
    for (const r of sent) {
      expect(r.body).toMatchObject({ apiRequestCount: 1 });
      // 前の名は送らない（castlist 3.0.0 は新しい名だけ）。
      expect(r.body).not.toHaveProperty('turns');
      expect(r.body).not.toHaveProperty('maxContext');
      expect((r.body as { buckets: Record<string, unknown>[] }).buckets.every(b => !('turns' in b) && typeof b.apiRequestCount === 'number')).toBe(true);
    }
    expect(await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {})).toContain('合った: どのセッションも、API リクエストの数と額が一致');
  });

  test('数の口を持たないバージョンの castlist（404）には、控えを残さず、上がった後に初めから送る', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    fake.intercept = seen => seen.path.startsWith('/api/usage/') ? { status: 404, type: 'UnknownOperationException', body: '知らない道' } : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'old' });
    // リクエストの間隔と cache の境（gapFrom）は、初めて読んだ所（0）のまま残る（files は進めない）。
    expect(readUsageState(se, SID)).toEqual({ session: SID, files: {}, ids: [], n: 0, gapFrom: { [transcript]: 0 } });
    fake.intercept = undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
  });

  test('castlist が断った行（形の誤り）は、記録に残して先へ進む（黙って済みにしない・止まり続けない）', async () => {
    const { se, tpm, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z', {}, 'claude-Opus[1m]') + line('m2', '2026-11-20T10:06:00.000Z'));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 2 });
    const refused = se.state.lines<{ id: string, code: number, session: string }>('usage-refused.jsonl');
    expect(refused).toHaveLength(1);
    expect(refused[0]).toMatchObject({ code: 400, session: SID });
    const out = await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {});
    expect(out.some(l => l.startsWith('違い: ') && l.includes('記録 2 リクエスト') && l.includes('castlist 1 リクエスト'))).toBe(true);
    expect(out).toContain('castlist が断った行: 1（状態の folder の usage-refused.jsonl）');
    expect(out.some(l => l.startsWith('値段の表に無い model（額を 0 で数えた）: claude-Opus[1m]'))).toBe(true);
  });
});

describe('中の失敗（5xx。t-smmy）', () => {
  const FAIL = { status: 500, type: 'InternalServerError', body: '中の失敗' };
  /** 使用量の行の番号（応答の id の終わりの n）。 */
  const numOf = (path: string): number => Number(path.split('-').at(-1));
  const usageNo = (...ns: number[]) => (seen: NextSeen): boolean => seen.path.startsWith('/api/usage/') && ns.includes(numOf(seen.path));
  /** このメンバー（SID）の行（使用量とリクエストの間隔と cache）。 */
  const bySe = (seen: NextSeen): boolean => (seen.body as { by?: string } | undefined)?.by === `claude.session:${SID}`;
  /** pick に当たる PUT に 500 を返す。返した path を並べて返す（偽の castlist は、挟んだ要求を requests() に入れない）。 */
  function failWhen(pick: (seen: NextSeen) => boolean): string[] {
    const failed: string[] = [];
    fake.intercept = (seen) => {
      if (seen.method !== 'PUT' || !pick(seen)) return undefined;
      failed.push(seen.path);
      return FAIL;
    };
    return failed;
  }
  /** h 時の行（1 時間ごとに別の使用量の行になる。同じ model の前の行との間隔は、リクエストの間隔と cache の行になる）。 */
  const hour = (h: number): string => `2026-11-20T${String(h).padStart(2, '0')}:05:00.000Z`;
  /** 同じ時刻の、model の違う行（使用量の行は別、リクエストの間隔と cache の行は作らない）。 */
  const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];
  const models = (prefix: string): string => MODELS.map((model, i) => line(`${prefix}${i}`, '2026-11-20T10:05:00.000Z', {}, model)).join('');

  test('1 度だけ 500 の行は、断った行にせず retry に残し、次の回に同じ id・同じ送り手の時刻で送る', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s1a', hour(1)) + line('s1b', hour(2)));
    let once = true;
    fake.intercept = (seen) => {
      if (!(once && usageNo(1)(seen))) return undefined;
      once = false;
      return FAIL;
    };
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    const state = readUsageState(se, SID);
    expect(state.retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 1]]);
    expect(state).toMatchObject({ n: 2, ids: ['s1a', 's1b'] });
    expect(state.pending).toBeUndefined();
    expect(se.state.lines('usage-refused.jsonl')).toEqual([]);
    const puts = mark();
    // retry で送れた行も、送った数に入る。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    const sent = puts();
    expect(sent.map(r => [r.status, numOf(r.path)])).toEqual([[201, 1]]);
    expect(new Date((sent[0]?.body as { sentAt: string }).sentAt).toISOString()).toBe(state.retry?.[0]?.sentAt);
    expect(readUsageState(se, SID).retry).toBeUndefined();
  });

  test(`いつも 500 の行があっても、同じ回の後ろの行と、次の回の新しい行（重ならない id）は送る。${MAX_ATTEMPTS} 回目で usage-refused.jsonl へ移す`, async () => {
    const { se, tpm, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s2a', hour(1)) + line('s2b', hour(2)));
    failWhen(usageNo(1));
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    appendFileSync(transcript, line('s2c', hour(3)));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [r.status, numOf(r.path)])).toEqual([[201, 2], [201, 3]]);
    const state = readUsageState(se, SID);
    expect(state.retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 2]]);
    expect(state.n).toBe(3);
    se.state.write(`usage/${SID}.jsonc`, { ...state, retry: state.retry?.map(r => ({ ...r, attempts: MAX_ATTEMPTS - 1 })) });
    appendFileSync(transcript, line('s2d', hour(4)));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(readUsageState(se, SID).retry).toBeUndefined();
    const refused = se.state.lines<{ id: string, code: number, reason: string, attempts: number, sentAt: string, row: { apiRequestCount: number } }>('usage-refused.jsonl');
    expect(refused).toEqual([expect.objectContaining({ id: state.retry?.[0]?.id, session: SID, code: 500, reason: 'expired', attempts: MAX_ATTEMPTS, sentAt: state.retry?.[0]?.sentAt })]);
    expect(refused[0]?.row.apiRequestCount).toBe(1);
    fake.intercept = undefined;
    const out = await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {});
    expect(out).toContain('castlist が断った行: 1（状態の folder の usage-refused.jsonl）');
  });

  test('どの行も 500 なら、その session だけをやめる（pending・読んだ所・回数は替えない）。片付けは次のセッションと仕事の出来事へ進む', async () => {
    const { w, tpm, se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s3a', hour(1)) + line('s3b', hour(2)) + line('s3c', hour(3)));
    const failed = failWhen(bySe);
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    const state = readUsageState(se, SID);
    expect(state).toMatchObject({ files: {}, ids: [], n: 0 });
    expect(state.pending?.rows).toHaveLength(3);
    expect(state.retry).toBeUndefined();
    expect(state.gapPending?.map(g => g.attempts)).toEqual([undefined, undefined]);
    // 3 行続いた後の確かめ（まだ 5xx を受けていない間の行）も 500。
    expect(failed.map(p => p.split('/')[2])).toEqual(['usage', 'usage', 'usage', 'request-intervals']);
    // 片付け: このメンバーの後のセッション（TPM メンバー）を送り、仕事の出来事の送り直しも動く。
    writeFileSync(join(project, `${tpmSid}.jsonl`), line('s3t', hour(1)));
    w.tpm.state.write('usage/checked.jsonc', { at: NOW, retryAt: NOW, next: SID });
    w.tpm.state.write('work/pending.jsonc', { items: [{ id: 'w-smmy-a', sentAt: NOW, body: { kind: 'done', occurredAt: NOW, key: 't-x7k2', by: `claude.session:${tpmSid}` }, attempts: 1, queuedAt: NOW }] });
    const since = fake.requests().length;
    await tidyUsage({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, { force: true });
    const seen = fake.requests().slice(since).filter(r => r.method === 'PUT');
    expect(seen.some(r => r.path.startsWith('/api/usage/') && (r.body as { by: string }).by === `claude.session:${tpmSid}`)).toBe(true);
    expect(seen.some(r => r.path === '/api/work/w-smmy-a')).toBe(true);
    expect(readUsageState(se, SID)).toEqual(state);
  });

  test('5xx が 2 行続いた後に通れば、2 行とも回数を足して先へ進む', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s4a', hour(1)) + line('s4b', hour(2)) + line('s4c', hour(3)));
    failWhen(usageNo(1, 2));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(readUsageState(se, SID).retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 1], [2, 1]]);
  });

  test('5xx の続きが使用量とリクエストの間隔と cache をまたいで 3 行になったら、その session をやめる（回数は足さない）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s5a', hour(1)) + line('s5b', hour(2)));
    const failed = failWhen(bySe);
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(failed.map(p => p.split('/')[2])).toEqual(['usage', 'usage', 'request-intervals']);
    const state = readUsageState(se, SID);
    // pending は送り終えたので、5xx の行は retry に移り、読んだ所は進む。
    expect(state.pending).toBeUndefined();
    expect(state.ids).toEqual(['s5a', 's5b']);
    expect(state.retry?.map(r => r.attempts)).toEqual([undefined, undefined]);
    expect(state.gapPending?.map(g => g.attempts)).toEqual([undefined]);
  });

  test('写しが見つからない session でも、retry を送る', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s6a', hour(1)) + line('s6b', hour(2)));
    failWhen(usageNo(1));
    await pushUsage(se, fake.url, SID);
    expect(readUsageState(se, SID).retry).toHaveLength(1);
    fake.intercept = undefined;
    rmSync(transcript);
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [r.status, numOf(r.path)])).toEqual([[201, 1]]);
    expect(readUsageState(se, SID).retry).toBeUndefined();
  });

  test('前の pending の頭の 3 行がいつも 500 でも、4 行目を確かめに送って続け、3 行を retry に移して読んだ所を進める', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, models('s7'));
    fake.intercept = seen => seen.path.startsWith('/api/usage/') ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    expect(readUsageState(se, SID).pending?.rows).toHaveLength(4);
    failWhen(usageNo(1, 2, 3));
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [r.status, numOf(r.path)])).toEqual([[201, 4]]);
    const state = readUsageState(se, SID);
    expect(state.pending).toBeUndefined();
    expect(state.ids).toEqual(['s70', 's71', 's72', 's73']);
    expect(state.retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 1], [2, 1], [3, 1]]);
    appendFileSync(transcript, line('s7x', '2026-11-20T11:05:00.000Z'));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [r.status, numOf(r.path)])).toEqual([[201, 4], [201, 5]]);
    expect(readUsageState(se, SID).retry?.map(r => r.attempts)).toEqual([2, 2, 2]);
  });

  test('確かめの間の行が口を持たないバージョン（404）なら、pending の残りの行で確かめて続ける', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s11a', hour(1)) + line('s11b', hour(2)) + line('s11c', hour(3)) + line('s11d', hour(4)));
    fake.intercept = (seen) => {
      if (seen.method !== 'PUT') return undefined;
      if (seen.path.startsWith('/api/request-intervals/')) return { status: 404, type: 'UnknownOperationException', body: '知らない道' };
      return usageNo(1, 2, 3)(seen) ? FAIL : undefined;
    };
    const puts = mark();
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [r.status, numOf(r.path)])).toEqual([[201, 4]]);
    const state = readUsageState(se, SID);
    expect(state.pending).toBeUndefined();
    expect(state.retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 1], [2, 1], [3, 1]]);
    // 間の行は、口の無いバージョンの間は数えずに残す。
    expect(state.gapPending?.map(g => g.attempts)).toEqual([undefined, undefined, undefined]);
  });

  test('確かめの行も 500 なら、その session をやめ、回数を足さない', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, models('s8'));
    const failed = failWhen(usageNo(1, 2, 3, 4));
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(failed.map(numOf)).toEqual([1, 2, 3, 4]);
    const state = readUsageState(se, SID);
    expect(state.pending?.rows).toHaveLength(4);
    expect(state).toMatchObject({ files: {}, n: 0 });
    expect(state.retry).toBeUndefined();
  });

  test('pending の行が全て 500 でも、リクエストの間隔と cache の行が通れば、それを確かめにして続け、pending の行を retry に移す', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s9a', hour(1)) + line('s9b', hour(2)) + line('s9c', hour(3)));
    const failed = failWhen(usageNo(1, 2, 3));
    const since = fake.requests().length;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    // 3 行で 1 度、間の行を確かめに送る。後は、残りの間の行を送る（retry に移した行は、この回にもう試したので送らない）。
    expect(failed.map(numOf)).toEqual([1, 2, 3]);
    expect(fake.requests().slice(since).map(r => [r.status, r.path])).toEqual([[201, '/api/request-intervals/g-s9b'], [201, '/api/request-intervals/g-s9c']]);
    const state = readUsageState(se, SID);
    expect(state.pending).toBeUndefined();
    expect(state.retry?.map(r => [numOf(r.id), r.attempts])).toEqual([[1, 1], [2, 1], [3, 1]]);
    expect(state.gapPending).toBeUndefined();
  });

  test('retry の行が 500 で、その後の間の行が通れば、retry の行の回数を足す。5xx でない応答の無い回は足さない', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('s10a', hour(1)) + line('s10b', hour(2)));
    let gapOnce = true;
    fake.intercept = (seen) => {
      if (usageNo(1)(seen)) return FAIL;
      if (gapOnce && seen.path === '/api/request-intervals/g-s10b') {
        gapOnce = false;
        return FAIL;
      }
      return undefined;
    };
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(readUsageState(se, SID).retry?.map(r => r.attempts)).toEqual([1]);
    expect(readUsageState(se, SID).gapPending?.map(g => g.attempts)).toEqual([1]);
    // 次の回: retry（500）→ 前に 5xx を受けた間の行（201）。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(readUsageState(se, SID).retry?.map(r => r.attempts)).toEqual([2]);
    expect(readUsageState(se, SID).gapPending).toBeUndefined();
    // 次の回: 残りは retry の 500 の行だけ。5xx でない応答が無いので、数えない。
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    expect(readUsageState(se, SID).retry?.map(r => r.attempts)).toEqual([2]);
  });
});

describe('同じ起こしの、ほかの session の写し（resume・fork）', () => {
  test('前の session で数えた応答が、次の session の写しに写されていても、2 度数えない', async () => {
    const { se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T10:06:00.000Z'));
    await pushUsage(se, fake.url, SID);
    const forked: Context = { ...se, env: { ...se.env, CLAUDE_CODE_SESSION_ID: SID2 } };
    const copy = join(project, `${SID2}.jsonl`);
    writeFileSync(copy, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T10:06:00.000Z') + line('m3', '2026-11-20T10:30:00.000Z'));
    await sessionStart(forked, startInput('fork', SID2, copy));
    const puts = mark();
    expect(await pushUsage(forked, fake.url, SID2)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [(r.body as { by: string }).by, (r.body as { apiRequestCount: number }).apiRequestCount])).toEqual([[`claude.session:${SID2}`, 1]]);
  });

  test('前の session が、castlist の止まっている間に控えて送れていない API リクエストも、次の session は 2 度数えない（review-10 の #1）', async () => {
    const { se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    fake.intercept = seen => seen.path.startsWith('/api/usage/') ? 'drop' : undefined;
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'down' });
    fake.intercept = undefined;
    const forked: Context = { ...se, env: { ...se.env, CLAUDE_CODE_SESSION_ID: SID2 } };
    const copy = join(project, `${SID2}.jsonl`);
    writeFileSync(copy, line('m1', '2026-11-20T10:05:00.000Z') + line('m3', '2026-11-20T10:30:00.000Z'));
    await sessionStart(forked, startInput('fork', SID2, copy));
    const puts = mark();
    // fork のセッションが先に取り込まれても、控えの残った m1 は数えない。
    expect(await pushUsage(forked, fake.url, SID2)).toEqual({ kind: 'ok', sent: 1 });
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => [(r.body as { by: string }).by, (r.body as { apiRequestCount: number }).apiRequestCount])).toEqual([[`claude.session:${SID2}`, 1], [`claude.session:${SID}`, 1]]);
  });

  test('片付けは、起こしの古い順に回り、突き合わせも、取り込みが付けたセッションで数える（review-10 の #4）', async () => {
    const { tpm, se, project, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const forked: Context = { ...se, env: { ...se.env, CLAUDE_CODE_SESSION_ID: SID2 } };
    const copy = join(project, `${SID2}.jsonl`);
    writeFileSync(copy, line('m1', '2026-11-20T10:05:00.000Z') + line('m3', '2026-11-20T10:30:00.000Z'));
    await sessionStart(forked, startInput('fork', SID2, copy));
    const order = sweepOrder(tpm);
    expect(order.indexOf(SID)).toBeLessThan(order.indexOf(SID2));
    // fork のセッションが先に終わって、m1 を持っていった時も、突き合わせは合う。
    await pushUsage(forked, fake.url, SID2);
    await pushUsage(se, fake.url, SID);
    expect((await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {})).at(-1)).toBe('合った: どのセッションも、API リクエストの数と額が一致');
  });
});

describe('セッションの鍵', () => {
  test('ほかの process が同じセッションを取り込んでいる間（鍵が在る）は、そのセッションを飛ばす。落ちて残った古い鍵は、取り直す（review-10 の #3）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    se.state.write(`usage/${SID}.lock`, { at: NOW, pid: 1 });
    expect(await pushUsage(se, fake.url, SID)).toEqual({ kind: 'none' });
    const later: Context = { ...se, now: () => new Date(Date.parse(NOW) + 11 * 60 * 1000) };
    expect(await pushUsage(later, fake.url, SID)).toEqual({ kind: 'ok', sent: 1 });
    expect(se.state.read(`usage/${SID}.lock`)).toBeUndefined();
  });

  test('取り込みが 10 分を越えて、ほかの process が古くなった鍵を取り直した後は、終わっても、その新しい鍵を外さない（brief-26）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const theirs = { at: NOW, pid: 2, token: 'theirs' };
    let taken = false;
    // 送っている間に、ほかの process が鍵を取り直した（古くなった鍵を外して、自分の鍵を置いた）。
    const wait = (): number => {
      if (!taken) se.state.write(`usage/${SID}.lock`, theirs);
      taken = true;
      return 60_000;
    };
    expect(await pushUsage(se, fake.url, SID, wait)).toEqual({ kind: 'ok', sent: 1 });
    expect(taken).toBe(true);
    expect(se.state.read(`usage/${SID}.lock`)).toEqual(theirs);
  });
});

describe('メンバーを閉じる命令（roster close）', () => {
  test('閉じる前に、そのメンバーの数を取り込む（hook が届かなくても）', async () => {
    const { tpm, se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const since = fake.requests().length;
    await close(tpm, 't-x7k2');
    const after = fake.requests().slice(since).filter(r => r.method === 'PUT').map(r => r.path.split('/').slice(0, 3).join('/'));
    expect(after).toEqual(['/api/usage', '/api/events']);
  });
});

describe('TPM メンバーの側の片付け', () => {
  test('メンバーの session では何もしない。TPM メンバーの session で、hook を持たないセッション（控えに写しの path が無いセッション）も、置き場から探して取り込む', async () => {
    const { tpm, se, w, transcript } = await launched();
    // 写しの path を知らせない（前のバージョンで始まったセッション）。
    await sessionStart(se, startInput('startup', SID, '/nonexistent/transcript.jsonl'));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    w.tpm.state.remove('usage/checked.jsonc');
    const puts = mark();
    await tidyUsage(se);
    expect(puts()).toEqual([]);
    await tidyUsage(tpm);
    expect(puts().map(r => (r.body as { by: string }).by)).toEqual([`claude.session:${SID}`]);
  });

  describe('値段の表に無い model を台帳で知らせる（t-8sad）', () => {
    const told = (tpm: Context): string[] => readIncidents(tpm).filter(i => i.tags.includes('値段の表')).map(i => i.text);
    const tidy = (tpm: Context): Promise<string[]> => tidyUsage(tpm, { force: true });

    test('額 0 で送り、片付けが model ごとに 1 度だけ知らせる。同じ model のリクエストが増えても、もう知らせない', async () => {
      const { tpm, se, transcript } = await launched();
      await sessionStart(se, startInput('startup', SID, transcript));
      writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T10:06:00.000Z', {}, 'claude-zzz-9') + line('m3', '2026-11-20T10:07:00.000Z', {}, 'claude-zzz-9'));
      const puts = mark();
      await sessionEnd(se, endInput(SID, transcript));
      const sent = puts().map(r => r.body as { model: string, costMicroUsd: number });
      expect(sent.find(b => b.model === 'claude-zzz-9')?.costMicroUsd).toBe(0);
      expect(sent.find(b => b.model === 'claude-opus-5-5')?.costMicroUsd).toBeGreaterThan(0);
      expect(readUsageState(se, SID).unpriced).toEqual({ 'claude-zzz-9': '2026-11-20T10:06:00.000Z' });
      // 取り込みは終わる時の hook（メンバーの側）。知らせるのは TPM メンバーの側の片付け。
      expect(told(tpm)).toEqual([]);
      const lines = await tidy(tpm);
      expect(lines).toEqual([expect.stringMatching(/^台帳に書きました（#\d+）: 値段の表/) as unknown]);
      expect(told(tpm)).toEqual(['値段の表（roster の cli/src/usage.ts の PRICES）に無い model の API リクエストの額を 0 と数えた（castlist へ送る行の額も 0）: claude-zzz-9（2026-11-20T10:06:00.000Z から）。表に足すまで、使った量の画面で額が $0.00 と出る（送った行の額は後から替わらない）']);
      appendFileSync(transcript, line('m4', '2026-11-20T10:08:00.000Z', {}, 'claude-zzz-9'));
      await sessionEnd(se, endInput(SID, transcript));
      expect(readUsageState(se, SID).unpriced).toEqual({ 'claude-zzz-9': '2026-11-20T10:06:00.000Z' });
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
    });

    test('2 つのセッションの別々の model は、どちらも控えに残り、1 件にまとめて知らせる。知らせた後に別のセッションが同じ model を使っても、もう知らせない', async () => {
      const { tpm, se, project, transcript } = await launched();
      const other2: Context = { ...se, env: { ...se.env, CLAUDE_CODE_SESSION_ID: SID2 } };
      const transcript2 = join(project, `${SID2}.jsonl`);
      await sessionStart(se, startInput('startup', SID, transcript));
      await sessionStart(other2, startInput('startup', SID2, transcript2));
      writeFileSync(transcript, line('a1', '2026-11-20T10:05:00.000Z', {}, 'claude-aaa-1'));
      writeFileSync(transcript2, line('b1', '2026-11-20T10:04:00.000Z', {}, 'claude-bbb-1'));
      // 2 つのセッションの取り込みが、同じ時に走る（控えはセッションごとなので、互いを消さない）。
      await Promise.all([pushUsage(se, fake.url, SID), pushUsage(other2, fake.url, SID2)]);
      expect(await tidy(tpm)).toHaveLength(1);
      expect(told(tpm)).toEqual([expect.stringContaining(': claude-aaa-1（2026-11-20T10:05:00.000Z から）・claude-bbb-1（2026-11-20T10:04:00.000Z から）。') as unknown]);
      appendFileSync(transcript2, line('b2', '2026-11-20T10:09:00.000Z', {}, 'claude-aaa-1'));
      await pushUsage(other2, fake.url, SID2);
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
    });

    test('知らせる鍵がほかの片付けに取られている間は、知らせずに次の回に回す', async () => {
      const { tpm, se, transcript } = await launched();
      await sessionStart(se, startInput('startup', SID, transcript));
      writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z', {}, 'claude-zzz-9'));
      await pushUsage(se, fake.url, SID);
      expect(tpm.state.create('usage/unpriced.lock', { at: NOW, pid: 1 })).toBe(true);
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toEqual([]);
      tpm.state.remove('usage/unpriced.lock');
      expect(await tidy(tpm)).toHaveLength(1);
      expect(told(tpm)).toHaveLength(1);
    });
  });

  test('1 時間に 1 度だけ判じる。全て取り込めた時だけ、判じた時刻を控える', async () => {
    const { tpm, se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    // launched の中の名乗り（roster hello）で、もう 1 度判じている。
    expect(tpm.state.read<{ at: string }>('usage/checked.jsonc')?.at).toBe(NOW);
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const puts = mark();
    await tidyUsage(tpm);
    expect(puts()).toEqual([]);
    const later: Context = { ...tpm, now: () => new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS) };
    fake.intercept = seen => seen.path.startsWith('/api/usage/') ? 'drop' : undefined;
    await tidyUsage(later);
    expect(tpm.state.read<{ at: string }>('usage/checked.jsonc')?.at).toBe(NOW);
    fake.intercept = undefined;
    // 答えなかった後は、5 分待ってから聞き直す（下の試験）。
    const retry: Context = { ...tpm, now: () => new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS + USAGE_RETRY_MS) };
    await tidyUsage(retry);
    expect(puts().filter(r => r.status === 201)).toHaveLength(1);
    expect(tpm.state.read<{ at: string, retryAt?: string }>('usage/checked.jsonc')).toEqual({ at: new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS + USAGE_RETRY_MS).toISOString() });
  });

  test('時間の上限を過ぎたら、残りは次の回に回し、次は止めたセッションから続ける（review-10 の #5）', async () => {
    const { tpm, se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const stopped = await sweepUsage(tpm, fake.url, -1);
    expect(stopped).toMatchObject({ sent: 0, done: false });
    expect(sweepOrder(tpm, stopped.next)[0]).toBe(stopped.next);
    expect(await sweepUsage(tpm, fake.url, 10_000, stopped.next)).toEqual({ sent: 1, done: true });
  });

  test('castlist が答えない時は、5 分の間、聞き直さない（TPM メンバーの命令のたびに待たない。review-10 の #2）', async () => {
    const { tpm, se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    const t1: Context = { ...tpm, now: () => new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS) };
    let asked = 0;
    fake.intercept = (seen) => {
      if (!seen.path.startsWith('/api/usage/')) return undefined;
      asked += 1;
      return 'drop';
    };
    await tidyUsage(t1);
    expect(asked).toBe(1);
    await tidyUsage(t1);
    await tidyUsage({ ...tpm, now: () => new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS + USAGE_RETRY_MS - 1) });
    expect(asked).toBe(1);
    fake.intercept = undefined;
    const puts = mark();
    await tidyUsage({ ...tpm, now: () => new Date(Date.parse(NOW) + USAGE_CHECK_EVERY_MS + USAGE_RETRY_MS) });
    expect(puts().filter(r => r.status === 201)).toHaveLength(1);
  });
});

describe('写しの path', () => {
  test('guard は、写しの path をセッションの控えに書く（前のバージョンで始まったセッション）', async () => {
    const { se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, '/nonexistent/transcript.jsonl'));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z'));
    await guard(se, JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, session_id: SID, transcript_path: transcript }));
    expect(readSession(se, SID)?.transcript).toBe(transcript);
  });

  // 圧縮の印の欄を載せる試験は compacted.test.ts（印は hook が返った後に書かれるので、子が読む。AI-100）。
});

describe('突き合わせ（roster castlist usage-check）', () => {
  test('記録から直に数えた値と、castlist の行の合計が合えば「合った」。まだ送っていない分は違いに出る', async () => {
    const { tpm, se, transcript } = await launched();
    await sessionStart(se, startInput('startup', SID, transcript));
    writeFileSync(transcript, line('m1', '2026-11-20T10:05:00.000Z') + line('m2', '2026-11-20T11:05:00.000Z'));
    await pushUsage(se, fake.url, SID);
    const at13: Context = { ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') };
    const out = await usageCheck(at13, {});
    expect(out[1]).toMatch(/^セッション: 1（記録から直に数えた: 2 リクエスト・0\.00 ドル／castlist の行の合計: 2 リクエスト・0\.00 ドル）$/);
    expect(out.at(-1)).toBe('合った: どのセッションも、API リクエストの数と額が一致');
    appendFileSync(transcript, line('m3', '2026-11-20T11:30:00.000Z'));
    const again = await usageCheck(at13, {});
    expect(again.some(l => /^違い: t-x7k2-swe\.1 記録 3 リクエスト.*castlist 2 リクエスト/.test(l))).toBe(true);
    expect(again.at(-1)).toMatch(/^合わないセッション: 1/);
    // 窓の外の API リクエストは数えない。窓の端は、時の境に切り下げる（10:20〜11:10 は、10:00〜11:00）。
    const narrow = await usageCheck(at13, { from: '2026-11-20T10:20:00Z', to: '2026-11-20T11:10:00Z' });
    expect(narrow[0]).toBe('窓: 2026-11-20T10:00:00.000Z 〜 2026-11-20T11:00:00.000Z（API リクエストの時刻。端は時の境）');
    expect(narrow[1]).toMatch(/^セッション: 1（記録から直に数えた: 1 リクエスト・0\.00 ドル／castlist の行の合計: 1 リクエスト/);
    expect(narrow.at(-1)).toBe('合った: どのセッションも、API リクエストの数と額が一致');
  });

  test('窓が 31 日を越える・読めない時刻は、送らずに断る。castlist を設定していなければ、そう言う', async () => {
    const { tpm } = await launched();
    expect(await usageCheck(tpm, { from: '2026-01-01T00:00:00Z', to: '2026-11-20T00:00:00Z' })).toEqual(['窓（--from から --to）は 31 日までにしてください']);
    expect(await usageCheck(tpm, { from: 'きのう' })).toEqual(['--from・--to は、読める時刻（2026-11-27T00:00:00Z など）にしてください']);
    expect(await usageCheck(world().tpm, {})).toEqual(['castlist を設定していないので、突き合わせる物が無い']);
  });
});

describe('Codex CLI の会話（会話の記録 rollout から数える。AI-82）', () => {
  const THREAD = '0199aaaa-0000-7000-8000-000000000009';
  /** rollout の、使った量の行（見本）。 */
  const codexLine = (response: string, at: string, model = 'gpt-6.3-astra'): string => `${JSON.stringify({
    timestamp: at,
    ordinal: 1,
    type: 'token_usage_record',
    payload: { thread_id: THREAD, turn_id: 'turn-1', response_id: response, model, usage: { input_tokens: 1000, cached_input_tokens: 600, cache_write_input_tokens: 100, output_tokens: 50, reasoning_output_tokens: 20, total_tokens: 1050 } },
  })}\n`;
  /** rollout の、turn の初めの行（見本）。 */
  const turnLine = (turn: string, effort: string): string =>
    `${JSON.stringify({ timestamp: '2026-11-20T10:00:00.000Z', type: 'turn_context', payload: { turn_id: turn, model: 'gpt-6.3-astra', effort } })}\n`;
  /** 枠の行（使った量ではないので数えない）。 */
  const limit = `${JSON.stringify({ timestamp: '2026-11-20T10:05:01.000Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 2, window_minutes: 300, resets_at: 1795190000 } } } })}\n`;

  /** Codex の置き場に見立てた一時の folder と、その会話の rollout の path。 */
  function codexHome(): { dir: string, rollout: string } {
    const dir = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    temps.push(dir);
    const folder = join(dir, 'sessions', '2026', '11', '20');
    mkdirSync(folder, { recursive: true });
    return { dir, rollout: join(folder, `rollout-2026-11-20T10-00-00-${THREAD}.jsonl`) };
  }

  /** Codex CLI のメンバーの hook の周り（会話の id の変数は無い。Claude Code の置き場も無い）。 */
  const hookOf = (se: Context, home: string): Context => withEnv(se, { CLAUDE_CODE_SESSION_ID: undefined, CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: home });

  test('始まりの hook が rollout の path を控え、終わりの hook が、送り手 codex.session・API の定価の額の行で castlist へ送る。2 度目は増えた分だけ', async () => {
    const { se } = await launched();
    const { dir, rollout } = codexHome();
    const hook = hookOf(se, dir);
    writeFileSync(rollout, codexLine('r1', '2026-11-20T10:05:00.000Z') + limit + codexLine('r1', '2026-11-20T10:05:02.000Z') + codexLine('r2', '2026-11-20T10:09:00.000Z'));
    await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
    expect(readSession(hook, THREAD)).toMatchObject({ cli: 'codex', transcript: rollout });
    const puts = mark();
    await sessionEnd(hook, endInput(THREAD, rollout));
    const sent = puts();
    expect(sent.map(r => r.status)).toEqual([201]);
    expect(sent[0]?.path).toMatch(new RegExp(`^/api/usage/u-[0-9a-f]{8}-${THREAD}-1$`));
    expect(sent[0]?.body).toMatchObject({
      by: `codex.session:${THREAD}`,
      model: 'gpt-6.3-astra',
      speed: 'standard',
      serviceTier: 'standard',
      apiRequestCount: 2,
      inputTokens: 600,
      outputTokens: 100,
      cacheReadTokens: 1200,
      cacheWrite5mTokens: 200,
      cacheWrite1hTokens: 0,
      // gpt-6.3-astra の Short の値段: 入力 600 × 8 + 出力 100 × 40 + cache の読み 1200 × 0.4 + 書き 200 × 10（30 分の値段を 5 分の欄に当てる）。
      costMicroUsd: 4800 + 4000 + 480 + 2000,
    });
    expect(sent[0]?.body).not.toHaveProperty('agent');
    expect(readUsageState(hook, THREAD)).toMatchObject({ n: 1, ids: ['r1', 'r2'] });
    expect(Object.keys(readUsageState(hook, THREAD).files)).toEqual([rollout]);
    appendFileSync(rollout, codexLine('r2', '2026-11-20T10:09:01.000Z') + codexLine('r3', '2026-11-20T10:30:00.000Z'));
    const more = mark();
    expect(await pushUsage(hook, fake.url, THREAD)).toEqual({ kind: 'ok', sent: 1 });
    expect(more().map(r => (r.body as { apiRequestCount: number }).apiRequestCount)).toEqual([1]);
    // リクエストの間隔と cache の行は作らない。
    expect(fake.requests().filter(r => r.path.startsWith('/api/request-intervals/') && JSON.stringify(r.body).includes(THREAD))).toEqual([]);
  });

  test('登録は CLI の名（codex）を送る。turn の初めの行が前の回の読みに来ても、次の回の使った量の行に、その turn の effort を当てる', async () => {
    const { se } = await launched();
    const { dir, rollout } = codexHome();
    const hook = hookOf(se, dir);
    writeFileSync(rollout, turnLine('turn-1', 'high'));
    const since = fake.requests().length;
    await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
    const register = fake.requests().slice(since).filter(r => r.method === 'POST' && r.path === '/api/sessions');
    expect(register.map(r => (r.body as { cli?: string }).cli)).toEqual(['codex']);
    expect(await pushUsage(hook, fake.url, THREAD)).toEqual({ kind: 'none' });
    expect(readUsageState(hook, THREAD).codex?.turn).toEqual({ id: 'turn-1', effort: 'high' });
    appendFileSync(rollout, codexLine('r1', '2026-11-20T10:05:00.000Z'));
    const puts = mark();
    expect(await pushUsage(hook, fake.url, THREAD)).toEqual({ kind: 'ok', sent: 1 });
    expect(puts().map(r => (r.body as { effort?: string }).effort)).toEqual(['high']);
    // 記録が短くなって頭から読み直した時は、前の turn を持ち越さない（初めの行が無い使った量の行は effort なし）。
    writeFileSync(rollout, codexLine('r9', '2026-11-20T10:40:00.000Z'));
    const reread = mark();
    expect(await pushUsage(hook, fake.url, THREAD)).toEqual({ kind: 'ok', sent: 1 });
    const bodies = reread().map(r => r.body as Record<string, unknown>);
    expect(bodies.map(b => Object.hasOwn(b, 'effort'))).toEqual([false]);
    expect(readUsageState(hook, THREAD).codex?.turn).toBeUndefined();
  });

  test('控えに rollout の path が無ければ、Codex の置き場を会話の id で探す（Claude Code の置き場は見ない）。TPM メンバーの側の片付けも取り込む', async () => {
    const { tpm, se, w, project } = await launched();
    const { dir, rollout } = codexHome();
    const hook = hookOf(se, dir);
    await sessionStart(hook, startInput('startup', THREAD, '/nonexistent/rollout.jsonl'), 'codex');
    // Claude Code の置き場に同じ id の写しが在っても、読まない。
    writeFileSync(join(project, `${THREAD}.jsonl`), line('m1', '2026-11-20T10:05:00.000Z'));
    writeFileSync(rollout, codexLine('r1', '2026-11-20T10:05:00.000Z'));
    w.tpm.state.remove('usage/checked.jsonc');
    const puts = mark();
    // 置き場を知らない session（CODEX_HOME が無い）からは、探さない。
    await tidyUsage(tpm);
    expect(puts()).toEqual([]);
    w.tpm.state.remove('usage/checked.jsonc');
    await tidyUsage(withEnv(tpm, { CODEX_HOME: dir }));
    expect(puts().map(r => (r.body as { by: string, model: string }).by)).toEqual([`codex.session:${THREAD}`]);
  });

  test('要約（圧縮）の出来事は、rollout から圧縮の印を読まない（Claude Code の写しの形の行が在っても、欄は空）', async () => {
    const { se } = await launched();
    const { dir, rollout } = codexHome();
    const hook = hookOf(se, dir);
    writeFileSync(rollout, `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-11-20T10:06:00.000Z', compactMetadata: { trigger: 'auto', preTokens: 300000, postTokens: 60000 } })}\n`);
    await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
    const since = fake.requests().length;
    await sessionStart(hook, startInput('compact', THREAD, rollout), 'codex');
    const events = fake.requests().slice(since).filter(r => r.method === 'PUT' && r.path.startsWith('/api/events/'));
    expect(events.map(r => [(r.body as { type: string }).type, (r.body as { detail: unknown }).detail])).toEqual([['compacted', {}]]);
  });

  test('突き合わせ（usage-check）は、Codex の会話を Codex の読み手で数え、値段の表に無い model を Claude Code の会話と同じに名指す（t-c45t）', async () => {
    const { tpm, se } = await launched();
    const { dir, rollout } = codexHome();
    const hook = hookOf(se, dir);
    writeFileSync(rollout, codexLine('r1', '2026-11-20T10:05:00.000Z', 'gpt-x') + codexLine('r2', '2026-11-20T11:05:00.000Z', 'gpt-x'));
    await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
    await pushUsage(hook, fake.url, THREAD);
    const out = await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {});
    expect(out[1]).toMatch(/^セッション: 1（記録から直に数えた: 2 リクエスト・0\.00 ドル／castlist の行の合計: 2 リクエスト・0\.00 ドル）$/);
    expect(out.at(-1)).toBe('合った: どのセッションも、API リクエストの数と額が一致');
    expect(out).toContain('値段の表に無い model（額を 0 で数えた）: gpt-x');
  });

  describe('会話の記録が読めなかった時に、台帳で知らせる', () => {
    const THREAD2 = '0199aaaa-0000-7000-8000-00000000000a';
    /** 数の欄の名が替わった、使った量の行（前の名の欄が無い）。 */
    const renamed = (response: string, at: string): string => `${JSON.stringify({
      timestamp: at,
      ordinal: 1,
      type: 'token_usage_record',
      payload: { thread_id: THREAD, turn_id: 'turn-1', response_id: response, model: 'gpt-x', usage: { input: 1000, cached_input: 600, output: 50 } },
    })}\n`;
    /** turn の終わりの行。 */
    const done = (at: string): string => `${JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1' } })}\n`;
    /** Codex の会話の記録に付けた台帳の件。 */
    const told = (ctx: Context): string[] => readIncidents(ctx).filter(i => i.tags.includes('Codexの記録')).map(i => i.text);
    /** 1 時間の判じを飛ばして、片付けを 1 回流す。 */
    const tidy = (tpm: Context): Promise<string[]> => tidyUsage(tpm, { force: true });

    test('数の欄の名が替わった行は、0 として送らず、読めなかった行に数える。読めた行の量は落ちない。終わる時の hook が先に読んだ後でも、片付けが台帳に 1 件書き、次の回も、行が増えた後の回も書かない', async () => {
      const { tpm, se } = await launched();
      const { dir, rollout } = codexHome();
      const hook = hookOf(se, dir);
      writeFileSync(rollout, codexLine('r1', '2026-11-20T10:05:00.000Z') + renamed('r2', '2026-11-20T10:06:00.000Z') + done('2026-11-20T10:06:01.000Z'));
      await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
      const puts = mark();
      await sessionEnd(hook, endInput(THREAD, rollout));
      expect(puts().map(r => (r.body as { apiRequestCount: number, inputTokens: number }))).toMatchObject([{ apiRequestCount: 1, inputTokens: 300 }]);
      expect(marksOf(readUsageState(hook, THREAD))).toEqual({ usageLines: 2, turnsDone: 1, unread: { tokens: 1 } });
      expect(told(tpm)).toEqual([]);
      const lines = await tidy(tpm);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^台帳に書きました（#\d+）: Codex CLI の会話の記録（rollout）の使った量の行で、トークンの数を読めなかった（セッション 1: \S+（1 行）/);
      expect(told(tpm)).toHaveLength(1);
      expect(readUsageState(hook, THREAD).codexTold).toEqual({ unread: { tokens: 1 } });
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
      // 読めない行が増えても、同じセッションの同じ訳は、もう知らせない（片付けの回ごとに件を並べない。数は控えと usage-check に出る）。
      appendFileSync(rollout, renamed('r3', '2026-11-20T10:07:00.000Z'));
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
      expect(marksOf(readUsageState(hook, THREAD))?.unread).toEqual({ tokens: 2 });
    });

    test('正しい 0・無くてもよい内訳の無い行・ふつうの会話の行だけでは知らせない', async () => {
      const { tpm, se } = await launched();
      const { dir, rollout } = codexHome();
      const hook = hookOf(se, dir);
      const zero = `${JSON.stringify({ timestamp: '2026-11-20T10:05:00.000Z', ordinal: 1, type: 'token_usage_record', payload: { turn_id: 'turn-1', response_id: 'r1', model: 'gpt-6.3-astra', usage: { input_tokens: 0, cached_input_tokens: 0, output_tokens: 0 } } })}\n`;
      writeFileSync(rollout, zero + limit + other('2026-11-20T10:05:02.000Z') + done('2026-11-20T10:05:03.000Z') + done('2026-11-20T10:06:03.000Z') + done('2026-11-20T10:07:03.000Z'));
      await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
      const puts = mark();
      expect(await tidy(tpm)).toEqual([]);
      expect(puts().map(r => (r.body as { apiRequestCount: number }).apiRequestCount)).toEqual([1]);
      expect(marksOf(readUsageState(hook, THREAD))).toEqual({ usageLines: 1, turnsDone: 3, unread: {} });
      expect(told(tpm)).toEqual([]);
    });

    test('使った量の行の種類の名が替わって 1 つも数えられない時は、turn が 2 つ終わった所で 1 度だけ知らせる（1 つではまだ知らせない）', async () => {
      const { tpm, se } = await launched();
      const { dir, rollout } = codexHome();
      const hook = hookOf(se, dir);
      const moved = `${JSON.stringify({ timestamp: '2026-11-20T10:05:00.000Z', type: 'token_usage', payload: { response_id: 'r1', model: 'gpt-x', usage: { input_tokens: 1000, cached_input_tokens: 0, output_tokens: 50 } } })}\n`;
      writeFileSync(rollout, moved + done('2026-11-20T10:05:03.000Z'));
      await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
      expect(await tidy(tpm)).toEqual([]);
      appendFileSync(rollout, moved + done('2026-11-20T10:06:03.000Z'));
      const lines = await tidy(tpm);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('使った量の行が 1 つも無い（セッション 1: ');
      expect(lines[0]).toContain('（2 turn）');
      expect(await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {})).toContain('使った量の行が 1 つも無い Codex CLI のセッション（turn が 2 つ以上終わっている）: 1');
      appendFileSync(rollout, moved + done('2026-11-20T10:07:03.000Z'));
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
      // 突き合わせ（usage-check）も、同じ数を出す。
      appendFileSync(rollout, renamed('r9', '2026-11-20T10:08:00.000Z'));
      const out = await usageCheck({ ...tpm, now: () => new Date('2026-11-20T13:00:00.000Z') }, {});
      expect(out).toContain('Codex CLI の会話の記録（rollout）で読めなかった、使った量の行: 1（セッション 1。数に入れていない）');
    });

    test('台帳に書けなかった回の後は、次の回にもう 1 度書き、2 件にならない。castlist が応えない回でも書く', async () => {
      const { tpm, se } = await launched();
      const { dir, rollout } = codexHome();
      const hook = hookOf(se, dir);
      writeFileSync(rollout, renamed('r1', '2026-11-20T10:06:00.000Z'));
      await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
      await pushUsage(hook, fake.url, THREAD);
      // 台帳の件の folder の所に file を置き、書けなくする。
      const folder = join(ledgerDir(tpm), 'incidents');
      rmSync(folder, { recursive: true, force: true });
      mkdirSync(dirname(folder), { recursive: true });
      writeFileSync(folder, '');
      expect(await tidy(tpm)).toEqual([]);
      expect(readUsageState(hook, THREAD).codexTold).toBeUndefined();
      expect(tpm.state.read(`usage/${THREAD}.lock`)).toBeUndefined();
      rmSync(folder);
      fake.intercept = () => 'drop';
      expect(await tidy(tpm)).toHaveLength(1);
      expect(await tidy(tpm)).toEqual([]);
      fake.intercept = undefined;
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(1);
    });

    test('片付けの控え（usage/checked.jsonc）を読めない時も、誤りを投げずに終わる（呼んだ命令を止めない）', async () => {
      const { tpm } = await launched();
      mkdirSync(join(tpm.state.dir, 'usage'), { recursive: true });
      writeFileSync(join(tpm.state.dir, 'usage', 'checked.jsonc'), '{ "at": ');
      expect(() => tpm.state.read('usage/checked.jsonc')).toThrow();
      await expect(tidyUsage(tpm)).resolves.toEqual([]);
    });

    test('同じ訳で当たったセッションがいくつ在っても、台帳は 1 件。model を読めない印（セッションの控え）は 1 度だけ知らせ、取り込みの鍵が在るセッションは次の回に回す', async () => {
      const { tpm, se } = await launched();
      const { dir, rollout } = codexHome();
      const hook = hookOf(se, dir);
      const rollout2 = join(dirname(rollout), `rollout-2026-11-20T10-30-00-${THREAD2}.jsonl`);
      writeFileSync(rollout, renamed('r1', '2026-11-20T10:06:00.000Z'));
      writeFileSync(rollout2, renamed('r2', '2026-11-20T10:36:00.000Z') + renamed('r3', '2026-11-20T10:37:00.000Z'));
      await sessionStart(hook, startInput('startup', THREAD, rollout), 'codex');
      await sessionStart(hook, startInput('startup', THREAD2, rollout2), 'codex');
      const lines = await tidy(tpm);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/セッション 2: \S+（1 行）・\S+（2 行）/);
      expect(told(tpm)).toHaveLength(1);
      // guard が、セッションの控えに model を読めない印を書いた（使用量の控えには書かない）。
      for (const sid of [THREAD, THREAD2]) hook.state.write(`sessions/${sid}.jsonc`, { ...hook.state.read<object>(`sessions/${sid}.jsonc`), modelUnreadable: true });
      hook.state.write(`usage/${THREAD2}.lock`, { at: NOW, pid: 1 });
      const first = await tidy(tpm);
      expect(first).toHaveLength(1);
      expect(first[0]).toContain('model と effort を、会話の記録（rollout）から読めなかった（セッション 1: ');
      // 鍵の在るセッションの控えは替えていない（読めなかった行の印も残っている）。
      expect(readUsageState(hook, THREAD2).codexTold).toEqual({ unread: { tokens: 2 } });
      hook.state.remove(`usage/${THREAD2}.lock`);
      expect(await tidy(tpm)).toHaveLength(1);
      expect(readUsageState(hook, THREAD2).codexTold).toEqual({ unread: { tokens: 2 }, model: true });
      expect(await tidy(tpm)).toEqual([]);
      expect(told(tpm)).toHaveLength(3);
    });
  });
});
