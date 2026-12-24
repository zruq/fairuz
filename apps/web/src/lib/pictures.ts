import { runPictureJob } from './picture-worker.ts';

type PictureType = 'jpeg' | 'png' | 'heic' | 'avif' | 'webp' | 'other';

/** Higher than wide by more than any phone: a screenshot of a whole conversation or web page. */
const TALL = 2.5;
/** Of an A4 page. */
const PAGE_RATIO = Math.SQRT2;
/** Of a page, shown again on the next one: a line cut in two is whole on one of them. */
const OVERLAP = 0.05;

/** Sharp enough for small print over a whole page. */
const MAX_PIXELS = 24_000_000;
/** An A4 page at 180 dots per inch: small print stays readable. */
const MIN_PIXELS = 3_000_000;
/** For all the photos of a document, which is read into memory whole each time it is used. */
const BUDGET_BYTES = 200_000_000;
/** What a detailed photo takes as a JPEG at the quality used for many. */
const BYTES_PER_PIXEL = 0.25;
/** A HEIC photo grows about this much as a JPEG. */
const HEIC_GROWTH = 2.5;

const THUMBNAIL_PX = 160;
/** Sharp under the mark of the first steps, on a screen with small pixels too. */
const COVER_PX = 360;

/** By what is inside: phones and chats rename photos without converting them. */
export function pictureType(start: Uint8Array): PictureType {
  if (start[0] === 0xff && start[1] === 0xd8) return 'jpeg';
  if (start[0] === 0x89 && start[1] === 0x50) return 'png';
  const text = String.fromCharCode(...start);
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.slice(4, 8) !== 'ftyp') return 'other';
  // `mif1` says only that it is of this family; the list after it says which kind.
  const brands = text.slice(8);
  return /avi[fs]/.test(brands) ? 'avif' : 'heic';
}

async function typeOf(blob: Blob): Promise<PictureType> {
  return pictureType(new Uint8Array(await blob.slice(0, 40).arrayBuffer()));
}

/** Pieces of a picture, from the top, each the height of a page. One for most pictures. */
export function pagesOf(width: number, height: number): Array<{ top: number; height: number }> {
  if (height <= width * TALL) return [{ top: 0, height }];
  const page = Math.round(width * PAGE_RATIO);
  const step = page * (1 - OVERLAP);
  const count = Math.ceil((height - page) / step) + 1;
  return Array.from({ length: count }, (_, i) => ({
    top: Math.round(((height - page) * i) / (count - 1)),
    height: page,
  }));
}

export interface PictureLimits {
  maxPixels: number;
  /** A heavier one is made lighter. */
  maxBytes: number;
  quality: number;
}

/** Photos go as they are until there are too many of them; then each gets its share. */
export function limitsFor(files: ReadonlyArray<Pick<File, 'name' | 'size'>>): PictureLimits {
  const bytes = files.reduce(
    (sum, { name, size }) => sum + size * (/\.hei[cf]$/i.test(name) ? HEIC_GROWTH : 1),
    0,
  );
  if (bytes <= BUDGET_BYTES) {
    return { maxPixels: MAX_PIXELS, maxBytes: Number.POSITIVE_INFINITY, quality: 0.92 };
  }
  const maxBytes = BUDGET_BYTES / files.length;
  const maxPixels = Math.min(MAX_PIXELS, Math.max(MIN_PIXELS, maxBytes / BYTES_PER_PIXEL));
  return { maxPixels, maxBytes, quality: 0.85 };
}

const jpegs = new WeakMap<Blob, Promise<Blob>>();
let lastJpeg: Promise<unknown> = Promise.resolve();

/** The picture as something the browser can draw. */
async function drawable(file: Blob): Promise<Blob> {
  if ((await typeOf(file)) !== 'heic') return file;
  let jpeg = jpegs.get(file);
  if (!jpeg) {
    // One at a time: each takes about 200 MB.
    jpeg = lastJpeg.then(async () => (await runPictureJob({ kind: 'heic', file }))[0]!);
    jpegs.set(file, jpeg);
    lastJpeg = jpeg.catch(() => {});
  }
  return jpeg;
}

