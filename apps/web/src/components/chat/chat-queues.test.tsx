// @vitest-environment jsdom
import { serverMessage, type ThreadDetailResult, type ThreadMessage } from '@fairuz/contracts';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { RpcError } from '../../lib/server-messages.ts';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { type QueuedMessage, workbenchStore } from '../../state/workbench-store.ts';
import { ChatQueues } from './chat-queues.tsx';

setUpWindow();

const CHAT = 'thr_1';
const store = () => workbenchStore.getState();
const waiting = (content: string, more: Partial<QueuedMessage> = {}): QueuedMessage => ({
  id: content,
  content,
  drawings: [],
  quiz: null,
  reports: [],
  sendNow: false,
  activeView: null,
  ...more,
});
const isReplying = () =>
  workbenchStore.setState({
    streamingTurns: { [CHAT]: { threadId: CHAT, turnId: 't0', text: '', toolEvents: [] } },
  });
const ends = () => settle(() => workbenchStore.setState({ streamingTurns: {} }));

/** Only the queues: no chat is on screen. */
async function queues(last: Partial<ThreadMessage> = {}, fails = false) {
  const sent: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
  await show(
    [],
    <ChatQueues />,
    {},
    {
      getThread: async () =>
        ({
          thread: { id: CHAT, projectId: 'p' },
          messages: [
            { id: 'm0', role: 'assistant', stopReason: 'end_turn', content: 'Hello', ...last },
          ],
          captures: [{ id: 'crop_in' }, { id: 'crop_other' }],
          queuedCaptureIds: ['crop_in', 'crop_other'],
        }) as unknown as ThreadDetailResult,
      sendMessage: async (input) => {
        sent.push(input);
        if (!input.content) throw new RpcError(serverMessage('result_gone', {}, 'Gone'));
        if (fails) throw new Error('No connection');
        return { turnId: 't1', userMessage: { id: 'm1', captureIds: [] } as never };
      },
    },
  );
  await settle();
  return sent;
}

beforeEach(() => {
  workbenchStore.setState({
    queuedMessages: {},
    streamingTurns: {},
    sendingChats: {},
    sentAfterWait: {},
    threadErrors: {},
  });
});

describe('messages that wait for their turn', () => {
  it('go out after the reply, one at a time, with what was on screen when they were written', async () => {
    isReplying();
    const view = { kind: 'pdf', resourceId: 'res_1', pageNum: 7 } as const;
    const passage = 'Why [p. 7](fairuz-attachment:capture/crop_in)?';
    store().setQueuedMessages(CHAT, [waiting(passage, { activeView: view }), waiting('And then?')]);
    const sent = await queues();
    expect(sent).toEqual([]);

    await ends();
    expect(sent[0]).toMatchObject({
      threadId: CHAT,
      content: passage,
      activeView: view,
      captureIds: ['crop_in'],
      heldCaptureIds: ['crop_other'],
    });
    expect(store().sentAfterWait).toEqual({ [CHAT]: true });
  });

  it('say that nothing was open when nothing was', async () => {
    store().setQueuedMessages(CHAT, [waiting('Why?')]);
    const sent = await queues();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.activeView).toBeUndefined();
    expect(store().queuedMessages).toEqual({});
  });

  it('stay after a Stop, until they are sent by hand', async () => {
    store().setQueuedMessages(CHAT, [waiting('Why?')]);
    const sent = await queues({ stopReason: 'cancelled' });
    expect(sent).toEqual([]);

    await settle(() => store().setQueuedMessages(CHAT, [waiting('Why?', { sendNow: true })]));
    await settle();
    expect(sent.map(({ content }) => content)).toEqual(['Why?']);
    expect(store().sentAfterWait).toEqual({});
  });

  it('are kept when they could not be sent, and not tried again by themselves', async () => {
    store().setQueuedMessages(CHAT, [waiting('Why?')]);
    const sent = await queues({}, true);
    await settle();
    expect(sent).toHaveLength(1);
    expect(store().queuedMessages[CHAT]).toMatchObject([{ content: 'Why?', isGoing: false }]);
    expect(store().threadErrors[CHAT]).toBeDefined();
  });

  it('do not wait behind a result that can never go out', async () => {
    const quiz = { ref: { artifactId: 'gone', runId: 'run' }, label: 'Newton' };
    store().setQueuedMessages(CHAT, [waiting('', { id: 'q', quiz }), waiting('Why?')]);
    const sent = await queues();
    await settle();
    expect(store().queuedMessages[CHAT]).toMatchObject([{ content: 'Why?' }]);
    expect(store().threadErrors[CHAT]).toMatchObject({ isFault: false });
    await settle(() => store().dismissThreadError(CHAT));
    await settle();
    expect(sent.map(({ content }) => content)).toEqual(['', 'Why?']);
  });

  it('do not wait behind a part that was opened again', async () => {
    const workRef = { source: { kind: 'plugin_item', id: 'plan' }, partId: 'one' } as const;
    store().setQueuedMessages(CHAT, [waiting('', { id: 'i', workRef }), waiting('Why?')]);
    const sent = await queues();
    await settle();
    await settle();
    expect(sent.map(({ content }) => content)).toEqual(['', 'Why?']);
    expect(store().threadErrors[CHAT]).toBeUndefined();
  });

  it('go without a word when their chat was deleted meanwhile', async () => {
    store().setQueuedMessages(CHAT, [waiting('Why?', { held: true })]);
    store().dismissGlobalError();
    await show(
      [],
      <ChatQueues />,
      {},
      {
        getThread: async () => {
          throw new RpcError(serverMessage('chat_not_found', {}, 'Thread not found'));
        },
      },
    );
    await settle();
    expect(store().queuedMessages).toEqual({});
    expect(store().globalError).toBeNull();
  });
});
