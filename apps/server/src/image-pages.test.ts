import fs, {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  truncateSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import jpeg from 'jpeg-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { FairuzDatabase } from './db.ts';
import { resolveStoragePaths } from './paths.ts';
import { placeImage, readImageHeader } from './pdf/image-pages.ts';
import { PdfiumService } from './pdf/pdfium-service.ts';
import { encodeRgbaToPng } from './pdf/png-encoder.ts';
import { LibraryService } from './resources/library-service.ts';
import { UploadStore } from './resources/upload-store.ts';
import { uploadOf } from './test-pdf.ts';

const RED = [255, 0, 0];
const GREEN = [0, 160, 0];
const BLUE = [0, 0, 255];
const WHITE = [255, 255, 255];

/** 80 × 40, one colour per quarter: red and green on top, blue and white below. */
function quarters(): { data: Uint8Array; width: number; height: number } {
  const [width, height] = [80, 40];
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [left, right] = y < height / 2 ? [RED, GREEN] : [BLUE, WHITE];
      data.set([...(x < width / 2 ? left : right), 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

function quartersPng(): Buffer {
  const { data, width, height } = quarters();
  return encodeRgbaToPng(data, width, height);
}

/** The same as a JPEG that says how the camera was held. */
function quartersJpeg(orientation: number): Buffer {
  const plain = jpeg.encode({ ...quarters(), data: Buffer.from(quarters().data) }, 95).data;
  const exif = Buffer.from([
    ...Buffer.from('Exif\0\0MM\0*'),
    // Where the list starts, one entry: 0112, a short, once, its value; then no further list.
    ...Buffer.from([0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0]),
    ...Buffer.alloc(4),
  ]);
  const length = exif.byteLength + 2;
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1, length >> 8, length & 0xff]), exif]);
  return Buffer.concat([plain.subarray(0, 2), segment, plain.subarray(2)]);
}

const pdfium = new PdfiumService();

/** The colour in the middle of each quarter of a page: top left, top right, bottom left, right. */
async function quartersOf(pdf: Uint8Array, page: number): Promise<string> {
  const nearest = async (x: number, y: number) => {
    const box = { x: x - 0.02, y: y - 0.02, width: 0.04, height: 0.04 };
    const { png, width, height } = await pdfium.renderCropPng(pdf, page, box, 72);
    // Through the app's own JPEG step, which reads the PNG back.
    const { pngToJpeg } = await import('./pdf/png-encoder.ts');
    const { data } = jpeg.decode(pngToJpeg(png, 100));
    const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    const seen = [data[at]!, data[at + 1]!, data[at + 2]!];
    const distance = (c: number[]) => c.reduce((sum, v, i) => sum + Math.abs(v - seen[i]!), 0);
    const named = { R: RED, G: GREEN, B: BLUE, W: WHITE };
    return Object.entries(named).toSorted(([, a], [, b]) => distance(a) - distance(b))[0]![0];
  };
  const places: Array<[number, number]> = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  return (await Promise.all(places.map(([x, y]) => nearest(x, y)))).join('');
}

const toPdf = (images: Array<{ bytes: Uint8Array; turns?: number }>) =>
  pdfium.imagesToPdf(images.length, async (i) => ({
    bytes: images[i]!.bytes,
    turns: images[i]!.turns ?? 0,
  }));

