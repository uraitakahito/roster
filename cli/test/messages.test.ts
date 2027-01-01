import { describe, expect, test } from 'vitest';
import { answer, askDevops, askHuman, askTpm, dismiss, DOC_FIX_REFUSED_TAG, doneKind, notify, reportDependabot, reportDocFix, reportDone, reportEnd, reportMerged, show, wait, waitHeavy } from '../src/commands/messages.ts';
import { waitKindOf } from '../src/wait-send.ts';
import { permitsDir } from '../src/heavy.ts';
import { readAsks } from '../src/heavy-asks.ts';
import { WAIT } from '../src/protocol.ts';
import { hello, inboxNow } from '../src/commands/role-side.ts';
import { deliveredLines } from '../src/mail.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import { requireRole, writeRole } from '../src/roster.ts';
import { readIncidents } from '../src/incidents.ts';
import { cancelledApi, jobUrl, runId, runUrl, type RunName } from './cancelled-runs.ts';
import { BRIEF, finish, MAIN_PASSED, mainRun, REVIEW_NONE, world, type World } from './helpers.ts';

const OUT = 'https://claude.ai/artifact/o1';
const PR = 'https://github.com/o/r/pull/7';
const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** 文書の食い違いを直す project（【doc-fix】を送る試験。既定は挙げるだけで、doc-fix を断る。t-z82k）。 */
const DOC_FIX = { 'on-doc-mismatch': 'fix' } as const;
/** TPM メンバーが名乗り、t-x7k2 の Software Engineer メンバーを起こして名乗らせた世界。 */
async function started(config: Record<string, unknown> = {}, issue?: string, folders: Record<string, Record<string, unknown>> = {}): Promise<World & { se: ReturnType<World['role']> }> {
  const w = world(config, {}, folders);
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, ...(issue === undefined ? {} : { issue }) });
  const se = w.role('t-x7k2', 'file:1');
  await hello(se);
  return { ...w, se };
}
const texts = (w: World, address: string): string[] => w.posted(address).map(m => m.text);
/** t-x7k2 のメンバー宛て（TPM メンバー宛て）に置かれた n 番目の物の id。 */
const idTo = (w: World, n = 0): string => w.posted('t-x7k2')[n]?.id ?? '';
const idToTpm = (w: World, n = 0): string => w.posted('tpm')[n]?.id ?? '';
const waitOf = (w: World, address: string): string | undefined => w.wire.status(address)?.wait;

describe('1 つの課題の 1 周（課題管理なし）', () => {
  test('依頼 → 相談 → 完成 → 次の依頼 → 完成 → 片付け → 終わり → 閉じる', async () => {
    const w = await started();
    const FROM = 'SWE t-x7k2: 計画と実装';

    expect(await askTpm(w.se, { text: '案 A と B で迷う。お勧めは A', waitingFor: '案の選択' })).toEqual(['送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）', '状態: 回答待ち(TPM): 案の選択']);
    const asked = w.posted('tpm')[0];
    expect(asked).toMatchObject({ from: FROM, text: '【ask-tpm】案 A と B で迷う。お勧めは A' });
    await notify(w.tpm, 't-x7k2', { text: 'A で進める', ...(asked ? { replyTo: asked.id } : {}) });
    expect(w.posted('file:1')[0]).toMatchObject({ from: 'Technical Program Manager', text: '【notify】A で進める', replyTo: asked?.id });

    expect(wait(w.se, 'work', '実装')).toEqual(['状態: 作業中: 実装']);
    await reportMerged(w.se, { pr: PR, note: '段 1 を入れた' });
    expect(await reportDone(w.se, { url: OUT, kind: 'plan', summary: 'PR 2 本の計画', remaining: 'なし', decisions: 'なし', points: [] })).toEqual([
      '送った: 【done】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      '状態: 回答待ち(TPM): 次の依頼（次の【brief】か【dismiss】を待つ。自分から【end】を送らない）',
    ]);
    expect(waitOf(w, 'file:1')).toBe('回答待ち(TPM): 次の依頼');

    // 同じ Key に振ると、起こさずに同じメンバーへ【brief】が行く
    expect(await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: 'https://claude.ai/artifact/b2', note: '計画の実装', wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(requireRole(w.tpm, 't-x7k2').brief).toBe('https://claude.ai/artifact/b2');
    expect(w.wire.list()).toHaveLength(1);
    await reportDone(w.se, { url: OUT, kind: 'result', summary: '実装した', remaining: 'なし', decisions: 'なし', points: [] });

    await expect(reportEnd(w.se, { prs: [PR], removed: [], left: 'なし' })).rejects.toThrow(/【dismiss】がまだ来ていません/);
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    expect((await roles(w.tpm))[1]).toMatch(/dismiss 済み（終わり）/);
    expect(await reportEnd(w.se, { url: OUT, prs: [PR], removed: ['skills-worktrees/t-x-impl'], left: 'なし' })).toEqual([
      '送った: 【end】→ file:tpm（相手の手が空いた時に届く。送り直さない）',
      '状態: 回答待ち(TPM): workspace を閉じる（居場所は自分で閉じない）',
    ]);
    await close(w.tpm, 't-x7k2');

    expect(texts(w, 'file:tpm')).toEqual([
      '【ask-tpm】案 A と B で迷う。お勧めは A',
      `【merged】${PR} 段 1 を入れた${MAIN_PASSED}${REVIEW_NONE}`,
      `【done】${OUT} 要点: PR 2 本の計画／残り: なし／決めてほしいこと: なし`,
      `【done】${OUT} 要点: 実装した／残り: なし／決めてほしいこと: なし`,
      `【end】成果: ${OUT}／merge した PR: ${PR}／消した worktree: skills-worktrees/t-x-impl／残っている物: なし`,
    ]);
    // 閉じたメンバーの宛先は名簿から引けないので、受け手の名で読む。
    expect(texts(w, 't-x7k2')).toEqual([
      '【notify】A で進める',
      '【brief】https://claude.ai/artifact/b2 計画の実装',
      '【dismiss】この課題に続きは無い。worktree と課題を片付けて【end】を返す。',
    ]);
    expect(await roles(w.tpm)).toEqual(['名簿: メンバーはいない']);
    // 外へ打つ命令は無く（課題管理には何も書かない）、置き場に頼むのは【dismiss】の時に返事待ちのページを、待ちの相手ごとに聞く物だけ。
    // HUMAN の分・レビュー待ち・上げた件の順。
    expect(w.calls).toEqual([]);
    expect(w.store.requests.map(r => [r.method, r.path, r.query.reply, r.query.on])).toEqual([['GET', '/api/pages', 'waiting', undefined], ['GET', '/api/pages', 'waiting', 'review'], ['GET', '/api/pages', 'waiting', 'tpm']]);
    // 送ったメッセージは log.jsonl に残る（頭の【brief】は、メンバーを起こす時に渡した依頼書の行。メッセージとしては送っていない）
    expect(w.tpm.state.lines<{ heading: string, launch?: true }>('log.jsonl').map(l => [l.heading, l.launch])).toEqual([['brief', true], ...['ask-tpm', 'notify', 'merged', 'done', 'brief', 'done', 'dismiss', 'end'].map(h => [h, undefined])]);
  });
});

describe('課題への記録（GitHub の Issue）', () => {
  const bodies = (w: World): string[] => w.calls.filter(c => c.args[1] === 'comment').map(c => c.options?.input ?? '');

  test('--kind plan でも、記録は日本語の種類（【計画】）で書く', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await reportDone(w.se, { url: OUT, kind: 'plan', summary: 'PR 2 本の計画', remaining: 'なし', decisions: 'なし', points: [] });
    expect(bodies(w)).toEqual([`【計画】Software Engineer: PR 2 本の計画\n\n計画: ${OUT}`]);
  });

  test('--kind audit は、監査のページの URL を【監査】で書く', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await reportDone(w.se, { url: OUT, kind: 'audit', summary: '原因 2 つと改善案 3 つ', remaining: 'なし', decisions: 'どの改善をするか', points: [] });
    expect(bodies(w)).toEqual([`【監査】Software Engineer: 原因 2 つと改善案 3 つ\n\n監査: ${OUT}`]);
    expect(() => doneKind('監査')).toThrow('--kind 監査 は audit に替わりました（--kind audit）');
  });

  test('決まりの時に 1 件ずつ書き、【end】で課題を閉じる', async () => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    await askHuman(w.se, { url: 'https://claude.ai/artifact/c1', items: ['案の選択', '切り替えの単位'], waitingFor: '案と単位' });
    await answer(w.tpm, 't-x7k2', { text: '(1) 案 A (2) project ごと\n細かい事は依頼書に' });
    await reportDocFix(w.se, { pr: PR, note: 'ひな形の surface を workspace に直した' });
    await reportDone(w.se, { url: OUT, kind: 'proposal', summary: '3 案を比べた', remaining: 'なし', decisions: '案の選択', points: ['お勧めは案 A'] });
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    const out = await reportEnd(w.se, { url: OUT, prs: [PR], removed: [], left: 'なし' });

    expect(bodies(w)).toEqual([
      '【確認】Software Engineer: HUMAN に確かめる（2 項）\n\n確認: https://claude.ai/artifact/c1\n\n案の選択\n\n切り替えの単位',
      '【決定】TPM: (1) 案 A (2) project ごと',
      `【文書の修正】Software Engineer: ひな形の surface を workspace に直した\n\nPR（merge 済み）: ${PR}`,
      `【提案】Software Engineer: 3 案を比べた\n\n提案: ${OUT}\n\nお勧めは案 A`,
      `【結果】Software Engineer: 片付けた（残っている物: なし）\n\n成果: ${OUT}\n\nPR（merge 済み）: ${PR}`,
    ]);
    expect(w.calls.at(-1)?.args).toEqual(['issue', 'close', '12', '--reason', 'completed', '-R', 'example-user/project']);
    // assign が課題の写しを作るとき、gh で読み（view）、curl で置き場を確かめる。ほかは記録の gh。
    const tools = w.calls.filter(c => c.cmd !== 'curl');
    expect(tools[0]?.args.slice(0, 2)).toEqual(['issue', 'view']);
    expect(tools.every(c => c.cmd === 'gh' && c.options?.cwd === w.project)).toBe(true);
    expect(out).toContain('課題を閉じた: gh-12');
    expect(texts(w, 'file:tpm')[0]).toBe('【ask-human】https://claude.ai/artifact/c1 項目: (1) 案の選択 (2) 切り替えの単位');
    expect(texts(w, 'file:1')[0]).toBe('【answer】(1) 案 A (2) project ごと\n細かい事は依頼書に');
  });

  test('【ask-human】は状態を回答待ち(HUMAN) にする。確認のページは開かない（HUMAN は画面のサーバーのページの一覧で見る）', async () => {
    const w = await started();
    await askHuman(w.se, { url: 'https://claude.ai/artifact/c1', items: ['案の選択'], waitingFor: '案の選択' });
    expect(w.tpm.state.lines('file-transport/shown.jsonl')).toEqual([]);
    expect(waitOf(w, 'file:1')).toBe('回答待ち(HUMAN): 案の選択');
    await expect(askHuman(w.se, { url: 'u', items: [], waitingFor: 'x' })).rejects.toThrow(/--item/);
  });

  test('メンバーの交代の【dismiss】では、課題を閉じない', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover: true });
    expect(texts(w, 'file:1')[0]).toMatch(/^【dismiss】メンバーの交代のため/);
    expect(await reportEnd(w.se, { prs: [], removed: [], left: 'なし' })).toContain('課題は閉じない: gh-12（メンバーの交代。次のメンバーが引き継ぐ）');
    expect(w.calls.some(c => c.args[1] === 'close')).toBe(false);
  });

  test('新しい【brief】を受けたメンバーは、dismiss 済みでなくなる', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: 'https://claude.ai/artifact/b2', wait: 0 });
    expect(requireRole(w.tpm, 't-x7k2').dismissed).toBeUndefined();
  });
});

