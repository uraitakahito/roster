// 受け手の待つ者が切れていたら、送り手に 1 行出し、台帳と TPM メンバーへの知らせを 1 度だけにする（t-569v。mail.ts の goneWaiter・messages.ts の waiterNotice）。
// 切れた: 名乗りが効いている・印の pid が居ない・会話の記録（と subagent の記録・ended）が 10 分より前・2 秒の後に読み直しても同じ印。
import { mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askTpm, notify, type Sent } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview, reportReview } from '../src/commands/staff.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readIncidents } from '../src/incidents.ts';
import { noticedFile, waiterFile, type WaiterMark } from '../src/mail.ts';
import { BRIEF, staffRoot, world } from './helpers.ts';
import { claim, natsWorld, patched } from './mail-helpers.ts';

/** 世界の今（helpers.ts の world）。 */
const NOW = Date.parse('2026-11-20T12:00:00.000Z');
const MIN = 60_000;

/** 会話の記録の file を作り、書いた時刻を今から ago ミリ秒前にする。 */
function transcriptAgo(ago: number): string {
  const file = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-gone-'))), 's.jsonl');
  writeFileSync(file, '{}\n');
  touch(file, ago);
  return file;
}

function touch(file: string, ago: number): void {
  const t = (NOW - ago) / 1000;
  utimesSync(file, t, t);
}

/** 居ない pid の待つ者の印を書く（transcript は ago ミリ秒前に書かれた会話の記録）。 */
function deadMark(ctx: Context, box: string, ago: number, extra: Partial<WaiterMark> = {}): WaiterMark {
  const mark: WaiterMark = { pid: 900, started: 'started-900', transcript: transcriptAgo(ago), ...extra };
  ctx.state.write(waiterFile(box), mark);
  return mark;
}

const gone = (ctx: Context): number => readIncidents(ctx).filter(i => i.tags.includes('待つ者が切れた')).length;

