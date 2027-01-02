// cli/src/cli.ts を cli/bin/roster（sh）経由で動かす。
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Command } from 'commander';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { missingCastlistWarning } from '../src/castlist.ts';
import { composeRolesConfig } from '../src/config.ts';
import { buildProgram, commandPaths, runProgram } from '../src/program.ts';
import { REPLY_LANGUAGE } from '../src/command.ts';
import { SHARED_INFRA, sharedInfraWarning } from '../src/shared-config.ts';
import { shellQuote } from '../src/shell.ts';
import { COMMANDS } from '../src/protocol.ts';
import { orgStateDir } from '../src/org.ts';
import { TpmError } from '../src/skill-sets.ts';
import { withoutRosterEnv } from '../src/env.ts';
import { FORMER_NAMES_FILE, formerNameLine } from '../src/renamed.ts';
import { PROCESS_TIMEOUT } from './limits.ts';

// bin/roster を実の process で起こすので、環境が混んでいる時は CPU の順番待ちで 5 秒を越える。限りは limits.ts（AI-68）。
vi.setConfig({ testTimeout: PROCESS_TIMEOUT });

/** cli/ の folder（bin/roster と src/ がある）と、その 1 つ上の repo。 */
const cli = realpathSync(join(import.meta.dirname, '..'));
const root = join(cli, '..');
const entry = join(cli, 'bin', 'roster');
/** メンバーに付く、メッセージを渡す hook の字（待つ命令と、Bash の後に渡す命令）。 */
const waiting = `{"type":"command","async":true,"asyncRewake":true,"timeout":86400,"command":"${root}/cli/bin/roster mail wait"}`;
const gate = `[{"matcher":"Bash","hooks":[{"type":"command","command":"${root}/cli/bin/roster mail gate"}]}]`;
/** roster start が出す 1 行の頭（d は起こす folder。TPM メンバーの Edit も、文言の方針の folder を書かない。AI-141 の段 2）。 */
const head = (d: string): string => `PATH=${root}/cli/bin:"$PATH" ROSTER_KEY=tpm ROSTER_ROLE=tpm ARTIFACT_SHELF_LANG=ja MESSAGE_RECORDS_LANG=ja claude --model claude-opus-5-5 --effort medium --permission-mode bypassPermissions --settings '{"hooks":{"PreToolUse":[{"matcher":"Bash|Monitor|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext","hooks":[{"type":"command","command":"${root}/cli/bin/roster guard"}]}],"SessionStart":[{"hooks":[{"type":"command","command":"${root}/cli/bin/roster castlist session-start"},{"type":"command","command":"${root}/cli/bin/roster mail claim"},${waiting}]},{"matcher":"compact","hooks":[{"type":"command","command":"${root}/cli/bin/roster after-compact"}]}],"SessionEnd":[{"hooks":[{"type":"command","command":"${root}/cli/bin/roster castlist session-end"},{"type":"command","command":"${root}/cli/bin/roster mail release"}]}],"PostToolUse":${gate},"PostToolUseFailure":${gate},"Stop":[{"hooks":[{"type":"command","command":"${root}/cli/bin/roster mail claim --keep || true"},${waiting},{"type":"command","command":"${root}/cli/bin/roster reply-language check || true"}]}],"UserPromptSubmit":[{"hooks":[{"type":"command","command":"${root}/cli/bin/roster mail prompt"}]}]},"permissions":{"deny":["Edit(/${join(orgStateDir(d, env()), 'wording')}/**)","mcp__claude-in-chrome","RemoteTrigger","SendToProject","SendToProjectContext"]}}' --append-system-prompt ${shellQuote(REPLY_LANGUAGE)}`;
let scratch: string;
const mkdirp = (dir: string): string => {
  mkdirSync(dir, { recursive: true });
  return dir;
};

/** 試験を流す人の profile の ROSTER_MODEL など（roster の環境変数を新旧の名とも）を抜いた環境変数に、extra を足す。 */
const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
  // 状態と控えの folder は一時の folder にする（試験を流す環境の本物の folder を読まない）。
  // 試験を流すメンバーの居場所の roster の環境変数（新旧の名とも）は渡さない（$ROSTER_STATE は XDG_STATE_HOME より先に効く）。
  // HOME も一時の folder にする: roster の repo が home の外になり、roster start は共有の物の写す元を探さない（手元の ai の設定を読まない。CI でも同じ。t-c36s）。
  return { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), XDG_DATA_HOME: join(scratch, 'xdg-data'), HOME: join(scratch, 'home'), ...extra };
};
const run = (bin: string, args: string[], cwd: string, extra: NodeJS.ProcessEnv = {}): string =>
  execFileSync(bin, args, { cwd, encoding: 'utf8', env: env(extra) }).trimEnd();
