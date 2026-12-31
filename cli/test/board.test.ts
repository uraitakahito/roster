// 画面のサーバーの表（board.ts）と、それを作る 1 行（setup.ts の boardRun）と、設定の board の欄（t-5f7p の P1）。
// 段 7 の今の行（lightboard。P3 で入れ替えた）の動きは setup.test.ts の試験が見る。
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { BOARD, BOARDS, homeNotUp, homeUp, type Board } from '../src/board.ts';
import { boardNotes, boardRun } from '../src/commands/setup.ts';
import { readRolesConfig, type BoardSettings } from '../src/config.ts';
import type { Context } from '../src/context.ts';
import { carryRun, LIGHTBOARD_RETIRED, LIGHTBOARD_RETIRED_MOUNTS } from '../src/upgrade-steps.ts';

const repo = join(import.meta.dirname, '..', '..');

/** 版の file だけを写した root。 */
function fakeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-board-root-')));
  copyFileSync(join(repo, '.lightboard-version'), join(root, '.lightboard-version'));
  return root;
}

const NOW = new Date('2026-12-24T01:02:03.456Z');
const ctxWith = (board?: BoardSettings, more: Partial<Context['config']> = {}, project = '/w/ai'): Pick<Context, 'root' | 'now' | 'config' | 'project'> =>
  ({ root: fakeRoot(), now: () => NOW, project, config: { ...(board === undefined ? {} : { board }), ...more } as Context['config'] });

/** 1 行の -e の値（名 → 値）。 */
const envs = (argv: string[]): Record<string, string> => {
  const out: Record<string, string> = {};
  argv.forEach((w, i) => {
    if (argv[i - 1] !== '-e') return;
    const at = w.indexOf('=');
    out[w.slice(0, at)] = w.slice(at + 1);
  });
  return out;
};

const ALL = { 'exchanges-since': '2026-11-28T08:21:46Z', 'four-keys-url': 'http://four-keys.box:8080', 'actions-stopwatch-url': 'http://actions-stopwatch.box:8809' };
const SET: BoardSettings = { exchangesSince: '2026-11-28T08:21:46Z', fourKeysUrl: 'http://four-keys.box:8080', actionsStopwatchUrl: 'http://actions-stopwatch.box:8809' };

describe('画面のサーバーの表', () => {
  test('今の行は lightboard（t-5f7p の P3 で callboard から入れ替えた。8803 番を引き継ぐ）', () => {
    expect(BOARD).toBe(BOARDS.lightboard);
    expect(BOARDS.lightboard.port).toBe('8803');
  });
});