describe('roster report done --kind', () => {
  test('page put と同じ語（proposal・plan・result・audit）を受ける', () => {
    expect(['proposal', 'plan', 'result', 'audit'].map(doneKind)).toEqual(['proposal', 'plan', 'result', 'audit']);
  });

  test('前の値（提案・計画・結果）は誤りにして、替わりの値を案内する', () => {
    expect(() => doneKind('提案')).toThrow('--kind 提案 は proposal に替わりました（--kind proposal）');
    expect(() => doneKind('計画')).toThrow('--kind 計画 は plan に替わりました（--kind plan）');
    expect(() => doneKind('結果')).toThrow('--kind 結果 は result に替わりました（--kind result）');
  });

  test('ほかの値は誤りにする', () => {
    for (const value of ['brief', 'confirm', '確認', 'toString', '']) expect(() => doneKind(value)).toThrow('--kind は proposal・plan・result・audit のどれかにしてください');
  });
});

describe('【done】と【end】に要る欄', () => {
  test.each([
    ['残り', { decisions: 'なし' }, /--remaining（残り） を書いてください/],
    ['決めてほしいこと', { remaining: 'なし' }, /--decisions（決めてほしいこと） を書いてください/],
    ['空白だけの残り', { remaining: ' ', decisions: 'なし' }, /--remaining/],
  ])('%sが無ければ送らない', async (_, fields, message) => {
    const w = await started();
    await expect(reportDone(w.se, { kind: 'result', summary: 's', points: [], ...fields })).rejects.toThrow(message);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });

  test('成果の URL が無い【done】（DevOps Engineer メンバー）は、要点から書く', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: 'container を作り直した', remaining: 'なし', decisions: 'なし', points: [] });
    expect(texts(w, 'file:tpm')).toEqual(['【done】要点: container を作り直した／残り: なし／決めてほしいこと: なし']);
  });

  test('記録の要点は 3 つまで', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await expect(reportDone(w.se, { kind: 'result', summary: 's', remaining: 'なし', decisions: 'なし', points: ['1', '2', '3', '4'] })).rejects.toThrow(/3 つまで/);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });

  test('残っている物が無ければ【end】を送らない', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    await expect(reportEnd(w.se, { prs: [], removed: [] })).rejects.toThrow(/--left/);
  });
});

