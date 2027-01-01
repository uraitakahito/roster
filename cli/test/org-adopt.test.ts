// 組織の守りを書く道（org-adopt.ts。local-13 の段 2）: roster infra diff・adopt・log と、組織の守りの file への書き込みの止め。
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { composeRolesConfig } from '../src/config.ts';
import { createContext } from '../src/context.ts';
import { replaceNamed } from '../src/jsonc-edit.ts';
import { githubOf, infraAdopt, infraDiff, infraHistoryDiff, infraLog, ORG_HISTORY, orgFileDenies, orgFiles, touchesOrgFiles, writesOrgFiles } from '../src/org-adopt.ts';
import { guard } from '../src/commands/infra.ts';
import { patchTargets } from '../src/guard.ts';
import { orgStateDir } from '../src/org.ts';
import { ORG_CHANGES, ORG_GOOD, type InfraChange } from '../src/org-infra.ts';
import { State } from '../src/state.ts';

let home: string;
let env: NodeJS.ProcessEnv;
const eng = (): string => join(home, 'engineering');
const ai = (): string => join(home, 'ai');
const clone = (): string => join(home, 'ai', 'roster');
const configFile = (dir: string): string => join(dir, '.claude', 'roles', 'config.jsonc');

const put = (dir: string, body: Record<string, unknown> | string): void => {
  mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
  writeFileSync(configFile(dir), typeof body === 'string' ? body : JSON.stringify({ transport: 'file', ...body }));
};

const ORG_TEXT = `{
  "transport": "file",
  "org": true,
  // 組織の守り
  "infra": {
    "nats": { "guard": "tpm", "match": ["nats"], "owner": "engineering" }, // NATS
    "castlist": { "guard": "human-only", "match": ["castlist"], "owner": "engineering" }
  }
}
`;

const state = (): State => new State(orgStateDir(eng(), env));
const records = (): InfraChange[] => state().lines<InfraChange>(ORG_CHANGES);
/** roster が起こしたメンバーの周り（役と班）。 */
const as = (role: string, team: string, key = 'x-1') => createContext({ ...env, ROSTER_STATE: state().dir, ROSTER_PROJECT: team, ROSTER_KEY: key, ROSTER_ROLE: role }, team);
const ownerDevops = () => as('devops-engineer', eng(), 'devops');

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-adopt-')));
  env = { XDG_STATE_HOME: join(home, 'state') };
  mkdirSync(eng(), { recursive: true });
  put(eng(), ORG_TEXT);
  put(ai(), { director: 'engineering', folders: ['roster'] });
  put(clone(), {
    infra: {
      nats: { guard: 'tpm', match: ['nats', 'container stop roster-nats'] },
      builder: { guard: 'tpm', match: ['container builder stop'], start: ['buildkit'], version: { container: 'buildkit', docs: 'https://example.com/b' } },
    },
    mcp: { openmetadata: { url: 'http://127.0.0.1:8585/mcp', headersHelper: 'bin/h', deny: ['patch_entity'], protect: ['~/.config/g/pw'] } },
  });
  mkdirSync(state().dir, { recursive: true });
  // 控えを作る（初めて読んだ命令）。
  as('software-engineer', ai());
});

describe('roster infra diff', () => {
  test('班の集めた設定の守りのうち、組織に足りない物を出す。取り込んだ後は 0', () => {
    const before = infraDiff(as('software-engineer', ai()));
    expect(before[0]).toMatch(/足りない宣言: 4 件/);
    expect(before.join('\n')).toContain('nats: 組織に無い match 1 項: "container stop roster-nats"');
    expect(before.join('\n')).toContain('builder: 組織に宣言が無い');
    expect(before.join('\n')).toContain('mcp.openmetadata: 組織に無い deny: patch_entity');
    infraAdopt(ownerDevops(), [], { from: clone(), note: '段 3 の取り込み', all: true });
    expect(infraDiff(as('software-engineer', ai()))[0]).toMatch(/足りない宣言は無い/);
  });
});

