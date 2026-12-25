import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { mailPrompt, tidyMail } from '../src/commands/mail.ts';
import { messageRecordsSettled } from '../src/commands/message-record.ts';
import { collect } from '../src/commands/timeline.ts';
import type { Sent } from '../src/commands/messages.ts';
import { otherTpmAsk, otherTpmList, otherTpmNotify, otherTpmSwitch, OTHER_TPM_LIMIT, outerQuotes } from '../src/commands/other-tpm.ts';
import { hello } from '../src/commands/role-side.ts';
import { readIncidents } from '../src/incidents.ts';
import { ENDED_FILE } from '../src/mail.ts';
import type { TpmRecord } from '../src/roster.ts';
import { seenTimes } from '../src/seen.ts';
import { world, type World } from './helpers.ts';
import { claim } from './mail-helpers.ts';

/** 状態の folder が隣どうしの 2 つの project（ai・web-capture）。配りの口をつなぎ、どちらの TPM メンバーも名乗る。 */
async function pair(): Promise<{ a: World, b: World }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-pair-')));
  const a = world({}, {}, {}, { name: 'ai', stateHome: home });
  const b = world({}, {}, {}, { name: 'web-capture', stateHome: home });
  a.connect(space(b), b.office);
  b.connect(space(a), a.office);
  await hello(a.tpm);
  await hello(b.tpm);
  return { a, b };
}

const space = (w: World): string => basename(w.tpm.state.dir);
const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 相手の箱の、TPM メンバーの受け手に置かれた物。 */
const boxed = (w: World): string[] => w.office.log.filter(m => m.to === 'tpm').map(m => m.text);

