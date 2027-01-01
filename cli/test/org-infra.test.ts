// 組織の守りの層（org-infra.ts。local-13 の段 1）: 班の命令が、組織の設定の守り（infra と mcp の守り）を、控え（infra-good.jsonc）と重ねて読む。
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { createContext } from '../src/context.ts';
import { touched } from '../src/guard.ts';
import { mcpDenies, memberServers, touchesProtected } from '../src/mcp.ts';
import { orgStateDir } from '../src/org.ts';
import { composeFolderWithOrg, ORG_CHANGES, readOrgLayer, ORG_GOOD, type InfraChange } from '../src/org-infra.ts';
import { findCopySource, SHARED_INFRA } from '../src/shared-config.ts';
import { State } from '../src/state.ts';

let home: string;
let env: NodeJS.ProcessEnv;
const eng = (): string => join(home, 'engineering');
const ai = (): string => join(home, 'ai');

/** folder の設定を書く（body が文字列なら、そのまま書く。壊れた JSON を書くため）。 */
const put = (path: string, body: Record<string, unknown> | string): void => {
  const dir = join(home, path, '.claude', 'roles');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'config.jsonc'), typeof body === 'string' ? body : JSON.stringify({ transport: 'file', ...body }));
};

const ORG_INFRA = {
  castlist: { guard: 'human-only', match: ['castlist', 'castlist-pg'], owner: 'engineering' },
  nats: { guard: 'tpm', match: ['nats'], owner: 'engineering' },
};
const ORG_MCP = { openmetadata: { deny: ['create_glossary'], protect: ['~/.config/glossary/writer-password'] } };

const state = (): State => new State(orgStateDir(eng(), env));
const records = (): InfraChange[] => state().lines<InfraChange>(ORG_CHANGES);
/** HUMAN の terminal で ai の folder から打った命令の周り（findOrg が engineering を見つける）。 */
const fromAi = () => createContext(env, ai());
/** roster が起こした ai のメンバーの周り（$ROSTER_STATE を受け取り、findOrg を呼ばない）。 */
const member = () => createContext({ ...env, ROSTER_STATE: state().dir, ROSTER_PROJECT: ai() }, ai());

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-infra-')));
  env = { XDG_STATE_HOME: join(home, 'state') };
  put('engineering', { org: true, infra: ORG_INFRA, mcp: ORG_MCP });
  put('ai', { director: 'engineering' });
  mkdirSync(state().dir, { recursive: true });
});

