// 時間の図（時系列・時間割）の下書きの読みと、SVG の整えの試験（t-vrqa）。寸法の検査は figure-chrome.test.ts。
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { figureDraft, figureNudge } from '../src/commands/figure.ts';
import { LEFTOVER } from '../src/figure/check.ts';
import { meaningDiff, readDrafted } from '../src/figure/kinds.ts';
import { clock, finishTimeline, finishWaterfall, quiet } from '../src/figure/time-svg.ts';
import { finished, rawSvg, TIMELINE, WATERFALL } from './figure-time-fixture.ts';
import { world } from './helpers.ts';

/** SVG の中の字（title と text）。 */
const words = (svg: string): string[] => [...svg.matchAll(/<(title|text)\b[^>]*>([^<]*)<\/\1>/g)].map(m => (m[2] ?? '').trim());

describe('時系列の下書き', () => {
  test('帯・点・色・時刻帯を JSON にする', () => {
    const d = readDrafted(TIMELINE);
    expect(d.summary).toBe('帯 2・点 4');
    expect(d.json).toMatchObject({
      diagram_type: 'timeline',
      meta: { title: '頼みが止まった 2 日', output: 'x.html', timezone: '+09:00' },
      lanes: [{ id: 'swe', label: '頼んだ本人' }, { id: 'ops', label: 'DevOps' }],
    });
    const events = (d.json as unknown as { events: unknown[] }).events;
    expect(events[0]).toEqual({ id: 'e1', at: '2026-11-28T09:00:00+09:00', title: '頼みを送る', lane: 'swe', kind: 'default' });
    expect(events[2]).toMatchObject({ kind: 'alert' });
  });

  test.each<[string, string, string]>([
    ['時刻の行が無い', TIMELINE.replace('時刻: JST\n', ''), '時刻の行が無い（時刻: UTC か 時刻: JST）'],
    ['知らない時刻帯', TIMELINE.replace('JST', 'EST'), '3 行: 時刻「EST」は UTC・JST のどれか'],
    ['知らない帯', TIMELINE.replace('点 swe 2026-11-28', '点 pm 2026-11-28'), '6 行: 点が知らない帯「pm」を指す'],
    ['暦に無い日', TIMELINE.replace('2026-11-28 09:00', '2026-02-30 09:00'), '6 行: 日か時刻「2026-02-30 09:00」が正しくない'],
    ['時刻の形', TIMELINE.replace('2026-11-28 09:00', '11-28 9:00'), '6 行: 点の行は「点 <帯の id> <年-月-日> <時:分>: <字> | <色>」'],
    ['無い色', TIMELINE.replace('頼みを送る | 今', '頼みを送る | 新'), '6 行: 時系列の色「新」は 今・中・悪・良 のどれか'],
    ['知らない頭の語', `${TIMELINE}\n箱 a.b: x | | 今`, '10 行: 頭の語「箱」は、時系列では 題・時刻・帯・点 のどれか'],
  ])('断る: %s', (_name, text, why) => {
    expect(() => readDrafted(text)).toThrow(why);
  });

  test('書き違いはみな並べる。書き違えた帯を指す点に「知らない帯」を重ねない', () => {
    const text = TIMELINE.replace('帯 ops: DevOps', '帯 ops:').replace('直った | 良', '直った | 青');
    expect(() => readDrafted(text)).toThrow(/5 行: 帯「ops」の名が空[\s\S]*9 行: 時系列の色「青」/);
    expect(() => readDrafted(text)).not.toThrow(/知らない帯/);
  });
});

describe('時間割の下書き', () => {
  test('全体の長さで見せる単位を決め、数をその単位に直す', () => {
    const d = readDrafted(WATERFALL);
    expect(d.summary).toBe('棒 3');
    expect(d.json).toMatchObject({ diagram_type: 'waterfall', meta: { output: 'x.html', show: '時間' }, spans: [{ start: 0, duration: 0.6, status: 'ok' }, { start: 2, duration: 9.5, status: 'cancelled' }, { duration: 21.4, status: 'error' }] });
    const show = (unit: string, bar: string): unknown => (readDrafted(`種類: 時間割\n題: t\n単位: ${unit}\n棒 ${bar}: x | 新`).json.meta as Record<string, unknown>).show;
    expect([show('秒', '0 +119'), show('秒', '0 +120'), show('分', '0 +119'), show('分', '0 +120')]).toEqual(['秒', '分', '分', '時間']);
  });

  test('いちばん早い始めを 0 として描き、単位は幅で決める', () => {
    const { json } = readDrafted('種類: 時間割\n題: t\n単位: 分\n棒 545 +6: a | 新\n棒 551 +2: b | 中');
    expect(json).toMatchObject({ meta: { show: '分' }, spans: [{ start: 0, duration: 6 }, { start: 6, duration: 2 }] });
  });

  test('0 でない長さを 0 に丸めない。秒で見せられないほど短い全体は断る', () => {
    const bars = (text: string): string => `種類: 時間割\n題: t\n単位: 秒\n${text}`;
    expect(readDrafted(bars('棒 0 +9000: a | 新\n棒 10 +0.1: b | 中')).json).toMatchObject({ spans: [{ duration: 2.5 }, { duration: 0.0001 }] });
    expect(() => readDrafted(bars('棒 5 +0.004: a | 新'))).toThrow('全体が 0.1 秒より短い');
  });

  test.each<[string, string, string]>([
    ['単位の行が無い', WATERFALL.replace('単位: 分\n', ''), '単位の行が無い（単位: 秒・分・時間）'],
    ['長さ 0', WATERFALL.replace('+36', '+0'), '4 行: 棒の長さが 0'],
    ['数に単位', WATERFALL.replace('+36', '+36分'), '4 行: 棒の行は「棒 <始め> +<長さ>: <名> | <色>」'],
    ['無い色', WATERFALL.replace('| 新', '| 今'), '4 行: 時間割の色「今」は 新・中・悪 のどれか'],
    ['棒が無い', '種類: 時間割\n題: t\n単位: 秒', '棒の行が無い'],
  ])('断る: %s', (_name, text, why) => {
    expect(() => readDrafted(text)).toThrow(why);
  });
});

