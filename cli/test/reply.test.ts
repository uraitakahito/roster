// 置き場のページの返事の状態（返事待ち・答えた）: roster ask human が返事待ちにし、roster answer が答えたにする。
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { answer, askHuman, dismiss, reportDone } from '../src/commands/messages.ts';
import { pageList, pagePut, pageReply } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import type { Letter, Mailroom } from '../src/mailroom/types.ts';
import { BRIEF, world, type World } from './helpers.ts';

const BASE = 'http://127.0.0.1:8801';
const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** TPM メンバーが名乗り、t-x7k2 の Software Engineer メンバーを起こして名乗らせた世界。メンバーは確認のページを置ける。 */
async function started() {
  const w: World = world();
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const se: Context = w.role('t-x7k2', 'file:1');
  await hello(se);
  const html = join(w.project, '..', 'confirm-src.html');
  /** 確認のページを置いて、URL を返す。 */
  const confirm = async (title: string): Promise<string> => {
    writeFileSync(html, `<title>${title}</title>`);
    return (await pagePut(se, html, { kind: 'confirm' }))[1]?.replace('URL: ', '') ?? '';
  };
  const project = basename(w.tpm.state.dir);
  /** 置き場に入っているページの返事の状態（番号で）。 */
  const state = (n: number): string => {
    const r = w.store.pages.get(`/${project}/t-x7k2/confirm-${n}.html`)?.record;
    return r?.answered_at !== undefined ? 'answered' : r?.asked_at !== undefined ? 'waiting' : 'none';
  };
  const texts = (address: string): string[] => w.posted(address).map(m => m.text);
  return { w, se, tpm: w.tpm, confirm, state, texts, project };
}

