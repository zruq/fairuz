// @vitest-environment jsdom
import type { AskTutorInput, PluginReport, Resource, ThreadDetailResult } from '@fairuz/contracts';
import { attachmentLink, SkillDefinitionSchema } from '@fairuz/contracts';
import { createRef } from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { MessageText } from '../../components/chat/message-text.tsx';
import { ChatItemsProvider } from '../../components/chat/tokens/chat-items.tsx';
import { PluginSwitches } from '../testing/switches.tsx';
import { ChatQueues } from '../../components/chat/chat-queues.tsx';
import { TutorComposer, type TutorComposerHandle } from '../../components/tutor-composer.tsx';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { newsWaiting, reportsOnScreen } from '../../state/active-view.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import {
  emptyProjectTabs,
  focusedTab,
  getProjectTabs,
  openTab,
  revealTab,
  useProjectTabs,
  useWorkbenchTabs,
} from '../../state/workbench-tabs.ts';
import { openersFor, type Topic } from '../../lib/openers.ts';
import { useTopic } from '../../state/use-topic.ts';
import { deckItem, layNothingOut, setUpWindow, settle, show } from '../testing/window.tsx';
import type { ItemViewProps, Tutor } from '../plugin.ts';
import { replacePlugins } from '../plugins.ts';
import { DECK, notable } from '../testing/deck.tsx';
import { ItemStage } from './item-stage.tsx';
import { useNewItem } from './use-item-actions.ts';

const navigate = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => navigate,
  useRouter: () => ({
    navigate,
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

// jsdom can't open a picture.
vi.mock('../../lib/pictures.ts', () => ({
  pictureFile: async () => ({ fileBase64: 'cG5n', mimeType: 'image/png', width: 1, height: 1 }),
}));

setUpWindow();
// The message box loads its editor when it is first shown, which can take longer than a test may.
beforeAll(() => import('../../components/rich-field/rich-field-editor.tsx'), 60_000);

const { id } = deckItem();
const CHAT = 'thr_1';
const SAVED = { [id]: '{"cards":["ser = to be","ir = to go"]}' };
const FIRST = 'Card 1 of 2: “ser”. It has an answer that they have not seen yet.';

type Sent = Parameters<FairuzRpcClient['sendMessage']>[0];

const store = () => workbenchStore.getState();
const showTab = (kind: 'plugin_item' | 'note', tabId: string, preview = false) =>
  useWorkbenchTabs
    .getState()
    .update('p', (tabs) => revealTab(tabs, { kind, id: tabId }, { preview }));
const said = (reports: readonly PluginReport[] | undefined) =>
  (reports ?? []).map(({ itemId, about, text }) => ({ itemId, about, text }));

beforeEach(() => {
  layNothingOut();
  useWorkbenchTabs.setState({ byProject: { p: emptyProjectTabs() } });
  showTab('plugin_item', id);
  // All of it: a message that failed keeps what waits in its chat back, also in the next test.
  workbenchStore.setState(
    {
      ...workbenchStore.getInitialState(),
      lastActiveThreadId: CHAT,
      lastActiveProjectId: 'p',
    },
    true,
  );
});

/** A deck in its tab with its cards being studied, and the message box of the open chat. */
const composer = createRef<TutorComposerHandle>();
async function study(
  more: Partial<FairuzRpcClient> = {},
  chat: string | undefined = CHAT,
  item = deckItem(),
) {
  const sent: Sent[] = [];
  const page = (
    <>
      <PluginSwitches />
      <ItemStage itemId={id} onClose={() => undefined} />
      <ChatItemsProvider projectId="p" crops={[]} onOpen={() => undefined}>
        <ChatQueues />
        <TutorComposer
          ref={composer}
          projectId="p"
          activeThreadId={chat}
          onThreadCreated={() => undefined}
          captures={[]}
          capturesReady
        />
      </ChatItemsProvider>
    </>
  );
  const t = await show([item], page, SAVED, {
    getThread: async () =>
      ({
        thread: { id: CHAT, projectId: 'p' },
        messages: [{ id: 'msg_0', role: 'assistant', content: 'Hello', steps: [] }],
        captures: [],
        queuedCaptureIds: ['crop_waiting'],
      }) as unknown as ThreadDetailResult,
    sendMessage: async (input) => {
      sent.push(input);
      return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } as never };
    },
    ...more,
  });
  await t.press('Study');
  // The editor is there a moment after the message box.
  await vi.waitFor(async () => {
    await settle();
    expect(t.host.querySelector('[contenteditable="true"]')).not.toBeNull();
  });
  const write = async (text: string) => {
    await settle(() => store().setComposerDraft(text));
    await settle();
  };
  return { ...t, sent, write, box: () => store().composerTexts[chat ?? 'draft/p'] ?? '' };
}

