// @vitest-environment jsdom
import { type GuidedReading, GuidedReadingSchema } from '@fairuz/contracts';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import { setUpWindow, settle, show } from '../../plugins/testing/window.tsx';
import { useLayoutPreferences } from '../../state/layout-preferences.ts';
import { emptyProjectTabs, revealTab, useWorkbenchTabs } from '../../state/workbench-tabs.ts';
import { WorkShelf } from '../guide/work-guide.tsx';

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ state: { location: { search: { projectId: 'p' } } } }),
  useSearch: ({ select }: { select: (search: object) => unknown }) => select({ projectId: 'p' }),
}));
setUpWindow();
beforeEach(() => useLayoutPreferences.setState({ planGuide: false }));

const reading = (more: Partial<GuidedReading> = {}): GuidedReading => ({
  ...GuidedReadingSchema.parse({
    threadId: 'chat',
    projectId: 'p',
    resourceId: 'book',
    title: 'Chapter 13',
    parts: [
      { title: 'Equals', from: 1, to: 2, lookFor: 'What makes them equal?' },
      { title: 'War', from: 3, to: 3, lookFor: 'What is it?' },
    ],
    next: { title: 'Chapter 14', page: 4 },
    usedAt: new Date().toISOString(),
  }),
  ...more,
});

/** What the shelf of each chat says, and its button. */
async function shelves(readings: GuidedReading[], { isBookOpen = true } = {}) {
  useWorkbenchTabs.setState({ byProject: {} } as never);
  if (isBookOpen) {
    const book = { kind: 'pdf', id: 'book' } as const;
    useWorkbenchTabs
      .getState()
      .update('p', () => revealTab(emptyProjectTabs(), book, { preview: false }));
  }
  const t = await show(
    [],
    readings.map(({ threadId }) => <WorkShelf key={threadId} threadId={threadId} />),
    {},
    { listGuidedReadings: async () => readings, listFreeDays: async () => [] },
  );
  await settle();
  return [...t.host.querySelectorAll('.guide-shelf')].map((shelf) => [
    shelf.querySelector('[role=status]')!.textContent,
    shelf.querySelector('.guide-shelf-button')?.textContent,
  ]);
}

it('says what to look for, and brings the book back', async () => {
  expect(await shelves([reading()], { isBookOpen: false })).toEqual([
    ['What makes them equal?pp. 1–2', 'Open the pages'],
  ]);
  expect(await shelves([reading()])).toEqual([['What makes them equal?', 'Next']]);
});

it('speaks of the next part only beside the button that goes there', async () => {
  const answered = reading({ stage: 'answered' });
  const [[words, button]] = (await shelves([answered])) as [[string, string]];
  expect(words).toContain('War');
  expect(button).toBe('Next');
  expect(await shelves([answered], { isBookOpen: false })).toEqual([
    ['What makes them equal?pp. 1–2', 'Open the pages'],
  ]);
});

it('goes on with the next chapter once it is read', async () => {
  const [[words, button]] = (await shelves([reading({ stage: 'done' })])) as [[string, string]];
  expect(words).toContain('Chapter 14');
  expect(button).toBe('Start');
});

it('is there in each of two chats', async () => {
  expect(await shelves([reading(), reading({ threadId: 'other', at: 1 })])).toEqual([
    ['What makes them equal?', 'Next'],
    ['What is it?', 'Done'],
  ]);
});
