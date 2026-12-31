// 試験の一式が固まった時に、走っていた file と試験の名を log に残す報告（vitest.config.ts の reporters。台帳 #3058）。
// AI の道具から流すと、vitest は file ごとの行を出さない形（minimal）を選ぶので、固まって外から止められた回は、どの file かが log に残らない。
// file と試験の始まり・終わりが STALL_MS の間 1 つも届かなければ、終わっていない file を stderr に 1 度出す。進んでいる回には何も出さない。
import type { Reporter, TestCase, TestModule } from 'vitest/node';

/**
 * 進みが無いとみなす長さ（ミリ秒）。process を起こす試験の限り（PROCESS_TIMEOUT の 30 秒）より長く、軽い割り当ての 1 回の上限（5 分）より短くする。
 * 本物の Chrome を起こす試験（CHROME_TIMEOUT の 180 秒）だけが残っている時は、固まっていなくても出ることがある。
 */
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

  /**
   * 出す字。file の名は、file の中身が流れるより前に worker が送るので正しい。試験の始まりと終わりは、worker が 100 ms ごとにまとめて送るので、
   * すぐ終わる試験の後で同期のまま止まると、止まった試験の始まりが届かず、前に終わった試験の名が残る。
   */
  private report(): string {
    const head = `試験が ${STALL_MS / 1000} 秒の間進んでいない。`;
    if (this.running.size === 0) return `${head}走っている file は無い（globalSetup・worker の起こし・file の後の片付けのどれかで止まっている）\n`;
    const files = [...this.running].map(([file, tests]) => `  ${file}: ${tests.size === 0 ? '走っている試験の名は届いていない' : `始まりの届いた試験 ${[...tests].join('、')}`}\n`);
    return `${head}終わっていない file ${files.length} つ（試験の名は、止まった試験より前の試験のことがある）:\n${files.join('')}`;
  }
}
