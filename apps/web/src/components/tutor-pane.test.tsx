// @vitest-environment jsdom
import {
  type Artifact,
  ASK_LEARNER_TOOL,
  type AssessmentRunResult,
  type LearnerQuestion,
  type MessageStep,
  type NotePage,
  type Project,
  type ProviderDescriptor,
  type PluginItem,
  PROPOSE_SETUP_TOOL,
  type Resource,
  type SetupProposal,
  type Thread,
  type ThreadDetailResult,
  type ThreadMessage,
} from '@fairuz/contracts';
import { act } from 'react';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { deckItem, layNothingOut, setUpWindow, settle, show } from '../plugins/testing/window.tsx';
import { setQuestionDraft } from '../state/question-drafts.ts';
import { newChatKey, workbenchStore } from '../state/workbench-store.ts';
import { TutorPane } from './tutor-pane.tsx';
import { WorkbenchDialogsProvider } from './workbench-dialogs-context.tsx';

/** What was opened in a tab. */
const opened = vi.hoisted(() => [] as unknown[]);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
vi.mock('../state/use-workbench-tabs.ts', async (original) => ({
  ...(await original<object>()),
  useTabActions: () => ({
    open: (...tab: unknown[]) => opened.push(tab),
    showChatInPanel: () => {},
    bringChat: () => Promise.resolve(),
  }),
}));
/** The text of each reply, every time it is drawn. */
const drawn = vi.hoisted(() => [] as string[]);
vi.mock('./chat/reply-text.tsx', async (original) => {
  const { ReplyText } = await original<typeof import('./chat/reply-text.tsx')>();
  return {
    ReplyText: (props: Parameters<typeof ReplyText>[0]) => {
      drawn.push(props.content);
      return <ReplyText {...props} />;
    },
  };
});

setUpWindow();
beforeEach(() => {
  layNothingOut();
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  opened.length = 0;
  workbenchStore.setState({
    streamingTurns: {},
    sendingChats: {},
    threadErrors: {},
    composerTexts: {},
  });
});

const START = {
  message: 'Read chapter 2 with me',
  leadsTo: '',
  resourceId: 'r1',
  page: 40,
  skillId: 'read-together',
};
const PROPOSAL: SetupProposal = {
  name: 'Roads',
  purpose: 'An essay',
  tutorNote: '',
  fileTitles: [],
  starts: [START],
};

const reply = (toolName: string, input: unknown): ThreadMessage => ({
  id: 'm1',
  threadId: 't',
  role: 'assistant',
  content: 'Here.',
  captureIds: [],
  pictures: {},
  drawingIds: [],
  artifactIds: [],
  steps: [{ toolName, input, isError: false } as MessageStep],
  quizRef: null,
  answerRef: null,
  workRef: null,
  reports: [],
  skillId: null,
  citedResourceId: null,
  turnId: 'turn',
  stopReason: 'end_turn',
  createdAt: '2026-12-25T00:00:00.000Z',
});

/** The chat beside an open project with one file: a new one, or one with a reply in it. */
async function chat({
  project = {},
  message,
  more = [],
  isSignedIn = true,
  items = [],
  rpc = {},
}: {
  project?: Partial<Project>;
  message?: ThreadMessage;
  /** What comes after it. */
  more?: ThreadMessage[];
  isSignedIn?: boolean;
  items?: PluginItem[];
  /** Other answers of the server. */
  rpc?: Partial<FairuzRpcClient>;
} = {}) {
  const sent: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
  const asked: Parameters<FairuzRpcClient['startProjectSetup']>[0][] = [];
  const notes: Parameters<FairuzRpcClient['createNotePage']>[0][] = [];
  const thread = { id: 't', projectId: 'p', title: 'Setup', parentThreadId: null } as Thread;
  const none = async () => [];
  const provider = {
    id: 'claude_code',
    displayName: 'Claude',
    capabilities: {},
    setup: { canInstall: true, canSignIn: true, installCommand: '' },
    health: {
      providerId: 'claude_code',
      available: true,
      authStatus: isSignedIn ? 'ready' : 'unauthenticated',
      version: null,
      warnings: [],
    },
  } as unknown as ProviderDescriptor;
  const t = await show(
    items,
    <WorkbenchDialogsProvider value={{} as never}>
      <TutorPane threadId={message && 't'} />
    </WorkbenchDialogsProvider>,
    {},
    {
      listProviders: async () => ({ providers: [provider] }),
      listProjects: async () => [
        {
          id: 'p',
          name: 'Roads',
          purpose: '',
          starts: [],
          setupReplyId: null,
          ...project,
        } as never,
      ],
      listResources: async () => [
        { id: 'r1', title: 'Via Appia', kind: 'pdf', pageCount: 12 } as Resource,
      ],
      listThreads: async () => (message ? [thread] : []),
      listArtifacts: none,
      listNotePages: none,
      listCrops: none,
      getThread: async () =>
        ({
          thread,
          messages: message ? [message, ...more] : [],
          captures: [],
          queuedCaptureIds: [],
        }) as ThreadDetailResult,
      createThread: async () => thread,
      startProjectSetup: async (input) => {
        asked.push(input);
        return { thread, userMessage: reply('', null), turnId: 'turn' };
      },
      createNotePage: async (input) => {
        notes.push(input);
        return { ...input, id: 'np', anchor: null, excerpt: '' } as unknown as NotePage;
      },
      acceptProjectSetup: async () => ({ id: 'p' }) as Project,
      sendMessage: (input) => {
        sent.push(input);
        return new Promise(() => {});
      },
      ...rpc,
    },
  );
  await settle();
  const box = () => t.host.querySelector<HTMLElement>('.chat-box')!;
  return { ...t, sent, asked, notes, box };
}

