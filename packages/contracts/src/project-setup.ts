import { z } from 'zod';
import type { MessageStep, ThreadMessage } from './domain.ts';
import { parseIfJson } from './lenient.ts';
import { inParagraphs } from './paragraphs.ts';
import { READ_TOGETHER_SKILL_ID } from './recipes.ts';
import { WORK_SKILL_ID } from './work.ts';

/**
 * Setting up a new project: the tutor looks at the files, asks what they leave open and
 * proposes a name, a purpose and what the learner can do next.
 */

/** The Skill that tells the tutor how. */
export const PROJECT_SETUP_SKILL = 'set-up-project';
/** The Skill for going through what they wrote about a project, on its page. */
export const ABOUT_PROJECT_SKILL = 'about-project';

export const PROJECT_NAME_MAX_CHARS = 120;
export const PROJECT_PURPOSE_MAX_CHARS = 1500;
export const PROJECT_TUTOR_NOTE_MAX_CHARS = 1000;
export const FILE_TITLE_MAX_CHARS = 240;
/** Ten of them take about 1,000 tokens, less than the table of contents of one long book. */
export const FILE_ABOUT_MAX_CHARS = 400;
export const MAX_PROJECT_STARTS = 3;
export const PROJECT_START_MAX_CHARS = 160;
export const START_LEADS_TO_MAX_CHARS = 120;

export const ProjectNameSchema = z.string().trim().min(1).max(PROJECT_NAME_MAX_CHARS);
/** What a project is for, in the learner's words or accepted by them. Empty when it is not known. */
export const ProjectPurposeSchema = z.string().trim().max(PROJECT_PURPOSE_MAX_CHARS);
/** How the tutor should work in this project, where that differs from other projects. */
export const ProjectTutorNoteSchema = z.string().trim().max(PROJECT_TUTOR_NOTE_MAX_CHARS);
/** Something to do next. Models sometimes send the message alone. */
export const ProjectStartSchema = z.preprocess(
  (value) => (typeof value === 'string' ? { message: value } : value),
  z.object({
    /** Word for word what the learner sends to the tutor by picking it. */
    message: z.string().trim().min(1).max(PROJECT_START_MAX_CHARS),
    /** How long it takes and what follows. The tutor is held to it. */
    leadsTo: z.string().trim().max(START_LEADS_TO_MAX_CHARS).default(''),
    /** The file it begins in, and the PDF page, to have open beside it. */
    resourceId: z.string().min(1).nullish().catch(null),
    page: z.number().int().min(1).nullish().catch(null),
    /** The study aid it starts, so that the tutor gets its recipe with the message. */
    skillId: z.string().min(1).nullish().catch(null),
  }),
);
export type ProjectStart = z.infer<typeof ProjectStartSchema>;

/** As the tutor sends them: each once, and no more than there is room for. */
export const ProjectStartsInputSchema = z.preprocess(
  parseIfJson,
  z
    .array(ProjectStartSchema)
    .min(1)
    .transform((starts) =>
      starts
        .filter(({ message }, i) => starts.findIndex((s) => s.message === message) === i)
        .slice(0, MAX_PROJECT_STARTS),
    ),
);

const FileTitleSchema = z.object({
  resourceId: z.string().min(1),
  title: z.string().trim().min(1).max(FILE_TITLE_MAX_CHARS),
});
const MAX_FILES_PER_CALL = 300;

export const PROPOSE_SETUP_TOOL = 'propose_project_setup';

export const SetupProposalSchema = z.object({
  name: ProjectNameSchema,
  purpose: ProjectPurposeSchema.min(1).transform(inParagraphs).pipe(ProjectPurposeSchema),
  tutorNote: ProjectTutorNoteSchema.default('')
    .transform(inParagraphs)
    .pipe(ProjectTutorNoteSchema),
  /** Better titles, only for the files that need one. */
  fileTitles: z.preprocess(
    (value) => parseIfJson(value) ?? [],
    z.array(FileTitleSchema).max(MAX_FILES_PER_CALL),
  ),
  starts: ProjectStartsInputSchema,
});
export type SetupProposal = z.infer<typeof SetupProposalSchema>;

