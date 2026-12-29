// @vitest-environment jsdom
import { expect, it, vi } from 'vite-plus/test';
import type { FairuzRpcClient } from '../../lib/rpc-client.ts';
import { savedPlan, STUDY_PLAN } from '../../plugins/testing/plans.tsx';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { workbenchStore } from '../../state/workbench-store.ts';
import { ChatQueues } from '../chat/chat-queues.tsx';
import { begunItem } from '../../testing/plan-items.ts';
import { useWork } from './use-work.ts';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({
    navigate: () => Promise.resolve(),
    state: { location: { pathname: '/', search: { projectId: 'p' } } },
  }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
setUpWindow([STUDY_PLAN]);

const CHAT = 'thr_1';
const item = begunItem({
  id: 'one',
  kind: 'practice',
  title: 'Say what a basis is for',
  work: { threadId: CHAT },
});
const plan = savedPlan(
  { id: 'plan', projectId: 'p', title: 'Topology' },
  { items: [{ id: 'one', kind: 'practice', title: 'Bases' }] },
);

function Page() {
  const work = useWork();
  const now = { ...item, threadId: CHAT, isChatOnScreen: true };
  return (
    <>
      <button type="button" onClick={() => void work.finish(now)}>
        Done
      </button>
      <ChatQueues />
    </>
  );
}

async function open(fails = false) {
  const sent: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
  workbenchStore.setState({ queuedMessages: {}, streamingTurns: {}, sendingChats: {} });
  const t = await show(
    [plan.item],
    <Page />,
    { plan: plan.data! },
    {
      finishWork: async () => null,
      listFreeDays: async () => [],
      getThread: async () =>
        ({
          thread: { id: CHAT, projectId: 'p' },
          messages: [{ id: 'm', role: 'assistant', stopReason: 'cancelled', content: 'Hello' }],
          captures: [],
          queuedCaptureIds: [],
        }) as never,
      sendMessage: async (input) => {
        sent.push(input);
        if (fails) throw new Error('No connection');
        return { turnId: 't', userMessage: { id: 'u', captureIds: [] } as never };
      },
    },
  );
  await settle();
  const done = async () => {
    await t.press('Done');
    for (let i = 0; i < 5; i++) await settle();
  };
  return { sent, done, waiting: () => workbenchStore.getState().queuedMessages[CHAT] ?? [] };
}

it('tells the tutor that a part is done, once, and not in the learner’s name', async () => {
  const { sent, done, waiting } = await open();
  await done();
  // Also after a reply they stopped, where what waits stays for them.
  expect(sent).toMatchObject([
    { threadId: CHAT, content: '', workRef: { source: { id: 'plan' }, partId: 'one' } },
  ]);
  expect(waiting()).toEqual([]);
});

it('keeps what could not be sent, and has it wait only once', async () => {
  const { done, waiting } = await open(true);
  await done();
  expect(waiting()).toMatchObject([{ content: '', workRef: { partId: 'one' } }]);
  await done();
  expect(waiting()).toHaveLength(1);
});
