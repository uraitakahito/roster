// 組織の TPM どうしの道の、CEO の決定の照らし（--ceo-answer・--ceo-quote）。
// 仲間の道 roster other-tpm は外した（t-wr54。組織の中の TPM どうしは Director を通す）ので、Director との道（roster instruct）で見る。
// Director との道のほかの決まり（見出し・返事の組・止め・取り次ぎ）は director.test.ts が見る。
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { Sent } from '../src/commands/messages.ts';
import { instruct, outerQuotes } from '../src/commands/other-tpm.ts';
import { hello } from '../src/commands/role-side.ts';
import { world, type World } from './helpers.ts';

/** engineering（org。Director）と ai（director: engineering）。配りの口をつなぎ、どちらも名乗る。 */
async function org(): Promise<{ eng: World, ai: World }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-pair-')));
  const eng = world({ org: true }, {}, {}, { name: 'engineering', stateHome: home });
  const ai = world({ director: 'engineering' }, {}, {}, { name: 'ai', stateHome: home });
  eng.connect(space(ai), ai.office);
  ai.connect(space(eng), eng.office);
  await hello(eng.tpm);
  await hello(ai.tpm);
  return { eng, ai };
}

const space = (w: World): string => basename(w.tpm.state.dir);
const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 箱の、TPM メンバーの受け手に置かれた物。 */
const boxed = (w: World): string[] => w.office.log.filter(m => m.to === 'tpm').map(m => m.text);

describe('CEO の決定の照らし', () => {
  /** w の送った記録に【answer】を 1 行足し、その id を返す。 */
  const answered = (w: World, text: string): string => {
    const id = `answer-${String(log(w).length)}`;
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T11:00:00.000Z', key: 't-1', heading: 'answer', from: 'Technical Program Manager', to: 'file:x', text: `【answer】${text}`, id } satisfies Sent);
    return id;
  };

  test('【answer】の「」1 つの中とまるごと合えば、原文と照らした行を足す。短い決定も通る', async () => {
    const { eng, ai } = await org();
    const id = answered(eng, 'CEO（12-24、原文）:「お勧めで」');
    await instruct(eng.tpm, 'ai', { text: '版上げは今夜', ceoAnswer: id, ceoQuote: 'お勧めで', noReply: true });
    expect(boxed(ai).at(-1)).toMatch(new RegExp(`版上げは今夜\\n「お勧めで」\\n照らした: 送り手の TPM メンバーの記録と合う（【answer】${id}・`));
  });

  test('部分の一致・違う id・片方だけは断る', async () => {
    const { eng, ai } = await org();
    const id = answered(eng, '「お勧めで」');
    await expect(instruct(eng.tpm, 'ai', { text: 'x', ceoAnswer: id, ceoQuote: 'お勧め', noReply: true })).rejects.toThrow(/まるごと合いません/);
    await expect(instruct(eng.tpm, 'ai', { text: 'x', ceoAnswer: 'nope', ceoQuote: 'お勧めで', noReply: true })).rejects.toThrow(/【answer】ではありません/);
    await expect(instruct(eng.tpm, 'ai', { text: 'x', ceoAnswer: id, noReply: true })).rejects.toThrow(/一緒に書いて/);
    expect(boxed(ai)).toEqual([]);
  });

  test('「」の中の「」は、外の組で読む', () => {
    expect(outerQuotes('A「B「C」D」E「F」')).toEqual(['B「C」D', 'F']);
  });
});
