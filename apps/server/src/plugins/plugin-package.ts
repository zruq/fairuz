import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { Unzip, UnzipInflate, type Zippable, zipSync } from 'fflate';
import { PluginProblem } from './plugin-code.ts';
import { partsOf } from './plugin-files.ts';
import { ERRORS_FILE, JSON_FILE } from './plugin-folder.ts';

const MOST_ZIPPED_BYTES = 100_000_000;
const MOST_BYTES = 200_000_000;
const MOST_FILES = 2_000;
/** Unzipped at once. At most a thousand times as much comes out. */
const PIECE_BYTES = 64 * 1024;

/** What systems and tools put beside the files of somebody. */
const LEFT_OUT = /(?:^|\/)(?:__MACOSX|\.git|\.DS_Store|Thumbs\.db)(?:\/|$)/;

/**
 * Puts the plugin in a zip file into a new folder. It can be the whole file, or a folder in it, as
 * in what GitHub makes. A link in it becomes an ordinary file, so nothing leads out of the folder.
 */
export function unpackPlugin(zipPath: string, folder: string): void {
  if (statSync(zipPath).size > MOST_ZIPPED_BYTES) throw tooMuch();
  let files: Map<string, Uint8Array>;
  try {
    files = filesIn(readFileSync(zipPath));
  } catch (err) {
    if (err instanceof PluginProblem) throw err;
    throw new PluginProblem(`It can't be opened: ${(err as Error).message}`, 'plugin_not_one');
  }

  const top = [...files.keys()]
    .filter((name) => posix.basename(name) === JSON_FILE)
    .sort((a, b) => a.split('/').length - b.split('/').length)[0];
  if (!top) throw new PluginProblem(`There is no ${JSON_FILE} in it.`, 'plugin_not_one');
  const start = top.slice(0, -JSON_FILE.length);

  for (const [name, content] of files) {
    if (!name.startsWith(start)) continue;
    const file = name.slice(start.length);
    if (file === ERRORS_FILE) continue;
    if (
      file.split('/').some((part) => !part || part === '.' || part === '..' || /[:\0]/.test(part))
    ) {
      throw new PluginProblem(`A file in it has a name that can't be used: ${name}`);
    }
    const path = join(folder, file);
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    } catch (err) {
      const { code = '' } = err as NodeJS.ErrnoException;
      if (!['EEXIST', 'ENOTDIR', 'EISDIR'].includes(code)) throw err;
      throw new PluginProblem(`There is both a file and a folder with one name in it: ${name}`);
    }
  }
}

/** The other way round: the folder in a zip file, as somebody else can add it. */
export function packPlugin(folder: string, id: string, zipPath: string): void {
  const files: Zippable = {};
  for (const part of partsOf(folder)) {
    if (part !== ERRORS_FILE) files[`${id}/${part}`] = readFileSync(join(folder, part));
  }
  mkdirSync(dirname(zipPath), { recursive: true });
  writeFileSync(zipPath, zipSync(files));
}

/** What a zip file says about its own size is not to be trusted, so this counts what comes out. */
function filesIn(zip: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  let count = 0;
  const unzip = new Unzip((file) => {
    if (++count > MOST_FILES) throw tooMuch();
    const name = file.name.replaceAll('\\', '/');
    if (name.endsWith('/') || LEFT_OUT.test(name)) return;
    const parts: Uint8Array[] = [];
    file.ondata = (err, part, isLast) => {
      if (err) throw err;
      bytes += part.length;
      if (bytes > MOST_BYTES) throw tooMuch();
      parts.push(part);
      if (isLast) files.set(name, Buffer.concat(parts));
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let at = 0; at < zip.length; at += PIECE_BYTES) {
    unzip.push(zip.subarray(at, at + PIECE_BYTES), at + PIECE_BYTES >= zip.length);
  }
  return files;
}

const tooMuch = () =>
  new PluginProblem(
    `There is more in it than ${MOST_FILES} files or ${MOST_BYTES / 1_000_000} MB.`,
    'plugin_too_large',
  );
