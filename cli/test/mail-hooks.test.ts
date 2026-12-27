// メッセージを NATS で渡す hook の命令（roster mail gate・wait・prompt）の試験。試験用の配りの口（memory.ts）で流す。
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { Context } from '../src/context.ts';
import { guard } from '../src/commands/infra.ts';
import { mailArm, mailCheck, mailGate, mailHookError, mailPrompt, mailQueue, mailWaiterLeft, mailRewait, mailWait, pause, REWAIT_FILE, REWAIT_MAX, REWAIT_SECONDS, REWAIT_SECONDS_MAX, rewaitCountFile, rewaitLimit, rewaitSecondsFile, settleWaiter, turnFile, WAIT_STEP, waitSince, type RewaitLine } from '../src/commands/mail.ts';
import { askTpm, GONE_WAITER_TAG, notify } from '../src/commands/messages.ts';
import { readIncidents } from '../src/incidents.ts';
import { deliveredLines, gateFile, waiterFile, waiterLines, type GateMark } from '../src/mail.ts';
import { MemoryMailroom } from '../src/mailroom/memory.ts';
import { TpmError } from '../src/skill-sets.ts';
import type { World } from './helpers.ts';
import { ALL, claim, down, left, natsWorld, patched, FROM_TPM } from './mail-helpers.ts';

const ask = { text: '案 A と B で迷う', waitingFor: '案' };
type W = World & { se: Context };

/** メンバーが名乗っている世界。hook は、命令とは別の process（別の口）で動く。 */
async function withMembers(): Promise<W & { hook: () => Context }> {
  const w = await natsWorld();
  claim(w, w.se, 200);
  return { ...w, hook: () => w.role('t-x7k2', 'file:1') };
}

/** 会話の記録（n 行）の file。 */
function transcript(n: number): string {
  const file = join(mkdtempSync(join(tmpdir(), 'roster-transcript-')), 't.jsonl');
  writeFileSync(file, Array.from({ length: n }, (_, i) => `${JSON.stringify({ type: 'user', n: i })}\n`).join(''));
  return file;
}

const context = (out: string | undefined): string => (JSON.parse(out ?? '{}') as { hookSpecificOutput?: { additionalContext?: string } }).hookSpecificOutput?.additionalContext ?? '';

/** 待つ命令を、sleep を n 回数えた所で止める周り。slept は、待った長さ（ミリ秒）の並び。 */
function stopping(ctx: Context, n: number): { ctx: Context, signal: AbortSignal, slept: number[] } {
  const stop = new AbortController();
  const slept: number[] = [];
  return {
    signal: stop.signal,
    slept,
    ctx: {
      ...ctx,
      sleep: (ms) => {
        slept.push(ms);
        if (slept.length >= n) stop.abort();
        return Promise.resolve();
      },
    },
  };
}

