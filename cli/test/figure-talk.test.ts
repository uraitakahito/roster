// 関わりの図（やりとり・状態）の下書きの読みと、SVG の整えの試験（t-vrqa）。寸法の検査は figure-chrome.test.ts。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { figureDraft, figureNudge } from '../src/commands/figure.ts';
import { TITLE_LEFTOVER } from '../src/figure/check.ts';
import { viewBoxOf } from '../src/figure/fit.ts';
import { meaningDiff, readDrafted } from '../src/figure/kinds.ts';
import { finishStates, prepareTalk } from '../src/figure/talk-svg.ts';
import { finished, rawSvg, STATES, TALK } from './figure-talk-fixture.ts';
import { world } from './helpers.ts';

/** 箱の title の字。 */
const titles = (svg: string): string[] => [...svg.matchAll(/<title>([^<]*)<\/title>/g)].map(m => m[1] ?? '');

describe('やりとりの下書き', () => {
  test('相手・線・注・区切りを、書いた順に上から並べた JSON にする', () => {
    const d = readDrafted(TALK);
    expect(d.summary).toBe('相手 3・線 3・区切り 1');
    expect(d.json).toMatchObject({
      diagram_type: 'sequence',
      meta: { title: '頼みと判定', output: 'x.html', drafted: true },
      participants: [{ id: 'se', label: '課題のメンバー' }, { id: 'st', label: 'レビュー' }, { id: 'prog', label: 'TPM' }],
      messages: [{ from: 'se', to: 'st', note: '居なければ起こす。居れば頼みをじかに送り、済むまで待つ' }, { from: 'st', to: 'se', variant: 'dashed' }, { from: 'se', to: 'prog', variant: 'security' }],
      segments: [{ label: '受けない時だけ' }],
    });
    const { messages, segments } = d.json as unknown as { messages: { y: number }[], segments: { from: number, to: number }[] };
    const ys = messages.map(m => m.y);
    // 2 行に折れる注の下は、その分空ける。区切りは、中の線だけを囲む。
    expect(ys[1]! - ys[0]!).toBeGreaterThan(44 + 13);
    expect(segments[0]!.from).toBeGreaterThan(ys[1]!);
    expect(segments[0]!.from).toBeLessThan(ys[2]!);
    expect(segments[0]!.to).toBeGreaterThan(ys[2]!);
  });

  const party = (n: number, name = 'あ'): string => ['種類: やりとり', '題: t', ...Array.from({ length: n }, (_, i) => `相手 a${i}: ${name} | 今`), '線 a0 -> a1: x'].join('\n');

  test.each<[string, string, string]>([
    ['知らない相手', TALK.replace('st -> se', 'st -> pm'), '8 行: 線が知らない相手「pm」を指す'],
    ['自分への線', TALK.replace('st -> se', 'st -> st'), '8 行: 自分への線は描けない（その前の線の注に書く）'],
    ['無い役', TALK.replace('| 戻り', '| 返事'), '8 行: 線の役「返事」は 戻り・非同期・誤り のどれか'],
    ['無い色', TALK.replace('レビュー | 今', 'レビュー | 始'), '4 行: やりとりの色「始」は '],
    ['線の無い注', TALK.replace('区切り: 受けない', '注: あ\n注: い\n区切り: 受けない'), '10 行: 注は 1 つの線に 1 つ'],
    ['離れた注', `${TALK}\n注: あ`, '12 行: 注は、線の行のすぐ下に書く'],
    ['閉じない区切り', TALK.replace('\n区切り終わり', ''), '9 行: 区切りに「区切り終わり」が無い'],
    ['開いていない区切り', `${TALK}\n区切り終わり`, '12 行: 区切り終わりに、対になる「区切り:」が無い'],
    ['相手が 7 つ', party(7), '9 行: 相手は 6 つまで（今は 7。減らすか、2 枚に分ける）'],
    ['長い名', party(6, 'あいうえおか'), '3 行: 相手「a0」の名「あいうえおか」が長い（相手が 6 つの時は、全角で 5 字まで）'],
    ['長い線の字', TALK.replace('判定 |', `${'あ'.repeat(23)} |`), '」が長い（「st」と「se」の間は、全角で 22 字まで。長い説明は注に移す）'],
    ['相手が 1 つ', '種類: やりとり\n題: t\n相手 a: x | 今', '相手の行が 2 つ要る'],
    ['知らない頭の語', `${TALK}\n道: a -> b`, '12 行: 頭の語「道」は、やりとりでは 題・相手・線・注・区切り・区切り終わり のどれか'],
  ])('断る: %s', (_name, text, why) => {
    expect(() => readDrafted(text)).toThrow(why);
  });

  test('書き違いはみな行の順に並べる。書き違えた相手を指す線に「知らない相手」を重ねない', () => {
    const text = TALK.replace('上げる | 誤り', ' | 誤り').replace('相手 st: レビュー', '相手 st:');
    expect(() => readDrafted(text)).toThrow(/4 行: 相手「st」の名が空[\s\S]*10 行: 線の字が空/);
    expect(() => readDrafted(text)).not.toThrow(/知らない相手/);
  });
});

