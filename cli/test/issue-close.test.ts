// 課題を閉じるのが落ちた時（t-k8jn）: roster report end は止まらずに【end】を送り、本文に閉じられなかった訳と打ち直し方を載せる。
// 打ち直しは roster issue close（TPM メンバー）。Jira・GitHub は偽の acli・gh で答え、本物は替えない。
import { describe, expect, test } from 'vitest';
import { issueClose } from '../src/commands/issue.ts';
import { dismiss, reportEnd } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { WAIT_CLOSE } from '../src/protocol.ts';
import type { TrackerWrite } from '../src/tracker/recorded.ts';
import { BRIEF, finish, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const OUT = 'http://127.0.0.1:8801/p/t-x7k2/result-1.html';
const CLOSE_AI8 = 'acli jira workitem transition --key AI-8 --status 完了 --yes';

/** 課題 issue のメンバーを起こし、【done】の後に【dismiss】を受けた所。 */
async function dismissed(config: Record<string, unknown>, issue: string): Promise<World & { se: ReturnType<World['role']> }> {
  const w = world(config);
  await hello(w.tpm, TPM);
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, issue, noIssueCopy: '試験' });
  await finish(w, 't-x7k2', 'file:1');
  await dismiss(w.tpm, 't-x7k2', { handover: false });
  return { ...w, se: w.role('t-x7k2', 'file:1') };
}

const endsTo = (w: World): string[] => w.posted('tpm').map(m => m.text).filter(t => t.startsWith('【end】'));
const closes = (w: World): TrackerWrite[] => w.tpm.state.lines<TrackerWrite>('tracker.jsonl').filter(l => l.op === 'close');
/** 【end】の結果のコメント（前の【done】の記録も種類は 結果 なので、1 件目を除く）。 */
const results = (w: World): TrackerWrite[] => w.tpm.state.lines<TrackerWrite>('tracker.jsonl').filter(l => l.op === 'comment' && l.kind === '結果').slice(1);

describe('roster report end で課題を閉じるのが落ちた時', () => {
  test('止まらずに【end】を送り、本文に訳と打ち直し方を載せる。結果のコメントは 1 件だけ', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    w.answers.set(CLOSE_AI8, { status: 1, stdout: '', stderr: 'unauthorized:\n please log in\n' });
    const out = await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' });

    const why = `acli jira workitem transition --key AI-8 --status 完了 --yes が失敗しました（1）: unauthorized: please log in`;
    expect(out).toContain(`課題を閉じられませんでした: AI-8（${why}）。【end】に載せたので、TPM メンバーが打ち直す（自分では打ち直さない）`);
    expect(endsTo(w)).toEqual([`【end】成果: ${OUT}／merge した PR: なし／消した worktree: なし／残っている物: なし／課題を閉じられなかった: AI-8（${why}）。認証を acli jira auth status で確かめ、切れていれば HUMAN に login を頼み、roster issue close AI-8 で打ち直す`]);
    expect(out.at(-1)).toBe(`状態: ${WAIT_CLOSE}（居場所は自分で閉じない）`);
    // 結果のコメントは 1 度だけ書き、閉じられなかった事は tracker.jsonl に残る
    expect(results(w)).toHaveLength(1);
    expect(closes(w)).toMatchObject([{ issue: 'AI-8', by: 't-x7k2', ok: false }]);
  });

  test('閉じられなかった【end】の後の 2 度目（30 秒の内）は、本文の後ろが違っても止まり、コメントも書かない', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    w.answers.set(CLOSE_AI8, { status: 1, stdout: '', stderr: 'unauthorized' });
    await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' });
    await expect(reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' })).rejects.toThrow(/同じ【end】を、.* にもう送っています/);
    expect(endsTo(w)).toHaveLength(1);
    expect(results(w)).toHaveLength(1);
  });

  test('道具の誤りが長くても、訳を切って【end】を送る（全文は tracker.jsonl に残る）', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    const page = `<html>${'x'.repeat(20000)}</html>`;
    w.answers.set(CLOSE_AI8, { status: 1, stdout: '', stderr: page });
    await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' });
    const [end] = endsTo(w);
    expect(end).toMatch(/…（全文は tracker\.jsonl の error））。認証を acli jira auth status で確かめ/);
    expect((end ?? '').length).toBeLessThan(1000);
    expect(closes(w)[0]?.error).toContain(page);
  });

  test('もう済んだ課題は替えずに、そう出す（本文には何も足さない）', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    w.answers.set('acli jira workitem view AI-8 --fields status --json', { status: 0, stdout: JSON.stringify({ fields: { status: { name: '完了', statusCategory: { key: 'done' } } } }), stderr: '' });
    expect(await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' })).toContain('課題はもう済んでいた: AI-8（完了。替えていない）');
    expect(endsTo(w)).toEqual([`【end】成果: ${OUT}／merge した PR: なし／消した worktree: なし／残っている物: なし`]);
    expect(w.calls.some(c => c.args[2] === 'transition')).toBe(false);
    expect(closes(w)).toEqual([]);
  });

  test('閉じられた時は、今までどおり本文に何も足さない', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    expect(await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' })).toContain('課題を閉じた: AI-8');
    expect(endsTo(w)).toEqual([`【end】成果: ${OUT}／merge した PR: なし／消した worktree: なし／残っている物: なし`]);
    expect(closes(w)).toMatchObject([{ issue: 'AI-8', ok: true }]);
  });

  test('GitHub の Issue でも、gh の認証の確かめ方を載せる', async () => {
    const w = await dismissed({ tracker: 'github' }, 'gh-12');
    w.answers.set('gh issue view 12 --json state -R example-user/project', { status: 0, stdout: JSON.stringify({ state: 'OPEN' }), stderr: '' });
    w.answers.set('gh issue close 12 --reason completed -R example-user/project', { status: 1, stdout: '', stderr: 'HTTP 401: Bad credentials' });
    await reportEnd(w.se, { prs: [], removed: [], left: 'なし' });
    expect(endsTo(w)[0]).toMatch(/／課題を閉じられなかった: gh-12（gh issue close 12 --reason completed が失敗しました（1）: HTTP 401: Bad credentials）。認証を gh auth status で確かめ、.*roster issue close gh-12 で打ち直す$/);
  });
});

