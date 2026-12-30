// 名指した PR が、打ったメンバーの物かを確かめる（t-6ruy）。番号の書き違いで、別の課題の PR にレビューを頼み・見張りを起こした台帳 #759・#808・#848・#849・#868 の形を止め、
// 正しく別の物を名指す形（repo のメンバー・作り直された Dependabot の PR・TPM メンバー・--not-mine）は止めない。
import { describe, expect, test } from 'vitest';
import { reportDocFix, reportMerged } from '../src/commands/messages.ts';
import { prMerge } from '../src/commands/pr.ts';
import { askReview } from '../src/commands/staff.ts';
import { watchMain, watchPr } from '../src/commands/watch.ts';
import type { Context } from '../src/context.ts';
import { assertOwnPr, judgeOwnPr, type OwnPrView, type PrActor } from '../src/own-pr.ts';
import type { RoleName } from '../src/protocol.ts';
import { readReviews } from '../src/reviews.ts';
import { writeRole } from '../src/roster.ts';
import { TpmError } from '../src/skill-sets.ts';
import { world, type World } from './helpers.ts';

const SE = (key: string): PrActor => ({ key, role: 'software-engineer' });
const pr = (number: number, headRefName: string, title = '', state = 'OPEN'): OwnPrView => ({ number, headRefName, title, state });
const repo = (name: string, number: number): { repo: string, number: number } => ({ repo: name, number });

