/** The side of an A4 page, in points: a picture's longer side takes it. */
const LONG_SIDE = 842;
/** More than any camera takes; decoding a bigger one could use up the memory. */
const MAX_PIXELS = 200_000_000;

export interface ImageHeader {
  type: 'jpeg' | 'png';
  /** As stored, before it is turned upright. */
  width: number;
  height: number;
  /** How the camera was held: the EXIF orientation, 1 (upright) to 8. */
  orientation: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Null for anything but a JPEG or PNG of a size that can be shown. */
export function readImageHeader(bytes: Uint8Array): ImageHeader | null {
  const header = PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)
    ? pngHeader(bytes)
    : bytes[0] === 0xff && bytes[1] === 0xd8
      ? jpegHeader(bytes)
      : null;
  if (!header) return null;
  const pixels = header.width * header.height;
  return pixels > 0 && pixels <= MAX_PIXELS ? header : null;
}

function pngHeader(bytes: Uint8Array): ImageHeader | null {
  if (bytes.byteLength < 24) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { type: 'png', width: view.getUint32(16), height: view.getUint32(20), orientation: 1 };
}

function jpegHeader(bytes: Uint8Array): ImageHeader | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let orientation = 1;
  // Segments: FF, a marker, and a length that counts itself.
  for (let at = 2; at + 9 < bytes.byteLength;) {
    const marker = bytes[at + 1] ?? 0;
    // Fill bytes, and what some cameras leave between segments: every reader steps over it.
    if (bytes[at] !== 0xff || marker === 0xff) {
      at += 1;
      continue;
    }
    // The picture itself, or its end, and still no size.
    if (marker === 0xda || marker === 0xd9) return null;
    // Markers that stand alone.
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2;
      continue;
    }
    const length = view.getUint16(at + 2);
    if (length < 2) return null;
    // SOF0 to SOF15, without the tables (C4, CC) and the reserved C8.
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) {
      const height = view.getUint16(at + 5);
      const width = view.getUint16(at + 7);
      return { type: 'jpeg', width, height, orientation };
    }
    if (marker === 0xe1) {
      orientation = exifOrientation(bytes.subarray(at + 4, at + 2 + length)) ?? orientation;
    }
    at += 2 + length;
  }
  return null;
}

/** From an APP1 segment, or null when it says nothing usable. */
function exifOrientation(segment: Uint8Array): number | null {
  const start = 6;
  if (String.fromCharCode(...segment.subarray(0, 4)) !== 'Exif') return null;
  const tiff = new DataView(segment.buffer, segment.byteOffset, segment.byteLength);
  try {
    const little = tiff.getUint16(start) === 0x4949;
    const directory = start + tiff.getUint32(start + 4, little);
    const count = tiff.getUint16(directory, little);
    for (let i = 0; i < count; i++) {
      const entry = directory + 2 + i * 12;
      if (tiff.getUint16(entry, little) !== 0x0112) continue;
      const value = tiff.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : null;
    }
  } catch {
    // Cut short, or offsets that lead nowhere.
  }
  return null;
}

/** For each EXIF orientation: mirrored left to right first, then turned clockwise in quarters. */
const UPRIGHT: ReadonlyArray<{ mirrored: boolean; turns: number }> = [
  { mirrored: false, turns: 0 },
  { mirrored: true, turns: 0 },
  { mirrored: false, turns: 2 },
  { mirrored: true, turns: 2 },
  { mirrored: true, turns: 3 },
  { mirrored: false, turns: 1 },
  { mirrored: true, turns: 1 },
  { mirrored: false, turns: 3 },
];

/** a, b, c, d, e, f of a PDF matrix: x' = ax + cy + e, y' = bx + dy + f. */
export type Matrix = [number, number, number, number, number, number];

/**
 * A page that a picture fills, and how the picture lies on it. PDF draws an image in the square
 * from (0, 0) to (1, 1) with y going up, so the matrix turns that square and stretches it.
 */
export function placeImage(
  { width, height, orientation }: Pick<ImageHeader, 'width' | 'height' | 'orientation'>,
  extraTurns: number,
): { pageWidth: number; pageHeight: number; matrix: Matrix } {
  const upright = UPRIGHT[orientation - 1] ?? { mirrored: false, turns: 0 };
  const turns = (upright.turns + extraTurns) % 4;
  let [a, b, c, d, e, f]: Matrix = upright.mirrored ? [-1, 0, 0, 1, 1, 0] : [1, 0, 0, 1, 0, 0];
  // A quarter turn clockwise takes (x, y) to (y, 1 - x).
  for (let i = 0; i < turns; i++) [a, b, c, d, e, f] = [b, -a, d, -c, f, 1 - e];
  const [shownWidth, shownHeight] = turns % 2 === 1 ? [height, width] : [width, height];
  const scale = LONG_SIDE / Math.max(shownWidth, shownHeight);
  const pageWidth = shownWidth * scale;
  const pageHeight = shownHeight * scale;
  return {
    pageWidth,
    pageHeight,
    matrix: [
      a * pageWidth,
      b * pageHeight,
      c * pageWidth,
      d * pageHeight,
      e * pageWidth,
      f * pageHeight,
    ],
  };
}
