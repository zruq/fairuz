import { lingui } from '@lingui/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, normalize, resolve } from 'node:path';
import type { Plugin } from 'vite-plus';
import { defineConfig } from 'vite-plus';
import { fairuzForOurs } from './fairuz-for-ours.ts';

/**
 * Excalidraw loads its fonts at runtime from `window.EXCALIDRAW_ASSET_PATH`. Ship them with the
 * app under `excalidraw/fonts/` (served in dev, copied on build) so whiteboards work offline and
 * never fetch from a CDN.
 */
function excalidrawFonts(): Plugin {
  // The package entry is dist/prod/index.js; its fonts sit next to it.
  const entry = createRequire(import.meta.url).resolve('@excalidraw/excalidraw');
  const fontsDir = join(dirname(entry), 'fonts');
  let outDir = 'dist';
  return {
    name: 'fairuz-excalidraw-fonts',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use('/excalidraw/fonts', (req, res, next) => {
        const rel = normalize(decodeURIComponent((req.url ?? '').split('?')[0] ?? ''));
        const file = join(fontsDir, rel);
        if (!file.startsWith(fontsDir) || !existsSync(file) || !statSync(file).isFile()) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'font/woff2');
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      cpSync(fontsDir, join(outDir, 'excalidraw', 'fonts'), { recursive: true });
    },
  };
}

/**
 * Excalidraw names each font a second time, at a CDN. The policy of the window refuses those
 * (`index.html`) and says so for every one of them, whenever a board opens. So it is our own again.
 */
function excalidrawWithoutCdn(): Plugin {
  return {
    name: 'fairuz-excalidraw-without-cdn',
    transform: {
      filter: { id: /@excalidraw[\\/]excalidraw[\\/]dist[\\/]/, code: 'https://esm.sh/' },
      handler(code) {
        const ours = 'new URL("excalidraw/", document.baseURI).href';
        const changed = code.replace(/`https:\/\/esm\.sh\/[^;]*?\/dist\/prod\/`/, () => ours);
        if (changed.includes('https://esm.sh/')) {
          this.error('Excalidraw names its fonts at a CDN in another way than before.');
        }
        return { code: changed, map: null };
      },
    },
  };
}

/**
 * `:dir()` goes by the text of an element (`dir="auto"`), and `:lang()` by the language of the
 * interface. The build must not make the second of the first, as it does for older browsers.
 */
function keepsDir(): Plugin {
  return {
    name: 'fairuz-keeps-dir',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
          // What Lightning CSS writes instead: every language from right to left, by the alphabet.
          if (file.source.toString().includes(':lang(ae')) {
            this.error(
              `${file.fileName} has “:lang()” in place of “:dir()”. See css.lightningcss.`,
            );
          }
        }
      },
    },
  };
}

/** `Features.DirSelector` of Lightning CSS, which is not a package of ours. */
const DIR_SELECTOR = 4;

export default defineConfig({
  css: {
    // For what makes the CSS small. A newer `build.cssTarget` would do it too, but then it also
    // writes `animation-timeline` into `animation`, where Chromium does not take it.
    lightningcss: { exclude: DIR_SELECTOR },
  },
  // Vite puts packages together beforehand for `pnpm dev`, without the plugins below.
  optimizeDeps: { rolldownOptions: { plugins: [excalidrawWithoutCdn()] } },
  plugins: [
    fairuzForOurs(),
    // TanStack Router plugin MUST come before react()
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
      generatedRouteTree: './src/route-tree.gen.ts',
      quoteStyle: 'single',
      semicolons: true,
    }),
    react(),
    // Compiles Lingui macros (`t`, `<Trans>`, `msg`, `plural`) natively and `.po` imports to JS.
    // `cwd` pins config discovery to this app when tests run from the workspace root.
    lingui({ cwd: import.meta.dirname, macroTransform: true }),
    tailwindcss(),
    excalidrawFonts(),
    excalidrawWithoutCdn(),
    keepsDir(),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: 'vendor-tanstack',
              test: /node_modules[\\/]@tanstack[\\/]/,
              priority: 25,
            },
            {
              name: 'vendor-katex',
              test: /node_modules[\\/]katex[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-pdfium',
              test: /node_modules[\\/]@embedpdf[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-ui',
              test: /node_modules[\\/](@base-ui|@lingui|zod|zustand|marked)[\\/]/,
              priority: 15,
            },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  test: {
    environment: 'node',
    // The ones of our plugins use what this app is built with.
    include: ['src/**/*.test.{ts,tsx}', '../../plugins/!(node_modules)/**/*.test.{ts,tsx}'],
  },
});
