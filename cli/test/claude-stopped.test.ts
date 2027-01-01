// Claude Code の枠・credits が切れて止まったメンバーと、model が自分で替わったメンバーの見回り（commands/claude-stopped.ts。AI-131）の試験。
// 会話の記録は、Claude Code の止まりの行・替わりの行の欄の形だけを、ここで作った字と時刻で写す（本物のメンバーの記録は写さない）。
import { mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { claudeStopped, CLAUDE_LIMIT_TAG, findingsOf, handOf, reasonOf, sameModel } from '../src/commands/claude-stopped.ts';
import { notify } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { takeLock } from '../src/commands/usage.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { dropFileLock } from '../src/file-lock.ts';
import { readIncidents } from '../src/incidents.ts';
import { readRole, requireRole, writeRole, type RoleRecord } from '../src/roster.ts';
import { BRIEF, world } from './helpers.ts';

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.parse('2026-12-31T03:00:00.000Z');
const MIN = 60_000;
const at = (ctx: Context, ms: number): Context => ({ ...ctx, now: () => new Date(ms) });

const line = (o: Record<string, unknown>): string => JSON.stringify({ isSidechain: false, ...o });
const reply = (ts: string, uuid: string, model = 'claude-fable-5-2'): string => line({ type: 'assistant', uuid, timestamp: ts, message: { model, role: 'assistant', content: [{ type: 'text', text: '続けます' }] } });
const limitError = (ts: string, uuid: string, fields: Record<string, unknown>, text: string): string =>
  line({ type: 'assistant', uuid, timestamp: ts, message: { model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text }] }, error: 'rate_limit', isApiErrorMessage: true, ...fields });
const credits = (ts: string, uuid: string): string => limitError(ts, uuid, { apiError: 'model_requires_usage_credits', apiErrorParams: { rate_limit_info: { status: 'rejected' }, limit_kind: 'out_of_credits' } }, 'You\'re out of usage credits. /model to switch models.');
const weekly = (ts: string, uuid: string, resetsAt?: number): string =>
  limitError(ts, uuid, { apiError: 'usage_limit_reached', apiErrorParams: { rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day', ...(resetsAt === undefined ? {} : { resetsAt }) }, limit_kind: 'weekly' } }, 'You\'ve hit your weekly limit');
const strangeLimit = (ts: string, uuid: string): string => limitError(ts, uuid, { apiError: 'some_new_limit' }, '試しの枠');
const connection = (ts: string, uuid: string): string => line({ type: 'assistant', uuid, timestamp: ts, message: { model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: 'Connection error' }] }, error: 'server_error', apiError: 'connection_failed', isApiErrorMessage: true });
const input = (ts: string, uuid: string): string => line({ type: 'user', uuid, timestamp: ts, message: { role: 'user', content: '【notify】続きをどうぞ' } });
const toolResult = (ts: string, uuid: string): string => line({ type: 'user', uuid, timestamp: ts, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] } });
const fallback = (ts: string, uuid: string, to = 'claude-opus-5-6'): string =>
  line({ type: 'system', subtype: 'model_consent_fallback', uuid, timestamp: ts, content: 'Switched to Opus 5.6 for this session · Fable 5.2 requires usage credits · /model to change', originalModel: 'claude-fable-5-2', fallbackModel: to });

/** 止まった時刻（NOW の 30 分前）。 */
const T_STOP = '2026-12-31T02:30:00.000Z';
const BEFORE = [reply('2026-12-31T02:00:00.000Z', 'u-0'), input('2026-12-31T02:29:00.000Z', 'u-1')];
const STOPPED = [...BEFORE, credits(T_STOP, 'u-stop')];

