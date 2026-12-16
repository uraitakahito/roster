// 関わりの図（やりとり・状態）の試験の見本: 下書きと、それを Archify が描いた SVG。SVG は、印（meta.drafted）の無い JSON を roster figure svg で描き、整えた分（style・大きくした字・id の頭）を戻した物。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { drawKind } from '../src/figure/draw.ts';
import { readDrafted } from '../src/figure/kinds.ts';
import { tidySvg } from '../src/figure/tidy.ts';

export const TALK = [
  '種類: やりとり',
  '題: 頼みと判定',
  '相手 se: 課題のメンバー | 新',
  '相手 st: レビュー | 今',
  '相手 prog: TPM | 中',
  '線 se -> st: roster ask review',
  '注: 居なければ起こす。居れば頼みをじかに送り、済むまで待つ',
  '線 st -> se: 判定 | 戻り',
  '区切り: 受けない時だけ',
  '線 se -> prog: 上げる | 誤り',
  '区切り終わり',
].join('\n');

export const STATES = [
  '種類: 状態',
  '題: 行の状態',
  '道: none -> pending -> done',
  '状態 none: 行が無い | | 始',
  '状態 pending: 未 | pending | 中',
  '状態 done: 済み | done | 良',
  '状態 gone: やめた | | 悪',
  '線 none -> pending: 先に置く',
  '線 pending -> done: 書けた',
  '線 pending -> gone: 書けて無い',
].join('\n');

export type TalkType = 'talk' | 'states';

/** Archify が描いたままの SVG。 */
export function rawSvg(type: TalkType): string {
  return readFileSync(join(import.meta.dirname, 'fixtures', 'archify', type === 'talk' ? 'sequence-draft-light.svg' : 'lifecycle-light.svg'), 'utf8');
}

/** commands/figure.ts と同じ順で整え、下書きの印を付けた SVG。 */
export function finished(type: TalkType): string {
  const { json } = readDrafted(type === 'talk' ? TALK : STATES);
  const kind = drawKind(json);
  const tidy = tidySvg(kind.prepare(rawSvg(type), json), { prefix: 'fig-t', version: 'v3.3.2', notes: kind.notes(json), center: kind.center, tightMasks: kind.tightMasks, ...(kind.style === undefined ? {} : { style: kind.style }), ...(kind.noteSlack === undefined ? {} : { noteSlack: kind.noteSlack }) });
  return kind.finish(tidy, json).svg.replace('<svg ', '<svg data-drafted="" ');
}
