import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import { composeRolesConfig, composeSkillSets, describeTrackers, envLabel, readConfigSources, readRolesConfig, rolesConfigFile, skippedWarnings, trackerNote, type OrgLayer } from '../src/config.ts';
import { TpmError } from '../src/skill-sets.ts';

let dir: string;
let n = 0;
const config = (text: string): string => {
  const file = join(dir, `config-${n++}.jsonc`);
  writeFileSync(file, text);
  return file;
};

beforeAll(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-config-')));
});

describe('readRolesConfig', () => {
  test('ファイルが無ければ既定（課題管理なし・herdr・環境の宣言なし）', () => {
    expect(readRolesConfig(join(dir, 'nope.jsonc'))).toEqual({ tracker: 'none', transport: 'herdr', infra: {}, mcp: {}, mcpGuard: {}, roles: {} });
  });

  test('コメントと末尾のカンマを書いても読む', () => {
    const file = config('{\n  // 課題は GitHub の Issue に書く\n  "tracker": "github",\n  /* 連携 */ "transport": "file",\n}\n');
    expect(readRolesConfig(file)).toEqual({ tracker: 'github', transport: 'file', infra: {}, mcp: {}, mcpGuard: {}, roles: {} });
  });

  test('欄が無ければ既定', () => {
    expect(readRolesConfig(config('{ "skill-sets": ["dependabot"] }'))).toEqual({ tracker: 'none', transport: 'herdr', infra: {}, mcp: {}, mcpGuard: {}, roles: {} });
  });

  test('書いた道具と環境を返す', () => {
    const file = config(JSON.stringify({
      tracker: 'github',
      transport: 'file',
      infra: { 'apple-container': { guard: 'free', match: ['container '] }, 'aws-staging': { guard: 'human', match: ['aws ', 'ssh staging'] } },
    }));
    expect(readRolesConfig(file)).toEqual({
      tracker: 'github',
      transport: 'file',
      infra: { 'apple-container': { guard: 'free', match: ['container '] }, 'aws-staging': { guard: 'human', match: ['aws ', 'ssh staging'] } },
      mcp: {},
      mcpGuard: {},
      roles: {},
    });
  });

  test('infra の start（起こす順の container の名）と healthz を読む。match の語の間の空白は問わない（t-cqm7）', () => {
    const file = config(JSON.stringify({
      infra: { db: { guard: 'tpm', match: ['container  start db-pg.box', 'container start db.box', '--name db.box'], start: ['db-pg.box', 'db.box'], healthz: 'http://127.0.0.1:8805/healthz' } },
    }));
    expect(readRolesConfig(file).infra.db).toEqual({
      guard: 'tpm',
      match: ['container  start db-pg.box', 'container start db.box', '--name db.box'],
      start: ['db-pg.box', 'db.box'],
      healthz: 'http://127.0.0.1:8805/healthz',
    });
  });

  test('前方一致の項だけで覆った start の名も、設定を読む時の誤りにしない（守りの内かは roster setup が見る。t-cqm7）', () => {
    const file = config(JSON.stringify({ infra: { db: { guard: 'tpm', match: ['container start db*', 'container stop db*'], start: ['db-pg.box', 'db.box'] } } }));
    expect(readRolesConfig(file).infra.db?.start).toEqual(['db-pg.box', 'db.box']);
  });

  test.each([
    'http://127.0.0.1:80/healthz',
    'http://127.0.0.1:8804',
    'http://localhost:65535?x=1',
    'http://127.0.0.1:8804#top',
  ])('healthz の %s を通す（t-cqm7）', (healthz) => {
    const file = config(JSON.stringify({ infra: { x: { guard: 'tpm', match: ['container start x'], start: ['x'], healthz } } }));
    expect(readRolesConfig(file).infra.x?.healthz).toBe(healthz);
  });

  test('infra の ready（受け付けたかの見方。seconds の既定は 60）と healthzSeconds を読む（t-gc23）', () => {
    const file = config(JSON.stringify({
      infra: { x: { guard: 'tpm', match: ['container start x'], start: ['db', 'es', 'x'], ready: { db: { port: 3306 }, es: { port: 9200, path: '/_cluster/health', seconds: 90 } }, healthz: 'http://127.0.0.1:8808/health', healthzSeconds: 600 } },
    }));
    const x = readRolesConfig(file).infra.x;
    expect(x?.ready).toEqual({ db: { port: 3306, seconds: 60 }, es: { port: 9200, path: '/_cluster/health', seconds: 90 } });
    expect(x?.healthzSeconds).toBe(600);
  });

  test('infra の version（バージョンを比べる container と頁）を読む（t-cqm7）', () => {
    const file = config(JSON.stringify({ infra: { x: { guard: 'tpm', match: ['container start x'], start: ['x'], version: { container: 'x', docs: 'https://example.test/run.html' } } } }));
    expect(readRolesConfig(file).infra.x?.version).toEqual({ container: 'x', docs: 'https://example.test/run.html' });
  });

  test('メンバーごとの model などは、書いた欄だけを返す', () => {
    const file = config('{ "software-engineer": { "model": "claude-fable-5-2", "effort": "high" }, "devops-engineer": {}, "auditor": { "effort": "medium" } }');
    expect(readRolesConfig(file).roles).toEqual({ 'software-engineer': { model: 'claude-fable-5-2', effort: 'high' }, 'devops-engineer': {}, 'auditor': { effort: 'medium' } });
    expect(readRolesConfig(config('{ "staff-engineer": { "model": "claude-fable-5-2" } }')).roles).toEqual({ 'staff-engineer': { model: 'claude-fable-5-2' } });
    expect(readRolesConfig(config('{ "tech-lead": { "effort": "high" } }')).roles).toEqual({ 'tech-lead': { effort: 'high' } });
  });

  test('メンバーを動かす CLI（cli）と、Codex の model・effort（codexModel・codexEffort）を読む。書いた欄だけを返す（AI-82）', () => {
    const file = config('{ "staff-engineer": { "model": "claude-opus-5-5", "cli": "codex", "codexModel": "gpt-6-sol", "codexEffort": "high" }, "software-engineer": { "cli": "claude" } }');
    expect(readRolesConfig(file).roles).toEqual({ 'staff-engineer': { model: 'claude-opus-5-5', cli: 'codex', codexModel: 'gpt-6-sol', codexEffort: 'high' }, 'software-engineer': { cli: 'claude' } });
    expect(() => readRolesConfig(config('{ "staff-engineer": { "cli": "gpt" } }'))).toThrow(/staff-engineer\.cli/);
    expect(() => readRolesConfig(config('{ "staff-engineer": { "codexEffort": "" } }'))).toThrow(/staff-engineer\.codexEffort は空でない文字列にしてください/);
    // Claude の model の id を Codex の欄に書いた取り違えは、起こす前に止める。
    expect(() => readRolesConfig(config('{ "staff-engineer": { "codexModel": "claude-opus-5-5" } }'))).toThrow(/staff-engineer\.codexModel「claude-opus-5-5」は、Codex の model の id にしてください/);
  });

  test('compactWindow は字でも数でも書け、10 進の字にそろえる（値の検査は resolveSettings）', () => {
    expect(readRolesConfig(config('{ "software-engineer": { "compactWindow": 200000 }, "auditor": { "compactWindow": "300000" } }')).roles).toEqual({ 'software-engineer': { compactWindow: '200000' }, 'auditor': { compactWindow: '300000' } });
  });

  test('前の欄 api（AI-36 の切り替えの間の client の選び）は、どんな値でも読み飛ばす（誤りにしない。設定に残っていても止まらない）', () => {
    for (const text of ['{ "api": { "castlist": "next", "pagetray": "next" } }', '{ "api": "next" }', '{ "api": { "pages": "curl" } }']) {
      expect(readRolesConfig(config(text))).not.toHaveProperty('api');
    }
  });

  test.each([
    ['知らない課題管理', '{ "tracker": "linear" }', /tracker は jira・github・none/],
    ['知らない連携', '{ "transport": "tmux" }', /transport は herdr・file/],
    ['配列の infra', '{ "infra": [] }', /infra は/],
    ['大文字の環境の名前', '{ "infra": { "AWS": { "guard": "pm", "match": ["aws "] } } }', /環境の名前は/],
    ['知らない手続き', '{ "infra": { "x": { "guard": "open", "match": ["x "] } } }', /infra\.x\.guard は free・tpm・human/],
    ['手続きが無い', '{ "infra": { "x": { "match": ["x "] } } }', /infra\.x\.guard がありません/],
    ['match が無い', '{ "infra": { "x": { "guard": "pm" } } }', /infra\.x\.match は/],
    ['空の match', '{ "infra": { "x": { "guard": "pm", "match": [] } } }', /infra\.x\.match は/],
    ['object でないメンバーの欄', '{ "software-engineer": "opus" }', /software-engineer は/],
    ['文字列でない model', '{ "devops-engineer": { "model": 5 } }', /devops-engineer\.model は/],
    ['字でも数でもない compactWindow', '{ "software-engineer": { "compactWindow": true } }', /software-engineer\.compactWindow は空でない文字列か数に/],
    ['空の compactWindow', '{ "software-engineer": { "compactWindow": "" } }', /software-engineer\.compactWindow は/],
    ['空白だけの match', '{ "infra": { "x": { "guard": "pm", "match": [" "] } } }', /infra\.x\.match は/],
    ['語の中ほどの *', '{ "infra": { "x": { "guard": "pm", "match": ["-v a*b"] } } }', /infra\.x\.match の \* は、語の末尾にだけ書けます.*: -v a\*b$/],
    ['* だけの語', '{ "infra": { "x": { "guard": "pm", "match": ["x *"] } } }', /infra\.x\.match の \* は/],
    ['空の start', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": [] } } }', /infra\.x\.start は/],
    ['字でない start', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": [5] } } }', /infra\.x\.start は/],
    ['空白のある start の名', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x y"] } } }', /infra\.x\.start は/],
    ['口が 65535 を超える healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "http://127.0.0.1:65536/healthz" } } }', /infra\.x\.healthz は/],
    ['口が 0 の healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "http://127.0.0.1:0/healthz" } } }', /infra\.x\.healthz は/],
    ['口の無い healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "http://127.0.0.1/healthz" } } }', /infra\.x\.healthz は/],
    ['口の後に @ で host を替える healthz（review-7 の指摘 1）', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "http://127.0.0.1:8804@example.com/" } } }', /infra\.x\.healthz は/],
    ['object でない version', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "version": "v1" } } }', /infra\.x\.version は \{/],
    ['知らない欄のある version', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "version": { "container": "x", "docs": "https://d/", "folder": "/tmp" } } } }', /infra\.x\.version は \{/],
    ['owner/repo でない version.repo', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "version": { "container": "x", "docs": "https://d/", "repo": "/tmp" } } } }', /infra\.x\.version\.repo は/],
    ['start に無い version の container', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "version": { "container": "y", "docs": "https://d/" } } } }', /infra\.x\.version\.container の y は、同じ環境の start にありません/],
    ['https でない version の docs', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "version": { "container": "x", "docs": "http://d/" } } } }', /infra\.x\.version\.docs は https:\/\//],
    ['start の無い version', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "version": { "container": "x", "docs": "https://d/" } } } }', /infra\.x\.version は、start と一緒にだけ/],
    ['127.0.0.1 でない healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "http://x.box:8080/healthz" } } }', /infra\.x\.healthz は http:\/\/127\.0\.0\.1/],
    ['https の healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["x"], "healthz": "https://127.0.0.1:8804/healthz" } } }', /infra\.x\.healthz は/],
    ['start の無い healthz', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "healthz": "http://127.0.0.1:8804/healthz" } } }', /infra\.x\.healthz は、start と一緒にだけ/],
    ['object でない ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": ["y"] } } }', /infra\.x\.ready は \{/],
    ['start に無い ready の名', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "z": { "port": 1 } } } } }', /infra\.x\.ready の z は、同じ環境の start にありません/],
    ['start の最後の ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "x": { "port": 1 } } } } }', /infra\.x\.ready の x は start の最後/],
    ['知らない欄のある ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "y": { "port": 1, "second": 5 } } } } }', /infra\.x\.ready の y に知らない欄があります: second/],
    ['port の無い ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "y": {} } } } }', /infra\.x\.ready の y の port は/],
    ['port が 65535 を超える ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "y": { "port": 65536 } } } } }', /infra\.x\.ready の y の port は/],
    ['/ で始まらない ready の path', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "y": { "port": 1, "path": "health" } } } } }', /infra\.x\.ready の y の path は/],
    ['上限を超える ready の seconds', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "ready": { "y": { "port": 1, "seconds": 601 } } } } }', /infra\.x\.ready の y の seconds は 1〜600/],
    ['healthz の無い healthzSeconds', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "healthzSeconds": 5 } } }', /infra\.x\.healthzSeconds は、healthz と一緒にだけ/],
    ['整数でない healthzSeconds', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "start": ["y", "x"], "healthz": "http://127.0.0.1:1/", "healthzSeconds": 1.5 } } }', /infra\.x\.healthzSeconds は 1〜600/],
    ['start の無い ready', '{ "infra": { "x": { "guard": "tpm", "match": ["container start x"], "ready": {} } } }', /infra\.x\.ready は、start と一緒にだけ/],
  ])('%sなら TpmError', (_, text, message) => {
    const file = config(text);
    expect(() => readRolesConfig(file)).toThrow(TpmError);
    expect(() => readRolesConfig(file)).toThrow(message);
  });
});

