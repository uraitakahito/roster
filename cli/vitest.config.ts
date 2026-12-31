import { configDefaults, defineConfig } from 'vitest/config';
import { StallReporter } from './test/stall-reporter.ts';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['test/global-setup.ts'],
    setupFiles: ['test/setup.ts'],
    // 既定の報告に、固まった時だけ走っていた file の名を出す報告を足す（test/stall-reporter.ts）。
    reporters: [...configDefaults.reporters, new StallReporter()],
  },
});
