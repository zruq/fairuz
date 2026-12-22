import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import type { SeenPage } from './web-page.ts';

/** How the file of a web page ends: a web page as it was seen, with its pictures. */
export const SAVED_PAGE_ENDING = '.webpage.zip';

const FactsSchema = z.object({
  address: z.string(),
  title: z.string(),
  savedAt: z.string(),
  /** By their address in the page. */
  pictures: z.record(z.string(), z.object({ name: z.string(), type: z.string() })),
});

/** A web page is gone or another one tomorrow, so what its pages are made from is kept. */
export function savePage({ address, title, html, pictures, savedAt }: SeenPage): Buffer {
  const files: Record<string, Uint8Array> = { 'page.html': strToU8(html) };
  const facts: z.infer<typeof FactsSchema> = {
    address,
    title,
    savedAt: savedAt.toISOString(),
    pictures: {},
  };
  for (const [from, { bytes, type }] of pictures) {
    const name = `pictures/${Object.keys(facts.pictures).length}`;
    files[name] = bytes;
    facts.pictures[from] = { name, type };
  }
  files['page.json'] = strToU8(JSON.stringify(facts));
  // The same page gives the same file, whenever it is written.
  return Buffer.from(zipSync(files, { mtime: savedAt }));
}

export function readSavedPage(bytes: Uint8Array): SeenPage {
  const files = unzipSync(bytes);
  const { address, title, savedAt, pictures } = FactsSchema.parse(
    JSON.parse(strFromU8(files['page.json']!)),
  );
  return {
    address,
    title,
    html: strFromU8(files['page.html']!),
    savedAt: new Date(savedAt),
    pictures: new Map(
      Object.entries(pictures).map(([from, { name, type }]) => [
        from,
        { bytes: files[name]!, type },
      ]),
    ),
  };
}
