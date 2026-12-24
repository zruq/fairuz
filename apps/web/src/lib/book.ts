type Entries = Record<string, Uint8Array>;

/** Ways of scrambling only the fonts of a book, which is still free to read. */
const FONT_SCRAMBLING =
  /^http:\/\/(?:www\.idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC)$/;

export interface Book {
  /** What it says it is called: file names of books are often numbers. */
  title: string | null;
  cover: Blob | null;
  /** Only the app of the store it is from can open it. */
  isProtected: boolean;
}

/** The files in a zip whose names are `wanted`. Throws when it is not a zip, or a damaged one. */
export async function filesInside(file: Blob, wanted: (name: string) => boolean): Promise<Entries> {
  const { unzip } = await import('fflate');
  const bytes = new Uint8Array(await file.arrayBuffer());
  return new Promise((resolve, reject) => {
    unzip(bytes, { filter: ({ name }) => wanted(name) }, (err, data) =>
      err ? reject(err) : resolve(data),
    );
  });
}

const xmlIn = (bytes: Uint8Array) =>
  new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'application/xml');

/** What an EPUB says about itself. Throws when it does not open. */
export async function readBook(file: Blob): Promise<Book> {
  const about = await filesInside(file, (name) => /\.opf$|^META-INF\//i.test(name));
  const path = Object.keys(about).find((name) => /\.opf$/i.test(name));
  // Adding it says what is wrong.
  if (!path) return { title: null, cover: null, isProtected: false };

  const book = xmlIn(about[path]!);
  const isProtected = await hasLockedChapter(file, about, book, path).catch(() => false);
  const title = book.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0];
  return {
    title: title?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 240) || null,
    cover: isProtected ? null : await coverOf(file, book, path).catch(() => null),
    isProtected,
  };
}

/** The rule of `refuseLocked` on the server, which has the last word. */
async function hasLockedChapter(
  file: Blob,
  about: Entries,
  book: Document,
  path: string,
): Promise<boolean> {
  const listed = about['META-INF/encryption.xml'];
  const encrypted = new Set<string>();
  for (const data of listed ? tagged(xmlIn(listed), 'EncryptedData') : []) {
    const [method] = tagged(data, 'EncryptionMethod');
    if (FONT_SCRAMBLING.test(method?.getAttribute('Algorithm') ?? '')) continue;
    const [reference] = tagged(data, 'CipherReference');
    encrypted.add(decodeURIComponent(reference?.getAttribute('URI') ?? ''));
  }
  const hasLock =
    encrypted.size > 0 || about['META-INF/license.lcpl'] || about['META-INF/sinf.xml'];
  if (!hasLock) return false;

  const items = new Map(tagged(book, 'item').map((item) => [item.getAttribute('id'), item]));
  const chapters = new Map<string, string>();
  for (const reference of tagged(book, 'itemref')) {
    const item = items.get(reference.getAttribute('idref'));
    const type = item?.getAttribute('media-type') ?? '';
    if (item) chapters.set(nameInside(path, item.getAttribute('href')), type);
  }
  const found = await filesInside(file, (name) => chapters.has(name));
  return Object.entries(found).some(([name, bytes]) =>
    chapters.get(name)?.startsWith('image/') ? encrypted.has(name) : !isMarkup(bytes),
  );
}

/** An encrypted chapter is noise, full of control characters. */
function isMarkup(bytes: Uint8Array): boolean {
  const start = new TextDecoder().decode(bytes.subarray(0, 1000));
  return /^\s*(?:<|$)/.test(start) && !/[^\P{Cc}\s]/u.test(start);
}

const tagged = (within: Document | Element, name: string): Element[] =>
  Array.from(within.getElementsByTagNameNS('*', name));

/** The name in the zip of what the file `from` calls `address`. */
const nameInside = (from: string, address: string | null): string =>
  decodeURIComponent(new URL(address ?? '', `https://book/${from}`).pathname.slice(1));

async function coverOf(file: Blob, book: Document, path: string): Promise<Blob | null> {
  const items = tagged(book, 'item');
  const named = tagged(book, 'meta')
    .find((meta) => meta.getAttribute('name') === 'cover')
    ?.getAttribute('content');
  const item =
    items.find((each) => /\bcover-image\b/.test(each.getAttribute('properties') ?? '')) ??
    items.find((each) => named && each.getAttribute('id') === named);
  const type = item?.getAttribute('media-type') ?? '';
  if (!item || !type.startsWith('image/')) return null;
  const name = nameInside(path, item.getAttribute('href'));
  const bytes = (await filesInside(file, (each) => each === name))[name];
  return bytes ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type }) : null;
}
