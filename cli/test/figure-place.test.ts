// 置き場所の図の下書きの読み・箱の並べ・線の位置直しの試験（t-vrqa）。寸法の検査は figure-chrome.test.ts。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { figureDraft, figureNudge } from '../src/commands/figure.ts';
import { TITLE_LEFTOVER } from '../src/figure/check.ts';
import { fitFigure } from '../src/figure/fit.ts';
import { meaningDiff, readDrafted } from '../src/figure/kinds.ts';
import { finishedPlaces, PLACES, RAW_PLACES } from './figure-place-fixture.ts';
import { world } from './helpers.ts';

interface Placed {
  components: { id: string, pos: [number, number], size: [number, number] }[]
  connections: { id: string, via?: [number, number][], labelAt?: [number, number], fromSide?: string }[]
}
const placed = (text: string): Placed => readDrafted(text).json as unknown as Placed;
const at = (text: string): Record<string, [number, number]> => Object.fromEntries(placed(text).components.map(c => [c.id, c.pos]));

/** 囲みを n つ横に並べた下書き。 */
const regions = (n: number): string => ['種類: 置き場所', '題: t', ...Array.from({ length: n }, (_, i) => `囲み r${i}: あ\n箱 r${i}.a: い | | 今`)].join('\n');

describe('置き場所の下書き', () => {
  test('囲みを書いた順に左から、箱を書いた順に上から並べた JSON にする', () => {
    const d = readDrafted(PLACES);
    expect(d.summary).toBe('囲み 2・箱 5・線 4');
    expect(d.json).toMatchObject({
      diagram_type: 'architecture',
      meta: { title: '命令と置き場', output: 'x.html', drafted: true, viewBox: [600, 378] },
      components: [{ id: 'mac_seat', type: 'external', label: 'メンバー' }, { id: 'mac_cli', type: 'backend', sublabel: 'roster' }, { id: 'mac_state', type: 'database' }, { id: 'ctr_shelf' }, { id: 'ctr_nats', type: 'cloud' }],
      boundaries: [{ kind: 'region', label: '手元', wraps: ['mac_seat', 'mac_cli', 'mac_state'] }, { label: 'container', wraps: ['ctr_shelf', 'ctr_nats'] }],
      connections: [{ from: 'mac_seat', to: 'mac_cli', label: '打つ' }, { to: 'ctr_shelf' }, { to: 'ctr_nats' }, { to: 'mac_state' }],
    });
    expect(at(PLACES)).toEqual({ mac_seat: [40, 56], mac_cli: [40, 170], mac_state: [40, 284], ctr_shelf: [380, 56], ctr_nats: [380, 170] });
    expect(readDrafted(PLACES).json).toEqual(d.json);
  });

  test('@列,段 で書いた場所に置き、場所の無い箱は左の列の空いた段へ詰める', () => {
    const text = PLACES.replace('roster | 新', 'roster | 新 | @0,0').replace('state | 良', 'state | 良 | @1,0');
    expect(at(text)).toMatchObject({ mac_cli: [40, 56], mac_seat: [40, 170], mac_state: [310, 56], ctr_shelf: [580, 56] });
  });

  test('1 つの箱から隣の囲みへ出る線は幹を 1 本にし、間に箱が在る線は外の側を通す', () => {
    const [, shelf, nats, state] = placed(PLACES).connections;
    expect(shelf?.via?.map(p => p[1])).toEqual([197, 83]);
    expect(nats?.via).toBeUndefined();
    expect(state).toMatchObject({ fromSide: 'left', via: [[22, 83], [22, 311]] });
  });

  test('1 つの箱に集まる線は、集まる箱の手前で 1 本になる', () => {
    const text = [...regions(2).split('\n'), '箱 r0.b: う | | 今', '線 r0.a -> r1.a: え', '線 r0.b -> r1.a: お'].join('\n');
    const [a, b] = placed(text).connections;
    expect(a?.via).toBeUndefined();
    const xs = b?.via?.map(p => p[0]) ?? [];
    expect(new Set(xs).size).toBe(1);
    // 幹は、右の囲みの枠線（箱の 14 左）の手前。
    expect(xs[0]).toBeGreaterThan(40 + 180 + 80);
    expect(xs[0]).toBeLessThan(380 - 14);
  });

  test.each<[string, string, string]>([
    ['知らない囲み', PLACES.replace('箱 ctr.nats', '箱 k.nats').replace('\n線 mac.cli -> ctr.nats: 送る', ''), '9 行: 箱が知らない囲み「k」を指す（囲みの行を先に書く）'],
    ['囲みの id が 2 度', PLACES.replace('囲み ctr', '囲み mac'), '4 行: 囲みの id「mac」を 2 度書いた'],
    ['箱の id に囲みが無い', PLACES.replace('箱 mac.state', '箱 state'), '7 行: 箱の id「state」は「<囲み>.<箱>」'],
    ['箱の id が 2 度', PLACES.replace('箱 mac.state', '箱 mac.cli'), '7 行: 箱の id「mac.cli」を 2 度書いた'],
    ['無い色', PLACES.replace('roster | 新', 'roster | 青'), '6 行: 箱の色「青」は '],
    ['欄が足りない', PLACES.replace('メンバー | | 今', 'メンバー | 今'), '5 行: 箱の欄が 2 つ'],
    ['場所の形', PLACES.replace('roster | 新', 'roster | 新 | 0,1'), '6 行: 箱の場所「0,1」は「@列,段」'],
    ['同じ場所', PLACES.replace('メンバー | | 今', 'メンバー | | 今 | @0,0').replace('roster | 新', 'roster | 新 | @0,0'), '6 行: 箱「mac.cli」の場所 @0,0 は、箱「mac.seat」と同じ'],
    ['箱の無い囲み', `${PLACES}\n囲み gh: GitHub`, '14 行: 囲み「gh」に箱が無い（箱 gh.<箱>: …）'],
    ['囲みが無い', '種類: 置き場所\n題: t', '囲みの行が無い（囲み <id>: <名>）'],
    ['知らない箱への線', PLACES.replace('-> ctr.nats', '-> ctr.q'), '12 行: 線が知らない箱「ctr.q」を指す'],
    ['自分への線', PLACES.replace('-> ctr.nats', '-> mac.cli'), '12 行: 自分への線は描けない'],
    ['行き来の 2 本線', `${PLACES}\n線 ctr.nats -> mac.cli: 渡す`, '14 行: 箱「ctr.nats」と「mac.cli」の間の線が 2 本ある（12 行）'],
    ['長い名', PLACES.replace('命令 | roster', `${'あ'.repeat(13)} | roster`), 'が箱に入らない（全角で 12 字まで）'],
    ['長い補い', PLACES.replace('| roster |', `| ${'あ'.repeat(17)} |`), 'が箱に入らない（全角で 16 字まで）'],
    ['長い線の字', PLACES.replace(': 送る', ': あいうえおかきくけこさしすせそ'), '12 行: 線の字「あいうえおかきくけこさしすせそ」が長い（「mac.cli」と「ctr.nats」の間は、全角で '],
    ['縦の線の長い字', PLACES.replace(': 打つ', ': あいうえおかきくけこさし'), '10 行: 線の字「あいうえおかきくけこさし」が長い'],
    ['囲みが 4 つ', regions(4), '囲みが 4 つある。囲みを 3 つまでに減らすか、2 枚に分ける'],
    ['列が 4 つ', `${regions(3)}\n箱 r2.b: う | | 今 | @1,0`, '横に 4 列になる（囲みの中の列も数える）。3 列までに減らすか、2 枚に分ける'],
    ['知らない頭の語', `${PLACES}\n帯: x`, '14 行: 頭の語「帯」は、置き場所では 題・囲み・箱・線 のどれか'],
  ])('断る: %s', (_name, text, why) => {
    expect(() => readDrafted(text)).toThrow(why);
  });

  test('書き違いはみな行の順に並べる。書き違えた囲み・箱を指す行に「知らない…」を重ねない', () => {
    const text = PLACES.replace('囲み ctr: container', '囲み ctr:').replace('箱 mac.cli: 命令', '箱 mac.cli:');
    expect(() => readDrafted(text)).toThrow(/4 行: 囲み「ctr」の名が空[\s\S]*6 行: 箱「mac.cli」の名が空/);
    expect(() => readDrafted(text)).not.toThrow(/知らない/);
  });
});

