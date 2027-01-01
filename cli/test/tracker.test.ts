import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { ConfigSource, Tracker as TrackerName } from '../src/config.ts';
import type { Exec, ExecOptions, ExecResult } from '../src/exec.ts';
import { TpmError } from '../src/skill-sets.ts';
import { adfToText, noteToAdf } from '../src/tracker/adf.ts';
import { GithubTracker, noteToMarkdown } from '../src/tracker/github.ts';
import { JiraTracker } from '../src/tracker/jira.ts';
import { route, RoutedTracker } from '../src/tracker/routed.ts';
import type { Note, Tracker } from '../src/tracker/types.ts';

const URL = 'https://claude.ai/artifact/abc';
const note: Note = {
  kind: '計画',
  role: 'Software Engineer',
  summary: '案 B の計画（PR 2 本）',
  links: [{ label: '計画', url: URL }],
  points: ['<要点>'],
};

/** 打たれた命令を覚える偽の exec。seen は、命令が打たれた時にその引数のファイルを読んだ中身。 */
function fake(result: Partial<ExecResult> = {}) {
  const calls: { cmd: string, args: string[], options?: ExecOptions }[] = [];
  const seen: string[] = [];
  const exec: Exec = (cmd, args, options) => {
    calls.push({ cmd, args, ...(options === undefined ? {} : { options }) });
    const file = args.at(-1);
    if (file !== undefined && file.startsWith('/') && existsSync(file)) seen.push(readFileSync(file, 'utf8'));
    return { status: 0, stdout: '', stderr: '', ...result };
  };
  return { exec, calls, seen };
}

/** origin を `https://github.com/example-org/r.git` と答える偽の gh（git remote get-url は calls に数えない）。gh issue の命令は、全てこの repo を -R で名指す（t-24xf）。 */
function github(result: Partial<ExecResult> = {}) {
  const made = fake(result);
  const exec: Exec = (cmd, args, options) => cmd === 'git' ? { status: 0, stdout: 'https://github.com/example-org/r.git\n', stderr: '' } : made.exec(cmd, args, options);
  return { ...made, exec };
}

describe('ADF', () => {
  test('記録は段落だけの ADF になり、リンクは字も href も URL', () => {
    expect(noteToAdf(note)).toEqual({
      type: 'doc',
      version: 1,
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: '【計画】Software Engineer: 案 B の計画（PR 2 本）' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '計画: ' },
            { type: 'text', text: URL, marks: [{ type: 'link', attrs: { href: URL } }] },
          ],
        },
        { type: 'paragraph', content: [{ type: 'text', text: '<要点>' }] },
      ],
    });
  });

  test('ADF を、段落を改行でつないだ字に戻せる', () => {
    expect(adfToText(noteToAdf(note))).toBe(`【計画】Software Engineer: 案 B の計画（PR 2 本）\n計画: ${URL}\n<要点>`);
    expect(adfToText(null)).toBe('');
  });

  test('リストは「- 」「1. 」の行にし、入れ子は字下げし、字が URL でないリンクは URL を添える', () => {
    const p = (...content: unknown[]) => ({ type: 'paragraph', content });
    const t = (text: string) => ({ type: 'text', text });
    const item = (...content: unknown[]) => ({ type: 'listItem', content });
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [t('条件')] },
        p(t('次のもの。'), { type: 'hardBreak' }, t('二行目')),
        {
          type: 'orderedList',
          attrs: { order: 1 },
          content: [
            item(p(t('軽い'))),
            item(p(t('並べる')), { type: 'bulletList', content: [item(p(t('時系列')))] }),
          ],
        },
        p({ type: 'text', text: '依頼書', marks: [{ type: 'link', attrs: { href: 'http://x/b.html' } }] }, t(' と '), { type: 'mention', attrs: { text: '@PM' } }),
      ],
    };
    expect(adfToText(doc)).toBe('## 条件\n次のもの。\n二行目\n1. 軽い\n2. 並べる\n   - 時系列\n依頼書（http://x/b.html） と @PM');
  });
});