describe('roster infra adopt', () => {
  test('運びの欄を写したと出すのは、替わった欄がある時だけ（local-13 の段 3 の数えの食い違い）', () => {
    infraAdopt(ownerDevops(), [], { from: clone(), note: '1 度目', all: true });
    const first = records().at(-1)?.detail ?? [];
    expect(first).toContain('builder: +match "container builder stop"（運びの欄 start・version を写した）');
    expect(first.find(d => d.startsWith('nats:'))).not.toContain('運びの欄');
    infraAdopt(ownerDevops(), [], { from: clone(), note: '2 度目', all: true });
    expect(records().at(-1)?.detail).toEqual(expect.arrayContaining(['nats: 守りの欄は同じ', 'builder: 守りの欄は同じ']));
  });

  test('持ち主の DevOps だけが打てる（ほかの班の DevOps・ほかの役・組織の形の HUMAN の terminal は断る）', () => {
    const options = { from: clone(), note: 'x', all: true };
    expect(() => infraAdopt(as('devops-engineer', ai()), [], options)).toThrow(/持ち主（engineering）の DevOps Engineer メンバーだけ/);
    expect(() => infraAdopt(as('software-engineer', eng()), [], options)).toThrow(/持ち主/);
    expect(() => infraAdopt(createContext({ ...env, ROSTER_STATE: state().dir, ROSTER_PROJECT: ai() }, ai()), [], options)).toThrow(/持ち主/);
  });

  test('足すだけで取り込み、ほかの欄とコメントを残し、書く前の控え・控え・記録を替える', () => {
    const lines = infraAdopt(ownerDevops(), ['nats', 'builder'], { from: clone(), note: '段 3 の取り込み' });
    expect(lines[0]).toMatch(/取り込んだ（足すだけ）/);
    const text = readFileSync(configFile(eng()), 'utf8');
    expect(text).toContain('// 組織の守り');
    expect(text).toContain('"org": true');
    const c = composeRolesConfig(eng());
    expect(c.infra.nats).toMatchObject({ guard: 'tpm', owner: 'engineering', match: ['nats', 'container stop roster-nats'] });
    expect(c.infra.builder).toMatchObject({ match: ['container builder stop'], start: ['buildkit'] });
    expect(c.infra.castlist?.guard).toBe('human-only');
    const good = state().read<{ infra: Record<string, { match: string[] }> }>(ORG_GOOD);
    expect(good?.infra.builder?.match).toEqual(['container builder stop']);
    const row = records().at(-1)!;
    expect(row).toMatchObject({ kind: 'adopt', from: clone(), note: '段 3 の取り込み', by: 'devops' });
    const history = join(state().dir, 'infra-history', row.history!);
    expect(readFileSync(join(history, 'config.jsonc'), 'utf8')).toBe(ORG_TEXT);
    expect(existsSync(join(history, ORG_GOOD))).toBe(true);
  });

  test('元の宣言が少なくても、--remove が無ければ減らさない。--remove なら元に揃え、元に無い名を消す', () => {
    put(clone(), { infra: { nats: { guard: 'free', match: ['nats-only'] } } });
    infraAdopt(ownerDevops(), ['nats'], { from: clone(), note: 'x' });
    expect(composeRolesConfig(eng()).infra.nats).toMatchObject({ guard: 'tpm', match: ['nats', 'nats-only'] });
    infraAdopt(ownerDevops(), ['nats', 'castlist'], { from: clone(), note: 'Director: nats を揃え castlist を外す（12-31）', remove: true });
    const c = composeRolesConfig(eng());
    expect(c.infra.nats).toMatchObject({ guard: 'free', match: ['nats-only'], owner: 'engineering' });
    expect(c.infra.castlist).toBeUndefined();
    expect(records().at(-1)?.detail).toEqual(expect.arrayContaining(['castlist: 環境の宣言を消した']));
    // 控えも揃うので、減らした分を「手で減らされた」と見ない。
    expect(as('software-engineer', ai()).config.orgInfra?.notes).toEqual([]);
  });

  test('手で減らしてあれば、控えの守りを戻してから取り込む', () => {
    put(eng(), { org: true, infra: { nats: { guard: 'free', match: ['nats'], owner: 'engineering' } } });
    infraAdopt(ownerDevops(), ['nats'], { from: clone(), note: 'x' });
    const c = composeRolesConfig(eng());
    expect(c.infra.castlist?.guard).toBe('human-only');
    expect(c.infra.nats?.guard).toBe('tpm');
    expect(records().at(-1)?.detail).toEqual(expect.arrayContaining(['castlist: 手で減らされた守りを控えから戻した']));
  });

  test('mcp の守りを、守りだけの項で取り込む（url などは写さない）', () => {
    infraAdopt(ownerDevops(), [], { from: clone(), note: 'x', mcp: ['openmetadata'] });
    const raw = JSON.parse(JSON.stringify(composeRolesConfig(eng()).mcpGuard)) as Record<string, unknown>;
    expect(raw.openmetadata).toMatchObject({ deny: ['patch_entity'], protect: ['~/.config/g/pw'] });
    expect(composeRolesConfig(eng()).mcp).toEqual({});
  });

  test('組織の設定に同じ名の渡す server があれば、url などを残してその deny・protect に足す', () => {
    put(eng(), { org: true, infra: { nats: { guard: 'tpm', match: ['nats'], owner: 'engineering' }, castlist: { guard: 'human-only', match: ['castlist'], owner: 'engineering' } }, mcp: { openmetadata: { url: 'http://127.0.0.1:9000/mcp', headersHelper: 'bin/x', deny: ['a'] } } });
    infraAdopt(ownerDevops(), [], { from: clone(), note: 'x', mcp: ['openmetadata'] });
    const server = composeRolesConfig(eng()).mcp.openmetadata;
    expect(server).toMatchObject({ url: 'http://127.0.0.1:9000/mcp', deny: ['a', 'patch_entity'], protect: ['~/.config/g/pw'] });
  });

  test('--remove で元に無い mcp の名は、渡す server なら項を残して守りだけを空にし、元に protect が無ければ protect を消す（review-9 の指摘 4）', () => {
    put(eng(), { org: true, infra: { nats: { guard: 'tpm', match: ['nats'], owner: 'engineering' }, castlist: { guard: 'human-only', match: ['castlist'], owner: 'engineering' } }, mcp: { srv: { url: 'http://127.0.0.1:9000/mcp', headersHelper: 'bin/x', deny: ['a'], protect: ['~/.p'] }, openmetadata: { deny: ['x'], protect: ['~/.q'] } } });
    put(clone(), { mcp: { openmetadata: { url: 'http://127.0.0.1:8585/mcp', headersHelper: 'bin/h', deny: ['patch_entity'] } } });
    infraAdopt(ownerDevops(), [], { from: clone(), note: 'Director: 揃える', mcp: ['srv', 'openmetadata'], remove: true });
    const c = composeRolesConfig(eng());
    expect(c.mcp.srv).toMatchObject({ url: 'http://127.0.0.1:9000/mcp', deny: [] });
    expect(c.mcp.srv?.protect).toBeUndefined();
    expect(c.mcpGuard.openmetadata).toEqual({ deny: ['patch_entity'], from: ['この folder'] });
  });

  test('--remove で元に無い mcp の名が stdio の server（command を持つ）でも、項を残して守りだけを空にする（AI-136 の review-6 の指摘 3）', () => {
    put(eng(), { org: true, infra: { nats: { guard: 'tpm', match: ['nats'], owner: 'engineering' }, castlist: { guard: 'human-only', match: ['castlist'], owner: 'engineering' } }, mcp: { bl: { command: 'scripts/bl', env: { A: 'x' }, optIn: true, roles: ['visual-designer'], deny: ['a'], protect: ['~/.p'] } } });
    put(clone(), { mcp: {} });
    infraAdopt(ownerDevops(), [], { from: clone(), note: 'Director: 揃える', mcp: ['bl'], remove: true });
    const c = composeRolesConfig(eng());
    expect(c.mcp.bl).toMatchObject({ command: join(eng(), 'scripts/bl'), env: { A: 'x' }, optIn: true, roles: ['visual-designer'], deny: [] });
    expect(c.mcp.bl?.protect).toBeUndefined();
  });

  test('運びの欄は組で写す（元が start を書けば元の物、無ければ組織の物）。持ち主を写したら記録に出す（review-9 の提案 7・10）', () => {
    put(eng(), { org: true, infra: { nats: { guard: 'tpm', match: ['nats'], owner: 'engineering' }, castlist: { guard: 'human-only', match: ['castlist'], owner: 'engineering' }, builder: { guard: 'tpm', match: ['b'], start: ['old'], version: { container: 'old', docs: 'https://example.com/o' } } } });
    put(clone(), { infra: { builder: { guard: 'tpm', match: ['b2'], start: ['buildkit'], owner: 'engineering' }, extra: { guard: 'tpm', match: ['e'], owner: 'engineering' } } });
    infraAdopt(ownerDevops(), ['builder', 'extra'], { from: clone(), note: 'x' });
    const c = composeRolesConfig(eng());
    expect(c.infra.builder?.start).toEqual(['buildkit']);
    expect(c.infra.builder?.version).toBeUndefined();
    expect(records().at(-1)?.detail.join('\n')).toContain('owner engineering（元の宣言から写した）');
  });

  test('元に無い名と、訳の無い取り込みは断る', () => {
    expect(() => infraAdopt(ownerDevops(), ['nope'], { from: clone(), note: 'x' })).toThrow(/宣言がありません: nope/);
    expect(() => infraAdopt(ownerDevops(), ['nats'], { from: clone(), note: ' ' })).toThrow(/--note/);
  });
});

