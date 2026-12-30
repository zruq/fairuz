import { z } from 'zod';
import {
  MAX_TOPIC_NAMES,
  NormalizedBBoxSchema,
  PassageSchema,
  TopicNameSchema,
} from './primitives.ts';
import { PageSpotSchema, TextSpotSchema } from './spots.ts';
import { WorkPartsSchema } from './work.ts';

/**
 * What plugins save: one storage for all of them. Core owns the rows and what happens to
 * them (projects, notes, copies, deleting), and never looks inside `data`. The window makes the
 * Markdown and the picture of an item with the plugin's `toMarkdown` and `toImage`, and saves them
 * with it: the server can't call a plugin, and the tutor needs them while the item is closed.
 */
export const PLUGIN_ITEM_TITLE_MAX_CHARS = 160;
export const PLUGIN_ITEM_DATA_MAX_CHARS = 20_000_000;
export const PLUGIN_ITEM_MARKDOWN_MAX_CHARS = 500_000;

/** The name of a plugin, and of a kind of item it has. Both are saved, so neither may change. */
export const PluginIdSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const PluginItemKindSchema = PluginIdSchema;

/** Which plugins the learner turned off or on. One that is not named is on. */
export const PluginSwitchesSchema = z.record(PluginIdSchema, z.boolean());
export type PluginSwitches = z.infer<typeof PluginSwitchesSchema>;

export const isPluginOn = (switches: PluginSwitches, pluginId: string) =>
  switches[pluginId] !== false;

export const PluginItemTitleSchema = z.string().trim().min(1).max(PLUGIN_ITEM_TITLE_MAX_CHARS);

/** The window chooses the id of an item in a note, so inserting or copying one never waits. */
export const PluginItemClientIdSchema = z
  .string()
  .regex(/^pi_[0-9a-f]{12,32}$/, 'Item ID must match pi_<12-32 lowercase hex>.');

/** Which plugin an item belongs to, and what it is there. */
export const PluginItemTypeSchema = z.object({
  pluginId: PluginIdSchema,
  kind: PluginItemKindSchema,
});
export type PluginItemType = z.infer<typeof PluginItemTypeSchema>;

/** Of one item. */
export const MAX_MARGIN_NOTES = 500;
export const MARGIN_NOTE_MAX_CHARS = 4_000;
/** It is often made of the passage that a note is about. */
export const MARGIN_NOTE_ID_MAX_CHARS = 1_000;

/** As it was given out, so with all that a spot has. */
const ExactSpotSchema = z.discriminatedUnion('in', [
  PageSpotSchema.extend({ boxes: PageSpotSchema.shape.boxes.unwrap() }),
  TextSpotSchema,
]);

/**
 * A place on a page: its words, a part of the page, a picture of a text by its number there, or the
 * exact spot of words that the learner selected, which can stand there more than once.
 */
export const PlaceOnPageSchema = z.union([
  PassageSchema,
  z.object({ spot: ExactSpotSchema, words: z.string().max(2_000) }),
  z.object({ bbox: NormalizedBBoxSchema }),
  z.object({ picture: z.number().int().positive() }),
]);

/** Where in a file an item is about something, with nothing to say there: its icon opens it. */
export const PluginItemSignSchema = z.object({
  /** Which of the notes of its item it is. */
  id: z.string().min(1).max(MARGIN_NOTE_ID_MAX_CHARS),
  resourceId: z.string().min(1).max(200),
  pageNum: z.number().int().positive(),
  /** Null for the page as a whole. */
  at: PlaceOnPageSchema.nullable(),
});
export type PluginItemSign = z.infer<typeof PluginItemSignSchema>;

/** A note that an item has in the margin of a file, as its plugin made it of its data. */
export const PluginMarginNoteSchema = PluginItemSignSchema.extend({
  /** Null for one that is only a sign. */
  text: z.string().trim().min(1).max(MARGIN_NOTE_MAX_CHARS).nullable(),
});
export type PluginMarginNote = z.infer<typeof PluginMarginNoteSchema>;
export const PluginMarginNotesSchema = z.array(PluginMarginNoteSchema).max(MAX_MARGIN_NOTES);

