/**
 * The pictures in a written answer. Each is on a line of its text, as in a note, so there can be several
 * with words between them. While a quiz is taken, a sketch also says which one it is, so that they can
 * go on with it: `![sketch](fairuz-drawing:drw_1#sk_1)`. It has no drawing until there is a picture of it.
 */
export interface PictureInAnswer {
  drawingId: string | null;
  sketchId: string | null;
  isSketch: boolean;
}

const PICTURE = /!\[([^\]]*)\]\(fairuz-drawing:([\w-]*)(?:#([\w-]+))?\)/g;

/** Also the copy of one, which has no id of its own: its description still says so. */
export const isSketch = (sketchId: string | null | undefined, alt: string | null | undefined) =>
  Boolean(sketchId) || alt === 'sketch';

const pictureOf = ([, alt, drawingId, sketchId]: RegExpMatchArray): PictureInAnswer => ({
  drawingId: drawingId || null,
  sketchId: sketchId ?? null,
  isSketch: isSketch(sketchId, alt),
});

export const picturesInAnswer = (answer: string): PictureInAnswer[] =>
  [...answer.matchAll(PICTURE)].map(pictureOf);

/** The answer with something else in the place of each picture. */
export const withPicturesAs = (answer: string, as: (picture: PictureInAnswer) => string): string =>
  answer.replaceAll(PICTURE, (...match) => as(pictureOf(match as unknown as RegExpMatchArray)));

/** The words and the pictures of an answer, in their order. */
export function partsOfAnswer(answer: string): Array<string | PictureInAnswer> {
  const parts: Array<string | PictureInAnswer> = [];
  let from = 0;
  for (const match of answer.matchAll(PICTURE)) {
    parts.push(answer.slice(from, match.index), pictureOf(match));
    from = match.index + match[0].length;
  }
  parts.push(answer.slice(from));
  return parts.filter((part) => typeof part !== 'string' || part.trim() !== '');
}

export const pictureLine = ({ drawingId, sketchId, isSketch }: PictureInAnswer): string =>
  `![${isSketch ? 'sketch' : 'image'}](fairuz-drawing:${drawingId ?? ''}${sketchId ? `#${sketchId}` : ''})`;

/** The answer once this sketch has another picture. Null takes it out: nothing is left on the canvas. */
export function withSketchPicture(
  answer: string,
  sketchId: string,
  drawingId: string | null,
): string {
  const its = `!\\[[^\\]]*\\]\\(fairuz-drawing:[\\w-]*#${sketchId}\\)`;
  if (drawingId) {
    const line = pictureLine({ drawingId, sketchId, isSketch: true });
    return answer.replaceAll(new RegExp(its, 'g'), line);
  }
  // With the empty lines around it, and no other ones: in code they mean something.
  return answer.replaceAll(
    new RegExp(`(?:\\n[ \\t]*)*${its}(?:[ \\t]*\\n)*`, 'g'),
    (gone, at: number) => (at === 0 || at + gone.length === answer.length ? '' : '\n\n'),
  );
}

/** As it is kept once it is handed in: a picture is only that, and one that was never made is not there. */
export const asHandedIn = (answer: string): string =>
  withPicturesAs(answer, (picture) =>
    picture.drawingId ? pictureLine({ ...picture, sketchId: null }) : '',
  ).trim();
