import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  resolve: { conditions: ['source', 'module', 'browser', 'development|production'] },
  server: { proxy: { '/api': target, '/plugins': target, '/ws': { target, ws: true } } },
  build: { outDir: 'dist', assetsInlineLimit: 0 },
});
