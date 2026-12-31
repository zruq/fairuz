// @vitest-environment jsdom
import type {
  AiChoice,
  AppSettings,
  Crop,
  ProviderAuthStatus,
  Resource,
  ProviderDescriptor,
  Thread,
} from '@fairuz/contracts';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { useGreeting } from '../components/guide/use-greeting.ts';
import { useNewChat } from '../components/chat/use-new-chat.ts';
import type { CaptureSubmission } from '../components/pdf/capture.ts';
import { setUpWindow, settle, show } from '../plugins/testing/window.tsx';
import { type ChooseAi, forgetDraftAi, useAiFor, useChatAi, useDefaultAi } from './chat-ai.ts';
import { DEFAULT_APP_SETTINGS } from './provider-selection.ts';
import { queryKeys } from './query-keys.ts';
import {
  useCreateCropMutation,
  useDiscussCropMutation,
  useUpdateSettingsMutation,
} from './use-workbench-data.ts';
import { newChatKey, workbenchStore } from './workbench-store.ts';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({
    navigate: () => Promise.resolve(),
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
beforeEach(() => {
  workbenchStore.setState({
    composerAis: {},
    composerTexts: {},
    sendingChats: {},
    streamingTurns: {},
  });
  workbenchStore.getState().setCurrentChat('p', null);
});

const opus: AiChoice = { providerId: 'claude_code', model: 'opus', effort: 'high' };
const haiku: AiChoice = { providerId: 'claude_code', model: 'haiku', effort: null };
const luna: AiChoice = { providerId: 'opencode', model: 'gpt-6-luna', effort: null };
const provider = (id: AiChoice['providerId'], authStatus: ProviderAuthStatus) =>
  ({
    id,
    displayName: id,
    capabilities: { modelSelection: true },
    health: { providerId: id, available: true, authStatus, warnings: [] },
  }) as unknown as ProviderDescriptor;
const chat = (id: string, ai: AiChoice | null) =>
  ({ id, projectId: 'p', title: id, scope: 'project', ai }) as Thread;

type Place = 'one' | 'other' | 'new' | 'settings';

/** A window with two chats, a new one, and Settings, and what the server was told. */
async function open({ isBroken = false, isSignedIn = true, isSlow = false } = {}) {
  /** Answers of a slow server, to let go one by one. */
  const answers: Array<(isSaved: boolean) => void> = [];
  const told: unknown[] = [];
  let settings = {
    ...DEFAULT_APP_SETTINGS,
    preferredProviderId: 'claude_code' as const,
    preferredModels: { claude_code: 'opus' },
    preferredEfforts: { claude_code: 'high' },
  };
  // The last one is of a project that has not been opened.
  let threads = [chat('one', opus), chat('other', opus), { ...chat('far', haiku), projectId: 'q' }];
  const sent: Array<AiChoice & { threadId: string }> = [];
  /** What each chat was made with. */
  const begun: Array<AiChoice | undefined> = [];
  const detail = (id: string) => ({
    thread: threads.find((one) => one.id === id)!,
    messages: [],
    captures: [],
    queuedCaptureIds: [],
  });
  const shown = {} as Record<Place, { ai: AiChoice | null; choose: ChooseAi }>;
  const tools = {} as {
    aiFor: ReturnType<typeof useAiFor>;
    greet: ReturnType<typeof useGreeting>['greet'];
    newChat: ReturnType<typeof useNewChat>;
    capture: ReturnType<typeof useCreateCropMutation>['mutateAsync'];
    discuss: ReturnType<typeof useDiscussCropMutation>['mutateAsync'];
    change: ReturnType<typeof useUpdateSettingsMutation>['mutate'];
  };
  function Page() {
    shown.one = useChatAi({ threadId: 'one', projectId: 'p' });
    shown.other = useChatAi({ threadId: 'other', projectId: 'p' });
    shown.new = useChatAi({ threadId: undefined, projectId: 'p' });
    shown.settings = useDefaultAi();
    tools.aiFor = useAiFor();
    tools.greet = useGreeting().greet;
    tools.newChat = useNewChat();
    tools.capture = useCreateCropMutation().mutateAsync;
    tools.discuss = useDiscussCropMutation().mutateAsync;
    tools.change = useUpdateSettingsMutation().mutate;
    return null;
  }
  const { cache } = await show(
    [],
    <Page />,
    {},
    {
      listProviders: async () => ({
        providers: [
          provider('claude_code', isSignedIn ? 'ready' : 'unauthenticated'),
          provider('opencode', 'ready'),
        ],
      }),
      getSettings: async () => settings,
      updateSettings: async (patch) => {
        told.push(patch);
        if (isSlow && !(await new Promise<boolean>((resolve) => answers.push(resolve)))) {
          throw new Error('No.');
        }
        return (settings = { ...settings, ...patch } as typeof settings);
      },
      listThreads: async ({ projectId }) => threads.filter((one) => one.projectId === projectId),
      getThread: async (id) => detail(id),
      createThread: async ({ projectId, ai }) => {
        begun.push(ai);
        const made = { ...chat('made', ai ?? null), projectId };
        threads = [made, ...threads];
        return made;
      },
      createCrop: async ({ ai }) => {
        begun.push(ai);
        return { crop: { id: 'c' } as Crop, thread: chat('asked', ai ?? null) };
      },
      attachCropToThread: async () => ({ crop: { id: 'c' } as Crop, thread: null }),
      sendMessage: async (input) => {
        sent.push(input as (typeof sent)[number]);
        throw new Error('That is all the test needs.');
      },
      updateThread: async (id, { ai }) => {
        told.push([id, ai]);
        if (isBroken) {
          // It got a title in the meantime.
          threads = threads.map((one) => (one.id === id ? { ...one, title: 'Kernels' } : one));
          workbenchStore.getState().handleServerEvent(
            {
              kind: 'thread.updated',
              threadId: 'one',
              detail: { ...detail('one'), thread: { ...chat('one', opus), title: 'Kernels' } },
            },
            cache,
          );
          throw new Error('No.');
        }
        if (isSlow && !(await new Promise<boolean>((resolve) => answers.push(resolve)))) {
          throw new Error('No.');
        }
        threads = threads.map((one) => (one.id === id ? { ...one, ai: ai! } : one));
        return threads.find((one) => one.id === id)!;
      },
    },
  );
  await settle();
  await settle();
  return {
    ...tools,
    told,
    begun,
    answer: (isSaved: boolean) => settle(() => answers.shift()!(isSaved)),
    /** All that is on its way fails at once. */
    loseConnection: async () => {
      await settle(() => answers.splice(0).forEach((answer) => answer(false)));
      await settle();
    },
    /** What the last message went out with. */
    lastSent: () => {
      const { threadId, providerId, model, effort } = sent.at(-1)!;
      return [threadId, { providerId, model, effort }];
    },
    models: () =>
      (['one', 'other', 'new', 'settings'] as const).map((place) => shown[place].ai?.model),
    /** The rest of what Settings show. */
    settings: () => cache.getQueryData<AppSettings>(queryKeys.settings)!,
    titles: () => cache.getQueryData<Thread[]>(queryKeys.threads('p'))?.map(({ title }) => title),
    choose: async (place: Place, ai: AiChoice) => {
      await settle(() => shown[place].choose(ai));
      await settle();
    },
    /** What the page says now, which can be another function than before. */
    aiFor: (...of: Parameters<typeof tools.aiFor>) => tools.aiFor(...of),
  };
}

it('changes in a chat for that chat alone', async () => {
  const t = await open();
  expect(t.models()).toEqual(['opus', 'opus', 'opus', 'opus']);
  await t.choose('one', haiku);
  expect(t.models()).toEqual(['haiku', 'opus', 'opus', 'opus']);
  expect(t.told).toEqual([['one', haiku]]);
  // What is sent there from somewhere else goes by it as well.
  expect([t.aiFor('one'), t.aiFor('other'), t.aiFor()]).toEqual([haiku, opus, opus]);
});

it('changes in Settings for the chats that are still to come', async () => {
  const t = await open();
  // Also for one where something was picked before, and which has not begun.
  await t.choose('new', luna);
  await t.choose('settings', haiku);
  expect(t.models()).toEqual(['opus', 'opus', 'haiku', 'haiku']);
});

it('shows what is picked in Settings at once, and what was saved in the end', async () => {
  const t = await open({ isSlow: true });
  await t.choose('settings', haiku);
  expect(t.models()).toEqual(['opus', 'opus', 'haiku', 'haiku']);
  await t.choose('settings', { ...haiku, model: 'sonnet' });
  await t.answer(false);
  expect(t.models()[3]).toBe('sonnet');
  await t.answer(false);
  await settle();
  expect(t.models()).toEqual(['opus', 'opus', 'opus', 'opus']);
});

it('ends on what the server has when other settings fail after a choice, and with it', async () => {
  const t = await open({ isSlow: true });
  const { theme } = t.settings();
  await t.choose('settings', haiku);
  await settle(() => t.change({ theme: 'light' }));
  await settle(() => t.change({ theme: 'dark' }));
  expect([t.models()[3], t.settings().theme]).toEqual(['haiku', 'dark']);
  // The effort went with the model it was picked for.
  expect(t.settings().preferredEfforts).toEqual({});
  await t.answer(false);
  await t.answer(false);
  await t.answer(false);
  await settle();
  expect([t.models()[3], t.settings().theme]).toEqual(['opus', theme]);
  expect(t.settings().preferredEfforts).toEqual({ claude_code: 'high' });
});

it('goes back when all that is on its way fails at once', async () => {
  const t = await open({ isSlow: true });
  await t.choose('one', haiku);
  await t.choose('one', luna);
  await t.choose('settings', haiku);
  await t.choose('settings', { ...haiku, model: 'sonnet' });
  await t.loseConnection();
  expect(t.models()).toEqual(['opus', 'opus', 'opus', 'opus']);
});

it('leaves the AI they chose when another model of the one that stands in is picked', async () => {
  const t = await open({ isSignedIn: false });
  await t.choose('settings', luna);
  expect(t.told).toEqual([
    { preferredModels: { opencode: 'gpt-6-luna' }, preferredEfforts: { opencode: null } },
  ]);
});

it('can be changed before the first message, and starts over with the next chat', async () => {
  const t = await open();
  await t.choose('new', haiku);
  expect(t.models()).toEqual(['opus', 'opus', 'haiku', 'opus']);
  // There is no chat yet that the server could know of.
  expect(t.told).toEqual([]);
  await settle(() => forgetDraftAi('p'));
  expect(t.models()).toEqual(['opus', 'opus', 'opus', 'opus']);
});

it('stays on the last of several choices while the server answers to the ones before', async () => {
  const t = await open({ isSlow: true });
  await t.choose('one', haiku);
  await t.choose('one', luna);
  await t.answer(true);
  expect(t.models()[0]).toBe('gpt-6-luna');
  await t.answer(true);
  expect(t.models()[0]).toBe('gpt-6-luna');
});

it.each([
  { answers: [false, true], ends: 'gpt-6-luna' },
  { answers: [true, false], ends: 'haiku' },
  { answers: [false, false], ends: 'opus' },
])('ends on what was saved of two choices: $answers', async ({ answers, ends }) => {
  const t = await open({ isSlow: true });
  await t.choose('one', haiku);
  await t.choose('one', luna);
  await t.answer(answers[0]!);
  expect(t.models()[0]).toBe('gpt-6-luna');
  await t.answer(answers[1]!);
  expect(t.models()[0]).toBe(ends);
});

it('goes back to what it was when it could not be saved', async () => {
  const t = await open({ isBroken: true });
  await t.choose('one', haiku);
  expect(t.told).toEqual([['one', haiku]]);
  expect(t.models()).toEqual(['opus', 'opus', 'opus', 'opus']);
  // Only that: what else changed about the chat stays.
  expect(t.titles()).toEqual(['Kernels', 'other']);
});

it('goes for what is started while the new chat is at hand, and for nothing else', async () => {
  const t = await open();
  await t.choose('new', haiku);
  // An old chat is on screen: what starts now is not the new chat they were writing in.
  workbenchStore.getState().setCurrentChat('p', 'one');
  await settle(() => t.newChat.start('Make me a plan.'));
  expect(t.lastSent()).toEqual(['made', opus]);
  expect(t.models()[2]).toBe('haiku');

  workbenchStore.getState().setCurrentChat('p', null);
  await settle(() => t.newChat.start('Make me a plan.'));
  expect(t.lastSent()).toEqual(['made', haiku]);
  // That was the new chat. The next one starts as Settings say.
  expect(t.models()[2]).toBe('opus');
});

it('goes for a question about a passage, and stays where there is text for later', async () => {
  const t = await open();
  const passage = {
    projectId: 'p',
    resource: { id: 'r' } as Resource,
    activeThreadId: undefined,
    submission: { mode: 'new_thread', captureKind: 'text_highlight' } as CaptureSubmission,
  };
  await t.choose('new', haiku);
  workbenchStore.getState().setComposerText(newChatKey('p'), 'Half a question');
  await settle(() => void t.capture(passage));
  expect(t.models()[2]).toBe('haiku');

  workbenchStore.getState().setComposerText(newChatKey('p'), '');
  const crop = { id: 'c', projectId: 'p', resourceId: 'r', pageNum: 1, extractedText: 'Roads' };
  await settle(() => {
    void t.discuss({
      crop: crop as Crop,
      resourceTitle: 'Law',
      attachPng: false,
      activeThreadId: undefined,
      which: 'new',
    });
  });
  expect(t.models()[2]).toBe('opus');

  await settle(() => void t.capture(passage));
  expect(t.begun).toEqual([haiku, haiku, undefined]);
});

it('has a tutor speak first with the AI of a chat that was not loaded yet', async () => {
  const t = await open();
  expect(t.aiFor('far')).toEqual(opus);
  const asked: unknown[] = [];
  await settle(() => {
    void t.greet('q', 'far', async ({ providerId, model, effort }) => {
      asked.push({ providerId, model, effort });
      return { turn: null, isBusy: false };
    });
  });
  await settle();
  expect(asked).toEqual([haiku]);
});
