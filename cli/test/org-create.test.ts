// roster の入口で組織を組む（org-create.ts。AI-148）: 案を組む・書く・控えと記録の行・ぶつかり・断り・問いの流れ。
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, test } from 'vitest';
import { rawConfig, readRolesConfig, rolesConfigFile } from '../src/config.ts';
import { createContext } from '../src/context.ts';
import { findOrg, orgStateDir } from '../src/org.ts';
import { ORG_CHANGES, type InfraChange } from '../src/org-infra.ts';
import { DEFAULT_ORG_NAME, offerOrg, orgHint, orgPlanLines, planOrg, TEAM_HISTORY_FILE, writeOrg, type OrgPlan } from '../src/org-create.ts';
import { ORG_HISTORY } from '../src/org-adopt.ts';
import type { YesNo } from '../src/start-stopped.ts';

let home: string;
let parent: string;
let env: NodeJS.ProcessEnv;
const root = '/nowhere/roster';
const now = new Date('2027-01-02T12:00:00.000Z');

/** parent の下に folder を作り、text があれば設定を書く。 */
const folder = (name: string, text?: string): string => {
  const d = join(parent, name);
  mkdirSync(join(d, '.claude', 'roles'), { recursive: true });
  if (text !== undefined) writeFileSync(join(d, '.claude', 'roles', 'config.jsonc'), text);
  return d;
};
const opts = (extra: { name?: string } = {}) => ({ ...extra, root, env, home });
/** 断りの訳（断りでなければ undefined）。 */
const reasonOf = (plan: ReturnType<typeof planOrg>): string | undefined => plan?.kind === 'refuse' || plan?.kind === 'skip' ? plan.reason : undefined;
const made = (dir: string, extra: { name?: string } = {}): OrgPlan => {
  const plan = planOrg(dir, opts(extra));
  if (plan?.kind !== 'make') throw new Error(`案が組めない: ${JSON.stringify(plan)}`);
  return plan;
};

beforeEach(() => {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-create-')));
  home = join(scratch, 'home');
  parent = join(home, 'work');
  mkdirSync(parent, { recursive: true });
  env = { XDG_STATE_HOME: join(scratch, 'state') };
});

describe('planOrg: 案を組む', () => {
  test('設定の無い folder: 隣に engineering を作る案（castlist は既定）', () => {
    const team = folder('ai');
    const plan = made(team);
    expect(plan).toMatchObject({ team, org: join(parent, DEFAULT_ORG_NAME), name: 'engineering', linkOnly: false, teamText: undefined, teamCastlist: undefined, castlist: 'http://127.0.0.1:8802', directorBefore: undefined });
  });

  test('班の castlist を写し、班の設定の director があればその名', () => {
    const team = folder('ai', '{ "castlist": "http://127.0.0.1:9902", "director": "hq" }');
    expect(made(team)).toMatchObject({ org: join(parent, 'hq'), name: 'hq', teamCastlist: 'http://127.0.0.1:9902', castlist: 'http://127.0.0.1:9902', directorBefore: 'hq' });
  });

  test('--org-name の名が勝つ', () => {
    expect(made(folder('ai'), { name: 'org2' }).org).toBe(join(parent, 'org2'));
  });

  test('組織が見つかる folder・組織そのものでは案を出さない', () => {
    const org = folder('engineering', '{ "org": true }');
    const team = folder('ai', '{ "director": "engineering" }');
    expect(planOrg(team, opts())).toBeUndefined();
    expect(planOrg(org, opts())).toBeUndefined();
  });

  test('上の folder に組織が 2 つ以上あれば、名を選ばせる。--org-name で名指した組織には班をつなぐだけ', () => {
    // parent の直下に組織が 2 つあると findOrg は選ばないので、班からは見つからない。
    folder('engineering', '{ "org": true, "castlist": "http://127.0.0.1:9903" }');
    folder('other', '{ "org": true }');
    const team = folder('ai');
    expect(findOrg(team, home)).toBe(team);
    expect(reasonOf(planOrg(team, opts()))).toMatch(/組織が 2 つ（engineering・other）.*--org-name/);
    expect(made(team, { name: 'engineering' })).toMatchObject({ linkOnly: true, castlist: 'http://127.0.0.1:9903' });
  });

  test('空の folder は使ってよい・組織でない物が在れば断る', () => {
    mkdirSync(join(parent, 'engineering'));
    expect(made(folder('ai')).linkOnly).toBe(false);
    writeFileSync(join(parent, 'engineering', 'README'), 'x');
    const refused = planOrg(join(parent, 'ai'), opts());
    expect(refused).toMatchObject({ kind: 'refuse' });
    expect(refused?.kind === 'refuse' && refused.reason).toMatch(/組織でない物がもう使っている.*--org-name/);
  });

  test('home そのもの・home の外・roster の clone・読めない設定・使えない名は断る', () => {
    expect(planOrg(home, opts())?.kind).toBe('refuse');
    expect(reasonOf(planOrg(home, opts()))).toMatch(/home/);
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'roster-outside-')));
    expect(planOrg(outside, opts())?.kind).toBe('skip');
    expect(reasonOf(planOrg(outside, opts()))).toMatch(/home.*の外/);
    const clone = folder('roster');
    expect(reasonOf(planOrg(clone, { ...opts(), root: clone }))).toMatch(/clone です/);
    expect(reasonOf(planOrg(folder('roster/cli'), { ...opts(), root: clone }))).toMatch(/clone の中/);
    expect(reasonOf(planOrg(folder('bad', '{ "castlist": 1 }'), opts()))).toMatch(/読めない/);
    expect(reasonOf(planOrg(folder('ai'), opts({ name: '../x' })))).toMatch(/使えません/);
    expect(reasonOf(planOrg(folder('ai'), opts({ name: 'ai' })))).toMatch(/同じ/);
    expect(reasonOf(planOrg(folder('web', '{ "director": "hq" }'), opts({ name: 'org2' })))).toMatch(/director は "hq"/);
  });

  test('前の 1 班の状態の folder が在れば案に出す', () => {
    const team = folder('ai');
    mkdirSync(orgStateDir(team, env), { recursive: true });
    const plan = made(team);
    expect(plan.oldState).toBe(orgStateDir(team, env));
    expect(orgPlanLines(plan).join('\n')).toMatch(/引き継がない/);
  });
});

