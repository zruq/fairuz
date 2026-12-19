import { defineConfig } from 'vite-plus';

/** `vite-plus` comes from the root. Named in this package too, pnpm would install a second one. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
