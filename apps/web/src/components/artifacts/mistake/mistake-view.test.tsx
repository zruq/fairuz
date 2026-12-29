// @vitest-environment jsdom
import {
  ArtifactSchema,
  type Mistake,
  type MistakePayload,
  MistakePointSchema,
  MistakeSchema,
} from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../../i18n/i18n.ts';
import { queryKeys } from '../../../state/query-keys.ts';
import { endMistakeDraftsIn } from '../../../state/mistake-drafts.ts';
import { workbenchStore } from '../../../state/workbench-store.ts';
import { MistakeView } from './mistake-view.tsx';

const opened: unknown[] = [];
vi.mock('../../../state/use-workbench-tabs.ts', () => ({
  useTabActions: () => ({
    open: (ref: unknown) => opened.push(ref),
    openBeside: (ref: unknown) => opened.push(ref),
  }),
}));
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useSearch: () => 'p',
  useNavigate: () => () => {},
}));

/** What the server answers with: the page, whose words are being read. */
const checkMistakeWords = vi.fn(async () => ({
  artifact: { primitive: 'mistake', payload: { check: { id: 'c' } } },
}));
const recallMistake = vi.fn(async () => ({}));

/** What was tried today is asked anew tomorrow, so no midnight comes in between. */
const NOW = '2026-12-24T10:00:00.000Z';

let close = () => {};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  workbenchStore.setState({
    rpcClient: { checkMistakeWords, recallMistake } as never,
    connection: { status: 'connected' } as never,
  });
});
afterEach(() => {
  close();
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  opened.length = 0;
  workbenchStore.setState({ composerFocus: null });
});

const mistake: Mistake = MistakeSchema.parse({
  id: 'm',
  projectId: 'p',
  artifactId: 'a',
  errorType: 'conceptual_confusion',
  topic: 'Eigenvalues',
  createdAt: NOW,
  updatedAt: NOW,
});

const IDEAS = [
  MistakePointSchema.parse({
    id: 'p1',
    said: [{ words: 'a nonzero scalar', at: NOW }],
    right: '0 can be one too.',
    addedAt: NOW,
  }),
  MistakePointSchema.parse({ id: 'p2', right: 'It scales the vector.', addedAt: NOW }),
];

/** Shows a page, and again when something in it changed. */
function show(first: Partial<MistakePayload>, id = 'a') {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(queryKeys.mistakes('p'), [{ ...mistake, artifactId: id }]);
  client.setQueryData(queryKeys.threads('p'), [{ id: 'chat' }]);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  const render = (change: Partial<MistakePayload>) => {
    const artifact = ArtifactSchema.parse({
      id,
      projectId: 'p',
      primitive: 'mistake',
      title: 'Eigenvalues',
      payload: { points: IDEAS, ...change },
      createdAt: NOW,
      updatedAt: NOW,
    });
    act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <I18nProvider i18n={i18n}>
            <MistakeView
              artifact={artifact}
              payload={artifact.payload as MistakePayload}
              onKeep={() => {}}
              onCopyToNote={() => {}}
            />
          </I18nProvider>
        </QueryClientProvider>,
      ),
    );
  };
  render(first);
  const field = () => host.querySelector('textarea');
  return {
    host,
    render,
    field,
    write: (text: string) =>
      act(() => {
        field()!.focus();
        // As React sees typing: set past the value it keeps on the element.
        Reflect.set(HTMLTextAreaElement.prototype, 'value', text, field()!);
        field()!.dispatchEvent(new Event('input', { bubbles: true }));
      }),
    press: (label: string) =>
      act(async () => {
        const names = (b: Element) => [b.getAttribute('aria-label'), b.textContent];
        [...host.querySelectorAll('button')].find((b) => names(b).includes(label))!.click();
      }),
  };
}

/** The points whose explanation is covered, by what it says. */
const covered = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-covered]')].map((one) =>
    one.querySelector('.mistake-words')!.textContent.trim(),
  );
const [ZERO, SCALES] = IDEAS.map(({ right }) => right);

it('covers what holds while they put it in their own words, and shows it on a press', async () => {
  const { host, write, press, field } = show({});
  expect(covered(host)).toEqual([]);
  write('Some vector');
  expect(covered(host)).toEqual([ZERO, SCALES]);
  // Not to be had from beside the field while they write in it.
  expect(host.textContent).not.toContain('Show');
  act(() => field()!.blur());
  await press('Show');
  expect(covered(host)).toEqual([SCALES]);
  // The button is gone, and the keyboard is where it was.
  expect(document.activeElement?.textContent).toBe(ZERO);
});