describe('judgeOwnPr（台帳の取り違え）', () => {
  // 実の 5 件（12-03）: 名指した PR の head は、どれも別の課題の branch だった。
  test.each([
    ['#759 AI-59: artifact-shelf #3 の代わりに #2（t-kt48 の PR）', SE('AI-59'), repo('artifact-shelf', 2), pr(2, 't-kt48/docs-after-release', 'docs: release の後の手順（t-kt48）', 'MERGED')],
    ['#808 AI-59: roster #350 の代わりに #348（t-jdcu の PR）', SE('AI-59'), repo('roster', 348), pr(348, 't-jdcu/timeline-key', '', 'MERGED')],
    ['#848・#849 t-p39f: #362 の代わりに #357（AI-55 の merge 済みの PR）', SE('t-p39f'), repo('roster', 357), pr(357, 'ai-55/send', 'AI-55 段 9', 'MERGED')],
    ['#868 AI-47: #370 の代わりに #366（t-p39f の PR）', SE('AI-47'), repo('roster', 366), pr(366, 't-p39f/hexascope-0.14.0', 'hexascope を 0.14.0 に（t-p39f）', 'MERGED')],
  ] as [string, PrActor, { repo: string, number: number }, OwnPrView][])('%s は止める', (_name, actor, pull, view) => {
    expect(judgeOwnPr(actor, pull, view)).toMatch(/別の課題の PR/);
  });

  test('正しい PR（同じ 5 件の、本当に名指すはずだった物）は通す', () => {
    expect(judgeOwnPr(SE('AI-59'), repo('artifact-shelf', 3), pr(3, 'ai-59/tidy'))).toBeUndefined();
    expect(judgeOwnPr(SE('AI-59'), repo('roster', 350), pr(350, 'ai-59/versions'))).toBeUndefined();
    expect(judgeOwnPr(SE('t-p39f'), repo('roster', 362), pr(362, 't-p39f/usage-cost-parts'))).toBeUndefined();
    expect(judgeOwnPr(SE('AI-47'), repo('roster', 370), pr(370, 'ai-47/callboard-3.1.0'))).toBeUndefined();
  });

  test('branch の決まりから外れても、題に課題の Key があれば通す。Key の一部だけ当たる物（AI-4 と AI-47）は通さない', () => {
    expect(judgeOwnPr(SE('AI-47'), repo('r', 1), pr(1, 'fix-callboard', 'callboard を直す（AI-47）'))).toBeUndefined();
    expect(judgeOwnPr(SE('AI-4'), repo('r', 1), pr(1, 'ai-47/x', 'callboard を直す（AI-47）'))).toMatch(/別の課題/);
    expect(judgeOwnPr(SE('AI-4'), repo('r', 1), pr(1, 'ai-4/x'))).toBeUndefined();
    expect(judgeOwnPr(SE('AI-4'), repo('r', 1), pr(1, 'ai-40/x'))).toMatch(/別の課題/);
  });

  test('repo のメンバー（<課題>.<名>）は、親の課題の Key の branch も自分の物', () => {
    const member: PrActor = { key: 'AI-36.pagetray', role: 'software-engineer' };
    expect(judgeOwnPr(member, repo('pagetray', 9), pr(9, 'ai-36/send'))).toBeUndefined();
    expect(judgeOwnPr(member, repo('pagetray', 9), pr(9, 'ai-36.pagetray/send'))).toBeUndefined();
    expect(judgeOwnPr(member, repo('pagetray', 9), pr(9, 'ai-37/send'))).toMatch(/別の課題/);
  });

  test('外へ書く名（t-ga44）: 対の課題は <対の頭>/ で始まり sub- で始まらない branch、子は <対の頭>/sub-<印>- の branch。題は名簿の Key だけで見る', () => {
    const pair: PrActor = { key: 'local-1', role: 'software-engineer', out: { externalKey: 'EXAMPLE-1' } };
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'example-1/impl'))).toBeUndefined();
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'local-1/impl'))).toBeUndefined();
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'example-1/sub-x7k2-impl'))).toMatch(/example-1\/（example-1\/sub- は除く） で始まらず/);
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'example-10/impl'))).toMatch(/別の課題/);
    // 対の Key は親と子の両方の題に入るので、題では見分けない（名簿の Key の題は通す）
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'fix', 'EXAMPLE-1 を直す'))).toMatch(/別の課題/);
    expect(judgeOwnPr(pair, repo('r', 1), pr(1, 'fix', 'local-1 を直す'))).toBeUndefined();
    const child: PrActor = { key: 'local-2', role: 'software-engineer', out: { externalKey: 'EXAMPLE-1', subMark: 'x7k2' } };
    expect(judgeOwnPr(child, repo('r', 1), pr(1, 'example-1/sub-x7k2-impl'))).toBeUndefined();
    expect(judgeOwnPr(child, repo('r', 1), pr(1, 'example-1/impl'))).toMatch(/example-1\/sub-x7k2- で始まらず/);
    expect(judgeOwnPr(child, repo('r', 1), pr(1, 'example-1/sub-abcd-impl'))).toMatch(/別の課題/);
    // GitHub の対の頭は gh-<番号>
    expect(judgeOwnPr({ key: 'local-3', role: 'software-engineer', out: { externalKey: 'example/repo#1' } }, repo('r', 1), pr(1, 'gh-1/impl'))).toBeUndefined();
  });

  test('Sustaining Engineer メンバー: 受け持ちの番号か、同じ repo の Dependabot の PR（作り直された物）だけ', () => {
    const sus: PrActor = { key: 'callboard#12', role: 'sustaining-engineer' };
    expect(judgeOwnPr(sus, repo('callboard', 12), pr(12, 'dependabot/npm_and_yarn/x-1.2.3'))).toBeUndefined();
    expect(judgeOwnPr(sus, repo('callboard', 15), pr(15, 'dependabot/npm_and_yarn/group-abc'))).toBeUndefined();
    expect(judgeOwnPr(sus, repo('callboard', 15), pr(15, 't-x/fix'))).toMatch(/Dependabot の PR でもありません/);
    expect(judgeOwnPr(sus, repo('pagetray', 12), pr(12, 'dependabot/npm_and_yarn/x'))).toMatch(/別の repo/);
  });
});

const URL366 = 'https://github.com/o/roster/pull/366';
const URL370 = 'https://github.com/o/roster/pull/370';
const URL368 = 'https://github.com/o/roster/pull/368';