describe('ほかのメッセージ', () => {
  test('【ask-devops】は何を・なぜ・急ぎかを並べる', async () => {
    const w = await started();
    await askDevops(w.se, { what: 'windmill の worker を作り直す', why: '設定を変えた', urgent: false });
    expect(texts(w, 'file:tpm')).toEqual(['【ask-devops】何を: windmill の worker を作り直す／なぜ: 設定を変えた／急ぎ: いいえ']);
  });

  test('【ask-devops】--heavy は、CPU負荷が高い試しの頼みの本文を決まった形で作り、状態を割り当て待ち（返事待ち）にする（t-9eh8）', async () => {
    const w = await started();
    const lines = await askDevops(w.se, { heavy: 'wasm の release build を 1 回', minutes: 10, why: '画面の写しを撮る', urgent: false });
    expect(texts(w, 'file:tpm')).toEqual(['【ask-devops】何を: CPU負荷が高い試し: wasm の release build を 1 回／長さ: 10 分ほど／待つ間に止まる物: 無し／なぜ: 画面の写しを撮る／急ぎ: いいえ']);
    const text = '回答待ち(TPM): 割り当て待ち（返事待ち）: wasm の release build を 1 回。HUMAN の手: 要りません（判じるのは DevOps）';
    expect(waitOf(w, 'file:1')).toBe(text);
    expect(lines.at(-1)).toBe(`状態: ${text}`);
    // 返事待ちは TPM メンバーの答え待ちなので、待ちの種類は TPM の答え待ちのまま。
    expect(waitKindOf(text)).toBe('tpm');
    await askDevops(w.se, { heavy: 'e2e を 5 回', minutes: 30, stops: 'PR #3 の merge', why: '揺れを見る', urgent: true });
    expect(texts(w, 'file:tpm').at(-1)).toBe('【ask-devops】何を: CPU負荷が高い試し: e2e を 5 回／長さ: 30 分ほど／待つ間に止まる物: PR #3 の merge／なぜ: 揺れを見る／急ぎ: はい');
    // 送れた頼みは、頼みと答えの記録に残る（Key・何を・長さ・load。頼みの訳と、待つ間に止まる物は残さない。AI-130 の段 6）。
    const asks = readAsks(permitsDir(w.se)).asks;
    expect(asks).toEqual([
      { type: 'ask', id: expect.stringMatching(/^[0-9a-f-]{36}$/) as string, at: expect.any(String) as string, key: expect.any(String) as string, project: expect.any(String) as string, what: 'wasm の release build を 1 回', minutes: 10, load1: expect.any(Number) as number },
      expect.objectContaining({ what: 'e2e を 5 回', minutes: 30 }),
    ]);
    expect(JSON.stringify(asks)).not.toMatch(/画面の写しを撮る|PR #3 の merge|揺れを見る/);
    // ふつうの頼み（--what）は残さない。
    await askDevops(w.se, { what: '置き場を起こす', why: 'ページが置けない', urgent: false });
    expect(readAsks(permitsDir(w.se)).asks).toHaveLength(2);
  });

  test.each([
    [{ what: 'a', heavy: 'b', minutes: 10 }, /--what か --heavy のどちらか 1 つ/],
    [{}, /--what か --heavy のどちらか 1 つ/],
    [{ heavy: 'build' }, /--minutes（流す長さの見込み。1〜60/],
    [{ heavy: 'build', minutes: 61 }, /--minutes（流す長さの見込み。1〜60/],
    [{ heavy: 'build', minutes: 1.5 }, /--minutes（流す長さの見込み。1〜60/],
    [{ heavy: 'a\nb', minutes: 10 }, /--heavy に、何を流すかを 1 行で/],
    [{ what: 'worker を作り直す', minutes: 10 }, /--minutes・--stops は --heavy/],
  ])('【ask-devops】の旗の組が合わなければ（%o）送らない', async (options, message) => {
    const w = await started();
    await expect(askDevops(w.se, { why: 'x', urgent: false, ...options })).rejects.toThrow(message);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });

  test('roster wait heavy は、答えの後の待ちを、回答待ちの頭を付けずに決まった字で出す（種類は other。t-9eh8）', async () => {
    const w = await started();
    const queue = waitHeavy(w.se, 'wasm の release build', { reason: 'queue', until: '2026-11-20T12:30:37Z' });
    const text = '割り当て待ち（順番待ち）: wasm の release build。2026-11-20T12:30:37Z の後に頼み直す。HUMAN の手: 要りません（判じるのは DevOps）';
    expect(queue).toEqual([`状態: ${text}`]);
    expect(waitOf(w, 'file:1')).toBe(text);
    expect(waitKindOf(text)).toBe('other');
    waitHeavy(w.se, 'e2e', { reason: 'load', until: '2026-11-20T13:00:00.000Z' });
    expect(waitOf(w, 'file:1')).toBe('割り当て待ち（環境が混んでいる）: e2e。2026-11-20T13:00:00Z の後に頼み直す。HUMAN の手: 要りません（判じるのは DevOps）');
    // 待ちの種類（WAIT の鍵）は増やさない（castlist の種類の決まりは 7 つ）。
    expect(Object.keys(WAIT)).toEqual(['work', 'human', 'tpm', 'review', 'lead']);
    expect(() => waitHeavy(w.se, 'e2e', { reason: 'queue', until: '23:40' })).toThrow(/--until に、頼み直してよくなる時刻を/);
    expect(() => waitHeavy(w.se, ' ', { reason: 'queue', until: '2026-11-20T13:00:00Z' })).toThrow(/1 行で/);
    // 打ち違えた日付は断る（今は 2026-11-20T12:00Z。review-5 の提案 2）。
    expect(() => waitHeavy(w.se, 'e2e', { reason: 'queue', until: '2026-11-20T11:59:00Z' })).toThrow(/今（2026-11-20T12:00:00Z）より前です。もう頼み直してよい時刻なので/);
    expect(() => waitHeavy(w.se, 'e2e', { reason: 'queue', until: '2026-11-21T13:00:01Z' })).toThrow(/24 時間 60 分より先です/);
  });

  test('Dependabot の見出し。PR 1 本のメンバーは【dismiss】を待たずに終われる', async () => {
    const w = world({ 'skill-sets': ['dependabot'] });
    await hello(w.tpm, TPM);
    await assign(w.tpm, 'app#12', { role: 'sustaining-engineer', wait: 0 });
    const su = w.role('app#12', 'file:1');
    await hello(su);
    expect((await reportDependabot(su, 'recreated', { text: '旧 #12 → 新 #15', title: 'Sustaining app#15' }))[0]).toBe('題を替えた: Sustaining app#15');
    await reportDependabot(su, 'not-yet', { text: 'eligibleAt 2026-11-21T03:00:00Z' });
    await reportDependabot(su, 'merge-request', { text: `${PR}／CI: 緑` });
    expect(waitOf(w, 'file:1')).toBe('回答待ち(TPM): merge');
    await reportEnd(su, { prs: [PR], removed: [], left: 'なし' });
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'Sustaining app#15' }]);
    expect(texts(w, 'file:tpm')).toEqual([
      '【recreated】旧 #12 → 新 #15',
      '【not-yet】eligibleAt 2026-11-21T03:00:00Z',
      `【merge-request】${PR}／CI: 緑`,
      `【end】成果: なし／merge した PR: ${PR}／消した worktree: なし／残っている物: なし`,
    ]);
    expect(w.posted('tpm').at(-1)?.from).toBe('Sustaining app#15');
  });

  test('居場所が消えたメンバーには送らずに止まる', async () => {
    const w = await started();
    w.wire.stop('file:1');
    await expect(notify(w.tpm, 't-x7k2', { text: 'x' })).rejects.toThrow(/t-x7k2 のメンバーの居場所がありません/);
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(/居場所がありません/);
    expect(requireRole(w.tpm, 't-x7k2').dismissed).toBeUndefined();
  });

  test('TPM メンバーが名乗る前は、メンバーは送れない', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', wait: 0 });
    await expect(reportMerged(w.role('t-x7k2', 'file:1'), { pr: PR, note: 'n' })).rejects.toThrow(/TPM メンバーの宛先がありません/);
  });

  test('show は URL を自分の所で開く', async () => {
    const w = await started();
    expect(show(w.tpm, OUT)).toEqual([`開いた: ${OUT}`]);
    expect(w.tpm.state.lines('file-transport/shown.jsonl')).toEqual([{ at: 'file:tpm', url: OUT }]);
  });
});

describe('課題への記録（設定は直下の folder。上の folder から、下の repo を触る課題）', () => {
  /** project の folder に課題管理の設定は無く、直下の skills が jira、web が github の世界で、issue のメンバーを起こして名乗らせる。 */
  async function crossing(issue: string): Promise<World & { se: ReturnType<World['role']>, greeting: string[] }> {
    const w = world({}, {}, { skills: { tracker: 'jira' }, web: { tracker: 'github' } });
    await hello(w.tpm, TPM);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, issue, noIssueCopy: '試験' });
    const se = w.role('t-x7k2', 'file:1');
    return { ...w, se, greeting: await hello(se) };
  }
  const tools = (w: World): (string | undefined)[][] => w.calls.filter(c => c.cmd !== 'curl').map(c => [c.cmd, c.args[1], c.options?.cwd]);

  test('Jira の Key の課題は、直下の folder の jira の設定で Jira に記録し、【end】で済みにする', async () => {
    const w = await crossing('AI-20');
    expect(w.greeting).toContain('課題管理の課題: AI-20（道具: jira（skills の設定））');
    expect((await reportDone(w.se, { url: OUT, kind: 'result', summary: '実装した', remaining: 'なし', decisions: 'なし', points: [] }))[0]).toBe('記録を書いた: AI-20【結果】');
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    expect(await reportEnd(w.se, { url: OUT, prs: [PR], removed: [], left: 'なし' })).toContain('課題を閉じた: AI-20');
    // 起こした時に状態を読み（偽の acli は状態の種類を返さないので替えない）、【done】と【end】の記録を書き、状態を読んで済みにする。
    expect(w.calls.filter(c => c.cmd !== 'curl').map(c => [c.cmd, c.args[2]])).toEqual([['acli', 'view'], ['acli', 'comment'], ['acli', 'comment'], ['acli', 'view'], ['acli', 'transition']]);
  });

  test('gh- の Key の課題は、github を宣言した folder で gh を打つ', async () => {
    const w = await crossing('gh-12');
    expect(w.greeting).toContain('課題管理の課題: gh-12（道具: github（web の設定））');
    await reportDone(w.se, { url: OUT, kind: 'result', summary: '実装した', remaining: 'なし', decisions: 'なし', points: [] });
    expect(tools(w)).toEqual([['gh', 'comment', `${w.project}/web`]]);
  });
});

describe('入口の検査: PR が merge 済みか', () => {
  test.each([
    ['【merged】', (w: Awaited<ReturnType<typeof started>>, unchecked?: string) => reportMerged(w.se, { pr: PR, note: '入れた', ...(unchecked === undefined ? {} : { unchecked }) })],
    ['【doc-fix】', (w: Awaited<ReturnType<typeof started>>, unchecked?: string) => reportDocFix(w.se, { pr: PR, note: '直した', ...(unchecked === undefined ? {} : { unchecked }) })],
  ])('%s は、merge していない PR では送らない', async (_, send) => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    w.prs.set(PR, 'OPEN');
    await expect(send(w)).rejects.toThrow(/PR はまだ merge されていません（state: OPEN）.*\n送っていません/);
    w.prs.set(PR, undefined);
    await expect(send(w)).rejects.toThrow(/PR の状態を読めません.*\ngh: not logged in\n.*--unchecked/);
    // 止まった回は、メッセージも課題の記録も書かない
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(w.calls.filter(c => c.args[1] === 'comment')).toEqual([]);
    await expect(send(w, ' ')).rejects.toThrow(/--unchecked には/);
    await send(w, 'GitLab の画面で見た');
    expect(texts(w, 'file:tpm')[0]).toMatch(/（merge と main の workflow は確かめていない: GitLab の画面で見た）$/);
    w.prs.set(PR, 'MERGED');
    await send(w);
    expect(texts(w, 'file:tpm')).toHaveLength(2);
  });

  test('【end】の --pr も見る。PR が無ければ gh を打たない', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    w.prs.set(PR, 'CLOSED');
    await expect(reportEnd(w.se, { prs: [PR], removed: [], left: 'なし' })).rejects.toThrow(/state: CLOSED/);
    expect(texts(w, 'file:tpm').filter(text => text.startsWith('【end】'))).toEqual([]);
    await reportEnd(w.se, { prs: [], removed: [], left: 'なし', unchecked: '使わない' });
    expect(texts(w, 'file:tpm').filter(text => text.startsWith('【end】'))).toEqual(['【end】成果: なし／merge した PR: なし／消した worktree: なし／残っている物: なし']);
  });
});

