// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { splitKeys, Tips } from './tips.tsx';

let root: Root;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  const place = document.body.appendChild(document.createElement('div'));
  root = createRoot(place);
  await act(async () =>
    root.render(
      <>
        <button type="button" title="Copy (Ctrl+C)">
          <span>icon</span>
        </button>
        <p>text</p>
        <Tips />
      </>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tip = () => document.querySelector('.fairuz-tip');
const button = () => document.querySelector('button')!;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const point = (type: string, at: Element) =>
  at.dispatchEvent(new MouseEvent(type, { bubbles: true, relatedTarget: document.body }));

it('tells the keys of a title from its words', () => {
  expect(splitKeys('Settings (Ctrl+,)')).toEqual({ words: 'Settings', keys: 'Ctrl+,' });
  expect(splitKeys('Hide the sidebar (⌘B)')).toEqual({ words: 'Hide the sidebar', keys: '⌘B' });
  expect(splitKeys('Copy (as Markdown)')).toEqual({ words: 'Copy (as Markdown)', keys: null });
});

it('shows a title in place of the browser, and gives it back', async () => {
  point('pointerover', document.querySelector('button span')!);
  expect(button().hasAttribute('title')).toBe(false);
  expect(tip()).toBeNull();
  await wait(500);
  expect(tip()?.querySelector('span')?.textContent).toBe('Copy');
  expect(tip()?.querySelector('kbd')?.textContent).toBe('Ctrl+C');

  button().setAttribute('title', 'Copied');
  await wait(0);
  expect(tip()?.textContent).toBe('Copied');
  expect(button().hasAttribute('title')).toBe(false);

  point('pointerover', document.querySelector('p')!);
  await wait(0);
  expect(tip()).toBeNull();
  expect(button().getAttribute('title')).toBe('Copied');
});

it('stays closed once the button is pressed', async () => {
  point('pointerover', button());
  point('pointerdown', button());
  await wait(1000);
  expect(tip()).toBeNull();
});
