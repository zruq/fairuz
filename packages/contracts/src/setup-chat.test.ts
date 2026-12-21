import { describe, expect, it } from 'vite-plus/test';
import type { MessageStep, ThreadMessage } from './domain.ts';
import { PROJECT_SETUP_SKILL, PROPOSE_SETUP_TOOL } from './project-setup.ts';
import { ASK_LEARNER_TOOL } from './questions.ts';
import { hasSpoken, standingProposal } from './setup-chat.ts';

const message = (role: 'user' | 'assistant', more: Partial<ThreadMessage>): ThreadMessage => ({
  id: 'm',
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
const says = (content: string) => message('user', { content });
const unspoken = message('user', { skillId: PROJECT_SETUP_SKILL });
const reply = (id: string, ...steps: MessageStep[]) =>
  message('assistant', { id, content: 'Here.', steps });
const proposing = (name: string, isError = false): MessageStep => ({
  toolName: PROPOSE_SETUP_TOOL,
  input: { name, purpose: 'An essay', starts: ['Begin'] },
  isError,
});
const asking: MessageStep = {
  toolName: ASK_LEARNER_TOOL,
  input: { questions: [{ question: 'Why?' }] },
  isError: false,
};
const standing = (...messages: ThreadMessage[]) => standingProposal(messages)?.reply.id ?? null;

describe('the proposal that waits for the learner', () => {
  const first = [unspoken, reply('a', proposing('Roads'))];

  it('is the last one, until the learner writes', () => {
    expect(standing()).toBeNull();
    expect(standing(unspoken)).toBeNull();
    expect(standing(unspoken, reply('q', asking))).toBeNull();
    expect(standing(...first)).toBe('a');
    expect(standing(...first, says('Shorter'))).toBeNull();
    expect(standing(...first, says('Shorter'), reply('b', proposing('Rome')))).toBe('b');
    expect(standing(...first, says('Why?'), reply('b'))).toBeNull();
  });

  it('stays when files came in that change nothing', () => {
    expect(standing(...first, unspoken)).toBe('a');
    expect(standing(...first, unspoken, reply('b'))).toBe('a');
    expect(standing(...first, unspoken, reply('b', proposing('Rome', true)))).toBe('a');
  });

  it('is the accepted one until the learner writes, whatever the tutor still proposed', () => {
    const late = [...first, unspoken, reply('b', proposing('Rome'))];
    expect(standingProposal(late, 'a')?.reply.id).toBe('a');
    expect(standingProposal(late, 'b')?.reply.id).toBe('b');
    expect(standingProposal(late, 'elsewhere')?.reply.id).toBe('b');
    const wentOn = [...late, says('One more thing')];
    expect(standingProposal(wentOn, 'a')).toBeNull();
    expect(standingProposal([...wentOn, reply('c', proposing('Gaul'))], 'a')?.reply.id).toBe('c');
  });

  it('gives way to another, or to a question about those files', () => {
    expect(standing(...first, unspoken, reply('b', proposing('Rome')))).toBe('b');
    expect(standing(...first, unspoken, reply('b', asking))).toBeNull();
  });
});

describe('hasSpoken', () => {
  it('counts what the learner wrote only', () => {
    expect(hasSpoken([unspoken, reply('a')])).toBe(false);
    expect(hasSpoken([unspoken, reply('a'), says('Hi')])).toBe(true);
  });
});