it('asks which AI to use where nobody can answer, in the place of the message box', async () => {
  const t = await chat({ isSignedIn: false });
  expect(t.host.textContent).toContain('Which AI do you already use?');
  expect(t.box().hidden).toBe(true);
  // What is already written stays in sight.
  await settle(() => workbenchStore.getState().setComposerDraft('Why?', newChatKey('p')));
  await settle();
  expect(t.box().hidden).toBe(false);
});

it('offers to set a project up that nobody has set up', async () => {
  const ai = { providerId: 'claude_code', model: 'haiku', effort: null } as const;
  workbenchStore.getState().setComposerAi(newChatKey('p'), ai);
  const t = await chat();
  expect(t.box().hidden).toBe(false);
  const offer = () =>
    [...t.host.querySelectorAll('button')].find((b) => b.textContent?.includes('Set this project'));
  await settle(() => offer()!.click());
  // With what was picked in this new chat, which it is now.
  expect(t.asked).toMatchObject([{ projectId: 'p', ...ai }]);
  expect(workbenchStore.getState().composerAis).toEqual({});

  const other = await chat({ project: { purpose: 'An essay' } });
  expect(other.host.textContent).not.toContain('Set this project up with me');
});

it('opens the file a suggestion begins in, on a page it has', async () => {
  const t = await chat({ project: { purpose: 'An essay', starts: [START] } });
  await t.press(START.message);
  expect(opened).toEqual([
    [
      { kind: 'pdf', id: 'r1' },
      { keep: true, page: 12 },
    ],
  ]);
  expect(t.sent).toMatchObject([{ content: START.message, skillId: START.skillId }]);
});

it('opens it too for what is picked under a setup', async () => {
  const t = await chat({ message: reply(PROPOSE_SETUP_TOOL, PROPOSAL) });
  await t.press(START.message);
  await settle();
  expect(opened).toEqual([
    [
      { kind: 'pdf', id: 'r1' },
      { keep: true, page: 12 },
    ],
  ]);
  expect(t.sent).toMatchObject([{ content: START.message, skillId: START.skillId }]);
});

it('sends a day that is marked with the words in the message box', async () => {
  const question: Partial<LearnerQuestion> = { question: 'When?', kind: 'date' };
  // Picked before, and not sent.
  setQuestionDraft('t', 'm1', [['2099-01-14']]);
  const t = await chat({ message: reply(ASK_LEARNER_TOOL, { questions: [question] }) });
  await settle(() => workbenchStore.getState().setComposerDraft('only the oral', 't'));
  await settle();
  await t.press('Send');
  expect(t.sent).toMatchObject([{ answerRef: { answers: [['2099-01-14', 'only the oral']] } }]);
});

it('saves a plot to a note, with what it shows and the way back to the chat', async () => {
  const output = {
    claim: 'The slope of $f$',
    code: '',
    stdout: '',
    stderr: '',
    passed: true,
    durationMs: 1,
    showsPictures: true,
    pictures: [{ drawingId: 'drw_1', width: 9, height: 3 }],
  };
  const said = reply('run_python_sandbox', {});
  const message = { ...said, steps: [{ ...said.steps[0]!, output }] };
  const t = await chat({ message });
  const bootstrap = { httpUrl: 'http://127.0.0.1:1', sessionToken: 'token' };
  await settle(() =>
    workbenchStore.setState({ connection: { status: 'connected', bootstrap } as never }),
  );
  const save = t.host.querySelector<HTMLElement>('[aria-label="Save to note"]')!;
  await settle(() => save.click());
  await settle();
  const anew = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) =>
    item.textContent.includes('New note'),
  );
  await settle(() => anew!.click());
  await settle();
  const [note] = t.notes;
  expect(note).toMatchObject({ projectId: 'p', title: 'Notes on Setup' });
  // By its id, which is what keeps the picture when the chat is gone.
  const { content } = JSON.parse(note!.content!) as { content: object[] };
  expect(content).toMatchObject([
    { type: 'noteImage', attrs: { drawingId: 'drw_1', caption: 'The slope of f' } },
    { type: 'paragraph', content: [{ attrs: { kind: 'chat', id: 't' } }] },
  ]);
  expect(note!.markdown).toContain('![The slope of f](fairuz-drawing:drw_1)');
  expect(opened).toEqual([[{ kind: 'note', id: 'np' }, { keep: true }]]);
});

