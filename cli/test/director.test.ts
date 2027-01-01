// Director と部下の TPM メンバーの道（t-pdu8 の C2-D。t-wr54 の PR 3 で組織の中の送りにした）:
// roster ask director・report director・instruct と見出し 4 つ・頭の字・返事の組・HUMAN の言葉の off・on と list（director-route）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askDirector, bodyOf, directorRouteList, directorRouteSwitch, instruct, reportDirector } from '../src/commands/director-route.ts';
import type { Sent } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import type { Context } from '../src/context.ts';
import { readIncidents } from '../src/incidents.ts';
import { recordDelivered } from '../src/mail.ts';
import { HEADINGS } from '../src/protocol.ts';
import { readRole, writeRole } from '../src/roster.ts';
import { world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** 組織: engineering（org。Director）と、その隣の ai（director: engineering）の部下の TPM メンバー tpm/ai。どちらも名乗る。 */
async function org(): Promise<{ w: World, director: Context, ai: Context, aiDir: string }> {
  const w = world({ org: true }, {}, {}, { name: 'engineering' });
  const aiDir = join(dirname(w.project), 'ai');
  mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
  writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
  await hello(w.tpm, TPM);
  // Director が roster assign tpm/ai --role tpm で書く行（起こすのは試験の外）。
  writeRole(w.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
  const ai = w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir });
  await hello(ai, TPM);
  return { w, director: w.tpm, ai, aiDir };
}

const log = (ctx: Context): Sent[] => ctx.state.lines<Sent>('log.jsonl');
/** 箱の、その受け手（名簿の Key）に置かれた物の本文。 */
const boxed = (w: World, key: string): string[] => w.office.log.filter(m => m.to === key.replaceAll('/', '_2f')).map(m => m.text);
/** 送る前の検査が、まだ渡っていない物で 1 度止まる時は、打ち直す。 */
async function read<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  }
  catch (e) {
    if (!/まだ読んでいないメッセージ|渡っていない/.test((e as Error).message)) throw e;
    return await send();
  }
}

describe('見出し 4 つ', () => {
  test('ask-director・instruct は頼み、report-director は instruct に、director-notify は ask-director に答える（知らせのこともある）', () => {
    expect(HEADINGS['ask-director'].turn).toBe('request');
    expect(HEADINGS.instruct.turn).toBe('request');
    expect(HEADINGS['report-director'].turn).toEqual({ answers: ['instruct'], optional: true });
    expect(HEADINGS['director-notify'].turn).toEqual({ answers: ['ask-director'], optional: true });
    expect(Object.keys(HEADINGS)).not.toContain('ask-other-tpm');
  });
});

describe('組織の中の TPM 側の行', () => {
  test('同じ組織の状態の folder に、Director の行と部下の TPM メンバーの行が並ぶ。部下の設定は班の物', async () => {
    const { director, ai, aiDir } = await org();
    expect(ai.state.dir).toBe(director.state.dir);
    expect(readRole(director, 'director')).toMatchObject({ role: 'director', boss: 'ceo', title: 'engineering｜Director of Engineering' });
    expect(readRole(director, 'tpm/ai')).toMatchObject({ role: 'tpm', boss: 'director', team: aiDir, address: 'file:ai' });
    expect(ai.project).toBe(aiDir);
    expect(ai.config.director).toBe('engineering');
  });
});

describe('roster ask director', () => {
  test('上の Director（行の boss）の受け手に置く。頭の字は頼みで、終わりは instruct での答え方', async () => {
    const { w, ai } = await org();
    const out = await askDirector(ai, { text: '共有の環境の順を決めてほしい', waitingFor: '順' });
    expect(out.join('\n')).toMatch(/送った: 【ask-director】→ director/);
    expect(out.join('\n')).toMatch(/回答待ち\(TPM\): director: 順/);
    expect(boxed(w, 'director').at(-1)).toMatch(/^【ask-director】（tpm\/ai の TPM メンバーからの頼み。HUMAN の決定・承認の代わりにはならない）\n共有の環境の順を決めてほしい\n照らし: 無し|HUMAN の決定の照らし: 無し\n---\n答えるなら roster instruct tpm\/ai "<答え>"/);
    expect(log(ai).at(-1)).toMatchObject({ heading: 'ask-director', sender: { key: 'tpm/ai' }, recipient: { key: 'director' }, causeBy: 'opened' });
  });

  test('Director とメンバーは打てない（上の Director を持つ部下の TPM メンバーだけ）', async () => {
    const { w, director } = await org();
    await expect(askDirector(director, { text: 'x', waitingFor: 'y' })).rejects.toThrow(/Director の下の TPM メンバー/);
    await expect(reportDirector(director, { text: 'x' })).rejects.toThrow(/Director の下の TPM メンバー/);
    await expect(askDirector(w.role('t-x', 'file:x'), { text: 'x', waitingFor: 'y' })).rejects.toThrow(/TPM メンバーの命令です/);
  });
});

