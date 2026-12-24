// @vitest-environment jsdom
import type { TextMenu } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { activateLocale, i18n } from '../../i18n/i18n.ts';
import { copyPicture } from '../../lib/copy-picture.ts';
import { followTextMenu, useTextMenu, type WordsRow } from '../../state/text-menu.ts';
import { TextContextMenu } from './text-menu.tsx';

vi.mock('../../lib/copy-picture.ts', () => ({ copyPicture: vi.fn(async () => undefined) }));

let root: Root;
/** A right click, as the shell tells it. */
let rightClick: (menu: TextMenu) => void;
const run = vi.fn(async () => undefined);
const replaceMisspelling = vi.fn(async () => undefined);
const addToDictionary = vi.fn(async () => undefined);
/** What a plugin does with words. */
const save = vi.fn(async () => true);
/** Keys that reach the field. */
const typed = vi.fn();

const FIELD: TextMenu = {
  misspelling: null,
  link: null,
  picture: null,
  isField: true,
  can: ['cut', 'copy', 'paste', 'selectAll'],
  x: 20,
  y: 20,
  isByKeyboard: false,
};
const EDITING = ['Cut', 'Copy', 'Paste', 'Select all'];
const WORD = { misspelling: { word: 'wordl', suggestions: ['world', 'word'] } };

