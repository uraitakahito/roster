// roster after-compact: 文脈を圧縮した後に、読み直す物と受け持ちを出す（t-ytmq の plan-6 の PR 2）。
// 読むだけ（送らない・状態を書かない）で、gh が答えない時も上限の内に引き直しの 1 行を出して 0 で終わることを見る。
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { afterCompact, PR_TIMEOUT_MS } from '../src/commands/after-compact.ts';
import type { Context } from '../src/context.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { exec as realExec } from '../src/exec.ts';
import { addReview } from '../src/reviews.ts';
import { writeRole, type RoleRecord } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const cli = realpathSync(join(import.meta.dirname, '..'));
const root = join(cli, '..');
const skills = join(root, 'skill-sets', 'core', '.claude', 'skills');
const protocol = join(skills, '_shared', 'protocol.md');

const member = (w: World, extra: Partial<RoleRecord> = {}): void =>
  writeRole(w.tpm, { key: 'AI-47', role: 'software-engineer', title: 'SWE AI-47', cwd: w.project, addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', brief: BRIEF, firstBrief: BRIEF, address: 'file:1', helloAt: '2026-11-20T11:00:00.000Z', ...extra });

const searchLine = 'gh search prs --author @me --state open --json url,title -- head:ai-47/';

/** 状態の folder の file と中身（命令の前と後で比べる）。 */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out[p] = readFileSync(p, 'utf8');
    }
  };
  walk(dir);
  return out;
}

