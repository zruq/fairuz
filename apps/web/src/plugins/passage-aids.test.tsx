// @vitest-environment jsdom
import {
  type Crop,
  type SkillDefinition,
  SkillFrontmatterSchema,
  type ThreadDetailResult,
} from '@fairuz/contracts';
import { useRef } from 'react';
import { beforeAll, beforeEach, expect, it, vi } from 'vite-plus/test';
import { ChatItemsProvider } from '../components/chat/tokens/chat-items.tsx';
import { ActionBar } from '../components/pdf/action-bar.tsx';
import type { PendingSelection } from '../components/pdf/capture.ts';
import type { HighlightActions } from '../components/pdf/use-highlight-actions.ts';
import { type HighlightProps, useHighlightInUse } from '../components/pdf/use-highlight-in-use.ts';
import { TutorComposer } from '../components/tutor-composer.tsx';
import type { FairuzRpcClient } from '../lib/rpc-client.ts';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { queryKeys } from '../state/query-keys.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import { notable } from './testing/deck.tsx';
import { replacePlugins } from './plugins.ts';
import { layNothingOut, setUpWindow, settle, show } from './testing/window.tsx';

/** A study aid of a plugin, started for a passage that is selected. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

setUpWindow();
// The message box loads its editor when it is first shown, which can take longer than a test may.
beforeAll(() => import('../components/rich-field/rich-field-editor.tsx'), 60_000);
beforeEach(() => {
  layNothingOut();
  vi.clearAllMocks();
  workbenchStore.setState({ newChatRequest: null, composerTexts: {}, removedAttachments: {} });
});

const aid = (name: string, onPassage: boolean): SkillDefinition => ({
  frontmatter: SkillFrontmatterSchema.parse({
    id: `flashcards/${name}`,
    name,
    description: 'What it is.',
    primitive: 'thread',
    message: `Make me ${name}.`,
    schemaVersion: 1,
  }),
  pack: 'plugins',
  body: '',
  filePath: `${name}.md`,
  updatedAt: '2026-12-24T00:00:00.000Z',
  plugin: {
    id: 'flashcards',
    kind: 'deck',
    tools: [],
    onPassage,
    onFirstPages: false,
    recipeOnly: false,
  },
});
const skills = [aid('cards', true), aid('an exam', false)];
const listSkills = async () => ({ skills, warnings: [] });

const bbox = { x: 0.1, y: 0.1, width: 0.2, height: 0.02 };
const crop = (more: Partial<Crop> = {}): Crop => ({
  id: 'crop_1',
  projectId: 'p',
  resourceId: 'res_1',
  threadId: null,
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
  createdAt: '2026-12-24T00:00:00.000Z',
  ...more,
});
const REQUEST = {
  kind: 'study_aid',
  projectId: 'p',
  threadId: 'thr_new',
  skillId: 'flashcards/cards',
  message: 'Make me cards.',
};

/** What a reader has for a passage: the buttons beside it, and what they do. */
const onCapture = vi.fn<HighlightProps['onCapture']>(async () => ({
  crop: crop(),
  threadId: 'thr_new',
}));
const ask = vi.fn(async () => 'thr_new');
function Reader({ saved }: { saved: Crop | null }) {
  const viewport = useRef<HTMLDivElement>(null);
  const used = useHighlightInUse<PendingSelection>({
    crops: saved ? [saved] : [],
    activeThreadId: 'thr_other',
    waiting: { all: new Set(), inBox: new Set() },
    onCapture,
    actions: { ask, notePages: [] } as unknown as HighlightActions,
    attachedNoteByCropId: new Map(),
    pageNum: 3,
    onPageChange: () => undefined,
    viewport,
    panel: { tab: null, show: () => undefined } as never,
    ready: true,
    needsPicture: () => false,
    again: () => null as never,
    reveal: () => undefined,
  });
  const select = () =>
    saved
      ? used.openBar(saved)
      : used.setPending({
          captureKind: 'text_highlight',
          pageNum: 3,
          bbox,
          boxes: [bbox],
        } as never);
  return (
    <div ref={viewport}>
      <button type="button" onClick={select}>
        Select
      </button>
      <ActionBar
        target={{
          captureKind: 'text_highlight',
          bbox,
          lastLine: bbox,
          text: 'The cell has a wall.',
          saved: null,
        }}
        viewport={viewport}
        passageOf={() => null as never}
        {...used.bar}
      />
    </div>
  );
}

