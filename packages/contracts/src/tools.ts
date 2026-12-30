import { z } from 'zod';
import {
  DrewSchema,
  type MessageStep,
  STEP_TARGET_KINDS,
  ReadingLimitSchema,
  type StepTarget,
  StepTargetSchema,
  HelperReadingSchema,
  type WebPage,
  WebPageSchema,
} from './domain.ts';
import { type AssessmentItem, AssessmentItemSchema, AssessmentPayloadSchema } from './artifacts.ts';
import { choiceLetter } from './choices.ts';
import { parseIfJson, withoutBlanks } from './lenient.ts';
import { NormalizedBBoxSchema, PassageSchema, PictureNumberSchema } from './primitives.ts';
import { SearchItemKindSchema } from './search.ts';
import {
  NOTE_ADDITION_CAPTION_MAX_CHARS,
  NOTE_CHANGES_MAX,
  NOTE_PAGE_MARKDOWN_MAX_CHARS,
  NoteAdditionMarkdownSchema,
  NotePageTitleSchema,
} from './note-pages.ts';
import { PluginItemTitleSchema } from './plugin-items.ts';

// --- Shared Fairuz Study Tool Schemas (used by BOTH MCP and in-app API tool calls) ---

export const SearchPagesToolInputSchema = z.object({
  query: z.string().trim().min(1).max(300),
  resourceId: z.string().min(1).optional(),
  limit: z.number().int().min(1).max(20).default(8),
});
export type SearchPagesToolInput = z.infer<typeof SearchPagesToolInputSchema>;

export const GetPdfOutlineToolInputSchema = z.object({
  resourceId: z.string().min(1),
  /** First PDF page to list, to go on after a cut list. */
  fromPage: z.number().int().positive().default(1),
});
export type GetPdfOutlineToolInput = z.infer<typeof GetPdfOutlineToolInputSchema>;

export const GetProjectContextToolInputSchema = z.object({
  includeManifests: z.boolean().default(true),
});
export type GetProjectContextToolInput = z.infer<typeof GetProjectContextToolInputSchema>;

export const GetWeakSpotsToolInputSchema = z.object({
  limit: z.number().int().min(1).max(50).default(20),
});
export type GetWeakSpotsToolInput = z.infer<typeof GetWeakSpotsToolInputSchema>;

const lastPageNotBeforeFirst = {
  check: ({ pageNum, toPage }: { pageNum: number; toPage?: number | undefined }) =>
    toPage === undefined || toPage >= pageNum,
  message: 'toPage must not be before pageNum',
};

export const RenderPdfPageToolInputSchema = z
  .object({
    resourceId: z.string().min(1),
    pageNum: z.number().int().positive(),
    toPage: z.number().int().positive().optional(),
    /** Left out: sharper for one page than for several. */
    dpi: z.number().int().min(72).max(216).optional(),
  })
  .refine(lastPageNotBeforeFirst.check, lastPageNotBeforeFirst.message);
export type RenderPdfPageToolInput = z.infer<typeof RenderPdfPageToolInputSchema>;

export const CropRegionToolInputSchema = z
  .object({
    resourceId: z.string().min(1),
    pageNum: z.number().int().positive(),
    /** A part of a page of a PDF. */
    bbox: NormalizedBBoxSchema.nullish().catch(undefined),
    /** Or a picture of a page of a file with a text of its own. */
    picture: PictureNumberSchema.nullish().catch(undefined),
    dpi: z.number().int().min(72).max(288).default(216),
  })
  .refine(({ bbox, picture }) => bbox || picture, 'Pass bbox, or picture for a file that is text');
export type CropRegionToolInput = z.infer<typeof CropRegionToolInputSchema>;

export const ReadPdfPageToolInputSchema = z
  .object({
    resourceId: z.string().min(1),
    pageNum: z.number().int().positive(),
    toPage: z.number().int().positive().optional(),
  })
  .refine(lastPageNotBeforeFirst.check, lastPageNotBeforeFirst.message);
export type ReadPdfPageToolInput = z.infer<typeof ReadPdfPageToolInputSchema>;

export const GetArtifactToolInputSchema = z.object({
  artifactId: z.string().min(1),
  /** The question of a quiz whose pictures it wants to see. Without it, the first ones of all. */
  picturesOf: z.string().min(1).optional(),
});
export type GetArtifactToolInput = z.infer<typeof GetArtifactToolInputSchema>;

