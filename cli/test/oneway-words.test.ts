// 問いの命令が、返事の要らない知らせを断る（t-9ncz）。字の当て（oneway-words.ts）と、各命令・【note】。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askHuman, askDevops, askLead, askTpm, reportNote } from '../src/commands/messages.ts';
import { askReview } from '../src/commands/staff.ts';
import { askDirector, instruct } from '../src/commands/director-route.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { hello } from '../src/commands/role-side.ts';
import { memberAdd } from '../src/commands/member.ts';
import { HEADINGS } from '../src/protocol.ts';
import { writeRole } from '../src/roster.ts';
import { NEEDS_REPLY_NOTE, onewayWords, refuseOneway, unquoted } from '../src/oneway-words.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

describe('字の当て', () => {
  test.each([
    // 過去の問いの記録（2026-11-21〜12-26）に在った形
    ['直して、その file だけ流し直して 2 本とも通った。返事は要らない。', '返事は要らない'],
    ['この知らせに返事は要りません。', '返事は要りません'],
    ['知らせ（答えは要らない）: capture-ledger の release', '答えは要らない'],
    ['t-6bc6 に回してください。答えは要りません', '答えは要りません'],
    ['tag を打つ前にも答えは要りません。', '答えは要りません'],
    ['済んだ。返事不要', '返事不要'],
    ['返信も不要です', '返信も不要'],
    ['Done. No reply needed.', 'No reply needed'],
    ['no need to respond', 'no need to respond'],
  ])('当たる: %s', (text, found) => {
    expect(onewayWords([text])).toBe(found);
  });

  test.each([
    // 送り分けそのものを話す「の」の形
    '返事の要らない知らせを ask-tpm で送った件を直す',
    // 引用（開きと閉じが揃った物）
    'メンバーが本文に「返事は要らない」と書いた',
    '起きた事: 本文に『返事は要らない』',
    '例: roster notify t-569v "確かめ 1: 返事は要りません" --no-reply',
    '字 `返事不要` を当てる',
    '```\n返事は要らない\n```',
    '“no reply needed” と書く',
    // 返事を待つ問い
    '案 A と B で迷う。お勧めは A',
  ])('当たらない: %s', (text) => {
    expect(onewayWords([text])).toBeUndefined();
  });

  test('閉じの無い引用は除かない（後ろの字を見落とさない）', () => {
    expect(unquoted('「前の話。返事は要らない')).toBe('「前の話。返事は要らない');
    expect(onewayWords(['「前の話。返事は要らない'])).toBe('返事は要らない');
    expect(onewayWords(['"前の話。返事は要らない'])).toBe('返事は要らない');
    expect(onewayWords(['```\n前の話。返事は要らない'])).toBe('返事は要らない');
  });

  test('引用を除いても、引用の外の字は当たる', () => {
    expect(onewayWords(['「e2e」が通った。返事は要らない'])).toBe('返事は要らない');
  });

  test('欄のどれかに在れば当たる。undefined の欄は飛ばす', () => {
    expect(onewayWords([undefined, 'x', '答えは不要'])).toBe('答えは不要');
    expect(onewayWords([undefined])).toBeUndefined();
  });

  test('断る文に、当たった字・勧め・--needs-reply が出る。--needs-reply なら当てずに 1 行を返す', () => {
    const run = (needsReply?: boolean): string[] => refuseOneway({ command: 'roster ask tpm', heading: 'ask-tpm', fields: ['返事は要らない'], advice: '勧め。', ...(needsReply === undefined ? {} : { needsReply }) });
    expect(() => run()).toThrow(/^「返事は要らない」と在ります。返事の要らない知らせを問い（【ask-tpm】）で送ると[\s\S]*\n勧め。\n[\s\S]*roster ask tpm に --needs-reply を付けて打ち直してください。送っていません$/);
    expect(run(true)).toEqual([NEEDS_REPLY_NOTE]);
    expect(refuseOneway({ command: 'c', heading: 'h', fields: ['ふつうの問い'], advice: 'a' })).toEqual([]);
  });
});