describe('roster infra log と diff --history', () => {
  test('記録の行と、書く前の控えとの差を出す', () => {
    infraAdopt(ownerDevops(), ['nats'], { from: clone(), note: '段 3' });
    const log = infraLog(as('software-engineer', ai()));
    expect(log.join('\n')).toMatch(/created/);
    expect(log.join('\n')).toMatch(/adopt {2}devops（devops-engineer）/);
    expect(log).toContain('  訳: 段 3');
    const row = records().at(-1)!;
    expect(infraHistoryDiff(as('software-engineer', ai()), row.history!)).toEqual([expect.stringContaining('config.jsonc →'), '  nats: +"container stop roster-nats"']);
    expect(infraLog(as('software-engineer', ai()), '2999-01-01T00:00:00Z')).toEqual(['組織の守りの変更の記録は無い']);
  });
});

describe('組織の守りの file への書き込みの止め', () => {
  test('書く・消す・移す手を止め、読む手と状態の folder のほかの file は通す', () => {
    const files = orgFiles(as('software-engineer', ai()))!;
    const d = state().dir;
    for (const command of [
      `sed -i 's/ceo/free/' ${files.config}`,
      `echo '{}' > ${files.good}`,
      `cat x | tee -a ${files.changes}`,
      `rm -rf ${d}`,
      `mv ${join(d, 'infra-history')} /tmp/x`,
      `cp /tmp/x ${join(d, 'infra-history', 'a', 'config.jsonc')}`,
      'sed -i s/a/b/ .claude/roles/config.jsonc',
    ]) {
      expect(touchesOrgFiles(command, eng(), files), command).toBeDefined();
    }
    for (const command of [`cat ${files.config}`, `rm ${join(d, 'guard.jsonl')}`, `grep guard ${files.good}`, 'sed -i s/a/b/ .claude/roles/config.jsonc']) {
      expect(touchesOrgFiles(command, command.startsWith('sed') ? ai() : eng(), files), command).toBeUndefined();
    }
  });

  test('変数・glob・cd・sed --in-place=・perl -pi・find -delete も止め、読み出すだけの cp は通す（review-9 の指摘 2・提案 8）', () => {
    const files = orgFiles(as('software-engineer', ai()))!;
    const d = state().dir;
    const e = { ...env, ROSTER_STATE: d };
    for (const command of [
      'rm "$ROSTER_STATE/infra-good.jsonc"',
      'rm ${ROSTER_STATE}/infra-changes.jsonl',
      `rm ${join(home, 'state', 'roster')}/org-*/infra-good.jsonc`,
      `cd ${d} && rm infra-good.jsonc`,
      `cd ${d} && echo x > infra-good.jsonc`,
      `sed --in-place=.bak s/a/b/ ${files.config}`,
      `perl -pi -e s/a/b/ ${files.config}`,
      `find ${d} -name '*.jsonl' -delete`,
      `cp /tmp/x ${files.good}`,
    ]) {
      expect(touchesOrgFiles(command, ai(), files, e), command).toBeDefined();
    }
    for (const command of [`cp ${files.config} /tmp/backup.jsonc`, `find ${d} -name '*.jsonl'`, 'rm "$UNKNOWN_VAR/x"', `cd ${d} && cat infra-good.jsonc`]) {
      expect(touchesOrgFiles(command, ai(), files, e), command).toBeUndefined();
    }
  });

  test('Codex CLI の apply_patch の書く先を、patch の字から読んで当てる（review-9 の指摘 1）', () => {
    const files = orgFiles(as('software-engineer', ai()))!;
    const patch = `*** Begin Patch\n*** Update File: ${files.config}\n@@\n-a\n+b\n*** End Patch`;
    expect(patchTargets(patch)).toEqual({ targets: [files.config], unreadable: false });
    expect(writesOrgFiles(patchTargets(patch).targets, ai(), files)).toBeDefined();
    expect(writesOrgFiles(['src/x.ts'], ai(), files)).toBeUndefined();
  });

  test('symlink の字で書いた、書く前の控えの folder の下のまだ無い file も当てる（在る親まで上って解く。AI-141 の review-5 の指摘 5）', () => {
    const files = orgFiles(as('software-engineer', ai()))!;
    const link = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-link-'))), 'state');
    symlinkSync(dirname(files.good), link);
    const fresh = join(link, ORG_HISTORY, '2027-01-02', 'config.jsonc');
    expect(writesOrgFiles([fresh], ai(), files)).toBeDefined();
    expect(touchesOrgFiles(`echo x > ${fresh}`, ai(), files)).toBeDefined();
    expect(writesOrgFiles([join(link, 'other.jsonc')], ai(), files)).toBeUndefined();
  });

  test('hook の入力ごと: 組織の守りの file への apply_patch は、読むだけのメンバーにもほかのメンバーにも止め、一時の folder への apply_patch は通す（local-24）', async () => {
    const files = orgFiles(as('software-engineer', ai()))!;
    const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-scratch-')));
    const patch = (cwd: string, path: string): string => JSON.stringify({ tool_name: 'apply_patch', cwd, tool_input: { command: `*** Begin Patch\n*** Update File: ${path}\n@@\n-a\n+b\n*** End Patch` } });
    for (const role of ['software-engineer', 'staff-engineer']) {
      for (const target of [files.config, files.good, files.changes, join(files.history, '2026-12-31', 'config.jsonc')]) {
        expect(await guard(as(role, ai()), patch(scratch, target), 'codex'), `${role} ${target}`).toEqual({ allow: false, reason: expect.stringContaining('roster infra adopt だけで書きます') as string });
      }
      // 組織の状態の folder からの相対 path も当てる。
      expect((await guard(as(role, ai()), patch(dirname(files.good), ORG_GOOD), 'codex')).allow, role).toBe(false);
    }
    expect(await guard(as('staff-engineer', ai()), patch(scratch, join(scratch, 'review-1.html')), 'codex')).toEqual({ allow: true });
    // 見出しらしいのに読めない行（Codex は文脈の行に読む）を混ぜても、読めた書く先で当てて止める（local-24 の review-2 の指摘 1）。
    const hidden = JSON.stringify({ tool_name: 'apply_patch', cwd: scratch, tool_input: { command: `*** Begin Patch\n*** Update File: ${join(scratch, 'y.txt')}\n@@\n ***Update File: x\n*** Update File: ${files.config}\n@@\n-a\n+b\n*** End Patch` } });
    expect((await guard(as('software-engineer', ai()), hidden, 'codex')).allow).toBe(false);
  });

  test('組織の形で控えがまだ無い間は、組織を決めず、班の DevOps の adopt を断る（review-9 の指摘 3）', () => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-adopt-')));
    env = { XDG_STATE_HOME: join(home, 'state') };
    put(eng(), { org: true });
    put(ai(), { director: 'engineering', folders: ['roster'] });
    put(clone(), { infra: { nats: { guard: 'tpm', match: ['nats'] } } });
    mkdirSync(state().dir, { recursive: true });
    const teamDevops = as('devops-engineer', ai());
    expect(orgFiles(teamDevops)).toBeUndefined();
    expect(() => infraAdopt(teamDevops, ['nats'], { from: clone(), note: 'x' })).toThrow(/控えがまだ無い/);
    // 持ち主の DevOps は、組織の状態の folder なので、初めの取り込みを打てる。
    infraAdopt(ownerDevops(), ['nats'], { from: clone(), note: '初め' });
    expect(as('software-engineer', ai()).config.infra.nats?.guard).toBe('tpm');
  });

  test('Edit の止めは、持ち主の DevOps のほかに付ける。Write(path) の rule は書かない（Claude Code は Write の道具も Edit(path) で照らし、Write(path) は当たらずに起こす時に警告する。local-26）', () => {
    const member = as('software-engineer', ai());
    const files = orgFiles(member)!;
    // 絶対の path は `//` を頭に（Claude Code の permissions の「How path patterns match」）。
    expect(orgFileDenies(member, 'software-engineer')).toEqual([`Edit(/${files.config})`, `Edit(/${files.good})`, `Edit(/${files.changes})`, `Edit(/${files.history}/**)`]);
    expect(orgFileDenies(member, 'software-engineer').every(r => r.startsWith('Edit(//'))).toBe(true);
    expect(orgFileDenies(member, 'software-engineer').filter(r => /^(Write|NotebookEdit|MultiEdit|Glob|Grep)\((?!\*\))/.test(r))).toEqual([]);
    expect(orgFileDenies(ownerDevops(), 'devops-engineer')).toEqual([]);
    expect(orgFileDenies(as('devops-engineer', ai()), 'devops-engineer')).not.toEqual([]);
  });
});

