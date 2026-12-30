import { mapOutsideCode } from './mentions.ts';

/**
 * A picture in the text of a question or a note, as Markdown has it:
 * `![Two lines that cross](fairuz-drawing:drw_1)`. It is one that Fairuz has: a plot, a picture from
 * the chat, or a part of a page (`fairuz-crop:`). A question only has the first kind, with a copy of
 * its own of any part of a page.
 */
export interface PictureInText {
  /** What is to be seen on it, for those who can't see it, as it is written there. */
  words: string;
  address: string;
}

const DRAWING = 'fairuz-drawing:';

// What is said of it can hold escaped brackets, or a pair as it is.
const PICTURE_RE =
  /(?<=(?<!\\)(?:\\\\)*)!\[((?:\\.|[^\\[\]]|\[(?:\\.|[^\\[\]])*\])*)\]\([ \t]*<?([^)\s>]*)>?(?:\s+(?:"[^"]*"|'[^']*'))?[ \t]*\)/g;

/** Puts something else where the pictures are in a Markdown text. One in code is only shown there. */
export const replacePictures = (
  markdown: string,
  replace: (picture: PictureInText, link: string) => string,
): string =>
  mapOutsideCode(markdown, (prose) =>
    prose.replace(PICTURE_RE, (link: string, words: string, address: string) =>
      replace({ words, address }, link),
    ),
  );

export function picturesIn(markdown: string): PictureInText[] {
  const found: PictureInText[] = [];
  replacePictures(markdown, (picture, link) => {
    found.push(picture);
    return link;
  });
  return found;
}

export const pictureLink = (words: string, address: string): string => `![${words}](${address})`;

export const drawingAddress = (drawingId: string): string => `${DRAWING}${drawingId}`;

/** Which saved picture an address names, or null when it is anything else. */
export const drawingIdOf = (address: string): string | null =>
  address.startsWith(DRAWING) ? address.slice(DRAWING.length) || null : null;

/**
 * The id that the address of a picture has, however a model wrote it: it mixes up the two kinds, leaves
 * the kind out, and copies the name of the file from its folder.
 */
export const pictureIdIn = (address: string): string | null =>
  /^(?:fairuz-(?:drawing|crop):|(?:\.\/)?(?:drawings|crops)\/)?((?:drw|crop)_[\w-]+)(?:\.\w+)?$/.exec(
    address,
  )?.[1] ?? null;
