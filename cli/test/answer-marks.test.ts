// 開いた問いを並べる行に、答えが既に出ている印を添え、--reply-to で送った後にも残りの問いを並べる（t-ga87）。
// 2026-12-26 に、DevOps Engineer メンバーへの頼み（【ask-devops】）が 2 つ「答えを待つ」に残った:
// CAPTURE-420 は、道に返った【done】をメンバーへ返さず、TPM メンバーが次の問いだけを --reply-to で名指した（12:57:26）。
// AI-119 は、答えを --no-reply で送り（13:57:01）、次の止め（13:59:29）が問いを並べた 11 秒後に、閉じた別の問いを名指して送った（13:59:40）。
import { describe, expect, test } from 'vitest';
import { memberAdd, memberNotify } from '../src/commands/member.ts';
import { askDevops, askLead, notify, reportDone, type Sent } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const KEY = 'AI-119';
const DEVOPS = 'AI-9';
const RESULT = BRIEF.replace('brief-1', 'result-1');

/** TPM メンバーと、Software Engineer メンバー 1 人が名乗った世界。 */
async function one(): Promise<World & { member: Context }> {
  const w = world();
  await hello(w.tpm, TPM);
  await assign(w.tpm, KEY, { role: 'software-engineer', title: '案', brief: BRIEF, wait: 0 });
  const base = w.role(KEY, readRole(w.tpm, KEY)?.address ?? '');
  const member = { ...base, env: { ...base.env, ROSTER_ROLE: 'software-engineer' } };
  await hello(member);
  return { ...w, member };
}

const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');

/** メンバーが【ask-devops】を送り、その id を返す（時計を 1 分進めてから）。 */
async function askOps(w: World & { member: Context }, what: string): Promise<string> {
  w.pass(60_000);
  await askDevops(w.member, { what, why: '段 4', urgent: false });
  const row = log(w).findLast(l => l.heading === 'ask-devops');
  if (row === undefined) throw new Error('問いの行が無い');
  return row.id;
}

describe('--reply-to で送った後の残り', () => {
  test('問いが 2 つで片方を名指すと、送れて、残りの問いを並べる。名指した問いは並べない', async () => {
    const w = await one();
    const old = await askOps(w, 'container を起こす');
    const next = await askOps(w, 'gen.sh を 1 回');
    w.pass(60_000);
    const out = await notify(w.tpm, KEY, { text: 'gen.sh は許す', replyTo: next });
    expect(out[0]).toMatch(/^送った: 【notify】/);
    expect(out[1]).toBe('まだ応えていない問いが 1 つ残っています（この送りは閉じない。答えたら --reply-to <id> で閉じる。閉じないと HUMAN の画面に「答えを待つ」が残る）:');
    expect(out.some(l => l.includes(`（id ${old}）`))).toBe(true);
    expect(out.some(l => l.includes(`（id ${next}）`))).toBe(false);
    expect(log(w).findLast(l => l.heading === 'notify')?.replyTo).toBe(next);
  });

  test('問いが 1 つでそれを名指すと、残りの行は出ない', async () => {
    const w = await one();
    const id = await askOps(w, 'container を起こす');
    w.pass(60_000);
    expect(await notify(w.tpm, KEY, { text: '起こした', replyTo: id })).toEqual([expect.stringMatching(/^送った: 【notify】/)]);
  });

  test('名指した id が、もう閉じた問いでも、開いた問いを全て並べる（13:59:40 の形）', async () => {
    const w = await one();
    const open = await askOps(w, 'container を起こす');
    const closed = await askOps(w, 'gen.sh を 1 回');
    w.pass(60_000);
    await notify(w.tpm, KEY, { text: '途中: 回した', replyTo: closed });
    w.pass(60_000);
    const out = await notify(w.tpm, KEY, { text: 'gen.sh は許す', replyTo: closed });
    expect(out[1]).toMatch(/^まだ応えていない問いが 1 つ残っています/);
    expect(out.some(l => l.includes(`（id ${open}）`))).toBe(true);
  });
});

