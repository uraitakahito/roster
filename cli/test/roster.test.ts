import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { missingCastlistWarning } from '../src/castlist.ts';
import { hello, inboxNow } from '../src/commands/role-side.ts';
import { askTpm, assertRead, dismiss } from '../src/commands/messages.ts';
import { assign, close, configLines, newKey, recordingTo, roles, tpmShownTitle } from '../src/commands/tpm-side.ts';
import { createContext, type Context } from '../src/context.ts';
import { buildCommand } from '../src/command.ts';
import { isTpmRole, memberModelStatus, modelLabel, modelStatus, ROLES, TPM_COLOR, TPM_TITLE } from '../src/protocol.ts';
import { ownAddress, readRole, requireRole, topTpm, writeRole } from '../src/roster.ts';
import { claudeArgs, roleEnv } from '../src/run-role.ts';
import { shownWait } from '../src/status.ts';
import { TpmError } from '../src/skill-sets.ts';
import type { View } from '../src/transport/types.ts';
import { BRIEF, finish, withPort, world, writeTpmRow } from './helpers.ts';

const SE = { role: 'software-engineer', title: '計画と実装', brief: BRIEF, wait: 0 } as const;
/** TPM メンバーの名乗りの旗。 */
const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** メンバーに付く、メッセージを渡す hook（guardSettings）。待つ命令は背景で動く。 */
const WAITING = { type: 'command', async: true, asyncRewake: true, timeout: 86400, command: '/r/cli/bin/roster mail wait' };
/** 圧縮の時だけ、読み直す物を出す hook（SessionStart の別の項）。 */
const AFTER_COMPACT = { matcher: 'compact', hooks: [{ type: 'command', command: '/r/cli/bin/roster after-compact' }] };
const GATE = [{ matcher: 'Bash', hooks: [{ type: 'command', command: '/r/cli/bin/roster mail gate' }] }];
const MAIL_HOOKS = { PostToolUse: GATE, PostToolUseFailure: GATE, Stop: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail claim --keep || true' }, WAITING, { type: 'command', async: true, timeout: 120, command: '/r/cli/bin/roster reads sync || true' }] }], UserPromptSubmit: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster mail prompt' }] }] };

describe('hello（TPM メンバー）', () => {
  test('役 tpm の行として名乗る: 宛先を名簿の行に書き、状態を出し、名簿を出す（自分の行は出さない。t-wr54）', async () => {
    const w = world();
    expect(await hello(w.tpm)).toEqual([...missingCastlistWarning(w.tpm), 'TPM メンバーの宛先: file:tpm', `設定: ${w.project}/.claude/roles/config.jsonc`, '課題管理: none（既定）・連携: file', '文書の食い違い: 全て挙げるだけ（既定）', '名簿: メンバーはいない']);
    expect(readRole(w.tpm, 'tpm')).toMatchObject({ key: 'tpm', role: 'tpm', address: 'file:tpm', seat: 'file:tpm', cwd: w.tpm.project, team: w.tpm.project, boss: 'ceo', title: `${basename(w.tpm.project)}｜Technical Program Manager` });
    expect(w.tpm.state.read('tpm.jsonc')).toBeUndefined();
    expect(w.wire.status('file:tpm')).toEqual({ model: 'Opus 5.5 · medium', wait: '作業中: 起動' });
  });

  test('Key と役 tpm・director の無い session は、TPM メンバーとして名乗れない（roster start で起こす。t-wr54）', async () => {
    const w = world({}, { ROSTER_KEY: '', ROSTER_ROLE: '' });
    await expect(hello(w.tpm)).rejects.toThrow('Director と 1 班の TPM メンバーは HUMAN の roster start で、班の TPM メンバーは Director の roster assign tpm/<班> --role tpm --cwd <班の folder> で起こします');
  });

  test('状態の model・effort は、同じ環境変数で roster start が出す 1 行と揃う', async () => {
    const env = { ROSTER_MODEL: 'claude-fable-5-2', ROSTER_EFFORT: 'high' };
    const w = world({}, env);
    await hello(w.tpm);
    const line = buildCommand('/w', w.tpm.root, [], env);
    expect(line).toContain(' --model claude-fable-5-2 --effort high ');
    expect(w.wire.status('file:tpm')?.model).toBe(modelStatus('claude-fable-5-2', 'high'));
  });

  test('effort は 旗 > $CLAUDE_EFFORT（実際の effort）> $ROSTER_EFFORT、model は 旗 > $ROSTER_MODEL', async () => {
    const w = world({}, { ROSTER_MODEL: 'claude-fable-5-2', ROSTER_EFFORT: 'high', CLAUDE_EFFORT: 'low' });
    await hello(w.tpm);
    expect(w.wire.status('file:tpm')?.model).toBe('Fable 5.2 · low');
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'max' });
    expect(w.wire.status('file:tpm')?.model).toBe('Opus 5.5 · max');
  });

  test('古い名（TPM_MODEL など）は読まず、残っていれば知らせる。起こしの印の古い名は、起こし直すよう知らせる', async () => {
    const w = world({}, { TPM_MODEL: 'claude-fable-5-2', TPM_PAGES_URL: 'http://old', TPM_LAUNCH: 'x' });
    const lines = await hello(w.tpm);
    expect(lines).toContain('環境変数の古い名は読みません。新しい名に替えてください: TPM_MODEL → ROSTER_MODEL・TPM_PAGES_URL → ROSTER_PAGES_URL（HUMAN に伝える）');
    expect(lines).toContain('この TPM メンバーは、道具の名を替える前の roster start の 1 行で起きています（TPM_LAUNCH）。roster start で起こし直してください（HUMAN に伝える）');
    expect(w.wire.status('file:tpm')?.model).toBe('Opus 5.5 · medium');
  });
});

/** 見せる操作を差し替えた TPM メンバー（自分の居場所は一覧に載らないので、file の連携では題・色を読めない）。 */
const painting = (tpm: Context, present: (address: string, view: View) => void): Context => withPort(tpm, { present });