export const GetQuizResultsToolInputSchema = z.object({
  artifactId: z.string().min(1),
  /** A specific run; defaults to the latest submitted one. */
  runId: z.string().min(1).optional(),
  /** Only this question. */
  itemId: z.string().min(1).optional(),
});
export type GetQuizResultsToolInput = z.infer<typeof GetQuizResultsToolInputSchema>;

/**
 * What the tutor saves has a tool for each kind, with every field written out: a model behind a
 * service that holds it to the description sends nothing that is not in there.
 */
export const SAVE_QUIZ_TOOL = 'save_quiz';

/** Models fill in with nothing what they mean to leave out. */
const optionalId = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : (value ?? undefined)),
  z.string().trim().min(1).optional(),
);

const SAVED_ITEM = {
  /** The saved one that this takes the place of. */
  artifactId: optionalId,
  title: z.string().trim().min(1).max(200),
  skillId: optionalId,
};

/**
 * A choice is called by its letter on the card. A quiz that is sent again has ids already, and they stay,
 * since an answer goes by them.
 */
function withIds(choices: unknown): unknown {
  if (!Array.isArray(choices)) return choices;
  const ids = choices.map((choice: { id?: unknown } | null) =>
    typeof choice?.id === 'string' ? choice.id.trim() : '',
  );
  const free = ids.map((_, i) => choiceLetter(i).toLowerCase()).filter((id) => !ids.includes(id));
  return choices.map((choice: unknown, i) => {
    if (typeof choice !== 'object' || choice === null) return choice;
    return { ...choice, id: ids[i] && ids.indexOf(ids[i]) === i ? ids[i] : free.shift() };
  });
}

function asSent(value: unknown): unknown {
  const question = withoutBlanks(value) as { choices?: unknown } | null | undefined;
  return question?.choices ? { ...question, choices: withIds(question.choices) } : question;
}

const QuizQuestionSchema = z
  .preprocess(asSent, AssessmentItemSchema)
  .transform((item, ctx): AssessmentItem => {
    if (item.kind !== 'mcq') return item;
    const say = (message: string) =>
      ctx.addIssue({
        code: 'custom',
        path: ['choices'],
        message: `Question ${item.id} ${message}`,
      });
    if (item.choices.length < 2) say('is a mcq, which needs two choices or more');
    else if (!item.choices.some(({ right }) => right)) {
      say('has no right choice: say `right: true` at each one that is');
    }
    return { ...item, expectedAnswer: undefined };
  });

export const SaveQuizToolInputSchema = AssessmentPayloadSchema.extend({
  ...SAVED_ITEM,
  items: z.preprocess(
    parseIfJson,
    z.array(QuizQuestionSchema).min(1, 'A quiz needs at least one question'),
  ),
});
export type SaveQuizToolInput = z.infer<typeof SaveQuizToolInputSchema>;

/** `read_plugin_item`: what a plugin saved, as the plugin describes it. */
export const ReadPluginItemToolInputSchema = z.object({
  itemId: z.string().min(1).optional(),
  title: PluginItemTitleSchema.optional(),
});
export type ReadPluginItemToolInput = z.infer<typeof ReadPluginItemToolInputSchema>;

/** `read_note`: read a note page or a highlight's attached note as Markdown. */
export const ReadNoteToolInputSchema = z.object({
  notePageId: z.string().min(1).optional(),
  cropId: z.string().min(1).optional(),
  noteTitle: NotePageTitleSchema.optional(),
  /** Where a long one goes on, as the part before it says. */
  from: z.number().int().nonnegative().optional(),
});
export type ReadNoteToolInput = z.infer<typeof ReadNoteToolInputSchema>;

export const APPEND_TO_NOTE_TOOL = 'append_to_note';

/** `append_to_note`: queue or write Markdown to a note page or highlight note. */
export const AppendToNoteToolInputSchema = z
  .object({
    notePageId: z.string().min(1).optional(),
    cropId: z.string().min(1).optional(),
    noteTitle: NotePageTitleSchema.optional(),
    caption: z.string().trim().min(1).max(NOTE_ADDITION_CAPTION_MAX_CHARS).optional(),
    markdown: NoteAdditionMarkdownSchema,
  })
  .refine(
    ({ notePageId, cropId, noteTitle }) => notePageId || cropId || noteTitle,
    'Say which note: notePageId, cropId, or noteTitle, which makes a new one when none is called that',
  );
export type AppendToNoteToolInput = z.infer<typeof AppendToNoteToolInputSchema>;

export const CHANGE_NOTE_TOOL = 'change_note';

