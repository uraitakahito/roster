// 開いた問いのある相手への送りを、命令が止める（t-b6qd。HUMAN が案 B を選んだ）。
// 2026-12-26 の 12:53:16 に、TPM メンバーが、答えの問い（【ask-tpm】）を 1 つずつ持つ 4 人へ、同じ決めを --no-reply で送り、
// 4 つの問いが閉じずに、HUMAN の画面に「答えを待つ: TPM に相談」が残った。その形を止め、Key をいくつも書ける notify で 1 行に閉じられるようにする。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askDevops, askTpm, notify, reportDone, type DoneOptions, type Sent } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readRole, writeRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const KEYS = ['AI-118', 'AI-119', 'AI-121', 't-nast'] as const;
const B = (n: number): string => BRIEF.replace('brief-1', `brief-${n}`);
const DONE: Omit<DoneOptions, 'summary'> = { kind: 'result', remaining: 'なし', decisions: 'なし', points: [] };

interface Team extends World { members: Record<string, Context> }

/** TPM メンバーと、4 人の Software Engineer メンバーが名乗った世界。 */
async function team(): Promise<Team> {
  const w = world();
  await hello(w.tpm, TPM);
  const members: Record<string, Context> = {};
  for (const key of KEYS) {
    await assign(w.tpm, key, { role: 'software-engineer', title: '案', brief: BRIEF, wait: 0 });
    const address = readRole(w.tpm, key)?.address ?? '';
    const base = w.role(key, address);
    members[key] = { ...base, env: { ...base.env, ROSTER_ROLE: 'software-engineer' } };
    await hello(members[key]);
  }
  return { ...w, members };
}

const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
const rows = (w: World, heading: string): Sent[] => log(w).filter(l => l.heading === heading && l.launch !== true);

/** メンバーが【ask-tpm】を送り、その id を返す（時計を 1 分進めてから）。 */
async function ask(w: Team, key: string, text: string): Promise<string> {
  w.pass(60_000);
  await askTpm(w.members[key] as Context, { text, waitingFor: '答え' });
  const row = rows(w, 'ask-tpm').findLast(l => l.key === key);
  if (row === undefined) throw new Error('問いの行が無い');
  return row.id;
}

/** その Key の、まだ応えていない問いの数え（次の旗無しの【notify】が付ける返事の先で見る代わりに、行から数える）。 */
const repliedTo = (w: World): Set<string> => new Set(log(w).flatMap(l => l.replyTo ?? []));