describe('居場所の色', () => {
  test('どの役割も色を持ち、TPM メンバーとも互いとも違う。選んだ居場所の地の青と紛れる色は使わない', () => {
    // TPM 側の役（tpm・director）は TPM メンバーの色（ROLES の頭の 2 つ）。メンバーの役は、互いと TPM メンバーと違う。
    expect([ROLES.tpm.color, ROLES.director.color]).toEqual([TPM_COLOR, TPM_COLOR]);
    const colors = [TPM_COLOR, ...Object.entries(ROLES).filter(([name]) => !isTpmRole(name)).map(([, r]) => r.color)];
    expect(colors).toEqual(['Amber', 'Green', 'Red', 'Orange', 'Magenta', 'Purple', 'Pink', 'Olive', 'Yellow']);
    expect(new Set(colors).size).toBe(colors.length);
    for (const blue of ['Blue', 'Navy', 'Indigo', 'Aqua', 'Teal', 'Charcoal']) expect(colors).not.toContain(blue);
  });

  test('roster assign は、起こしたメンバーに役割の色を付ける', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    await assign(w.tpm, 'devops', { role: 'devops-engineer', wait: 0 });
    await assign(w.tpm, 'gh#1', { role: 'sustaining-engineer', wait: 0 });
    expect(['file:1', 'file:2', 'file:3'].map(a => w.wire.look(a)?.color)).toEqual(['Green', 'Orange', 'Magenta']);
  });

  test('roster assign --role tech-lead は、題 Lead <Key>: <短い題> のメンバーを起こし、名乗りは依頼書を返す', async () => {
    const w = world();
    await hello(w.tpm);
    const out = await assign(w.tpm, 'AI-36', { role: 'tech-lead', title: '3 つの repo', brief: BRIEF, wait: 0 });
    expect(out[0]).toBe('起こした: Lead AI-36: 3 つの repo（file:1・Opus 5.5 · medium）');
    expect(w.wire.look('file:1')?.color).toBe('Red');
    const said = await hello(w.role('AI-36', 'file:1'));
    expect(said).toContain('役割: Tech Lead');
    expect(said).toContain('課題の Key: AI-36');
    expect(said).toContain(`依頼書: ${BRIEF}`);
  });

  test('メンバーも、名乗る時に自分の居場所に役割の色を付け直す（起こす時に付けられなかったメンバー・前から居るメンバー）', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    w.wire.present('file:1', { color: 'Red' });
    await hello(w.role('t-x7k2', 'file:1'));
    expect(w.wire.look('file:1')?.color).toBe('Green');
  });

  test('組織（設定の欄 org が真）の Director は、題の尻を Director of Engineering にし、名簿の行にも書く。設定の行にも出す。差出人の名は変えない（t-sgnw・t-wr54）', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering' });
    const painted: [string, View][] = [];
    const out = await hello(painting(w.tpm, (address, view) => painted.push([address, view])));
    expect(painted[0]?.[1].title).toBe('engineering｜Director of Engineering');
    expect(readRole(w.tpm, 'director')).toMatchObject({ role: 'director', title: 'engineering｜Director of Engineering' });
    expect(out.join('\n')).toContain('組織: はい（roster start が Director を起こす）（org）');
    expect(tpmShownTitle('/somewhere/engineering', 'director')).toBe('engineering｜Director of Engineering');
    expect(tpmShownTitle('/somewhere/engineering', 'tpm')).toBe('engineering｜Technical Program Manager');
    expect(TPM_TITLE).toBe('Technical Program Manager');
  });

  test('org は project の folder の設定だけを読む。直下の folder の値は読まず、そう出す。形が違えば設定の誤り。前の欄 title は止める（t-wr54）', async () => {
    // 直下に org が真の folder があると、組織の見つけ方がそれを組織に選ぶ（org.ts）ので、読まないことは偽の値で見る。
    const w = world({}, {}, { repo: { org: false } });
    const painted: [string, View][] = [];
    const out = await hello(painting(w.tpm, (address, view) => painted.push([address, view])));
    expect(painted[0]?.[1].title).toBe(`${basename(w.tpm.project)}｜Technical Program Manager`);
    expect(out.join('\n')).toContain('組織: いいえ（読まない。組織はこの folder の設定で決まる）');
    expect(() => world({ org: 'yes' })).toThrow(/org は true か false/);
    expect(() => world({ title: 'director' })).toThrow(/title は外しました/);
  });

  test('設定の欄 director を読み、名乗りの設定の行に出す。直下の folder の値は読まない。形が違えば設定の誤り（t-pdu8 の C2）', async () => {
    const w = world({ director: 'engineering' });
    expect(w.tpm.config.director).toBe('engineering');
    expect((await hello(w.tpm)).join('\n')).toContain('上司の Director: engineering の project の TPM メンバー（director。');
    const sub = world({}, {}, { repo: { director: 'engineering' } });
    expect(sub.tpm.config.director).toBeUndefined();
    expect((await hello(sub.tpm)).join('\n')).toContain('上司の Director: engineering（読まない。この folder の設定で決まる）');
    for (const bad of [3, '', 'a/b', 'two words', '..', 'エンジニア', 'a:b', ['engineering']]) {
      expect(() => world({ director: bad }), String(bad)).toThrow(/director は、上司の Director の project の folder の名/);
    }
  });

  test('TPM メンバーは、名乗る時に自分の居場所に題・色・model を見せる。題の頭に project の folder の名を出す（差出人の名は変えない）。見せられなくても名乗りは止めず、1 行で知らせる', async () => {
    const w = world();
    const painted: [string, View][] = [];
    await hello(painting(w.tpm, (address, view) => painted.push([address, view])));
    expect(painted[0]).toEqual(['file:tpm', { title: `${basename(w.tpm.project)}｜Technical Program Manager`, color: 'Amber', mark: '📋', model: 'Opus 5.5 · medium' }]);
    expect(tpmShownTitle('/somewhere/web-capture')).toBe('web-capture｜Technical Program Manager');
    expect(TPM_TITLE).toBe('Technical Program Manager');
    expect(readRole(w.tpm, 'tpm')?.title).toBe(`${basename(w.tpm.project)}｜Technical Program Manager`);
    const out = await hello(painting(w.tpm, () => {
      throw new Error('unknown color');
    }));
    expect(out).toContain('居場所に見せられなかった（題・色・印・状態 model。命令は続けた）: unknown color');
    // 名乗った宛先と居場所の印を覚える（後の命令は、道具に聞かずに照らす）。
    expect(readRole(w.tpm, 'tpm')).toMatchObject({ address: 'file:tpm', seat: 'file:tpm', title: `${basename(w.tpm.project)}｜Technical Program Manager` });
  });
});

