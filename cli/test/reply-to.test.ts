// 返事の先（Sent の replyTo）を、返事を送る命令が自分で引いて付ける（t-sf5x 段 1）。
// 旗（--reply-to）を打った時にだけ付く作りでは、返事の 96% に先が無かった。頼みは送った記録（log.jsonl）と頼みの記録（reviews/）から引く。
// メンバーを起こす時の頼み（最初の依頼書・Staff Engineer メンバーを起こす時のレビューの頼み）は、メッセージとしては送らず、印（launch）の行で残す（段 2）。
// legacy は、行を書く前のバージョンで起こしたメンバーの形（行が無い）。読み方（数えを崩さない・id を借りる）は、その形に行を手で足して見る。
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { answer, askDevops, askHuman, askTpm, dismiss, notify, reportDone, reportEnd, reportIncident, reportMerged, type DoneOptions, type Sent } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview, reportReview } from '../src/commands/staff.ts';
import { time } from '../src/commands/time.ts';
import { collect } from '../src/commands/timeline.ts';
import { assign, close } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { HEADINGS, TPM_TITLE, type HeadingId } from '../src/protocol.ts';
import { readReviews } from '../src/reviews.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const KEY = 'AI-8';
const PR = 'https://github.com/o/r/pull/7';
const B = (n: number): string => BRIEF.replace('brief-1', `brief-${n}`);
const DONE: Omit<DoneOptions, 'summary'> = { kind: 'result', remaining: 'なし', decisions: 'なし', points: [] };

interface Started extends World { se: Context, put: (ctx: Context, kind: string) => Promise<string>, staffAt: (address: string) => Context }