/** The view says that they came to its end. Gives whether the tutor was told. */
async function reachedEnd(tutor: () => Tutor | null): Promise<boolean> {
  let isTold: Promise<boolean> | undefined;
  await settle(() => {
    isTold = tutor()!.next.reachedEnd();
  });
  return isTold!;
}

describe('what a plugin tells the tutor', () => {
  it('goes with a message as it is on screen then', async () => {
    const t = await study();
    await t.write('Which verb is this?');
    await t.press('Show');
    await t.press('Send');
    expect(t.sent.map(({ content, reports }) => [content, said(reports)])).toEqual([
      [
        'Which verb is this?',
        [
          {
            itemId: id,
            about: 'screen',
            text: 'Card 1 of 2: “ser”. The answer is on it: “to be”.',
          },
        ],
      ],
    ]);
  });

  it('is not said when the learner can’t see the item, or has closed it', async () => {
    const t = await study();
    expect(said(reportsOnScreen('p')).map(({ text }) => text)).toEqual([FIRST]);
    showTab('note', 'np_1');
    expect(reportsOnScreen('p')).toEqual([]);
    showTab('plugin_item', id);
    expect(reportsOnScreen('p')).toHaveLength(1);
    await t.render(null);
    expect(store().itemsOnScreen).toEqual({});
  });

  it('shows in the sent message, and opens its item', async () => {
    const opened = vi.fn();
    const report = {
      id: 'r1',
      pluginId: 'flashcards',
      itemId: id,
      about: 'screen' as const,
      text: FIRST,
    };
    const link = attachmentLink({ kind: 'report', id: 'r1' }, 'Card 1 of 2');
    const t = await show(
      [deckItem()],
      <ChatItemsProvider projectId="p" crops={[]} onOpen={opened}>
        <MessageText content={`${link} Which one?`} sent={{ quizRef: null, reports: [report] }} />
      </ChatItemsProvider>,
    );
    await t.press('Card 1 of 2');
    expect(opened).toHaveBeenCalledWith({ kind: 'plugin_item', id }, null);
  });

  it('sends what happened with the next message, the last time only, and keeps it out of the box', async () => {
    const t = await study();
    await t.press('Missed it');
    await t.press('Knew it');
    await settle();
    expect(said(store().composerReports[CHAT])).toEqual([
      { itemId: id, about: 'happened', text: '2 cards, 1 wrong\nser' },
    ]);
    expect(t.box()).toBe('');

    await t.press('Study');
    await t.press('Knew it');
    await t.press('Knew it');
    await settle();
    expect(t.box()).toBe('');
    // It is not a message of its own.
    expect(t.button('Send')!.disabled).toBe(true);

    await t.write('What next?');
    await t.press('Send');
    expect(t.sent[0]!.content).toBe('What next?');
    expect(said(t.sent[0]!.reports)).toEqual([
      { itemId: id, about: 'happened', text: '2 cards, 0 wrong' },
    ]);
    expect(store().composerReports).toEqual({});
  });

  it('sends what happened with something picked too, once', async () => {
    const t = await study();
    await t.press('Knew it');
    await t.press('Knew it');
    await settle(() => composer.current!.say({ message: 'Quiz me on this', skillId: 'quiz' }));
    await settle(() => composer.current!.say({ message: 'Explain it' }));
    expect(t.sent.map(({ reports }) => said(reports))).toEqual([
      [{ itemId: id, about: 'happened', text: '2 cards, 0 wrong' }],
      [],
    ]);
  });

  it('keeps what happened for the next message when one could not be sent', async () => {
    const t = await study({ sendMessage: async () => Promise.reject(new Error('No connection')) });
    await t.press('Knew it');
    await t.press('Knew it');
    await settle(() => composer.current!.say({ message: 'Explain it' }));
    await settle();
    expect(said(store().composerReports[CHAT])).toEqual([
      { itemId: id, about: 'happened', text: '2 cards, 0 wrong' },
    ]);
  });

  it('goes with a message in another chat too while the item is in front, and is taken back', async () => {
    const t = await study();
    const news = { id: 'n', pluginId: 'flashcards', itemId: id, about: 'happened' } as const;
    await settle(() => store().addComposerReport({ ...news, text: 'One wrong' }, 'thr_other'));
    await t.write('Why was that wrong?');
    await t.press('Send');
    expect(said(t.sent[0]!.reports).at(-1)).toMatchObject({ about: 'happened', text: 'One wrong' });
    expect(store().composerReports).toEqual({});

    // Of one item only the last is news, whichever chat was open.
    await settle(() => {
      store().addComposerReport({ ...news, text: 'Old' }, 'thr_other');
      store().addComposerReport({ ...news, id: 'm', text: 'New' }, CHAT);
    });
    expect(store().composerReports).toMatchObject({ [CHAT]: [{ text: 'New' }] });
    expect(store().composerReports.thr_other).toBeUndefined();
    // It stays with its chat while the item is not in front.
    showTab('note', 'np_1');
    expect(newsWaiting('thr_other', 'p')).toEqual([]);
    expect(newsWaiting(CHAT, 'p')).toHaveLength(1);

    // Taken back, it does not go with what waits for its turn either.
    const queued = { id: 'q', content: 'Why?', drawings: [], quiz: null, sendNow: false };
    await settle(() =>
      workbenchStore.setState({
        queuedMessages: {
          thr_other: [
            { ...queued, held: true, activeView: null, reports: [{ ...news, text: 'Old' }] },
            {
              ...queued,
              id: 'done',
              content: '',
              activeView: null,
              reports: [{ ...news, about: 'finished', text: 'Old' }],
            },
          ],
        },
      }),
    );
    await settle(() => store().forgetNews({ pluginId: 'flashcards', itemId: id }));
    expect(store().composerReports).toEqual({});
    expect(store().queuedMessages.thr_other).toMatchObject([{ content: 'Why?', reports: [] }]);
  });

  it('keeps the tab once something happened, though nothing was saved', async () => {
    useWorkbenchTabs.setState({ byProject: { p: emptyProjectTabs() } });
    showTab('plugin_item', id, true);
    const isPassing = () => focusedTab(getProjectTabs('p')!)!.preview;
    const t = await study();
    await t.press('Missed it');
    expect(isPassing()).toBe(true);
    await t.press('Knew it');
    expect(isPassing()).toBe(false);
  });

  it('sends what was put in the box, and not what was taken out of it', async () => {
    const t = await study();
    await t.press('Send to chat');
    const taken = {
      id: 'taken',
      pluginId: 'flashcards',
      itemId: id,
      about: 'excerpt' as const,
      text: 'ir',
    };
    await settle(() => {
      store().setRemovedAttachments(CHAT, ['report/taken']);
      store().addComposerReport(taken);
    });
    await t.write('Why?');
    await t.press('Send');
    expect(said(t.sent[0]!.reports)).toEqual([
      { itemId: id, about: 'screen', text: FIRST },
      { itemId: id, about: 'excerpt', text: 'ser' },
    ]);
  });

  it('takes it out of the box when the plugin is turned off', async () => {
    const t = await study();
    await t.press('Send to chat');
    await settle();
    const [report] = store().composerReports[CHAT]!;
    expect(t.box()).toContain(report!.id);
    await t.press('Decks');
    await settle();
    expect(t.box()).not.toContain(report!.id);
    await t.press('Decks');
    await settle();
    expect(t.box()).toContain(report!.id);
  });

  it('keeps it with a message that waits, and gives it back for editing', async () => {
    const t = await study();
    await t.press('Send to chat');
    await t.write('Why this one?');
    await settle(() =>
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    await t.press('Send after this reply');
    // What was on screen when they wrote it.
    await t.press('Show');
    const [waiting] = store().queuedMessages[CHAT]!;
    expect(said(waiting!.reports)).toEqual([
      { itemId: id, about: 'screen', text: FIRST },
      { itemId: id, about: 'excerpt', text: 'ser' },
    ]);
    expect(store().composerReports).toEqual({});
    await t.press('Edit in the composer');
    expect(said(store().composerReports[CHAT])).toEqual([
      { itemId: id, about: 'excerpt', text: 'ser' },
    ]);
    expect(t.box()).toContain('Why this one?');
  });
});

describe('starting something with the tutor', () => {
  it('sends it at once, and leaves the message box and what waits there alone', async () => {
    const t = await study();
    await t.write('Half a thought');
    await t.press('Explain');
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      threadId: CHAT,
      content: 'Explain “ser”.',
      heldCaptureIds: ['crop_waiting'],
    });
    expect(said(t.sent[0]!.reports)).toEqual([{ itemId: id, about: 'screen', text: FIRST }]);
    expect(t.box()).toBe('Half a thought');
  });

  it('waits for the reply that is being written', async () => {
    const t = await study();
    await settle(() =>
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    await t.press('Explain');
    expect(t.sent).toEqual([]);
    expect(store().queuedMessages[CHAT]).toMatchObject([
      { content: 'Explain “ser”.', reports: [{ about: 'screen', text: FIRST }] },
    ]);
    await settle(() => workbenchStore.setState({ streamingTurns: {} }));
    await settle();
    expect(t.sent.map(({ content }) => content)).toEqual(['Explain “ser”.']);
  });

  it('keeps how it went for the next message when a waiting result is taken out', async () => {
    const t = await study();
    await settle(() => {
      const text = '2 cards, 1 wrong';
      const finished = {
        id: 'r',
        pluginId: 'flashcards',
        itemId: id,
        about: 'finished',
        text,
      } as const;
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
        queuedMessages: {
          [CHAT]: [
            {
              id: 'q',
              content: '',
              drawings: [],
              quiz: null,
              reports: [finished],
              sendNow: false,
              activeView: null,
            },
          ],
        },
      });
    });
    expect(t.host.querySelector('.chat-news')!.textContent).toContain(deckItem().title);
    await t.press('Remove');
    expect(store().queuedMessages[CHAT] ?? []).toEqual([]);
    expect(said(store().composerReports[CHAT])).toEqual([
      { itemId: id, about: 'happened', text: '2 cards, 1 wrong' },
    ]);
  });

  it('goes by what happened last, whatever still waits in the queue of another chat', async () => {
    const report = (about: 'happened' | 'finished', text: string) =>
      ({ id: text, pluginId: 'interactive-test', itemId: id, about, text }) as const;
    let tutor: Tutor | null = null;
    const View = (props: ItemViewProps) => {
      tutor = props.tutor;
      return (
        <>
          <button type="button">Study</button>
          <button type="button">Here</button>
        </>
      );
    };
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View } } }]);
    const t = await study();
    const queued = { id: 'q', content: '', drawings: [], quiz: null, sendNow: false };
    await settle(() =>
      workbenchStore.setState({
        queuedMessages: {
          thr_other: [
            { ...queued, held: true, activeView: null, reports: [report('finished', 'Old')] },
          ],
        },
        composerReports: { thr_other: [report('happened', 'New')] },
      }),
    );
    await t.press('Here');
    await settle(() => tutor!.finished());
    await settle();
    expect(said(t.sent.at(-1)!.reports).at(-1)).toMatchObject({ about: 'finished', text: 'New' });
    expect(store().queuedMessages.thr_other ?? []).toEqual([]);

    // Taken out of the queue by hand, it can be said again during the same reply.
    await settle(() => tutor!.happened('Seven of ten'));
    await settle(() =>
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    for (let time = 0; time < 2; time++) {
      await t.press('Here');
      await settle(() => tutor!.finished());
      expect(said(store().queuedMessages[CHAT]![0]!.reports).at(-1)?.text).toBe('Seven of ten');
      await t.press('Remove');
      expect(store().queuedMessages[CHAT] ?? []).toEqual([]);
    }
  });

  it('does not take another reply for the one to a result that was never sent', async () => {
    let tutor: Tutor | null = null;
    const View = (props: ItemViewProps) => {
      tutor = props.tutor;
      return <button type="button">Study</button>;
    };
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View } } }]);
    await study({ sendMessage: async () => Promise.reject(new Error('No connection')) });
    expect(await reachedEnd(() => tutor)).toBe(false);
    // They write something else in that chat, and come to the end again meanwhile.
    await settle(() =>
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    expect(await reachedEnd(() => tutor)).toBe(true);
    expect(store().queuedMessages[CHAT]).toMatchObject([
      { content: '', reports: [{ about: 'finished' }] },
    ]);
  });

  it('says that nobody was told to all who wait for it, and forgets nothing newer', async () => {
    let tutor: Tutor | null = null;
    const View = (props: ItemViewProps) => {
      tutor = props.tutor;
      return <button type="button">Study</button>;
    };
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View } } }]);
    let fail = () => {};
    const sent = vi.fn(
      () => new Promise<never>((_, reject) => (fail = () => reject(new Error('No connection')))),
    );
    const t = await study({ sendMessage: sent });
    const results: Promise<boolean>[] = [];
    const finish = async () => {
      await t.press('Study');
      await settle(() => void results.push(tutor!.next.finished()));
    };
    await settle(() => tutor!.happened('Seven of ten'));
    await finish();
    await finish();
    // Something newer waits in the queue while the first is on its way.
    await settle(() => tutor!.happened('Eight of ten'));
    await finish();
    expect(store().queuedMessages[CHAT]).toHaveLength(1);
    await settle(() => fail());
    expect(await Promise.all(results)).toEqual([false, false, true]);

    // The tutor is on that one by now, so it does not go out again.
    await settle(() =>
      workbenchStore.setState({
        queuedMessages: {},
        composerReports: {},
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    await finish();
    expect(await results.at(-1)).toBe(true);
    expect(store().queuedMessages).toEqual({});
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('makes a chat when none is open', async () => {
    workbenchStore.setState({ lastActiveThreadId: null });
    const created = vi.fn(async () => ({ id: 'thr_new', projectId: 'p' }) as never);
    // Also when the tutor made the item in another: words are for the chat at hand.
    const item = deckItem({ madeInThreadId: 'thr_made' });
    const t = await study({ createThread: created }, undefined, item);
    await t.press('Explain');
    expect(created).toHaveBeenCalledOnce();
    expect(t.sent.map(({ threadId, content }) => [threadId, content])).toEqual([
      ['thr_new', 'Explain “ser”.'],
    ]);
  });

  it('says so without a provider, and leaves the learner in the middle of what they do', async () => {
    const t = await show([deckItem()], <ItemStage itemId={id} onClose={() => undefined} />, SAVED, {
      listProviders: async () => ({ providers: [] }),
    });
    const card = () => t.host.querySelector('[data-testid="card"] p')?.textContent;
    const refused = 'Connect an AI provider to start chatting.';
    await t.press('Study');
    await t.press('Knew it');
    navigate.mockClear();
    await t.press('Explain');
    expect(t.host.textContent).toContain(refused);
    expect(navigate).not.toHaveBeenCalled();
    expect(card()).toBe('ir');

    // On the way to its button.
    const typed = (key: string) =>
      settle(() => {
        const event = new KeyboardEvent('keydown', { bubbles: true, key });
        t.button('Explain')!.dispatchEvent(event);
      });
    await typed('Tab');
    expect(t.host.textContent).toContain(refused);
    await typed('e');
    expect(t.host.textContent).not.toContain(refused);
    await t.press('Explain');
    expect(t.host.textContent).toContain(refused);

    await t.press('Show');
    expect(t.host.textContent).not.toContain(refused);
    expect(card()).toBe('ir = to go');
    await t.press('Explain');
    await t.press('Open settings');
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ to: '/settings', hash: 'ai' }));
  });
});

