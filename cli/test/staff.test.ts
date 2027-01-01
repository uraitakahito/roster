// Staff Engineer メンバー（課題ごとの、読むだけのメンバー）: 名簿の Key・起こし方・閉じ方・打てない命令・ページの置き先・castlist の名。
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { placeDir } from '../src/review-place.ts';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { memberOf, memberPrefix } from '../src/castlist.ts';
import { askHuman, askTpm, dismiss, notify, reportDocFix, reportDone, reportEnd, reportIncident, reportMerged } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { reviewCli } from '../src/commands/review.ts';
import { hello } from '../src/commands/role-side.ts';
import { collect } from '../src/commands/timeline.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import type { Context } from '../src/context.ts';
import { ROLES } from '../src/protocol.ts';
import { addReview } from '../src/reviews.ts';
import { readRole, requireRole, staffKey, subjectOf } from '../src/roster.ts';
import { claudeArgs } from '../src/run-role.ts';
import { BRIEF, staffRoot, withPort, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };
const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
const STAFF = { role: 'staff-engineer', wait: 0 } as const;
/** 見てもらう物（課題のメンバーが置いた計画のページ）。 */
const PLAN = 'http://127.0.0.1:8801/p/AI-8/plan-1.html';
const PR = 'https://github.com/o/r/pull/7';

/** TPM メンバーと AI-8 の Software Engineer メンバー（file:1）が名乗った世界。w.tpm は、Staff Engineer メンバーの skill が在る root の TPM メンバー。 */
async function started(config: Record<string, unknown> = {}, issue?: string): Promise<World & { se: Context }> {
  const w = world(config);
  const tpm = { ...w.tpm, root: staffRoot() };
  await hello(tpm, TPM);
  await assign(tpm, 'AI-8', { ...SE, ...(issue === undefined ? {} : { issue }) });
  const se = w.role('AI-8', 'file:1');
  await hello(se);
  // 返っていないレビューの頼みが 1 つある（Staff Engineer メンバーはまだ居ない。TPM メンバーの roster assign --role staff-engineer は、この形のメンバーを起こす）。
  addReview(tpm, { key: 'AI-8', url: PLAN, by: 'SWE AI-8: 計画と実装' });
  return { ...w, tpm, se };
}

/** started に、AI-8 の Staff Engineer メンバー（file:2）を起こして名乗らせた世界。 */
async function reviewed(config: Record<string, unknown> = {}, issue?: string): Promise<World & { se: Context, staff: Context }> {
  const w = await started(config, issue);
  await assign(w.tpm, 'AI-8', STAFF);
  const base = w.role('AI-8.staff', 'file:2');
  const staff = { ...base, env: { ...base.env, ROSTER_ROLE: 'staff-engineer' } };
  await hello(staff);
  return { ...w, staff };
}

/** メンバーに付く、メッセージを渡す hook（guardSettings）。待つ命令は背景で動く。 */
const WAITING = { type: 'command', async: true, asyncRewake: true, timeout: 86400, command: '/r/cli/bin/roster mail wait' };
/** 圧縮の時だけ、読み直す物を出す hook（SessionStart の別の項）。 */
const AFTER_COMPACT = { matcher: 'compact', hooks: [{ type: 'command', command: '/r/cli/bin/roster after-compact' }] };
const GATE = [{ matcher: 'Bash', hooks: [{ type: 'command', command: '/r/cli/bin/roster mail gate' }] }];
const MAIL_HOOKS = { PostToolUse: GATE, PostToolUseFailure: GATE, Stop: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail claim --keep || true' }, WAITING, { type: 'command', async: true, timeout: 120, command: '/r/cli/bin/roster reads sync || true' }] }], UserPromptSubmit: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail prompt' }] }] };

describe('名簿の Key', () => {
  test('Staff Engineer メンバーの Key は <課題の Key>.staff。課題の Key は subject に持つ', () => {
    expect(staffKey('AI-8')).toBe('AI-8.staff');
    expect(subjectOf({ key: 'AI-8.staff', subject: 'AI-8' })).toBe('AI-8');
    expect(subjectOf({ key: 'AI-8' })).toBe('AI-8');
  });
});

