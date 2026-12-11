// castlist の監査の検索を読む命令（roster castlist find・show・lineage・events・settings）と、roster incident timeline のセッションの欄。
// 試験は偽の castlist（fake-castlist.ts。新しい API の決まりで答え、状態を持つ）に直に書いて下ごしらえし、roster の命令が送る要求と、出す字を見る。本物の castlist（8802）には触らない。
// 引数の写し方と --json の形は castlist-next-read.test.ts（決まった答えを返す偽の handler）が見る。ここは、状態のある castlist に通しで聞いた時の出し方を見る。
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { CALLBOARD_URL, castlistIssuer, PM_REF } from '../src/castlist.ts';
import { sessionStart } from '../src/commands/castlist.ts';
import { castlistEvents, castlistFind, castlistLineage, castlistSettings, castlistShow } from '../src/commands/castlist-read.ts';
import { incidentTimeline } from '../src/commands/timeline.ts';
import { startTpm } from '../src/command.ts';
import type { Context } from '../src/context.ts';
import { buildProgram, commandPaths } from '../src/program.ts';
import { COMMANDS } from '../src/protocol.ts';
import { startCastlist, type CastlistSeen, type FakeCastlist } from './fake-castlist.ts';
import { deadUrl } from './next-fake.ts';
import { world, type World } from './helpers.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// roster の命令を bin/roster の process で起こす試験があるので、重い時は CPU の順番待ちで 5 秒を越えうる。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const READS = ['castlist find', 'castlist show', 'castlist lineage', 'castlist events', 'castlist settings'];
const tpmBin = join(realpathSync(join(import.meta.dirname, '..')), 'bin', 'roster');

let fake: FakeCastlist;
let dead: string;

beforeAll(async () => {
  fake = await startCastlist();
  dead = await deadUrl();
});

afterAll(async () => {
  await fake.stop();
});

/** この後に偽の castlist が受けた要求を返す関数。 */
function mark(): () => CastlistSeen[] {
  const since = fake.requests().length;
  return () => fake.requests().slice(since);
}

/** 投げた誤りの字（投げなければ空）。 */
async function thrown(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  }
  catch (e) {
    return (e as Error).message;
  }
  return '';
}

/** 下ごしらえで登録したセッション。 */
interface Seeded {
  id: string
  name: string
  sid: string
}

let sids = 0;

/**
 * 偽の castlist にセッションを 1 つ登録し、entered に登場、exited があれば退場を送る（受けた時刻は、その時刻にする）。
 * labels は tpm.project を自分で書く。model と effort は登録の時に頼んだ物。
 */
async function seed(w: World, prefix: string, labels: Record<string, string>, entered: string | undefined, exited?: string, options: { workspace?: string, model?: string, effort?: string, kind?: 'ai' | 'human' } = {}): Promise<Seeded> {
  const issuer = castlistIssuer(w.tpm.state.dir);
  const sid = `seed-${String(sids += 1).padStart(4, '0')}`;
  fake.setNow(entered ?? '2026-11-20T11:00:00.000Z');
  const a = await fake.send('POST', '/api/sessions', {
    issuer,
    kind: options.kind ?? 'ai',
    namePrefix: prefix,
    labels,
    bindings: [{ type: 'claude.session', value: sid }, ...(options.workspace === undefined ? [] : [{ type: 'cmux.workspace.ref', value: options.workspace }])],
    sentAt: entered ?? '2026-11-20T11:00:00.000Z',
    settings: { model: options.model ?? 'claude-opus-5-5', effort: options.effort ?? 'high' },
  }) as { session: { id: string, name: string } };
  if (entered !== undefined) await fake.send('PUT', `/api/events/${sid}-in`, { issuer, by: `claude.session:${sid}`, type: 'entered', detail: {}, sentAt: entered });
  if (exited !== undefined) {
    fake.setNow(exited);
    await fake.send('PUT', `/api/events/${sid}-out`, { issuer, by: `claude.session:${sid}`, type: 'exited', detail: { reason: 'other' }, sentAt: exited });
  }
  fake.setNow('2026-11-20T12:00:00.000Z');
  return { id: a.session.id, name: a.session.name, sid };
}

/** a が b を起こした線（launched）か、継いだ線（continued）を送る。 */
async function link(w: World, type: 'launched' | 'continued', from: Seeded, to: Seeded): Promise<void> {
  await fake.send('PUT', `/api/links/${from.sid}-${to.sid}`, { issuer: castlistIssuer(w.tpm.state.dir), type, from: `claude.session:${from.sid}`, to: `claude.session:${to.sid}`, sentAt: '2026-11-20T11:00:00.000Z' });
}

