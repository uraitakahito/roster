// 届かないまま残った頼みの見回り（t-6294 PR B。commands/stale-mail.ts）。受け箱に 15 分より長く残り、受け手の会話の記録が 10 分より動いていない物を、
// 1 通に 1 度だけ台帳に書き、班の TPM メンバーに知らせる。
import { mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { hello } from '../src/commands/role-side.ts';
import { notify } from '../src/commands/messages.ts';
import { reviewList } from '../src/commands/review.ts';
import { boxedIds, sameKeyMarks, staleMail, STALE_TAG, transcriptOf } from '../src/commands/stale-mail.ts';
import { roles } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { ledger, readIncidents } from '../src/incidents.ts';
import { waiterFile, writeClaim } from '../src/mail.ts';
import { selfParty } from '../src/party.ts';
import { staffKey, writeRole } from '../src/roster.ts';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { world } from './helpers.ts';
import { claim, natsWorld } from './mail-helpers.ts';

/** 世界の今（helpers.ts の world）。置いた物の時刻は、これになる。 */
const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const MIN = 60_000;

/** 今から after ミリ秒後の周り（見回りを打つ時刻）。 */
const later = (ctx: Context, after: number): Context => ({ ...ctx, now: () => new Date(NOW + after) });

/** 会話の記録の file を作り、書いた時刻を NOW から ago ミリ秒前にする。 */
function transcriptAgo(ago: number): string {
  const file = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-stale-'))), 's.jsonl');
  writeFileSync(file, '{}\n');
  const t = (NOW - ago) / 1000;
  utimesSync(file, t, t);
  return file;
}

const stale = (ctx: Context): number => readIncidents(ctx).filter(i => i.tags.includes(STALE_TAG)).length;

/** 待つ者の印（transcript は、ago ミリ秒前に書かれた会話の記録）。pid の居る・居ないは、試験が procs で決める。 */
function mark(ctx: Context, ago: number, pid = 900): void {
  ctx.state.write(waiterFile('t-x7k2'), { pid, started: `started-${pid}`, transcript: transcriptAgo(ago) });
}

describe('届かない頼みの見回り（staleMail）', () => {
  test('受け箱に 16 分残り、受け手が 11 分手を止め、待つ者が居ない: 台帳に 1 件書き、行を出す。同じ id は 2 度書かない', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    const out = await staleMail(later(w.tpm, 16 * MIN), { sweep: false });
    const incident = readIncidents(w.tpm).at(-1);
    expect(incident).toMatchObject({ key: 't-x7k2', type: 'reliability', tags: [STALE_TAG], source: 'report' });
    expect(incident?.text).toContain('t-x7k2 宛ての【notify】');
    expect(incident?.text).toContain('が 16 分届いていない。待つ者が居ない・会話の記録は 27 分動いていない。');
    expect(incident?.text).toContain('手: 受け手を閉じて起こし直す（roster close t-x7k2 → roster assign t-x7k2 --role software-engineer）。');
    // 名乗りが無いので、人の 1 行では渡らない（添えない）。
    expect(incident?.text).not.toContain('人が 1 行');
    const line = out.find(l => l.startsWith('届かない頼み: '));
    expect(line?.endsWith(`台帳 #${incident?.n}`)).toBe(true);
    // 【incident】は送らない（見回りを打った TPM 側の行の出力に出す。台帳 #2708 の Director の決め）。
    expect(w.posted('tpm').filter(m => m.text.startsWith('【incident】'))).toEqual([]);
    // 5 分の内は見回らない。過ぎても同じ id は 2 度書かない。
    expect((await staleMail(later(w.tpm, 18 * MIN), { sweep: false })).some(l => l.startsWith('届かない頼み'))).toBe(false);
    expect((await staleMail(later(w.tpm, 30 * MIN), { sweep: true })).some(l => l.startsWith('届かない頼み'))).toBe(false);
    expect(stale(w.tpm)).toBe(1);
  });

  test('待つ者が生きていても、16 分残って手を止めていれば知らせる（字を分ける）。名乗りが効いていれば、人の 1 行を添える', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    w.procs.add(900);
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await staleMail(later(w.tpm, 16 * MIN), { sweep: false });
    const text = readIncidents(w.tpm).at(-1)?.text ?? '';
    expect(text).toContain('待つ者は居るが渡せていない');
    expect(text).toContain('名乗りが効いているので、受け手の居場所で人が 1 行打っても渡る');
  });

  test('14 分では知らせない。手を動かしている（会話の記録が 10 分の内）受け手も知らせない', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await staleMail(later(w.tpm, 14 * MIN), { sweep: true });
    expect(stale(w.tpm)).toBe(0);
    // 会話の記録が、見回りの 5 分前に書かれた（手を動かしている）。
    mark(w.tpm, -11 * MIN);
    await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(stale(w.tpm)).toBe(0);
  });

  test('会話の記録の path を引けない（印も session の記録も無い）: 知らせて「見ていない」を添える', async () => {
    const w = await natsWorld();
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(readIncidents(w.tpm).at(-1)?.text).toContain('待つ者が居ない・手を動かしているかは見ていない（会話の記録の path を引けない）。');
  });

  test('見つけた時の同じ Key の名乗りと印を台帳に写す（Key と同じ名か、Key に __ を続けて始まる名だけ）', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    const other = { party: selfParty(w.se.env), session: 's-1', pid: 300, started: 'started-300', from: 'CLAUDE_PID' as const, at: '2026-11-20T11:00:00.000Z' };
    writeClaim(w.tpm, { ...other, name: 't-x7k2__L9' });
    writeClaim(w.tpm, { ...other, name: 't-x7k2x__L9' });
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    const text = readIncidents(w.tpm).at(-1)?.text ?? '';
    expect(text).toContain('"t-x7k2__L9"');
    expect(text).not.toContain('t-x7k2x__L9');
    expect(Object.keys(sameKeyMarks(w.tpm, 't-x7k2').waiters)).toEqual(['t-x7k2']);
  });

  test('台帳が使えない間（戻している）は見送り、呼んだ命令を止めない。台帳に書く所で落ちても、行で知らせて止めない（review-6 の指摘 2）', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    ledger(w.tpm).write('migrated.jsonc', { status: 'undoing', at: new Date(NOW).toISOString(), by: { by: 'tpm', role: 'tpm' }, keep: 'p' });
    expect(await staleMail(later(w.tpm, 16 * MIN), { sweep: true })).toEqual([]);
    ledger(w.tpm).remove('migrated.jsonc');
    // 配りの口が落ちる形: 読む所で落ちた（印も書かない。次の回にまた見る）。
    const broken = { ...later(w.tpm, 16 * MIN), mailroom: () => Promise.reject(new Error('down')) };
    expect(await staleMail(broken, { sweep: true })).toEqual([]);
    // 書く所で落ちた（state が書けない）: 見送った行を出して止めない。
    const full = (): never => {
      throw new Error('disk full');
    };
    const failing: Context = { ...later(w.tpm, 16 * MIN), state: Object.assign(Object.create(w.tpm.state) as Context['state'], { write: full }) };
    expect(await staleMail(failing, { sweep: true })).toEqual(['届かない頼みの見回りを見送った（disk full）']);
    expect(await staleMail(later(w.tpm, 16 * MIN), { sweep: true })).toHaveLength(1);
  });

  test('受け手が TPM メンバーでも、組織の見回りは見る（台帳と出す行）', async () => {
    const w = await natsWorld();
    const tpmBox = 'tpm';
    await (await w.tpm.mailroom()).put({ id: 'm-tpm', from: 'SWE', to: tpmBox, text: '【ask-tpm】問い', labels: { heading: 'ask-tpm' } });
    const out = await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(out.find(l => l.startsWith('届かない頼み: project｜Technical Program Manager（TPM 側） 宛ての【ask-tpm】'))).toBeDefined();
  });
});

