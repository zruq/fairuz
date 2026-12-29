// @vitest-environment jsdom
import { type Crop, serverMessage, type Thread, type ThreadDetailResult } from '@fairuz/contracts';
import { closeHistory } from '@tiptap/pm/history';
import type { Editor } from '@tiptap/react';
import type { ReactNode } from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { layNothingOut, setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import {
  useResourceCropsData,
  useThreadDetailData,
  useUnsentCaptures,
  writeAgainAbout,
} from '../../state/use-workbench-data.ts';
import { queryKeys } from '../../state/query-keys.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import { TutorComposer } from '../tutor-composer.tsx';
import { ChatQueues } from './chat-queues.tsx';
import { ChatItemsProvider } from './tokens/chat-items.tsx';

/** The page follows the text of the message: what is taken out of it leaves the page at once. */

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
    removedAttachments: {},
    takenOutCaptures: {},
    pendingCaptureIdsByThread: {},
    queuedMessages: {},
    streamingTurns: {},
    sendingChats: {},
    threadErrors: {},
    globalError: null,
  });
});

const bbox = { x: 0.1, y: 0.1, width: 0.2, height: 0.02 };

/**
 * Two passages wait in `chat`: `added` was put on the page for its message, and `marked` is a
 * highlight of the learner's. Answers come in the order they were asked for.
 */
class Server {
  chats = new Map([
    ['added', new Set(['chat'])],
    ['marked', new Set(['chat'])],
  ]);
  calls: string[] = [];
  sent: string[][] = [];
  /** Until this resolves the window hears nothing, though all is done. */
  slow = Promise.resolve();
  /** Until this resolves a message is not saved. */
  starting = Promise.resolve();

  waiting = (chat = 'chat') =>
    [...this.chats].filter(([, chats]) => chats.has(chat)).map(([id]) => id);
  onPage = () =>
    [...this.chats]
      .filter(([id, chats]) => id === 'marked' || chats.size > 0 || this.sent.flat().includes(id))
      .map(([id]) => id);
  private chatsOf(id: string): Set<string> {
    const chats = this.chats.get(id);
    if (!chats) throw new RpcError(serverMessage('highlight_not_found', {}, 'Gone'));
    return chats;
  }
  private crop = (id: string): Crop => ({
    id,
    projectId: 'p',
    resourceId: 'book',
    threadId: [...this.chatsOf(id)][0] ?? null,
    pageNum: 3,
    spot: { in: 'page', bbox, boxes: [bbox] },
    written: null,
    dpi: 144,
    captureKind: 'text_highlight',
    imagePath: null,
    extractedText: 'The cell has a wall.',
    byTutor: false,
    onlyAsked: true,
    marginNote: null,
    createdAt: '2026-12-26T00:00:00.000Z',
  });
  private thread = (id: string) => ({ id, projectId: 'p' }) as Thread;
  private async answer<T>(value: T): Promise<T> {
    await this.slow;
    return value;
  }

  rpc: Partial<FairuzRpcClient> = {
    getThread: async (id) =>
      this.answer({
        thread: this.thread(id),
        messages: [],
        captures: this.waiting(id).map(this.crop),
        queuedCaptureIds: this.waiting(id),
      } as unknown as ThreadDetailResult),
    listCrops: async () => this.answer(this.onPage().map(this.crop)),
    detachCropFromThread: async (id, chat) => {
      this.calls.push(`out ${id}`);
      this.chatsOf(id).delete(chat);
      const crop = this.onPage().includes(id) ? this.crop(id) : null;
      return this.answer({ cropId: id, crop, thread: this.thread(chat) });
    },
    attachCropToThread: async (id, chat, { picture }) => {
      this.calls.push(`in ${id}${picture ? ' with its picture' : ''}`);
      this.chatsOf(id).add(chat);
      return this.answer({ crop: this.crop(id), thread: this.thread(chat) });
    },
    // What it names is in the chat with it, and all that waits there goes along but what is held.
    sendMessage: async ({ threadId, captureIds = [], heldCaptureIds = [] }) => {
      for (const id of captureIds) this.chatsOf(id).add(threadId);
      const going = this.waiting(threadId).filter((id) => !heldCaptureIds.includes(id));
      await this.starting;
      this.sent.push(going);
      // One that was taken off the chat meanwhile is lost to its message.
      expect(going.filter((id) => !this.chats.get(id)?.has(threadId))).toEqual([]);
      for (const id of going) this.chatsOf(id).delete(threadId);
      return this.answer({
        turnId: 'turn',
        userMessage: { id: `m${this.sent.length}`, captureIds: going } as never,
      });
    },
  };
}

