import {
  type DrawItemInput,
  type DrawnItem,
  type DrawnPlace,
  type DrawPlaceInput,
  type NormalizedBBox,
  placesOf,
  type Resource,
  type Shares,
  type TutorMarkInput,
} from '@fairuz/contracts';
import type { PlaceCounting } from '../providers/places-in-pictures.ts';
import type { LibraryService } from '../resources/library-service.ts';
import type { TextFile } from '../texts/text-file.ts';
import { whyNot } from '../tools/mark-tools.ts';

/** What the tutor looked at, which its places are in. */
export interface Look {
  width: number;
  height: number;
  /** The part of the page or the picture that it showed. */
  region: Shares;
  /** The picture in a text, or null for a page. */
  on: { part: number; picture: number; at: number } | null;
}

/** With how its model counts places, or why there can be none. */
type Aim = (Look & { places: PlaceCounting }) | { missing: string };

/** Where to draw, and what that place allows. */
interface FoundPlace {
  place: DrawnPlace;
  /** Named by where it is in a picture, so it has to be looked at again. */
  isAimed: boolean;
  /** Between lines of running text, where only a line under the words has room. */
  isTight: boolean;
}
type Found = FoundPlace | { problem: string };

const MAX_TEXT = 400;
/** Pixels this far outside of the picture are a slip of the hand. */
const SLIP = 0.03;
/** So much of an area is running text, and it is about the words. */
const MOSTLY_TEXT = 0.3;

const NO_ROOM_BETWEEN_LINES =
  'Between lines of text there is no room for that. Underline the words at each place instead, with a number, and say in your reply how they belong together.';

const right = ({ x, width }: Shares) => x + width;
const bottom = ({ y, height }: Shares) => y + height;
function shared(a: Shares, b: Shares): NormalizedBBox | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(right(a), right(b)) - x;
  const height = Math.min(bottom(a), bottom(b)) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}
const around = (boxes: readonly NormalizedBBox[]): NormalizedBBox => {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map(right)) - x,
    height: Math.max(...boxes.map(bottom)) - y,
  };
};

/** Finds the places of one call on one page. */
export class PlaceFinder {
  private readonly words = new Map<string, Found>();
  private readonly library: LibraryService;
  private readonly file: { resource: Resource; pageNum: number; text: TextFile | null };
  private readonly look: Aim;
  private readonly lines: readonly NormalizedBBox[];

  private constructor(
    library: LibraryService,
    file: PlaceFinder['file'],
    look: Aim,
    lines: readonly NormalizedBBox[],
  ) {
    this.library = library;
    this.file = file;
    this.look = look;
    this.lines = lines;
  }

  static async on(
    library: LibraryService,
    { resource, pageNum }: { resource: Resource; pageNum: number },
    look: Aim,
    items: readonly DrawItemInput[],
  ): Promise<PlaceFinder> {
    const text = await library.fileText(resource);
    const lines = await library.runningLines(resource, pageNum);
    const finder = new PlaceFinder(library, { resource, pageNum, text }, look, lines);
    const passages = items.flatMap(namedIn).filter((place) => 'firstWords' in place);
    const marks = passages.map((passage): TutorMarkInput => ({ pageNum, ...passage }));
    const places = marks.length > 0 ? await library.placesToMark(resource, marks) : [];
    places.forEach((found, i) => {
      finder.words.set(
        JSON.stringify(passages[i]),
        'problem' in found
          ? { problem: whyNot(found.problem) }
          : {
              place: {
                in: 'words',
                spot: found.spot.spot,
                text: found.text.replace(/\s+/g, ' ').slice(0, MAX_TEXT),
              },
              isAimed: false,
              isTight: finder.isBetweenLines(found.spot.spot),
            },
      );
    });
    return finder;
  }

  /** Words of a text always are; those of a PDF can also be the label of a figure. */
  private isBetweenLines(spot: Extract<DrawnPlace, { in: 'words' }>['spot']): boolean {
    return spot.in === 'text' || spot.boxes.some((box) => this.lines.some((l) => shared(l, box)));
  }

  private find(named: DrawPlaceInput): Found {
    if ('firstWords' in named) return this.words.get(JSON.stringify(named))!;
    if ('picture' in named) return this.wholePicture(named.picture);
    const { look } = this;
    if ('missing' in look) return { problem: look.missing };
    const { region, on, places } = look;
    const { width, height } = places.sizeOf(look);
    const [left, top, to, foot] = cornersOf(named, places);
    const isOut = (value: number, size: number) =>
      value < -size * SLIP || value > size * (1 + SLIP);
    if (isOut(left, width) || isOut(to, width) || isOut(top, height) || isOut(foot, height)) {
      return {
        problem: `That is outside of the picture you looked at, ${
          places.in === 'pixels'
            ? `which is ${width} × ${height} pixels`
            : 'where places go from 0 to 1000'
        }.`,
      };
    }
    const share = (value: number, size: number) => Math.max(0, Math.min(1, value / size));
    const [x, y] = [share(left, width), share(top, height)];
    const box: Shares = {
      x: Math.min(1, region.x + x * region.width),
      y: Math.min(1, region.y + y * region.height),
      width: (share(to, width) - x) * region.width,
      height: (share(foot, height) - y) * region.height,
    };
    box.width = Math.min(box.width, 1 - box.x);
    box.height = Math.min(box.height, 1 - box.y);
    if (on) return { place: { in: 'picture', ...on, box }, isAimed: true, isTight: false };
    return { place: { in: 'page', box }, isAimed: true, isTight: this.isOnText(box) };
  }

