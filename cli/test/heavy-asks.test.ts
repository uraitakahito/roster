// CPU の割り当ての頼みと、DevOps Engineer メンバーの答えの記録（heavy-asks.jsonl。AI-130 の段 6）。記録は、試験ごとの一時の folder に閉じる。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { heavyHold, heavyPermit } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { ASKS_FILE, openAsk, readAsks, recordAnswer, recordAsk } from '../src/heavy-asks.ts';

const NOW = '2026-12-27T12:00:00.000Z';
const clock = { now: new Date(NOW) };
const at = (minutes: number): Date => new Date(Date.parse(NOW) + minutes * 60_000);

/** 一時の folder に、project（名は engineering）とその状態の folder を作る。base が、記録を置く folder。 */
function setup(role = 'devops-engineer') {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-asks-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'engineering');
  mkdirSync(project);
  clock.now = new Date(NOW);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env: { ROSTER_ROLE: role }, project, now: () => clock.now } as unknown as Context;
  return { ctx, base };
}

const ask = (base: string, id: string, key: string, when: Date, what = 'cargo test を 2 回'): void => recordAsk(base, { id, key, project: 'ai', what, minutes: 30, load1: 12.345 }, when);

describe('頼みを残す', () => {
  test('頼みは、id・時刻・Key・project・何を・長さ・load を 1 行で残す（改行は空白にし、load は小数 2 桁）', () => {
    const { base } = setup();
    ask(base, 'ask-1', 't-x7k2', at(0), 'cargo test\nを 2 回');
    expect(readFileSync(join(base, ASKS_FILE), 'utf8')).toBe(`${JSON.stringify({ type: 'ask', id: 'ask-1', at: NOW, key: 't-x7k2', project: 'ai', what: 'cargo test を 2 回', minutes: 30, load1: 12.35 })}\n`);
  });

  test('読めない行は飛ばして読み、file が無ければ空', () => {
    const { base } = setup();
    expect(readAsks(base)).toEqual({ asks: [], answers: [] });
    ask(base, 'ask-1', 't-x7k2', at(0));
    writeFileSync(join(base, ASKS_FILE), '{ こわれた\n\n{"type":"ほか"}\n', { flag: 'a' });
    ask(base, 'ask-2', 't-x7k2', at(1));
    expect(readAsks(base).asks.map(a => a.id)).toEqual(['ask-1', 'ask-2']);
  });

  test('書けない所でも投げない', () => {
    const { base } = setup();
    writeFileSync(join(base, 'not-a-dir'), '');
    expect(() => {
      ask(join(base, 'not-a-dir'), 'ask-1', 't-x7k2', at(0));
    }).not.toThrow();
    expect(() => {
      recordAnswer(join(base, 'not-a-dir'), { key: 't-x7k2', project: 'engineering', what: 'a', how: 'hold', load1: 1 }, at(0));
    }).not.toThrow();
  });
});

describe('答えを頼みに結ぶ', () => {
  test('その Key の、まだ閉じていない、いちばん古い頼みに結ぶ（ほかの Key の頼み・24 時間より前の頼み・先の時刻の頼みには結ばない）', () => {
    const { base } = setup();
    ask(base, 'old', 't-x7k2', at(-25 * 60));
    ask(base, 'other', 't-aaaa', at(-5));
    expect(openAsk(readAsks(base), 't-x7k2', at(0))).toBeUndefined();
    ask(base, 'first', 't-x7k2', at(-20));
    ask(base, 'second', 't-x7k2', at(-10));
    ask(base, 'future', 't-x7k2', at(10));
    expect(openAsk(readAsks(base), 't-x7k2', at(0))).toBe('first');
    expect(openAsk(readAsks(base), 't-aaaa', at(0))).toBe('other');
  });

  test('置いた・先に置いた・待たせた答えは頼みを閉じ、重なり・軽い割り当ての load の答えは閉じない（後の置き直しが同じ頼みに結ばれる）', () => {
    const { base } = setup();
    ask(base, 'ask-1', 't-x7k2', at(-10));
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'a', how: 'busy', load1: 3, retry: '2026-12-27T12:30:00Z', holding: 1 }, at(0));
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'a', how: 'ahead', load1: 3, permit: { from: '2026-12-27T12:30:00Z', until: '2026-12-27T13:00:00Z' } }, at(1));
    // 閉じた後の答え（割り当てを前へ寄せた置き直しなど）は、頼みに結ばない。
    recordAnswer(base, { key: 't-x7k2', project: 'engineering', what: 'a', how: 'permit', load1: 3, permit: { from: '2026-12-27T12:05:00Z', until: '2026-12-27T12:35:00Z' } }, at(5));
    expect(readAsks(base).answers.map(a => [a.how, a.ask])).toEqual([['busy', 'ask-1'], ['ahead', 'ask-1'], ['permit', undefined]]);
    // 待たせた答えの後の頼み直しは、新しい頼み。
    ask(base, 'ask-2', 't-aaaa', at(6));
    recordAnswer(base, { key: 't-aaaa', project: 'engineering', what: 'b', how: 'hold', load1: 60, retry: '2026-12-27T12:40:00Z' }, at(7));
    ask(base, 'ask-3', 't-aaaa', at(41));
    // 待たせた答えで閉じた頼みには、もう結ばない。
    expect(openAsk(readAsks(base), 't-aaaa', at(42))).toBe('ask-3');
  });
});

