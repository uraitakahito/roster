// 線と線の字を帯の枠線から離す（src/figure/clear.ts。t-69tc）。図は試験のために書いた小さな物（過去の文書の図は、文書の字を含むので使わない）。
import { describe, expect, test } from 'vitest';
import { clearLaneRules, crossesRule, nearRules, pathOf, readPoints } from '../src/figure/clear.ts';

/** 帯 2 本（y 20〜120・140〜240）・箱 2 つ・線 1 本と、その字の図（整えた後の形）。points と字の地を替えて使う。 */
function figure(points: string, mask: { x: number, y: number }, extra = ''): string {
  return '<svg viewBox="0 0 400 300" width="100%" data-fig="archify" class="fig-t">'
    + '<rect data-graph-role="structural-frame" data-composition-frame-kind="lane" data-composition-frame-id="lane-0" x="20" y="20" width="360" height="100" rx="10" class="c-lane" stroke-width="1"/>'
    + '<text x="30" y="40" class="t-muted" font-size="13" font-weight="600">01 / a</text>'
    + '<rect data-graph-role="structural-frame" data-composition-frame-kind="lane" data-composition-frame-id="lane-1" x="20" y="140" width="360" height="100" rx="10" class="c-lane" stroke-width="1"/>'
    + '<text x="30" y="160" class="t-muted" font-size="13" font-weight="600">02 / b</text>'
    + `<path data-edge-from="a" data-edge-to="b" data-edge-label="x" data-edge-key="0" data-edge-id="e1" data-composition-points="${points}" d="${pathOf(readPoints(points))}" class="a-default" stroke-width="1.4"/>`
    + extra
    + '<g id="fig-t-node-a" data-node-id="a" data-node-label="A"><rect x="60" y="50" width="80" height="50" rx="8" class="c-mask"/><rect x="60" y="50" width="80" height="50" rx="8" class="c-external"/><text x="100" y="80" font-size="13">A</text></g>'
    + '<g id="fig-t-node-b" data-node-id="b" data-node-label="B"><rect x="260" y="180" width="80" height="50" rx="8" class="c-mask"/><rect x="260" y="180" width="80" height="50" rx="8" class="c-external"/><text x="300" y="210" font-size="13">B</text></g>'
    + `<g data-detail="context" data-edge-from="a" data-edge-to="b" data-edge-label="x" data-edge-key="0" data-edge-id="e1"><rect x="${String(mask.x)}" y="${String(mask.y)}" width="30" height="14" rx="3" class="c-mask"/><text x="${String(mask.x + 15)}" y="${String(mask.y + 10)}" class="t-muted" font-size="10" text-anchor="middle">x</text></g>`
    + '</svg>';
}

/** 線の字の地の x・y と字の x・y。 */
function labelAt(svg: string): number[] {
  const g = /<g [^>]*data-edge-label="x"[^>]*><rect ([^>]*)\/><text ([^>]*)>/.exec(svg);
  const n = (a: string, k: string): number => Number(new RegExp(`(?:^|\\s)${k}="([-0-9.]+)"`).exec(a)?.[1]);
  return [n(g?.[1] ?? '', 'x'), n(g?.[1] ?? '', 'y'), n(g?.[2] ?? '', 'x'), n(g?.[2] ?? '', 'y')];
}

/** 線の points。 */
function pointsOf(svg: string): string {
  return /data-composition-points="([^"]*)"/.exec(svg)?.[1] ?? '';
}

const RULES = [
  { horizontal: true, at: 120, from: 20, to: 380 },
  { horizontal: true, at: 140, from: 20, to: 380 },
];

