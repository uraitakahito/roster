// 文言の確認の依頼と判定（AI-141 の段 4）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { editorStart } from '../src/commands/editor.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { askTpm } from '../src/commands/messages.ts';
import { askWording, reportWording, wordingAllow, wordingList } from '../src/commands/wording.ts';
import type { Context } from '../src/context.ts';
import { sentLog } from '../src/renamed.ts';
import { readWordingAsks } from '../src/wording.ts';
import { addedLines, addedPrint, pickFiles, splitDiff, wholePatch, WORDING_COMPARE_JQ, type CompareFile } from '../src/wording-diff.ts';
import { BRIEF, world, type World } from './helpers.ts';

const PR = 'https://github.com/uraitakahito/roster/pull/12';
const HEAD1 = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);

const doc = (line: string): CompareFile => ({ filename: 'docs/guide.md', status: 'modified', patch: `@@ -1,1 +1,2 @@\n 前の行\n+${line}` });

/** gh の答えを置く: PR の head・base・本文と、compare の file。 */
function answerPr(w: World, head: string, files: CompareFile[], options: { from?: string, status?: string, body?: string } = {}): void {
  // gh pr view は偽の gh が prs・prFields で答える（持ち主の確かめと同じ口）。
  w.prs.set(PR, 'OPEN');
  w.prFields.set(PR, { headRefOid: head, baseRefName: 'main', body: options.body ?? '', headRefName: 't-x7k2/impl', title: 't-x7k2: 試し', number: 12 });
  w.answers.set(`gh api repos/uraitakahito/roster/compare/${options.from ?? 'main'}...${head} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: options.status ?? 'ahead', files }), stderr: '' });
}

/** skill の有る repo に見立てた folder。 */
function fakeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-')));
  const dir = join(root, 'skill-sets', 'core', '.claude', 'skills', 'managing-editor');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), '# managing-editor');
  return root;
}

/** TPM メンバー・課題のメンバー（t-x7k2）と、editor が true なら名乗った Managing Editor が居る世界。 */
async function setup(editor = true): Promise<World & { se: Context, editor?: Context }> {
  const w = world();
  await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
  await assign(w.tpm, 't-x7k2', { role: 'software-engineer', brief: BRIEF, wait: 0 });
  const seAddress = w.wire.list().find(s => s.title.startsWith('SWE'))?.address ?? '';
  const seBase = w.role('t-x7k2', seAddress);
  const se = { ...seBase, env: { ...seBase.env, ROSTER_ROLE: 'software-engineer' } };
  await hello(se);
  if (!editor) return { ...w, se };
  const root = fakeRoot();
  await editorStart({ ...w.tpm, root }, { wait: 0 });
  const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
  const base = w.role('managing-editor', address);
  const me = { ...base, root, env: { ...base.env, ROSTER_ROLE: 'managing-editor' } };
  await hello(me);
  return { ...w, se, editor: me };
}

/** Managing Editor の判定のページを置き、URL を返す。 */
async function put(w: World & { editor?: Context }): Promise<string> {
  const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-page-'))), 'p.html');
  writeFileSync(html, '<title>判定</title>');
  return (await pagePut(w.editor!, html, { kind: 'result' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
}

describe('差分の選び', () => {
  test('lock・画像と、足した行がバージョンの字だけの file は外す。CHANGELOG と字の file は残す', () => {
    const { kept, skipped } = pickFiles([
      { filename: 'pnpm-lock.yaml', status: 'modified', patch: '+x' },
      { filename: 'img/a.png', status: 'added' },
      { filename: 'package.json', status: 'modified', patch: '@@ -1 +1 @@\n-  "version": "1.0.0",\n+  "version": "1.0.1",' },
      { filename: 'CHANGELOG.md', status: 'modified', patch: '@@ -1 +1,2 @@\n+## 1.0.1\n+- 直した' },
      doc('新しい行'),
      { filename: 'gone.md', status: 'removed', patch: '-x' },
    ]);
    expect(kept.map(f => f.filename)).toEqual(['CHANGELOG.md', 'docs/guide.md']);
    expect(skipped.map(s => s.filename)).toEqual(['pnpm-lock.yaml', 'img/a.png', 'package.json']);
    expect(addedLines(doc('新しい行').patch!)).toEqual(['新しい行']);
  });

  test('++ で始まる字の行も足した行に数える（compare の patch には +++ の見出しが無い。review-7 の指摘 4）', () => {
    expect(addedLines('@@ -1 +1,2 @@\n ctx\n+++i;\n+普通の行')).toEqual(['++i;', '普通の行']);
  });

  test('指紋は、外した file の sha と、消した行の字でも替わる（review-7 の指摘 2・提案 7）', () => {
    const big = (sha: string): CompareFile => ({ filename: 'docs/big.md', status: 'modified', sha });
    expect(addedPrint([doc('x'), big('s1')])).not.toBe(addedPrint([doc('x'), big('s2')]));
    const withRemoved: CompareFile = { ...doc('x'), patch: '@@ -1,2 +1,2 @@\n 前の行\n-消した行\n+x' };
    expect(addedPrint([doc('x')])).not.toBe(addedPrint([withRemoved]));
  });

  test('指紋は、足した行の字と file の名で決まる（文脈の行や順は効かない）', () => {
    const a = [doc('同じ字')];
    const b = [{ ...doc('同じ字'), patch: '@@ -5,1 +9,2 @@\n 別の前の行\n+同じ字' }];
    expect(addedPrint(a)).toBe(addedPrint(b));
    expect(addedPrint(a)).not.toBe(addedPrint([doc('違う字')]));
  });
});

describe('roster ask wording と roster report wording', () => {
  test('head を先に読み、その head の差分を file に書いて、Managing Editor へじかに【ask-wording】を届ける', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')], { body: 'PR の本文の字' });
    const out = await askWording(w.se, { url: PR });
    const [ask] = readWordingAsks(w.se);
    expect(ask).toMatchObject({ n: 1, key: 't-x7k2', url: PR, head: HEAD1, from: 'main', lines: 2 });
    const text = readFileSync(ask!.diff, 'utf8');
    expect(text).toContain(`# 見る head: ${HEAD1}（元: main）`);
    expect(text).toContain('=== PR の本文\n+PR の本文の字');
    expect(text).toContain('=== docs/guide.md\n@@ -1,1 +1,2 @@\n 前の行\n+足した字');
    expect(ask!.ask).toBeDefined();
    expect(out.join('\n')).toContain('【ask-wording】');
    expect(out).toContain('状態: 回答待ち(レビュー): 文言 roster#12');
    // 同じ PR の判定待ちの依頼は、2 度目を断る。
    await expect(askWording(w.se, { url: PR })).rejects.toThrow(/もう頼んであります（#1/);
  });

  test('判定を返すと、記録し、頼んだメンバーへ【wording】を届ける。返していない依頼が無くなれば、常駐の状態を戻す', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-page-'))), 'p.html');
    writeFileSync(html, '<title>判定</title>');
    const url = (await pagePut(w.editor!, html, { kind: 'result' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await expect(reportWording(w.se, { request: 1, verdict: 'approve', url, summary: 'x' })).rejects.toThrow(/Managing Editor が打ちます/);
    await expect(reportWording(w.editor!, { request: 1, verdict: 'ok', url, summary: 'x' })).rejects.toThrow(/--verdict は/);
    await expect(reportWording(w.editor!, { request: 1, verdict: 'approve', url: 'https://example.com/x', summary: 'x' })).rejects.toThrow(/--url は/);
    await expect(reportWording(w.editor!, { request: 9, verdict: 'approve', url, summary: 'x' })).rejects.toThrow(/#9 がありません/);
    const out = await reportWording(w.editor!, { request: 1, verdict: 'concerns', url, summary: '言い回し 1 つ' });
    expect(out.join('\n')).toContain('【wording】');
    expect(out).toContain(`記録した: 依頼 #1 Concerns（見た head: ${HEAD1.slice(0, 12)}）`);
    expect(out).toContain('返していない依頼は無い');
    expect(readWordingAsks(w.se)[0]).toMatchObject({ verdict: 'concerns', page: url, summary: '言い回し 1 つ' });
    await expect(reportWording(w.editor!, { request: 1, verdict: 'approve', url, summary: 'x' })).rejects.toThrow(/もう判定を返しています/);
  });

  test('見直し: 字が前と同じ（rebase だけ）なら前の判定を引き継ぎ、字が替われば前の head からの差分だけを渡す', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-page-'))), 'p.html');
    writeFileSync(html, '<title>判定</title>');
    const url = (await pagePut(w.editor!, html, { kind: 'result' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await reportWording(w.editor!, { request: 1, verdict: 'approve', url, summary: 'よい' });
    // rebase だけ: head は替わったが、足した字は同じ。
    answerPr(w, HEAD2, [{ ...doc('足した字'), patch: '@@ -3,1 +3,2 @@\n 替わった前の行\n+足した字' }]);
    expect((await askWording(w.se, { url: PR }))[0]).toBe(`字が前の依頼 #1 と同じなので、判定 Approved を引き継ぎました（依頼 #2。Managing Editor を通していない。見た head: ${HEAD2.slice(0, 12)}）`);
    expect(readWordingAsks(w.se)[1]).toMatchObject({ n: 2, head: HEAD2, verdict: 'approve', inherited: 1 });
    // 字を足した: 前の head（#2 の head）からの差分だけを渡す。
    const HEAD3 = 'c'.repeat(40);
    answerPr(w, HEAD3, [doc('足した字'), { filename: 'docs/new.md', status: 'added', patch: '@@ -0,0 +1 @@\n+新しい字' }]);
    answerPr(w, HEAD3, [{ filename: 'docs/new.md', status: 'added', patch: '@@ -0,0 +1 @@\n+新しい字' }], { from: HEAD2 });
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD3} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: 'ahead', files: [doc('足した字'), { filename: 'docs/new.md', status: 'added', patch: '@@ -0,0 +1 @@\n+新しい字' }] }), stderr: '' });
    await askWording(w.se, { url: PR });
    const third = readWordingAsks(w.se)[2]!;
    expect(third).toMatchObject({ n: 3, head: HEAD3, from: HEAD2, previous: 2, lines: 1 });
    expect(readFileSync(third.diff, 'utf8')).not.toContain('docs/guide.md');
  });

  test('本文だけを直した見直しは引き継がず、本文だけを渡す（lightboard#205。Managing Editor の相談 #2）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')], { body: '動かす' });
    await askWording(w.se, { url: PR });
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-page-'))), 'p.html');
    writeFileSync(html, '<title>判定</title>');
    const url = (await pagePut(w.editor!, html, { kind: 'result' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await reportWording(w.editor!, { request: 1, verdict: 'reject', url, summary: '本文の題を直す' });
    // head は同じで、PR の本文だけを直した。
    answerPr(w, HEAD1, [doc('足した字')], { body: '動かし方' });
    answerPr(w, HEAD1, [], { from: HEAD1, status: 'identical', body: '動かし方' });
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD1} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: 'ahead', files: [doc('足した字')] }), stderr: '' });
    const out = await askWording(w.se, { url: PR });
    expect(out.some(l => l.startsWith('依頼: #2'))).toBe(true);
    const second = readWordingAsks(w.se)[1]!;
    expect(second).toMatchObject({ n: 2, head: HEAD1, from: HEAD1, previous: 1, lines: 1 });
    expect(second.inherited).toBeUndefined();
    const text = readFileSync(second.diff, 'utf8');
    expect(text).toContain('# file の字は前の依頼から替わっていない。見るのは PR の本文だけ。');
    expect(text).toContain('+動かし方');
    expect(text).not.toContain('docs/guide.md');
    // 本文を空にした: 見る字が無いので、前の判定を引き継ぐ。
    answerPr(w, HEAD1, [doc('足した字')]);
    answerPr(w, HEAD1, [], { from: HEAD1, status: 'identical' });
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD1} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: 'ahead', files: [doc('足した字')] }), stderr: '' });
    await reportWording(w.editor!, { request: 2, verdict: 'approve', url, summary: 'よい' });
    expect((await askWording(w.se, { url: PR }))[0]).toBe(`前の依頼 #2 の後に見る字が無い（file の差分が無く、PR の本文が空）ので、判定 Approved を引き継ぎました（依頼 #3。Managing Editor を通していない。見た head: ${HEAD1.slice(0, 12)}）`);
    expect(readWordingAsks(w.se)[2]).toMatchObject({ n: 3, inherited: 2, verdict: 'approve' });
  });

  test('前が Needs changes で、見る字が無い見直しは引き継がず、消した字で直ったかを見るよう送る（review-19 の提案）', async () => {
    const w = await setup();
    const extra: CompareFile = { filename: 'docs/extra.md', status: 'added', patch: '@@ -0,0 +1 @@\n+直す字' };
    answerPr(w, HEAD1, [doc('足した字'), extra], { body: '題' });
    await askWording(w.se, { url: PR });
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-wording-page-'))), 'p.html');
    writeFileSync(html, '<title>判定</title>');
    const url = (await pagePut(w.editor!, html, { kind: 'result' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    await reportWording(w.editor!, { request: 1, verdict: 'reject', url, summary: 'extra.md と本文を直す' });
    // extra.md の変更を取り消し、本文も消した: 前の head からの差分は extra.md だけで、それは PR の差分に無い。
    answerPr(w, HEAD2, [doc('足した字')]);
    answerPr(w, HEAD2, [{ ...extra, status: 'removed', patch: '@@ -1 +0,0 @@\n-直す字' }], { from: HEAD1 });
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD2} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: 'ahead', files: [doc('足した字')] }), stderr: '' });
    const out = await askWording(w.se, { url: PR });
    expect(out.some(l => l.startsWith('依頼: #2'))).toBe(true);
    const second = readWordingAsks(w.se)[1]!;
    expect(second).toMatchObject({ n: 2, head: HEAD2, from: HEAD1, previous: 1, lines: 0 });
    expect(second.inherited).toBeUndefined();
    const text = readFileSync(second.diff, 'utf8');
    expect(text).toContain('# 前の依頼 #1（Needs changes）の後に足した字は無い。消した字で、前の指摘が直ったかを見る。');
    expect(text).toContain('# 変更を取り消した file: docs/extra.md');
  });

  test('指紋は PR の本文でも替わる（空の行は見ない）', () => {
    expect(addedPrint([doc('x')], '題\n\n本文')).toBe(addedPrint([doc('x')], '題\n本文\n'));
    expect(addedPrint([doc('x')], '題')).not.toBe(addedPrint([doc('x')], '別の題'));
    expect(addedPrint([doc('x')], '')).toBe(addedPrint([doc('x')]));
    expect(addedPrint([doc('x')], '題 \r\n本文')).toBe(addedPrint([doc('x')], '題\n本文'));
  });

  test('Managing Editor が起きていなければ、依頼を残して TPM メンバーへ知らせ、名乗りで渡す', async () => {
    const w = await setup(false);
    answerPr(w, HEAD1, [doc('足した字')]);
    const out = await askWording(w.se, { url: PR });
    expect(out[0]).toBe('Managing Editor が起きていません。依頼 #1 は残しました（起きた時の名乗りで渡る。足した行 1）');
    expect(readWordingAsks(w.se)[0]?.ask).toBeUndefined();
    expect(wordingList(w.se, { open: true })[0]).toMatch(/^#1 返していない https:\/\/github.com\/uraitakahito\/roster\/pull\/12 t-x7k2 .* まだ渡していない$/);
    // 起きたら、名乗りに返していない依頼が出る。
    const root = fakeRoot();
    await editorStart({ ...w.tpm, root }, { wait: 0 });
    const address = w.wire.list().find(s => s.title === 'Managing Editor')?.address ?? '';
    const base = w.role('managing-editor', address);
    const lines = await hello({ ...base, root, env: { ...base.env, ROSTER_ROLE: 'managing-editor' } });
    expect(lines).toContain('返していない文言の確認の依頼（1 件。まだ渡していない物も）:');
  });

  test('見る字が無い PR は対象外と記録し、Managing Editor へ送らない（段 5）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [{ filename: 'pnpm-lock.yaml', status: 'modified', patch: '@@ -1 +1 @@\n-a\n+b' }]);
    const out = await askWording(w.se, { url: PR });
    expect(out[0]).toMatch(/^見る字が無いので、対象外と記録しました（依頼 #1。pnpm-lock.yaml: /);
    expect(readWordingAsks(w.se)[0]).toMatchObject({ n: 1, exempt: true, head: HEAD1 });
    expect(wordingList(w.se, { open: false })[0]).toMatch(/^#1 対象外/);
  });

  test('patch の無い file が在る PR と、compare の file の上限に達した PR は対象外にせず、常駐へ送る（review-9 の指摘 1・2）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [{ filename: 'docs/big.md', status: 'modified', sha: 's1' }]);
    expect((await askWording(w.se, { url: PR })).join('\n')).toContain('【ask-wording】');
    expect(readWordingAsks(w.se)[0]?.exempt).toBeUndefined();
    const many = await setup();
    answerPr(many, HEAD1, Array.from({ length: 300 }, (_, i) => ({ filename: `img/${i}.png`, status: 'added' })));
    expect((await askWording(many.se, { url: PR })).join('\n')).toContain('【ask-wording】');
    expect(readWordingAsks(many.se)[0]?.exempt).toBeUndefined();
  });

  test('allow で通した依頼も、判定が無ければ返していない依頼に残り、head が替われば替わったと記録する（review-9 の指摘 3）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    wordingAllow(w.editor!, 1, { note: '急ぎ' });
    expect(wordingList(w.se, { open: true })[0]).toMatch(/^#1 返していない（通した: Managing Editor「急ぎ」。判定は後で）/);
    answerPr(w, HEAD2, [doc('直した字')]);
    await askWording(w.se, { url: PR });
    expect(readWordingAsks(w.se).map(a => a.superseded)).toEqual([2, undefined]);
  });

  test('roster ask tpm --wording: Needs changes の依頼だけを、番号・判定のページ・PR を付けて上げ、上げた時刻を残す（review-11 の指摘 1）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    await expect(askTpm(w.se, { text: '受けない', waitingFor: 'x', wording: 1 })).rejects.toThrow(/まだ判定が返っていません/);
    const page = await put(w);
    await reportWording(w.editor!, { request: 1, verdict: 'reject', url: page, summary: '直す' });
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'x', wording: 1, review: 1 })).rejects.toThrow(/一緒に書けません/);
    await askTpm(w.se, { text: '用語集の字に合わせた', waitingFor: '文言の判定', wording: 1 });
    const sent = sentLog(w.se.state).filter(l => l.heading === 'ask-tpm').at(-1);
    expect(sent?.text).toContain(`文言の確認 #1（判定: Needs changes。${page}・${PR}）を受けない: 用語集の字に合わせた`);
    expect(readWordingAsks(w.se)[0]?.escalatedAt).toBeDefined();
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'x', wording: 9 })).rejects.toThrow(/自分の課題/);
    answerPr(w, HEAD2, [doc('直した字')]);
    await askWording(w.se, { url: PR });
    await expect(askTpm(w.se, { text: 'x', waitingFor: 'x', wording: 1 })).rejects.toThrow(/同じ PR の依頼 #2 があります/);
  });

  test('上げた後に字が同じ依頼で引き継げば、上げた時刻も写す（review-13 の提案 5）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'reject', url: await put(w), summary: '直す' });
    await askTpm(w.se, { text: '受けない', waitingFor: 'x', wording: 1 });
    answerPr(w, HEAD2, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    const [first, carried] = readWordingAsks(w.se);
    expect(carried).toMatchObject({ n: 2, inherited: 1, verdict: 'reject', escalatedAt: first?.escalatedAt });
  });

  test('Not assessed は引き継がず、差分の起点にもしない（base からの全てを渡す。review-7 の指摘 1）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'not-assessed', url: await put(w), summary: '読めなかった' });
    answerPr(w, HEAD2, [doc('足した字')]);
    answerPr(w, HEAD2, [doc('足した字')], { from: HEAD1 });
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD2} --jq ${WORDING_COMPARE_JQ}`, { status: 0, stdout: JSON.stringify({ status: 'ahead', files: [doc('足した字')] }), stderr: '' });
    const out = await askWording(w.se, { url: PR });
    expect(out.join('\n')).toContain('【ask-wording】');
    expect(readWordingAsks(w.se)[1]).toMatchObject({ n: 2, from: 'main' });
    expect(readWordingAsks(w.se)[1]?.inherited).toBeUndefined();
  });

  test('頼んだメンバーの居場所が閉じていても、判定は記録する（review-7 の指摘 3）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    const seAddress = w.wire.list().find(s => s.title.startsWith('SWE'))?.address ?? '';
    w.wire.stop(seAddress);
    const out = await reportWording(w.editor!, { request: 1, verdict: 'approve', url: await put(w), summary: 'よい' });
    // 送りが落ちれば訳の行、落ちなければ送った行（どちらでも、判定は記録に残る）。
    expect(out[1]).toBe(`記録した: 依頼 #1 Approved（見た head: ${HEAD1.slice(0, 12)}）`);
    expect(readWordingAsks(w.se)[0]?.verdict).toBe('approve');
  });

  test('返る前に head が替われば、古い依頼を替わったと記録して、新しい依頼を出す。同じ head なら断る（review-7 の指摘 5）', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    await expect(askWording(w.se, { url: PR })).rejects.toThrow(/同じ head/);
    answerPr(w, HEAD2, [doc('直した字')]);
    await askWording(w.se, { url: PR });
    expect(readWordingAsks(w.se).map(a => [a.n, a.head, a.superseded])).toEqual([[1, HEAD1, 2], [2, HEAD2, undefined]]);
    expect(wordingList(w.se, { open: true }).map(l => l.split(' ')[0])).toEqual(['#2']);
    await expect(reportWording(w.editor!, { request: 1, verdict: 'approve', url: await put(w), summary: 'x' })).rejects.toThrow(/#2 に替わりました/);
  });

  test('Managing Editor・Auditor・Staff Engineer は頼まない。PR でない URL は断る', async () => {
    const w = await setup();
    await expect(askWording(w.editor!, { url: PR })).rejects.toThrow(/Managing Editor は roster ask wording を打ちません/);
    await expect(askWording(w.se, { url: 'https://example.com/x' })).rejects.toThrow(/github.com の PR の URL/);
    expect(existsSync(join(w.se.state.dir, 'wording', 'asks'))).toBe(false);
  });
});

