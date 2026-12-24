import libheifUrl from 'libheif-js/libheif-wasm/libheif-bundle.mjs?url';

/** Pictures are drawn here: on the page's own thread, saving one waits until the page is idle. */

/** The part of libheif that is used here. */
interface HeifImage {
  get_width(): number;
  get_height(): number;
  is_primary(): boolean;
  display(target: ImageData, done: (shown: ImageData | null) => void): void;
  free(): void;
}
interface Libheif {
  HeifDecoder: new () => { decode(bytes: Uint8Array): HeifImage[] };
}

/** Turns an iPhone photo into a JPEG, or draws a picture small or in pieces, as pages. */
export type PictureJob =
  | { kind: 'heic'; file: Blob }
  | {
      kind: 'thumbnail';
      file: Blob;
      /** Of its shorter side. */
      px: number;
      /** At most this many times its width; the rest is cut off. */
      tallest: number;
    }
  | {
      kind: 'pages';
      file: Blob;
      /** Quarter turns clockwise. */
      turns: number;
      pieces: readonly Piece[];
      maxPixels: number;
      type: 'image/jpeg' | 'image/png';
      quality: number;
    };

/** Null when the picture cannot be read. */
export type PictureReply = Blob[] | null;

/** libheif stays a file of its own, as it was published (LGPL): anyone can put another in place. */
let library: Promise<Libheif> | null = null;
function loadLibrary(): Promise<Libheif> {
  library ??= import(/* @vite-ignore */ libheifUrl).then((module: { default: () => Libheif }) =>
    module.default(),
  );
  return library;
}

async function toJpeg(file: Blob): Promise<Blob> {
  const { HeifDecoder } = await loadLibrary();
  const images = new HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
  try {
    const image = images.find((candidate) => candidate.is_primary()) ?? images[0];
    if (!image) throw new Error('No picture inside');
    // Upright already: libheif turns it the way the camera was held.
    const pixels = new ImageData(image.get_width(), image.get_height());
    await new Promise<void>((resolve, reject) => {
      image.display(pixels, (shown) => (shown ? resolve() : reject(new Error('Not decoded'))));
    });
    const canvas = new OffscreenCanvas(pixels.width, pixels.height);
    canvas.getContext('2d')?.putImageData(pixels, 0, 0);
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
  } finally {
    for (const image of images) image.free();
  }
}

interface Piece {
  /** Of the turned picture, from the top. */
  top: number;
  height: number;
}

async function drawPiece(
  picture: ImageBitmap,
  turns: number,
  { top, height }: Piece,
  scale: number,
  options: ImageEncodeOptions,
): Promise<Blob> {
  const width = turns % 2 === 1 ? picture.height : picture.width;
  const fullHeight = turns % 2 === 1 ? picture.width : picture.height;
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * scale)),
    Math.max(1, Math.round(height * scale)),
  );
  // Kept in memory: from the graphics card, reading it back takes longer than drawing it.
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('No canvas');
  // Under see-through parts, paper.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.scale(scale, scale);
  context.translate(0, -top);
  if (turns === 1) context.translate(width, 0);
  if (turns === 2) context.translate(width, fullHeight);
  if (turns === 3) context.translate(0, fullHeight);
  context.rotate((turns * Math.PI) / 2);
  context.drawImage(picture, 0, 0);
  return canvas.convertToBlob(options);
}

async function toImages(job: Exclude<PictureJob, { kind: 'heic' }>): Promise<Blob[]> {
  const picture = await createImageBitmap(job.file);
  try {
    if (job.kind === 'thumbnail') {
      const { width, height } = picture;
      const piece = { top: 0, height: Math.min(height, width * job.tallest) };
      const scale = Math.min(1, job.px / Math.min(width, height));
      return [await drawPiece(picture, 0, piece, scale, { type: 'image/jpeg', quality: 0.8 })];
    }
    const { turns, pieces, maxPixels, type, quality } = job;
    const width = turns % 2 === 1 ? picture.height : picture.width;
    const pages: Blob[] = [];
    for (const piece of pieces) {
      const scale = Math.min(1, Math.sqrt(maxPixels / (width * piece.height)));
      pages.push(await drawPiece(picture, turns, piece, scale, { type, quality }));
    }
    return pages;
  } finally {
    picture.close();
  }
}

self.addEventListener('message', ({ data: job }: MessageEvent<PictureJob>) => {
  void (job.kind === 'heic' ? toJpeg(job.file).then((jpeg) => [jpeg]) : toImages(job))
    .catch((err: unknown) => {
      console.warn('[fairuz/files] picture not read', err);
      return null;
    })
    .then((images) => self.postMessage(images satisfies PictureReply));
});