describe('送った後に、受け手の待つ者が切れていないかを見る', () => {
  test('切れていれば、送った行の 2 行目に出す。TPM メンバーが送り手なら、台帳に書くだけ（知らせは送らない）', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    deadMark(w.tpm, 't-x7k2', 11 * MIN);
    const [line] = await notify(w.tpm, 't-x7k2', { text: 'A で進める' });
    const [head, notice] = (line ?? '').split('\n');
    expect(head).toBe('送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）');
    const incident = readIncidents(w.tpm).at(-1);
    expect(notice).toBe(`⚠ t-x7k2 は 11-20 11:49Z から手を止めていますが、起こす待つ者が居ません。人が入力するまで届きません（送り直さない）。台帳に書きました（#${incident?.n}）。問いや権限の画面で止まっていることもあります（Product Manager に、画面を見て、問いなら答える・空いていれば 1 行送る、と頼む）`);
    expect(incident).toMatchObject({ key: 't-x7k2', type: 'reliability', tags: ['待つ者が切れた'], source: 'report' });
    expect(incident?.text).toContain('【notify】を送った時に命令が見つけた');
    // TPM メンバーには【incident】を送らない（送り手が TPM メンバー）。
    expect(w.posted('tpm').filter(m => m.text.startsWith('【incident】'))).toEqual([]);
    // 送った記録の行には、notice を書かない。
    expect(w.tpm.state.lines<Sent>('log.jsonl').at(-1)).not.toHaveProperty('notice');
    expect(w.tpm.state.read(noticedFile('t-x7k2'))).toEqual({ pid: 900, started: 'started-900', at: '2026-11-20T12:00:00.000Z', n: incident?.n });
  });

  test('同じ印の切れは 1 度だけ台帳に書く。2 通目からは「知らせ済み」と番号を出す。印が替われば（次に切れた待つ者）、また書く', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    deadMark(w.tpm, 't-x7k2', 11 * MIN);
    await notify(w.tpm, 't-x7k2', { text: '1 通目' });
    const n = readIncidents(w.tpm).at(-1)?.n;
    const [second] = await notify(w.tpm, 't-x7k2', { text: '2 通目' });
    expect(second).toContain(`知らせ済み（台帳 #${n}）。`);
    expect(gone(w.tpm)).toBe(1);
    deadMark(w.tpm, 't-x7k2', 11 * MIN, { pid: 901, started: 'started-901' });
    const [third] = await notify(w.tpm, 't-x7k2', { text: '3 通目' });
    expect(gone(w.tpm)).toBe(2);
    expect(third).toContain(`台帳に書きました（#${readIncidents(w.tpm).at(-1)?.n}）。`);
  });

  test('切れていない時は何も足さない: 待つ者が居る・印が無い・前の形の印（transcript が無い）・名乗りが効いていない', async () => {
    const plain = '送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）';
    const w = await natsWorld();
    claim(w, w.se, 200);
    // 印が無い（人が入力した後など）。
    expect(await notify(w.tpm, 't-x7k2', { text: '印が無い' })).toEqual([plain]);
    // 待つ者が居る。
    w.procs.add(900);
    deadMark(w.tpm, 't-x7k2', 60 * MIN);
    expect(await notify(w.tpm, 't-x7k2', { text: '居る' })).toEqual([plain]);
    w.procs.alive.delete(900);
    // 前の形の印。
    w.tpm.state.write(waiterFile('t-x7k2'), { pid: 900, started: 'started-900' });
    expect(await notify(w.tpm, 't-x7k2', { text: '前の形' })).toEqual([plain]);
    // 名乗りが効いていない（Claude Code が居ない）。
    deadMark(w.tpm, 't-x7k2', 60 * MIN);
    w.procs.alive.delete(200);
    expect(await notify(w.tpm, 't-x7k2', { text: '名乗りが無い' })).toEqual([plain]);
    expect(gone(w.tpm)).toBe(0);
  });

  test('手を動かしている（会話の記録・subagent の記録が 10 分の内・待つ者が 10 分の内に自分から終わった）なら、切れたと見ない', async () => {
    const plain = '送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）';
    const w = await natsWorld();
    claim(w, w.se, 200);
    deadMark(w.tpm, 't-x7k2', 9 * MIN);
    expect(await notify(w.tpm, 't-x7k2', { text: '記録が新しい' })).toEqual([plain]);
    // 親の記録は古いが、前で動く subagent の記録が新しい。
    const mark = deadMark(w.tpm, 't-x7k2', 30 * MIN);
    const sub = join((mark.transcript ?? '').replace(/\.jsonl$/u, ''), 'subagents');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'agent-1.jsonl'), '{}\n');
    touch(join(sub, 'agent-1.jsonl'), 2 * MIN);
    expect(await notify(w.tpm, 't-x7k2', { text: 'subagent が動いている' })).toEqual([plain]);
    // 記録は古いが、待つ者が 5 分前に渡して終わった（起こした直後の Claude Code が、まだ記録を書いていない）。
    deadMark(w.tpm, 't-x7k2', 30 * MIN, { ended: new Date(NOW - 5 * MIN).toISOString() });
    expect(await notify(w.tpm, 't-x7k2', { text: '起こした直後' })).toEqual([plain]);
    // 起こした後（ended が在る）は 30 分まで見ない: Bash を使わずに長い道具の呼び出し・生成を続けている（review-8 の指摘 1）。
    deadMark(w.tpm, 't-x7k2', 29 * MIN, { ended: new Date(NOW - 29 * MIN).toISOString() });
    expect(await notify(w.tpm, 't-x7k2', { text: '起こした後の長い道具' })).toEqual([plain]);
    expect(gone(w.tpm)).toBe(0);
  });

  test('起こした後（ended が在る）の印は、記録と ended が 30 分より前なら切れたと見る', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    deadMark(w.tpm, 't-x7k2', 40 * MIN, { ended: new Date(NOW - 31 * MIN).toISOString() });
    const [line] = await notify(w.tpm, 't-x7k2', { text: '起こした後に戻らない' });
    expect((line ?? '').split('\n')[1]).toContain('⚠ t-x7k2 は 11-20 11:29Z から手を止めていますが、起こす待つ者が居ません。');
    expect(gone(w.tpm)).toBe(1);
  });

  test('始まりの時刻が空の印（ps が答えなかった）は、生きているかを見分けられないので、切れたと見ない（review-8 の指摘 2）', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    w.procs.add(900);
    deadMark(w.tpm, 't-x7k2', 60 * MIN, { started: '' });
    expect(await notify(w.tpm, 't-x7k2', { text: '始まりが空' })).toEqual(['送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(gone(w.tpm)).toBe(0);
  });

  test('2 秒待って読み直し、印が替わっていれば（Stop の hook が次の待つ者を立てた）、切れたと見ない', async () => {
    const w = await natsWorld();
    claim(w, w.se, 200);
    deadMark(w.tpm, 't-x7k2', 30 * MIN);
    let waited = 0;
    const ctx: Context = {
      ...w.tpm,
      sleep: (ms) => {
        waited = ms;
        w.procs.add(950);
        w.tpm.state.write(waiterFile('t-x7k2'), { pid: 950, started: 'started-950', transcript: '/nowhere.jsonl' });
        return Promise.resolve();
      },
    };
    expect(await notify(ctx, 't-x7k2', { text: '立て直しの途中' })).toEqual(['送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(waited).toBe(2000);
    expect(gone(w.tpm)).toBe(0);
  });

  test('受け手が TPM メンバーなら、台帳に書くだけ（TPM メンバーは起きないので、【incident】は送らない）', async () => {
    const w = await natsWorld();
    claim(w, w.tpm, 100);
    deadMark(w.tpm, 'tpm', 11 * MIN);
    const [line] = await askTpm(w.se, { text: '案 A と B で迷う', waitingFor: '案' });
    const n = readIncidents(w.tpm).at(-1)?.n;
    expect(line).toContain('⚠ TPM メンバーは 11-20 11:49Z から手を止めていますが、起こす待つ者が居ません。');
    expect(readIncidents(w.tpm).at(-1)?.text).toMatch(/^TPM メンバーの待つ者が切れていた/);
    expect(line).toContain(`台帳に書きました（#${n}。TPM メンバーは起きないので、知らせは送っていない）。`);
    expect(w.posted('tpm').filter(m => m.text.startsWith('【incident】'))).toEqual([]);
    expect(gone(w.tpm)).toBe(1);
  });
});

describe('メンバーからメンバーへ送った時（TPM メンバーを通らない道）', () => {
  const KEY = 'AI-8';

  /** TPM メンバー・AI-8 の Software Engineer メンバー（file:1）・Staff Engineer メンバー（file:2）が名乗り、頼みが 1 つ開いている世界。 */
  async function reviewing(): Promise<{ w: ReturnType<typeof world>, se: Context, staff: Context, review: string }> {
    const w = world({ messages: 'nats' }, {}, {}, { handOver: false });
    const tpm = { ...w.tpm, root: staffRoot() };
    await hello(tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await assign(tpm, KEY, { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
    const se = { ...w.role(KEY, 'file:1'), root: staffRoot(), env: { ...w.role(KEY, 'file:1').env, ROSTER_ROLE: 'software-engineer' } };
    await hello(se);
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-gone-'))), 'p.html');
    writeFileSync(html, '<title>試し</title>');
    const put = async (ctx: Context, kind: string): Promise<string> => (await pagePut(ctx, html, { kind })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await askReview(se, { url: await put(se, 'plan'), wait: 0 });
    const base = w.role(`${KEY}.staff`, 'file:2');
    const staff = { ...base, env: { ...base.env, ROSTER_ROLE: 'staff-engineer' } };
    await hello(staff);
    return { w, se, staff, review: await put(staff, 'review') };
  }

  test('送り手も受け手も TPM メンバーでなければ、台帳に書き、【incident】で TPM メンバーに知らせる（1 度だけ）', async () => {
    const { w, se, staff, review } = await reviewing();
    claim(w, se, 200);
    deadMark(w.tpm, KEY, 11 * MIN);
    const [line] = await reportReview(staff, { url: review, verdict: 'approve', summary: 'よい' });
    const incident = readIncidents(w.tpm).at(-1);
    expect(line).toContain(`TPM メンバーに知らせました（台帳 #${incident?.n}）。`);
    expect(incident).toMatchObject({ key: KEY, tags: ['待つ者が切れた'], by: `${KEY}.staff` });
    const told = w.posted('tpm').filter(m => m.text.startsWith('【incident】'));
    expect(told).toHaveLength(1);
    expect(told[0]?.text).toContain(`${KEY} の待つ者が切れていた`);
  });

  test('知らせに落ちても、命令は止めない（メッセージはもう置いてある）。落ちた事を行に書く', async () => {
    const { w, se, staff, review } = await reviewing();
    claim(w, se, 200);
    deadMark(w.tpm, KEY, 11 * MIN);
    let puts = 0;
    const room = await staff.mailroom();
    const failing = await patched(staff, {
      put: (letter) => {
        puts += 1;
        return puts === 1 ? room.put(letter) : Promise.reject(new Error('NATS が応えない'));
      },
    });
    const [line] = await reportReview(failing, { url: review, verdict: 'approve', summary: 'よい' });
    const n = readIncidents(w.tpm).at(-1)?.n;
    expect(line).toContain(`台帳に書いたが（#${n}）、TPM メンバーへの知らせに落ちた（メッセージキューが応えません）。`);
    expect(w.posted(KEY).map(m => m.text.slice(0, 8))).toEqual(['【review】']);
    expect(gone(w.tpm)).toBe(1);
  });
});