describe('roster assign --role staff-engineer', () => {
  test('--code-mode は断り、メンバーを起こさない（launchStaff は名簿に残さないので、黙って外れないように。AI-60 の review-6）', async () => {
    const w = await started();
    await expect(assign(w.tpm, 'AI-8', { ...STAFF, codeMode: true })).rejects.toThrow('Staff Engineer メンバーは Code Mode で起こせません');
    expect(readRole(w.tpm, 'AI-8.staff')).toBeUndefined();
  });

  test('Staff Engineer メンバーを起こしても、課題の状態は見ない（課題のメンバーの側で進行中になる）', async () => {
    const w = await started({ tracker: 'jira' }, 'AI-8');
    w.calls.length = 0;
    await assign(w.tpm, 'AI-8', STAFF);
    // 課題の写しのために読むだけ（状態だけの view と transition は打たない）
    expect(w.calls.filter(c => c.cmd === 'acli').map(c => c.args.slice(2, 6))).toEqual([['view', 'AI-8', '--fields', 'summary,status,description,comment']]);
  });

  test('課題のメンバーの隣に、別の名簿の行で起こす。題は レビュー <課題の Key>: <見る物>、既定は Opus 5.5・high', async () => {
    const w = await started({ tracker: 'jira' }, 'AI-8');
    const out = await assign(w.tpm, 'AI-8', STAFF);
    expect(out[0]).toBe('起こした: レビュー AI-8: 計画 plan-1（file:2・Opus 5.5 · high）');
    expect(requireRole(w.tpm, 'AI-8.staff')).toMatchObject({ key: 'AI-8.staff', subject: 'AI-8', role: 'staff-engineer', title: 'レビュー AI-8: 計画 plan-1', issue: 'AI-8', model: 'claude-opus-5-5', effort: 'high', permissionMode: 'bypassPermissions', address: 'file:2' });
    // 課題のメンバーの行は変わらない
    expect(requireRole(w.tpm, 'AI-8')).toMatchObject({ role: 'software-engineer', address: 'file:1' });
    expect((await roles(w.tpm)).filter(l => l.startsWith('- ')).map(l => l.split('  ').slice(0, 2).join('  '))).toEqual(['- AI-8  SWE AI-8: 計画と実装', '- AI-8.staff  レビュー AI-8: 計画 plan-1']);
    // Staff Engineer メンバーは紫の帯、課題のメンバーは緑の帯。見てほしい所の無い頼みは、説明を付けない
    expect(w.wire.look('file:2')).toEqual({ title: 'レビュー AI-8: 計画 plan-1', color: 'Purple' });
    expect(w.wire.look('file:1')).toEqual({ title: 'SWE AI-8: 計画と実装', color: 'Green' });
  });

  test('色を付けられなくても止めない。宛先は名簿に書き、1 行で知らせる', async () => {
    const w = await started();
    const tpm = withPort(w.tpm, {
      present: () => {
        throw new Error('unknown color');
      },
    });
    const out = await assign(tpm, 'AI-8', STAFF);
    expect(out[0]).toBe('起こした: レビュー AI-8: 計画 plan-1（file:2・Opus 5.5 · high）');
    expect(out).toContain('居場所の色（Purple）・印（🔍）を付けられなかった: unknown color');
    expect(requireRole(w.tpm, 'AI-8.staff').address).toBe('file:2');
  });

  test('Staff Engineer メンバーの題は命令が作るので、--title は止める（黙って捨てない）', async () => {
    const w = await started();
    await expect(assign(w.tpm, 'AI-8', { ...STAFF, title: 'レビュー' })).rejects.toThrow(/Staff Engineer メンバーの題は、レビューの頼みから命令が作ります。--title は書かないでください/);
    expect(w.wire.list().map(s => s.address)).toEqual(['file:1']);
  });

  test('model などは 旗 > config.jsonc の staff-engineer の欄 > 役割の既定', async () => {
    const w = await started({ 'staff-engineer': { model: 'claude-fable-5-2' } });
    await assign(w.tpm, 'AI-8', { ...STAFF, effort: 'max' });
    expect(requireRole(w.tpm, 'AI-8.staff')).toMatchObject({ model: 'claude-fable-5-2', effort: 'max' });
  });

  test('Codex を選んだ課題は、置き場が揃っていなければ起こさずに止まる。名指し（roster review cli）は設定に勝つ（AI-82）', async () => {
    const w = await started({ 'staff-engineer': { cli: 'codex' } });
    const pages = w.store.pages.size;
    // 置き場の環境変数が無ければ、~/.codex へ落ちずに止まる。
    await expect(assign(w.tpm, 'AI-8', STAFF)).rejects.toThrow(/staff-engineer を Codex で起こす設定ですが、この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~\/\.codex は使いません）/);
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    const tpm = { ...w.tpm, env: { ...w.tpm.env, CODEX_HOME: home } };
    await expect(assign(tpm, 'AI-8', STAFF)).rejects.toThrow(/login の印（auth\.json）がありません/);
    // 止まった回は、依頼書を置かず、メンバーも起こさない。
    expect(w.store.pages.size).toBe(pages);
    expect(w.wire.list().map(s => s.address)).toEqual(['file:1']);
    // claude と名指した課題は、設定が codex でも Claude Code で起きる。
    expect(reviewCli(tpm, 'AI-8', 'claude')).toEqual(['AI-8 のレビューのメンバーを Claude Code で起こすと名簿に書いた（設定の staff-engineer.cli より先に効く）', '次に Staff Engineer メンバーを起こす時（roster ask review）から効く']);
    await assign(tpm, 'AI-8', STAFF);
    const record = requireRole(tpm, 'AI-8.staff');
    expect(record).toMatchObject({ role: 'staff-engineer', address: 'file:2' });
    // Claude Code で起こした行には、Codex の欄を書かない（今までの行と同じ）。
    expect(Object.keys(record).filter(k => k === 'cli' || k.startsWith('codex'))).toEqual([]);
  });

  test('置き場が揃っていれば、Codex を選んだ課題の Staff Engineer メンバーを起こし、名簿の行に cli と Codex の model・effort を書く（AI-82）', async () => {
    const w = await started({ 'staff-engineer': { cli: 'codex', codexModel: 'gpt-x' } });
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    writeFileSync(join(home, 'auth.json'), '{}');
    const tpm = { ...w.tpm, env: { ...w.tpm.env, CODEX_HOME: home } };
    const out = await assign(tpm, 'AI-8', STAFF);
    // 起こした行は、名簿の Claude Code の model（Opus 5.5 · high）でなく、Codex CLI と渡す model を出す。
    expect(out[0]).toBe('起こした: レビュー AI-8: 計画 plan-1（file:2・Codex CLI · gpt-x）');
    const record = requireRole(tpm, 'AI-8.staff');
    expect(record).toMatchObject({ role: 'staff-engineer', address: 'file:2', cli: 'codex', codexModel: 'gpt-x' });
    expect(record.codexEffort).toBeUndefined();
  });

  test('Codex の 5 時間の枠か 1 週の枠が 80% 以上で、戻る時刻が先なら、Claude Code で起こして 1 行で知らせる。枠を読めない時は、Codex のまま起こして 1 行で知らせる（AI-82）', async () => {
    const now = new Date(2026, 10, 20, 12, 0, 0);
    const reset = new Date(2026, 10, 20, 14, 20, 0).getTime() / 1000;
    /** 枠の行 1 つの rollout を置いた Codex の置き場で、AI-8 の Staff Engineer メンバーを起こす。 */
    const weekReset = new Date(2026, 10, 24, 9, 0, 0).getTime() / 1000;
    const launchWith = async (usedPercent: number | undefined, resetsAt: number, weekPercent = 79, weekAt = weekReset): Promise<{ lines: string[], record: ReturnType<typeof requireRole> }> => {
      const w = await started({ 'staff-engineer': { cli: 'codex' } });
      const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
      writeFileSync(join(home, 'auth.json'), '{}');
      if (usedPercent !== undefined) {
        const folder = join(home, 'sessions', '2026', '11', '20');
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'rollout-2026-11-20T10-00-00-0199aaaa-0000-7000-8000-000000000001.jsonl'), `${JSON.stringify({
          type: 'event_msg',
          payload: { type: 'token_count', rate_limits: { primary: { used_percent: usedPercent, window_minutes: 300, resets_at: resetsAt }, secondary: { used_percent: weekPercent, window_minutes: 10080, resets_at: weekAt } } },
        })}\n`);
      }
      const tpm = { ...w.tpm, now: () => now, env: { ...w.tpm.env, CODEX_HOME: home } };
      const lines = await assign(tpm, 'AI-8', STAFF);
      return { lines, record: requireRole(tpm, 'AI-8.staff') };
    };
    const switched = await launchWith(83.4, reset);
    expect(switched.lines).toContain('Codex の 5 時間の枠 83%（14:20 に戻る）のため Claude Code で起こした');
    // Claude Code で起こした行には、Codex の欄を書かない。
    expect(Object.keys(switched.record).filter(k => k === 'cli' || k.startsWith('codex'))).toEqual([]);
    // 5 時間の枠が空いていても、1 週の枠が 80% 以上なら替える（戻る日も書く）。2 つとも当たれば、戻るのが遅い 1 週の枠を書く。
    for (const percent of [2, 100]) {
      const weekly = await launchWith(percent, reset, 85.9);
      expect(weekly.lines).toContain('Codex の 1 週の枠 85%（11/24 09:00 に戻る）のため Claude Code で起こした');
      expect(Object.keys(weekly.record).filter(k => k === 'cli' || k.startsWith('codex'))).toEqual([]);
    }
    // どちらも 79% まで・戻る時刻を過ぎた枠は、Codex のまま。何も足さない。
    for (const [percent, at, weekPercent, weekAt] of [[79.9, reset, 79, weekReset], [95, now.getTime() / 1000 - 1, 99, now.getTime() / 1000 - 1]] as const) {
      const kept = await launchWith(percent, at, weekPercent, weekAt);
      expect(kept.record).toMatchObject({ cli: 'codex' });
      expect(kept.lines.filter(l => l.includes('の枠'))).toEqual([]);
    }
    // 記録が無い: Codex のまま起こし、読めなかった事を足す。
    const unread = await launchWith(undefined, reset);
    expect(unread.record).toMatchObject({ cli: 'codex' });
    expect(unread.lines).toContain('Codex の枠を読めなかった（会話の記録が無い）ので、Codex のまま起こした');
  });

  test('Claude Code で起こす課題は、Codex の置き場を読まず、枠の行を足さない（AI-82）', async () => {
    const w = await started();
    // 置き場が読めない path でも、誤りにならない（読まない）。
    const tpm = { ...w.tpm, env: { ...w.tpm.env, CODEX_HOME: '/nonexistent/codex' } };
    expect((await assign(tpm, 'AI-8', STAFF)).filter(l => l.includes('の枠'))).toEqual([]);
  });

  test('設定が claude でも、codex と名指した課題は Codex で起きる（AI-82）', async () => {
    const w = await started();
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    writeFileSync(join(home, 'auth.json'), '{}');
    const tpm = { ...w.tpm, env: { ...w.tpm.env, CODEX_HOME: home } };
    reviewCli(tpm, 'AI-8', 'codex');
    await assign(tpm, 'AI-8', STAFF);
    expect(requireRole(tpm, 'AI-8.staff')).toMatchObject({ cli: 'codex', address: 'file:2' });
  });

  test('roster review cli は、役割の無い session だけが打ち、課題のメンバーの行に書く。動いているレビューのメンバーは替えない（AI-82）', async () => {
    const w = await reviewed();
    expect(() => reviewCli({ ...w.se, env: { ...w.se.env, ROSTER_ROLE: 'software-engineer' } }, 'AI-8', 'codex')).toThrow(/roster review cli は、役割の無い session（TPM メンバー・HUMAN の terminal）だけが打ちます/);
    expect(() => reviewCli(w.staff, 'AI-8', 'codex')).toThrow(/役割の無い session/);
    expect(() => reviewCli(w.tpm, 'AI-8', 'gpt')).toThrow('CLI は claude・codex のどれかにしてください（gpt）');
    expect(() => reviewCli(w.tpm, 'AI-8.staff', 'codex')).toThrow(/課題の Key を書いてください（AI-8）/);
    expect(() => reviewCli(w.tpm, 'AI-9', 'codex')).toThrow(/名簿にメンバーがいません/);
    expect(reviewCli(w.tpm, 'AI-8', 'codex')).toEqual(['AI-8 のレビューのメンバーを Codex で起こすと名簿に書いた（設定の staff-engineer.cli より先に効く）', '今のレビューのメンバー（file:2）は替えていない。次に起こす時から効く（替えるなら roster close AI-8.staff で閉じる）']);
    expect(requireRole(w.tpm, 'AI-8').reviewCli).toBe('codex');
    expect(requireRole(w.tpm, 'AI-8.staff').address).toBe('file:2');
  });

  test('落ちた課題のメンバーを起こし直しても、名指し（reviewCli）は名簿に残る。roster close で閉じると、名簿の行ごと消える（AI-82）', async () => {
    const w = await started();
    reviewCli(w.tpm, 'AI-8', 'codex');
    w.wire.stop('file:1');
    await assign(w.tpm, 'AI-8', SE);
    expect(requireRole(w.tpm, 'AI-8').reviewCli).toBe('codex');
    await close(w.tpm, 'AI-8');
    await assign(w.tpm, 'AI-8', SE);
    expect(requireRole(w.tpm, 'AI-8').reviewCli).toBeUndefined();
  });

  test('課題のメンバーが名簿に居なければ止まる。Staff Engineer メンバーの Key を手で書いても止まる', async () => {
    const w = await started();
    await expect(assign(w.tpm, 'AI-9', STAFF)).rejects.toThrow(/AI-9 のメンバーが名簿にいません。Staff Engineer メンバーは、課題のメンバーの隣に起こします/);
    await expect(assign(w.tpm, 'AI-8.staff', STAFF)).rejects.toThrow(/roster assign <課題の Key> --role staff-engineer/);
    await expect(assign(w.tpm, 'AI-8.staff', SE)).rejects.toThrow(/roster assign <課題の Key> --role staff-engineer/);
    expect(w.wire.list().map(s => s.address)).toEqual(['file:1']);
  });

  test('skill がまだ無ければ、起こす前に止まる', async () => {
    const w = await started();
    const bare = { ...w.tpm, root: realpathSync(mkdtempSync(join(tmpdir(), 'roster-root-'))) };
    await expect(assign(bare, 'AI-8', STAFF)).rejects.toThrow(/skill \/staff-engineer がまだありません/);
    expect(w.wire.list().map(s => s.address)).toEqual(['file:1']);
  });

  test('Staff Engineer メンバーの hook は、file を書き替える道具も見る。audit fresh は呼ばない。最初の入力は /staff-engineer', () => {
    const args = claudeArgs({ key: 'AI-8.staff', subject: 'AI-8', role: 'staff-engineer', title: 'Staff AI-8', cwd: '/p', addDirs: ['/r/skill-sets/core'], ...ROLES['staff-engineer'].defaults }, '/r');
    expect(JSON.parse(args[1] ?? '')).toEqual({
      hooks: {
        PreToolUse: [{ matcher: 'Bash|Monitor|Edit|Write|NotebookEdit|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext', hooks: [{ type: 'command', command: '/r/cli/bin/roster guard' }] }],
        SessionStart: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-start' }, { type: 'command', command: '/r/cli/bin/roster mail claim' }, WAITING] }, AFTER_COMPACT],
        SessionEnd: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-end' }, { type: 'command', command: '/r/cli/bin/roster mail release' }] }],
        ...MAIL_HOOKS,
      },
      permissions: { deny: ['mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] },
    });
    expect(args.slice(2, 8)).toEqual(['--model', 'claude-opus-5-5', '--effort', 'high', '--permission-mode', 'bypassPermissions']);
    expect(args.slice(-2)).toEqual(['--', '/staff-engineer']);
  });
});

