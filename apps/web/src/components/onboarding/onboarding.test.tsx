// @vitest-environment jsdom
import {
  type AiChoice,
  ASK_LEARNER_TOOL,
  type LearnerQuestion,
  PROJECT_SETUP_SKILL,
  PROPOSE_SETUP_TOOL,
  type Project,
  type Resource,
  type SetupProposal,
  standingProposal,
  type Thread,
  type ThreadDetailResult,
  type ThreadMessage,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { useNewProject } from '../../state/new-project.ts';
import { DEFAULT_APP_SETTINGS } from '../../state/provider-selection.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { getQuestionDraft } from '../../state/question-drafts.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { Onboarding } from './onboarding.tsx';

/** Where the window went. */
const went = vi.hoisted(() => [] as unknown[]);
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => (to: unknown) => {
    went.push(to);
    return Promise.resolve();
  },
}));

type Review = Parameters<FairuzRpcClient['reviewProjectSetup']>[0];

const FIRST: SetupProposal = {
  name: 'Roads',
  purpose: 'An essay',
  tutorNote: '',
  fileTitles: [{ resourceId: 'r1', title: 'Via Appia' }],
  starts: [{ message: 'Begin', leadsTo: '' }],
};

let made = 0;
/** Later than anything before it. */
const now = () => new Date(1_800_000_000_000 + ++made * 1000).toISOString();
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
  // As the server saves it: a reply takes the place of what was written in its turn.
  turnId: role === 'assistant' ? 'turn' : null,
  stopReason: null,
  createdAt: now(),
  ...more,
});
const unspoken = () => message('user', { skillId: PROJECT_SETUP_SKILL });
const proposing = (input: SetupProposal) =>
  message('assistant', {
    content: 'I suggest this.',
    steps: [{ toolName: PROPOSE_SETUP_TOOL, input, isError: false }],
  });
const asking = (question: Partial<LearnerQuestion>) =>
  message('assistant', {
    content: 'A course.',
    steps: [{ toolName: ASK_LEARNER_TOOL, input: { questions: [question] }, isError: false }],
  });
const file = (id: string) =>
  ({ id, projectId: 'p', title: `scan_${id}`, kind: 'pdf', createdAt: now() }) as Resource;

const KEY = {
  id: 'opencode',
  displayName: 'Key',
  setup: null,
  capabilities: {},
  health: { providerId: 'opencode', available: true, authStatus: 'ready', warnings: [] },
};

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollTo = () => {};
});
afterEach(() => {
  close();
  went.length = 0;
  vi.unstubAllGlobals();
});

/** The query cache tells its readers in a later task. */
const settle = (change: () => void) =>
  act(async () => {
    change();
    await new Promise((done) => setTimeout(done, 5));
  });

interface Options {
  isNew?: boolean;
  proposal?: SetupProposal;
  /** The tutor was asked, and which there are is known. */
  isStarted?: boolean;
  server?: Partial<FairuzRpcClient>;
}

