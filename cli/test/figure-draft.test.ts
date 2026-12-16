// 図の下書き（roster figure draft）・意味の突き合わせ（validate・embed）・位置の書き替え（nudge）・visual-check（check）の試験（t-p9s6）。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { diagnosticLines, figureCheck, figureDraft, figureEmbed, figureId, figureNudge, figurePair, figureValidate, nudgeLine, outOf, placementValueError } from '../src/commands/figure.ts';
import type { Context } from '../src/context.ts';
import type { Exec, ExecResult } from '../src/exec.ts';
import { archifyBin, archifyVersion } from '../src/figure/archify.ts';
import { draftToJson, parseDraft } from '../src/figure/draft.ts';
import { drawKind } from '../src/figure/draw.ts';
import { fitFigure } from '../src/figure/fit.ts';
import { meaningDiff, readDrafted } from '../src/figure/kinds.ts';
import { sourceBlock } from '../src/figure/review-copy.ts';
import { tidySvg } from '../src/figure/tidy.ts';
import { STATES } from './figure-talk-fixture.ts';
import { world } from './helpers.ts';

const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'archify', 'workflow-light.svg'), 'utf8');
const temp = (name: string): string => realpathSync(mkdtempSync(join(tmpdir(), `roster-draft-${name}-`)));
const ok = (stdout = ''): ExecResult => ({ status: 0, stdout, stderr: '' });

/** 偽の命令を入れた周り（置いた Archify の入口は空。$ROSTER_CHROME は無い所にして、起こし役を書かせない）。 */
function setup(fake: Exec): Context {
  const w = world();
  const ctx: Context = { ...w.tpm, exec: fake, env: { ...w.tpm.env, XDG_DATA_HOME: temp('data'), ROSTER_CHROME: '/none/chrome' } };
  const bin = archifyBin(ctx.env, archifyVersion(ctx.root));
  mkdirSync(join(bin, '..'), { recursive: true });
  writeFileSync(bin, '');
  return ctx;
}

/** Archify の偽物: export-svg は FIXTURE を書き、finalize・visual-check は答えを返す。打った命令を集める。 */
function fakeArchify(calls: string[][] = [], visual: Record<string, unknown> = {}, finalized: Record<string, unknown> = {}): Exec {
  return (cmd, args) => {
    if (cmd !== 'env') return ok();
    calls.push(args);
    if (args.includes('export-svg')) {
      const at = args.indexOf('export-svg');
      const stem = args[at + 3] ?? '';
      writeFileSync(`${stem}.svg`, FIXTURE);
      return ok(JSON.stringify({ ok: true, outputs: [{ path: `${stem}.svg` }] }));
    }
    if (args.includes('finalize')) {
      writeFileSync(args[args.indexOf('finalize') + 3] ?? '', '<html></html>');
      return ok(JSON.stringify({ status: 'pass', diagnostics: [], ...finalized }));
    }
    if (args.includes('visual-check')) {
      const dir = args[args.indexOf('--out-dir') + 1] ?? '';
      return ok(JSON.stringify({
        status: 'pass',
        checks: { containment: 'pass', readability: 'pass' },
        diagnostics: [],
        evidence: { screenshots: ['light', 'dark'].flatMap(theme => [1440, 2048].map(width => ({ width, theme, path: join(dir, `fig.${String(width)}.${theme}.png`) }))) },
        ...visual,
      }));
    }
    return ok();
  };
}

const DRAFT = [
  '題: roster push が一覧を読む所の今と後',
  '# 書き手の覚え（読み飛ばす）',
  '帯 now: 今',
  '帯 after: 後',
  '',
  '箱 now.push: roster push | | 今',
  '箱 now.list: main の一覧 | origin/main | 今',
  '箱 now.deny: 無ければ断る | 初めの PR も | 悪',
  '箱 now.run: 確かめ→push | | 今 | @3',
  '箱 after.push: roster push | | 今',
  '箱 after.list: HEAD の一覧 | push する commit | 新',
  '箱 after.run: 確かめ→push | | 今 | @3',
  '線 now.push -> now.list: 読む',
  '線 now.list -> now.deny',
  '線 now.deny -> now.run: 在れば',
  '線 after.push -> after.list: 読む',
  '線 after.list -> after.run: 記録 | 戻り',
  '線 now.deny -> after.list: t-p9s6 / v3.3.2@a0 (x) [y]: z',
].join('\n');