describe('Staff Engineer メンバーの名乗り', () => {
  test('課題の Key と、名簿の Key を返す', async () => {
    const w = await started();
    await assign(w.tpm, 'AI-8', STAFF);
    const out = await hello(w.role('AI-8.staff', 'file:2'));
    expect(out).toContain('役割: Staff Engineer');
    expect(out).toContain('課題の Key: AI-8');
    expect(out).toContain('名簿の Key: AI-8.staff');
    expect(out.find(l => l.startsWith('依頼書: '))).toMatch(/\/AI-8\/brief-1\.html$/);
    // 課題のメンバーの名乗りには、名簿の Key の行は出ない
    expect((await hello(w.se)).some(l => l.startsWith('名簿の Key'))).toBe(false);
  });
});

describe('roster close', () => {
  test('課題のメンバーを閉じると、Staff Engineer メンバーも閉じる。Staff Engineer メンバーだけを先に閉じることもできる', async () => {
    const w = await reviewed();
    expect(await close(w.tpm, 'AI-8')).toEqual(['閉じた: SWE AI-8: 計画と実装（file:1）', '閉じた: レビュー AI-8: 計画 plan-1（file:2）', `レビューの場所を消した: ${placeDir(w.tpm, 'AI-8')}`]);
    expect(existsSync(placeDir(w.tpm, 'AI-8'))).toBe(false);
    expect((await roles(w.tpm))[0]).toBe('名簿: メンバーはいない');
    expect(w.wire.list()).toEqual([]);

    const again = await reviewed();
    expect(await close(again.tpm, 'AI-8.staff')).toEqual(['閉じた: レビュー AI-8: 計画 plan-1（file:2）', `レビューの場所を消した: ${placeDir(again.tpm, 'AI-8')}`]);
    expect(await close(again.tpm, 'AI-8')).toEqual(['閉じた: SWE AI-8: 計画と実装（file:1）']);
  });
});