describe('記録の終わりの読み（findingsOf）', () => {
  test('credits 切れの行で終わる記録は、止まった', () => {
    expect(findingsOf(STOPPED, 'claude-fable-5-2')).toEqual([{ kind: 'stopped', uuid: 'u-stop', at: T_STOP, reason: { kind: 'credits' }, text: 'You\'re out of usage credits. /model to switch models.' }]);
  });

  test('止まっていない: 本物の応答で終わる・止まりの後に入力・止まりの後に本物の応答', () => {
    expect(findingsOf(BEFORE, 'claude-fable-5-2')).toEqual([]);
    expect(findingsOf([...STOPPED, input('2026-12-31T02:40:00.000Z', 'u-2')], 'claude-fable-5-2')).toEqual([]);
    expect(findingsOf([...STOPPED, reply('2026-12-31T02:40:00.000Z', 'u-2')], 'claude-fable-5-2')).toEqual([]);
  });

  test('止まり → 替わりは、止まりを挙げず替わりだけ。止まり → 替わり → 新しい止まりは、両方を挙げる', () => {
    const switched = [...STOPPED, fallback('2026-12-31T02:45:00.000Z', 'u-fb')];
    expect(findingsOf(switched, 'claude-fable-5-2').map(f => [f.kind, f.uuid])).toEqual([['fallback', 'u-fb']]);
    const again = [...switched, reply('2026-12-31T02:46:00.000Z', 'u-r', 'claude-opus-5-6'), credits('2026-12-31T02:50:00.000Z', 'u-stop2')];
    expect(findingsOf(again, 'claude-fable-5-2').map(f => [f.kind, f.uuid])).toEqual([['stopped', 'u-stop2'], ['fallback', 'u-fb']]);
  });

  test('道具の結果・サブエージェントの行・枠でない <synthetic> は、止まりを覆さない。枠でない <synthetic> だけでは止まりにしない', () => {
    const side = line({ type: 'assistant', uuid: 'u-side', timestamp: '2026-12-31T02:31:00.000Z', isSidechain: true, message: { model: 'claude-haiku-5-5', content: [] } });
    expect(findingsOf([...STOPPED, toolResult('2026-12-31T02:31:00.000Z', 'u-t'), side, connection('2026-12-31T02:32:00.000Z', 'u-c')], 'claude-fable-5-2').map(f => f.uuid)).toEqual(['u-stop']);
    expect(findingsOf([...BEFORE, connection('2026-12-31T02:32:00.000Z', 'u-c')], 'claude-fable-5-2')).toEqual([]);
  });

  test('指定と同じ model への替わりは挙げない（後ろの印と別名は同じと見る）', () => {
    expect(findingsOf([...BEFORE, fallback('2026-12-31T02:45:00.000Z', 'u-fb')], 'claude-opus-5-6[1m]')).toEqual([]);
    expect(sameModel('opus', 'claude-opus-5-6')).toBe(true);
    expect(sameModel('claude-fable-5-2', 'claude-opus-5-6')).toBe(false);
  });

  test('止まりの訳: 週の枠は戻る時刻を持つ。時刻の無い枠・知らない apiError は断定しない', () => {
    const parse = (l: string): Record<string, unknown> => JSON.parse(l) as Record<string, unknown>;
    expect(reasonOf(parse(weekly(T_STOP, 'w', 1798606800)))).toEqual({ kind: 'limit', what: 'weekly', resetsAt: 1798606800 });
    expect(reasonOf(parse(weekly(T_STOP, 'w')))).toEqual({ kind: 'limit', what: 'weekly' });
    expect(reasonOf(parse(strangeLimit(T_STOP, 's')))).toEqual({ kind: 'other', apiError: 'some_new_limit' });
  });
});

interface Stage {
  tpm: Context
  file: string
  /** 記録を書き直す。 */
  write: (lines: string[]) => void
}

/** 会話の記録の file を作る（mtime を ago ミリ秒前にできる）。 */
function transcript(lines: string[], agoMs = 0): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-claude-stopped-')));
  temps.push(dir);
  const file = join(dir, 's.jsonl');
  writeFileSync(file, lines.map(l => `${l}\n`).join(''));
  const t = (NOW - agoMs) / 1000;
  utimesSync(file, t, t);
  return file;
}