describe('12:53:16 の形（4 人へ同じ決めを --no-reply で）', () => {
  test('答えの問いを 1 つずつ持つ 4 人へ --no-reply で送ると、どこにも送らずに止まる。旗を外すと、1 行で 4 つの問いが全て閉じる', async () => {
    const w = await team();
    // 頼みは片道の【notify】（問いの無い相手への --no-reply は、今までどおり送る）。
    w.pass(60_000);
    const asked = await notify(w.tpm, [...KEYS], { text: '12:50Z に load が上がった。何を流したか確かめて', noReply: true });
    expect(asked.filter(l => l.startsWith('送った: 【notify】'))).toHaveLength(4);
    expect(rows(w, 'notify').every(l => l.noReply === true)).toBe(true);
    const ids = [];
    for (const key of KEYS) ids.push(await ask(w, key, `load の確かめの答え（${key}）`));
    const before = rows(w, 'notify').length;
    w.pass(60_000);
    const stop = notify(w.tpm, [...KEYS], { text: 'CPU負荷が高い試しの決め', noReply: true });
    await expect(stop).rejects.toThrow('どこにも送っていません（4 人のうち 4 人で止まった。');
    await expect(notify(w.tpm, [...KEYS], { text: 'CPU負荷が高い試しの決め', noReply: true })).rejects.toThrow('[AI-118] AI-118 のメンバーに、まだ応えていない問いが 1 つあります。--no-reply では、この問いも閉じずに送るので、送っていません。');
    expect(rows(w, 'notify')).toHaveLength(before);
    // 旗を外すと、Key ごとに、その人の問いを返事の先にする。
    const out = await notify(w.tpm, [...KEYS], { text: 'CPU負荷が高い試しの決め' });
    expect(out.filter(l => l.startsWith('返事の先: 【ask-tpm】load の確かめの答え'))).toHaveLength(4);
    const sent = rows(w, 'notify').slice(before);
    expect(sent.map(l => l.key)).toEqual([...KEYS]);
    expect(sent.map(l => l.replyTo)).toEqual(ids);
    const replied = repliedTo(w);
    expect(ids.every(id => replied.has(id))).toBe(true);
  });

  test('止めの文は、開いた問いと 3 つの出口を出す', async () => {
    const w = await team();
    const id = await ask(w, 'AI-118', '答え');
    w.pass(60_000);
    const error = await notify(w.tpm, 'AI-118', { text: '別の話', noReply: true }).catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    const lines = (error as Error).message.split('\n');
    expect(lines[0]).toBe('AI-118 のメンバーに、まだ応えていない問いが 1 つあります。--no-reply では、この問いも閉じずに送るので、送っていません。');
    expect(lines[1]).toMatch(new RegExp(`^--- .* 【ask-tpm】答え（id ${id}）$`));
    expect(lines.slice(2)).toEqual([
      '--- ここまで',
      '打ち直し方（どれか 1 つ）:',
      '- この問いへの返事なら、--no-reply を外す（問いが 1 つなら、命令が返事の先にする）か、--reply-to <id> で名指す',
      '- 本当に別の話で、問いを開いたまま送るなら --keep-open（問いは「答えを待つ」のまま残る）',
    ]);
    expect(w.tpm.state.lines<{ gate: string, detail: string }>('gate.jsonl').at(-1)).toMatchObject({ gate: 'asks', detail: `AI-118: ${id}` });
  });

  test('ask-devops も開いた問いに数える', async () => {
    const w = await team();
    w.pass(60_000);
    await askDevops(w.members['AI-119'] as Context, { what: '置き場を起こす', why: '置けない', urgent: false });
    w.pass(60_000);
    await expect(notify(w.tpm, 'AI-119', { text: '別の話', noReply: true })).rejects.toThrow('まだ応えていない問いが 1 つあります');
  });
});