describe('pictures as pages', () => {
  it('reads the type, size and orientation of a picture', () => {
    expect(readImageHeader(quartersPng())).toEqual({
      type: 'png',
      width: 80,
      height: 40,
      orientation: 1,
    });
    expect(readImageHeader(quartersJpeg(6))).toEqual({
      type: 'jpeg',
      width: 80,
      height: 40,
      orientation: 6,
    });
    // A few bytes that belong to nothing, as some cameras leave after a segment.
    const photo = quartersJpeg(6);
    const after = 4 + photo.readUInt16BE(4);
    const stray = Buffer.concat([
      photo.subarray(0, after),
      Buffer.from([0, 0x12, 0xff, 0]),
      photo.subarray(after),
    ]);
    expect(readImageHeader(stray)).toEqual(readImageHeader(photo));
    expect(readImageHeader(Buffer.from('GIF89a…'))).toBeNull();
    expect(readImageHeader(quartersJpeg(1).subarray(0, 30))).toBeNull();
    expect(readImageHeader(new Uint8Array())).toBeNull();
  });

  it('refuses a picture too big to decode', () => {
    const png = quartersPng();
    png.writeUInt32BE(100_000, 16);
    png.writeUInt32BE(100_000, 20);
    expect(readImageHeader(png)).toBeNull();
  });

  it('gives a page the shape of its picture', () => {
    const photo = { width: 4000, height: 3000, orientation: 1 };
    expect(placeImage(photo, 0)).toMatchObject({ pageWidth: 842, pageHeight: 631.5 });
    expect(placeImage({ ...photo, orientation: 6 }, 0)).toMatchObject({
      pageWidth: 631.5,
      pageHeight: 842,
    });
    expect(placeImage({ ...photo, orientation: 6 }, 1)).toMatchObject({ pageWidth: 842 });
  });

  // What EXIF defines: where the stored top left, top right… end up.
  it.each([
    [1, 'RGBW'],
    [2, 'GRWB'],
    [3, 'WBGR'],
    [4, 'BWRG'],
    [5, 'RBGW'],
    [6, 'BRWG'],
    [7, 'WGBR'],
    [8, 'GWRB'],
  ])('shows a photo with orientation %i upright', async (orientation, expected) => {
    const pdf = await toPdf([{ bytes: quartersJpeg(orientation) }]);
    expect(await quartersOf(pdf, 1)).toBe(expected);
  });

  it('turns a picture clockwise when asked, on top of its own orientation', async () => {
    const pdf = await toPdf([
      { bytes: quartersPng(), turns: 1 },
      { bytes: quartersPng(), turns: 2 },
      { bytes: quartersJpeg(6), turns: 3 },
    ]);
    expect(await quartersOf(pdf, 1)).toBe('BRWG');
    expect(await quartersOf(pdf, 2)).toBe('WBGR');
    expect(await quartersOf(pdf, 3)).toBe('RGBW');
  });

  it('keeps the data of a JPEG as it was', async () => {
    const photo = quartersJpeg(1);
    const pdf = await toPdf([{ bytes: photo }]);
    // From the first table to the end of the picture.
    const picture = photo.subarray(photo.indexOf(Buffer.from([0xff, 0xdb])));
    expect(pdf.includes(picture)).toBe(true);
  });

  it('says which picture it could not read', async () => {
    await expect(
      toPdf([{ bytes: quartersPng() }, { bytes: Buffer.from('not a picture') }]),
    ).rejects.toMatchObject({ notice: { code: 'image_unreadable', params: { page: 2 } } });
  });
});

