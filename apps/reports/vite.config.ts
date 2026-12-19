import { defineConfig } from 'vite-plus';

/** `vite-plus` comes from the root, as in `packages/brand`. */
export default defineConfig({
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
