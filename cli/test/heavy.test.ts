// CPU負荷が高い試し（前の名「重い試し」）の許し（roster heavy。t-u523）。記録と鍵は、試験ごとの一時の folder に閉じる（本物の ~/.local/state/roster/load-permits.md を読み書きしない）。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test, vi } from 'vitest';
import { HEAVY_BUSY, heavyCancel, heavyDropBad, heavyEnd, heavyHold, heavyList, heavyPermit } from '../src/commands/heavy.ts';
import type { Context } from '../src/context.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { givePermit, LIGHT_LOAD, PERMITS_FILE, PERMITS_HEAD, PERMITS_LOCK, readPermits, withPermitsLock } from '../src/heavy.ts';
import { TpmError } from '../src/skill-sets.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// 同じ時に打つ試験が、node と bin/roster を実の process で起こす。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const CLI = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(CLI, 'src', 'heavy.ts');
const ENTRY = join(CLI, 'bin', 'roster');
/** どの process にも当たらない pid（macOS の pid の上限・Linux の pid_max を越える）。 */
const DEAD = 1_073_741_823;
const NOW = '2026-12-23T14:00:00.000Z';
const LOAD = (): number => 3.214;

/** 一時の folder に、project（名は web-capture）とその状態の folder を作る。base が、記録と鍵を置く folder。 */
function setup(role: string | null = 'devops-engineer', now = NOW): { ctx: Context, base: string, file: string } {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-')));
  const base = join(root, 'state');
  const state = join(base, 'project');
  mkdirSync(state, { recursive: true });
  const project = join(root, 'web-capture');
  mkdirSync(project);
  const ctx = { procs: { startedAt: () => undefined, list: () => [] }, state: { dir: state }, env: role === null ? {} : { ROSTER_ROLE: role }, project, now: () => new Date(now) } as unknown as Context;
  return { ctx, base, file: join(base, PERMITS_FILE) };
}

const rows = (file: string): string[] => readFileSync(file, 'utf8').split('\n').filter(l => l.startsWith('- '));

describe('roster heavy hold（load が高くて待たせる時の答えの行。t-9eh8）', () => {
  const NO = 'HUMAN の手: 要りません（判じるのは DevOps）';
  test('答えの行を作り、記録は書かない', () => {
    const { ctx, file } = setup();
    expect(heavyHold(ctx, 't-x7k2', { what: 'e2e を 5 回', until: '2026-12-23T14:40:00Z' }, () => 58.2)).toEqual([
      `答え: 環境が混んでいる（load 58.20）: t-x7k2 の CPU負荷が高い試し（e2e を 5 回）は 2026-12-23T14:40:00Z の後に頼み直す。${NO}`,
      '記録: 書いていない（待たせた頼みは積まない。メンバーが頼み直す）',
    ]);
    expect(existsSync(file)).toBe(false);
  });

  test('load が線（50）の下でも断らず、そう 1 行添える（判じるのは DevOps Engineer メンバー）', () => {
    const { ctx } = setup();
    expect(heavyHold(ctx, 't-x7k2', { what: 'build', until: '2026-12-23T14:40:00.000Z' }, LOAD)).toEqual([
      `答え: 環境が混んでいる（load 3.21）: t-x7k2 の CPU負荷が高い試し（build）は 2026-12-23T14:40:00Z の後に頼み直す。${NO}`,
      '今の load は線（50）の下（命令は判じない。待たせるかは DevOps Engineer メンバーが決める）',
      '記録: 書いていない（待たせた頼みは積まない。メンバーが頼み直す）',
    ]);
  });

  test.each([['software-engineer'], ['tpm'], [null]])('DevOps Engineer メンバーでなければ（%s）断る', (role) => {
    const { ctx } = setup(role);
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'build', until: '2026-12-23T14:40:00Z' }, LOAD)).toThrow(/roster heavy hold は DevOps Engineer メンバーの命令です/);
  });

  test('--until は UTC の形で今から 24 時間 60 分の内だけ（permit が 10 で出す空く時刻の上限）、Key と --what は 1 行に収まる字だけを受ける', () => {
    const { ctx } = setup();
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'build', until: '14:40' }, LOAD)).toThrow(/--until に、頼み直してよくなる時刻を UTC の形/);
    expect(() => heavyHold(ctx, 't-x;rm', { what: 'build', until: '2026-12-23T14:40:00Z' }, LOAD)).toThrow(/課題の Key は英数字と/);
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'a\nb', until: '2026-12-23T14:40:00Z' }, LOAD)).toThrow(/--what/);
    // 今（2026-12-23T14:00Z）より前と、24 時間 60 分より先は断る（review-5 の提案 2・review-6 の指摘 4）。
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'build', until: '2026-12-23T13:59:59Z' }, LOAD)).toThrow(/より前です/);
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'build', until: '2026-12-24T15:00:01Z' }, LOAD)).toThrow(/24 時間 60 分より先です/);
    expect(heavyHold(ctx, 't-x7k2', { what: 'build', until: '2026-12-24T15:00:00Z' }, LOAD)[0]).toMatch(/2026-12-24T15:00:00Z の後に/);
    expect(heavyHold(ctx, 't-x7k2', { what: 'build', until: NOW }, LOAD)[0]).toMatch(/2026-12-23T14:00:00Z の後に頼み直す/);
  });
});

