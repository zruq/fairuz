import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: [
    {
      entry: ['src/start.ts'],
      format: ['esm'],
      dts: false,
      clean: true,
      platform: 'node',
      deps: {
        alwaysBundle: ['@fairuz/contracts', '@fairuz/contracts/in-page', 'zod', 'electron-updater'],
        neverBundle: ['electron'],
      },
    },
    {
      entry: ['src/preload.ts'],
      format: ['cjs'],
      dts: false,
      clean: false,
      platform: 'node',
      deps: {
        neverBundle: ['electron'],
      },
    },
  ],
  test: {
    environment: 'node',
    include: ['{src,scripts}/**/*.test.ts'],
  },
});