const read = {
  id: 'c',
  status: 'done' as const,
  isUnderstood: false,
  reply: '',
  readBy: null,
  error: null,
};

it('goes on in a chat when something is left, and covers only that', async () => {
  const { host, render, write, press, field } = show({}, 'left');
  write(' Some vector ');
  await press('Check');
  expect(checkMistakeWords).toHaveBeenCalledWith(
    expect.objectContaining({ mistakeId: 'm', words: 'Some vector' }),
  );
  render({ words: 'Some vector', check: { ...read, status: 'pending' } });
  expect(field()!.readOnly).toBe(true);
  expect(opened).toEqual([]);

  const [zero, scales] = IDEAS;
  const after = {
    points: [zero!, { ...scales!, clearedAt: NOW }],
    words: 'Some vector',
    check: { ...read, reply: 'Which has 0?' },
    chatId: 'chat',
  };
  render(after);
  // What they wrote is there to go on with.
  expect(field()!.value).toBe('Some vector');
  expect(host.textContent).toContain('Which has 0?');
  expect(host.textContent).toContain('Cleared up');
  expect(covered(host)).toEqual([ZERO]);
  expect(opened).toEqual([{ kind: 'chat', id: 'chat' }]);
  expect(workbenchStore.getState().composerFocus).toBe('chat');
  // Once, and not again with each change of the page.
  render({ ...after, toDo: [] });
  expect(opened).toHaveLength(1);
});

const isAskedAfter = async (meanwhile: (host: HTMLElement) => void, id: string) => {
  const { host, render, write, press } = show({}, id);
  write('Some vector');
  await press('Check');
  render({ words: 'Some vector', check: { ...read, status: 'pending' } });
  act(() => meanwhile(host));
  render({ words: 'Some vector', check: { ...read, reply: 'Which has 0?' }, chatId: 'chat' });
  const isAsked = opened.length > 0;
  close();
  opened.length = 0;
  return isAsked;
};
const pressOn = (target: Element | null) =>
  target!.dispatchEvent(new Event('pointerdown', { bubbles: true }));

it('asks those who wait, and nobody who does something else', async () => {
  // Beside the column, as when the page is scrolled, and on the empty page.
  expect(await isAskedAfter((host) => pressOn(host.querySelector('.item-stage')), 'w1')).toBe(true);
  expect(await isAskedAfter((host) => pressOn(host.querySelector('.item-sheet')), 'w2')).toBe(true);
  const row = '.mistake-to-do button';
  expect(await isAskedAfter((host) => pressOn(host.querySelector(row)), 'w3')).toBe(false);
  expect(await isAskedAfter(() => pressOn(document.body), 'w4')).toBe(false);
  // An activity is in a frame, which tells nothing of what is pressed in it.
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.tabIndex = 0;
  const isAsked = await isAskedAfter(() => {
    vi.spyOn(document, 'activeElement', 'get').mockReturnValue(frame);
  }, 'w5');
  vi.restoreAllMocks();
  expect(isAsked).toBe(false);
  frame.remove();
});

it('leaves those alone who went on to something else while it was read', async () => {
  const { host, render, write, press } = show({}, 'elsewhere');
  write('Some vector');
  await press('Check');
  render({ words: 'Some vector', check: { ...read, status: 'pending' } });
  const other = document.body.appendChild(document.createElement('textarea'));
  act(() => other.focus());
  render({ words: 'Some vector', check: { ...read, reply: 'Which has 0?' }, chatId: 'chat' });
  expect(host.textContent).toContain('Which has 0?');
  expect(opened).toEqual([]);
  expect(document.activeElement).toBe(other);
  other.remove();
});

it('covers what is left also when reading their words failed', () => {
  const { host } = show({ words: 'x', check: { ...read, status: 'failed' } }, 'failed');
  expect(covered(host)).toEqual([ZERO, SCALES]);
});

it('has what they were writing after a restart', () => {
  show({}, 'draft').write('Half a sen');
  close();
  expect(window.localStorage.getItem('fairuz.mistake-words')).toContain('Half a sen');
  expect(show({}, 'draft').field()!.value).toBe('Half a sen');
  close();
  // One that was saved meanwhile is no draft.
  const right = { ...read, isUnderstood: true, reply: 'That is it.' };
  expect(show({ words: 'Half a sen', check: right }, 'draft').field()).toBeNull();
  endMistakeDraftsIn('p');
  expect(window.localStorage.getItem('fairuz.mistake-words')).toBe('{}');
});