describe('JiraTracker', () => {
  test('Jira の Key だけを自分の物とする', () => {
    const jira = new JiraTracker(fake().exec);
    expect(['AI-12', 'AB2-1'].map(k => jira.owns(k))).toEqual([true, true]);
    expect(['t-same-se', 'gh-12', 'ai-12', '12'].map(k => jira.owns(k))).toEqual([false, false, false, false]);
    // ローカルの課題の Key は、大文字で書いても Jira に回さない（t-ga44）。
    expect(['local-1', 'LOCAL-1', 'Local-12'].map(k => jira.owns(k))).toEqual([false, false, false]);
  });

  test('comment は ADF をファイルで渡し、後でファイルを消す', async () => {
    const { exec, calls, seen } = fake();
    await new JiraTracker(exec).comment('AI-12', note);
    expect(calls[0]?.cmd).toBe('acli');
    expect(calls[0]?.args.slice(0, 7)).toEqual(['jira', 'workitem', 'comment', 'create', '--key', 'AI-12', '--body-file']);
    expect(JSON.parse(seen[0] ?? '')).toEqual(noteToAdf(note));
    expect(existsSync(calls[0]?.args.at(-1) ?? '')).toBe(false);
  });

  test('view は題・状態・本文・コメントを、ADF を字にして返す', async () => {
    const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '本文' }] }] };
    const { exec, calls } = fake({
      stdout: JSON.stringify({
        key: 'AI-14',
        fields: {
          summary: 'Artifact を見る UI',
          status: { name: '未着手' },
          description: body,
          comment: { comments: [{ id: '1', body, author: { displayName: 'PM' }, created: '2026-11-20T10:00:00.000+0900' }] },
        },
      }),
    });
    expect(await new JiraTracker(exec).view('AI-14')).toEqual({
      key: 'AI-14',
      tool: 'Jira',
      title: 'Artifact を見る UI',
      status: '未着手',
      body: '本文',
      comments: [{ id: '1', text: '本文', author: 'PM', created: '2026-11-20T10:00:00.000+0900' }],
    });
    expect(calls[0]?.args).toEqual(['jira', 'workitem', 'view', 'AI-14', '--fields', 'summary,status,description,comment', '--json']);
  });

  test('close は状態を読み、済んでいなければ 完了 に進める', async () => {
    const { exec, calls } = viewing('進行中', 'indeterminate');
    expect(await new JiraTracker(exec).close('AI-12')).toEqual({ from: '進行中', changed: true });
    expect(calls.map(c => c.args)).toEqual([
      ['jira', 'workitem', 'view', 'AI-12', '--fields', 'status', '--json'],
      ['jira', 'workitem', 'transition', '--key', 'AI-12', '--status', '完了', '--yes'],
    ]);
  });

  test('close は、状態の種類が done（済みの名が違っても）なら替えない（打ち直しを何度打っても同じ）', async () => {
    const { exec, calls } = viewing('Done', 'done');
    expect(await new JiraTracker(exec).close('AI-12')).toEqual({ from: 'Done', changed: false });
    expect(calls).toHaveLength(1);
  });

  test('close で view の出力が JSON でなければ TpmError（【end】を止めない誤りにする）', async () => {
    await expect(new JiraTracker(fake({ stdout: '<html>502</html>' }).exec).close('AI-12')).rejects.toThrow(/出力が JSON ではありません/);
  });

  test('acli が失敗したら TpmError', async () => {
    await expect(new JiraTracker(fake({ status: 1, stderr: 'not found\n' }).exec).close('AI-999')).rejects.toThrow(TpmError);
  });

  /** view が状態だけを返す偽の acli。 */
  const viewing = (name: string, key?: string) => fake({ stdout: JSON.stringify({ fields: { status: { name, ...(key === undefined ? {} : { statusCategory: { key } }) } } }) });

  test('start は、状態の種類が new（To Do・未着手）の時だけ 進行中 に進める', async () => {
    const { exec, calls } = viewing('To Do', 'new');
    expect(await new JiraTracker(exec).start('AI-12')).toEqual({ from: 'To Do', changed: true });
    expect(calls.map(c => c.args)).toEqual([
      ['jira', 'workitem', 'view', 'AI-12', '--fields', 'status', '--json'],
      ['jira', 'workitem', 'transition', '--key', 'AI-12', '--status', '進行中', '--yes'],
    ]);
  });

  test.each([
    ['進行中', 'indeterminate', 'started'],
    ['完了', 'done', 'done'],
    ['不明', undefined, 'unknown'],
  ] as const)('start は %s（%s）を替えない', async (name, key, skipped) => {
    const { exec, calls } = viewing(name, key);
    expect(await new JiraTracker(exec).start('AI-12')).toEqual({ from: name, changed: false, skipped });
    expect(calls).toHaveLength(1);
  });

  test('start の dryRun は、替えるはずの時も transition を打たない', async () => {
    const { exec, calls } = viewing('未着手', 'new');
    expect(await new JiraTracker(exec).start('HEXASCOPE-4', true)).toEqual({ from: '未着手', changed: true });
    expect(calls).toHaveLength(1);
  });
});