/** TPM メンバーと AI-8 の Software Engineer メンバー（file:1）が名乗った世界（Staff Engineer メンバーの skill が在る root）。 */
async function started(): Promise<Started> {
  const w = world();
  const tpm = { ...w.tpm, root: staffRoot() };
  await hello(tpm, TPM);
  await assign(tpm, KEY, { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
  const se = { ...w.role(KEY, 'file:1'), root: staffRoot(), env: { ...w.role(KEY, 'file:1').env, ROSTER_ROLE: 'software-engineer' } };
  await hello(se);
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-reply-to-'))), 'p.html');
  writeFileSync(html, '<title>試し</title>');
  const put = async (ctx: Context, kind: string): Promise<string> => (await pagePut(ctx, html, { kind })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  const staffAt = (address: string): Context => {
    const base = w.role(`${KEY}.staff`, address);
    return { ...base, env: { ...base.env, ROSTER_ROLE: 'staff-engineer' } };
  };
  return { ...w, tpm, se, put, staffAt };
}

const log = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 見出しごとの、送った行（古い順。メンバーを起こす時の頼みの行は除く）。 */
const rows = (w: World, heading: HeadingId): Sent[] => log(w).filter(l => l.heading === heading && l.launch !== true);
/** メンバーを起こす時の頼みの行（古い順）。 */
const launches = (w: World, heading: HeadingId): Sent[] => log(w).filter(l => l.heading === heading && l.launch === true);

/** 行を書く前のバージョンで起こしたメンバーの形: started から、メンバーを起こす時の頼みの行を除いた世界。 */
async function legacy(): Promise<Started> {
  const w = await started();
  writeFileSync(join(w.tpm.state.dir, 'log.jsonl'), log(w).filter(l => l.launch !== true).map(l => `${JSON.stringify(l)}\n`).join(''));
  return w;
}
const last = (w: World, heading: HeadingId): Sent | undefined => rows(w, heading).at(-1);
/** 行の id（行が無ければ、試験を落とす。undefined どうしの比べで通さない）。 */
function idOf(row: Sent | undefined): string {
  if (row === undefined) throw new Error('行が無い');
  return row.id;
}

/** メンバーを起こす時の頼みの行（段 2 が書く形）を、送った記録に足す。 */
function launchRow(w: World, id: string, url: string = BRIEF): void {
  w.tpm.state.append('log.jsonl', { at: '2026-11-20T11:59:00.000Z', key: KEY, heading: 'brief', from: TPM_TITLE, to: 'file:1', text: `【brief】${url}`, id, carrier: 'launch', launch: true } satisfies Sent);
}

describe('見出しの表の役（turn）', () => {
  test('返事の見出しは、返事の先の見出しを表に持つ。どれも頼みの見出し', () => {
    const answers = Object.fromEntries(Object.entries(HEADINGS).flatMap(([id, h]) => typeof h.turn === 'object' ? [[id, [...h.turn.answers]]] : []));
    expect(answers).toEqual({ 'done': ['brief'], 'end': ['dismiss'], 'review': ['ask-review'], 'wording': ['ask-wording'], 'editor-answer': ['ask-editor'], 'answer': ['ask-human'], 'notify': ['ask-tpm', 'ask-devops', 'ask-lead'], 'report-director': ['instruct'], 'director-notify': ['ask-director'] });
    const turns: Record<string, unknown> = Object.fromEntries(Object.entries(HEADINGS).map(([id, h]) => [id, h.turn]));
    for (const asked of Object.values(answers).flat()) expect(turns[asked]).toBe('request');
  });
});

describe('【done】の返事の先は、済ませる依頼書', () => {
  test('最初の依頼書の【done】は、メンバーを起こす時の頼みの行を先にする。続きの依頼書の【done】は、その【brief】を先にする', async () => {
    const w = await started();
    const [first] = launches(w, 'brief');
    expect(first).toMatchObject({ key: KEY, to: 'file:1', from: TPM_TITLE, carrier: 'launch', launch: true, recipient: { key: KEY } });
    // 本文は、続きの【brief】と同じ形（依頼書の URL と、課題の写しの一言）
    expect(first?.text).toMatch(new RegExp(`^【brief】${BRIEF} 課題の写し: http://127\\.0\\.0\\.1:8801/.+/AI-8/issue-1\\.html$`));
    // 配りの口には置いていない（中身は、起こす時の依頼書で渡してある）
    expect(w.posted(KEY)).toEqual([]);
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    expect(last(w, 'done')?.replyTo).toBe(idOf(first));
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0 });
    await reportDone(w.se, { ...DONE, summary: '2 つ目' });
    expect(last(w, 'done')?.replyTo).toBe(idOf(last(w, 'brief')));
    // 置いた物にも、返事の先が載る
    expect(w.posted('file:tpm').at(-1)?.replyTo).toBe(idOf(last(w, 'brief')));
  });

  test('--after で積んだ依頼書は、古い順に 1 つずつ先になる（roster の済ませ方と同じ）', async () => {
    const w = await started();
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0, after: true });
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, after: true });
    const [b2, b3] = rows(w, 'brief');
    for (const summary of ['1', '2', '3']) await reportDone(w.se, { ...DONE, summary });
    expect(rows(w, 'done').map(l => l.replyTo)).toEqual([idOf(launches(w, 'brief')[0]), idOf(b2), idOf(b3)]);
  });

  test('--briefs でいくつも済ませた【done】は、送った id の分かるいちばん古い 1 つを先にする', async () => {
    const w = await started();
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0, after: true });
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, after: true });
    await reportDone(w.se, { ...DONE, summary: '全て', briefs: ['brief-1', 'brief-2', 'brief-3'] });
    expect(last(w, 'done')?.replyTo).toBe(idOf(launches(w, 'brief')[0]));
    // 前のバージョンで起こしたメンバー（最初の依頼書に行が無い）は、id の分かるいちばん古い物
    const u = await legacy();
    await assign(u.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0, after: true });
    await reportDone(u.se, { ...DONE, summary: '1 と 2', briefs: ['brief-1', 'brief-2'] });
    expect(last(u, 'done')?.replyTo).toBe(idOf(rows(u, 'brief')[0]));
    // 間を飛ばして名指せば、名指した物が先
    const v = await started();
    await assign(v.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0, after: true });
    await assign(v.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, after: true });
    await reportDone(v.se, { ...DONE, summary: '3 だけ', briefs: ['brief-3'] });
    expect(last(v, 'done')?.replyTo).toBe(idOf(rows(v, 'brief')[1]));
  });

  test('片道の知らせ（【merged】）は、先を持たない', async () => {
    const w = await started();
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0, after: true });
    await reportMerged(w.se, { pr: PR, note: '入れた', unchecked: '試験' });
    expect(last(w, 'merged')?.replyTo).toBeUndefined();
  });
});

