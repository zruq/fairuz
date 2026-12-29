import { readdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { createTestDir, removeTestDir } from '../test-support.ts';
import { Archive, ArchiveError, isSafeName, writeArchive } from './archive.ts';

let dir: string;
beforeEach(() => (dir = createTestDir('archive-')));
afterEach(() => removeTestDir(dir));

const bytes = Buffer.from('A kernel is what a map sends to zero. '.repeat(5000));

/** A zip with a file in it and one that was only in memory. */
async function made(): Promise<string> {
  const path = join(dir, 'made.zip');
  writeFileSync(join(dir, 'book.pdf'), bytes);
  await writeArchive(path, [
    { name: 'backup.json', from: Buffer.from('{}') },
    { name: 'library/pdfs/كتاب.pdf', from: join(dir, 'book.pdf'), isPacked: true },
  ]);
  return path;
}

it('gives back what was put in, with how far it is', async () => {
  const path = await made();
  const archive = await Archive.open(path);
  expect([...archive.sizes]).toEqual([
    ['backup.json', 2],
    ['library/pdfs/كتاب.pdf', bytes.length],
  ]);
  expect((await archive.read('backup.json', 100)).toString()).toBe('{}');
  await expect(archive.read('backup.json', 1)).rejects.toThrow(ArchiveError);
  let seen = 0;
  await archive.extract('library/pdfs/كتاب.pdf', join(dir, 'out.pdf'), {
    onBytes: (more) => (seen += more),
  });
  expect(readFileSync(join(dir, 'out.pdf')).equals(bytes)).toBe(true);
  expect(seen).toBe(bytes.length);
  archive.close();
});

it.each(['check', 'extract'] as const)('stops in the middle of it: %s', async (step) => {
  const archive = await Archive.open(await made());
  const stop = new AbortController();
  let seen = 0;
  const job = {
    signal: stop.signal,
    onBytes: (more: number) => {
      seen += more;
      stop.abort();
    },
  };
  const name = 'library/pdfs/كتاب.pdf';
  const reading =
    step === 'check' ? archive.check(name, job) : archive.extract(name, join(dir, 'out.pdf'), job);
  await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
  expect(seen).toBeLessThan(bytes.length);
  archive.close();
});

it('notices a byte that is another one now', async () => {
  const path = await made();
  const all = readFileSync(path);
  all[all.indexOf('A kernel') + 1000]! ^= 1;
  writeFileSync(path, all);
  const archive = await Archive.open(path);
  await archive.check('backup.json');
  await expect(archive.check('library/pdfs/كتاب.pdf')).rejects.toThrow(ArchiveError);
  archive.close();
});

it('does not open what is cut off, or no zip at all', async () => {
  const path = await made();
  truncateSync(path, 1000);
  await expect(Archive.open(path)).rejects.toThrow(ArchiveError);
  writeFileSync(path, 'Dear diary');
  await expect(Archive.open(path)).rejects.toThrow(ArchiveError);
  await expect(Archive.open(join(dir, 'nowhere.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('takes one that was unpacked and zipped again, with one more folder around it', async () => {
  const path = join(dir, 'again.zip');
  const file = new Uint8Array([1]);
  writeFileSync(
    path,
    zipSync({
      'Fairuz 2026-12-26/backup.json': file,
      'Fairuz 2026-12-26/library/pdfs/a.pdf': file,
      'Fairuz 2026-12-26/.DS_Store': file,
      '__MACOSX/Fairuz 2026-12-26/._backup.json': file,
    }),
  );
  const archive = await Archive.open(path);
  expect([...archive.sizes.keys()]).toEqual(['backup.json', 'library/pdfs/a.pdf']);
  archive.close();
});

it.each([
  '../a',
  'a/../../b',
  '/etc/passwd',
  'C:/a',
  'a\\..\\b:c',
  'a//b',
  'nul',
  'a/COM1.txt',
  'a.',
  'a\u0000b',
])('refuses a zip with %j in it', async (name) => {
  const path = join(dir, 'bad.zip');
  writeFileSync(path, zipSync({ [name]: new Uint8Array([1]), 'other.txt': new Uint8Array([1]) }));
  expect(isSafeName(name)).toBe(false);
  await expect(Archive.open(path)).rejects.toThrow(ArchiveError);
});

it('stops when asked, and says when a file cannot be read or written', async () => {
  const stop = new AbortController();
  stop.abort();
  const entry = { name: 'a', from: Buffer.alloc(10) };
  await expect(
    writeArchive(join(dir, 'stopped.zip'), [entry], { signal: stop.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  await expect(
    writeArchive(join(dir, 'gone.zip'), [{ name: 'a', from: join(dir, 'gone.pdf') }]),
  ).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(writeArchive(join(dir, 'no/folder.zip'), [entry])).rejects.toMatchObject({
    code: 'ENOENT',
  });
  expect(readdirSync(dir)).not.toContain('no');
});
