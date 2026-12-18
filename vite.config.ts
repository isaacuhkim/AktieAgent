import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const apiTarget = process.env.API_TARGET || 'http://127.0.0.1:3000';

export default defineConfig({
  root: path.resolve(rootDir, 'web'),
  plugins: [react()],
  resolve: {
    alias: {
      '@core': path.resolve(rootDir, 'core'),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: path.resolve(rootDir, 'dist/web'),
    emptyOutDir: true,
    sourcemap: false,
  },
});
