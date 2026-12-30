import { deflateRawSync } from 'node:zlib';
import { strToU8, Zip, ZipDeflate, zipSync } from 'fflate';
import { describe, expect, it } from 'vite-plus/test';
import { ZipFiles, type ZipProblem } from './zip-files.ts';

const open = (bytes: Uint8Array, mostBytes = 1000) =>
  new ZipFiles(bytes, { mostBytes, mostFiles: 10 });
const textIn = async (bytes: Uint8Array, name: string) =>
  (await open(bytes).read(name))?.toString() ?? null;
const problemOf = async (work: () => unknown): Promise<string> => {
  try {
    await work();
    return 'none';
  } catch (err) {
    return (err as ZipProblem).message;
  }
};

/** Changes what the list of a zip says of each file. */
function relisted(zip: Uint8Array, change: (list: Buffer, at: number) => void): Buffer {
  const bytes = Buffer.from(zip);
  const mark = 'PK\u0001\u0002';
  for (let at = bytes.indexOf(mark, 0, 'latin1'); at >= 0;) {
    change(bytes, at);
    at = bytes.indexOf(mark, at + 4, 'latin1');
  }
  return bytes;
}

describe('the files in a zip', () => {
  it('are read, however the zip was made', async () => {
    const zip = zipSync({
      'a.txt': strToU8('hello '.repeat(20)),
      'é/b.txt': [strToU8('stored'), { level: 0 }],
      empty: new Uint8Array(),
    });
    expect(open(zip).names).toEqual(['a.txt', 'é/b.txt', 'empty']);
    expect(await textIn(zip, 'a.txt')).toBe('hello '.repeat(20));
    expect(await textIn(zip, 'é/b.txt')).toBe('stored');
    expect(await textIn(zip, 'empty')).toBe('');
    expect(await textIn(zip, 'c.txt')).toBeNull();

    // Names from before Unicode stay apart.
    const old = Buffer.from(zipSync({ 'caf1.txt': strToU8('1'), 'caf2.txt': strToU8('2') }));
    for (const [name, byte] of [
      ['caf1', 0x82],
      ['caf2', 0x8a],
    ] as const) {
      for (let at = old.indexOf(name); at >= 0; at = old.indexOf(name)) old[at + 3] = byte;
    }
    expect(open(old).names).toHaveLength(2);

    // Written while it was not known yet how large each file is.
    const pieces: Uint8Array[] = [];
    const stream = new Zip((_err, piece) => pieces.push(piece));
    const file = new ZipDeflate('s.txt');
    stream.add(file);
    file.push(strToU8('one '));
    file.push(strToU8('two'), true);
    stream.end();
    expect(await textIn(Buffer.concat(pieces), 's.txt')).toBe('one two');

    // With the large numbers of zip64, as Python writes it.
    const large = Buffer.from(
      'UEsDBC0AAAAIAMNUnl3WQeLQ//////////8FABQAYS50eHQBABAAGAAAAAAAAAAKAAAAAAAAAMtIzcnJV8jAIAFQSwMEFAAAAAgAw1SeXfnvvnEDAAAAAQAAAAUAAABiLnR4dEsCAFBLAQItAy0AAAAIAMNUnl3WQeLQ//////////8FABQAAAAAAAAAAACAAQAAAABhLnR4dAEAEAAYAAAAAAAAAAoAAAAAAAAAUEsBAi0DLQAAAAgAw1SeXfnvvnEDAAAAAQAAAAUADAAAAAAAAAAAAIAB/////2IudHh0AQAIAEEAAAAAAAAAUEsGBiwAAAAAAAAALQAtAAAAAAAAAAAAAgAAAAAAAAACAAAAAAAAAIYAAAAAAAAAZwAAAAAAAABQSwYHAAAAAO0AAAAAAAAAAQAAAFBLBQYAAAAAAgACAIYAAABnAAAAAAA=',
      'base64',
    );
    expect(await textIn(large, 'a.txt')).toBe('hello '.repeat(4));
    expect(await textIn(large, 'b.txt')).toBe('b');
  });

  it('take no more room than they may, whatever the zip says', async () => {
    const zip = zipSync({ a: new Uint8Array(900), b: new Uint8Array(900) });
    const files = open(zip);
    expect(await files.read('a')).toHaveLength(900);
    expect(await problemOf(() => files.read('b'))).toBe('too much in it');
    const small = relisted(zip, (list, at) => list.writeUInt32LE(5, at + 24));
    expect(await problemOf(() => open(small).read('a'))).toContain('larger than it says');
    const stored = zipSync({ a: [new Uint8Array(2000), { level: 0 }] });
    const nothing = relisted(stored, (list, at) => list.writeUInt32LE(0, at + 24));
    expect(await problemOf(() => open(nothing).read('a'))).toBe('too much in it');
    const none = relisted(zipSync({ a: strToU8('x') }), (list, at) =>
      list.writeUInt32LE(0, at + 24),
    );
    expect(await problemOf(() => open(none).read('a'))).toContain('larger than it says');
    // Read again and again, what is packed counts too, though nothing comes out of it.
    const idle = Buffer.alloc(500);
    for (let at = 0; at < 495; at += 5) idle.set([0, 0, 0, 0xff, 0xff], at);
    idle.set([1, 0, 0, 0xff, 0xff], 495);
    const packed = zipSync({ a: [idle, { level: 0 }] });
    const nothing2 = open(
      relisted(packed, (list, at) => {
        list.writeUInt16LE(8, at + 10);
        list.writeUInt32LE(0, at + 24);
      }),
    );
    expect(await nothing2.read('a')).toHaveLength(0);
    expect(await nothing2.read('a')).toHaveLength(0);
    expect(await problemOf(() => nothing2.read('a'))).toBe('too much in it');
    const many = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`${i}`, strToU8('x')]));
    expect(await problemOf(() => open(zipSync(many)))).toBe('too many files in it');
  });

  it('are refused where two have one name, and where the zip is damaged', async () => {
    const twice = Buffer.from(zipSync({ aaaa: strToU8('1'), aaab: strToU8('2') }));
    for (let at = twice.indexOf('aaab'); at >= 0; at = twice.indexOf('aaab'))
      twice.write('aaaa', at);
    expect(await problemOf(() => open(twice))).toContain('same name');
    const zip = zipSync({ a: strToU8('hello '.repeat(20)) });
    expect(await problemOf(() => open(strToU8('no zip at all, but long enough')))).toBe(
      'it is no zip',
    );
    expect(await problemOf(() => open(zip.subarray(0, 60)))).toBe('it is no zip');
    const away = relisted(zip, (list, at) => list.writeUInt32LE(0xfffffff0, at + 42));
    expect(await problemOf(() => open(away).read('a'))).toContain('not in its place');
    const cut = relisted(zip, (list, at) => list.writeUInt32LE(900, at + 20));
    expect(await problemOf(() => open(cut).read('a'))).toContain('cut off');
    const broken = Buffer.from(zip);
    deflateRawSync('other').copy(broken, 31);
    broken.fill(0xff, 31, 36);
    expect(await problemOf(() => open(broken).read('a'))).toContain('damaged');
  });
});