describe('something picked in the chat instead of written', () => {
  it('goes out with what is on screen, and with what was sent to the box', async () => {
    const t = await study();
    await settle(() => composer.current!.say({ message: 'Quiz me on this', skillId: 'quiz' }));
    expect(t.sent).toMatchObject([{ content: 'Quiz me on this', skillId: 'quiz' }]);
    expect(said(t.sent[0]!.reports)).toEqual([{ itemId: id, about: 'screen', text: FIRST }]);

    await t.press('Send to chat');
    await settle();
    const token = t.box().trim();
    expect(token).toContain('fairuz-attachment:report/');
    await settle(() => composer.current!.say({ message: 'Explain it' }));
    expect(t.sent[1]!.content).toBe(`${token} Explain it`);
    expect(said(t.sent[1]!.reports)).toEqual([
      { itemId: id, about: 'screen', text: FIRST },
      { itemId: id, about: 'excerpt', text: 'ser' },
    ]);
    expect(t.box()).toBe('');
  });

  it('keeps all of it while it waits for its turn', async () => {
    const t = await study();
    await settle(() =>
      workbenchStore.setState({
        streamingTurns: {
          [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] },
        },
      }),
    );
    await settle(() => composer.current!.say({ message: 'Quiz me on this', skillId: 'quiz' }));
    expect(t.sent).toEqual([]);
    await t.press('Show');
    await settle(() => workbenchStore.setState({ streamingTurns: {} }));
    await settle();
    expect(t.sent).toMatchObject([
      { content: 'Quiz me on this', skillId: 'quiz', reports: [{ about: 'screen', text: FIRST }] },
    ]);
  });
});

