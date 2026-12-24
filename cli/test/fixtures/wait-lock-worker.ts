// 試験（wait-send.test.ts）が別の process として起こす: 待ちの鍵（wait-send.ts の takeWaitLock）を取っては、番号の file を 1 つ増やし、
// 採った番号を 1 行書く、を count 回する。使い方: node wait-lock-worker.ts <状態の folder> <回数> <採った番号を書く file>
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dropWaitLock, takeWaitLock } from '../../src/wait-send.ts';

const [dir = '', count = '0', out = ''] = process.argv.slice(2);
const ctx = { state: { dir } } as Parameters<typeof takeWaitLock>[0];
const seq = join(dir, 'wait', 'seq-test.txt');
for (let i = 0; i < Number(count); i += 1) {
  const held = takeWaitLock(ctx, 10_000);
  try {
    const n = (existsSync(seq) ? Number(readFileSync(seq, 'utf8')) : 0) + 1;
    writeFileSync(seq, String(n));
    appendFileSync(out, `${n}\n`);
  }
  finally {
    dropWaitLock(held);
  }
}
