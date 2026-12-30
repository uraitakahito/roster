import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { composeRolesConfig, skippedWarnings } from '../src/config.ts';
import { configFoldersFile, settleConfigFolders } from '../src/config-folders.ts';
import { createContext } from '../src/context.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { State } from '../src/state.ts';
import { orgStateDir } from '../src/org.ts';
import { infraList } from '../src/commands/infra.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign } from '../src/commands/tpm-side.ts';
import { BRIEF, world } from './helpers.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// 下の describe の 1 つが、cli/bin/roster guard を node の process で起こして終わりを待つ。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

const bin = join(import.meta.dirname, '..', 'bin', 'roster');

let base: string;
let project: string;
let xdg: string;
let env: NodeJS.ProcessEnv;

/** project の folder の設定と、集める folder の設定を書く（body が null なら設定を置かない・消す）。 */
const put = (name: string, body: object | null): void => {
  const dir = join(project, name, '.claude', 'roles');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'config.jsonc');
  if (body === null) rmSync(file, { force: true });
  else writeFileSync(file, JSON.stringify(body));
};

const state = (): State => new State(orgStateDir(project, env));
const guardLines = (): Record<string, unknown>[] => state().lines<Record<string, unknown>>('guard.jsonl');

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'roster-config-folders-')));
  project = join(base, 'project');
  xdg = join(base, 'xdg-state');
  env = { XDG_STATE_HOME: xdg, ROSTER_KEY: 't-x1', ROSTER_ROLE: 'software-engineer' };
  put('', { transport: 'file', folders: ['web', '../glossary'] });
  put('web', { tracker: 'github' });
  mkdirSync(orgStateDir(project, env), { recursive: true });
});

