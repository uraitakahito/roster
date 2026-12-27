// 届かないまま残った頼みの見回り（t-6294 PR B。commands/stale-mail.ts）。受け箱に 15 分より長く残り、受け手の会話の記録が 10 分より動いていない物を、
// 1 通に 1 度だけ台帳に書き、班の TPM メンバーに知らせる。
import { mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { tidyMail } from '../src/commands/mail.ts';
import { notify } from '../src/commands/messages.ts';
import { reviewList } from '../src/commands/review.ts';
import { boxedIds, sameKeyMarks, STALE_TAG, transcriptOf } from '../src/commands/stale-mail.ts';
import { roles } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readIncidents } from '../src/incidents.ts';
import { waiterFile, writeClaim } from '../src/mail.ts';
import { selfParty } from '../src/party.ts';
import { staffKey, writeRole } from '../src/roster.ts';
import { claim, FROM_TPM, natsWorld } from './mail-helpers.ts';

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

describe('届かない頼みの見回り（tidyMail）', () => {
  test('受け箱に 16 分残り、受け手が 11 分手を止め、待つ者が居ない: 台帳に 1 件書き、行を出す。同じ id は 2 度書かない', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    const out = await tidyMail(later(w.tpm, 16 * MIN), { sweep: false });
    const incident = readIncidents(w.tpm).at(-1);
    expect(incident).toMatchObject({ key: 't-x7k2', type: 'reliability', tags: [STALE_TAG], source: 'report' });
    expect(incident?.text).toContain('t-x7k2 宛ての【notify】');
    expect(incident?.text).toContain('が 16 分届いていない。待つ者が居ない・会話の記録は 27 分動いていない。');
    expect(incident?.text).toContain('手: 受け手を閉じて起こし直す（roster close t-x7k2 → roster assign t-x7k2 --role software-engineer）。');
    // 名乗りが無いので、人の 1 行では渡らない（添えない）。
    expect(incident?.text).not.toContain('人が 1 行');
    const line = out.find(l => l.startsWith('届かない頼み: '));
    expect(line).toContain(`台帳 #${incident?.n}（この命令を打った TPM メンバーが受け持つので、知らせは送っていない）`);
    // 5 分の内は見回らない。過ぎても同じ id は 2 度書かない。
    expect((await tidyMail(later(w.tpm, 18 * MIN), { sweep: false })).some(l => l.startsWith('届かない頼み'))).toBe(false);
    expect((await tidyMail(later(w.tpm, 30 * MIN), { sweep: true })).some(l => l.startsWith('届かない頼み'))).toBe(false);
    expect(stale(w.tpm)).toBe(1);
  });

  test('待つ者が生きていても、16 分残って手を止めていれば知らせる（字を分ける）。名乗りが効いていれば、人の 1 行を添える', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    w.procs.add(900);
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await tidyMail(later(w.tpm, 16 * MIN), { sweep: false });
    const text = readIncidents(w.tpm).at(-1)?.text ?? '';
    expect(text).toContain('待つ者は居るが渡せていない');
    expect(text).toContain('名乗りが効いているので、受け手の居場所で人が 1 行打っても渡る');
  });

  test('14 分では知らせない。手を動かしている（会話の記録が 10 分の内）受け手も知らせない', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await tidyMail(later(w.tpm, 14 * MIN), { sweep: true });
    expect(stale(w.tpm)).toBe(0);
    // 会話の記録が、見回りの 5 分前に書かれた（手を動かしている）。
    mark(w.tpm, -11 * MIN);
    await tidyMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(stale(w.tpm)).toBe(0);
  });

  test('会話の記録の path を引けない（印も session の記録も無い）: 知らせて「見ていない」を添える', async () => {
    const w = await natsWorld();
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await tidyMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(readIncidents(w.tpm).at(-1)?.text).toContain('待つ者が居ない・手を動かしているかは見ていない（会話の記録の path を引けない）。');
  });

  test('見つけた時の同じ Key の名乗りと印を台帳に写す（Key と同じ名か、Key に __ を続けて始まる名だけ）', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    const other = { party: selfParty(w.se.env), session: 's-1', pid: 300, started: 'started-300', from: 'CLAUDE_PID' as const, at: '2026-11-20T11:00:00.000Z' };
    writeClaim(w.tpm, { ...other, name: 't-x7k2__L9' });
    writeClaim(w.tpm, { ...other, name: 't-x7k2x__L9' });
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    await tidyMail(later(w.tpm, 16 * MIN), { sweep: true });
    const text = readIncidents(w.tpm).at(-1)?.text ?? '';
    expect(text).toContain('"t-x7k2__L9"');
    expect(text).not.toContain('t-x7k2x__L9');
    expect(Object.keys(sameKeyMarks(w.tpm, 't-x7k2').waiters)).toEqual(['t-x7k2']);
  });

  test('見回りを打ったのが班の TPM メンバーでない（CEO の terminal・Director）時は、班の TPM メンバーに【incident】を送る', async () => {
    const w = await natsWorld();
    mark(w.tpm, 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '届かない物' });
    const env = Object.fromEntries(Object.entries(w.tpm.env).filter(([k]) => k !== 'ROSTER_KEY' && k !== 'ROSTER_ROLE'));
    const out = await tidyMail(later({ ...w.tpm, env }, 16 * MIN), { sweep: true });
    const n = readIncidents(w.tpm).at(-1)?.n;
    expect(out.find(l => l.startsWith('届かない頼み: '))).toContain(`台帳 #${n}（班の TPM メンバー（project｜${FROM_TPM}）に【incident】を送った）`);
    const sent = w.posted('tpm').filter(m => m.text.startsWith('【incident】'));
    expect(sent).toHaveLength(1);
    expect(sent[0]?.text).toContain(`#${n} 信頼性: t-x7k2 宛ての【notify】`);
  });

  test('受け手が TPM メンバーなら、台帳と出す行だけ（【incident】は送らない）', async () => {
    const w = await natsWorld();
    const tpmBox = 'tpm';
    await (await w.tpm.mailroom()).put({ id: 'm-tpm', from: 'SWE', to: tpmBox, text: '【ask-tpm】問い', labels: { heading: 'ask-tpm' } });
    const out = await tidyMail(later(w.tpm, 16 * MIN), { sweep: true });
    expect(out.find(l => l.startsWith('届かない頼み: TPM メンバー 宛ての【ask-tpm】'))).toContain('TPM 側の受け手なので、知らせは送っていない');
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