/** 書き手の folder: figs/flow.draft と、それを指す目印の page.html。 */
function writer(draft = DRAFT): { dir: string, page: string, draft: string, json: string } {
  const dir = temp('writer');
  mkdirSync(join(dir, 'figs'));
  writeFileSync(join(dir, 'figs', 'flow.draft'), draft);
  writeFileSync(join(dir, 'page.html'), '<html><body><figure><!-- figure: figs/flow.draft --></figure></body></html>');
  return { dir, page: join(dir, 'page.html'), draft: join(dir, 'figs', 'flow.draft'), json: join(dir, 'figs', 'flow.json') };
}

describe('下書きを読む（parseDraft・draftToJson）', () => {
  test('帯・箱・色・空の補い・@ の列・帯をまたぐ線・役・名の中の - / @ 括弧 : を、そのまま JSON にする', () => {
    const json = draftToJson(parseDraft(DRAFT)) as { meta: unknown, lanes: unknown[], nodes: Record<string, unknown>[], edges: Record<string, unknown>[] };
    expect(json.meta).toEqual({ title: 'roster push が一覧を読む所の今と後', output: 'x.html' });
    expect(json.lanes).toEqual([{ id: 'now', label: '今' }, { id: 'after', label: '後' }]);
    expect(json.nodes[0]).toEqual({ id: 'now_push', lane: 'now', col: 0, type: 'external', label: 'roster push' });
    expect(json.nodes[2]).toEqual({ id: 'now_deny', lane: 'now', col: 2, type: 'security', label: '無ければ断る', sublabel: '初めの PR も' });
    expect(json.nodes.map(n => n.col)).toEqual([0, 1, 2, 3, 0, 1, 3]);
    expect(json.nodes[5]?.type).toBe('backend');
    expect(json.edges[4]).toEqual({ id: 'e5', from: 'after_list', to: 'after_run', label: '記録', role: 'return' });
    expect(json.edges[1]).toEqual({ id: 'e2', from: 'now_list', to: 'now_deny' });
    expect(json.edges[5]).toEqual({ id: 'e6', from: 'now_deny', to: 'after_list', label: 't-p9s6 / v3.3.2@a0 (x) [y]: z' });
  });

  test('字の無い線にも役を付けられる（「 | 戻り」と「: | 戻り」）。| で始まる字は断る（review-6 の指摘 1）', () => {
    const base = '題: t\n帯 a: A\n箱 a.b: x | | 今\n箱 a.c: y | | 今\n';
    for (const line of ['線 a.c -> a.b | 戻り', '線 a.c -> a.b: | 戻り']) {
      expect((draftToJson(parseDraft(base + line)) as { edges: unknown[] }).edges).toEqual([{ id: 'e1', from: 'a_c', to: 'a_b', role: 'return' }]);
    }
    expect(() => parseDraft(`${base}線 a.c -> a.b: |x`)).toThrow('| で始められない');
    expect(() => parseDraft(`${base}線 a.c -> a.b 戻り`)).toThrow('線の行は');
  });

  test('同じ下書きからは、いつも同じ JSON', () => {
    expect(JSON.stringify(draftToJson(parseDraft(DRAFT)))).toBe(JSON.stringify(draftToJson(parseDraft(DRAFT))));
  });

  test.each<[string, string, RegExp]>([
    ['頭の語', '題: t\n帯 a: A\n箱 a.b: x | | 今\nfoo bar', /4 行: 頭の語「foo」/],
    ['帯の id', '題: t\n帯 A: A', /2 行: 帯の id「A」/],
    ['同じ帯の id', '題: t\n帯 a: A\n帯 a: B', /3 行: 帯の id「a」を 2 度/],
    ['知らない帯', '題: t\n帯 a: A\n箱 b.c: x | | 今', /3 行: 箱が知らない帯「b」/],
    ['同じ箱の id', '題: t\n帯 a: A\n箱 a.b: x | | 今\n箱 a.b: y | | 今', /4 行: 箱の id「a.b」を 2 度/],
    ['欄の数', '題: t\n帯 a: A\n箱 a.b: x | 今', /3 行: 箱の欄が 2 つ/],
    ['名の中の |', '題: t\n帯 a: A\n箱 a.b: gh | jq | | 今', /3 行: 箱の色「」/],
    ['空の名', '題: t\n帯 a: A\n箱 a.b:  | y | 今', /3 行: 箱の名が空/],
    ['色', '題: t\n帯 a: A\n箱 a.b: x | | 青', /3 行: 箱の色「青」/],
    ['@ の形', '題: t\n帯 a: A\n箱 a.b: x | | 今 | 2', /3 行: 4 つ目の欄「2」/],
    ['@ の上限', '題: t\n帯 a: A\n箱 a.b: x | | 今 | @6', /3 行: 列 @6 は 0 から 5/],
    ['@ の重なり', '題: t\n帯 a: A\n箱 a.b: x | | 今\n箱 a.c: y | | 今 | @0', /4 行: 箱「a.c」の列 0 が、箱「a.b」と重なる/],
    ['帯に 7 箱', `題: t\n帯 a: A\n${[0, 1, 2, 3, 4, 5, 6].map(i => `箱 a.b${String(i)}: x | | 今`).join('\n')}`, /帯「a」の箱が多く/],
    ['知らない箱', '題: t\n帯 a: A\n箱 a.b: x | | 今\n線 a.b -> a.z', /4 行: 線が知らない箱「a.z」/],
    ['線の字の |', '題: t\n帯 a: A\n箱 a.b: x | | 今\n線 a.b -> a.b: x | 戻り | y', /4 行: 線の字に「 \| 」は書けない/],
    ['役', '題: t\n帯 a: A\n箱 a.b: x | | 今\n線 a.b -> a.b: x | 速い', /4 行: 線の役「速い」/],
    ['題が無い', '帯 a: A', /題の行が無い/],
    ['帯が無い', '題: t', /帯の行が無い/],
  ])('断る: %s', (_name, text, why) => {
    expect(() => parseDraft(text)).toThrow(why);
  });

  test('書き違いは、みな並べて止まる（1 つ直して打ち直す、を繰り返させない）', () => {
    expect(() => parseDraft('題: t\n帯 a: A\n箱 a.b: x | | 青\n箱 a.c: | | 今')).toThrow(/3 行: 箱の色[\s\S]*4 行: 箱の名が空/);
  });
});

