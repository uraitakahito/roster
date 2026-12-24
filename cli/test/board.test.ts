// 画面のサーバーの表（board.ts）と、それを作る 1 行（setup.ts の boardRun）と、設定の board の欄（t-5f7p の P1）。
// 段 7 の今の行（lightboard。P3 で入れ替えた）の動きは setup.test.ts の試験が見る。ここでは、戻す 7 日の間に残す callboard の行も見る。
import { copyFileSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { BOARD, BOARDS, homeNotUp, homeUp, type Board } from '../src/board.ts';
import { boardRun } from '../src/commands/setup.ts';
import { readRolesConfig, type BoardSettings } from '../src/config.ts';
import type { Context } from '../src/context.ts';

const repo = join(import.meta.dirname, '..', '..');

/** 版の file だけを写した root。 */
function fakeRoot(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'roster-board-root-')));
  for (const name of ['callboard', 'lightboard']) copyFileSync(join(repo, `.${name}-version`), join(root, `.${name}-version`));
  return root;
}

const NOW = new Date('2026-12-24T01:02:03.456Z');
const ctxWith = (board?: BoardSettings): Pick<Context, 'root' | 'now' | 'config'> =>
  ({ root: fakeRoot(), now: () => NOW, config: { ...(board === undefined ? {} : { board }) } as Context['config'] });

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
    expect(BOARDS.callboard.port).toBe('8803');
    expect(BOARDS.lightboard.port).toBe('8803');
  });
});