/** An item without its `data`, which only `pluginItems.get` returns. */
export const PluginItemSchema = PluginItemTypeSchema.extend({
  id: z.string().min(1),
  /** Null only for what a plugin keeps for itself, see `OWN_DATA_KIND`. */
  projectId: z.string().min(1).nullable(),
  title: PluginItemTitleSchema,
  /**
   * Made inside a note, for good. When its note is deleted the item is left with no note, and only
   * this tells it from the items of the sidebar.
   */
  inNote: z.boolean(),
  notePageId: z.string().min(1).nullable(),
  /** The places it is about, as its plugin says. Each has a sign that leads to the item. */
  signs: z.array(PluginItemSignSchema),
  imageDrawingId: z.string().min(1).nullable(),
  /** The item changed since the picture was made, or since there should have been a first one. */
  imageStale: z.boolean(),
  /** The plugin's number for the format of what is saved; null until something is. */
  dataVersion: z.number().int().positive().nullable(),
  createdAt: z.string().min(1),
  /** When anyone last changed it, the tutor included. */
  updatedAt: z.string().min(1),
  /** When the learner last did. Null when only the tutor has: that is no work of theirs. */
  learnerUpdatedAt: z.string().min(1).nullable(),
  /**
   * What the tutor changed in it, while that can be taken back: `in` the item, or `out` of it again
   * and ready to be put back. Null when there is nothing to take back.
   */
  tutorChange: z.enum(['in', 'out']).nullable(),
  /** The chat in which the tutor made it, while that is there. Null when the learner did. */
  madeInThreadId: z.string().min(1).nullable(),
});
export type PluginItem = z.infer<typeof PluginItemSchema>;

export const isItemOf = (item: PluginItemType, type: PluginItemType) =>
  item.pluginId === type.pluginId && item.kind === type.kind;

/** Its own format, stored as it is: checked only for its size and for being a JSON object. */
export const PluginItemDataSchema = z
  .string()
  .max(PLUGIN_ITEM_DATA_MAX_CHARS, 'This is too large to save.')
  .refine((raw) => {
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    } catch {
      return false;
    }
  }, 'The data of an item must be a JSON object.');

const MarkdownSchema = z.string().max(PLUGIN_ITEM_MARKDOWN_MAX_CHARS);

/** The ideas it is about, by the names that quizzes and chats should have for them too. */
export const PluginItemTopicsSchema = z.array(TopicNameSchema).max(MAX_TOPIC_NAMES);

/** All that is in an item, as its plugin made it. */
export const PluginItemContentSchema = z.object({
  data: PluginItemDataSchema,
  dataVersion: z.number().int().positive(),
  markdown: MarkdownSchema.nullable(),
  notes: PluginMarginNotesSchema.optional(),
  topics: PluginItemTopicsSchema.optional(),
  /** What of it can be worked on with the tutor, step by step. */
  parts: WorkPartsSchema.optional(),
  /** Its plugin says that there is nothing in it, as in one that was never changed. Not saved. */
  isEmpty: z.boolean().optional(),
});
export type PluginItemContent = z.infer<typeof PluginItemContentSchema>;

/**
 * What was drawn as the answer to a question of a quiz, in the format of the plugin that has the
 * canvas. The answer itself has a picture of it, and this is to go on with it.
 */
export const AnswerSketchSchema = PluginItemTypeSchema.extend({
  data: PluginItemDataSchema,
  dataVersion: z.number().int().positive(),
});
export type AnswerSketch = z.infer<typeof AnswerSketchSchema>;

/** The server has no names of its own for the items of plugins. */
const NameShape = {
  title: PluginItemTitleSchema,
  /** The title is only a default: a number is added when another item has it. */
  numbered: z.boolean().default(false),
};

export const CreatePluginItemInputSchema = PluginItemTypeSchema.extend({
  projectId: z.string().min(1),
  ...NameShape,
  /** Left out for one with nothing in it yet. */
  content: PluginItemContentSchema.optional(),
});
export type CreatePluginItemInput = z.input<typeof CreatePluginItemInputSchema>;