const menu = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const names = () => menu().map((item) => item.textContent);

it.each([
  ['just selected', null],
  ['saved before', crop({ threadId: 'thr_first' })],
])('starts in a chat of its own for a passage that was %s', async (_, saved) => {
  const t = await show([], <Reader saved={saved} />, {}, { listSkills });
  await t.press('Select');
  await t.press('More actions');
  // Only what says that it suits a passage, after what is ours.
  expect(names().slice(0, 2)).toEqual(['Ask for a note', 'cards']);
  await settle(() => menu()[1]!.click());
  if (saved) expect(ask.mock.calls).toEqual([[saved, false]]);
  else expect(onCapture.mock.calls).toMatchObject([[{ pageNum: 3, mode: 'new_thread' }]]);
  expect(workbenchStore.getState().newChatRequest).toEqual(REQUEST);
});

it('is not in the menu while the plugin is off', async () => {
  const t = await show([], <Reader saved={null} />, {}, { listSkills });
  await settle(() =>
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      plugins: { flashcards: false },
    }),
  );
  await t.press('More actions');
  expect(names()).not.toContain('cards');
});

it('has the name of its plugin beside it where two are called the same', async () => {
  const twin = aid('cards', true);
  const other = {
    ...twin,
    frontmatter: { ...twin.frontmatter, id: 'notable/cards' },
    plugin: { ...twin.plugin!, id: 'notable' },
  };
  const putBack = replacePlugins([
    notable,
    { ...notable, id: 'notable', name: { id: 'x', message: 'Notable' } },
  ]);
  const listBoth = async () => ({ skills: [...skills, other], warnings: [] });
  const t = await show([], <Reader saved={null} />, {}, { listSkills: listBoth });
  await t.press('Select');
  await t.press('More actions');
  putBack();
  expect(names().slice(0, 3)).toEqual(['Ask for a note', 'cardsDecks', 'cardsNotable']);
});

it('goes out at once with the passage, once that is in the message box', async () => {
  const sent: Parameters<FairuzRpcClient['sendMessage']>[0][] = [];
  const composer = (captures: Crop[], chat = 'thr_new') => (
    <ChatItemsProvider projectId="p" crops={captures} onOpen={() => undefined}>
      <TutorComposer
        projectId="p"
        activeThreadId={chat}
        onThreadCreated={() => undefined}
        captures={captures}
        capturesReady
      />
    </ChatItemsProvider>
  );
  workbenchStore.setState({ newChatRequest: REQUEST as never });
  const t = await show(
    [],
    composer([], 'thr_other'),
    {},
    {
      listSkills,
      getThread: async (id) =>
        ({
          thread: { id, projectId: 'p' },
          messages: [],
          captures: [],
          queuedCaptureIds: [],
        }) as unknown as ThreadDetailResult,
      sendMessage: async (input) => {
        sent.push(input);
        return { turnId: 'turn_1', userMessage: { id: 'm', captureIds: [] } as never };
      },
    },
  );
  await vi.waitFor(async () => {
    await settle();
    expect(t.host.querySelector('[contenteditable="true"]')).not.toBeNull();
  });
  // Neither in the chat they were in, nor before the passage is there.
  await t.render(composer([]));
  await settle();
  expect(sent).toEqual([]);
  await t.render(composer([crop({ threadId: 'thr_new' })]));
  await vi.waitFor(async () => {
    await settle();
    expect(sent).toHaveLength(1);
  });
  expect(sent).toMatchObject([
    { threadId: 'thr_new', skillId: 'flashcards/cards', captureIds: ['crop_1'] },
  ]);
  expect(sent[0]!.content).toMatch(/^\[.*crop_1\).*Make me cards\.$/);
  expect(workbenchStore.getState().newChatRequest).toBeNull();
  await settle();
  expect(sent).toHaveLength(1);
});