describe('version.repo と replaceNamed', () => {
  test('version.repo（owner/repo）を読む。clone（直下の folder）の宣言は読まないので、tag を読む folder は補わない（local-13 の段 5。setup は GitHub の tag を読む）', () => {
    put(eng(), { org: true, infra: { builder: { guard: 'tpm', match: ['b'], start: ['buildkit'], version: { container: 'buildkit', docs: 'https://example.com/b', repo: 'owner/builder' } } } });
    infraAdopt(ownerDevops(), [], { from: clone(), note: 'x', mcp: ['openmetadata'] });
    const v = as('software-engineer', ai()).config.infra.builder?.version;
    expect(v).toEqual({ container: 'buildkit', docs: 'https://example.com/b', github: 'owner/builder' });
    expect(githubOf('git@github.com:owner/repo.git')).toBe('owner/repo');
    expect(githubOf('https://github.com/owner/repo')).toBe('owner/repo');
    expect(githubOf('https://example.com/x/y')).toBeUndefined();
  });

  test('replaceNamed は、名ごとに替え・足し・消し、ほかの名とコメントを残す', () => {
    const text = '{\n  "infra": {\n    "a": { "guard": "tpm", "match": ["a"] }, // A\n    "b": { "guard": "tpm", "match": ["b"] },\n    "c": { "guard": "tpm", "match": ["c"] }\n  }\n}\n';
    const out = replaceNamed(text, { infra: { a: { guard: 'human', match: ['a', 'a2'] }, b: null, c: null, d: { guard: 'free', match: ['d'] } }, mcp: { x: { deny: ['t'] } } });
    const dir = mkdtempSync(join(tmpdir(), 'roster-replace-'));
    put(dir, out);
    const c = composeRolesConfig(dir);
    expect(Object.keys(c.infra)).toEqual(['a', 'd']);
    expect(c.infra.a?.match).toEqual(['a', 'a2']);
    expect(c.mcpGuard.x?.deny).toEqual(['t']);
    expect(out).toContain('// A');
    expect(readdirSync(dir)).toContain('.claude');
  });

  test('replaceNamed: 終わりの名を消して同じ欄に名を足しても読める字のまま（review-9 の指摘 5）', () => {
    const text = '{\n  "infra": {\n    "a": { "guard": "tpm", "match": ["a"] }, // A\n    "b": { "guard": "tpm", "match": ["b"] }\n  }\n}\n';
    const out = replaceNamed(text, { infra: { b: null, c: { guard: 'free', match: ['c'] } } });
    const dir = mkdtempSync(join(tmpdir(), 'roster-replace-'));
    put(dir, out);
    expect(Object.keys(composeRolesConfig(dir).infra)).toEqual(['a', 'c']);
    expect(out).toContain('// A');
    const only = replaceNamed(text, { infra: { b: null } });
    put(dir, only);
    expect(Object.keys(composeRolesConfig(dir).infra)).toEqual(['a']);
    expect(only).toContain('// A');
  });
});
