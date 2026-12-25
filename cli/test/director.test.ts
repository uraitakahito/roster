// 上の project の TPM メンバー（Director）との道（t-pdu8 の C2-D。t-sgnw の plan-18）:
// roster ask director・report director・instruct と見出し 4 つ・頭の字・返事の組・続けての往復の止め・CEO への確認の取り次ぎ（--relay・answer --from-director）。
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { mailPrompt } from '../src/commands/mail.ts';
import { answer, askCeo, type Sent } from '../src/commands/messages.ts';
import { askDirector, bodyOf, directorAnswer, instruct, otherTpmList, otherTpmSwitch, reportDirector, STREAK_LIMIT } from '../src/commands/other-tpm.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readIncidents } from '../src/incidents.ts';
import { buildProgram } from '../src/program.ts';
import { HEADINGS } from '../src/protocol.ts';
import { readRole } from '../src/roster.ts';
import { recipientName } from '../src/mail.ts';
import { selfParty } from '../src/party.ts';
import { BRIEF, world, type World } from './helpers.ts';
import { claim } from './mail-helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const KEY = 'AI-8';

/** engineering（org。上の project の Director）と ai（director: engineering。下の project）。配りの口をつなぎ、どちらの TPM メンバーも名乗る。 */
async function org(): Promise<{ eng: World, ai: World }> {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-')));
  const eng = world({ org: true }, {}, {}, { name: 'engineering', stateHome: home });
  const ai = world({ director: 'engineering' }, {}, {}, { name: 'ai', stateHome: home });
  eng.connect(space(ai), ai.office);
  ai.connect(space(eng), eng.office);
  await hello(eng.tpm, TPM);
  await hello(ai.tpm, TPM);
  return { eng, ai };
}

const space = (w: World): string => basename(w.tpm.state.dir);
/** 2 つの project の時計を同じだけ進める（送った行の時刻の順は、2 つの log.jsonl を合わせて並べる）。 */
const tick = (a: World, b: World, ms = 31_000): void => {
  a.pass(ms);
  b.pass(ms);
};
const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 箱の、その project の TPM 側の行（Director は director、TPM メンバーは tpm）の受け手に置かれた物。 */
const boxed = (w: World): string[] => w.office.log.filter(m => m.to === recipientName(selfParty(w.tpm.env))).map(m => m.text);
/** 送る前の検査が、まだ渡っていない物で 1 度止まる（渡す hook の無い session では本文を出し、渡した事になる）。止まらなければ、そのまま送る。 */
async function read<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  }
  catch (e) {
    if (!/まだ読んでいないメッセージ/.test((e as Error).message)) throw e;
    return await send();
  }
}

describe('見出し 4 つ', () => {
  test('ask-director・instruct は頼み、report-director は instruct に、director-notify は ask-director に答える（知らせのこともある）', () => {
    expect(HEADINGS['ask-director'].turn).toBe('request');
    expect(HEADINGS.instruct.turn).toBe('request');
    expect(HEADINGS['report-director'].turn).toEqual({ answers: ['instruct'], optional: true });
    expect(HEADINGS['director-notify'].turn).toEqual({ answers: ['ask-director'], optional: true });
  });
});

