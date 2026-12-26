// Codex CLI で動くメンバーは、囲いの中から Jira の道具（acli）を呼ばない（t-7ww4。tracker/outside.ts）:
// 課題は、頼む側が置いた写しで読む。判定の記録「レビュー」は書かず、頼んだメンバーの次の記録に行が載る。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { issueView } from '../src/commands/issue.ts';
import { record, reportDone } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { askReview, reportReview } from '../src/commands/staff.ts';
import { markCodexHook } from '../src/codex.ts';
import { assign } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { readReviews } from '../src/reviews.ts';
import { requireRole, writeRole } from '../src/roster.ts';
import type { Note, Tracker } from '../src/tracker/types.ts';
import { BRIEF, staffRoot, world, type World } from './helpers.ts';
import { deadUrl } from './next-fake.ts';
import { localIssuesClient } from '../src/local-issues.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const VIEW = 'acli jira workitem view AI-8 --fields summary,status,description,comment --json';

/** acli の view の答え。 */
const jira = (title: string): { status: number, stdout: string, stderr: string } => ({
  status: 0,
  stdout: JSON.stringify({ key: 'AI-8', fields: { summary: title, status: { name: '進行中' }, description: null, comment: { comments: [] } } }),
  stderr: '',
});

interface Asked extends World { se: Context, staff: Context, put: (ctx: Context, kind: string) => Promise<string>, acli: () => string[] }

/**
 * AI-8（Jira の課題）の Software Engineer メンバー（file:1）が計画のレビューを頼み、起きたレビューのメンバー（file:2）が名乗った世界。
 * cli が codex なら、レビューのメンバーの名簿の行は Codex CLI、その周りは Codex CLI の中（CODEX_THREAD_ID）。
 */
async function asked(cli: 'codex' | 'claude'): Promise<Asked> {
  const w = world({ tracker: 'jira' });
  w.answers.set(VIEW, jira('初めの題'));
  const tpm = { ...w.tpm, root: staffRoot() };
  await hello(tpm, TPM);
  await assign(tpm, 'AI-8', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, issue: 'AI-8' });
  const se = { ...w.role('AI-8', 'file:1', { ROSTER_ROLE: 'software-engineer' }), root: staffRoot() };
  await hello(se);
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-codex-jira-'))), 'p.html');
  writeFileSync(html, '<title>試し</title>');
  const put = async (ctx: Context, kind: string): Promise<string> => (await pagePut(ctx, html, { kind })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
  await askReview(se, { url: await put(se, 'plan'), wait: 0 });
  if (cli === 'codex') writeRole(tpm, { ...requireRole(tpm, 'AI-8.staff'), cli: 'codex' });
  const staff = w.role('AI-8.staff', 'file:2', { ROSTER_ROLE: 'staff-engineer', ...(cli === 'codex' ? { CODEX_THREAD_ID: 'thread-1' } : {}) });
  // Codex CLI のメンバーは、guard の hook が動いた印が無いと名乗れない。
  if (cli === 'codex') markCodexHook(staff.state, 'thread-1', '2026-11-20T12:00:00.000Z');
  await hello(staff);
  const acli = (): string[] => w.calls.filter(c => c.cmd === 'acli').map(c => c.args.join(' '));
  return { ...w, tpm, se, staff, put, acli };
}

/** 書かれた記録を覚える、偽の課題管理。 */
function capture(): { tracker: Tracker, notes: Note[] } {
  const notes: Note[] = [];
  const tracker: Tracker = {
    owns: () => true,
    view: () => {
      throw new Error('読まない');
    },
    comment: (_key, note) => void notes.push(note),
    start: () => ({ from: '', changed: false }),
    close: () => ({ from: '', changed: false }),
  };
  return { tracker, notes };
}