it('opens no chat on a page that was read before', async () => {
  const before = { words: 'x', check: { ...read, reply: 'Which has 0?' }, chatId: 'chat' };
  const { press } = show(before, 'before');
  expect(opened).toEqual([]);
  // It is a press away.
  await press('Open chat');
  expect(opened).toEqual([{ kind: 'chat', id: 'chat' }]);
  close();
  // One that was deleted is not gone back to.
  const gone = show({ ...before, chatId: 'gone' }, 'gone');
  expect(gone.host.textContent).not.toContain('Open chat');
  workbenchStore.getState().setCurrentChat('p', 'at-hand');
  // The page goes to the chat that is open by its name.
  await gone.press('Add to chat');
  expect(opened).toHaveLength(1);
  const goneByName = { ref: { kind: 'artifact', id: 'gone' }, label: expect.any(String) };
  expect(workbenchStore.getState().takeComposerItems('at-hand')).toEqual([goneByName]);
});

it('keeps their words once they are right, until they edit them', async () => {
  const { host, render, write, press, field } = show(
    { words: 'Some vector', check: { ...read, isUnderstood: true, reply: 'That is it.' } },
    'right',
  );
  expect(field()).toBeNull();
  expect(host.textContent).toContain('Some vector');
  await press('Edit');
  write('Some other vector');
  await press('Check');
  // The old words do not come back while the new ones are read.
  render({ words: 'Some other vector', check: { ...read, status: 'pending' } });
  expect(field()!.value).toBe('Some other vector');
});

it('lists what they can do, without what is not there, and always a quiz', async () => {
  const { host, press } = show(
    {
      toDo: [
        { kind: 'read', what: 'Read it again', resourceId: 'r', pageNum: 134 },
        { kind: 'aid', what: 'Turn a vector', skillId: 'nobody/has-it' },
        { kind: 'item', what: 'Open it', item: { kind: 'plugin_item', id: 'gone' } },
      ],
    },
    'to-do',
  );
  const list = host.querySelector('.mistake-to-do')!;
  expect(list.children).toHaveLength(2);
  expect(list.textContent).toContain('Answer a few questions');
  await press('Read it againp. 134');
  expect(opened).toEqual([{ kind: 'pdf', id: 'r' }]);
});

const known = MistakePointSchema.parse({
  id: 'p1',
  right: 'Half.',
  addedAt: NOW,
  recall: { ask: 'How long can you sue?', answer: 'six years' },
});

it('does not show an answer before it was tried, nor what it was called when it went wrong', () => {
  const said = [{ words: 'three years', at: NOW }];
  const { host } = show({ points: [{ ...known, said, right: 'Half of a deed.' }] }, 'heart');
  expect(host.textContent).toContain('How long can you sue?');
  for (const given of ['six years', 'three years', 'Half of a deed.']) {
    expect(host.innerHTML).not.toContain(given);
  }
});

it('shows both answers after a wrong one, and asks anew on another day', async () => {
  const tried = (at: string) => ({
    points: [{ ...known, tries: [{ at, answer: 'ten years', isRight: false, isOver: false }] }],
  });
  const today = show(tried(NOW), 'today');
  expect(today.host.textContent).toContain('ten years');
  expect(today.host.textContent).toContain('six years');
  await today.press('Try again');
  expect(today.host.textContent).not.toContain('six years');
  close();

  const later = show(tried('2026-12-01T10:00:00.000Z'), 'later');
  expect(later.field()).not.toBeNull();
  expect(later.host.textContent).not.toContain('ten years');
});

it('asks each thing to know by heart by itself', async () => {
  const deed = {
    ...known,
    id: 'p2',
    recall: { ...known.recall!, ask: 'And with a deed?', answer: '12 years' },
  };
  const { host, press, write } = show({ points: [known, deed] }, 'two');
  expect(host.querySelectorAll('textarea')).toHaveLength(2);
  // Nothing is explained in words here.
  expect(host.textContent).not.toContain('In your own words');
  write('six years');
  await press('Check');
  expect(recallMistake).toHaveBeenCalledWith({
    mistakeId: 'm',
    pointId: 'p1',
    answer: 'six years',
  });
});
