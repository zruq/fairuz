// @vitest-environment jsdom
import { I18nProvider } from '@lingui/react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test';
import { i18n } from '../../i18n/i18n.ts';
import { GuideShelf } from './guide-shelf.tsx';

/** jsdom lays nothing out: the words are wider than the line, and what would run is counted. */
let runs = 0;
let unmount = () => {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(130);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  runs = 0;
  Element.prototype.animate = function () {
    if (this instanceof HTMLSpanElement) runs++;
    return { cancel: () => undefined } as Animation;
  };
});
afterEach(() => {
  unmount();
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The shelf of a chat that comes on screen, and how often its words have run by then. */
function comes(threadId: string, step: string): number {
  unmount();
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  act(() =>
    root.render(
      <I18nProvider i18n={i18n}>
        <GuideShelf
          threadId={threadId}
          label="With Fairuz"
          textKey={step}
          steps={[]}
          at={0}
          allLabel="All steps"
          placeLabel="Step 1 of 1"
          shortPlace="Step 1 of 1"
          toBar={null}
          onGoTo={() => undefined}
          actions={null}
        >
          {step}
        </GuideShelf>
      </I18nProvider>,
    ),
  );
  unmount = () => {
    act(() => root.unmount());
    unmount = () => {};
  };
  act(() => void vi.advanceTimersByTime(3000));
  return runs;
}

it('lets a step run by itself only when its chat did not have it yet', () => {
  expect(comes('one', 'Read it')).toBe(1);
  expect(comes('two', 'Say it')).toBe(2);
  // Back in the first chat, where nothing has changed.
  expect(comes('one', 'Read it')).toBe(2);
  expect(comes('one', 'Write it')).toBe(3);
});