describe('rolesConfigFile', () => {
  const project = (files: string[]): string => {
    const d = join(dir, `p${n++}`);
    mkdirSync(join(d, '.claude', 'roles'), { recursive: true });
    for (const f of files) writeFileSync(join(d, '.claude', 'roles', f), '{}');
    return d;
  };

  test.each([[[]], [['config.jsonc']]])('config.json が無ければ .claude/roles/config.jsonc（置いた物: %j）', (files) => {
    const d = project(files);
    expect(rolesConfigFile(d)).toBe(join(d, '.claude', 'roles', 'config.jsonc'));
  });

  test('config.json だけがあれば、名前を替える mv を言って止める', () => {
    const d = project(['config.json']);
    const dir = join(d, '.claude', 'roles');
    expect(() => rolesConfigFile(d)).toThrow(TpmError);
    expect(() => rolesConfigFile(d)).toThrow(`mv ${dir}/config.json ${dir}/config.jsonc`);
  });

  test('両方あれば、mv を出さずに config.json を消すよう言って止める', () => {
    const d = project(['config.json', 'config.jsonc']);
    expect(() => rolesConfigFile(d)).toThrow(TpmError);
    expect(() => rolesConfigFile(d)).toThrow(/両方あります。config\.json を消してください/);
    expect(() => rolesConfigFile(d)).not.toThrow(/mv /);
  });

  test('mv の path は shell の引用符で囲む（空白のある folder）', () => {
    const d = join(dir, `with space ${n++}`);
    mkdirSync(join(d, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(d, '.claude', 'roles', 'config.json'), '{}');
    expect(() => rolesConfigFile(d)).toThrow(`mv '${d}/.claude/roles/config.json' '${d}/.claude/roles/config.jsonc'`);
  });
});

/** project の folder を作り、folder の名前（'' は project 自身）→ 設定の中身（null なら file を置かない）を書く。 */
const tree = (configs: Record<string, object | null>): string => {
  const project = join(dir, `tree-${n++}`);
  for (const [name, body] of Object.entries(configs)) {
    mkdirSync(join(project, name, '.claude', 'roles'), { recursive: true });
    if (body !== null) writeFileSync(join(project, name, '.claude', 'roles', 'config.jsonc'), JSON.stringify(body));
  }
  return project;
};

/**
 * 直下の folder の設定を、組織の守りの層として重ねる（local-13 の段 5 から、直下の folder の infra は読まないので、合わせ方は層と project の folder 自身の間で試す）。
 * 層の頭は空の控え（tree の 'good'。org-infra.ts の readOrgLayer の控え → 今の組織の設定の順と同じ形）。
 */
const layered = (project: string, names: string[]): OrgLayer => {
  const sources = readConfigSources(project);
  return { project, notes: [], sources: ['good', ...names].map(name => sources.find(s => s.name === name)!) };
};
/** 層を重ねて合わせる（tree に 'good': {} と、層の folder を書いておく）。 */
const composeLayered = (project: string, names: string[]): ReturnType<typeof composeRolesConfig> => composeRolesConfig(project, undefined, layered(project, names));

describe('readConfigSources', () => {
  test('直下に設定のある folder が無ければ、project の folder の設定だけ', () => {
    const project = tree({ '': { tracker: 'jira' }, 'src': null });
    expect(readConfigSources(project).map(s => [s.name, s.exists, s.written])).toEqual([['', true, ['tracker']]]);
    expect(readConfigSources(tree({ '': null })).map(s => [s.name, s.exists, s.written])).toEqual([['', false, []]]);
  });

  test('直下の folder を名前の順に集める。設定の無い folder・. で始まる folder・node_modules・1 段より深い folder は見ない', () => {
    const project = tree({ '': null, 'web': { tracker: 'github' }, 'api': { tracker: 'jira' }, 'docs': null, '.hidden': { tracker: 'jira' }, 'node_modules': { tracker: 'jira' }, 'api/deep': { tracker: 'github' } });
    writeFileSync(join(project, 'file.txt'), '');
    expect(readConfigSources(project).map(s => [s.name, s.dir, s.exists])).toEqual([['', project, false], ['api', join(project, 'api'), true], ['web', join(project, 'web'), true]]);
  });

  test('folders を書けば、探さずに書いた folder だけを集める（深い folder も書ける。重なりと project 自身は除く）', () => {
    const body = { 'api': { tracker: 'jira' }, 'web': { tracker: 'github' }, 'api/deep': { tracker: 'github' } };
    expect(readConfigSources(tree({ '': { folders: ['web', 'api/deep', 'web', '.'] }, ...body })).map(s => s.name)).toEqual(['', 'web', 'api/deep']);
    expect(readConfigSources(tree({ '': { folders: [] }, ...body })).map(s => s.name)).toEqual(['']);
  });

  test('folders に、設定の無い folder を書いたら、読み飛ばして skipped に入れる（止めない。t-3sew）', () => {
    const project = tree({ '': { folders: ['docs', 'web'] }, 'docs': null, 'web': { tracker: 'github' } });
    expect(readConfigSources(project).map(s => s.name)).toEqual(['', 'web']);
    const config = composeRolesConfig(project);
    expect(config.skipped).toEqual([{ name: 'docs', file: `${project}/docs/.claude/roles/config.jsonc` }]);
    expect(config.folders).toEqual(['docs', 'web']);
    expect(skippedWarnings(config)).toEqual([`⚠ ${project}/.claude/roles/config.jsonc の folders に書いた docs に、設定がありません（${project}/docs/.claude/roles/config.jsonc）。宣言なしとして読み飛ばしています。設定を入れるか、folders から外してください`]);
    // folder そのものが無くても読み飛ばす（../four-keys を、repo を置く前に書いた時）。
    expect(composeRolesConfig(tree({ '': { folders: ['../nowhere'] } })).skipped.map(s => s.name)).toEqual(['../nowhere']);
    // folders の無い時（直下を探す）は、skipped も folders も無い。
    const scanned = composeRolesConfig(tree({ '': null, 'web': { tracker: 'github' } }));
    expect([scanned.skipped, scanned.folders]).toEqual([[], undefined]);
  });

  test('主の設定と、集める folder の設定が在って壊れている時は、今までどおり止める', () => {
    expect(() => readConfigSources(tree({ '': { folders: 'web' } }))).toThrow(/folders は、集める folder（この folder からの path）の配列/);
    expect(() => readConfigSources(tree({ '': { folders: ['web'], tracker: 'nope' } }))).toThrow(TpmError);
    expect(() => readConfigSources(tree({ '': { folders: ['web'] }, 'web': { tracker: 'nope' } }))).toThrow(/tracker/);
    const broken = tree({ '': { folders: ['web'] }, 'web': null });
    writeFileSync(join(broken, 'web', '.claude', 'roles', 'config.jsonc'), '{ "tracker": ');
    expect(() => readConfigSources(broken)).toThrow(TpmError);
    // 古い名前の config.json だけがある folder も、folders に書けば止める。
    const legacy = tree({ '': { folders: ['web'] }, 'web': null });
    writeFileSync(join(legacy, 'web', '.claude', 'roles', 'config.json'), '{}');
    expect(() => readConfigSources(legacy)).toThrow(/config.json は読みません/);
  });

  test('直下の folder の古い名前の config.json も、読まずに止める', () => {
    const project = tree({ '': null, 'web': null });
    writeFileSync(join(project, 'web', '.claude', 'roles', 'config.json'), '{}');
    expect(() => readConfigSources(project)).toThrow(/web\/\.claude\/roles\/config\.json は読みません/);
  });

  test('直下の folder の設定の誤りは、その file を名指して止まる', () => {
    const project = tree({ '': null, 'web': { tracker: 'linear' } });
    expect(() => readConfigSources(project)).toThrow(`${project}/web/.claude/roles/config.jsonc の tracker は`);
  });
});

describe('composeRolesConfig', () => {
  test('設定がどこにも無ければ既定（課題管理なし・herdr・環境の宣言なし）', () => {
    const config = composeRolesConfig(tree({ '': null }));
    expect(config).toMatchObject({ transport: 'herdr', trackers: { jira: [], github: [] }, infra: {}, mcp: {}, roles: {} });
    expect(describeTrackers(config.sources)).toBe('この folder＝無い');
  });

  test('課題管理は、道具ごとに宣言した設定を覚える（none は足さない）', () => {
    const config = composeRolesConfig(tree({ '': { tracker: 'none' }, 'api': { tracker: 'jira' }, 'skills': { tracker: 'jira' }, 'web': { tracker: 'github' }, 'x': {} }));
    expect(config.trackers.jira.map(s => s.name)).toEqual(['api', 'skills']);
    expect(config.trackers.github.map(s => s.name)).toEqual(['web']);
    expect(describeTrackers(config.sources)).toBe('この folder＝none・api＝jira・skills＝jira・web＝github・x＝none');
  });

  test('folders を書き、課題管理を宣言した設定が 1 つも無い時だけ、⚠ の 1 行を出す（Jira の clone を全て外した班。local-13 の段 5）', () => {
    const none = composeRolesConfig(tree({ '': { folders: ['web'] }, 'web': { tracker: 'none' } }));
    expect(trackerNote(none)).toEqual([`⚠ 課題管理を宣言した設定がありません（読んだ設定: この folder＝none・web＝none）。Jira の形の Key（ABC-12）の課題には記録を書きません。Jira に書くなら ${none.sources[0]!.file} に "tracker": "jira" を足してください`]);
    expect(trackerNote(composeRolesConfig(tree({ '': { folders: ['api'] }, 'api': { tracker: 'jira' } })))).toEqual([]);
    expect(trackerNote(composeRolesConfig(tree({ '': { folders: [], tracker: 'github' } })))).toEqual([]);
    // folders を書かない形（新しく使う 1 班）では出さない。
    expect(trackerNote(composeRolesConfig(tree({ '': {} })))).toEqual([]);
  });

  test('直下の folder の infra は読まない。読むのは組織の守りの層と project の folder 自身の設定だけ（local-13 の段 5）', () => {
    const project = tree({
      '': { infra: { mine: { guard: 'tpm', match: ['container stop mine'] } } },
      'a': { infra: { store: { guard: 'human-only', match: ['container rm store'] }, mine: { guard: 'human', match: ['container rm mine'] } } },
    });
    expect(composeRolesConfig(project).infra).toEqual({ mine: { guard: 'tpm', match: ['container stop mine'], from: ['この folder'] } });
    // 直下の folder は今までどおり集める（課題管理・skill-sets・mcp の server を読むため）。infra だけを読まない。
    expect(composeRolesConfig(project).sources.map(s => s.name)).toEqual(['', 'a']);
  });

  test('infra は環境の名前ごとに合わせる。同じ名前は match を足し、厳しい方の手続きにする', () => {
    const { infra } = composeLayered(tree({
      'good': {},
      'a': { infra: { store: { guard: 'free', match: ['container stop store'] }, org: { guard: 'human', match: ['aws '] } } },
      'b': { infra: { store: { guard: 'tpm', match: ['container stop store', '--name store'] } } },
      '': { infra: { store: { guard: 'free', match: ['container rm store'] }, mine: { guard: 'free', match: ['b '] } } },
    }), ['a', 'b']);
    expect(infra).toEqual({
      store: { guard: 'tpm', match: ['container stop store', '--name store', 'container rm store'], from: ['a', 'b', 'この folder'] },
      org: { guard: 'human', match: ['aws '], from: ['a'] },
      mine: { guard: 'free', match: ['b '], from: ['この folder'] },
    });
    expect(Object.entries(infra).map(([name, env]) => envLabel(name, env))).toEqual(['store（a・b・この folder の設定）', 'org（a の設定）', 'mine']);
  });

  test('start は読んだ順に足して重ねを除き、healthz は先に書いた物にする（t-cqm7）', () => {
    const { infra } = composeLayered(tree({
      'good': {},
      'a': { infra: { app: { guard: 'tpm', match: ['container start app-db', 'container start app'], start: ['app-db', 'app'] } } },
      'b': { infra: { app: { guard: 'tpm', match: ['container start app', 'container start app-cache'], start: ['app', 'app-cache'], healthz: 'http://127.0.0.1:8804/healthz' } } },
      '': { infra: { app: { guard: 'tpm', match: ['container start app'], start: ['app'], healthz: 'http://127.0.0.1:9999/healthz' }, plain: { guard: 'free', match: ['p '] } } },
    }), ['a', 'b']);
    expect(infra.app?.start).toEqual(['app-db', 'app', 'app-cache']);
    expect(infra.app?.healthz).toBe('http://127.0.0.1:8804/healthz');
    expect(infra.plain).toEqual({ guard: 'free', match: ['p '], from: ['この folder'] });
  });

  test('ready は名ごとに先に書いた物、healthzSeconds は採った healthz と同じ設定の物にする（t-gc23）', () => {
    const base = { guard: 'tpm', match: ['container start app'] };
    const { infra } = composeLayered(tree({
      'good': {},
      'a': { infra: { app: { ...base, start: ['db', 'app'], ready: { db: { port: 1 } }, healthz: 'http://127.0.0.1:1/' }, late: { ...base, start: ['db', 'app'] } } },
      '': { infra: { app: { ...base, start: ['db', 'es', 'app'], ready: { db: { port: 2 }, es: { port: 3 } }, healthz: 'http://127.0.0.1:2/', healthzSeconds: 5 }, late: { ...base, start: ['app'], healthz: 'http://127.0.0.1:2/', healthzSeconds: 5 } } },
    }), ['a']);
    expect(infra.app?.ready).toEqual({ db: { port: 1, seconds: 60 }, es: { port: 3, seconds: 60 } });
    expect(infra.app?.healthz).toBe('http://127.0.0.1:1/');
    expect(infra.app?.healthzSeconds).toBeUndefined();
    expect(infra.late?.healthzSeconds).toBe(5);
  });

  test('version は先に書いた物にし、project の folder 自身の設定の version は、その folder を repo に持たせる（t-cqm7）', () => {
    const app = { guard: 'tpm', match: ['container start app'], start: ['app'] };
    const project = tree({
      'good': {},
      'a': { infra: { app: { ...app, version: { container: 'app', docs: 'https://a.test/' } } } },
      'b': { infra: { app: { ...app, version: { container: 'app', docs: 'https://b.test/' } } } },
      '': { infra: { app, own: { ...app, match: ['container start own'], start: ['own'], version: { container: 'own', docs: 'https://own.test/' } } } },
    });
    const { infra } = composeLayered(project, ['a', 'b']);
    // 組織の層の version は git の repo の folder でないので repo を持たない。後で読む project の folder 自身が同じ環境の version を書けば、その folder を補う（下の org-adopt の試験）。
    expect(infra.app?.version).toEqual({ container: 'app', docs: 'https://a.test/' });
    expect(infra.own?.version).toEqual({ container: 'own', docs: 'https://own.test/', repo: project });
  });

  test('手続きの前の名 pm・pm-only は、今の名 human・human-only と同じに読む（前のバージョンの設定も読む。t-pdu8・local-78）', () => {
    const { infra } = composeLayered(tree({
      '': { infra: { a: { guard: 'pm', match: ['container stop a'] }, b: { guard: 'pm-only', match: ['container rm b'] }, castlist: { guard: 'tpm', match: ['container stop castlist'] } } },
      'good': {},
      'castlist': { infra: { castlist: { guard: 'pm-only', match: ['container rm castlist'] } } },
    }), ['castlist']);
    expect([infra.a?.guard, infra.b?.guard, infra.castlist?.guard]).toEqual(['human', 'human-only', 'human-only']);
  });

  test('HUMAN だけ（pm-only）は、いちばん厳しい手続きとして合わせる', () => {
    const { infra } = composeLayered(tree({
      '': { infra: { castlist: { guard: 'human', match: ['container stop castlist'] } } },
      'good': {},
      'castlist': { infra: { castlist: { guard: 'human-only', match: ['container rm castlist'] } } },
    }), ['castlist']);
    expect(infra.castlist?.guard).toBe('human-only');
  });

  test('連携とメンバーの既定は、project の folder の設定だけ（直下の folder の値は読まない）', () => {
    const config = composeRolesConfig(tree({
      '': { 'transport': 'file', 'software-engineer': { effort: 'high' } },
      'a': { 'transport': 'herdr', 'software-engineer': { model: 'claude-fable-5-2' }, 'folders': ['nope'] },
    }));
    expect(config.transport).toBe('file');
    expect(config.roles).toEqual({ 'software-engineer': { effort: 'high' } });
    expect(composeRolesConfig(tree({ '': null, 'a': { transport: 'file' } })).transport).toBe('herdr');
  });
});

describe('composeSkillSets', () => {
  test('集めた設定の skill-sets を、集めた順に足す（重なりは除く）', () => {
    const root = join(dir, 'root');
    for (const name of ['dependabot', 'extra']) mkdirSync(join(root, 'skill-sets', name, '.claude', 'skills'), { recursive: true });
    const project = tree({ '': { 'skill-sets': ['extra'] }, 'a': { 'skill-sets': ['dependabot', 'extra'] }, 'b': {} });
    expect(composeSkillSets(readConfigSources(project), root)).toEqual(['extra', 'dependabot']);
  });
});

describe('castlist-frame（castlist の frame に足す設定。HEXASCOPE-9）', () => {
  const links = { key: [{ url: 'http://127.0.0.1:8803/messages/tasks/{key}', label: { ja: 'メッセージの記録', en: 'Messages' } }] };

  test('書いた欄だけを読む。links は object で書き、castlist に渡す JSON の字にする', () => {
    const file = config(JSON.stringify({ 'castlist-frame': { 'glossary-url': 'http://127.0.0.1:8808', links, 'agent-docs-url': 'https://example.com/agents.json' } }));
    expect(readRolesConfig(file).castlistFrame).toEqual({ glossaryUrl: 'http://127.0.0.1:8808', links: JSON.stringify(links), agentDocsUrl: 'https://example.com/agents.json' });
    expect(readRolesConfig(config('{ "castlist-frame": { "glossary-url": "http://127.0.0.1:8808" } }')).castlistFrame).toEqual({ glossaryUrl: 'http://127.0.0.1:8808' });
  });

  test('書かなければ欄を持たない', () => {
    expect(readRolesConfig(config('{}'))).not.toHaveProperty('castlistFrame');
  });

  test.each([
    ['object でない', '"http://127.0.0.1:8808"'],
    ['知らない欄', '{ "glossary": "http://127.0.0.1:8808" }'],
    ['URL でない glossary-url', '{ "glossary-url": "127.0.0.1:8808" }'],
    ['空白のある agent-docs-url', '{ "agent-docs-url": "https://example.com/a b" }'],
    ['字で書いた links', '{ "links": "{}" }'],
    ['配列の links', '{ "links": [] }'],
  ])('形が違えば誤り（%s）', (_, value) => {
    const read = (): unknown => readRolesConfig(config(`{ "castlist-frame": ${value} }`));
    expect(read).toThrow(TpmError);
    expect(read).toThrow(/castlist-frame/);
  });

  test('project の folder の設定だけを使う（直下の folder の値は読まない）', () => {
    expect(composeRolesConfig(tree({ '': { 'castlist-frame': { 'glossary-url': 'http://127.0.0.1:8808' } }, 'a': { 'castlist-frame': { 'glossary-url': 'http://127.0.0.1:9999' } } })).castlistFrame).toEqual({ glossaryUrl: 'http://127.0.0.1:8808' });
    expect(composeRolesConfig(tree({ '': {}, 'a': { 'castlist-frame': { 'glossary-url': 'http://127.0.0.1:9999' } } }))).not.toHaveProperty('castlistFrame');
  });
});

describe('four-keys の欄（local-27 の段 B）', () => {
  test('URL の字だけの形は、URL を読み、送る環境は無し', () => {
    const c = readRolesConfig(config('{ "four-keys": "http://127.0.0.1:8807/" }'));
    expect(c.fourKeys).toBe('http://127.0.0.1:8807');
    expect(c.fourKeysEnvs).toBeUndefined();
  });

  test('{ url, envs } の形は、URL と送る環境の名を読む（重ねは 1 つ・空の並びも受ける）', () => {
    const c = readRolesConfig(config(JSON.stringify({ 'four-keys': { url: 'http://localhost:8807', envs: ['lightboard', 'heptascope', 'lightboard'] } })));
    expect(c.fourKeys).toBe('http://localhost:8807');
    expect(c.fourKeysEnvs).toEqual(['lightboard', 'heptascope']);
    expect(readRolesConfig(config(JSON.stringify({ 'four-keys': { url: 'http://127.0.0.1:8807', envs: [] } }))).fourKeysEnvs).toEqual([]);
    expect(readRolesConfig(config(JSON.stringify({ 'four-keys': { url: 'http://127.0.0.1:8807' } }))).fourKeysEnvs).toEqual([]);
  });

  test.each([
    ['外の URL', 'http://four-keys.box:8080', /four-keys は \{ "url"/],
    ['url の無い object', { envs: ['x'] }, /four-keys は \{ "url"/],
    ['知らない欄', { url: 'http://127.0.0.1:8807', envs: [], repos: [] }, /知らない欄: repos/],
    ['envs が字の並びでない', { url: 'http://127.0.0.1:8807', envs: 'lightboard' }, /envs は環境の名の字の並び/],
    ['envs に空の名', { url: 'http://127.0.0.1:8807', envs: [''] }, /envs は環境の名の字の並び/],
    ['並び', ['http://127.0.0.1:8807'], /four-keys は \{ "url"/],
  ] as const)('誤り: %s', (_, value, message) => {
    expect(() => readRolesConfig(config(JSON.stringify({ 'four-keys': value })))).toThrow(message);
  });

  test('合わせた設定は、project の folder 自身の欄だけを使う（直下の folder の欄は読まない）', () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-config-fk-')));
    mkdirSync(join(root, '.claude', 'roles'), { recursive: true });
    mkdirSync(join(root, 'repo', '.claude', 'roles'), { recursive: true });
    writeFileSync(rolesConfigFile(root), JSON.stringify({ 'four-keys': { url: 'http://127.0.0.1:8807', envs: ['heptascope'] } }));
    writeFileSync(rolesConfigFile(join(root, 'repo')), JSON.stringify({ 'four-keys': { url: 'http://127.0.0.1:9999', envs: ['lightboard'] } }));
    const c = composeRolesConfig(root);
    expect(c.fourKeys).toBe('http://127.0.0.1:8807');
    expect(c.fourKeysEnvs).toEqual(['heptascope']);
  });
});