/** The setup screen with one file, and a server that has a chat of its own: a proposal, or nothing yet. */
async function proposed({
  isNew = false,
  proposal = FIRST,
  isStarted = true,
  server = {},
}: Options = {}) {
  const cache = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  const known = file('r1');
  const chat = isNew ? [] : [unspoken(), proposing(proposal)];
  const reviews: Review[] = [];
  const calls: Partial<FairuzRpcClient> = {
    reviewProjectSetup: (input) => {
      reviews.push(input);
      const isStanding = standingProposal(chat)?.reply.id === input.replyId;
      return Promise.resolve(isStanding ? 'turn' : null);
    },
    ...server,
  };
  const client = new Proxy(calls as FairuzRpcClient, {
    get: (own, name) => (Reflect.get(own, name) as unknown) ?? (() => new Promise(() => {})),
  });
  cache.setQueryData(queryKeys.resources('p'), [known]);
  cache.setQueryData<Partial<ThreadDetailResult>>(queryKeys.threadDetail('t'), {
    messages: [...chat],
    captures: [],
    queuedCaptureIds: [],
  });
  if (isStarted) {
    cache.setQueryData(queryKeys.providers, {
      providers: [KEY],
    });
  }
  workbenchStore.setState({
    rpcClient: client,
    streamingTurns: {},
    sendingChats: {},
    threadErrors: {},
    composerAis: {},
    globalError: null,
  });
  useNewProject.setState({
    step: 'setup',
    projectId: 'p',
    threadId: isStarted ? 't' : null,
    started: isStarted,
  });

  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await settle(() =>
    root.render(
      <QueryClientProvider client={cache}>
        <I18nProvider i18n={i18n}>
          <Onboarding />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  );
  close = () => {
    act(() => root.unmount());
    host.remove();
    useNewProject.getState().leave();
  };

  type ServerEvent = Parameters<ReturnType<typeof workbenchStore.getState>['handleServerEvent']>[0];
  const hears = (event: ServerEvent) =>
    settle(() => workbenchStore.getState().handleServerEvent(event, cache));
  const base = { sessionId: 's', turnId: 'turn', sequence: 0, timestamp: 'now' };
  const field = (label: string) =>
    [...host.querySelectorAll('textarea')].find(
      (box) => box.ariaLabel === label || box.labels?.[0]?.textContent === label,
    ) ?? null;
  const stops = (error?: string) =>
    hears({
      kind: 'provider.event',
      threadId: 't',
      event: error
        ? { ...base, kind: 'turn.error', code: 'quota_exceeded', message: error }
        : { ...base, kind: 'turn.completed', stopReason: 'end_turn' },
    });
  const button = (words: string) =>
    [...document.querySelectorAll('button')].find((b) => (b.ariaLabel ?? b.textContent) === words);
  return {
    cache,
    reviews,
    field,
    button,
    click: (words: string) => settle(() => button(words)?.click()),
    said: () => [...host.querySelectorAll('.chat-said')].map(({ textContent }) => textContent),
    stops,
    /** The mark has made room for the talk. */
    isAside: () => host.querySelector('[data-aside]') !== null,
    says: (delta: string) =>
      hears({
        kind: 'provider.event',
        threadId: 't',
        event: { ...base, kind: 'text.delta', delta },
      }),
    type: (label: string, value: string) =>
      settle(() => {
        const box = field(label)!;
        // Past React, which would otherwise see no change.
        Reflect.set(HTMLTextAreaElement.prototype, 'value', value, box);
        box.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    add: (added: Resource) =>
      settle(() => {
        cache.setQueryData<Resource[]>(queryKeys.resources('p'), (all) => [added, ...(all ?? [])]);
      }),
    /** The look has begun. */
    looks: async () => {
      const asked = unspoken();
      chat.push(asked);
      await hears({ kind: 'thread.message_saved', threadId: 't', message: asked });
      await hears({
        kind: 'provider.event',
        threadId: 't',
        event: { ...base, kind: 'turn.started' },
      });
    },
    /** Its end is heard before the reply that was saved with it. */
    ends: async (reply: ThreadMessage, error?: string) => {
      chat.push(reply);
      await stops(error);
      await hears({ kind: 'thread.message_saved', threadId: 't', message: reply });
    },
  };
}

it('has nowhere to write until the tutor has said something, nor while it works', async () => {
  const t = await proposed({ isNew: true });
  await t.looks();
  expect(t.field('Message')).toBeNull();
  expect(t.isAside()).toBe(false);
  await t.says('What is');
  expect(t.isAside()).toBe(true);
  expect(t.field('Message')).toBeNull();
  await t.ends(message('assistant', { content: 'What is it for?' }));
  expect(t.isAside()).toBe(true);
  // Nothing else answers it.
  expect(document.activeElement).toBe(t.field('Message'));
  await t.looks();
  expect(t.field('Message')).toBeNull();
  expect(t.isAside()).toBe(true);
});

it('stays aside between the end of the first words and the reply saved with them', async () => {
  const t = await proposed({ isNew: true });
  await t.looks();
  await t.says('What is');
  await t.stops();
  expect(t.isAside()).toBe(true);
});

it('opens the project when the tutor fails before it has said anything', async () => {
  const t = await proposed({ isNew: true });
  await t.looks();
  expect(useNewProject.getState().projectId).toBe('p');
  await t.stops('Limit');
  expect(useNewProject.getState().projectId).toBeNull();
});

it('keeps what the learner changes while the tutor looks at files, as more come in', async () => {
  const t = await proposed();
  await t.type('Project', 'My roads');
  expect(t.reviews).toEqual([]);
  await t.add(file('r2'));
  expect(t.reviews).toMatchObject([{ changes: { name: 'My roads', purpose: 'An essay' } }]);
  await t.looks();
  await t.type('Purpose', 'A talk');
  await t.type('File name', 'Appian Way');
  await t.add(file('r3'));
  expect(t.reviews).toHaveLength(1);

  // It keeps the name the first file has.
  const fileTitles = [{ resourceId: 'r1', title: 'scan_r1' }];
  const second = proposing({ ...FIRST, name: 'My roads, by May', purpose: 'In May', fileTitles });
  await t.ends(second);
  expect(t.field('Project')?.value).toBe('My roads, by May');
  expect(t.field('Purpose')?.value).toBe('A talk');
  expect(t.field('File name')?.value).toBe('Appian Way');
  // The third file is looked at with what stands now, once.
  expect(t.reviews.filter(({ replyId }) => replyId === second.id)).toMatchObject([
    { changes: { name: 'My roads, by May', purpose: 'A talk' } },
  ]);
});

it('looks once at the same files when that fails, and again when others come in', async () => {
  const t = await proposed();
  await t.add(file('r2'));
  await t.looks();
  await t.ends(message('assistant', { content: 'Let me', stopReason: 'quota_exceeded' }), 'Limit');
  expect(t.reviews).toHaveLength(1);
  expect(t.field('Project')?.value).toBe('Roads');
  expect(workbenchStore.getState().globalError).toBeTruthy();
  await t.add(file('r3'));
  expect(t.reviews).toHaveLength(2);
});

const EXAM = { question: 'What for?', dateOption: 'I have an exam', options: ['Just curious'] };

/** A new chat in which the tutor asks one thing. */
async function asked(question: Partial<LearnerQuestion>) {
  const sent: unknown[] = [];
  const t = await proposed({
    isNew: true,
    server: {
      sendMessage: (input) => {
        sent.push(input);
        return new Promise(() => {});
      },
    },
  });
  workbenchStore.setState({ connection: { status: 'connected' } as never });
  await t.looks();
  const reply = asking(question);
  await t.ends(reply);
  return { ...t, sent, reply };
}

/** The last day of the month that is shown, which is never over. */
const lastDay = () =>
  [...document.querySelectorAll<HTMLElement>('.day-picker-cell:not([data-beside], [data-off])')].at(
    -1,
  )!;

it('asks for the day of an answer that has one, and sends them together', async () => {
  const { sent, ...t } = await asked(EXAM);
  await t.click('I have an exam');
  expect(t.said()).toEqual(['I have an exam']);
  expect(t.button('Just curious')).toBeUndefined();
  // Not that one after all.
  await t.click('I have an exam');
  expect(t.said()).toEqual([]);
  expect(document.activeElement).toBe(t.button('I have an exam'));
  expect(sent).toEqual([]);

  await t.click('I have an exam');
  await t.type('Message', 'in March');
  await t.click('Send');
  expect(t.said()).toEqual(['I have an exam, in March']);
  expect(sent).toMatchObject([{ answerRef: { answers: [['I have an exam', 'in March']] } }]);
});

it('sends what is written beside the days with the day that is picked', async () => {
  for (const question of [EXAM, { question: 'By when?', kind: 'date' as const }]) {
    const { sent, reply, ...t } = await asked(question);
    if (question === EXAM) await t.click('I have an exam');
    await t.type('Message', 'only the oral');
    await settle(() => lastDay().click());
    const day = expect.stringMatching(/^\d{4}-\d\d-\d\d$/) as string;
    const before = question === EXAM ? ['I have an exam'] : [];
    expect(sent).toMatchObject([{ answerRef: { answers: [[...before, day, 'only the oral']] } }]);
    expect(Object.values(workbenchStore.getState().composerTexts).join('')).toBe('');
    // If it fails they are back in the field, to be changed there and nowhere else.
    expect(getQuestionDraft(reply.id)).toEqual([[...before, day]]);
    close();
  }
});

it('keeps words that are not part of the answer that is picked', async () => {
  const { sent, ...t } = await asked(EXAM);
  await t.type('Message', 'and one more thing');
  await t.click('Just curious');
  expect(sent).toMatchObject([{ answerRef: { answers: [['Just curious']] } }]);
  // They are in the field again once the tutor has replied.
  expect(workbenchStore.getState().composerTexts.t).toBe('and one more thing');
});

it('asks for an AI when it could not even look for one, instead of waiting', async () => {
  const t = await proposed({
    isStarted: false,
    server: { listProviders: () => Promise.reject(new Error('Too slow')) },
  });
  await settle(() => workbenchStore.setState({ connection: { status: 'connected' } as never }));
  await settle(() => {});
  expect(document.body.textContent).toContain('Which AI do you already use?');
  expect(t.button('Check again')).toBeDefined();
  expect(t.button('Skip')).toBeDefined();
});

it('asks before it deletes what the learner has said, and not before there is something', async () => {
  const deleted: string[] = [];
  const server: Partial<FairuzRpcClient> = {
    deleteProject: (id) => {
      deleted.push(id);
      return Promise.resolve(id);
    },
  };
  const t = await proposed({ server });
  await t.ends(message('user', { content: 'An essay' }));
  await t.click('Cancel');
  expect(deleted).toEqual([]);
  await t.click('Go back');
  expect(t.button('Delete project')).toBeUndefined();
  await t.click('Cancel');
  await t.click('Delete project');
  expect(deleted).toEqual(['p']);
  close();

  const other = await proposed({ isNew: true, server });
  await other.click('Cancel');
  expect(deleted).toEqual(['p', 'p']);
});

it('no longer asks for the chat of a setup that is skipped', async () => {
  const t = await proposed({ isNew: true });
  t.cache.setQueryData(queryKeys.threads('p'), [{ id: 't', projectId: 'p' }]);
  await t.looks();
  const seen: (string | null)[] = [];
  const stop = useNewProject.subscribe(({ threadId }) => seen.push(threadId));
  await t.click('Skip');
  stop();
  expect(seen[0]).toBeNull();
  expect(went).toMatchObject([{ search: { projectId: 'p', draftThread: true } }]);
});

it('opens the project on the file that is recommended, where its suggestions are', async () => {
  const starts = [{ message: 'Begin', leadsTo: '', resourceId: 'r2', page: 40 }];
  const t = await proposed({
    proposal: { ...FIRST, starts },
    server: { acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project) },
  });
  t.cache.setQueryData(queryKeys.resources('p'), [{ ...file('r2'), pageCount: 12 }, file('r1')]);
  await t.click('Open project');
  // Not on the one that came in last, and on the cover: a new chat offers what comes next there.
  expect(went).toMatchObject([{ search: { resourceId: 'r2', page: 1, draftThread: true } }]);
});

it('opens the file that what is picked begins in, on a page it has', async () => {
  const starts = [
    { message: 'Begin', leadsTo: '', resourceId: 'r2', page: 40, skillId: 'read-together' },
  ];
  const sent: unknown[] = [];
  const t = await proposed({
    proposal: { ...FIRST, starts },
    server: {
      acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project),
      createThread: () => Promise.resolve({ id: 'next', projectId: 'p' } as Thread),
      sendMessage: (input) => {
        sent.push(input);
        return new Promise(() => {});
      },
    },
  });
  await settle(() => workbenchStore.setState({ connection: { status: 'connected' } as never }));
  t.cache.setQueryData(queryKeys.resources('p'), [{ ...file('r2'), pageCount: 12 }, file('r1')]);
  await t.click('Begin');
  expect(went).toMatchObject([{ search: { resourceId: 'r2', page: 12, threadId: 'next' } }]);
  expect(sent).toMatchObject([{ content: 'Begin', skillId: 'read-together' }]);
});

/** A project whose tutor has not been asked yet, and an AI with two models. */
async function choosing(server: Partial<FairuzRpcClient> = {}) {
  const began: AiChoice[] = [];
  const deleted: string[] = [];
  const settings: unknown[] = [];
  const t = await proposed({
    isNew: true,
    isStarted: false,
    server: {
      listProviders: () =>
        Promise.resolve({
          providers: [KEY],
        } as never),
      getSettings: () =>
        Promise.resolve({
          ...DEFAULT_APP_SETTINGS,
          preferredProviderId: 'opencode',
          preferredModels: { opencode: 'big' },
        }),
      listProviderModels: () =>
        Promise.resolve({
          providerId: 'opencode',
          models: [
            { id: 'big', label: 'Big' },
            { id: 'small', label: 'Small' },
          ],
          defaultModelId: 'big',
          supportsCustomModel: false,
        }),
      startProjectSetup: ({ providerId, model, effort }) => {
        const ai = { providerId, model: model ?? null, effort: effort ?? null };
        began.push(ai);
        return Promise.resolve({
          thread: { id: `t${began.length}`, projectId: 'p', ai },
          userMessage: unspoken(),
        } as never);
      },
      deleteThread: (id) => {
        deleted.push(id);
        return Promise.resolve(id);
      },
      updateSettings: (patch) => {
        settings.push(patch);
        return new Promise(() => {});
      },
      ...server,
    },
  });
  await settle(() => workbenchStore.setState({ connection: { status: 'connected' } as never }));
  await settle(() => {});
  const model = () =>
    document.querySelector<HTMLButtonElement>('.onboarding-caption [aria-label^="Model:"]');
  const pick = (name: string) =>
    settle(() =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')]
        .find((row) => row.textContent?.includes(name))!
        .click(),
    );
  return {
    ...t,
    began,
    deleted,
    settings,
    model,
    pick,
    replies: (reply: ThreadMessage) =>
      settle(() =>
        t.cache.setQueryData<ThreadDetailResult>(queryKeys.threadDetail('t1'), (prev) => ({
          ...prev!,
          messages: [...prev!.messages, reply],
        })),
      ),
    openModels: () => settle(() => model()!.click()),
    closeModels: () => settle(() => model()!.click()),
    models: () => began.map((ai) => ai.model),
  };
}

it('reads again with the model that is picked before the tutor has said anything', async () => {
  const t = await choosing();
  expect(t.model()?.textContent).toContain('Big');
  expect(t.models()).toEqual(['big']);

  await t.openModels();
  await t.pick('Small');
  // What it was doing is stopped at once, and nothing begins while they may still pick another.
  expect(t.deleted).toEqual(['t1']);
  expect(t.models()).toEqual(['big']);
  await t.closeModels();
  expect(t.models()).toEqual(['big', 'small']);
  expect(t.model()?.textContent).toContain('Small');
  expect(useNewProject.getState().threadId).toBe('t2');
  expect(t.settings).toEqual([]);
});

it('goes on reading when the model that is picked is the one that reads', async () => {
  const t = await choosing();
  await t.openModels();
  await t.pick('Big');
  await t.closeModels();
  expect(t.deleted).toEqual([]);
  expect(t.models()).toEqual(['big']);
});

it('does not keep a setup that was still starting when another model was picked', async () => {
  const { starts, asked, server } = starting();
  const t = await choosing(server);
  expect(asked).toEqual(['big']);
  await t.openModels();
  await t.pick('Small');
  await t.closeModels();
  await settle(() => starts[0]!.done());
  expect(t.deleted).toEqual(['t1']);
  expect(asked).toEqual(['big', 'small']);
  await settle(() => starts[1]!.done());
  expect(useNewProject.getState().threadId).toBe('t2');
});

it('goes on with the model that is picked in the talk, and so does the chat that opens', async () => {
  const told: unknown[] = [];
  const created: unknown[] = [];
  const t = await choosing({
    updateThread: (id, { ai }) => {
      told.push([id, ai]);
      return Promise.resolve({ id, projectId: 'p', ai } as Thread);
    },
    acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project),
    createThread: ({ ai }) => {
      created.push(ai);
      return Promise.resolve({ id: 'next', projectId: 'p', ai } as Thread);
    },
  });
  await t.replies(proposing(FIRST));
  expect(t.isAside()).toBe(true);

  await t.openModels();
  await t.pick('Small');
  await t.closeModels();
  const small = { providerId: 'opencode', model: 'small', effort: null };
  expect(told).toEqual([['t1', small]]);
  expect(t.deleted).toEqual([]);
  expect(t.models()).toEqual(['big']);

  await t.click('Begin');
  expect(created).toEqual([small]);
  expect(t.settings.filter((patch) => 'preferredModels' in (patch as object))).toEqual([]);
  // The next new chat starts as Settings say.
  expect(workbenchStore.getState().composerAis).toEqual({});
});