/** Width and height as shown, without decoding the whole picture. */
async function shownSize(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Picture not read'));
      image.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * The picture as the pages it becomes, JPEG or PNG. One that fits a page goes as it is, untouched;
 * `turns` is what is left to turn.
 */
export async function picturePages(
  file: Blob,
  turns: number,
  limits: PictureLimits,
): Promise<Array<{ image: Blob; turns: number }>> {
  const source = await drawable(file);
  const type = await typeOf(source);
  const size = await shownSize(source);
  const [width, height] = turns % 2 === 1 ? [size.height, size.width] : [size.width, size.height];
  const pieces = pagesOf(width, height);
  const heavy = source.size > limits.maxBytes;
  const fits = pieces.length === 1 && width * height <= limits.maxPixels && !heavy;
  if (fits && (type === 'jpeg' || type === 'png')) return [{ image: source, turns }];

  // Photos stay small as JPEG; drawings and screenshots stay sharp as PNG.
  const isPhoto = heavy || (type !== 'png' && type !== 'other');
  const images = await runPictureJob({
    kind: 'pages',
    file: source,
    turns,
    pieces,
    maxPixels: limits.maxPixels,
    type: isPhoto ? 'image/jpeg' : 'image/png',
    quality: limits.quality,
  });
  return images.map((image) => ({ image, turns: 0 }));
}

const thumbnails = new WeakMap<Blob, Promise<string>>();

/** A small picture as a data URL. Of a very tall one, the top is enough to know it by. */
export function thumbnailOf(file: Blob): Promise<string> {
  let thumbnail = thumbnails.get(file);
  if (!thumbnail) {
    thumbnail = drawable(file)
      .then((source) =>
        runPictureJob({ kind: 'thumbnail', file: source, px: THUMBNAIL_PX, tallest: TALL }),
      )
      .then(([image]) => dataUrlOf(image!));
    thumbnails.set(file, thumbnail);
  }
  return thumbnail;
}

/** The picture to show by itself, and its width for a height of 1. Fails when it can't be opened. */
export async function pictureCover(file: Blob): Promise<{ src: string; aspect: number }> {
  const source = await drawable(file);
  const job = { kind: 'thumbnail', file: source, px: COVER_PX, tallest: TALL } as const;
  const [image] = await runPictureJob(job);
  const { width, height } = await shownSize(image!);
  return { src: await dataUrlOf(image!), aspect: width / height };
}

/** Starts on what takes long before the picture can be added: an iPhone photo is converted first. */
export function getReady(file: Blob): void {
  drawable(file).catch(() => {});
}

export type PictureFile = Awaited<ReturnType<typeof pictureFile>>;

/**
 * The longest side of a picture for the tutor. Anthropic refuses a whole request with one over 8,000
 * pixels, or over about 2,000 once there are more than 20 pictures in it (as of 2026-12).
 */
const TUTOR_PICTURE_PX = 2_000;

/**
 * A picture that a plugin made, the way the server takes it. It is drawn again, on white: whatever
 * it was before, it is a PNG then that every model takes. Fails when nothing can be drawn of it.
 */
export async function pictureFile(picture: Blob) {
  const url = URL.createObjectURL(picture);
  try {
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new Error('It is no picture that can be opened.');
    });
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight) throw new Error('The picture has no size.');
    const scale = Math.min(1, TUTOR_PICTURE_PX / Math.max(naturalWidth, naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const { width, height } = canvas;
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, width, height);
    pen.drawImage(image, 0, 0, width, height);
    const fileBase64 = canvas.toDataURL('image/png').replace(/^data:[^;]+;base64,/, '');
    return { fileBase64, mimeType: 'image/png' as const, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrlOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Picture not read'));
    reader.readAsDataURL(blob);
  });
}