describe('Codex CLI で動くメンバーが課題を読む（roster issue view）', () => {
  test('acli を呼ばず、頼む側が置いた写しと、読んだ時刻を出す', async () => {
    const w = await asked('codex');
    const before = w.acli().length;
    const out = issueView(w.staff, 'AI-8');
    expect(out[0]).toMatch(/^写し: 2026-11-20T12:00:00\.000Z に読んだ物（今の中身ではない/);
    expect(out).toContain('題: 初めの題');
    expect(w.acli()).toHaveLength(before);
  });

  test('写しの無い Key は、acli を呼ばずに止まり、認証の案内を出さない', async () => {
    const w = await asked('codex');
    const before = w.acli().length;
    const run = (): string[] => issueView(w.staff, 'AI-99');
    expect(run).toThrow(/AI-99 の課題の写しがありません/);
    expect(run).not.toThrow(/acli jira auth status/);
    expect(w.acli()).toHaveLength(before);
  });

  test('Claude Code で動くメンバーは、今までどおり acli で読む', async () => {
    const w = await asked('claude');
    const before = w.acli().length;
    const out = issueView(w.staff, 'AI-8');
    expect(out[0]).toBe('課題: AI-8（Jira）');
    expect(w.acli().slice(before)).toEqual([VIEW.slice('acli '.length)]);
  });
});

describe('頼みのたびに、写しを置き直す（roster ask review）', () => {
  test('レビューのメンバーが Codex なら、見直しの頼みで課題を読み直す', async () => {
    const w = await asked('codex');
    w.answers.set(VIEW, jira('直した題'));
    const out = await askReview(w.se, { url: await w.put(w.se, 'plan'), wait: 0 });
    expect(out.join('\n')).toMatch(/課題の写しを置き直した: .*\/AI-8\/issue-\d+\.html/);
    expect(issueView(w.staff, 'AI-8')).toContain('題: 直した題');
    expect(requireRole(w.tpm, 'AI-8.staff').issuePage).toMatch(/issue-\d+\.html$/);
  });

  test('課題が読めなくても頼みは通り、前の写しが残る', async () => {
    const w = await asked('codex');
    w.answers.set(VIEW, { status: 1, stdout: '', stderr: 'unauthorized' });
    const plan = await w.put(w.se, 'plan');
    const out = await askReview(w.se, { url: plan, wait: 0 });
    expect(out.join('\n')).toMatch(/課題の写しを新しくできなかった（.*unauthorized.*）。前の写しのまま頼んだ/);
    expect(w.posted('file:2').at(-1)?.text).toContain('【ask-review】');
    expect(readReviews(w.tpm).some(r => r.url === plan)).toBe(true);
    expect(issueView(w.staff, 'AI-8')).toContain('題: 初めの題');
  });

  test('acli の出力が JSON でなくても頼みは通り、前の写しが残る', async () => {
    const w = await asked('codex');
    w.answers.set(VIEW, { status: 0, stdout: '<html>壊れた答え</html>', stderr: '' });
    const plan = await w.put(w.se, 'plan');
    const out = await askReview(w.se, { url: plan, wait: 0 });
    expect(out.join('\n')).toMatch(/課題の写しを新しくできなかった（.+）。前の写しのまま頼んだ/);
    expect(w.posted('file:2').at(-1)?.text).toContain('【ask-review】');
    expect(readReviews(w.tpm).find(r => r.url === plan)?.brief).toBeDefined();
    expect(issueView(w.staff, 'AI-8')).toContain('題: 初めの題');
  });

  test('道具が別の Key を返しても（課題を移した）、頼んだ Key で読める', async () => {
    const w = await asked('codex');
    const moved = jira('移した題');
    w.answers.set(VIEW, { ...moved, stdout: moved.stdout.replace('"AI-8"', '"NEW-3"') });
    await askReview(w.se, { url: await w.put(w.se, 'plan'), wait: 0 });
    expect(issueView(w.staff, 'AI-8')).toContain('題: 移した題');
  });

  test('レビューのメンバーが Claude Code なら、読み直さない', async () => {
    const w = await asked('claude');
    const before = w.acli().length;
    const out = await askReview(w.se, { url: await w.put(w.se, 'plan'), wait: 0 });
    expect(out.join('\n')).not.toContain('課題の写し');
    expect(w.acli()).toHaveLength(before);
  });
});

