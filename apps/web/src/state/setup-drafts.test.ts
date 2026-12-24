import {
  ASK_LEARNER_TOOL,
  PROJECT_SETUP_SKILL,
  PROPOSE_SETUP_TOOL,
  type SetupProposal,
  type ThreadMessage,
} from '@fairuz/contracts';
import { expect, it } from 'vite-plus/test';
import {
  openSetupDraft,
  setSetupDraft,
  setSetupHeard,
  setupChanges,
  setupChoices,
} from './setup-drafts.ts';

const FIRST: SetupProposal = {
  name: 'Roads',
  purpose: 'An essay',
  tutorNote: '',
  fileTitles: [
    { resourceId: 'r1', title: 'Via Appia' },
    { resourceId: 'r2', title: 'Milestones' },
  ],
  starts: [{ message: 'Begin', leadsTo: '' }],
};
const SECOND: SetupProposal = {
  name: 'Roads, by May',
  purpose: 'An essay due in May',
  tutorNote: '',
  fileTitles: [
    { resourceId: 'r1', title: 'The Via Appia' },
    { resourceId: 'r3', title: 'Syllabus' },
  ],
  starts: [{ message: 'Plan', leadsTo: '' }],
};

let made = 0;
const message = (role: 'user' | 'assistant', more: Partial<ThreadMessage>): ThreadMessage => ({
  id: `m${++made}`,
  threadId: 't',
  role,
  content: '',
  captureIds: [],
  pictures: {},
  drawingIds: [],
  artifactIds: [],
  steps: [],
  quizRef: null,
  answerRef: null,
  workRef: null,
  reports: [],
  skillId: null,
  citedResourceId: null,
  turnId: null,
  stopReason: null,
  createdAt: '2026-12-23T10:00:00.000Z',
  ...more,
});
const unspoken = () => message('user', { skillId: PROJECT_SETUP_SKILL });
const proposing = (input: SetupProposal) =>
  message('assistant', { steps: [{ toolName: PROPOSE_SETUP_TOOL, input, isError: false }] });

/** The tutor proposed something, then looked at files that came in, and proposed something else. */
function lookedAt() {
  const [a, b] = [proposing(FIRST), proposing(SECOND)];
  return { a: a.id, b: b.id, messages: [unspoken(), a, unspoken(), b] };
}

it('opens a proposal as it was made, or as the learner left it', () => {
  const { a, b, messages } = lookedAt();
  expect(openSetupDraft(a, FIRST, messages)).toBe(FIRST);
  expect(openSetupDraft(b, SECOND, messages)).toBe(SECOND);
  expect(setupChanges(b, SECOND)).toBeNull();
  const mine = { ...SECOND, name: ' ', purpose: ' A talk ' };
  setSetupDraft(b, mine);
  expect(openSetupDraft(b, SECOND, messages)).toBe(mine);
  expect(setupChoices(b, SECOND)).toMatchObject({ name: SECOND.name, purpose: 'A talk' });
});

it('keeps what the learner changed while the tutor looked at new files', () => {
  const { a, b, messages } = lookedAt();
  const told = { ...FIRST, name: 'My roads' };
  setSetupDraft(a, told);
  expect(setupChanges(a, FIRST)).toMatchObject({ name: 'My roads', purpose: 'An essay' });
  setSetupHeard(a, told);
  setSetupDraft(a, {
    ...told,
    tutorNote: 'Be brief',
    fileTitles: [
      { resourceId: 'r1', title: 'Appian Way' },
      { resourceId: 'r2', title: 'Milestones' },
    ],
  });

  const next = openSetupDraft(b, SECOND, messages);
  expect(next).toEqual({
    ...SECOND,
    // The tutor had heard of the name, and made its own of it.
    tutorNote: 'Be brief',
    fileTitles: [
      { resourceId: 'r3', title: 'Syllabus' },
      { resourceId: 'r1', title: 'Appian Way' },
    ],
  });
  expect(setupChoices(b, SECOND)).toEqual(next);
  expect(setupChanges(b, SECOND)?.tutorNote).toBe('Be brief');
});

it('keeps nothing of a proposal the learner answered in words, or that a question replaced', () => {
  for (const between of [
    message('user', { content: 'Shorter' }),
    message('assistant', {
      steps: [
        {
          toolName: ASK_LEARNER_TOOL,
          input: { questions: [{ question: 'Which exam?' }] },
          isError: false,
        },
      ],
    }),
  ]) {
    const [a, b] = [proposing(FIRST), proposing(SECOND)];
    setSetupDraft(a.id, { ...FIRST, name: 'My roads' });
    expect(openSetupDraft(b.id, SECOND, [unspoken(), a, between, b])).toBe(SECOND);
  }
});