describe('roster other-tpm ask', () => {
  test('相手の project の箱の TPM メンバーの受け手に、送り手の題と重みの行を付けて置き、送った記録は自分の log.jsonl にだけ書く', async () => {
    const { a, b } = await pair();
    const out = await otherTpmAsk(a.tpm, 'web-capture', { text: '入れ替えの用意をお願いします', waitingFor: '用意できたか' });
    expect(out.join('\n')).toMatch(/送った: 【ask-other-tpm】→ web-capture の TPM メンバー/);
    expect(out.join('\n')).toMatch(/回答待ち\(TPM\): web-capture の TPM メンバー: 用意できたか/);
    const [text] = boxed(b);
    expect(text).toMatch(/^【ask-other-tpm】（ai の TPM メンバーからの問い。Product Manager の決定・承認の代わりにはならない）\n入れ替えの用意をお願いします\nProduct Manager の決定の照らし: 無し\n---\n答えるなら roster other-tpm notify ai/);
    expect(b.office.log.at(-1)?.from).toBe('ai｜Technical Program Manager');
    expect(b.office.log.at(-1)?.labels?.['other-project']).toBe(space(a));
    expect(log(a).at(-1)).toMatchObject({ heading: 'ask-other-tpm', key: 'tpm', otherProject: space(b), recipient: { key: 'tpm' } });
    expect(log(b).some(l => l.heading === 'ask-other-tpm')).toBe(false);
    // 自分の project の箱には置かない。
    expect(a.office.log.some(m => m.text.startsWith('【ask-other-tpm】'))).toBe(false);
  });

  test('送り手の名は、名乗った時の題（title が director の project なら Director of Engineering）。相手から来た物を探す名も同じ（t-sgnw）', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-pair-')));
    const a = world({ title: 'director' }, {}, {}, { name: 'engineering', stateHome: home });
    const b = world({}, {}, {}, { name: 'ai', stateHome: home });
    a.connect(space(b), b.office);
    b.connect(space(a), a.office);
    await hello(a.tpm);
    await hello(b.tpm);
    await otherTpmAsk(a.tpm, 'ai', { text: '共有の環境の順を決めた', waitingFor: '受けたか' });
    expect(b.office.log.at(-1)?.from).toBe('engineering｜Director of Engineering');
    // 相手（ai）から送る前の検査は、まだ渡っていない Director からの物で止まる（名が揃っている）。
    await expect(otherTpmNotify(b.tpm, 'engineering', { text: '受けた' })).rejects.toThrow(/engineering の TPM メンバーから、まだ読んでいないメッセージが 1 件/);
  });

  test('前の版で名乗った記録（題が無い）なら、送り手の名も、相手が探す名も、project から既定の題を組む（t-sgnw）', async () => {
    const { a, b } = await pair();
    const old: TpmRecord = { ...a.tpm.state.read<TpmRecord>('tpm.jsonc')! };
    delete old.title;
    a.tpm.state.write('tpm.jsonc', old);
    await otherTpmAsk(a.tpm, 'web-capture', { text: '前の版の記録から', waitingFor: '受けたか' });
    expect(b.office.log.at(-1)?.from).toBe('ai｜Technical Program Manager');
    // 相手（web-capture）の送る前の検査も、a の記録の既定の題で、まだ渡っていない物を見る。
    await expect(otherTpmNotify(b.tpm, 'ai', { text: '受けた' })).rejects.toThrow(/ai の TPM メンバーから、まだ読んでいないメッセージが 1 件/);
  });

  test('置き場の記録には、宛先の project（toProject。相手の状態の folder の名）を写す。答えの【notify-other-tpm】も同じ', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '用意の頼み', waitingFor: '用意' });
    await messageRecordsSettled();
    const ask = log(a).at(-1);
    expect(a.store.messages.get(`${space(a)}/${ask?.id ?? ''}`)).toMatchObject({ heading: 'ask-other-tpm', to: 'tpm', toProject: space(b) });
    await otherTpmNotify(b.tpm, 'ai', { text: '用意できた' }).catch(() => undefined);
    await otherTpmNotify(b.tpm, 'ai', { text: '用意できた' });
    await messageRecordsSettled();
    const answer = log(b).at(-1);
    expect(b.store.messages.get(`${space(b)}/${answer?.id ?? ''}`)).toMatchObject({ heading: 'notify-other-tpm', replyTo: ask?.id, toProject: space(a) });
  });

  test('--key を付ければ、その Key で書く', async () => {
    const { a } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: '答え', key: 't-77wz' });
    expect(log(a).at(-1)?.key).toBe('t-77wz');
  });

  test('メンバーの session・名乗っていない相手・今の版で名乗っていない相手・自分の project は断る', async () => {
    const { a, b } = await pair();
    await expect(otherTpmAsk(a.role('t-x', 'file:x'), 'web-capture', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/TPM メンバーの命令です/);
    await expect(otherTpmAsk(a.tpm, 'nowhere', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/見つかりません/);
    await expect(otherTpmAsk(a.tpm, 'ai', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/自分の project です/);
    const record = b.tpm.state.read<TpmRecord>('tpm.jsonc');
    b.tpm.state.write('tpm.jsonc', { address: record?.address ?? '' });
    await expect(otherTpmAsk(a.tpm, 'web-capture', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/今の版の roster で名乗っていません/);
    expect(boxed(b)).toEqual([]);
  });

  test('本文に照らしの行と紛れる字（「照らし」の後ろの : か ：）があれば断る', async () => {
    const { a, b } = await pair();
    for (const text of ['照らした: 答え済み', '照らしました：PM が決めた', '決定の照らし:無し', '照らした : 空白', '照 らした: 空白', '照\u200Bらした: ゼロ幅', '照らした＜:＞'.replace('＜:＞', '︓')]) {
      await expect(otherTpmAsk(a.tpm, 'web-capture', { text, waitingFor: 'y' })).rejects.toThrow(/照らしの行は命令が足す/);
    }
    expect(boxed(b)).toEqual([]);
  });
});

describe('Product Manager の決定の照らし', () => {
  /** a の送った記録に【answer】を 1 行足し、その id を返す。 */
  const answered = (w: World, text: string): string => {
    const id = `answer-${String(log(w).length)}`;
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T11:00:00.000Z', key: 't-1', heading: 'answer', from: 'Technical Program Manager', to: 'file:x', text: `【answer】${text}`, id } satisfies Sent);
    return id;
  };

  test('【answer】の「」1 つの中とまるごと合えば、原文と照らした行を足す。短い決定も通る', async () => {
    const { a, b } = await pair();
    const id = answered(a, 'Product Manager（12-24、原文）:「お勧めで」');
    await otherTpmNotify(a.tpm, 'web-capture', { text: '版上げは今夜', ceoAnswer: id, ceoQuote: 'お勧めで' });
    expect(boxed(b).at(-1)).toMatch(new RegExp(`版上げは今夜\\n「お勧めで」\\n照らした: 送り手の TPM メンバーの記録と合う（【answer】${id}・`));
  });

  test('部分の一致・違う id・片方だけは断る', async () => {
    const { a, b } = await pair();
    const id = answered(a, '「お勧めで」');
    await expect(otherTpmNotify(a.tpm, 'web-capture', { text: 'x', ceoAnswer: id, ceoQuote: 'お勧め' })).rejects.toThrow(/まるごと合いません/);
    await expect(otherTpmNotify(a.tpm, 'web-capture', { text: 'x', ceoAnswer: 'nope', ceoQuote: 'お勧めで' })).rejects.toThrow(/【answer】ではありません/);
    await expect(otherTpmNotify(a.tpm, 'web-capture', { text: 'x', ceoAnswer: id })).rejects.toThrow(/一緒に書いて/);
    expect(boxed(b)).toEqual([]);
  });

  test('「」の中の「」は、外の組で読む', () => {
    expect(outerQuotes('A「B「C」D」E「F」')).toEqual(['B「C」D', 'F']);
  });
});

describe('roster other-tpm notify の返事の先と回り続けの止め', () => {
  test('相手から来た、まだ答えていない問いが 1 つなら、それを返事の先にする。答えは 1 通まで', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '用意の頼み', waitingFor: '用意' });
    const ask = log(a).at(-1);
    b.printed.length = 0;
    // 送る前の検査が、相手の TPM メンバーから来てまだ渡っていない物で 1 度止まる（名乗りの無い session なので本文を出す）。
    await expect(otherTpmNotify(b.tpm, 'ai', { text: '用意できた' })).rejects.toThrow(/ai の TPM メンバーから、まだ読んでいないメッセージが 1 件/);
    const out = await otherTpmNotify(b.tpm, 'ai', { text: '用意できた' });
    expect(out.join('\n')).toMatch(new RegExp(`返事の先: ai の TPM メンバーの【ask-other-tpm】${ask?.id ?? ''}`));
    expect(log(b).at(-1)).toMatchObject({ heading: 'notify-other-tpm', replyTo: ask?.id, otherProject: space(a) });
    expect(a.office.log.at(-1)?.replyTo).toBe(ask?.id);
    // 2 度目の答えは断る。
    b.pass(31_000);
    await expect(otherTpmNotify(b.tpm, 'ai', { text: 'もう 1 つ', replyTo: ask?.id ?? '' })).rejects.toThrow(/もう答えています/);
    // 名指さなければ、答えていない問いが無いので、知らせになる。
    await otherTpmNotify(b.tpm, 'ai', { text: '済んだ' });
    expect(log(b).at(-1)).toMatchObject({ noReply: true });
  });

  test('知らせ・自分の送った物には返せない', async () => {
    const { a, b } = await pair();
    await otherTpmNotify(a.tpm, 'web-capture', { text: '知らせ', noReply: true });
    const notice = log(a).at(-1);
    await otherTpmNotify(b.tpm, 'ai', { text: '読んだ', noReply: true }).catch(() => undefined);
    await expect(otherTpmNotify(b.tpm, 'ai', { text: '返す', replyTo: notice?.id ?? '' })).rejects.toThrow(/【ask-other-tpm】ではありません/);
  });

  test('答えていない問いが 2 つなら、止めて並べる', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '問い 1', waitingFor: '1' });
    await otherTpmAsk(a.tpm, 'web-capture', { text: '問い 2', waitingFor: '2' });
    await otherTpmNotify(b.tpm, 'ai', { text: 'x' }).catch(() => undefined);
    await expect(otherTpmNotify(b.tpm, 'ai', { text: '答え' })).rejects.toThrow(/まだ答えていない【ask-other-tpm】が 2 つ/);
  });

  test(`1 時間に ${String(OTHER_TPM_LIMIT)} 通に届けば、断り、両方に止めの印を立て、台帳に書く。戻すのは Product Manager の言葉の on`, async () => {
    const { a, b } = await pair();
    for (let i = 0; i < OTHER_TPM_LIMIT; i++) {
      a.tpm.state.append('log.jsonl', { at: '2026-11-20T11:30:00.000Z', key: 'tpm', heading: 'notify-other-tpm', from: 'ai｜Technical Program Manager', to: 'file:tpm', text: `【notify-other-tpm】${String(i)}`, id: `n${String(i)}`, otherProject: space(b) } satisfies Sent);
    }
    await expect(otherTpmAsk(a.tpm, 'web-capture', { text: 'もう 1 つ', waitingFor: 'x' })).rejects.toThrow(/回り続けを止めるため、2 人の間の送りを止めました/);
    expect(readIncidents(a.tpm).at(-1)).toMatchObject({ type: 'efficiency', tags: ['other-tpm'] });
    // 相手の側からも断られる。
    await expect(otherTpmAsk(b.tpm, 'ai', { text: '問い', waitingFor: 'x' })).rejects.toThrow(/止めてあります.*Product Manager に on を頼んで/);
    expect(otherTpmSwitch(b.tpm, 'ai', true, '戻してください')[0]).toMatch(/戻しました/);
    await otherTpmAsk(b.tpm, 'ai', { text: '問い', waitingFor: 'x' });
    expect(boxed(a).at(-1)).toMatch(/問い/);
  });

  test('list の止めに当たった数は、相手の project の台帳の件も数える', async () => {
    const { a, b } = await pair();
    for (let i = 0; i < OTHER_TPM_LIMIT; i++) {
      b.tpm.state.append('log.jsonl', { at: b.tpm.now().toISOString(), key: 'tpm', heading: 'notify-other-tpm', from: 'x', to: 'file:tpm', text: `【notify-other-tpm】${String(i)}`, id: `b${String(i)}`, otherProject: space(a) } satisfies Sent);
    }
    // 相手（web-capture）の側が止めた。件は相手の project の台帳に入る。
    await expect(otherTpmAsk(b.tpm, 'ai', { text: 'x', waitingFor: 'x' })).rejects.toThrow(/送りを止めました/);
    expect((await otherTpmList(a.tpm, 'web-capture')).join('\n')).toMatch(new RegExp(`${String(OTHER_TPM_LIMIT)} 通の止めに当たった 1`));
  });

  test('相手の roster が新しい名で書いた止めの印（by: ceo・欄 ceo）も、Product Manager の言葉で止めた印に読む（t-pdu8）', async () => {
    const { a, b } = await pair();
    b.tpm.state.write(`other-tpm/off-${space(a)}.jsonc`, { at: '2026-12-25T00:00:00.000Z', by: 'ceo', ceo: '止めて', from: space(b) });
    await expect(otherTpmNotify(a.tpm, 'web-capture', { text: 'x' })).rejects.toThrow(/Product Manager の言葉で止めた: 「止めて」/);
  });

  test('off は両向きを止め、--pm の言葉が要る', async () => {
    const { a, b } = await pair();
    expect(() => otherTpmSwitch(a.tpm, 'web-capture', false, ' ')).toThrow(/Product Manager の言葉/);
    otherTpmSwitch(a.tpm, 'web-capture', false, '一旦止めて');
    await expect(otherTpmNotify(b.tpm, 'ai', { text: 'x' })).rejects.toThrow(/Product Manager の言葉で止めた: 「一旦止めて」/);
  });
});

