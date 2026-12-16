// 置き場所の図の下書きの読み・箱の並べ・線の位置直しの試験（t-vrqa）。寸法の検査は figure-chrome.test.ts。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { figureDraft, figureNudge } from '../src/commands/figure.ts';
import { TITLE_LEFTOVER } from '../src/figure/check.ts';
import { fitFigure } from '../src/figure/fit.ts';
import { meaningDiff, readDrafted } from '../src/figure/kinds.ts';
import { preparePlaces } from '../src/figure/talk-svg.ts';
import { finishedPlaces, PLACES, RAW_PLACES } from './figure-place-fixture.ts';
import { world } from './helpers.ts';

type Point = [number, number];
interface Placed {
  components: { id: string, pos: Point, size: Point }[]
  connections: { id: string, from: string, to: string, via?: Point[], labelAt?: Point, fromSide?: string, toSide?: string }[]
}
const placed = (text: string): Placed => readDrafted(text).json as unknown as Placed;
const at = (text: string): Record<string, [number, number]> => Object.fromEntries(placed(text).components.map(c => [c.id, c.pos]));

/** JSON の線を、箱の辺の真ん中から辿った点にする（通り道を決める側の計算は使わない）。 */
function linesOf(text: string): { id: string, from: string, to: string, points: Point[] }[] {
  const { components, connections } = placed(text);
  const end = (id: string, side = ''): Point => {
    const { pos: [x, y], size: [w, h] } = components.find(c => c.id === id)!;
    return [side === 'left' ? x : side === 'right' ? x + w : x + w / 2, side === 'top' ? y : side === 'bottom' ? y + h : y + h / 2];
  };
  return connections.map(c => ({ id: c.id, from: c.from, to: c.to, points: [end(c.from, c.fromSide), ...c.via ?? [], end(c.to, c.toSide)] }));
}

/** 右の囲みの上の辺から線が出る下書き。`name` は右の囲みの名、`rest` は足す行。 */
const FROM_TOP = (name: string, ...rest: string[]): string => ['種類: 置き場所', '題: t', '囲み a: 左', `囲み b: ${name}`, '箱 a.p: 箱 | | 今', '箱 a.q: 箱 | | 今', ...[1, 2, 3].map(n => `箱 b.x${n}: 箱 | | 今 | @0,${n}`), '線 a.q -> b.x1: 呼ぶ', '線 b.x1 -> a.p: 返す', ...rest].join('\n');

/** 2 本の線が、長さを持って重なる所。 */
function overlap(a: readonly Point[], b: readonly Point[]): string[] {
  const parts = (points: readonly Point[]): [Point, Point][] => points.slice(1).map((p, i) => [points[i]!, p]);
  return parts(a).flatMap(([p, q]) => parts(b).filter(([r, s]) => [0, 1].some((axis) => {
    const other = 1 - axis;
    if (new Set([p, q, r, s].map(point => point[other])).size > 1) return false;
    return Math.min(Math.max(p[axis]!, q[axis]!), Math.max(r[axis]!, s[axis]!)) > Math.max(Math.min(p[axis]!, q[axis]!), Math.min(r[axis]!, s[axis]!));
  })).map(([r, s]) => `${p.join()}-${q.join()} と ${r.join()}-${s.join()}`));
}

/** 囲みを n つ横に並べた下書き。 */
const regions = (n: number): string => ['種類: 置き場所', '題: t', ...Array.from({ length: n }, (_, i) => `囲み r${i}: あ\n箱 r${i}.a: い | | 今`)].join('\n');

