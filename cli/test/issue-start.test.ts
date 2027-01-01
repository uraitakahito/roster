// 課題を進行中にする（t-urb8）: roster assign が、名乗りを受けた時と続きの【brief】の時に、To Do の課題を進行中にする。
// 揃えと打ち直しは roster issue start（TPM メンバー）。Jira の状態は偽の acli で答え、本物は替えない。
import { describe, expect, test } from 'vitest';
import { issueStart, issueView, startIssue } from '../src/commands/issue.ts';
import { requireRole, writeRole } from '../src/roster.ts';
import { dismiss } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { ExecResult } from '../src/exec.ts';
import type { TrackerWrite } from '../src/tracker/recorded.ts';
import { BRIEF, finish, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, noIssueCopy: '試験' } as const;
const B2 = 'http://127.0.0.1:8801/p/AI-8/brief-2.html';

/** acli が返す課題の状態。 */
const status = (name: string, category: string): ExecResult =>
  ({ status: 0, stdout: JSON.stringify({ key: 'X', fields: { status: { name, statusCategory: { key: category } } } }), stderr: '' });

/** 偽の acli に、課題の状態を答えさせる。 */
function answerStatus(w: World, key: string, answer: ExecResult): void {
  w.answers.set(`acli jira workitem view ${key} --fields status --json`, answer);
}

/** 打たれた acli の命令（view・transition）と Key。 */
const acli = (w: World): string[][] => w.calls.filter(c => c.cmd === 'acli').map(c => [c.args[2] ?? '', c.args[3] === '--key' ? c.args[4] ?? '' : c.args[3] ?? '']);

/** Jira を宣言した世界で、TPM メンバーが名乗った所。 */
async function jiraWorld(): Promise<World> {
  const w = world({ tracker: 'jira' });
  await hello(w.tpm, TPM);
  return w;
}

describe('roster assign が課題を進行中にする', () => {
  test('新しく起こしたメンバーの課題が To Do なら、進行中にして 1 行を出す', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    const out = await assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8' });
    expect(out.at(-1)).toBe('課題を進行中にした: AI-8（To Do → 進行中）');
    expect(acli(w)).toEqual([['view', 'AI-8'], ['transition', 'AI-8']]);
    expect(w.calls.find(c => c.args[2] === 'transition')?.args).toEqual(['jira', 'workitem', 'transition', '--key', 'AI-8', '--status', '進行中', '--yes']);
    // 替えた事を tracker.jsonl に残す
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl')).toMatchObject([{ issue: 'AI-8', op: 'start', ok: true }]);
  });

  test('未着手（HEPTASCOPE の始めの名）も、状態の種類で決めるので進行中にする', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'HEXASCOPE-4', status('未着手', 'new'));
    expect((await assign(w.tpm, 'HEXASCOPE-4', { ...SE, issue: 'HEXASCOPE-4' })).at(-1)).toBe('課題を進行中にした: HEXASCOPE-4（未着手 → 進行中）');
  });

  test('名乗るまで待ったメンバーは、名乗った後に進行中にする', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    let n = 0;
    const tpm = {
      ...w.tpm,
      sleep: async () => {
        n += 1;
        // 名乗る前に、まだ替えていない
        expect(acli(w).filter(([op]) => op === 'transition')).toEqual([]);
        if (n === 2) await hello(w.role('AI-8', 'file:1'));
      },
    };
    const out = await assign(tpm, 'AI-8', { ...SE, issue: 'AI-8', wait: 90 });
    expect(out.slice(-2)).toEqual(['名乗った（roster hello が来た）', '課題を進行中にした: AI-8（To Do → 進行中）']);
  });

  test('名乗らずに止まったメンバーの課題は替えない', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    await expect(assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8', wait: 4 })).rejects.toThrow(/名乗りません/);
    expect(acli(w)).toEqual([]);
  });

  test('続きの【brief】でも、To Do のままなら進行中にする。もう進行中なら何も出さない', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    await assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8', noIssueCopy: '試験' });
    await hello(w.role('AI-8', 'file:1'));
    // 入れる前から To Do のまま進んでいる課題の形
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    expect((await assign(w.tpm, 'AI-8', { role: 'software-engineer', brief: B2, wait: 0, after: true, noIssueCopy: '試験' })).at(-1)).toBe('課題を進行中にした: AI-8（To Do → 進行中）');
    answerStatus(w, 'AI-8', status('進行中', 'indeterminate'));
    const B3 = B2.replace('brief-2', 'brief-3');
    const out = await assign(w.tpm, 'AI-8', { role: 'software-engineer', brief: B3, wait: 0, after: true, noIssueCopy: '試験' });
    expect(out).toEqual(['送った: 【brief】→ file:1（相手の手が空いた時に届く。送り直さない）']);
    // 替えなかった start は tracker.jsonl に残さない
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl').filter(l => l.op === 'start')).toHaveLength(2);
  });

  test('済んだ課題は開け直さず、そう出す', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('完了', 'done'));
    expect((await assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8' })).at(-1)).toBe('課題の状態は替えていない: AI-8（完了。済んだ課題に依頼書を送った。開け直すなら Jira の画面で）');
    expect(acli(w)).toEqual([['view', 'AI-8']]);
  });

  test('acli が落ちてもメンバーは起き、打ち直し方を 1 行で出す', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', { status: 1, stdout: '', stderr: 'unauthorized:\n please log in\n' });
    const out = await assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8' });
    expect(out[0]).toMatch(/^起こした: SWE AI-8/);
    expect(out.at(-1)).toBe('課題を進行中にできませんでした: AI-8（acli jira workitem view AI-8 --fields status --json が失敗しました（1）: unauthorized: please log in）。認証を acli jira auth status で確かめ、切れていれば HUMAN に login を頼み、roster issue start AI-8 で打ち直してください');
  });

  test('遷移が無い（transition が落ちる）時も、メンバーは起きて 1 行を出し、失敗を tracker.jsonl に残す', async () => {
    const w = await jiraWorld();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    w.answers.set('acli jira workitem transition --key AI-8 --status 進行中 --yes', { status: 1, stdout: '', stderr: 'no transition' });
    expect((await assign(w.tpm, 'AI-8', { ...SE, issue: 'AI-8' })).at(-1)).toMatch(/^課題を進行中にできませんでした: AI-8（.*no transition）/);
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl')).toMatchObject([{ issue: 'AI-8', op: 'start', ok: false }]);
  });

  test('課題の無いメンバー（t- の Key）と GitHub の Issue は、何も打たない', async () => {
    const w = await jiraWorld();
    await assign(w.tpm, 't-x7k2', { ...SE });
    expect(acli(w)).toEqual([]);
    const gh = world({ tracker: 'github' });
    await hello(gh.tpm, TPM);
    const out = await assign(gh.tpm, 'gh-12', { ...SE, issue: 'gh-12' });
    expect(out.some(l => l.includes('進行中'))).toBe(false);
    expect(gh.calls.filter(c => c.cmd === 'gh')).toEqual([]);
  });
});