describe('roster issue close（TPM メンバーの打ち直し）', () => {
  test('名指した課題を閉じて 1 行ずつ出し、tracker.jsonl に TPM メンバーの手として残す', async () => {
    const w = world({ tracker: 'jira' });
    await hello(w.tpm, TPM);
    w.answers.set('acli jira workitem transition --key AI-9 --status 完了 --yes', { status: 1, stdout: '', stderr: 'no transition' });
    expect(await issueClose(w.tpm, ['AI-8', 'AI-9'])).toEqual([
      '課題を閉じた: AI-8',
      '課題を閉じられませんでした: AI-9（acli jira workitem transition --key AI-9 --status 完了 --yes が失敗しました（1）: no transition）。認証を acli jira auth status で確かめ、切れていれば HUMAN に login を頼み、roster issue close AI-9 で打ち直す（遷移が無いと出たら、HUMAN に課題管理の画面で済みにしてもらう）',
    ]);
    expect(closes(w)).toMatchObject([{ issue: 'AI-8', by: 'tpm', ok: true }, { issue: 'AI-9', by: 'tpm', ok: false }]);
  });

  test('Key が無い・記録の先が無い課題は止まる。メンバーの居場所からは打てない', async () => {
    const w = await dismissed({ tracker: 'jira' }, 'AI-8');
    const before = w.calls.length;
    await expect(issueClose(w.tpm, [])).rejects.toThrow(/課題の Key を 1 つ以上/);
    await expect(issueClose(w.tpm, ['AI-8', 'gh-12'])).rejects.toThrow(/記録の先（設定の tracker）が無い課題です: gh-12/);
    await expect(issueClose(w.se, ['AI-8'])).rejects.toThrow(/TPM メンバーの命令です/);
    expect(w.calls.slice(before).filter(c => c.cmd === 'acli')).toEqual([]);
  });
});

describe('ローカルの課題（道具 local。t-ga44）', () => {
  /** ローカルの課題 local-1 を振り、【done】の後に【dismiss】を受けた所。 */
  async function localDismissed(handover = false): Promise<World & { se: ReturnType<World['role']> }> {
    const w = world();
    await hello(w.tpm, TPM);
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 });
    await finish(w, 'local-1', 'file:1');
    await dismiss(w.tpm, 'local-1', { handover });
    return { ...w, se: w.role('local-1', 'file:1') };
  }

  test('roster report end は、記録（コメント）を書かずにローカルの課題を済みにする', async () => {
    const w = await localDismissed();
    const out = await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' });
    expect(out).toContain('課題を閉じた: local-1');
    expect(out.some(l => l.startsWith('記録を書いた'))).toBe(false);
    expect(endsTo(w)).toEqual([`【end】成果: ${OUT}／merge した PR: なし／消した worktree: なし／残っている物: なし`]);
    expect(w.localIssues.issues[0]).toMatchObject({ status: 'done', updatedBy: 'local-1' });
    // 書かない記録は tracker.jsonl にも残さない（進行中にした start と、済みにした close だけ）
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl').map(l => l.op)).toEqual(['start', 'close']);
    expect(w.calls.filter(c => c.cmd === 'acli' || c.cmd === 'gh')).toEqual([]);
  });

  test('交代の【dismiss】では閉じない', async () => {
    const w = await localDismissed(true);
    expect(await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' })).toContain('課題は閉じない: local-1（メンバーの交代。次のメンバーが引き継ぐ）');
    expect(w.localIssues.issues[0]?.status).toBe('in_progress');
  });

  test('local-issues が応えない時も【end】を送り、本文に local-issues の確かめ方を載せる', async () => {
    const w = await localDismissed();
    w.localIssues.down = true;
    await reportEnd(w.se, { url: OUT, prs: [], removed: [], left: 'なし' });
    expect(endsTo(w)[0]).toMatch(/／課題を閉じられなかった: local-1（local-issues（.*）が応えません.*）。local-issues が動いているかを roster task show local-1 で確かめ、止まっていれば roster ask tpm で頼み、roster issue close local-1 で打ち直す$/);
    expect(closes(w)).toMatchObject([{ issue: 'local-1', by: 'local-1', ok: false }]);
  });

  test('roster issue close はローカルの課題も閉じる（もう済んでいれば替えない）', async () => {
    const w = world();
    w.localIssues.add({ title: '作り物のローカルの課題', status: 'in_progress' });
    w.localIssues.add({ title: '作り物の済んだ課題', status: 'done' });
    expect(await issueClose(w.tpm, ['local-1', 'LOCAL-2'])).toEqual(['課題を閉じた: local-1', '課題はもう済んでいた: LOCAL-2（済み。替えていない）']);
    expect(w.localIssues.issues.map(i => i.status)).toEqual(['done', 'done']);
  });
});