describe('時刻と長さの字', () => {
  test.each([[6, '秒', '6 秒'], [6.0333, '分', '6:02'], [21.4, '時間', '21 時間 24 分'], [0.6, '時間', '36 分'], [2, '時間', '2 時間'], [0.001, '時間', '1 分未満'], [12.34, '秒', '12.34 秒'], [0.004, '秒', '0.01 秒未満'], [0.001, '分', '1 秒未満'], [0, '分', '0:00']])('clock(%s, %s) = %s', (n, show, text) => {
    expect(clock(n, show)).toBe(text);
  });

  test.each([[53 * 3_600_000, '2 日 5 時間'], [90 * 60_000, '1 時間 30 分'], [20 * 60_000, '20 分'], [25_000, '25 秒'], [100_000, '1 分 40 秒'], [120_000, '2 分'], [86_399_000, '1 日']])('quiet(%s) = %s', (ms, text) => {
    expect(quiet(ms)).toBe(text);
  });
});

describe('時間の図の SVG を整える', () => {
  // Archify を上げて部品の印や class の名が変わると、ここが落ちる（time-svg.ts の型を直す）。
  test.each([
    ['timeline', ['data-timeline-evidence', 'data-timeline-axis-caption', 'data-timeline-break=""', 'data-timeline-at=', 'tl-time', 'tl-break-chip', 'tl-card', 'tl-accent-', 'tl-pin-', 'tl-lane', 'tl-stem']],
    ['waterfall', ['data-waterfall-evidence', 'data-waterfall-total', 'data-waterfall-start=', 'data-waterfall-duration=', 'data-waterfall-status="error"', 'wf-caps', 'wf-dot', 'wf-num', 'wf-row', 'wf-solid']],
  ] as const)('%s の生の SVG に、整える側が探す印がみな在る', (type, marks) => {
    const raw = rawSvg(type);
    expect(marks.filter(m => !raw.includes(m))).toEqual([]);
  });

  test.each(['timeline', 'waterfall'] as const)('%s: 前は在った英語の字が、整えた後は 1 つも残らない', (type) => {
    expect(words(rawSvg(type)).some(t => LEFTOVER.test(t))).toBe(true);
    expect(words(finished(type)).filter(t => LEFTOVER.test(t))).toEqual([]);
  });

  test('時系列: 空いた長さを日本語で書き、軸に時刻帯を書く', () => {
    const svg = finished('timeline');
    expect(words(svg)).toContain('≈ 2 日 5 時間');
    expect(words(svg)).toContain('JST');
    expect(svg).toContain('aria-label="出来事の無い 2 日 5 時間 を省いた"');
  });

  test('時間割: 長さを日本語で書き、その字が入る所まで枠を広げる', () => {
    const svg = finished('waterfall');
    expect(words(svg)).toEqual(expect.arrayContaining(['36 分', '9 時間 30 分', '21 時間 24 分']));
    const width = (s: string): number => Number(/viewBox="0 [0-9.]+ ([0-9.]+) /.exec(s)?.[1]);
    expect(width(svg)).toBeGreaterThan(width(rawSvg('waterfall')));
  });
});

describe('書き手の数と字を、うその字に替えない', () => {
  test('見せる単位の無い JSON（書き手が直に書いた図）は、長さの字を書き替えない', () => {
    const raw = rawSvg('waterfall');
    const json = { diagram_type: 'waterfall', meta: { title: 't', unit: 'ms' } } as never;
    expect(finishWaterfall(raw, json)).toBe(raw);
  });

  test('秒の付いた時刻も、日の付いた時刻と同じに小さくする', () => {
    const { json } = readDrafted(TIMELINE);
    const svg = finishTimeline('<text class="tl-time" font-size="13">10:00:05</text><text class="tl-time" font-size="13">10:00</text>', json);
    expect(svg).toBe('<text class="tl-time" font-size="10">10:00:05</text><text class="tl-time" font-size="13">10:00</text>');
  });
});

describe('時間の図の命令', () => {
  test('draft が JSON を書き、意味の違いを見分け、nudge は位置の欄が無いと断る', () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-figure-time-')));
    const file = join(dir, 'wait.draft');
    writeFileSync(file, TIMELINE);
    const ctx = world().tpm;
    expect(figureDraft(ctx, file).join('\n')).toContain('帯 2・点 4');
    const json = JSON.parse(readFileSync(join(dir, 'wait.json'), 'utf8')) as { events: { at: string }[] };
    expect(meaningDiff(readDrafted(TIMELINE), json as never)).toEqual([]);
    json.events[0]!.at = '2026-11-28T09:01:00+09:00';
    expect(meaningDiff(readDrafted(TIMELINE), json as never).join('\n')).toContain('09:01');
    expect(() => figureNudge(ctx, file, { list: true })).toThrow('この種類に位置の欄は無い');
  });
});
