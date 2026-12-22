import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { type ReadLines, ReadLinesSchema } from '@fairuz/contracts';

/** What was read from the picture of a page, as it is stored: a page is mostly places of words. */
export const packLines = (lines: ReadLines): Uint8Array => deflateRawSync(JSON.stringify(lines));

/**
 * A page has about 13 KB of them. A database can come with a backup of somebody else, where a few
 * bytes could unpack to more than there is memory.
 */
const MAX_UNPACKED_BYTES = 16 * 1024 * 1024;

/** Null for what cannot be read, which must not keep the other pages from being shown. */
export function unpackLines(packed: Uint8Array): ReadLines | null {
  try {
    const lines: unknown = JSON.parse(
      inflateRawSync(packed, { maxOutputLength: MAX_UNPACKED_BYTES }).toString('utf8'),
    );
    return ReadLinesSchema.safeParse(lines).data ?? null;
  } catch {
    return null;
  }
}