describe('組織の守りを重ねて読む', () => {
  test('班の設定に宣言が無くても、組織の設定の環境と mcp の守りが効く。初めて読んだ時に控えを作り、記録に 1 行残す', () => {
    const c = fromAi().config;
    expect(c.infra.castlist).toMatchObject({ guard: 'human-only', match: ['castlist', 'castlist-pg'], owner: 'engineering' });
    expect(c.infra.nats?.guard).toBe('tpm');
    expect(c.mcpGuard.openmetadata).toMatchObject({ deny: ['create_glossary'], protect: ['~/.config/glossary/writer-password'] });
    expect(c.orgInfra).toEqual({ project: eng(), notes: [] });
    expect(state().read<{ org: string }>(ORG_GOOD)?.org).toBe(eng());
    expect(records().map(r => r.kind)).toEqual(['created']);
    // 2 度目は作らない・書かない。
    fromAi();
    expect(records()).toHaveLength(1);
  });

  test('守りだけの mcp の項は、メンバーに渡さないが、守る file と命令の止めには入る', () => {
    const c = member().config;
    expect(c.mcp).toEqual({});
    expect(memberServers(c.mcp).servers).toEqual({});
    expect(mcpDenies({}, c.mcp, c.mcpGuard)).toEqual(['Read(~/.config/glossary/writer-password)', 'Edit(~/.config/glossary/writer-password)']);
    expect(touchesProtected('cat ~/.config/glossary/writer-password', c.mcp, c.mcpGuard)).toBe('writer-password');
  });

  test('集めた folder に同じ名の渡す server があれば、組織の deny をその server に足し、url などは比べない', () => {
    put('ai', { director: 'engineering', folders: ['glossary'] });
    put('ai/glossary', { mcp: { openmetadata: { url: 'http://127.0.0.1:8585/mcp', headersHelper: 'bin/h', deny: ['patch_entity'] } } });
    const c = member().config;
    expect(c.mcp.openmetadata?.deny).toEqual(['patch_entity', 'create_glossary']);
    expect(c.mcp.openmetadata?.protect).toEqual(['~/.config/glossary/writer-password']);
    expect(c.mcpGuard).toEqual({});
    expect(mcpDenies(c.mcp, c.mcp, c.mcpGuard)).toContain('mcp__openmetadata__create_glossary');
  });

  test('持ち主は組織の物。班の設定の違う持ち主は読まず、知らせる', () => {
    put('ai', { director: 'engineering', infra: { nats: { guard: 'free', match: ['nats-box'], owner: 'ai' } } });
    const nats = member().config.infra.nats;
    expect(nats).toMatchObject({ guard: 'tpm', owner: 'engineering', match: ['nats', 'nats-box'] });
    expect(nats?.ownerIgnored).toEqual([{ owner: 'ai', from: 'この folder' }]);
  });

  test('組織の設定を手で減らしても、控えで守る（⚠ を出し、同じ差は 1 度だけ記録に残す）', () => {
    fromAi();
    put('engineering', { org: true, infra: { nats: { guard: 'free', match: ['nats'], owner: 'engineering' } } });
    const c = member().config;
    expect(c.infra.castlist).toMatchObject({ guard: 'human-only', match: ['castlist', 'castlist-pg'] });
    expect(c.infra.nats?.guard).toBe('tpm');
    expect(c.mcpGuard.openmetadata?.deny).toEqual(['create_glossary']);
    expect(c.orgInfra?.notes[0]).toMatch(/控えより減っています/);
    member();
    expect(records().map(r => r.kind)).toEqual(['created', 'manual-reduced']);
    expect(records()[1]?.detail).toEqual(expect.arrayContaining(['castlist: 環境の宣言が無い', expect.stringMatching(/^nats: 手続きが弱い/)]));
  });

  test('組織の設定に足した物は、そのまま効く（控えは替えない）', () => {
    fromAi();
    put('engineering', { org: true, infra: { ...ORG_INFRA, builder: { guard: 'tpm', match: ['builder'], owner: 'engineering' } }, mcp: ORG_MCP });
    expect(member().config.infra.builder?.match).toEqual(['builder']);
    expect(records().map(r => r.kind)).toEqual(['created', 'manual-added']);
    expect(Object.keys(state().read<{ infra: object }>(ORG_GOOD)?.infra ?? {})).toEqual(['castlist', 'nats']);
  });

  test('組織の設定が読めなければ、控えだけで守り、⚠ を出す（命令は止めない）', () => {
    fromAi();
    put('engineering', '{ "org": true, "infra": ');
    const c = member().config;
    expect(c.infra.castlist?.guard).toBe('human-only');
    expect(c.orgInfra?.notes[0]).toMatch(/読めません/);
    expect(records().at(-1)?.kind).toBe('unreadable');
  });

  test('組織の folder 自身が自身の設定を壊したら、今までどおり止まる', () => {
    fromAi();
    put('engineering', '{ "org": true, "infra": ');
    expect(() => createContext(env, eng())).toThrow(/JSONC として読めません/);
  });

  test('初めての時に組織の設定が読めなければ、止める', () => {
    put('engineering', { org: true, infra: { x: { guard: 'tpm' } } });
    expect(() => member()).toThrow(/守りの控えもまだ無い/);
  });

  test('控えを消してから減らす: 記録に行があるので止める', () => {
    fromAi();
    rmSync(join(state().dir, ORG_GOOD));
    put('engineering', { org: true });
    expect(() => member()).toThrow(/控え.*がありません/);
  });

  test('減らしてから控えを消す: 記録に行があるので止める（減らした設定から作り直さない）', () => {
    fromAi();
    put('engineering', { org: true });
    member();
    rmSync(join(state().dir, ORG_GOOD));
    expect(() => member()).toThrow(/控え.*がありません/);
    expect(() => fromAi()).toThrow(/控え.*がありません/);
  });

  test('控えを壊してから減らす: 控えを読めないので止める', () => {
    fromAi();
    writeFileSync(join(state().dir, ORG_GOOD), '{ "org": ');
    put('engineering', { org: true });
    expect(() => member()).toThrow(/控え.*を読めない/);
  });

  test('控えの宣言の形を壊しても止める', () => {
    fromAi();
    writeFileSync(join(state().dir, ORG_GOOD), JSON.stringify({ org: eng(), at: 'x', infra: { castlist: { guard: 'human-only' } } }));
    expect(() => member()).toThrow(/控え.*形が違う/);
  });

  test('HUMAN が記録を別の名に移せば、今の組織の設定から控えを作り直す', () => {
    fromAi();
    rmSync(join(state().dir, ORG_GOOD));
    renameSync(join(state().dir, ORG_CHANGES), join(state().dir, `${ORG_CHANGES}.old`));
    expect(member().config.infra.castlist?.guard).toBe('human-only');
    expect(records().map(r => r.kind)).toEqual(['created']);
  });

  test('班の設定から director の欄を消しても、メンバーは控えに書いた組織を読む', () => {
    fromAi();
    put('ai', {});
    expect(member().config.infra.castlist?.guard).toBe('human-only');
  });

  test('HUMAN の terminal で探した組織が控えの組織と違えば、控えだけで守る', () => {
    fromAi();
    // ai の上に別の組織を置き、ai から探すとそちらになる形（director の欄を書き替えた）。
    put('other', { org: true });
    put('ai', { director: 'other' });
    const c = createContext({ ...env, ROSTER_STATE: state().dir }, ai());
    expect(c.config.infra.castlist?.guard).toBe('human-only');
    const viaHint = createContext(env, ai());
    // 状態の folder は探した組織（other）の物なので、そちらには控えが無く、other の設定には守りが無い（重ねない）。
    expect(viaHint.state.dir).toBe(orgStateDir(join(home, 'other'), env));
  });

  test('guard の当てる手（touched）は、組織の設定を減らしても減らない', () => {
    const before = member().config.infra;
    put('engineering', { org: true });
    const after = member().config.infra;
    for (const command of ['container stop castlist-pg', 'container rm nats', 'container exec castlist sh']) {
      expect(touched(command, after)).toEqual(touched(command, before));
    }
  });

  test('組織の設定にも控えにも守りが無ければ、重ねない', () => {
    put('engineering', { org: true });
    const c = member().config;
    expect(c.orgInfra).toBeUndefined();
    expect(records()).toEqual([]);
  });

  test('組織が宣言しない環境（班の設定だけの環境）の持ち主は、今までどおり班の設定から読む', () => {
    put('ai', { director: 'engineering', infra: { solo: { guard: 'tpm', match: ['solo-db'], owner: 'ai' } } });
    const solo = member().config.infra.solo;
    expect(solo?.owner).toBe('ai');
    expect(solo?.ownerIgnored).toBeUndefined();
  });

  test('組織の folder 自身が控えを作った後に足した環境の持ち主も読む（班から読んだ答えと割れない）', () => {
    fromAi();
    put('engineering', { org: true, infra: { ...ORG_INFRA, builder: { guard: 'tpm', match: ['builder'], owner: 'engineering' } }, mcp: ORG_MCP });
    const own = createContext(env, eng()).config.infra.builder;
    expect(own?.owner).toBe('engineering');
    expect(own?.ownerIgnored).toBeUndefined();
    expect(member().config.infra.builder?.owner).toBe('engineering');
  });

  test('運びの欄（start・healthz など）は控えで固めず、今の組織の設定の値が効く', () => {
    const run = { guard: 'tpm', match: ['nats'], owner: 'engineering', start: ['nats'], healthz: 'http://127.0.0.1:8222/healthz' };
    put('engineering', { org: true, infra: { ...ORG_INFRA, nats: run }, mcp: ORG_MCP });
    fromAi();
    put('engineering', { org: true, infra: { ...ORG_INFRA, nats: { ...run, healthz: 'http://127.0.0.1:8223/healthz' } }, mcp: ORG_MCP });
    const c = member().config;
    expect(c.infra.nats?.healthz).toBe('http://127.0.0.1:8223/healthz');
    expect(c.orgInfra?.notes).toEqual([]);
  });

  test('宣言の無い控え（空にした控え）は、止める', () => {
    fromAi();
    writeFileSync(join(state().dir, ORG_GOOD), JSON.stringify({ org: eng(), at: 'x' }));
    expect(() => member()).toThrow(/守りの宣言が無い/);
    writeFileSync(join(state().dir, ORG_GOOD), JSON.stringify({ org: eng(), at: 'x', infra: {}, mcp: {} }));
    expect(() => member()).toThrow(/守りの宣言が無い/);
  });

  test('$ROSTER_STATE の folder が、決めた組織の状態の folder と違えば、控えを作らない', () => {
    const other = join(home, 'other-state');
    mkdirSync(other, { recursive: true });
    const c = createContext({ ...env, ROSTER_STATE: other, ROSTER_PROJECT: ai() }, ai());
    expect(c.config.orgInfra).toBeUndefined();
    expect(new State(other).read(ORG_GOOD)).toBeUndefined();
  });

  test('控えは書き終えてから置き、一時の file を残さない', () => {
    fromAi();
    expect(readdirSync(state().dir).filter(f => f.endsWith('.tmp'))).toEqual([]);
  });
});