describe('下書きの種類（readDrafted）', () => {
  test('種類の行が無ければ流れ図。JSON・数えの字は parseDraft の物と同じ', () => {
    const d = readDrafted(DRAFT);
    expect(JSON.stringify(d.json)).toBe(JSON.stringify(draftToJson(parseDraft(DRAFT))));
    expect(d.summary).toBe('帯 2・箱 7・線 6');
  });

  test('知らない種類・種類が 2 つは、行の番号つきで断る（続きの書き違いは並べない）', () => {
    expect(() => readDrafted('# 注\n種類: 円グラフ\n題: t\n点 a 1: x')).toThrow(/- 2 行: 種類「円グラフ」は 時系列・時間割・やりとり・状態・置き場所 のどれか（流れ図なら種類の行を書かない）$/);
    expect(() => readDrafted('種類: 時系列\n題: t\n種類: 時間割')).toThrow(/- 3 行: 種類が 2 つある$/);
    expect(() => readDrafted('種類:\n題: t')).toThrow(/- 1 行: 種類/);
  });
});

describe('今の図が変わらない（t-vrqa。種類を足しても、前からの図の JSON と SVG は 1 字も違わない）', () => {
  const figures = join(import.meta.dirname, '..', '..', 'docs-site', 'src', 'figures');

  test.each(['ci', 'layers', 'roles'])('docs の図 %s: 下書きから作った JSON に、commit した位置の欄を足すと、commit した JSON と同じ字', (name) => {
    const d = readDrafted(readFileSync(join(figures, `${name}.draft`), 'utf8'));
    const text = readFileSync(join(figures, `${name}.json`), 'utf8');
    const committed = JSON.parse(text) as Record<string, Record<string, unknown>[]>;
    const json = JSON.parse(JSON.stringify(d.json)) as Record<string, Record<string, unknown>[]>;
    for (const [list, fields] of Object.entries(d.placement)) {
      committed[list]?.forEach((item, i) => {
        for (const f of fields) if (item[f] !== undefined) Object.assign(json[list]?.[i] ?? {}, { [f]: item[f] });
      });
    }
    expect(`${JSON.stringify(json, null, 2)}\n`).toBe(text);
    expect(meaningDiff(d, committed as never)).toEqual([]);
  });

  // 控え（*.tidy.svg）は、種類の表を入れる前（36ea1d21）の命令が出した字。整え方をわざと変えた時だけ、作り直す。
  test.each([
    ['workflow', 'fig-a', {}],
    ['sequence', 'fig-s', { messages: [{}, { note: '受けずに進めるなら roster review allow。要れば Product Manager に聞く' }] }],
  ])('%s の SVG を整えた字は、控えと同じ', (type, prefix, json) => {
    const read = (ext: string): string => readFileSync(join(import.meta.dirname, 'fixtures', 'archify', `${type}-light${ext}`), 'utf8');
    const kind = drawKind({ ...json, diagram_type: type });
    expect(kind.finish(tidySvg(read('.svg'), { prefix, version: 'v3.3.2', notes: kind.notes(json as never) }), json as never).svg).toBe(read('.tidy.svg'));
  });
});

