// 対の課題（t-ga44 の plan-7 の案 2・選び A）: Jira・GitHub の共有の課題 1 つに local-issues の対の課題を 1 つ持ち、対の local-N で振る。
// roster key --pair・assign が対の Key を課題管理の課題に・外へ書く名（名簿に覚える・hello・push の知らせ）・済みの写し（report end・close・refresh）・
// lost と movedTo・task status の断り・task pair・castlist に送る外へ書く名を、作り物の local-issues（helpers.ts の FakeLocalIssues）と作り物の acli・gh で流す。
// 本物の 8811・Jira・GitHub には繋がない。値は全て作り物。
import { mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { memberOf } from '../src/castlist.ts';
import { dismiss, reportEnd } from '../src/commands/messages.ts';
import { hello } from '../src/commands/role-side.ts';
import { pairTitle, taskPair, taskRefresh, taskStatus } from '../src/commands/task.ts';
import { assertNotSharedKey, assign, close, newKey, recordingTo } from '../src/commands/tpm-side.ts';
import type { ExecResult } from '../src/exec.ts';
import { localBranchHint } from '../src/outbound.ts';
import { newSubMark, outNameOf, SAFE_CHARS, SUB_MARK } from '../src/out-name.ts';
import { requireRole, readRole, writeRole } from '../src/roster.ts';
import { BRIEF, finish, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0, noIssueCopy: '試験' } as const;
const VIEW = 'acli jira workitem view EXAMPLE-1 --fields summary,status --json';
const GH_VIEW = 'gh api repos/example/repo/issues/1 --jq {title: .title, state: .state, url: .html_url}';
const URL1 = 'https://example.com/browse/EXAMPLE-1';

/** acli が返す Jira の課題（作り物。self から課題の頁の URL を作る）。 */
const jira = (summary: string, category = 'new', name = '作り物の未着手', key = 'EXAMPLE-1'): ExecResult =>
  ({ status: 0, stdout: JSON.stringify({ key, self: 'https://example.com/rest/api/3/issue/1', fields: { summary, status: { name, statusCategory: { key: category } } } }), stderr: '' });

/** Jira を宣言し、TPM メンバーが名乗った世界。 */
async function jiraWorld(): Promise<World> {
  const w = world({ tracker: 'jira' });
  await hello(w.tpm, TPM);
  return w;
}

/** 送った操作の名（CheckOutbound・GetAllowedOwners を除く）。 */
const ops = (w: World): string[] => w.localIssues.sent.map(s => s.op);

describe('roster key --pair（対を出す）', () => {
  test('Jira を読み、対が無ければ作って番号を出し、外の今を写す', async () => {
    const w = await jiraWorld();
    w.answers.set(VIEW, jira('作り物の共有の課題', 'indeterminate', '作り物の進行中'));
    expect(await newKey(w.tpm, { pair: 'EXAMPLE-1' })).toEqual({ key: 'local-1', notes: ['対を作った: local-1 ↔ EXAMPLE-1', '対を写した: local-1 ← EXAMPLE-1  作り物の共有の課題（作り物の進行中・対を 進行中 に）'] });
    expect(w.localIssues.sent[0]).toEqual({ op: 'CreateIssue', input: { title: '作り物の共有の課題', counterpart: 'EXAMPLE-1', actor: 'tpm' } });
    expect(w.localIssues.sent[1]?.input).toMatchObject({ counterpart: 'EXAMPLE-1', url: URL1, category: 'in_progress' });
    expect(w.localIssues.issues[0]).toMatchObject({ key: 'local-1', counterpart: 'EXAMPLE-1', status: 'in_progress' });
  });

  test('在れば 409 の番号を出し、2 つ作らない', async () => {
    const w = await jiraWorld();
    w.answers.set(VIEW, jira('作り物の共有の課題'));
    await newKey(w.tpm, { pair: 'EXAMPLE-1' });
    const again = await newKey(w.tpm, { pair: 'EXAMPLE-1' });
    expect(again.key).toBe('local-1');
    expect(again.notes[0]).toBe('対はもう在った: local-1 ↔ EXAMPLE-1');
    expect(w.localIssues.issues).toHaveLength(1);
  });

  test('題は前後の空白を除いた頭の 200 字で送る', async () => {
    const w = await jiraWorld();
    w.answers.set(VIEW, jira(`  ${'あ'.repeat(250)}  `));
    await newKey(w.tpm, { pair: 'EXAMPLE-1' });
    expect(w.localIssues.sent[0]?.input.title).toBe('あ'.repeat(200));
    expect(pairTitle(` ${'𠮷'.repeat(201)}`)).toBe('𠮷'.repeat(200));
  });

  test('読めない Key・形の違う Key は作らずに止まる。--title・--parent とは並べない', async () => {
    const w = await jiraWorld();
    w.answers.set(VIEW, { status: 1, stdout: '', stderr: '作り物の誤り' });
    await expect(newKey(w.tpm, { pair: 'EXAMPLE-1' })).rejects.toThrow(/EXAMPLE-1 を読めません（acli が 1）/);
    await expect(newKey(w.tpm, { pair: 'local-1' })).rejects.toThrow(/対にするのは Jira の課題（ABC-12）か GitHub の Issue/);
    await expect(newKey(w.tpm, { pair: 'EXAMPLE-1', title: '作り物の題' })).rejects.toThrow(/--pair には --title・--parent を付けません/);
    expect(w.localIssues.sent).toEqual([]);
  });

  test('GitHub の owner/repo#12 は小文字にそろえて対の Key にする', async () => {
    const w = await jiraWorld();
    w.answers.set(GH_VIEW, { status: 0, stdout: JSON.stringify({ title: '作り物の Issue', state: 'open', url: 'https://example.com/example/repo/issues/1' }), stderr: '' });
    expect((await newKey(w.tpm, { pair: 'Example/Repo#1' })).key).toBe('local-1');
    expect(w.localIssues.issues[0]?.counterpart).toBe('example/repo#1');
  });

  test('在った番号（409）も、名簿の行が違う課題を持つか、行が無くページの folder だけが在れば止まる。今動く対の課題の行なら通す', async () => {
    const w = await jiraWorld();
    w.answers.set(VIEW, jira('作り物の共有の課題'));
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    // 前の DB の番号の行（課題管理の課題が別の物）と重なる
    writeRole(w.tpm, { ...row, key: 'local-1', issue: 'local-1' });
    await expect(newKey(w.tpm, { pair: 'EXAMPLE-1' })).rejects.toThrow('local-1 は EXAMPLE-1 の対としてもう在りましたが、名簿の行か置き場のページの folder（前に使った Key）と重なります');
    // 今動く対の課題の行（課題管理の課題が対の Key）は、引き直しなので通す
    writeRole(w.tpm, { ...row, key: 'local-1', issue: 'EXAMPLE-1', externalKey: 'EXAMPLE-1' });
    expect(await newKey(w.tpm, { pair: 'EXAMPLE-1' })).toMatchObject({ key: 'local-1', notes: ['対はもう在った: local-1 ↔ EXAMPLE-1', expect.stringMatching(/^対を写した: local-1 ← EXAMPLE-1 /)] });
    // 行が無く、ページの folder だけが在る
    const v = await jiraWorld();
    v.answers.set(VIEW, jira('作り物の共有の課題'));
    v.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    mkdirSync(join(v.tpm.env.ROSTER_PAGES_DIR ?? '', basename(v.tpm.state.dir), 'local-1'), { recursive: true });
    await expect(newKey(v.tpm, { pair: 'EXAMPLE-1' })).rejects.toThrow(/local-1 は EXAMPLE-1 の対としてもう在りましたが、名簿の行か置き場のページの folder/);
  });
});

describe('roster assign（対の Key を課題管理の課題に・外へ書く名）', () => {
  test('対の課題を振ると、課題管理の課題と外へ書く名が対の Key になる', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    const out = await assign(w.tpm, 'local-1', SE);
    expect(requireRole(w.tpm, 'local-1')).toMatchObject({ issue: 'EXAMPLE-1', externalKey: 'EXAMPLE-1' });
    expect(requireRole(w.tpm, 'local-1').subMark).toBeUndefined();
    expect(recordingTo(w.tpm, 'EXAMPLE-1')).toBe('jira');
    expect(out).toContain('外へ書く名: EXAMPLE-1（対の課題の Key。branch は example-1/<段>・PR と commit の題の頭も EXAMPLE-1）');
  });

  test('対と食い違う --issue は断り、起こさない', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    await expect(assign(w.tpm, 'local-1', { ...SE, issue: 'EXAMPLE-2' })).rejects.toThrow(/local-1 は EXAMPLE-1 の対の課題なので、課題管理の課題は EXAMPLE-1 です（--issue EXAMPLE-2 と食い違う）/);
    expect(readRole(w.tpm, 'local-1')).toBeUndefined();
  });

  test('対の子（孫も）は、課題管理の課題は自分・外へ書く名は親をたどった対の Key と、local の番号から作らない 4 字の印', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    w.localIssues.add({ title: '作り物の子', parent: 'local-1' });
    w.localIssues.add({ title: '作り物の孫', parent: 'local-2' });
    await assign(w.tpm, 'local-2', SE);
    await assign(w.tpm, 'local-3', SE);
    const child = requireRole(w.tpm, 'local-2');
    const grandchild = requireRole(w.tpm, 'local-3');
    expect(child).toMatchObject({ issue: 'local-2', externalKey: 'EXAMPLE-1' });
    expect(grandchild).toMatchObject({ issue: 'local-3', externalKey: 'EXAMPLE-1' });
    expect(child.subMark).toMatch(SUB_MARK);
    expect(grandchild.subMark).toMatch(SUB_MARK);
    expect(child.subMark).not.toBe(grandchild.subMark);
    // 印は roster が作る字（番号の言い替えでない）
    expect(newSubMark(() => 0)).toBe(SAFE_CHARS.charAt(0).repeat(4));
  });

  test('名乗りが外へ書く名を出す（対・子・対の無いローカルの課題）', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    w.localIssues.add({ title: '作り物の子', parent: 'local-1' });
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', SE);
    await assign(w.tpm, 'local-2', SE);
    await assign(w.tpm, 'local-3', SE);
    expect(await hello(w.role('local-1', 'file:1'))).toContain('外へ書く名: EXAMPLE-1（対の課題の Key。branch は example-1/<段>・PR と commit の題の頭も EXAMPLE-1）');
    const mark = requireRole(w.tpm, 'local-2').subMark ?? '';
    expect(await hello(w.role('local-2', 'file:2'))).toContain(`外へ書く名: EXAMPLE-1（親の対の課題の Key。子なので branch に印を付ける。branch は example-1/sub-${mark}-<段>・PR と commit の題の頭も EXAMPLE-1）`);
    expect((await hello(w.role('local-3', 'file:3'))).find(l => l.startsWith('外へ書く名: local-3（対の Jira・GitHub の課題が無いので名簿の Key。社の repo には書けない'))).toBeDefined();
  });

  test('ローカルの課題が先の時: task pair の後の続きの【brief】で、課題管理の課題と外へ書く名を対の Key に替える', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', SE);
    await finish(w, 'local-1', 'file:1');
    w.answers.set(VIEW, jira('作り物の共有の課題'));
    expect(await taskPair(w.tpm, 'EXAMPLE-1', { to: 'local-1' })).toContain('動いている課題: 次の続きの【brief】（roster assign local-1 --role software-engineer --brief <URL>）で、名簿の課題管理の課題と外へ書く名が EXAMPLE-1 に替わる');
    expect(w.localIssues.issues[0]).toMatchObject({ counterpart: 'EXAMPLE-1', title: '作り物の共有の課題' });
    const out = await assign(w.tpm, 'local-1', { role: 'software-engineer', brief: 'http://127.0.0.1:8801/p/local-1/brief-2.html', wait: 0, noIssueCopy: '試験' });
    expect(out).toContain('課題管理の課題を替えた: local-1（local-1 → EXAMPLE-1。対にしたため）');
    expect(requireRole(w.tpm, 'local-1')).toMatchObject({ issue: 'EXAMPLE-1', externalKey: 'EXAMPLE-1' });
  });

  test('続きの【brief】で対の Key を課題管理の課題にできなければ、名簿を替えずに 1 行出し、依頼書は送る', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', SE);
    await finish(w, 'local-1', 'file:1');
    // github を宣言していない世界で、GitHub の Issue の対になった（作り物。task pair の確かめの前に対にされた時）
    const issue = w.localIssues.issues[0];
    if (issue !== undefined) issue.counterpart = 'example/repo#1';
    const out = await assign(w.tpm, 'local-1', { role: 'software-engineer', brief: 'http://127.0.0.1:8801/p/local-1/brief-2.html', wait: 0, noIssueCopy: '試験' });
    expect(out.find(l => l.startsWith('対の Key を課題管理の課題にできなかった: local-1（'))).toMatch(/github を宣言した設定の repo が 無い.*名簿の課題管理の課題と外へ書く名は替えていない$/);
    expect(out.some(l => l.startsWith('送った: 【brief】→ file:1'))).toBe(true);
    expect(requireRole(w.tpm, 'local-1').issue).toBe('local-1');
    expect(requireRole(w.tpm, 'local-1').externalKey).toBeUndefined();
  });

  test('続きの【brief】で対の Key に替える時も、外へ書く名がもう在る行（対の子だった）は名を替えない', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の共有の課題', counterpart: 'EXAMPLE-1' });
    w.localIssues.add({ title: '作り物の子', parent: 'local-1' });
    await assign(w.tpm, 'local-2', SE);
    await finish(w, 'local-2', 'file:1');
    const mark = requireRole(w.tpm, 'local-2').subMark;
    // 子が後から自分の対を持った（作り物）
    const child = w.localIssues.issues[1];
    if (child !== undefined) child.counterpart = 'EXAMPLE-2';
    const out = await assign(w.tpm, 'local-2', { role: 'software-engineer', brief: 'http://127.0.0.1:8801/p/local-2/brief-2.html', wait: 0, noIssueCopy: '試験' });
    expect(out).toContain('課題管理の課題を替えた: local-2（local-2 → EXAMPLE-2。対にしたため）');
    expect(out).toContain('  外へ書く名 EXAMPLE-1 は替えていない（動いている課題の名）');
    expect(requireRole(w.tpm, 'local-2')).toMatchObject({ issue: 'EXAMPLE-2', externalKey: 'EXAMPLE-1', subMark: mark });
  });

  test('task pair --to は、名簿に行が在り課題管理の課題を対の Key にできなければ、対にする前に止まる', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', SE);
    w.answers.set(GH_VIEW, { status: 0, stdout: JSON.stringify({ title: '作り物の Issue', state: 'open', url: 'https://example.com/example/repo/issues/1' }), stderr: '' });
    await expect(taskPair(w.tpm, 'example/repo#1', { to: 'local-1' })).rejects.toThrow(/local-1 を example\/repo#1 の対にしていません（名簿に local-1 の行が在り.*github を宣言した設定の repo が 無い/);
    expect(ops(w)).not.toContain('PairIssue');
    expect(w.localIssues.issues[0]?.counterpart).toBeUndefined();
  });

  test('共有の課題の Key をそのまま新しく振るのは断る。今動く共有の課題（名簿の行・前に使った Key）と、ほかの形・役は通す', async () => {
    const w = await jiraWorld();
    for (const key of ['EXAMPLE-1', 'example/repo#1', 'gh-1']) expect(() => assertNotSharedKey(w.tpm, key, 'software-engineer')).toThrow(/共有の課題の Key です。.*roster key --pair/);
    expect(() => assertNotSharedKey(w.tpm, 'local-1', 'software-engineer')).not.toThrow();
    expect(() => assertNotSharedKey(w.tpm, 'LOCAL-1', 'software-engineer')).not.toThrow();
    expect(() => assertNotSharedKey(w.tpm, 'EXAMPLE-1', 'staff-engineer')).not.toThrow();
    writeRole(w.tpm, { key: 'EXAMPLE-1', role: 'software-engineer', title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
    expect(() => assertNotSharedKey(w.tpm, 'EXAMPLE-1', 'software-engineer')).not.toThrow();
    mkdirSync(join(w.tpm.env.ROSTER_PAGES_DIR ?? '', basename(w.tpm.state.dir), 'EXAMPLE-2'), { recursive: true });
    expect(() => assertNotSharedKey(w.tpm, 'EXAMPLE-2', 'software-engineer')).not.toThrow();
  });
});