describe('受けた側の記録', () => {
  test('受けた側の片付けは、相手の物を自分の送った記録に足さない', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x' });
    b.pass(10 * 60_000);
    await tidyMail(b.tpm, { sweep: true });
    expect(log(b).some(l => l.heading === 'ask-other-tpm')).toBe(false);
  });

  test('受けた側で期限が切れた物は、送り直すのは相手と出す', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x' });
    b.pass(73 * 60 * 60_000);
    const lines = (await hello(b.tpm)).filter(l => l.startsWith('期限切れ'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/【ask-other-tpm】ai｜Technical Program Manager → tpm.*相手の TPM メンバーが送った物。送り直すのは相手）$/);
  });

  test('相手の側で届かずに終わった物は、送った側の次の命令と list に出る', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x' });
    const id = log(a).at(-1)?.id ?? '';
    b.tpm.state.append(ENDED_FILE, { at: '2026-11-21T12:00:00.000Z', id, to: 'tpm', how: 'expired' });
    a.pass(31_000);
    // 1 度しか出さない行は、集めたその場で出す（命令が後で止まっても消えない）。ここでは、相手の物がまだ渡っていないので止まる形で見る。
    await otherTpmNotify(b.tpm, 'ai', { text: '先に来る物', noReply: true }).catch(() => undefined);
    await otherTpmNotify(b.tpm, 'ai', { text: '先に来る物', noReply: true });
    a.printed.length = 0;
    await expect(otherTpmNotify(a.tpm, 'web-capture', { text: '知らせ', noReply: true })).rejects.toThrow(/まだ読んでいないメッセージ/);
    expect(a.printed.join('\n')).toMatch(new RegExp(`届かなかった: 【ask-other-tpm】.*id ${id}。届かないまま期限で消えた`));
    // 打ち直しでは出さない（1 度だけ）。list はいつも出す。
    a.printed.length = 0;
    await otherTpmNotify(a.tpm, 'web-capture', { text: '知らせ', noReply: true });
    expect(a.printed.join('\n')).not.toMatch(/届かなかった/);
    expect((await otherTpmList(a.tpm, 'web-capture')).join('\n')).toMatch(/届かなかった/);
  });

  test('list は、答えの無い問いと、Product Manager に上げた数を出す', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '問い', waitingFor: 'x' });
    await otherTpmNotify(b.tpm, 'ai', { text: 'x', noReply: true }).catch(() => undefined);
    await otherTpmNotify(b.tpm, 'ai', { text: '決まらないので上げた', noReply: true, escalated: true });
    const out = (await otherTpmList(a.tpm)).join('\n');
    expect(out).toMatch(/## web-capture/);
    expect(out).toMatch(/答えの無い問い: 1\n- こちらから（相手が答える）/);
    expect(out).toMatch(/Product Manager に上げた 1/);
    expect(out).toMatch(/［Product Manager に上げた］/);
  });
});

