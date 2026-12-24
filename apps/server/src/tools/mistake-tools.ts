import {
  type Artifact,
  ErrorTypeSchema,
  LOG_MISTAKE_TOOL,
  MISTAKE_MAX_TO_DO,
  MISTAKE_RIGHT_MAX_CHARS,
  MISTAKE_SAID_MAX_CHARS,
  PASSAGE_QUOTE_MAX_CHARS,
  type ToolJsonDefinition,
  UPDATE_MISTAKE_TOOL,
} from '@fairuz/contracts';
import { mistakeOf, type NotShown } from '../mistakes/mistake-service.ts';

/** What one point of a mistake is made of. */
const POINT = {
  said: {
    type: 'string',
    maxLength: MISTAKE_SAID_MAX_CHARS,
    description:
      'What they said, wrote or chose that shows it, and only that part of it, in their own words, such as “a nonzero scalar”. What was an answer to a question gets what it was about, so that it can be read by itself. Leave it out when there is nothing to quote.',
  },
  right: {
    type: 'string',
    maxLength: MISTAKE_RIGHT_MAX_CHARS,
    description:
      'What holds instead, said to them in one short sentence that says one thing, such as “$0$ can be an eigenvalue: only the vector must be nonzero.” No example, no reason and no second thing: these belong in the chat, or in a point of their own. For something to know by heart: what helps to keep it, such as a pattern it follows or what they mixed it up with, without the answer.',
  },
  recall: {
    type: 'object',
    description:
      'Only for what has to be known by heart, such as a word of another language, a date, a name or a fixed rule: then the page has them try it again. Leave it out for anything that can be understood, also in the same subject.',
    properties: {
      ask: { type: 'string', description: 'The question, which must not give the answer away' },
      answer: { type: 'string', description: 'The answer and nothing else, as short as it can be' },
      also: {
        type: 'array',
        items: { type: 'string' },
        description: 'Other ways to write it that are just as right, such as “6 years”',
      },
      place: {
        type: 'object',
        description: 'Where their file has it: these words are covered there until they have tried',
        properties: {
          resourceId: { type: 'string' },
          pageNum: { type: 'number' },
          words: { type: 'string', description: 'The answer as it stands on that page' },
        },
        required: ['resourceId', 'pageNum', 'words'],
      },
    },
    required: ['ask', 'answer'],
  },
} as const;

const TO_DO = {
  type: 'array',
  maxItems: MISTAKE_MAX_TO_DO,
  description:
    'What would help them with just this, two or three things and the one that matters most first. Something to read in their files, on pages you have read; a study aid, by its `recipe`; or something that is in the project already, by its `itemId`. A study aid is only made once they ask for it. Take one where doing it shows more than reading, such as something they can turn or drag for an idea that is hard to picture. A quiz is always on the page, so leave it out here. None is fine, as for something to know by heart.',
  items: {
    type: 'object',
    properties: {
      what: {
        type: 'string',
        maxLength: 160,
        description:
          'What to do, said to them in a few words that begin with a verb: “Read the definition again, word by word”, “Flatten the plane, and watch which vectors end up at $0$”. It must not give away what they had wrong, which can be covered while they think about it.',
      },
      resourceId: { type: 'string', description: 'With `pageNum`: something to read' },
      pageNum: { type: 'number', description: 'The PDF page' },
      firstWords: {
        type: 'string',
        maxLength: PASSAGE_QUOTE_MAX_CHARS,
        description:
          'The first 5 to 10 words of the passage, copied as they are on the page. It is shown to them.',
      },
      lastWords: { type: 'string', maxLength: PASSAGE_QUOTE_MAX_CHARS },
      recipe: { type: 'string', description: 'The id of a study aid from the list you have' },
      itemId: { type: 'string', description: 'The id of an activity, a map or anything else' },
    },
    required: ['what'],
  },
} as const;

const TOPIC = {
  type: 'string',
  maxLength: 120,
  description:
    'The name of its page: the idea it is about and not the question it came up in, in a few words and their language, such as “What makes a number an eigenvalue”. For something to know by heart it must not have the answer in it.',
} as const;