describe('roster heavy permit', () => {
  test('過ぎていない許しが無ければ 1 行書き、始まり・いつまで・project・Key・何をが、手で書いていた行の形で残る', async () => {
    const { ctx, file } = setup();
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'e2e を 5 回', minutes: 45 }, LOAD);
    expect(r).toEqual({ code: 0, lines: ['答え: 割り当てる: t-x7k2 の CPU負荷が高い試し（e2e を 5 回）、2026-12-23T14:00:00Z から 2026-12-23T14:45:00Z まで（45 分）。HUMAN の手: 要りません（判じるのは DevOps）', '割り当てた: t-x7k2 の e2e を 5 回、2026-12-23T14:00:00Z から 2026-12-23T14:45:00Z まで（45 分）', '割り当ての始まり: 2026-12-23T14:00:00Z（答えに添える。早く止めた時に消す 1 行: roster heavy end t-x7k2 --from 2026-12-23T14:00:00Z）', `記録: ${file}`, '今の load（1 分）: 3.21'] });
    expect(readFileSync(file, 'utf8')).toBe(`${PERMITS_HEAD}\n- 2026-12-23T14:00:00Z 〜 2026-12-23T14:45:00Z | web-capture | t-x7k2 | e2e を 5 回\n`);
  });

  test('時刻の重なる許しが在れば、何も書かずに 10 で待たせ、重なる行と、空くいちばん早い始まりを出す', async () => {
    const { ctx, file } = setup();
    // 手で書いた行（頭の 1 行が無い、今までの形）も読む。
    const held = '- 2026-12-23T13:41:00Z 〜 2026-12-23T14:26:00Z | web-capture | t-xm8s | viewer の build を 3 回まで';
    writeFileSync(file, `${held}\n`);
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'e2e', minutes: 30 }, LOAD);
    expect(r).toEqual({ code: HEAVY_BUSY, lines: ['答え（約束しない時に写す）: 順番待ち（前の割り当てと重なる）: 前に 1 件（t-xm8s の viewer の build を 3 回まで、2026-12-23T14:26:00Z まで）。t-x7k2 の CPU負荷が高い試し（e2e）は 2026-12-23T14:26:00Z の後に頼み直す。HUMAN の手: 要りません（判じるのは DevOps）', '待たせる: 時刻の重なる割り当てが在る（何も書いていない）', held, '30 分の割り当てが入る、いちばん早い始まり: 2026-12-23T14:26:00Z（約束するなら --start 2026-12-23T14:26:00Z で打ち直し、出た「答え:」の行を写す。しないなら上の「答え」の行を写す）', '今の load（1 分）: 3.21'] });
    expect(readFileSync(file, 'utf8')).toBe(`${held}\n`);
  });

  test('いつまでが過ぎた行は消して、新しい行を書く（ちょうど過ぎた行も）', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い\n- 2026-12-23T13:00:00Z 〜 2026-12-23T14:00:00Z | ai | t-old2 | ちょうど\n');
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(0);
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build']);
  });

  // 前は読めない行が在る間は書かずに止まり、直されるまで DevOps Engineer メンバーが割り当てを書けなかった（local-35。push の待ちの local-32 にそろえる）。
  test('読めない行は飛ばして読んで書き、行は記録に残し、終わりに 1 行で知らせる（local-35）', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, `${PERMITS_HEAD}\n- 14:00 まで t-xm8s に許した\n- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い\n`);
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toMatch(/^答え: 割り当てる: t-x7k2 の/);
    // 過ぎた行は消し、読めない行は読めた行の後ろにそのまま残す（時刻を読めないので、過ぎたかも読めない）。
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build', '- 14:00 まで t-xm8s に許した']);
    expect(r.lines.filter(l => l.includes('読めない行'))).toEqual([`割り当ての記録（${file}）の読めない行 1 つを飛ばして読んだ（初めの行: - 14:00 まで t-xm8s に許した）。行は記録に残した。空きは読めた行だけで見たので、読めない行の割り当てとは重なりうる。roster heavy list の「読めない行」が本物の割り当てか（重なっていないか）を確かめ、片付けるなら roster heavy drop-bad --line '<行>' で消す（file を手で書かない）`]);
    expect(r.lines.at(-1)).toBe(r.lines.find(l => l.includes('読めない行')));
    // 次の permit でも行は 1 つのまま（書き直すたびに増やさない）。
    expect((await heavyPermit(ctx, 't-y8m3', { what: 'e2e', minutes: 10, start: '2026-12-23T14:10:00Z' }, LOAD)).code).toBe(0);
    expect(rows(file).filter(l => l === '- 14:00 まで t-xm8s に許した')).toHaveLength(1);
    expect(readPermits(dirname(file)).bad).toEqual(['- 14:00 まで t-xm8s に許した']);
  });

  test('読めない行が在っても、重なる割り当ては今までどおり待たせ、待たせる答えにも 1 行で知らせる（local-35）', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build\n- こわれた行\n- もう 1 つ\n');
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(r.code).toBe(HEAVY_BUSY);
    expect(r.lines.at(-1)).toMatch(/の読めない行 2 つを飛ばして読んだ（初めの行: - こわれた行）。行は記録に残した。/);
    expect(rows(file)).toEqual(['- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build', '- こわれた行', '- もう 1 つ']);
  });

  test('読めない行の知らせは、初めの行を 120 字で切る（push の待ちと同じ）', async () => {
    const { ctx, file } = setup();
    const long = `- ${'あ'.repeat(200)}`;
    writeFileSync(file, `${long}\n`);
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(r.lines.at(-1)).toContain(`（初めの行: ${long.slice(0, 120)}…）`);
    expect(rows(file)).toContain(long);
  });

  test('end・cancel も読めない行を飛ばして消し、行は記録に残し、1 行で知らせる（local-35）', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build\n- 2026-12-23T15:00:00Z 〜 2026-12-23T15:10:00Z | ai | t-later | e2e\n- こわれた行\n');
    const ended = await heavyEnd(ctx, 't-live', { from: '2026-12-23T13:50:00Z' });
    expect(ended.slice(0, 2)).toEqual(['消した:', '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build']);
    expect(ended.at(-1)).toMatch(/の読めない行 1 つを飛ばして読んだ（初めの行: - こわれた行）/);
    expect(rows(file)).toEqual(['- 2026-12-23T15:00:00Z 〜 2026-12-23T15:10:00Z | ai | t-later | e2e', '- こわれた行']);
    const cancelled = await heavyCancel(ctx, 't-later', { from: '2026-12-23T15:00:00Z' });
    expect(cancelled.at(-1)).toMatch(/の読めない行 1 つを飛ばして読んだ/);
    expect(rows(file)).toEqual(['- こわれた行']);
    // 合う行が無い時も、何も書き替えずに 1 行で知らせる。
    const none = await heavyEnd(ctx, 't-live', { from: '2026-12-23T13:50:00Z' });
    expect(none[0]).toBe('読めた行の過ぎていない割り当てに、t-live の 2026-12-23T13:50:00Z に始まる割り当ては無い（何も消していない。読めない行の中に在るかは確かめていない。下の 1 行と roster heavy list の「読めない行」を見る）');
    expect(none.at(-1)).toMatch(/の読めない行 1 つを飛ばして読んだ/);
  });

  test('回数の欄の壊れた行を end で名指すと、読めない行の中に在るかは確かめていないと出す（local-35 の review-1 の提案 3）', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | cargo test | kind=cargo runs=1５\n');
    const r = await heavyEnd(ctx, 't-live', { from: '2026-12-23T13:50:00Z' });
    expect(r[0]).toMatch(/^読めた行の過ぎていない割り当てに、t-live の .*読めない行の中に在るかは確かめていない/);
    expect(rows(file)).toHaveLength(1);
  });

  test('drop-bad は、鍵の中で字の合う読めない行を 1 つだけ消し、読めた行（過ぎた行も）は書き替えない（local-35 の review-1 の指摘 1）', async () => {
    const { ctx, base, file } = setup();
    const old = '- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い';
    const live = '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build';
    writeFileSync(file, `${PERMITS_HEAD}\n${old}\n- こわれた行\n${live}\n- もう 1 つ\n`);
    expect(await heavyDropBad(ctx, { line: '- こわれた行  ' })).toEqual(['消した（読めない行）: - こわれた行', '残りの読めない行 1 つ（roster heavy list で見る）']);
    expect(rows(file)).toEqual([old, live, '- もう 1 つ']);
    expect((await heavyDropBad(ctx, { line: '- こわれた行' }))[0]).toMatch(/^何も消していない: 読めない行に、この字の行は無い/);
    // 読めた行の字を渡しても消さない（読めた行は end・cancel で消す）。
    expect((await heavyDropBad(ctx, { line: live }))[0]).toMatch(/^何も消していない/);
    expect(await heavyDropBad(ctx, { line: '- もう 1 つ' })).toEqual(['消した（読めない行）: - もう 1 つ', '読めない行は、もう無い']);
    expect(readPermits(base).bad).toEqual([]);
    expect(rows(file)).toEqual([old, live]);
  });

  test.each([['software-engineer'], ['tpm'], [null]])('drop-bad は DevOps Engineer メンバーでなければ（%s）断り、何も書かない', async (role) => {
    const { ctx, file } = setup(role);
    writeFileSync(file, '- こわれた行\n');
    await expect(heavyDropBad(ctx, { line: '- こわれた行' })).rejects.toThrow(/roster heavy drop-bad は DevOps Engineer メンバーの命令です/);
    expect(rows(file)).toEqual(['- こわれた行']);
  });

  test('読めない行が無ければ、知らせの行は出さない', async () => {
    const { ctx } = setup();
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).lines.some(l => l.includes('読めない行'))).toBe(false);
    expect((await heavyEnd(ctx, 't-x7k2', { from: NOW })).some(l => l.includes('読めない行'))).toBe(false);
  });

  test.each([['software-engineer'], ['tpm'], [null]])('DevOps Engineer メンバーでなければ（%s）断り、何も書かない', async (role) => {
    const { ctx, file } = setup(role);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(TpmError);
    await expect(heavyEnd(ctx, 't-x7k2', { from: NOW })).rejects.toThrow(/DevOps Engineer メンバーの命令です/);
    await expect(heavyCancel(ctx, 't-x7k2', { from: NOW })).rejects.toThrow(/DevOps Engineer メンバーの命令です/);
    expect(existsSync(file)).toBe(false);
  });

  test.each([[0], [61], [600], [1.5], [Number.NaN]])('--minutes が 1〜60 の整数でなければ（%s）断る', async (minutes) => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build', minutes }, LOAD)).rejects.toThrow(/--minutes は 1〜60 の整数/);
    expect(existsSync(file)).toBe(false);
  });

  test('Key と --what は、記録の 1 行に収まる字だけを受ける', async () => {
    const { ctx } = setup();
    await expect(heavyPermit(ctx, 't-x | y', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(/課題の Key は英数字と/);
    await expect(heavyPermit(ctx, 't-x;rm', { what: 'build', minutes: 10 }, LOAD)).rejects.toThrow(/課題の Key は英数字と/);
    await expect(heavyEnd(ctx, '$(x)', { from: '2026-12-23T14:00:00Z' })).rejects.toThrow(/課題の Key は英数字と/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'a\nb', minutes: 10 }, LOAD)).rejects.toThrow(/--what/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: '  ', minutes: 10 }, LOAD)).rejects.toThrow(/--what/);
  });

  test('# を含む Key は受け、写して打つ end の 1 行では引用する', async () => {
    const { ctx } = setup();
    const r = await heavyPermit(ctx, 'roster#330', { what: 'build', minutes: 10 }, LOAD);
    expect(r.lines[2]).toBe('割り当ての始まり: 2026-12-23T14:00:00Z（答えに添える。早く止めた時に消す 1 行: roster heavy end \'roster#330\' --from 2026-12-23T14:00:00Z）');
  });

  // Z の無い時刻は、その環境の時刻帯で読まれる（JST なら 9 時間早い）。効いている許しを過ぎたと読んで上書きしない（review-3 の指摘 2）。
  test.each([
    ['いつまでに Z が無い', '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00 | ai | t-live | build'],
    ['始まりに Z が無い', '- 2026-12-23T13:50:00 〜 2026-12-23T14:30:00Z | ai | t-live | build'],
    ['日付だけ', '- 2026-12-23 〜 2026-12-24 | ai | t-live | build'],
    ['時刻帯のずれ付き', '- 2026-12-23T22:50:00+09:00 〜 2026-12-23T23:30:00+09:00 | ai | t-live | build'],
    ['実在しない日', '- 2026-02-30T13:50:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build'],
    ['いつまでが始まりより前', '- 2026-12-23T14:30:00Z 〜 2026-12-23T13:50:00Z | ai | t-live | build'],
    ['いつまでが始まりと同じ', '- 2026-12-23T14:30:00Z 〜 2026-12-23T14:30:00Z | ai | t-live | build'],
  ])('時刻が UTC の形でない行（%s）は読めない行で、過ぎたと読んで消さず、permit も end も飛ばして読む（local-35）', async (_, line) => {
    const { ctx, file } = setup();
    writeFileSync(file, `${line}\n`);
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).lines.at(-1)).toMatch(/の読めない行 1 つを飛ばして読んだ/);
    // 読めない行は割り当てと読まないので、end は消さない（行は残る）。
    expect((await heavyEnd(ctx, 't-live', { from: '2026-12-23T13:50:00Z' }))[0]).toMatch(/何も消していない。読めない行の中に在るかは確かめていない/);
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build', line]);
  });

  test('秒の小数の付いた UTC の時刻の行は読む', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T13:50:00.000Z 〜 2026-12-23T14:30:00.000Z | ai | t-live | build\n');
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(HEAVY_BUSY);
  });

  test('前のバージョンで書いた、何をに縦棒を含む行は、読み直しても何をの欄に残る（今は --what の「 | 」を断る。t-7pju）', () => {
    const { base, file } = setup();
    writeFileSync(file, `${PERMITS_HEAD}\n- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | clippy | build\n`);
    expect(readPermits(base).permits).toEqual([{ from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:10:00Z', project: 'web-capture', key: 't-x7k2', what: 'clippy | build' }]);
  });

  test('持ち主の process がもう居ない鍵は取り直し、手放した後に印を残さない', async () => {
    const { ctx, base } = setup();
    const lock = join(base, PERMITS_LOCK);
    mkdirSync(lock);
    writeFileSync(join(lock, `${DEAD}.gone`), String(DEAD));
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).code).toBe(0);
    expect(existsSync(lock) ? readdirSync(lock) : []).toEqual([]);
  });
});

