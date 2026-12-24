import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { createContext, mailroomsClosed } from '../src/context.ts';

test('mailroomOf: 自分の space は mailroom と同じ口、ほかの space は space ごとに 1 度だけ作る', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'roster-ctx-')));
  // 口を作るだけで繋がない（NATS は使わない。繋ぐのは置く・読む時）。
  const ctx = createContext({ XDG_STATE_HOME: join(dir, 'state'), ROSTER_NATS_URL: 'nats://127.0.0.1:1' }, dir);
  const space = ctx.state.dir.split('/').at(-1) ?? '';
  try {
    expect(await ctx.mailroomOf(space)).toBe(await ctx.mailroom());
    const other = await ctx.mailroomOf('-Users-me-web');
    expect(other).not.toBe(await ctx.mailroom());
    expect(await ctx.mailroomOf('-Users-me-web')).toBe(other);
    // 宛名は space ごとに分かれる（相手の space の箱の TPM メンバーの受け手に置く）。
    expect(other.beacon?.('tpm').subject).toBe('roster.-Users-me-web.msg.tpm');
  }
  finally {
    await mailroomsClosed();
  }
});