describe('書かない読み方の層（roster start が写す元を探す時。local-13 の review-13 の提案 3）', () => {
  const files = (): string[] => readdirSync(state().dir).sort();

  test('控えがまだ無くても、組織の守りを重ねて読み、infra-good.jsonc・infra-changes.jsonl を作らない', () => {
    const c = composeFolderWithOrg(ai(), env);
    expect(c.infra.castlist).toMatchObject({ guard: 'human-only', match: ['castlist', 'castlist-pg'], owner: 'engineering' });
    expect(c.mcpGuard.openmetadata?.deny).toEqual(['create_glossary']);
    expect(files()).toEqual([]);
    // 書く読み方（どの命令も通る createContext）なら作る（試験の照らし）。
    fromAi();
    expect(files()).toEqual([ORG_CHANGES, ORG_GOOD].sort());
  });

  test('控えが在る時に、組織の設定を手で減らしても・組織の設定が読めなくても、記録の行を足さない（控えで守るのは同じ）', () => {
    fromAi();
    const before = records();
    put('engineering', { org: true, infra: { nats: { guard: 'free', match: ['nats'], owner: 'engineering' } } });
    const c = composeFolderWithOrg(ai(), env);
    expect(c.infra.castlist).toMatchObject({ guard: 'human-only' });
    expect(c.orgInfra?.notes[0]).toMatch(/控えより減っています/);
    expect(records()).toEqual(before);
    // 組織の設定が読めない時（控えだけで守る）も書かない。組織を探す findOrg は読めない設定を組織と見ないので、組織の状態の folder を名指して読む。
    put('engineering', '{ "org": true, "infra": ');
    expect(readOrgLayer(state(), ai(), env, undefined, new Date(), false)?.notes[0]).toMatch(/読めません/);
    expect(records()).toEqual(before);
    // 書く読み方なら、同じ差を記録に残す（試験の照らし）。
    put('engineering', { org: true, infra: { nats: { guard: 'free', match: ['nats'], owner: 'engineering' } } });
    member();
    expect(records().map(r => r.kind)).toEqual(['created', 'manual-reduced']);
  });

  test('roster start の写す元の探し（findCopySource に composeFolderWithOrg を渡す）も、状態の folder に書かない', () => {
    put('ai', { director: 'engineering', castlist: 'http://127.0.0.1:8802', infra: Object.fromEntries(SHARED_INFRA.filter(n => !(n in ORG_INFRA)).map(n => [n, { guard: 'tpm', match: [n] }])) });
    const r = findCopySource(join(ai(), 'roster'), home, d => composeFolderWithOrg(d, env));
    expect(r.kind === 'found' && r.source.dir).toBe(ai());
    expect(r.kind === 'found' && r.source.infra.castlist?.guard).toBe('human-only');
    expect(files()).toEqual([]);
  });
});