beforeEach(async () => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  activateLocale('en');
  const textMenu = {
    onOpen: (listener: typeof rightClick) => void (rightClick = listener),
    run,
    replaceMisspelling,
    addToDictionary,
  };
  window.fairuz = { textMenu } as unknown as NonNullable<typeof window.fairuz>;
  followTextMenu(textMenu);
  const field = document.body.appendChild(document.createElement('input'));
  field.addEventListener('keydown', (e) => typed(e.key));
  field.focus();
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <TextContextMenu />
      </I18nProvider>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  useTextMenu.setState({ clicked: null, forWords: [] });
  document.body.replaceChildren();
  delete window.fairuz;
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const field = () => document.querySelector('input')!;
const rows = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const labels = () => rows().map((r) => r.textContent);
const open = (menu: Partial<TextMenu> = WORD) => act(async () => rightClick({ ...FIELD, ...menu }));
const press = (key: string) =>
  act(async () => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

it('puts the picked word in place of the misspelled one, without taking the focus', async () => {
  await open();
  expect(labels()).toEqual(['world', 'word', 'Add to dictionary', ...EDITING]);
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  rows()[1]!.dispatchEvent(down);
  expect(down.defaultPrevented).toBe(true);
  await act(async () => rows()[1]!.click());
  expect(replaceMisspelling).toHaveBeenCalledExactlyOnceWith('word');
  expect(rows()).toEqual([]);
  expect(document.activeElement).toBe(field());
});

it('adds the word to the dictionary, also when nothing is suggested', async () => {
  await open({ misspelling: { word: 'Fermata', suggestions: [] } });
  expect(labels()).toEqual(['Add to dictionary', ...EDITING]);
  await act(async () => rows()[0]!.click());
  expect(addToDictionary).toHaveBeenCalledExactlyOnceWith('Fermata');
  expect(replaceMisspelling).not.toHaveBeenCalled();
});

it('cuts, copies, pastes and selects in a field, with what does nothing now greyed', async () => {
  await open({ can: ['paste', 'selectAll'] });
  expect(labels()).toEqual(EDITING);
  expect(rows().map((r) => (r as HTMLButtonElement).disabled)).toEqual([true, true, false, false]);
  await act(async () => rows()[0]!.click());
  expect(run).not.toHaveBeenCalled();
  await act(async () => rows()[2]!.click());
  expect(run).toHaveBeenCalledExactlyOnceWith('paste');
  expect(rows()).toEqual([]);
  // The arrows pass over them too.
  await open({ can: ['paste', 'selectAll'], isByKeyboard: true });
  await press('ArrowUp');
  await press('Enter');
  expect(run).toHaveBeenLastCalledWith('selectAll');
});

it('copies words that are not in a field', async () => {
  await open({ isField: false, can: ['copy'] });
  expect(labels()).toEqual(['Copy']);
  await act(async () => rows()[0]!.click());
  expect(run).toHaveBeenCalledExactlyOnceWith('copy');
});

describe('what plugins do with words', () => {
  const OUTSIDE = { isField: false, can: [] };
  const highlights = new Map<string, unknown>();
  const SAVE: WordsRow = { key: 'vocabulary/save', label: 'Save word', done: 'Saved', run: save };
  const offer = (row: Partial<WordsRow> = {}) =>
    act(async () => useTextMenu.setState({ forWords: [{ ...SAVE, ...row }] }));

  beforeEach(() => {
    vi.stubGlobal('CSS', { highlights });
    vi.stubGlobal('Highlight', class {});
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 50, 50)] as unknown as DOMRectList;
    const text = document.body.appendChild(document.createElement('div'));
    text.dataset.words = '';
    text.innerHTML = '<p>The cell has a wall.</p>';
    const offsetNode = text.querySelector('p')!.firstChild!;
    document.caretPositionFromPoint = () => ({ offsetNode, offset: 5 }) as unknown as CaretPosition;
  });

  it('stands below Copy, gets the words, and says so for a moment once it is done', async () => {
    await offer();
    const text = document.querySelector('[data-words] p')!;
    document.getSelection()!.selectAllChildren(text);
    await open({ ...OUTSIDE, can: ['copy'] });
    expect(labels()).toEqual(['Copy', 'Save word']);
    vi.useFakeTimers();
    await act(async () => rows()[1]!.click());
    const words = { text: 'The cell has a wall.', sentences: 'The cell has a wall.' };
    expect(save).toHaveBeenCalledExactlyOnceWith(words, { x: 20, y: 20 });
    expect(labels()).toEqual(['Copy', 'Saved']);
    expect(document.querySelector('[aria-live]')!.textContent).toBe('Saved');
    // Once is enough.
    await act(async () => rows()[1]!.click());
    expect(save).toHaveBeenCalledOnce();
    await act(async () => void vi.advanceTimersByTime(2_000));
    vi.useRealTimers();
    expect(rows()).toEqual([]);
  });

  it('opens on a word that is not selected, and shows which', async () => {
    document.getSelection()!.removeAllRanges();
    await open(OUTSIDE);
    expect(useTextMenu.getState().clicked).toBeNull();
    await offer();
    await open(OUTSIDE);
    expect(labels()).toEqual(['Save word']);
    expect(highlights.size).toBe(1);
    await press('Escape');
    expect(highlights.size).toBe(0);
  });

  it('closes at once when it did not work, or has nothing to say', async () => {
    document.getSelection()!.removeAllRanges();
    await offer();
    save.mockResolvedValueOnce(false);
    await open(OUTSIDE);
    await act(async () => rows()[0]!.click());
    expect(rows()).toEqual([]);
    await offer({ done: undefined });
    await open(OUTSIDE);
    await act(async () => rows()[0]!.click());
    expect(rows()).toEqual([]);
  });

  it('does one thing after the other, and shows that it is at work', async () => {
    const other = vi.fn(async () => true);
    document.getSelection()!.removeAllRanges();
    await act(async () =>
      useTextMenu.setState({
        forWords: [SAVE, { key: 'cards/add', label: 'Make a card', done: 'Added', run: other }],
      }),
    );
    let finish: (isDone: boolean) => void = () => undefined;
    save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await open(OUTSIDE);
    const busy = () => rows().map((row) => row.getAttribute('aria-disabled'));
    expect(busy()).toEqual([null, null]);
    await act(async () => rows()[0]!.click());
    expect(busy()).toEqual(['true', 'true']);
    await act(async () => rows()[1]!.click());
    expect(other).not.toHaveBeenCalled();
    await act(async () => finish(true));
    expect(labels()).toEqual(['Saved', 'Make a card']);
    expect(busy()).toEqual([null, null]);
    await act(async () => rows()[1]!.click());
    expect(other).toHaveBeenCalledOnce();
    expect(labels()).toEqual(['Save word', 'Added']);
  });

  it('leaves a menu alone that was opened meanwhile', async () => {
    document.getSelection()!.removeAllRanges();
    await offer();
    let finish: (isDone: boolean) => void = () => undefined;
    save.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await open(OUTSIDE);
    await act(async () => rows()[0]!.click());
    await press('Escape');
    await open(OUTSIDE);
    await act(async () => finish(true));
    expect(labels()).toEqual(['Save word']);
  });
});