/** Making the same one twice does no harm. */
export const CreatePluginItemInNoteInputSchema = PluginItemTypeSchema.extend({
  id: PluginItemClientIdSchema,
  projectId: z.string().min(1),
  notePageId: z.string().min(1),
  title: PluginItemTitleSchema,
  /** The item it starts as a copy of. */
  copyOf: z.string().min(1).optional(),
});
export type CreatePluginItemInNoteInput = z.infer<typeof CreatePluginItemInNoteInputSchema>;

/** A note shows this item: makes it the note's own, or gives the note a copy. */
export const ClaimPluginItemInputSchema = z.object({
  itemId: z.string().min(1),
  notePageId: z.string().min(1),
  /** What a copy is called when the item was not in a note before. */
  title: PluginItemTitleSchema,
});
export type ClaimPluginItemInput = z.infer<typeof ClaimPluginItemInputSchema>;

export const ClaimPluginItemResultSchema = z.object({
  item: PluginItemSchema,
  cloned: z.boolean(),
});
export type ClaimPluginItemResult = z.infer<typeof ClaimPluginItemResultSchema>;

/** Copies an item, usually one in a note, into the sidebar. */
export const CopyPluginItemInputSchema = z.object({ itemId: z.string().min(1), ...NameShape });
export type CopyPluginItemInput = z.input<typeof CopyPluginItemInputSchema>;

export const UpdatePluginItemInputSchema = z
  .object({
    itemId: z.string().min(1),
    title: PluginItemTitleSchema.optional(),
    data: PluginItemDataSchema.optional(),
    dataVersion: z.number().int().positive().optional(),
    /** Made from `data`, and saved with it. Null when that failed. */
    markdown: MarkdownSchema.nullable().optional(),
    notes: PluginMarginNotesSchema.optional(),
    topics: PluginItemTopicsSchema.optional(),
    parts: WorkPartsSchema.optional(),
    isEmpty: PluginItemContentSchema.shape.isEmpty,
    /** Left out when the picture is still to be made; null for what has none. */
    imageDrawingId: z.string().min(1).nullable().optional(),
    /** For a picture: the state it was made from. When the item has changed since, it is not taken. */
    basedOnUpdatedAt: z.string().min(1).optional(),
  })
  .refine(
    ({ data, dataVersion, markdown }) =>
      data === undefined
        ? dataVersion === undefined && markdown === undefined
        : dataVersion !== undefined,
    '`data` and `dataVersion` go together, and `markdown` with them.',
  );
export type UpdatePluginItemInput = z.infer<typeof UpdatePluginItemInputSchema>;

/** Takes out what the tutor changed, or puts it back. What was in the item is kept for the other. */
export const SetTutorChangeInputSchema = z.object({
  itemId: z.string().min(1),
  tutorChange: z.enum(['in', 'out']),
  /**
   * For what the learner did since, which the other version does not have: `goes` once they were told
   * that it goes, or what is to be in the item, with that in it.
   */
  later: z.union([z.literal('goes'), PluginItemContentSchema]).optional(),
});
export type SetTutorChangeInput = z.infer<typeof SetTutorChangeInputSchema>;

/**
 * **Discard** where that drops something the tutor changed as well: the item gets this `content`,
 * null for nothing, and what was in it can be brought back.
 */
export const DiscardPluginItemInputSchema = z.object({
  itemId: z.string().min(1),
  content: PluginItemContentSchema.nullable(),
});
export type DiscardPluginItemInput = z.infer<typeof DiscardPluginItemInputSchema>;

export const PluginItemsListResultSchema = z.object({ items: z.array(PluginItemSchema) });
export type PluginItemsListResult = z.infer<typeof PluginItemsListResultSchema>;

export const PluginItemResultSchema = z.object({ item: PluginItemSchema });
export type PluginItemResult = z.infer<typeof PluginItemResultSchema>;

export const PluginItemDetailSchema = z.object({
  item: PluginItemSchema,
  /** Null until something is saved. */
  data: z.string().nullable(),
});
export type PluginItemDetail = z.infer<typeof PluginItemDetailSchema>;