describe('Key をいくつも書いた【notify】', () => {
  test('1 人でも止まれば、どこにも送らない。止まった Key だけ訳を出す', async () => {
    const w = await team();
    await ask(w, 'AI-119', 'a');
    await ask(w, 'AI-119', 'b');
    const before = rows(w, 'notify').length;
    w.pass(60_000);
    const error = await notify(w.tpm, ['AI-118', 'AI-119'], { text: '知らせ' }).catch((e: unknown) => e as Error);
    expect((error as Error).message.split('\n')[0]).toBe('どこにも送っていません（2 人のうち 1 人で止まった。止まった Key の訳を読み、直してから、同じ命令を打ち直してください）。');
    expect((error as Error).message).toContain('[AI-119] AI-119 のメンバーの、まだ応えていない問いが 2 つあります。送っていません。');
    expect((error as Error).message).not.toContain('[AI-118]');
    expect((error as Error).message.split('\n').at(-1)).toMatch(/^Key をいくつも書いた時の打ち直し方: 問いを --reply-to <id> で名指す Key は、この命令から外して/);
    expect(rows(w, 'notify')).toHaveLength(before);
    // 出口のとおりに打つと通る: 名指す Key は外して別に打ち、残りの Key で打ち直す。
    const [a] = rows(w, 'ask-tpm').filter(l => l.key === 'AI-119').map(l => l.id);
    await notify(w.tpm, 'AI-119', { text: '知らせ（a への答え）', replyTo: a ?? '' });
    expect((await notify(w.tpm, ['AI-118'], { text: '知らせ' }))[0]).toMatch(/^送った: 【notify】/);
  });

  test('送る途中で宛先が替わった Key があれば、そこで止まり、送れた Key の結果と送っていない Key を出す', async () => {
    const w = await team();
    const id = await ask(w, 'AI-118', '答え');
    w.pass(60_000);
    // 1 通目を送った直後に、AI-119 の宛先が替わる（止まった Staff Engineer メンバーの起こし直しに当たる）。
    const append = w.tpm.state.append.bind(w.tpm.state);
    let moved = false;
    const state = Object.assign(Object.create(w.tpm.state) as Context['state'], {
      append: (file: string, line: unknown): void => {
        append(file, line);
        const role = readRole(w.tpm, 'AI-119');
        if (file === 'log.jsonl' && !moved && role !== undefined) {
          moved = true;
          writeRole(w.tpm, { ...role, address: 'file:99' });
        }
      },
    });
    const error = await notify({ ...w.tpm, state }, ['AI-118', 'AI-119', 'AI-121'], { text: '決め' }).catch((e: unknown) => e as Error);
    expect((error as Error).message.split('\n')).toEqual([
      expect.stringMatching(/^AI-118 には送りました。AI-119 で止まりました（AI-119 の宛先が、確かめた時（file:\d+）から替わりました（今 file:99）。送っていません）。$/),
      '送れた Key の結果:',
      expect.stringMatching(/^送った: 【notify】/),
      `返事の先: 【ask-tpm】答え（id ${id}）を付けた`,
      '送っていない Key: AI-119・AI-121（直してから、その Key だけで打ち直す）',
    ]);
    expect(rows(w, 'notify').map(l => l.key)).toEqual(['AI-118']);
  });

  test('--reply-to は Key が 1 つの時だけ。同じ Key の 2 度書きと、Key の無い形は断る', async () => {
    const w = await team();
    await expect(notify(w.tpm, ['AI-118', 'AI-119'], { text: 'x', replyTo: 'm-1' })).rejects.toThrow('--reply-to は、Key が 1 つの時だけ書けます');
    await expect(notify(w.tpm, ['AI-118', 'AI-118'], { text: 'x' })).rejects.toThrow('同じ Key が 2 度あります: AI-118。送っていません');
    await expect(notify(w.tpm, [], { text: 'x' })).rejects.toThrow('送る先の Key を書いてください');
    await expect(notify(w.tpm, ['AI-118', 'AI-119'], { text: 'x', cause: { for: 'm-1' } })).rejects.toThrow('--for は、Key が 1 つの時だけ書けます');
    // 本文の書き忘れ（終わりの Key が本文になる形）は止める。
    await expect(notify(w.tpm, ['AI-118'], { text: 'AI-119' })).rejects.toThrow('本文が名簿の Key（AI-119）と同じです。本文を書き忘れていませんか');
    expect(rows(w, 'notify')).toHaveLength(0);
  });
});

describe('--keep-open（問いを開いたまま送る）', () => {
  test('【notify】: 問いがあっても送り、行に noReply の印を書く。問いは開いたままで、次の旗無しの【notify】が閉じる', async () => {
    const w = await team();
    const id = await ask(w, 'AI-121', '中継を待つ');
    w.pass(60_000);
    await notify(w.tpm, 'AI-121', { text: '別の話', keepOpen: true });
    const kept = rows(w, 'notify').at(-1);
    expect(kept).toMatchObject({ key: 'AI-121', noReply: true });
    expect(kept?.replyTo).toBeUndefined();
    w.pass(60_000);
    expect(await notify(w.tpm, 'AI-121', { text: '中継した' })).toContain(`返事の先: 【ask-tpm】中継を待つ（id ${id}）を付けた`);
  });

  test('問いの無い相手への --no-reply は、今までどおり送る', async () => {
    const w = await team();
    w.pass(60_000);
    await notify(w.tpm, 'AI-118', { text: '知らせ', noReply: true });
    expect(rows(w, 'notify').at(-1)).toMatchObject({ key: 'AI-118', noReply: true });
  });
});

