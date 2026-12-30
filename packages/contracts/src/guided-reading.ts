import { z } from 'zod';
import { parseIfJson } from './lenient.ts';
import { NormalizedBBoxSchema, PassageSchema, PictureNumberSchema } from './primitives.ts';
import { PlacedSchema, SpotSchema } from './spots.ts';

/**
 * Something read together with the tutor, part by part. A chat holds at most one: where the
 * learner is in it, and where each part ends on the pages. What the tutor leaves in the margin are
 * marks of its own with words, and stay in the file.
 */

export const GUIDE_READING_TOOL = 'guide_reading';

export const GUIDED_MAX_PARTS = 40;
export const GUIDED_MAX_NOTES = 60;
export const GUIDED_NOTE_MAX_CHARS = 600;
const GUIDED_MAX_OFFERS = 2;

/** Away for this long, they first go on with it, and the tutor says where they were. */
export const GUIDED_AWAY_MS = 3 * 60 * 60 * 1000;

/** A note for a part they have not reached: it is put on its page when they do. */
export const WaitingNoteSchema = PlacedSchema.extend({
  passage: z.string(),
  text: z.string().min(1),
});
export type WaitingNote = z.infer<typeof WaitingNoteSchema>;

/** Where a part ends: its last words, or with its page. */
export const PartEndSchema = z.object({
  pageNum: z.number().int().positive(),
  spot: SpotSchema.nullable(),
  quote: z.string().default(''),
  /** How many characters of the page come before it, in reading order. Null without text. */
  at: z.number().int().min(0).nullable().default(null),
});
export type PartEnd = z.infer<typeof PartEndSchema>;

export const GuidedPartSchema = z.object({
  title: z.string().min(1),
  /** Pages of the file, first and last. */
  from: z.number().int().positive(),
  to: z.number().int().positive(),
  /** What to read it with. It stands above the page. */
  lookFor: z.string().min(1),
  /** Asked before they go on, where the rest depends on it. Empty for most parts. */
  question: z.string().default(''),
  /** Null when it ends with its last page, or its last words were not found. */
  end: PartEndSchema.nullable().default(null),
  waiting: z.array(WaitingNoteSchema).default([]),
  /** The notes that are on the pages. */
  noteIds: z.array(z.string().min(1)).default([]),
});
export type GuidedPart = z.infer<typeof GuidedPartSchema>;

/** `asked`: at the end of a part, with a question to it. `answered`: they said something to that. */
export const GUIDED_STAGES = ['reading', 'asked', 'answered', 'done'] as const;

export const GuidedReadingSchema = z.object({
  threadId: z.string().min(1),
  projectId: z.string().min(1),
  resourceId: z.string().min(1),
  /** What is read, by its own name. */
  title: z.string().min(1),
  parts: z.array(GuidedPartSchema).min(1),
  /** The part they are at, from 0. */
  at: z.number().int().min(0).default(0),
  /** The furthest part they were in: up to there, notes that came with the parts are on the pages. */
  reached: z.number().int().min(0).default(0),
  stage: z.enum(GUIDED_STAGES).default('reading'),
  /** The places the tutor has spoken at. */
  spoken: z.array(z.string()).default([]),
  /** The reply that closed it. */
  closedIn: z.string().min(1).nullable().default(null),
  /** The learner's message it began with: answered once more, it is made anew. */
  madeFor: z.string().min(1).nullable().default(null),
  /** What the learner may want to say once it is read, in their words. */
  offers: z.array(z.string().min(1)).default([]),
  /** What comes after it in the file. */
  next: z
    .object({ title: z.string().min(1), page: z.number().int().positive() })
    .nullable()
    .default(null),
  /** When they last went on. */
  usedAt: z.string().min(1),
});
export type GuidedReading = z.infer<typeof GuidedReadingSchema>;

export const partAt = ({ parts, at }: Pick<GuidedReading, 'parts' | 'at'>): GuidedPart =>
  parts[Math.min(at, parts.length - 1)]!;

export const isRead = ({ stage }: Pick<GuidedReading, 'stage'>): boolean => stage === 'done';

/** Where they are, for the tutor to speak at once: a part, the question at its end, or the end. */
export const placeIn = ({ at, stage }: Pick<GuidedReading, 'at' | 'stage'>): string =>
  stage === 'done' ? 'end' : stage === 'reading' ? `part ${at}` : `question ${at}`;

/**
 * How the learner moves: with the button, by scrolling past the end of a part, back after a while,
 * or to a part of their choice.
 */
export const GuidedMoveSchema = z.union([
  z.enum(['on', 'past', 'resume']),
  z.object({ part: z.number().int().min(0) }),
]);
export type GuidedMove = z.infer<typeof GuidedMoveSchema>;

// --- What the tutor sends ---

const page = z.coerce.number().int().positive();
/** Models fill in fields they mean to leave out. */
const optionalText = z
  .string()
  .nullish()
  .catch(undefined)
  .transform((text) => text?.trim() || undefined);

const EndInputSchema = z.object({
  /** The last words of the part, as they stand on its last page. */
  lastWords: optionalText,
  /** How far down that page it ends, 0 to 1, where there is no text to go by. */
  endsAt: z.coerce.number().min(0).max(1).nullish().catch(undefined),
});

const NoteInputSchema = z.object({
  pageNum: page,
  firstWords: PassageSchema.shape.firstWords.nullish().catch(undefined),
  lastWords: PassageSchema.shape.lastWords.nullish().catch(undefined),
  around: PassageSchema.shape.around.nullish().catch(undefined),
  bbox: NormalizedBBoxSchema.nullish().catch(undefined),
  picture: PictureNumberSchema.nullish().catch(undefined),
  note: z.string().trim().min(1).max(GUIDED_NOTE_MAX_CHARS),
});
export type GuidedNoteInput = z.infer<typeof NoteInputSchema>;

const PartInputSchema = EndInputSchema.extend({
  title: z.string().trim().min(1),
  fromPage: page,
  toPage: page,
  lookFor: z.string().trim().min(1),
  question: optionalText,
}).refine(({ fromPage, toPage }) => fromPage <= toPage, 'toPage comes before fromPage');
export type GuidedPartInput = z.infer<typeof PartInputSchema>;

const listOf = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess((value) => parseIfJson(value) ?? [], z.array(item).max(max));

/** Begins a reading with `parts`, or changes the one of this chat: only what is sent changes. */
export const GuideReadingToolInputSchema = z.object({
  resourceId: z.string().min(1).nullish(),
  title: optionalText,
  parts: listOf(PartInputSchema, GUIDED_MAX_PARTS),
  /** From 1: `parts` take the place of this one and all after it. */
  fromPart: z.coerce.number().int().positive().nullish(),
  notes: listOf(NoteInputSchema, GUIDED_MAX_NOTES),
  ends: listOf(EndInputSchema.extend({ part: page }), GUIDED_MAX_PARTS),
  keepAnswers: listOf(
    z.object({ noteId: z.string().min(1), words: z.string().trim().min(1).max(1000) }),
    GUIDED_MAX_NOTES,
  ),
  offers: listOf(z.string().trim().min(1).max(200), GUIDED_MAX_OFFERS),
  next: z.preprocess(
    (value) => parseIfJson(value),
    z
      .object({ title: z.string().trim().min(1), page })
      .nullish()
      .catch(undefined),
  ),
});
export type GuideReadingToolInput = z.infer<typeof GuideReadingToolInputSchema>;