/** 起こしの控えと session の控えを書く（castlist の hook が書く形）。 */
function sessionOf(ctx: Context, key: string, launch: string, sessions: { sid: string, file: string }[]): void {
  writeRole(ctx, { ...requireRole(ctx, key), launch });
  ctx.state.write(`launches/${launch}.jsonc`, { sessions: sessions.map(s => s.sid) });
  for (const s of sessions) ctx.state.write(`sessions/${s.sid}.jsonc`, { session: s.sid, id: s.sid, name: `${key}.1`, launch, present: true, seq: {}, transcript: s.file });
}

/** TPM メンバーと、AI-8 の Software Engineer メンバー（file:1・Fable 5.2 を指定）の世界。メンバーの記録は lines。 */
async function stage(lines: string[]): Promise<Stage> {
  const w = world();
  const tpm = at(w.tpm, NOW);
  await hello(tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(tpm, 'AI-8', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, model: 'claude-fable-5-2' });
  const file = transcript(lines);
  sessionOf(tpm, 'AI-8', 'L1', [{ sid: 'S1', file }]);
  return { tpm, file, write: (next: string[]) => writeFileSync(file, next.map(l => `${l}\n`).join('')) };
}

const limits = (ctx: Context): number => readIncidents(ctx).filter(i => i.tags.includes(CLAUDE_LIMIT_TAG)).length;

