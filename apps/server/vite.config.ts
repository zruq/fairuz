import { defineConfig } from 'vite-plus';

export default defineConfig({
  pack: {
    entry: [
      'src/index.ts',
      'src/cli.ts',
      'src/page-reader/worker.ts',
      'src/sandbox/pyodide-worker.ts',
    ],
    format: ['esm'],
    dts: false,
    clean: true,
    platform: 'node',
    deps: {
      // Every package goes in the bundle: the installed app has no `node_modules` but what
      // `apps/desktop/electron-builder.yml` copies, which is loaded from disk by path.
      alwaysBundle: [
        '@embedpdf/pdfium',
        '@fairuz/contracts',
        '@fairuz/plugins/api-names',
        '@fairuz/plugins/ours',
        '@mozilla/readability',
        'chardet',
        'domhandler',
        'fflate',
        'htmlparser2',
        'jpeg-js',
        'katex',
        'linkedom',
        'marked',
        'perfect-freehand',
        'sucrase',
        'ws',
        'yauzl',
        'yazl',
        'zod',
      ],
      neverBundle: [
        '@fontsource/stix-two-math',
        '@fontsource-variable/*',
        '@tesseract.js-data/ara',
        '@tesseract.js-data/fra',
        'd3',
        'pyodide',
        'tesseract.js-core',
      ],
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/testing/no-real-clis.ts'],
  },
});