/** 対の課題 local-1（EXAMPLE-1）を振り、【done】の後に【dismiss】を受けた所。 */
async function pairDismissed(): Promise<World & { se: ReturnType<World['role']> }> {
  const w = await jiraWorld();
  w.localIssues.add({ title: '作り物の共有の課題', status: 'in_progress', counterpart: 'EXAMPLE-1' });
  await assign(w.tpm, 'local-1', SE);
  await finish(w, 'local-1', 'file:1');
  await dismiss(w.tpm, 'local-1', { handover: false });
  return { ...w, se: w.role('local-1', 'file:1') };
}

describe('済みの写し', () => {
  test('report end で課題管理の課題（Jira）を閉じた時だけ、対を済みにする（対は対の Key で引く）', async () => {
    const w = await pairDismissed();
    w.answers.set(VIEW, jira('作り物の共有の課題', 'done', '作り物の完了'));
    const out = await reportEnd(w.se, { url: 'http://127.0.0.1:8801/p/local-1/result-1.html', prs: [], removed: [], left: 'なし' });
    expect(out).toContain('課題を閉じた: EXAMPLE-1');
    expect(out).toContain('対を写した: local-1 ← EXAMPLE-1  作り物の共有の課題（作り物の完了・対を 済み に）');
    expect(w.localIssues.sent.find(s => s.op === 'ListIssues')?.input).toMatchObject({ counterpart: 'EXAMPLE-1' });
    expect(w.localIssues.issues[0]?.status).toBe('done');
  });

  test('閉じるのに落ちた時は、対を済みにしない（TPM の close・refresh に任せる）', async () => {
    const w = await pairDismissed();
    w.answers.set('acli jira workitem transition --key EXAMPLE-1 --status 完了 --yes', { status: 1, stdout: '', stderr: '作り物の認証切れ' });
    await reportEnd(w.se, { url: 'http://127.0.0.1:8801/p/local-1/result-1.html', prs: [], removed: [], left: 'なし' });
    expect(ops(w)).not.toContain('SyncCounterpart');
    expect(w.localIssues.issues[0]?.status).toBe('in_progress');
  });

  test('TPM の roster close は、人が Jira で閉じた対を写す', async () => {
    const w = await pairDismissed();
    w.answers.set(VIEW, jira('作り物の共有の課題', 'done', '作り物の完了'));
    const out = await close(w.tpm, 'local-1');
    expect(out).toContain('対を写した: local-1 ← EXAMPLE-1  作り物の共有の課題（作り物の完了・対を 済み に）');
    expect(w.localIssues.issues[0]?.status).toBe('done');
  });

  test('refresh は済んでいない対を全て読み直し、親が済んで開いた子を挙げる（済んだ対は読まない）', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の対', status: 'in_progress', counterpart: 'EXAMPLE-1' });
    w.localIssues.add({ title: '作り物の済んだ対', status: 'done', counterpart: 'EXAMPLE-2' });
    w.localIssues.add({ title: '作り物の済んだ親', status: 'done' });
    w.localIssues.add({ title: '作り物の開いた子', parent: 'local-3' });
    w.answers.set(VIEW, jira('作り物の共有の課題', 'done', '作り物の完了'));
    const out = await taskRefresh(w.tpm, undefined);
    expect(out).toContain('対を写した: local-1 ← EXAMPLE-1  作り物の共有の課題（作り物の完了・対を 済み に）');
    expect(out).toContain('親が済んで開いた子: local-4（親 local-3）  作り物の開いた子');
    expect(out).not.toContain('結んだ外の課題は無い');
    expect(w.calls.filter(c => c.cmd === 'acli').map(c => c.args[3])).toEqual(['EXAMPLE-1']);
  });

  test('開いた GitHub の Issue は、済んだ対だけを未着手に戻す（名指した refresh）', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の対', status: 'done', counterpart: 'example/repo#1' });
    w.answers.set(GH_VIEW, { status: 0, stdout: JSON.stringify({ title: '作り物の Issue', state: 'open', url: 'https://example.com/example/repo/issues/1' }), stderr: '' });
    expect(await taskRefresh(w.tpm, 'local-1')).toContain('対を写した: local-1 ← example/repo#1  作り物の Issue（open・対を 未着手 に）');
    expect(w.localIssues.sent.find(s => s.op === 'SyncCounterpart')?.input.category).toBe('todo');
  });

  test('読めない対は、前の写しが在る時だけ読めない印を付け、状態は替えない', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の対', status: 'in_progress', counterpart: 'EXAMPLE-1', counterpartRef: { key: 'EXAMPLE-1', url: URL1, title: '作り物の対', state: '作り物の進行中' } });
    w.localIssues.add({ title: '作り物の写しの無い対', counterpart: 'EXAMPLE-2' });
    w.answers.set(VIEW, { status: 1, stdout: '', stderr: '作り物の無い課題' });
    w.answers.set('acli jira workitem view EXAMPLE-2 --fields summary,status --json', { status: 1, stdout: '', stderr: '作り物の無い課題' });
    const out = await taskRefresh(w.tpm, undefined);
    expect(out.find(l => l.startsWith('読めない対: local-1（EXAMPLE-1。'))).toMatch(/読めない印を付けた（状態は替えていない。.*roster task status local-1 done --note/);
    expect(out.find(l => l.startsWith('読めない対: local-2（EXAMPLE-2。'))).toMatch(/前の写しが無いので、読めない印は付けていない$/);
    expect(w.localIssues.issues[0]).toMatchObject({ status: 'in_progress', counterpartLostAt: '2026-12-27T00:00:00Z' });
    expect(w.localIssues.sent.find(s => s.op === 'SyncCounterpart')?.input).toMatchObject({ counterpart: 'EXAMPLE-1', url: URL1, lost: true });
  });

  test('移った Jira の課題は、対の Key と、動いている名簿の行の課題管理の課題を今の Key に替え、替えた行を出す。外へ書く名（子の行の物も）は替えない', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の対', status: 'in_progress', counterpart: 'EXAMPLE-1' });
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'local-1', issue: 'EXAMPLE-1', externalKey: 'EXAMPLE-1' });
    writeRole(w.tpm, { ...row, key: 'local-2', issue: 'local-2', externalKey: 'EXAMPLE-1', subMark: 'x7k2' });
    w.answers.set(VIEW, jira('作り物の移った課題', 'indeterminate', '作り物の進行中', 'EXAMPLE-9'));
    const out = await taskRefresh(w.tpm, undefined);
    expect(out).toContain('  EXAMPLE-1 は EXAMPLE-9 に移った（対の Key を EXAMPLE-9 に替えた）');
    expect(out.filter(l => l.startsWith('名簿の行を替えた: '))).toEqual(['名簿の行を替えた: local-1（課題管理の課題 EXAMPLE-1 → EXAMPLE-9。外へ書く名 EXAMPLE-1 は替えていない）']);
    expect(w.localIssues.issues[0]?.counterpart).toBe('EXAMPLE-9');
    // 外へ書く名は assign の時の物のまま（開いた PR の branch の頭 example-1/… と食い違わない）
    expect(requireRole(w.tpm, 'local-1')).toMatchObject({ issue: 'EXAMPLE-9', externalKey: 'EXAMPLE-1' });
    expect(requireRole(w.tpm, 'local-2')).toMatchObject({ issue: 'local-2', externalKey: 'EXAMPLE-1', subMark: 'x7k2' });
  });
});