describe('what a new chat can say about an item', () => {
  let topic: Topic | null = null;
  function Shown() {
    topic = useTopic('p', useProjectTabs('p'));
    return <PluginSwitches />;
  }
  const saved = deckItem();
  const openers = [{ message: { id: 'Ask me about these', message: 'Ask me about these' } }];
  const open = (item = saved) =>
    show([item], <Shown />, {}, { listResources: async () => [], listNotePages: async () => [] });

  it('is what its plugin brings, and nothing while that is off', async () => {
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, openers } } }]);
    const t = await open();
    expect(topic).toEqual({
      kind: 'plugin_item',
      openers: [{ message: 'Ask me about these' }],
    });
    await t.press('Decks');
    expect(topic).toEqual({ kind: 'none' });
  });

  it('is on the cover of a book what the aids of plugins have for it, while they are on', async () => {
    const book = { id: 'book', projectId: 'p', title: 'Verbs', kind: 'pdf' };
    const file = { ...book, pageCount: 90, toc: [], sha256: 'b' } as unknown as Resource;
    const plugin = {
      id: notable.id,
      kind: 'deck',
      tools: [],
      onPassage: false,
      onFirstPages: true,
      recipeOnly: false,
    };
    const skill = SkillDefinitionSchema.parse({
      frontmatter: {
        schemaVersion: 1,
        id: `${notable.id}/make`,
        name: 'Deck',
        description: 'Cards.',
        primitive: 'thread',
        message: 'What should I know?',
      },
      body: 'Make them.',
      pack: 'plugins',
      filePath: 'make.md',
      updatedAt: '2026-12-25T00:00:00.000Z',
      plugin,
    });
    useWorkbenchTabs
      .getState()
      .update('p', () =>
        openTab(emptyProjectTabs(), { kind: 'pdf', id: 'book' }, { page: 1, preview: false }),
      );
    const t = await show(
      [],
      <Shown />,
      {},
      {
        listResources: async () => [file],
        listNotePages: async () => [],
        listSkills: async () => ({ skills: [skill], warnings: [] }),
      },
    );
    const said = () => openersFor(topic!).map(({ message }) => message);
    await vi.waitFor(() =>
      expect(said()).toEqual([
        'What is this about?',
        'What should I know?',
        'Go through it with me',
      ]),
    );
    await t.press('Decks');
    expect(said()).toEqual(['What is this about?', 'Go through it with me']);
    useWorkbenchTabs.getState().forget('p');
  });

  it.each<[string, unknown]>([
    ['is no list', 'Ask me'],
    ['has nothing in it', [null, {}, { message: 5 }, { message: { id: '', message: '' } }]],
  ])('is what core has where the list of its plugin %s', async (_, openers) => {
    replacePlugins([
      { ...notable, items: { deck: { ...notable.items!.deck!, openers } as never } },
    ]);
    await open();
    expect(topic).toEqual({ kind: 'plugin_item', openers: [] });
    expect(openersFor(topic!)).toHaveLength(3);
  });

  it('is what makes sense of a list, each thing once', async () => {
    const openers = [
      null,
      { message: { id: 'Quiz me' }, skillId: 5 },
      { message: { id: 'Quiz me' } },
    ];
    replacePlugins([
      { ...notable, items: { deck: { ...notable.items!.deck!, openers } as never } },
    ]);
    await open();
    expect(topic).toEqual({ kind: 'plugin_item', openers: [{ message: 'Quiz me' }] });
  });

  it('is nothing about one that was never changed', async () => {
    await open({ ...saved, dataVersion: null });
    expect(topic).toEqual({ kind: 'none' });
  });
});