describe('入口の確かめ', () => {
  const home = (states: Record<string, string>): string => JSON.stringify({ services: Object.entries(states).map(([id, state]) => ({ id, status: { state, ...(state === 'up' ? { version: '1.0.0' } : {}) } })) });
  const UP = { 'castlist': 'up', 'artifact-shelf': 'up', 'message-records': 'up' };

  test('lightboard: /api/home の必ず要る 3 つが全て up で通る（任意の actions-stopwatch は unset・down でも通す）', () => {
    const pass = BOARDS.lightboard.entrance.pass;
    expect(BOARDS.lightboard.entrance.path).toBe('/api/home');
    expect(pass({ status: 200, body: home({ ...UP, 'actions-stopwatch': 'up' }) })).toBe(true);
    expect(pass({ status: 200, body: home({ ...UP, 'actions-stopwatch': 'unset' }) })).toBe(true);
    expect(pass({ status: 200, body: home({ ...UP, 'actions-stopwatch': 'down' }) })).toBe(true);
    expect(pass({ status: 500, body: home(UP) })).toBe(false);
  });

  test('lightboard: 必ず要る 1 つが落ち、任意の物が通る時は止める（数で数えない。review-1 の指摘 4）', () => {
    expect(homeUp(home({ ...UP, 'message-records': 'down', 'actions-stopwatch': 'up' }))).toBe(false);
    expect(homeUp(home({ 'castlist': 'up', 'message-records': 'up', 'actions-stopwatch': 'up', 'four-keys': 'up' }))).toBe(false);
  });

  test('lightboard: 上流が 4 つの答え（1.17.0）も、four-keys の入った 5 つの答え（1.16.1 まで）も、four-keys を見ずに通す（AI-114）', () => {
    expect(homeUp(home({ ...UP, 'actions-stopwatch': 'up' }))).toBe(true);
    expect(homeUp(home({ ...UP, 'four-keys': 'down', 'actions-stopwatch': 'up' }))).toBe(true);
  });

  test('lightboard: メッセージの記録の置き場は id message-records だけを見る（前の id pagetray は AI-110 の片付けで外した）', () => {
    const rest = { 'castlist': 'up', 'artifact-shelf': 'up' };
    expect(homeNotUp(home({ ...rest, 'message-records': 'down' }))).toEqual(['message-records（down）']);
    expect(homeNotUp(home({ ...rest, pagetray: 'up' }))).toEqual(['message-records（無い）']);
  });

  test('lightboard: 通らない時の行の字に、up でない上流を出す（必ず要る物でない上流は出さない）', () => {
    const detail = (BOARDS.lightboard as Board).entrance.detail;
    expect(detail?.({ status: 200, body: home({ 'castlist': 'up', 'artifact-shelf': 'down', 'four-keys': 'down' }) })).toBe('up でない: artifact-shelf（down）・message-records（無い）');
    expect(detail?.({ status: 200, body: '<canvas></canvas>' })).toBe('答えが /api/home の形でない');
    expect(detail?.({ status: 503, body: '' })).toBeUndefined();
    expect(homeNotUp(home(UP))).toEqual([]);
    const hint = (BOARDS.lightboard as Board).entrance.hint;
    expect(hint?.({ status: 404, body: '' })).toContain('8803 番を lightboard でない物');
    expect(hint?.({ status: 200, body: home({ ...UP, 'message-records': 'down' }) })).toBeUndefined();
  });

  test.each([
    ['JSON でない', '<canvas></canvas>'],
    ['services が無い', '{}'],
    ['services が配列でない', '{"services":{}}'],
    ['null', 'null'],
  ])('lightboard: 答えの形が違えば止める（%s）', (_, body) => {
    expect(homeUp(body)).toBe(false);
  });
});