describe('【brief】（roster assign の続きの依頼書）', () => {
  test('問いが 2 つ以上なら止まる。--keep-open なら結ばずに送り、行に noReply の印を書く（問いは開いたまま）', async () => {
    const w = await team();
    const se = w.members['AI-118'] as Context;
    await reportDone(se, { ...DONE, summary: '1 つ目' });
    const first = await ask(w, 'AI-118', 'a');
    const second = await ask(w, 'AI-118', 'b');
    const before = rows(w, 'brief').length;
    w.pass(60_000);
    const error = await assign(w.tpm, 'AI-118', { role: 'software-engineer', brief: B(2), wait: 0 }).catch((e: unknown) => e as Error);
    const lines = (error as Error).message.split('\n');
    expect(lines[0]).toBe('AI-118 のメンバーに、まだ応えていない問いが 2 つあります。【brief】の返事の先は 1 つなので、問いが開いたまま残ります。送っていません。');
    expect(lines.slice(-3)).toEqual([
      '打ち直し方（どれか 1 つ）:',
      '- 先に roster notify AI-118 "<答え>" --reply-to <id> で、問いを 1 つずつ閉じてから、同じ命令を打ち直す',
      '- 本当に別の話で、問いを開いたまま依頼書を送るなら --keep-open（問いは「答えを待つ」のまま残る）',
    ]);
    expect(rows(w, 'brief')).toHaveLength(before);
    await assign(w.tpm, 'AI-118', { role: 'software-engineer', brief: B(2), wait: 0, keepOpen: true });
    const sent = rows(w, 'brief').at(-1);
    expect(sent).toMatchObject({ noReply: true });
    expect(sent?.replyTo).toBeUndefined();
    // 問いは開いたまま: 旗無しの【notify】は、2 つを並べて止まる。名指して 1 つずつ閉じれば、brief は止まらない。
    w.pass(60_000);
    await expect(notify(w.tpm, 'AI-118', { text: '答え' })).rejects.toThrow('まだ応えていない問いが 2 つあります');
    await notify(w.tpm, 'AI-118', { text: 'a の答え', replyTo: first });
    w.pass(60_000);
    await notify(w.tpm, 'AI-118', { text: 'b の答え', replyTo: second });
    await reportDone(se, { ...DONE, summary: '2 つ目' });
    w.pass(60_000);
    expect((await assign(w.tpm, 'AI-118', { role: 'software-engineer', brief: B(3), wait: 0 }))[0]).toMatch(/^送った: 【brief】/);
  });

  test('問いが 1 つなら、今までどおり結ぶ', async () => {
    const w = await team();
    const se = w.members['AI-119'] as Context;
    await reportDone(se, { ...DONE, summary: '1 つ目' });
    const id = await ask(w, 'AI-119', '次は？');
    w.pass(60_000);
    expect(await assign(w.tpm, 'AI-119', { role: 'software-engineer', brief: B(2), wait: 0 })).toContain(`返事の先: 【ask-tpm】次は？（id ${id}）を付けた`);
    expect(rows(w, 'brief').at(-1)?.replyTo).toBe(id);
  });

  test('--supersede でも、取り消す依頼書に id が無ければ（前のバージョンで起こしたメンバー）、問い 1 つを結んで送る（止めない）', async () => {
    const w = await team();
    // 起こす時の頼みの行（id の元）を除く: 最初の依頼書は id を持たない。
    const file = join(w.tpm.state.dir, 'log.jsonl');
    writeFileSync(file, log(w).filter(l => !(l.launch === true && l.key === 'AI-121')).map(l => `${JSON.stringify(l)}\n`).join(''));
    const id = await ask(w, 'AI-121', '取り消すか');
    w.pass(60_000);
    expect(await assign(w.tpm, 'AI-121', { role: 'software-engineer', brief: B(2), wait: 0, supersede: true })).toContain(`返事の先: 【ask-tpm】取り消すか（id ${id}）を付けた`);
    expect(rows(w, 'brief').at(-1)?.replyTo).toBe(id);
  });

  test('--keep-open は、メンバーを起こす時には付けられない', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    await expect(assign(w.tpm, 'AI-200', { role: 'software-engineer', brief: BRIEF, wait: 0, keepOpen: true })).rejects.toThrow('--keep-open は、動いているメンバーへの続きの【brief】だけに付けます');
  });
});
