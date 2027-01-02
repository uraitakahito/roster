// 組織の通しの流れ（t-wr54 の PR 3）: 上の folder に engineering（org）・ai・web-capture（director: engineering）を置き、
// ai で打った roster start が組織で Director を起こす形 → Director が部下の TPM メンバーを起こす → 部下がメンバーを振る →
// メンバーの報告は部下へ・【ask-human】は Director へ・部下の ask director は Director へ → Auditor の決定の宛先は Director →
// ほかの班の TPM メンバーは、ai の行を閉じられない。roster の process は起こさない（試験の口で流す）。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { buildCommand, startRole } from '../src/command.ts';
import { claudeArgs } from '../src/run-role.ts';
import { askDirector } from '../src/commands/director-route.ts';
import { answer, askHuman, reportDone, type Sent } from '../src/commands/messages.ts';
import { pagePut } from '../src/commands/page.ts';
import { hello } from '../src/commands/role-side.ts';
import { assign, close, roles } from '../src/commands/tpm-side.ts';
import { composeRolesConfig } from '../src/config.ts';
import { findOrg } from '../src/org.ts';
import { readRole, relaunchHint, teamTpmOf, writeRole } from '../src/roster.ts';
import { BRIEF, world, type World } from './helpers.ts';

const TPM = { model: 'claude-opus-5-5', effort: 'medium' };

/** 組織の folder と、その隣の班の folder（設定の欄 director が engineering）を作る。 */
function org(): { w: World, ai: string, web: string } {
  const w = world({ org: true }, {}, {}, { name: 'engineering' });
  const team = (name: string): string => {
    const dir = join(dirname(w.project), name);
    mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ director: 'engineering', transport: 'file' }));
    return dir;
  };
  return { w, ai: team('ai'), web: team('web-capture') };
}

const sent = (w: World): Sent[] => w.tpm.state.lines<Sent>('log.jsonl');
/** 受け手（名簿の Key）に置かれた物の見出し。 */
const headingsTo = (w: World, key: string): string[] => sent(w).filter(l => l.recipient?.key === key).map(l => l.heading);

