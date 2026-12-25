import { type LaidOutFiles, PRINT_SCHEME } from '@fairuz/contracts';

type Files = LaidOutFiles['files'];

/** The address of a file in the book of a job. No two jobs share one: a browser remembers them. */
export function addressIn(id: string, path: string): string {
  return `${PRINT_SCHEME}://${id}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** What answers an address within the book, or undefined. */
export function fileAt(files: Files, url: string): Files[string] | undefined {
  try {
    const path = decodeURIComponent(new URL(url).pathname.slice(1));
    return Object.hasOwn(files, path) ? files[path] : undefined;
  } catch {
    return undefined;
  }
}