/** 2 つの囲みに箱を 2 つずつ置いて、線で結んだ下書き（線は 9 行目から）。 */
const pairs = (...links: string[]): string => ['種類: 置き場所', '題: t', '囲み a: 左', '囲み b: 右', ...['a.p', 'a.q', 'b.r', 'b.s'].map(id => `箱 ${id}: 箱 | | 今`), ...links.map(l => `線 ${l}: 送る`)].join('\n');
/** 縦に 3 つ並べた箱を、みな結んだ下書き。 */
const STACK = ['種類: 置き場所', '題: t', '囲み a: 左', ...['p', 'q', 'r'].map(id => `箱 a.${id}: 箱 | | 今`), '線 a.p -> a.q: あいうえおか', '線 a.q -> a.r: かきくけこさ', '線 a.p -> a.r: さしすせそた'].join('\n');
/** 左の箱から、真ん中の囲みの下を通って右の箱へ渡る下書き。 */
const SKIP = [...regions(3).split('\n'), '箱 r0.b: い | | 今', '線 r0.a -> r1.a: 呼ぶ', '線 r0.b -> r2.a: じかに見る'].join('\n');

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
    const text = PLACES.replace('roster | 新', 'roster | 新 | @0,0').replace('state | 良', 'state | 良 | @1,0').replace(/\n線 .*/g, '');
    expect(at(text)).toMatchObject({ mac_cli: [40, 56], mac_seat: [40, 170], mac_state: [310, 56], ctr_shelf: [580, 56] });
  });

  test('1 つの箱から隣の囲みへ出る線は幹を 1 本にし、間に箱が在る線は外の側を通す', () => {
    const [, shelf, nats, state] = placed(PLACES).connections;
    expect(shelf?.via?.map(p => p[1])).toEqual([197, 83]);
    expect(nats?.via).toBeUndefined();
    expect(state).toMatchObject({ fromSide: 'left', via: [[22, 83], [22, 311]] });
  });

  test('箱が 1 段だけの図も、Archify の受ける大きさにする', () => {
    expect(readDrafted(`${regions(2)}\n線 r0.a -> r1.a: う`).json).toMatchObject({ meta: { viewBox: [600, 240] } });
  });

  test('列を 1 つ飛ばす線は、箱の無い段を通す', () => {
    const [, skip] = placed(SKIP).connections;
    expect(skip?.via?.map(p => p[1])).toEqual([197, 83]);
    expect(skip?.via?.every(([x]) => x > 450 && x < 580)).toBe(true);
  });

  test('1 つの箱の同じ側に、出る線と入る線を混ぜない', () => {
    expect(placed(pairs('a.p -> b.r', 'b.s -> a.p')).connections).toMatchObject([{ fromSide: 'right', toSide: 'left' }, { fromSide: 'left', toSide: 'bottom' }]);
  });

  test('上の辺から出す線は、囲みの枠線から離して外を通す（脇を通る線で枠が広がっても）', () => {
    const height = (text: string): number => linesOf(text).find(l => l.from === 'b_x1' && l.to === 'a_p')!.points[1]![1];
    // 枠の上の線は、箱の 24 上。脇を通る線が在れば 32 上。
    expect(170 - height(FROM_TOP('右'))).toBe(34);
    expect(170 - height(FROM_TOP('右', '線 b.x1 -> b.x3: 飛ばす'))).toBe(42);
  });

  test('箱を飛ばす線が 1 列にたくさん在っても、並べを試す数に上限が在る', () => {
    const many = ['種類: 置き場所', '題: t', '囲み a: 左', ...Array.from({ length: 22 }, (_, i) => `箱 a.b${i}: 箱 | | 今`), ...Array.from({ length: 20 }, (_, i) => `線 a.b${i} -> a.b${i + 2}: 字`)].join('\n');
    const start = performance.now();
    expect(() => readDrafted(many)).toThrow('見分けられない');
    // 上限が無いと 5 秒より長い（今は 0.1 秒ほど）。
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test('縦に並ぶ箱をみな結んでも、線の字どうしが重ならない', () => {
    const { components, connections } = placed(STACK);
    const [, , r] = components;
    const [, down, aside] = connections;
    expect(aside).toMatchObject({ fromSide: 'right', toSide: 'right' });
    expect(down?.labelAt?.[1]).toBe(aside?.labelAt?.[1]);
    // 字は 6 字で 60px。真ん中で 30px ずつ取る。
    expect((aside?.labelAt?.[0] ?? 0) - (down?.labelAt?.[0] ?? 0)).toBeGreaterThan(60);
    expect(r?.pos).toEqual([40, 284]);
  });

  test.each([['PLACES', PLACES], ['縦 3 つ', STACK], ['列を飛ばす線', SKIP], ['向きの混ざり', pairs('a.p -> b.r', 'b.s -> a.p')], ['並ぶ 2 本', pairs('a.p -> b.r', 'a.q -> b.s')]])('つながりの無い線は、同じ所を通らない: %s', (_name, text) => {
    const lines = linesOf(text);
    for (const [i, a] of lines.entries()) for (const b of lines.slice(i + 1)) if (a.from !== b.from && a.to !== b.to) expect(overlap(a.points, b.points), `${a.id} と ${b.id}`).toEqual([]);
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
    ['長い囲みの名', PLACES.replace('囲み mac: 手元', `囲み mac: ${'あ'.repeat(30)}`), '3 行: 囲み「mac」の名「'],
    ['囲みの名を貫く線', FROM_TOP('あ'.repeat(19)), '11 行: 線「b.x1」→「a.p」が、囲みの名「'],
    ['入れ違う 2 本', pairs('a.p -> b.s', 'a.q -> b.r'), '10 行: 線「a.q」→「b.r」が、9 行の線と同じ所を通り、見分けられない'],
    ['総当たりの 4 本', pairs('a.p -> b.r', 'a.p -> b.s', 'a.q -> b.r', 'a.q -> b.s'), '同じ所を通り、見分けられない'],
    ['間の箱がふさぐ線', `${regions(3)}\n線 r0.a -> r2.a: う`, '9 行: 線「r0.a」→「r2.a」の通り道を、間の箱「r1.a」がふさぐ'],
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

  test('1 段だけの図は、Archify の下限より低い所で下の空きを切る', () => {
    const { json } = readDrafted(`${regions(2)}\n線 r0.a -> r1.a: う`);
    expect(preparePlaces('<svg viewBox="0 0 600 240"></svg>', json)).toBe('<svg viewBox="0 0 600 150"></svg>');
    expect(preparePlaces('<svg viewBox="0 0 600 378"></svg>', readDrafted(PLACES).json)).toBe('<svg viewBox="0 0 600 378"></svg>');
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
    figureNudge(world().tpm, file, { set: ['/connections/2/labelAt=[300,190]'] });
    const after = JSON.parse(read()) as Placed;
    expect(after.connections[2]).toEqual({ ...before.connections[2], labelAt: [300, 190] });
    expect(after.components).toEqual(before.components);
    expect(meaningDiff(readDrafted(PLACES), after as never)).toEqual([]);
  });

  test.each([['/components/0/pos', '[0,0]'], ['/boundaries/0/pad', '40'], ['/connections/0/to', '"mac_state"'], ['/connections/0/label', '"x"'], ['/connections/0/labelDy', '-6'], ['/connections/0/route', '"auto"'], ['/meta/viewBox', '[1,1]']])('nudge は %s を断り、JSON を変えない', (path, value) => {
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