describe('見回りの範囲（台帳 #2708 の Director の決め）', () => {
  test('部下の TPM メンバーは自分の班の行だけを見る。Director は組織のみなを見る。台帳はどちらが見つけても 1 度', async () => {
    const w = world({ org: true, messages: 'nats' }, {}, {}, { name: 'engineering', handOver: false });
    const aiDir = join(dirname(w.project), 'ai');
    mkdirSync(join(aiDir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(aiDir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file', messages: 'nats' }));
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    const row = { addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { key: 'tpm/ai', role: 'tpm', title: 'ai｜Technical Program Manager', cwd: aiDir, team: aiDir, boss: 'director', ...row });
    writeRole(w.tpm, { key: 'a-1', role: 'software-engineer', title: 'SWE a-1', cwd: aiDir, boss: 'tpm/ai', address: 'file:a1', ...row });
    writeRole(w.tpm, { key: 'e-1', role: 'software-engineer', title: 'SWE e-1', cwd: w.project, address: 'file:e1', ...row });
    const ai = w.role('tpm/ai', 'file:ai', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: aiDir });
    const room = await w.tpm.mailroom();
    for (const to of ['a-1', 'e-1']) {
      w.tpm.state.write(waiterFile(to), { pid: 900, started: 'started-900', transcript: transcriptAgo(11 * MIN) });
      await room.put({ id: `m-${to}`, from: 'Technical Program Manager', to, text: '【notify】x', labels: { heading: 'notify' } });
    }
    const team = await staleMail(later(ai, 16 * MIN), { sweep: true });
    expect(team.map(l => l.split('（', 1)[0])).toEqual(['届かない頼み: a-1 宛ての【notify】']);
    const n = readIncidents(w.tpm).find(i => i.key === 'a-1')?.n;
    const all = await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(all.find(l => l.startsWith('届かない頼み: a-1'))).toContain(`台帳 #${n}（書き済み）`);
    expect(all.some(l => l.startsWith('届かない頼み: e-1'))).toBe(true);
    expect(stale(w.tpm)).toBe(2);
    // それぞれの範囲で 2 度は出さない。
    expect(await staleMail(later(ai, 30 * MIN), { sweep: true })).toEqual([]);
    expect(await staleMail(later(w.tpm, 30 * MIN), { sweep: true })).toEqual([]);
  });
});

describe('会話の記録の path', () => {
  test('同じ launch の session の記録のうち、いちばん新しく書かれた物（/clear の後）。無ければ待つ者の印', async () => {
    const w = await natsWorld();
    const old = transcriptAgo(30 * MIN);
    const fresh = transcriptAgo(1 * MIN);
    w.tpm.state.write('sessions/a.jsonc', { session: 'a', id: 'a', name: 'n', launch: 'L1', present: true, seq: {}, transcript: old });
    w.tpm.state.write('sessions/b.jsonc', { session: 'b', id: 'b', name: 'n', launch: 'L1', present: true, seq: {}, transcript: fresh });
    w.tpm.state.write('sessions/c.jsonc', { session: 'c', id: 'c', name: 'n', launch: 'L2', present: true, seq: {}, transcript: transcriptAgo(0) });
    expect(transcriptOf(w.tpm, 't-x7k2__L1')).toBe(fresh);
    w.tpm.state.write(waiterFile('t-x7k2__L3'), { pid: 1, started: 'x', transcript: old });
    expect(transcriptOf(w.tpm, 't-x7k2__L3')).toBe(old);
    expect(transcriptOf(w.tpm, 't-x7k2__L4')).toBeUndefined();
  });
});

describe('名簿と頼みの一覧に出す', () => {
  test('roster roles の行に「届いていない N 通（最も古い HH:MM・M 分）」', async () => {
    const w = await natsWorld();
    await notify(w.tpm, 't-x7k2', { text: '1 通目' });
    await notify(w.tpm, 't-x7k2', { text: '2 通目' });
    const line = (await roles(later(w.tpm, 16 * MIN))).find(l => l.startsWith('- t-x7k2'));
    expect(line).toContain('届いていない 2 通（最も古い 12:00Z・16 分）');
    expect((await roles(later(w.tpm, 14 * MIN))).find(l => l.startsWith('- t-x7k2'))).not.toContain('届いていない');
  });

  test('起こし直しの手の字は、roster assign が受ける形にする（Staff は課題の Key・repo のメンバーは Tech Lead へ。PR C の review-8）', async () => {
    const w = await natsWorld();
    const row = { cwd: '/w', addDirs: [], model: 'm', effort: 'e', permissionMode: 'bypassPermissions' };
    writeRole(w.tpm, { key: staffKey('t-x7k2'), role: 'staff-engineer', title: 'レビュー t-x7k2', address: 'file:9', subject: 't-x7k2', ...row });
    writeRole(w.tpm, { key: 't-l1.web', role: 'software-engineer', title: 'SWE t-l1.web', address: 'file:8', subject: 't-l1', ...row });
    const room = await w.tpm.mailroom();
    await room.put({ id: 's-1', from: 'SWE', to: 't-x7k2_2estaff', text: '【ask-review】', labels: { heading: 'ask-review' } });
    await room.put({ id: 'r-1', from: 'Tech Lead', to: 't-l1_2eweb', text: '【brief】', labels: { heading: 'brief' } });
    const out = await staleMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(out.find(l => l.includes('id s-1'))).toContain('手: 受け手を閉じて起こし直す（roster close t-x7k2.staff → roster assign t-x7k2 --role staff-engineer。返していない頼みは起こし直しが渡し直す）。');
    expect(out.find(l => l.includes('id r-1'))).toContain('手: t-l1 の Tech Lead メンバーに、受け手を閉じて起こし直すよう伝える（roster notify t-l1。repo のメンバーを起こすのは roster member）。');
  });

  test('roster review list の「まだ」を、頼みの id が受け箱に残っていれば「届いていない・M 分」にする', async () => {
    const w = await natsWorld();
    await (await w.tpm.mailroom()).put({ id: 'ask-1', from: 'SWE', to: 't-x7k2_2estaff', text: '【ask-review】', labels: {} });
    w.tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-x7k2', url: 'https://github.com/o/r/pull/1', askedAt: '2026-11-20T12:00:00.000Z', brief: 'b', ask: 'ask-1' });
    writeRole(w.tpm, { key: staffKey('t-x7k2'), role: 'staff-engineer', title: 'レビュー t-x7k2', address: 'file:9', cwd: '/w', addDirs: [], model: 'm', effort: 'e', permissionMode: 'bypassPermissions' });
    const ctx = later(w.tpm, 20 * MIN);
    const boxed = await boxedIds(ctx);
    expect(boxed.has('ask-1')).toBe(true);
    expect(reviewList(ctx, { key: 't-x7k2', boxed })[0]).toContain('まだ（Staff Engineer メンバーに届いていない・20 分）');
  });
});
