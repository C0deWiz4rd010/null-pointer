import { defineConfig, loadEnv } from 'vite';
import { serviceWorkerPlugin } from './tools/pwa';

export default defineConfig(({ mode }) => ({
  // Override with VITE_BASE=/ for local previews or non-Pages hosting.
  base: loadEnv(mode, '.', 'VITE_').VITE_BASE ?? '/null-pointer/',
  plugins: [serviceWorkerPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: { pixi: ['pixi.js'] },
      },
    },
    chunkSizeWarningLimit: 700,
  },
  test: {
    environment: 'node',
    coverage: {
      reporter: ['text', 'html'],
    },
  },
}));
