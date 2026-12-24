// Codex の枠切れで止まったレビューのメンバーを、外から見つけて起こし直す所（commands/codex-stopped.ts。t-a7ub）の試験。
// Codex CLI は、誤りで終わった turn で Stop の hook を呼ばない。止まった会話の記録（rollout）は、2026-12-24 の t-5f7p の終わりの並びを、ここで作った数字だけで写す
// （割合 100% の行 → 枠の値が空の行（limit_id premium）→ usage_limit_exceeded の turn の終わり）。本物の Codex の置き場には触らない。
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { markCodexHook } from '../src/codex.ts';
import { limitRefused } from '../src/codex-usage.ts';
import { reviveStoppedStaff, stoppedStaff } from '../src/commands/codex-stopped.ts';
import { notify } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview } from '../src/commands/staff.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { ledger, readIncidents } from '../src/incidents.ts';
import { readReviews } from '../src/reviews.ts';
import { readRole, requireRole, writeRole } from '../src/roster.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** 止まった時刻の少し後（2026-12-23T20:27:00Z）。 */
const NOW = new Date('2026-12-23T20:27:00Z');
/** 5 時間の枠と 1 週の枠の戻る時刻（秒の epoch。どちらも NOW より先）。 */
const FIVE_RESET = 1798068353;
const WEEK_RESET = 1798379028;
const SID = '01a2a477-0000-7000-8000-000000000001';
const LAUNCH = 'launch-staff-1';

const event = (at: string, payload: Record<string, unknown>): string => JSON.stringify({ timestamp: at, type: 'event_msg', payload });
/** 枠の行（limit_id codex）。 */
const codexLimit = (at: string, five: number, week: number): string => event(at, { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: five, window_minutes: 300, resets_at: FIVE_RESET }, secondary: { used_percent: week, window_minutes: 10080, resets_at: WEEK_RESET } } });
/** 枠の値が空の行（limit_id premium。primary と secondary が null）。 */
const premium = (at: string): string => event(at, { type: 'token_count', rate_limits: { limit_id: 'premium', primary: null, secondary: null, credits: { has_credits: false } } });
const started = (at: string): string => event(at, { type: 'task_started', turn_id: 'turn-9' });
const refused = (at: string): string => event(at, { type: 'task_complete', turn_id: 'turn-9', error: { message: 'x', codex_error_info: 'usage_limit_exceeded' } });
const done = (at: string): string => event(at, { type: 'task_complete', turn_id: 'turn-8' });

/** 2026-12-24 の終わりの並び（UTC）。 */
const STOPPED = [
  codexLimit('2026-12-23T20:06:40Z', 80, 76),
  started('2026-12-23T20:13:54Z'),
  done('2026-12-23T20:20:00Z'),
  started('2026-12-23T20:26:14Z'),
  codexLimit('2026-12-23T20:26:44Z', 99, 79),
  codexLimit('2026-12-23T20:26:54.777Z', 100, 79),
  premium('2026-12-23T20:26:54.933Z'),
  refused('2026-12-23T20:26:54.938Z'),
];

interface Stage extends World { se: Context, tpm: Context, home: string, rollout: string, plan: string, put: () => Promise<string> }

/**
 * TPM メンバー・AI-8 の Software Engineer メンバー（file:1）と、Codex CLI で動くレビューのメンバー（file:2。頼み 1 つを渡して名乗った）の世界。
 * レビューのメンバーの起こしの控えと会話の控えを書き、その会話の記録（rollout）に lines を書く。今の時刻は NOW。
 */