describe('線の道（pathOf）', () => {
  test('角を 8 の Q で丸めた、Archify と同じ d を作る', () => {
    expect(pathOf(readPoints('115.5,93;115.5,36;395.5,36;395.5,341'))).toBe('M 115.5 93 L 115.5 44 Q 115.5 36 123.5 36 L 387.5 36 Q 395.5 36 395.5 44 L 395.5 341');
  });

  test('中の短い区切りでは、丸みを区切りの半分にする', () => {
    expect(pathOf(readPoints('0,0;0,40;10,40;10,80'))).toBe('M 0 0 L 0 35 Q 0 40 5 40 L 5 40 Q 10 40 10 45 L 10 80');
  });

  test('始まりの所が短い時も、端の分の 8 を残す（Archify と同じ。review-2 の #2）', () => {
    expect(pathOf(readPoints('681,491;690.5,491;690.5,583'))).toBe('M 681 491 L 689 491 Q 690.5 491 690.5 492.5 L 690.5 583');
  });

  test('終わりの所が短い時は、矢じりの分の 8 を残す（Archify と同じ。review-1 の #5）', () => {
    expect(pathOf(readPoints('750.5,400;750.5,367;765,367'))).toBe('M 750.5 400 L 750.5 373.5 Q 750.5 367 757 367 L 765 367');
  });
});

describe('帯の枠線との近さ（nearRules・crossesRule）', () => {
  test('枠線と near より近く平行に run より長く並べば数え、帯の間の中ほどは数えない', () => {
    expect(nearRules({ x: 30, y: 122 }, { x: 300, y: 122 }, RULES, 6, 20)).toHaveLength(1);
    expect(nearRules({ x: 30, y: 130 }, { x: 300, y: 130 }, [...RULES], 12, 20)).toEqual([]);
    expect(nearRules({ x: 30, y: 122 }, { x: 40, y: 122 }, RULES, 6, 20)).toEqual([]);
    expect(nearRules({ x: 100, y: 100 }, { x: 100, y: 200 }, RULES, 6, 20)).toEqual([]);
  });

  test('枠線の真上（離れ 0）を走る線も数える（review-1 の #1）', () => {
    expect(nearRules({ x: 30, y: 120 }, { x: 300, y: 120 }, RULES, 6, 20)).toHaveLength(1);
  });

  test('地を枠線が通れば当たる（枠線の外の余白も見る）', () => {
    expect(crossesRule({ x: 100, y: 113, w: 30, h: 14 }, RULES, 0)).toBe(true);
    expect(crossesRule({ x: 100, y: 123, w: 30, h: 14 }, RULES, 0)).toBe(false);
    expect(crossesRule({ x: 100, y: 123, w: 30, h: 14 }, RULES, 4)).toBe(true);
  });
});