describe('roster issue start', () => {
  /** AI-8 と AI-9 のメンバーが動き、AI-7 のメンバーは【dismiss】を受けた世界。名簿の状態だけを見るので、Jira の答えは後で決める。 */
  async function withMembers(): Promise<World> {
    const w = await jiraWorld();
    for (const [key, address] of [['AI-7', 'file:1'], ['AI-8', 'file:2'], ['AI-9', 'file:3']] as const) {
      answerStatus(w, key, status('進行中', 'indeterminate'));
      await assign(w.tpm, key, { ...SE, issue: key });
      await finish(w, key, address);
    }
    await dismiss(w.tpm, 'AI-7', { handover: false });
    w.calls.length = 0;
    return w;
  }

  test('--dry-run は状態を読むだけで替えない', async () => {
    const w = await withMembers();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    answerStatus(w, 'AI-9', status('完了', 'done'));
    expect(await issueStart(w.tpm, ['AI-8', 'AI-9'], { dryRun: true })).toEqual(['替える: AI-8（To Do）', '替えない: AI-9（完了・済み）', '（--dry-run: 状態は替えていない）']);
    expect(acli(w)).toEqual([['view', 'AI-8'], ['view', 'AI-9']]);
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl').filter(l => l.op === 'start')).toEqual([]);
  });

  test('--active は、【dismiss】を受けていないメンバーの課題を全て見る', async () => {
    const w = await withMembers();
    answerStatus(w, 'AI-8', status('To Do', 'new'));
    answerStatus(w, 'AI-9', status('進行中', 'indeterminate'));
    expect(await issueStart(w.tpm, [], { active: true })).toEqual(['課題を進行中にした: AI-8（To Do → 進行中）', '替えない: AI-9（進行中・もう進行中）']);
    expect(acli(w)).toEqual([['view', 'AI-8'], ['transition', 'AI-8'], ['view', 'AI-9']]);
  });

  test('--active で記録の先の外の課題は、見なかったと 1 行で出す', async () => {
    const w = await withMembers();
    writeRole(w.tpm, { ...requireRole(w.tpm, 'AI-9'), key: 't-ab12', issue: 'gh-12' });
    answerStatus(w, 'AI-8', status('進行中', 'indeterminate'));
    answerStatus(w, 'AI-9', status('進行中', 'indeterminate'));
    expect(await issueStart(w.tpm, [], { active: true })).toEqual(['替えない: AI-8（進行中・もう進行中）', '替えない: AI-9（進行中・もう進行中）', '見ない: gh-12（記録の先（設定の tracker）が無い）']);
  });

  test('名指した課題の失敗は 1 行にし、ほかの課題は続ける', async () => {
    const w = await withMembers();
    answerStatus(w, 'AI-8', { status: 1, stdout: '', stderr: 'boom' });
    answerStatus(w, 'AI-9', status('To Do', 'new'));
    const out = await issueStart(w.tpm, ['AI-8', 'AI-9'], {});
    expect(out[0]).toMatch(/^課題を進行中にできませんでした: AI-8（.*boom）/);
    expect(out[1]).toBe('課題を進行中にした: AI-9（To Do → 進行中）');
  });

  test('Key と --active を一緒に・どちらも無い・記録の先が無い課題は止まる。メンバーの居場所からは打てない', async () => {
    const w = await withMembers();
    await expect(issueStart(w.tpm, ['AI-8'], { active: true })).rejects.toThrow(/どちらか 1 つ/);
    await expect(issueStart(w.tpm, [], {})).rejects.toThrow(/--active を付けて/);
    await expect(issueStart(w.tpm, ['gh-12'], {})).rejects.toThrow(/記録の先（設定の tracker）が無い課題です: gh-12/);
    await expect(issueStart(w.role('AI-8', 'file:2'), ['AI-8'], {})).rejects.toThrow(/TPM メンバーの命令です/);
    expect(acli(w)).toEqual([]);
  });
});