describe('組織の通しの流れ', () => {
  test('ai で打った roster start は、組織 engineering で Director を起こす 1 行になる', () => {
    const { w, ai } = org();
    const dir = findOrg(ai);
    expect(dir).toBe(w.project);
    const role = startRole(composeRolesConfig(dir));
    expect(role).toBe('director');
    const line = buildCommand(dir, w.tpm.root, [], {}, [], { deny: [] }, role);
    expect(line).toContain('ROSTER_KEY=director');
    expect(line).toContain('ROSTER_ROLE=director');
    expect(line.endsWith(' -- /director')).toBe(true);
  });

  test('Director → 部下の TPM メンバー → メンバー。送りは班の TPM へ、【ask-human】と ask director は Director へ', async () => {
    const { w, ai, web } = org();
    await hello(w.tpm, TPM);
    // 部下の TPM メンバーは Director だけが、tpm/<班> の Key と --cwd の班で起こす。
    await expect(assign(w.tpm, 'tpm/x', { role: 'tpm', cwd: ai, wait: 0 })).rejects.toThrow(/Key は tpm\/ai/);
    await assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 });
    expect(readRole(w.tpm, 'tpm/ai')).toMatchObject({ role: 'tpm', team: ai, boss: 'director', cwd: ai });
    expect(w.wire.command('file:1')).toContain(`run-role tpm/ai --project ${ai}`);
    const sub = w.role('tpm/ai', 'file:1', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: ai });
    await hello(sub, TPM);
    expect(sub.project).toBe(ai);
    expect(sub.config.director).toBe('engineering');
    expect(readRole(w.tpm, 'tpm/ai')).toMatchObject({ address: 'file:1', team: ai, boss: 'director' });
    // 部下の TPM メンバーは、部下の TPM メンバーを起こせない。
    await expect(assign(sub, 'tpm/web-capture', { role: 'tpm', cwd: web, wait: 0 })).rejects.toThrow(/Director だけ/);
    // 部下の TPM メンバーがメンバーを振る: メンバーの班は ai、上は tpm/ai。
    await assign(sub, 't-ab12', { role: 'software-engineer', brief: BRIEF, wait: 0 });
    expect(readRole(w.tpm, 't-ab12')).toMatchObject({ team: ai, boss: 'tpm/ai' });
    const se = w.role('t-ab12', 'file:2', { ROSTER_ROLE: 'software-engineer' });
    await hello(se);
    expect(se.project).toBe(ai);
    await reportDone(se, { kind: 'result', summary: '済んだ', remaining: 'なし', decisions: 'なし', points: [] });
    expect(headingsTo(w, 'tpm/ai')).toContain('done');
    // 【ask-human】は、HUMAN と話す組織の上の TPM 側の行（Director）へ。
    const html = join(w.project, 'c.html');
    writeFileSync(html, '<title>確認</title>');
    const url = (await pagePut(se, html, { kind: 'confirm' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    w.pass(31_000);
    await askHuman(se, { url, items: ['案'], waitingFor: '案' });
    expect(sent(w).filter(l => l.heading === 'ask-human').at(-1)).toMatchObject({ recipient: { key: 'director' } });
    // 部下の ask director は Director へ。
    w.pass(31_000);
    await askDirector(sub, { text: '共有の環境の順を', waitingFor: '順' }).catch(async () => askDirector(sub, { text: '共有の環境の順を', waitingFor: '順' }));
    expect(sent(w).at(-1)).toMatchObject({ heading: 'ask-director', recipient: { key: 'director' } });
    // Auditor（HUMAN の直下の行）の写しと決定は、組織の上の TPM 側の行（Director）へ。
    writeRole(w.tpm, { key: 'audit', role: 'auditor', title: 'Audit', cwd: w.project, team: w.project, boss: 'ceo', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p' });
    expect(teamTpmOf(w.tpm, readRole(w.tpm, 'audit'))?.key).toBe('director');
    // ほかの班の TPM メンバーは、ai の行を閉じられない。Director は閉じられる。
    writeRole(w.tpm, { key: 'tpm/web-capture', role: 'tpm', title: 'web-capture｜TPM', cwd: web, team: web, boss: 'director', addDirs: [], model: 'm', effort: 'e', permissionMode: 'p', address: 'file:9' });
    const webTpm = w.role('tpm/web-capture', 'file:9', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: web });
    await expect(close(webTpm, 't-ab12')).rejects.toThrow(/ほかの班（ai）の行です/);
  });

  test('Director の名乗りと名簿に部下の班の行が出る。班の TPM メンバーには出さない（AI-151）', async () => {
    const { w, ai } = org();
    const line = '部下の班: ai・web-capture';
    expect(await hello(w.tpm, TPM)).toContain(line);
    expect(await roles(w.tpm)).toContain(line);
    await assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 });
    expect((await roles(w.tpm)).slice(0, 2)).toEqual([line, '名簿:']);
    const sub = w.role('tpm/ai', 'file:1', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: ai });
    expect((await hello(sub, TPM)).join('\n')).not.toContain('部下の班');
    expect((await roles(sub)).join('\n')).not.toContain('部下の班');
  });

  test('部下の班が無い組織の Director には、班の設定に書く欄を出す（AI-151）', async () => {
    const w = world({ org: true }, {}, {}, { name: 'engineering' });
    expect(await roles(w.tpm)).toEqual(['部下の班: 無し（班の設定に "director": "engineering" を書く）', '名簿: メンバーはいない']);
  });

  test('部下の TPM メンバーの答え・写し・起こし直し・閉じる順（review-7）', async () => {
    const { w, ai } = org();
    await hello(w.tpm, TPM);
    await assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 });
    const sub = w.role('tpm/ai', 'file:1', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: ai });
    await hello(sub, TPM);
    await assign(sub, 't-ab12', { role: 'software-engineer', brief: BRIEF, wait: 0 });
    const se = w.role('t-ab12', 'file:2', { ROSTER_ROLE: 'software-engineer' });
    await hello(se);
    // 【ask-human】は Director へ届き、班の TPM メンバーへ【copy】の写しが行く（指摘 6）。
    const html = join(w.project, 'c.html');
    writeFileSync(html, '<title>確認</title>');
    const url = (await pagePut(se, html, { kind: 'confirm' })).find(l => l.startsWith('URL: '))?.slice(5) ?? '';
    w.pass(31_000);
    const asked = await askHuman(se, { url, items: ['案'], waitingFor: '案' });
    expect(asked.join('\n')).toContain('写し: 【copy】→ tpm/ai');
    expect(sent(w).filter(l => l.heading === 'copy').at(-1)).toMatchObject({ recipient: { key: 'tpm/ai' }, sender: { key: 't-ab12' } });
    // 部下の TPM メンバーは roster answer を打てない（HUMAN と話すのは Director。指摘 1）。
    await expect(answer(sub, 't-ab12', { text: '「案 A」', urls: [url] })).rejects.toThrow(/HUMAN と話す組織の上の TPM 側の行/);
    // Director の答えは、班の TPM メンバーへ【director-notify】で写る（指摘 6）。
    w.pass(31_000);
    const out = await answer(w.tpm, 't-ab12', { text: '「案 A」', urls: [url] });
    expect(out.join('\n')).toContain('写し: 【director-notify】→ tpm/ai');
    expect(sent(w).filter(l => l.heading === 'director-notify').at(-1)).toMatchObject({ recipient: { key: 'tpm/ai' }, noReply: true, copy: true });
    // 下にメンバーの居る部下の TPM メンバーは閉じられない（指摘 4）。
    await expect(close(w.tpm, 'tpm/ai')).rejects.toThrow(/下に、まだメンバーが居ます（t-ab12）/);
    // 部下の TPM メンバーが落ちても、Director は同じ assign で起こし直せる（指摘 3）。動いている間は断る。
    await expect(assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 })).rejects.toThrow(/もう動いています/);
    w.tpm.ports.of('file:1').runtime.stop('file:1');
    // 落ちた部下の行は、起こし直すのは Director（同じ assign）と出す。HUMAN の roster start と言わない（local-6）。
    const listed = (await roles(w.tpm)).join('\n');
    expect(listed).toContain(`消えた（居場所が無い。起こし直すのは Director: roster assign tpm/ai --role tpm --cwd ${ai}）`);
    expect(listed).not.toMatch(/tpm\/ai.*起こし直すのは HUMAN: roster start/);
    // 宛先の無い時の案内も、班の TPM メンバーは Director、上の行は HUMAN、行が無ければ両方（local-6）。
    expect(relaunchHint(readRole(w.tpm, 'tpm/ai'))).toBe(`Director が roster assign tpm/ai --role tpm --cwd ${ai} で起こし直し`);
    expect(relaunchHint(readRole(w.tpm, 'director'))).toBe('HUMAN が roster start で起こし直し');
    expect(relaunchHint(undefined)).toContain('班の TPM メンバーなら Director が roster assign tpm/<班> --role tpm --cwd <班の folder>');
    await assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 });
    expect(readRole(w.tpm, 'tpm/ai')).toMatchObject({ role: 'tpm', team: ai, boss: 'director' });
    expect(readRole(w.tpm, 'tpm/ai')?.address).not.toBe('file:1');
  });

  test('Visual Designer メンバーは Director だけが振り、Director の班の行になる（local-33）', async () => {
    const { w, ai } = org();
    await hello(w.tpm, TPM);
    await assign(w.tpm, 'tpm/ai', { role: 'tpm', cwd: ai, wait: 0 });
    const sub = w.role('tpm/ai', 'file:1', { ROSTER_ROLE: 'tpm', ROSTER_PROJECT: ai });
    await hello(sub, TPM);
    // 部下の TPM メンバーが打つと、その班の行になるので断る。
    await expect(assign(sub, 't-vd12', { role: 'visual-designer', brief: BRIEF, wait: 0 })).rejects.toThrow(/Visual Designer メンバー.*Director だけ/);
    expect(readRole(w.tpm, 't-vd12')).toBeUndefined();
    // Director が作品の課題の Key で振る: 班は組織（engineering）、上は Director。題・印・最初の入力は役の表から。
    await assign(w.tpm, 't-vd12', { role: 'visual-designer', title: '置物のモデル', brief: BRIEF, wait: 0 });
    expect(readRole(w.tpm, 't-vd12')).toMatchObject({ role: 'visual-designer', team: w.project, boss: 'director', title: 'Design t-vd12: 置物のモデル' });
    expect(w.wire.command('file:2')).toContain(`run-role t-vd12 --project ${w.project}`);
    expect(w.wire.look('file:2')?.color).toBe('Pink');
    expect(claudeArgs(readRole(w.tpm, 't-vd12')!, '/r').at(-1)).toBe('/visual-designer');
  });

  test('Director は Visual Designer メンバーに、roles に名指した optIn の server だけを許せる。起こす時も役を照らす（AI-136）', async () => {
    const mcp = (roles: string[]): Record<string, unknown> => ({
      'blender': { command: 'scripts/blender-mcp', env: { BLENDER_MCP_PORT: '9876' }, optIn: true, roles, deny: ['execute_blender_code_for_cli'] },
      'om-write': { url: 'http://127.0.0.1:1/mcp', headersHelper: 'bin/write', optIn: true },
    });
    // context は作る時に設定を読むので、mcp 欄は world を作る時に書く（roles を狭めた後は、新しい context で読む）。
    const w = world({ org: true, mcp: mcp(['visual-designer']) }, {}, {}, { name: 'engineering' });
    await hello(w.tpm, TPM);
    const vd = { role: 'visual-designer', title: '置物のモデル', brief: BRIEF, wait: 0 } as const;
    // roles の無い項（om-write）と、名をいくつも書いて 1 つでも合わない指定は断る。
    await expect(assign(w.tpm, 't-vd12', { ...vd, mcp: ['om-write'] })).rejects.toThrow(/--mcp om-write は visual-designer には付けられません（om-write の roles: 無し/);
    await expect(assign(w.tpm, 't-vd12', { ...vd, mcp: ['blender', 'om-write'] })).rejects.toThrow(/--mcp om-write は visual-designer/);
    // ほかの役への blender（roles に無い役）も断る。
    await expect(assign(w.tpm, 't-se12', { role: 'software-engineer', title: 'x', brief: BRIEF, wait: 0, mcp: ['blender'] })).rejects.toThrow(/--mcp blender は software-engineer には付けられません（blender の roles: visual-designer）/);
    const lines = await assign(w.tpm, 't-vd12', { ...vd, mcp: ['blender'] });
    expect(lines).toContain('書く MCP: blender（許した。このメンバーにだけ渡す）');
    expect(readRole(w.tpm, 't-vd12')?.mcp).toEqual(['blender']);
    const vdRole = w.role('t-vd12', 'file:2');
    expect(await hello(vdRole)).toContain('書く MCP: blender（TPM メンバーが許した。道具は mcp__<名>__*）');
    // 設定の roles を狭めると、名簿の許しが残っていても、次に起こす時から渡らない。
    const narrowed = '書く MCP: blender は許されているが、設定の mcp 欄に optIn の宣言が無いか、その roles にこの役が無いので渡していない（TPM メンバーに伝える）';
    writeFileSync(join(w.project, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ org: true, transport: 'file', mcp: mcp(['software-engineer']) }));
    expect(await hello(w.role('t-vd12', 'file:2'))).toContain(narrowed);
    // roles を消した optIn の項も、課題のメンバー（4 つの役）だけの物になり、Visual Designer メンバーには渡らない（review-6 の指摘 1）。
    const unlimited = { ...mcp([]).blender as Record<string, unknown>, roles: undefined };
    writeFileSync(join(w.project, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ org: true, transport: 'file', mcp: { blender: unlimited } }));
    expect(await hello(w.role('t-vd12', 'file:2'))).toContain(narrowed);
  });
});