describe('先の枠（--start）', () => {
  // DevOps Engineer メンバーが手で並べていた形（端が接する・何をに 〜 でない記号や括弧が入る）。字は作り物。
  const QUEUE = [
    '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:20:00Z | web-capture | t-aaaa | 使い捨ての crate の release build（cold 1 回・増分 8 回まで）。13:55Z に足した: 画面の build 1 回（14:20Z までに終わる時だけ）',
    '- 2026-12-23T14:20:00Z 〜 2026-12-23T14:25:00Z | web-capture | t-bbbb | viewer の build 1 回（前もって決めた枠）',
    '- 2026-12-23T15:00:00Z 〜 2026-12-23T16:00:00Z | ai | AI-12 | e2e 一式: stack:up → test:e2e を 1 度 → stack:down（前もって決めた枠）',
  ];
  const queued = (): ReturnType<typeof setup> => {
    const s = setup();
    writeFileSync(s.file, `${QUEUE.join('\n')}\n`);
    return s;
  };

  test('手で並べた枠を全て読み、間の空き（端が接する枠）に書き、始まりの順に並べる。ほかの行の字は変えない', async () => {
    const { ctx, file } = queued();
    expect(await heavyList(ctx, LOAD)).toEqual(['過ぎていない割り当て:', ...QUEUE, '今の load（1 分）: 3.21']);
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 35, start: '2026-12-23T14:25:00Z' }, LOAD);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toBe('答え: 割り当てる（先の割り当て）: t-x7k2 の CPU負荷が高い試し（build）、2026-12-23T14:25:00Z から 2026-12-23T15:00:00Z まで（35 分）。始まりの時刻に roster heavy list で自分の割り当てと load（50 未満）を見てから始める。HUMAN の手: 要りません（判じるのは DevOps）');
    expect(r.lines[1]).toBe('割り当てた: t-x7k2 の build、2026-12-23T14:25:00Z から 2026-12-23T15:00:00Z まで（35 分）');
    expect(rows(file)).toEqual([QUEUE[0], QUEUE[1], '- 2026-12-23T14:25:00Z 〜 2026-12-23T15:00:00Z | web-capture | t-x7k2 | build', QUEUE[2]]);
  });

  test.each([
    ['前の枠の終わりに 1 分重なる', '2026-12-23T14:24:00Z', 10, [1], '2026-12-23T14:25:00Z'],
    ['次の枠の頭に 1 分重なる', '2026-12-23T14:26:00Z', 35, [2], '2026-12-23T16:00:00Z'],
    ['枠の中に入る', '2026-12-23T15:10:00Z', 10, [2], '2026-12-23T16:00:00Z'],
    ['枠を丸ごと覆う', '2026-12-23T14:10:00Z', 30, [0, 1], '2026-12-23T14:25:00Z'],
    ['今から。空くのは 60 分取れる所', undefined, 60, [0, 1], '2026-12-23T16:00:00Z'],
  ])('重なれば（%s）書かずに 10 で、重なる行だけと、その長さが空くいちばん早い始まりを出す', async (_, start, minutes, hit, free) => {
    const { ctx, file } = queued();
    const before = readFileSync(file, 'utf8');
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes, ...(start === undefined ? {} : { start }) }, LOAD);
    expect(r.code).toBe(HEAVY_BUSY);
    expect(r.lines[0]).toMatch(new RegExp(`^答え（約束しない時に写す）: 順番待ち（前の割り当てと重なる）: 前に ${hit.length} 件（.*は ${free} の後に頼み直す。`));
    expect(r.lines.slice(2, -2)).toEqual(hit.map(i => QUEUE[i]));
    expect(r.lines.at(-2)).toContain(`いちばん早い始まり: ${free}（`);
    expect(readFileSync(file, 'utf8')).toBe(before);
    // 出した始まりは、そのまま通る。
    // 10 の後に --start で打ち直すと 0 になり、先の枠の答えの行が出る（review-3 の指摘 5）。
    const promised = await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes, start: free }, LOAD);
    expect(promised.code).toBe(0);
    expect(promised.lines[0]).toMatch(/^答え: 割り当てる（先の割り当て）: /);
  });

  test('先の枠が在っても、今からの枠が重ならなければ許す', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, `${QUEUE[2]}\n`);
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 60 }, LOAD)).code).toBe(0);
    expect(rows(file)).toHaveLength(2);
  });

  test.each([['2026-12-23T13:59:59Z', /今（2026-12-23T14:00:00Z）より前です。何も書いていません/], ['2026-12-23T14:30:00', /--start に、割り当ての始まりを UTC の形/], ['14:30', /--start に、割り当ての始まりを UTC の形/]])('今より前・UTC の形でない --start（%s）は断る', async (start, message) => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start }, LOAD)).rejects.toThrow(message);
    expect(existsSync(file)).toBe(false);
  });

  test('今と同じ秒の --start は、秒の端数が過ぎていても受ける', async () => {
    const { ctx } = setup('devops-engineer', '2026-12-23T14:00:00.900Z');
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-23T14:00:00Z' }, LOAD)).code).toBe(0);
  });

  test('24 時間より先の --start は断る（ちょうどは受ける）', async () => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2027-12-23T14:30:00Z' }, LOAD)).rejects.toThrow(/から 24 時間より先です。何も書いていません/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-24T14:00:01Z' }, LOAD)).rejects.toThrow(TpmError);
    expect(existsSync(file)).toBe(false);
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-24T14:00:00Z' }, LOAD)).code).toBe(0);
  });

  test('いつまでに秒の小数が在る行の後の空きは、秒に切り上げて出し、そのまま通る', async () => {
    const { ctx, file } = setup();
    writeFileSync(file, '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:30:00.500Z | ai | t-live | build\n');
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD)).lines.at(-2)).toContain('いちばん早い始まり: 2026-12-23T14:30:01Z（');
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-23T14:30:01Z' }, LOAD)).code).toBe(0);
  });

  test('cancel は始まる前の枠だけ、end は始まった枠だけを消し、逆なら何も書かずに訳を出す', async () => {
    const { ctx, file } = queued();
    expect(await heavyEnd(ctx, 'AI-12', { from: '2026-12-23T15:00:00Z' })).toEqual([expect.stringMatching(/^何も消していない: この割り当てはまだ始まっていない/), QUEUE[2]]);
    expect(await heavyCancel(ctx, 't-aaaa', { from: '2026-12-23T13:50:00Z' })).toEqual([expect.stringMatching(/^何も消していない: この割り当てはもう始まっている/), QUEUE[0]]);
    expect(readFileSync(file, 'utf8')).toBe(`${QUEUE.join('\n')}\n`);
    expect(await heavyCancel(ctx, 'AI-12', { from: '2026-12-23T15:00:00Z' })).toEqual(['消した:', QUEUE[2]]);
    expect(await heavyEnd(ctx, 't-aaaa', { from: '2026-12-23T13:50:00Z' })).toEqual(['消した:', QUEUE[0]]);
    expect(rows(file)).toEqual([QUEUE[1]]);
  });

  // 取り消した枠を同じ Key・同じ始まりで約束し直した後、取り消しの打ち直しが始まりの後に届いても、流している枠を消さない（review-5 の指摘 1）。
  test('遅れた取り消しの打ち直しは、約束し直して始まった枠を消さず、次の permit も 10 のまま', async () => {
    const { ctx, file } = setup();
    const at = (time: string): Context => ({ ...ctx, now: () => new Date(time) });
    const slot = { what: 'build', minutes: 30, start: '2026-12-23T15:00:00Z' };
    const from = { from: slot.start };
    expect((await heavyPermit(at('2026-12-23T14:00:00Z'), 't-x7k2', slot, LOAD)).code).toBe(0);
    expect((await heavyCancel(at('2026-12-23T14:05:00Z'), 't-x7k2', from))[0]).toBe('消した:');
    expect((await heavyPermit(at('2026-12-23T14:10:00Z'), 't-x7k2', slot, LOAD)).code).toBe(0);
    const again = rows(file);
    // ちょうど始まった時刻も、始まった枠と見る。
    for (const time of ['2026-12-23T15:00:00Z', '2026-12-23T15:05:00Z']) expect((await heavyCancel(at(time), 't-x7k2', from))[0]).toMatch(/^何も消していない/);
    expect(rows(file)).toEqual(again);
    expect((await heavyPermit(at('2026-12-23T15:06:00Z'), 't-other', { what: 'build', minutes: 10 }, LOAD)).code).toBe(HEAVY_BUSY);
  });
});

