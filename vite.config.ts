import { defineConfig } from 'vite';
import { threeSlim } from './three-slim';

export default defineConfig({
  base: './',
  plugins: [threeSlim()],
  server: {
    port: 5173,
    host: true,
  },
  build: {
    target: 'es2020',
    minify: 'terser',
    terserOptions: { module: true, compress: { passes: 3, ecma: 2020, drop_console: ['warn'] } },
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
});
