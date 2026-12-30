// 設定の heavy の欄（scripts・shared-ports）と、撮りの口の読み（t-mjns の段 1 の PR 2）。
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseHeavy, repoScripts, sharedPorts } from '../src/heavy-config.ts';
import { localPorts } from '../src/heavy-shot.ts';

const temp = (): string => realpathSync(mkdtempSync(join(tmpdir(), 'roster-heavy-config-')));
const put = (dir: string, body: unknown): void => {
  mkdirSync(join(dir, '.claude', 'roles'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'roles', 'config.jsonc'), JSON.stringify(body));
};

describe('parseHeavy', () => {
  test('欄が無ければ空。書いた欄を読み、重ねを除く', () => {
    expect(parseHeavy('{}', 'x')).toEqual({ scripts: [], sharedPorts: [] });
    expect(parseHeavy('{ "heavy": { "scripts": ["ci/a.sh", "ci/a.sh"], "shared-ports": [8801, 7080, 8801] } }', 'x')).toEqual({ scripts: ['ci/a.sh'], sharedPorts: [8801, 7080] });
  });

  test.each([
    ['{ "heavy": [] }', 'の形にしてください'],
    ['{ "heavy": { "port": [1] } }', '知らない欄: port'],
    ['{ "heavy": { "scripts": ["/abs.sh"] } }', 'scripts は'],
    ['{ "heavy": { "scripts": ["../up.sh"] } }', 'scripts は'],
    ['{ "heavy": { "shared-ports": [0] } }', 'shared-ports は'],
    ['{ "heavy": { "shared-ports": ["8801"] } }', 'shared-ports は'],
  ])('%s は断る', (text, message) => expect(() => parseHeavy(text, 'x')).toThrow(message));
});

describe('読む folder', () => {
  test('script は worktree の根の設定、口は組織の project（director の欄が名指す兄弟）の設定から読む', () => {
    const root = temp();
    put(join(root, 'engineering'), { org: true, heavy: { 'shared-ports': [8801] } });
    put(join(root, 'ai'), { director: 'engineering', heavy: { 'shared-ports': [9999] } });
    put(join(root, 'ai', 'repo'), { heavy: { scripts: ['ci/gen.sh'] } });
    expect(sharedPorts(join(root, 'ai'))).toEqual([8801]);
    expect(repoScripts(join(root, 'ai', 'repo'))).toEqual(['ci/gen.sh']);
    expect(repoScripts(join(root, 'none'))).toEqual([]);
  });
});

describe('localPorts', () => {
  test('旗の値の中・userinfo・ほかの loopback の URL も読む（review-7 の指摘 2）', () => {
    expect(localPorts(['--app=http://localhost:8801/', 'http://u:p@127.0.0.1:8802/', 'http://127.0.0.2:8803/', 'http://0.0.0.0:8804/', 'http://[::ffff:127.0.0.1]:8805/', 'http://127.1:8806/', 'http://LOCALHOST.:8807/'])).toEqual([8801, 8802, 8803, 8804, 8805, 8806, 8807]);
    expect(localPorts(['http://128.0.0.1:8801/', 'http://[::ffff:10.0.0.1]:8801/', '--x=file:///a', 'not a url'])).toEqual([]);
  });

  test('手元の URL の口（書かなければ 80・443）。ほかの host・file:// は無い', () => {
    expect(localPorts(['--screenshot=/a.png', 'http://127.0.0.1:8801/x', 'http://localhost/', 'https://[::1]/a', 'https://example.com:8801/', 'file:///a.html', 'http://127.0.0.1.evil:8801/'])).toEqual([8801, 80, 443]);
  });
});
