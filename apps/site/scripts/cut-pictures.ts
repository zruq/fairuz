/**
 * Cuts the pictures of the site out of the large originals, which are not in the repository.
 *
 *     node apps/site/scripts/cut-pictures.ts <folder with the originals> [name …]
 *
 * What comes out goes into `src/pictures/` and is committed. Astro makes the sizes a page needs from
 * those. Where the originals come from is in `src/pictures/CREDITS.md`.
 */
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp, { type Sharp } from 'sharp';

interface Cut {
  from: string;
  /** Left, top, width and height, in pixels of the original. The whole picture without one. */
  box?: [left: number, top: number, width: number, height: number];
  /** Twice as wide as the layout ever shows it, or as wide as there is. */
  width?: number;
  /** Lighter, for one that is very dark on a screen. */
  gamma?: number;
}

const PAINTINGS: Record<string, Cut> = {
  fragonard: { from: 'fragonard-young-girl-reading.jpg', width: 2200 },
  scroll: { from: 'reading-a-sutra-by-moonlight.png', box: [60, 60, 2890, 6600], width: 1200 },
  euclid: { from: 'raphael-school-of-athens-euclid.jpg', box: [20, 40, 1984, 2400] },
  buffalo: { from: 'hokkei-sage-on-a-buffalo.jpg', box: [100, 80, 2990, 3450], width: 2000 },
  astronomer: { from: 'vermeer-astronomer.jpg', width: 2000, gamma: 1.3 },
  shelves: { from: 'yi-taek-gyun-bookshelves.jpg', box: [4794, 454, 6617, 2980], width: 3000 },
  'shelves-phone': {
    from: 'yi-taek-gyun-bookshelves.jpg',
    box: [7044, 454, 3313, 2981],
    width: 1800,
  },
  school: { from: 'shaikh-zada-laila-and-majnun-in-school.jpg', box: [730, 1600, 1284, 1624] },
  emir: { from: 'osman-hamdi-young-emir-1878.jpg', width: 3000 },
  'emir-phone': { from: 'osman-hamdi-young-emir-1878.jpg', box: [40, 0, 1880, 1994], width: 1800 },
  chair: { from: 'van-gogh-gauguins-chair.jpg', width: 2200 },
  student: { from: 'verhout-sleeping-student.jpg', box: [110, 100, 3640, 4670], width: 1800 },
  nobleman: { from: 'nobleman-reading.jpg', box: [200, 500, 2100, 2900], width: 1300 },
  schoolmistress: {
    from: 'chardin-little-schoolmistress.jpg',
    box: [40, 40, 3920, 3075],
    width: 2600,
  },
  curiosity: {
    from: 'ter-borch-curiosity.jpg',
    box: [230, 560, 2700, 2840],
    width: 2400,
    gamma: 1.18,
  },
  clock: { from: 'farrukh-elephant-clock.jpg', box: [58, 155, 2370, 3380], width: 1700 },
  // The whole tower, and the five places on it that `src/tower.ts` goes to.
  babel: { from: 'bruegel-tower-of-babel.jpg', width: 3000 },
  'babel-aid': {
    from: 'bruegel-tower-of-babel.jpg',
    box: [1200, 12800, 15600, 9140],
    width: 2600,
  },
  'babel-try': {
    from: 'bruegel-tower-of-babel.jpg',
    box: [16800, 10000, 11200, 9000],
    width: 2600,
  },
  'babel-plugin': {
    from: 'bruegel-tower-of-babel.jpg',
    box: [4800, 5000, 11200, 9000],
    width: 2600,
  },
  'babel-app': {
    from: 'bruegel-tower-of-babel.jpg',
    box: [10000, 1800, 12000, 9600],
    width: 2600,
  },
  'babel-translate': {
    from: 'bruegel-tower-of-babel.jpg',
    box: [9200, 0, 12800, 9600],
    width: 2600,
  },
  letter: { from: 'cassatt-the-letter.jpg', box: [358, 338, 1450, 2230] },
  visitor: { from: 'degas-mary-cassatt-at-the-louvre.jpg' },
};

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error('Say in which folder the originals are');
const target = resolve(import.meta.dirname, '../src/pictures');
mkdirSync(target, { recursive: true });

const open = ({ from, box }: Cut) => {
  const picture = sharp(join(resolve(folder), from), { limitInputPixels: false });
  if (!box) return picture;
  const [left, top, width, height] = box;
  return picture.extract({ left, top, width, height });
};
const isAsked = (name: string) => only.length === 0 || only.includes(name);

for (const [name, cut] of Object.entries(PAINTINGS)) {
  if (!isAsked(name)) continue;
  const picture = open(cut);
  if (cut.width) picture.resize({ width: cut.width });
  if (cut.gamma) {
    const table = 1 / cut.gamma;
    const { data, info } = await picture.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i++) data[i] = Math.round(255 * (data[i]! / 255) ** table);
    const { width, height, channels } = info;
    await save(sharp(data, { raw: { width, height, channels } }), `${name}.jpg`);
  } else {
    await save(picture, `${name}.jpg`);
  }
}

async function save(picture: Sharp, name: string): Promise<void> {
  const file = join(target, name);
  const encoded = picture.jpeg({ quality: 88, mozjpeg: true });
  const { width, height } = await encoded.toFile(file);
  console.log(`${name}  ${width} × ${height}  ${Math.round(statSync(file).size / 1000)} KB`);
}
