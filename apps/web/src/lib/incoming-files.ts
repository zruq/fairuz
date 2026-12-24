import { offerBackup } from '../state/backup.ts';
import { addressesIn, fileKind, type IncomingFile, isClutter } from './file-intake.ts';

/** A zip is unpacked in memory; past this it would be more than a course hands out. */
const MAX_UNZIPPED_BYTES = 2 * 1024 ** 3;
const MAX_ZIP_ENTRIES = 5000;

export interface Incoming {
  files: IncomingFile[];
  /** Names of zips, folders and files that did not open: damaged, locked, too big, or gone. */
  unopened: string[];
  /** Web addresses, dragged from a browser. */
  links?: string[];
}

/** Files, or a link from a browser. */
export function canBeAdded({ types }: DataTransfer): boolean {
  return types.includes('Files') || types.includes('text/uri-list');
}

/** What was dropped: a link, or files with folders and zips opened. Call it during the drop: the list is gone after. */
export function filesDropped(data: DataTransfer): Promise<Incoming> {
  const dropped = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => ({ entry: item.webkitGetAsEntry(), file: item.getAsFile() }));
  // A picture dragged from a page is there as a file too, which is what was meant.
  if (dropped.length === 0) return Promise.resolve({ files: [], unopened: [], links: links(data) });
  return (async () => {
    const found: Incoming = { files: [], unopened: [] };
    for (const { entry, file } of dropped) {
      if (entry?.isDirectory) await readFolder(entry as FileSystemDirectoryEntry, [], found);
      else if (file) found.files.push({ file, folders: [] });
    }
    return openZips(found);
  })();
}

/** Lines that start with `#` are comments. */
function links(data: DataTransfer): string[] {
  const lines = data.getData('text/uri-list').split(/\r?\n/);
  return lines.flatMap((line) => (/^https?:/i.test(line) ? addressesIn(line) : []));
}

export function filesChosen(list: Iterable<File>): Promise<Incoming> {
  return openZips({ files: Array.from(list, (file) => ({ file, folders: [] })), unopened: [] });
}

/** Adds what is in the folder. What cannot be read is named, and the rest still comes along. */
async function readFolder(
  folder: FileSystemDirectoryEntry,
  parents: string[],
  into: Incoming,
): Promise<void> {
  const folders = [...parents, folder.name];
  const reader = folder.createReader();
  const nextEntries = () =>
    new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    }).catch((err: unknown) => {
      console.warn('[fairuz/files] folder not read', err);
      into.unopened.push(folder.name);
      return [];
    });
  // It hands out a hundred at a time, and nothing at the end.
  for (let entries = await nextEntries(); entries.length > 0; entries = await nextEntries()) {
    for (const entry of entries) {
      if (isClutter(entry.name)) continue;
      if (entry.isDirectory) {
        await readFolder(entry as FileSystemDirectoryEntry, folders, into);
        continue;
      }
      try {
        const file = await new Promise<File>((resolve, reject) => {
          (entry as FileSystemFileEntry).file(resolve, reject);
        });
        into.files.push({ file, folders });
      } catch (err) {
        console.warn('[fairuz/files] file not read', err);
        into.unopened.push(entry.name);
      }
    }
  }
}

async function openZips(incoming: Incoming): Promise<Incoming> {
  const files: IncomingFile[] = [];
  const unopened = [...incoming.unopened];
  for (const item of incoming.files) {
    if (fileKind(item.file) !== 'zip') {
      files.push(item);
      continue;
    }
    try {
      // Unpacked, every book in it would be on its way into the project.
      if (await offerBackup(item.file)) continue;
      files.push(...(await unzipFile(item)));
    } catch (err) {
      console.warn('[fairuz/files] zip not opened', err);
      unopened.push(item.file.name);
    }
  }
  return { files, unopened };
}

/** Its files, as if the zip were a folder of that name. A zip inside it is left as it is. */
export async function unzipFile({ file, folders }: IncomingFile): Promise<IncomingFile[]> {
  const { unzip } = await import('fflate');
  if (file.size > MAX_UNZIPPED_BYTES) throw new Error('Zip too big');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let total = 0;
  let count = 0;
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(
      bytes,
      {
        filter: ({ name, originalSize }) => {
          if (name.endsWith('/') || isClutter(name)) return false;
          total += originalSize;
          count += 1;
          return total <= MAX_UNZIPPED_BYTES && count <= MAX_ZIP_ENTRIES;
        },
      },
      (err, data) => (err ? reject(err) : resolve(data)),
    );
  });
  if (total > MAX_UNZIPPED_BYTES || count > MAX_ZIP_ENTRIES) throw new Error('Zip too big');

  const root = [...folders, file.name.replace(/\.zip$/i, '')];
  return Object.entries(entries).map(([path, data]) => {
    const parts = readableName(path).split('/').filter(Boolean);
    const name = parts.pop() ?? path;
    return {
      file: new File([data as Uint8Array<ArrayBuffer>], name, { lastModified: file.lastModified }),
      folders: [...root, ...parts],
    };
  });
}

/**
 * A name that a zip wrote as UTF-8 without saying so, as macOS does, is read a byte per letter:
 * “Résumé” comes out as “RÃ©sumÃ©”.
 */
export function readableName(name: string): string {
  const codes = Array.from(name, (char) => char.charCodeAt(0));
  if (codes.some((code) => code > 0xff)) return name;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(codes));
  } catch {
    return name;
  }
}