describe('入口の確かめ', () => {
  const page = (n: number): string => '<p>つながっています</p>'.repeat(n);
  test('callboard: 入口の HTML の「つながっています」が 3 つ以上で通る', () => {
    const pass = BOARDS.callboard.entrance.pass;
    expect(BOARDS.callboard.entrance.path).toBe('/');
    expect(pass({ status: 200, body: page(3) })).toBe(true);
    expect(pass({ status: 200, body: page(2) })).toBe(false);
    expect(pass({ status: 503, body: page(3) })).toBe(false);
  });

  const home = (states: Record<string, string>): string => JSON.stringify({ services: Object.entries(states).map(([id, state]) => ({ id, status: { state, ...(state === 'up' ? { version: '1.0.0' } : {}) } })) });
  const UP = { 'castlist': 'up', 'artifact-shelf': 'up', 'pagetray': 'up' };

  test('lightboard: /api/home の必ず要る 3 つがみな up で通る（任意の 2 つは unset・down でも通す）', () => {
    const pass = BOARDS.lightboard.entrance.pass;
    expect(BOARDS.lightboard.entrance.path).toBe('/api/home');
    expect(pass({ status: 200, body: home({ ...UP, 'four-keys': 'up', 'actions-stopwatch': 'up' }) })).toBe(true);
    expect(pass({ status: 200, body: home({ ...UP, 'four-keys': 'unset', 'actions-stopwatch': 'down' }) })).toBe(true);
    expect(pass({ status: 500, body: home(UP) })).toBe(false);
  });

  test('lightboard: 必ず要る 1 つが落ち、任意の 2 つが通る時は止める（数で数えない。review-1 の指摘 4）', () => {
    expect(homeUp(home({ ...UP, 'pagetray': 'down', 'four-keys': 'up', 'actions-stopwatch': 'up' }))).toBe(false);
    expect(homeUp(home({ 'castlist': 'up', 'pagetray': 'up', 'four-keys': 'up', 'actions-stopwatch': 'up' }))).toBe(false);
  });

  test('lightboard: 通らない時の行の字に、up でない上流を出す（任意の 2 つは出さない）', () => {
    const detail = (BOARDS.lightboard as Board).entrance.detail;
    expect(detail?.({ status: 200, body: home({ 'castlist': 'up', 'artifact-shelf': 'down', 'four-keys': 'down' }) })).toBe('up でない: artifact-shelf（down）・pagetray（無い）');
    expect(detail?.({ status: 200, body: '<canvas></canvas>' })).toBe('答えが /api/home の形でない');
    expect(detail?.({ status: 503, body: '' })).toBeUndefined();
    expect(homeNotUp(home(UP))).toEqual([]);
    const hint = (BOARDS.lightboard as Board).entrance.hint;
    expect(hint?.({ status: 404, body: '' })).toContain('8803 番を lightboard でない物');
    expect(hint?.({ status: 200, body: home({ ...UP, pagetray: 'down' }) })).toBeUndefined();
  });

  test('callboard: 入口が 2 節ともつながっていて「届きません」が無ければ、分ける前の callboard と案内する（AI-59 の review-11）', () => {
    const hint = (BOARDS.callboard as Board).entrance.hint;
    expect(hint?.({ status: 200, body: page(2) })).toContain('CALLBOARD_ARTIFACT_SHELF_URL が無い');
    expect(hint?.({ status: 200, body: `${page(2)}<p>届きません</p>` })).toBeUndefined();
    expect(hint?.({ status: 200, body: page(1) })).toBeUndefined();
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
  test('callboard: 設定が無ければ、今までどおり（返事の先は作る時刻・任意の聞く先は渡さない）', () => {
    const argv = boardRun(ctxWith(), BOARDS.callboard);
    expect(argv.slice(0, 11)).toEqual(['container', 'run', '-d', '--name', 'callboard', '-p', '127.0.0.1:8803:8080', '-m', '200M', '-c', '1']);
    expect(envs(argv)).toEqual({
      CALLBOARD_CASTLIST_URL: 'http://castlist.box:8080',
      CALLBOARD_ARTIFACT_SHELF_URL: 'http://artifact-shelf.box:8080',
      CALLBOARD_PAGETRAY_URL: 'http://pagetray.box:8080',
      CALLBOARD_EXCHANGES_SINCE: '2026-12-24T01:02:03Z',
    });
    expect(argv.at(-1)).toMatch(/^ghcr\.io\/uraitakahito\/callboard:v[^@]+@sha256:[0-9a-f]{64}$/);
  });

  test('callboard: 設定の返事の先の時刻を渡し、任意の聞く先は書いてあっても渡さない（入口を数で数えるため）', () => {
    expect(envs(boardRun(ctxWith(SET), BOARDS.callboard))).toEqual({
      CALLBOARD_CASTLIST_URL: 'http://castlist.box:8080',
      CALLBOARD_ARTIFACT_SHELF_URL: 'http://artifact-shelf.box:8080',
      CALLBOARD_PAGETRAY_URL: 'http://pagetray.box:8080',
      CALLBOARD_EXCHANGES_SINCE: '2026-11-28T08:21:46Z',
    });
  });

  test('lightboard: 名と頭を替え、設定の値をみな渡す（運用の docs の lightboard の起こす行と同じ値）', () => {
    const argv = boardRun(ctxWith(SET), BOARDS.lightboard);
    expect(argv.slice(0, 11)).toEqual(['container', 'run', '-d', '--name', 'lightboard', '-p', '127.0.0.1:8803:8080', '-m', '200M', '-c', '1']);
    expect(envs(argv)).toEqual({
      LIGHTBOARD_CASTLIST_URL: 'http://castlist.box:8080',
      LIGHTBOARD_ARTIFACT_SHELF_URL: 'http://artifact-shelf.box:8080',
      LIGHTBOARD_PAGETRAY_URL: 'http://pagetray.box:8080',
      LIGHTBOARD_FOUR_KEYS_URL: 'http://four-keys.box:8080',
      LIGHTBOARD_ACTIONS_STOPWATCH_URL: 'http://actions-stopwatch.box:8809',
      LIGHTBOARD_EXCHANGES_SINCE: '2026-11-28T08:21:46Z',
    });
    expect(argv.at(-1)).toMatch(/^ghcr\.io\/uraitakahito\/lightboard:v[^@]+@sha256:[0-9a-f]{64}$/);
  });

  test('lightboard: 設定に無い任意の聞く先は渡さない', () => {
    const e = envs(boardRun(ctxWith({ fourKeysUrl: 'http://four-keys.box:8080' }), BOARDS.lightboard));
    expect(e.LIGHTBOARD_FOUR_KEYS_URL).toBe('http://four-keys.box:8080');
    expect(e).not.toHaveProperty('LIGHTBOARD_ACTIONS_STOPWATCH_URL');
    expect(e.LIGHTBOARD_EXCHANGES_SINCE).toBe('2026-12-24T01:02:03Z');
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
  ])('形が違えば止める（%s）', (_, value, message) => {
    expect(read(value)).toThrow(message);
  });
});
