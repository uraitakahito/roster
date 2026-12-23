// Codex CLI でメンバーを起こす時の決め（AI-82）: CLI の決まる順と、起こす前の置き場の確かめ。
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { assertCliReady, cliFor, CODEX_AGENTS, CODEX_OFF, CODEX_SKILL_SWAPS, CODEX_TESTED, codexArgs, codexCall, codexChoice, codexHookSeen, codexSkill, codexSkillPath, siftedBack, markCodexHook, versionWarning, writeCodexHooks, writeCodexSkill } from '../src/codex.ts';
import { ROLE_NAMES } from '../src/protocol.ts';
import type { RoleRecord } from '../src/roster.ts';
import { codexEnv } from '../src/run-role.ts';
import { State } from '../src/state.ts';

describe('メンバーを起こす CLI', () => {
  test('名指し → 設定の cli → Claude Code の順で決まる', () => {
    expect(cliFor(undefined)).toBe('claude');
    expect(cliFor({})).toBe('claude');
    expect(cliFor({ cli: 'codex' })).toBe('codex');
    expect(cliFor({ cli: 'codex' }, 'claude')).toBe('claude');
    expect(cliFor({ cli: 'claude' }, 'codex')).toBe('codex');
    expect(cliFor(undefined, 'codex')).toBe('codex');
  });

  test('Claude Code は、Codex の置き場が無くても止めない', () => {
    expect(() => assertCliReady('claude', 'software-engineer', {})).not.toThrow();
  });

  test('Codex は、置き場の環境変数・login の印が無ければ Product Manager の手を出して止まる。揃っていれば通る', () => {
    expect(() => assertCliReady('codex', 'staff-engineer', {})).toThrow(/この命令を打った session の環境に CODEX_HOME がありません。メンバーは起こしていません（~\/\.codex は使いません）。Product Manager の手: shell の設定で CODEX_HOME を export し、この命令を打つ session（TPM メンバーか課題のメンバー）を起こし直してください/);
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: '' })).toThrow(/この命令を打った session の環境に CODEX_HOME がありません/);
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: home })).toThrow(/login の印（auth\.json）がありません。メンバーは起こしていません。Product Manager の手: Claude Code の外の terminal で codex login を打ってください/);
    writeFileSync(join(home, 'auth.json'), '{}');
    expect(() => assertCliReady('codex', 'staff-engineer', { CODEX_HOME: home })).not.toThrow();
  });

  test('Codex で起こせるのは、手順書の読み替えを持つ役割だけ（今は Staff Engineer メンバー）。ほかの役割は、置き場が揃っていても止まる', () => {
    const home = mkdtempSync(join(tmpdir(), 'roster-codex-'));
    writeFileSync(join(home, 'auth.json'), '{}');
    expect(Object.keys(CODEX_SKILL_SWAPS)).toEqual(['staff-engineer']);
    for (const role of ROLE_NAMES.filter(r => r !== 'staff-engineer')) {
      expect(() => assertCliReady('codex', role, { CODEX_HOME: home })).toThrow(new RegExp(`${role} を Codex で起こす設定ですが、この版の roster が Codex で起こせるのは Staff Engineer メンバーだけです。メンバーは起こしていません。設定の ${role}\\.cli を消してください`));
    }
  });

  test('名簿の行に書く Codex の欄: cli と、設定に在る時だけ model・effort', () => {
    expect(codexChoice(undefined)).toEqual({ cli: 'codex' });
    expect(codexChoice({ cli: 'claude', codexModel: 'gpt-x' })).toEqual({ cli: 'codex', codexModel: 'gpt-x' });
    expect(codexChoice({ codexModel: 'gpt-x', codexEffort: 'high' })).toEqual({ cli: 'codex', codexModel: 'gpt-x', codexEffort: 'high' });
  });
});

