import { expect, it } from 'vite-plus/test';
import { inParagraphs } from './paragraphs.ts';
import { SetupProposalSchema } from './project-setup.ts';
import { UpdatePurposeToolInputSchema } from './purpose.ts';

it('parts paragraphs, and leaves lists and breaks as the learner made them', () => {
  for (const [text, expected] of [
    ['One.\nTwo.\r\nThree.', 'One.\n\nTwo.\n\nThree.'],
    ['One.\n \n\nTwo.  ', 'One.\n\nTwo.'],
    [
      '- maths\n  - algebra\n  - analysis\n- French',
      '- maths\n  - algebra\n  - analysis\n- French',
    ],
    ['1. read\n   twice\n2. speak\nMostly verbs.', '1. read\n   twice\n2. speak\n\nMostly verbs.'],
    ['By June:\n- read', 'By June:\n- read'],
    ['By June.\\\nMostly verbs.', 'By June.\\\nMostly verbs.'],
    ['One.\n    Two.', 'One.\n\nTwo.'],
    [
      'When:\n| a | b |\n| - | - |\n> One.\n> Two.',
      'When:\n\n| a | b |\n| - | - |\n\n> One.\n> Two.',
    ],
  ] as const) {
    expect(inParagraphs(text), text).toBe(expected);
    expect(inParagraphs(expected), 'again').toBe(expected);
  }
});

it('holds for all that the tutor writes about a project', () => {
  const purpose = '- maths\n  - algebra\nBy June.';
  const expected = '- maths\n  - algebra\n\nBy June.';
  expect(UpdatePurposeToolInputSchema.parse({ purpose }).purpose).toBe(expected);
  const starts = [{ message: 'Read with me' }];
  const proposal = SetupProposalSchema.parse({ name: 'A', purpose, tutorNote: 'B\nC', starts });
  expect(proposal).toMatchObject({ purpose: expected, tutorNote: 'B\n\nC' });
});
