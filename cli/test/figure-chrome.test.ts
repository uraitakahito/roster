// 寸法の検査の script（src/figure/check.ts の CHECK_SCRIPT）を、本物の Chrome で流す試験。
// Chrome の要る試験なので、CI（Chrome が無い）では飛ばし、Chrome のある手元でだけ流す。
// 図 1 つに Chrome を 3 度起こすので、重い時は 60 秒を越えた。限りは limits.ts（AI-68）。
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { figureShot } from '../src/commands/figure.ts';
import { exec } from '../src/exec.ts';
import { clearLaneRules } from '../src/figure/clear.ts';
import { tidySvg } from '../src/figure/tidy.ts';
import { world } from './helpers.ts';
import { CHROME_TIMEOUT } from './limits.ts';

const CHROME = process.env.ROSTER_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'archify', 'workflow-light.svg'), 'utf8');
const SEQUENCE = readFileSync(join(import.meta.dirname, 'fixtures', 'archify', 'sequence-light.svg'), 'utf8');
const STYLE = '<style>:root{--bg:#fff;--fg:#1f2328;--mute:#59636e;--line:#d1d9e0;--card:#f6f8fa;--a:#1f6feb;--ok:#1a7f37;--mid:#bf8700;--ng:#cf222e}body{font:16px/1.75 system-ui,sans-serif}svg text{fill:var(--fg);font-family:inherit}</style>';

describe.skipIf(process.env.CI !== undefined || !existsSync(CHROME))('寸法の検査（本物の Chrome）', () => {
  /** 図 1 つの文書を書いて shot を打つ。傷が無ければ行を、あれば止まった字を返す。 */
  function shot(svg: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-figure-chrome-')));
    writeFileSync(join(dir, 'out.html'), `<html><head>${STYLE}</head><body>${svg}</body></html>`);
    const ctx = { ...world().tpm, exec, env: { ...process.env, ROSTER_CHROME: CHROME } };
    try {
      return figureShot(ctx, join(dir, 'out.html'), { dir: join(dir, 'png') }).join('\n');
    }
    catch (e) {
      return (e as Error).message;
    }
  }
  const tidy = tidySvg(FIXTURE, { prefix: 'fig-a', version: 'v3.3.2' });

  test('整えた図は傷 0 件', () => {
    expect(shot(tidy)).toContain('寸法の検査 0 件');
  }, CHROME_TIMEOUT);

  test('箱を狭めた図は「はみ出し」で止まる', () => {
    const narrow = tidy.replace(/(<g [^>]*data-node-id="val"[^>]*>)([\s\S]*?)(<\/g>)/, (_m, head: string, body: string, tail: string) => head + body.replace(/width="[0-9.]+"/g, 'width="40"') + tail);
    expect(shot(narrow)).toMatch(/はみ出し: 検査と直し（箱 val）/);
  }, CHROME_TIMEOUT);

  test('字を小さくした図は「小さい字」で止まる', () => {
    expect(shot(tidy.replace(/font-size="10\.6"/, 'font-size="7"'))).toMatch(/小さい字: /);
  }, CHROME_TIMEOUT);

  // 帯の枠線との傷は助言（止めない）。t-69tc。
  const onRule = tidy.replace('x="187.8" y="98.6"', 'x="187.8" y="148.6"').replace('x="204.75" y="109"', 'x="204.75" y="159"');

  test('線の字の地を帯の枠線が通る図は、助言を出して通る。clearLaneRules の後は出ない', () => {
    expect(shot(onRule)).toMatch(/寸法の検査 0 件・助言 1 件\n {2}- 助言: 線の字が帯の枠線に載る: JSON\n/);
    expect(shot(clearLaneRules(onRule).svg)).toMatch(/寸法の検査 0 件\n/);
  }, CHROME_TIMEOUT);

  // sequence の注の地は、注の群の中の字と組にする（矢印の字と組にしない）。t-caw5。
  const sequence = tidySvg(SEQUENCE, { prefix: 'fig-s', version: 'v3.3.2', notes: [undefined, '受けずに進めるなら roster review allow。要れば Product Manager に聞く'] });

  test('整えた sequence の図は傷 0 件。注の地を狭めると、注の字が「線の字が地からはみ出す」で止まる', () => {
    expect(shot(sequence)).toContain('寸法の検査 0 件');
    const narrow = sequence.replace(/(data-graph-role="message-note-background" [^>]*?)width="[0-9.]+"/, '$1width="20"');
    expect(shot(narrow)).toMatch(/線の字が地からはみ出す: 受けずに進めるなら/);
  }, CHROME_TIMEOUT);

  test('線が帯の枠線と近く平行に走る図は「線が帯の枠線の際を走る」の助言を出す', () => {
    expect(shot(tidy.replace('data-composition-points="291,243;337.8,243"', 'data-composition-points="291,178;337.8,178"'))).toMatch(/- 助言: 線が帯の枠線の際を走る: /);
  }, CHROME_TIMEOUT);
});
