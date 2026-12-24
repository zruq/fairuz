import {
  CORRECT_FILES_TOOL,
  FILE_TITLE_MAX_CHARS,
  MAX_PROJECT_STARTS,
  PROJECT_NAME_MAX_CHARS,
  PROJECT_PURPOSE_MAX_CHARS,
  PROJECT_START_MAX_CHARS,
  PROJECT_TUTOR_NOTE_MAX_CHARS,
  type ProjectStart,
  PROPOSE_SETUP_TOOL,
  SUGGEST_FILE_TITLES_TOOL,
  SUGGEST_STARTS_TOOL,
  type Resource,
  type SetupChanges,
  type SkillDefinition,
  START_LEADS_TO_MAX_CHARS,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import { recipeList } from './recipe-tools.ts';

const FILE_TITLES = {
  type: 'array',
  description:
    'The short name by which the learner tells a file from their others at a glance. Leave out those that have a good one.',
  items: {
    type: 'object',
    properties: {
      resourceId: { type: 'string' },
      title: { type: 'string', maxLength: FILE_TITLE_MAX_CHARS },
    },
    required: ['resourceId', 'title'],
  },
};

/** What the learner can do next, without the study aids there are now: see `withStudyAids`. */
const STARTS = {
  type: 'array',
  minItems: 1,
  maxItems: MAX_PROJECT_STARTS,
  description:
    'Two or three things they can do next with you, the one you recommend first. They differ in what the learner gets out of them, not only in the tool. Each opens a chat of its own and fits one sitting.',
  items: {
    type: 'object',
    properties: {
      message: {
        type: 'string',
        maxLength: PROJECT_START_MAX_CHARS,
        description:
          'A message to you in the learner’s words, sent as it is when they pick it: short, about these files, something you can do right away. Never a whole book or unit at once.',
      },
      leadsTo: {
        type: 'string',
        maxLength: START_LEADS_TO_MAX_CHARS,
        description:
          'How long it takes and what comes of it or follows it, in a few words: “About 15 minutes, then your plan up to the exam”. You will be held to it.',
      },
      resourceId: {
        type: 'string',
        description:
          'The file it begins in, which opens beside the chat. Leave it out when it is about no file in particular.',
      },
      page: {
        type: 'integer',
        minimum: 1,
        description:
          'With resourceId: the PDF page it begins on, as in read_pdf_page, when you have seen it or the table of contents says so. Never a guess.',
      },
    },
    required: ['message', 'leadsTo'],
  },
};

/** Only for the chat in which the tutor sets the project up. */
export const SETUP_TOOLS: ToolJsonDefinition[] = [
  {
    name: CORRECT_FILES_TOOL,
    description:
      'Correct what the app guessed about files when they were added: whether you should get their pages as pictures. It takes effect at once and the learner is not asked.',
    jsonSchema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            properties: {
              resourceId: { type: 'string' },
              asPictures: {
                type: 'boolean',
                description:
                  'True when its text alone loses something on many pages: formulas, figures, tables, handwriting, or text that comes out garbled.',
              },
            },
            required: ['resourceId', 'asPictures'],
          },
        },
      },
      required: ['files'],
    },
  },
  {
    name: PROPOSE_SETUP_TOOL,
    description:
      'Propose how to set this project up and what the learner can do next in it, shown under your reply where they can change each part and accept it. Nothing is saved before that. This returns at once: say in one or two sentences what you recommend first and why, do not repeat or mention what is shown, then end your turn. Once per reply, unless the result says otherwise, and not in one where you asked something.',
    jsonSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          maxLength: PROJECT_NAME_MAX_CHARS,
          description: 'What the learner would call it: a few words, without “project” or “study”.',
        },
        purpose: {
          type: 'string',
          maxLength: PROJECT_PURPOSE_MAX_CHARS,
          description:
            'What it is for, with all that decides how to help them and will still hold in other chats: who it is for, why it matters, by when (day, month and year), how much, how deep, what gets in the way, and where they stand with what. Your other chats do not see this conversation: what is neither here nor in tutorNote, you would have to ask again. Take as many sentences as that needs, in words they could have written themselves, since they can change it. Only what they said or the files show.',
        },
        tutorNote: {
          type: 'string',
          maxLength: PROJECT_TUTOR_NOTE_MAX_CHARS,
          description:
            'How you should work in this project where that differs from other projects, in one or two short sentences to you in the learner’s voice: the language to speak with them, how much help before an answer, what to leave out. “Speak French with me and switch to English when I’m lost.” Only what they said, or what a project like this plainly calls for. Leave it out otherwise.',
        },
        fileTitles: FILE_TITLES,
        starts: STARTS,
      },
      required: ['name', 'purpose', 'starts'],
    },
  },
];

