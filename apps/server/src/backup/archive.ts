import { createWriteStream } from 'node:fs';
import { Transform, type Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';
import { type Entry, openPromise, type ZipFile } from 'yauzl';
import { ZipFile as NewZipFile } from 'yazl';
import { syncFile } from '../managed-files.ts';

/** The file is no zip, is cut off, or is not what was written once. */
export class ArchiveError extends Error {
  override readonly name = 'ArchiveError';
}

export interface Pouring {
  signal?: AbortSignal;
  /** Called with how many bytes went through since the last time. */
  onBytes?: (bytes: number) => void;
}

/** What systems put into a zip or a folder by themselves. */
const CLUTTER = /(?:^|\/)(?:__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(?:\/|$)/i;
// oxlint-disable-next-line no-control-regex
const NOT_IN_A_NAME = /[\u0000-\u001f<>:"|?*\\]|[. ]$/;
const NAMES_OF_WINDOWS = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/** Whether a file can have this path in a folder on any system, and stays in that folder. */
export const isSafeName = (path: string): boolean =>
  path
    .split('/')
    .every((name) => name && !NOT_IN_A_NAME.test(name) && !NAMES_OF_WINDOWS.test(name));

const meter = (onBytes: Pouring['onBytes'], look?: (chunk: Buffer) => void) =>
  new Transform({
    transform(chunk: Buffer, _encoding, done) {
      look?.(chunk);
      onBytes?.(chunk.byteLength);
      done(null, chunk);
    },
  });

export interface NewEntry {
  name: string;
  /** Where the file is, or what is in it. */
  from: string | Buffer;
  /** Not for what is packed already, as a PDF or a picture is. */
  isPacked?: boolean;
}

/** Writes a new zip file, which is on the disk when this resolves. What is left of a failed one stays. */
export async function writeArchive(
  path: string,
  entries: Iterable<NewEntry>,
  { signal, onBytes }: Pouring = {},
): Promise<void> {
  const zip = new NewZipFile();
  const written = pipeline(
    zip.outputStream,
    meter(onBytes),
    createWriteStream(path, { flags: 'wx' }),
    { signal },
  );
  // A file it could not read. The stream alone would wait for the rest for good.
  zip.on('error', (err) => (zip.outputStream as unknown as Writable).destroy(err as Error));
  for (const { name, from, isPacked = false } of entries) {
    if (typeof from === 'string') zip.addFile(from, name, { compress: !isPacked });
    else zip.addBuffer(from, name, { compress: !isPacked });
  }
  zip.end();
  await written;
  syncFile(path);
}

/** A zip file whose entries can be read in any order. */
export class Archive {
  readonly #zip: ZipFile;
  readonly #entries = new Map<string, Entry>();

  private constructor(zip: ZipFile) {
    this.#zip = zip;
  }

  static async open(path: string): Promise<Archive> {
    let zip: ZipFile | undefined;
    try {
      zip = await openPromise(path, { lazyEntries: true, autoClose: false });
      const archive = new Archive(zip);
      await archive.#readNames();
      return archive;
    } catch (err) {
      zip?.close();
      throw asArchiveError(err);
    }
  }

  /** What is in it, by path. A folder around everything, as systems make one, is left out of these. */
  get sizes(): ReadonlyMap<string, number> {
    return new Map([...this.#entries].map(([name, entry]) => [name, entry.uncompressedSize]));
  }

  close(): void {
    this.#zip.close();
  }

  async read(name: string, mostBytes: number): Promise<Buffer> {
    if (this.#entry(name).uncompressedSize > mostBytes)
      throw new ArchiveError(`${name} is too big`);
    const parts: Buffer[] = [];
    await this.#pour(name, {}, (chunk) => void parts.push(chunk));
    return Buffer.concat(parts);
  }

  /** Reads it to its end, to know that it is whole. */
  check(name: string, options: Pouring = {}): Promise<void> {
    return this.#pour(name, options);
  }

  /** Writes it to a new file, which is on the disk when this resolves. */
  async extract(name: string, path: string, options: Pouring = {}): Promise<void> {
    await this.#pour(name, options, undefined, createWriteStream(path, { flags: 'wx' }));
    syncFile(path);
  }

  #entry(name: string): Entry {
    const entry = this.#entries.get(name);
    if (!entry) throw new ArchiveError(`${name} is not in it`);
    return entry;
  }

  async #readNames(): Promise<void> {
    const found: Entry[] = [];
    for await (const entry of this.#zip.eachEntry()) {
      if (entry.fileName.endsWith('/') || CLUTTER.test(entry.fileName)) continue;
      if (!isSafeName(entry.fileName)) throw new ArchiveError(`A name in it: ${entry.fileName}`);
      found.push(entry);
    }
    const [first] = found;
    const top = first?.fileName.split('/')[0];
    const isWrapped = found.every(({ fileName }) => fileName.startsWith(`${top}/`));
    for (const entry of found) {
      const name = isWrapped ? entry.fileName.slice(top!.length + 1) : entry.fileName;
      if (this.#entries.has(name)) throw new ArchiveError(`${name} is in it twice`);
      this.#entries.set(name, entry);
    }
  }

  async #pour(
    name: string,
    { signal, onBytes }: Pouring,
    look: (chunk: Buffer) => void = () => undefined,
    into: Writable = new Transform({ transform: (_chunk, _encoding, done) => done() }).resume(),
  ): Promise<void> {
    const entry = this.#entry(name);
    let sum = 0;
    const measured = meter(onBytes, (chunk) => {
      sum = crc32(chunk, sum);
      look(chunk);
    });
    try {
      const source = await this.#zip.openReadStreamPromise(entry);
      await pipeline(source, measured, into, { signal });
    } catch (err) {
      throw asArchiveError(err);
    }
    if (sum !== entry.crc32) throw new ArchiveError(`${name} is damaged`);
  }
}

/** Trouble with the disk, and being stopped, stay what they are. The rest is the zip's fault. */
function asArchiveError(err: unknown): unknown {
  const { name, code = '' } = err as NodeJS.ErrnoException;
  const isOfZip = code.startsWith('Z_') || code === '';
  return err instanceof ArchiveError || name === 'AbortError' || !isOfZip
    ? err
    : new ArchiveError((err as Error).message, { cause: err });
}