const starting = () => {
  const starts: { done: () => void; fail: () => void }[] = [];
  const asked: (string | null | undefined)[] = [];
  const startProjectSetup: FairuzRpcClient['startProjectSetup'] = ({ model }) => {
    asked.push(model);
    const id = `t${asked.length}`;
    return new Promise((done, fail) =>
      starts.push({
        done: () => done({ thread: { id, projectId: 'p' }, userMessage: unspoken() } as never),
        fail: () => fail(new Error('Too slow')),
      }),
    );
  };
  return { starts, asked, server: { startProjectSetup } };
};

it('leaves the keyboard in the picker when the tutor begins to speak', async () => {
  const t = await choosing();
  await t.openModels();
  const search = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
  search.focus();
  await t.replies(message('assistant', { content: 'What is it for?' }));
  expect(t.isAside()).toBe(true);
  expect(document.activeElement).toBe(search);
  await t.closeModels();
  await settle(() => {});
  expect(document.activeElement).toBe(t.field('Message'));
});

it('leaves no chat of a setup that is skipped while it starts, even before the project is open', async () => {
  const { starts, server } = starting();
  const t = await choosing(server);
  // As while the mark moves into the header.
  await settle(() => useNewProject.getState().setOpening(true));
  await settle(() => starts[0]!.done());
  expect(t.deleted).toEqual(['t1']);
  expect(useNewProject.getState().threadId).toBeNull();
  // It could not be deleted, say, so they are still here.
  await settle(() => useNewProject.getState().setOpening(false));
  expect(starts).toHaveLength(2);
});