describe('認証の手がかり', () => {
  test('設定に jira がある project でも、Jira の Key の誤りには acli の認証を勧める', async () => {
    const w = await jiraWorld();
    w.answers.set('acli jira workitem view AI-8 --fields summary,status,description,comment --json', { status: 1, stdout: '', stderr: 'unauthorized' });
    await expect(issueView(w.tpm, 'AI-8')).rejects.toThrow(/acli jira auth status/);
  });
});

describe('設定の誤り', () => {
  test('github の設定が 2 つ以上で gh- の Key が決まらない時も、投げずに 1 行にする', async () => {
    const w = world({}, {}, { api: { tracker: 'github' }, web: { tracker: 'github' } });
    expect((await startIssue(w.tpm, 'gh-12'))[0]).toMatch(/^課題を進行中にできませんでした: gh-12（gh-12 がどの repo の Issue かが決まりません/);
  });
});

describe('ローカルの課題（道具 local。t-ga44）', () => {
  test('roster issue start は todo のローカルの課題だけを進行中にし、tracker.jsonl に残す。進行中・待ち・済みは替えない', async () => {
    const w = world();
    await hello(w.tpm, TPM);
    w.localIssues.add({ title: '作り物の未着手' });
    w.localIssues.add({ title: '作り物の待ち', status: 'waiting' });
    w.localIssues.add({ title: '作り物の済み', status: 'done' });
    expect(await issueStart(w.tpm, ['local-1', 'local-2', 'local-3'], { dryRun: true })).toEqual(['替える: local-1（未着手）', '替えない: local-2（待ち・もう進行中）', '替えない: local-3（済み・済み）', '（--dry-run: 状態は替えていない）']);
    expect(w.localIssues.issues[0]?.status).toBe('todo');
    expect(await issueStart(w.tpm, ['local-1'], {})).toEqual(['課題を進行中にした: local-1（未着手 → 進行中）']);
    expect(w.localIssues.issues[0]?.status).toBe('in_progress');
    expect(w.tpm.state.lines<TrackerWrite>('tracker.jsonl')).toMatchObject([{ issue: 'local-1', op: 'start', ok: true }]);
    expect(w.calls.filter(c => c.cmd === 'acli')).toEqual([]);
  });

  test('local-issues が応えない時は投げずに 1 行にし、acli でなく local-issues の確かめ方を添える', async () => {
    const w = world();
    w.localIssues.down = true;
    expect((await startIssue(w.tpm, 'local-1'))[0]).toMatch(/^課題を進行中にできませんでした: local-1（local-issues（.*）が応えません.*）。local-issues が動いているかを roster task show local-1 で確かめ、止まっていれば roster ask tpm で頼み、roster issue start local-1 で打ち直してください$/);
  });
});
