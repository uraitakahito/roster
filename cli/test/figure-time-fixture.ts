// 時間の図（時系列・時間割）の試験の見本: 下書きと、それを Archify が描いた SVG（字形・CSS・NOTICE は縮めてある）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawKind } from '../src/figure/draw.ts';
import { readDrafted } from '../src/figure/kinds.ts';
import { tidySvg } from '../src/figure/tidy.ts';

export const TIMELINE = [
  '種類: 時系列',
  '題: 頼みが止まった 2 日',
  '時刻: JST',
  '帯 swe: 頼んだ本人',
  '帯 ops: DevOps',
  '点 swe 2026-11-28 09:00: 頼みを送る | 今',
  '点 ops 2026-11-28 09:20: 頼みに気づく | 良',
  '点 ops 2026-11-30 14:05: 落ちた | 悪',
  '点 swe 2026-11-30 14:30: 直った | 良',
].join('\n');

export const WATERFALL = [
  '種類: 時間割',
  '題: 依頼ごとの待ち',
  '単位: 分',
  '棒 0 +36: t-a の依頼 | 新',
  '棒 120 +570: t-b の依頼 | 中',
  '棒 255 +1284: t-c の依頼 | 悪',
].join('\n');

/** Archify が描いたままの SVG。 */
export function rawSvg(type: 'timeline' | 'waterfall'): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', 'archify', `${type}-light.svg`), 'utf8');
}

/** commands/figure.ts の renderFigure と同じ順で整えた SVG。 */
export function finished(type: 'timeline' | 'waterfall'): string {
  const { json } = readDrafted(type === 'timeline' ? TIMELINE : WATERFALL);
  const kind = drawKind(json);
  const tidy = tidySvg(kind.prepare(rawSvg(type), json), { prefix: 'fig-t', version: 'v3.3.2', notes: kind.notes(json), center: kind.center, ...(kind.style === undefined ? {} : { style: kind.style }) });
  return kind.finish(tidy, json).svg;
}