describe('roster task status と task pair', () => {
  test('対の課題の状態は手で替えず、正本の URL を出して断る。読めない印の付いた対だけ --note で done にできる', async () => {
    const w = await jiraWorld();
    w.localIssues.add({ title: '作り物の対', counterpart: 'EXAMPLE-1', counterpartRef: { key: 'EXAMPLE-1', url: URL1, title: '作り物の対', state: '作り物の未着手' } });
    w.localIssues.add({ title: '作り物の読めない対', counterpart: 'EXAMPLE-2', counterpartLostAt: '2026-12-26T00:00:00Z' });
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await expect(taskStatus(w.tpm, 'local-1', 'done')).rejects.toThrow(`local-1 は EXAMPLE-1 の対の課題です。状態の正本は Jira（${URL1}）なので、ここでは替えません。Jira で替え、roster task refresh local-1 で写す`);
    await expect(taskStatus(w.tpm, 'local-2', 'done')).rejects.toThrow(/読めない印の付いた対なので.*--note "<訳>"/);
    expect((await taskStatus(w.tpm, 'local-2', 'done', '作り物の訳')).at(-1)).toBe('替えた: local-2 を 済み に');
    expect(w.localIssues.issues[1]?.body).toContain('作り物の訳');
    await expect(taskStatus(w.tpm, 'local-3', 'done', '作り物の訳')).rejects.toThrow(/--note は、読めない印の付いた対の課題を済みにする時だけ/);
    expect(w.localIssues.sent.filter(s => s.op === 'UpdateIssue')).toHaveLength(1);
  });

  test('task pair --roster は、名簿の Jira・GitHub の課題管理の課題に全て対を作る（2 度目は在る番号）', async () => {
    const w = await jiraWorld();
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'EXAMPLE-1', issue: 'EXAMPLE-1' });
    writeRole(w.tpm, { ...row, key: 'local-7', issue: 'local-7' });
    w.answers.set(VIEW, jira('作り物の共有の課題'));
    expect(await taskPair(w.tpm, undefined, { roster: true })).toContain('対を作った: local-1 ↔ EXAMPLE-1');
    expect(await taskPair(w.tpm, undefined, { roster: true })).toContain('対はもう在った: local-1 ↔ EXAMPLE-1');
    expect(w.localIssues.issues.map(i => i.counterpart)).toEqual(['EXAMPLE-1']);
  });

  test('task pair --roster: 部下の TPM メンバーは自分の班の行だけに対を作り、ほかの班の Key を 1 行で出す。Director の側は全ての行', async () => {
    const w = await jiraWorld();
    const other = join(w.project, '..', 'example-team');
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'EXAMPLE-1', issue: 'EXAMPLE-1', team: w.project });
    writeRole(w.tpm, { ...row, key: 'EXAMPLE-2', issue: 'EXAMPLE-2', cwd: other, team: other });
    w.answers.set(VIEW, jira('作り物の共有の課題'));
    w.answers.set('acli jira workitem view EXAMPLE-2 --fields summary,status --json', jira('作り物のほかの班の課題', 'new', '作り物の未着手', 'EXAMPLE-2'));
    const out = await taskPair(w.tpm, undefined, { roster: true });
    expect(out).toContain('対を作った: local-1 ↔ EXAMPLE-1');
    expect(out).toContain('ほかの班の行は見ていない: EXAMPLE-2（その班の TPM メンバーが打つ。部下の TPM メンバーは自分の班の行だけ）');
    expect(w.localIssues.issues.map(i => i.counterpart)).toEqual(['EXAMPLE-1']);
    const director = w.role('director', 'file:1', { ROSTER_ROLE: 'director' });
    expect(await taskPair(director, undefined, { roster: true })).toContain('対を作った: local-2 ↔ EXAMPLE-2');
  });

  test('task pair --roster: 名簿の行が移る前の Key の時は、対を今の Key で作り、行の課題管理の課題を替える（後の report end の写しが対を引ける）', async () => {
    const w = await jiraWorld();
    await assign(w.tpm, 'EXAMPLE-1', { ...SE, issue: 'EXAMPLE-1' });
    await finish(w, 'EXAMPLE-1', 'file:1');
    await dismiss(w.tpm, 'EXAMPLE-1', { handover: false });
    w.answers.set(VIEW, jira('作り物の移った課題', 'indeterminate', '作り物の進行中', 'EXAMPLE-9'));
    const out = await taskPair(w.tpm, undefined, { roster: true });
    expect(out).toContain('対を作った: local-1 ↔ EXAMPLE-9');
    expect(out).toContain('  EXAMPLE-1 は EXAMPLE-9 に移った（対は EXAMPLE-9 で持つ）');
    expect(out).toContain('名簿の行を替えた: EXAMPLE-1（課題管理の課題 EXAMPLE-1 → EXAMPLE-9）');
    expect(w.localIssues.issues.map(i => i.counterpart)).toEqual(['EXAMPLE-9']);
    expect(requireRole(w.tpm, 'EXAMPLE-1').issue).toBe('EXAMPLE-9');
    w.answers.set('acli jira workitem view EXAMPLE-9 --fields summary,status --json', jira('作り物の移った課題', 'done', '作り物の完了', 'EXAMPLE-9'));
    const end = await reportEnd(w.role('EXAMPLE-1', 'file:1'), { url: 'http://127.0.0.1:8801/p/EXAMPLE-1/result-1.html', prs: [], removed: [], left: 'なし' });
    expect(end).toContain('課題を閉じた: EXAMPLE-9');
    expect(end).toContain('対を写した: local-1 ← EXAMPLE-9  作り物の移った課題（作り物の完了・対を 済み に）');
    expect(w.localIssues.issues[0]?.status).toBe('done');
  });

  test('task pair は TPM 側だけで、形を打ち違えれば送らずに止まる', async () => {
    const w = await jiraWorld();
    await expect(taskPair(w.role('local-1', 'file:1'), 'EXAMPLE-1', { to: 'local-1' })).rejects.toThrow(/TPM メンバーの命令です/);
    await expect(taskPair(w.tpm, 'EXAMPLE-1', {})).rejects.toThrow(/--to <local-N>/);
    await expect(taskPair(w.tpm, 'EXAMPLE-1', { to: 'EXAMPLE-2' })).rejects.toThrow(/--to はローカルの課題の Key/);
    await expect(taskPair(w.tpm, 'EXAMPLE-1', { roster: true })).rejects.toThrow(/--roster には Key と --to を付けません/);
    expect(w.localIssues.sent).toEqual([]);
  });
});