describe('compare の JSON が字を返さない file を diff の形で取り直す（local-112）', () => {
  const BIG: CompareFile = { filename: 'docs/big.md', status: 'modified', sha: 's1' };
  const diffOf = (line: string): string => [
    'diff --git a/docs/big.md b/docs/big.md',
    'index 1111111..2222222 100644',
    '--- a/docs/big.md',
    '+++ b/docs/big.md',
    '@@ -1,2 +1,2 @@',
    ' 前の段落',
    '-古い段落',
    `+${line}`,
    '',
  ].join('\n');
  const diffKey = (from: string, to: string): string => `gh api repos/uraitakahito/roster/compare/${from}...${to} -H Accept: application/vnd.github.diff`;
  const ok = (stdout: string): { status: number, stdout: string, stderr: string } => ({ status: 0, stdout, stderr: '' });
  const ng = { status: 1, stdout: '', stderr: 'HTTP 406: diff exceeded the maximum number of lines' };
  const diffCalls = (w: World): number => w.calls.filter(c => c.cmd === 'gh' && c.args.includes('Accept: application/vnd.github.diff')).length;

  test('splitDiff: file ごとに最初の @@ からの patch に分け、消した file・binary は入れず、引用した名を解き、空白を含む名の後ろのタブを落とし、hunk の中の +++ は足した行に残す', () => {
    const text = [
      diffOf('新しい段落'),
      'diff --git a/docs/gone.md b/docs/gone.md',
      'deleted file mode 100644',
      '--- a/docs/gone.md',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-消した',
      'diff --git a/img/a.png b/img/a.png',
      'Binary files a/img/a.png and b/img/a.png differ',
      'diff --git "a/docs/\\346\\226\\207.md" "b/docs/\\346\\226\\207.md"',
      'new file mode 100644',
      '--- /dev/null',
      '+++ "b/docs/\\346\\226\\207.md"',
      '@@ -0,0 +1,2 @@',
      '+++i;',
      '+文',
      'diff --git a/docs/a b.md b/docs/a b.md',
      '--- a/docs/a b.md\t',
      '+++ b/docs/a b.md\t',
      '@@ -1 +1 @@',
      '-前',
      '+後',
      '',
    ].join('\n');
    const got = splitDiff(text);
    expect([...got.keys()]).toEqual(['docs/big.md', 'docs/文.md', 'docs/a b.md']);
    expect(got.get('docs/big.md')).toBe('@@ -1,2 +1,2 @@\n 前の段落\n-古い段落\n+新しい段落');
    expect(addedLines(got.get('docs/文.md')!)).toEqual(['++i;', '文']);
    expect(addedLines(got.get('docs/a b.md')!)).toEqual(['後']);
  });

  test('指紋は hunk の切り方でなく足した行・消した行で決まる（JSON の patch と diff の形の patch で同じ）', () => {
    const json = { ...doc('x'), patch: '@@ -1,3 +1,3 @@\n 前の行\n-a\n+b\n 間\n-c\n+d' };
    const split = { ...doc('x'), patch: '@@ -1,2 +1,2 @@\n-a\n+b\n@@ -3,1 +3,1 @@\n-c\n+d' };
    expect(addedPrint([json])).toBe(addedPrint([split]));
  });

  test('patch の無い file を、同じ範囲の diff の形で埋めて送り、見ない file に出さない', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字'), BIG]);
    w.answers.set(diffKey('main', HEAD1), ok(diffOf('新しい段落')));
    await askWording(w.se, { url: PR });
    const [ask] = readWordingAsks(w.se);
    const text = readFileSync(ask!.diff, 'utf8');
    expect(text).toContain('=== docs/big.md\n@@ -1,2 +1,2 @@\n 前の段落\n-古い段落\n+新しい段落');
    expect(text).not.toContain('# 見ない file');
    expect(ask!.lines).toBe(2);
    expect(diffCalls(w)).toBe(1);
  });

  test('途中で切れた patch（行の数が hunk の見出しと合わない）は埋めず、見ない file に残す（review-2 の提案 1）', async () => {
    expect(wholePatch('@@ -1,2 +1,2 @@\n 前の段落\n-古い段落\n+新しい段落')).toBe(true);
    expect(wholePatch('@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file')).toBe(true);
    expect(wholePatch('@@ -1,3 +1,3 @@\n 前の段落\n-古い段落')).toBe(false);
    const w = await setup();
    answerPr(w, HEAD1, [BIG]);
    w.answers.set(diffKey('main', HEAD1), ok(diffOf('新しい段落').replace('@@ -1,2 +1,2 @@', '@@ -1,2 +1,5 @@')));
    await askWording(w.se, { url: PR });
    expect(readFileSync(readWordingAsks(w.se)[0]!.diff, 'utf8')).toContain('# 見ない file: docs/big.md');
  });

  test('patch の無い file が無い PR では diff の形を取らない', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [doc('足した字')]);
    await askWording(w.se, { url: PR });
    expect(diffCalls(w)).toBe(0);
  });

  test('diff の形も字を返さない（上限を越えた）時は、見ない file に残して送る', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [BIG]);
    w.answers.set(diffKey('main', HEAD1), ng);
    expect((await askWording(w.se, { url: PR })).join('\n')).toContain('【ask-wording】');
    const text = readFileSync(readWordingAsks(w.se)[0]!.diff, 'utf8');
    expect(text).toContain('# 見ない file: docs/big.md（GitHub が差分の字を返さない（compare の JSON も diff の形も。binary か大きすぎる））');
  });

  test('大きな文書の字だけを替えた見直しは引き継がず、前の head からの diff の形を渡す（取り直せない時も sha で替わる）', async () => {
    for (const refetch of [true, false]) {
      const w = await setup();
      answerPr(w, HEAD1, [BIG]);
      w.answers.set(diffKey('main', HEAD1), refetch ? ok(diffOf('新しい段落')) : ng);
      await askWording(w.se, { url: PR });
      await reportWording(w.editor!, { request: 1, verdict: 'approve', url: await put(w), summary: 'よい' });
      answerPr(w, HEAD2, [{ ...BIG, sha: 's2' }], { from: HEAD1 });
      answerPr(w, HEAD2, [{ ...BIG, sha: 's2' }]);
      w.answers.set(diffKey('main', HEAD2), refetch ? ok(diffOf('直した段落')) : ng);
      w.answers.set(diffKey(HEAD1, HEAD2), refetch ? ok(diffOf('直した段落').replace('-古い段落', '-新しい段落')) : ng);
      const out = await askWording(w.se, { url: PR });
      expect(out[0]).not.toMatch(/引き継ぎました/);
      const second = readWordingAsks(w.se)[1]!;
      expect(second).toMatchObject({ from: HEAD1, previous: 1 });
      expect(second.inherited).toBeUndefined();
      const text = readFileSync(second.diff, 'utf8');
      if (refetch) expect(text).toContain('-新しい段落\n+直した段落');
      else expect(text).toContain('# 見ない file: docs/big.md');
    }
  });
});

