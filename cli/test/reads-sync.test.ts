// 起動時に読んだ物の照らしを置き場に置く（local-114 の roster reads sync）: 偽の置き場で、置く・置かない・写しの使い回し・鍵・hook の形を見る。
// 記録の形は reads.test.ts と同じ作り物の Claude Code の jsonl。
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { COPY_KEY, readsSync } from '../src/commands/reads.ts';
import type { Context } from '../src/context.ts';
import { tryFileLock } from '../src/file-lock.ts';
import { guardSettings } from '../src/guard.ts';
import { writeRole } from '../src/roster.ts';
import { world, writeTpmRow } from './helpers.ts';

const SID = 'sess-1';
/** 試験の中で秘密の形を組み立てる（この file そのものが秘密の形に見えないように）。 */
const TOKEN = ['gh', 'p_', 'b'.repeat(36)].join('');

let n = 0;
const line = (o: object): string => `${JSON.stringify(o)}\n`;
const instructions = (path: string, content: string): string => line({ type: 'attachment', timestamp: '2027-01-02T00:00:00.000Z', uuid: `u${++n}`, attachment: { type: 'instructions', files: [{ path, type: 'User', content }] } });

/** t-x7k2 の Software Engineer メンバーと、その会話の記録（設定の folder の下の projects/<名>/<session>.jsonl）と、CLAUDE.md。 */
function setup() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-reads-sync-')));
  const config = join(dir, 'config');
  mkdirSync(join(config, 'projects', 'p'), { recursive: true });
  const transcript = join(config, 'projects', 'p', `${SID}.jsonl`);
  const userMd = join(config, 'CLAUDE.md');
  writeFileSync(userMd, '# 決まり\n本文\n');
  writeFileSync(transcript, instructions(userMd, '# 決まり\n本文\n'));
  const w = world();
  const wire = (ctx: Context, env: NodeJS.ProcessEnv = {}): Context => ({ ...ctx, env: { ...ctx.env, ROSTER_PAGES_DIR: join(dir, 'pages'), ...env } });
  const role = wire(w.role('t-x7k2', 'file:1'), { ROSTER_ROLE: 'software-engineer', CLAUDE_CODE_SESSION_ID: SID });
  const tpm = wire(w.tpm);
  writeRole(tpm, { key: 't-x7k2', role: 'software-engineer', title: 'SWE t-x7k2', cwd: join(dir, 'work'), addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', address: 'file:1' });
  writeTpmRow(tpm, 'file:tpm');
  role.state.write(`sessions/${SID}.jsonc`, { session: SID, cli: 'claude', id: 'c1', name: 'x', present: true, seq: {}, transcript });
  /** 置いた file の名（Key ごと）。 */
  const placed = (key: string): string[] => [...w.store.files.values()].map(f => f.record).filter(r => r.key === key).map(r => `${r.name}.${r.ext}`);
  /** 置いた reads.json の中身（いちばん新しい物）。 */
  const latest = (): { ring: { read: number, expected: number }, rows: { path: string, mark: string, copy?: string, copyNote?: string }[] } => {
    const found = [...w.store.files.values()].filter(f => f.record.key === 't-x7k2' && f.record.name === 'reads').at(-1);
    return JSON.parse(found?.body.toString('utf8') ?? '{}') as ReturnType<typeof latest>;
  };
  return { dir, w, role, transcript, userMd, placed, latest };
}

describe('roster reads sync', () => {
  test('初めは reads.json と写しを置き、変わりが無い 2 度目は何も置かない', async () => {
    const s = setup();
    expect((await readsSync(s.role))[0]).toMatch(/^照らし: \d+ \/ \d+ を置いた$/);
    expect(s.placed('t-x7k2')).toEqual(['reads.json']);
    expect(s.placed(COPY_KEY)).toHaveLength(1);
    const row = s.latest().rows.find(r => r.path.endsWith('config/CLAUDE.md'));
    expect(row?.mark).toBe('ok');
    expect(row?.copy).toMatch(new RegExp(`/${COPY_KEY}/files/read-[0-9a-f]{12}-1\\.txt$`));
    const posts = s.w.store.posts.length;
    expect(await readsSync(s.role)).toEqual(['照らし: 変わりが無いので置かなかった']);
    expect(s.w.store.posts.length).toBe(posts);
  });

  test('記録が増えて結果が変われば置き直し、同じ中身の写しは置き直さない', async () => {
    const s = setup();
    await readsSync(s.role);
    const other = join(s.dir, 'work', 'CLAUDE.md');
    mkdirSync(join(s.dir, 'work'), { recursive: true });
    writeFileSync(other, '# 作業の決まり\n');
    appendFileSync(s.transcript, instructions(other, '# 作業の決まり\n'));
    await readsSync(s.role);
    expect(s.placed('t-x7k2')).toEqual(['reads.json', 'reads.json']);
    // 写しは、前の CLAUDE.md の物と、足した物の 2 つだけ（前の物を置き直さない）。
    expect(s.placed(COPY_KEY)).toHaveLength(2);
  });

  test('控えが消えても、置き場に在る同じ指紋の写しを使い、置き直さない', async () => {
    const s = setup();
    await readsSync(s.role);
    s.role.state.write(`reads/${SID}.json`, { offset: 0, observed: [], copies: {}, last: '' });
    await readsSync(s.role);
    expect(s.placed(COPY_KEY)).toHaveLength(1);
  });

  test('秘密の形に当たる中身は写しを置かず、行に copyNote secret だけを残す', async () => {
    const s = setup();
    writeFileSync(s.userMd, `# 決まり\n${TOKEN}\n`);
    writeFileSync(s.transcript, instructions(s.userMd, `# 決まり\n${TOKEN}\n`));
    await readsSync(s.role);
    expect(s.placed(COPY_KEY)).toEqual([]);
    const row = s.latest().rows.find(r => r.path.endsWith('config/CLAUDE.md'));
    expect(row).toMatchObject({ mark: 'ok', copyNote: 'secret' });
    expect(row?.copy).toBeUndefined();
    expect(JSON.stringify(s.latest())).not.toContain(TOKEN);
  });

  test('置き場が応えない時は止まらず 1 行を出し、次の sync で置き直す', async () => {
    const s = setup();
    s.w.store.down = true;
    expect((await readsSync(s.role))[0]).toMatch(/^照らし: 置き場に置けなかった/);
    s.w.store.down = false;
    expect((await readsSync(s.role))[0]).toMatch(/を置いた$/);
    expect(s.placed('t-x7k2')).toEqual(['reads.json']);
  });

  test('ほかの sync が鍵を持っていれば、何も読まず何も置かない', async () => {
    const s = setup();
    mkdirSync(join(s.role.state.dir, 'reads'), { recursive: true });
    const held = tryFileLock(join(s.role.state.dir, 'reads', `${SID}.lock`), { staleMs: 120_000, at: Date.now(), now: () => Date.now() });
    expect(held).toBeDefined();
    expect(await readsSync(s.role)).toEqual(['照らし: ほかの sync が動いているので、何もしない']);
    expect(s.w.store.posts).toEqual([]);
  });

  test('会話の記録の控えが無い・Codex CLI の会話は、何もしない', async () => {
    const s = setup();
    s.role.state.write(`sessions/${SID}.jsonc`, { session: SID, cli: 'codex', id: 'c1', name: 'x', present: true, seq: {}, transcript: s.transcript });
    expect(await readsSync(s.role)).toEqual([]);
    s.role.state.write(`sessions/${SID}.jsonc`, { session: SID, cli: 'claude', id: 'c1', name: 'x', present: true, seq: {} });
    expect(await readsSync(s.role)).toEqual([]);
    expect(s.w.store.posts).toEqual([]);
  });
});

describe('guardSettings の reads sync', () => {
  const stop = (role?: 'software-engineer') => (JSON.parse(guardSettings('/r/cli/bin/roster', role)) as { hooks: { Stop: { hooks: { command: string, async?: boolean, asyncRewake?: boolean }[] }[] } }).hooks.Stop[0]?.hooks ?? [];

  test('メンバーの Stop には、待つ hook の後ろに背景の reads sync を付け、起こさない', () => {
    const hook = stop('software-engineer').at(-1);
    expect(hook).toMatchObject({ command: '/r/cli/bin/roster reads sync || true', async: true });
    expect(hook?.asyncRewake).toBeUndefined();
  });

  test('TPM メンバーの Stop には付けない', () => {
    expect(stop().some(h => h.command.includes('reads sync'))).toBe(false);
  });
});
