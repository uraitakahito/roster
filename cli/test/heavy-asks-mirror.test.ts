// CPU の割り当ての頼みと答えの記録（heavy-asks.jsonl）の写しを resource-scheduler へ送る（AI-130 の段 8。heavy-asks-mirror.ts）。
// 記録・印・覚えは、試験ごとの一時の folder に閉じる。サービスは偽の HTTP の handler（socket は使わない）。
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyMirror } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { ASKS_FILE, recordAnswer, recordAsk, takeAsked } from '../src/heavy-asks.ts';
import { ASKS_CHUNK, ASKS_SENT, type AsksEntry, type AsksSend, asksSend, type AsksSent, asksSentBytes, asksSettled, flushAsks } from '../src/heavy-asks-mirror.ts';
import { MIRROR_REFUSED } from '../src/heavy-mirror.ts';
import { MIRROR_OUTBOX, writeMark } from '../src/heavy-outbox.ts';
import { resourceSchedulerClient } from '../src/resource-scheduler.ts';
import { nextHandler, type NextAnswer, type NextSeen } from './next-fake.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const URL = 'http://127.0.0.1:8812';
const at = (minutes: number): Date => new Date(Date.parse(NOW) + minutes * 60_000);
/** 生成した client が送る時刻の字（ミリ秒が 0 なら、秒までで書く）。 */
const wire = (when: Date): string => when.toISOString().replace('.000Z', 'Z');

/** 一時の folder（記録・印・覚えを置く）。 */
function setup(mark = true): string {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-asks-mirror-')));
  if (mark) writeMark(base, { url: URL, since: NOW, by: 'devops' });
  takeAsked();
  return base;
}

const ask = (base: string, id: string, minutes = 0): void => recordAsk(base, { id, key: 't-x7k2', project: 'ai', what: 'cargo test を 2 回', minutes: 30, load1: 12.3 }, at(minutes));

/** 決まった答えを順に返す送りの口（送った物を残す）。答えが尽きたら sent。 */
function scripted(answers: AsksSent[] = []) {
  const sent: AsksEntry[] = [];
  const send: AsksSend = (_url, entry) => {
    sent.push(entry);
    return Promise.resolve(answers.shift() ?? 'sent');
  };
  return { send, sent };
}

/** 偽のサービス（POST /records/asks を受ける）。 */
function service(answer: (seen: NextSeen) => NextAnswer | undefined = () => undefined) {
  const ok: NextAnswer = { status: 200, body: { asksAdded: 0, asksKnown: 0, answersAdded: 0, answersKnown: 0, now: '2026-12-27T12:00:00Z' } };
  const { handler, seen } = nextHandler(s => answer(s) ?? (s.method === 'POST' && s.path === '/records/asks' ? ok : undefined));
  return { send: asksSend(url => resourceSchedulerClient(url, handler)), seen };
}