/** `change_note`: other words in places of a note, or all of it anew. */
export const ChangeNoteToolInputSchema = z
  .object({
    notePageId: z.string().min(1),
    changes: z
      .array(
        z.object({
          // With the spaces before it, as `replaceWith` has the same.
          find: z.string().regex(/\S/),
          replaceWith: z.string().max(NOTE_PAGE_MARKDOWN_MAX_CHARS),
        }),
      )
      .max(NOTE_CHANGES_MAX)
      .optional(),
    markdown: z.preprocess(
      (text) => (typeof text === 'string' && !text.trim() ? undefined : text),
      NoteAdditionMarkdownSchema.optional(),
    ),
    caption: z.string().trim().min(1).max(NOTE_ADDITION_CAPTION_MAX_CHARS).optional(),
  })
  .refine(
    ({ changes, markdown }) => Boolean(changes?.length) !== Boolean(markdown),
    'Give `changes`, or `markdown` to write all of the note anew: one of the two',
  );
export type ChangeNoteToolInput = z.infer<typeof ChangeNoteToolInputSchema>;

const NOTE_WRITING_TOOLS = [APPEND_TO_NOTE_TOOL, CHANGE_NOTE_TOOL];

/** The notes that the tutor wrote in during a reply, each once. */
export const notesWritten = (steps: readonly MessageStep[]): string[] => [
  ...new Set(
    steps.flatMap(({ toolName, isError, target }) =>
      NOTE_WRITING_TOOLS.some((tool) => toolName.endsWith(tool)) &&
      !isError &&
      target?.kind === 'note'
        ? [target.id]
        : [],
    ),
  ),
];

/**
 * `open_item`: bring one of the project's items forward in the learner's window. `id` is
 * the item's id as other tools and pointers give it; `page` applies to PDFs only.
 */
export const OpenItemToolInputSchema = z.object({
  kind: z.enum(STEP_TARGET_KINDS),
  id: z.string().min(1),
  page: z.number().int().positive().optional(),
  /** The number printed on the page ("42", "xii"), instead of `page`. */
  printedPage: z
    .union([z.string().trim().min(1).max(32), z.number().int().transform(String)])
    .optional(),
  /** What to highlight on that page. */
  passage: PassageSchema.optional(),
  beside: z.boolean().default(false),
});
export type OpenItemToolInput = z.infer<typeof OpenItemToolInputSchema>;

/** `get_recent_activity`: where the learner left off in this project. */
export const GetRecentActivityToolInputSchema = z.object({
  limit: z.number().int().min(1).max(10).default(5),
});
export type GetRecentActivityToolInput = z.infer<typeof GetRecentActivityToolInputSchema>;

/** `find_items`: what the learner has in the project, by its words or by date. */
export const FindItemsToolInputSchema = z.object({
  query: z.string().trim().max(200).optional(),
  /** Left out: some of every kind. */
  kind: SearchItemKindSchema.optional(),
  /** Of each kind. Left out: more of one kind than of all together. */
  limit: z.number().int().min(1).max(20).optional(),
  skip: z.number().int().min(0).default(0),
});
export type FindItemsToolInput = z.infer<typeof FindItemsToolInputSchema>;

/** `read_highlights`: what the learner marked in the project's files. */
export const ReadHighlightsToolInputSchema = z
  .object({
    resourceId: z.string().min(1).optional(),
    fromPage: z.number().int().positive().optional(),
    toPage: z.number().int().positive().optional(),
    /** The marks the tutor made instead. */
    yours: z.boolean().default(false),
    withNote: z.boolean().default(false),
    /** Attaches the pictures of areas, and of passages whose text is only a hint. */
    pictures: z.boolean().default(false),
    skip: z.number().int().min(0).default(0),
  })
  .refine(({ resourceId, fromPage, toPage }) => resourceId || !(fromPage || toPage), {
    message: 'Pages are those of one file: pass its resourceId too',
  })
  .refine(({ fromPage, toPage }) => !fromPage || !toPage || toPage >= fromPage, {
    message: 'toPage must not be before fromPage',
  });
export type ReadHighlightsToolInput = z.infer<typeof ReadHighlightsToolInputSchema>;

/** `get_reading_time`: how long the learner had which page open. */
export const GetReadingTimeToolInputSchema = z
  .object({
    resourceId: z.string().min(1).optional(),
    fromPage: z.number().int().positive().optional(),
    toPage: z.number().int().positive().optional(),
  })
  .refine(({ resourceId, fromPage, toPage }) => resourceId || !(fromPage || toPage), {
    message: 'Pages are those of one file: pass its resourceId too',
  });