const runFailing = (args: string[]) => spawnSync(entry, ['start', ...args], { cwd: scratch, encoding: 'utf8', env: env() });

// .claude/roles/config.jsonc に text を書いた folder を作る（text が null なら config.jsonc を置かない）
let n = 0;
/** castlist も infra も設定していない folder で roster start が stderr に出す警告（1 行ずつ「roster: 」を頭に付ける）。 */
const startWarnings = (dir: string): string => {
  const config = composeRolesConfig(dir);
  return [...missingCastlistWarning({ env: {}, config }), ...sharedInfraWarning({ config, project: dir }, { kind: 'none' })].map(l => `roster: ${l}\n`).join('');
};

const folder = (text: string | null): string => {
  const d = join(scratch, `f${n++}`);
  mkdirSync(join(d, '.claude', 'roles'), { recursive: true });
  if (text !== null) writeFileSync(join(d, '.claude', 'roles', 'config.jsonc'), text);
  return d;
};

beforeAll(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-test-')));
});

describe('roster start が出す 1 行', () => {
  test('folder を渡さなければ今いる folder に cd する', () => {
    expect(run(entry, ['start'], scratch)).toMatch(new RegExp(`^cd ${scratch} && `));
  });

  test('渡した folder に cd する', () => {
    const d = folder(null);
    expect(run(entry, ['start', d], root)).toMatch(new RegExp(`^cd ${d} && `));
  });

  test('config.jsonc が無ければ core だけを --add-dir で足し、/tpm の前に -- を置く', () => {
    const d = folder(null);
    expect(run(entry, ['start', d], scratch)).toBe(`cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core -- /tpm`);
  });

  test('$ROSTER_MODEL・$ROSTER_EFFORT・$ROSTER_PERMISSION_MODE があれば、その値で起こす', () => {
    const d = folder(null);
    expect(run(entry, ['start', d], scratch, { ROSTER_MODEL: 'claude-fable-5-2', ROSTER_EFFORT: 'high', ROSTER_PERMISSION_MODE: 'acceptEdits' }))
      .toMatch(/ claude --model claude-fable-5-2 --effort high --permission-mode acceptEdits --settings /);
  });

  test('1 回だけ付けた ROSTER_MODEL などは、1 行を打つと TPM メンバーの claude の環境に入る', () => {
    const d = folder(null);
    const fake = join(scratch, `fake-claude-${n++}`);
    mkdirSync(fake);
    writeFileSync(join(fake, 'claude'), '#!/bin/sh\nprintf "%s|%s|%s|%s %s" "$ROSTER_MODEL" "$ROSTER_EFFORT" "$ROSTER_PERMISSION_MODE" "$1" "$2"\n', { mode: 0o755 });
    const line = run(entry, ['start', d], scratch, { ROSTER_MODEL: 'claude-fable-5-2', ROSTER_EFFORT: 'high' });
    // 1 行を打つ shell には TPM_* が無い（roster start の前に 1 回だけ付けたとき）
    const out = execFileSync('/bin/sh', ['-c', line], { encoding: 'utf8', env: env({ PATH: `${fake}:${process.env.PATH ?? ''}` }) });
    expect(out).toBe('claude-fable-5-2|high||--model claude-fable-5-2');
  });

  test('config.jsonc のメンバーの欄は TPM メンバーの 1 行に効かない', () => {
    const d = folder('{ "software-engineer": { "model": "claude-fable-5-2" } }');
    expect(run(entry, ['start', d], scratch)).toBe(`cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core -- /tpm`);
  });

  test('skill-sets の欄が無ければ core だけ', () => {
    const d = folder('{ "software-engineer": { "effort": "high" } }');
    expect(run(entry, ['start', d], scratch)).toBe(`cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core -- /tpm`);
  });

  test('skill-sets に書いた追加の skill セットも足す', () => {
    const d = folder('{ "skill-sets": ["dependabot"] }');
    expect(run(entry, ['start', d], scratch)).toBe(
      `cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core ${root}/skill-sets/dependabot -- /tpm`,
    );
  });

  test('コメントと末尾のカンマを書いた config.jsonc も読む', () => {
    const d = folder('{\n  // Dependabot の skill も使う\n  "skill-sets": ["dependabot",],\n}\n');
    expect(run(entry, ['start', d], scratch)).toBe(
      `cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core ${root}/skill-sets/dependabot -- /tpm`,
    );
  });

  test('skill-sets の core と重なりは 1 度だけ足す', () => {
    const d = folder('{ "skill-sets": ["core", "dependabot", "dependabot"] }');
    expect(run(entry, ['start', d], scratch)).toBe(
      `cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core ${root}/skill-sets/dependabot -- /tpm`,
    );
  });

  test('symlink から呼んでも repo を正しく求める', () => {
    const link = join(scratch, 'roster-link');
    symlinkSync(entry, link);
    // scratch の直下には、ほかの試験が設定を置いた folder がある（その skill-sets も足される）ので、空の folder で打つ。
    expect(run(link, ['start'], folder(null))).toMatch(new RegExp(`--add-dir ${root}/skill-sets/core -- /tpm$`));
  });

  test('共有の物の宣言（infra）が無ければ警告の枠を出し、全て在れば出さない（止めはしない。AI-61・t-c36s）', () => {
    const bare = folder(null);
    const r = spawnSync(entry, ['start', bare], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(r.stderr).toContain('⚠ 警告: この project の設定に、共有の物の守り（infra の宣言）が足りません');
    expect(r.stderr).toContain('写す元が見つかりません');
    expect(r.status).toBe(0);
    const declared = folder(JSON.stringify({ infra: Object.fromEntries(SHARED_INFRA.map(name => [name, { guard: 'tpm', match: [`container stop ${name}`] }])) }));
    const s = spawnSync(entry, ['start', declared], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(s.stderr).not.toContain('共有の物の守り（infra の宣言）が足りません');
    expect(s.status).toBe(0);
  });
});

describe('組織の無い folder の入口（AI-148）', () => {
  /** home（env の HOME）の下の、組織の無い班の folder（組める所）。 */
  const team = (): string => {
    const d = join(scratch, 'home', `team${n++}`, 'ai');
    mkdirSync(d, { recursive: true });
    return d;
  };

  test('端末でない start は聞かずに TPM メンバーの 1 行を出し、端末で打つ道だけを知らせる（何も書かない）', () => {
    const d = team();
    const r = spawnSync(entry, ['start', '--print', d], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(new RegExp(`^cd ${d} && .* -- /tpm\n$`));
    expect(r.stderr).toMatch(/組織が見つかりません。端末で roster start（か roster setup）を打つと、この folder を班にし、隣に組織 .*\/engineering を組む案を出して \[y\/N\] を聞きます/);
    expect(r.stderr).not.toMatch(/--print/);
    expect(existsSync(join(d, '..', 'engineering'))).toBe(false);
  });

  test('setup --check は案を出して 10 で終わる（何も書かない）', () => {
    const d = team();
    const r = spawnSync(entry, ['setup', '--check'], { cwd: d, encoding: 'utf8', env: env() });
    expect(r.status).toBe(10);
    expect(r.stdout).toMatch(/この folder（.*）を班にし、隣に組織の folder .*\/engineering を作る案/);
    expect(existsSync(join(d, '..', 'engineering'))).toBe(false);
    expect(existsSync(join(d, '.claude'))).toBe(false);
  });

  test('HUMAN の端末でない setup は案を出さず、書かずに断る', () => {
    const d = team();
    const r = spawnSync(entry, ['setup'], { cwd: d, encoding: 'utf8', env: env() });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/roster setup は、HUMAN が自分の terminal で実行する/);
    expect(existsSync(join(d, '..', 'engineering'))).toBe(false);
  });
});

describe('roster infra run の出力（local-67）', () => {
  test('子の標準出力は標準出力へ、標準エラーは標準エラーへ分けて渡し、終了コードも渡す（標準出力だけを file に向けても標準エラーの行が混ざらない）', () => {
    const d = folder(JSON.stringify({ infra: { scratch: { guard: 'free', match: ['scratch-cmd '] } } }));
    const out = join(d, 'out.txt');
    const err = join(d, 'err.txt');
    // 標準出力と標準エラーを別の file に向けて、本物の bin/roster を起こす（段 10 の `export > <file>` と同じ受け方）。
    const r = spawnSync('sh', ['-c', `${shellQuote(entry)} infra run scratch -- sh -c 'echo "{\\"ok\\":true}"; echo "[1/6] Fetching image" >&2; exit 3' > ${shellQuote(out)} 2> ${shellQuote(err)}`], { cwd: d, encoding: 'utf8', env: env({ ROSTER_PROJECT: d, ROSTER_STATE: mkdirp(join(d, 'state')) }) });
    expect(r.status).toBe(3);
    expect(readFileSync(out, 'utf8')).toBe('{"ok":true}\n');
    expect(readFileSync(err, 'utf8')).toContain('[1/6] Fetching image\n');
    expect(readFileSync(err, 'utf8')).not.toContain('"ok"');
  });
});

describe('直下の folder の設定', () => {
  /** 直下に、設定のある folder（a・b）と、設定の無い folder（c）・見ない folder（.hidden・node_modules）を持つ folder。 */
  const parent = (own: string | null): string => {
    const d = folder(own);
    const put = (name: string, text: string | null): void => {
      mkdirSync(join(d, name, '.claude', 'roles'), { recursive: true });
      if (text !== null) writeFileSync(join(d, name, '.claude', 'roles', 'config.jsonc'), text);
    };
    put('b', '{ "skill-sets": ["dependabot"] }');
    put('a', '{ "tracker": "jira" }');
    put('c', null);
    put('.hidden', '{ "skill-sets": ["nope"] }');
    put('node_modules', '{ "skill-sets": ["nope"] }');
    return d;
  };

  test('直下の folder の skill-sets も足し、-v は読んだ設定を並べる', () => {
    const d = parent(null);
    const r = spawnSync(entry, ['start', '-v', d], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(r.stdout.trimEnd()).toBe(`cd ${d} && ${head(d)} --add-dir ${root}/skill-sets/core ${root}/skill-sets/dependabot -- /tpm`);
    expect(r.stderr.split('\n').filter(l => l.startsWith('roster: config'))).toEqual([
      `roster: config      ${d}/.claude/roles/config.jsonc（なし）`,
      `roster: config      ${d}/a/.claude/roles/config.jsonc（あり）`,
      `roster: config      ${d}/b/.claude/roles/config.jsonc（あり）`,
    ]);
  });

  test('folders を書けば、書いた folder だけを集める', () => {
    expect(run(entry, ['start', parent('{ "folders": ["a"] }')], scratch)).toMatch(/--add-dir \S+\/skill-sets\/core -- \/tpm$/);
    expect(run(entry, ['start', parent('{ "folders": [] }')], scratch)).toMatch(/--add-dir \S+\/skill-sets\/core -- \/tpm$/);
  });
});

describe('--verbose', () => {
  test.each([['--verbose'], ['-v']])('%s なら stderr に説明を出し、stdout は 1 行のまま', (flag) => {
    const d = folder('{ "skill-sets": ["dependabot"] }');
    const r = spawnSync(entry, ['start', flag, d], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(r.status).toBe(0);
    expect(r.stdout.trimEnd()).toBe(run(entry, ['start', d], scratch));
    expect(r.stderr).toContain(`roster: config      ${d}/.claude/roles/config.jsonc（あり）\n`);
    expect(r.stderr).toContain('roster: skill-sets  dependabot（');
    expect(r.stderr).toMatch(/^roster: core +\S+\/skill-sets\/core → .*\/tpm/m);
    expect(r.stderr).toMatch(/^roster: dependabot +\S+\/skill-sets\/dependabot → .*\/dependabot-triage/m);
  });

  test('メンバーの居場所で打っても、受け継いだ状態の folder を使わない', () => {
    // 受け継いだ path が無い folder を指していると、使えば止まる（stateDir の守り）。
    const dir = folder(null);
    const r = spawnSync(entry, ['start', dir], { cwd: scratch, encoding: 'utf8', env: env({ ROSTER_STATE: join(scratch, 'gone') }) });
    expect(r.stderr).toBe(startWarnings(dir));
    expect(r.status).toBe(0);
  });

  test('旗が無ければ stderr には castlist と infra の警告だけを出す（terminal でないので色の符号は無い）', () => {
    const dir = folder(null);
    const r = spawnSync(entry, ['start', dir], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(r.stderr).toBe(startWarnings(dir));
    expect(r.stderr).toContain('⚠ 警告: castlist（セッションの台帳）を設定していません');
    expect(r.stderr).not.toContain('\u001b[');
  });
});

describe('誤りなら 1 行を出さずに止まる', () => {
  test.each([
    ['無い skill セット', '{ "skill-sets": ["nope"] }', /skill セットがありません: nope/],
    ['壊れた JSON', '{ skill-sets: ', /JSONC として読めません/],
    ['配列でない skill-sets', '{ "skill-sets": "dependabot" }', /skill-sets は skill セットの名前/],
    ['道を含む skill セットの名前', '{ "skill-sets": ["../x"] }', /skill-sets は skill セットの名前/],
  ])('%s', (_, text, message) => {
    const r = runFailing([folder(text)]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(message);
    expect(r.stdout).toBe('');
  });

  test('古い config.json があれば、名前を替えるよう言って止まる', () => {
    const d = folder(null);
    writeFileSync(join(d, '.claude', 'roles', 'config.json'), '{ "skill-sets": ["dependabot"] }');
    const r = runFailing([d]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`${d}/.claude/roles/config.json は読みません。config.jsonc に名前を替えてください`);
    expect(r.stdout).toBe('');
  });

  test('無い folder', () => {
    const r = runFailing([join(scratch, 'nope')]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/folder がありません/);
    expect(r.stdout).toBe('');
  });

  test.each([
    ['引数が多すぎる', ['a', 'b']],
    ['知らない旗', ['--no-such-flag']],
  ])('%sなら使い方の誤りで exit 2', (_, args) => {
    const r = runFailing(args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe('');
  });
});

describe('命令の一覧', () => {
  test('命令を渡さなければ、使い方を出して exit 2', () => {
    const r = spawnSync(entry, [], { cwd: scratch, encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('Usage: roster');
  });

  test('命令の木は protocol.ts の COMMANDS と揃っている', () => {
    expect(commandPaths(buildProgram()).sort()).toEqual([...COMMANDS].sort());
  });

  test('決まりの誤りは roster: で始まる 1 行を出して exit 1', () => {
    // scratch の直下には、ほかの試験がわざと誤りを書いた設定がある（集めて読むと止まる）ので、空の folder で打つ。受け継いだ $ROSTER_PROJECT も消す。
    const r = spawnSync(entry, ['ask', 'tpm', 'x', '--waiting-for', 'y'], { cwd: folder(null), encoding: 'utf8', env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), ROSTER_STATE: mkdirp(join(scratch, 'state')) } });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/^roster: \$ROSTER_KEY がありません/);
  });

  test('前の名 castlist cache-backfill は、help に出さずに通し、新しい名 interval-backfill を stderr に 1 行出す（castlist 4.0.0。t-wbzy）', () => {
    const help = spawnSync(entry, ['castlist', '--help'], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(help.stdout).toContain('interval-backfill');
    expect(help.stdout).not.toContain('cache-backfill');
    // 空の folder で打つので、送り足しそのものは設定の無さで止まる。前の名が通って新しい名を出すことだけを見る。
    const r = spawnSync(entry, ['castlist', 'cache-backfill', '--dry-run'], { cwd: folder(null), encoding: 'utf8', env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), ROSTER_STATE: mkdirp(join(scratch, 'state')) } });
    expect(r.stderr).not.toContain('unknown command');
    expect(r.stderr.split('\n')[0]).toBe('roster: castlist cache-backfill は castlist interval-backfill に名を替えた（castlist 4.0.0 に合わせて）。次からは roster castlist interval-backfill を打つ');
    const now = spawnSync(entry, ['castlist', 'interval-backfill', '--dry-run'], { cwd: folder(null), encoding: 'utf8', env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), ROSTER_STATE: mkdirp(join(scratch, 'state')) } });
    expect(now.stderr).not.toContain('名を替えた');
    expect(now.status).toBe(r.status);
  });

  test('前の名 ask pm・ask ceo・wait pm・wait ceo は、help に出さずに今の名 ask human・wait human と同じに動く（t-pdu8・local-78）', () => {
    const help = spawnSync(entry, ['ask', '--help'], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(help.stdout).toMatch(/^ {2}human /m);
    expect(help.stdout).not.toMatch(/\bpm\b/);
    expect(help.stdout).not.toMatch(/^ {2}ceo /m);
    // 空の folder で打つので、どちらも Key の無さで止まる。前の名が今の名と同じ所まで通ることだけを見る。
    const at = { cwd: folder(null), encoding: 'utf8' as const, env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), ROSTER_STATE: mkdirp(join(scratch, 'state')) } };
    const ask = (name: string) => spawnSync(entry, ['ask', name, '--url', 'http://127.0.0.1:8801/p/k/confirm-1.html', '--item', '案', '--waiting-for', '案'], at);
    // 前の名は、命令の本体より先に stderr に 1 行を出し、記録（former-names.jsonl）に 1 行足す（本体が落ちても出る）。今の名では出さない。
    const recorded = (): number => {
      const file = join(at.env.ROSTER_STATE, FORMER_NAMES_FILE);
      return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').length : 0;
    };
    const [pm, ceo, human] = [ask('pm'), ask('ceo'), ask('human')];
    expect(human.stderr).not.toContain('unknown command');
    expect(human.stderr).not.toContain('前の名');
    expect([pm.status, pm.stderr]).toEqual([human.status, `${formerNameLine('roster ask pm', 'roster ask human')}\n${human.stderr}`]);
    expect([ceo.status, ceo.stderr]).toEqual([human.status, `${formerNameLine('roster ask ceo', 'roster ask human')}\n${human.stderr}`]);
    expect(recorded()).toBe(2);
    const wait = (kind: string) => spawnSync(entry, ['wait', kind, '案'], at);
    const [waitPm, waitCeo, waitHuman, waitOther] = [wait('pm'), wait('ceo'), wait('human'), wait('boss')];
    expect([waitPm.status, waitPm.stderr]).toEqual([waitHuman.status, `${formerNameLine('roster wait pm', 'roster wait human')}\n${waitHuman.stderr}`]);
    expect([waitCeo.status, waitCeo.stderr]).toEqual([waitHuman.status, `${formerNameLine('roster wait ceo', 'roster wait human')}\n${waitHuman.stderr}`]);
    expect(recorded()).toBe(4);
    expect(waitOther.stderr).toMatch(/kind は work・human・tpm・review・lead のどれか/);
    // wait heavy の旗の組（t-9eh8）: 理由が 1 つと --until が要り、ほかの kind には付けられない。
    const heavy = (...args: string[]) => spawnSync(entry, ['wait', ...args], at).stderr;
    expect(heavy('heavy', 'build', '--until', '2026-12-25T23:00:00Z')).toMatch(/--queue（順番待ち）か --load（環境が混んでいる）のどちらか 1 つ/);
    expect(heavy('heavy', 'build', '--queue', '--load', '--until', '2026-12-25T23:00:00Z')).toMatch(/どちらか 1 つ/);
    expect(heavy('heavy', 'build', '--queue')).toMatch(/--until <頼み直す時刻>/);
    expect(heavy('heavy', 'build', '--hand', '--queue', '--until', '2026-12-25T23:00:00Z')).toMatch(/--hand は roster wait human だけ/);
    expect(heavy('tpm', 'build', '--queue')).toMatch(/--queue・--load・--until は roster wait heavy に付けます/);
  });

  test('命令は roster member、旗は --members だけ（前の名 roster seat・--seats は受けない。t-2gjz）', () => {
    const help = spawnSync(entry, ['--help'], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(help.stdout).toMatch(/^ {2}member /m);
    const assignHelp = spawnSync(entry, ['assign', '--help'], { cwd: scratch, encoding: 'utf8', env: env() });
    expect(assignHelp.stdout).toContain('--members');
    // 空の folder・空の状態で打つ（試験を流すメンバーの $ROSTER_KEY は受け継がない）。
    const at = (args: string[]) => spawnSync(entry, args, { cwd: folder(null), encoding: 'utf8', env: { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(scratch, 'xdg-state'), ROSTER_STATE: mkdirp(join(scratch, `state${n++}`)) } });
    expect(at(['seat', 'close', 'pagetray']).stderr).toContain('unknown command \'seat\'');
    const brief = ['--brief', 'http://127.0.0.1:1/b.html', '--wait', '0'];
    expect(at(['assign', 'AI-36', '--role', 'tech-lead', ...brief, '--seats', '2']).stderr).toContain('unknown option \'--seats\'');
    expect(at(['assign', 't-x7k2', '--role', 'software-engineer', ...brief, '--members', '2']).stderr).toMatch(/^roster: --members は --role tech-lead だけに付ける/);
    expect(at(['assign', 't-x7k3', '--role', 'tech-lead', ...brief, '--members', '6']).stderr).toMatch(/^roster: --members は 1〜5 の整数にしてください/);
  });

  test('roster init は無い（TPM メンバーも roster hello で名乗る）', () => {
    const r = spawnSync(entry, ['init'], { cwd: scratch, encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('unknown command \'init\'');
  });
});

describe('命令の入口（runProgram）は、非同期の誤りも同期の誤りと同じに扱う', () => {
  /** program を動かし、stderr に書いた字と、process.exit に渡した終了コード（呼ばなければ undefined）を返す。process.env は env に替え、後で戻す。 */
  const runIn = async (program: Command, args: string[], env: NodeJS.ProcessEnv = {}): Promise<{ stderr: string, status: number | undefined }> => {
    let stderr = '';
    let status: number | undefined;
    const write = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      stderr += String(chunk);
      return true;
    });
    const exit = vi.spyOn(process, 'exit').mockImplementation((code?: string | number | null) => {
      status ??= Number(code ?? 0);
      return undefined as never;
    });
    const saved = process.env;
    // 試験を流すメンバーの居場所の roster の環境変数は渡さない（本物の project と状態の folder を読まない）。
    process.env = { ...withoutRosterEnv(saved), ...env };
    try {
      await runProgram(['node', 'roster', ...args], program);
    }
    finally {
      process.env = saved;
      write.mockRestore();
      exit.mockRestore();
    }
    return { stderr, status };
  };

  test.each([
    ['同期', () => {
      throw new TpmError('決まりの誤り');
    }],
    ['非同期', async () => {
      await Promise.resolve();
      throw new TpmError('決まりの誤り');
    }],
  ])('命令が%sに TpmError を投げれば、roster: で始まる 1 行を出して exit 1', async (_, action) => {
    const program = new Command().name('roster');
    program.command('boom').action(action);
    expect(await runIn(program, ['boom'])).toEqual({ stderr: 'roster: 決まりの誤り\n', status: 1 });
  });

  test('guard の決めが非同期に誤っても、roster guard: で止めて exit 2', async () => {
    const d = folder(null);
    const stdin = JSON.stringify({ session_id: 's-async', tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: d });
    // castlist の URL の形の誤りは、castlist の分（Bash を通すと決めた後）で投げる。
    const r = await runIn(buildProgram(() => stdin), ['guard'], { ROSTER_PROJECT: d, XDG_STATE_HOME: join(d, 'xdg-state'), ROSTER_STATE: mkdirp(join(d, 'state')), ROSTER_CASTLIST_URL: 'http://example.com:1' });
    expect(r.status).toBe(2);
    expect(r.stderr).toBe('roster guard: guard が命令を見られません: $ROSTER_CASTLIST_URL は http://127.0.0.1:<port> か http://localhost:<port> の形にしてください: http://example.com:1\n');
  });

  test.each(['session-start', 'session-end'])('castlist %s の hook は、非同期に誤っても stderr に 1 行を書いて 0 で終わる', async (hook) => {
    const d = folder(null);
    const stdin = JSON.stringify({ session_id: 's-async', source: 'startup', cwd: d });
    const r = await runIn(buildProgram(() => stdin), ['castlist', hook], { ROSTER_PROJECT: d, XDG_STATE_HOME: join(d, 'xdg-state'), ROSTER_STATE: mkdirp(join(d, 'state')), ROSTER_CASTLIST_URL: 'http://example.com:1' });
    // hook の失敗を Claude Code の画面に出さないため、どんな誤りでも 0（process.exit を呼ばない）。
    expect(r.status).toBeUndefined();
    expect(r.stderr).toMatch(new RegExp(`^roster castlist ${hook}: [^\\n]+\\n$`));
  });
});