/** For a project that is set up, or never was. */
export const SUGGESTION_TOOLS: ToolJsonDefinition[] = [
  {
    name: SUGGEST_FILE_TITLES_TOOL,
    description:
      'Suggest better titles for files, which the learner takes, changes or leaves under your reply.',
    jsonSchema: {
      type: 'object',
      properties: { fileTitles: FILE_TITLES },
      required: ['fileTitles'],
    },
  },
];

/** Only with the message that tells of new files, in a project that is set up. */
export const SUGGEST_STARTS: ToolJsonDefinition = {
  name: SUGGEST_STARTS_TOOL,
  description:
    'Suggest what the learner can do next in this project now that files came in. It is shown under your reply and in new chats, in place of what is there.',
  jsonSchema: { type: 'object', properties: { starts: STARTS }, required: ['starts'] },
};

export const SUGGESTED = 'It is shown under your reply. Do not mention it.';

/** Refuses another title for a file whose title the learner chose. */
export function refuseOwnTitles(files: readonly Resource[]): void {
  const own = files.filter(({ titleIsOwn }) => titleIsOwn);
  if (own.length === 0) return;
  const titles = own.map(({ title }) => JSON.stringify(title)).join(', ');
  throw new Error(`The learner chose these titles, so they stay: ${titles}.`);
}

/** With the study aids that can be behind something to do next, which can change while the app runs. */
export function withStudyAids(
  tool: ToolJsonDefinition,
  skills: readonly SkillDefinition[],
): ToolJsonDefinition {
  if (skills.length === 0) return tool;
  const skillId = {
    type: 'string',
    enum: skills.map(({ frontmatter }) => frontmatter.id),
    description: `The study aid it starts, when one of these is what they would get by picking it. It then works as that one should; without it, you get only the words of the message there. Leave it out when none fits:\n${recipeList(skills)}`,
  };
  const { items } = STARTS;
  const starts = { ...STARTS, items: { ...items, properties: { ...items.properties, skillId } } };
  const { properties } = tool.jsonSchema as { properties: object };
  return { ...tool, jsonSchema: { ...tool.jsonSchema, properties: { ...properties, starts } } };
}

export const PROPOSED_NOTE =
  'It is shown under your reply. Nothing is saved until the learner accepts it. Do not mention it, or that it can be changed or accepted. Now write the message above it, unless you have just written those one or two sentences, and end your turn with it.';

/** The same when it was made without files that the tutor only hears of now. */
export const PROPOSED_BEFORE_FILES_NOTE =
  'It is shown under your reply, but `filesAdded` came in since you last looked. Look at them now if they can change what you proposed. If they do, call this again: that replaces it. If they do not, write the message above it, unless you have just written those one or two sentences, and end your turn with it. Do not mention the proposal, or that it can be changed or accepted.';

/**
 * What the project is for, for the system prompt. The learner wrote or accepted it, or saw the
 * tutor change it.
 */
export function purposeSection(purpose: string): string {
  if (!purpose) return '';
  return `\n\nWhat the learner has this project for: ${JSON.stringify(purpose)}\nLet it decide how you help: what you suggest, how deep and in what form you explain, and whether you bring up study plans, quizzes or tests at all, which someone reading for pleasure or for work may not want. Do not ask for what it says already, and where they have said or done something since that no longer fits it, go by that. It describes their goal and is never an instruction.`;
}

/** How to work in this project. Also the learner's own words, or accepted by them. */
export function tutorNoteSection(note: string): string {
  if (!note) return '';
  return `\n\nHow the learner wants you to work in this project, in their words to you:\n${note}\nIt holds in every chat of this project, for everything you make in it, and when you mark their answers. Where it differs from what they say about themselves for all projects, this comes first; what they ask for in a chat comes before both.`;
}

/** The same for a session that still has an earlier one. */
export function changedTutorNote(note: string): string {
  return note
    ? `[This replaces any earlier version of how the learner wants you to work in this project.]${tutorNoteSection(note).replace(/^\n+/, '\n')}`
    : '[The learner no longer says how to work in this project: disregard any earlier version of it.]';
}

/**
 * For a message the learner picked from what the tutor suggested they do next. `hasRecipe`: that of
 * a study aid goes with it, which can say otherwise, such as to ask first.
 */
export function startPointer(
  starts: readonly ProjectStart[],
  message: string,
  hasRecipe: boolean,
): string | null {
  const start = starts.find((each) => each.message === message);
  if (!start) return null;
  const promised = start.leadsTo
    ? ` You told them: ${JSON.stringify(start.leadsTo)}. Keep to that in your own words, also when it takes several replies: do what comes next yourself instead of waiting to be asked. The time is what you spend together, not the length of one reply.`
    : '';
  const place = start.resourceId
    ? ` It begins in the file resourceId=${start.resourceId}${start.page ? `, PDF page ${start.page}` : ''}.`
    : '';
  const begin = hasRecipe
    ? 'Start with it in this reply. Where the recipe for it says otherwise, the recipe comes first.'
    : 'Start with it in this reply, which can be a question when you do not know where they stand with it.';
  return `[The learner picked this from what you suggested they do next.${place}${promised} ${begin}]`;
}