describe('見回り（claudeStopped）', () => {
  test('枠切れで止まった記録を置くと、台帳に 1 件書き、出力に 1 行出す。2 度目は出さず、書かない', async () => {
    const s = await stage(STOPPED);
    const out = await claudeStopped(s.tpm, { sweep: true });
    const [incident] = readIncidents(s.tpm).filter(i => i.tags.includes(CLAUDE_LIMIT_TAG));
    expect(incident).toMatchObject({ key: 'AI-8', source: 'watch', type: 'efficiency', tags: [CLAUDE_LIMIT_TAG] });
    expect(incident?.text).toContain('AI-8（software-engineer・指定 claude-fable-5-2）の Claude Code が止まっている: 最後の主会話の行が 2026-12-31T02:30:00.000Z の rate_limit の誤り（credits 切れ。「You\'re out of usage credits. /model to switch models.」）');
    expect(incident?.text).toContain('HUMAN の手: 決めてください（credits を足すか、別の model で起こし直すか）');
    expect(incident?.text).toContain('roster mail left で AI-8 宛ての残りを控え');
    expect(incident?.text).toContain('roster close AI-8 → roster assign AI-8 --role software-engineer --model <model> --brief <引き継ぎの依頼書>');
    expect(incident?.text).toContain(`今の依頼書 ${BRIEF}`);
    expect(out).toEqual([expect.stringMatching(new RegExp(`^Claude Code の枠: AI-8（.*台帳 #${String(incident?.n)}$`))]);
    expect(await claudeStopped(at(s.tpm, NOW + 10 * MIN), { sweep: true })).toEqual([]);
    expect(limits(s.tpm)).toBe(1);
  });

  test('止まっていないメンバーを挙げない: 本物の応答で終わる・止まりの後に入力・戻った後', async () => {
    for (const lines of [BEFORE, [...STOPPED, input('2026-12-31T02:40:00.000Z', 'u-2')], [...STOPPED, reply('2026-12-31T02:40:00.000Z', 'u-2')]]) {
      const s = await stage(lines);
      expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
      expect(limits(s.tpm)).toBe(0);
    }
  });

  test('書いた直後（1 分の内）は見送り、次の回に挙げる', async () => {
    const s = await stage([...BEFORE, credits(new Date(NOW - 30_000).toISOString(), 'u-new')]);
    expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
    expect((await claudeStopped(at(s.tpm, NOW + MIN), { sweep: true })).length).toBe(1);
  });

  test('Codex のメンバー・起こしの控えの無いメンバー・メンバーの session からは見ない', async () => {
    const s = await stage(STOPPED);
    writeRole(s.tpm, { ...requireRole(s.tpm, 'AI-8'), cli: 'codex' });
    expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
    const rest: RoleRecord = { ...requireRole(s.tpm, 'AI-8') };
    Reflect.deleteProperty(rest, 'launch');
    Reflect.deleteProperty(rest, 'cli');
    writeRole(s.tpm, rest);
    expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
    writeRole(s.tpm, { ...rest, launch: 'L1' });
    const member = { ...s.tpm, env: { ...s.tpm.env, ROSTER_KEY: 'AI-8', ROSTER_ADDRESS: 'file:1', ROSTER_ROLE: 'software-engineer' } };
    expect(await claudeStopped(member, { sweep: true })).toEqual([]);
    expect(limits(s.tpm)).toBe(0);
  });

  test('model が自分で替わったら、指定と替わった先を書いて 1 度知らせる', async () => {
    const s = await stage([...STOPPED, fallback('2026-12-31T02:45:00.000Z', 'u-fb'), reply('2026-12-31T02:46:00.000Z', 'u-r', 'claude-opus-5-6')]);
    const out = await claudeStopped(s.tpm, { sweep: true });
    expect(out).toHaveLength(1);
    const text = readIncidents(s.tpm).at(-1)?.text ?? '';
    expect(text).toContain('AI-8（software-engineer・指定 claude-fable-5-2）の Claude Code が 2026-12-31T02:45:00.000Z に model を claude-fable-5-2 から claude-opus-5-6 へ自分で替えた');
    expect(text).toContain('HUMAN の手: 決めてください（このまま続けるか、credits を足して指定の model に戻すか）');
  });

  test('戻ってからまた止まれば、新しい止まりとして書く。止まりが続けば 8 日後も書き直さない', async () => {
    const s = await stage(STOPPED);
    await claudeStopped(s.tpm, { sweep: true });
    s.write([...STOPPED, reply('2026-12-31T02:40:00.000Z', 'u-2')]);
    expect(await claudeStopped(at(s.tpm, NOW + 10 * MIN), { sweep: true })).toEqual([]);
    s.write([...STOPPED, reply('2026-12-31T02:40:00.000Z', 'u-2'), credits('2026-12-31T02:50:00.000Z', 'u-stop2')]);
    expect((await claudeStopped(at(s.tpm, NOW + 20 * MIN), { sweep: true })).length).toBe(1);
    expect(limits(s.tpm)).toBe(2);
    expect(await claudeStopped(at(s.tpm, NOW + 8 * 24 * 60 * MIN), { sweep: true })).toEqual([]);
    expect(limits(s.tpm)).toBe(2);
  });

  test('記録を読めない回を挟んでも、同じ止まりを書き直さない（印を捨てない）', async () => {
    const s = await stage(STOPPED);
    await claudeStopped(s.tpm, { sweep: true });
    rmSync(s.file);
    expect(await claudeStopped(at(s.tpm, NOW + 10 * MIN), { sweep: true })).toEqual([]);
    s.write(STOPPED);
    expect(await claudeStopped(at(s.tpm, NOW + 20 * MIN), { sweep: true })).toEqual([]);
    expect(limits(s.tpm)).toBe(1);
  });

  test('ほかの見回りが鍵を持つ間は見送る', async () => {
    const s = await stage(STOPPED);
    const held = takeLock(s.tpm, 'claude-stopped');
    expect(held).toBeDefined();
    expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
    if (held !== undefined) dropFileLock(held);
    expect((await claudeStopped(s.tpm, { sweep: true })).length).toBe(1);
  });

  test('/clear の後は、起こしの控えの後の session を読む（前の session の記録が後から書かれても）', async () => {
    const s = await stage(BEFORE);
    const old = transcript(STOPPED);
    const fresh = transcript(BEFORE, 10 * MIN);
    sessionOf(s.tpm, 'AI-8', 'L1', [{ sid: 'S0', file: old }, { sid: 'S1', file: fresh }]);
    expect(await claudeStopped(s.tpm, { sweep: true })).toEqual([]);
  });

  test('5 分の内の送る時の見回りは見ない（名乗る時はいつも見る）', async () => {
    const s = await stage(BEFORE);
    expect(await claudeStopped(s.tpm, { sweep: false })).toEqual([]);
    s.write(STOPPED);
    expect(await claudeStopped(at(s.tpm, NOW + 2 * MIN), { sweep: false })).toEqual([]);
    expect((await claudeStopped(at(s.tpm, NOW + 6 * MIN), { sweep: false })).length).toBe(1);
  });
});

