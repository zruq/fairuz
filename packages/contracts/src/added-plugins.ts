import { z } from 'zod';
import { GivenFileIdSchema } from './given-files.ts';
import { PluginIdSchema, PluginItemKindSchema } from './plugin-items.ts';
import { PluginJsonSchema } from './plugin-json.ts';
import { ServerMessageSchema } from './server-messages.ts';

/**
 * Plugins from outside: folders in the data directory, which the server owns. It reads
 * `plugin.json`, makes the JavaScript, and says which of them the window may load. It never runs any
 * of their code.
 */

/** Where the window gets the files of added plugins: `fairuz-plugin://<id>/<file>`. */
export const PLUGIN_SCHEME = 'fairuz-plugin';

/** What their code can import that is not in their folder. The window has it. */
export const GIVEN_TO_PLUGINS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'fairuz',
  'fairuz/next',
  'fairuz/app',
] as const;

export const AddedPluginSchema = z.object({
  /** The name of its folder, which is the id of a plugin that can be used. */
  id: z.string().min(1),
  /** As it was read last. Null when it never could be. */
  json: PluginJsonSchema.nullable(),
  /** The source of the icons and the picture that `json` names, by their files. */
  icons: z.record(z.string(), z.string()),
  /** Tells what is in its folder now from what was there before. Null while there is none. */
  files: z.string().nullable(),
  /** False once its folder is gone and only what it saved is left. */
  isThere: z.boolean(),
  /** What the learner wants. It runs if there is no `problem` either. */
  isOn: z.boolean(),
  /** Whether the learner said yes to it as it is now, or lets its files change. */
  isAgreed: z.boolean(),
  /** It waits for their first yes, as does one that took the place of another. */
  isNew: z.boolean(),
  /**
   * They had it on, and it is off because its files are others than the ones they said yes to:
   * `new` until they were told, for each change.
   */
  offByChange: z.enum(['new', 'told']).nullable(),
  /**
   * They let its files change, as whoever writes it needs: it stays on whatever is in it, and nobody is
   * asked about it again.
   */
  isOwn: z.boolean(),
  /** Its files are others by now than the ones the window has. */
  isChanged: z.boolean(),
  /** Why it can't be used, or did not load. */
  problem: ServerMessageSchema.nullable(),
  /** How many items it has saved, by their kinds. */
  saved: z.array(z.object({ kind: PluginItemKindSchema, count: z.number().int().positive() })),
});
export type AddedPlugin = z.infer<typeof AddedPluginSchema>;

export const PluginsListResultSchema = z.object({
  plugins: z.array(AddedPluginSchema),
  /** None of them runs until Fairuz starts again, whatever is on. */
  isPaused: z.boolean(),
  /** The ones that come with Fairuz and have saved something, also in a note. */
  oursWithItems: z.array(PluginIdSchema),
});
export type PluginsListResult = z.infer<typeof PluginsListResultSchema>;

/** The window is about to load the added plugins. */
export const StartPluginsInputSchema = z.object({
  /** Whether they run until Fairuz starts again. Left out, that stays as it is. */
  withAdded: z.boolean().optional(),
});
export type StartPluginsInput = z.infer<typeof StartPluginsInputSchema>;

export const StartPluginsResultSchema = z.object({
  plugins: z.array(AddedPluginSchema),
  /** The ones whose code is to be loaded. */
  running: z.array(PluginIdSchema),
  /**
   * Fairuz was not closed properly while some of them ran. Nothing is loaded before the learner said
   * whether to start with them again.
   */
  mustAsk: z.boolean(),
  /** As in the list. */
  isPaused: z.boolean(),
});
export type StartPluginsResult = z.infer<typeof StartPluginsResultSchema>;

/** Whether the files of one can change without a question. Only for one that they said yes to. */
export const AllowPluginChangesInputSchema = z.object({
  id: PluginIdSchema,
  isAllowed: z.boolean(),
});
export type AllowPluginChangesInput = z.infer<typeof AllowPluginChangesInputSchema>;