describe('検査が止めた後に渡す（roster mail gate）', () => {
  test('R2: 検査が止める → 本文は出ない → hook が渡して記録 → 打ち直しが通る', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '先に読んでほしい事' });
    const id = left(w, 't-x7k2')[0]?.id ?? '';
    const stopped = await askTpm(w.se, ask).catch((e: unknown) => (e as Error).message);
    expect(stopped).toMatch(/まだ渡っていないメッセージが 1 件あります/);
    expect(stopped).not.toContain('先に読んでほしい事');
    const out = await mailGate(w.hook(), JSON.stringify({ session_id: 's-200', hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', transcript_path: transcript(7) }));
    expect(JSON.parse(out ?? '{}')).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PostToolUseFailure',
        additionalContext: [
          '送る前の検査が止めた: 相手から、まだ渡っていないメッセージが 1 件あった（送っていません）',
          '次が、まだ渡っていなかったメッセージです。読んだうえで、止まった命令を打ち直してください（事情が変わっていたら、中身を変えて打つ）。',
          `--- Technical Program Manager（id ${id}）`,
          '【notify】先に読んでほしい事',
          '--- ここまで',
        ].join('\n'),
      },
    });
    expect(deliveredLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', id, to: 't-x7k2', when: 'gate', nth: 1, lines: 7, session: 's-200' }]);
    expect(w.office.work).toEqual([]);
    expect(w.se.state.read(gateFile('t-x7k2'))).toBeUndefined();
    // 渡した本文を読んだ後（次の返答）の打ち直しは通る。
    w.pass(3000);
    expect(await askTpm(w.se, ask)).toContain('送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    expect(w.printed).toEqual([]);
  });

  test('結果を pipe で切った命令（成功の後の hook。PostToolUse）でも渡し、JSON の event の名を入力に合わせる', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: 'pipe で切っても渡る物' });
    await expect(askTpm(w.se, ask)).rejects.toThrow(/まだ渡っていない/);
    const out = JSON.parse(await mailGate(w.hook(), JSON.stringify({ session_id: 's-200', hook_event_name: 'PostToolUse', tool_name: 'Bash' })) ?? '{}') as { hookSpecificOutput: { hookEventName: string, additionalContext: string } };
    expect(out.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(out.hookSpecificOutput.additionalContext).toContain('【notify】pipe で切っても渡る物');
    expect(deliveredLines(w.se).map(l => l.when)).toEqual(['gate']);
    expect(w.se.state.read(gateFile('t-x7k2'))).toBeUndefined();
    w.pass(3000);
    expect(await askTpm(w.se, ask)).toHaveLength(2);
    expect(w.printed).toEqual([]);
    // 印が無い時（ふつうの Bash の後）は、配りの口に聞かない。
    expect(await mailGate(down(w.hook()), JSON.stringify({ hook_event_name: 'PostToolUse' }))).toBeUndefined();
  });

  test('止めた印が無ければ、配りの口に聞かずに終わる（1 字も出さない）', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '検査が止めていない時は、渡さない' });
    expect(await mailGate(down(w.hook()), '{}')).toBeUndefined();
    expect(await mailGate(w.hook(), '{}')).toBeUndefined();
    expect(left(w, 't-x7k2')).toHaveLength(1);
    expect(deliveredLines(w.se)).toEqual([]);
  });

  test('印があっても、自分宛てが無ければ 1 字も出さない。取り置けない間は、印を残す', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '取り置き中の物' });
    await expect(askTpm(w.se, ask)).rejects.toThrow(/まだ渡っていない/);
    const other = new MemoryMailroom(w.office);
    const held = await other.take('t-x7k2', ALL);
    expect(await mailGate(w.hook(), '{}')).toBeUndefined();
    expect(w.se.state.read(gateFile('t-x7k2'))).toBeDefined();
    await other.done(held);
    expect(await mailGate(w.hook(), '{}')).toBeUndefined();
  });

  test('subagent の中では、何もしない', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: 'メンバーに渡す物' });
    await expect(askTpm(w.se, ask)).rejects.toThrow(/まだ渡っていない/);
    const input = JSON.stringify({ session_id: 's-200', agent_id: 'agent-1', agent_type: 'general-purpose' });
    expect(await mailGate(w.hook(), input)).toBeUndefined();
    expect(await mailPrompt(w.hook(), input)).toBeUndefined();
    expect(await mailWait(w.hook(), input, new AbortController().signal)).toEqual({ code: 0 });
    expect(left(w, 't-x7k2')).toHaveLength(1);
    expect(w.se.state.read(gateFile('t-x7k2'))).toBeDefined();
    expect(w.procs.stopped).toEqual([]);
  });

  test('束の頭が渡し直しの物なら、その 1 通だけを渡す（後ろの物は取り置かず、渡した回数も増やさない）', async () => {
    const w = await withMembers();
    for (const text of ['1 通目', '2 通目', '3 通目']) {
      w.pass(1000);
      await notify(w.tpm, 't-x7k2', { text });
    }
    // 前の hook が、頭の 1 通を取り置いたまま落ちた。
    await new MemoryMailroom(w.office).take('t-x7k2', { max: 1, chars: 9000 });
    w.pass(31_000);
    const mark: GateMark = { at: 'x', ids: left(w, 't-x7k2').map(s => s.id), reason: '止めた訳' };
    w.se.state.write(gateFile('t-x7k2'), mark);
    const first = context(await mailGate(w.hook(), '{}'));
    expect(first).toContain('【notify】1 通目');
    expect(first).not.toContain('2 通目');
    expect(w.office.work.map(i => [i.stored.text, i.deliveries])).toEqual([['【notify】2 通目', 0], ['【notify】3 通目', 0]]);
    // 残りは、次の回にまとめて渡る。
    w.se.state.write(gateFile('t-x7k2'), mark);
    const second = context(await mailGate(w.hook(), '{}'));
    expect(second).toContain('【notify】2 通目');
    expect(second).toContain('【notify】3 通目');
    expect(w.office.work).toEqual([]);
  });

  test('「渡し直し n 度目」は、手元の渡した記録の回数から出す（道具の数える回数ではない）', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '2 度渡る物' });
    const id = left(w, 't-x7k2')[0]?.id ?? '';
    // 取り置いて返しただけの回（道具は 1 度に数える）は、渡した回に数えない。
    const other = new MemoryMailroom(w.office);
    await other.giveBack(await other.take('t-x7k2', ALL));
    w.se.state.write(gateFile('t-x7k2'), { at: 'x', ids: [id], reason: '止めた訳' } satisfies GateMark);
    // 1 度目: 渡した記録は書いたが、「渡せた」が配りの口に届かなかった。
    const lost = await patched(w.hook(), { done: () => Promise.reject(new TpmError('届かない')) });
    const first = context(await mailGate(lost, '{}'));
    expect(first).toContain(`--- Technical Program Manager（id ${id}）`);
    expect(first).not.toContain('渡し直し');
    expect(left(w, 't-x7k2')).toHaveLength(1);
    w.pass(31_000);
    const second = context(await mailPrompt(w.hook(), '{}'));
    expect(second).toContain(`--- Technical Program Manager（id ${id}・渡し直し 2 度目（前にも渡したかもしれない））`);
    expect(deliveredLines(w.se).map(l => [l.when, l.nth])).toEqual([['gate', 1], ['prompt', 2]]);
    expect(w.office.work).toEqual([]);
  });

  test('渡す字は、1 万字を超えない（超える分は返して、次の回に渡す）', async () => {
    const w = await withMembers();
    for (let i = 0; i < 20; i++) await notify(w.tpm, 't-x7k2', { text: `${i} `.padEnd(430, 'あ') });
    w.se.state.write(gateFile('t-x7k2'), { at: 'x', ids: left(w, 't-x7k2').map(s => s.id), reason: '止めた訳' } satisfies GateMark);
    const text = context(await mailGate(w.hook(), '{}'));
    expect(text.length).toBeLessThanOrEqual(9800);
    const delivered = deliveredLines(w.se).length;
    expect(delivered).toBeGreaterThan(10);
    expect(delivered).toBeLessThan(20);
    expect(left(w, 't-x7k2')).toHaveLength(20 - delivered);
    // 返した物は、すぐ取り直せる。
    expect(context(await mailPrompt(w.hook(), '{}'))).toContain('【notify】19 ');
    expect(w.office.work).toEqual([]);
  });

  test('配りの口が応えない時は、誤りを投げる（命令の入口が、何も出さずに exit 0 にする）。印は残る', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '後で渡る' });
    await expect(askTpm(w.se, ask)).rejects.toThrow(/まだ渡っていない/);
    await expect(mailGate(down(w.hook()), '{}')).rejects.toThrow(/応えません/);
    expect(w.se.state.read(gateFile('t-x7k2'))).toBeDefined();
  });
});