describe('誤りと、呼ぶ命令（review-5 の指摘 1・2・5）', () => {
  test('戻る時刻が Date の範囲の外なら「戻る時刻は記録に無い」にする。週の枠の戻る時刻と HUMAN の手を書く', async () => {
    const s = await stage([...BEFORE, weekly(T_STOP, 'u-w', 1e20)]);
    await claudeStopped(s.tpm, { sweep: true });
    expect(readIncidents(s.tpm).at(-1)?.text).toContain('利用の枠（weekly）切れ。戻る時刻は記録に無い');
    s.write([...BEFORE, weekly(T_STOP, 'u-w2', 1798606800)]);
    await claudeStopped(at(s.tpm, NOW + 10 * MIN), { sweep: true });
    const text = readIncidents(s.tpm).at(-1)?.text ?? '';
    expect(text).toContain('利用の枠（weekly）切れ。2026-12-30T05:00:00Z に戻る');
    expect(text).toContain('HUMAN の手: 戻るまで待つなら要りません。急ぐなら決めてください（credits を足すか、別の model で起こし直すか）');
  });

  test('1 件の誤り（頼みの記録が読めない Staff）でも、ほかの件は知らせ、印を書く。読めるようになれば残りを知らせる', async () => {
    const s = await stage(STOPPED);
    writeRole(s.tpm, { ...requireRole(s.tpm, 'AI-8'), key: 'AI-8.staff', role: 'staff-engineer', subject: 'AI-8', address: 'file:9' });
    s.tpm.state.write('file-transport/seats/file-9.jsonc', { address: 'file:9', title: 'staff', command: 'x' });
    sessionOf(s.tpm, 'AI-8.staff', 'L-staff', [{ sid: 'S-staff', file: transcript(STOPPED) }]);
    mkdirSync(join(s.tpm.state.dir, 'reviews'), { recursive: true });
    writeFileSync(join(s.tpm.state.dir, 'reviews', '1.jsonc'), '{ 壊れた');
    const out = await claudeStopped(s.tpm, { sweep: true });
    expect(out.find(l => l.startsWith('Claude Code の枠: AI-8（'))).toMatch(/台帳 #\d+$/);
    expect(out.find(l => l.startsWith('Claude Code の枠: AI-8.staff の 1 件を見送った'))).toBeDefined();
    expect(limits(s.tpm)).toBe(1);
    rmSync(join(s.tpm.state.dir, 'reviews', '1.jsonc'));
    const next = await claudeStopped(at(s.tpm, NOW + 10 * MIN), { sweep: true });
    expect(next.map(l => l.split('（', 1)[0])).toEqual(['Claude Code の枠: AI-8.staff']);
    expect(limits(s.tpm)).toBe(2);
  });

  test('替わりの字に引用符や $ が在っても、もう一方へ知らせる 1 行には入らない', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering', handOver: false });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    const director = at(w.tpm, NOW);
    await hello(director, { model: 'claude-opus-5-5', effort: 'medium' });
    const row = { addDirs: [], model: 'claude-fable-5-2', effort: 'e', permissionMode: 'p' };
    writeRole(director, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', ...row });
    writeRole(director, { key: 'a-1', role: 'software-engineer', title: 'SWE a-1', cwd: aiDir, address: 'file:a-1', boss: 'tpm/ai', ...row });
    director.state.write('file-transport/seats/file-a-1.jsonc', { address: 'file:a-1', title: 'a-1', command: 'x' });
    const odd = JSON.stringify({ ...JSON.parse(fallback('2026-12-31T02:45:00.000Z', 'u-fb')) as Record<string, unknown>, content: 'x" ; echo $(id) \' `y`' });
    sessionOf(director, 'a-1', 'L-a-1', [{ sid: 'S-a-1', file: transcript([...BEFORE, odd]) }]);
    const ai = at(w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir }), NOW);
    const [lineOut] = await claudeStopped(ai, { sweep: true });
    const relay = lineOut?.slice(lineOut.indexOf('Director にはまだ出ていない')) ?? '';
    expect(relay).toContain('roster report director \'a-1（software-engineer）の Claude Code が model が自分で替わった（2026-12-31T02:45:00.000Z・台帳 tag Claudeの枠）\' --no-reply');
    expect(relay).not.toContain('$(id)');
  });

  test('名乗る命令と送る命令から呼ばれ、命令は止まらずに行を出す', async () => {
    const s = await stage(STOPPED);
    const lines = await hello(s.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    expect(lines.some(l => l.startsWith('Claude Code の枠: AI-8（'))).toBe(true);
    s.write([...STOPPED, reply('2026-12-31T02:40:00.000Z', 'u-2'), credits('2026-12-31T02:50:00.000Z', 'u-stop2')]);
    const printed: string[] = [];
    const sent = await notify({ ...at(s.tpm, NOW + 10 * MIN), print: l => void printed.push(...l) }, 'AI-8', { text: '知らせ', noReply: true });
    expect(sent.some(l => l.startsWith('送った'))).toBe(true);
    expect(printed.some(l => l.startsWith('Claude Code の枠: AI-8（'))).toBe(true);
  });
});