describe('画面のサーバーを作る 1 行', () => {
  test('lightboard: 名と頭を替え、設定の値を渡す（four-keys-url は渡さない。運用の docs の lightboard の起こす行と同じ値）', () => {
    const argv = boardRun(ctxWith(SET), BOARDS.lightboard);
    expect(argv.slice(0, 11)).toEqual(['container', 'run', '-d', '--name', 'lightboard', '-p', '127.0.0.1:8803:8080', '-m', '200M', '-c', '1']);
    expect(envs(argv)).toEqual({
      LIGHTBOARD_CASTLIST_URL: 'http://castlist.box:8080',
      LIGHTBOARD_ARTIFACT_SHELF_URL: 'http://artifact-shelf.box:8080',
      LIGHTBOARD_MESSAGE_RECORDS_URL: 'http://message-records.box:8080',
      LIGHTBOARD_ACTIONS_STOPWATCH_URL: 'http://actions-stopwatch.box:8809',
      LIGHTBOARD_STOPWATCH_VIEW_LINK_URL: 'http://127.0.0.1:8820',
      LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL: 'http://127.0.0.1:8821',
      LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL: 'http://127.0.0.1:8822',
      LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL: 'http://127.0.0.1:8823',
      LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL: 'http://127.0.0.1:8824',
      LIGHTBOARD_EXCHANGES_SINCE: '2026-11-28T08:21:46Z',
    });
    expect(argv.at(-1)).toMatch(/^ghcr\.io\/uraitakahito\/lightboard:v[^@]+@sha256:[0-9a-f]{64}$/);
  });

  test('lightboard: 組織の段の上に立つ project は、設定の欄 director か、org が真の project 自身の名を渡す。どちらも無ければ渡さない（lightboard 1.13.0。t-pdu8）', () => {
    expect(envs(boardRun(ctxWith(SET, { director: 'engineering' }), BOARDS.lightboard)).LIGHTBOARD_DIRECTOR_PROJECT).toBe('engineering');
    expect(envs(boardRun(ctxWith(SET, { org: true }, '/w/engineering'), BOARDS.lightboard)).LIGHTBOARD_DIRECTOR_PROJECT).toBe('engineering');
    expect(envs(boardRun(ctxWith(SET, { director: 'hq', org: true }, '/w/engineering'), BOARDS.lightboard)).LIGHTBOARD_DIRECTOR_PROJECT).toBe('hq');
    expect(envs(boardRun(ctxWith(SET, { org: false }), BOARDS.lightboard))).not.toHaveProperty('LIGHTBOARD_DIRECTOR_PROJECT');
  });

  test('lightboard: 設定に無い任意の聞く先は渡さない（stopwatch-view・four-keys-view・token-usage-view・local-issues-view・machine-metrics-view の link の頭は、設定に依らずいつも渡す）', () => {
    const e = envs(boardRun(ctxWith({}), BOARDS.lightboard));
    expect(e).not.toHaveProperty('LIGHTBOARD_ACTIONS_STOPWATCH_URL');
    expect(e.LIGHTBOARD_STOPWATCH_VIEW_LINK_URL).toBe('http://127.0.0.1:8820');
    expect(e.LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL).toBe('http://127.0.0.1:8821');
    expect(e.LIGHTBOARD_TOKEN_USAGE_VIEW_LINK_URL).toBe('http://127.0.0.1:8822');
    expect(e.LIGHTBOARD_LOCAL_ISSUES_VIEW_LINK_URL).toBe('http://127.0.0.1:8823');
    expect(e.LIGHTBOARD_MACHINE_METRICS_VIEW_LINK_URL).toBe('http://127.0.0.1:8824');
    expect(e.LIGHTBOARD_EXCHANGES_SINCE).toBe('2026-12-24T01:02:03Z');
  });
});

describe('設定の board の古い欄 four-keys-url（AI-114）', () => {
  test('読んで受けるが、lightboard には渡さない（lightboard 1.17.0 は LIGHTBOARD_FOUR_KEYS_URL を読まない）', () => {
    const e = envs(boardRun(ctxWith({ fourKeysUrl: 'http://four-keys.box:8080' }), BOARDS.lightboard));
    expect(e).not.toHaveProperty('LIGHTBOARD_FOUR_KEYS_URL');
    expect(e.LIGHTBOARD_FOUR_KEYS_VIEW_LINK_URL).toBe('http://127.0.0.1:8821');
  });

  test('欄が在る時だけ、段 7 の行に古い欄の注を 1 行出す', () => {
    expect(boardNotes({ board: { fourKeysUrl: 'http://four-keys.box:8080' } })).toEqual(['設定の board の four-keys-url は古い欄（lightboard 1.17.0 から渡さない。Four Keys の画面は four-keys-view に移した）。設定から消してよい']);
    expect(boardNotes({ board: { actionsStopwatchUrl: 'http://actions-stopwatch.box:8809' } })).toEqual([]);
    expect(boardNotes({})).toEqual([]);
  });
});