describe('意味の突き合わせ（meaningDiff）', () => {
  const draft = readDrafted(DRAFT);
  const base = (): Record<string, Record<string, unknown>[]> => JSON.parse(JSON.stringify(draft.json)) as Record<string, Record<string, unknown>[]>;

  test('位置の欄だけを変えた JSON は同じ', () => {
    const json = base();
    Object.assign(json.edges?.[0] ?? {}, { labelDy: 20, route: 'bottom-channel' });
    Object.assign(json.nodes?.[1] ?? {}, { col: 2, yOffset: 8 });
    expect(meaningDiff(draft, json as never)).toEqual([]);
  });

  test.each<[string, (j: Record<string, Record<string, unknown>[]>) => void]>([
    ['箱の名', j => Object.assign(j.nodes?.[0] ?? {}, { label: 'y' })],
    ['箱の補い', j => Object.assign(j.nodes?.[1] ?? {}, { sublabel: 'y' })],
    ['箱の色', j => Object.assign(j.nodes?.[2] ?? {}, { type: 'database' })],
    ['箱の帯', j => Object.assign(j.nodes?.[0] ?? {}, { lane: 'after' })],
    ['線の端', j => Object.assign(j.edges?.[0] ?? {}, { to: 'now_run' })],
    ['線の字', j => Object.assign(j.edges?.[0] ?? {}, { label: '書く' })],
    ['線の役', j => Object.assign(j.edges?.[0] ?? {}, { role: 'error' })],
    ['帯の名', j => Object.assign(j.lanes?.[0] ?? {}, { label: '前' })],
    ['@ で決めた列', j => Object.assign(j.nodes?.[3] ?? {}, { col: 2 })],
    ['箱を足す', j => j.nodes?.push({ id: 'now_x', lane: 'now', col: 4, type: 'external', label: 'x' })],
    ['線を消す', j => j.edges?.pop()],
    ['線に足した意味の欄（variant）', j => Object.assign(j.edges?.[0] ?? {}, { variant: 'dashed' })],
    ['箱に足した欄（tag）', j => Object.assign(j.nodes?.[0] ?? {}, { tag: 'x' })],
    ['帯の順', j => j.lanes?.reverse()],
    ['同じ線の重なり', j => j.edges?.push({ ...(j.edges[0] ?? {}) })],
    ['図の欄（groups）', j => Object.assign(j, { groups: [{ id: 'g', label: 'g' }] })],
  ])('違う: %s', (_name, change) => {
    const json = base();
    change(json);
    expect(meaningDiff(draft, json as never).length).toBeGreaterThan(0);
  });
});