describe('状態の下書き', () => {
  test('状態・道・線を JSON にする', () => {
    const d = readDrafted(STATES);
    expect(d.summary).toBe('状態 4・線 3');
    expect(d.json).toMatchObject({
      diagram_type: 'lifecycle',
      meta: { title: '行の状態', drafted: true },
      mainPath: ['none', 'pending', 'done'],
      states: [{ id: 'none', type: 'start' }, { id: 'pending', type: 'waiting', sublabel: 'pending' }, { id: 'done', type: 'success' }, { id: 'gone', type: 'failure' }],
      transitions: [{ id: 't1', from: 'none', to: 'pending', label: '先に置く' }, { id: 't2' }, { id: 't3', to: 'gone' }],
    });
  });

  test.each<[string, string, string]>([
    ['道が無い', STATES.replace('道: none -> pending -> done\n', ''), '道の行が無い（道: <始めの状態> -> … -> <終わりの状態>）'],
    ['道が 1 つ', STATES.replace('none -> pending -> done', 'none'), '3 行: 道の行は「道: '],
    ['道の知らない状態', STATES.replace('-> done\n', '-> end\n'), '3 行: 道が知らない状態「end」を指す'],
    ['道に同じ状態が 2 度', STATES.replace('-> done\n', '-> none\n'), '3 行: 道に「none」が 2 度ある（戻りは線の行にだけ書く）'],
    ['道に線が無い', STATES.replace('線 pending -> done: 書けた\n', ''), '3 行: 道の「pending -> done」に、線の行が無い'],
    ['線に役', `${STATES} | 戻り`, '10 行: 状態の線に役は書けない（字だけ）'],
    ['欄が足りない', STATES.replace('行が無い | | 始', '行が無い | 始'), '4 行: 状態の欄が 2 つ'],
  ])('断る: %s', (_name, text, why) => {
    expect(() => readDrafted(text)).toThrow(why);
  });
});