/** TPM メンバーが名乗り、t-x7k2 の Software Engineer メンバーを起こして名乗らせた世界。 */
async function started(): Promise<World & { se: ReturnType<World['role']> }> {
  const w = world();
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const se = w.role('t-x7k2', 'file:1');
  await hello(se);
  return { ...w, se };
}
const texts = (w: World, address: string): string[] => w.posted(address).map(m => m.text);

describe('メンバーの問いの命令', () => {
  test('ask tpm: 字が在れば送らずに断り、【note】を勧める。状態は替えない', async () => {
    const w = await started();
    await expect(askTpm(w.se, { text: 'e2e が通った。返事は要らない。', waitingFor: '無し' })).rejects.toThrow(/「返事は要らない」と在ります[\s\S]*roster report note "<本文>"[\s\S]*roster ask tpm に --needs-reply/);
    await expect(askTpm(w.se, { text: '案 A か B か', waitingFor: '返事不要' })).rejects.toThrow(/「返事不要」/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(w.wire.status('file:1')?.wait).not.toMatch(/回答待ち/);
  });

  test('ask tpm --needs-reply: 当てずに送り、1 行を出す', async () => {
    const w = await started();
    expect(await askTpm(w.se, { text: '「返事は要らない」と書くべきか、返事は要らないで済むか、決めてほしい', waitingFor: '答え', needsReply: true })).toEqual([
      '送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      NEEDS_REPLY_NOTE,
      '状態: 回答待ち(TPM): 答え',
    ]);
  });

  test('ask devops: --what・--heavy・--why に当て、早く終えた時は送らないと勧める', async () => {
    const w = await started();
    await expect(askDevops(w.se, { what: '枠を閉じる。答えは要らない', why: '早く終わった', urgent: false })).rejects.toThrow(/「答えは要らない」[\s\S]*早く終えた時は、何も送らず roster heavy return で割り当てを返します[\s\S]*--what のまま/);
    await expect(askDevops(w.se, { heavy: 'e2e 3 回', minutes: 10, why: '揺れの確かめ。返事は不要', urgent: false })).rejects.toThrow(/「返事は不要」/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(await askDevops(w.se, { what: '止めた: e2e（load 85）', why: '線を越えた', urgent: false })).toEqual(['送った: 【ask-devops】→ file:tpm（相手の手が空いた時に届く。送り直さない）']);
  });

  test('ask review（--focus）・ask human（--item・--waiting-for）も、送る前に断る', async () => {
    const w = await started();
    await expect(askReview(w.se, { url: 'https://github.com/o/r/pull/7', focus: '軽く見て。返事は要らない', wait: 0 })).rejects.toThrow(/「返事は要らない」[\s\S]*判定は必ず返ります/);
    await expect(askHuman(w.se, { url: 'https://claude.ai/artifact/c1', items: ['知らせだけ（答えは要らない）'], waitingFor: 'x' })).rejects.toThrow(/「答えは要らない」[\s\S]*HUMAN の答えは必ず返ります/);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });
});

describe('【note】（roster report note）', () => {
  test('片道の見出し。班の TPM メンバーへ届き、状態は替えない', async () => {
    expect(HEADINGS.note).toEqual({ from: 'role', turn: 'oneway' });
    const w = await started();
    const before = w.wire.status('file:1')?.wait;
    expect(await reportNote(w.se, { text: 'e2e が通った' })).toEqual(['送った: 【note】→ file:tpm（相手の手が空いた時に届く。送り直さない）']);
    expect(texts(w, 'file:tpm')).toEqual(['【note】e2e が通った']);
    expect(w.wire.status('file:1')?.wait).toBe(before);
    await expect(reportNote(w.se, { text: 'e2e が通った' })).rejects.toThrow(/2 度/);
    await expect(reportNote(w.se, { text: ' ' })).rejects.toThrow(/本文を書いてください/);
  });

  test('Staff Engineer メンバーは打てる。TPM メンバーの居場所からは打てない', async () => {
    const w = await started();
    const staff = { ...w.se, env: { ...w.se.env, ROSTER_ROLE: 'staff-engineer' } };
    expect((await reportNote(staff, { text: '起こし直した' }))[0]).toMatch(/^送った: 【note】→ file:tpm/);
    await expect(reportNote(w.tpm, { text: 'x' })).rejects.toThrow(/この命令はメンバーが打ちます/);
  });

  test('repo のメンバーの【note】も、Tech Lead メンバーでなく TPM メンバーへ届く。ask lead の断りはそれを書く', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 'AI-36', { role: 'tech-lead', title: '3 つの repo', brief: BRIEF, wait: 0, members: 2 });
    const lead = w.role('AI-36', 'file:1');
    await hello(lead);
    await memberAdd(lead, 'pagetray', { brief: BRIEF, wait: 0 });
    const member = w.role('AI-36.pagetray', 'file:2');
    await hello(member);
    await expect(askLead(member, { text: 'server を入れた。返事は要らない', waitingFor: '無し' })).rejects.toThrow(/【note】は Tech Lead メンバーでなく TPM メンバーへ届く/);
    await expect(askTpm(member, { text: 'server を入れた。返事は要らない', waitingFor: '無し' })).rejects.toThrow(/roster report note/);
    await reportNote(member, { text: 'server を入れた' });
    expect(texts(w, 'file:tpm')).toEqual(['【note】server を入れた']);
    expect(texts(w, 'file:1')).toEqual([]);
  });
});