describe('人が入力した時に渡す（roster mail prompt）', () => {
  test('自分宛てがあれば、UserPromptSubmit の JSON で渡し、記録を書いて「渡せた」を返す', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '入力の前に届いた物' });
    const id = left(w, 't-x7k2')[0]?.id ?? '';
    const out = JSON.parse(await mailPrompt(w.hook(), JSON.stringify({ session_id: 's-200', transcript_path: transcript(3) })) ?? '{}') as { hookSpecificOutput: { hookEventName: string, additionalContext: string } };
    expect(out.hookSpecificOutput.hookEventName).toBe('UserPromptSubmit');
    expect(out.hookSpecificOutput.additionalContext).toBe(['roster: 人の入力の前に届いていたメッセージです（メッセージキューから渡した）。人の入力と合わせて扱ってください。', `--- ${FROM_TPM}（id ${id}）`, '【notify】入力の前に届いた物', '--- ここまで'].join('\n'));
    expect(deliveredLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', id, to: 't-x7k2', when: 'prompt', nth: 1, lines: 3, session: 's-200' }]);
    expect(w.office.work).toEqual([]);
  });

  test('自分宛てが無い時は 1 字も出さない。名乗りが効いていなければ、取り置かない', async () => {
    const w = await withMembers();
    expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    await notify(w.tpm, 't-x7k2', { text: '名乗りが切れた後' });
    w.procs.alive.delete(200);
    expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    expect(left(w, 't-x7k2')).toHaveLength(1);
  });

  test('人の入力の後は、待つ命令が止まっている（配りの口が応えなくても）', async () => {
    const w = await withMembers();
    w.procs.add(700);
    w.se.state.write(waiterFile('t-x7k2'), { pid: 700, started: 'started-700' });
    await expect(mailPrompt(down(w.hook()), '{}')).rejects.toThrow(/応えません/);
    expect(w.procs.stopped).toEqual([700]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
  });
});

describe('手を止めている間に待つ（roster mail wait）', () => {
  test('自分宛てが来たら、本文を stderr に出す字にして code 2 で返る。記録を書き、「渡せた」を返す', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '手が空いたら読む物' });
    const id = left(w, 't-x7k2')[0]?.id ?? '';
    const log = transcript(5);
    const r = await mailWait(w.hook(), JSON.stringify({ session_id: 's-200', transcript_path: log }), new AbortController().signal);
    expect(r).toEqual({ code: 2, stderr: ['roster: 手を止めている間に届いたメッセージです（メッセージキューから渡した）。', `--- ${FROM_TPM}（id ${id}）`, '【notify】手が空いたら読む物', '--- ここまで'].join('\n') });
    expect(deliveredLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', id, to: 't-x7k2', when: 'wake', nth: 1, lines: 5, session: 's-200' }]);
    expect(w.office.work).toEqual([]);
    // 印は消さず、構えた時の会話の記録と、渡して終わった時刻（ended）を持つ（送る命令が、起こした直後を切れたと見ないため。t-569v）。
    expect(w.se.state.read(waiterFile('t-x7k2'))).toMatchObject({ pid: 4242, transcript: log, ended: '2026-11-20T12:00:00.000Z' });
  });

  test('来なければ終わらない（止められるまで待ち続け、止められたら code 0）。待つ間は、自分を印に書く', async () => {
    const w = await withMembers();
    const s = stopping(w.hook(), 40);
    let marked: unknown;
    const watching = await patched(s.ctx, {
      wait: () => {
        marked = w.se.state.read(waiterFile('t-x7k2'));
        return Promise.resolve([]);
      },
    });
    w.procs.add(4242);
    expect(await mailWait(watching, '{}', s.signal)).toEqual({ code: 0 });
    expect(s.slept.length).toBe(40);
    expect(marked).toEqual({ pid: 4242, started: 'started-4242' });
    // 止める合図での終わりは、待つ者の記録に残さない（作業を始めるたびに来る。t-6294）。
    expect(waiterLines(w.se)).toEqual([]);
    // 止められても印は消さない（ended も書かない。残った印は切れた待つ者で、消すのは人の入力の hook など。t-569v）。
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 4242, started: 'started-4242' });
  });

  test('止められたら、取り置いていた物を返して code 0 で終わる（渡した記録は書かない）', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '取った瞬間に止められた物' });
    const stop = new AbortController();
    const room = new MemoryMailroom(w.office);
    const ctx = await patched({ ...w.hook(), mailroom: () => Promise.resolve(room) }, {
      wait: async (to, limit) => {
        const taken = await room.take(to, limit);
        stop.abort();
        return taken;
      },
    });
    expect(await mailWait(ctx, '{}', stop.signal)).toEqual({ code: 0 });
    expect(deliveredLines(w.se)).toEqual([]);
    // 返した物は、期限を待たずに取り直せる。
    expect((await new MemoryMailroom(w.office).take('t-x7k2', ALL)).map(t => t.deliveries)).toEqual([2]);
  });

  test('Claude Code が居なくなったら終わる（T7）。名乗っていなければ、待たずに終わる', async () => {
    const w = await withMembers();
    let ticks = 0;
    const ctx: Context = {
      ...w.hook(),
      sleep: () => {
        ticks += 1;
        if (ticks === 5) w.procs.alive.delete(200);
        return Promise.resolve();
      },
    };
    expect(await mailWait(ctx, '{}', new AbortController().signal)).toEqual({ code: 0 });
    expect(ticks).toBeGreaterThanOrEqual(5);
    expect(ticks).toBeLessThan(10);
    // もう名乗りが効いていない: 名乗りを少し待って（10 回）、終わる。
    const s = stopping(w.hook(), 1000);
    expect(await mailWait(s.ctx, '{"session_id":"s-200"}', s.signal)).toEqual({ code: 0 });
    expect(s.slept).toEqual(Array(10).fill(500));
    // どちらの終わりも、受け手の名と訳を待つ者の記録に残す（t-6294）。
    expect(waiterLines(w.se)).toEqual([
      { at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'claude-gone', pid: 4242 },
      { at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'no-claim', pid: 4242, session: 's-200' },
    ]);
    // Claude Code が居なくなって終わった時も、印は残す（名乗りが効かないので、送る命令は切れたと見ない）。
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 4242, started: '' });
  });

  test('待つ者は 1 つ（T4）: 動き出す時に前の待つ命令を止め、自分の印がほかの物に替わったら終わる', async () => {
    const w = await withMembers();
    w.procs.add(700);
    w.se.state.write(waiterFile('t-x7k2'), { pid: 700, started: 'started-700' });
    let ticks = 0;
    const ctx: Context = {
      ...w.hook(),
      sleep: () => {
        ticks += 1;
        // 次の待つ命令が、印を書き替えた（止める合図は届かなかった）。
        if (ticks === 3) w.se.state.write(waiterFile('t-x7k2'), { pid: 800, started: 'started-800' });
        return Promise.resolve();
      },
    };
    expect(await mailWait(ctx, '{}', new AbortController().signal)).toEqual({ code: 0 });
    expect(w.procs.stopped).toEqual([700]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 800, started: 'started-800' });
    expect(waiterLines(w.se).map(l => l.why)).toEqual(['replaced']);
  });

  test('始まった時刻が違う pid（番号の使い回し）は、前の待つ命令として止めない', async () => {
    const w = await withMembers();
    w.procs.add(700);
    w.se.state.write(waiterFile('t-x7k2'), { pid: 700, started: '別の時刻' });
    const s = stopping(w.hook(), 3);
    await mailWait(s.ctx, '{}', s.signal);
    expect(w.procs.stopped).toEqual([]);
  });
});

