import { describe, expect, test } from 'vitest';
import { issueView } from '../src/commands/issue.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { TpmError } from '../src/skill-sets.ts';
import { world } from './helpers.ts';

/** 打たれた命令を覚え、決めた出力を返す偽の exec。 */
function fake(result: Partial<ExecResult>) {
  const calls: { cmd: string, args: string[] }[] = [];
  const exec: Exec = (cmd, args) => {
    calls.push({ cmd, args });
    return { status: 0, stdout: '', stderr: '', ...result };
  };
  return { exec, calls };
}

const JIRA = JSON.stringify({
  key: 'AI-14',
  fields: {
    summary: 'Artifact を見る UI',
    status: { name: '未着手' },
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '本文' }] }] },
    comment: { comments: [] },
  },
});

describe('roster issue view', () => {
  test('課題管理が none の project でも、Jira の Key なら acli で読む', async () => {
    const { exec, calls } = fake({ stdout: JIRA });
    const ctx = { ...world().tpm, exec };
    expect(await issueView(ctx, 'AI-14')).toEqual([
      '課題: AI-14（Jira）',
      '題: Artifact を見る UI',
      '状態: 未着手',
      '--- 本文',
      '本文',
      '--- コメント: 無し',
    ]);
    expect(calls[0]?.cmd).toBe('acli');
  });

  test('GitHub の Issue の Key なら gh で読み、URL とコメントの書き手を出す', async () => {
    const { exec, calls } = fake({
      stdout: JSON.stringify({ title: 'T', state: 'OPEN', url: 'https://github.com/o/r/issues/12', body: '', comments: [{ id: 'IC_1', body: 'c', author: { login: 'pm' }, createdAt: '2026-11-20T01:00:00Z' }] }),
    });
    // gh issue は origin の repo を -R で名指す（t-24xf）。git remote get-url origin には作り物の repo を返す。
    const withOrigin: Exec = (cmd, args, options) => cmd === 'git' ? { status: 0, stdout: 'https://github.com/example-org/r.git\n', stderr: '' } : exec(cmd, args, options);
    expect(await issueView({ ...world().tpm, exec: withOrigin }, 'gh-12')).toEqual([
      '課題: gh-12（GitHub の Issue）',
      '題: T',
      '状態: OPEN',
      'URL: https://github.com/o/r/issues/12',
      '--- 本文',
      '（無し）',
      '--- コメント 1（pm・2026-11-20T01:00:00Z）',
      'c',
    ]);
    expect(calls[0]?.cmd).toBe('gh');
  });

  test('t- の Key は道具を打たずに止まる', async () => {
    const { exec, calls } = fake({});
    await expect(issueView({ ...world().tpm, exec }, 't-x7k2')).rejects.toThrow(/課題管理の課題の Key ではありません/);
    expect(calls).toHaveLength(0);
  });

  test('道具が失敗したら、認証を確かめる命令を添えて止まる', async () => {
    const { exec } = fake({ status: 1, stderr: 'unauthorized' });
    const run = () => issueView({ ...world().tpm, exec }, 'AI-14');
    await expect(run()).rejects.toThrow(TpmError);
    await expect(run()).rejects.toThrow(/unauthorized[\s\S]*acli jira auth status/);
  });

  test('ローカルの課題の Key（大文字で書いても）は、設定に依らず local-issues から読み、acli・gh を打たない（t-ga44）', async () => {
    const { exec, calls } = fake({});
    const w = world();
    w.localIssues.add({ title: '作り物のローカルの課題', body: '作り物の本文', status: 'in_progress' });
    for (const key of ['local-1', 'LOCAL-1']) {
      expect(await issueView({ ...w.tpm, exec }, key)).toEqual([
        '課題: local-1（local-issues）',
        '題: 作り物のローカルの課題',
        '状態: 進行中',
        '--- 本文',
        '作り物の本文',
        '--- コメント: 無し',
      ]);
    }
    expect(calls).toHaveLength(0);
  });

  test('無いローカルの課題は、local-issues の訳で止まり、acli の認証の案内を足さない', async () => {
    const e = await issueView(world().tpm, 'local-9').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(TpmError);
    expect((e as Error).message).toMatch(/local-issues が断りました（404）/);
    expect((e as Error).message).not.toMatch(/acli/);
  });
});
