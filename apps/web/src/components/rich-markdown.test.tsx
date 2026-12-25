// @vitest-environment jsdom
import { citationLink } from '@fairuz/contracts';
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../i18n/i18n.ts';
import { usePageLabels } from '../lib/page-names.ts';
import { fragmentToQuoteText } from '../lib/side-chat.ts';
import { wordsAt } from '../lib/words-on-screen.ts';
import { useReaderFocus } from '../state/reader-focus.ts';
import { RichMarkdown } from './rich-markdown.tsx';

let close = () => {};
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  usePageLabels.getState().set([], ['book', 'other']);
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
  useReaderFocus.setState({ passages: {} });
});

/** A reply on screen, and the pages its links have opened. */
function shown(content: string) {
  const opened: Array<[number, string | undefined]> = [];
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  close = () => {
    act(() => root.unmount());
    host.remove();
  };
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <RichMarkdown content={content} onJumpToPage={(page, file) => opened.push([page, file])} />
      </I18nProvider>,
    ),
  );
  const links = [...host.querySelectorAll<HTMLElement>('[role="link"]')];
  return { host, links, opened, passages: () => useReaderFocus.getState().passages };
}

it('shows the passage a page link means, and only opens the page without one', () => {
  const { links, opened, passages } = shown(
    'A list [p. 5](fairuz-resource:book#page=5 "A list is … of numbers") or set [p. 6](fairuz-resource:book#page=6).',
  );
  act(() => links[0]!.click());
  expect(opened).toEqual([[5, 'book']]);
  expect(passages()).toEqual({
    book: expect.objectContaining({
      page: 5,
      text: { firstWords: 'A list is', lastWords: 'of numbers' },
      isBrief: true,
    }),
  });
  act(() => links[1]!.click());
  expect(opened).toEqual([
    [5, 'book'],
    [6, 'book'],
  ]);
  expect(passages()).toEqual({});
});

it('takes nothing in a passage for Markdown or HTML', () => {
  for (const words of [
    'the "smallest" $x$ in [p. 3], $5',
    'the `map` function (of a list)',
    'القائمة هي أول الأعداد',
    '"><img src=x onerror=alert(1)>',
    'FAIRUZMATHTOK0END FAIRUZCITE0END',
  ]) {
    const { host, links, passages } = shown(
      `$a$ and [p. 5], ${citationLink('p. 7', 'book', 7, words)}.`,
    );
    expect(links.map((link) => link.textContent)).toEqual(['p. 5', 'p. 7']);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toMatch(/ and p\. 5, p\. 7\.\n$/);
    act(() => links[1]!.click());
    expect(passages().book?.text).toEqual({ firstWords: words });
    close();
  }
  close = () => {};
});

it('keeps the passage when the reply is quoted', () => {
  const link = '[p. 5](fairuz-resource:book#page=5 "the \\"least\\" one")';
  expect(fragmentToQuoteText(shown(`See ${link}`).host)).toBe(`See ${link}`);
});

it('keeps the name of a place when the reply is quoted, with its formula', () => {
  const link = '[Lemma 2 on $[0,1)$ in C\\*-algebras, p. 5](fairuz-resource:book#page=5)';
  const { host } = shown(`See ${link}.`);
  expect(fragmentToQuoteText(host)).toBe(`See ${link}.`);
  expect(fragmentToQuoteText(host, { plain: true })).toBe(
    'See Lemma 2 on $[0,1)$ in C*-algebras, p. 5.',
  );
});

it('opens a page from its name too, and with Enter', () => {
  const { links, opened } = shown('Read [§13 **Bases**, p. 5](fairuz-resource:book#page=5) first.');
  expect(links[0]!.textContent).toBe('§13 Bases, p. 5');
  act(() => links[0]!.querySelector('strong')!.click());
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  act(() => void links[0]!.dispatchEvent(enter));
  expect(opened).toEqual([
    [5, 'book'],
    [5, 'book'],
  ]);
});

it('opens nothing when its words are being selected', () => {
  const { host, links, opened } = shown('Read [§13 Bases](fairuz-resource:book#page=5) first.');
  const mouse = (type: string) =>
    act(() => void links[0]!.dispatchEvent(new MouseEvent(type, { bubbles: true, detail: 1 })));
  mouse('mousedown');
  document.getSelection()!.selectAllChildren(host.querySelector('p')!);
  mouse('click');
  expect(opened).toEqual([]);
  // The browser lets go of what was selected before only after the click.
  mouse('mousedown');
  mouse('click');
  expect(opened).toHaveLength(1);
});

it('is there to be read: a right click on words of it can be for a plugin', () => {
  const { host } = shown('The cell has **a wall**. It is thick.');
  document.getSelection()!.selectAllChildren(host.querySelector('strong')!);
  expect(wordsAt({ x: 0, y: 0, isField: false, isByKeyboard: false })).toEqual({
    text: 'a wall',
    sentences: 'The cell has a wall.',
  });
});
