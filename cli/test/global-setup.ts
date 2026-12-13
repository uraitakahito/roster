// 試験の 1 回ごとの一時の folder（vitest.config.ts の globalSetup）。
// 試験は mkdtempSync(join(tmpdir(), …)) で一時の folder を作り、多くは消さない。roster を動かす環境の $TMPDIR に残ると、
// 回すたびに 2000 ほど増え（2026-12-04 に 88 万）、tmpdir() を読む試験と、同じ $TMPDIR を使うほかの session が遅くなる（AI-68）。
// 回の初めに $TMPDIR の下へ 1 つ作って worker と子の process に渡し、終わりに丸ごと消す。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default function setup(): () => void {
  const before = process.env.TMPDIR;
  const dir = mkdtempSync(join(tmpdir(), 'roster-vitest-'));
  // worker は globalSetup の後に起こされ、この環境を受け継ぐ。os.tmpdir() は呼ぶたびに $TMPDIR を読む。
  process.env.TMPDIR = dir;
  return () => {
    // 片付けの後に親の process で tmpdir() を呼ぶ物が、消した folder を受けないように戻す（review-1 の提案 3）。
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    catch (e) {
      // 試験が裏に起こした process（git の maintenance など）がまだ書いていると、消し切れないことがある。回は落とさない。
      console.warn(`一時の folder を消し切れなかった: ${dir}: ${String(e)}`);
    }
  };
}
