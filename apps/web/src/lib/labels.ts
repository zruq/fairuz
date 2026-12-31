import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type {
  Artifact,
  ArtifactPrimitive,
  AssessmentItemKind,
  AssessmentMode,
  ErrorType,
  MentionKind,
  NonThreadPrimitive,
  NotePage,
  ProviderAuthStatus,
  ResourceKind,
  StepTargetKind,
  WorkStepKind,
} from '@fairuz/contracts';
import { i18n } from '../i18n/i18n.ts';

/**
 * User-facing names for wire enums. UI code renders these instead of raw
 * identifiers (`text_first`, …) so storage names never leak
 * into the interface.
 *
 * Every entry is a lazy `msg` descriptor: render it with `t(LABELS[key])` (from `useLingui()`) in
 * components, or `i18n._(LABELS[key])` elsewhere, so it follows the active UI language. Never
 * lowercase a label to splice it into a sentence; add a map of whole sentences instead.
 */

export const PRIMITIVE_LABELS = {
  thread: msg({ message: 'Chat', context: 'primitive' }),
  assessment: msg`Quiz`,
  mistake: msg({ message: 'Mistake', comment: 'A mistake of the learner’s that has a page' }),
} satisfies Record<ArtifactPrimitive, MessageDescriptor>;

/** Mention hint for a piece of saved work, which tells it from one of the learner's note pages. */
const SAVED_PRIMITIVE_LABELS = {
  assessment: msg`Saved quiz`,
  mistake: msg({ message: 'Mistake', comment: 'A mistake of the learner’s that has a page' }),
} satisfies Record<NonThreadPrimitive, MessageDescriptor>;

export const savedWorkLabel = ({ primitive }: Artifact): MessageDescriptor =>
  SAVED_PRIMITIVE_LABELS[primitive];

/** Tooltip on the options button of a piece of saved work. */
export const PRIMITIVE_OPTIONS_LABELS = {
  assessment: msg`Quiz options`,
  mistake: msg`Options`,
} satisfies Record<NonThreadPrimitive, MessageDescriptor>;

/** Menu item that opens the delete confirmation for a piece of saved work. */
export const PRIMITIVE_DELETE_MENU_LABELS = {
  assessment: msg`Delete quiz…`,
  mistake: msg({ message: 'Not a mistake…', comment: 'Takes a mistake off the list for good' }),
} satisfies Record<NonThreadPrimitive, MessageDescriptor>;

/** Confirm button in the delete dialog for a piece of saved work. */
export const PRIMITIVE_DELETE_LABELS = {
  assessment: msg`Delete quiz`,
  mistake: msg({ message: 'Take it off', comment: 'Button: deletes the page of a mistake' }),
} satisfies Record<NonThreadPrimitive, MessageDescriptor>;

export const ASSESSMENT_MODE_LABELS = {
  practice: msg({ message: 'Practice', context: 'quiz mode' }),
  diagnostic: msg({ message: 'Diagnostic', context: 'quiz mode' }),
  timed: msg`Timed exam`,
} satisfies Record<AssessmentMode, MessageDescriptor>;

/** What a step of something to work on is done in. */
export const WORK_STEP_KIND_LABELS = {
  read: msg({ message: 'Reading', context: 'study plan item' }),
  note: msg({ message: 'Note', context: 'study plan step' }),
  // With a plugin to draw with it has the name of that.
  drawing: msg({ message: 'On paper', context: 'study plan step' }),
  item: msg({ message: 'Item', context: 'mention with no name' }),
  talk: msg({ message: 'With Fairuz', context: 'study plan step' }),
  quiz: msg({ message: 'Quiz', context: 'study plan item' }),
  search: msg({ message: 'Search', context: 'study plan step' }),
  away: msg({ message: 'Off the screen', context: 'study plan step' }),
} satisfies Record<WorkStepKind, MessageDescriptor>;