describe('GitHub の mark の folder（t-c53r）', () => {
  /** 置き場の folder（`file` なら、中に mark の file も置く）。 */
  const folder = (file = true): string => {
    const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'roster-board-mark-'))), 'lightboard-assets');
    mkdirSync(dir);
    if (file) writeFileSync(join(dir, 'github-mark.svg'), '<svg/>');
    return dir;
  };
  const note = (dir: string): string => `設定の board の github-mark-dir の folder（${dir}）か、その中の github-mark.svg が無いので、GitHub の mark を渡さない（現況の紋の看板は描かない）。folder を作って github-mark.svg を置き、画面のサーバーを作り直すと渡す`;
  const MOUNT = '/etc/lightboard-assets';

  test('folder と中の github-mark.svg が在れば、読むだけで mount し、中の file の path を渡す（image の前に）', () => {
    const dir = folder();
    const argv = boardRun(ctxWith({ githubMarkDir: dir }), BOARDS.lightboard);
    const at = argv.indexOf('-v');
    expect(argv.slice(at, at + 2)).toEqual(['-v', `${dir}:${MOUNT}:ro`]);
    expect(at).toBeLessThan(argv.length - 1);
    expect(envs(argv).LIGHTBOARD_GITHUB_MARK_FILE).toBe(`${MOUNT}/github-mark.svg`);
    expect(boardNotes({ board: { githubMarkDir: dir } })).toEqual([]);
  });

  test('欄が無ければ、mount も -e も足さず、注も出さない', () => {
    const argv = boardRun(ctxWith({}), BOARDS.lightboard);
    expect(argv).not.toContain('-v');
    expect(envs(argv)).not.toHaveProperty('LIGHTBOARD_GITHUB_MARK_FILE');
    expect(boardNotes({ board: {} })).toEqual([]);
  });

  test('欄は在るが folder が無い・file を指す・中に github-mark.svg が無い時は、mount と -e を足さず、注を 1 行出す（無い folder の -v で container ごと起きなくしない）', () => {
    const gone = join(folder(), 'missing');
    const file = join(folder(), 'github-mark.svg');
    const empty = folder(false);
    for (const dir of [gone, file, empty]) {
      const argv = boardRun(ctxWith({ githubMarkDir: dir }), BOARDS.lightboard);
      expect(argv).not.toContain('-v');
      expect(envs(argv)).not.toHaveProperty('LIGHTBOARD_GITHUB_MARK_FILE');
      expect(boardNotes({ board: { githubMarkDir: dir } })).toEqual([note(dir)]);
    }
  });

  test('版上げの作り直しの 1 行にも mount が残る（今の container の同じ行き先の mount は 2 つにしない。local-62）', () => {
    const dir = folder();
    const run = boardRun(ctxWith({ githubMarkDir: dir }), BOARDS.lightboard);
    const image = run.at(-1) ?? '';
    const mounts = [{ destination: MOUNT, value: `/old/marks:${MOUNT}:ro` }];
    const { argv } = carryRun(run, image, { name: 'lightboard', reference: 'old', version: 'v1.27.0', env: ['LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z'], imageEnv: [], mounts }, [], LIGHTBOARD_RETIRED, LIGHTBOARD_RETIRED_MOUNTS);
    expect(argv).toContain(`${dir}:${MOUNT}:ro`);
    expect(argv.filter(w => w === '-v')).toHaveLength(1);
    expect(envs(argv).LIGHTBOARD_GITHUB_MARK_FILE).toBe(`${MOUNT}/github-mark.svg`);
    expect(envs(argv).LIGHTBOARD_EXCHANGES_SINCE).toBe('2026-11-28T08:21:46Z');
  });

  test('渡した後に folder を消して版を上げても、今の container の -e と mount は写らない（mount の無い path を渡さない。review-17 の指摘 1・local-62）', () => {
    const run = boardRun(ctxWith({ githubMarkDir: join(folder(), 'missing') }), BOARDS.lightboard);
    const before = ['LIGHTBOARD_EXCHANGES_SINCE=2026-11-28T08:21:46Z', `LIGHTBOARD_GITHUB_MARK_FILE=${MOUNT}/github-mark.svg`];
    const mounts = [{ destination: MOUNT, value: `/gone/marks:${MOUNT}:ro` }];
    const { argv, unmounted } = carryRun(run, run.at(-1) ?? '', { name: 'lightboard', reference: 'old', version: 'v1.27.0', env: before, imageEnv: [], mounts }, [], LIGHTBOARD_RETIRED, LIGHTBOARD_RETIRED_MOUNTS);
    expect(unmounted).toBe(false);
    expect(argv).not.toContain('-v');
    expect(envs(argv)).not.toHaveProperty('LIGHTBOARD_GITHUB_MARK_FILE');
  });
});

