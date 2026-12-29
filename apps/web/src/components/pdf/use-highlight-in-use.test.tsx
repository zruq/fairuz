// @vitest-environment jsdom
import type { Crop, NotePage, ThreadDetailResult } from '@fairuz/contracts';
import { type ReactNode, useRef } from 'react';
import { afterEach, expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { queryKeys } from '../../state/query-keys.ts';
import { useReaderFocus } from '../../state/reader-focus.ts';
import { useShownPassage, useWaitingPassages } from '../../state/use-workbench-data.ts';
import { workbenchStore } from '../../state/workbench-store.ts';
import type { PendingSelection } from './capture.ts';
import { MarginSign } from './margin-sign.tsx';
import type { HighlightActions } from './use-highlight-actions.ts';
import { useHighlightInUse } from './use-highlight-in-use.ts';

/** How a passage that was only asked about is shown, and one that is highlighted. */

const bbox = { x: 0.1, y: 0.1, width: 0.2, height: 0.02 };
const crop = (id: string, more: Partial<Crop> = {}): Crop => ({
  id,
  projectId: 'p',
  resourceId: 'book',
  threadId: 'chat',
  pageNum: 3,
  spot: { in: 'page', bbox, boxes: [bbox] },
  written: null,
  dpi: 144,
  captureKind: 'text_highlight',
  imagePath: null,
  extractedText: 'The cell has a wall.',
  byTutor: false,
  onlyAsked: false,
  marginNote: null,
  createdAt: '2026-12-26T00:00:00.000Z',
  ...more,
});
const asked = crop('asked', { onlyAsked: true });
const kept = crop('kept');
const marked = crop('marked', { byTutor: true });
const CROPS = [asked, kept, marked];

const changeMarks = vi.fn(async (crops: readonly Crop[]) =>
  crops.map((one) => ({ ...one, onlyAsked: false })),
);
const remove = vi.fn(async (): Promise<Crop | null> => null);
const ask = vi.fn(async () => 'chat');
const openChat = vi.fn();
const onCapture = vi.fn(async () => undefined);
const commentOn = new Map([['marked', { excerpt: 'Why?' } as NotePage]]);
const use = useHighlightInUse<PendingSelection>;
let used: ReturnType<typeof use>;

vi.mock('@tanstack/react-router', () => ({
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();

function Reader() {
  const viewport = useRef<HTMLDivElement>(null);
  used = useHighlightInUse<PendingSelection>({
    crops: CROPS,
    activeThreadId: 'chat',
    waiting: useWaitingPassages('chat'),
    onCapture,
    actions: { changeMarks, remove, ask, openChat, notePages: [] } as unknown as HighlightActions,
    attachedNoteByCropId: commentOn,
    pageNum: 3,
    onPageChange: () => undefined,
    viewport,
    panel: { tab: null, show: () => undefined } as never,
    ready: true,
    needsPicture: () => false,
    again: () => null as never,
    reveal: () => undefined,
  });
  return null;
}

const Both = ({ sign }: { sign: ReactNode }) => (
  <>
    <Reader />
    {sign}
  </>
);

const tones = () => CROPS.map((one) => used.toneOf(one));

async function open(waiting: string[] = []) {
  const detail = { messages: [], captures: CROPS, queuedCaptureIds: waiting };
  const t = await show([], <Both sign={null} />, {}, { getThread: async () => detail as never });
  await settle(() =>
    t.cache.setQueryData(queryKeys.threadDetail('chat'), detail as unknown as ThreadDetailResult),
  );
  return t;
}

afterEach(() => {
  workbenchStore.setState({
    queuedMessages: {},
    pendingCaptureIdsByThread: {},
    sendingChats: {},
    composerTexts: {},
    takenOutCaptures: {},
  });
  vi.clearAllMocks();
});

it('tints what was asked about only while the learner writes about it', async () => {
  const t = await open(['asked']);
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  // In a message that waits for its turn, it is asked.
  const content = 'Why [this](fairuz-attachment:capture/asked)?';
  await settle(() => workbenchStore.setState({ queuedMessages: { chat: [{ content } as never] } }));
  expect(tones()).toEqual([null, 'saved', 'saved']);
  // Its words are still the ones that are there.
  expect(used.stands(asked)).toBe(true);
  await settle(() => used.openBar(asked));
  const focused = () => workbenchStore.getState().composerFocus;
  await settle(() => used.bar.onToChat());
  // They write about it once more.
  expect(ask).not.toHaveBeenCalled();
  expect(focused()).toBe('chat');
  const [again] = workbenchStore.getState().takeComposerItems('chat');
  expect(again).toMatchObject({ ref: { kind: 'capture', id: 'asked' }, label: 'p. 3' });
  await settle(() => workbenchStore.setState({ composerTexts: { chat: content } }));
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  // Now it is there.
  await settle(() => used.openBar(asked));
  await settle(() => used.bar.onToChat());
  expect(workbenchStore.getState().takeComposerItems('chat')).toEqual([]);
  await settle(() => used.dismiss());

  await settle(() => workbenchStore.setState({ queuedMessages: {}, composerTexts: {} }));
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  // On its way, and the box is empty already.
  await settle(() => workbenchStore.setState({ sendingChats: { chat: true } }));
  expect(tones()).toEqual([null, 'saved', 'saved']);
  // Another message is on its way, and this is still being written.
  await settle(() => workbenchStore.setState({ composerTexts: { chat: content } }));
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  await settle(() => workbenchStore.setState({ sendingChats: {}, composerTexts: {} }));
  await settle(() =>
    t.cache.setQueryData<ThreadDetailResult>(
      queryKeys.threadDetail('chat'),
      (prev) => prev && { ...prev, queuedCaptureIds: [] },
    ),
  );
  expect(tones()).toEqual([null, 'saved', 'saved']);
  expect(used.stands(asked)).toBe(false);
  // It is no highlight, but keeps its place in the margin.
  expect(used.highlights.map(({ id }) => id).toSorted()).toEqual(['kept', 'marked']);
  expect(used.anchors).toHaveLength(3);
});

it('shows it while its sign in the margin is pointed at, or its bar is open', async () => {
  const t = await open();
  const Sign = () => (
    <MarginSign
      crop={asked}
      note=""
      top={0}
      isOpen={false}
      onPoint={used.pointAt}
      onOpenNote={() => undefined}
      onOpenChat={() => undefined}
    />
  );
  await t.render(<Both sign={<Sign />} />);
  const sign = t.host.querySelector('button')!;
  await settle(() => sign.focus());
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  await settle(() => sign.blur());
  expect(tones()).toEqual([null, 'saved', 'saved']);
  // Its page can go from the screen meanwhile.
  await settle(() => sign.focus());
  await t.render(<Both sign={null} />);
  expect(tones()).toEqual([null, 'saved', 'saved']);

  await settle(() => used.openBar(asked));
  expect(tones()).toEqual(['pending', 'saved', 'saved']);
  await settle(() => used.setOpen((o) => o && { ...o, bar: false }));
  expect(tones()).toEqual([null, 'saved', 'saved']);
  await settle(() => used.openBar(kept));
  expect(tones()).toEqual([null, 'open', 'saved']);
});

it('makes a highlight of it, and takes one off that is in a chat', async () => {
  await open();
  await settle(() => used.openBar(asked));
  expect(used.barTarget?.saved).toMatchObject({ onlyAsked: true, threadId: 'chat' });
  await settle(() => used.bar.onToggleSaved());
  expect(changeMarks.mock.calls).toEqual([[[asked], 'highlight']]);
  expect(remove).not.toHaveBeenCalled();

  await settle(() => used.openBar(kept));
  await settle(() => used.bar.onToggleSaved());
  expect(remove.mock.calls).toEqual([[kept, undefined]]);
  expect(used.notice?.action.label).toBe('Undo');

  // The chat keeps it, and that same one is a highlight again.
  const left = { ...kept, onlyAsked: true };
  remove.mockResolvedValueOnce(left);
  await settle(() => used.openBar(kept));
  await settle(() => used.bar.onToggleSaved());
  await settle(() => used.notice?.action.run());
  expect(changeMarks.mock.calls.at(-1)).toEqual([[left], 'highlight']);
});

it('goes to the chat that is open, or to the one that is about it', async () => {
  await open();
  // It was sent before, and can be asked about once more.
  await settle(() => used.openBar(kept));
  await settle(() => used.bar.onToChat());
  expect(ask.mock.calls).toEqual([[kept, false, 'open']]);
  await settle(() => used.openBar(kept));
  await settle(() => used.bar.onOpenChat());
  expect(openChat.mock.calls).toEqual([['chat']]);

  const selected = { pageNum: 3, extractedText: 'A wall', attachPng: false } as PendingSelection;
  await settle(() => used.setPending(selected));
  await settle(() => used.bar.onToChat());
  expect(onCapture.mock.calls).toEqual([[{ ...selected, mode: 'add_to_current' }]]);
});

it('opens a passage from elsewhere, or the comment on it when it is about that', async () => {
  await open();
  const { openCrop, openComment } = useReaderFocus.getState();
  await settle(() => openCrop('marked'));
  expect(used.open).toMatchObject({ cropId: 'marked', bar: true });
  await settle(() => openComment('marked'));
  expect(used.open).toMatchObject({ cropId: 'marked', bar: false });
  // One without a comment has what can be done with it.
  await settle(() => openComment('kept'));
  expect(used.open).toMatchObject({ cropId: 'kept', bar: true });
});

it('points at a passage by its place, without looking for it', async () => {
  const findPassage = vi.fn();
  let spots: readonly unknown[] = [];
  function Shown() {
    spots = useShownPassage({ id: 'book', sha256: 'cafe' } as never, null).spots;
    return null;
  }
  await show([], <Shown />, {}, { findPassage });
  await settle(() => useReaderFocus.getState().showSource('book', 3, { spot: asked.spot }));
  expect(spots).toEqual([asked.spot]);
  expect(useReaderFocus.getState().passages.book?.isBrief).toBe(true);
  expect(findPassage).not.toHaveBeenCalled();
});