describe('範囲ともう一方への知らせ（部下の TPM と Director）', () => {
  test('部下の TPM は自分の班だけ。台帳はどちらが見つけても 1 度で、範囲ごとに 1 度出る。もう一方へまだ出ていない時だけ知らせる手を添える', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering', handOver: false });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    const director = at(w.tpm, NOW);
    await hello(director, { model: 'claude-opus-5-5', effort: 'medium' });
    const row = { addDirs: [], model: 'claude-fable-5-2', effort: 'e', permissionMode: 'p' };
    writeRole(director, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', ...row });
    for (const [key, cwd, boss] of [['a-1', aiDir, 'tpm/ai'], ['a-2', aiDir, 'tpm/ai'], ['e-1', w.project, undefined]] as const) {
      writeRole(director, { key, role: 'software-engineer', title: `SWE ${key}`, cwd, address: `file:${key}`, ...(boss === undefined ? {} : { boss }), ...row });
      director.state.write(`file-transport/seats/file-${key}.jsonc`, { address: `file:${key}`, title: key, command: 'x' });
      sessionOf(director, key, `L-${key}`, [{ sid: `S-${key}`, file: transcript(STOPPED) }]);
    }
    const ai = at(w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir }), NOW);
    // a-2 は記録をまだ止めない（Director が先に見つける）。
    sessionOf(director, 'a-2', 'L-a-2', [{ sid: 'S-a-2', file: transcript(BEFORE) }]);
    const team = await claudeStopped(ai, { sweep: true });
    expect(team).toHaveLength(1);
    expect(team[0]).toContain('Claude Code の枠: a-1（');
    expect(team[0]).toContain('Director にはまだ出ていない: roster report director \'a-1（software-engineer）の Claude Code が credits 切れで止まっている（2026-12-31T02:30:00.000Z・台帳 tag Claudeの枠）\' --no-reply で知らせる。');
    sessionOf(director, 'a-2', 'L-a-2', [{ sid: 'S-a-2', file: transcript(STOPPED) }]);
    const all = await claudeStopped(director, { sweep: true });
    const a1 = all.find(l => l.startsWith('Claude Code の枠: a-1'));
    expect(a1).toMatch(/（書き済み）$/);
    expect(a1).not.toContain('まだ出ていない');
    expect(all.find(l => l.startsWith('Claude Code の枠: a-2'))).toContain('班の TPM（tpm/ai）にはまだ出ていない: roster instruct tpm/ai \'a-2（software-engineer）の Claude Code が credits 切れで止まっている（');
    expect(all.find(l => l.startsWith('Claude Code の枠: a-2'))).toContain('--no-reply で知らせる。');
    // Director 自身の班の行には、下へ知らせる手を添えない。
    expect(all.find(l => l.startsWith('Claude Code の枠: e-1'))).not.toContain('まだ出ていない');
    expect(limits(director)).toBe(3);
    expect(await claudeStopped(at(director, NOW + 10 * MIN), { sweep: true })).toEqual([]);
    expect((await claudeStopped(at(ai, NOW + 10 * MIN), { sweep: true })).map(l => l.split('（', 1)[0])).toEqual(['Claude Code の枠: a-2']);
  });
});

