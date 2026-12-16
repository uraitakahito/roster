// レビューの 1 周: 課題のメンバーが頼む（roster ask review。Staff Engineer メンバーが無ければ起こし、居ればじかに届ける）→ Staff が返す（roster report review。課題のメンバーへじかに届く）→ 数える（roster review list）。
// どちらも TPM メンバーを通らない。受けない時だけ、課題のメンバーが roster ask tpm --review で上げる。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { placeDir } from '../src/review-place.ts';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { askTpm, dismiss, notify, reportDone, toPeer } from '../src/commands/messages.ts';
import { pageList, pagePath, pagePut, pageReply, type PageRecord } from '../src/commands/page.ts';
import { reviewAllow, reviewCheckout, reviewList } from '../src/commands/review.ts';
import { markBrief } from '../src/commands/review-marks.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview, COMPARE_JQ, reportReview } from '../src/commands/staff.ts';
import { collect } from '../src/commands/timeline.ts';
import { assign, close } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { patchReview, readHead, readReviews, recordHead, reviewLabel, type Review } from '../src/reviews.ts';
import { readRole, requireRole, writeRole } from '../src/roster.ts';
import { DELIVERED_FILE, type DeliveredLine } from '../src/mail.ts';
import type { MessageTrace } from '../src/seen.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';
import { patched } from './mail-helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const STAFF = { role: 'staff-engineer', wait: 0 } as const;
const PR = 'https://github.com/o/r/pull/7';
const SE_TITLE = 'SWE AI-8: 計画と実装';

interface Started extends World { se: Context, plan: string, staffAt: (address: string) => Context, put: (ctx: Context, kind: string) => Promise<string> }

/** TPM メンバーと AI-8 の Software Engineer メンバー（file:1）が名乗った世界。plan は、メンバーが置いた計画のページ。どちらも、Staff Engineer メンバーの skill が在る root。 */
async function started(config: Record<string, unknown> = {}, issue?: string): Promise<Started> {
  const w = world(config);
  const tpm = { ...w.tpm, root: staffRoot() };
  await hello(tpm, TPM);
  await assign(tpm, 'AI-8', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, ...(issue === undefined ? {} : { issue }) });
  const se = { ...w.role('AI-8', 'file:1'), root: staffRoot(), env: { ...w.role('AI-8', 'file:1').env, ROSTER_ROLE: 'software-engineer' } };
  await hello(se);
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-'))), 'p.html');
  writeFileSync(html, '<title>試し</title>');
  const put = async (ctx: Context, kind: string): Promise<string> => (await pagePut(ctx, html, { kind })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  const staffAt = (address: string): Context => {
    const base = w.role('AI-8.staff', address);
    return { ...base, env: { ...base.env, ROSTER_ROLE: 'staff-engineer' } };
  };
  return { ...w, tpm, se, plan: await put(se, 'plan'), staffAt, put };
}

/** started に、頼み 1 つと、それで起きて名乗った Staff Engineer メンバー（file:2）を足した世界。 */
async function asked(config: Record<string, unknown> = {}, issue?: string): Promise<Started & { staff: Context }> {
  const w = await started(config, issue);
  await askReview(w.se, { url: w.plan, focus: '名簿の Key の決め方', wait: 0 });
  const staff = w.staffAt('file:2');
  await hello(staff);
  return { ...w, staff };
}

const texts = (w: World, address: string): string[] => w.posted(address).map(m => m.text);