describe('assign', () => {
  test('Auditor は、TPM メンバーの roster assign では起こせない（役割でも Key でも）', async () => {
    const w = world();
    await expect(assign(w.tpm, 't-x7k2', { role: 'auditor', wait: 0 })).rejects.toThrow(/Auditor（Key audit）は、HUMAN が roster audit start で起こします/);
    await expect(assign(w.tpm, 'audit', { ...SE })).rejects.toThrow(/Auditor（Key audit）は、HUMAN が roster audit start で起こします/);
    expect(await roles(w.tpm)).toEqual(['名簿: メンバーはいない']);
    expect(w.wire.list()).toEqual([]);
  });

  test('名簿に書き、短い命令で居場所を作る', async () => {
    const w = world();
    const out = await assign(w.tpm, 't-x7k2', SE);
    const record = requireRole(w.tpm, 't-x7k2');
    expect(record).toEqual({
      key: 't-x7k2',
      role: 'software-engineer',
      title: 'SWE t-x7k2: 計画と実装',
      cwd: w.project,
      addDirs: [`${w.tpm.root}/skill-sets/core`],
      model: 'claude-opus-5-5',
      effort: 'medium',
      permissionMode: 'bypassPermissions',
      brief: BRIEF,
      firstBrief: BRIEF,
      address: 'file:1',
      // 班は打った TPM メンバーの班、上は打った TPM メンバー（t-wr54）。
      team: w.project,
      boss: 'tpm',
    });
    expect(w.wire.command('file:1')).toBe(`${w.tpm.root}/cli/bin/roster run-role t-x7k2 --project ${w.project} --state ${w.tpm.state.dir}`);
    expect(w.wire.list()).toEqual([{ address: 'file:1', title: 'SWE t-x7k2: 計画と実装' }]);
    expect(out).toEqual(['起こした: SWE t-x7k2: 計画と実装（file:1・Opus 5.5 · medium）', `folder: ${w.project}`, '名乗り（roster hello）は待っていない']);
  });

  test('model などは 旗 > config.jsonc > 役割の既定 の順で決まる', async () => {
    const w = world({ 'skill-sets': ['dependabot'], 'devops-engineer': { model: 'claude-fable-5-2' } });
    await assign(w.tpm, 'devops', { role: 'devops-engineer', wait: 0, effort: 'high' });
    expect(requireRole(w.tpm, 'devops')).toMatchObject({
      title: 'DevOps',
      model: 'claude-fable-5-2',
      effort: 'high',
      permissionMode: 'bypassPermissions',
      addDirs: [`${w.tpm.root}/skill-sets/core`, `${w.tpm.root}/skill-sets/dependabot`],
    });
  });

  test('メンバーの既定は、メンバーを起こす folder（--cwd）の設定 > project の folder の設定。直下の folder どうしは合わせない', async () => {
    const w = world({ 'software-engineer': { model: 'claude-fable-5-2', effort: 'low' } }, {}, {
      skills: { 'software-engineer': { effort: 'high' }, 'skill-sets': ['dependabot'] },
      web: { 'software-engineer': { effort: 'max', permissionMode: 'acceptEdits' } },
    });
    await assign(w.tpm, 't-x7k2', { role: 'software-engineer', wait: 0, cwd: join(w.project, 'skills') });
    // skill-sets は、どの folder で起こしても合わせた物
    expect(requireRole(w.tpm, 't-x7k2')).toMatchObject({ model: 'claude-fable-5-2', effort: 'high', permissionMode: 'bypassPermissions', cwd: join(w.project, 'skills'), addDirs: [`${w.tpm.root}/skill-sets/core`, `${w.tpm.root}/skill-sets/dependabot`] });
    await assign(w.tpm, 't-y8m3', { role: 'software-engineer', wait: 0 });
    expect(requireRole(w.tpm, 't-y8m3')).toMatchObject({ model: 'claude-fable-5-2', effort: 'low', permissionMode: 'bypassPermissions', cwd: w.project });
  });

  test('環境変数は config.jsonc のメンバーの欄に負け、役割の既定に勝つ', async () => {
    const env = { ROSTER_MODEL: 'claude-sonnet-5-5', ROSTER_EFFORT: 'high', ROSTER_PERMISSION_MODE: 'acceptEdits' };
    const w = world({ 'devops-engineer': { model: 'claude-fable-5-2' } }, env);
    await assign(w.tpm, 'devops', { role: 'devops-engineer', wait: 0 });
    expect(requireRole(w.tpm, 'devops')).toMatchObject({ model: 'claude-fable-5-2', effort: 'high', permissionMode: 'acceptEdits' });
    await assign(w.tpm, 'gh#1', { role: 'sustaining-engineer', wait: 0, effort: 'low' });
    expect(requireRole(w.tpm, 'gh#1')).toMatchObject({ model: 'claude-sonnet-5-5', effort: 'low', permissionMode: 'acceptEdits' });
  });

  test('メンバーが名乗るまで待つ', async () => {
    const w = world();
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    let n = 0;
    const tpm = {
      ...w.tpm,
      sleep: async () => {
        n += 1;
        if (n === 2) await hello(w.role('t-x7k2', 'file:1'));
      },
    };
    expect((await assign(tpm, 't-x7k2', { ...SE, wait: 90 })).at(-1)).toBe('名乗った（roster hello が来た）');
    expect(n).toBe(2);
  });

  test('名乗らなければ、画面の終わりを添えて止まり、居場所は残す', async () => {
    const w = world();
    const tpm = withPort(w.tpm, { read: () => 'line 1\nError: something\n' });
    await expect(assign(tpm, 't-x7k2', { ...SE, wait: 4 })).rejects.toThrow(/4 秒たっても名乗りません。居場所は残してあります。画面の終わり:\nline 1\nError: something/);
    expect(w.slept()).toBe(2);
    expect(w.wire.list()).toHaveLength(1);
  });

  test('名乗らないまま、起こした命令が終わっていれば、残っていると言わずに、終わったと知らせる（宛先は残す）', async () => {
    const w = world();
    const tpm = withPort(w.tpm, { read: () => 'zsh: command not found: claude\n', alive: () => false });
    await expect(assign(tpm, 't-x7k2', { ...SE, wait: 4 })).rejects.toThrow(/4 秒たっても名乗りません。居場所で起こした命令は、もう終わっています（名簿には「消えた」と出る。片付けは roster close t-x7k2）。画面の終わり:\nzsh: command not found: claude/);
    expect(readRole(w.tpm, 't-x7k2')?.address).toBeDefined();
  });

  test('名乗らないまま、道具が居場所の在る無しに答えなくても、画面の終わりは出す', async () => {
    const w = world();
    const noCore = (): boolean => {
      throw new TpmError('core が応えません\n2 行目');
    };
    const tpm = withPort(w.tpm, { read: () => 'zsh: command not found: claude\n', alive: noCore });
    await expect(assign(tpm, 't-x7k2', { ...SE, wait: 4 })).rejects.toThrow(/4 秒たっても名乗りません。居場所が残っているか分かりません（道具が答えない: core が応えません）。画面の終わり:\nzsh: command not found: claude/);
    expect(readRole(w.tpm, 't-x7k2')?.address).toBeDefined();
  });

  test.each([
    ['信頼のダイアログ', 'Adding a new directory: /x\nIs this a directory you created or one you trust?', /信頼のダイアログで止まっていたので、Yes は押さずに閉じました/],
    ['命令の誤り', 'Unknown command: /software-engineer', /Unknown command でした/],
  ])('%sなら居場所を閉じてから止まる', async (_, screen, message) => {
    const w = world();
    const tpm = withPort(w.tpm, { read: () => screen });
    await expect(assign(tpm, 't-x7k2', { ...SE, wait: 2 })).rejects.toThrow(message);
    expect(w.wire.list()).toEqual([]);
    expect(readRole(w.tpm, 't-x7k2')?.address).toBeUndefined();
  });

  test.each([Number.NaN, -1, Number.POSITIVE_INFINITY])('--wait が %s なら、起こす前に止まる', async (wait) => {
    const w = world();
    await expect(assign(w.tpm, 't-x7k2', { ...SE, wait })).rejects.toThrow(/--wait は 0 以上の数にしてください/);
    expect(w.wire.list()).toEqual([]);
    expect(readRole(w.tpm, 't-x7k2')).toBeUndefined();
  });

  test('動いているメンバーの Key では起こさない。居場所が消えていれば起こし直す', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    await expect(assign(w.tpm, 't-x7k2', { role: 'software-engineer', wait: 0 })).rejects.toThrow(/t-x7k2 のメンバーはもう動いています（file:1）。新しい依頼書を --brief で/);
    expect(w.wire.list()).toHaveLength(1);
    w.wire.stop('file:1');
    expect((await assign(w.tpm, 't-x7k2', SE))[0]).toMatch(/^起こし直した: .*file:2/);
  });

  test('どの設定の課題管理の Key でもない課題は、読んだ設定を並べて断る', async () => {
    await expect(assign(world().tpm, 't-x7k2', { ...SE, issue: 'AI-12' })).rejects.toThrow(/AI-12 に記録を書く課題管理が、どの設定にもありません（読んだ設定: この folder＝none）/);
    await expect(assign(world({}, {}, { skills: { tracker: 'jira' } }).tpm, 'gh-12', { ...SE, issue: 'gh-12' })).rejects.toThrow(/読んだ設定: この folder＝none・skills＝jira/);
    const w = world({ tracker: 'github' });
    await assign(w.tpm, 'gh-12', { ...SE, issue: 'gh-12' });
    expect(requireRole(w.tpm, 'gh-12').issue).toBe('gh-12');
  });

  test('Key に空白などは使えない', async () => {
    await expect(assign(world().tpm, 't x', SE)).rejects.toThrow(TpmError);
  });

  test('t- の Key は t- と英小文字・数字 4 文字だけ。課題管理の Key・devops・<repo>#<PR> は問わない', async () => {
    for (const key of ['t-jsonc-check', 't-abc', 't-abcde', 't-AB12']) {
      await expect(assign(world().tpm, key, SE)).rejects.toThrow(/t- の Key は、前の決まりの t- と英小文字・数字 4 文字だけです.*roster key --title/);
    }
    const w = world();
    expect((await assign(w.tpm, 't-0o1l', SE))[0]).toMatch(/^起こした: SWE t-0o1l: 計画と実装/);
    expect((await assign(w.tpm, 'devops', { role: 'devops-engineer', wait: 0 }))[0]).toMatch(/^起こした: DevOps（/);
    expect((await assign(w.tpm, 'app#12', { role: 'sustaining-engineer', wait: 0 }))[0]).toMatch(/^起こした: Sustaining app#12（/);
  });

  test('名簿にある前の決まりの長い Key は、そのまま【brief】を送れ、起こし直せる', async () => {
    const w = world();
    writeRole(w.tpm, { key: 't-jsonc-check', role: 'software-engineer', title: 'Software Engineer t-jsonc-check: JSONC', cwd: w.project, addDirs: [], model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions' });
    expect((await assign(w.tpm, 't-jsonc-check', SE))[0]).toMatch(/^起こし直した: SWE t-jsonc-check: 計画と実装/);
    // 起こし直したメンバーはまだ名乗っていない（最初の依頼書が済んでいない）ので、済ませてからと添えて送る
    expect((await assign(w.tpm, 't-jsonc-check', { role: 'software-engineer', brief: 'https://claude.ai/artifact/b2', wait: 0, after: true }))[0]).toMatch(/^送った: 【brief】/);
  });
});

describe('newKey（roster key --title。t-ga44）', () => {
  test('local-issues にローカルの課題を作り、その Key を返す（書いた人は名簿の Key）', async () => {
    const w = world();
    expect(await newKey(w.tpm, { title: '作り物の題' })).toEqual({ key: 'local-1', notes: [] });
    expect(w.localIssues.sent).toEqual([{ op: 'CreateIssue', input: { title: '作り物の題', actor: 'tpm' } }]);
    expect(await newKey(w.tpm, { title: '二つ目の題' })).toEqual({ key: 'local-2', notes: [] });
  });

  test('--parent は小文字にそろえて親として送る。答えに親が無ければ（local-issues が古い）添える行を返す', async () => {
    const w = world();
    w.localIssues.add({ title: '作り物の親' });
    expect(await newKey(w.tpm, { title: '作り物の子', parent: 'LOCAL-1' })).toEqual({ key: 'local-2', notes: [] });
    expect(w.localIssues.sent.at(-1)).toEqual({ op: 'CreateIssue', input: { title: '作り物の子', actor: 'tpm', parent: 'local-1' } });
    expect(w.localIssues.issues[1]?.parent).toBe('local-1');
    // 親の欄を捨てる古い local-issues
    const old = world();
    old.localIssues.add({ title: '作り物の親' });
    const send = old.localIssues.client.send;
    old.localIssues.client.send = async command => ({ issue: { ...((await send(command)) as { issue: object }).issue, parent: undefined } });
    expect((await newKey(old.tpm, { title: '作り物の子', parent: 'local-1' })).notes).toEqual(['親を付けられなかった: local-2（local-issues の答えに親 local-1 が無い。local-issues のバージョンが 0.3.0 より古いかを roster task show local-2 で見る）']);
  });

  test('題が空・親が local-N の形でなければ、送らずに止まる', async () => {
    const w = world();
    await expect(newKey(w.tpm, { title: '  ' })).rejects.toThrow(/--title にローカルの課題の短い題/);
    await expect(newKey(w.tpm, { title: '作り物の題', parent: 'EXAMPLE-1' })).rejects.toThrow(/--parent はローカルの課題の Key（local-12 の形）/);
    expect(w.localIssues.sent).toEqual([]);
  });

  test('TPM 側だけが打てる（メンバーの session からは断り、作らない）', async () => {
    const w = world();
    await expect(newKey(w.role('t-x7k2', 'file:1'), { title: '作り物の題' })).rejects.toThrow(/roster key は TPM メンバーの命令です/);
    expect(w.localIssues.issues).toEqual([]);
  });

  test('作った番号が名簿の行か、置き場にページの folder がある Key と重なれば止まる（local-issues の DB を作り直した時）', async () => {
    const w = world();
    w.localIssues.add({ title: '作り物の前の課題' });
    await assign(w.tpm, 'local-1', { ...SE, noIssueCopy: '試験' });
    // local-issues の DB を作り直した（番号が 1 からやり直しになった）。
    w.localIssues.issues.length = 0;
    await expect(newKey(w.tpm, { title: '作り物の題' })).rejects.toThrow(/local-1 を作りましたが、名簿の行か置き場のページの folder.*roster task status local-1 done/);
    mkdirSync(join(w.tpm.env.ROSTER_PAGES_DIR ?? '', basename(w.tpm.state.dir), 'local-2'), { recursive: true });
    await expect(newKey(w.tpm, { title: '作り物の題' })).rejects.toThrow(/local-2 を作りましたが/);
    expect(await newKey(w.tpm, { title: '作り物の題' })).toEqual({ key: 'local-3', notes: [] });
  });

  test('local-issues が応えなければ、作れていないかを見てから打ち直すよう出す', async () => {
    const w = world();
    w.localIssues.down = true;
    await expect(newKey(w.tpm, { title: '作り物の題' })).rejects.toThrow(/応えません.*打ち直す前に、roster task list で作れていないかを見る/s);
  });
});

describe('ローカルの課題を振る（roster assign local-N。t-ga44）', () => {
  test('Key は小文字にそろえ、名簿の課題管理の課題を Key で埋め、写しを置き、記録の先は local', async () => {
    const w = world();
    w.localIssues.add({ title: '作り物のローカルの課題' });
    const out = await assign(w.tpm, 'LOCAL-1', SE);
    expect(out).toContain('課題の記録: local');
    expect(requireRole(w.tpm, 'local-1')).toMatchObject({ key: 'local-1', issue: 'local-1' });
    expect(requireRole(w.tpm, 'local-1').issuePage).toMatch(/\/local-1\/issue-1\.html$/);
    expect(recordingTo(w.tpm, 'local-1')).toBe('local');
    // 名乗りの後（--wait 0 なら起こした後）に進行中にする
    expect(out.at(-1)).toBe('課題を進行中にした: local-1（未着手 → 進行中）');
    expect(w.localIssues.issues[0]).toMatchObject({ status: 'in_progress', updatedBy: 'tpm' });
    expect(w.calls.filter(c => c.cmd === 'acli' || c.cmd === 'gh')).toEqual([]);
  });

  test('--issue を付ければ、そちらを課題管理の課題にする（Key では埋めない）', async () => {
    const w = world({ tracker: 'jira' });
    w.localIssues.add({ title: '作り物のローカルの課題' });
    await assign(w.tpm, 'local-1', { ...SE, issue: 'EXAMPLE-1', noIssueCopy: '試験' });
    expect(requireRole(w.tpm, 'local-1').issue).toBe('EXAMPLE-1');
  });

  test('無いローカルの課題は、読めずにメンバーを起こさない（対を持つかが分からないため）', async () => {
    const w = world();
    await expect(assign(w.tpm, 'local-9', SE)).rejects.toThrow(/local-9 を local-issues から読めません（.*404.*対を持つかが分からないので、メンバーは起こしていません/);
    expect(readRole(w.tpm, 'local-9')).toBeUndefined();
  });
});

describe('roster close と part_of のローカルの課題（今動く t- の課題。t-ga44）', () => {
  /** t-x7k2 を振り、【done】の後に【dismiss】した所。 */
  async function dismissed(handover = false) {
    const w = world();
    await hello(w.tpm, TPM);
    await assign(w.tpm, 't-x7k2', SE);
    await finish(w, 't-x7k2', 'file:1');
    await dismiss(w.tpm, 't-x7k2', { handover });
    w.localIssues.add({ title: '作り物の分けた一部', status: 'in_progress', links: [{ target: 't-x7k2', kind: 'part_of' }] });
    w.localIssues.add({ title: '作り物の関わる課題', links: [{ target: 't-x7k2', kind: 'related' }] });
    w.localIssues.add({ title: '作り物の済んだ一部', status: 'done', links: [{ target: 't-x7k2', kind: 'part_of' }] });
    return w;
  }

  test('【dismiss】で終えた t- を閉じると、part_of で結んだ済んでいないローカルの課題だけを済みにする', async () => {
    const w = await dismissed();
    const out = await close(w.tpm, 't-x7k2');
    expect(out.at(-1)).toBe('ローカルの課題を済みにした: local-1（t-x7k2 の分けた一部）');
    expect(w.localIssues.issues.map(i => i.status)).toEqual(['done', 'todo', 'done']);
    expect(w.localIssues.sent.filter(s => s.op === 'UpdateIssue')).toEqual([{ op: 'UpdateIssue', input: { key: 'local-1', status: 'done', actor: 'tpm' } }]);
  });

  test('交代の【dismiss】では替えない。【dismiss】の前に閉じた時は替えずに 1 行で知らせる', async () => {
    const w = await dismissed(true);
    expect((await close(w.tpm, 't-x7k2')).some(l => l.includes('ローカルの課題'))).toBe(false);
    const before = world();
    await hello(before.tpm, TPM);
    await assign(before.tpm, 't-x7k2', SE);
    before.localIssues.add({ title: '作り物の分けた一部', links: [{ target: 't-x7k2', kind: 'part_of' }] });
    expect((await close(before.tpm, 't-x7k2')).at(-1)).toBe('ローカルの課題は済みにしていない: local-1（t-x7k2 の分けた一部。【dismiss】の前に閉じたので、済んだか分からない）。済んだなら roster task status <番号> done');
    expect(before.localIssues.issues[0]?.status).toBe('todo');
  });

  test('local-issues が応えなくても閉じ、打ち直しの手を 1 行出す', async () => {
    const w = await dismissed();
    w.localIssues.down = true;
    const out = await close(w.tpm, 't-x7k2');
    expect(out[0]).toMatch(/^閉じた: /);
    expect(out.at(-1)).toMatch(/^t-x7k2 に結んだローカルの課題を引けなかった（local-issues（.*）が応えません.*roster task list --linked-to t-x7k2/);
    expect(readRole(w.tpm, 't-x7k2')).toBeUndefined();
  });
});

describe('設定の出どころ（roster hello・roster assign）', () => {
  const config = (w: ReturnType<typeof world>): string[] => configLines(w.tpm);

  test('設定の file がどこにも無ければ、無いので既定と出す', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-bare-')));
    const ctx = createContext({ XDG_STATE_HOME: join(dir, 'state') }, dir);
    expect(configLines(ctx)).toEqual([`設定: ${dir}/.claude/roles/config.jsonc（無いので既定）`, '課題管理: none（既定）・連携: herdr（既定）', '文書の食い違い: 全て挙げるだけ（既定）']);
  });

  test('直下の folder の設定を合わせていなければ、設定の file と値。書いた値に「既定」は付けない', () => {
    const w = world({ tracker: 'jira' });
    expect(config(w)).toEqual([`設定: ${w.project}/.claude/roles/config.jsonc`, '課題管理: jira・連携: file', '文書の食い違い: 全て挙げるだけ（既定）']);
  });

  test('合わせていれば、設定ごとの中身と、Key の形ごとの記録の先を出す', () => {
    const w = world({}, {}, {
      skills: { tracker: 'jira', infra: { store: { guard: 'tpm', match: ['container stop store'] } } },
      web: { 'tracker': 'github', 'skill-sets': ['dependabot'], 'software-engineer': { effort: 'high' }, 'transport': 'herdr' },
      x: { 'on-doc-mismatch': 'fix' },
    });
    expect(config(w)).toEqual([
      '設定（この folder と直下の folder を合わせた物）:',
      '- この folder  道具の欄は無い',
      '- skills  課題管理: jira・infra: store（読まない。守りは組織の設定とこの folder の設定で決まる。差は roster infra diff）',
      '- web  課題管理: github・skill-sets: dependabot・メンバーの既定: software-engineer・連携: herdr（読まない。連携はこの folder の設定で決まる）',
      '- x  食い違い: 直す',
      '課題管理: Jira の Key（AI-12 の形）→ jira（skills）／gh- の Key → github（web）／local- の Key → local（local-issues。記録は書かない）／t- の Key → 記録しない',
      '連携: file',
      '文書の食い違い: 直す＝x（x の設定）。ほかの repo（この folder を含む）は挙げるだけ（既定）',
    ]);
  });

  test('宣言した設定が無い道具と、github の設定が 2 つ以上のときは、そう出す（止まらない）', () => {
    const lines = config(world({}, {}, { api: { tracker: 'github' }, web: { tracker: 'github' } }));
    expect(lines[4]).toBe('課題管理: Jira の Key（AI-12 の形）→ 宣言した設定が無い（記録しない）／gh- の Key → 決まらない（github の設定が 2 つ以上: api・web。この folder の設定の folders で 1 つに絞る。HUMAN に伝える）／local- の Key → local（local-issues。記録は書かない）／t- の Key → 記録しない');
  });

  test('roster assign は、メンバーを起こした folder と課題の記録の先を出す', async () => {
    const w = world({}, {}, { skills: { tracker: 'jira' } });
    w.answers.set('acli jira workitem view AI-20 --fields status --json', { status: 0, stdout: JSON.stringify({ fields: { status: { name: 'To Do', statusCategory: { key: 'new' } } } }), stderr: '' });
    expect(await assign(w.tpm, 'AI-20', { ...SE, issue: 'AI-20', noIssueCopy: '試験' })).toEqual([
      '起こした: SWE AI-20: 計画と実装（file:1・Opus 5.5 · medium）',
      `folder: ${w.project}`,
      '課題の記録: jira（skills の設定）',
      '名乗り（roster hello）は待っていない',
      '課題を進行中にした: AI-20（To Do → 進行中）',
    ]);
    // project の folder 自身の設定なら、道具の名だけ
    const own = world({ tracker: 'jira' });
    expect((await assign(own.tpm, 'AI-20', { ...SE, issue: 'AI-20', noIssueCopy: '試験', cwd: join(own.project, 'sub') }))[1]).toBe(`folder: ${join(own.project, 'sub')}`);
    expect(recordingTo(own.tpm, 'AI-20')).toBe('jira');
  });
});

describe('hello', () => {
  test('状態を出し、名簿に宛先と時刻を書き、受け持ちを返す', async () => {
    const w = world();
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await assign(w.tpm, 't-x7k2', { ...SE, model: 'claude-fable-5-2' });
    expect(await hello(w.role('t-x7k2', 'file:1'))).toEqual([
      ...missingCastlistWarning(w.tpm),
      '役割: Software Engineer',
      '課題の Key: t-x7k2',
      `依頼書: ${BRIEF}`,
      '課題管理の課題: 無し（記録しない）',
      '文書の食い違い: 全て挙げるだけ（既定）',
      'TPM メンバーの宛先: file:tpm',
      '自分の宛先: file:1',
    ]);
    expect(requireRole(w.tpm, 't-x7k2').helloAt).toBe('2026-11-20T12:00:00.000Z');
    expect(w.wire.status('file:1')).toEqual({ model: 'Fable 5.2 · medium', wait: '作業中: 依頼書を読む' });
  });

  test('名乗り直すと、名簿の宛先を今の居場所に直す（道具を起こし直して居場所を復元すると、宛先が替わる）。道具が答えなければ名簿の宛先のまま進む', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    await hello(w.role('t-x7k2', 'file:1'));
    expect(await hello(w.role('t-x7k2', 'file:7'))).toContain('自分の宛先: file:7');
    expect(requireRole(w.tpm, 't-x7k2').address).toBe('file:7');
    expect(w.wire.status('file:7')?.wait).toBe('作業中: 依頼書を読む');
    const down = withPort(w.role('t-x7k2', 'file:9'), {
      self: () => {
        throw new TpmError('道具が答えない');
      },
    });
    expect(await hello(down)).toContain('自分の宛先: file:7');
    expect(requireRole(w.tpm, 't-x7k2').address).toBe('file:7');
  });

  test('課題の Key が Jira の形なら、課題管理が none でも中身の読み方を返す', async () => {
    const w = world();
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await assign(w.tpm, 'AI-14', SE);
    expect(await hello(w.role('AI-14', 'file:1'))).toContain('課題の中身: roster issue view AI-14');
  });

  test('名簿にいない Key なら止まる', async () => {
    await expect(hello(world().role('t-nope', 'file:9'))).rejects.toThrow(/名簿にメンバーがいません: t-nope/);
  });

  test('メンバーが --model・--effort を付けたら止まり、名簿も状態も書かない', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    const se = w.role('t-x7k2', 'file:1');
    await expect(hello(se, { model: 'claude-fable-5-2' })).rejects.toThrow(/--model・--effort は TPM メンバーが名乗るときだけ使う/);
    await expect(hello(se, { effort: 'high' })).rejects.toThrow(TpmError);
    expect(requireRole(w.tpm, 't-x7k2').helloAt).toBeUndefined();
    expect(w.wire.status('file:1')).toBeUndefined();
  });
});