describe('設定の board の欄', () => {
  const read = (value: unknown) => {
    const dir = mkdtempSync(join(tmpdir(), 'roster-board-config-'));
    const file = join(dir, 'config.jsonc');
    writeFileSync(file, JSON.stringify({ board: value }));
    return () => readRolesConfig(file);
  };

  test('書いた欄だけを読む', () => {
    expect(read(ALL)().board).toEqual(SET);
    expect(read({ 'exchanges-since': '2026-11-28T08:21:46Z' })().board).toEqual({ exchangesSince: '2026-11-28T08:21:46Z' });
    expect(read({})().board).toEqual({});
    expect(read({ 'github-mark-dir': '/Users/me/.local/state/roster/lightboard-assets' })().board).toEqual({ githubMarkDir: '/Users/me/.local/state/roster/lightboard-assets' });
  });

  test('暦の端と口の端は通す（閏年の 2 月 29 日・23:59:59・口 1 と 65535）', () => {
    expect(read({ 'exchanges-since': '2028-02-29T00:00:00Z' })().board).toEqual({ exchangesSince: '2028-02-29T00:00:00Z' });
    expect(read({ 'exchanges-since': '2026-12-31T23:59:59Z' })().board).toEqual({ exchangesSince: '2026-12-31T23:59:59Z' });
    expect(read({ 'four-keys-url': 'http://four-keys.box:1', 'actions-stopwatch-url': 'http://actions-stopwatch.box:65535' })().board)
      .toEqual({ fourKeysUrl: 'http://four-keys.box:1', actionsStopwatchUrl: 'http://actions-stopwatch.box:65535' });
  });

  test('書かなければ欄が無い', () => {
    const dir = mkdtempSync(join(tmpdir(), 'roster-board-config-'));
    writeFileSync(join(dir, 'config.jsonc'), '{}');
    expect(readRolesConfig(join(dir, 'config.jsonc')).board).toBeUndefined();
  });

  test.each([
    ['object でない', 'x', /board は/],
    ['知らない欄', { 'four-keys': 'http://four-keys.box:8080' }, /知らない欄: four-keys/],
    ['時刻にミリ秒', { 'exchanges-since': '2026-11-28T08:21:46.000Z' }, /exchanges-since/],
    ['時刻が UTC でない', { 'exchanges-since': '2026-11-28T08:21:46+09:00' }, /exchanges-since/],
    ['host の 127.0.0.1（container の中からは届かない）', { 'four-keys-url': 'http://127.0.0.1:8807' }, /four-keys-url は http:\/\/<名>\.box/],
    ['終わりの /', { 'actions-stopwatch-url': 'http://actions-stopwatch.box:8809/' }, /actions-stopwatch-url/],
    ['平年の 2 月 29 日', { 'exchanges-since': '2026-02-29T00:00:00Z' }, /exchanges-since/],
    ['24 時', { 'exchanges-since': '2026-12-24T24:00:00Z' }, /exchanges-since/],
    ['60 秒', { 'exchanges-since': '2026-12-24T23:59:60Z' }, /exchanges-since/],
    ['口を省く', { 'four-keys-url': 'http://four-keys.box' }, /four-keys-url/],
    ['口が 0', { 'four-keys-url': 'http://four-keys.box:0' }, /four-keys-url/],
    ['口が 65536', { 'actions-stopwatch-url': 'http://actions-stopwatch.box:65536' }, /actions-stopwatch-url/],
    ['mark の folder が相対', { 'github-mark-dir': 'lightboard-assets' }, /github-mark-dir は \/ で始まる/],
    ['mark の folder に ~', { 'github-mark-dir': '~/.local/state/roster/lightboard-assets' }, /github-mark-dir/],
    ['mark の folder に :（-v の区切り）', { 'github-mark-dir': '/a:/b' }, /github-mark-dir/],
    ['mark の folder が字でない', { 'github-mark-dir': 1 }, /github-mark-dir/],
    ['mark の folder が / だけ', { 'github-mark-dir': '/' }, /github-mark-dir/],
    ['mark の folder に .. の段', { 'github-mark-dir': '/Users/me/../other' }, /github-mark-dir/],
    ['mark の folder の後ろに空白', { 'github-mark-dir': '/Users/me/assets ' }, /github-mark-dir/],
  ])('形が違えば止める（%s）', (_, value, message) => {
    expect(read(value)).toThrow(message);
  });
});
