import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // läuft in jedem Unterordner, z. B. koschi-tester.de/printlab/
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['manifold-3d'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
