import { ShowPageInputSchema, TryPageInputSchema } from './interactive.ts';
import { z } from 'zod';
import { DaySchema } from './days.ts';
import {
  ArtifactSchema,
  AssessmentRunSchema,
  AssessmentRunSummarySchema,
  AttemptSchema,
  RUN_ANSWER_MAX_CHARS,
  RunAnswerSchema,
  RunSketchesSchema,
  DrawingSchema,
  GlobalProfileSchema,
  NonThreadPrimitiveSchema,
  PdfManifestSchema,
  PROFILE_MAX_CHARS,
  SaveArtifactInputSchema,
  SaveDrawingInputSchema,
  SkillDefinitionSchema,
  UpdateArtifactInputSchema,
} from './artifacts.ts';
import {
  CreateCropInputSchema,
  CreateProjectInputSchema,
  CreateThreadInputSchema,
  CropSchema,
  DiscardUploadsInputSchema,
  ImportImagesInputSchema,
  ImportWebPageInputSchema,
  ImportResourceInputSchema,
  AnswerRefSchema,
  MergedTopicSchema,
  QuizRefSchema,
  RememberedInSchema,
  ProjectContentsSchema,
  ProjectSchema,
  ResourceContentsSchema,
  ResourceSchema,
  StepTargetSchema,
  ThreadMessageSchema,
  ThreadSchema,
} from './domain.ts';
import { BackupAboutSchema, BackupStateSchema, SetAsideSchema } from './backup.ts';
import { GivenFileIdSchema } from './given-files.ts';
import { OfficeStateSchema } from './office.ts';
import { TopicRecordSchema, TopicSchema } from './topics.ts';
import { AttachmentRefSchema } from './mentions.ts';
import { FoundInTextSchema, ReadingTextSchema } from './reading-text.ts';
import { SpotSchema } from './spots.ts';
import { MAX_PASSAGES_CHECKED, TutorMarkInputSchema } from './tutor-marks.ts';
import { GuidedMoveSchema, GuidedReadingSchema } from './guided-reading.ts';
import { InkChangeSchema, InkStrokeSchema, InkWindowSchema } from './ink.ts';
import { DrawingStateSchema, TutorDrawingSchema } from './tutor-drawings.ts';
import { MISTAKE_WORDS_MAX_CHARS, MistakeSchema, UpdateMistakeInputSchema } from './mistake.ts';
import {
  CaptureKindSchema,
  PictureNumberSchema,
  MAX_TOPIC_NAMES,
  ThreadScopeSchema,
  TopicNameSchema,
} from './primitives.ts';
import { MarkedTextSchema } from './marked-text.ts';
import { ProjectOverviewSchema } from './overview.ts';
import { RecentItemSchema, SEARCH_QUERY_MAX_CHARS } from './search.ts';
import {
  AcceptedSetupSchema,
  FILE_ABOUT_MAX_CHARS,
  FILE_TITLE_MAX_CHARS,
  ProjectNameSchema,
  ProjectPurposeSchema,
  ProjectTutorNoteSchema,
  SetupChangesSchema,
} from './project-setup.ts';
import {
  READ_PAGES_PER_CALL,
  ReadPageSchema,
  MAX_PAGE_TEXTS,
  PageTextSchema,
} from './read-pages.ts';
import { ReactionSchema } from './reactions.ts';
import { ServerMessageSchema } from './server-messages.ts';
import {
  AiChoiceSchema,
  AnsweringSchema,
  PermissionDecisionInputSchema,
  ProviderDescriptorSchema,
  ProviderEventSchema,
  ProviderIdSchema,
  ModelEffortSchema,
  ProviderModelOptionSchema,
  ProviderSetupStateSchema,
  SetupProviderIdSchema,
} from './provider.ts';
import { PythonSandboxResultSchema } from './tools.ts';
import {
  TakenQuizSchema,
  WorkPartsSchema,
  WorkPlaceInWindowSchema,
  WorkRefSchema,
} from './work.ts';
import { MAX_MARKS_PER_CHANGE } from './tutor-marks.ts';
import {
  ApplyNoteAdditionsInputSchema,
  CreateNotePageInputSchema,
  EnsureNotePageForCropInputSchema,
  NoteAdditionSchema,
  NotePageSchema,
  SettleNoteChangesInputSchema,
  UpdateNotePageInputSchema,
} from './note-pages.ts';
import {
  AnswerSketchSchema,
  ClaimPluginItemInputSchema,
  CopyPluginItemInputSchema,
  CreatePluginItemInNoteInputSchema,
  CreatePluginItemInputSchema,
  DiscardPluginItemInputSchema,
  SaveOwnDataInputSchema,
  SetTutorChangeInputSchema,
  UpdatePluginItemInputSchema,
  PluginIdSchema,
  PluginItemsOfInputSchema,
  PluginSwitchesSchema,
} from './plugin-items.ts';
import {
  FinishPluginToolInputSchema,
  PluginToolCallSchema,
  SavePluginToolInputSchema,
} from './plugin-tools.ts';
import {
  OpenPluginFileInputSchema,
  PluginFailedInputSchema,
  RemovePluginInputSchema,
  AllowPluginChangesInputSchema,
  StartPluginsInputSchema,
  PluginsToldInputSchema,
  TurnOnPluginInputSchema,
} from './added-plugins.ts';
import {
  AskTutorInputSchema,
  PLUGIN_REPORTS_PER_MESSAGE,
  hasResult,
  PluginReportSchema,
} from './plugin-tutor.ts';

export const ThemePreferenceSchema = z.enum(['system', 'light', 'dark']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

/** Interface languages with a translation catalog. Model output is content and never translated. */
export const UiLocaleSchema = z.enum(['en', 'fr', 'ar']);
export type UiLocale = z.infer<typeof UiLocaleSchema>;

/** `system` follows the OS language list, falling back to English. */
export const UiLocalePreferenceSchema = z.union([z.literal('system'), UiLocaleSchema]);
export type UiLocalePreference = z.infer<typeof UiLocalePreferenceSchema>;

/** The languages spelling is checked in. None turns it off; null is the ones of the computer. */
export const SpellingSchema = z
  .array(z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z]{2,8})?$/))
  .nullable();
export type Spelling = z.infer<typeof SpellingSchema>;

/** From the shell: what can be chosen, and what is checked until something is. */
export interface SpellingLanguages {
  offered: string[];
  usual: string[];
}

export const PreferredModelsSchema = z.partialRecord(ProviderIdSchema, z.string().trim().min(1));
export type PreferredModels = z.infer<typeof PreferredModelsSchema>;

/** The effort chosen with each provider's preferred model; absent means the provider's default. */
export const PreferredEffortsSchema = z.partialRecord(ProviderIdSchema, ModelEffortSchema);
export type PreferredEfforts = z.infer<typeof PreferredEffortsSchema>;

/** A model starred in the picker. `modelId` leaves out an effort that is part of the model's ID. */
export const FavoriteModelSchema = z.object({
  providerId: ProviderIdSchema,
  modelId: z.string().trim().min(1),
});
export type FavoriteModel = z.infer<typeof FavoriteModelSchema>;

/**
 * How far the learner is with their first steps: `new` until their first project is open,
 * `reader_tip` until they have marked something in the reader or closed its tip.
 */
export const OnboardingSchema = z.enum(['new', 'reader_tip', 'done']);
export type Onboarding = z.infer<typeof OnboardingSchema>;

