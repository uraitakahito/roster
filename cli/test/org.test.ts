// 組織の見つけ方（org.ts）と、組織の状態の folder（t-wr54 の PR 3）。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { createContext } from '../src/context.ts';
import { findOrg, orgStateDir, subordinateTeams } from '../src/org.ts';

/** 一時の home の下に、folder ごとの設定を書く（設定の無い folder は作るだけ）。 */
function tree(configs: Record<string, Record<string, unknown> | undefined>): string {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-')));
  for (const [path, config] of Object.entries(configs)) {
    mkdirSync(join(home, path), { recursive: true });
    if (config === undefined) continue;
    mkdirSync(join(home, path, '.claude', 'roles'), { recursive: true });
    writeFileSync(join(home, path, '.claude', 'roles', 'config.jsonc'), JSON.stringify({ transport: 'file', ...config }));
  }
  return home;
}

describe('findOrg', () => {
  // ~/projects の形: engineering が組織、ai と web-capture がその下。ai/roster は repo（自分の設定はあるが org も director も無い）。
  const home = tree({
    'projects': {},
    'projects/engineering': { org: true },
    'projects/ai': { director: 'engineering' },
    'projects/ai/roster': {},
    'projects/ai/docs': undefined,
    'projects/web-capture': { director: 'engineering' },
    'projects/hello-rust': undefined,
    'solo': {},
  });
  const p = (path: string): string => join(home, path);

  test.each([
    { name: '自分の設定の org が真', from: 'projects/engineering', org: 'projects/engineering' },
    { name: '設定の director の欄が名指す兄弟', from: 'projects/ai', org: 'projects/engineering' },
    { name: '直下にちょうど 1 つ（~/projects で打った）', from: 'projects', org: 'projects/engineering' },
    { name: '設定の無い folder（ai の下の docs）から上へたどる（上の ai の director から engineering）', from: 'projects/ai/docs', org: 'projects/engineering' },
    { name: '設定が在り、org も director も無い folder（push の設定だけを持つ repo の ai/roster）も、上へたどる（上の ai の director から engineering）', from: 'projects/ai/roster', org: 'projects/engineering' },
    { name: '設定の無い folder からも上へたどる', from: 'projects/hello-rust', org: 'projects/engineering' },
    { name: '見つからなければ、打った folder が組織（Director の無い設定）', from: 'solo', org: 'solo' },
  ])('$name', ({ from, org }) => {
    expect(findOrg(p(from), home)).toBe(p(org));
  });

  test('home の外の folder は上へたどらない（その folder と、director の兄弟と、直下だけを見る）', () => {
    const outside = tree({ 'a/b': {} });
    expect(findOrg(join(outside, 'a', 'b'), home)).toBe(join(outside, 'a', 'b'));
  });

  test('直下に org が 2 つ在れば、どれとも決めない', () => {
    const two = tree({ 'x': {}, 'x/o1': { org: true }, 'x/o2': { org: true } });
    expect(findOrg(join(two, 'x'), two)).toBe(join(two, 'x'));
  });
});

describe('subordinateTeams', () => {
  test('組織の隣の folder のうち、設定の欄 director が組織を名指す物を名の順に並べる（深さ 1 だけ。AI-151）', () => {
    const home = tree({
      'projects/engineering': { org: true },
      'projects/web-capture': { director: 'engineering' },
      'projects/ai': { director: 'engineering' },
      'projects/ai/roster': { director: 'engineering' },
      'projects/other': { director: 'sales' },
      'projects/plain': {},
      'projects/none': undefined,
      'projects/.hidden': { director: 'engineering' },
      'projects/node_modules': { director: 'engineering' },
      'projects/broken': undefined,
    });
    mkdirSync(join(home, 'projects', 'broken', '.claude', 'roles'), { recursive: true });
    writeFileSync(join(home, 'projects', 'broken', '.claude', 'roles', 'config.jsonc'), '{ director: ');
    expect(subordinateTeams(join(home, 'projects', 'engineering'))).toEqual(['ai', 'web-capture']);
  });

  test('班が無ければ空', () => {
    const home = tree({ 'projects/engineering': { org: true }, 'projects/ai': {} });
    expect(subordinateTeams(join(home, 'projects', 'engineering'))).toEqual([]);
  });
});

describe('組織の状態の folder', () => {
  test('名は組織の project の path 全体から作り、頭に org- を付ける。$ROSTER_STATE があればそれ', () => {
    expect(orgStateDir('/Users/me/projects/engineering', { XDG_STATE_HOME: '/s' })).toBe('/s/roster/org--Users-me-projects-engineering');
    const given = realpathSync(mkdtempSync(join(tmpdir(), 'roster-org-state-')));
    expect(orgStateDir('/w', { ROSTER_STATE: given, XDG_STATE_HOME: '/s' })).toBe(given);
    expect(() => orgStateDir('/w', { ROSTER_STATE: join(given, 'gone') })).toThrow(/がありません/);
  });

  test('$ROSTER_STATE の無い周り（HUMAN の terminal）は、打った folder から組織を探し、その状態の folder と組織の設定を使う', () => {
    const home = tree({ engineering: { org: true }, ai: { director: 'engineering' } });
    const env = { XDG_STATE_HOME: join(home, 'state') };
    const fromAi = createContext(env, join(home, 'ai'));
    expect(fromAi.state.dir).toBe(orgStateDir(join(home, 'engineering'), env));
    expect(fromAi.project).toBe(join(home, 'engineering'));
    expect(fromAi.config.org).toBe(true);
    // $ROSTER_PROJECT を渡した周り（行の無いメンバーなど）は、その班の設定を読み、状態は組織の物。
    const member = createContext({ ...env, ROSTER_PROJECT: join(home, 'ai') }, home);
    expect(member.state.dir).toBe(fromAi.state.dir);
    expect(member.project).toBe(join(home, 'ai'));
    expect(member.config.director).toBe('engineering');
  });
});
