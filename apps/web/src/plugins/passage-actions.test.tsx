// @vitest-environment jsdom
import type { AskTutorInput } from '@fairuz/contracts';
import type { PassageViewProps } from 'fairuz';
import { useRef } from 'react';
import { expect, it, vi } from 'vite-plus/test';
import { ActionBar } from '../components/pdf/action-bar.tsx';
import { FileIcon } from '../components/ui/icons.tsx';
import { DEFAULT_APP_SETTINGS } from '../state/provider-selection.ts';
import { queryKeys } from '../state/query-keys.ts';
import { workbenchStore } from '../state/workbench-store.ts';
import type { Passage, Plugin } from './plugin.ts';
import { notable } from './testing/deck.tsx';
import { setUpWindow, settle, show } from './testing/window.tsx';

/** The buttons that plugins have beside a selected passage. */

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({}),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));

const words = (message: string) => ({ id: message, message });
const PASSAGE: Passage = {
  text: 'wall',
  sentences: 'The cell has a wall.',
  projectId: 'p',
  file: { id: 'res_1', title: 'Cells' },
  page: 3,
  pageName: '3',
};

function Explain({ passage, tutor, close }: PassageViewProps) {
  const answer = useRef<HTMLOutputElement>(null);
  const ask = async () => {
    const question = { question: 'What is it?', material: passage.sentences };
    answer.current!.textContent = await tutor.ask(question);
  };
  return (
    <>
      <p>{`${passage.text}, page ${passage.page}`}</p>
      <button type="button" onClick={() => void ask()}>
        Ask
      </button>
      <button type="button" onClick={() => void tutor.sendToChat('A wall')}>
        Send
      </button>
      <button type="button" onClick={close}>
        Finish
      </button>
      <output ref={answer} />
    </>
  );
}

const run = vi.fn(async (_passage: Passage): Promise<void> => undefined);
const withButtons: Plugin = {
  ...notable,
  selection: {
    add: {
      label: words('Make a card'),
      done: words('Added'),
      icon: FileIcon,
      alsoIn: [],
      action: { run },
    },
    explain: {
      label: words('Explain it'),
      icon: FileIcon,
      alsoIn: [],
      action: { View: Explain },
    },
  },
};
setUpWindow([withButtons]);

function Bar({ text = PASSAGE.text }: { text?: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const bbox = { x: 0.1, y: 0.1, width: 0.2, height: 0.02 };
  const nothing = () => undefined;
  return (
    <div ref={viewport}>
      <ActionBar
        target={{ captureKind: 'text_highlight', bbox, lastLine: bbox, text, saved: null }}
        viewport={viewport}
        busy={false}
        canAddToChat={false}
        notePages={[]}
        passageOf={() => PASSAGE}
        onToggleSaved={nothing}
        onKeepMark={nothing}
        onNote={nothing}
        onAsk={nothing}
        onAddToChat={nothing}
        onAid={nothing}
        onTutorNote={nothing}
        onCopyToNote={nothing}
      />
    </div>
  );
}

it('does what it is for once it is pressed, and says so for a moment', async () => {
  const t = await show([], <Bar />);
  expect(run).not.toHaveBeenCalled();
  await t.press('Make a card');
  expect(run.mock.calls).toEqual([[PASSAGE]]);
  expect(t.button('Added')).toBeDefined();

  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  run.mockRejectedValueOnce(new Error('No room.'));
  await t.press('Added');
  expect(workbenchStore.getState().globalError).toContain('Decks');
  said.mockRestore();
});

it('opens a small view, which can ask the tutor and send to the chat', async () => {
  const asked: AskTutorInput[] = [];
  const t = await show(
    [],
    <Bar />,
    {},
    {
      askTutor: async (input) => {
        asked.push(input);
        return 'What is around it.';
      },
    },
  );
  await t.press('Explain it');
  expect(t.host.textContent).toContain('wall, page 3');
  await settle(() => t.button('Ask')!.click());
  await vi.waitFor(() => expect(t.host.textContent).toContain('What is around it.'));
  expect(asked).toMatchObject([
    {
      pluginId: 'flashcards',
      projectId: 'p',
      question: 'What is it?',
      material: PASSAGE.sentences,
    },
  ]);
  await settle(() => t.button('Send')!.click());
  const [reports] = Object.values(workbenchStore.getState().composerReports);
  expect(reports).toMatchObject([
    { pluginId: 'flashcards', itemId: null, about: 'excerpt', text: 'A wall' },
  ]);
  await settle(() => t.button('Finish')!.click());
  expect(t.button('Explain it')).toBeDefined();
});

it('is not there for something without words, or while the plugin is off', async () => {
  const t = await show([], <Bar text="" />);
  expect(t.host.textContent).not.toContain('Make a card');
  await t.render(<Bar />);
  expect(t.host.textContent).toContain('Make a card');
  await settle(() =>
    t.cache.setQueryData(queryKeys.settings, {
      ...DEFAULT_APP_SETTINGS,
      plugins: { flashcards: false },
    }),
  );
  expect(t.host.textContent).not.toContain('Make a card');
});