describe('線と線の字を帯の枠線から離す（clearLaneRules）', () => {
  test('枠線に載る線の字を、自分の線の上の空いた所へずらす（字も同じだけ動く）', () => {
    const r = clearLaneRules(figure('100,100;100,130;300,130;300,180', { x: 185, y: 113 }));
    expect(labelAt(r.svg)).toEqual([185, 123, 200, 133]);
    expect(r.moved).toEqual(['線の字「x」（A → B「x」）を、帯の枠線から外した']);
    expect(pointsOf(r.svg)).toBe('100,100;100,130;300,130;300,180');
  });

  test('帯の枠線の際を走る線の中の所を、帯の間の中ほどへ寄せ、d も作り直す。その所に載る字も一緒に動かし、枠線に載れば外す', () => {
    const r = clearLaneRules(figure('100,100;100,142;300,142;300,180', { x: 185, y: 128 }));
    expect(pointsOf(r.svg)).toBe('100,100;100,130;300,130;300,180');
    expect(r.svg).toContain(`d="${pathOf(readPoints('100,100;100,130;300,130;300,180'))}"`);
    expect(r.moved[0]).toBe('線 A → B「x」 の横の所を、帯の枠線の際から離した（142 → 130）');
    const [, y] = labelAt(r.svg);
    expect(crossesRule({ x: 185, y: y ?? 0, w: 30, h: 14 }, RULES, 3)).toBe(false);
  });

  test('ほかの線が帯の間の中ほどを走っていれば、その線と枠線の間の中ほどに寄せる', () => {
    const other = '<path data-edge-from="b" data-edge-to="a" data-edge-key="1" data-edge-id="e2" data-composition-points="340,205;360,205;360,130;140,130;140,75" d="" class="a-default"/>';
    const r = clearLaneRules(figure('100,100;100,142;300,142;300,180', { x: 185, y: 150 }, other));
    expect(pointsOf(r.svg)).toBe('100,100;100,135;300,135;300,180');
  });

  test('寄せた先がほかの線の字の地の下を通るなら、そこへは寄せない（review-1 の #2）', () => {
    const other = '<g data-edge-from="b" data-edge-to="a" data-edge-label="y" data-edge-key="1"><rect x="105" y="123" width="30" height="14" rx="3" class="c-mask"/><text x="120" y="133" font-size="10">y</text></g>'
      + '<path data-edge-from="b" data-edge-to="a" data-edge-key="1" data-composition-points="20,290;30,290" d="" class="a-default"/>';
    const r = clearLaneRules(figure('80,100;80,142;300,142;300,180', { x: 185, y: 150 }, other));
    expect(pointsOf(r.svg)).not.toBe('80,100;80,130;300,130;300,180');
  });

  test('線と一緒に動いた字の行き先がふさがっていれば、自分の線に沿って置き直す（review-1 の #3）', () => {
    // 寄せた後の字の行き先（y 116〜130）に、ほかの線の字がある。
    const other = '<g data-edge-from="b" data-edge-to="a" data-edge-label="y" data-edge-key="1"><rect x="180" y="100" width="40" height="18" rx="3" class="c-mask"/><text x="200" y="112" font-size="10">y</text></g>';
    const r = clearLaneRules(figure('100,100;100,142;300,142;300,180', { x: 185, y: 128 }, other));
    expect(pointsOf(r.svg)).toBe('100,100;100,130;300,130;300,180');
    const [x, y] = labelAt(r.svg) as [number, number];
    expect(x + 30 <= 180 || x >= 220 || y >= 118 + 2 || y + 14 <= 100).toBe(true);
    expect(crossesRule({ x, y, w: 30, h: 14 }, RULES, 0)).toBe(false);
  });

  test('字の &amp; などを解いてから、動かした行に書く（review-1 の #7）', () => {
    const r = clearLaneRules(figure('100,100;100,130;300,130;300,180', { x: 185, y: 113 }).replace('data-node-label="A"', 'data-node-label="A &amp; B"'));
    expect(r.moved).toEqual(['線の字「x」（A & B → B「x」）を、帯の枠線から外した']);
  });

  test('線の端の区切り（箱に付く所）は動かさない', () => {
    const r = clearLaneRules(figure('100,100;100,180', { x: 105, y: 160 }));
    expect(pointsOf(r.svg)).toBe('100,100;100,180');
  });

  test('動かす物が無い図・帯の無い図は、そのまま返す', () => {
    const clean = figure('100,100;100,130;300,130;300,180', { x: 185, y: 123 });
    expect(clearLaneRules(clean)).toEqual({ svg: clean, moved: [] });
    const noLane = clean.replace(/<rect [^>]*data-composition-frame-kind="lane"[^>]*\/>/g, '');
    expect(clearLaneRules(noLane.replace('y="123"', 'y="113"'))).toEqual({ svg: noLane.replace('y="123"', 'y="113"'), moved: [] });
  });

  test('置ける所が無ければ、字を動かさない', () => {
    // 字の地が帯の間より高く、線のどこに置いても枠線か箱に当たる（字は寸法の検査の助言に残る）。
    const tight = figure('100,100;100,130;300,130;300,180', { x: 185, y: 113 }).replace('width="30" height="14"', 'width="30" height="90"');
    const r = clearLaneRules(tight);
    expect(labelAt(r.svg).slice(0, 2)).toEqual([185, 113]);
    expect(r.moved).toEqual([]);
  });
});