it('keeps to itself where it looks for a quiz that is open, as long as they talk about it', async () => {
  const said = (id: string, artifactId: string | null): ThreadMessage => ({
    ...reply('', null),
    id,
    role: 'user',
    content: 'Why?',
    steps: [],
    turnId: null,
    quizRef: artifactId ? ({ artifactId } as ThreadMessage['quizRef']) : null,
  });
  const read = (id: string, pageNum: number): ThreadMessage => ({
    ...reply('read_pdf_page', { resourceId: 'r1', pageNum }),
    id,
    turnId: id,
  });
  const payload = { mode: 'practice', items: [] };
  const quiz = {
    id: 'q',
    projectId: 'p',
    primitive: 'assessment',
    title: 'Roads',
    payload,
  } as unknown as Artifact;
  const talk = { message: said('a', 'q'), more: [read('b', 7), said('c', null), read('d', 8)] };
  const withRun = (status: string, artifacts = [quiz]): Partial<FairuzRpcClient> => ({
    listArtifacts: async () => artifacts,
    getCurrentQuizRun: async () =>
      ({ run: { id: 'run', status }, history: [], attempts: [] }) as unknown as AssessmentRunResult,
  });
  const now = {
    threadId: 't',
    turnId: 'now',
    text: '',
    toolEvents: [
      {
        id: 'x_call',
        kind: 'tool.call' as const,
        label: '',
        detail: '',
        toolName: 'read_pdf_page',
        input: { resourceId: 'r1', pageNum: 9 },
      },
    ],
  };
  const texts = async (more: Parameters<typeof chat>[0]) => {
    const { host } = await chat(more);
    const saved = host.textContent!;
    await act(async () => workbenchStore.setState({ streamingTurns: { t: now } }));
    const live = host.textContent!;
    workbenchStore.setState({ streamingTurns: {} });
    return { saved, live };
  };

  const open = await texts({ ...talk, rpc: withRun('in_progress') });
  expect(open.saved).toContain('Looked into your files');
  expect(open.live).not.toMatch(/page [789]/);

  // Handed in, or deleted.
  for (const rpc of [withRun('submitted'), withRun('in_progress', [])]) {
    const { saved } = await texts({ ...talk, rpc });
    expect(saved).toMatch(/page 7.*page 8/s);
  }
  // Nothing in this chat has to do with a quiz.
  const none = await texts({ message: said('a', null), more: [read('b', 7)] });
  expect(none.live).toMatch(/page 7.*page 9/s);
});

it('closes calculations from the reply on in which the tutor looked at a quiz that is open', async () => {
  const output = { code: '1', stdout: '1', stderr: '', passed: true, durationMs: 1 };
  const did = (id: string, ...steps: [toolName: string, more?: Partial<MessageStep>][]) => ({
    ...reply('', null),
    id,
    turnId: id,
    steps: steps.map(([toolName, more]): MessageStep => ({ toolName, isError: false, ...more })),
  });
  const work = (claim: string): [string, Partial<MessageStep>] => [
    'run_python_sandbox',
    { output: { ...output, claim } },
  ];
  const target = { kind: 'artifact', id: 'q' } as const;
  const talk = {
    message: did('a', work('first')),
    // The learner sees it, and the tutor gets none of its answers.
    more: [
      did('b', ['open_item', { target }], work('second')),
      did('c', ['get_artifact', { target }], work('third')),
      did('d', work('fourth')),
    ],
  };
  const quiz = { id: 'q', projectId: 'p', primitive: 'assessment', title: 'Q', payload: {} };
  const openIn = async (status: string) => {
    const { host } = await chat({
      ...talk,
      rpc: {
        listArtifacts: async () => [quiz as unknown as Artifact],
        getCurrentQuizRun: async () =>
          ({ run: { status }, history: [], attempts: [] }) as unknown as AssessmentRunResult,
      },
    });
    return ['a', 'b', 'c', 'd'].filter((id) =>
      host.querySelector(`[data-message-id="${id}"] li button[aria-expanded]`),
    );
  };
  expect(await openIn('in_progress')).toEqual(['a', 'b']);
  expect(await openIn('submitted')).toEqual(['a', 'b', 'c', 'd']);
});