describe('roster figure draft・validate・embed', () => {
  test('draft は隣の同じ名の .json だけを書く。.draft でない名・書き違いは断る', () => {
    const w = writer();
    expect(figureDraft(setup(fakeArchify()), w.draft)).toEqual([`書いた: ${w.json}（帯 2・箱 7・線 6）`]);
    expect(JSON.parse(readFileSync(w.json, 'utf8'))).toEqual(draftToJson(parseDraft(DRAFT)));
    expect(() => figureDraft(setup(fakeArchify()), w.json)).toThrow('.draft で終える');
    writeFileSync(w.draft, '題: t');
    expect(() => figureDraft(setup(fakeArchify()), w.draft)).toThrow('帯の行が無い');
  });

  test('validate は下書き（か隣に下書きのある JSON）なら意味も見る', () => {
    const w = writer();
    const ctx = setup(fakeArchify());
    figureDraft(ctx, w.draft);
    expect(figureValidate(ctx, w.draft)[0]).toContain('意味は下書きと同じ');
    expect(figureValidate(ctx, w.json)[0]).toContain('意味は下書きと同じ');
    const json = JSON.parse(readFileSync(w.json, 'utf8')) as { nodes: { label: string }[] };
    json.nodes[0] = { ...json.nodes[0], label: '別の名' };
    writeFileSync(w.json, JSON.stringify(json));
    expect(() => figureValidate(ctx, w.draft)).toThrow(/JSON の意味が下書きと違います[\s\S]*下書き: 箱 now_push/);
  });

  test('embed は、目印が下書きなら、下書きが無い・JSON が無い・意味が違う、のどれでも埋めない', () => {
    const w = writer();
    const ctx = setup(fakeArchify());
    expect(() => figureEmbed(ctx, w.page, { out: outOf(w.page) })).toThrow(/下書きの JSON がありません[\s\S]*roster figure draft/);
    figureDraft(ctx, w.draft);
    expect(figureEmbed(ctx, w.page, { out: outOf(w.page) }).at(-1)).toContain('図 1 つのうち 1 つを埋めた');
    // 図の種類の印（どの種類がどれだけ使われたかを、置いたページから数えるため）。
    expect(readFileSync(outOf(w.page), 'utf8')).toContain(`data-kind="workflow" data-src="${figureId(w.draft)}"`);
    // 下書きの字（レビュー用の写しが読む）。画面には出さない。
    expect(readFileSync(outOf(w.page), 'utf8')).toContain(`</svg>${sourceBlock(figureId(w.draft), DRAFT)}`);
    const json = JSON.parse(readFileSync(w.json, 'utf8')) as { edges: { to: string }[] };
    json.edges[0] = { ...json.edges[0], to: 'now_run' };
    writeFileSync(w.json, JSON.stringify(json));
    expect(() => figureEmbed(ctx, w.page, { out: outOf(w.page), figure: w.draft })).toThrow(/JSON の意味が下書きと違います/);
    expect(() => figureEmbed(ctx, w.page, { out: outOf(w.page) })).toThrow(/JSON の意味が下書きと違います/);
    writeFileSync(w.page, '<!-- figure: figs/none.draft -->');
    expect(() => figureEmbed(ctx, w.page, { out: outOf(w.page) })).toThrow('下書きがありません');
  });

  test('--figure は下書きでも、隣に下書きのある JSON でも、同じ図を名指す（review-6 の提案 5）', () => {
    const w = writer();
    const ctx = setup(fakeArchify());
    figureDraft(ctx, w.draft);
    expect(figureEmbed(ctx, w.page, { out: outOf(w.page), figure: w.json }).at(-1)).toContain('1 つを埋めた');
    expect(figurePair(w.json)).toEqual({ draft: w.draft, json: w.json, id: figureId(w.draft) });
    expect(figureValidate(ctx, w.json)[0]).toContain('意味は下書きと同じ');
    // JSON を指す前の形の目印でも、隣に下書きがあれば、--figure の下書きと JSON のどちらでも同じ図（review-9 の提案）。
    writeFileSync(w.page, '<!-- figure: figs/flow.json -->');
    expect(figureEmbed(ctx, w.page, { out: outOf(w.page), figure: w.draft }).at(-1)).toContain('1 つを埋めた');
    expect(readFileSync(outOf(w.page), 'utf8')).toContain(`data-src="${figureId(w.draft)}"`);
  });

  test('embed の --out は、書き手の file の名に .out を足した物だけ', () => {
    const w = writer();
    const ctx = setup(fakeArchify());
    figureDraft(ctx, w.draft);
    expect(outOf(w.page)).toBe(join(w.dir, 'page.out.html'));
    expect(() => figureEmbed(ctx, w.page, { out: join(w.dir, 'other.html') })).toThrow('--out は');
    expect(() => figureEmbed(ctx, w.page, { out: join(w.dir, 'figs', 'flow.json') })).toThrow('--out は');
  });
});

