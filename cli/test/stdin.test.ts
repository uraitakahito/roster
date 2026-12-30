// hook の標準入力を読む（stdin.ts。local-24 の続き。台帳 #2866）。
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, constants, mkdtempSync, openSync, realpathSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { withoutRosterEnv } from '../src/env.ts';
import { readStdinSync } from '../src/stdin.ts';

const ROSTER = realpathSync(join(import.meta.dirname, '..', 'bin', 'roster'));

/**
 * 非同期（O_NONBLOCK）の標準入力で roster guard を起こし、delayMs の後に input を書いて閉じる。終了コードと stderr を返す。
 * Codex CLI が hook に渡す標準入力の形（台帳 #2866）を、FIFO を O_NONBLOCK で開いて作る（同じ開きを子が受け継ぐので、子の fd 0 も非同期になる）。
 */
async function guardWithNonblockingStdin(input: string, delayMs: number): Promise<{ status: number | null, stderr: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'roster-stdin-'));
  const fifo = join(dir, 'in');
  expect(spawnSync('mkfifo', [fifo]).status).toBe(0);
  const reader = openSync(fifo, constants.O_RDONLY | constants.O_NONBLOCK);
  const writer = openSync(fifo, constants.O_WRONLY);
  // 止めた記録（guard.jsonl）を、roster を動かす環境の本物の状態の folder でなく、一時の folder に書かせる。
  const env = { ...withoutRosterEnv(process.env), XDG_STATE_HOME: join(dir, 'state') };
  const child = spawn(ROSTER, ['guard'], { cwd: dir, env, stdio: [reader, 'ignore', 'pipe'] });
  closeSync(reader);
  let stderr = '';
  child.stderr!.on('data', (d: Buffer) => {
    stderr += d.toString();
  });
  const done = new Promise<number | null>(res => child.on('exit', code => res(code)));
  await new Promise(res => setTimeout(res, delayMs));
  try {
    writeSync(writer, input);
  }
  catch {
    // 直しの前の guard は、字が届く前に EAGAIN で終わるので、書くと EPIPE になる（終わり方は status と stderr で見る）。
  }
  closeSync(writer);
  return { status: await done, stderr };
}

describe('hook の標準入力', () => {
  test('非同期の標準入力に字が遅れて届いても、guard は EAGAIN で止めずに読んで判じる（台帳 #2866 の再現）', async () => {
    const r = await guardWithNonblockingStdin(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }), 500);
    expect(r.stderr).not.toContain('EAGAIN');
    expect(r.status, r.stderr).toBe(0);
  }, 30_000);

  /** 読む手の作り物: 'EAGAIN' の段は EAGAIN を投げ、ほかの段はその字を buffer に書く（空の字は終わり）。 */
  const scripted = (steps: string[]) => (_fd: number, buffer: Buffer): number => {
    const step = steps.shift() ?? '';
    if (step === 'EAGAIN') throw Object.assign(new Error('EAGAIN: resource temporarily unavailable, read'), { code: 'EAGAIN' });
    return buffer.write(step);
  };

  test('EAGAIN の間は読み直し、書き手が閉じる（0）まで読む', () => {
    let slept = 0;
    const sleep = (): void => {
      slept += 1;
    };
    expect(readStdinSync(0, { read: scripted(['EAGAIN', 'EAGAIN', '{"tool_name":', 'EAGAIN', '"Bash"}', '']), sleep, now: () => 0 })).toBe('{"tool_name":"Bash"}');
    expect(slept).toBe(3);
  });

  test('字が届かないまま上限を越えたら投げる。字が届くと上限は数え直す。EAGAIN でない誤りはそのまま投げる', () => {
    let clock = 0;
    const sleep = (): void => {
      clock += 600;
    };
    const now = (): number => clock;
    expect(() => readStdinSync(0, { read: scripted(['EAGAIN', 'EAGAIN', 'EAGAIN', 'EAGAIN']), sleep, now, limitMs: 1000 })).toThrow(/標準入力が 1 秒の間届きません/);
    // 600 ずつ待つが、間に字が届くので、合わせて 1000 を越えても投げない。
    clock = 0;
    expect(readStdinSync(0, { read: scripted(['EAGAIN', 'a', 'EAGAIN', 'b', 'EAGAIN', 'c', '']), sleep, now, limitMs: 1000 })).toBe('abc');
    const badFd = (): number => {
      throw Object.assign(new Error('EBADF'), { code: 'EBADF' });
    };
    expect(() => readStdinSync(0, { read: badFd })).toThrow('EBADF');
  });

  test('複数の塊に分かれた UTF-8 の字も崩さない', () => {
    const bytes = Buffer.from('日本語の命令', 'utf8');
    const parts = [bytes.subarray(0, 4), bytes.subarray(4), Buffer.alloc(0)];
    const read = (_fd: number, buffer: Buffer): number => {
      const part = parts.shift() ?? Buffer.alloc(0);
      part.copy(buffer);
      return part.length;
    };
    expect(readStdinSync(0, { read })).toBe('日本語の命令');
  });
});