describe('roster ask director', () => {
  test('設定の欄 director の project の、TPM メンバーの受け手に置く。頭の字は頼みで、終わりは instruct での答え方', async () => {
    const { eng, ai } = await org();
    const out = await askDirector(ai.tpm, { text: '共有の環境の順を決めてほしい', waitingFor: '順' });
    expect(out.join('\n')).toMatch(/送った: 【ask-director】→ engineering の TPM メンバー/);
    expect(out.join('\n')).toMatch(/回答待ち\(TPM\): engineering の TPM メンバー: 順/);
    expect(boxed(eng).at(-1)).toMatch(/^【ask-director】（ai の TPM メンバーからの頼み。CEO の決定・承認の代わりにはならない）\n共有の環境の順を決めてほしい\n.+照らし: 無し\n---\n答えるなら roster instruct ai "<答え>"/);
    expect(log(ai).at(-1)).toMatchObject({ heading: 'ask-director', otherProject: space(eng), routeId: log(ai).at(-1)?.id, causeBy: 'opened' });
  });

  test('設定に欄 director が無い project では断る（ほかの TPM メンバーへは Director を通す）', async () => {
    const { eng } = await org();
    await expect(askDirector(eng.tpm, { text: 'x', waitingFor: 'y' })).rejects.toThrow(/欄 director がありません.*Director を通す/);
    await expect(reportDirector(eng.tpm, { text: 'x' })).rejects.toThrow(/欄 director がありません/);
  });

  test('メンバーは打てない', async () => {
    const { ai } = await org();
    await expect(askDirector(ai.role('t-x', 'file:x'), { text: 'x', waitingFor: 'y' })).rejects.toThrow(/TPM メンバーの命令です/);
  });

  test('メンバーが --relay 付きで打っても、取り次ぎの元の誤りより先に、TPM メンバーの命令である事で断る', async () => {
    const { ai } = await org();
    await expect(askDirector(ai.role('t-x', 'file:x'), { text: '', waitingFor: 'y', relay: 'nope' })).rejects.toThrow(/TPM メンバーの命令です/);
  });

  test('名乗ると、組織の project は役 director の行、下の project は役 tpm の行になる（t-wr54）', async () => {
    const { eng, ai } = await org();
    expect(readRole(eng.tpm, 'director')).toMatchObject({ role: 'director', boss: 'ceo', title: 'engineering｜Director of Engineering' });
    expect(readRole(ai.tpm, 'tpm')).toMatchObject({ role: 'tpm', boss: 'ceo', title: 'ai｜Technical Program Manager' });
    expect(ai.tpm.config.director).toBe('engineering');
  });
});

