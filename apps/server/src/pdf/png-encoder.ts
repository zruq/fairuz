import { deflateSync, inflateSync } from 'node:zlib';
import jpeg from 'jpeg-js';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    const byte = buf[i] ?? 0;
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, data: Uint8Array): Buffer {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  chunk.writeUInt32BE(crc, 8 + data.length);
  return chunk;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Minimal deterministic RGBA -> PNG encoder using Node built-in zlib.
 * Zero native or third-party dependencies.
 */
export function encodeRgbaToPng(rgba: Uint8Array, width: number, height: number): Buffer {
  const expectedLength = width * height * 4;
  if (width <= 0 || height <= 0 || rgba.length < expectedLength) {
    throw new Error(`Invalid RGBA buffer (${rgba.length} bytes) for ${width}x${height}`);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Turns a PNG made by `encodeRgbaToPng` into a JPEG. */
export function pngToJpeg(png: Buffer, quality: number): Buffer {
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  // The signature, IHDR and one IDAT chunk, whose rows are not filtered.
  const idat = PNG_SIGNATURE.length + 25;
  const raw = inflateSync(png.subarray(idat + 8, idat + 8 + png.readUInt32BE(idat)));
  const stride = width * 4;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1) + 1;
    data.set(raw.subarray(rowStart, rowStart + stride), y * stride);
  }
  return jpeg.encode({ data, width, height }, quality).data;
}