describe('roster ask review（Staff Engineer メンバーが居ない時: 命令がメンバーを起こす）', () => {
  test('頼みから依頼書を作って置き、それでメンバーを起こす。TPM メンバーには何も届かない', async () => {
    const w = await started({ tracker: 'jira' }, 'AI-8');
    expect(await askReview(w.se, { url: w.plan, focus: '名簿の Key の決め方', wait: 0 })).toEqual([
      '起こした: レビュー AI-8: 計画 plan-1（file:2・Opus 5.5 · high）',
      `folder: ${placeDir(w.se, 'AI-8')}`,
      '名乗り（roster hello）は待っていない',
      expect.stringMatching(/^置き場の印: レビュー待ちにした http:\/\/127\.0\.0\.1:8801\/.+\/AI-8\/brief-1\.html$/) as string,
      '状態: 回答待ち(レビュー): 計画 plan-1',
    ]);
    expect(texts(w, 'file:tpm')).toEqual([]);
    // 説明は見てほしい所、帯は紫
    expect(w.wire.look('file:2')).toEqual({ title: 'レビュー AI-8: 計画 plan-1', description: '名簿の Key の決め方', color: 'Purple' });
    expect(requireRole(w.tpm, 'AI-8.staff')).toMatchObject({ key: 'AI-8.staff', subject: 'AI-8', role: 'staff-engineer', title: 'レビュー AI-8: 計画 plan-1', issue: 'AI-8', model: 'claude-opus-5-5', effort: 'high' });
    const brief = requireRole(w.tpm, 'AI-8.staff').brief ?? '';
    expect(brief).toMatch(new RegExp(`/${basename(w.tpm.state.dir)}/AI-8/brief-1\\.html$`));
    const html = readFileSync((await pagePath(w.tpm, brief))[0] ?? '', 'utf8');
    expect(html).toContain('<section id="summary">');
    for (const part of ['頼み #1', w.plan, '名簿の Key の決め方', SE_TITLE, BRIEF]) expect(html, part).toContain(part);
    // 見る物がページなら、図を字に替えた写しで読む命令を添える。元のページも開けることも書く
    expect(html).toContain(`読み方: <code>roster page path ${w.plan} --review</code>（図を字に替えた写しと、元のページの path が出る。どちらも開いてよい）`);
    // メンバーを起こす時の頼みは、送った記録に印の行で残り、その id が頼みの記録に入る（判定の返事の先になる）。配りの口には置かない
    const launched = w.tpm.state.lines<{ id: string, heading: string, key: string, to: string, text: string, launch?: true, peer?: true, carrier?: string }>('log.jsonl').find(l => l.heading === 'ask-review');
    expect(launched).toMatchObject({ key: 'AI-8', to: 'file:2', text: `【ask-review】${brief} 頼み: #1 ${w.plan}`, launch: true, peer: true, carrier: 'launch' });
    expect(w.posted('file:2')).toEqual([]);
    expect(readReviews(w.tpm)).toEqual([{ n: 1, key: 'AI-8', url: w.plan, focus: '名簿の Key の決め方', by: SE_TITLE, askedAt: '2026-11-20T12:00:00.000Z', brief, ask: launched?.id }]);
    expect(w.wire.status('file:1')?.wait).toBe('回答待ち(レビュー): 計画 plan-1');
  });

  test('Staff Engineer メンバーの compactWindow は、設定の staff-engineer の欄に書いた時だけ（software-engineer の欄は効かない。t-ytmq）', async () => {
    const se = await started({ 'software-engineer': { compactWindow: 200000 } });
    await askReview(se.se, { url: se.plan, wait: 0 });
    expect(requireRole(se.tpm, 'AI-8')).toMatchObject({ compactWindow: '200000' });
    expect(requireRole(se.tpm, 'AI-8.staff')).not.toHaveProperty('compactWindow');
    const staff = await started({ 'staff-engineer': { compactWindow: '300000' } });
    await askReview(staff.se, { url: staff.plan, wait: 0 });
    expect(requireRole(staff.tpm, 'AI-8.staff')).toMatchObject({ compactWindow: '300000' });
  });

  test('Staff Engineer メンバーの model などは、設定の staff-engineer の欄 > 役割の既定（旗は無い）', async () => {
    const w = await started({ 'staff-engineer': { model: 'claude-fable-5-2' } });
    await askReview(w.se, { url: w.plan, wait: 0 });
    expect(requireRole(w.tpm, 'AI-8.staff')).toMatchObject({ model: 'claude-fable-5-2', effort: 'high' });
  });

  test('Staff Engineer メンバーが落ちていたら起こし直し、返っていない前の頼みも新しい依頼書で渡し直す', async () => {
    const w = await asked();
    w.tpm.workspaces.close('file:2');
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    expect((await askReview(w.se, { url: PR, wait: 0 }))[0]).toBe('起こし直した: レビュー AI-8: PR #7 +1（file:3・Opus 5.5 · high）');
    const [one, two] = readReviews(w.tpm);
    expect(one?.brief).toMatch(/brief-2\.html$/);
    expect(two?.brief).toBe(one?.brief);
  });

  test('起こしたメンバーが名乗らなければ、訳を出して止まる。頼みは残る（依頼書は渡してある）', async () => {
    const w = await started();
    await expect(askReview(w.se, { url: w.plan, wait: 4 })).rejects.toThrow(/レビュー AI-8: 計画 plan-1（file:2）が 4 秒たっても名乗りません。[\s\S]*頼み #1 は残してあります。Staff Engineer メンバーが名乗らないことを、roster ask tpm で TPM メンバーに知らせてください（TPM メンバーが、残った居場所を roster close AI-8\.staff で閉じてから起こし直す）。/);
    expect(readReviews(w.tpm)[0]).toMatchObject({ n: 1, brief: expect.stringMatching(/brief-1\.html$/) as string });
  });

  test('メンバーを起こす前に止まった回は、頼みを書かない（打ち直せる）', async () => {
    const w = await started();
    const spawn = w.se.workspaces.spawn.bind(w.se.workspaces);
    w.se.workspaces.spawn = () => {
      throw new Error('居場所を作れない');
    };
    await expect(askReview(w.se, { url: w.plan, wait: 0 })).rejects.toThrow('居場所を作れない');
    expect(readReviews(w.tpm)).toEqual([]);
    w.se.workspaces.spawn = spawn;
    expect((await askReview(w.se, { url: w.plan, wait: 0 }))[0]).toMatch(/^起こし(直し)?た: レビュー AI-8: 計画 plan-1/);
    expect(readReviews(w.tpm).map(r => r.n)).toEqual([1]);
  });

  test('skill がまだ無ければ、頼みを書かずに止まる', async () => {
    const w = await started();
    const se = { ...w.se, root: w.tpm.project };
    await expect(askReview(se, { url: w.plan, wait: 0 })).rejects.toThrow(/skill \/staff-engineer がまだありません/);
    expect(readReviews(w.tpm)).toEqual([]);
  });

  test('見る物は、置き場のページか PR の URL。同じ物は 2 度頼めない。Staff と Auditor からは頼めない', async () => {
    const w = await asked();
    await expect(askReview(w.se, { url: 'cli/src/guard.ts' })).rejects.toThrow(/--url は、置き場のページか github\.com の PR の URL にしてください/);
    await expect(askReview(w.se, { url: w.plan })).rejects.toThrow(/同じ物のレビューを、もう頼んであります（#1。[\s\S]*判定は Staff Engineer メンバーから【review】で届きます/);
    await expect(askReview(w.staff, { url: w.plan })).rejects.toThrow(/Staff Engineer メンバーは roster ask review を打ちません/);
    const auditor = { ...w.se, env: { ...w.se.env, ROSTER_KEY: 'audit', ROSTER_ROLE: 'auditor' } };
    w.tpm.state.write('roles/audit.jsonc', { ...requireRole(w.tpm, 'AI-8'), key: 'audit', role: 'auditor', title: 'Audit' });
    await expect(askReview(auditor, { url: w.plan })).rejects.toThrow(/Auditor は roster ask review を打ちません/);
  });

  test('頼みの番号は、同じ番号の file を「在れば失敗」で作って決める（同時に頼んでも重ならない）', async () => {
    const w = await started();
    // 別のメンバーが、番号を読んだ後・書く前に #1 を取った形
    w.tpm.state.write('reviews/1.jsonc', { n: 1, key: 't-a3b4', url: PR, by: 'SWE t-a3b4', askedAt: '2026-11-20T11:59:00.000Z' });
    await askReview(w.se, { url: w.plan, wait: 0 });
    expect(readReviews(w.tpm).map(r => [r.n, r.key])).toEqual([[1, 't-a3b4'], [2, 'AI-8']]);
  });
});

describe('roster ask review（Staff Engineer メンバーが居る時: じかに届ける）', () => {
  test('【ask-review】が Staff Engineer メンバーへじかに届き、その題と説明が替わる。TPM メンバーには何も届かない', async () => {
    const w = await asked();
    w.staff.now = () => new Date('2026-11-20T12:05:00.000Z');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'このままでよい' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    expect(await askReview(w.se, { url: PR })).toEqual(['送った: 【ask-review】→ file:2（相手の手が空いた時に届く。送り直さない）', expect.stringMatching(/^置き場の印: レビュー待ちにした http:\/\/127\.0\.0\.1:8801\/.+\/AI-8\/brief-2\.html$/) as string, '状態: 回答待ち(レビュー): PR #7']);
    const got = w.posted('file:2').at(-1);
    expect(got?.from).toBe(SE_TITLE);
    expect(got?.text).toMatch(new RegExp(`^【ask-review】http://127\\.0\\.0\\.1:8801/.+/AI-8/brief-2\\.html 頼み: #2 ${PR}$`));
    expect(texts(w, 'file:tpm')).toEqual([]);
    // 題と説明は、新しい頼みに替わる（見てほしい所の無い頼みなので、前の説明は消える）。名簿の題と依頼書も同じにする
    expect(w.wire.look('file:2')).toEqual({ title: 'レビュー AI-8: PR #7', color: 'Purple' });
    expect(requireRole(w.tpm, 'AI-8.staff')).toMatchObject({ title: 'レビュー AI-8: PR #7', brief: expect.stringMatching(/brief-2\.html$/) as string });
    expect(readReviews(w.tpm)[1]).toMatchObject({ n: 2, url: PR, brief: expect.stringMatching(/brief-2\.html$/) as string });
    // Staff の次のメッセージは、新しい題で課題のメンバーに届く
    w.staff.now = () => new Date('2026-11-20T12:30:00.000Z');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    expect(w.posted('file:1').at(-1)?.from).toBe('レビュー AI-8: PR #7');
  });

  test('前の頼みが返っていなければ、後ろに積む。Staff Engineer メンバーは古い依頼書の頼みから返す', async () => {
    const w = await asked();
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR, focus: '試験の抜け' });
    expect(texts(w, 'file:2').at(-1)).toMatch(/brief-2\.html 頼み: #2 https:\/\/github\.com\/o\/r\/pull\/7 見てほしい所: 試験の抜け #1を済ませてから、これをする$/);
    // Staff Engineer メンバーの題は、返っていない頼みをみな数える（新しい頼みと +1）
    expect(w.wire.look('file:2')?.title).toBe('レビュー AI-8: PR #7 +1');
    w.staff.now = () => new Date('2026-11-20T12:20:00.000Z');
    const first = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: first, verdict: 'reject', summary: '依頼と違う' });
    expect(texts(w, 'file:1').at(-1)).toMatch(/／頼み: #1$/);
    expect(readReviews(w.tpm).map(r => [r.n, r.verdict])).toEqual([[1, 'reject'], [2, undefined]]);
    w.staff.now = () => new Date('2026-11-20T12:30:00.000Z');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    expect(texts(w, 'file:1').at(-1)).toMatch(/／頼み: #2／見た commit を記録できなかった（頼んだ時の head を読めず、頼みの後の checkout も無い）。merge の前に見直しが要る$/);
    expect(readReviews(w.tpm).map(r => [r.n, r.verdict, r.page === first])).toEqual([[1, 'reject', true], [2, 'approve', false]]);
  });

  test('送れなかった回は、頼みを書かない（打ち直せる）', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    // 置く所で、配りの口が誤りを返す。
    const failing = await patched(w.se, { put: () => Promise.reject(new Error('送れない')) });
    await expect(askReview(failing, { url: PR })).rejects.toThrow(/^メッセージキューが応えません。送っていません（送れない）/);
    expect(readReviews(w.tpm).map(r => r.n)).toEqual([1]);
    expect((await askReview(w.se, { url: PR }))[0]).toBe('送った: 【ask-review】→ file:2（相手の手が空いた時に届く。送り直さない）');
  });

  test('送った後の失敗では、頼みを消さない（Staff Engineer メンバーにはもう届いている）', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    const state = Object.assign(Object.create(w.se.state) as Context['state'], {
      write: (): never => {
        throw new Error('書けない');
      },
    });
    await expect(askReview({ ...w.se, state }, { url: PR })).rejects.toThrow('書けない');
    expect(texts(w, 'file:2').at(-1)).toMatch(/^【ask-review】.+ 頼み: #2 /);
    expect(readReviews(w.tpm).map(r => r.n)).toEqual([1, 2]);
  });

  test('まだ Staff Engineer メンバーに渡していない前の頼み（前の流れで TPM メンバーに送られたままの物）は、同じ依頼書で一緒に渡す', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    w.tpm.state.write('reviews/2.jsonc', { n: 2, key: 'AI-8', url: 'https://github.com/o/r/pull/6', by: SE_TITLE, askedAt: '2026-11-20T12:05:00.000Z' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR });
    expect(texts(w, 'file:2').at(-1)).toMatch(/brief-2\.html 頼み: #2 #3 https:\/\/github\.com\/o\/r\/pull\/7$/);
    const [, two, three] = readReviews(w.tpm);
    expect(two?.brief).toMatch(/brief-2\.html$/);
    expect(three?.brief).toBe(two?.brief);
    expect(w.wire.look('file:2')?.title).toBe('レビュー AI-8: PR #7 +1');
  });

  test('Staff Engineer メンバーの題を替えられなくても止めない。依頼書は渡したまま、名簿の題は替えずに 1 行で知らせる', async () => {
    const w = await asked();
    w.staff.now = () => new Date('2026-11-20T12:20:00.000Z');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    w.se.now = () => new Date('2026-11-20T12:30:00.000Z');
    const relabel = (): never => {
      throw new Error('Workspace ref not found');
    };
    const se = { ...w.se, workspaces: Object.assign(Object.create(w.se.workspaces) as Context['workspaces'], { relabel }) };
    expect(await askReview(se, { url: PR })).toEqual(['送った: 【ask-review】→ file:2（相手の手が空いた時に届く。送り直さない）', '居場所の題を替えられなかった（名簿の題は レビュー AI-8: 計画 plan-1 のまま）: Workspace ref not found', expect.stringMatching(/^置き場の印: レビュー待ちにした http:\/\/127\.0\.0\.1:8801\/.+\/AI-8\/brief-2\.html$/) as string, '状態: 回答待ち(レビュー): PR #7']);
    expect(requireRole(w.tpm, 'AI-8.staff').title).toBe('レビュー AI-8: 計画 plan-1');
    expect(readReviews(w.tpm)[1]?.brief).toMatch(/brief-2\.html$/);
  });

  test('同じメッセージを 30 秒の内に 2 度は送らない（相手の宛先で数える）', async () => {
    const w = await asked();
    const self = requireRole(w.tpm, 'AI-8');
    const member = requireRole(w.tpm, 'AI-8.staff');
    await toPeer(w.se, self, member, 'ask-review', '同じ本文');
    await expect(toPeer(w.se, self, member, 'ask-review', '同じ本文')).rejects.toThrow(/同じ【ask-review】を、.+ にもう送っています/);
    expect(texts(w, 'file:2').filter(t => t === '【ask-review】同じ本文')).toHaveLength(1);
  });
});