describe('頼みと答えの写しを送る', () => {
  test('印が無ければ送らず、覚えも書かない', async () => {
    const base = setup(false);
    ask(base, 'ask-00000001');
    const s = scripted();
    expect(await flushAsks(base, s.send)).toEqual({ state: 'off', sent: 0, refused: 0, left: 0 });
    expect(s.sent).toEqual([]);
    expect(existsSync(join(base, ASKS_SENT))).toBe(false);
  });

  test('まだ送っていない行だけを送り、送れた所まで覚える（印の前の行も送る）', async () => {
    const base = setup();
    ask(base, 'ask-00000001', -60);
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'cargo test を 2 回', how: 'ahead', load1: 9, minutes: 30, permit: { from: '2026-12-27T13:00:00Z', until: '2026-12-27T13:30:00Z', light: true, kinds: ['cargo'], runs: 2 } }, at(-50));
    const s = scripted();
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 2, refused: 0, left: 0 });
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]?.asks.map(a => a.id)).toEqual(['ask-00000001']);
    expect(s.sent[0]?.answers.map(a => [a.how, a.ask])).toEqual([['ahead', 'ask-00000001']]);
    const size = readFileSync(join(base, ASKS_FILE)).length;
    expect(asksSentBytes(base)).toBe(size);
    // 送り済みなら、何も送らない。足した行だけを次に送る。
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 0 });
    expect(s.sent).toHaveLength(1);
    ask(base, 'ask-00000002');
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 1 });
    expect(s.sent[1]?.asks.map(a => a.id)).toEqual(['ask-00000002']);
  });

  test('書きかけの行（改行で終わらない行）と読めない行は送らない。読めない行は飛ばして先へ進む', async () => {
    const base = setup();
    ask(base, 'ask-00000001');
    appendFileSync(join(base, ASKS_FILE), '{ こわれた\n{"type":"ほか"}\n');
    ask(base, 'ask-00000002');
    const whole = readFileSync(join(base, ASKS_FILE)).length;
    appendFileSync(join(base, ASKS_FILE), '{"type":"ask","id":"ask-00000003"');
    const s = scripted();
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 2 });
    expect(s.sent[0]?.asks.map(a => a.id)).toEqual(['ask-00000001', 'ask-00000002']);
    expect(asksSentBytes(base)).toBe(whole);
  });

  test('サービスが応えない・直れば通る誤りの時は、覚えを進めない（次に同じ行を送る）', async () => {
    const base = setup();
    ask(base, 'ask-00000001');
    const s = scripted(['down', { kept: '404 resource-scheduler が ImportHandAsks を持たない' }]);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'down', sent: 0 });
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'error', sent: 0, reason: expect.stringMatching(/ImportHandAsks を持たない/) as string });
    expect(asksSentBytes(base)).toBe(0);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 1 });
    expect(s.sent).toHaveLength(3);
  });

  test('形で断られた行は、断られた物の file に残して先へ進む', async () => {
    const base = setup();
    ask(base, 'ask-00000001');
    const s = scripted([{ refused: '400 asks[0]: minutes は 1 以上' }]);
    expect(await flushAsks(base, s.send, undefined, () => new Date(NOW))).toMatchObject({ state: 'done', sent: 0, refused: 1, left: 0 });
    const refused = JSON.parse(readFileSync(join(base, MIRROR_REFUSED), 'utf8').trim()) as { at: string, name: string, reason: string, entry: AsksEntry };
    expect(refused).toMatchObject({ at: NOW, reason: '400 asks[0]: minutes は 1 以上' });
    expect(refused.name).toMatch(/^heavy-asks\.jsonl:0-\d+$/);
    expect(refused.entry.asks[0]?.id).toBe('ask-00000001');
    expect(asksSentBytes(base)).toBe(readFileSync(join(base, ASKS_FILE)).length);
  });

  test('形で断られた塊は、半分に割って送り直し、断られた 1 行だけを残す（良い行は巻き込まない）', async () => {
    const base = setup();
    for (let i = 1; i <= 5; i++) ask(base, `ask-0000000${i}`);
    const sent: string[][] = [];
    // 3 つ目の頼みを含む呼びは、全て断る（サービスと同じ: 1 行でも形が違えば、呼びの全てを断る）。
    const send: AsksSend = (_url, entry) => {
      const ids = entry.asks.map(a => a.id);
      sent.push(ids);
      return Promise.resolve(ids.includes('ask-00000003') ? { refused: '400 形が違う' } : 'sent');
    };
    expect(await flushAsks(base, send, undefined, () => new Date(NOW))).toMatchObject({ state: 'done', sent: 4, refused: 1, left: 0 });
    expect(sent.at(-1)).toEqual(['ask-00000004', 'ask-00000005']);
    const refused = readFileSync(join(base, MIRROR_REFUSED), 'utf8').trim().split('\n').map(l => JSON.parse(l) as { entry: AsksEntry });
    expect(refused.map(r => r.entry.asks.map(a => a.id))).toEqual([['ask-00000003']]);
    expect(asksSentBytes(base)).toBe(readFileSync(join(base, ASKS_FILE)).length);
  });

  test('割って送る途中で応えなくなれば、覚えを進めない（次に塊の頭から送り直す）', async () => {
    const base = setup();
    for (let i = 1; i <= 4; i++) ask(base, `ask-0000000${i}`);
    const s = scripted([{ refused: '400 形が違う' }, 'sent', 'down']);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'down', sent: 2, refused: 0 });
    expect(asksSentBytes(base)).toBe(0);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 4 });
  });

  test('覚えの所が行の頭でない（記録を置き直して、前より長くなった）時も、頭から送り直す', async () => {
    const base = setup();
    ask(base, 'ask-00000001');
    ask(base, 'ask-00000002');
    writeFileSync(join(base, ASKS_SENT), '10\n');
    const s = scripted();
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 2 });
    expect(s.sent[0]?.asks.map(a => a.id)).toEqual(['ask-00000001', 'ask-00000002']);
  });

  test(`行が多い時は ${ASKS_CHUNK} 行ずつ送り、途中で応えなくなれば、送れた所までを覚える`, async () => {
    const base = setup();
    for (let i = 0; i < ASKS_CHUNK + 5; i++) ask(base, `ask-${String(i).padStart(8, '0')}`);
    const s = scripted(['sent', 'down']);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'down', sent: ASKS_CHUNK });
    expect(s.sent.map(e => e.asks.length)).toEqual([ASKS_CHUNK, 5]);
    const cursor = asksSentBytes(base);
    expect(cursor).toBeGreaterThan(0);
    expect(cursor).toBeLessThan(readFileSync(join(base, ASKS_FILE)).length);
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 5 });
  });

  test('記録が覚えより短い（置き直した）時は、頭から送り直す', async () => {
    const base = setup();
    ask(base, 'ask-00000001');
    writeFileSync(join(base, ASKS_SENT), '999999\n');
    const s = scripted();
    expect(await flushAsks(base, s.send)).toMatchObject({ state: 'done', sent: 1 });
  });

  test('生成した client は、POST /records/asks に、時刻と置いた割り当ての形を載せて送る。バージョンの古いサービスの 404 は残す', async () => {
    const base = setup();
    ask(base, '77b5d3c6-8308-4fee-bd25-9294ef7ca429');
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'cargo test を 2 回', how: 'busy', load1: 9, minutes: 30, retry: '2026-12-27T13:00:00Z', holding: 1 }, at(1));
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'cargo test を 2 回', how: 'ahead', load1: 9.5, minutes: 30, permit: { from: '2026-12-27T13:00:00Z', until: '2026-12-27T13:30:00Z', light: true, kinds: ['cargo'], runs: 2, per30: 2 } }, at(2));
    const old = service(() => undefined);
    const none = nextHandler(() => undefined);
    expect(await flushAsks(base, asksSend(url => resourceSchedulerClient(url, none.handler)))).toMatchObject({ state: 'error', reason: expect.stringMatching(/ImportHandAsks を持たない/) as string });
    expect(asksSentBytes(base)).toBe(0);
    expect(await flushAsks(base, old.send)).toMatchObject({ state: 'done', sent: 3 });
    expect(old.seen).toHaveLength(1);
    expect(old.seen[0]).toMatchObject({ method: 'POST', path: '/records/asks' });
    expect(old.seen[0]?.body).toEqual({
      by: 'roster',
      asks: [{ id: '77b5d3c6-8308-4fee-bd25-9294ef7ca429', at: wire(at(0)), key: 't-x7k2', project: 'ai', what: 'cargo test を 2 回', minutes: 30, load1: 12.3 }],
      answers: [
        { at: wire(at(1)), key: 't-x7k2', project: 'engineering', how: 'busy', ask: '77b5d3c6-8308-4fee-bd25-9294ef7ca429', what: 'cargo test を 2 回', load1: 9, minutes: 30, retry: '2026-12-27T13:00:00Z', holding: 1 },
        { at: wire(at(2)), key: 't-x7k2', project: 'engineering', how: 'ahead', ask: '77b5d3c6-8308-4fee-bd25-9294ef7ca429', what: 'cargo test を 2 回', load1: 9.5, minutes: 30, permitFrom: '2026-12-27T13:00:00Z', permitUntil: '2026-12-27T13:30:00Z', light: true, kinds: ['cargo'], runs: 2, per30: 2 },
      ],
    });
  });
});