describe('Codex CLI の手順書（Claude Code の手順書からの読み替え）', () => {
  const skillSet = join(import.meta.dirname, '..', '..', 'skill-sets', 'core');
  const source = join(skillSet, '.claude', 'skills', 'staff-engineer');
  const original = readFileSync(join(source, 'SKILL.md'), 'utf8');

  test('本物の Staff Engineer の手順書を読み替えると、Claude Code だけの言葉が残らない（残ったら、読み替えの表を直す）', () => {
    const body = codexSkill('staff-engineer', original, '/s/skills/staff-engineer');
    // 手順書を直して Claude Code だけの言葉を足した時は、cli/src/codex.ts の CODEX_SKILL_SWAPS に読み替えを足す。
    for (const word of ['Claude Code', 'CLAUDE_SKILL_DIR', 'Read tool', 'run_in_background', '/code-review', '/security-review', 'disable-model-invocation', 'Bash', 'subagent', 'Skill tool', '`/staff-engineer`', 'Monitor', 'Explore', 'ToolSearch']) {
      expect(body.split('\n').filter(line => line.includes(word)), word).toEqual([]);
    }
    // Agent（Claude Code の道具の名）は、語の境で見る（AGENTS.md などには当たらない）。
    expect(body.split('\n').filter(line => /\bAgent\b/.test(line)), 'Agent').toEqual([]);
    expect(body).toContain('が起こした Codex CLI が、最初の入力 `$staff-engineer` で使う。');
    expect(body).toContain('あなたは **Staff Engineer メンバーの Codex CLI** です。');
    expect(body).toContain('続けて `/s/skills/staff-engineer/../_shared/protocol.md` を読み、従う');
    expect(body).toContain('差分のバグ探しは、PR の clone の `roster review git -- diff origin/main...HEAD` の差分を、自分で読んでする');
    // 囲いの中では container を起こせないので、試しはできないと書く。
    expect(body).toContain('手元の shell では流さない（段 1b からは guard が止める）。**Codex CLI の囲いの中では container を起こせないので、`roster review run`・`roster review serve` は動かない。試しはせず');
    expect(body).toContain('「試したこと」に「無し（Codex CLI では試せない）」、「見ていない所」に「動かして確かめていない」と書く');
    // 頭の欄（name・description）は残る（Codex CLI も、この 2 つで skill を見つける）。
    expect(body.startsWith('---\nname: staff-engineer\ndescription: ')).toBe(true);
    // 読み替えるのは表の字だけ。行の数は、消した 1 行（Claude Code だけの欄）のほか変わらない。
    expect(body.split('\n')).toHaveLength(original.split('\n').length - 1);
  });

  test('読み替える字が手順書に無ければ、起こさずに止まる（手順書だけを直した時に気づく）', () => {
    expect(() => codexSkill('staff-engineer', original.replace('手元の Bash では流さない', '手元では流さない'), '/s')).toThrow(/staff-engineer の手順書（SKILL\.md）に、Codex CLI へ読み替える字が見つかりません: 「手元の Bash では流さない（段 1b からは guard が止める）。」。手順書を直したら、読み替えの表（cli\/src\/codex\.ts の CODEX_SKILL_SWAPS）も直してください。メンバーは起こしていません/);
  });

  test('手順書と指示の file は、自分の場所に書く: .agents/skills/<名>/SKILL.md と AGENTS.md。元の folder は本当の path で書く', () => {
    const place = realpathSync(mkdtempSync(join(tmpdir(), 'roster-codex-skill-')));
    // 先の skill セットに手順書が無ければ、次を探す（core が先）。
    writeCodexSkill(place, 'staff-engineer', [join(place, 'none'), skillSet]);
    expect(codexSkillPath(place, 'staff-engineer')).toBe(join(place, '.agents', 'skills', 'staff-engineer', 'SKILL.md'));
    expect(readFileSync(codexSkillPath(place, 'staff-engineer'), 'utf8')).toBe(codexSkill('staff-engineer', original, realpathSync(source)));
    expect(readFileSync(join(place, 'AGENTS.md'), 'utf8')).toBe(CODEX_AGENTS);
    expect(() => writeCodexSkill(place, 'staff-engineer', [join(place, 'none')])).toThrow(/staff-engineer の手順書（SKILL\.md）が見つかりません/);
    // 起こし直しでは、roster が前に書いた物を書き直す。人の書いた AGENTS.md は上書きせずに止まる。
    writeCodexSkill(place, 'staff-engineer', [skillSet]);
    writeFileSync(join(place, 'AGENTS.md'), '# 人の書いた指示\n');
    expect(() => writeCodexSkill(place, 'staff-engineer', [skillSet])).toThrow(/roster が書いた物でない AGENTS\.md が在ります（上書きしません）。メンバーは起こしていません/);
    expect(readFileSync(join(place, 'AGENTS.md'), 'utf8')).toBe('# 人の書いた指示\n');
  });

  test('指示の file は、返す言葉と、決まりを読む時の読み替えの表だけ', () => {
    expect(CODEX_AGENTS).toContain('返答と報告は日本語で書く');
    expect(CODEX_AGENTS).toContain('| Read tool で読む・Read で読み直す | shell の `cat`・`rg` で読む |');
    expect(CODEX_AGENTS.split('\n').filter(line => line.startsWith('| ')).length).toBe(7);
  });
});