describe('roster after-compact', () => {
  test('Codex CLI のメンバー: 手順書は自分の場所の読み替えの後の物を、shell の cat で読み直すと出す（決まりは同じ file。受け持ちの行は同じ）', () => {
    const w = world();
    member(w, { key: 'AI-47.staff', subject: 'AI-47', role: 'staff-engineer', cwd: '/w/review', cli: 'codex' });
    const out = afterCompact(() => w.role('AI-47.staff', 'file:1'), { prTimeoutMs: 1 });
    expect(out.slice(0, 3)).toEqual(['文脈を圧縮した。続ける前に、次を shell の `cat` で読み直す:', '- /w/review/.agents/skills/staff-engineer/SKILL.md', `- ${protocol}`]);
    expect(out.some(l => l.startsWith('受け持ち: '))).toBe(true);
    // Claude Code の Staff Engineer メンバーは、今までの字と path のまま。
    member(w, { key: 'AI-47.staff', subject: 'AI-47', role: 'staff-engineer', cwd: '/w/review' });
    expect(afterCompact(() => w.role('AI-47.staff', 'file:1'), { prTimeoutMs: 1 }).slice(0, 3)).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'staff-engineer', 'SKILL.md')}`, `- ${protocol}`]);
  });

  test('メンバー: 読み直す path・受け持ち・済んでいない依頼書・返していないレビューの頼み・開いた PR・引き直しを出し、送らず・状態を書かない', () => {
    const w = world();
    member(w);
    addReview(w.tpm, { key: 'AI-47', url: 'https://github.com/o/r/pull/9', by: 'SWE AI-47' });
    const done = addReview(w.tpm, { key: 'AI-47', url: 'https://github.com/o/r/pull/8', by: 'SWE AI-47' });
    w.tpm.state.write(`reviews/${done.n}.jsonc`, { ...done, verdict: 'ok', reviewedAt: '2026-11-20T11:30:00.000Z' });
    w.answers.set(searchLine, { status: 0, stdout: JSON.stringify([{ url: 'https://github.com/o/r/pull/9', title: 'feat: x（AI-47）' }]), stderr: '' });
    const ctx = w.role('AI-47', 'file:1');
    const before = snapshot(ctx.state.dir);
    const posted = w.office.log.length;
    const out = afterCompact(() => ctx);
    expect(out.slice(0, 3)).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'software-engineer', 'SKILL.md')}`, `- ${protocol}`]);
    expect(out).toContain('受け持ち: AI-47（Software Engineer）');
    expect(out).toContain(`- 今の依頼書: ${BRIEF}`);
    expect(out).toContain(`- まだ済ませていない依頼書: ${BRIEF}`);
    const reviews = out.filter(l => l.startsWith('- #'));
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toContain('https://github.com/o/r/pull/9');
    expect(out).toContain('開いた PR:');
    expect(out).toContain('- https://github.com/o/r/pull/9  feat: x（AI-47）');
    expect(out.at(-1)).toBe('引き直し: worktree は git worktree list、ページは roster page list --key AI-47');
    // gh には上限を付けて打つ。gh のほかは打たない。
    expect(w.calls.map(c => `${[c.cmd, ...c.args].join(' ')} ${c.options?.timeout}`)).toEqual([`${searchLine} ${PR_TIMEOUT_MS}`]);
    expect(snapshot(ctx.state.dir)).toEqual(before);
    expect(w.office.log).toHaveLength(posted);
  });

  test('repo のメンバーは、親の課題の branch の頭でも探す。開いた PR が無ければ「無し」', () => {
    const w = world();
    member(w, { key: 'AI-47.pagetray', subject: 'AI-47', title: 'SWE AI-47.pagetray' });
    for (const head of ['ai-47.pagetray/', 'ai-47/']) w.answers.set(searchLine.replace('ai-47/', head), { status: 0, stdout: '[]', stderr: '' });
    const out = afterCompact(() => w.role('AI-47.pagetray', 'file:1'));
    expect(w.calls.map(c => c.args.at(-1))).toEqual(['head:ai-47.pagetray/', 'head:ai-47/']);
    expect(out).toContain('開いた PR: 無し');
    expect(out).toContain('返していないレビューの頼み: 無し');
  });

  test('gh が読めない時は、引き直しの 1 行だけを出す', () => {
    const w = world();
    member(w);
    w.answers.set(searchLine, { status: 1, stdout: '', stderr: 'gh: not logged in' });
    const out = afterCompact(() => w.role('AI-47', 'file:1'));
    expect(out).toContain('開いた PR は gh search prs --author @me --state open -- "head:ai-47/" で引き直す');
    expect(out.some(l => l.startsWith('開いた PR:'))).toBe(false);
  });

  test('gh が答えない時は、上限で切って引き直しの 1 行を出す', () => {
    const w = world();
    member(w);
    const ctx = w.role('AI-47', 'file:1');
    // 答えない gh: 本物の exec で、上限より長く眠る命令を打つ（上限は渡された物を使う）。
    const hanging: Context = { ...ctx, exec: (cmd, args, options) => cmd === 'gh' ? realExec('sleep', ['30'], options) : ctx.exec(cmd, args, options) };
    const started = Date.now();
    const out = afterCompact(() => hanging, { prTimeoutMs: 300 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(out).toContain('開いた PR は gh search prs --author @me --state open -- "head:ai-47/" で引き直す');
    expect(out.at(-1)).toBe('引き直し: worktree は git worktree list、ページは roster page list --key AI-47');
  });

  test('名簿に居ない Key は、頭の行とその 1 行だけ（gh も打たない）', () => {
    const w = world();
    const out = afterCompact(() => ({ ...w.role('t-zzzz', 'file:9'), env: { ...w.role('t-zzzz', 'file:9').env, ROSTER_ROLE: 'staff-engineer' } }));
    expect(out).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'staff-engineer', 'SKILL.md')}`, `- ${protocol}`, '受け持ち: t-zzzz（名簿に居ない）']);
    expect(w.calls).toEqual([]);
  });

  test('メンバーでない Claude Code の session（$ROSTER_KEY が無い。TPM メンバー）は、TPM メンバーの skill と決まりの path だけ', () => {
    const w = world();
    expect(afterCompact(() => w.tpm)).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'tpm', 'SKILL.md')}`, `- ${protocol}`]);
    expect(w.calls).toEqual([]);
  });

  test('設定の欄 title が director の TPM メンバーは、skills/director と skills/tpm の SKILL.md と決まりの path（t-pdu8 の C2）', () => {
    const w = world({ title: 'director' });
    expect(afterCompact(() => w.tpm)).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'director', 'SKILL.md')}`, `- ${join(skills, 'tpm', 'SKILL.md')}`, `- ${protocol}`]);
  });

  test('本物の bin/roster: メンバーでない Claude Code の session で打つと、頭の行を出して 0 で終わる', () => {
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-after-compact-')));
    const r = spawnSync(join(cli, 'bin', 'roster'), ['after-compact'], { cwd: scratch, encoding: 'utf8', env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'state') } });
    expect(r.status).toBe(0);
    expect(r.stdout.trimEnd().split('\n')).toEqual(['文脈を圧縮した。続ける前に、次を Read で読み直す:', `- ${join(skills, 'tpm', 'SKILL.md')}`, `- ${protocol}`]);
  });
});
