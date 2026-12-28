import type { APIRoute } from 'astro';
import sharp from 'sharp';
import icon from '../../../web/public/favicon.svg?raw';

/**
 * The icon once more, for whoever does not take an SVG: Google's results are among them. It has to
 * stay at this address, where many look without being told.
 */
const SIZE = 96;

export const GET: APIRoute = async () => {
  const picture = await sharp(Buffer.from(icon)).resize(SIZE).png().toBuffer();
  // An ICO is a list of pictures, here with one that is a PNG.
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt8(SIZE, 6);
  head.writeUInt8(SIZE, 7);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(picture.length, 14);
  head.writeUInt32LE(head.length, 18);
  return new Response(new Uint8Array(Buffer.concat([head, picture])));
};