describe('inbox', () => {
  test('まだ届いていないメッセージを、差出人と id を添えて出す', async () => {
    const w = world();
    expect(await inboxNow(w.tpm)).toEqual(['まだ届いていないメッセージは無い']);
    w.hold('tpm');
    await w.send('tpm', 'Technical Program Manager', '【brief】u');
    // roster が起こしていない Claude Code の session（Key が無い。受け手は TPM の名）は、出すだけ（見せたとは覚えない）。
    const outsider = { ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: '', ROSTER_ROLE: '' } };
    const peeked = ['--- Technical Program Manager（id m1）', '【brief】u', '--- ここまで（出しただけ。届いたとは記録していない。hook が、この後で渡す）'];
    expect(await inboxNow(outsider)).toEqual(peeked);
    expect(await inboxNow(outsider)).toEqual(peeked);
    // 名乗った TPM メンバーの居場所（渡す hook は持たない）では、出して、見せたと覚える。
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    expect(await inboxNow(w.tpm)).toEqual(['--- Technical Program Manager（id m1）', '【brief】u', '--- ここまで']);
    expect(await inboxNow(w.tpm)).toEqual(['まだ届いていないメッセージは無い']);
  });

  test('roster が起こしていない Claude Code の session（Key が無い）では、送る前の検査をしない（TPM メンバー宛ての物に、見せたの印を付けない）', async () => {
    const w = world();
    w.hold('tpm');
    await w.send('tpm', 'SWE t-a3b4: x', '【ask-tpm】読んでほしい事');
    await assertRead({ ...w.tpm, env: { ...w.tpm.env, ROSTER_KEY: '', ROSTER_ROLE: '' } }, '相手');
    expect(w.tpm.state.lines('delivered.jsonl')).toEqual([]);
    // 名乗った TPM メンバーの居場所では、本文を出して 1 度止まる。
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await expect(assertRead(w.tpm, '相手')).rejects.toThrow(/まだ読んでいないメッセージが 1 件あります/);
  });

  test('配りの口が応えない時は、決まりの字で止まり、メンバーの状態に出す', async () => {
    const w = world();
    const down = { ...w.tpm, mailroom: () => Promise.reject(new Error('timeout')) };
    await expect(inboxNow(down)).rejects.toThrow(/^メッセージキューが応えません。見ていません（timeout）/);
    expect(w.wire.status('file:tpm')?.wait).toBe('メッセージキューが応えません');
  });
});

