/**
 * Puts the packages of the Python sandbox into `python-packages/`, which goes into the app. They are
 * built for one version of Pyodide and are not on npm. `pyodide-lock.json`, which comes from npm, has
 * the checksum of each. Runs after `pnpm install`, where it only warns, and with `--strict` before a
 * build. When all of them are there, it asks the web for nothing.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { PYTHON_PACKAGES } from '../src/sandbox/python-packages.ts';

interface LockedPackage {
  file_name: string;
  sha256: string;
  depends: string[];
}

const TRIES = 3;
const TIMEOUT_MS = 120_000;

const outDir = resolve(import.meta.dirname, '../python-packages');
const pyodideDir = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'));
const readJson = (name: string): unknown =>
  JSON.parse(readFileSync(join(pyodideDir, name), 'utf8'));
const { version } = readJson('package.json') as { version: string };
const { packages } = readJson('pyodide-lock.json') as { packages: Record<string, LockedPackage> };

const wanted = new Map<string, LockedPackage>();
function want(name: string): void {
  const found = packages[name];
  if (!found) throw new Error(`Pyodide ${version} has no package ${name}`);
  if (wanted.has(name)) return;
  wanted.set(name, found);
  found.depends.forEach(want);
}
PYTHON_PACKAGES.forEach(want);

const isRight = (bytes: Uint8Array, { sha256 }: LockedPackage) =>
  createHash('sha256').update(bytes).digest('hex') === sha256;

function isThere(entry: LockedPackage): boolean {
  try {
    return isRight(readFileSync(join(outDir, entry.file_name)), entry);
  } catch {
    return false;
  }
}

async function download(entry: LockedPackage): Promise<void> {
  const url = `https://cdn.jsdelivr.net/pyodide/v${version}/full/${entry.file_name}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) throw new Error(`${url} answered ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (!isRight(bytes, entry)) throw new Error(`${url} is not what the lock file says`);
      const path = join(outDir, entry.file_name);
      writeFileSync(`${path}.partial`, bytes);
      renameSync(`${path}.partial`, path);
      return;
    } catch (err) {
      if (attempt === TRIES) throw err;
    }
  }
}

try {
  mkdirSync(outDir, { recursive: true });
  const names = new Set([...wanted.values()].map((entry) => entry.file_name));
  // Those of another version, or half of one.
  for (const file of readdirSync(outDir)) if (!names.has(file)) rmSync(join(outDir, file));
  const missing = [...wanted.values()].filter((entry) => !isThere(entry));
  await Promise.all(missing.map(download));
  if (missing.length > 0) console.log(`Python packages: got ${missing.length} of ${wanted.size}`);
} catch (err) {
  if (process.argv.includes('--strict')) throw err;
  console.warn(
    'Python packages could not be downloaded, so the sandbox has only the standard library. Try again with `pnpm --filter @fairuz/server python-packages`.',
    err,
  );
}
