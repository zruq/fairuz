import type { MarginNote } from 'fairuz/next';
import {
  fileOf,
  type List,
  listIn,
  missingIn,
  type Need,
  type Note,
  type Part,
  placeOf,
} from './list';

/** The longest text that a note in the margin can have. */
const MAX_CHARS = 4_000;

type Where = Pick<List, 'resourceId'>;

/**
 * By where it is, and not by what it says: one that they took off stays off when the tutor puts it
 * in other words.
 */
const idAt = (kind: string, ...where: readonly unknown[]) =>
  `${kind} ${JSON.stringify(where)}`.slice(0, 1_000).toWellFormed();

export function noteId(list: Where, part: Part, note: Note): string | undefined {
  const file = fileOf(list, part);
  return file && idAt('note', file, note.pageNum, placeOf(note) ?? null);
}

/** Of what a part uses and they still lack, where it begins. */
function reminderId(list: Where, part: Part): string | undefined {
  const file = fileOf(list, part);
  return file && part.pageNum ? idAt('reminder', file, part.pageNum, part.title) : undefined;
}

/** What they lack for the part that a note reminds of. Null when it is about something else. */
export function remindedOf(list: List, id: string): Need[] | null {
  const parts = list.parts.filter((part) => reminderId(list, part) === id);
  return parts.length > 0 ? parts.flatMap(missingIn) : null;
}

/**
 * What stands in the margins of the book: small things at the passages that need them, and where a
 * chapter begins what the learner still lacks for it.
 */
export function marginNotesOf(data: object): MarginNote[] {
  const list = listIn(data);
  if (!list) return [];
  const all = list.parts.flatMap((part): MarginNote[] => {
    const fileId = fileOf(list, part);
    if (!fileId) return [];
    const missing = missingIn(part);
    const reminder = reminderId(list, part);
    return [
      ...(reminder && missing.length > 0
        ? [
            {
              id: reminder,
              fileId,
              page: part.pageNum!,
              // A title can be missing from its page, or be a picture there. Then it is at the top.
              place: part.title,
              text: missing.map(({ name, uses }) => `**${name}**: ${uses}`).join('\n\n'),
            },
          ]
        : []),
      ...part.notes.map((note) => ({
        id: noteId(list, part, note)!,
        fileId,
        page: note.pageNum,
        place: placeOf(note),
        text: note.text,
      })),
    ];
  });
  // Two can be about the same words.
  return [...Map.groupBy(all, ({ id }) => id).values()].map(([first, ...others]) => {
    const texts = new Set([first!, ...others].map(({ text }) => text));
    return { ...first!, text: [...texts].join('\n\n').slice(0, MAX_CHARS) };
  });
}