/** AI-47 のメンバー（role の役）が名簿に居て、#366（t-p39f の merge 済み）・#370（AI-47 の開いた PR）・#368（AI-47 の merge 済み）が在る世界。 */
function withMembers(role: RoleName = 'software-engineer'): World & { se: Context } {
  const w = world();
  writeRole(w.tpm, { key: 'AI-47', role, title: 'SWE AI-47', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
  w.prs.set(URL366, 'MERGED');
  w.prFields.set(URL366, { number: 366, headRefName: 't-p39f/hexascope-0.14.0', title: 'hexascope を 0.14.0 に（t-p39f）' });
  w.prs.set(URL370, 'OPEN');
  w.prFields.set(URL370, { number: 370, headRefName: 'ai-47/callboard-3.1.0', title: 'callboard を 3.1.0 に（AI-47）' });
  w.prs.set(URL368, 'MERGED');
  w.prFields.set(URL368, { number: 368, headRefName: 'ai-47/callboard-3.0.1', title: 'callboard を 3.0.1 に（AI-47）' });
  w.answers.set('gh pr list --repo o/roster --state open --limit 100 --json number,headRefName,title,state,url', {
    status: 0,
    stdout: JSON.stringify([
      { number: 370, headRefName: 'ai-47/callboard-3.1.0', title: 'callboard を 3.1.0 に（AI-47）', state: 'OPEN', url: URL370 },
      { number: 369, headRefName: 't-q49q/rules', title: 'x', state: 'OPEN', url: 'https://github.com/o/roster/pull/369' },
    ]),
    stderr: '',
  });
  return { ...w, se: w.role('AI-47', 'file:1') };
}

const stopped = (f: () => unknown): string => {
  try {
    f();
  }
  catch (e) {
    expect(e).toBeInstanceOf(TpmError);
    return (e as Error).message;
  }
  throw new Error('止まらなかった');
};

describe('assertOwnPr（gh で読んで止める）', () => {
  test('#868 の形: 別の課題の PR を名指すと、訳と、自分の物らしい開いた PR を出して止める', () => {
    const w = withMembers();
    const message = stopped(() => assertOwnPr(w.se, URL366, { want: 'OPEN', command: 'roster ask review' }));
    expect(message).toContain('roster ask review を止めました');
    expect(message).toContain('head の branch（t-p39f/hexascope-0.14.0）が ai-47/ で始まらず');
    expect(message).toContain(`AI-47 の物らしい開いた PR: ${URL370}（ai-47/callboard-3.1.0）`);
    expect(message).not.toContain('pull/369');
    expect(message).toContain('--not-mine');
  });

  test('自分の課題の開いた PR は通す（出す行は無い）。merge 済みの自分の PR は、開いた PR を見る命令では止める', () => {
    const w = withMembers();
    expect(assertOwnPr(w.se, URL370, { want: 'OPEN', command: 'roster watch pr' })).toEqual([]);
    expect(stopped(() => assertOwnPr(w.se, URL368, { want: 'OPEN', command: 'roster watch pr' }))).toContain('この PR は開いていません（MERGED）');
    expect(assertOwnPr(w.se, URL368, { want: 'MERGED', command: 'roster watch main' })).toEqual([]);
  });

  test('--not-mine の訳があれば確かめずに通し、そのことを 1 行出す。空の訳は付けていないのと同じ', () => {
    const w = withMembers();
    expect(assertOwnPr(w.se, URL366, { want: 'OPEN', command: 'x', notMine: 'Tech Lead メンバーの受け持ち' })).toEqual([`メンバーの物かを確かめずに名指した（--not-mine: Tech Lead メンバーの受け持ち）: ${URL366}`]);
    expect(() => assertOwnPr(w.se, URL366, { want: 'OPEN', command: 'x', notMine: ' ' })).toThrow(TpmError);
  });

  test('止めない: TPM メンバー（メンバーでない）・Staff Engineer メンバー・PR を読めない・branch の名が返らない', () => {
    const w = withMembers();
    expect(assertOwnPr(w.tpm, URL366, { want: 'OPEN', command: 'x' })).toEqual([]);
    expect(assertOwnPr(withMembers('staff-engineer').se, URL366, { want: 'OPEN', command: 'x' })).toEqual([]);
    w.prs.set(URL366, undefined);
    expect(assertOwnPr(w.se, URL366, { want: 'OPEN', command: 'x' })).toEqual([]);
    w.prs.set('https://github.com/o/roster/pull/1', 'OPEN');
    expect(assertOwnPr(w.se, 'https://github.com/o/roster/pull/1', { want: 'OPEN', command: 'x' })).toEqual([]);
  });

  test('名簿の行の外へ書く名で見る（repo のメンバーは親の課題の行の物。t-ga44）', () => {
    const w = world();
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'local-1', role: 'tech-lead', externalKey: 'EXAMPLE-1' });
    writeRole(w.tpm, { ...row, key: 'local-1.repo', subject: 'local-1' });
    const url = 'https://github.com/o/r/pull/5';
    w.prs.set(url, 'OPEN');
    w.prFields.set(url, { number: 5, headRefName: 'example-1/impl', title: 'x' });
    expect(assertOwnPr(w.role('local-1', 'file:1'), url, { want: 'OPEN', command: 'x' })).toEqual([]);
    expect(assertOwnPr(w.role('local-1.repo', 'file:2'), url, { want: 'OPEN', command: 'x' })).toEqual([]);
    w.prFields.set(url, { number: 5, headRefName: 'example-1/sub-x7k2-impl', title: 'x' });
    expect(() => assertOwnPr(w.role('local-1', 'file:1'), url, { want: 'OPEN', command: 'x' })).toThrow(/別の課題の PR/);
  });

  test('自分の物らしい開いた PR が無ければ、そう書く（gh pr list が読めない時も）', () => {
    const w = withMembers();
    w.answers.set('gh pr list --repo o/roster --state open --limit 100 --json number,headRefName,title,state,url', { status: 1, stdout: '', stderr: 'x' });
    expect(stopped(() => assertOwnPr(w.se, URL366, { want: 'OPEN', command: 'x' }))).toContain('AI-47 の物らしい開いた PR は、この repo に見当たりません');
  });
});