describe('the button that makes a new item', () => {
  function New() {
    const { create, isCreating } = useNewItem('p');
    return (
      <button type="button" disabled={isCreating} onClick={() => void create(DECK)}>
        New deck
      </button>
    );
  }
  const press = async (askForNew: unknown) => {
    replacePlugins([
      { ...notable, items: { deck: { ...notable.items!.deck!, askForNew } as never } },
    ]);
    const sent: Sent[] = [];
    const made: string[] = [];
    const t = await show(
      [],
      <New />,
      {},
      {
        createThread: async () => ({ id: 'thr_new', projectId: 'p' }) as never,
        sendMessage: async (input) => {
          sent.push(input);
          return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } as never };
        },
        createPluginItem: async ({ title }) => {
          made.push(title);
          return deckItem({ title });
        },
      },
    );
    // A double click. The clock stands still, or a slow computer would make two clicks of it.
    const clock = vi.spyOn(performance, 'now').mockReturnValue(performance.now());
    await t.press('New deck');
    await t.press('New deck');
    clock.mockRestore();
    return { made, sent: sent.map((s) => [s.threadId, s.content, s.skillId]) };
  };

  it('asks the tutor for one in a new chat where its kind says so, and makes none', async () => {
    const message = { id: 'Make me a deck', message: 'Make me a deck' };
    expect(await press({ message, skillId: 'practice-drill' })).toEqual({
      made: [],
      sent: [['thr_new', 'Make me a deck', 'practice-drill']],
    });
  });

  it.each([
    ['nothing is said about it', undefined],
    ['there are no words', { message: { id: '' }, skillId: 'practice-drill' }],
  ])('makes an empty one where %s', async (_, askForNew) => {
    expect(await press(askForNew)).toEqual({ made: ['Deck'], sent: [] });
  });
});