describe('roster assign --role staff-engineer（TPM メンバーの起こし直し）', () => {
  test('頼みが無ければ止まる。渡してある頼みを 2 度は依頼書にしない。--brief は書けない', async () => {
    const w = await started();
    await expect(assign(w.tpm, 'AI-8', STAFF)).rejects.toThrow(/AI-8 に、まだ依頼書にしていないレビューの頼みがありません。頼むのは課題のメンバー（roster ask review）/);
    await expect(assign(w.tpm, 'AI-8', { ...STAFF, brief: BRIEF })).rejects.toThrow(/Staff Engineer メンバーへの依頼書は、レビューの頼み（roster ask review）から命令が作ります。--brief は書かない/);
    await askReview(w.se, { url: w.plan, wait: 0 });
    await hello(w.staffAt('file:2'));
    await expect(assign(w.tpm, 'AI-8', STAFF)).rejects.toThrow(/まだ依頼書にしていないレビューの頼みがありません/);
    expect(w.wire.workspaces().map(s => s.address)).toEqual(['file:1', 'file:2']);
  });

  test('返っていない頼みがあるのに Staff Engineer メンバーが落ちたら、TPM メンバーが起こし直せる（旗で model も変えられる）', async () => {
    const w = await asked();
    w.tpm.workspaces.close('file:2');
    expect((await assign(w.tpm, 'AI-8', { ...STAFF, model: 'claude-fable-5-2' }))[0]).toBe('起こし直した: レビュー AI-8: 計画 plan-1（file:3・Fable 5.2 · high）');
    expect(readReviews(w.tpm)[0]?.brief).toMatch(/brief-2\.html$/);
  });

  test('起こしたメンバーが名乗らずに居場所が残った時は、TPM メンバーがメンバーを閉じてから起こし直す', async () => {
    const w = await started();
    await expect(askReview(w.se, { url: w.plan, wait: 4 })).rejects.toThrow(/名乗りません/);
    // 居場所が残っている間は、頼みはもう依頼書にしてあるので、起こし直しは止まる
    await expect(assign(w.tpm, 'AI-8', STAFF)).rejects.toThrow(/まだ依頼書にしていないレビューの頼みがありません/);
    await close(w.tpm, 'AI-8.staff');
    expect((await assign(w.tpm, 'AI-8', STAFF))[0]).toBe('起こした: レビュー AI-8: 計画 plan-1（file:3・Opus 5.5 · high）');
    expect(readReviews(w.tpm)[0]?.brief).toMatch(/brief-2\.html$/);
  });

  test('--supersede は、じかに届いた頼みも「済んでいない依頼書」に数えて取り消し、新しい依頼書に入れ直す', async () => {
    const w = await asked();
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR });
    await assign(w.tpm, 'AI-8', { ...STAFF, supersede: true });
    expect(texts(w, 'file:2').at(-1)).toMatch(/^【brief】.+brief-3\.html.* 取り消す: brief-1（.+）・brief-2（.+）$/);
    const [one, two] = readReviews(w.tpm);
    expect(one?.brief).toMatch(/brief-3\.html$/);
    expect(two?.brief).toBe(one?.brief);
    // 頼みが 2 つの依頼書は、新しい方の頼みと +1
    expect(w.wire.look('file:2')?.title).toBe('レビュー AI-8: PR #7 +1');
    w.staff.now = () => new Date('2026-11-20T12:20:00.000Z');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'concerns', summary: '2 つとも見た' });
    expect(texts(w, 'file:1').at(-1)).toMatch(/／頼み: #1 #2／見た commit を記録できなかった（#2: 頼んだ時の head を読めず、頼みの後の checkout も無い）。merge の前に見直しが要る$/);
  });
});

describe('roster report review', () => {
  test('課題のメンバーへじかに【review】を送り、判定を記録に書き、次の頼みを待つ。TPM メンバーには何も届かない', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    expect(page).toMatch(/\/AI-8\/review-1\.html$/);
    w.staff.now = () => new Date('2026-11-20T12:07:00.000Z');
    expect(await reportReview(w.staff, { url: page, verdict: 'concerns', summary: 'Key の形に抜けが 1 つ' })).toEqual([
      '送った: 【review】→ file:1（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 判定と見た物を書いた ${page}`,
      expect.stringMatching(/^置き場の印: レビュー済みにした http:\/\/127\.0\.0\.1:8801\/.+\/AI-8\/brief-1\.html$/) as string,
      '状態: 回答待ち(レビュー): 次の頼み',
    ]);
    expect(w.posted('file:1').at(-1)).toMatchObject({ from: 'レビュー AI-8: 計画 plan-1', text: `【review】${page} 判定: 気になる所あり（concerns）／一言: Key の形に抜けが 1 つ／頼み: #1` });
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(readReviews(w.tpm)[0]).toMatchObject({ n: 1, verdict: 'concerns', page, summary: 'Key の形に抜けが 1 つ', reviewedAt: '2026-11-20T12:07:00.000Z' });
    expect(w.wire.status('file:2')?.wait).toBe('回答待ち(レビュー): 次の頼み');
  });

  test('<repo>#<PR> の課題（Dependabot の PR）も、依頼書・レビューのページを roster_330 に置き、report review が通る（t-jdcu）', async () => {
    const w = world();
    const tpm = { ...w.tpm, root: staffRoot() };
    await hello(tpm, TPM);
    await assign(tpm, 'roster#330', { role: 'software-engineer', title: 'PR', brief: BRIEF, wait: 0 });
    const base = w.role('roster#330', 'file:1');
    const se = { ...base, root: staffRoot(), env: { ...base.env, ROSTER_ROLE: 'software-engineer' } };
    await hello(se);
    await askReview(se, { url: [PR], wait: 0 });
    const staffBase = w.role('roster#330.staff', 'file:2');
    const staff = { ...staffBase, env: { ...staffBase.env, ROSTER_ROLE: 'staff-engineer' } };
    await hello(staff);
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-review-'))), 'r.html');
    writeFileSync(html, '<title>試し</title>');
    const page = (await pagePut(staff, html, { kind: 'review' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    expect(page).toMatch(/\/roster_330\/review-1\.html$/);
    expect((await reportReview(staff, { url: page, verdict: 'approve', summary: 'よい' }))[0]).toBe('送った: 【review】→ file:1（相手の手が空いた時に届く。送り直さない）');
    expect(readReviews(w.tpm)[0]).toMatchObject({ key: 'roster#330', verdict: 'approve', page });
  });

  test('課題があれば、記録「レビュー」を書く', async () => {
    const w = await asked({ tracker: 'jira' }, 'AI-8');
    const out = await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'reject', summary: '依頼と違う' });
    expect(out[0]).toBe('記録を書いた: AI-8【レビュー】');
    expect(w.tpm.state.lines<{ issue: string, kind: string, by: string }>('tracker.jsonl').at(-1)).toMatchObject({ issue: 'AI-8', kind: 'レビュー', by: 'AI-8.staff' });
  });

  test('課題のメンバーの居場所が無ければ、送らず・記録も判定も書かずに止まる', async () => {
    const w = await asked({ tracker: 'jira' }, 'AI-8');
    w.tpm.workspaces.close('file:1');
    const comments = (): number => w.tpm.state.lines<{ kind?: string }>('tracker.jsonl').filter(l => l.kind === 'レビュー').length;
    await expect(reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' })).rejects.toThrow('AI-8 の居場所がありません。送っていません・記録も書いていません。roster ask tpm で TPM メンバーに知らせてください');
    expect(comments()).toBe(0);
    expect(readReviews(w.tpm)[0]?.verdict).toBeUndefined();
  });

  test('打てるのは Staff だけ。判定は 4 つの語、ページは置き場のレビューのページ、返す頼みが要る', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    await expect(reportReview(w.se, { url: page, verdict: 'approve', summary: 'x' })).rejects.toThrow(/roster report review は、Staff Engineer メンバー（Staff Engineer メンバー）か、repo のメンバーの頼みを受けた Tech Lead メンバーが打ちます/);
    await expect(reportReview(w.staff, { url: page, verdict: 'ok', summary: 'x' })).rejects.toThrow(/--verdict は approve・concerns・reject・not-assessed のどれかにしてください/);
    await expect(reportReview(w.staff, { url: w.plan, verdict: 'approve', summary: 'x' })).rejects.toThrow(/--url は、roster page put --kind review で置いたレビューのページの URL にしてください/);
    const other = page.replace('/AI-8/', '/AI-9/');
    await expect(reportReview(w.staff, { url: other, verdict: 'approve', summary: 'x' })).rejects.toThrow(/AI-8 のレビューのページにしてください/);
    await reportReview(w.staff, { url: page, verdict: 'not-assessed', summary: 'PR が読めない' });
    w.staff.now = () => new Date('2026-11-20T12:30:00.000Z');
    await expect(reportReview(w.staff, { url: page, verdict: 'approve', summary: '2 度目' })).rejects.toThrow(/AI-8 に、返していないレビューの頼みがありません/);
  });
});

