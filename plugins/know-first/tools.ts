import {
  checkPassages,
  getFiles,
  getItems,
  getItemWithData,
  type PlaceOnPage,
  type ProjectFile,
  type ToolCore,
} from 'fairuz';
import { getPageNames } from 'fairuz/next';
import { z } from 'zod';
import { writtenAgain } from './carry-over';
import {
  beginningOf,
  fileOf,
  type List,
  listIn,
  ListSchema,
  missingAtFirst,
  missingIn,
  type Need,
  type Note,
  type Part,
  placeOf,
} from './list';

/** What the tutor does with lists of what to know first: it writes them whole, and reads them. */

const kind = 'list';
const TITLE_MAX_CHARS = 160;

/** Models leave out what does not apply, or send it empty. */
const optionalText = z.string().trim().min(1).optional().catch(undefined);
const TargetSchema = z.object({
  itemId: optionalText,
  title: optionalText.transform((title) => title?.slice(0, TITLE_MAX_CHARS).trim()),
});
const ReadSchema = z.object({ itemId: z.string().trim().min(1) });

export async function saveList(input: unknown, core: ToolCore): Promise<string> {
  const { itemId, title } = TargetSchema.parse(input);
  const sent = ListSchema.parse(input);
  const { projectId } = core;
  if (!itemId && !title) {
    throw new Error('Pass a `title` for a new list, or the `itemId` of one that is there.');
  }
  if (sent.parts.every(({ needs, notes }) => needs.length + notes.length === 0)) {
    throw new Error(
      'Nothing is needed for it, so there is nothing to save: say so in your reply instead.',
    );
  }
  if (!itemId) {
    const other = await listNamed(title!, projectId);
    if (other) throw new Error(nameIsTaken(title!, other));
  }
  // Its books before the files: one that is added from here on is in the list without being in `files`.
  const known = itemId ? listIn((await getItemWithData<List>(itemId))?.data ?? null) : null;
  const theirFiles = new Set([...booksIn(known), ...booksIn(sent)]);
  const files = await getFiles(projectId);
  const next = await inItsFile(projectId, files, sent);
  const isGone = (id: string) => theirFiles.has(id) && !files.some((file) => file.id === id);

  let saved!: List;
  const item = await core.change<List>(
    itemId ? { kind, itemId } : { kind, title: title! },
    (data) => {
      const before = listIn(data);
      // Made while this looked.
      if (!itemId && before) throw new Error(nameIsTaken(title!));
      saved = writtenAgain(before, next, isGone);
      return saved;
    },
  );
  const notFound = await notesNotFound(saved);
  return JSON.stringify({
    itemId: item.id,
    ...(title && title !== item.title
      ? { name: `It is still called ${JSON.stringify(item.title)}: only the learner changes that.` }
      : {}),
    note: `It is saved. ${whatIsMissing(saved)} Say so in your reply, in two or three sentences: where to begin, what comes before what, and about how long that takes when it is more than an evening. Leave the rest to the list.`,
    ...(notFound.length > 0
      ? {
          notFound,
          fix: 'These notes stand at the top of their page, and not beside the passage they are about. Save it once more with this itemId and all of the rest as it was, with only them put right. What still is not found after that can stay as it is.',
        }
      : {}),
  });
}

/** As it is saved, by the names that `know_first_save` takes. */
export async function readList(input: unknown, { projectId }: ToolCore): Promise<string> {
  const { itemId } = ReadSchema.parse(input);
  const item = await getItemWithData<List>(itemId);
  const list = item?.projectId === projectId ? listIn(item.data) : null;
  if (!item || !list) {
    throw new Error(
      `There is no such list in this project: ${itemId}. Its itemId begins with pi_.`,
    );
  }
  // Which subjects they were asked about is for the list itself.
  const { remembered: _, ...rest } = list;
  return JSON.stringify({ itemId, title: item.title, ...rest });
}

/** The files that recommended books are in the project as. */
const booksIn = (list: List | null): string[] =>
  (list?.parts ?? []).flatMap(({ needs }) =>
    needs.flatMap(({ readings }) => readings.flatMap(({ resourceId }) => resourceId ?? [])),
  );