describe('待つ間の合図の聞き手', () => {
  test('眠りが先に終わったら、止める合図の listener を外す（待つ命令は 2 秒ごとに呼ぶので、残すと溜まる）', async () => {
    const stop = new AbortController();
    let listening = 0;
    const add = stop.signal.addEventListener.bind(stop.signal);
    const remove = stop.signal.removeEventListener.bind(stop.signal);
    stop.signal.addEventListener = (...args: Parameters<typeof add>) => {
      listening += 1;
      add(...args);
    };
    stop.signal.removeEventListener = (...args: Parameters<typeof remove>) => {
      listening -= 1;
      remove(...args);
    };
    for (let i = 0; i < 50; i++) await pause({ sleep: () => Promise.resolve() }, 2000, stop.signal);
    expect(listening).toBe(0);
    // 合図が来たら、眠りを待たずに返る。
    const waiting = pause({ sleep: () => new Promise<void>(() => undefined) }, 2000, stop.signal);
    stop.abort();
    await waiting;
    await pause({ sleep: () => new Promise<void>(() => undefined) }, 2000, stop.signal);
  });
});

describe('トークンの試験（空で起こさない）', () => {
  test('(a) 自分宛てが無いまま、ほかの受け手宛てが置かれ、配りの口が誤りを返して戻っても、待つ命令は code 2 で終わらない', async () => {
    const w = await withMembers();
    claim(w, w.tpm, 100);
    await askTpm(w.se, ask);
    expect(left(w, 'tpm')).toHaveLength(1);
    const s = stopping(w.hook(), 30);
    let calls = 0;
    let closed = 0;
    const room = new MemoryMailroom(w.office);
    const flaky = await patched({ ...s.ctx, mailroom: () => Promise.resolve(room) }, {
      wait: (to, limit) => {
        calls += 1;
        return calls <= 6 ? Promise.reject(new TpmError('メッセージキュー（NATS）が応えません')) : room.take(to, limit);
      },
      close: () => {
        closed += 1;
        return Promise.resolve();
      },
    });
    expect(await mailWait(flaky, '{}', s.signal)).toEqual({ code: 0 });
    // 応えない間は、間を空けて試し直す（1 秒から倍々、長くて 30 秒）。繋ぎは、そのたびに閉じる。
    expect(s.slept.filter(ms => ms >= 1000 && ms !== 2000).slice(0, 5)).toEqual([1000, 4000, 8000, 16000, 30000]);
    expect(s.slept.filter(ms => ms === 30000).length).toBe(1);
    expect(closed).toBe(6);
    expect(calls).toBeGreaterThan(6);
    expect(left(w, 'tpm')).toHaveLength(1);
    expect(deliveredLines(w.se)).toEqual([]);
  });

  test('(b) n 通置いた時、待つ命令が code 2 で終わる回数は、本文を取り置いて渡した回数と同じ', async () => {
    const w = await withMembers();
    for (const text of ['い', 'ろ', 'は']) await notify(w.tpm, 't-x7k2', { text });
    // 頭の 1 通は渡し直しの物（1 通だけで渡る）。残りの 2 通は、次の回にまとめて渡る。
    await new MemoryMailroom(w.office).take('t-x7k2', { max: 1, chars: 9000 });
    w.pass(31_000);
    const woke: string[] = [];
    for (let i = 0; i < 6; i++) {
      const s = stopping(w.hook(), 10);
      const r = await mailWait(s.ctx, '{}', s.signal);
      if (r.code === 2) woke.push(r.stderr ?? '');
    }
    expect(woke).toHaveLength(2);
    expect(woke.map(text => (text.match(/^--- Technical Program Manager/gm) ?? []).length)).toEqual([1, 2]);
    expect(new Set(deliveredLines(w.se).map(l => l.at + l.id)).size).toBe(3);
    expect(w.office.work).toEqual([]);
  });

  test('(c) 検査が止めた後の hook と、人の入力の時の hook は、自分宛てが無い時に 1 字も出さない', async () => {
    const w = await withMembers();
    claim(w, w.tpm, 100);
    await askTpm(w.se, ask);
    w.se.state.write(gateFile('t-x7k2'), { at: 'x', ids: ['gone'], reason: '止めた訳' } satisfies GateMark);
    expect(await mailGate(w.hook(), '{}')).toBeUndefined();
    expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    expect(left(w, 'tpm')).toHaveLength(1);
  });

  test('(d) 人の入力の後は、待つ命令が止まっている', async () => {
    const w = await withMembers();
    w.procs.add(700);
    w.se.state.write(waiterFile('t-x7k2'), { pid: 700, started: 'started-700' });
    expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    expect(w.procs.stopped).toEqual([700]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
    // 居ない pid の印（切れた待つ者が残した物）も消す。
    w.se.state.write(waiterFile('t-x7k2'), { pid: 701, started: 'started-701', transcript: '/t.jsonl' });
    expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    expect(w.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
  });

  test('待つ・人の入力をくり返しても、後から来た物の渡した回数（道具の数え）は増えない', async () => {
    const w = await withMembers();
    for (let i = 0; i < 5; i++) {
      const s = stopping(w.hook(), 3);
      expect(await mailWait(s.ctx, '{}', s.signal)).toEqual({ code: 0 });
      expect(await mailPrompt(w.hook(), '{}')).toBeUndefined();
    }
    await notify(w.tpm, 't-x7k2', { text: '1 度だけ渡る' });
    expect((await new MemoryMailroom(w.office).take('t-x7k2', ALL)).map(t => t.deliveries)).toEqual([1]);
  });
});

describe('軽い待ち方の段（roster mail wait --arm・--check。cli/bin/roster-mail-wait が呼ぶ）', () => {
  /** 合図の在り処を持つ配りの口（NATS の口に当たる）の周り。 */
  const beaconed = (ctx: Context): Promise<Context> => patched(ctx, { beacon: to => ({ url: 'nats://127.0.0.1:4222', subject: `roster.test.msg.${to}` }) });

  test('構える: 待つ者の印を sh の pid で書き、Claude Code の pid・印の path・NATS の URL・合図の宛名を 1 行で返す', async () => {
    const w = await withMembers();
    w.procs.add(900, 1, 'sh');
    const r = await mailArm(await beaconed(w.hook()), '{"session_id":"s-200"}', 900);
    expect(r).toEqual({ code: WAIT_STEP.armed, stdout: ['200', join(w.se.state.dir, waiterFile('t-x7k2')), 'nats://127.0.0.1:4222', 'roster.test.msg.t-x7k2', String(REWAIT_SECONDS)].join('\t') });
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 900, started: 'started-900' });
  });

  test('構える: 前の待つ命令を止めてから、印を書き替える（待つ者は 1 つ）', async () => {
    const w = await withMembers();
    w.procs.add(800, 1, 'node');
    w.se.state.write(waiterFile('t-x7k2'), { pid: 800, started: 'started-800' });
    w.procs.add(900, 1, 'sh');
    expect((await mailArm(await beaconed(w.hook()), '{}', 900)).code).toBe(WAIT_STEP.armed);
    expect(w.procs.stopped).toEqual([800]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 900, started: 'started-900' });
  });

  test('構える: subagent の中・名乗っていない・sh が居ない時は、何も書かずに終わる。合図の在り処を持たない口では、Node.js で待つ', async () => {
    const w = await withMembers();
    w.procs.add(900, 1, 'sh');
    expect(await mailArm(await beaconed(w.hook()), '{"agent_id":"a-1"}', 900)).toEqual({ code: WAIT_STEP.quit });
    expect(await mailArm(await beaconed(w.hook()), '{}', 901)).toEqual({ code: WAIT_STEP.quit });
    // sh が居ない（始まりの時刻が読めない）事を、待つ者の記録に残す（t-6294）。
    expect(waiterLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'no-start', pid: 901 }]);
    // 試験用の口は、合図の在り処を持たない。前の待つ命令は、止めない（Node.js の待つ命令が、自分で止めて替わる）。
    w.procs.add(800, 1, 'node');
    w.se.state.write(waiterFile('t-x7k2'), { pid: 800, started: 'started-800' });
    expect(await mailArm(w.hook(), '{}', 900)).toEqual({ code: WAIT_STEP.heavy });
    expect(w.procs.stopped).toEqual([]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 800, started: 'started-800' });
    const unclaimed = await natsWorld();
    unclaimed.procs.add(900, 1, 'sh');
    expect(await mailArm(await beaconed(unclaimed.se), '{}', 900)).toEqual({ code: WAIT_STEP.quit });
    expect(unclaimed.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
    expect(waiterLines(unclaimed.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'no-claim', pid: 900 }]);
  });

  test('見る: 自分宛てがあれば渡して woke（本文・記録は、待つ命令と同じ）。無ければ armed', async () => {
    const w = await withMembers();
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    expect(await mailCheck(w.hook(), '{}', 900)).toEqual({ code: WAIT_STEP.armed });
    await notify(w.tpm, 't-x7k2', { text: '手が空いたら読む物' });
    const id = left(w, 't-x7k2')[0]?.id ?? '';
    const r = await mailCheck(w.hook(), JSON.stringify({ session_id: 's-200', transcript_path: transcript(5) }), 900);
    expect(r).toEqual({ code: WAIT_STEP.woke, stderr: ['roster: 手を止めている間に届いたメッセージです（メッセージキューから渡した）。', `--- ${FROM_TPM}（id ${id}）`, '【notify】手が空いたら読む物', '--- ここまで'].join('\n') });
    expect(deliveredLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', id, to: 't-x7k2', when: 'wake', nth: 1, lines: 5, session: 's-200' }]);
    expect(w.office.work).toEqual([]);
    // 渡して終わる時は、印を消さずに、終わった時刻を書く（t-569v）。
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 900, started: 'started-900', ended: '2026-11-20T12:00:00.000Z' });
  });

  test('見る: 印が自分でない（止められた・替わった）・名乗りが効かない・subagent の中では、取らずに quit', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '残る物' });
    expect(await mailCheck(w.hook(), '{}', 900)).toEqual({ code: WAIT_STEP.quit });
    w.se.state.write(waiterFile('t-x7k2'), { pid: 901, started: 'started-901' });
    expect(await mailCheck(w.hook(), '{}', 900)).toEqual({ code: WAIT_STEP.quit });
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    expect(await mailCheck(w.hook(), '{"agent_id":"a-1"}', 900)).toEqual({ code: WAIT_STEP.quit });
    // 印が替わった・subagent の時は、見る段は記録を書かない（印の替わりは sh が書く）。
    expect(waiterLines(w.se)).toEqual([]);
    w.procs.alive.delete(200);
    expect(await mailCheck(w.hook(), '{"session_id":"s-200"}', 900)).toEqual({ code: WAIT_STEP.quit });
    expect(left(w, 't-x7k2')).toHaveLength(1);
    expect(deliveredLines(w.se)).toEqual([]);
    // 名乗りが効かずに終わった事は、見る段（node）が書く（sh は決めない。t-6294 review-4 の指摘 3）。
    expect(waiterLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'no-claim', pid: 900, session: 's-200' }]);
  });

  test('見る: 取った所で止められていたら、返して quit（渡した記録は書かない）', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: '取った瞬間に止められた物' });
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    const room = new MemoryMailroom(w.office);
    const ctx = await patched({ ...w.hook(), mailroom: () => Promise.resolve(room) }, {
      wait: async (to, limit) => {
        const taken = await room.take(to, limit);
        w.se.state.remove(waiterFile('t-x7k2'));
        return taken;
      },
    });
    expect(await mailCheck(ctx, '{}', 900)).toEqual({ code: WAIT_STEP.quit });
    expect(deliveredLines(w.se)).toEqual([]);
    // 返した物は、期限を待たずに取り直せる。
    expect((await new MemoryMailroom(w.office).take('t-x7k2', ALL)).map(t => t.deliveries)).toEqual([2]);
  });

  test('見る: 取れないのに箱に残っている（ほかの口が取り置いている）なら soon（合図は来ないので、sh が取り置きの長さの後に見直す）', async () => {
    const w = await withMembers();
    await notify(w.tpm, 't-x7k2', { text: 'ほかの hook が取り置いている物' });
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    // 人の入力の時の hook などが、先に取り置いた所。
    expect(await new MemoryMailroom(w.office).take('t-x7k2', ALL)).toHaveLength(1);
    expect(await mailCheck(w.hook(), '{}', 900)).toEqual({ code: WAIT_STEP.soon });
    expect(deliveredLines(w.se)).toEqual([]);
  });

  test('見る: 配りの口が応えなければ retry（起こさない）', async () => {
    const w = await withMembers();
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    expect(await mailCheck(down(w.hook()), '{}', 900)).toEqual({ code: WAIT_STEP.retry });
  });
});