describe('時系列の行き違いの印（じかの 2 通）', () => {
  test('課題のメンバーと Staff Engineer メンバーの間の、逆向きのじかの物だけを相手に数える', async () => {
    const w = await asked();
    const at = (ctx: Context, hhmmss: string): void => {
      ctx.now = () => new Date(`2026-11-20T${hhmmss}.000Z`);
    };
    const id = (address: string): string => w.posted(address).at(-1)?.id ?? '';
    // hook が渡した時刻（渡した記録）。足場は、置いた時に渡した事にするので、この幕の時刻に書き直す。
    const arrive = (message: string, hhmmss: string): void => w.tpm.state.append(DELIVERED_FILE, { at: `2026-11-20T${hhmmss}.000Z`, id: message, to: w.posted('file:1').some(m => m.id === message) ? 'AI-8' : 'AI-8_2estaff', when: 'wake', nth: 1 } satisfies DeliveredLine);
    // 12:10 課題のメンバーが PR のレビューを頼む（Staff Engineer メンバーに届くのは 12:15）。その前に、12:11 課題のメンバーが TPM メンバーへ問い、12:12 Staff Engineer メンバーが前の頼みの判定を返し、12:13 TPM メンバーが答える（届くのは 12:20）。
    at(w.se, '12:10:00');
    await askReview(w.se, { url: PR });
    const asking = id('file:2');
    at(w.se, '12:11:00');
    await askTpm(w.se, { text: '案で迷う', waitingFor: '案' });
    at(w.staff, '12:12:00');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    const judged = id('file:1');
    at(w.tpm, '12:13:00');
    await notify(w.tpm, 'AI-8', { text: 'A で進める' });
    const answered = id('file:1');
    w.tpm.state.remove(DELIVERED_FILE);
    arrive(asking, '12:15:00');
    arrive(judged, '12:12:01');
    arrive(answered, '12:20:00');
    const crossings = Object.fromEntries(collect(w.tpm, 'AI-8').filter(e => e.kind === 'メッセージ').map(e => [e.what.split('（id ').at(-1)?.replace('）', '') ?? '', e.notes.filter(n => n.startsWith('行き違い'))]));
    // 頼みが届く前に Staff Engineer メンバーが送った判定は、行き違い。課題のメンバーが自分で続けて送った【ask-tpm】と、TPM メンバーの【notify】は、相手の物に数えない
    expect(crossings[asking]).toEqual(['行き違い: これが届く前に、相手が 1 件送った（【review】12:12:00）']);
    expect(crossings[judged]).toEqual([]);
    // TPM メンバーの【notify】の相手は課題のメンバー。届く前のじかの物（頼み・判定）は数えない
    at(w.se, '12:14:00');
    await askReview(w.se, { url: await w.put(w.se, 'plan') });
    expect(collect(w.tpm, 'AI-8').find(e => e.what.includes(`（id ${answered}）`))?.notes.filter(n => n.startsWith('行き違い'))).toEqual([]);
  });

  test('前の版が TPM メンバーへ送った【ask-review】（じかの印の無い行）は、今までどおり「同じ Key で向きが逆」で数える', async () => {
    const w = await started();
    const line = (at: string, heading: string, from: string, to: string, id: string): void => w.tpm.state.append('log.jsonl', { at: `2026-11-20T${at}.000Z`, key: 'AI-8', heading, from, to, text: `【${heading}】x`, id, delivered: false });
    line('13:00:00', 'ask-review', SE_TITLE, 'file:tpm', 'old-ask');
    line('13:01:00', 'notify', 'Technical Program Manager', 'file:1', 'old-notify');
    w.tpm.state.append('deliveries.jsonl', { id: 'old-ask', deliveredAt: '2026-11-20T13:02:00.000Z' } satisfies MessageTrace);
    expect(collect(w.tpm, 'AI-8').find(e => e.what.includes('（id old-ask）'))?.notes.filter(n => n.startsWith('行き違い'))).toEqual(['行き違い: これが届く前に、相手が 1 件送った（【notify】13:01:00）']);
  });
});

describe('roster ask tpm --review（判定を受けずに上げる）', () => {
  test('本文にレビューのページの URL が入り、頼みの記録に上げた時刻が残る', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    w.staff.now = () => new Date('2026-11-20T12:07:00.000Z');
    await reportReview(w.staff, { url: page, verdict: 'reject', summary: '依頼と違う' });
    w.se.now = () => new Date('2026-11-20T12:15:00.000Z');
    expect(await askTpm(w.se, { text: '指摘 1 は依頼書の範囲の外。お勧め: 直さない', waitingFor: 'レビューの食い違い', review: 1 })).toEqual([
      '送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      `置き場の印: 上げた（TPM メンバーの返事待ち）にした ${page}`,
      '状態: 回答待ち(TPM): レビューの食い違い',
    ]);
    expect(texts(w, 'file:tpm')).toEqual([`【ask-tpm】レビュー #1（判定: 直すべき。${page}）を受けない: 指摘 1 は依頼書の範囲の外。お勧め: 直さない`]);
    expect(readReviews(w.tpm)[0]).toMatchObject({ n: 1, verdict: 'reject', escalatedAt: '2026-11-20T12:15:00.000Z' });
    // 2 度目に上げても、最初に上げた時刻を残す
    w.se.now = () => new Date('2026-11-20T12:40:00.000Z');
    await askTpm(w.se, { text: '訳を足す', waitingFor: 'レビューの食い違い', review: 1 });
    expect(readReviews(w.tpm)[0]?.escalatedAt).toBe('2026-11-20T12:15:00.000Z');
    expect(reviewList(w.tpm, { key: 'AI-8' })).toEqual([
      `#1  AI-8  直すべき・TPM メンバーに上げた  ${w.plan}  11-20 12:00 に頼んだ・7 分で返った  ${page}`,
      '頼み 1 件: よい 0・気になる所あり 0・直すべき 1・見られなかった 0・まだ 0・TPM メンバーに上げた 1',
    ]);
  });

  test('自分の課題の、「直すべき」が返った頼みの番号だけを受ける', async () => {
    const w = await asked();
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'a', review: 1 })).rejects.toThrow(/レビュー #1 は、まだ判定が返っていません。送っていません/);
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'a', review: 9 })).rejects.toThrow(/--review は、自分の課題（AI-8）のレビューの頼みの番号にしてください/);
    w.tpm.state.write('reviews/2.jsonc', { n: 2, key: 't-a3b4', url: PR, by: 'SWE t-a3b4', askedAt: '2026-11-20T11:59:00.000Z', verdict: 'reject', page: 'http://127.0.0.1:8801/p/t-a3b4/review-1.html' });
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'a', review: 2 })).rejects.toThrow(/--review は、自分の課題（AI-8）のレビューの頼みの番号にしてください/);
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'concerns', summary: '気になる' });
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'a', review: 1 })).rejects.toThrow(/レビュー #1 の判定は「気になる所あり」です。--review で上げるのは「直すべき」を受けない時だけです/);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });
});