describe('roles と close', () => {
  test('口の表に無い頭の宛先（外した道具で起こした古い行）は、消えたと出し、閉じて名簿から消せる', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-x7k2', SE);
    writeRole(w.tpm, { ...requireRole(w.tpm, 't-x7k2'), address: 'pane:3' });
    expect((await roles(w.tpm)).find(l => l.startsWith('- t-x7k2 '))).toContain('消えた');
    await close(w.tpm, 't-x7k2');
    expect(readRole(w.tpm, 't-x7k2')).toBeUndefined();
  });

  test('動いているメンバーは状態を、消えたメンバーは消えたと出す', async () => {
    const w = world();
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await assign(w.tpm, 't-a3b4', SE);
    await assign(w.tpm, 'app#12', { role: 'sustaining-engineer', wait: 0 });
    await hello(w.role('t-a3b4', 'file:1'));
    w.wire.stop('file:2');
    expect(await roles(w.tpm)).toEqual([
      '名簿:',
      '- app#12  Sustaining app#12  消えた（居場所が無い。roster assign で起こし直すか、roster close で名簿から消す）',
      `- t-a3b4  SWE t-a3b4: 計画と実装  file:1（作業中: 依頼書を読む）  依頼書: ${BRIEF}`,
    ]);
  });

  test('道具が答えなくても名簿は出す: 一覧が落ちれば名指して聞き、それも落ちた道具の行は「居るか分からない」と出して、聞き直さない', async () => {
    const w = world();
    await hello(w.tpm, { model: 'claude-opus-5-5', effort: 'medium' });
    await assign(w.tpm, 't-a3b4', SE);
    await assign(w.tpm, 't-b5c6', SE);
    await hello(w.role('t-a3b4', 'file:1'));
    // 一覧だけが落ちる: 行ごとに名指して聞く。
    const noCore = (): never => {
      throw new TpmError('hc ls --json が失敗しました: no core');
    };
    const noList = withPort(w.tpm, { list: noCore });
    expect((await roles(noList)).slice(0, 3)).toEqual([
      '名簿:',
      `- t-a3b4  SWE t-a3b4: 計画と実装  file:1（作業中: 依頼書を読む）  依頼書: ${BRIEF}`,
      expect.stringMatching(/^- t-b5c6 {2}SWE t-b5c6: 計画と実装 {2}file:2（/),
    ]);
    // 名指しても落ちる: その道具の行は分からないと出し、2 行目では聞かない。
    let asked = 0;
    const dead = withPort(w.tpm, {
      list: noCore,
      alive: () => {
        asked++;
        throw new TpmError('hc get が失敗しました: no core\n2 行目');
      },
    });
    expect((await roles(dead)).slice(0, 3)).toEqual([
      '名簿:',
      `- t-a3b4  SWE t-a3b4: 計画と実装  file:1（居るか分からない。道具が答えない: hc get が失敗しました: no core）  依頼書: ${BRIEF}`,
      `- t-b5c6  SWE t-b5c6: 計画と実装  file:2（居るか分からない。道具が答えない: hc get が失敗しました: no core）  依頼書: ${BRIEF}`,
    ]);
    expect(asked).toBe(1);
    // TpmError でない誤り（code の誤り）は、隠さない。
    const bug = (): never => {
      throw new TypeError('x');
    };
    await expect(roles(withPort(w.tpm, { list: bug }))).rejects.toThrow(TypeError);
  });

  test('close は居場所を閉じて名簿から消す。居場所が無くても名簿からは消す', async () => {
    const w = world();
    await assign(w.tpm, 't-a3b4', SE);
    await assign(w.tpm, 't-b5c6', SE);
    w.wire.stop('file:2');
    expect(await close(w.tpm, 't-a3b4')).toEqual(['閉じた: SWE t-a3b4: 計画と実装（file:1）']);
    expect(await close(w.tpm, 't-b5c6')).toEqual(['閉じた: SWE t-b5c6: 計画と実装（居場所はもう無かった）']);
    expect(w.wire.list()).toEqual([]);
    expect(await roles(w.tpm)).toEqual(['名簿: メンバーはいない']);
    await expect(close(w.tpm, 't-a3b4')).rejects.toThrow(/名簿にメンバーがいません/);
  });

  test('close は、居場所がもう無い時、終わった居場所の残りを片付ける口（herdr）なら片付けて、状態の字も消す', async () => {
    const w = world();
    await hello(w.tpm);
    await assign(w.tpm, 't-a3b4', SE);
    await assign(w.tpm, 't-b5c6', SE);
    await hello(w.role('t-a3b4', 'file:1'));
    await hello(w.role('t-b5c6', 'file:2'));
    w.wire.stop('file:1');
    w.wire.stop('file:2');
    // 片付けを持たない口: 宛先は別の者が使っていることがあるので、状態の字に触れない。
    expect(await close(w.tpm, 't-a3b4')).toEqual(['閉じた: SWE t-a3b4: 計画と実装（居場所はもう無かった）']);
    expect(shownWait(w.tpm, 'file:1')).toBe('作業中: 依頼書を読む');
    const cleared: string[] = [];
    Object.assign(w.tpm.ports.of('file:2').runtime, { clear: (address: string) => (cleared.push(address), true) });
    expect(await close(w.tpm, 't-b5c6')).toEqual(['閉じた: SWE t-b5c6: 計画と実装（居場所はもう無かった）']);
    expect(cleared).toEqual(['file:2']);
    expect(shownWait(w.tpm, 'file:2')).toBeUndefined();
  });
});