describe('メンバーが Bash を使う時に、残っている待つ命令を止める（roster guard）', () => {
  const bash = (extra: Record<string, unknown> = {}): string => JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' }, ...extra });

  test('待つ命令が残っていれば止めて、印を消す（作業の途中に起こさせない）。命令は通す', async () => {
    const w = await withMembers();
    w.procs.add(800, 1, 'sh');
    w.se.state.write(waiterFile('t-x7k2'), { pid: 800, started: 'started-800' });
    expect(await guard(w.hook(), bash())).toEqual({ allow: true });
    expect(w.procs.stopped).toEqual([800]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
    // 居ない pid の印（切れた待つ者が残した物）も消す。
    w.se.state.write(waiterFile('t-x7k2'), { pid: 801, started: 'started-801', transcript: '/t.jsonl' });
    expect(await guard(w.hook(), bash())).toEqual({ allow: true });
    expect(w.se.state.read(waiterFile('t-x7k2'))).toBeUndefined();
  });

  test('subagent の Bash では止めない（メンバーは、手を止めて待っていることがある）。印が無ければ何もしない', async () => {
    const w = await withMembers();
    settleWaiter(w.hook(), bash());
    expect(w.procs.stopped).toEqual([]);
    w.procs.add(800, 1, 'sh');
    w.se.state.write(waiterFile('t-x7k2'), { pid: 800, started: 'started-800' });
    expect(await guard(w.hook(), bash({ agent_id: 'a-1' }))).toEqual({ allow: true });
    expect(w.procs.stopped).toEqual([]);
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 800, started: 'started-800' });
  });
});