describe('【doc-fix】は、文書の食い違いを直す repo でだけ送る（t-z82k）', () => {
  const REFUSED = /o\/r は、文書の食い違いを挙げるだけの repo です（on-doc-mismatch: report・既定）。【doc-fix】は送りません。PR は merge 済みなので、台帳に #(\d+) として書きました。戻す（revert）かは自分で決めず、roster ask tpm/;

  test('既定（挙げるだけ）では送らず、課題にも書かず、台帳に件を書いて止まる。--unchecked でも同じ', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await expect(reportDocFix(w.se, { pr: PR, note: '直した' })).rejects.toThrow(REFUSED);
    await expect(reportDocFix(w.se, { pr: PR, note: 'また直した', unchecked: 'GitLab の画面で見た' })).rejects.toThrow(REFUSED);
    expect(texts(w, 'file:tpm').filter(t => t.startsWith('【doc-fix】'))).toEqual([]);
    expect(w.calls.filter(c => c.args[1] === 'comment')).toEqual([]);
    expect(readIncidents(w.tpm).map(i => ({ key: i.key, source: i.source, tags: i.tags, text: i.text }))).toEqual([
      { key: 't-x7k2', source: 'report', tags: [DOC_FIX_REFUSED_TAG], text: `文書の食い違いを挙げるだけの repo（o/r・挙げるだけ（既定））で、食い違いを直した PR を merge した: ${PR} 直した` },
      { key: 't-x7k2', source: 'report', tags: [DOC_FIX_REFUSED_TAG], text: `文書の食い違いを挙げるだけの repo（o/r・挙げるだけ（既定））で、食い違いを直した PR を merge した: ${PR} また直した` },
    ]);
  });

  test('merge していない PR は、断る前に merge の検査で止まる（台帳に書かない）', async () => {
    const w = await started();
    w.prs.set(PR, 'OPEN');
    await expect(reportDocFix(w.se, { pr: PR, note: '直した' })).rejects.toThrow(/PR はまだ merge されていません/);
    expect(readIncidents(w.tpm)).toEqual([]);
  });

  test('PR の repo を置いた folder の設定が fix なら送る。project の folder が report でも、repo の設定が勝つ', async () => {
    const w = await started({ 'on-doc-mismatch': 'report', 'folders': ['r'] }, undefined, { r: { 'on-doc-mismatch': 'fix' } });
    w.origins.set(`${w.project}/r`, 'git@github.com:O/R.git');
    await reportDocFix(w.se, { pr: PR, note: '直した' });
    expect(texts(w, 'file:tpm').at(-1)).toMatch(/^【doc-fix】https:\/\/github\.com\/o\/r\/pull\/7（merge 済み）直した/);
    expect(readIncidents(w.tpm)).toEqual([]);
  });
});

describe('merge の後の main の workflow を、命令が見て本文に足す', () => {
  const senders = [
    ['【merged】', (w: Awaited<ReturnType<typeof started>>, unchecked?: string) => reportMerged(w.se, { pr: PR, note: '入れた', ...(unchecked === undefined ? {} : { unchecked }) })],
    ['【doc-fix】', (w: Awaited<ReturnType<typeof started>>, unchecked?: string) => reportDocFix(w.se, { pr: PR, note: '直した', ...(unchecked === undefined ? {} : { unchecked }) })],
  ] as const;
  const gates = (w: World): string[] => w.tpm.state.lines<{ gate: string, detail: string }>('gate.jsonl').map(g => `${g.gate} ${g.detail}`);

  test.each(senders)('%s: 全て通っていれば、結果を足して送る', async (_, send) => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    await send(w);
    expect(texts(w, 'file:tpm')[0]).toMatch(/／main: workflow 2 つ通った／レビュー: 記録無し$/);
  });

  test.each(senders)('%s: その PR のいちばん新しいレビューの番号・判定・見た commit を足す（t-pq5v）', async (_, send) => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    const review = { key: 't-x7k2', by: 'SWE', askedAt: '2026-11-20T11:00:00.000Z' };
    w.tpm.state.write('reviews/1.jsonc', { n: 1, url: PR, verdict: 'reject', head: 'f'.repeat(40), ...review });
    w.tpm.state.write('reviews/2.jsonc', { n: 2, url: `${PR}/files`, verdict: 'approve', head: '1a2b3c4d5e6f', ...review });
    w.tpm.state.write('reviews/3.jsonc', { n: 3, url: 'https://github.com/o/r/pull/8', verdict: 'concerns', ...review });
    await send(w);
    expect(texts(w, 'file:tpm')[0]).toMatch(/／main: workflow 2 つ通った／レビュー: #2 Approved（見た 1a2b3c4）$/);
  });

  test.each(senders)('%s: まだ動いている間は送らずに止まり、roster watch main を勧め、止まった記録を書く', async (_, send) => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    w.mainRuns.list = [mainRun('test', 'in_progress', ''), mainRun('docs', 'completed', 'success')];
    await expect(send(w)).rejects.toThrow(new RegExp(`main の workflow が、まだ終わっていません（2 つのうち 1 つが動いている）: ${PR}\n送っていません。roster watch main ${PR} `));
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(w.calls.filter(c => c.args[1] === 'comment')).toEqual([]);
    expect(gates(w)).toEqual([`main-running ${PR}`]);
    w.mainRuns.list = [mainRun('test', 'completed', 'success'), mainRun('docs', 'completed', 'success')];
    await send(w);
    expect(texts(w, 'file:tpm')).toHaveLength(1);
  });

  test('落ちた workflow があっても止めず、落ちた名を足して送る', async () => {
    const w = await started();
    w.mainRuns.list = [mainRun('test', 'completed', 'success'), mainRun('docs', 'completed', 'failure')];
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')[0]).toBe(`【merged】${PR} 入れた／main: 落ちた docs（https://github.com/o/r/actions/runs/docs）（ほか: 通った 1）${REVIEW_NONE}`);
  });

  test('落ちた回があっても、ほかがまだ動いている間・merge から 2 分の内は送らない（全て終わってから送る）', async () => {
    const w = await started();
    w.mainRuns.list = [mainRun('test', 'in_progress', ''), mainRun('docs', 'completed', 'failure')];
    await expect(reportMerged(w.se, { pr: PR, note: '入れた' })).rejects.toThrow(/落ちた物（docs（.*）がありますが、まだ 1 つが動いています.*\n送っていません。全て終わってから送ります/);
    w.mainRuns.list = [mainRun('test', 'completed', 'success'), mainRun('docs', 'completed', 'failure')];
    w.mainRuns.mergedAt = new Date(w.se.now().getTime() - 30_000).toISOString();
    await expect(reportMerged(w.se, { pr: PR, note: '入れた' })).rejects.toThrow(/merge から 2 分の内で、回が作られきっていないかもしれません/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(gates(w)).toEqual([`main-running ${PR}`, `main-running ${PR}`]);
  });

  test('待っても直らない誤り（認証・権限）は、roster watch github を勧めず、gh auth status を勧める', async () => {
    const w = await started();
    w.mainRuns.list = undefined;
    w.mainRuns.error = 'gh: Resource not accessible by integration (HTTP 403)';
    const stopped = await reportMerged(w.se, { pr: PR, note: '入れた' }).catch((e: unknown) => (e as Error).message);
    expect(stopped).toMatch(/待っても直らない誤り.*\ngh: Resource not accessible.*\n送っていません。gh auth status/);
    expect(stopped).not.toContain('roster watch github');
  });

  test('同じ commit に docs が 2 回（落ちた後に、流し直して通った）なら、新しい回で「通った」', async () => {
    const w = await started();
    w.mainRuns.list = [mainRun('docs', 'completed', 'failure', '2020-01-01T00:00:10Z'), mainRun('docs', 'completed', 'success', '2020-01-01T00:05:00Z', 'workflow_dispatch'), mainRun('test', 'completed', 'success')];
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')[0]).toBe(`【merged】${PR} 入れた${MAIN_PASSED}${REVIEW_NONE}`);
  });

  test('回が 1 つも無い: merge の直後（2 分の内）は止まり、過ぎていれば「無い」と書いて送る', async () => {
    const w = await started();
    w.mainRuns.list = [];
    w.mainRuns.mergedAt = new Date(w.se.now().getTime() - 60_000).toISOString();
    await expect(reportMerged(w.se, { pr: PR, note: '入れた' })).rejects.toThrow(/merge の直後で、回がまだ作られていない/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    w.mainRuns.mergedAt = new Date(w.se.now().getTime() - 180_000).toISOString();
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')[0]).toBe(`【merged】${PR} 入れた／main: この merge で動いた workflow は無い${REVIEW_NONE}`);
  });

  /** main で test が通り、もう 1 つの回が取り消された（材料は cancelled-runs.ts）。 */
  const cancelledRun = (w: World, workflow: string, name: RunName, jobs: number[]): void => {
    w.mainRuns.list = [mainRun('test', 'completed', 'success'), { ...mainRun(workflow, 'completed', 'cancelled'), url: runUrl(name) }];
    for (const path of [`repos/o/r/actions/runs/${runId(name)}/jobs?per_page=100`, ...jobs.map(id => `repos/o/r/check-runs/${id}/annotations?per_page=100`)]) {
      const answer = cancelledApi(path);
      if (answer !== undefined) w.answers.set(`gh api ${path}`, answer);
    }
  };

  test('時間の上限で切れた回は、落ちたと、job の名・上限・URL を書いて送る（AI-91）', async () => {
    const w = await started();
    cancelledRun(w, 'e2e', 'timeout', [101]);
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')[0]).toContain(`落ちた e2e（job Build&Test: node-24, windows-latest が時間の上限 20m0s で切れた ${jobUrl('timeout', 101)}・${runUrl('timeout')}）`);
  });

  test('取り消しの訳を読めない時は、通ったと書かず、送らずに止まる', async () => {
    const w = await started();
    cancelledRun(w, 'e2e', 'timeout', []);
    w.answers.set('gh api repos/o/r/check-runs/101/annotations?per_page=100', { status: 1, stdout: '', stderr: 'gh: HTTP 502: Bad Gateway' });
    await expect(reportMerged(w.se, { pr: PR, note: '入れた' })).rejects.toThrow(/時間の上限で切れたのかを読めない/);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });

  test('取り消された回（後の回に寄った docs）は、落ちたと書かずに送る', async () => {
    const w = await started();
    cancelledRun(w, 'docs', 'replacedBeforeStart', [132, 131, 133]);
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')[0]).toBe(`【merged】${PR} 入れた／main: workflow 1 つ通った・取り消し 1 つ（後の回が済ませたかは見ていない）${REVIEW_NONE}`);
  });

  test('merge から 2 分の内は、在る回が全て終わっていても止まる', async () => {
    const w = await started();
    w.mainRuns.mergedAt = new Date(w.se.now().getTime() - 30_000).toISOString();
    await expect(reportMerged(w.se, { pr: PR, note: '入れた' })).rejects.toThrow(/merge から 2 分の内。在る 2 つは終わっているが/);
    expect(texts(w, 'file:tpm')).toEqual([]);
  });

  test('--pr が PR の URL の形でない時は止まり、--unchecked があれば送る', async () => {
    const w = await started();
    await expect(reportMerged(w.se, { pr: '7', note: '入れた' })).rejects.toThrow(/--pr が PR の URL の形でない.*\n送っていません。.*--unchecked/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(gates(w)).toEqual(['main-unreadable 7']);
    await reportMerged(w.se, { pr: '7', note: '入れた', unchecked: '画面で見た' });
    expect(texts(w, 'file:tpm')).toHaveLength(1);
  });

  test.each(senders)('%s: gh で読めない時は止まって --unchecked を求め、--unchecked があれば見ずに送る', async (_, send) => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    w.mainRuns.list = undefined;
    await expect(send(w)).rejects.toThrow(/main の workflow を読めません（GitHub が応えない）.*\ngh: HTTP 502: Bad Gateway\n送っていません。roster watch github --repo o\/r .*--unchecked/);
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(gates(w)).toEqual([`main-unreadable ${PR}`]);
    await send(w, '画面で見た');
    expect(texts(w, 'file:tpm')[0]).toMatch(/（merge と main の workflow は確かめていない: 画面で見た）$/);
    expect(texts(w, 'file:tpm')[0]).not.toContain('main:');
  });

  test('【end】は main の workflow を見ない（動いていても送る）', async () => {
    const w = await started();
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    w.mainRuns.list = [mainRun('test', 'in_progress', '')];
    await reportEnd(w.se, { prs: [PR], removed: [], left: 'なし' });
    expect(texts(w, 'file:tpm').filter(text => text.startsWith('【end】'))).toHaveLength(1);
  });
});