describe('見直しの差分から、main を取り込んで入ったほかの PR の字を除く（Managing Editor の【edit-request】。local-112）', () => {
  const log = (...lines: string[]): CompareFile => ({ filename: 'CHANGELOG.md', status: 'modified', patch: ['@@ -1,1 +1,3 @@', ' # 変更', ...lines].join('\n') });
  const other: CompareFile = { filename: 'docs/other.md', status: 'modified', patch: '@@ -1 +1,2 @@\n 前\n+main の字' };

  test('main の側の行と file は出さず、衝突を解いて足した字と新しく足した字は残し、除いた数を頭に書く', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [log('+私の行')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'concerns', url: await put(w), summary: '言い回し' });
    // main（ほかの PR の行と docs/other.md）を取り込み、衝突を解いて 1 行を書き、直しを 1 行足した。
    answerPr(w, HEAD2, [log('+ほかの行', '+私と main を合わせた行', '+私の直し'), other], { from: HEAD1 });
    answerPr(w, HEAD2, [log('+私の行', '+私と main を合わせた行', '+私の直し')]);
    await askWording(w.se, { url: PR });
    const second = readWordingAsks(w.se)[1]!;
    const text = readFileSync(second.diff, 'utf8');
    expect(text).toContain('+私と main を合わせた行');
    expect(text).toContain('+私の直し');
    // 除いた足した行は、前後の行（頭が空白）として残る。
    expect(text).toContain('\n ほかの行\n');
    expect(text).not.toContain('+ほかの行');
    expect(text).not.toContain('=== docs/other.md');
    expect(text).toContain('# 除いた行: CHANGELOG.md の 1 行（main を取り込んで入った、ほかの PR の字）');
    expect(text).toContain('# 除いた file: docs/other.md（main を取り込んで入った、ほかの PR の変更）');
    expect(second).toMatchObject({ from: HEAD1, previous: 1, lines: 2 });
  });

  test('main を取り込んだだけの見直しは、見る字が無いので前の判定を引き継ぐ', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [log('+私の行')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'approve', url: await put(w), summary: 'よい' });
    answerPr(w, HEAD2, [log('+ほかの行'), other], { from: HEAD1 });
    // 指紋は今の全ての差分で作る。main の行を除いても、この PR の字は前と同じ。
    answerPr(w, HEAD2, [{ ...log('+私の行'), patch: '@@ -1,2 +1,3 @@\n # 変更\n ほかの行\n+私の行' }]);
    expect((await askWording(w.se, { url: PR }))[0]).toMatch(/判定 Approved を引き継ぎました/);
  });

  test('前に足した字を消した行は残す（Needs changes の直し）。main が消した行は除く', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [log('+私の行', '+残す行')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'reject', url: await put(w), summary: '直す' });
    // 足した行の無い file は見ない file にもならずに外れる（pickFiles の前からの振る舞い）ので、直した行も 1 つ足す。
    answerPr(w, HEAD2, [log('-私の行', '+直した行', '+ほかの行', '-main が消した行')], { from: HEAD1 });
    answerPr(w, HEAD2, [log('+残す行', '+直した行')]);
    await askWording(w.se, { url: PR });
    const text = readFileSync(readWordingAsks(w.se)[1]!.diff, 'utf8');
    expect(text).toContain('-私の行');
    expect(text).not.toContain('main が消した行');
    expect(text).not.toContain('+ほかの行');
    expect(text).toContain('# 除いた行: CHANGELOG.md の 2 行');
  });

  test('前の head までの差分を読めない時は、今までどおり file だけを除き、その事を頭に書く', async () => {
    const w = await setup();
    answerPr(w, HEAD1, [log('+私の行')]);
    await askWording(w.se, { url: PR });
    await reportWording(w.editor!, { request: 1, verdict: 'concerns', url: await put(w), summary: 'x' });
    answerPr(w, HEAD2, [log('+ほかの行', '+私の直し'), other], { from: HEAD1 });
    answerPr(w, HEAD2, [log('+私の行', '+私の直し')]);
    w.answers.set(`gh api repos/uraitakahito/roster/compare/main...${HEAD1} --jq ${WORDING_COMPARE_JQ}`, { status: 1, stdout: '', stderr: 'HTTP 502' });
    await askWording(w.se, { url: PR });
    const text = readFileSync(readWordingAsks(w.se)[1]!.diff, 'utf8');
    expect(text).toContain('# 前の head までの差分を読めないので、main を取り込んで入った行は除いていない（file だけを除いた）');
    expect(text).toContain('+ほかの行');
    expect(text).not.toContain('=== docs/other.md');
  });
});
