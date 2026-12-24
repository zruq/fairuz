import type { OpenedFile } from '@fairuz/contracts';

/** The id the shell has for a file that the system handed it. */
const openedAs = new WeakMap<File, string>();

function markOpened(file: File, id: string): File {
  openedAs.set(file, id);
  return file;
}

/** The SHA-256 of files by that id, once they were looked up. */
const hashes = new Map<string, string>();
export const rememberHash = (id: string, sha256: string): void => void hashes.set(id, sha256);

/** Unknown for a file that was dropped or chosen, which nobody has read yet. */
export const hashOf = (file: File): string | undefined => hashes.get(openedAs.get(file) ?? '');

export const openedIdOf = (file: File): string | undefined => openedAs.get(file);

/**
 * Stands for such a file without what is in it. Its name is enough to ask about it, and the server
 * copies it from its place: a scan of hundreds of megabytes need not come into the window for that.
 */
export const standInFor = ({ id, name, type, lastModified }: OpenedFile): File =>
  markOpened(new File([], name, { type, lastModified }), id);

const isStandIn = (file: File): boolean => file.size === 0 && openedAs.has(file);

/** The file with what is in it, read now if it only had a stand-in. Null when it cannot be read. */
export async function wholeFile(file: File): Promise<File | null> {
  const id = openedIdOf(file);
  if (id === undefined || !isStandIn(file)) return file;
  const contents = await window.fairuz?.openedFiles?.read(id).catch(() => null);
  if (!contents) return null;
  const { name, type, lastModified } = file;
  return markOpened(new File([contents], name, { type, lastModified }), id);
}

/**
 * Has the shell tell the server where a file is, for one use. Null for one that is not on the disk
 * itself, such as one from a zip, whose bytes have to be sent.
 */
export async function giveFile(file: File): Promise<string | null> {
  const shell = globalThis.window?.fairuz;
  const id = openedIdOf(file);
  const given = id === undefined ? shell?.giveFile?.(file) : shell?.openedFiles?.give(id);
  return (await given) ?? null;
}