describe('メンバーを起こす時の頼みの行（launch）の読み方（行を書く側が無くても、数えが合う）', () => {
  test('最初の依頼書は 1 つだけ数える（行と名簿の firstBrief で 2 つにしない）。行の id が、最初の【done】の先になる', async () => {
    const w = await legacy();
    launchRow(w, 'launch-1');
    // 済んでいないのは 1 つ
    await expect(dismiss(w.tpm, KEY, { handover: false })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-1（${BRIEF}）\n--- ここまで`);
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    expect(last(w, 'done')?.replyTo).toBe('launch-1');
    // 【done】1 つで 0 になる（dismiss が通る）
    expect((await dismiss(w.tpm, KEY, { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('行は「まだ見ていない物」に数えない。続きの依頼書の数えも変わらない', async () => {
    const w = await legacy();
    launchRow(w, 'launch-1');
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    // 続きの assign は、済んでいない物が無いので、旗無しで通る
    expect(await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    await expect(dismiss(w.tpm, KEY, { handover: false })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-2（${B(2)}）\n`);
    await reportDone(w.se, { ...DONE, summary: '2 つ目' });
    expect(last(w, 'done')?.replyTo).toBe(idOf(last(w, 'brief')));
  });

  test('別の依頼書の行・別の宛先の行（前のメンバーの分）からは、id を借りない', async () => {
    const w = await legacy();
    launchRow(w, 'launch-old', B(9));
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T11:00:00.000Z', key: KEY, heading: 'brief', from: TPM_TITLE, to: 'file:0', text: `【brief】${BRIEF}`, id: 'launch-before', carrier: 'launch', launch: true } satisfies Sent);
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    expect(last(w, 'done')?.replyTo).toBeUndefined();
  });

  test('起こした直後に、同じ依頼書を【brief】で送り直せる（行は、2 度送りの検査に当たらない）', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    expect(await assign(w.tpm, KEY, { role: 'software-engineer', brief: BRIEF, wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });

  test('Staff Engineer メンバーを起こす時の頼みの行（【ask-review】）も積まない: 開いている頼みは 1 つで、【review】1 つで済む', async () => {
    const w = await legacy();
    const plan = await w.put(w.se, 'plan');
    await askReview(w.se, { url: plan, wait: 0 });
    const staff = w.staffAt('file:2');
    await hello(staff);
    const brief = readReviews(w.tpm)[0]?.brief ?? '';
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T11:59:30.000Z', key: KEY, heading: 'ask-review', from: 'SWE AI-8: 計画と実装', to: 'file:2', text: `【ask-review】${brief} 頼み: #1 ${plan}`, id: 'launch-ask', carrier: 'launch', launch: true, peer: true } satisfies Sent);
    staff.now = () => new Date('2026-11-20T12:05:00.000Z');
    await reportReview(staff, { url: await w.put(staff, 'review'), verdict: 'approve', summary: 'よい' });
    // 返していない頼みは、頼みの記録（reviews/）で数える。行が在っても 2 つにならず、次の【review】は送れない
    staff.now = () => new Date('2026-11-20T12:06:00.000Z');
    await expect(reportReview(staff, { url: await w.put(staff, 'review'), verdict: 'approve', summary: 'もう 1 度' })).rejects.toThrow(/返していないレビューの頼みがありません/);
    expect(rows(w, 'review')).toHaveLength(1);
  });
});

describe('メンバーを起こす時の頼みの行（launch）を、記録を読む命令が読む', () => {
  test('時系列は、行を「起こす時に渡した頼み」と出す（届いた時刻を「分からない」にしない）。時間の分けは、行が在っても数えられる', async () => {
    const w = await legacy();
    launchRow(w, 'launch-1');
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    const row = collect(w.tpm, KEY).find(e => e.what.includes('id launch-1'));
    expect(row?.notes).toEqual(['メンバーを起こす時の依頼書で渡した頼み（メッセージとしては送っていない）']);
    expect(collect(w.tpm, KEY).find(e => e.what.startsWith('【done】'))?.notes).toContain('返事の先: launch-1');
    expect(time(w.tpm, KEY).join('\n')).toMatch(/作業中/);
  });
});

describe('【end】の返事の先は、受けた【dismiss】', () => {
  test('いちばん新しい【dismiss】を先にする', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '済み' });
    await dismiss(w.tpm, KEY, { handover: false });
    await reportEnd(w.se, { prs: [], removed: [], left: 'なし' });
    expect(last(w, 'end')?.replyTo).toBe(idOf(last(w, 'dismiss')));
  });

  test('後から足された行（file の末尾に入る）が在っても、送った時刻の順で引く', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '済み' });
    await dismiss(w.tpm, KEY, { handover: false });
    const real = idOf(last(w, 'dismiss'));
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T10:00:00.000Z', key: KEY, heading: 'dismiss', from: TPM_TITLE, to: 'file:1', text: '【dismiss】前の物', id: 'old-dismiss', carrier: 'nats' } satisfies Sent);
    await reportEnd(w.se, { prs: [], removed: [], left: 'なし' });
    expect(last(w, 'end')?.replyTo).toBe(real);
  });
});

