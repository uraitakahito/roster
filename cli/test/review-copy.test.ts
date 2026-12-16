import { describe, expect, test } from 'vitest';
import { reviewCopy, sourceBlock } from '../src/figure/review-copy.ts';

const figure = (inner: string, tag = 'data-fig="archify" aria-label="流れ"'): string => `<svg role="img" ${tag}>${inner}</svg>`;

describe('下書きを図の後ろに残す（sourceBlock）', () => {
  test('空の行と # の行は落とし、記号は逃がす。見えないように style でも隠す', () => {
    expect(sourceBlock('a1', '種類: 時系列\n\n# 控え\n  # 控え 2\n点: a <b> & "c" -- d\n')).toBe(
      '<pre hidden style="display:none" data-fig-src="a1">種類: 時系列\n点: a &lt;b&gt; &amp; "c" -- d</pre>',
    );
  });
});

describe('図を字に替えた写し（reviewCopy）', () => {
  test('下書きの在る図は、SVG と見えない下書きを、見える下書き 1 つに替える。ほかの所は変えない', () => {
    const copy = reviewCopy(`<p>前</p>${figure('<text>x</text>')}${sourceBlock('a1', '線 a -> b: </pre> & <svg>')}<p>後</p>`);
    expect(copy).toEqual({
      html: '<p>前</p><pre>【図: 流れ】図の下書き\n線 a -&gt; b: &lt;/pre&gt; &amp; &lt;svg&gt;</pre><p>後</p>',
      drafts: 1,
      texts: 0,
      drawn: 0,
    });
  });

  test('下書きの無い図は、箱（帯の名と補いも）と線の端に替える。同じ名の箱は帯の名を添え、線の印の重なりは 1 行にする', () => {
    const node = (id: string, label: string, lane: string, more = ''): string => `<g data-node-id="${id}" data-node-label="${label}" data-node-context="${lane}"><text>${label}</text>${more}</g>`;
    const edge = '<path data-edge-from="n1" data-edge-to="n2" data-edge-label="渡す" data-edge-key="k1"/>';
    const copy = reviewCopy(figure(`<style>text{}</style><defs><text>消える</text></defs><text>帯の字</text>${node('n1', 'push', '今', '<g><path/></g><text>素の git</text>')}${node('n2', 'push', '後')}${node('n3', '終わり', '後')}${edge}${edge}<path data-edge-from="n2" data-edge-to="n3"/>`));
    expect(copy.texts).toBe(1);
    expect(copy.html).toContain('帯の字\n帯「今」の箱: push（素の git）\n帯「後」の箱: push\n帯「後」の箱: 終わり\npush（今） → push（後）: 渡す\npush（後） → 終わり</pre>');
    expect(copy.html).not.toContain('消える');
  });

  test('箱の名の印が無ければ、箱の初めの字を名にする。折った名は 1 つに戻し、帯でない英語は出さない', () => {
    const copy = reviewCopy(figure('<g data-node-id="a" data-node-context="Sequence participant"><text>頼む人</text></g><g data-node-id="b" data-node-label="長い名の箱"><text>長い名</text><text>の箱</text><text>補い</text></g><path data-edge-from="a" data-edge-to="b"/>'));
    expect(copy.html).toContain('元のページで見る\n箱: 頼む人\n箱: 長い名の箱（補い）\n頼む人 → 長い名の箱</pre>');
  });

  test('下書きは、すぐ前の図だけの物。離れた下書きを、ほかの図に当てない', () => {
    const copy = reviewCopy(`${figure('<text>一</text>')}<p>間</p>${figure('<text>二</text>')}${sourceBlock('a2', '題: 二')}`);
    expect([copy.drafts, copy.texts]).toEqual([1, 1]);
    expect(copy.html).toMatch(/一<\/pre><p>間<\/p><pre>【図: 流れ】図の下書き\n題: 二<\/pre>$/);
  });

  test('手描きの図は、小さければそのまま、10 KB を超えれば中の字だけにする。入れ子は外側で 1 枚', () => {
    const small = figure('<svg><text>木</text></svg>', 'data-fig="tree"');
    const large = figure(`<path d="${'M0 0'.repeat(3000)}"/><text>大きい <tspan>図</tspan></text>`, 'aria-label="手描き"');
    const copy = reviewCopy(`${small}${large}`);
    expect(copy).toMatchObject({ drafts: 0, texts: 0, drawn: 1 });
    expect(copy.html.startsWith(small)).toBe(true);
    expect(copy.html).toContain('【図: 手描き】手描きの図の中の字だけ。形は元のページで見る\n大きい 図</pre>');
  });

  test('字を 1 つも拾えない図は、空にせず元のまま残す', () => {
    const page = figure(`<path d="${'M0 0'.repeat(3000)}"/><foreignObject><p>字</p></foreignObject>`, 'aria-label="手描き"');
    expect(reviewCopy(page)).toEqual({ html: page, drafts: 0, texts: 0, drawn: 0 });
  });

  test('閉じない svg は替えない（中身を落とさない側に倒す）', () => {
    const page = '<p>前</p><svg data-fig="archify"><text>x</text><p>後</p>';
    expect(reviewCopy(page)).toEqual({ html: page, drafts: 0, texts: 0, drawn: 0 });
  });
});