export const MISTAKE_TOOLS: ToolJsonDefinition[] = [
  {
    name: LOG_MISTAKE_TOOL,
    description:
      'Flag a mistake of the learner’s that deserves work of its own. It gets a page in their list, with each thing that is wrong as a point of its own, what they can do about it, a place to explain the idea in their own words and a quiz. Do it without being asked, in one of two cases only: they misunderstand something, so that it would trip them up again, or the same thing keeps going wrong. It can show in what they say here, in work they hand in, in the answers of a quiz, or in what they tell you they keep getting wrong. One mistake is about one idea, with everything that is wrong about it: one sentence of theirs can have two things wrong. Not for a slip, a typo, a single wrong answer that a sentence from you settles, or something they have not come to yet. Look at get_weak_spots first: when one about the same idea is there, open or put away, add to it with update_mistake instead. What belongs only to the same chapter is not the same idea. At most one or two in a reply. It is shown under your reply, so do not announce it or repeat what it says.',
    jsonSchema: {
      type: 'object',
      properties: {
        errorType: {
          type: 'string',
          enum: ErrorTypeSchema.options,
          description:
            'What is behind it. fact_or_rule_recall: did not remember a fact, term or rule. prerequisite_gap: something this builds on is missing. approach_selection: chose the wrong method or way in. conceptual_confusion: misunderstands an idea, or mixes two up. execution_slip: knew how, and slipped, again and again.',
        },
        topic: TOPIC,
        points: {
          type: 'array',
          minItems: 1,
          description:
            'Each thing that is wrong, by itself. Two that go wrong in one sentence are two points.',
          items: { type: 'object', properties: POINT, required: ['right'] },
        },
        toDo: TO_DO,
      },
      required: ['errorType', 'topic', 'points'],
    },
  },
  {
    name: UPDATE_MISTAKE_TOOL,
    description:
      'Keep a mistake from get_weak_spots as things are now. When the same thing goes wrong again, add what they said this time to its point. When something else about the same idea goes wrong, add a point. When they get a point right by themselves, clear it: `cleared: true`. Also for what is to be put right on the page, and for what they can do about it. Send only what changes: the rest stays, and so does what they did there. Put the mistake as a whole away with `resolved: true` once they have shown that they no longer make it: they got it right by themselves, with no hint and without the answer before them, in new cases and best on a later day than the mistake. That you explained it, that they explained it well once, or that they say they understand, does not show it yet. Then say in your reply, in a few words, which one you put away. A mistake that was put away is opened again by itself when something about it goes wrong; set `resolved` to false when they ask for it.',
    jsonSchema: {
      type: 'object',
      properties: {
        mistakeId: { type: 'string' },
        resolved: { type: 'boolean' },
        topic: { ...TOPIC, description: 'A better name for its page, when it is about more now' },
        points: {
          type: 'array',
          description: 'Those that change, by their `id`, and new ones without an `id`',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Of a point that is there, such as “p2”' },
              ...POINT,
              cleared: {
                type: 'boolean',
                description:
                  'True once they said it right by themselves. New words in `said` open it again.',
              },
            },
          },
        },
        toDo: {
          ...TO_DO,
          description: `The whole list as it is to be, in the place of the one that is there. ${TO_DO.description}`,
        },
      },
      required: ['mistakeId'],
    },
  },
];

/** By which the tutor can change them later. */
export const pointIds = (page: Artifact) =>
  mistakeOf(page)?.points.map(({ id, right }) => ({ id, right }));

/** What the tutor is told of what the page can't show. */
export const describeNotShown = (notShown: readonly NotShown[]) =>
  notShown.length > 0
    ? {
        notShown,
        note: `The learner can’t be shown these: put them right with ${UPDATE_MISTAKE_TOOL}, sending all of \`toDo\` again, or the point by its \`id\` with its whole \`recall\`. Leave out what still does not work.`,
      }
    : {};
