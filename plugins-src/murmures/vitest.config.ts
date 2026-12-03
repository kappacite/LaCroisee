import { defineConfig } from 'vitest/config';

// `source` resolves workspace packages (@webgames/sdk, @webgames/engine) to their TypeScript sources.
export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
});