describe('命令の終わりと roster heavy mirror', () => {
  test('行を足した process は、命令の終わりに送る（足していなければ送らない）', async () => {
    const base = setup();
    const s = scripted();
    await asksSettled(s.send);
    expect(s.sent).toEqual([]);
    ask(base, 'ask-00000001');
    await asksSettled(s.send);
    expect(s.sent).toHaveLength(1);
    await asksSettled(s.send);
    expect(s.sent).toHaveLength(1);
  });

  test('roster heavy mirror は、頼みと答えの写しも送って、数を出す。割り当てと回の控えには並べない', async () => {
    const base = setup();
    const ctx = { state: { dir: join(base, 'project') }, env: { ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' }, project: join(base, 'ai'), now: () => new Date(NOW) } as unknown as Context;
    ask(base, 'ask-00000001');
    expect(existsSync(join(base, MIRROR_OUTBOX))).toBe(false);
    const lines = await heavyMirror(ctx, undefined, {}, () => Promise.resolve('sent'), scripted([{ kept: '404 古い' }]).send);
    expect(lines).toContain('頼みと答えの写し: 送れない（次に送る）（404 古い）。送った 0 行・断られた 0 行・残り ' + String(readFileSync(join(base, ASKS_FILE)).length) + ' byte');
    expect(lines).toContain('今の送り: 控えを送り切った。送った 0 件・断られた 0 件・残り 0 件');
    expect(await heavyMirror(ctx, undefined, {}, () => Promise.resolve('sent'), scripted().send)).toContain('頼みと答えの写し: 終わりまで送った。送った 1 行・断られた 0 行・残り 0 byte');
  });
});
