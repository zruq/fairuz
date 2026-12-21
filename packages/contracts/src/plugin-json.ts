import { z } from 'zod';
import { PLUGIN_TOOL_CAPTION_MAX_CHARS, type PluginManifest } from './plugin-tools.ts';
import { OWN_DATA_KIND, PluginIdSchema, PluginItemKindSchema } from './plugin-items.ts';
import { ReleaseVersionSchema } from './updates.ts';

/**
 * `plugin.json`: all that Fairuz has to know of a plugin without running it. The server reads
 * it, so what is wrong with one is said in English, for whoever writes the plugin.
 */

/** Raised only when something in the API stops working as it did. */
export const PLUGIN_API_VERSION = 1;

const words = (maxChars: number) => z.string().trim().min(1).max(maxChars);

/** Words for each language, by its code. English stands in for those that are missing. */
const textOf = (maxChars: number) => z.object({ en: words(maxChars) }).catchall(words(maxChars));
export type PluginText = z.infer<ReturnType<typeof textOf>>;

/** One for each plural form of the language, as `Intl.PluralRules` names them. */
const PluralsSchema = z.strictObject({
  zero: words(80).optional(),
  one: words(80).optional(),
  two: words(80).optional(),
  few: words(80).optional(),
  many: words(80).optional(),
  other: words(80),
});
/** “{count} decks” */
const CountTextSchema = z.object({ en: PluralsSchema }).catchall(PluralsSchema);
export type PluginCountText = z.infer<typeof CountTextSchema>;

