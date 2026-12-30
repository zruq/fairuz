import {
  GUIDE_READING_TOOL,
  GUIDED_MAX_PARTS,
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
      'Read something together with the learner, part by part: when they ask you to guide them through a chapter, to read it with them or to go through it together. Get the recipe read-together first unless this chat has it, and read every page yourself before you call this. It opens the pages at the first part, shows above them what to look for, with a button to go on, and sets your mark in the margin where each part ends; you speak again whenever they go on. A new reading needs resourceId, title and parts. What you say at a passage goes there with comment_on_passages, after this. Later calls in the same chat change it, and need only what changes, such as the parts still to come.',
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
            'To make the parts still to come anew: `parts` take the place of this one (from 1) and all after it. Leave out for a new reading, and when you send no parts.',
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
    parts: parts.map(({ title, from, to, end }, i) => ({
      part: i + 1,
      title,
      pages: from === to ? `${from}` : `${from}-${to}`,
      ends: end ? 'at your mark' : 'with its last page',
    })),
    ...(notFound.length > 0
      ? {
          notFound,
          fix: 'Call guide_reading once more with only these put right. What still is not found after that can stay out.',
        }
      : {}),
    note: !begins
      ? `They are at part ${at + 1}.`
      : at === 0
        ? 'It is open before them at the first part. Now go on as the recipe has it: your comments, then your first words.'
        : `Part ${at + 1} is open before them. Now say what helps them read it.`,
  };
}