describe('外へ書く名を送る・知らせる', () => {
  test('castlist に送るメンバーは、名簿の行の外へ書く名を持つ（Staff Engineer メンバーは親の課題の物）', async () => {
    const w = await jiraWorld();
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'local-1', issue: 'EXAMPLE-1', externalKey: 'EXAMPLE-1' });
    writeRole(w.tpm, { ...row, key: 'local-1.staff', subject: 'local-1', role: 'staff-engineer' });
    writeRole(w.tpm, { ...row, key: 'local-2', issue: 'local-2' });
    expect(memberOf(w.role('local-1', 'file:1')).externalKey).toBe('EXAMPLE-1');
    expect(memberOf(w.role('local-1.staff', 'file:2')).externalKey).toBe('EXAMPLE-1');
    expect(memberOf(w.role('local-2', 'file:3')).externalKey).toBeUndefined();
    expect(outNameOf(w.tpm, { subject: 'local-1' })).toEqual({ externalKey: 'EXAMPLE-1' });
  });

  test('roster push: ローカルの課題の番号の branch には、外へ書く名で作り直す手を出す', async () => {
    const w = await jiraWorld();
    const row = { role: 'software-engineer' as const, title: 'x', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' };
    writeRole(w.tpm, { ...row, key: 'local-2', issue: 'local-2', externalKey: 'EXAMPLE-1', subMark: 'x7k2' });
    writeRole(w.tpm, { ...row, key: 'local-3', issue: 'local-3' });
    w.answers.set('git symbolic-ref --quiet --short HEAD', { status: 0, stdout: 'local-2/impl\n', stderr: '' });
    expect(localBranchHint(w.role('local-2', 'file:1'), w.project)).toBe('branch の名 local-2/impl にローカルの課題の番号が在る。外へ書く名（EXAMPLE-1）で作り直す: git branch -m example-1/sub-x7k2-impl（commit の題の頭も EXAMPLE-1 に書き直す。外へ書く名は roster hello が出す）');
    expect(localBranchHint(w.role('local-3', 'file:2'), w.project)).toMatch(/外へ書く名が無い（対の Jira・GitHub の課題が無い）ので、社の repo には出せない/);
    w.answers.set('git symbolic-ref --quiet --short HEAD', { status: 0, stdout: 'example-1/impl\n', stderr: '' });
    expect(localBranchHint(w.role('local-2', 'file:1'), w.project)).toBeUndefined();
  });
});
