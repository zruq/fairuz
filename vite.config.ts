import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    singleQuote: true,
    semi: true,
    printWidth: 100,
    ignorePatterns: [
      'dist/**',
      'notes/**',
      'docs/**',
      'skills/**',
      'AGENTS.md',
      'README.md',
      'pnpm-lock.yaml',
      '**/*.gen.ts',
    ],
  },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    ignorePatterns: ['dist/**', 'notes/**', '**/*.gen.ts'],
  },
  test: {
    // Vitest hands projects nothing of what stands here, so each gets the limit on top of its own
    // `vite.config.ts`. The usual 5 s are too few for some while the machine is busy, and so is the
    // 1 s that `expect.poll` waits.
    projects: [
      'packages/brand',
      'packages/contracts',
      'apps/server',
      'apps/web',
      'apps/desktop',
      'apps/reports',
    ].map((root) => ({
      root,
      extends: `./${root}/vite.config.ts`,
      test: {
        name: `@fairuz/${root.split('/')[1]}`,
        testTimeout: 15_000,
        expect: { poll: { timeout: 10_000 } },
        setupFiles: [`${import.meta.dirname}/apps/web/src/testing/wait-longer.ts`],
      },
    })),
  },
});