describe('入口の検査: 送る前に、読んでいないメッセージを見せる', () => {
  test('メンバー: TPM メンバーからのメッセージが届いていなければ、出して 1 度止まり、打ち直すと送る', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    w.hold('file:1');
    expect((await notify(w.tpm, 't-x7k2', { text: 'tag はまだ打たないで待つこと' }))[0]).toMatch(/相手の手が空いた時に届く/);
    const done = (): Promise<string[]> => reportDone(w.se, { url: OUT, kind: 'result', summary: '実装した', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(done()).rejects.toThrow(`相手から、まだ読んでいないメッセージが 1 件あります。送っていません。\n--- Technical Program Manager（id ${idTo(w)}）\n【notify】tag はまだ打たないで待つこと\n--- ここまで\n読んだうえで、同じ命令を打ち直せば送ります（事情が変わっていたら、中身を変えて打つ）。`);
    // 止まった回は、メッセージも課題の記録も書かない
    expect(texts(w, 'file:tpm')).toEqual([]);
    expect(w.calls.filter(c => c.args[1] === 'comment')).toEqual([]);
    expect((await done())[1]).toBe('送った: 【done】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    // 新しいメッセージが来たら、また 1 度止まる（前に見せた物は出さない）
    await notify(w.tpm, 't-x7k2', { text: '2 通目' });
    await expect(askTpm(w.se, { text: 'q', waitingFor: 'a' })).rejects.toThrow(/1 件あります[\s\S]*【notify】2 通目/);
    await askTpm(w.se, { text: 'q', waitingFor: 'a' });
  });

  test('メンバー: roster inbox で見た後は止まらない', async () => {
    const w = await started();
    w.hold('file:1');
    await notify(w.tpm, 't-x7k2', { text: '知らせ' });
    expect(await inboxNow(w.se)).toEqual([`--- Technical Program Manager（id ${idTo(w)}）`, '【notify】知らせ', '--- ここまで']);
    await reportMerged(w.se, { pr: PR, note: '入れた' });
    expect(texts(w, 'file:tpm')).toHaveLength(1);
  });

  test('TPM メンバー: 送る相手からのメッセージだけで止まる。answer・notify・dismiss・続きの assign', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await finish(w, 't-x7k2', 'file:1');
    await assign(w.tpm, 't-b2c3', { role: 'software-engineer', title: '別の課題', brief: BRIEF, wait: 0 });
    const other = w.role('t-b2c3', 'file:2');
    await hello(other);
    const comments = (): number => w.calls.filter(c => c.args[1] === 'comment').length;
    w.hold('tpm');
    await askTpm(other, { text: '別の課題の問い', waitingFor: 'a' });
    // ほかのメンバーのメッセージでは止まらない
    await notify(w.tpm, 't-x7k2', { text: '知らせ' });
    for (const [i, send] of [
      () => answer(w.tpm, 't-x7k2', { text: '案 A' }),
      () => notify(w.tpm, 't-x7k2', { text: '待つこと' }),
      () => dismiss(w.tpm, 't-x7k2', { handover: false }),
      () => assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: BRIEF, wait: 0 }),
    ].entries()) {
      const before = { sent: texts(w, 'file:1').length, comments: comments(), dismissed: requireRole(w.tpm, 't-x7k2').dismissed, pages: w.store.pages.size };
      await reportMerged(w.se, { pr: PR, note: `入れた ${i}` });
      await expect(async () => await send()).rejects.toThrow(/^t-x7k2 のメンバーから、まだ読んでいないメッセージが 1 件あります。[\s\S]*【merged】/);
      // 止まった回は、メッセージ・課題の記録・課題の写しを書かない
      expect({ sent: texts(w, 'file:1').length, comments: comments(), dismissed: requireRole(w.tpm, 't-x7k2').dismissed, pages: w.store.pages.size }).toEqual(before);
      await send();
      expect(texts(w, 'file:1')).toHaveLength(before.sent + 1);
    }
  });
});

describe('入口の検査: 同じメッセージの 2 度送り', () => {
  const at = (seconds: number) => (): Date => new Date(Date.parse('2026-11-20T12:00:00.000Z') + seconds * 1000);

  test('同じ【done】を 30 秒の内に 2 度送ると止まる。課題の記録も 2 件にならない', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    const comments = (): number => w.calls.filter(c => c.args[1] === 'comment').length;
    const done = (summary = '実装した'): Promise<string[]> => reportDone(w.se, { url: OUT, kind: 'result', summary, remaining: 'なし', decisions: 'なし', points: [] });
    await done();
    expect(comments()).toBe(1);
    w.se.now = at(2);
    await expect(done()).rejects.toThrow(`同じ【done】を、2026-11-20T12:00:00.000Z にもう送っています（id ${idToTpm(w)}）。2 度目は送っていません。\n打ち直しを ; や || で 1 行に続けて書いていないか確かめてください。もう 1 度送る必要があれば、30 秒待つか、中身を変えて打つ。`);
    expect(comments()).toBe(1);
    expect(texts(w, 'file:tpm')).toHaveLength(1);
    expect(w.tpm.state.lines<{ gate: string, detail: string }>('gate.jsonl').map(l => [l.gate, l.detail])).toEqual([['repeat', idToTpm(w)]]);
    // 中身が違えば送る。30 秒を過ぎれば、同じ中身でも送る
    await done('実装した（直した）');
    w.se.now = at(31);
    await done();
    expect(comments()).toBe(3);
  });

  test('課題に記録を書くほかの命令（ask-pm・doc-fix・end・answer）も、記録の前に止まる', async () => {
    const w = await started({ tracker: 'github', ...DOC_FIX }, 'gh-12');
    await finish(w, 't-x7k2', 'file:1');
    const comments = (): number => w.calls.filter(c => c.args[1] === 'comment').length;
    for (const send of [
      () => askHuman(w.se, { url: OUT, items: ['案'], waitingFor: '案' }),
      () => reportDocFix(w.se, { pr: PR, note: '直した' }),
      () => answer(w.tpm, 't-x7k2', { text: '案 A' }),
      async () => (await dismiss(w.tpm, 't-x7k2', { handover: true }), reportEnd(w.se, { prs: [], removed: [], left: 'なし' })),
    ]) {
      await send();
      const before = comments();
      await expect(async () => await send()).rejects.toThrow(/^同じ【(ask-human|doc-fix|answer|dismiss)】を/);
      expect(comments()).toBe(before);
    }
    await expect(reportEnd(w.se, { prs: [], removed: [], left: 'なし' })).rejects.toThrow(/^同じ【end】を/);
  });

  test('返事の先が違えば、同じ本文でも送る（「受け取った」を続けて返す）', async () => {
    const w = await started();
    await notify(w.tpm, 't-x7k2', { text: '受け取った', replyTo: 'a' });
    await notify(w.tpm, 't-x7k2', { text: '受け取った', replyTo: 'b' });
    await expect(notify(w.tpm, 't-x7k2', { text: '受け取った', replyTo: 'b' })).rejects.toThrow(/^同じ【notify】を/);
    expect(texts(w, 'file:1')).toHaveLength(2);
  });
});