function Page() {
  const { crops } = useResourceCropsData('p', 'book');
  return (
    <ul>
      {crops.map(({ id, threadId }) => (
        <li key={id}>{threadId ? `${id} in the chat` : id}</li>
      ))}
    </ul>
  );
}

function Chat({ id = 'chat' }: { id?: string }) {
  const captures = useUnsentCaptures(id);
  const { threadDetail } = useThreadDetailData(id);
  return (
    <ChatItemsProvider projectId="p" crops={captures} onOpen={() => undefined}>
      <TutorComposer
        projectId="p"
        activeThreadId={id}
        onThreadCreated={() => undefined}
        captures={captures}
        capturesReady={threadDetail !== null}
      />
      <ChatQueues />
    </ChatItemsProvider>
  );
}

const beside = (id?: string) => (
  <>
    <Page />
    <Chat id={id} />
  </>
);

async function open(page: ReactNode = beside()) {
  const server = new Server();
  const t = await show([], page, {}, server.rpc);
  const editor = () =>
    t.host.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!.editor;
  const inText = () => {
    const ids: string[] = [];
    editor().state.doc.descendants(({ type, attrs }) => {
      if (type.name === 'attachment') ids.push(String(attrs.id));
    });
    return ids;
  };
  /** Long enough for what goes on to come to an end. */
  const quiet = async () => {
    for (let i = 0; i < 12; i++) await settle();
  };
  await vi.waitFor(async () => {
    await settle();
    expect(inText()).toEqual(['added', 'marked']);
  });
  return {
    ...t,
    server,
    inText,
    quiet,
    onPage: () => [...t.host.querySelectorAll('li')].map((li) => li.textContent).toSorted(),
    /** As Backspace does behind it. */
    takeOut: (id: string) =>
      settle(() => {
        // A moment later, so that undo brings back this alone.
        editor().view.dispatch(closeHistory(editor().state.tr));
        editor().state.doc.descendants(({ attrs, nodeSize }, pos) => {
          if (attrs.id === id) editor().commands.deleteRange({ from: pos, to: pos + nodeSize });
        });
      }),
    undo: () => settle(() => void editor().commands.undo()),
    type: (text: string) => settle(() => void editor().commands.insertContent(text)),
    enter: () =>
      settle(() => {
        const init = { key: 'Enter', bubbles: true, cancelable: true };
        editor().view.dom.dispatchEvent(new KeyboardEvent('keydown', init));
      }),
    /** The server takes its time, until what this gives is called. */
    slowDown: () => {
      let answer = () => {};
      server.slow = new Promise((done) => (answer = done));
      return async () => {
        answer();
        await quiet();
      };
    },
  };
}

const error = () => workbenchStore.getState().globalError;
const replying = (is: boolean) =>
  settle(() =>
    workbenchStore.setState({
      streamingTurns: is
        ? { chat: { threadId: 'chat', turnId: 'turn_0', text: '', toolEvents: [] } }
        : {},
    }),
  );

it('takes one added for this message off the page, and undo puts it back', async () => {
  const t = await open();
  await t.takeOut('added');
  await t.quiet();
  expect(t.onPage()).toEqual(['marked in the chat']);
  expect(t.inText()).toEqual(['marked']);

  await t.undo();
  await t.quiet();
  expect(t.onPage()).toEqual(['added in the chat', 'marked in the chat']);
  expect(t.inText()).toEqual(['added', 'marked']);

  await t.takeOut('added');
  await t.quiet();
  expect(t.onPage()).toEqual(['marked in the chat']);
  expect(t.server.calls).toEqual(['out added', 'in added', 'out added']);
});

it('leaves a highlight of the learner on the page, no longer in the chat', async () => {
  const t = await open();
  await t.takeOut('marked');
  await t.quiet();
  expect(t.onPage()).toEqual(['added in the chat', 'marked']);
});

it('puts back what undo brings back while it is still being taken out', async () => {
  const t = await open();
  const answer = t.slowDown();
  await t.takeOut('added');
  await t.undo();
  await answer();
  expect(t.server.calls).toEqual(['out added', 'in added']);
  expect(t.inText()).toEqual(['added', 'marked']);
  expect(t.onPage()).toEqual(['added in the chat', 'marked in the chat']);
});