describe('GithubTracker', () => {
  test('記録は段落を空行で分けた Markdown', () => {
    expect(noteToMarkdown(note)).toBe(`【計画】Software Engineer: 案 B の計画（PR 2 本）\n\n計画: ${URL}\n\n<要点>`);
  });

  test('gh-12・#12・12 を自分の Key とする', () => {
    const github = new GithubTracker(fake().exec, '/w');
    expect(['gh-12', 'GH-12', '#12', '12'].map(k => github.owns(k))).toEqual([true, true, true, true]);
    expect(['AI-12', 't-x7k2', 'gh-'].map(k => github.owns(k))).toEqual([false, false, false]);
  });

  test('comment は project の folder で、本文を標準入力で渡す', async () => {
    const { exec, calls } = fake({ stdout: 'git@github.com:Example-Org/r.git\n' });
    await new GithubTracker(exec, '/w').comment('gh-12', note);
    // 書く先は origin の repo を -R で名指す（gh が upstream・GH_REPO・set-default で別の repo を選ばない。記録を当てた的と同じ。t-24xf）。
    expect(calls[0]).toEqual({ cmd: 'git', args: ['remote', 'get-url', 'origin'], options: { cwd: '/w' } });
    expect(calls[1]).toEqual({ cmd: 'gh', args: ['issue', 'comment', '12', '--body-file', '-', '-R', 'example-org/r'], options: { cwd: '/w', input: noteToMarkdown(note) } });
  });

  test('view は題・状態・URL・本文・コメントを返す', async () => {
    const { exec, calls } = github({
      stdout: JSON.stringify({ title: 'T', state: 'OPEN', url: 'https://github.com/o/r/issues/12', body: 'B', comments: [{ id: 'IC_1', body: 'c', author: { login: 'pm' }, createdAt: '2026-11-20T01:00:00Z' }] }),
    });
    expect(await new GithubTracker(exec, '/w').view('#12')).toEqual({
      key: 'gh-12',
      tool: 'GitHub の Issue',
      title: 'T',
      status: 'OPEN',
      url: 'https://github.com/o/r/issues/12',
      body: 'B',
      comments: [{ id: 'IC_1', text: 'c', author: 'pm', created: '2026-11-20T01:00:00Z' }],
    });
    expect(calls[0]).toEqual({ cmd: 'gh', args: ['issue', 'view', '12', '--json', 'title,state,url,body,comments', '-R', 'example-org/r'], options: { cwd: '/w' } });
  });

  test('close は状態を読み、開いていれば completed で閉じる。閉じていれば替えない', async () => {
    // 読む・閉じる Issue も、記録を書く Issue と同じ repo を -R で名指す（review-8）。
    const open = github({ stdout: JSON.stringify({ state: 'OPEN' }) });
    expect(await new GithubTracker(open.exec, '/w').close('12')).toEqual({ from: 'OPEN', changed: true });
    expect(open.calls.map(c => c.args)).toEqual([['issue', 'view', '12', '--json', 'state', '-R', 'example-org/r'], ['issue', 'close', '12', '--reason', 'completed', '-R', 'example-org/r']]);
    const closed = github({ stdout: JSON.stringify({ state: 'CLOSED' }) });
    expect(await new GithubTracker(closed.exec, '/w').close('12')).toEqual({ from: 'CLOSED', changed: false });
    expect(closed.calls).toHaveLength(1);
  });

  test('start は何も打たない（Issue は「進行中」を持たない）', async () => {
    const { exec, calls } = fake();
    expect(await new GithubTracker(exec, '/w').start('gh-12')).toEqual({ from: '', changed: false, skipped: 'unsupported' });
    expect(calls).toHaveLength(0);
  });

  test('Key の形が違えば gh を打たずに TpmError', async () => {
    const { exec, calls } = fake();
    await expect(new GithubTracker(exec, '/w').close('AI-12')).rejects.toThrow(/gh-12 の形/);
    expect(calls).toHaveLength(0);
  });
});