describe('what uses the learner’s plan', () => {
  it('needs a click or a key in the item, one for each', async () => {
    let tutor: Tutor | null = null;
    const View = (props: ItemViewProps) => {
      tutor = props.tutor;
      return <button type="button">Here</button>;
    };
    replacePlugins([{ ...notable, items: { deck: { ...notable.items!.deck!, View } } }]);
    const asked = vi.fn(async (_input: AskTutorInput) => 'Yes.');
    const sent = vi.fn(async (_input: Sent) => ({
      turnId: 'turn_1',
      userMessage: { id: 'm', captureIds: [] } as never,
    }));
    const page = (
      <>
        <ItemStage itemId={id} onClose={() => undefined} />
        <button type="button">Elsewhere</button>
      </>
    );
    const t = await show([deckItem()], page, SAVED, {
      askTutor: asked,
      sendMessage: sent,
      getThread: async () => ({ messages: [], queuedCaptureIds: [] }) as never,
      saveDrawing: async () => ({ id: 'drw_1', projectId: 'p' }) as never,
    });
    const start = () => tutor!.start('Explain this.');
    const ask = (more = {}) => tutor!.ask({ question: 'Right?', ...more });
    const act = 'needs something the learner just did';

    expect(start).toThrow(act);
    await expect(ask()).rejects.toThrow(act);
    await t.press('Elsewhere');
    expect(start).toThrow(act);

    await t.press('Here');
    await settle(() => void ask({ pictures: [new Blob(['png'])] }));
    expect(asked.mock.calls).toMatchObject([[{ question: 'Right?', drawingIds: ['drw_1'] }]]);
    // That click was for the question.
    expect(start).toThrow(act);
    await settle(() => {
      const twice = new MouseEvent('click', { bubbles: true, detail: 2 });
      t.button('Here')!.dispatchEvent(twice);
    });
    expect(start).toThrow(act);
    await settle(() => {
      const key = new KeyboardEvent('keydown', { bubbles: true, key: 'e' });
      t.button('Here')!.dispatchEvent(key);
    });
    const before = tutor;
    await settle(() => {
      tutor!.onScreen('“ser”');
      start();
    });
    // Also what was said only just before.
    expect(sent).toHaveBeenCalledOnce();
    expect(said(sent.mock.calls[0]![0].reports)).toEqual([
      { itemId: id, about: 'screen', text: '“ser”' },
    ]);
    // An effect of the view can name it.
    expect(tutor).toBe(before);
    expect(start).toThrow(act);

    // Nothing of a plan goes into these.
    await settle(() => tutor!.happened('Done'));
    await settle(() => void tutor!.sendToChat(new Blob(['png'])));
    expect(said(store().composerReports[CHAT])).toEqual([
      { itemId: id, about: 'happened', text: 'Done' },
    ]);
    expect(store().composerDrawings[CHAT]).toEqual([{ id: 'drw_1', projectId: 'p' }]);

    // Being done does, and says how it went instead of something in their name.
    expect(() => tutor!.finished()).toThrow(act);
    await t.press('Here');
    await settle(() => tutor!.finished());
    await settle();
    const last = sent.mock.calls.at(-1)![0];
    expect(last.content).toBe('');
    expect(said(last.reports).at(-1)).toEqual({ itemId: id, about: 'finished', text: 'Done' });
    expect(store().composerReports).toEqual({});

    // At the end of something it needs no click, once.
    const ended = sent.mock.calls.length;
    await settle(() => tutor!.happened('All of it'));
    expect(await reachedEnd(() => tutor)).toBe(true);
    expect(await reachedEnd(() => tutor)).toBe(false);
    expect(sent).toHaveBeenCalledTimes(ended + 1);

    // While the tutor is on it, nothing goes out twice.
    const callsBefore = sent.mock.calls.length;
    const answering = (is: boolean) =>
      settle(() =>
        workbenchStore.setState({
          streamingTurns: is
            ? { [CHAT]: { threadId: CHAT, turnId: 'turn_0', text: '', toolEvents: [] } }
            : {},
        }),
      );
    await answering(true);
    await t.press('Here');
    await settle(() => tutor!.finished());
    expect(store().queuedMessages).toEqual({});
    // Something new does, in the place of what waits already.
    for (const text of ['Once more', 'And again']) {
      await settle(() => tutor!.happened(text));
      await t.press('Here');
      await settle(() => tutor!.finished());
    }
    expect(store().queuedMessages[CHAT]!.map(({ reports }) => said(reports).at(-1)?.text)).toEqual([
      'And again',
    ]);

    // It is said again once the tutor has answered, also when it went out with another message.
    await settle(() => workbenchStore.setState({ queuedMessages: {} }));
    await answering(false);
    await t.press('Here');
    await settle(() => tutor!.finished());
    await settle();
    expect(sent).toHaveBeenCalledTimes(callsBefore + 1);
    expect(said(sent.mock.calls.at(-1)![0].reports).at(-1)?.text).toBe('And again');

    // Done during a reply that is then stopped: the queue waits, and pressing again sends that one.
    await answering(true);
    await settle(() => tutor!.happened('Before the stop'));
    await t.press('Here');
    await settle(() => tutor!.finished());
    expect(store().queuedMessages[CHAT]).toHaveLength(1);
    await answering(false);
    await t.press('Here');
    await settle(() => tutor!.finished());
    await settle();
    expect(sent).toHaveBeenCalledTimes(callsBefore + 2);
    expect(said(sent.mock.calls.at(-1)![0].reports).at(-1)?.text).toBe('Before the stop');
    expect(store().queuedMessages[CHAT] ?? []).toEqual([]);

    // Something new that a message of theirs has taken along is still what they are done with.
    await settle(() => tutor!.happened('Better now'));
    await settle(() => workbenchStore.setState({ composerReports: {} }));
    await answering(true);
    await t.press('Here');
    await settle(() => tutor!.finished());
    expect(store().queuedMessages[CHAT]!.map(({ reports }) => said(reports).at(-1)?.text)).toEqual([
      'Better now',
    ]);
  });
});

