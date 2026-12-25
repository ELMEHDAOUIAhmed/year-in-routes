import { defineConfig } from 'vite';

export default defineConfig({
  worker: { format: 'es' }, // the map library's worker is an ES module
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
});