/** What the learner accepted, with their own changes. Nothing of a proposal is saved before. */
export const AcceptedSetupSchema = z.object({
  projectId: z.string().min(1),
  /** The reply that proposed it. */
  replyId: z.string().min(1),
  name: ProjectNameSchema,
  purpose: ProjectPurposeSchema,
  tutorNote: ProjectTutorNoteSchema.default(''),
  fileTitles: z.array(FileTitleSchema).max(MAX_FILES_PER_CALL).default([]),
  starts: z.array(ProjectStartSchema).max(MAX_PROJECT_STARTS).default([]),
});
export type AcceptedSetup = z.infer<typeof AcceptedSetupSchema>;

/** What the learner has already changed in a proposal they have not accepted yet. */
export const SetupChangesSchema = AcceptedSetupSchema.pick({
  name: true,
  purpose: true,
  tutorNote: true,
  fileTitles: true,
});
export type SetupChanges = z.infer<typeof SetupChangesSchema>;

/** Corrects how Fairuz took files to be read when they were added. */
export const CORRECT_FILES_TOOL = 'correct_files';

export const CorrectFilesToolInputSchema = z.object({
  files: z.preprocess(
    parseIfJson,
    z
      .array(
        z.object({
          resourceId: z.string().min(1),
          /** Its text alone loses something, so the tutor should get its pages as pictures. */
          asPictures: z.boolean(),
        }),
      )
      .min(1)
      .max(MAX_FILES_PER_CALL),
  ),
});
export type CorrectFilesToolInput = z.infer<typeof CorrectFilesToolInputSchema>;

/** The setup a reply ends with, read from its step like the tutor's questions. Null without one. */
export function setupProposed(steps: readonly MessageStep[]): SetupProposal | null {
  const step = steps.findLast((s) => !s.isError && s.toolName === PROPOSE_SETUP_TOOL);
  return step ? (SetupProposalSchema.safeParse(step.input).data ?? null) : null;
}

/** A proposal as text, for places that show no card. */
export const proposalText = ({ name, purpose, tutorNote, starts }: SetupProposal): string =>
  [
    `**${name}**`,
    purpose,
    ...(tutorNote ? [tutorNote] : []),
    ...starts.map(({ message, leadsTo }) => `- ${message}${leadsTo ? ` (${leadsTo})` : ''}`),
  ].join('\n');

/** The Skills with which the tutor can speak by itself. */
const SPEAKS_FIRST: readonly string[] = [
  PROJECT_SETUP_SKILL,
  WORK_SKILL_ID,
  READ_TOGETHER_SKILL_ID,
];
export const speaksFirst = (skillId: string | null): boolean =>
  skillId !== null && SPEAKS_FIRST.includes(skillId);

/**
 * A message the learner never wrote, so nothing shows it as theirs. It is for a turn in which the
 * tutor speaks by itself: its first words in a new project and what it makes of files that came in,
 * when they sit down to work on something with it, such as a part of a study plan, as they go on in something they read
 * together, or when a result came in (`bringsResult`).
 */
export const isUnspoken = (message: Pick<ThreadMessage, 'role' | 'content'>): boolean =>
  message.role === 'user' && message.content === '';

/**
 * Fairuz tells the tutor that the learner finished something whose result decides what comes next:
 * the quiz of its `quizRef`, the part of something of its `workRef`, or the one of its
 * `finished` report. Fairuz says so in the chat
 * in a line of its own, never in the learner's name.
 */
export const bringsResult = (
  message: Pick<ThreadMessage, 'role' | 'content' | 'skillId'>,
): boolean => isUnspoken(message) && !speaksFirst(message.skillId);
