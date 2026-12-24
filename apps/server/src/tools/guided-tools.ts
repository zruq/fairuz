import {
  GUIDE_READING_TOOL,
  GUIDED_MAX_NOTES,
  GUIDED_MAX_PARTS,
  GUIDED_NOTE_MAX_CHARS,
  type GuidedReading,
  PASSAGE_QUOTE_MAX_CHARS,
  type ToolJsonDefinition,
} from '@fairuz/contracts';
import type { NotFound } from '../guided/guided-reading-service.ts';

const END = {
  lastWords: {
    type: 'string',
    maxLength: PASSAGE_QUOTE_MAX_CHARS,
    description:
      'The last 5 to 10 words of the part, copied as they stand on its last page, in its language. Prefer plain words to formulas, and take enough of them to occur only once on that page. Leave out when it ends with the page.',
  },
  endsAt: {
    type: 'number',
    description:
      'Instead of words, where the page has no text (a scan): how far down its last page it ends, 0 to 1',
  },
};

/** Reading a chapter together with the learner, part by part. */
export const GUIDED_TOOLS: ToolJsonDefinition[] = [
  {
    name: GUIDE_READING_TOOL,
    description:
      'Read something together with the learner, part by part: when they ask you to guide them through a chapter, to read it with them or to go through it together. Get the recipe read-together first unless this chat has it, and read every page yourself before you call this. It opens the pages at the first part, shows above them what to look for, with a button to go on, and sets your mark in the margin where each part ends; you speak again whenever they go on. A new reading needs resourceId, title and parts. Later calls in the same chat change it, and need only what changes: notes to add, answers to keep, or the parts still to come.',
    jsonSchema: {
      type: 'object',
      properties: {
        resourceId: { type: 'string', description: 'The file' },
        title: { type: 'string', description: 'What is read, by its own name in the file' },
        parts: {
          type: 'array',
          maxItems: GUIDED_MAX_PARTS,
          description:
            'In the order of the file. Each ends where an idea ends, and the next begins there.',
          items: {
            type: 'object',
            properties: {
              title: {
                type: 'string',
                description:
                  'The heading it has in the file, or else a few words that give nothing away',
              },
              fromPage: { type: 'number', description: 'PDF page it begins on' },
              toPage: { type: 'number', description: 'PDF page it ends on' },
              ...END,
              lookFor: {
                type: 'string',
                description:
                  'One short question or thing to read it with, in the learner’s language, e.g. “What does he mean by war?”. It stands above the page. Never what they will find.',
              },
              question: {
                type: 'string',
                description:
                  'Only where the rest depends on this part, or readers usually go wrong: one question for you to ask at its end. Most parts have none.',
              },
            },
            required: ['title', 'fromPage', 'toPage', 'lookFor'],
          },
        },
        fromPart: {
          type: 'number',
          description:
            'To make the parts still to come anew: `parts` take the place of this one (from 1) and all after it. The notes that wait in those go with them, so send again what still fits. Leave out for a new reading, and when you send no parts.',
        },
        notes: {
          type: 'array',
          maxItems: GUIDED_MAX_NOTES,
          description:
            'What you say about a passage, in its margin. Few: none on easy pages. Each shows when they get to its part.',
          items: {
            type: 'object',
            properties: {
              pageNum: { type: 'number', description: 'PDF page' },
              firstWords: {
                type: 'string',
                maxLength: PASSAGE_QUOTE_MAX_CHARS,
                description:
                  'The first words of the passage it is about, copied as they are on the page. A passage is short: a few words, at most a sentence.',
              },
              lastWords: {
                type: 'string',
                maxLength: PASSAGE_QUOTE_MAX_CHARS,
                description: 'Its last words. Leave out when firstWords is the whole passage.',
              },
              bbox: {
                type: 'object',
                description:
                  'Instead of words, for a figure or a page without text: the part of the page, 0..1 from its top left corner',
                properties: {
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                },
                required: ['x', 'y', 'width', 'height'],
              },
              picture: {
                type: 'number',
                description:
                  'Instead of words, for a picture in a file that is text, which takes no bbox: 3 for `picture:3`',
              },
              note: {
                type: 'string',
                maxLength: GUIDED_NOTE_MAX_CHARS,
                description:
                  'One or two sentences in the learner’s language. Markdown and $math$ are fine.',
              },
            },
            required: ['pageNum', 'note'],
          },
        },
        ends: {
          type: 'array',
          description: 'To put right where a part ends, for one that was not found',
          items: {
            type: 'object',
            properties: { part: { type: 'number', description: 'From 1' }, ...END },
            required: ['part'],
          },
        },
        keepAnswers: {
          type: 'array',
          description:
            'What the learner said about the passage of a note of yours, when it is worth finding again there: their own words, without changing them',
          items: {
            type: 'object',
            properties: { noteId: { type: 'string' }, words: { type: 'string' } },
            required: ['noteId', 'words'],
          },
        },
        offers: {
          type: 'array',
          maxItems: 2,
          items: { type: 'string' },
          description:
            'One or two things they may want to say to you once it is read, in their words and fitted to this text, e.g. “What did people say when it came out?” or “Give me two exercises to try”',
        },
        next: {
          type: 'object',
          description: 'What comes after it in the file, such as the next chapter',
          properties: {
            title: { type: 'string', description: 'By its own name' },
            page: { type: 'number', description: 'PDF page it begins on' },
          },
          required: ['title', 'page'],
        },
      },
    },
  },
];

export function describeGuided(
  { parts, at }: GuidedReading,
  notFound: readonly NotFound[],
  begins: boolean,
) {
  return {
    parts: parts.map(({ title, from, to, end, waiting, noteIds }, i) => ({
      part: i + 1,
      title,
      pages: from === to ? `${from}` : `${from}-${to}`,
      ends: end ? 'at your mark' : 'with its last page',
      ...(noteIds.length > 0 ? { noteIds } : {}),
      ...(waiting.length > 0 ? { notesWaiting: waiting.length } : {}),
    })),
    ...(notFound.length > 0
      ? {
          notFound,
          fix: 'Call guide_reading once more with only these put right (`ends`, `notes`). What still is not found after that can stay out.',
        }
      : {}),
    note: !begins
      ? `They are at part ${at + 1}.`
      : at === 0
        ? 'It is open before them at the first part. Now say your first words, as the recipe has it.'
        : `Part ${at + 1} is open before them. Now say what helps them read it.`,
  };
}