describe('置き場所の図を描く', () => {
  test('描く幅は、下書きから作った図だけ命令の決めた物を使う（JSON を直に書いた図は、今までどおり落とす）', () => {
    const { json } = readDrafted(PLACES);
    expect(fitFigure(json, 1).meta).toMatchObject({ viewBox: [600, 378] });
    expect(fitFigure({ ...json, meta: { ...json.meta as object, drafted: undefined } }, 1).meta).not.toHaveProperty('viewBox');
  });

  // Archify を上げて部品の印や class の名が変わると、ここが落ちる。
  test('生の SVG に、整える側が探す印がみな在り、箱の title に英語が足されない', () => {
    const marks = ['data-composition-frame-kind="region"', 'class="c-region"', 'data-graph-role="automatic-crossover-underlay"', 'data-graph-role="structural-frame-label"'];
    expect(marks.filter(m => !RAW_PLACES.includes(m))).toEqual([]);
    expect([...RAW_PLACES.matchAll(/<title>([^<]*)<\/title>/g)].map(m => m[1] ?? '')).toEqual(['メンバー · 手元', '命令 · roster · 手元', '記録 · state · 手元', '置き場 · ページ · container', '知らせ · メッセージ · container']);
    expect(TITLE_LEFTOVER.test('命令 · roster · 手元')).toBe(false);
  });

  // Archify は長い補いと線の字だけを小さくするので、そのままだと 13px と 10px が混ざる。
  test('補いと線の字は、長さによらず 10px で映る', () => {
    const sizes = [...finishedPlaces().matchAll(/<text [^>]*(?:data-detail="context"|class="t-edge-)[^>]*>/g)].map(([tag]) => Number(/font-size="([0-9.]+)"/.exec(tag)?.[1]));
    expect(sizes).toHaveLength(8);
    expect(new Set(sizes)).toEqual(new Set([10]));
  });

  test('線の交わりの地は、ページの地の色で塗る', () => {
    expect(finishedPlaces()).toContain('[data-graph-role="automatic-crossover-underlay"]{stroke:var(--bg)}');
  });
});

describe('置き場所の図の命令', () => {
  function drafted(): { file: string, read: () => string } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-figure-place-')));
    const file = join(dir, 'a.draft');
    writeFileSync(file, PLACES);
    figureDraft(world().tpm, file);
    return { file, read: () => readFileSync(join(dir, 'a.json'), 'utf8') };
  }

  test('nudge は線の位置の欄だけを変える。意味の突き合わせは通る', () => {
    const { file, read } = drafted();
    const before = JSON.parse(read()) as Placed;
    figureNudge(world().tpm, file, { set: ['/connections/2/labelDy=-6'] });
    const after = JSON.parse(read()) as Placed;
    expect(after.connections[2]).toEqual({ ...before.connections[2], labelDy: -6 });
    expect(after.components).toEqual(before.components);
    expect(meaningDiff(readDrafted(PLACES), after as never)).toEqual([]);
  });

  test.each([['/components/0/pos', '[0,0]'], ['/boundaries/0/pad', '40'], ['/connections/0/to', '"mac_state"'], ['/connections/0/label', '"x"'], ['/meta/viewBox', '[1,1]']])('nudge は %s を断り、JSON を変えない', (path, value) => {
    const { file, read } = drafted();
    const before = read();
    expect(() => figureNudge(world().tpm, file, { set: [`${path}=${value}`] })).toThrow('位置の欄');
    expect(read()).toBe(before);
  });

  test('箱を動かした・囲みから出した JSON は、意味の違いで止まる', () => {
    const { read } = drafted();
    const j = JSON.parse(read()) as Placed;
    j.components[0]!.pos = [400, 56];
    expect(meaningDiff(readDrafted(PLACES), j as never).join('\n')).toContain('箱 mac_seat');
  });

  test('--list は、線の欄と、動かせない箱を出す', () => {
    const { file } = drafted();
    const out = figureNudge(world().tpm, file, { list: true }).join('\n');
    expect(out).toContain('箱（動かせない');
    expect(out).toContain('線（/connections/<番号>）');
  });
});