describe('命令ごと', () => {
  test('roster ask review: 別の課題の PR は、頼みを書く前に止める', async () => {
    const w = withMembers();
    await expect(askReview(w.se, { url: [URL370, URL366] })).rejects.toThrow(/roster ask review を止めました/);
    expect(readReviews(w.tpm)).toEqual([]);
  });

  test('roster watch pr・roster watch main: 見張らずに止める（gh pr checks・gh run list を打たない）', () => {
    const w = withMembers();
    expect(() => watchPr(w.se, URL366, { timeout: 0 })).toThrow(/roster watch pr を止めました/);
    expect(() => watchMain(w.se, URL370, { timeout: 0 })).toThrow(/この PR は merge されていません（OPEN）/);
    expect(w.calls.filter(c => c.cmd === 'gh' && c.args[0] !== 'pr')).toEqual([]);
  });

  test('roster watch pr: --not-mine なら見張り、結果の前にその行を出す', async () => {
    const w = withMembers();
    const r = await watchPr(w.se, URL366, { timeout: 0, notMine: 'TPM メンバーに頼まれた' });
    expect(r.lines[0]).toBe(`メンバーの物かを確かめずに名指した（--not-mine: TPM メンバーに頼まれた）: ${URL366}`);
  });

  test('roster report merged・doc-fix: 別の課題の merge 済みの PR は、送らずに止める。--unchecked（gh で読まない）では見ない', async () => {
    const w = withMembers();
    await expect(reportMerged(w.se, { pr: URL366, note: 'n' })).rejects.toThrow(/roster report merged を止めました/);
    await expect(reportDocFix(w.se, { pr: URL366, note: 'n' })).rejects.toThrow(/roster report doc-fix を止めました/);
    await expect(reportMerged(w.se, { pr: URL370, note: 'n' })).rejects.toThrow(/この PR は merge されていません（OPEN）/);
    expect(w.calls.filter(c => c.cmd !== 'gh')).toEqual([]);
    // この世界には TPM メンバーの宛先が無いので送る所で止まるが、持ち主の確かめでは止まらない。
    const unchecked = await reportMerged(w.se, { pr: URL366, note: 'n', unchecked: 'x' }).then(() => '', (e: unknown) => (e as Error).message);
    expect(unchecked).not.toContain('止めました');
  });

  test('roster pr merge: 別の課題の PR は、merge を打たずに止める', () => {
    const w = withMembers();
    w.prs.set(URL366, 'OPEN');
    expect(() => prMerge(w.se, URL366, { method: 'merge' })).toThrow(/roster pr merge を止めました/);
    expect(w.calls.some(c => c.cmd === 'gh' && c.args[1] === 'merge')).toBe(false);
  });
});