describe('writeOrg: 書く', () => {
  test('組織の設定を作り、班に director を足し、書く前の控えと記録の行を残す。findOrg が組織を見つける', () => {
    const text = '{\n  // 班の設定\n  "castlist": "http://127.0.0.1:8802",\n  "tracker": "none"\n}\n';
    const team = folder('ai', text);
    const plan = made(team);
    const lines = writeOrg(plan, { env, now, via: 'start' });
    const org = join(parent, 'engineering');
    expect(findOrg(team, home)).toBe(org);
    expect(readRolesConfig(rolesConfigFile(org))).toMatchObject({ org: true, castlist: 'http://127.0.0.1:8802' });
    // 班の設定: director を足し、ほかの欄とコメントは残す（castlist も残す）。
    const after = readFileSync(rolesConfigFile(team), 'utf8');
    expect(after).toContain('// 班の設定');
    expect(rawConfig(rolesConfigFile(team))).toEqual({ castlist: 'http://127.0.0.1:8802', tracker: 'none', director: 'engineering' });
    // 書く前の控え（組織の状態の folder の infra-history/）と記録の行。
    const state = orgStateDir(org, env);
    const [history] = readdirSync(join(state, ORG_HISTORY));
    expect(readFileSync(join(state, ORG_HISTORY, history!, TEAM_HISTORY_FILE), 'utf8')).toBe(text);
    expect(existsSync(join(state, ORG_HISTORY, history!, 'config.jsonc'))).toBe(true);
    const rows = readFileSync(join(state, ORG_CHANGES), 'utf8').trim().split('\n').map(l => JSON.parse(l) as InfraChange);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'org-create', org, from: team, history, at: now.toISOString() });
    expect(rows[0]!.detail.join('\n')).toMatch(/班の前の値: http:\/\/127\.0\.0\.1:8802/);
    expect(rows[0]!.detail.join('\n')).toMatch(/前の値: 無し/);
    expect(lines.join('\n')).toMatch(/戻す:/);
  });

  test('設定の無い班は file を作り、組織と同じ castlist も班に書く。戻し方は消すこと', () => {
    const team = folder('ai');
    const lines = writeOrg(made(team), { env, now, via: 'setup' });
    expect(rawConfig(rolesConfigFile(team))).toEqual({ director: 'engineering', castlist: 'http://127.0.0.1:8802' });
    expect(lines.join('\n')).toMatch(/班の前の値: 無し。組織と同じ値を書いた/);
    expect(lines.join('\n')).toMatch(/config\.jsonc を消す/);
  });

  test('書いた後も、組織の状態の folder の周りを組める（控えの無い間の org-create の行で止めない。review-1 の指摘 1）', () => {
    const team = folder('ai');
    writeOrg(made(team), { env, now, via: 'start' });
    const ctx = createContext({ ...env, HOME: home }, team);
    expect(ctx.project).toBe(join(parent, 'engineering'));
    expect(ctx.config.org).toBe(true);
    // 守りの行があるのに控えが無い形は、今までどおり止める。
    appendFileSync(join(orgStateDir(join(parent, 'engineering'), env), ORG_CHANGES), `${JSON.stringify({ at: now.toISOString(), by: 'tpm', role: 'tpm', kind: 'adopt', org: join(parent, 'engineering'), detail: [] })}\n`);
    expect(() => createContext({ ...env, HOME: home }, team)).toThrow(/控え/);
  });

  test('組織の設定が書けなければ、班の設定を書く前の字に戻す（組織も記録の行も残さない。review-3 の指摘 2）', () => {
    const text = '{ "castlist": "http://127.0.0.1:8802" }\n';
    const team = folder('ai', text);
    const plan = made(team);
    // 案を組んだ後に、組織の folder の所に file が置かれた（folder を作れない）。
    writeFileSync(join(parent, 'engineering'), 'x');
    expect(() => writeOrg(plan, { env, now, via: 'start' })).toThrow(/班の設定を書く前の字に戻した/);
    expect(readFileSync(rolesConfigFile(team), 'utf8')).toBe(text);
    expect(existsSync(join(plan.stateDir, ORG_CHANGES))).toBe(false);
    const bare = folder('web');
    const plan2 = made(bare, { name: 'hq' });
    writeFileSync(join(parent, 'hq'), 'x');
    expect(() => writeOrg(plan2, { env, now, via: 'start' })).toThrow(/戻した/);
    expect(existsSync(rolesConfigFile(bare))).toBe(false);
  });

  test('org の無い設定（authzdesk の形）のほかの欄は替えない', () => {
    const text = '{ "tracker": "none", "on-doc-mismatch": "report", "castlist": "http://127.0.0.1:8802" }\n';
    const team = folder('authzdesk', text);
    const before = rawConfig(rolesConfigFile(team));
    writeOrg(made(team), { env, now, via: 'start' });
    expect(rawConfig(rolesConfigFile(team))).toEqual({ ...before, director: 'engineering' });
  });

  test('隣が組織なら組織の設定は替えず、班だけにつなぐ', () => {
    const orgText = '{ "org": true, "castlist": "http://127.0.0.1:9903" }\n';
    folder('engineering', orgText);
    folder('other', '{ "org": true }');
    const team = folder('ai');
    writeOrg(made(team, { name: 'engineering' }), { env, now, via: 'start' });
    expect(readFileSync(rolesConfigFile(join(parent, 'engineering')), 'utf8')).toBe(orgText);
    expect(findOrg(team, home)).toBe(join(parent, 'engineering'));
  });
});

