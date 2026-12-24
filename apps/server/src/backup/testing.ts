import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FairuzDatabase } from '../db.ts';
import { type FairuzStoragePaths, resolveStoragePaths } from '../paths.ts';
import { PdfiumService } from '../pdf/pdfium-service.ts';
import { LibraryService } from '../resources/library-service.ts';
import { textPdf } from '../test-pdf.ts';

/** What somebody has after a while: a project with a book, a highlight, a chat and a plugin. */
export async function filledFairuz(dataDir: string, word = 'kernel') {
  mkdirSync(dataDir, { recursive: true });
  const paths: FairuzStoragePaths = resolveStoragePaths({
    dataDir,
    dbPath: join(dataDir, 'fairuz.sqlite'),
  });
  const db = new FairuzDatabase(paths.dbPath);
  const library = new LibraryService(db, paths, new PdfiumService());
  const project = db.createProject({ name: `About the ${word}` });
  const source = join(dataDir, 'source.pdf');
  writeFileSync(source, textPdf([[`A ${word}.`], [`More of the ${word}.`]]));
  const add = (title: string) =>
    library.importResource({ projectId: project.id, sourcePath: source, title });
  const book = await add('Book');
  const { crop, thread } = await library.createCapture({
    projectId: project.id,
    resourceId: book.id,
    pageNum: 1,
    spot: { in: 'page', bbox: { x: 0.1, y: 0.1, width: 0.5, height: 0.2 }, boxes: [] },
    dpi: 144,
    captureKind: 'crop',
    createNewThread: true,
  });
  db.insertMessage({ threadId: thread!.id, role: 'user', content: `What is a ${word}?` });
  db.updateThread(thread!.id, { providerSessionId: 'session-1', providerId: 'claude_code' });
  writeFileSync(paths.profilePath, `I like the ${word}.\n`);
  mkdirSync(join(paths.pluginsDir, 'timer'), { recursive: true });
  writeFileSync(join(paths.pluginsDir, 'timer', 'plugin.json'), '{}');
  writeFileSync(join(paths.pluginsDir, 'timer', 'index.js'), `'${word}'`);
  return { db, library, paths, project, book, crop, thread: thread!, source, add };
}
export type FilledFairuz = Awaited<ReturnType<typeof filledFairuz>>;