describe('待ち直す（hook の timeout の前に。t-569v）', () => {
  const NOW = Date.parse('2026-11-20T12:00:00.000Z');
  const REWAIT_TEXT = ['roster: 待つ命令が 23 時間続いたので、待ち直します（メッセージではありません。届いた物はありません）。', '道具を使わず、命令も打たず、「待ち直します」とだけ返して手を止めてください。'].join('\n');
  const rewaits = (w: W): RewaitLine[] => w.se.state.lines<RewaitLine>(REWAIT_FILE);
  /** 待つ者の印を sh（900）で書いた世界。 */
  async function armed(): Promise<Awaited<ReturnType<typeof withMembers>>> {
    const w = await withMembers();
    w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    return w;
  }
  const since = (NOW - REWAIT_SECONDS * 1000) / 1000;

  test('段: 自分宛てが無ければ、待ち直しの字で woke。記録を 1 行書き、数えを足す（届いた記録には書かない）', async () => {
    const w = await armed();
    expect(await mailRewait(w.hook(), '{"session_id":"s-200"}', 900, since)).toEqual({ code: WAIT_STEP.woke, stderr: REWAIT_TEXT });
    expect(rewaits(w)).toEqual([{ at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', how: 'rewait', n: 1, session: 's-200', pid: 900, started: 'started-900', waited: REWAIT_SECONDS, limit: REWAIT_SECONDS, from: 'default' }]);
    expect(w.se.state.read(rewaitCountFile('t-x7k2'))).toBe(1);
    expect(deliveredLines(w.se)).toEqual([]);
    // 待ち直しで終わる時も、印に終わった時刻を書く（t-569v）。
    expect(w.se.state.read(waiterFile('t-x7k2'))).toEqual({ pid: 900, started: 'started-900', ended: '2026-11-20T12:00:00.000Z' });
  });

  test('段: 自分宛てがあれば、待ち直しでなく、その本文で起こす（数えは消す）', async () => {
    const w = await armed();
    w.se.state.write(rewaitCountFile('t-x7k2'), 2);
    await notify(w.tpm, 't-x7k2', { text: '待ち直しの時に来ていた物' });
    const r = await mailRewait(w.hook(), '{}', 900, since);
    expect(r.code).toBe(WAIT_STEP.woke);
    expect(r.stderr).toContain('【notify】待ち直しの時に来ていた物');
    expect(rewaits(w)).toEqual([]);
    expect(w.se.state.read(rewaitCountFile('t-x7k2'))).toBeUndefined();
  });

  test(`段: 人の入力もメッセージも無いまま ${REWAIT_MAX} 回待ち直したメンバーでは、待ち直さずに armed（「やめた」の行を書く）`, async () => {
    const w = await armed();
    for (let i = 0; i < REWAIT_MAX; i++) expect((await mailRewait(w.hook(), '{}', 900, since)).code).toBe(WAIT_STEP.woke);
    expect(await mailRewait(w.hook(), '{}', 900, since)).toEqual({ code: WAIT_STEP.armed });
    expect(rewaits(w).map(l => `${l.how} ${l.n}`)).toEqual(['rewait 1', 'rewait 2', 'rewait 3', 'stop 3']);
    // 人が入力したら、数え直す。
    await mailPrompt(w.hook(), '{}');
    expect(w.se.state.read(rewaitCountFile('t-x7k2'))).toBeUndefined();
  });

  test('待ち直しの字で起きた時の人の入力の hook は、数えを消さない（Claude Code は、待つ者が起こした字でもこの hook を動かす）', async () => {
    const w = await armed();
    // Claude Code が hook に渡す字（待つ者の stderr を包んだ物。t-569v の merge の後に、手元で見た形）。
    const woken = JSON.stringify({ prompt: `<task-notification>\n<summary>Stop hook feedback</summary>\n</task-notification>\n<system-reminder>\nStop hook blocking error from command "Stop": ${REWAIT_TEXT}\n</system-reminder>` });
    for (let i = 0; i < REWAIT_MAX; i++) {
      expect((await mailRewait(w.hook(), '{}', 900, since)).code).toBe(WAIT_STEP.woke);
      await mailPrompt(w.hook(), woken);
      // 次の待つ者（sh が印を書き直す）。
      w.se.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    }
    expect(await mailRewait(w.hook(), '{}', 900, since)).toEqual({ code: WAIT_STEP.armed });
    expect(rewaits(w).map(l => `${l.how} ${l.n}`)).toEqual(['rewait 1', 'rewait 2', 'rewait 3', 'stop 3']);
    // 人の入力（待ち直しの字でない）なら、数え直す。
    await mailPrompt(w.hook(), JSON.stringify({ prompt: '続けて' }));
    expect(w.se.state.read(rewaitCountFile('t-x7k2'))).toBeUndefined();
  });

  test('段: 印が自分でない・配りの口が応えない時は、見る段と同じに返す（待ち直さない）', async () => {
    const w = await armed();
    expect(await mailRewait(w.hook(), '{}', 901, since)).toEqual({ code: WAIT_STEP.quit });
    expect(await mailRewait(down(w.hook()), '{}', 900, since)).toEqual({ code: WAIT_STEP.retry });
    expect(rewaits(w)).toEqual([]);
  });

  test('限り: 名ごとの file（60 秒より短ければ 60 秒・1 日より古ければ読まない）・環境変数・23 時間の順', async () => {
    const w = await withMembers();
    const ctx = w.hook();
    expect(rewaitLimit(ctx, 't-x7k2')).toEqual({ seconds: REWAIT_SECONDS, from: 'default' });
    expect(rewaitLimit({ ...ctx, env: { ...ctx.env, ROSTER_MAIL_REWAIT_SECONDS: '5' } }, 't-x7k2')).toEqual({ seconds: 5, from: 'env' });
    // 整数にし、上を REWAIT_SECONDS_MAX で抑える（sh は小数を受けない。hook の timeout より後では効かない。review-3 の指摘 2）。
    expect(rewaitLimit({ ...ctx, env: { ...ctx.env, ROSTER_MAIL_REWAIT_SECONDS: '1.5' } }, 't-x7k2')).toEqual({ seconds: 2, from: 'env' });
    expect(rewaitLimit({ ...ctx, env: { ...ctx.env, ROSTER_MAIL_REWAIT_SECONDS: '0.2' } }, 't-x7k2')).toEqual({ seconds: 1, from: 'env' });
    expect(rewaitLimit({ ...ctx, env: { ...ctx.env, ROSTER_MAIL_REWAIT_SECONDS: '90000' } }, 't-x7k2')).toEqual({ seconds: REWAIT_SECONDS_MAX, from: 'env' });
    const file = join(ctx.state.dir, rewaitSecondsFile('t-x7k2'));
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, '120\n');
    utimesSync(file, NOW / 1000, NOW / 1000);
    expect(rewaitLimit({ ...ctx, env: { ...ctx.env, ROSTER_MAIL_REWAIT_SECONDS: '5' } }, 't-x7k2')).toEqual({ seconds: 120, from: 'file' });
    writeFileSync(file, '1\n');
    utimesSync(file, NOW / 1000, NOW / 1000);
    expect(rewaitLimit(ctx, 't-x7k2')).toEqual({ seconds: 60, from: 'file' });
    writeFileSync(file, '200000\n');
    utimesSync(file, NOW / 1000, NOW / 1000);
    expect(rewaitLimit(ctx, 't-x7k2')).toEqual({ seconds: REWAIT_SECONDS_MAX, from: 'file' });
    utimesSync(file, NOW / 1000 - 86_401, NOW / 1000 - 86_401);
    expect(rewaitLimit(ctx, 't-x7k2')).toEqual({ seconds: REWAIT_SECONDS, from: 'default' });
    expect(rewaitLimit(ctx, 't-other')).toEqual({ seconds: REWAIT_SECONDS, from: 'default' });
  });

  test('始めの時刻: sh が渡した時刻から数える。今より先・24 時間より前の時刻は捨てて、今から数える', async () => {
    const w = await withMembers();
    const at = (value: string | undefined): number => waitSince({ ...w.hook(), env: { ...w.hook().env, ROSTER_MAIL_WAIT_SINCE: value } });
    expect(at(undefined)).toBe(NOW);
    expect(at(String(NOW / 1000 - 600))).toBe(NOW - 600_000);
    expect(at(String(NOW / 1000 + 60))).toBe(NOW);
    expect(at(String(NOW / 1000 - 86_400))).toBe(NOW);
    expect(at('x')).toBe(NOW);
  });

  test('Node.js の待つ命令: 何も来ないまま限りを過ぎたら、待ち直しの字で code 2（sh の始めから数える）', async () => {
    const w = await withMembers();
    let clock = NOW;
    const ctx: Context = {
      ...w.hook(),
      env: { ...w.hook().env, ROSTER_MAIL_REWAIT_SECONDS: '120', ROSTER_MAIL_WAIT_SINCE: String(NOW / 1000 - 60) },
      now: () => new Date(clock),
      sleep: (ms) => {
        clock += ms;
        return Promise.resolve();
      },
    };
    const quiet = await patched(ctx, {
      wait: () => {
        clock += 30_000;
        return Promise.resolve([]);
      },
    });
    w.procs.add(4242);
    const r = await mailWait(quiet, '{"session_id":"s-200"}', new AbortController().signal);
    expect(r).toEqual({ code: 2, stderr: REWAIT_TEXT.replace('23 時間', '2 分') });
    expect(rewaits(w)).toMatchObject([{ how: 'rewait', n: 1, pid: 4242, limit: 120, from: 'env' }]);
    // 始めから 2 分（sh の 1 分＋ここの 1 分と少し）で待ち直した。
    expect(clock - NOW).toBeLessThan(120_000);
    expect(clock - NOW).toBeGreaterThanOrEqual(60_000);
  });
});

describe('Codex CLI の待つ者が起こす段（roster mail wait --queue。AI-82）', () => {
  const input = JSON.stringify({ session_id: 'th-1', hook_event_name: 'Stop' });
  /** 積む呼びを控える偽物。failed を返す。 */
  const queueing = (failed?: string): { calls: string[][], queue: (thread: string, text: string) => string | undefined } => {
    const calls: string[][] = [];
    return { calls, queue: (thread, text) => (calls.push([thread, text]), failed) };
  };

  test('渡す字を、hook の入力の会話の id で列に積み、回が始まれば（人の入力の hook が印を書けば）、台帳に書かない', async () => {
    const w = await withMembers();
    // 前の回の印は、積む前に消す（古い印で「始まった」と読まない）。
    await mailPrompt(w.hook(), JSON.stringify({ session_id: 'th-1', prompt: '前の回' }));
    const q = queueing();
    let slept = 0;
    const ctx: Context = {
      ...w.hook(),
      sleep: async () => {
        slept += 1;
        if (slept === 2) await mailPrompt(w.hook(), JSON.stringify({ session_id: 'th-1', prompt: '渡した本文' }));
      },
    };
    expect(await mailQueue(ctx, input, '渡した本文\n', q.queue)).toBe(true);
    expect(q.calls).toEqual([['th-1', '渡した本文\n']]);
    expect(slept).toBe(2);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('30 秒の内に回が始まらなければ、台帳に書いて TPM メンバーに知らせる', async () => {
    const w = await withMembers();
    const q = queueing();
    const s = stopping(w.hook(), 1000);
    expect(await mailQueue(s.ctx, input, '渡した本文', q.queue)).toBe(false);
    expect(s.slept).toHaveLength(30);
    const [incident] = readIncidents(w.tpm);
    expect(incident).toMatchObject({ key: 't-x7k2', source: 'watch', type: 'reliability', tags: [GONE_WAITER_TAG] });
    expect(incident?.text).toBe('Codex CLI のメンバー t-x7k2 を、待つ者が起こせなかった: 会話の列に字を積んだが、30 秒の内に回が始まらなかった（回が長いと立つことがある。字は列に残っている。メンバーが次に動く時に渡る）');
    expect(incident?.unsent).toBeUndefined();
    expect(left(w, 'tpm').map(m => m.text).join('\n')).toContain('待つ者が起こせなかった');
  });

  test('列に積めない（codex queue が落ちた・会話の id が無い）時は、待たずに台帳に書く', async () => {
    const w = await withMembers();
    const q = queueing('thread not found');
    const s = stopping(w.hook(), 1000);
    expect(await mailQueue(s.ctx, input, '渡した本文', q.queue)).toBe(false);
    expect(s.slept).toEqual([]);
    expect(readIncidents(w.tpm)[0]?.text).toContain('会話の列に字を積めなかった（thread not found）。渡す字は、メンバーに渡っていない');
    const none = queueing();
    expect(await mailQueue(w.hook(), '{}', '渡した本文', none.queue)).toBe(false);
    expect(none.calls).toEqual([]);
    expect(readIncidents(w.tpm)[1]?.text).toContain('hook の入力に会話の id（session_id）が無い');
  });

  test('渡す字が空なら、何もしない', async () => {
    const w = await withMembers();
    const q = queueing();
    expect(await mailQueue(w.hook(), input, '\n', q.queue)).toBe(false);
    expect(q.calls).toEqual([]);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('回の印は、人の入力の hook が動くたびに書く', async () => {
    const w = await withMembers();
    expect(w.se.state.read(turnFile('t-x7k2'))).toBeUndefined();
    await mailPrompt(w.hook(), JSON.stringify({ session_id: 'th-1', prompt: 'x' }));
    expect(w.se.state.read(turnFile('t-x7k2'))).toEqual({ at: '2026-11-20T12:00:00.000Z' });
  });
});

describe('待つ者の記録（mail-waiter.jsonl。t-6294）', () => {
  test('配りの口が応えない間は、初めの 1 度と、その後は 10 度ごとに 1 行残す（数を添える）。止める合図での終わりは残さない', async () => {
    const w = await withMembers();
    // 眠りを 60 度数えた所で止める（応えない 1 回に、見張りの間と試し直しの間の 2 度眠る）: 応えない回は 20 度より多い。
    const s = stopping(w.hook(), 60);
    const failing = await patched(s.ctx, { wait: () => Promise.reject(new Error('timeout')) });
    expect(await mailWait(failing, '{"session_id":"s-200"}', s.signal)).toEqual({ code: 0 });
    const lines = waiterLines(w.se);
    expect(lines.slice(0, 3).map(l => [l.why, l.count, l.note])).toEqual([['mailroom-error', 1, 'timeout'], ['mailroom-error', 10, 'timeout'], ['mailroom-error', 20, 'timeout']]);
    expect(lines.every(l => l.why === 'mailroom-error' && (l.count === 1 || (l.count ?? 0) % 10 === 0))).toBe(true);
  });

  test('sh の終わりの記録（--left）: 知っている訳だけを、受け手の名と sh の pid で残す', async () => {
    const w = await withMembers();
    mailWaiterLeft(w.hook(), '{"session_id":"s-200"}', 900, 'claude-gone');
    mailWaiterLeft(w.hook(), '{}', 900, 'mailroom-error', 10);
    mailWaiterLeft(w.hook(), '{}', 900, '知らない訳');
    mailWaiterLeft(w.hook(), '{"agent_id":"a-1"}', 900, 'replaced');
    expect(waiterLines(w.se)).toEqual([
      { at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'claude-gone', pid: 900, session: 's-200' },
      { at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'mailroom-error', pid: 900, count: 10 },
    ]);
  });

  test('hook の命令の誤りも、受け手の名と命令の名で残す', async () => {
    const w = await withMembers();
    mailHookError(w.hook(), 'claim', new Error('壊れた'));
    expect(waiterLines(w.se)).toEqual([{ at: '2026-11-20T12:00:00.000Z', to: 't-x7k2', why: 'hook-error', note: 'roster mail claim: 壊れた' }]);
  });
});