describe('roster heavy list・end', () => {
  test('list は、過ぎていない行と読めない行と今の load を出し、役割を問わない', async () => {
    const { ctx, file } = setup('software-engineer');
    expect(await heavyList(ctx, LOAD)).toEqual(['過ぎていない割り当て: 無し', '今の load（1 分）: 3.21']);
    const live = '- 2026-12-23T13:50:00Z 〜 2026-12-23T14:20:00Z | ai | t-live | build';
    writeFileSync(file, `- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い\n${live}\n- 形の違う行\n`);
    expect(await heavyList(ctx, LOAD)).toEqual(['過ぎていない割り当て:', live, '読めない行（roster heavy permit・end・cancel は飛ばして読み、記録に残す。片付けるなら roster heavy drop-bad --line \'<行>\'。file を手で書かない）:', '- 形の違う行', '今の load（1 分）: 3.21']);
  });

  test('end は、Key と始まりの両方が合う行だけを消し、その後は次の許しが通る', async () => {
    const { ctx, file } = setup();
    await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 30 }, LOAD);
    expect(await heavyEnd(ctx, 't-else', { from: '2026-12-23T14:00:00Z' })).toEqual(['過ぎていない割り当てに、t-else の 2026-12-23T14:00:00Z に始まる割り当ては無い（何も消していない。その割り当てはもう過ぎたか、消してある）']);
    // いつまでは合っても、始まりが違えば消さない。
    expect(await heavyEnd(ctx, 't-x7k2', { from: '2026-12-23T14:30:00Z' })).toEqual([
      '過ぎていない割り当てに、t-x7k2 の 2026-12-23T14:30:00Z に始まる割り当ては無い（何も消していない。その割り当てはもう過ぎたか、消してある）',
      't-x7k2 の今の行は、始まりが違う別の割り当てなので消さない。この行の時刻で打ち直さない:',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-x7k2 | build',
    ]);
    expect(rows(file)).toHaveLength(1);
    // 時刻の書き方が違っても、同じ時刻なら合う。
    expect(await heavyEnd(ctx, 't-x7k2', { from: '2026-12-23T14:00:00.000Z' })).toEqual(['消した:', '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-x7k2 | build']);
    expect(rows(file)).toEqual([]);
    expect((await heavyPermit(ctx, 't-next', { what: 'e2e', minutes: 5 }, LOAD)).code).toBe(0);
  });

  test.each([['14:00 から'], ['2026-12-23T14:00:00'], ['2026-12-23'], ['2026-12-23T23:00:00+09:00']])('end の --from が UTC の形の時刻でなければ（%s）断り、何も消さない', async (from) => {
    const { ctx, file } = setup();
    await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 30 }, LOAD);
    await expect(heavyEnd(ctx, 't-x7k2', { from })).rejects.toThrow(/--from に、消す割り当ての始まりを、UTC の形/);
    expect(rows(file)).toHaveLength(1);
  });

  test('end は、合う行が無ければ記録を書き替えない（過ぎた行も残す。次の permit が消す）', async () => {
    const { ctx, file } = setup();
    const text = '- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い\n- 2026-12-23T13:50:00Z 〜 2026-12-23T14:20:00Z | ai | t-live | build\n';
    writeFileSync(file, text);
    expect(await heavyEnd(ctx, 't-old1', { from: '2026-12-23T12:00:00Z' })).toHaveLength(1);
    expect(await heavyEnd(ctx, 't-live', { from: '2026-12-23T13:00:00Z' })).toHaveLength(3);
    expect(readFileSync(file, 'utf8')).toBe(text);
  });

  // 遅れて届いた「止めた」の知らせ（前の枠の end）で、後の許しを消すと、次の頼みが通ってCPU負荷が高い試しが重なる（review-1 の指摘 1）。
  test.each([
    ['同じメンバーの次の枠', 'web-capture'],
    ['別の project の同じ Key の枠', 'ai'],
  ])('前の枠の end は、%s を消さず、その後の permit も 10 のまま', async (_, laterProject) => {
    const first = setup();
    await heavyPermit(first.ctx, 't-x7k2', { what: '前の枠', minutes: 10 }, LOAD);
    // 前の枠（14:10 まで）が過ぎた後に、後の枠が許される。
    const later = '- 2026-12-23T14:15:00Z 〜 2026-12-23T14:45:00Z | ' + laterProject + ' | t-x7k2 | 後の枠';
    writeFileSync(first.file, `${later}\n`);
    const ctx: Context = { ...first.ctx, now: () => new Date('2026-12-23T14:20:00Z') };
    expect(await heavyEnd(ctx, 't-x7k2', { from: '2026-12-23T14:00:00Z' })).toEqual([
      '過ぎていない割り当てに、t-x7k2 の 2026-12-23T14:00:00Z に始まる割り当ては無い（何も消していない。その割り当てはもう過ぎたか、消してある）',
      't-x7k2 の今の行は、始まりが違う別の割り当てなので消さない。この行の時刻で打ち直さない:',
      later,
    ]);
    expect(rows(first.file)).toEqual([later]);
    expect((await heavyPermit(ctx, 't-other', { what: 'build', minutes: 10 }, LOAD)).code).toBe(HEAVY_BUSY);
    expect(rows(first.file)).toEqual([later]);
  });

  // 早く消した後に許し直した枠は、前の枠と同じいつまでになりうる（review-2 の指摘 1）。
  test('早く消した枠の end を打ち直しても、同じ Key・同じいつまでで許し直した行を消さず、次の permit も 10 のまま', async () => {
    const { ctx, file } = setup();
    const at = (time: string): Context => ({ ...ctx, now: () => new Date(time) });
    // 14:00 に 30 分（14:30 まで）→ 14:05 に止めて消す → 14:10 に同じ Key に 20 分（14:30 まで）。
    await heavyPermit(at('2026-12-23T14:00:00Z'), 't-x7k2', { what: '初めの枠', minutes: 30 }, LOAD);
    expect((await heavyEnd(at('2026-12-23T14:05:00Z'), 't-x7k2', { from: '2026-12-23T14:00:00Z' }))[0]).toBe('消した:');
    expect((await heavyPermit(at('2026-12-23T14:10:00Z'), 't-x7k2', { what: '許し直した枠', minutes: 20 }, LOAD)).code).toBe(0);
    const again = '- 2026-12-23T14:10:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-x7k2 | 許し直した枠';
    expect(await heavyEnd(at('2026-12-23T14:12:00Z'), 't-x7k2', { from: '2026-12-23T14:00:00Z' })).toHaveLength(3);
    expect(rows(file)).toEqual([again]);
    expect((await heavyPermit(at('2026-12-23T14:13:00Z'), 't-other', { what: 'build', minutes: 10 }, LOAD)).code).toBe(HEAVY_BUSY);
    expect(rows(file)).toEqual([again]);
  });

  test('生きた process が鍵を持ったままなら、待ちの長さの後に止まり、中の手を動かさず、記録も鍵も変えない', () => {
    const { base, file } = setup();
    const text = '- 2026-12-23T12:00:00Z 〜 2026-12-23T12:30:00Z | ai | t-old1 | 古い\n';
    writeFileSync(file, text);
    const lock = join(base, PERMITS_LOCK);
    mkdirSync(lock);
    // 持ち主は、この試験の process（生きている）。
    writeFileSync(join(lock, 'holder'), String(process.pid));
    let ran = false;
    expect(() => withPermitsLock(base, () => {
      ran = true;
    }, 100)).toThrow(/鍵（.*）を、100 ms の内に取れませんでした（pid \d+ が持っていた。何度打っても止まるなら、ps -p \d+ で .*）。何も書いていません/);
    expect(() => givePermit(base, { project: 'ai', key: 't-x7k2', what: 'build', minutes: 10 }, () => new Date(NOW), 100)).toThrow(TpmError);
    expect(ran).toBe(false);
    expect(readFileSync(file, 'utf8')).toBe(text);
    expect(readdirSync(lock)).toEqual(['holder']);
  });
});