describe('Codex CLI で動くメンバーが判定を返す（roster report review）', () => {
  test('acli を呼ばずに判定を送り、頼みに「次の記録に載せる」印を付ける', async () => {
    const w = await asked('codex');
    const before = w.acli().length;
    const page = await w.put(w.staff, 'review');
    const out = await reportReview(w.staff, { url: page, verdict: 'concerns', summary: '気になる' });
    expect(out[0]).toMatch(/^Jira の記録: 頼んだメンバーの次の記録に、判定とレビューのページの行が載る（AI-8。/);
    expect(out[1]).toContain('送った: 【review】');
    expect(w.acli()).toHaveLength(before);
    expect(w.posted('file:1').at(-1)?.text).toContain('判定: Concerns');
    expect(readReviews(w.tpm)[0]).toMatchObject({ verdict: 'concerns', page, carry: 'AI-8' });
    expect(w.tpm.state.lines<{ kind?: string }>('tracker.jsonl').filter(l => l.kind === 'レビュー')).toHaveLength(0);
  });

  test('判定を送れなければ、印は残らない', async () => {
    const w = await asked('codex');
    w.wire.stop('file:1');
    await expect(reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' })).rejects.toThrow('送っていません');
    expect(readReviews(w.tpm)[0]?.carry).toBeUndefined();
    expect(readReviews(w.tpm)[0]?.verdict).toBeUndefined();
  });

  test('Claude Code で動くメンバーは、今までどおり記録「レビュー」を書き、印を付けない', async () => {
    const w = await asked('claude');
    const out = await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    expect(out[0]).toBe('記録を書いた: AI-8【レビュー】');
    expect(readReviews(w.tpm)[0]?.carry).toBeUndefined();
  });
});

describe('頼んだメンバーの次の記録に、判定の行が載る', () => {
  test('次の記録 1 件にだけ載り、その次には載らない', async () => {
    const w = await asked('codex');
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'approve', summary: 'よい' });
    const { tracker, notes } = capture();
    const se = { ...w.se, tracker };
    const done = { kind: 'plan' as const, summary: '計画', remaining: 'なし', decisions: 'なし', points: [] as string[] };
    const out = await reportDone(se, { ...done, url: await w.put(se, 'plan') });
    expect(out.join('\n')).toContain('記録を書いた: AI-8【計画】（レビューの判定 1 件を載せた）');
    expect(notes).toHaveLength(1);
    expect(notes[0]?.links.at(-1)).toEqual({ label: 'レビュー（Approved）', url: page });
    expect(readReviews(w.tpm)[0]?.carry).toBeUndefined();
    await assign({ ...w.tpm }, 'AI-8', { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, issue: 'AI-8' });
    await reportDone(se, { ...done, kind: 'result' as const, url: await w.put(se, 'result') });
    expect(notes).toHaveLength(2);
    expect(notes[1]?.links.some(l => l.label.startsWith('レビュー（'))).toBe(false);
  });

  test('記録が落ちたら印は残り、次の記録に載る', async () => {
    const w = await asked('codex');
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'reject', summary: '直す' });
    const { tracker, notes } = capture();
    const failing: Tracker = { ...tracker, comment: () => {
      throw new Error('acli が落ちた');
    } };
    const done = { kind: 'plan' as const, summary: '計画', remaining: 'なし', decisions: 'なし', points: [] as string[] };
    const url = await w.put(w.se, 'plan');
    await expect(reportDone({ ...w.se, tracker: failing }, { ...done, url })).rejects.toThrow('acli が落ちた');
    expect(readReviews(w.tpm)[0]?.carry).toBe('AI-8');
    await reportDone({ ...w.se, tracker }, { ...done, url });
    expect(notes[0]?.links.at(-1)).toEqual({ label: 'レビュー（Needs changes）', url: page });
  });

  test('TPM メンバーの「決定」と、別の課題への記録には載せず、印も消さない。頼んだメンバーの次の「確認」で初めて載る', async () => {
    const w = await asked('codex');
    const page = await w.put(w.staff, 'review');
    await reportReview(w.staff, { url: page, verdict: 'approve', summary: 'よい' });
    const { tracker, notes } = capture();
    const role = requireRole(w.tpm, 'AI-8');
    // TPM メンバーの「決定」は、受け手の名簿の行で書く。
    await record({ ...w.tpm, tracker }, role, { kind: '決定', role: 'TPM', summary: '決めた', links: [], points: [] });
    // 同じメンバーが、別の課題に書く記録。
    await record({ ...w.se, tracker }, { ...role, issue: 'AI-9' }, { kind: '結果', role: 'Software Engineer', summary: '別の課題', links: [], points: [] });
    expect(notes.flatMap(n => n.links)).toEqual([]);
    expect(readReviews(w.tpm)[0]?.carry).toBe('AI-8');
    const out = await record({ ...w.se, tracker }, role, { kind: '確認', role: 'Software Engineer', summary: '聞く', links: [], points: [] });
    expect(out).toEqual(['記録を書いた: AI-8【確認】（レビューの判定 1 件を載せた）']);
    expect(notes.at(-1)?.links).toEqual([{ label: 'レビュー（Approved）', url: page }]);
    expect(readReviews(w.tpm)[0]?.carry).toBeUndefined();
  });

  test('載せた後に印を消せなくても、命令は止まらず、1 行出す', async () => {
    const w = await asked('codex');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    const { tracker, notes } = capture();
    const state = Object.assign(Object.create(w.se.state) as Context['state'], { write: () => {
      throw new Error('書けない');
    } });
    const out = await record({ ...w.se, tracker, state }, requireRole(w.tpm, 'AI-8'), { kind: '結果', role: 'Software Engineer', summary: '済んだ', links: [], points: [] });
    expect(notes).toHaveLength(1);
    expect(out[0]).toBe('記録を書いた: AI-8【結果】（レビューの判定 1 件を載せた）');
    expect(out[1]).toMatch(/^載せた印を消せなかった（頼み #1: 書けない）。同じ行が、次の記録にもう 1 度載る$/);
    expect(readReviews(w.tpm)[0]?.carry).toBe('AI-8');
  });

  test('Claude Code のレビューの判定は、載せない', async () => {
    const w = await asked('claude');
    await reportReview(w.staff, { url: await w.put(w.staff, 'review'), verdict: 'approve', summary: 'よい' });
    const { tracker, notes } = capture();
    await reportDone({ ...w.se, tracker }, { kind: 'plan', summary: '計画', remaining: 'なし', decisions: 'なし', points: [], url: await w.put(w.se, 'plan') });
    expect(notes[0]?.links.some(l => l.label.startsWith('レビュー（'))).toBe(false);
  });
});