describe('役割ごとの手（handOf）', () => {
  test('TPM 側の行・Auditor は HUMAN へ、repo のメンバーは Tech Lead へ、返っていない頼みの無い Staff は手が要らない', async () => {
    const s = await stage(BEFORE);
    const base = requireRole(s.tpm, 'AI-8');
    const as = (more: Partial<RoleRecord>): RoleRecord => ({ ...base, ...more });
    expect(handOf(s.tpm, as({ key: 'director', role: 'director', boss: 'ceo' }))).toContain('HUMAN に伝える（組織の上の行は、HUMAN が roster start で起こし直し');
    expect(handOf(s.tpm, as({ key: 'tpm/ai', role: 'tpm', boss: 'director', team: '/teams/ai' }))).toBe('HUMAN に伝え、Director が居場所を確かめる（居場所が消えていれば、Director が roster assign tpm/ai --role tpm --cwd /teams/ai で起こし直し。課題の命令では替えない）');
    expect(handOf(s.tpm, as({ key: 'audit', role: 'auditor' }))).toContain('HUMAN の roster audit start');
    expect(handOf(s.tpm, as({ key: 'managing-editor', role: 'managing-editor' }))).toBe('HUMAN に伝える（Managing Editor を起こし直すのは HUMAN の roster editor start）');
    expect(handOf(s.tpm, as({ key: 'AI-8.web', role: 'software-engineer', subject: 'AI-8' }))).toContain('課題の Tech Lead メンバーに伝える（roster notify AI-8');
    expect(handOf(s.tpm, as({ key: 'AI-8.staff', role: 'staff-engineer', subject: 'AI-8' }))).toBe('返っていないレビューの頼みは無い。次の roster ask review が起こすので、今は手が要らない');
    // 課題に子（Staff・repo のメンバー）が居れば、close がそれらも閉じると添える。起こした folder が project と違えば --cwd を添える。
    writeRole(s.tpm, as({ key: 'AI-8.staff', role: 'staff-engineer', subject: 'AI-8', address: 'file:9' }));
    const hand = handOf(s.tpm, as({ cwd: '/else where' }));
    expect(hand).toContain('--cwd \'/else where\'');
    expect(hand).toContain('（close は AI-8.staff も閉じる）');
    expect(readRole(s.tpm, 'AI-8.staff')).toBeDefined();
  });
});