describe('settleConfigFolders（folders に書いた folder の控え。t-3sew）', () => {
  test('設定の無い folder は読み飛ばし、初めて見た時だけ guard.jsonl に 1 行残す。設定が入れば控えから外す', () => {
    const at = new Date('2026-12-09T10:00:00.000Z');
    settleConfigFolders(composeRolesConfig(project), state(), env, at);
    settleConfigFolders(composeRolesConfig(project), state(), env, at);
    expect(guardLines()).toEqual([{ at: at.toISOString(), by: 't-x1', role: 'software-engineer', kind: 'folder-skipped', folder: '../glossary', file: join(base, 'glossary', '.claude', 'roles', 'config.jsonc') }]);
    expect(state().read(configFoldersFile(project))).toEqual({ read: ['web'], logged: ['../glossary'] });
    // 設定が入ると、読めた folder になり、書いた印は外れる。
    mkdirSync(join(base, 'glossary'), { recursive: true });
    put('../glossary', {});
    settleConfigFolders(composeRolesConfig(project), state(), env, at);
    expect(state().read(configFoldersFile(project))).toEqual({ read: ['../glossary', 'web'], logged: [] });
    expect(guardLines()).toHaveLength(1);
  });

  test('前に設定を読めた folder の設定が消えても止めず、読み飛ばして 1 行残す（clone の infra は守りに読まない。local-13 の段 5）。folders から外せば忘れる', () => {
    const at = new Date('2026-12-31T00:00:00Z');
    settleConfigFolders(composeRolesConfig(project), state(), env, at);
    put('web', null);
    const config = composeRolesConfig(project);
    expect(() => settleConfigFolders(config, state(), env, at)).not.toThrow();
    expect(skippedWarnings(config).join('\n')).toContain('folders に書いた web に、設定がありません');
    expect(guardLines().map(l => [l.kind, l.folder])).toEqual([['folder-skipped', '../glossary'], ['folder-skipped', 'web']]);
    // createContext（どの命令も通る所）も止まらない。
    expect(() => createContext({ ...withoutRosterEnv(process.env), ...env }, project)).not.toThrow();
    put('', { transport: 'file', folders: ['../glossary'] });
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toEqual({ read: [], logged: ['../glossary'] });
    // 外した後にまた書けば、まだ読めていない folder として読み飛ばす。
    put('', { transport: 'file', folders: ['../glossary', 'web'] });
    expect(() => settleConfigFolders(composeRolesConfig(project), state(), env)).not.toThrow();
  });

  test('消えた folder の mcp の守りが、今の合わせた設定に無い時だけ止める（review-13 の指摘 2）。組織か自身の設定が同じ守りを持てば止めない', () => {
    const guarded = { tracker: 'github', mcp: { gl: { deny: ['write_term'], protect: ['~/.config/gl/pw'] } } };
    put('web', guarded);
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toEqual({ read: ['web'], logged: ['../glossary'], mcp: { web: { gl: { deny: ['write_term'], protect: ['~/.config/gl/pw'] } } } });
    put('web', null);
    expect(() => settleConfigFolders(composeRolesConfig(project), state(), env)).toThrow(/folders に書いた web は、前は設定を読めたのに、今は設定がありません.*mcp の守り（gl の deny write_term・gl の protect ~\/.config\/gl\/pw）/);
    expect(() => createContext({ ...withoutRosterEnv(process.env), ...env }, project)).toThrow(/mcp の守り/);
    // 自身の設定が同じ守りを持てば（組織の守りを取り込んだ後と同じ）、止めずに読み飛ばす。控えには前の守りが残る。
    put('', { transport: 'file', folders: ['web', '../glossary'], mcp: { gl: { deny: ['write_term'], protect: ['~/.config/gl/pw'] } } });
    expect(() => settleConfigFolders(composeRolesConfig(project), state(), env)).not.toThrow();
    // 戻せば今の守りに替わり、守りを消してから消しても止めない。
    put('web', { tracker: 'github' });
    put('', { transport: 'file', folders: ['web', '../glossary'] });
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toEqual({ read: ['web'], logged: ['../glossary'] });
    put('web', null);
    expect(() => settleConfigFolders(composeRolesConfig(project), state(), env)).not.toThrow();
  });

  test('控えが読めない・形が違う時は、無い時と同じに扱って止めない（書き直す）', () => {
    for (const broken of ['{ "read": ', '{"read": 5, "logged": "x"}', '[1, 2]']) {
      mkdirSync(join(orgStateDir(project, env), 'config-folders'), { recursive: true });
      writeFileSync(join(orgStateDir(project, env), configFoldersFile(project)), broken);
      expect(() => settleConfigFolders(composeRolesConfig(project), state(), env), broken).not.toThrow();
      expect(state().read(configFoldersFile(project)), broken).toEqual({ read: ['web'], logged: ['../glossary'] });
    }
    // 本物の guard も、壊れた控えでは止めない。
    mkdirSync(join(orgStateDir(project, env), 'config-folders'), { recursive: true });
    writeFileSync(join(orgStateDir(project, env), configFoldersFile(project)), '{ "read": ');
    const r = spawnSync(bin, ['guard'], { cwd: project, env: { ...withoutRosterEnv(process.env), ...env, ROSTER_PROJECT: project }, encoding: 'utf8', input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }) });
    expect([r.status, r.stderr]).toEqual([0, '']);
  });

  test('folders の欄を消すと、控えも消す（後で書き直した時に、前の控えで止めない）', () => {
    settleConfigFolders(composeRolesConfig(project), state(), env);
    put('', { transport: 'file' });
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toBeUndefined();
    put('web', null);
    put('', { transport: 'file', folders: ['web'] });
    expect(() => settleConfigFolders(composeRolesConfig(project), state(), env)).not.toThrow();
  });

  test('控えの名は整えた path で持つ（web を ./web や web/ に書き替えても、前に読めた folder のまま）', () => {
    settleConfigFolders(composeRolesConfig(project), state(), env);
    put('', { transport: 'file', folders: ['./web/', '../glossary'] });
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toEqual({ read: ['web'], logged: ['../glossary'] });
  });

  test('folders の欄が無い時と、状態の folder がまだ無い時は、何もしない（状態の folder を作らない）', () => {
    const fresh = { ...env, XDG_STATE_HOME: join(base, 'other-xdg') };
    settleConfigFolders(composeRolesConfig(project), new State(orgStateDir(project, fresh)), fresh);
    expect(existsSync(join(base, 'other-xdg'))).toBe(false);
    put('', { transport: 'file' });
    settleConfigFolders(composeRolesConfig(project), state(), env);
    expect(state().read(configFoldersFile(project))).toBeUndefined();
  });

  describe('folders に書いた folder の名を替える（古い名に link を挟む。t-c9pw）', () => {
    const DECL = { infra: { box: { guard: 'tpm', match: ['--name box'] } } };
    /** 合わせが止めずに通り、名指した folder の設定を読むこと（infra は守りに読まないので、読んだ設定で見る。local-13 の段 5）。 */
    const settles = (from: string): void => {
      const config = composeRolesConfig(project);
      expect(() => settleConfigFolders(config, state(), env)).not.toThrow();
      expect(config.skipped).toEqual([]);
      expect(config.sources.slice(1).map(s => [s.name, Object.keys(s.config.infra)])).toEqual([[from, ['box']]]);
    };

    beforeEach(() => {
      mkdirSync(join(base, 'old'), { recursive: true });
      put('../old', DECL);
      put('', { transport: 'file', folders: ['../old'] });
      settles('../old');
    });

    test('行き: 移して古い名に link → 設定を新しい名に → link を消す。戻し: 移し戻して新しい名に link → 設定を戻す → link を消す。どの時点でも止めない', () => {
      // 行き
      renameSync(join(base, 'old'), join(base, 'new'));
      symlinkSync('new', join(base, 'old'));
      settles('../old');
      put('', { transport: 'file', folders: ['../new'] });
      settles('../new');
      rmSync(join(base, 'old'));
      settles('../new');
      expect(state().read(configFoldersFile(project))).toEqual({ read: ['../new'], logged: [] });
      // 戻し
      renameSync(join(base, 'new'), join(base, 'old'));
      symlinkSync('old', join(base, 'new'));
      settles('../new');
      put('', { transport: 'file', folders: ['../old'] });
      settles('../old');
      rmSync(join(base, 'new'));
      settles('../old');
      expect(state().read(configFoldersFile(project))).toEqual({ read: ['../old'], logged: [] });
    });

    test('行きの link を消す前から戻す（link を消す → 移し戻して新しい名に link → 設定を戻す → link を消す）。どの時点でも止めない', () => {
      renameSync(join(base, 'old'), join(base, 'new'));
      symlinkSync('new', join(base, 'old'));
      put('', { transport: 'file', folders: ['../new'] });
      settles('../new');
      // 戻し（行きの link ../old がまだ在る）
      rmSync(join(base, 'old'));
      settles('../new');
      renameSync(join(base, 'new'), join(base, 'old'));
      symlinkSync('old', join(base, 'new'));
      settles('../new');
      put('', { transport: 'file', folders: ['../old'] });
      settles('../old');
      rmSync(join(base, 'new'));
      settles('../old');
      expect(state().read(configFoldersFile(project))).toEqual({ read: ['../old'], logged: [] });
    });

    test('link を挟まずに移しても止めず、設定を替えるまで読み飛ばす（local-13 の段 5 まで止めていた）', () => {
      renameSync(join(base, 'old'), join(base, 'new'));
      const config = composeRolesConfig(project);
      expect(() => settleConfigFolders(config, state(), env)).not.toThrow();
      expect(config.skipped.map(s => s.name)).toEqual(['../old']);
      put('', { transport: 'file', folders: ['../new'] });
      settles('../new');
    });
  });
});

