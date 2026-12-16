// 置き場所の図の試験の見本: 下書きと、それを Archify が描いた SVG。SVG の作り方は figure-talk-fixture.ts と同じ（印の無い JSON を roster figure svg で描き、整えた分を戻した物）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawKind } from '../src/figure/draw.ts';
import { readDrafted } from '../src/figure/kinds.ts';
import { tidySvg } from '../src/figure/tidy.ts';

export const PLACES = [
  '種類: 置き場所',
  '題: 命令と置き場',
  '囲み mac: 手元',
  '囲み ctr: container',
  '箱 mac.seat: メンバー | | 今',
  '箱 mac.cli: 命令 | roster | 新',
  '箱 mac.state: 記録 | state | 良',
  '箱 ctr.shelf: 置き場 | ページ | 今',
  '箱 ctr.nats: 知らせ | メッセージ | 中',
  '線 mac.seat -> mac.cli: 打つ',
  '線 mac.cli -> ctr.shelf: 置く',
  '線 mac.cli -> ctr.nats: 送る',
  '線 mac.seat -> mac.state: 読む',
].join('\n');

/** Archify が描いたままの SVG。 */
export const RAW_PLACES = readFileSync(join(import.meta.dirname, 'fixtures', 'archify', 'architecture-draft-light.svg'), 'utf8');

/** commands/figure.ts と同じ順で整え、下書きの印を付けた SVG。 */
export function finishedPlaces(): string {
  const { json } = readDrafted(PLACES);
  const kind = drawKind(json);
  const tidy = tidySvg(kind.prepare(RAW_PLACES, json), { prefix: 'fig-t', version: 'v3.3.2', center: kind.center, tightMasks: kind.tightMasks, ...(kind.style === undefined ? {} : { style: kind.style }) });
  return kind.finish(tidy, json).svg.replace('<svg ', '<svg data-drafted="" ');
}
