import type { ResourceKind } from '@fairuz/contracts';
import { filesInside, readBook } from './book.ts';
import type { FileItem, IntakeItem, PicturesItem } from './file-intake.ts';
import { inTurn } from './in-turn.ts';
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
    if (item.kind === 'pdf') return { ...none, item, covers: (await lookAtPdf(item.file)).covers };
    if (item.kind === 'epub') return await openBook(item);
  } catch (err) {
    console.error('[fairuz] could not open a file that was added:', err);
    return { ...none, item: null, covers: [], unreadable: [item.file.name] };
  }
  const covers =
    item.kind === 'slides' || item.kind === 'word' ? await savedPreview(item.file) : [];
  return { ...none, item, covers };
}

/** What a file shows of itself in a list, before it is added. */
export interface Look {
  /** Null for one that has no picture. */
  cover: Cover | null;
  /** The words it begins with, of one that is only text. */
  begins: string | null;
  /** Of a PDF. The others get their pages when they are added. */
  pageCount: number | null;
}

const NO_LOOK: Look = { cover: null, begins: null, pageCount: null };
const looks = new WeakMap<File, Look>();
/** As much of a text as fits on a small sheet. */
const BEGINS_CHARS = 900;

/**
 * One file after the other, as a large one takes a lot of memory. Null when nobody waits for it any
 * more. One that cannot be opened shows nothing: adding it says what is wrong.
 */
export function lookAt(file: File, kind: ResourceKind, signal: AbortSignal): Promise<Look | null> {
  return inTurn('look', async () => {
    if (signal.aborted) return null;
    const known = looks.get(file);
    if (known) return known;
    const look = await openLook(file, kind).catch((err: unknown) => {
      console.warn('[fairuz] no look at a file to add:', err);
      return NO_LOOK;
    });
    looks.set(file, look);
    return look;
  });
}

async function openLook(file: File, kind: ResourceKind): Promise<Look> {
  if (kind === 'pdf') {
    const { covers, pageCount } = await lookAtPdf(file);
    return { ...NO_LOOK, cover: covers[0] ?? null, pageCount };
  }
  if (kind === 'images') return { ...NO_LOOK, cover: await coverOf(file) };
  if (kind === 'epub') {
    const { cover } = await readBook(file);
    return { ...NO_LOOK, cover: cover ? await coverOf(cover) : null };
  }
  if (kind === 'slides' || kind === 'word') {
    return { ...NO_LOOK, cover: (await savedPreview(file))[0] ?? null };
  }
  const isPlain = /\.(?:md|markdown|txt|csv|tsv)$/i.test(file.name);
  return isPlain ? { ...NO_LOOK, begins: await beginningOf(file) } : NO_LOOK;
}

/** Null when it is empty, or not in UTF-8: the server finds out which it is in. */
async function beginningOf(file: Blob): Promise<string | null> {
  // A letter has four bytes at most, and the last one can be cut in two.
  const text = (await file.slice(0, BEGINS_CHARS * 4 + 4).text()).slice(0, BEGINS_CHARS).trim();
  return text && !text.includes('\uFFFD') ? text.replace(/^#+ +/gm, '') : null;
}

async function lookAtPdf(file: Blob): Promise<{ covers: Cover[]; pageCount: number }> {
  // Not needed to start the app.
  const { BrowserPdfDocument } = await import('./pdfium-browser.ts');
  const doc = await BrowserPdfDocument.open(new Uint8Array(await file.arrayBuffer()), 'adding');
  const { pageCount } = doc;
  try {
    const canvas = document.createElement('canvas');
    doc.renderPageToCanvas(1, canvas, COVER_WIDTH, 1);
    const aspect = canvas.width / Math.max(1, canvas.height);
    const src = canvas.toDataURL('image/webp', 0.85);
    return { covers: [{ id: crypto.randomUUID(), src, aspect }], pageCount };
  } catch (err) {
    // The file is fine to read without a picture of it.
    console.warn('[fairuz] could not draw the first page:', err);
    return { covers: [], pageCount };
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