/** As Fairuz compares the names of items. */
const named = (title: string) => title.trim().toLocaleLowerCase();

/** The one of that name, when something is in it. */
async function listNamed(title: string, projectId: string): Promise<string | null> {
  const items = await getItems({ kind, projectId });
  for (const { id } of items.filter((item) => named(item.title) === named(title))) {
    if (listIn((await getItemWithData<List>(id))?.data ?? null)) return id;
  }
  return null;
}

const nameIsTaken = (title: string, itemId?: string) =>
  `Nothing was made: they have a list called ${JSON.stringify(title)} already${itemId ? ` (itemId ${itemId})` : ''}. Pass its itemId to write it again, or another title for one more.`;

/** With the file it is about, also when more are added later, and only pages that are there. */
async function inItsFile(
  projectId: string,
  files: readonly ProjectFile[],
  sent: List,
): Promise<List> {
  const pageName = await getPageNames(projectId);
  const [onlyFile] = files.length === 1 ? files : [];
  const list = { ...sent, resourceId: sent.resourceId ?? onlyFile?.id };
  for (const part of list.parts) {
    const pages = [...(part.pageNum ? [part.pageNum] : []), ...part.notes.map((n) => n.pageNum)];
    const last = Math.max(0, ...pages);
    if (last === 0) continue;
    const id = fileOf(list, part);
    if (!files.some((file) => file.id === id)) {
      throw new Error(`Say which file ${JSON.stringify(part.title)} is in: resourceId.`);
    }
    if (pageName(id!, last) === null) {
      throw new Error(
        `${JSON.stringify(part.title)} names page ${last}, and the file has no such page.`,
      );
    }
  }
  return list;
}

/** The notes that are not beside their passage. */
async function notesNotFound(list: List): Promise<{ what: string; why: string }[]> {
  const byFile = Map.groupBy(
    list.parts.flatMap((part) => part.notes.map((note) => ({ note, file: fileOf(list, part)! }))),
    ({ file }) => file,
  );
  const found = await Promise.all(
    [...byFile].map(async ([file, all]) => {
      const notes = all.map(({ note }) => note);
      const placed = notes.flatMap((note) => {
        const passage = placeOf(note);
        return passage ? [{ note, page: note.pageNum, passage }] : [];
      });
      const why = await whyNotThere(file, placed);
      return notes.flatMap((note) => {
        const at = placed.findIndex((one) => one.note === note);
        const problem = at < 0 ? NEEDS_A_PLACE : why[at];
        return problem ? [{ what: called(note), why: problem }] : [];
      });
    }),
  );
  return found.flat();
}

const called = ({ name, pageNum }: Note) => `the note ${JSON.stringify(name)} on page ${pageNum}`;

const NEEDS_A_PLACE =
  'It names no place on its page: pass firstWords, bbox on a page without text, or the number of a picture.';

/** Its list is saved by now, so a file that can't be looked into is told and not thrown. */
async function whyNotThere(
  file: string,
  placed: { page: number; passage: PlaceOnPage }[],
): Promise<readonly (string | null)[]> {
  if (placed.length === 0) return [];
  try {
    return await checkPassages(
      file,
      placed.map(({ page, passage }) => ({ page, passage })),
    );
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return placed.map(() => why);
  }
}

/** What the learner still lacks, for the tutor to say. */
function whatIsMissing(list: List): string {
  const names = (needs: readonly Need[]) => needs.map(({ name }) => name).join(', ');
  const first = missingAtFirst(list);
  if (first.length > 0) return `Before they can begin they still lack ${names(first)}.`;
  // They can begin, and only get so far.
  const isLacking = (part: Part) => missingIn(part).length > 0;
  const next = list.parts.slice(beginningOf(list) + 1).find(isLacking);
  return next
    ? `They can begin now, and get as far as ${JSON.stringify(next.title)}: before that they still lack ${names(missingIn(next))}.`
    : 'Nothing holds them up.';
}