describe('GitHub の Issue へ書く記録は、書く前にローカルの課題に照らす（t-24xf）', () => {
  /** origin を `https://github.com/<repo>.git` にした git の repo。 */
  const repo = (origin: string): string => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-record-repo-')));
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
    execFileSync('git', ['remote', 'add', 'origin', `https://github.com/${origin}.git`], { cwd: dir });
    return dir;
  };

  test('local-issues が応えなければ、書かずに止める。GitHub へ書かない道具（githubDir の無い物）は当てない', async () => {
    const w = await asked('claude');
    const role = requireRole(w.tpm, 'AI-8');
    const note: Note = { kind: '結果', role: 'Software Engineer', summary: '済んだ', links: [], points: [] };
    const { tracker, notes } = capture();
    const down = { ...w.se, env: { ...w.se.env, ROSTER_LOCAL_ISSUES_URL: await deadUrl() }, clients: { ...w.se.clients, localIssues: (u: string) => localIssuesClient(u) } };
    const github: Tracker = { ...tracker, githubDir: () => repo('example-org/r') };
    await expect(record({ ...down, tracker: github }, role, note)).rejects.toThrow(/が応えないので止めた.*課題の記録を書いていません/s);
    expect(notes).toHaveLength(0);
    // Jira（githubDir が無い）は、local-issues が応えなくても書く。
    expect(await record({ ...down, tracker }, role, note)).toEqual(['記録を書いた: AI-8【結果】']);
    expect(notes).toHaveLength(1);
    // 作り物の local-issues（当たらない）なら、GitHub へも書く。
    expect(await record({ ...w.se, tracker: github }, role, note)).toEqual(['記録を書いた: AI-8【結果】']);
    expect(notes).toHaveLength(2);
  });
});