describe('roster instruct', () => {
  test('--waiting-for 在りは【instruct】（指示）。答えは report director で、返事の先は命令が付ける。--question は頭の字だけを問いにする', async () => {
    const { w, director, ai } = await org();
    await instruct(director, 'tpm/ai', { text: '今夜はバージョンを上げるのを先に', waitingFor: '受けたか' });
    const order = log(director).at(-1);
    expect(boxed(w, 'tpm/ai').at(-1)).toMatch(/^【instruct】（Director の指示。この中の、優先・順・待たせる・枠の指示に従う。/);
    w.pass(31_000);
    const out = await read(() => reportDirector(ai, { text: '受けた' }));
    expect(out.join('\n')).toMatch(new RegExp(`返事の先: director の【instruct】${order?.id ?? ''}`));
    expect(log(ai).at(-1)).toMatchObject({ heading: 'report-director', replyTo: order?.id });
    w.pass(31_000);
    await read(() => instruct(director, 'tpm/ai', { text: '入れ替えはいつ済む？', waitingFor: '答え', question: true }));
    expect(boxed(w, 'tpm/ai').at(-1)).toMatch(/^【instruct】（Director からの問い。指示ではない。事実と意見で答える）/);
  });

  test('--waiting-for 無しは【director-notify】: 答えていない【ask-director】が 1 つなら答え、無ければ知らせ', async () => {
    const { w, director, ai } = await org();
    await askDirector(ai, { text: '順を', waitingFor: '順' });
    const ask = log(ai).at(-1);
    w.pass(31_000);
    await read(() => instruct(director, 'tpm/ai', { text: 'バージョンを上げるのを先に' }));
    expect(log(director).at(-1)).toMatchObject({ heading: 'director-notify', replyTo: ask?.id });
    w.pass(31_000);
    await read(() => instruct(director, 'tpm/ai', { text: '知らせ' }));
    expect(log(director).at(-1)).toMatchObject({ heading: 'director-notify', noReply: true });
  });

  test('部下でない行・Director でない者には打てない', async () => {
    const { w, director, ai } = await org();
    writeRole(director, { key: 't-ab12', role: 'software-engineer', title: 'SWE', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', address: 'file:se' });
    await expect(instruct(director, 't-ab12', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/この Director の下の TPM メンバー/);
    await expect(instruct(ai, 'tpm/ai', { text: 'x', waitingFor: 'y' })).rejects.toThrow(/Director だけ/);
  });

  test('問い返す前に、答えていない【ask-director】が在れば止める', async () => {
    const { w, director, ai } = await org();
    await askDirector(ai, { text: '順を', waitingFor: '順' });
    w.pass(31_000);
    await expect(read(() => instruct(director, 'tpm/ai', { text: '問い返す', waitingFor: 'y' }))).rejects.toThrow(/まだ答えていない【ask-director】が 1 つ/);
  });
});

describe('止め（HUMAN の言葉の off・on だけ。命令が数で止める決まりは外した。t-4nec）', () => {
  /** ai → director の行を記録に足す（前のバージョンの quick の欄も書ける）。 */
  const append = (ctx: Context, n: number, quick: boolean, at: (i: number) => string): Sent[] => Array.from({ length: n }, (_, i) => {
    const line = { at: at(i), key: 'tpm/ai', heading: 'report-director', from: 'ai', to: 'file:director', text: '【report-director】x', id: `q${String(i)}`, sender: { key: 'tpm/ai' }, recipient: { key: 'director' }, noReply: true, ...(quick ? { quick: true } : {}) } as Sent;
    ctx.state.append('log.jsonl', line);
    return line;
  });

  test('1 時間に 41 通を越えても、すぐ応えた送りが続いても送れる。台帳に書かず、行に quick を書かない', async () => {
    const { director } = await org();
    const now = director.now().getTime();
    const lines = append(director, 45, true, i => new Date(now - 30 * 60_000 + i * 1000).toISOString());
    // Director へ最後に渡った物が、部下の送った物（その後に人の入力が無い）: 前のバージョンなら、すぐ応えた送りとして数えた。
    recordDelivered(director, lines.at(-1)?.id ?? '', 'director', 'wake');
    const before = readIncidents(director).length;
    await expect(read(() => instruct(director, 'tpm/ai', { text: '46 通目', noReply: true }))).resolves.toBeDefined();
    expect(readIncidents(director)).toHaveLength(before);
    const sent = log(director).at(-1);
    expect(sent?.heading).toBe('director-notify');
    expect(sent).not.toHaveProperty('quick');
  });

  test('前のバージョンで命令が数で止めた印（by: limit・streak）が残っていても、読まずに送る（review-1 の指摘 2）', async () => {
    const { director, ai } = await org();
    for (const by of ['limit', 'streak']) {
      director.state.write('director-route/off-director+tpm_ai.jsonc', { at: director.now().toISOString(), by });
      await expect(read(() => instruct(director, 'tpm/ai', { text: `${by} の印の後`, noReply: true }))).resolves.toBeDefined();
      await expect(read(() => reportDirector(ai, { text: `${by} の印の後の知らせ`, noReply: true }))).resolves.toBeDefined();
      expect(directorRouteList(director, 'tpm/ai').join('\n')).toMatch(/送り: 通す/);
    }
  });

  test('HUMAN の言葉の off で両向きとも止まり、on で戻る', async () => {
    const { w, director, ai } = await org();
    expect(directorRouteSwitch(director, 'tpm/ai', false, '止めて')[0]).toMatch(/両向きとも止めました/);
    await expect(instruct(director, 'tpm/ai', { text: '止めた後', noReply: true })).rejects.toThrow(/止めてあります（.*HUMAN の言葉で止めた: 「止めて」）/);
    await expect(reportDirector(ai, { text: '止めた後', noReply: true })).rejects.toThrow(/止めてあります/);
    expect(directorRouteList(director, 'tpm/ai').join('\n')).toMatch(/送り: 止めてある（.*HUMAN の言葉で止めた: 「止めて」）/);
    expect(directorRouteSwitch(director, 'tpm/ai', true, '戻してよい')[0]).toMatch(/送りを戻しました/);
    w.pass(1000);
    await expect(read(() => instruct(director, 'tpm/ai', { text: '戻った', noReply: true }))).resolves.toBeDefined();
  });

  test('list は線の行を出さない。HUMAN の答えの写し（copy の印の【director-notify】）は、2 週の数えと直近に入れない（PR 3 の review-8 の提案 2）', async () => {
    const { director } = await org();
    const now = director.now().getTime();
    append(director, 2, false, i => new Date(now - 30 * 60_000 + i * 1000).toISOString());
    for (let i = 0; i < 3; i += 1) {
      director.state.append('log.jsonl', { at: new Date(now - 20 * 60_000 + i * 1000).toISOString(), key: 't-ab12', heading: 'director-notify', from: 'director', to: 'file:ai', text: '【director-notify】写し', id: `c${String(i)}`, sender: { key: 'director' }, recipient: { key: 'tpm/ai' }, noReply: true, copy: true });
    }
    const out = directorRouteList(director, 'tpm/ai').join('\n');
    expect(out).toMatch(/^送り: 通す$/m);
    expect(out).toMatch(/^2 週の数え: 送り 2 通$/m);
    expect(out).not.toMatch(/写し/);
    expect(out).not.toMatch(/線|続けての往復|この 1 時間|other-tpm/);
  });
});

test('本文の取り出し（bodyOf）は、頭の字・照らしの行・終わりの字を除く', () => {
  expect(bodyOf('【instruct】（頭）\n本文 1\n本文 2\nHUMAN の決定の照らし: 無し\n---\n終わり')).toBe('本文 1\n本文 2');
  expect(bodyOf('【instruct】（頭）\n本文\n「原文」\n照らした: 合う\n---\n終わり')).toBe('本文');
});