describe('Staff が打たない命令', () => {
  test('【done】【end】【merged】【doc-fix】【ask-human】は断る。課題も閉じない', async () => {
    const w = await reviewed({ tracker: 'jira' }, 'AI-8');
    const before = w.calls.length;
    const no = /Staff Engineer メンバーは roster .+ を打ちません。レビューの結果は roster report review で返してください/;
    await expect(reportDone(w.staff, { kind: 'result', summary: 'x', remaining: 'なし', decisions: 'なし', points: [] })).rejects.toThrow(no);
    await expect(reportEnd(w.staff, { prs: [], removed: [], left: 'なし' })).rejects.toThrow(no);
    await expect(reportMerged(w.staff, { pr: PR, note: 'x' })).rejects.toThrow(no);
    await expect(reportDocFix(w.staff, { pr: PR, note: 'x' })).rejects.toThrow(no);
    await expect(askHuman(w.staff, { url: 'http://127.0.0.1:8801/p/AI-8/confirm-1.html', items: ['x'], waitingFor: 'x' })).rejects.toThrow(no);
    // 課題管理（acli）には何も打っていない
    expect(w.calls.slice(before).filter(c => c.cmd === 'acli')).toEqual([]);
  });

  test('【ask-tpm】と【incident】は送れる。TPM メンバーは名簿の Key で答える', async () => {
    const w = await reviewed();
    expect((await askTpm(w.staff, { text: '見る物が読めない', waitingFor: '見る物' }))[0]).toBe('送った: 【ask-tpm】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    expect((await reportIncident(w.staff, { text: '依頼書の URL が 404', type: 'reliability', tags: [], severe: false })).at(-1)).toBe('送った: 【incident】→ file:tpm（相手の手が空いた時に届く。送り直さない）');
    w.posted('tpm');
    // まだ応えていない問いが 1 つなので、命令がそれを返事の先にする（【incident】は問いでない）。
    expect(await notify(w.tpm, 'AI-8.staff', { text: 'URL を直した' })).toEqual(['送った: 【notify】→ file:2（相手の手が空いた時に届く。送り直さない）', expect.stringMatching(/^返事の先: 【ask-tpm】見る物が読めない（id [0-9a-f-]+）を付けた$/) as string]);
  });

  test('Staff Engineer メンバーに【dismiss】は送れない（roster close で閉じる）', async () => {
    const w = await reviewed();
    await expect(dismiss(w.tpm, 'AI-8.staff', { handover: false })).rejects.toThrow(/Staff Engineer メンバーに【dismiss】は送りません。roster close AI-8\.staff で閉じます/);
    expect(requireRole(w.tpm, 'AI-8.staff').dismissed).toBeUndefined();
  });
});

describe('Staff Engineer メンバーのページ', () => {
  test('roster page put は、課題の Key の folder に置く', async () => {
    const w = await reviewed();
    const html = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-staff-'))), 'r.html');
    writeFileSync(html, '<title>レビュー</title>');
    const out = await pagePut(w.staff, html, { kind: 'result' });
    expect(out.find(l => l.startsWith('URL: '))).toBe(`URL: http://127.0.0.1:8801/${basename(w.tpm.state.dir)}/AI-8/result-1.html`);
    expect([...w.store.pages.values()].map(p => [p.record.key, p.record.role])).toContainEqual(['AI-8', 'staff-engineer']);
  });
});

describe('castlist の名', () => {
  test('接頭辞は <課題の Key>-staff。ラベルの Key は名簿の Key（メンバーを 1 人に決めるため）', async () => {
    expect(memberPrefix('AI-8', 'staff-engineer')).toBe('ai-8-staff');
    const w = await reviewed();
    expect(memberOf(w.staff)).toEqual({ prefix: 'ai-8-staff', role: 'staff-engineer', key: 'AI-8.staff', subject: 'AI-8', boss: 'tpm' });
    expect(memberOf({ ...w.se, env: { ...w.se.env, ROSTER_ROLE: 'software-engineer' } })).toEqual({ prefix: 'ai-8-swe', role: 'software-engineer', key: 'AI-8', boss: 'tpm' });
  });
});

describe('時系列のページ', () => {
  test('課題の Key で集めると、Staff Engineer メンバーの行も入る。Staff Engineer メンバーの Key でも集められる', async () => {
    const w = await reviewed();
    await askTpm(w.se, { text: '案で迷う', waitingFor: '案' });
    await askTpm(w.staff, { text: '見る物が読めない', waitingFor: '見る物' });
    const whats = (key: string): string[] => collect(w.tpm, key).filter(e => e.kind === 'メッセージ').map(e => `${e.who}: ${e.what.split('（id')[0] ?? ''}（メンバー ${e.member ?? ''}）`);
    expect(whats('AI-8').filter(l => !l.includes('【ask-review】') && !l.includes('【brief】'))).toEqual(['SWE AI-8: 計画と実装: 【ask-tpm】案で迷う（メンバー AI-8）', 'レビュー AI-8: 計画 plan-1: 【ask-tpm】見る物が読めない（メンバー AI-8.staff）']);
    expect(whats('AI-8.staff')).toEqual(['レビュー AI-8: 計画 plan-1: 【ask-tpm】見る物が読めない（メンバー AI-8.staff）']);
  });
});