/** What a piece of saved work is called. */
export const workLabel = ({ primitive }: Artifact): MessageDescriptor =>
  PRIMITIVE_LABELS[primitive];

export const ITEM_KIND_LABELS = {
  mcq: msg`Multiple choice`,
  short_answer: msg`Short answer`,
  free_response: msg`Free response`,
} satisfies Record<AssessmentItemKind, MessageDescriptor>;

/** "Likely cause: …" under a marked answer, one whole sentence per error type. */
export const LIKELY_CAUSE_LABELS = {
  fact_or_rule_recall: msg`Likely cause: forgot a fact or rule`,
  prerequisite_gap: msg`Likely cause: missing prerequisite`,
  approach_selection: msg`Likely cause: wrong approach`,
  conceptual_confusion: msg`Likely cause: mixed up concepts`,
  execution_slip: msg`Likely cause: careless slip`,
} satisfies Record<ErrorType, MessageDescriptor>;

const MODE_LABELS: Partial<Record<ArtifactPrimitive, Record<string, MessageDescriptor>>> = {
  assessment: ASSESSMENT_MODE_LABELS,
};

/** The translated name of a primitive's mode, or the raw mode (underscores as spaces) if unknown. */
export function modeLabel(primitive: ArtifactPrimitive, mode: string): string {
  const descriptor = MODE_LABELS[primitive]?.[mode];
  return descriptor ? i18n._(descriptor) : mode.replaceAll('_', ' ');
}

export const PROVIDER_AUTH_LABELS = {
  ready: msg({ message: 'Ready', context: 'provider status' }),
  unauthenticated: msg`Needs sign-in`,
  missing_binary: msg`Not installed`,
  outdated: msg`Too old`,
  checking: msg`Checking…`,
  unknown: msg`Status unknown`,
} satisfies Record<ProviderAuthStatus, MessageDescriptor>;

/** What a file is, by what is in it. Photos say how many they are instead. */
export const FILE_KIND_LABELS = {
  pdf: msg({ message: 'PDF', context: 'kind of file' }),
  epub: msg({ message: 'E-book', context: 'kind of file' }),
  slides: msg({ message: 'Slides', context: 'kind of file' }),
  word: msg({ message: 'Word document', context: 'kind of file' }),
  table: msg({ message: 'Table', context: 'kind of file' }),
  markdown: msg({ message: 'Text', context: 'kind of file' }),
  text: msg({ message: 'Text', context: 'kind of file' }),
  web: msg({ message: 'Web page', context: 'kind of file' }),
} satisfies Record<Exclude<ResourceKind, 'images'>, MessageDescriptor>;

/** What an `@` mention or a tutor step points at, by kind. */
export const MENTION_KIND_LABELS = {
  pdf: msg({ message: 'File', context: 'mention kind' }),
  /** Where it is known which plugin it is from, its own name for it is shown instead. */
  plugin_item: msg({ message: 'Item', context: 'mention with no name' }),
  note: msg({ message: 'Note', context: 'mention kind' }),
  artifact: msg`Saved item`,
  chat: PRIMITIVE_LABELS.thread,
} satisfies Record<MentionKind, MessageDescriptor>;

/** What a note is called: one on a passage of a file is a comment. */
export const noteLabel = ({ anchor }: Pick<NotePage, 'anchor'>): MessageDescriptor =>
  anchor
    ? msg({ message: 'Comment', comment: 'What somebody wrote on a passage of a book' })
    : MENTION_KIND_LABELS.note;

/** Shown when a mention or tutor step points at something that has since been deleted. */
export const ITEM_MISSING_LABELS = {
  pdf: msg`This file was removed from the project.`,
  plugin_item: msg`This was removed from the project.`,
  note: msg`This note was removed from the project.`,
  artifact: msg`This saved item was removed from the project.`,
  chat: msg`This chat was deleted.`,
} satisfies Record<StepTargetKind, MessageDescriptor>;