describe('答えが出ているかもしれない印', () => {
  test('(1) 問いの後に返事の先を付けずに送った知らせがあれば、止めの文と残りの行に印を出す', async () => {
    const w = await one();
    const id = await askOps(w, 'container を起こす');
    w.pass(60_000);
    // 答えを、問いを開いたまま（返事の先を付けずに）送った。
    await notify(w.tpm, KEY, { text: '段 4 の答え: 起こした', keepOpen: true });
    const notice = log(w).findLast(l => l.heading === 'notify');
    w.pass(60_000);
    const stop = notify(w.tpm, KEY, { text: '別の知らせ', noReply: true });
    await expect(stop).rejects.toThrow(`    返事の先を付けずに送った知らせ: ${notice?.at ?? ''}（id ${notice?.id ?? ''}）。それがこの問いへの答えだったなら、--reply-to ${id} で閉じる（関わりの無い知らせなら閉じない）`);
    const next = await askOps(w, 'gen.sh を 1 回');
    w.pass(60_000);
    const out = await notify(w.tpm, KEY, { text: 'gen.sh は許す', replyTo: next });
    expect(out).toContain(`    返事の先を付けずに送った知らせ: ${notice?.at ?? ''}（id ${notice?.id ?? ''}）。それがこの問いへの答えだったなら、--reply-to ${id} で閉じる（関わりの無い知らせなら閉じない）`);
  });

  test('(2) TPM が --for で回した DevOps の【done】が問いの道に返れば、止めの文と --reply-to の後の残りに出す。印の無い問いは今の字のまま', async () => {
    const w = await one();
    const stopped = await askOps(w, '止めた: e2e 一式');
    const plain = await askOps(w, 'gen.sh を 1 回');
    // 本物の道: TPM が --for で DevOps Engineer メンバーへ回し、DevOps Engineer メンバーが【done】を返す（12:51:59・12:52:53 の形）。
    await assign(w.tpm, DEVOPS, { role: 'devops-engineer', title: '枠を消す', brief: BRIEF, wait: 0, for: stopped });
    const base = w.role(DEVOPS, readRole(w.tpm, DEVOPS)?.address ?? '');
    const devops = { ...base, env: { ...base.env, ROSTER_ROLE: 'devops-engineer' } };
    await hello(devops);
    w.pass(60_000);
    await reportDone(devops, { kind: 'result', summary: '枠を消した', remaining: 'なし', decisions: 'なし', points: [], url: RESULT });
    const done = log(w).findLast(l => l.heading === 'done');
    expect(done?.routeId).toBe(stopped);
    const mark = `    答えが道に返っている: ${done?.at ?? ''} に、この問いの道へ【done】が返った（id ${done?.id ?? ''}）。メンバーへ返したかを確かめ、返すなら --reply-to ${stopped} で`;
    w.pass(60_000);
    const stop = notify(w.tpm, KEY, { text: 'どちらかの答え' });
    await expect(stop).rejects.toThrow(mark);
    const message = await stop.then(() => '', (e: unknown) => e instanceof Error ? e.message : '');
    const lines = message.split('\n');
    const at = lines.findIndex(l => l.includes(`（id ${plain}）`));
    expect(lines[at + 1]).toBe('--- ここまで');
    // 12:57:26 の形: 次の問いだけを名指して送ると、残りの中に印が出る。
    const out = await notify(w.tpm, KEY, { text: 'gen.sh は許す', replyTo: plain });
    expect(out).toContain(mark);
  });

  test('Tech Lead メンバーの member notify でも、残りと印を出す（応える者は Tech Lead メンバー）', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', title: '3 つの repo', brief: BRIEF, wait: 0, members: 2 });
    const lead = w.role('AI-36', 'file:1');
    await hello(lead);
    await memberAdd(lead, 'pagetray', { brief: BRIEF, wait: 0 });
    const member = w.role('AI-36.pagetray', 'file:2');
    await hello(member);
    w.pass(60_000);
    await askLead(member, { text: '欄の名は？', waitingFor: '欄の名' });
    const first = log(w).findLast(l => l.heading === 'ask-lead')?.id ?? '';
    w.pass(60_000);
    await memberNotify(lead, 'pagetray', { text: '欄の名は sessionRef', keepOpen: true });
    w.pass(60_000);
    await askLead(member, { text: '型は？', waitingFor: '型' });
    const second = log(w).findLast(l => l.heading === 'ask-lead')?.id ?? '';
    w.pass(60_000);
    const out = await memberNotify(lead, 'pagetray', { text: '型は string', replyTo: second });
    expect(out[1]).toMatch(/^まだ応えていない問いが 1 つ残っています/);
    expect(out.some(l => l.includes(`（id ${first}）`))).toBe(true);
    expect(out.some(l => l.startsWith('    返事の先を付けずに送った知らせ: ') && l.includes(`--reply-to ${first}`))).toBe(true);
  });
});