describe('importing pictures', () => {
  let dir: string;
  let db: FairuzDatabase;
  let library: LibraryService;
  let projectId: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'fairuz-images-'));
    const paths = resolveStoragePaths({ dbPath: join(dir, 'm.sqlite'), allowTmpForTests: true });
    db = new FairuzDatabase(paths.dbPath);
    library = new LibraryService(db, paths, pdfium);
    projectId = db.createProject({ name: 'Course' }).id;
  });
  afterEach(async () => {
    await library.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const upload = (bytes: Buffer) => uploadOf(library, bytes);

  it('makes one document of several, in order', async () => {
    const pages = [
      { uploadId: await upload(quartersPng()), turns: 0 },
      { uploadId: await upload(quartersJpeg(6)), turns: 0 },
    ];
    const resource = await library.importImages({ projectId, title: 'Exercise sheet', pages });
    expect(resource).toMatchObject({
      kind: 'images',
      title: 'Exercise sheet',
      pageCount: 2,
      isScanned: true,
      captureProfile: 'vision_first',
    });
    expect(db.listResources(projectId)[0]?.kind).toBe('images');
    expect((await library.getResourceManifest(resource.id)).kind).toBe('images');
    // Sent once, kept once.
    expect(readdirSync(join(dir, 'uploads'))).toEqual([]);
  });

  it('adds nothing when one of them is unreadable, and leaves nothing behind', async () => {
    const good = await upload(quartersPng());
    const bad = await upload(Buffer.from('not a picture'));
    const pages = [good, bad].map((uploadId) => ({ uploadId, turns: 0 }));
    await expect(library.importImages({ projectId, title: 'Sheet', pages })).rejects.toThrow();
    expect(db.listResources(projectId)).toEqual([]);
    expect(readdirSync(join(dir, 'uploads'))).toEqual([]);
  });

  it('refuses more photos than the PDF engine has room for', async () => {
    const uploadId = await upload(quartersPng());
    truncateSync(library.uploads.pathOf(uploadId), 401 * 1024 * 1024);
    await expect(
      library.importImages({ projectId, title: 'Album', pages: [{ uploadId, turns: 0 }] }),
    ).rejects.toMatchObject({ notice: { code: 'file_too_large', params: { maxMb: 400 } } });
  });

  it('imports an uploaded PDF', async () => {
    const pdf = await toPdf([{ bytes: quartersPng() }]);
    const resource = await library.importResource({
      projectId,
      uploadId: await upload(pdf),
      fileName: 'Lecture 4.pdf',
    });
    expect(resource).toMatchObject({ kind: 'pdf', title: 'Lecture 4', pageCount: 1 });
    expect(readdirSync(join(dir, 'uploads'))).toEqual([]);
  });

  it('refuses an upload that is too large, before or while it comes in', async () => {
    const store = new UploadStore(join(dir, 'small'), { maxMb: 1 });
    const big = Buffer.alloc(1024 * 1024 + 1);
    const tooLarge = { notice: { code: 'file_too_large', params: { maxMb: 1 } } };
    await expect(store.receive(Readable.from([big]), big.byteLength)).rejects.toMatchObject(
      tooLarge,
    );
    await expect(store.receive(Readable.from([big]), null)).rejects.toMatchObject(tooLarge);
    expect(readdirSync(join(dir, 'small'))).toEqual([]);
  });

  it('leaves nothing of a refused upload, also where the disk is slow to make its file', async () => {
    const { open } = fs;
    const made: Promise<void>[] = [];
    const slow = vi.spyOn(fs, 'open').mockImplementation(((...args: Parameters<typeof open>) => {
      made.push(new Promise((done) => setTimeout(done, 20)).then(() => open(...args)));
    }) as typeof open);
    try {
      const store = new UploadStore(join(dir, 'slow'), { maxMb: 1 });
      const big = Buffer.alloc(1024 * 1024 + 1);
      await expect(store.receive(Readable.from([big]), null)).rejects.toThrow();
      await Promise.all(made);
      await new Promise((done) => setTimeout(done, 20));
      expect(readdirSync(join(dir, 'slow'))).toEqual([]);
    } finally {
      slow.mockRestore();
    }
  });

  it('removes uploads nobody imported after a day', () => {
    const store = library.uploads;
    store.removeAbandoned();
    mkdirSync(join(dir, 'uploads'));
    const old = join(dir, 'uploads', 'up_old');
    const recent = join(dir, 'uploads', 'up_recent');
    writeFileSync(old, 'x');
    writeFileSync(recent, 'x');
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    utimesSync(old, twoDaysAgo, twoDaysAgo);
    store.removeAbandoned();
    expect(readdirSync(join(dir, 'uploads'))).toEqual(['up_recent']);
  });
});