it('leaves out what is taken out again while it is put back, also from another chat', async () => {
  const t = await open();
  await t.takeOut('added');
  await t.quiet();
  const answer = t.slowDown();
  await t.undo();
  await t.takeOut('added');
  await t.render(beside('other'));
  await answer();
  await t.render(beside());
  await t.quiet();
  expect(t.inText()).toEqual(['marked']);
  expect(t.server.waiting()).toEqual(['marked']);
  expect(t.onPage()).toEqual(['marked in the chat']);
});

it('lets go of one that is gone from the page meanwhile, without a word', async () => {
  const t = await open();
  await t.takeOut('marked');
  await t.quiet();
  t.server.chats.delete('marked');
  await t.undo();
  await t.quiet();
  expect(t.inText()).toEqual(['added']);
  expect(error()).toBeNull();
  expect(t.server.calls).toEqual(['out marked', 'in marked']);
});

it('sends what the text has while passages are on their way out and in', async () => {
  const t = await open();
  await t.type('why?');
  // Undone and sent before the window heard that it was out.
  let answer = t.slowDown();
  await t.takeOut('added');
  await t.undo();
  await t.enter();
  await answer();
  expect(t.server.sent).toEqual([['added', 'marked']]);
  expect(t.inText()).toEqual([]);
  expect(t.onPage()).toEqual(['added', 'marked']);
  expect(error()).toBeNull();

  // Taken out again and sent before it was back.
  t.server.chats.get('added')!.add('chat');
  await settle(() => void t.cache.invalidateQueries());
  await t.quiet();
  expect(t.inText()).toEqual(['added']);
  await t.type('and?');
  await t.takeOut('added');
  await t.quiet();
  answer = t.slowDown();
  await t.undo();
  await t.takeOut('added');
  await t.enter();
  await answer();
  expect(t.server.sent.at(-1)).toEqual([]);
  expect(t.inText()).toEqual([]);
  expect(t.server.waiting()).toEqual([]);
});

it('keeps the passages of a message that waits for its turn', async () => {
  const t = await open();
  await t.type('why?');
  await replying(true);
  const answer = t.slowDown();
  await t.takeOut('added');
  await t.undo();
  await t.enter();
  await answer();
  expect(t.inText()).toEqual([]);
  expect(t.server.waiting()).toEqual(['added', 'marked']);
  const [message] = workbenchStore.getState().queuedMessages.chat!;
  await settle(() =>
    workbenchStore.getState().setQueuedMessages('chat', [{ ...message!, sendNow: true }]),
  );
  await replying(false);
  await t.quiet();
  expect(t.server.sent).toEqual([['added', 'marked']]);
});

it('keeps a passage that they write about again while the first message waits', async () => {
  const t = await open();
  await t.type('why?');
  await replying(true);
  await t.enter();
  await t.quiet();
  expect(t.inText()).toEqual([]);
  const added = t.cache
    .getQueryData<ThreadDetailResult>(queryKeys.threadDetail('chat'))!
    .captures.find(({ id }) => id === 'added')!;
  await settle(() => writeAgainAbout('chat', added, 'p. 3'));
  await t.quiet();
  expect(t.inText()).toEqual(['added']);

  // The first one goes, and the chat lets go of what it had.
  await replying(false);
  const [message] = workbenchStore.getState().queuedMessages.chat!;
  await settle(() =>
    workbenchStore.getState().setQueuedMessages('chat', [{ ...message!, sendNow: true }]),
  );
  await t.quiet();
  expect(t.server.sent).toEqual([['added', 'marked']]);
  expect(t.inText()).toEqual(['added']);
  expect(t.server.waiting()).toEqual(['added']);

  await t.type('and?');
  await t.enter();
  await t.quiet();
  expect(t.server.sent.at(-1)).toEqual(['added']);
  expect(t.server.waiting()).toEqual([]);
});

it('does not take a passage from a message that is being sent', async () => {
  const t = await open();
  await t.type('why?');
  // It was in a waiting message too, which the learner called off.
  await settle(() => workbenchStore.getState().setRemovedAttachments('chat', ['capture/added']));
  let start = () => {};
  t.server.starting = new Promise((done) => (start = done));
  await t.enter();
  await t.quiet();
  start();
  await t.quiet();
  expect(t.server.sent).toEqual([['added', 'marked']]);
  expect(t.server.calls).toEqual([]);
});

it('does not pass one highlight off as all of a book that was not open yet', async () => {
  const t = await open(<Chat />);
  t.cache.setDefaultOptions({ queries: { staleTime: 15_000, retry: false } });
  await t.takeOut('added');
  await t.quiet();
  await t.undo();
  await t.quiet();
  await t.render(beside());
  await t.quiet();
  expect(t.onPage()).toEqual(['added in the chat', 'marked in the chat']);
});
