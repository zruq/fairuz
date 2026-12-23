import { copyFile, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { removeLeftover } from '../managed-files.ts';
import { runProgram } from './run-program.ts';

const UNPACKING_MS = 20 * 60_000;

/** Where the program lies in a folder that LibreOffice was unpacked to. */
const PROGRAMS: Partial<Record<NodeJS.Platform, string>> = {
  linux: 'program/soffice',
  darwin: 'LibreOffice.app/Contents/MacOS/soffice',
  // The `.exe` beside it returns at once, without waiting for what it started.
  win32: 'program/soffice.com',
};

export const programIn = (folder: string, platform: NodeJS.Platform = process.platform): string =>
  join(folder, ...(PROGRAMS[platform] ?? 'program/soffice').split('/'));

/** The files in a `.deb`, which is an `ar` archive: names and sizes in plain text, then bytes. */
async function* partsOfDeb(path: string): AsyncGenerator<{ name: string; bytes: Buffer }> {
  const file = await open(path);
  try {
    const { size } = await file.stat();
    const read = async (at: number, length: number) =>
      (await file.read(Buffer.alloc(length), 0, length, at)).buffer;
    if ((await read(0, 8)).toString('latin1') !== '!<arch>\n')
      throw new Error(`${path} is no .deb`);
    for (let at = 8; at + 60 <= size;) {
      const header = (await read(at, 60)).toString('latin1');
      const length = Number(header.slice(48, 58));
      if (!Number.isInteger(length)) throw new Error(`${path} is damaged`);
      yield {
        name: header.slice(0, 16).trim().replace(/\/$/, ''),
        bytes: await read(at + 60, length),
      };
      at += 60 + length + (length % 2);
    }
  } finally {
    await file.close();
  }
}

type Unpack = (file: string, folder: string, signal: AbortSignal) => Promise<void>;

/** No package manager: that would ask for a password, and change the whole computer. */
const unpackLinux: Unpack = async (file, folder, signal) => {
  const work = join(folder, 'work');
  const root = join(work, 'root');
  await mkdir(root, { recursive: true });
  const tar = (archive: string, into: string) =>
    runProgram('tar', ['-xf', archive, '-C', into], { timeoutMs: UNPACKING_MS, signal });
  await tar(file, work);
  const [release = ''] = (await readdir(work)).filter((name) => name.startsWith('LibreOffice'));
  const packages = join(work, release, 'DEBS');
  for (const name of await readdir(packages)) {
    if (!name.endsWith('.deb')) continue;
    for await (const part of partsOfDeb(join(packages, name))) {
      if (!part.name.startsWith('data.tar')) continue;
      const archive = join(work, part.name);
      await writeFile(archive, part.bytes);
      await tar(archive, root);
      await rm(archive);
    }
  }
  // It works from any folder. What lies outside this one is for the menus of the desktop.
  const [name = ''] = await readdir(join(root, 'opt'));
  for (const part of await readdir(join(root, 'opt', name))) {
    await rename(join(root, 'opt', name, part), join(folder, part));
  }
  await rm(work, { recursive: true });
};

const unpackMac: Unpack = async (file, folder, signal) => {
  const disk = join(folder, 'disk');
  await mkdir(disk);
  const run = (command: string, args: string[]) =>
    runProgram(command, args, { timeoutMs: UNPACKING_MS, signal });
  await run('hdiutil', [
    'attach',
    '-nobrowse',
    '-readonly',
    '-noautoopen',
    '-mountpoint',
    disk,
    file,
  ]);
  try {
    await run('ditto', [join(disk, 'LibreOffice.app'), join(folder, 'LibreOffice.app')]);
  } finally {
    // Also after a stop, or the disk would stay there.
    await runProgram('hdiutil', ['detach', disk, '-force'], { timeoutMs: 60_000 });
  }
  await rm(disk, { recursive: true, force: true });
};

/** An "administrative installation" only unpacks: no administrator, no menus, no registry. */
const unpackWindows: Unpack = async (file, folder, signal) => {
  // `msiexec` reads its own quotes, around the value only.
  await runProgram('msiexec.exe', ['/a', `"${file}"`, '/qn', `TARGETDIR="${folder}"`], {
    timeoutMs: UNPACKING_MS,
    signal,
    verbatim: true,
  });
  await removeLeftover(join(folder, basename(file)));
  // Microsoft's own libraries go to the system in a real installation. Not every computer has them.
  const program = join(folder, 'program');
  const has = new Set((await readdir(program)).map((name) => name.toLowerCase()));
  for (const name of ['System64', 'System']) {
    const libraries = await readdir(join(folder, name)).catch(() => []);
    for (const library of libraries) {
      if (!/\.dll$/i.test(library) || has.has(library.toLowerCase())) continue;
      await copyFile(join(folder, name, library), join(program, library));
    }
  }
};

const UNPACKERS: Partial<Record<NodeJS.Platform, Unpack>> = {
  linux: unpackLinux,
  darwin: unpackMac,
  win32: unpackWindows,
};

/** Unpacks what was downloaded into a folder that is there and empty. */
export async function unpack(file: string, folder: string, signal: AbortSignal): Promise<void> {
  const unpacker = UNPACKERS[process.platform];
  if (!unpacker) throw new Error(`Nothing to unpack LibreOffice with on ${process.platform}`);
  await unpacker(file, folder, signal);
}