it('tries the model that was picked when the start with another one fails', async () => {
  const { starts, asked, server } = starting();
  const t = await choosing(server);
  await t.openModels();
  await t.pick('Small');
  await t.closeModels();
  await settle(() => starts[0]!.fail());
  expect(asked).toEqual(['big', 'small']);
  expect(workbenchStore.getState().globalError).toBeNull();
  expect(useNewProject.getState().projectId).toBe('p');
});

it('begins what comes next with the model that the button names', async () => {
  const created: unknown[] = [];
  const t = await choosing({
    // It stays with the one it has.
    updateThread: () => Promise.reject(new Error('No.')),
    acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project),
    createThread: ({ ai }) => {
      created.push(ai?.model);
      return Promise.resolve({ id: 'next', projectId: 'p', ai } as Thread);
    },
  });
  await t.replies(proposing(FIRST));
  await t.openModels();
  await t.pick('Small');
  await t.closeModels();
  expect(t.model()?.textContent).toContain('Big');
  await t.click('Begin');
  expect(created).toEqual(['big']);
});

it('opens the project on a new chat with the model that the button names', async () => {
  const t = await choosing({
    acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project),
  });
  await t.replies(proposing(FIRST));
  // Changed in Settings since. The setup goes on with the one it has.
  await settle(() =>
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      preferredModels: { opencode: 'small' },
    }),
  );
  expect(t.model()?.textContent).toContain('Big');
  await t.click('Open project');
  expect(went).toMatchObject([{ search: { projectId: 'p', draftThread: true } }]);
  expect(Object.values(workbenchStore.getState().composerAis)).toMatchObject([{ model: 'big' }]);
});

it('leaves the next chat to Settings when nothing was picked', async () => {
  const t = await choosing({
    acceptProjectSetup: () => Promise.resolve({ id: 'p' } as Project),
  });
  await t.replies(proposing(FIRST));
  await t.click('Open project');
  expect(went).toHaveLength(1);
  expect(workbenchStore.getState().composerAis).toEqual({});
});
