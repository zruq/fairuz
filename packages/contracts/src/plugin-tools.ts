import { z } from 'zod';
import { NotePageTitleSchema } from './note-pages.ts';
import {
  LaterWorkSchema,
  PluginItemContentSchema,
  PluginItemKindSchema,
  PluginItemSchema,
  PluginItemTitleSchema,
} from './plugin-items.ts';
import type { ToolJsonDefinition } from './tools.ts';

/**
 * What a plugin gives the tutor, as plain data: the server lists its tools and says how to use
 * them without asking the window, where the code of a tool runs. The rules for names and inputs are
 * checked by the server, which refuses a plugin that breaks one.
 */
export interface PluginManifest {
  id: string;
  /** For the tutor, in English. The learner sees the name the plugin gives in the window. */
  name: string;
  /** A few sentences for the tutor's instructions, sent while the plugin is on. */
  instructions?: string;
  tools?: readonly PluginToolDefinition[];
  /** The kind of its items that is for drawing by hand. */
  drawing?: string;
  /** The kinds whose Markdown is a text for people as well, which search looks through. */
  readable?: readonly string[];
  /** By kind: what the tutor does with those that a project has, sent where there are any. */
  aboutItems?: Readonly<Record<string, { plural: string; instructions: string }>>;
  /** By kind: how the tutor works on a part of one with the learner, step by step. */
  workRecipes?: Readonly<Record<string, string>>;
  /** Those of its study aids that make something over several replies, by their ids. */
  severalReplies?: readonly string[];
}

/** Its name starts with the plugin's id and is saved in every chat, so it never changes. */
export interface PluginToolDefinition extends ToolJsonDefinition {
  /**
   * For a tool that answers with more than `PLUGIN_TOOL_TEXT_CHARS`, such as the source of
   * something the tutor is to change. Up to `PLUGIN_TOOL_TEXT_MAX_CHARS`.
   */
  answerMaxChars?: number;
  /** Not offered while the project has none of the plugin's items. */
  onlyWithItems?: boolean;
  /** Only in a chat that works on a part of one of the plugin's items. */
  onlyAtWork?: boolean;
}

// --- One use of a tool ---
//
// The server asks the window with an event, and the window answers with `pluginTools.finish`. In
// between it can save one item, under the name of the call: the server takes that save only while the
// call is still wanted, so that a call changes something once or not at all.

/** What the tutor gets of the answer of a tool, unless that asks for more. */
export const PLUGIN_TOOL_TEXT_CHARS = 8_000;
export const PLUGIN_TOOL_TEXT_MAX_CHARS = 100_000;
export const PLUGIN_TOOL_CAPTION_MAX_CHARS = 120;

const CallIdSchema = z.string().min(1);

export const PluginToolCallSchema = z.object({
  callId: CallIdSchema,
  projectId: z.string().min(1),
  toolName: z.string().min(1),
  /** The same for all calls of one reply. */
  replyId: z.string().min(1),
  /** As the tutor sent it. The plugin checks it. */
  input: z.unknown(),
  /** What the chat works on, where that is a part of one of the plugin's own items. */
  work: z
    .object({
      itemId: z.string().min(1),
      partId: z.string().min(1),
      /** The step they are at. Null until the tutor has laid them out, and once it is done. */
      stepId: z.string().min(1).nullable(),
    })
    .nullable()
    .default(null),
});
export type PluginToolCall = z.infer<typeof PluginToolCallSchema>;

/**
 * For what the learner did between two changes of one reply, once the server asked: how the item was
 * before that reply, with this in it. `as_it_was` where the plugin can't put it there.
 */
const BeforeReplySchema = z.union([z.literal('as_it_was'), PluginItemContentSchema]);

/** Where what a tool made goes: into an item that is there, or a new one. */
export const PluginToolTargetSchema = z.discriminatedUnion('to', [
  z.object({
    to: z.literal('item'),
    itemId: z.string().min(1),
    /** What the tool takes it for. */
    kind: PluginItemKindSchema,
    /** What the learner did in it that the server does not have yet. */
    learner: PluginItemContentSchema.optional(),
    before: BeforeReplySchema.optional(),
  }),
  z.object({
    to: z.literal('new_item'),
    kind: PluginItemKindSchema,
    title: PluginItemTitleSchema,
    numbered: z.boolean().default(false),
  }),
  z.object({
    /** What the plugin keeps for itself. */
    to: z.literal('own_data'),
    before: BeforeReplySchema.optional(),
  }),
  z.object({
    /** A new item in a note. Its place in it waits until the note is open. */
    to: z.literal('note'),
    kind: PluginItemKindSchema,
    /** The note, or the name of one, which is made when there is none. */
    note: z.union([
      z.object({ notePageId: z.string().min(1) }),
      z.object({ noteTitle: NotePageTitleSchema }),
    ]),
    title: PluginItemTitleSchema,
    caption: z.string().trim().max(PLUGIN_TOOL_CAPTION_MAX_CHARS).default(''),
  }),
]);
export type PluginToolTarget = z.input<typeof PluginToolTargetSchema>;

export const SavePluginToolInputSchema = z.object({
  callId: CallIdSchema,
  target: PluginToolTargetSchema,
  content: PluginItemContentSchema,
});
export type SavePluginToolInput = z.input<typeof SavePluginToolInputSchema>;

/** With `later`, nothing of the tool's is saved yet: it needs `before` first. */
export const PluginToolSavedSchema = z.union([
  z.object({ later: LaterWorkSchema }),
  z.object({ later: z.null(), item: PluginItemSchema }),
]);
export type PluginToolSaved = z.infer<typeof PluginToolSavedSchema>;

export const FinishPluginToolInputSchema = z.object({
  callId: CallIdSchema,
  answer: z.discriminatedUnion('ok', [
    z.object({
      ok: z.literal(true),
      text: z.string().max(PLUGIN_TOOL_TEXT_MAX_CHARS),
      /** There was more than the window may send. */
      isCut: z.boolean().default(false),
      /** A picture that goes to the tutor with the text, of what was changed or of anything else. */
      imageDrawingId: z.string().min(1).nullable().default(null),
      /** Why there is none, where there should be one. */
      pictureProblem: z.string().max(PLUGIN_TOOL_TEXT_CHARS).optional(),
    }),
    z.object({ ok: z.literal(false), error: z.string().max(PLUGIN_TOOL_TEXT_CHARS) }),
  ]),
});
export type FinishPluginToolInput = z.input<typeof FinishPluginToolInputSchema>;
export type PluginToolAnswer = z.output<typeof FinishPluginToolInputSchema>['answer'];