describe('roster review list', () => {
  test('頼みごとの行と、合わせた数を出す', async () => {
    const w = await asked();
    w.staff.now = () => new Date('2026-11-20T12:07:00.000Z');
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'concerns', summary: 'Key の形に抜けが 1 つ' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR });
    expect(reviewList(w.tpm, {})).toEqual([
      `#1  AI-8  気になる所あり  ${w.plan}  11-20 12:00 に頼んだ・7 分で返った  ${page}`,
      `#2  AI-8  まだ（Staff Engineer メンバーが見ている）  ${PR}  11-20 12:10 に頼んだ`,
      '頼み 2 件: よい 0・気になる所あり 1・直すべき 0・見られなかった 0・まだ 1・TPM メンバーに上げた 0',
      '結果の【done】を出した課題 0 件のうち、レビューを頼んでいない課題: 0 件',
    ]);
    expect(reviewList(w.tpm, { key: 'AI-9' })).toEqual(['AI-9 のレビューの頼みは無い']);
  });

  test('メンバーの起こしの id が、頼みを渡した回と違えば「前の回の Staff Engineer メンバーに渡した」と出す（t-9tac）', async () => {
    const w = await asked();
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-8.staff')!, launch: 'S1' });
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    await askReview(w.se, { url: PR });
    expect(readReviews(w.tpm).map(r => r.launch)).toEqual([undefined, 'S1']);
    expect(reviewList(w.tpm, { key: 'AI-8' }).slice(0, 2)).toEqual([
      `#1  AI-8  まだ（Staff Engineer メンバーが見ている）  ${w.plan}  11-20 12:00 に頼んだ`,
      `#2  AI-8  まだ（Staff Engineer メンバーが見ている）  ${PR}  11-20 12:10 に頼んだ`,
    ]);
    writeRole(w.tpm, { ...readRole(w.tpm, 'AI-8.staff')!, launch: 'S2' });
    // 起こしの id を持たない前の頼みは、今までどおり
    expect(reviewList(w.tpm, { key: 'AI-8' }).slice(0, 2)).toEqual([
      `#1  AI-8  まだ（Staff Engineer メンバーが見ている）  ${w.plan}  11-20 12:00 に頼んだ`,
      `#2  AI-8  まだ（前の回の Staff Engineer メンバーに渡した）  ${PR}  11-20 12:10 に頼んだ`,
    ]);
  });

  test('レビューを頼まずに結果の【done】を出した課題を数える', async () => {
    const w = await asked();
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '小さい直し', brief: BRIEF, wait: 0 });
    const other = { ...w.role('t-x7k2', 'file:3'), env: { ...w.role('t-x7k2', 'file:3').env, ROSTER_ROLE: 'software-engineer' } };
    await hello(other);
    await reportDone(other, { url: await w.put(other, 'result'), kind: 'result', summary: '直した', remaining: 'なし', decisions: 'なし', points: [] });
    await reportDone(w.se, { url: await w.put(w.se, 'result'), kind: 'result', summary: '入れた', remaining: 'なし', decisions: 'なし', points: [] });
    expect(reviewList(w.tpm, {}).at(-1)).toBe('結果の【done】を出した課題 2 件のうち、レビューを頼んでいない課題: 1 件（t-x7k2）');
    // 初めての頼みより前に出た【done】は数えない（レビューの仕組みが入る前の課題）
    w.tpm.state.append('log.jsonl', { at: '2026-11-19T10:00:00.000Z', key: 't-old1', heading: 'done', from: 'SWE t-old1', to: 'file:tpm', text: '【done】http://127.0.0.1:8801/p/t-old1/result-1.html 要点: 前の課題', id: 'old', delivered: true });
    expect(reviewList(w.tpm, {}).at(-1)).toBe('結果の【done】を出した課題 2 件のうち、レビューを頼んでいない課題: 1 件（t-x7k2）');
  });
});

describe('Staff Engineer メンバーの題と説明（reviewLabel）', () => {
  const ask = (n: number, url: string, focus?: string): Review => ({ n, key: 'AI-8', url, by: 'SWE AI-8: 題', askedAt: '2026-11-20T12:00:00.000Z', ...(focus === undefined ? {} : { focus }) });
  const page = (name: string): string => `http://127.0.0.1:8801/p/AI-8/${name}.html`;

  test('PR は PR #<番号>、置き場のページは種類の名と file の名', () => {
    expect(reviewLabel([ask(1, 'https://github.com/o/r/pull/180')])).toEqual({ target: 'PR #180' });
    expect(reviewLabel([ask(1, page('plan-2'))])).toEqual({ target: '計画 plan-2' });
    expect(reviewLabel([ask(1, page('proposal-1'))])).toEqual({ target: '提案 proposal-1' });
    expect(reviewLabel([ask(1, page('result-3'))])).toEqual({ target: '結果 result-3' });
    expect(reviewLabel([ask(1, page('confirm-1'))])).toEqual({ target: 'confirm-1' });
    // 節の印・問い・末尾の / は除く。読めない URL は元の字のまま
    expect(reviewLabel([ask(1, `${page('plan-2')}#risks`)])).toEqual({ target: '計画 plan-2' });
    expect(reviewLabel([ask(1, `${page('plan-2')}?v=1`)])).toEqual({ target: '計画 plan-2' });
    expect(reviewLabel([ask(1, 'http://127.0.0.1:8801/p/AI-8/')])).toEqual({ target: 'AI-8' });
    expect(reviewLabel([ask(1, 'not a url')])).toEqual({ target: 'not a url' });
  });

  test('頼みが 2 つ以上なら、番号の新しい頼みと +<残りの数>。説明も新しい頼みの見てほしい所', () => {
    expect(reviewLabel([ask(3, page('plan-1'), '古い'), ask(5, 'https://github.com/o/r/pull/9', '新しい'), ask(4, page('plan-2'))])).toEqual({ target: 'PR #9 +2', description: '新しい' });
  });

  test('長い見てほしい所は 24 字で切って「…」を付ける', () => {
    const long = 'あ'.repeat(30);
    expect(reviewLabel([ask(1, page('plan-1'), long)]).description).toBe(`${'あ'.repeat(24)}…`);
    expect(reviewLabel([ask(1, page('plan-1'), 'い'.repeat(24))]).description).toBe('い'.repeat(24));
  });
});

describe('置き場のレビューの印', () => {
  /** 置き場の中の、AI-8 のページの記録。 */
  const record = (w: World, page: string): PageRecord | undefined => w.store.pages.get(`/${basename(w.tpm.state.dir)}/AI-8/${page}.html`)?.record;
  /** 置き場の中の path（見た物に書く形）。 */
  const path = (w: World, url: string): string => url.replace('http://127.0.0.1:8801', '');

  test('頼むと、依頼書に見る物を書いてレビュー待ちにする。Product Manager の返事待ちには入らない', async () => {
    const w = await asked();
    expect(record(w, 'brief-1')).toMatchObject({ waits_on: 'review', targets: [path(w, w.plan)] });
    expect(record(w, 'brief-1')?.asked_at).toBeDefined();
    expect(await pageList(w.tpm, { key: 'AI-8', reply: 'waiting' })).toEqual(['合うページは無い']);
    expect((await pageList(w.tpm, { key: 'AI-8', reply: 'waiting', on: 'review' }))[0]).toMatch(/brief-1\.html/);
  });

  test('判定を返すと、レビューのページに判定と見た物を書き、依頼書をレビュー済みにする', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'concerns', summary: '1 つ' });
    expect(record(w, 'review-1')).toMatchObject({ verdict: 'concerns', targets: [path(w, w.plan)] });
    expect(record(w, 'brief-1')).toMatchObject({ waits_on: 'review' });
    expect(record(w, 'brief-1')?.answered_at).toBeDefined();
  });

  test('頼みが 2 つの依頼書は、見た物を 2 つ書く。起こし直しでは、新しい依頼書を待ちにし、前の依頼書の待ちを外す', async () => {
    const w = await asked();
    w.tpm.workspaces.close('file:2');
    w.se.now = () => new Date('2026-11-20T12:10:00.000Z');
    const out = await askReview(w.se, { url: PR, wait: 0 });
    expect(out).toContainEqual(expect.stringMatching(/^置き場の印: 置き換えたので、前の依頼書のレビュー待ちを外した .+\/brief-1\.html$/));
    expect(record(w, 'brief-2')).toMatchObject({ waits_on: 'review', targets: [path(w, w.plan), PR] });
    expect(record(w, 'brief-1')?.answered_at).toBeDefined();
    // 判定は、2 つの見た物をみな書く
    await hello(w.staffAt('file:3'));
    await reportReview(w.staffAt('file:3'), { url: await w.put(w.staffAt('file:3'), 'review'), verdict: 'approve', summary: 'よい' });
    expect(record(w, 'review-1')).toMatchObject({ verdict: 'approve', targets: [path(w, w.plan), PR] });
    expect(record(w, 'brief-2')?.answered_at).toBeDefined();
  });

  test('TPM メンバーの起こし直し（roster assign --role staff-engineer）でも、新しい依頼書を待ちにし、前の依頼書の待ちを外す', async () => {
    const w = await asked();
    w.tpm.workspaces.close('file:2');
    const out = await assign(w.tpm, 'AI-8', STAFF);
    expect(out).toContainEqual(expect.stringMatching(/^置き場の印: レビュー待ちにした .+\/brief-2\.html$/));
    expect(record(w, 'brief-2')).toMatchObject({ waits_on: 'review', targets: [path(w, w.plan)] });
    expect(record(w, 'brief-1')?.answered_at).toBeDefined();
  });

  test('上げると、レビューのページを TPM メンバーの待ち（上げた）にする。TPM メンバーが --on tpm で外す', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'reject', summary: '依頼と違う' });
    await askTpm(w.se, { text: '受けない', waitingFor: 'レビューの食い違い', review: 1 });
    expect(record(w, 'review-1')).toMatchObject({ waits_on: 'tpm', verdict: 'reject' });
    expect((await pageList(w.tpm, { key: 'AI-8', reply: 'waiting', on: 'tpm' }))[0]).toMatch(/review-1\.html/);
    // 相手を違えて外そうとすると止まり、何も替えない
    await expect(pageReply(w.tpm, [page], { answered: true })).rejects.toThrow(/--on pm の相手の返事を待っていません/);
    expect(await pageReply(w.tpm, [page], { answered: true, on: 'tpm' })).toEqual([`決まったにした: ${page}`]);
    expect(record(w, 'review-1')?.answered_at).toBeDefined();
  });

  test('【dismiss】は、残ったレビュー待ち・上げた件も、待ちの相手ごとに並べる', async () => {
    const w = await asked();
    const out = await dismiss(w.tpm, 'AI-8', { handover: false, supersede: true });
    expect(out).toContain('置き場に、AI-8 のレビュー待ちの依頼書が 1 枚残っています:');
    expect(out).toContain('もう答えが要らなければ、roster page reply <URL>… --answered --on review で印を外す');
    expect(out.join('\n')).not.toMatch(/の返事待ちのページが/);
  });

  test('置き場が応えない時の直す手には、待ちの相手が付く', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'reject', summary: '依頼と違う' });
    w.store.down = true;
    const out = await askTpm(w.se, { text: '受けない', waitingFor: 'レビューの食い違い', review: 1 });
    expect(out).toContain(`置き場の印: 付けていない（置き場が応えない。メッセージは送った。後で TPM メンバーが roster page reply ${page} --waiting --on tpm で直せる）`);
  });
});