describe('roster ask human と roster answer が、置き場のページの返事の状態を書く', () => {
  test('レビュー待ち・上げた件（待ちの相手が HUMAN でない物）は、answer と --supersede の数に入らない', async () => {
    const s = await started();
    const url = await s.confirm('案を選ぶ');
    const other = await s.confirm('レビューの依頼書のつもり');
    expect(await pageReply(s.tpm, [other], { waiting: true, on: 'review' })).toEqual([`レビュー待ちにした: ${other}`]);
    await askHuman(s.se, { url, items: ['案の選択'], waitingFor: '案の選択' });
    // HUMAN の返事待ちは 1 枚なので、--url が無くても答えられる
    expect(await answer(s.tpm, 't-x7k2', { text: '案 A' })).toEqual(['送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）', `置き場の印: 答えたにした ${url}`]);
    expect(s.state(2)).toBe('waiting');
    expect(await pageList(s.tpm, { reply: 'waiting', on: 'review' })).toHaveLength(1);
    await expect(pageList(s.tpm, { on: 'review' })).rejects.toThrow(/--on は --reply と一緒に/);
    await expect(pageList(s.tpm, { reply: 'waiting', on: 'staff' })).rejects.toThrow(/--on は human/);
  });

  test('ask pm が確認のページを返事待ちにし、answer が答えたにする（--url は要らない）', async () => {
    const s = await started();
    const url = await s.confirm('案を選ぶ');
    expect(s.state(1)).toBe('none');
    expect(await askHuman(s.se, { url, items: ['案の選択'], waitingFor: '案の選択' })).toEqual([
      '送った: 【ask-human】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 返事待ちにした ${url}`,
      '状態: 回答待ち(HUMAN): 案の選択',
    ]);
    expect(s.state(1)).toBe('waiting');
    expect(await pageList(s.tpm, { reply: 'waiting' })).toHaveLength(1);
    expect(await pageList(s.tpm, { reply: 'answered' })).toEqual(['合うページは無い']);

    expect(await answer(s.tpm, 't-x7k2', { text: '案 A' })).toEqual([
      '送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 答えたにした ${url}`,
    ]);
    expect(s.state(1)).toBe('answered');
    expect(await pageList(s.tpm, { reply: 'waiting' })).toEqual(['合うページは無い']);
    await expect(pageList(s.tpm, { reply: 'done' })).rejects.toThrow(/--reply は waiting/);
  });

  test('返事待ちが無い Key への answer は、印に触らずに答えを返す', async () => {
    const s = await started();
    await s.confirm('まだ送っていない確認');
    expect(await answer(s.tpm, 't-x7k2', { text: '進めてよい' })).toEqual(['送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(s.state(1)).toBe('none');
  });

  test('返事待ちが 2 枚ある時、どれへの答えかが無ければ、送る前に止まる。--url でそのページだけ、--all で全て', async () => {
    const s = await started();
    const first = await s.confirm('案を選ぶ');
    const second = await s.confirm('計画の確認');
    await askHuman(s.se, { url: first, items: ['案の選択'], waitingFor: '案' });
    await askHuman(s.se, { url: second, items: ['計画の承認'], waitingFor: '計画' });

    await expect(answer(s.tpm, 't-x7k2', { text: '案 A' })).rejects.toThrow(new RegExp(`返事待ちのページが 2 枚あります。答えは送っていません[\\s\\S]*${first}\\n${second}\\n[\\s\\S]*--url`));
    expect(s.texts('file:1').filter(t => t.startsWith('【answer】'))).toEqual([]);
    expect([s.state(1), s.state(2)]).toEqual(['waiting', 'waiting']);

    expect(await answer(s.tpm, 't-x7k2', { text: '案 A', urls: [first] })).toEqual([
      '送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 答えたにした ${first}`,
    ]);
    expect([s.state(1), s.state(2)]).toEqual(['answered', 'waiting']);
    // 残りが 1 枚になれば、また --url は要らない。
    await answer(s.tpm, 't-x7k2', { text: '計画のとおり' });
    expect(s.state(2)).toBe('answered');

    const third = await s.confirm('3 つ目');
    const fourth = await s.confirm('4 つ目');
    await askHuman(s.se, { url: third, items: ['a'], waitingFor: 'a' });
    await askHuman(s.se, { url: fourth, items: ['b'], waitingFor: 'b' });
    // 2 つ目の確認には、それを返事の先にした短い【answer】が続く（t-xs78。下の describe）。
    expect((await answer(s.tpm, 't-x7k2', { text: 'どちらもお勧めのとおり', all: true })).slice(2)).toEqual([
      `置き場の印: 答えたにした ${third}`,
      `置き場の印: 答えたにした ${fourth}`,
    ]);
    await expect(answer(s.tpm, 't-x7k2', { text: '別の答え', urls: ['https://example.com/x.html'] })).rejects.toThrow(/--url は、置き場の確認のページの URL/);
  });

  test('置き場の外の URL（前の形の確認）では、置き場に頼まず、行も足さない', async () => {
    const s = await started();
    const before = s.w.calls.length;
    expect(await askHuman(s.se, { url: 'https://claude.ai/artifact/c1', items: ['案の選択'], waitingFor: '案の選択' })).toEqual([
      '送った: 【ask-human】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      '状態: 回答待ち(HUMAN): 案の選択',
    ]);
    expect(s.w.calls.length).toBe(before);
  });
});

describe('確認をいくつも答えた時、確認ごとの【ask-human】が閉じる（t-xs78）', () => {
  /** 送った記録の行（読む欄だけ）。 */
  interface Row { id: string, heading: string, replyTo?: string, text: string, to: string }
  const rows = (s: Awaited<ReturnType<typeof started>>): Row[] => s.tpm.state.lines<Row>('log.jsonl');
  /** lightboard と同じ見方の、開いた【ask-human】: どの行の返事の先にもなっていない物。 */
  const openAsks = (all: { id: string, heading: string, replyTo?: string }[]): string[] => {
    const replied = new Set(all.flatMap(l => l.replyTo ?? []));
    return all.filter(l => l.heading === 'ask-human' && !replied.has(l.id)).map(l => l.id);
  };

  test.each(['--all', '--url を 2 つ'])('%s: 答えを載せた【answer】がいちばん古い問いを、短い【answer】が 2 つ目の問いを閉じる。置き場の記録でも閉じる', async (name) => {
    const s = await started();
    const first = await s.confirm('案を選ぶ');
    const second = await s.confirm('札の字');
    await askHuman(s.se, { url: first, items: ['案'], waitingFor: '案' });
    await askHuman(s.se, { url: second, items: ['札'], waitingFor: '札' });
    const [askFirst, askSecond] = rows(s).filter(l => l.heading === 'ask-human').map(l => l.id);

    // --url は、答えたページの順でなく、問いを送った順に閉じる（印はページの順）。
    const marked = name === '--all' ? [first, second] : [second, first];
    const out = await answer(s.tpm, 't-x7k2', { text: 'どちらも案 2', ...(name === '--all' ? { all: true } : { urls: marked }) });
    expect(out).toEqual([
      '送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）',
      '送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）',
      ...marked.map(url => `置き場の印: 答えたにした ${url}`),
    ]);
    const answers = rows(s).filter(l => l.heading === 'answer');
    expect(answers.map(l => l.replyTo)).toEqual([askFirst, askSecond]);
    expect(answers[0]?.text).toBe('【answer】どちらも案 2');
    expect(answers[1]?.text).toBe(`【answer】${second} への HUMAN の答えは、同じ時に送った【answer】（id ${answers[0]?.id ?? ''}）に載せたとおり（確認をまとめて答えた）`);
    expect(s.texts('file:1').filter(t => t.startsWith('【answer】'))).toHaveLength(2);
    expect(openAsks(rows(s))).toEqual([]);
    // lightboard が読む数の元（message-records の送りの記録）でも、2 つとも返事の先に結ばれる。
    await vi.waitFor(() => expect(openAsks([...s.w.store.messages.values()])).toEqual([]));
    expect([s.state(1), s.state(2)]).toEqual(['answered', 'answered']);
  });

  test('短い【answer】の送りで落ちたら、印と写しを済ませてから、閉じていない問いと打ち直し方を並べて止まる', async () => {
    const s = await started();
    const first = await s.confirm('案を選ぶ');
    const second = await s.confirm('札の字');
    await askHuman(s.se, { url: first, items: ['案'], waitingFor: '案' });
    await askHuman(s.se, { url: second, items: ['札'], waitingFor: '札' });
    const [, askSecond] = rows(s).filter(l => l.heading === 'ask-human').map(l => l.id);
    // 2 通目（短い【answer】）だけを、配りの口が落とす。
    const flaky: Context = { ...s.tpm, mailroom: async () => {
      const room = await s.tpm.mailroom();
      return Object.assign(Object.create(room) as Mailroom, {
        put: (letter: Letter) => letter.text.includes('への HUMAN の答えは') ? Promise.reject(new Error('timeout')) : room.put(letter),
      });
    } };
    const error = await answer(flaky, 't-x7k2', { text: 'どちらも案 2', all: true }).then(() => undefined, (e: unknown) => e);
    const [main] = rows(s).filter(l => l.heading === 'answer');
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.split('\n')).toEqual([
      expect.stringMatching(/^答えを載せた【answer】は送りました。確認ごとの問いを閉じる短い【answer】の送りで止まりました（メッセージキューが応えません）。$/),
      '送れた物と済ませた物:',
      '送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 答えたにした ${first}`,
      `置き場の印: 答えたにした ${second}`,
      'まだ閉じていない【ask-human】（1 つ。答えは届いているので、問いを結ぶだけ）:',
      `--- ${second}（id ${askSecond ?? ''}）`,
      `閉じる打ち直し方: 問いごとに roster answer t-x7k2 --url <確認の URL> --reply-to <id> "<確認の URL> への答えは【answer】${main?.id ?? ''} に載せたとおり"`,
    ]);
    expect([s.state(1), s.state(2)]).toEqual(['answered', 'answered']);
    expect(openAsks(rows(s))).toEqual([askSecond]);
  });

  test('1 つだけ答える形と --reply-to の名指しは、今のとおり 1 通', async () => {
    const s = await started();
    const first = await s.confirm('案を選ぶ');
    const second = await s.confirm('札の字');
    await askHuman(s.se, { url: first, items: ['案'], waitingFor: '案' });
    await askHuman(s.se, { url: second, items: ['札'], waitingFor: '札' });
    const [askFirst, askSecond] = rows(s).filter(l => l.heading === 'ask-human').map(l => l.id);
    await answer(s.tpm, 't-x7k2', { text: '案 2', urls: [second] });
    expect(rows(s).filter(l => l.heading === 'answer').map(l => l.replyTo)).toEqual([askSecond]);
    expect(openAsks(rows(s))).toEqual([askFirst]);
    // --reply-to を名指せば、--all でも名指した 1 つだけ。
    const third = await s.confirm('3 つ目');
    await askHuman(s.se, { url: third, items: ['c'], waitingFor: 'c' });
    await answer(s.tpm, 't-x7k2', { text: '全てお勧めのとおり', all: true, replyTo: askFirst ?? '' });
    expect(rows(s).filter(l => l.heading === 'answer').map(l => l.replyTo)).toEqual([askSecond, askFirst]);
  });
});

describe('置き場が止まっていても、メッセージは送る', () => {
  test('止まっている置き場: 印は付けず、ask pm も answer も dismiss も通る', async () => {
    const s = await started();
    const url = await s.confirm('案を選ぶ');
    s.w.store.down = true;
    const out = await askHuman(s.se, { url, items: ['案の選択'], waitingFor: '案の選択' });
    expect(out[1]).toMatch(new RegExp(`^置き場の印: 付けていない（置き場が応えない。[\\s\\S]*roster page reply ${url} --waiting`));
    expect(s.texts('file:tpm').at(-1)).toMatch(/^【ask-human】/);
    expect(await answer(s.tpm, 't-x7k2', { text: '案 A' })).toEqual(['送った: 【answer】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    await expect(pageReply(s.tpm, [url], { waiting: true })).rejects.toThrow(/置き場（.*）が応えません。返事の状態は書いていません。/);
    await reportDone(s.se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    expect(await dismiss(s.tpm, 't-x7k2', { handover: false })).toEqual(['送った: 【dismiss】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });
});

describe('roster page reply と roster dismiss', () => {
  test('TPM メンバーが手で直せる。メンバーからは止まる。旗は 1 つだけ', async () => {
    const s = await started();
    const url = await s.confirm('案を選ぶ');
    expect(await pageReply(s.tpm, [url], { waiting: true })).toEqual([`返事待ちにした: ${url}`]);
    expect(s.state(1)).toBe('waiting');
    expect(await pageReply(s.tpm, [url], { answered: true })).toEqual([`答えたにした: ${url}`]);
    expect(s.state(1)).toBe('answered');

    await expect(pageReply({ ...s.se, env: { ...s.se.env, ROSTER_ROLE: 'software-engineer' } }, [url], { waiting: true })).rejects.toThrow(/TPM メンバーだけ/);
    await expect(pageReply(s.tpm, [url], {})).rejects.toThrow(/どちらか 1 つ/);
    await expect(pageReply(s.tpm, [url], { waiting: true, answered: true })).rejects.toThrow(/どちらか 1 つ/);
    await expect(pageReply(s.tpm, [], { waiting: true })).rejects.toThrow(/URL を 1 つ以上/);
    await expect(pageReply(s.tpm, [url, `${BASE}/`], { waiting: true })).rejects.toThrow(/ページの URL ではありません/);
    expect(s.state(1)).toBe('answered');
    await expect(pageReply(s.tpm, [`${BASE}/${s.project}/t-x7k2/confirm-9.html`], { waiting: true })).rejects.toThrow(/置き場にありません/);
  });

  test('dismiss は、返事待ちのまま残るページを知らせる（止めない）', async () => {
    const s = await started();
    const url = await s.confirm('案を選ぶ');
    await askHuman(s.se, { url, items: ['案の選択'], waitingFor: '案' });
    await reportDone(s.se, { kind: 'proposal', summary: '3 案', remaining: 'なし', decisions: '案の選択', points: [] });
    expect(await dismiss(s.tpm, 't-x7k2', { handover: false })).toEqual([
      '送った: 【dismiss】→ file:1（相手の手が空いた時に届く。送り直さない）',
      '置き場に、t-x7k2 の返事待ちのページが 1 枚残っています:',
      url,
      'もう答えが要らなければ、roster page reply <URL>… --answered で印を外す',
    ]);
  });
});

describe('roster ask human --supersede: 置き換えた古い確認の印を外す', () => {
  test('新しい確認を返事待ちにし、名指した古い確認を答えたにする。置き換えはメッセージ（log）にも載る', async () => {
    const s = await started();
    const old = await s.confirm('plan-9 で進むか');
    const other = await s.confirm('名の言葉づかい');
    const next = await s.confirm('plan-10 で進むか');
    await askHuman(s.se, { url: old, items: ['plan-9 で進むか'], waitingFor: 'a' });
    await askHuman(s.se, { url: other, items: ['名'], waitingFor: 'b' });

    expect(await askHuman(s.se, { url: next, items: ['plan-10 で進むか'], waitingFor: '進むか', supersede: [old] })).toEqual([
      '送った: 【ask-human】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 返事待ちにした ${next}`,
      `置き場の印: 置き換えたので返事待ちを外した ${old}`,
      '状態: 回答待ち(HUMAN): 進むか',
    ]);
    // 名指さなかった確認は、同じ Key でも返事待ちのまま。
    expect([s.state(1), s.state(2), s.state(3)]).toEqual(['answered', 'waiting', 'waiting']);
    expect(s.texts('file:tpm').at(-1)).toBe(`【ask-human】${next} 項目: (1) plan-10 で進むか 置き換える確認: ${old}`);
    const logged = s.w.tpm.state.lines<{ heading: string, text: string }>('log.jsonl').findLast(l => l.heading === 'ask-human');
    expect(logged?.text).toContain(`置き換える確認: ${old}`);
  });

  test('別の Key・答え済み・返事を求めていない・置き場の外・送る確認そのものは、送る前に断る', async () => {
    const s = await started();
    const old = await s.confirm('古い');
    const notAsked = await s.confirm('送っていない');
    const next = await s.confirm('新しい');
    await askHuman(s.se, { url: old, items: ['a'], waitingFor: 'a' });
    await answer(s.tpm, 't-x7k2', { text: '答え' });
    const sent = s.texts('file:tpm').length;
    const ask = (supersede: string[]) => askHuman(s.se, { url: next, items: ['b'], waitingFor: 'b', supersede });

    await expect(ask([`${BASE}/${s.project}/t-other/confirm-1.html`])).rejects.toThrow(/t-x7k2 の確認だけを置き換えられます[\s\S]*t-other/);
    await expect(ask([old])).rejects.toThrow(/返事待ちではありません[\s\S]*confirm-1\.html/);
    await expect(ask([notAsked])).rejects.toThrow(/返事待ちではありません[\s\S]*confirm-2\.html/);
    await expect(ask(['https://example.com/x.html'])).rejects.toThrow(/置き場の確認のページの URL/);
    await expect(ask([next])).rejects.toThrow(/送る確認そのもの/);
    // どれも送っていない・印も変えていない。
    expect(s.texts('file:tpm')).toHaveLength(sent);
    expect([s.state(1), s.state(2), s.state(3)]).toEqual(['answered', 'none', 'none']);
  });

  test('止まっている置き場では、返事待ちかを確かめられないので断らず、外せなかったことと直し方を出す', async () => {
    const s = await started();
    const old = await s.confirm('古い');
    const next = await s.confirm('新しい');
    await askHuman(s.se, { url: old, items: ['a'], waitingFor: 'a' });
    s.w.store.down = true;
    const out = await askHuman(s.se, { url: next, items: ['b'], waitingFor: 'b', supersede: [old] });
    expect(out[0]).toBe('送った: 【ask-human】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    expect(out[2]).toMatch(new RegExp(`^置き場の印: 付けていない（置き場が応えない。[\\s\\S]*roster page reply ${old} --answered`));
  });
});
