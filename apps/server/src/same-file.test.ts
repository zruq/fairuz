import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vite-plus/test';
import { createFairuzServer, type RunningFairuzServer } from './server.ts';
import { chapter, epub } from './test-epub.ts';
import { textPdf, uploadOf } from './test-pdf.ts';
import { createTestDir, removeTestDir } from './test-support.ts';

let dir: string;
let server: RunningFairuzServer;

beforeEach(async () => {
  dir = createTestDir('same-file-');
  server = await createFairuzServer({
    dataDir: join(dir, 'data'),
    dbPath: join(dir, 'data', 'fairuz.sqlite'),
    watchSkills: false,
  });
});
afterEach(async () => {
  await server.close();
  removeTestDir(dir);
});

const PDF = textPdf([['The first page']]);
const BOOK = epub({ files: { 'text/one.xhtml': chapter('<p>Once upon a time.</p>') } });

const add = async (name: string, fileName: string, bytes: Uint8Array) => {
  const { id: projectId } = server.db.createProject({ name });
  const uploadId = await uploadOf(server.library, bytes);
  return server.library.importResource({ projectId, fileName, uploadId });
};
const onDisk = (name: string, bytes: Uint8Array) => {
  const path = join(dir, name);
  writeFileSync(path, bytes);
  return path;
};

it('finds a file in every project that has it, whatever it is called now', async () => {
  const one = await add('One', 'sets.pdf', PDF);
  const other = await add('Other', 'sets again.pdf', PDF);
  const book = await add('Reading', 'once.epub', BOOK);
  const found = await server.library.sameAs(onDisk('كتاب #1.pdf', PDF));
  expect(found.resources.map(({ id }) => id).toSorted()).toEqual([one.id, other.id].toSorted());
  expect(found.sha256).toBe(one.sha256);
  expect(await server.library.sameAs(onDisk('b.epub', BOOK))).toMatchObject({
    resources: [{ id: book.id }],
  });
});

it('does not take another file of the same name for it, nor one it cannot read', async () => {
  await add('One', 'sets.pdf', PDF);
  const changed = onDisk('sets.pdf', textPdf([['Another page']]));
  expect(await server.library.sameAs(changed)).toMatchObject({ resources: [] });
  rmSync(changed);
  await expect(server.library.sameAs(changed)).rejects.toThrow();
  // Looking adds nothing.
  expect(server.db.listProjects()).toHaveLength(1);
});