describe('鍵の待ちの上限', () => {
  // 初めの 1 回で取れなかった後は、鍵が空いても、上限を過ぎていれば中の手を動かさない（review-3 の指摘 3）。
  test('上限を過ぎていれば、持ち主の居ない鍵を片付けた後でも、中の手を動かさずに止まる', () => {
    const { base, file } = setup();
    const lock = join(base, PERMITS_LOCK);
    mkdirSync(lock);
    writeFileSync(join(lock, `${DEAD}.gone`), String(DEAD));
    let ran = false;
    expect(() => withPermitsLock(base, () => {
      ran = true;
    }, 0)).toThrow(/0 ms の内に取れませんでした/);
    expect(ran).toBe(false);
    expect(existsSync(file)).toBe(false);
    // 片付いた鍵は、次の命令がすぐ取れる。
    expect(withPermitsLock(base, () => 'ran', 0)).toBe('ran');
  });
});

/** 子の process の終わりを待ち、終了コードと標準出力を返す。 */
function finished(child: ReturnType<typeof spawn>): Promise<{ code: number | null, out: string }> {
  let out = '';
  child.stdout?.on('data', (d: Buffer) => {
    out += d.toString();
  });
  return new Promise(done => child.on('close', code => done({ code, out })));
}

describe('同じ時に 2 人が判じても、重なる許しは 1 件だけ（t-u523）', () => {
  // 2 つ目は、重なる先の枠（始まりが 1 分ずつ違う）を取り合う。
  test.each([['今から', 'undefined'], ['先の枠', 'Date.now() + 3600_000 + I * 60_000'], ['今から（もう 1 度）', 'undefined']])('同じ時刻に givePermit を打つ process 6 つのうち、書けるのはちょうど 1 つ（%s）', async (_, slot) => {
    const { base, file } = setup();
    // 子は、同じ時刻（start）まで待ってから打つ（起きる速さの差を消して、読み書きを重ねる）。
    const start = Date.now() + 1500;
    const code = (i: number): string => `
      const { givePermit } = await import(${JSON.stringify(SRC)});
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ${start} - Date.now()));
      const r = givePermit(${JSON.stringify(base)}, { project: 'p${i}', key: 't-k${i}', what: 'build', minutes: 30, start: ${slot.replace('I', String(i))} }, () => new Date());
      process.stdout.write(r.kind);
    `;
    // roster の環境変数を渡さない（本物の状態の folder を読み書きしない。tasks/lessons.md）。
    const env = { PATH: process.env.PATH ?? '', HOME: tmpdir() };
    const results = await Promise.all([0, 1, 2, 3, 4, 5].map(i => finished(spawn(process.execPath, ['--input-type=module', '-e', code(i)], { env, stdio: ['ignore', 'pipe', 'inherit'] }))));
    expect(results.map(r => r.code)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(results.map(r => r.out).sort()).toEqual(['busy', 'busy', 'busy', 'busy', 'busy', 'given']);
    expect(rows(file)).toHaveLength(1);
  });

  test('別の project の DevOps Engineer メンバー 2 人が同じ時に roster heavy permit を打つと、1 人が 0・もう 1 人が 10 で、行は 1 つ', async () => {
    const { base, file } = setup();
    const root = dirname(base);
    const member = (name: string, key: string): ReturnType<typeof spawn> => {
      const project = join(root, name);
      const state = join(base, name);
      mkdirSync(project, { recursive: true });
      mkdirSync(state, { recursive: true });
      const env = { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(root, 'xdg-state'), XDG_DATA_HOME: join(root, 'xdg-data'), HOME: join(root, 'home'), ROSTER_PROJECT: project, ROSTER_STATE: state, ROSTER_ROLE: 'devops-engineer' };
      return spawn(ENTRY, ['heavy', 'permit', key, '--what', 'e2e を 5 回', '--minutes', '30'], { cwd: project, env, stdio: ['ignore', 'pipe', 'inherit'] });
    };
    const results = await Promise.all([finished(member('ai', 't-aaaa')), finished(member('web-capture', 't-bbbb'))]);
    expect(results.map(r => r.code).sort()).toEqual([0, HEAVY_BUSY]);
    expect(results.find(r => r.code === 0)?.out).toMatch(/^答え: 割り当てる: t-(aaaa|bbbb) の CPU負荷が高い試し（e2e を 5 回）、[^\n]*\n割り当てた: t-(aaaa|bbbb) の e2e を 5 回、/);
    expect(results.find(r => r.code === HEAVY_BUSY)?.out).toMatch(/^答え（約束しない時に写す）: 順番待ち（前の割り当てと重なる）: [^\n]*\n待たせる: /);
    expect(rows(file)).toHaveLength(1);
    expect(rows(file)[0]).toMatch(/ \| (ai \| t-aaaa|web-capture \| t-bbbb) \| e2e を 5 回$/);
  });
});

describe('push を待たせる印（--holds-pushes。t-7pju）', () => {
  test('印を付けた枠は、行の終わりに印を書き、読む時は「何を」から除く。答え・list にも出す', async () => {
    const { ctx, file, base } = setup();
    const r = await heavyPermit(ctx, 't-e2e', { what: 'browserhive の e2e 一式', minutes: 40, holdsPushes: true }, LOAD);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toContain('（40 分）。push を待たせる割り当て（早く終えたら roster heavy return で返す）。');
    expect(r.lines[1]).toContain('push を待たせる印を付けた');
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:40:00Z | web-capture | t-e2e | browserhive の e2e 一式 | push を待たせる']);
    expect(readPermits(base).permits).toEqual([{ from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:40:00Z', project: 'web-capture', key: 't-e2e', what: 'browserhive の e2e 一式', holdsPushes: true }]);
    expect((await heavyList(ctx, LOAD))[1]).toMatch(/ \| browserhive の e2e 一式 \| push を待たせる$/);
  });

  test('印の無い枠は今の行の形のまま', async () => {
    const { ctx, file, base } = setup();
    await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10 }, LOAD);
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build']);
    expect(readPermits(base).permits[0]?.holdsPushes).toBeUndefined();
  });

  test('印の付いた行は、ほかの許しを書き直しても残る（前のバージョンの読み手も「何を」の続きに読み、そのまま書く形）', async () => {
    const { ctx, file } = setup();
    await heavyPermit(ctx, 't-e2e', { what: 'e2e 一式', minutes: 20, holdsPushes: true }, LOAD);
    await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, start: '2026-12-23T14:30:00Z' }, LOAD);
    expect(rows(file)).toEqual([
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:20:00Z | web-capture | t-e2e | e2e 一式 | push を待たせる',
      '- 2026-12-23T14:30:00Z 〜 2026-12-23T14:40:00Z | web-capture | t-x7k2 | build',
    ]);
  });

  test('--what に「 | 」を入れると断る（うっかりの印・欄の読み違えを防ぐ）', async () => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'build | push を待たせる', minutes: 10 }, LOAD)).rejects.toThrow(/「 \| 」/);
    expect(() => heavyHold(ctx, 't-x7k2', { what: 'a | b', until: '2026-12-23T15:00:00Z' }, LOAD)).toThrow(/「 \| 」/);
    expect(existsSync(file)).toBe(false);
    // 前後に空白の無い縦棒（命令の a|b）は通す。
    expect((await heavyPermit(ctx, 't-x7k2', { what: 'a|b', minutes: 10 }, LOAD)).code).toBe(0);
  });
});