describe('Director と TPM メンバーの頼み', () => {
  /** 組織 engineering の Director と、部下の TPM メンバー tpm/ai（director.test.ts の org と同じ形）。 */
  async function org(): Promise<{ w: World, director: World['tpm'], ai: World['tpm'] }> {
    const w = world({ org: true }, {}, {}, { name: 'engineering' });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    await hello(w.tpm, TPM);
    writeRole(w.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
    const ai = w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir });
    await hello(ai, TPM);
    return { w, director: w.tpm, ai };
  }

  test('ask director は report director --no-reply を、instruct --waiting-for は --waiting-for を外すのを勧める', async () => {
    const { director, ai } = await org();
    await expect(askDirector(ai, { text: '枠を寄せた。返事は要らない', waitingFor: '無し' })).rejects.toThrow(/roster report director "<本文>" --no-reply/);
    await expect(instruct(director, 'tpm/ai', { text: '今夜はバージョンを上げるのを先に。返事は要りません', waitingFor: '受けたか' })).rejects.toThrow(/--waiting-for を外して送ってください（【director-notify】/);
    // --waiting-for の無い instruct（知らせ）は当てない
    expect((await instruct(director, 'tpm/ai', { text: '今夜はバージョンを上げるのを先に。返事は要りません' })).join('\n')).toMatch(/送った: 【director-notify】/);
  });

  test('--human-quote（HUMAN の言葉の写し）には当てない。--needs-reply なら本文も当てない', async () => {
    const { ai } = await org();
    await expect(askDirector(ai, { text: '順を決めてほしい', waitingFor: '順', ceoAnswer: 'a1', ceoQuote: '返事は要らない' })).rejects.not.toThrow(/と在ります/);
    const out = await askDirector(ai, { text: '「返事は要らない」で済むか、返事は要らない形で良いか決めてほしい', waitingFor: '答え', needsReply: true });
    expect(out).toContain(NEEDS_REPLY_NOTE);
  });

  test('部下の TPM メンバーの行も report note は打てない', async () => {
    const { ai } = await org();
    await expect(reportNote(ai, { text: 'x' })).rejects.toThrow(/この命令はメンバーが打ちます/);
  });
});
