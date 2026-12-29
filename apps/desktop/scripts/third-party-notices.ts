/**
 * Writes `build/THIRD_PARTY_NOTICES.txt`, which ships with the app: the license of every npm
 * package the app depends on, plus `notices/*.txt` for code those packages contain but do not
 * credit themselves. Electron's and Chromium's own license files are added by electron-builder.
 *
 * The npm part lists all production dependencies, so it may name a few that end up unused.
 */
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

interface LicensedPackage {
  name: string;
  license: string;
  homepage?: string;
  author?: string;
  paths: string[];
}

const desktopDir = resolve(import.meta.dirname, '..');
const repoRoot = resolve(desktopDir, '../..');
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense)/i;
const RULE = '='.repeat(80);

/** The standard text, for packages that say they are MIT but leave the text out. */
const MIT_TERMS = readFileSync(join(repoRoot, 'LICENSE'), 'utf8')
  .replace(/^[\s\S]*?(?=Permission is hereby granted)/, '')
  .trim();

/** In the built stylesheet, but a build tool to pnpm. */
const BUNDLED_DEV_DEPENDENCIES = ['tailwindcss'];
/** Their license texts are in `notices/`, because the packages do not include them. */
const COVERED_BY_EXTRA_NOTICES = ['pyodide'];

function readPackage(dir: string): LicensedPackage & { version: string } {
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license?: string;
    homepage?: string;
  };
  return {
    name: manifest.name,
    version: manifest.version,
    license: manifest.license ?? 'Unknown',
    homepage: manifest.homepage,
    paths: [dir],
  };
}

const byLicense = JSON.parse(
  // Without `--recursive`, pnpm looks only at the root, which has nothing for production.
  execSync('pnpm licenses list --recursive --prod --json', {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }),
) as Record<string, LicensedPackage[]>;
if (Object.keys(byLicense).length === 0) throw new Error('pnpm listed no licenses');

const packages = [
  ...Object.values(byLicense).flat(),
  ...BUNDLED_DEV_DEPENDENCIES.map((name) =>
    readPackage(resolve(desktopDir, '../web/node_modules', name)),
  ),
];

const sections = new Map<string, string>();
const unlicensed: string[] = [];
for (const entry of packages) {
  for (const dir of entry.paths) {
    const { version } = readPackage(dir);
    const id = `${entry.name} ${version}`;
    const texts = readdirSync(dir)
      .filter((file) => LICENSE_FILE.test(file))
      .toSorted()
      .map((file) => readFileSync(join(dir, file), 'utf8').trim());
    if (texts.length === 0) {
      if (entry.license === 'MIT') {
        texts.push(`Copyright (c) ${entry.author ?? `the ${entry.name} authors`}\n\n${MIT_TERMS}`);
      } else if (COVERED_BY_EXTRA_NOTICES.includes(entry.name)) {
        texts.push('The license text is in the first part of this file.');
      } else {
        unlicensed.push(`${id} (${entry.license})`);
        continue;
      }
    }
    // pnpm can list one package several times, once per set of peer dependencies.
    sections.set(
      id,
      [
        RULE,
        id,
        ...(entry.license === 'Unknown' ? [] : [`License: ${entry.license}`]),
        ...(entry.homepage ? [entry.homepage] : []),
        RULE,
        '',
        texts.join('\n\n'),
        '',
      ].join('\n'),
    );
  }
}

/** Those of the Python sandbox, which are zip files with their licenses inside. */
const serverDir = resolve(desktopDir, '../server');
const { unzipSync } = createRequire(join(serverDir, 'package.json'))('fflate') as {
  unzipSync: (
    bytes: Uint8Array,
    options: { filter: (file: { name: string }) => boolean },
  ) => Record<string, Uint8Array>;
};
const pythonDir = join(serverDir, 'python-packages');
const wheels = readdirSync(pythonDir).filter((file) => file.endsWith('.whl'));
if (wheels.length === 0) throw new Error('There are no Python packages: run `pnpm build` first');
for (const wheel of wheels) {
  const [name, version] = wheel.split('-');
  const texts = Object.entries(
    unzipSync(readFileSync(join(pythonDir, wheel)), {
      filter: ({ name: path }) =>
        !path.endsWith('.py') && LICENSE_FILE.test(path.slice(path.lastIndexOf('/') + 1)),
    }),
  ).map(([path, bytes]) => `${path}\n\n${new TextDecoder().decode(bytes).trim()}`);
  const id = `${name} ${version} (Python)`;
  if (texts.length === 0) unlicensed.push(id);
  else sections.set(id, [RULE, id, RULE, '', texts.join('\n\n'), ''].join('\n'));
}
if (unlicensed.length > 0) {
  throw new Error(`No license text found; add it to notices/: ${unlicensed.join(', ')}`);
}

const extraDir = join(desktopDir, 'notices');
const extras = readdirSync(extraDir)
  .toSorted()
  .map((file) => `${RULE}\n${readFileSync(join(extraDir, file), 'utf8').trim()}\n`);

const outDir = join(desktopDir, 'build');
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, 'THIRD_PARTY_NOTICES.txt'),
  [
    'Fairuz is under this license:',
    '',
    readFileSync(join(repoRoot, 'LICENSE'), 'utf8').trim(),
    '',
    RULE,
    'It includes the third-party software listed here, under the licenses that follow.',
    'Electron and Chromium come with their own files: LICENSE.electron.txt and LICENSES.chromium.html.',
    '',
    ...extras,
    ...[...sections].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, section]) => section),
  ].join('\n'),
);
console.log(`Third-party notices: ${sections.size} packages, ${extras.length} extra files`);