describe('roster figure nudge', () => {
  function drafted(): { ctx: Context, w: ReturnType<typeof writer> } {
    const w = writer();
    const ctx = setup(fakeArchify());
    figureDraft(ctx, w.draft);
    return { ctx, w };
  }

  test('--list は箱と線の番号・名・線の字を出す', () => {
    const { ctx, w } = drafted();
    const lines = figureNudge(ctx, w.draft, { list: true });
    expect(lines).toContain('  0: roster push（帯 now・列 0）');
    expect(lines).toContain('  0: roster push -> main の一覧「読む」');
  });

  test('位置の欄を書き、前と後の値を出す。意味は下書きと同じまま', () => {
    const { ctx, w } = drafted();
    expect(figureNudge(ctx, w.json, { set: ['/edges/2/labelDy=20', '/edges/2/route="bottom-channel"', '/edges/0/via=[[120,40]]', '/nodes/1/col=2'] })).toEqual([
      '/edges/2/labelDy: （無し） → 20',
      '/edges/2/route: （無し） → "bottom-channel"',
      '/edges/0/via: （無し） → [[120,40]]',
      '/nodes/1/col: 1 → 2',
      `書いた: ${w.json}`,
    ]);
    expect(figureValidate(ctx, w.draft)[0]).toContain('意味は下書きと同じ');
  });

  test.each<[string, string, string]>([
    ['意味の欄', '/edges/0/label="x"', '位置の欄ではありません'],
    ['workflow に無い欄', '/nodes/0/row=1', '位置の欄ではありません'],
    ['命令が決める欄', '/nodes/0/width=200', '位置の欄ではありません'],
    ['知らない番号', '/edges/40/labelDy=1', '線の番号 40 がありません'],
    ['@ で決めた列', '/nodes/3/col=2', '下書きで @ で決めてある'],
    ['enum の外', '/edges/0/route="up"', 'のどれか'],
    ['範囲の外', '/edges/0/bias=1.5', '0 から 1 の数'],
    ['点の並びでない', '/edges/0/via=[1,2]', '点の並び'],
    ['JSON でない値', '/edges/0/route=bottom', 'JSON の形ではありません'],
    ['= が無い', '/edges/0/labelDy', '<path>=<JSON の値>'],
  ])('断って JSON を変えない: %s', (_name, spec, why) => {
    const { ctx, w } = drafted();
    const before = readFileSync(w.json, 'utf8');
    expect(() => figureNudge(ctx, w.draft, { set: ['/edges/1/labelDy=5', spec] })).toThrow(why);
    expect(readFileSync(w.json, 'utf8')).toBe(before);
  });

  test('同じ欄を 2 度 --set しない（前の値が崩れるため。review-6 の提案 6）', () => {
    const { ctx, w } = drafted();
    expect(() => figureNudge(ctx, w.draft, { set: ['/edges/0/labelDy=10', '/edges/0/labelDy=20'] })).toThrow('同じ欄を 2 度');
  });

  test('--unset で前に無かった欄を消して戻せる。箱の列・意味の欄は消せない（review-10 の指摘 1）', () => {
    const { ctx, w } = drafted();
    const before = readFileSync(w.json, 'utf8');
    figureNudge(ctx, w.draft, { set: ['/edges/1/fromSide="bottom"', '/edges/1/via=[[1,2]]'] });
    expect(figureNudge(ctx, w.draft, { unset: ['/edges/1/fromSide', '/edges/1/via'] })).toEqual(['/edges/1/fromSide: "bottom" → （無し）', '/edges/1/via: [[1,2]] → （無し）', `書いた: ${w.json}`]);
    expect(JSON.parse(readFileSync(w.json, 'utf8'))).toEqual(JSON.parse(before));
    expect(() => figureNudge(ctx, w.draft, { unset: ['/nodes/0/col'] })).toThrow('消せません');
    expect(() => figureNudge(ctx, w.draft, { unset: ['/edges/0/label'] })).toThrow('位置の欄ではありません');
    expect(() => figureNudge(ctx, w.draft, { unset: ['/edges/0/labelDy'], set: ['/edges/0/labelDy=3'] })).toThrow('同じ欄を 2 度');
  });

  test('下書きの無い JSON は書かない', () => {
    const dir = temp('bare');
    writeFileSync(join(dir, 'flow.json'), JSON.stringify(draftToJson(parseDraft(DRAFT))));
    expect(() => figureNudge(setup(fakeArchify()), join(dir, 'flow.json'), { set: ['/edges/0/labelDy=1'] })).toThrow('下書き');
  });

  test('値の検査（schema の型・enum・範囲）', () => {
    expect(placementValueError('col', 5)).toBeUndefined();
    expect(placementValueError('col', 6)).toBeDefined();
    expect(placementValueError('labelSegment', -1)).toBeDefined();
    expect(placementValueError('fromSide', 'top')).toBeUndefined();
    expect(placementValueError('labelAt', [1, 2])).toBeUndefined();
    expect(placementValueError('labelDx', '3')).toBeDefined();
  });
});