describe('roster guard（hook の命令。t-3sew）', () => {
  const guard = (command: string, extra: NodeJS.ProcessEnv = {}) => spawnSync(bin, ['guard'], {
    cwd: project,
    env: { ...withoutRosterEnv(process.env), ...env, ROSTER_PROJECT: project, ...extra },
    encoding: 'utf8',
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
  });

  test('folders に設定の無い folder があっても、命令を通す（#817・#982 の形）', () => {
    const r = guard('ls');
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(guardLines().map(l => [l.kind, l.folder])).toEqual([['folder-skipped', '../glossary']]);
  });

  test('前に読めた folder の設定が消えても、命令を通し、読み飛ばしを guard.jsonl に 1 行残す（local-13 の段 5 まで止めていた）', () => {
    expect(guard('ls').status).toBe(0);
    put('web', null);
    const r = guard('ls -la');
    expect([r.status, r.stderr]).toEqual([0, '']);
    expect(guardLines().map(l => [l.kind, l.folder])).toEqual([['folder-skipped', '../glossary'], ['folder-skipped', 'web']]);
  });

  test('主の設定が壊れていれば、今までどおり止める。状態の folder が無ければ、作らずに止めるだけ', () => {
    writeFileSync(join(project, '.claude', 'roles', 'config.jsonc'), '{ "folders": ');
    const r = guard('ls');
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('roster guard: guard が命令を見られません:');
    expect(guardLines().at(-1)).toMatchObject({ command: 'ls' });
    const other = join(base, 'other-xdg');
    expect(guard('ls', { XDG_STATE_HOME: other }).status).toBe(2);
    expect(existsSync(join(other, 'roster'))).toBe(false);
    expect(readFileSync(join(orgStateDir(project, env), 'guard.jsonl'), 'utf8').trim().split('\n')).toHaveLength(1);
  });
});

describe('読み飛ばした folder の警告（t-3sew）', () => {
  test('roster hello（TPM メンバーとメンバー）と roster infra list の頭に出す。名乗りは止めない', async () => {
    const w = world({ folders: ['docs'] });
    const warning = `⚠ ${w.project}/.claude/roles/config.jsonc の folders に書いた docs に、設定がありません（${w.project}/docs/.claude/roles/config.jsonc）。宣言なしとして読み飛ばしています。設定を入れるか、folders から外してください`;
    expect(await hello(w.tpm)).toContain(warning);
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', title: 'x', brief: BRIEF, wait: 0 });
    const lines = await hello(w.role('t-x7k2', 'file:1'));
    expect(lines).toContain(warning);
    expect(lines).toContain('課題の Key: t-x7k2');
    expect(infraList(w.tpm)).toEqual([warning, '環境の宣言は無い（設定の infra に書く）']);
  });
});
