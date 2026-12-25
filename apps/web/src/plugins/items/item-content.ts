import {
  type LaterWork,
  MARGIN_NOTE_ID_MAX_CHARS,
  MARGIN_NOTE_MAX_CHARS,
  MAX_MARGIN_NOTES,
  MAX_TOPIC_NAMES,
  type PluginItem,
  PLUGIN_ITEM_MARKDOWN_MAX_CHARS,
  type PluginItemContent,
  type PluginMarginNote,
  PluginMarginNoteSchema,
  TopicNameSchema,
  type WorkPart,
} from '@fairuz/contracts';
import type { MarginNote } from 'fairuz/next';
import { writeDown } from '../added/errors.ts';
import { itemDisplayTitle } from '../../lib/default-titles.ts';
import type { DataFormat, Item, ItemData } from '../plugin.ts';
import { pluginOf } from '../plugins.ts';
import { shownAt } from './place-on-page.ts';
import { workPartsOf } from './work-parts.ts';

/**
 * Whether a plugin gave data. It is asked for it at once: of a promise, or of nothing at all, there
 * would only be `{}` or `null` to save, over what was there.
 */
export function isItemData(value: unknown): value is ItemData {
  if (typeof value !== 'object' || value === null) return false;
  const kind: unknown = Object.getPrototypeOf(value);
  // A plain object, also one made in a frame, which has an `Object` of its own.
  return kind === null || Object.getPrototypeOf(kind) === null;
}

/**
 * The same data as an object of its own. A plugin only ever gets this: it may sort a list to describe
 * it, or change what it is given and return that, and what core has must stay as it was.
 */
export const copyOf = <T extends ItemData | null>(data: T): T =>
  JSON.parse(JSON.stringify(data)) as T;

export const parseItemData = (data: string | null): ItemData | null =>
  data === null ? null : (JSON.parse(data) as ItemData);

/** What a plugin gets of an item of its own, with the name the learner sees. */
export function itemForPlugin(item: PluginItem): Item {
  const { id, kind, projectId, inNote, createdAt, updatedAt } = item;
  if (projectId === null) throw new Error('What a plugin keeps for itself is no item to it.');
  return { id, kind, projectId, title: itemDisplayTitle(item), inNote, createdAt, updatedAt };
}

/**
 * What was saved, in the format that its plugin has now. All that a plugin gets of saved data goes
 * through here, so nothing else of it has to know older formats. Throws when it can't make it.
 */
export function savedData(
  kind: DataFormat | null,
  data: string | null,
  version: number | null,
): ItemData | null {
  const saved = parseItemData(data);
  if (!saved || !kind?.upgrade || version === null || version >= kind.version) return saved;
  const upgraded: unknown = kind.upgrade(saved, version);
  if (!isItemData(upgraded)) throw new TypeError('`upgrade` gave no data of an item.');
  return copyOf(upgraded);
}

/** What the tutor reads of it; null when its plugin gives nothing. */
function markdownOf(kind: DataFormat, data: ItemData): string | null {
  try {
    const markdown: unknown = kind.toMarkdown?.(data) ?? null;
    if (markdown === null) return null;
    if (typeof markdown !== 'string') throw new TypeError('`toMarkdown` gave no text.');
    return markdown.slice(0, PLUGIN_ITEM_MARKDOWN_MAX_CHARS);
  } catch (err) {
    // The learner's work is saved all the same; the tutor is told that there is nothing to read.
    console.error('[fairuz] no Markdown could be made of an item:', err);
    writeDown(err, { pluginId: pluginOf(kind) });
    return null;
  }
}

/** As the plugin calls what is saved, with what it can be where that is not plain. */
const CALLED: Record<string, string> = {
  id: `\`id\` that can be used, a text of up to ${MARGIN_NOTE_ID_MAX_CHARS} characters`,
  resourceId: '`fileId` that can be used',
  pageNum: '`page` that can be used, counted from 1',
  at: '`place` that can be used',
};

/** What is saved of one. Throws, in words for whoever writes the plugin, when it can't be used. */
function savedNote(given: MarginNote): PluginMarginNote {
  if (typeof given !== 'object' || given === null) {
    throw new TypeError(
      `marginNotes: a note is an object, and not ${given === null ? 'null' : typeof given}.`,
    );
  }
  const { id, fileId, page, place, text } = given;
  const at = place ? shownAt(place) : null;
  const { data, error } = PluginMarginNoteSchema.safeParse({
    // One that was cut in the middle of a letter would not be found again.
    id: typeof id === 'string' ? id.toWellFormed() : id,
    resourceId: fileId,
    pageNum: page,
    at: place && !at ? undefined : at,
    text: text?.trim().slice(0, MARGIN_NOTE_MAX_CHARS) || null,
  });
  if (data) return data;
  const name = String(error.issues[0]!.path[0]);
  throw new TypeError(`marginNotes: a note has no ${CALLED[name] ?? name}.`);
}