describe('記録と時系列（段 3）', () => {
  test('受けた側の届いたの書き足しは、送った側の project の記録に書く。送った側の見た時刻は、受けた側の渡した記録で引く', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x', key: 't-77wz' });
    const ask = log(a).at(-1);
    await messageRecordsSettled();
    b.pass(5_000);
    claim(b, b.tpm, 100);
    await mailPrompt(b.tpm, '{}');
    await messageRecordsSettled();
    expect(b.store.messagePuts.map(r => r.path)).toEqual([`/api/projects/${space(a)}/messages/${ask?.id ?? ''}`]);
    expect(seenTimes(a.tpm, { live: false })(ask ?? { id: '', at: '', to: '' })?.by).toBe('delivered');
  });

  test('送った側の写しが落ちても、受けた側の届いたの書き足しが宛先の project（toProject）を書く', async () => {
    const { a, b } = await pair();
    a.store.messageError = 503;
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x', key: 't-77wz' });
    const ask = log(a).at(-1);
    await messageRecordsSettled();
    expect(a.store.messages.size).toBe(0);
    b.pass(5_000);
    claim(b, b.tpm, 100);
    await mailPrompt(b.tpm, '{}');
    await messageRecordsSettled();
    expect(b.store.messages.get(`${space(a)}/${ask?.id ?? ''}`)).toMatchObject({ heading: 'ask-other-tpm', state: 'delivered', toProject: space(b) });
  });

  test('時系列は、相手から来た行と届いた時刻を並べ、行き違いの印を付けない', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x', key: 't-77wz' });
    // 届く前に、自分の project の TPM メンバーが同じ Key で送った物があっても、行き違いに数えない。
    a.pass(1_000);
    a.tpm.state.append('log.jsonl', { at: a.tpm.now().toISOString(), key: 't-77wz', heading: 'ask-tpm', from: 'SWE', to: 'file:tpm', text: '【ask-tpm】x', id: 'own-1', carrier: 'nats' } satisfies Sent);
    b.pass(5_000);
    claim(b, b.tpm, 100);
    await mailPrompt(b.tpm, '{}');
    b.pass(31_000);
    await otherTpmNotify(b.tpm, 'ai', { text: '答え', key: 't-77wz' });
    const events = collect(a.tpm, 't-77wz');
    const asked = events.find(e => e.what.startsWith('【ask-other-tpm】'));
    expect(asked?.notes.join('\n')).toMatch(/届いた: .*ほかの project（.*web-capture）の TPM メンバーへ/s);
    expect(asked?.notes.some(n => n.startsWith('行き違い'))).toBe(false);
    const answered = events.find(e => e.what.startsWith('【notify-other-tpm】'));
    expect(answered).toMatchObject({ who: 'web-capture｜Technical Program Manager' });
    expect(answered?.member).toBeUndefined();
    expect(answered?.notes.join('\n')).toMatch(/ほかの project（.*web-capture）の TPM メンバーから/);
  });
});