export const AppSettingsSchema = z.object({
  preferredProviderId: ProviderIdSchema.nullable().default(null),
  preferredModels: PreferredModelsSchema.default({}),
  preferredEfforts: PreferredEffortsSchema.default({}),
  favoriteModels: z.array(FavoriteModelSchema).default([]),
  theme: ThemePreferenceSchema.default('system'),
  locale: UiLocalePreferenceSchema.default('system'),
  spelling: SpellingSchema.default(null),
  onboarding: OnboardingSchema.default('new'),
  plugins: PluginSwitchesSchema.default({}),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const UpdateAppSettingsInputSchema = z.object({
  preferredProviderId: ProviderIdSchema.nullable().optional(),
  preferredModels: z
    .partialRecord(ProviderIdSchema, z.string().trim().min(1).nullable())
    .optional(),
  /** Changing a provider's model without naming an effort here clears that provider's effort. */
  preferredEfforts: z.partialRecord(ProviderIdSchema, ModelEffortSchema.nullable()).optional(),
  favoriteModels: z.array(FavoriteModelSchema).max(200).optional(),
  theme: ThemePreferenceSchema.optional(),
  locale: UiLocalePreferenceSchema.optional(),
  spelling: SpellingSchema.optional(),
  onboarding: OnboardingSchema.optional(),
  /** Only those that change. */
  plugins: PluginSwitchesSchema.optional(),
});
export type UpdateAppSettingsInput = z.infer<typeof UpdateAppSettingsInputSchema>;

export const AppSettingsResultSchema = z.object({
  settings: AppSettingsSchema,
});
export type AppSettingsResult = z.infer<typeof AppSettingsResultSchema>;

export const ActiveViewSelectionSchema = z.object({
  captureKind: CaptureKindSchema,
  spot: SpotSchema.optional(),
  /** Which picture of the page it is, in a file with a text of its own. The server says so. */
  picture: PictureNumberSchema.optional(),
  extractedText: z.string().max(2000).optional(),
  /** Its text alone would lose something (a formula, a table). */
  needsPicture: z.boolean().optional(),
});
export type ActiveViewSelection = z.infer<typeof ActiveViewSelectionSchema>;

/** The page open next to what they work in. */
const PageInViewSchema = z.object({
  resourceId: z.string().min(1),
  pageNum: z.number().int().positive(),
});

/** It was looked at last, and the chat is in front of it now. */
const isCovered = z.boolean().optional();

export const ActiveViewContextSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('pdf'),
    resourceId: z.string().min(1),
    pageNum: z.number().int().positive(),
    selection: ActiveViewSelectionSchema.optional(),
    isCovered,
  }),
  z.object({
    kind: z.literal('artifact'),
    artifactId: z.string().min(1),
    isCovered,
  }),
  z.object({
    kind: z.literal('note'),
    notePageId: z.string().min(1),
    beside: PageInViewSchema.optional(),
    isCovered,
  }),
  z.object({
    kind: z.literal('plugin_item'),
    itemId: z.string().min(1),
    beside: PageInViewSchema.optional(),
    isCovered,
  }),
]);
export type ActiveViewContext = z.infer<typeof ActiveViewContextSchema>;

/** One question of one sitting. */
const SketchPlaceSchema = z.object({
  runId: z.string().min(1),
  itemId: z.string().min(1),
  sketchId: z.string().regex(/^[\w-]{1,64}$/),
});

