// 試験の一式が固まった時に、走っていた file と試験の名を log に残す報告（vitest.config.ts の reporters。台帳 #3058）。
// AI の道具から流すと、vitest は file ごとの行を出さない形（minimal）を選ぶので、固まって外から止められた回は、どの file かが log に残らない。
// file と試験の始まり・終わりが STALL_MS の間 1 つも届かなければ、終わっていない file を stderr に 1 度出す。進んでいる回には何も出さない。
import type { Reporter, TestCase, TestModule } from 'vitest/node';

/** 進みが無いとみなす長さ（ミリ秒）。process を起こす試験の限り（PROCESS_TIMEOUT の 30 秒）より長く、軽い割り当ての 1 回の上限（5 分）より短くする。 */
export const STALL_MS = 60_000;

export class StallReporter implements Reporter {
  /** worker に渡した後、まだ終わっていない file と、その中で始まって終わっていない試験の名。 */
  private readonly running = new Map<string, Set<string>>();
  private timer: NodeJS.Timeout | undefined;
  private readonly write: (text: string) => void;

  constructor(write: (text: string) => void = text => void process.stderr.write(text)) {
    this.write = write;
  }

  onTestRunStart(): void {
    this.running.clear();
    this.progress();
  }

  onTestModuleQueued(module: TestModule): void {
    this.running.set(module.relativeModuleId, new Set());
    this.progress();
  }

  onTestCaseReady(test: TestCase): void {
    this.running.get(test.module.relativeModuleId)?.add(test.fullName);
    this.progress();
  }

  onTestCaseResult(test: TestCase): void {
    this.running.get(test.module.relativeModuleId)?.delete(test.fullName);
    this.progress();
  }

  onTestModuleEnd(module: TestModule): void {
    this.running.delete(module.relativeModuleId);
    this.progress();
  }

  onTestRunEnd(): void {
    clearTimeout(this.timer);
  }

  /** 進んだので、数え直す。unref は、この時計だけで process を残さないため。 */
  private progress(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.write(this.report());
    }, STALL_MS).unref();
  }

  private report(): string {
    const files = [...this.running].map(([file, tests]) => `  ${file}: ${tests.size === 0 ? '走っている試験の名は届いていない' : [...tests].join('、')}\n`);
    return `試験が ${STALL_MS / 1000} 秒の間進んでいない。終わっていない file ${files.length} つ:\n${files.join('')}`;
  }
}