/** tracker を宣言した設定（/w/<name> の folder）。 */
const source = (name: string, tracker: TrackerName): ConfigSource =>
  ({ name, dir: `/w/${name}`, file: `/w/${name}/.claude/roles/config.jsonc`, exists: true, written: ['tracker'], config: { tracker, transport: 'herdr', infra: {}, mcp: {}, mcpGuard: {}, roles: {} } });

describe('route・RoutedTracker', () => {
  const jira = source('skills', 'jira');
  const web = source('web', 'github');

  test('Key の形で道具を選ぶ。gh は、github を宣言した設定の folder で打つ', async () => {
    const { exec: base, calls } = fake({ stdout: '{}' });
    // git remote get-url（記録の書く先の repo）だけは URL を返す。
    const exec: Exec = (cmd, args, options) => cmd === 'git' ? { status: 0, stdout: 'https://github.com/example-org/web.git\n', stderr: '' } : base(cmd, args, options);
    const trackers = { jira: [jira], github: [web] };
    expect(route(trackers, exec, 'AI-12')).toEqual({ tool: 'jira', source: jira });
    expect(route(trackers, exec, 'gh-12')).toEqual({ tool: 'github', source: web });
    expect(route(trackers, exec, 't-x7k2')).toBeUndefined();
    // ローカルの課題の Key は、設定に依らず道具 local（Jira の形 LOCAL-1 より先に見る。t-ga44）。
    expect(route(trackers, exec, 'local-1')).toEqual({ tool: 'local' });
    expect(route(trackers, exec, 'LOCAL-1')).toEqual({ tool: 'local' });
    expect(route({ jira: [], github: [] }, exec, 'local-1')).toEqual({ tool: 'local' });
    const tracker = new RoutedTracker(trackers, exec);
    await tracker.comment('gh-12', note);
    await tracker.close('AI-12');
    expect(calls.map(c => [c.cmd, c.options?.cwd])).toEqual([['gh', '/w/web'], ['acli', undefined], ['acli', undefined]]);
  });

  test('githubRepo は、GitHub の Issue の Key にだけ、gh を打つ folder の origin の repo を返す（記録を書く前の当ての的と書く先。t-24xf）。読めなければ書かない', async () => {
    const { exec, calls } = fake({ stdout: 'https://github.com/example-org/web.git\n' });
    const tracker = new RoutedTracker({ jira: [jira], github: [web] }, exec);
    expect(await tracker.githubRepo('gh-12')).toBe('example-org/web');
    expect(calls.at(-1)?.options?.cwd).toBe('/w/web');
    expect(await tracker.githubRepo('AI-12')).toBeUndefined();
    expect(await new GithubTracker(exec, '/w').githubRepo('AI-12')).toBeUndefined();
    const none = fake({ status: 2, stdout: '' });
    await expect(new GithubTracker(none.exec, '/w').githubRepo('gh-12')).rejects.toThrow(/GitHub の Issue の repo を読めません/);
    await expect(new GithubTracker(none.exec, '/w').comment('gh-12', note)).rejects.toThrow(TpmError);
    expect(none.calls.filter(c => c.cmd === 'gh')).toHaveLength(0);
  });

  test('宣言した設定が無い道具の Key は持たず、何も打たない', async () => {
    const { exec, calls } = fake();
    const onlyJira = new RoutedTracker({ jira: [jira], github: [] }, exec);
    expect(onlyJira.owns('AI-12')).toBe(true);
    expect(onlyJira.owns('gh-12')).toBe(false);
    const none = new RoutedTracker({ jira: [], github: [] }, exec);
    expect(none.owns('AI-12')).toBe(false);
    await expect(none.view('AI-12')).rejects.toThrow(TpmError);
    await expect(none.comment('gh-12', note)).rejects.toThrow(/課題管理の課題ではありません: gh-12/);
    expect(calls).toHaveLength(0);
  });

  test('ローカルの課題の Key は、設定に依らず道具 local に渡し、記録（コメント）を持たないと答える（t-ga44）', async () => {
    const { exec, calls } = fake();
    const seen: string[] = [];
    const local: Tracker = {
      owns: () => true,
      keepsNotes: () => false,
      view: key => Promise.resolve({ key, tool: 'local-issues', title: '作り物の題', status: '未着手', body: '', comments: [] }),
      comment: () => Promise.reject(new TpmError('書かない')),
      start: (key) => {
        seen.push(`start ${key}`);
        return Promise.resolve({ from: '未着手', changed: true });
      },
      close: (key) => {
        seen.push(`close ${key}`);
        return Promise.resolve({ from: '進行中', changed: true });
      },
    };
    const tracker = new RoutedTracker({ jira: [jira], github: [] }, exec, undefined, () => local);
    expect(['local-1', 'LOCAL-1'].map(k => tracker.owns(k))).toEqual([true, true]);
    expect(['local-1', 'AI-12', 'gh-12'].map(k => tracker.keepsNotes(k))).toEqual([false, true, true]);
    expect((await tracker.view('LOCAL-1')).title).toBe('作り物の題');
    await tracker.start('local-1');
    await tracker.close('local-1');
    expect(seen).toEqual(['start local-1', 'close local-1']);
    expect(await tracker.githubRepo('local-1')).toBeUndefined();
    expect(calls).toHaveLength(0);
    // 道具を渡さずに作った物は、Key は持つが読まない
    await expect(new RoutedTracker({ jira: [], github: [] }, exec).view('local-1')).rejects.toThrow(/ローカルの課題（local-issues）の道具を渡していません/);
  });

  test('github を宣言した設定が 2 つ以上なら、gh- の Key は止まる（Jira の Key は通る）', () => {
    const { exec, calls } = fake();
    const tracker = new RoutedTracker({ jira: [jira], github: [web, source('api', 'github')] }, exec);
    expect(() => tracker.owns('gh-12')).toThrow(/どの repo の Issue かが決まりません.*\/w\/web\/\.claude\/roles\/config\.jsonc・\/w\/api\/\.claude\/roles\/config\.jsonc.*folders で/);
    expect(tracker.owns('AI-12')).toBe(true);
    expect(tracker.owns('t-x7k2')).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