export const TurnOnPluginInputSchema = z.object({
  id: PluginIdSchema,
  /** What was in its folder when they were asked. */
  files: z.string().min(1),
});
export type TurnOnPluginInput = z.infer<typeof TurnOnPluginInputSchema>;

/** The learner has read that these are off because their files changed. */
export const PluginsToldInputSchema = z.object({ plugins: z.array(TurnOnPluginInputSchema) });
export type PluginsToldInput = z.infer<typeof PluginsToldInputSchema>;

/** The most of one error that is written down. */
export const PLUGIN_ERROR_MAX_CHARS = 8_000;

export const PluginFailedInputSchema = z.object({
  id: PluginIdSchema,
  text: z.string().max(PLUGIN_ERROR_MAX_CHARS),
  /** Its code did not load, so nothing of it is there. */
  isLoading: z.boolean().default(false),
});
export type PluginFailedInput = z.input<typeof PluginFailedInputSchema>;

/** Who made a plugin and which one it is, to compare two. */
const PluginNameplateSchema = PluginJsonSchema.pick({ name: true, author: true }).extend({
  /** Null for one whose `plugin.json` was never readable. */
  version: z.string().min(1).nullable(),
});
export type PluginNameplate = z.infer<typeof PluginNameplateSchema>;

/** A file with a plugin in it. Nothing is added yet. */
export const OpenPluginFileInputSchema = z.object({ fileId: GivenFileIdSchema });
export const OpenedPluginFileSchema = z.object({
  /** For `plugins.add`. */
  token: z.string().min(1),
  id: PluginIdSchema,
  plugin: PluginNameplateSchema,
  /** As in `AddedPlugin`, and the same once it is added. */
  files: z.string().min(1),
  /** The one with the same id that is there. */
  replaces: PluginNameplateSchema.nullable(),
});
export type OpenedPluginFile = z.infer<typeof OpenedPluginFileSchema>;

export const RemovePluginInputSchema = z.object({
  id: z.string().min(1),
  /** Deletes what it saved as well. */
  withItems: z.boolean(),
});
export type RemovePluginInput = z.infer<typeof RemovePluginInputSchema>;

// --- Between the desktop shell and the server ---

/** What the shell knows of the window, and a plugin that breaks the page can't keep from it. */
export const WindowNewsSchema = z.object({
  kind: z.literal('plugins.window'),
  /** `closed`, or about to open once more `without` the added plugins. */
  news: z.enum(['closed', 'without']),
});
export type WindowNews = z.infer<typeof WindowNewsSchema>;

/**
 * Whether Fairuz runs without the added plugins until it starts again. The server says it whenever
 * that changes, and the shell tells the next one, should this one stop.
 */
export const PluginsPausedSchema = z.object({
  kind: z.literal('plugins.paused'),
  isPaused: z.boolean(),
});
export type PluginsPaused = z.infer<typeof PluginsPausedSchema>;

/** The window asks for a file of a plugin. The shell only passes that on. */
export const PluginFileRequestSchema = z.object({
  kind: z.literal('plugin_file.request'),
  id: z.string().min(1),
  url: z.string().min(1),
});
export type PluginFileRequest = z.infer<typeof PluginFileRequestSchema>;

export const PluginFileReplySchema = z.object({
  kind: z.literal('plugin_file.reply'),
  id: z.string().min(1),
  /** Null when there is no such file, or nobody may have it. */
  file: z
    .union([
      z.object({ script: z.string() }),
      /** One that goes as it is. */
      z.object({ path: z.string().min(1) }),
    ])
    .nullable(),
});
export type PluginFileReply = z.infer<typeof PluginFileReplySchema>;

/** Moves a folder of the data directory to the trash of the system. */
export const TrashRequestSchema = z.object({
  kind: z.literal('trash.request'),
  id: z.string().min(1),
  path: z.string().min(1),
});
export type TrashRequest = z.infer<typeof TrashRequestSchema>;

export const TrashReplySchema = z.object({
  kind: z.literal('trash.reply'),
  id: z.string().min(1),
  isDone: z.boolean(),
});
export type TrashReply = z.infer<typeof TrashReplySchema>;