  /** Whether an area is about the words in it, or a point is on some. */
  private isOnText(box: Shares): boolean {
    const size = box.width * box.height;
    if (size === 0) {
      const { x, y } = box;
      return this.lines.some((l) => x > l.x && x < right(l) && y > l.y && y < bottom(l));
    }
    const covered = this.lines.reduce((sum, line) => {
      const part = shared(line, box);
      return sum + (part ? part.width * part.height : 0);
    }, 0);
    return covered / size > MOSTLY_TEXT;
  }

  private wholePicture(number: number): Found {
    const { text, pageNum } = this.file;
    if (!text) return { problem: whyNot({ status: 'is_pdf' }) };
    const { part, picture, start: at } = text.pictureOn(pageNum, number) ?? {};
    if (part === undefined || picture === undefined || at === undefined) {
      return { problem: whyNot({ status: 'no_picture' }) };
    }
    const box = { x: 0, y: 0, width: 1, height: 1 };
    return { place: { in: 'picture', part, picture, at, box }, isAimed: false, isTight: false };
  }

  /** The words that an area is about, as if they had been named. */
  private async wordsIn(box: Shares): Promise<DrawnPlace | null> {
    const boxes = this.lines.flatMap((line) => shared(line, box) ?? []);
    if (boxes.length === 0) return null;
    const { resource, pageNum } = this.file;
    const bbox = around(boxes);
    const words = await this.library.wordsInArea(resource, pageNum, bbox);
    const text = words.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    return { in: 'words', spot: { in: 'page', bbox, boxes }, text };
  }

  /** An item with its places, or why it cannot be drawn. */
  async item(
    input: DrawItemInput,
  ): Promise<{ item: DrawnItem; isAimed: boolean } | { problem: string }> {
    const found: FoundPlace[] = [];
    for (const named of namedIn(input)) {
      const place = this.find(named);
      if ('problem' in place) return place;
      found.push(place);
    }
    const { number, label, side } = input;
    const said = {
      ...(number ? { number } : {}),
      ...(label ? { label } : {}),
      ...(side ? { side } : {}),
    };
    const isAimed = found.some((one) => one.isAimed);
    const places = found.map(({ place }) => place);
    switch (input.draw) {
      case 'curve':
      case 'arrow':
      case 'line': {
        if (found.some(({ isTight }) => isTight)) return { problem: NO_ROOM_BETWEEN_LINES };
        const item: DrawnItem =
          input.draw === 'curve'
            ? { ...said, kind: 'curve', through: places }
            : {
                ...said,
                kind: input.draw,
                from: input.from ? places[0]! : null,
                to: places.at(-1)!,
                bend: input.bend,
              };
        return onOneSheet(item)
          ? { item, isAimed }
          : { problem: 'It goes from one picture to another. Draw on each of them by itself.' };
      }
      default: {
        const [{ place, isTight }] = found as [FoundPlace];
        if (input.draw === 'label' && !label && !number) {
          return { problem: 'A label needs its words.' };
        }
        if (!isTight)
          return { item: { ...said, kind: kindFor(input.draw, place), on: place }, isAimed };
        const words = place.in === 'page' ? await this.wordsIn(place.box) : place;
        // A point on a line of text is about no words.
        if (!words) return { problem: NO_ROOM_BETWEEN_LINES };
        return { item: { ...said, kind: 'underline', on: words }, isAimed };
      }
    }
  }
}

/** The places that an item names, in order. */
function namedIn(item: DrawItemInput): DrawPlaceInput[] {
  switch (item.draw) {
    case 'curve':
      return item.through;
    case 'arrow':
    case 'line':
      return item.from ? [item.from, item.to] : [item.to];
    default:
      return [item.on];
  }
}

/** Round all of a picture there is only room for a frame, just inside of it. */
function kindFor(
  draw: 'ring' | 'frame' | 'underline' | 'tick' | 'label',
  place: DrawnPlace,
): typeof draw {
  const isAll = place.in !== 'words' && place.box.width > 0.9 && place.box.height > 0.9;
  return draw === 'ring' && isAll ? 'frame' : draw;
}

type Corners = readonly [number, number, number, number];

/** Left, top, right and bottom, in whatever order the model has them. */
function cornersOf(
  named: { box: Corners } | { point: readonly [number, number] },
  places: PlaceCounting,
): Corners {
  const [a, b, c, d] = 'point' in named ? [...named.point, ...named.point] : named.box;
  return inOrder(places.in === 'thousandths' ? [b, a, d, c] : [a, b, c, d]);
}

const inOrder = ([left, top, to, foot]: Corners): Corners => [
  Math.min(left, to),
  Math.min(top, foot),
  Math.max(left, to),
  Math.max(top, foot),
];

const sheetOf = (place: DrawnPlace): string =>
  place.in === 'picture' ? `${place.part}:${place.picture}` : 'page';
const onOneSheet = (item: DrawnItem): boolean => new Set(placesOf(item).map(sheetOf)).size === 1;