describe('置き場の印を付けられない時（review-3 の指摘）', () => {
  /** 置き場の中の、AI-8 のページの記録。 */
  const record = (w: World, page: string): PageRecord | undefined => w.store.pages.get(`/${basename(w.tpm.state.dir)}/AI-8/${page}.html`)?.record;

  test('メンバーを起こす前に止まった回は、依頼書をレビュー待ちにしない（頼みも消えるので、待ちが残り続けないように）', async () => {
    const w = await started();
    w.se.workspaces.spawn = () => {
      throw new Error('居場所を作れない');
    };
    await expect(askReview(w.se, { url: w.plan, wait: 0 })).rejects.toThrow('居場所を作れない');
    expect(record(w, 'brief-1')?.asked_at).toBeUndefined();
  });

  test('Staff Engineer メンバーが名乗らなかった回は、頼みが残るので依頼書をレビュー待ちにする', async () => {
    const w = await started();
    await expect(askReview(w.se, { url: w.plan, wait: 4 })).rejects.toThrow(/名乗りません/);
    expect(record(w, 'brief-1')).toMatchObject({ waits_on: 'review' });
  });

  test('送った後に置き場が誤りを返しても、命令は止めずに 1 行で知らせる（状態も書く）', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    w.store.markError = 500;
    const out = await reportReview(w.staff, { url: page, verdict: 'reject', summary: '依頼と違う' });
    expect(out[0]).toMatch(/^送った: 【review】/);
    expect(out).toContainEqual(expect.stringMatching(/^置き場の印: 判定と見た物を書いていない（置き場が断った: 500 置き場の中の誤り）$/));
    expect(out.at(-1)).toBe('状態: 回答待ち(レビュー): 次の頼み');
    expect(w.wire.status('file:2')?.wait).toBe('回答待ち(レビュー): 次の頼み');
    const escalated = await askTpm(w.se, { text: '受けない', waitingFor: 'レビューの食い違い', review: 1 });
    expect(escalated).toContainEqual(expect.stringMatching(/^置き場の印: 付けていない（置き場が誤りを返した: .+。メッセージは送った）$/));
    expect(escalated.at(-1)).toBe('状態: 回答待ち(TPM): レビューの食い違い');
  });

  test('置き場が応えない時、判定を返すと、外せなかった依頼書ごとに直す手を出す（判定と見た物は手で書けないと別に書く）', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    const brief = requireRole(w.tpm, 'AI-8.staff').brief ?? '';
    w.store.down = true;
    const out = await reportReview(w.staff, { url: page, verdict: 'approve', summary: 'よい' });
    expect(out).toContain('置き場の印: 付けていない（置き場が応えない。メッセージは送った。判定と見た物は手では書けない。roster review list と、レビューのページ・依頼書で見る）');
    expect(out).toContain(`  後で TPM メンバーが直せる: roster page reply ${brief} --answered --on review`);
  });

  test('置き場が応えない時、依頼書の印は書かずに、直す手を（置き換えた前の依頼書の分も）みな並べる', async () => {
    const w = await asked();
    const brief = requireRole(w.tpm, 'AI-8.staff').brief ?? '';
    const old = brief.replace('/brief-1.html', '/brief-9.html');
    w.store.down = true;
    const before = w.store.requests.length;
    expect(await markBrief(w.se, brief, readReviews(w.tpm), [old])).toEqual([
      '置き場の印: 付けていない（置き場が応えない。メッセージは送った。判定と見た物は手では書けない。roster review list と、レビューのページ・依頼書で見る）',
      `  後で TPM メンバーが直せる: roster page reply ${brief} --waiting --on review`,
      `  後で TPM メンバーが直せる: roster page reply ${old} --answered --on review`,
    ]);
    // 応えないとわかったら、ほかの印は送らない。
    expect(w.store.requests).toHaveLength(before + 1);
  });

  test('ほかの相手を待っているページを --waiting で移そうとすると、待ちを移さないと止まる', async () => {
    const w = await asked();
    const brief = requireRole(w.tpm, 'AI-8.staff').brief ?? '';
    await expect(pageReply(w.tpm, [brief], { waiting: true })).rejects.toThrow(/今ほかの相手の返事を待っています（置き場は待ちを移さない。何も替えていない）/);
    expect(record(w, 'brief-1')).toMatchObject({ waits_on: 'review' });
  });
});