/** A file of the folder, named from its top. `./` before it is how code names one. */
export const PluginFileSchema = z
  .string()
  .max(200)
  .transform((path) => path.replace(/^\.\//, ''))
  .refine(
    (path) => path.split('/').every((part) => part && !/^\.|[\\:\0]/.test(part)),
    'This is not a file of the folder. Name one from its top, such as pictures/cards.svg',
  );

/** What the tutor goes by. In a folder, since Markdown files beside `plugin.json` are ignored. */
const RecipeSchema = PluginFileSchema.refine(
  (path) => /^.+\/.+\.md$/.test(path),
  'A recipe is a Markdown file in a folder, such as aids/make.md',
);

const IconSchema = PluginFileSchema.refine((path) => path.endsWith('.svg'), 'An icon is an SVG');
const PictureSchema = PluginFileSchema.refine(
  (path) => path.endsWith('.svg'),
  'A picture is an SVG',
);

/** What the learner says with a click, and a study aid it starts. */
const OpenerSchema = z.strictObject({
  message: textOf(200),
  /** The name of one in `aids`, or else one of `AIDS_TO_START`. */
  aid: z.string().min(1).max(64).optional(),
});

/** Those of ours that a plugin can start. The others belong to a place in the app. */
export const AIDS_TO_START = ['practice-drill', 'timed-practice', 'diagnostic-quiz'] as const;

/** It goes with every message in such a project, so there is little room. */
const KIND_INSTRUCTIONS_MAX_CHARS = 500;

export const PluginJsonKindSchema = z.strictObject({
  /** One of them. In English it is also what a new one is saved as. */
  name: textOf(40),
  plural: textOf(40),
  create: textOf(40),
  /** The button for a new one says this to the tutor, instead of making an empty one. */
  askForNew: OpenerSchema.optional(),
  about: textOf(200).optional(),
  counted: CountTextSchema,
  openers: z.array(OpenerSchema).max(3).optional(),
  /** What `toMarkdown` gives reads well for people too, so it is searched and can be copied. */
  readable: z.boolean().default(false),
  /** For the tutor, in a project that has some: what to do with them by itself. */
  instructions: words(KIND_INSTRUCTIONS_MAX_CHARS).optional(),
  icon: IconSchema,
  inNote: z
    .strictObject({
      label: textOf(40),
      hint: textOf(80),
      keywords: z.string().max(200).default(''),
      /** What one without a caption is called. In English it is also saved as that. */
      caption: textOf(PLUGIN_TOOL_CAPTION_MAX_CHARS),
      minWidth: z.number().int().min(0).max(4_000).default(0),
    })
    .optional(),
  /** What may still change with an update. */
  next: z
    .strictObject({
      /** How the tutor works on a part of one with the learner (`work` in `plugin.tsx`). */
      workRecipe: RecipeSchema.optional(),
    })
    .optional(),
});
export type PluginJsonKind = z.infer<typeof PluginJsonKindSchema>;

/** What else can come of an aid than one of the plugin's own items, which goes first by its name. */
export const PLUGIN_AID_MAKES = ['chat', 'quiz', OWN_DATA_KIND] as const;

/** Each stands in what the tutor reads with every message, so there is little room. */
const AID_DESCRIPTION_MAX_CHARS = 200;
const AIDS_MAX = 8;

/** In a folder, since Fairuz takes no notice of Markdown files beside `plugin.json`. */
const RecipeFileSchema = PluginFileSchema.refine(
  (path) => /^.+\/.+\.md$/.test(path),
  'A recipe is a Markdown file in a folder, such as aids/make.md',
);

/** A study aid: what the learner asks for with a click, and the recipe for it. */
export const PluginJsonAidSchema = z.strictObject({
  label: textOf(40),
  /** What goes out to the tutor when it is picked, in the learner's words. */
  message: textOf(200),
  /** For the tutor: by this it finds the aid when somebody asks without picking it. */
  description: words(AID_DESCRIPTION_MAX_CHARS),
  /** In a folder, since Fairuz takes no notice of Markdown files beside `plugin.json`. */
  recipe: RecipeSchema,
  /** One of `PLUGIN_AID_MAKES`, or of the plugin's `items`. */
  makes: z.string({
    error: () => `Say what comes of it: ${PLUGIN_AID_MAKES.join(', ')}, or an item`,
  }),
  /** Offered for a passage they selected as well, which goes along. */
  onPassage: z.boolean().default(false),
  /** What may still change with an update, as `fairuz/next` in the code. */
  next: z
    .strictObject({
      /**
       * Offered in a new chat beside a file, while that is open on its cover or on what comes before the
       * text.
       */
      onFirstPages: z.boolean().default(false),
      /**
       * The recipe is all that the tutor gets: Fairuz does not have it ask what they want and read all
       * of the pages first. It names the tool to save with.
       */
      recipeOnly: z.boolean().default(false),
      /**
       * It is made with the learner over several replies: with questions first, and maybe a quiz on the
       * way. Until it is there, the tutor hears with every message what comes next.
       */
      takesReplies: z
        .strictObject({
          /** What it is made with. Refused without the recipe, and in a reply that asks something. */
          tool: z.string().min(1),
          /** Two files like the recipe. What comes next, with every message until it is there. */
          meanwhile: RecipeFileSchema,
          /** What a quiz that was made on the way decides, once it is finished. */
          quizIsIn: RecipeFileSchema.optional(),
        })
        .optional(),
    })
    .prefault({}),
});

export const PluginJsonToolSchema = z.strictObject({
  name: z.string().min(1),
  /** What the tutor did with it, for the chat: “Added cards”. */
  label: textOf(80),
  /** For one that takes long: what stands there until it is done, “Adding cards”. */
  doing: textOf(80).optional(),
  description: z.string(),
  /** JSON Schema of what it takes. */
  input: z.record(z.string(), z.unknown()),
  answerMaxChars: z.number().int().positive().optional(),
  /** What may still change with an update, as `fairuz/next` in the code. */
  next: z
    .strictObject({
      /**
       * Only there once the project has an item of the plugin, or its chat has the recipe for one that
       * takes several replies: for a long description that is of no use before. The tools of a reply are
       * fixed when it begins, so what any other reply makes has to be put right in it with the tool that
       * made it.
       */
      onlyWithItems: z.boolean().default(false),
      /** The tutor only has it in a chat that works on a part of one of the plugin's items. */
      onlyAtWork: z.boolean().default(false),
    })
    .prefault({}),
});

/**
 * Where a button for a passage can be outside of files: in the menu of a right click on words in
 * chats, notes and saved work, and in the bar over selected words of a reply.
 */
export const WORDS_PLACES = ['menu', 'replies'] as const;
export type WordsPlace = (typeof WORDS_PLACES)[number];

export const PluginJsonSchema = z.strictObject({
  id: PluginIdSchema,
  version: ReleaseVersionSchema,
  api: z.literal(PLUGIN_API_VERSION, {
    error: () => `This Fairuz has version ${PLUGIN_API_VERSION} of the API`,
  }),
  /** The oldest Fairuz it works with. */
  fairuz: ReleaseVersionSchema.optional(),
  name: textOf(40),
  /** What it adds, in one line, for Settings. */
  about: textOf(100).optional(),
  /** For Settings: 16 to 10, without words, since there is one for every language and both themes. */
  picture: PictureSchema.optional(),
  author: words(80).optional(),
  icon: IconSchema.optional(),
  items: z
    .record(PluginItemKindSchema, PluginJsonKindSchema)
    .default({})
    .refine((items) => !(OWN_DATA_KIND in items), `“${OWN_DATA_KIND}” is kept for Fairuz`),
  /**
   * The kind that is for drawing by hand. Steps of study plans are done on one, and answers in
   * quizzes are drawn in its view.
   */
  drawing: PluginItemKindSchema.optional(),
  /** Buttons for a passage that the learner selected. */
  selection: z
    .record(
      PluginItemKindSchema,
      z.strictObject({
        label: textOf(40),
        icon: IconSchema.optional(),
        /** Shown for a moment once it did what it does: “Added”. */
        done: textOf(40).optional(),
        /** Where else than in files it is. Its code gets words without a file and a page there. */
        alsoIn: z.array(z.enum(WORDS_PLACES)).default([]),
      }),
    )
    .default({}),
  aids: z
    .record(PluginItemKindSchema, PluginJsonAidSchema)
    .default({})
    .refine((aids) => Object.keys(aids).length <= AIDS_MAX, `At most ${AIDS_MAX} aids`),
  /** A few sentences for the tutor, sent while the plugin is on. */
  instructions: z.string().optional(),
  tools: z.array(PluginJsonToolSchema).default([]),
});
export type PluginJson = z.infer<typeof PluginJsonSchema>;

/** OpenAI refuses a whole request for one object in it without `properties`. */
function withProperties(schema: Record<string, unknown>): Record<string, unknown> {
  const { type, properties, items, additionalProperties } = schema;
  const isObject = [type].flat().includes('object');
  return {
    ...schema,
    ...(isSchema(items) ? { items: withProperties(items) } : {}),
    ...(isSchema(additionalProperties)
      ? { additionalProperties: withProperties(additionalProperties) }
      : {}),
    ...(isSchema(properties)
      ? {
          properties: Object.fromEntries(
            Object.entries(properties).map(([name, one]) => [
              name,
              isSchema(one) ? withProperties(one) : one,
            ]),
          ),
        }
      : isObject && properties === undefined
        ? { properties: {} }
        : {}),
  };
}

const isSchema = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** What of it is for the tutor. */
export const manifestOf = ({
  id,
  name,
  instructions,
  tools,
  drawing,
  items,
  aids,
}: PluginJson): PluginManifest => ({
  id,
  name: name.en,
  ...(instructions ? { instructions } : {}),
  ...(drawing ? { drawing } : {}),
  readable: Object.keys(items).filter((kind) => items[kind]!.readable),
  aboutItems: Object.fromEntries(
    Object.entries(items).flatMap(([kind, { plural, instructions: text }]) =>
      text ? [[kind, { plural: plural.en, instructions: text }]] : [],
    ),
  ),
  severalReplies: Object.keys(aids)
    .filter((name) => aids[name]!.next.takesReplies)
    .map((name) => `${id}/${name}`),
  tools: tools.map(({ name: toolName, description, input, answerMaxChars, next }) => ({
    name: toolName,
    description,
    jsonSchema: withProperties(input),
    ...(answerMaxChars ? { answerMaxChars } : {}),
    ...(next.onlyWithItems ? { onlyWithItems: true } : {}),
    ...(next.onlyAtWork ? { onlyAtWork: true } : {}),
  })),
});