describe('頼みが前の頼みを閉じる時も、先を付ける', () => {
  test('前の依頼書を取り消す【brief】（--supersede）は、取り消した依頼書を先にする', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0 });
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, supersede: true });
    const [b2, b3] = rows(w, 'brief');
    expect(b2?.replyTo).toBeUndefined();
    expect(b3?.replyTo).toBe(idOf(b2));
  });

  test('【answer】は、答えた確認を送った【ask-human】を先にする。置き換える【ask-human】（--supersede）は、置き換えた【ask-human】を先にする', async () => {
    const w = await started();
    const c1 = await w.put(w.se, 'confirm');
    await askHuman(w.se, { url: c1, items: ['案の選択'], waitingFor: '案' });
    const c2 = await w.put(w.se, 'confirm');
    await askHuman(w.se, { url: c2, items: ['案の選択（直した）'], waitingFor: '案', supersede: [c1] });
    const [first, second] = rows(w, 'ask-human');
    expect(first?.replyTo).toBeUndefined();
    expect(second?.replyTo).toBe(idOf(first));
    await answer(w.tpm, KEY, { text: 'A で' });
    expect(last(w, 'answer')?.replyTo).toBe(idOf(second));
    // 旗があれば、旗が勝つ
    w.tpm.now = () => new Date('2026-11-20T13:00:00.000Z');
    await answer(w.tpm, KEY, { text: 'やはり B で', urls: [c2], replyTo: first?.id ?? '' });
    expect(last(w, 'answer')?.replyTo).toBe(idOf(first));
  });

  test('確認のページが置き場に無い（返事待ちが引けない）【answer】は、先を持たずに送る（止めない）', async () => {
    const w = await started();
    await askHuman(w.se, { url: 'https://claude.ai/artifact/c1', items: ['案'], waitingFor: '案' });
    expect((await answer(w.tpm, KEY, { text: 'A で' })).at(-1)).toMatch(/^送った: 【answer】/);
    expect(last(w, 'answer')?.replyTo).toBeUndefined();
  });
});

describe('【review】の返事の先は、頼みを渡した【ask-review】', () => {
  test('メンバーを起こした時の頼みは、印の行で残り、最初の判定がそれを先にする。メンバーが居る時の頼みは、送った id を頼みの記録に書き、判定がそれを先にする', async () => {
    const w = await started();
    const plan = await w.put(w.se, 'plan');
    await askReview(w.se, { url: plan, wait: 0 });
    const staff = w.staffAt('file:2');
    await hello(staff);
    staff.now = () => new Date('2026-11-20T12:05:00.000Z');
    const [launched] = launches(w, 'ask-review');
    expect(launched).toMatchObject({ key: KEY, to: 'file:2', peer: true, carrier: 'launch', recipient: { key: `${KEY}.staff` } });
    expect(readReviews(w.tpm)[0]).toMatchObject({ n: 1, ask: idOf(launched) });
    await reportReview(staff, { url: await w.put(staff, 'review'), verdict: 'approve', summary: 'よい' });
    expect(last(w, 'review')?.replyTo).toBe(idOf(launched));
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR });
    const asked = last(w, 'ask-review');
    expect(readReviews(w.tpm)[1]).toMatchObject({ n: 2, ask: idOf(asked) });
    staff.now = () => new Date('2026-11-20T12:30:00.000Z');
    await reportReview(staff, { url: await w.put(staff, 'review'), verdict: 'concerns', summary: '気になる' });
    expect(last(w, 'review')?.replyTo).toBe(idOf(asked));
  });
});

