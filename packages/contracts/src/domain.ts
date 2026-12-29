import { z } from 'zod';
import { GivenFileIdSchema } from './given-files.ts';
import { MENTION_KINDS } from './mentions.ts';
import {
  CaptureKindSchema,
  CaptureProfileSchema,
  MessageRoleSchema,
  type NormalizedBBox,
  type Passage,
  PASSAGE_QUOTE_MAX_CHARS,
  PassageSchema,
  ResourceKindSchema,
  ScriptDirectionSchema,
  ThreadScopeSchema,
} from './primitives.ts';
import { WorkRefSchema } from './work.ts';
import {
  FILE_TITLE_MAX_CHARS,
  ProjectNameSchema,
  ProjectPurposeSchema,
  ProjectStartSchema,
} from './project-setup.ts';
import { PluginIdSchema, PluginItemTypeSchema } from './plugin-items.ts';
import { PluginReportSchema } from './plugin-tutor.ts';
import { AiChoiceSchema, ProviderIdSchema } from './provider.ts';
import { PlacedSchema, type PageSpot } from './spots.ts';
import { ServerMessageSchema } from './server-messages.ts';
import { WebAddressSchema } from './web-page.ts';

export const ProjectActivitySummarySchema = z.object({
  /** Logged mistakes not reviewed yet. */
  openMistakeCount: z.number().int().nonnegative().default(0),
  /** The PDF read last, or the first one added; null without PDFs. */
  lastPdf: z
    .object({
      id: z.string().min(1),
      title: z.string().min(1),
      pageCount: z.number().int().nonnegative(),
      /** The page last shown; null when it was never opened. */
      page: z.number().int().positive().nullable(),
      /** The number printed on that page, where it is another one. */
      printedPage: z.string().nullable(),
      /** The entry of the table of contents that page is under. */
      section: z.string().nullable(),
    })
    .nullable()
    .default(null),
  lastOpenedAt: z.string().nullable().default(null),
});
export type ProjectActivitySummary = z.infer<typeof ProjectActivitySummarySchema>;