describe('種と回数の欄（--kind・--runs・--per30。t-mjns 段 2）', () => {
  // 前のバージョンの readPermits の読み方（印を行の終わりの字で見分け、ほかは「何を」に読む）。前のバージョンの roster が欄を書いた行を読んでも、印を読み落とさないことを見る。
  const ROW = /^- (\S+) 〜 (\S+) \| (.*?) \| (.*?) \| (.*)$/;
  const oldRead = (line: string) => {
    const what = ROW.exec(line)?.[5] ?? '';
    const holds = what.endsWith(' | push を待たせる');
    const rest = holds ? what.slice(0, -' | push を待たせる'.length) : what;
    const raw = rest.endsWith(' | 素で打つ');
    return { what: raw ? rest.slice(0, -' | 素で打つ'.length) : rest, raw, holds };
  };

  test('欄は「何を」の直後・印の前に書き、読む時は欄に分ける。答え・list にも出す', async () => {
    const { ctx, file, base } = setup();
    const r = await heavyPermit(ctx, 't-x7k2', { what: 'capture-deck の cargo test', minutes: 60, kind: ['cargo'], runs: '15', per30: '8', raw: true, holdsPushes: true }, LOAD);
    expect(r.code).toBe(0);
    expect(r.lines[0]).toContain('（60 分）。種 cargo・15 度まで・30 分に 8 度まで。素で打つ割り当て');
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T15:00:00Z | web-capture | t-x7k2 | capture-deck の cargo test | kind=cargo runs=15 per30=8 | 素で打つ | push を待たせる']);
    expect(readPermits(base).permits).toEqual([{ from: '2026-12-23T14:00:00Z', until: '2026-12-23T15:00:00Z', project: 'web-capture', key: 't-x7k2', what: 'capture-deck の cargo test', kinds: ['cargo'], runs: 15, per30: 8, raw: true, holdsPushes: true }]);
    expect((await heavyList(ctx, LOAD))[1]).toContain('| kind=cargo runs=15 per30=8 | 素で打つ | push を待たせる');
    // 前のバージョンの読み手は、欄を「何を」の続きに読み、印は全て読める。
    expect(oldRead(rows(file)[0] ?? '')).toEqual({ what: 'capture-deck の cargo test | kind=cargo runs=15 per30=8', raw: true, holds: true });
  });

  test('欄はどれも省ける。いくつもの種・container は image と読む。欄の無い行は前の形のまま', async () => {
    const { ctx, file, base } = setup();
    await heavyPermit(ctx, 't-x7k2', { what: 'build', minutes: 10, kind: ['cargo,container', 'vitest'] }, LOAD);
    await heavyPermit(ctx, 't-y', { what: 'e2e', minutes: 10, start: '2026-12-23T14:10:00Z', per30: '3' }, LOAD);
    await heavyPermit(ctx, 't-z', { what: 'plain', minutes: 10, start: '2026-12-23T14:20:00Z' }, LOAD);
    expect(rows(file)).toEqual([
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | web-capture | t-x7k2 | build | kind=cargo,image,vitest',
      '- 2026-12-23T14:10:00Z 〜 2026-12-23T14:20:00Z | web-capture | t-y | e2e | per30=3',
      '- 2026-12-23T14:20:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-z | plain',
    ]);
    expect(readPermits(base).permits.map(p => [p.kinds, p.runs, p.per30])).toEqual([[['cargo', 'image', 'vitest'], undefined, undefined], [undefined, undefined, 3], [undefined, undefined, undefined]]);
  });

  test('旗の字が違えば断り、何も書かない', async () => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, kind: ['cargoo'] }, LOAD)).rejects.toThrow(/--kind の種 cargoo を知りません/);
    // shot は割り当ての種（local-91 の B-2。前は型の表に無い種として断った）。知らない名は今までどおり断る。
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, kind: ['shots'] }, LOAD)).rejects.toThrow(/--kind の種 shots を知りません/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, runs: '0' }, LOAD)).rejects.toThrow(/--runs は 1〜99 の整数/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, runs: '100' }, LOAD)).rejects.toThrow(/--runs は 1〜99 の整数/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, per30: '1.5' }, LOAD)).rejects.toThrow(/--per30 は 1〜99 の整数/);
    await expect(heavyPermit(ctx, 't-x7k2', { what: 'b', minutes: 10, runs: '5', per30: '8' }, LOAD)).rejects.toThrow(/--per30（8）を --runs（5）より多く/);
    expect(existsSync(file)).toBe(false);
  });

  test('読めない欄の段が在る行は、全て読めない行にする（緩む側に倒さない。review-14 の指摘 3）', () => {
    const { base, file } = setup();
    mkdirSync(dirname(file), { recursive: true });
    const bad = [
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-a | cargo test | runs=1５',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-b | cargo test | kind=cargoo',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-c | cargo test | per30= | 素で打つ',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-d | cargo test | runs=3 runs=4',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-e | cargo test | runs=3 per30=4',
      '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-f | cargo test | kind=cargo jobs=4',
    ];
    const good = '- 2026-12-23T14:00:00Z 〜 2026-12-23T14:10:00Z | p | t-g | a | b | c';
    writeFileSync(file, `${PERMITS_HEAD}\n${[...bad, good].join('\n')}\n`);
    const r = readPermits(base);
    expect(r.bad).toEqual(bad);
    // 欄の頭で始まらない段は、前のとおり「何を」の続き。
    expect(r.permits.map(p => p.what)).toEqual(['a | b | c']);
  });
});