export type GetReadingTimeToolInput = z.infer<typeof GetReadingTimeToolInputSchema>;

/** `read_chat`: what was written in another chat of the project. */
export const ReadChatToolInputSchema = z.object({
  chatId: z.string().min(1),
  /** Its number, from 1. Without it, the end of the chat. */
  fromMessage: z.number().int().positive().optional(),
});
export type ReadChatToolInput = z.infer<typeof ReadChatToolInputSchema>;

export const RunPythonSandboxToolInputSchema = z.object({
  claim: z.string().trim().min(1).max(400),
  code: z.string().min(1).max(20_000),
  /** Files of the project whose text the code can read. */
  material: z
    .array(
      z
        .object({
          resourceId: z.string().min(1),
          fromPage: z.number().int().positive().optional(),
          toPage: z.number().int().positive().optional(),
        })
        .refine(({ fromPage, toPage }) => !fromPage || !toPage || toPage >= fromPage, {
          message: 'toPage must not be before fromPage',
        }),
    )
    .max(5)
    .default([]),
  /** The learner sees its pictures without opening the step. */
  showPictures: z.boolean().default(false),
  timeoutMs: z.number().int().min(500).max(60_000).default(20_000),
});
export type RunPythonSandboxToolInput = z.infer<typeof RunPythonSandboxToolInputSchema>;

/** A picture that Python drew, kept like those in messages. */
export const PythonPictureSchema = z.object({
  drawingId: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type PythonPicture = z.infer<typeof PythonPictureSchema>;

export const PythonSandboxResultSchema = z.object({
  claim: z.string().min(1),
  code: z.string(),
  stdout: z.string(),
  stderr: z.string(),
  passed: z.boolean(),
  timedOut: z.boolean().default(false),
  durationMs: z.number().nonnegative(),
  /** Left out where it drew none, and by versions that could not. */
  pictures: z.array(PythonPictureSchema).optional().catch(undefined),
  /** The pictures are for the learner, not only for the tutor to look at. */
  showsPictures: z.boolean().optional().catch(undefined),
});
export type PythonSandboxResult = z.infer<typeof PythonSandboxResultSchema>;

/** Sandbox results arrive as-is or wrapped in MCP text content. */
export function parseSandboxOutput(output: unknown): PythonSandboxResult | null {
  const direct = PythonSandboxResultSchema.safeParse(output);
  if (direct.success) return direct.data;
  if (!output || typeof output !== 'object') return null;
  const record = output as Record<string, unknown>;
  const structured = PythonSandboxResultSchema.safeParse(record.structuredContent);
  if (structured.success) return structured.data;
  const content = Array.isArray(record.content) ? record.content : [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const text = (block as Record<string, unknown>).text;
    if (typeof text !== 'string') continue;
    try {
      const parsed = PythonSandboxResultSchema.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
    } catch {
      // Not JSON: not a sandbox result.
    }
  }
  return null;
}

/** The pictures that Python drew in these steps. */
export const picturesDrawn = (steps: readonly { toolName: string; output?: unknown }[]): string[] =>
  steps.flatMap(({ toolName, output }) =>
    toolName.endsWith('run_python_sandbox')
      ? (parseSandboxOutput(output)?.pictures ?? []).map(({ drawingId }) => drawingId)
      : [],
  );

/**
 * A tool result as a plain object: as-is, from MCP `structuredContent`, or parsed from
 * the first JSON text block (CLI providers). Null when none of these hold an object.
 */
export function unwrapToolOutput(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== 'object' || Array.isArray(output)) return null;
  const record = output as Record<string, unknown>;
  const structured = record.structuredContent;
  if (structured && typeof structured === 'object' && !Array.isArray(structured)) {
    return structured as Record<string, unknown>;
  }
  if (!Array.isArray(record.content)) return record;
  for (const block of record.content) {
    if (!block || typeof block !== 'object') continue;
    const text = (block as Record<string, unknown>).text;
    if (typeof text !== 'string') continue;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Not JSON.
    }
  }
  return null;
}

/** The tools that send the model a PDF's pages, or parts of them, up to a limit. Python can print them. */
const PAGE_TOOLS: ReadonlySet<string> = new Set([
  'read_pdf_page',
  'render_pdf_page',
  'crop_region',
  'read_highlights',
  'run_python_sandbox',
]);

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