describe('offerOrg・orgHint: 問いの流れ', () => {
  const offer = async (dir: string, answer: YesNo) => {
    const said: string[] = [];
    const asked: string[] = [];
    const r = await offerOrg({ ...opts(), given: dir, via: 'start', now, ask: (p) => {
      asked.push(p);
      return Promise.resolve(answer);
    }, say: l => said.push(l) });
    return { r, said, asked };
  };

  test('y で書く', async () => {
    const yes = await offer(folder('ai'), 'yes');
    expect(yes.r).toBe('made');
    expect(yes.asked).toHaveLength(1);
    expect(existsSync(rolesConfigFile(join(parent, 'engineering')))).toBe(true);
  });

  test('N では何も書かずに手順の URL を出す・Ctrl-C は abort', async () => {
    const team = folder('web');
    const no = await offer(team, 'no');
    expect(no.r).toBe('declined');
    expect(existsSync(join(parent, 'engineering'))).toBe(false);
    expect(existsSync(rolesConfigFile(team))).toBe(false);
    expect(no.said.at(-1)).toMatch(/何も書いていません.*getting-started\/#組織を組む/);
    expect((await offer(team, 'abort')).r).toBe('abort');
  });

  test('組めない所は聞かずに断る・組織が在れば何もしない', async () => {
    const outside = realpathSync(mkdtempSync(join(tmpdir(), 'roster-outside-')));
    const skipped = await offer(outside, 'yes');
    expect(skipped).toMatchObject({ r: 'none', asked: [] });
    expect(skipped.said[0]).toMatch(/組織を組む案を出しません/);
    mkdirSync(join(parent, 'engineering', 'x'), { recursive: true });
    const refused = await offer(folder('web'), 'yes');
    expect(refused).toMatchObject({ r: 'refused', asked: [] });
    rmSync(join(parent, 'engineering'), { recursive: true });
    folder('engineering', '{ "org": true }');
    expect((await offer(folder('ai', '{ "director": "engineering" }'), 'yes')).r).toBe('none');
  });

  test('orgHint は組める所だけ 1 行', () => {
    const hint = orgHint(folder('ai'), opts());
    expect(hint).toHaveLength(1);
    expect(hint[0]).toMatch(/端末で roster start/);
    expect(orgHint(home, opts())).toEqual([]);
  });
});