describe('自動の圧縮の窓 compactWindow（t-ytmq）', () => {
  test('何も書かなければ、名簿の行は欄を持たず（前のバージョンの行と同じ形）、メンバーに窓を渡さない', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const record = requireRole(w.tpm, 't-x7k2');
    expect(record).not.toHaveProperty('compactWindow');
    expect(roleEnv(record, '/p', '/s', '/r', { PATH: '/usr/bin', CLAUDE_CODE_AUTO_COMPACT_WINDOW: '400000' }).CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBeUndefined();
    expect(claudeArgs(record, '/r')).not.toContain('200000');
  });

  test('前のバージョンで書いた行（欄の無い行）も読め、起こし直せる', async () => {
    const w = world();
    // 前のバージョンの roster assign が書いた形（compactWindow の欄が無い）。居場所はもう無い。
    writeRole(w.tpm, { key: 't-x7k2', role: 'software-engineer', title: 'SWE t-x7k2: 計画と実装', cwd: w.project, addDirs: [], model: 'claude-opus-5-5', effort: 'medium', permissionMode: 'bypassPermissions', address: 'file:9' });
    const old = requireRole(w.tpm, 't-x7k2');
    expect(old).not.toHaveProperty('compactWindow');
    expect(roleEnv(old, '/p', '/s', '/r', { PATH: '/usr/bin' }).CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBeUndefined();
    expect((await assign(w.tpm, 't-x7k2', { ...SE, compactWindow: '200000' }))[0]).toMatch(/^起こし直した: /);
    expect(requireRole(w.tpm, 't-x7k2').compactWindow).toBe('200000');
  });

  test('旗 > config.jsonc のメンバーの欄（数でも書ける） > $ROSTER_COMPACT_WINDOW。名簿の値をメンバーに渡す', async () => {
    const w = world({ 'software-engineer': { compactWindow: 300000 } }, { ROSTER_COMPACT_WINDOW: '250000' });
    await assign(w.tpm, 't-a3b4', SE);
    await assign(w.tpm, 't-b5c6', { ...SE, compactWindow: '500000' });
    await assign(w.tpm, 't-c7d8', { role: 'devops-engineer', wait: 0 });
    expect(requireRole(w.tpm, 't-a3b4').compactWindow).toBe('300000');
    expect(requireRole(w.tpm, 't-b5c6').compactWindow).toBe('500000');
    expect(requireRole(w.tpm, 't-c7d8').compactWindow).toBe('250000');
    expect(roleEnv(requireRole(w.tpm, 't-a3b4'), '/p', '/s', '/r', { PATH: '/usr/bin' }).CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('300000');
  });

  test('200000 より小さい数・字は、どこから来た値かを添えて断り、メンバーを起こさない', async () => {
    const w = world({ 'software-engineer': { compactWindow: 100000 } });
    await expect(assign(w.tpm, 't-x7k2', SE)).rejects.toThrow('config.jsonc の software-engineer.compactWindow の compactWindow「100000」は、200000 以上の整数');
    await expect(assign(w.tpm, 't-x7k2', { ...SE, compactWindow: '200k' })).rejects.toThrow('--compact-window の compactWindow「200k」は');
    expect(w.wire.list()).toEqual([]);
    expect(readRole(w.tpm, 't-x7k2')).toBeUndefined();
  });
});

describe('計測の環境変数と Code Mode（AI-60）', () => {
  const CASTLIST = 'http://127.0.0.1:8802';
  /** castlist を設定した時に、メンバーに付ける値（出来事だけを、castlist の /v1/logs へ http/json で送る）。 */
  const TELEMETRY = {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_METRICS_EXPORTER: 'none',
    OTEL_TRACES_EXPORTER: 'none',
    OTEL_EXPORTER_OTLP_LOGS_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'http://127.0.0.1:8802/v1/logs',
  };
  /** 親の環境にあれば、メンバーへ受け継がせない物（中身を送る旗・ほかの送り先や属性・頭が OTEL_ でない計測の変数）。 */
  const INHERITED = {
    OTEL_LOG_USER_PROMPTS: '1',
    OTEL_LOG_ASSISTANT_RESPONSES: '1',
    OTEL_LOG_TOOL_DETAILS: '1',
    OTEL_LOG_TOOL_CONTENT: '1',
    OTEL_LOG_RAW_API_BODIES: '1',
    OTEL_LOG_MANAGED_SETTINGS: '1',
    OTEL_EXPORTER_OTLP_ENDPOINT: 'http://elsewhere:4318',
    OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Bearer x',
    OTEL_EXPORTER_OTLP_LOGS_HEADERS: 'Authorization=Bearer y',
    OTEL_RESOURCE_ATTRIBUTES: 'host.name=h',
    OTEL_LOGS_EXPORT_INTERVAL: '1000',
    ENABLE_BETA_TRACING_DETAILED: '1',
    BETA_TRACING_ENDPOINT: 'http://elsewhere:4318',
    CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: '1',
    ENABLE_ENHANCED_TELEMETRY_BETA: '1',
  };

  test('castlist を設定していなければ、計測の値を足さず、--settings に env を書かない（受け継いだ物も今までどおり）', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const record = requireRole(w.tpm, 't-x7k2');
    const env = roleEnv(record, '/p', '/s', '/r', { PATH: '/usr/bin', OTEL_LOG_USER_PROMPTS: '1' });
    expect(env).not.toHaveProperty('CLAUDE_CODE_ENABLE_TELEMETRY');
    expect(env.OTEL_LOG_USER_PROMPTS).toBe('1');
    expect(JSON.parse(claudeArgs(record, '/r')[1] ?? '')).not.toHaveProperty('env');
  });

  test('castlist を設定していれば、出来事を castlist の /v1/logs へ送る値を付け、親の環境の中身の旗・ほかの送り先・BETA の変数を消す', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const env = roleEnv(requireRole(w.tpm, 't-x7k2'), '/p', '/s', '/r', { PATH: '/usr/bin', HOME: '/h', ...INHERITED }, CASTLIST);
    expect(env).toMatchObject({ ...TELEMETRY, HOME: '/h' });
    for (const name of Object.keys(INHERITED)) expect(env[name], name).toBeUndefined();
  });

  test('castlist を設定していれば、--settings の env に同じ値と、中身の旗を 0・ほかの送り先と header と属性・BETA の変数を空にした値を書く', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const settings = JSON.parse(claudeArgs(requireRole(w.tpm, 't-x7k2'), '/r', { deny: [] }, CASTLIST)[1] ?? '') as { env: unknown, hooks: { PreToolUse?: unknown } };
    expect(settings.env).toEqual({
      ...TELEMETRY,
      OTEL_LOG_USER_PROMPTS: '0',
      OTEL_LOG_ASSISTANT_RESPONSES: '0',
      OTEL_LOG_TOOL_DETAILS: '0',
      OTEL_LOG_TOOL_CONTENT: '0',
      OTEL_LOG_RAW_API_BODIES: '0',
      OTEL_LOG_MANAGED_SETTINGS: '0',
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
      OTEL_EXPORTER_OTLP_HEADERS: '',
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: '',
      OTEL_RESOURCE_ATTRIBUTES: '',
      ENABLE_BETA_TRACING_DETAILED: '',
      BETA_TRACING_ENDPOINT: '',
      CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: '',
      ENABLE_ENHANCED_TELEMETRY_BETA: '',
    });
    expect(settings.hooks.PreToolUse).toBeDefined();
  });

  test('--code-mode のメンバーだけが名簿に codeMode を持ち、CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1 を受ける。ほかのメンバーは受け継いだ値も受けない', async () => {
    const w = world();
    await assign(w.tpm, 't-a3b4', { ...SE, codeMode: true });
    await assign(w.tpm, 't-b5c6', SE);
    const on = requireRole(w.tpm, 't-a3b4');
    const off = requireRole(w.tpm, 't-b5c6');
    expect(on.codeMode).toBe(true);
    expect(off).not.toHaveProperty('codeMode');
    const inherited = { PATH: '/usr/bin', CLAUDE_CODE_EXPERIMENTAL_CODE_MODE: '1' };
    expect(roleEnv(on, '/p', '/s', '/r', { PATH: '/usr/bin' }).CLAUDE_CODE_EXPERIMENTAL_CODE_MODE).toBe('1');
    expect(roleEnv(off, '/p', '/s', '/r', inherited)).toHaveProperty('CLAUDE_CODE_EXPERIMENTAL_CODE_MODE', undefined);
  });

  test('動いているメンバーに --code-mode で振っても、名簿も環境も替えず、効かないことを出す', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const lines = await assign(w.tpm, 't-x7k2', { ...SE, codeMode: true, supersede: true });
    expect(lines).toContain('Code Mode: 動いているメンバーには効かない（名簿も替えていない）。Code Mode にするなら、閉じてから --code-mode で起こし直す');
    expect(requireRole(w.tpm, 't-x7k2')).not.toHaveProperty('codeMode');
  });

  test('起こし直しで --code-mode を付けなければ、codeMode は外れる（圧縮の窓と同じく、起こすたびに決める）', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', { ...SE, codeMode: true });
    w.wire.stop('file:1');
    const lines = await assign(w.tpm, 't-x7k2', SE);
    expect(requireRole(w.tpm, 't-x7k2')).not.toHaveProperty('codeMode');
    // 外れたことを、打った TPM メンバーに出す（review-6）
    expect(lines).toContain('Code Mode: 外して起こした（前のメンバーは Code Mode だった。続けるなら、閉じてから --code-mode で振り直す）');
  });

  test('前のメンバーが Code Mode でなければ、外した行は出さない', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    w.wire.stop('file:1');
    const lines = await assign(w.tpm, 't-x7k2', SE);
    expect(lines.filter(l => l.startsWith('Code Mode:'))).toEqual([]);
  });
});

