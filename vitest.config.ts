import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  // vitest's default exclude already skips node_modules
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx}', 'plugins-src/*/**/*.test.{ts,tsx}'],
    globalSetup: ['packages/server/test/global-setup.ts'],
  },
});