export const ProjectSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  /** What the learner studies it for. It goes with every message to the tutor. */
  purpose: z.string(),
  /** How the tutor should work in this project; before the learner's note about themselves. */
  tutorNote: z.string().default(''),
  /** What the learner can do next, as they accepted it when it was set up. */
  starts: z.array(ProjectStartSchema).default([]),
  /** The tutor's reply with the setup they accepted. */
  setupReplyId: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  activity: ProjectActivitySummarySchema.optional(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const CreateProjectInputSchema = z.object({
  name: ProjectNameSchema,
  purpose: ProjectPurposeSchema.optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

/** How much a project holds: what deleting it takes with it. */
export const ProjectContentsSchema = z.object({
  files: z.number().int().nonnegative(),
  chats: z.number().int().nonnegative(),
  notes: z.number().int().nonnegative(),
  /** Those on highlights. */
  comments: z.number().int().nonnegative(),
  highlights: z.number().int().nonnegative(),
  /** Pages that were drawn on. */
  drawnPages: z.number().int().nonnegative(),
  /** Quizzes. */
  savedItems: z.number().int().nonnegative(),
  /** What plugins saved, one entry per kind there is. Those of a plugin that is off count too. */
  pluginItems: z.array(PluginItemTypeSchema.extend({ count: z.number().int().positive() })),
});
export type ProjectContents = z.infer<typeof ProjectContentsSchema>;

/** What removing a file from its project takes with it. */
export const ResourceContentsSchema = z.object({
  highlights: z.number().int().nonnegative(),
  drawnPages: z.number().int().nonnegative(),
  comments: z.number().int().nonnegative(),
});
export type ResourceContents = z.infer<typeof ResourceContentsSchema>;

export const TocEntrySchema = z.object({
  title: z.string().min(1),
  pageNum: z.number().int().positive(),
  level: z.number().int().positive(),
});
export type TocEntry = z.infer<typeof TocEntrySchema>;

export const ResourceSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  /** The learner chose or accepted it, so the tutor suggests no other. */
  titleIsOwn: z.boolean().default(false),
  kind: ResourceKindSchema.default('pdf'),
  /**
   * Its name and the last folders it was in, e.g. `Semester 2/scan_012.pdf`. A hint for the tutor:
   * nothing depends on it.
   */
  cameFrom: z.string().nullable().default(null),
  sha256: z.string().min(1),
  filePath: z.string().min(1),
  /** Where it was on the web, for a page or a file added by its link. */
  webAddress: z.string().nullable().default(null),
  captureProfile: CaptureProfileSchema,
  scriptDirection: ScriptDirectionSchema.default('unknown'),
  isScanned: z.boolean().default(false),
  pageCount: z.number().int().nonnegative(),
  toc: z.array(TocEntrySchema).default([]),
  /**
   * What is known about it, for the tutor's chats: what the learner left there, null until
   * they changed something and empty when they want nothing there, and what the tutor noted since.
   */
  aboutOwn: z.string().nullable().default(null),
  aboutNoted: z.string().default(''),
  /** The page last shown in the reader and when, or null if never opened. */
  lastPage: z.number().int().positive().nullable().default(null),
  lastViewedAt: z.string().nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Resource = z.infer<typeof ResourceSchema>;

/** Where the renderer sends (POST) a file's bytes before it imports it. */
export const UPLOAD_PATH = '/uploads';

/** The folders and the name of a file that is not on the learner's disk; `/` between them. */
const CameFromSchema = z.string().min(1).max(8000).optional();

/** The learner wrote the title. Otherwise it is made of the name of the file, or of the page. */
const TitleIsOwnSchema = z.boolean().optional();

const UploadIdSchema = z.string().regex(/^up_[0-9a-f]{32}$/);

export const UploadResultSchema = z.object({ uploadId: UploadIdSchema });
export type UploadResult = z.infer<typeof UploadResultSchema>;

export const DiscardUploadsInputSchema = z.object({ uploadIds: z.array(UploadIdSchema) });

/** The answer to an upload that was refused. */
export const UploadFailureSchema = z.object({ error: ServerMessageSchema });

/** Exactly one of `fileId` and `uploadId` says which file it is. */
export const ImportResourceInputSchema = z
  .object({
    projectId: z.string().min(1),
    title: z.string().trim().min(1).max(FILE_TITLE_MAX_CHARS).optional(),
    titleIsOwn: TitleIsOwnSchema,
    /** A file on the learner's disk, which the desktop shell has told the server the place of. */
    fileId: GivenFileIdSchema.optional(),
    /** A file sent to `UPLOAD_PATH` first: one from a zip or a web page has no place on disk. */
    uploadId: UploadIdSchema.optional(),
    /** For an upload, what it is called and where it was. */
    fileName: z.string().min(1).optional(),
    cameFrom: CameFromSchema,
  })
  .refine((value) => Boolean(value.fileId) !== Boolean(value.uploadId), {
    message: 'Exactly one of fileId and uploadId is required',
  });
export type ImportResourceInput = z.infer<typeof ImportResourceInputSchema>;

/** Pictures that become one document, a page each. */
export const IMAGE_PAGES_MAX = 300;

export const ImportImagesInputSchema = z.object({
  projectId: z.string().min(1),
  title: z.string().trim().min(1).max(FILE_TITLE_MAX_CHARS),
  titleIsOwn: TitleIsOwnSchema,
  /** The first one, when it is on the learner's disk: the place says what it is for. */
  fileId: GivenFileIdSchema.optional(),
  /** Otherwise where it was. */
  cameFrom: CameFromSchema,
  /** JPEG or PNG, in reading order. */
  pages: z
    .array(
      z.object({
        uploadId: UploadIdSchema,
        /** Quarter turns clockwise, on top of what a photo says about how it was held. */
        turns: z.number().int().min(0).max(3).default(0),
      }),
    )
    .min(1)
    .max(IMAGE_PAGES_MAX),
});
export type ImportImagesInput = z.infer<typeof ImportImagesInputSchema>;

/** A web page, or the file a link leads to. */
export const ImportWebPageInputSchema = z.object({
  projectId: z.string().min(1),
  address: WebAddressSchema,
  /** Left out: the page's own. */
  title: z.string().trim().min(1).max(FILE_TITLE_MAX_CHARS).optional(),
  titleIsOwn: TitleIsOwnSchema,
});
export type ImportWebPageInput = z.infer<typeof ImportWebPageInputSchema>;

/** What the tutor says about a passage, in its margin. */
export const MarginNoteSchema = z.object({
  text: z.string().min(1),
  /** The learner's own words about it, as they said them. */
  said: z.string().default(''),
  /** The plugin whose items have it. Null for one of what was read together. */
  pluginId: PluginIdSchema.nullable().default(null),
});
export type MarginNote = z.infer<typeof MarginNoteSchema>;

export const CropSchema = PlacedSchema.extend({
  id: z.string().min(1),
  projectId: z.string().min(1),
  resourceId: z.string().min(1),
  threadId: z.string().min(1).nullable(),
  dpi: z.number().int().positive(),
  captureKind: CaptureKindSchema,
  /** Its picture. In a chat's own captures, null when the passage goes out as text alone. */
  imagePath: z.string().min(1).nullable(),
  /** Its words, as they are seen. */
  extractedText: z.string(),
  /** The same in Markdown, where its words alone lose something: a formula, a table. */
  written: z.string().nullable().default(null),
  /** Marked by the tutor when asked to, and not yet made the learner's own. */
  byTutor: z.boolean().default(false),
  /** A passage the learner asked about in a chat, and did not highlight. */
  onlyAsked: z.boolean().default(false),
  /** What the tutor says about it in the margin, for one it left while they read together. */
  marginNote: MarginNoteSchema.nullable().default(null),
  createdAt: z.string().min(1),
});
export type Crop = z.infer<typeof CropSchema>;

/**
 * Paper left around the picture of a passage, as a share of the page. Its box is the letters', and
 * overlines, fraction bars and accents reach past them.
 */
const PASSAGE_MARGIN = 0.005;

/** The part of the page a capture's picture shows. */
export function pictureBox({
  captureKind,
  bbox,
}: Pick<Crop, 'captureKind'> & Pick<PageSpot, 'bbox'>): NormalizedBBox {
  if (captureKind === 'crop') return bbox;
  const x = Math.max(0, bbox.x - PASSAGE_MARGIN);
  const y = Math.max(0, bbox.y - PASSAGE_MARGIN);
  return {
    x,
    y,
    width: Math.min(1, bbox.x + bbox.width + PASSAGE_MARGIN) - x,
    height: Math.min(1, bbox.y + bbox.height + PASSAGE_MARGIN) - y,
  };
}

export const CreateCropInputSchema = PlacedSchema.extend({
  projectId: z.string().min(1),
  resourceId: z.string().min(1),
  dpi: z.number().int().min(72).max(432).default(216),
  captureKind: CaptureKindSchema.default('crop'),
  extractedText: z.string().optional(),
  attachPng: z.boolean().optional(),
  threadId: z.string().min(1).optional(),
  createNewThread: z.boolean().default(false),
  /** Of that new chat. */
  ai: AiChoiceSchema.optional(),
  title: z.string().trim().min(1).max(160).optional(),
});
export type CreateCropInput = z.infer<typeof CreateCropInputSchema>;

export const ThreadSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  scope: ThreadScopeSchema,
  title: z.string().min(1),
  resourceId: z.string().min(1).nullable(),
  pageNum: z.number().int().positive().nullable(),
  pinned: z.boolean(),
  providerSessionId: z.string().min(1).nullable().default(null),
  /** The provider of that session. */
  providerId: ProviderIdSchema.nullable().default(null),
  /** Which AI answers in this chat, whatever Settings say by now. Null until its first message. */
  ai: AiChoiceSchema.nullable().default(null),
  captureCount: z.number().int().nonnegative().default(0),
  messageCount: z.number().int().nonnegative().default(0),
  /** A side chat's origin: the chat and tutor reply it branched from (null once deleted). */
  parentThreadId: z.string().min(1).nullable().default(null),
  parentMessageId: z.string().min(1).nullable().default(null),
  /** The passage of that reply the side chat is about (Markdown), if one was selected. */
  quote: z.string().nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type Thread = z.infer<typeof ThreadSchema>;

/** Longest passage a side chat quotes (characters). */
export const SIDE_CHAT_QUOTE_MAX_CHARS = 2000;

export const SideChatOriginSchema = z.object({
  parentThreadId: z.string().min(1),
  parentMessageId: z.string().min(1),
  quote: z.string().trim().max(SIDE_CHAT_QUOTE_MAX_CHARS).nullable().default(null),
});
export type SideChatOrigin = z.infer<typeof SideChatOriginSchema>;

export const CreateThreadInputSchema = z.object({
  projectId: z.string().min(1),
  scope: ThreadScopeSchema.default('project'),
  title: z.string().trim().min(1).max(160),
  resourceId: z.string().min(1).nullable().default(null),
  pageNum: z.number().int().positive().nullable().default(null),
  pinned: z.boolean().default(false),
  /** Which AI answers in it. A side chat has the one of its parent. */
  ai: AiChoiceSchema.optional(),
  /** Starts a side chat about a tutor reply (and optionally a passage of it). */
  sideChat: SideChatOriginSchema.optional(),
});
export type CreateThreadInput = z.infer<typeof CreateThreadInputSchema>;

/**
 * One thing the tutor did while answering (a study-tool call), kept with its reply so the chat can
 * show "Read page 89" or "Ran a calculation" afterwards. `input` is the tool input with long
 * strings shortened; `output` is kept only for code that was run, so the learner can open it.
 */
/** What a tutor step can point at: anything that can be `@` mentioned. */
export const STEP_TARGET_KINDS = MENTION_KINDS;
export type StepTargetKind = (typeof STEP_TARGET_KINDS)[number];

/**
 * The passage that the words of a page citation name (`citationLink`): all of it, or its first and
 * last words with “…” between. Null when they name none.
 */
export function citedPassage(text: string): Passage | null {
  // Not the “…” of “1, 2, …, n”.
  const parts = text
    .split(/\[(?:…|\.{3})\]|\((?:…|\.{3})\)|(?:…|\.{3})(?!\s*[,;:.)\]،؛、，。])/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const first = parts[0] ?? '';
  // One that was copied whole is named by its ends when it is long, cut between words.
  const isLong = first.length > PASSAGE_QUOTE_MAX_CHARS;
  const last = parts.length > 1 ? parts.at(-1) : isLong ? first : undefined;
  const passage = PassageSchema.safeParse({
    firstWords: isLong ? first.slice(0, PASSAGE_QUOTE_MAX_CHARS).replace(/\s+\S*$/u, '') : first,
    lastWords:
      last && last.length > PASSAGE_QUOTE_MAX_CHARS
        ? last.slice(-PASSAGE_QUOTE_MAX_CHARS).replace(/^\S*\s+/u, '')
        : last,
  });
  return passage.success ? passage.data : null;
}

/** The item a tutor step worked on (a PDF page, note, saved item or item of a plugin), so it can open it. */
export const StepTargetSchema = z.object({
  kind: z.enum(STEP_TARGET_KINDS),
  id: z.string().min(1),
  page: z.number().int().positive().optional(),
  /** The number printed on that page, when the PDF stores one that differs from `page`. */
  printedPage: z.string().min(1).optional(),
  /** The item's name when the step ran, for steps that say what they opened. */
  title: z.string().min(1).optional(),
  /** The passage highlighted on that page, only when it was found there. */
  passage: PassageSchema.optional().catch(undefined),
  /** What the tutor drew there, by its id. */
  drawing: z.string().min(1).optional().catch(undefined),
});
export type StepTarget = z.infer<typeof StepTargetSchema>;

/** What kept the tutor from reading (further) in the learner's PDFs. */
export const ReadingLimitSchema = z.enum([
  /** One reply has read as much as it may. */
  'reply',
  /** The chat has. */
  'chat',
]);
export type ReadingLimit = z.infer<typeof ReadingLimitSchema>;

/** A page a web search found. Its title and address come from the web, so both are untrusted. */
export const WebPageSchema = z.object({
  title: z.string().trim().min(1),
  url: z.url({ protocol: /^https?$/ }),
});
export type WebPage = z.infer<typeof WebPageSchema>;

/** What helpers read for the tutor, and the model they ran on. */
export const HelperReadingSchema = z.object({
  pages: z.number().int().nonnegative(),
  model: z.string().min(1).optional(),
});
export type HelperReading = z.infer<typeof HelperReadingSchema>;

/** The passages of one file that a reply marked. */
export const MarkedPassagesSchema = z.object({
  resourceId: z.string().min(1),
  cropIds: z.array(z.string().min(1)).min(1),
});
export type MarkedPassages = z.infer<typeof MarkedPassagesSchema>;

/** What a reply drew on a page. */
export const DrewSchema = z.object({
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
  drawingId: z.string().min(1),
  /** Its numbers that are on the page, which the reply can speak of. */
  numbers: z.array(z.number().int()).default([]),
});
export type Drew = z.infer<typeof DrewSchema>;

/** A topic that became another name of a second one. */
export const MergedTopicSchema = z.object({
  topicId: z.string().min(1),
  name: z.string().min(1),
  intoId: z.string().min(1),
  into: z.string().min(1),
});
export type MergedTopic = z.infer<typeof MergedTopicSchema>;

/** What a project is for, before and after a reply changed it. */
export const PurposeChangeSchema = z.object({ from: z.string(), to: z.string().min(1) });
export type PurposeChange = z.infer<typeof PurposeChangeSchema>;

/** What the tutor noted about a file, before and after a reply changed it. */
export const AboutChangeSchema = z.object({
  resourceId: z.string().min(1),
  from: z.string(),
  to: z.string().min(1),
});
export type AboutChange = z.infer<typeof AboutChangeSchema>;

/** What the learner did with a line the tutor offered to remember. */
export const RememberedInSchema = z.enum(['project', 'everywhere', 'dismissed']);
export type RememberedIn = z.infer<typeof RememberedInSchema>;

export const MessageStepSchema = z.object({
  toolName: z.string().min(1),
  input: z.unknown().optional(),
  isError: z.boolean().default(false),
  output: z.unknown().optional(),
  target: StepTargetSchema.optional().catch(undefined),
  /** PDFs a search found something in. Not a `target`: a search opens nothing. */
  foundIn: z.array(z.string().min(1)).optional().catch(undefined),
  /** The pages a page tool returned: fewer than asked for when it stopped early. */
  pages: z
    .object({ from: z.number().int().positive(), to: z.number().int().positive() })
    .optional()
    .catch(undefined),
  /** The limit it stopped at, or was refused for. */
  limit: ReadingLimitSchema.optional().catch(undefined),
  /** What a web search found, shown apart from the learner's own material. */
  webPages: z.array(WebPageSchema).optional().catch(undefined),
  helpers: HelperReadingSchema.optional().catch(undefined),
  marked: MarkedPassagesSchema.optional().catch(undefined),
  /** How many marks of earlier replies it took off. */
  unmarked: z.number().int().positive().optional().catch(undefined),
  drew: DrewSchema.optional().catch(undefined),
  merged: MergedTopicSchema.optional().catch(undefined),
  purposeChange: PurposeChangeSchema.optional().catch(undefined),
  aboutChanges: z.array(AboutChangeSchema).optional().catch(undefined),
  /** What there was to do next in the project before this suggested something else. */
  startsBefore: z.array(ProjectStartSchema).optional().catch(undefined),
  /** Left out while the line is still on offer. */
  remembered: RememberedInSchema.optional().catch(undefined),
  /** Accepting it added the line to the note, which did not have it yet: Undo takes out only that. */
  wroteLine: z.boolean().optional().catch(undefined),
  /** It took the place of what the note said before: Undo puts that back. */
  replacedWords: z.boolean().optional().catch(undefined),
});
export type MessageStep = z.infer<typeof MessageStepSchema>;

/**
 * A message about a specific quiz: the quiz, the run (one sitting) and, optionally, one
 * question. Sent with the message so "this quiz" never depends on which tab happens to be in
 * front. A submitted run can be discussed freely; a run in progress only about one question, and
 * then the tutor helps with it without giving its answer, or in a quiz without help only says what it
 * means.
 */
export const QuizRefSchema = z.object({
  artifactId: z.string().min(1),
  runId: z.string().min(1),
  itemId: z.string().min(1).optional(),
});
export type QuizRef = z.infer<typeof QuizRefSchema>;

/**
 * A message that answers the questions a tutor reply ended with (`ask_learner`): one list of
 * answers per question, in order, empty for a question left blank. The message's own text says
 * the same in words.
 */
export const AnswerRefSchema = z.object({
  messageId: z.string().min(1),
  answers: z
    .array(z.array(z.string().trim().min(1).max(2000)).max(10))
    .min(1)
    .max(10),
});
export type AnswerRef = z.infer<typeof AnswerRefSchema>;

export const ThreadMessageSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  role: MessageRoleSchema,
  content: z.string(),
  captureIds: z.array(z.string().min(1)).default([]),
  /**
   * What each of its passages was sent with, by the passage: the name of a picture, which changes
   * with what is drawn over the passage, or null for its text alone. Older messages don't say.
   */
  pictures: z.record(z.string(), z.string().nullable()).default({}),
  drawingIds: z.array(z.string().min(1)).default([]),
  artifactIds: z.array(z.string().min(1)).default([]),
  steps: z.array(MessageStepSchema).default([]),
  quizRef: QuizRefSchema.nullable().default(null),
  answerRef: AnswerRefSchema.nullable().default(null),
  /** What the learner finished, for the tutor to close. */
  workRef: WorkRefSchema.nullable().default(null),
  /** What plugins said about their items when it was sent. */
  reports: z.array(PluginReportSchema).default([]),
  /** The study aid it started, for those that run in the chat. */
  skillId: z.string().min(1).nullable().default(null),
  /** The PDF its bare `[p. N]` citations are about, or null when that is not known. */
  citedResourceId: z.string().min(1).nullable().default(null),
  turnId: z.string().min(1).nullable().default(null),
  stopReason: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
});
export type ThreadMessage = z.infer<typeof ThreadMessageSchema>;

const CUT_OFF_REASONS = new Set(['max_tokens', 'length', 'model_context_window_exceeded']);

/** Whether the model stopped at its length limit, in the words of any provider. */
export function isCutOff(stopReason: string | null): boolean {
  return stopReason !== null && CUT_OFF_REASONS.has(stopReason.toLowerCase());
}

export const RuntimeBootstrapSchema = z.object({
  httpUrl: z.url(),
  wsUrl: z.url(),
  sessionToken: z.string().min(16),
  serverVersion: z.string().min(1),
});
export type RuntimeBootstrap = z.infer<typeof RuntimeBootstrapSchema>;
