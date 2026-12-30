import { z } from 'zod';
import { asHandedIn } from './answer-text.ts';
import { TocEntrySchema } from './domain.ts';
import { MistakePayloadSchema } from './mistake.ts';
import { PluginIdSchema, PluginItemKindSchema } from './plugin-items.ts';
import {
  CaptureProfileSchema,
  DrawingKindSchema,
  ErrorTypeSchema,
  ImageMimeTypeSchema,
  ResourceKindSchema,
  ScriptDirectionSchema,
  SkillFrontmatterSchema,
  TopicNameSchema,
} from './primitives.ts';
import { ServerMessageSchema } from './server-messages.ts';

export const PdfCitationSchema = z.object({
  resourceId: z.string().min(1).optional(),
  pageNum: z.number().int().positive(),
  label: z.string().min(1).optional(),
});
export type PdfCitation = z.infer<typeof PdfCitationSchema>;

// --- Assessment (`assessment`) ---

/**
 * `practice` is to learn, with hints and help on the way. `timed` is as in an exam. `diagnostic` shows
 * what they know without help, and what comes next goes by its result.
 */
export const AssessmentModeSchema = z.enum(['practice', 'diagnostic', 'timed']);
export type AssessmentMode = z.infer<typeof AssessmentModeSchema>;

export const AssessmentItemKindSchema = z.enum(['mcq', 'short_answer', 'free_response']);
export type AssessmentItemKind = z.infer<typeof AssessmentItemKindSchema>;

export const AssessmentChoiceSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  /** Several can be, and then all of them are to be picked. */
  right: z.boolean().default(false),
  /** Why this option is right, or the misconception that makes it tempting. Shown after answering. */
  why: z.string().min(1).optional(),
});
export type AssessmentChoice = z.infer<typeof AssessmentChoiceSchema>;

export const AssessmentItemSchema = z.object({
  id: z.string().min(1),
  kind: AssessmentItemKindSchema,
  prompt: z.string().min(1),
  choices: z.array(AssessmentChoiceSchema).default([]),
  hints: z.array(z.string().min(1)).default([]),
  /** Models often write it as a list of points. */
  rubric: z
    .union([
      z.string(),
      z.array(z.string()).transform((points) => points.map((point) => `- ${point}`).join('\n')),
    ])
    .optional(),
  /** The model answer to a written question. */
  expectedAnswer: z.string().optional(),
  /** The worked reasoning, shown once the answer is in. */
  explanation: z.string().optional(),
  citation: PdfCitationSchema.optional(),
  /** Never shown before the answer: a name like “integration by parts” gives the method away. */
  topic: TopicNameSchema.optional().catch(undefined),
});
export type AssessmentItem = z.infer<typeof AssessmentItemSchema>;

export const QUIZ_NEXT_STEP_MAX_CHARS = 300;

export const AssessmentPayloadSchema = z.object({
  mode: AssessmentModeSchema.default('practice'),
  timeLimitSeconds: z.number().int().positive().nullable().default(null),
  instructions: z.string().default(''),
  /** What the tutor does with the result: the reason it made the quiz. Practice has none. */
  nextStep: z
    .string()
    .trim()
    .transform((step) => step.slice(0, QUIZ_NEXT_STEP_MAX_CHARS))
    .optional(),
  /** The mistake it asks about, whose page then shows how it went. */
  mistakeId: z.string().trim().min(1).optional().catch(undefined),
  items: z.array(AssessmentItemSchema),
});
export type AssessmentPayload = z.infer<typeof AssessmentPayloadSchema>;

/**
 * Whether the result decides what the tutor does next, so that it goes back to the chat the quiz
 * was made in as soon as the learner has finished.
 */
export const goesBackToChat = ({
  mode,
  nextStep,
}: Pick<AssessmentPayload, 'mode' | 'nextStep'>): boolean =>
  mode === 'diagnostic' || Boolean(nextStep);

/**
 * Whether it helps on the way: hints, answers checked one by one, and a tutor to ask. Any other quiz
 * only says what a question means, until it is handed in.
 */
export const isWithHelp = ({ mode }: Pick<AssessmentPayload, 'mode'>): boolean =>
  mode === 'practice';

// --- Unified Artifact (the Center-Stage primitives; `thread` lives in threads table) ---

export const NonThreadPrimitiveSchema = z.enum(['assessment', 'mistake']);
export type NonThreadPrimitive = z.infer<typeof NonThreadPrimitiveSchema>;

export const ArtifactPayloadSchema = z.union([AssessmentPayloadSchema, MistakePayloadSchema]);
export type ArtifactPayload = z.infer<typeof ArtifactPayloadSchema>;

const ArtifactBaseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  title: z.string().min(1),
  pinned: z.boolean().default(false),
  skillId: z.string().min(1).nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export const ArtifactSchema = z.discriminatedUnion('primitive', [
  ArtifactBaseSchema.extend({
    primitive: z.literal('assessment'),
    payload: AssessmentPayloadSchema,
  }),
  ArtifactBaseSchema.extend({
    primitive: z.literal('mistake'),
    payload: MistakePayloadSchema,
  }),
]);
export type Artifact = z.infer<typeof ArtifactSchema>;

const SaveArtifactBaseSchema = z.object({
  id: z.string().min(1).optional(),
  projectId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  pinned: z.boolean().optional(),
  skillId: z.string().min(1).nullable().optional(),
});

export const SaveArtifactInputSchema = z.discriminatedUnion('primitive', [
  SaveArtifactBaseSchema.extend({
    primitive: z.literal('assessment'),
    payload: AssessmentPayloadSchema,
  }),
  SaveArtifactBaseSchema.extend({
    primitive: z.literal('mistake'),
    payload: MistakePayloadSchema,
  }),
]);
export type SaveArtifactInput = z.infer<typeof SaveArtifactInputSchema>;

export const UpdateArtifactInputSchema = z.object({
  artifactId: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  pinned: z.boolean().optional(),
  payload: z.unknown().optional(),
});
export type UpdateArtifactInput = z.infer<typeof UpdateArtifactInputSchema>;

// --- Attempts ---

/** How sure the learner said they were. A confident wrong answer points at a misconception. */
export const AnswerConfidenceSchema = z.enum(['sure', 'unsure', 'guess']);
export type AnswerConfidence = z.infer<typeof AnswerConfidenceSchema>;

export const RubricVerdictSchema = z.enum(['met', 'partial', 'missed']);
export type RubricVerdict = z.infer<typeof RubricVerdictSchema>;

export const RubricCriterionResultSchema = z.object({
  criterion: z.string().min(1),
  verdict: RubricVerdictSchema,
  note: z.string().default(''),
});
export type RubricCriterionResult = z.infer<typeof RubricCriterionResultSchema>;

/** The provider and model the tutor graded with; `model` is null for the provider's own choice. */
export const GraderSchema = z.object({
  providerId: z.string().min(1),
  model: z.string().min(1).nullable(),
});
export type Grader = z.infer<typeof GraderSchema>;

/**
 * How an attempt was marked:
 * - `choice_match`: what was picked, compared with the choices that are right.
 * - `tutor`: the AI judged a written answer against the rubric.
 * - `none`: nothing to compare with (no answer given, or the quiz has no answer for the item).
 */
export const AttemptGradingSchema = z.object({
  method: z.enum(['choice_match', 'tutor', 'none']),
  status: z.enum(['pending', 'done', 'failed']),
  criteria: z.array(RubricCriterionResultSchema).default([]),
  error: ServerMessageSchema.nullable().default(null),
  /** Who judged a written answer. */
  by: GraderSchema.optional(),
});
export type AttemptGrading = z.infer<typeof AttemptGradingSchema>;

/** One answer. It outlives its quiz: `artifactId` and `runId` can name what was deleted. */
export const AttemptSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  artifactId: z.string().min(1),
  itemId: z.string().min(1),
  /** The question as it was asked, whatever the quiz says now. */
  questionId: z.string().min(1),
  /** The quiz run (one sitting) this answer was submitted in. */
  runId: z.string().min(1),
  confidence: AnswerConfidenceSchema.nullable().default(null),
  hintsUsed: z.number().int().min(0).default(0),
  /** The learner asked the tutor about this question before submitting. */
  askedTutor: z.boolean().default(false),
  /** They said “I don’t know yet”, which is not a wrong answer. */
  saidUnknown: z.boolean().default(false),
  /** About how long they worked on it. */
  seconds: z.number().int().min(0).nullable().default(null),
  grading: AttemptGradingSchema.nullable().default(null),
  /** What they wrote, with their pictures in it (`answer-text.ts`), or the ids of what they picked. */
  responseText: z.string(),
  isCorrect: z.boolean().nullable().default(null),
  errorType: ErrorTypeSchema.nullable().default(null),
  score: z.number().min(0).max(1).nullable().default(null),
  feedback: z.string().default(''),
  createdAt: z.string().min(1),
});
export type Attempt = z.infer<typeof AttemptSchema>;