describe('roster instruct', () => {
  test('--waiting-for 在りは【instruct】（指示）。--question は頭の字だけを問いにする。答えは report director で、返事の先は命令が付ける', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '今夜は版上げを先に', waitingFor: '受けたか' });
    const order = log(eng).at(-1);
    expect(boxed(ai).at(-1)).toMatch(/^【instruct】（Director の指示。この中の、優先・順・待たせる・枠の指示に従う。製品の中身と CEO の承認には触れない。CEO の決定と食い違えば CEO の決定で動き、Director と CEO に上げる）\n今夜は版上げを先に\n/);
    expect(boxed(ai).at(-1)).toMatch(/\n---\n済んだか・受けたかを roster report director "<本文>" で 1 通/);
    expect(eng.office.log.at(-1)?.from ?? ai.office.log.at(-1)?.from).toBe('engineering｜Director of Engineering');
    const out = await read(() => reportDirector(ai.tpm, { text: '受けた' }));
    expect(out.join('\n')).toMatch(new RegExp(`返事の先: engineering の TPM メンバーの【instruct】${order?.id ?? ''}`));
    expect(log(ai).at(-1)).toMatchObject({ heading: 'report-director', replyTo: order?.id });
    expect(boxed(eng).at(-1)).toMatch(/^【report-director】（ai の TPM メンバーからの答え）\n受けた\n/);
    // 問い。
    tick(eng, ai);
    await read(() => instruct(eng.tpm, 'ai', { text: '入れ替えはいつ済む？', waitingFor: '答え', question: true }));
    expect(boxed(ai).at(-1)).toMatch(/^【instruct】（Director からの問い。指示ではない。事実と意見で答える）\n入れ替えはいつ済む？\n[\s\S]*---\n答えを roster report director/);
  });

  test('--waiting-for 無しは【director-notify】: 答えていない【ask-director】が 1 つなら答え、無ければ知らせ', async () => {
    const { eng, ai } = await org();
    await askDirector(ai.tpm, { text: '順を決めて', waitingFor: '順' });
    const ask = log(ai).at(-1);
    await read(() => instruct(eng.tpm, 'ai', { text: '版上げを先に' }));
    expect(log(eng).at(-1)).toMatchObject({ heading: 'director-notify', replyTo: ask?.id, routeId: ask?.id, causeBy: 'reply' });
    expect(boxed(ai).at(-1)).toMatch(/^【director-notify】（Director からの答え。CEO の決定・承認の代わりにはならない）\n版上げを先に\n/);
    tick(eng, ai);
    await instruct(eng.tpm, 'ai', { text: '明日は休み' });
    expect(log(eng).at(-1)).toMatchObject({ heading: 'director-notify', noReply: true });
    expect(boxed(ai).at(-1)).toMatch(/^【director-notify】（Director からの知らせ。指示ではない）\n/);
  });

  test('宛先の project の設定の欄 director が自分を上の project に名指していなければ断る（t-wr54）', async () => {
    const { eng, ai } = await org();
    // 下の project から打つ（ai を名指す project は無い）。
    await expect(instruct(ai.tpm, 'engineering', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/名指していません（名指しているのは 無し）/);
    // 相手の設定の欄 director を替えれば、その値で判じる。
    writeFileSync(join(ai.project, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ transport: 'file', director: 'other' }));
    await expect(instruct(eng.tpm, 'ai', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/名指しているのは other/);
    expect(boxed(ai)).toEqual([]);
  });

  test('--question は --waiting-for と一緒に。--waiting-for と --reply-to・--no-reply は一緒に書けない', async () => {
    const { eng } = await org();
    await expect(instruct(eng.tpm, 'ai', { text: 'x', question: true })).rejects.toThrow(/--waiting-for と一緒に/);
    await expect(instruct(eng.tpm, 'ai', { text: 'x', waitingFor: 'y', noReply: true })).rejects.toThrow(/一緒に書けません/);
  });

  test('問い返す前に、答えていない【ask-director】が在れば止める。先に待たない instruct で答えれば通る', async () => {
    const { eng, ai } = await org();
    await askDirector(ai.tpm, { text: '順を決めて', waitingFor: '順' });
    await expect(read(() => instruct(eng.tpm, 'ai', { text: 'どちらを先に？', waitingFor: '答え', question: true }))).rejects.toThrow(/まだ答えていない【ask-director】が 1 つ/);
    await instruct(eng.tpm, 'ai', { text: '問い返す: どちらを先にしたいか' });
    tick(eng, ai);
    await instruct(eng.tpm, 'ai', { text: 'どちらを先に？', waitingFor: '答え', question: true });
    expect(log(eng).at(-1)?.heading).toBe('instruct');
  });

  test('答えは 1 通まで。知らせ・自分の送った物・別の向きの頼みには返せない', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '指示', waitingFor: '受けたか' });
    const order = log(eng).at(-1);
    await read(() => reportDirector(ai.tpm, { text: '受けた' }));
    tick(eng, ai);
    await expect(reportDirector(ai.tpm, { text: 'もう 1 つ', replyTo: order?.id ?? '' })).rejects.toThrow(/もう答えています/);
    await askDirector(ai.tpm, { text: '頼み', waitingFor: 'x' });
    const ask = log(ai).at(-1);
    // ai の【ask-director】は、ai 自身の report director では答えられない（答えるのは Director の instruct）。
    await expect(reportDirector(ai.tpm, { text: 'x', replyTo: ask?.id ?? '' })).rejects.toThrow(/【instruct】ではありません/);
  });

  test('答えていない【instruct】が 2 つなら、止めて並べる', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '指示 1', waitingFor: '1' });
    await instruct(eng.tpm, 'ai', { text: '指示 2', waitingFor: '2' });
    await expect(read(() => reportDirector(ai.tpm, { text: 'x' }))).rejects.toThrow(/まだ答えていない【instruct】が 2 つ/);
  });
});

