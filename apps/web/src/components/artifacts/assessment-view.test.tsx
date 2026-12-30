// @vitest-environment jsdom
import {
  type AiChoice,
  type AssessmentPayload,
  AssessmentPayloadSchema,
  type AssessmentRun,
  type ProviderDescriptor,
  type SkillDefinition,
  type Thread,
  type ThreadDetailResult,
} from '@fairuz/contracts';
import { describe, expect, it, vi } from 'vite-plus/test';
import { deckItem, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { useThreadsData } from '../../state/use-workbench-data.ts';
import { AssessmentView } from './assessment-view.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({
    navigate: () => Promise.resolve(),
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
setUpWindow();

const opus: AiChoice = { providerId: 'claude_code', model: 'opus', effort: 'high' };
const provider = (id: AiChoice['providerId']) =>
  ({
    id,
    displayName: id,
    capabilities: { modelSelection: true },
    health: { providerId: id, available: true, authStatus: 'ready', warnings: [] },
  }) as unknown as ProviderDescriptor;
const payload = AssessmentPayloadSchema.parse({
  items: [{ id: 'q1', kind: 'free_response', prompt: 'Who pushes harder?' }],
});

/** Beside it are the chats of the project, as in the sidebar. */
function Page({ quiz, skillId }: { quiz: AssessmentPayload; skillId: string | null }) {
  useThreadsData('p');
  return (
    <AssessmentView
      projectId="p"
      artifactId="art"
      title="Newton"
      skillId={skillId}
      payload={quiz}
    />
  );
}

/** Hands a quiz in while Settings have another AI: which one is to mark it, and what its chat gets. */
async function handIn(
  threadId: string | null,
  quiz = payload,
  said: object[] = [],
  listTakenQuizzes: FairuzRpcClient['listTakenQuizzes'] = async () => [],
  skillId: string | null = 'decks/make',
) {
  const messages: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
  const run = {
    id: 'run',
    projectId: 'p',
    artifactId: 'art',
    status: 'in_progress',
    itemIds: null,
    items: payload.items.map((item) => ({ ...item, questionId: 'v1' })),
    answers: {},
    elapsedSeconds: 0,
    createdAt: '2026-12-26T10:00:00.000Z',
    updatedAt: '2026-12-26T10:00:00.000Z',
    submittedAt: null,
  } as AssessmentRun;
  const thread = { id: 'chat', projectId: 'p', title: 'Forces', scope: 'project', ai: opus };
  const result = { run, attempts: [], history: [], sketches: {}, threadId };
  let sent: Partial<AiChoice> = {};
  const { host } = await show(
    [
      deckItem({ id: 'deck_1', title: 'Forces by heart' }),
      deckItem({ id: 'deck_2', title: 'Masses' }),
    ],
    <Page quiz={quiz} skillId={skillId} />,
    {},
    {
      listProviders: async () => ({
        providers: [provider('antigravity_cli'), provider('claude_code')],
      }),
      getCurrentQuizRun: async () => result,
      listThreads: async () => (threadId ? [thread as Thread] : []),
      listTakenQuizzes,
      listSkills: async () => ({
        skills: [
          {
            frontmatter: { id: 'decks/make' },
            plugin: { id: 'decks', tools: ['decks_make'], takesReplies: { called: 'deck' } },
          },
          { frontmatter: { id: 'diagnostic-quiz' } },
        ] as unknown as SkillDefinition[],
        warnings: [],
      }),
      saveQuizAnswers: async () => run,
      submitQuizRun: async ({ providerId, model, effort }) => {
        sent = { providerId, model, effort };
        return { ...result, run: { ...run, status: 'submitted' } };
      },
      getThread: async () =>
        ({
          thread,
          messages: said,
          captures: [],
          queuedCaptureIds: [],
        }) as unknown as ThreadDetailResult,
      createThread: async () => thread as Thread,
      sendMessage: async (input) => {
        messages.push(input);
        return {
          turnId: 'turn',
          userMessage: { id: 'm', role: 'user', steps: [], captureIds: [] } as never,
        };
      },
    },
  );
  await settle();
  const button = [...host.querySelectorAll('button')].find(({ textContent }) =>
    textContent?.includes('Submit'),
  );
  await settle(() => button!.click());
  await settle();
  await settle();
  await settle();
  const press = (label: string) =>
    settle(() =>
      [...host.querySelectorAll('button')]
        .find(({ textContent }) => textContent === label)
        ?.click(),
    );
  return { marker: sent, messages, press, text: () => host.textContent };
}

it('has a quiz marked by the AI of the chat that made it, or by the usual one without it', async () => {
  const { marker, messages } = await handIn('chat');
  expect(marker).toEqual(opus);
  // Practice: the tutor hears of it with the next message.
  expect(messages).toEqual([]);
  expect((await handIn(null)).marker.providerId).toBe('antigravity_cli');
});

it.each([
  ['a next step', { ...payload, nextStep: 'Kernels or groups' }],
  ['something to find out', { ...payload, mode: 'diagnostic' as const }],
])(
  'takes the result of one with %s back to its chat, and not in the learner’s name',
  async (_, quiz) => {
    const { messages } = await handIn('chat', quiz);
    expect(messages).toMatchObject([
      { threadId: 'chat', content: '', quizRef: { artifactId: 'art', runId: 'run' } },
    ]);
  },
);

it('brings the result only once what it is a quiz of has taken it in', async () => {
  const taken = Promise.withResolvers<[]>();
  const ask = vi.fn(() => taken.promise);
  const { messages } = await handIn('chat', { ...payload, nextStep: 'Kernels or groups' }, [], ask);
  expect(ask).toHaveBeenCalledWith({ quizId: 'art' });
  expect(messages).toEqual([]);
  await settle(() => taken.resolve([]));
  await settle();
  expect(messages).toHaveLength(1);
});

describe('a quiz that shows where to begin', () => {
  const starting = { ...payload, mode: 'diagnostic' as const };
  const message = (more: object) => ({ role: 'user', content: '', steps: [], ...more });

  it('opens what the tutor made with it', async () => {
    const [target, other] = ['deck_1', 'deck_2'].map((id) => ({ kind: 'plugin_item', id }));
    const { messages, text } = await handIn('chat', starting, [
      message({ id: 'm1', quizRef: { artifactId: 'art', runId: 'run' } }),
      message({ id: 'm2', role: 'assistant', steps: [{ toolName: 'decks_make', target }] }),
      // Something else came up after it.
      message({ id: 'm3', role: 'assistant', steps: [{ toolName: 'open_item', target: other }] }),
    ]);
    expect(messages).toEqual([]);
    expect(text()).toContain('What comes next starts from here.');
    expect(text()).toMatch(/Open “.?Forces by heart.?”/u);
  });

  it.each([
    ['with a study aid that makes nothing', starting, 'diagnostic-quiz'],
    ['to practise', payload, 'decks/make'],
  ])('is none %s', async (_, quiz, skillId) => {
    const { text } = await handIn('chat', quiz, [], undefined, skillId);
    expect(text()).not.toContain('What comes next starts from here.');
    expect(text()).toContain('0/1');
  });

  it('goes on in a new chat with its study aid when its own is gone', async () => {
    const { messages, press } = await handIn(null, starting);
    expect(messages).toEqual([]);
    await press('Continue in the chat');
    await settle();
    expect(messages).toMatchObject([
      { content: '', skillId: 'decks/make', quizRef: { artifactId: 'art', runId: 'run' } },
    ]);
  });
});