describe('同じ Key の頼みが重なった時', () => {
  test('答えの長さと合う頼みを先に選び、合う物が無ければいちばん古い頼み（DevOps Engineer メンバーが古い順に答えると、入れ替わらない）', async () => {
    const { ctx, base } = setup();
    recordAsk(base, { id: 'build', key: 't-x7k2', project: 'ai', what: 'release build', minutes: 20, load1: 3 }, at(-10));
    recordAsk(base, { id: 'tests', key: 't-x7k2', project: 'ai', what: 'vitest を 5 回', minutes: 30, load1: 3 }, at(-5));
    expect(openAsk(readAsks(base), 't-x7k2', at(0), 30)).toBe('tests');
    expect(openAsk(readAsks(base), 't-x7k2', at(0), 45)).toBe('build');
    await heavyPermit(ctx, 't-x7k2', { what: 'release build', minutes: 20 }, () => 3);
    clock.now = at(1);
    await heavyPermit(ctx, 't-x7k2', { what: 'vitest', minutes: 30, start: '2026-12-27T12:21:00Z' }, () => 3);
    expect(readAsks(base).answers.map(a => [a.how, a.ask])).toEqual([['permit', 'build'], ['ahead', 'tests']]);
  });
});

describe('roster heavy permit・hold が答えを残す', () => {
  test('今からの割り当ては permit、先の割り当ては ahead で、置いた割り当ての形と load を残す', async () => {
    const { ctx, base } = setup();
    ask(base, 'ask-1', 't-x7k2', at(-3));
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'vitest を 5 回', minutes: 30, light: true, kind: ['vitest'], runs: '5' }, () => 14.911)).code).toBe(0);
    ask(base, 'ask-2', 't-aaaa', at(-1));
    expect((await heavyPermit(ctx, 't-aaaa', { what: 'e2e', minutes: 20, start: '2026-12-27T12:31:00Z', holdsPushes: true }, () => 14.9)).code).toBe(0);
    expect(readAsks(base).answers).toEqual([
      { type: 'answer', at: NOW, ask: 'ask-1', key: 't-x7k2', project: 'engineering', what: 'vitest を 5 回', minutes: 30, how: 'permit', load1: 14.91, permit: { from: '2026-12-27T12:00:00Z', until: '2026-12-27T12:30:00Z', light: true, kinds: ['vitest'], runs: 5 } },
      { type: 'answer', at: NOW, ask: 'ask-2', key: 't-aaaa', project: 'engineering', what: 'e2e', minutes: 20, how: 'ahead', load1: 14.9, permit: { from: '2026-12-27T12:31:00Z', until: '2026-12-27T12:51:00Z', holdsPushes: true } },
    ]);
  });

  test('重なって置かなかった回は busy（入るいちばん早い始まり・重なる数）、軽い割り当てを重ねる線の上は load で残す', async () => {
    const { ctx, base } = setup();
    await heavyPermit(ctx, 't-x7k2', { what: 'a', minutes: 30 }, () => 3);
    ask(base, 'ask-1', 't-aaaa', at(-1));
    expect((await heavyPermit(ctx, 't-aaaa', { what: 'b', minutes: 10 }, () => 3)).code).not.toBe(0);
    expect(readAsks(base).answers.at(-1)).toEqual({ type: 'answer', at: NOW, ask: 'ask-1', key: 't-aaaa', project: 'engineering', what: 'b', minutes: 10, how: 'busy', load1: 3, retry: expect.stringMatching(/^2026-12-27T12:30:0\dZ$/) as string, holding: 1 });

    const light = setup();
    await heavyPermit(light.ctx, 't-x7k2', { what: 'a', minutes: 30, light: true, kind: ['vitest'] }, () => 3);
    // 始まりの秒が同じ割り当ては重なりの扱いなので、2 つ目は 1 分後に置く。
    clock.now = at(1);
    expect((await heavyPermit(light.ctx, 't-aaaa', { what: 'b', minutes: 10, light: true, kind: ['cargo'] }, () => 25)).code).not.toBe(0);
    expect(readAsks(light.base).answers.at(-1)).toMatchObject({ how: 'load', load1: 25, key: 't-aaaa', holding: 1, retry: '2026-12-27T12:11:00Z' });
    expect(readAsks(light.base).answers.at(-1)).not.toHaveProperty('ask');
  });

  test('roster heavy hold は hold で残す（割り当ての記録には、今までどおり書かない）', () => {
    const { ctx, base } = setup();
    ask(base, 'ask-1', 't-x7k2', at(-2));
    heavyHold(ctx, 't-x7k2', { what: 'e2e を 5 回', until: '2026-12-27T12:40:00Z' }, () => 58.2);
    expect(readAsks(base).answers).toEqual([{ type: 'answer', at: NOW, ask: 'ask-1', key: 't-x7k2', project: 'engineering', what: 'e2e を 5 回', how: 'hold', load1: 58.2, retry: '2026-12-27T12:40:00Z' }]);
    expect(existsSync(join(base, 'load-permits.md'))).toBe(false);
  });

  test('断った命令（DevOps Engineer メンバーでない・形の誤り）は、何も残さない', async () => {
    const { ctx, base } = setup('software-engineer');
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'a', minutes: 30 }, () => 3)).rejects.toThrow();
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'a', until: '2026-12-27T12:40:00Z' }, () => 3)).toThrow();
    expect(existsSync(join(base, ASKS_FILE))).toBe(false);
  });
});