describe('asking the tutor something', () => {
  const asking = () => {
    const asked: AskTutorInput[] = [];
    const stopped: string[] = [];
    let answer: (text: string) => void = () => undefined;
    const more: Partial<FairuzRpcClient> = {
      askTutor: (input) => {
        asked.push(input);
        return new Promise((resolve) => {
          answer = resolve;
        });
      },
      stopAskingTutor: async (askId) => {
        stopped.push(askId);
      },
    };
    return { asked, stopped, more, answer: (text: string) => settle(() => answer(text)) };
  };
  const verdict = (host: HTMLElement) => host.querySelector('output')?.textContent;

  it('gives the answer to the plugin, and says meanwhile that it runs', async () => {
    const tutor = asking();
    const t = await study(tutor.more);
    await t.press('Check');
    expect(t.host.textContent).toContain('Fairuz is thinking…');
    expect(tutor.asked).toMatchObject([
      {
        pluginId: 'flashcards',
        projectId: 'p',
        question: 'Is this answer to the card “ser” right? Say yes or no.',
        material: 'to be, I think',
        drawingIds: [],
        providerId: 'claude_code',
      },
    ]);
    // One at a time.
    await t.press('Check');
    expect(tutor.asked).toHaveLength(1);
    await tutor.answer('Yes.');
    expect(t.host.textContent).not.toContain('Fairuz is thinking…');
    expect(t.sent).toEqual([]);
  });

  it('stops when the learner says so', async () => {
    const tutor = asking();
    const t = await study(tutor.more);
    await t.press('Check');
    await t.press('Stop');
    expect(tutor.stopped).toEqual([tutor.asked[0]!.askId]);
    expect(verdict(t.host)).toBe('AbortError');
    expect(t.host.textContent).not.toContain('Fairuz is thinking…');
    // What still comes is for nobody.
    await tutor.answer('Yes.');
    expect(verdict(t.host)).toBe('AbortError');
  });

  it('says over the view that no provider is set up, and leaves nothing to the plugin', async () => {
    const tutor = asking();
    const none = { providers: [] };
    const tab = <ItemStage itemId={id} onClose={() => undefined} />;
    const t = await show([deckItem()], tab, SAVED, {
      ...tutor.more,
      listProviders: async () => none,
    });
    await t.press('Study');
    await t.press('Check');
    expect(t.host.textContent).toContain('Connect an AI provider to start chatting.');
    expect(verdict(t.host)).toBe('AbortError');
    expect(tutor.asked).toEqual([]);
  });

  it('stops when the window gives up waiting', async () => {
    const { stopped, more } = asking();
    const askTutor = () => Promise.reject(new Error('RPC timed out'));
    const t = await study({ ...more, askTutor });
    await t.press('Check');
    expect(stopped).toHaveLength(1);
    expect(verdict(t.host)).toBe('Error');
    expect(t.host.textContent).not.toContain('Fairuz is thinking…');
  });

  it('stops when the item closes', async () => {
    const tutor = asking();
    const t = await study(tutor.more);
    await t.press('Check');
    await t.render(null);
    expect(tutor.stopped).toEqual([tutor.asked[0]!.askId]);
  });
});