describe('軽い割り当て（--light。local-5）', () => {
  /** 前のバージョンの readPermits の読み方（終わりの段が欄なら欄、印は行の終わりの字。ほかは「何を」）。 */
  const oldRead = (line: string) => {
    const body = /^- \S+ 〜 \S+ \| .*? \| .*? \| (.*)$/.exec(line)?.[1] ?? '';
    const cut = body.lastIndexOf(' | ');
    const tail = cut < 0 ? '' : body.slice(cut + 3);
    return /^(kind|runs|per30)=/.test(tail) ? { what: body.slice(0, cut), limits: tail } : { what: body, limits: undefined };
  };
  const light = (ctx: Context, key: string, over: { start?: string, minutes?: number, kind?: string[] } = {}, load = LOAD) =>
    heavyPermit(ctx, key, { what: `${key} の試験`, minutes: over.minutes ?? 30, kind: over.kind ?? ['cargo'], light: true, ...(over.start === undefined ? {} : { start: over.start }) }, load);

  test('印は「何を」と欄の間に書き、読む時は light と読む。前のバージョンは印を「何を」の続きに読み、欄は読める（重い割り当てとして重ねない）', async () => {
    const { ctx, file, base } = setup();
    const r = await light(ctx, 't-a');
    expect(r.code).toBe(0);
    expect(r.lines[0]).toContain('軽い割り当て（別の Key の軽い割り当て 1 つと重ねてよい');
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-a | t-a の試験 | 軽い | kind=cargo']);
    expect(readPermits(base).permits).toEqual([{ from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:30:00Z', project: 'web-capture', key: 't-a', what: 't-a の試験', light: true, kinds: ['cargo'] }]);
    expect(oldRead(rows(file)[0] ?? '')).toEqual({ what: 't-a の試験 | 軽い', limits: 'kind=cargo' });
    // 種と回数の欄の在る行も、前のバージョンが読んで書き直した字（「何を」 | 欄）は元の行と同じ（印を落とさない）。
    await heavyPermit(ctx, 't-b', { what: 'b', minutes: 10, kind: ['vitest'], runs: '2', light: true, start: '2026-12-23T14:00:01Z' }, LOAD);
    const row = rows(file)[1] ?? '';
    expect(row).toBe('- 2026-12-23T14:00:01Z 〜 2026-12-23T14:10:01Z | web-capture | t-b | b | 軽い | kind=vitest runs=2');
    const old = oldRead(row);
    expect(`- 2026-12-23T14:00:01Z 〜 2026-12-23T14:10:01Z | web-capture | t-b | ${old.what} | ${old.limits ?? ''}`).toBe(row);
  });

  test('別の Key の軽い割り当て 1 つとは重ね、3 つ目と重い割り当て・同じ Key は待たせる', async () => {
    const { ctx, file } = setup();
    await light(ctx, 't-a');
    // 同じ秒は断る（後の枠を 1 つに決めるため）。空くのは相手の始まりの 1 秒後。
    const same = await light(ctx, 't-b');
    expect(same.code).toBe(HEAVY_BUSY);
    expect(same.lines.join('\n')).toContain('2026-12-23T14:00:01Z');
    expect((await light(ctx, 't-b', { start: '2026-12-23T14:00:01Z' })).code).toBe(0);
    expect((await light(ctx, 't-c', { start: '2026-12-23T14:05:00Z' })).code).toBe(HEAVY_BUSY);
    expect((await light(ctx, 't-a', { start: '2026-12-23T14:30:00Z' })).code).toBe(0);
    expect((await heavyPermit(ctx, 't-d', { what: 'release', minutes: 10, start: '2026-12-23T14:20:00Z' }, LOAD)).code).toBe(HEAVY_BUSY);
    expect(rows(file)).toHaveLength(3);
  });

  test('重い割り当て（種の無い枠・image の割り当て）とは重ねない。軽い割り当てを頼んでも、重い割り当ての後を空きに出す', async () => {
    const { ctx } = setup();
    await heavyPermit(ctx, 't-a', { what: 'image', minutes: 30, kind: ['image'] }, LOAD);
    const r = await light(ctx, 't-b');
    expect(r.code).toBe(HEAVY_BUSY);
    expect(r.lines.join('\n')).toContain('2026-12-23T14:30:00Z');
  });

  test('先に約束した軽い割り当ての始まりの前でも、重なる時刻に入れる（後から始まる割り当ては先に約束した方）', async () => {
    const { ctx, base } = setup();
    await light(ctx, 't-a', { start: '2026-12-23T14:10:00Z' });
    expect((await light(ctx, 't-b')).code).toBe(0);
    const [b, a] = readPermits(base).permits;
    expect([b?.key, a?.key]).toEqual(['t-b', 't-a']);
  });

  test(`2 つ目は、鍵の中で読んだ load が ${LIGHT_LOAD} 以上なら書かずに待たせる（1 つ目は load を見ない）`, async () => {
    const { ctx, file } = setup();
    expect((await light(ctx, 't-a', {}, () => 30)).code).toBe(0);
    const r = await light(ctx, 't-b', { start: '2026-12-23T14:00:01Z' }, () => 20);
    expect(r.code).toBe(HEAVY_BUSY);
    expect(r.lines[0]).toContain('軽い割り当てを重ねるのは load 20 未満の時だけ');
    expect(rows(file)).toHaveLength(1);
    expect((await light(ctx, 't-b', { start: '2026-12-23T14:00:01Z' }, () => 19.9)).code).toBe(0);
  });

  test('撮りだけの軽い割り当て（--kind shot）は置け、ほかの種の軽い割り当てと重ねるが、playwright の軽い割り当てとは重ねない（local-91 の B-2）', async () => {
    const { ctx, file } = setup();
    expect((await light(ctx, 't-a', { kind: ['shot'] })).code).toBe(0);
    expect(rows(file)[0]).toContain('| 軽い | kind=shot');
    const clash = await light(ctx, 't-b', { kind: ['playwright'], start: '2026-12-23T14:00:01Z' });
    expect(clash.code).toBe(HEAVY_BUSY);
    expect((await light(ctx, 't-c', { kind: ['vitest'], start: '2026-12-23T14:00:01Z' })).code).toBe(0);
    expect(rows(file)).toHaveLength(2);
  });

  test('--light は種が要り、種は cargo・vitest・playwright だけ。--raw・--holds-pushes とは並べない。手で書いた形の外れた行は読めない行', async () => {
    const { ctx, file, base } = setup();
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, light: true }, LOAD)).rejects.toThrow(/--light には --kind が要ります/);
    await expect(light(ctx, 't-a', { kind: ['image'] })).rejects.toThrow(/--light の種は cargo・vitest・playwright・shot だけ/);
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, light: true, kind: ['vitest'], raw: true }, LOAD)).rejects.toThrow(/並べられません/);
    writeFileSync(file, `${PERMITS_HEAD}\n- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-a | x | 軽い\n- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-b | x | 軽い | kind=image\n`);
    expect(readPermits(base).bad).toHaveLength(2);
  });
});

