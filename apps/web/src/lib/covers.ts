import { filesInside, readBook } from './book.ts';
import type { FileItem, IntakeItem, PicturesItem } from './file-intake.ts';
import { getReady, pictureCover } from './pictures.ts';

/** A picture of a first page, and its width for a height of 1. */
export interface Cover {
  id: string;
  src: string;
  aspect: number;
}

/** Of a document of several photos: as many as are shown at once. */
export const COVERS_MAX = 3;
const COVER_WIDTH = 480;

/** Files that were left out, by the reason. */
export interface LeftOut {
  /** Damaged, or locked with a password. */
  unreadable: string[];
  /** A book that only the app of its store opens. */
  isProtected: string[];
}

/** What a document looks like, before anything is made of it. */
export interface Opened extends LeftOut {
  /** Null when nothing is left of it. */
  item: IntakeItem | null;
  /** Empty for a kind of file that has none. */
  covers: Cover[];
}

/** Opens a document for its cover, which also finds out whether it can be read. */
export async function openItem(item: IntakeItem): Promise<Opened> {
  const none = { unreadable: [], isProtected: [] };
  if (item.kind === 'web') return { ...none, item, covers: [] };
  if (item.kind === 'images') return openPictures(item);
  try {
    if (item.kind === 'pdf') return { ...none, item, covers: await pdfCover(item.file) };
    if (item.kind === 'epub') return await openBook(item);
  } catch (err) {
    console.error('[fairuz] could not open a file that was added:', err);
    return { ...none, item: null, covers: [], unreadable: [item.file.name] };
  }
  const covers =
    item.kind === 'slides' || item.kind === 'word' ? await savedPreview(item.file) : [];
  return { ...none, item, covers };
}

async function pdfCover(file: Blob): Promise<Cover[]> {
  // Not needed to start the app.
  const { BrowserPdfDocument } = await import('./pdfium-browser.ts');
  const doc = await BrowserPdfDocument.open(new Uint8Array(await file.arrayBuffer()), 'adding');
  try {
    const canvas = document.createElement('canvas');
    doc.renderPageToCanvas(1, canvas, COVER_WIDTH, 1);
    const aspect = canvas.width / Math.max(1, canvas.height);
    return [{ id: crypto.randomUUID(), src: canvas.toDataURL('image/webp', 0.85), aspect }];
  } catch (err) {
    // The file is fine to read without a picture of it.
    console.warn('[fairuz] could not draw the first page:', err);
    return [];
  } finally {
    doc.dispose();
  }
}

/** The last ones, as they are the ones that just came. */
async function openPictures(item: PicturesItem): Promise<Opened> {
  const shown = item.pictures.slice(-COVERS_MAX);
  const opened = await Promise.allSettled(shown.map(({ file }) => coverOf(file)));
  const failed = new Set(shown.filter((_, i) => opened[i]?.status === 'rejected'));
  const pictures = item.pictures.filter((picture) => !failed.has(picture));
  for (const { file } of pictures) getReady(file);
  return {
    item: pictures.length > 0 ? { ...item, pictures } : null,
    covers: opened.flatMap((each) => (each.status === 'fulfilled' ? [each.value] : [])),
    unreadable: [...failed].map(({ file }) => file.name),
    isProtected: [],
  };
}

async function openBook(item: FileItem): Promise<Opened> {
  const { title, cover, isProtected } = await readBook(item.file);
  if (isProtected) {
    return { item: null, covers: [], unreadable: [], isProtected: [item.file.name] };
  }
  const covers = cover ? await asCovers(cover) : [];
  return { item: { ...item, title: title ?? item.title }, covers, unreadable: [], isProtected: [] };
}

/** Office apps keep a small picture of the first page in the file, for folders to show. */
async function savedPreview(file: Blob): Promise<Cover[]> {
  try {
    const found = await filesInside(file, (name) =>
      /^(?:docProps|Thumbnails)\/thumbnail\.(?:jpe?g|png)$/i.test(name),
    );
    const [preview] = Object.values(found);
    return preview ? await asCovers(new Blob([preview as Uint8Array<ArrayBuffer>])) : [];
  } catch {
    // An older kind of file, not a zip.
    return [];
  }
}

const coverOf = async (picture: Blob): Promise<Cover> => ({
  id: crypto.randomUUID(),
  ...(await pictureCover(picture)),
});

const asCovers = (picture: Blob): Promise<Cover[]> =>
  coverOf(picture).then(
    (cover) => [cover],
    () => [],
  );