describe('入口の検査: TPM メンバーが送って済んでいない物（dismiss・続きの assign）', () => {
  const B4 = 'http://127.0.0.1:8801/p/t-x7k2/brief-4.html';
  const B5 = 'http://127.0.0.1:8801/p/t-x7k2/brief-5.html';
  /** 1 つ目の依頼書を済ませ、brief-4 を送った世界。held ならメンバーは手を動かしていて、brief-4 は届いていない。 */
  async function sentBrief4(held: boolean): Promise<World & { se: ReturnType<World['role']> }> {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    if (held) w.hold('file:1');
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 });
    return w;
  }
  const at = (seconds: number) => (): Date => new Date(Date.parse('2026-11-20T12:00:00.000Z') + seconds * 1000);
  const gates = (w: World): string[][] => w.tpm.state.lines<{ gate: string, detail: string }>('gate.jsonl').map(l => [l.gate, l.detail]);

  test('#17 の形: 届いていない brief-4 があるのに交代の dismiss を打つと、出して止まる', async () => {
    const w = await sentBrief4(true);
    const sent = texts(w, 'file:1').length;
    await expect(dismiss(w.tpm, 't-x7k2', { handover: true })).rejects.toThrow([
      't-x7k2 のメンバーに、まだ済んでいない物があります。送っていません。',
      `--- まだ見ていない（届いておらず、roster も見せていない。2026-11-20T12:00:00.000Z に送った。id ${idTo(w)}）`,
      `【brief】${B4}`,
      `--- 【done】が返っていない依頼書: brief-4（${B4}）`,
      '--- ここまで',
      'この依頼書・メッセージをどうするかを HUMAN に確かめてください。取り消すなら --supersede を付けて打ち直す（本文に「取り消す: …」と載る）。',
    ].join('\n'));
    // 止まった回は送らず、名簿も変えない。gate.jsonl に残す
    expect(texts(w, 'file:1')).toHaveLength(sent);
    expect(requireRole(w.tpm, 't-x7k2').dismissed).toBeUndefined();
    expect(gates(w)).toEqual([['unsettled', `t-x7k2: ${idTo(w)} ${B4}`]]);
  });

  test('--supersede を付ければ送り、本文に取り消す依頼書が載る', async () => {
    const w = await sentBrief4(true);
    await dismiss(w.tpm, 't-x7k2', { handover: true, supersede: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【dismiss】メンバーの交代のため（課題は続くので、課題は閉じない）。worktree を片付けて【end】を返す。取り消す: brief-4（${B4}）`);
    expect(requireRole(w.tpm, 't-x7k2').dismissed).toBe('handover');
  });

  test('届いた依頼書でも、【done】が返っていなければ dismiss も続きの assign も止まる', async () => {
    const w = await sentBrief4(false);
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(/^t-x7k2 のメンバーに、まだ済んでいない物があります。[\s\S]*【done】が返っていない依頼書: brief-4/);
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0 })).rejects.toThrow(/【done】が返っていない依頼書: brief-4[\s\S]*--after、取り消すなら --supersede/);
    // 止まる訳は「済んでいない物がある」の方で、「依頼書が届いていない」の文は出ない（reject はする）。
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.not.toThrow(/届いていない/);
  });

  test('#110 の形: 配られていなくても、メンバーに見せた物では止まらない（見せていない物では今までどおり止まる）', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    // メンバーは手を動かし続けていて、hook は渡さない。TPM メンバーの【notify】2 通は、配りの口に残ったまま
    w.hold('file:1');
    await notify(w.tpm, 't-x7k2', { text: '受け取った' });
    await notify(w.tpm, 't-x7k2', { text: 'お勧めのとおりで' });
    // メンバーが roster inbox で 2 通を見た（渡した記録に output と残る）。hook はまだ渡していない
    expect(await inboxNow(w.se)).toHaveLength(5);
    expect(deliveredLines(w.tpm).filter(l => l.to === 't-x7k2').map(l => l.when)).toEqual(['output', 'output']);
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    expect(gates(w)).toEqual([]);
  });

  test('届け違いで返した【brief】（returned.jsonl）は、配られていても、まだ見ていない・済んでいない物として止まる（t-4q2b）', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 });
    w.tpm.state.append('returned.jsonl', { at: '2026-11-20T12:00:01.000Z', id: idTo(w), incident: 1 });
    // メンバーが【done】を送っても、返した依頼書の分には数えない
    await reportDone(w.se, { kind: 'result', summary: '別の物', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-4（${B4}）`);
  });

  test('返した【notify】を送り直した後の dismiss は、「届け違いで返した」と字を分けて止まり、--supersede の本文も同じ字にする', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    await notify(w.tpm, 't-x7k2', { text: '前のメンバーへの知らせ' });
    w.tpm.state.append('returned.jsonl', { at: '2026-11-20T12:00:01.000Z', id: idTo(w), incident: 1 });
    // TPM メンバーが【returned】を扱い、今のメンバーに送り直した
    await notify(w.tpm, 't-x7k2', { text: '今のメンバーへの知らせ' });
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow([
      't-x7k2 のメンバーに、まだ済んでいない物があります。送っていません。',
      `--- 届け違いで返した（2026-11-20T12:00:00.000Z に送った。id ${idTo(w)}。roster returned show ${idTo(w)}。送り直したか、要らないと決めたなら --supersede）`,
      '【notify】前のメンバーへの知らせ',
      '--- ここまで',
    ].join('\n'));
    await dismiss(w.tpm, 't-x7k2', { handover: false, supersede: true });
    expect(texts(w, 'file:1').at(-1)?.endsWith(`取り消す: 届け違いで返した【notify】（2026-11-20T12:00:00.000Z に送った。id ${idTo(w)}）`)).toBe(true);
  });

  test('見せていない queued の物は「まだ見ていない」として出して止まり、--supersede の本文も同じ字にする', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    w.hold('file:1');
    await notify(w.tpm, 't-x7k2', { text: '受け取った' });
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow([
      't-x7k2 のメンバーに、まだ済んでいない物があります。送っていません。',
      `--- まだ見ていない（届いておらず、roster も見せていない。2026-11-20T12:00:00.000Z に送った。id ${idTo(w)}）`,
      '【notify】受け取った',
      '--- ここまで',
    ].join('\n'));
    await dismiss(w.tpm, 't-x7k2', { handover: false, supersede: true });
    expect(texts(w, 'file:1').at(-1)?.endsWith(`取り消す: まだ見ていない【notify】（2026-11-20T12:00:00.000Z に送った。id ${idTo(w)}）`)).toBe(true);
  });

  test('ふつうの流れ（依頼書 → 【done】 → dismiss・続きの assign）では止まらない', async () => {
    const w = await sentBrief4(false);
    await reportDone(w.se, { kind: 'result', summary: '2 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    expect(await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    await reportDone(w.se, { kind: 'result', summary: '3 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    await dismiss(w.tpm, 't-x7k2', { handover: false });
    expect(gates(w)).toEqual([]);
  });

  test('brief-4 が済む前の続きの assign は、--after で「済ませてから」、--supersede で「取り消す」と載せて送る', async () => {
    const w = await sentBrief4(false);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${B5} brief-4（${B4}）を済ませてから、これをする`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4.replace('brief-4', 'brief-6'), wait: 0, supersede: true });
    // --after で積んだ brief-4 も、まだ済んでいないので一緒に取り消す
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${B4.replace('brief-4', 'brief-6')} 取り消す: brief-4（${B4}）・brief-5（${B5}）`);
    expect(w.tpm.state.lines<{ heading: string, settle?: string, launch?: true }>('log.jsonl').filter(l => l.heading === 'brief' && l.launch !== true).map(l => l.settle)).toEqual(['none', 'after', 'supersede']);
    // 取り消した後は、brief-6 だけが済んでいない
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(/【done】が返っていない依頼書: brief-6（[^）]*）\n/);
  });

  test('--after で積んだ依頼書は、1 つずつ【done】が返るまで済んでいない（t-aj3v の形）', async () => {
    const w = await started();
    const B2 = B4.replace('brief-4', 'brief-2');
    const B3 = B4.replace('brief-4', 'brief-3');
    // brief-1 が済む前に、brief-2・brief-3 を --after で積む。どちらも届いている
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2, wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${B2} brief-1（${BRIEF}）を済ませてから、これをする`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B3, wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${B3} brief-1（${BRIEF}）・brief-2（${B2}）を済ませてから、これをする`);
    // brief-1 の【done】は、brief-1 だけを済ませる（いちばん新しい brief-3 の分に数えない）
    await reportDone(w.se, { kind: 'result', summary: 'brief-1', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-2（${B2}）・brief-3（${B3}）\n`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${B4} brief-2（${B2}）・brief-3（${B3}）を済ませてから、これをする`);
    for (const summary of ['brief-2', 'brief-3']) await reportDone(w.se, { kind: 'result', summary, remaining: 'なし', decisions: 'なし', points: [] });
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-4（${B4}）\n`);
    await reportDone(w.se, { kind: 'result', summary: 'brief-4', remaining: 'なし', decisions: 'なし', points: [] });
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('#110 の形: 1 通の【done】で --briefs に名指した依頼書は、全て済む（名指さなければ今までどおり古い 1 つ）', async () => {
    const B2 = B4.replace('brief-4', 'brief-2');
    const B3 = B4.replace('brief-4', 'brief-3');
    const build = async (): Promise<World & { se: ReturnType<World['role']> }> => {
      const w = await started();
      await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2, wait: 0, after: true });
      await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B3, wait: 0, after: true });
      return w;
    };
    const w = await build();
    // 名でも URL でも名指せる
    const out = await reportDone(w.se, { kind: 'result', summary: '1〜3 を済ませた', remaining: 'なし', decisions: 'なし', points: [], briefs: ['brief-1', B2, 'brief-3'] });
    expect(out).toContain('送った: 【done】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    expect(texts(w, 'file:tpm').at(-1)).toBe('【done】要点: 1〜3 を済ませた／残り: なし／決めてほしいこと: なし／済ませた依頼書: brief-1・brief-2・brief-3');
    expect(w.tpm.state.lines<{ heading: string, briefs?: string[] }>('log.jsonl').findLast(l => l.heading === 'done')?.briefs).toEqual([BRIEF, B2, B3]);
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
    // 名指さなければ、brief-1 だけが済み、まだ見て済んでいない依頼書があることを 1 行で知らせる
    const v = await build();
    expect(await reportDone(v.se, { kind: 'result', summary: '1〜3 を済ませた', remaining: 'なし', decisions: 'なし', points: [] })).toContain(
      '済ませた依頼書がいくつもあれば --briefs で名指す（今は brief-1 だけを済ませた。済んでいない: brief-2・brief-3）',
    );
    await expect(dismiss(v.tpm, 't-x7k2', { handover: false })).rejects.toThrow(`--- 【done】が返っていない依頼書: brief-2（${B2}）・brief-3（${B3}）\n`);
  });

  test('--briefs: 渡していない・済んだ依頼書を名指すと、送らずに止まる。名が 2 つ当たれば URL を求める', async () => {
    const w = await started();
    const B2 = B4.replace('brief-4', 'brief-2');
    const done = (briefs: string[]) => (): Promise<string[]> => reportDone(w.se, { kind: 'result', summary: 'x', remaining: 'なし', decisions: 'なし', points: [], briefs });
    await expect(done(['brief-9'])()).rejects.toThrow([
      '--briefs の brief-9 は、渡されていて済んでいない依頼書にありません。送っていません。',
      `済んでいない依頼書: brief-1（${BRIEF}）`,
    ].join('\n'));
    await done(['brief-1'])();
    await expect(done(['brief-1'])()).rejects.toThrow(/^--briefs の brief-1 は、渡されていて済んでいない依頼書にありません。送っていません。\n済んでいない依頼書: 無し$/);
    // 別の Key の folder の同じ名の依頼書も渡されていれば、名では決めない
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2, wait: 0 });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2.replace('/t-x7k2/', '/t-other/'), wait: 0, after: true });
    await expect(done(['brief-2'])()).rejects.toThrow(/^--briefs の brief-2 に当たる依頼書が 2 つあります。URL で名指してください。送っていません。/);
    expect(texts(w, 'file:tpm').filter(t => t.startsWith('【done】'))).toHaveLength(1);
    // URL なら通り、名が 2 つに当たる依頼書は本文に URL を添える。名と URL で同じ物を 2 度名指しても 1 つ
    await done([B2])();
    expect(texts(w, 'file:tpm').at(-1)).toBe(`【done】要点: x／残り: なし／決めてほしいこと: なし／済ませた依頼書: brief-2（${B2}）`);
  });

  test('--briefs: 名と URL で同じ依頼書を名指しても 1 つ。同じ依頼書を送り直していても、URL で名指せば全て済む', async () => {
    const w = await started();
    const B2 = B4.replace('brief-4', 'brief-2');
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2, wait: 0, after: true });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B2, wait: 0, after: true });
    await reportDone(w.se, { kind: 'result', summary: 'x', remaining: 'なし', decisions: 'なし', points: [], briefs: ['brief-1', BRIEF, 'brief-2'] });
    expect(texts(w, 'file:tpm').at(-1)).toBe('【done】要点: x／残り: なし／決めてほしいこと: なし／済ませた依頼書: brief-1・brief-2');
    expect(w.tpm.state.lines<{ heading: string, briefs?: string[] }>('log.jsonl').findLast(l => l.heading === 'done')?.briefs).toEqual([BRIEF, B2]);
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('答えが届く前に続きの assign を打っても止まらない（答え → すぐ続きの依頼書）', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'plan', summary: '計画', remaining: 'なし', decisions: 'なし', points: [] });
    w.hold('file:1');
    await answer(w.tpm, 't-x7k2', { text: '確認の 1 は案 A。続けて依頼書を送る' });
    expect((await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 }))[0]).toMatch(/^送った: 【brief】/);
  });

  test('済んでいない物があっても、answer と notify は止めない', async () => {
    const w = await sentBrief4(true);
    expect((await answer(w.tpm, 't-x7k2', { text: '案 A' }))[0]).toMatch(/^送った: 【answer】/);
    expect((await notify(w.tpm, 't-x7k2', { text: '知らせ' }))[0]).toMatch(/^送った: 【notify】/);
  });

  test('#3 の形（メンバーが手を動かす間に「待て」を送る）は、送る側では止めない（A1 の外）', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    w.hold('file:1');
    expect((await notify(w.tpm, 't-x7k2', { text: 'tag はまだ打たないで待つこと' }))[0]).toMatch(/相手の手が空いた時に届く/);
    expect(gates(w)).toEqual([]);
  });

  test('#36 の形: 画面に届く前に roster inbox で読んで済ませた依頼書は、済んだと数える', async () => {
    const w = await sentBrief4(true);
    w.se.now = at(60);
    expect(await inboxNow(w.se)).toEqual([`--- Technical Program Manager（id ${idTo(w)}）`, `【brief】${B4}`, '--- ここまで']);
    w.se.now = at(150);
    await reportDone(w.se, { kind: 'proposal', summary: 'brief-4', remaining: 'なし', decisions: 'なし', points: [] });
    // hook は【done】の 8 秒後に本文を渡した
    await w.release('file:1', '2026-11-20T12:02:38.000Z');
    // 見せた時刻は、初めて見せた時のまま（後で roster inbox を打っても進まない）
    w.se.now = at(200);
    await inboxNow(w.se);
    expect(deliveredLines(w.tpm).filter(l => l.to === 't-x7k2').map(l => [l.id, l.when, l.at])).toEqual([[idTo(w), 'output', '2026-11-20T12:01:00.000Z'], [idTo(w), 'wake', '2026-11-20T12:02:38.000Z']]);
    w.tpm.now = at(300);
    expect(await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    expect(gates(w)).toEqual([]);
  });

  test('#36 の形: 送る前の検査が見せた依頼書も、見せた時刻から済ませられる', async () => {
    const w = await sentBrief4(true);
    w.se.now = at(60);
    const done = (): Promise<string[]> => reportDone(w.se, { kind: 'proposal', summary: 'brief-4', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(done()).rejects.toThrow(/まだ読んでいないメッセージが 1 件あります[\s\S]*brief-4/);
    w.se.now = at(150);
    await done();
    await w.release('file:1', '2026-11-20T12:02:38.000Z');
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('見せていない依頼書は、画面に届く前の【done】で済まない（行き違い）', async () => {
    const w = await sentBrief4(true);
    // メンバーが brief-4 を見る前に【done】が出た（送る命令と依頼書が行き違った）。送る前の検査を通らない形を、log に直に書いて作る
    w.se.state.append('log.jsonl', { at: '2026-11-20T12:00:03.000Z', key: 't-x7k2', heading: 'done', from: 'SWE t-x7k2: 計画と実装', to: 'file:tpm', text: '【done】前の分', id: 'd-race', delivered: true });
    await w.release('file:1', '2026-11-20T12:00:08.000Z');
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(/【done】が返っていない依頼書: brief-4/);
  });

  test('#58 の形: 前のバージョン（cmux が運んだ頃）の依頼書で、時刻を書かずに覚えた物は、送った時刻に見せた物として、後の【done】で済む。shown/ は、もう書き替えない', async () => {
    const w = await started();
    await reportDone(w.se, { kind: 'result', summary: '1 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    // 前のバージョンの行（carrier が無い）と、前のバージョンが時刻を書かずに覚えた見せた物
    w.tpm.state.append('log.jsonl', { at: '2026-11-20T12:00:30.000Z', key: 't-x7k2', heading: 'brief', from: 'Technical Program Manager', to: 'file:1', text: `【brief】${B4}`, id: 'old-b4', settle: 'none' });
    w.tpm.state.write('shown/file-1.jsonc', ['old-b4']);
    w.se.now = at(60);
    await reportDone(w.se, { kind: 'result', summary: 'brief-4', remaining: 'なし', decisions: 'なし', points: [] });
    // 今のバージョンが見せた物は、渡した記録に残す（shown/ には書かない）
    w.se.now = at(90);
    w.hold('file:1');
    await w.send('file:1', 'Technical Program Manager', '【notify】受け取った');
    await inboxNow(w.se);
    expect(w.tpm.state.read('shown/file-1.jsonc')).toEqual(['old-b4']);
    w.tpm.now = at(120);
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });

  test('--supersede と --after を両方付けるか、済んでいない物が無いのに付けたら止まる', async () => {
    const w = await sentBrief4(false);
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0, supersede: true, after: true })).rejects.toThrow('--supersede と --after は、どちらか 1 つにしてください');
    await reportDone(w.se, { kind: 'result', summary: '2 つ目', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false, supersede: true })).rejects.toThrow('t-x7k2 のメンバーに、済んでいない物はありません。--supersede を付けずに打ってください');
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0, after: true })).rejects.toThrow(/済んでいない物はありません。--after/);
  });

  test('t-dpmf の形: メンバーが roster hello を打ち直しても、その前の【done】で済んだ依頼書は済んだまま（名乗った時刻を上書きしない）', async () => {
    const w = await started();
    const first = requireRole(w.tpm, 't-x7k2').helloAt;
    await reportDone(w.se, { kind: 'result', summary: 'brief-1', remaining: 'なし', decisions: 'なし', points: [] });
    w.pass(60_000);
    await hello(w.se);
    expect(requireRole(w.tpm, 't-x7k2').helloAt).toBe(first);
    expect(await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });

  test('t-dpmf の形: 起こしの id が行と名簿にあれば、名乗った時刻が後ろにずれた名簿の行でも、今のメンバーの【done】で済む（前の起こしの【done】では済まない）', async () => {
    const w = await started();
    // 2026-12-26 の DevOps の行と同じく、起こした時の依頼書の欄（firstBrief）は無い（その見た時刻も名乗った時刻から引くため、ここでは外す）
    const row = { ...requireRole(w.tpm, 't-x7k2'), launch: 'launch-now' };
    delete row.firstBrief;
    writeRole(w.tpm, row);
    const now = w.role('t-x7k2', 'file:1', { ROSTER_LAUNCH: 'launch-now' });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B4, wait: 0 });
    // 前の起こし（launch-old）の【done】は、時刻が名乗りより後でも、今のメンバーの物に数えない
    await reportDone(w.role('t-x7k2', 'file:1', { ROSTER_LAUNCH: 'launch-old' }), { kind: 'result', summary: '前の起こし', remaining: 'なし', decisions: 'なし', points: [] });
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0 })).rejects.toThrow(/【done】が返っていない依頼書: brief-4/);
    await reportDone(now, { kind: 'result', summary: 'brief-4', remaining: 'なし', decisions: 'なし', points: [] });
    // 前のバージョンの roster hello の打ち直しで、名乗った時刻が【done】より後に動いた名簿の行（2026-12-26 の DevOps の行）
    w.pass(60_000);
    writeRole(w.tpm, { ...requireRole(w.tpm, 't-x7k2'), helloAt: w.tpm.now().toISOString() });
    expect(await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: B5, wait: 0 })).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
  });

  test('t-dpmf の形: 済んでいない依頼書が多い時、--after・--supersede の本文には 5 件と残りの数だけを載せる', async () => {
    const w = await started();
    const b = (n: number): string => B4.replace('brief-4', `brief-${n}`);
    for (const n of [2, 3, 4, 5, 6]) await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: b(n), wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${b(6)} brief-1（${BRIEF}）・${[2, 3, 4, 5].map(n => `brief-${n}（${b(n)}）`).join('・')}を済ませてから、これをする`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: b(7), wait: 0, after: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${b(7)} brief-1（${BRIEF}）・${[2, 3, 4, 5].map(n => `brief-${n}（${b(n)}）`).join('・')}・ほか 1 件（合わせて 6 件）を済ませてから、これをする`);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: b(8), wait: 0, supersede: true });
    expect(texts(w, 'file:1').at(-1)).toBe(`【brief】${b(8)} 取り消す: brief-1（${BRIEF}）・${[2, 3, 4, 5].map(n => `brief-${n}（${b(n)}）`).join('・')}・ほか 2 件（合わせて 7 件）`);
  });

  test('最初の依頼書（roster hello で受けた物）も、【done】が無ければ dismiss は止まり、あれば通る', async () => {
    const w = await started();
    await expect(dismiss(w.tpm, 't-x7k2', { handover: false })).rejects.toThrow(/【done】が返っていない依頼書: brief-1/);
    await reportDone(w.se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    expect((await dismiss(w.tpm, 't-x7k2', { handover: false }))[0]).toMatch(/^送った: 【dismiss】/);
  });
});

describe('入口の検査: TPM メンバーだけの命令は、メンバーの session から打てない', () => {
  test('メンバーが notify・answer・dismiss・assign・close を打つと断り、何も送らず・書かない', async () => {
    const w = await started({ tracker: 'github' }, 'gh-12');
    await assign(w.tpm, 't-b2c3', { role: 'software-engineer', title: '別の課題', brief: BRIEF, wait: 0 });
    await hello(w.role('t-b2c3', 'file:2'));
    const state = (): unknown => ({
      sent: texts(w, 'file:2'),
      comments: w.calls.filter(c => c.args[1] === 'comment').length,
      workspaces: w.wire.list().length,
      role: requireRole(w.tpm, 't-b2c3'),
      pages: w.store.pages.size,
    });
    const before = state();
    for (const [command, send] of [
      ['roster notify', () => notify(w.se, 't-b2c3', { text: 'TPM メンバーの名で届く字' })],
      ['roster answer', () => answer(w.se, 't-b2c3', { text: '案 A' })],
      ['roster dismiss', () => dismiss(w.se, 't-b2c3', { handover: false })],
      ['roster assign', () => assign(w.se, 't-b2c3', { role: 'software-engineer', brief: BRIEF, wait: 0 })],
      ['roster close', () => close(w.se, 't-b2c3')],
    ] as const) {
      await expect(async () => await send()).rejects.toThrow(`${command} は TPM メンバーの命令です。メンバーの session（t-x7k2）からは打てません。TPM メンバーに頼むことは、roster ask tpm で送ってください`);
      expect(state()).toEqual(before);
    }
    // 止めた回は、入口の検査の記録に残る
    expect(w.tpm.state.lines<{ gate: string, by: string, detail: string }>('gate.jsonl').filter(l => l.gate === 'tpm-only').map(l => `${l.by} ${l.detail}`)).toEqual(['t-x7k2 roster notify', 't-x7k2 roster answer', 't-x7k2 roster dismiss', 't-x7k2 roster assign', 't-x7k2 roster close']);
  });
});

describe('入口の検査: 自分が送った物は、未読に数えない（台帳 #97・#100）', () => {
  // 自分の箱（配りの口の、自分の受け手の名）には、自分宛ての物しか入らない。
  test('メンバー: 自分が送ってまだ届いていない物では止まらない。相手からの未読では、今のとおり止まる', async () => {
    const w = await started();
    w.hold('tpm');
    await askTpm(w.se, { text: '1 通目', waitingFor: 'a' });
    expect(w.posted('tpm')).toHaveLength(1);
    expect((await reportMerged(w.se, { pr: PR, note: '入れた' }))[0]).toMatch(/^送った: 【merged】/);
    await w.release('file:tpm');
    w.hold('file:1');
    await notify(w.tpm, 't-x7k2', { text: '待つこと' });
    await expect(askTpm(w.se, { text: '2 通目', waitingFor: 'a' })).rejects.toThrow(/まだ読んでいないメッセージが 1 件あります[\s\S]*【notify】待つこと/);
  });
});