async function stage(lines: string[]): Promise<Stage> {
  const w = world({ 'staff-engineer': { cli: 'codex' } });
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-codex-stopped-')));
  temps.push(home);
  writeFileSync(join(home, 'auth.json'), '{}');
  const env = (ctx: Context): Context => ({ ...ctx, now: () => NOW, root: staffRoot(), env: { ...ctx.env, CODEX_HOME: home } });
  const tpm = env(w.tpm);
  await hello(tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(tpm, 'AI-8', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const base = w.role('AI-8', 'file:1');
  const se = env({ ...base, env: { ...base.env, ROSTER_ROLE: 'software-engineer' } });
  await hello(se);
  const html = join(home, 'p.html');
  writeFileSync(html, '<title>試し</title>');
  const put = async (): Promise<string> => (await pagePut(se, html, { kind: 'plan' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  const plan = await put();
  // 枠の記録がまだ無い置き場で頼む: Codex のまま起きる。
  await askReview(se, { url: plan, wait: 0 });
  const staff = w.role('AI-8.staff', 'file:2', { ROSTER_ROLE: 'staff-engineer', CODEX_THREAD_ID: SID });
  // Codex CLI のメンバーは、guard の hook が動いた印が無いと名乗れない。
  markCodexHook(staff.state, SID, '2026-12-23T19:54:00.000Z');
  await hello(staff);
  expect(requireRole(tpm, 'AI-8.staff')).toMatchObject({ cli: 'codex', address: 'file:2' });
  // castlist の無い世界なので、起こしの控えと会話の控えは手で書く（castlist の session-start の hook が書く形）。
  const folder = join(home, 'sessions', '2026', '12', '24');
  mkdirSync(folder, { recursive: true });
  const rollout = join(folder, `rollout-2026-12-24T04-53-55-${SID}.jsonl`);
  writeFileSync(rollout, lines.map(l => `${l}\n`).join(''));
  writeRole(tpm, { ...requireRole(tpm, 'AI-8.staff'), launch: LAUNCH });
  tpm.state.write(`launches/${LAUNCH}.jsonc`, { sessions: [SID] });
  tpm.state.write(`sessions/${SID}.jsonc`, { session: SID, cli: 'codex', id: 'c-1', name: 'AI-8-staff.1', launch: LAUNCH, present: true, seq: {}, transcript: rollout });
  return { ...w, tpm, se, home, rollout, plan, put };
}

describe('止まった turn の見分け（limitRefused）', () => {
  test('2026-12-24 の並び（100% の行 → 枠の値が空の行 → usage_limit_exceeded の終わり）は、断られて止まった', () => {
    expect(limitRefused(STOPPED)).toBe(true);
  });

  test('断られた後に次の turn が始まっていれば、止まっていない（起こし直さない）。ふつうの終わりも止まっていない', () => {
    expect(limitRefused([...STOPPED, started('2026-12-24T02:00:00Z')])).toBe(false);
    expect(limitRefused([...STOPPED.slice(0, 3)])).toBe(false);
  });
});

describe('止まったレビューのメンバー（stoppedStaff）', () => {
  test('名簿の行の起こしの、いちばん新しい会話の記録を読む。割合のいちばん高い枠を添える', async () => {
    const s = await stage(STOPPED);
    expect(stoppedStaff(s.tpm, requireRole(s.tpm, 'AI-8.staff'))).toEqual({ sid: SID, limit: { minutes: 300, usedPercent: 100, resetsAt: FIVE_RESET } });
  });

  test('Claude Code のメンバー・起こしの控えが無い・止まっていない記録では、見つけない', async () => {
    const s = await stage(STOPPED);
    const member = requireRole(s.tpm, 'AI-8.staff');
    expect(stoppedStaff(s.tpm, { ...member, cli: 'claude' })).toBeUndefined();
    expect(stoppedStaff(s.tpm, { ...member, launch: 'launch-other' })).toBeUndefined();
    writeFileSync(s.rollout, [...STOPPED, started('2026-12-24T02:00:00Z')].map(l => `${l}\n`).join(''));
    expect(stoppedStaff(s.tpm, member)).toBeUndefined();
  });
});

describe('TPM メンバーの側の片付け（reviveStoppedStaff）', () => {
  test('渡した頼みが返っていないのに枠切れで止まったメンバーを、閉じて Claude Code で起こし直し、頼みを渡し直す。台帳に 1 件書く。同じ会話では 2 度しない', async () => {
    const s = await stage(STOPPED);
    const [review] = readReviews(s.tpm);
    const lines = await reviveStoppedStaff(s.tpm, { wait: 0 });
    const [incident] = readIncidents(s.tpm);
    expect(incident).toMatchObject({ key: 'AI-8.staff', source: 'watch', type: 'efficiency', tags: ['Codexの枠'] });
    expect(incident?.text).toContain('AI-8.staff の staff-engineer の Codex CLI が、usage_limit_exceeded で turn を断られて止まっていた（記録の最後の5 時間の枠: 100%');
    expect(incident?.text).toContain(`返っていないレビューの頼み: 1 件（#${review?.n}）。閉じて Claude Code で起こし直し、頼みを渡し直した`);
    expect(lines[0]).toBe(`台帳に書きました（#${incident?.n}）: ${incident?.text}`);
    expect(lines).toContain('閉じた: レビュー AI-8: 計画 plan-1（file:2）');
    expect(lines.some(l => /^Codex の 5 時間の枠 100%（\d\d:\d\d に戻る）のため Claude Code で起こした$/.test(l))).toBe(true);
    // 起こし直したメンバーは Claude Code（枠が 80% 以上）で、新しい居場所。頼みは新しい依頼書で渡し直してある。
    const after = requireRole(s.tpm, 'AI-8.staff');
    expect(after.address).toBe('file:3');
    expect(after.cli).toBeUndefined();
    expect(after.brief).not.toBe(review?.brief);
    // 2 度目は何もしない（起こし直したメンバーは Claude Code。前の会話の印も在る）。
    expect(await reviveStoppedStaff(s.tpm, { wait: 0 })).toEqual([]);
    expect(readIncidents(s.tpm)).toHaveLength(1);
  });

  test('止まっていない・渡した頼みが無い（みな返った）・メンバーの session からは、何もしない', async () => {
    const running = await stage([...STOPPED, started('2026-12-24T02:00:00Z')]);
    expect(await reviveStoppedStaff(running.tpm, { wait: 0 })).toEqual([]);
    expect(requireRole(running.tpm, 'AI-8.staff').address).toBe('file:2');
    const answered = await stage(STOPPED);
    for (const r of readReviews(answered.tpm)) answered.tpm.state.write(`reviews/${r.n}.jsonc`, { ...r, verdict: 'ok' });
    expect(await reviveStoppedStaff(answered.tpm, { wait: 0 })).toEqual([]);
    const member = await stage(STOPPED);
    expect(await reviveStoppedStaff(member.se, { wait: 0 })).toEqual([]);
    expect(readIncidents(member.tpm)).toEqual([]);
    expect(requireRole(member.tpm, 'AI-8.staff').address).toBe('file:2');
  });

  test('TPM メンバーがメンバーへ送る命令の後にも見る（送った後に起こし直し、その行を出す）', async () => {
    const s = await stage(STOPPED);
    const printed: string[] = [];
    await notify({ ...s.tpm, print: (lines: string[]) => printed.push(...lines) }, 'AI-8', { text: '進め方の知らせ' });
    expect(printed.some(l => l.includes('usage_limit_exceeded で turn を断られて止まっていた'))).toBe(true);
    // 送る命令の中では 90 秒まで名乗りを待つ（試験の世界では名乗らない）。居場所は作ってあり、起こし直しの手を台帳の件に書く。
    expect(requireRole(s.tpm, 'AI-8.staff').address).toBe('file:3');
    expect(readIncidents(s.tpm)[0]?.text).toMatch(/起こし直せなかった（レビュー AI-8: 計画 plan-1（file:3）が 90 秒たっても名乗りません。.*roster close AI-8\.staff → roster assign AI-8 --role staff-engineer で起こし直す$/);
  });

  test('送る命令の受け手が、止まったメンバーそのものなら飛ばす（送った物を消さず、名簿の行を書き戻させない）。次の TPM メンバーの命令で起こし直す', async () => {
    const s = await stage(STOPPED);
    const printed: string[] = [];
    await notify({ ...s.tpm, print: (lines: string[]) => printed.push(...lines) }, 'AI-8.staff', { text: '頼みを見てください' });
    expect(printed.some(l => l.includes('止まっていた'))).toBe(false);
    expect(requireRole(s.tpm, 'AI-8.staff')).toMatchObject({ address: 'file:2', cli: 'codex' });
    expect(readIncidents(s.tpm)).toEqual([]);
    await reviveStoppedStaff(s.tpm, { wait: 0 });
    expect(requireRole(s.tpm, 'AI-8.staff').address).toBe('file:3');
  });

  test('台帳に書けない間も、起こし直す（書くのだけを飛ばす）', async () => {
    const s = await stage(STOPPED);
    ledger(s.tpm).write('migrated.jsonc', { status: 'undoing', at: NOW.toISOString(), by: { by: 'tpm', role: 'tpm' }, keep: 'p' });
    const lines = await reviveStoppedStaff(s.tpm, { wait: 0 });
    expect(lines.some(l => l.startsWith('台帳に書きました'))).toBe(false);
    expect(requireRole(s.tpm, 'AI-8.staff').address).toBe('file:3');
  });
});

describe('roster ask review（居るメンバーへ渡す前）', () => {
  test('居る Codex のメンバーが枠切れで止まっていれば、閉じて起こし直し、返っていない頼みと新しい頼みを渡す。TPM メンバーに【incident】を送る', async () => {
    const s = await stage(STOPPED);
    const out = await askReview(s.se, { url: await s.put(), wait: 0 });
    expect(out[0]).toBe('AI-8.staff は Codex の枠切れ（usage_limit_exceeded）で止まっていたので、閉じて起こし直す');
    expect(out).toContain('閉じた: レビュー AI-8: 計画 plan-1（file:2）');
    expect(out.some(l => l.startsWith('起こし直した: ') || l.startsWith('起こした: '))).toBe(true);
    const after = requireRole(s.tpm, 'AI-8.staff');
    expect(after).toMatchObject({ address: 'file:3' });
    expect(after.cli).toBeUndefined();
    const [incident] = readIncidents(s.tpm);
    expect(incident?.text).toContain('roster ask review が閉じて起こし直した');
    expect(s.posted('file:tpm').map(m => m.text).join('\n')).toContain('usage_limit_exceeded で turn を断られて止まっていた');
    // 頼みは 2 つとも、新しい依頼書で渡し直してある。
    expect(new Set(readReviews(s.tpm).map(r => r.brief))).toEqual(new Set([after.brief]));
  });

  test('止まっていなくても、Codex の枠が 80% 以上で渡した頼みが残っていなければ、閉じて Claude Code で起こし直す（台帳 #1978）。渡した頼みが残っていれば、閉じずに積む', async () => {
    const busy = await stage([codexLimit('2026-12-23T20:06:40Z', 85, 76), done('2026-12-23T20:10:00Z')]);
    // 渡した頼みがまだ返っていない: 閉じない（見ている途中の頼みを捨てない）。
    const queued = await askReview(busy.se, { url: await busy.put(), wait: 0 });
    expect(queued.some(l => l.includes('閉じた'))).toBe(false);
    expect(requireRole(busy.tpm, 'AI-8.staff')).toMatchObject({ address: 'file:2', cli: 'codex' });
    // みな返った後の次の頼みは、Claude Code で起こし直したメンバーへ。
    const idle = await stage([codexLimit('2026-12-23T20:06:40Z', 85, 76), done('2026-12-23T20:10:00Z')]);
    for (const r of readReviews(idle.tpm)) idle.tpm.state.write(`reviews/${r.n}.jsonc`, { ...r, verdict: 'ok' });
    const out = await askReview(idle.se, { url: await idle.put(), wait: 0 });
    expect(out[0]).toMatch(/^Codex の 5 時間の枠 85%（\d\d:\d\d に戻る）のため、Codex で動く AI-8\.staff を閉じて起こし直す$/);
    expect(requireRole(idle.tpm, 'AI-8.staff').cli).toBeUndefined();
    expect(readIncidents(idle.tpm)).toEqual([]);
    // 枠が 80% より下なら、今のまま居るメンバーへ渡す。
    const fine = await stage([codexLimit('2026-12-23T20:06:40Z', 40, 30), done('2026-12-23T20:10:00Z')]);
    for (const r of readReviews(fine.tpm)) fine.tpm.state.write(`reviews/${r.n}.jsonc`, { ...r, verdict: 'ok' });
    await askReview(fine.se, { url: await fine.put(), wait: 0 });
    expect(readRole(fine.tpm, 'AI-8.staff')).toMatchObject({ address: 'file:2', cli: 'codex' });
  });
});
