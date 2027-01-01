// 文言の merge 条件・roster wording allow・roster wording gate（AI-141 の段 5）。
import { describe, expect, test } from 'vitest';
import { wordingAllow, wordingGate } from '../src/commands/wording.ts';
import { addWordingAsk, judgeWording, readGate, readWordingAsks, type WordingAsk } from '../src/wording.ts';
import { world } from './helpers.ts';

const PR = 'https://github.com/uraitakahito/roster/pull/12';
const HEAD = 'a'.repeat(40);
const base: WordingAsk = { n: 1, key: 't-x7k2', url: PR, by: 'SWE', askedAt: '2027-01-02T00:00:00Z', head: HEAD, from: 'main', diff: '/d/1.patch', lines: 3, print: 'p' };

describe('judgeWording', () => {
  test.each<[string, Partial<WordingAsk> | undefined, boolean, RegExp?]>([
    ['依頼が無い', undefined, false, /文言の確認の依頼がありません。roster ask wording --url/],
    ['判定がまだ', {}, false, /#1 の判定がまだです/],
    ['Not assessed', { verdict: 'not-assessed' }, false, /Not assessed/],
    ['Needs changes', { verdict: 'reject' }, false, /Needs changes.*roster ask tpm/],
    ['Needs changes でも allow が在れば通す', { verdict: 'reject', allowed: { by: 'human', at: 'x', note: 'y' } }, true],
    ['判定がまだでも allow が在れば通す', { allowed: { by: 'managing-editor', at: 'x', note: 'y' } }, true],
    ['対象外', { exempt: true }, true],
    ['Approved', { verdict: 'approve' }, true],
    ['Concerns', { verdict: 'concerns' }, true],
    ['Approved でも head が違えば止める', { verdict: 'approve', head: 'b'.repeat(40) }, false, /#1 の後に commit が入った（見た bbbbbbb・今 aaaaaaa）/],
    ['allow でも head が違えば止める', { allowed: { by: 'human', at: 'x', note: 'y' }, head: 'b'.repeat(40) }, false, /commit が入った/],
  ])('%s', (_, ask, ok, why) => {
    const judged = judgeWording(ask === undefined ? [] : [{ ...base, ...ask }], PR, HEAD);
    expect(judged.ok).toBe(ok);
    if (!judged.ok && why !== undefined) expect(judged.why).toMatch(why);
  });

  test('見るのは、その PR のいちばん新しい依頼（前の Approved は効かない）。別の PR の依頼は見ない', () => {
    const asks: WordingAsk[] = [{ ...base, verdict: 'approve' }, { ...base, n: 2 }, { ...base, n: 3, url: 'https://github.com/uraitakahito/roster/pull/13', verdict: 'approve' }];
    const judged = judgeWording(asks, PR, HEAD);
    expect(judged.ok ? '' : judged.why).toMatch(/#2 の判定がまだです/);
  });
});

describe('roster wording allow と roster wording gate', () => {
  const human = (w: ReturnType<typeof world>) => ({ ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: '', ROSTER_ROLE: '' } });
  const editor = (w: ReturnType<typeof world>) => ({ ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: 'managing-editor', ROSTER_ROLE: 'managing-editor' } });
  const member = (w: ReturnType<typeof world>) => ({ ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer' } });

  test('merge 条件は既定で切れている。HUMAN の terminal（--human）か Managing Editor（--note）だけが替えられる', () => {
    const w = world();
    expect(readGate(w.tpm)).toBeUndefined();
    expect(wordingGate(w.tpm, 'show', {})).toEqual(['文言の merge 条件: 切れている（記録が無い。既定）']);
    expect(() => wordingGate(member(w), 'on', { note: 'x' })).toThrow(/--note は、Managing Editor が打ちます/);
    expect(() => wordingGate(w.tpm, 'on', { human: '入れて' })).toThrow(/--human は、HUMAN が自分の terminal で打ちます/);
    expect(() => wordingGate(editor(w), 'on', {})).toThrow(/どちらか 1 つ/);
    expect(() => wordingGate(editor(w), 'on', { note: 'x', human: 'y' })).toThrow(/どちらか 1 つ/);
    wordingGate(human(w), 'on', { human: '文言の merge 条件を入れてください' });
    expect(readGate(w.tpm)).toMatchObject({ on: true, by: 'human', note: '文言の merge 条件を入れてください' });
    wordingGate(editor(w), 'off', { note: 'HUMAN の言葉「一旦切って」' });
    expect(readGate(w.tpm)).toMatchObject({ on: false, by: 'managing-editor' });
    expect(() => wordingGate(editor(w), 'maybe', { note: 'x' })).toThrow(/on・off・show/);
  });

  test('allow は、その PR のいちばん新しい依頼にだけ書ける', () => {
    const w = world();
    addWordingAsk(w.tpm, () => ({ key: 't-x7k2', url: PR, by: 'SWE', head: HEAD, from: 'main', diff: '/d/1.patch', lines: 1, print: 'p', verdict: 'reject' }));
    addWordingAsk(w.tpm, () => ({ key: 't-x7k2', url: PR, by: 'SWE', head: 'b'.repeat(40), from: HEAD, diff: '/d/2.patch', lines: 1, print: 'q' }));
    expect(() => wordingAllow(editor(w), 1, { note: 'x' })).toThrow(/同じ PR の依頼 #2 があります/);
    expect(() => wordingAllow(member(w), 2, { note: 'x' })).toThrow(/Managing Editor が打ちます/);
    expect(() => wordingAllow(editor(w), 9, { note: 'x' })).toThrow(/#9 がありません/);
    expect(wordingAllow(human(w), 2, { human: '急ぎなので通して' })[0]).toMatch(/^通した: 依頼 #2/);
    expect(readWordingAsks(w.tpm)[1]?.allowed).toMatchObject({ by: 'human', note: '急ぎなので通して' });
    expect(judgeWording(readWordingAsks(w.tpm), PR, 'b'.repeat(40)).ok).toBe(true);
  });
});