export const CreateAttemptInputSchema = z.object({
  projectId: z.string().min(1),
  artifactId: z.string().min(1),
  itemId: z.string().min(1),
  runId: z.string().min(1),
  responseText: z.string().default(''),
  isCorrect: z.boolean().nullable().optional(),
  errorType: ErrorTypeSchema.nullable().optional(),
  score: z.number().min(0).max(1).nullable().optional(),
  feedback: z.string().optional(),
  confidence: AnswerConfidenceSchema.nullable().optional(),
  hintsUsed: z.number().int().min(0).optional(),
  askedTutor: z.boolean().optional(),
  saidUnknown: z.boolean().optional(),
  seconds: z.number().int().min(0).nullable().optional(),
  grading: AttemptGradingSchema.nullable().optional(),
});
export type CreateAttemptInput = z.infer<typeof CreateAttemptInputSchema>;

// --- Quiz runs (one sitting of an `assessment`) ---

export const RUN_ANSWER_MAX_CHARS = 24_000;

/** A written answer the tutor scores at least this high counts as right. */
export const CORRECT_SCORE_THRESHOLD = 0.8;
/** Below right, an answer scoring at least this is partly right. */
export const PARTIAL_SCORE_THRESHOLD = 0.4;

/** Not right, and more than nothing. It counts as wrong wherever only right and wrong count. */
export const isPartlyRight = ({ isCorrect, score }: Pick<Attempt, 'isCorrect' | 'score'>) =>
  isCorrect === false && (score ?? 0) >= PARTIAL_SCORE_THRESHOLD;

/**
 * Practice mode: the tutor's check of a written answer before submitting. Owned by the server
 * (autosaves never change it); while pending or done the answer is locked, and submitting reuses
 * the grade instead of grading again.
 */
export const WrittenCheckSchema = z.object({
  status: z.enum(['pending', 'done', 'failed']),
  score: z.number().min(0).max(1).nullable().default(null),
  errorType: ErrorTypeSchema.nullable().default(null),
  feedback: z.string().default(''),
  criteria: z.array(RubricCriterionResultSchema).default([]),
  error: ServerMessageSchema.nullable().default(null),
  by: GraderSchema.optional(),
});
export type WrittenCheck = z.infer<typeof WrittenCheckSchema>;

/** One answer while the quiz is being taken; autosaved so nothing is lost on reload. */
export const RunAnswerSchema = z.object({
  /** The wording they answered, in case the quiz changes before this is saved. */
  questionId: z.string().min(1).nullable().default(null),
  /**
   * What they wrote, with their pictures in it (`answer-text.ts`), or the ids of the choices they
   * picked (`picksIn`).
   */
  response: z.string().max(RUN_ANSWER_MAX_CHARS).default(''),
  confidence: AnswerConfidenceSchema.nullable().default(null),
  /** Diagnostic: "I don't know yet" was picked, which is an answer and not a blank. */
  unknown: z.boolean().default(false),
  hintsUsed: z.number().int().min(0).max(50).default(0),
  /** About how long they worked on it. */
  seconds: z.number().int().min(0).default(0),
  /** Practice mode: the learner checked this choice before submitting; it is locked. */
  checked: z.boolean().default(false),
  /**
   * The learner asked the tutor about this question before submitting. Set by the server when
   * such a message is sent, and never cleared by a later save.
   */
  askedTutor: z.boolean().default(false),
  /** Practice mode: the tutor's check of a written answer (see `WrittenCheckSchema`). */
  writtenCheck: WrittenCheckSchema.nullable().default(null),
});
export type RunAnswer = z.infer<typeof RunAnswerSchema>;

/** “I don’t know yet” is an answer too. */
export const isAnswered = (answer: RunAnswer | undefined): boolean =>
  Boolean(answer && (asHandedIn(answer.response) || answer.unknown));

export const EMPTY_ANSWER: RunAnswer = RunAnswerSchema.parse({});

/**
 * What a sitting has for a question as it is asked now. Without an answer, the hints and the time
 * of another wording are not for this one.
 */
export function answerTo(item: { questionId?: string }, answer: RunAnswer | undefined): RunAnswer {
  if (!answer) return EMPTY_ANSWER;
  const isOther = Boolean(
    answer.questionId && item.questionId && answer.questionId !== item.questionId,
  );
  return isOther && !isAnswered(answer) ? EMPTY_ANSWER : answer;
}

export const AssessmentRunStatusSchema = z.enum(['in_progress', 'submitted']);
export type AssessmentRunStatus = z.infer<typeof AssessmentRunStatusSchema>;

/** A question of a sitting, with the id of its wording. */
export const AskedItemSchema = AssessmentItemSchema.extend({ questionId: z.string().min(1) });
export type AskedItem = z.infer<typeof AskedItemSchema>;