describe('codex を呼ぶ引数', () => {
  const record: RoleRecord = { key: 'AI-1.staff', role: 'staff-engineer', workspace: 'herdr:x', cwd: '/w/review "a"', title: 'レビュー', addDirs: [], permissionMode: 'auto', model: 'fable', effort: 'high', cli: 'codex' } as RoleRecord;

  test('どの呼びも、頭に、いつも切る機能の旗が付く（常駐を勝手に起こさない。台帳 #1697）', () => {
    const args = codexCall(['mcp', 'list']);
    expect(args.slice(0, 2)).toEqual(['--disable', 'daemon_auto_start']);
    expect(args.filter(a => a === '--disable')).toHaveLength(CODEX_OFF.length);
    expect(args.slice(-2)).toEqual(['mcp', 'list']);
    // guard の hook が見る道具（shell）と hook そのものは切らない。
    expect(CODEX_OFF).not.toContain('shell_tool');
    expect(CODEX_OFF).not.toContain('hooks');
    // write_stdin は guard の hook を通らない。tty を切って、動いている命令に字を流せなくする。
    expect(CODEX_OFF).toContain('unified_exec_tty');
  });

  test('src の中で codex の process を起こすのは runCodex だけ（旗を付け忘れた呼びを書けない）', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);
    const src = join(import.meta.dirname, '..', 'src');
    const calls = files(src).flatMap(file => readFileSync(file, 'utf8').split('\n').filter(line => /\b(spawn|spawnSync|exec|execSync|execFile|execFileSync)\(\s*['"`]codex\b/.test(line)).map(line => `${file.slice(src.length + 1)}: ${line.trim()}`));
    expect(calls).toEqual(['codex.ts: return spawnSync(\'codex\', codexCall(rest), options);']);
  });

  test('メンバーを起こす引数: 常駐につながない・信頼の画面を出さない・MCP を名ごとに外す・囲いと承認・役割の skill', () => {
    const args = codexArgs(record, { writable: ['/s/roster', '/p'], mcp: ['atlassian', 'x_1'], env: {} });
    // いつも切る機能の旗は、ここでは付けない（runCodex が 1 度だけ付ける）。
    expect(args).not.toContain('--disable');
    expect(args).toEqual([
      '--no-daemon',
      '--dangerously-bypass-hook-trust',
      '-c',
      'projects={"/w/review \\"a\\""={trust_level="trusted"}}',
      '-c',
      'mcp_servers.atlassian.enabled=false',
      '-c',
      'mcp_servers.x_1.enabled=false',
      '-c',
      'agents.enabled=false',
      '-c',
      'web_search="disabled"',
      '-c',
      // 置き場の設定の notify（回の終わりに呼ぶ外の命令）は呼ばせない。
      'notify=[]',
      '-c',
      // 名に KEY・SECRET・TOKEN を含む変数は shell に渡さず、$ROSTER_KEY だけ渡し直す。
      'shell_environment_policy.ignore_default_excludes=false',
      '-c',
      `shell_environment_policy.set={ROSTER_KEY=${JSON.stringify(record.key)}}`,
      '--sandbox',
      'workspace-write',
      '--ask-for-approval',
      'never',
      '-c',
      'sandbox_workspace_write.network_access=true',
      '-c',
      'sandbox_workspace_write.writable_roots=["/s/roster","/p"]',
      '$staff-engineer',
    ]);
  });

  test('名が絞りに当たる roster の変数は、渡し直す。roster の物でない鍵は渡さない（絞りのまま）', () => {
    const env = { ROSTER_KEY: 'AI-9', ROSTER_FOUR_KEYS_URL: 'http://127.0.0.1:8805', ROSTER_PROJECT: '/p', BITBANK_API_KEY: 'x', GITHUB_TOKEN: 'y' };
    // $ROSTER_KEY は、環境の値でなく、名簿の Key。
    expect(siftedBack('AI-1.staff', env)).toEqual({ ROSTER_KEY: 'AI-1.staff', ROSTER_FOUR_KEYS_URL: 'http://127.0.0.1:8805' });
    expect(siftedBack('AI-1.staff', { ROSTER_FOUR_KEYS_URL: '' })).toEqual({ ROSTER_KEY: 'AI-1.staff' });
    expect(codexArgs(record, { writable: [], mcp: [], env }).join(' ')).toContain('shell_environment_policy.set={ROSTER_KEY="AI-1.staff",ROSTER_FOUR_KEYS_URL="http://127.0.0.1:8805"}');
  });

  test('model と effort は、名簿の codexModel・codexEffort が在る時だけ渡す（Claude Code の model・effort は渡さない）', () => {
    const args = codexArgs({ ...record, codexModel: 'gpt-x', codexEffort: 'high' }, { writable: [], mcp: [], env: {} });
    expect(args.join(' ')).toContain('-m gpt-x -c model_reasoning_effort="high"');
    expect(codexArgs(record, { writable: [], mcp: [], env: {} }).join(' ')).not.toMatch(/fable|model_reasoning_effort| -m /);
  });

  test('上書きの名に書けない MCP の server が在れば、起こさずに止まる', () => {
    expect(() => codexArgs(record, { writable: [], mcp: ['a.b'], env: {} })).toThrow(/外せない名の MCP の server があります: a\.b/);
  });

  test('版の警告: 確かめた版より新しい時だけ 1 行', () => {
    expect(versionWarning(`codex-cli ${CODEX_TESTED}`)).toBeUndefined();
    expect(versionWarning('codex-cli 0.178.9')).toBeUndefined();
    expect(versionWarning('codex-cli 0.99.0')).toBeUndefined();
    expect(versionWarning('読めない字')).toBeUndefined();
    expect(versionWarning('codex-cli 0.179.1')).toMatch(/警告: Codex CLI の版（0\.179\.1）が、roster が動きを確かめた版（0\.179\.0）より新しい/);
    expect(versionWarning('codex-cli 0.180.0')).toBeDefined();
    expect(versionWarning('codex-cli 1.0.0')).toBeDefined();
  });

  test('hook の束は、自分の場所の .codex/hooks.json に書き、場所の本当の path を返す（link を通る場所でも、信頼の上書きと同じ字になる）', () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'roster-codex-cwd-')));
    const cwd = join(real, 'link');
    mkdirSync(join(real, 'place'));
    symlinkSync(join(real, 'place'), cwd);
    const place = writeCodexHooks(cwd, '/r/cli/bin/roster');
    expect(place).toBe(join(real, 'place'));
    const file = join(place, '.codex', 'hooks.json');
    expect((JSON.parse(readFileSync(file, 'utf8')) as { hooks: { PreToolUse: { hooks: { command: string }[] }[] } }).hooks.PreToolUse[0]?.hooks[0]?.command).toBe('/r/cli/bin/roster guard --cli codex');
  });

  test('guard の hook が動いた印: 会話ごとに 1 度書き、在るかを読める', () => {
    const state = new State(mkdtempSync(join(tmpdir(), 'roster-codex-state-')));
    expect(codexHookSeen(state, 'a/b')).toBe(false);
    markCodexHook(state, 'a/b', '2026-12-21T00:00:00.000Z');
    markCodexHook(state, 'a/b', '2026-12-21T00:01:00.000Z');
    expect(codexHookSeen(state, 'a/b')).toBe(true);
    expect(state.read('codex-hooks/a_b.jsonc')).toEqual({ at: '2026-12-21T00:00:00.000Z' });
    expect(codexHookSeen(state, 'c')).toBe(false);
  });

  test('Codex CLI のメンバーの環境: Claude Code の変数を除き、roster の変数は残す。頼んだ model と effort の印は Codex CLI の物', () => {
    const base = { PATH: '/usr/bin', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'parent', CLAUDE_CODE_ENTRYPOINT: 'cli', CODEX_HOME: '/c' };
    const env = codexEnv({ ...record, launch: 'l1' }, 'p', '/s', '/r', base);
    expect(Object.keys(env).filter(name => name === 'CLAUDECODE' || name.startsWith('CLAUDE_CODE_'))).toEqual([]);
    expect(env).toMatchObject({ ROSTER_KEY: 'AI-1.staff', ROSTER_ROLE: 'staff-engineer', ROSTER_STATE: '/s', CODEX_HOME: '/c' });
    expect(env.ROSTER_LAUNCH_MODEL).toBeUndefined();
    expect(env.ROSTER_LAUNCH_EFFORT).toBeUndefined();
    const named = codexEnv({ ...record, launch: 'l1', codexModel: 'gpt-x', codexEffort: 'high' }, 'p', '/s', '/r', base);
    expect(named).toMatchObject({ ROSTER_LAUNCH_MODEL: 'gpt-x', ROSTER_LAUNCH_EFFORT: 'high' });
  });
});