describe('道具の名を替えた後（t-6ydg）', () => {
  test('起こす命令の --state は symlink を解いた path（古い在り処を通って起きたメンバーが起こすメンバーも、新しい path を持つ）', async () => {
    const real = realpathSync(mkdtempSync(join(tmpdir(), 'roster-real-state-')));
    const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-link-'))), 'old-state');
    symlinkSync(real, link);
    const w = world({}, { ROSTER_STATE: link });
    await assign(w.tpm, 't-x7k2', SE);
    expect(w.wire.command('file:1')).toBe(`${w.tpm.root}/cli/bin/roster run-role t-x7k2 --project ${w.project} --state ${real}`);
  });

  test('メンバーに渡す project・状態の folder・Key・役割は、受け継いだ物を書き替える', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    const env = roleEnv(requireRole(w.tpm, 't-x7k2'), '/p', '/s', '/r', { PATH: '/usr/bin', ROSTER_PROJECT: '/old', ROSTER_STATE: '/old-state', ROSTER_KEY: 't-old', ROSTER_ROLE: 'devops-engineer', ROSTER_MODEL: 'claude-x' });
    expect(env).toMatchObject({ ROSTER_PROJECT: '/p', ROSTER_STATE: '/s', ROSTER_KEY: 't-x7k2', ROSTER_ROLE: 'software-engineer', ROSTER_MODEL: 'claude-x' });
  });
});

