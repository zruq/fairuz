import { REVIEW_WORK_TOOL, type ToolJsonDefinition } from '@fairuz/contracts';

/** Only in the chat of something that the learner works on step by step. */
export const REVIEW_WORK: ToolJsonDefinition = {
  name: REVIEW_WORK_TOOL,
  description:
    'Say what you think of the work the learner handed in for the step they are at: whether it is right, and for a note a mark for each line you can judge, which shows beside that line. Look at the work first. Then tell them in your reply.',
  jsonSchema: {
    type: 'object',
    properties: {
      right: { type: 'boolean', description: 'Nothing in it is left to correct' },
      marks: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            line: {
              type: 'string',
              description: 'One whole line of their note, word for word as it stands there',
            },
            ok: { type: 'boolean', description: 'True for a tick, false to look at it again' },
          },
          required: ['line', 'ok'],
        },
      },
    },
    required: ['right'],
  },
};