describe('返っていない頼みのまま、Staff Engineer メンバーを起こし直す', () => {
  test('新しい行が、元の頼みを返事の先に持ち（元の頼みは残らない）、判定は新しい行に返る。TPM メンバーが起こし直しても、送り手は課題のメンバー', async () => {
    const w = await started();
    const plan = await w.put(w.se, 'plan');
    await askReview(w.se, { url: plan, wait: 0 });
    const staff = w.staffAt('file:2');
    await hello(staff);
    const [first] = launches(w, 'ask-review');
    // 判定が返る前に、TPM メンバーがメンバーを閉じて起こし直す。
    await close(w.tpm, `${KEY}.staff`);
    await assign(w.tpm, KEY, { role: 'staff-engineer', wait: 0 });
    const [, second] = launches(w, 'ask-review');
    expect(second).toMatchObject({ key: KEY, replyTo: idOf(first), from: 'SWE AI-8: 計画と実装', sender: { key: KEY }, recipient: { key: `${KEY}.staff` } });
    expect(readReviews(w.tpm)[0]?.ask).toBe(idOf(second));
    const again = w.staffAt(second?.to ?? '');
    await hello(again);
    again.now = () => new Date('2026-11-20T12:20:00.000Z');
    await reportReview(again, { url: await w.put(again, 'review'), verdict: 'approve', summary: 'よい' });
    expect(last(w, 'review')?.replyTo).toBe(idOf(second));
  });

  test('行を書けなくてもメンバーは起こし、書けなかった事を結果に 1 行出す', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    const append = w.tpm.state.append.bind(w.tpm.state);
    const state = Object.assign(Object.create(w.tpm.state) as Context['state'], {
      append: (file: string, line: unknown): void => {
        if (file === 'log.jsonl') throw new Error('書けない');
        append(file, line);
      },
    });
    const out = await assign({ ...w.tpm, state }, KEY, { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
    expect(out[0]).toMatch(/^起こした: /);
    expect(out).toContain('起こす時に渡した頼みを、送った記録に残せなかった（メンバーは起こした。その返事は、返事の先を持たない）: 書けない');
  });
});

describe('TPM メンバーの返事の先は、相手のまだ応えていない問い', () => {
  const SENT = '送った: 【notify】→ file:1（相手の手が空いた時に届く。送り直さない）';
  /** 試験の時計は止まっているので、送るたびに 1 分進める（問いと応えの前後を、時刻で見るため）。 */
  let minute = 0;
  const tick = (w: Started): void => {
    minute += 1;
    const now = new Date(Date.parse('2026-11-20T12:00:00.000Z') + minute * 60_000);
    w.se.now = () => now;
    w.tpm.now = () => now;
  };
  const ask = async (w: Started, text: string): Promise<string> => {
    tick(w);
    await askTpm(w.se, { text, waitingFor: '答え' });
    return idOf(last(w, 'ask-tpm'));
  };
  /** 時計を進めてから、TPM メンバーが送る。 */
  const tell = async (w: Started, options: Parameters<typeof notify>[2]): Promise<string[]> => {
    tick(w);
    return notify(w.tpm, KEY, options);
  };

  test('問いが 1 つなら、【notify】がそれを返事の先にし、付けた事を結果に出す。問いが無ければ付けない（片道）', async () => {
    const w = await started();
    expect(await tell(w, { text: '知らせ' })).toEqual([SENT]);
    expect(last(w, 'notify')?.replyTo).toBeUndefined();
    const asked = await ask(w, '案 A と B で迷う');
    // 【incident】は問いでない。
    await reportIncident(w.se, { text: '何か', type: 'reliability', tags: [], severe: false });
    expect(await tell(w, { text: 'A で' })).toEqual([SENT, `返事の先: 【ask-tpm】案 A と B で迷う（id ${asked}）を付けた`]);
    expect(last(w, 'notify')?.replyTo).toBe(asked);
    // 応えた問いは、もう数えない。
    expect(await tell(w, { text: 'もう 1 つ知らせ' })).toEqual([SENT]);
    expect(last(w, 'notify')?.replyTo).toBeUndefined();
  });

  test('--keep-open は付けない。--reply-to は名指した物。2 つ以上の旗は止まる', async () => {
    const w = await started();
    const asked = await ask(w, '迷う');
    expect(await tell(w, { text: '別の話', keepOpen: true })).toEqual([SENT]);
    expect(last(w, 'notify')?.replyTo).toBeUndefined();
    await expect(tell(w, { text: 'x', replyTo: asked, noReply: true })).rejects.toThrow('--reply-to と --no-reply は、どちらか 1 つにしてください。送っていません');
    await expect(tell(w, { text: 'x', replyTo: asked, keepOpen: true })).rejects.toThrow('--reply-to と --keep-open は、どちらか 1 つにしてください。送っていません');
    await expect(tell(w, { text: 'x', noReply: true, keepOpen: true })).rejects.toThrow('--no-reply と --keep-open は、どちらか 1 つにしてください。送っていません');
    // --keep-open の知らせは、行に印を残し、問いを閉じない: 次の【notify】が、前の問いを返事の先にする。
    expect(last(w, 'notify')?.noReply).toBe(true);
    expect(await tell(w, { text: 'A で' })).toEqual([SENT, `返事の先: 【ask-tpm】迷う（id ${asked}）を付けた`]);
    expect(last(w, 'notify')?.replyTo).toBe(asked);
    // 旗で名指せば、応えた問いにも付く。
    expect(await tell(w, { text: '補い', replyTo: asked })).toEqual([SENT]);
    expect(last(w, 'notify')?.replyTo).toBe(asked);
  });

  test('先無しで送った物（前のバージョンの返事・知らせ）は、それまでの問いを全て応えた物にする（溜めない）', async () => {
    const w = await started();
    await ask(w, '古い問い');
    // 前のバージョンの TPM メンバーの返事の形: 返事の先も、--no-reply の印も無い行。
    tick(w);
    w.tpm.state.append('log.jsonl', { at: w.tpm.now().toISOString(), key: KEY, heading: 'notify', from: TPM_TITLE, to: 'file:1', text: '【notify】前のバージョンの返事', id: 'old-reply', carrier: 'nats' } satisfies Sent);
    expect(await tell(w, { text: '知らせ' })).toEqual([SENT]);
    expect(last(w, 'notify')?.replyTo).toBeUndefined();
    // その知らせ（先無し）の後の問いは、また数える。
    const asked = await ask(w, '新しい問い');
    expect((await tell(w, { text: '答え' }))[1]).toBe(`返事の先: 【ask-tpm】新しい問い（id ${asked}）を付けた`);
  });

  test('問いが 2 つ以上なら、【notify】は送らずに止まり、問いを並べる。名指せば送る', async () => {
    const w = await started();
    const first = await ask(w, '1 つ目');
    tick(w);
    await askDevops(w.se, { what: '置き場を起こす', why: '置けない', urgent: false });
    const second = idOf(last(w, 'ask-devops'));
    const sent = rows(w, 'notify').length;
    await expect(tell(w, { text: '答え' })).rejects.toThrow([
      `${KEY} のメンバーの、まだ応えていない問いが 2 つあります。送っていません。`,
      `--- ${last(w, 'ask-tpm')?.at ?? ''} 【ask-tpm】1 つ目（id ${first}）`,
      `--- ${last(w, 'ask-devops')?.at ?? ''} 【ask-devops】何を: 置き場を起こす／なぜ: 置けない／急ぎ: いいえ（id ${second}）`,
      '--- ここまで',
      'どの問いへの返事かを --reply-to <id> で名指すか、問いへの返事でなく、問いを開いたまま送るなら --keep-open を付けて、打ち直してください',
    ].join('\n'));
    expect(rows(w, 'notify')).toHaveLength(sent);
    expect(w.tpm.state.lines<{ gate: string, detail: string }>('gate.jsonl').at(-1)).toMatchObject({ gate: 'asks', detail: `${KEY}: ${first} ${second}` });
    // 名指して送った後に、残りの問いを並べる（止めない。t-ga87）。
    expect(await tell(w, { text: 'DevOps に振った', replyTo: second })).toEqual([
      SENT,
      'まだ応えていない問いが 1 つ残っています（この送りは閉じない。答えたら --reply-to <id> で閉じる。閉じないと HUMAN の画面に「答えを待つ」が残る）:',
      `--- ${last(w, 'ask-tpm')?.at ?? ''} 【ask-tpm】1 つ目（id ${first}）`,
      '--- ここまで',
    ]);
    // 名指した返事は、指した問いだけを閉じる。残りの 1 つは、次の【notify】が返事の先にする。
    expect(await tell(w, { text: '1 つ目の答え' })).toEqual([SENT, `返事の先: 【ask-tpm】1 つ目（id ${first}）を付けた`]);
    expect(last(w, 'notify')?.replyTo).toBe(first);
  });

  test('先を名指さない【notify】は、同じ本文を 30 秒の内に 2 度送ると止まる（1 度目の後に問いが届いて、2 度目の先が替わっても）', async () => {
    const w = await started();
    await notify(w.tpm, KEY, { text: '同じ知らせ' });
    await askTpm(w.se, { text: '問い', waitingFor: '答え' });
    await expect(notify(w.tpm, KEY, { text: '同じ知らせ' })).rejects.toThrow(/^同じ【notify】を/);
    expect(rows(w, 'notify')).toHaveLength(1);
  });

  test('問いに【brief】【dismiss】で応えた時も、それを返事の先にし、付けた事を結果に出す（取り消す依頼書の先が勝つ）。【dismiss】は問いが 2 つ以上なら、付けずに送る（止めない）', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    const asked = await ask(w, '次は何をするか');
    tick(w);
    expect(await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）', `返事の先: 【ask-tpm】次は何をするか（id ${asked}）を付けた`]);
    expect(last(w, 'brief')?.replyTo).toBe(asked);
    // 取り消す依頼書がある時は、取り消した依頼書が先（問いは、まだ応えていない物として残る）。問いがあると止まるので（t-b6qd）、--keep-open で送る。
    const kept = await ask(w, 'これでよいか');
    tick(w);
    await expect(assign(w.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, supersede: true })).rejects.toThrow('--supersede の【brief】は、取り消す依頼書を返事の先にするので、問いを閉じません。送っていません。');
    expect(await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(3), wait: 0, supersede: true, keepOpen: true })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(last(w, 'brief')?.replyTo).toBe(idOf(rows(w, 'brief')[0]));
    expect(last(w, 'brief')?.noReply).toBe(true);
    // 残った問いは、片付けの指示が返事の先にする。
    tick(w);
    await reportDone(w.se, { ...DONE, summary: '3 つ目' });
    tick(w);
    expect((await dismiss(w.tpm, KEY, { handover: false })).slice(0, 2)).toEqual(['送った: 【dismiss】→ file:1（相手の手が空いた時に届く。送り直さない）', `返事の先: 【ask-tpm】これでよいか（id ${kept}）を付けた`]);
    expect(last(w, 'dismiss')?.replyTo).toBe(kept);
    // 問いが 2 つなら、付けずに送る（止めない）。
    const v = await started();
    await reportDone(v.se, { ...DONE, summary: '済み' });
    await ask(v, 'a');
    await ask(v, 'b');
    tick(v);
    expect(await dismiss(v.tpm, KEY, { handover: false })).toEqual(['送った: 【dismiss】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(last(v, 'dismiss')?.replyTo).toBeUndefined();
  });
});

describe('2 度送りの検査', () => {
  test('命令が先を引く返事も、同じ本文を 30 秒の内に 2 度送ると止まる（1 度目が頼みを済ませて、2 度目の先が替わっても）', async () => {
    const w = await started();
    await reportDone(w.se, { ...DONE, summary: '1 つ目' });
    await assign(w.tpm, KEY, { role: 'software-engineer', brief: B(2), wait: 0 });
    await reportDone(w.se, { ...DONE, summary: '同じ' });
    await expect(reportDone(w.se, { ...DONE, summary: '同じ' })).rejects.toThrow(/^同じ【done】を/);
    expect(rows(w, 'done')).toHaveLength(2);
  });

  test('返事の先を名指した【notify】は、先が違えば同じ本文でも送る（今までどおり）', async () => {
    const w = await started();
    await notify(w.tpm, KEY, { text: '了解', replyTo: 'm-1' });
    await notify(w.tpm, KEY, { text: '了解', replyTo: 'm-2' });
    await expect(notify(w.tpm, KEY, { text: '了解', replyTo: 'm-2' })).rejects.toThrow(/^同じ【notify】を/);
    expect(rows(w, 'notify').map(l => l.replyTo)).toEqual(['m-1', 'm-2']);
  });
});