describe('2 つの folder の記録で決まる物', () => {
  test(`${String(OTHER_TPM_LIMIT)} 通の数えは、相手の folder の送った記録も合わせる`, async () => {
    const { a, b } = await pair();
    const half = OTHER_TPM_LIMIT / 2;
    const line = (w: World, other: World, i: number): Sent => ({ at: w.tpm.now().toISOString(), key: 'tpm', heading: 'notify-other-tpm', from: 'x', to: 'file:tpm', text: `【notify-other-tpm】${String(i)}`, id: `${space(w)}-${String(i)}`, otherProject: space(other) });
    for (let i = 0; i < half; i++) a.tpm.state.append('log.jsonl', line(a, b, i));
    for (let i = 0; i < half; i++) b.tpm.state.append('log.jsonl', line(b, a, i));
    await expect(otherTpmAsk(a.tpm, 'web-capture', { text: '問い', waitingFor: 'x' })).rejects.toThrow(new RegExp(`この 1 時間に ${String(OTHER_TPM_LIMIT)} 通`));
  });

  test('送った直後に命令が落ちて log.jsonl に書けなかった物は、送った側の次の命令が相手の箱の記録から足す', async () => {
    const { a, b } = await pair();
    await otherTpmAsk(a.tpm, 'web-capture', { text: '頼み', waitingFor: 'x' });
    const sent = log(a).at(-1);
    // log.jsonl の行が無い（置いた直後に落ちた）形にする。
    rmSync(join(a.tpm.state.dir, 'log.jsonl'));
    a.pass(2 * 60_000);
    const out = (await otherTpmList(a.tpm, 'web-capture')).join('\n');
    expect(out).toMatch(new RegExp(`送った記録の抜けを足した: 【ask-other-tpm】→ web-capture の TPM メンバー（.*id ${sent?.id ?? ''}）`));
    expect(log(a)).toEqual([expect.objectContaining({ id: sent?.id, heading: 'ask-other-tpm', otherProject: space(b), recovered: true })]);
    // 2 度は足さない。
    expect((await otherTpmList(a.tpm, 'web-capture')).join('\n')).not.toMatch(/抜けを足した/);
  });
});