describe('関わりの図の SVG を整える', () => {
  // Archify を上げて部品の印や class の名が変わると、ここが落ちる（talk-svg.ts と tidy.ts の型を直す）。
  test.each([
    ['talk', ['data-node-context="Sequence participant"', ' · Sequence participant</title>', 'class="a-dashed"', 'class="a-security"', 'data-graph-role="message-note-background"', 'data-graph-role="segment-label"']],
    ['states', ['data-node-context="Lifecycle state"', ' · Lifecycle state</title>', 'data-lifecycle-initial-marker', 'style="fill: #', 'a-emphasis', 'data-graph-role="automatic-crossover-underlay"', 'data-node-kind="success"', 'data-node-kind="waiting"', 'data-node-kind="failure"']],
  ] as const)('%s の生の SVG に、整える側が探す印がみな在る', (type, marks) => {
    const raw = rawSvg(type);
    expect(marks.filter(m => !raw.includes(m))).toEqual([]);
  });

  test.each(['talk', 'states'] as const)('%s: 箱の title に足された英語が、整えた後は残らない', (type) => {
    expect(titles(rawSvg(type)).some(t => TITLE_LEFTOVER.test(t))).toBe(true);
    expect(titles(finished(type)).filter(t => TITLE_LEFTOVER.test(t))).toEqual([]);
    expect(finished(type)).not.toContain('data-node-context');
  });

  test('状態の補いに書いた「30 s」「compressed」を、英語の残りに数えない', () => {
    expect(['行が無い · 30 s', '未 · compressed'].filter(t => TITLE_LEFTOVER.test(t))).toEqual([]);
  });

  test('線の字の地は、線の矢じり（上へ 4.9）に掛からない', () => {
    const { messages } = readDrafted(TALK).json as unknown as { messages: { y: number }[] };
    const masks = [...finished('talk').matchAll(/data-composition-points="[^"]*"[^>]*><g data-detail="context"><rect [^>]*>/g)].map(([m]) => Number(/ y="([0-9.]+)"/.exec(m)?.[1]) + Number(/ height="([0-9.]+)"/.exec(m)?.[1]));
    expect(masks).toHaveLength(messages.length);
    for (const [i, bottom] of masks.entries()) expect(messages[i]!.y - bottom).toBeGreaterThan(4.9);
  });

  test('誤りの線と矢じりは赤で塗る', () => {
    const svg = finished('talk');
    expect(svg).toContain('path.a-security{stroke:var(--ng)');
    expect(svg).toContain('marker .m-security{fill:var(--ng)');
  });

  test('入れ子の区切りは、枠と名を内へ寄せる。並んだ区切りは寄せない', () => {
    const text = [...TALK.split('\n').slice(0, 5), '区切り: 外', '線 se -> st: a', '区切り: 内', '線 st -> se: b', '区切り終わり', '区切り終わり', '区切り: 次', '線 se -> st: c', '区切り終わり'].join('\n');
    const frame = (i: number): string => `<rect x="40" y="1" width="600" height="9" data-composition-frame-kind="segment" data-composition-frame-id="${i}"/><g data-segment-id="${i}"><text x="50" y="1">x</text></g>`;
    const svg = prepareTalk(`<svg viewBox="0 0 760 480">${frame(0)}${frame(1)}${frame(2)}</svg>`, readDrafted(text).json);
    expect([...svg.matchAll(/<rect x="(\d+)" y="1" width="(\d+)"/g)].map(m => [m[1], m[2]])).toEqual([['40', '600'], ['48', '584'], ['40', '600']]);
    expect([...svg.matchAll(/<text x="(\d+)"/g)].map(m => m[1])).toEqual(['50', '58', '50']);
  });

  test('状態: 縦の線に掛かる線の字は、同じ側へ離す。掛からない字は動かさない', () => {
    const label = (x: number): string => `<path data-edge-id="t1" data-composition-points="100,50;100,150"/><g data-edge-label="字" data-edge-id="t1"><rect x="${x}" y="90" width="40" height="12"/><text x="${x + 20}" y="100">字</text></g>`;
    const xs = (svg: string): number[] => [...finishStates(svg).matchAll(/ x="([0-9.]+)"/g)].map(m => Number(m[1]));
    expect(xs(label(62))).toEqual([54, 74]);
    expect(xs(label(98))).toEqual([106, 126]);
    expect(xs(label(20))).toEqual([20, 40]);
  });

  test('やりとりは上下の余白を切る。状態の始まりの印に、直に書かれた色は残らない', () => {
    const [, top = 0, , height = 0] = viewBoxOf(finished('talk'));
    // 区切りの下の端 334 の 24 下で、3 本の縦の線も止まる（Archify の絵では 415 まで続き、下が空く）。
    expect([top, top + height]).toEqual([56, 374]);
    expect([...finished('talk').matchAll(/<path d="M ([0-9.]+) [0-9.]+ L \1 ([0-9.]+)" class="a-default"[^>]*stroke-dasharray/g)].map(m => m[2])).toEqual(['358', '358', '358']);
    expect(/data-lifecycle-initial-marker[\s\S]*?<\/g>/.exec(finished('states'))?.[0]).not.toContain('style=');
  });
});

describe('関わりの図の命令', () => {
  test.each([['やりとり', TALK, '相手 3・線 3・区切り 1'], ['状態', STATES, '状態 4・線 3']])('%s: draft が JSON を書き、意味の違いを見分け、nudge は位置の欄が無いと断る', (_name, text, summary) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-figure-talk-')));
    const file = join(dir, 'a.draft');
    writeFileSync(file, text);
    const ctx = world().tpm;
    expect(figureDraft(ctx, file).join('\n')).toContain(summary);
    const json = readFileSync(join(dir, 'a.json'), 'utf8');
    expect(meaningDiff(readDrafted(text), JSON.parse(json) as never)).toEqual([]);
    const changed = json.replace(/判定"|書けた"/, 'うそ"');
    expect(meaningDiff(readDrafted(text), JSON.parse(changed) as never).join('\n')).toContain('うそ');
    expect(() => figureNudge(ctx, file, { list: true })).toThrow('この種類に位置の欄は無い');
  });
});