describe('名指しの割り当て（--pair。local-91 の C）', () => {
  // 手の道の命令は名指しを断るので、記録の口（givePermit。サービスの道の写しと同じ行）で置く。
  const pair = (base: string, key: string, start?: string) =>
    givePermit(base, { project: 'web-capture', key, what: `${key} の試験`, minutes: 30, kinds: ['cargo'], pair: true, ...(start === undefined ? {} : { start: Date.parse(start) }) }, () => new Date(NOW), undefined, LOAD);

  test('印は軽い割り当てと同じ所に書き、読む時は pair と読む', () => {
    const { file, base } = setup();
    expect(pair(base, 't-a').kind).toBe('given');
    expect(rows(file)).toEqual(['- 2026-12-23T14:00:00Z 〜 2026-12-23T14:30:00Z | web-capture | t-a | t-a の試験 | 名指し | kind=cargo']);
    expect(readPermits(base).permits).toEqual([{ from: '2026-12-23T14:00:00Z', until: '2026-12-23T14:30:00Z', project: 'web-capture', key: 't-a', what: 't-a の試験', pair: true, kinds: ['cargo'] }]);
  });

  test('手の道は、残った名指しの行の上に軽い割り当てを重ねず、その行の空く時刻を出す。名指しの無い割り当てとも重ねない', async () => {
    // 手の道は相手の軽い形の外の回を見ないので、サービスの道から残った名指しの行は重ねてよい相手に数えない（local-91 の review-14 の提案 1）。
    const { ctx, file, base } = setup();
    pair(base, 't-a');
    const light = givePermit(base, { project: 'web-capture', key: 't-b', what: 'b', minutes: 10, kinds: ['vitest'], light: true, start: Date.parse('2026-12-23T14:00:01Z') }, () => new Date(NOW), undefined, LOAD);
    expect(light).toMatchObject({ kind: 'busy', free: '2026-12-23T14:30:00Z' });
    expect((await heavyPermit(ctx, 't-b', { what: 'b', minutes: 10, kind: ['vitest'], light: true, start: '2026-12-23T14:00:01Z' }, LOAD)).code).toBe(HEAVY_BUSY);
    expect(pair(base, 't-c', '2026-12-23T14:05:00Z').kind).toBe('busy');
    expect((await heavyPermit(ctx, 't-d', { what: 'd', minutes: 10, kind: ['cargo'], start: '2026-12-23T14:40:00Z' }, LOAD)).code).toBe(0);
    expect(pair(base, 't-e', '2026-12-23T14:45:00Z').kind).toBe('busy');
    expect(rows(file)).toHaveLength(2);
  });

  test('--pair は種が要り、種は --light と同じ。--light・--raw・--holds-pushes とは並べない。手の道の間は置かない', async () => {
    const { ctx, file } = setup();
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, pair: true }, LOAD)).rejects.toThrow(/--pair には --kind が要ります/);
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, pair: true, kind: ['image'] }, LOAD)).rejects.toThrow(/--pair の種は/);
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, pair: true, light: true, kind: ['cargo'] }, LOAD)).rejects.toThrow(/--light と並べられません/);
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, pair: true, kind: ['cargo'], holdsPushes: true }, LOAD)).rejects.toThrow(/並べられません/);
    await expect(heavyPermit(ctx, 't-a', { what: 'x', minutes: 10, pair: true, kind: ['cargo'] }, LOAD)).rejects.toThrow(/サービスの道の間だけ置けます/);
    expect(existsSync(file) ? rows(file) : []).toHaveLength(0);
  });
});