/**
 * What the learner did since the tutor's change went in or out, and what is needed to keep it. Each
 * is JSON.
 */
export const LaterWorkSchema = z.object({
  /** What is in the item. */
  data: z.string().nullable(),
  /** What was in it before they went on, `null` for nothing. Null when that is not known. */
  since: z.string().nullable(),
  /** What is to take the place of `since`. */
  other: z.string().nullable(),
  /** The number of the format of each. Null where there is nothing. */
  versions: z.object({
    data: z.number().int().nullable(),
    since: z.number().int().nullable(),
    other: z.number().int().nullable(),
  }),
});
export type LaterWork = z.infer<typeof LaterWorkSchema>;

/** With `later`, nothing was changed: it needs an answer first, see `SetTutorChangeInput`. */
export const TutorChangeResultSchema = z.union([
  z.object({ later: LaterWorkSchema }),
  z.object({ later: z.null(), detail: PluginItemDetailSchema }),
]);
export type TutorChangeResult = z.infer<typeof TutorChangeResultSchema>;

/** A plugin's items over all projects, for the plugin itself. */
export const PluginItemsOfInputSchema = z.object({
  pluginId: PluginIdSchema,
  /** With what is in them, which can be a lot. */
  withData: z.boolean().default(false),
});
export type PluginItemsOfInput = z.input<typeof PluginItemsOfInputSchema>;
export const PluginItemsOfResultSchema = z.object({ items: z.array(PluginItemDetailSchema) });

/**
 * The one thing a plugin keeps for itself: an item in no project, of a kind that no plugin can
 * name. So it is saved, and the tutor's changes of it are undone, like those of any other.
 */
export const OWN_DATA_KIND = 'own-data';

export const SaveOwnDataInputSchema = z.object({
  pluginId: PluginIdSchema,
  content: PluginItemContentSchema,
});
export type SaveOwnDataInput = z.infer<typeof SaveOwnDataInputSchema>;
/** Null until something is saved. */
export const OwnDataResultSchema = z.object({ own: PluginItemDetailSchema.nullable() });

/** A note of an item that is on its page now. */
export const MarginNoteOnPageSchema = z.object({
  itemId: z.string().min(1),
  noteId: z.string().min(1),
  /** The mark it stands at, which others can share. */
  cropId: z.string().min(1),
  /** Without this item nothing is left there: no other note, and no words of the learner's. */
  goesWithItem: z.boolean(),
});
export type MarginNoteOnPage = z.infer<typeof MarginNoteOnPageSchema>;
export const MarginNotesListResultSchema = z.object({ notes: z.array(MarginNoteOnPageSchema) });

export const PluginItemsDeleteResultSchema = z.object({ itemId: z.string().min(1) });
export type PluginItemsDeleteResult = z.infer<typeof PluginItemsDeleteResultSchema>;

// --- The link to an item in a note ---

const ITEM_SCHEME = 'fairuz-item:';

export interface PluginItemRef extends PluginItemType {
  id: string;
}

/** `fairuz-item:whiteboards/board/pi_1`: enough to show the item's place when it is gone. */
export const pluginItemHref = ({ pluginId, kind, id }: PluginItemRef) =>
  `${ITEM_SCHEME}${pluginId}/${kind}/${id}`;

/** Reads `fairuz-item:<plugin>/<kind>/<id>`; null for any other link. */
export function parsePluginItemHref(href: string | null | undefined): PluginItemRef | null {
  const match = /^fairuz-item:([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)\/([\w-]+)$/i.exec(
    href?.trim() ?? '',
  );
  if (!match) return null;
  const [, pluginId = '', kind = '', id = ''] = match;
  return { pluginId, kind, id };
}

/** The ids of the items that Markdown links to. */
export const linkedPluginItems = (markdown: string): string[] =>
  [...markdown.matchAll(/fairuz-item:[^)\s>]+/gi)].flatMap(
    ([href]) => parsePluginItemHref(href)?.id ?? [],
  );