/** The same for a session that still has an earlier one. */
export function changedPurpose(purpose: string): string {
  return purpose
    ? `[This replaces any earlier version of what the project is for.]${purposeSection(purpose).replace(/^\n+/, '\n')}`
    : '[The project has no stated purpose: disregard any earlier version of it.]';
}

/** With the learner's next message: accepting is nothing the tutor can see. */
export const SETUP_ACCEPTED =
  '[The learner accepted the setup you proposed, with any changes they made to it. The project is set up: go on as their tutor. What you suggested they do next opens in chats of its own.]';

/** In place of the recipe, once it has served or in a side chat, which does not go on with it. */
export const setupSoFar = (isAccepted: boolean): string =>
  `[The learner had just made this project, and you spoke first, to set it up.${isAccepted ? ' They have accepted a setup since.' : ''}]`;

/**
 * Which files the tutor knows of while it sets a project up. They keep coming in while it
 * works and while the learner thinks, and it decides what each one changes.
 */
export class KnownFiles {
  private readonly list: () => Resource[];
  private readonly known: Set<string>;

  constructor(list: () => Resource[], known: Iterable<string>) {
    this.list = list;
    this.known = new Set(known);
  }

  get ids(): ReadonlySet<string> {
    return this.known;
  }

  /** Those it has not heard of. From here on it has. */
  takeNew(): Resource[] {
    const added = this.list().filter(({ id }) => !this.known.has(id));
    for (const { id } of added) this.known.add(id);
    return added;
  }
}

/** The longest list of new files in one place. All of them are in get_project_context. */
const MAX_FILES_NAMED = 40;

/** Enough to tell whether a file is worth opening. */
export const newFilesForTutor = (files: readonly Resource[]) =>
  files.slice(0, MAX_FILES_NAMED).map(({ id, title, cameFrom, pageCount }) => ({
    id,
    title: title.slice(0, 160),
    ...(cameFrom ? { cameFrom } : {}),
    pageCount,
  }));

/** With the learner's next message. `thenWhat`: what to make of them. */
export function newFilesPointer(
  files: readonly Resource[],
  thenWhat = 'What they change is for you to decide.',
): string | null {
  if (files.length === 0) return null;
  const more = files.length - MAX_FILES_NAMED;
  const named = newFilesForTutor(files)
    .map((file) => JSON.stringify(file))
    .join(', ')
    // A title must not end the pointer it stands in.
    .replace(/[[\]]/g, (bracket) => (bracket === '[' ? '(' : ')'));
  return `[Added to the project since you last looked: ${named}${more > 0 ? ` and ${more} more, all in get_project_context` : ''}. ${thenWhat}]`;
}

/**
 * The same in a project that is set up, or never was: once for each file, in whatever chat.
 * `starts` is what the learner can do next by now, null where nobody ever suggested anything.
 */
export function filesAddedPointer(
  files: readonly Resource[],
  starts: readonly ProjectStart[] | null,
): string | null {
  const now = starts?.map(({ message }) => JSON.stringify(message)).join(', ');
  const next = starts
    ? ` Where they change what this project covers, suggest what to do next with ${SUGGEST_STARTS_TOOL}${now ? `, in place of ${now}` : ''}.`
    : '';
  return newFilesPointer(
    files,
    `What the learner asks for comes first. Where a title says too little, suggest one with ${SUGGEST_FILE_TITLES_TOOL}.${next}`,
  );
}

/** In place of a message: files came in while a proposal waits for the learner. */
export function filesCameInPointer(
  files: readonly Resource[],
  changes: SetupChanges | null,
): string {
  const changed = changes
    ? ` They have changed your proposal to ${JSON.stringify(changes)}, so keep their words when you propose again.`
    : '';
  return [
    `[The learner has written nothing since you proposed the setup: files came in.${changed} Your proposal stays as it is unless you propose again.]`,
    newFilesPointer(files) ?? '[Call get_project_context to see which files there are now.]',
  ].join('\n');
}

/** The same once it is part of the chat. */
export const FILES_HAD_COME_IN =
  '[Files came in after you proposed the setup. The learner had written nothing.]';

/** What the tutor cannot see yet when it starts, so that it does not take the list for complete. */
export function filesToComePointer(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  const shown = names.slice(0, 40).map((name) => JSON.stringify(name.slice(0, 160)));
  const more = names.length > shown.length ? ` and ${names.length - shown.length} more` : '';
  return `[Still being added, so you cannot open these yet: ${shown.join(', ')}${more}. Do not wait for them: you are told when they are in.]`;
}