it('says that something was finished, and not as the learner', async () => {
  const message: ThreadMessage = {
    ...reply('', null),
    role: 'user',
    content: '',
    steps: [],
    quizRef: { artifactId: 'gone', runId: 'run' },
  };
  const t = await chat({ message });
  // The quiz is gone, and with it the name. Nor has the tutor looked at it: no reply came.
  expect(t.host.querySelector('.chat-news')!.textContent?.trim()).toBe('Finished');
  expect(t.host.querySelector('.chat-asked')).toBeNull();
  expect(t.host.querySelector('[aria-label="You"]')).toBeNull();
  // It can be asked for again when no reply came.
  expect(t.host.textContent).toContain('No reply yet.');
});

it('sends what happened in an item along with what is clicked, not only with what is written', async () => {
  const event = {
    id: 'r',
    pluginId: 'interactive',
    itemId: 'pi_1',
    about: 'happened',
    text: 'Guessed 14.',
  } as const;
  const t = await chat({ message: reply(PROPOSE_SETUP_TOOL, PROPOSAL) });
  await settle(() => workbenchStore.getState().setComposerReports(newChatKey('p'), [event]));
  await t.press(START.message);
  await settle();
  expect(t.sent).toMatchObject([{ content: START.message, reports: [event] }]);
  // At once, so that nothing written meanwhile brings it as well.
  expect(workbenchStore.getState().composerReports).toEqual({});
});

it('says above a message what the tutor was told with it, and leaves the words alone', async () => {
  const news = { pluginId: 'flashcards', itemId: deckItem().id } as const;
  const message: ThreadMessage = {
    ...reply('', null),
    role: 'user',
    content: 'What does compact mean?',
    steps: [],
    reports: [
      { ...news, id: 'a', about: 'happened', text: '2 cards, 1 wrong' },
      { ...news, id: 'b', about: 'excerpt', text: 'ser' },
    ],
  };
  const t = await chat({ message, items: [deckItem()] });
  expect(t.host.querySelector('.chat-news')!.textContent).toBe(
    `Fairuz saw what you did in ${deckItem().title}`,
  );
  // The name leads to the item.
  await settle(() => t.host.querySelector<HTMLElement>('.chat-news [role="link"]')!.click());
  expect(opened).toEqual([[{ kind: 'plugin_item', id: deckItem().id }, expect.anything()]]);
  // What they sent to the chat themselves is in the message.
  const said = t.host.querySelector('.chat-asked')!;
  expect(said.textContent).toContain('What does compact mean?');
  expect(said.querySelectorAll('.fairuz-token')).toHaveLength(1);
  expect(said.querySelector('.chat-news')).toBeNull();
});

it('says that the tutor looked at a result once there is a reply, and names what is gone', async () => {
  const asked: ThreadMessage = {
    ...reply('', null),
    id: 'm0',
    role: 'user',
    content: '',
    steps: [],
    workRef: { source: { kind: 'plugin_item', id: 'gone' }, partId: 'one' },
  };
  const t = await chat({ message: asked, more: [reply('', null)] });
  const line = t.host.querySelector('.chat-news')!.textContent?.trim();
  expect(line).toBe('Fairuz saw that you finished it');
});

it('names the plugin for what happened beside a passage, where there is no item to open', async () => {
  const message: ThreadMessage = {
    ...reply('', null),
    role: 'user',
    content: 'Why?',
    steps: [],
    reports: [
      { id: 'a', pluginId: 'flashcards', itemId: null, about: 'happened', text: '12 cards' },
    ],
  };
  const t = await chat({ message });
  const line = t.host.querySelector('.chat-news')!;
  expect(line.textContent).toBe('Fairuz saw what you did in Decks');
  expect(line.querySelector('[role="link"]')).toBeNull();
});

it('draws only the reply that comes in, and nothing before it, as its text grows', async () => {
  const asked = { ...reply('', null), id: 'm2', role: 'user', content: 'And then?', steps: [] };
  const t = await chat({ message: reply('', null), more: [asked as ThreadMessage] });
  const comesIn = (text: string) =>
    settle(() =>
      workbenchStore.setState({
        streamingTurns: { t: { threadId: 't', turnId: 'next', text, toolEvents: [] } },
      }),
    );
  await comesIn('');
  expect(t.host.querySelector('[aria-busy]')?.textContent).toBe('Thinking');
  drawn.length = 0;
  await comesIn('Then came');
  await comesIn('Then came the road.');
  expect([...new Set(drawn)]).toEqual(['Then came', 'Then came the road.']);
  expect(t.host.querySelector('[aria-busy]')?.textContent).toContain('Then came');

  await settle(() => workbenchStore.setState({ streamingTurns: {} }));
  expect(t.host.querySelector('[aria-busy]')).toBeNull();
});