const isPage = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0;

function objectField(record: Record<string, unknown> | null, key: string) {
  const value = record?.[key];
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * The item a study tool call worked on, from its input or (when the tool picked or created it)
 * its result: the PDF page it read, the item it drew on, the note it read or added to, or the
 * saved item it opened. `toolName` is the bare tool name (no `mcp__…__` prefix).
 */
export function stepTargetFor(
  toolName: string,
  input: unknown,
  output?: unknown,
): StepTarget | null {
  const args =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;
  const result = unwrapToolOutput(output);
  switch (toolName) {
    case 'read_pdf_page':
    case 'render_pdf_page':
    case 'crop_region': {
      const id = nonEmptyString(args?.resourceId);
      if (!id) return null;
      const page = args?.pageNum;
      return isPage(page) ? { kind: 'pdf', id, page } : { kind: 'pdf', id };
    }
    case 'read_highlights': {
      const id = nonEmptyString(args?.resourceId);
      const page = args?.fromPage;
      return id ? { kind: 'pdf', id, ...(isPage(page) ? { page } : {}) } : null;
    }
    case 'mark_passages':
    case 'comment_on_passages': {
      const id = nonEmptyString(args?.resourceId);
      return id ? { kind: 'pdf', id } : null;
    }
    case 'draw_on_page': {
      const drew = DrewSchema.safeParse(result?.drew);
      if (drew.success) {
        const { resourceId, pageNum, drawingId } = drew.data;
        return { kind: 'pdf', id: resourceId, page: pageNum, drawing: drawingId };
      }
      const id = nonEmptyString(args?.resourceId);
      return id
        ? { kind: 'pdf', id, ...(isPage(args?.pageNum) ? { page: args.pageNum } : {}) }
        : null;
    }
    case 'read_plugin_item': {
      const id = nonEmptyString(objectField(result, 'item')?.id) ?? nonEmptyString(args?.itemId);
      return id ? { kind: 'plugin_item', id } : null;
    }
    case 'read_note':
    case APPEND_TO_NOTE_TOOL:
    case CHANGE_NOTE_TOOL: {
      const id =
        nonEmptyString(args?.notePageId) ?? nonEmptyString(objectField(result, 'notePage')?.id);
      return id ? { kind: 'note', id } : null;
    }
    case 'read_chat': {
      const id = nonEmptyString(args?.chatId);
      return id ? { kind: 'chat', id } : null;
    }
    case 'get_artifact':
    case 'get_quiz_results': {
      const id = nonEmptyString(args?.artifactId);
      return id ? { kind: 'artifact', id } : null;
    }
    case 'open_item': {
      // The result says what was shown: a sketch opens its note, a PDF its last page.
      const shown = objectField(result, 'opened');
      const opened = StepTargetSchema.safeParse(
        shown ?? { kind: args?.kind, id: args?.id, page: args?.page },
      );
      return opened.success ? opened.data : null;
    }
    default:
      return itemChangedIn(result);
  }
}

/** Whether a tool of a plugin made or changed something. Reading is a tool of Fairuz's own. */
export const pluginItemMadeIn = (toolName: string, output: unknown): boolean =>
  toolName !== 'read_plugin_item' && itemChangedIn(unwrapToolOutput(output)) !== null;

/** What a tool of a plugin made or changed. One inside a note shows up in that note. */
function itemChangedIn(result: Record<string, unknown> | null): StepTarget | null {
  const item = objectField(result, 'item');
  const id = nonEmptyString(item?.id);
  if (!id || !nonEmptyString(item?.plugin)) return null;
  const noteId = nonEmptyString(objectField(item, 'inNote')?.notePageId);
  return noteId ? { kind: 'note', id: noteId } : { kind: 'plugin_item', id };
}

/** Where a result lists the places in PDFs that it found. */
const PLACES_IN: Record<string, string | undefined> = {
  search_pages: 'hits',
  find_items: 'highlights',
  read_highlights: 'files',
};

/** The PDFs a search found something in; empty for other tools and searches without hits. */
export function searchHitPdfs(toolName: string, output: unknown): string[] {
  const places = PLACES_IN[toolName];
  const hits = places && unwrapToolOutput(output)?.[places];
  if (!Array.isArray(hits)) return [];
  const ids = hits.flatMap((hit: unknown) => {
    const id =
      hit && typeof hit === 'object'
        ? nonEmptyString((hit as Record<string, unknown>).resourceId)
        : null;
    return id ? [id] : [];
  });
  return [...new Set(ids)];
}

/** What a page tool's result says of its reading: the pages it returned and the limit it met. */
export function readingInResult(
  toolName: string,
  output: unknown,
): Pick<MessageStep, 'pages' | 'limit'> {
  if (!PAGE_TOOLS.has(toolName)) return {};
  const result = unwrapToolOutput(output);
  const limit = ReadingLimitSchema.safeParse(result?.limit);
  const read = Array.isArray(result?.pages) ? (result.pages as unknown[]) : [];
  const numbers = read.flatMap((page) => {
    const num = page && typeof page === 'object' ? (page as Record<string, unknown>).pageNum : null;
    return isPage(num) ? [num] : [];
  });
  return {
    ...(numbers.length > 0
      ? { pages: { from: Math.min(...numbers), to: Math.max(...numbers) } }
      : {}),
    ...(limit.success ? { limit: limit.data } : {}),
  };
}

export const READ_WITH_HELPERS_TOOL = 'read_with_helpers';
export const MAX_HELPER_PARTS = 20;

/** Pages of the project's PDFs, each run read by its own helper, and the job they all do. */
export const ReadWithHelpersToolInputSchema = z.object({
  job: z.string().trim().min(1).max(4000),
  parts: z
    .array(
      z
        .object({
          resourceId: z.string().min(1),
          pageNum: z.number().int().positive(),
          toPage: z.number().int().positive(),
        })
        .refine((part) => part.toPage >= part.pageNum, {
          message: 'toPage comes before pageNum',
          path: ['toPage'],
        }),
    )
    .min(1)
    .max(MAX_HELPER_PARTS),
  model: z.string().trim().min(1).optional(),
});
export type ReadWithHelpersToolInput = z.infer<typeof ReadWithHelpersToolInputSchema>;

/** How many pages helpers read and on which model, for the step that says so. */
export function helpersInResult(toolName: string, output: unknown): Pick<MessageStep, 'helpers'> {
  if (toolName !== READ_WITH_HELPERS_TOOL) return {};
  const result = unwrapToolOutput(output);
  const helpers = HelperReadingSchema.safeParse({
    pages: result?.pagesRead,
    model: result?.model,
  });
  return helpers.success ? { helpers: helpers.data } : {};
}

/** The name every adapter reports its provider's own web search under. */
export const WEB_SEARCH_TOOL = 'web_search';
const MAX_WEB_PAGES = 10;
const MAX_WEB_TITLE_CHARS = 200;

/** The pages in a provider's search results, without what is not a web address. */
export function webPagesOf(results: unknown): WebPage[] {
  if (!Array.isArray(results)) return [];
  const pages = new Map<string, WebPage>();
  for (const result of results as unknown[]) {
    const { title, url } = (result && typeof result === 'object' ? result : {}) as Record<
      string,
      unknown
    >;
    const named = typeof title === 'string' && title.trim() ? title.trim() : url;
    const page = WebPageSchema.safeParse({ title: named, url });
    if (!page.success || pages.has(page.data.url)) continue;
    pages.set(page.data.url, {
      ...page.data,
      title: page.data.title.slice(0, MAX_WEB_TITLE_CHARS),
    });
    if (pages.size === MAX_WEB_PAGES) break;
  }
  return [...pages.values()];
}

/** What a web search found, from the result its adapter reported (`{ pages }`). */
export function webPagesInResult(toolName: string, output: unknown): Pick<MessageStep, 'webPages'> {
  if (toolName !== WEB_SEARCH_TOOL) return {};
  const pages = webPagesOf(unwrapToolOutput(output)?.pages);
  return pages.length > 0 ? { webPages: pages } : {};
}

/**
 * The PDF a reply's `[p. N]` citations are about: the one its steps read or opened, else the one
 * its searches found something in. Null when there are several, since any of them could be meant;
 * `fallback` when there are none.
 */
export function citedPdf(
  steps: ReadonlyArray<Pick<MessageStep, 'target' | 'foundIn'>>,
  fallback: string | null,
): string | null {
  const read = new Set(steps.flatMap(({ target }) => (target?.kind === 'pdf' ? [target.id] : [])));
  const used = read.size > 0 ? read : new Set(steps.flatMap(({ foundIn }) => foundIn ?? []));
  const [first] = used;
  return first === undefined ? fallback : used.size === 1 ? first : null;
}

export interface ToolJsonDefinition {
  name: string;
  description: string;
  jsonSchema: Record<string, unknown>;
}