/** A note as the plugin gave it, and what is saved of it. */
export interface NoteOfItem {
  given: MarginNote;
  saved: PluginMarginNote;
}

/**
 * The notes that an item has in margins, by their ids. One that is none is left out, and takes nothing
 * else along: a plugin can give anything. `problem` is what was wrong first.
 */
export function marginNotesOf(
  kind: DataFormat,
  data: ItemData,
): { notes: ReadonlyMap<string, NoteOfItem>; problem?: unknown } {
  const notes = new Map<string, NoteOfItem>();
  let problem: unknown;
  try {
    for (const given of kind.next?.marginNotes?.(copyOf(data)) ?? []) {
      try {
        const saved = savedNote(given);
        if (notes.has(saved.id)) throw new Error('marginNotes: two notes have the same `id`.');
        if (notes.size === MAX_MARGIN_NOTES) {
          throw new Error(`marginNotes: an item can have ${MAX_MARGIN_NOTES} notes.`);
        }
        notes.set(saved.id, { given, saved });
      } catch (err) {
        problem ??= err;
      }
    }
  } catch (err) {
    problem = err;
  }
  return { notes, ...(problem !== undefined && { problem }) };
}

/** What is saved of them, with what is wrong said to whoever writes the plugin. */
function notesOf(kind: DataFormat, data: ItemData): PluginMarginNote[] {
  const { notes, problem } = marginNotesOf(kind, data);
  if (problem !== undefined) {
    console.error('[fairuz] an item has notes that can’t be in a margin:', problem);
    writeDown(problem, { pluginId: pluginOf(kind) });
  }
  return [...notes.values()].map(({ saved }) => saved);
}

/** The ideas it is about. What is no name is left out, and takes nothing else along. */
function topicsOf(kind: DataFormat, data: ItemData): string[] {
  try {
    const names = [...new Set(kind.topicsOf?.(data) ?? [])];
    return names
      .flatMap((name) => TopicNameSchema.safeParse(name).data ?? [])
      .slice(0, MAX_TOPIC_NAMES);
  } catch (err) {
    console.error('[fairuz] an item could not say which ideas it is about:', err);
    writeDown(err, { pluginId: pluginOf(kind) });
    return [];
  }
}

/** What of it can be worked on, with what is wrong said to whoever writes the plugin. */
function partsOf(kind: DataFormat, data: ItemData): WorkPart[] {
  const { parts, problem } = workPartsOf(kind, data);
  if (problem !== undefined) {
    console.error('[fairuz] an item has parts that can’t be worked on:', problem);
    writeDown(problem, { pluginId: pluginOf(kind) });
  }
  return parts;
}

/** Whether there is nothing in it, as far as its plugin says so. */
export const isEmptyItem = (kind: DataFormat, data: ItemData | null): boolean =>
  data === null || (kind.isEmpty?.(data) ?? false);

/** What is saved of an item, apart from its picture. Throws when `data` is none. */
export function contentOf(kind: DataFormat, data: ItemData): PluginItemContent {
  if (!isItemData(data)) throw new TypeError('The data of an item is a plain object.');
  const json = JSON.stringify(data);
  const copy = () => JSON.parse(json) as ItemData;
  const notes = notesOf(kind, data);
  const topics = topicsOf(kind, copy());
  const parts = partsOf(kind, copy());
  return {
    data: json,
    dataVersion: kind.version,
    markdown: markdownOf(kind, copy()),
    ...(notes.length > 0 && { notes }),
    ...(topics.length > 0 && { topics }),
    ...(parts.length > 0 && { parts }),
    ...(isEmptyItem(kind, copy()) ? { isEmpty: true } : {}),
  };
}

/** How long anybody waits for a picture: the tutor, and Done in a note. */
const PICTURE_LIMIT_MS = 8_000;

/** Waits for a picture, and gives null when that takes too long. It is still made then, and kept. */
export async function pictureInTime<T>(picture: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PICTURE_LIMIT_MS);
  });
  try {
    return await Promise.race([picture, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/** The other version with what the learner did since; null when its plugin can't keep all of that. */
export function carriedOver(
  kind: DataFormat,
  { data, since, other, versions }: LaterWork,
): PluginItemContent | null {
  const highest = Math.max(...Object.values(versions).map((version) => version ?? 0));
  if (!kind.carryOver || data === null || since === null || highest > kind.version) return null;
  try {
    // JSON null stands for nothing in `since`.
    const before = since === 'null' ? null : savedData(kind, since, versions.since);
    const now = savedData(kind, data, versions.data)!;
    const carried = kind.carryOver(now, before, savedData(kind, other, versions.other));
    return carried && contentOf(kind, carried);
  } catch (err) {
    // Then they are asked, as when it can't.
    console.error('[fairuz] a plugin could not keep what the learner did:', err);
    writeDown(err, { pluginId: pluginOf(kind) });
    return null;
  }
}