describe('止め（Director との道の数え）', () => {
  /** 相手から来てまだ渡っていない物を、送る前の検査で渡す（1 度止まって本文を出す。渡した行が delivered.jsonl に入る）。止まらなければ送ってしまうので、止まる事を見る。 */
  const gate = async (send: () => Promise<unknown>): Promise<void> => {
    await expect(send()).rejects.toThrow(/まだ読んでいないメッセージ/);
  };

  test(`相手からの物にすぐ応えた送りが、両向き合わせて ${String(STREAK_LIMIT)} 回続くと止め、両方に印を立てて台帳に書く。戻すのは cross-project on`, async () => {
    const { eng, ai } = await org();
    // 初めの頼みは、すぐ応えた送りではない（自分へ渡された物が無い）。
    await askDirector(ai.tpm, { text: '頼み 0', waitingFor: 'x' });
    expect(log(ai).at(-1)?.quick).toBeUndefined();
    const sendFrom = (w: World, n: number): Promise<string[]> => w === eng
      ? instruct(eng.tpm, 'ai', { text: `問い返し ${String(n)}`, noReply: true })
      : askDirector(ai.tpm, { text: `頼み ${String(n)}`, waitingFor: 'x' });
    let to: World = eng;
    for (let n = 1; n < STREAK_LIMIT; n++) {
      tick(eng, ai);
      await read(() => sendFrom(to, n));
      expect(log(to).at(-1)?.quick).toBe(true);
      to = to === eng ? ai : eng;
    }
    tick(eng, ai);
    const other = to === eng ? ai : eng;
    await expect(read(() => sendFrom(to, STREAK_LIMIT))).rejects.toThrow(new RegExp(`すぐ応えた送りが、この送りで ${String(STREAK_LIMIT)} 回続きます`));
    const incident = readIncidents(to.tpm).at(-1);
    expect(incident?.text).toMatch(/続いた送り: .+（20/);
    expect(incident?.tags).toContain('other-tpm');
    // 止めの印は両方に立つ: 相手からも送れない。
    const fromOther = other === eng ? instruct(eng.tpm, 'ai', { text: 'x', noReply: true }) : reportDirector(ai.tpm, { text: 'x', noReply: true });
    await expect(fromOther).rejects.toThrow(/止めてあります（.+すぐ応えた送りが 6 回続いたので命令が止めた）/);
    expect((await otherTpmList(ai.tpm, 'engineering')).join('\n')).toMatch(/続けての往復: 今 5 回・この 1 週の最も長い 5 回（線 6 回）/);
    otherTpmSwitch(ai.tpm, 'engineering', true, '戻して');
    // 戻した後は、戻した時から数える。
    tick(eng, ai);
    await read(() => instruct(eng.tpm, 'ai', { text: '戻った後', noReply: true }));
    expect((await otherTpmList(ai.tpm, 'engineering')).join('\n')).toMatch(/続けての往復: 今 1 回/);
  });

  test('間に人の入力・ほかの受け取りを挟んだ送りは、すぐ応えた送りでない（数えが 0 に戻る）。前の版の行（quick の欄が無い）でも切れる', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '指示', waitingFor: 'x' });
    // 相手からの物が渡った後に、人の入力があった。
    await gate(() => reportDirector(ai.tpm, { text: '受けた' }));
    tick(eng, ai, 1_000);
    await mailPrompt(ai.tpm, JSON.stringify({ prompt: '受けておいて' }));
    tick(eng, ai);
    await reportDirector(ai.tpm, { text: '受けた' });
    expect(log(ai).at(-1)?.quick).toBeUndefined();
    // 相手からの物が渡った後に、自分の project のメンバーからの物が渡った。
    tick(eng, ai);
    await read(() => instruct(eng.tpm, 'ai', { text: '指示 2', waitingFor: 'x' }));
    await gate(() => reportDirector(ai.tpm, { text: '受けた 2' }));
    ai.tpm.state.append('delivered.jsonl', { at: ai.tpm.now().toISOString(), id: 'member-msg', to: 'tpm', when: 'wake', nth: 1 });
    tick(eng, ai);
    await reportDirector(ai.tpm, { text: '受けた 2' });
    expect(log(ai).at(-1)?.quick).toBeUndefined();
    // 渡った後に人の入力もほかの受け取りも無ければ、すぐ応えた送り。続きは、その前の quick の無い行で切れる。
    tick(eng, ai);
    await read(() => instruct(eng.tpm, 'ai', { text: '知らせ', noReply: true }));
    expect(log(eng).at(-1)?.quick).toBe(true);
    expect((await otherTpmList(ai.tpm, 'engineering')).join('\n')).toMatch(/続けての往復: 今 1 回/);
  });

  test('人の入力の回に一緒に渡った物（when が prompt）への送りは、すぐ応えた送りでない（入力の時刻は渡すより先に控える）', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '指示', waitingFor: 'x' });
    tick(eng, ai);
    // CEO が打った回に、相手の物が一緒に渡る（渡す hook を持つ session と名乗った事にする）。
    claim(ai, ai.tpm, 300);
    await mailPrompt(ai.tpm, JSON.stringify({ prompt: '見ておいて' }));
    const last = ai.tpm.state.lines<{ when: string, to: string }>('delivered.jsonl').at(-1);
    expect(last?.when).toBe('prompt');
    tick(eng, ai);
    await reportDirector(ai.tpm, { text: '受けた' });
    expect(log(ai).at(-1)?.quick).toBeUndefined();
  });

  test('渡し直し（nth が 2 以上）は、最後に渡された物に数えない（後の受け取りの上に、相手の古い物が来ても、すぐ応えた送りでない）', async () => {
    const { eng, ai } = await org();
    await instruct(eng.tpm, 'ai', { text: '指示', waitingFor: 'x' });
    await gate(() => reportDirector(ai.tpm, { text: '受けた' }));
    const peerMsg = log(eng).at(-1)?.id ?? '';
    tick(eng, ai, 1_000);
    ai.tpm.state.append('delivered.jsonl', { at: ai.tpm.now().toISOString(), id: 'member-done', to: 'tpm', when: 'wake', nth: 1 });
    tick(eng, ai, 1_000);
    ai.tpm.state.append('delivered.jsonl', { at: ai.tpm.now().toISOString(), id: peerMsg, to: 'tpm', when: 'wake', nth: 2 });
    tick(eng, ai);
    await reportDirector(ai.tpm, { text: '受けた' });
    expect(log(ai).at(-1)?.quick).toBeUndefined();
  });

  test('止めた時の台帳の字は、続いた送りの後に「この送り（送っていない）」を足す', async () => {
    const { eng, ai } = await org();
    await askDirector(ai.tpm, { text: '頼み 0', waitingFor: 'x' });
    let to: World = eng;
    for (let n = 1; n < STREAK_LIMIT; n++) {
      tick(eng, ai);
      await read(() => to === eng ? instruct(eng.tpm, 'ai', { text: `問い返し ${String(n)}`, noReply: true }) : askDirector(ai.tpm, { text: `頼み ${String(n)}`, waitingFor: 'x' }));
      to = to === eng ? ai : eng;
    }
    tick(eng, ai);
    await expect(read(() => to === eng ? instruct(eng.tpm, 'ai', { text: 'x', noReply: true }) : askDirector(ai.tpm, { text: 'x', waitingFor: 'x' }))).rejects.toThrow(/回続きます/);
    expect(readIncidents(to.tpm).at(-1)?.text).toMatch(/続いた送り: [^）]+）(?:・[^）]+）){4}・この送り（送っていない））/);
  });

  test('1 時間の線は、前の仲間の道の行も合わせて 40 通', async () => {
    const { eng, ai } = await org();
    for (let n = 0; n < 40; n++) {
      ai.tpm.state.append('log.jsonl', { at: ai.tpm.now().toISOString(), key: 'tpm', heading: n % 2 === 0 ? 'ask-director' : 'notify-other-tpm', from: 'x', to: 'y', text: 'x', id: `old-${String(n)}`, otherProject: space(eng) } satisfies Sent);
    }
    await expect(askDirector(ai.tpm, { text: 'x', waitingFor: 'y' })).rejects.toThrow(/この 1 時間に 40 通が行き来しました（線は 40 通）/);
  });
});

