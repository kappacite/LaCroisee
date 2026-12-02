import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['packages/*/test/**/*.test.ts', 'plugins-src/*/test/**/*.test.ts'] },
});