describe('見た commit・まとめた頼み・軽い見方・review allow（t-pq5v の段 1）', () => {
  const H1 = '1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b';
  const H2 = '5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e';
  const PR2 = 'https://github.com/o/r/pull/8';
  const at = (ctx: Context, hhmm: string): void => {
    ctx.now = () => new Date(`2026-11-20T${hhmm}:00.000Z`);
  };

  /** asked の Staff Engineer メンバーが #1（計画）を返し、12:10 に PR #7（head は H1）のレビューを頼んだ世界（Staff Engineer メンバーは居るので checkout はしない）。 */
  async function prAsked(): Promise<Started & { staff: Context }> {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    w.prs.set(PR, 'OPEN');
    w.prFields.set(PR, { headRefOid: H1 });
    at(w.se, '12:10');
    await askReview(w.se, { url: PR });
    at(w.staff, '12:30');
    return w;
  }
  const verdictOf = async (w: Started & { staff: Context }, verdict = 'approve', review?: number): Promise<string[]> =>
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict, summary: '見た', ...(review === undefined ? {} : { review }) });

  test('PR の頼みの依頼書には、PR の repo の文書の食い違いの扱いを載せる。ページの頼みの依頼書には載せない（t-z82k）', async () => {
    const w = await prAsked();
    const [page, pr] = readReviews(w.tpm);
    const html = async (r: Review | undefined): Promise<string> => readFileSync((await pagePath(w.tpm, r?.brief ?? ''))[0] ?? '', 'utf8');
    expect(await html(pr)).toContain('<br>文書の食い違い: o/r は挙げるだけ（既定）</li>');
    expect(await html(page)).not.toContain('文書の食い違い');
  });

  test('ask review は、PR の頼みに頼んだ時の head を書く。gh で読めなくても頼む（askedHead を書かない）', async () => {
    const w = await prAsked();
    expect(readReviews(w.tpm)[1]).toMatchObject({ n: 2, url: PR, askedHead: H1 });
    w.prs.set(PR2, undefined);
    at(w.se, '12:11');
    expect((await askReview(w.se, { url: PR2 }))[0]).toMatch(/^送った: 【ask-review】/);
    expect(readReviews(w.tpm)[2]).toMatchObject({ n: 3, url: PR2 });
    expect(readReviews(w.tpm)[2]?.askedHead).toBeUndefined();
  });

  test('report review の見た commit: 頼みの後に checkout した head があれば、それ（checkout）', async () => {
    const w = await prAsked();
    at(w.staff, '12:15');
    recordHead(w.staff, 'AI-8', `${PR}/files`, H2, 'AI-8.staff');
    at(w.staff, '12:30');
    await verdictOf(w);
    expect(readReviews(w.tpm)[1]).toMatchObject({ verdict: 'approve', head: H2, headFrom: 'checkout' });
  });

  test('表に書くのは Staff Engineer メンバーの roster review checkout だけ。課題のメンバーが push の後に打った checkout は、見た commit にならない', async () => {
    const w = await prAsked();
    w.prFields.set(PR, { headRefOid: H2 });
    at(w.se, '12:20');
    expect(reviewCheckout(w.se, PR)[0]).toMatch(/^PR の head を出した: /);
    expect(readHead(w.tpm, 'AI-8', PR)).toBeUndefined();
    await verdictOf(w);
    expect(readReviews(w.tpm)[1]?.head).toBeUndefined();
    expect(texts(w, 'file:1').at(-1)).toMatch(/見た commit を記録できなかった（頼んだ後に push があった）。merge の前に見直しが要る$/);
    // Staff Engineer メンバーの checkout は、書いたメンバーの Key と一緒に書く（偽の git の head は '{}'）
    at(w.staff, '12:40');
    reviewCheckout(w.staff, PR);
    expect(readHead(w.tpm, 'AI-8', PR)).toEqual({ head: '{}', at: '2026-11-20T12:40:00.000Z', by: 'AI-8.staff' });
  });

  test('頼んだ時の head を読めない時も、判定の時の head を読めない時も、head を書かず、【review】と出す行に訳を書く', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    at(w.se, '12:10');
    await askReview(w.se, { url: PR });
    at(w.staff, '12:20');
    expect(await verdictOf(w)).toContain('見た commit を記録できなかった（頼んだ時の head を読めず、頼みの後の checkout も無い）。merge の前に見直しが要る');
    w.prs.set(PR2, 'OPEN');
    w.prFields.set(PR2, { headRefOid: H1 });
    at(w.se, '12:30');
    await askReview(w.se, { url: PR2 });
    w.prs.set(PR2, undefined);
    at(w.staff, '12:40');
    await verdictOf(w);
    expect(texts(w, 'file:1').at(-1)).toMatch(/見た commit を記録できなかった（判定の時の PR の head を読めなかった）。merge の前に見直しが要る$/);
    expect(readReviews(w.tpm).slice(1).map(r => r.head)).toEqual([undefined, undefined]);
  });

  test('checkout が無く、判定の時の head が頼んだ時と同じなら、それ（asked）', async () => {
    const w = await prAsked();
    await verdictOf(w);
    expect(readReviews(w.tpm)[1]).toMatchObject({ verdict: 'approve', head: H1, headFrom: 'asked' });
    expect(texts(w, 'file:1').at(-1)).toMatch(/／頼み: #2$/);
  });

  test('頼んだ後・判定の前に push されたら、head を書かず、【review】に見直しが要ると書く', async () => {
    const w = await prAsked();
    w.prFields.set(PR, { headRefOid: H2 });
    const out = await verdictOf(w);
    expect(out).toContain('見た commit を記録できなかった（頼んだ後に push があった）。merge の前に見直しが要る');
    expect(texts(w, 'file:1').at(-1)).toMatch(/／頼み: #2／見た commit を記録できなかった（頼んだ後に push があった）。merge の前に見直しが要る$/);
    expect(readReviews(w.tpm)[1]?.head).toBeUndefined();
  });

  test('頼みより前に出した古い head は写らない。それが頼んだ時の head と違えば（レビューのメンバーの作業の木が古い）、asked の道も使わない', async () => {
    const stale = async (old: string): Promise<Started & { staff: Context }> => {
      const w = await asked();
      await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
      at(w.staff, '12:05');
      recordHead(w.staff, 'AI-8', PR, old, 'AI-8.staff');
      w.prs.set(PR, 'OPEN');
      w.prFields.set(PR, { headRefOid: H1 });
      at(w.se, '12:10');
      await askReview(w.se, { url: PR });
      at(w.staff, '12:30');
      return w;
    };
    const w = await stale('f'.repeat(40));
    expect(await verdictOf(w)).toContain('見た commit を記録できなかった（レビューのメンバーの作業の木が前の head のまま。roster review checkout で出し直してから見直す）。merge の前に見直しが要る');
    expect(readReviews(w.tpm)[1]?.head).toBeUndefined();
    // 前に出した head が、頼んだ時の head と同じなら、作業の木は今の head なので asked の道で書く
    const same = await stale(H1);
    await verdictOf(same);
    expect(readReviews(same.tpm)[1]).toMatchObject({ head: H1, headFrom: 'asked' });
  });

  test('Staff の --review は、いちばん古い依頼書の頼みだけを名指せる。後ろの依頼書の頼みは断り、状態も判定も替えない', async () => {
    const w = await asked();
    at(w.se, '12:10');
    await askReview(w.se, { url: PR });
    const wait = w.wire.status('file:2')?.wait;
    await expect(verdictOf(w, 'approve', 2)).rejects.toThrow(/^--review の #2 は、いちばん古い依頼書の頼みではありません。依頼書は積まれた順に返します。送っていません。今の依頼書の頼み:\n#1 /);
    expect(readReviews(w.tpm).map(r => r.verdict)).toEqual([undefined, undefined]);
    expect(w.wire.status('file:2')?.wait).toBe(wait);
    expect((await verdictOf(w, 'approve', 1)).at(-1)).toBe('状態: 回答待ち(レビュー): 次の頼み');
  });

  test('github.com でない PR の URL は、見る物にしない（名を揃えると取り違える）', async () => {
    const w = await asked();
    await expect(askReview(w.se, { url: 'https://ghe.example.com/o/r/pull/7' })).rejects.toThrow(/--url は、置き場のページか github\.com の PR の URL にしてください/);
    await expect(askReview(w.se, { url: 'o/r#7' })).rejects.toThrow(/--url は、置き場のページか github\.com の PR の URL にしてください/);
  });

  test('--url をいくつも: PR ごとに頼み 1 件、依頼書と【ask-review】は 1 つ。--light は依頼書と本文に載る。ページとは混ぜない', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    await expect(askReview(w.se, { url: [PR, w.plan] })).rejects.toThrow(/--url をいくつも書けるのは PR だけです/);
    await expect(askReview(w.se, { url: [PR, `${PR}/files`] })).rejects.toThrow(/--url に同じ PR を 2 度書いています/);
    const before = w.posted('file:2').length;
    at(w.se, '12:10');
    await askReview(w.se, { url: [PR, PR2], light: true });
    expect(w.posted('file:2').length).toBe(before + 1);
    expect(texts(w, 'file:2').at(-1)).toMatch(new RegExp(`brief-2\\.html 頼み: #2 #3 ${PR} ${PR2} 軽い見方でよい$`));
    const [, two, three] = readReviews(w.tpm);
    expect(two).toMatchObject({ n: 2, url: PR, light: true });
    expect(three).toMatchObject({ n: 3, url: PR2, light: true, brief: two?.brief, ask: two?.ask });
    const html = readFileSync((await pagePath(w.tpm, two?.brief ?? ''))[0] ?? '', 'utf8');
    expect(html).toContain('頼み #2・頼み #3は、軽い見方でよい（版上げ・CHANGELOG・文書・lock だけの差分。超えていれば普段の見方）。');
  });

  test('Staff は --review で PR ごとに返せる。名指さずに返すと、まだ返していない頼みにだけ書く', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    for (const pr of [PR, PR2]) {
      w.prs.set(pr, 'OPEN');
      w.prFields.set(pr, { headRefOid: H1 });
    }
    at(w.se, '12:10');
    await askReview(w.se, { url: [PR, PR2] });
    at(w.staff, '12:20');
    const first = await verdictOf(w, 'reject', 3);
    expect(first.at(-1)).toBe('同じ依頼書の頼みが、あと 1 件返っていません（#2。roster report review --review <番号>）');
    expect(texts(w, 'file:1').at(-1)).toMatch(/判定: 直すべき（reject）／一言: 見た／頼み: #3$/);
    // 依頼書のレビュー待ちは、残りを返すまで外さない
    expect(first.some(l => l.startsWith('置き場の印: レビュー済みにした'))).toBe(false);
    at(w.staff, '12:30');
    const second = await verdictOf(w, 'approve');
    expect(second.at(-1)).toBe('状態: 回答待ち(レビュー): 次の頼み');
    expect(second.some(l => l.startsWith('置き場の印: レビュー済みにした'))).toBe(true);
    expect(readReviews(w.tpm).map(r => [r.n, r.verdict])).toEqual([[1, 'approve'], [2, 'approve'], [3, 'reject']]);
  });

  test('同じ PR は、判定待ちの間だけ断る（書き方が違っても）。判定の後の見直しは通り、依頼書に前の頼みと差分の 1 行が載る', async () => {
    const w = await prAsked();
    await expect(askReview(w.se, { url: 'https://github.com/O/R/pull/7/files' })).rejects.toThrow(/同じ物のレビューを、もう頼んであります（#2。/);
    await verdictOf(w, 'concerns');
    w.prFields.set(PR, { headRefOid: H2 });
    at(w.se, '12:40');
    await askReview(w.se, { url: `${PR}/files`, light: true });
    const again = readReviews(w.tpm)[2];
    expect(again).toMatchObject({ n: 3, askedHead: H2, light: true });
    const html = readFileSync((await pagePath(w.tpm, again?.brief ?? ''))[0] ?? '', 'utf8');
    expect(html).toContain(`見直し: 前の頼み #2（気になる所あり・見た 1a2b3c4。前の判定からの差分を見る（roster review checkout で出してから）: <code>roster review git --repo r -- diff ${H1}..refs/remotes/pull/7</code>）`);
    // compare が読めない（偽の gh の既定は {}）時は、差の数を載せない
    expect(html).not.toContain('GitHub の compare');
  });

  /** CI の見張りを起こさない 1 行（t-rx6q）。 */
  const hintOf = (out: string[]): string[] => out.filter(l => l.startsWith('CI の見張り: '));

  test('判定の後の、同じ PR の見直しの頼みには、CI の見張りを起こさない 1 行を状態の行の前に出す（書き方が違っても同じ PR。t-rx6q）', async () => {
    const w = await prAsked();
    await verdictOf(w, 'concerns');
    w.prFields.set(PR, { headRefOid: H2 });
    const out = await askReview(w.se, { url: `${PR}/files`, light: true });
    expect(out.at(-2)).toBe(`CI の見張り: 見直しの頼み（PR r#7）なので、roster watch pr は起こさない（判定の後の roster ship が同じ CI を待ち、落ちも知らせる）。判定を受けて直す時は、直しを push する前に roster watch pr ${PR} --timeout 0 で 1 度見る（結果ごとの手は skill の 2）`);
    expect(out.at(-1)).toBe('状態: 回答待ち(レビュー): PR #7');
  });

  test('初めての PR の頼みには出さない。同じ課題の別の PR に判定があっても、置き場のページの頼み直しにも出さない（t-rx6q）', async () => {
    const w = await prAsked();
    await verdictOf(w);
    w.prs.set(PR2, 'OPEN');
    expect(hintOf(await askReview(w.se, { url: PR2 }))).toEqual([]);
    await verdictOf(w);
    // 計画（#1）にも判定が返っている。その頼み直しは CI が無いので出さない
    expect(hintOf(await askReview(w.se, { url: w.plan }))).toEqual([]);
  });

  test('まとめて頼んだ PR のうち、見直しの PR だけを並べる。見直しの PR が 1 つならその URL、いくつもなら URL は名指さない（t-rx6q）', async () => {
    const w = await prAsked();
    await verdictOf(w);
    w.prs.set(PR2, 'OPEN');
    const [mixed] = hintOf(await askReview(w.se, { url: [PR, PR2] }));
    expect(mixed).toContain('見直しの頼み（PR r#7）なので');
    expect(mixed).toContain(`roster watch pr ${PR} --timeout 0`);
    await verdictOf(w, 'reject', 3);
    await verdictOf(w, 'reject', 4);
    const [both] = hintOf(await askReview(w.se, { url: [PR, PR2] }));
    expect(both).toContain('見直しの頼み（PR r#7・r#8）なので');
    expect(both).toContain('roster watch pr <PR の URL> --timeout 0');
  });

  test('前の頼みが別の課題の Key でも、前の判定が「見られなかった」でも、見直しとみなす（t-rx6q）', async () => {
    const w = await prAsked();
    await verdictOf(w, 'not-assessed');
    patchReview(w.tpm, 2, { key: 'AI-9' });
    expect(hintOf(await askReview(w.se, { url: PR }))).toHaveLength(1);
  });

  test('Staff Engineer メンバーが落ちていて起こし直す道でも、見直しの頼みには出す（t-rx6q）', async () => {
    const w = await prAsked();
    await verdictOf(w, 'reject');
    w.tpm.workspaces.close('file:2');
    const out = await askReview(w.se, { url: PR, wait: 0 });
    expect(out[0]).toMatch(/^起こし直した: /);
    expect(out.at(-2)).toMatch(/^CI の見張り: 見直しの頼み（PR r#7）/);
  });

  /** 見直しの頼みを、compare の答え（無ければ gh が落ちる）で置き、依頼書の字を返す。 */
  async function againBrief(answer: Record<string, unknown> | undefined): Promise<{ html: string, w: Started & { staff: Context } }> {
    const w = await prAsked();
    await verdictOf(w, 'concerns');
    w.prFields.set(PR, { headRefOid: H2 });
    w.answers.set(`gh api repos/o/r/compare/${H1}...${H2} --jq ${COMPARE_JQ}`, answer === undefined ? { status: 1, stdout: '', stderr: 'HTTP 404' } : { status: 0, stdout: JSON.stringify(answer), stderr: '' });
    at(w.se, '12:40');
    await askReview(w.se, { url: PR, light: true });
    const html = readFileSync((await pagePath(w.tpm, readReviews(w.tpm)[2]?.brief ?? ''))[0] ?? '', 'utf8');
    return { html, w };
  }

  test('見直しの依頼書に、前に見た commit から頼んだ時の head までの commit と file の数を載せる（t-vqhy）', async () => {
    const { html } = await againBrief({ status: 'ahead', commits: ['5d6e7f8 review-1 の指摘を直す', '6e7f8a9 <b>試験</b>'], files: [{ filename: 'cli/src/a.ts', additions: 10, deletions: 2 }, { filename: 'cli/test/a.test.ts', additions: 5, deletions: 0 }] });
    expect(html).toContain('<li>前に見た 1a2b3c4 から頼んだ時の head 5d6e7f8 まで: 2 commit・2 file（+15 −2。GitHub の compare・ahead）</li><li>commit:');
    expect(html).toContain('<li>commit: 5d6e7f8 review-1 の指摘を直す</li><li>commit: 6e7f8a9 &lt;b&gt;試験&lt;/b&gt;</li>');
    expect(html).toContain('<li>file: cli/src/a.ts（+10 −2）</li><li>file: cli/test/a.test.ts（+5 −0）</li>');
    expect(html).not.toContain('range-diff');
  });

  test('前に見た commit が head の祖先でない（rebase）なら、range-diff の 1 行を足す。並べる数を超えた分は「ほか N」（t-vqhy）', async () => {
    const commits = Array.from({ length: 32 }, (_, i) => `${String(i).padStart(7, '0')} c${i}`);
    const { html } = await againBrief({ status: 'diverged', total_commits: 32, commits, files: [{ filename: 'a.ts', additions: 1, deletions: 1 }] });
    expect(html).toContain('32 commit・1 file（+1 −1。GitHub の compare・diverged）');
    expect(html).toContain(`<code>roster review git --repo r -- range-diff refs/remotes/origin/main ${H1} refs/remotes/pull/7</code>`);
    expect(html).toContain('<li>commit: 0000029 c29</li><li>ほか 2</li><li>file: a.ts');
    expect(html).not.toContain('c30');
  });

  test('compare の上限に当たった時と、behind・identical の時は、そう書く（review-1 の指摘 8・9）', async () => {
    const files = Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}.ts`, additions: 1, deletions: 0 }));
    const big = (await againBrief({ status: 'ahead', total_commits: 260, commits: Array.from({ length: 250 }, (_, i) => `c${i}`), files })).html;
    expect(big).toContain('260 commit（並ぶのは 250 まで）・300 file 以上（数は返った分だけ）');
    expect((await againBrief({ status: 'behind', total_commits: 0, commits: [], files: [] })).html).toContain('<li>頼んだ時の head は、前に見た commit より前（commit を消したか戻した）。');
    expect((await againBrief({ status: 'identical', total_commits: 0, commits: [], files: [] })).html).toContain('<li>頼んだ時の head は、前に見た commit と同じ（変わっていない）</li>');
  });

  test('compare が落ちた・形の違う答えなら、差の数を載せずに頼む（t-vqhy）', async () => {
    for (const answer of [undefined, { message: 'Not Found' }]) {
      const { html, w } = await againBrief(answer);
      expect(html).toContain(`diff ${H1}..refs/remotes/pull/7`);
      expect(html).not.toContain('GitHub の compare');
      expect(readReviews(w.tpm)[2]).toMatchObject({ n: 3, askedHead: H2 });
    }
  });

  test('review allow: 役割の無い session から、上げた「直すべき」だけを受け、allowed を書いてページを「決まった」にする', async () => {
    const w = await asked();
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'approve', summary: 'よい' });
    w.prs.set(PR, 'OPEN');
    w.prFields.set(PR, { headRefOid: H1 });
    at(w.se, '12:10');
    await askReview(w.se, { url: PR });
    at(w.staff, '12:20');
    const rejected = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: rejected, verdict: 'reject', summary: '依頼と違う' });
    // 役割の有るメンバーからは打てない
    await expect(reviewAllow(w.se, 2, { note: '進める' })).rejects.toThrow(/役割の無い session（TPM メンバー・Product Manager の terminal）だけが打ちます/);
    // 「直すべき」でない頼み・上げていない頼みは受けない
    await expect(reviewAllow(w.tpm, 1, { note: '進める' })).rejects.toThrow('レビュー #1 の判定は「よい」です。roster review allow が受けるのは「直すべき」だけです');
    await expect(reviewAllow(w.tpm, 2, { note: '進める' })).rejects.toThrow(/レビュー #2 は、TPM メンバーに上げられていません/);
    at(w.se, '12:25');
    await askTpm(w.se, { text: '範囲の外', waitingFor: 'レビューの食い違い', review: 2 });
    at(w.tpm, '12:30');
    expect(await reviewAllow(w.tpm, 2, { note: '指摘は範囲の外。次の課題で直す', url: w.plan })).toEqual([
      `レビュー #2 の「直すべき」を受けずに進めると書いた（${PR}）。merge は roster pr merge で打つ（見た commit の後に commit が入れば止まる）`,
      `置き場の印: 決まったにした ${rejected}`,
    ]);
    expect(readReviews(w.tpm)[1]?.allowed).toEqual({ by: 'tpm', at: '2026-11-20T12:30:00.000Z', note: '指摘は範囲の外。次の課題で直す', page: w.plan });
    expect((await pageList(w.tpm, { key: 'AI-8', reply: 'waiting', on: 'tpm' }))).toEqual(['合うページは無い']);
    // 2 度目は、前に決めた事を消さずに断る
    await expect(reviewAllow(w.tpm, 2, { note: '書き替える' })).rejects.toThrow(/^レビュー #2 は、もう進めると決めてあります（\S+・2026-11-20T12:30:00\.000Z: 指摘は範囲の外。次の課題で直す）。書き替えていません$/);
    expect(readReviews(w.tpm)[1]?.allowed?.note).toBe('指摘は範囲の外。次の課題で直す');
  });

  test('review allow: その PR のいちばん新しい頼みでなければ断る（roster pr merge は、いちばん新しい頼みで判じる）', async () => {
    const w = await asked();
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    at(w.se, '12:10');
    await askReview(w.se, { url: PR });
    at(w.staff, '12:20');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'reject', summary: '依頼と違う' });
    at(w.se, '12:25');
    await askTpm(w.se, { text: '範囲の外', waitingFor: 'レビューの食い違い', review: 2 });
    at(w.se, '12:30');
    await askReview(w.se, { url: `${PR}/files` });
    await expect(reviewAllow(w.tpm, 2, { note: '進める' })).rejects.toThrow('レビュー #2 は、その見る物のいちばん新しい頼みではありません（いちばん新しいのは #3）。roster pr merge は、いちばん新しい頼みで判じます');
    expect(readReviews(w.tpm)[1]?.allowed).toBeUndefined();
  });
});
