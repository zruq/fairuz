// @vitest-environment jsdom
import { serverMessage, type Thread } from '@fairuz/contracts';
import type { Editor } from '@tiptap/react';
import { useState } from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { RpcError } from '../../lib/server-messages.ts';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { type ForChat, workbenchStore } from '../../state/workbench-store.ts';
import { TutorComposer } from '../tutor-composer.tsx';
import { ChatItemsProvider } from './tokens/chat-items.tsx';

/** What could not be sent is in the message box of its chat again, wherever that is by then. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
// The message box loads its editor when it is first shown, which can take longer than a test may.
beforeAll(() => import('../rich-field/rich-field-editor.tsx'), 60_000);
beforeEach(() => {
  layNothingOut();
  workbenchStore.setState({
    composerTexts: {},
    composerItems: {},
    composerFocus: null,
    queuedMessages: {},
    streamingTurns: {},
    sendingChats: {},
    threadErrors: {},
    globalError: null,
    newChatRequest: null,
  });
});

/** A chat in a tab: a new one gets another tab, with a box of its own, once it has an id. */
function Tab({ id: first }: { id?: string }) {
  const [id, setId] = useState(first);
  return (
    <ChatItemsProvider projectId="p" crops={[]} onOpen={() => undefined}>
      <TutorComposer
        key={id}
        projectId="p"
        activeThreadId={id}
        onThreadCreated={setId}
        captures={[]}
        capturesReady
      />
    </ChatItemsProvider>
  );
}

async function open(tab = <Tab />) {
  let refuse = () => {};
  const refused = new Promise<never>((_, reject) => {
    refuse = () => reject(new RpcError(serverMessage('chat_busy', {}, 'Busy.')));
  });
  const thread = { id: 'made', projectId: 'p' } as Thread;
  const t = await show(
    [],
    tab,
    {},
    {
      createThread: () => Promise.resolve(thread),
      getThread: () =>
        Promise.resolve({ thread, messages: [], captures: [], queuedCaptureIds: [] }),
      sendMessage: () => refused,
    },
  );
  const field = () => t.host.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror');
  const shown = () =>
    vi.waitFor(async () => {
      await settle();
      expect(field()).not.toBeNull();
    });
  await shown();
  return {
    ...t,
    shown,
    text: () => field()?.editor.getText({ blockSeparator: '\n\n' }),
    type: (text: string) => settle(() => void field()!.editor.commands.insertContent(text)),
    enter: () =>
      settle(() => {
        const init = { key: 'Enter', bubbles: true, cancelable: true };
        field()!.dispatchEvent(new KeyboardEvent('keydown', init));
      }),
    refuse: async () => {
      refuse();
      for (let i = 0; i < 6; i++) await settle();
    },
  };
}

it('is in the box that a new chat got meanwhile, before what was written since', async () => {
  const t = await open();
  await t.type('Why?');
  await t.enter();
  await t.shown();
  expect(t.text()).toBe('');
  await t.type('And how?');
  await t.refuse();
  expect(t.text()).toBe('Why?\n\nAnd how?');
  await t.type('!');
  expect(workbenchStore.getState().composerTexts).toEqual({
    made: expect.stringContaining('Why?'),
  });
});

it('is there when the chat is opened again after it was left', async () => {
  const t = await open(<Tab id="made" />);
  await t.type('Why?');
  await t.enter();
  await t.render(<p>A book</p>);
  await t.refuse();
  await t.render(<Tab id="made" />);
  await t.shown();
  expect(t.text()).toBe('Why?');
});

it('has what is added to it where the learner writes, beside their words', async () => {
  const t = await open(<Tab id="made" />);
  const add = (what: ForChat) => settle(() => workbenchStore.getState().putInBox('made', what));
  await t.type('Why is ');
  await add({ kind: 'item', ref: { kind: 'note', id: 'n1' }, label: 'Lagrange' });
  const words = { kind: 'quote', id: 'n1', text: 'It divides.' } as const;
  await add({ kind: 'item', ref: words, label: '“It divides.”' });
  await vi.waitFor(() =>
    expect(workbenchStore.getState().composerTexts['made']?.trim()).toBe(
      'Why is [Lagrange](fairuz-ref:note/n1) [“It divides.”](fairuz-attachment:quote/n1#text=It%20divides.)',
    ),
  );
  expect(workbenchStore.getState()).toMatchObject({ composerItems: {}, composerFocus: null });
});

it('has what was added to a chat before that was on screen', async () => {
  const file = { ref: { kind: 'pdf', id: 'r1' }, label: 'Algebra' } as const;
  workbenchStore.getState().putInBox('made', { kind: 'item', ...file });
  expect(workbenchStore.getState().composerTexts).toEqual({});
  await open(<Tab id="made" />);
  await vi.waitFor(() =>
    expect(workbenchStore.getState().composerTexts['made']?.trim()).toBe(
      '[Algebra](fairuz-ref:pdf/r1)',
    ),
  );
  expect(workbenchStore.getState()).toMatchObject({ composerItems: {}, composerFocus: null });
});

it('is a question asked from search as well', async () => {
  const t = await open();
  await settle(() =>
    workbenchStore.setState({ newChatRequest: { kind: 'ask', projectId: 'p', question: 'Why?' } }),
  );
  await t.shown();
  await t.refuse();
  expect(t.text()).toBe('Why?');
});