/** castlist を設定した世界と、Auditor の周り（$ROSTER_ROLE=auditor）。 */
function auditorWorld(url = fake.url): { w: World, auditor: Context } {
  const w = world({ castlist: url });
  const base = w.role('audit', 'file:9');
  return { w, auditor: { ...base, env: { ...base.env, ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' } } };
}

// セッションの盤（相関図）は、castlist でなく、画面のサーバー（callboard）にある（castlist は 2.0.0 から画面を持たない）。
const page = (url: string): string => `${CALLBOARD_URL}${url}`;
/** セッションの盤（相関図の `?session=<id>`）の URL。 */
const sessionPage = (id: string): string => page(`/graph/network?session=${id}`);

describe('命令の一覧', () => {
  test('roster castlist find・show・lineage・events・settings が命令の木と COMMANDS に在る', () => {
    const paths = commandPaths(buildProgram());
    for (const c of READS) {
      expect(paths).toContain(c);
      expect(COMMANDS).toContain(c);
    }
  });
});

describe('roster castlist find', () => {
  test('ListSessions で聞き、行ごとに相関図の盤の URL を出す（状態・退き方・model と effort も 1 行に）', async () => {
    const { w, auditor } = auditorWorld();
    const p = w.project;
    const a = await seed(w, 't-f1nd-swe', { 'tpm.project': p, 'tpm.key': 't-f1nd', 'tpm.role': 'software-engineer' }, '2026-11-20T11:10:00.000Z', '2026-11-20T11:40:00.000Z');
    const b = await seed(w, 't-f1nd-swe', { 'tpm.project': p, 'tpm.key': 't-f1nd', 'tpm.role': 'software-engineer' }, '2026-11-20T11:41:00.000Z');
    await seed(w, 't-0ther-swe', { 'tpm.project': p, 'tpm.key': 't-0ther', 'tpm.role': 'software-engineer' }, '2026-11-20T11:10:00.000Z');
    const since = mark();
    const out = await castlistFind(auditor, { label: ['tpm.key:t-f1nd', 'tpm.role:software-engineer'] });
    const sent = since();
    expect(sent.map(r => [r.method, r.path])).toEqual([['GET', '/api/sessions']]);
    expect(sent[0]?.query).toEqual({ label: ['tpm.key:t-f1nd', 'tpm.role:software-engineer'] });
    const rows = out.filter(l => l.includes('/graph/network?session='));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(new RegExp(`^${a.name.replaceAll('.', '\\.')}\\b`));
    expect(rows[0]?.endsWith(sessionPage(a.id))).toBe(true);
    expect(rows[1]?.endsWith(sessionPage(b.id))).toBe(true);
    // 状態（稼働中・停止。castlist の画面と同じ字）・退き方・model と effort も 1 行に出る
    expect(rows[0]).toContain('停止');
    expect(rows[0]).toContain('exited');
    expect(rows[1]).toContain('稼働中');
    expect(rows[1]).toContain('claude-opus-5-5');
    expect(rows[1]).toContain('high');
  });

  test('続きがあれば next を出し、--after に渡すと次の頁を読む。当たらなければそう言う', async () => {
    const { w, auditor } = auditorWorld();
    const labels = { 'tpm.project': w.project, 'tpm.key': 't-pg01' };
    const a = await seed(w, 't-pg01-swe', labels, '2026-11-20T11:00:00.000Z');
    const b = await seed(w, 't-pg01-swe', labels, '2026-11-20T11:05:00.000Z');
    const first = await castlistFind(auditor, { label: ['tpm.key:t-pg01'], limit: '1' });
    expect(first.some(l => l.endsWith(sessionPage(a.id)))).toBe(true);
    const next = /--after (\S+)/.exec(first.join('\n'))?.[1] ?? '';
    expect(next).not.toBe('');
    const second = await castlistFind(auditor, { label: ['tpm.key:t-pg01'], limit: '1', after: next });
    expect(second.some(l => l.endsWith(sessionPage(b.id)))).toBe(true);
    expect(second.join('\n')).not.toContain('--after');
    const none = await castlistFind(auditor, { label: ['tpm.key:t-none'] });
    expect(none.some(l => l.includes('/graph/network?session='))).toBe(false);
    expect(none.join('\n')).toContain('当たるセッションは無い');
  });

  test('castlist が止まっていれば「castlist に聞けない」の 1 行で止まり、何も書かない', async () => {
    const { w, auditor } = auditorWorld(dead);
    const message = await thrown(() => castlistFind(auditor, { label: ['tpm.key:t-x'] }));
    expect(message).toBe(`castlist に聞けない（${dead} が応えない）`);
    expect(w.tpm.state.list('sessions')).toEqual([]);
    expect(w.calls.filter(c => c.cmd === 'container')).toEqual([]);
  });

  test('castlist を設定していなければ、そう言う 1 行で止まる（castlist に聞かない）', async () => {
    const w = world();
    let made = 0;
    const ctx: Context = { ...w.tpm, clients: { ...w.tpm.clients, castlist: (url) => {
      made += 1;
      return w.tpm.clients.castlist(url);
    } } };
    const message = await thrown(() => castlistFind(ctx, { label: ['tpm.key:t-x'] }));
    expect(message).toMatch(/^castlist を設定していない/);
    expect(message).not.toContain('\n');
    expect(made).toBe(0);
  });
});

describe('roster castlist show', () => {
  test('id で 1 つのセッション: ラベル・付随する id・今の状態・最新の model と effort・線の要約（人まで上る）・盤の URL', async () => {
    const { w, auditor } = auditorWorld();
    const pm = await seed(w, 'product-manager', { 'tpm.project': w.project }, undefined, undefined, { kind: 'human' });
    const tpm = await seed(w, 'project-tpm', { 'tpm.project': w.project, 'tpm.role': 'tpm' }, '2026-11-20T11:00:00.000Z');
    const se = await seed(w, 't-sh01-swe', { 'tpm.project': w.project, 'tpm.key': 't-sh01', 'tpm.role': 'software-engineer' }, '2026-11-20T11:10:00.000Z', '2026-11-20T11:20:00.000Z', { workspace: 'workspace:3', model: 'claude-sonnet-5', effort: 'max' });
    await link(w, 'launched', pm, tpm);
    await link(w, 'launched', tpm, se);
    const since = mark();
    const out = await castlistShow(auditor, se.id, {});
    const text = out.join('\n');
    expect(since().every(r => r.method === 'GET')).toBe(true);
    expect(out[0] ?? '').toContain(se.name);
    expect(text).toContain(sessionPage(se.id));
    expect(text).toContain('tpm.key=t-sh01');
    expect(text).toContain('tpm.role=software-engineer');
    expect(text).toContain(`claude.session:${se.sid}`);
    expect(text).toContain('cmux.workspace.ref:workspace:3');
    expect(text).toContain('停止');
    expect(text).toContain('exited');
    expect(text).toContain('claude-sonnet-5');
    expect(text).toContain('max');
    // 線の要約: 誰に起こされたか（人の Product Manager まで上る）
    expect(text).toContain(`${tpm.name} → ${se.name}（launched`);
    expect(text).toContain(`${pm.name} → ${tpm.name}（launched`);
  });

  test('名でも引ける（この project の roster が登録して控えたセッション）。castlist には名で引く道が無いので、無い名は id とみなし、無ければ find を勧める', async () => {
    const w = world({ castlist: fake.url });
    await startTpm(w.tpm);
    const sid = 'cccccccc-0000-4000-8000-000000000001';
    const tpm = { ...w.tpm, env: { ...w.tpm.env, ROSTER_LAUNCH: 'launch-show', ROSTER_LAUNCHED_BY: PM_REF, ROSTER_LAUNCH_MODEL: 'claude-opus-5-5', ROSTER_LAUNCH_EFFORT: 'medium', ROSTER_LAUNCH_FRESH: '1' } };
    await sessionStart(tpm, JSON.stringify({ hook_event_name: 'SessionStart', session_id: sid, source: 'startup', transcript_path: '/nonexistent/t.jsonl' }));
    const record = w.tpm.state.read<{ id: string, name: string }>(`sessions/${sid}.jsonc`);
    expect(record?.name).toBe('project-tpm.1');
    const since = mark();
    const out = await castlistShow(w.tpm, 'project-tpm.1', {});
    expect(since()[0]?.path).toBe(`/api/sessions/${record?.id ?? ''}`);
    const text = out.join('\n');
    expect(text).toContain(sessionPage(record?.id ?? ''));
    expect(text).toContain('product-manager.1 → project-tpm.1（launched');
    expect(text).toContain('claude-opus-5-5');
    const missing = await thrown(() => castlistShow(w.tpm, 'nobody.1', {}));
    expect(missing).toMatch(/^そのセッションは無い/);
    expect(missing).toContain('roster castlist find');
  });
});

describe('roster castlist lineage', () => {
  test('GetSessionLineage で聞き、点（名と URL）と線を出す。範囲の外の --depth は送らずに断る', async () => {
    const { w, auditor } = auditorWorld();
    const pm = await seed(w, 'product-manager', { 'tpm.project': w.project }, undefined, undefined, { kind: 'human' });
    const tpm = await seed(w, 'project-tpm', { 'tpm.project': w.project }, '2026-11-20T11:00:00.000Z');
    const se = await seed(w, 't-ln01-swe', { 'tpm.project': w.project }, '2026-11-20T11:10:00.000Z');
    await link(w, 'launched', pm, tpm);
    await link(w, 'launched', tpm, se);
    const since = mark();
    const out = await castlistLineage(auditor, se.id, { direction: 'up', depth: '5', type: 'launched' });
    expect(since().map(r => [r.method, r.path])).toEqual([['GET', `/api/sessions/${se.id}/lineage`]]);
    const text = out.join('\n');
    for (const a of [pm, tpm, se]) expect(text).toContain(sessionPage(a.id));
    expect(text).toContain(`${pm.name} → ${tpm.name}（launched`);
    expect(text).toContain(`${tpm.name} → ${se.name}（launched`);
    const refused = mark();
    expect(await thrown(() => castlistLineage(auditor, se.id, { depth: '99' }))).toBe('depth は 1 から 20 までの数');
    expect(refused()).toEqual([]);
  });
});

describe('roster castlist events', () => {
  test('ListEvents で聞き、行ごとに出来事とセッションの名と URL を出す。castlist が断った訳はそのまま出す', async () => {
    const { w, auditor } = auditorWorld();
    const a = await seed(w, 't-ev01-swe', { 'tpm.project': w.project }, '2026-11-20T11:00:00.000Z', '2026-11-20T11:30:00.000Z');
    const since = mark();
    const out = await castlistEvents(auditor, { type: ['exited', 'cleared'], session: a.id, from: '2026-11-20T11:00:00Z', to: '2026-11-20T12:00:00Z', limit: '10' });
    expect(since().map(r => [r.method, r.path])).toEqual([['GET', '/api/events']]);
    const rows = out.filter(l => l.includes('/graph/network?session='));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('2026-11-20T11:30:00.000Z');
    expect(rows[0]).toContain(a.name);
    expect(rows[0]).toContain('exited');
    expect(rows[0]?.endsWith(sessionPage(a.id))).toBe(true);
    expect(await thrown(() => castlistEvents(auditor, { type: ['left'] }))).toMatch(/^type は entered・/);
  });
});

describe('roster castlist settings', () => {
  test('--mismatch などは ListSettings に、--session は ListSessionSettings（--at なら GetSessionSettingAt）にし、その時に効いていた行を出す', async () => {
    const { w, auditor } = auditorWorld();
    const a = await seed(w, 't-st01-swe', { 'tpm.project': w.project }, '2026-11-20T11:00:00.000Z', undefined, { model: 'claude-opus-5-5', effort: 'high' });
    fake.setNow('2026-11-20T11:20:00.000Z');
    await fake.send('PUT', `/api/settings/${a.sid}-seen`, { issuer: castlistIssuer(w.tpm.state.dir), by: `claude.session:${a.sid}`, model: 'claude-sonnet-5', effort: 'high', source: 'observed', sentAt: '2026-11-20T11:20:00.000Z' });
    fake.setNow('2026-11-20T12:00:00.000Z');
    const since = mark();
    const out = await castlistSettings(auditor, { mismatch: true, source: 'observed' });
    expect(since().map(r => [r.method, r.path])).toEqual([['GET', '/api/settings']]);
    const row = out.find(l => l.includes(a.name)) ?? '';
    expect(row).toContain('claude-sonnet-5');
    expect(row).toContain('observed');
    expect(row.endsWith(sessionPage(a.id))).toBe(true);

    const at = mark();
    const then = await castlistSettings(auditor, { session: a.id, at: '2026-11-20T11:10:00Z' });
    expect(at().map(r => [r.method, r.path])).toEqual([['GET', `/api/sessions/${a.id}`], ['GET', `/api/sessions/${a.id}/settings/at`]]);
    expect(then.join('\n')).toContain('claude-opus-5-5');
    expect(then.join('\n')).not.toContain('claude-sonnet-5');
    expect((await castlistSettings(auditor, { session: a.id, at: '2026-11-20T10:00:00Z' })).join('\n')).toContain('まだ無い');
  });
});

/** roster を別の process で動かす（偽の castlist は同じ process で待つので、spawnSync で待つと答えられない）。 */
function runAsync(args: string[], options: { cwd: string, env: NodeJS.ProcessEnv }): Promise<{ status: number | null, stdout: string, stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(tpmBin, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (c: string) => {
      stdout += c;
    });
    child.stderr.setEncoding('utf8').on('data', (c: string) => {
      stderr += c;
    });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
  });
}

describe('読むだけ', () => {
  test('どの命令も GET だけを送り、状態の folder に書かない', async () => {
    const { w, auditor } = auditorWorld();
    const a = await seed(w, 't-ro01-swe', { 'tpm.project': w.project, 'tpm.key': 't-ro01' }, '2026-11-20T11:00:00.000Z');
    const since = mark();
    await castlistFind(auditor, { label: ['tpm.key:t-ro01'] });
    await castlistShow(auditor, a.id, {});
    await castlistLineage(auditor, a.id, {});
    await castlistEvents(auditor, { session: a.id });
    await castlistSettings(auditor, { skewed: true });
    await castlistSettings(auditor, { session: a.id });
    const sent = since();
    expect(sent.length).toBeGreaterThanOrEqual(6);
    expect(sent.filter(r => r.method !== 'GET')).toEqual([]);
    expect(w.tpm.state.list('sessions')).toEqual([]);
  });

  test('roster の命令として打つ: 止まっていれば exit 1 で 1 行、断られれば castlist の訳、--json は答え', async () => {
    const w = world({ castlist: fake.url });
    const seeded = await seed(w, 't-cl01-swe', { 'tpm.project': w.project, 'tpm.key': 't-cl01' }, '2026-11-20T11:00:00.000Z');
    const env = (url: string): NodeJS.ProcessEnv => ({
      ...Object.fromEntries(Object.entries(withoutRosterEnv(process.env)).filter(([k]) => !k.startsWith('CMUX_'))),
      ROSTER_PROJECT: w.project,
      ROSTER_ROLE: 'auditor',
      ROSTER_KEY: 'audit',
      ROSTER_CASTLIST_URL: url,
      XDG_STATE_HOME: join(w.project, '..', 'state'),
    });
    const run = (args: string[], url = fake.url) => runAsync(['castlist', ...args], { cwd: w.project, env: env(url) });
    const down = await run(['find', '--label', 'tpm.key:t-cl01'], dead);
    expect(down.status).toBe(1);
    expect(down.stderr).toBe(`roster: castlist に聞けない（${dead} が応えない）\n`);
    const refused = await run(['find']);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toBe('roster: 絞る条件を 1 つ以上付ける（label・binding・activeFrom・activeTo・active=true・model・effort・launchedBy・skewed のどれか）\n');
    const json = await run(['find', '--label', 'tpm.key:t-cl01', '--label', `tpm.project:${w.project}`, '--json']);
    expect(json.status).toBe(0);
    expect((JSON.parse(json.stdout) as { sessions: unknown[] }).sessions).toHaveLength(1);
    const events = await run(['events', '--type', 'entered', '--type', 'exited', '--limit', '1']);
    expect(events.status).toBe(0);
    expect(events.stdout).toContain('/graph/network?session=');
    // --session の前の名 --actor は、help に出さない別名で、打てば --session と同じに効く。
    for (const command of ['events', 'settings']) {
      const bySession = await run([command, '--session', seeded.id, '--json']);
      const byActor = await run([command, '--actor', seeded.id, '--json']);
      expect(bySession.status).toBe(0);
      expect(byActor).toEqual(bySession);
      const help = await run([command, '--help']);
      expect(help.stdout).toContain('--session');
      expect(help.stdout).not.toContain('--actor');
    }
  });
});

describe('roster incident timeline のセッションの欄', () => {
  /** t-tl01 の記録: メンバーの問い（12:00:10）・wait（12:00:20）・TPM メンバーの知らせ（12:01:00）・/clear の後のメンバーの wait（12:02:30）・登場の前の guard（11:58:00）。 */
  function records(w: World): void {
    const s = w.tpm.state;
    s.append('log.jsonl', { at: '2026-11-20T12:00:10.000Z', key: 't-tl01', heading: 'ask-tpm', from: 't-tl01 計画と実装', to: 'file:tpm', text: '【ask-tpm】打ってよいか', id: 'm1', delivered: true });
    s.append('waits.jsonl', { at: '2026-11-20T12:00:20.000Z', by: 't-tl01', role: 'software-engineer', address: 'file:1', text: '回答待ち(TPM): 答え' });
    s.append('log.jsonl', { at: '2026-11-20T12:01:00.000Z', key: 't-tl01', heading: 'notify', from: 'Technical Program Manager', to: 'file:1', text: '【notify】待つこと', id: 'm2', delivered: true });
    s.append('waits.jsonl', { at: '2026-11-20T12:02:30.000Z', by: 't-tl01', role: 'software-engineer', address: 'file:1', text: '作業中: 続き' });
    s.append('guard.jsonl', { at: '2026-11-20T11:58:00.000Z', by: 't-tl01', role: 'software-engineer', command: 'cmux agent message', reason: '直に打たない' });
  }

  /** 時系列のページの、時刻 hms の行。 */
  function row(w: World, hms: string): string {
    const html = [...w.store.pages.values()].filter(p => p.record.kind === 'timeline').at(-1)?.body.toString() ?? '';
    return html.split('<tr').find(r => r.includes(`<br>${hms}</td>`)) ?? '';
  }

  test('行ごとに、その時刻にそのメンバーを務めていた castlist のセッションを、相関図の盤への link で出す', async () => {
    const w = world({ castlist: fake.url });
    const labels = { 'tpm.project': w.project, 'tpm.key': 't-tl01', 'tpm.role': 'software-engineer' };
    const before = await seed(w, 't-tl01-swe', labels, '2026-11-20T11:59:00.000Z', '2026-11-20T12:01:30.000Z');
    const after = await seed(w, 't-tl01-swe', labels, '2026-11-20T12:01:40.000Z');
    const tpm = await seed(w, 'project-tpm', { 'tpm.project': w.project, 'tpm.role': 'tpm' }, '2026-11-20T11:00:00.000Z');
    records(w);
    const since = mark();
    expect((await incidentTimeline(w.tpm, 't-tl01'))[0]).toMatch(/^時系列を置いた（5 行）/);
    expect(since().filter(r => r.method !== 'GET')).toEqual([]);
    const html = [...w.store.pages.values()].find(p => p.record.kind === 'timeline')?.body.toString() ?? '';
    expect(html).toContain('<th>セッション</th>');
    expect(html).toContain(`castlist（${fake.url}）`);
    const linked = (a: Seeded) => `<a href="${sessionPage(a.id)}">${a.name}</a>`;
    expect(row(w, '12:00:10')).toContain(linked(before));
    expect(row(w, '12:00:20')).toContain(linked(before));
    expect(row(w, '12:01:00')).toContain(linked(tpm));
    expect(row(w, '12:02:30')).toContain(linked(after));
    expect(row(w, '12:02:30')).not.toContain(linked(before));
    // 登場の前の行は、居た者が無い
    expect(row(w, '11:58:00')).toContain('castlist に無い');
    expect(row(w, '11:58:00')).not.toContain('<a href');
  });

  test('castlist が止まっていれば、欄に「castlist に聞けない」と書き、ページは置く', async () => {
    const w = world({ castlist: dead });
    records(w);
    expect((await incidentTimeline(w.tpm, 't-tl01'))[0]).toMatch(/^時系列を置いた（5 行）/);
    expect(row(w, '12:00:10')).toContain('castlist に聞けない');
    expect(row(w, '12:01:00')).toContain('castlist に聞けない');
  });

  test('castlist を設定していなければ、欄は無い（今までどおり）', async () => {
    const w = world();
    records(w);
    await incidentTimeline(w.tpm, 't-tl01');
    const html = [...w.store.pages.values()].find(p => p.record.kind === 'timeline')?.body.toString() ?? '';
    expect(html).not.toContain('セッション');
    expect(html).not.toContain('castlist');
    expect(w.calls.filter(c => c.cmd === 'curl' && !c.args.some(a => a.includes('/api/')))).toEqual([]);
  });
});