describe('CEO への確認の取り次ぎ', () => {
  interface Wired { eng: World, ai: World, se: Context, url: string, asked: Sent }
  /** ai に AI-8 の Software Engineer メンバーを起こし、確認のページを置いて【ask-ceo】を送らせた組。 */
  async function wired(): Promise<Wired> {
    const { eng, ai } = await org();
    await assign(ai.tpm, KEY, { role: 'software-engineer', title: '実装', brief: BRIEF, wait: 0 });
    const se = { ...ai.role(KEY, 'file:1'), env: { ...ai.role(KEY, 'file:1').env, ROSTER_ROLE: 'software-engineer' } };
    await hello(se);
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-'))), 'c.html');
    writeFileSync(html, '<title>確認</title>');
    const url = (await pagePut(se, html, { kind: 'confirm' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await askCeo(se, { url, items: ['案の選択'], waitingFor: '案' });
    const asked = log(ai).filter(l => l.heading === 'ask-ceo').at(-1);
    if (asked === undefined) throw new Error('【ask-ceo】が無い');
    return { eng, ai, se, url, asked };
  }

  test('--relay は、元の【ask-ceo】の確認のページ・項目・メンバーの Key を本文に写し、行に relay を書き、元の【ask-ceo】の道に入る', async () => {
    const { eng, ai, url, asked } = await wired();
    await askDirector(ai.tpm, { text: '急ぎでお願いします', waitingFor: 'CEO の答え', relay: asked.id });
    const sent = log(ai).at(-1);
    expect(sent).toMatchObject({ heading: 'ask-director', key: KEY, relay: asked.id, causeId: asked.id, causeBy: 'named' });
    expect(boxed(eng).at(-1)).toContain(`CEO への確認の取り次ぎ（${KEY} の【ask-ceo】${asked.id}）: ${url} 項目: (1) 案の選択`);
    expect(boxed(eng).at(-1)).toContain('\n急ぎでお願いします\n');
  });

  test('--relay は【ask-ceo】の id だけ。--key が元の Key と違えば断る', async () => {
    const { ai, asked } = await wired();
    await expect(askDirector(ai.tpm, { text: '', waitingFor: 'x', relay: 'nope' })).rejects.toThrow(/【ask-ceo】ではありません/);
    await expect(askDirector(ai.tpm, { text: '', waitingFor: 'x', relay: asked.id, key: 'AI-1' })).rejects.toThrow(/課題の Key（AI-8）と合いません/);
  });

  test('answer --from-director は、Director の知らせの「」の中を答えの原文に、元の確認のページと【ask-ceo】を引き、ceoInputAt を書かない', async () => {
    const { eng, ai, url, asked } = await wired();
    await askDirector(ai.tpm, { text: '', waitingFor: 'CEO の答え', relay: asked.id });
    await read(() => instruct(eng.tpm, 'ai', { text: 'CEO（12-25 原文）: 「案 A で」' }));
    const notice = log(eng).at(-1);
    // ai の居場所に人の入力があっても、CEO の答えの時刻ではないので書かない。
    await mailPrompt(ai.tpm, JSON.stringify({ prompt: '伝えて' }));
    tick(eng, ai);
    const from = directorAnswer(ai.tpm, KEY, notice?.id ?? '');
    expect(from).toEqual({ text: `「案 A で」（Director の知らせ ${notice?.id ?? ''} から）`, url, replyTo: asked.id, fromDirector: notice?.id });
    await answer(ai.tpm, KEY, { text: from.text, urls: [from.url], replyTo: from.replyTo, fromDirector: from.fromDirector });
    const answered = log(ai).at(-1);
    expect(answered).toMatchObject({ heading: 'answer', replyTo: asked.id, fromDirector: notice?.id });
    expect(answered?.ceoInputAt).toBeUndefined();
    // その【answer】を照らしの元にすると、CEO の言葉とは照らしていない事を添える。
    tick(eng, ai);
    await read(() => askDirector(ai.tpm, { text: '決まった事の知らせ', waitingFor: 'x', ceoAnswer: answered?.id ?? '', ceoQuote: '案 A で' }));
    expect(boxed(eng).at(-1)).toMatch(new RegExp(`照らした: 送り手の TPM メンバーの記録と合う（【answer】${answered?.id ?? ''}・.+。Director の知らせ ${notice?.id ?? ''} を写した物。CEO の言葉とは照らしていない）`));
  });

  test('answer --from-director は、取り次ぎへの答えでない・Key が違う・「」がちょうど 1 つでない時に断る', async () => {
    const { eng, ai, asked } = await wired();
    // 取り次ぎでない頼みへの答え。
    await askDirector(ai.tpm, { text: 'ふつうの頼み', waitingFor: 'x' });
    await read(() => instruct(eng.tpm, 'ai', { text: '「はい」' }));
    expect(() => directorAnswer(ai.tpm, KEY, log(eng).at(-1)?.id ?? '')).toThrow(/取り次ぎ.*の【ask-director】への答えではありません/);
    expect(() => directorAnswer(ai.tpm, KEY, 'nope')).toThrow(/【director-notify】ではありません/);
    tick(eng, ai);
    await read(() => askDirector(ai.tpm, { text: '', waitingFor: 'x', relay: asked.id }));
    tick(eng, ai);
    await read(() => instruct(eng.tpm, 'ai', { text: 'CEO: 「案 A」と「案 B」' }));
    const two = log(eng).at(-1)?.id ?? '';
    expect(() => directorAnswer(ai.tpm, KEY, two)).toThrow(/「」が 2 つ/);
    expect(() => directorAnswer(ai.tpm, 'AI-1', two)).toThrow(/AI-8 の物です（打った Key は AI-1）/);
  });

  test('本文の取り出し（bodyOf）は、頭の字・照らしの行・終わりの字を除く', () => {
    expect(bodyOf('【x】（頭）\n本文 1\n本文 2\nCEO の決定の照らし: 無し\n---\n終わり')).toBe('本文 1\n本文 2');
    expect(bodyOf('【x】（頭）\n本文\n「原文」\n照らした: 合う\n---\n終わり')).toBe('本文');
  });
});

describe('命令の木の断り（register.ts の action。送る前・状態を読む前に断る）', () => {
  const run = (...args: string[]): Promise<unknown> => buildProgram(() => '').exitOverride().parseAsync(['node', 'roster', ...args]);

  test('answer --from-director は、本文・--url・--reply-to・--all と一緒に書けば断る', async () => {
    for (const extra of [['本文'], ['--url', 'http://x/confirm-1.html'], ['--reply-to', 'abc'], ['--all']]) {
      await expect(run('answer', KEY, '--from-director', 'n1', ...extra), extra.join(' ')).rejects.toThrow(/--from-director の時は、本文・--url・--reply-to・--all を書かないでください/);
    }
  });

  test('answer は、本文も --from-director も無ければ断る', async () => {
    await expect(run('answer', KEY)).rejects.toThrow(/答えの本文を書いてください（Director の知らせを写すなら --from-director <id>）/);
  });

  test('ask director は、本文も --relay も無ければ断る', async () => {
    await expect(run('ask', 'director', '--waiting-for', 'x')).rejects.toThrow(/本文を書いてください（--relay の時だけ省ける）/);
  });
});
