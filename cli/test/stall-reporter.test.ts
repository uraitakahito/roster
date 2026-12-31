// 固まった時に、走っていた file の名を残す報告（stall-reporter.ts。台帳 #3058）。
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { TestCase, TestModule } from 'vitest/node';
import { STALL_MS, StallReporter } from './stall-reporter.ts';

const file = (relativeModuleId: string): TestModule => ({ relativeModuleId }) as TestModule;
const testCase = (module: TestModule, fullName: string): TestCase => ({ module, fullName }) as TestCase;

let out: string[];
let reporter: StallReporter;
beforeEach(() => {
  vi.useFakeTimers();
  out = [];
  reporter = new StallReporter(text => out.push(text));
  reporter.onTestRunStart();
});
afterEach(() => {
  vi.useRealTimers();
});

test('進みが止まったら、終わっていない file と試験の名だけを 1 度出す', () => {
  const [done, stuck, silent] = [file('test/done.test.ts'), file('test/stuck.test.ts'), file('test/silent.test.ts')];
  for (const f of [done, stuck, silent]) reporter.onTestModuleQueued(f);
  const [first, second] = [testCase(stuck, '組 > 1 つ目'), testCase(stuck, '組 > 2 つ目')];
  reporter.onTestCaseReady(first);
  reporter.onTestCaseResult(first);
  reporter.onTestCaseReady(second);
  reporter.onTestModuleEnd(done);
  vi.advanceTimersByTime(STALL_MS * 3);
  expect(out).toEqual([
    '試験が 60 秒の間進んでいない。終わっていない file 2 つ（試験の名は、止まった試験より前の試験のことがある）:\n'
    + '  test/stuck.test.ts: 始まりの届いた試験 組 > 2 つ目\n'
    + '  test/silent.test.ts: 走っている試験の名は届いていない\n',
  ]);
});

test('file が 1 つも走っていない時に止まったら、file の外で止まっていると出す', () => {
  const f = file('test/done.test.ts');
  reporter.onTestModuleQueued(f);
  reporter.onTestModuleEnd(f);
  vi.advanceTimersByTime(STALL_MS);
  expect(out).toEqual(['試験が 60 秒の間進んでいない。走っている file は無い（globalSetup・worker の起こし・file の後の片付けのどれかで止まっている）\n']);
});

test('進んでいる間と、回が終わった後は何も出さない', () => {
  const f = file('test/slow.test.ts');
  reporter.onTestModuleQueued(f);
  for (const name of ['a', 'b', 'c']) {
    vi.advanceTimersByTime(STALL_MS - 1);
    reporter.onTestCaseReady(testCase(f, name));
    vi.advanceTimersByTime(STALL_MS - 1);
    reporter.onTestCaseResult(testCase(f, name));
  }
  reporter.onTestModuleEnd(f);
  reporter.onTestRunEnd();
  vi.advanceTimersByTime(STALL_MS * 2);
  expect(out).toEqual([]);
});
