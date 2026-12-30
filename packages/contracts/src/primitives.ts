import { z } from 'zod';

export const ArtifactPrimitiveSchema = z.enum(['thread', 'assessment', 'mistake']);
export type ArtifactPrimitive = z.infer<typeof ArtifactPrimitiveSchema>;

export const CaptureProfileSchema = z.enum(['text_first', 'vision_first']);
export type CaptureProfile = z.infer<typeof CaptureProfileSchema>;

export const CaptureKindSchema = z.enum(['crop', 'text_highlight']);
export type CaptureKind = z.infer<typeof CaptureKindSchema>;

export const ThreadScopeSchema = z.enum(['project', 'anchor']);
export type ThreadScope = z.infer<typeof ThreadScopeSchema>;

export const MessageRoleSchema = z.enum(['user', 'assistant', 'system']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

/**
 * What the learner added. Everything is shown, searched and cited as the pages of a PDF: `images`
 * were made into one when they were added.
 */
export const ResourceKindSchema = z.enum([
  'pdf',
  'images',
  'epub',
  'markdown',
  'text',
  'slides',
  'word',
  'web',
  'table',
]);
export type ResourceKind = z.infer<typeof ResourceKindSchema>;

export const NormalizedBBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().gt(0).max(1),
  height: z.number().gt(0).max(1),
});
export type NormalizedBBox = z.infer<typeof NormalizedBBoxSchema>;

/** Which picture of a page the tutor means, from 1, as the text it was given names it. */
export const PictureNumberSchema = z.coerce.number().int().positive();

export const ErrorTypeSchema = z.enum([
  'fact_or_rule_recall',
  'prerequisite_gap',
  'approach_selection',
  'conceptual_confusion',
  'execution_slip',
]);
export type ErrorType = z.infer<typeof ErrorTypeSchema>;

/** The idea a question or a mistake is about, in a few words. */
export const TopicNameSchema = z.string().trim().min(1).max(120);
/** So many names are asked about at once, or are what one item is about. */
export const MAX_TOPIC_NAMES = 500;

export const ScriptDirectionSchema = z.enum(['ltr', 'rtl', 'mixed', 'unknown']);
export type ScriptDirection = z.infer<typeof ScriptDirectionSchema>;

export const DrawingKindSchema = z.enum(['ink', 'attachment']);
export type DrawingKind = z.infer<typeof DrawingKindSchema>;

export const ImageMimeTypeSchema = z.enum(['image/png', 'image/jpeg', 'image/webp']);
export type ImageMimeType = z.infer<typeof ImageMimeTypeSchema>;

/**
 * A Skill's interface text in another language: a `fr:` or `ar:` map in the frontmatter. Anything
 * missing shows in English. Only the interface reads it; prompts and the skill catalog sent to
 * models use the English fields.
 */
export const SkillTranslationSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  chipLabel: z.string().min(1).optional(),
  message: z.string().min(1).optional(),
});
export type SkillTranslation = z.infer<typeof SkillTranslationSchema>;

export const SkillFrontmatterSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  /** The page of a mistake comes of flagging one, never of a recipe. */
  primitive: ArtifactPrimitiveSchema.exclude(['mistake']),
  mode: z.string().min(1).optional(),
  pack: z.string().min(1).optional(),
  chipLabel: z.string().min(1).optional(),
  /** What the learner says by picking it: the message that goes out. Without it, its label. */
  message: z.string().min(1).optional(),
  schemaVersion: z.number().int().positive(),
  fr: SkillTranslationSchema.optional(),
  ar: SkillTranslationSchema.optional(),
});
export type SkillFrontmatter = z.infer<typeof SkillFrontmatterSchema>;

/** Longest quote taken from either end of a passage: a few words, never a copied page. */
export const PASSAGE_QUOTE_MAX_CHARS = 300;
/** Of what is around a passage: a long sentence or two. */
export const PASSAGE_AROUND_MAX_CHARS = 1000;

/**
 * A passage on a PDF page, named by its first and last words. Only text to search for: it
 * comes from the model and need not equal the page's own text.
 */
export const PassageSchema = z.object({
  firstWords: z.string().trim().min(1).max(PASSAGE_QUOTE_MAX_CHARS),
  /** Left out when `firstWords` is the whole passage. */
  lastWords: z.string().trim().min(1).max(PASSAGE_QUOTE_MAX_CHARS).optional(),
  /**
   * For words that are on the page more than once: which one is meant, by what stands before and after
   * it, or by its number in the list that a tool gave of them. It is no part of the passage.
   */
  around: z.string().trim().min(1).max(PASSAGE_AROUND_MAX_CHARS).optional(),
});
export type Passage = z.infer<typeof PassageSchema>;