export const RpcRequestSchema = z.discriminatedUnion('method', [
  z.object({
    id: z.string().min(1),
    method: z.literal('health.ping'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    /** What restarting Fairuz now would interrupt. */
    method: z.literal('health.activity'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.list'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.create'),
    params: CreateProjectInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.get'),
    params: z.object({
      projectId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.markOpened'),
    params: z.object({
      projectId: z.string().min(1),
    }),
  }),
  z.object({
    /** What is left out stays as it is. */
    id: z.string().min(1),
    method: z.literal('projects.update'),
    params: z.object({
      projectId: z.string().min(1),
      name: ProjectNameSchema.optional(),
      purpose: ProjectPurposeSchema.optional(),
      tutorNote: ProjectTutorNoteSchema.optional(),
      /**
       * What these texts said where the change began. Refused with `project_text_changed` when one
       * says something else by now, since the tutor writes there too.
       */
      basedOn: z.object({ purpose: z.string(), tutorNote: z.string() }).partial().optional(),
    }),
  }),
  z.object({
    /** Starts the chat in which the tutor sets the project up. It speaks first. */
    id: z.string().min(1),
    method: z.literal('projects.startSetup'),
    params: z.object({
      projectId: z.string().min(1),
      ...AnsweringSchema.shape,
      /** Files that are still being added, by name. */
      filesToCome: z.array(z.string().trim().min(1)).default([]),
    }),
  }),
  z.object({
    /**
     * Files came in after the tutor proposed a setup: it looks at what they change. Nothing happens
     * when it knows of all of them.
     */
    id: z.string().min(1),
    method: z.literal('projects.reviewSetup'),
    params: z.object({
      threadId: z.string().min(1),
      /** The reply with the proposal the changes are to. Another can have replaced it by now. */
      replyId: z.string().min(1),
      ...AnsweringSchema.shape,
      changes: SetupChangesSchema.nullable().default(null),
    }),
  }),
  z.object({
    /** Saves the setup the learner accepted, all of it or nothing. */
    id: z.string().min(1),
    method: z.literal('projects.acceptSetup'),
    params: AcceptedSetupSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.contents'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  /** For the project's own page. */
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.overview'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    /** Stops what is running in the project, then deletes it with everything in it. */
    id: z.string().min(1),
    method: z.literal('projects.delete'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.list'),
    params: z.object({
      projectId: z.string().min(1),
    }),
  }),
  z.object({
    /** Where a file is already, in any project: the same one, byte for byte. */
    id: z.string().min(1),
    method: z.literal('resources.sameAs'),
    params: z.object({ fileId: GivenFileIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.rename'),
    params: z.object({
      resourceId: z.string().min(1),
      title: z.string().trim().min(1).max(FILE_TITLE_MAX_CHARS),
    }),
  }),
  z.object({
    /** What the learner leaves there is theirs: the tutor adds to it and never changes it. */
    id: z.string().min(1),
    method: z.literal('resources.setAbout'),
    params: z.object({
      resourceId: z.string().min(1),
      about: z.string().trim().max(FILE_ABOUT_MAX_CHARS),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.contents'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    /** Takes a file out of its project with its highlights and their notes. Chats stay. */
    id: z.string().min(1),
    method: z.literal('resources.delete'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.import'),
    params: ImportResourceInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.importImages'),
    params: ImportImagesInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.importWebPage'),
    params: ImportWebPageInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('uploads.discard'),
    params: DiscardUploadsInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('office.status'),
    params: z.object({}).default({}),
  }),
  z.object({
    /** Answers when it is ready, or with what went wrong; `office.updated` says how far it is. */
    id: z.string().min(1),
    method: z.literal('office.setUp'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('office.stopSetup'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('office.remove'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('backup.state'),
    params: z.object({}).default({}),
  }),
  z.object({
    /** Answers at once, as `backup.restore` and `backup.goBack` do; `backup.updated` says how it goes. */
    id: z.string().min(1),
    method: z.literal('backup.save'),
    /** The place that was chosen for it. */
    params: z.object({ fileId: GivenFileIdSchema }),
  }),
  z.object({
    /** What a file says of itself, before it takes the place of everything. */
    id: z.string().min(1),
    method: z.literal('backup.look'),
    params: z.object({ fileId: GivenFileIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('backup.restore'),
    params: z.object({ fileId: GivenFileIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.enum(['backup.goBack', 'backup.deleteSetAside']),
    params: z.object({ id: SetAsideSchema.shape.id }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('backup.stop'),
    params: z.object({}).default({}),
  }),
  z.object({
    /** The reader shows this page: kept so the tutor can say where the learner left off. */
    id: z.string().min(1),
    method: z.literal('resources.recordView'),
    params: z.object({
      resourceId: z.string().min(1),
      pageNum: z.number().int().positive(),
    }),
  }),
  z.object({
    /** The learner spent this long with a page, as a part of today's time with it. */
    id: z.string().min(1),
    method: z.literal('resources.recordReading'),
    params: z.object({
      resourceId: z.string().min(1),
      pageNum: z.number().int().positive(),
      seconds: z.number().int().positive().max(3600),
    }),
  }),
  z.object({
    /** Which pages were open long enough to be counted. */
    id: z.string().min(1),
    method: z.literal('resources.openedPages'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.pageLabels'),
    params: z.object({
      resourceId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.findPassage'),
    params: z.object({
      resourceId: z.string().min(1),
      mark: TutorMarkInputSchema,
      /** Words that are there several times mean the first of those places, and not none. */
      takesFirst: z.boolean().default(false),
    }),
  }),
  z.object({
    /** Whether passages are where a plugin's tool was told they are. */
    id: z.string().min(1),
    method: z.literal('resources.checkPassages'),
    params: z.object({
      resourceId: z.string().min(1),
      marks: z.array(TutorMarkInputSchema).max(MAX_PASSAGES_CHECKED),
    }),
  }),
  z.object({
    /** The text of pages, for a plugin. It never has a page read for that. */
    id: z.string().min(1),
    method: z.literal('resources.pageTexts'),
    params: z.object({
      resourceId: z.string().min(1),
      pageNums: z.array(z.number().int().positive()).max(MAX_PAGE_TEXTS),
    }),
  }),
  z.object({
    /** The file's own text, for one that has any. */
    id: z.string().min(1),
    method: z.literal('resources.readingText'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    /** “Find in this file”, in that text. */
    id: z.string().min(1),
    method: z.literal('resources.findInText'),
    params: z.object({ resourceId: z.string().min(1), query: z.string().max(500) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.findMatches'),
    params: z.object({
      resourceId: z.string().min(1),
      pageNum: z.number().int().positive(),
      query: z.string().min(1).max(SEARCH_QUERY_MAX_CHARS),
    }),
  }),
  /** Which pages were read from their picture, and what is on some of them. */
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.readPages'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.readPageWords'),
    params: z.object({
      resourceId: z.string().min(1),
      pageNums: z.array(z.number().int().positive()).max(READ_PAGES_PER_CALL),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('search.project'),
    params: z.object({
      projectId: z.string().min(1),
      query: z.string().min(1).max(SEARCH_QUERY_MAX_CHARS),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('search.pages'),
    params: z.object({
      projectId: z.string().min(1),
      resourceId: z.string().min(1),
      query: z.string().min(1).max(SEARCH_QUERY_MAX_CHARS),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('search.recent'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('crops.list'),
    params: z.object({
      projectId: z.string().min(1),
      resourceId: z.string().min(1).optional(),
      threadId: z.string().min(1).optional(),
      pageNum: z.number().int().positive().optional(),
    }),
  }),
  /** The sentences that the highlights of a project stand in. */
  z.object({
    id: z.string().min(1),
    method: z.literal('crops.sentences'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('crops.create'),
    params: CreateCropInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('crops.attachToThread'),
    params: z.object({
      cropId: z.string().min(1),
      threadId: z.string().min(1),
      /** Its text alone would lose something, so a picture of it goes along. */
      attachPng: z.boolean().optional(),
      /** What was chosen for one that is put back, whatever its text needs. */
      picture: z.boolean().optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** Sends a passage waiting in a chat with or without a picture of itself. */
    method: z.literal('crops.setPicture'),
    params: z.object({
      cropId: z.string().min(1),
      threadId: z.string().min(1),
      picture: z.boolean(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('crops.detachFromThread'),
    params: z.object({
      cropId: z.string().min(1),
      threadId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** Removes a highlight. */
    method: z.literal('crops.delete'),
    params: z.object({
      cropId: z.string().min(1),
      keepNote: z.boolean().optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** What was drawn on the pages of a file. */
    method: z.literal('ink.list'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('ink.change'),
    params: InkChangeSchema.extend({ resourceId: z.string().min(1), from: InkWindowSchema }),
  }),
  z.object({
    id: z.string().min(1),
    /** What the tutor drew on the pages of a file, also what is not to be seen now. */
    method: z.literal('tutorDrawings.list'),
    params: z.object({ resourceId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('tutorDrawings.change'),
    params: z.object({
      drawingIds: z.array(z.string().min(1)).min(1).max(1000),
      to: DrawingStateSchema,
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** What becomes of marks the tutor made in one file, and of passages asked about. */
    method: z.literal('crops.changeMarks'),
    params: z.object({
      cropIds: z.array(z.string().min(1)).min(1).max(MAX_MARKS_PER_CHANGE),
      /** `mark` puts the tutor's back; `highlight` makes highlights of either. */
      to: z.enum(['removed', 'mark', 'highlight']),
    }),
  }),
  /** Gives a page of the tutor's an address for its frame. */
  z.object({
    id: z.string().min(1),
    method: z.literal('interactive.show'),
    params: ShowPageInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('interactive.try'),
    params: TryPageInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('interactive.stopTrying'),
    params: z.object({ tryId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.ofPlugin'),
    params: PluginItemsOfInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.ownData'),
    params: z.object({ pluginId: PluginIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.saveOwnData'),
    params: SaveOwnDataInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.create'),
    params: CreatePluginItemInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.createInNote'),
    params: CreatePluginItemInNoteInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.claimInNote'),
    params: ClaimPluginItemInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.copy'),
    params: CopyPluginItemInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.get'),
    params: z.object({ itemId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.update'),
    params: UpdatePluginItemInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.setTutorChange'),
    params: SetTutorChangeInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.discard'),
    params: DiscardPluginItemInputSchema,
  }),
  /** Answers when the tutor has. */
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.ask'),
    params: AskTutorInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.stopAsking'),
    params: z.object({ askId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginItems.delete'),
    params: z.object({ itemId: z.string().min(1) }),
  }),
  z.object({
    /** The notes that items of plugins have on the pages of a project's files now. */
    id: z.string().min(1),
    method: z.literal('marginNotes.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    /** The added plugins. */
    id: z.string().min(1),
    method: z.literal('plugins.list'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.allowChanges'),
    params: AllowPluginChangesInputSchema,
  }),
  z.object({
    /** The window loads the added plugins next. */
    id: z.string().min(1),
    method: z.literal('plugins.start'),
    params: StartPluginsInputSchema,
  }),
  z.object({
    /** The window closes, with nothing left to save. */
    id: z.string().min(1),
    method: z.literal('plugins.closed'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.failed'),
    params: PluginFailedInputSchema,
  }),
  z.object({
    /** Both of these count from the next start of the window. */
    id: z.string().min(1),
    method: z.literal('plugins.turnOn'),
    params: TurnOnPluginInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.turnOff'),
    params: z.object({ id: PluginIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.told'),
    params: PluginsToldInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.open'),
    params: OpenPluginFileInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.add'),
    params: z.object({ token: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('plugins.remove'),
    params: RemovePluginInputSchema,
  }),
  z.object({
    /** Puts it in a file in `exports/`, for somebody else. */
    id: z.string().min(1),
    method: z.literal('plugins.saveAsFile'),
    params: z.object({ id: PluginIdSchema }),
  }),
  z.object({
    /** From here on, this window runs the tools of plugins. */
    id: z.string().min(1),
    method: z.literal('pluginTools.serve'),
    params: z.object({}).default({}),
  }),
  z.object({
    /** Saves what a tool made. Refused once nobody waits for the call any more. */
    id: z.string().min(1),
    method: z.literal('pluginTools.save'),
    params: SavePluginToolInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('pluginTools.finish'),
    params: FinishPluginToolInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.create'),
    /** `view` is what was open when they made it. */
    params: CreateNotePageInputSchema.extend({ view: ActiveViewContextSchema.optional() }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.get'),
    params: z.object({ notePageId: z.string().min(1) }),
  }),
  z.object({
    /** What is in the notes of a project, or in some of them, as Markdown for a plugin. */
    id: z.string().min(1),
    method: z.literal('notePages.texts'),
    params: z.object({
      projectId: z.string().min(1),
      notePageIds: z.array(z.string().min(1)).optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.update'),
    params: UpdateNotePageInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.delete'),
    params: z.object({ notePageId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    /** The tutor's Markdown additions still waiting to be inserted into this note. */
    method: z.literal('notePages.additions'),
    params: z.object({ notePageId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.applyAdditions'),
    params: ApplyNoteAdditionsInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    /** Which versions there are of a note from before the tutor changed it. */
    method: z.literal('notePages.before'),
    params: z.object({ notePageId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.beforeText'),
    params: z.object({ notePageId: z.string().min(1), id: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.settleChanges'),
    params: SettleNoteChangesInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.ensureForCrop'),
    params: EnsureNotePageForCropInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('notePages.detach'),
    params: z.object({
      notePageId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.list'),
    params: z.object({
      projectId: z.string().min(1),
      resourceId: z.string().min(1).optional(),
      pageNum: z.number().int().positive().optional(),
      scope: ThreadScopeSchema.optional(),
      search: z.string().optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.create'),
    params: CreateThreadInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.get'),
    params: z.object({
      threadId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.update'),
    params: z.object({
      threadId: z.string().min(1),
      title: z.string().trim().min(1).max(160).optional(),
      pinned: z.boolean().optional(),
      /** For this chat alone. */
      ai: AiChoiceSchema.optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.delete'),
    params: z.object({
      threadId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.sendMessage'),
    params: z
      .object({
        threadId: z.string().min(1),
        /** Empty when Fairuz brings the tutor a result and the learner wrote nothing. */
        content: z.string().trim(),
        ...AnsweringSchema.shape,
        captureIds: z.array(z.string().min(1)).default([]),
        /** Captures waiting in the chat that belong to another message: they keep waiting. */
        heldCaptureIds: z.array(z.string().min(1)).default([]),
        drawingIds: z.array(z.string().min(1)).default([]),
        activeView: ActiveViewContextSchema.optional(),
        quizRef: QuizRefSchema.optional(),
        answerRef: AnswerRefSchema.optional(),
        workRef: WorkRefSchema.optional(),
        /** What plugins say about their items. */
        reports: z.array(PluginReportSchema).max(PLUGIN_REPORTS_PER_MESSAGE).default([]),
        /** The study aid the learner started, for those that run in the chat. */
        skillId: z.string().min(1).optional(),
      })
      .refine((message) => message.content !== '' || hasResult(message), {
        path: ['content'],
        message: 'A message needs words or a result.',
      }),
  }),
  z.object({
    id: z.string().min(1),
    /** The learner's decision on a line a reply offers to remember; null takes it back. */
    method: z.literal('threads.remember'),
    params: z.object({
      threadId: z.string().min(1),
      messageId: z.string().min(1),
      answer: RememberedInSchema.nullable(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.cancelTurn'),
    params: z.object({
      threadId: z.string().min(1),
      turnId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.retryTurn'),
    params: z.object({
      threadId: z.string().min(1),
      ...AnsweringSchema.shape,
      activeView: ActiveViewContextSchema.optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.editMessage'),
    params: z.object({
      threadId: z.string().min(1),
      messageId: z.string().min(1),
      content: z.string().trim().min(1),
      ...AnsweringSchema.shape,
      activeView: ActiveViewContextSchema.optional(),
      /** The attachments it still goes out with; without this, all of them. */
      attachments: z.array(AttachmentRefSchema).optional(),
      /** Set when the edit changes the answers to the tutor's questions. */
      answerRef: AnswerRefSchema.optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('threads.regenerateReply'),
    params: z.object({
      threadId: z.string().min(1),
      messageId: z.string().min(1),
      ...AnsweringSchema.shape,
      activeView: ActiveViewContextSchema.optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('resources.getManifest'),
    params: z.object({
      resourceId: z.string().min(1),
      maxFallbackPages: z.number().int().min(1).max(5).default(3),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('artifacts.list'),
    params: z.object({
      projectId: z.string().min(1),
      primitive: NonThreadPrimitiveSchema.optional(),
      pinnedOnly: z.boolean().optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('artifacts.get'),
    params: z.object({
      artifactId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('artifacts.save'),
    params: SaveArtifactInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('artifacts.update'),
    params: UpdateArtifactInputSchema,
  }),
  /** The days that the learner keeps free, from today on: for every project. */
  z.object({
    id: z.string().min(1),
    method: z.literal('days.listFree'),
    params: z.object({ today: DaySchema.optional() }),
  }),
  /** Keeps days free, or uses them again: in every project. */
  z.object({
    id: z.string().min(1),
    method: z.literal('days.keepFree'),
    params: z.object({
      days: z.array(DaySchema),
      isFree: z.boolean(),
      /** What they are part of: then only days that nobody else wants free are used again. */
      cameWith: z.string().min(1).optional(),
      today: DaySchema.optional(),
    }),
  }),
  /** Where the learner is with what they work on with the tutor, in all projects. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.list'),
    params: z.object({}),
  }),
  /** Begins a part, goes on with it, or goes to one of its steps. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.open'),
    params: WorkRefSchema.extend({
      /** Where they are when it is left out. */
      stepId: z.string().min(1).optional(),
      /** From the beginning, though it was done. */
      again: z.boolean().default(false),
    }),
  }),
  /** The tutor speaks first in the chat of a part, when it has something to say there. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.greet'),
    params: z.object({
      threadId: z.string().min(1),
      ...AnsweringSchema.shape,
      activeView: ActiveViewContextSchema.optional(),
    }),
  }),
  /** The work of the step they are at is with the tutor. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.handIn'),
    params: z.object({ threadId: z.string().min(1) }),
  }),
  /** They were at a part this much longer, in the try that `round` says. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.recordTime'),
    params: WorkRefSchema.extend({
      round: z.number().int().min(0),
      seconds: z.number().int().positive().max(3600),
    }),
  }),
  /** They pressed Done in a part of an item of a plugin, and that is saved in the item. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.finish'),
    params: WorkRefSchema,
  }),
  /** Quizzes of parts that their plugins have still to make something of, in all projects. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.takenQuizzes'),
    /** All of them, or those of one item or one quiz. */
    params: z.object({
      itemId: z.string().min(1).optional(),
      quizId: z.string().min(1).optional(),
    }),
  }),
  /** What a plugin made of these is saved in their item. */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.countQuizzes'),
    params: z.object({
      itemId: z.string().min(1),
      quizzes: z.array(TakenQuizSchema.pick({ partId: true, runId: true, score: true })).min(1),
    }),
  }),
  /**
   * What can be worked on in an item, by its plugin as it is now: the item can be from before that had
   * any, or had others. It is no change of the item, and nothing happens when that has newer data.
   */
  z.object({
    id: z.string().min(1),
    method: z.literal('work.renewParts'),
    params: z.object({
      itemId: z.string().min(1),
      parts: WorkPartsSchema,
      basedOnUpdatedAt: z.string().min(1),
    }),
  }),
  /** What is read together with the tutor in a project. */
  z.object({
    id: z.string().min(1),
    method: z.literal('guided.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('guided.go'),
    params: z.object({
      threadId: z.string().min(1),
      /** The place they were at (`placeIn`). Someone who is further by now is not moved again. */
      from: z.string().min(1),
      move: GuidedMoveSchema,
    }),
  }),
  /** The tutor speaks at the place they are at, when it has something to say there. */
  z.object({
    id: z.string().min(1),
    method: z.literal('guided.greet'),
    params: z.object({
      threadId: z.string().min(1),
      ...AnsweringSchema.shape,
      activeView: ActiveViewContextSchema.optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('artifacts.delete'),
    params: z.object({
      artifactId: z.string().min(1),
      /** Of a quiz: also the learner's answers to it, which stay otherwise. */
      withAnswers: z.boolean().optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** The quiz's run to show: the one in progress, else the last submitted one; or `runId`. */
    method: z.literal('assessmentRuns.current'),
    params: z.object({
      projectId: z.string().min(1),
      artifactId: z.string().min(1),
      runId: z.string().min(1).optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** Starts a new sitting (discarding any unsubmitted one). `itemIds` limits it to some questions. */
    method: z.literal('assessmentRuns.start'),
    params: z.object({
      projectId: z.string().min(1),
      artifactId: z.string().min(1),
      itemIds: z.array(z.string().min(1)).min(1).optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('assessmentRuns.saveAnswers'),
    params: z.object({
      runId: z.string().min(1),
      answers: z.record(z.string(), RunAnswerSchema),
      elapsedSeconds: z.number().int().min(0).optional(),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('assessmentRuns.getSketch'),
    params: SketchPlaceSchema,
  }),
  z.object({
    id: z.string().min(1),
    /** Null when there is nothing on the canvas any more. */
    method: z.literal('assessmentRuns.saveSketch'),
    params: SketchPlaceSchema.extend({ sketch: AnswerSketchSchema.nullable() }),
  }),
  z.object({
    id: z.string().min(1),
    /** The answer has this picture of the sketch as it was saved last. */
    method: z.literal('assessmentRuns.sketchPictured'),
    params: SketchPlaceSchema.extend({ drawingId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    /** Marks choices at once; written answers are graded by the tutor in the background. */
    method: z.literal('assessmentRuns.submit'),
    params: z.object({
      runId: z.string().min(1),
      answers: z.record(z.string(), RunAnswerSchema),
      elapsedSeconds: z.number().int().min(0).optional(),
      ...AnsweringSchema.partial().shape,
    }),
  }),
  z.object({
    id: z.string().min(1),
    /**
     * Practice mode: has the tutor check one written answer before submitting. Saves the answer,
     * locks it with a pending `writtenCheck`, and grades it in the background
     * (`assessmentRun.updated` when done).
     */
    method: z.literal('assessmentRuns.checkAnswer'),
    params: z.object({
      runId: z.string().min(1),
      itemId: z.string().min(1),
      questionId: z.string().min(1).nullable().optional(),
      response: z.string().max(RUN_ANSWER_MAX_CHARS),
      ...AnsweringSchema.partial().shape,
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** Grades a written answer again (after a failure, or with another model). */
    method: z.literal('assessmentRuns.regrade'),
    params: z.object({
      attemptId: z.string().min(1),
      ...AnsweringSchema.partial().shape,
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('topics.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    /** Makes a topic another name of a second one. */
    method: z.literal('topics.merge'),
    params: MergedTopicSchema.pick({ topicId: true, intoId: true }).extend({
      projectId: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    /** Makes a name a topic of its own again, with the names that were merged into it. */
    method: z.literal('topics.separate'),
    params: MergedTopicSchema.pick({ topicId: true }).extend({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    /** What the learner did on ideas that a plugin names. */
    method: z.literal('topics.records'),
    params: z.object({
      projectId: z.string().min(1),
      names: z.array(TopicNameSchema).max(MAX_TOPIC_NAMES),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('mistakes.list'),
    params: z.object({ projectId: z.string().min(1) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('mistakes.update'),
    params: UpdateMistakeInputSchema,
  }),
  /**
   * Keeps what the learner explains in their own words, and has the tutor read it
   * (`artifact.saved` when it has). What is left to talk about goes on in a chat.
   */
  z.object({
    id: z.string().min(1),
    method: z.literal('mistakes.checkWords'),
    params: z.object({
      mistakeId: z.string().min(1),
      words: z.string().trim().min(1).max(MISTAKE_WORDS_MAX_CHARS),
      /** Reads it where no chat goes on from the page yet, and answers in the one that begins. */
      ai: AiChoiceSchema.optional(),
    }),
  }),
  /** What the learner wrote for something to know by heart. Right on a later day, they know it. */
  z.object({
    id: z.string().min(1),
    method: z.literal('mistakes.recall'),
    params: z.object({
      mistakeId: z.string().min(1),
      pointId: z.string().min(1),
      answer: z.string().trim().min(1).max(500),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('drawings.save'),
    params: SaveDrawingInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('drawings.eraseUnused'),
    /** Pictures in messages that are not sent yet: only the window knows of those. */
    params: z.object({ waiting: z.array(z.string().min(1)) }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('profile.get'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('profile.update'),
    params: z.object({
      content: z.string().max(PROFILE_MAX_CHARS),
      /** The version the edit started from; refused with `profile_changed` when it's not current. */
      baseVersion: z.string().min(1),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('skills.list'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('projects.exportMarkdown'),
    params: z.object({
      projectId: z.string().min(1),
      writeToDisk: z.boolean().default(true),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('sandbox.runPython'),
    params: z.object({
      claim: z.string().trim().min(1).max(400),
      code: z.string().min(1).max(20_000),
      timeoutMs: z.number().int().min(500).max(60_000).default(20_000),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.list'),
    /** `recheck`: the learner asked to look again, so the server re-reads their shell's PATH and asks OpenCode for its models again. */
    params: z.object({ recheck: z.boolean().default(false) }).default({ recheck: false }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.listModels'),
    params: z.object({
      providerId: ProviderIdSchema,
      forceRefresh: z.boolean().default(false),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.setupStatus'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.install'),
    params: z.object({ providerId: SetupProviderIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.signIn'),
    params: z.object({ providerId: SetupProviderIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.signOut'),
    params: z.object({ providerId: SetupProviderIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.uninstall'),
    params: z.object({ providerId: SetupProviderIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.uninstallAll'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.submitSignInCode'),
    params: z.object({
      providerId: SetupProviderIdSchema,
      code: z.string().trim().min(1).max(4096),
    }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.cancelSetup'),
    params: z.object({ providerId: SetupProviderIdSchema }),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('providers.respondPermission'),
    params: PermissionDecisionInputSchema,
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('settings.get'),
    params: z.object({}).default({}),
  }),
  z.object({
    id: z.string().min(1),
    method: z.literal('settings.update'),
    params: UpdateAppSettingsInputSchema,
  }),
]);
export type RpcRequest = z.infer<typeof RpcRequestSchema>;

/** Why a request failed. The renderer translates `code`; `details` is for developers (console). */
export const RpcErrorSchema = ServerMessageSchema.extend({
  details: z.unknown().optional(),
});
export type RpcError = z.infer<typeof RpcErrorSchema>;

export const RpcResponseSchema = z.discriminatedUnion('ok', [
  z
    .object({
      type: z.literal('response'),
      id: z.string().min(1),
      ok: z.literal(true),
      result: z.unknown(),
    })
    .strict(),
  z
    .object({
      type: z.literal('response'),
      id: z.string().min(1),
      ok: z.literal(false),
      error: RpcErrorSchema,
    })
    .strict(),
]);
export type RpcResponse = z.infer<typeof RpcResponseSchema>;

export const HealthPingResultSchema = z.object({
  status: z.literal('ok'),
  serverVersion: z.string().min(1),
  sqliteVersion: z.string().min(1),
  fts5Available: z.boolean(),
  timestamp: z.string().min(1),
});
export type HealthPingResult = z.infer<typeof HealthPingResultSchema>;

export const ProjectsListResultSchema = z.object({
  projects: z.array(ProjectSchema),
});
export type ProjectsListResult = z.infer<typeof ProjectsListResultSchema>;

export const ProjectsCreateResultSchema = z.object({
  project: ProjectSchema,
});
export type ProjectsCreateResult = z.infer<typeof ProjectsCreateResultSchema>;

export const ProjectsGetResultSchema = z.object({
  project: ProjectSchema.nullable(),
});
export type ProjectsGetResult = z.infer<typeof ProjectsGetResultSchema>;

export const ProjectsUpdateResultSchema = z.object({ project: ProjectSchema });
export type ProjectsUpdateResult = z.infer<typeof ProjectsUpdateResultSchema>;

export const ProjectsContentsResultSchema = z.object({ contents: ProjectContentsSchema });
export type ProjectsContentsResult = z.infer<typeof ProjectsContentsResultSchema>;

export const ProjectsOverviewResultSchema = z.object({ overview: ProjectOverviewSchema });
export type ProjectsOverviewResult = z.infer<typeof ProjectsOverviewResultSchema>;

export const ProjectsDeleteResultSchema = z.object({ projectId: z.string().min(1) });
export type ProjectsDeleteResult = z.infer<typeof ProjectsDeleteResultSchema>;

export const ResourceContentsResultSchema = z.object({ contents: ResourceContentsSchema });
export type ResourceContentsResult = z.infer<typeof ResourceContentsResultSchema>;

export const ResourceDeleteResultSchema = z.object({ resourceId: z.string().min(1) });
export type ResourceDeleteResult = z.infer<typeof ResourceDeleteResultSchema>;

export const ResourcesListResultSchema = z.object({
  resources: z.array(ResourceSchema),
});
export type ResourcesListResult = z.infer<typeof ResourcesListResultSchema>;

export const SameResourcesResultSchema = z.object({
  /** Of the file that was asked about. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  resources: z.array(ResourceSchema),
});
export type SameResourcesResult = z.infer<typeof SameResourcesResultSchema>;

export const ResourceMutationResultSchema = z.object({
  resource: ResourceSchema,
});
export type ResourceMutationResult = z.infer<typeof ResourceMutationResultSchema>;

/** `recorded` is false when the PDF was removed meanwhile. */
export const ResourceRecordViewResultSchema = z.object({ recorded: z.boolean() });
export type ResourceRecordViewResult = z.infer<typeof ResourceRecordViewResultSchema>;

/** Printed page numbers of a PDF (see `page-labels.ts`); empty when they match its page order. */
export const ResourcePageLabelsResultSchema = z.object({ labels: z.array(z.string()) });
export type ResourcePageLabelsResult = z.infer<typeof ResourcePageLabelsResultSchema>;

/** Where a passage or a search is on its page; empty when that is not certain. */
export const ResourceSpotsResultSchema = z.object({ spots: z.array(SpotSchema) });
export type ResourceSpotsResult = z.infer<typeof ResourceSpotsResultSchema>;

/** For each passage null when it is there, or else what is wrong, in English for the tutor. */
export const ResourceCheckPassagesResultSchema = z.object({
  problems: z.array(z.string().nullable()),
});

/** In the order they were asked for, null for a page that is not there. */
export const ResourcePageTextsResultSchema = z.object({
  pages: z.array(PageTextSchema.nullable()),
});

export const NotePageTextsResultSchema = z.object({
  notes: z.array(z.object({ id: z.string().min(1), markdown: z.string() })),
});

export const ResourceOpenedPagesResultSchema = z.object({
  pages: z.array(z.number().int().positive()),
});

export const ResourceReadPageWordsResultSchema = z.object({ pages: z.array(ReadPageSchema) });
export type ResourceReadPageWordsResult = z.infer<typeof ResourceReadPageWordsResultSchema>;

/** Null for a PDF, and for a file whose text cannot be read any more. */
export const ResourceReadingTextResultSchema = z.object({ text: ReadingTextSchema.nullable() });
export type ResourceReadingTextResult = z.infer<typeof ResourceReadingTextResultSchema>;

export const ResourceFindInTextResultSchema = FoundInTextSchema;

export const SearchRecentResultSchema = z.object({ items: z.array(RecentItemSchema) });
export type SearchRecentResult = z.infer<typeof SearchRecentResultSchema>;

export const CropsListResultSchema = z.object({
  crops: z.array(CropSchema),
});
export type CropsListResult = z.infer<typeof CropsListResultSchema>;

export const CropsSentencesResultSchema = z.object({ sentences: z.array(MarkedTextSchema) });
export type CropsSentencesResult = z.infer<typeof CropsSentencesResultSchema>;

export const CropsCreateResultSchema = z.object({
  crop: CropSchema,
  thread: ThreadSchema.nullable(),
});
export type CropsCreateResult = z.infer<typeof CropsCreateResultSchema>;

export const CropsDeleteResultSchema = z.object({
  cropId: z.string().min(1),
  /** One that a chat is about stays, as a passage that was only asked about. */
  left: CropSchema.nullable(),
  deletedNotePageId: z.string().min(1).nullable().default(null),
  detachedNotePageId: z.string().min(1).nullable().default(null),
});
export type CropsDeleteResult = z.infer<typeof CropsDeleteResultSchema>;

/**
 * A capture taken off a chat before it was sent. `crop` is null when the capture was made just
 * for that chat and nothing else used it, so it left the page too. Until the app starts again,
 * `crops.attachToThread` puts it back.
 */
export const CropsDetachResultSchema = z.object({
  cropId: z.string().min(1),
  crop: CropSchema.nullable(),
  thread: ThreadSchema.nullable(),
});
export type CropsDetachResult = z.infer<typeof CropsDetachResultSchema>;

/** The passage as that chat sends it: `imagePath` is null when no picture goes along. */
export const CropsSetPictureResultSchema = z.object({ crop: CropSchema });

/**
 * Those of the marks asked about that the file still has, as they are now: also those that had
 * become the learner's meanwhile, and so were left alone.
 */
export const CropsChangeMarksResultSchema = z.object({ crops: z.array(CropSchema) });

export const InkListResultSchema = z.object({ strokes: z.array(InkStrokeSchema) });
export type InkListResult = z.infer<typeof InkListResultSchema>;
export const InkChangeResultSchema = z.object({ saved: z.literal(true) });
export const TutorDrawingsResultSchema = z.object({ drawings: z.array(TutorDrawingSchema) });

export const ThreadsListResultSchema = z.object({
  threads: z.array(ThreadSchema),
});
export type ThreadsListResult = z.infer<typeof ThreadsListResultSchema>;

export const ThreadDetailResultSchema = z.object({
  thread: ThreadSchema,
  messages: z.array(ThreadMessageSchema),
  captures: z.array(CropSchema),
  /** Captures waiting in the composer: they go out with the chat's next message. */
  queuedCaptureIds: z.array(z.string().min(1)).default([]),
});
export type ThreadDetailResult = z.infer<typeof ThreadDetailResultSchema>;

export const ThreadMutationResultSchema = z.object({
  thread: ThreadSchema,
});
export type ThreadMutationResult = z.infer<typeof ThreadMutationResultSchema>;

export const ThreadDeleteResultSchema = z.object({
  threadId: z.string().min(1),
});
export type ThreadDeleteResult = z.infer<typeof ThreadDeleteResultSchema>;

export const ThreadSendMessageResultSchema = z.object({
  turnId: z.string().min(1),
  userMessage: ThreadMessageSchema,
});
export type ThreadSendMessageResult = z.infer<typeof ThreadSendMessageResultSchema>;

export const ThreadsRememberResultSchema = z.object({ message: ThreadMessageSchema });

export const ProjectsStartSetupResultSchema = z.object({
  turnId: z.string().min(1),
  thread: ThreadSchema,
  userMessage: ThreadMessageSchema,
});
export type ProjectsStartSetupResult = z.infer<typeof ProjectsStartSetupResultSchema>;

/** Without a turn when there was nothing new to look at. */
export const ProjectsReviewSetupResultSchema = z.object({ turnId: z.string().min(1).nullable() });
export type ProjectsReviewSetupResult = z.infer<typeof ProjectsReviewSetupResultSchema>;

export const ThreadTurnRestartResultSchema = z.object({
  turnId: z.string().min(1),
  userMessage: ThreadMessageSchema,
  detail: ThreadDetailResultSchema,
});
export type ThreadTurnRestartResult = z.infer<typeof ThreadTurnRestartResultSchema>;

export const ThreadCancelTurnResultSchema = z.object({
  cancelled: z.boolean(),
});
export type ThreadCancelTurnResult = z.infer<typeof ThreadCancelTurnResultSchema>;

export const ProvidersListResultSchema = z.object({
  providers: z.array(ProviderDescriptorSchema),
});
export type ProvidersListResult = z.infer<typeof ProvidersListResultSchema>;

export const ProviderModelsResultSchema = z.object({
  providerId: ProviderIdSchema,
  models: z.array(ProviderModelOptionSchema),
  defaultModelId: z.string().min(1).nullable().default(null),
  supportsCustomModel: z.boolean().default(false),
  /** The provider did not answer: these are only names it is known to take. */
  isStandIn: z.boolean().optional(),
});
export type ProviderModelsResult = z.infer<typeof ProviderModelsResultSchema>;

export const ProviderSetupStatusResultSchema = z.object({
  states: z.array(ProviderSetupStateSchema),
});
export type ProviderSetupStatusResult = z.infer<typeof ProviderSetupStatusResultSchema>;

export const BackupResultSchema = z.object({ state: BackupStateSchema });

/** Null for a file that is no backup. The id is a new one: each is for one use. */
export const BackupLookResultSchema = z.object({
  found: z.object({ about: BackupAboutSchema, fileId: GivenFileIdSchema }).nullable(),
});
export type FoundBackup = NonNullable<z.infer<typeof BackupLookResultSchema>['found']>;

export const OfficeResultSchema = z.object({ state: OfficeStateSchema });
export type OfficeResult = z.infer<typeof OfficeResultSchema>;

export const ProviderSetupResultSchema = z.object({
  state: ProviderSetupStateSchema,
});
export type ProviderSetupResult = z.infer<typeof ProviderSetupResultSchema>;

export const ProvidersRespondPermissionResultSchema = z.object({
  settled: z.boolean(),
});
export type ProvidersRespondPermissionResult = z.infer<
  typeof ProvidersRespondPermissionResultSchema
>;

export const ResourceManifestResultSchema = z.object({
  manifest: PdfManifestSchema,
});
export type ResourceManifestResult = z.infer<typeof ResourceManifestResultSchema>;

export const ArtifactsListResultSchema = z.object({
  artifacts: z.array(ArtifactSchema),
});
export type ArtifactsListResult = z.infer<typeof ArtifactsListResultSchema>;

export const ArtifactGetResultSchema = z.object({
  artifact: ArtifactSchema.nullable(),
});
export type ArtifactGetResult = z.infer<typeof ArtifactGetResultSchema>;

export const FreeDaysSchema = z.array(DaySchema);
export const DaysListFreeResultSchema = z.object({ freeDays: FreeDaysSchema });

export const DaysKeepFreeResultSchema = z.object({
  freeDays: FreeDaysSchema,
  /** Those that are different now: none when all was like that already, as with a second click. */
  changed: FreeDaysSchema,
});
export type DaysKeepFreeResult = z.infer<typeof DaysKeepFreeResultSchema>;

/** The part has its chat now, and the note or board its step is done in. */
export const WorkOpenResultSchema = z.object({
  place: WorkPlaceInWindowSchema,
  thread: ThreadSchema,
});
export type WorkOpenResult = z.infer<typeof WorkOpenResultSchema>;

export const GuidedListResultSchema = z.object({ readings: z.array(GuidedReadingSchema) });
export const GuidedGoResultSchema = z.object({ reading: GuidedReadingSchema });

/** The tutor was asked to speak by itself, in the chat of a plan item or of a reading. */
export const GreetResultSchema = z.object({
  /** Null when the tutor has nothing to say, and while it is busy. */
  turn: z.object({ turnId: z.string().min(1), userMessage: ThreadMessageSchema }).nullable(),
  /** The tutor still writes in that chat: to be asked for again. */
  isBusy: z.boolean(),
});
export type GreetResult = z.infer<typeof GreetResultSchema>;

export const ArtifactMutationResultSchema = z.object({
  artifact: ArtifactSchema,
});
export type ArtifactMutationResult = z.infer<typeof ArtifactMutationResultSchema>;

export const ArtifactDeleteResultSchema = z.object({
  deleted: z.boolean(),
});
export type ArtifactDeleteResult = z.infer<typeof ArtifactDeleteResultSchema>;

export const AttemptMutationResultSchema = z.object({
  attempt: AttemptSchema,
});
export type AttemptMutationResult = z.infer<typeof AttemptMutationResultSchema>;

export const AssessmentRunResultSchema = z.object({
  run: AssessmentRunSchema.nullable(),
  /** The run's submitted answers, one per question (empty while in progress). */
  attempts: z.array(AttemptSchema),
  /** Earlier submitted runs of this quiz, newest first. */
  history: z.array(AssessmentRunSummarySchema).default([]),
  /** What they drew in the run in progress. Only `current` says it. */
  sketches: RunSketchesSchema.default({}),
  /**
   * The chat its result belongs to: the one it was made in, or the one that went on from its result
   * once that was gone.
   */
  threadId: z.string().min(1).nullable().default(null),
});
export type AssessmentRunResult = z.infer<typeof AssessmentRunResultSchema>;

export const AnswerSketchResultSchema = z.object({ sketch: AnswerSketchSchema.nullable() });

export const TopicsListResultSchema = z.object({
  topics: z.array(TopicSchema),
});
export type TopicsListResult = z.infer<typeof TopicsListResultSchema>;

/** One for each name, null where nothing is known of it. */
export const TopicRecordsResultSchema = z.object({
  records: z.array(TopicRecordSchema.nullable()),
});

export const MistakesListResultSchema = z.object({
  mistakes: z.array(MistakeSchema),
});
export type MistakesListResult = z.infer<typeof MistakesListResultSchema>;

export const MistakeMutationResultSchema = z.object({
  mistake: MistakeSchema,
});
export type MistakeMutationResult = z.infer<typeof MistakeMutationResultSchema>;

/** With its page, which holds what the learner did. */
export const MistakeWorkResultSchema = z.object({
  mistake: MistakeSchema,
  artifact: ArtifactSchema,
});
export type MistakeWorkResult = z.infer<typeof MistakeWorkResultSchema>;

export const DrawingMutationResultSchema = z.object({
  drawing: DrawingSchema,
});
export type DrawingMutationResult = z.infer<typeof DrawingMutationResultSchema>;

export const ProfileResultSchema = z.object({
  profile: GlobalProfileSchema,
});
export type ProfileResult = z.infer<typeof ProfileResultSchema>;

export const SkillsListResultSchema = z.object({
  skills: z.array(SkillDefinitionSchema),
  warnings: z.array(z.string()).default([]),
});
export type SkillsListResult = z.infer<typeof SkillsListResultSchema>;

export const ExportMarkdownResultSchema = z.object({
  markdown: z.string(),
  filePath: z.string().nullable(),
});
export type ExportMarkdownResult = z.infer<typeof ExportMarkdownResultSchema>;

export const SandboxRunPythonResultSchema = z.object({
  result: PythonSandboxResultSchema,
});
export type SandboxRunPythonResult = z.infer<typeof SandboxRunPythonResultSchema>;

export const RpcServerEventSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('server.ready'),
    serverVersion: z.string().min(1),
    fts5Available: z.boolean(),
  }),
  z.object({
    kind: z.literal('provider.event'),
    threadId: z.string().min(1).optional(),
    event: ProviderEventSchema,
  }),
  z.object({
    /** More is known of a provider than a look at it could wait for. */
    kind: z.literal('providers.changed'),
  }),
  z.object({
    /** A provider listed another default model, or other models, than before, to a chat or to any window. */
    kind: z.literal('provider.default_model_changed'),
    providerId: ProviderIdSchema,
  }),
  z.object({
    /** An in-app install or sign-in moved on. */
    kind: z.literal('provider.setup_updated'),
    state: ProviderSetupStateSchema,
  }),
  z.object({
    kind: z.literal('office.updated'),
    state: OfficeStateSchema,
  }),
  z.object({
    kind: z.literal('backup.updated'),
    state: BackupStateSchema,
  }),
  z.object({
    kind: z.literal('project.updated'),
    project: ProjectSchema,
  }),
  z.object({
    kind: z.literal('project.deleted'),
    projectId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('resource.updated'),
    resource: ResourceSchema,
  }),
  z.object({
    kind: z.literal('resource.deleted'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('thread.message_saved'),
    threadId: z.string().min(1),
    message: ThreadMessageSchema,
  }),
  z.object({
    kind: z.literal('thread.updated'),
    threadId: z.string().min(1),
    detail: ThreadDetailResultSchema,
  }),
  z.object({
    kind: z.literal('thread.deleted'),
    projectId: z.string().min(1),
    threadId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('artifact.saved'),
    projectId: z.string().min(1),
    artifact: ArtifactSchema,
  }),
  /** The learner keeps other days free now. */
  z.object({ kind: z.literal('freeDays.changed'), freeDays: FreeDaysSchema }),
  z.object({
    /** Topics were merged or taken apart. */
    kind: z.literal('topics.changed'),
    projectId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('mistake.saved'),
    projectId: z.string().min(1),
    mistake: MistakeSchema,
  }),
  z.object({
    kind: z.literal('skills.reloaded'),
    count: z.number().int().nonnegative(),
  }),
  z.object({
    kind: z.literal('crop.saved'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
    threadId: z.string().min(1).nullable(),
    crop: CropSchema,
  }),
  z.object({
    /** Pages of a file were read from their picture, or it is known that some will be. */
    kind: z.literal('pages.read'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
  }),
  z.object({
    /** The tutor's marks in a file changed, one or many at once. */
    kind: z.literal('crops.changed'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
  }),
  z.object({
    /** Items of plugins have other notes on the pages of a project's files now. */
    kind: z.literal('marginNotes.changed'),
    projectId: z.string().min(1),
  }),
  z.object({
    /** Something was drawn on a file, or erased. */
    kind: z.literal('ink.changed'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
    /** The window that did it, which has it already. */
    from: InkWindowSchema,
    add: z.array(InkStrokeSchema),
    remove: z.array(z.string().min(1)),
  }),
  z.object({
    /** The learner is elsewhere in what they work on, or the tutor looked at it. */
    kind: z.literal('work.saved'),
    place: WorkPlaceInWindowSchema,
  }),
  z.object({
    /** A quiz of a part of an item was taken, and its plugin has still to make something of it. */
    kind: z.literal('work.quizTaken'),
  }),
  z.object({
    /** Something read together began, or the learner is elsewhere in it. */
    kind: z.literal('guided.saved'),
    reading: GuidedReadingSchema,
  }),
  z.object({
    kind: z.literal('notePage.saved'),
    projectId: z.string().min(1),
    notePage: NotePageSchema,
  }),
  z.object({
    kind: z.literal('notePage.deleted'),
    projectId: z.string().min(1),
    notePageId: z.string().min(1),
    cropId: z.string().min(1).nullable(),
  }),
  z.object({
    /** A run was started, saved or submitted. */
    kind: z.literal('assessmentRun.updated'),
    projectId: z.string().min(1),
    artifactId: z.string().min(1),
    runId: z.string().min(1),
  }),
  z.object({
    kind: z.literal('attempt.saved'),
    projectId: z.string().min(1),
    artifactId: z.string().min(1),
    attempt: AttemptSchema,
  }),
  z.object({
    /** Items in notes were taken out of theirs, brought back or handed to another. */
    kind: z.literal('pluginItems.moved'),
    projectId: z.string().min(1),
  }),
  z.object({
    /** Something is different in the folders of the added plugins. */
    kind: z.literal('plugins.changed'),
  }),
  z.object({
    /** Only to the window that runs it. */
    kind: z.literal('pluginTool.called'),
    call: PluginToolCallSchema,
  }),
  z.object({
    /** Nobody waits for this call any more. */
    kind: z.literal('pluginTool.stopped'),
    callId: z.string().min(1),
  }),
  z.object({
    /** The tutor queued Markdown to append to a note page (maybe one it just created). */
    kind: z.literal('notePage.addition_added'),
    projectId: z.string().min(1),
    notePage: NotePageSchema,
    addition: NoteAdditionSchema,
  }),
  z.object({
    /** The learner asked the tutor to open something; `threadId` is the chat they asked in. */
    kind: z.literal('item.open_requested'),
    projectId: z.string().min(1),
    threadId: z.string().min(1),
    item: StepTargetSchema,
    /** Open it next to what is on screen rather than over it. */
    beside: z.boolean(),
    /** The reply that opened it, so items opened by one reply stay open together. */
    turnId: z.string().min(1).optional(),
    /** Nothing is opened for it: it is for a learner who has the file on screen. */
    onlyIfShown: z.boolean().optional(),
    /** A drawing on another page, which the same reply put right with this one. */
    insteadOf: z.string().min(1).optional(),
  }),
  z.object({
    /** The tutor drew on a page, or a drawing of its own was kept or taken off. */
    kind: z.literal('tutorDrawings.changed'),
    projectId: z.string().min(1),
    resourceId: z.string().min(1),
  }),
  z.object({
    /** The tutor reacts to what the learner said. It passes: nothing of it is saved. */
    kind: z.literal('tutor.reacted'),
    projectId: z.string().min(1),
    threadId: z.string().min(1),
    turnId: z.string().min(1),
    reaction: ReactionSchema,
  }),
]);
export type RpcServerEvent = z.infer<typeof RpcServerEventSchema>;

export const RpcEventEnvelopeSchema = z.object({
  type: z.literal('event'),
  event: RpcServerEventSchema,
});
export type RpcEventEnvelope = z.infer<typeof RpcEventEnvelopeSchema>;

export const RpcServerMessageSchema = z.union([RpcResponseSchema, RpcEventEnvelopeSchema]);
export type RpcServerMessage = z.infer<typeof RpcServerMessageSchema>;