describe('validate の直し方の nudge の 1 行', () => {
  test('[位置] の直しに、そのまま打てる nudge を添える。@ で決めた箱の列は [意味] と同じ扱い', () => {
    const draft = parseDraft(DRAFT);
    const json = draftToJson(draft);
    const target = { path: '/w/figs/flow.draft', json, fixed: new Set(['now_run']) };
    const lines = diagnosticLines([
      { code: 'workflow/node-overlap', severity: 'error', message: 'overlap', supportedFixes: ['set /nodes/1/col to verified free column 2'] },
      { code: 'workflow/node-overlap', severity: 'error', message: 'overlap', supportedFixes: ['set /nodes/3/col to verified free column 4'] },
    ], target);
    expect(lines).toContain('    打つ: roster figure nudge /w/figs/flow.draft --set /nodes/1/col=2');
    expect(lines).toContain('  直し方: [意味] set /nodes/3/col to verified free column 4');
    expect(lines.some(l => l.includes('/nodes/3/col=4'))).toBe(false);
    expect(nudgeLine('set /edges/2/route to "bottom-channel"', 'x')).toBeUndefined();
  });
});

describe('roster figure check', () => {
  test('回ごとの folder で finalize と visual-check を流し、1440 の明るい・暗い png の path を出す。HTML は消す', () => {
    const w = writer();
    const calls: string[][] = [];
    const ctx = setup(fakeArchify(calls));
    figureDraft(ctx, w.draft);
    const lines = figureCheck(ctx, w.draft, { round: '1' });
    const dir = join(tmpdir(), `roster-figure-check-${figureId(w.draft)}`, 'round-1');
    expect(lines[0]).toBe('visual-check（回 1・縮める割合 0.94）: pass（containment pass・readability pass）');
    expect(lines.slice(1)).toEqual([`  明るい: ${join(dir, 'fig.1440.light.png')}`, `  暗い: ${join(dir, 'fig.1440.dark.png')}`]);
    expect(calls.filter(c => c.includes('export-svg')).every(c => (c[c.indexOf('export-svg') + 2] ?? '').startsWith(join(dir, 'draw')))).toBe(true);
    const fin = calls.findIndex(c => c.includes('finalize'));
    expect(calls.slice(0, fin).every(c => c.includes('export-svg'))).toBe(true);
    expect(calls[fin]).toEqual(expect.arrayContaining(['finalize', 'workflow', join(dir, 'fig.json'), join(dir, 'fig.html'), '--quality', 'standard', '--out-dir', dir]));
    expect(calls[fin + 1]).toEqual(expect.arrayContaining(['visual-check', join(dir, 'fig.html'), '--out-dir', dir, '--summary', '--require-provenance']));
    expect(existsSync(join(dir, 'fig.html'))).toBe(false);
    // embed と同じ回し方で決めた箱の幅の JSON を写す（最後に描いた export-svg の入力と同じ。割合 1 の幅とは違う。review-6 の指摘 3）。
    const drawn = JSON.parse(readFileSync(join(dir, 'fig.json'), 'utf8')) as { nodes: { width?: number }[] };
    const plain = fitFigure(JSON.parse(readFileSync(w.json, 'utf8')) as never, 1) as { nodes: { width?: number }[] };
    expect(drawn.nodes[0]?.width).toBeGreaterThan(plain.nodes[0]?.width ?? 0);
  });

  test('意味が下書きと違う・測りが落ちた・Chrome が無い時は止まる', () => {
    const w = writer();
    const ctx = setup(fakeArchify());
    expect(() => figureCheck(ctx, w.draft)).toThrow('下書きの JSON がありません');
    figureDraft(ctx, w.draft);
    expect(() => figureCheck(setup(fakeArchify([], { status: 'fail', diagnostics: [{ code: 'viewer/overflow', message: 'x' }] })), w.draft)).toThrow(/viewer\/overflow[\s\S]*測りが落ちました/);
    expect(() => figureCheck(setup(fakeArchify([], { status: 'skipped', error: 'No supported browser found.' })), w.draft)).toThrow('visual-check を流せません');
    expect(() => figureCheck(ctx, w.draft, { round: '-1' })).toThrow('--round');
  });

  test('縦に長く画面 1 枚に入らないだけの落ちは、流れ図のほかでは通す。ほかの診断が混ざる時と流れ図は止まる', () => {
    const tall = { status: 'fail', diagnostics: [{ code: 'viewer/viewport-overflow', message: 'tall' }] };
    const other = { status: 'fail', diagnostics: [...tall.diagnostics, { code: 'viewer/overflow', message: 'x' }] };
    const w = writer();
    figureDraft(setup(fakeArchify()), w.draft);
    expect(() => figureCheck(setup(fakeArchify([], tall)), w.draft)).toThrow('測りが落ちました');
    writeFileSync(w.draft, STATES);
    figureDraft(setup(fakeArchify()), w.draft);
    const lines = figureCheck(setup(fakeArchify([], tall, tall)), w.draft);
    expect(lines[0]).toContain('pass。縦に長く画面 1 枚に入らないのは、文書では傷に数えない');
    expect(lines.join('\n')).not.toContain('viewport-overflow');
    expect(() => figureCheck(setup(fakeArchify([], other)), w.draft)).toThrow('viewer/overflow');
    expect(() => figureCheck(setup(fakeArchify([], tall, other)), w.draft)).toThrow('viewer/overflow');
  });
});