it('opens and copies a link, and copies a picture', async () => {
  const link = 'https://example.org/a';
  const openPage = vi.spyOn(window, 'open').mockReturnValue(null);
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const outside = { isField: false, can: [], link };
  await open({ ...outside, picture: 'blob:1' });
  expect(labels()).toEqual(['Open link', 'Copy link', 'Copy picture']);
  await act(async () => rows()[2]!.click());
  expect(copyPicture).toHaveBeenCalledExactlyOnceWith('blob:1');
  await open(outside);
  await act(async () => rows()[1]!.click());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(link);
  await open(outside);
  await act(async () => rows()[0]!.click());
  expect(openPage).toHaveBeenCalledExactlyOnceWith(link, '_blank', 'noopener,noreferrer');
  // In a note, over what can be done with its text.
  await open({ link });
  expect(labels()).toEqual(['Open link', 'Copy link', ...EDITING]);
});

it('takes the arrows, Enter and Escape before the field does', async () => {
  await open({ ...WORD, isByKeyboard: true });
  await press('ArrowDown');
  await press('Enter');
  expect(replaceMisspelling).toHaveBeenCalledExactlyOnceWith('word');
  await open();
  await press('ArrowUp');
  await press('Enter');
  expect(run).toHaveBeenCalledExactlyOnceWith('selectAll');
  await open();
  await press('Escape');
  expect(rows()).toEqual([]);
  // Nothing is picked yet: this must not send the message either.
  await open();
  await press('Enter');
  expect(rows()).toEqual([]);
  expect(typed).not.toHaveBeenCalled();
});

it('closes and lets the field have any other key', async () => {
  await open();
  await press('Shift');
  expect(rows()).toHaveLength(7);
  await press('a');
  expect(rows()).toEqual([]);
  expect(typed.mock.calls).toEqual([['Shift'], ['a']]);
});

it('closes on a click elsewhere and when the field loses the focus', async () => {
  await open();
  await act(async () => void rows()[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(rows()).toHaveLength(7);
  await act(async () => void document.body.dispatchEvent(new Event('pointerdown')));
  expect(rows()).toEqual([]);
  await open();
  await act(async () => field().blur());
  expect(rows()).toEqual([]);
});

it('keeps a press in it from what the field is in, which would close', async () => {
  await open();
  const pressed = vi.fn();
  document.addEventListener('pointerdown', pressed, true);
  document.addEventListener('mousedown', pressed, true);
  rows()[0]!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  rows()[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  expect(pressed).not.toHaveBeenCalled();
  await act(async () => void field().dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(pressed).toHaveBeenCalledOnce();
  document.removeEventListener('pointerdown', pressed, true);
  document.removeEventListener('mousedown', pressed, true);
});

it('opens over the cover of a server that stopped', async () => {
  const cover = document.body.appendChild(document.createElement('dialog'));
  cover.setAttribute('open', '');
  await open({ isField: false, can: ['copy'] });
  expect(cover.contains(rows()[0]!)).toBe(true);
  await press('Escape');
  cover.removeAttribute('open');
  await open();
  expect(rows()).toHaveLength(7);
  expect(cover.contains(rows()[0]!)).toBe(false);
});

it('tells a screen reader which row the arrows are on', async () => {
  const said = () => document.querySelector('[aria-live]')!.textContent;
  await open();
  expect(said()).toBe('');
  await press('ArrowDown');
  expect(said()).toBe('world');
  await press('ArrowUp');
  expect(said()).toBe('Select all');
  await press('Escape');
  expect(said()).toBe('');
});

it('stays when what a picture was shown in closes, and goes when the window is left', async () => {
  await open({ isField: false, can: [], picture: 'blob:1' });
  await act(async () => field().blur());
  expect(rows()).toHaveLength(1);
  await act(async () => void window.dispatchEvent(new Event('blur')));
  expect(rows()).toEqual([]);
});
