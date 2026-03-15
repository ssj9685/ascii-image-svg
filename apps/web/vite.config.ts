import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = resolve(__filename, '..');

export default defineConfig({
  root: __dirname,
  resolve: {
    alias: {
      '@core': resolve(__dirname, '../../packages/core/src')
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true
  }
});
