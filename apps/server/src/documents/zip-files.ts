import { isUtf8 } from 'node:buffer';
import { promisify } from 'node:util';
import { inflateRaw } from 'node:zlib';

/** On a thread of its own. */
const inflate = promisify(inflateRaw);

/** Nothing in a zip is what it says: neither how large a file in it is, nor how many there are. */
export class ZipProblem extends Error {
  readonly isTooLarge: boolean;

  constructor(why: string, isTooLarge = false) {
    super(why);
    this.isTooLarge = isTooLarge;
  }
}

interface Entry {
  method: number;
  packed: number;
  size: number;
  isLocked: boolean;
  at: number;
}

const END = 0x06054b50;
const END_64_PLACE = 0x07064b50;
const END_64 = 0x06064b50;
const LISTED = 0x02014b50;
const FILE = 0x04034b50;
/** The end of a zip can have a comment behind it, of this length at most. */
const LONGEST_COMMENT = 0xffff;
const IN_64 = 0xffffffff;
/** Memory is taken in pieces of this size at most. */
const PIECE = 256 * 1024;

/**
 * The files in a zip, each unpacked when it is asked for. All of them together may be as large as
 * `mostBytes`. None is unpacked further than to the size it has in the list, so that a small zip can't
 * make a lot of work. Two files with one name are refused: one could be looked at and the other used.
 */
export class ZipFiles {
  private readonly bytes: Buffer;
  private readonly entries = new Map<string, Entry>();
  private left: number;

  constructor(
    bytes: Uint8Array,
    { mostBytes, mostFiles }: { mostBytes: number; mostFiles: number },
  ) {
    this.bytes = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.left = mostBytes;
    try {
      this.list(mostFiles);
    } catch (err) {
      throw err instanceof RangeError ? new ZipProblem('its list of files is cut off') : err;
    }
  }

  get names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  /** Null for one that is not there. */
  async read(name: string): Promise<Buffer | null> {
    const entry = this.entries.get(name);
    if (!entry) return null;
    if (entry.isLocked) throw new ZipProblem('it has a password');
    // Each time that it is read. What is packed counts as well: much of it can unpack to nothing.
    this.left -= Math.max(entry.size, entry.packed);
    if (this.left < 0) throw new ZipProblem('too much in it', true);
    const packed = this.packedOf(entry);
    if (entry.method === 0) return packed;
    if (entry.method !== 8) throw new ZipProblem(`packed in a way nobody knows: ${entry.method}`);
    const larger = () => new ZipProblem('a file in it is larger than it says');
    let content: Buffer;
    try {
      const maxOutputLength = Math.max(1, entry.size);
      content = await inflate(packed, { maxOutputLength, chunkSize: PIECE });
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      if (code === 'ERR_BUFFER_TOO_LARGE') throw larger();
      throw new ZipProblem(`a file in it is damaged: ${code}`);
    }
    if (content.length > entry.size) throw larger();
    return content;
  }

  private packedOf({ at, packed }: Entry): Buffer {
    const { bytes } = this;
    if (at + 30 > bytes.length || bytes.readUInt32LE(at) !== FILE) {
      throw new ZipProblem('a file is not in its place');
    }
    const from = at + 30 + bytes.readUInt16LE(at + 26) + bytes.readUInt16LE(at + 28);
    if (from + packed > bytes.length) throw new ZipProblem('a file in it is cut off');
    return bytes.subarray(from, from + packed);
  }

  private list(mostFiles: number): void {
    const { bytes } = this;
    let end = bytes.length - 22;
    const earliest = Math.max(0, end - LONGEST_COMMENT);
    while (end >= earliest && bytes.readUInt32LE(end) !== END) end -= 1;
    if (end < earliest) throw new ZipProblem('it is no zip');
    let count = bytes.readUInt16LE(end + 10);
    let at = bytes.readUInt32LE(end + 16);
    if (end >= 20 && bytes.readUInt32LE(end - 20) === END_64_PLACE) {
      const end64 = Number(bytes.readBigUInt64LE(end - 12));
      if (bytes.readUInt32LE(end64) !== END_64) throw new ZipProblem('its end is not in its place');
      count = Number(bytes.readBigUInt64LE(end64 + 32));
      at = Number(bytes.readBigUInt64LE(end64 + 48));
    }
    if (count > mostFiles) throw new ZipProblem('too many files in it', true);
    for (let i = 0; i < count; i++) {
      if (bytes.readUInt32LE(at) !== LISTED) throw new ZipProblem('its list of files is damaged');
      const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) =>
        bytes.readUInt16LE(at + offset),
      ) as [number, number, number];
      const name = nameIn(bytes.subarray(at + 46, at + 46 + nameLength));
      if (this.entries.has(name)) throw new ZipProblem('two files in it have the same name');
      const extra = bytes.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
      const [size, packed, place] = largeNumbers(extra, [
        bytes.readUInt32LE(at + 24),
        bytes.readUInt32LE(at + 20),
        bytes.readUInt32LE(at + 42),
      ]) as [number, number, number];
      this.entries.set(name, {
        method: bytes.readUInt16LE(at + 10),
        packed,
        size,
        isLocked: (bytes.readUInt16LE(at + 8) & 1) === 1,
        at: place,
      });
      at += 46 + nameLength + extraLength + commentLength;
    }
  }
}

/** From before Unicode, it can be in any encoding. Then different names at least stay different. */
function nameIn(bytes: Buffer): string {
  return isUtf8(bytes) ? bytes.toString('utf8') : bytes.toString('latin1');
}

/** Numbers that need more room than the list has stand in its extra part, in this order. */
function largeNumbers(extra: Buffer, numbers: readonly number[]): number[] {
  let at = 0;
  while (at + 4 <= extra.length) {
    const [id, length] = [extra.readUInt16LE(at), extra.readUInt16LE(at + 2)];
    if (id === 1) {
      let from = at + 4;
      return numbers.map((number) => {
        if (number !== IN_64) return number;
        from += 8;
        if (from > at + 4 + length) throw new ZipProblem('its list of files is damaged');
        return Number(extra.readBigUInt64LE(from - 8));
      });
    }
    at += 4 + length;
  }
  return [...numbers];
}