export const AssessmentRunSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  artifactId: z.string().min(1),
  status: AssessmentRunStatusSchema,
  /** The questions in this run, or `null` for all of them (a retry covers only some). */
  itemIds: z.array(z.string().min(1)).nullable().default(null),
  /** Its questions as they are asked, whatever the quiz says now. */
  items: z.array(AskedItemSchema),
  answers: z.record(z.string(), RunAnswerSchema).default({}),
  elapsedSeconds: z.number().int().min(0).default(0),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  submittedAt: z.string().min(1).nullable().default(null),
});
export type AssessmentRun = z.infer<typeof AssessmentRunSchema>;

/**
 * The sketches of a sitting: those of each question by their ids, which are in the text of its answer.
 * What is in one is loaded once it is opened.
 */
export const RunSketchesSchema = z.record(
  z.string(),
  z.record(
    z.string(),
    z.object({
      /** Its picture, as the answer has it. Null when they drew more since, and there is none of that. */
      drawingId: z.string().min(1).nullable(),
    }),
  ),
);
export type RunSketches = z.infer<typeof RunSketchesSchema>;

export const AssessmentRunSummarySchema = z.object({
  id: z.string().min(1),
  submittedAt: z.string().min(1),
  total: z.number().int().min(0),
  correct: z.number().int().min(0),
  /** Only some of the questions, asked again. */
  isRetry: z.boolean(),
});
export type AssessmentRunSummary = z.infer<typeof AssessmentRunSummarySchema>;

// --- Drawings & Image Attachments ---

export const DrawingSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  kind: DrawingKindSchema,
  mimeType: ImageMimeTypeSchema,
  imagePath: z.string().min(1),
  width: z.number().int().positive().nullable().default(null),
  height: z.number().int().positive().nullable().default(null),
  createdAt: z.string().min(1),
});
export type Drawing = z.infer<typeof DrawingSchema>;

export const SaveDrawingInputSchema = z.object({
  projectId: z.string().min(1),
  kind: DrawingKindSchema,
  mimeType: ImageMimeTypeSchema,
  fileBase64: z.string().min(1),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
});
export type SaveDrawingInput = z.infer<typeof SaveDrawingInputSchema>;

// --- PDF Manifest, Global Profile & Skill Definitions ---

export const PdfManifestFallbackPageSchema = z.object({
  pageNum: z.number().int().positive(),
  dpi: z.number().int().positive(),
  imagePath: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type PdfManifestFallbackPage = z.infer<typeof PdfManifestFallbackPageSchema>;

export const PdfManifestSchema = z.object({
  resourceId: z.string().min(1),
  title: z.string().min(1),
  kind: ResourceKindSchema.default('pdf'),
  pageCount: z.number().int().nonnegative(),
  toc: z.array(TocEntrySchema),
  isScanned: z.boolean(),
  scriptDirection: ScriptDirectionSchema,
  captureProfile: CaptureProfileSchema,
  sampleExcerpts: z.array(
    z.object({
      pageNum: z.number().int().positive(),
      excerpt: z.string(),
    }),
  ),
  fallbackPages: z.array(PdfManifestFallbackPageSchema).default([]),
});
export type PdfManifest = z.infer<typeof PdfManifestSchema>;

/** The longest note that can be saved. */
export const PROFILE_MAX_CHARS = 20_000;

/** How much of the learner's note (`profile.md`) goes into a prompt; the rest is left out. */
export const PROFILE_PROMPT_MAX_CHARS = 2000;

export const GlobalProfileSchema = z.object({
  /** Empty until the learner writes something. */
  content: z.string(),
  updatedAt: z.string().nullable(),
  /** Changes with the text. Sent back when saving, so a newer note is never overwritten. */
  version: z.string().min(1),
  filePath: z.string().min(1),
});
export type GlobalProfile = z.infer<typeof GlobalProfileSchema>;

export const SkillDefinitionSchema = z.object({
  frontmatter: SkillFrontmatterSchema,
  pack: z.string().min(1),
  body: z.string(),
  filePath: z.string().min(1),
  updatedAt: z.string().min(1),
  /** For one that a plugin brings. */
  plugin: z
    .object({
      id: PluginIdSchema,
      /** What it makes with the plugin's tools: one of its items, or what it keeps for itself. */
      kind: PluginItemKindSchema.nullable(),
      tools: z.array(z.string().min(1)),
      onPassage: z.boolean(),
      onFirstPages: z.boolean(),
      recipeOnly: z.boolean(),
      /** For what is made with the learner over several replies, see `Making`. */
      takesReplies: z
        .object({
          called: z.string().min(1),
          tool: z.string().min(1),
          meanwhile: z.string(),
          quizIsIn: z.string(),
        })
        .optional(),
    })
    .optional(),
});
export type SkillDefinition = z.infer<typeof SkillDefinitionSchema>;