describe('run-role', () => {
  test('claude の引数は、guard の hook を付け、最初の入力の前に -- を置く', async () => {
    const w = world({ 'skill-sets': ['dependabot'] });
    await assign(w.tpm, 'app#12', { role: 'sustaining-engineer', wait: 0 });
    expect(claudeArgs(requireRole(w.tpm, 'app#12'), '/r')).toEqual([
      '--settings',
      JSON.stringify({
        hooks: {
          PreToolUse: [{ matcher: 'Bash|Monitor|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext', hooks: [{ type: 'command', command: '/r/cli/bin/roster guard' }] }],
          SessionStart: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-start' }, { type: 'command', command: '/r/cli/bin/roster mail claim' }, WAITING] }, AFTER_COMPACT],
          SessionEnd: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-end' }, { type: 'command', command: '/r/cli/bin/roster mail release' }] }],
          ...MAIL_HOOKS,
        },
        permissions: { deny: ['mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] },
      }),
      '--model',
      'claude-opus-5-5',
      '--effort',
      'medium',
      '--permission-mode',
      'bypassPermissions',
      '--add-dir',
      `${w.tpm.root}/skill-sets/core`,
      `${w.tpm.root}/skill-sets/dependabot`,
      '--',
      '/sustaining-engineer',
    ]);
  });

  test('MCP の宣言から組んだ物があれば、--mcp-config を --add-dir の前に付け、deny を settings に足す', () => {
    const record = { key: 't-x.swe', role: 'software-engineer' as const, title: 'SWE', cwd: '/p', addDirs: ['/r/skill-sets/core'], ...ROLES['software-engineer'].defaults };
    const args = claudeArgs(record, '/r', { file: '/s/mcp/t-x.swe.jsonc', deny: ['mcp__om__patch_entity'] });
    expect(JSON.parse(args[1] ?? '')).toMatchObject({ permissions: { deny: ['mcp__om__patch_entity', 'mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] } });
    expect(args.slice(args.indexOf('--mcp-config'), args.indexOf('--add-dir'))).toEqual(['--mcp-config', '/s/mcp/t-x.swe.jsonc']);
    expect(claudeArgs(record, '/r')).not.toContain('--mcp-config');
    // MCP の宣言が無くても、Chrome を操る道具と cloud へ送る道具は、いつも渡さない（t-24xf）。
    expect(JSON.parse(claudeArgs(record, '/r')[1] ?? '')).toMatchObject({ permissions: { deny: ['mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] } });
  });

  test('Auditor の hook は、file を書き替える道具も見て、session の始まりに印を書く。最初の入力は名乗るだけ', () => {
    const args = claudeArgs({ key: 'audit', role: 'auditor', title: 'Audit', cwd: '/p', addDirs: ['/r/skill-sets/core'], ...ROLES.auditor.defaults }, '/r');
    expect(JSON.parse(args[1] ?? '')).toEqual({
      hooks: {
        PreToolUse: [{ matcher: 'Bash|Monitor|Edit|Write|NotebookEdit|mcp__.*|SendMessage|Agent|Workflow|RemoteTrigger|SendToProject|SendToProjectContext', hooks: [{ type: 'command', command: '/r/cli/bin/roster guard' }] }],
        SessionStart: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster audit fresh' }, { type: 'command', command: '/r/cli/bin/roster castlist session-start' }, { type: 'command', command: '/r/cli/bin/roster mail claim' }, WAITING] }, AFTER_COMPACT],
        SessionEnd: [{ hooks: [{ type: 'command', command: '/r/cli/bin/roster castlist session-end' }, { type: 'command', command: '/r/cli/bin/roster mail release' }] }],
        ...MAIL_HOOKS,
      },
      permissions: { deny: ['mcp__claude-in-chrome', 'RemoteTrigger', 'SendToProject', 'SendToProjectContext'] },
    });
    expect(args.slice(2, 8)).toEqual(['--model', 'claude-fable-5-2', '--effort', 'high', '--permission-mode', 'bypassPermissions']);
    expect(args.slice(-2)).toEqual(['--', '/audit hello']);
  });

  test('メンバーに project・状態の folder・Key・役割と、roster の在り処を渡し、置き場の CLI に消させない', async () => {
    const w = world();
    await assign(w.tpm, 't-x7k2', SE);
    expect(roleEnv(requireRole(w.tpm, 't-x7k2'), '/p', '/s', '/r', { PATH: '/usr/bin', HOME: '/h' })).toEqual({
      HOME: '/h',
      ROSTER_PROJECT: '/p',
      ROSTER_STATE: '/s',
      ROSTER_KEY: 't-x7k2',
      ROSTER_ROLE: 'software-engineer',
      ARTIFACT_SHELF_NO_DELETE: '1',
      ARTIFACT_SHELF_LANG: 'ja',
      MESSAGE_RECORDS_LANG: 'ja',
      PATH: '/r/cli/bin:/usr/bin',
    });
  });

  test('部下の TPM メンバー（役 tpm）には、置き場の CLI の消しの止めを渡さない（TPM 側はページを消せる。review-7 の指摘 2）', () => {
    const w = world();
    writeTpmRow(w.tpm, 'file:9', { key: 'tpm/ai', boss: 'director' });
    const env = roleEnv(requireRole(w.tpm, 'tpm/ai'), '/p', '/s', '/r', { PATH: '/usr/bin', ARTIFACT_SHELF_NO_DELETE: '1' });
    expect(env.ARTIFACT_SHELF_NO_DELETE).toBeUndefined();
    expect(env).toMatchObject({ ROSTER_KEY: 'tpm/ai', ROSTER_ROLE: 'tpm' });
  });
});

describe('modelLabel', () => {
  test.each([['claude-opus-5-5', 'Opus 5.5'], ['claude-fable-5-2', 'Fable 5.2'], ['claude-haiku-5-5-20261001', 'Haiku 5.5'], ['my-model', 'my-model']])('%s → %s', (model, label) => {
    expect(modelLabel(model)).toBe(label);
  });
});

describe('memberModelStatus', () => {
  const settings = { model: 'claude-opus-5-5', effort: 'high', permissionMode: 'default' } as const;
  test('Claude Code の行は、名簿の model と effort', () => {
    expect(memberModelStatus(settings)).toBe('Opus 5.5 · high');
    expect(memberModelStatus({ ...settings, cli: 'claude' })).toBe('Opus 5.5 · high');
  });
  test('Codex CLI の行は、名簿の model を出さず、渡す model・effort か「置き場の既定の model」を出す（AI-82）', () => {
    expect(memberModelStatus({ ...settings, cli: 'codex' })).toBe('Codex CLI · 置き場の既定の model');
    expect(memberModelStatus({ ...settings, cli: 'codex', codexModel: 'gpt-x', codexEffort: 'low' })).toBe('Codex CLI · gpt-x · low');
  });
});

describe('TPM 側の行の扱い（t-wr54 の review-5）', () => {
  test('TPM 側の行はメンバーの命令を打てない（自分の箱へ送らない）', async () => {
    const w = world();
    await hello(w.tpm);
    await expect(askTpm(w.tpm, { text: '問い', waitingFor: '答え' })).rejects.toThrow('この命令はメンバーが打ちます');
    expect(w.posted('file:tpm')).toEqual([]);
  });

  test('roster assign は、TPM 側の行の Key（tpm・director と、行が TPM 側の役の Key）を断る', async () => {
    const w = world();
    await hello(w.tpm);
    await expect(assign(w.tpm, 'tpm', { role: 'software-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow('TPM 側の行（TPM メンバー・Director）の Key');
    await expect(assign(w.tpm, 'director', { role: 'software-engineer', brief: BRIEF, wait: 0 })).rejects.toThrow('TPM 側の行（TPM メンバー・Director）の Key');
    expect(readRole(w.tpm, 'tpm')?.role).toBe('tpm');
  });

  test('roster close は、居場所の在る TPM 側の行を断り、居場所の無い TPM 側の行は名簿から消す', async () => {
    const w = world();
    await hello(w.tpm);
    await expect(close(w.tpm, 'tpm')).rejects.toThrow('居場所が在ります');
    writeTpmRow(w.tpm, 'file:gone', { key: 'director', role: 'director', title: '前の Director' });
    expect(await close(w.tpm, 'director')).toEqual(['名簿から消した: 前の Director（TPM 側の行。居場所はもう無かった）']);
    expect(readRole(w.tpm, 'director')).toBeUndefined();
  });

  test('組織の上の TPM 側の行は、名乗りの新しい行を選ぶ（並びで選ばない）', () => {
    const w = world();
    writeTpmRow(w.tpm, 'file:old', { key: 'director', role: 'director', helloAt: '2026-11-01T00:00:00.000Z' });
    writeTpmRow(w.tpm, 'file:new', { helloAt: '2026-11-20T00:00:00.000Z' });
    expect(topTpm(w.tpm)?.address).toBe('file:new');
  });
});

describe('自分の宛先（ownAddress。TPM 側の行の居場所の印の照らし）', () => {
  test('名乗った居場所の印と違う session は、名簿の宛先を自分と読まず、居る道具に聞く', async () => {
    const w = world();
    await hello(w.tpm);
    expect(ownAddress(w.tpm)).toBe('file:tpm');
    // 起こし直した TPM が名乗る前（別の居場所の印）: 前の居場所の宛先を自分と読まない。
    const other = { ...w.tpm, env: { ...w.tpm.env, ROSTER_ADDRESS: 'file:other' } };
    expect(ownAddress(withPort(other, { seat: () => 'file:other', self: () => 'file:other' }))).toBe('file:other');
    // この session の環境に印が無い時は、道具に聞いた宛先で照らす（前の tpmSeat と同じ）。
    expect(ownAddress(withPort(w.tpm, { seat: () => undefined, self: () => 'file:tpm' }))).toBe('file:tpm');
    expect(ownAddress(withPort(w.tpm, { seat: () => undefined, self: () => 'file:elsewhere' }))).toBe('file:elsewhere');
  });
});
